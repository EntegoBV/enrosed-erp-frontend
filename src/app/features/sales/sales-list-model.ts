/*
 * The Verkoop list (Overzicht-rust, 2026-12-10): four tabs, rows flat inside
 * status sections with the customer as the row title, summary tiles instead
 * of chips. The money reads the receivable the component hands in (finance's
 * invoiceReceivable), so the list never disagrees with Kosten & bank. Pure:
 * type-only imports.
 */
import type { SalesOrder, SalesOrderView } from '../../core/api/models';
import type { SalesContainerGroup, SalesContainerStatus, SalesListEntry, SalesSplitGroup } from './sales-list-groups';

export type SalesTab = 'OFFERTE' | 'FACTUUR' | 'PARTNER' | 'ARCHIEF';
/** Within Facturen: everything, only invoices, or only credit notes. */
export type SalesDocsFilter = 'all' | 'f' | 'cn';

/**
 * The tab an address asks for. Old links keep working: scope=PARTNER (any tab but Archief) is Partners,
 * scope ALL/STANDARD with tab=FACTUUR is Facturen; lower-case and plural words are read too.
 */
export function tabOfAddress(tab: string | null, scope: string | null): SalesTab | null {
  const raw = (tab ?? '').trim().toUpperCase();
  const word = ({ OFFERTES: 'OFFERTE', FACTUREN: 'FACTUUR', PARTNERS: 'PARTNER' } as Record<string, string>)[raw] ?? raw;
  if (word === 'ARCHIEF') return 'ARCHIEF';
  if (word === 'PARTNER' || (scope ?? '').toUpperCase() === 'PARTNER') return 'PARTNER';
  return word === 'FACTUUR' || word === 'OFFERTE' ? word : null;
}

/** What finance knows of a document's money (invoiceReceivable): the list reads only these. */
export interface ListReceivable { receivedEur: number; remainingEur: number; creditEur: number }

/** Statuses that take a document out of every sum; CONCEPT is not issued yet. */
const CLOSED = new Set(['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN']);

const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value) ? value as number : 0) * 100);

function docTypeOf(order: Pick<SalesOrder, 'docType'>): string {
  return order.docType ?? 'OFFERTE';
}

function day(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

/** '1 offerte', '3 offertes'. */
export function countText(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Euros as the eur pipe writes them ('€ 2.480,15'). */
export function euro(value: number, decimals = 2): string {
  return new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: decimals, minimumFractionDigits: decimals })
    .format(Number.isFinite(value) ? value : 0);
}

/** Keep the old public names but use the same figure in the register and the dossier. */
export function wholeEuro(value: number): string {
  return euro(value);
}

/**
 * An amount on a phone trail: whole euros, as Inkoop's trails and the
 * document totals read; under one euro it keeps its cents, so a small rest
 * never reads '€ 0 open'.
 */
export function trailEuro(value: number): string {
  const amount = cents(value);
  return euro(amount / 100, amount !== 0 && Math.abs(amount) < 100 ? 2 : 0);
}

/** The trail gave up cents on this amount: the exact figure belongs in the menu's hint. */
export function roundedAway(value: number): boolean {
  const amount = cents(value);
  return Math.abs(amount) >= 100 && amount % 100 !== 0;
}

/** Lowercase without accents: 'Café' finds 'cafe'. */
export function foldText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('nl-BE').trim();
}

/** The search: every word of the query must occur in the document's text (customer, numbers, container). */
export function matchesWords(haystack: string, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = foldText(haystack);
  return words.every((word) => text.includes(word));
}

/** An issued invoice past its due date (today is 'YYYY-MM-DD'). */
export function invoiceOverdue(order: Pick<SalesOrder, 'docType' | 'status' | 'invoiceDueDate'>, today: string): boolean {
  return docTypeOf(order) === 'FACTUUR' && (order.status === 'VERZONDEN' || order.status === 'UITGEREIKT')
    && !!order.invoiceDueDate && order.invoiceDueDate < today;
}

/**
 * What a set of documents still holds. open: to receive on issued invoices;
 * overdue: the part of it past the due date; tegoed: open credit on issued
 * credit notes; offer: live offers not invoiced yet, excl. btw.
 */
export interface ListMoney {
  openEur: number;
  overdueEur: number;
  overdueCount: number;
  tegoedEur: number;
  offerEur: number;
}

export function listMoney(rows: readonly SalesOrderView[], receivableOf: (row: SalesOrderView) => ListReceivable, today: string): ListMoney {
  let open = 0, overdue = 0, overdueCount = 0, tegoed = 0, offer = 0;
  for (const row of rows) {
    const order = row.order;
    const type = docTypeOf(order);
    if (CLOSED.has(order.status)) continue;
    if (type === 'OFFERTE') {
      if (!row.invoicedAsId && !row.invoicedAs) offer += cents(row.priced?.totals?.total);
      continue;
    }
    if (order.status === 'CONCEPT') continue;
    const money = receivableOf(row);
    if (type === 'CREDITNOTA') { tegoed += cents(money.creditEur); continue; }
    const remaining = cents(money.remainingEur);
    open += remaining;
    if (remaining > 0 && invoiceOverdue(order, today)) { overdue += remaining; overdueCount++; }
  }
  return { openEur: open / 100, overdueEur: overdue / 100, overdueCount, tegoedEur: tegoed / 100, offerEur: offer / 100 };
}

/** The documents an entry stands for. */
export function entryRows(entry: SalesListEntry): readonly SalesOrderView[] {
  return entry.kind === 'DOCUMENT' ? [entry.row] : entry.rows;
}

/* ---- status sections (Overzicht-rust) ------------------------------------------------------------------------- */

export type SectionKey = 'ACTIE' | 'WEBSITE' | 'CONCEPT' | 'VERSTUURD' | 'GEACCEPTEERD' | 'AFGESLOTEN'
  | 'VERVALLEN' | 'OPEN' | 'CREDIT' | 'BETAALD' | 'GEANNULEERD'
  | 'CONTAINERS' | 'LOSSE' | 'A_OFFERTES' | 'A_FACTUREN' | 'A_PARTNERS';

/** Each tab's sections in their order; a section shows only when it has rows. */
export const TAB_SECTIONS: Record<SalesTab, readonly { key: SectionKey; label: string }[]> = {
  OFFERTE: [{ key: 'ACTIE', label: 'Actie vereist' }, { key: 'WEBSITE', label: 'Websitebestellingen' }, { key: 'CONCEPT', label: 'Concept' },
    { key: 'VERSTUURD', label: 'Verstuurd' }, { key: 'GEACCEPTEERD', label: 'Geaccepteerd' }, { key: 'AFGESLOTEN', label: 'Afgesloten' }],
  FACTUUR: [{ key: 'VERVALLEN', label: 'Vervallen' }, { key: 'OPEN', label: 'Nog te ontvangen' }, { key: 'CONCEPT', label: 'Concept' },
    { key: 'CREDIT', label: 'Creditnota’s' }, { key: 'BETAALD', label: 'Betaald' }, { key: 'GEANNULEERD', label: 'Geannuleerd' }],
  PARTNER: [{ key: 'CONTAINERS', label: 'Containers' }, { key: 'LOSSE', label: 'Losse documenten' }],
  ARCHIEF: [{ key: 'A_OFFERTES', label: 'Offertes' }, { key: 'A_FACTUREN', label: 'Facturen' }, { key: 'A_PARTNERS', label: 'Partners' }],
};

/** What the component knows of a row beyond the document: the amber line, the website queue, the partner purpose. */
export interface SectionFacts { needsAction: boolean; website: boolean; partner: boolean }

/** Where a quote stands; the first that applies wins. */
export function offerSection(order: Pick<SalesOrder, 'status'>, facts: Pick<SectionFacts, 'needsAction' | 'website'>): SectionKey {
  if (facts.needsAction) return 'ACTIE';
  if (facts.website) return 'WEBSITE';
  switch (order.status) {
    case 'CONCEPT': return 'CONCEPT';
    case 'VERZONDEN': case 'UITGEREIKT': case 'BEKEKEN': case 'WIJZIGING_GEVRAAGD': return 'VERSTUURD';
    case 'GEACCEPTEERD': case 'BETAALD': return 'GEACCEPTEERD';
    default: return 'AFGESLOTEN';
  }
}

/** Where an invoice or credit note stands: overdue, open, concept, credit notes, settled, cancelled. */
export function invoiceSection(order: Pick<SalesOrder, 'docType' | 'status'>, pay: Pick<PaymentCell, 'state' | 'overdue'>): SectionKey {
  if (order.status === 'CONCEPT') return 'CONCEPT';
  if (docTypeOf(order) === 'CREDITNOTA') return 'CREDIT';
  if (CLOSED.has(order.status)) return 'GEANNULEERD';
  if (pay.state === 'open') return pay.overdue ? 'VERVALLEN' : 'OPEN';
  return 'BETAALD';
}

/** The archive by kind of document. */
export function archiveSection(order: Pick<SalesOrder, 'docType'>, partner: boolean): SectionKey {
  return partner ? 'A_PARTNERS' : docTypeOf(order) === 'OFFERTE' ? 'A_OFFERTES' : 'A_FACTUREN';
}

/** A section: 'Vervallen · 3' on the left, its money on the right; folded by default when it is history. */
export interface SalesSection {
  key: SectionKey;
  label: string;
  entries: SalesListEntry[];
  /** Documents in the section, the members of a container or split order included. */
  count: number;
  /** The section's sum: what is open on the open sections, else the total; null when it says nothing. */
  money: { text: string; warn: boolean; hint: string } | null;
  foldByDefault: boolean;
}

/** Newest first: the document date, then the id (a later document of the same day). */
export function newestFirst(a: SalesOrderView, b: SalesOrderView): number {
  const left = a.order.orderDate ?? '', right = b.order.orderDate ?? '';
  return left !== right ? (left < right ? 1 : -1) : b.order.id - a.order.id;
}

function newestOf(rows: readonly SalesOrderView[]): SalesOrderView | null {
  return rows.reduce<SalesOrderView | null>((best, row) => (!best || newestFirst(row, best) < 0 ? row : best), null);
}

/** A credit note's total counts against the sum. */
const signedTotal = (row: SalesOrderView): number => (docTypeOf(row.order) === 'CREDITNOTA' ? -1 : 1) * (row.priced?.totals?.total ?? 0);

function sectionMoney(tab: SalesTab, key: SectionKey, rows: readonly SalesOrderView[],
  receivableOf: (row: SalesOrderView) => ListReceivable, today: string): SalesSection['money'] {
  if (tab === 'ARCHIEF' || key === 'AFGESLOTEN' || key === 'GEANNULEERD') return null;
  const money = listMoney(rows, receivableOf, today);
  if (key === 'VERVALLEN' || key === 'OPEN' || ((key === 'CONTAINERS' || key === 'LOSSE') && money.openEur > 0)) {
    return money.openEur > 0 ? { text: `${wholeEuro(money.openEur)} open`, warn: money.overdueEur > 0, hint: 'Nog te ontvangen, incl. btw' } : null;
  }
  if (key === 'CREDIT') return money.tegoedEur > 0 ? { text: `${wholeEuro(money.tegoedEur)} tegoed`, warn: false, hint: 'Open tegoed, incl. btw' } : null;
  const total = rows.filter((row) => !CLOSED.has(row.order.status)).reduce((sum, row) => sum + cents(signedTotal(row)), 0) / 100;
  return total !== 0 ? { text: total < 0 ? `− ${wholeEuro(-total)}` : wholeEuro(total), warn: false, hint: 'Totaal excl. btw' } : null;
}

/**
 * The grouped, filtered list (newest first) cut into the tab's sections. A container or split order goes where its
 * most pressing member goes. On Partners the containers with money open lead, then the newest.
 */
export function buildSections(tab: SalesTab, entries: readonly SalesListEntry[], sectionOf: (row: SalesOrderView) => SectionKey,
  receivableOf: (row: SalesOrderView) => ListReceivable, today: string): SalesSection[] {
  const order = TAB_SECTIONS[tab];
  const rank = new Map(order.map((section, index) => [section.key, index]));
  const buckets = new Map<SectionKey, SalesListEntry[]>();
  for (const entry of entries) {
    const key = tab === 'PARTNER' ? (entry.kind === 'PARTNER_CONTAINER' ? 'CONTAINERS' : 'LOSSE')
      : entryRows(entry).map(sectionOf).reduce((best, key) => ((rank.get(key) ?? 99) < (rank.get(best) ?? 99) ? key : best));
    const bucket = buckets.get(key) ?? [];
    bucket.push(entry);
    buckets.set(key, bucket);
  }
  const containers = buckets.get('CONTAINERS');
  if (containers) {
    const openOf = (entry: SalesListEntry): boolean => listMoney(entryRows(entry), receivableOf, today).openEur > 0;
    containers.sort((a, b) => Number(openOf(b)) - Number(openOf(a))
      || newestFirst(newestOf(entryRows(a))!, newestOf(entryRows(b))!));
  }
  const sections: SalesSection[] = [];
  for (const { key, label } of order) {
    const bucket = buckets.get(key);
    if (!bucket?.length) continue;
    const rows = bucket.flatMap((entry) => [...entryRows(entry)]);
    sections.push({ key, label, entries: bucket, count: tab === 'PARTNER' && key === 'CONTAINERS' ? bucket.length : rows.length,
      money: sectionMoney(tab, key, rows, receivableOf, today),
      foldByDefault: key === 'AFGESLOTEN' || key === 'GEANNULEERD' || (key === 'BETAALD' && rows.length > 5) || (tab === 'ARCHIEF' && sections.length > 0) });
  }
  return sections;
}

/** The tab's own word for a document kind: on Offertes none, on Facturen only when it is not a plain invoice. */
export function shortKind(tab: SalesTab, kind: string): string {
  const word = kind.startsWith('Creditnota') ? 'Creditnota' : kind === 'Voorschotfactuur' ? 'Voorschot' : kind === 'Verkoopfactuur' ? 'Factuur' : kind;
  if (tab === 'OFFERTE') return kind === 'Offerte' ? '' : word;
  if (tab === 'FACTUUR') return word === 'Factuur' ? '' : word;
  return word;
}

/** '11/11' this year, '11/11/25' before. */
export function shortDay(value: string | null | undefined, today: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!match) return '';
  return match[1] === today.slice(0, 4) ? `${match[3]}/${match[2]}` : `${match[3]}/${match[2]}/${match[1].slice(2)}`;
}

/** A server text with amounts in it: the euro sign never wraps away from its figure. */
export function keepEuro(text: string): string {
  return text.replace(/€ (?=[\d−-])/g, '€\u00a0');
}

/**
 * The one fact under the status pill: the first that carries a tone (a website state, a delivery, 'vervalt' past
 * due), else the first; the others go to the cell's tooltip.
 */
export function statusLine(parts: readonly LinePart[]): { shown: LinePart | null; rest: string | null } {
  const shown = parts.find((part) => !!part.cls) ?? parts[0] ?? null;
  const rest = parts.filter((part) => part !== shown).map((part) => part.text);
  return { shown, rest: rest.length ? rest.join(' · ') : null };
}

/**
 * A partner container in one pill: Concept while a member is not issued, then Open (Vervallen once past due),
 * a credit note's tegoed, else what its members say together (containerPill). title: every member status.
 */
export function containerOnePill(entry: SalesContainerGroup, receivableOf: (row: SalesOrderView) => ListReceivable, today: string):
  { label: string; cls: string; title: string } | null {
  const money = listMoney(entry.rows, receivableOf, today);
  const title = entry.summary.statuses.map((status) => `${status.count} ${status.label.toLocaleLowerCase('nl-BE')}${status.inactive ? ' (buiten totaal)' : ''}`).join(', ');
  const pill = entry.summary.draftCount > 0 ? { label: 'Concept', cls: 'neutral' }
    : money.openEur > 0 ? (money.overdueCount > 0 ? { label: 'Vervallen', cls: 'danger' } : { label: 'Open', cls: 'rose' })
    : money.tegoedEur > 0 ? { label: 'Tegoed open', cls: 'gold' }
    : containerPill(entry.summary.statuses);
  return pill ? { ...pill, title } : null;
}

/** A status class of quote-status (statusOf, the web and delivery pills) as a kit tone. */
export function salesTone(cls: string | null | undefined): string {
  switch (cls) {
    case 'ok': return 'tone-ok';
    case 'danger': return 'tone-danger';
    case 'gold': return 'tone-amber';
    case 'rose': return 'tone-accent';
    case 'blue': return 'tone-blue';
    case 'warn': return 'tone-warn';
    case 'credit': return 'tone-plum';
    default: return 'tone-grey';
  }
}

/** One fact on the line under the status pill; cls is a status class ('' = plain muted text). */
export interface LinePart { text: string; cls: string }
/** What a task never pushes out of a row: a day that has passed, an order the customer changed or cancelled. */
export function alwaysShown(part: LinePart | null): boolean { return !!part && (part.cls === 'danger' || part.text.toLowerCase().includes('gewijzigd')); }

/** What the status line knows of a row; the component reads it from the row and the quote-status helpers. */
export interface StatusFacts {
  order: Pick<SalesOrder, 'docType' | 'status' | 'validUntil' | 'invoiceDueDate'>;
  /** A quote that has its invoice. */
  invoiced: boolean;
  /** Past the last day a quote is valid. */
  expired: boolean;
  remainingEur: number;
  overdue: boolean;
  webOrder: boolean;
  /** webOrderListPill: where a website order stands between the customer and us. */
  webPill: { label: string; cls: string } | null;
  websiteRequest: boolean;
  /** fulfillmentStatusOf with its part: 'Deel 2 · Wacht op voorraad'. */
  delivery: { part: number | null; label: string; cls: string } | null;
  /** Shipped without a split delivery. */
  shipped: boolean;
  unavailable: number;
}

/**
 * The status line: 'geldig tot' on a sent offer and 'vervalt' on an issued
 * invoice with money open ('verliep' and 'verviel', in danger, once past), the
 * website facts, the delivery and what is not available.
 */
export function statusParts(facts: StatusFacts): LinePart[] {
  const parts: LinePart[] = [];
  const { order } = facts;
  const type = docTypeOf(order);
  const valid = day(order.validUntil);
  if (type === 'OFFERTE' && !facts.invoiced && (order.status === 'VERZONDEN' || order.status === 'BEKEKEN') && valid) {
    parts.push({ text: `${facts.expired ? 'verliep' : 'geldig tot'} ${valid}`, cls: facts.expired ? 'danger' : '' });
  }
  const due = day(order.invoiceDueDate);
  if (type === 'FACTUUR' && due && facts.remainingEur > 0 && ['VERZONDEN', 'UITGEREIKT', 'BEKEKEN'].includes(order.status)) {
    parts.push({ text: `${facts.overdue ? 'verviel' : 'vervalt'} ${due}`, cls: facts.overdue ? 'danger' : '' });
  }
  if (facts.webOrder) {
    parts.push({ text: 'Websitebestelling', cls: '' });
    if (facts.webPill) parts.push({ text: facts.webPill.label, cls: facts.webPill.cls });
  } else if (facts.websiteRequest) {
    parts.push({ text: 'Websiteaanvraag', cls: '' });
  }
  if (facts.delivery) parts.push({ text: `${facts.delivery.part ? `Deel ${facts.delivery.part} · ` : ''}${facts.delivery.label}`, cls: facts.delivery.cls });
  if (facts.shipped) parts.push({ text: 'Bestelling verzonden', cls: 'ok' });
  if (facts.unavailable > 0) parts.push({ text: `${countText(facts.unavailable, 'product', 'producten')} niet beschikbaar`, cls: 'gold' });
  return parts;
}

/**
 * A row's Betaling cell. none: no money (an offer, a cancelled invoice);
 * concept: not issued yet; open: something to receive; settled: nothing
 * open; credit: a credit note (its own tegoed line).
 */
export interface PaymentCell {
  state: 'none' | 'concept' | 'open' | 'settled' | 'credit';
  openEur: number;
  receivedEur: number;
  overdue: boolean;
}

export function paymentCell(order: Pick<SalesOrder, 'docType' | 'status'>, money: Pick<ListReceivable, 'receivedEur' | 'remainingEur'>, overdue: boolean): PaymentCell {
  const type = docTypeOf(order);
  const none = (state: PaymentCell['state']): PaymentCell => ({ state, openEur: 0, receivedEur: 0, overdue: false });
  if (type === 'OFFERTE') return none('none');
  if (order.status === 'CONCEPT') return none('concept');
  if (type === 'CREDITNOTA') return none('credit');
  if (CLOSED.has(order.status)) return none('none');
  const openEur = cents(money.remainingEur) / 100, receivedEur = cents(money.receivedEur) / 100;
  return openEur > 0 ? { state: 'open', openEur, receivedEur, overdue } : { state: 'settled', openEur: 0, receivedEur, overdue: false };
}

/**
 * The phone row's one line under the total: '€ x open' (warn once overdue), else '€ x tegoed' while a credit note
 * still holds one, else the status pill. unshown: the status facts the row leaves to the menu's Openen hint.
 */
export interface PhoneLines {
  trail: { kind: 'open' | 'credit' | 'pill'; text: string; overdue: boolean };
  unshown: string[];
}

/** tegoedEur: what a credit note still holds (null on any other document). */
export function phoneLines(parts: readonly LinePart[], pay: Pick<PaymentCell, 'state' | 'overdue' | 'openEur'>, tegoedEur: number | null): PhoneLines {
  const unshown = parts.map((part) => part.text);
  if (pay.state === 'open') return { trail: { kind: 'open', text: `${trailEuro(pay.openEur)} open`, overdue: pay.overdue }, unshown };
  if (pay.state === 'credit' && cents(tegoedEur) > 0) return { trail: { kind: 'credit', text: `${trailEuro(tegoedEur!)} tegoed`, overdue: false }, unshown };
  return { trail: { kind: 'pill', text: '', overdue: false }, unshown };
}

/* ---- the phone's partner-container and split-order heads (2026-10-20) ------------------------------------------ */

/** Member pills that leave nothing to do with the money. */
const SETTLED = new Set(['Betaald', 'Afgehandeld', 'Gecrediteerd']);

/**
 * A head cell with a document's anatomy. sub: 'Partnercontainer · 2 facturen'
 * or 'Gesplitste order · 2 delen · 240 stuks'; total: trail euros, signed;
 * status: the one thing beside it, what is open, a tegoed or one pill;
 * attention: the amber line as a document cell reads it, every task of the
 * members in the badge and each reason once.
 */
export interface PhoneHead {
  sub: string;
  total: string;
  /** open: '€ x open', warn once overdue; tegoed: '€ x tegoed' (a credit note's trail line); pill: the label, cls its status class. */
  status: { kind: 'open' | 'tegoed' | 'pill'; text: string; cls: string; overdue: boolean } | null;
  attention: { count: number; text: string } | null;
}

/** '− € 991' for a negative sum, as a credit note's total reads. */
function signedTrail(value: number): string {
  return cents(value) < 0 ? `− ${trailEuro(-value)}` : trailEuro(value);
}

/** The exact figure with the same sign: '− € 6.374,71', never '€ -6.374,71'. */
function signedEuro(value: number): string {
  return cents(value) < 0 ? `− ${euro(-value)}` : euro(value);
}

/** '2 Betaling opvolgen · Tegoed af te handelen': two tasks, both named; three overdue invoices read '3 Betaling opvolgen'. */
function headAttention(rows: readonly SalesOrderView[], reasonsOf: (row: SalesOrderView) => readonly string[]): PhoneHead['attention'] {
  const reasons = rows.flatMap((row) => [...reasonsOf(row)]);
  return reasons.length ? { count: reasons.length, text: [...new Set(reasons)].join(' · ') } : null;
}

/**
 * The members in one pill: all settled with something paid 'Betaald', any
 * concept 'Concept', else the most frequent status; a tie goes to what still
 * asks for something, then to list order. Cancelled members count only when
 * nothing else is left.
 */
export function containerPill(statuses: readonly SalesContainerStatus[]): { label: string; cls: string } | null {
  const live = statuses.filter((status) => !status.inactive);
  const pool = live.length ? live : statuses;
  if (!pool.length) return null;
  if (pool.every((status) => SETTLED.has(status.label)) && pool.some((status) => status.label === 'Betaald')) return { label: 'Betaald', cls: 'ok' };
  const concept = pool.find((status) => status.concept);
  if (concept) return { label: concept.label, cls: concept.cls };
  const best = pool.reduce((lead, status) => status.count > lead.count
    || (status.count === lead.count && SETTLED.has(lead.label) && !SETTLED.has(status.label)) ? status : lead);
  return { label: best.label, cls: best.cls };
}

/** '3 facturen', or '4 documenten' once a credit note is among them. */
export function containerCount(entry: SalesContainerGroup): string {
  return entry.rows.some((row) => row.order.docType === 'CREDITNOTA')
    ? countText(entry.rows.length, 'document', 'documenten') : countText(entry.rows.length, 'factuur', 'facturen');
}

/** What a container's head says beside its total: what its invoices hold, else a credit note's open tegoed, else one pill. */
function containerStatus(entry: SalesContainerGroup, money: ListMoney): PhoneHead['status'] {
  if (money.openEur > 0) return { kind: 'open', text: `${trailEuro(money.openEur)} open`, cls: '', overdue: money.overdueCount > 0 };
  if (money.tegoedEur > 0) return { kind: 'tegoed', text: `${trailEuro(money.tegoedEur)} tegoed`, cls: '', overdue: false };
  const pill = containerPill(entry.summary.statuses);
  return pill ? { kind: 'pill', text: pill.label, cls: pill.cls, overdue: false } : null;
}

/** A partner container's head: '€ x open' while its invoices hold money, '€ x tegoed' while only a credit note does, else one pill. */
export function containerHead(entry: SalesContainerGroup, customer: string, receivableOf: (row: SalesOrderView) => ListReceivable, today: string,
  reasonsOf: (row: SalesOrderView) => readonly string[]): PhoneHead {
  return {
    sub: `${customer} · ${containerCount(entry)}`,
    total: signedTrail(entry.summary.totalEur),
    status: containerStatus(entry, listMoney(entry.rows, receivableOf, today)),
    attention: headAttention(entry.rows, reasonsOf),
  };
}

/**
 * A split order's head: its pieces in the sub, its delivery in one pill, the
 * first that applies in the desk head's order. One part waiting while the
 * other has shipped names that part ('Deel 2 wacht op voorraad').
 */
export function splitHead(entry: SalesSplitGroup, reasonsOf: (row: SalesOrderView) => readonly string[]): PhoneHead {
  const { parts, unavailableCount, waitingCount, shippedCount, pieces } = entry.summary;
  const waitingPart = waitingCount === 1 && shippedCount > 0 ? entry.rows.find((row) => !CLOSED.has(row.order.status) && !row.order.goodsShippedAt
    && row.fulfillment?.status === 'WAITING_FOR_STOCK')?.fulfillment?.part ?? null : null;
  const pill = unavailableCount ? { text: `${unavailableCount} niet beschikbaar`, cls: 'gold' }
    : waitingCount ? { text: waitingPart ? `Deel ${waitingPart} wacht op voorraad` : 'Wacht op voorraad', cls: 'gold' }
    : shippedCount ? { text: shippedCount >= parts ? 'Verzonden' : 'Deels verzonden', cls: 'ok' }
    : pieces > 0 ? { text: 'Leveringen gepland', cls: 'blue' } : null;
  return {
    sub: `gesplitst · ${parts === 2 ? '2 delen' : `${parts} van 2 delen`}`,
    total: signedTrail(entry.summary.totalEur),
    status: pill ? { kind: 'pill', ...pill, overdue: false } : null,
    attention: headAttention(entry.rows, reasonsOf),
  };
}

/**
 * What the phone head leaves to the container menu's head: the exact total
 * when the trail rounded it; the members per status unless the head's one
 * pill says it all, the concept with its share ('1 concept (€ 3.000,00)'),
 * a label's own ' · ' in brackets so it never reads as a fact of its own;
 * the pieces in the container; the money in and the credit (incl. btw) when
 * the head's '€ x open' or '€ x tegoed' did not say it exactly. Signed amounts
 * as the head writes them.
 */
export function containerHint(entry: SalesContainerGroup, receivableOf: (row: SalesOrderView) => ListReceivable, today: string): string[] {
  const summary = entry.summary;
  const money = listMoney(entry.rows, receivableOf, today);
  const status = containerStatus(entry, money);
  const facts: string[] = [];
  if (roundedAway(summary.totalEur)) facts.push(`${signedEuro(summary.totalEur)} excl. btw`);
  if (summary.statuses.length > (status?.kind === 'pill' ? 1 : 0)) {
    facts.push(summary.statuses.map((member) => `${member.count} ${member.label.toLocaleLowerCase('nl-BE').replace(/ · (.+)$/, ' ($1)')}`
      + (member.concept && summary.issuedCount ? ` (${signedEuro(summary.draftEur)})` : '') + (member.inactive ? ' (buiten totaal)' : '')).join(', '));
  }
  if (summary.containerPieces !== null) facts.push(`${new Intl.NumberFormat('nl-BE').format(summary.containerPieces)} stuks in container`);
  const tegoedSaid = status?.kind === 'tegoed' && cents(money.tegoedEur) === cents(summary.creditEur) && !roundedAway(summary.creditEur);
  const inclVat = [roundedAway(summary.remainingEur) ? `${euro(summary.remainingEur)} open` : '',
    summary.receivedEur > 0 ? `${euro(summary.receivedEur)} ontvangen` : '', summary.creditEur > 0 && !tegoedSaid ? `${euro(summary.creditEur)} tegoed` : ''].filter(Boolean);
  if (inclVat.length) facts.push(...inclVat, 'incl. btw');
  return facts;
}

/**
 * The Document column's sub: 'Verkoopfactuur · 18/10/2026 · uit ENR-2026-0041'.
 * The linked documents are text here; the row menu opens them (no link inside the row link).
 */
export function documentSub(parts: { kind: string; date: string | null | undefined; sourceQuote?: string | null; invoicedAs?: string | null;
  creditedInvoice?: string | null; creditReason?: string | null }): string {
  return [
    parts.kind, day(parts.date),
    parts.sourceQuote ? `uit ${parts.sourceQuote}` : null,
    parts.invoicedAs ? `factuur ${parts.invoicedAs}` : null,
    parts.creditedInvoice ? `op ${parts.creditedInvoice}` : null,
    parts.creditedInvoice && parts.creditReason ? parts.creditReason : null,
  ].filter(Boolean).join(' · ');
}

/**
 * The phone's large-title caption: the tab's count, on Facturen what is still to receive, on Partners what is
 * open; with a search or a filter, what shows of how many.
 */
export function listCaption(tab: SalesTab, shown: number, pile: number, narrowed: boolean, openEur: number): string {
  if (narrowed) return `${shown} van ${pile}${openEur > 0 ? ` · ${wholeEuro(openEur)} open` : ''}`;
  if (tab === 'OFFERTE') return countText(pile, 'offerte', 'offertes');
  if (tab === 'ARCHIEF') return `${pile} in het archief`;
  if (tab === 'PARTNER') return countText(pile, 'container', 'containers') + (openEur > 0 ? ` · ${wholeEuro(openEur)} open` : '');
  return countText(pile, 'factuur', 'facturen') + (openEur > 0 ? ` · ${wholeEuro(openEur)} te ontvangen` : '');
}
