import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import type { LoadRecordView, LoadUnit, OrderPallet, Product, SalesOrderView } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { SalesApi } from '../../core/api/sales-api';
import { Icon } from '../../shared/icon';
import { NumPipe } from '../../shared/pipes';
import { Sheet, Ui } from '../../shared/ui';
import { layoutFromUnits, orderedProducts, packingUnits, placedCartons, recordComplete, recordFits, relabelUnits, sameItems } from './load-record-model';
import { carrierWords } from './pallet-calculator-model';
import { PalletStepper } from './pallet-glyph';
import { nextPalletLabel, palletTypeLabel } from './pallet-stack';

/** One pallet in the editor: what it carries now, and the unit it started as (its boxes stay while its contents do). */
interface DraftUnit {
  key: number;
  label: string;
  type: string | null;
  items: { productId: number; cartons: number }[];
  origin: LoadUnit | null;
}

/**
 * Aanduiden (2026-12-10): which omdozen ended up on which pallet, marked by list. It starts from the laadindeling, else
 * from what the pakbon would print (the hand pallets, else the automatic ones). A card per pallet with an omdozen
 * stepper per product, "Naar…" to move omdozen to another or a new pallet, a product's loose omdozen put on with
 * "Product erbij", an empty pallet removed; under them every product against the order. Bewaren keeps it as the
 * order's laadindeling (a pallet whose contents did not change keeps its 3D placement); price, freight and the
 * order's pallets stay. A nested iOS sheet on the phone, a dialog on the desk.
 */
@Component({
  selector: 'app-load-record-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, NumPipe, PalletStepper, Sheet],
  template: `
    <app-sheet title="Aanduiden" variant="ios" [wide]="true" (closed)="cancel()">
      <div body class="le">
        @if (error()) { <p class="le-error" role="alert">{{ error() }}</p> }
        <div class="le-units">
          @for (unit of draft(); track unit.key; let u = $index) {
            <section class="le-unit" [attr.aria-label]="unit.label">
              <div class="le-head">
                <h4>{{ unit.label }}</h4>
                <span>{{ cartonsOn(unit) | num }} {{ cartonsOn(unit) === 1 ? 'omdoos' : 'omdozen' }}</span>
                @if (!unit.items.length && draft().length > 1) {
                  <button class="le-icon le-icon--danger" type="button" (click)="removeUnit(u)" [attr.aria-label]="unit.label + ' verwijderen'" title="Verwijderen">
                    <app-icon name="trash" [size]="16" />
                  </button>
                }
              </div>
              <div class="le-group">
                @for (item of unit.items; track item.productId) {
                  <div class="le-item" [style.--le-colour]="colourOf(item.productId)">
                    <span class="le-what"><span class="le-name" [title]="nameOf(item.productId)">{{ nameOf(item.productId) }}</span>@if (skuOf(item.productId); as sku) {<small class="le-sku">{{ sku }}</small>}</span>
                    <app-pallet-stepper size="md" [value]="item.cartons" [max]="item.cartons + loose(item.productId)"
                                        [plusDisabled]="loose(item.productId) <= 0" [label]="'Omdozen ' + nameOf(item.productId) + ' op ' + unit.label"
                                        (changed)="setCartons(u, item.productId, $event)" />
                    <button class="le-icon" type="button" (click)="openMove(u, item.productId, item.cartons)" [attr.aria-expanded]="isMoving(u, item.productId)"
                            [attr.aria-label]="'Omdozen ' + nameOf(item.productId) + ' naar een andere ' + words().one" [title]="'Naar een andere ' + words().one">
                      <app-icon name="move" [size]="16" />
                    </button>
                  </div>
                  @if (isMoving(u, item.productId)) {
                    <div class="le-move">
                      <app-pallet-stepper size="md" [value]="moveCount()" [min]="1" [max]="item.cartons" label="Hoeveel omdozen"
                                          (changed)="moveCount.set($event ?? 1)" />
                      <span>naar</span>
                      <select class="le-select" [attr.aria-label]="'Naar welke ' + words().one" (change)="moveTo.set($any($event.target).value)">
                        @for (other of draft(); track other.key; let o = $index) {
                          @if (o !== u) { <option [value]="o" [selected]="moveTo() === '' + o">{{ other.label }}</option> }
                        }
                        <option value="new" [selected]="moveTo() === 'new'">Nieuwe {{ words().one }}</option>
                      </select>
                      <button class="btn btn--sm btn--primary" type="button" (click)="applyMove()">Verplaats</button>
                    </div>
                  }
                }
                @if (addable(unit).length) {
                  <label class="le-add">
                    <app-icon name="plus" [size]="16" />
                    <select [attr.aria-label]="'Product op ' + unit.label + ' zetten'" (change)="addProduct(u, $event)">
                      <option value="" selected>Product erbij</option>
                      @for (product of addable(unit); track product.productId) {
                        <option [value]="product.productId">{{ product.name }} · {{ loose(product.productId) | num }} los</option>
                      }
                    </select>
                  </label>
                } @else if (!unit.items.length) {
                  <p class="le-empty">Leeg</p>
                }
              </div>
            </section>
          }
        </div>
        <button class="le-addunit" type="button" (click)="addUnit()"><app-icon name="plus" [size]="16" />{{ words().label }} toevoegen</button>

        <section class="le-totals" aria-labelledby="le-totals">
          <div class="le-head"><h4 id="le-totals">Producten</h4><span>op {{ words().other }} · order</span></div>
          <div class="le-group">
            @for (row of totals(); track row.productId) {
              <div class="le-total" [style.--le-colour]="row.colour">
                <span class="le-what"><span class="le-name">{{ row.name }}</span>@if (skuOf(row.productId); as sku) {<small class="le-sku">{{ sku }}</small>}</span>
                <span class="le-count">{{ row.placed | num }} / {{ row.ordered | num }}</span>
                <span class="le-state" [class.le-state--warn]="row.state === 'loose'" [class.le-state--bad]="row.state === 'over'">{{ row.text }}</span>
              </div>
            }
          </div>
        </section>
      </div>
      <div foot style="display:contents">
        <button class="btn" type="button" [disabled]="saving()" (click)="cancel()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="saving() || !(dirty() || !base() || stale())" (click)="save()">{{ saving() ? 'Bewaren…' : 'Bewaren' }}</button>
      </div>
    </app-sheet>
  `,
  styles: [`
    .le{display:grid;gap:16px}
    .le-error{margin:0;padding:10px 12px;border:1px solid var(--danger);border-radius:12px;background:var(--danger-soft);color:var(--danger);font-size:13px}
    .le-units{display:grid;gap:14px}
    .le-unit,.le-totals{display:grid;gap:6px;min-width:0}
    .le-head{display:flex;align-items:center;gap:10px;min-height:28px;padding:0 16px;color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
    .le-head h4{margin:0;flex:1;min-width:0;overflow:hidden;color:var(--ink);font-size:15px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}
    .le-group{overflow:hidden;border-radius:var(--ios-radius,22px);background:var(--surface)}
    .le-group>*+*{border-top:.5px solid var(--ios-sep)}
    .le-item,.le-total{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;min-height:52px;padding:6px 10px 6px 16px;box-shadow:inset 4px 0 var(--le-colour,transparent)}
    .le-total{grid-template-columns:minmax(0,1fr) auto 64px;min-height:44px}
    .le-what{display:grid;min-width:0}.le-name{display:-webkit-box;min-width:0;overflow:hidden;font-size:14px;font-weight:600;line-height:1.25;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}.le-sku{overflow:hidden;color:var(--muted);font-size:12px;text-overflow:ellipsis;white-space:nowrap}
    .le-count{font-size:13.5px;font-variant-numeric:tabular-nums}
    .le-state{color:var(--muted);font-size:12.5px;text-align:right}
    .le-state--warn{color:var(--warn);font-weight:650}.le-state--bad{color:var(--danger);font-weight:650}
    .le-icon{display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:none;color:var(--rose);cursor:pointer}
    .le-icon:hover,.le-icon[aria-expanded=true]{background:var(--surface-2)}.le-icon--danger{color:var(--danger)}
    .le-move{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px 8px 16px;background:var(--surface-2);font-size:13px;color:var(--muted)}
    .le-select{min-width:0;max-width:150px;height:32px;padding:0 8px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit;font-size:13px}
    .le-add{position:relative;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;color:var(--rose);font-size:14px;font-weight:600}
    .le-add select{flex:1;min-width:0;height:44px;border:0;background:none;color:var(--rose);font:inherit;cursor:pointer;appearance:none;-webkit-appearance:none}
    .le-empty{margin:0;padding:12px 16px;color:var(--muted);font-size:13.5px}
    .le-addunit{display:flex;align-items:center;justify-content:center;gap:6px;min-height:46px;border:0;border-radius:var(--ios-radius,22px);background:var(--surface);color:var(--rose);font:inherit;font-size:15px;font-weight:600;cursor:pointer}
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px){.le{padding:0 var(--ios-inset,16px)}}
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover){
      .le-units{grid-template-columns:repeat(auto-fill,minmax(280px,1fr));align-items:start}
      .le-group,.le-addunit{border:1px solid var(--line);border-radius:12px}
      .le-head{padding-inline:4px}
      .le-addunit{justify-self:start;min-height:38px;padding:0 14px;font-size:13.5px}
      .le-totals .le-group{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}
      .le-totals .le-group>*+*{border-top:0}
      .le-totals .le-total{border-bottom:.5px solid var(--ios-sep)}
    }
  `],
})
export class LoadRecordEditor implements OnInit {
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);

  readonly view = input.required<SalesOrderView>();
  /** The kept laadindeling; null: none yet (the editor starts from what the pakbon would print). */
  readonly record = input<LoadRecordView | null>(null);
  /** The catalogue: names of products no longer on the order. */
  readonly products = input<readonly Product[]>([]);
  readonly saved = output<LoadRecordView | null>();
  /** The host takes a hand layout (the editor): on a concept Bewaren makes the pallets the order's own (Zelf indelen). */
  readonly handLayout = input(false);
  readonly layout = output<OrderPallet[]>();
  readonly makesLayout = computed(() => this.handLayout() && this.view().order.status === 'CONCEPT');
  readonly closed = output<void>();

  /** The laadindeling this draft started from (a 409 brings the newest). */
  readonly base = signal<LoadRecordView | null>(null);
  /** The kept laadindeling no longer fits the order: the draft starts from the order's pallets and may be kept as it is. */
  readonly stale = computed(() => { const base = this.base(); return !!base?.units.length && !recordFits(this.view(), base.units); });
  readonly draft = signal<DraftUnit[]>([]);
  private start = '';
  private nextKey = 1;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** The product whose "Naar…" row is open, on which pallet; how many and where to. */
  private readonly moving = signal<{ unit: number; productId: number } | null>(null);
  readonly moveCount = signal(1);
  readonly moveTo = signal('new');

  readonly words = computed(() => carrierWords(this.view().order.palletProfile));
  readonly ordered = computed(() => orderedProducts(this.view()));
  private readonly orderedMap = computed(() => new Map(this.ordered().map((product) => [product.productId, product])));
  private readonly catalogue = computed(() => new Map(this.products().flatMap((product) => (product.id == null ? [] : [[product.id, product] as const]))));
  private readonly placed = computed(() => placedCartons(this.draft()));
  readonly dirty = computed(() => this.signature(this.draft()) !== this.start);
  /** Every product of the order and on the pallets: how many stand on pallets against the order. */
  readonly totals = computed(() => {
    const placed = this.placed();
    const rows = this.ordered().map((product) => ({ productId: product.productId, name: product.name, colour: product.colour, ordered: product.cartons }));
    for (const productId of placed.keys()) {
      if (!this.orderedMap().has(productId)) rows.push({ productId, name: this.nameOf(productId), colour: 'transparent', ordered: 0 });
    }
    return rows.map((row) => {
      const on = placed.get(row.productId) ?? 0;
      const state = on < row.ordered ? 'loose' as const : on > row.ordered ? 'over' as const : 'ok' as const;
      const text = state === 'loose' ? `${(row.ordered - on).toLocaleString('nl-BE')} los` : state === 'over' ? `${(on - row.ordered).toLocaleString('nl-BE')} te veel` : 'alles';
      return { ...row, placed: on, state, text };
    });
  });

  ngOnInit(): void {
    this.restart(this.record());
  }

  /** The draft from a laadindeling, else from what the pakbon would print. */
  private restart(record: LoadRecordView | null): void {
    this.base.set(record);
    const units = packingUnits(this.view(), record).units;
    const draft = units.map((unit): DraftUnit => ({
      key: this.nextKey++, label: unit.label, type: unit.type, items: unit.items.map((item) => ({ ...item })), origin: unit,
    }));
    this.draft.set(draft.length ? draft : [this.blank([])]);
    this.start = this.signature(this.draft());
    this.moving.set(null);
  }

  private signature(units: readonly DraftUnit[]): string {
    return JSON.stringify(units.map((unit) => [unit.label, [...unit.items].sort((a, b) => a.productId - b.productId).map((item) => `${item.productId}:${item.cartons}`)]));
  }

  private blank(units: readonly { label: string }[]): DraftUnit {
    return { key: this.nextKey++, label: nextPalletLabel(units, this.words().label), type: palletTypeLabel(this.view().order.palletProfile), items: [], origin: null };
  }

  nameOf(productId: number): string {
    return this.orderedMap().get(productId)?.name ?? this.catalogue().get(productId)?.name ?? 'Product niet meer in de order';
  }

  /** The SKU tells the colours of one product apart where the name is cut short. */
  skuOf(productId: number): string {
    return this.orderedMap().get(productId)?.sku || this.catalogue().get(productId)?.sku?.trim() || '';
  }

  colourOf(productId: number): string {
    return this.orderedMap().get(productId)?.colour ?? 'transparent';
  }

  cartonsOn(unit: DraftUnit): number {
    return unit.items.reduce((sum, item) => sum + item.cartons, 0);
  }

  /** The order's omdozen of a product on no pallet yet. */
  loose(productId: number): number {
    return Math.max(0, (this.orderedMap().get(productId)?.cartons ?? 0) - (this.placed().get(productId) ?? 0));
  }

  /** Products with loose omdozen not on this pallet yet. */
  addable(unit: DraftUnit): { productId: number; name: string }[] {
    const here = new Set(unit.items.map((item) => item.productId));
    return this.ordered().filter((product) => !here.has(product.productId) && this.loose(product.productId) > 0);
  }

  private update(index: number, change: (unit: DraftUnit) => DraftUnit): void {
    this.draft.update((units) => units.map((unit, at) => (at === index ? change(unit) : unit)));
  }

  setCartons(index: number, productId: number, cartons: number | null): void {
    if (cartons === null) return;
    this.update(index, (unit) => ({
      ...unit, items: cartons > 0
        ? unit.items.map((item) => (item.productId === productId ? { ...item, cartons } : item))
        : unit.items.filter((item) => item.productId !== productId),
    }));
    this.error.set(null);
  }

  /** "Product erbij": all of its loose omdozen on this pallet (the stepper takes some off). */
  addProduct(index: number, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const productId = Number(select.value);
    select.value = '';
    const cartons = this.loose(productId);
    if (!(productId > 0) || cartons <= 0) return;
    this.update(index, (unit) => ({ ...unit, items: [...unit.items, { productId, cartons }] }));
  }

  isMoving(unit: number, productId: number): boolean {
    const moving = this.moving();
    return moving?.unit === unit && moving.productId === productId;
  }

  openMove(unit: number, productId: number, cartons: number): void {
    if (this.isMoving(unit, productId)) { this.moving.set(null); return; }
    this.moving.set({ unit, productId });
    this.moveCount.set(cartons);
    const other = this.draft().findIndex((_, index) => index !== unit);
    this.moveTo.set(other >= 0 ? String(other) : 'new');
  }

  applyMove(): void {
    const moving = this.moving();
    if (!moving) return;
    const units = [...this.draft()];
    const from = units[moving.unit];
    const item = from?.items.find((candidate) => candidate.productId === moving.productId);
    if (!from || !item) return;
    const count = Math.max(1, Math.min(item.cartons, this.moveCount()));
    let target = this.moveTo() === 'new' ? -1 : Number(this.moveTo());
    if (target < 0 || target === moving.unit || !units[target]) {
      units.push(this.blank(units));
      target = units.length - 1;
    }
    units[moving.unit] = {
      ...from, items: from.items.flatMap((entry) => (entry.productId !== moving.productId ? [entry]
        : entry.cartons - count > 0 ? [{ ...entry, cartons: entry.cartons - count }] : [])),
    };
    const onto = units[target];
    const known = onto.items.some((entry) => entry.productId === moving.productId);
    units[target] = {
      ...onto, items: known
        ? onto.items.map((entry) => (entry.productId === moving.productId ? { ...entry, cartons: entry.cartons + count } : entry))
        : [...onto.items, { productId: moving.productId, cartons: count }],
    };
    this.draft.set(units);
    this.moving.set(null);
  }

  addUnit(): void {
    this.draft.update((units) => [...units, this.blank(units)]);
  }

  removeUnit(index: number): void {
    this.moving.set(null);
    this.draft.update((units) => units.filter((unit, at) => at !== index || unit.items.length > 0));
  }

  /** Annuleren (×, Escape): the draft goes; with changes, after asking. */
  cancel(): void {
    if (this.saving()) return;
    if (!this.dirty()) { this.closed.emit(); return; }
    this.ui.confirm({ title: 'Wijzigingen weggooien?', message: 'Wat je aanduidde is nog niet bewaard.', confirmLabel: 'Weggooien', danger: true },
      () => this.closed.emit());
  }

  /** The units to keep: a pallet whose contents did not change keeps its 3D placement, a changed one is marked by list. */
  private units(): LoadUnit[] {
    const units = this.draft().flatMap((unit): LoadUnit[] => {
      const items = unit.items.filter((item) => item.cartons > 0).map(({ productId, cartons }) => ({ productId, cartons }));
      if (!items.length) return [];
      const same = !!unit.origin && sameItems(unit.origin.items, items);
      return [{
        label: unit.label, type: unit.type, items,
        heightCm: same ? unit.origin?.heightCm ?? null : null, boxes: same ? unit.origin?.boxes ?? null : null,
      }];
    });
    return relabelUnits(units, this.words().label);
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    const orderId = this.view().order.id;
    /* Kept only when it carries every omdoos of the order: the pakbon and the 3D use it only then (recordFits). */
    const units = this.units();
    if (units.length && !recordComplete(this.view(), units)) {
      this.error.set(`Zet eerst elke omdoos van de order op een ${this.words().one}: de pakbon gebruikt de laadindeling pas als ze klopt.`);
      return;
    }
    /* On a concept whose host takes it, the pallets become the order's own layout first: the count and the freight follow. */
    const asLayout = this.makesLayout() && units.length > 0;
    if (asLayout) {
      const layout = layoutFromUnits(this.view(), units);
      if ('error' in layout) { this.error.set(layout.error); return; }
      this.layout.emit(layout.pallets);
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const saved = await this.sales.saveLoadRecord(orderId, units, this.base()?.savedAt ?? null);
      this.saved.emit(saved);
      this.ui.toast(!saved ? 'Laadindeling gewist' : asLayout
        ? `Eigen indeling bewaard · ${units.length.toLocaleString('nl-BE')} ${units.length === 1 ? this.words().one : this.words().other}, vracht volgt`
        : 'Laadindeling bewaard · prijs en vracht blijven');
      this.closed.emit();
    } catch (failure: unknown) {
      if ((failure as { status?: number } | null)?.status === 409) {
        /* Changed elsewhere meanwhile (3D, another screen): the newest one is loaded here, to mark again. */
        this.error.set(`${messageOf(failure, 'De laadindeling is intussen gewijzigd.')} Hieronder staat de nieuwste.`);
        try {
          const fresh = await this.sales.loadRecord(orderId);
          this.restart(fresh);
          this.saved.emit(fresh);
        } catch { /* the draft stays; Bewaren answers again */ }
      } else {
        this.error.set(messageOf(failure, 'Bewaren lukte niet. Probeer opnieuw.'));
      }
    } finally {
      this.saving.set(false);
    }
  }
}
