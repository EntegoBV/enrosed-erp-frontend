/*
 * The Inkoop list (Inkoop redesign I1, 2026-10-17; stage sections 2026-12-10):
 * what a row and a section say beyond the order itself. The payment column reads the same open
 * container amounts as Kosten & bank's Te betalen (containerPayables of
 * finance/payables.ts, handed in), so the two never disagree. Pure and
 * node-tested: type-only imports.
 */
import type { PurchaseOrder, PurchaseOrderView } from '../../core/api/models';
import type { ContainerPayable } from '../finance/payables';

/**
 * A row's Betaling cell. due: something to pay now (and maybe later); later:
 * nothing now, something later; paid: nothing open; concept: not ordered
 * yet; unknown: the server sent no reconciliation.
 */
export interface ListPayment {
  state: 'due' | 'later' | 'paid' | 'concept' | 'unknown';
  nowEur: number;
  laterEur: number;
}

const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value) ? value as number : 0) * 100);

/** Per container: what is due now and later, from the open container amounts (bucket now/later). */
export function listPayments(views: readonly PurchaseOrderView[],
  payables: readonly Pick<ContainerPayable, 'orderId' | 'bucket' | 'remainingEur'>[]): Map<number, ListPayment> {
  const sums = new Map<number, { now: number; later: number }>();
  for (const row of payables) {
    const sum = sums.get(row.orderId) ?? { now: 0, later: 0 };
    if (row.bucket === 'now') sum.now += cents(row.remainingEur); else sum.later += cents(row.remainingEur);
    sums.set(row.orderId, sum);
  }
  const out = new Map<number, ListPayment>();
  for (const view of views) {
    const order = view.order;
    const sum = sums.get(order.id) ?? { now: 0, later: 0 };
    const nowEur = sum.now / 100, laterEur = sum.later / 100;
    if (order.status === 'CONCEPT') out.set(order.id, { state: 'concept', nowEur: 0, laterEur: 0 });
    else if (!view.reconciliation) out.set(order.id, { state: 'unknown', nowEur: 0, laterEur: 0 });
    else out.set(order.id, { state: sum.now > 0 ? 'due' : sum.later > 0 ? 'later' : 'paid', nowEur, laterEur });
  }
  return out;
}

/** The sums of a set of rows' payment cells (a stage section, the tiles). */
export function groupSums(payments: readonly (ListPayment | undefined)[]): { nowEur: number; laterEur: number } {
  let now = 0, later = 0;
  for (const payment of payments) {
    if (!payment) continue;
    now += cents(payment.nowEur);
    later += cents(payment.laterEur);
  }
  return { nowEur: now / 100, laterEur: later / 100 };
}

function day(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

/** The status's own line under the pill: where the container stands, with its day. */
export function statusLine(order: Pick<PurchaseOrder, 'status' | 'orderDate' | 'expectedArrival' | 'shippedOn' | 'receivedOn' | 'stockBooked'>): string {
  const expected = day(order.expectedArrival);
  switch (order.status) {
    case 'CONCEPT': return 'calculatie';
    case 'BESTELD': return expected ? `verwacht ${expected}` : day(order.orderDate) ? `besteld ${day(order.orderDate)}` : 'besteld';
    case 'ONDERWEG': return expected ? `verwacht ${expected}` : day(order.shippedOn) ? `vertrokken ${day(order.shippedOn)}` : 'vertrokken';
    default: {
      const received = day(order.receivedOn);
      return (received ? `ontvangen ${received}` : 'ontvangen') + (order.stockBooked === false ? ' · nog bij te boeken' : '');
    }
  }
}

/** Lowercase without accents: 'Café' finds 'cafe'. */
export function foldText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('nl-BE').trim();
}

/** The search: herkenbare naam, PO number, supplier, maker and the product names of the lines; every word must match. */
export function matchesQuery(view: Pick<PurchaseOrderView, 'order' | 'costing' | 'createdBy'>, supplierName: string, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = foldText([
    view.order.alias, view.order.number, supplierName, view.createdBy?.displayName,
    ...(view.costing?.lines ?? []).map((line) => line.productName),
  ].filter(Boolean).join(' \u0001 '));
  return words.every((word) => haystack.includes(word));
}

/** The fill's colour, as the container desk paints it: over 105 % bad, over 100 % warn, from 97 % (nothing over) ok. */
export function fillTone(fillPercent: number, overflowCbm = 0): 'ok' | 'warn' | 'bad' | '' {
  if (fillPercent > 105) return 'bad';
  if (fillPercent > 100) return 'warn';
  return overflowCbm <= 0 && fillPercent >= 97 ? 'ok' : '';
}

/**
 * The phone's status line split before its day: 'verwacht ' + '20/11/2026'. The row lets the line break
 * there when a long container name needs the room, never inside the day. A line without a day stays whole.
 */
export function dayParts(text: string): { lead: string; day: string } {
  const match = /^(.*?)\s*(\d{2}\/\d{2}\/\d{4})$/.exec(text);
  if (!match) return { lead: text, day: '' };
  return { lead: match[1] ? `${match[1]} ` : '', day: match[2] };
}

/** A server text with amounts in it ('Betaling open: … (€ 4500,00)'): the euro sign never wraps away from its figure (N9). */
export function keepEuro(text: string): string {
  return text.replace(/€ (?=[\d−-])/g, '€\u00a0');
}

/* ---- Overzicht-rust (2026-12-10): stages instead of suppliers, the supplier as a mark in the row ---- */

/** The list's sections, in this order; each shows only when it has rows. */
export type StageKey = 'ONDERWEG' | 'BESTELD' | 'CONCEPT' | 'ONTVANGEN';
export const STAGE_ORDER: readonly { key: StageKey; label: string }[] = [
  { key: 'ONDERWEG', label: 'Onderweg' }, { key: 'BESTELD', label: 'Besteld' },
  { key: 'CONCEPT', label: 'Calculaties' }, { key: 'ONTVANGEN', label: 'Ontvangen' },
];

type StageOrder = Pick<PurchaseOrder, 'id' | 'status' | 'orderDate' | 'expectedArrival' | 'receivedOn' | 'shippedOn'>;

/** Ascending with empty days last. */
function ascDay(a: string | null | undefined, b: string | null | undefined): number {
  if (!a) return b ? 1 : 0;
  if (!b) return -1;
  return a.localeCompare(b);
}

/** Within a stage: what comes next on top. Onderweg/Besteld by arrival, Calculaties newest, Ontvangen latest received. */
export function stageCompare(a: StageOrder, b: StageOrder): number {
  switch (a.status) {
    case 'ONDERWEG': return ascDay(a.expectedArrival, b.expectedArrival) || ascDay(a.shippedOn, b.shippedOn) || a.id - b.id;
    case 'BESTELD': return ascDay(a.expectedArrival, b.expectedArrival) || ascDay(a.orderDate, b.orderDate) || a.id - b.id;
    case 'ONTVANGEN': return ascDay(b.receivedOn, a.receivedOn) || b.orderDate.localeCompare(a.orderDate) || b.id - a.id;
    default: return b.orderDate.localeCompare(a.orderDate) || b.id - a.id;
  }
}

/** Rows split into the stage sections (empty ones left out), each sorted. */
export function stageSections<T extends { order: StageOrder }>(rows: readonly T[]): { key: StageKey; label: string; rows: T[] }[] {
  return STAGE_ORDER.map((stage) => ({
    ...stage,
    rows: rows.filter((row) => row.order.status === stage.key).sort((a, b) => stageCompare(a.order, b.order)),
  })).filter((section) => section.rows.length > 0);
}

/** 'dd/mm' of an ISO day, or null. */
export function shortDay(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return match ? `${match[3]}/${match[2]}` : null;
}

/** The Planning cell: one short line, the stage itself is the section head. */
export function planningLine(order: Pick<PurchaseOrder, 'status' | 'orderDate' | 'expectedArrival' | 'shippedOn' | 'receivedOn'>): string {
  const expected = shortDay(order.expectedArrival);
  switch (order.status) {
    case 'CONCEPT': return 'calculatie';
    case 'BESTELD': return expected ? `verwacht ${expected}` : shortDay(order.orderDate) ? `besteld ${shortDay(order.orderDate)}` : 'besteld';
    case 'ONDERWEG': return expected ? `verwacht ${expected}` : shortDay(order.shippedOn) ? `vertrokken ${shortDay(order.shippedOn)}` : 'vertrokken';
    default: return shortDay(order.receivedOn) ? `ontvangen ${shortDay(order.receivedOn)}` : 'ontvangen';
  }
}

/** The soonest expected arrival among the given orders, as 'dd/mm'. */
export function nextArrival(orders: readonly Pick<PurchaseOrder, 'expectedArrival'>[]): string | null {
  const days = orders.map((order) => order.expectedArrival).filter((day): day is string => !!day).sort();
  return days.length ? shortDay(days[0]) : null;
}

/** Muted, non-status hues for the supplier mark; white text reads on each. */
const MARK_HUES = ['#5b7c99', '#8a6d9e', '#6b8f71', '#a07a55', '#4f8a8b', '#9a6b7b', '#7a7f4e', '#6a6fa8'];

/** A supplier's round mark: the first letters of its first two words, on a colour that stays with the supplier id. */
export function supplierMark(id: number, name: string): { initials: string; color: string } {
  const words = name.normalize('NFD').replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word.charAt(0)).join('').toLocaleUpperCase('nl-BE') || '?';
  const index = ((Number.isFinite(id) ? Math.trunc(id) : 0) % MARK_HUES.length + MARK_HUES.length) % MARK_HUES.length;
  return { initials, color: MARK_HUES[index] };
}

/** The supplier in a row: its first two words (the full name goes in the title). */
export function shortSupplier(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).join(' ');
}

/**
 * What a stage section's head says beside its count, so a folded section still tells what is in it: the next arrival
 * (Onderweg, Besteld) or how many received containers still wait to be booked into stock (Ontvangen, amber).
 */
export function sectionHint(key: StageKey, orders: readonly Pick<PurchaseOrder, 'expectedArrival' | 'stockBooked'>[]): { hint: string | null; hintWarn: boolean } {
  if (key === 'ONDERWEG' || key === 'BESTELD') {
    const next = nextArrival(orders);
    return { hint: next ? `aankomst ${next}` : null, hintWarn: false };
  }
  if (key === 'ONTVANGEN') {
    const open = orders.filter((order) => order.stockBooked === false).length;
    return { hint: open ? `${open} nog bij te boeken` : null, hintWarn: open > 0 };
  }
  return { hint: null, hintWarn: false };
}
