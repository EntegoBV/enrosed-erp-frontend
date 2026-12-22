import { displayDay } from '../../shared/display-date';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal, viewChildren } from '@angular/core';
import { CatalogApi } from '../../core/api/catalog-api';
import { messageOf } from '../../core/api/errors';
import type { ProductFamily, ProductFamilyMember, WebsiteStockNotice } from '../../core/api/models';
import { DateField } from '../../shared/date-field';
import { brusselsToday } from '../../shared/product-incoming';
import { Sheet, Ui } from '../../shared/ui';
import { WebsiteSyncStore } from '../settings/website-sync-store';
import { publicFamilyName } from '../website-builder/website-family-label';
import { WebsiteStore } from '../website-builder/website-store';
import { productVariantOptionLabel } from './product-variant-navigation';

function stockLabel(stock: WebsiteStockNotice | null | undefined): string {
  if (!stock) return 'Volgt de actuele voorraad';
  if (!stock.expectedFrom) return 'Tijdelijk uit voorraad';
  const date = (iso: string) => displayDay(iso);
  const from = date(stock.expectedFrom);
  const until = stock.expectedUntil && stock.expectedUntil !== stock.expectedFrom
    ? ' t/m ' + date(stock.expectedUntil) : '';
  return `Uit voorraad · terug verwacht ${from}${until}`;
}

function variantLabel(member: ProductFamilyMember): string {
  return [productVariantOptionLabel(member), member.sku].filter(Boolean).join(' · ');
}

/** Product editing opens on the current SKU. Website management opens on the whole series. */
@Component({
  selector: 'app-website-stock-action',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (family().id !== null && members().length && (productId() === null || current())) {
      <div class="stock-row" [class.marked]="marked().length > 0">
        <div>
          <b>Voorraad op de website</b>
          <small>{{ description() }}</small>
        </div>
        <button type="button" class="btn btn--sm" [disabled]="disabled()" aria-haspopup="dialog"
                (click)="open.emit()">{{ editing() ? 'Melding wijzigen' : 'Uit voorraad zetten' }}</button>
      </div>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .stock-row {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px;
      background: var(--surface); font-size: 13px;
    }
    .stock-row > div { flex: 1 1 195px; min-width: 0; overflow-wrap: anywhere; }
    .stock-row small { display: block; margin-top: 3px; color: var(--muted); font-size: 12px; line-height: 1.4; }
    .marked { background: var(--warn-soft); border-color: transparent; }
    .marked small { color: var(--ink-2); }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .stock-row { font-size: 15px; }
      .stock-row small { font-size: 14px; }
      .stock-row .btn { flex: 1 1 auto; min-height: 44px; font-size: 15px; }
    }
  `,
})
export class WebsiteStockAction {
  readonly family = input.required<ProductFamily>();
  readonly productId = input<number | null>(null);
  readonly disabled = input(false);
  readonly open = output<void>();
  readonly members = computed(() => this.family().members ?? []);
  readonly current = computed(() => this.members().find(member => member.productId === this.productId()));
  readonly marked = computed(() => this.members().filter(member => member.websiteStock));
  readonly editing = computed(() => this.current() ? !!this.current()?.websiteStock : this.marked().length > 0);
  readonly description = computed(() => {
    const current = this.current();
    const marked = this.marked();
    const count = `${marked.length} van ${this.members().length} varianten uit voorraad`;
    if (!current) {
      if (marked.length === 1) return `${variantLabel(marked[0])} · ${stockLabel(marked[0].websiteStock)}`;
      return marked.length ? count : stockLabel(null);
    }
    const others = marked.length > (current.websiteStock ? 1 : 0);
    return `${variantLabel(current)} · ${stockLabel(current.websiteStock)}` + (others ? ` · ${count}` : '');
  });
}

type StockMode = 'temporary' | 'dated' | 'remove';

/** Kept at page level, outside the editor's scroll containers and the website inspector. */
@Component({
  selector: 'app-website-stock-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DateField, Sheet],
  template: `
    <app-sheet title="Websitevoorraad" variant="ios" (closed)="close()">
      <fieldset body class="stock-body" [disabled]="saving()" [attr.aria-busy]="saving()">
        <div>
          <h3>{{ name() }}</h3>
          @if (family().members.length > 1) {
            <label for="stock-scope">Voor welke variant?</label>
            <select id="stock-scope" class="select" (change)="choose($any($event.target).value)">
              <option value="" [selected]="scope() === null">Hele reeks · alle kleuren en maten ({{ family().members.length }})</option>
              @for (member of family().members; track member.productId) {
                <option [value]="member.productId" [selected]="scope() === member.productId">{{ variant(member) }}{{ member.websiteStock ? ' · uit voorraad' : '' }}</option>
              }
            </select>
          } @else {
            <p>{{ variant(family().members[0]) }}</p>
          }
          @if (marked().length) {
            <details>
              <summary>Huidige meldingen ({{ marked().length }})</summary>
              @for (member of marked(); track member.productId) {
                <p><b>{{ variant(member) }}</b> · {{ label(member.websiteStock) }}</p>
              }
            </details>
          }
        </div>
        <fieldset class="choices" (change)="error.set(null)">
          <legend>Wat zien bezoekers?</legend>
          <label class="choice" [class.active]="mode() === 'temporary'">
            <input type="radio" name="website-stock" [checked]="mode() === 'temporary'" (change)="mode.set('temporary')" />
            <span><b>Tijdelijk uit voorraad</b><small>Zonder verwachte datum</small></span>
          </label>
          <div class="choice" [class.active]="mode() === 'dated'">
            <label>
              <input type="radio" name="website-stock" [checked]="mode() === 'dated'" (change)="mode.set('dated')" />
              <span><b>Uit voorraad met verwachte datum</b><small>Geef één datum of een periode op.</small></span>
            </label>
            @if (mode() === 'dated') {
              <div class="dates">
                <div>
                  <label for="stock-from">Terug verwacht op</label>
                  <app-date-field fieldId="stock-from" [(value)]="from" [min]="today" [keepInvalid]="true" />
                </div>
                <div>
                  <label for="stock-until">Tot en met (optioneel)</label>
                  <app-date-field fieldId="stock-until" [(value)]="until" [min]="from() || today" [keepInvalid]="true" />
                </div>
              </div>
            }
          </div>
          @if (canRemove()) {
            <label class="choice" [class.active]="mode() === 'remove'">
              <input type="radio" name="website-stock" [checked]="mode() === 'remove'" (change)="mode.set('remove')" />
              <span><b>Melding verwijderen</b><small>De website volgt weer de actuele voorraad.</small></span>
            </label>
          }
        </fieldset>
        <p>Je voorraad in het ERP blijft gelijk.
          @if (mode() !== 'remove') { Verwijder de melding zelf zodra er weer voorraad is. }
        </p>
      </fieldset>
      <div foot style="width: 100%">
        <div class="stock-foot">
          @if (error(); as message) { <p class="problem" role="alert">{{ message }}</p> }
          <button class="btn" type="button" [disabled]="saving()" (click)="close()">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="saving()" (click)="save()">
            {{ saving() ? 'Opslaan…' : mode() === 'remove' ? 'Verwijderen' : 'Opslaan' }}
          </button>
        </div>
      </div>
    </app-sheet>
  `,
  styles: `
    fieldset { display: grid; min-inline-size: 0; margin: 0; padding: 0; border: 0; gap: 8px; }
    .stock-body { gap: 16px; font-size: 14px; overflow-wrap: anywhere; }
    h3 { margin: 0 0 8px; font-size: 16px; }
    label, legend { display: block; padding: 0; font-weight: 650; }
    legend, label[for] { margin-bottom: 6px; }
    label[for] { font-size: 13px; }
    select { min-width: 0; width: 100%; text-overflow: ellipsis; }
    summary { margin-top: 10px; color: var(--rose-dark); font-weight: 600; cursor: pointer; }
    details p { margin-top: 6px; }
    .choice { border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
    .active { background: var(--rose-soft); border-color: var(--rose); }
    label.choice, .choice > label { display: flex; align-items: center; gap: 12px; padding: 12px; cursor: pointer; }
    .choice input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--rose); }
    small, p { display: block; color: var(--muted); font-size: 13px; line-height: 1.45; font-weight: 400; }
    small { margin-top: 2px; }
    .active small { color: var(--ink-2); }
    .dates { display: grid; gap: 10px; padding: 0 12px 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 164px), 1fr)); }
    .stock-foot { display: flex; gap: 8px; flex-wrap: wrap; width: 100%; justify-content: flex-end; }
    .problem { flex: 1 1 100%; color: var(--danger); font-weight: 600; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .stock-body { padding-inline: 16px; font-size: 15px; }
      .choice small, label[for], p { font-size: 14px; }
      select { font-size: 16px; }
    }
  `,
})
export class WebsiteStockSheet implements OnInit {
  readonly family = input.required<ProductFamily>();
  readonly productId = input<number | null>(null);
  readonly saved = output<ProductFamily>();
  readonly closed = output<void>();

  private readonly catalog = inject(CatalogApi);
  private readonly store = inject(WebsiteStore);
  private readonly sync = inject(WebsiteSyncStore);
  private readonly ui = inject(Ui);
  private readonly dates = viewChildren(DateField);

  readonly name = computed(() => publicFamilyName(this.family()));
  readonly today = brusselsToday();
  readonly variant = variantLabel;
  readonly label = stockLabel;
  readonly scope = signal<number | null>(null);
  readonly marked = computed(() => this.family().members.filter(member => member.websiteStock));
  readonly selected = computed(() => this.family().members.filter(member => this.scope() === null || member.productId === this.scope()));
  readonly canRemove = computed(() => this.selected().some(member => member.websiteStock));
  readonly mode = signal<StockMode | null>(null);
  readonly from = signal('');
  readonly until = signal('');
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.choose(String(this.productId() ?? ''));
  }

  choose(value: string): void {
    this.scope.set(value ? Number(value) : null);
    this.error.set(null);
    const stock = this.selected()[0]?.websiteStock;
    const mixed = this.selected().some(({ websiteStock: other }) =>
      !!other !== !!stock || other?.expectedFrom !== stock?.expectedFrom || other?.expectedUntil !== stock?.expectedUntil);
    // A series with different notices must never overwrite them with the first variant's dates by default.
    this.mode.set(mixed ? null : stock?.expectedFrom ? 'dated' : 'temporary');
    this.from.set(mixed ? '' : stock?.expectedFrom ?? '');
    this.until.set(mixed ? '' : stock?.expectedUntil ?? '');
  }

  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  async save(): Promise<void> {
    const id = this.family().id;
    const mode = this.mode();
    if (this.saving() || id === null) return;
    if (!this.selected().length) return this.error.set('Deze variant hoort niet meer bij de reeks. Herlaad de pagina.');
    if (!mode) return this.error.set('Kies een melding voor de hele reeks of selecteer één variant.');
    if (mode === 'dated') {
      // Commit on tap too, including touch browsers that leave the input focused.
      if (this.dates().some(field => !field.onCommit())) return this.error.set('Vul een geldige datum in als dd/mm/jjjj.');
      if (!this.from() || this.from() < brusselsToday()) {
        document.getElementById('stock-from')?.focus();
        return this.error.set('Kies vandaag of een latere datum.');
      }
      if (this.until() && this.until() < this.from()) return this.error.set('De einddatum ligt voor de begindatum.');
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const result = await this.catalog.setProductFamilyWebsiteStock(id, {
        productIds: this.selected().map(member => member.productId),
        outOfStock: mode !== 'remove',
        expectedFrom: mode === 'dated' ? this.from() : null,
        expectedUntil: mode === 'dated' && this.until() ? this.until() : null,
      });
      this.store.patchFamily(result.family);
      this.sync.refresh();
      this.saved.emit(result.family);
      const confirmation = mode === 'remove' ? 'Voorraadmelding verwijderd' : 'Voorraadmelding opgeslagen';
      const hidden = !result.family.active || result.family.websiteStatus !== 'PUBLISHED';
      const notice = hidden && mode === 'remove' ? null : result.notice;
      this.ui.toast(result.rebuildQueued ? `${confirmation} · De website wordt bijgewerkt.` : notice || confirmation);
      this.closed.emit();
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'Opslaan mislukt. Probeer het opnieuw.'));
    } finally {
      this.saving.set(false);
    }
  }
}
