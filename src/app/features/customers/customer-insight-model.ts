import type { SalesOrderView } from '../../core/api/models';
import { isPartnerFundingDocument, salesAnalysis } from '../analyses/analysis-metrics';

/*
 * Klant-inzicht (AI in de ERP, 2026-12-11): one customer's figures, computed in the browser from his documents with
 * the Analyses rules (analysis-metrics.ts salesAnalysis: issued invoices and credit notes, credit notes negative, the
 * server's recognition, so a voorschot adds nothing). An order is an issued invoice (no voorschot, no partner
 * financing) or an accepted quote that has no invoice yet, on its day.
 */

const DEAD = new Set(['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN']);

export interface CustomerInsight {
  today: string;
  /** today a year back: the start of the 12-month window (rhythm, top products, the AI's period). */
  yearAgo: string;
  year: number;
  /** Every document of the customer (quotes included). */
  documents: number;
  lastOrder: string | null;
  daysSinceLastOrder: number | null;
  ordersLast12Months: number;
  /** Average days between order days in the last 12 months; null under two. */
  rhythmDays: number | null;
  invoicedThisYear: number;
  /** The same days of last year: 1 January to `yearAgo`. */
  invoicedSamePeriodLastYear: number;
  openInclVat: number;
  overdueInclVat: number;
  avgDaysToPay: number | null;
  top: { name: string; sku: string | null; revenueExclVat: number }[];
  openQuotes: number;
  openQuotesExclVat: number;
}

function day(value: string | null | undefined): string | null {
  const text = value?.slice(0, 10) ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function utc(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** The same date a year back; 29 February becomes the 28th. */
export function yearBack(iso: string): string {
  const year = Number(iso.slice(0, 4)) - 1;
  const month = iso.slice(5, 7);
  const date = Math.min(Number(iso.slice(8, 10)), new Date(Date.UTC(year, Number(month), 0)).getUTCDate());
  return `${year}-${month}-${String(date).padStart(2, '0')}`;
}

export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The day this document is an order of the customer, or null when it is none. */
export function orderDay(view: SalesOrderView): string | null {
  const order = view.order;
  if (isPartnerFundingDocument(view)) return null;
  const type = order.docType ?? 'OFFERTE';
  if (type === 'FACTUUR') {
    if (order.status === 'CONCEPT' || DEAD.has(order.status) || view.advanceBilling?.stage === 'ADVANCE') return null;
    return day(order.orderDate);
  }
  if (type === 'OFFERTE' && order.status === 'GEACCEPTEERD' && view.invoicedAsId == null) return day(order.decidedAt) ?? day(order.orderDate);
  return null;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function customerInsight(all: readonly SalesOrderView[], customerId: number, today = localToday()): CustomerInsight {
  const docs = all.filter((view) => view.order.customerId === customerId);
  const yearAgo = yearBack(today);
  const year = Number(today.slice(0, 4));

  const orderDays = docs.flatMap((view) => { const at = orderDay(view); return at && at <= today ? [at] : []; }).sort();
  const lastOrder = orderDays.at(-1) ?? null;
  const recent = orderDays.filter((at) => at >= yearAgo);
  const distinct = [...new Set(recent)];
  const rhythmDays = distinct.length >= 2 ? Math.round(daysBetween(distinct[0], distinct.at(-1)!) / (distinct.length - 1)) : null;

  const whole = salesAnalysis(docs, [], { today, topLimit: 3 });
  const thisYear = salesAnalysis(docs, [], { from: `${year}-01-01`, to: today, today });
  const lastYear = salesAnalysis(docs, [], { from: `${year - 1}-01-01`, to: yearAgo, today });
  const window = salesAnalysis(docs, [], { from: yearAgo, to: today, today, topLimit: 3 });

  return {
    today, yearAgo, year,
    documents: docs.length,
    lastOrder,
    daysSinceLastOrder: lastOrder ? Math.max(0, daysBetween(lastOrder, today)) : null,
    ordersLast12Months: recent.length,
    rhythmDays,
    invoicedThisYear: round2(thisYear.invoices.revenueExclEur),
    invoicedSamePeriodLastYear: round2(lastYear.invoices.revenueExclEur),
    openInclVat: round2(whole.invoices.outstandingValueEur),
    overdueInclVat: round2(whole.invoices.overdueValueEur),
    avgDaysToPay: whole.invoices.avgDaysToPaid,
    top: window.topProducts.filter((row) => row.calculatedGoodsValueEur > 0.005)
      .map((row) => ({ name: row.name, sku: row.sku, revenueExclVat: round2(row.calculatedGoodsValueEur) })),
    openQuotes: whole.pipeline.count,
    openQuotesExclVat: round2(whole.pipeline.calculatedValueEur),
  };
}

/** The last order is well past the rhythm: half a rhythm late, and at least three weeks. */
export function orderLate(insight: CustomerInsight): boolean {
  return insight.rhythmDays !== null && insight.daysSinceLastOrder !== null
    && insight.daysSinceLastOrder > Math.max(insight.rhythmDays * 1.5, 21);
}

/**
 * What the AI gets: exactly the figures the block shows, no name of the customer. The server lets a bullet carry only
 * numbers found here, so the weeks and years the block writes travel too.
 */
export function insightFacts(insight: CustomerInsight): Record<string, unknown> {
  const weeks = (days: number | null): number | null => days === null ? null : Math.round(days / 7);
  return {
    today: insight.today,
    year: insight.year,
    previousYear: insight.year - 1,
    lastOrderDate: insight.lastOrder,
    daysSinceLastOrder: insight.daysSinceLastOrder,
    weeksSinceLastOrder: weeks(insight.daysSinceLastOrder),
    monthsSinceLastOrder: insight.daysSinceLastOrder === null ? null : Math.round(insight.daysSinceLastOrder / 30.44),
    ordersLast12Months: insight.ordersLast12Months,
    averageDaysBetweenOrders: insight.rhythmDays,
    averageWeeksBetweenOrders: weeks(insight.rhythmDays),
    invoicedThisYearExclVat: insight.invoicedThisYear,
    samePeriodLastYearUntil: insight.yearAgo,
    invoicedSamePeriodLastYearExclVat: insight.invoicedSamePeriodLastYear,
    openInclVat: insight.openInclVat,
    overdueInclVat: insight.overdueInclVat,
    averageDaysToPay: insight.avgDaysToPay,
    topProductsLast12Months: insight.top.map((row) => ({ product: row.name, revenueExclVat: row.revenueExclVat })),
    /* Shown only when there are any. */
    ...(insight.openQuotes ? { openQuotes: insight.openQuotes, openQuotesExclVat: insight.openQuotesExclVat } : {}),
  };
}
