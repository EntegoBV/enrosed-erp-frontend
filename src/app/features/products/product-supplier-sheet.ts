import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api/catalog-api';
import { messageOf } from '../../core/api/errors';
import type { Currency, Supplier } from '../../core/api/models';
import type { ProductSupplierChange, ProductSupplierRow } from '../../core/api/product-supplier-models';
import { DecimalInput } from '../../shared/decimal-input';
import { Sheet, Ui, escapeHtml } from '../../shared/ui';
import {
  blankRowForm, canDeactivate, canDeleteRow, canMakePreferred, rowFormError, rowFormOf, rowWrite, type SupplierRowForm,
} from './product-suppliers';

/** "600", "1.200" or "1 200" as a whole number; '' as null; anything else as NaN (refused before sending). */
function wholeNumber(text: string): number | null {
  const plain = text.trim().replace(/[\s.]/g, '');
  if (!plain) return null;
  return /^\d+$/.test(plain) ? Number(plain) : Number.NaN;
}

/** A stored count in its field. */
function countText(count: number | null): string {
  return count == null ? '' : String(count);
}

/**
 * One supplier of one product (several suppliers, 2026-10-25): add a supplier
 * or edit its row (Versie, their reference, EXW price, extra cost, MOQ, lead
 * time), and the row actions Voorkeur, inactief and delete. Every write answers
 * with the rows and the product's mirror; the host takes both.
 */
@Component({
  selector: 'app-product-supplier-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, FormsModule, DecimalInput],
  template: `
    <app-sheet [title]="title()" [variant]="variant()" (closed)="closed.emit()">
      <div body class="psh" [class.psh--ios]="variant() === 'ios'">
        @if (stored(); as current) {
          @if (current.purchaseLineCount > 0) {
            <p class="psh-line">Staat op {{ current.purchaseLineCount }} inkooporder{{ current.purchaseLineCount === 1 ? '' : 's' }} · verwijderen kan niet meer</p>
          }
        }
        <p class="psh-line">De EXW-prijs is de fabrieksprijs. Vracht en leveringsafspraken staan bij de inkooporder.</p>
        <div class="psh-fields">
          @if (adding()) {
            <label class="psh-field psh-field--wide">
              <span class="psh-field__label">Leverancier</span>
              <select class="select psh-field__control" id="psh-supplier" [ngModel]="form().supplierId" (ngModelChange)="pickSupplier($event)">
                <option [ngValue]="null" disabled>Kies een leverancier</option>
                @for (supplier of choices(); track supplier.id) {
                  <option [ngValue]="supplier.id">{{ supplier.name }}</option>
                }
              </select>
            </label>
          }
          <label class="psh-field">
            <span class="psh-field__label">Versie</span>
            <input class="input psh-field__control" id="psh-version" maxlength="60" autocomplete="off" placeholder="bv. B · dikker glas"
                   [ngModel]="form().versionLabel" (ngModelChange)="set({ versionLabel: $event })" />
          </label>
          <label class="psh-field">
            <span class="psh-field__label">Referentie leverancier</span>
            <input class="input psh-field__control" id="psh-reference" maxlength="120" autocomplete="off" placeholder="hun artikelcode"
                   [ngModel]="form().supplierReference" (ngModelChange)="set({ supplierReference: $event })" />
          </label>
          <label class="psh-field">
            <span class="psh-field__label req">EXW-prijs per {{ unitSingular() }}</span>
            <input class="input psh-field__control psh-num" id="psh-exw" appDecimal cents
                   [ngModel]="form().exwPrice" (ngModelChange)="set({ exwPrice: $event })" />
          </label>
          <label class="psh-field">
            <span class="psh-field__label">Munt</span>
            <select class="select psh-field__control" id="psh-currency" [ngModel]="form().exwCurrency" (ngModelChange)="set({ exwCurrency: $event })">
              @for (currency of currencies; track currency) { <option [ngValue]="currency">{{ currency }}</option> }
            </select>
          </label>
          <label class="psh-field">
            <span class="psh-field__label">Extra kost per {{ unitSingular() }}</span>
            <input class="input psh-field__control psh-num" id="psh-extra" appDecimal cents
                   [ngModel]="form().extraUnitCost" (ngModelChange)="set({ extraUnitCost: $event })" />
          </label>
          <label class="psh-field">
            <span class="psh-field__label">MOQ (stuks)</span>
            <input class="input psh-field__control psh-num" id="psh-moq" type="text" inputmode="numeric" autocomplete="off"
                   [value]="moqText()" (input)="moqText.set($any($event.target).value)" />
          </label>
          <label class="psh-field">
            <span class="psh-field__label">Levertijd (dagen)</span>
            <input class="input psh-field__control psh-num" id="psh-lead" type="text" inputmode="numeric" autocomplete="off"
                   [placeholder]="leadPlaceholder()" [value]="leadText()" (input)="leadText.set($any($event.target).value)" />
          </label>
        </div>
        @if (stored(); as current) {
          @if (canMakePreferred(current) || !current.preferred || canDeleteRow(current)) {
            <div class="psh-actions" role="group" aria-label="Leverancier">
              @if (canMakePreferred(current)) {
                <button class="btn btn--sm" type="button" [disabled]="busy() || formDirty()" [attr.title]="formDirty() ? 'Eerst opslaan' : null"
                        (click)="makePreferred(current)">Maak voorkeur</button>
              }
              @if (canDeactivate(current)) {
                <button class="btn btn--sm" type="button" [disabled]="busy() || formDirty()" [attr.title]="formDirty() ? 'Eerst opslaan' : null"
                        (click)="setActive(current, false)">Zet op inactief</button>
              } @else if (!current.active) {
                <button class="btn btn--sm" type="button" [disabled]="busy() || formDirty()" [attr.title]="formDirty() ? 'Eerst opslaan' : null"
                        (click)="setActive(current, true)">Weer actief</button>
              }
              @if (canDeleteRow(current)) {
                <button class="btn btn--sm btn--danger" type="button" [disabled]="busy()" (click)="confirmDelete(current)">Verwijderen</button>
              }
            </div>
          }
        }
      </div>
      <div foot style="display:contents">
        @if (variant() === 'ios') {
          <button class="ios-capsule ios-capsule--accent ios-capsule--block" type="button" [disabled]="busy()" (click)="submit()">
            {{ busy() ? 'Bezig…' : adding() ? 'Toevoegen' : 'Opslaan' }}
          </button>
        } @else {
          <span class="spacer"></span>
          <button class="btn" type="button" (click)="closed.emit()">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="busy()" (click)="submit()">{{ busy() ? 'Bezig…' : adding() ? 'Toevoegen' : 'Opslaan' }}</button>
        }
      </div>
    </app-sheet>
  `,
  styles: `
    .psh { display: grid; gap: 12px; min-width: 0; }
    .psh-line { margin: -2px 0 0; color: var(--muted); font-size: 12.5px; line-height: 1.4; }
    .psh-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
    .psh-field { display: grid; gap: 5px; min-width: 0; align-content: start; }
    .psh-field--wide { grid-column: 1 / -1; }
    .psh-field__label { color: var(--ink-2); font-size: 12.5px; font-weight: 650; }
    .psh-field__control { width: 100%; min-width: 0; }
    .psh-num { font-variant-numeric: tabular-nums; text-align: right; }
    .psh-actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 2px; }

    /* Phone: one field per row, inset like the iOS sheets (label left, control right). */
    .psh--ios { gap: 14px; padding: 0 16px; }
    .psh--ios .psh-line { text-align: center; }
    .psh--ios .psh-fields { grid-template-columns: minmax(0, 1fr); gap: 0; overflow: hidden; border-radius: 16px; background: var(--surface); }
    .psh--ios .psh-field { position: relative; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px 12px; min-height: 50px; padding: 4px 16px; }
    .psh--ios .psh-field + .psh-field::before { content: ''; position: absolute; top: 0; right: 0; left: 16px; height: .5px; background: var(--ios-sep, var(--line)); }
    .psh--ios .psh-field__label { font-size: 15px; font-weight: 500; color: var(--ink); white-space: nowrap; }
    .psh--ios .psh-field__control { min-height: 42px; border: 0; background-color: transparent; box-shadow: none; text-align: right; }
    .psh--ios select.psh-field__control { padding-right: 22px; background-position: right 0 center; text-align-last: right; }
    .psh--ios .psh-actions { justify-content: center; }
  `,
})
export class ProductSupplierSheet implements OnInit {
  private readonly catalog = inject(CatalogApi);
  private readonly ui = inject(Ui);

  readonly productId = input.required<number>();
  /** Null adds a supplier. */
  readonly row = input<ProductSupplierRow | null>(null);
  /** Every supplier; the add choice leaves out the ones already on the product. */
  readonly suppliers = input<Supplier[]>([]);
  /** Supplier ids already on the product (inactive rows included). */
  readonly taken = input<number[]>([]);
  readonly unitSingular = input('stuk');
  readonly variant = input<'default' | 'ios'>('default');
  readonly changed = output<ProductSupplierChange>();
  /** The server refused a write (409): the host reloads the rows; closed follows, unless changes to a row were typed. */
  readonly stale = output<void>();
  readonly closed = output<void>();

  readonly currencies: Currency[] = ['USD', 'CNY', 'EUR'];
  readonly canMakePreferred = canMakePreferred;
  readonly canDeactivate = canDeactivate;
  readonly canDeleteRow = canDeleteRow;

  readonly form = signal<SupplierRowForm>(blankRowForm(null));
  readonly moqText = signal('');
  readonly leadText = signal('');
  private readonly loaded = signal('');
  readonly busy = signal(false);
  /** The row the form was filled from: as opened, or the server's newer one after a refusal. */
  readonly stored = linkedSignal(() => this.row());

  readonly adding = computed(() => this.row() === null);
  readonly title = computed(() => this.row()?.supplierName ?? 'Leverancier toevoegen');
  readonly choices = computed(() => {
    const taken = new Set(this.taken());
    return this.suppliers().filter((supplier) => supplier.id !== null && !taken.has(supplier.id));
  });
  /** The supplier's own lead time as the hint; the row's figure only when it differs. */
  readonly leadPlaceholder = computed(() => {
    const row = this.row();
    const days = row ? row.supplierLeadTimeDays : this.suppliers().find((supplier) => supplier.id === this.form().supplierId)?.leadTimeDays;
    return days == null ? '' : String(days);
  });
  /** Unsaved edits: the row actions wait for Opslaan, so nothing typed is dropped by them. */
  readonly formDirty = computed(() => this.snapshot() !== this.loaded());

  ngOnInit(): void {
    this.fill(this.row());
  }

  private fill(row: ProductSupplierRow | null): void {
    this.form.set(row ? rowFormOf(row) : blankRowForm(null));
    this.moqText.set(countText(row?.moq ?? null));
    this.leadText.set(countText(row?.leadTimeDays ?? null));
    this.loaded.set(this.snapshot());
  }

  /** This supplier was saved elsewhere meanwhile: what was typed here stays, every other field takes the newer value. */
  private async takeNewerRow(): Promise<boolean> {
    const before = this.stored();
    if (!before) return false;
    const rows = await this.catalog.productSuppliers(this.productId()).catch(() => [] as ProductSupplierRow[]);
    const newer = rows.find((row) => row.id === before.id);
    if (!newer || newer.updatedAt === before.updatedAt) return false;
    const opened = rowFormOf(before);
    const typed = Object.entries(this.form()).filter(([field, value]) => value !== opened[field as keyof SupplierRowForm]);
    const moq = this.moqText();
    const lead = this.leadText();
    this.stored.set(newer);
    this.fill(newer);
    this.form.update((form) => Object.assign({ ...form }, Object.fromEntries(typed)));
    if (moq !== countText(before.moq)) this.moqText.set(moq);
    if (lead !== countText(before.leadTimeDays)) this.leadText.set(lead);
    return true;
  }

  set(changes: Partial<SupplierRowForm>): void {
    this.form.update((form) => ({ ...form, ...changes }));
  }

  /** A chosen supplier brings its currency. */
  pickSupplier(id: number | null): void {
    const supplier = this.suppliers().find((item) => item.id === id) ?? null;
    this.set({ supplierId: id, ...(supplier ? { exwCurrency: supplier.currency } : {}) });
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    const moq = wholeNumber(this.moqText());
    const lead = wholeNumber(this.leadText());
    if (Number.isNaN(moq) || Number.isNaN(lead)) {
      this.ui.toast('Vul een heel aantal in', 'err');
      return;
    }
    const form = { ...this.form(), moq, leadTimeDays: lead };
    const row = this.stored();
    const error = rowFormError(form, row === null);
    if (error) {
      this.ui.toast(error, 'err');
      const missing = row === null && form.supplierId == null ? 'psh-supplier' : form.exwPrice == null ? 'psh-exw' : null;
      if (missing) document.getElementById(missing)?.focus();
      return;
    }
    await this.write(
      () => row
        ? this.catalog.updateProductSupplier(this.productId(), row.id, rowWrite(form, row))
        : this.catalog.addProductSupplier(this.productId(), rowWrite(form, null)),
      row ? 'Leverancier bijgewerkt' : 'Leverancier toegevoegd',
      row !== null,
    );
  }

  makePreferred(row: ProductSupplierRow): void {
    void this.write(() => this.catalog.setPreferredProductSupplier(this.productId(), row.id), `${row.supplierName} is nu voorkeur`);
  }

  setActive(row: ProductSupplierRow, active: boolean): void {
    void this.write(() => this.catalog.setProductSupplierActive(this.productId(), row.id, active),
      active ? `${row.supplierName} weer actief` : `${row.supplierName} op inactief`);
  }

  confirmDelete(row: ProductSupplierRow): void {
    this.ui.confirm({
      title: 'Leverancier verwijderen?',
      message: `<b>${escapeHtml(row.supplierName)}</b> verdwijnt van dit product, met zijn afspraakfoto's.`,
      confirmLabel: 'Verwijderen',
      danger: true,
    }, () => void this.write(() => this.catalog.deleteProductSupplier(this.productId(), row.id), 'Leverancier verwijderd'));
  }

  private snapshot(): string {
    return JSON.stringify([this.form(), this.moqText().trim(), this.leadText().trim()]);
  }

  /** `keepOpen`: the call sends the changes typed to a row, and a refusal must not throw them away. */
  private async write(call: () => Promise<ProductSupplierChange>, done: string, keepOpen = false): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const change = await call();
      this.changed.emit(change);
      this.ui.toast(done);
      this.closed.emit();
    } catch (failure: unknown) {
      const refused = (failure as { status?: number } | null)?.status === 409;
      if (refused) this.stale.emit();
      const newer = refused && keepOpen && await this.takeNewerRow();
      this.ui.toast(newer ? 'Deze leverancier is intussen gewijzigd. Controleer en sla opnieuw op.' : messageOf(failure, 'Opslaan mislukt'), 'err');
      if (refused && !keepOpen) this.closed.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
