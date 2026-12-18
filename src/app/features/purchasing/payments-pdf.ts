import { PDF_TYPE, asFile } from '../../core/api/share';
import type { SourcingApi } from '../../core/api/sourcing-api';

/**
 * Betalingen & kostprijs of a container as one file, for its four buttons (Kostprijs, Nacalculatie desk and phone,
 * Betalingen). It shows cost prices, so its name says "intern": once sharing is one tap, the name is the last thing he
 * sees before it lands in a supplier's chat.
 */
export async function paymentsPdfFile(sourcing: SourcingApi, orderId: number, number: string): Promise<File> {
  const blob = await sourcing.purchasePaymentsPdf(orderId);
  return asFile(blob, `${number.replace(/[^\p{L}\p{N}._-]/gu, '-')}-betalingen-kostprijs-intern.pdf`, PDF_TYPE);
}

/** The Delen key of that file (a made file is reused for 60 s). */
export function paymentsPdfKey(orderId: number): string {
  return `payments-pdf:${orderId}`;
}
