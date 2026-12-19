import type { InboxMoment } from '../core/api/inbox-api';
import type { QuoteEvent, SalesOrderView } from '../core/api/models';

export interface MailRecord {
  key: string;
  sentAt: string;
  subject: string;
  detail: string | null;
  orderId: number;
}

/** A send recorded by the ERP can have no copy in the connected mailbox.
 * Keep the historic recipient. Invoices and credit notes can also be marked
 * sent manually, so their document status alone is not evidence of mail. */
function confirmation(key: string, orderId: number, number: string | null, at: string,
                      sent: boolean, cancelled: boolean, summary: string | null, detail: string | null): MailRecord | null {
  const quote = number ? 'Offerte ' + number : 'Offerte';
  if (sent && detail?.startsWith('Naar ')) {
    return { key, orderId, sentAt: at, subject: quote, detail };
  }
  const recipient = cancelled && summary?.match(/^Offerte geannuleerd, klant verwittigd op (.+)$/)?.[1];
  return recipient ? { key, orderId, sentAt: at, subject: 'Annulering · ' + quote, detail: 'Naar ' + recipient } : null;
}

export function customerRecords(moments: readonly InboxMoment[]): MailRecord[] {
  return moments.flatMap(event => {
    if (event.documentType !== 'OFFERTE' || !event.documentId || event.byCustomer) return [];
    return confirmation(event.key, event.documentId, event.documentNumber, event.at, event.kind === 'SENT',
      event.kind === 'CANCELLED', event.summary, event.detail) ?? [];
  });
}

export function salesRecords(view: SalesOrderView, history: readonly QuoteEvent[]): MailRecord[] {
  const { order, webOrder } = view;
  if (order.docType && order.docType !== 'OFFERTE') return [];
  const records = history.flatMap(event => {
    if (event.salesOrderId !== order.id || event.byCustomer) return [];
    return confirmation('e' + event.id, order.id, order.number, event.at, event.type === 'VERSTUURD',
      event.type === 'GEANNULEERD', event.summary, event.detail) ?? [];
  });
  // The login on a web order is not necessarily the address the mail went to.
  if (webOrder?.receivedMailSentAt) records.push({ key: 'received', orderId: order.id,
    sentAt: webOrder.receivedMailSentAt, subject: 'Ontvangstbevestiging bestelling', detail: null });
  if (webOrder?.processingMailSentAt) records.push({ key: 'processing', orderId: order.id,
    sentAt: webOrder.processingMailSentAt, subject: 'Bestelling in verwerking', detail: null });
  return records;
}
