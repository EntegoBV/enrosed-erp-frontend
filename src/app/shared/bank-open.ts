import type { BankStatementLine } from '../core/api/banking-api';

/*
 * One bank transaction may carry several things (Emre, 2026-12-17: "één betaling kan nog niet aan twee kosten hangen,
 * moet kunnen"). `allocated` keeps its meaning: something hangs on it. What is still to link is the server's `openEur`,
 * signed as the transaction. Everything that links works on openPart(line): the open rest of a partly linked transaction
 * as a free transaction of that amount, so suggestions, the steps and the popup need no second rule. Pure, type imports only.
 */

type OpenFields = Pick<BankStatementLine, 'amountEur' | 'allocated' | 'salesPaymentId' | 'classification'> & Partial<Pick<BankStatementLine, 'openEur' | 'ticaSettlementId'>>;

/** The bank rule: up to two cents off is the same amount, so nothing is left. */
const TOLERANCE_CENTS = 2;
const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value as number) ? (value as number) : 0) * 100);

/** What is still to link, signed as the transaction: all of a free one, the rest of one that carries a part, else 0. */
export function openOfLine(line: OpenFields): number {
  if (line.classification || line.salesPaymentId != null || line.ticaSettlementId != null) return 0;
  if (line.allocated !== true) return line.amountEur;
  const open = cents(line.openEur);
  return Math.abs(open) > TOLERANCE_CENTS && Math.sign(open) === Math.sign(cents(line.amountEur)) ? open / 100 : 0;
}

/** It carries something, and a part of it is still to link ("Deels gekoppeld"). */
export function partlyLinked(line: OpenFields): boolean {
  return line.allocated === true && openOfLine(line) !== 0;
}

/** Nothing left to link on it: carried in full, a sales receipt, a TICA settlement or booked as something. */
export function settledLine(line: OpenFields): boolean {
  return line.salesPaymentId != null || line.ticaSettlementId != null || !!line.classification || (line.allocated === true && !partlyLinked(line));
}

/** The transaction as linking sees it: a partly linked one is its rest, free, and keeps the whole in `wholeEur`; every other comes back as it is. */
export function openPart(line: BankStatementLine): BankStatementLine {
  if (!partlyLinked(line)) return line;
  return { ...line, amountEur: openOfLine(line), wholeEur: line.amountEur, allocated: false, allocationLabel: null, allocatedAmountEur: null, allocationDifferenceEur: null };
}

/** This is the rest of a transaction that carries something already: every call that links it sends `part`. */
export const isRest = (line: Pick<BankStatementLine, 'wholeEur'>): boolean => line.wholeEur != null;

/** What the screen shows as still to link, two decimals and no sign: the expectedOpenEur every link of a part sends (a free transaction: all of it). */
export const openSeenEur = (line: OpenFields): number => Math.abs(cents(openOfLine(line))) / 100;
