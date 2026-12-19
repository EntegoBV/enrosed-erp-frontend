/** Compact staff snapshot. The backend applies the same sales recognition and payment rules as Analyses. */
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

/** The last order is well past the rhythm: half a rhythm late, and at least three weeks. */
export function orderLate(insight: CustomerInsight): boolean {
  return insight.rhythmDays !== null && insight.daysSinceLastOrder !== null
    && insight.daysSinceLastOrder > Math.max(insight.rhythmDays * 1.5, 21);
}
