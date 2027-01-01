/**
 * The shapes that go over the wire.
 *
 * They follow the backend's DTOs; what is calculated there is not redone
 * here. The frontend shows, the server calculates.
 */

import type { BankStatementLine } from './banking-api';
import type { ProductSupplierOffer } from './product-supplier-models';

export type Currency = 'EUR' | 'USD' | 'CNY';
export type MarkupMode = 'PRODUCT' | 'ORDER' | 'CONTAINER_COST';
/** How a container-level cost is shared out; MANUAL is the buyer's own split per line, for the Enrosed kost only. */
export type Allocation = 'CBM' | 'VALUE' | 'PIECES' | 'MANUAL' | 'SEPARATE';
export type LoadMode = 'PALLETS' | 'LOOSE_CARTONS';
/** What the omdozen go on: a pallet type, or the Deense kar (DEENSE_KAR, 2026-11-25: 127 × 54,5 cm, 450 kg, the order's words say kar / karren). */
export type PalletProfile = 'EURO_120X80' | 'BLOCK_120X100' | 'HALF_80X60' | 'DEENSE_KAR';
/** How the automatic pallets count. STRICT: every product on pallets of its own; MIXED: whole layers stacked together; PACKED (2026-11-25): pallet by pallet as full as it goes. */
export type PalletRule = 'STRICT' | 'MIXED' | 'PACKED';
export type FreightPricingStrategy = 'COUNTRY_PALLET' | 'PER_CBM' | 'FIXED' | 'CARRIER' | 'PICKUP';
/** A quote proposes, an invoice claims, a credit note reduces an invoice's claim (positive lines, the sign in the type). */
export type DocumentType = 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA';
export type PublicationStatus = 'DRAFT' | 'READY' | 'PUBLISHED';
export type CatalogChannel = 'WEBSITE' | 'ORDER_APP' | 'CATALOGUE';

/** Canonical staff identity returned by the server after authentication. */
export interface CurrentUser {
  username: string;
  displayName: string;
  roles: string[];
}

/** Password exchange response; only the signed session token may be persisted. */
export interface AuthSession extends CurrentUser {
  token: string;
  expiresAt: string;
}

/** Small immutable actor snapshot used by creators and the activity log. */
export interface ActorRef {
  username: string;
  displayName: string;
}

/** One durable business action in the company-wide logbook. */
export type ActivityCategory =
  | 'SALES' | 'PURCHASING' | 'CATALOGUE' | 'RELATIONS' | 'PLANNING' | 'FINANCE' | 'OTHER';

export interface ActivityChange {
  field: string;
  label: string;
  beforeValue: string | null;
  afterValue: string | null;
}

export interface ActivityEvent {
  id: number;
  at: string;
  actor: ActorRef | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  summary: string;
  /** Optional during the rolling backend/frontend deployment; old events simply have no delta. */
  category?: ActivityCategory | null;
  changes?: ActivityChange[] | null;
}

export interface ActivityPage {
  items: ActivityEvent[];
  nextBefore: number | null;
}

export type QuoteStatus =
  | 'CONCEPT' | 'VERZONDEN' | 'UITGEREIKT' | 'BEKEKEN' | 'WIJZIGING_GEVRAAGD'
  | 'GEACCEPTEERD' | 'AFGEWEZEN' | 'VERLOPEN' | 'GEANNULEERD' | 'BETAALD';

export type RevisionStatus = 'IN_AFWACHTING' | 'GOEDGEKEURD' | 'AFGEWEZEN' | 'INGETROKKEN';

export interface Dimensions {
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  /** Weight of the thing these sizes describe, in kilograms; null when unknown. */
  weightKg?: number | null;
}

export type PackagingKind = 'NONE' | 'GIFT_BOX' | 'DISPLAY';

/**
 * "Verkocht per": what a sales quantity of a product is rounded up to on
 * quotations, invoices, the customer portal and the website. CARTON is a full
 * outer carton (every product before 2026-10-14), PACKAGE one display of
 * several pieces, UNIT one sales unit. Stored quantities never change unit.
 */
export type OrderStep = 'CARTON' | 'PACKAGE' | 'UNIT';

/** One line in the stock book: what changed, to what, why, where and by whom. */
export interface StockMovement {
  id: number;
  at: string;
  delta: number;
  quantityAfter: number;
  /** PARTNER_SALE / PARTNER_BUYBACK: a partner portal melding (Veilingverkopen), reference "Veilingverkoop VV-12", never deletable. */
  kind: 'PURCHASE_RECEIPT' | 'MANUAL_CORRECTION' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'STOCKTAKE' | 'SALE' | 'SALE_RETURN' | 'DAMAGED' | 'DEMO' | 'SHORTAGE'
    | 'PARTNER_SALE' | 'PARTNER_BUYBACK';
  kindLabel: string;
  reference: string | null;
  actor: string | null;
  locationId: number | null;
  locationName: string | null;
  /** The container a damage or shortage report points at; absent on older lines. */
  purchaseOrderId?: number | null;
  /** Imported TICA movements are immutable; corrections create another movement. */
  ticaSaleId?: number | null;
  sourceSoldAt?: string | null;
  deletable?: boolean;
  looseDelta?: number;
  loosePiecesAfter?: number;
  unitPieces?: number | null;
  sourceQuantity?: number | null;
  sourceUnit?: 'PIECE' | 'DISPLAY' | null;
}

/** A place where stock sits: the warehouse, or a sales point such as a TICA stand. */
export interface StockLocation {
  id: number | null;
  code: string | null;
  name: string;
  kind: 'WAREHOUSE' | 'SALES_POINT';
  kindLabel?: string;
  address: string | null;
  active: boolean;
  /** Adds to the stock the website and the portal show. */
  countsForWebsite: boolean;
  /** Purchase receipts land here unless the order says otherwise. */
  receivesByDefault: boolean;
  position: number;
  /** Makes this active location available as a free collection choice online. */
  publicPickupPoint: boolean;
  /** Customer-facing pickup facts; kept separate from internal warehouse data. */
  publicPickupLabel: string | null;
  publicPickupAddress: string | null;
  publicPickupInstructions: string | null;
  publicPickupPosition: number | null;
}

/** How many pieces of one product lie at one location. */
export interface StockLevel {
  productId: number;
  locationId: number;
  quantity: number;
  loosePieces?: number;
  piecesPerUnit?: number;
}

/** A product's pieces at one location, with the location spelled out. */
export interface ProductStock {
  locationId: number;
  code: string;
  name: string;
  kindLabel: string;
  countsForWebsite: boolean;
  quantity: number;
  loosePieces?: number;
  piecesPerUnit?: number;
}

/** Gift box or display the product is sold in, with its own outer size. */
export interface Packaging {
  kind: PackagingKind;
  dimensions: Dimensions;
  /** EAN on the gift box or display itself, when it is scanned apart from the article. */
  barcode: string | null;
  /** Pieces one display holds; null or 1 for a gift box around a single piece. */
  piecesPerUnit?: number | null;
  /** Basis of stored prices, order quantities and stock; omitted means PIECE. */
  salesUnit?: 'PIECE' | 'DISPLAY' | null;
  /**
   * What one piece is called on customer documents ("stuk", "bowl", …; a key of
   * `GET /api/products/unit-names`). Also names the pieces inside a display.
   * Omitted or null on a write keeps the stored unit; the server reads null as "stuk".
   */
  unitKey?: string | null;
  /**
   * "Verkocht per". Travels with the packaging, also for a loose article.
   * Absent (an older server) or null reads as CARTON; null on a write keeps
   * the stored value. PACKAGE needs a display or gift box.
   */
  orderStep?: OrderStep | null;
}

/** One entry of the unit pick-list, in Dutch: "bowl" / "bowls" / "per bowl". */
export interface UnitName {
  key: string;
  one: string;
  other: string;
  /** The complete price phrase, e.g. "per bowl". */
  per: string;
  /** Compact form after a number in tables ("st." for stuk, otherwise the plural). */
  short: string;
}

/**
 * A product's unit in the language of a customer document. The plural forms
 * travel separately so the client applies its own plural rules; few and many
 * only differ from other in Polish.
 */
export interface LocalizedUnit extends UnitName {
  few: string;
  many: string;
}

export type GpCapacitySource = 'MANUAL' | 'CARTON' | 'HC_RATIO' | 'UNKNOWN';

export interface CartonDto {
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  piecesPerCarton: number | null;
  weightKg: number | null;
  /** Hand-counted pieces per 40' HC; null = derived from the carton size. */
  piecesPerHc?: number | null;
  /** What fits a 40' HC: the hand count, or full cartons by volume. */
  hcCapacity?: number | null;
  /** Manually confirmed product units per 20ft GP; null keeps automatic calculation active. */
  piecesPer20Ft?: number | null;
  /** Effective 20ft GP capacity, calculated by the API; never a manual input. */
  readonly gpCapacity?: number | null;
  readonly gpCapacitySource?: GpCapacitySource;
}

export interface PhotoDto {
  id: number;
  /** Canonical family-gallery photo behind an inherited projection. */
  familyPhotoId: number | null;
  origin: 'PRODUCT' | 'FAMILY';
  /** Inherited family photos remain downloadable but are edited on the family gallery. */
  readOnly: boolean;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  position: number;
  url: string;
  downloadUrl: string;
  /** Screen renditions; original download remains unchanged. */
  smallUrl?: string;
  mediumUrl?: string;
  /** The channels this photo opens; the first of the series is the internal lead. */
  leadFor?: PhotoRole[];
}

/** DOCUMENT = chosen by hand for quotes and invoices; it publishes nothing. */
export type PhotoRole = 'WEBSITE' | 'CATALOGUE' | 'DOCUMENT';

export interface PhotoRendition {
  url: string;
  widthPx: number | null;
  heightPx: number | null;
  sizeBytes: number;
  contentType: string;
}

export interface PhotoRenditions {
  original: PhotoRendition;
  small: PhotoRendition;
  medium: PhotoRendition;
  custom?: PhotoRendition | null;
}

export interface CataloguePhotoOption {
  /** Positive: family image. Negative: product-owned image. */
  id: number;
  productId: number | null;
  originalFilename: string;
  source: 'FAMILY' | 'PRODUCT';
  smallUrl: string;
  largeUrl: string;
}

export interface CataloguePhotoSelection {
  catalogueOverviewPhotoId: number | null;
  catalogueDetailPhotoId: number | null;
  catalogueDetailSize: 'STANDARD' | 'LARGE';
}

/** SERIES = a family photo ("reeksfoto"); OWN = a legacy upload that belongs to one product only. */
export type ProductPhotoKind = 'SERIES' | 'OWN';
/** Which colours a photo applies to, seen from the product the overview was asked for. */
export type ProductPhotoScope = 'THIS_VARIANT' | 'ALL_VARIANTS' | 'OTHER_VARIANT';
/**
 * The choices the owner makes per colour (MAIN, CATALOGUE_VARIANT, DOCUMENTS) or per series (the others).
 * MAIN is the website lead of this SKU. DOCUMENTS is the photo of quotes and invoices, chosen by
 * hand; without it they take the colour's catalogue photo. A server from before 2026-12 knows no
 * DOCUMENTS: there MAIN was also the photo on quotes and invoices.
 */
export type ProductPhotoRoleKey = 'MAIN' | 'QUOTE' | 'CATALOGUE_VARIANT' | 'CATALOGUE_OVERVIEW' | 'CATALOGUE_DETAIL' | 'DOCUMENTS';

/** Effective public visibility after the projection rules, not merely the selected channels. */
export interface ProductPhotoVisibility {
  website: boolean;
  catalogue: boolean;
  orderApp: boolean;
}

export interface ProductPhotoOverviewPhoto {
  /** "F<familyPhotoId>" for series photos, "P<productPhotoId>" for own photos. */
  key: string;
  kind: ProductPhotoKind;
  familyPhotoId: number | null;
  /** OWN: the own row; SERIES: this product's projection row, or null for other colours. */
  productPhotoId: number | null;
  scope: ProductPhotoScope;
  variantProductId: number | null;
  variantLabel: string | null;
  originalFilename: string;
  contentType: string;
  widthPx: number | null;
  heightPx: number | null;
  sizeBytes: number;
  smallUrl: string;
  mediumUrl: string;
  largeUrl: string;
  downloadUrl: string;
  visibility: ProductPhotoVisibility;
  /**
   * SERIES: the channels stored on the series photo, which can hold more than
   * `visibility` shows (for instance on an inactive colour). Null for OWN
   * photos; absent from older servers.
   */
  publishedChannels?: CatalogChannel[] | null;
  /** Why the website shows it: selected for the website, this SKU's lead, or the no-series fallback. */
  websiteReason: 'PUBLISHED' | 'LEAD' | 'FALLBACK' | null;
  /** SERIES: the channels can be toggled; OWN: always false. */
  publishable: boolean;
  /** Effective roles, explicit or automatic. */
  roles: ProductPhotoRoleKey[];
  /** OWN only: the series photo with the same file size, dimensions and type ("Dubbel"). */
  duplicateOfKey: string | null;
  familyPosition: number | null;
  ownPosition: number | null;
  /**
   * Every colour of the series that stored this photo as its website,
   * catalogue or documents choice; absent from older servers.
   */
  chosenFor?: PhotoChosenFor[];
}

/** A colour that stored a photo as its own choice (MAIN = website, DOCUMENTS = quotes and invoices). */
export interface PhotoChosenFor {
  productId: number;
  variantLabel: string;
  role: 'MAIN' | 'CATALOGUE_VARIANT' | 'DOCUMENTS';
}

/**
 * CHOSEN = a stored choice is the photo shown; AUTOMATIC = no stored choice,
 * something is shown; CHOSEN_NOT_SHOWN = a stored choice exists but the place
 * shows another photo or nothing; NONE = no stored choice, nothing shown.
 */
export type PhotoPlaceState = 'CHOSEN' | 'AUTOMATIC' | 'CHOSEN_NOT_SHOWN' | 'NONE';

export type PhotoPlaceReason =
  | 'NO_SERIES' | 'NO_PHOTO' | 'COLOUR_NOT_ACTIVE' | 'SERIES_NOT_ACTIVE'
  | 'OWN_COLOUR_SERIES_PHOTO' | 'ALL_COLOURS_SERIES_PHOTO' | 'OWN_PHOTO_FALLBACK'
  | 'FIRST_IN_SERIES_ORDER' | 'FIRST_SERIES_PHOTO' | 'FIRST_OWN_PHOTO'
  | 'FIRST_COLOUR_WEBSITE_PHOTO' | 'OWN_PHOTO_FIRST'
  | 'THIS_COLOUR_LEAD' | 'OTHER_COLOUR_LEAD_OVERRIDES' | 'OWN_PHOTO_FILLER'
  | 'SAME_AS_LARGE_PHOTO'
  | 'NOT_PUBLISHED_FOR_WEBSITE' | 'NOT_PUBLISHED_FOR_CATALOGUE' | 'NOT_PUBLISHABLE'
  | 'ALL_COLOURS_PHOTO_NOT_USED_PER_COLOUR' | 'SINGLE_COLOUR_SERIES'
  | 'CHOICE_NOT_AVAILABLE' | 'PHOTO_UNREADABLE'
  /* Documents only: the colour's catalogue choice, or its website choice, decides. */
  | 'CATALOGUE_CHOICE' | 'WEBSITE_CHOICE';

/** What one place (website, catalogue, documents) really shows, resolved by the server. */
export interface PhotoPlace {
  /** Key of the photo this place shows now; null = nothing. In photos[] or otherPhotos[]. */
  shownKey: string | null;
  /** Key of the stored choice, also when it is not shown; null = no choice stored. */
  chosenKey: string | null;
  state: PhotoPlaceState;
  /** Null only for CHOSEN. A newer server may send a reason this list does not know yet. */
  reason: PhotoPlaceReason | null;
  /** Role to send to PUT /photo-roles to change this place; null = not choosable here. */
  role: ProductPhotoRoleKey | null;
  /** COLOUR = the choice is for this colour only, SERIES = for every colour of the series. */
  scope: 'COLOUR' | 'SERIES';
  /** The colour the shown photo belongs to, or whose choice decides; null = all colours or not applicable. */
  relatedProductId: number | null;
  relatedLabel: string | null;
  /** True when relatedProductId is this product. */
  thisColour: boolean;
}

export interface PhotoPlaces {
  websiteColour: PhotoPlace;
  websiteOpening: PhotoPlace;
  documents: PhotoPlace;
  websiteQuote: PhotoPlace;
  catalogueColour: PhotoPlace;
  catalogueDetail: PhotoPlace;
  catalogueOverview: PhotoPlace;
  catalogueCompactRow: PhotoPlace;
}

/** Another colour's own photo that a place refers to. Never selectable for this colour. */
export interface OtherPhoto {
  key: string;
  /** The colour that owns the photo. */
  productId: number;
  variantLabel: string;
  originalFilename: string;
  widthPx: number | null;
  heightPx: number | null;
  smallUrl: string;
  mediumUrl: string;
  largeUrl: string;
}

/** The pdf the three catalogue places are computed for. */
export interface CatalogueAssumption {
  layout: 'BROCHURE';
  photosPerSeries: 1;
  /** Non-demo colours of the series (active or not) in variant order; [productId] without a series. */
  productIds: number[];
  /** False when this product is a demo and therefore not in productIds. */
  includesThisColour: boolean;
}

export interface ProductPhotoChoice {
  key: string;
  /** True when the owner chose it; false when the automatic rule picked it. */
  explicit: boolean;
}

/** Everything the redesigned photo section shows, resolved by the server for one product. */
export interface ProductPhotoOverview {
  productId: number;
  familyId: number | null;
  familyName: string | null;
  variantLabel: string | null;
  familyWebsiteStatus: PublicationStatus | null;
  photos: ProductPhotoOverviewPhoto[];
  main: ProductPhotoChoice | null;
  quote: ProductPhotoChoice | null;
  catalogueVariant: ProductPhotoChoice | null;
  catalogueOverview: ProductPhotoChoice | null;
  catalogueDetail: ProductPhotoChoice | null;
  /** Null for a product outside a series: the size is a series choice. */
  catalogueDetailSize: 'STANDARD' | 'LARGE' | null;
  /*
   * The fields below are absent from a server older than the places contract;
   * product-photos-state.ts then builds the places from the fields above.
   */
  /** What each of the eight places shows now. */
  places?: PhotoPlaces;
  /** Photos of other colours that a place refers to and photos[] does not hold. */
  otherPhotos?: OtherPhoto[];
  /** The website feed carries this series; says nothing about the last rebuild. */
  seriesLiveOnWebsite?: boolean;
  colourOnWebsite?: boolean;
  /** Public address of the series' product page; null when the series is not live. */
  websitePageUrl?: string | null;
  catalogueAssumption?: CatalogueAssumption;
}


/**
 * Private visual instruction for the supplier currently linked to a product.
 * These images are never part of Product.photos or ProductFamily.images and
 * therefore cannot enter the website, catalogue or order app by accident.
 */
export interface ProductSupplierAgreementPhoto {
  id: number;
  productId: number;
  supplierId: number;
  /** Stable order used by the supplier purchase PDF. */
  position: number;
  /** Short English caption printed with the photo; null means no caption. */
  caption: string | null;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  /** Authenticated inline image route, relative to the API base. */
  viewUrl: string;
  /** Authenticated attachment route, relative to the API base. */
  downloadUrl: string;
}

export interface ProductText {
  language: LanguageCode;
  name: string | null;
  description: string | null;
  colour: string | null;
  /**
   * Not translated: the Maat is one value for every language (Product.variantSize).
   * Kept for the API shape only: no screen shows or edits it, and a loaded value
   * goes back untouched (the size-neutral backend returns null and ignores it).
   */
  variantSize: string | null;
}

/** The home stock and cash projections need no gallery, carton or translations. */
export type DashboardProduct = Pick<Product, 'id' | 'name' | 'demo' | 'inventoryKnown' | 'stockQuantity'
  | 'landedCostEur' | 'computedSalesPriceEur'>;

export interface Product {
  id: number | null;
  /** Canonical customer-facing model shared by all colour variants. */
  familyId: number | null;
  canonicalVariantKey: string | null;
  canonicalBarcode: string | null;
  variantPosition: number | null;
  /** False when a migrated source did not contain a reliable stock value. */
  inventoryKnown: boolean | null;
  sku: string | null;
  name: string;
  /** Dimensions of the product itself - apart from variant and outer carton. */
  dimensions: Dimensions;
  /** Presentation packaging around the product; kind NONE when sold bare. */
  packaging: Packaging;
  /** Colour of the article; first of what may become product options. */
  colour: string | null;
  /** Optional exact swatch for this variant, stored as #RRGGBB. */
  colourHex: string | null;
  /** Human-readable size option such as S, 30 cm or XL. */
  variantSize: string | null;
  /** Customer-facing base copy; translated variants live in texts. */
  description: string | null;
  categoryId: number | null;
  supplierId: number | null;
  /** English internal product instruction included only on supplier purchase PDFs. */
  supplierNote: string | null;
  active: boolean;
  /** A demo piece: shown, never sold; invisible to every public channel. */
  demo?: boolean;
  /** Optional merchandising parent shared by colour/size SKUs. */
  familyKey: string | null;
  /** Stable URL identity used by the website and ordering app. */
  publicHandle: string | null;
  websiteStatus: PublicationStatus;
  orderAppStatus: PublicationStatus;
  barcodeInner: string | null;
  barcodeOuter: string | null;
  hsCode: string | null;
  carton: CartonDto;
  exwPrice: number | null;
  exwCurrency: Currency;
  extraUnitCost: number | null;
  landedCostEur: number | null;
  landedCostSource: string | null;
  markupPct: number | null;
  fixedSalesPriceEur: number | null;
  /** Server-owned result of the active price strategy. */
  computedSalesPriceEur: number;
  /** Stock in pieces; grows when a purchase order is received. */
  stockQuantity: number;
  photos: PhotoDto[];
  texts: ProductText[];
  /** Server-owned blockers that must be resolved before publishing. */
  publicationIssues: string[];
  describedAs?: string;
  cartonCbm?: number;
  pieceCbm?: number;
  /**
   * Server-owned: sales units in one order step of this product as saved
   * (pieces per carton, pieces per display, or 1). Absent from older servers;
   * never sent back.
   */
  readonly unitsPerOrderStep?: number;
  /** Only on GET /api/products?supplierId=X: that supplier's row. */
  offer?: ProductSupplierOffer | null;
}

/**
 * Product fields that may deliberately be equalised across colour variants.
 * Variant identity, barcodes, media, stock and supplier agreements are not
 * expressible here, so a caller cannot accidentally copy them.
 */
export type ProductSharedField =
  | 'NAME'
  | 'DESCRIPTION'
  | 'DIMENSIONS'
  | 'PACKAGING'
  | 'CARTON'
  | 'PURCHASE_PRICE'
  | 'SALES_PRICE'
  | 'HS_CODE'
  | 'SUPPLIER_NOTE';

export interface ProductSharedFieldsApplyRequest {
  expectedFamilyId: number;
  targetProductIds: number[];
  fields: ProductSharedField[];
}

export interface ProductSharedFieldsApplyResult {
  updatedProducts: number;
  updatedProductIds: number[];
}

export interface ProductFamilyText {
  language: LanguageCode;
  name: string | null;
  summary: string | null;
  description: string | null;
  format: string | null;
  highlights: string[];
  /** Shared by every variant; an empty list uses the public language fallback. */
  tags?: string[] | null;
  seoTitle: string | null;
  seoDescription: string | null;
}

export interface ProductFamilyImageAlt {
  language: LanguageCode;
  alt: string | null;
}

export interface ProductFamilyImage {
  id: number;
  sourceKey: string;
  sourceAssetId: string | null;
  sourceUrl: string | null;
  originalFilename: string;
  originalWidthPx: number | null;
  originalHeightPx: number | null;
  smallUrl: string;
  largeUrl: string;
  mediumUrl?: string;
  originalSizeBytes?: number;
  smallSizeBytes?: number;
  smallSha256: string;
  smallWidthPx: number | null;
  smallHeightPx: number | null;
  largeSha256: string;
  largeWidthPx: number | null;
  largeHeightPx: number | null;
  position: number;
  /** Product variant this image belongs to; null means the whole family. */
  variantProductId: number | null;
  variantExternalId: string | null;
  variantColor: string | null;
  altTextSource: string | null;
  altTexts: ProductFamilyImageAlt[];
  /** Explicit destinations for this asset; an empty list keeps it internal. */
  publishedChannels: CatalogChannel[];
}

export interface ProductPublicTranslationImage {
  imageId: number;
  position: number;
  altTexts: ProductFamilyImageAlt[];
}

export interface ProductPublicNameText {
  language: LanguageCode;
  publicName: string | null;
}

/** Customer-facing product name, deliberately separate from ERP/document names. */
export interface ProductPublicCopy {
  publicName: string | null;
  texts: ProductPublicNameText[];
}

export interface ProductPublicTranslationsSnapshot {
  revision: string;
  /** Null for a deliberately standalone product. */
  familyId: number | null;
  productId: number;
  familyTexts: ProductFamilyText[];
  productTexts: ProductText[];
  images: ProductPublicTranslationImage[];
  family: ProductFamily | null;
  product: Product;
  /** Optional while an older backend is being upgraded. */
  productPublicCopy?: ProductPublicCopy | null;
}

export interface ProductPublicTranslationsWrite {
  revision: string;
  familyId: number | null;
  familyTexts: ProductFamilyText[];
  productTexts: ProductText[];
  images: ProductPublicTranslationImage[];
  productPublicCopy?: ProductPublicCopy | null;
}

export interface ProductExternalIdentifier {
  source: string;
  identifierType: string;
  value: string;
}

export interface ProductFieldProvenance {
  fieldName: string;
  source: string;
  sourceRecordKey: string | null;
  rawValue: string | null;
  confidence: string | null;
  status: string;
}

export interface ProductSourceConflict {
  fieldName: string;
  reason: string;
  confidence: string | null;
  status: string;
}

export interface ProductFamilyDimensions {
  length: number | null;
  width: number | null;
  height: number | null;
  unit: string | null;
  raw: string | null;
}

export interface ProductPackage {
  id: number | null;
  sourceKey: string;
  packageType: string | null;
  position: number;
  length: number | null;
  width: number | null;
  height: number | null;
  dimensionUnit: string | null;
  piecesPerPackage: number | null;
  weight: number | null;
  weightUnit: string | null;
  raw: string | null;
  variantExternalId: string | null;
  productId: number | null;
  axisMeaningConfirmed: boolean | null;
  sourceType: string | null;
  sourceLocation: string | null;
  operational: boolean | null;
  confidence: string | null;
}

export interface ProductPriceObservation {
  id: number;
  ownerType: string;
  ownerKey: string;
  productId: number | null;
  context: string;
  amount: number | null;
  currency: string | null;
  taxContext: string | null;
  incoterm: string | null;
  market: string | null;
  sourceType: string | null;
  sourceLocation: string | null;
  rawValue: string | null;
  publicPrice: boolean;
  publicRole: string | null;
}

export interface ProductCollection {
  id: number;
  key: string;
  name: string;
  mobileName: string | null;
  eyebrow: string | null;
  description: string | null;
  position: number;
  featuredProductId: number | null;
  primary: boolean;
}

export interface ProductFamilyMember {
  productId: number;
  canonicalVariantKey: string | null;
  sku: string | null;
  name: string;
  colour: string | null;
  colourHex: string | null;
  size: string | null;
  position: number;
  active: boolean;
  /** Server-owned photo eligibility; absent on older backends and drafts. */
  hasPublicWebsiteImage?: boolean;
  /** Manual website notice only. Absence means that the website follows available stock. */
  websiteStock?: WebsiteStockNotice | null;
}

/** Both dates absent = temporary. A single day only needs expectedFrom. */
export interface WebsiteStockNotice {
  expectedFrom: string | null;
  expectedUntil: string | null;
}

export interface WebsiteStockWrite extends WebsiteStockNotice {
  productIds: number[];
  outOfStock: boolean;
}

/** Optimistic identity precondition and target for one persisted family member. */
export interface ProductFamilyVariantIdentityFinalization {
  sku: string;
  expectedCanonicalVariantKey: string | null;
  canonicalVariantKey: string;
}

/**
 * One-time identity finalization for an imported family that is still fully in draft.
 * The complete SKU list prevents a stale editor from silently missing a moved variant.
 */
export interface ProductFamilyIdentityFinalization {
  expectedFamilyKey: string;
  familyKey: string;
  publicHandle: string;
  variants: ProductFamilyVariantIdentityFinalization[];
}

/**
 * Customer-facing model data. Operational stock, purchase and packaging fields
 * remain on Product, while this record is shared by every colour variant.
 */
export interface ProductFamily {
  id: number | null;
  familyKey: string;
  publicHandle: string | null;
  categoryId: number | null;
  categoryKey: string | null;
  categoryName: string | null;
  categoryPosition: number;
  collectionKey: string | null;
  collections: ProductCollection[];
  productPosition: number;
  /** Variant whose image represents this family on listing cards. */
  cardFeaturedProductId: number | null;
  /** Independent print choices; empty means the catalogue's automatic selection. */
  catalogueOverviewPhotoId?: number | null;
  catalogueDetailPhotoId?: number | null;
  catalogueDetailSize?: 'STANDARD' | 'LARGE';
  cataloguePhotoOptions?: CataloguePhotoOption[];
  /** Stored "Vraag een offerte" photo (signed id like the catalogue choices); null = automatic. */
  websiteQuotePhotoId?: number | null;
  /** The photo the quote page really shows after resolving a stale or automatic choice. */
  effectiveWebsiteQuotePhotoId?: number | null;
  tags: string[];
  websiteStatus: PublicationStatus;
  orderAppStatus: PublicationStatus;
  /** Reserved now so the later dashboard-to-catalogue sync needs no remodel. */
  catalogueStatus: PublicationStatus;
  active: boolean;
  name: string;
  summary: string | null;
  description: string | null;
  format: string | null;
  highlights: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  dimensions: ProductFamilyDimensions | null;
  texts: ProductFamilyText[];
  packages: ProductPackage[];
  images: ProductFamilyImage[];
  externalIdentifiers: ProductExternalIdentifier[];
  /** Source observations stay read-only until currency and commercial context are confirmed. */
  priceObservations: ProductPriceObservation[];
  provenance: ProductFieldProvenance[];
  conflicts: ProductSourceConflict[];
  publicationIssues: string[];
  /** Read-only projection of the operational products linked to this family. */
  members: ProductFamilyMember[];
  variantCount: number;
}

/** A category's own photo; the first one opens the collection on the website and in the catalogue. */
export interface CategoryPhoto {
  id: number;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  position: number;
}

export interface Category {
  id: number | null;
  /** Read-only on a save; the photo flows change them. */
  photos?: CategoryPhoto[];
  /** Optimistic-lock revision returned by the server; null for a new/legacy draft. */
  revision?: number | null;
  code: string;
  name: string;
  /** Optional short label used in the public website's desktop navigation. */
  navigationName?: string | null;
  /** Optional label used for this category in the public website footer. */
  footerName?: string | null;
  /** Short label used where mobile navigation has limited space. */
  mobileName: string | null;
  /** Optional small line shown above the category title on the public website. */
  eyebrow: string | null;
  description: string | null;
  /** Customer-facing category copy; base fields remain the operational fallback. */
  texts: CategoryText[];
  position: number;
  /** Operational SKU used for this collection's promotional visual. */
  featuredProductId: number | null;
}

export interface CategoryText {
  language: LanguageCode;
  name: string | null;
  navigationName?: string | null;
  footerName?: string | null;
  description: string | null;
  eyebrow: string | null;
  mobileName: string | null;
}

export type ContentTranslationScope = 'WEBSITE' | 'CATALOG';

export interface ContentTranslationText {
  language: LanguageCode;
  value: string | null;
}

export interface ContentTranslationGroup {
  scope: ContentTranslationScope;
  key: string;
  label: string;
  required: boolean;
  /** Seeded public contract keys cannot be renamed, reclassified or deleted. */
  system: boolean;
  revision: number;
  texts: ContentTranslationText[];
  missingLanguages: LanguageCode[];
}

export interface ContentTranslationOverview {
  languages: ContentTranslationLanguage[];
  groups: ContentTranslationGroup[];
}

export interface ContentTranslationLanguage {
  language: LanguageCode;
  code: string;
  label: string;
}

export interface ContentTranslationWrite {
  revision: number;
  label: string;
  required: boolean;
  texts: ContentTranslationText[];
}

export interface ContentTranslationCreate {
  scope: ContentTranslationScope;
  key: string;
  label: string;
  required: boolean;
  texts: ContentTranslationText[];
}

export type WebsiteRebuildState =
  | 'NOT_CONFIGURED'
  | 'QUEUED'
  | 'TRIGGERED'
  | 'LIVE'
  | 'FAILED_OR_STALE';

/** Public-safe deploy state. Hook URLs and credentials never leave the backend. */
export interface WebsiteRebuildStatus {
  status: WebsiteRebuildState;
  queuedAt: string | null;
  lastAttemptAt: string | null;
  hookAcceptedAt: string | null;
  liveAt: string | null;
  nextAttemptAt: string | null;
  currentRevision: string | null;
  liveRevision: string | null;
  lastError: string | null;
}

export type WebsiteBuilderSectionKey =
  | 'hero'
  | 'range'
  | 'order'
  | 'counter'
  | 'flowerbox'
  | 'soap'
  | 'occasion'
  | 'retail'
  | 'faq'
  | 'catalog'
  | 'quote';

export interface WebsiteBuilderSection {
  key: WebsiteBuilderSectionKey;
  enabled: boolean;
}

export interface WebsiteBuilderLayout {
  sections: WebsiteBuilderSection[];
}

export interface WebsiteBuilderHomepage {
  revision: string | number;
  draft: WebsiteBuilderLayout;
  published: WebsiteBuilderLayout;
  updatedAt: string | null;
  publishedAt: string | null;
}

export interface PublicWebsiteLayout {
  revision: string | number;
  homepage: WebsiteBuilderLayout;
}

export interface HsCode {
  id: number | null;
  code: string;
  description: string | null;
  dutyRatePct: number;
}

export interface Supplier {
  id: number | null;
  /** Legal/company name used on purchase documents. */
  name: string;
  /** ISO country code. The backend keeps the country name out of the wire shape. */
  country: string;
  /** International postal address; nullable because older suppliers may be incomplete. */
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string;
  region: string | null;
  contact: string;
  email: string;
  phone: string;
  currency: Currency;
  incoterm: string;
  portOfLoading: string;
  leadTimeDays: number;
  notes: string;
}

/** The languages we communicate to a customer in. */
export type LanguageCode = 'NL' | 'FR' | 'EN' | 'DE' | 'ES' | 'PL' | 'PT' | 'TR' | 'EL';

export const LANGUAGES: { code: LanguageCode; label: string }[] = [
  { code: 'NL', label: 'Nederlands' },
  { code: 'FR', label: 'Frans' },
  { code: 'EN', label: 'Engels' },
  { code: 'DE', label: 'Duits' },
  { code: 'ES', label: 'Spaans' },
  { code: 'PL', label: 'Pools' },
  { code: 'PT', label: 'Portugees' },
  { code: 'TR', label: 'Turks' },
  { code: 'EL', label: 'Grieks' },
];

/** Where a customer stands in the follow-up: new lead, talking, buying, gone quiet, lost. */
export type CrmStatus = 'NIEUW' | 'IN_GESPREK' | 'ACTIEF' | 'SLAPEND' | 'VERLOREN';

/** One tick of the follow-up checklist (mailed, called, catalogue sent, ...): the server stamps when and by whom. */
export interface CustomerTouchpoint {
  kind: string;
  at: string;
  by: string | null;
}

export interface Customer {
  id: number | null;
  company: string;
  contact: string;
  email: string;
  phone: string;
  vatNumber: string;
  countryCode: string;
  /** Language this customer gets their quote, mail and portal in. */
  language: LanguageCode;
  address: string;
  postalCode: string;
  city: string;
  incoterm: string;
  paymentTerms: string;
  notes: string;
  createdAt?: string;
  /** A partner who co-orders containers at our landed cost and sells the goods at auction. */
  partner?: boolean;
  /** Our default share of that partner's auction profit, in percent. */
  partnerSharePct?: number | null;
  /** The part of the landed cost the partner pays up front, in percent; the rest is settled after the auction. */
  partnerCostPct?: number | null;
  /** Goods cleared in the Netherlands through our limited fiscal representative: VAT shifts to the customer (art. 12.3 Wet OB). */
  fiscalRepresentative?: boolean;
  /** A sentence of our own on every quote and invoice for this customer. */
  invoiceNote?: string | null;
  /** Follow-up status; null from a client keeps the stored one, a new customer starts as NIEUW. */
  crmStatus?: CrmStatus | null;
  /** The ticked follow-up steps; null from a client keeps the stored list, [] clears it. */
  touchpoints?: CustomerTouchpoint[];
  /**
   * Made by a partner in the Partnerportaal (a buyer of a direct sale): who and when, and whether staff checked the
   * record ("Nagekeken"). Server-owned, read-only; absent on an older backend and for every other customer.
   */
  partnerOrigin?: CustomerPartnerOrigin | null;
}

/** Where a partner-made customer came from (Partnerportaal, round 2). */
export interface CustomerPartnerOrigin {
  /** The partner customer's company, e.g. "Frans Verhoeven Bloemen BV". */
  partnerName: string | null;
  /** The partner login's name, e.g. "Frans". */
  createdByName: string | null;
  createdAt: string | null;
  /** Null until staff mark it Nagekeken on the customer sheet. */
  reviewedAt: string | null;
}

export interface Country {
  code: string;
  name: string;
  minOrderValue: number;
  freightPerPallet: number;
  minFreight: number;
  handling: number;
  vatRatePct: number;
  transitDays: number;
  /** EU member state? Determines the VAT regime. */
  euMember: boolean;
}

export interface DiscountTier {
  id: number | null;
  scope: 'LINE' | 'ORDER';
  /** Required for LINE tiers; ORDER tiers always keep this empty. */
  productId: number | null;
  minQuantity: number;
  percent: number;
}

/* ------------------------------------------------------------ purchasing */

/** One forwarder quote on a China -> Rotterdam route; feeds the dashboard. */
export interface FreightRate {
  id: number | null;
  route: string;
  quotedOn: string;
  usdPerContainer: number;
}

/** Provenance and cache health for one licensed freight benchmark. */
export interface MarketSourceStatus {
  code: string;
  label: string;
  scope: string;
  metric: 'USD_PER_40FT' | 'INDEX_POINTS';
  referenceKind: 'EXACT_ROUTE' | 'BROAD_REFERENCE';
  sourceName: string;
  sourceUrl: string;
  termsUrl: string;
  automatedAccessAuthorized: boolean;
  state: 'CURRENT' | 'STALE' | 'NO_DATA' | 'FAILED' |
      'CACHE_AFTER_FAILURE' | 'DISABLED' | 'PROVIDER_ACCESS_REQUIRED' |
      'CACHE_AFTER_ACCESS_BLOCK';
  detail: string;
  lastCheckedAt: string | null;
  lastSuccessfulAt: string | null;
  latestPublishedOn: string | null;
  latestValue: number | null;
}

export interface PurchaseOrderLine {
  id: number | null;
  productId: number;
  quantity: number;
  exwPrice: number | null;
  exwCurrency: Currency | null;
  extraUnitCost: number | null;
  /** Quantity as placed with the supplier; null for lines added afterwards. */
  orderedQuantity: number | null;
  /** What the agreed price covers: at the factory gate, or delivered with duty paid. Null = EXW. */
  priceBasis?: 'EXW' | 'DDP' | null;
  /** Pieces that arrived broken; in quantity, never in stock. */
  damagedQuantity?: number | null;
  /** Frozen supplier/purchase value per piece at receipt; null when a legacy receipt still needs valuation. */
  receiptUnitValueEur?: number | null;
  /** What was wrong on arrival, in our own words; printed on the next supplier order. */
  issueNote?: string | null;
  /** The Enrosed kost this line carries when the buyer spreads it by hand (allocExtra MANUAL). */
  extraShareEur?: number | null;
  /** The product_supplier row of the order's supplier; server-owned, sent back as loaded, ignored by the server. */
  productSupplierId?: number | null;
  /** That row's Versie, snapshotted when the order is placed; server-owned, sent back as loaded, ignored by the server. */
  supplierVersionLabel?: string | null;
  /** The supplier's own reference, snapshotted when the order is placed; server-owned, sent back as loaded, ignored by the server. */
  supplierReference?: string | null;
}

/** An earlier container on which a product arrived short or damaged. */
export interface ReceiptIssue {
  orderId: number;
  orderNumber: string;
  receivedOn: string | null;
  ordered: number;
  received: number;
  damaged: number;
  missing: number;
  note: string | null;
  /** Reported after receipt, while unpacking; part of damaged/missing. Absent on older backends. */
  laterDamaged?: number;
  laterMissing?: number;
  laterNote?: string | null;
  /** The supplier of that container. Absent on older backends. */
  supplierId?: number | null;
}

/** One complaint on a received container: counted at receipt, or reported while unpacking. */
export interface ReceiptReport {
  productId: number;
  sku: string | null;
  productName: string;
  source: 'ARRIVAL' | 'LATER';
  on: string | null;
  damaged: number;
  missing: number;
  note: string | null;
  actor: string | null;
}

/** What arrived of one line, and how much of that was broken. */
export interface ReceivedLine {
  productId: number;
  received: number;
  damaged: number;
  /** Value snapshot used for durable receipt-loss reporting. */
  unitValueEur?: number | null;
  /** What was wrong, when something was. */
  issueNote?: string | null;
}

export interface Receipt {
  lines: ReceivedLine[];
  bookStock: boolean;
  paidTotalEur: number | null;
  receivedOn: string | null;
  note: string | null;
}

/** Aggregate over receipt lines that arrived short or damaged. */
export interface ReceiptVarianceTotals {
  affectedOrders: number;
  affectedLines: number;
  orderedPieces: number;
  receivedPieces: number;
  missingPieces: number;
  overReceivedPieces: number;
  damagedPieces: number;
  usablePieces: number;
  missingValueEur: number;
  damagedValueEur: number;
  totalLossValueEur: number;
  unvaluedLossPieces: number;
  valuationComplete: boolean;
}

/** One durable product-level deviation from a received purchase order. */
export interface ReceiptVarianceRow {
  orderId: number;
  orderNumber: string;
  orderAlias: string | null;
  receivedOn: string | null;
  expectedArrival: string | null;
  supplierId: number | null;
  supplierName: string;
  lineId: number | null;
  productId: number;
  productSku: string | null;
  productName: string;
  orderedPieces: number;
  receivedPieces: number;
  missingPieces: number;
  overReceivedPieces: number;
  damagedPieces: number;
  usablePieces: number;
  receiptUnitValueEur: number | null;
  missingValueEur: number | null;
  damagedValueEur: number | null;
  totalLossValueEur: number | null;
  valuationComplete: boolean;
}

export interface ReceiptVarianceReport {
  totals: ReceiptVarianceTotals;
  rows: ReceiptVarianceRow[];
}

export interface ReceiptVarianceFilters {
  from?: string | null;
  to?: string | null;
  supplierId?: number | null;
  productId?: number | null;
  orderId?: number | null;
}

export type PaymentTerms = 'THIRDS' | 'THIRD_TWO_THIRDS_SHIPPED' | 'THIRD_TWO_THIRDS_ARRIVED' | 'HALF_HALF' | 'HALF_HALF_ARRIVED'
  | 'DEPOSIT_30_70' | 'DEPOSIT_30_70_ARRIVED' | 'DEPOSIT_30_40_30' | 'FULL_UPFRONT' | 'FULL_ON_ARRIVAL' | 'CUSTOM';

/**
 * One instalment of a payment plan: a share of the goods value and when it
 * falls due. FREIGHT never comes from a plan: the server adds it as the
 * supplier term 'Zeevracht (CIF)' when the supplier invoices the sea freight
 * (freightViaSupplier), due like SHIPPED.
 */
export interface Instalment { label: string; share: number; due: 'ORDERED' | 'SHIPPED' | 'FREIGHT' | 'ARRIVED'; }

export const PAYMENT_TERMS: { value: PaymentTerms; label: string; instalments: Instalment[] }[] = [
  { value: 'THIRDS', label: '1/3 · 1/3 · 1/3 (bestelling, vertrek, aankomst)', instalments: [
    { label: '1/3 bij bestelling', share: 1 / 3, due: 'ORDERED' },
    { label: '1/3 bij vertrek', share: 1 / 3, due: 'SHIPPED' },
    { label: '1/3 bij aankomst', share: 1 / 3, due: 'ARRIVED' } ] },
  { value: 'THIRD_TWO_THIRDS_SHIPPED', label: '1/3 bij bestelling, 2/3 bij vertrek', instalments: [
    { label: '1/3 bij bestelling', share: 1 / 3, due: 'ORDERED' },
    { label: '2/3 bij vertrek', share: 2 / 3, due: 'SHIPPED' } ] },
  { value: 'THIRD_TWO_THIRDS_ARRIVED', label: '1/3 bij bestelling, 2/3 bij aankomst', instalments: [
    { label: '1/3 bij bestelling', share: 1 / 3, due: 'ORDERED' },
    { label: '2/3 bij aankomst', share: 2 / 3, due: 'ARRIVED' } ] },
  { value: 'HALF_HALF', label: '50% bij bestelling, 50% bij vertrek', instalments: [
    { label: '50% bij bestelling', share: 0.5, due: 'ORDERED' },
    { label: '50% bij vertrek', share: 0.5, due: 'SHIPPED' } ] },
  { value: 'HALF_HALF_ARRIVED', label: '50% bij bestelling, 50% bij aankomst', instalments: [
    { label: '50% bij bestelling', share: 0.5, due: 'ORDERED' },
    { label: '50% bij aankomst', share: 0.5, due: 'ARRIVED' } ] },
  { value: 'DEPOSIT_30_70', label: '30% bij bestelling, 70% bij vertrek', instalments: [
    { label: '30% bij bestelling', share: 0.3, due: 'ORDERED' },
    { label: '70% bij vertrek', share: 0.7, due: 'SHIPPED' } ] },
  { value: 'DEPOSIT_30_70_ARRIVED', label: '30% bij bestelling, 70% bij aankomst', instalments: [
    { label: '30% bij bestelling', share: 0.3, due: 'ORDERED' },
    { label: '70% bij aankomst', share: 0.7, due: 'ARRIVED' } ] },
  { value: 'DEPOSIT_30_40_30', label: '30% · 40% · 30% (bestelling, vertrek, aankomst)', instalments: [
    { label: '30% bij bestelling', share: 0.3, due: 'ORDERED' },
    { label: '40% bij vertrek', share: 0.4, due: 'SHIPPED' },
    { label: '30% bij aankomst', share: 0.3, due: 'ARRIVED' } ] },
  { value: 'FULL_UPFRONT', label: '100% bij bestelling', instalments: [ { label: '100% bij bestelling', share: 1, due: 'ORDERED' } ] },
  { value: 'FULL_ON_ARRIVAL', label: '100% bij aankomst', instalments: [ { label: '100% bij aankomst', share: 1, due: 'ARRIVED' } ] },
  { value: 'CUSTOM', label: 'Anders: eigen verdeling', instalments: [] },
];

/** Who got the money: the factory, the forwarder and customs, the inspection and other named costs, or whatever else it cost to pay. */
export type Payee = 'SUPPLIER' | 'LOGISTICS' | 'SEPARATE' | 'OTHER';

/** One amount paid on a purchase order, kept as it left the bank. */
export interface PurchasePaymentOrigin {
  source: 'OLD_BANK_ACCOUNT' | 'OTHER_COMPANY';
  payerName: string | null;
  note: string | null;
}

export interface PurchasePayment {
  origin?: PurchasePaymentOrigin | null;
  id: number;
  orderId: number;
  paidOn: string;
  amount: number;
  currency: Currency;
  amountEur: number;
  label: string | null;
  actor: string | null;
  recordedAt: string;
  payee?: Payee | null;
  /** The payment that settles its stream, whatever the amount. */
  settles?: boolean;
  /** Supplier instalment receiving this payment; null distributes it over the plan. */
  instalmentDue?: Instalment['due'] | null;
  /** The bank line that carried this payment, once it was noted on the bank. */
  bankStatementLineId?: number | null;
  /** Root id when this payment is one transfer of a payment paid in parts; null when never split. */
  groupId?: number | null;
  /** Explicit invoice; null = automatic (the payee's only invoice). */
  invoiceId?: number | null;
}

/** What the editor sends for a container payment (POST and PUT …/payments). */
export interface PurchasePaymentWrite {
  paidOn: string;
  amount: number;
  currency: Currency;
  label: string | null;
  payee: Payee;
  settles?: boolean;
  instalmentDue?: Instalment['due'] | null;
  /**
   * The euro amount the bank debited, for USD/CNY only. Omitted: the order rate
   * on POST, and on PUT the stored euro value survives unchanged money (so a
   * settle/undo never revalues a bank amount). Never sent for EUR payments.
   */
  amountEur?: number | null;
  /** PUT: sent only when the select changed (null included); omitted keeps the stored value; null = automatisch. */
  invoiceId?: number | null;
  /** SEPARATE only; true sets the container flag 'Inspectie via leverancier'. */
  inspectionViaSupplier?: boolean;
  /** PUT only: apply label, payee, settles, term and invoice to every transfer of the group. */
  applyToGroup?: boolean;
}

/** Why the supplier owes us money back: short delivery, damage, a price difference or something else. */
export type SupplierCreditReason = 'SHORTAGE' | 'DAMAGE' | 'PRICE' | 'OTHER';
/** Tegoed open, verrekend on another container of the same supplier, or terugbetaald by the supplier. */
export type SupplierCreditStatus = 'OPEN' | 'OFFSET' | 'REFUNDED';

/** A credit the supplier owes on a container ('Tegoed leverancier'); always the Leverancier payee. */
export interface PurchaseSupplierCredit {
  id: number;
  notedOn: string;
  amount: number;
  currency: Currency;
  /** At the order rate, or the actual euro when given (a refund may carry the bank amount). */
  amountEur: number;
  reason: SupplierCreditReason;
  note: string | null;
  status: SupplierCreditStatus;
  /** The day it was refunded or offset. */
  settledOn: string | null;
  offsetOrderId: number | null;
  offsetOrderNumber: string | null;
  /** The supplier payment on the other container that offsets this credit. */
  offsetPaymentId: number | null;
  recordedAt: string;
  actor: string | null;
}

/** On a target container: which of its payments is a credit offset from another container. */
export interface PurchaseCreditOffset {
  creditId: number;
  sourceOrderId: number;
  sourceOrderNumber: string | null;
  paymentId: number;
  amountEur: number;
}

/** POST …/supplier-credits. */
export interface SupplierCreditWrite {
  notedOn: string;
  amount: number;
  currency: Currency;
  /** The actual euro, for USD/CNY only; omitted: the order rate. */
  amountEur?: number | null;
  reason: SupplierCreditReason;
  note?: string | null;
}

/** PUT …/supplier-credits/{id}: amount, currency, reason and note only while OPEN; REFUNDED needs settledOn. */
export interface SupplierCreditUpdate {
  amount?: number;
  currency?: Currency;
  amountEur?: number | null;
  reason?: SupplierCreditReason;
  note?: string | null;
  status?: Exclude<SupplierCreditStatus, 'OFFSET'>;
  settledOn?: string | null;
}

/** POST …/supplier-credits/{id}/offset: a supplier payment on another container of the same supplier. */
export interface SupplierCreditOffsetWrite {
  targetOrderId: number;
  paidOn: string;
  instalmentDue?: Instalment['due'] | null;
}

/** One payment on a container as the bank saw it, with the container it went to. */
export interface PurchasePaymentRow {
  origin?: PurchasePaymentOrigin | null;
  id: number;
  orderId: number;
  orderNumber: string | null;
  orderAlias: string | null;
  paidOn: string;
  amountEur: number;
  label: string | null;
  payee?: Payee | null;
  bankStatementLineId?: number | null;
  /** Missing on a server without the invoice round (2026-10-15). */
  amount?: number;
  currency?: Currency;
  instalmentDue?: Instalment['due'] | null;
  settles?: boolean;
  /** Root id of the payment paid in parts this row belongs to; null when never split. */
  groupId?: number | null;
  /** The invoice this payment resolves to (explicit or automatic); never written back. */
  resolvedInvoiceId?: number | null;
  invoiceNumber?: string | null;
  /** A credit of another container offset on this one: no bank transfer, never needs proof. */
  creditOffset?: boolean;
  /** What the payment said before it first followed a bank transaction (2026-10-16); null when it never did or was edited by hand since. */
  bankAdjustedFromEur?: number | null;
  bankAdjustedFromOn?: string | null;
}

/** PROFORMA_INVOICE (2026-10-19, backend B1): the supplier's PI, an invoice file of the supplier until the commercial invoice arrives. */
export type DocumentKind = 'PAYMENT_PROOF' | 'COMMERCIAL_INVOICE' | 'PROFORMA_INVOICE' | 'INVOICE' | 'PACKING_LIST' | 'BILL_OF_LADING' | 'CUSTOMS' | 'OTHER';

/** An invoice of a container: number, date and amount; the terms and payments of its payee point to it. */
export interface PurchaseInvoice {
  id: number;
  orderId: number;
  payee: Payee;
  payeeLabel: string;
  number: string;
  invoiceDate: string;
  amount: number;
  currency: Currency;
  amountEur: number;
  documentId: number | null;
  documentName: string | null;
  notes: string | null;
  actor: string | null;
  recordedAt: string;
  /** The payee's first registered invoice (lowest id). */
  primary: boolean;
  /** The supplier's primary invoice also covers the inspection paid via the supplier. */
  coversInspection: boolean;
  /** Payments resolving to this invoice, ascending. */
  paymentIds: number[];
  paidEur: number;
}

/** A legacy invoice file of the container without invoice data ('Gegevens invullen'). */
export interface PurchaseInvoiceFile {
  documentId: number;
  /** The document's kind (B1): COMMERCIAL_INVOICE, PROFORMA_INVOICE, INVOICE or an older OTHER 'Factuur …'; absent from an older server. */
  kind?: DocumentKind;
  label: string | null;
  originalFilename: string;
  paymentId: number | null;
  payee: Payee;
}

/**
 * What a split of a payment over bank transactions answers: every member of
 * the group (or goods + inspection) and the touched lines; since round 2 one
 * sentence on what the link changed ('Bedrag en datum gevolgd van de
 * transactie: …'), null when nothing changed or on an identical retry.
 */
export interface PaymentSplitResult {
  payments: PurchasePayment[];
  lines: BankStatementLine[];
  notice?: string | null;
}

/**
 * bank-part's answer to a transaction larger than the payment: the payment
 * takes it (ADJUST), the rest is the inspection via the supplier
 * (INSPECTION), the rest is Transactiekosten, a new Bijkomende kosten
 * payment on the same line (FEE, 2026-10-19), or the rest stays open on the
 * transaction for something else (REST, 2026-12-17).
 */
export type BankPartHigher = 'ADJUST' | 'INSPECTION' | 'FEE' | 'REST';

/** POST /api/purchase-payment-splits/{paymentId}/bank-part. */
export interface PaymentPartRequest {
  bankStatementLineId: number;
  /** A USD/CNY part in the payment's own currency; null: the line as it is. */
  amount: number | null;
  higher?: BankPartHigher | null;
  withPaymentIds?: readonly number[];
  expectedAmountEur?: number | null;
  /**
   * That part of the line, in euro, becomes Transactiekosten (payee OTHER,
   * EUR) on the same line; the payment follows what is left (2026-10-19).
   */
  feeEur?: number | null;
  /**
   * What the screen showed as still to link on the transaction, no sign (2026-12-17). Sent on every link: a partly linked
   * transaction is refused without it, and one that changed meanwhile is refused with the server's sentence.
   */
  expectedOpenEur?: number | null;
}

/** POST / PUT …/invoices. */
export interface PurchaseInvoiceWrite {
  payee: Payee;
  number: string;
  invoiceDate: string;
  amount: number;
  currency: Currency;
  amountEur?: number | null;
  documentId?: number | null;
  notes?: string | null;
}

/** A file that belongs to a container. */
export interface PurchaseDocument {
  id: number;
  kind: DocumentKind;
  kindLabel: string;
  label: string | null;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  paymentId: number | null;
  actor: string | null;
  addedAt: string;
  orderId: number;
}

/** Who is owed what, in euro. */
export interface Payable {
  supplierEur: number;
  logisticsEur: number;
  enrosedEur: number;
  freightInSupplierPrice: boolean;
  ddp: boolean;
  /** CIF: origin costs + sea freight in the supplier's Afspraak (0 otherwise); optional while the backend rolls out. */
  supplierFreightEur?: number;
}

/** One purchase order behind a product's coming pieces; ONTVANGEN = received, stock not booked yet. */
export interface ExpectedStockOrder {
  orderId: number;
  orderNumber: string;
  /** The container as sales names it (Herkenbare naam, else the number). */
  name?: string | null;
  status: 'BESTELD' | 'ONDERWEG' | 'ONTVANGEN';
  quantity: number;
  expectedArrival: string | null;
  /** The day the container sailed; null until then. */
  shippedOn: string | null;
  receivedOn?: string | null;
  /** A partner container: its pieces are booked into the same stock. */
  partner?: boolean;
}

/** Pieces on the water for one product. */
export interface ExpectedStock {
  productId: number;
  /** Ordered and departed containers only, as always. */
  quantity: number;
  expectedArrival: string | null;
  orderNumbers: string[];
  orderIds: number[];
  /** Usable pieces of received containers that wait for their stock booking; absent from a backend before 2026-11-10. */
  arrivedQuantity?: number;
  /** Every order behind the figure; absent from a backend before 2026-11-10. */
  orders?: ExpectedStockOrder[];
}

/** One named cost booked apart from the piece price, next to the inspection. */
export interface OtherCost {
  label: string;
  amountEur: number | null;
}

export interface PurchaseOrder {
  id: number;
  number: string;
  /** Nickname next to the number, e.g. "voor Frans". */
  alias: string | null;
  supplierId: number;
  orderDate: string;
  status: 'CONCEPT' | 'BESTELD' | 'ONDERWEG' | 'ONTVANGEN';
  containerType: string;
  cnyToUsd: number;
  usdToEurGoods: number;
  usdToEurTransport: number;
  freightUsd: number;
  /** Factory to Chinese port - counts towards the customs value. */
  originCosts: number;
  originCurrency: Currency;
  /** From the port of discharge - outside the customs value. */
  destinationCostsEur: number;
  defaultDutyRatePct: number;
  extraRevenueEur: number;
  /** Inspection at the factory, in EUR: its own line on the order, never folded into a piece price. */
  inspectionCostEur?: number | null;
  /** Other named costs next to the inspection (certificate, lab test, ...): same rule, own lines. */
  otherCosts?: OtherCost[];
  /** Put away in the archive tab; null while on the working list. Server-owned. */
  archivedAt?: string | null;
  /** The partner who co-orders this container; null = we pay it ourselves. Server-owned: set through the partner flow. */
  partnerCustomerId?: number | null;
  /** The part of the landed cost the partner pays up front, in percent. */
  partnerCostPct?: number | null;
  /** Our share of the auction profit, in percent. */
  partnerSharePct?: number | null;
  /** How the inspection and other named costs travel; null = SEPARATE, apart from the piece price. */
  allocSeparate?: Allocation | null;
  allocFreight: Allocation;
  allocOrigin: Allocation;
  allocDestination: Allocation;
  allocExtra: Allocation;
  /** Port where this order leaves; fixed per order instead of following later supplier edits. */
  departurePort: string;
  /** Port of arrival (Rotterdam, Amsterdam, ...); drives the cost labels. */
  destinationPort: string;
  /** Stock location the container is unloaded at; null = the warehouse. */
  receivingLocationId?: number | null;
  /** Variants of one series share out costs as one product; null = on. */
  groupVariants?: boolean | null;
  /** When the container is expected; drives "te verwachten" on the products. */
  expectedArrival?: string | null;
  receivedOn?: string | null;
  /** Where the container is cleared; null = 'te bevestigen' (the screen suggests one from the destination port). */
  clearance?: Clearance | null;
  /** What was actually paid for the whole order; sometimes differs from the sum. */
  paidTotalEur?: number | null;
  /** Whether the received pieces were booked into stock; null on old orders = yes if received. */
  stockBooked?: boolean | null;
  /** How the supplier is paid; null = thirds. */
  paymentTerms?: PaymentTerms | null;
  /** A plan of one's own under CUSTOM: percentages at ordering, departure and arrival. */
  payPctOrdered?: number | null;
  payPctShipped?: number | null;
  payPctArrived?: number | null;
  /** The day the container sailed. */
  shippedOn?: string | null;
  /** Container / bill-of-lading number or a carrier tracking link. */
  trackingReference?: string | null;
  /** CIF: the supplier arranges and invoices the sea freight (and origin costs); null = no. Ignored when every line is DDP. */
  freightViaSupplier?: boolean | null;
  /** Inspection paid through the supplier (same transfer as the goods); server-owned, set by its own endpoint. */
  inspectionViaSupplier?: boolean | null;
  notes: string;
  lines: PurchaseOrderLine[];
}

export interface LandedCostLine {
  productId: number;
  productName: string;
  quantity: number;
  cartons: number;
  cbm: number;
  goodsUsd: number;
  goodsEur: number;
  originEur: number;
  freightEur: number;
  customsValueEur: number;
  dutyRatePct: number;
  dutySource: string;
  dutyEur: number;
  destinationEur: number;
  extraRevenueEur: number;
  totalEur: number;
  landedUnitEur: number;
  cbmShare: number;
  valueShare?: number;
  pieceShare?: number;
  /** This line's share of the inspection and the other named costs; inside totalEur and landedUnitEur when a key spreads them, else 0. */
  separateEur?: number | null;
}

export interface LandedCost {
  lines: LandedCostLine[];
  totals: {
    pieces: number; cartons: number; cbm: number;
    goodsUsd: number; goodsEur: number; originEur: number; freightEur: number;
    customsValueEur: number; dutyEur: number; destinationEur: number;
    extraRevenueEur: number; totalEur: number;
    averageUnitEur: number; effectiveDutyPct: number;
    /** Inspection and other named costs kept apart from the landed total, and the total with them. */
    inspectionEur?: number; otherCosts?: OtherCost[]; otherCostsEur?: number;
    separateCostsEur?: number; totalWithSeparateCostsEur?: number;
    /** True when a key spread the inspection and other costs into the piece prices. */
    separateCostsInPiecePrice?: boolean;
  };
  containerFill: {
    containerCode: string; capacityCbm: number; usedCbm: number;
    fillPercent: number; freeCbm: number; overflowCbm: number;
    minimumContainerCount?: number;
  } | null;
}

/** What the server adjusted to land on full cartons. */
export interface CartonAdjustment {
  productId: number;
  productName: string;
  requested: number;
  adjusted: number;
  piecesPerCarton: number;
}

/** Server-owned wording for every physical cost leg of the purchase route. */
export interface PurchaseCostLabels {
  originCountry: string;
  loadingPort: string;
  destinationPort: string;
  originCostsLabel: string;
  originRoute: string;
  seaFreightLabel: string;
  seaFreightRoute: string;
  destinationCostsLabel: string;
}

export interface PurchaseOrderView {
  order: PurchaseOrder;
  costing: LandedCost;
  adjustments: CartonAdjustment[];
  /** Receipt-only loss summary; optional while frontend and backend roll out independently. */
  receiptVariance?: ReceiptVarianceTotals;
  /** Server-owned creator metadata; null for orders from before the logbook. */
  createdBy: ActorRef | null;
  createdAt: string | null;
  /** Optional while a cached/older backend response is still in the browser. */
  costLabels?: PurchaseCostLabels;
  payable?: Payable;
  /** What the order waits on from us, in words; empty when nothing. */
  attention?: string[];
  /** Damage and shortages on this container: at receipt and reported afterwards. */
  receiptReports?: ReceiptReport[];
  /** Recorded container outflows against the agreed budget; read-only, never changes product prices. */
  reconciliation?: PurchaseReconciliation | null;
  /** Credits the supplier owes on this container; optional while the backend rolls out. */
  supplierCredits?: PurchaseSupplierCredit[];
  /** Payments on this container that offset a credit of another container. */
  creditOffsets?: PurchaseCreditOffset[];
  /** Invoices of the container; missing on a server without the invoice round (see paymentRoundOnServer). */
  invoices?: PurchaseInvoice[];
  /** Invoice files of the container that have no invoice data yet. */
  invoiceFiles?: PurchaseInvoiceFile[];
  /** The arrival set by hand (Aankomst sheet); missing on an older server. */
  arrival?: PurchaseArrival | null;
}

/**
 * The arrival set by hand. The container's day is order.expectedArrival; containerAt its hour at the port
 * ("08:30"). containerByHand: set by hand while the order has track & trace, so tracking leaves it alone.
 * warehouseOn / warehouseAt: when it is expected at the place it is unloaded at ("Lossen op", Zaltbommel).
 */
export interface PurchaseArrival {
  containerAt: string | null;
  containerByHand: boolean;
  warehouseOn: string | null;
  warehouseAt: string | null;
  /**
   * The day the linked ship arrived at the port of destination, from its port calls ("schip aangekomen", never
   * "container gelost"); missing on a server before 2026-11-16.
   */
  portArrivedOn?: string | null;
  /**
   * The departure day (order.shippedOn) was set by hand in the sheet, so tracking leaves it alone until a bill of
   * lading's day or a status step back. Always a boolean on a server with the departure by hand, missing on an
   * older one: its presence is how the screens know the server takes the day (departureOnServer).
   */
  departureByHand?: boolean;
}

/**
 * The Aankomst sheet's save. containerByHand counts while the order has track & trace: true keeps the day and
 * hour sent (Zelf instellen), false lets track & trace follow (the hour goes).
 */
export interface PurchaseArrivalRequest {
  containerOn: string | null;
  containerAt: string | null;
  containerByHand: boolean;
  warehouseOn: string | null;
  warehouseAt: string | null;
  /**
   * The departure day ("yyyy-mm-dd") the user set; sent only then, so a request that carries it means "by hand".
   * Left out, the server leaves the departure alone.
   */
  shippedOn?: string | null;
}

/* ---- track & trace from the bill of lading (2026-11-16): GET/POST /api/purchase-orders/{id}/bill-of-lading ---- */

/**
 * One document of the dossier as the server read it. readable: it counts as a bill of lading and its facts
 * are filled; otherwise note says in Dutch why not (no PDF, a scan without text, no bill recognised).
 */
export interface BillDocumentReading {
  documentId: number;
  filename: string;
  label: string | null;
  kind: DocumentKind;
  kindLabel: string;
  addedAt: string;
  readable: boolean;
  note: string | null;
  /** A draft bill: its ship can still change. */
  draft: boolean;
  carrier: string | null;
  billNumber: string | null;
  containers: string[];
  vessel: string | null;
  voyage: string | null;
  portOfLoading: string | null;
  portOfDischarge: string | null;
  /** "Laden on board" (yyyy-mm-dd); only a final bill has it. */
  onBoard: string | null;
  issuedOn: string | null;
}

/**
 * What taking over one readable bill would change, worked out by the server (the apply works it out again and
 * never trusts these values). imo: the ship's IMO when the ERP knows it, from the order's own link ('LINKED') or
 * from a ship linked before under this name ('KNOWN'); null when the user has to type it once.
 */
export interface BillProposal {
  documentId: number;
  reference: string | null;
  referenceChanges: boolean;
  vessel: string | null;
  voyage: string | null;
  imo: string | null;
  imoFrom: 'LINKED' | 'KNOWN' | null;
  shipChanges: boolean;
  /** The ship and voyage stored with the order as "what the B/L names" would change (a draft stores none). */
  billShipChanges: boolean;
  shippedOn: string | null;
  shippedOnChanges: boolean;
  /** The bill's ports and the order's are not the same places, in words; null when they agree. */
  portNote: string | null;
  warnings: string[];
}

/** The order as it stands, beside the proposals. vesselName: null while no feed named the linked ship. */
export interface BillCurrent {
  trackingReference: string | null;
  shippedOn: string | null;
  status: PurchaseOrder['status'];
  vesselImo: string | null;
  vesselName: string | null;
  departurePort: string | null;
  destinationPort: string | null;
  billVessel: string | null;
  billVoyage: string | null;
}

export interface BillOverview {
  orderId: number;
  current: BillCurrent;
  documents: BillDocumentReading[];
  /** One per readable bill. */
  proposals: BillProposal[];
  /** The bill to start on: final with an on-board day first, then other final bills, then drafts. */
  bestDocumentId: number | null;
}

/**
 * Take one bill over. imo: seven digits typed for a ship the ERP does not know yet, else null.
 * expectedReference: the reference the sheet was opened with (null = none); the server refuses when it changed.
 */
export interface BillApplyRequest {
  documentId: number;
  imo: string | null;
  expectedReference: string | null;
}

export type ReconciliationStatus = 'PLANNED' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID' | 'SETTLED_LOWER' | 'NOT_APPLICABLE' | 'ADDITIONAL';
export type UnitCostBasis = 'ORDERED' | 'USABLE_RECEIVED';

export interface PurchaseReconciliationStream {
  payee: Payee;
  label: string;
  status: ReconciliationStatus;
  plannedEur: number;
  paidEur: number;
  remainingEur: number;
  forecastEur: number;
  varianceEur: number;
  overpaidEur: number;
  settledSavingEur: number;
  explicitlySettled: boolean;
  finalized: boolean;
  paymentCount: number;
  /** SUPPLIER only: every credit of the order, any status; the forecast is paid + remaining − credit. */
  creditEur?: number;
}

export interface PurchaseReconciliationTotals {
  plannedExternalEur: number;
  paidEur: number;
  remainingEur: number;
  forecastExternalEur: number;
  varianceEur: number;
  internalMarkupEur: number;
  plannedPricingEur: number;
  forecastPricingEur: number;
  finalized: boolean;
  orderedQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
  usableQuantity: number;
  unitCostQuantity: number;
  unitCostBasis: UnitCostBasis;
  forecastExternalUnitEur: number | null;
  forecastPricingUnitEur: number | null;
  receiptRecorded: boolean;
  legacyPaidTotalEur: number | null;
  /** Credits of the supplier: all of them, and the part still open (neither refunded nor offset). */
  supplierCreditEur?: number;
  supplierCreditOpenEur?: number;
  /**
   * Per set / per stuk (2026-10-15; missing = PIECE). DISPLAY when every line is a set of the same size and noun,
   * MIXED when sets and pieces (or sets of different sizes) share the container.
   */
  setBasis?: 'PIECE' | 'DISPLAY' | 'MIXED';
  /** The pieces per set shared by every set line, else null. */
  setPieces?: number | null;
  /** The plural noun shared by every set line (e.g. 'rozen'), else null. */
  setUnitOther?: string | null;
  orderedPieceQuantity?: number;
  usablePieceQuantity?: number;
  unitCostPieceQuantity?: number;
  forecastExternalPieceEur?: number | null;
  forecastPricingPieceEur?: number | null;
  /** Round 2: the different products on the container (lines of one product count once). */
  productCount?: number;
  /**
   * Round 2: a container-wide figure per stuk or per set means something:
   * only with one product (ReconciliationUnits.containerAverage counts
   * products, never families); otherwise the screens show the cost per
   * product. Missing on an older server: the ERP applies the same rule
   * (nacalcUnitMix).
   */
  containerAverage?: boolean;
}

export interface PurchaseReconciliationLine {
  productId: number | null;
  productName: string;
  orderedQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
  usableQuantity: number;
  unitCostQuantity: number;
  unitCostBasis: UnitCostBasis;
  plannedExternalEur: number;
  paidEur: number;
  remainingEur: number;
  forecastExternalEur: number;
  varianceEur: number;
  internalMarkupEur: number;
  forecastPricingEur: number;
  forecastExternalUnitEur: number | null;
  forecastPricingUnitEur: number | null;
  allocationBasis: string;
  /** The supplier credit allocated to this line (missing value, damaged value or goods value). */
  creditEur?: number;
  /** Per set / per stuk (2026-10-15; missing = PIECE, 1 piece per unit). Quantities and unit figures stay per sales unit. */
  salesUnit?: 'PIECE' | 'DISPLAY';
  piecesPerUnit?: number;
  unitKey?: string;
  unitOne?: string;
  unitOther?: string;
  pieceQuantity?: number;
  forecastExternalPieceEur?: number | null;
  forecastPricingPieceEur?: number | null;
}

export interface PurchaseReconciliation {
  streams: PurchaseReconciliationStream[];
  totals: PurchaseReconciliationTotals;
  lines: PurchaseReconciliationLine[];
  notes: string[];
  supplierInstalments?: PurchaseInstalmentReconciliation[];
}

/**
 * One supplier term as the server reconciles it. The terms of a payee net:
 * a surplus on one term covers a shortfall on another, so remainingEur,
 * overpaidEur and settledSavingEur are the netted figures and paidEur stays
 * what was booked on the term. A term settled on its own stays out of the
 * netting.
 */
export interface PurchaseInstalmentReconciliation {
  due: Instalment['due'];
  label: string;
  plannedEur: number;
  paidEur: number;
  remainingEur: number;
  settledSavingEur: number;
  overpaidEur: number;
  explicitlySettled: boolean;
  finalized: boolean;
  /**
   * Netted with the payee's other terms: above zero another term's surplus
   * covered this shortfall, below zero this surplus covered another term.
   * Missing in an older response, which counts as zero.
   */
  offsetEur?: number;
}

/* ----------------------------------------------------------------- sales */

/** A free line next to the products: assembly, an extra transport leg, a sample. Outside the tiers. */
export interface SalesExtraLine {
  description: string;
  quantity: number;
  unitPriceEur: number | null;
}

/** A free line as priced by the server. */
export interface PricedExtraLine {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

/**
 * Where a line's unit price comes from (round 3b): CUSTOMER is the
 * customer's own price, pinned when the line was added; STANDARD follows the
 * catalogue and is never pinned again; MANUAL was typed. null: an older line.
 */
export type SalesLinePriceSource = 'CUSTOMER' | 'STANDARD' | 'MANUAL';

export interface SalesOrderLine {
  id: number | null;
  productId: number;
  quantity: number;
  unavailable?: boolean | null;
  requestedQuantity?: number | null;
  unitPriceEur: number | null;
  /** Absent from older servers; set with the price ("Standaardprijs gebruiken" sends null and STANDARD). */
  priceSource?: SalesLinePriceSource | null;
  manualDiscountPct: number | null;
  /** Zelf ingevulde leverweek, bv. "2026-W34". Optioneel. */
  deliveryWeek: string | null;
  /** What one piece cost us when the line was written; fixed, so an old document's margin never drifts. */
  unitCostEur?: number | null;
  /**
   * Server stamp: the order step this line was last rounded to. Read only -
   * the API strips it from every write, the server alone decides it.
   */
  readonly unitsPerOrderStep?: number | null;
  /** Server stamp: what the pieces cost that left stock at shipment, by batch. Absent before shipment and on older servers. */
  readonly stockCostEur?: number | null;
  /**
   * This line counts per piece: its quantity is never rounded up to the product's order step. Absent = not chosen.
   * In a write an absent or null value keeps what is stored on the line, true or false sets it.
   */
  perPiece?: boolean | null;
}

/** A hand-built pallet: label plus product/carton assignments. */
export interface OrderPallet {
  id: number | null;
  label: string;
  /** Pallet type; "Europallet" unless another was picked. Informational. */
  type: string;
  /** Stacked height in cm; the transporter asks for it on every booking. */
  heightCm: number | null;
  items: { productId: number; cartons: number }[];
  /**
   * What Zelf indelen copied this pallet from on a PACKED document (2026-11-25), e.g.
   * "PACKED|EURO_120X80|260|12:24,15:8|0|12:20,15:8": the rule, the pallet profile, the loaded height, the run's omdozen
   * per product in line order, the pallet's place in that run and its own omdozen (pallet-hand-load.ts copySources). The
   * planner and the 3D load that run again, so a pallet that holds no more than it did is judged as that part of it,
   * whatever edits follow. A run counted with a spill carries it as a seventh part ("…|2", cm per side, 2026-11-26);
   * six parts are a run without spill. Null or absent on a pallet built by hand, on other rules and on older servers;
   * edits keep it (a pallet that gains omdozen no longer matches it).
   */
  source?: string | null;
}

/**
 * One omdoos of a laadindeling as 3D placed it (pallet-builder-model's BuilderBox): key is the product id, x/y/z in cm
 * on the real floor, up the side it stands on, turned a quarter turn on the floor.
 */
export interface LoadBox { id: number; key: number; x: number; y: number; z: number; up: 'h' | 'w' | 'l'; turned: boolean }

/** One pallet (or kar) of a laadindeling: what was really loaded on it, and in 3D how (boxes; null when marked by list). */
export interface LoadUnit {
  label: string;
  type: string | null;
  heightCm: number | null;
  items: { productId: number; cartons: number }[];
  boxes: LoadBox[] | null;
}

/**
 * The laadindeling of a sales order (2026-12-10, GET/PUT/DELETE /api/sales-orders/{id}/load-record): a record of what
 * was loaded on which pallet, apart from the order. It never changes the price, the freight or the pallet count; the
 * pakbon follows it.
 */
export interface LoadRecordView {
  units: LoadUnit[];
  savedAt: string;
  savedBy: string | null;
}

/** One pallet of the server's automatic layout: bottom to top, each product in whole layers of its own. */
export interface AutoPallet {
  items: { productId: number; cartons: number; layers: number }[];
  /** Loaded height, the wood included. */
  heightCm: number;
  /** 0 when a weight is unknown. */
  weightKg: number;
}

export type SalesPurpose = 'STANDARD' | 'PARTNER_ADVANCE' | 'PARTNER_SETTLEMENT';
export type SalesPaymentPlan = 'FULL' | 'THIRD_TWO_THIRDS_PRODUCTION';
/** Why a credit note exists; printed under 'Reden' on the document. */
export type CreditReason = 'SHORT_DELIVERY' | 'DAMAGED' | 'RETURN' | 'PRICE_CORRECTION' | 'CANCELLATION' | 'PARTNER_SHORTFALL' | 'OTHER';

export interface SalesOrder {
  /** Issued by the server, independent of the invoice number and any actual bank statement text. */
  structuredReference?: string | null;
  purpose?: SalesPurpose | null;
  sourcePurchaseOrderId?: number | null;
  paymentPlan?: SalesPaymentPlan | null;
  id: number;
  number: string | null;
  customerId: number | null;
  countryCode: string | null;
  orderDate: string;
  validUntil: string;
  status: QuoteStatus;
  incoterm: string;
  /** Order-specific payment terms; null means the customer's default. */
  paymentTerms: string | null;
  notes: string;
  markupMode: MarkupMode;
  orderMarkupPct: number;
  /** Loose extra discount, e.g. a fair discount. Optional. */
  extraDiscountPct: number | null;
  extraDiscountLabel: string | null;
  portalToken: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  /** How many times the customer opened the quote. */
  viewCount: number;
  decidedAt: string | null;
  signedByName: string | null;
  customerMessage: string | null;
  /** Notes for ourselves; never on the customer document. */
  internalNotes: string | null;
  /** Delivery-terms state; drives what the customer reads atop their quote. */
  deliveryTerms?: 'VOLLEDIG' | 'TE_BEPALEN' | 'AANGEVULD';
  /** Freight state; TE_BEPALEN lets the amount leave as an open item. */
  freight?: 'BEREKEND' | 'TE_BEPALEN' | 'AANGEVULD';
  /** Own freight amount instead of the country rate; empty means: charge the rate. */
  manualFreightEur: number | null;
  /** Physical load calculation; absent on legacy orders means pallets. */
  loadMode?: LoadMode | null;
  /** Footprint used by the server's pallet fit calculation: a pallet type or the Deense kar. */
  palletProfile?: PalletProfile | null;
  /** Order override for total loaded height, including the pallet base. */
  maxPalletHeightCm?: number | null;
  /**
   * Spill (2026-11-26): how far an omdoos may stick out past an edge of the floor, whole cm per side, 0 to 5; on the
   * Deense kar across its width only. The stored value, the owner's pick: null on every document from before (null
   * counts as 0, never as the standard), 2 on a document made since. In a write an absent or null value keeps what is
   * stored, a number (0 included) sets it. Absent from older servers. What the figures were counted with is
   * totals.palletSpillCm, which can be 0 under a pick above 0; only this field is ever written back.
   */
  palletSpillCm?: number | null;
  /** Mutually exclusive source of the freight amount. */
  freightPricingStrategy?: FreightPricingStrategy | null;
  /** Used only with PER_CBM; the inactive strategy keeps no shadow value. */
  freightRatePerCbmEur?: number | null;
  /** The shipping organisation whose staffel prices the freight (CARRIER). */
  freightCarrierId?: number | null;
  /** Internal top-up on the staffel; the customer sees one freight total. */
  freightCarrierExtraEur?: number | null;
  /** Quote or invoice; older orders without the field are quotes. */
  docType?: DocumentType | null;
  /** Put away in the archive tab; null while on the working list. Server-owned. */
  archivedAt?: string | null;
  /** Free lines next to the products; own lines on the document, outside the tiers. */
  extraLines?: SalesExtraLine[];
  /** The container a partner sponsors at our landed cost, when this is that deal; null otherwise. */
  partnerPurchaseOrderId?: number | null;
  /** Our share of the partner's profit on that container, in percent. */
  partnerSharePct?: number | null;
  /** The auction settlement invoice of a partner deal: financed cost and profit share, per product. */
  partnerSettlement?: boolean;
  /** Where the sale comes from: DIRECT, WEBSITE, TICA, PARTNER, FAIR or an own code; null reads as direct. */
  salesChannel?: string | null;
  invoiceDueDate?: string | null;
  paidAt?: string | null;
  sourceQuoteId?: number | null;
  /** Invoices only: when the goods left and stock was written down. */
  goodsShippedAt?: string | null;
  /** Credit notes only: the issued invoice this credit note reduces. Never sourceQuoteId. */
  creditedInvoiceId?: number | null;
  /** Credit notes only: why it exists. */
  creditReason?: CreditReason | null;
  /** Credit notes only: when the credited pieces were booked back into stock. */
  goodsReturnedAt?: string | null;
  lines: SalesOrderLine[];
  /** Hand-built pallet layout; empty means the calculated stacking applies. */
  pallets: OrderPallet[];
}

export interface PricedLine {
  productId: number;
  sku: string;
  description: string;
  photoUrl: string | null;
  quantity: number;
  unavailable?: boolean | null;
  requestedQuantity?: number | null;
  cartons: number;
  cartonsPerPallet: number;
  /** Server-owned explanation of the pallet fit. Optional for older responses. */
  cartonsPerLayer?: number;
  palletLayers?: number;
  calculatedPalletHeightCm?: number;
  pallets: number;
  cbm: number;
  weightKg: number;
  unitPrice: number;
  gross: number;
  tierPercent: number;
  manualPercent: number;
  discountPct: number;
  discountAmount: number;
  net: number;
  netUnitPrice: number;
  landedUnitCost: number;
  costTotal: number;
  marginEur: number;
  marginPct: number;
  nextTierAtQuantity: number | null;
  nextTierPercent: number | null;
  stockQuantity: number | null;
  inventoryKnown: boolean;
  inStock: boolean;
  shortfall: number | null;
  deliveryDate: string | null;
  deliveryWeek: string | null;
  deliveryExplanation: string | null;
  /** The product's "Verkocht per", for wording only; absent from older servers. */
  orderStep?: OrderStep;
  /**
   * Sales units the server rounds this line to: 1 where it does not round
   * (partner deal, container-cost pricing, credit note, split allocation).
   * Absent from older servers, which round to full cartons.
   */
  unitsPerOrderStep?: number;
  /** The line's own cost before shipment: the quote snapshot. */
  expectedUnitCost?: number | null;
  /** What the pieces cost that left stock, by batch; margins use it after shipment. */
  stockUnitCost?: number | null;
  /*
   * Round 3b, staff only (never on a customer document); absent from older
   * servers. The figures are unit prices on the line's own basis, before
   * discounts, as of today.
   */
  /** The source the server priced this line with, a preview's pinning included. */
  priceSource?: SalesLinePriceSource | null;
  /** What the line would cost on the catalogue price. */
  standardUnitPriceEur?: number | null;
  /** The customer's active price for the product; null when there is none. */
  customerUnitPriceEur?: number | null;
  /** The line counts per piece (SalesOrderLine.perPiece); true or absent. */
  perPiece?: boolean | null;
  /**
   * True where the line may be switched between its product's order step and per piece: the document rounds and
   * the product's step is above 1. Absent elsewhere and from an older server, where nothing is offered.
   */
  perPieceChoice?: boolean | null;
}

export interface PricedOrder {
  lines: PricedLine[];
  /** The exact carrier breakdown of this staff detail, before a manual extra. */
  carrierQuote?: CarrierShipQuote | null;
  totals: {
    pieces: number; cartons: number; palletsStrict: number; palletsOptimised: number;
    /** Hand-built pallets (0 = calculated stacking) and cartons on no pallet. */
    palletsManual: number; unassignedCartons: number;
    /**
     * The automatic count and its pallets, what the freight, the PDF and the portal follow without a
     * hand layout: MIXED stacks products together (new and concept documents), STRICT keeps every
     * product on pallets of its own (documents past concept keep the count they were sent with).
     * Absent from older servers, which count palletsStrict. On an order on the Deense kar these count karren.
     */
    palletRule?: PalletRule; palletsAutomatic?: number; autoPallets?: AutoPallet[];
    /** Effective server settings used for this calculation (a kar: its 16,5 cm base and the document's height). */
    palletBaseHeightCm?: number; palletMaxHeightCm?: number;
    /**
     * The spill this calculation counted with, cm per side: 0 for a document that stores none, and 0 too for a document
     * the server priced WITHOUT its stored spill because with it the automatic count would need a carrier more (then
     * order.palletSpillCm still holds the pick). Everything the planner and the 3D work out stands on this value. Its
     * presence says the server knows spill (the planner then shows its Spill row); absent from older servers, which
     * count without one.
     */
    palletSpillCm?: number;
    cbm: number; weightKg: number;
    gross: number; lineDiscountTotal: number; subtotal: number;
    orderDiscountPercent: number; orderDiscountAmount: number;
    extraDiscountPercent: number; extraDiscountLabel: string | null; extraDiscountAmount: number;
    goodsTotal: number;
    freight: number; freightIsMinimum: boolean; handling: number; shippingTotal: number;
    total: number; vatRatePct: number; vatAmount: number; totalInclVat: number;
    vatTreatment: string; vatLegalMention: string | null; vatReason: string | null;
    costTotal: number; marginEur: number; marginPct: number; marginAfterFreightEur: number;
    /** The free lines added up; inside total, outside goodsTotal and the margin. */
    extraLinesTotal?: number;
  };
  /** Free lines as priced; optional while an older backend answers. */
  extraLines?: PricedExtraLine[];
  validation: {
    minOrderValue: number; meetsMinimum: boolean; shortfall: number;
    hasLines: boolean; countrySelected: boolean; productsWithoutCost: string[];
    productsWithoutCartonDimensions?: string[];
    productsWithoutPalletFit?: string[];
    freightPricingIssue?: string | null;
  };
}

export interface SalesAccounting {
  recognizedRevenueEur: number;
  recognizedCostEur: number;
  recognizedProfitEur: number;
  recognizedQuantity: number;
  /**
   * The Enrosed kost inside recognizedCostEur, signed like it: Enrosed pays it to nobody, so Resultaat counts it as
   * revenue (2026-11-06). Absent on an older backend answer.
   */
  recognizedEnrosedEur?: number;
}

export interface SalesPayment {
  bankAccount?: string | null;
  legacy?: boolean;
  id: number;
  salesOrderId: number;
  amountEur: number;
  receivedAt: string;
  timeZone: string;
  reference: string | null;
  recordedAt: string;
  actor: string | null;
  /** Both rows of a verrekening carry the other document and the mirrored row; never bank-linked. */
  offsetOrderId?: number | null;
  offsetPaymentId?: number | null;
}
export interface SalesPaymentRequest {
  direction?: 'RECEIPT' | 'REFUND';
  bankAccount?: string | null;
  amountEur: number;
  receivedAt: string;
  timeZone: string;
  reference: string | null;
}
export interface IncomingPaymentRow extends SalesPayment {
  orderNumber: string;
  customerId: number | null;
  purchaseOrderId: number | null;
  purpose: SalesPurpose;
  legacy: boolean;
  offsetOrderNumber?: string | null;
  docType?: DocumentType;
}
export interface SalesPaymentInstalment {
  key: 'PRODUCTION_START' | 'PRODUCTION_COMPLETE';
  label: string;
  expectedEur: number;
  paidEur: number;
  remainingEur: number;
}
export interface SalesPaymentSummary {
  grossReceivedEur?: number;
  refundedEur?: number;
  refundableEur?: number;
  invoiceTotalEur: number;
  receivedEur: number;
  remainingEur: number;
  overpaidEur: number;
  creditEur: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERPAID' | 'CREDIT';
  payments: SalesPayment[];
  instalments: SalesPaymentInstalment[];
  legacyPaidMarker: boolean;
}
export interface PartnerFinancingDocument {
  id: number;
  number: string | null;
  purpose: SalesPurpose;
  docType: DocumentType;
  status: QuoteStatus;
  invoiceTotalEur: number;
  receivedEur: number;
  remainingEur: number;
  creditEur: number;
  /** Credit notes: the invoice they reduce. */
  creditedInvoiceId?: number | null;
}
export interface PartnerAdvanceScheduleRow {
  id: number;
  label: string;
  percentage: number | null;
  amountEur: number;
  dueDate: string | null;
  invoiceId: number | null;
  invoiceNumber: string | null;
  invoiceStatus: QuoteStatus | null;
  /** True when the invoice is no longer a concept, has payment history or a live credit note: the term stays as it is. A concept is not fixed and follows a new split, also one that was issued and reopened. Absent on an older backend. */
  invoiceFixed?: boolean;
  /** The concept was issued or sent before and reopened: it keeps its number and cannot be deleted. Absent on an older backend. */
  invoiceReopened?: boolean;
  receivedEur: number;
  remainingEur: number;
}
export type PartnerFinancingBasis = 'EXTERNAL_FORECAST' | 'PURCHASE_TOTAL_WITH_SEPARATE_COSTS';
/** One server-calculated option. Only this term receives the difference. */
export interface PartnerCostTarget {
  rowId: number;
  invoiceId: number | null;
  invoiceNumber: string | null;
  label: string;
  previousAmountEur: number;
  amountEur: number;
}
export interface PartnerCostChange {
  basisEur: number;
  agreedAmountEur: number;
  differenceEur: number;
  targets: PartnerCostTarget[];
  blockedReason: string | null;
}
export interface PartnerCostConfirmation {
  partnerCustomerId: number;
  previousBasisEur: number;
  basisEur: number;
  previousAgreedAmountEur: number;
  agreedAmountEur: number;
  target: PartnerCostTarget;
}
export interface PartnerAdvanceSchedule {
  costChange?: PartnerCostChange | null;
  financingBasisEur?: number | null;
  financingBasis?: PartnerFinancingBasis | null;
  invoicingBlocked?: boolean;
  invoicingBlockedReason?: string | null;
  purchaseOrderId: number;
  partnerCustomerId: number | null;
  agreedAmountEur: number;
  financingPct: number;
  externalCostEur: number;
  allocatedEur: number;
  unallocatedEur: number;
  reservedOutsideScheduleEur: number;
  rows: PartnerAdvanceScheduleRow[];
}
export interface PartnerAdvanceScheduleRequest {
  recalculateAgreement?: boolean;
  rows: { id?: number; label: string; percentage?: number; amountEur?: number; dueDate?: string | null }[];
}
/** The payment terms captured when a container quotation was created. */
export interface AdvanceAgreement {
  purchaseOrderId: number;
  financingPct: number;
  agreedAmountEur: number;
  sharePct: number;
  rows: { scheduleRowId: number; label: string; percentage: number | null; amountEur: number; dueDate: string | null }[];
}
export interface PartnerSettlementAvailability {
  purchaseOrderId: number;
  partnerCustomerId: number | null;
  externalCostEur: number;
  issuedAdvanceEur: number;
  creditedAdvanceEur: number;
  remainingAdvanceEur: number;
  lines: {
    productId: number; productName: string; totalQuantity: number; settledQuantity: number;
    remainingQuantity: number; totalCostEur: number; settledCostEur: number; remainingCostEur: number;
    /**
     * Veilingverkopen: pieces of this line the partner reported (sale minus buyback) that are not invoiced yet, and
     * their net; a manual settlement can only take remainingQuantity minus these. Absent on an older backend (= 0).
     */
    openReportedQuantity?: number | null; openReportedNetEur?: number | null;
  }[];
  settlements: {
    invoiceId: number; number: string | null; status: QuoteStatus; finalSettlement: boolean;
    quantity: number; revenueEur: number; costEur: number; advanceEur: number; invoiceTotalEur: number;
  }[];
}
export interface PartnerFinancing {
  financingBasisEur?: number | null;
  financingBasis?: PartnerFinancingBasis | null;
  unbilledAdvanceEur?: number;
  unbilledAdvanceCount?: number;
  overdueUnbilledAdvanceEur?: number;
  nextAdvanceDueDate?: string | null;
  settlementComplete?: boolean;
  settledQuantity?: number;
  remainingQuantity?: number;
  purchaseOrderId: number;
  partnerCustomerId: number | null;
  partnerName: string | null;
  costPct: number;
  profitSharePct: number;
  paymentPlan: SalesPaymentPlan;
  plannedExternalEur: number;
  forecastExternalEur: number;
  costFinalized: boolean;
  committedAdvanceEur: number;
  invoicedAdvanceEur: number;
  receivedAdvanceEur: number;
  openAdvanceEur: number;
  settlementInvoiceId: number | null;
  settlementInvoiceNumber: string | null;
  settlementEur: number;
  receivedSettlementEur: number;
  openSettlementEur: number;
  creditEur: number;
  totalReceivedEur: number;
  totalOpenEur: number;
  ownExposureEur: number;
  recognizedRevenueEur: number;
  recognizedCostEur: number;
  recognizedProfitEur: number;
  documents: PartnerFinancingDocument[];
  payments: IncomingPaymentRow[];
  /** Σ issued live credit notes on this container's documents (positive); invoicedAdvanceEur and settlementEur are already net of them. */
  creditNotesEur?: number;
  /** Veilingverkopen: reported pieces of this container not invoiced yet (sale minus buyback); absent on an older backend. */
  openReportedQuantity?: number | null;
}

/** Frozen, price-free container contents on an advance invoice. Never participates in its monetary claim. */
export interface AdvanceContents {
  purchaseOrderId: number;
  purchaseOrderNumber: string;
  sourceQuoteId: number | null;
  lines: { productId: number; sku: string; productName: string; quantity: number;
    cartons: number | null; cbm: number | null; weightKg: number | null }[];
  totals: { pieces: number; cartons: number | null; cbm: number | null; weightKg: number | null; pallets: number | null };
  delivery: { destinationCountry: string | null; departurePort: string | null; destinationPort: string | null;
    loadMode: string | null; containerType: string | null; expectedArrival: string | null; shippedOn: string | null;
    receivedOn: string | null; deliveryWeek: string | null };
  capturedAt: string;
}

/** One product of a partner settlement's snapshot (PartnerSettlements.Line on the server). */
export interface SettlementSnapshotLine {
  productId: number;
  quantity: number;
  proceedsEur: number;
  costEur: number;
  revenueEur: number;
  advanceEur: number;
}

export interface SalesOrderView {
  fulfillment?: SalesFulfillment | null;
  customerRequestMessageReadonly?: boolean;
  customerRequestMessage?: string | null;
  /**
   * A website request or order: whether the website showed the customer prices when they sent it, stored at the
   * intake (a visitor without login only while the website price switch was on; a logged-in customer always).
   * Null or absent: not known (a request from before 5 October 2026, or an older backend).
   */
  customerSawPrices?: boolean | null;
  advanceContents?: AdvanceContents | null;
  advanceAgreement?: AdvanceAgreement | null;
  settlement?: { revenueEur: number; costEur: number; advanceEur: number; finalSettlement: boolean;
    /** Per product of a settlement: proceeds p, external cost c, our value v and the advance it nets; absent on an older backend. */
    lines?: readonly SettlementSnapshotLine[] | null } | null;
  paymentSummary?: SalesPaymentSummary | null;
  accounting?: SalesAccounting | null;
  order: SalesOrder;
  priced: PricedOrder;
  /** An adopted customer proposal that has not been resent: the customer waits. */
  awaitingResend: boolean;
  /** The invoice made from this quote, by number; absent while there is none. */
  invoicedAs?: string | null;
  /** That invoice's id, and its status: a draft is not yet an invoice sent. */
  invoicedAsId?: number | null;
  invoiceStatus?: QuoteStatus | null;
  /** For an invoice: the number of the quote it was made from. */
  sourceQuoteNumber?: string | null;
  /** Credit notes: the invoice they reduce. */
  creditedInvoiceId?: number | null;
  creditedInvoiceNumber?: string | null;
  creditedInvoiceStatus?: QuoteStatus | null;
  /** Invoices: their live credit notes, concepts included (told apart by status). */
  creditNotes?: CreditNoteLink[];
  /** Invoices: Σ totalInclVat of ISSUED live credit notes, positive. */
  creditedEur?: number;
  /** The linked container's live name (alias ('Herkenbare naam') trimmed, else its number, else 'Inkoop #id') and number; absent on an older backend. */
  partnerContainerName?: string | null;
  partnerContainerNumber?: string | null;
  /** Regular sales paid in advance: this invoice is an advance on a quote (ADVANCE) or its slotfactuur (FINAL); null otherwise. */
  advanceBilling?: SalesAdvanceBilling | null;
  /** On a regular quote: its advance invoices (concepts included, deleted ones never). */
  advanceInvoices?: SalesAdvanceInvoice[];
  /** On a slotfactuur: the advances it deducts, frozen at creation, with their payment dates. */
  advanceDeductions?: SalesAdvanceDeduction[];
  /** Only on the document that IS a website order of a logged-in customer; absent on an older backend. Beside `order`, never inside it: the editor PUTs and compares `order`. */
  webOrder?: SalesWebOrder | null;
  /** Delivery and contact the customer gave for this order; also on documents derived from it. Absent on an older backend. */
  delivery?: SalesOrderDelivery | null;
  /**
   * The customer record lacks address data an invoice needs. Only on a single
   * document that can still lead to an invoice; null when nothing is missing,
   * always null on the list, absent on an older backend.
   */
  invoiceCustomer?: SalesInvoiceCustomer | null;
  /**
   * Made from the partner's meldingen (Veilingverkopen › Factureren): its stock already left with the meldingen, so
   * it is never shipped again and its lines stay as invoiced. Absent on an older backend (= false).
   */
  reportBacked?: boolean;
  /** Per product id: the quantity the meldingen already booked out of stock; null when not report-backed. */
  reportBookedQuantities?: Readonly<Record<string, number>> | null;
}

export type SalesInvoiceCustomerField = 'ADDRESS' | 'POSTAL_CODE' | 'CITY';
export interface SalesInvoiceCustomer {
  customerId: number;
  company: string;
  /** The empty fields, always in the order street, postal code, city. */
  missing: SalesInvoiceCustomerField[];
  /**
   * The address the record will read after "Leveradres overnemen"; exactly
   * one of this and `takeoverBlockedBy` is set. A field listed in `missing`
   * carries the delivery's value and is what the takeover writes; a field the
   * record already has carries the record's own stored spelling and is left
   * alone. `countryCode` is the record's own country, null when it has none:
   * the takeover never writes a country.
   */
  takeover: { address: string; postalCode: string; city: string; countryCode: string | null } | null;
  /** Why the delivery address cannot be taken over: staff fill in the record themselves. */
  takeoverBlockedBy: 'PICKUP' | 'NO_DELIVERY' | 'OTHER_COUNTRY' | 'INCOMPLETE' | null;
}

/** How the document's price, quantity and freight relate to what the customer ordered or approved; the server guard uses the same state. */
export type SalesWebOrderTermsState =
  'ORDER_EQUAL' | 'ORDER_DIFFERENT' | 'ORDER_UNKNOWN' | 'AWAITING_APPROVAL' | 'RESEND_REQUIRED' | 'APPROVED';

/** How a customer agreed to a website order outside the approval link, as staff record it when the invoice leaves. */
export type WebOrderAgreement = 'TELEFOON' | 'EMAIL' | 'WHATSAPP' | 'TER_PLAATSE';

export interface SalesWebOrder {
  /** Moves only through customer actions; every staff mutation presents the one its screen shows. */
  revision: number;
  accountEmail: string;
  placedAt: string;
  /** The customer may still change or cancel: computed by the server, never derived here. */
  customerEditable: boolean;
  customerChangedAt: string | null;
  customerChangeSummary: string | null;
  customerCancelledAt: string | null;
  /** The processing marker; once set it is never cleared. */
  processingStartedAt: string | null;
  processingStartedBy: string | null;
  processingTrigger: 'KNOP' | 'AUTOMATISCH' | null;
  termsState: SalesWebOrderTermsState | null;
  /** Detail only (null on the list), and null when freight or a price was still open at ordering. */
  orderedTotalExclVat: number | null;
  orderedTotalInclVat: number | null;
  /** Detail only: Dutch sentences, empty unless termsState is ORDER_DIFFERENT. */
  differences: string[];
  receivedMailSentAt: string | null;
  processingMailSentAt: string | null;
  mailError: string | null;
  /** A customer mail is due and did not leave. */
  mailDue: boolean;
}

export interface SalesOrderDelivery {
  fulfillment: 'DELIVERY' | 'PICKUP';
  address: string | null;
  postalCode: string | null;
  city: string | null;
  countryCode: string | null;
  pickupLabel: string | null;
  pickupAddress: string | null;
  contactName: string | null;
  phone: string | null;
  /** Address, postal code or city differ from the customer record. */
  differsFromCustomerRecord: boolean;
}

export type SalesAdvanceStage = 'ADVANCE' | 'FINAL';
export interface SalesAdvanceBilling {
  stage: SalesAdvanceStage;
  quoteId: number;
  quoteNumber: string | null;
  /** The advance's share of the quote, when it was made as a percentage. */
  percentage: number | null;
  /** The advance (or, on a slotfactuur, the deducted) amount excl. VAT. */
  amountExclEur: number;
}
/** One receipt on an advance: the Brussels date it was received and the amount. */
export interface SalesAdvanceReceipt { receivedOn: string; amountEur: number }
export interface SalesAdvanceInvoice {
  id: number;
  number: string | null;
  status: QuoteStatus;
  invoiceDate: string;
  percentage: number | null;
  amountExclEur: number;
  totalInclVatEur: number;
  paidAt: string | null;
  receivedEur: number;
  remainingEur: number;
  receipts: SalesAdvanceReceipt[];
  /**
   * Σ excl. VAT of the issued live credit notes on this advance: the
   * slotfactuur deducts amountExclEur minus this. Absent on an older backend
   * (then the slotfactuur preview reads 'vóór creditnota's').
   */
  creditedExclEur?: number | null;
}
export interface SalesAdvanceDeduction {
  advanceInvoiceId: number;
  number: string;
  invoiceDate: string;
  exclEur: number;
  vatEur: number;
  inclEur: number;
  /** The last receipt's date once the advance is fully paid, else null. */
  paidOn: string | null;
  receipts: SalesAdvanceReceipt[];
}
/** POST /api/sales-orders/{quoteId}/advance-invoice: a percentage of the quote total excl. VAT, or an amount. */
export interface SalesAdvanceInvoiceRequest {
  percentage?: number;
  amountEur?: number;
  dueDate?: string | null;
}

/** A live credit note of an invoice. */
export interface CreditNoteLink {
  id: number;
  number: string | null;
  status: QuoteStatus;
  totalInclVatEur: number;
  creditReason: CreditReason | null;
}

/** Delivery planning is separate from the document's issued/payment status. */
export interface SalesFulfillment {
  groupId: string;
  rootOrderId: number;
  part: 1 | 2;
  status: 'PLANNED' | 'WAITING_FOR_STOCK' | 'SHIPPED';
  siblingId: number | null;
  siblingNumber: string | null;
  financialsLocked: true;
}

export interface SalesSplitLine {
  lineId: number;
  productId: number;
  description: string;
  quantity: number;
  unavailable?: boolean | null;
  requestedQuantity?: number | null;
  piecesPerCarton: number | null;
  /** What both parts must be a multiple of; 1 when nothing is rounded. Absent from older servers (full cartons). */
  unitsPerOrderStep?: number | null;
  /** The product's "Verkocht per", for wording only. */
  orderStep?: OrderStep | null;
  stockQuantity: number | null;
  inventoryKnown: boolean;
}

export interface SalesSplitEligibility {
  allowed: boolean;
  reason: string | null;
  sourceId: number;
  sourceNumber: string;
  lines: SalesSplitLine[];
  existingGroupId: string | null;
}

export interface SalesSplitRequest {
  lines: { lineId: number; laterQuantity: number; unavailable?: boolean | null }[];
  deliveryWeek: string | null;
  currentFreightEur?: number | null;
  laterFreightEur?: number | null;
  currentExtraDiscountPct?: number | null;
  laterExtraDiscountPct?: number | null;
}

export interface SalesSplitPartPreview {
  quantity: number;
  unavailableQuantity?: number;
  totalExclVatEur: number;
  vatEur: number;
  totalInclVatEur: number;
  freightEur: number;
  handlingEur: number;
  extraLinesEur: number;
  goodsEur: number;
}

export interface SalesSplitPreview {
  previewToken: string;
  sourceId: number;
  excludedQuantity?: number;
  original: SalesSplitPartPreview;
  current: SalesSplitPartPreview;
  later: SalesSplitPartPreview;
  warnings: string[];
  deltaExclVatEur: number;
  deltaInclVatEur: number;
}

export interface SalesSplitCommitRequest extends SalesSplitRequest {
  previewToken: string;
  requestId: string;
}

export interface SalesSplitResult {
  groupId: string;
  current: SalesOrderView;
  later: SalesOrderView;
}

/**
 * Copy-safe customer portal capability returned by the server.
 *
 * The browser deliberately receives no raw token here and never constructs
 * the public URL itself. A reopened draft can therefore keep its historical
 * token without accidentally making that unsent version shareable.
 */
export interface CustomerPortalLink {
  available: boolean;
  status: 'BESCHIKBAAR' | 'NIET_VERSTUURD' | 'CONCEPT_IN_BEWERKING';
  url: string | null;
}

export interface QuoteRevisionLine {
  id: number | null;
  productId: number;
  quantity: number;
  note: string | null;
}

export interface QuoteRevision {
  id: number;
  salesOrderId: number;
  status: RevisionStatus;
  proposedAt: string;
  proposedBy: string | null;
  message: string | null;
  handledAt: string | null;
  handledBy: string | null;
  responseMessage: string | null;
  lines: QuoteRevisionLine[];
}

/* ---------------------------------------------------------------- portaal */

export interface PortalLine {
  productId: number;
  sku: string;
  description: string;
  photoUrl: string | null;
  quantity: number;
  salesUnit?: 'PIECE' | 'DISPLAY' | null;
  piecesPerDisplay?: number | null;
  /** The product's piece noun in the quote language; absent from older servers. */
  unit?: LocalizedUnit | null;
  unavailable?: boolean | null;
  requestedQuantity?: number | null;
  cartons: number;
  pallets: number;
  cbm?: number;
  /** Carton content: the rounding step of older servers, and the boxes shown per line. */
  piecesPerCarton: number;
  /** The product's "Verkocht per", for wording only; absent from older servers. */
  orderStep?: OrderStep | null;
  /** What the server rounds this line to on a proposal; 1 when it does not round. */
  unitsPerOrderStep?: number | null;
  /** Agreement quotations expose products and terms, without definitive product prices. */
  unitPrice: number | null;
  discountPct: number | null;
  net: number | null;
  inventoryKnown: boolean;
  inStock: boolean;
  deliveryDate: string | null;
  deliveryWeek: string | null;
}

/** Product the customer can add themselves. */
export interface PortalCatalogItem {
  productId: number;
  sku: string;
  description: string;
  photoUrl: string | null;
  piecesPerCarton: number;
  /** The product's "Verkocht per", for wording only; absent from older servers. */
  orderStep?: OrderStep | null;
  /** What the server rounds an addition to on this quotation; 1 when it does not round. */
  unitsPerOrderStep?: number | null;
  unitPrice: number;
  salesUnit?: 'PIECE' | 'DISPLAY' | null;
  piecesPerDisplay?: number | null;
  /** The product's piece noun in the portal language; absent from older servers. */
  unit?: LocalizedUnit | null;
  /** Available from stock, or do we have to order it first? */
  inventoryKnown: boolean;
  inStock: boolean;
}

/** Our own company details; appear on quotes, invoices and the catalogue. */
export interface CompanyProfile {
  name: string;
  legalName: string;
  vatNumber: string;
  registrationNumber: string;
  addressLine: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string;
  phone: string;
  website: string;
  iban: string;
  bic: string;
  documentFooter: string;
  /** English footer; non-Dutch documents use this one, falling back to Dutch. */
  documentFooterEn: string | null;
  /** General terms; editable here, publicly readable at /voorwaarden. */
  termsAndConditions: string | null;
  termsAndConditionsEn: string | null;
  privacyPolicy: string | null;
  privacyPolicyEn: string | null;
  /** Our limited fiscal representative in the Netherlands, named on documents for customers cleared through it. */
  fiscalRepresentativeName?: string | null;
  fiscalRepresentativeVat?: string | null;
  /** The letters in front of document numbers: ENR-2026-0001, F-2026-0001. */
  quoteNumberPrefix?: string | null;
  invoiceNumberPrefix?: string | null;
  /** Partner documents number their own series from a pattern: partner/{jaar}/{nr:3}. */
  partnerQuoteNumberPattern?: string | null;
  partnerInvoiceNumberPattern?: string | null;
  /** Where those series carry on from when the books already count further. */
  partnerQuoteNextNumber?: number | null;
  partnerInvoiceNextNumber?: number | null;
  /** CN gives CN-2026-0001; one series for standard and partner credit notes. */
  creditNoteNumberPrefix?: string | null;
  /** ET 14000 licence: import VAT of containers cleared in Belgium is self-assessed (87/57/59) instead of paid at customs. */
  importVatDeferred?: boolean | null;
}

/** One step in the life of a quote. */
export interface QuoteEvent {
  id: number;
  salesOrderId: number;
  type: string;
  at: string;
  actor: string | null;
  /** Did it come from the customer side? Drives the colour on screen. */
  byCustomer: boolean;
  summary: string;
  detail: string | null;
}

/** What the catalogue Excel import did, problem by problem. */
export interface CatalogImportResult {
  updatedProducts: number;
  updatedRows: number;
  problems: string[];
}

/**
 * Which products go into the photo ZIP. ACTIVE = active, non-demo products;
 * WEBSITE = active products whose series is published on the website;
 * ALL includes inactive products; SELECTED includes only the supplied IDs. Demo pieces never go in the ZIP.
 */
export type ProductPhotoExportScope = 'ACTIVE' | 'WEBSITE' | 'ALL' | 'SELECTED';

/** ALL = ERP carousel, WEBSITE = public gallery, CATALOGUE = print catalogue photos. */
export type ProductPhotoExportPhotos = 'ALL' | 'WEBSITE' | 'CATALOGUE';

/** POST /api/products/photo-export */
export interface ProductPhotoExportRequest {
  scope: ProductPhotoExportScope;
  photos: ProductPhotoExportPhotos;
  /** Included only for SELECTED scope. */
  productIds?: number[];
  /** Language of the LEESMIJ/README file inside the ZIP. */
  language: LanguageCode;
}

/**
 * A prepared, not yet downloaded ZIP. `downloadUrl` is relative to the API
 * and carries a short-lived token as its only authorization, so the browser
 * can download it natively (no Authorization header, nothing held in memory).
 */
export interface ProductPhotoExportResult {
  downloadUrl: string;
  fileName: string;
  /** ISO-8601; the link may be used more than once until then. */
  expiresAt: string;
  productCount: number;
  photoCount: number;
  totalBytes: number;
}

/** Notification for the bell in the top right. */
export interface AppNotification {
  kind: 'WEBSITE_AANVRAAG' | 'LEVERTERMIJN' | 'VRACHT' | 'VOORSTEL' | 'OPNIEUW_VERSTUREN'
    | 'GETEKEND' | 'AFGEWEZEN' | 'BEKEKEN' | 'CONTAINER_AANKOMST' | 'PARTNER_VERKOOP' | 'PARTNER_KLANT';
  orderId: number | null;
  orderNumber: string;
  customer: string | null;
  title: string;
  detail: string;
  /** Do we need to act, or is this just news? */
  actionNeeded: boolean;
  at: string | null;
  /** Optional internal destination for native notification delivery. */
  url?: string | null;
  /** Stable identity distinguishes ten-day and three-day arrival reminders. */
  notificationId?: string | null;
  /** PARTNER_VERKOOP: the melding is not invoiced yet (it counts on the bell). */
  open?: boolean | null;
}

export interface NotificationFeed {
  items: AppNotification[];
  /** Only what we must act on; that is the number on the bell. */
  actionCount: number;
}

export interface PortalQuote {
  advanceAgreement?: AdvanceAgreement | null;
  /** True only for the authenticated, read-only staff preview. */
  preview?: boolean;
  number: string;
  status: QuoteStatus;
  orderDate: string;
  validUntil: string;
  incoterm: string;
  notes: string | null;
  companyName: string | null;
  contactName: string | null;
  countryCode: string | null;
  /** Optional while an older portal backend is still serving cached quotes. */
  loadMode?: LoadMode;
  freightPricingStrategy?: FreightPricingStrategy;
  /** The carrier: on DEENSE_KAR the counts read karren (portalKarrenShort); optional while an older backend answers. */
  palletProfile?: PalletProfile | null;
  lines: PortalLine[];
  totals: {
    pieces: number; cartons: number; pallets: number; cbm?: number;
    subtotal: number | null; orderDiscountPercent: number | null; orderDiscountAmount: number | null;
    extraDiscountPercent: number | null; extraDiscountLabel: string | null; extraDiscountAmount: number | null;
    goodsTotal: number | null; freight: number | null; handling: number | null;
    total: number | null; vatRatePct: number | null; vatAmount: number | null; totalInclVat: number | null;
    vatTreatment: string | null; vatLegalMention: string | null;
    extraLinesTotal?: number | null;
  };
  /** Free lines next to the products; optional while an older backend answers. */
  extraLines?: { description: string; quantity: number; unitPrice: number; total: number }[];
  canRespond: boolean;
  signedByName: string | null;
  proposals: { status: string; proposedAt: string; message: string | null;
               responseMessage: string | null }[];
  /**
   * Delivery-terms state. AANGEVULD means we filled in the term the
   * customer was missing and sent the quote again.
   */
  deliveryTerms: 'VOLLEDIG' | 'TE_BEPALEN' | 'AANGEVULD';
  /** Freight state; TE_BEPALEN means the amount is still to come. */
  freight: 'BEREKEND' | 'TE_BEPALEN' | 'AANGEVULD';
  /** The customer's language, so the portal opens in it. */
  language: LanguageCode;
  /** The translated texts for this portal, from the server. */
  text: Record<string, string>;
  /** What we told the customer when we cancelled; null otherwise. */
  cancellationMessage?: string | null;
}

/* ------------------------------------------------------------------ */
/* Verzendorganisaties: staffels per land, zones per postcode.        */

export interface CarrierZone {
  id?: number | null;
  name: string;
  /** Comma-separated prefixes/ranges: "10-15,18-44" or "AB,SW". */
  postcodes: string;
}

export interface CarrierTier {
  id?: number | null;
  epMax: number | null;
  bpMax: number | null;
  ldmMax: number | null;
  kgMax: number | null;
  /** Aligned with the lane's zones. */
  prices: (number | null)[];
}

export interface CarrierLane {
  id?: number | null;
  countryCode: string;
  surchargePct: number | null;
  surchargeFixedEur: number | null;
  surchargeNote: string | null;
  zones: CarrierZone[];
  tiers: CarrierTier[];
}

export interface CarrierMarkup {
  enabled: boolean;
  bands: { upToEur: number | null; percent: number }[];
}

export interface Carrier {
  id: number | null;
  name: string;
  fullName: string | null;
  active: boolean;
  dieselSurchargePct: number | null;
  validUntil: string | null;
  notes: string | null;
  lanes: CarrierLane[];
  markup?: CarrierMarkup;
}

export interface CarrierCell {
  carrierCostEur: number;
  markupEur: number;
  totalEur: number;
}

/** One shipment priced against a carrier's staffel. */
export interface CarrierShipQuote extends CarrierCell {
  baseEur: number;
  dieselPct: number;
  dieselEur: number;
  surchargePct: number;
  surchargePctEur: number;
  surchargeFixedEur: number;
  zoneName: string;
  tierLabel: string;
  postcodeMatched: boolean;
  surchargeNote: string | null;
}

/** One product on the partner's auction statement. */
export interface AuctionLine {
  productId: number;
  quantity: number;
  /** What the product fetched at auction in total, excluding VAT. */
  proceedsEur: number;
  /** What one piece cost us landed. */
  landedUnitCostEur: number;
}

/** The auction settlement: who, which container, what we recover and share, and the statement lines. */
export interface AuctionSettlementRequest {
  finalSettlement?: boolean;
  customerId: number | null;
  purchaseOrderId: number | null;
  reference: string | null;
  sourceId: number | null;
  /** The part of the landed cost we financed and now recover, in percent. */
  costSharePct: number;
  /** Our share of the profit above the landed cost, in percent. */
  profitSharePct: number;
  lines: AuctionLine[];
  note: string | null;
}

/** How the VAT on a cost is treated in the Belgian return; null on backfilled 0 % rows means 'Nog te bepalen'. */
export type VatRegime = 'BE' | 'EU_GOODS' | 'EU_SERVICES' | 'NON_EU_SERVICES' | 'FOREIGN_VAT' | 'EXEMPT' | 'OUT_OF_SCOPE' | 'NO_INVOICE' | 'IMPORT_VAT_PAID';
/** Which base grid a cost feeds: 81 goods, 82 services, 83 investments (depreciated). */
export type CostKind = 'GOODS' | 'SERVICES' | 'INVESTMENT';
/** A deductibility preset: the VAT and tax percentages it stands for live in finance-metrics EXPENSE_PRESETS. */
export type ExpenseType = 'STANDARD' | 'RESTAURANT' | 'RECEPTION' | 'GIFT' | 'CAR' | 'MIXED' | 'CUSTOM';
/** Where a container is cleared, which decides how its import VAT enters the return. */
export type Clearance = 'BE_CUSTOMS' | 'NL_FISCAL_REP_TO_BE' | 'NL_FISCAL_REP_SOLD_IN_NL';

/** One payment on a cost; a cost is paid once its payments reach the cash total. */
export interface CostPayment {
  /** Paid by deduction from a settlement; no money leaves a bank account. */
  settlementOffset?: boolean;
  id: number | null;
  companyCostId?: number;
  paidOn: string;
  amountEur: number;
  account: string | null;
  /** The bank line this payment was noted on, once linked. */
  bankStatementLineId: number | null;
  note: string | null;
  recordedAt?: string;
  actor?: string | null;
}

/** A cost the company made outside purchasing, booked by date and category, excluding VAT. */
export interface CompanyCost {
  /** Source-owned commission, managed from its TICA settlement. */
  ticaSettlementId?: number | null;
  id: number | null;
  date: string;
  category: string;
  description: string;
  party: string | null;
  amountExclEur: number;
  vatPct: number | null;
  reference: string | null;
  paidOn: string | null;
  salesChannel: string | null;
  notes: string | null;
  createdAt?: string | null;
  /** The inclusive total as it was entered; null when the cost was entered excl. btw (the total is then excl + btw). */
  amountInclEur: number | null;
  /** Server-computed: the VAT on top. */
  vatEur?: number;
  paid?: boolean;
  /** The recurring definition that booked this cost automatically; null for a hand-booked cost. */
  recurringCostId?: number | null;
  /** The bank line that paid this cost, once it was noted on the bank. */
  bankStatementLineId?: number | null;
  /** The VAT treatment; false while it was only derived from the rate (the backfill), null when unknown. */
  vatRegime: VatRegime | null;
  vatRegimeConfirmed: boolean;
  /** ISO 3166 code of the supplier's country. */
  supplierCountry: string | null;
  costKind: CostKind | null;
  expenseType: ExpenseType | null;
  /** 0–100; null reads 100. */
  vatDeductiblePct: number | null;
  taxDeductiblePct: number | null;
  /** Investments only: the useful life and the day depreciation starts (defaults to the cost date). */
  depreciationYears: number | null;
  depreciationStart: string | null;
  /** Server-computed; absent on older responses and blank drafts. */
  payments?: CostPayment[];
  paidEur?: number;
  openEur?: number;
  cashTotalEur?: number;
  /**
   * When the cost falls due (2026-10-16); missing or null = the cost date counts in the Kaslijn.
   * Sent on POST; on update only PUT /api/costs/{id}/due-date changes it (the cost PUT keeps the stored value).
   */
  dueDate?: string | null;
  /** The supplier of Leveranciers behind this cost (2026-12-17). Absent in a PUT keeps the stored one; 0 takes it off. */
  supplierId?: number | null;
  /** The reference to put on the transfer (+++…+++), as the invoice prints it. Absent in a PUT keeps it; '' takes it off. */
  paymentReference?: string | null;
  /**
   * A receipt in another currency (2027-01-01): its own total and the units of it for one euro. The euro amounts stay the
   * cost. Absent = euro; absent in a PUT keeps the stored one, currency 'EUR' takes it off.
   */
  foreign?: ForeignAmount | null;
}

/** What a receipt prints in its own currency; `rate` null lets the server work it out from the euro total. */
export interface ForeignAmount { currency: string; amount: number | null; rate: number | null }

/** A name in the "Aan wie" list: whom the company pays, with the defaults a new cost to that name takes. */
export interface CostParty {
  id: number | null;
  name: string;
  /** Preserved names merged into this party; used to avoid duplicate suggestions. */
  aliases?: string[];
  category: string | null;
  vatPct: number | null;
  /** A built-in channel or a fair code. */
  salesChannel: string | null;
  iban: string | null;
  /** ISO 3166 code, the VAT number as cleaned by the server, and the regime learned from the first confirmed cost. */
  country: string | null;
  vatNumber: string | null;
  vatRegime: VatRegime | null;
  createdAt?: string | null;
}

/** A fair (TICA, Ede, …): a sales channel code costs and sales carry. The code never changes. */
export interface Fair {
  id: number | null;
  code: string;
  label: string;
  active: boolean;
  createdAt?: string | null;
}

export type RecurringInterval = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY';

/** A cost that returns on a fixed rhythm; the server books every occurrence as a CompanyCost. */
export interface RecurringCost {
  id: number | null;
  name: string;
  category: string;
  party: string | null;
  amountExclEur: number;
  vatPct: number | null;
  salesChannel: string | null;
  interval: RecurringInterval;
  /** The first occurrence; every later one is counted from here. */
  startDate: string;
  /** The last occurrence, inclusive; null runs until stopped. */
  endDate: string | null;
  /** Server-kept: the next occurrence still to book; null once the schedule has ended. */
  nextDate?: string | null;
  active: boolean;
  /** A direct debit or standing order: the booked cost is marked paid on its date. */
  autoPaid: boolean;
  reference: string | null;
  notes: string | null;
  lastBookedOn?: string | null;
  createdAt?: string | null;
  /** The regime and deductibility every booked cost inherits (confirmed); no depreciation on a recurring cost. */
  vatRegime: VatRegime | null;
  vatRegimeConfirmed: boolean;
  supplierCountry: string | null;
  costKind: CostKind | null;
  expenseType: ExpenseType | null;
  vatDeductiblePct: number | null;
  taxDeductiblePct: number | null;
}

/* ------------------------------------------------------------ cash forecast (2026-10-16) */

/** How the Kasprognose prices a container's sales: markup %, euros per unit, list price or the invoiced price of the last 12 months. */
export type PriceMode = 'MARKUP_PCT' | 'EUR_PER_UNIT' | 'LIST' | 'HISTORIC';
/** The cost the markup sits on: the external cost, or the pricing cost with the Enrosed share. */
export type CostBasis = 'EXTERNAL' | 'PRICING';

/** The stored Kasprognose choices of one purchase order; every null field follows the link default or the history. */
export interface PurchaseOrderForecast {
  orderId: number;
  priceMode: PriceMode | null;
  markupPct: number | null;
  markupEurPerUnit: number | null;
  costBasis: CostBasis | null;
  sellWeeks: number | null;
  paymentDays: number | null;
  seasonal: boolean | null;
  /** In the scenario ('Meetellen'); null = the status decides (Besteld/Onderweg yes, Concept no). */
  included: boolean | null;
  /** The departure the owner fixed for a Besteld order. */
  expectedShipOn: string | null;
  /** A Concept's planned order day. */
  orderDateOverride: string | null;
  updatedAt: string | null;
  actor: string | null;
}
/** PUT /api/purchase-order-forecasts/{orderId}: the whole set of choices; all null removes the row. */
export type PurchaseOrderForecastWrite = Omit<PurchaseOrderForecast, 'orderId' | 'updatedAt' | 'actor'>;
/** GET/PUT /api/cash-forecast/settings: the company's 'krap' buffer (stored false = the € 10.000 default). */
export interface CashForecastSettings { cashBufferEur: number; cashBufferStored: boolean; }

/** What an account held on a day, typed over from the bank. */
export interface BankBalance {
  asOfAt?: string | null;
  timeZone?: string | null;
  id: number | null;
  account: string;
  date: string;
  balanceEur: number;
  notes: string | null;
  createdAt?: string | null;
}

/** Creates a regular quote, or unsent partner invoices: one per advance term, returning the first invoice. */
export interface FromPurchaseOrderRequest {
  advanceSchedule?: PartnerAdvanceScheduleRequest | null;
  purpose?: SalesPurpose | null;
  paymentPlan?: SalesPaymentPlan | null;
  purchaseOrderId: number;
  customerId: number;
  pricing: 'CUSTOMER' | 'COST';
  markupPct: number;
  /** Fixed markup per product unit, used instead of markupPct when present. */
  markupEurPerUnit?: number | null;
  partner: boolean;
  sharePct: number | null;
  costPct: number | null;
  includeInspection: boolean;
  otherCostIndexes: number[];
  salesChannel: string | null;
  /** The week every line promises ("2026-W36"); empty takes the container's expected arrival. */
  deliveryWeek?: string | null;
}

/** One landed cost a product carried, from which container and since when. */
export interface ProductCostHistoryEntry {
  id: number;
  appliedAt: string;
  landedUnitEur: number;
  previousLandedUnitEur: number | null;
  deltaEur: number | null;
  deltaPct: number | null;
  source: string | null;
  purchaseOrderId: number | null;
  quantity: number | null;
  exwPrice: number | null;
  exwCurrency: string | null;
  appliedBy: string | null;
  /*
   * Since the cost-history round (2026-10-16); absent on an older server and
   * null on rows written before it. The basis holds the effective values the
   * cost was applied on; a row without one reads on the product's basis.
   */
  /** APPLY, REAPPLY (same container, other cost), SEED (cost before the history began) or COPY (taken over by a copy). */
  kind?: 'APPLY' | 'REAPPLY' | 'SEED' | 'COPY' | null;
  /** DISPLAY only for a display sold per display. */
  salesUnit?: 'PIECE' | 'DISPLAY' | null;
  /** Pieces in one display; null unless the packaging is a display of more than one piece. */
  piecesPerUnit?: number | null;
  /** What one piece is called (a unit-names key). */
  unitKey?: string | null;
  /** The extra unit cost on top of the factory price, in the EXW currency. */
  extraUnitCost?: number | null;
  /** What one unit was made of, in euro, each part at 4 decimals; null when not kept. */
  goodsEur?: number | null;
  originEur?: number | null;
  freightEur?: number | null;
  dutyEur?: number | null;
  destinationEur?: number | null;
  /** The Enrosed kost (the container's extra revenue) for one unit. */
  enrosedEur?: number | null;
  /** Inspection and other named costs, when a key spread them into the piece price. */
  separateEur?: number | null;
  /** The container's name as it is today (Herkenbare naam, else its number). */
  containerName?: string | null;
  /** The container is in the trash or gone. */
  containerGone?: boolean | null;
}

/* ----------------------------------------------------------- creditnota's */

/** One invoice line as the server proposes it for a credit note. */
export interface CreditNoteProposalLine {
  productId: number;
  productName: string;
  sku: string | null;
  photoUrl: string | null;
  unitLabel: string;
  invoicedQuantity: number;
  /** Over the invoice's live credit notes, concepts included. */
  alreadyCreditedQuantity: number;
  /** min(remaining, missing + damaged of this product on the invoice's received container). */
  suggestedQuantity: number;
  netUnitPriceEur: number;
  unitCostEur: number | null;
}

/** Over-financing of a received partner container: the credit-note suggestion on its advance. */
export interface PartnerCreditProposal {
  purchaseOrderId: number;
  received: boolean;
  settlementExists: boolean;
  missingPieces: number;
  damagedPieces: number;
  /** Excl. VAT: issued live advances, their issued credit notes, the landed total on received pieces. */
  issuedAdvanceEur: number;
  creditedAdvanceEur: number;
  actualBasisEur: number;
  forecastExternalEur: number;
  financingPct: number;
  agreedShareEur: number;
  /** max(0, issued − credited − pct × actual basis); 0 before receipt or once a settlement exists. */
  overFinancingEur: number;
  overFinancingInclVatEur: number;
  /** The target: the latest unpaid advance that can absorb the credit (older backend: the largest room). */
  suggestedAdvanceInvoiceId: number | null;
  advances: {
    invoiceId: number; number: string; totalInclVatEur: number; alreadyCreditedInclVatEur: number; maxCreditInclVatEur: number;
    /** Appended (absent on an older backend): the advance's VAT rate, its room excl. VAT (rounded down to cents), what is still to be paid on it, and min(wanted, room). */
    vatRatePct?: number; maxCreditEur?: number; openEur?: number; suggestedCreditEur?: number;
  }[];
  /** The container's display name (alias, else number); absent on an older backend. */
  containerName?: string | null;
  /** Appended (absent on an older backend). Σ excl. VAT of live CONCEPT advance credit notes of this container, and their numbers. */
  pendingCreditEur?: number;
  pendingCreditNumbers?: string[];
  /** On the target advance: max(0, overFinancing − pending) capped by its room, excl. and incl. VAT; the part that does not fit. */
  suggestedCreditEur?: number;
  suggestedCreditInclVatEur?: number;
  remainingCreditEur?: number;
  /** Value of the missing pieces at the ordered basis: informative only, never the proposal. */
  shortValueEur?: number;
}

/** GET /api/sales-orders/{invoiceId}/credit-note-proposal: caps, suggestions from the receipt, VAT. Read-only. */
export interface CreditNoteProposal {
  invoiceId: number;
  invoiceNumber: string;
  invoiceDate: string;
  customerId: number | null;
  purpose: SalesPurpose;
  invoiceTotalInclVatEur: number;
  alreadyCreditedInclVatEur: number;
  maxCreditInclVatEur: number;
  /** The invoice's own open amount. */
  remainingEur: number;
  vatRatePct: number;
  vatExempt: boolean;
  suggestedReason: CreditReason;
  lines: CreditNoteProposalLine[];
  /** Freight and handling on the invoice, excl. VAT. */
  freightEur: number;
  /** Nothing of it is left to credit. */
  freightAlreadyCredited: boolean;
  /** What the live credit notes, concepts included, already give back of it; absent on an older backend. */
  freightCreditedEur?: number;
  extraLines: { description: string; quantity: number; unitPriceEur: number; totalEur: number }[];
  /** containerName: the display name (alias, else number); absent on an older backend. */
  container: { purchaseOrderId: number; number: string; containerName?: string | null; received: boolean; missingPieces: number; damagedPieces: number } | null;
  /** Only for PARTNER_ADVANCE originals. */
  partnerShortfall: PartnerCreditProposal | null;
}

/** POST /api/sales-orders/{invoiceId}/credit-note. Lines and amounts are positive; the server prices at CONTAINER_COST. */
export interface CreditNoteRequest {
  reason: CreditReason;
  /** unitPriceEur null = the invoiced net unit price; never above it. */
  lines: { productId: number; quantity: number; unitPriceEur?: number | null }[];
  amounts: { description: string; amountEur: number }[];
  creditFreight: boolean;
  /** The part of freight and handling to give back, excl. VAT; null = everything not yet credited. */
  freightEur?: number | null;
  note?: string | null;
}
