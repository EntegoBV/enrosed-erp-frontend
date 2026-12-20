import type { BankStatementLine } from '../../core/api/banking-api';
import type { SalesOrderView, SalesPayment } from '../../core/api/models';
import { structuredReferenceIn } from '../../shared/structured-reference';

export interface ReceiptMatch {
  order: SalesOrderView['order'];
  openEur: number;
  pending: SalesPayment[];
  repeated: boolean;
}

/**
 * An incoming OGM identifies the issued invoice, never a particular instalment. A null entry requires manual
 * review. Lines without an OGM are absent so the usual matching by invoice number can still run.
 */
export function salesRemittances(lines: readonly BankStatementLine[], sales: readonly SalesOrderView[], linked: ReadonlySet<number>): Map<number, ReceiptMatch | null> {
  const result = new Map<number, ReceiptMatch | null>();
  const byReference = new Map<string, SalesOrderView | null>();
  for (const invoice of sales) {
    const { structuredReference, docType, status } = invoice.order;
    if (!structuredReference || docType !== 'FACTUUR' || ['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(status)) continue;
    byReference.set(structuredReference, byReference.has(structuredReference) ? null : invoice);
  }
  const seen = new Map<string, ReceiptMatch>();
  for (const line of lines) {
    if (line.amountEur <= 0 || line.allocated || line.classification || line.salesPaymentId != null || line.ticaSettlementId != null) continue;
    const parsed = structuredReferenceIn(line.reference);
    if (!parsed) continue;
    const ref = parsed.reference;
    result.set(line.id, null);
    if (!ref) continue;
    const invoice = byReference.get(ref);
    if (!invoice?.paymentSummary || line.wholeEur != null) continue;
    const earlier = seen.get(ref);
    if (earlier) earlier.repeated = true;
    const pending = (invoice.paymentSummary.payments ?? []).filter((payment) =>
      payment.amountEur > 0 && payment.offsetPaymentId == null && !linked.has(payment.id));
    const match = { order: invoice.order, openEur: invoice.paymentSummary.remainingEur, pending, repeated: !!earlier };
    seen.set(ref, match);
    // A transfer can name two different invoices even when only one of them has a structured reference.
    const text = line.reference.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(ref.replace(/\D/g, ''), ' ');
    if (sales.some(({ order }) => {
      if (order.id === invoice.order.id || order.docType !== 'FACTUUR' || !order.number) return false;
      const number = order.number.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return number.length > 3 && text.includes(number);
    })) continue;
    result.set(line.id, match);
  }
  return result;
}
