/** Money as he reads it (owner, 2026-12-17). Zero imports, so any module can use it. */

const LOCALE = 'nl-BE';

/**
 * Money (owner, 2026-12-17): every amount he can read shows exactly two decimals. An amount with more is
 * rounded UP at the third decimal (17.2763 → 17,28; 3.4205 → 3,43); below zero its size is rounded up
 * (−12.341 → −12,35). A stored 2-decimal amount never climbs a cent. Summary tiles use the same two decimals.
 * Only what is shown changes: totals, VAT and stored values are never rounded here.
 */
export const MONEY_DECIMALS = 2;

/** Rounds the size up at the given decimal, with a hair of tolerance so a stored 2-decimal amount never climbs a cent. */
export function ceilTo(value: number | null | undefined, decimals: number): number {
  const number = Number(value) || 0;
  const factor = 10 ** decimals;
  const size = Math.ceil(Math.abs(number) * factor - 1e-5) / factor;
  return size === 0 ? 0 : Math.sign(number) * size;
}

/** An amount rounded up to the cent, as it is shown: 3.4205 → 3.43. Use it for a price the ERP calculates itself. */
export function centUp(value: number | null | undefined): number {
  return ceilTo(value, MONEY_DECIMALS);
}

/** One formatter per locale, currency and decimals: building an Intl.NumberFormat for every amount is slow. */
const FORMATTERS = new Map<string, Intl.NumberFormat>();

function format(value: number, decimals: number, currency: string | null, locale: string): string {
  const key = `${locale}|${currency ?? ''}|${decimals}`;
  let formatter = FORMATTERS.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      ...(currency ? { style: 'currency', currency } : {}),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    FORMATTERS.set(key, formatter);
  }
  return formatter.format(value);
}

/** An amount in any currency with two decimals, rounded up: "€ 17,28", "$ 0,99"; below zero "− € 17,28". */
export function formatMoney(value: number | null | undefined, currency: string = 'EUR', locale = LOCALE): string {
  const amount = centUp(value);
  /* As Analyses and the lists write it (signed-eur.ts); in Dutch Intl puts the sign behind the euro: "€ -17,28". */
  if (amount < 0 && locale.startsWith('nl')) return `−\u00a0${format(-amount, MONEY_DECIMALS, currency, locale)}`;
  return format(amount, MONEY_DECIMALS, currency, locale);
}

/** An amount in euro with two decimals, rounded up: "€ 17,28". */
export function formatEur(value: number | null | undefined, locale = LOCALE): string {
  return formatMoney(value, 'EUR', locale);
}

/** An amount without a currency sign, two decimals, rounded up: "17,28" (for input fields and short labels). */
export function formatAmount(value: number | null | undefined, locale = LOCALE): string {
  return format(centUp(value), MONEY_DECIMALS, null, locale);
}

/** @deprecated Use formatEur. Older tiles keep the same cents as their document. */
export function formatWholeEur(value: number | null | undefined, locale = LOCALE): string {
  return formatEur(value, locale);
}

/** Rounds the price to whole cents for a comparison: 3,4205 and 3,43 are the same figure on screen. */
export function sameCents(a: number | null | undefined, b: number | null | undefined): boolean {
  return Math.round(centUp(a) * 100) === Math.round(centUp(b) * 100);
}

/** The difference between two prices as they are shown (each rounded up first), so what stands on screen adds up. */
export function shownDifference(now: number | null | undefined, before: number | null | undefined): number {
  return Math.round((centUp(now) - centUp(before)) * 100) / 100;
}

/** True when a (stored) price has more than whole cents: 0.9564 yes, 2.95 no. */
export function hasSubCents(value: number | null | undefined): boolean {
  const cents = Math.abs(Number(value) || 0) * 100;
  return Math.abs(cents - Math.round(cents)) > 1e-6;
}

/**
 * A unit price on a page for someone outside (partner portal): two decimals rounded up, with "≈ " in front when the
 * stored price has more than whole cents, because quantity x price then is not exactly the line amount beside it.
 */
export function formatOutsideUnit(value: number | null | undefined, currency: string = 'EUR', locale = LOCALE): string {
  return (hasSubCents(value) ? '≈ ' : '') + formatMoney(value, currency, locale);
}

/**
 * A sales price from a cost and a markup %, as the server's Product.costPlusMarkup makes it: exact, then rounded UP
 * to the cent (1.2301 + 0 % → 1.24; an exact 2.50 stays 2.50). toFixed keeps a float speck from adding a cent.
 */
export function costPlusMarkup(costEur: number | null | undefined, markupPct: number | null | undefined): number {
  const cents = Number(((Number(costEur) || 0) * (100 + (Number(markupPct) || 0))).toFixed(6));
  return Math.ceil(cents) / 100;
}

/** Displayed total minus the sum of its separately rounded parts, in euros. */
export function shownRest(total: number | null | undefined, parts: readonly (number | null | undefined)[]): number {
  let cents = Math.round(centUp(total) * 100);
  for (const part of parts) cents -= Math.round(centUp(part) * 100);
  return cents / 100;
}
