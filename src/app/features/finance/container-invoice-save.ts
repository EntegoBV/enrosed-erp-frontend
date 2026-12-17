import type { Currency, Payee, PurchaseDocument, PurchaseInvoice, PurchaseOrder, PurchaseOrderView } from '../../core/api/models';
import type { SourcingApi } from '../../core/api/sourcing-api';
import { invoiceDocumentKind } from '../purchasing/purchase-invoices';
import { imageAsPdf } from '../../shared/image-to-pdf';
import type { InvoiceSheetSubmit } from '../purchasing/purchase-invoice-sheet';

/*
 * A container invoice from Kosten & bank (the transaction detail's "Factuur toevoegen…" and the page's own sheet for
 * the invoice popup, 2026-12-17): what purchase-editor does around app-purchase-invoice-sheet, in one place.
 */

/** The Afspraak per payee for the sheet's comparison; Bijkomende kosten have none. */
export function agreedByPayee(view: PurchaseOrderView | null | undefined): Partial<Record<Payee, number | null>> {
  return Object.fromEntries((view?.reconciliation?.streams ?? []).map((stream) => [stream.payee, stream.payee === 'OTHER' ? null : stream.plannedEur]));
}

/** An invoice's euro at the container rate (the transport rate for Douane & transport), as purchase-editor's invoiceEurOf. */
export function invoiceEurAt(order: PurchaseOrder | null | undefined, amount: number, currency: Currency, payee: Payee): number {
  if (!order || currency === 'EUR') return amount;
  const usdToEur = payee === 'LOGISTICS' && order.usdToEurTransport ? order.usdToEurTransport : order.usdToEurGoods ?? 1;
  return currency === 'USD' ? amount * usdToEur : amount * (order.cnyToUsd ?? 1) * usdToEur;
}

/**
 * As purchase-editor's submitInvoice: a new file goes up once as the payee's invoice kind (`uploaded` keeps it, so a
 * retry reuses it), then the invoice is added or corrected. Throws the server's refusal.
 */
export async function saveContainerInvoice(sourcing: SourcingApi, orderId: number, submission: InvoiceSheetSubmit,
  uploaded: (document: PurchaseDocument) => void): Promise<PurchaseInvoice> {
  let documentId = submission.body.documentId ?? null;
  if (submission.file) {
    /* A photo goes up as a one-page A4 PDF, as everywhere since 8efc0f15. */
    const document = await sourcing.addDocument(orderId, await imageAsPdf(submission.file), invoiceDocumentKind(submission.body.payee), null, null);
    documentId = document.id;
    uploaded(document);
  }
  const body = { ...submission.body, documentId };
  return submission.invoiceId != null ? sourcing.updateInvoice(orderId, submission.invoiceId, body) : sourcing.addInvoice(orderId, body);
}
