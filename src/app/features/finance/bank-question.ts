import type { BankQuestionFilter } from '../../core/api/bank-assist-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import { partyMatches, partyWords } from './bank-match';
import { bankTextOf } from './bank-text';
import { settledLine } from '../../shared/bank-open';

/*
 * "Vraag het je bank" (2026-12-10): Claude turned only the question into a filter (core/api/bank-assist-api.ts); this
 * file applies that filter to the bank lines the screen already holds and works out the answer: the matching lines,
 * their totals, per month, per party and the largest. No transaction or amount ever went to Claude. Pure: type
 * imports and the pure helpers of ./bank-match and ./bank-text only, so it can be read and checked on its own.
 *
 * The rules, in words:
 * - direction OUT is money out, IN money in, ALL both; from / to are the line's own (Brussels) day, inclusive;
 * - words, parties and categories say WHAT: a line counts when any of them hits (a word in the counterparty, the
 *   mededeling or the party of a cost linked to the line; a party name in the bank text or as that cost's party; a
 *   category of that cost); without any of them every line counts;
 * - minAmount / maxAmount compare the amount without its sign; status OPEN is a line still to link, LINKED one that is
 *   linked or booked;
 * - internal transfers and cancellations never count: they are no income or expense.
 */

/** The costs linked to one line: what `parties` and `categories` look at. */
export interface LinkedCostFacts { party: string | null; category: string }

export interface BankQuestionInput {
  /** The official lines of the active accounts. */
  lines: readonly BankStatementLine[];
  lineDay: (line: BankStatementLine) => string;
  /** The costs linked to each line, by line id. */
  linkedCosts: ReadonlyMap<number, readonly LinkedCostFacts[]>;
}

export interface BankAnswerRow {
  id: number;
  day: string;
  /** The line's clean title (bankTextOf). */
  title: string;
  /** Signed, as on the bank. */
  amountEur: number;
  /** Who: the linked cost's party, else the title. */
  party: string;
}

export interface BankAnswerMonth { month: string; outEur: number; inEur: number; count: number }
export interface BankAnswerParty { name: string; eur: number; count: number }

export interface BankAnswer {
  count: number;
  /** Positive sums of the matching lines. */
  outEur: number;
  inEur: number;
  /** Newest first, or the largest first for LARGEST; at most `limit` (10 by default, 50 at most). */
  rows: BankAnswerRow[];
  /** Oldest month first. */
  byMonth: BankAnswerMonth[];
  /** The five largest, by their sum without sign. */
  byParty: BankAnswerParty[];
}

const QUESTION_START = /^(hoeveel|wat|welke|welk|wie|toon|laat|wanneer|grootste|som)\b/i;
const SKIPPED: ReadonlySet<string> = new Set(['INTERNAL_TRANSFER', 'CANCELLATION']);
const cents = (value: number): number => Math.round((Number.isFinite(value) ? value : 0) * 100);
const normal = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const isDay = (day: string | null | undefined): day is string => !!day && /^\d{4}-\d{2}-\d{2}$/.test(day);
/** Nothing left to link: a partly linked line still counts as open (2026-12-17). */
const allocated = (line: BankStatementLine): boolean => settledLine(line);
const nameKey = (name: string | null | undefined): string => partyWords(name).join(' ');

/** Typed text that reads as a question for the bank: it ends with "?" or starts with hoeveel, wat, welke, wie, toon, laat, wanneer, grootste or som. */
export function isBankQuestion(text: string | null | undefined): boolean {
  const value = (text ?? '').trim();
  return value.length >= 4 && (value.endsWith('?') || QUESTION_START.test(value));
}

/** The lines the filter keeps, newest first. */
export function questionLines(filter: BankQuestionFilter, input: BankQuestionInput): BankStatementLine[] {
  if (!filter.understood) return [];
  const direction = filter.direction ?? 'ALL';
  const from = isDay(filter.from) ? filter.from : null, to = isDay(filter.to) ? filter.to : null;
  const words = (filter.words ?? []).map((word) => normal(word).trim()).filter((word) => word.length >= 2);
  const parties = (filter.parties ?? []).filter((name) => nameKey(name).length >= 2);
  const categories = new Set((filter.categories ?? []).map((code) => code.trim().toUpperCase()).filter(Boolean));
  const min = Number.isFinite(filter.minAmount) && (filter.minAmount as number) > 0 ? cents(filter.minAmount as number) : null;
  const max = Number.isFinite(filter.maxAmount) && (filter.maxAmount as number) > 0 ? cents(filter.maxAmount as number) : null;
  const status = filter.status ?? 'ALL';
  const what = words.length > 0 || parties.length > 0 || categories.size > 0;
  return input.lines.filter((line) => {
    if (line.classification && SKIPPED.has(line.classification)) return false;
    const amount = cents(line.amountEur);
    if (amount === 0 || (direction === 'OUT' && amount > 0) || (direction === 'IN' && amount < 0)) return false;
    const day = input.lineDay(line);
    if ((from && day < from) || (to && day > to)) return false;
    const size = Math.abs(amount);
    if ((min !== null && size < min) || (max !== null && size > max)) return false;
    if ((status === 'OPEN' && allocated(line)) || (status === 'LINKED' && !allocated(line))) return false;
    if (!what) return true;
    const costs = input.linkedCosts.get(line.id) ?? [];
    if (words.length) {
      const hay = normal([line.counterparty, line.reference, bankTextOf(line).title, ...costs.map((cost) => cost.party ?? '')].join(' '));
      if (words.some((word) => hay.includes(word))) return true;
    }
    if (parties.some((name) => partyMatches(name, line) || costs.some((cost) => !!cost.party && nameKey(cost.party) === nameKey(name)))) return true;
    return categories.size > 0 && costs.some((cost) => categories.has(cost.category.trim().toUpperCase()));
  }).sort((left, right) => input.lineDay(right).localeCompare(input.lineDay(left)) || right.id - left.id);
}

/** The answer to a filter over the lines: what the card shows. Null for a question that was not understood. */
export function answerQuestion(filter: BankQuestionFilter, input: BankQuestionInput): BankAnswer | null {
  if (!filter.understood) return null;
  const lines = questionLines(filter, input);
  const row = (line: BankStatementLine): BankAnswerRow => {
    const title = bankTextOf(line).title;
    const party = (input.linkedCosts.get(line.id) ?? []).find((cost) => !!cost.party?.trim())?.party?.trim() || title;
    return { id: line.id, day: input.lineDay(line), title, amountEur: line.amountEur, party };
  };
  const all = lines.map(row);
  let out = 0, inn = 0;
  const months = new Map<string, { month: string; out: number; inn: number; count: number }>();
  const parties = new Map<string, { name: string; cents: number; count: number }>();
  for (const item of all) {
    const value = cents(item.amountEur);
    if (value < 0) out -= value; else inn += value;
    const month = item.day.slice(0, 7);
    const bucket = months.get(month) ?? { month, out: 0, inn: 0, count: 0 };
    if (value < 0) bucket.out -= value; else bucket.inn += value;
    bucket.count += 1;
    months.set(month, bucket);
    const key = nameKey(item.party) || normal(item.party);
    const who = parties.get(key) ?? { name: item.party, cents: 0, count: 0 };
    who.cents += Math.abs(value);
    who.count += 1;
    parties.set(key, who);
  }
  const limit = Math.min(50, Math.max(1, Math.round(Number(filter.limit) || 10)));
  const ordered = filter.show === 'LARGEST' ? [...all].sort((left, right) => Math.abs(cents(right.amountEur)) - Math.abs(cents(left.amountEur)) || right.day.localeCompare(left.day)) : all;
  return {
    count: all.length, outEur: out / 100, inEur: inn / 100,
    rows: ordered.slice(0, limit),
    byMonth: [...months.values()].sort((left, right) => left.month.localeCompare(right.month))
      .map((bucket) => ({ month: bucket.month, outEur: bucket.out / 100, inEur: bucket.inn / 100, count: bucket.count })),
    byParty: [...parties.values()].sort((left, right) => right.cents - left.cents || right.count - left.count).slice(0, 5)
      .map((who) => ({ name: who.name, eur: who.cents / 100, count: who.count })),
  };
}

/**
 * The same selection as Transacties' own filters, when they can say it: one search word at most (no parties, no
 * categories), no amount bounds, not "linked only". Null otherwise ("Toon in Transacties" is then left out).
 */
export function transactiesFilter(filter: BankQuestionFilter): { q: string; dir: 'in' | 'out' | ''; link: 'unlinked' | ''; from: string; to: string } | null {
  if (!filter.understood) return null;
  const words = (filter.words ?? []).map((word) => word.trim()).filter(Boolean);
  if (words.length > 1 || (filter.parties ?? []).length || (filter.categories ?? []).length) return null;
  if ((filter.minAmount ?? null) !== null || (filter.maxAmount ?? null) !== null || filter.status === 'LINKED') return null;
  return { q: words[0] ?? '', dir: filter.direction === 'OUT' ? 'out' : filter.direction === 'IN' ? 'in' : '', link: filter.status === 'OPEN' ? 'unlinked' : '',
    from: isDay(filter.from) ? filter.from : '', to: isDay(filter.to) ? filter.to : '' };
}
