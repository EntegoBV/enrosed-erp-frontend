import type { BankStatementLine } from '../../core/api/banking-api';
import { paymentLocalDay } from '../finance/incoming-money';
import { ticaDate } from './tica-format';

export type SettlementAmounts = {
  salesExcl: number | null; salesVat: number | null; commissionExcl: number | null;
  commissionVat: number | null; netReceivable: number | null;
};
const cents = (value: number): number => Math.round((value + Number.EPSILON) * 100);
export function settlementDifference(value: SettlementAmounts): number | null {
  if ([value.salesExcl, value.salesVat, value.commissionExcl, value.commissionVat, value.netReceivable]
    .some(amount => typeof amount !== 'number' || !Number.isFinite(amount))) return null;
  return (cents(value.salesExcl!) + cents(value.salesVat!) - cents(value.commissionExcl!) - cents(value.commissionVat!) - cents(value.netReceivable!)) / 100;
}

/** The bank's own day, as Kosten & bank shows it: midnight in Brussels is still the day before in the stored UTC time. */
export function bankLineDay(line: Pick<BankStatementLine, 'bookedAt' | 'timeZone'>): string {
  return paymentLocalDay({ receivedAt: line.bookedAt, timeZone: line.timeZone });
}

/** An unallocated positive bank receipt; stale candidates are revalidated by the server. */
export function ticaBankCandidates(lines: readonly BankStatementLine[], expected: number, query = ''): BankStatementLine[] {
  const terms = query.toLocaleLowerCase('nl').trim().split(/\s+/).filter(Boolean);
  return lines.filter(line => line.amountEur > 0 && !line.allocated && !line.salesPaymentId && !line.salesOrderId && !line.allocatedAt && !line.classification && !line.ticaSettlementId)
    .filter(line => Math.abs(cents(line.amountEur) - cents(expected)) <= 2)
    .filter(line => terms.every(term => `${line.counterparty} ${line.reference} ${line.account} ${bankLineDay(line)} ${ticaDate(bankLineDay(line))}`.toLocaleLowerCase('nl').includes(term)))
    .sort((a, b) => b.bookedAt.localeCompare(a.bookedAt) || b.id - a.id);
}

/** Confirmation needs its source document and both financial reconciliations. */
export function ticaSettlementReady(row: SettlementAmounts & {
  status: string; sourceDocumentUrl: string | null; reconciliationDifference: number;
}): boolean {
  const difference = settlementDifference(row);
  return row.status === 'DRAFT' && !!row.sourceDocumentUrl?.trim()
    && Number.isFinite(row.reconciliationDifference) && Math.abs(row.reconciliationDifference) <= .020001
    && difference !== null && Math.abs(difference) <= .020001;
}
