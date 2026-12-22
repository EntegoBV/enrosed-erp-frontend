import type { PricedLine, QuoteStatus, SalesOrder, SalesPaymentSummary, SalesOrderView, SalesWebOrderTermsState } from '../../core/api/models';

/**
 * Machine-readable source marker used by the public quote endpoint.
 *
 * Keep this out of customer-facing copy: the marker belongs to the internal
 * workflow only. A public request stays actionable until somebody sends it
 * as a real quote, so only a concept with this prefix counts as new work.
 */
export const WEBSITE_QUOTE_REQUEST_PREFIX = '[WEBSITE_AANVRAAG]';
const CARTON_CONFIRMATION_PREFIX = '[DOOSINHOUD_TE_BEPALEN]';

export interface WebsiteCartonRequest {
  productId: number | null;
  sku: string | null;
  cartons: number | null;
}

function splitWebsiteRequestNotes(notes: string): {
  machineLines: string[];
  visibleLines: string[];
} | null {
  const normalized = notes.trimStart();
  if (!normalized.startsWith(WEBSITE_QUOTE_REQUEST_PREFIX)) return null;

  const lines = normalized.split(/\r?\n/);
  return {
    machineLines: lines.filter((line, index) => (
      index === 0 || line.startsWith(CARTON_CONFIRMATION_PREFIX)
    )),
    visibleLines: lines.filter((line, index) => (
      index > 0 && !line.startsWith(CARTON_CONFIRMATION_PREFIX)
    )),
  };
}

export function isWebsiteQuoteRequest(order: SalesOrder | null | undefined): boolean {
  return order?.status === 'CONCEPT'
    && !!order.internalNotes?.trimStart().startsWith(WEBSITE_QUOTE_REQUEST_PREFIX);
}

/** The customer's original request stays customer-authored after the quote is sent or invoiced. */
export function hasWebsiteCustomerMessage(order: SalesOrder | null | undefined): boolean {
  return order?.salesChannel?.trim().toUpperCase() === 'WEBSITE'
    || !!order?.internalNotes?.trimStart().startsWith(WEBSITE_QUOTE_REQUEST_PREFIX);
}

/**
 * A website request: did the customer already see prices on the website before sending it? Stored at the intake
 * (`customerSawPrices`): a visitor without login only sees prices while "Prijzen tonen op de website" is on, a
 * logged-in customer always sees theirs. Before 5 October 2026 a request without login was not recorded.
 */
export function websitePricesSeen(view: SalesOrderView | null | undefined): { text: string; hint: string } {
  const seen = view?.customerSawPrices;
  if (seen === true) {
    return { text: 'klant heeft de prijzen al gezien',
      hint: 'De website toonde de klant prijzen bij het aanvragen: ingelogd de eigen prijzen, anders de lijstprijzen.' };
  }
  if (seen === false) {
    return { text: 'klant heeft nog geen prijzen gezien',
      hint: 'De website toonde de klant geen prijzen: “Prijzen tonen op de website” stond uit en de klant was niet ingelogd.' };
  }
  return { text: 'onbekend of de klant de prijzen al zag',
    hint: 'Niet bewaard: deze aanvraag kwam binnen vóór 5 oktober 2026, toen de website de prijzen nog kon tonen.' };
}

export function customerMessageIsReadOnly(view: SalesOrderView): boolean {
  return view.customerRequestMessageReadonly === true || hasWebsiteCustomerMessage(view.order);
}

export function originalCustomerMessage(view: SalesOrderView): string {
  return view.customerRequestMessageReadonly === true ? (view.customerRequestMessage ?? '') : (view.order.notes ?? '');
}

/** Hide the machine header while leaving any real team note editable. */
export function internalNotesForDisplay(order: SalesOrder | null | undefined): string {
  const notes = order?.internalNotes ?? '';
  const split = splitWebsiteRequestNotes(notes);
  return split ? split.visibleLines.join('\n') : notes;
}

/** Preserve the source/reference header when an admin edits the visible note. */
export function replaceInternalNotesForDisplay(
  order: SalesOrder | null | undefined,
  visibleNotes: string,
): string | null {
  const notes = order?.internalNotes ?? '';
  const split = splitWebsiteRequestNotes(notes);
  if (!split) return visibleNotes || null;

  const visible = visibleNotes.trim();
  return [...split.machineLines, ...(visible ? [visible] : [])].join('\n');
}

/**
 * Carton quantities submitted by the public site when the product master does
 * not yet contain a reliable pieces-per-carton value. The original marker is
 * deliberately kept in internalNotes; this parser only makes it useful to the
 * reviewer and never becomes a second source of truth.
 */
export function websiteCartonRequests(
  order: SalesOrder | null | undefined,
): WebsiteCartonRequest[] {
  const notes = order?.internalNotes ?? '';
  const split = splitWebsiteRequestNotes(notes);
  if (!split) return [];

  return split.machineLines.flatMap((line) => {
    if (!line.startsWith(CARTON_CONFIRMATION_PREFIX)) return [];
    const payload = line.slice(CARTON_CONFIRMATION_PREFIX.length).trim();
    const value = (key: string): string | null => {
      const match = payload.match(new RegExp(`(?:^|;\\s*)${key}=([^;]+)`));
      return match?.[1]?.trim() || null;
    };
    const productId = Number(value('productId'));
    const cartons = Number(value('cartons'));
    return [{
      productId: Number.isInteger(productId) && productId > 0 ? productId : null,
      sku: value('sku'),
      cartons: Number.isFinite(cartons) && cartons > 0 ? cartons : null,
    }];
  });
}

/* ---------------------------------------------------------------- website orders
 *
 * A website order is a document whose view carries a `webOrder` block: an
 * order placed by a logged-in customer. The block is the only key; the note
 * marker and the channel also sit on legacy requests and on copies. Against a
 * backend without the block every helper answers as for a plain document.
 */

type WebOrderView = Pick<SalesOrderView, 'webOrder'> | null | undefined;
type WebOrderDocumentView = (Pick<SalesOrderView, 'webOrder'> & { order: Pick<SalesOrder, 'status' | 'sentAt' | 'archivedAt'> }) | null | undefined;

export function isWebOrder(view: WebOrderView): boolean {
  return !!view?.webOrder;
}

/** Until staff take the order the customer may change or cancel it; the server decides. */
export function customerCanStillChange(view: WebOrderView): boolean {
  return !!view?.webOrder?.customerEditable;
}

/** Still open to the customer, and already changed by them at least once. */
export function customerRevised(view: WebOrderView): boolean {
  return customerCanStillChange(view) && (view?.webOrder?.revision ?? 0) > 1;
}

export function cancelledByCustomer(view: WebOrderView): boolean {
  return !!view?.webOrder?.customerCancelledAt;
}

/** Taken by staff and still a working concept: past "new", not yet sent, invoiced or closed. */
export function webOrderInProcessing(view: WebOrderDocumentView): boolean {
  return !!view?.webOrder?.processingStartedAt && view.order.status === 'CONCEPT' && !view.order.archivedAt;
}

/** What a staff mutation presents; always from the copy the acting screen shows. */
export function webOrderRevision(view: WebOrderView): number | null {
  return view?.webOrder?.revision ?? null;
}

/** A website order is deleted only once it is cancelled or declined: the customer sees it until then. */
export function webOrderDeletable(view: (Pick<SalesOrderView, 'webOrder'> & { order: Pick<SalesOrder, 'status'> }) | null | undefined): boolean {
  return !view?.webOrder || view.order.status === 'GEANNULEERD' || view.order.status === 'AFGEWEZEN';
}

/**
 * Verwijderen on a document screen. A website order: only once it is
 * cancelled or declined, whatever happened to it before. Any other document:
 * the screen's own rule for a never-used concept.
 */
export function documentDeletable(view: (Pick<SalesOrderView, 'webOrder'> & { order: Pick<SalesOrder, 'status'> }) | null | undefined,
                                  plainRule: () => boolean): boolean {
  if (!view) return false;
  return view.webOrder ? webOrderDeletable(view) : plainRule();
}

/** The compare state shown on screen: only once the order is taken and while it is not archived. */
export function webOrderTermsState(view: WebOrderDocumentView): SalesWebOrderTermsState | null {
  const order = view?.webOrder;
  if (!order?.processingStartedAt || view?.order.archivedAt) return null;
  return order.termsState ?? null;
}

/** Mirror of the server guard: invoicing without sending needs the ordered or the approved figures. */
export function webOrderInvoiceable(view: WebOrderView): boolean {
  const order = view?.webOrder;
  return !order || order.termsState === 'ORDER_EQUAL' || order.termsState === 'APPROVED';
}

/** A customer mail is due and did not leave; an old error alone does not count. */
export function webOrderMailDue(view: WebOrderView): boolean {
  return !!view?.webOrder?.mailDue;
}

/** The sent date of the order mail that can be sent once more, or null when there is none to repeat. */
export function webOrderMailRepeatable(view: WebOrderDocumentView): string | null {
  const order = view?.webOrder;
  if (!order || order.mailDue || view?.order.status !== 'CONCEPT' || view.order.sentAt || order.customerCancelledAt) return null;
  return (order.processingStartedAt ? order.processingMailSentAt : order.receivedMailSentAt) ?? null;
}

/**
 * The address hint tells staff how to handle a wrong address. It applies
 * while the order is a working concept; on a sent, closed, cancelled or
 * archived order and on a derived document there is nothing left to do with it.
 */
export function webOrderDeliveryHint(view: WebOrderDocumentView): boolean {
  return !!view?.webOrder && !view.webOrder.customerCancelledAt && view.order.status === 'CONCEPT' && !view.order.archivedAt;
}

/**
 * Where a website order stands between the customer and us on the list: one
 * pill, the first that applies. The two approval states tell a row that waits
 * on the customer apart from one that waits on us.
 */
export function webOrderListPill(view: WebOrderDocumentView): { label: string; cls: string } | null {
  if (!view?.webOrder) return null;
  if (cancelledByCustomer(view)) return { label: 'Door klant geannuleerd', cls: 'danger' };
  if (customerRevised(view)) return { label: 'Door klant gewijzigd', cls: 'blue' };
  if (customerCanStillChange(view)) return { label: 'Klant kan nog wijzigen', cls: 'gold' };
  const open = view.order.status === 'CONCEPT' || view.order.status === 'VERZONDEN' || view.order.status === 'BEKEKEN' || view.order.status === 'GEACCEPTEERD';
  const terms = webOrderTermsState(view);
  if (open && terms === 'RESEND_REQUIRED') return { label: view.order.status === 'GEACCEPTEERD' ? 'Gewijzigd na akkoord' : 'Opnieuw versturen', cls: 'gold' };
  if (terms === 'AWAITING_APPROVAL' && (view.order.status === 'VERZONDEN' || view.order.status === 'BEKEKEN')) return { label: 'Wacht op klant', cls: 'neutral' };
  if (webOrderInProcessing(view)) return { label: 'In verwerking', cls: 'neutral' };
  return null;
}

/** What still waits for a first look: legacy requests, and website orders nobody took yet. */
export function countsAsNewWebsiteItem(view: Pick<SalesOrderView, 'order' | 'webOrder'>): boolean {
  return isWebsiteQuoteRequest(view.order) && !webOrderInProcessing(view);
}

/** The customer changed or cancelled the order after this screen loaded it; the server wrote nothing. */
export function isWebOrderConflict(failure: unknown): boolean {
  const response = failure as { status?: number; error?: { code?: unknown } | string | null };
  const body = response?.error;
  return response?.status === 409 && !!body && typeof body === 'object' && body.code === 'WEB_ORDER_CHANGED';
}

/** One place for how a quote status looks. */
export const STATUS_LABEL: Record<QuoteStatus, string> = {
  CONCEPT: 'Concept',
  VERZONDEN: 'Verzonden',
  UITGEREIKT: 'Uitgereikt',
  BEKEKEN: 'Bekeken',
  WIJZIGING_GEVRAAGD: 'Wijziging gevraagd',
  GEACCEPTEERD: 'Geaccepteerd',
  AFGEWEZEN: 'Afgewezen',
  VERLOPEN: 'Verlopen',
  GEANNULEERD: 'Geannuleerd',
  BETAALD: 'Betaald',
};

/**
 * The customer on this quote received it: a sending makes the key of its page, and another customer on the quote drops
 * that key. The mail about a cancellation carries the page only while the quote is not back on concept.
 */
export function customerHasQuote(order: Pick<SalesOrder, 'sentAt' | 'portalToken'> | null | undefined): boolean {
  return !!order?.sentAt && !!order.portalToken;
}

/**
 * What a document's status reads as on screen. A quote that already has an
 * invoice is past its own statuses: it reads "Gefactureerd", whatever the
 * quote status still says.
 */
export function statusOf(view: { order: Pick<SalesOrder, 'status' | 'docType'>; invoicedAs?: string | null; invoicedAsId?: number | null; invoiceStatus?: QuoteStatus | null;
  paymentSummary?: (Pick<SalesPaymentSummary, 'status'> & Partial<Pick<SalesPaymentSummary, 'creditEur' | 'invoiceTotalEur'>>) | null; creditedEur?: number }): { label: string; cls: string } {
  if (view.order.docType === 'CREDITNOTA') return creditNoteStatus(view);
  if ((view.invoicedAsId || view.invoicedAs) && view.order.docType !== 'FACTUUR') {
    /* A draft invoice is not an invoice yet and has no number: the quote waits for it to go out. */
    return view.invoiceStatus === 'CONCEPT' ? { label: 'Factuur in concept', cls: 'gold' } : { label: 'Gefactureerd', cls: 'ok' };
  }
  // A payment summary also exists for drafts. It never proves that an invoice was issued.
  if (view.order.docType === 'FACTUUR' && ['UITGEREIKT', 'VERZONDEN', 'BEKEKEN', 'BETAALD'].includes(view.order.status)) {
    /* Fully credited: the credit notes took the whole claim back, whatever was paid. */
    const total = Math.abs(view.paymentSummary?.invoiceTotalEur ?? Number.NaN);
    if (Number.isFinite(total) && total > 0 && (view.creditedEur ?? 0) >= total - 0.005) return { label: 'Gecrediteerd', cls: 'neutral' };
    if (view.paymentSummary?.status === 'PARTIAL') return { label: 'Deels betaald', cls: 'gold' };
    if (view.paymentSummary?.status === 'PAID' || view.paymentSummary?.status === 'OVERPAID') return { label: 'Betaald', cls: 'ok' };
    if (view.order.status === 'UITGEREIKT') return { label: 'Uitgereikt · niet gemaild', cls: statusClass(view.order.status) };
  }
  return { label: STATUS_LABEL[view.order.status], cls: statusClass(view.order.status) };
}

/** A credit note's pill: money outranks the mail state (same rules as sales-credit-note.ts, kept here because this module only imports types). */
function creditNoteStatus(view: { order: Pick<SalesOrder, 'status'>; paymentSummary?: (Pick<SalesPaymentSummary, 'status'> & Partial<Pick<SalesPaymentSummary, 'creditEur'>>) | null }): { label: string; cls: string } {
  const status = view.order.status;
  if (status === 'CONCEPT') return { label: 'Concept', cls: 'neutral' };
  if (status === 'GEANNULEERD' || status === 'VERLOPEN' || status === 'AFGEWEZEN') return { label: STATUS_LABEL[status], cls: statusClass(status) };
  const summary = view.paymentSummary;
  if (status === 'BETAALD' || summary?.status === 'PAID' || summary?.status === 'OVERPAID') return { label: 'Afgehandeld', cls: 'ok' };
  if (summary && (summary.creditEur ?? 0) > 0) return { label: 'Tegoed open', cls: 'gold' };
  if (status === 'UITGEREIKT') return { label: 'Uitgereikt · niet gemaild', cls: 'rose' };
  return { label: 'Uitgereikt', cls: 'rose' };
}

export function statusClass(status: QuoteStatus): string {
  switch (status) {
    case 'GEACCEPTEERD': return 'ok';
    case 'BETAALD': return 'ok';
    case 'AFGEWEZEN': return 'danger';
    case 'WIJZIGING_GEVRAAGD': return 'gold';
    case 'VERZONDEN': return 'rose';
    case 'UITGEREIKT': return 'rose';
    case 'BEKEKEN': return 'blue';
    default: return 'neutral';
  }
}

/** Shipment planning never implies that a concept was issued or paid. */
export function fulfillmentStatusOf(view: Pick<SalesOrderView, 'order' | 'fulfillment' | 'invoicedAsId'>): { label: string; cls: string } | null {
  if (!view.fulfillment) return null;
  if (['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(view.order.status)) return { label: 'Levering vervallen', cls: 'neutral' };
  if (view.invoicedAsId && view.order.docType !== 'FACTUUR') return { label: 'Levering via factuur', cls: 'neutral' };
  if (view.order.goodsShippedAt || view.fulfillment.status === 'SHIPPED') return { label: 'Bestelling verzonden', cls: 'ok' };
  if (view.fulfillment.status === 'WAITING_FOR_STOCK') return { label: 'Wacht op voorraad', cls: 'gold' };
  return { label: view.fulfillment.part === 2 ? 'Nalevering gepland' : 'Eerste levering', cls: 'blue' };
}

/**
 * Does this quote lie with us or with the customer?
 *
 * On a list of dozens of orders the status alone is not enough: "Verzonden"
 * does not say whether to wait or to act. This is the question you ask on
 * every row, so the answer sits right next to it.
 */
export function actionNeeded(order: SalesOrder, awaitingResend = false, lines?: readonly DeliveryTermLine[] | null): string | null {
  if (order.status === 'WIJZIGING_GEVRAAGD') return 'Voorstel beoordelen';
  if (order.status === 'AFGEWEZEN') return 'Heropenen of laten';
  /* An adopted proposal outranks a plain draft: the customer is waiting.
     A plain concept gets no nag - inkoop stays quiet about those too. */
  if (order.status === 'CONCEPT' && awaitingResend) return 'Klant wacht op nieuwe versie';

  /* A sent quote with an open item waits on us, not on the customer. */
  const open = order.status === 'VERZONDEN' || order.status === 'BEKEKEN';
  if (open && order.deliveryTerms === 'TE_BEPALEN') {
    /* Filled in, not yet mailed: the state only turns AANGEVULD at the next sending. */
    return lines && !lines.some(lineAwaitsTerm) ? 'Levertermijn versturen' : 'Levertermijn invullen';
  }
  if (open && order.freight === 'TE_BEPALEN') return 'Vracht invullen';

  return null;
}

/** What {@link lineAwaitsTerm} reads from a priced line. */
export type DeliveryTermLine = Pick<PricedLine, 'productId' | 'description' | 'inStock' | 'deliveryWeek' | 'unavailable'>;

/**
 * A line the customer is still owed a delivery term for: deliverable, not in
 * stock and without a week. The same test the server applies when it sends
 * (QuoteService.mailParts), so a week filled in on the sent quote counts at once.
 */
export function lineAwaitsTerm(line: DeliveryTermLine): boolean {
  return line.unavailable !== true && !line.inStock && !line.deliveryWeek?.trim();
}

/**
 * A sent quote that left with "levertermijn te bepalen": the first line that
 * still needs its week, or 'send' once every line has one and only the mail is
 * missing (the server turns the state AANGEVULD at that sending). Null when
 * the quote owes the customer nothing.
 */
export function openDeliveryTerm<L extends DeliveryTermLine>(order: Pick<SalesOrder, 'status' | 'deliveryTerms'>,
                                                            lines: readonly L[]): { line: L } | 'send' | null {
  if ((order.status !== 'VERZONDEN' && order.status !== 'BEKEKEN') || order.deliveryTerms !== 'TE_BEPALEN') return null;
  const line = lines.find(lineAwaitsTerm);
  return line ? { line } : 'send';
}
