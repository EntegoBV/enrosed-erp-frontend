/** Only positive, unambiguous ERP identifiers can become links. Never follow a URL from a refusal. */
export interface SkuConflict {
  sku: string;
  message: string;
  productId: number | null;
  deletedProductId: number | null;
}

export function skuConflictOf(failure: unknown): SkuConflict | null {
  const response = failure as {status?: unknown; error?: {
    code?: unknown; message?: unknown; skuConflict?: {sku?: unknown; productId?: unknown; deletedProductId?: unknown};
  }} | null;
  const body = response?.error;
  const data = body?.skuConflict;
  if (response?.status !== 409 || body?.code !== 'SKU_RESERVED'
      || typeof body.message !== 'string' || !body.message.trim()
      || typeof data?.sku !== 'string' || !data.sku.trim()) return null;
  const valid = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
  return {
    sku: data.sku.trim(), message: body.message.trim(),
    productId: valid(data.productId) && data.deletedProductId == null ? data.productId : null,
    deletedProductId: valid(data.deletedProductId) && data.productId == null ? data.deletedProductId : null,
  };
}
