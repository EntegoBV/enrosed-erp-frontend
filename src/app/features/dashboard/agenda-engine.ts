import type { BankAccount, BankStatementLine } from '../../core/api/banking-api';
import type {
  BankBalance, CashForecastSettings, CompanyCost, CompanyProfile, Customer, IncomingPaymentRow, PartnerAdvanceSchedule, PartnerFinancing,
  Product, PurchaseOrderForecast, PurchaseOrderView, PurchasePaymentRow, RecurringCost, SalesOrderView, Supplier,
} from '../../core/api/models';
import type { PlannerItem } from '../../core/api/planner-api';
import type { TicaAnalyticsDay, TicaSettlement } from '../../core/api/tica-api';
import { cashOptionsOf } from '../analyses/cash-options';
import { statementsFromOf } from '../analyses/cash-statements-from';
import { DEFAULT_CASH_LOCATION } from '../analyses/cash-url';
import { financingsWithSchedule } from '../analyses/cash-view';
import { buildCashForecast } from '../finance/cash-forecast';
import type { CashForecast, ForecastVatQuarter } from '../finance/cash-forecast';
import { cashForecastInput } from '../finance/cash-forecast-input';
import type { CashForecastSources } from '../finance/cash-forecast-input';
import { agendaModel } from './agenda-entries';
import type { AgendaEntry, AgendaMailTask, AgendaModel, AgendaUndated, DayMarkers } from './agenda-entries';
import { purchasePlannerMilestones } from './dashboard-today-state';
import { cashHeadline } from './home-cash';
import type { CashHeadline } from './home-cash';
import { agendaInputOf, vatOf } from './home-sources';
import type { HomeCashSources } from './home-sources';

/*
 * The agenda engine (CONTRACT-AGENDA.md §4): the ERP home's agenda calculation, from the same pure
 * functions HomeData uses (purchasePlannerMilestones, cashForecastInput + buildCashForecast with the home's
 * options, cashHeadline, vatOf, agendaInputOf, agendaModel), as one function of plain data. The web reads
 * HomeData.agenda(); iOS bundles this file with esbuild (`npm run agenda-engine` -> dist-engine/agenda-engine.js)
 * and runs it in JavaScriptCore through `globalThis.EnrosedAgenda`.
 *
 * Pure: no Angular, no DOM, no storage. The Kasprognose's "Niet deze" choices live in the browser's own
 * storage and are not part of this input (none dismissed).
 */

/** The ERP data the agenda is computed from; every field optional: missing = not loaded or failed. */
export interface AgendaEngineData {
  purchases?: PurchaseOrderView[]; suppliers?: Supplier[]; products?: Product[]; salesOrders?: SalesOrderView[];
  customers?: Customer[]; costs?: CompanyCost[]; incomingPayments?: IncomingPaymentRow[];
  bankAccounts?: BankAccount[]; balances?: BankBalance[]; statements?: BankStatementLine[]; statementsFrom?: string | null;
  recurring?: RecurringCost[]; purchasePayments?: PurchasePaymentRow[]; company?: CompanyProfile | null;
  forecasts?: PurchaseOrderForecast[]; settings?: CashForecastSettings | null;
  ticaSettlements?: TicaSettlement[]; ticaSales?: TicaAnalyticsDay[]; advanceSchedules?: PartnerAdvanceSchedule[];
}

export interface AgendaEngineInput {
  /** 'YYYY-MM-DD', the local day. */
  today: string;
  /** 'HH:mm' now. */
  nowTime: string;
  planner?: PlannerItem[];
  mail?: AgendaMailTask[];
  data?: AgendaEngineData;
}

export interface AgendaEngineResult {
  entries: AgendaEntry[];
  krapDays: string[];
  undated: AgendaUndated | null;
  moneySource: 'prognose' | 'facturen' | null;
  markers: Record<string, DayMarkers>;
}

/**
 * CashData's warning words in its order, then the home's own failed forecast sources (HomeData.cashWarnings). Not the word
 * for TICA: a caller that does not send its settlements would lose the whole forecast.
 */
function warningsOf(data: AgendaEngineData, bankLoaded: boolean): string[] {
  const failed: string[] = [];
  if (!bankLoaded) failed.push('bank');
  if (!data.recurring) failed.push('vaste kosten');
  if (!data.purchasePayments) failed.push('betalingen');
  if (!data.advanceSchedules) failed.push('partners');
  if (!data.forecasts || data.settings === undefined) failed.push('prognosekeuzes');
  if (data.company === undefined) failed.push('bedrijfsgegevens');
  if (!data.salesOrders) failed.push('verkoop');
  if (!data.purchases) failed.push('inkoop');
  if (!data.costs) failed.push('kosten');
  if (!data.incomingPayments) failed.push('inkomende betalingen');
  if (!data.customers) failed.push('klanten');
  return failed;
}

/** The pieces HomeData derives before its agenda: what the bank holds, the forecast, its VAT quarters and the Kas headline. */
export interface AgendaCash { homeCash: HomeCashSources; forecast: CashForecast | null; vatQuarters: ForecastVatQuarter[]; headline: CashHeadline }

export function agendaCashOf(today: string, data: AgendaEngineData): AgendaCash {
  const bankLoaded = !!data.bankAccounts && !!data.balances && !!data.statements;
  const homeCash: HomeCashSources = {
    bankAccounts: data.bankAccounts ?? [], balances: data.balances ?? [], statements: data.statements ?? [],
    recurring: data.recurring ?? null, bankLoaded,
  };
  let forecast: CashForecast | null = null;
  let vatQuarters: ForecastVatQuarter[] = [];
  if (bankLoaded) {
    /* CashData.sourcesWith with the home's page data. */
    const sources: CashForecastSources = {
      today, bankAccounts: homeCash.bankAccounts, balances: homeCash.balances, statements: homeCash.statements,
      incomingPayments: data.incomingPayments ?? [], ticaSettlements: data.ticaSettlements ?? [], ticaSales: data.ticaSales ?? [],
      costs: data.costs ?? [], recurring: data.recurring ?? [], purchaseViews: data.purchases ?? [], purchasePayments: data.purchasePayments ?? [],
      suppliers: data.suppliers ?? [], salesOrders: data.salesOrders ?? [], customers: data.customers ?? [],
      advanceSchedules: data.advanceSchedules ?? [], company: data.company ?? null, forecasts: data.forecasts ?? [],
      settings: data.settings ?? null, products: data.products ?? [], statementsFrom: data.statementsFrom ?? null,
    };
    const input = cashForecastInput(sources);
    forecast = buildCashForecast(input, cashOptionsOf(DEFAULT_CASH_LOCATION, today, []));
    vatQuarters = input.vatQuarters;
  }
  const headline = cashHeadline(forecast, { bankMissing: !bankLoaded, warnings: warningsOf(data, bankLoaded), computing: false });
  return { homeCash, forecast, vatQuarters, headline };
}

/** The agenda model of plain data: the same steps as HomeData.agenda(). */
export function agendaModelOf(input: AgendaEngineInput): AgendaModel {
  const data = input.data ?? {};
  const today = input.today;
  const purchases = data.purchases ?? [];
  const supplierNames = new Map((data.suppliers ?? []).flatMap((supplier) => (supplier.id == null ? [] : [[supplier.id, supplier.name] as const])));
  const cash = agendaCashOf(today, data);
  return agendaModel(agendaInputOf({
    today, nowTime: input.nowTime, planner: input.planner ?? [], milestones: purchasePlannerMilestones(purchases, supplierNames),
    forecast: cash.forecast, headline: cash.headline, purchases, sales: data.salesOrders ?? [], salesOk: !!data.salesOrders,
    customers: data.customers ?? [], cash: cash.homeCash, vat: vatOf(cash.homeCash, cash.forecast, cash.vatQuarters, today),
    mail: input.mail,
  }));
}

/** A model as plain data: every entry by day and time, the markers of every day that has entries. */
export function agendaResultOf(model: AgendaModel): AgendaEngineResult {
  const days = [...model.byDay.keys()].sort();
  const markers: Record<string, DayMarkers> = {};
  for (const day of days) markers[day] = model.markers(day);
  return {
    entries: days.flatMap((day) => model.byDay.get(day) ?? []),
    krapDays: [...model.krapDays].sort(),
    undated: model.undated,
    moneySource: model.moneySource,
    markers,
  };
}

export function computeAgenda(input: AgendaEngineInput): AgendaEngineResult {
  return agendaResultOf(agendaModelOf(input));
}

/* ------------------------------------------------------------ JavaScriptCore */

const parse = <T>(json: string): T => JSON.parse(json) as T;

/** `globalThis.EnrosedAgenda`: JSON in, JSON (or a day string) out. */
export const EnrosedAgenda = {
  /** {today, accounts, balances} -> the statements' first day ('YYYY-MM-DD'). */
  statementsFrom(json: string): string {
    const input = parse<{ today: string; accounts?: BankAccount[]; balances?: BankBalance[] }>(json);
    return statementsFromOf(input.today, input.accounts ?? [], input.balances ?? []);
  },
  /** {financings} -> JSON array of the purchase order ids whose advance schedule to fetch. */
  scheduleIds(json: string): string {
    const input = parse<{ financings?: PartnerFinancing[] }>(json);
    return JSON.stringify(financingsWithSchedule(input.financings ?? []));
  },
  /** The contract's compute input -> JSON {entries, krapDays, undated, moneySource, markers}. */
  compute(json: string): string {
    return JSON.stringify(computeAgenda(parse<AgendaEngineInput>(json)));
  },
};

/* The bundle's one side effect: esbuild makes this file an IIFE, and JavaScriptCore finds the engine here. */
(globalThis as { EnrosedAgenda?: typeof EnrosedAgenda }).EnrosedAgenda = EnrosedAgenda;
