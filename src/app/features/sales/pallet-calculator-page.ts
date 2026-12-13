import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthImage } from '../../core/api/auth-image';
import { CatalogApi } from '../../core/api/catalog-api';
import { messageOf } from '../../core/api/errors';
import type { Category, PalletProfile, Product, ProductFamily } from '../../core/api/models';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { HostBridge } from '../../core/platform/host-bridge';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { scrollBehavior } from '../../shared/motion';
import { PageHeader } from '../../shared/page-header';
import { CbmPipe, NumPipe } from '../../shared/pipes';
import { salesPhotoUrl } from '../../shared/sales-photo';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { effectiveOrderStep } from '../products/product-order-step';
import { capitalize, productSalesUnit } from '../products/product-sales-unit';
import { PalletBrowser } from './pallet-browser';
import { PalletBuilder } from './pallet-builder';
import { deckOf, packedFill, settle, type BuilderBox, type BuilderItem } from './pallet-builder-model';
import {
  palletBrowserSections, rememberRecent, tilesByProduct, type PalletBrowserColour, type PalletBrowserTile,
} from './pallet-browser-model';
import { ALL_SIDES, UPRIGHT } from './pallet-pack';
import { fullLoad, fullLoadWords, type FullLoad } from './pallet-full';
import { bestPlan, countedPlan, shareFullPallet, type CountedPlan, type PackLine } from './pallet-packed-plan';
import { builderStoreKey, plan3d, planLoads, planPage } from './pallet-plan-3d';
import { PALLET_PRODUCT_COLOURS } from './pallet-stack';
import {
  CARRIERS, CARRIER_WORDS, CONTAINERS, KAR_FORMER_STANDARD_CM, KAR_HEIGHT_LIMIT_CM, KAR_LENGTH_CM, KAR_MAX_HEIGHT_CM, KAR_MAX_WEIGHT_KG, KAR_POST_HEIGHT_CM, KAR_WIDTH_CM,
  MAX_PLANNED_PALLETS, PALLET_CHOICES, PALLET_FORMER_STANDARD_CM, PALLET_MAX_HEIGHT_CM, SPILL_LIMIT_CM, STANDARD_SPILL_CM, cartonCbm, cartonsFor, clampKarHeight, clampPalletHeight,
  clampSpill, containerCapacity, containerFill, joinUnbroken, karSpec, palletFitTurnable, palletFitUpright, palletHeightLimit, palletSpec, productUnits, roomWithoutExtraPallet, separatePallets, specSpillCm, startUnit, unitsPerCarton,
  type CalcUnit, type CarrierKind, type CarrierWords, type ContainerCapacity, type ContainerChoice, type PalletFit, type PalletSpec, type PlanLine, type ProductUnits,
} from './pallet-calculator-model';

/** One picked product: what was typed, in which unit, and its colour on the pallets. */
interface CalcRow {
  productId: number;
  quantity: number | null;
  unit: CalcUnit;
  slot: number;
}

interface CalcLine {
  row: CalcRow;
  product: Product;
  /** The tile the product folds into; null only when the catalogue lost it. */
  tile: PalletBrowserTile | null;
  /** The range name and the tile's label, plus the colour when two rows share a tile. */
  title: string;
  colours: PalletBrowserColour[];
  colour: string;
  photo: string | null;
  units: ProductUnits;
  /** The pieces column: "Stuks", "Bowls". */
  pieceLabel: string;
  unitOptions: SegmentOption[];
  unit: CalcUnit;
  /** Whole layers on one side: what the plan's layers, Verdeel and the 3D taps count with. */
  fit: PalletFit;
  /** A full carrier as the packer loads it (pallet-full.ts): the figure the card and its tile show. */
  full: FullLoad;
  containers: { container: ContainerChoice; capacity: ContainerCapacity | null }[];
  cartons: number;
  plan: PlanLine;
  cbm: number | null;
  weightKg: number;
  /** Missing data or a carton that fits no pallet, in words; null when the numbers stand. */
  problem: string | null;
}

interface PalletGroup {
  from: number;
  to: number;
  full: boolean;
  fill: number;
  heightCm: number;
  weightKg: number;
  blocks: { colour: string; pct: number }[];
  parts: { name: string; cartons: number; colour: string }[];
}

const STORAGE_KEY = 'enrosed.palletCalculator';
const UNITS: readonly CalcUnit[] = ['carton', 'display', 'piece'];
const MAX_ROWS = 12;
const MAX_RECENT = 12;
const collator = new Intl.Collator('nl-BE', { numeric: true, sensitivity: 'base' });

function problemText(problem: string, words: CarrierWords): string {
  switch (problem) {
    case 'afmetingen ontbreken': return 'Omdoosmaten ontbreken';
    case 'doos past niet op de pallet': return `Omdoos te groot voor deze ${words.one}`;
    case 'te hoog of te zwaar': return 'Omdoos te hoog of te zwaar';
    default: return problem;
  }
}

function cm(value: number): string {
  return value.toLocaleString('nl-BE', { maximumFractionDigits: 1 });
}

function count(value: number, one: string, other: string): string {
  return `${value.toLocaleString('nl-BE')} ${value === 1 ? one : other}`;
}

function storedRow(value: unknown): value is CalcRow {
  const row = value as Partial<CalcRow> | null;
  return !!row && Number.isSafeInteger(row.productId) && UNITS.includes(row.unit as CalcUnit)
    && (row.quantity === null || (Number.isSafeInteger(row.quantity) && (row.quantity as number) >= 0))
    && Number.isSafeInteger(row.slot) && (row.slot as number) >= 0;
}

/** The row back at its place, in its own colour unless a newer card took it; null when it cannot come back. */
function withRow(rows: readonly CalcRow[], row: CalcRow, index: number): CalcRow[] | null {
  if (rows.length >= MAX_ROWS || rows.some((other) => other.productId === row.productId)) return null;
  const used = new Set(rows.map((other) => other.slot % PALLET_PRODUCT_COLOURS.length));
  const free = PALLET_PRODUCT_COLOURS.findIndex((_, slot) => !used.has(slot));
  const slot = !used.has(row.slot % PALLET_PRODUCT_COLOURS.length) ? row.slot : free < 0 ? rows.length : free;
  const next = [...rows];
  next.splice(Math.min(index, next.length), 0, { ...row, slot });
  return next;
}

/** A card's fit on a carrier. "Omdozen mogen kantelen" off: upright only, also where a quote would lay an omdoos down. */
function cardFit(product: Product, pallet: PalletSpec, turnable: boolean): PalletFit {
  return turnable ? palletFitTurnable(product.carton, pallet) : palletFitUpright(product.carton, pallet);
}

/**
 * A card's full carrier (2026-11-27): as many omdozen as the packer loads on one, on the sides the switch allows,
 * at least the card's layers. 12 Steelrozen - Display at 230 cm: 14, where the layers count 12 on the side.
 */
function cardFull(product: Product, pallet: PalletSpec, turnable: boolean, fit: PalletFit): FullLoad {
  return fullLoad(product.carton, pallet, turnable ? ALL_SIDES : UPRIGHT, fit);
}

function cartonWeight(product: Product): number {
  const weightKg = product.carton.weightKg;
  return weightKg && weightKg > 0 ? weightKg : 0;
}

/** A card as the plan counts it in whole layers: the layers stand as high as the side the fit chose; full says when a carrier is full. */
function planLine(product: Product, cartons: number, fit: PalletFit, full: FullLoad): PlanLine {
  return {
    key: product.id as number, cartons, fit, cartonHeightCm: fit.cartonsPerPallet > 0 ? fit.upCm : product.carton.heightCm ?? 0,
    cartonWeightKg: cartonWeight(product), fullCartons: full.cartons, aloneCartons: full.alone,
  };
}

/** A card as the packer takes it: its omdozen and the omdoos's own sizes and weight. */
function packOf(line: CalcLine): PackLine {
  const carton = line.product.carton;
  return {
    key: line.plan.key, cartons: line.cartons, lengthCm: carton.lengthCm ?? 0, widthCm: carton.widthCm ?? 0, heightCm: carton.heightCm ?? 0,
    weightKg: line.weightKg,
  };
}

/**
 * Palletberekening (Verkoop): what fits on a pallet or a Deense kar and in a
 * 20ft or 40ft container, for one product or a mix, counted in omdozen,
 * displays and pieces. The pallet or the kar is a choice in the settings;
 * the plan, the cards and every word follow it. Built for the fair: photo first, one tap adds, the answer stays in
 * sight. The browser (pallet-browser.ts) shows one tile per carton with its
 * pallet figure; a tap puts the product's card on top. The phone reads
 * browser, cards, result (a glass capsule carries the result while it is out
 * of view); the desk keeps the result sticky on the right. Nothing is saved
 * on the server; the picks and the recent products stay on this device until
 * they are wiped. The numbers come from pallet-calculator-model.ts (the
 * backend's pallet rules).
 * Spill (Emre, 2026-11-26: "Je mag ook standaard maximaal 2cm spill doen. De
 * spill willen wij ook kunnen aanpassen"): the settings hold how far an omdoos
 * may pass the floor's edge, 0 to 5 cm per side, 2 as the standard; on the
 * Deense kar it counts across the width only. It is part of the page's one
 * spec (`pallet`), so the cards, the tiles, the plan, "Past nog bij" and 3D
 * laden all count with it.
 * 3D laden shows what the plan says: every carrier of the plan is a page
 * laid as the plan counts it (pallet-plan-3d.ts).
 * The plan never takes more carriers with the spill than without (`counted`,
 * the one place the page asks for its plan): where it would, the plan is the
 * one on the bare floor, its rows, room hints and 3D pages stand on that
 * floor, and one line under the result says so. The cards and the tiles keep
 * their figures at the picked spill.
 */
@Component({
  selector: 'app-pallet-calculator-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AuthImage, CbmPipe, Icon, LoadError, NgTemplateOutlet, NumPipe, PageHeader, PalletBrowser, PalletBuilder, RouterLink, Segmented, Sheet, Skeleton,
  ],
  template: `
    <app-page-header title="Palletberekening" [subtitle]="desktop.active() ? 'Pallet, Deense kar, 20ft en 40ft' : palletLabel()">
      @if (desktop.active()) {
        <label class="wk-search pc-search">
          <app-icon name="search" [size]="15" />
          <input type="search" data-page-search autocomplete="off" placeholder="Zoek naam, kleur of SKU" aria-label="Product zoeken"
                 [value]="query()" [disabled]="!products()" (input)="query.set(text($event))"
                 (keydown.enter)="searchEnter($event)" (keydown.escape)="searchEscape($event)" />
          <button class="wk-search__clear" type="button" aria-label="Zoekterm wissen" (click)="query.set('')"><app-icon name="close" [size]="13" /></button>
          <span class="wk-kbd" aria-hidden="true">/</span>
        </label>
      } @else {
        <button class="btn btn--sm btn--icon-mobile" type="button" (click)="palletSheet.set(true)"
                aria-label="Pallet of kar instellen" title="Pallet of kar instellen" aria-haspopup="dialog">
          <app-icon name="pallet" [size]="18" />
        </button>
      }
      @if (lines().length) {
        <button class="btn btn--sm btn--icon-mobile" type="button" (click)="openBuilder()" aria-label="3D laden" title="Zelf laden in 3D">
          <app-icon name="cube" [size]="16" /><span class="pc-desk-label">3D laden</span>
        </button>
      }
      @if (rows().length) {
        <button class="btn btn--sm btn--icon-mobile" type="button" (click)="clear()" aria-label="Alles wissen" title="Alles wissen">
          <app-icon name="trash" [size]="16" /><span class="pc-desk-label">Wissen</span>
        </button>
      }
    </app-page-header>
    @if (shareInRail() && canShare()) {
      <button class="pc-share-rail" type="button" data-rail-action="share" (click)="share()"
              [attr.aria-label]="'Verdeel 1 ' + words().one" [title]="'Verdeel 1 ' + words().one">
        <app-icon name="layers" [size]="19" /><span>Verdeel</span>
      </button>
    }
    <div class="content pc">
      @if (loadError(); as error) {
        <div class="pc-panel pc-gap"><app-load-error title="Producten konden niet worden geladen" [message]="error" [busy]="loading()" (retry)="load()" /></div>
      }
      <div class="pc-grid">
        <div class="pc-find">
          @if (products() || loading()) {
            <app-pallet-browser [sections]="sections()" [recent]="recentTiles()" [picked]="pickedTiles()" [pallet]="pallet()" [carrier]="carrier()" [turnable]="turnable()"
                                [variant]="segVariant()" [loading]="!products()" [full]="full()" [maxRows]="maxRows"
                                [hint]="!rows().length" [foldable]="rows().length > 0" [(open)]="browserOpen" [(query)]="query"
                                (chosen)="choose($event)" />
          }
        </div>

        <div class="pc-side">
          <!-- The open Duo held sideways shows the desk's side column too: its second page is never empty. -->
          @if (desktop.active() || duoSide()) {
            <section class="pc-panel pc-set" aria-label="Pallet of kar"><ng-container [ngTemplateOutlet]="palletSettings" /></section>
          }
          @if (desktop.active() || duoSide() || summaryKind() === 'choose' || summaryKind() === 'plan') {
            <section class="pc-panel pc-sum" aria-live="polite" #sum>
              <p class="pc-eyebrow">Resultaat</p>
              @switch (summaryKind()) {
                @case ('empty') {
                  @if (loading() && !products()) { <app-skeleton kind="lines" [rows]="2" /> }
                  @else { <h2 class="pc-sum__title">Wat past erop?</h2> }
                }
                @case ('capacity') {
                  @if (lines()[0]; as line) {
                    @if (line.fit.cartonsPerPallet > 0) {
                      <h2 class="pc-sum__title">{{ line.full.cartons | num }} {{ line.full.cartons === 1 ? 'omdoos' : 'omdozen' }} <small>per {{ words().one }}</small></h2>
                      @if (unitsLine(line, line.full.cartons); as units) { <p class="pc-sum__units">{{ units }}</p> }
                    } @else {
                      <h2 class="pc-sum__title">Past niet</h2>
                      <p class="pc-sum__facts pc-warn">{{ line.problem }}</p>
                    }
                  }
                }
                @case ('choose') {
                  <h2 class="pc-sum__title">Gemengde {{ words().one }}</h2>
                  @if (canShare()) {
                    <p class="pc-sum__facts">Vul aantallen in of verdeel één {{ words().one }}.</p>
                  } @else {
                    <p class="pc-sum__facts pc-warn">Geen van deze omdozen past op deze {{ words().one }}.</p>
                  }
                }
                @case ('plan') {
                  <h2 class="pc-sum__title">{{ palletsText() }}@if (lastFill(); as fill) { <small>{{ fill }}</small> }</h2>
                  <p class="pc-sum__units">{{ totalsLine() }}</p>
                  @if (totals().cbm > 0 || totals().weightKg > 0) {
                    <p class="pc-sum__facts">
                      @if (totals().cbm > 0) { {{ totals().cbm | cbm: 2 }} }
                      @if (totals().cbm > 0 && totals().weightKg > 0) { · }
                      @if (totals().weightKg > 0) { {{ totals().weightKg | num }} kg }
                    </p>
                  }
                  @if (spillNote(); as note) { <p class="pc-sum__facts">{{ note }}</p> }
                  <div class="pc-cont" aria-label="Containers">
                    @for (fill of containerFills(); track fill.container.id) {
                      <div class="pc-cont__tile">
                        <span>{{ fill.container.label }}</span>
                        <b>{{ fill.share * 100 | num }} %</b>
                        <small>{{ fill.incomplete ? 'maten ontbreken' : fill.needed <= 1 ? 'past' : fill.needed + ' containers' }}</small>
                        <i class="pc-cont__bar" aria-hidden="true"><i [style.width.%]="barWidth(fill.share)"></i></i>
                      </div>
                    }
                  </div>
                  @if (palletGroups().length) {
                    <ol class="pc-pallets" [attr.aria-label]="words().list">
                      @for (group of palletGroups(); track group.from) {
                        <li class="pc-pallet">
                          <span class="pc-stack" [class.pc-stack--kar]="carrier() === 'kar'" aria-hidden="true">
                            @for (block of group.blocks; track $index) { <i [style.height.%]="block.pct" [style.background]="block.colour"></i> }
                          </span>
                          <span class="pc-pallet__text">
                            <b>{{ groupTitle(group) }}</b>
                            <small>{{ group.heightCm | num }} cm · {{ group.weightKg | num }} kg</small>
                          </span>
                          <span class="pc-parts">
                            @for (part of group.parts; track $index) {
                              <span><i class="pc-dot" [style.--dot]="part.colour"></i><span aria-hidden="true">{{ group.parts.length === 1 ? cartonsText(part.cartons) : (part.cartons | num) }}</span><span class="sr-only">{{ part.name }}: {{ cartonsText(part.cartons) }}</span></span>
                            }
                          </span>
                        </li>
                      }
                    </ol>
                  }
                  @for (line of unplaced(); track line.row.productId) {
                    <p class="pc-sum__facts pc-warn pc-unplaced"><span>{{ line.title }}</span>: {{ line.problem }}</p>
                  }
                  @if (room().length) {
                    <div class="pc-room">
                      <h3>Past nog bij, zonder extra {{ words().one }}</h3>
                      @for (entry of room(); track entry.line.row.productId) {
                        <div class="pc-room__row">
                          <i class="pc-dot" [style.--dot]="entry.line.colour" aria-hidden="true"></i>
                          <span>{{ entry.line.title }}</span>
                          <button class="btn btn--sm" type="button" (click)="addCartons(entry.line, entry.cartons)"
                                  [attr.aria-label]="'Voeg ' + entry.cartons + ' omdozen ' + entry.line.title + ' toe'">
                            + {{ cartonsText(entry.cartons) }}
                          </button>
                        </div>
                      }
                    </div>
                  }
                }
              }
              @if (canShare() && !shareInRail()) {
                <button class="btn btn--sm pc-sum__action" [class.btn--primary]="summaryKind() === 'choose'" type="button" (click)="share()">
                  <app-icon name="layers" [size]="16" /><span>Verdeel 1 {{ words().one }}</span>
                </button>
              }
            </section>
          }
        </div>

        <div class="pc-list">
          @for (line of lines(); track line.row.productId) {
            <article class="pc-card" [class.mo-enter]="entering() === line.row.productId" [class.pc-card--flash]="flash() === line.row.productId"
                     [attr.data-row]="line.row.productId" [style.--pc-colour]="line.colour" [attr.aria-label]="line.title" animate.leave="mo-leave">
              <header class="pc-card__head">
                @if (line.photo; as photo) { <img class="pc-thumb" [appAuthSrc]="photo" appAuthLazy alt="" /> }
                @else { <span class="pc-thumb pc-thumb--none"><app-icon name="products" [size]="20" /></span> }
                <div class="pc-card__title">
                  <h3 class="pc-card__name">{{ line.title }}</h3>
                  @if (line.colours.length > 1) {
                    <p class="pc-card__sub pc-colours" role="img" [attr.aria-label]="line.colours.length + ' kleuren: ' + colourNames(line.colours)">
                      @for (colour of line.colours.slice(0, 6); track colour.name) { <i class="pc-dot" [style.--dot]="colour.hex"></i> }
                      @if (line.colours.length > 6) { <span>+{{ line.colours.length - 6 }}</span> }
                    </p>
                  } @else if (line.colours.length === 1) {
                    <p class="pc-card__sub">{{ line.colours[0].name }}</p>
                  }
                </div>
                <button class="pc-icon" type="button" (click)="info.set(line.row.productId)" aria-haspopup="dialog"
                        [attr.aria-label]="'Gegevens van ' + line.title"><app-icon name="info" [size]="18" /></button>
                <button class="pc-icon" type="button" (click)="remove(line)" [attr.aria-label]="'Verwijder ' + line.title">
                  <app-icon name="close" [size]="16" />
                </button>
              </header>
              @if (line.problem) {
                <p class="pc-warn pc-problem">{{ line.problem }} · <a [routerLink]="['/products', line.product.id, 'edit']">Aanvullen</a></p>
              }
              <div class="pc-body">
                <table class="pc-table">
                  <thead>
                    <tr>
                      <th scope="col"><span class="sr-only">Laadruimte</span></th>
                      <th scope="col" [class.is-unit]="line.unitOptions.length > 1 && line.unit === 'carton'">Omdozen</th>
                      @if (line.units.displaysPerCarton) { <th scope="col" [class.is-unit]="line.unit === 'display'">Displays</th> }
                      @if (line.units.piecesPerCarton) { <th scope="col" [class.is-unit]="line.unit === 'piece'">{{ line.pieceLabel }}</th> }
                    </tr>
                  </thead>
                  <tbody>
                    @if (line.units.displaysPerCarton || line.units.piecesPerCarton) {
                      <tr class="pc-table__per">
                        <th scope="row">Omdoos</th>
                        <td>1</td>
                        @if (line.units.displaysPerCarton; as per) { <td>{{ per | num }}</td> }
                        @if (line.units.piecesPerCarton; as per) { <td>{{ per | num }}</td> }
                      </tr>
                    }
                    <tr class="pc-table__pallet">
                      <th scope="row">{{ words().title }}</th>
                      <td>{{ cell(line.full.cartons, 1) }}</td>
                      @if (line.units.displaysPerCarton; as per) { <td>{{ cell(line.full.cartons, per) }}</td> }
                      @if (line.units.piecesPerCarton; as per) { <td>{{ cell(line.full.cartons, per) }}</td> }
                    </tr>
                    @for (entry of line.containers; track entry.container.id) {
                      <tr>
                        <th scope="row">{{ entry.container.label }}@if (entry.capacity?.counted) { <small class="pc-tag" title="Bevestigd aantal van het product">geteld</small> }</th>
                        <td>{{ cell(entry.capacity?.cartons ?? 0, 1) }}</td>
                        @if (line.units.displaysPerCarton; as per) { <td>{{ cell(entry.capacity?.cartons ?? 0, per) }}</td> }
                        @if (line.units.piecesPerCarton; as per) { <td>{{ cell(entry.capacity?.cartons ?? 0, per) }}</td> }
                      </tr>
                    }
                  </tbody>
                </table>
                @if (line.fit.cartonsPerPallet > 0) {
                  <p class="pc-fit">{{ fitFacts(line) }}</p>
                }
                <div class="pc-qtyblock">
                  <div class="pc-qty">
                    <div class="pc-step" role="group" [attr.aria-label]="'Aantal ' + line.title">
                      <button type="button" (click)="step(line, -1)" [disabled]="!line.cartons" aria-label="Eén omdoos minder">−</button>
                      <input type="text" inputmode="numeric" placeholder="0" [attr.aria-label]="'Aantal ' + line.title"
                             [value]="line.row.quantity ?? ''" (input)="setQuantity(line, $event)" (keydown.enter)="blur($event)" />
                      <button type="button" (click)="step(line, 1)" aria-label="Eén omdoos meer">+</button>
                    </div>
                    @if (line.unitOptions.length > 1) {
                      <app-segmented label="Eenheid" [variant]="segVariant()" [options]="line.unitOptions" [value]="line.unit"
                                     (changed)="setUnit(line, $any($event))" />
                    } @else {
                      <span class="pc-qty__unit">omdozen</span>
                    }
                  </div>
                  @if (quantityNote(line); as note) { <p class="pc-qty__note">{{ note }}</p> }
                </div>
              </div>
            </article>
          } @empty {
            @if (loading() && rows().length) {
              <div class="pc-panel"><app-skeleton kind="list" [rows]="rows().length > 2 ? 3 : rows().length" /></div>
            }
          }
        </div>
      </div>
    </div>

    <ng-template #palletSettings>
      <app-segmented label="Pallet of Deense kar" [variant]="segVariant()" [options]="carrierOptions" [value]="carrier()"
                     (changed)="carrier.set($any($event))" />
      @if (carrier() === 'pallet') {
        <app-segmented label="Pallettype" [variant]="segVariant()" [options]="palletOptions" [value]="profile()"
                       (changed)="profile.set($any($event))" />
      }
      <div class="pc-set__row">
        <span class="pc-set__label" id="pc-height-label">Max. hoogte</span>
        <div class="pc-step" role="group" aria-labelledby="pc-height-label">
          <button type="button" (click)="setHeight(maxHeight() - 10)" aria-label="10 cm lager">−</button>
          <input type="text" inputmode="numeric" aria-labelledby="pc-height-label" [value]="maxHeight()"
                 (change)="typeHeight($event)" (keydown.enter)="blur($event)" />
          <button type="button" [disabled]="maxHeight() >= heightLimit()" (click)="setHeight(maxHeight() + 10)" aria-label="10 cm hoger">+</button>
        </div>
        <span class="pc-set__hint">cm</span>
      </div>
      <div class="pc-set__row">
        <!-- The unit under the label, as the switch below has its hint: both steppers then start at the same place. -->
        <span class="pc-set__label" id="pc-spill-label">Spill<small class="pc-set__hint">{{ carrier() === 'kar' ? 'cm per lange zijde' : 'cm per kant' }}</small></span>
        <div class="pc-step" role="group" aria-labelledby="pc-spill-label">
          <button type="button" [disabled]="spill() <= 0" (click)="setSpill(spill() - 1)" aria-label="1 cm minder">−</button>
          <input type="text" inputmode="numeric" aria-labelledby="pc-spill-label" [value]="spill()"
                 (change)="typeSpill($event)" (keydown.enter)="blur($event)" />
          <button type="button" [disabled]="spill() >= spillLimit" (click)="setSpill(spill() + 1)" aria-label="1 cm meer">+</button>
        </div>
      </div>
      @if (carrier() === 'kar') {
        <p class="pc-set__hint">{{ karSize }} cm binnen de stijlen ({{ karPosts }} cm hoog) · max {{ karMaxWeight | num }} kg · zonder legborden</p>
      } @else {
        <p class="pc-set__hint">max {{ pallet().maxWeightKg | num }} kg per pallet</p>
      }
      <label class="pc-set__row pc-set__switch">
        <span class="pc-set__label">Omdozen mogen kantelen<small class="pc-set__hint">ook op de zij of de korte kant</small></span>
        <input class="ios-switch" type="checkbox" role="switch" [checked]="turnable()" (change)="turnable.set(checked($event))" />
      </label>
    </ng-template>

    @if (palletSheet() && !desktop.active()) {
      <app-sheet title="Pallet of kar" variant="ios" (closed)="palletSheet.set(false)">
        <div body class="pc-set pc-sheet"><ng-container [ngTemplateOutlet]="palletSettings" /></div>
        <div foot style="display:contents"><button class="btn btn--primary" type="button" (click)="palletSheet.set(false)">Klaar</button></div>
      </app-sheet>
    }

    @if (infoLine(); as line) {
      <app-sheet [title]="line.title" variant="ios" (closed)="info.set(null)">
        <div body class="pc-sheet">
          <dl class="pc-facts">
            <div><dt>Omdoos</dt><dd>{{ cartonSize(line) }}</dd></div>
            <div><dt>Gewicht</dt><dd>{{ line.weightKg ? cm(line.weightKg) + ' kg' : 'Onbekend' }}</dd></div>
            <div><dt>Inhoud</dt><dd>{{ contents(line) }}</dd></div>
            @if (line.cbm) { <div><dt>Volume</dt><dd>{{ line.cbm | cbm }}</dd></div> }
            <div><dt>Op de {{ words().one }}</dt><dd>{{ line.fit.cartonsPerPallet > 0 ? fitFacts(line) : line.problem }}</dd></div>
            <div><dt>Containers</dt><dd>@for (text of containerSources(line); track text) { <span>{{ text }}</span> }</dd></div>
            <div><dt>Klant bestelt per</dt><dd>{{ orderUnit(line.product) }}</dd></div>
            <div><dt>Varianten</dt>
              <dd>
                @for (variant of line.tile?.products ?? [line.product]; track variant.id) {
                  <span class="pc-variant"><i class="pc-dot" [style.--dot]="dotOf(line, variant)"></i>{{ variant.colour || variant.name }} <small>{{ variant.sku }}</small></span>
                }
              </dd>
            </div>
          </dl>
          <p class="pc-note">Geteld is het bevestigde aantal van het product, de rest gaat op volume: 20ft 28 m³, 40ft 58 m³, 40ft HC 68 m³.</p>
        </div>
        <div foot style="display:contents">
          @if (line.problem) { <a class="btn btn--primary" [routerLink]="['/products', line.product.id, 'edit']">Product aanvullen</a> }
          @else { <a class="btn btn--primary" [routerLink]="['/products', line.product.id]">Product openen</a> }
        </div>
      </app-sheet>
    }

    @if (floatShown() && capsule(); as answer) {
      <button class="ios-float pc-float" type="button" (click)="toSummary()"
              [attr.aria-label]="'Naar het resultaat: ' + answer.pallets + (answer.container ? ', ' + answer.container : '')">
        <span class="pc-float__icon" aria-hidden="true"><app-icon name="pallet" [size]="16" /></span>
        <b aria-hidden="true">{{ answer.pallets }}</b>
        @if (answer.container) { <span class="pc-float__more" aria-hidden="true">· {{ answer.container }}</span> }
      </button>
    }
    <p class="sr-only" aria-live="polite">{{ status() }}</p>

    @if (builderOpen()) {
      @defer (on immediate) {
        <app-pallet-builder [items]="builderView().items" [carrier]="carrier()" [spec]="counted().pallet" [label]="builderLabel()" [turnable]="turnable()"
                            [heading]="builderView().heading" [pages]="builderView().pages" [page]="builderView().page" (paged)="builderPage.set($event)"
                            [storeKey]="builderView().key" [buildKey]="builderView().key" [initialBoxes]="builderView().start"
                            [autoBoxes]="builderView().auto" [countedNote]="builderView().note" (closed)="builderOpen.set(false)" />
      } @loading (after 120ms; minimum 300ms) {
        <div class="pc-3d-wait" role="status">3D laden…</div>
      } @error {
        <div class="pc-3d-wait" role="alert">3D kon niet laden. <button class="btn btn--sm" type="button" (click)="builderOpen.set(false)">Sluiten</button></div>
      }
    }
  `,
  styles: [`
    :host{display:block}
    .pc{max-width:1240px;container:pc / inline-size}
    .pc-gap{margin-bottom:14px}
    .pc-grid{display:flex;flex-direction:column;gap:14px}
    .pc-find{min-width:0}
    .pc-side{display:contents}
    .pc-set{order:-1}.pc-sum{order:2;scroll-margin-top:calc(var(--appbar-h, 52px) + 8px)}
    .pc-list{order:1;min-width:0;display:flex;flex-direction:column;gap:12px}
    @container pc (min-width: 760px){
      .pc-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,340px);grid-template-rows:auto 1fr;grid-template-areas:"find side" "list side";align-items:start}
      .pc-find{grid-area:find}.pc-list{grid-area:list}
      .pc-side{grid-area:side;position:sticky;top:calc(var(--appbar-h, 52px) + 14px);display:flex;flex-direction:column;gap:12px;min-width:0}
    }
    .pc-panel{border:1px solid var(--line);border-radius:18px;background:var(--surface);padding:16px 18px}
    .pc-set{display:flex;flex-direction:column;gap:12px}
    .pc-set__row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px}
    .pc-set__label{font-size:13px;font-weight:600}
    .pc-set__label small{display:block;font-weight:400}
    /* The two stepper rows (Max. hoogte, Spill): one label width, so the steppers stand under each other ("cm per lange zijde" is 104 px). */
    .pc-set__row:not(.pc-set__switch) .pc-set__label{min-width:106px}
    .pc-set__switch{justify-content:space-between;flex-wrap:nowrap;cursor:pointer}.pc-set__hint{margin:0;font-size:12px;color:var(--muted)}
    .pc-step{display:inline-flex;align-items:center;border:1px solid var(--line-strong);border-radius:999px;background:var(--surface);overflow:hidden}
    .pc-step:focus-within{border-color:var(--rose-mid);box-shadow:0 0 0 3px rgb(209 74 103 / 14%)}
    .pc-step button{display:grid;place-items:center;width:42px;height:42px;border:0;background:none;color:var(--ink);font-size:20px;line-height:1;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .pc-step button:active:not(:disabled){background:var(--surface-2)}.pc-step button:disabled{opacity:.35;cursor:default}
    .pc-step input{width:64px;height:42px;border:0;padding:0;background:none;color:var(--ink);text-align:center;font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}
    .pc-step input:focus{outline:none}
    .pc-eyebrow,.pc-room h3,.pc-cont__tile span,.pc-table thead th,.pc-tag{margin:0;font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}
    .pc-eyebrow{margin-bottom:6px}
    .pc-sum__title{margin:0;font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
    .pc-sum__title small{margin-left:6px;font-size:15px;font-weight:600;letter-spacing:0;color:var(--muted)}
    .pc-sum__units{margin:6px 0 0;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
    .pc-sum__facts{margin:4px 0 0;font-size:13px;line-height:1.5;color:var(--muted)}
    .pc-sum__action{margin-top:14px}
    .pc-share-rail{
      position:fixed;z-index:31;right:var(--hybrid-right);bottom:calc(var(--header-foot) + 52px);
      width:44px;min-height:50px;display:grid;place-items:center;gap:2px;
      border:0;border-radius:17px;padding:6px 0;background:var(--action);color:white;
      box-shadow:var(--glass-highlight),0 2px 6px #23041424;font:inherit;touch-action:manipulation;
    }
    .pc-share-rail span{font-size:10px;font-weight:600;line-height:1.2}
    .pc-share-rail:focus-visible{outline:2px solid currentColor;outline-offset:-4px}
    .pc-warn{color:var(--warn)}
    .pc-unplaced{display:flex;font-weight:600;white-space:nowrap}
    .pc-cont{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}
    .pc-cont__tile{display:flex;flex-direction:column;min-width:0;padding:9px 10px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2)}
    .pc-cont__tile b{font-size:17px;font-weight:800;font-variant-numeric:tabular-nums}
    .pc-cont__tile small{font-size:11px;color:var(--muted)}
    .pc-cont__bar{display:block;height:4px;margin-top:6px;border-radius:999px;background:var(--line);overflow:hidden}
    .pc-cont__bar i{display:block;height:100%;border-radius:inherit;background:var(--rose)}
    .pc-pallets{list-style:none;margin:14px 0 0;padding:12px 0 0;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px}
    .pc-pallet{display:flex;align-items:center;gap:12px}
    .pc-stack{flex:none;width:30px;height:46px;display:flex;flex-direction:column-reverse;overflow:hidden;border-radius:4px 4px 1px 1px;background:var(--surface-2);border-bottom:4px solid color-mix(in srgb,#a87b4f 85%,var(--surface))}
    .pc-stack i{display:block;flex:none;box-shadow:inset 0 1px 0 rgb(255 255 255 / 35%)}
    /* A Deense kar: galvanised base plate and corner posts around the load. */
    .pc-stack--kar{width:26px;padding:0 2px;border-radius:2px 2px 1px 1px;border-bottom-color:color-mix(in srgb,#8d969c 85%,var(--surface));background:var(--surface-2) linear-gradient(90deg,#9aa3a8 0 2px,transparent 2px calc(100% - 2px),#9aa3a8 calc(100% - 2px)) no-repeat}
    .pc-pallet__text{flex:1;min-width:0;font-size:12px;line-height:1.45;color:var(--muted)}
    .pc-pallet__text>*{display:block}.pc-pallet__text b{font-size:14px;color:var(--ink)}
    .pc-parts{max-width:55%;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 10px;font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}
    .pc-parts>span,.pc-variant{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
    .pc-room{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
    .pc-room h3{margin-bottom:4px}
    .pc-room__row{display:flex;align-items:center;gap:10px;min-height:44px;font-size:13px}
    .pc-room__row .btn{flex:none}
    .pc-room__row span,.pc-unplaced span,.pc-cont__tile small,.pc-pallet__text>*,.pc-card__sub,.pc-float__more{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .pc-room__row span{flex:1}
    .pc-dot{display:inline-block;flex:none;width:9px;height:9px;border-radius:50%;background:var(--dot,var(--surface));box-shadow:inset 0 0 0 .5px rgb(26 22 20 / 30%)}
    .pc-card{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid var(--line);border-radius:18px;background:var(--surface);box-shadow:inset 4px 0 var(--pc-colour);scroll-margin:calc(var(--appbar-h, 52px) + 8px) 0 96px;--mo-row-h:760px}
    .pc-card--flash{animation:pc-flash .9s var(--ease-out,ease)}
    @keyframes pc-flash{from{box-shadow:inset 4px 0 var(--pc-colour),0 0 0 4px var(--pc-colour)}}
    .pc-card__head{display:flex;align-items:center;gap:12px}
    .pc-thumb{flex:none;width:52px;height:52px;border-radius:12px;object-fit:cover;background:var(--surface-2)}
    .pc-thumb--none{display:grid;place-items:center;color:var(--muted)}
    .pc-card__title{flex:1;min-width:0}
    .pc-card__name{display:-webkit-box;margin:0;overflow:hidden;font-size:15px;font-weight:700;line-height:1.3;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
    .pc-card__sub{margin:3px 0 0;font-size:12px;color:var(--muted)}
    .pc-colours{display:flex;align-items:center;gap:4px;font-weight:600}
    .pc-icon{position:relative;isolation:isolate;display:grid;place-items:center;flex:none;width:44px;height:44px;margin:-4px -4px -4px -8px;padding:0;border:0;background:none;color:var(--ink-2);cursor:pointer;-webkit-tap-highlight-color:transparent}
    .pc-icon::before{content:'';position:absolute;inset:4px;z-index:-1;border-radius:50%;background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--line)}
    .pc-icon:active::before{background:var(--line)}
    .pc-problem{margin:0;font-size:13px;font-weight:600}.pc-problem a{color:inherit}
    .pc-body{display:flex;flex-direction:column;gap:10px;min-width:0}
    .pc-table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
    .pc-table th,.pc-table td{padding:7px 0 7px 8px;border-top:1px solid var(--line);font-size:14px;text-align:right;white-space:nowrap}
    .pc-table th:first-child{padding-left:0;text-align:left}
    .pc-table thead th{border-top:0;padding-top:0}
    .pc-table thead .is-unit{color:var(--rose-dark);text-decoration:underline 2px;text-underline-offset:5px}
    .pc-table tbody th{font-weight:600;color:var(--ink-2)}
    .pc-tag{margin-left:6px;font-size:10px}
    .pc-table .pc-table__per :is(th,td){font-size:13px;font-weight:500;color:var(--muted)}
    .pc-table__pallet td{font-size:16px;font-weight:800;color:var(--ink)}
    @container pc (max-width: 339.98px){.pc-tag{display:block;margin:1px 0 0}}
    .pc-fit{margin:-2px 0 0;font-size:12px;color:var(--muted)}
    .pc-qtyblock{display:flex;flex-direction:column;gap:6px;min-width:0}
    .pc-qty{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding-top:2px}
    .pc-qty app-segmented{flex:1 1 180px;min-width:0;max-width:480px}
    .pc-qty__unit{font-size:13px;color:var(--muted)}
    .pc-qty__note{margin:0;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
    @container pc-card (min-width: 600px){
      .pc-body{display:grid;grid-template-columns:minmax(0,1fr) 236px;column-gap:24px;align-items:start}
      .pc-qtyblock{grid-column:2;grid-row:1 / span 2;padding-top:18px}
    }
    .pc-facts{margin:0}
    .pc-facts>div{display:grid;grid-template-columns:2fr 3fr;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
    .pc-facts>:first-child{border-top:0}
    .pc-facts dt{color:var(--muted);font-size:13px}
    .pc-facts dd{display:grid;margin:0;font-size:14px;font-weight:600;overflow-wrap:anywhere}
    .pc-variant small{color:var(--muted);font-weight:500}
    .pc-note{margin:12px 0 0;font-size:12.5px;line-height:1.45;color:var(--muted)}
    .pc-float{animation:mo-lift-in var(--dur-2,.2s) var(--ease-out,ease) backwards;cursor:pointer}
    .pc-float__icon{display:grid;flex:none;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--rose-soft);color:var(--rose-dark)}
    .pc-float b{font-size:14px;font-weight:750;white-space:nowrap}
    .pc-float__more{color:var(--muted)}
    .pc :is(button,a,input):focus-visible{outline:2px solid var(--rose);outline-offset:2px}
    .pc-3d-wait{position:fixed;inset:0;z-index:190;display:grid;place-content:center;gap:12px;justify-items:center;background:var(--surface-2);color:var(--muted);font-size:14px}
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover){
      .pc-search{width:300px}.pc-search input::-webkit-search-cancel-button{display:none}
      .pc-card{container:pc-card / inline-size}
      .pc-qty app-segmented{max-width:360px}.pc-set app-segmented{align-self:flex-start}
    }
    @media (min-width: 1024px) and (max-width: 1179.98px), (min-width: 680px) and (max-width: 1179.98px) and (hover: hover){
      .pc-search{width:236px;transition:width var(--dur-2,.2s) var(--ease-out,ease)}.pc-search:focus-within{width:300px}
    }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px){
      .pc-desk-label{display:none}
      .pc-sum__title{font-size:23px}.pc-panel{padding:15px 16px}.pc-card{padding:13px 14px}
      .pc-step button{width:44px;height:44px}.pc-step input{height:44px}
      .pc-sheet{padding:0 16px}
    }
  `],
})
export class PalletCalculatorPage {
  private readonly catalog = inject(CatalogApi);
  readonly desktop = inject(DesktopViewport);
  private readonly duo = inject(DuoCanvas);
  /** The open Duo held sideways (duo-canvas.ts): the result and the pallet settings stand in the second page. */
  readonly duoSide = computed(() => this.duo.pose() === 'side');
  private readonly hostBridge = inject(HostBridge);
  readonly shareInRail = computed(() => this.duo.hybrid() && !this.hostBridge.present && !this.desktop.active());
  private readonly ui = inject(Ui);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly products = signal<Product[] | null>(null);
  private readonly categories = signal<Category[]>([]);
  private readonly families = signal<ProductFamily[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly query = signal('');
  /** Pallet or Deense kar: what the omdozen go on. */
  readonly carrier = signal<CarrierKind>('pallet');
  readonly profile = signal<PalletProfile>('EURO_120X80');
  /**
   * The height the user holds. A pallet type shows at most what it allows (a europallet 260 cm), and a
   * higher pick comes back when the type that allows it is chosen again while the page stays open.
   */
  private readonly pickedHeight = signal(PALLET_MAX_HEIGHT_CM);
  /** The kar's own loading height, so a switch back to the pallet finds the pallet's height unchanged. */
  private readonly karHeight = signal(KAR_MAX_HEIGHT_CM);
  /**
   * How far an omdoos may pass an edge of the floor, in whole cm per side (Emre, 2026-11-26): the standard until
   * another is picked on this device. One figure for the pallet and the kar; the kar takes it across its width only.
   */
  readonly spill = signal(STANDARD_SPILL_CM);
  readonly spillLimit = SPILL_LIMIT_CM;
  /** Omdozen may lie on their side or end (Emre, 2026-11-15): every count takes the side that fits the most. */
  readonly turnable = signal(true);
  private readonly palletHeight = computed(() => Math.min(this.pickedHeight(), palletHeightLimit(this.profile())));
  readonly heightLimit = computed(() => (this.carrier() === 'kar' ? KAR_HEIGHT_LIMIT_CM : palletHeightLimit(this.profile())));
  readonly maxHeight = computed(() => (this.carrier() === 'kar' ? this.karHeight() : this.palletHeight()));
  readonly words = computed(() => CARRIER_WORDS[this.carrier()]);
  readonly rows = signal<CalcRow[]>([]);
  /** Product ids, newest first: the Recent chip. */
  private readonly recentIds = signal<number[]>([]);
  readonly browserOpen = signal(true);
  readonly palletSheet = signal(false);
  /** 3D laden is open (pallet-builder.ts, loaded on first use). */
  readonly builderOpen = signal(false);
  /** The carrier of the plan 3D laden shows, from 0; the first one whenever it opens. */
  readonly builderPage = signal(0);
  /** The product id whose facts sheet is open. */
  readonly info = signal<number | null>(null);
  /** The card that just came in (its rise) and the card a tile pointed to (its ring). */
  readonly entering = signal<number | null>(null);
  readonly flash = signal<number | null>(null);
  readonly status = signal('');
  readonly summaryInView = signal(true);
  readonly maxRows = MAX_ROWS;

  private readonly browser = viewChild(PalletBrowser);
  private readonly summary = viewChild<ElementRef<HTMLElement>>('sum');
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  readonly palletOptions: SegmentOption[] = PALLET_CHOICES.map((choice) =>
    ({ id: choice.id, label: `${choice.short} ${choice.size.replace(/ /g, '')}`, ariaLabel: `${choice.label} ${choice.size} cm` }));
  readonly carrierOptions: SegmentOption[] = CARRIERS.map((id) => ({ id, label: CARRIER_WORDS[id].title }));
  readonly karSize = `${cm(KAR_LENGTH_CM)} × ${cm(KAR_WIDTH_CM)}`;
  readonly karMaxWeight = KAR_MAX_WEIGHT_KG;
  readonly karPosts = KAR_POST_HEIGHT_CM;
  readonly segVariant = computed<'desk' | 'ios'>(() => (this.desktop.active() ? 'desk' : 'ios'));
  /** The one spec the whole page counts with: the carrier, its height and the spill (a kar's across its width only). */
  readonly pallet = computed(() => (this.carrier() === 'kar' ? karSpec(this.karHeight(), this.spill()) : palletSpec(this.profile(), this.palletHeight(), this.spill())));
  /** "Europallet 120 × 80 · max 260 cm · spill 2 cm": the floor as it is, the height, and the picked spill above 0. */
  readonly palletLabel = computed(() => this.labelWith(this.spill()));
  /** 3D laden's subtitle: what its pages stand on, so without the spill where the plan was counted without (counted). */
  readonly builderLabel = computed(() => this.labelWith(specSpillCm(this.counted().pallet)));

  private readonly byId = computed(() => new Map((this.products() ?? []).map((product) => [product.id as number, product])));
  readonly sections = computed(() => palletBrowserSections(this.products() ?? [], this.families(), this.categories()));
  private readonly tileOf = computed(() => tilesByProduct(this.sections()));

  readonly recentTiles = computed(() => {
    const tiles = this.tileOf();
    const seen = new Set<string>();
    const recent: PalletBrowserTile[] = [];
    for (const id of this.recentIds()) {
      const tile = tiles.get(id);
      if (!tile || seen.has(tile.key)) continue;
      seen.add(tile.key);
      recent.push(tile);
      if (recent.length === 8) break;
    }
    return recent;
  });

  readonly lines = computed<CalcLine[]>(() => {
    const products = this.byId();
    const tiles = this.tileOf();
    const pallet = this.pallet();
    const words = this.words();
    const turnable = this.turnable();
    const perTile = new Map<string, number>();
    for (const row of this.rows()) {
      const key = tiles.get(row.productId)?.key;
      if (key) perTile.set(key, (perTile.get(key) ?? 0) + 1);
    }
    return this.rows().flatMap((row) => {
      const product = products.get(row.productId);
      if (!product) return [];
      const tile = tiles.get(row.productId) ?? null;
      return [this.line(row, product, tile, !!tile && (perTile.get(tile.key) ?? 0) > 1, pallet, words, turnable)];
    });
  });

  /** Tile key → the colour of its card; the browser marks those tiles. */
  readonly pickedTiles = computed(() => {
    const picked = new Map<string, string>();
    for (const line of this.lines()) if (line.tile && !picked.has(line.tile.key)) picked.set(line.tile.key, line.colour);
    return picked;
  });

  /**
   * The cards as 3D laden's panel: per card (one product, one omdoos) each of
   * its colours, on the side the count stands it on. Two cards on one tile
   * keep their own colour only. How many of a card's omdozen the page shown
   * asks for (`wanted`) is filled in per page (builderView).
   */
  private readonly builderStock = computed<BuilderItem[]>(() => {
    const lines = this.lines();
    const sectionNames = new Map(this.sections().map((section) => [section.key, section.name]));
    const perTile = new Map<string, number>();
    for (const line of lines) if (line.tile) perTile.set(line.tile.key, (perTile.get(line.tile.key) ?? 0) + 1);
    const seen = new Set<number>();
    return lines.flatMap((line) => {
      const piece = productSalesUnit(line.product).piece;
      const twin = !!line.tile && (perTile.get(line.tile.key) ?? 0) > 1;
      const groupTitle = twin ? line.title : [line.tile?.name ?? line.product.name, line.tile?.label].filter(Boolean).join(' · ');
      const variants = twin || !line.tile ? [line.product] : line.tile.products;
      return variants.filter((variant) => variant.id !== null && !seen.has(variant.id) && !!seen.add(variant.id)).map((variant) => {
        const carton = variant.carton;
        const colourName = variant.colour?.trim() || null;
        return {
          key: variant.id as number, group: line.row.productId, groupTitle,
          section: line.tile ? sectionNames.get(line.tile.sectionKey) ?? null : null,
          title: colourName && !twin ? `${groupTitle} · ${colourName}` : groupTitle,
          colour: line.colour, colourName, colourHex: variant.colourHex?.trim() || null, sku: variant.sku?.trim() || null,
          /* A colour's own photo where it has one, as the product list shows it; else the product's. */
          photo: (variants.length > 1 ? salesPhotoUrl(variant) : null) ?? line.photo ?? salesPhotoUrl(variant),
          lengthCm: carton.lengthCm ?? 0, widthCm: carton.widthCm ?? 0, heightCm: carton.heightCm ?? 0,
          weightKg: carton.weightKg && carton.weightKg > 0 ? carton.weightKg : 0,
          wanted: null, up: line.fit.cartonsPerPallet > 0 ? line.fit.up : 'h',
          units: line.units.piecesPerCarton ? { per: line.units.piecesPerCarton, one: piece.one, other: piece.other } : null,
        } satisfies BuilderItem;
      });
    });
  });

  readonly infoLine = computed(() => this.lines().find((line) => line.row.productId === this.info()) ?? null);

  /** Absurd quantities (a typo of seven digits) are not worked out pallet by pallet. */
  readonly tooMany = computed(() => separatePallets(this.lines().map((line) => line.plan)) > MAX_PLANNED_PALLETS);
  /**
   * Counted the way PACKED counts (2026-11-25): pallet by pallet as full as it goes, unless whole layers need
   * fewer; on its side only when omdozen may tip. The whole layers are the cards' own (this page's switch), so
   * with tipping on the plan can be a pallet below or above what a quote counts where layers decide. Products
   * that fit no carrier stay out, as on a quote.
   */
  private readonly sides = computed(() => (this.turnable() ? ALL_SIDES : UPRIGHT));
  private readonly packs = computed<PackLine[]>(() => this.lines().filter((line) => line.fit.cartonsPerPallet > 0).map((line) => packOf(line)));
  /* The cards' own fits (Emre 2026-11-15/20: the switch "Omdozen mogen kantelen" stays this page's own, every card on the side
     that fits the most): the plan, Verdeel, the room and the glyphs all weigh the same layers as the cards show. */
  /**
   * The one place the page asks for its plan (2026-11-26): the plan with what it was counted on. Counted on the
   * page's spec, unless the spill costs a carrier (countedPlan: the packer and the layers can both need one more on
   * a slightly larger floor): then it is the plan on the same carrier without spill, with the cards' fits on that
   * floor, and `saved` says how many carriers that spares. Everything that shows the plan reads its `pallet` and
   * `layers` from here (palletGroups, room, 3D laden); the cards and the tiles keep the picked spill.
   */
  readonly counted = computed<CountedPlan>(() => {
    const lines = this.lines();
    const own = { layers: lines.map((line) => line.plan), packs: this.packs(), pallet: this.pallet() };
    if (this.tooMany()) return { ...own, plan: [], saved: 0 };
    return countedPlan(own, () => {
      const pallet = this.carrier() === 'kar' ? karSpec(this.karHeight()) : palletSpec(this.profile(), this.palletHeight());
      const turnable = this.turnable();
      const layers = lines.map((line) => {
        const fit = cardFit(line.product, pallet, turnable);
        return planLine(line.product, line.cartons, fit, cardFull(line.product, pallet, turnable, fit));
      });
      /* Not beyond what the page works out pallet by pallet (the bare floor takes fewer per carrier). */
      if (separatePallets(layers) > MAX_PLANNED_PALLETS) return null;
      const fits = new Set(layers.filter((layer) => layer.fit.cartonsPerPallet > 0).map((layer) => layer.key));
      return { layers, packs: lines.filter((line) => fits.has(line.plan.key)).map((line) => packOf(line)), pallet };
    }, this.sides());
  });
  readonly plan = computed(() => this.counted().plan);
  /** "Geteld zonder spill: dat scheelt een pallet.": the plan is the one without spill (counted); null when the picked spill counts. */
  readonly spillNote = computed(() => {
    const saved = this.counted().saved;
    if (!saved) return null;
    const words = this.words();
    return `Geteld zonder spill: dat scheelt ${saved === 1 ? `een ${words.one}` : `${saved} ${words.other}`}.`;
  });
  readonly canShare = computed(() => this.lines().length > 1 && this.lines().some((line) => line.fit.cartonsPerPallet > 0));
  readonly full = computed(() => this.rows().length >= MAX_ROWS);
  readonly unplaced = computed(() => this.lines().filter((line) => line.cartons > 0 && line.fit.cartonsPerPallet <= 0));
  readonly summaryKind = computed<'empty' | 'capacity' | 'choose' | 'plan'>(() => {
    const lines = this.lines();
    if (!lines.length) return 'empty';
    if (lines.some((line) => line.cartons > 0)) return 'plan';
    return lines.length === 1 ? 'capacity' : 'choose';
  });

  readonly totals = computed(() => {
    let cartons = 0; let displays = 0; let pieces = 0; let cbm = 0; let weightKg = 0;
    let withDisplays = false; let withPieces = false;
    for (const line of this.lines()) {
      if (!line.cartons) continue;
      cartons += line.cartons;
      if (line.units.displaysPerCarton) { displays += line.cartons * line.units.displaysPerCarton; withDisplays = true; }
      if (line.units.piecesPerCarton) { pieces += line.cartons * line.units.piecesPerCarton; withPieces = true; }
      cbm += line.cartons * (line.cbm ?? 0);
      weightKg += line.cartons * line.weightKg;
    }
    return { cartons, displays: withDisplays ? displays : null, pieces: withPieces ? pieces : null, cbm, weightKg };
  });

  readonly palletGroups = computed<PalletGroup[]>(() => {
    const counted = this.counted();
    const pallet = counted.pallet;
    const usable = pallet.maxHeightCm - pallet.baseHeightCm;
    const lines = new Map(this.lines().map((line) => [line.product.id as number, line]));
    /* A layer is as high as the side the plan's own fit stands it on (the bare floor's where the plan was counted without spill). */
    const layerCm = new Map(counted.layers.map((layer) => [layer.key, layer.cartonHeightCm]));
    const groups: PalletGroup[] = [];
    let previous: string | null = null;
    this.plan().forEach((planned, index) => {
      /* A run reads as one row only when its pallets are the same: one product, as many omdozen. */
      const same = planned.full && planned.parts.length === 1 ? `${planned.parts[0].key}:${planned.parts[0].cartons}` : null;
      const last = groups.at(-1);
      if (last && same !== null && same === previous) { last.to = index + 1; return; }
      previous = same;
      /* Packed, the products stand side by side: each its share of the load's volume, together as high as the load. */
      const volume = (part: { key: number; cartons: number }) => part.cartons * (lines.get(part.key)?.cbm ?? 0);
      const total = planned.parts.reduce((sum, part) => sum + volume(part), 0);
      const loaded = Math.min(100, Math.max(0, ((planned.heightCm - pallet.baseHeightCm) / usable) * 100));
      groups.push({
        from: index + 1, to: index + 1, full: planned.full, fill: planned.fill,
        /* To hundredths (an omdoos weighs in two decimals): 5 × 14,5 + 15 × 9,6 kg must read 217 here and in the 3D alike, never 216,4999… */
        heightCm: planned.heightCm, weightKg: Math.round(planned.weightKg * 100) / 100,
        blocks: planned.parts.map((part) => ({
          colour: lines.get(part.key)?.colour ?? 'var(--muted)',
          pct: planned.packed ? (total > 0 ? loaded * (volume(part) / total) : 0)
            : Math.min(100, (part.layers * (layerCm.get(part.key) ?? 0) / usable) * 100),
        })),
        parts: planned.parts.map((part) => ({
          name: lines.get(part.key)?.title ?? '', cartons: part.cartons, colour: lines.get(part.key)?.colour ?? '',
        })),
      });
    });
    return groups;
  });

  /**
   * How many more omdozen of each product go on without an extra pallet; worked out for small plans only (each
   * is a re-plan). Up to 10 pallets and 6 cards every try is the plan itself (as full as it goes); beyond, whole
   * layers only, which never promise more room than the fuller plan has.
   */
  readonly room = computed(() => {
    const counted = this.counted();
    const count = counted.plan.length;
    if (count === 0 || count > 30) return [];
    /* On the floor the plan was counted on: a plan without spill has no room the spill would give. */
    const pallet = counted.pallet;
    const plan = counted.layers;
    const packs = new Map(counted.packs.map((pack) => [pack.key, pack]));
    const sides = this.sides();
    /* Packed tries only for small mixes: each is a whole re-pack, per card and per step, on every keystroke. */
    const fuller = count <= 10 && plan.length <= 6 ? (tried: readonly PlanLine[]) => bestPlan(tried, tried.flatMap((line) => {
      const pack = packs.get(line.key);
      return pack ? [{ ...pack, cartons: line.cartons }] : [];
    }), pallet, sides).length : undefined;
    return this.lines()
      .map((line) => ({ line, cartons: roomWithoutExtraPallet(plan, line.plan.key, pallet, count, fuller) }))
      .filter((entry) => entry.cartons > 0);
  });

  /**
   * The plan 3D laden shows (2026-11-26: it draws what the count says; pallet-plan-3d.ts). With quantities on
   * the cards: the page's own plan, a page per carrier. Without: one carrier, which Automatisch fills as the
   * count would: one product at its card's own count, several shared out as Verdeel does it.
   */
  private readonly builderPlan = computed(() => {
    /* The cards as the plan counted them, on the plan's own floor: the page's, or the bare one (counted). */
    const counted = this.counted();
    const lines = this.lines();
    return plan3d(counted.layers.map((plan, index) => ({ plan, pack: packOf(lines[index]) })), () => counted.plan, counted.pallet, this.sides());
  });

  /** The packer's boxes of that plan's carriers, where the plan is the packer's own: the same run, so a page holds what its row in the plan says. */
  private readonly builderLoads = computed(() => planLoads(this.builderPlan(), this.counted().pallet, this.sides()));

  /**
   * 3D laden's page: the carrier of the plan it shows, laid as the plan counts it (pallet-plan-3d.ts). With
   * quantities the view starts on it and the arrows go through the plan's carriers; without, it starts empty
   * and Automatisch lays it. The panel's "van n" is what this carrier holds. The key names everything the
   * count depends on, so a build changed by hand comes back only for this very plan and page.
   */
  readonly builderView = computed(() => {
    const counted = this.counted();
    /* Where the plan was counted without spill, every card lies on the side that plan stands it on. */
    const sideOf = new Map(counted.saved ? counted.layers.map((layer) => [layer.key, layer.fit.cartonsPerPallet > 0 ? layer.fit.up : 'h'] as const) : []);
    const stock = sideOf.size ? this.builderStock().map((item) => ({ ...item, up: sideOf.get(item.group) ?? item.up })) : this.builderStock();
    const cards = new Map(stock.map((item) => [item.key, item]));
    const { paged, plan } = this.builderPlan();
    const pallet = counted.pallet;
    const words = this.words();
    const page = paged ? Math.min(Math.max(0, this.builderPage()), Math.max(0, plan.length - 1)) : 0;
    const planned = plan[page];
    const laid = planned ? planPage(planned, planned.packed ? this.builderLoads()?.[page] ?? null : null, cards, pallet, this.sides()) : null;
    let auto: BuilderBox[] | null = laid?.boxes ?? null;
    const wanted = new Map<number, number>(paged && planned ? planned.parts.map((part) => [part.key, part.cartons]) : []);
    if (!planned && this.tooMany()) {
      /* More carriers than the plan works out (a typo of seven digits): one carrier as full as it goes from everything on the cards. */
      const counted = this.lines().filter((line) => line.cartons > 0 && line.fit.cartonsPerPallet > 0);
      for (const line of counted) wanted.set(line.plan.key, line.cartons);
      const filled = packedFill(cards, counted.map((line) => ({ key: line.plan.key, cartons: line.cartons })), deckOf(pallet), pallet.maxWeightKg, this.sides(), 1);
      auto = filled.length ? settle(filled, cards) : null;
    }
    const pages = paged && plan.length > 1 ? plan.map((_, index) => `${words.label} ${index + 1}`) : [];
    return {
      items: stock.map((item) => (wanted.has(item.group) ? { ...item, wanted: wanted.get(item.group) ?? null } : item)),
      pages, page, heading: pages[page] ?? '3D laden',
      start: paged && laid ? laid.boxes : null,
      auto,
      note: laid?.how === 'layers' ? 'In hele lagen gestapeld, zoals geteld' : null,
      key: builderStoreKey({
        carrier: this.carrier(), type: this.carrier() === 'kar' ? 'kar' : this.profile(), maxHeightCm: this.maxHeight(), spillCm: specSpillCm(pallet),
        turnable: this.turnable(), page,
        cards: this.lines().map((line) => [line.row.productId, line.product.carton.lengthCm ?? 0, line.product.carton.widthCm ?? 0,
          line.product.carton.heightCm ?? 0, line.weightKg, line.cartons] as const),
      }),
    };
  });

  readonly containerFills = computed(() => CONTAINERS.map((container, index) =>
    containerFill(this.lines().map((line) => ({ cartons: line.cartons, capacity: line.containers[index].capacity })), container)));

  /**
   * The phone capsule's answer: the pallets, then the smallest container
   * that takes everything ("20ft 13 %"), else how many 40ft HC; no container
   * part while sizes are missing.
   */
  readonly capsule = computed(() => {
    if (this.summaryKind() !== 'plan') return null;
    const fills = this.containerFills();
    const fit = fills.find((fill) => !fill.incomplete && fill.needed <= 1);
    const largest = fills.at(-1);
    const container = fit ? `${fit.container.label} ${Math.round(fit.share * 100)} %`
      : largest && !largest.incomplete && largest.needed > 1 ? `${largest.needed} × ${largest.container.label}` : null;
    return { pallets: this.palletsText(), container };
  });
  readonly floatShown = computed(() => !this.desktop.active() && this.summaryKind() === 'plan' && !this.summaryInView());

  constructor() {
    this.restore();
    effect(() => {
      /* standardCm is the standard the height was saved under: a device that holds that number never picked
         one and follows a later standard (restore). The same for the kar's height and for the spill. */
      const state = {
        carrier: this.carrier(), profile: this.profile(), heightCm: this.palletHeight(), standardCm: PALLET_MAX_HEIGHT_CM,
        karHeightCm: this.karHeight(), karStandardCm: KAR_MAX_HEIGHT_CM, spillCm: this.spill(), spillStandardCm: STANDARD_SPILL_CM,
        turnable: this.turnable(), rows: this.rows(), recent: this.recentIds(),
      };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode: the picks live as long as the page */ }
    });
    /* The capsule shows while the result is out of view (the tab bar's band counts as out of view). */
    effect((onCleanup) => {
      const summary = this.summary()?.nativeElement;
      if (!summary || typeof IntersectionObserver === 'undefined') { this.summaryInView.set(true); return; }
      const observer = new IntersectionObserver(([entry]) => this.summaryInView.set(entry.isIntersecting), { rootMargin: '0px 0px -96px 0px' });
      observer.observe(summary);
      onCleanup(() => observer.disconnect());
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.flashTimer));
    void this.load();
  }

  async load(): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    try {
      const [products, categories, families] = await Promise.all([
        this.catalog.products(),
        this.catalog.categories().catch(() => [] as Category[]),
        this.catalog.productFamilies({ maxAgeMs: 20_000 }).catch(() => [] as ProductFamily[]),
        this.catalog.unitNames().catch(() => []),
      ]);
      if (this.destroyRef.destroyed) return;
      const usable = products
        .filter((product) => product.id !== null && product.active && !product.demo)
        .sort((left, right) => collator.compare(left.name, right.name) || collator.compare(left.colour ?? '', right.colour ?? ''));
      this.categories.set(categories);
      this.families.set(families);
      this.products.set(usable);
      const known = new Set(usable.map((product) => product.id));
      this.rows.update((rows) => rows.filter((row) => known.has(row.productId)));
      this.recentIds.update((ids) => ids.filter((id) => known.has(id)));
      if (!this.rows().length) this.browserOpen.set(true);
      this.loadError.set(null);
    } catch (error) {
      if (!this.destroyRef.destroyed) this.loadError.set(messageOf(error, 'De producten konden niet worden opgehaald. Probeer opnieuw.'));
    } finally {
      if (!this.destroyRef.destroyed) this.loading.set(false);
    }
  }

  /** A tile: its product on top, or the card it already has. */
  choose(tile: PalletBrowserTile): void {
    const tiles = this.tileOf();
    const row = this.rows().find((candidate) => tiles.get(candidate.productId)?.key === tile.key);
    if (row) this.reveal(row.productId);
    else this.add(tile);
  }

  /** The new card goes on top, in the unit the customer orders in; the browser folds away. */
  private add(tile: PalletBrowserTile): void {
    const product = tile.lead;
    const id = product.id;
    if (id === null || this.full()) return;
    const unit = startUnit(effectiveOrderStep(product), productUnits(product), productSalesUnit(product).isDisplay);
    this.rows.update((rows) => {
      const used = new Set(rows.map((row) => row.slot % PALLET_PRODUCT_COLOURS.length));
      const slot = PALLET_PRODUCT_COLOURS.findIndex((_, index) => !used.has(index));
      return [{ productId: id, quantity: null, unit, slot: slot < 0 ? rows.length : slot }, ...rows];
    });
    this.recentIds.update((ids) => rememberRecent(ids, id, MAX_RECENT));
    this.browserOpen.set(false);
    this.query.set('');
    this.entering.set(id);
    this.hostBridge.haptic('selection');
    this.status.set(`${[tile.name, tile.label].filter(Boolean).join(' · ')} toegevoegd`);
    afterNextRender(() => this.card(id)?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() }), { injector: this.injector });
  }

  /** A tile already in the calculation: the browser folds and its card comes to the centre with a short ring. */
  private reveal(productId: number): void {
    this.browserOpen.set(false);
    this.query.set('');
    /* The ring replaces the card's animation; a rise class left on it would replay when the ring ends. */
    this.entering.set(null);
    this.flash.set(null);
    clearTimeout(this.flashTimer);
    afterNextRender(() => {
      this.card(productId)?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
      this.flash.set(productId);
      this.flashTimer = setTimeout(() => this.flash.set(null), 900);
    }, { injector: this.injector });
  }

  remove(line: CalcLine): void {
    const rows = this.rows();
    const index = rows.findIndex((row) => row.productId === line.row.productId);
    if (index < 0) return;
    const row = rows[index];
    this.rows.set(rows.filter((_, at) => at !== index));
    this.status.set('');
    /* The last card gone: the browser fills the page again, as on an empty start. */
    if (rows.length === 1) this.browserOpen.set(true);
    this.ui.toast(`${line.title} verwijderd`, 'ok', {
      label: 'Ongedaan maken',
      run: () => {
        const restored = withRow(this.rows(), row, index);
        if (!restored) return;
        if (!this.rows().length) this.browserOpen.set(false);
        this.rows.set(restored);
      },
    });
  }

  /** Wissen: every card goes, the browser opens on its first chip; Ongedaan maken brings the cards back. */
  clear(): void {
    const rows = this.rows();
    if (!rows.length) return;
    this.rows.set([]);
    this.browser()?.reset();
    this.query.set('');
    this.browserOpen.set(true);
    this.status.set('');
    this.ui.toast('Berekening gewist', 'ok', {
      label: 'Ongedaan maken',
      run: () => {
        let restored = this.rows();
        rows.forEach((row, index) => { restored = withRow(restored, row, index) ?? restored; });
        this.rows.set(restored);
        if (restored.length) this.browserOpen.set(false);
      },
    });
  }

  /** Enter in the desk search adds the first match. */
  searchEnter(event: Event): void {
    event.preventDefault();
    this.browser()?.chooseFirst();
  }

  /** Esc clears the search first; a second Esc leaves the field. */
  searchEscape(event: Event): void {
    if (!this.query()) { (event.target as HTMLElement).blur(); return; }
    event.preventDefault();
    this.query.set('');
  }

  toSummary(): void {
    this.summary()?.nativeElement.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }

  setHeight(value: number): void {
    if (this.carrier() === 'kar') this.karHeight.set(clampKarHeight(value));
    else this.pickedHeight.set(clampPalletHeight(value, this.profile()));
  }

  /** A typed height within the bounds; anything unreadable shows the height that stays. */
  typeHeight(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value.replace(',', '.'));
    if (Number.isFinite(value) && value > 0) this.setHeight(value);
    input.value = String(this.maxHeight());
  }

  /** A spill within the bounds: whole centimetres, 0 to 5. */
  setSpill(value: number): void {
    this.spill.set(clampSpill(value));
  }

  /** A typed spill within the bounds; anything unreadable shows the spill that stays. */
  typeSpill(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value.trim().replace(',', '.'));
    if (input.value.trim() !== '' && Number.isFinite(value) && value >= 0) this.setSpill(value);
    input.value = String(this.spill());
  }

  /** 3D laden opens on the plan's first carrier. */
  openBuilder(): void {
    this.builderPage.set(0);
    this.builderOpen.set(true);
  }

  setQuantity(line: CalcLine, event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 7);
    if (input.value !== digits) input.value = digits;
    this.patch(line.row.productId, { quantity: digits ? Number(digits) : null });
  }

  /** One omdoos more or less, written in the chosen unit. */
  step(line: CalcLine, direction: 1 | -1): void {
    const per = unitsPerCarton(line.unit, line.units) ?? 1;
    const cartons = Math.max(0, line.cartons + direction);
    this.patch(line.row.productId, { quantity: cartons ? cartons * per : null, unit: line.unit });
  }

  /** Another unit keeps the same omdozen. */
  setUnit(line: CalcLine, unit: CalcUnit): void {
    const per = unitsPerCarton(unit, line.units);
    if (!per) return;
    this.patch(line.row.productId, { unit, quantity: line.cartons ? line.cartons * per : line.row.quantity === null ? null : 0 });
  }

  addCartons(line: CalcLine, cartons: number): void {
    const per = unitsPerCarton(line.unit, line.units) ?? 1;
    this.patch(line.row.productId, { quantity: (line.cartons + cartons) * per, unit: line.unit });
  }

  /**
   * One carrier shared out, as full as it goes (2026-11-27): whole layers, then topped up while the packer still
   * loads every omdoos on the one carrier (shareFullPallet); the quantities become whole omdozen.
   */
  share(): void {
    const lines = this.lines().filter((line) => line.fit.cartonsPerPallet > 0);
    const shared = shareFullPallet(lines.map((line) => line.plan), lines.map((line) => packOf(line)), this.pallet(), this.sides());
    this.rows.update((rows) => rows.map((row) => shared.has(row.productId)
      ? { ...row, unit: 'carton', quantity: shared.get(row.productId) || null } : row));
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  blur(event: Event): void {
    (event.target as HTMLInputElement).blur();
  }

  cm(value: number): string {
    return cm(value);
  }

  cell(cartons: number, per: number): string {
    return cartons > 0 ? (cartons * per).toLocaleString('nl-BE') : '–';
  }

  cartonsText(cartons: number): string {
    return count(cartons, 'omdoos', 'omdozen');
  }

  colourNames(colours: readonly PalletBrowserColour[]): string {
    return colours.map((colour) => colour.name).join(', ');
  }

  /** "96 displays · 576 stuks" for a number of omdozen. */
  unitsLine(line: CalcLine, cartons: number): string | null {
    const parts: string[] = [];
    if (line.units.displaysPerCarton) parts.push(count(cartons * line.units.displaysPerCarton, 'display', 'displays'));
    if (line.units.piecesPerCarton) {
      const piece = productSalesUnit(line.product).piece;
      parts.push(count(cartons * line.units.piecesPerCarton, piece.one, piece.other));
    }
    return parts.length ? parts.join(' · ') : null;
  }

  /**
   * How a full carrier of the card stands: "8 per laag × 6 lagen · 248 cm · 432 kg" where whole layers on one side
   * give it, "Zo vol mogelijk, deels gekanteld · 218 cm · 55 kg" where the packer's stacks side by side take more
   * (pallet-full.ts); the 3D shows how.
   */
  fitFacts(line: CalcLine): string {
    const { fit, full } = line;
    const weightKg = full.cartons * line.weightKg;
    const words = fullLoadWords(full, fit.up);
    const facts = full.how === 'layers'
      ? [`${fit.perLayer} per laag × ${fit.layers} ${fit.layers === 1 ? 'laag' : 'lagen'}`, `${Math.round(fit.heightCm)} cm`]
      : [`${Math.round(full.heightCm)} cm`];
    if (words) facts.unshift(words.charAt(0).toUpperCase() + words.slice(1));
    if (weightKg > 0) facts.push(`${Math.round(weightKg).toLocaleString('nl-BE')} kg`);
    if (full.limitedBy === 'gewicht') facts.push('gewicht bepaalt');
    /* A few omdozen: one carrier on its own takes more than each of several (the packer is not monotone). */
    if (full.alone > full.cartons) facts.push(`één losse ${this.words().one}: ${full.alone.toLocaleString('nl-BE')}`);
    return facts.join(' · ');
  }

  /** The rounding to whole omdozen, or the omdozen in the other units. */
  quantityNote(line: CalcLine): string | null {
    if (!line.cartons) return null;
    if (line.unit === 'carton') {
      const units = this.unitsLine(line, line.cartons);
      return units ? `= ${units}` : null;
    }
    const per = unitsPerCarton(line.unit, line.units) ?? 1;
    const exact = (line.row.quantity ?? 0) === line.cartons * per;
    const units = this.unitsLine(line, line.cartons);
    return `${exact ? '=' : 'Afgerond:'} ${this.cartonsText(line.cartons)}${!exact && units ? ` (${units})` : ''}`;
  }

  /** The omdozen, displays and pieces of the plan; the pieces in their own word when every product shares it. */
  totalsLine(): string {
    const totals = this.totals();
    const parts = [this.cartonsText(totals.cartons)];
    if (totals.displays !== null) parts.push(count(totals.displays, 'display', 'displays'));
    if (totals.pieces !== null) {
      const words = new Map(this.lines().filter((line) => line.cartons && line.units.piecesPerCarton)
        .map((line) => { const piece = productSalesUnit(line.product).piece; return [piece.key, piece] as const; }));
      const piece = words.size === 1 ? [...words.values()][0] : { one: 'stuk', other: 'stuks' };
      parts.push(count(totals.pieces, piece.one, piece.other));
    }
    return parts.join(' · ');
  }

  /**
   * "Europallet 120 × 80 · max 260 cm · spill 2 cm": the floor as it is, the height, and this spill when it is above 0.
   * It wraps between its parts only on a phone (joinUnbroken), never "spill 2" / "cm".
   */
  private labelWith(spillCm: number): string {
    const choice = PALLET_CHOICES.find((candidate) => candidate.id === this.profile()) ?? PALLET_CHOICES[0];
    const floor = this.carrier() === 'kar' ? `Deense kar ${this.karSize}` : `${choice.label} ${choice.size}`;
    return joinUnbroken([floor, `max ${this.maxHeight()} cm`, ...(spillCm > 0 ? [`spill ${spillCm} cm`] : [])]);
  }

  palletsText(): string {
    const words = this.words();
    if (this.tooMany()) return `Meer dan ${MAX_PLANNED_PALLETS} ${words.other}`;
    const pallets = this.plan().length;
    return pallets === 0 ? 'Past niet' : count(pallets, words.one, words.other);
  }

  /** "vol", "72 % vol" for one pallet, "laatste 72 %" for more. */
  lastFill(): string | null {
    const plan = this.plan();
    const last = plan.at(-1);
    if (!last) return null;
    if (last.full) return 'vol';
    const pct = `${Math.round(last.fill * 100)} %`;
    return plan.length === 1 ? `${pct} vol` : `laatste ${pct}`;
  }

  groupTitle(group: PalletGroup): string {
    const noun = capitalize(this.words().one);
    const name = group.from === group.to ? `${noun} ${group.from}` : `${noun} ${group.from}–${group.to}`;
    return `${name} · ${group.full ? 'vol' : `${Math.round(group.fill * 100)} %`}`;
  }

  barWidth(share: number): number {
    const rest = share - Math.floor(share - 1e-9);
    return Math.round(Math.min(1, share > 0 ? rest : 0) * 100);
  }

  /* ------------------------------------------------------------ the facts sheet */

  cartonSize(line: CalcLine): string {
    const { lengthCm, widthCm, heightCm } = line.product.carton;
    return lengthCm && widthCm && heightCm ? `${cm(lengthCm)} × ${cm(widthCm)} × ${cm(heightCm)} cm` : 'Maten ontbreken';
  }

  /** "24 stolpen", "12 displays · 144 bowls". */
  contents(line: CalcLine): string {
    return line.units.perCarton === null ? 'Doosinhoud ontbreekt' : this.unitsLine(line, 1) ?? 'Doosinhoud ontbreekt';
  }

  /** "Geteld: 40ft, 40ft HC" and "Op volume: 20ft". */
  containerSources(line: CalcLine): string[] {
    const counted = line.containers.filter((entry) => entry.capacity?.counted).map((entry) => entry.container.label);
    const volume = line.containers.filter((entry) => entry.capacity && !entry.capacity.counted).map((entry) => entry.container.label);
    const texts = [...(counted.length ? [`Geteld: ${counted.join(', ')}`] : []), ...(volume.length ? [`Op volume: ${volume.join(', ')}`] : [])];
    return texts.length ? texts : ['Maten ontbreken'];
  }

  /** "Klant bestelt per": Omdoos, Display or the piece word. */
  orderUnit(product: Product): string {
    const step = effectiveOrderStep(product);
    return step === 'CARTON' ? 'Omdoos' : step === 'PACKAGE' ? 'Display' : capitalize(productSalesUnit(product).singular);
  }

  dotOf(line: CalcLine, variant: Product): string | null {
    return line.colours.find((colour) => collator.compare(colour.name, variant.colour?.trim() ?? '') === 0)?.hex ?? null;
  }

  private card(productId: number): HTMLElement | null {
    return this.element.nativeElement.querySelector<HTMLElement>(`.pc-card[data-row="${productId}"]`);
  }

  private patch(productId: number, change: Partial<CalcRow>): void {
    this.rows.update((rows) => rows.map((row) => (row.productId === productId ? { ...row, ...change } : row)));
  }

  private line(
    row: CalcRow, product: Product, tile: PalletBrowserTile | null, twin: boolean, pallet: ReturnType<typeof palletSpec>, words: CarrierWords,
    turnable: boolean,
  ): CalcLine {
    const units = productUnits(product);
    const piece = productSalesUnit(product).piece;
    const unitOptions: SegmentOption[] = [{ id: 'carton', label: 'Omdoos' }];
    if (units.displaysPerCarton) unitOptions.push({ id: 'display', label: 'Display' });
    if (units.piecesPerCarton) unitOptions.push({ id: 'piece', label: capitalize(piece.one) });
    const unit = unitOptions.some((option) => option.id === row.unit) ? row.unit : 'carton';
    const carton = product.carton;
    const fit = cardFit(product, pallet, turnable);
    const full = cardFull(product, pallet, turnable, fit);
    const cartons = cartonsFor(row.quantity, unit, units);
    const weightKg = cartonWeight(product);
    const problem = fit.problem ? problemText(fit.problem, words) : units.perCarton === null ? 'Doosinhoud ontbreekt' : null;
    const colour = product.colour?.trim() || null;
    return {
      row, product, tile, unit, units, fit, full, cartons, weightKg, problem, unitOptions,
      title: [tile?.name ?? product.name, tile?.label, twin ? colour : null].filter(Boolean).join(' · '),
      colours: tile?.colours ?? (colour ? [{ name: colour, hex: product.colourHex }] : []),
      colour: PALLET_PRODUCT_COLOURS[row.slot % PALLET_PRODUCT_COLOURS.length],
      photo: tile?.photo ?? salesPhotoUrl(product),
      pieceLabel: capitalize(piece.other),
      containers: CONTAINERS.map((container) => ({ container, capacity: containerCapacity(product, units, container) })),
      plan: planLine(product, cartons, fit, full),
      cbm: (product.cartonCbm && product.cartonCbm > 0 ? product.cartonCbm : null) ?? cartonCbm(carton),
    };
  }

  private restore(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const stored = JSON.parse(raw) as {
        carrier?: unknown; profile?: unknown; heightCm?: unknown; standardCm?: unknown; karHeightCm?: unknown; karStandardCm?: unknown;
        spillCm?: unknown; spillStandardCm?: unknown; turnable?: unknown; rows?: unknown; recent?: unknown;
      };
      if (CARRIERS.includes(stored.carrier as CarrierKind)) this.carrier.set(stored.carrier as CarrierKind);
      /* A kar height equal to the standard it was saved under was never picked and follows today's (190 cm before 15 November). */
      const karSavedUnder = typeof stored.karStandardCm === 'number' ? stored.karStandardCm : KAR_FORMER_STANDARD_CM;
      if (typeof stored.karHeightCm === 'number' && stored.karHeightCm !== karSavedUnder) this.karHeight.set(clampKarHeight(stored.karHeightCm));
      /* A spill equal to the standard it was saved under was never picked and follows today's standard; a state from
         before 2026-11-26 holds none and takes the standard too. */
      if (typeof stored.spillCm === 'number' && typeof stored.spillStandardCm === 'number' && stored.spillCm !== stored.spillStandardCm) {
        this.spill.set(clampSpill(stored.spillCm));
      }
      if (typeof stored.turnable === 'boolean') this.turnable.set(stored.turnable);
      const profile = PALLET_CHOICES.find((choice) => choice.id === stored.profile);
      if (profile) this.profile.set(profile.id);
      /* A height equal to the standard it was saved under was never picked: the device follows today's
         standard. A state without standardCm was saved while the standard was 220 cm (7-10 November 2026);
         a 220 picked on purpose in those days cannot be told from it and follows too. */
      const savedUnder = typeof stored.standardCm === 'number' ? stored.standardCm : PALLET_FORMER_STANDARD_CM;
      if (typeof stored.heightCm === 'number' && stored.heightCm !== savedUnder) {
        this.pickedHeight.set(clampPalletHeight(stored.heightCm, this.profile()));
      }
      if (Array.isArray(stored.rows)) {
        const seen = new Set<number>();
        this.rows.set(stored.rows.filter(storedRow).filter((row) => !seen.has(row.productId) && !!seen.add(row.productId)).slice(0, MAX_ROWS));
      }
      if (Array.isArray(stored.recent)) {
        this.recentIds.set([...new Set(stored.recent.filter((id): id is number => Number.isSafeInteger(id)))].slice(0, MAX_RECENT));
      }
      this.browserOpen.set(!this.rows().length);
    } catch { /* private mode or an older shape: start empty */ }
  }
}
