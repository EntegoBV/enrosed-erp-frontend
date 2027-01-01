/*
 * A receipt in another currency (2027-01-01): which currencies the form offers, and the euro reference rate of the ECB on
 * the day of the receipt. Rates are written as the ECB quotes them: the units one euro buys (CNY 7,0598 for € 1).
 */

/** The choices of Munt: where he buys and travels first, then the other currencies the ECB quotes. */
export const COST_CURRENCIES: readonly string[] = ['EUR', 'CNY', 'USD', 'HKD', 'GBP', 'CHF', 'TRY', 'JPY', 'PLN', 'CZK', 'DKK', 'SEK', 'NOK', 'HUF', 'RON', 'THB', 'SGD', 'KRW', 'INR',
  'IDR', 'MYR', 'PHP', 'AUD', 'NZD', 'CAD', 'MXN', 'BRL', 'ZAR', 'ILS', 'ISK'];

/** A rate of the ECB and the day it is of (the last working day up to the one asked for). */
export interface EcbRate { currency: string; asked: string; day: string; rate: number }

const known = new Map<string, EcbRate>();

/** The ECB rate of a currency on a day, through Frankfurter as the Markt card; null when it has none or cannot be reached. Only the currency and the day are sent. */
export async function ecbRate(currency: string, day: string, today: string): Promise<EcbRate | null> {
  if (!/^[A-Z]{3}$/.test(currency) || currency === 'EUR' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const key = `${currency}|${day}`, held = known.get(key);
  if (held) return held;
  try {
    const response = await fetch(`https://api.frankfurter.dev/v1/${day >= today ? 'latest' : day}?base=EUR&symbols=${currency}`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = await response.json() as { date?: string; rates?: Record<string, number> };
    const rate = Number(data.rates?.[currency]);
    if (!(rate > 0) || !Number.isFinite(rate) || !data.date) return null;
    const found: EcbRate = { currency, asked: day, day: data.date, rate };
    known.set(key, found);
    return found;
  } catch {
    return null;
  }
}

/** A rate off a receipt reads either way round (7,06 or 0,1416): the way that lies near the ECB's, or null when neither does. */
export function printedRate(printed: number | null | undefined, ecb: number | null | undefined): number | null {
  if (!printed || !(printed > 0) || !ecb || !(ecb > 0)) return null;
  return [printed, 1 / printed].find((rate) => Math.abs(rate / ecb - 1) <= 0.15) ?? null;
}

/** An amount in another currency in euro, to the cent; null without an amount or a rate. */
export function euroAt(amount: number | null | undefined, rate: number | null | undefined): number | null {
  return amount && amount > 0 && rate && rate > 0 ? Math.round(amount / rate * 100) / 100 : null;
}
