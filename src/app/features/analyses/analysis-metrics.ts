import type {
  Customer,
  ExpectedStock,
  Product,
  SalesOrderView,
  PurchaseOrderView,
  CompanyCost,
  PartnerFinancing,
  SalesAccounting,
} from '../../core/api/models';
import { salesNumber } from '../../shared/sales-number';
import { lineAwaitsTerm } from '../sales/quote-status';

export interface AnalysisOptions {
  /** Inclusive order-date cohort. Empty bounds mean all available orders. */
  from?: string | null;
  to?: string | null;
  /** ISO day used only to decide whether an unpaid invoice is overdue. */
  today?: string;
  topLimit?: number;
}

export interface CommercialBucket {
  count: number;
  pieces: number;
  /** Recalculated by the current pricing engine; this is not a historical snapshot. */
  calculatedValueEur: number;
  missingCostLines: number;
}

export interface SalesFunnel {
  created: number;
  sent: number;
  viewed: number;
  accepted: number;
  rejected: number;
  expired: number;
  closed: number;
  /** Quotes still in an open status (CONCEPT … WIJZIGING_GEVRAAGD): the same set as the pipeline. */
  open: number;
  /** Quotes cancelled (GEANNULEERD); created − open − closed − cancelled is what is left over. */
  cancelled: number;
  sendRatePct: number | null;
  viewRatePct: number | null;
  conversionRatePct: number | null;
}

export interface InvoiceAnalysis {
  created: number;
  draft: number;
  issued: number;
  paid: number;
  outstanding: number;
  overdue: number;
  /** Invoice claims include VAT, matching what the customer owes. */
  issuedValueEur: number;
  paidValueEur: number;
  outstandingValueEur: number;
  overdueValueEur: number;
  /** The average claim of the regular invoices (voorschotten left out); null without one. */
  averageClaimEur: number | null;
  /** Issued invoices that carry revenue (Omzet's "n facturen"): a voorschot is financing and counts apart. */
  revenueInvoiceCount: number;
  /** Days from invoice date to payment, over paid invoices that carry both dates. */
  avgDaysToPaid: number | null;
  marginEur: number;
  marginPct: number | null;
  missingCostLines: number;
  /** Issued live credit notes in the period, incl. btw, positive; already taken off issuedValueEur. */
  creditedEur: number;
  creditNoteCount: number;
  /** Recognised revenue of the issued invoices and credit notes, excl. btw: the Omzet that Resultaat shows. */
  revenueExclEur: number;
  /** The claims of the issued advance invoices (partner voorschotten and regular voorschotfacturen), incl. btw: part of issuedValueEur. */
  advanceClaimEur: number;
}

/** One calendar month of the period: what was invoiced, accepted and asked. */
export interface SalesMonthPoint {
  /** ISO month, "2026-03". */
  month: string;
  invoicedEur: number;
  /** Recognised revenue of the month's invoices and credit notes, excl. btw (Omzet per maand). */
  revenueExclEur: number;
  acceptedEur: number;
  quotesCreated: number;
  invoicesIssued: number;
}

export interface SalesChannelMetric {
  channel: string;
  /** Issued invoices with revenue on this channel (voorschotten are financing and stay out). */
  invoiceCount: number;
  /** Excluding VAT: the revenue as the result analysis counts it. */
  revenueExclEur: number;
  claimInclEur: number;
  goodsValueEur: number;
  marginEur: number;
  sharePct: number;
  /** Invoice lines without a product cost on this channel: its margin is incomplete (D-O4). */
  missingCostLines: number;
}

export interface SalesCountryMetric {
  countryCode: string | null;
  orderCount: number;
  /** Issued invoice claims, including VAT. */
  calculatedValueEur: number;
  /** Recognised revenue excl. btw: the order of the list (a voorschot is no sale, D-S5). */
  revenueExclEur: number;
}

export interface SalesCustomerMetric {
  customerId: number | null;
  name: string;
  orderCount: number;
  pieces: number;
  /** Issued invoice claims, including VAT, under the current order calculation. */
  calculatedValueEur: number;
  /** Recognised revenue excl. btw: the order of the list (a voorschot is no sale, D-S5). */
  revenueExclEur: number;
}

export interface SalesProductMetric {
  productId: number;
  sku: string | null;
  name: string;
  orderCount: number;
  pieces: number;
  /** Goods revenue excluding freight and VAT, after proportional order discounts. */
  calculatedGoodsValueEur: number;
}

export interface SalesAttentionOrder {
  orderId: number;
  number: string;
  docType: 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA';
  status: SalesOrderView['order']['status'];
  customerId: number | null;
  customerName: string;
  orderDate: string;
  dueDate: string | null;
  calculatedValueEur: number;
  reasons: string[];
  severity: 'danger' | 'warning' | 'info';
}

export interface SalesAnalysis {
  /** Makes the non-snapshot nature of all commercial amounts explicit to consumers. */
  valueBasis: 'CURRENT_ORDER_PRICING';
  period: { from: string | null; to: string | null };
  pipeline: CommercialBucket;
  funnel: SalesFunnel;
  accepted: CommercialBucket;
  invoices: InvoiceAnalysis;
  topCustomers: SalesCustomerMetric[];
  topProducts: SalesProductMetric[];
  topCountries: SalesCountryMetric[];
  /** Issued invoices per sales channel, biggest first: direct, website, TICA, partner, fair. */
  channels: SalesChannelMetric[];
  /** Oldest month first, one point per month of the period; empty without bounds and orders. */
  monthly: SalesMonthPoint[];
  attentionOrders: SalesAttentionOrder[];
}

export interface InventoryStockSummary {
  knownSkuCount: number;
  unknownSkuCount: number;
  knownPieces: number;
  positivePieces: number;
  valuedPieces: number;
  costValueEur: number;
  /** Pieces already invoiced to a partner but not yet shipped: their money sits on our shelves. */
  partnerPieces: number;
  partnerCostValueEur: number;
  /** The cost value that is really ours: everything valued minus the partner's pieces. */
  ownCostValueEur: number;
  saleablePieces: number;
  salesValueEur: number;
  /** Null means at least one saleable stock line has no landed cost. */
  potentialUpliftEur: number | null;
}

export interface InventoryDataGaps {
  unknownStockSkuCount: number;
  unvaluedStockSkuCount: number;
  unvaluedStockPieces: number;
  missingCartonSkuCount: number;
  negativeStockSkuCount: number;
}

export interface InventoryAttentionRow {
  productId: number;
  sku: string | null;
  name: string;
  colour: string | null;
  stockPieces: number;
  piecesPerCarton: number | null;
  missingPiecesToCarton: number | null;
  expectedPieces: number;
  nextArrival: string | null;
  orderIds: number[];
}

export interface InventoryAttentionGroup {
  count: number;
  rows: InventoryAttentionRow[];
}

export interface ZeroStockAnalysis extends InventoryAttentionGroup {
  withIncomingCount: number;
  withoutIncomingCount: number;
}

export interface IncomingInventoryRow {
  productId: number;
  sku: string | null;
  name: string;
  colour: string | null;
  pieces: number;
  expectedArrival: string | null;
  orderIds: number[];
  orderNumbers: string[];
}

export interface IncomingInventoryAnalysis {
  skuCount: number;
  pieces: number;
  nextArrival: string | null;
  rows: IncomingInventoryRow[];
}

export interface InventoryCapitalMetric {
  productId: number;
  sku: string | null;
  name: string;
  colour: string | null;
  stockPieces: number;
  landedUnitCostEur: number;
  costValueEur: number;
  sharePct: number;
  /** Stock × list price of an active, non-demo product (its part of Verkoopwaarde); null otherwise. */
  salesValueEur: number | null;
}

/** One product behind a Datakwaliteit count, or known stock without a cost (design/analyses2/design.md §B.5). */
export interface InventoryProductRow {
  productId: number | null;
  sku: string | null;
  name: string;
  colour: string | null;
  inventoryKnown: boolean;
  stockPieces: number;
  /** Stock × list price of an active, non-demo product with known positive stock (Verkoopwaarde); null otherwise. */
  salesValueEur: number | null;
}

/** The products behind each Datakwaliteit count, by name: the counts are their lengths. */
export interface InventoryGapRows {
  /** Active, non-demo products without a reliable stock figure. */
  unknown: InventoryProductRow[];
  /** Known positive stock without a valid cost: in Verkoopwaarde, not in Kostwaarde. */
  unvalued: InventoryProductRow[];
  /** Active, non-demo products without an omdoos size. */
  missingCarton: InventoryProductRow[];
  /** Known stock below zero. */
  negative: InventoryProductRow[];
}

/** How fast a product leaves, from issued invoices of the last weeks. */
export interface InventoryVelocity {
  days: number;
  piecesSold: number;
  skuCount: number;
  weeklyPieces: number;
}

export interface ReorderRow {
  productId: number;
  sku: string | null;
  name: string;
  colour: string | null;
  stockPieces: number;
  expectedPieces: number;
  /** The earliest ETA of what is on order (the Onderweg list's). */
  nextArrival: string | null;
  /** The product's supplier: its lead time sets "Bestel vóór". */
  supplierId: number | null;
  weeklyPieces: number;
  /** Weeks the shelf lasts at the current pace; null when nothing sells. */
  weeksLeft: number | null;
  /** The same with what is on the water counted in. */
  weeksLeftWithIncoming: number | null;
}

export interface SlowMoverRow {
  productId: number;
  sku: string | null;
  name: string;
  colour: string | null;
  stockPieces: number;
  costValueEur: number;
}

export interface InventoryAnalysis {
  snapshotBasis: 'CURRENT_PRODUCT_DATA';
  stock: InventoryStockSummary;
  /** Display counts only; stock values and sales pace retain their selling-unit basis. */
  physicalStock: { knownPieces: number; valuedPieces: number; saleablePieces: number; partnerPieces: number };
  dataGaps: InventoryDataGaps;
  zeroStock: ZeroStockAnalysis;
  belowCarton: InventoryAttentionGroup;
  incoming: IncomingInventoryAnalysis;
  /** Every valued product, most money first: Kostwaarde's drill-down; topCapital is its first `topLimit`. */
  capital: InventoryCapitalMetric[];
  topCapital: InventoryCapitalMetric[];
  /** The products behind the Datakwaliteit counts (dataGaps). */
  gapRows: InventoryGapRows;
  velocity: InventoryVelocity;
  /** Products that run out within the reorder horizon, soonest first; every row (D-V2). */
  reorder: { horizonWeeks: number; count: number; rows: ReorderRow[] };
  /** Valued stock that did not sell at all in the velocity window, most money first; every row (D-V2). */
  slowMovers: { count: number; valueEur: number; rows: SlowMoverRow[] };
}

/**
 * One melding x product of Veilingverkopen (GET /api/partner-sales/analytics products): the partner's sale and
 * buyback of a product on its sold day, in the product's sales unit. Structurally PartnerSalesAnalyticsProduct.
 */
export interface PartnerPaceRow {
  productId: number;
  soldOn: string;
  saleQuantity: number;
  buybackQuantity: number;
}

export interface InventoryOptions extends Pick<AnalysisOptions, 'topLimit' | 'today'> {
  /** Issued invoices feed the sales pace; without them the pace is simply unknown. */
  sales?: readonly SalesOrderView[];
  /**
   * The partner's meldingen (Veilingverkopen): with them the pace counts a reported sale on its sold day (sale minus
   * buyback) and no longer the invoice made from it (reportBookedQuantities); null/absent = invoices only, as before.
   */
  partnerSales?: readonly PartnerPaceRow[] | null;
  velocityDays?: number;
  reorderWeeks?: number;
  /** The last invoice day per product (lastSoldOn): Nulvoorraad lists the most recently sold first. */
  lastSold?: ReadonlyMap<number, string>;
}

const OPEN_QUOTE_STATUSES = new Set<SalesOrderView['order']['status']>([
  'CONCEPT', 'VERZONDEN', 'BEKEKEN', 'WIJZIGING_GEVRAAGD',
]);
const CLOSED_QUOTE_STATUSES = new Set<SalesOrderView['order']['status']>([
  'GEACCEPTEERD', 'AFGEWEZEN', 'VERLOPEN',
]);

/**
 * The pipeline: regular quotes still in an open status (partner funding is
 * container financing, not a sale). Overzicht counts every year (what is open
 * today); Verkoop the quotes created in its period.
 */
export function openPipelineQuotes(orders: readonly SalesOrderView[]): SalesOrderView[] {
  return orders.filter((row) => docType(row) === 'OFFERTE' && !isPartnerFundingDocument(row) && OPEN_QUOTE_STATUSES.has(row.order.status));
}

/**
 * A cohort analysis of sales documents created in the selected period.
 *
 * Values deliberately carry a `calculated` name: the current endpoint prices
 * old documents again with today's product data and does not expose a frozen
 * historical financial snapshot.
 */
export function salesAnalysis(
  orders: readonly SalesOrderView[],
  customers: readonly Customer[],
  options: AnalysisOptions = {},
): SalesAnalysis {
  const from = isoDayOrNull(options.from);
  const to = isoDayOrNull(options.to);
  const today = isoDayOrNull(options.today) ?? localIsoDay();
  const limit = positiveWhole(options.topLimit, 8);
  const selected = orders.filter((row) => inOrderDateRange(row.order.orderDate, from, to));
  const quotes = selected.filter((row) => docType(row) === 'OFFERTE' && !isPartnerFundingDocument(row));
  const invoices = selected.filter((row) => docType(row) === 'FACTUUR');
  /* Issued credit notes take their claim, revenue and pieces back off the invoices. */
  const creditNotes = selected.filter((row) => docType(row) === 'CREDITNOTA' && isIssuedClaim(row));

  const pipelineRows = openPipelineQuotes(quotes);
  const acceptedRows = quotes.filter((row) => row.order.status === 'GEACCEPTEERD');
  const sentCount = quotes.filter((row) => !!row.order.sentAt).length;
  const viewedCount = quotes.filter((row) => !!row.order.viewedAt || row.order.viewCount > 0).length;
  const acceptedCount = acceptedRows.length;
  const rejectedCount = quotes.filter((row) => row.order.status === 'AFGEWEZEN').length;
  const expiredCount = quotes.filter((row) => row.order.status === 'VERLOPEN').length;
  const closedCount = quotes.filter((row) => CLOSED_QUOTE_STATUSES.has(row.order.status)).length;
  const cancelledCount = quotes.filter((row) => row.order.status === 'GEANNULEERD').length;

  const issuedInvoices = invoices.filter(isIssuedInvoice);
  const issuedClaims = [...issuedInvoices, ...creditNotes];
  const paidInvoices = issuedInvoices.filter((row) => invoiceOutstanding(row) === 0 && invoiceClaim(row) > 0);
  /* Regular invoices: no voorschot (partner or regular advance billing), the basis of the average claim. */
  const regularInvoices = issuedInvoices.filter((row) => !isAdvanceInvoice(row));
  const outstandingInvoices = issuedInvoices.filter((row) => invoiceOutstanding(row) > 0);
  const overdueInvoices = overdueInvoiceRows(invoices, today);
  const invoiceGoods = issuedClaims.reduce(
    (sum, row) => sum + documentAccounting(row).recognizedRevenueEur, 0);
  const invoiceMargin = issuedClaims.reduce(
    (sum, row) => sum + documentAccounting(row).recognizedProfitEur, 0);
  const customerNames = new Map(customers.map((customer) => [customer.id, customer.company]));
  const creditedEur = round2(sumInvoiceClaims(creditNotes));
  const issuedValue = round2(sumInvoiceClaims(issuedInvoices) - creditedEur);
  const paymentDays = paidInvoices.flatMap((row) => {
    const paidDay = isoDayOrNull(row.order.paidAt?.slice(0, 10));
    const invoiceDay = isoDayOrNull(row.order.orderDate);
    if (!paidDay || !invoiceDay) return [];
    return [Math.max(0, daysBetween(invoiceDay, paidDay))];
  });

  return {
    valueBasis: 'CURRENT_ORDER_PRICING',
    period: { from, to },
    pipeline: commercialBucket(pipelineRows),
    funnel: {
      created: quotes.length,
      sent: sentCount,
      viewed: viewedCount,
      accepted: acceptedCount,
      rejected: rejectedCount,
      expired: expiredCount,
      closed: closedCount,
      open: pipelineRows.length,
      cancelled: cancelledCount,
      sendRatePct: percentage(sentCount, quotes.length),
      viewRatePct: percentage(viewedCount, sentCount),
      conversionRatePct: percentage(acceptedCount, closedCount),
    },
    accepted: commercialBucket(acceptedRows),
    invoices: {
      created: invoices.length,
      draft: invoices.filter((row) => row.order.status === 'CONCEPT').length,
      issued: issuedInvoices.length,
      paid: paidInvoices.length,
      outstanding: outstandingInvoices.length,
      overdue: overdueInvoices.length,
      issuedValueEur: issuedValue,
      paidValueEur: round2(issuedInvoices.reduce((sum, row) => sum + invoiceReceived(row), 0)),
      outstandingValueEur: round2(outstandingInvoices.reduce((sum, row) => sum + invoiceOutstanding(row), 0)),
      overdueValueEur: round2(overdueInvoices.reduce((sum, row) => sum + row.outstandingEur, 0)),
      averageClaimEur: regularInvoices.length ? regularInvoices.reduce((sum, row) => sum + grossClaim(row), 0) / regularInvoices.length : null,
      revenueInvoiceCount: issuedInvoices.filter(isRevenueDocument).length,
      avgDaysToPaid: paymentDays.length
        ? Math.round(paymentDays.reduce((sum, days) => sum + days, 0) / paymentDays.length) : null,
      marginEur: round2(invoiceMargin),
      marginPct: percentage(invoiceMargin, invoiceGoods),
      missingCostLines: missingCostLines(issuedInvoices.filter((row) => !isAdvanceDocument(row))),
      creditedEur,
      creditNoteCount: creditNotes.length,
      revenueExclEur: round2(invoiceGoods),
      advanceClaimEur: round2(sumInvoiceClaims(issuedInvoices.filter(isAdvanceInvoice))),
    },
    topCustomers: topCustomers(issuedClaims, customerNames, limit),
    topProducts: topProducts(issuedClaims, limit),
    topCountries: topCountries(issuedClaims, limit),
    channels: channelMetrics(issuedClaims),
    monthly: monthlyPoints(quotes, issuedClaims, acceptedRows, from, to),
    attentionOrders: attentionOrders(selected, customerNames, today),
  };
}

/** Where a document sold: the stored channel, direct when none was chosen. */
function channelOf(order: SalesOrderView['order']): string {
  return (order.salesChannel ?? '').trim().toUpperCase() || 'DIRECT';
}

function channelMetrics(rows: readonly SalesOrderView[]): SalesChannelMetric[] {
  const buckets = new Map<string, SalesChannelMetric>();
  for (const row of rows) {
    /* A partner voorschot is container financing: no revenue, no margin, no invoice of the channel. */
    if (isAdvanceDocument(row)) continue;
    const channel = channelOf(row.order);
    const bucket = buckets.get(channel) ?? { channel, invoiceCount: 0, revenueExclEur: 0, claimInclEur: 0, goodsValueEur: 0, marginEur: 0, sharePct: 0, missingCostLines: 0 };
    if (docType(row) === 'FACTUUR' && isRevenueDocument(row)) bucket.invoiceCount += 1;
    if (docType(row) === 'FACTUUR') bucket.missingCostLines += row.priced.validation.productsWithoutCost?.length ?? 0;
    bucket.revenueExclEur = round2(bucket.revenueExclEur + documentAccounting(row).recognizedRevenueEur);
    bucket.claimInclEur = round2(bucket.claimInclEur + claimSign(row) * finite(row.priced.totals.totalInclVat));
    bucket.goodsValueEur = round2(bucket.goodsValueEur + documentAccounting(row).recognizedRevenueEur);
    bucket.marginEur = round2(bucket.marginEur + documentAccounting(row).recognizedProfitEur);
    buckets.set(channel, bucket);
  }
  const total = [...buckets.values()].reduce((sum, bucket) => sum + bucket.revenueExclEur, 0);
  return [...buckets.values()]
    .map((bucket) => ({ ...bucket, sharePct: total > 0 ? round2(bucket.revenueExclEur / total * 100) : 0 }))
    .sort((left, right) => right.revenueExclEur - left.revenueExclEur || left.channel.localeCompare(right.channel));
}

function topCountries(rows: readonly SalesOrderView[], limit: number): SalesCountryMetric[] {
  const grouped = new Map<string | null, SalesCountryMetric>();
  for (const row of rows) {
    if (isAdvanceDocument(row)) continue;
    const code = countryOf(row);
    const current = grouped.get(code) ?? { countryCode: code, orderCount: 0, calculatedValueEur: 0, revenueExclEur: 0 };
    if (docType(row) !== 'CREDITNOTA') current.orderCount++;
    current.calculatedValueEur = round2(current.calculatedValueEur + claimSign(row) * invoiceClaim(row));
    current.revenueExclEur = round2(current.revenueExclEur + documentAccounting(row).recognizedRevenueEur);
    grouped.set(code, current);
  }
  return [...grouped.values()]
    .sort((left, right) => right.revenueExclEur - left.revenueExclEur || right.orderCount - left.orderCount)
    .slice(0, limit);
}

/**
 * One point per month between the bounds; without bounds the months run from
 * the oldest to the newest document. Empty when there is nothing at all.
 */
function monthlyPoints(
  quotes: readonly SalesOrderView[],
  issuedInvoices: readonly SalesOrderView[],
  accepted: readonly SalesOrderView[],
  from: string | null,
  to: string | null,
): SalesMonthPoint[] {
  const all = [...quotes, ...issuedInvoices];
  const dates = all.map((row) => row.order.orderDate).filter((day) => isoDayOrNull(day)).sort();
  const first = (from ?? dates[0] ?? null)?.slice(0, 7) ?? null;
  const last = (to ?? dates.at(-1) ?? null)?.slice(0, 7) ?? null;
  if (!first || !last || first > last) return [];
  const points = new Map<string, SalesMonthPoint>();
  let [year, month] = first.split('-').map(Number);
  for (let guard = 0; guard < 120; guard++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    points.set(key, { month: key, invoicedEur: 0, revenueExclEur: 0, acceptedEur: 0, quotesCreated: 0, invoicesIssued: 0 });
    if (key >= last) break;
    month++;
    if (month > 12) { month = 1; year++; }
  }
  for (const row of quotes) {
    const point = points.get(row.order.orderDate.slice(0, 7));
    if (point) point.quotesCreated++;
  }
  for (const row of accepted) {
    const point = points.get(row.order.orderDate.slice(0, 7));
    if (point) point.acceptedEur += finiteNonNegative(row.priced.totals.total);
  }
  for (const row of issuedInvoices) {
    const point = points.get(row.order.orderDate.slice(0, 7));
    if (!point) continue;
    point.invoicedEur = round2(point.invoicedEur + claimSign(row) * invoiceClaim(row));
    point.revenueExclEur = round2(point.revenueExclEur + documentAccounting(row).recognizedRevenueEur);
    if (docType(row) !== 'CREDITNOTA') point.invoicesIssued++;
  }
  return [...points.values()];
}

function daysBetween(fromDay: string, toDay: string): number {
  const from = Date.UTC(Number(fromDay.slice(0, 4)), Number(fromDay.slice(5, 7)) - 1, Number(fromDay.slice(8, 10)));
  const to = Date.UTC(Number(toDay.slice(0, 4)), Number(toDay.slice(5, 7)) - 1, Number(toDay.slice(8, 10)));
  return Math.round((to - from) / 86_400_000);
}

/** Convert an inventory equivalent to exact physical pieces for count labels only. */
export function physicalInventoryQuantity(product: Pick<Product, 'stockQuantity' | 'packaging'>,
                                           quantity = product.stockQuantity): number {
  if (!Number.isFinite(quantity)) return 0;
  const packaging = product.packaging;
  const factor = packaging?.kind === 'DISPLAY' && packaging.salesUnit === 'DISPLAY'
    && Number.isInteger(packaging.piecesPerUnit) && packaging.piecesPerUnit! > 0 ? packaging.piecesPerUnit! : 1;
  return Math.round(quantity * factor);
}

/** Current inventory snapshot. It intentionally makes no historical turnover claim. */
export function inventoryAnalysis(
  products: readonly Product[],
  expected: readonly ExpectedStock[],
  options: InventoryOptions = {},
): InventoryAnalysis {
  const limit = positiveWhole(options.topLimit, 8);
  const today = isoDayOrNull(options.today) ?? localIsoDay();
  const velocityDays = positiveWhole(options.velocityDays, 90);
  const reorderWeeks = positiveWhole(options.reorderWeeks, 8);
  const soldByProduct = piecesSoldByProduct(options.sales ?? [], today, velocityDays, options.partnerSales);
  const known = products.filter((product) => product.inventoryKnown === true);
  const positiveKnown = known.filter((product) => finite(product.stockQuantity) > 0);
  const valued = positiveKnown.filter((product) => validMoney(product.landedCostEur));
  const unvalued = positiveKnown.filter((product) => !validMoney(product.landedCostEur));
  const saleable = positiveKnown.filter((product) => product.active && !product.demo);
  const saleableCostComplete = saleable.every((product) => validMoney(product.landedCostEur));
  const expectedByProduct = aggregateExpected(expected);
  const byProductId = new Map(products.flatMap((product) =>
    product.id == null ? [] : [[product.id, product] as const]));

  const costValueEur = valued.reduce((sum, product) =>
    sum + finiteNonNegative(product.stockQuantity) * finiteNonNegative(product.landedCostEur), 0);
  const partnerQty = partnerPiecesAwaitingShipment(options.sales ?? []);
  const partnerPiecesOf = (product: Product): number =>
    product.id == null ? 0 : Math.min(finiteNonNegative(product.stockQuantity), partnerQty.get(product.id) ?? 0);
  const partnerPieces = positiveKnown.reduce((sum, product) => sum + partnerPiecesOf(product), 0);
  const partnerCostValueEur = valued.reduce((sum, product) =>
    sum + partnerPiecesOf(product) * finiteNonNegative(product.landedCostEur), 0);
  const salesValueEur = saleable.reduce((sum, product) =>
    sum + finiteNonNegative(product.stockQuantity) * finiteNonNegative(product.computedSalesPriceEur), 0);
  /* One product's part of Verkoopwaarde: the same set (saleable) and the same product, so the rows add up to it. */
  const saleableSet = new Set(saleable);
  const saleableValue = (product: Product): number | null => saleableSet.has(product)
    ? finiteNonNegative(product.stockQuantity) * finiteNonNegative(product.computedSalesPriceEur) : null;
  const saleableCostValueEur = saleable.reduce((sum, product) =>
    sum + finiteNonNegative(product.stockQuantity) * finiteNonNegative(product.landedCostEur), 0);

  const zeroRows = products
    .filter((product) => product.id != null && product.active && !product.demo
      && product.inventoryKnown === true && finite(product.stockQuantity) <= 0)
    .map((product) => inventoryAttentionRow(product, expectedByProduct.get(product.id!)))
    /* Nothing on order first; then the most recently sold (never sold last), so a seller that ran dry leads. */
    .sort((left, right) => Number(left.expectedPieces > 0) - Number(right.expectedPieces > 0)
      || (options.lastSold?.get(right.productId) ?? '').localeCompare(options.lastSold?.get(left.productId) ?? '')
      || compareName(left.name, right.name));
  /* Only a product sold per full carton is short of a sale below one carton;
     per display or per unit it still sells (absent or unknown reads as CARTON). */
  const belowCartonRows = products
    .filter((product) => {
      const stock = finite(product.stockQuantity);
      const per = cartonSize(product);
      const step = product.packaging?.orderStep;
      return product.id != null && product.active && !product.demo
        && step !== 'PACKAGE' && step !== 'UNIT'
        && product.inventoryKnown === true && stock > 0 && per !== null && per > 1 && stock < per;
    })
    .map((product) => inventoryAttentionRow(product, expectedByProduct.get(product.id!)))
    .sort((left, right) =>
      (left.stockPieces / (left.piecesPerCarton ?? 1))
        - (right.stockPieces / (right.piecesPerCarton ?? 1))
      || compareName(left.name, right.name));

  const incomingRows: IncomingInventoryRow[] = [...expectedByProduct.values()]
    .filter((row) => row.pieces > 0)
    .map((row) => {
      const product = byProductId.get(row.productId);
      return {
        productId: row.productId,
        sku: product?.sku ?? null,
        name: product?.name ?? `Product ${row.productId}`,
        colour: product?.colour ?? null,
        pieces: row.pieces,
        expectedArrival: row.nextArrival,
        orderIds: row.orderIds,
        orderNumbers: row.orderNumbers,
      };
    })
    .sort((left, right) => (left.expectedArrival ?? '9999-99-99')
      .localeCompare(right.expectedArrival ?? '9999-99-99')
      || right.pieces - left.pieces || compareName(left.name, right.name));

  const capitalRows = valued
    .filter((product): product is Product & { id: number } => product.id != null)
    .map((product) => {
      const stockPieces = finiteNonNegative(product.stockQuantity);
      const landedUnitCostEur = finiteNonNegative(product.landedCostEur);
      return {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        colour: product.colour,
        stockPieces,
        landedUnitCostEur,
        costValueEur: stockPieces * landedUnitCostEur,
        sharePct: 0,
        salesValueEur: saleableValue(product),
      };
    })
    .sort((left, right) => right.costValueEur - left.costValueEur
      || compareName(left.name, right.name));
  for (const row of capitalRows) {
    row.sharePct = percentage(row.costValueEur, costValueEur) ?? 0;
  }

  const weeks = velocityDays / 7;
  const piecesSold = [...soldByProduct.values()].reduce((sum, pieces) => sum + pieces, 0);
  const reorderRows: ReorderRow[] = products
    .filter((product): product is Product & { id: number } => product.id != null
      && product.active && !product.demo && product.inventoryKnown === true)
    .flatMap((product) => {
      const sold = soldByProduct.get(product.id) ?? 0;
      if (sold <= 0) return [];
      const weekly = sold / weeks;
      const stockPieces = finiteNonNegative(product.stockQuantity);
      const expectedPieces = expectedByProduct.get(product.id)?.pieces ?? 0;
      const weeksLeft = stockPieces / weekly;
      const weeksLeftWithIncoming = (stockPieces + expectedPieces) / weekly;
      if (weeksLeftWithIncoming >= reorderWeeks) return [];
      return [{
        productId: product.id,
        sku: product.sku,
        name: product.name,
        colour: product.colour,
        stockPieces,
        expectedPieces,
        nextArrival: expectedByProduct.get(product.id)?.nextArrival ?? null,
        supplierId: product.supplierId ?? null,
        weeklyPieces: Math.round(weekly * 10) / 10,
        weeksLeft: Math.round(weeksLeft * 10) / 10,
        weeksLeftWithIncoming: Math.round(weeksLeftWithIncoming * 10) / 10,
      }];
    })
    .sort((left, right) => (left.weeksLeftWithIncoming ?? 0) - (right.weeksLeftWithIncoming ?? 0)
      || compareName(left.name, right.name));
  const slowRows: SlowMoverRow[] = options.sales === undefined ? [] : valued
    .filter((product): product is Product & { id: number } => product.id != null
      && product.active && !product.demo && (soldByProduct.get(product.id) ?? 0) <= 0)
    .map((product) => ({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      colour: product.colour,
      stockPieces: finiteNonNegative(product.stockQuantity),
      costValueEur: finiteNonNegative(product.stockQuantity) * finiteNonNegative(product.landedCostEur),
    }))
    .sort((left, right) => right.costValueEur - left.costValueEur || compareName(left.name, right.name));
  /* Datakwaliteit: each count is the length of its list, so a click lists exactly what it counts. */
  const byName = (rows: readonly Product[]): InventoryProductRow[] => rows.map((product) => ({
    productId: product.id ?? null, sku: product.sku, name: product.name, colour: product.colour, inventoryKnown: product.inventoryKnown === true,
    stockPieces: finite(product.stockQuantity), salesValueEur: saleableValue(product),
  })).sort((left, right) => compareName(left.name, right.name));
  const gapRows: InventoryGapRows = {
    /* Only what can be sold needs a stock figure (D-V5): inactive and demo products stay out. */
    unknown: byName(products.filter((product) => product.active && !product.demo && product.inventoryKnown !== true)),
    unvalued: byName(unvalued),
    missingCarton: byName(products.filter((product) => product.active && !product.demo && cartonSize(product) === null)),
    negative: byName(known.filter((product) => finite(product.stockQuantity) < 0)),
  };

  return {
    snapshotBasis: 'CURRENT_PRODUCT_DATA',
    physicalStock: {
      knownPieces: known.reduce((sum, product) => sum + physicalInventoryQuantity(product), 0),
      valuedPieces: valued.reduce((sum, product) => sum + physicalInventoryQuantity(product), 0),
      saleablePieces: saleable.reduce((sum, product) => sum + physicalInventoryQuantity(product), 0),
      partnerPieces: positiveKnown.reduce((sum, product) => sum + physicalInventoryQuantity(product, partnerPiecesOf(product)), 0),
    },
    stock: {
      knownSkuCount: known.length,
      unknownSkuCount: products.length - known.length,
      knownPieces: known.reduce((sum, product) => sum + finite(product.stockQuantity), 0),
      positivePieces: positiveKnown.reduce(
        (sum, product) => sum + finiteNonNegative(product.stockQuantity), 0),
      valuedPieces: valued.reduce(
        (sum, product) => sum + finiteNonNegative(product.stockQuantity), 0),
      costValueEur,
      partnerPieces,
      partnerCostValueEur,
      ownCostValueEur: costValueEur - partnerCostValueEur,
      saleablePieces: saleable.reduce(
        (sum, product) => sum + finiteNonNegative(product.stockQuantity), 0),
      salesValueEur,
      potentialUpliftEur: saleableCostComplete ? salesValueEur - saleableCostValueEur : null,
    },
    dataGaps: {
      unknownStockSkuCount: gapRows.unknown.length,
      unvaluedStockSkuCount: gapRows.unvalued.length,
      unvaluedStockPieces: unvalued.reduce((sum, product) => sum + physicalInventoryQuantity(product), 0),
      missingCartonSkuCount: gapRows.missingCarton.length,
      negativeStockSkuCount: gapRows.negative.length,
    },
    zeroStock: {
      count: zeroRows.length,
      withIncomingCount: zeroRows.filter((row) => row.expectedPieces > 0).length,
      withoutIncomingCount: zeroRows.filter((row) => row.expectedPieces <= 0).length,
      rows: zeroRows,
    },
    belowCarton: { count: belowCartonRows.length, rows: belowCartonRows },
    incoming: {
      skuCount: incomingRows.length,
      pieces: incomingRows.reduce((sum, row) => sum + row.pieces, 0),
      nextArrival: incomingRows.find((row) => row.expectedArrival)?.expectedArrival ?? null,
      rows: incomingRows,
    },
    capital: capitalRows,
    topCapital: capitalRows.slice(0, limit),
    gapRows,
    velocity: {
      days: velocityDays,
      piecesSold,
      skuCount: [...soldByProduct.values()].filter((pieces) => pieces > 0).length,
      weeklyPieces: Math.round((piecesSold / weeks) * 10) / 10,
    },
    reorder: { horizonWeeks: reorderWeeks, count: reorderRows.length, rows: reorderRows },
    slowMovers: {
      count: slowRows.length,
      valueEur: slowRows.reduce((sum, row) => sum + row.costValueEur, 0),
      rows: slowRows,
    },
  };
}

/** Pieces per product on issued invoices dated within the last `days` days up to today. */
/**
 * Pieces on partner invoices that have not left the door yet, per product.
 * Those goods are on our shelves but already the partner's money: a
 * settlement invoice carries no goods and a shipped invoice no longer counts.
 */
function partnerPiecesAwaitingShipment(sales: readonly SalesOrderView[]): Map<number, number> {
  const pieces = new Map<number, number>();
  for (const view of sales) {
    const order = view.order;
    /* An invoice made from the partner's meldingen carries goods that already left stock with them. */
    if (!isIssuedInvoice(view) || !order.partnerPurchaseOrderId || order.goodsShippedAt || isAdvanceDocument(view) || view.reportBacked === true) continue;
    for (const line of view.priced.lines ?? []) {
      if (line.productId == null) continue;
      pieces.set(line.productId, (pieces.get(line.productId) ?? 0) + finiteNonNegative(line.quantity));
    }
  }
  return pieces;
}

/* ---------------------------------------------------------- partner money */

export interface PartnerFinancingRow {
  purchaseOrderId: number;
  number: string;
  alias: string | null;
  status: PurchaseOrderView['order']['status'];
  partnerName: string;
  sharePct: number | null;
  /** What the container cost us, landed. */
  landedEur: number;
  /** Issued advances, excluding VAT and the final settlement. */
  invoicedEur: number;
  /** Only a quote so far: the partner has not been invoiced yet. */
  quotedOnly: boolean;
  /** Whether every partner invoice for the goods is paid. */
  invoicesPaid: boolean;
  /** Net claim of issued final invoices, after advance deductions, excluding VAT. */
  settlementEur: number;
  /** Recognized profit from issued final invoices; advances and cash movements do not create profit. */
  resultEur: number;
  committedAdvanceEur: number;
  unbilledAdvanceEur: number;
  unbilledAdvanceCount: number;
  overdueUnbilledAdvanceEur: number;
  nextAdvanceDueDate: string | null;
  receivedEur: number;
  openEur: number;
  creditEur: number;
  ownExposureEur: number;
  settled: boolean;
  settledQuantity: number;
  remainingQuantity: number;
  /** Veilingverkopen: pieces the partner reported from this container that are not invoiced yet (0 on an older backend). */
  openReportedQuantity: number;
  costFinalized: boolean;
  /**
   * Received, but the auction has not been settled yet: the statement is still to come. Not when the partner already
   * reported every remaining piece: Veilingverkopen › Factureren closes it then (its own Te doen task).
   */
  awaitingSettlement: boolean;
  documents: { id: number; number: string; docType: 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA'; settlement: boolean; status: string }[];
  /** Issued credit notes on the container's documents, positive; the advance and settlement sums are already net of them. */
  creditedEur: number;
}

export interface PartnerFinancingAnalysis {
  own: { count: number; landedEur: number };
  partner: { count: number; landedEur: number };
  invoicedEur: number;
  settlementEur: number;
  resultEur: number;
  receivedEur: number;
  openEur: number;
  creditEur: number;
  ownExposureEur: number;
  committedAdvanceEur: number;
  unbilledAdvanceEur: number;
  unbilledAdvanceCount: number;
  overdueUnbilledAdvanceEur: number;
  /** Saved funding terms awaiting their own invoice, due terms first. */
  unbilledAdvances: PartnerFinancingRow[];
  /** Partner containers received without an auction settlement so far. */
  awaitingSettlement: number;
  rows: PartnerFinancingRow[];
}

const DEAD_SALES_STATUSES = new Set<SalesOrderView['order']['status']>(['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN']);

/**
 * Which containers run on our own money and which on a partner's, with
 * agreed funding, actual cash, remaining invoice claims and recognized profit.
 * Server summaries include partner containers even before their first document.
 */
export function partnerFinancingAnalysis(
  purchases: readonly PurchaseOrderView[],
  sales: readonly SalesOrderView[],
  customers: readonly Customer[] = [],
  summaries: readonly PartnerFinancing[] = [],
): PartnerFinancingAnalysis {
  const byContainer = new Map<number, SalesOrderView[]>();
  for (const view of sales) {
    const id = view.order.partnerPurchaseOrderId;
    if (id == null || !isPartnerFundingDocument(view) || DEAD_SALES_STATUSES.has(view.order.status)) continue;
    byContainer.set(id, [...(byContainer.get(id) ?? []), view]);
  }
  const customerName = (id: number | null | undefined): string =>
    customers.find((row) => row.id === id)?.company ?? 'Partner';
  const rows: PartnerFinancingRow[] = [];
  let ownCount = 0;
  let ownLanded = 0;
  for (const purchase of purchases) {
    const docs = byContainer.get(purchase.order.id) ?? [];
    /* The partner pays inspection and the other separate costs too: the landed figure includes them. */
    const summary = summaries.find((row) => row.purchaseOrderId === purchase.order.id);
    const landedEur = summary?.forecastExternalEur ?? finiteNonNegative(purchase.reconciliation?.totals.forecastExternalEur
      ?? purchase.costing?.totals?.totalWithSeparateCostsEur ?? purchase.costing?.totals?.totalEur);
    if (!summary && !purchase.order.partnerCustomerId && !docs.length) {
      ownCount += 1;
      ownLanded += landedEur;
      continue;
    }
    const settlement = (view: SalesOrderView): boolean => isSettlementDocument(view);
    const goodsInvoices = docs.filter((view) => isIssuedInvoice(view) && !settlement(view));
    const settlements = docs.filter((view) => isIssuedInvoice(view) && settlement(view));
    const invoicedEur = goodsInvoices.reduce((sum, view) => sum + finite(view.priced.totals.total), 0);
    const settlementEur = settlements.reduce((sum, view) => sum + finite(view.priced.totals.total), 0);
    const quotedOnly = goodsInvoices.length === 0;
    const first = docs.slice().sort((left, right) => left.order.id - right.order.id)[0];
    const receivedEur = summary?.totalReceivedEur ?? docs.filter(isIssuedInvoice).reduce((sum, row) => sum + invoiceReceived(row), 0);
    const settled = summary?.settlementComplete ?? (settlements.some((row) => row.settlement?.finalSettlement !== false)
      || !!summary?.documents.some((row) => row.purpose === 'PARTNER_SETTLEMENT' && row.docType === 'FACTUUR' && row.status !== 'CONCEPT' && !DEAD_SALES_STATUSES.has(row.status)));
    rows.push({
      purchaseOrderId: purchase.order.id,
      number: purchase.order.number,
      alias: purchase.order.alias ?? null,
      status: purchase.order.status,
      partnerName: summary?.partnerName ?? customerName(purchase.order.partnerCustomerId ?? first?.order.customerId),
      sharePct: summary?.profitSharePct ?? purchase.order.partnerSharePct ?? first?.order.partnerSharePct ?? null,
      landedEur,
      invoicedEur: summary?.invoicedAdvanceEur ?? invoicedEur,
      quotedOnly,
      invoicesPaid: goodsInvoices.length > 0 && goodsInvoices.every((view) => invoiceOutstanding(view) === 0),
      settlementEur: summary?.settlementEur ?? settlementEur,
      resultEur: summary?.recognizedProfitEur ?? round2(settlements.reduce((sum, view) => sum + documentAccounting(view).recognizedProfitEur, 0)),
      committedAdvanceEur: summary?.committedAdvanceEur ?? round2(landedEur * (purchase.order.partnerCostPct ?? 100) / 100),
      unbilledAdvanceEur: finiteNonNegative(summary?.unbilledAdvanceEur),
      unbilledAdvanceCount: finiteNonNegative(summary?.unbilledAdvanceCount),
      overdueUnbilledAdvanceEur: finiteNonNegative(summary?.overdueUnbilledAdvanceEur),
      nextAdvanceDueDate: summary?.nextAdvanceDueDate ?? null,
      receivedEur, openEur: summary?.totalOpenEur ?? round2(docs.filter(isIssuedInvoice).reduce((sum, row) => sum + invoiceOutstanding(row), 0)),
      creditEur: summary?.creditEur ?? 0,
      creditedEur: summary?.creditNotesEur ?? round2(docs.filter((view) => view.order.docType === 'CREDITNOTA' && isIssuedClaim(view)).reduce((sum, view) => sum + invoiceClaim(view), 0)),
      ownExposureEur: summary?.ownExposureEur ?? Math.max(0, finite(purchase.reconciliation?.totals.paidEur) - receivedEur),
      settled,
      settledQuantity: summary?.settledQuantity ?? settlements.reduce((total, row) => total + finite(row.priced.totals.pieces), 0),
      remainingQuantity: summary?.remainingQuantity ?? 0,
      openReportedQuantity: finiteNonNegative(summary?.openReportedQuantity),
      costFinalized: summary?.costFinalized ?? false,
      awaitingSettlement: purchase.order.status === 'ONTVANGEN' && !settled
        && !(finite(summary?.remainingQuantity) > 0 && finiteNonNegative(summary?.openReportedQuantity) >= finite(summary?.remainingQuantity)),
      documents: summary ? summary.documents.map((doc) => ({ id: doc.id, number: salesNumber(doc), docType: doc.docType === 'FACTUUR' ? 'FACTUUR' : doc.docType === 'CREDITNOTA' ? 'CREDITNOTA' : 'OFFERTE', settlement: doc.purpose === 'PARTNER_SETTLEMENT', status: doc.status })) : docs
        .slice()
        .sort((left, right) => left.order.id - right.order.id)
        .map((view) => ({ id: view.order.id, number: salesNumber(view.order), docType: view.order.docType === 'FACTUUR' ? 'FACTUUR' : view.order.docType === 'CREDITNOTA' ? 'CREDITNOTA' : 'OFFERTE', settlement: settlement(view), status: view.order.status })),
    });
  }
  rows.sort((left, right) => right.purchaseOrderId - left.purchaseOrderId);
  return {
    own: { count: ownCount, landedEur: round2(ownLanded) },
    partner: { count: rows.length, landedEur: round2(rows.reduce((sum, row) => sum + row.landedEur, 0)) },
    invoicedEur: round2(rows.reduce((sum, row) => sum + (row.quotedOnly ? 0 : row.invoicedEur), 0)),
    settlementEur: round2(rows.reduce((sum, row) => sum + row.settlementEur, 0)),
    resultEur: round2(rows.reduce((sum, row) => sum + row.resultEur, 0)),
    receivedEur: round2(rows.reduce((sum, row) => sum + row.receivedEur, 0)),
    openEur: round2(rows.reduce((sum, row) => sum + row.openEur, 0)),
    creditEur: round2(rows.reduce((sum, row) => sum + row.creditEur, 0)),
    ownExposureEur: round2(rows.reduce((sum, row) => sum + row.ownExposureEur, 0)),
    committedAdvanceEur: round2(rows.reduce((sum, row) => sum + row.committedAdvanceEur, 0)),
    unbilledAdvanceEur: round2(rows.reduce((sum, row) => sum + row.unbilledAdvanceEur, 0)),
    unbilledAdvanceCount: rows.reduce((sum, row) => sum + row.unbilledAdvanceCount, 0),
    overdueUnbilledAdvanceEur: round2(rows.reduce((sum, row) => sum + row.overdueUnbilledAdvanceEur, 0)),
    unbilledAdvances: rows.filter((row) => row.unbilledAdvanceCount > 0).sort((left, right) =>
      Number(right.overdueUnbilledAdvanceEur > 0) - Number(left.overdueUnbilledAdvanceEur > 0)
      || (left.nextAdvanceDueDate ?? '9999-12-31').localeCompare(right.nextAdvanceDueDate ?? '9999-12-31')
      || left.purchaseOrderId - right.purchaseOrderId),
    awaitingSettlement: rows.filter((row) => row.awaitingSettlement).length,
    rows,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The months of a period, oldest first; without bounds from the oldest to the newest day given, at most ten years. */
function monthsOf(from: string | null, to: string | null, days: readonly string[]): string[] {
  const sorted = days.filter((day) => isoDayOrNull(day)).sort();
  const first = (from ?? sorted[0] ?? null)?.slice(0, 7) ?? null;
  const last = (to ?? sorted.at(-1) ?? null)?.slice(0, 7) ?? null;
  if (!first || !last || first > last) return [];
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number);
  for (let guard = 0; guard < 120; guard++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    months.push(key);
    if (key >= last) break;
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return months;
}

/**
 * A partner-deal settlement: flagged by the server, or an older one-line
 * settlement that only carried a profit-share line. Kept local so this
 * module stays free of runtime imports and testable on its own.
 */
function isSettlementDocument(view: SalesOrderView): boolean {
  const order = view.order;
  if (order.docType !== 'FACTUUR' || !order.partnerPurchaseOrderId) return false;
  if (order.purpose === 'PARTNER_SETTLEMENT' || order.partnerSettlement) return true;
  if ((view.priced.lines ?? []).length > 0) return false;
  return (order.extraLines ?? []).some((line) => (line.description ?? '').startsWith('Winstdeling'));
}

/**
 * Pieces per product on issued regular invoices whose order date lies in the last `days` days up to today (advances
 * left out), less what the credit notes of those days took back. With the partner's meldingen (`partner`), a reported
 * sale counts on its sold day, sale minus buyback, and the quantities an invoice made from them carries
 * (reportBookedQuantities) are left out of that invoice and its credit notes, so a piece counts once, when it was
 * sold; a product never goes below 0.
 */
export function piecesSoldByProduct(
  sales: readonly SalesOrderView[],
  today: string,
  days: number,
  partner?: readonly PartnerPaceRow[] | null,
): Map<number, number> {
  const sold = new Map<number, number>();
  const start = shiftIsoDay(today, -(days - 1));
  for (const row of sales) {
    if (!isIssuedClaim(row) || isAdvanceDocument(row)) continue;
    if (!inOrderDateRange(row.order.orderDate, start, today)) continue;
    const credit = docType(row) === 'CREDITNOTA';
    /* A price correction gives money back, not pieces; the pieces of a settlement stay sold, as in the server's accounting. */
    if (credit && (row.order.creditReason === 'PRICE_CORRECTION' || row.order.purpose === 'PARTNER_SETTLEMENT')) continue;
    const invoice = credit ? sales.find((view) => view.order.id === row.order.creditedInvoiceId) ?? row : row;
    const booked = partner ? reportBooked(invoice) : null;
    for (const line of row.priced.lines) {
      if (!Number.isInteger(line.productId)) continue;
      const quantity = booked ? unbooked(booked, line.productId, finiteNonNegative(line.quantity)) : finiteNonNegative(line.quantity);
      sold.set(line.productId, (sold.get(line.productId) ?? 0) + claimSign(row) * quantity);
    }
  }
  for (const report of partner ?? []) {
    if (!Number.isInteger(report.productId) || !inOrderDateRange(report.soldOn, start, today)) continue;
    sold.set(report.productId, (sold.get(report.productId) ?? 0) + finite(report.saleQuantity) - finite(report.buybackQuantity));
  }
  for (const [productId, quantity] of sold) if (quantity < 0) sold.set(productId, 0);
  return sold;
}

/** What the meldingen booked of each product of a report-backed invoice (a fresh map per call: unbooked() spends it). */
function reportBooked(view: SalesOrderView): Map<number, number> | null {
  const booked = view.reportBookedQuantities;
  if (!booked) return null;
  return new Map(Object.entries(booked).flatMap(([key, value]) => {
    const productId = Number(key);
    return Number.isInteger(productId) && finite(value) > 0 ? [[productId, finite(value)] as const] : [];
  }));
}

/** A line's quantity less what the meldingen booked of its product (taken from the product's first lines). */
function unbooked(booked: Map<number, number>, productId: number, quantity: number): number {
  const left = booked.get(productId) ?? 0;
  if (left <= 0) return quantity;
  const take = Math.min(left, quantity);
  booked.set(productId, left - take);
  return quantity - take;
}

function shiftIsoDay(day: string, offset: number): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + offset));
  return date.toISOString().slice(0, 10);
}

function commercialBucket(rows: readonly SalesOrderView[]): CommercialBucket {
  return {
    count: rows.length,
    pieces: rows.reduce((sum, row) => sum + finiteNonNegative(row.priced.totals.pieces), 0),
    calculatedValueEur: rows.reduce(
      (sum, row) => sum + finiteNonNegative(row.priced.totals.total), 0),
    missingCostLines: missingCostLines(rows),
  };
}

function topCustomers(
  rows: readonly SalesOrderView[],
  names: ReadonlyMap<number | null, string>,
  limit: number,
): SalesCustomerMetric[] {
  const grouped = new Map<number | null, SalesCustomerMetric>();
  for (const row of rows) {
    if (isAdvanceDocument(row)) continue;
    const customerId = row.order.customerId;
    const current = grouped.get(customerId) ?? {
      customerId,
      name: names.get(customerId) ?? 'Geen klant',
      orderCount: 0,
      pieces: 0,
      calculatedValueEur: 0,
      revenueExclEur: 0,
    };
    if (docType(row) !== 'CREDITNOTA') current.orderCount++;
    current.pieces += documentAccounting(row).recognizedQuantity;
    current.calculatedValueEur = round2(current.calculatedValueEur + claimSign(row) * invoiceClaim(row));
    current.revenueExclEur = round2(current.revenueExclEur + documentAccounting(row).recognizedRevenueEur);
    grouped.set(customerId, current);
  }
  return [...grouped.values()]
    .sort((left, right) => right.revenueExclEur - left.revenueExclEur
      || compareName(left.name, right.name))
    .slice(0, limit);
}

function topProducts(rows: readonly SalesOrderView[], limit: number): SalesProductMetric[] {
  const grouped = new Map<number, SalesProductMetric & { orderIds: Set<number> }>();
  for (const row of rows) {
    if (isAdvanceDocument(row)) continue;
    const sign = claimSign(row);
    const rawGoods = row.priced.lines.reduce((sum, line) => sum + finiteNonNegative(line.net), 0);
    const goodsFactor = rawGoods > 0
      ? finiteNonNegative(row.priced.totals.goodsTotal) / rawGoods : 0;
    for (const line of row.priced.lines) {
      const current = grouped.get(line.productId) ?? {
        productId: line.productId,
        sku: line.sku || null,
        name: line.description || line.sku || `Product ${line.productId}`,
        orderCount: 0,
        pieces: 0,
        calculatedGoodsValueEur: 0,
        orderIds: new Set<number>(),
      };
      if (sign > 0) current.orderIds.add(row.order.id);
      current.orderCount = current.orderIds.size;
      current.pieces += sign * finiteNonNegative(line.quantity);
      current.calculatedGoodsValueEur += sign * finiteNonNegative(line.net) * goodsFactor;
      grouped.set(line.productId, current);
    }
  }
  return [...grouped.values()]
    .sort((left, right) => right.calculatedGoodsValueEur - left.calculatedGoodsValueEur
      || right.pieces - left.pieces || compareName(left.name, right.name))
    .slice(0, limit)
    .map(({ orderIds: _orderIds, ...row }) => row);
}

function attentionOrders(
  rows: readonly SalesOrderView[],
  customerNames: ReadonlyMap<number | null, string>,
  today: string,
): SalesAttentionOrder[] {
  return rows.flatMap((row): SalesAttentionOrder[] => {
    const reasons: string[] = [];
    let severity: SalesAttentionOrder['severity'] = 'info';
    if (docType(row) === 'CREDITNOTA') {
      /* A credit note never asks for a payment; an open tegoed asks to be settled. */
      if (isIssuedClaim(row) && finiteNonNegative(row.paymentSummary?.creditEur) > 0) {
        return [{ orderId: row.order.id, number: salesNumber(row.order), docType: 'CREDITNOTA', status: row.order.status, customerId: row.order.customerId,
          customerName: customerNames.get(row.order.customerId) ?? 'Geen klant', orderDate: row.order.orderDate, dueDate: null,
          calculatedValueEur: finiteNonNegative(row.paymentSummary?.creditEur), reasons: ['Tegoed af te handelen'], severity: 'warning' }];
      }
      return [];
    }
    if (docType(row) === 'FACTUUR' && row.order.status !== 'CONCEPT'
        && row.order.status !== 'BETAALD' && !fullyCredited(row)) {
      if (isOverdue(row, today)) {
        reasons.push('Factuur vervallen');
        severity = 'danger';
      } else {
        reasons.push('Betaling open');
      }
    }
    if (docType(row) === 'OFFERTE') {
      if (row.order.status === 'WIJZIGING_GEVRAAGD') {
        reasons.push('Klant vraagt een wijziging');
        severity = 'warning';
      }
      if (row.awaitingResend) {
        reasons.push('Aangepast voorstel opnieuw versturen');
        severity = 'warning';
      }
      if (OPEN_QUOTE_STATUSES.has(row.order.status) && row.order.deliveryTerms === 'TE_BEPALEN') {
        /* Every week filled in on the sent quote: only the mail to the customer is left. */
        reasons.push(row.priced.lines.some(lineAwaitsTerm) ? 'Levertermijn invullen' : 'Levertermijn versturen');
        severity = severity === 'danger' ? severity : 'warning';
      }
      if (OPEN_QUOTE_STATUSES.has(row.order.status) && row.order.freight === 'TE_BEPALEN') {
        reasons.push('Vracht invullen');
        severity = severity === 'danger' ? severity : 'warning';
      }
    }
    const missing = row.priced.validation.productsWithoutCost.length;
    if (missing > 0 && (OPEN_QUOTE_STATUSES.has(row.order.status) || docType(row) === 'FACTUUR')) {
      reasons.push(`${missing} productregel${missing === 1 ? '' : 's'} zonder kostprijs`);
      if (severity === 'info') severity = 'warning';
    }
    if (!reasons.length) return [];
    return [{
      orderId: row.order.id,
      number: salesNumber(row.order),
      docType: docType(row),
      status: row.order.status,
      customerId: row.order.customerId,
      customerName: customerNames.get(row.order.customerId) ?? 'Geen klant',
      orderDate: row.order.orderDate,
      dueDate: row.order.invoiceDueDate ?? null,
      calculatedValueEur: docType(row) === 'FACTUUR'
        ? invoiceOutstanding(row) : finiteNonNegative(row.priced.totals.total),
      reasons,
      severity,
    }];
  }).sort((left, right) => severityRank(left.severity) - severityRank(right.severity)
    || (left.dueDate ?? '9999-99-99').localeCompare(right.dueDate ?? '9999-99-99')
    || right.orderDate.localeCompare(left.orderDate));
}

interface AggregatedExpected {
  productId: number;
  pieces: number;
  nextArrival: string | null;
  orderIds: number[];
  orderNumbers: string[];
}

function aggregateExpected(rows: readonly ExpectedStock[]): Map<number, AggregatedExpected> {
  const grouped = new Map<number, {
    productId: number; pieces: number; nextArrival: string | null;
    orderIds: Set<number>; orderNumbers: Set<string>;
  }>();
  for (const row of rows) {
    if (!Number.isInteger(row.productId) || row.productId <= 0) continue;
    const current = grouped.get(row.productId) ?? {
      productId: row.productId,
      pieces: 0,
      nextArrival: null,
      orderIds: new Set<number>(),
      orderNumbers: new Set<string>(),
    };
    current.pieces += finiteNonNegative(row.quantity);
    if (isoDayOrNull(row.expectedArrival)
        && (!current.nextArrival || row.expectedArrival! < current.nextArrival)) {
      current.nextArrival = row.expectedArrival;
    }
    row.orderIds.filter((id) => Number.isInteger(id) && id > 0)
      .forEach((id) => current.orderIds.add(id));
    row.orderNumbers.filter(Boolean).forEach((number) => current.orderNumbers.add(number));
    grouped.set(row.productId, current);
  }
  return new Map([...grouped].map(([productId, row]) => [productId, {
    productId,
    pieces: row.pieces,
    nextArrival: row.nextArrival,
    orderIds: [...row.orderIds],
    orderNumbers: [...row.orderNumbers],
  }]));
}

function inventoryAttentionRow(
  product: Product & { id: number | null },
  expected: AggregatedExpected | undefined,
): InventoryAttentionRow {
  const stockPieces = finite(product.stockQuantity);
  const piecesPerCarton = cartonSize(product);
  return {
    productId: product.id!,
    sku: product.sku,
    name: product.name,
    colour: product.colour,
    stockPieces,
    piecesPerCarton,
    missingPiecesToCarton: piecesPerCarton === null
      ? null : Math.max(0, piecesPerCarton - Math.max(0, stockPieces)),
    expectedPieces: expected?.pieces ?? 0,
    nextArrival: expected?.nextArrival ?? null,
    orderIds: expected?.orderIds ?? [],
  };
}

function docType(row: SalesOrderView): 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA' {
  return row.order.docType === 'FACTUUR' ? 'FACTUUR' : row.order.docType === 'CREDITNOTA' ? 'CREDITNOTA' : 'OFFERTE';
}

/** An invoice adds, a credit note subtracts: the sign of its claim in the sums. */
function claimSign(row: SalesOrderView): 1 | -1 {
  return row.order.docType === 'CREDITNOTA' ? -1 : 1;
}

/** Issued credit notes took the whole invoice back: nothing left to chase. */
function fullyCredited(row: SalesOrderView): boolean {
  const credited = finiteNonNegative(row.creditedEur);
  return credited > 0 && credited >= invoiceClaim(row) - 0.005;
}

/** An issued, live invoice or credit note. */
function isIssuedClaim(view: SalesOrderView): boolean {
  return (view.order.docType === 'FACTUUR' || view.order.docType === 'CREDITNOTA') && view.order.status !== 'CONCEPT' && !DEAD_SALES_STATUSES.has(view.order.status);
}

function invoiceClaim(row: SalesOrderView): number {
  return finiteNonNegative(Math.abs(row.paymentSummary?.invoiceTotalEur ?? row.priced.totals.totalInclVat));
}

function invoiceReceived(row: SalesOrderView): number {
  return row.paymentSummary ? finite(row.paymentSummary.receivedEur)
    : row.order.status === 'BETAALD' || row.order.paidAt ? invoiceClaim(row) : 0;
}

function invoiceOutstanding(row: SalesOrderView): number {
  return row.paymentSummary ? finiteNonNegative(row.paymentSummary.remainingEur) : Math.max(0, invoiceClaim(row) - invoiceReceived(row));
}

function isIssuedInvoice(view: SalesOrderView): boolean {
  return view.order.docType === 'FACTUUR' && view.order.status !== 'CONCEPT' && !DEAD_SALES_STATUSES.has(view.order.status);
}

function isAdvanceDocument(view: SalesOrderView): boolean {
  return view.order.purpose === 'PARTNER_ADVANCE' || (!view.order.purpose && !!view.order.partnerPurchaseOrderId && !isSettlementDocument(view));
}

/** A voorschot of either kind: a partner advance or a regular advance invoice (advance billing). */
function isAdvanceInvoice(view: SalesOrderView): boolean {
  return isAdvanceDocument(view) || view.advanceBilling?.stage === 'ADVANCE';
}

/** An issued document that moves the revenue (the server's recognition): a voorschot does not. */
function isRevenueDocument(view: SalesOrderView): boolean {
  return documentAccounting(view).recognizedRevenueEur !== 0;
}

function countryOf(view: SalesOrderView): string | null {
  return view.order.countryCode ? view.order.countryCode.toUpperCase() : null;
}

/** Partner funding belongs to container financing rather than the regular commercial quote funnel. */
export function isPartnerFundingDocument(view: SalesOrderView): boolean {
  return view.order.purpose === 'PARTNER_ADVANCE' || view.order.purpose === 'PARTNER_SETTLEMENT'
    || (!view.order.purpose && !!view.order.partnerPurchaseOrderId);
}

/** Use the server's recognition, not the invoice claim after an advance deduction. */
export function documentAccounting(view: SalesOrderView): SalesAccounting {
  if (!isIssuedClaim(view) || isAdvanceDocument(view)) return { recognizedRevenueEur: 0, recognizedCostEur: 0, recognizedProfitEur: 0, recognizedQuantity: 0 };
  if (view.accounting) return view.accounting;
  const sign = claimSign(view);
  return { recognizedRevenueEur: sign * finite(view.priced.totals.total), recognizedCostEur: sign * finite(view.priced.totals.costTotal),
    recognizedProfitEur: sign * finite(view.priced.totals.marginEur), recognizedQuantity: sign * finiteNonNegative(view.priced.totals.pieces) };
}

/**
 * The Enrosed kost inside a document's recognised cost (the server's recognizedEnrosedEur), signed like that cost; 0 on
 * an older answer. Enrosed pays it to nobody, so Resultaat counts it as revenue (Emre, 2026-11-06); Verkoop's margin
 * keeps it as cost.
 */
export function enrosedOf(view: SalesOrderView): number {
  return finite(documentAccounting(view).recognizedEnrosedEur);
}

/** A document row as Resultaat reads it: the Enrosed kost moves from its cost into its margin. */
export function withEnrosedMargin(doc: SalesDocumentRow): SalesDocumentRow {
  if (!doc.enrosedEur) return doc;
  return { ...doc, costEur: round2(doc.costEur - doc.enrosedEur), profitEur: round2(doc.profitEur + doc.enrosedEur),
    marginEur: doc.marginEur === null ? null : round2(doc.marginEur + doc.enrosedEur) };
}

function sumInvoiceClaims(rows: readonly SalesOrderView[]): number {
  return rows.reduce((sum, row) => sum + invoiceClaim(row), 0);
}

/**
 * An invoice's claim before its voorschotten came off: a slotfactuur adds the deducted amount back, with btw at its
 * own rate (the deduction carries the balance's regime), so "gem. per gewone factuur" reads the whole sale.
 */
function grossClaim(row: SalesOrderView): number {
  const deducted = row.advanceBilling?.stage === 'FINAL' ? finiteNonNegative(row.advanceBilling.amountExclEur) : 0;
  return invoiceClaim(row) + deducted * (1 + finiteNonNegative(row.priced.totals.vatRatePct) / 100);
}

function missingCostLines(rows: readonly SalesOrderView[]): number {
  return rows.reduce((sum, row) =>
    sum + (row.priced.validation.productsWithoutCost?.length ?? 0), 0);
}

/**
 * Issued invoices past their due day with something still open: Verkoop's
 * "Te laat" and the home's overdue-invoice rows read this one list, so their
 * sums always agree (spec-home amendment J).
 */
export function overdueInvoiceRows(sales: readonly SalesOrderView[], today: string): { view: SalesOrderView; outstandingEur: number; dueDate: string }[] {
  return sales.filter((row) => isOverdue(row, today))
    .map((view) => ({ view, outstandingEur: invoiceOutstanding(view), dueDate: isoDayOrNull(view.order.invoiceDueDate)! }));
}

function isOverdue(row: SalesOrderView, today: string): boolean {
  const due = isoDayOrNull(row.order.invoiceDueDate);
  return isIssuedInvoice(row) && invoiceOutstanding(row) > 0 && due !== null && due < today;
}

function inOrderDateRange(day: string, from: string | null, to: string | null): boolean {
  const date = isoDayOrNull(day);
  if (!date) return false;
  return (!from || date >= from) && (!to || date <= to);
}

function cartonSize(product: Product): number | null {
  const pieces = product.carton?.piecesPerCarton;
  return pieces != null && Number.isInteger(pieces) && pieces > 0 ? pieces : null;
}

function percentage(value: number, total: number): number | null {
  return Number.isFinite(value) && Number.isFinite(total) && total > 0
    ? (value / total) * 100 : null;
}

function finite(value: number | null | undefined): number {
  return value != null && Number.isFinite(value) ? value : 0;
}

function finiteNonNegative(value: number | null | undefined): number {
  return Math.max(0, finite(value));
}

function validMoney(value: number | null | undefined): boolean {
  return value != null && Number.isFinite(value) && value >= 0;
}

function positiveWhole(value: number | null | undefined, fallback: number): number {
  return value != null && Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;
}

function isoDayOrNull(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function localIsoDay(date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function compareName(left: string, right: string): number {
  return left.localeCompare(right, 'nl', { sensitivity: 'base' });
}

function severityRank(severity: SalesAttentionOrder['severity']): number {
  return severity === 'danger' ? 0 : severity === 'warning' ? 1 : 2;
}

/* ---------------------------------------------------------- drill-down rows */

/** One sales document as the Analyses drill-downs list it (design/analyses2/design.md §B.1). */
export interface SalesDocumentRow {
  id: number;
  number: string;
  kind: 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA';
  status: SalesOrderView['order']['status'];
  /** A partner voorschot (container financing): no revenue and no margin until the settlement. */
  advance: boolean;
  /** Regular advance billing: the voorschotfactuur (ADVANCE) or its slotfactuur (FINAL). */
  advanceStage: 'ADVANCE' | 'FINAL' | null;
  /** A partner settlement (slotafrekening). */
  settlement: boolean;
  /** Partner funding (advance, settlement or their quotes): outside the regular funnel and pipeline. */
  partnerFunding: boolean;
  customerId: number | null;
  customerName: string;
  countryCode: string | null;
  channel: string;
  orderDate: string;
  dueDate: string | null;
  decidedAt: string | null;
  validUntil: string | null;
  viewCount: number;
  /** Quotes: the funnel's own tests (sentAt; viewedAt or a view). */
  sent: boolean;
  viewed: boolean;
  /** The server's recognition (documentAccounting), excl. btw; 0 for quotes and voorschotten. */
  revenueExclEur: number;
  costEur: number;
  profitEur: number;
  /** The Enrosed kost inside costEur, signed like it (enrosedOf): Resultaat counts it as revenue (withEnrosedMargin). */
  enrosedEur: number;
  /** The recognised margin; null on a credit note and on a partner voorschot (they never show one). */
  marginEur: number | null;
  /** Quotes: the priced total excl. btw and its margin (null while a product has no cost); 0 / null otherwise. */
  quoteValueExclEur: number;
  quoteMarginEur: number | null;
  /** The claim incl. btw: an invoice adds, a credit note subtracts, a quote is 0. */
  claimInclEur: number;
  /** Invoices: what is still to receive incl. btw. */
  outstandingEur: number;
  /** Days past the due day of an overdue invoice; null when it is not overdue. */
  overdueDays: number | null;
  pieces: number;
  /** Regular issued invoices: the SKUs priced without a product cost. */
  missingCostSkus: string[];
  partnerContainerName: string | null;
  partnerPurchaseOrderId: number | null;
  invoicedAs: string | null;
  invoicedAsId: number | null;
}

export interface SalesWindow {
  /** Inclusive order-date bounds; empty bounds take every document. */
  from?: string | null;
  to?: string | null;
  /** Decides what is overdue. */
  today?: string;
}

/**
 * One row per document dated in the window: every quote (any status, partner funding flagged) and every issued
 * invoice and credit note. The drill-downs of Verkoop, Resultaat and Overzicht filter this one list with the rules
 * their figures use (documentAccounting, invoiceClaim, invoiceOutstanding, the overdue test), so the rows of a dialog
 * add up to the tile that opened it.
 */
export function salesDocumentRows(
  orders: readonly SalesOrderView[],
  customers: readonly Customer[],
  window: SalesWindow = {},
): SalesDocumentRow[] {
  const from = isoDayOrNull(window.from);
  const to = isoDayOrNull(window.to);
  const today = isoDayOrNull(window.today) ?? localIsoDay();
  const names = new Map(customers.map((customer) => [customer.id, customer.company]));
  return orders.flatMap((view): SalesDocumentRow[] => {
    const order = view.order;
    const kind = docType(view);
    if (!inOrderDateRange(order.orderDate, from, to) || (kind !== 'OFFERTE' && !isIssuedClaim(view))) return [];
    const accounting = documentAccounting(view);
    const advance = kind !== 'OFFERTE' && isAdvanceDocument(view);
    const missing = view.priced.validation?.productsWithoutCost ?? [];
    const due = isoDayOrNull(order.invoiceDueDate);
    return [{
      id: order.id,
      number: salesNumber(order),
      kind,
      status: order.status,
      advance,
      advanceStage: view.advanceBilling?.stage ?? null,
      settlement: isSettlementDocument(view),
      partnerFunding: isPartnerFundingDocument(view),
      customerId: order.customerId,
      customerName: order.customerId == null ? 'Geen klant' : names.get(order.customerId) ?? '—',
      countryCode: countryOf(view),
      channel: channelOf(order),
      orderDate: order.orderDate,
      dueDate: due,
      decidedAt: isoDayOrNull(order.decidedAt?.slice(0, 10)),
      validUntil: isoDayOrNull(order.validUntil),
      viewCount: finiteNonNegative(order.viewCount),
      sent: !!order.sentAt,
      viewed: !!order.viewedAt || order.viewCount > 0,
      revenueExclEur: accounting.recognizedRevenueEur,
      costEur: accounting.recognizedCostEur,
      profitEur: accounting.recognizedProfitEur,
      enrosedEur: enrosedOf(view),
      marginEur: kind === 'CREDITNOTA' || advance ? null : accounting.recognizedProfitEur,
      quoteValueExclEur: kind === 'OFFERTE' ? finite(view.priced.totals.total) : 0,
      quoteMarginEur: kind === 'OFFERTE' && !missing.length ? finite(view.priced.totals.marginEur) : null,
      claimInclEur: kind === 'OFFERTE' ? 0 : claimSign(view) * invoiceClaim(view),
      outstandingEur: kind === 'FACTUUR' ? invoiceOutstanding(view) : 0,
      overdueDays: isOverdue(view, today) && due ? daysBetween(due, today) : null,
      pieces: kind === 'OFFERTE' ? finiteNonNegative(view.priced.totals.pieces) : accounting.recognizedQuantity,
      missingCostSkus: kind === 'FACTUUR' && !advance ? [...missing] : [],
      partnerContainerName: view.partnerContainerName ?? null,
      partnerPurchaseOrderId: order.partnerPurchaseOrderId ?? null,
      invoicedAs: view.invoicedAs ?? null,
      invoicedAsId: view.invoicedAsId ?? null,
    }];
  });
}

/** One product line of an issued invoice or credit note (Verkoop › Producten). */
export interface SalesLineRow {
  key: string;
  documentId: number;
  number: string;
  kind: 'FACTUUR' | 'CREDITNOTA';
  customerId: number | null;
  orderDate: string;
  productId: number;
  sku: string | null;
  description: string;
  /** Signed: a credit note takes its pieces back. */
  quantity: number;
  /** The line's goods value excl. btw after the order discounts (the factor of the Producten list), signed. */
  goodsEur: number;
  /** The line's margin; null on a credit note. */
  marginEur: number | null;
}

/**
 * The lines of one product on the window's issued invoices and credit notes, voorschotten left out: the same lines
 * and the same goods factor as the Producten list, so they add up to its figure.
 */
export function salesLineRows(orders: readonly SalesOrderView[], productId: number, window: Pick<SalesWindow, 'from' | 'to'> = {}): SalesLineRow[] {
  const from = isoDayOrNull(window.from);
  const to = isoDayOrNull(window.to);
  return orders.flatMap((row): SalesLineRow[] => {
    const kind = docType(row);
    if (kind === 'OFFERTE' || !isIssuedClaim(row) || isAdvanceDocument(row) || !inOrderDateRange(row.order.orderDate, from, to)) return [];
    const sign = claimSign(row);
    const rawGoods = row.priced.lines.reduce((sum, line) => sum + finiteNonNegative(line.net), 0);
    const goodsFactor = rawGoods > 0 ? finiteNonNegative(row.priced.totals.goodsTotal) / rawGoods : 0;
    return row.priced.lines.flatMap((line, index): SalesLineRow[] => line.productId !== productId ? [] : [{
      key: `${row.order.id}:${index}`,
      documentId: row.order.id,
      number: salesNumber(row.order),
      kind,
      customerId: row.order.customerId,
      orderDate: row.order.orderDate,
      productId,
      sku: line.sku || null,
      description: line.description || line.sku || `Product ${productId}`,
      quantity: sign * finiteNonNegative(line.quantity),
      goodsEur: sign * finiteNonNegative(line.net) * goodsFactor,
      marginEur: kind === 'CREDITNOTA' ? null : finite(line.marginEur),
    }]);
  });
}

/** A product priced without a cost on the window's regular invoices: Brutomarge reads "—" until it has one. */
export interface MissingCostRow {
  key: string;
  /** The catalogue product, when a line of the document names the SKU. */
  productId: number | null;
  sku: string;
  name: string;
  /** Documents and lines (one per SKU per document, as the margin rule counts them). */
  documents: number;
  lines: number;
}

/** Per product: the SKUs the server priced without a cost on regular issued invoices in the window (salesAnalysis' rule). */
export function missingCostRows(orders: readonly SalesOrderView[], window: Pick<SalesWindow, 'from' | 'to'> = {}): MissingCostRow[] {
  const from = isoDayOrNull(window.from);
  const to = isoDayOrNull(window.to);
  const grouped = new Map<string, MissingCostRow & { documentIds: Set<number> }>();
  for (const row of orders) {
    if (docType(row) !== 'FACTUUR' || !isIssuedInvoice(row) || isAdvanceDocument(row) || !inOrderDateRange(row.order.orderDate, from, to)) continue;
    for (const sku of row.priced.validation?.productsWithoutCost ?? []) {
      const line = row.priced.lines.find((candidate) => candidate.sku === sku);
      const productId = line && Number.isInteger(line.productId) ? line.productId : null;
      const key = productId !== null ? `p${productId}` : `s${sku}`;
      const current = grouped.get(key) ?? { key, productId, sku, name: line?.description || sku, documents: 0, lines: 0, documentIds: new Set<number>() };
      current.lines += 1;
      current.documentIds.add(row.order.id);
      current.documents = current.documentIds.size;
      grouped.set(key, current);
    }
  }
  return [...grouped.values()].map(({ documentIds: _ids, ...row }) => row)
    .sort((left, right) => right.lines - left.lines || compareName(left.name, right.name));
}

/**
 * The last day each product was invoiced (regular issued invoices): Nulvoorraad's order and its drill-down. With the
 * partner's meldingen, a reported sale counts on its sold day and a line the meldingen booked no longer dates it.
 */
export function lastSoldOn(orders: readonly SalesOrderView[], partner?: readonly PartnerPaceRow[] | null): Map<number, string> {
  const last = new Map<number, string>();
  for (const row of orders) {
    const day = isoDayOrNull(row.order.orderDate);
    if (!day || !isIssuedInvoice(row) || isAdvanceDocument(row)) continue;
    const booked = partner ? reportBooked(row) : null;
    for (const line of row.priced.lines) {
      if (!Number.isInteger(line.productId)) continue;
      if (booked && unbooked(booked, line.productId, finiteNonNegative(line.quantity)) <= 0) continue;
      if ((last.get(line.productId) ?? '') < day) last.set(line.productId, day);
    }
  }
  for (const report of partner ?? []) {
    const day = isoDayOrNull(report.soldOn);
    if (!day || !Number.isInteger(report.productId) || !(finite(report.saleQuantity) > 0)) continue;
    if ((last.get(report.productId) ?? '') < day) last.set(report.productId, day);
  }
  return last;
}

/* ------------------------------------------------------------------ result */

export interface ResultChannelRow {
  channel: string;
  invoiceCount: number;
  revenueEur: number;
  goodsCostEur: number;
  marginEur: number;
  /** The company costs booked on this channel, such as the TICA stand. */
  costsEur: number;
  resultEur: number;
  /** Lines of the channel's regular invoices without a product cost: its margin reads "—" (D-O4). */
  missingCostLines: number;
}

export interface ResultMonthRow {
  month: string;
  revenueEur: number;
  marginEur: number;
  costsEur: number;
  resultEur: number;
}

export interface ResultAnalysis {
  period: { from: string | null; to: string | null };
  /** Issued invoices (FACTUUR) in the period; credit notes count apart. */
  invoiceCount: number;
  /** The issued invoices that move the revenue (a voorschot does not): Omzet's "n facturen". */
  revenueInvoiceCount: number;
  creditNoteCount: number;
  /** Issued invoices, excluding VAT. */
  revenueEur: number;
  /** The landed cost of the goods on those invoices, without the Enrosed kost (enrosedEur). */
  goodsCostEur: number;
  /** Revenue minus goodsCostEur: the Enrosed kost of the goods sold counts as revenue (Emre, 2026-11-06). */
  marginEur: number;
  /** The Enrosed kost inside the goods sold: Enrosed pays it to nobody, so it is part of marginEur, not of goodsCostEur. */
  enrosedEur: number;
  marginPct: number | null;
  /** The company's own costs charged to the period: expenses plus the depreciation of investments. */
  costsEur: number;
  /** The part of costsEur that is depreciation. */
  depreciationEur: number;
  unpaidCostsEur: number;
  /** Margin on the goods minus the company costs. */
  resultEur: number;
  /** External paid cost plus open commitments for received containers; excludes internal markup. */
  purchasedEur: number;
  receivedContainers: number;
  byChannel: ResultChannelRow[];
  /** The costs booked on no sales channel: the Algemene kosten row, so the channels add up to the result (D-O5). */
  generalCostsEur: number;
  byCategory: { category: string; amountEur: number; sharePct: number }[];
  /** Oldest month first; with `today` every month of the period up to today, empty months as zeros. */
  monthly: ResultMonthRow[];
  /** Lines of regular issued invoices whose product has no landed cost (Verkoop's rule, D-O7): the margin is incomplete. */
  missingCostLines: number;
}

const DEAD_STATUSES = new Set<SalesOrderView['order']['status']>(['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN']);

/** What a cost charges a window with; the default counts its excl. amount when it was made in the window. */
export type CostCharge = (cost: CompanyCost, from: string | null, to: string | null) => { expenseEur: number; depreciationEur: number };

export interface ResultOptions {
  from?: string | null;
  to?: string | null;
  /** The money rule of finance-metrics (costChargeIn): investments charge their depreciation, the rest their expense. */
  costCharge?: CostCharge;
  /** What is still to pay on a cost (openOf); without it the excl. amount plus VAT of costs without a paid date. */
  openEur?: (cost: CompanyCost) => number;
  /** With today the monthly rows run over every month of the period up to today (all years: from the first data month). */
  today?: string;
}

const defaultCharge: CostCharge = (cost, from, to) => ({
  expenseEur: (!from || cost.date >= from) && (!to || cost.date <= to) ? finiteNonNegative(cost.amountExclEur) : 0, depreciationEur: 0,
});

/**
 * What the company keeps: the margin on the goods invoiced in the period
 * minus what it spent on itself, per channel and per month. Sales are
 * counted when they were invoiced, costs when they were made, and an
 * investment by its depreciation of the period (the 'Afschrijvingen' row).
 * The Enrosed kost inside the goods sold is revenue, not cost (enrosedOf):
 * this margin is Verkoop's plus that Enrosed kost.
 */
export function resultAnalysis(
  sales: readonly SalesOrderView[],
  purchases: readonly PurchaseOrderView[],
  costs: readonly CompanyCost[],
  options: ResultOptions = {},
): ResultAnalysis {
  const from = isoDayOrNull(options.from);
  const to = isoDayOrNull(options.to);
  const charge = options.costCharge ?? defaultCharge;
  const inPeriod = (day: string | null | undefined): boolean =>
    !!day && (!from || day >= from) && (!to || day <= to);
  const invoices = sales.filter((row) => (row.order.docType === 'FACTUUR' || row.order.docType === 'CREDITNOTA') && row.order.status !== 'CONCEPT'
    && !DEAD_STATUSES.has(row.order.status) && inPeriod(row.order.orderDate));
  const periodCosts = costs.filter((cost) => inPeriod(cost.date));
  /* Every cost may charge the period: an investment bought earlier still depreciates in it. */
  const charges = costs.map((cost) => ({ cost, ...charge(cost, from, to) })).filter((row) => row.expenseEur !== 0 || row.depreciationEur !== 0);
  const received = receivedContainerRows(purchases, { from, to });
  /* Verkoop's rule (D-O7): a partner voorschot carries no goods cost, so its lines never make the margin "—". */
  const costedInvoices = invoices.filter((row) => docType(row) === 'FACTUUR' && !isAdvanceDocument(row));

  /* The Enrosed kost of what was sold is revenue here (Emre, 2026-11-06): it leaves the cost and joins the margin. */
  const profitOf = (row: SalesOrderView): number => documentAccounting(row).recognizedProfitEur + enrosedOf(row);
  const costOf = (row: SalesOrderView): number => documentAccounting(row).recognizedCostEur - enrosedOf(row);
  const revenueEur = round2(invoices.reduce((sum, row) => sum + documentAccounting(row).recognizedRevenueEur, 0));
  const marginEur = round2(invoices.reduce((sum, row) => sum + profitOf(row), 0));
  const goodsCostEur = round2(invoices.reduce((sum, row) => sum + costOf(row), 0));
  const enrosedEur = round2(invoices.reduce((sum, row) => sum + enrosedOf(row), 0));
  const depreciationEur = round2(charges.reduce((sum, row) => sum + row.depreciationEur, 0));
  const costsEur = round2(charges.reduce((sum, row) => sum + row.expenseEur, 0) + depreciationEur);
  const unpaidCostsEur = round2(periodCosts.reduce((sum, cost) => sum + costOpen(cost, options.openEur), 0));
  const goodsTotal = invoices.reduce((sum, row) => sum + documentAccounting(row).recognizedRevenueEur, 0);

  const channels = new Map<string, ResultChannelRow>();
  const channelRow = (channel: string): ResultChannelRow => {
    const row = channels.get(channel) ?? { channel, invoiceCount: 0, revenueEur: 0, goodsCostEur: 0, marginEur: 0, costsEur: 0, resultEur: 0, missingCostLines: 0 };
    channels.set(channel, row);
    return row;
  };
  for (const invoice of invoices) {
    const row = channelRow(channelOf(invoice.order));
    if (docType(invoice) !== 'CREDITNOTA') row.invoiceCount += 1;
    row.revenueEur = round2(row.revenueEur + documentAccounting(invoice).recognizedRevenueEur);
    row.goodsCostEur = round2(row.goodsCostEur + costOf(invoice));
    row.marginEur = round2(row.marginEur + profitOf(invoice));
  }
  for (const invoice of costedInvoices) channelRow(channelOf(invoice.order)).missingCostLines += invoice.priced.validation?.productsWithoutCost?.length ?? 0;
  let generalCostsEur = 0;
  for (const { cost, expenseEur, depreciationEur: depreciation } of charges) {
    const channel = costChannel(cost);
    if (!channel) { generalCostsEur += expenseEur + depreciation; continue; }
    const row = channelRow(channel);
    row.costsEur = round2(row.costsEur + expenseEur + depreciation);
  }
  const byChannel = [...channels.values()]
    .map((row) => ({ ...row, resultEur: round2(row.marginEur - row.costsEur) }))
    .sort((left, right) => right.revenueEur - left.revenueEur || left.channel.localeCompare(right.channel));

  /* An investment leaves its category to the 'Afschrijvingen' row; its expense is 0 under the real charge. */
  const categories = new Map<string, number>();
  for (const { cost, expenseEur, depreciationEur: depreciation } of charges) {
    if (expenseEur !== 0 || cost.costKind !== 'INVESTMENT') {
      const key = categoryKeyOf(cost);
      categories.set(key, round2((categories.get(key) ?? 0) + expenseEur));
    }
    if (depreciation !== 0) categories.set('AFSCHRIJVINGEN', round2((categories.get('AFSCHRIJVINGEN') ?? 0) + depreciation));
  }
  const byCategory = [...categories.entries()]
    .map(([category, amountEur]) => ({ category, amountEur, sharePct: costsEur > 0 ? round2(amountEur / costsEur * 100) : 0 }))
    .sort((left, right) => right.amountEur - left.amountEur || left.category.localeCompare(right.category));

  const months = new Map<string, ResultMonthRow>();
  const monthRow = (month: string): ResultMonthRow => {
    const row = months.get(month) ?? { month, revenueEur: 0, marginEur: 0, costsEur: 0, resultEur: 0 };
    months.set(month, row);
    return row;
  };
  for (const invoice of invoices) {
    const row = monthRow(invoice.order.orderDate.slice(0, 7));
    row.revenueEur = round2(row.revenueEur + documentAccounting(invoice).recognizedRevenueEur);
    row.marginEur = round2(row.marginEur + profitOf(invoice));
  }
  /* Each month takes its own charge: the expenses made in it and the depreciation it carries. */
  for (const cost of periodCosts) monthRow(cost.date.slice(0, 7));
  const dataDays = [...invoices.map((row) => row.order.orderDate), ...charges.map((row) => row.cost.date)];
  /* With today every month of the period shows, empty ones as zeros, never past today. */
  const today = isoDayOrNull(options.today);
  const shownMonths = today ? monthsOf(from, to && to < today ? to : today, dataDays) : [];
  for (const month of shownMonths) monthRow(month);
  for (const month of [...new Set([...monthsOf(from, to, dataDays), ...shownMonths])]) {
    const [year, index] = month.split('-').map(Number);
    const monthFrom = `${month}-01`;
    const monthTo = `${month}-${String(new Date(Date.UTC(year, index, 0)).getUTCDate()).padStart(2, '0')}`;
    for (const { cost } of charges) {
      const part = charge(cost, from && from > monthFrom ? from : monthFrom, to && to < monthTo ? to : monthTo);
      if (part.expenseEur === 0 && part.depreciationEur === 0) continue;
      const row = monthRow(month);
      row.costsEur = round2(row.costsEur + part.expenseEur + part.depreciationEur);
    }
  }
  const monthly = [...months.values()]
    .map((row) => ({ ...row, resultEur: round2(row.marginEur - row.costsEur) }))
    .sort((left, right) => left.month.localeCompare(right.month));

  return {
    period: { from, to },
    invoiceCount: invoices.filter((row) => docType(row) !== 'CREDITNOTA').length,
    revenueInvoiceCount: invoices.filter((row) => docType(row) === 'FACTUUR' && isRevenueDocument(row)).length,
    creditNoteCount: invoices.filter((row) => docType(row) === 'CREDITNOTA').length,
    revenueEur,
    goodsCostEur,
    marginEur,
    enrosedEur,
    marginPct: goodsTotal > 0 ? round2(marginEur / goodsTotal * 100) : null,
    costsEur,
    depreciationEur,
    unpaidCostsEur: round2(unpaidCostsEur),
    resultEur: round2(marginEur - costsEur),
    purchasedEur: round2(received.reduce((sum, row) => sum + row.externalCostEur, 0)),
    receivedContainers: received.length,
    byChannel,
    generalCostsEur: round2(generalCostsEur),
    byCategory,
    monthly,
    missingCostLines: costedInvoices.reduce((sum, row) => sum + (row.priced.validation?.productsWithoutCost?.length ?? 0), 0),
  };
}

/** The channel a cost is booked on ('TICA'), null for a general cost. */
function costChannel(cost: CompanyCost): string | null {
  return (cost.salesChannel ?? '').trim().toUpperCase() || null;
}

/** What is still to pay on a cost incl. btw: the money rule's openOf, else the whole amount of a cost without a paid day. */
function costOpen(cost: CompanyCost, openEur?: (cost: CompanyCost) => number): number {
  return openEur ? finiteNonNegative(openEur(cost))
    : cost.paidOn ? 0 : finiteNonNegative(cost.amountExclEur) * (1 + finiteNonNegative(cost.vatPct) / 100);
}

/** One part of a company cost in a window (Resultaat › Eigen kosten, design/analyses2/design.md §B.4). */
export interface ResultCostRow {
  key: string;
  id: number | null;
  date: string;
  description: string;
  party: string | null;
  /** Its row of Kosten per categorie: the cost's category, or 'AFSCHRIJVINGEN' for an investment's depreciation. */
  categoryKey: string;
  /** The sales channel it is booked on; null = Algemene kosten. */
  channel: string | null;
  part: 'expense' | 'depreciation';
  /** What this part charges the window, excl. btw. */
  amountEur: number;
  /** What is still to pay incl. btw, once per cost dated in the window (unpaidCostsEur's rule); null on every other row. */
  openEur: number | null;
}

/**
 * The rows behind Eigen kosten, Kosten per categorie, the months and the channels: one row per (cost, part) with the
 * split resultAnalysis makes (the expense under its category, an investment's depreciation under Afschrijvingen), so
 * Σ amountEur is costsEur and Σ openEur is unpaidCostsEur for the same window and rules. A cost dated in the window
 * that charges nothing but is still open (import VAT, an investment that depreciates later) keeps one row of € 0.
 */
export function resultCostRows(costs: readonly CompanyCost[], window: Pick<ResultOptions, 'from' | 'to' | 'costCharge' | 'openEur'> = {}): ResultCostRow[] {
  const from = isoDayOrNull(window.from);
  const to = isoDayOrNull(window.to);
  const charge = window.costCharge ?? defaultCharge;
  return costs.flatMap((cost, index): ResultCostRow[] => {
    const { expenseEur, depreciationEur } = charge(cost, from, to);
    const investment = cost.costKind === 'INVESTMENT';
    const base = { id: cost.id, date: cost.date, description: cost.description, party: cost.party, channel: costChannel(cost), openEur: null };
    const key = `c${cost.id ?? `i${index}`}`;
    const rows: ResultCostRow[] = [];
    if ((expenseEur !== 0 || depreciationEur !== 0) && (expenseEur !== 0 || !investment)) {
      rows.push({ ...base, key, categoryKey: categoryKeyOf(cost), part: 'expense', amountEur: expenseEur });
    }
    if (depreciationEur !== 0) rows.push({ ...base, key: `${key}:a`, categoryKey: 'AFSCHRIJVINGEN', part: 'depreciation', amountEur: depreciationEur });
    const dated = !!cost.date && (!from || cost.date >= from) && (!to || cost.date <= to);
    if (!dated) return rows;
    const open = costOpen(cost, window.openEur);
    if (rows.length) rows[0] = { ...rows[0], openEur: open };
    else if (open > 0) rows.push({ ...base, key, categoryKey: investment ? 'AFSCHRIJVINGEN' : categoryKeyOf(cost), part: investment ? 'depreciation' : 'expense', amountEur: 0, openEur: open });
    return rows;
  });
}

function categoryKeyOf(cost: CompanyCost): string {
  return (cost.category ?? '').trim().toUpperCase() || 'ANDERE';
}

/** A container received in a window (Resultaat › Containers ontvangen). */
export interface ReceivedContainerRow {
  id: number;
  number: string;
  alias: string | null;
  supplierId: number;
  receivedOn: string;
  /** External paid cost plus open commitments (the current reconciliation, else the saved costing); no internal markup. */
  externalCostEur: number;
  /** The reconciliation is final: Afgerekend, else Voorlopig. */
  finalized: boolean;
  /** A partner co-finances the container. */
  partner: boolean;
}

/** The received containers of a window with their external cost: resultAnalysis' purchasedEur is their sum. */
export function receivedContainerRows(purchases: readonly PurchaseOrderView[], window: { from?: string | null; to?: string | null } = {}): ReceivedContainerRow[] {
  const from = isoDayOrNull(window.from);
  const to = isoDayOrNull(window.to);
  return purchases.flatMap((row): ReceivedContainerRow[] => {
    const day = row.order.receivedOn ?? null;
    if (row.order.status !== 'ONTVANGEN' || !day || (from && day < from) || (to && day > to)) return [];
    return [{
      id: row.order.id, number: row.order.number, alias: row.order.alias ?? null, supplierId: row.order.supplierId, receivedOn: day,
      externalCostEur: finiteNonNegative(row.reconciliation?.totals.forecastExternalEur
        ?? Math.max(0, finiteNonNegative(row.costing?.totals?.totalWithSeparateCostsEur ?? row.costing?.totals?.totalEur)
          - finiteNonNegative(row.costing?.totals?.extraRevenueEur))),
      finalized: row.reconciliation?.totals.finalized === true,
      partner: !!row.order.partnerCustomerId,
    }];
  });
}
