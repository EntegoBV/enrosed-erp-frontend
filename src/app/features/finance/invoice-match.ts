import type { BankStatementLine } from '../../core/api/banking-api';
import type { InvoicePurpose, InvoiceReading } from '../../core/api/invoice-reading-api';
import type { CompanyCost, CostParty, Payee, PurchaseOrderView, Supplier, VatRegime } from '../../core/api/models';
import { partyMatches, partyWords } from './bank-match';
import { isCutName } from './bank-text';
import { exclFromIncl } from './cost-amount';
import { commonNumber, sameInvoiceNumber } from './cost-suggestions';
import type { ContainerPayable } from './payables';

/*
 * What a read invoice belongs to (2026-12-10). Claude only reads the document
 * (core/api/invoice-reading-api.ts); everything that ties it to Enrosed data
 * happens here, over what Kosten & bank already holds: the "Aan wie" (VAT
 * number, IBAN, then the name), a container and its open payees, a free bank
 * transaction, a cost that already carries this invoice. The result is a
 * proposal: the popup to open and what to put in it. Nothing is linked or
 * saved here. Pure: type imports and pure helpers only.
 */

export type ProposalTarget = 'cost' | 'cost-existing' | 'container' | 'sales' | 'other';

/** What a cost to a name takes over (FinanceState.partyDefaultsFor). */
export interface PartyDefaults { name: string; category: string | null; vatPct: number | null; salesChannel: string | null; stored: boolean }
/** What a name says about the regime (cost-regime-fields partyRegimeOf). */
export interface PartyRegimeHint { country: string | null; vatRegime: VatRegime | null; regimeConfirmed: boolean }

export interface InvoiceMatchInput {
  today: string;
  parties: readonly CostParty[];
  costs: readonly CompanyCost[];
  /** The official lines of the active accounts; only free ones are considered. */
  lines: readonly BankStatementLine[];
  lineDay: (line: BankStatementLine) => string;
  views: readonly PurchaseOrderView[];
  suppliers: readonly Supplier[];
  /** The open container payees and terms (payables.ts). */
  payables: readonly ContainerPayable[];
  partyDefaults: (name: string) => PartyDefaults | null;
  partyRegime: (name: string, party: CostParty | null) => PartyRegimeHint | null;
  /** His own category codes in use (beyond the fixed ones). */
  categories?: readonly string[];
  /** The cost's cash total incl. btw (finance-metrics cashTotalOf). */
  cashTotal: (cost: CompanyCost) => number;
}

export interface BankChoice { line: BankStatementLine; score: number; day: string; amountExact: boolean }

export interface ContainerMatch {
  orderId: number; orderNumber: string; title: string;
  /** The goods supplier of the order. */
  supplier: string | null;
  /** The payee this invoice most likely is. */
  payee: Payee;
  /** Its open payees and terms, the likely payee first. */
  parts: ContainerPayable[];
  /** The order's number, alias or container number is printed on the invoice. */
  byReference: boolean;
}

export interface InvoiceProposal {
  reading: InvoiceReading;
  /** The stored "Aan wie" found, if any. */
  party: CostParty | null;
  /** The name the cost takes: the stored or booked name found, else the printed one. */
  partyName: string | null;
  /** The printed name is nowhere in the books yet. */
  partyNew: boolean;
  supplier: Supplier | null;
  container: ContainerMatch | null;
  bankLine: BankStatementLine | null;
  /** The picked line's day. */
  bankDay: string | null;
  bankChoices: BankChoice[];
  duplicate: CompanyCost | null;
  /** A container invoice with this number is on an order already. */
  bookedOnContainer: { orderId: number; title: string; number: string } | null;
  /** What the invoice is for: the reading's word, else what its kind and the container say. */
  purpose: InvoicePurpose;
  costDraft: Partial<CompanyCost>;
  target: ProposalTarget;
  /** At most four short Dutch reasons. */
  reasons: string[];
  /** Cost fields that came from the reading (or from the party it found). */
  filled: ReadonlySet<string>;
  warnings: string[];
  /** The total incl. btw in euro; null for another currency or when it was not read. */
  totalEur: number | null;
}

const REVERSE: ReadonlySet<string> = new Set(['EU_GOODS', 'EU_SERVICES', 'NON_EU_SERVICES']);
const NO_VAT: ReadonlySet<string> = new Set(['EXEMPT', 'OUT_OF_SCOPE', 'NO_INVOICE']);
const CATEGORIES: ReadonlySet<string> = new Set(['BEURS', 'HUUR', 'BOEKHOUDER', 'TRANSPORT', 'MARKETING', 'SOFTWARE', 'VERZEKERING', 'REIS', 'MATERIAAL', 'GOEDEREN', 'LOON', 'ANDERE']);
/** Asian goods countries: an unnamed supplier there that prints the PO is the goods supplier. */
const GOODS_COUNTRIES: ReadonlySet<string> = new Set(['CN', 'HK', 'TW', 'VN', 'TH', 'IN', 'ID', 'MY', 'KR', 'JP', 'CO', 'EC', 'KE']);
const INSPECTION = /\b(inspect\w*|keuring|qc|quality control|kwaliteitscontrole)\b/i;
const LOGISTICS = /\b(freight|vracht|zeevracht|customs|douane|forward\w*|expedit\w*|shipping|logisti\w*|clearance|inklaring|thc|b\/l|bill of lading|haulage|trucking|transport)\b/i;

const round2 = (value: number): number => Math.round(value * 100) / 100;
const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value) ? value as number : 0) * 100);
const positive = (value: number | null | undefined): value is number => Number.isFinite(value) && (value as number) > 0;
/** Letters and digits only, lower case: 'PO-2026-005' and 'po 2026/005' are one. */
const compact = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ibanOf = (text: string | null | undefined): string => (text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** A VAT number without spaces, dots and its country prefix ('BE 0123.456.789' → '0123456789'). */
const vatOf = (text: string | null | undefined): string => (text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[A-Z]{2}(?=[0-9A-Z]{5})/, '');
const REGIME_WORDS: Partial<Record<VatRegime, string>> = {
  BE: 'België', EU_GOODS: 'EU · goederen', EU_SERVICES: 'EU · dienst', NON_EU_SERVICES: 'buiten de EU · dienst', FOREIGN_VAT: 'buitenlandse btw',
  EXEMPT: 'vrijgesteld', OUT_OF_SCOPE: 'niet in de aangifte', NO_INVOICE: 'bonnetje zonder factuur', IMPORT_VAT_PAID: 'invoer-btw',
};
const nameKey = (text: string | null | undefined): string => partyWords(text).join(' ');
const glued = (text: string | null | undefined): string => partyWords(text).join('').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
const dayNumber = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000;
const isDay = (day: string | null | undefined): day is string => !!day && /^\d{4}-\d{2}-\d{2}$/.test(day);
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const money = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const euro = (value: number): string => money.format(value);
const free = (line: BankStatementLine): boolean => line.allocated !== true && line.salesPaymentId == null && !line.classification && !line.ticaSettlementId;

/** Two names are one party: the words of one stand whole in the other (legal forms left out), as bank matching reads them. */
export function sameParty(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left?.trim() || !right?.trim()) return false;
  if (nameKey(left) && nameKey(left) === nameKey(right)) return true;
  /* "Royal FloraHolland" is "Royal Flora Holland": the words glued together, one standing whole in the other. */
  const a = glued(left), b = glued(right);
  if (a.length >= 8 && b.length >= 8 && (a === b || a.includes(b) || b.includes(a))) return true;
  return partyMatches(left, { counterparty: right, reference: '' })
    || partyMatches(right, { counterparty: left, reference: '' });
}

/**
 * The amounts of a cost from the invoice's totals, by regime: reverse charge and the regimes without VAT carry the
 * figure excl. (reverse charge keeps a rate to self-assess), import VAT is one paid figure, every other regime the
 * total incl. with its rate (an effective rate when the invoice mixes rates). Null when there is no figure.
 */
export function invoiceAmounts(regime: VatRegime | null | undefined, totals: { incl: number | null; excl: number | null; vat: number | null; pct: number | null },
  fallbackPct: number | null): Pick<CompanyCost, 'amountExclEur' | 'amountInclEur' | 'vatPct'> | null {
  const incl = positive(totals.incl) ? round2(totals.incl) : null, excl = positive(totals.excl) ? round2(totals.excl) : null;
  if (regime === 'IMPORT_VAT_PAID') {
    const paid = positive(totals.vat) ? round2(totals.vat) : incl;
    return paid ? { amountExclEur: 0, amountInclEur: paid, vatPct: null } : null;
  }
  if (regime && REVERSE.has(regime)) {
    const figure = excl ?? incl;
    return figure ? { amountExclEur: figure, amountInclEur: null, vatPct: positive(fallbackPct) ? fallbackPct : 21 } : null;
  }
  if (regime && NO_VAT.has(regime)) {
    const figure = incl ?? excl;
    return figure ? { amountExclEur: figure, amountInclEur: null, vatPct: null } : null;
  }
  let pct: number | null = Number.isFinite(totals.pct) && (totals.pct as number) >= 0 ? totals.pct : null;
  if (pct === null && excl && Number.isFinite(totals.vat)) pct = round2((totals.vat as number) / excl * 100);
  if (pct === null && excl && incl) pct = round2((incl - excl) / excl * 100);
  if (pct === null) pct = fallbackPct;
  if (incl) return { amountInclEur: incl, vatPct: pct, amountExclEur: excl ?? exclFromIncl(incl, pct) };
  return excl ? { amountExclEur: excl, amountInclEur: null, vatPct: pct } : null;
}

/** The stored party behind the reading: its VAT number, else its IBAN, else its name (aliases too). */
function findParty(reading: InvoiceReading, parties: readonly CostParty[]): { party: CostParty; by: 'vat' | 'iban' | 'name' } | null {
  const knownAs = (reading.supplier?.knownAs ?? '').trim().toLowerCase();
  if (knownAs) { const party = parties.find((row) => [row.name, ...(row.aliases ?? [])].some((alias) => alias.trim().toLowerCase() === knownAs)); if (party) return { party, by: 'name' }; }
  const vat = vatOf(reading.supplier?.vatNumber), iban = ibanOf(reading.supplier?.iban), name = reading.supplier?.name ?? '';
  if (vat.length >= 6) { const party = parties.find((row) => vatOf(row.vatNumber) === vat); if (party) return { party, by: 'vat' }; }
  if (iban.length >= 12) { const party = parties.find((row) => ibanOf(row.iban) === iban); if (party) return { party, by: 'iban' }; }
  if (!name.trim()) return null;
  const named = parties.filter((row) => [row.name, ...(row.aliases ?? [])].some((alias) => sameParty(alias, name)));
  const exact = named.find((row) => nameKey(row.name) === nameKey(name)) ?? named.find((row) => glued(row.name) === glued(name));
  const party = exact ?? named.sort((left, right) => nameKey(right.name).length - nameKey(left.name).length)[0];
  return party ? { party, by: 'name' } : null;
}

/** An order whose number, alias or container number stands on the invoice. */
function orderByReference(reading: InvoiceReading, views: readonly PurchaseOrderView[]): PurchaseOrderView | null {
  const printed = [...(reading.references ?? []), reading.invoiceNumber, reading.paymentReference, reading.description].map(compact).filter((text) => text.length >= 4);
  if (!printed.length) return null;
  const hits = views.filter((view) => {
    const order = view.order;
    const number = compact(order.number), digits = number.replace(/^[a-z]+/, '');
    const alias = compact(order.alias), tracking = /https?:/i.test(order.trackingReference ?? '') ? '' : compact(order.trackingReference);
    return printed.some((text) => (number.length >= 4 && text.includes(number)) || (digits.length >= 6 && text === digits)
      || (alias.length >= 5 && text === alias) || (tracking.length >= 8 && text.includes(tracking)));
  });
  /* The newest order first, a live one before an archived one. */
  return hits.sort((left, right) => Number(!!left.order.archivedAt) - Number(!!right.order.archivedAt) || right.order.id - left.order.id)[0] ?? null;
}

/** Which payee of the container the invoice is: the goods supplier, an inspection, a forwarder or customs agent. */
function payeeOf(reading: InvoiceReading, supplierMatched: boolean): Payee {
  if (supplierMatched) return 'SUPPLIER';
  const text = [reading.description, reading.notes, reading.supplier?.name, ...(reading.references ?? [])].filter(Boolean).join(' ');
  if (INSPECTION.test(text)) return 'SEPARATE';
  if (reading.category === 'TRANSPORT' || LOGISTICS.test(text)) return 'LOGISTICS';
  return GOODS_COUNTRIES.has((reading.supplier?.country ?? '').toUpperCase()) ? 'SUPPLIER' : 'LOGISTICS';
}

function containerOf(reading: InvoiceReading, input: InvoiceMatchInput, supplier: Supplier | null, totalEur: number | null): ContainerMatch | null {
  let view = orderByReference(reading, input.views);
  const byReference = !!view;
  if (!view && supplier?.id != null) {
    /* No number printed: the supplier's one live container with something open, or the one whose open part is the invoice's total. */
    const open = input.views.filter((row) => row.order.supplierId === supplier.id && row.order.status !== 'CONCEPT' && !row.order.archivedAt
      && input.payables.some((part) => part.orderId === row.order.id));
    const exact = totalEur === null ? [] : open.filter((row) => input.payables.some((part) => part.orderId === row.order.id && Math.abs(cents(part.remainingEur) - cents(totalEur)) <= 2));
    view = exact.length === 1 ? exact[0] : open.length === 1 ? open[0] : null;
  }
  if (!view) return null;
  const order = view.order;
  const goods = input.suppliers.find((row) => row.id === order.supplierId) ?? null;
  const payee = payeeOf(reading, !!supplier && supplier.id === order.supplierId);
  const parts = input.payables.filter((part) => part.orderId === order.id)
    .sort((left, right) => Number(left.payee !== payee) - Number(right.payee !== payee)
      || Number(totalEur === null || Math.abs(cents(left.remainingEur) - cents(totalEur)) > 2) - Number(totalEur === null || Math.abs(cents(right.remainingEur) - cents(totalEur)) > 2));
  return { orderId: order.id, orderNumber: order.number, title: order.alias ? `${order.alias} (${order.number})` : order.number, supplier: goods?.name ?? null, payee, parts, byReference };
}

/**
 * The free bank lines this invoice may be paid by (a credit note: money in), booked from 10 days before the invoice
 * to 150 days after it (or 30 days after its due day). Score: the amount exact 50, the structured reference or the
 * invoice number in the bank text 40, the IBAN 30, the name 20, a closer day up to 10. Another currency gets no
 * amount points.
 */
function bankChoicesOf(reading: InvoiceReading, input: InvoiceMatchInput, names: readonly string[], totalEur: number | null): BankChoice[] {
  const incoming = reading.kind === 'CREDIT_NOTE';
  const invoiceDay = isDay(reading.invoiceDate) ? reading.invoiceDate : null, dueDay = isDay(reading.dueDate) ? reading.dueDate : null;
  const anchor = dueDay ?? invoiceDay ?? input.today;
  const start = dayNumber(invoiceDay ?? dueDay ?? input.today) - (invoiceDay || dueDay ? 10 : 150);
  const end = Math.max(invoiceDay ? dayNumber(invoiceDay) + 150 : -Infinity, dueDay ? dayNumber(dueDay) + 30 : -Infinity, invoiceDay || dueDay ? -Infinity : dayNumber(input.today));
  const refDigits = (reading.paymentReference ?? '').replace(/\D/g, '');
  const number = compact(reading.invoiceNumber);
  const numberUsable = number.length >= 5 || (number.length >= 4 && /[a-z]/.test(number));
  const iban = ibanOf(reading.supplier?.iban);
  const rows: BankChoice[] = [];
  for (const line of input.lines) {
    if (!free(line) || (incoming ? line.amountEur <= 0 : line.amountEur >= 0)) continue;
    const day = input.lineDay(line), at = dayNumber(day);
    if (at < start || at > end) continue;
    const text = `${line.counterparty ?? ''} ${line.reference ?? ''}`;
    const amountExact = totalEur !== null && Math.abs(cents(Math.abs(line.amountEur)) - cents(totalEur)) <= 2;
    let score = amountExact ? 50 : 0;
    if ((refDigits.length >= 8 && text.replace(/\D/g, '').includes(refDigits)) || (numberUsable && compact(text).includes(number))) score += 40;
    if (iban.length >= 12 && ibanOf(text).includes(iban)) score += 30;
    if (names.some((name) => partyMatches(name, line))) score += 20;
    score += Math.max(0, 10 - Math.floor(Math.abs(at - dayNumber(anchor)) / 7));
    rows.push({ line, score, day, amountExact });
  }
  return rows.sort((left, right) => right.score - left.score || right.day.localeCompare(left.day) || left.line.id - right.line.id);
}

/** Short numbers ('12') start again every year: they are one invoice only within half a year. */
const sameYear = (left: string | null, right: string | null): boolean => !isDay(left) || !isDay(right) || Math.abs(dayNumber(left) - dayNumber(right)) < 180;

/** A cost that already carries this invoice: the same number and the same party or amount. The popup asks it again for a number he corrected. */
export function bookedCostOf(invoice: { number: string | null; date: string | null; party: string | null; incl: number | null; excl: number | null },
  costs: readonly CompanyCost[], cashTotal: (cost: CompanyCost) => number): CompanyCost | null {
  if (!compact(invoice.number)) return null;
  const incl = cents(invoice.incl), excl = cents(invoice.excl), common = commonNumber(invoice.number);
  return costs.filter((cost) => cost.id != null && sameInvoiceNumber(cost.reference, invoice.number) && (common
    ? !!invoice.party && sameParty(cost.party, invoice.party) && sameYear(cost.date, invoice.date)
    : (!!invoice.party && sameParty(cost.party, invoice.party)) || (incl > 0 && cents(cashTotal(cost)) === incl) || (excl > 0 && cents(cost.amountExclEur) === excl)))
    .sort((left, right) => right.date.localeCompare(left.date))[0] ?? null;
}

/**
 * A container invoice registered already. Another spelling of the number counts with the same goods supplier or amount
 * (incl. or excl., in its own currency or in euro). The very same number counts by itself, as freight and inspections
 * name no supplier there; not for the goods of clearly another supplier.
 */
export function bookedOnContainerOf(invoice: { number: string | null; date: string | null; party: string | null; amounts: readonly (number | null | undefined)[] }, views: readonly PurchaseOrderView[],
  suppliers: readonly Supplier[]): InvoiceProposal['bookedOnContainer'] {
  if (!compact(invoice.number)) return null;
  const amounts = invoice.amounts.map(cents).filter((amount) => amount > 0), common = commonNumber(invoice.number);
  for (const view of views) {
    const goods = suppliers.find((row) => row.id === view.order.supplierId)?.name ?? null;
    const hit = (view.invoices ?? []).find((row) => {
      if (!sameInvoiceNumber(row.number, invoice.number)) return false;
      const named = row.payee === 'SUPPLIER' && !!goods && !!invoice.party, supplier = named && sameParty(goods, invoice.party);
      if (common) return supplier && sameYear(row.invoiceDate, invoice.date);
      return supplier || amounts.some((amount) => [row.amount, row.amountEur].some((own) => Math.abs(cents(own) - amount) <= 2)) || (!named && compact(row.number) === compact(invoice.number));
    });
    if (hit) return { orderId: view.order.id, title: view.order.alias ? `${view.order.alias} (${view.order.number})` : view.order.number, number: hit.number };
  }
  return null;
}

export function proposeInvoice(reading: InvoiceReading, input: InvoiceMatchInput): InvoiceProposal {
  const reasons: string[] = [], warnings: string[] = [];
  const printed = (reading.supplier?.name ?? '').trim() || null;
  const currency = (reading.currency ?? 'EUR').toUpperCase();
  const isEur = currency === 'EUR';
  const totalEur = isEur && positive(reading.totalIncl) ? round2(reading.totalIncl) : positive(reading.totalEur) ? round2(reading.totalEur) : null;

  /* Aan wie: stored party (VAT, IBAN, name), else a name the bookings know, else the printed name. */
  const found = findParty(reading, input.parties);
  /* A stored name the bank had cut ('Ea Ncode.Nl') reads as the invoice prints it. */
  let partyName = found ? (printed && isCutName(found.party.name, printed) ? printed : found.party.name) : null;
  if (found) reasons.push(found.by === 'vat' ? 'Aan wie herkend op btw-nummer' : found.by === 'iban' ? 'Aan wie herkend op IBAN' : `Aan wie herkend: ${found.party.name}`);
  if (!partyName && printed) {
    const booked = [...new Set(input.costs.map((cost) => (cost.party ?? '').trim()).filter(Boolean))].find((name) => sameParty(name, printed));
    partyName = booked ?? printed;
    if (booked) reasons.push(`Aan wie herkend: ${booked}`);
  }
  const partyNew = !!partyName && !found && !input.partyDefaults(partyName);
  const defaults = partyName ? input.partyDefaults(partyName) : null;

  /* Container: the goods supplier by name, and an order by what is printed. */
  const knownAs = (reading.supplier?.knownAs ?? '').trim();
  const supplier = (knownAs ? input.suppliers.find((row) => row.name.trim().toLowerCase() === knownAs.toLowerCase()) : null)
    ?? (printed ? input.suppliers.find((row) => sameParty(row.name, printed)) ?? null : null);
  const container = reading.kind === 'CONTAINER' || reading.kind === 'COST' || reading.kind === 'CREDIT_NOTE' ? containerOf(reading, input, supplier, totalEur) : null;
  const containerLike = reading.kind === 'CONTAINER' || (!!container && (container.byReference || !!supplier) && reading.kind !== 'CREDIT_NOTE');
  if (container?.byReference) reasons.push(`${container.orderNumber} staat op de factuur`);
  else if (container && supplier) reasons.push(`Leverancier ${supplier.name}`);

  /* Bank: the best free transaction, or a few to choose from. */
  const names = [...new Set([partyName, printed, supplier?.name, container?.supplier].filter((name): name is string => !!name))];
  const scored = bankChoicesOf(reading, input, names, totalEur);
  const [best, second] = scored;
  const picked = totalEur !== null && best && best.score >= 60 && (!second || second.score <= best.score - 15) ? best : null;
  const bankChoices = picked ? [] : scored.filter((row) => row.score >= 20).slice(0, 3);
  if (picked) {
    if (picked.amountExact) reasons.push(`Bedrag gelijk aan transactie van ${ddmm(picked.day)}`);
    else reasons.push(`Transactie van ${ddmm(picked.day)}`);
    const refDigits = (reading.paymentReference ?? '').replace(/\D/g, '');
    if (refDigits.length >= 8 && `${picked.line.reference ?? ''}`.replace(/\D/g, '').includes(refDigits)) reasons.push('Mededeling komt overeen');
    if (!picked.amountExact && totalEur !== null) warnings.push(`Factuur ${euro(totalEur)} — transactie ${euro(Math.abs(picked.line.amountEur))}`);
  }

  const duplicate = bookedCostOf({ number: reading.invoiceNumber, date: reading.invoiceDate, party: partyName, incl: reading.totalIncl, excl: reading.totalExcl }, input.costs, input.cashTotal);
  if (duplicate) reasons.unshift(`Staat al als kost: ${duplicate.reference ? `Factuur ${duplicate.reference}` : duplicate.description}`);

  /* The cost the popup opens with; every field it takes is marked. */
  const draft: Partial<CompanyCost> = {}, filled = new Set<string>();
  const put = <K extends keyof CompanyCost>(key: K, value: CompanyCost[K] | null | undefined): void => {
    if (value === null || value === undefined || value === '') return;
    draft[key] = value as CompanyCost[K];
    filled.add(key);
  };
  const invoiceDay = isDay(reading.invoiceDate) ? reading.invoiceDate : null;
  put('date', invoiceDay);
  if (isDay(reading.dueDate) && (!invoiceDay || reading.dueDate >= invoiceDay)) put('dueDate', reading.dueDate);
  put('reference', reading.invoiceNumber?.trim().slice(0, 100));
  put('party', partyName?.slice(0, 200));
  put('description', (reading.description?.trim() || partyName || '').slice(0, 300));
  const aiCategory = (reading.category ?? '').toUpperCase();
  /* One of the eleven, or his own code the reading was given (his list): a code of letters only. */
  put('category', defaults?.category || (CATEGORIES.has(aiCategory) || (input.categories ?? []).includes(aiCategory) ? aiCategory : 'ANDERE'));
  if (defaults?.salesChannel) put('salesChannel', defaults.salesChannel);
  const regimeHint = partyName ? input.partyRegime(partyName, found?.party ?? null) : null;
  const country = (reading.supplier?.country ?? '').toUpperCase();
  let regime: VatRegime | null = null;
  /* "Bonnetje zonder factuur" was one receipt without an invoice, never a habit: here is the invoice. An invoice clearly read as
     import VAT is never overruled by the name's habit (a forwarder's freight is verlegd or Belgian, its customs invoice is not). */
  const importRead = reading.vatRegime === 'IMPORT_VAT_PAID' && reading.confidence !== 'LOW';
  if (regimeHint?.vatRegime && regimeHint.regimeConfirmed && regimeHint.vatRegime !== 'NO_INVOICE' && !importRead) {
    regime = regimeHint.vatRegime;
    put('vatRegime', regime);
    draft.vatRegimeConfirmed = true;
    /* His own choice for this name wins; say so when the invoice itself reads otherwise. */
    if (reading.vatRegime && reading.vatRegime !== regime && reading.confidence !== 'LOW') {
      warnings.push(`Factuur lijkt ${REGIME_WORDS[reading.vatRegime] ?? reading.vatRegime}${reading.vatRegimeReason ? ` (${reading.vatRegimeReason.replace(/\.$/, '')})` : ''}, bij ${partyName} staat ${REGIME_WORDS[regime] ?? regime}`);
    }
  } else if (reading.vatRegime) {
    regime = reading.vatRegime;
    put('vatRegime', regime);
    /* A clearly read invoice: the tinted regime in the popup is what he checks; Boeken is the confirmation. */
    draft.vatRegimeConfirmed = reading.confidence === 'HIGH';
  }
  const supplierCountry = /^[A-Z]{2}$/.test(country) ? country : regimeHint?.country ?? null;
  if (supplierCountry) put('supplierCountry', supplierCountry);
  if (isEur) {
    const amounts = invoiceAmounts(regime, { incl: reading.totalIncl, excl: reading.totalExcl, vat: reading.vatAmount, pct: reading.vatPct }, defaults?.vatPct ?? null);
    if (amounts) {
      put('amountExclEur', amounts.amountExclEur);
      if (amounts.amountInclEur !== null) put('amountInclEur', amounts.amountInclEur);
      draft.vatPct = amounts.vatPct;
      if (amounts.vatPct !== null) filled.add('vatPct');
    }
    if (reading.vatPct === null && positive(reading.vatAmount) && regime !== 'IMPORT_VAT_PAID' && !(regime && (REVERSE.has(regime) || NO_VAT.has(regime)))) warnings.push('Meerdere btw-tarieven: controleer het percentage');
  } else {
    warnings.push(`Factuur in ${currency}${positive(reading.totalIncl) ? ` (${reading.totalIncl!.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : ''}: kijk de koers en het eurobedrag na`);
    const amount = positive(reading.totalIncl) ? reading.totalIncl : positive(reading.totalExcl) ? reading.totalExcl : null;
    if (amount) put('foreign', { currency, amount, rate: null });
  }
  if (picked) draft.paidOn = picked.day;
  else if (reading.kind === 'RECEIPT' && reading.paid && invoiceDay) put('paidOn', invoiceDay);
  if (reading.confidence === 'LOW') warnings.unshift('Slecht leesbaar: controleer alles');

  const bookedOnContainer = bookedOnContainerOf({ number: reading.invoiceNumber, date: reading.invoiceDate, party: supplier?.name ?? printed, amounts: [reading.totalIncl, reading.totalExcl, totalEur] }, input.views, input.suppliers);
  const purpose: InvoicePurpose = reading.purpose
    ?? (containerLike ? (container?.payee === 'LOGISTICS' ? 'FREIGHT' : container?.payee === 'SEPARATE' ? 'INSPECTION' : 'GOODS') : 'COST');

  let target: ProposalTarget;
  if (reading.kind === 'SALES') target = 'sales';
  else if (reading.kind === 'OTHER' || reading.kind === 'CREDIT_NOTE') target = 'other';
  else if (duplicate) target = 'cost-existing';
  else if (containerLike) target = 'container';
  else target = 'cost';
  /* A container invoice names its supplier, not an "Aan wie" of the costs. */
  const shownReasons = target === 'container' && (container?.supplier || supplier?.name)
    ? [`Leverancier: ${container?.supplier || supplier?.name}`, ...reasons.filter((reason) => !reason.startsWith('Aan wie herkend'))]
    : reasons;

  return { reading, party: found?.party ?? null, partyName, partyNew, supplier, container, bankLine: picked?.line ?? null, bankDay: picked?.day ?? null, bankChoices, duplicate, bookedOnContainer, purpose,
    costDraft: draft, target, reasons: shownReasons.slice(0, 4), filled, warnings, totalEur };
}

/** "Aan wie · € 1.234,56 · → transactie 12/11", for one row of Facturen lezen. */
export function proposalLine(proposal: InvoiceProposal): string {
  const who = proposal.partyName ?? proposal.supplier?.name ?? 'Onbekend';
  const amount = proposal.totalEur !== null ? euro(proposal.totalEur)
    : positive(proposal.reading.totalIncl) ? `${(proposal.reading.currency ?? '').toUpperCase()} ${proposal.reading.totalIncl!.toLocaleString('nl-BE', { minimumFractionDigits: 2 })}` : '';
  const where = proposal.target === 'cost-existing' ? '→ staat al als kost'
    : proposal.target === 'container' ? (proposal.container ? `→ ${proposal.container.orderNumber}` : '→ container?')
    : proposal.target === 'sales' ? '→ verkoopfactuur' : proposal.target === 'other' ? (proposal.reading.kind === 'CREDIT_NOTE' ? '→ creditnota' : '→ geen factuur')
    : proposal.bankLine ? `→ transactie ${ddmm(proposal.bankDay ?? '')}` : '→ nieuwe kost';
  return [who, amount, where].filter(Boolean).join(' · ');
}
