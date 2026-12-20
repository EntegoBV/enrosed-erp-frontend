import type { BankAiAnswer, BankAiCandidate, BankAiKind } from '../../core/api/bank-ai-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import type { CompanyCost, PurchasePaymentRow, SalesOrderView, SalesPayment } from '../../core/api/models';
import type { BankAllocationTarget } from './bank-allocation-targets';
import type { LinkTarget } from './bank-change-preview';
import { AI_SIGNAL_WORDS, candidateKey, isLinkTarget, linkHistory, maskNumbers, partyMatches } from './bank-match';
import type { LinkHistory, OdooBill } from './bank-match';
import { bankTextOf } from './bank-text';
import type { ContainerPayable } from './payables';
import { salesNumber } from '../../shared/sales-number';
import { structuredReferenceIn, referenceSearchText } from '../../shared/structured-reference';
import { salesRemittances, type ReceiptMatch } from './sales-remittance';

/*
 * What a bank transaction most likely pays (spec-bank-forecast §3.8): every
 * candidate the caller's bankAllocationTargets finds (costs, invoices,
 * container terms) and every free payment in the line's direction, scored on
 * the amount, the PO / invoice / cost reference in the bank text, the name,
 * whether it is still open and how close an existing payment's day is; a
 * small charge next to a supplier transfer as that container's
 * Transactiekosten (2026-10-19; its own transfer first, pairedTransfer,
 * 2026-10-20), and Boeken als' container choice. The
 * status chip of each line (Gekoppeld, Geboekt als, Suggestie, Te koppelen),
 * the "{k} exacte suggesties koppelen" set, the search of Transacties and its
 * In · Uit line. Since 2026-12-08 also a name under another legal form or cut
 * off by the bank, a card merchant's cost pattern, the Peppol/Odoo bills that
 * wait in Odoo, and Claude's pick for a line the rules cannot place
 * (aiQuestions builds what is asked). Pure: the caller hands in
 * bankAllocationTargets' rows; besides types it imports only the pure helpers
 * of ./bank-match and bankTextOf of ./bank-text (a file without imports).
 */

export type LineStatus = 'LINKED' | 'BOOKED' | 'SUGGESTED' | 'OPEN';
export interface CostPattern { kind: 'cost-pattern'; category: string; party: string; description: string; count: number;
  /** The latest of those costs: the registration starts from it. */
  costId: number; label: string; }
/**
 * "Transactiekosten · PO-2026-005 (Yunnan Pubei)": a small charge on the
 * account of a supplier transfer, booked with one button as that container's
 * Bijkomende kosten (FinanceState.bookContainerFee). Never exact.
 */
export interface ContainerFee { kind: 'container-fee'; orderId: number; label: string; }
export interface LineSuggestion {
  lineId: number;
  /** An Odoo bill is never linked from a list: the transaction opens on Peppol / Odoo with it chosen. */
  target: LinkTarget | CostPattern | ContainerFee | OdooBill;
  score: number;
  reasons: string[];
  amountMatches: boolean;
  exact: boolean;
  changesAmount: boolean;
  /** Every candidate that scored, best first (the detail's "Andere mogelijkheden"); link targets only. */
  others: { target: LinkTarget; score: number; reasons: string[]; amountMatches: boolean; changesAmount: boolean }[];
  /** Claude's pick among the line's own candidates: never exact, always "Bekijken". */
  source?: 'ai';
}

/** A cost payment with its cost, as the bank lines carry them. */
export interface LinkedCostLine { lineId: number; costId: number; category: string; party: string | null; description: string; date: string; }

export interface SuggestionInput {
  lines: readonly BankStatementLine[];
  /** The caller's bankAllocationTargets for one line (costs, invoices, container terms). */
  targets: (line: BankStatementLine) => BankAllocationTarget[];
  costs: readonly CompanyCost[];
  sales: readonly SalesOrderView[];
  containers: readonly ContainerPayable[];
  purchasePayments: readonly PurchasePaymentRow[];
  customerName: (id: number | null) => string;
  /** The cost payments on a line, for the cost pattern ("zoals de vorige 3 keer"). */
  costPaymentsLinkedLines: readonly LinkedCostLine[];
  /** Account labels of the lines, for the existing payments' "Rekening". */
  accountLabel?: (key: string | null | undefined) => string;
  categoryLabel?: (code: string) => string;
  /** The line's local day (Brussels); defaults to the first ten characters of bookedAt. */
  lineDay?: (line: BankStatementLine) => string;
  today?: string;
  /** Lines to score; every unlinked line by default. */
  only?: ReadonlySet<number>;
  /** One key per account (its aliases folded), for a fee on the account of a supplier transfer; the key itself by default. */
  accountKey?: (key: string) => string;
  /** A container's supplier, for the Transactiekosten suggestion's words. */
  supplierOf?: (orderId: number) => string;
  /** Incoming Peppol/Odoo bills not booked yet ("Nieuw in Odoo"): candidates after the rest. */
  odooBills?: readonly OdooBill[];
  /** Claude's stored answers by line id: a pick shows only while it is one of the line's own candidates. */
  ai?: ReadonlyMap<number, BankAiAnswer>;
  /** Every cost with something open (a credit note below zero), by the money rule (openOf): the sets of several costs search these. */
  openCosts?: readonly { cost: CompanyCost; openEur: number }[];
}

export const SUGGESTED_SCORE = 70;
export const AMBIGUOUS_SCORE = 50;
/** An existing payment within this share of the transaction follows it (exchange rate, bank fees): "Bekijken". */
export const NEAR_SHARE = 0.02;
const TOLERANCE_CENTS = 2;
const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value as number) ? value as number : 0) * 100);
const normal = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const compact = (text: string | null | undefined): string => normal(text).replace(/[^a-z0-9]/g, '');
const days = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

export function allocatedLine(line: Pick<BankStatementLine, 'allocated' | 'salesPaymentId' | 'classification'>): boolean {
  return line.allocated === true || line.salesPaymentId != null || !!line.classification;
}

/** The status chip of a line: Gekoppeld, the booked label, Suggestie or Te koppelen. */
export function lineStatus(line: Pick<BankStatementLine, 'allocated' | 'salesPaymentId' | 'classification'>, suggestion: LineSuggestion | undefined): LineStatus {
  if (line.classification) return 'BOOKED';
  if (line.allocated === true || line.salesPaymentId != null) return 'LINKED';
  return suggestion ? 'SUGGESTED' : 'OPEN';
}

/** `payRef`: the digits of a cost's payment reference (+++…+++, a betalingskenmerk), eight or more; null on every other candidate. */
interface Candidate { target: LinkTarget | OdooBill; amountEur: number; existing: boolean; open: boolean; po: string | null; invoices: string[]; reference: string | null; party: string | null; day: string | null;
  payRef?: string | null; }

/** The digits of a payment reference ('+++090/9337/55493+++' → '090933755493'), null below eight digits (too common to prove anything). */
export function paymentReferenceDigits(reference: string | null | undefined): string | null {
  const digits = (reference ?? '').replace(/\D/g, '');
  return digits.length >= 8 ? digits : null;
}

/** The runs of digits in a bank text with the signs a bank writes inside a reference taken out (spaces, '/', '+', '.', '-'). */
function digitRuns(text: string | null | undefined): string[] {
  return (text ?? '').replace(/[\s/+.\-]+/g, '').match(/\d+/g) ?? [];
}

/**
 * A container's one name, the rule of purchasing/container-name.ts's containerName (alias, else the PO number, else
 * 'Inkoop #id'), copied so this file keeps type-only imports. Titles name the container as the linked rows do; the PO
 * number stays in `po`, so the reasons ("PO in mededeling") still match on it.
 */
function nameOfContainer(alias: string | null | undefined, number: string | null | undefined, id: number): string {
  return alias?.trim() || number?.trim() || `Inkoop #${id}`;
}

/**
 * Every candidate of one line, new payments on documents and terms first, then the free payments in its direction,
 * then the Peppol/Odoo bills (`day` is the line's local day).
 */
function candidatesOf(line: BankStatementLine, input: SuggestionInput, linkedReceipts: ReadonlySet<number>, day: string, history: LinkHistory): Candidate[] {
  const out: Candidate[] = [];
  const label = input.accountLabel ?? ((key) => key ?? '');
  const outgoing = line.amountEur < 0;
  for (const target of input.targets(line)) {
    const open = Math.abs(target.openBankEur);
    if (target.kind === 'cost') {
      const cost = input.costs.find((row) => row.id === target.id);
      if (!open) continue;
      out.push({ target: { kind: 'cost-new', costId: target.id, title: `Kost · ${target.title}`, openEur: open }, amountEur: open, existing: false, open: true,
        po: null, invoices: [], reference: cost?.reference ?? target.reference ?? null, party: target.party || null, day: target.date || null,
        payRef: paymentReferenceDigits(cost?.paymentReference) });
    } else if (target.kind === 'sales') {
      if (!open) continue;
      out.push({ target: { kind: 'sales-new', salesOrderId: target.id, title: `Factuur ${target.title}`, openEur: open }, amountEur: open, existing: false, open: true,
        po: null, invoices: [target.title], reference: null, party: target.party || null, day: target.date || null });
    } else if (target.container) {
      const term = target.container;
      const words = term.termLabel ?? target.reference;
      out.push({ target: { kind: 'term-new', orderId: term.orderId, payable: term, title: `Inkoop · ${nameOfContainer(term.alias, term.orderNumber, term.orderId)} · ${words}` }, amountEur: open, existing: false, open: open > 0,
        po: term.orderNumber, invoices: term.invoiceNumber ? [term.invoiceNumber] : [], reference: null, party: target.party && target.party !== term.orderNumber ? target.party : null, day: null });
    }
  }
  for (const cost of input.costs) for (const payment of cost.payments ?? []) {
    if (!payment.id || payment.settlementOffset || cost.ticaSettlementId || payment.bankStatementLineId != null || !payment.amountEur || Math.sign(payment.amountEur) !== (outgoing ? 1 : -1)) continue;
    out.push({ target: { kind: 'cost-existing', costId: cost.id!, costPaymentId: payment.id, title: `Kost · ${cost.description}`, amountEur: Math.abs(payment.amountEur),
      paidOn: payment.paidOn, account: payment.account ? label(payment.account) : null, proofCount: 0 },
    amountEur: Math.abs(payment.amountEur), existing: true, open: false, po: null, invoices: [], reference: cost.reference ?? null, party: cost.party ?? null, day: payment.paidOn,
    payRef: paymentReferenceDigits(cost.paymentReference) });
  }
  if (outgoing) {
    const groups = new Map<number, number>();
    for (const payment of input.purchasePayments) if (payment.groupId != null) groups.set(payment.groupId, (groups.get(payment.groupId) ?? 0) + 1);
    for (const payment of input.purchasePayments) {
      if (payment.bankStatementLineId != null || payment.creditOffset || payment.origin != null || !(payment.amountEur > 0)) continue;
      const order = nameOfContainer(payment.orderAlias, payment.orderNumber, payment.orderId);
      out.push({ target: { kind: 'purchase-existing', orderId: payment.orderId, paymentId: payment.id, title: `Inkoop · ${order}${payment.label ? ' · ' + payment.label : ''}`,
        amountEur: payment.amountEur, paidOn: payment.paidOn, currency: payment.currency ?? 'EUR', amount: payment.amount ?? payment.amountEur, account: null, proofCount: 0,
        hasInspectionAfspraak: false, groupSize: payment.groupId != null ? groups.get(payment.groupId) ?? 1 : 1 },
      amountEur: payment.amountEur, existing: true, open: false, po: payment.orderNumber, invoices: payment.invoiceNumber ? [payment.invoiceNumber] : [],
      reference: null, party: null, day: payment.paidOn });
    }
  }
  for (const view of input.sales) {
    for (const payment of (view.paymentSummary?.payments ?? []) as SalesPayment[]) {
      if (payment.offsetPaymentId != null || linkedReceipts.has(payment.id) || Math.sign(payment.amountEur) !== Math.sign(line.amountEur)) continue;
      const day = payment.receivedAt.slice(0, 10);
      out.push({ target: { kind: 'sales-existing', salesOrderId: view.order.id, paymentId: payment.id, title: `Factuur ${view.order.number}`, amountEur: Math.abs(payment.amountEur),
        receivedOn: day, account: payment.bankAccount ? label(payment.bankAccount) : null },
      amountEur: Math.abs(payment.amountEur), existing: true, open: false, po: null, invoices: [salesNumber(view.order)], reference: payment.reference, party: input.customerName(view.order.customerId) || null, day });
    }
  }
  /*
   * A bill waiting in Odoo in the line's direction (an invoice for money out, a credit note for money in) with the
   * line's amount, the line from 5 days before to 120 days after the bill, the nearest first. None for a counterparty
   * that paid a container before: its bills are container costs, never company costs.
   */
  if (input.odooBills?.length && !history.paidContainer(line)) {
    const lineCents = Math.abs(cents(line.amountEur));
    const bills = input.odooBills.filter((bill) => bill.credit === (line.amountEur > 0) && !!bill.day && Math.abs(lineCents - cents(bill.amountEur)) <= TOLERANCE_CENTS
      && days(bill.day, day) >= -5 && days(bill.day, day) <= 120)
      .sort((a, b) => Math.abs(days(a.day!, day)) - Math.abs(days(b.day!, day)) || a.moveId - b.moveId);
    for (const bill of bills) {
      out.push({ target: bill, amountEur: bill.amountEur, existing: false, open: true, po: null, invoices: bill.number && compact(bill.number).length > 3 ? [bill.number] : [],
        reference: null, party: bill.party, day: bill.day });
    }
  }
  return out;
}

function scored(line: BankStatementLine, candidate: Candidate, day: string): { score: number; reasons: string[]; amountMatches: boolean; changesAmount: boolean; widePoints: number } {
  const reasons: string[] = [];
  let score = 0;
  const lineCents = Math.abs(cents(line.amountEur));
  const gap = Math.abs(lineCents - cents(candidate.amountEur));
  const exact = gap <= TOLERANCE_CENTS;
  const near = !exact && candidate.existing && gap <= Math.round(cents(candidate.amountEur) * NEAR_SHARE);
  if (exact) { score += 40; reasons.push('bedrag exact'); }
  else if (near) { score += 30; reasons.push('bedrag bijna gelijk'); }
  const text = compact(`${line.reference ?? ''} ${line.counterparty ?? ''}`);
  const words = normal(`${line.counterparty ?? ''} ${line.reference ?? ''}`);
  if (candidate.po && compact(candidate.po).length > 3 && text.includes(compact(candidate.po))) { score += 30; reasons.push('PO in mededeling'); }
  if (candidate.invoices.some((number) => compact(number).length > 2 && text.includes(compact(number)))) { score += 30; reasons.push('factuurnummer in mededeling'); }
  if (candidate.reference && compact(candidate.reference).length > 3 && text.includes(compact(candidate.reference))) { score += 30; reasons.push('referentie in mededeling'); }
  // The cost's own payment reference in the mededeling (2026-12-17): it names this one invoice, so with the amount it is exact (see lineSuggestions).
  if (candidate.payRef && digitRuns(line.reference).some((run) => run.includes(candidate.payRef!))) { score += 30; reasons.push(PAY_REF_REASON); }
  // The name as written, or its words without legal form (or cut off by the bank): a container term found only that way
  // says 'naam lijkt op', which is no text reason, so it is never exact (one click from the list books a whole term).
  const literal = !!candidate.party && normal(candidate.party).trim().length > 3 && words.includes(normal(candidate.party).trim());
  const wide = !literal && partyMatches(candidate.party, line);
  if (literal || wide) { score += 20; reasons.push(wide && candidate.target.kind === 'term-new' ? 'naam lijkt op' : 'naam bekend'); }
  if (candidate.open) { score += 10; reasons.push('nog open'); }
  if (candidate.existing && candidate.day && Math.abs(days(candidate.day, day)) <= 10) { score += 10; reasons.push('datum dichtbij'); }
  return { score, reasons, amountMatches: exact || near, changesAmount: candidate.existing && !exact, widePoints: wide ? 20 : 0 };
}

/** The reason of a payment reference in the mededeling: the one text signal that makes a match exact on its own. */
export const PAY_REF_REASON = 'betaalreferentie in mededeling';
const TEXT_REASONS = new Set(['PO in mededeling', 'factuurnummer in mededeling', 'referentie in mededeling', 'naam bekend', PAY_REF_REASON]);

/**
 * Who a line went to, for the cost pattern: its counterparty, else the merchant a card payment names (bankTextOf's
 * title, never its stand-ins 'Kaartbetaling' and 'Banktransactie'): card payments carry no counterparty.
 */
function patternParty(line: BankStatementLine): string {
  const party = normal(line.counterparty).trim();
  if (party) return party;
  const title = normal(bankTextOf(line).title).trim();
  return title === 'kaartbetaling' || title === 'banktransactie' ? '' : title;
}

/** "Kost · Telefoon & internet · zoals de vorige 3 keer": a counterparty (or card merchant) that went to costs of one category at least twice in the last year. */
function costPattern(line: BankStatementLine, input: SuggestionInput, day: string, byId: ReadonlyMap<number, BankStatementLine>,
  partyOf: (line: BankStatementLine) => string): CostPattern | null {
  if (line.amountEur >= 0) return null;
  const party = partyOf(line);
  if (party.length < 2) return null;
  const since = addDays(input.today ?? day, -365);
  const groups = new Map<string, LinkedCostLine[]>();
  const seen = new Set<number>();
  for (const linked of input.costPaymentsLinkedLines) {
    const other = byId.get(linked.lineId);
    if (!other || other.id === line.id || seen.has(other.id) || linked.date < since || partyOf(other) !== party) continue;
    seen.add(other.id);
    groups.set(linked.category, [...(groups.get(linked.category) ?? []), linked]);
  }
  const best = [...groups.entries()].filter(([, rows]) => rows.length >= 2).sort((a, b) => b[1].length - a[1].length)[0];
  if (!best) return null;
  const [category, rows] = best;
  const latest = [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.costId - a.costId)[0];
  const name = input.categoryLabel ? input.categoryLabel(category) : category;
  return { kind: 'cost-pattern', category, party: latest.party || line.counterparty, description: latest.description, count: rows.length, costId: latest.costId,
    label: `Kost · ${name} · zoals de vorige ${rows.length} keer` };
}

/** A fee is small: a bank's charge on one transfer, never a part of the goods. */
export const FEE_MAX_EUR = 100;
/** Bank words for a transfer's charge, in the languages the bank texts come in: kosten alone or as transactie-, transfer-, overschrijvings- or betalingskosten, never every '…kosten' (Beheerskosten is the account's). */
const FEE_WORDS = /\b(transactie|transfer|overschrijvings?|betalings?)?kosten\b|\b(fees?|charges?|commission|swift|our|sha|frais|gebuhr(en)?)\b/;

/** The bank text says it is a charge. */
export function feeText(line: Pick<BankStatementLine, 'counterparty' | 'reference'>): boolean {
  return FEE_WORDS.test(normal(`${line.counterparty ?? ''} ${line.reference ?? ''}`));
}

/**
 * KBC's own words on the charge of a foreign transfer: 'Aanrekening kosten Buitenlandse overschrijving Referentie … Zie
 * bijlage' ('kosten' is a charge word already). Never 'Internationale overschrijving': that is the transfer's own
 * wording, also on a small one (samples, review 2026-10-20).
 */
const FOREIGN_FEE_WORDS = /\bbuitenlandse\s+overschrijving\b/;

/**
 * A small outgoing line that reads as a bank's charge (the charge words, or
 * KBC's 'Buitenlandse overschrijving'): a transfer's Transactiekosten. A
 * transfer itself ('Internationale overschrijving', of any size) never is one.
 */
export function feeLike(line: Pick<BankStatementLine, 'amountEur' | 'counterparty' | 'reference'>): boolean {
  if (!(line.amountEur < 0) || Math.abs(cents(line.amountEur)) > FEE_MAX_EUR * 100) return false;
  return feeText(line) || FOREIGN_FEE_WORDS.test(normal(`${line.counterparty ?? ''} ${line.reference ?? ''}`));
}

/** A transfer's own words (KBC via Odoo: 'Europese' / 'Internationale overschrijving', 'Instantoverschrijving', a BIC), never a card payment ('Betaling … via …') or a domiciliëring. */
const TRANSFER_WORDS = /\b(instant)?overschrijving\b|\bbic\b|\b(transfer|virement|uberweisung)\b/;

/** A transfer a charge can belong to: its own words, or a line that pays a container. */
function transferLike(line: BankStatementLine, payments: readonly PurchasePaymentRow[]): boolean {
  return TRANSFER_WORDS.test(normal(`${line.counterparty ?? ''} ${line.reference ?? ''}`))
    || payments.some((payment) => payment.bankStatementLineId === line.id && !payment.creditOffset);
}

/**
 * The transfer a charge belongs to (live KBC data via Odoo: each foreign
 * transfer is followed the same day by its own fee line with the next id,
 * 65 '… Internationale overschrijving …' − € 11.565,11 and 64 'Aanrekening
 * kosten …' − € 38,01, no shared reference): an outgoing transfer of the
 * same account (its words, or it pays a container; never a card payment, a
 * domiciliëring or a line booked as something), not a charge itself,
 * larger, booked within three days. The same day first, then the nearest id
 * (on a tie the higher one: the transfer comes before its fee), then the
 * nearest day. Null for a line that is no charge, or with none.
 */
export function pairedTransfer(fee: BankStatementLine, lines: readonly BankStatementLine[],
  dayOf: (line: BankStatementLine) => string = (line) => line.bookedAt.slice(0, 10), account: (key: string) => string = (key) => key,
  payments: readonly PurchasePaymentRow[] = []): BankStatementLine | null {
  if (!feeLike(fee)) return null;
  const size = Math.abs(cents(fee.amountEur));
  // Every open charge runs this over the whole list: the cheap checks first (the stamp within five days, then the
  // account and the local day within three), the words only on the few rows left.
  const stamp = fee.bookedAt.slice(0, 10), from = addDays(stamp, -5), to = `${addDays(stamp, 5)}~`;
  let own: string | null = null, day: string | null = null;
  const rows: { other: BankStatementLine; gap: number; apart: number }[] = [];
  for (const other of lines) {
    if (other.id === fee.id || !(other.amountEur < 0) || Math.abs(cents(other.amountEur)) <= size || other.classification || !(other.bookedAt >= from && other.bookedAt <= to)) continue;
    own ??= account(fee.account);
    if (account(other.account) !== own) continue;
    day ??= dayOf(fee);
    const gap = Math.abs(days(day, dayOf(other)));
    if (!(gap <= 3) || feeLike(other) || !transferLike(other, payments)) continue;
    rows.push({ other, gap, apart: Math.abs(other.id - fee.id) });
  }
  rows.sort((a, b) => Number(a.gap > 0) - Number(b.gap > 0) || a.apart - b.apart || Number(b.other.id > fee.id) - Number(a.other.id > fee.id) || a.gap - b.gap);
  return rows[0]?.other ?? null;
}

/** The containers a bank line pays, the largest part first (several on a split transfer). */
export function linkedContainers(lineId: number, payments: readonly PurchasePaymentRow[]): number[] {
  const sums = new Map<number, number>();
  for (const payment of payments) if (payment.bankStatementLineId === lineId && !payment.creditOffset) sums.set(payment.orderId, (sums.get(payment.orderId) ?? 0) + cents(payment.amountEur));
  return [...sums.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([orderId]) => orderId);
}

/** The containers an unlinked line's best match and its other candidates point at, best first. */
export function suggestedContainers(suggestion: Pick<LineSuggestion, 'target' | 'others'> | undefined): number[] {
  if (!suggestion) return [];
  const ids = [suggestion.target, ...suggestion.others.map((other) => other.target)]
    .map((target) => target.kind === 'purchase-existing' || target.kind === 'term-new' || target.kind === 'container-fee' ? target.orderId : null);
  return [...new Set(ids.filter((id): id is number => id !== null))];
}

/**
 * The supplier transfers near a line: the containers whose supplier payment
 * sits on another bank line of the same account within `withinDays`,
 * nearest first (then the larger transfer), one row per container.
 */
function nearSupplierTransfers(line: BankStatementLine, lines: readonly BankStatementLine[], payments: readonly PurchasePaymentRow[], dayOf: (line: BankStatementLine) => string,
  account: (key: string) => string, withinDays: number): { orderId: number; days: number }[] {
  const byId = new Map(lines.map((other) => [other.id, other]));
  const day = dayOf(line), own = account(line.account);
  const best = new Map<number, { orderId: number; days: number; eur: number }>();
  for (const payment of payments) {
    const other = payment.bankStatementLineId != null ? byId.get(payment.bankStatementLineId) : undefined;
    if (!other || other.id === line.id || (payment.payee ?? 'SUPPLIER') !== 'SUPPLIER' || account(other.account) !== own) continue;
    const gap = Math.abs(days(day, dayOf(other)));
    if (gap > withinDays) continue;
    const seen = best.get(payment.orderId);
    if (!seen || gap < seen.days || (gap === seen.days && payment.amountEur > seen.eur)) best.set(payment.orderId, { orderId: payment.orderId, days: gap, eur: payment.amountEur });
  }
  return [...best.values()].sort((a, b) => a.days - b.days || b.eur - a.eur).map(({ orderId, days: gap }) => ({ orderId, days: gap }));
}

/**
 * A charge (feeLike) on a container: the container of its own transfer
 * (pairedTransfer; the largest part of a split), none while that transfer
 * is not linked to one (never another transfer's container: review
 * 2026-10-20); with no transfer of its own, the nearest supplier transfer
 * on the same account within three days. Null otherwise.
 */
function containerFee(line: BankStatementLine, input: SuggestionInput, day: (line: BankStatementLine) => string): { fee: ContainerFee; reasons: string[] } | null {
  if (!feeLike(line)) return null;
  const account = input.accountKey ?? ((key: string) => key);
  const transfer = pairedTransfer(line, input.lines, day, account, input.purchasePayments);
  const paired = transfer ? linkedContainers(transfer.id, input.purchasePayments)[0] : undefined;
  const orderId = transfer ? paired : nearSupplierTransfers(line, input.lines, input.purchasePayments, day, account, 3)[0]?.orderId;
  if (orderId === undefined) return null;
  const payment = input.purchasePayments.find((row) => row.orderId === orderId);
  const supplier = input.supplierOf?.(orderId) ?? '';
  return { fee: { kind: 'container-fee', orderId, label: `Transactiekosten · ${nameOfContainer(payment?.orderAlias, payment?.orderNumber, orderId)}${supplier ? ` (${supplier})` : ''}` },
    reasons: ['kosten in mededeling', paired !== undefined ? 'bij de overschrijving' : 'naast betaling leverancier'] };
}

/** One candidate of a line with its score; `widePoints` is the part only the wider name gave (partyMatches, not the name as written). */
interface Scored { candidate: Candidate; target: LinkTarget | OdooBill; score: number; reasons: string[]; amountMatches: boolean; changesAmount: boolean; widePoints: number; }

function scoredCandidates(line: BankStatementLine, input: SuggestionInput, linkedReceipts: ReadonlySet<number>, day: string, history: LinkHistory): Scored[] {
  return candidatesOf(line, input, linkedReceipts, day, history).map((candidate) => ({ candidate, target: candidate.target, ...scored(line, candidate, day) }));
}

/** The first `count` link targets of a ranked list, as "Andere mogelijkheden" lists them (an Odoo bill is none). */
function linkRows(rows: readonly Scored[], count: number): LineSuggestion['others'] {
  const out: LineSuggestion['others'] = [];
  for (const row of rows) {
    if (out.length >= count) break;
    const target = row.target;
    if (isLinkTarget(target)) out.push({ target, score: row.score, reasons: row.reasons, amountMatches: row.amountMatches, changesAmount: row.changesAmount });
  }
  return out;
}

/**
 * A candidate Claude may be asked about, and whose pick may show: a container term or payment only when the line names
 * a counterparty, a new cost payment only up to the cost's open amount (± € 0,02), an existing payment only at its
 * amount or within NEAR_SHARE of it.
 */
function askable(line: BankStatementLine, row: Scored): boolean {
  const kind = row.target.kind;
  if ((kind === 'term-new' || kind === 'purchase-existing') && !line.counterparty?.trim()) return false;
  if (kind === 'cost-new' && Math.abs(cents(line.amountEur)) > cents(row.candidate.amountEur) + TOLERANCE_CENTS) return false;
  if (row.candidate.existing && !row.amountMatches) return false;
  return cents(row.candidate.amountEur) > 0;
}

/**
 * Claude's pick for a line, as a suggestion: only a stored PICKED answer (HIGH or MEDIUM) that is not dismissed and
 * whose key is one of the line's own candidates as just built from fresh data (its direction, still open, not
 * linked). Its pills are fixed words: 'AI', what decided it, and the amount's own pill.
 */
function aiPick(line: BankStatementLine, answer: BankAiAnswer | undefined, rows: readonly Scored[]): Scored | null {
  if (!answer || answer.dismissed || answer.outcome !== 'PICKED' || !answer.pickKey || (answer.confidence !== 'HIGH' && answer.confidence !== 'MEDIUM')) return null;
  const row = rows.find((item) => candidateKey(item.target) === answer.pickKey);
  if (!row || !askable(line, row)) return null;
  const signal = answer.signal ? AI_SIGNAL_WORDS[answer.signal] : undefined;
  return { ...row, reasons: ['AI', ...(signal ? [signal] : []), ...row.reasons.filter((reason) => reason === 'bedrag exact' || reason === 'bedrag bijna gelijk')] };
}

/** Reuse an unlinked receipt first. If that is ambiguous, never propose booking the amount a second time. */
function receiptSuggestion(line: BankStatementLine, match: ReceiptMatch, input: SuggestionInput): LineSuggestion | null {
  const { order, openEur, pending, repeated } = match;
  const amount = cents(line.amountEur);
  const open = cents(openEur);
  const fitting = pending.filter((payment) => Math.abs(amount - cents(payment.amountEur)) <= TOLERANCE_CENTS);
  if (pending.length && fitting.length !== 1) return null;
  const payment = fitting[0];
  if (!payment && (open <= 0 || amount > open + TOLERANCE_CENTS)) return null;
  const recorded = structuredReferenceIn(payment?.reference);
  if (recorded && recorded.reference !== order.structuredReference) return null;

  const title = 'Factuur ' + salesNumber(order);
  const target: LinkTarget = payment
    ? { kind: 'sales-existing', salesOrderId: order.id, paymentId: payment.id, title, amountEur: payment.amountEur,
      receivedOn: payment.receivedAt.slice(0, 10), account: payment.bankAccount ? input.accountLabel?.(payment.bankAccount) ?? payment.bankAccount : null }
    : { kind: 'sales-new', salesOrderId: order.id, title, openEur };
  const equal = amount === (payment ? cents(payment.amountEur) : open);
  const reasons = ['gestructureerde mededeling', equal ? 'bedrag exact' : !payment && amount < open ? 'deelbetaling' : 'bedrag wijkt af'];
  if (payment) reasons.push('bestaande ontvangst');
  if (repeated) reasons.push('meerdere transacties');
  const ambiguous = repeated || (payment && Math.abs(amount - open) <= TOLERANCE_CENTS);
  return { lineId: line.id, target, score: 100, reasons, amountMatches: equal, changesAmount: false,
    exact: equal && !ambiguous, others: [] };
}

/**
 * The best match per unlinked line: SUGGESTED from 70 points with a matching
 * amount, exact when one text signal backs it, no other candidate reaches 50
 * (or, since 2026-12-17, the cost's own payment reference stands in the
 * mededeling and no rival carries it too) and it is a link target (an Odoo bill is shown, never linked from a list);
 * else, for an outgoing line, the cost pattern or a container's
 * Transactiekosten (never exact); else Claude's pick (never exact).
 */
export function lineSuggestions(input: SuggestionInput): Map<number, LineSuggestion> {
  const result = new Map<number, LineSuggestion>();
  const linkedReceipts = new Set(input.lines.map((line) => line.salesPaymentId).filter((id): id is number => id != null));
  const remittances = salesRemittances(input.lines, input.sales, linkedReceipts);
  const namedInvoices = new Set([...remittances.values()].flatMap((match) => match ? [match.order.id] : []));
  const byId = new Map(input.lines.map((line) => [line.id, line]));
  const history = linkHistory(input);
  const parties = new Map<number, string>();
  const partyOf = (row: BankStatementLine): string => {
    let party = parties.get(row.id);
    if (party === undefined) { party = patternParty(row); parties.set(row.id, party); }
    return party;
  };
  for (const line of input.lines) {
    if (allocatedLine(line) || !line.amountEur || (input.only && !input.only.has(line.id))) continue;
    const remittance = remittances.get(line.id);
    if (remittance !== undefined) {
      const suggestion = remittance && receiptSuggestion(line, remittance, input);
      if (suggestion) result.set(line.id, suggestion);
      continue;
    }
    const day = input.lineDay ? input.lineDay(line) : line.bookedAt.slice(0, 10);
    const all = scoredCandidates(line, input, linkedReceipts, day, history);
    const ranked = all.filter((row) => row.score > 0).sort((a, b) => b.score - a.score || Number(b.amountMatches) - Number(a.amountMatches));
    const best = ranked[0];
    if (best && best.score >= SUGGESTED_SCORE && best.amountMatches) {
      // Rivals as before the wider name rule (2026-12-08). That rule gives its 20 points to every document of the party,
      // so another invoice or receipt of the same customer at 30 or 40 points reached the 50 of a rival, and a match that
      // was exact on its own invoice number became "Bekijken". So when the best has a text reason that is not the wider
      // name (a PO, invoice number or reference in the mededeling, or the name as written), a rival is judged without its
      // wider-name points, exactly as before. A best that stands on the wider name alone was never exact before: the name
      // backs the party's other documents as much as the best, so there they keep those points, as with a name in full.
      const ownReason = best.reasons.some((reason) => TEXT_REASONS.has(reason) && !(reason === 'naam bekend' && best.widePoints > 0));
      // A payment reference in the mededeling names one invoice: rivals do not count, unless one carries the same reference.
      const payRef = best.reasons.includes(PAY_REF_REASON) && !ranked.slice(1).some((row) => row.reasons.includes(PAY_REF_REASON));
      const rival = !payRef && ranked.slice(1).some((row) => row.score - (ownReason ? row.widePoints : 0) >= AMBIGUOUS_SCORE);
      // A weaker free-text line must not book the same invoice again in a batch of exact suggestions.
      const competing = line.amountEur > 0 && (best.target.kind === 'sales-new' || best.target.kind === 'sales-existing')
        && namedInvoices.has(best.target.salesOrderId);
      result.set(line.id, { lineId: line.id, target: best.target, score: best.score, reasons: best.reasons, amountMatches: true,
        exact: isLinkTarget(best.target) && !competing && !rival && !best.changesAmount && best.reasons.some((reason) => TEXT_REASONS.has(reason)), changesAmount: best.changesAmount,
        others: linkRows(ranked.slice(1), 3) });
      continue;
    }
    // No single document has the amount: two to five open costs of one party (or named in the mededeling) that together do.
    if (!all.some((row) => Math.abs(Math.abs(cents(line.amountEur)) - cents(row.candidate.amountEur)) <= TOLERANCE_CENTS)) {
      const set = costSet(line, input.openCosts ?? []);
      if (set) { result.set(line.id, { lineId: line.id, target: set.target, score: SUGGESTED_SCORE, reasons: set.reasons, amountMatches: true, exact: set.exact, changesAmount: false,
        others: linkRows(ranked, 3) }); continue; }
    }
    // A charge that went to company costs before stays one, also beside a supplier transfer.
    const pattern = costPattern(line, input, day, byId, partyOf);
    if (pattern) { result.set(line.id, { lineId: line.id, target: pattern, score: SUGGESTED_SCORE, reasons: ['zoals vorige keren'], amountMatches: false, exact: false, changesAmount: false, others: linkRows(ranked, 3) }); continue; }
    const fee = containerFee(line, input, (row) => input.lineDay ? input.lineDay(row) : row.bookedAt.slice(0, 10));
    if (fee) { result.set(line.id, { lineId: line.id, target: fee.fee, score: SUGGESTED_SCORE, reasons: fee.reasons, amountMatches: false, exact: false, changesAmount: false, others: linkRows(ranked, 3) }); continue; }
    // No rule placed it: Claude's pick, if it is still one of this line's candidates.
    const pick = aiPick(line, input.ai?.get(line.id), all);
    if (pick) result.set(line.id, { lineId: line.id, target: pick.target, score: SUGGESTED_SCORE, reasons: pick.reasons, amountMatches: pick.amountMatches, exact: false,
      changesAmount: pick.changesAmount, others: linkRows(ranked.filter((row) => row.target !== pick.target), 3), source: 'ai' });
  }
  return result;
}

/* ------------------------------------------------- several costs, one transaction */

/** At most this many costs are tried per transaction (the named first): C(14, 2..5) is 3.458 sets, quick on hundreds of lines. */
const SET_POOL = 14;
const SET_MAX = 5;

/**
 * One transfer for several open costs (2026-12-17: two invoices of one carrier, an invoice less a credit note): two to five
 * open costs of the line's party, or named in the mededeling by their reference or payment reference, that together are
 * exactly what is open on the line (± € 0,02). Only one such set, or the one set whose every cost the mededeling names;
 * otherwise none. Exact only when the mededeling names every cost. Credit notes lower the sum.
 */
export function costSet(line: BankStatementLine, openCosts: readonly { cost: CompanyCost; openEur: number }[]):
  { target: Extract<LinkTarget, { kind: 'costs-new' }>; reasons: string[]; exact: boolean } | null {
  const want = -cents(line.amountEur);
  if (!want || !openCosts.length) return null;
  const text = compact(`${line.reference ?? ''} ${line.counterparty ?? ''}`);
  const runs = digitRuns(line.reference);
  const named = (cost: CompanyCost): boolean => (!!cost.reference && compact(cost.reference).length > 3 && text.includes(compact(cost.reference)))
    || (() => { const ref = paymentReferenceDigits(cost.paymentReference); return !!ref && runs.some((run) => run.includes(ref)); })();
  const pool: { cost: CompanyCost; cents: number; named: boolean; party: boolean }[] = [];
  for (const row of openCosts) {
    const value = cents(row.openEur);
    if (!value || row.cost.id == null || row.cost.ticaSettlementId) continue;
    const isNamed = named(row.cost), party = partyMatches(row.cost.party, line) || (!!row.cost.party && normal(row.cost.party).trim().length > 3
      && normal(`${line.counterparty ?? ''} ${line.reference ?? ''}`).includes(normal(row.cost.party).trim()));
    if (isNamed || party) pool.push({ cost: row.cost, cents: value, named: isNamed, party });
  }
  if (pool.length < 2) return null;
  pool.sort((a, b) => Number(b.named) - Number(a.named) || (b.cost.date ?? '').localeCompare(a.cost.date ?? '') || (a.cost.id ?? 0) - (b.cost.id ?? 0));
  const tried = pool.slice(0, SET_POOL);
  const sets: number[][] = [];
  const pick: number[] = [];
  const walk = (from: number, sum: number): void => {
    if (sets.length > 20) return;
    if (pick.length >= 2 && Math.abs(sum - want) <= TOLERANCE_CENTS) sets.push([...pick]);
    if (pick.length === SET_MAX) return;
    for (let index = from; index < tried.length; index++) { pick.push(index); walk(index + 1, sum + tried[index].cents); pick.pop(); }
  };
  walk(0, 0);
  // A set with a credit note only, or whose costs all lower the sum, is no payment of costs.
  const real = sets.filter((set) => set.some((index) => Math.sign(tried[index].cents) === Math.sign(want)));
  const chosen = real.length === 1 ? real[0] : (() => { const all = real.filter((set) => set.every((index) => tried[index].named)); return all.length === 1 ? all[0] : null; })();
  if (!chosen) return null;
  const rows = chosen.map((index) => tried[index]);
  const parties = [...new Set(rows.map((row) => (row.cost.party ?? '').trim()).filter(Boolean))];
  const credits = rows.filter((row) => Math.sign(row.cents) !== Math.sign(want)).length, invoices = rows.length - credits;
  const what = credits ? `${invoices} ${invoices === 1 ? 'kost' : 'kosten'} en ${credits} ${credits === 1 ? 'creditnota' : 'creditnota’s'}` : `${rows.length} kosten`;
  const exact = rows.every((row) => row.named);
  return {
    target: { kind: 'costs-new', costIds: rows.map((row) => row.cost.id!), title: `${what}${parties.length === 1 ? ` van ${parties[0]}` : ''}, samen precies deze betaling`,
      openEur: Math.abs(rows.reduce((sum, row) => sum + row.cents, 0)) / 100, party: parties.length === 1 ? parties[0] : null,
      rows: rows.map((row) => ({ costId: row.cost.id!, title: row.cost.description?.trim() || row.cost.reference || `Kost #${row.cost.id}`, day: row.cost.date || null, openEur: row.cents / 100 })) },
    reasons: ['samen exact', ...(rows.every((row) => row.party) ? ['naam bekend'] : []), ...(exact ? ['nummers in mededeling'] : [])], exact,
  };
}

/* ---------------------------------------------------------------- Claude */

const AI_KIND: Readonly<Record<(LinkTarget | OdooBill)['kind'], BankAiKind>> = {
  'sales-new': 'SALES_INVOICE', 'sales-existing': 'SALES_RECEIPT', 'cost-new': 'COST', 'costs-new': 'COST', 'cost-existing': 'COST_PAYMENT',
  'term-new': 'CONTAINER_TERM', 'purchase-existing': 'CONTAINER_PAYMENT', 'odoo-bill': 'ODOO_BILL',
};
/** At most this many candidates per question (the server refuses more). */
const AI_CANDIDATES = 25;
/** A candidate's text as it goes out: no account or card number, one line, at most `length` characters. */
const cut = (text: string | null | undefined, length: number): string => maskNumbers(text ?? '').replace(/\s+/g, ' ').trim().slice(0, length).trim();

/** Who a candidate is: its own party, else the supplier of its container. */
function candidateParty(candidate: Candidate, input: SuggestionInput): string | null {
  if (candidate.party?.trim()) return candidate.party.trim();
  const target = candidate.target;
  const orderId = target.kind === 'term-new' || target.kind === 'purchase-existing' ? target.orderId : null;
  return orderId !== null ? input.supplierOf?.(orderId)?.trim() || null : null;
}

/**
 * What Claude is asked, newest line first: every open, nonzero line no rule could place (it has no suggestion at all)
 * that is no bank charge, with at most 25 of its candidates (see askable) by rule score, then by how often its
 * counterparty was linked to that party before. A line without a candidate is left out; so is a line `skip` names
 * (the caller's own reasons, before any candidate is built). The amounts go to the server only: it compares them
 * with the line and gives Claude a word.
 */
export function aiQuestions(input: SuggestionInput, suggestions: ReadonlyMap<number, LineSuggestion>,
  skip: (lineId: number) => boolean = () => false): { lineId: number; candidates: BankAiCandidate[] }[] {
  const linkedReceipts = new Set(input.lines.map((line) => line.salesPaymentId).filter((id): id is number => id != null));
  // The rest of a partly linked transaction (openPart's wholeEur) is never asked: the server compares with the whole transaction.
  const lines = input.lines.filter((line) => !allocatedLine(line) && line.wholeEur == null && !!line.amountEur && (!input.only || input.only.has(line.id)) && !suggestions.has(line.id)
    && !(line.amountEur > 0 && structuredReferenceIn(line.reference))
    && !feeLike(line) && !skip(line.id)).sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt) || b.id - a.id);
  if (!lines.length) return [];
  const history = linkHistory(input);
  const questions: { lineId: number; candidates: BankAiCandidate[] }[] = [];
  for (const line of lines) {
    const day = input.lineDay ? input.lineDay(line) : line.bookedAt.slice(0, 10);
    const rows = scoredCandidates(line, input, linkedReceipts, day, history).filter((row) => askable(line, row))
      .map((row) => { const party = candidateParty(row.candidate, input); return { row, party, earlier: history.earlier(line, party) }; })
      .sort((a, b) => b.row.score - a.row.score || b.earlier - a.earlier);
    const keys = new Set<string>();
    const candidates: BankAiCandidate[] = [];
    for (const { row, party, earlier } of rows) {
      const key = candidateKey(row.target);
      if (keys.has(key)) continue;
      keys.add(key);
      const date = row.candidate.day?.slice(0, 10) ?? '';
      const number = [...new Set([row.candidate.po, ...row.candidate.invoices, row.candidate.reference].map((text) => cut(text, 80)).filter(Boolean))].join(' ');
      candidates.push({ key, kind: AI_KIND[row.target.kind], title: cut(row.target.title, 120), party: cut(party, 120) || null, number: cut(number, 80) || null,
        amountEur: cents(row.candidate.amountEur) / 100, date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, earlier: Math.min(999, Math.max(0, earlier)) });
      if (candidates.length >= AI_CANDIDATES) break;
    }
    if (candidates.length) questions.push({ lineId: line.id, candidates });
  }
  return questions;
}

/* ---------------------------------------------------------------- search */

/**
 * A search term as an amount, or null: with a comma the dots are thousands
 * ('1.452,00'), more than one dot are thousands too ('1.452.000'), else the
 * dot is the decimal point ('1452.00'); '-12512' searches the amount.
 */
export function searchAmount(term: string): number | null {
  if (!/^-?[\d.,]+$/.test(term) || !/\d/.test(term)) return null;
  let text = term.replace(/^-/, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if ((text.match(/\./g) ?? []).length > 1) text = text.replace(/\./g, '');
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** Every whitespace-separated term must match the counterparty, the reference, the account label, a linked target or the amount (within € 0,005). */
export function bankSearchMatches(line: Pick<BankStatementLine, 'counterparty' | 'reference' | 'amountEur'>, query: string, extra: readonly (string | null | undefined)[] = []): boolean {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = normal([line.counterparty, line.reference, referenceSearchText(line.reference), ...extra].filter(Boolean).join(' '));
  return terms.every((term) => {
    const amount = searchAmount(term);
    if (amount !== null && Math.abs(Math.abs(line.amountEur) - amount) < 0.005) return true;
    return text.includes(normal(term));
  });
}

/** "In € x · Uit € y" of a selection: internal transfers left out (they say so). */
export function selectionTotals(lines: readonly Pick<BankStatementLine, 'amountEur' | 'classification'>[]): { inEur: number; outEur: number; netEur: number; internal: number } {
  let incoming = 0, outgoing = 0, internal = 0;
  for (const line of lines) {
    if (line.classification === 'INTERNAL_TRANSFER') { internal++; continue; }
    const value = cents(line.amountEur);
    if (value > 0) incoming += value; else outgoing -= value;
  }
  return { inEur: incoming / 100, outEur: outgoing / 100, netEur: (incoming - outgoing) / 100, internal };
}

/* ---------------------------------------------------------------- Boeken als */

/** A cancellation pairs two free, nonzero exact opposites, including the same account and distant dates. */
export function cancellationCandidates<T extends Pick<BankStatementLine, 'id' | 'amountEur' | 'allocated' | 'salesPaymentId' | 'classification'>>(
  line: T, lines: readonly T[], dayOf: (line: T) => string,
): T[] {
  if (!Number.isFinite(line.amountEur) || cents(line.amountEur) === 0 || allocatedLine(line)) return [];
  return lines.filter((other) => other.id !== line.id && !allocatedLine(other)
    && Number.isFinite(other.amountEur) && cents(other.amountEur) === -cents(line.amountEur))
    .sort((a, b) => Math.abs(days(dayOf(line), dayOf(a))) - Math.abs(days(dayOf(line), dayOf(b))) || a.id - b.id);
}

/** 'zelfde dag', '2 dagen later', '1 dag eerder': the other leg of a transfer seen from this line. */
export function legDistance(day: string, otherDay: string): string {
  const gap = days(day, otherDay);
  if (gap === 0) return 'zelfde dag';
  const n = Math.abs(gap);
  return `${n} ${n === 1 ? 'dag' : 'dagen'} ${gap > 0 ? 'later' : 'eerder'}`;
}

/**
 * "Andere kant" of an internal transfer: free lines on another active account
 * with the exact opposite amount within five days, nearest first.
 */
export function transferCandidates<T extends Pick<BankStatementLine, 'id' | 'account' | 'amountEur' | 'allocated' | 'salesPaymentId' | 'classification'>>(
  line: T, lines: readonly T[], dayOf: (line: T) => string, account: (key: string) => string, active: (key: string) => boolean,
): T[] {
  const own = account(line.account);
  const day = dayOf(line);
  return lines.filter((other) => other.id !== line.id && account(other.account) !== own && active(account(other.account)) && !allocatedLine(other)
    && cents(other.amountEur) === -cents(line.amountEur) && Math.abs(days(day, dayOf(other))) <= 5)
    .sort((a, b) => Math.abs(days(day, dayOf(a))) - Math.abs(days(day, dayOf(b))) || a.id - b.id);
}

/** A container Boeken als › Bankkosten › "Bij een container…" offers: non-concept, not archived. */
export interface FeeContainer { orderId: number; number: string; alias: string | null; supplier: string; }
/** With why it comes first: its supplier transfer near this line ('betaling 2 dagen eerder'), or the line's party. */
export interface RankedFeeContainer extends FeeContainer { near: string | null; party: boolean; }

/**
 * "Bij een container…" under Bankkosten: `first` (the containers of this
 * charge's own transfer, from the detail's Transactiekosten card) leads,
 * then the containers whose supplier payment sits on a bank line of the
 * same account within five days of this line (nearest first), then those of
 * the same counterparty (a line with it paid the container, or the bank
 * text names the supplier), then the rest by PO number, newest first.
 */
export function feeContainers(line: BankStatementLine, containers: readonly FeeContainer[], lines: readonly BankStatementLine[], payments: readonly PurchasePaymentRow[],
  dayOf: (line: BankStatementLine) => string, account: (key: string) => string = (key) => key, first: readonly number[] = []): RankedFeeContainer[] {
  const lead = (orderId: number): number => { const index = first.indexOf(orderId); return index < 0 ? Infinity : index; };
  const near = new Map(nearSupplierTransfers(line, lines, payments, dayOf, account, 5).map((row, index) => [row.orderId, { ...row, index }]));
  const party = compact(line.counterparty);
  const text = compact(`${line.counterparty ?? ''} ${line.reference ?? ''}`);
  const byId = new Map(lines.map((other) => [other.id, other]));
  const sameParty = new Set(party.length > 3 ? payments.filter((payment) => {
    const other = payment.bankStatementLineId != null ? byId.get(payment.bankStatementLineId) : undefined;
    return !!other && other.id !== line.id && compact(other.counterparty) === party;
  }).map((payment) => payment.orderId) : []);
  const gapText = (gap: number): string => gap === 0 ? 'betaling zelfde dag' : `betaling ${gap} ${gap === 1 ? 'dag' : 'dagen'} ernaast`;
  return containers.map((container) => {
    const close = near.get(container.orderId);
    const supplier = compact(container.supplier);
    return { ...container, near: first.includes(container.orderId) ? 'bij de overschrijving' : close ? gapText(close.days) : null,
      party: sameParty.has(container.orderId) || (supplier.length > 3 && text.includes(supplier)) };
  }).sort((a, b) => lead(a.orderId) - lead(b.orderId) || (near.get(a.orderId)?.index ?? Infinity) - (near.get(b.orderId)?.index ?? Infinity) || Number(b.party) - Number(a.party)
    || b.number.localeCompare(a.number, 'nl', { numeric: true }));
}

/** The picker's search: every word in the PO number, the alias or the supplier. */
export function filterFeeContainers<T extends FeeContainer>(rows: readonly T[], query: string): T[] {
  const words = normal(query).split(/\s+/).filter(Boolean);
  return rows.filter((row) => words.every((word) => normal(`${row.number} ${row.alias ?? ''} ${row.supplier}`).includes(word)));
}

const quarterIndex = (day: string): number => Number(day.slice(0, 4)) * 4 + Math.floor((Number(day.slice(5, 7)) - 1) / 3);
const quarterKey = (index: number): string => `${Math.floor(index / 4)}-Q${index % 4 + 1}`;

/**
 * The VAT quarters to choose from: today's and the four before it ('2026-Q4'
 * … '2025-Q4'), newest first; the default is the quarter before the line's
 * own (a return is paid in the quarter after it).
 */
export function vatPeriods(today: string, lineDay: string): { options: string[]; preferred: string } {
  const current = quarterIndex(today);
  const options = [0, 1, 2, 3, 4].map((back) => quarterKey(current - back));
  const preferred = quarterKey(quarterIndex(lineDay) - 1);
  return { options: options.includes(preferred) ? options : [...options, preferred], preferred };
}

/** 'Btw-kwartaal Q3 2026' of '2026-Q3'. */
export function vatPeriodLabel(period: string | null | undefined): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(period ?? '');
  return match ? `Btw-kwartaal Q${match[2]} ${match[1]}` : '';
}
