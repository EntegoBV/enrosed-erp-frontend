import type { PickCommand, PickInfo, ScanInput, ScanLine, ScanState } from '../../features/sales/scan/pallet-scan-model';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { API_BASE, api } from './api.config';
import { ShippingUpdate } from './sales-shipping';
import {
  CarrierCell, CarrierMarkup, CompanyProfile, Country, Customer, CustomerPortalLink, DiscountTier, FreightPricingStrategy, LanguageCode,
  NotificationFeed, PortalCatalogItem, PortalQuote, QuoteEvent, QuoteRevision, SalesOrder,
  SalesOrderView, SalesPayment, SalesPaymentRequest, IncomingPaymentRow, SalesPurpose, SalesPaymentPlan, Carrier, CarrierShipQuote, DocumentType, AuctionSettlementRequest, FromPurchaseOrderRequest,
  SalesSplitEligibility, SalesSplitRequest, SalesSplitPreview, SalesSplitCommitRequest, SalesSplitResult,
  CreditNoteProposal, CreditNoteRequest, SalesAdvanceInvoiceRequest, WebOrderAgreement, LoadRecordView, LoadUnit,
} from './models';
import {
  PackingSlipPdfOptions, SalesPdfOptions, packingSlipPdfQuery, salesPdfQuery,
} from './sales-pdf-options';

export interface WebsiteQuoteSettings {
  pricesVisible: boolean;
}

/**
 * The website-order revision a staff mutation presents. Always the one of the
 * copy the calling screen shows, never a shared or refreshed copy: the server
 * refuses a stale one instead of overwriting the customer's change. Nothing is
 * sent for a document that is no website order.
 */
function revisionQuery(webOrderRevision: number | null | undefined): string {
  return typeof webOrderRevision === 'number' ? `?webOrderRevision=${webOrderRevision}` : '';
}

/**
 * The query of a save. heightPicked says the pallet height in the body was changed on this screen:
 * the server takes a 220 cm without that mark for the echo of a screen from before 2026-11-10 (it sent
 * the height it held with every save, and its "Standaard" meant 220) and keeps the stored height. A
 * server from before that day ignores the mark.
 */
function saveQuery(webOrderRevision: number | null | undefined, heightPicked: boolean): string {
  const revision = revisionQuery(webOrderRevision);
  return heightPicked ? `${revision}${revision ? '&' : '?'}heightPicked=true` : revision;
}

/**
 * A line's applied order step (unitsPerOrderStep) is stamped by the server
 * when it rounds, its stock cost (stockCostEur) at shipment; neither travels
 * back, so a client cannot choose them. The per-piece choice (perPiece) is
 * the client's to send and travels as it is.
 */
function orderWriteBody(order: SalesOrder): SalesOrder {
  if (!order.lines?.some((line) => 'unitsPerOrderStep' in line || 'stockCostEur' in line)) return order;
  return { ...order, lines: order.lines.map(({ unitsPerOrderStep: _stamp, stockCostEur: _stock, ...line }) => line) };
}

@Injectable({ providedIn: 'root' })
export class SalesApi {
  private readonly http = inject(HttpClient);

  /* ------------------------------------------------------------ klanten */

  customers(): Promise<Customer[]> {
    return firstValueFrom(this.http.get<Customer[]>(api('/api/customers')));
  }

  createCustomer(customer: Customer): Promise<Customer> {
    return firstValueFrom(this.http.post<Customer>(api('/api/customers'), customer));
  }

  updateCustomer(id: number, customer: Customer): Promise<Customer> {
    return firstValueFrom(this.http.put<Customer>(api(`/api/customers/${id}`), customer));
  }

  deleteCustomer(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/customers/${id}`)));
  }

  /* ------------------------------------------------ bedrijfsgegevens */

  company(): Promise<CompanyProfile> {
    return firstValueFrom(this.http.get<CompanyProfile>(api('/api/company')));
  }

  saveCompany(profile: CompanyProfile): Promise<CompanyProfile> {
    return firstValueFrom(this.http.put<CompanyProfile>(api('/api/company'), profile));
  }

  websiteQuoteSettings(): Promise<WebsiteQuoteSettings> {
    return firstValueFrom(this.http.get<WebsiteQuoteSettings>(api('/api/website/quote-settings')));
  }

  saveWebsiteQuoteSettings(settings: WebsiteQuoteSettings): Promise<WebsiteQuoteSettings> {
    return firstValueFrom(this.http.put<WebsiteQuoteSettings>(api('/api/website/quote-settings'), settings));
  }

  /* ------------------------------------------------- landen en staffels */

  countries(): Promise<Country[]> {
    return firstValueFrom(this.http.get<Country[]>(api('/api/countries')));
  }

  saveCountry(country: Country): Promise<Country> {
    return firstValueFrom(this.http.put<Country>(api('/api/countries'), country));
  }

  deleteCountry(code: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/countries/${code}`)));
  }

  tiers(scope: 'LINE' | 'ORDER'): Promise<DiscountTier[]> {
    return firstValueFrom(this.http.get<DiscountTier[]>(api(`/api/discount-tiers/${scope}`)));
  }

  saveTiers(scope: 'LINE' | 'ORDER', tiers: DiscountTier[]): Promise<DiscountTier[]> {
    return firstValueFrom(
      this.http.put<DiscountTier[]>(api(`/api/discount-tiers/${scope}`), tiers));
  }

  productTiers(productId: number): Promise<DiscountTier[]> {
    return firstValueFrom(this.http.get<DiscountTier[]>(
      api(`/api/discount-tiers/LINE/products/${productId}`)));
  }

  saveProductTiers(productId: number, tiers: DiscountTier[]): Promise<DiscountTier[]> {
    return firstValueFrom(this.http.put<DiscountTier[]>(
      api(`/api/discount-tiers/LINE/products/${productId}`), tiers));
  }

  /* ------------------------------------------------------ verkooporders */

  orders(): Promise<SalesOrderView[]> {
    return firstValueFrom(this.http.get<SalesOrderView[]>(api('/api/sales-orders')));
  }

  order(id: number): Promise<SalesOrderView> {
    return firstValueFrom(this.http.get<SalesOrderView>(api(`/api/sales-orders/${id}`)));
  }

  splitEligibility(id: number): Promise<SalesSplitEligibility> {
    return firstValueFrom(this.http.get<SalesSplitEligibility>(api(`/api/sales-orders/${id}/split`)));
  }

  /** Prices both proposed deliveries without changing the saved order. */
  previewSplit(id: number, body: SalesSplitRequest): Promise<SalesSplitPreview> {
    return firstValueFrom(this.http.post<SalesSplitPreview>(api(`/api/sales-orders/${id}/split/preview`), body));
  }

  splitOrder(id: number, body: SalesSplitCommitRequest): Promise<SalesSplitResult> {
    return firstValueFrom(this.http.post<SalesSplitResult>(api(`/api/sales-orders/${id}/split`), body));
  }

  markFulfillmentReady(id: number): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/fulfillment-ready`), {}));
  }

  createOrder(customerId: number, countryCode: string | null,
              incoterm: string, docType: DocumentType = 'OFFERTE'): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api('/api/sales-orders'),
      { customerId, countryCode, incoterm, docType }));
  }

  /** Ties a document to the container a partner co-finances; a null container cuts the tie. */
  setPartnerDeal(id: number, body: { purchaseOrderId: number | null; sharePct: number | null; reference: string | null; purpose?: SalesPurpose; paymentPlan?: SalesPaymentPlan }): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(api(`/api/sales-orders/${id}/partner-deal`), body));
  }

  /** Atomically creates a regular quote or partner draft invoices. For a term plan, returns its first invoice; all invoices are on the purchase schedule. */
  createFromPurchaseOrder(body: FromPurchaseOrderRequest): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api('/api/sales-orders/from-purchase-order'), body));
  }

  /** The auction settlement of a partner container: our financed cost and profit share, per product. */
  createAuctionSettlement(body: AuctionSettlementRequest): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api('/api/sales-orders/auction-settlement'), body));
  }

  /** A concept voorschotfactuur on a regular quote: a percentage of its total excl. VAT, or an amount. Nothing is sent. */
  createAdvanceInvoice(quoteId: number, body: SalesAdvanceInvoiceRequest,
                       webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/${quoteId}/advance-invoice${revisionQuery(webOrderRevision)}`), body));
  }

  /**
   * Creates an unsent draft invoice and archives its source quote; retries reuse the linked invoice. With advances it is the slotfactuur.
   * `agreedOutsideLink`: staff confirmed the customer agreed outside the quote link; a sent quote without an answer needs it.
   */
  createInvoiceFrom(quoteId: number, webOrderRevision?: number | null, agreedOutsideLink = false): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${quoteId}/invoice${revisionQuery(webOrderRevision)}`),
        agreedOutsideLink ? { agreedOutsideLink: true } : {}));
  }

  /** belowMinimumAccepted: staff answered "Toch …" to a concept under the minimum order (sales-invoice-minimum.ts). */
  markInvoiceSent(id: number, belowMinimumAccepted = false): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/mark-sent`), belowMinimumAccepted ? { belowMinimumAccepted } : {}));
  }

  payments(id: number): Promise<SalesPayment[]> {
    return firstValueFrom(this.http.get<SalesPayment[]>(api(`/api/sales-orders/${id}/payments`)));
  }
  addPayment(id: number, body: SalesPaymentRequest): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/payments`), body));
  }
  updatePayment(id: number, paymentId: number, body: SalesPaymentRequest): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(api(`/api/sales-orders/${id}/payments/${paymentId}`), body));
  }
  deletePayment(id: number, paymentId: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/sales-orders/${id}/payments/${paymentId}`)));
  }
  incomingPayments(from?: string): Promise<IncomingPaymentRow[]> {
    const query = from ? `?from=${encodeURIComponent(from)}` : '';
    return firstValueFrom(this.http.get<IncomingPaymentRow[]>(api(`/api/incoming-payments${query}`)));
  }

  issueInvoice(id: number, belowMinimumAccepted = false): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/issue`), belowMinimumAccepted ? { belowMinimumAccepted } : {}));
  }

  markInvoicePaid(id: number): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/mark-paid`), {}));
  }

  /** Books the shipped goods out of stock; the server refuses to do it twice. */
  shipGoods(id: number): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/ship-goods`), {}));
  }

  /* ------------------------------------------------------- creditnota's */

  /** What may still be credited on an issued invoice, with the container's receipt shortage as suggestion. */
  creditNoteProposal(invoiceId: number): Promise<CreditNoteProposal> {
    return firstValueFrom(
      this.http.get<CreditNoteProposal>(api(`/api/sales-orders/${invoiceId}/credit-note-proposal`)));
  }

  /** Creates a CONCEPT credit note on an issued invoice; the server numbers it CN-{jaar}-{nr}. */
  createCreditNote(invoiceId: number, body: CreditNoteRequest): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${invoiceId}/credit-note`), body));
  }

  /**
   * Verrekent an issued credit note with an open invoice of the same customer;
   * null takes the maximum. Returns the credit note; the caller refetches the invoice.
   */
  applyCredit(creditId: number, invoiceId: number, amountEur: number | null = null): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${creditId}/apply-to/${invoiceId}`), { amountEur }));
  }

  /** Books the credited pieces back into stock, once; the server refuses partner credit notes. */
  returnGoods(id: number): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/return-goods`), {}));
  }

  /* -------------------------------------------------- verzendorganisaties */

  carriers(): Promise<Carrier[]> {
    return firstValueFrom(this.http.get<Carrier[]>(api('/api/carriers')));
  }

  saveCarrier(carrier: Carrier): Promise<Carrier> {
    return carrier.id == null
      ? firstValueFrom(this.http.post<Carrier>(api('/api/carriers'), carrier))
      : firstValueFrom(this.http.put<Carrier>(api(`/api/carriers/${carrier.id}`), carrier));
  }

  saveCarrierMarkup(id: number, previous: CarrierMarkup, markup: CarrierMarkup): Promise<Carrier> {
    return firstValueFrom(this.http.put<Carrier>(api(`/api/carriers/${id}/markup`), { previous, markup }));
  }

  carrierPrices(id: number, laneId: number): Promise<(CarrierCell | null)[][]> {
    return firstValueFrom(this.http.get<(CarrierCell | null)[][]>(api(`/api/carriers/${id}/lanes/${laneId}/prices`)));
  }

  deleteCarrier(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/carriers/${id}`)));
  }

  /** Prices one shipment against a staffel; the editor shows the breakdown. */
  carrierQuote(id: number, params: { country: string; postcode: string | null;
               pallets: number; palletType: string; weightKg: number | null }):
      Promise<CarrierShipQuote | null> {
    const query = new URLSearchParams({
      country: params.country,
      postcode: params.postcode ?? '',
      pallets: String(params.pallets),
      palletType: params.palletType,
      ...(params.weightKg != null ? { weightKg: String(params.weightKg) } : {}),
    });
    return firstValueFrom(this.http.get<CarrierShipQuote | null>(
      api(`/api/carriers/${id}/quote?${query}`)));
  }

  /** Prices the order as it stands on screen, without saving. */
  previewOrder(id: number, order: SalesOrder): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/preview`), orderWriteBody(order)));
  }

  updateOrder(id: number, order: SalesOrder, webOrderRevision?: number | null, heightPicked = false,
              shipmentConfirmation?: string): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(
      api(`/api/sales-orders/${id}${saveQuery(webOrderRevision, heightPicked)}`), orderWriteBody(order),
      { params: shipmentConfirmation ? { shipmentConfirmation } : {} }));
  }

  /** Changes only delivery promises; safe after the commercial quote is locked. */
  updateDeliveryTerms(id: number,
                      lines: { productId: number; deliveryWeek: string | null }[],
                      webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(
      api(`/api/sales-orders/${id}/delivery-terms${revisionQuery(webOrderRevision)}`), { lines }));
  }

  /** Changes only the open freight item; prices and quantities stay locked. */
  updateFreight(id: number, state: 'BEREKEND' | 'TE_BEPALEN' | 'AANGEVULD',
                manualFreightEur: number | null,
                freightPricingStrategy: FreightPricingStrategy | null,
                freightRatePerCbmEur: number | null,
                freightCarrierId: number | null = null,
                webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(
      api(`/api/sales-orders/${id}/freight${revisionQuery(webOrderRevision)}`), {
        state, manualFreightEur, freightPricingStrategy, freightRatePerCbmEur, freightCarrierId,
      }));
  }

  updateShipping(id: number, shipping: ShippingUpdate, webOrderRevision?: number | null, heightPicked = false): Promise<SalesOrderView> {
    return firstValueFrom(this.http.put<SalesOrderView>(
      api(`/api/sales-orders/${id}/shipping${saveQuery(webOrderRevision, heightPicked)}`), shipping));
  }

  duplicateOrder(id: number): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/duplicate`), {}));
  }

  deleteOrder(id: number, webOrderRevision?: number | null): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/sales-orders/${id}${revisionQuery(webOrderRevision)}`)));
  }

  /** Off the working list into the archive tab; the document itself does not change. */
  archiveOrder(id: number, webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/archive${revisionQuery(webOrderRevision)}`), {}));
  }

  unarchiveOrder(id: number, webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/unarchive${revisionQuery(webOrderRevision)}`), {}));
  }

  /* ------------------------------------------------- websitebestellingen */

  /**
   * Closes a website order for the customer and mails them. Pass the revision
   * of the copy the screen shows: a stale one is refused, nothing is taken.
   */
  takeIntoProcessing(id: number, webOrderRevision: number | null): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/${id}/take-into-processing${revisionQuery(webOrderRevision)}`), {}));
  }

  /** Sends the customer mail that is due and unsent; with repeat the last order mail goes out once more. */
  resendWebOrderMails(id: number, repeat = false): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/${id}/web-order/mails${repeat ? '?repeat=true' : ''}`), {}));
  }

  /**
   * "Leveradres overnemen": fills the empty address fields of the customer
   * record (street, postal code, city; never the country) from the delivery
   * address of this document. `confirmed` is the whole `takeover` address
   * staff saw, also the parts the record already has; the server refuses
   * (409) when it would offer another address by now. Deliberately without a revision: it never takes a website order
   * into processing and does not touch the order.
   */
  takeCustomerAddressFromDelivery(id: number, confirmed: { address: string; postalCode: string; city: string }): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/${id}/customer-address-from-delivery`), confirmed));
  }

  /* ----------------------------------------------------------- offertes */

  /** Builds the PDF, mails it to the customer and marks the quote sent. */
  sendQuote(id: number, message: string, webOrderRevision?: number | null, belowMinimumAccepted = false): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/send${revisionQuery(webOrderRevision)}`),
        belowMinimumAccepted ? { message, belowMinimumAccepted } : { message }));
  }

  /**
   * "Factuur versturen" on a taken website order: the server records how the
   * customer agreed (only for other figures than the ordered ones), makes the
   * invoice and mails it, all or nothing. Answers the invoice.
   */
  invoiceWebOrder(id: number, body: { agreedVia: WebOrderAgreement | null; message: string; belowMinimumAccepted?: boolean },
                  webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/web-order/invoice${revisionQuery(webOrderRevision)}`), body));
  }

  /** Withdraws an open quote; with notify the customer gets a mail with the portal link. */
  cancelQuote(id: number, message: string, notifyCustomer: boolean,
              webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/${id}/cancel${revisionQuery(webOrderRevision)}`), { message, notifyCustomer }));
  }

  /** Puts a rejected, expired or cancelled quote back on concept. */
  reopenQuote(id: number, webOrderRevision?: number | null): Promise<SalesOrderView> {
    return firstValueFrom(
      this.http.post<SalesOrderView>(api(`/api/sales-orders/${id}/reopen${revisionQuery(webOrderRevision)}`), {}));
  }

  /** A manual export can choose its language and visible customer-facing detail. */
  quotePdf(id: number, options: SalesPdfOptions | LanguageCode = {}): Promise<Blob> {
    const query = salesPdfQuery(typeof options === 'string' ? { language: options } : options);
    return firstValueFrom(
      this.http.get(api(`/api/sales-orders/${id}/pdf?${query}`), { responseType: 'blob' }));
  }

  /**
   * The same download with the load plan in 3D (2026-12-11): the pictures of the order's pallets go in the body
   * (order-load-snapshot.ts), the switches in the query as on the GET. Nothing is stored.
   */
  quotePdfWithLoadPlan(id: number, options: SalesPdfOptions, loadPlan: unknown): Promise<Blob> {
    const query = salesPdfQuery(options);
    return firstValueFrom(
      this.http.post(api(`/api/sales-orders/${id}/pdf?${query}`), { loadPlan }, { responseType: 'blob' }));
  }

  /** Price-free packing slip, with optional outer-carton and barcode details. */
  packingSlip(id: number, options: PackingSlipPdfOptions = {}): Promise<Blob> {
    const query = packingSlipPdfQuery(options);
    return firstValueFrom(this.http.get(
      api(`/api/sales-orders/${id}/packing-slip?${query}`), { responseType: 'blob' }));
  }

  /** The order's laadindeling; null when none is kept (204). */
  async loadRecord(id: number): Promise<LoadRecordView | null> {
    const record = await firstValueFrom(this.http.get<LoadRecordView | null>(api(`/api/sales-orders/${id}/load-record`)));
    return record && Array.isArray(record.units) ? record : null;
  }

  /**
   * Keeps the laadindeling (an empty list removes it). baseSavedAt: the savedAt it was opened on, null when there was
   * none; the server answers 409 when it changed since. Left out, nothing is checked.
   */
  async saveLoadRecord(id: number, units: LoadUnit[], baseSavedAt?: string | null): Promise<LoadRecordView | null> {
    const body = baseSavedAt === undefined ? { units } : { units, baseSavedAt };
    const record = await firstValueFrom(this.http.put<LoadRecordView | null>(api(`/api/sales-orders/${id}/load-record`), body));
    return record && Array.isArray(record.units) && record.units.length ? record : null;
  }

  clearLoadRecord(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/sales-orders/${id}/load-record`)));
  }

  palletScan(id: number): Promise<ScanState> {
    return firstValueFrom(this.http.get<ScanState>(api('/api/sales-orders/' + id + '/pallet-scan')));
  }

  pickSessions(): Promise<PickInfo[]> {
    return firstValueFrom(this.http.get<PickInfo[]>(api('/api/sales-orders/pick-sessions')));
  }

  pickSession(id: string, command?: PickCommand | ScanInput): Promise<ScanState> {
    const url = api('/api/sales-orders/pick-sessions/' + encodeURIComponent(id));
    return firstValueFrom(command ? this.http.post<ScanState>(url, command) : this.http.get<ScanState>(url));
  }

  pickArticle(sku: string): Promise<ScanLine> {
    return firstValueFrom(this.http.get<ScanLine>(api('/api/sales-orders/pick-sessions/article'), { params: { sku } }));
  }

  pickCarton(id: number, input: ScanInput): Promise<ScanState> {
    return firstValueFrom(this.http.post<ScanState>(api('/api/sales-orders/' + id + '/pallet-scan'), input));
  }

  scannedPackingSlip(id: number, revision: number): Promise<Blob> {
    return firstValueFrom(this.http.get(
      api(`/api/sales-orders/${id}/pallet-scan/packing-slip?revision=${revision}`), { responseType: 'blob' }));
  }

  /**
   * Server-owned public URL, only present for a genuinely sent and currently
   * visible customer portal. Never derive this URL from a token in the UI.
   */
  portalLink(id: number): Promise<CustomerPortalLink> {
    return firstValueFrom(
      this.http.get<CustomerPortalLink>(
        api(`/api/sales-orders/${id}/portal-link`)));
  }

  /* -------------------------------------------------------- wijzigingen */

  pendingRevisions(): Promise<QuoteRevision[]> {
    return firstValueFrom(
      this.http.get<QuoteRevision[]>(api('/api/sales-orders/revisions/pending')));
  }

  revisionsFor(orderId: number): Promise<QuoteRevision[]> {
    return firstValueFrom(
      this.http.get<QuoteRevision[]>(api(`/api/sales-orders/${orderId}/revisions`)));
  }

  approveRevision(revisionId: number, handledBy: string, message: string): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/revisions/${revisionId}/approve`), { handledBy, message }));
  }

  rejectRevision(revisionId: number, handledBy: string, message: string): Promise<SalesOrderView> {
    return firstValueFrom(this.http.post<SalesOrderView>(
      api(`/api/sales-orders/revisions/${revisionId}/reject`), { handledBy, message }));
  }

  /** The history of a quote, oldest step first. */
  history(id: number): Promise<QuoteEvent[]> {
    return firstValueFrom(this.http.get<QuoteEvent[]>(api(`/api/sales-orders/${id}/history`)));
  }

  /* ---------------------------------------------------------- meldingen */

  /** What is waiting on us, for the bell in the top right. */
  notifications(): Promise<NotificationFeed> {
    return firstValueFrom(this.http.get<NotificationFeed>(api('/api/notifications')));
  }

  /** Website login requests waiting for approval; counted beside the bell, not in its feed. */
  loginRequestSummary(): Promise<{ pending: number; intakeFull: boolean; intakeFullSources?: string[] }> {
    return firstValueFrom(this.http.get<{ pending: number; intakeFull: boolean; intakeFullSources?: string[] }>(
      api('/api/login-requests/summary')));
  }

  /* ------------------------------------------------------------ portaal */

  /** @param language language the customer picked; empty for their own. */
  portalQuote(token: string, language?: LanguageCode): Promise<PortalQuote> {
    const query = language ? `?language=${encodeURIComponent(language)}` : '';
    return firstValueFrom(this.http.get<PortalQuote>(api(`/api/portal/${token}${query}`)))
      .then((quote) => ({
        ...quote,
        /* The lines carry the staff photo path, which needs a login and the
           API origin. The portal swaps in its own public token URL. */
        lines: quote.lines.map((line) => ({
          ...line,
          photoUrl: line.photoUrl ? this.portalPhotoUrl(token, line.productId) : null,
        })),
      }));
  }

  /** Products the customer can add, with the price this order charges. */
  portalCatalog(token: string, language?: LanguageCode): Promise<PortalCatalogItem[]> {
    const query = language ? `?language=${encodeURIComponent(language)}` : '';
    return firstValueFrom(
      this.http.get<PortalCatalogItem[]>(api(`/api/portal/${token}/products${query}`)),
    ).then((items) => items.map((item) => ({
      ...item,
      /* The API returns a relative public path. The portal and API have
         different production origins, so hand the picker an absolute URL. */
      photoUrl: item.photoUrl ? this.portalPhotoUrl(token, item.productId) : null,
    })));
  }

  portalPhotoUrl(token: string, productId: number): string {
    return `${API_BASE}/api/portal/${token}/products/${productId}/photo`;
  }

  portalPdfUrl(token: string): string {
    return `${API_BASE}/api/portal/${token}/pdf`;
  }

  portalAccept(token: string, signedByName: string, message: string): Promise<PortalQuote> {
    return firstValueFrom(
      this.http.post<PortalQuote>(api(`/api/portal/${token}/accept`), { signedByName, message }));
  }

  portalReject(token: string, message: string): Promise<PortalQuote> {
    return firstValueFrom(
      this.http.post<PortalQuote>(api(`/api/portal/${token}/reject`), { message }));
  }

  /** The customer withdraws their change proposal. */
  portalWithdraw(token: string): Promise<PortalQuote> {
    return firstValueFrom(
      this.http.post<PortalQuote>(api(`/api/portal/${token}/withdraw`), {}));
  }

  portalPropose(token: string, proposedBy: string, message: string,
                lines: { productId: number; quantity: number; note: string | null }[]
  ): Promise<PortalQuote> {
    return firstValueFrom(this.http.post<PortalQuote>(
      api(`/api/portal/${token}/propose`), { proposedBy, message, lines }));
  }
}
