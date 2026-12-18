import type { BankAiSignal } from '../../core/api/bank-ai-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import type { LinkTarget } from './bank-change-preview';
import type { ContainerFee, CostPattern, SuggestionInput } from './bank-suggestions';

/*
 * The matching helpers of bank-suggestions.ts for names, Peppol/Odoo bills
 * and Claude (2026-12-08): a party name as words without its legal form, so
 * "Verhoeven BV" is found in "Bloemenhandel Frans Verhoeven B.V." and a name
 * the bank cut off still counts; an incoming Odoo bill as a candidate (it is
 * no link target: "Registreren en koppelen" on Peppol / Odoo takes it); the
 * key a candidate carries to the server and back, its words without account
 * or card numbers; and what earlier links of the same counterparty say. Pure,
 * with type imports only.
 */

/**
 * An incoming supplier e-invoice that waits in Odoo ("Nieuw in Odoo"): a candidate for a line in its direction (an
 * invoice for money out, a credit note for money in). It is never linked from the list: the transaction opens on
 * Peppol / Odoo with it chosen, and the existing "Registreren en koppelen" registers and links it.
 */
export interface OdooBill { kind: 'odoo-bill'; moveId: number; title: string; amountEur: number; credit: boolean; party: string | null; number: string | null; day: string | null }

/** A target the list and the exact sheet may link with FinanceState.linkLine: never a cost pattern, a container's Transactiekosten or an Odoo bill. */
export function isLinkTarget(target: LinkTarget | CostPattern | ContainerFee | OdooBill): target is LinkTarget {
  return target.kind !== 'cost-pattern' && target.kind !== 'container-fee' && target.kind !== 'odoo-bill';
}

/** The key a candidate carries to the server and back (BankAiCandidate.key); a container term's is its payable key ('container:…'). */
export function candidateKey(target: LinkTarget | OdooBill): string {
  switch (target.kind) {
    case 'cost-new': return `cost:${target.costId}`;
    case 'costs-new': return `costs:${target.costIds.join(',')}`;
    case 'cost-existing': return `costpay:${target.costPaymentId}`;
    case 'sales-new': return `sales:${target.salesOrderId}`;
    case 'sales-existing': return `salespay:${target.paymentId}`;
    case 'term-new': return target.payable.key;
    case 'purchase-existing': return `purchase:${target.paymentId}`;
    case 'odoo-bill': return `odoo:${target.moveId}`;
  }
}

/* An IBAN as bank-text.ts reads it (here in any case: a typed one may be lower case), a masked card number ('5559 20XX XXXX 3069') and a BIC. */
const IBAN = /\b[A-Z]{2}\d{2} ?[A-Z0-9]{4}(?: ?\d{4}){1,6}(?: ?\d{1,3})?\b/gi;
const CARD = /\b\d{4} \d{2}XX XXXX \d{4}\b/g;
const BIC = /\bBIC:?\s*[A-Z0-9]{8,11}\b/g;

/**
 * A candidate's own words without account or card numbers (an IBAN typed in a cost description): no account or card
 * number goes to Claude, also not from a document. The server masks the bank line's own text.
 */
export function maskNumbers(text: string): string {
  return text.replace(CARD, '[kaart]').replace(BIC, ' ').replace(IBAN, '[rekening]');
}

/** The pills of a pick by Claude, after 'AI': what decided it. Fixed words; nothing Claude writes reaches the screen. */
export const AI_SIGNAL_WORDS: Readonly<Record<BankAiSignal, string>> = {
  NAME: 'naam lijkt op', NUMBER: 'nummer lijkt op', TEXT: 'omschrijving past', HISTORY: 'zoals eerder',
};

/** Legal forms a bank adds or drops ('Verhoeven BV' and 'Verhoeven B.V.' are one name). */
const LEGAL_FORMS: ReadonlySet<string> = new Set(['bv', 'bvba', 'nv', 'sa', 'sas', 'srl', 'sprl', 'sarl', 'gmbh', 'ag', 'ltd', 'limited', 'lda', 'co', 'inc', 'llc', 'plc',
  'vof', 'cv', 'ua', 'vzw', 'aps']);
const normal = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A name as words: without accents, lower case, dots removed, every other sign a space, the legal forms left out. */
export function partyWords(text: string | null | undefined): string[] {
  return normal(text).replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').split(' ').filter((word) => !!word && !LEGAL_FORMS.has(word));
}

/* Every candidate of an open line asks for the line's words: worked out once per line text, and once per party name. */
const lineWords = new WeakMap<object, { counterparty: string | null; reference: string | null; hay: string; bank: string }>();
const partyKeys = new Map<string, string>();

function wordsOfLine(line: Pick<BankStatementLine, 'counterparty' | 'reference'>): { hay: string; bank: string } {
  const known = lineWords.get(line);
  if (known && known.counterparty === line.counterparty && known.reference === line.reference) return known;
  const words = { counterparty: line.counterparty, reference: line.reference,
    hay: ` ${partyWords(`${line.counterparty ?? ''} ${line.reference ?? ''}`).join(' ')} `, bank: partyWords(line.counterparty).join(' ') };
  lineWords.set(line, words);
  return words;
}

function partyKey(party: string): string {
  let key = partyKeys.get(party);
  if (key === undefined) {
    if (partyKeys.size > 5000) partyKeys.clear();
    key = partyWords(party).join(' ');
    partyKeys.set(party, key);
  }
  return key;
}

/**
 * The party stands in the bank text: its words as whole words in the counterparty and the reference ("Verhoeven BV" in
 * "Bloemenhandel Frans Verhoeven B.V."), or the bank cut the name off (a counterparty of 20 characters or more that is
 * the start of the party's name). Never for a name of three characters or less.
 */
export function partyMatches(party: string | null | undefined, line: Pick<BankStatementLine, 'counterparty' | 'reference'>): boolean {
  const key = party ? partyKey(party) : '';
  if (key.length <= 3) return false;
  const words = wordsOfLine(line);
  if (words.hay.includes(` ${key} `)) return true;
  return words.bank.length >= 20 && words.bank.length < key.length && key.startsWith(words.bank);
}

/** What earlier links of the same counterparty say about a line. */
export interface LinkHistory {
  /** Another line of this counterparty paid a container: no Peppol bill is proposed for it (its bills are container costs). */
  paidContainer(line: BankStatementLine): boolean;
  /** How many other lines of this counterparty were linked to this party (container supplier, customer, cost party). */
  earlier(line: BankStatementLine, party: string | null | undefined): number;
}

/**
 * The history of the lines handed in, by counterparty (its words without legal form, four characters or more): the
 * lines that pay a container (a purchase payment that is no credit offset), and per party the lines linked to it
 * through a purchase payment (the container's supplier), a sales receipt (the invoice's customer) or a cost payment
 * (the cost's party). Parties are compared without accents and case.
 */
export function linkHistory(input: SuggestionInput): LinkHistory {
  const keys = new Map<number, string | null>();
  const keyOf = (line: BankStatementLine): string | null => {
    let key = keys.get(line.id);
    if (key === undefined) {
      const words = partyWords(line.counterparty).join(' ');
      key = words.length >= 4 ? words : null;
      keys.set(line.id, key);
    }
    return key;
  };
  const byId = new Map(input.lines.map((line) => [line.id, line]));
  const containers = new Map<string, Set<number>>();
  const parties = new Map<string, Map<string, Set<number>>>();
  const note = (lineId: number | null | undefined, party: string | null | undefined, container = false): void => {
    const line = lineId != null ? byId.get(lineId) : undefined;
    const key = line ? keyOf(line) : null;
    if (!line || !key) return;
    if (container) containers.set(key, (containers.get(key) ?? new Set<number>()).add(line.id));
    const name = normal(party).trim();
    if (!name) return;
    const named = parties.get(key) ?? new Map<string, Set<number>>();
    named.set(name, (named.get(name) ?? new Set<number>()).add(line.id));
    parties.set(key, named);
  };
  for (const payment of input.purchasePayments) {
    if (payment.bankStatementLineId != null && !payment.creditOffset) note(payment.bankStatementLineId, input.supplierOf?.(payment.orderId), true);
  }
  const sales = new Map(input.sales.map((view) => [view.order.id, view]));
  for (const line of input.lines) {
    const view = line.salesOrderId != null ? sales.get(line.salesOrderId) : undefined;
    if (view) note(line.id, input.customerName(view.order.customerId));
  }
  for (const linked of input.costPaymentsLinkedLines) note(linked.lineId, linked.party);
  return {
    paidContainer: (line) => {
      const key = keyOf(line);
      return !!key && [...(containers.get(key) ?? [])].some((id) => id !== line.id);
    },
    earlier: (line, party) => {
      const key = keyOf(line), name = normal(party).trim();
      const ids = key && name ? parties.get(key)?.get(name) : undefined;
      return ids ? ids.size - (ids.has(line.id) ? 1 : 0) : 0;
    },
  };
}
