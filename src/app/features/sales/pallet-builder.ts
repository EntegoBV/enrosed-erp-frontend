import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked,
  viewChild,
} from '@angular/core';
import { AuthImage } from '../../core/api/auth-image';
import { HostBridge } from '../../core/platform/host-bridge';
import { Icon } from '../../shared/icon';
import { NumPipe } from '../../shared/pipes';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { CARRIERS, CARRIER_WORDS, type CarrierKind, type CartonUp, type PalletSpec } from './pallet-calculator-model';
import {
  MAX_BUILDER_BOXES, collides, deckOf, dropBuild, extentOf, groundLayout, insideFirst, landing, loadBuild, nearestSpot, packedWithOne, placesNear, relaidWithOne,
  ridersOf, sameBuild, saveBuild, settle, sidesOf, sized, solidsOf, spillOf, spotHangs, tapSpot, type BuilderBox, type BuilderDraft, type BuilderEdit,
  type BuilderItem, type Landing, type Solid, type Spill, type SpillLevel,
} from './pallet-builder-model';
import { BuilderScene } from './pallet-builder-scene';
import { ALL_SIDES, UPRIGHT } from './pallet-pack';

interface Target extends Landing { up: CartonUp; turned: boolean }

/**
 * A press on the 3D view: on a box that may be dragged (with a mouse any box,
 * with a finger only the chosen one), else the camera turns and a tap chooses.
 */
interface StagePress { id: number | null; pointerId: number; x: number; y: number; moving: boolean; movable: boolean }

/**
 * A press on a colour in the products panel: with a mouse a drag carries an
 * omdoos onto the carrier at once; with a finger only after holding still
 * (the panel scrolls under a finger that moves).
 */
interface TrayPress { item: BuilderItem; pointerId: number; x: number; y: number; touch: boolean; active: boolean; timer: ReturnType<typeof setTimeout> | undefined }

/** What a box's card says: the product and colour, its size and weight, how many stand here; the product's colours to switch to. */
export interface BoxCard {
  item: BuilderItem; size: string; here: string; colours: readonly BuilderItem[];
  /**
   * "Steekt 2 cm uit", "6 cm boven de max. hoogte"; null when it stays within the floor. `allowed`: over the
   * edge but within the carrier's spill, a plain fact in the card's own colour, no warning.
   */
  spill: { text: string; much: boolean; allowed: boolean } | null;
}

/** "Steekt 2 cm uit · 6 cm te hoog": how a box goes past the carrier. Over an edge only once it passes the carrier's spill (pastCm); the figure is the whole overhang. */
function spillText(spill: Spill): string | null {
  const side = spill.pastCm > 0.05 ? `Steekt ${cm(Math.ceil(spill.sideCm * 2) / 2)} cm uit` : null;
  const top = spill.topCm > 0.05 ? `${cm(Math.ceil(spill.topCm * 2) / 2)} cm boven de max. hoogte` : null;
  return side && top ? `${side} · ${cm(Math.ceil(spill.topCm * 2) / 2)} cm te hoog` : side ?? top;
}

/** "Steekt 1,5 cm uit" for a box over the edge within the carrier's spill: what the card says of it, as a fact. */
function allowedText(spill: Spill): string | null {
  return spill.level === 'none' && spill.sideCm > 0.05 ? `Steekt ${cm(Math.ceil(spill.sideCm * 2) / 2)} cm uit` : null;
}

/** One product in the panel: its colours under it. */
export interface BuilderGroup {
  key: number;
  section: string | null;
  title: string;
  colour: string;
  photo: string | null;
  size: string;
  wanted: number | null;
  count: number;
  items: BuilderItem[];
  keys: number[];
}

const HOLD_MS = 320;

function cm(value: number): string {
  return value.toLocaleString('nl-BE', { maximumFractionDigits: 1 });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const HISTORY = 60;

/** One step back (Ongedaan): the carrier's boxes and those on the ground beside it. */
interface Snapshot { boxes: BuilderBox[]; ground: BuilderBox[] }
const DRAG_START_PX = 7;
/** The styles' tablet canvas: a wide touch screen on its side, high enough for the 3D beside the panel. */
const TABLET_QUERY = '(hover: none) and (orientation: landscape) and (min-width: 760px) and (max-width: 1023.98px) and (min-height: 560.02px)';

/**
 * 3D laden (Palletberekening): build a pallet or a Deense kar by hand. The
 * products of the calculation stand on a tray; drag one onto the carrier,
 * or tap it to set it on the next free place. A box lands on the floor or
 * on the boxes under it, snaps to nearby edges, and never goes above the
 * loading height. A chosen box turns (Draai) or lies on its side (Kantel,
 * when omdozen may tip) where it stands, what stands on it going up or down
 * with it; it gets a twin (+1) or goes (Weg); drag it to move it, and what
 * stood on it drops down.
 * It draws what Palletberekening counts (2026-11-26, Emre: "bij calculatie
 * ... dat past en als ik op 3d druk dan heeft die geen ruimte"): with
 * quantities on the cards every carrier of the plan is a page (the arrows,
 * as on a sales order) that starts as the plan counts it; Automatisch lays
 * the page shown as counted again; a tap or "+" follows the count's own
 * layer unless a corner rests lower (tapSpot), and when no place is left on
 * a carrier of one omdoos size its omdozen are laid again in the count's
 * layers with one more (relaidWithOne), and where the layers take no more,
 * loaded again as full as they go with one more (packedWithOne, 2026-11-27),
 * so the card's count (its full carrier) can always be tapped, from an empty
 * carrier and from a page as counted alike. A build changed by hand stays on
 * this device under a key that names everything the count depends on
 * (storeKey), so another height, spill or quantity opens on the plan.
 * Spill: an omdoos may pass the floor's edge by the carrier's spill; within
 * it nothing warns (the card still says how far), past it orange up to 5 cm
 * further and red beyond. The height keeps its own rule.
 * Which product is where: the mouse over a box shows its card and draws the
 * edges of all its boxes in its colour; a product in the legend (Op de kar)
 * or on the tray puts it in focus and fades the rest. On a phone a tap on a
 * box does what the mouse does, and a finger turns the view unless it starts
 * on the chosen box (Emre, 2026-11-15: see the products, mouse over them,
 * very good on mobile).
 * A sales order shows its pallets here too (fixed): its omdozen loaded as
 * full as they go, one pallet at a time with arrows between them; they turn,
 * tip and move, none comes or goes, "Zoals berekend" lays them back, and
 * nothing is kept. With carrierSwitch the top of the view gets Pallet |
 * Deense kar (the order's view-only switch); the host answers carrierPicked.
 * With edit (a sales order's laadindeling, 2026-12-10) the host keeps every
 * page's draft: the view opens on it, says every change (edited), shows the
 * host's own buttons (Bewaren, Naar…) and hands "Zoals berekend" to it;
 * without edit (Palletberekening, the other carrier) none of this exists.
 * The ground (2026-12-10, Emre: "die cartonen even op de grond slepen leuk
 * om anders te bouwen"): in front of the carrier lies a patch of ground. An
 * omdoos dragged there (or "Op de grond" on the chosen one) is set down in
 * piles of three; dragged back (or "Terug") it goes on the carrier again. On
 * the ground it counts for nothing (the figures, the panel's counts); it
 * stays on its page, never comes or goes, and Ongedaan brings it back. In
 * edit mode the host keeps it with the page's draft and keeps nothing while
 * an omdoos is still on the ground; elsewhere it lasts while the page shows.
 * three.js loads with this screen only (a @defer on the page).
 */
@Component({
  selector: 'app-pallet-builder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, Icon, NgTemplateOutlet, NumPipe, Segmented],
  host: { '(document:keydown)': 'key($event)' },
  template: `
    <div class="pb3" [class.pb3--duo]="duo" role="dialog" aria-modal="true" aria-labelledby="pb3-title">
      <header class="pb3-bar">
        <button class="pb3-btn pb3-btn--round pb3-close" type="button" (click)="closed.emit()" aria-label="Sluiten" title="Sluiten (Esc)">
          <app-icon name="close" [size]="18" />
        </button>
        <div class="pb3-title">
          <h2 id="pb3-title">{{ heading() }}</h2>
          <p>{{ label() }}</p>
        </div>
        @if (pages().length > 1) {
          <div class="pb3-pager" role="group" [attr.aria-label]="words().label + ' ' + (page() + 1) + ' van ' + pages().length">
            <button class="pb3-btn pb3-btn--round" type="button" [disabled]="page() <= 0" (click)="turnPage(-1)"
                    [attr.aria-label]="'Vorige: ' + (pages()[page() - 1] ?? '')" [title]="'Vorige ' + one()"><app-icon name="chevron-left" [size]="18" /></button>
            <span class="pb3-pager__at" aria-hidden="true">{{ page() + 1 }}/{{ pages().length }}</span>
            <button class="pb3-btn pb3-btn--round" type="button" [disabled]="page() >= pages().length - 1" (click)="turnPage(1)"
                    [attr.aria-label]="'Volgende: ' + (pages()[page() + 1] ?? '')" [title]="'Volgende ' + one()"><app-icon name="chevron-right" [size]="18" /></button>
          </div>
        }
        <div class="pb3-tools">
          <button class="pb3-btn" type="button" [disabled]="!canUndo()" (click)="undo()" aria-label="Ongedaan maken" title="Ongedaan maken">
            <app-icon name="restore" [size]="16" /><span class="pb3-lbl">Ongedaan</span>
          </button>
          @if (fixed()) {
            <button class="pb3-btn" type="button" [disabled]="edit() ? !edit()!.dirty : !initialBoxes()?.length || pristine()" (click)="autoFill()" aria-label="Zoals berekend leggen"
                    title="Leg alles terug zoals berekend">
              <app-icon name="auto" [size]="16" /><span class="pb3-lbl">Zoals berekend</span>
            </button>
          } @else {
            <button class="pb3-btn" type="button" [disabled]="!autoBoxes()?.length || asCounted()" (click)="autoFill()" aria-label="Automatisch vullen"
                    title="Vul zoals Palletberekening telt">
              <app-icon name="auto" [size]="16" /><span class="pb3-lbl">Automatisch</span>
            </button>
            <button class="pb3-btn" type="button" [disabled]="!boxes().length" (click)="clearAll()" aria-label="Alles eraf" title="Alles eraf">
              <app-icon name="trash" [size]="16" /><span class="pb3-lbl">Leeg</span>
            </button>
          }
          @if (edit()?.tools; as tools) { <ng-container [ngTemplateOutlet]="tools" /> }
        </div>
      </header>

      <div class="pb3-main">
        <div class="pb3-stage" #stage [class.pb3-stage--box]="hoverId() !== null" (pointermove)="hover($event)" (pointerleave)="unhover()">
          <div class="pb3-top">
            @if (carrierSwitch()) {
              <app-segmented class="pb3-switch" label="Bekijken op pallet of Deense kar" variant="ios" [options]="carrierOptions" [value]="carrier()"
                             (changed)="carrierPicked.emit($any($event))" />
            }
            <div class="pb3-stats" aria-live="polite">
              <span><b>{{ stats().count | num }}</b> {{ stats().count === 1 ? 'omdoos' : 'omdozen' }}</span>
              <span [class.pb3-warn]="stats().tooHigh"><b>{{ stats().topCm | num }}</b> / {{ spec().maxHeightCm | num }} cm</span>
              <span [class.pb3-warn]="stats().tooHeavy"><b>{{ stats().weightKg | num }}</b> / {{ spec().maxWeightKg | num }} kg</span>
              @if (ground().length) {
                <span class="pb3-ground"><b>{{ ground().length | num }}</b> op de grond</span>
              }
              @if (spillSum().count) {
                <span class="pb3-warn" [class.pb3-bad]="spillSum().much"><b>{{ spillSum().count | num }}</b> {{ spillSum().count === 1 ? 'steekt uit' : 'steken uit' }}</span>
              }
            </div>
            @if (notice() ?? (asCounted() ? countedNote() : null); as text) { <p class="pb3-notice">{{ text }}</p> }
          </div>
          <button class="pb3-btn pb3-btn--round pb3-view" type="button" (click)="frameView()" aria-label="Beeld terugzetten" title="Beeld terugzetten">
            <app-icon name="expand" [size]="16" />
          </button>
          @if (note(); as text) { <p class="pb3-note" role="status">{{ text }}</p> }
          @if (failed()) {
            <p class="pb3-empty">3D werkt niet in deze browser.</p>
          } @else if (ready() && !boxes().length && !ground().length) {
            <div class="pb3-empty">
              @if (fixed()) {
                <p>Niets om te tekenen op deze {{ one() }}.</p>
              } @else {
                <p>Kies een kleur bij Producten om een omdoos op de {{ one() }} te zetten.</p>
                @if (autoBoxes()?.length) {
                  <button class="btn btn--primary btn--sm" type="button" (click)="autoFill()"><app-icon name="auto" [size]="15" /><span>Automatisch vullen</span></button>
                }
              }
            </div>
          }
          @if (tip(); as info) {
            <div class="pb3-tip" [style.left.px]="info.x" [style.top.px]="info.y" aria-hidden="true">
              <ng-container [ngTemplateOutlet]="facts" [ngTemplateOutletContext]="{ $implicit: info.card }" />
            </div>
          }
          @if (!tablet()) { <ng-container [ngTemplateOutlet]="pick" /> }
        </div>

        <aside class="pb3-list" [class.pb3-list--shut]="!listOpen()" aria-label="Producten">
          <!-- A wide touch screen (the unfolded Duo on its side): the chosen omdoos at the top of the panel, never over the load. -->
          @if (tablet()) { <ng-container [ngTemplateOutlet]="pick" /> }
          <button class="pb3-list__bar" type="button" (click)="listOpen.set(!listOpen())" [attr.aria-expanded]="listOpen()">
            <span class="pb3-list__grab" aria-hidden="true"></span>
            <span class="pb3-list__name">Producten</span>
            <span class="pb3-list__hint">{{ fixed() ? 'Wat op deze ' + one() + ' staat' : touch() ? 'Tik op een kleur, of hou vast en sleep' : 'Klik op een kleur, of sleep hem op de ' + one() }}</span>
            <app-icon class="pb3-list__chev" name="chevron-down" [size]="16" />
          </button>
          <div class="pb3-list__body">
            @for (section of sections(); track section.name) {
              <section class="ios-section">
                @if (section.name) {
                  <div class="ios-section__head"><h2>{{ section.name }}</h2><span class="ios-section__trail">{{ section.groups.length }}</span></div>
                }
                <div class="ios-group ios-group--thumbs">
                  @for (group of section.groups; track group.key) {
                    @if (group.items.length === 1) {
                      <ng-container *ngTemplateOutlet="row; context: { $implicit: group.items[0], group, nested: false }" />
                    } @else {
                      <!-- As in the product list: the series head folds its colours open in place. -->
                      <button class="plp-row plp-head" type="button" [class.plp-head--open]="isOpen(group)" [attr.aria-expanded]="isOpen(group)"
                              (click)="toggle(group)" (pointerenter)="lean($event, group.keys)" (pointerleave)="lean($event, null)">
                        @if (group.photo) { <img class="ios-thumb" [appAuthSrc]="group.photo" appAuthEager alt="" draggable="false" (load)="photoLoaded(group.keys, $event, false)" /> }
                        @else { <span class="ios-thumb plp-thumb--empty" aria-hidden="true">◈</span> }
                        <span class="plp-body">
                          <span class="plp-name">{{ group.title }}</span>
                          <span class="plp-meta">
                            <span>{{ group.items.length }} kleuren</span>
                            <span class="plp-dots" aria-hidden="true">
                              @for (item of group.items.slice(0, 8); track item.key) {
                                <i [style.background]="item.colourHex || 'var(--surface-2)'" [class.plp-dot--empty]="!item.colourHex"></i>
                              }
                              @if (group.items.length > 8) { <small>+{{ group.items.length - 8 }}</small> }
                            </span>
                            <app-icon class="plp-chev" name="chevron-down" [size]="14" />
                          </span>
                          <span class="plp-price">{{ group.size }}</span>
                        </span>
                        <span class="plp-end">
                          <strong [class.zero]="!group.count">{{ group.count | num }}</strong>
                          <small>{{ group.wanted ? 'van ' + group.wanted : 'op de ' + one() }}</small>
                        </span>
                      </button>
                      @if (isOpen(group)) {
                        @for (item of group.items; track item.key) {
                          <ng-container *ngTemplateOutlet="row; context: { $implicit: item, group, nested: true }" />
                        }
                      }
                    }
                  }
                </div>
              </section>
            }
          </div>
        </aside>
      </div>
      @if (chip(); as at) { <span class="pb3-chip pb3-kraft" [style.left.px]="at.x" [style.top.px]="at.y" [style.--tape]="at.colour"></span> }
    </div>

    <!-- One colour (or a product with one colour) as a product-list row: a tap adds one omdoos, a drag carries it out. -->
    <ng-template #row let-item let-group="group" let-nested="nested">
      <div class="plp-row pb3-row" [class.plp-row--nested]="nested" [class.plp-row--inactive]="!isSized(item)"
           [class.pb3-row--picked]="selectedItem()?.key === item.key" [class.pb3-row--fixed]="fixed()"
           (pointerdown)="trayDown($event, item)" (pointerenter)="lean($event, [item.key])" (pointerleave)="lean($event, null)"
           (contextmenu)="$event.preventDefault()">
        @if (item.photo) {
          <img class="ios-thumb" [class.ios-thumb--sm]="nested" [appAuthSrc]="item.photo" appAuthEager alt="" draggable="false"
               (load)="photoLoaded(nested ? [item.key] : group.keys, $event, nested)" />
        } @else {
          <span class="ios-thumb plp-thumb--empty" [class.ios-thumb--sm]="nested" aria-hidden="true">◈</span>
        }
        <span class="plp-body">
          @if (nested) {
            <span class="plp-name plp-name--variant">
              @if (item.colourHex) { <i class="plp-cdot" [style.background]="item.colourHex" aria-hidden="true"></i> }
              {{ item.colourName || 'Zonder kleur' }}
            </span>
            <span class="plp-meta mono">{{ item.sku || 'Geen SKU' }}</span>
          } @else {
            <span class="plp-name">{{ group.title }}</span>
            <span class="plp-meta">{{ rowMeta(item) }}</span>
            <span class="plp-price">{{ group.size }}</span>
          }
        </span>
        <span class="plp-end">
          <strong [class.zero]="!counts().get(item.key)">{{ (counts().get(item.key) ?? 0) | num }}</strong>
          <small>{{ !nested && group.wanted ? 'van ' + group.wanted : 'op de ' + one() }}</small>
        </span>
        @if (!fixed()) {
          <button type="button" class="pb3-add" [disabled]="!isSized(item)" (click)="trayClick(item)"
                  [attr.aria-label]="'Zet een omdoos ' + item.title + ' erbij'" [title]="isSized(item) ? 'Eén erbij' : 'Maten ontbreken'">
            <app-icon name="plus" [size]="15" />
          </button>
        }
      </div>
    </ng-template>

    <!-- The chosen omdoos: its card, its colours, and what can be done with it. -->
    <ng-template #pick>
      @if (selectedCard(); as card) {
        <div class="pb3-pick" role="toolbar" [attr.aria-label]="'Gekozen omdoos: ' + card.item.title">
          <div class="pb3-pick__info"><ng-container [ngTemplateOutlet]="facts" [ngTemplateOutletContext]="{ $implicit: card }" /></div>
          @if (card.colours.length > 1 && !selectedGround()) {
            <div class="pb3-pick__colours" role="group" aria-label="Kleur van deze omdoos">
              @for (colour of card.colours; track colour.key) {
                <button type="button" class="pb3-swatch" [class.pb3-swatch--on]="colour.key === card.item.key" [style.--dot]="colour.colourHex || '#e6ddd3'"
                        (click)="recolour(colour)" [attr.aria-pressed]="colour.key === card.item.key"
                        [attr.aria-label]="colour.colourName || 'Zonder kleur'" [title]="colour.colourName || 'Zonder kleur'"></button>
              }
            </div>
          }
          <div class="pb3-pick__actions">
            @if (selectedGround()) {
              <button type="button" (click)="fromGround()" [title]="'Terug op de ' + one() + ' (G)'"><app-icon name="upload" [size]="17" /><span>Terug</span></button>
              @if (!fixed()) {
                <button type="button" class="pb3-pick__out" (click)="remove()" title="Weg (Delete)"><app-icon name="trash" [size]="17" /><span>Weg</span></button>
              }
            } @else {
              <button type="button" (click)="turn()" title="Draai: een kwartslag op de vloer (R)"><app-icon name="refresh" [size]="17" /><span>Draai</span></button>
              @if (turnable() && sidesOf(card.item).length > 1) {
                <button type="button" (click)="tipOver()" title="Kantel: op een andere zijde (T)"><app-icon name="exchange" [size]="17" /><span>Kantel</span></button>
              }
              <button type="button" (click)="toGroundNow()" title="Even op de grond ernaast (G)"><app-icon name="download" [size]="17" /><span>Grond</span></button>
              @if (!fixed()) {
                <button type="button" (click)="copy()" title="Nog één (D)"><app-icon name="copy" [size]="17" /><span>+1</span></button>
                <button type="button" class="pb3-pick__out" (click)="remove()" title="Weg (Delete)"><app-icon name="trash" [size]="17" /><span>Weg</span></button>
              }
            }
            @if (edit()?.pick; as extra) { <ng-container [ngTemplateOutlet]="extra" [ngTemplateOutletContext]="{ $implicit: selectedBox() ?? selectedGround() }" /> }
            <button type="button" class="pb3-pick__close" (click)="selected.set(null)" aria-label="Klaar" title="Klaar (Esc)"><app-icon name="close" [size]="15" /></button>
          </div>
        </div>
      }
    </ng-template>

    <ng-template #facts let-card>
      <span class="pb3-card">
        @if (card.item.photo) { <img class="pb3-card__img" [appAuthSrc]="card.item.photo" appAuthEager alt="" /> }
        @else { <span class="pb3-card__img pb3-kraft"></span> }
        <span class="pb3-card__text">
          <b><i [style.background]="card.item.colour"></i>{{ card.item.groupTitle }}</b>
          @if (card.item.colourName) {
            <span class="pb3-card__colour"><i class="pb3-dot" [style.--dot]="card.item.colourHex || '#e6ddd3'"></i>{{ card.item.colourName }}@if (card.item.sku) { <small>· {{ card.item.sku }}</small> }</span>
          }
          <span class="pb3-card__size">{{ card.size }}</span>
          <span class="pb3-card__here">{{ card.here }}</span>
          @if (card.spill; as spill) { <span class="pb3-card__spill" [class.pb3-card__spill--much]="spill.much" [class.pb3-card__spill--ok]="spill.allowed">{{ spill.text }}</span> }
        </span>
      </span>
    </ng-template>
  `,
  styles: [`
    :host{display:contents}
    /* Over the whole screen: the screen's own safe areas, not the side rail's lane or a page bar's constant under it. */
    .pb3{--safe-t:env(safe-area-inset-top,0px);--safe-r:env(safe-area-inset-right,0px);--safe-b:env(safe-area-inset-bottom,0px);--safe-l:env(safe-area-inset-left,0px);
      position:fixed;inset:0;z-index:190;display:flex;flex-direction:column;background:var(--surface-2);color:var(--ink);animation:pb3-in .2s var(--ease-out,ease)}
    @keyframes pb3-in{from{opacity:0}}
    .pb3-bar{display:flex;align-items:center;gap:10px;padding:calc(8px + var(--safe-t)) calc(12px + var(--safe-r)) 8px calc(12px + var(--safe-l));border-bottom:1px solid var(--line);background:var(--surface)}
    .pb3-title{flex:1;min-width:0}
    .pb3-title h2{margin:0;font-size:16px;font-weight:750}
    .pb3-title p{margin:1px 0 0;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pb3-tools{display:flex;gap:6px}
    .pb3-pager{display:flex;align-items:center;gap:2px}
    .pb3-pager__at{min-width:34px;color:var(--muted);font-size:12.5px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums}
    .pb3-notice{display:inline-block;max-width:100%;margin:6px 0 0;padding:4px 10px;border:1px solid var(--line);border-radius:999px;background:color-mix(in srgb,var(--surface) 88%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:var(--ink-2);font-size:12px;font-weight:600}
    .pb3-row.pb3-row--fixed{cursor:default}
    .pb3-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:40px;height:40px;padding:0 12px;border:1px solid var(--line-strong);border-radius:999px;background:var(--surface);color:var(--ink);font:inherit;font-size:13px;font-weight:600;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .pb3-btn:disabled{opacity:.4;cursor:default}.pb3-btn:active:not(:disabled){background:var(--surface-2)}
    .pb3-btn--round{width:40px;padding:0}
    .pb3-main{flex:1;min-height:0;display:grid;grid-template-rows:minmax(0,1fr) auto}
    .pb3-stage{position:relative;min-height:0;overflow:hidden;touch-action:none;cursor:grab;background:radial-gradient(120% 90% at 50% 30%,var(--surface) 0,var(--surface-2) 72%)}
    .pb3-stage:active{cursor:grabbing}.pb3-stage--box{cursor:move}
    .pb3-top{position:absolute;top:10px;left:12px;right:62px;pointer-events:none}
    .pb3-stats{display:flex;flex-wrap:wrap;gap:6px}
    .pb3-stats span,.pb3-note{padding:5px 10px;border:1px solid var(--line);border-radius:999px;background:color-mix(in srgb,var(--surface) 88%,transparent);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
    .pb3-stats b{color:var(--ink);font-weight:750}
    .pb3-stats .pb3-warn,.pb3-stats .pb3-warn b{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 40%,var(--line))}
    .pb3-stats .pb3-bad,.pb3-stats .pb3-bad b{color:var(--danger,#b3261e);border-color:color-mix(in srgb,var(--danger,#b3261e) 40%,var(--line))}
    .pb3-view{position:absolute;top:10px;right:12px}
    .pb3-switch{pointer-events:auto;width:min(240px,100%);margin-bottom:6px;background:color-mix(in srgb,var(--ink) 9%,var(--surface));backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
    .pb3-note{position:absolute;top:max(56px,var(--pb3-inset,0px));left:12px;right:12px;width:fit-content;margin:0 auto;white-space:normal;color:var(--warn);font-weight:650}
    .pb3-empty{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:10px;width:max-content;max-width:calc(100% - 32px);margin:0;font-size:13.5px;color:var(--muted);text-align:center;pointer-events:none}
    .pb3-empty p{margin:0}.pb3-empty .btn{pointer-events:auto}
    .pb3-dot{display:inline-block;flex:none;width:12px;height:12px;border-radius:50%;background:var(--dot);box-shadow:inset 0 0 0 1px rgb(26 22 20 / 18%)}
    .pb3-tip{position:absolute;z-index:2;width:max-content;max-width:300px;padding:9px 12px 9px 9px;border:1px solid var(--line);border-radius:14px;background:color-mix(in srgb,var(--surface) 96%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 10px 30px rgb(40 28 18 / 18%);pointer-events:none}
    .pb3-card{display:flex;align-items:center;gap:10px;min-width:0}
    .pb3-card__img{flex:none;width:48px;height:48px;border-radius:10px;object-fit:cover;background:var(--surface-2)}
    .pb3-card__text{display:flex;flex-direction:column;gap:1px;min-width:0;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
    .pb3-card__text b{display:flex;align-items:center;gap:6px;color:var(--ink);font-size:13.5px;font-weight:700;line-height:1.25}
    .pb3-card__text b i{flex:none;width:4px;height:14px;border-radius:2px}
    .pb3-card__text>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pb3-card__colour{display:flex;align-items:center;gap:6px;color:var(--ink-2);font-weight:650}
    .pb3-card__colour .pb3-dot{width:10px;height:10px}.pb3-card__colour small{font-weight:500;color:var(--muted)}
    .pb3-card__text .pb3-card__spill{color:light-dark(#c2701a,var(--warn));font-weight:700}.pb3-card__text .pb3-card__spill--much{color:var(--danger,#b3261e)}.pb3-card__text .pb3-card__spill--ok{color:inherit;font-weight:inherit}
    .pb3-pick{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;max-width:calc(100% - 20px);padding:6px 6px 6px 8px;border:1px solid var(--line);border-radius:18px;background:color-mix(in srgb,var(--surface) 95%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 8px 28px rgb(40 28 18 / 16%);animation:pb3-in .15s ease-out}
    .pb3-pick__info{flex:0 1 auto;min-width:210px;max-width:300px;padding-right:4px}
    .pb3-pick__info .pb3-card__text b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pb3-pick__info .pb3-card__text b i{display:none}
    .pb3-pick__colours{flex:none;display:flex;flex-wrap:wrap;gap:2px;max-width:200px;padding:0 6px;border-left:1px solid var(--line);border-right:1px solid var(--line)}
    .pb3-swatch{width:30px;height:30px;padding:0;border:0;border-radius:50%;background:none;cursor:pointer;position:relative;-webkit-tap-highlight-color:transparent}
    .pb3-swatch::after{content:'';position:absolute;inset:5px;border-radius:50%;background:var(--dot);box-shadow:inset 0 0 0 1px rgb(26 22 20 / 18%)}
    .pb3-swatch--on{box-shadow:inset 0 0 0 2px var(--ink)}
    .pb3-pick__actions{display:flex;align-items:center;gap:2px}
    .pb3-pick__actions button{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:52px;height:48px;padding:0 6px;border:0;border-radius:12px;background:none;color:var(--ink);font:inherit;font-size:11px;font-weight:650;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .pb3-pick__actions button:active,.pb3-pick__actions button:hover{background:var(--surface-2)}
    .pb3-pick .pb3-pick__out{color:var(--danger,#b3261e)}
    .pb3-pick .pb3-pick__close{min-width:36px;color:var(--muted)}

    /* The products: the product list's rows (styles/products/_list.scss), a series folding its colours open under its head. */
    .pb3-list{--ios-inset:12px;display:flex;flex-direction:column;min-height:0;border-top:1px solid var(--line);background:var(--ios-bg)}
    .pb3-list__bar{display:flex;align-items:center;gap:8px;flex:none;min-height:44px;padding:4px calc(16px + var(--safe-r)) 4px calc(16px + var(--safe-l));border:0;background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer;position:relative;-webkit-tap-highlight-color:transparent}
    .pb3-list__grab{position:absolute;top:5px;left:50%;width:36px;height:4px;margin-left:-18px;border-radius:999px;background:var(--line-strong)}
    .pb3-list__name{font-size:15px;font-weight:750}
    .pb3-list__hint{flex:1;min-width:0;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .pb3-list__chev{color:var(--muted);transition:transform var(--dur-2,.2s) var(--ease-out,ease)}
    .pb3-list--shut .pb3-list__chev{transform:rotate(180deg)}
    .pb3-list__body{max-height:min(42vh,380px);overflow-y:auto;overscroll-behavior:contain;padding:4px 0 calc(8px + var(--safe-b));scrollbar-width:thin}
    .pb3-list__body .ios-section{margin-bottom:16px}
    .pb3-list--shut .pb3-list__body{display:none}
    .plp-row{display:flex;align-items:flex-start;gap:12px;width:100%;min-height:64px;padding:10px 14px 10px 16px;border:0;background:var(--surface);color:var(--ink);font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .plp-row .ios-thumb{margin-top:2px}
    .plp-thumb--empty{display:grid;place-items:center;color:var(--muted-2);font-size:16px}
    .plp-row--inactive>*{opacity:.66}
    .plp-row--nested{min-height:54px;padding-left:28px}
    .plp-row--nested::after{content:'';position:absolute;top:0;bottom:0;left:16px;z-index:2;width:2px;border-radius:1px;background:var(--line-strong);pointer-events:none}
    .plp-head--open{background:color-mix(in srgb,var(--ink) 3%,var(--surface))}
    .plp-body{display:grid;flex:1;gap:2px;min-width:0}
    .plp-name{font-size:15px;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
    .plp-name--variant{display:flex;align-items:center;gap:6px;font-size:14.5px}
    .plp-cdot{flex:none;width:10px;height:10px;border-radius:50%;box-shadow:inset 0 0 0 1px rgb(0 0 0 / 14%)}
    .plp-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--muted);font-size:13px;line-height:1.3;overflow-wrap:anywhere}
    .plp-meta.mono{font-family:var(--mono);font-size:12px}
    .plp-dots{display:inline-flex;align-items:center;gap:3px}
    .plp-dots i{width:9px;height:9px;border-radius:50%;box-shadow:inset 0 0 0 1px rgb(0 0 0 / 14%)}
    .plp-dots .plp-dot--empty{box-shadow:inset 0 0 0 1px var(--line-strong)}
    .plp-dots small{color:var(--muted);font-size:11px}
    .plp-chev{color:var(--muted-2);transition:transform var(--dur-1,.12s) var(--ease-out,ease)}
    .plp-head--open .plp-chev{transform:rotate(180deg)}
    .plp-price{color:var(--ink-2);font-size:12.5px;line-height:1.35;font-variant-numeric:tabular-nums}
    .plp-end{display:grid;flex:none;justify-items:end;align-content:start;min-width:54px;padding-top:1px;text-align:right}
    .plp-end strong{font-size:17px;font-weight:700;letter-spacing:-.01em;line-height:1.2;font-variant-numeric:tabular-nums}
    .plp-end strong.zero{color:var(--muted-2);font-weight:550}
    .plp-end small{color:var(--muted);font-size:11.5px;line-height:1.25}
    .pb3-row{cursor:grab;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:pan-y}
    .pb3-row--picked{background:color-mix(in srgb,var(--rose) 8%,var(--surface))}
    .pb3-add{display:grid;flex:none;place-items:center;align-self:center;width:34px;height:34px;margin-left:2px;padding:0;border:1px solid var(--line-strong);border-radius:50%;background:var(--surface);color:var(--ink);cursor:pointer;-webkit-tap-highlight-color:transparent}
    .pb3-add:hover:not(:disabled){border-color:var(--ink-2);background:var(--surface-2)}.pb3-add:active:not(:disabled){background:var(--line)}
    .pb3-add:disabled{opacity:.4;cursor:default}
    .pb3-kraft{background:#c0905f linear-gradient(transparent 40%,var(--tape,#9a6b3f) 40% 58%,transparent 58%);box-shadow:inset 0 0 0 1px rgb(90 58 28 / 30%)}
    .pb3-chip{position:fixed;z-index:3;width:44px;height:32px;margin:-44px 0 0 -22px;border-radius:3px;pointer-events:none;box-shadow:0 10px 22px rgb(40 28 18 / 30%)}
    .pb3 :is(button,[tabindex]):focus-visible{outline:2px solid var(--rose);outline-offset:2px}

    /* Desk: the products as a column on the left, always open. */
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover){
      .pb3-main{grid-template-rows:none;grid-template-columns:384px minmax(0,1fr)}
      .pb3-list{order:-1;border-top:0;border-right:1px solid var(--line)}
      .pb3-list__bar{cursor:default;pointer-events:none;min-height:0;padding:14px 16px 8px;flex-direction:column;align-items:flex-start;gap:2px}
      .pb3-list__grab,.pb3-list__chev{display:none}
      .pb3-list__hint{white-space:normal}
      .pb3-list__body,.pb3-list--shut .pb3-list__body{display:block;flex:1;max-height:none;padding:4px 0 16px}
      .pb3-row{touch-action:none}
      .pb3-pick__info .pb3-card__size,.pb3-pick__info .pb3-card__here{display:none}
      .pb3-pick__info .pb3-card__img{width:38px;height:38px}
    }
    /* Phone: the products as a sheet under the view that opens and shuts; the chosen box's card spans the width. */
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px){
      .pb3-lbl{display:none}.pb3-tools .pb3-btn{width:40px;padding:0}
      .pb3-stats span{padding:4px 8px;font-size:12px}
      .pb3-list{border-radius:18px 18px 0 0;margin-top:-14px;position:relative;z-index:2;box-shadow:0 -6px 24px rgb(40 28 18 / 10%)}
      .pb3-list__bar{padding-top:14px}
      .pb3-list--shut .pb3-list__bar{padding-bottom:calc(6px + var(--safe-b))}
      .pb3-pick{left:10px;right:10px;bottom:24px;transform:none;flex-direction:column;align-items:stretch;gap:6px;max-width:none;padding:10px 10px 6px}
      .pb3-pick__info{min-width:0;max-width:none;padding:0 2px}
      .pb3-pick__colours{max-width:none;padding:2px 0 0;border:0;gap:4px}
      .pb3-pick__actions{justify-content:space-between}
      .pb3-pick__actions button{flex:1;height:52px;font-size:12px}
      .pb3-pick .pb3-pick__close{flex:none;min-width:44px}
      .pb3-note{top:auto;bottom:220px}
    }
    /* A phone on its side (or the folded Duo): the products as a column on the left, the 3D as wide as it gets. */
    @media (hover: none) and (orientation: landscape) and (max-height: 560px){
      .pb3-bar{padding-top:calc(4px + var(--safe-t));padding-bottom:4px}
      .pb3-main{grid-template-rows:none;grid-template-columns:calc(280px + var(--safe-l)) minmax(0,1fr)}
      .pb3-list{order:-1;margin-top:0;border-radius:0;border-top:0;border-right:1px solid var(--line);box-shadow:none}
      .pb3-list__bar{pointer-events:none;padding:8px 12px 4px calc(12px + var(--safe-l))}
      .pb3-list__grab,.pb3-list__chev,.pb3-list__hint{display:none}
      .pb3-list--shut .pb3-list__body{display:block}
      .pb3-list__body{flex:1;max-height:none;padding:2px 0 calc(8px + var(--safe-b)) var(--safe-l)}
      .pb3-pick{left:50%;right:auto;bottom:10px;transform:translateX(-50%);flex-direction:row;align-items:center;max-width:calc(100% - 20px);padding:4px 6px}
      /* Too low for the card: the panel marks the chosen colour, the bar keeps the colours and the buttons. */
      .pb3-pick__info{display:none}
      .pb3-pick__colours{flex-wrap:nowrap;padding:0 4px 0 0;border:0}
      .pb3-pick__actions button{flex:none;min-width:50px;height:46px}
      .pb3-note{bottom:80px}
      /* A narrow column: the name on at most two lines (its size often ends it), the colour and SKU on one; the size in the card. */
      .pb3-list .plp-row{min-height:54px;gap:10px;padding:8px 10px 8px 12px}
      .pb3-list .plp-row--nested{padding-left:24px}
      .pb3-list .plp-name:not(.plp-name--variant){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:14px}
      .pb3-list .plp-meta{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:12px}
      .pb3-list .plp-price{display:none}
      .pb3-list .plp-end{min-width:40px}.pb3-list .plp-end strong{font-size:15px}
    }
    /*
     * A phone held upright, the widest ones too (430, 440 px): the title's second line may wrap, over three lines
     * at most; a tool that cannot do anything yet waits out of sight. The title keeps its room: since the pager
     * came to Palletberekening (2026-11-26) three tools beside it left the title 31 to 58 px ("Pallet" over "5"),
     * so the tools go to a second row, on the right, as soon as the title would get under 120 px. One tool
     * (a page as counted: Leeg) stays beside the pager from 375 px. These styles stand some 40 bytes under the 16 kB
     * budget (15.954 B minified): a rule added here needs one merged or dropped elsewhere.
     */
    @media (hover: none) and (max-width: 440px){
      .pb3-title p{white-space:normal;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;line-height:1.3}
      .pb3-tools .pb3-btn:disabled{display:none}
      .pb3-bar{flex-wrap:wrap}.pb3-title{flex:1 1 120px}.pb3-tools{margin-left:auto}
    }
    @media (hover: none) and (max-width: 420px){
      /* The chosen box's card leaves more of the load in sight: the count stands in the list under it. */
      .pb3-pick .pb3-card__here{display:none}
      .pb3-pick .pb3-card__img{width:40px;height:40px}
    }
    /* A wide phone upright (the unfolded Duo): the chosen box's bar in one row where it fits; many colours and buttons wrap. */
    @media (hover: none) and (orientation: portrait) and (min-width: 600px) and (max-width: 1023.98px){
      .pb3-pick{left:12px;right:12px;bottom:18px;transform:none;width:fit-content;margin-inline:auto;flex-direction:row;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px 8px;max-width:calc(100% - 24px);padding:6px 6px 6px 8px}
      .pb3-pick__info{flex:1 1 220px;min-width:0;max-width:340px;padding:0 4px 0 0}
      .pb3-pick__colours{flex:none;max-width:none;padding:0 6px;border-left:1px solid var(--line);border-right:1px solid var(--line)}
      .pb3-pick__actions button{flex:none;min-width:58px;height:52px}
      .pb3-list__body{max-height:min(34vh,340px)}
      .pb3-note{bottom:110px}
    }
    /*
     * A wide touch screen on its side (the unfolded Duo, 867 px; Emre, 2026-11-25: "kan beter en mooier op iPhone
     * Duo"): not the phone's sheet under a low strip of 3D, but a tablet canvas. The load on the left, the panel on
     * the right with the chosen box at its top (its buttons never over the load) and the products under it; on a
     * Duo the two meet on the hinge, --hinge-x from the page's left edge (core/platform/duo-canvas.ts sets it on a Duo).
     */
    @media (hover: none) and (orientation: landscape) and (min-width: 760px) and (max-width: 1023.98px) and (min-height: 560.02px){
      .pb3-main{grid-template-rows:none;grid-template-columns:minmax(0,1fr) clamp(320px,42%,420px)}
      .pb3--duo .pb3-main{grid-template-columns:var(--hinge-x) minmax(0,1fr)}
      .pb3-list{margin-top:0;border-radius:0;border-top:0;border-left:1px solid var(--line);box-shadow:none}
      .pb3-list__bar{pointer-events:none;cursor:default;min-height:0;flex-direction:column;align-items:flex-start;gap:2px;padding:14px calc(16px + var(--safe-r)) 6px 16px}
      .pb3-list__grab,.pb3-list__chev{display:none}
      .pb3-list__hint{white-space:normal}
      .pb3-list__body,.pb3-list--shut .pb3-list__body{display:block;flex:1;max-height:none;padding:4px var(--safe-r) calc(12px + var(--safe-b)) 0}
      /* The phone's card (its column, wide buttons) at the top of the panel instead of over the load. */
      .pb3-list .pb3-pick{position:static;flex:none;margin:12px calc(12px + var(--safe-r)) 2px 12px;padding:12px 10px 8px;border-radius:18px;background:var(--surface)}
      .pb3-note{top:auto;bottom:24px}
    }
  `],
})
export class PalletBuilder {
  private readonly hostBridge = inject(HostBridge);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly items = input.required<readonly BuilderItem[]>();
  readonly carrier = input.required<CarrierKind>();
  readonly spec = input.required<PalletSpec>();
  /**
   * Where a build changed by hand is kept on this device; null keeps nothing. The host's key names everything
   * its count depends on (Palletberekening: carrier, type, height, spill, switch, the cards' omdozen and the
   * page), so a kept build only comes back for the plan it was made on. A build that stands as the page starts
   * (initialBoxes, or empty) is not kept.
   */
  readonly storeKey = input<string | null>(null);
  /** The title over the view: "3D laden", or the pallet shown ("Pallet 2"). */
  readonly heading = input('3D laden');
  readonly label = input('');
  readonly turnable = input(true);
  /** The page shown as Palletberekening counts it: what Automatisch lays (free mode; fixed lays initialBoxes). */
  readonly autoBoxes = input<readonly BuilderBox[] | null>(null);
  /**
   * The omdozen are given (a sales order's pallet): they turn and move, none
   * comes or goes, and Automatisch ("Zoals berekend") lays initialBoxes again.
   */
  readonly fixed = input(false);
  /** The boxes the view starts from where no build is kept under storeKey: the carrier as counted; null starts empty. */
  readonly initialBoxes = input<readonly BuilderBox[] | null>(null);
  /** Changes when another carrier is shown (the next pallet): the build starts again, from the one kept under storeKey, else from initialBoxes. */
  readonly buildKey = input('');
  /** Carriers to page through ("Pallet 1", "Pallet 2") and the one shown; paged asks for another. */
  readonly pages = input<readonly string[]>([]);
  readonly page = input(0);
  readonly paged = output<number>();
  /** A standing line under the figures: what the view does not draw, or how it differs. */
  readonly notice = input<string | null>(null);
  /** A line under the figures only while the page stands as counted: how the count laid it ("In hele lagen gestapeld, zoals geteld"). */
  readonly countedNote = input<string | null>(null);
  /** Pallet | Deense kar over the view (a sales order's, view only): carrierPicked says which, the host shows it. */
  readonly carrierSwitch = input(false);
  readonly carrierPicked = output<CarrierKind>();
  readonly closed = output<void>();
  /**
   * A sales order's laadindeling (2026-12-10): with edit the view opens on the page's draft (resume), says every change
   * (edited: the boxes, also when a page opens), and "Zoals berekend" asks the host (resetAsked). Null: as before.
   */
  readonly edit = input<BuilderEdit | null>(null);
  readonly edited = output<BuilderDraft>();
  readonly resetAsked = output<void>();

  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');

  readonly boxes = signal<BuilderBox[]>([]);
  /** The omdozen set down on the ground beside the carrier, in the order they came (groundLayout places them). */
  readonly ground = signal<BuilderBox[]>([]);
  readonly selected = signal<number | null>(null);
  readonly ready = signal(false);
  readonly failed = signal(false);
  readonly note = signal('');
  readonly canUndo = signal(false);
  readonly chip = signal<{ x: number; y: number; colour: string } | null>(null);
  /** The box under the mouse and where the mouse is in the view. */
  readonly hoverId = signal<number | null>(null);
  private readonly hoverAt = signal({ x: 0, y: 0, width: 0, height: 0 });
  /** The colours the mouse rests on in the panel (a product's head: all of them). */
  private readonly leaning = signal<readonly number[] | null>(null);
  /** Series folded shut in the panel; all open at the start. */
  private readonly shut = signal<ReadonlySet<number>>(new Set());
  /** The panel's photos once loaded: they go on the cartons' labels. */
  private readonly photos = signal<ReadonlyMap<number, HTMLImageElement>>(new Map());
  readonly touch = signal(typeof matchMedia === 'function' && matchMedia('(hover: none)').matches);
  /** The products sheet on a phone: open, or shut to see more of the carrier. */
  readonly listOpen = signal(true);
  /** An iPhone Duo (web app or the iOS app): on its side the view splits on the hinge. */
  readonly duo = typeof document !== 'undefined'
    && (document.documentElement.hasAttribute('data-duo') || document.documentElement.dataset['hostDevice'] === 'duo');
  /** A wide touch screen on its side: the tablet canvas, with the chosen box in the panel (the styles' query, kept live through a fold). */
  private readonly tabletQuery = typeof matchMedia === 'function' ? matchMedia(TABLET_QUERY) : null;
  readonly tablet = signal(this.tabletQuery?.matches ?? false);
  private readonly onTablet = (event: MediaQueryListEvent): void => this.tablet.set(event.matches);

  readonly itemMap = computed(() => new Map(this.items().map((item) => [item.key, item])));
  readonly deck = computed(() => deckOf(this.spec()));
  readonly words = computed(() => CARRIER_WORDS[this.carrier()]);
  readonly one = computed(() => this.words().one);
  /** Palletberekening's carrier names: "Pallet", "Deense kar". */
  readonly carrierOptions: SegmentOption[] = CARRIERS.map((id) => ({ id, label: CARRIER_WORDS[id].title }));
  readonly counts = computed(() => {
    const counts = new Map<number, number>();
    for (const box of this.boxes()) counts.set(box.key, (counts.get(box.key) ?? 0) + 1);
    return counts;
  });
  readonly stats = computed(() => {
    const items = this.itemMap();
    const spec = this.spec();
    let top = 0; let weightKg = 0;
    for (const solid of solidsOf(this.boxes(), items)) top = Math.max(top, solid.y + solid.sy);
    for (const box of this.boxes()) weightKg += items.get(box.key)?.weightKg ?? 0;
    const topCm = Math.round(spec.baseHeightCm + top);
    return {
      /* The weight to hundredths before whole kilograms: added box by box 216,5 kg comes out as 216,4999…, and the plan's row says 217. */
      count: this.boxes().length, topCm, weightKg: Math.round(Math.round(weightKg * 100) / 100),
      tooHigh: topCm > spec.maxHeightCm + 0.5, tooHeavy: weightKg > spec.maxWeightKg + 1e-6,
    };
  });
  /** The given omdozen still stand where they were laid: "Zoals berekend" has nothing to put back. */
  readonly pristine = computed(() => {
    const initial = this.initialBoxes();
    const boxes = this.boxes();
    if (!initial || initial.length !== boxes.length) return false;
    const byId = new Map(boxes.map((box) => [box.id, box]));
    return initial.every((box) => {
      const now = byId.get(box.id);
      return !!now && now.key === box.key && now.up === box.up && now.turned === box.turned
        && Math.abs(now.x - box.x) < 0.01 && Math.abs(now.y - box.y) < 0.01 && Math.abs(now.z - box.z) < 0.01;
    });
  });
  /** The page stands as Automatisch lays it: nothing to lay again. */
  readonly asCounted = computed(() => {
    const auto = this.autoBoxes();
    return !!auto && sameBuild(this.boxes(), settle([...auto], this.itemMap()));
  });
  readonly selectedBox = computed(() => this.boxes().find((box) => box.id === this.selected()) ?? null);
  /** The chosen omdoos when it stands on the ground. */
  readonly selectedGround = computed(() => this.ground().find((box) => box.id === this.selected()) ?? null);
  readonly selectedItem = computed(() => {
    const box = this.selectedBox() ?? this.selectedGround();
    return box ? this.itemMap().get(box.key) ?? null : null;
  });
  /** The ground's boxes in their places, and the ground itself. */
  private readonly groundPlaced = computed(() => groundLayout(this.ground(), this.itemMap(), this.deck(), this.spec().baseHeightCm));

  readonly sidesOf = sidesOf;

  /** The panel: each product once, in Palletberekening's order, its colours under it, with how many stand on the carrier. */
  readonly groups = computed<BuilderGroup[]>(() => {
    const counts = this.counts();
    const groups = new Map<number, BuilderGroup>();
    for (const item of this.items()) {
      let group = groups.get(item.group);
      if (!group) {
        const size = sized(item) ? [`${cm(item.lengthCm)} × ${cm(item.widthCm)} × ${cm(item.heightCm)} cm`] : ['Maten ontbreken'];
        if (sized(item) && item.weightKg > 0) size.push(`${cm(item.weightKg)} kg`);
        group = { key: item.group, section: item.section, title: item.groupTitle, colour: item.colour, photo: item.photo, size: size.join(' · '),
          wanted: item.wanted, count: 0, items: [], keys: [] };
        groups.set(item.group, group);
      }
      group.items.push(item);
      group.keys.push(item.key);
      group.count += counts.get(item.key) ?? 0;
    }
    return [...groups.values()];
  });
  /** The panel's sections: the categories, in the order the products come, as the product list heads them. */
  readonly sections = computed(() => {
    const sections = new Map<string, { name: string | null; groups: BuilderGroup[] }>();
    for (const group of this.groups()) {
      const key = group.section ?? '';
      const section = sections.get(key) ?? { name: group.section, groups: [] };
      section.groups.push(group);
      sections.set(key, section);
    }
    return [...sections.values()];
  });
  private readonly groupOf = computed(() => new Map(this.groups().flatMap((group) => group.items.map((item) => [item.key, group] as const))));
  /** The colours in focus: those under the mouse in the panel. */
  private readonly focus = computed<ReadonlySet<number> | null>(() => {
    const leaning = this.leaning();
    return leaning ? new Set(leaning) : null;
  });
  /** How far every box goes past the carrier. */
  private readonly spills = computed(() => {
    const deck = this.deck();
    return new Map(solidsOf(this.boxes(), this.itemMap()).map((solid) => [solid.id, spillOf(solid, deck)] as const));
  });
  /** "3 steken uit": orange, red when one of them sticks out too much. */
  readonly spillSum = computed(() => {
    let count = 0; let much = false;
    for (const spill of this.spills().values()) {
      if (spill.level === 'none') continue;
      count += 1;
      much ||= spill.level === 'much';
    }
    return { count, much };
  });
  /** The colour whose boxes glow: the one under the mouse, else the chosen one. */
  private readonly marked = computed<ReadonlySet<number> | null>(() => {
    const hovered = this.hoverId();
    const box = hovered === null ? this.selectedBox() ?? this.selectedGround() : this.anyBox(hovered);
    return box ? new Set([box.key]) : null;
  });
  readonly selectedCard = computed(() => {
    const box = this.selectedBox() ?? this.selectedGround();
    return box ? this.card(box) : null;
  });
  /** The card beside the mouse, kept inside the view. */
  readonly tip = computed(() => {
    const id = this.hoverId();
    if (id === null || id === this.selected()) return null;
    const box = this.anyBox(id);
    const card = box ? this.card(box) : null;
    if (!card) return null;
    const at = this.hoverAt();
    const width = 300; const height = 70;
    const x = at.x + 18 + width > at.width ? Math.max(8, at.x - 18 - width) : at.x + 18;
    const y = at.y + 22 + height > at.height ? Math.max(8, at.y - 18 - height) : at.y + 22;
    return { x, y, card };
  });

  private scene: BuilderScene | null = null;
  private readonly sceneReady = signal(false);
  private loaded = false;
  /** The key the boxes on screen are kept under: the storeKey they were started with (a page shown later has its own). */
  private keptKey: string | null = null;
  private nextId = 1;
  private history: Snapshot[] = [];
  /** The drag points at the ground beside the carrier: on letting go the box is set down there. */
  private toGround = false;
  private press: StagePress | null = null;
  private trayPress: TrayPress | null = null;
  /** The boxes a drag works against: the others, settled as if the dragged one were gone. */
  private dragOthers: BuilderBox[] = [];
  private dragSolids: Solid[] = [];
  private target: Target | null = null;
  private readonly pointers = new Set<number>();
  private suppressClick = false;
  private hoverFrame = 0;
  private topObserver: ResizeObserver | null = null;
  private lastHover: PointerEvent | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private opener: HTMLElement | null = null;
  private overlaid = false;

  constructor() {
    /* One pass in order: the carrier (the floor every box stands on), the looks, then the boxes. */
    effect(() => {
      const kind = this.carrier(); const spec = this.spec(); const deck = this.deck();
      const items = this.items(); const map = this.itemMap(); const boxes = this.boxes(); const ground = this.groundPlaced();
      if (!this.sceneReady() || !this.scene) return;
      this.scene.setCarrier(kind, spec, deck);
      this.scene.setItems(items, this.photos());
      this.scene.setGround(ground.area, new Set(ground.boxes.map((box) => box.id)));
      this.scene.setBoxes([...boxes, ...ground.boxes], map);
    });
    effect(() => {
      const id = this.selected();
      if (this.sceneReady()) this.scene?.markPicked(id);
    });
    effect(() => {
      const focus = this.focus(); const marked = this.marked(); const hovered = this.hoverId();
      if (!this.sceneReady() || !this.scene) return;
      this.scene.setFocus(focus, marked);
      this.scene.setHover(hovered);
    });
    effect(() => {
      const levels = new Map<number, SpillLevel>([...this.spills()].map(([id, spill]) => [id, spill.level]));
      if (this.sceneReady()) this.scene?.setSpill(levels);
    });
    /* A build changed by hand stays on this device under the key it was started with (Palletberekening); without one
       nothing is kept. One that stands as the page starts, or holds nothing, is not a build of the user's: nothing is
       kept under its key, so the view opens on the count again. */
    effect(() => {
      const boxes = this.boxes();
      untracked(() => {
        const key = this.keptKey;
        if (!this.loaded || !key) return;
        if (!boxes.length || sameBuild(boxes, this.startBoxes())) dropBuild(key);
        else saveBuild(key, boxes);
      });
    });
    /* Edit mode: every change (and every page as it opens) goes to the host, which keeps the page's draft. */
    effect(() => {
      const boxes = this.boxes(); const ground = this.ground();
      untracked(() => { if (this.loaded && this.edit()) this.edited.emit({ boxes, ground }); });
    });
    /* Another carrier (the next pallet, or other omdozen on this one): start again from what the host gives. */
    effect(() => {
      this.buildKey(); this.storeKey();
      untracked(() => { if (this.loaded) this.restart(); });
    });

    this.tabletQuery?.addEventListener('change', this.onTablet);
    afterNextRender(() => {
      /* As a sheet does: the app's own tab bar goes while the view is open, and the focus comes back after. */
      this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.hostBridge.overlay(true);
      this.overlaid = true;
      void this.start();
    });
    this.destroyRef.onDestroy(() => {
      if (this.overlaid) this.hostBridge.overlay(false);
      this.tabletQuery?.removeEventListener('change', this.onTablet);
      const opener = this.opener;
      queueMicrotask(() => { if (opener?.isConnected) opener.focus({ preventScroll: true }); });
      window.removeEventListener('pointermove', this.move);
      window.removeEventListener('pointerup', this.up);
      window.removeEventListener('pointercancel', this.cancel);
      clearTimeout(this.noteTimer);
      clearTimeout(this.trayPress?.timer);
      document.removeEventListener('touchmove', this.holdScroll);
      cancelAnimationFrame(this.hoverFrame);
      this.topObserver?.disconnect();
      this.scene?.dispose();
      this.scene = null;
    });
  }

  private async start(): Promise<void> {
    const logo = await new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = 'logo-ui.png';
    });
    if (this.destroyRef.destroyed) return;
    const stage = this.stage().nativeElement;
    try {
      const accent = getComputedStyle(this.element.nativeElement).getPropertyValue('--rose').trim();
      this.scene = new BuilderScene(stage, logo, accent);
    } catch {
      this.failed.set(true);
      return;
    }
    /* The figures and the legend over the top of the view: the picture centres under them, a passing note stays below them. */
    const top = stage.querySelector<HTMLElement>('.pb3-top');
    if (top) {
      const measure = () => {
        const inset = top.offsetTop + top.offsetHeight + 6;
        stage.style.setProperty('--pb3-inset', `${inset}px`);
        this.scene?.setInsetTop(inset);
      };
      measure();
      this.topObserver = new ResizeObserver(measure);
      this.topObserver.observe(top);
    }
    stage.addEventListener('pointerdown', this.down, { capture: true });
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
    /* While a held colour is dragged out, the panel must not scroll under the finger. */
    document.addEventListener('touchmove', this.holdScroll, { passive: false });

    this.keptKey = this.storeKey();
    const stored = this.opening();
    const down = this.openingGround();
    this.nextId = [...stored, ...down].reduce((max, box) => Math.max(max, box.id), 0) + 1;
    this.ground.set(down);
    this.boxes.set(stored);
    this.loaded = true;
    this.sceneReady.set(true);
    this.ready.set(true);
    /* Opened from a menu or a sheet that just shut: their own focus return has landed by now. */
    const now = document.activeElement;
    if ((!this.opener || this.opener === document.body || !this.opener.isConnected)
        && now instanceof HTMLElement && now !== document.body && !this.element.nativeElement.contains(now)) this.opener = now;
    this.element.nativeElement.querySelector<HTMLElement>('.pb3-close')?.focus({ preventScroll: true });
  }

  /** Another carrier to show: what was chosen, dragged or undone here belonged to the one before. */
  private restart(): void {
    this.dropPress();
    this.endTrayDrag();
    this.selected.set(null);
    this.hoverId.set(null);
    this.history = [];
    this.canUndo.set(false);
    clearTimeout(this.noteTimer);
    this.note.set('');
    this.keptKey = this.storeKey();
    const boxes = this.opening();
    const down = this.openingGround();
    this.nextId = [...boxes, ...down].reduce((max, box) => Math.max(max, box.id), 0) + 1;
    this.ground.set(down);
    this.boxes.set(boxes);
  }

  /** The ground as the page opens: in edit mode the host's draft of it, else empty. */
  private openingGround(): BuilderBox[] {
    return [...(this.edit()?.resumeGround ?? [])];
  }

  /** A box on the carrier or on the ground. */
  private anyBox(id: number | null): BuilderBox | null {
    if (id === null) return null;
    return this.boxes().find((box) => box.id === id) ?? this.ground().find((box) => box.id === id) ?? null;
  }

  /** The carrier as the host gives it: what the view shows where nothing of the user's is kept. */
  private startBoxes(): BuilderBox[] {
    return settle([...(this.initialBoxes() ?? [])], this.itemMap());
  }

  /** What the view opens on: the build kept under the key (the user's own, made on this very count), else the carrier as the host gives it. */
  private opening(): BuilderBox[] {
    const resume = this.edit()?.resume;
    if (resume) return settle([...resume], this.itemMap());
    const key = this.keptKey;
    const kept = key ? settle(loadBuild(key, this.itemMap()), this.itemMap()) : [];
    return kept.length ? kept : this.startBoxes();
  }

  /** The previous or next carrier of the pages. */
  turnPage(step: -1 | 1): void {
    const next = this.page() + step;
    if (next >= 0 && next < this.pages().length) this.paged.emit(next);
  }

  isSized(item: BuilderItem): boolean {
    return sized(item);
  }

  placedText(item: BuilderItem): string {
    if (!sized(item)) return 'Maten ontbreken';
    const placed = this.counts().get(item.key) ?? 0;
    return item.wanted ? `${placed.toLocaleString('nl-BE')} van ${item.wanted.toLocaleString('nl-BE')}` : `${placed.toLocaleString('nl-BE')} erop`;
  }

  frameView(): void {
    this.scene?.frameView();
  }

  /**
   * "58,5 × 40 × 34 cm · 12 kg · op de zij", and "6 van 40 op deze kar ·
   * 36 stuks" for the product; with colours "3 Navy · 9 van 40 op deze kar".
   */
  private card(box: BuilderBox): BoxCard | null {
    const item = this.itemMap().get(box.key);
    if (!item) return null;
    const group = this.groupOf().get(item.key);
    const size = [`${cm(item.lengthCm)} × ${cm(item.widthCm)} × ${cm(item.heightCm)} cm`];
    if (item.weightKg > 0) size.push(`${cm(item.weightKg)} kg`);
    if (box.up !== 'h') size.push(box.up === 'w' ? 'op de zij' : 'op de korte kant');
    const total = group?.count ?? this.counts().get(item.key) ?? 0;
    const here: string[] = [];
    if (group && group.items.length > 1) here.push(`${(this.counts().get(item.key) ?? 0).toLocaleString('nl-BE')} ${item.colourName ?? 'zonder kleur'}`);
    if (this.ground().some((candidate) => candidate.id === box.id)) {
      const down = this.ground().length;
      here.push(`Op de grond${down > 1 ? ` · ${down.toLocaleString('nl-BE')} omdozen op de grond` : ''}`);
    }
    here.push(`${total.toLocaleString('nl-BE')}${item.wanted ? ` van ${item.wanted.toLocaleString('nl-BE')}` : ''} op deze ${this.one()}`);
    if (item.units && !(group && group.items.length > 1)) {
      const pieces = total * item.units.per;
      here.push(`${pieces.toLocaleString('nl-BE')} ${pieces === 1 ? item.units.one : item.units.other}`);
    }
    const spill = this.spills().get(box.id);
    const warning = spill ? spillText(spill) : null;
    const text = warning ?? (spill ? allowedText(spill) : null);
    return {
      item, size: size.join(' · '), here: here.join(' · '), colours: (group?.items ?? [item]).filter(sized),
      spill: text && spill ? { text, much: spill.level === 'much', allowed: !warning } : null,
    };
  }

  /** The mouse over the view: the box under it, once a frame. */
  hover(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    if (event.buttons || this.press || this.trayPress?.active || !this.scene || event.target !== this.scene.canvas) {
      if (this.hoverId() !== null) this.hoverId.set(null);
      return;
    }
    this.lastHover = event;
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      const last = this.lastHover;
      if (!last || !this.scene) return;
      const rect = this.stage().nativeElement.getBoundingClientRect();
      this.hoverAt.set({ x: last.clientX - rect.left, y: last.clientY - rect.top, width: rect.width, height: rect.height });
      this.hoverId.set(this.scene.boxAt(last.clientX, last.clientY));
    });
  }

  unhover(): void {
    this.lastHover = null;
    this.hoverId.set(null);
  }

  /** The mouse on a product's head or on one colour in the panel: those colours in focus while it rests there. */
  lean(event: PointerEvent, keys: readonly number[] | null): void {
    if (event.pointerType === 'mouse') this.leaning.set(keys);
  }

  isOpen(group: BuilderGroup): boolean {
    return !this.shut().has(group.key);
  }

  /** A series head folds its colours open or shut, as in the product list. */
  toggle(group: BuilderGroup): void {
    this.shut.update((shut) => {
      const next = new Set(shut);
      if (next.has(group.key)) next.delete(group.key); else next.add(group.key);
      return next;
    });
  }

  /** "Rood · DOM-12X25-RD": a product with one colour, as the product list writes it. */
  rowMeta(item: BuilderItem): string {
    return [item.colourName, item.sku].filter((part): part is string => !!part).join(' · ');
  }

  /**
   * A photo has loaded: it goes on the labels (only an image the canvas may
   * read). A series head's photo serves its colours that have none of their
   * own; a colour's own photo (own = true) wins.
   */
  photoLoaded(keys: readonly number[], event: Event, own: boolean): void {
    const image = event.target as HTMLImageElement;
    const source = image.currentSrc || image.src;
    let readable = source.startsWith('blob:') || source.startsWith('data:');
    try { readable ||= new URL(source, location.href).origin === location.origin; } catch { /* not a URL */ }
    if (!readable || !image.naturalWidth) return;
    const photos = this.photos();
    const take = keys.filter((key) => photos.get(key) !== image && (own || !photos.has(key)));
    if (!take.length) return;
    this.photos.update((current) => {
      const next = new Map(current);
      for (const key of take) next.set(key, image);
      return next;
    });
  }

  /** The chosen box becomes another colour of the same product (the same omdoos). */
  recolour(item: BuilderItem): void {
    const box = this.selectedBox();
    if (!box || box.key === item.key || this.fixed()) return;
    this.commit(this.boxes().map((other) => (other.id === box.id ? { ...other, key: item.key } : other)));
    this.hostBridge.haptic('selection');
  }

  /* ------------------------------------------------------------------ edits */

  /** A change of the carrier's boxes, and of the ground's when given; one step for Ongedaan. */
  private commit(next: BuilderBox[], ground?: BuilderBox[]): void {
    this.history.push({ boxes: this.boxes(), ground: this.ground() });
    if (this.history.length > HISTORY) this.history.shift();
    this.canUndo.set(true);
    if (ground) this.ground.set(ground);
    this.boxes.set(next);
  }

  undo(): void {
    const previous = this.history.pop();
    if (!previous) return;
    this.ground.set(previous.ground);
    this.boxes.set(previous.boxes);
    if (!this.anyBox(this.selected())) this.selected.set(null);
    this.canUndo.set(this.history.length > 0);
  }

  clearAll(): void {
    if ((!this.boxes().length && !this.ground().length) || this.fixed()) return;
    this.commit([], []);
    this.selected.set(null);
  }

  /** The chosen omdoos off the carrier onto the ground beside it (what stood on it drops). */
  toGroundNow(): void {
    const box = this.selectedBox();
    if (!box) return;
    this.scene?.animateNext(new Set([box.id]));
    this.commit(settle(this.boxes().filter((other) => other.id !== box.id), this.itemMap()), [...this.ground(), box]);
    this.hostBridge.haptic('selection');
  }

  /** The chosen omdoos from the ground back onto the carrier: where one more of it would go (as a tap sets it), else on top in the middle. */
  fromGround(): void {
    const box = this.selectedGround();
    const item = box ? this.itemMap().get(box.key) : undefined;
    if (!box || !item) return;
    const deck = this.deck();
    const solids = solidsOf(this.boxes(), this.itemMap());
    const spot = tapSpot(solids, item, box.up, deck);
    const place = spot ?? { ...landing(solids, extentOf(item, box.up, box.turned), deck.lengthCm / 2, deck.widthCm / 2, deck, null), up: box.up, turned: box.turned };
    this.scene?.animateNext(new Set([box.id]));
    this.commit([...this.boxes(), { ...box, x: place.x, y: place.y, z: place.z, up: place.up, turned: place.turned }],
      this.ground().filter((other) => other.id !== box.id));
    const spill = spillText(spillOf({ x: place.x, y: place.y, z: place.z, ...extentOf(item, place.up, place.turned) }, deck));
    if (spill) this.say(spill); else this.hostBridge.haptic('selection');
  }

  autoFill(): void {
    if (this.fixed()) {
      /* Edit mode: every page back as it opened, which is the host's (a box may have gone to another page). */
      if (this.edit()) { this.resetAsked.emit(); return; }
      /* Zoals berekend: the given omdozen back where the count puts them (undo brings the moved ones back). */
      const initial = this.initialBoxes();
      if (!initial?.length) return;
      this.commit(settle([...initial], this.itemMap()), []);
      this.selected.set(null);
      this.hostBridge.haptic('success');
      return;
    }
    /* The page as Palletberekening counts it (the host's autoBoxes): the plan's own carrier, not whatever the packer makes of the cards. */
    const counted = this.autoBoxes();
    if (!counted?.length) { this.say('Hier valt niets automatisch te vullen'); return; }
    const filled = settle([...counted], this.itemMap());
    this.nextId = Math.max(this.nextId, filled.reduce((max, box) => Math.max(max, box.id), 0) + 1);
    this.scene?.animateNext(null);
    this.commit(filled, []);
    this.selected.set(null);
    this.hostBridge.haptic('success');
  }

  /**
   * One more omdoos of this product, on this side: on the place tapSpot gives. When there is none, or that place
   * is partly in the air (spotHangs), and the carrier holds only omdozen of its size, they are laid again in the
   * count's own layers with the new one (relaidWithOne: one step for Ongedaan, the standing ones glide to their
   * places), so a page as counted takes taps up to the card's count and nothing rests half on a box. When no place
   * (or only one partly in the air) and no layers take one more, they are loaded again as full as they go with the
   * new one (packedWithOne, as Automatisch lays them: the card's full carrier, 14 steelrozen where the layers stop
   * at 12). Else the place stands, or there is none. It is chosen, and it is said when the load is now past the carrier's weight (it
   * stands all the same).
   */
  private addBox(item: BuilderItem, up: CartonUp): void {
    if (this.boxes().length + this.ground().length >= MAX_BUILDER_BOXES) { this.say('Dat zijn genoeg omdozen'); return; }
    const id = this.nextId;
    const solids = solidsOf(this.boxes(), this.itemMap());
    const spot = tapSpot(solids, item, up, this.deck());
    const hangs = !!spot && spotHangs(solids, item, spot);
    const relaid = spot && !hangs ? null : relaidWithOne(this.boxes(), this.itemMap(), item, id, this.deck());
    /* No place, or one partly in the air, and the layers take no more: as full as it goes (second review of 2026-11-27: a
       hanging place stood where the packer carries every omdoos in full). */
    const packed = (!spot || hangs) && !relaid
      ? packedWithOne(this.boxes(), this.itemMap(), item, id, this.deck(), this.spec().maxWeightKg, this.turnable() ? ALL_SIDES : UPRIGHT) : null;
    const moved = relaid ?? packed;
    if (!spot && !moved) { this.say(`Geen plaats meer op deze ${this.one()}`); return; }
    this.nextId = id + 1;
    if (moved) this.scene?.animateNext(new Set(this.boxes().map((box) => box.id)));
    this.commit(moved ?? [...this.boxes(), { id, key: item.key, ...spot! }]);
    this.selected.set(id);
    if (item.weightKg > 0 && this.stats().tooHeavy) {
      this.say(`Meer dan ${this.spec().maxWeightKg.toLocaleString('nl-BE')} kg op deze ${this.one()}`);
    } else if (relaid) this.say('Opnieuw gestapeld in hele lagen');
    else if (packed) this.say('Opnieuw gestapeld, zo vol mogelijk');
    else this.hostBridge.haptic('selection');
  }

  /** Tap on a product: one omdoos on the next free place, on the side Palletberekening counts it. */
  addOne(item: BuilderItem): void {
    if (sized(item) && !this.fixed()) this.addBox(item, item.up);
  }

  turn(): void {
    const box = this.selectedBox();
    if (box) this.reshape(box, box.up, !box.turned);
  }

  /** The next side the omdoos can stand on. */
  tipOver(): void {
    const box = this.selectedBox();
    const item = this.selectedItem();
    if (!box || !item || !this.turnable()) return;
    const sides = sidesOf(item);
    if (sides.length < 2) return;
    this.reshape(box, sides[(sides.indexOf(box.up) + 1) % sides.length], box.turned);
  }

  copy(): void {
    const box = this.selectedBox();
    const item = this.selectedItem();
    if (box && item && !this.fixed()) this.addBox(item, box.up);
  }

  remove(): void {
    const down = this.selectedGround();
    if (down && !this.fixed()) {
      this.commit(this.boxes(), this.ground().filter((other) => other.id !== down.id));
      this.selected.set(null);
      return;
    }
    const box = this.selectedBox();
    if (!box || this.fixed()) return;
    this.commit(settle(this.boxes().filter((other) => other.id !== box.id), this.itemMap()));
    this.selected.set(null);
  }

  /**
   * Turned or tipped where it stands (Emre, 2026-11-25: "kantelen niet zo
   * goed"): it keeps its place and its middle, and what stands on it goes up
   * or down with its top, as a stack does when a box under it is laid on its
   * side. Where the new shape runs into a neighbour it goes to the nearest
   * free place instead (what stood on it drops into the gap), and only when
   * there is none under the height on top of the load. It always turns: what
   * sticks out shows orange or red, and the card says how far (2026-11-15).
   */
  private reshape(box: BuilderBox, up: CartonUp, turned: boolean): void {
    const items = this.itemMap();
    const item = items.get(box.key);
    if (!item) return;
    const deck = this.deck();
    const before = extentOf(item, box.up, box.turned);
    const after = extentOf(item, up, turned);
    const centreX = box.x + before.sx / 2; const centreZ = box.z + before.sz / 2;
    const all = solidsOf(this.boxes(), items);
    const riders = ridersOf(all, box.id);
    const rest = all.filter((solid) => solid.id !== box.id && !riders.has(solid.id));
    const turnedBox = { ...box, up, turned };

    /* In place: the same floor, the same middle, kept on the carrier where it fits on it: inside the real floor
       first, and within the carrier's spill only where the place inside runs into a neighbour (a box of a layer
       that hangs over stays in its row when it turns). */
    const xs = placesNear(centreX - after.sx / 2, after.sx, deck.lengthCm, deck.spillXCm);
    const zs = placesNear(centreZ - after.sz / 2, after.sz, deck.widthCm, deck.spillZCm);
    /* What stands on it goes up with its top; neither it nor they may run into anything else (a box resting on a taller neighbour). */
    const rise = after.sy - before.sy;
    const raised = rise > 0 ? all.filter((solid) => riders.has(solid.id)).map((solid) => ({ ...solid, y: solid.y + rise })) : [];
    const blocked = raised.length > 0 && rest.some((solid) => raised.some((rider) => collides(solid, rider)));
    const places = insideFirst(xs, zs).map(([x, z]) => ({ id: box.id, x: round(x), y: box.y, z: round(z), ...after }));
    const here = blocked ? undefined : places.find((place) => !rest.some((solid) => collides(solid, place)));
    if (here) {
      const moved = new Set([box.id, ...riders]);
      const next = this.boxes().map((other) => other.id === box.id ? { ...turnedBox, x: here.x, z: here.z }
        : riders.has(other.id) && rise > 0 ? { ...other, y: round(other.y + rise) } : other);
      this.scene?.animateNext(moved);
      this.commit(settle(next, items));
      const spill = spillOf(here, deck);
      const text = [riders.size && rise > 0.05 ? `Wat erop staat gaat ${cm(Math.ceil(rise * 2) / 2)} cm omhoog` : null, spillText(spill)]
        .filter((part): part is string => !!part).join(' · ');
      if (text) this.say(text); else this.hostBridge.haptic('selection');
      return;
    }

    /* No room there: lifted out, what stood on it drops, and it goes to the nearest place it fits, else on top. */
    const others = settle(this.boxes().filter((other) => other.id !== box.id), items);
    const solids = solidsOf(others, items);
    const spot = nearestSpot(solids, after, centreX, centreZ, box.y, deck);
    const land = spot ?? landing(solids, after, centreX, centreZ, deck, null);
    this.scene?.animateNext(new Set([box.id]));
    this.commit(settle([...others, { ...turnedBox, x: land.x, y: land.y, z: land.z }], items));
    const where = spot ? 'Geen plaats waar hij stond: hij staat nu ernaast' : 'Past nergens tussen: hij staat er nu bovenop';
    const text = [where, spillText(spillOf({ x: land.x, y: land.y, z: land.z, ...after }, deck))].filter((part): part is string => !!part).join(' · ');
    this.say(text);
  }

  private say(text: string): void {
    this.note.set(text);
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.set(''), 2400);
    this.hostBridge.haptic('warning');
  }

  /* ---------------------------------------------------------------- pointer */

  /**
   * A press on the 3D view, before the camera sees it: on a box the camera
   * stays put. Only a press on the canvas itself: the bar, its buttons and
   * the figures lie over the view, and a press there is theirs (taken as a
   * tap on the view, it chose the box behind or none before the button's
   * click came, so Draai, Kantel and the rest did nothing; 2026-11-15).
   */
  private readonly down = (event: PointerEvent): void => {
    if (!this.scene || event.target !== this.scene.canvas) return;
    this.pointers.add(event.pointerId);
    if (this.pointers.size > 1) { this.dropPress(); return; }
    if (this.trayPress?.active) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.touch.set(event.pointerType === 'touch');
    this.hoverId.set(null);
    const id = this.scene.boxAt(event.clientX, event.clientY);
    const movable = id !== null && (event.pointerType !== 'touch' || id === this.selected());
    this.press = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moving: false, movable };
    if (movable) {
      this.scene.orbit = false;
      this.selected.set(id);
      try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    }
  };

  private readonly move = (event: PointerEvent): void => {
    if (this.trayPress?.pointerId === event.pointerId) { this.trayMove(event); return; }
    const press = this.press;
    if (!press || press.pointerId !== event.pointerId || !press.movable || !this.scene) return;
    const box = this.anyBox(press.id);
    const item = box ? this.itemMap().get(box.key) : undefined;
    if (!box || !item) return;
    if (!press.moving) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START_PX) return;
      press.moving = true;
      /* From the ground every box on the carrier stays; from the carrier what stood on it drops. */
      this.dragOthers = settle(this.boxes().filter((other) => other.id !== box.id), this.itemMap());
      this.dragSolids = solidsOf(this.dragOthers, this.itemMap());
      this.scene.hide(box.id);
    }
    /* Over the ground beside the carrier: set down there, its ghost on the next free place of the ground. */
    this.toGround = this.scene.groundAt(event.clientX, event.clientY);
    if (this.toGround) {
      this.target = null;
      const onGround = this.ground().some((other) => other.id === box.id);
      const laid = groundLayout(onGround ? this.ground() : [...this.ground(), box], this.itemMap(), this.deck(), this.spec().baseHeightCm);
      const at = laid.boxes.find((other) => other.id === box.id);
      this.scene.showGhost(item, at ?? null, 'none');
      return;
    }
    this.target = this.aimAt(event, item, box.up, box.turned);
  };

  private readonly up = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.trayPress?.pointerId === event.pointerId) { this.trayUp(event); return; }
    const press = this.press;
    if (!press || press.pointerId !== event.pointerId) return;
    this.press = null;
    if (this.scene) this.scene.orbit = true;
    if (!press.movable) {
      /* A tap chooses the box under it (nothing: none); a drag turned the view. */
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START_PX) {
        this.selected.set(press.id);
        if (press.id !== null) this.hostBridge.haptic('selection');
      }
      return;
    }
    if (!press.moving) return;
    this.scene?.hide(null);
    this.scene?.showGhost(null, null, 'none');
    const target = this.target;
    const toGround = this.toGround;
    this.target = null;
    this.toGround = false;
    const box = this.anyBox(press.id);
    if (!box) return;
    const onGround = this.ground().some((other) => other.id === box.id);
    if (toGround) {
      /* Set down on the ground (from the ground onto the ground: it stays where it was). */
      if (onGround) return;
      this.commit(settle(this.dragOthers, this.itemMap()), [...this.ground(), box]);
      this.hostBridge.haptic('selection');
      return;
    }
    if (!target) return;
    const placed = { ...box, x: target.x, y: target.y, z: target.z };
    if (onGround) this.commit(settle([...this.boxes(), placed], this.itemMap()), this.ground().filter((other) => other.id !== box.id));
    else this.commit(settle([...this.dragOthers, placed], this.itemMap()));
    const text = spillText(target.spill);
    if (text) this.say(text); else this.hostBridge.haptic('selection');
  };

  private readonly cancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.trayPress?.pointerId === event.pointerId) { this.endTrayDrag(); return; }
    if (this.press?.pointerId === event.pointerId) this.dropPress();
  };

  private dropPress(): void {
    if (!this.press) return;
    this.press = null;
    this.target = null;
    this.toGround = false;
    if (this.scene) { this.scene.orbit = true; this.scene.hide(null); this.scene.showGhost(null, null, 'none'); }
  }

  trayDown(event: PointerEvent, item: BuilderItem): void {
    if (!sized(item) || this.fixed() || (event.pointerType === 'mouse' && event.button !== 0) || !this.scene) return;
    if ((event.target as Element).closest('.pb3-add')) return;
    clearTimeout(this.trayPress?.timer);
    const touch = event.pointerType !== 'mouse';
    this.touch.set(event.pointerType === 'touch');
    const press: TrayPress = { item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, touch, active: false, timer: undefined };
    /* A finger lifts the omdoos after holding still; moving first scrolls the panel. */
    if (touch) press.timer = setTimeout(() => this.lift(press, event.clientX, event.clientY), HOLD_MS);
    this.trayPress = press;
  }

  /** The omdoos comes off the panel: under the finger or the mouse until it lands. */
  private lift(press: TrayPress, x: number, y: number): void {
    if (this.trayPress !== press || press.active) return;
    press.active = true;
    this.dragOthers = this.boxes();
    this.dragSolids = solidsOf(this.dragOthers, this.itemMap());
    this.selected.set(null);
    this.chip.set({ x, y, colour: press.item.colourHex || press.item.colour });
    this.hostBridge.haptic('medium');
  }

  /** A touchmove while a held colour is out: the page must not scroll. */
  private readonly holdScroll = (event: TouchEvent): void => {
    if (this.trayPress?.active && event.cancelable) event.preventDefault();
  };

  trayClick(item: BuilderItem): void {
    if (this.suppressClick) { this.suppressClick = false; return; }
    this.addOne(item);
  }

  private trayMove(event: PointerEvent): void {
    const press = this.trayPress;
    if (!press || !this.scene) return;
    if (!press.active) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START_PX) return;
      /* A finger that moves before it held still scrolls the panel: no drag. */
      if (press.touch) { clearTimeout(press.timer); this.trayPress = null; return; }
      this.lift(press, event.clientX, event.clientY);
      try { (event.target as Element).setPointerCapture?.(event.pointerId); } catch { /* already captured */ }
    }
    const over = this.scene.contains(event.clientX, event.clientY);
    this.chip.set(over ? null : { x: event.clientX, y: event.clientY, colour: press.item.colourHex || press.item.colour });
    this.target = over ? this.aimAt(event, press.item, press.item.up, this.trayTurned(press.item)) : null;
    if (!over) this.scene.showGhost(null, null, 'none');
  }

  /**
   * A drag from the panel lies straight, unless only a quarter turn fits within the floor and its allowance: a
   * 58 × 59 omdoos across the kar's 54,5 + 2 × 2 (final look of 2026-11-26: it landed 59 across, orange, while the
   * card counts it turned).
   */
  private trayTurned(item: BuilderItem): boolean {
    const deck = this.deck();
    const fits = (turned: boolean) => {
      const extent = extentOf(item, item.up, turned);
      return extent.sx <= deck.lengthCm + 2 * deck.spillXCm + 1e-6 && extent.sz <= deck.widthCm + 2 * deck.spillZCm + 1e-6;
    };
    return !fits(false) && fits(true);
  }

  private trayUp(event: PointerEvent): void {
    const press = this.trayPress;
    clearTimeout(press?.timer);
    if (!press?.active) {
      /* A tap on the colour (not on its +, which has its own click): one omdoos on the next free place. */
      this.trayPress = null;
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START_PX) this.addOne(press.item);
      return;
    }
    this.suppressClick = true;
    setTimeout(() => (this.suppressClick = false), 350);
    const target = this.target;
    this.endTrayDrag();
    if (!target || !this.scene?.contains(event.clientX, event.clientY)) return;
    if (this.boxes().length + this.ground().length >= MAX_BUILDER_BOXES) { this.say('Dat zijn genoeg omdozen'); return; }
    const box: BuilderBox = { id: this.nextId++, key: press.item.key, x: target.x, y: target.y, z: target.z, up: target.up, turned: target.turned };
    this.commit([...this.boxes(), box]);
    this.selected.set(box.id);
    const text = spillText(target.spill);
    if (text) this.say(text); else this.hostBridge.haptic('selection');
  }

  private endTrayDrag(): void {
    clearTimeout(this.trayPress?.timer);
    this.trayPress = null;
    this.target = null;
    this.chip.set(null);
    this.scene?.showGhost(null, null, 'none');
  }

  /** The ghost under the pointer: where this box would land, and whether it may. */
  private aimAt(event: PointerEvent, item: BuilderItem, up: CartonUp, turned: boolean): Target | null {
    const scene = this.scene;
    if (!scene) return null;
    const extent = extentOf(item, up, turned);
    const aim = scene.aim(event.clientX, event.clientY, extent, this.dragSolids, null);
    if (!aim) { scene.showGhost(null, null, 'none'); return null; }
    const land = landing(this.dragSolids, extent, aim.centreX, aim.centreZ, this.deck(), null);
    const target: Target = { ...land, up, turned };
    scene.showGhost(item, target, land.spill.level);
    return target;
  }


  /* --------------------------------------------------------------- keyboard */

  key(event: KeyboardEvent): void {
    if (event.key === 'Tab') { this.keepFocus(event); return; }
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); this.undo(); return; }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        if (this.press || this.trayPress) { this.dropPress(); this.endTrayDrag(); }
        else if (this.selected() !== null) this.selected.set(null);
        else this.closed.emit();
        return;
      case 'r': case 'R': this.turn(); return;
      case 't': case 'T': case 'k': case 'K': this.tipOver(); return;
      case 'd': case 'D': case '+': this.copy(); return;
      case 'PageUp': case 'PageDown':
        if (this.pages().length > 1) { event.preventDefault(); this.turnPage(event.key === 'PageUp' ? -1 : 1); }
        return;
      case 'Delete': case 'Backspace':
        if (this.selected() !== null && !this.fixed()) { event.preventDefault(); this.remove(); }
        return;
      case 'g': case 'G':
        if (this.selectedBox()) this.toGroundNow(); else if (this.selectedGround()) this.fromGround();
        return;
    }
  }

  /**
   * Tab stays in the view, which covers everything: inside a sheet (a sales
   * order's Transport & levering) it went on to the sheet's own buttons under it.
   */
  private keepFocus(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const root = this.element.nativeElement.querySelector<HTMLElement>('.pb3');
    if (!root) return;
    const focusable = [...root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!root.contains(active)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }
}
