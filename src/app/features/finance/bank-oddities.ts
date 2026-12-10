import type { BankStatementLine } from '../../core/api/banking-api';
import { partyWords } from './bank-match';
import { bankTextOf } from './bank-text';

/*
 * "Opvallend" (2026-12-10): three rules over the bank lines, no AI. Shown in Bank's "Vraagt aandacht" card, each with
 * its action and "Klopt zo" (the screen keeps those per browser).
 *
 * - double: two outgoing lines to the same counterparty (its clean title as words, bankTextOf + partyWords) with the
 *   same amount, at most 10 days apart, the later one in the last 60 days, not both paying costs of a vaste kost; two
 *   card payments only on the same or the next day (a terminal that charged twice: the same parking or coffee twice
 *   a week is no double);
 * - high: an outgoing line of the last 60 days above twice the median of at least 3 earlier payments to the same
 *   counterparty in the 12 months before it (never a counterparty that paid a container: those terms differ by nature);
 * - subscription: the same card merchant charged in at least 3 different months of the last 4 (this month and the
 *   three before) while no vaste kost carries that name.
 *
 * Internal transfers, cancellations and every other line booked as something ("Boeken als") are left out. Pure: type
 * imports and the pure helpers of ./bank-match and ./bank-text only.
 */

export type OddityKind = 'double' | 'high' | 'subscription';

export interface BankOddity {
  /** Stable per finding: `double:{a}:{b}`, `high:{line}`, `sub:{name words}`; "Klopt zo" stores it. */
  id: string;
  kind: OddityKind;
  title: string;
  /** The line the action opens (the later of a double, the high one, the newest charge). */
  lineId: number;
  /** The counterparty as the row shows it. */
  name: string;
  /** Without sign: the double / high amount, the newest charge of a subscription. */
  amountEur: number;
  /** The line's day (the newest charge's for a subscription). */
  day: string;
}

export interface OdditiesInput {
  today: string;
  /** The official lines of the active accounts. */
  lines: readonly BankStatementLine[];
  lineDay: (line: BankStatementLine) => string;
  /** Lines that pay a cost of a vaste kost. */
  recurringLineIds: ReadonlySet<number>;
  /** Lines that pay a container. */
  containerLineIds: ReadonlySet<number>;
  /** The names and parties of his vaste kosten. */
  recurringNames: readonly string[];
  /** A readable name for a line when one is known (the Aan wie of its cost); else the bank's title. */
  nameOf?: (line: BankStatementLine) => string | null | undefined;
}

export const DOUBLE_DAYS = 10;
/** Two card payments of one amount count as double only this close (same or next day). */
export const DOUBLE_CARD_DAYS = 1;
export const RECENT_DAYS = 60;
const HISTORY_DAYS = 365;
const DAY_MS = 86_400_000;
/** A card payment as bank-text.ts reads it: 'Betaling met Apple Pay via Debit Mastercard 06-10-2026'. */
const CARD = /\bBetaling(?: met .+?)? via .+? \d{2}-\d{2}-\d{4}/i;
/** Titles that name no one. */
const NAMELESS: ReadonlySet<string> = new Set(['banktransactie', 'kaartbetaling']);

const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const cents = (value: number): number => Math.round((Number.isFinite(value) ? value : 0) * 100);
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The counterparty of a line as words, or '' when its title names no one. */
export function counterpartyKey(line: Pick<BankStatementLine, 'counterparty' | 'reference'>): string {
  const key = partyWords(bankTextOf(line).title).join(' ');
  return key.length >= 3 && !NAMELESS.has(key) ? key : '';
}

/** The month keys 'yyyy-MM' of this month and the three before. */
function lastMonths(today: string, count: number): string[] {
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, back) => {
    const total = year * 12 + month - back;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  });
}

interface Row { line: BankStatementLine; key: string; day: string; cents: number; name: string }

export function bankOddities(input: OdditiesInput): BankOddity[] {
  const { today } = input;
  const recentFrom = addDays(today, -RECENT_DAYS);
  const rows: Row[] = input.lines
    .filter((line) => line.amountEur < 0 && !line.classification && !line.ticaSettlementId)
    .map((line) => ({ line, key: counterpartyKey(line), day: input.lineDay(line), cents: -cents(line.amountEur), name: input.nameOf?.(line)?.trim() || bankTextOf(line).title }))
    .filter((row) => !!row.key && row.cents > 0 && row.day <= today)
    .sort((left, right) => left.day.localeCompare(right.day) || left.line.id - right.line.id);
  const byKey = new Map<string, Row[]>();
  for (const row of rows) byKey.set(row.key, [...(byKey.get(row.key) ?? []), row]);

  const doubles: BankOddity[] = [], highs: BankOddity[] = [], subscriptions: BankOddity[] = [];

  /* Mogelijk dubbel betaald */
  for (const group of byKey.values()) {
    const byAmount = new Map<number, Row[]>();
    for (const row of group) byAmount.set(row.cents, [...(byAmount.get(row.cents) ?? []), row]);
    for (const same of byAmount.values()) {
      for (let index = 1; index < same.length; index++) {
        const first = same[index - 1], second = same[index];
        const cards = CARD.test(first.line.reference ?? '') && CARD.test(second.line.reference ?? '');
        if (second.day < recentFrom || dayNumber(second.day) - dayNumber(first.day) > (cards ? DOUBLE_CARD_DAYS : DOUBLE_DAYS)) continue;
        if (input.recurringLineIds.has(first.line.id) && input.recurringLineIds.has(second.line.id)) continue;
        doubles.push({ id: `double:${first.line.id}:${second.line.id}`, kind: 'double', lineId: second.line.id, name: second.name, amountEur: second.cents / 100, day: second.day,
          title: `Mogelijk dubbel betaald: ${second.name} ${euro.format(second.cents / 100)} op ${ddmm(first.day)} en ${ddmm(second.day)}` });
      }
    }
  }

  /* Hoger dan gewoonlijk */
  const containerKeys = new Set(rows.filter((row) => input.containerLineIds.has(row.line.id)).map((row) => row.key));
  for (const group of byKey.values()) {
    if (containerKeys.has(group[0].key)) continue;
    for (const row of group) {
      if (row.day < recentFrom) continue;
      const since = addDays(row.day, -HISTORY_DAYS);
      const earlier = group.filter((other) => other !== row && other.day >= since && (other.day < row.day || (other.day === row.day && other.line.id < row.line.id)));
      if (earlier.length < 3) continue;
      const usual = median(earlier.map((other) => other.cents));
      if (usual > 0 && row.cents > 2 * usual) {
        highs.push({ id: `high:${row.line.id}`, kind: 'high', lineId: row.line.id, name: row.name, amountEur: row.cents / 100, day: row.day,
          title: `Hoger dan gewoonlijk: ${row.name} ${euro.format(row.cents / 100)} (meestal ${euro.format(Math.round(usual) / 100)})` });
      }
    }
  }

  /* Abonnement? */
  const months = new Set(lastMonths(today, 4));
  /* A vaste kost covers the merchant when the words of one stand whole in the other ('Google' covers 'Google Workspace'). */
  const covered = input.recurringNames.map((name) => partyWords(name)).filter((words) => words.join(' ').length >= 3);
  for (const group of byKey.values()) {
    const cards = group.filter((row) => CARD.test(row.line.reference ?? '') && months.has(row.day.slice(0, 7)));
    if (new Set(cards.map((row) => row.day.slice(0, 7))).size < 3) continue;
    const words = group[0].key.split(' ');
    if (covered.some((name) => name.every((word) => words.includes(word)) || words.every((word) => name.includes(word)))) continue;
    const key = group[0].key;
    const newest = cards[cards.length - 1];
    subscriptions.push({ id: `sub:${key}`, kind: 'subscription', lineId: newest.line.id, name: newest.name, amountEur: newest.cents / 100, day: newest.day,
      title: `Abonnement? ${newest.name} elke maand` });
  }

  const newestFirst = (left: BankOddity, right: BankOddity): number => right.day.localeCompare(left.day) || right.lineId - left.lineId;
  return [...doubles.sort(newestFirst), ...highs.sort(newestFirst), ...subscriptions.sort(newestFirst)];
}
