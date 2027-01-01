import { displayDay } from '../../shared/display-date';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { InvoiceLine, InvoiceReading } from '../../core/api/invoice-reading-api';
import { AI_READS } from '../../shared/ai-fill-note';
import { Icon } from '../../shared/icon';
import { centUp } from '../../shared/money';
import { Ui } from '../../shared/ui';

/*
 * "Gelezen": everything the reading holds, grouped (Leverancier, Factuur, Bedragen per tarief, Betaling, Regels), so he
 * sees that the whole invoice was read. Values in doubt are amber; IBAN, mededeling and number have a copy button.
 */

export interface Fact { key: string; label: string; value: string; copy?: boolean; doubt?: boolean }
export interface FactGroup { title: string; facts: Fact[] }

const KIND: Record<string, string> = { COST: 'Aankoopfactuur', CONTAINER: 'Containerfactuur', CREDIT_NOTE: 'Creditnota', RECEIPT: 'Kasticket', SALES: 'Verkoopfactuur', OTHER: 'Geen factuur' };
const PURPOSE: Record<string, string> = { COST: 'Kost', GOODS: 'Goederen', FREIGHT: 'Vracht & douane', INSPECTION: 'Keuring', INVESTMENT: 'Investering' };
const METHOD: Record<string, string> = { CARD: 'Kaart', TRANSFER: 'Overschrijving', DIRECT_DEBIT: 'Domiciliëring', ONLINE: 'Online', CASH: 'Contant' };
const REGIME: Record<string, string> = { BE: 'België', EU_GOODS: 'Verlegd · EU goederen', EU_SERVICES: 'Verlegd · EU dienst', NON_EU_SERVICES: 'Verlegd · buiten de EU',
  FOREIGN_VAT: 'Buitenlandse btw', EXEMPT: 'Vrijgesteld', OUT_OF_SCOPE: 'Niet in de aangifte', NO_INVOICE: 'Bonnetje zonder factuur', IMPORT_VAT_PAID: 'Invoer-btw' };
const CONFIDENCE: Record<string, string> = { HIGH: 'Goed leesbaar', MEDIUM: 'Redelijk leesbaar', LOW: 'Slecht leesbaar' };

const day = (iso: string | null | undefined): string => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? displayDay(iso.slice(0, 10)) : '');
/** Two decimals; a printed price per piece with more ('0,1490') is rounded up (owner rule 2026-12-17). */
export function moneyText(value: number | null | undefined, currency: string | null | undefined = 'EUR'): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const code = (currency || 'EUR').toUpperCase(), shown = centUp(value);
  try { return new Intl.NumberFormat('nl-BE', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(shown); }
  catch { return `${code} ${shown.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
}
const rate = (value: number | null | undefined): string => (typeof value === 'number' ? `${String(value).replace('.', ',')} %` : '');
const qty = (value: number | null | undefined): string => (typeof value === 'number' ? value.toLocaleString('nl-BE', { maximumFractionDigits: 3 }) : '');

/** Every printed value of the reading, grouped; empty groups are left out. */
export function factsOf(reading: InvoiceReading): FactGroup[] {
  const doubt = new Set((reading.doubtful ?? []).map((field) => field.toLowerCase()));
  const cur = reading.currency || 'EUR';
  const supplier = reading.supplier ?? { name: null, vatNumber: null, iban: null, country: null, email: null };
  const fact = (key: string, label: string, value: string | null | undefined, copy = false): Fact | null =>
    value && String(value).trim() ? { key, label, value: String(value).trim(), copy, doubt: doubt.has(key.toLowerCase()) || doubt.has(`supplier.${key}`.toLowerCase()) } : null;
  const groups: FactGroup[] = [
    { title: 'Leverancier', facts: [
      fact('name', 'Naam', supplier.name), fact('knownAs', 'In je lijst als', supplier.knownAs),
      fact('vatNumber', 'Btw-nummer', supplier.vatNumber, true), fact('companyNumber', 'Ondernemingsnr.', supplier.companyNumber),
      fact('street', 'Adres', [supplier.street, [supplier.postalCode, supplier.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')),
      fact('country', 'Land', supplier.country), fact('email', 'E-mail', supplier.email), fact('phone', 'Telefoon', supplier.phone), fact('website', 'Website', supplier.website),
    ].filter((row): row is Fact => !!row) },
    { title: 'Factuur', facts: [
      fact('kind', 'Soort', KIND[reading.kind ?? ''] ?? ''), fact('purpose', 'Waarvoor', PURPOSE[reading.purpose ?? ''] ?? ''),
      fact('invoiceNumber', 'Nummer', reading.invoiceNumber, true), fact('invoiceDate', 'Datum', day(reading.invoiceDate)),
      fact('deliveryDate', 'Levering', day(reading.deliveryDate)),
      fact('period', 'Periode', reading.periodFrom || reading.periodTo ? `${day(reading.periodFrom)} tot ${day(reading.periodTo)}` : ''),
      fact('customerNumber', 'Klantnummer', reading.customerNumber), fact('orderNumber', 'Bestelling', reading.orderNumber),
      fact('references', 'Referenties', (reading.references ?? []).join(', ')), fact('creditedInvoice', 'Crediteert', reading.creditedInvoice),
      fact('description', 'Omschrijving', reading.description), fact('vatRegime', 'Btw', REGIME[reading.vatRegime ?? ''] ?? ''),
      fact('vatRegimeReason', 'Waarom', reading.vatRegimeReason),
    ].filter((row): row is Fact => !!row) },
    { title: 'Bedragen', facts: [
      ...(reading.vatLines ?? []).map((line, index): Fact => ({ key: `vat${index}`, label: `Btw ${rate(line.rate)}`, value: `${moneyText(line.vat, cur)} over ${moneyText(line.base, cur)}` })),
      fact('totalExcl', 'Excl. btw', moneyText(reading.totalExcl, cur)), fact('vatAmount', 'Btw', moneyText(reading.vatAmount, cur)),
      fact('totalIncl', 'Totaal', moneyText(reading.totalIncl, cur)), fact('prepaid', 'Al betaald', moneyText(reading.prepaid, cur)),
      fact('amountDue', 'Te betalen', moneyText(reading.amountDue, cur)), fact('totalEur', 'In euro', moneyText(reading.totalEur, 'EUR')),
      fact('exchangeRate', 'Koers', reading.exchangeRate ? String(reading.exchangeRate).replace('.', ',') : ''),
    ].filter((row): row is Fact => !!row) },
    { title: 'Betaling', facts: [
      fact('iban', /^[A-Z]{2}\d{2}/.test(supplier.iban ?? '') ? 'IBAN' : 'Rekeningnr.', supplier.iban, true), fact('bic', 'BIC', supplier.bic),
      fact('paymentReference', 'Mededeling', reading.paymentReference, true), fact('dueDate', reading.dueDateComputed ? 'Vervalt (berekend)' : 'Vervalt', day(reading.dueDate)),
      fact('paymentTerm', 'Termijn', reading.paymentTerm), fact('paymentMethod', 'Betaalwijze', METHOD[reading.paymentMethod ?? ''] ?? ''),
      fact('paid', 'Betaald', reading.paid ? `ja${reading.paidOn ? ' op ' + day(reading.paidOn) : ''}` : ''),
    ].filter((row): row is Fact => !!row) },
  ];
  return groups.filter((group) => group.facts.length);
}

const DOUBT_NAMES: Record<string, string> = {
  currency: 'munt', totalincl: 'totaal', totalexcl: 'excl. btw', vatamount: 'btw', invoicedate: 'factuurdatum', duedate: 'vervaldag', invoicenumber: 'factuurnummer',
  iban: 'IBAN', 'supplier.iban': 'IBAN', paymentreference: 'mededeling', vatnumber: 'btw-nummer', 'supplier.vatnumber': 'btw-nummer', name: 'naam',
  'supplier.name': 'naam', vatregime: 'btw-regeling', description: 'omschrijving',
};

/** The field of the popup a doubtful one fills; the others (IBAN, btw-nummer) cannot be corrected there. */
const DOUBT_FIELD: Record<string, string> = {
  currency: 'amount', totalincl: 'amount', totalexcl: 'amount', vatamount: 'amount', invoicedate: 'date', duedate: 'dueDate', invoicenumber: 'reference', paymentreference: 'paymentReference',
  name: 'party', 'supplier.name': 'party', vatregime: 'vatRegime', description: 'description',
};

/** "Niet zeker gelezen: factuurdatum, IBAN"; null without doubt, without the fields a check names already or he edited himself. */
export function doubtLine(reading: InvoiceReading, edited: (field: string) => boolean = () => false): string | null {
  const said = (reading.checks ?? []).join(' ').toLowerCase();
  const doubts = [...new Set((reading.doubtful ?? []).filter((field) => !edited(DOUBT_FIELD[field.toLowerCase()] ?? '')).map((field) => DOUBT_NAMES[field.toLowerCase()]).filter(Boolean))]
    .filter((name) => !said.includes(name.toLowerCase()) && !(/btw$/.test(name) && /totaal|btw|bedrag/.test(said)));
  return doubts.length ? `Niet zeker gelezen: ${doubts.join(', ')}` : null;
}

/** How many values were read: the facts plus every line. */
export function factCount(reading: InvoiceReading): number {
  return factsOf(reading).reduce((sum, group) => sum + group.facts.length, 0) + (reading.lines?.length ?? 0);
}

@Component({
  selector: 'app-invoice-facts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (reading(); as r) {
      @if (r.confidence || r.notes) {
        <p class="if__note">{{ confidence() }}@if (r.notes) { · {{ r.notes }} }</p>
      }
      @for (group of groups(); track group.title) {
        <section class="if__group">
          <h4>{{ group.title }}</h4>
          <dl>
            @for (row of group.facts; track row.key) {
              <div class="if__row" [class.is-doubt]="row.doubt">
                <dt>{{ row.label }}</dt>
                <dd><span>{{ row.value }}</span>
                  @if (row.copy) { <button class="if__copy" type="button" [attr.aria-label]="row.label + ' kopiëren'" (click)="copy(row)"><app-icon [name]="copied() === row.key ? 'check' : 'copy'" [size]="13" /></button> }
                </dd>
              </div>
            }
          </dl>
        </section>
      }
      @if (lines().length) {
        <section class="if__group">
          <h4>Regels <small>{{ lines().length }}</small></h4>
          <table class="if__lines">
            <thead><tr><th>Omschrijving</th><th>Aantal</th><th>Prijs</th><th>Totaal</th></tr></thead>
            <tbody>
              @for (line of lines(); track $index) {
                <tr><td>{{ line.description }}@if (line.vatRate !== null) { <small>{{ rateText(line.vatRate) }}</small> }</td>
                  <td>{{ quantity(line) }}</td><td>{{ money(line.unitPrice) }}</td><td>{{ money(line.total) }}</td></tr>
              }
            </tbody>
          </table>
        </section>
      }
      <p class="if__sees">{{ sees }}</p>
    }
  `,
  styles: `
    :host { display: block; font-size: 12.5px; color: var(--ink-2); }
    .if__note { margin: 0 0 10px; color: var(--muted); }
    .if__sees { margin: 4px 0 0; padding-top: 8px; border-top: 1px solid var(--line); color: var(--muted); font-size: 11.5px; line-height: 1.45; }
    .if__group { margin: 0 0 12px; }
    h4 { margin: 0 0 4px; font-size: 11.5px; font-weight: 700; letter-spacing: .02em; text-transform: uppercase; color: var(--muted); }
    h4 small { font-weight: 600; }
    dl { margin: 0; display: grid; }
    .if__row { display: grid; grid-template-columns: 118px minmax(0, 1fr); gap: 8px; padding: 3px 6px; border-radius: 6px; }
    .if__row.is-doubt { background: var(--warn-soft); }
    .if__row.is-doubt dd { color: var(--warn); }
    dt { color: var(--muted); }
    dd { margin: 0; display: flex; align-items: flex-start; gap: 4px; min-width: 0; color: var(--ink); }
    dd span { min-width: 0; overflow-wrap: anywhere; }
    .if__copy { display: inline-grid; place-items: center; flex: none; width: 22px; height: 20px; margin: -1px 0; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
    @media (hover: hover) { .if__copy:hover { background: var(--surface-2); color: var(--ink); } }
    .if__lines { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .if__lines th { padding: 3px 4px; font-size: 11px; font-weight: 600; color: var(--muted); text-align: right; }
    .if__lines th:first-child, .if__lines td:first-child { text-align: left; width: 52%; }
    .if__lines td { padding: 4px; border-top: 1px solid var(--line); text-align: right; vertical-align: top; color: var(--ink); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
    .if__lines td small { display: block; color: var(--muted); font-size: 11px; }
  `,
})
export class InvoiceFacts {
  private readonly ui = inject(Ui);
  readonly sees = AI_READS;
  readonly reading = input<InvoiceReading | null>(null);
  readonly groups = computed(() => (this.reading() ? factsOf(this.reading()!) : []));
  readonly lines = computed<InvoiceLine[]>(() => this.reading()?.lines ?? []);
  readonly confidence = computed(() => CONFIDENCE[this.reading()?.confidence ?? ''] ?? '');
  readonly copied = signal<string | null>(null);

  money(value: number | null): string { return moneyText(value, this.reading()?.currency); }
  rateText(value: number): string { return rate(value); }
  quantity(line: InvoiceLine): string { return [qty(line.quantity), line.unit ?? ''].filter(Boolean).join(' '); }

  async copy(row: Fact): Promise<void> {
    try {
      await navigator.clipboard.writeText(row.key === 'iban' ? row.value.replace(/\s+/g, '') : row.value);
      this.copied.set(row.key);
      setTimeout(() => this.copied.set(null), 1400);
    } catch { this.ui.toast('Kopiëren lukte niet', 'err'); }
  }
}
