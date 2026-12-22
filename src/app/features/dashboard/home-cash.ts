import type { CashForecast, ForecastDay } from '../finance/cash-forecast';

/*
 * The home's Kas headline (spec-home §7.4): the bank today, the lowest point
 * and the first krap period of the same 6-month forecast Analyses shows, or
 * the state that explains why a figure is missing. The phone hero's
 * sparkline comes from here too. Formatting stays in the components.
 *
 * Pure and node-tested: only `import type`; the under-buffer rule is a local
 * copy of cash-view.ts underBuffer.
 */

export type CashHeadlineState = 'loading' | 'computing' | 'ready' | 'partial' | 'no-bank' | 'no-reading';

export interface CashHeadline {
  state: CashHeadlineState;
  /** The bank today; null while unknown (no bank, no reading, nothing loaded yet). */
  startEur: number | null;
  accounts: { key: string; label: string; eur: number | null; ageDays: number | null; stale: boolean }[];
  /** The lowest point with the scenario; `warn` when it is under the buffer or below zero. Null unless 'ready'. */
  lowest: { day: string; eur: number; warn: boolean } | null;
  /** The first krap period; null when there is none, or unless 'ready'. */
  tight: { from: string; to: string; lowestEur: number } | null;
  /** How many krap periods the horizon holds ("nog 1 periode" after the first); 0 unless 'ready'. */
  tightCount: number;
  /** The first forecast day whose balance with the scenario is below zero; null when none, or unless 'ready'. */
  belowZeroFrom: string | null;
  bufferEur: number | null;
  /** The words of "Prognose onvolledig: …" ('partial'), as handed in. */
  warnings: string[];
}

export interface CashHeadlineContext {
  /** The bank could not load (CashData.bankMissing). */
  bankMissing: boolean;
  /** CashData's words plus the home's own failed forecast sources; any of them makes the forecast partial. */
  warnings: readonly string[];
  /** The forecast is being built (the bank is in, the idle callback has not run yet). */
  computing: boolean;
  /** The bank balance known before the forecast (forecastStartEur: the forecast's own start), shown while computing. */
  startEur?: number | null;
}

/** Under the buffer, never in relative mode (copy of cash-view.ts underBuffer). */
function underBuffer(forecast: Pick<CashForecast, 'mode' | 'bufferEur'>, eur: number): boolean {
  return forecast.mode !== 'relative' && eur < forecast.bufferEur;
}

export function cashHeadline(forecast: CashForecast | null, context: CashHeadlineContext): CashHeadline {
  const warnings = [...new Set(context.warnings)];
  const empty: CashHeadline = { state: 'loading', startEur: null, accounts: [], lowest: null, tight: null, tightCount: 0, belowZeroFrom: null,
    bufferEur: null, warnings };
  if (context.bankMissing) return { ...empty, state: 'no-bank' };
  if (!forecast) {
    return context.computing ? { ...empty, state: 'computing', startEur: context.startEur ?? null } : empty;
  }
  const accounts = forecast.startAccounts.map((account) => ({ ...account }));
  if (forecast.mode === 'relative') return { ...empty, state: 'no-reading', accounts };
  const known = { ...empty, startEur: forecast.startEur, accounts, bufferEur: forecast.bufferEur };
  if (warnings.length) return { ...known, state: 'partial' };
  const lowest = forecast.lowestWith;
  const tight = forecast.tightWith[0];
  return {
    ...known, state: 'ready',
    lowest: { day: lowest.day, eur: lowest.eur, warn: lowest.eur < 0 || underBuffer(forecast, lowest.eur) },
    tight: tight ? { from: tight.from, to: tight.to, lowestEur: tight.lowestEur } : null,
    tightCount: forecast.tightWith.length,
    belowZeroFrom: forecast.days.find((day) => day.withEur < 0)?.day ?? null,
  };
}

/** "nog 1 periode", "nog 2 periodes" after the first krap period; null when it is the only one. */
export function moreTightText(tightCount: number): string | null {
  const more = tightCount - 1;
  return more > 0 ? `nog ${more} ${more === 1 ? 'periode' : 'periodes'}` : null;
}

/** How long the home waits for this round's advance schedules before it builds the forecast without them. */
export const SCHEDULES_WAIT_MS = 4000;

/**
 * Whether the home may build the forecast (critique B1): only once this CashData round's advance schedules
 * answered (`schedulesDone` is the round they answered in), or partner financing failed (no schedules can
 * come), or the schedules took longer than SCHEDULES_WAIT_MS (`timedOut` is the round that ran out), so a
 * hung call never leaves "Kasprognose wordt berekend…" on screen. Without the schedules the forecast parks
 * the undated advances on today and shows a wrong lowest point for half a second.
 */
export function forecastGate(input: { partnersFailed: boolean; partnersRound: number; schedulesDone: number; timedOut?: number }): boolean {
  if (input.partnersFailed) return true;
  return input.partnersRound > 0 && (input.schedulesDone === input.partnersRound || input.timedOut === input.partnersRound);
}

/** How long Te doen waits for the Kasprognose after its own sources answered (critique B2). */
export const TASKS_REVEAL_CAP_MS = 1500;

/**
 * Te doen shows once (critique B2): after its own sources answered on the first load, and once the Kas is no
 * longer loading or computing (its krap and VAT rows come from the forecast) and the catalog count answered (the
 * Ook nog "Websiteproducten aanvullen" row: the families, else the products fallback), or TASKS_REVEAL_CAP_MS later.
 */
export function tasksReveal(input: { loading: boolean; cashState: CashHeadlineState; capPassed: boolean; catalogLoading?: boolean }): boolean {
  if (input.loading) return false;
  return input.capPassed || (input.cashState !== 'loading' && input.cashState !== 'computing' && !input.catalogLoading);
}

/** The desk Kas card's two Vooruitblik figures; null where a source behind the figure failed. */
export interface OutlookFigures {
  /** "Te betalen": open costs + container terms due now + 30 days of fixed costs (the equation's three "−" rows); container terms expected in those 30 days are not in it. */
  payEur: number | null;
  /** "Nog te ontvangen": open invoices minus the open credit-note tegoed (klant & partner), and what TICA still pays out. */
  receiveEur: number | null;
}

/** Which sources behind the Vooruitblik failed: the home's costs, purchases and sales (with TICA's settlements), CashData's fixed costs ('vaste kosten'). */
export interface OutlookFailures { costs: boolean; purchases: boolean; recurring: boolean; sales: boolean }

/**
 * "Te betalen" and "Nog te ontvangen" (spec-home D3, amendment D), each
 * only from sources that answered: a figure whose source failed reads
 * "— · Opnieuw" (§6), never a sum without the part that is missing. Null
 * while there is no Vooruitblik yet (no bank).
 */
export function outlookFigures(
  outlook: { openCostsEur: number; containerNowEur: number; upcomingEur: number; openInvoicesEur: number } | null,
  failed: OutlookFailures,
): OutlookFigures | null {
  if (!outlook) return null;
  const pay = Math.round((outlook.openCostsEur + outlook.containerNowEur + outlook.upcomingEur) * 100) / 100;
  return {
    payEur: failed.costs || failed.purchases || failed.recurring ? null : pay,
    receiveEur: failed.sales ? null : outlook.openInvoicesEur,
  };
}

export interface SparkLine {
  /** SVG polyline points, x from 0 to w, y from 0 (top, highest) to h (bottom, lowest). */
  points: string;
  /** Where the buffer line sits; null without a buffer or without days. */
  bufferY: number | null;
  minEur: number;
  maxEur: number;
}

/**
 * The hero's sparkline of the balance with the scenario, scaled into a w×h
 * box. The buffer is part of the scale, so its dashed line always shows.
 */
export function sparkPoints(days: readonly Pick<ForecastDay, 'day' | 'withEur'>[], w: number, h: number, bufferEur: number | null): SparkLine {
  if (!days.length) return { points: '', bufferY: null, minEur: 0, maxEur: 0 };
  const values = days.map((day) => day.withEur);
  const scale = bufferEur === null ? values : [...values, bufferEur];
  const minEur = Math.min(...scale);
  const maxEur = Math.max(...scale);
  const span = maxEur - minEur;
  const round = (value: number): number => Math.round(value * 10) / 10;
  const y = (eur: number): number => round(span === 0 ? h / 2 : h - ((eur - minEur) / span) * h);
  const step = days.length > 1 ? w / (days.length - 1) : 0;
  const points = values.map((eur, index) => `${round(days.length > 1 ? index * step : w / 2)},${y(eur)}`).join(' ');
  return { points, bufferY: bufferEur === null ? null : y(bufferEur), minEur, maxEur };
}
