import type { Product } from '../core/api/models';

/** A product's tab above the page (core/platform/workspace.ts): its name, and the colour or SKU for when two of a series are open. */
export function productTab(product: Pick<Product, 'name' | 'sku' | 'colour'>): string {
  return `${product.name}\n${product.colour?.trim() || product.sku || ''}`;
}
