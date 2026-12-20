import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { CartonLabelFormat } from './catalog-api';
import { ErpLists } from './erp-lists';
import { imageAsPdf } from '../../shared/image-to-pdf';
import {
  BillApplyRequest, BillOverview,
  FreightRate, LandedCost, MarketSourceStatus, PurchaseArrivalRequest, PurchaseOrder, PurchaseOrderView, Supplier, Receipt,
  ReceiptVarianceFilters, ReceiptVarianceReport, ReceiptIssue, ExpectedStock, PurchasePayment, Currency, Payee,
  PurchaseDocument, DocumentKind, PartnerFinancing, PurchasePaymentRow, PurchaseReconciliation,
  PartnerAdvanceSchedule, PartnerAdvanceScheduleRequest, PartnerCostConfirmation, PartnerSettlementAvailability, SalesOrderView,
  PartnerCreditProposal, PurchasePaymentWrite, SupplierCreditOffsetWrite, SupplierCreditUpdate, SupplierCreditWrite,
  PurchaseInvoice, PurchaseInvoiceWrite, PaymentSplitResult, BankPartHigher, PaymentPartRequest, PurchasePaymentOrigin,
} from './models';
import {
  PurchasePdfAudience, PurchasePdfLayout, PurchasePdfOptions, purchasePdfQuery,
} from './purchase-pdf-options';
import { DEFAULT_PURCHASE_CONTAINER_TYPE, PurchaseContainerType } from './geo';
import { PurchaseInspectionOptions, purchaseInspectionQuery } from './purchase-inspection-options';
import type { SupplierProductRow } from './product-supplier-models';

export type {
  NormalizedPurchasePdfOptions, PurchasePdfAudience, PurchasePdfLayout, PurchasePdfOptions,
} from './purchase-pdf-options';

/** A Proforma (PI) upload on a server that does not know the kind yet (backend B1, 2026-10-19). */
export const PROFORMA_PENDING = 'Proforma (PI) kan zodra de server bijgewerkt is.';

@Injectable({ providedIn: 'root' })
export class SourcingApi {
  private readonly http = inject(HttpClient);
  /** The shared lists: a request in flight is shared, a 304 keeps the copy (erp-lists.ts). */
  private readonly lists = inject(ErpLists);

  suppliers(): Promise<Supplier[]> {
    return this.lists.fresh('suppliers');
  }

  createSupplier(supplier: Supplier): Promise<Supplier> {
    return firstValueFrom(this.http.post<Supplier>(api('/api/suppliers'), supplier));
  }

  updateSupplier(id: number, supplier: Supplier): Promise<Supplier> {
    return firstValueFrom(this.http.put<Supplier>(api(`/api/suppliers/${id}`), supplier));
  }

  deleteSupplier(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/suppliers/${id}`)));
  }

  /** The products a supplier makes (one row per product_supplier row, inactive ones included). */
  supplierProducts(supplierId: number): Promise<SupplierProductRow[]> {
    return firstValueFrom(this.http.get<SupplierProductRow[]>(api(`/api/suppliers/${supplierId}/products`)));
  }

  purchaseOrders(): Promise<PurchaseOrderView[]> {
    return this.lists.fresh('purchaseOrders');
  }

  partnerFinancings(): Promise<PartnerFinancing[]> {
    return this.lists.fresh('partnerFinancing');
  }

  partnerFinancing(id: number): Promise<PartnerFinancing> {
    return firstValueFrom(this.http.get<PartnerFinancing>(api(`/api/purchase-orders/${id}/partner-financing`)));
  }

  partnerAdvanceSchedule(id: number): Promise<PartnerAdvanceSchedule> {
    return firstValueFrom(this.http.get<PartnerAdvanceSchedule>(api(`/api/purchase-orders/${id}/partner-advance-schedule`)));
  }

  savePartnerAdvanceSchedule(id: number, body: PartnerAdvanceScheduleRequest): Promise<PartnerAdvanceSchedule> {
    return firstValueFrom(this.http.put<PartnerAdvanceSchedule>(api(`/api/purchase-orders/${id}/partner-advance-schedule`), body));
  }

  applyPartnerCosts(id: number, confirmation: PartnerCostConfirmation): Promise<PartnerAdvanceSchedule> {
    return firstValueFrom(this.http.post<PartnerAdvanceSchedule>(
      api(`/api/purchase-orders/${id}/partner-advance-schedule/apply-current-costs`), confirmation));
  }

  invoicePartnerAdvance(id: number, rowId: number): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/purchase-orders/${id}/partner-advance-schedule/${rowId}/invoice`), {}));
  }

  partnerSettlementAvailability(id: number): Promise<PartnerSettlementAvailability> {
    return firstValueFrom(this.http.get<PartnerSettlementAvailability>(api(`/api/purchase-orders/${id}/partner-settlement-availability`)));
  }

  /** Over-financing of a received partner container: the credit-note suggestion on its advance. Read-only. */
  partnerCreditProposal(id: number): Promise<PartnerCreditProposal> {
    return firstValueFrom(this.http.get<PartnerCreditProposal>(api(`/api/purchase-orders/${id}/partner-credit-proposal`)));
  }

  purchaseOrder(id: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.get<PurchaseOrderView>(api(`/api/purchase-orders/${id}`)));
  }

  createPurchaseOrder(supplierId: number, cnyToUsd: number, usdToEur: number,
                      defaultDutyRatePct: number,
                      containerType: PurchaseContainerType = DEFAULT_PURCHASE_CONTAINER_TYPE)
      : Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api('/api/purchase-orders'),
      { supplierId, cnyToUsd, usdToEur, defaultDutyRatePct, containerType }));
  }

  /** The calculation for an order as it stands on screen, without saving. */
  previewPurchaseOrder(id: number, order: PurchaseOrder): Promise<PurchaseOrderView> {
    return firstValueFrom(
      this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${id}/preview`), order));
  }

  /** The arrival by hand: the container's day and hour at the port, the warehouse's day and hour. */
  setArrival(id: number, request: PurchaseArrivalRequest): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.put<PurchaseOrderView>(api(`/api/purchase-orders/${id}/arrival`), request));
  }

  /**
   * The bills of lading in the order's dossier as the server reads them, and what taking one over would change.
   * Reads stored documents only. A server before 2026-11-16 has no such endpoint and answers 404.
   */
  billOfLading(orderId: number): Promise<BillOverview> {
    return firstValueFrom(this.http.get<BillOverview>(api(`/api/purchase-orders/${orderId}/bill-of-lading`)));
  }

  /** Takes one bill over (reference, departure, ship) and answers the order as it stands after the tracking check. */
  applyBillOfLading(orderId: number, body: BillApplyRequest): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/bill-of-lading`), body));
  }

  /** A partner comes in, the deal changes, or the partner leaves; a null customer ends the deal. */
  setPartner(id: number, request: { customerId: number | null; costPct: number | null; sharePct: number | null }): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.put<PurchaseOrderView>(api(`/api/purchase-orders/${id}/partner`), request));
  }

  /**
   * Saves the whole order. The server refuses an earlier status unless
   * stepBack says the user asked for it, so a screen loaded before a
   * departure elsewhere can never quietly undo it.
   */
  updatePurchaseOrder(id: number, order: PurchaseOrder, options: { stepBack?: boolean } = {}): Promise<PurchaseOrderView> {
    return firstValueFrom(
      this.http.put<PurchaseOrderView>(
        api(`/api/purchase-orders/${id}${options.stepBack ? '?stepBack=true' : ''}`), order));
  }

  /** Purchase PDF in one of two A4 orientations, with explicit portrait display options. */
  purchasePdf(id: number, options: PurchasePdfOptions): Promise<Blob>;
  /** Backwards-compatible signature for older callers. */
  purchasePdf(id: number, showRevenue: boolean,
              layout?: PurchasePdfLayout, audience?: PurchasePdfAudience): Promise<Blob>;
  purchasePdf(id: number, optionsOrRevenue: PurchasePdfOptions | boolean,
              layout: PurchasePdfLayout = 'LANDSCAPE',
              audience?: PurchasePdfAudience): Promise<Blob> {
    const options: PurchasePdfOptions = typeof optionsOrRevenue === 'boolean'
      ? { showRevenue: optionsOrRevenue, layout, audience }
      : optionsOrRevenue;
    return firstValueFrom(this.http.get(
      api(`/api/purchase-orders/${id}/pdf?${purchasePdfQuery(options)}`),
      { responseType: 'blob' }));
  }

  /** Price-free inspection brief and blank checklist for the saved purchase order. */
  purchaseInspectionPdf(id: number, options: PurchaseInspectionOptions = {}): Promise<Blob> {
    return firstValueFrom(this.http.get(
      api(`/api/purchase-orders/${id}/inspection.pdf?${purchaseInspectionQuery(options)}`),
      { responseType: 'blob' }));
  }

  /** The carton files for this order. The A4 sheets include the quantity needed per product. */
  purchaseCartonLabels(id: number, format: CartonLabelFormat = 'SHEET'): Promise<Blob> {
    return firstValueFrom(this.http.get(
      api(`/api/purchase-orders/${id}/carton-labels.pdf?format=${format}`), { responseType: 'blob' }));
  }

  /** The container is in: counts, damage, payment, and optionally the booking. */
  receivePurchaseOrder(id: number, receipt: Receipt): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${id}/receive`), receipt));
  }

  /** Earlier containers on which one product arrived short or damaged, newest first. */
  /** Damage or a shortage found while unpacking, booked against the container it came on. */
  reportAfterReceipt(orderId: number, body: {
    productId: number; locationId: number | null; quantity: number; kind: 'DAMAGED' | 'SHORTAGE'; note: string | null;
  }): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/receipt-reports`), body));
  }

  receiptIssues(productId: number, excludeOrderId?: number): Promise<ReceiptIssue[]> {
    const query = new URLSearchParams({ productId: String(productId) });
    if (excludeOrderId !== undefined) query.set('excludeOrderId', String(excludeOrderId));
    return firstValueFrom(this.http.get<ReceiptIssue[]>(api(`/api/purchase-orders/receipt-issues?${query}`)));
  }

  /** Historical shortages and damage, optionally narrowed to a reporting period or entity. */
  receiptVariances(filters: ReceiptVarianceFilters = {}): Promise<ReceiptVarianceReport> {
    const query = new URLSearchParams();
    if (filters.from) query.set('from', filters.from);
    if (filters.to) query.set('to', filters.to);
    if (filters.supplierId != null) query.set('supplierId', String(filters.supplierId));
    if (filters.productId != null) query.set('productId', String(filters.productId));
    if (filters.orderId != null) query.set('orderId', String(filters.orderId));
    const suffix = query.size ? `?${query}` : '';
    return firstValueFrom(this.http.get<ReceiptVarianceReport>(
      api('/api/purchase-orders/receipt-variances' + suffix)));
  }

  /** Supplies or clears the frozen receipt value for one legacy/unknown line. */
  setReceiptLineValue(orderId: number, lineId: number, unitValueEur: number | null): Promise<void> {
    return firstValueFrom(this.http.put<void>(
      api(`/api/purchase-orders/${orderId}/receipt-lines/${lineId}/value`), { unitValueEur }));
  }

  /** Books the usable pieces of a received container into stock - once. */
  bookPurchaseStock(id: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${id}/book-stock`), {}));
  }

  payments(orderId: number): Promise<PurchasePayment[]> {
    return firstValueFrom(this.http.get<PurchasePayment[]>(api(`/api/purchase-orders/${orderId}/payments`)));
  }

  purchaseReconciliation(orderId: number): Promise<PurchaseReconciliation> {
    return firstValueFrom(this.http.get<PurchaseReconciliation>(api(`/api/purchase-orders/${orderId}/reconciliation`)));
  }

  purchasePaymentsPdf(orderId: number): Promise<Blob> {
    return firstValueFrom(this.http.get(api(`/api/purchase-orders/${orderId}/payments/pdf`), { responseType: 'blob' }));
  }

  addPayment(orderId: number, payment: PurchasePaymentWrite): Promise<PurchasePayment> {
    return firstValueFrom(this.http.post<PurchasePayment>(api(`/api/purchase-orders/${orderId}/payments`), payment));
  }

  updatePayment(orderId: number, paymentId: number, payment: PurchasePaymentWrite): Promise<PurchasePayment> {
    return firstValueFrom(this.http.put<PurchasePayment>(api(`/api/purchase-orders/${orderId}/payments/${paymentId}`), payment));
  }

  deletePayment(orderId: number, paymentId: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/purchase-orders/${orderId}/payments/${paymentId}`)));
  }

  /** Notes a credit the supplier owes ('Tegoed leverancier'); returns the updated order. */
  addSupplierCredit(orderId: number, credit: SupplierCreditWrite): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/supplier-credits`), credit));
  }

  /** Corrects an open credit, marks it refunded, or undoes the refund (status OPEN). */
  updateSupplierCredit(orderId: number, creditId: number, changes: SupplierCreditUpdate): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.put<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/supplier-credits/${creditId}`), changes));
  }

  /** Removes an open credit. */
  deleteSupplierCredit(orderId: number, creditId: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.delete<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/supplier-credits/${creditId}`)));
  }

  /** Offsets an open credit as a supplier payment on another container of the same supplier. */
  offsetSupplierCredit(orderId: number, creditId: number, offset: SupplierCreditOffsetWrite): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(api(`/api/purchase-orders/${orderId}/supplier-credits/${creditId}/offset`), offset));
  }

  /** The invoices of a container (number, date, amount), with the payments that resolve to each. */
  invoices(orderId: number): Promise<PurchaseInvoice[]> {
    return firstValueFrom(this.http.get<PurchaseInvoice[]>(api(`/api/purchase-orders/${orderId}/invoices`)));
  }

  addInvoice(orderId: number, body: PurchaseInvoiceWrite): Promise<PurchaseInvoice> {
    return firstValueFrom(this.http.post<PurchaseInvoice>(api(`/api/purchase-orders/${orderId}/invoices`), body));
  }

  updateInvoice(orderId: number, invoiceId: number, body: PurchaseInvoiceWrite): Promise<PurchaseInvoice> {
    return firstValueFrom(this.http.put<PurchaseInvoice>(api(`/api/purchase-orders/${orderId}/invoices/${invoiceId}`), body));
  }

  /**
   * 'Toewijzen aan alle betalingen': every payment of the invoice's payee
   * (each payment in parts whole) points to this invoice, in one call.
   */
  assignInvoiceToAll(orderId: number, invoiceId: number): Promise<PurchaseInvoice[]> {
    return firstValueFrom(this.http.post<PurchaseInvoice[]>(api(`/api/purchase-orders/${orderId}/invoices/${invoiceId}/assign-all`), {}));
  }

  /**
   * A new invoice with its file in one call (multipart): the data is checked
   * before the file is kept, and the file goes to the container, never to a
   * payment. `assignAll` ('Voor alle deelbetalingen') points every payment of
   * the payee to it.
   */
  async addInvoiceWithFile(orderId: number, body: PurchaseInvoiceWrite, photoOrFile: File, assignAll: boolean): Promise<PurchaseInvoice> {
    const file = await imageAsPdf(photoOrFile);
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('payee', body.payee);
    form.append('number', body.number);
    form.append('invoiceDate', body.invoiceDate);
    form.append('amount', String(body.amount));
    form.append('currency', body.currency);
    if (body.amountEur != null) form.append('amountEur', String(body.amountEur));
    if (body.notes) form.append('notes', body.notes);
    form.append('assignAll', String(assignAll));
    return firstValueFrom(this.http.post<PurchaseInvoice>(api(`/api/purchase-orders/${orderId}/invoices`), form));
  }

  /** The file of an invoice that has none yet (multipart): it goes to the invoice, never to a payment. */
  async attachInvoiceFile(orderId: number, invoiceId: number, photoOrFile: File, assignAll = false): Promise<PurchaseInvoice> {
    const file = await imageAsPdf(photoOrFile);
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('assignAll', String(assignAll));
    return firstValueFrom(this.http.post<PurchaseInvoice>(api(`/api/purchase-orders/${orderId}/invoices/${invoiceId}/document`), form));
  }

  /** Removes the invoice data; its file stays with the container and the payments stay. */
  deleteInvoice(orderId: number, invoiceId: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/purchase-orders/${orderId}/invoices/${invoiceId}`)));
  }

  /** 'Inspectie via leverancier' on or off. Callers refresh the payment state; they never set the view from this answer. */
  setInspectionViaSupplier(orderId: number, value: boolean): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.put<PurchaseOrderView>(
      api(`/api/purchase-orders/${orderId}/inspection-via-supplier`), { value }));
  }

  /** Splits a payment over two to ten free bank transactions (one part per line), or links one matching line. */
  linkPaymentLines(paymentId: number, lines: { bankStatementLineId: number; amount?: number | null }[]): Promise<PaymentSplitResult> {
    return firstValueFrom(this.http.post<PaymentSplitResult>(
      api(`/api/purchase-payment-splits/${paymentId}/bank-lines`), { lines }));
  }

  /**
   * Links one bank transaction to the payment, which follows it (its day, and
   * its euro: a euro payment's amount with it): whole when it matches, a
   * smaller one carves the line's part out of it. A larger one needs the
   * owner's choice, sent as `higher`: ADJUST (the payment takes the
   * transaction's amount) or INSPECTION (the rest becomes the inspection paid
   * via the supplier on the same transaction) or FEE (the rest becomes
   * Transactiekosten of the container on the same transaction); without it
   * the server refuses. `withPaymentIds`: other open payments of the
   * container on the same transfer (the inspection paid with the goods) keep
   * their amounts and take the line's day. `feeEur`: that part of the line
   * becomes Transactiekosten, the payment follows the rest (a USD/CNY
   * payment its euro). The answer's `notice` says what followed.
   */
  linkPaymentPart(paymentId: number, bankStatementLineId: number, amount: number | null = null,
    options: { higher?: BankPartHigher | null; withPaymentIds?: readonly number[]; feeEur?: number | null; expectedOpenEur?: number | null } = {}): Promise<PaymentSplitResult> {
    const body: PaymentPartRequest = { bankStatementLineId, amount,
      ...(options.higher ? { higher: options.higher } : {}), ...(options.withPaymentIds?.length ? { withPaymentIds: options.withPaymentIds } : {}),
      ...(options.feeEur ? { feeEur: options.feeEur } : {}),
      ...(options.expectedOpenEur != null ? { expectedOpenEur: Math.round(Math.abs(options.expectedOpenEur) * 100) / 100 } : {}) };
    return firstValueFrom(this.http.post<PaymentSplitResult>(api(`/api/purchase-payment-splits/${paymentId}/bank-part`), body));
  }

  /** Splits the inspection paid via the supplier off a goods payment, on the same bank transaction. */
  splitInspection(paymentId: number, body: { amountEur: number; amount?: number | null; label?: string | null; expectedAmountEur: number }): Promise<PaymentSplitResult> {
    return firstValueFrom(this.http.post<PaymentSplitResult>(
      api(`/api/purchase-payment-splits/${paymentId}/inspection`), body));
  }

  /** Every payment on every container from a day on: what left the bank for purchasing. */
  setPaymentOrigin(paymentId: number, origin: PurchasePaymentOrigin | null): Promise<PurchasePaymentOrigin | null> {
    return origin === null
      ? firstValueFrom(this.http.delete<null>(api(`/api/purchase-payment-origins/${paymentId}`)))
      : firstValueFrom(this.http.put<PurchasePaymentOrigin>(api(`/api/purchase-payment-origins/${paymentId}`), origin));
  }

  purchasePayments(from?: string | null): Promise<PurchasePaymentRow[]> {
    if (!from) return this.lists.fresh('purchasePayments');
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    return firstValueFrom(this.http.get<PurchasePaymentRow[]>(api('/api/purchase-payments'), { params }));
  }

  documents(orderId: number): Promise<PurchaseDocument[]> {
    return firstValueFrom(this.http.get<PurchaseDocument[]>(api(`/api/purchase-orders/${orderId}/documents`)))
      .then((list) => list.map((doc) => ({ ...doc, orderId })));
  }

  addDocument(orderId: number, file: File, kind: DocumentKind, label: string | null, paymentId: number | null): Promise<PurchaseDocument> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('kind', kind);
    if (label) form.append('label', label);
    if (paymentId !== null) form.append('paymentId', String(paymentId));
    return firstValueFrom(this.http.post<PurchaseDocument>(api(`/api/purchase-orders/${orderId}/documents`), form))
      .then(async (doc) => {
        // A server before backend B1 (2026-10-19) stores the PI as OTHER without a word: taken back, and said, never an 'Andere' file nobody finds.
        if (kind === 'PROFORMA_INVOICE' && doc.kind !== 'PROFORMA_INVOICE') {
          await this.deleteDocument(orderId, doc.id).catch(() => undefined);
          throw Object.assign(new Error(PROFORMA_PENDING), { error: { message: PROFORMA_PENDING } });
        }
        return { ...doc, orderId };
      });
  }

  documentFile(orderId: number, documentId: number): Promise<Blob> {
    return firstValueFrom(this.http.get(api(`/api/purchase-orders/${orderId}/documents/${documentId}/file`), { responseType: 'blob' }));
  }

  renameDocument(orderId: number, documentId: number, label: string | null): Promise<PurchaseDocument> {
    return firstValueFrom(this.http.put<PurchaseDocument>(
      api(`/api/purchase-orders/${orderId}/documents/${documentId}/label`), { label }));
  }

  deleteDocument(orderId: number, documentId: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/purchase-orders/${orderId}/documents/${documentId}`)));
  }

  /** Pieces on the water, per product. */
  expectedStock(): Promise<ExpectedStock[]> {
    return firstValueFrom(this.http.get<ExpectedStock[]>(api('/api/purchase-orders/expected-stock')));
  }

  /**
   * What is coming per product, with every order behind it and the received containers that still wait for their
   * stock booking. A backend before 2026-11-10 ignores the parameter and answers as expectedStock() does.
   */
  incomingStock(): Promise<ExpectedStock[]> {
    return firstValueFrom(this.http.get<ExpectedStock[]>(api('/api/purchase-orders/expected-stock'), { params: { arrived: 'true' } }));
  }

  /** Copies the calculation to price a variant quickly. */
  duplicatePurchaseOrder(id: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(
      api(`/api/purchase-orders/${id}/duplicate`), {}));
  }

  deletePurchaseOrder(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/purchase-orders/${id}`)));
  }

  /** Off the working list into the archive tab; the order itself does not change. */
  archivePurchaseOrder(id: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(
      api(`/api/purchase-orders/${id}/archive`), {}));
  }

  unarchivePurchaseOrder(id: number): Promise<PurchaseOrderView> {
    return firstValueFrom(this.http.post<PurchaseOrderView>(
      api(`/api/purchase-orders/${id}/unarchive`), {}));
  }

  /**
   * Legt de berekende kostprijzen vast op de batches van deze container en op
   * de productkaarten. A product card that carries a newer container keeps its
   * cost unless its id is in overwriteNewerProductIds ("Ook op de productkaart").
   */
  applyLandedCosts(id: number, overwriteNewerProductIds: number[] = []): Promise<LandedCost> {
    return firstValueFrom(this.http.post<LandedCost>(
      api(`/api/purchase-orders/${id}/apply`), { overwriteNewerProductIds }));
  }
  /* ---- freight-rate log (dashboard market card) ---- */

  freightRates(): Promise<FreightRate[]> {
    return firstValueFrom(this.http.get<FreightRate[]>(api('/api/freight-rates')));
  }

  marketSourceStatuses(): Promise<MarketSourceStatus[]> {
    return firstValueFrom(this.http.get<MarketSourceStatus[]>(
        api('/api/freight-rates/market-sources')));
  }

  /** One extra lookup of a single market source right now, outside the daily cadence. */
  refreshMarketSource(code: string): Promise<MarketSourceStatus> {
    return firstValueFrom(this.http.post<MarketSourceStatus>(
        api(`/api/freight-rates/market-sources/${encodeURIComponent(code)}/refresh`), {}));
  }

  addFreightRate(route: string, usdPerContainer: number,
                 quotedOn: string | null = null): Promise<FreightRate> {
    return firstValueFrom(this.http.post<FreightRate>(api('/api/freight-rates'),
        { id: null, route, quotedOn, usdPerContainer }));
  }

  deleteFreightRate(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/freight-rates/${id}`)));
  }

}
