import type { ErpExplainScreen } from '../../core/api/erp-ai-api';
import type { CompanyCost, Customer, IncomingPaymentRow, PurchaseOrderView, SalesOrderView } from '../../core/api/models';
import type { TicaAnalyticsDay } from '../../core/api/tica-api';
import type { CashForecast } from '../finance/cash-forecast';
import { categoryLabel } from '../finance/cost-categories';
import { costChargeIn, openOf } from '../finance/finance-metrics';
import { incomingMoneyTotals } from '../finance/incoming-money';
import { channelLabel } from '../sales/sales-channels';
import { resultAnalysis, salesAnalysis } from './analysis-metrics';
import { rangeLabel } from './analyses-words';
import { previousWindow } from './erp-question';
import { withTicaResult, withTicaSales } from './tica-analysis';
import type { ResultWithTica, SalesWithTica } from './tica-analysis';

/*
 * "Uitleg met AI" (2026-12-11): the facts one Analyses screen hands to Claude — the totals it shows for its period and
 * the same totals of the period before, the monthly lines, the top 5 names and the splits (channel, category). Whole
 * euros and counts only, no documents, no lines, no addresses; at most 30 KB (the server refuses more). Claude writes
 * at most five bullets and one suggestion from them; nothing is stored or changed. Pure: the page passes what it
 * computed and the data to compute the period before with the same functions.
 */

export interface ExplainParts {
  screen: ErpExplainScreen;
  title: string;
  period: { from: string; to: string } | null;
  facts: Record<string, unknown>;
}

/** The page's raw data, for the period before (the same functions the screen uses). */
export interface ExplainData {
  today: string;
  orders: readonly SalesOrderView[];
  customers: readonly Customer[];
  costs: readonly CompanyCost[];
  purchases: readonly PurchaseOrderView[];
  ticaDays: readonly TicaAnalyticsDay[];
  incoming: readonly IncomingPaymentRow[];
  productName: (productId: number, fallback: string) => string;
  countryName: (code: string | null) => string;
}

const MAX_FACTS = 28_000;
const BASIS_SALES = 'Omzet, brutomarge en offertes excl. btw; gefactureerd, ontvangen, open en vervallen facturen incl. btw. Brutomarge onbekend (null) als een productkost ontbreekt.';
const BASIS_RESULT = 'Alles excl. btw; kosten zonder aftrekbare btw. Marge op goederen = brutomarge plus de Enrosed-kost van wat verkocht is. Resultaat = marge min eigen kosten.';

const eur = (value: number | null | undefined): number | null => value == null || !Number.isFinite(value) ? null : Math.round(value);
const pct = (value: number | null | undefined): number | null => value == null || !Number.isFinite(value) ? null : Math.round(value * 10) / 10;
const window = (from: string, to: string) => ({ van: from, tot: to });

/* ------------------------------------------------------------------ Verkoop */

export function salesExplain(input: {
  data: ExplainData; label: string; from: string | null; to: string | null; now: SalesWithTica; receivedNow: number | null;
  today: { openQuotes: number; openQuotesEur: number; openQuotesMarginEur: number | null; openInvoices: number; openInvoicesEur: number;
    overdue: number; overdueEur: number; avgDaysToPaid: number | null };
}): ExplainParts {
  const { data, from, to, now } = input;
  const before = from && to ? previousWindow(from, to, 'PREVIOUS_PERIOD') : null;
  const then = before ? salesOf(data, before.from, before.to) : null;
  const receivedThen = before ? incomingMoneyTotals(data.incoming, before.from, before.to).receivedEur : null;
  const facts = {
    scherm: 'Verkoop',
    periode: { naam: input.label, ...(from && to ? window(from, to) : { van: null, tot: null }) },
    vorigePeriode: before ? window(before.from, before.to) : null,
    basis: BASIS_SALES,
    nu: salesBlock(now, input.receivedNow),
    vorige: then ? salesBlock(then, receivedThen) : null,
    vandaag: {
      openOffertes: { aantal: input.today.openQuotes, waardeExcl: eur(input.today.openQuotesEur), margeExcl: eur(input.today.openQuotesMarginEur) },
      openFacturen: { aantal: input.today.openInvoices, bedragIncl: eur(input.today.openInvoicesEur) },
      vervallenFacturen: { aantal: input.today.overdue, bedragIncl: eur(input.today.overdueEur) },
      gemiddeldDagenTotBetaling: input.today.avgDaysToPaid,
    },
    omzetPerMaand: monthlyRevenue(now).slice(-24),
    omzetPerMaandVorige: then ? monthlyRevenue(then).slice(-24) : null,
    perKanaal: now.channels.map((row) => ({ kanaal: channelLabel(row.channel), omzetExcl: eur(row.revenueExclEur),
      brutomarge: row.missingCostLines || row.ticaMissingCostLines ? null : eur(row.marginEur), aandeelPct: pct(row.sharePct) })),
    top5Klanten: now.topCustomers.slice(0, 5).map((row) => ({ naam: row.name, omzetExcl: eur(row.revenueExclEur), facturen: row.orderCount })),
    top5KlantenVorige: then?.topCustomers.slice(0, 5).map((row) => ({ naam: row.name, omzetExcl: eur(row.revenueExclEur) })) ?? null,
    top5Producten: now.topProducts.slice(0, 5).map((row) => ({ naam: data.productName(row.productId, row.name), sku: row.sku, goederenExcl: eur(row.calculatedGoodsValueEur), aantal: row.pieces })),
    top5Landen: now.topCountries.slice(0, 5).map((row) => ({ land: data.countryName(row.countryCode), omzetExcl: eur(row.revenueExclEur) })),
  };
  return { screen: 'SALES', title: `Verkoop · ${input.label}`.slice(0, 120), period: from && to ? { from, to } : null, facts: fit(facts) };
}

function salesOf(data: ExplainData, from: string, to: string): SalesWithTica {
  return withTicaSales(salesAnalysis(data.orders, data.customers, { from, to, today: data.today, topLimit: 5 }), data.ticaDays);
}

function salesBlock(s: SalesWithTica, received: number | null) {
  return {
    omzetExcl: eur(s.revenueExclEur), brutomarge: s.missingCostLines ? null : eur(s.marginEur), brutomargePct: s.missingCostLines ? null : pct(s.marginPct),
    regelsZonderKost: s.missingCostLines, gefactureerdIncl: eur(s.invoices.issuedValueEur), facturenMetOmzet: s.invoices.revenueInvoiceCount,
    creditnotas: s.invoices.creditNoteCount, voorschottenIncl: eur(s.invoices.advanceClaimEur), ticaVerkopen: s.ticaTransactions, ticaOmzetExcl: eur(s.ticaRevenueExclEur),
    ontvangenIncl: eur(received), geaccepteerdeOffertes: { aantal: s.accepted.count, waardeExcl: eur(s.accepted.calculatedValueEur) },
    offertes: { aangemaakt: s.funnel.created, verzonden: s.funnel.sent, bekeken: s.funnel.viewed, geaccepteerd: s.funnel.accepted, afgewezen: s.funnel.rejected,
      verlopen: s.funnel.expired, conversiePct: pct(s.funnel.conversionRatePct) },
  };
}

function monthlyRevenue(s: SalesWithTica): { maand: string; omzetExcl: number | null }[] {
  const tica = new Map(s.ticaMonthly.map((row) => [row.month, row.revenueExclEur]));
  const months = [...new Set([...s.monthly.map((row) => row.month), ...tica.keys()])].sort();
  return months.map((month) => ({ maand: month, omzetExcl: eur((s.monthly.find((row) => row.month === month)?.revenueExclEur ?? 0) + (tica.get(month) ?? 0)) }));
}

/* ------------------------------------------------------------------ Resultaat */

export function resultExplain(input: { data: ExplainData; label: string; from: string | null; to: string | null; now: ResultWithTica }): ExplainParts {
  const { data, from, to, now } = input;
  const before = from && to ? previousWindow(from, to, 'PREVIOUS_PERIOD') : null;
  const then = before ? resultOf(data, before.from, before.to) : null;
  const facts = {
    scherm: 'Resultaat',
    periode: { naam: input.label, ...(from && to ? window(from, to) : { van: null, tot: null }) },
    vorigePeriode: before ? window(before.from, before.to) : null,
    basis: BASIS_RESULT,
    nu: resultBlock(now),
    vorige: then ? resultBlock(then) : null,
    perKanaal: now.byChannel.map((row) => {
      const unknown = row.missingCostLines + row.ticaMissingCostLines > 0;
      return { kanaal: channelLabel(row.channel), omzet: eur(row.revenueEur), marge: unknown ? null : eur(row.marginEur), kosten: eur(row.costsEur), resultaat: unknown ? null : eur(row.resultEur) };
    }),
    algemeneKosten: eur(now.generalCostsEur),
    kostenPerCategorie: now.byCategory.slice(0, 8).map((row) => ({ categorie: categoryLabel(row.category), bedrag: eur(row.amountEur), aandeelPct: pct(row.sharePct) })),
    kostenPerCategorieVorige: then?.byCategory.slice(0, 8).map((row) => ({ categorie: categoryLabel(row.category), bedrag: eur(row.amountEur) })) ?? null,
    perMaand: now.monthly.slice(-24).map((row) => ({ maand: row.month, omzet: eur(row.revenueEur), marge: now.missingCostLines ? null : eur(row.marginEur),
      kosten: eur(row.costsEur), resultaat: now.missingCostLines ? null : eur(row.resultEur) })),
  };
  return { screen: 'RESULT', title: `Resultaat · ${input.label}`.slice(0, 120), period: from && to ? { from, to } : null, facts: fit(facts) };
}

function resultOf(data: ExplainData, from: string, to: string): ResultWithTica {
  return withTicaResult(resultAnalysis(data.orders, data.purchases, data.costs, { from, to,
    costCharge: (cost, a, b) => costChargeIn(cost, a, b, data.today), openEur: openOf, today: data.today }), data.ticaDays);
}

function resultBlock(r: ResultWithTica) {
  const unknown = r.missingCostLines > 0;
  return {
    omzet: eur(r.revenueEur), margeOpGoederen: unknown ? null : eur(r.marginEur), margePct: unknown ? null : pct(r.marginPct), waarvanEnrosedKost: eur(r.enrosedEur),
    eigenKosten: eur(r.costsEur), waarvanAfschrijvingen: eur(r.depreciationEur), nogTeBetalenKostenIncl: eur(r.unpaidCostsEur),
    resultaat: unknown ? null : eur(r.resultEur), regelsZonderKost: r.missingCostLines, facturen: r.revenueInvoiceCount, creditnotas: r.creditNoteCount,
    ticaVerkopen: r.ticaTransactions, containersOntvangen: { aantal: r.receivedContainers, externeKost: eur(r.purchasedEur), telt: 'niet in het resultaat' },
  };
}

/* ------------------------------------------------------------------ Overzicht */

/** Overzicht's own rows (the page computed them), this year so far. */
export interface OverviewFigures {
  ytdSales: SalesWithTica;
  ytdResult: ResultWithTica;
  cash: { todayEur: number | null; lowestEur: number | null; lowestDay: string | null; bufferEur: number | null } | null;
  stock: { costValueEur: number; salesValueEur: number; zeroWithoutIncoming: number; runningOut: number } | null;
  purchasing: { toPayEur: number; openContainers: number } | null;
  attention: { key: string; title: string; count: number; value: number | null }[];
}

export function overviewExplain(input: { data: ExplainData; figures: OverviewFigures }): ExplainParts {
  const { data, figures } = input;
  const from = `${data.today.slice(0, 4)}-01-01`, to = data.today;
  const before = previousWindow(from, to, 'PREVIOUS_YEAR');
  const salesThen = salesOf(data, before.from, before.to), resultThen = resultOf(data, before.from, before.to);
  const sales = (s: SalesWithTica) => ({ omzetExcl: eur(s.revenueExclEur), gefactureerdIncl: eur(s.invoices.issuedValueEur), facturenMetOmzet: s.invoices.revenueInvoiceCount,
    ticaVerkopen: s.ticaTransactions });
  const result = (r: ResultWithTica) => ({ margeOpGoederen: r.missingCostLines ? null : eur(r.marginEur), eigenKosten: eur(r.costsEur),
    resultaat: r.missingCostLines ? null : eur(r.resultEur), regelsZonderKost: r.missingCostLines });
  const facts = {
    scherm: 'Overzicht',
    periode: { naam: 'Dit jaar tot vandaag', ...window(from, to) },
    vorigePeriode: { naam: 'Zelfde periode vorig jaar', ...window(before.from, before.to) },
    basis: `${BASIS_SALES} ${BASIS_RESULT}`,
    verkoop: sales(figures.ytdSales), verkoopVorigJaar: sales(salesThen),
    resultaat: result(figures.ytdResult), resultaatVorigJaar: result(resultThen),
    kas: figures.cash ? { opDeBankVandaag: eur(figures.cash.todayEur), laagsteStand: eur(figures.cash.lowestEur), laagsteDag: figures.cash.lowestDay, buffer: eur(figures.cash.bufferEur) } : null,
    voorraad: figures.stock ? { kostwaarde: eur(figures.stock.costValueEur), verkoopwaarde: eur(figures.stock.salesValueEur),
      productenZonderVoorraadEnInkoop: figures.stock.zeroWithoutIncoming, raaktOpBinnen8Weken: figures.stock.runningOut } : null,
    inkoop: figures.purchasing ? { nogTeBetalen: eur(figures.purchasing.toPayEur), containersNietAfgerekend: figures.purchasing.openContainers } : null,
    aandacht: figures.attention.map((row) => ({ wat: row.title, aantal: row.count, bedrag: eur(row.value) })),
    top5Klanten: figures.ytdSales.topCustomers.slice(0, 5).map((row) => ({ naam: row.name, omzetExcl: eur(row.revenueExclEur) })),
    top5Producten: figures.ytdSales.topProducts.slice(0, 5).map((row) => ({ naam: data.productName(row.productId, row.name), goederenExcl: eur(row.calculatedGoodsValueEur) })),
  };
  return { screen: 'OVERVIEW', title: `Overzicht · dit jaar, ${rangeLabel(from, to)}`.slice(0, 120), period: { from, to }, facts: fit(facts) };
}

/* ------------------------------------------------------------------ Kasprognose */

export function cashExplain(forecast: CashForecast, horizonMonths: number): ExplainParts {
  const relative = forecast.mode === 'relative';
  const big = (sign: 1 | -1, count: number) => forecast.items
    .filter((item) => item.date <= forecast.horizonEnd && sign * item.amountEur >= 2500)
    .sort((left, right) => Math.abs(right.amountEur) - Math.abs(left.amountEur)).slice(0, count)
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((item) => ({ dag: item.date, wat: item.title.slice(0, 80), bedrag: eur(item.amountEur), zeker: item.certainty === 'FIXED' }));
  const facts = {
    scherm: 'Kasprognose',
    vandaag: forecast.today, horizonTot: forecast.horizonEnd, horizonMaanden: horizonMonths,
    basis: 'Alle bedragen incl. btw. "Met scenario" telt de verwachte verkoop van voorraad en containers mee; "trager" is dezelfde verkoop 4 weken later.'
      + (relative ? ' Een banksaldo ontbreekt: de bedragen zijn het verschil met vandaag.' : ''),
    opDeBankVandaag: relative ? null : eur(forecast.startEur),
    ontbrekendeRekeningen: forecast.missingAccounts.length ? forecast.missingAccounts : null,
    buffer: eur(forecast.bufferEur),
    laagste: { bedrag: eur(forecast.lowestWith.eur), dag: forecast.lowestWith.day, oorzaken: forecast.lowestWith.causes.slice(0, 3) },
    laagsteZonderScenario: { bedrag: eur(forecast.lowestBase.eur), dag: forecast.lowestBase.day },
    laagsteAlsVerkoopTrager: { bedrag: eur(forecast.lowestSlow.eur), dag: forecast.lowestSlow.day },
    onderNulVanaf: forecast.zeroWith,
    krap: forecast.tightWith.slice(0, 5).map((period) => ({ van: period.from, tot: period.to, laagste: eur(period.lowestEur), oorzaken: period.causes.slice(0, 3) })),
    eindeHorizon: eur(forecast.endWithEur),
    perMaand: forecast.months.filter((month) => !month.past).slice(0, 13).map((month) => ({ maand: month.label, begin: eur(month.beginEur), in: eur(month.inEur),
      uit: eur(month.outEur), eind: eur(month.endEur), laagste: eur(month.lowestEur) })),
    groteBetalingen: big(-1, 10),
    groteOntvangsten: big(1, 6),
    scenario: { verkoopExcl: eur(forecast.scenario.salesExclEur), binnenHorizon: eur(forecast.scenario.inHorizonEur), marge: eur(forecast.scenario.marginEur) },
  };
  return { screen: 'CASH', title: `Kasprognose · tot ${rangeLabel(forecast.horizonEnd, forecast.horizonEnd)}`.slice(0, 120),
    period: { from: forecast.today, to: forecast.horizonEnd }, facts: fit(facts) };
}

/* ------------------------------------------------------------------ size */

/** Keeps the facts under the server's 30 KB: the longest lists lose their oldest or smallest entries first. */
function fit<T extends Record<string, unknown>>(facts: T): T {
  let copy = { ...facts } as Record<string, unknown>;
  for (let guard = 0; guard < 12 && JSON.stringify(copy).length > MAX_FACTS; guard++) {
    const [key, list] = Object.entries(copy).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
      .sort((left, right) => JSON.stringify(right[1]).length - JSON.stringify(left[1]).length)[0] ?? [];
    if (!key || !list?.length) break;
    copy = { ...copy, [key]: list.slice(Math.ceil(list.length / 2)) };
  }
  return copy as T;
}
