import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, signal } from '@angular/core';
import type { salesStockGuide, StockSnapshot } from '../../core/api/sales-stock-guide';
import type { Category, Product, ProductFamily } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { Sheet, Ui } from '../../shared/ui';
import { matchesWords } from '../../shared/search-words';
import { AuthImage } from '../../core/api/auth-image';
import { Segmented } from '../../shared/segmented';
import { productPickerFamilySections, productPickerVariantLabel } from '../../shared/product-picker-family-groups';
import { QUANTITY_UNITS, SalesQuantityEntry, cartonUnits, inCartons } from '../../shared/sales-quantity-entry';
import { salesPhotoUrl } from '../../shared/sales-photo';
import { productSalesUnit, unitCount } from './product-sales-unit';

/** The counts as the fields hold them. */
const texts = (saved: StockSnapshot): Record<string, string> =>
  Object.fromEntries(Object.entries(saved.quantities).map(([id, n]) => [id, String(n)]));

@Component({
  selector: 'app-sales-stock-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, Segmented, Sheet],
  template: `
    @if (base(); as saved) {
      <app-sheet title="Tijdelijke voorraad" variant="ios" (closed)="close()">
        <div body class="settings" [attr.inert]="saving() ? '' : null">
          <p><b>0</b> betekent uitverkocht. Laat leeg voor de gewone voorraad. De aantallen blijven vast, ook na een verkoop.</p>
          <div class="bulk">
            <button type="button" class="btn btn--sm" (click)="replace(true)">Alles op 0</button>
            <button type="button" class="btn btn--sm" [disabled]="!count()" (click)="replace(false)">Alles leegmaken</button>
          </div>
          <div class="tools">
            <input class="input" type="search" placeholder="Naam, SKU of kleur" aria-label="Artikel zoeken" [value]="query()" (input)="query.set($any($event.target).value)" />
            <button type="button" class="btn btn--sm" [attr.aria-pressed]="filled()" (click)="toggleFilter()">{{ filled() ? 'Alle tonen' : 'Ingevuld' }} ({{ count() }})</button>
          </div>
          <app-segmented variant="ios" label="Aantal invoeren in" [options]="units" [value]="entry.unit()" (changed)="entry.set($event)" />
          <!-- Per series as in the product picker: a colour is found by its photo and dot, not by reading names. -->
          @for (group of groups(); track group.key) {
            <section class="group" [attr.aria-label]="group.name">
              <h4>{{ group.name }}</h4>
              @for (p of group.products; track p.id) {
                <label class="row">
                  @if (photo(p); as url) { <img class="photo" [appAuthSrc]="url" alt="" /> } @else { <span class="photo photo--empty" aria-hidden="true">◈</span> }
                  <span class="copy"><b>@if (p.colourHex) { <i class="dot" [style.background]="p.colourHex" aria-hidden="true"></i> }{{ variant(p) }}</b>
                    <small>{{ p.sku }} · gewoon {{ p.inventoryKnown ? p.stockQuantity.toLocaleString('nl-BE') : 'onbekend' }}</small>
                    @if (other(p); as text) { <small class="other">{{ text }}</small> }
                    @if (meanwhile(p); as text) { <small><span class="warn-text">{{ text }}</span></small> }
                  </span>
                  <input class="input" inputmode="numeric" placeholder="Gewoon" [attr.aria-label]="(entry.byCarton() ? 'Tijdelijke omdozen ' : 'Tijdelijk aantal ') + p.name + ' ' + p.sku"
                    [value]="shown(p)" [attr.aria-invalid]="invalid(draft()[p.id!])" (input)="type(p, $any($event.target).value)" />
                </label>
              }
            </section>
          } @empty { <p>Geen artikelen gevonden.</p> }
        </div>
        <div foot class="actions">
          @if (error() || bad()) { <small role="alert">{{ bad() ? 'Vul hele aantallen in vanaf nul.' : error() }}</small> }
          <button type="button" class="btn btn--primary" [disabled]="saving() || bad()" (click)="save(saved)">{{ saving() ? 'Opslaan…' : 'Opslaan' }}</button>
        </div>
      </app-sheet>
    }
  `,
  styles: `
    .row,.tools { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    p,small { color:var(--muted); line-height:1.45; font-size:13px; margin:4px 0 12px; }
    .bulk { display:flex; gap:6px; flex-wrap:wrap; }
    .tools { position:sticky; top:0; background:var(--surface); padding:8px 0; z-index:1; }
    .tools input { min-width:0; flex:1; }
    .group { margin-top:14px; } .group h4 { margin:0 0 2px; font-size:13px; font-weight:700; }
    .row { padding:8px 0; border-top:1px solid var(--line); font-size:14px; overflow-wrap:anywhere; }
    .copy { flex:1; min-width:0; } .dot { display:inline-block; width:10px; height:10px; margin-right:6px; border:1px solid rgb(0 0 0 / 16%); border-radius:50%; }
    .photo { width:40px; height:40px; flex:none; border-radius:10px; object-fit:cover; background:#fff; } .photo--empty { display:grid; place-items:center; background:var(--surface-2); color:var(--muted); }
    small { display:block; margin:1px 0; font-size:12px; } .other { color:var(--ink-2); font-variant-numeric:tabular-nums; }
    .row input { flex:0 0 96px; min-width:0; text-align:right; font-size:16px; }
    [aria-invalid=true] { border-color:var(--danger); }
    .actions { display:grid; gap:6px; width:100%; } .actions small { color:var(--danger); }
    @media (max-width:679.98px), (hover:none) and (max-width:1023.98px) { .settings { padding:0 16px; } }
  `,
})
/** The list of temporary counts to type in. Opened by its host; whether the list is used is set in Instellingen. */
export class SalesStockSheet {
  readonly products = input.required<Product[]>();
  readonly families = input<readonly ProductFamily[]>([]);
  readonly categories = input<readonly Category[]>([]);
  readonly guide = input.required<ReturnType<typeof salesStockGuide>>();
  readonly entry = inject(SalesQuantityEntry);
  readonly units = QUANTITY_UNITS;
  readonly photo = salesPhotoUrl;
  readonly variant = productPickerVariantLabel;
  readonly base = signal<StockSnapshot | null>(null);
  readonly draft = signal<Record<string, string>>({});
  readonly query = signal('');
  /** Counts he typed that somebody else saved differently since he opened the list. */
  private readonly clashes = signal<ReadonlySet<string>>(new Set());
  private readonly selectedIds = signal<Set<string> | null>(null);
  readonly filled = computed(() => this.selectedIds() !== null);
  // Clearing an input while retyping a count must not hide that row.
  toggleFilter() { this.selectedIds.set(this.filled() ? null : new Set(Object.keys(this.draft()))); }
  readonly error = signal('');
  readonly saving = signal(false);
  readonly count = computed(() => Object.keys(this.draft()).length);
  readonly bad = computed(() => Object.values(this.draft()).some(this.invalid));
  private readonly ui = inject(Ui);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly filtered = computed(() => {
    const q = this.query().toLowerCase();
    return this.products().filter(p => p.id != null && (!this.filled() || this.selectedIds()?.has(String(p.id)))
      && matchesWords([p.name, p.sku, p.colour, p.variantSize].join(' ').toLowerCase(), q));
  });

  readonly groups = computed(() => productPickerFamilySections(this.filtered(), this.families(), this.categories(),
    { query: '', category: null, limit: Number.MAX_SAFE_INTEGER }).flatMap((section) => section.groups));

  /** The list keeps sales units; per omdoos only what is typed and shown changes, and what is no number stays as typed. */
  shown(product: Product): string {
    const value = this.draft()[product.id!] ?? '';
    return value && this.entry.byCarton() && !this.invalid(value)
      ? inCartons(Number(value), cartonUnits(product)).toLocaleString('nl-BE', { useGrouping: false }) : value;
  }

  type(product: Product, value: string) {
    this.edit(product.id!, this.entry.byCarton() && /^\d+$/.test(value) ? String(Number(value) * cartonUnits(product)) : value);
  }

  /** The typed number in the other unit: "= 400 stuks", "= 10 omdozen". */
  other(product: Product): string | null {
    const value = this.draft()[product.id!], per = cartonUnits(product);
    if (!value || this.invalid(value) || value === '0' || per === 1) return null;
    if (this.entry.byCarton()) return `= ${Number(value).toLocaleString('nl-BE')} ${productSalesUnit(product).plural}`;
    const cartons = inCartons(Number(value), per);
    return `= ${cartons.toLocaleString('nl-BE')} ${cartons === 1 ? 'omdoos' : 'omdozen'}`;
  }

  /** What the list says by now, beside his own count in the field. */
  meanwhile(product: Product): string | null {
    const id = String(product.id), now = this.base()?.quantities[id];
    if (!this.clashes().has(id) || this.draft()[id] === (now === undefined ? undefined : String(now))) return null;
    return now === undefined ? 'Intussen leeggemaakt' : `Intussen gewijzigd naar ${unitCount(productSalesUnit(product), now)}`;
  }

  async open() {
    await this.guide().refresh();
    const saved = this.guide().snapshot();
    if (!saved) { this.ui.toast('Tijdelijke voorraad niet geladen. Probeer opnieuw.'); return; }
    this.base.set(saved);
    this.draft.set(texts(saved));
    this.clashes.set(new Set());
    this.selectedIds.set(null);
    this.query.set('');
    this.error.set('');
  }

  close() {
    if (this.saving()) return;
    const saved = this.base();
    if (!saved) return;
    const dirty = this.count() !== Object.keys(saved.quantities).length
      || Object.entries(this.draft()).some(([id, value]) => value !== String(saved.quantities[id]));
    if (!dirty) { this.base.set(null); return; }
    this.ui.confirm({ title: 'Wijzigingen verwerpen?', message: 'Je hebt de tijdelijke aantallen nog niet opgeslagen.',
      confirmLabel: 'Verwerpen', danger: true }, () => this.base.set(null));
  }

  replace(zero: boolean) {
    this.ui.confirm({
      title: zero ? 'Alles op 0 zetten?' : 'Alle tijdelijke aantallen wissen?',
      message: 'Dit geldt ook voor artikelen buiten je zoekresultaten. De wijziging gaat pas in na opslaan.',
      confirmLabel: zero ? 'Alles op 0' : 'Leegmaken', danger: true,
    }, () => {
      this.draft.set(zero ? Object.fromEntries(this.products().filter(p => p.id != null).map(p => [p.id, '0'])) : {});
      this.query.set('');
      this.selectedIds.set(null);
    });
  }

  invalid(value?: string) { return !!value && (!/^\d+$/.test(value) || Number(value) > 2147483647); }

  edit(id: number, value: string) {
    const next = { ...this.draft() };
    if (value) next[id] = value;
    else delete next[id];
    this.draft.set(next);
  }

  async save(saved: StockSnapshot) {
    if (this.saving() || this.bad()) return;
    this.saving.set(true);
    try {
      const quantities = Object.fromEntries(Object.entries(this.draft()).map(([id, n]) => [id, Number(n)]));
      await this.guide().save({ revision: saved.revision, enabled: saved.enabled, quantities });
      this.base.set(null);
      this.ui.toast('Tijdelijke aantallen opgeslagen');
    } catch (failure) {
      const changed = (failure as { status?: number } | null)?.status === 409 ? await this.takeOver(saved) : null;
      this.error.set(changed ?? messageOf(failure, 'Opslaan mislukt. Probeer opnieuw.'));
    } finally { this.saving.set(false); }
  }

  /**
   * Somebody else saved since he opened the list: the list of now with what he typed on top, for him to check and save.
   * Returns what to tell him; null when the list did not change and the refusal has another reason.
   */
  private async takeOver(opened: StockSnapshot): Promise<string | null> {
    await this.guide().refresh();
    const now = this.guide().snapshot();
    if (!now) return 'Opslaan mislukt. Probeer opnieuw.';
    if (now.revision === opened.revision) return null;
    const before = texts(opened), mine = this.draft(), next = texts(now), clashes = new Set(this.clashes());
    for (const id of new Set([...Object.keys(before), ...Object.keys(mine)])) {
      if (mine[id] === before[id]) continue;
      if (next[id] !== before[id]) clashes.add(id);
      if (mine[id]) next[id] = mine[id];
      else delete next[id];
    }
    this.base.set(now);
    this.draft.set(next);
    this.clashes.set(clashes);
    this.query.set('');
    this.selectedIds.set(null);
    /* A count both changed can lie anywhere in the list: the first one comes into view. */
    setTimeout(() => this.host.nativeElement.querySelector('.warn-text')?.scrollIntoView({ block: 'center' }), 60);
    return 'De lijst is intussen gewijzigd. Controleer de aantallen en sla opnieuw op.';
  }
}
