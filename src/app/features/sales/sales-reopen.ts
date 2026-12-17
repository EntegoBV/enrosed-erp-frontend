import type { SalesOrderView } from '../../core/api/models';
import { salesNumber } from '../../shared/sales-number';
import { escapeHtml, type Ui } from '../../shared/ui';

/**
 * Local visibility only: the API also checks retained receipts and dependent
 * settlements. An invoice with a live credit note (concept included) stays
 * as it is; a credit note whose goods went back into stock stays issued.
 * A website order the customer cancelled stays cancelled: they ordered anew
 * or not at all, and the server refuses the reopen.
 */
export function canReopenSalesDocument(view: SalesOrderView | null | undefined): boolean {
  if (!view) return false;
  const order = view.order;
  // A normal shipment remains booked throughout the draft. The save reconciles confirmed differences only.
  const shippedInvoice = order.docType === 'FACTUUR' && (order.purpose ?? 'STANDARD') === 'STANDARD'
    && !order.partnerPurchaseOrderId && !view.reportBacked && !view.fulfillment && !view.advanceBilling;
  return ['VERZONDEN', 'UITGEREIKT', 'BEKEKEN', 'AFGEWEZEN', 'VERLOPEN', 'GEANNULEERD'].includes(order.status)
    && !order.archivedAt && !order.paidAt && (!order.goodsShippedAt || shippedInvoice) && !order.signedByName && !order.goodsReturnedAt
    && !(view.paymentSummary?.payments?.length)
    && !(view.creditNotes?.length)
    && !((order.docType ?? 'OFFERTE') === 'OFFERTE' && view.invoicedAsId)
    && !view.webOrder?.customerCancelledAt;
}

export const SHIPPED_DRAFT_NOTE = 'De levering blijft geboekt. Wijzig je producten of aantallen, dan bevestig je bij het opslaan eerst het voorraadverschil.';

export function reopenMessage(view: SalesOrderView): string {
  const number = escapeHtml(salesNumber(view.order));
  const delivery = view.order.goodsShippedAt ? ' ' + SHIPPED_DRAFT_NOTE : '';
  return `<b>${number}</b> wordt opnieuw bewerkbaar. De eerdere verzending blijft in de historiek. Er wordt geen e-mail verstuurd.${delivery}`;
}

interface ShipmentChange {
  sku: string | null;
  name: string;
  before: number;
  after: number;
  unitPieces: number;
}

/** The server compares the stored shipment with the rounded lines. Retrying the same frozen
 * request is safe only with the confirmation belonging to exactly this difference. */
export async function saveWithShipmentCheck(ui: Ui, number: string,
    save: (confirmation?: string) => Promise<SalesOrderView>): Promise<SalesOrderView | null> {
  try {
    return await save();
  } catch (failure: unknown) {
    const response = failure as { status?: number; error?: {
      code: string; changes: ShipmentChange[]; confirmation: string;
    } } | null;
    const body = response?.error;
    if (response?.status !== 409 || body?.code !== 'SHIPMENT_CORRECTION_REQUIRED'
      || !body.confirmation || !body.changes?.length) throw failure;
    const rows = body.changes.map(change => {
      const delta = change.before - change.after;
      const label = escapeHtml([change.sku, change.name].filter(Boolean).join(' · '));
      const units = change.unitPieces > 1 ? ` (× ${change.unitPieces} stuks)` : ' stuks';
      return `<b>${label}</b><br>Factuur ${change.before} → ${change.after} · <b>voorraad ${delta > 0 ? '+' : '−'}${Math.abs(delta)}${units}</b>`;
    });
    const approved = await new Promise<boolean>(resolve => ui.confirm({
      title: 'Voorraadverschil bevestigen',
      message: `De bestelling van <b>${escapeHtml(number)}</b> is al verzonden. Kloppen de aangepaste aantallen met wat er geleverd is?<br><br>`
        + rows.join('<br><br>') + '<br><br>Bij het opslaan wordt alleen dit verschil geboekt.',
      confirmLabel: 'Opslaan en voorraad bijwerken',
    }, () => resolve(true), undefined, () => resolve(false)));
    return approved ? save(body.confirmation) : null;
  }
}
