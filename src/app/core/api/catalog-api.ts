import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ErpLists } from './erp-lists';
import { api } from './api.config';
import {
  CatalogChannel, CatalogImportResult, Category, DashboardProduct, ContentTranslationCreate, ContentTranslationGroup, ContentTranslationOverview, ContentTranslationScope, ContentTranslationWrite, HsCode, LanguageCode, Product, ProductFamily, ProductFamilyIdentityFinalization, ProductPublicTranslationsSnapshot, ProductPublicTranslationsWrite, ProductSharedFieldsApplyRequest, ProductSharedFieldsApplyResult, ProductSupplierAgreementPhoto, PublicWebsiteLayout, WebsiteBuilderHomepage, WebsiteBuilderSection, WebsiteRebuildStatus, StockMovement, StockLocation, StockLevel, ProductStock,
  PhotoRole, ProductCostHistoryEntry,
  CataloguePhotoSelection, PhotoRenditions,
  ProductPhotoOverview, ProductPhotoRoleKey, ProductPhotoScope, UnitName,
  ProductPhotoExportRequest, ProductPhotoExportResult, WebsiteStockWrite,
} from './models';
import type {
  ProductPutBody, ProductSupplierChange, ProductSupplierNoteWrite, ProductSupplierRow, ProductSupplierWrite,
} from './product-supplier-models';
import { rememberUnitNames } from '../../features/products/product-sales-unit';

export type CatalogLayout = 'SIMPLE' | 'BROCHURE';

export interface CatalogOrder {
  revision: number;
  orderedIds: number[];
  updatedAt: string | null;
}

export interface CatalogBrochureOptions {
  includeOverview?: boolean;
  includeCategoryIntros?: boolean;
  includeCustomisation?: boolean;
  includeOrdering?: boolean;
  includeBackCover?: boolean;
  coverTitle?: string;
  coverSubtitle?: string;
}

/** The sales unit a price is on: per display only for a display priced per display (Packaging.salesUnit()). */
export type CatalogPriceBasis = 'PIECE' | 'DISPLAY';

/** One product's price in this PDF only; it is never stored on the product or the customer. */
export interface CatalogPriceOverride {
  productId: number;
  /** EUR excl. VAT on the product's own sales unit, at most 2 decimals; null only with onRequest. */
  priceEur: number | null;
  /** Print "Prijs op aanvraag" for this product. */
  onRequest?: boolean;
  /** The product's sales unit the price was typed against. */
  basis: CatalogPriceBasis;
  /** Pieces per display at typing time; null for PIECE. */
  piecesPerUnit: number | null;
}

export interface CatalogExportRequest {
  productIds: number[];
  /** Follow the supplied family/variant order instead of automatic category sorting. */
  preserveProductOrder?: boolean;
  includePrices: boolean;
  includePhotos: boolean;
  /** Refuse incomplete customer copy instead of silently mixing fallback languages. */
  strictLanguage: boolean;
  title: string;
  intro: string;
  language: LanguageCode;
  layout: CatalogLayout;
  photosPerProduct?: number;
  brochure?: CatalogBrochureOptions;
  /** The customer the PDF is made for: their stored prices apply and the export is journalled for them. */
  customerId?: number | null;
  /** A recipient without a customer record (a fair lead); only without customerId, trimmed, at most 120 characters. */
  recipientName?: string | null;
  /** ISO date printed as "Geldig tot …"; only with includePrices. */
  pricesValidUntil?: string | null;
  /** Only with includePrices; a product at most once, and only a selected one. */
  priceOverrides?: CatalogPriceOverride[];
  /**
   * This PDF's own loading heights and spill, in whole centimetres: the europallet's loaded height with the
   * wood (16 to 260), the Deense kar's from the floor (18 to 300) and how far an omdoos may stick out past an
   * edge (0 to 5; on the kar across its width only). Each absent or null = the standard (260 / 230 / 2); the
   * studio sends one only when it differs. Both layouts count every per-pallet and per-kar figure with them.
   */
  palletHeightCm?: number | null;
  karHeightCm?: number | null;
  spillCm?: number | null;
}

/** The loading heights and the spill a PDF is counted with, as the server resolved them (the standard for what the request left out). */
export interface CatalogLoadEcho {
  palletHeightCm: number;
  karHeightCm: number;
  spillCm: number;
}

export type CatalogPriceSource = 'CATALOGUE' | 'CUSTOMER' | 'ONE_OFF' | 'ON_REQUEST';

/** The price one product gets in the PDF, as the server resolved it. */
export interface CatalogResolvedPrice {
  productId: number;
  basis: CatalogPriceBasis;
  piecesPerUnit: number | null;
  unitKey: string | null;
  catalogueEur: number | null;
  customerEur: number | null;
  /** null prints "Prijs op aanvraag". */
  printedEur: number | null;
  source: CatalogPriceSource;
}

/** A refused override (409 CATALOG_PRICES_INVALID) or a warning that does not stop the PDF. */
export interface CatalogPriceIssue {
  productId: number;
  code: string;
  message: string;
}

/** The 409 body when an override cannot go into the PDF. */
export interface CatalogPricesInvalid {
  code: 'CATALOG_PRICES_INVALID';
  message: string;
  priceIssues: CatalogPriceIssue[];
}

export interface CatalogPreflightResult {
  /** Translations complete; a price problem never makes this false. */
  ready: boolean;
  missingPaths: string[];
  /** There whenever includePrices is on; a server without it does not know prices for a customer yet. */
  prices?: CatalogResolvedPrice[];
  priceWarnings?: CatalogPriceIssue[];
  recipient?: { customerId: number | null; name: string } | null;
  /** There on a server that counts a PDF with its own height and spill (2026-11-26); one without it drops those fields silently. */
  load?: CatalogLoadEcho | null;
}

export interface WebsiteVisibilityResult {
  family: ProductFamily;
  rebuildQueued: boolean;
  notice: string | null;
}

/** "?supplierId=S" for one supplier's agreement photos; '' keeps the product's preferred supplier. */
function supplierQuery(supplierId: number | null | undefined): string {
  return supplierId === null || supplierId === undefined ? '' : `?supplierId=${supplierId}`;
}

export type CartonLabelFormat = 'SHEET' | 'LABEL' | 'ZIP';

export interface SkuSuggestionRequest {
  /** The product being copied, or null. */
  sourceProductId: number | null;
  /** The product a new one will be linked to, or null. */
  siblingProductId: number | null;
  name: string;
  colour: string | null;
  variantSize: string | null;
  /** "12 x 12 x 25", or null. */
  dimensions: string | null;
  packaging: string | null;
}

/** `byAi` is false when the server's own rules made the code; `reason` is one short Dutch sentence. */
export interface SkuSuggestion {
  sku: string;
  byAi: boolean;
  reason: string | null;
}

@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly http = inject(HttpClient);
  /** The shared lists (erp-lists.ts): a write anywhere makes their copies unconfirmed. */
  private readonly lists = inject(ErpLists);
  /**
   * Share only identical photo requests that are currently in flight. The
   * completed response is intentionally not cached, so replacing a photo on
   * the server can never leave a stale image for the lifetime of this app.
   */
  private readonly pendingPhotoBlobs = new Map<string, Promise<Blob>>();
  /** The unit list is fixed server data (a CSV), so one answer serves the whole session. */
  private unitNamesRequest: Promise<UnitName[]> | null = null;

  /* ---------------------------------------------------------- producten */

  /**
   * The units a product can be sold in ("stuk", "bowl", …), in Dutch. Cached;
   * the answer also feeds productSalesUnit(), so every screen that names a
   * product's unit follows. A failed request is forgotten and retried next time.
   */
  unitNames(): Promise<UnitName[]> {
    this.unitNamesRequest ??= firstValueFrom(this.http.get<UnitName[]>(api('/api/products/unit-names')))
      .then((names) => {
        rememberUnitNames(names);
        return names;
      })
      .catch((failure: unknown) => {
        this.unitNamesRequest = null;
        throw failure;
      });
    return this.unitNamesRequest;
  }

  products(supplierId?: number): Promise<Product[]> {
    if (!supplierId) return this.lists.fresh('products');
    const query = `?supplierId=${supplierId}`;
    return firstValueFrom(this.http.get<Product[]>(api('/api/products' + query)));
  }

  /** Older servers expose only the complete lists. Never retry a denial as a different read. */
  async dashboardProducts(): Promise<DashboardProduct[]> {
    try {
      return await this.lists.fresh('dashboardProducts');
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) throw error;
      return this.products();
    }
  }

  async catalogAttention(): Promise<number> {
    try {
      return (await this.lists.fresh('catalogAttention')).count;
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) throw error;
      return (await this.productFamilies()).filter(family => family.active && family.publicationIssues.length > 0).length;
    }
  }

  /** The line of landed costs a product carried, newest first. */
  productCostHistory(id: number): Promise<ProductCostHistoryEntry[]> {
    return firstValueFrom(this.http.get<ProductCostHistoryEntry[]>(api(`/api/products/${id}/cost-history`)));
  }

  product(id: number): Promise<Product> {
    return firstValueFrom(this.http.get<Product>(api(`/api/products/${id}`)));
  }

  createProduct(product: Product): Promise<Product> {
    /* unitsPerOrderStep is the server's own figure; the setting travels as packaging.orderStep. */
    const { unitsPerOrderStep: _serverStep, ...body } = product;
    return firstValueFrom(this.http.post<Product>(api('/api/products'), body));
  }

  /** A ProductPutBody may carry null purchase fields: the server keeps those values (several suppliers, 2026-10-25). */
  updateProduct(id: number, product: Product | ProductPutBody): Promise<Product> {
    return firstValueFrom(
      this.http.put<Product>(api(`/api/products/${id}`), this.productWriteBody(product)));
  }

  /** Explicit move or unlink; null is intentional on this dedicated endpoint. */
  assignProductFamily(id: number, familyId: number | null): Promise<Product> {
    return firstValueFrom(this.http.put<Product>(
      api(`/api/products/${id}/family`),
      { familyId },
    ));
  }

  /** Links two existing products as colour and/or size variants in one server transaction. */
  linkProductVariant(id: number, variantProductId: number): Promise<ProductFamily> {
    return firstValueFrom(this.http.post<ProductFamily>(
      api(`/api/products/${id}/variants`),
      { variantProductId },
    ));
  }

  /** One atomic command; unique colour data can never be part of this request. */
  applyProductSharedFields(
    sourceProductId: number,
    request: ProductSharedFieldsApplyRequest,
  ): Promise<ProductSharedFieldsApplyResult> {
    return firstValueFrom(this.http.post<ProductSharedFieldsApplyResult>(
      api(`/api/products/${sourceProductId}/apply-shared-fields`),
      request,
    ));
  }

  /**
   * Empty strings explicitly clear optional variant fields on backward-compatible writes.
   * texts go back as loaded: the Maat is not translated and no screen edits
   * texts[].variantSize. The size-neutral backend ignores it; an older backend
   * keeps its per-language rows instead of losing them on this save.
   */
  private productWriteBody(product: Product | ProductPutBody): ProductPutBody {
    /* unitsPerOrderStep is the server's own figure; the setting travels as packaging.orderStep. */
    const { unitsPerOrderStep: _serverStep, ...body } = product;
    return {
      ...body,
      /* The backend treats null as "legacy client omitted this field"; an empty
         string is the explicit command to clear a saved supplier note. */
      supplierNote: product.supplierNote ?? '',
      colourHex: product.colourHex ?? '',
      variantSize: product.variantSize ?? '',
    };
  }

  /** Copies a product into another colour/size combination. */
  duplicateProduct(
    id: number,
    variant: { colour: string | null; colourHex: string | null; variantSize: string | null; sku?: string | null },
  ): Promise<Product> {
    const body = {
      colour: variant.colour ?? '',
      colourHex: variant.colourHex ?? '',
      variantSize: variant.variantSize ?? '',
      /* Empty lets the server choose one. */
      sku: variant.sku?.trim() ?? '',
    };
    return firstValueFrom(
      this.http.post<Product>(api(`/api/products/${id}/duplicate`), body));
  }

  /** A free SKU for a copy or a new product, chosen by AI from the catalogue's own codes; nothing is saved. */
  suggestSku(request: SkuSuggestionRequest): Promise<SkuSuggestion> {
    return firstValueFrom(this.http.post<SkuSuggestion>(api('/api/products/sku-suggestion'), request));
  }

  deleteProduct(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/products/${id}`)));
  }

  /* ------------------------------------------ leveranciers per product */

  /** The product_supplier rows: preferred first, then active, then by supplier name. */
  productSuppliers(productId: number): Promise<ProductSupplierRow[]> {
    return firstValueFrom(this.http.get<ProductSupplierRow[]>(api(`/api/products/${productId}/suppliers`)));
  }

  addProductSupplier(productId: number, body: ProductSupplierWrite): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.post<ProductSupplierChange>(api(`/api/products/${productId}/suppliers`), body));
  }

  updateProductSupplier(productId: number, rowId: number, body: ProductSupplierWrite): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.put<ProductSupplierChange>(
      api(`/api/products/${productId}/suppliers/${rowId}`), body));
  }

  /** Only the agreement note of one row ('' clears). */
  updateProductSupplierNote(productId: number, rowId: number, body: ProductSupplierNoteWrite): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.put<ProductSupplierChange>(
      api(`/api/products/${productId}/suppliers/${rowId}/note`), body));
  }

  /** Makes the row the product's Voorkeur; the product card follows it. */
  setPreferredProductSupplier(productId: number, rowId: number): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.put<ProductSupplierChange>(
      api(`/api/products/${productId}/suppliers/${rowId}/preferred`), {}));
  }

  setProductSupplierActive(productId: number, rowId: number, active: boolean): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.put<ProductSupplierChange>(
      api(`/api/products/${productId}/suppliers/${rowId}/active`), { active }));
  }

  deleteProductSupplier(productId: number, rowId: number): Promise<ProductSupplierChange> {
    return firstValueFrom(this.http.delete<ProductSupplierChange>(
      api(`/api/products/${productId}/suppliers/${rowId}`)));
  }

  /* --------------------------------------------------- productfamilies */

  /**
   * Every series with its publication state. Without options the server is
   * asked (a request in flight is shared, a 304 keeps the copy); the product
   * screens pass { maxAgeMs: 20000 } to reuse a young answer no write has
   * touched. Each caller gets its own copy.
   */
  productFamilies(options?: { maxAgeMs?: number }): Promise<ProductFamily[]> {
    return this.lists.fresh('families', Math.min(options?.maxAgeMs ?? 0, 20_000));
  }

  productFamily(id: number): Promise<ProductFamily> {
    return firstValueFrom(
      this.http.get<ProductFamily>(api(`/api/product-families/${id}`)));
  }

  createProductFamily(family: ProductFamily): Promise<ProductFamily> {
    return firstValueFrom(
      this.http.post<ProductFamily>(api('/api/product-families'), family));
  }

  updateProductFamily(id: number, family: ProductFamily): Promise<ProductFamily> {
    return firstValueFrom(
      this.http.put<ProductFamily>(api(`/api/product-families/${id}`), family));
  }

  /**
   * Finalizes placeholder identity only while the persisted family and every SKU are drafts.
   * Expected keys and the complete SKU membership make this safe against stale editor state.
   */
  finalizeDraftProductFamilyIdentity(
    id: number,
    request: ProductFamilyIdentityFinalization,
  ): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${id}/finalize-draft-identity`),
      request,
    ));
  }

  /** Changes only website visibility; never rewrites a stale family snapshot. */
  setProductFamilyWebsiteVisibility(id: number, visible: boolean): Promise<WebsiteVisibilityResult> {
    return firstValueFrom(this.http.put<WebsiteVisibilityResult>(
      api(`/api/product-families/${id}/website-visibility`),
      { visible },
    ));
  }

  /** Keep manual website notices independent of the product form and stock movements. */
  setProductFamilyWebsiteStock(id: number, request: WebsiteStockWrite): Promise<WebsiteVisibilityResult> {
    return firstValueFrom(this.http.put<WebsiteVisibilityResult>(
      api(`/api/product-families/${id}/website-stock`), request,
    ));
  }

  uploadProductFamilyImage(
    familyId: number,
    file: File,
    variantProductId?: number | null,
  ): Promise<ProductFamily> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (variantProductId !== null && variantProductId !== undefined) {
      form.append('variantProductId', String(variantProductId));
    }
    return firstValueFrom(this.http.post<ProductFamily>(
      api(`/api/product-families/${familyId}/images`), form));
  }

  deleteProductFamilyImage(familyId: number, imageId: number): Promise<ProductFamily> {
    return firstValueFrom(this.http.delete<ProductFamily>(
      api(`/api/product-families/${familyId}/images/${imageId}`)));
  }

  reorderProductFamilyImages(familyId: number, imageIds: number[]): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${familyId}/images/order`), imageIds));
  }

  updateProductFamilyImageAlt(
    familyId: number,
    imageId: number,
    language: LanguageCode,
    alt: string,
  ): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${familyId}/images/${imageId}/alt`), { language, alt }));
  }

  updateProductFamilyImageVariant(
    familyId: number,
    imageId: number,
    variantProductId: number | null,
  ): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${familyId}/images/${imageId}/variant`),
      { variantProductId },
    ));
  }

  updateProductFamilyImagePublication(
    familyId: number,
    imageId: number,
    channels: CatalogChannel[],
  ): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${familyId}/images/${imageId}/publication`),
      { channels },
    ));
  }

  updateCataloguePhotos(familyId: number, selection: CataloguePhotoSelection): Promise<ProductFamily> {
    return firstValueFrom(this.http.put<ProductFamily>(
      api(`/api/product-families/${familyId}/catalogue-photos`), selection));
  }

  photoRenditions(endpoint: string, custom?: { width: number; quality: number }): Promise<PhotoRenditions> {
    return firstValueFrom(this.http.get<PhotoRenditions>(api(endpoint), {
      params: custom ? { width: custom.width, quality: custom.quality } : {},
    }));
  }

  productPublicTranslations(productId: number): Promise<ProductPublicTranslationsSnapshot> {
    return firstValueFrom(this.http.get<ProductPublicTranslationsSnapshot>(
      api(`/api/products/${productId}/public-translations`)));
  }

  updateProductPublicTranslations(
    productId: number,
    request: ProductPublicTranslationsWrite,
  ): Promise<ProductPublicTranslationsSnapshot> {
    return firstValueFrom(this.http.put<ProductPublicTranslationsSnapshot>(
      api(`/api/products/${productId}/public-translations`), request));
  }

  /** Manual stock correction after a recount; the product PUT leaves stock alone. */
  /** Sets the count at one location; without a location the warehouse. */
  setStock(productId: number, quantity: number, locationId: number | null = null,
           reference: string | null = null, loosePieces?: number): Promise<Product> {
    return firstValueFrom(
      this.http.post<Product>(api(`/api/products/${productId}/stock`), { quantity, locationId, reference, ...(loosePieces === undefined ? {} : { loosePieces }) }));
  }

  /** Pieces leaving the shelf as broken or as a demo for a customer. */
  takeOutStock(productId: number, body: {
    locationId: number | null; quantity: number; kind: 'DAMAGED' | 'DEMO' | 'SHORTAGE'; note: string | null;
    purchaseOrderId?: number | null;
  }): Promise<Product> {
    return firstValueFrom(this.http.post<Product>(api(`/api/products/${productId}/stock/take-out`), body));
  }

  /* ---- the company's EAN list and barcode images ---- */

  barcodePool(): Promise<string[]> {
    return firstValueFrom(this.http.get<string[]>(api('/api/barcodes/pool')));
  }

  addBarcodes(codes: string): Promise<{ added: string[]; invalid: string[]; inUse: string[]; duplicate: string[] }> {
    return firstValueFrom(this.http.post<{ added: string[]; invalid: string[]; inUse: string[]; duplicate: string[] }>(
      api('/api/barcodes/pool'), { codes }));
  }

  removeBarcode(code: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/barcodes/pool/${code}`)));
  }

  /** Print-ready EAN-13 PNG at 300 dpi. */
  barcodeImage(code: string): Promise<Blob> {
    return firstValueFrom(this.http.get(api(`/api/barcodes/${code}/image.png`), { responseType: 'blob' }));
  }

  /** Gives every product without a carton barcode (demo pieces aside) the next free code. */
  assignCartonBarcodes(): Promise<{ productId: number; sku: string | null; code: string }[]> {
    return firstValueFrom(this.http.post<{ productId: number; sku: string | null; code: string }[]>(api('/api/barcodes/cartons'), {}));
  }

  /** Per product: two A4 pages (SHEET), a 100 × 80 mm label (LABEL) or separate files (ZIP). */
  cartonLabels(productIds: readonly number[], format: CartonLabelFormat = 'SHEET'): Promise<Blob> {
    const params = new HttpParams({ fromObject: { productId: productIds.map(String), format } });
    return firstValueFrom(this.http.get(api('/api/barcodes/cartons/labels.pdf'), { params, responseType: 'blob' }));
  }

  /* ---- stock per location ---- */

  stockLocations(): Promise<StockLocation[]> {
    return firstValueFrom(this.http.get<StockLocation[]>(api('/api/stock/locations')));
  }

  salesPointProductPdf(locationId: number, productIds?: number[]): Promise<Blob> {
    const url = api(`/api/stock/locations/${locationId}/tica-products.pdf`);
    return productIds === undefined
      ? firstValueFrom(this.http.get(url, { responseType: 'blob' }))
      : firstValueFrom(this.http.post(url, { productIds }, { responseType: 'blob' }));
  }

  saveStockLocation(location: StockLocation): Promise<StockLocation> {
    return location.id === null
      ? firstValueFrom(this.http.post<StockLocation>(api('/api/stock/locations'), location))
      : firstValueFrom(this.http.put<StockLocation>(api(`/api/stock/locations/${location.id}`), location));
  }

  deleteStockLocation(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/stock/locations/${id}`)));
  }

  /** Every product's pieces per location, in one call. */
  stockLevels(): Promise<StockLevel[]> {
    return firstValueFrom(this.http.get<StockLevel[]>(api('/api/stock/levels')));
  }

  productStock(productId: number): Promise<ProductStock[]> {
    return firstValueFrom(this.http.get<ProductStock[]>(api(`/api/products/${productId}/stock`)));
  }

  transferStock(productId: number, fromLocationId: number, toLocationId: number, quantity: number,
                note: string | null): Promise<Product> {
    return firstValueFrom(this.http.post<Product>(api(`/api/products/${productId}/stock/transfer`),
      { fromLocationId, toLocationId, quantity, note }));
  }

  stocktake(locationId: number, reference: string, counts: { productId: number; quantity: number }[]): Promise<void> {
    return firstValueFrom(this.http.post<void>(api('/api/stock/stocktake'), { locationId, reference, counts }));
  }

  deleteStockMovement(productId: number, movementId: number): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>(api(`/api/products/${productId}/stock-movements/${movementId}`)));
  }

  stockMovements(productId: number): Promise<StockMovement[]> {
    return firstValueFrom(this.http.get<StockMovement[]>(api(`/api/products/${productId}/stock-movements`)));
  }

  /** Check digit plus uniqueness; the product being edited may keep its own codes. */
  checkBarcode(value: string, excludeProductId: number | null = null): Promise<{ valid: boolean; message: string }> {
    const params: Record<string, string> = { value };
    if (excludeProductId !== null) params['excludeProductId'] = String(excludeProductId);
    return firstValueFrom(
      this.http.get<{ valid: boolean; message: string }>(
        api('/api/products/barcode-check'), { params }));
  }

  /* -------------------------------------------------------------- fotos */

  uploadPhoto(productId: number, file: File): Promise<Product> {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(
      this.http.post<Product>(api(`/api/products/${productId}/photos`), form));
  }

  deletePhoto(productId: number, photoId: number): Promise<Product> {
    return firstValueFrom(
      this.http.delete<Product>(api(`/api/products/${productId}/photos/${photoId}`)));
  }

  /** Lets one photo open the website or the printed catalogue, or takes that role away. */
  setPhotoLead(productId: number, photoId: number, role: PhotoRole, lead: boolean): Promise<Product> {
    return firstValueFrom(this.http.put<Product>(
      api(`/api/products/${productId}/photos/${photoId}/lead`), { role, lead }));
  }

  reorderPhotos(productId: number, photoIds: number[]): Promise<Product> {
    return firstValueFrom(
      this.http.put<Product>(api(`/api/products/${productId}/photos/order`), photoIds));
  }

  /** Own photos, the series photos of every colour and the resolved photo choices of one product. */
  productPhotoOverview(productId: number): Promise<ProductPhotoOverview> {
    return firstValueFrom(this.http.get<ProductPhotoOverview>(
      api(`/api/products/${productId}/photo-overview`)));
  }

  /**
   * Chooses the photo for one role, or hands the role back to the automatic rule with null.
   * The server publishes a series photo to the channel the role needs first.
   */
  setProductPhotoRole(
    productId: number,
    role: ProductPhotoRoleKey,
    photoKey: string | null,
  ): Promise<ProductPhotoOverview> {
    return firstValueFrom(this.http.put<ProductPhotoOverview>(
      api(`/api/products/${productId}/photo-roles`), { role, photoKey }));
  }

  /** Turns an own photo into a series photo; an identical series photo is reused, the copy removed. */
  promoteProductPhoto(
    productId: number,
    photoKey: string,
    scope: Exclude<ProductPhotoScope, 'OTHER_VARIANT'>,
  ): Promise<ProductPhotoOverview> {
    return firstValueFrom(this.http.post<ProductPhotoOverview>(
      api(`/api/products/${productId}/photos/promote`), { photoKey, scope }));
  }

  /* ------------------------------------------ leveranciersafspraakfoto's */

  /**
   * Ordered, supplier-scoped photos that only enter the supplier agreement PDF.
   * Without supplierId the product's preferred supplier.
   */
  supplierAgreementPhotos(productId: number, supplierId?: number | null): Promise<ProductSupplierAgreementPhoto[]> {
    return firstValueFrom(this.http.get<ProductSupplierAgreementPhoto[]>(
      api(`/api/products/${productId}/supplier-agreement/photos${supplierQuery(supplierId)}`)));
  }

  uploadSupplierAgreementPhoto(
    productId: number,
    file: File,
    caption: string | null = null,
    supplierId?: number | null,
  ): Promise<ProductSupplierAgreementPhoto> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (caption?.trim()) form.append('caption', caption.trim());
    return firstValueFrom(this.http.post<ProductSupplierAgreementPhoto>(
      api(`/api/products/${productId}/supplier-agreement/photos${supplierQuery(supplierId)}`), form));
  }

  updateSupplierAgreementPhotoCaption(
    productId: number,
    photoId: number,
    caption: string | null,
  ): Promise<ProductSupplierAgreementPhoto> {
    return firstValueFrom(this.http.put<ProductSupplierAgreementPhoto>(
      api(`/api/products/${productId}/supplier-agreement/photos/${photoId}`),
      { caption: caption?.trim() || null },
    ));
  }

  reorderSupplierAgreementPhotos(
    productId: number,
    photoIds: number[],
    supplierId?: number | null,
  ): Promise<ProductSupplierAgreementPhoto[]> {
    return firstValueFrom(this.http.put<ProductSupplierAgreementPhoto[]>(
      api(`/api/products/${productId}/supplier-agreement/photos/order${supplierQuery(supplierId)}`), photoIds));
  }

  deleteSupplierAgreementPhoto(productId: number, photoId: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(
      api(`/api/products/${productId}/supplier-agreement/photos/${photoId}`)));
  }

  /** Fetches the bytes; the caller makes a blob URL or a download of them. */
  photoBlob(url: string): Promise<Blob> {
    const pending = this.pendingPhotoBlobs.get(url);
    if (pending) return pending;

    const request = firstValueFrom(this.http.get(api(url), { responseType: 'blob' }));
    this.pendingPhotoBlobs.set(url, request);
    void request.finally(() => {
      if (this.pendingPhotoBlobs.get(url) === request) this.pendingPhotoBlobs.delete(url);
    }).catch(() => undefined);
    return request;
  }

  /** One native Excel workbook with master data and customer-facing translations. */
  catalogWorkbook(): Promise<Blob> {
    return firstValueFrom(
      this.http.get(api('/api/products/workbook'), { responseType: 'blob' }));
  }

  importCatalogWorkbook(file: File): Promise<CatalogImportResult> {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(
      this.http.post<CatalogImportResult>(api('/api/products/workbook'), form));
  }

  /**
   * Prepares the product photo ZIP. The answer only describes it and carries a
   * short-lived download link; the ZIP itself is streamed by the browser from
   * that link, so hundreds of megabytes never pass through this app's memory.
   */
  preparePhotoExport(body: ProductPhotoExportRequest): Promise<ProductPhotoExportResult> {
    return firstValueFrom(
      this.http.post<ProductPhotoExportResult>(api('/api/products/photo-export'), body));
  }

  catalogOrder(): Promise<CatalogOrder> {
    return firstValueFrom(this.http.get<CatalogOrder>(api('/api/catalog/order')));
  }

  saveCatalogOrder(revision: number, orderedIds: number[]): Promise<CatalogOrder> {
    return firstValueFrom(this.http.put<CatalogOrder>(api('/api/catalog/order'), { revision, orderedIds }));
  }

  /** The catalogue as a PDF, with a hand-picked selection. */
  preflightCatalog(request: CatalogExportRequest): Promise<CatalogPreflightResult> {
    return firstValueFrom(
      this.http.post<CatalogPreflightResult>(api('/api/catalog/preflight'), request));
  }

  /**
   * The catalogue as a PDF, after the lightweight translation preflight succeeds. {@code compress}
   * ("PDF verkleinen", on by default) lets the server bring the photos down to about 10 MB in all.
   */
  exportCatalog(request: CatalogExportRequest, compress = true): Promise<Blob> {
    return firstValueFrom(
      this.http.post(api(compress ? '/api/catalog/export' : '/api/catalog/export?compress=false'), request, { responseType: 'blob' }));
  }

  /* --------------------------------------------------- categorieen / HS */

  categories(): Promise<Category[]> {
    return this.lists.fresh('categories');
  }

  reorderCategories(ids: number[]): Promise<Category[]> {
    return firstValueFrom(this.http.put<Category[]>(api('/api/categories/order'), ids));
  }

  createCategory(category: Category): Promise<Category> {
    return firstValueFrom(this.http.post<Category>(api('/api/categories'), category));
  }

  updateCategory(id: number, category: Category): Promise<Category> {
    return firstValueFrom(this.http.put<Category>(api(`/api/categories/${id}`), category));
  }

  deleteCategory(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/categories/${id}`)));
  }

  /* ------------------------------------------------- categoriefoto's */

  uploadCategoryPhoto(id: number, file: File): Promise<Category> {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(this.http.post<Category>(api(`/api/categories/${id}/photos`), form));
  }

  /** Takes a picture over from enrosed.com as the category's photo. */
  importCategoryPhoto(id: number, url: string): Promise<Category> {
    return firstValueFrom(this.http.post<Category>(api(`/api/categories/${id}/photos/import`), { url }));
  }

  deleteCategoryPhoto(id: number, photoId: number): Promise<Category> {
    return firstValueFrom(this.http.delete<Category>(api(`/api/categories/${id}/photos/${photoId}`)));
  }

  reorderCategoryPhotos(id: number, photoIds: number[]): Promise<Category> {
    return firstValueFrom(this.http.put<Category>(api(`/api/categories/${id}/photos/order`), photoIds));
  }

  categoryPhotoUrl(id: number, photoId: number): string {
    return `/api/categories/${id}/photos/${photoId}`;
  }

  contentTranslations(scope: ContentTranslationScope): Promise<ContentTranslationOverview> {
    return firstValueFrom(this.http.get<ContentTranslationOverview>(
      api('/api/content-translations'), { params: { scope } }));
  }

  contentTranslation(scope: ContentTranslationScope, key: string): Promise<ContentTranslationGroup> {
    return firstValueFrom(this.http.get<ContentTranslationGroup>(
      api(`/api/content-translations/${scope}/${encodeURIComponent(key)}`)));
  }

  createContentTranslation(request: ContentTranslationCreate): Promise<ContentTranslationGroup> {
    return firstValueFrom(this.http.post<ContentTranslationGroup>(
      api('/api/content-translations'), request));
  }

  updateContentTranslation(
    scope: ContentTranslationScope,
    key: string,
    request: ContentTranslationWrite,
  ): Promise<ContentTranslationGroup> {
    return firstValueFrom(this.http.put<ContentTranslationGroup>(
      api(`/api/content-translations/${scope}/${encodeURIComponent(key)}`), request));
  }

  deleteContentTranslation(
    scope: ContentTranslationScope,
    key: string,
    revision: number,
  ): Promise<void> {
    return firstValueFrom(this.http.delete<void>(
      api(`/api/content-translations/${scope}/${encodeURIComponent(key)}`),
      { params: { revision } },
    ));
  }

  websiteRebuildStatus(): Promise<WebsiteRebuildStatus> {
    return firstValueFrom(this.http.get<WebsiteRebuildStatus>(api('/api/website-rebuild')));
  }

  retryWebsiteRebuild(): Promise<WebsiteRebuildStatus> {
    return firstValueFrom(this.http.post<WebsiteRebuildStatus>(
      api('/api/website-rebuild/retry'), null));
  }

  websiteBuilderHomepage(): Promise<WebsiteBuilderHomepage> {
    return firstValueFrom(this.http.get<WebsiteBuilderHomepage>(
      api('/api/website-builder/homepage')));
  }

  saveWebsiteBuilderHomepage(
    revision: string | number,
    sections: WebsiteBuilderSection[],
  ): Promise<WebsiteBuilderHomepage> {
    return firstValueFrom(this.http.put<WebsiteBuilderHomepage>(
      api('/api/website-builder/homepage'),
      { revision, sections },
    ));
  }

  publishWebsiteBuilderHomepage(
    revision: string | number,
  ): Promise<WebsiteBuilderHomepage> {
    return firstValueFrom(this.http.post<WebsiteBuilderHomepage>(
      api('/api/website-builder/homepage/publish'),
      { revision },
    ));
  }

  publicWebsiteLayout(): Promise<PublicWebsiteLayout> {
    return firstValueFrom(this.http.get<PublicWebsiteLayout>(
      api('/api/v1/public/website-layout')));
  }

  hsCodes(): Promise<HsCode[]> {
    return firstValueFrom(this.http.get<HsCode[]>(api('/api/hs-codes')));
  }

  saveHsCode(hsCode: HsCode): Promise<HsCode> {
    return firstValueFrom(this.http.put<HsCode>(api('/api/hs-codes'), hsCode));
  }

  deleteHsCode(code: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/hs-codes/${code}`)));
  }
}
