import type { LanguageCode } from './models';

/** Optional content switches accepted by the authenticated sales PDF endpoint. */
export interface SalesPdfOptions {
  language?: LanguageCode | null;
  includePhotos?: boolean;
  includeProductDetails?: boolean;
  includeLogistics?: boolean;
  includeTerms?: boolean;
  /** Shows payment terms, instalments and the payment/settlement breakdown. */
  includePaymentDetails?: boolean;
  /** Shows outer-carton dimensions, quantity and EAN as a separate product fact. */
  showOuterCarton?: boolean;
  /** Shows product and packaging barcodes as separate product facts. */
  showBarcode?: boolean;
  /**
   * The load plan in 3D on a page of its own (2026-12-11). Not a query switch: the browser draws the pictures
   * and posts them (SalesApi.quotePdfWithLoadPlan); off by default, for this download only.
   */
  includeLoadPlan?: boolean;
}

export interface NormalizedSalesPdfOptions {
  language?: LanguageCode;
  includePhotos: boolean;
  includeProductDetails: boolean;
  includeLogistics: boolean;
  includeTerms: boolean;
  includePaymentDetails: boolean;
  showOuterCarton: boolean;
  showBarcode: boolean;
  includeLoadPlan: boolean;
}

/**
 * The pakbon's two designs: v1 as it always was; v2 since 2026-12-11 v1's frame with a photo, a tick box and the name
 * apart from size and colour per line (the default when nothing is remembered).
 */
export type PackingSlipDesign = 'v1' | 'v2';
/**
 * "Eén pakbon" (grouped per pallet in one document), "Per pallet een blad" (an overview, then a page per pallet) or
 * "Zonder pallets" (2026-12-15: every product once in one list, which the server sets on one page while that fits).
 */
export type PackingSlipLayout = 'combined' | 'per-pallet' | 'plain';

const packingSlipLayout = (value: string | null | undefined): PackingSlipLayout =>
  value === 'per-pallet' || value === 'plain' ? value : 'combined';

/** The packing slip has no commercial switches: it can only add packing identifiers. */
export interface PackingSlipPdfOptions {
  /** The slip's language; empty = the customer's (the server's rule). */
  language?: LanguageCode | null;
  showOuterCarton?: boolean;
  showBarcode?: boolean;
  design?: PackingSlipDesign;
  layout?: PackingSlipLayout;
}

export interface NormalizedPackingSlipPdfOptions {
  language?: LanguageCode;
  showOuterCarton: boolean;
  showBarcode: boolean;
  design: PackingSlipDesign;
  layout: PackingSlipLayout;
}

const PACKING_SLIP_DESIGN_KEY = 'enrosed.packingSlip.design';
const PACKING_SLIP_LAYOUT_KEY = 'enrosed.packingSlip.layout';

/** The pakbon form last chosen in this browser; one pakbon when nothing is stored or storage is blocked. */
export function rememberedPackingSlipLayout(): PackingSlipLayout {
  try {
    return packingSlipLayout(localStorage.getItem(PACKING_SLIP_LAYOUT_KEY));
  } catch {
    return 'combined';
  }
}

export function rememberPackingSlipLayout(layout: PackingSlipLayout): void {
  try {
    localStorage.setItem(PACKING_SLIP_LAYOUT_KEY, layout);
  } catch {
    /* a convenience only */
  }
}

/** The pakbon design last chosen in this browser; the new one (v2) when nothing is stored or storage is blocked. */
export function rememberedPackingSlipDesign(): PackingSlipDesign {
  try {
    return localStorage.getItem(PACKING_SLIP_DESIGN_KEY) === 'v1' ? 'v1' : 'v2';
  } catch {
    return 'v2';
  }
}

export function rememberPackingSlipDesign(design: PackingSlipDesign): void {
  try {
    localStorage.setItem(PACKING_SLIP_DESIGN_KEY, design);
  } catch {
    /* a convenience only: without storage the next sheet starts at v2 again */
  }
}

export function normalizeSalesPdfOptions(options: SalesPdfOptions = {}): NormalizedSalesPdfOptions {
  return {
    ...(options.language ? { language: options.language } : {}),
    includePhotos: options.includePhotos ?? true,
    includeProductDetails: options.includeProductDetails ?? true,
    includeLogistics: options.includeLogistics ?? true,
    includeTerms: options.includeTerms ?? true,
    includePaymentDetails: options.includePaymentDetails ?? true,
    showOuterCarton: options.showOuterCarton ?? false,
    showBarcode: options.showBarcode ?? false,
    includeLoadPlan: options.includeLoadPlan ?? false,
  };
}

export function normalizePackingSlipPdfOptions(
  options: PackingSlipPdfOptions = {},
): NormalizedPackingSlipPdfOptions {
  return {
    ...(options.language ? { language: options.language } : {}),
    showOuterCarton: options.showOuterCarton ?? false,
    showBarcode: options.showBarcode ?? false,
    design: options.design === 'v2' ? 'v2' : 'v1',
    layout: packingSlipLayout(options.layout),
  };
}

/** Stable query serialization shared by the API and the focused unit test. */
export function salesPdfQuery(options: SalesPdfOptions = {}): string {
  const resolved = normalizeSalesPdfOptions(options);
  const query = new URLSearchParams();
  if (resolved.language) query.set('language', resolved.language);
  query.set('includePhotos', String(resolved.includePhotos));
  query.set('includeProductDetails', String(resolved.includeProductDetails));
  query.set('includeLogistics', String(resolved.includeLogistics));
  query.set('includeTerms', String(resolved.includeTerms));
  query.set('includePaymentDetails', String(resolved.includePaymentDetails));
  query.set('showOuterCarton', String(resolved.showOuterCarton));
  query.set('showBarcode', String(resolved.showBarcode));
  return query.toString();
}

/** Packing-slip serialization is deliberately separate so price switches can never leak in. */
export function packingSlipPdfQuery(options: PackingSlipPdfOptions = {}): string {
  const resolved = normalizePackingSlipPdfOptions(options);
  const query = new URLSearchParams();
  if (resolved.language) query.set('language', resolved.language);
  query.set('showOuterCarton', String(resolved.showOuterCarton));
  query.set('showBarcode', String(resolved.showBarcode));
  /* Only v2 names itself, so every link to the first design stays exactly as it was. */
  if (resolved.design === 'v2') query.set('design', 'v2');
  /* Likewise only the forms other than one grouped pakbon name themselves. */
  if (resolved.layout !== 'combined') query.set('layout', resolved.layout);
  return query.toString();
}
