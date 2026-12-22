import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, OnInit, TemplateRef, afterNextRender, computed, inject, input, output, signal, viewChild,
} from '@angular/core';
import type { LoadRecordView, LoadUnit, OrderPallet, Product, SalesOrderView } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { SalesApi } from '../../core/api/sales-api';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { layoutFromUnits, recordFits, recordMismatchText, relabelUnits, savedAtText } from './load-record-model';
import {
  EMPTY_BUILD, orderLoad3d, orderLoadOn, otherNotice3d, pageForListed, palletLabel3d, palletNotice3d, recordLoad3d, type OrderLoad3d, type OtherLoad3d,
  type PalletBuild,
} from './order-pallets-3d-model';
import { PalletBuilder } from './pallet-builder';
import {
  deckOf, extentOf, landing, sameBuild, settle, solidsOf, tapSpot, type BuilderBox, type BuilderDraft, type BuilderEdit, type BuilderItem,
} from './pallet-builder-model';
import { CARRIER_WORDS, carrierOf, carrierWords, specSpillCm, type CarrierKind } from './pallet-calculator-model';
import { nextPalletLabel, palletTypeLabel, shippedPallets } from './pallet-stack';
import { plannerLines, plannerSpec, standardSpec } from './shipping-planner-model';

/** One page of the laadindeling being changed in 3D: its name, its type, its boxes, and what 3D does not draw of it. */
interface DraftPage {
  label: string;
  type: string;
  boxes: BuilderBox[];
  /** Omdozen of this page set down on the ground beside it (the builder's ground): kept nowhere, Bewaren waits for them. */
  ground: BuilderBox[];
  /** Omdozen on this page 3D does not draw (no sizes, too large): they stay on it, and it is kept without boxes. */
  missing: { productId: number; cartons: number }[];
  /** Goes up when a box leaves or comes from another page: the view lays the page again from its draft. */
  rev: number;
}

/**
 * A sales order's pallets in 3D, one at a time with the arrows between them:
 * the builder of Palletberekening with the order's omdozen loaded as full as
 * they go, the first pallet before the next (order-pallets-3d-model.ts).
 * They can be turned, laid on their side and moved to look (Emre,
 * 2026-11-25: "je mag kantelen"); none comes or goes (the planner changes
 * what stands where), and "Zoals berekend" lays them back.
 * three.js loads only when it opens (the @defer below).
 *
 * Laadindeling (2026-12-10, Emre: "dus daar moeten we de 3D ook kunnen
 * bewaren"): with a kept laadindeling the view opens on it (a unit kept from
 * 3D stands exactly as kept). On the order's own carrier every change is
 * kept here as a draft per page across paging; a chosen omdoos can go to
 * another pallet or a new one (Naar…), and Bewaren keeps all pages as the
 * order's laadindeling, never its hand layout: price, freight and pallet
 * count stay. Closing with changes asks Bewaren / Weggooien / Annuleren.
 * The record comes from the host (the pakbon sheet) or is fetched on opening.
 *
 * Pallet | Deense kar at the top of the view (Emre, 2026-11-25: "ook bij 3d
 * weergave kunnen switchen", "alleen bekijken"): it always opens on the
 * order's own carrier; the other one shows all of the order's omdozen loaded
 * on it as full as they go (a kar at 230 cm, a europallet at 260 cm) with
 * "Alleen bekijken · de order telt 3 pallets". Nothing is stored and nothing
 * goes to the order there, and nothing can be changed there.
 *
 * Spill (2026-11-26): both carriers are loaded with the document's own spill
 * (the other one at its standard height all the same); the subtitle names a
 * spill above 0, and an omdoos within it is no warning.
 */
@Component({
  selector: 'app-order-pallets-3d',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, PalletBuilder],
  host: { '(document:keydown)': 'key($event)' },
  template: `
    @defer (on immediate) {
      @if (record() !== undefined) {
        <app-pallet-builder [items]="build().items" [carrier]="carrier()" [spec]="spec()" [heading]="heading()" [label]="label()"
                            [turnable]="true" [fixed]="true" [initialBoxes]="build().boxes" [buildKey]="buildKey()"
                            [pages]="pages()" [page]="page()" [notice]="notice()" (paged)="chosen.set($event)" (closed)="requestClose()"
                            [carrierSwitch]="true" (carrierPicked)="pick($event)"
                            [edit]="edit()" (edited)="edited($event)" (resetAsked)="reset()" />
      } @else {
        <div class="op3-wait" role="status">3D laden…</div>
      }
    } @loading (after 120ms; minimum 300ms) {
      <div class="op3-wait" role="status">3D laden…</div>
    } @error {
      <div class="op3-wait" role="alert">3D kon niet laden. <button class="btn btn--sm" type="button" (click)="closed.emit()">Sluiten</button></div>
    }

    <ng-template #toolsRef>
      @if (dirty()) {
        <button class="op3-save" type="button" [disabled]="saving()" (click)="save()"
                [title]="makesLayout() ? 'Bewaren als eigen indeling · telling en vracht volgen' : 'Bewaren als laadindeling · prijs en vracht blijven'">
          <app-icon name="tick" [size]="16" /><span>{{ saving() ? 'Bewaren…' : 'Bewaren' }}</span>
        </button>
      }
    </ng-template>
    <ng-template #pickRef let-box>
      <button type="button" class="op3-move" (click)="openMove(box.id)" [title]="'Naar een andere ' + words().one" aria-haspopup="menu">
        <app-icon name="move" [size]="17" /><span>Naar…</span>
      </button>
    </ng-template>

    @if (moveFor() !== null) {
      <div class="op3-layer" (click)="moveFor.set(null)">
        <div class="op3-menu" role="menu" [attr.aria-label]="'Omdoos naar'" (click)="$event.stopPropagation()">
          @for (target of targets(); track target.page) {
            <button type="button" role="menuitem" (click)="move(target.page)">Naar {{ target.label }}</button>
          }
          <button type="button" role="menuitem" (click)="move('new')">Naar nieuwe {{ words().one }}</button>
          <button type="button" class="op3-menu__cancel" (click)="moveFor.set(null)">Annuleren</button>
        </div>
      </div>
    }
    @if (asking()) {
      <div class="op3-layer">
        <div class="op3-ask" role="alertdialog" aria-modal="true" aria-labelledby="op3-ask-title" aria-describedby="op3-ask-text">
          <h2 id="op3-ask-title">{{ makesLayout() ? 'Indeling bewaren?' : 'Laadindeling bewaren?' }}</h2>
          <p id="op3-ask-text">{{ makesLayout() ? 'Je wijzigingen zijn nog niet bewaard. Bewaard krijgt de order deze ' + words().other + ': telling en vracht volgen.'
            : 'Je wijzigingen zijn nog niet bewaard. Prijs en vracht blijven zoals ze zijn.' }}</p>
          <div class="op3-ask__actions">
            <button class="btn" type="button" (click)="asking.set(false)">Annuleren</button>
            <button class="btn" type="button" [disabled]="saving()" (click)="discard()">Weggooien</button>
            <button class="btn btn--primary" type="button" [disabled]="saving()" (click)="save(true)">{{ saving() ? 'Bewaren…' : 'Bewaren' }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    :host{display:contents}
    .op3-wait{position:fixed;inset:0;z-index:190;display:grid;place-content:center;gap:12px;justify-items:center;background:var(--surface-2);color:var(--muted);font-size:14px}
    .op3-save{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 14px;border:0;border-radius:999px;background:var(--action);color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .op3-save:disabled{opacity:.6;cursor:default}
    .op3-move{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:52px;height:48px;padding:0 6px;border:0;border-radius:12px;background:none;color:var(--ink);font:inherit;font-size:11px;font-weight:650;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .op3-move:hover,.op3-move:active{background:var(--surface-2)}
    .op3-layer{position:fixed;inset:0;z-index:195;display:flex;align-items:flex-end;justify-content:center;padding:0 10px calc(24px + env(safe-area-inset-bottom,0px));background:rgb(26 22 20 / 28%)}
    .op3-menu,.op3-ask{display:grid;gap:2px;width:min(360px,100%);padding:6px;border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--ink);box-shadow:0 12px 36px rgb(40 28 18 / 22%)}
    .op3-menu button{min-height:46px;padding:0 14px;border:0;border-radius:12px;background:none;color:var(--ink);font:inherit;font-size:15px;font-weight:600;text-align:left;cursor:pointer}
    .op3-menu button:hover,.op3-menu button:focus-visible{background:var(--surface-2);outline:none}
    .op3-menu .op3-menu__cancel{color:var(--muted);text-align:center}
    .op3-ask{gap:8px;padding:16px}
    .op3-ask h2{margin:0;font-size:17px;font-weight:750}
    .op3-ask p{margin:0;color:var(--muted);font-size:13.5px;line-height:1.4}
    .op3-ask__actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:6px}
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px){
      .op3-move{flex:1;height:52px;font-size:12px}
      .op3-save span{display:none}.op3-save{width:40px;padding:0;justify-content:center}
    }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover){.op3-layer{align-items:center;padding:24px}}
  `],
})
export class OrderPallets3d implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  readonly view = input.required<SalesOrderView>();
  /** The catalogue: the omdoos sizes, colours and pieces (the priced order has no omdoos sizes). */
  readonly products = input<readonly Product[]>([]);
  /** The pallet it opens on, from 0. */
  readonly start = input(0);
  /** The laadindeling when the host has it (the pakbon sheet: null when none); left out, the view fetches it when it opens. */
  readonly given = input<LoadRecordView | null | undefined>(undefined, { alias: 'record' });
  readonly closed = output<void>();
  /** Bewaren kept the laadindeling (or a 409 brought the newest one): the host's summary follows. */
  readonly saved = output<LoadRecordView | null>();
  /**
   * The host can take a hand layout (the editor, Transport & levering on a document whose transport may change). On a
   * concept, Bewaren then makes the pages the order's own pallets (Zelf indelen; 2026-12-11, Emre: "als ik zelf net op 4
   * pallets heb gekregen ipv 5 in de 3d ... moet dit ook veranderen naar 4 en ook meteen manueel ingedeeld worden"), so
   * the count and the freight follow; the placement is kept as the laadindeling, so 3D reopens as built.
   */
  readonly handLayout = input(false);
  readonly layout = output<OrderPallet[]>();
  readonly makesLayout = computed(() => this.handLayout() && this.view().order.status === 'CONCEPT' && (this.view().order.loadMode ?? 'PALLETS') === 'PALLETS');

  readonly chosen = signal<number | null>(null);
  /** The laadindeling the view stands on: undefined while it is fetched, null when there is none. */
  readonly record = signal<LoadRecordView | null | undefined>(undefined);
  private readonly recordFailed = signal(false);
  /** The pages as changed here; null: as they opened. */
  readonly draft = signal<DraftPage[] | null>(null);
  /** Goes up when every page is laid again (Zoals berekend, Bewaren, a newer record). */
  private readonly epoch = signal(0);
  readonly saving = signal(false);
  readonly asking = signal(false);
  /** The chosen omdoos whose "Naar…" menu is open. */
  readonly moveFor = signal<number | null>(null);

  private readonly toolsTpl = viewChild<TemplateRef<unknown>>('toolsRef');
  private readonly pickTpl = viewChild<TemplateRef<{ $implicit: BuilderBox }>>('pickRef');

  /** The order's own carrier: a pallet, or the Deense kar. */
  readonly own = computed<CarrierKind>(() => carrierOf(this.view().order.palletProfile));
  /** The other carrier while it is shown (view only); null: the order's own. */
  private readonly shown = signal<CarrierKind | null>(null);
  readonly carrier = computed<CarrierKind>(() => this.shown() ?? this.own());
  /** The other carrier is shown: the order's omdozen on it for a look, not the order's own pallets. */
  readonly other = computed(() => this.carrier() !== this.own());
  /** The own carrier's page while the other one is shown: back on the own carrier, the view opens there again. */
  private ownPage: number | null = null;
  readonly words = computed(() => carrierWords(this.view().order.palletProfile));

  /** The order's own carrier as the server priced it; the lines (colours, problems, counts) are always its own. */
  private readonly ownSpec = computed(() => plannerSpec(this.view()));
  /** The other carrier stands at its standard height with the document's own spill (on a kar across the width only). */
  readonly spec = computed(() => (this.other() ? standardSpec(this.carrier(), specSpillCm(this.ownSpec())) : this.ownSpec()));
  private readonly lines = computed(() => plannerLines(this.view(), this.ownSpec()));
  private readonly productMap = computed(() => new Map(this.products().flatMap((product) =>
    product.id == null ? [] : [[product.id, product] as const])));
  /**
   * The own carrier's pallets laid out at once: the kept laadindeling, else the order's pallets (the first is filled
   * before the next, so one cannot be laid without the ones before it).
   */
  private readonly ownLoad = computed<OrderLoad3d>(() => {
    /* A kept laadindeling that no longer fits the order (its omdozen changed since) is not shown: the order's pallets are. */
    const units = this.record()?.units ?? [];
    return units.length && recordFits(this.view(), units) ? recordLoad3d(this.view(), units, this.ownSpec(), this.lines(), this.productMap())
      : orderLoad3d(this.view(), this.ownSpec(), this.lines(), this.productMap());
  });
  /** The other carrier is packed only while it is shown (a large order takes a moment). */
  private readonly load = computed<OrderLoad3d | OtherLoad3d>(() => (this.other()
    ? orderLoadOn(this.lines(), this.productMap(), this.spec()) : this.ownLoad()));
  private readonly pallets = computed(() => this.load().pallets);

  /** Every product the own pages show, once: a box that goes to another page takes its panel entry along. */
  private readonly allItems = computed(() => {
    const items = new Map<number, BuilderItem>();
    for (const build of this.ownLoad().builds) for (const item of build.items) if (!items.has(item.key)) items.set(item.key, item);
    return items;
  });
  /** Each own page's boxes as it opened (settled as the builder lays them). */
  private readonly opened = computed(() => this.ownLoad().builds.map((build) => settle([...build.boxes], this.allItems())));

  /** Changes can be kept: a saved order on pallets, no credit note, the laadindeling known. */
  readonly editable = computed(() => {
    const order = this.view().order;
    return order.id > 0 && order.docType !== 'CREDITNOTA' && (order.loadMode ?? 'PALLETS') === 'PALLETS'
      && this.record() !== undefined && !this.recordFailed() && this.ownLoad().pallets.length > 0;
  });

  readonly pages = computed(() => (!this.other() && this.draft()
    ? (this.draft() as DraftPage[]).map((page) => page.label) : this.pallets().map((pallet) => pallet.label)));
  /** start counts in the planner's list; loaded again, it opens on the pallet carrying most of that row's omdozen. */
  readonly page = computed(() => Math.min(Math.max(0, this.chosen() ?? pageForListed(this.load(), this.start())),
    Math.max(0, this.pages().length - 1)));
  private readonly pallet = computed(() => this.pallets()[this.page()]);
  private readonly draftPage = computed(() => (this.other() ? undefined : this.draft()?.[this.page()]));
  readonly build = computed<PalletBuild>(() => {
    const opened = this.load().builds[this.page()] ?? EMPTY_BUILD;
    const draft = this.draftPage();
    if (!draft) return opened;
    /* The panel follows the draft: what stands on this page now, in the order the pages first showed the products. */
    const counts = new Map<number, number>();
    /* What belongs to this page: on the carrier and set down on the ground beside it ("3 van 4" while one is on the ground). */
    for (const box of [...draft.boxes, ...draft.ground]) counts.set(box.key, (counts.get(box.key) ?? 0) + 1);
    const items = [...this.allItems().values()].filter((item) => counts.has(item.key))
      .map((item) => ({ ...item, wanted: counts.get(item.key) ?? 0 }));
    return { ...opened, items };
  });
  readonly heading = computed(() => this.draftPage()?.label ?? this.pallet()?.label ?? CARRIER_WORDS[this.carrier()].label);
  /** "Europallet 120 × 80 · max 260 cm · zo vol mogelijk": the automatic pallets filled one after the other (the other carrier always). */
  readonly label = computed(() => `${palletLabel3d(this.spec())}${this.load().source === 'packed' ? '\u00a0· zo\u00a0vol\u00a0mogelijk' : ''}`);
  readonly notice = computed(() => {
    const load = this.load();
    if (this.other() && 'capped' in load) {
      const view = this.view();
      return otherNotice3d(load, CARRIER_WORDS[this.carrier()], carrierWords(view.order.palletProfile), shippedPallets(view.priced.totals));
    }
    const record = this.record();
    const stale = recordMismatchText(this.view(), record ?? null);
    const notes = [
      stale && record ? `Bewaarde laadindeling (${savedAtText(record.savedAt)}) past niet meer: ${stale} · berekend getoond`
        : record?.units.length ? `Laadindeling · ${savedAtText(record.savedAt)}`.trim() : null,
      this.recordFailed() ? 'Laadindeling niet geladen · alleen bekijken' : null,
      palletNotice3d(this.pallet(), this.build(), this.spec(), load),
    ].filter((note): note is string => !!note);
    return notes.length ? notes.join(' · ') : null;
  });

  /** Something differs from what opened: a box moved, turned or went to another page, or a page came. */
  readonly dirty = computed(() => {
    const draft = this.draft();
    if (!draft) return false;
    const opened = this.opened();
    return draft.length !== opened.length || draft.some((page, index) => page.ground.length > 0 || !sameBuild(page.boxes, opened[index]));
  });
  /** The builder's edit mode: on the own carrier, when changes can be kept. */
  readonly edit = computed<BuilderEdit | null>(() => (this.other() || !this.editable() ? null : {
    resume: this.draftPage()?.boxes ?? null, resumeGround: this.draftPage()?.ground ?? null, dirty: this.dirty(),
    tools: this.toolsTpl() ?? null, pick: this.pickTpl() ?? null,
  }));
  /** The other pages a chosen omdoos can go to. */
  readonly targets = computed(() => this.pages().flatMap((label, page) => (page === this.page() ? [] : [{ page, label }])));

  ngOnInit(): void {
    const given = this.given();
    if (given !== undefined) { this.record.set(given); return; }
    const order = this.view().order;
    if (!(order.id > 0) || order.docType === 'CREDITNOTA' || (order.loadMode ?? 'PALLETS') !== 'PALLETS') { this.record.set(null); return; }
    this.sales.loadRecord(order.id).then((record) => this.record.set(record), () => {
      this.recordFailed.set(true);
      this.record.set(null);
    });
  }

  /** Escape while "3D laden…" or its error shows; once the builder is there, Escape is its own (it first lets go of a box). */
  key(event: KeyboardEvent): void {
    if (this.moveFor() !== null || this.asking()) {
      /* The menu or the question over the view: their keys only (the builder's listener comes after this one). */
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        this.moveFor.set(null);
        this.asking.set(false);
      } else if (event.key === 'Tab') this.trapTab(event);
      return;
    }
    if (event.key !== 'Escape' || event.defaultPrevented || this.host.nativeElement.querySelector('.pb3')) return;
    event.preventDefault();
    this.closed.emit();
  }

  private trapTab(event: KeyboardEvent): void {
    const buttons = [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.op3-layer button:not([disabled])')];
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
  }

  private focusLayer(selector: string): void {
    afterNextRender({ read: () => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus() }, { injector: this.injector });
  }

  /** Pallet or Deense kar, for a look: the other carrier from its first one; back on the own carrier where it was. */
  pick(kind: CarrierKind): void {
    if (kind === this.carrier()) return;
    if (kind === this.own()) {
      this.shown.set(null);
      this.chosen.set(this.ownPage);
      this.ownPage = null;
      return;
    }
    if (!this.other()) this.ownPage = this.chosen();
    this.shown.set(kind);
    this.chosen.set(0);
  }

  /**
   * Another pallet, another carrier, another spill, other omdozen on this one (the order changed under the view), a box
   * that left or came, or every page laid again: the builder starts again from them.
   */
  readonly buildKey = computed(() => {
    const spec = this.spec();
    return JSON.stringify([this.carrier(), this.page(), this.pallet()?.items ?? [], spec.lengthCm, spec.widthCm, spec.baseHeightCm, spec.maxHeightCm,
      spec.spillLengthCm ?? 0, spec.spillWidthCm ?? 0, this.draftPage()?.rev ?? 0, this.epoch()]);
  });

  /* ------------------------------------------------------------ laadindeling */

  /** The pages as they opened, as a draft. */
  private firstDraft(): DraftPage[] {
    const load = this.ownLoad();
    const opened = this.opened();
    const type = palletTypeLabel(this.view().order.palletProfile);
    return load.pallets.map((pallet, index) => ({
      label: pallet.label, type: pallet.ownType ?? type, boxes: opened[index] ?? [], ground: [], rev: 0,
      missing: (load.builds[index]?.missing ?? []).map(({ productId, cartons }) => ({ productId, cartons })),
    }));
  }

  /** The builder changed the page (or opened it): kept as the page's draft when it differs. */
  edited({ boxes, ground }: BuilderDraft): void {
    if (this.other() || !this.editable()) return;
    const page = this.page();
    const draft = this.draft();
    const base = draft ? draft[page]?.boxes : this.opened()[page];
    const baseGround = draft ? draft[page]?.ground ?? [] : [];
    const sameGround = ground.length === baseGround.length && ground.every((box, index) => box.id === baseGround[index].id);
    if (!base || (sameBuild(boxes, base) && sameGround)) return;
    const pages = draft ?? this.firstDraft();
    this.draft.set(pages.map((entry, index) => (index === page ? { ...entry, boxes: [...boxes], ground: [...ground] } : entry)));
  }

  /** "Zoals berekend": every page back as it opened (a box that went to another page comes back). */
  reset(): void {
    this.draft.set(null);
    this.epoch.update((value) => value + 1);
  }

  openMove(id: number): void {
    this.moveFor.set(id);
    this.focusLayer('.op3-menu button');
  }

  /**
   * The chosen omdoos to another page or a new one: it leaves this page (what stood on it drops) and goes where the
   * builder would set one more of it (on the floor or the layer's next place), else on top in the middle.
   */
  move(to: number | 'new'): void {
    const id = this.moveFor();
    this.moveFor.set(null);
    if (id === null || this.other() || !this.editable()) return;
    const page = this.page();
    const pages = [...(this.draft() ?? this.firstDraft())];
    const from = pages[page];
    /* On the carrier or set down on the ground beside it. */
    const box = from?.boxes.find((candidate) => candidate.id === id) ?? from?.ground.find((candidate) => candidate.id === id);
    const items = this.allItems();
    const item = box ? items.get(box.key) : undefined;
    if (!from || !box || !item) return;
    if (to === 'new') {
      pages.push({ label: nextPalletLabel(pages, this.words().label), type: palletTypeLabel(this.view().order.palletProfile), boxes: [], ground: [], missing: [], rev: 0 });
    }
    const target = to === 'new' ? pages.length - 1 : to;
    const onto = pages[target];
    if (target === page || !onto) return;
    const deck = deckOf(this.ownSpec());
    const solids = solidsOf(onto.boxes, items);
    const spot = tapSpot(solids, item, box.up, deck);
    const place = spot ?? { ...landing(solids, extentOf(item, box.up, box.turned), deck.lengthCm / 2, deck.widthCm / 2, deck, null), up: box.up, turned: box.turned };
    const nextId = [...onto.boxes, ...onto.ground].reduce((max, other) => Math.max(max, other.id), 0) + 1;
    pages[page] = {
      ...from, boxes: settle(from.boxes.filter((other) => other.id !== id), items), ground: from.ground.filter((other) => other.id !== id), rev: from.rev + 1,
    };
    pages[target] = {
      ...onto, rev: onto.rev + 1,
      boxes: settle([...onto.boxes, { id: nextId, key: box.key, x: place.x, y: place.y, z: place.z, up: place.up, turned: place.turned }], items),
    };
    this.draft.set(pages);
    this.ui.toast(`Omdoos naar ${onto.label}`);
  }

  /** The draft as the laadindeling's units: per page its omdozen counted from its boxes, its height the top of the highest box. */
  private units(pages: readonly DraftPage[]): LoadUnit[] {
    const spec = this.ownSpec();
    const items = this.allItems();
    const units = pages.flatMap((page): LoadUnit[] => {
      const counts = new Map<number, number>();
      for (const box of page.boxes) counts.set(box.key, (counts.get(box.key) ?? 0) + 1);
      for (const part of page.missing) counts.set(part.productId, (counts.get(part.productId) ?? 0) + part.cartons);
      if (!counts.size) return [];
      /* Omdozen 3D does not draw cannot be placed: such a page is kept by its list only. */
      const boxed = !page.missing.length;
      let top = 0;
      for (const solid of solidsOf(page.boxes, items)) top = Math.max(top, solid.y + solid.sy);
      const round = (value: number) => Math.round(value * 100) / 100;
      return [{
        label: page.label.slice(0, 80), type: page.type.slice(0, 60) || null,
        heightCm: boxed && page.boxes.length ? Math.min(400, Math.max(1, Math.ceil(spec.baseHeightCm + top - 1e-6))) : null,
        items: [...counts].map(([productId, cartons]) => ({ productId, cartons })),
        boxes: boxed ? page.boxes.map(({ id, key, x, y, z, up, turned }) => ({ id, key, x: round(x), y: round(y), z: round(z), up, turned })) : null,
      }];
    });
    return relabelUnits(units, this.words().label);
  }

  /**
   * Bewaren: all pages as the order's laadindeling; on a concept whose host takes a hand layout (makesLayout) first as the
   * order's own pallets, so the count and the freight follow. The view then stands on what was kept.
   */
  async save(close = false): Promise<void> {
    const draft = this.draft();
    if (this.saving()) return;
    if (!draft || !this.dirty()) { if (close) this.closed.emit(); return; }
    /* An omdoos still on the ground stands on no pallet: kept, the laadindeling would miss it (and the pakbon not use it). */
    const down = draft.reduce((sum, page) => sum + page.ground.length, 0);
    if (down) {
      this.asking.set(false);
      this.ui.toast(`Zet eerst ${down === 1 ? 'de omdoos' : `de ${down.toLocaleString('nl-BE')} omdozen`} van de grond op een ${this.words().one}`, 'err');
      return;
    }
    const orderId = this.view().order.id;
    const units = this.units(draft);
    const asLayout = this.makesLayout();
    if (asLayout) {
      /* The order's own pallets first (the host's view follows at once), with their 3D height. */
      const layout = layoutFromUnits(this.view(), units);
      if ('error' in layout) { this.asking.set(false); this.ui.toast(layout.error, 'err'); return; }
      this.layout.emit(layout.pallets);
    }
    this.saving.set(true);
    try {
      const saved = await this.sales.saveLoadRecord(orderId, units, this.record()?.savedAt ?? null);
      this.settled(saved);
      this.ui.toast(asLayout
        ? `Eigen indeling bewaard · ${units.length.toLocaleString('nl-BE')} ${units.length === 1 ? this.words().one : this.words().other}, vracht volgt`
        : 'Laadindeling bewaard · prijs en vracht blijven');
      if (close) this.closed.emit();
    } catch (failure: unknown) {
      this.asking.set(false);
      if ((failure as { status?: number } | null)?.status === 409) {
        /* Changed elsewhere meanwhile: the newest one is shown, this draft goes. */
        this.ui.toast(messageOf(failure, 'De laadindeling is intussen gewijzigd. Open ze opnieuw.'), 'err');
        try { this.settled(await this.sales.loadRecord(orderId)); } catch { /* the view keeps what it had */ }
      } else {
        this.ui.toast(messageOf(failure, 'Bewaren lukte niet. Probeer opnieuw.'), 'err');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private settled(record: LoadRecordView | null): void {
    this.record.set(record);
    this.draft.set(null);
    this.asking.set(false);
    this.epoch.update((value) => value + 1);
    this.saved.emit(record);
  }

  /** Sluiten (×, Escape): with changes not kept, the question first. */
  requestClose(): void {
    if (this.saving()) return;
    if (!this.dirty()) { this.closed.emit(); return; }
    this.asking.set(true);
    this.focusLayer('.op3-ask .btn--primary');
  }

  discard(): void {
    this.asking.set(false);
    this.draft.set(null);
    this.closed.emit();
  }
}
