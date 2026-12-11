import type { ErpCompare, ErpGroupBy, ErpMetric, ErpQuestionAnswer, ErpQuestionRequest } from '../../core/api/erp-ai-api';
import type { CompanyCost, Customer, IncomingPaymentRow, Product, PurchaseOrderView, SalesOrderView, Supplier } from '../../core/api/models';
import type { TicaAnalyticsDay } from '../../core/api/tica-api';
import type { CashForecast } from '../finance/cash-forecast';
import { eurWhole } from '../finance/cash-format';
import { COST_CATEGORIES, categoryLabel } from '../finance/cost-categories';
import { costChargeIn, openOf } from '../finance/finance-metrics';
import { incomingMoneyTotals, isOffsetRow, paymentLocalDay, uniqueIncomingPayments } from '../finance/incoming-money';
import { channelCode, channelLabel } from '../sales/sales-channels';
import { missingCostRows, openPipelineQuotes, resultAnalysis, resultCostRows, salesAnalysis, salesDocumentRows, salesLineRows } from './analysis-metrics';
import type { InventoryAnalysis, ResultCostRow, SalesDocumentRow, SalesLineRow } from './analysis-metrics';
import { monthLabel, plural, rangeLabel, weekdayDayMonth } from './analyses-words';
import type { DrillRow, DrillView } from './drill-model';
import { costsView } from './drill-result';
import { invoicedView, marginViews, openInvoicesView, openQuotesView, overdueView, revenueViews, ticaMonthRows } from './drill-sales';
import { withTicaResult } from './tica-analysis';

/*
 * "Vraag het je cijfers" (2026-12-11): Claude turned a Dutch question into a structured query (ErpQuestionAnswer);
 * this file answers it with the figures the Analyses page already holds, through the screens' own functions
 * (salesAnalysis, salesDocumentRows, salesLineRows, resultAnalysis, resultCostRows, the cash forecast, the inventory
 * snapshot). Every metric means what its screen means: Omzet and Brutomarge as Verkoop (excl. btw, TICA included where
 * it can be), Eigen kosten and Resultaat as Resultaat, Gefactureerd / Open / Vervallen incl. btw as Verkoop's tiles,
 * Kostwaarde as Voorraad, the bank and its lowest point as Kasprognose. A combination no screen computes is refused
 * calmly ("Dat kan ik nog niet uitrekenen"), never guessed. Pure: no Angular, today comes in.
 */

export type FigureUnit = '€' | '%' | 'stuks' | 'aantal';
export interface FamilyName { id: number; name: string }

/** What the page holds when the answer is computed. */
export interface QuestionData {
  today: string;
  orders: readonly SalesOrderView[];
  customers: readonly Customer[];
  products: readonly Product[];
  families: readonly FamilyName[];
  costs: readonly CompanyCost[];
  purchases: readonly PurchaseOrderView[];
  ticaDays: readonly TicaAnalyticsDay[];
  incoming: readonly IncomingPaymentRow[];
  inventory: InventoryAnalysis;
  /** null while the forecast builds (or the bank failed: cashMissing). */
  forecast: CashForecast | null;
  cashMissing: boolean;
  /** The page's failed sources ('verkoop', 'kosten', …): their figures are unknown. */
  failed: readonly string[];
  /** "1.500 displays": a count in a product's own sales unit. */
  unitText: (productId: number, count: number) => string;
  countryName: (code: string | null) => string;
}

export interface AnswerRow { key: string; label: string; value: number | null; share: number | null; sub: string | null }
export interface AnswerMonth { month: string; label: string; value: number }

export interface QuestionResult {
  kind: 'answer' | 'refused' | 'waiting';
  title: string;
  /** What the ERP counted: "Omzet excl. btw · 1 jan – 11 dec 2026 · Verhoeven". */
  scope: string;
  figure: { value: number | null; unit: FigureUnit; sub: string | null } | null;
  compare: { label: string; value: number | null; delta: string | null } | null;
  rowsTitle: string | null;
  rows: AnswerRow[];
  /** Groups past the limit. */
  moreRows: number;
  months: AnswerMonth[];
  /** "Hoogste: nov 2026 · € 12.345" under the month bars. */
  peak: string | null;
  notes: string[];
  drill: DrillView[] | null;
  link: { label: string; path: string } | null;
}

/* ------------------------------------------------------------------ the request's name lists */

const MAX_CUSTOMERS = 600, MAX_PRODUCTS = 400, MAX_NAMES = 100, NAME_CHARS = 120;

/** The question and the name lists the AI may pick from (spec: only these leave the ERP with the question). */
export function questionRequest(question: string, today: string, lists: {
  customers: readonly Customer[]; products: readonly Product[]; families: readonly FamilyName[];
  suppliers: readonly Supplier[]; costs: readonly CompanyCost[];
}): ErpQuestionRequest {
  const unique = (names: readonly (string | null | undefined)[], max: number): string[] =>
    [...new Set(names.map((name) => (name ?? '').trim().slice(0, NAME_CHARS)).filter(Boolean))].slice(0, max);
  /* Active, sellable products first, so the cap never drops one he sells. */
  const products = [...lists.products].filter((product) => !!product.sku?.trim())
    .sort((left, right) => Number(right.active && !right.demo) - Number(left.active && !left.demo));
  const categories = [...COST_CATEGORIES.map((category) => category.code), ...lists.costs.map((cost) => (cost.category ?? '').trim().toUpperCase()), 'AFSCHRIJVINGEN'];
  return {
    question: question.trim().slice(0, 300),
    today,
    customers: unique([...lists.customers.map((customer) => customer.company)].sort((a, b) => a.localeCompare(b, 'nl')), MAX_CUSTOMERS),
    products: unique(products.map((product) => `${product.sku!.trim()} · ${product.name}${product.colour ? ` (${product.colour})` : ''}`), MAX_PRODUCTS),
    families: unique(lists.families.map((family) => family.name), MAX_NAMES),
    suppliers: unique(lists.suppliers.map((supplier) => supplier.name), MAX_NAMES),
    costCategories: unique(categories, MAX_NAMES),
  };
}

/* ------------------------------------------------------------------ words */

interface MetricInfo { label: string; unit: FigureUnit; basis: string; kind: 'period' | 'snapshot' | 'stock' | 'cash' }
const METRICS: Record<ErpMetric, MetricInfo> = {
  REVENUE: { label: 'Omzet', unit: '€', basis: 'excl. btw', kind: 'period' },
  MARGIN: { label: 'Brutomarge', unit: '€', basis: 'excl. btw', kind: 'period' },
  MARGIN_PCT: { label: 'Brutomarge', unit: '%', basis: 'op goederen', kind: 'period' },
  COSTS: { label: 'Eigen kosten', unit: '€', basis: 'zonder aftrekbare btw', kind: 'period' },
  RESULT: { label: 'Resultaat', unit: '€', basis: 'excl. btw', kind: 'period' },
  INVOICED: { label: 'Gefactureerd', unit: '€', basis: 'incl. btw', kind: 'period' },
  RECEIVED: { label: 'Ontvangen', unit: '€', basis: 'incl. btw', kind: 'period' },
  OPEN_RECEIVABLES: { label: 'Open facturen', unit: '€', basis: 'incl. btw', kind: 'snapshot' },
  OVERDUE: { label: 'Vervallen facturen', unit: '€', basis: 'incl. btw', kind: 'snapshot' },
  OPEN_QUOTES: { label: 'Open offertes', unit: '€', basis: 'excl. btw', kind: 'snapshot' },
  PIECES: { label: 'Verkocht', unit: 'stuks', basis: 'in de verkoopeenheid', kind: 'period' },
  INVOICE_COUNT: { label: 'Facturen', unit: 'aantal', basis: 'met omzet', kind: 'period' },
  STOCK_VALUE: { label: 'Kostwaarde voorraad', unit: '€', basis: 'excl. btw', kind: 'stock' },
  BANK_BALANCE: { label: 'Op de bank', unit: '€', basis: 'vandaag', kind: 'cash' },
  CASH_LOWEST: { label: 'Laagste stand', unit: '€', basis: 'kasprognose', kind: 'cash' },
};
const GROUP_WORDS: Record<ErpGroupBy, string> = {
  NONE: '', MONTH: 'per maand', CUSTOMER: 'per klant', PRODUCT: 'per product', FAMILY: 'per reeks', CHANNEL: 'per kanaal',
  COUNTRY: 'per land', COST_CATEGORY: 'per categorie',
};
const ROW_TITLES: Partial<Record<ErpGroupBy, string>> = {
  CUSTOMER: 'Per klant', PRODUCT: 'Per product', FAMILY: 'Per reeks', CHANNEL: 'Per kanaal', COUNTRY: 'Per land', COST_CATEGORY: 'Per categorie',
};
const CANNOT = 'Dat kan ik nog niet uitrekenen';
const MONTH_CAP = 36;

const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const isoDay = (value: string | null | undefined): string | null => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
const norm = (text: string | null | undefined): string => (text ?? '').normalize('NFKC').trim().toLocaleLowerCase('nl').replace(/\s+/g, ' ');

/* ------------------------------------------------------------------ dates */

interface Window { from: string; to: string }

const utc = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const isoOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const addDays = (day: string, days: number): string => isoOf(utc(day) + days * 86_400_000);
const lastDay = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();
const isMonthEnd = (day: string): boolean => Number(day.slice(8, 10)) === lastDay(Number(day.slice(0, 4)), Number(day.slice(5, 7)));
function addMonths(day: string, months: number, toEnd = false): string {
  const total = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + months;
  const year = Math.floor(total / 12), month = total - year * 12 + 1;
  const date = toEnd ? lastDay(year, month) : Math.min(Number(day.slice(8, 10)), lastDay(year, month));
  return `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
}

/**
 * The window before: the same span a year earlier, or the period right before it. A window that starts on the 1st
 * moves by whole months (November → October, 1 jan – 11 dec → 1 jan – 11 dec of last year, this month so far → the
 * same days of last month); any other window by its number of days.
 */
export function previousWindow(from: string, to: string, compare: Exclude<ErpCompare, 'NONE'>): Window {
  if (compare === 'PREVIOUS_YEAR') return { from: addMonths(from, -12), to: addMonths(to, -12, isMonthEnd(to)) };
  if (from.slice(8, 10) === '01') {
    const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
    return { from: addMonths(from, -months), to: addMonths(to, -months, isMonthEnd(to)) };
  }
  const days = Math.round((utc(to) - utc(from)) / 86_400_000) + 1;
  const end = addDays(from, -1);
  return { from: addDays(end, -(days - 1)), to: end };
}

/** The months of a window, oldest first (at most MONTH_CAP: the newest). */
function monthsOf(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const last = to.slice(0, 7);
  for (let guard = 0; guard < 600; guard++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    months.push(key);
    if (key >= last) break;
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return months.slice(-MONTH_CAP);
}

/* ------------------------------------------------------------------ filters */

interface Filters {
  customerIds: Set<number | null> | null;
  productIds: Set<number> | null;
  channels: Set<string> | null;
  countries: Set<string> | null;
  categories: Set<string> | null;
  /** The names as the scope line says them. */
  words: string[];
  /** Names the ERP did not find (the AI's lists are older than the data, or a name is shared). */
  missing: string[];
}

function filtersOf(answer: ErpQuestionAnswer, data: QuestionData): Filters {
  const words: string[] = [], missing: string[] = [];
  let customerIds: Set<number | null> | null = null;
  if (answer.customers?.length) {
    customerIds = new Set();
    for (const name of answer.customers) {
      const found = data.customers.filter((customer) => customer.id !== null && norm(customer.company) === norm(name));
      if (!found.length) missing.push(name);
      for (const customer of found) customerIds.add(customer.id);
      words.push(found[0]?.company ?? name);
    }
  }
  let productIds: Set<number> | null = null;
  if (answer.products?.length || answer.families?.length) {
    productIds = new Set();
    for (const sku of answer.products ?? []) {
      const found = data.products.filter((product) => product.id !== null && norm(product.sku) === norm(sku));
      if (!found.length) missing.push(sku);
      for (const product of found) productIds.add(product.id!);
      words.push(found[0] ? productName(found[0]) : sku);
    }
    for (const name of answer.families ?? []) {
      const family = data.families.find((candidate) => norm(candidate.name) === norm(name));
      if (!family) { missing.push(name); continue; }
      for (const product of data.products) if (product.id !== null && product.familyId === family.id) productIds.add(product.id);
      words.push(family.name);
    }
  }
  const channels = answer.channels?.length ? new Set(answer.channels.map((code) => channelCode(code))) : null;
  for (const code of channels ?? []) words.push(channelLabel(code));
  const countries = answer.countries?.length ? new Set(answer.countries.map((code) => code.trim().toUpperCase())) : null;
  for (const code of countries ?? []) words.push(data.countryName(code));
  const categories = answer.costCategories?.length ? new Set(answer.costCategories.map((code) => code.trim().toUpperCase())) : null;
  for (const code of categories ?? []) words.push(categoryLabel(code));
  return { customerIds, productIds, channels, countries, categories, words, missing };
}

function productName(product: Pick<Product, 'name' | 'colour'>): string {
  return product.colour ? `${product.name} · ${product.colour}` : product.name;
}

/** Why a metric cannot be split or filtered this way (no screen computes it); null when it can. */
function refusalOf(metric: ErpMetric, groupBy: ErpGroupBy, f: Filters): string | null {
  const perDoc = !!f.customerIds || !!f.countries, perLine = !!f.productIds || groupBy === 'PRODUCT' || groupBy === 'FAMILY';
  const costSide = !!f.categories || groupBy === 'COST_CATEGORY';
  switch (metric) {
    case 'REVENUE': case 'PIECES': case 'INVOICE_COUNT':
      return costSide ? 'Verkoop heeft geen kostcategorie.' : null;
    case 'MARGIN': case 'MARGIN_PCT':
      if (perLine) return 'De marge per product of reeks staat nog op geen enkel scherm.';
      return costSide ? 'Verkoop heeft geen kostcategorie.' : null;
    case 'INVOICED': case 'OPEN_RECEIVABLES': case 'OVERDUE': case 'OPEN_QUOTES':
      if (perLine) return 'Facturen en offertes tellen per document, niet per product.';
      return costSide ? 'Facturen en offertes hebben geen kostcategorie.' : null;
    case 'RECEIVED':
      if (perLine) return 'Ontvangsten tellen per factuur, niet per product.';
      return costSide ? 'Ontvangsten hebben geen kostcategorie.' : null;
    case 'COSTS':
      return perDoc || perLine || groupBy === 'CUSTOMER' || groupBy === 'COUNTRY' ? 'Kosten horen niet bij een klant, product of land.' : null;
    case 'RESULT':
      if (perDoc || perLine || costSide || groupBy === 'CUSTOMER' || groupBy === 'COUNTRY') return 'Het resultaat rekent de ERP per kanaal of per maand, niet per klant, product of kostcategorie.';
      return f.channels && groupBy === 'MONTH' ? 'Het resultaat per maand van één kanaal rekent de ERP nog niet uit.' : null;
    case 'STOCK_VALUE':
      if (perDoc || costSide || f.channels) return 'De voorraad hoort niet bij een klant, kanaal of land.';
      return groupBy === 'NONE' || groupBy === 'PRODUCT' || groupBy === 'FAMILY' ? null : 'De voorraad is een stand van vandaag: per product of per reeks kan, per maand niet.';
    case 'BANK_BALANCE': case 'CASH_LOWEST':
      if (perDoc || f.productIds || f.channels || f.categories) return 'De kasprognose rekent voor het hele bedrijf.';
      return groupBy === 'NONE' || (metric === 'CASH_LOWEST' && groupBy === 'MONTH') ? null : 'Dit kan de kasprognose niet opsplitsen.';
  }
}

/* ------------------------------------------------------------------ the answer */

interface Computed {
  figure: number | null;
  figureSub?: string | null;
  rows?: AnswerRow[];
  months?: AnswerMonth[];
  notes?: string[];
  drill?: DrillView[] | null;
  /** Lines without a product cost (the margin then reads "—"). */
  missing?: number;
}

interface Ctx {
  answer: ErpQuestionAnswer;
  data: QuestionData;
  metric: ErpMetric;
  groupBy: ErpGroupBy;
  f: Filters;
  /** The scope line of the drill-downs. */
  period: string;
  withDrill: boolean;
}

export function answerQuestion(answer: ErpQuestionAnswer, data: QuestionData): QuestionResult {
  const title = (answer.title ?? '').trim();
  if (!answer.understood || !answer.metric || !METRICS[answer.metric]) {
    return blank('refused', 'Die vraag begreep ik niet', '', title ? [title] : ['Probeer het anders te vragen, bijvoorbeeld "Omzet per maand dit jaar".']);
  }
  const metric = answer.metric, info = METRICS[metric];
  const groupBy: ErpGroupBy = answer.groupBy && GROUP_WORDS[answer.groupBy] !== undefined ? answer.groupBy : 'NONE';
  const f = filtersOf(answer, data);
  const window = windowOf(answer, data.today, info.kind);
  const scope = scopeLine(info, groupBy, window, f, metric, data.today);
  const reason = refusalOf(metric, groupBy, f);
  if (reason) return blank('refused', CANNOT, scope, [reason]);
  const down = downOf(metric, f, data);
  if (down) return blank('refused', 'Die cijfers zijn er nu niet', scope, [down]);
  if ((f.customerIds && !f.customerIds.size) || (f.productIds && !f.productIds.size)) {
    return blank('refused', 'Niet gevonden', scope, [f.missing.length ? `${f.missing.join(', ')} vond ik niet in de ERP.` : 'Geen producten in die reeks.']);
  }
  if (info.kind === 'cash' && !data.forecast) {
    return data.cashMissing ? blank('refused', 'Die cijfers zijn er nu niet', scope, ['Het banksaldo kon niet laden.'])
      : blank('waiting', title || info.label, scope, []);
  }

  const ctx: Ctx = { answer, data, metric, groupBy, f, period: periodWords(window, info, data.today), withDrill: true };
  const result = compute(ctx, window);
  const limit = Math.max(1, Math.min(50, Math.round(answer.limit ?? 10)));
  const ordered = sortRows(result.rows ?? [], answer.sort === 'ASC' ? 'ASC' : 'DESC');
  const notes = [...(result.notes ?? [])];
  if (f.missing.length) notes.push(`Niet gevonden: ${f.missing.join(', ')}.`);
  const months = result.months ?? [];
  return {
    kind: 'answer', title: title || info.label, scope,
    figure: { value: result.figure, unit: info.unit, sub: result.figureSub ?? null },
    compare: compareOf(ctx, window, result),
    rowsTitle: ordered.length ? (ROW_TITLES[groupBy] ?? (metric === 'BANK_BALANCE' ? 'Per rekening' : null)) : null,
    rows: ordered.slice(0, limit), moreRows: Math.max(0, ordered.length - limit),
    months, peak: peakOf(months, info.unit, answer.sort === 'ASC'),
    notes, drill: result.drill?.length ? result.drill : null,
    link: info.kind === 'cash' ? { label: 'Kasprognose ›', path: '/analyses/cash' } : null,
  };
}

function blank(kind: QuestionResult['kind'], title: string, scope: string, notes: string[]): QuestionResult {
  return { kind, title, scope, figure: null, compare: null, rowsTitle: null, rows: [], moreRows: 0, months: [], peak: null, notes, drill: null, link: null };
}

/** The window a metric counts: a period metric this year by default; a snapshot all years unless the question named one. */
function windowOf(answer: ErpQuestionAnswer, today: string, kind: MetricInfo['kind']): Window | null {
  let from = isoDay(answer.from), to = isoDay(answer.to);
  if (kind === 'stock' || (kind === 'cash' && !from && !to)) return null;
  if (!from && !to) return kind === 'period' ? { from: `${today.slice(0, 4)}-01-01`, to: today } : null;
  if (from && !to) to = from <= today ? today : `${from.slice(0, 4)}-12-31`;
  if (!from && to) from = `${to.slice(0, 4)}-01-01`;
  return from! <= to! ? { from: from!, to: to! } : { from: to!, to: from! };
}

function periodWords(window: Window | null, info: MetricInfo, today: string): string {
  if (info.kind === 'stock') return `Vandaag, ${weekdayDayMonth(today)}`;
  if (!window) return info.kind === 'cash' ? 'Kasprognose' : 'Vandaag · alle jaren';
  return info.kind === 'snapshot' ? `Vandaag · ${rangeLabel(window.from, window.to)}` : rangeLabel(window.from, window.to);
}

function scopeLine(info: MetricInfo, groupBy: ErpGroupBy, window: Window | null, f: Filters, metric: ErpMetric, today: string): string {
  const label = metric === 'MARGIN_PCT' ? 'Brutomarge in %' : info.label;
  const basis = info.kind === 'cash' || metric === 'MARGIN_PCT' ? '' : ` ${info.basis}`;
  const words = f.words.length > 3 ? [...f.words.slice(0, 3), `+${f.words.length - 3}`] : f.words;
  return [`${label}${basis}`, periodWords(window, info, today), GROUP_WORDS[groupBy], ...words].filter(Boolean).join(' · ');
}

/** A source the metric reads did not load: the screen would show "—", so does the answer. */
function downOf(metric: ErpMetric, f: Filters, data: QuestionData): string | null {
  const failed = (label: string) => data.failed.includes(label);
  const sales = ['REVENUE', 'MARGIN', 'MARGIN_PCT', 'INVOICED', 'OPEN_RECEIVABLES', 'OVERDUE', 'OPEN_QUOTES', 'PIECES', 'INVOICE_COUNT', 'RESULT'].includes(metric);
  if (sales && failed('verkoop')) return 'De verkoopdocumenten konden niet laden. Probeer Vernieuwen.';
  if ((metric === 'COSTS' || metric === 'RESULT') && failed('kosten')) return 'De kosten konden niet laden. Probeer Vernieuwen.';
  if (metric === 'RECEIVED' && failed('inkomende betalingen')) return 'De ontvangsten konden niet laden. Probeer Vernieuwen.';
  if (metric === 'STOCK_VALUE' && failed('voorraad')) return 'De voorraad kon niet laden. Probeer Vernieuwen.';
  if (f.customerIds && failed('klanten')) return 'De klanten konden niet laden. Probeer Vernieuwen.';
  return null;
}

function compute(ctx: Ctx, window: Window | null): Computed {
  switch (ctx.metric) {
    case 'COSTS': return costsOf(ctx, window!);
    case 'RESULT': return resultOf(ctx, window!);
    case 'RECEIVED': return receivedOf(ctx, window!);
    case 'STOCK_VALUE': return stockOf(ctx);
    case 'BANK_BALANCE': return bankOf(ctx);
    case 'CASH_LOWEST': return lowestOf(ctx, window);
    default: return ctx.f.productIds || ctx.groupBy === 'PRODUCT' || ctx.groupBy === 'FAMILY' ? linesOf(ctx, window) : documentsOf(ctx, window);
  }
}

/** "vorig jaar (1 jan – 11 dec 2025): € 84.120 · +12 %", for the metrics of a period. */
function compareOf(ctx: Ctx, window: Window | null, now: Computed): QuestionResult['compare'] {
  const mode = ctx.answer.compare;
  if (!mode || mode === 'NONE' || !window || METRICS[ctx.metric].kind !== 'period') return null;
  const before = previousWindow(window.from, window.to, mode);
  const then = compute({ ...ctx, groupBy: 'NONE', withDrill: false }, before);
  const label = `${mode === 'PREVIOUS_YEAR' ? 'vorig jaar' : 'vorige periode'} · ${rangeLabel(before.from, before.to)}`;
  let delta: string | null = null;
  if (now.figure !== null && then.figure !== null) {
    if (ctx.metric === 'MARGIN_PCT') delta = `${signed(now.figure - then.figure, 1)} pt`;
    else if (then.figure !== 0) delta = `${signed((now.figure - then.figure) / Math.abs(then.figure) * 100, 0)} %`;
  }
  return { label, value: then.figure, delta };
}

function signed(value: number, decimals: number): string {
  const text = Math.abs(value).toLocaleString('nl-BE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return Number(text.replace(/\./g, '').replace(',', '.')) === 0 ? text : `${value > 0 ? '+' : '−'} ${text}`;
}

function sortRows(rows: readonly AnswerRow[], dir: 'ASC' | 'DESC'): AnswerRow[] {
  return [...rows].sort((left, right) => {
    if (left.value === null || right.value === null) return left.value === null ? (right.value === null ? 0 : 1) : -1;
    return dir === 'ASC' ? left.value - right.value : right.value - left.value;
  });
}

function peakOf(months: readonly AnswerMonth[], unit: FigureUnit, lowest: boolean): string | null {
  if (months.length < 2) return null;
  const pick = months.reduce((best, month) => (lowest ? month.value < best.value : month.value > best.value) ? month : best, months[0]);
  return `${lowest ? 'Laagste' : 'Hoogste'}: ${pick.label} · ${valueText(pick.value, unit)}`;
}

/** The figure in words, as the card writes it. */
export function valueText(value: number | null, unit: FigureUnit, cents = false): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (unit === '€') return cents ? eurCents(value) : eurWhole(value);
  if (unit === '%') return `${value.toLocaleString('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
  const count = Math.round(value).toLocaleString('nl-BE').replace('-', '−');
  return unit === 'stuks' ? `${count} st` : count;
}

function eurCents(value: number): string {
  const text = `€ ${Math.abs(value).toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return value < 0 && Math.abs(value) >= 0.005 ? `− ${text}` : text;
}

/** Shares of a list that only adds (no negative row, a positive total). */
function withShares(rows: AnswerRow[]): AnswerRow[] {
  const total = rows.reduce((sum, row) => sum + (row.value ?? 0), 0);
  if (!(total > 0) || rows.some((row) => (row.value ?? 0) < 0)) return rows;
  return rows.map((row) => ({ ...row, share: row.value === null ? null : Math.round(row.value / total * 1000) / 10 }));
}

/* ------------------------------------------------------------------ sales documents (Verkoop's rules) */

/** An issued invoice or credit note, or a quote: does it pass the document filters (customer, channel, country)? */
function docOrders(ctx: Ctx): SalesOrderView[] {
  const { customerIds, channels, countries } = ctx.f;
  return ctx.data.orders.filter((view) => (!customerIds || customerIds.has(view.order.customerId))
    && (!channels || channels.has(channelCode(view.order.salesChannel)))
    && (!countries || countries.has((view.order.countryCode ?? '').toUpperCase())));
}

/** TICA counts in Omzet, Brutomarge and Verkocht unless the question narrows to a customer, product or country, or to other channels. */
function ticaDaysOf(ctx: Ctx, window: Window | null): TicaAnalyticsDay[] {
  const { customerIds, countries, productIds, channels } = ctx.f;
  if (!window || customerIds || countries || productIds || (channels && !channels.has('TICA'))) return [];
  if (!['REVENUE', 'MARGIN', 'MARGIN_PCT', 'PIECES'].includes(ctx.metric) || ctx.data.failed.includes('TICA verkopen')) return [];
  return ctx.data.ticaDays.filter((day) => day.date >= window.from && day.date <= window.to);
}

interface Bucket { key: string; label: string; sub: string | null; value: number; revenue: number; margin: number; missing: number; docs: Set<number> }

function documentsOf(ctx: Ctx, window: Window | null): Computed {
  const { data, metric, groupBy } = ctx;
  const orders = docOrders(ctx);
  const docs = salesDocumentRows(orders, data.customers, { from: window?.from ?? null, to: window?.to ?? null, today: data.today });
  const openIds = metric === 'OPEN_QUOTES' ? new Set(openPipelineQuotes(orders).map((view) => view.order.id)) : null;
  const counted = docs.filter((doc) => docCounts(metric, doc, openIds));
  const tica = ticaDaysOf(ctx, window);
  const buckets = new Map<string, Bucket>();
  const bucket = (key: string, label: string, sub: string | null = null): Bucket => {
    const found = buckets.get(key) ?? { key, label, sub, value: 0, revenue: 0, margin: 0, missing: 0, docs: new Set<number>() };
    buckets.set(key, found);
    return found;
  };
  const total = bucket('total', 'Totaal');
  for (const doc of counted) {
    for (const target of groupBy === 'NONE' ? [total] : [total, docBucket(ctx, doc, bucket)]) add(target, docValue(metric, doc), doc.revenueExclEur, doc.profitEur, doc.missingCostSkus.length);
  }
  for (const day of tica) {
    const target = groupBy === 'MONTH' ? bucket(day.date.slice(0, 7), monthLabel(day.date.slice(0, 7)))
      : groupBy === 'CHANNEL' ? bucket('TICA', channelLabel('TICA')) : bucket('tica', 'TICA-verkopen', 'zonder klant of land');
    const margin = day.revenueExcl - day.goodsCostEur;
    const value = metric === 'PIECES' ? day.quantity : metric === 'MARGIN' ? margin : day.revenueExcl;
    add(total, value, day.revenueExcl, margin, day.missingCostLines);
    if (groupBy !== 'NONE') add(target, value, day.revenueExcl, margin, day.missingCostLines);
  }
  buckets.delete('total');
  const figure = valueOf(metric, total);
  const notes: string[] = [];
  if (total.missing && (metric === 'MARGIN' || metric === 'MARGIN_PCT')) notes.push(`Marge onbekend: ${plural(total.missing, 'regel', 'regels')} zonder kost.`);
  if (metric === 'INVOICE_COUNT' && tica.length === 0 && !ctx.f.customerIds && !ctx.f.countries && ctx.data.ticaDays.some((day) => !!window && day.date >= window.from && day.date <= window.to && day.transactionCount > 0)) {
    notes.push('TICA-verkopen zijn geen facturen en tellen hier niet.');
  }
  if (ctx.data.failed.includes('TICA verkopen') && ['REVENUE', 'MARGIN', 'MARGIN_PCT', 'PIECES'].includes(metric)) notes.push('Zonder TICA: die verkopen konden niet laden.');
  let rows: AnswerRow[] = [], months: AnswerMonth[] = [];
  if (groupBy === 'MONTH') {
    const keys = window ? monthsOf(window.from, window.to > data.today && window.from <= data.today ? data.today : window.to)
      : monthsOf([...buckets.keys()].sort()[0] ?? data.today, [...buckets.keys()].sort().at(-1) ?? data.today);
    months = keys.map((month) => ({ month, label: monthLabel(month), value: buckets.has(month) ? valueOf(metric, buckets.get(month)!) ?? 0 : 0 }));
    if (total.missing && (metric === 'MARGIN' || metric === 'MARGIN_PCT')) months = [];
  } else if (groupBy !== 'NONE') {
    rows = [...buckets.values()].map((row) => ({ key: row.key, label: row.label, value: valueOf(metric, row), share: null,
      sub: row.missing && (metric === 'MARGIN' || metric === 'MARGIN_PCT') ? 'kost ontbreekt' : row.sub }));
    if (metric !== 'MARGIN_PCT') rows = withShares(rows);
  }
  return { figure, figureSub: figureSubOf(metric, total, tica.length > 0), rows, months, notes, missing: total.missing,
    drill: ctx.withDrill ? documentDrill(ctx, window, orders, docs, counted, tica, total) : null };
}

function docCounts(metric: ErpMetric, doc: SalesDocumentRow, openIds: Set<number> | null): boolean {
  switch (metric) {
    case 'REVENUE': case 'MARGIN': case 'MARGIN_PCT': case 'PIECES': return doc.kind !== 'OFFERTE' && !doc.advance;
    case 'INVOICED': return doc.kind !== 'OFFERTE';
    case 'INVOICE_COUNT': return doc.kind === 'FACTUUR' && doc.revenueExclEur !== 0;
    case 'OPEN_RECEIVABLES': return doc.kind === 'FACTUUR' && doc.outstandingEur > 0;
    case 'OVERDUE': return doc.overdueDays !== null;
    case 'OPEN_QUOTES': return !!openIds?.has(doc.id);
    default: return false;
  }
}

function docValue(metric: ErpMetric, doc: SalesDocumentRow): number {
  switch (metric) {
    case 'REVENUE': return doc.revenueExclEur;
    case 'MARGIN': return doc.profitEur;
    case 'INVOICED': return doc.claimInclEur;
    case 'PIECES': return doc.pieces;
    case 'INVOICE_COUNT': return 1;
    case 'OPEN_RECEIVABLES': case 'OVERDUE': return doc.outstandingEur;
    case 'OPEN_QUOTES': return doc.quoteValueExclEur;
    default: return 0;
  }
}

function docBucket(ctx: Ctx, doc: SalesDocumentRow, bucket: (key: string, label: string, sub?: string | null) => Bucket): Bucket {
  switch (ctx.groupBy) {
    case 'MONTH': return bucket(doc.orderDate.slice(0, 7), monthLabel(doc.orderDate.slice(0, 7)));
    case 'CUSTOMER': return bucket(`c${doc.customerId ?? 'none'}`, doc.customerName);
    case 'CHANNEL': return bucket(doc.channel, channelLabel(doc.channel));
    case 'COUNTRY': return bucket(`l${doc.countryCode ?? 'none'}`, ctx.data.countryName(doc.countryCode));
    default: return bucket('total', 'Totaal');
  }
}

function add(target: Bucket, value: number, revenue: number, margin: number, missing: number): void {
  target.value = money(target.value + value);
  target.revenue = money(target.revenue + revenue);
  target.margin = money(target.margin + margin);
  target.missing += missing;
}

/** Brutomarge reads "—" while a line has no cost (Verkoop's rule); the percentage is the margin on the omzet. */
function valueOf(metric: ErpMetric, row: Bucket): number | null {
  if (metric === 'MARGIN') return row.missing ? null : row.value;
  if (metric === 'MARGIN_PCT') return row.missing || !(row.revenue > 0) ? null : Math.round(row.margin / row.revenue * 1000) / 10;
  return row.value;
}

function figureSubOf(metric: ErpMetric, total: Bucket, tica: boolean): string | null {
  if (metric === 'MARGIN_PCT' && !total.missing) return `marge ${eurWhole(total.margin)} op ${eurWhole(total.revenue)}`;
  if (metric === 'MARGIN' && !total.missing && total.revenue > 0) return `${(Math.round(total.margin / total.revenue * 1000) / 10).toLocaleString('nl-BE')} % van de omzet`;
  if (tica && (metric === 'REVENUE' || metric === 'PIECES')) return 'met TICA';
  return null;
}

/** The Verkoop drill-down that fits the metric (the rows add up to the answer), else the documents behind it. */
function documentDrill(ctx: Ctx, window: Window | null, orders: readonly SalesOrderView[], docs: readonly SalesDocumentRow[],
  counted: readonly SalesDocumentRow[], tica: readonly TicaAnalyticsDay[], total: Bucket): DrillView[] | null {
  const drillCtx = { period: ctx.period, channelName: channelLabel };
  const to = window?.to ?? null;
  const months = window && tica.length ? ticaMonthRows(tica, window.from, window.to) : [];
  switch (ctx.metric) {
    case 'REVENUE': return revenueViews(counted, months, total.value, drillCtx, to);
    case 'MARGIN': case 'MARGIN_PCT': {
      const missing = missingCostRows(orders, { from: window?.from ?? null, to });
      return marginViews(counted, months, missing, { marginEur: total.margin, marginPct: total.revenue > 0 ? total.margin / total.revenue * 100 : null,
        missingCostLines: total.missing }, drillCtx, to, window && tica.length ? { from: window.from, to: window.to } : null);
    }
    case 'INVOICED': {
      const average = salesAnalysis(orders, ctx.data.customers, { from: window?.from, to: window?.to, today: ctx.data.today, topLimit: 1 }).invoices.averageClaimEur;
      return [invoicedView(docs, total.value, average, drillCtx, eurWhole)];
    }
    case 'OPEN_RECEIVABLES': return [openInvoicesView(docs, total.value)];
    case 'OVERDUE': return [overdueView(docs, total.value)];
    case 'OPEN_QUOTES': return [openQuotesView(counted, total.value, null)];
    default: {
      const unit = METRICS[ctx.metric].unit;
      return [listView(`question.${ctx.metric.toLowerCase()}`, METRICS[ctx.metric].label, ctx.period, unit, total.value,
        counted.map((doc) => ({ key: `d${doc.id}`, cells: { what: doc.number, sub: doc.customerName, date: doc.orderDate, value: docValue(ctx.metric, doc) },
          link: { path: ['/sales', doc.id] } })), ['Document', 'Klant'], tica.length ? 'TICA' : null)];
    }
  }
}

/* ------------------------------------------------------------------ product lines (Verkoop › Producten's rule) */

function linesOf(ctx: Ctx, window: Window | null): Computed {
  const { data, metric, groupBy, f } = ctx;
  if (!window) return { figure: null, notes: ['Per product rekent de ERP enkel over een periode.'] };
  const orders = docOrders(ctx);
  const ids = f.productIds ?? new Set(orders.flatMap((view) => view.priced.lines.map((line) => line.productId)).filter((id) => Number.isInteger(id)));
  const lines = [...ids].flatMap((id) => salesLineRows(orders, id, window));
  const docs = new Map(salesDocumentRows(orders, data.customers, { from: window.from, to: window.to, today: data.today }).map((doc) => [doc.id, doc]));
  const products = new Map(data.products.flatMap((product) => product.id === null ? [] : [[product.id, product] as const]));
  const families = new Map(data.families.map((family) => [family.id, family.name]));
  const buckets = new Map<string, Bucket & { productId: number | null; quantity: number }>();
  const total = { value: 0, docs: new Set<number>() };
  for (const line of lines) {
    const doc = docs.get(line.documentId);
    const value = metric === 'REVENUE' ? line.goodsEur : metric === 'PIECES' ? line.quantity : 0;
    const key = lineKey(groupBy, line, doc, products, families, data);
    const row = buckets.get(key.key) ?? { ...key, value: 0, revenue: 0, margin: 0, missing: 0, docs: new Set<number>(), quantity: 0 };
    row.value = money(row.value + value);
    row.quantity += line.quantity;
    if (line.kind === 'FACTUUR') row.docs.add(line.documentId);
    buckets.set(key.key, row);
    total.value = money(total.value + value);
    if (line.kind === 'FACTUUR') total.docs.add(line.documentId);
  }
  const count = (row: { value: number; docs: Set<number> }) => metric === 'INVOICE_COUNT' ? row.docs.size : row.value;
  const notes: string[] = [];
  const ticaSold = data.ticaDays.some((day) => day.date >= window.from && day.date <= window.to && day.revenueExcl !== 0);
  if (ticaSold && !f.customerIds && !f.countries && (!f.channels || f.channels.has('TICA'))) notes.push('Zonder TICA: die verkopen hebben hier geen productregels.');
  if (metric === 'REVENUE') notes.push('Goederen excl. btw, zonder vracht, na korting (zoals Verkoop › Producten).');
  let rows: AnswerRow[] = [], months: AnswerMonth[] = [];
  if (groupBy === 'MONTH') {
    months = monthsOf(window.from, window.to > data.today && window.from <= data.today ? data.today : window.to)
      .map((month) => ({ month, label: monthLabel(month), value: buckets.has(month) ? count(buckets.get(month)!) : 0 }));
  } else if (groupBy !== 'NONE') {
    rows = [...buckets.values()].map((row) => ({ key: row.key, label: row.label, value: count(row), share: null,
      sub: metric === 'PIECES' && row.productId !== null ? data.unitText(row.productId, row.quantity) : row.sub }));
    rows = withShares(rows);
  }
  const drill = !ctx.withDrill || !lines.length ? null : metric === 'INVOICE_COUNT'
    ? [listView('question.lines.invoices', 'Facturen', ctx.period, 'aantal', total.docs.size, [...total.docs].map((id) => {
      const doc = docs.get(id);
      return { key: `d${id}`, link: { path: ['/sales', id] }, cells: { what: doc?.number ?? `#${id}`, sub: doc?.customerName ?? '', date: doc?.orderDate ?? null, value: 1 } };
    }), ['Factuur', 'Klant'], null)]
    : [listView(`question.lines.${metric.toLowerCase()}`, METRICS[metric].label, `${ctx.period} · ${metric === 'REVENUE' ? 'goederen excl. btw' : 'in de verkoopeenheid'}`,
      METRICS[metric].unit, total.value, lines.map((line) => ({ key: line.key, pill: line.kind === 'CREDITNOTA' ? 'Creditnota' : null, link: { path: ['/sales', line.documentId] },
        cells: { what: `${line.number} · ${line.description}`, sub: docs.get(line.documentId)?.customerName ?? '', date: line.orderDate,
          value: metric === 'REVENUE' ? line.goodsEur : line.quantity } })), ['Regel', 'Klant'], null)];
  return { figure: count(total), rows, months, notes, drill };
}

function lineKey(groupBy: ErpGroupBy, line: SalesLineRow, doc: SalesDocumentRow | undefined, products: ReadonlyMap<number, Product>,
  families: ReadonlyMap<number, string>, data: QuestionData): { key: string; label: string; sub: string | null; productId: number | null } {
  const product = products.get(line.productId);
  switch (groupBy) {
    case 'PRODUCT': return { key: `p${line.productId}`, label: product ? productName(product) : line.description, sub: line.sku, productId: line.productId };
    case 'FAMILY': {
      const id = product?.familyId ?? null;
      return { key: `f${id ?? 'none'}`, label: id !== null ? families.get(id) ?? 'Reeks' : 'Zonder reeks', sub: null, productId: null };
    }
    case 'MONTH': return { key: line.orderDate.slice(0, 7), label: monthLabel(line.orderDate.slice(0, 7)), sub: null, productId: null };
    case 'CUSTOMER': return { key: `c${line.customerId ?? 'none'}`, label: doc?.customerName ?? 'Geen klant', sub: null, productId: null };
    case 'CHANNEL': return { key: doc?.channel ?? 'DIRECT', label: channelLabel(doc?.channel ?? 'DIRECT'), sub: null, productId: null };
    case 'COUNTRY': return { key: `l${doc?.countryCode ?? 'none'}`, label: data.countryName(doc?.countryCode ?? null), sub: null, productId: null };
    default: return { key: 'total', label: 'Totaal', sub: null, productId: null };
  }
}

/* ------------------------------------------------------------------ costs and result (Resultaat's rules) */

function costRowsIn(ctx: Ctx, from: string, to: string): ResultCostRow[] {
  const { categories, channels } = ctx.f;
  return resultCostRows(ctx.data.costs, { from, to, costCharge: (cost, a, b) => costChargeIn(cost, a, b, ctx.data.today), openEur: openOf })
    .filter((row) => (!categories || categories.has(row.categoryKey)) && (!channels || (row.channel !== null && channels.has(row.channel))));
}

function costsOf(ctx: Ctx, window: Window): Computed {
  const rows = costRowsIn(ctx, window.from, window.to);
  const figure = money(rows.reduce((sum, row) => sum + row.amountEur, 0));
  let answerRows: AnswerRow[] = [], months: AnswerMonth[] = [];
  if (ctx.groupBy === 'MONTH') {
    months = monthsOf(window.from, window.to > ctx.data.today && window.from <= ctx.data.today ? ctx.data.today : window.to).map((month) => {
      const first = `${month}-01`, last = `${month}-${String(lastDay(Number(month.slice(0, 4)), Number(month.slice(5, 7)))).padStart(2, '0')}`;
      const part = costRowsIn(ctx, window.from > first ? window.from : first, window.to < last ? window.to : last);
      return { month, label: monthLabel(month), value: money(part.reduce((sum, row) => sum + row.amountEur, 0)) };
    });
  } else if (ctx.groupBy !== 'NONE') {
    const groups = new Map<string, AnswerRow>();
    for (const row of rows) {
      const key = ctx.groupBy === 'CHANNEL' ? row.channel ?? 'GENERAL' : row.categoryKey;
      const label = ctx.groupBy === 'CHANNEL' ? (row.channel ? channelLabel(row.channel) : 'Algemene kosten') : categoryLabel(row.categoryKey);
      const group = groups.get(key) ?? { key, label, value: 0, share: null, sub: null };
      group.value = money((group.value ?? 0) + row.amountEur);
      groups.set(key, group);
    }
    answerRows = withShares([...groups.values()].filter((row) => row.value !== 0));
  }
  const order = [...new Set([...rows].sort((a, b) => b.amountEur - a.amountEur).map((row) => row.categoryKey))];
  const drill = ctx.withDrill ? [costsView(rows, order, figure, { period: ctx.period, channelName: channelLabel, categoryName: categoryLabel,
    costsQuery: { view: 'costs', tab: 'company', from: window.from, to: window.to } })] : null;
  return { figure, rows: answerRows, months, drill };
}

function resultOf(ctx: Ctx, window: Window): Computed {
  const { data } = ctx;
  const r = withTicaResult(resultAnalysis(data.orders, data.purchases, data.costs, { from: window.from, to: window.to,
    costCharge: (cost, a, b) => costChargeIn(cost, a, b, data.today), openEur: openOf, today: data.today }), data.ticaDays);
  const channels = ctx.f.channels;
  const picked = channels ? r.byChannel.filter((row) => channels.has(row.channel)) : r.byChannel;
  const missing = channels ? picked.reduce((sum, row) => sum + row.missingCostLines + row.ticaMissingCostLines, 0) : r.missingCostLines;
  const result = channels ? money(picked.reduce((sum, row) => sum + row.resultEur, 0)) : r.resultEur;
  const margin = channels ? money(picked.reduce((sum, row) => sum + row.marginEur, 0)) : r.marginEur;
  const costs = channels ? money(picked.reduce((sum, row) => sum + row.costsEur, 0)) : r.costsEur;
  const notes = missing ? [`Onvolledig: ${plural(missing, 'regel', 'regels')} zonder kost.`] : [];
  let rows: AnswerRow[] = [], months: AnswerMonth[] = [];
  if (ctx.groupBy === 'MONTH' && !missing) {
    months = r.monthly.slice(-MONTH_CAP).map((row) => ({ month: row.month, label: monthLabel(row.month), value: row.resultEur }));
  } else if (ctx.groupBy === 'CHANNEL') {
    rows = picked.filter((row) => row.revenueEur !== 0 || row.marginEur !== 0 || row.costsEur !== 0).map((row) => {
      const unknown = row.missingCostLines + row.ticaMissingCostLines > 0;
      return { key: row.channel, label: channelLabel(row.channel), value: unknown ? null : row.resultEur, share: null,
        sub: unknown ? 'kost ontbreekt' : `marge ${eurWhole(row.marginEur)} − kosten ${eurWhole(row.costsEur)}` };
    });
    if (!channels && r.generalCostsEur) rows.push({ key: 'general', label: 'Algemene kosten', value: -r.generalCostsEur, share: null, sub: 'kosten zonder verkoopkanaal' });
  }
  const parts: DrillRow[] = [
    { key: 'margin', cells: { what: 'Marge op goederen', sub: 'met Enrosed-kost', value: margin } },
    { key: 'costs', cells: { what: 'Eigen kosten', sub: channels ? 'op dit kanaal' : 'met afschrijvingen', value: -costs } },
  ];
  const drill = ctx.withDrill && !missing ? [listView('question.result', 'Resultaat', `${ctx.period} · alles excl. btw`, '€', result, parts, ['Wat', ''], null)] : null;
  return { figure: missing ? null : result, figureSub: missing ? null : `marge ${eurWhole(margin)} − kosten ${eurWhole(costs)}`, rows, months, notes, drill };
}

/* ------------------------------------------------------------------ money received (Verkoop's Ontvangen) */

function receivedOf(ctx: Ctx, window: Window): Computed {
  const { data, f, groupBy } = ctx;
  const orders = new Map(data.orders.map((view) => [view.order.id, view.order]));
  const names = new Map(data.customers.map((customer) => [customer.id, customer.company]));
  const rows = data.incoming.filter((row) => {
    const order = orders.get(row.salesOrderId);
    return (!f.customerIds || f.customerIds.has(row.customerId))
      && (!f.channels || (!!order && f.channels.has(channelCode(order.salesChannel))))
      && (!f.countries || (!!order && f.countries.has((order.countryCode ?? '').toUpperCase())));
  });
  const figure = incomingMoneyTotals(rows, window.from, window.to).receivedEur;
  /* The same payments incomingMoneyTotals counts: unique, no verrekening, on their local day in the window. */
  const counted = uniqueIncomingPayments(rows).map((row) => ({ row, day: paymentLocalDay(row) }))
    .filter(({ row, day }) => !isOffsetRow(row) && !!day && day >= window.from && day <= window.to);
  const groups = new Map<string, AnswerRow>();
  for (const { row, day } of counted) {
    const order = orders.get(row.salesOrderId);
    const key = groupBy === 'MONTH' ? day.slice(0, 7) : groupBy === 'CUSTOMER' ? `c${row.customerId ?? 'none'}`
      : groupBy === 'CHANNEL' ? channelCode(order?.salesChannel) : `l${order?.countryCode ?? 'none'}`;
    const label = groupBy === 'MONTH' ? monthLabel(key) : groupBy === 'CUSTOMER' ? (row.customerId === null ? 'Geen klant' : names.get(row.customerId) ?? '—')
      : groupBy === 'CHANNEL' ? channelLabel(key) : data.countryName(order?.countryCode ?? null);
    const group = groups.get(key) ?? { key, label, value: 0, share: null, sub: null };
    group.value = money((group.value ?? 0) + row.amountEur);
    groups.set(key, group);
  }
  let answerRows: AnswerRow[] = [], months: AnswerMonth[] = [];
  if (groupBy === 'MONTH') {
    months = monthsOf(window.from, window.to > data.today && window.from <= data.today ? data.today : window.to)
      .map((month) => ({ month, label: monthLabel(month), value: groups.get(month)?.value ?? 0 }));
  } else if (groupBy !== 'NONE') answerRows = withShares([...groups.values()]);
  const drill = ctx.withDrill && counted.length ? [listView('question.received', 'Ontvangen', `${ctx.period} · incl. btw · op betaaldatum`, '€', figure,
    counted.map(({ row, day }) => ({ key: `p${row.id}`, link: { path: ['/sales', row.salesOrderId] },
      cells: { what: row.orderNumber, sub: row.customerId === null ? 'Geen klant' : names.get(row.customerId) ?? '—', date: day, value: row.amountEur } })), ['Document', 'Klant'], null)] : null;
  return { figure, rows: answerRows, months, drill };
}

/* ------------------------------------------------------------------ stock (Voorraad's Kostwaarde) */

function stockOf(ctx: Ctx): Computed {
  const { data, f, groupBy } = ctx;
  const capital = data.inventory.capital.filter((row) => !f.productIds || f.productIds.has(row.productId));
  const figure = f.productIds ? money(capital.reduce((sum, row) => sum + row.costValueEur, 0)) : money(data.inventory.stock.costValueEur);
  const products = new Map(data.products.flatMap((product) => product.id === null ? [] : [[product.id, product] as const]));
  const families = new Map(data.families.map((family) => [family.id, family.name]));
  const groups = new Map<string, AnswerRow>();
  for (const row of capital) {
    const familyId = products.get(row.productId)?.familyId ?? null;
    const key = groupBy === 'FAMILY' ? `f${familyId ?? 'none'}` : `p${row.productId}`;
    const label = groupBy === 'FAMILY' ? (familyId !== null ? families.get(familyId) ?? 'Reeks' : 'Zonder reeks') : productName(row);
    const group = groups.get(key) ?? { key, label, value: 0, share: null, sub: groupBy === 'FAMILY' ? null : `${row.sku ?? 'Geen SKU'} · ${data.unitText(row.productId, row.stockPieces)}` };
    group.value = money((group.value ?? 0) + row.costValueEur);
    groups.set(key, group);
  }
  const rows = groupBy === 'NONE' ? [] : withShares([...groups.values()]);
  const notes = data.inventory.dataGaps.unvaluedStockSkuCount ? [`${plural(data.inventory.dataGaps.unvaluedStockSkuCount, 'SKU', 'SKU’s')} met voorraad zonder kostprijs tellen niet mee.`] : [];
  const drill = ctx.withDrill && capital.length ? [listView('question.stock', 'Kostwaarde voorraad', `${ctx.period} · kostprijs met Enrosed-kost, excl. btw`, '€', figure,
    capital.map((row) => ({ key: `p${row.productId}`, link: { path: ['/products', row.productId] },
      cells: { what: productName(row), sub: row.sku ?? 'Geen SKU', date: null, value: row.costValueEur } })), ['Product', 'SKU'], null)] : null;
  return { figure, figureSub: 'momentopname vandaag', rows, notes, drill };
}

/* ------------------------------------------------------------------ the bank (Kasprognose) */

function bankOf(ctx: Ctx): Computed {
  const forecast = ctx.data.forecast!;
  if (forecast.mode === 'relative') return { figure: null, notes: [`Saldo ontbreekt: ${forecast.missingAccounts.join(', ') || 'een rekening'}.`] };
  const rows = forecast.startAccounts.filter((account) => account.eur !== null).map((account) => ({ key: account.key, label: account.label, value: account.eur, share: null,
    sub: account.stale && account.ageDays !== null ? `${account.ageDays} d niet gecontroleerd` : null }));
  return { figure: forecast.startEur, figureSub: `vandaag, ${weekdayDayMonth(forecast.today)}`, rows: rows.length > 1 ? rows : [] };
}

function lowestOf(ctx: Ctx, window: Window | null): Computed {
  const forecast = ctx.data.forecast!;
  const notes = forecast.mode === 'relative' ? ['Zonder volledig banksaldo: het verschil met vandaag.'] : [];
  if (ctx.groupBy === 'MONTH') {
    const months = forecast.months.filter((month) => !month.past && month.lowestEur !== null && (!window || (month.key.slice(0, 7) >= window.from.slice(0, 7) && month.key.slice(0, 7) <= window.to.slice(0, 7))))
      .map((month) => ({ month: month.key.slice(0, 7), label: month.label, value: month.lowestEur! }));
    const low = months.reduce<AnswerMonth | null>((best, month) => !best || month.value < best.value ? month : best, null);
    return { figure: low?.value ?? null, figureSub: low ? low.label : null, months, notes };
  }
  if (window) {
    const days = forecast.days.filter((day) => day.day >= window.from && day.day <= window.to);
    if (!days.length) return { figure: null, notes: [...notes, `De prognose loopt van ${weekdayDayMonth(forecast.today)} tot ${weekdayDayMonth(forecast.horizonEnd)}.`] };
    const low = days.reduce((best, day) => day.withEur < best.withEur ? day : best, days[0]);
    return { figure: low.withEur, figureSub: `op ${weekdayDayMonth(low.day)}`, notes };
  }
  return { figure: forecast.lowestWith.eur, figureSub: `op ${weekdayDayMonth(forecast.lowestWith.day)} · tot ${weekdayDayMonth(forecast.horizonEnd)}`, notes };
}

/* ------------------------------------------------------------------ a plain list for the drill-down */

/** The rows behind an answer as the one Analyses dialog lists them; they add up to the figure (a count of stuks or a sum). */
function listView(id: string, title: string, scope: string, unit: FigureUnit, figure: number, rows: DrillRow[], labels: [string, string], gapLabel: string | null): DrillView {
  const format = unit === '€' ? 'eur' : 'int';
  return {
    id, title, scope, rows,
    columns: [
      { key: 'what', label: labels[0], format: 'text', phone: 'title' },
      { key: 'sub', label: labels[1], format: 'text', phone: 'sub' },
      { key: 'date', label: 'Datum', format: 'day', phone: 'sub' },
      { key: 'value', label: unit === '€' ? 'Bedrag' : 'Aantal', format, phone: 'value' },
    ].filter((column) => column.key !== 'date' || rows.some((row) => row.cells['date'])) as DrillView['columns'],
    valueKey: 'value', total: { value: figure, format, of: 'sum' }, gapLabel,
    sort: { key: 'value', dir: 'desc' }, empty: 'Niets gevonden.',
  };
}
