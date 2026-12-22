import { displayDay } from '../../shared/display-date';
import { Location } from '@angular/common';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { InboxApi } from '../../core/api/inbox-api';
import { SharedFilesApi } from '../../core/api/shared-files-api';
import type { InvoiceReading } from '../../core/api/invoice-reading-api';
import { saveBlob } from '../../core/api/download';
import { CSV_TYPE, ShareRun, ZIP_TYPE, asFile, shareFiles, shareSupported, type ShareOutcome } from '../../core/api/share';
import { Sharing } from '../../shared/sharing';
import { messageOf } from '../../core/api/errors';
import { BankingApi, BankAccount, BankMovementRequest, BankPurchasePaymentPart, BankPurchaseSharePart, BankStatementLine } from '../../core/api/banking-api';
import { CashForecastApi } from '../../core/api/cash-forecast-api';
import { FinanceApi, type CostPartyAlias } from '../../core/api/finance-api';
import { MediaApi } from '../../core/api/media-api';
import { MediaAssetSummary } from '../../core/api/media-models';
import {
  BankBalance, CashForecastSettings, CompanyCost, CompanyProfile, CostParty, CostPayment, Country, Customer, Fair, IncomingPaymentRow, PartnerAdvanceSchedule,
  PartnerFinancing, PurchaseOrderForecast, PurchaseOrderView, PurchasePaymentRow, RecurringCost, SalesOrderView, SalesPurpose, Supplier, Payee
} from '../../core/api/models';
import { TicaApi, TicaAnalyticsDay, TicaSettlement } from '../../core/api/tica-api';
import { SalesApi } from '../../core/api/sales-api';
import { ErpLists } from '../../core/api/erp-lists';
import type { ListName } from '../../core/api/erp-lists';
import { SourcingApi } from '../../core/api/sourcing-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { receiptLocalParts, receiptRequest } from '../../shared/received-at';
import type { ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { formatEur } from '../../shared/money';
import { Ui, escapeHtml } from '../../shared/ui';
import { SALES_CHANNELS, channelLabel } from '../sales/sales-channels';
import type { SalesChannel } from '../sales/sales-channels';
import { canonicalBankAccount, reconciledBank } from './bank-reconciliation';
import { bankTextOf, invoiceNumberIn, isCutName } from './bank-text';
import { bankAllocationTargets } from './bank-allocation-targets';
import { changePreview } from './bank-change-preview';
import type { KeepAs, LinkTarget, Surplus } from './bank-change-preview';
import { runLink, undoLink } from './bank-link-actions';
import { BankUnlink } from './bank-unlink';
import type { LinkOutcome } from './bank-link-actions';
import { lineSuggestions } from './bank-suggestions';
import type { LineSuggestion, SuggestionInput } from './bank-suggestions';
import type { OdooBill } from './bank-match';
import type { BankAiAnswer } from '../../core/api/bank-ai-api';
import { addDismissed, readDismissed } from './cash-dismissed';
import { NO_DEFAULTS, buildCashForecast, containerDueDates, dayEndBalances, runningBalances } from './cash-forecast';
import { cashForecastInput, vooruitblikOf } from './cash-forecast-input';
import { isRest, openOfLine, openPart, openSeenEur, partlyLinked, settledLine } from '../../shared/bank-open';
import { bankAmountsMatch, bankTransactionDay } from '../../shared/bank-transaction-options';
import { bankMarker, lineMarkers, matchOutgoings, unbankedOutgoings, unbankedSinceDay } from './bank-markers';
import type { MarkerKind, OutgoingRow } from './bank-markers';
import { mergeChannels } from './channel-choices';
import { SUPPLIER_COUNTRIES, countryName } from './cost-countries';
import type { CountryChoice } from './cost-countries';
import { newPaymentOf, paymentsBanked } from './cost-payments';
import { readPayToBank } from './pay-to-bank-preference';
import type { PayToBankPreference } from './pay-to-bank-preference';
import { categoryLabel } from './cost-categories';
import { CONTAINER_PAYMENT_CATEGORIES, CostLedgerRow, costLedger, costLedgerCsv } from './cost-ledger';
import { financeAttention } from './finance-attention';
import type { VatDueInput } from './finance-attention';
import { FinanceIntake } from './finance-intake';
import {
  addDays, cashTotalOf, costRegimeCells, defaultReturnPeriod, occurrencesBetween, openOf, returnLineOf, returnVatOf, upcomingRecurring,
} from './finance-metrics';
import { blankBalance, blankCost, blankCostParty, blankFair, blankRecurring, FINANCE_TABS, financeSection, localIsoDay, periodRange } from './finance-sections';
import type { PeriodId } from './finance-sections';
import type { FinanceMenu } from './finance-section';
import { FinanceLocation, NO_ACCOUNT, financeQueryParams, parseFinanceLocation, patchLocation } from './finance-url';
import { incomingMoneyTotals, invoiceReceivable, paymentLocalDay, receivableTotals, uniqueIncomingPayments } from './incoming-money';
import { costPartyLookup, partyKey, sameLongName } from './party-suggestions';
import type { PartyCandidate } from './party-suggestions';
import { containerPayables, daysBetween, payableTotals, payablesFor } from './payables';
import { containerPaymentTree, type PayeeBranch } from './container-payment-tree';
import { reconciliationStatusLabel } from '../purchasing/purchase-reconciliation-metrics';
import { shareToast } from '../purchasing/purchase-payment-share';
import { containerName } from '../purchasing/container-name';
import { feePaymentPart } from './transaction-fees';
import type { BookAsFee } from './transaction-fees';
import type { OpenCost } from './payables';
import { containerLines, salesDocLines, vatReturn, vatReturnCsv } from './vat-return';
import type { VatReturn } from './vat-return';
import { salesNumber } from '../../shared/sales-number';
import { imageAsPdf } from '../../shared/image-to-pdf';

/** A place the data comes from; each can fail on its own and keeps its last good value. */
export type FinanceSource = 'costs' | 'recurring' | 'balances' | 'orders' | 'customers' | 'payments' | 'attachments'
  | 'bankAccounts' | 'incoming' | 'statements' | 'containers' | 'parties' | 'fairs' | 'countries' | 'company'
  | 'suppliers' | 'financing' | 'forecasts' | 'cashSettings' | 'tica' | 'ticaSales';

const SOURCE_NAMES: Readonly<Record<FinanceSource, string>> = {
  bankAccounts: 'Bankrekeningen', costs: 'Bedrijfskosten', recurring: 'Vaste kosten', balances: 'Banksaldi', orders: 'Verkoopfacturen', customers: 'Klanten',
  payments: 'Containerbetalingen', attachments: 'Kostendocumenten', incoming: 'Ontvangsten en terugbetalingen',
  statements: 'Banktransacties', containers: 'Containers', parties: 'Aan wie', fairs: 'Beurzen', countries: 'Landen', company: 'Bedrijf',
  suppliers: 'Leveranciers', financing: 'Partnervoorschotten', forecasts: 'Prognosekeuzes', cashSettings: 'Kasbuffer', tica: 'TICA-afrekeningen', ticaSales: 'TICA-verkopen',
};
/** What the Kaslijn needs beyond the main load; fetched after it, like the containers. */
const CASH_SOURCES: readonly FinanceSource[] = ['suppliers', 'financing', 'forecasts', 'cashSettings'];
const MAIN_SOURCES: readonly FinanceSource[] = ['bankAccounts', 'costs', 'recurring', 'balances', 'orders', 'customers', 'payments', 'attachments', 'incoming', 'statements', 'parties', 'fairs', 'countries', 'company', 'tica', 'ticaSales'];
/** The sources the shared lists hold (erp-lists.ts); the others are kept there for drawing only. */
const LISTED: Partial<Record<FinanceSource, ListName>> = {
  bankAccounts: 'bankAccounts', costs: 'costs', recurring: 'recurringCosts', balances: 'bankBalances', orders: 'salesOrders',
  customers: 'customers', payments: 'purchasePayments', incoming: 'incomingPayments', statements: 'bankStatements',
  containers: 'purchaseOrders', countries: 'countries', suppliers: 'suppliers',
};
const BANK_ZONE = 'Europe/Brussels';
/** A card payment's reference ("Betaling met Apple Pay via Mastercard Debit 12-12-2026 …"): the counterparty is the card holder. */
const CARD_PAYMENT = /\bBetaling(?: met .+?)? via .+? \d{2}-\d{2}-\d{4}/i;
/** The pause between the files of one package, so each download starts on its own. */
const DOWNLOAD_GAP_MS = 1200;
const downloadPause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, DOWNLOAD_GAP_MS));
const INACTIVE = new Set(['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN']);
const round2 = (value: number): number => Math.round(value * 100) / 100;
/** No answer, or one that says nothing about the booking (the line dropped, the server restarted): it may have been done. */
export function unanswered(failure: unknown): boolean {
  const status = failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0;
  return !(status >= 400 && status < 500) || status === 408;
}

/** Two decimals, rounded up at the third, as every amount (shared/money.ts). */
export const formatEuro = (value: number): string => formatEur(value);
/** A phase-2 control on a server without the 2026-10-16 round (cashRound false), as the Inkoop sheet words it. */
export const SERVER_PENDING = 'Kan zodra de server bijgewerkt is.';
/** POST …/cost-payments takes at most 20 costs (the server's limit). */
export const MAX_COSTS_ON_LINE = 'Koppel maximaal 20 kosten tegelijk aan één transactie.';
const shortDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** What the inspector (desk) or the detail sheet (phone) shows; a bank line ('line') has its own address (line=). */
export interface InspectTarget {
  kind: 'cost' | 'container' | 'invoice' | 'recurring' | 'line';
  id: number;
}

/** The bank movement form, lifted out of the list so '+' can open it anywhere. */
export interface MovementDraft {
  direction: 'INCOMING' | 'OUTGOING';
  amount: number;
  account: string;
  day: string;
  /** HH:MM, or null for "nu" (today) and midday (another day). */
  time: string | null;
  timeZone: string;
  counterparty: string;
  reference: string;
  requestId: string;
}

export interface MovementPrefill {
  direction?: 'INCOMING' | 'OUTGOING';
  amount?: number;
  accountKey?: string;
  day?: string;
  time?: string | null;
  counterparty?: string;
  reference?: string;
}

export interface PayOptions {
  paidOn: string;
}

/** An open invoice in Te ontvangen. */
export interface ReceivableRow {
  key: string;
  id: number;
  number: string;
  customerId: number | null;
  customer: string;
  kind: 'customer' | 'partner' | 'credit';
  purpose: SalesPurpose;
  orderDate: string;
  ageDays: number;
  /** When the invoice falls due: its own due date, else 30 days after the invoice date. */
  dueDate: string;
  /** Days past the due date (negative while it is still to come). */
  dueDays: number;
  totalEur: number;
  receivedEur: number;
  remainingEur: number;
  /** Credit rows: the open tegoed (money the other way); 0 on invoices. */
  creditEur: number;
  creditedInvoiceId: number | null;
  creditedInvoiceNumber: string | null;
  view: SalesOrderView;
}

interface PaidEntry {
  cost: CompanyCost;
  paidOn: string;
  /** The payment the action wrote; null on an older server that returned no payments. */
  paymentId: number | null;
  line: BankStatementLine | null;
}

/** A paid row as the bank matching reads it, with the ledger row it came from. */
type PaidOutgoing = OutgoingRow & { row: CostLedgerRow; costId: number | null };

/** One name as the bookings know it: how often it came back and the newest booking's defaults. */
interface PartyBooking {
  name: string;
  count: number;
  lastDate: string;
  category: string | null;
  vatPct: number | null;
  salesChannel: string | null;
}

/** What a new cost to a name takes over: the stored defaults of the Aan wie list, else the newest booking's. */
export interface PartyPrefill {
  name: string;
  category: string | null;
  vatPct: number | null;
  salesChannel: string | null;
  stored: boolean;
}

/** A name's figures in the loaded costs: this year's count and total excl. btw, and the last cost date. */
export interface PartyFigures {
  count: number;
  exclEur: number;
  lastDate: string | null;
}

const byName = (left: CostParty, right: CostParty): number => left.name.localeCompare(right.name, 'nl');
const byLabel = (left: Fair, right: Fair): number => left.label.localeCompare(right.label, 'nl');

/** A shared invoice (Gedeeld): its item, its file, and the reading the server kept when it was shared (or null). */
export interface SharedInvoice { itemId: number; file: File; reading: InvoiceReading | null }

/**
 * Everything the Kosten & bank sections share: the data, the address, the
 * forms and the actions. Provided by the workspace page, so a section never
 * loads on its own and the address (see finance-url.ts) is the page's.
 */
@Injectable()
export class FinanceState {
  private readonly finance = inject(FinanceApi);
  private readonly banking = inject(BankingApi);
  private readonly unlinks = inject(BankUnlink);
  private readonly cash = inject(CashForecastApi);
  private readonly sales = inject(SalesApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly lists = inject(ErpLists);
  private readonly media = inject(MediaApi);
  private readonly ui = inject(Ui);
  private readonly sharing = inject(Sharing);
  private readonly intake = inject(FinanceIntake);
  private readonly inbox = inject(InboxApi);
  private readonly sharedFiles = inject(SharedFilesApi);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly browserLocation = inject(Location);

  /** Desk (680px and up) or phone; templates choose their markup by it. */
  readonly desk = inject(DesktopViewport).active;

  /* ------------------------------------------------------------- clock */

  /** Today in the local calendar. The page refreshes it on focus, on return and at midnight. */
  readonly today = signal(localIsoDay());

  refreshToday(): void {
    const day = localIsoDay();
    if (day !== this.today()) this.today.set(day);
  }

  /* ----------------------------------------------------------- address */

  private readonly params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  readonly location = computed<FinanceLocation>(() => {
    const params = this.params();
    return parseFinanceLocation((key) => params.get(key));
  }, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });

  /** Changes the address. Sections, segments and filters replace the entry; drill-ins push one. */
  go(patch: Partial<FinanceLocation>, mode: 'replace' | 'push' = 'replace'): void {
    const next = patchLocation(this.location(), patch);
    void this.router.navigate([], { relativeTo: this.route, queryParams: financeQueryParams(next), replaceUrl: mode === 'replace' });
  }

  /** The day range a period of the current list stands for. */
  rangeOf(location: FinanceLocation = this.location()): { from: string; to: string } {
    if (location.period === 'custom') return { from: location.from, to: location.to };
    return periodRange((location.period || 'all') as PeriodId, this.today());
  }

  /* -------------------------------------------------------------- data */

  readonly ticaSettlements = signal<TicaSettlement[]>([]);
  readonly ticaSales = signal<TicaAnalyticsDay[]>([]);
  private readonly ticaApi = inject(TicaApi);
  readonly costs = signal<CompanyCost[]>([]);
  readonly recurring = signal<RecurringCost[]>([]);
  readonly balances = signal<BankBalance[]>([]);
  readonly bankAccountEditor = signal<BankAccount | null>(null);
  readonly bankAccounts = signal<BankAccount[]>([]);
  readonly bankStatements = signal<BankStatementLine[]>([]);
  /** The transactions as linking sees them (2026-12-17): a partly linked one stands for its open rest, free. What shows a transaction itself keeps bankStatements. */
  readonly linkLines = computed(() => this.bankStatements().map(openPart));
  /** This transaction as it stands now, to link: fresh from the list, and its open rest when it carries something already. */
  lineToLink(line: BankStatementLine): BankStatementLine { return openPart(this.bankStatements().find((row) => row.id === line.id) ?? line); }
  readonly salesOrders = signal<SalesOrderView[]>([]);
  readonly customers = signal<Customer[]>([]);
  readonly payments = signal<PurchasePaymentRow[]>([]);
  readonly incomingPayments = signal<IncomingPaymentRow[]>([]);
  /** Every file linked to a cost: the invoices, receipts and contracts. */
  readonly attachments = signal<MediaAssetSummary[]>([]);
  /** The purchase orders with their reconciliation: heavy, so loaded apart and never awaited. */
  readonly purchaseViews = signal<PurchaseOrderView[]>([]);
  /** The "Aan wie" list, by name; the server adds every name it sees on a booking. */
  readonly costParties = signal<CostParty[]>([]);
  /** The fairs, by label; their codes are sales channels. */
  readonly fairs = signal<Fair[]>([]);
  /** The countries the sales side knows (names and EU membership), for the supplier country picker. */
  readonly countries = signal<Country[]>([]);
  /** Our own profile: the fiscal representative and the ET 14000 setting the return reads. */
  readonly company = signal<CompanyProfile | null>(null);
  /** The Kaslijn's other sources: lead times, unbilled partner advances, the stored per-order choices and the buffer. */
  readonly suppliers = signal<Supplier[]>([]);
  readonly partnerFinancing = signal<PartnerFinancing[]>([]);
  readonly advanceSchedules = signal<PartnerAdvanceSchedule[]>([]);
  readonly forecasts = signal<PurchaseOrderForecast[]>([]);
  /** The buffer; null on a server without the 2026-10-16 round (cashRound false). */
  readonly cashSettings = signal<CashForecastSettings | null>(null);

  readonly loading = signal(true);
  /**
   * Drawn from this session's earlier answers while the server is asked: the page shows them dimmed and
   * inert, so no figure is final and nothing can be saved from them (loadedAt stays null meanwhile).
   */
  readonly confirming = signal(false);
  readonly containersLoading = signal(true);
  readonly uploading = signal(false);
  readonly saving = signal(false);
  readonly booking = signal(false);
  /** A bulk action or pay run is going; it locks the other actions. */
  readonly busy = signal(false);
  readonly progress = signal<{ done: number; total: number } | null>(null);
  /** Completion time of the most recent refresh; loadErrors says whether it was partial. */
  readonly loadedAt = signal<Date | null>(null);
  private readonly errorMap = signal<Partial<Record<FinanceSource, string>>>({});
  /** Failed sources in Dutch; their last good data stays on screen. */
  readonly loadErrors = computed(() => Object.values(this.errorMap()).filter((text): text is string => !!text));
  readonly failedSources = computed(() => (Object.keys(this.errorMap()) as FinanceSource[]).map((source) => SOURCE_NAMES[source]));
  /** Reconciliation must not use retained data when one of its required sources failed to refresh. */
  sourceErrors(sources: readonly FinanceSource[]): string[] {
    const errors = this.errorMap();
    return [...new Set(sources)].map(source => errors[source]).filter((message): message is string => !!message);
  }
  private readonly requests: Record<FinanceSource, number> = {
    bankAccounts: 0, costs: 0, recurring: 0, balances: 0, orders: 0, customers: 0, payments: 0, attachments: 0, incoming: 0, statements: 0, containers: 0, parties: 0, fairs: 0, countries: 0, company: 0,
    suppliers: 0, financing: 0, forecasts: 0, cashSettings: 0, tica: 0, ticaSales: 0,
  };
  private loadTicket = 0;
  private containerTicket = 0;

  /** Reloads some sources; a newer request for a source wins, a failed one keeps its last good value. */
  async reload(sources: readonly FinanceSource[]): Promise<void> {
    const tickets = sources.map((source) => ++this.requests[source]);
    const results = await Promise.allSettled(sources.map((source) => this.fetch(source)));
    const errors: Partial<Record<FinanceSource, string>> = {};
    const cleared: FinanceSource[] = [];
    results.forEach((result, index) => {
      const source = sources[index];
      if (tickets[index] !== this.requests[source]) return;
      if (result.status === 'fulfilled') {
        this.apply(source, result.value);
        if (!LISTED[source] && MAIN_SOURCES.includes(source)) this.lists.keep('finance.' + source, result.value);
        cleared.push(source);
      } else {
        errors[source] = `${SOURCE_NAMES[source]}: ${messageOf(result.reason, 'laden mislukt')}`;
      }
    });
    this.errorMap.update((current) => {
      const next = { ...current, ...errors };
      for (const source of cleared) delete next[source];
      return next;
    });
  }

  /** Everything, with the heavy container source on its own so it never holds up the first paint. */
  async load(): Promise<void> {
    const ticket = ++this.loadTicket;
    this.loading.set(true);
    if (!this.loadedAt()) this.drawCopies();
    void this.loadContainers();
    try {
      await this.reload(MAIN_SOURCES);
      void this.reload(CASH_SOURCES);
    } finally {
      if (ticket === this.loadTicket) {
        this.loading.set(false);
        this.loadedAt.set(new Date());
        this.confirming.set(false);
      }
    }
  }

  /** The last answers of this session, when every main source has one: the page draws at once, dimmed (confirming). */
  private drawCopies(): void {
    const copyOf = (source: FinanceSource): unknown => {
      const listed = LISTED[source];
      return listed ? this.lists.peek(listed) : this.lists.kept('finance.' + source);
    };
    const copies = MAIN_SOURCES.map((source) => [source, copyOf(source)] as const);
    if (copies.some(([, value]) => value === null)) return;
    /* Only the main sources: the containers and the Kaslijn's sources answer after the gate opens, so they stay
       empty ("laden") until their own answer instead of showing an old Nog te betalen or Kaslijn at full strength. */
    for (const [source, value] of copies) this.apply(source, value);
    this.confirming.set(true);
  }

  private async loadContainers(): Promise<void> {
    const ticket = ++this.containerTicket;
    this.containersLoading.set(true);
    try {
      await this.reload(['containers']);
    } finally {
      if (ticket === this.containerTicket) this.containersLoading.set(false);
    }
  }

  /**
   * Reads these sources until this read is the one applied: a screen that reacts to the new transaction (its open rest
   * reloads the documents) may start a read meanwhile and win. What follows reads the lists as the server has them now.
   */
  async reloadNow(sources: readonly FinanceSource[]): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const tickets = sources.map((source) => this.requests[source] + 1);
      await this.reload(sources);
      if (sources.every((source, index) => this.requests[source] === tickets[index])) return;
    }
  }

  /** After a bank action: the lines, the receipts, the invoices they touch and the readings. */
  refreshBank(): Promise<void> {
    return this.reload(['statements', 'incoming', 'orders', 'balances', 'bankAccounts']);
  }

  refreshCosts(): Promise<void> {
    return this.reload(['costs', 'recurring']);
  }

  private fetch(source: FinanceSource): Promise<unknown> {
    switch (source) {
      case 'ticaSales': return this.ticaApi.analytics();
      case 'tica': return this.ticaApi.settlements();
      case 'costs': return this.finance.costs();
      case 'recurring': return this.finance.recurringCosts();
      case 'bankAccounts': return this.banking.accounts();
      case 'balances': return this.finance.bankBalances();
      case 'orders': return this.lists.fresh('salesOrders');
      case 'customers': return this.lists.fresh('customers');
      case 'payments': return this.sourcing.purchasePayments();
      /* The server pages at 200; archived files stay on their cost with a tag. */
      case 'attachments': return this.media.allAssets({ targetType: 'COMPANY_COST', includeArchived: true }, 5000).then((page) => page.items);
      case 'incoming': return this.lists.fresh('incomingPayments');
      case 'statements': return this.banking.list();
      case 'containers': return this.sourcing.purchaseOrders();
      case 'parties': return this.finance.costParties();
      case 'fairs': return this.finance.fairs();
      case 'countries': return this.lists.fresh('countries');
      case 'company': return this.sales.company();
      case 'suppliers': return this.sourcing.suppliers();
      case 'financing': return this.fetchFinancing();
      case 'forecasts': return this.cash.forecasts();
      case 'cashSettings': return this.cash.settings();
    }
  }

  /**
   * The partner financings and the advance schedules the Kaslijn counts: one
   * call per financing without a settlement invoice that still has unbilled
   * rows or a concept advance invoice (spec §3).
   */
  private async fetchFinancing(): Promise<{ financing: PartnerFinancing[]; schedules: PartnerAdvanceSchedule[] }> {
    const financing = await this.sourcing.partnerFinancings();
    const wanted = financing.filter((row) => row.settlementInvoiceId == null && ((row.unbilledAdvanceCount ?? 0) > 0
      || row.documents.some((doc) => doc.purpose === 'PARTNER_ADVANCE' && doc.docType === 'FACTUUR' && doc.status === 'CONCEPT')));
    const schedules = await Promise.all(wanted.map((row) => this.sourcing.partnerAdvanceSchedule(row.purchaseOrderId)));
    return { financing, schedules };
  }

  private apply(source: FinanceSource, value: unknown): void {
    switch (source) {
      case 'ticaSales': this.ticaSales.set(value as TicaAnalyticsDay[]); break;
      case 'tica': this.ticaSettlements.set(value as TicaSettlement[]); break;
      case 'costs': this.costs.set(value as CompanyCost[]); break;
      case 'recurring': this.recurring.set(value as RecurringCost[]); break;
      case 'bankAccounts': this.bankAccounts.set(value as BankAccount[]); break;
      case 'balances': this.balances.set(value as BankBalance[]); break;
      case 'orders': this.salesOrders.set(value as SalesOrderView[]); break;
      case 'customers': this.customers.set(value as Customer[]); break;
      case 'payments': this.payments.set(value as PurchasePaymentRow[]); break;
      case 'attachments': this.attachments.set(value as MediaAssetSummary[]); break;
      case 'incoming': this.incomingPayments.set(value as IncomingPaymentRow[]); break;
      case 'statements': this.bankStatements.set(value as BankStatementLine[]); break;
      case 'containers': this.purchaseViews.set(value as PurchaseOrderView[]); break;
      case 'parties': this.costParties.set([...(value as CostParty[])].sort(byName)); break;
      case 'fairs': this.fairs.set([...(value as Fair[])].sort(byLabel)); break;
      case 'countries': this.countries.set(value as Country[]); break;
      case 'company': this.company.set(value as CompanyProfile); break;
      case 'suppliers': this.suppliers.set(value as Supplier[]); break;
      case 'financing': {
        const { financing, schedules } = value as { financing: PartnerFinancing[]; schedules: PartnerAdvanceSchedule[] };
        this.partnerFinancing.set(financing); this.advanceSchedules.set(schedules); break;
      }
      case 'forecasts': this.forecasts.set(value as PurchaseOrderForecast[]); break;
      case 'cashSettings': this.cashSettings.set(value as CashForecastSettings | null); break;
    }
  }

  /* ----------------------------------------------------------- derived */

  /**
   * The one switch for purchase figures. There is no customer-safe mode since
   * fd979b4 (staff always see them); a future one needs only this computed.
   */
  readonly purchaseFiguresVisible = computed(() => true);

  readonly bankLedger = computed(() => reconciledBank(this.balances(), this.bankStatements(), this.incomingPayments(), this.bankAccounts()));
  readonly currentBankEur = computed(() => this.bankLedger().totalEur);
  /** Company costs and container payments side by side; container rows follow their original payment. */
  readonly ledger = computed(() => costLedger(this.costs(), this.purchaseFiguresVisible() ? this.payments() : [], cashTotalOf));

  /** Costs with something still to pay (partly paid ones included), the oldest first: that is the order they should be paid in. */
  readonly openCosts = computed<OpenCost[]>(() => this.costs().filter((cost) => openOf(cost) !== 0)
    .map((cost) => ({ ...cost, openEur: openOf(cost), cashTotalEur: cashTotalOf(cost) }))
    .sort((left, right) => left.date.localeCompare(right.date) || (left.id ?? 0) - (right.id ?? 0)));
  readonly openCostsInclEur = computed(() => round2(this.openCosts().reduce((sum, cost) => sum + cost.openEur, 0)));
  /** Costs of this year whose regime was only derived (the backfill) or is still unknown: 'Btw-regeling bevestigen'. */
  readonly unconfirmedRegimeCount = computed(() => {
    const since = `${this.today().slice(0, 4)}-01-01`;
    return this.costs().filter((cost) => cost.date >= since && (!cost.vatRegimeConfirmed || !cost.vatRegime)).length;
  });
  /** The recurring costs of the coming 30 days: the one horizon of Te betalen. */
  readonly upcoming = computed(() => upcomingRecurring(this.recurring(), this.today(), addDays(this.today(), 30)));
  readonly upcomingInclEur = computed(() => round2(this.upcoming().reduce((sum, row) => sum + row.amountInclEur, 0)));
  /** Definitions whose next occurrence is today or earlier. */
  readonly dueNow = computed(() => this.recurring().filter((definition) => definition.active && !!definition.nextDate && definition.nextDate <= this.today()));
  /** Bank lines without a saved invoice, cost or purchase payment allocation. */
  readonly unlinkedIncomingCount = computed(() => this.bankStatements().filter((line) => this.officialBankLine(line) && !this.archivedBankLine(line) && !settledLine(line)).length);

  /**
   * The work a segment holds that its section's badge counts (Vaste kosten
   * due to be booked, bank lines to link), so the segment can show it too.
   */
  segmentWarn(view: string, tab: string): number {
    if (view === 'costs' && tab === 'recurring') return this.dueNow().length;
    if (view === 'bank' && tab === 'movements') return this.unlinkedIncomingCount();
    return 0;
  }

  /** Sent invoices not yet paid: money on its way in, incl. btw. */
  readonly openInvoices = computed(() => receivableTotals(this.salesOrders()));
  readonly customerNames = computed(() => new Map(this.customers().map((customer) => [customer.id, customer.company])));

  /** Open invoices, and issued credit notes with a tegoed (kind 'credit', money the other way). */
  readonly receivables = computed<ReceivableRow[]>(() => this.salesOrders()
    .filter((view) => (view.order.docType === 'FACTUUR' || view.order.docType === 'CREDITNOTA') && !INACTIVE.has(view.order.status))
    .map((view) => {
      const money = invoiceReceivable(view);
      const credit = view.order.docType === 'CREDITNOTA';
      const purpose: SalesPurpose = view.order.purpose ?? (view.order.partnerPurchaseOrderId ? 'PARTNER_ADVANCE' : 'STANDARD');
      const partner = view.order.purpose ? view.order.purpose !== 'STANDARD' : !!view.order.partnerPurchaseOrderId;
      return {
        key: `invoice:${view.order.id}`, id: view.order.id, number: salesNumber(view.order), customerId: view.order.customerId,
        customer: this.customerNames().get(view.order.customerId ?? -1) ?? '', kind: credit ? 'credit' as const : partner ? 'partner' as const : 'customer' as const,
        purpose, orderDate: view.order.orderDate, ageDays: Math.max(0, daysBetween(view.order.orderDate, this.today())),
        ...this.dueOf(view.order.orderDate, view.order.invoiceDueDate),
        totalEur: view.paymentSummary?.invoiceTotalEur ?? view.priced?.totals?.totalInclVat ?? 0,
        receivedEur: money.receivedEur, remainingEur: credit ? 0 : money.remainingEur, creditEur: credit ? money.creditEur : 0,
        creditedInvoiceId: view.order.creditedInvoiceId ?? view.creditedInvoiceId ?? null, creditedInvoiceNumber: view.creditedInvoiceNumber ?? null, view,
      };
    })
    .filter((row) => row.remainingEur > 0 || row.creditEur > 0)
    .sort((left, right) => left.orderDate.localeCompare(right.orderDate) || left.id - right.id));

  /** An invoice's due date (its own, else invoice date + 30, the forecast's rule) and how many days late it is. */
  private dueOf(orderDate: string, invoiceDueDate: string | null | undefined): { dueDate: string; dueDays: number } {
    const own = invoiceDueDate && /^\d{4}-\d{2}-\d{2}/.test(invoiceDueDate) ? invoiceDueDate.slice(0, 10) : null;
    const dueDate = own ?? addDays(orderDate, 30);
    return { dueDate, dueDays: daysBetween(dueDate, this.today()) };
  }

  readonly incomingThisMonth = computed(() => incomingMoneyTotals(this.incomingPayments(), periodRange('month', this.today()).from, this.today()));

  /* accounts: keys merge, labels are what people read */
  readonly accountOptions = computed(() => this.bankLedger().accounts.filter(account => !account.archived)
    .map((account) => ({ key: account.account, label: account.label }))
    .sort((left, right) => left.label.localeCompare(right.label, 'nl')));
  readonly manualAccountOptions = computed(() => this.accountOptions().filter(option => this.manualAccountAllowed(option.key)));
  readonly hasOdooAccounts = computed(() => this.bankLedger().accounts.some(account => account.source === 'ODOO' && !account.archived));
  readonly archivedAccounts = computed(() => this.bankLedger().accounts.filter(account => account.archived));
  canonicalAccount(key: string | null | undefined): string { return canonicalBankAccount(key, this.bankAccounts()); }
  manualAccountAllowed(key: string): boolean {
    return this.bankLedger().accounts.find(account => account.account === this.canonicalAccount(key))?.manualMovementsAllowed ?? true;
  }
  archivedBankLine(line: BankStatementLine): boolean {
    return this.bankLedger().accounts.find(account => account.account === this.canonicalAccount(line.account))?.archived ?? false;
  }
  officialBankLine(line: BankStatementLine): boolean {
    return line.source === 'ODOO' || this.bankLedger().accounts.find(account => account.account === this.canonicalAccount(line.account))?.source !== 'ODOO';
  }
  /** Readable account names, for the older pickers. */
  readonly accounts = computed(() => this.accountOptions().map((option) => option.label));
  readonly accountsView = computed(() => this.bankLedger().accounts.filter(account => !account.archived).map((account) => ({
    ...account,
    ageDays: account.checkedAt ? Math.max(0, daysBetween(paymentLocalDay({ receivedAt: account.checkedAt, timeZone: account.reading?.timeZone || BANK_ZONE }), this.today())) : null,
    /* "Telt mee in de kasprognose": missing (an older server, an account without a row) is true. */
    countsInCash: this.bankAccounts().find((row) => row.key === account.account)?.countsInCash !== false,
  })));

  accountLabel(key: string | null | undefined): string {
    if (!key) return '';
    if (key === NO_ACCOUNT) return 'Geen rekening';
    const normalised = this.canonicalAccount(key);
    return this.bankLedger().accounts.find((option) => option.account === normalised)?.label ?? key;
  }

  /** Files per cost id. */
  readonly attachmentsByCost = computed(() => {
    const map = new Map<number, MediaAssetSummary[]>();
    for (const asset of this.attachments()) {
      for (const link of asset.links ?? []) {
        if (link.targetType === 'COMPANY_COST') map.set(link.targetId, [...(map.get(link.targetId) ?? []), asset]);
      }
    }
    return map;
  });
  readonly documentedIds = computed(() => new Set(this.attachmentsByCost().keys()));

  attachmentsFor(costId: number | null | undefined): MediaAssetSummary[] {
    return costId ? this.attachmentsByCost().get(costId) ?? [] : [];
  }

  /* payables: costs, containers and recurring in one list */
  readonly containerPayables = computed(() => (this.purchaseFiguresVisible() ? containerPayables(this.purchaseViews()) : []));
  /* Container terms are dated by the Kaslijn's own rule (containerDates), so Binnenkort and the Kaslijn agree. */
  readonly payables = computed(() => payablesFor({
    openCosts: this.openCosts(), upcoming30: this.upcoming(), containerRows: this.containerPayables(), today: this.today(), containerDates: this.containerDates(),
  }));
  readonly payableTotals = computed(() => payableTotals(this.payables()));
  /** The Kaslijn's day of every open container row, by its payables key (Te betalen dates its terms with it). */
  readonly containerDates = computed(() => containerDueDates(this.cashInput()));
  /** The Vooruitblik: computed in one place (cash-forecast-input), so Bank, Kasprognose and Analyse never disagree. */
  readonly outlook = computed(() => vooruitblikOf({
    today: this.today(), bankAccounts: this.bankAccounts(), balances: this.balances(), statements: this.bankStatements(), incomingPayments: this.incomingPayments(),
    ticaSettlements: this.ticaSettlements(), costs: this.costs(), recurring: this.recurring(), purchaseViews: this.purchaseFiguresVisible() ? this.purchaseViews() : [], salesOrders: this.salesOrders(),
  }));

  /* ------------------------------------------------- cash: Kaslijn, running saldo */

  /** The server knows the 2026-10-16 round (buffer, classification, follow the bank, due dates, accounts that count). */
  readonly cashRound = computed(() => this.cashSettings() !== null);
  /** "Niet deze" on a "Lijkt al betaald" match; per browser (cash-dismissed.ts). */
  readonly dismissed = signal<string[]>(readDismissed());
  dismiss(key: string): void { this.dismissed.set(addDismissed(key)); }
  /** The forecast input from everything this page loads; Kosten & bank loads complete statements and no products (no scenario). */
  readonly cashInput = computed(() => cashForecastInput({
    today: this.today(), bankAccounts: this.bankAccounts(), balances: this.balances(), statements: this.bankStatements(), incomingPayments: this.incomingPayments(),
    ticaSettlements: this.ticaSettlements(), costs: this.costs(), recurring: this.recurring(), purchaseViews: this.purchaseViews(), purchasePayments: this.payments(), suppliers: this.suppliers(),
    salesOrders: this.salesOrders(), customers: this.customers(), advanceSchedules: this.advanceSchedules(), company: this.company(),
    ticaSales: this.ticaSales(), forecasts: this.forecasts(), settings: this.cashSettings(), products: null, statementsFrom: null,
  }));
  /** The Kaslijn span in weeks (weeks= on Bank, 8 by default). */
  readonly kaslijnWeeks = computed(() => this.location().weeks ?? 8);
  /** The base forecast of the Kaslijn: no sales, no scenario, 28 days of bank behind it. */
  readonly kaslijn = computed(() => buildCashForecast(this.cashInput(), {
    horizonEnd: addDays(this.today(), this.kaslijnWeeks() * 7), scenario: false, includeStock: false, rulesOff: [], openQuotesOn: false,
    defaults: NO_DEFAULTS, dismissed: this.dismissed(), pastDays: 28,
  }));
  /** The saldo after every bank movement, per account and over the active accounts (the register's Saldo column). */
  readonly running = computed(() => runningBalances(this.cashInput().movements, this.cashInput().accounts));
  /** Saldo einde dag of one day: one account (its key) or every active account ('' or null). */
  dayEndEur(day: string, account: string | null = null): number | null {
    const input = this.cashInput();
    const keys = account ? [this.canonicalAccount(account)] : input.accounts.filter((row) => !row.archived && !row.labelOnly).map((row) => row.key);
    return dayEndBalances(input.movements, input.accounts, keys, day, day).get(day) ?? null;
  }
  /** A line's local day in its own zone (Odoo lines: the booking day). */
  lineDay(line: Pick<BankStatementLine, 'bookedAt' | 'timeZone'>): string {
    return paymentLocalDay({ receivedAt: line.bookedAt, timeZone: line.timeZone });
  }

  /** The cost payments on a line, with their cost: what the cost pattern learns from. */
  private readonly costPaymentLines = computed(() => this.costs().flatMap((cost) => (cost.payments ?? [])
    .filter((payment) => payment.bankStatementLineId != null && cost.id !== null)
    .map((payment) => ({ lineId: payment.bankStatementLineId!, costId: cost.id!, category: cost.category, party: cost.party ?? null, description: cost.description, date: payment.paidOn }))));
  /** Incoming Peppol/Odoo bills not booked yet, and Claude's stored answers by line: BankMatchState keeps them (2026-12-08). */
  readonly odooBills = signal<OdooBill[]>([]);
  readonly aiPicks = signal<ReadonlyMap<number, BankAiAnswer>>(new Map());
  /**
   * Every cost with something open, for the sets of several costs on one transaction (2026-12-17). A cost with nothing open whose only
   * payment has no transaction (a set that was taken off) counts with that payment: POST …/cost-payments links it again.
   */
  private readonly openCostRows = computed(() => this.costs().filter((cost) => cost.id != null && !cost.ticaSettlementId)
    .map((cost) => {
      const open = openOf(cost), payments = cost.payments ?? [];
      return { cost, openEur: open !== 0 ? open : payments.length === 1 && payments[0].bankStatementLineId == null ? payments[0].amountEur : 0 };
    }).filter((row) => row.openEur !== 0));
  /** What the suggestions are built from (§3.8): the unlinked official lines of the active accounts and their candidates; a partly linked one as its open rest. */
  readonly suggestionInput = computed<SuggestionInput>(() => {
    const lines = this.linkLines().filter((line) => this.officialBankLine(line) && !this.archivedBankLine(line));
    const containers = this.containerPayables();
    const supplierNames = new Map(this.suppliers().filter((row) => row.id != null).map((row) => [row.id!, row.name]));
    return {
      lines, costs: this.costs(), sales: this.salesOrders(), containers, purchasePayments: this.payments(), odooBills: this.odooBills(), ai: this.aiPicks(), openCosts: this.openCostRows(),
      customerName: (id) => this.customerNames().get(id ?? -1) ?? '', costPaymentsLinkedLines: this.costPaymentLines(),
      accountLabel: (key) => this.accountLabel(key), categoryLabel, lineDay: (line) => this.lineDay(line), today: this.today(),
      accountKey: (key) => this.canonicalAccount(key),
      supplierOf: (orderId) => supplierNames.get(this.purchaseViews().find((view) => view.order.id === orderId)?.order.supplierId ?? -1) ?? '',
      targets: (line) => bankAllocationTargets(line.amountEur, this.costs(), this.salesOrders(), containers, (id) => this.customerNames().get(id ?? -1) ?? '',
        cashTotalOf, openOf, (id) => {
          const order = this.purchaseViews().find((view) => view.order.id === id)?.order;
          return { party: supplierNames.get(order?.supplierId ?? -1) ?? '', date: order?.orderDate ?? '' };
        }),
    };
  });
  /** The best match per unlinked official line of an active account (§3.8). */
  readonly suggestions = computed<Map<number, LineSuggestion>>(() => lineSuggestions(this.suggestionInput()));

  /* bank links: hard by payment, soft by marker */
  readonly lineMarkers = computed(() => lineMarkers(this.bankStatements()));
  /** One row per payment of every cost (a legacy paid cost without rows counts whole), plus the container payments. */
  private readonly paidOutgoings = computed<PaidOutgoing[]>(() => {
    const rows: PaidOutgoing[] = [];
    for (const row of this.ledger()) {
      if (row.cost) {
        const cost = row.cost;
        const payments = cost.payments ?? [];
        for (const payment of payments) {
          if (!payment.id || payment.settlementOffset) continue;
          rows.push({ kind: 'kostbetaling' as MarkerKind, id: payment.id, paidOn: payment.paidOn, amountEur: payment.amountEur,
            linkedLineId: payment.bankStatementLineId ?? null, legacyCostId: payments.length === 1 ? cost.id : null, row, costId: cost.id });
        }
        if (!payments.length && row.paidOn && cost.id && !cost.ticaSettlementId) {
          rows.push({ kind: 'kost' as MarkerKind, id: cost.id, paidOn: row.paidOn, amountEur: row.amountEur, linkedLineId: cost.bankStatementLineId ?? null, row, costId: cost.id });
        }
      } else if (row.payment && row.paidOn && !row.payment.creditOffset && row.payment.origin == null) {
        // A credit offset left no bank: never 'zonder bankkoppeling', never in the attention count or the matching.
        rows.push({ kind: 'containerbetaling' as MarkerKind, id: row.payment.id, paidOn: row.paidOn, amountEur: row.amountEur,
          linkedLineId: row.payment.bankStatementLineId ?? null, row, costId: null });
      }
    }
    return rows;
  });
  readonly unbankedSince = computed(() => unbankedSinceDay(this.bankLedger().accounts.filter(account => !account.archived).flatMap((account) => account.reading ? [{
    day: account.reading.asOfAt ? paymentLocalDay({ receivedAt: account.reading.asOfAt, timeZone: account.reading.timeZone || BANK_ZONE }) : account.reading.date,
    endOfDay: !account.reading.asOfAt,
  }] : []), this.today()));
  /** Paid, but no bank line after the last check: 'Nog niet op de bank'. */
  readonly unbanked = computed(() => unbankedOutgoings(this.paidOutgoings(), this.bankStatements().filter(line => this.officialBankLine(line)), this.hasOdooAccounts() ? '0000-01-01' : this.unbankedSince())
    .sort((left, right) => (right.paidOn ?? '').localeCompare(left.paidOn ?? '')));
  /** Receipts on an active Odoo account that no line carries yet: "Betalingen zonder transactie" lists them with the unbanked payments. */
  readonly pendingReceipts = computed(() => {
    const linked = new Set(this.bankStatements().map(line => line.salesPaymentId));
    return this.incomingPayments().filter(payment => !linked.has(payment.id) && this.bankLedger().accounts.some(account => account.source === 'ODOO'
      && !account.archived && account.account === this.canonicalAccount(payment.bankAccount)));
  });
  /** The bank line that holds a paid row, by 'kostbetaling#7', 'kost#12' (a cost's only payment answers to both) or 'containerbetaling#3'. */
  readonly bankedLines = computed(() => {
    const map = new Map<string, BankStatementLine>();
    const lines = new Map(this.bankStatements().map((line) => [line.id, line]));
    for (const [row, line] of matchOutgoings(this.paidOutgoings(), this.bankStatements().filter(line => this.officialBankLine(line)))) {
      const full = lines.get(line.id);
      if (!full) continue;
      map.set(`${row.kind}#${row.id}`, full);
      if (row.legacyCostId) map.set(`kost#${row.legacyCostId}`, full);
    }
    return map;
  });

  /** How much of a cost's payments the bank holds: by hard link, marker or amount match. */
  paymentsBanked(cost: CompanyCost): 'none' | 'some' | 'all' {
    const payments = cost.payments ?? [];
    if (!payments.length) return cost.id && this.bankedLines().has(`kost#${cost.id}`) ? 'all' : 'none';
    const banked = this.bankedLines();
    return paymentsBanked(payments.map((payment) => ({ bankStatementLineId: payment.bankStatementLineId ?? (payment.id && banked.has(`kostbetaling#${payment.id}`) ? banked.get(`kostbetaling#${payment.id}`)!.id : null) })));
  }

  /** The account label of the last payment that is on the bank; '' when none is. */
  bankedOn(cost: CompanyCost): string {
    const banked = this.bankedLines();
    const payments = [...(cost.payments ?? [])].sort((left, right) => left.paidOn.localeCompare(right.paidOn) || (left.id ?? 0) - (right.id ?? 0));
    for (const payment of payments.reverse()) {
      const line = payment.id ? banked.get(`kostbetaling#${payment.id}`) : undefined;
      if (line) return this.accountLabel(line.account);
    }
    const legacy = cost.id ? banked.get(`kost#${cost.id}`) : undefined;
    return legacy ? this.accountLabel(legacy.account) : '';
  }

  /** The bank line a linked receipt went into, by receipt id. */
  private readonly lineByReceipt = computed(() => new Map(this.bankStatements()
    .filter((line) => line.salesPaymentId !== null).map((line) => [line.salesPaymentId!, line])));

  /** The account a receipt counts on: its own, else the one of the bank line it was linked to. */
  receiptAccountKey(row: { id: number; bankAccount?: string | null }): string {
    return this.canonicalAccount(this.lineByReceipt().get(row.id)?.account || row.bankAccount);
  }

  /** Receipts on invoices on no account at all, not even through a bank line: they never count in the bank. */
  readonly receiptsWithoutAccount = computed(() => uniqueIncomingPayments(this.incomingPayments())
    .filter((row) => !this.receiptAccountKey(row as IncomingPaymentRow)));

  /**
   * The return due next (defaultReturnPeriod: the closed quarter until its filing day) for the VAT reminder: its deadline, figures and pending lines; booked when a VAT
   * payment of the quarter is on the bank (the forecast's own rule, cashInput().paidVatPeriods).
   */
  readonly vatDue = computed<VatDueInput>(() => {
    const { year, quarter } = defaultReturnPeriod(this.today());
    const result = this.vatReturnFor(year, quarter);
    return { year, quarter, deadline: result.filingDeadline, refundEur: result.totals.refundEur, payableEur: result.totals.payableEur,
      pending: result.unconfirmedCount + result.unknown.length + result.openClearanceCount,
      booked: this.cashInput().paidVatPeriods.includes(`${year}-Q${quarter}`) };
  });

  readonly attention = computed(() => {
    const containersNow = this.containerPayables().filter((row) => row.bucket === 'now');
    const unassigned = this.receiptsWithoutAccount();
    const unbanked = this.unbanked();
    return financeAttention({
      today: this.today(),
      openCosts: this.openCosts().map((cost) => ({ date: cost.date, openEur: cost.openEur, dueDate: cost.dueDate ?? null })),
      unconfirmedRegimes: { count: this.unconfirmedRegimeCount() },
      dueNowCount: this.dueNow().length,
      containerNow: { count: containersNow.length, eur: round2(containersNow.reduce((sum, row) => sum + row.remainingEur, 0)) },
      bankLines: this.bankStatements().filter(line => this.officialBankLine(line) && !this.archivedBankLine(line)),
      receiptsWithoutAccount: { count: unassigned.length, eur: round2(unassigned.reduce((sum, row) => sum + row.amountEur, 0)) },
      accounts: this.accountsView().map((account) => ({ key: account.account, label: account.label, hasReading: !!account.reading, ageDays: account.ageDays })),
      unbanked: { count: unbanked.length, eur: round2(unbanked.reduce((sum, row) => sum + row.amountEur, 0)) },
      costs: this.costs().map((cost) => ({ date: cost.date, recurringCostId: cost.recurringCostId, documented: cost.id !== null && this.documentedIds().has(cost.id) })),
      receivables: this.receivables().map((row) => ({ orderDate: row.orderDate, remainingEur: row.remainingEur, dueDate: row.dueDate, number: row.number, customer: row.customer })),
      vatDue: this.vatDue(),
      openCredits: { count: this.openInvoices().creditNoteCount, eur: round2(this.receivables().filter((row) => row.kind === 'credit').reduce((sum, row) => sum + row.creditEur, 0)) },
    });
  });

  /** Container rows the Uitgaven › Containers list and the inspector read from. */
  paymentsFor(orderId: number): PurchasePaymentRow[] {
    return this.payments().filter((payment) => payment.orderId === orderId).sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.id - a.id);
  }

  /** Lines that mark a container payment by text only ('containerbetaling #id'): older than the hard link. */
  private readonly containerMarkerLines = computed(() => {
    const map = new Map<number, BankStatementLine>();
    for (const line of this.bankStatements()) {
      for (const marker of this.lineMarkers().get(line.id) ?? []) {
        if (marker.kind === 'containerbetaling' && !map.has(marker.id)) map.set(marker.id, line);
      }
    }
    return map;
  });
  /** A container payment's bank line: the hard link, else an older line's marker; never a guess by amount (as the order screens). */
  readonly containerPaymentLine = (row: PurchasePaymentRow): { accountLabel: string; day: string; lineId: number | null } | null => {
    const line = row.bankStatementLineId != null
      ? this.bankStatements().find((item) => item.id === row.bankStatementLineId) : this.containerMarkerLines().get(row.id);
    if (!line) return row.bankStatementLineId != null ? { accountLabel: '', day: '', lineId: row.bankStatementLineId } : null;
    return { accountLabel: this.accountLabel(line.account), day: bankTransactionDay(line), lineId: line.id };
  };
  /** One container as invoices → terms → payments, for Uitgaven › Containers and the inspector. */
  containerTree(view: PurchaseOrderView): PayeeBranch[] {
    return containerPaymentTree(view, this.payments(), this.containerPaymentLine,
      (stream) => reconciliationStatusLabel(stream, stream.payee === 'SUPPLIER' ? view.reconciliation?.supplierInstalments : undefined));
  }
  /** 'Bestand ↗' of a container invoice: the purchase document's file. */
  async openPurchaseFile(orderId: number, documentId: number, name: string): Promise<void> {
    try { saveBlob(await this.sourcing.documentFile(orderId, documentId), name || 'factuur'); }
    catch (failure) { this.ui.toast(messageOf(failure, 'Bestand openen mislukt'), 'err'); }
  }
  /** Delen beside 'Bestand ↗' (where files can be shared: sharing.stored): the same file, to the share sheet. */
  readonly storedShare = this.sharing.stored;
  sharePurchaseFile(orderId: number, documentId: number, name: string): void {
    void this.sharing.shareFetched(`po-doc:${orderId}:${documentId}`, () => this.sourcing.documentFile(orderId, documentId), name || 'factuur');
  }

  readonly categoryName = (code: string): string => CONTAINER_PAYMENT_CATEGORIES.find((category) => category.code === code)?.label ?? categoryLabel(code);

  /* channels: the built-in ones and the fairs, which are channel codes too */
  private readonly fairLabels = computed(() => new Map(this.fairs().map((fair) => [fair.code.trim().toUpperCase(), fair.label])));
  /** The channel pickers: every fair (active, or inactive but still on a cost) flagged by hint 'Beurs', then the built-in channels that are no fair. */
  readonly channelChoices = computed<SalesChannel[]>(() =>
    mergeChannels(SALES_CHANNELS, this.fairs(), [...this.costs(), ...this.recurring()].map((row) => row.salesChannel)));
  /** What a channel code is called: the fair's name when it is one, else the sales label. */
  readonly channelName = (code: string | null | undefined): string => this.fairLabels().get((code ?? '').trim().toUpperCase()) ?? channelLabel(code);

  /* countries and company settings the regime fields and the return read */
  /** The supplier country picker: the short built-in list (BE first), then every other country the sales side knows, by name. */
  readonly countryChoices = computed<CountryChoice[]>(() => {
    const known = new Set(SUPPLIER_COUNTRIES.map((row) => row.code));
    const extra = this.countries().map((row) => ({ code: row.code.toUpperCase(), name: row.name })).filter((row) => !known.has(row.code))
      .sort((left, right) => left.name.localeCompare(right.name, 'nl'));
    return [...SUPPLIER_COUNTRIES, ...extra];
  });
  /** Our limited fiscal representative in the Netherlands, named on the 86/55 rows. */
  readonly representativeName = computed(() => this.company()?.fiscalRepresentativeName?.trim() || null);

  /* "Aan wie": the stored list, and the names the bookings know */
  private readonly partyByKey = computed(() => costPartyLookup(this.costParties()));
  /** Per name key: how often it was booked, and the defaults of the newest cost or recurring cost on it (outgoing bank lines only count). */
  private readonly partyBookings = computed(() => {
    const memory = new Map<string, PartyBooking>();
    const note = (raw: string | null | undefined, date: string, defaults: { category: string; vatPct: number | null; salesChannel: string | null } | null): void => {
      const canonical = this.partyByKey().get(partyKey(raw));
      const key = partyKey(canonical?.name ?? raw);
      if (!key) return;
      const name = canonical?.name ?? (raw ?? '').trim().replace(/\s+/g, ' ');
      const known = memory.get(key);
      if (!known) {
        memory.set(key, { name, count: 1, lastDate: date, category: defaults?.category ?? null, vatPct: defaults?.vatPct ?? null, salesChannel: defaults?.salesChannel ?? null });
        return;
      }
      known.count += 1;
      if (defaults && date >= known.lastDate) Object.assign(known, { name, lastDate: date, category: defaults.category, vatPct: defaults.vatPct, salesChannel: defaults.salesChannel });
    };
    for (const cost of this.costs()) note(cost.party, cost.date, cost);
    for (const row of this.recurring()) note(row.party, row.startDate, row);
    for (const line of this.bankStatements()) if (line.amountEur < 0) note(line.counterparty, paymentLocalDay({ receivedAt: line.bookedAt, timeZone: line.timeZone }), null);
    return memory;
  });
  /** The suggestions of an "Aan wie" field: the stored names with their defaults, then the names only seen in bookings. */
  readonly partySuggestions = computed<PartyCandidate[]>(() => {
    const bookings = this.partyBookings();
    const stored = this.costParties().map((party) => {
      const count = bookings.get(partyKey(party.name))?.count ?? 0;
      return { name: party.name, stored: true, count, detail: this.partyDetail(party) || (count ? `${count} ${count === 1 ? 'kost' : 'kosten'}` : undefined) };
    });
    const seen = [...bookings.entries()].filter(([key]) => !this.partyByKey().has(key))
      .map(([, row]) => ({ name: row.name, stored: false, count: row.count, detail: `${row.count} ${row.count === 1 ? 'kost' : 'kosten'}` }));
    return [...stored, ...seen];
  });
  /**
   * The Leverancier field of "Factuur boeken" (2026-12-17): the Aan wie names and the goods suppliers of Leveranciers
   * together; a supplier reads "Leverancier · land" and carries its id (also when an Aan wie has the same name).
   */
  readonly invoicePartySuggestions = computed<PartyCandidate[]>(() => {
    const rows = this.partySuggestions().map((row) => ({ ...row }));
    for (const supplier of this.suppliers()) {
      if (supplier.id == null || !supplier.name.trim()) continue;
      const detail = ['Leverancier', supplier.country ? countryName(supplier.country, this.countryChoices()) : ''].filter(Boolean).join(' · ');
      const same = rows.find((row) => partyKey(row.name) === partyKey(supplier.name));
      if (same) Object.assign(same, { supplierId: supplier.id, detail, stored: true });
      else rows.push({ name: supplier.name, stored: true, count: 0, detail, supplierId: supplier.id });
    }
    return rows;
  });

  /** The supplier of Leveranciers with exactly this name (case and spaces ignored). */
  supplierNamed(name: string | null | undefined): Supplier | null {
    const key = partyKey(name);
    if (!key) return null;
    const rows = this.suppliers().filter((row) => row.id != null);
    const near = rows.filter((row) => sameLongName(row.name, name));
    return rows.find((row) => partyKey(row.name) === key) ?? (near.length === 1 ? near[0] : null);
  }

  /** Per name key: this year's costs (count, total excl. btw) and the last cost date, for the Aan wie list and sheet. */
  readonly partyFigures = computed(() => {
    const year = this.today().slice(0, 4);
    const map = new Map<string, PartyFigures>();
    for (const cost of this.costs()) {
      const key = partyKey(this.costPartyFor(cost.party)?.name ?? cost.party);
      if (!key) continue;
      const row = map.get(key) ?? { count: 0, exclEur: 0, lastDate: null };
      if (cost.date.startsWith(year)) {
        row.count += 1;
        row.exclEur = round2(row.exclEur + (Number.isFinite(cost.amountExclEur) ? cost.amountExclEur : 0));
      }
      if (!row.lastDate || cost.date > row.lastDate) row.lastDate = cost.date;
      map.set(key, row);
    }
    return map;
  });

  /** "Beurs & stand · 21 % · TICA": the defaults a stored name carries, or '' when it has none. */
  partyDetail(party: CostParty): string {
    return [party.category ? categoryLabel(party.category) : '', party.vatPct !== null && party.vatPct !== undefined ? `${party.vatPct} %` : '',
      party.salesChannel ? this.channelName(party.salesChannel) : ''].filter(Boolean).join(' · ');
  }

  /** The stored name behind what was typed, when there is one. */
  costPartyFor(name: string | null | undefined): CostParty | null {
    return this.partyByKey().get(partyKey(name)) ?? null;
  }

  /** What a cost to this name takes over: the stored defaults, else the newest booking's; null for an unknown name. */
  partyDefaultsFor(name: string | null | undefined): PartyPrefill | null {
    const key = partyKey(name);
    if (!key) return null;
    const stored = this.partyByKey().get(key);
    if (stored) return { name: stored.name, category: stored.category, vatPct: stored.vatPct, salesChannel: stored.salesChannel, stored: true };
    const seen = this.partyBookings().get(key);
    return seen ? { name: seen.name, category: seen.category, vatPct: seen.vatPct, salesChannel: seen.salesChannel, stored: false } : null;
  }

  partyFiguresFor(name: string | null | undefined): PartyFigures {
    return this.partyFigures().get(partyKey(this.costPartyFor(name)?.name ?? name)) ?? { count: 0, exclEur: 0, lastDate: null };
  }

  /* ------------------------------------------------------- page chrome */

  readonly inspect = signal<InspectTarget | null>(null);
  private readonly inspectParents = signal<InspectTarget[]>([]);
  private readonly inspectOrigin = signal<string | null>(null);
  readonly inspectorBackLabel = computed(() => {
    const parent = this.inspectParents().at(-1);
    return parent ? `Terug naar ${this.inspectTitle(parent)}` : this.inspectOrigin() || this.inspectorOriginLabel();
  });
  private inspectorOriginLabel(): string {
    const location = this.location();
    if (location.view === 'bank' && location.tab === 'movements') return 'Terug naar transacties';
    const tab = FINANCE_TABS[location.view].find(item => item.id === location.tab);
    const label = location.view === 'costs' ? tab?.label : financeSection(location.view).label;
    return `Terug naar ${(label || 'overzicht').toLocaleLowerCase('nl-BE')}`;
  }
  readonly menu = signal<FinanceMenu | null>(null);
  readonly helpOpen = signal(false);
  readonly shortcutsOpen = signal(false);
  readonly packageOpen = signal(false);
  /** The quarter 'Pakket' on Analyse opens the package sheet with. */
  readonly packagePreset = signal<{ year: number; quarter: number } | null>(null);
  /** What the cost sheet should open on: the regime disclosure ('Btw-regeling wijzigen…'); the sheet reads it once. */
  readonly costSheetFocus = signal<'regime' | null>(null);

  openPackage(preset: { year: number; quarter: number } | null = null): void {
    this.packagePreset.set(preset);
    this.packageOpen.set(true);
  }
  /** The account key whose balance history is open. */
  readonly historyAccount = signal<string | null>(null);

  /** A bank line that a link, booking or undo just changed: its row flashes once (user actions only, never on load). */
  readonly flashLine = signal<number | null>(null);
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  flash(lineId: number): void {
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashLine.set(lineId);
    this.flashTimer = setTimeout(() => { this.flashTimer = null; this.flashLine.set(null); }, 900);
  }

  /** Transacties: the manual registrations an Odoo account keeps aside ("Eerdere registraties"), shown on request. */
  readonly showHistorical = signal(false);
  readonly historicalCount = computed(() => {
    const account = this.location().account ? this.canonicalAccount(this.location().account) : '';
    return this.bankStatements().filter((line) => !this.officialBankLine(line) && (!account || this.canonicalAccount(line.account) === account)).length;
  });

  /** An account's ⋯: the four account actions plus "Telt mee in de kasprognose" (the card, the band and the phone hero). */
  accountMenu(account: ReturnType<FinanceState['accountsView']>[number], anchor: MenuPoint | null): void {
    const a = account;
    this.openMenu({ title: a.label, anchor, cancelLabel: anchor ? '' : 'Sluiten',
      items: [
        { id: 'manage', label: 'Rekeninggegevens en beheer', iconName: 'pencil' },
        { id: 'check', label: a.reading ? 'Saldo controleren' : 'Beginsaldo invullen', iconName: 'tick' },
        { id: 'history', label: 'Saldogeschiedenis', iconName: 'recent' },
        ...(a.reading ? [{ id: 'fix', label: 'Saldo corrigeren', iconName: 'pencil' }] : []),
        ...(this.cashRound() ? [{ id: 'counts', label: 'Telt mee in de kasprognose', iconName: 'bank', checked: a.countsInCash, divider: true }] : []),
      ],
      pick: (id) => {
        if (id === 'manage') this.bankAccountEditor.set({ key: a.account, label: a.label, source: a.source, archived: a.archived, aliases: a.aliases,
          odooJournalId: a.odooJournalId, manualMovementsAllowed: a.manualMovementsAllowed });
        else if (id === 'check') this.checkOrFill(a.account);
        else if (id === 'history') this.historyAccount.set(a.account);
        else if (id === 'fix') this.openBank(a.reading);
        else if (id === 'counts') this.setCountsInCash(a.account, !a.countsInCash);
      } });
  }
  readonly outlookOpen = signal(false);

  constructor() {
    /*
     * ?line=<id> opens that bank transaction (it wins over ?cost=<id>), ?cost=<id> inspects that cost, and an arriving
     * ?container=<id> (Containers on that container) inspects that container too, once: closing it leaves the filter;
     * leaving the section closes the inspector.
     */
    let section = '';
    let container: number | null = null;
    effect(() => {
      const location = this.location();
      untracked(() => {
        const here = `${location.view}/${location.tab}/${location.view === 'bank' ? location.account : ''}`;
        const open = this.inspect();
        const arriving = location.container !== null && location.container !== container;
        container = location.container;
        if (location.line) { if (open?.kind !== 'line' || open.id !== location.line) this.inspect.set({ kind: 'line', id: location.line }); }
        else if (location.cost) this.inspect.set({ kind: 'cost', id: location.cost });
        else if (arriving && location.container !== null) this.inspectItem({ kind: 'container', id: location.container });
        else if (here !== section || open?.kind === 'line' || (open?.kind === 'cost' && location.view === 'costs' && location.tab === 'company')) this.clearInspector();
        if (location.view !== 'analysis') this.analysisPushed = false;
        /* "Gezocht vanuit" belongs to the search it describes: gone once Transacties is left or searches something else. */
        if (this.searchedFrom() !== null && (location.view !== 'bank' || location.tab !== 'movements' || location.q !== this.searchedQuery)) this.searchedFrom.set(null);
        section = here;
      });
    });

    /* The phone home's '+' hands over a photo to book or a movement to note; the movement form waits for the accounts. */
    const request = this.intake.take();
    /* A mail's PDF (B6: /costs?factuur=<attachmentId>, from Mail on the web and native): read with his own rights, then
       like a drop. The address is written back without it, so a reload does not read it again. */
    const attachment = Number(this.route.snapshot.queryParamMap.get('factuur'));
    if (!request && Number.isSafeInteger(attachment) && attachment > 0) this.mailFile = this.readMailFile(attachment);
    /* A shared invoice (Gedeeld, /costs?gedeeld=<item>): its file, pictures as their one A4 PDF, and the reading the
       server kept when it was shared, so the popup opens filled without reading it again. */
    const shared = Number(this.route.snapshot.queryParamMap.get('gedeeld'));
    if (!request && !this.mailFile && Number.isSafeInteger(shared) && shared > 0) this.sharedFile = this.readSharedFile(shared);
    /* A photo waits for InvoiceReadingState (provided beside this state), which reads it like a drop and opens the cost. */
    if (request?.kind === 'cost') this.intakeFiles = request.files;
    else if (request?.kind === 'movement') {
      const waiting = effect(() => {
        if (!this.loadedAt()) return;
        untracked(() => this.openMovement());
        waiting.destroy();
      });
    }
  }

  /** A mail's PDF on its way (B6), until InvoiceReadingState takes it. */
  private mailFile: Promise<File | null> | null = null;
  takeMailFile(): Promise<File | null> | null {
    const file = this.mailFile;
    this.mailFile = null;
    return file;
  }

  private async readMailFile(id: number): Promise<File | null> {
    const user = this.auth.user()?.username;
    try {
      const file = await this.inbox.attachmentFile(id);
      if (file.size > 20 * 1024 * 1024 || await file.slice(0, 5).text() !== '%PDF-' || this.auth.user()?.username !== user) throw new Error('pdf');
      return file;
    } catch {
      this.ui.toast('De pdf uit de mail kon niet worden geopend.', 'err');
      return null;
    }
  }

  /** A shared invoice on its way (Gedeeld), until InvoiceReadingState takes it. */
  private sharedFile: Promise<SharedInvoice | null> | null = null;
  takeSharedFile(): Promise<SharedInvoice | null> | null {
    const file = this.sharedFile;
    this.sharedFile = null;
    return file;
  }

  private async readSharedFile(id: number): Promise<SharedInvoice | null> {
    const user = this.auth.user()?.username;
    try {
      const item = await this.sharedFiles.item(id);
      const first = item.files[0];
      if (!first) throw new Error('empty');
      const pictures = item.files.every((file) => /^image\//i.test(file.contentType));
      const assetId = pictures ? item.pdfAssetId ?? (await this.sharedFiles.pdf(id)).assetId : first.assetId;
      const blob = await this.media.download(assetId);
      const type = pictures ? 'application/pdf' : first.contentType || blob.type;
      const name = pictures ? `${(item.title || first.name).replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)}.pdf` : first.name;
      const reading = item.reading === 'READY' ? await this.sharedFiles.reading(id).catch(() => null) : null;
      if (this.auth.user()?.username !== user) throw new Error('user');
      return { itemId: id, file: new File([blob], name, { type }), reading };
    } catch {
      this.ui.toast('Het gedeelde bestand kon niet worden geopend.', 'err');
      return null;
    }
  }

  /** The phone home's '+' photo, until InvoiceReadingState takes it. */
  private intakeFiles: File[] | null = null;
  takeIntakeFiles(): File[] | null {
    const files = this.intakeFiles;
    this.intakeFiles = null;
    return files;
  }

  /**
   * Every route to the inspector. On Uitgaven › Bedrijfskosten the address
   * carries the cost (?cost=<id>), so a cost goes through it and anything
   * else first takes the cost off it; elsewhere the target is set directly.
   */
  inspectItem(target: InspectTarget): void {
    this.inspectOrigin.set(this.inspectorOriginLabel());
    this.inspectParents.set([]);
    this.selectInspector(target);
  }

  /** Related records keep a small detail trail; closing still returns to the original list. */
  inspectRelated(target: InspectTarget): void {
    const current = this.inspect();
    if (current?.kind === target.kind && current.id === target.id) return;
    if (!this.inspectOrigin()) this.inspectOrigin.set(this.inspectorOriginLabel());
    if (current) this.inspectParents.update(parents => [...parents, current]);
    this.selectInspector(target);
  }

  backInspector(): void {
    const parents = this.inspectParents();
    const parent = parents.at(-1);
    if (!parent) { this.closeInspector(); return; }
    this.inspectParents.set(parents.slice(0, -1));
    this.selectInspector(parent);
  }

  private selectInspector(target: InspectTarget): void {
    const location = this.location();
    /* A transaction has an address: Back, a shared link and a toast's 'Bekijken' return to it. */
    if (target.kind === 'line') {
      if (location.line !== target.id) this.go({ line: target.id }, 'push');
      else this.inspect.set(target);
      return;
    }
    /*
     * line= wins the inspector and cost= (only ever on Facturen & kosten)
     * comes back with the next address change (the location effect), so
     * anything else first takes them off the address; Back to a transaction
     * pushes line= again (above).
     */
    const company = location.view === 'costs' && location.tab === 'company';
    if (target.kind === 'cost' && company) {
      if (location.cost !== target.id || location.line) this.go({ cost: target.id, line: null });
      else this.inspect.set(target);
      return;
    }
    if (location.cost || location.line) this.go({ cost: null, line: null });
    this.inspect.set(target);
  }

  /** What the inspector head and the phone detail sheet call the item: its description, number or name. */
  inspectTitle(target: InspectTarget): string {
    switch (target.kind) {
      case 'cost': return this.costs().find((row) => row.id === target.id)?.description || 'Kost';
      case 'container': {
        const order = this.purchaseViews().find((view) => view.order.id === target.id)?.order;
        const payment = order ? null : this.payments().find((row) => row.orderId === target.id);
        return order ? containerName(order) : payment ? containerName({ id: payment.orderId, number: payment.orderNumber, alias: payment.orderAlias }) : 'Container';
      }
      case 'invoice': return this.receivables().find((row) => row.id === target.id)?.number ?? 'Document';
      case 'line': return 'Transactie';
      default: return this.recurring().find((row) => row.id === target.id)?.name || 'Vaste kost';
    }
  }

  /* Analyse is a sub-screen on a phone: pushed from Overzicht or ⋯, and its back button pops it. */
  private analysisPushed = false;

  openAnalysis(): void {
    if (this.location().view === 'analysis') return;
    this.analysisPushed = true;
    this.go({ view: 'analysis' }, 'push');
  }

  /** Analyse › Btw-aangifte on a quarter; from a phone it is a pushed sub-screen like Analyse. */
  openVatReturn(year: number, quarter: number): void {
    if (this.location().view !== 'analysis') this.analysisPushed = true;
    this.go({ view: 'analysis', tab: 'vat', year: String(year), quarter: String(quarter) as FinanceLocation['quarter'] }, 'push');
  }

  /* ------------------------------------------------------- vat return */

  /** The return of a quarter from the loaded costs, sales documents and containers (the latter may still be loading). */
  vatReturnFor(year: number, quarter: number): VatReturn {
    const documented = this.documentedIds();
    const importVatDeferred = this.company()?.importVatDeferred ?? false;
    return vatReturn(year, quarter,
      this.costs().map((cost) => returnLineOf(cost, (cost.id !== null && documented.has(cost.id)) || !!cost.ticaSettlementId)),
      salesDocLines(this.salesOrders(), (id) => this.customerNames().get(id ?? -1) ?? ''),
      containerLines(this.purchaseViews(), { importVatDeferred, representative: this.representativeName() }),
      { importVatDeferred, today: this.today(), ticaSettlements: this.ticaSettlements(), ticaSales: this.ticaSales() });
  }

  /** The Btw tile's return: the same quarter as the VAT reminder and the Btw-aangifte (defaultReturnPeriod). */
  readonly vatReturnCurrent = computed(() => {
    const { year, quarter } = defaultReturnPeriod(this.today());
    return this.vatReturnFor(year, quarter);
  });

  leaveAnalysis(): void {
    if (this.analysisPushed) this.browserLocation.back();
    else this.go({ view: 'bank' });
  }

  closeInspector(): void {
    const location = this.location();
    if (location.cost || location.line) this.go({ cost: null, line: null });
    this.clearInspector();
  }

  /** Opens a transaction (desk inspector, phone sheet) by its address; push, so Back returns. */
  openLine(id: number): void {
    this.inspectItem({ kind: 'line', id });
  }

  private clearInspector(): void {
    this.inspect.set(null);
    this.inspectParents.set([]);
    this.inspectOrigin.set(null);
  }

  openMenu(menu: FinanceMenu): void {
    this.menu.set(menu);
  }

  /** Links out push history, so Back returns to the same list and filters. */
  openContainer(orderId: number): void {
    void this.router.navigate(['/purchasing', orderId], { queryParams: { section: 'ledger' } });
  }

  /** Partner money comes in on the container's payments block. */
  openPartnerContainer(orderId: number): void {
    void this.router.navigate(['/purchasing', orderId], { queryParams: { section: 'payments' } });
  }

  openInvoice(salesOrderId: number): void {
    void this.router.navigate(['/sales', salesOrderId]);
  }

  /** TICA's settlements (btw-aangifte, Vooruitblik 'netto te ontvangen'): the Afrekeningen tab, not today's sales. */
  openTica(): void { void this.router.navigate(['/tica'], { queryParams: { tab: 'afrekeningen' } }); }

  openTicaSettlement(id: number): void { void this.router.navigate(['/tica'], { queryParams: { settlement: id } }); }

  /** The row menu of a company cost: right-click on a desk, long press or 'Meer' on a phone. */
  costMenu(cost: CompanyCost, anchor: MenuPoint | null): void {
    if (cost.ticaSettlementId) {
      this.openMenu({ title: cost.description, items: [{ id: 'tica', label: 'TICA-afrekening openen', iconName: 'document' }], anchor,
        pick: () => this.openTicaSettlement(cost.ticaSettlementId!), cancelLabel: anchor ? '' : 'Annuleren' });
      return;
    }
    const open = this.inspect();
    const regimeItems: ContextMenuItem[] = !cost.vatRegime ? [{ id: 'regime-pick', label: 'Btw-regeling kiezen…', iconName: 'pencil' }]
      : !cost.vatRegimeConfirmed ? [{ id: 'regime-ok', label: 'Btw-regeling klopt', iconName: 'tick' }, { id: 'regime-pick', label: 'Btw-regeling wijzigen…', iconName: 'pencil' }] : [];
    const items: ContextMenuItem[] = [
      ...(open?.kind === 'cost' && open.id === cost.id ? [] : [{ id: 'open', label: 'Openen', iconName: 'eye' }]),
      { id: 'edit', label: 'Bewerken', iconName: 'pencil' },
      openOf(cost) !== 0 ? { id: 'pay', label: 'Betaald zetten…', iconName: 'tick' } : { id: 'unpaid', label: 'Weer open zetten', iconName: 'restore' },
      ...regimeItems,
      { id: 'duplicate', label: 'Dupliceren', iconName: 'copy' },
      { id: 'document', label: 'Document toevoegen…', iconName: 'clip' },
      ...(this.mailCostSearch() && cost.id && cost.party?.trim() && !this.attachmentsFor(cost.id).length ? [{ id: 'mail', label: 'Zoek in mail', iconName: 'mail' }] : []),
      { id: 'amount', label: 'Kopieer bedrag', iconName: 'copy' },
      { id: 'delete', label: 'Verwijderen', iconName: 'trash', danger: true, divider: true },
    ];
    this.openMenu({ title: cost.description, items, anchor, cancelLabel: anchor ? '' : 'Annuleren', pick: (id) => {
      if (id === 'open') this.inspectItem({ kind: 'cost', id: cost.id! });
      else if (id === 'edit') this.openCost(cost);
      else if (id === 'pay') this.openPay([cost]);
      else if (id === 'unpaid') void this.markUnpaid(cost);
      else if (id === 'regime-ok') void this.confirmRegime([cost]);
      else if (id === 'regime-pick') this.openCost(cost, [], { regime: true });
      else if (id === 'duplicate') this.duplicateCost(cost);
      else if (id === 'document') void this.pickFiles().then((files) => this.attach(cost.id!, files));
      else if (id === 'mail') this.mailCostSearch()?.(cost);
      else if (id === 'amount') void this.copyAmount(cashTotalOf(cost));
      else if (id === 'delete') this.deleteCost(cost);
    } });
  }

  /** The row menu of a recurring definition. */
  recurringMenu(definition: RecurringCost, anchor: MenuPoint | null): void {
    const items: ContextMenuItem[] = [
      { id: 'edit', label: 'Bewerken', iconName: 'pencil' },
      definition.active ? { id: 'pause', label: 'Pauzeren', iconName: 'recent' } : { id: 'resume', label: 'Hervatten', iconName: 'repeat' },
      { id: 'delete', label: 'Verwijderen', iconName: 'trash', danger: true, divider: true },
    ];
    this.openMenu({ title: definition.name, items, anchor, cancelLabel: anchor ? '' : 'Annuleren', pick: (id) => {
      if (id === 'edit') this.openRecurring(definition);
      else if (id === 'pause' || id === 'resume') this.setRecurringActive(definition, id === 'resume');
      else if (id === 'delete') this.deleteRecurring(definition);
    } });
  }

  async copyAmount(amount: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(amount.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      this.ui.toast('Bedrag gekopieerd');
    } catch {
      this.ui.toast('Kopiëren lukt niet in deze browser', 'err');
    }
  }

  /** A file dialog without a form: resolves with the chosen files (or none). */
  pickFiles(accept = 'application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt'): Promise<File[]> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = accept;
      input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
      input.addEventListener('cancel', () => resolve([]), { once: true });
      input.click();
    });
  }

  /* ------------------------------------------------------------- costs */

  readonly costDraft = signal<CompanyCost | null>(null);
  /** Counts the openings of the cost popup: each gets a fresh one, so nothing of an earlier invoice stays in it. */
  readonly costOpening = signal(0);
  /** "Vervalt op" refused after the rest of the cost was saved (§3.13): shown under the field, the sheet stays open. */
  readonly costDueError = signal('');
  /** The existing bank row that opened a new manual cost; never create a second bank movement for it. */
  readonly costBankTransaction = signal<BankStatementLine | null>(null);
  /** A lost response must resend the exact original operation, including after closing and reopening its form; `part` too (2026-12-17). */
  readonly costBankCreatePending = signal<{ requestId: string; line: BankStatementLine; cost: CompanyCost; files: readonly File[]; part: boolean } | null>(null);
  readonly costBankCreateConflict = signal('');
  /** A save without an answer may be booked after all: until the costs and the containers were read again, every new booking asks them first. */
  readonly saveUnsure = signal(false);
  async recheckBooked(): Promise<boolean> {
    await this.reload(['costs', 'containers']);
    const sure = !this.sourceErrors(['costs', 'containers']).length;
    if (sure) this.saveUnsure.set(false);
    return sure;
  }
  /** Files picked before the cost exists (the '+' photo, a drop); they go up after the first save. */
  readonly costFiles = signal<File[]>([]);
  /**
   * The open new cost came from Boeken als Bankkosten / Rente: the bank statement is its document, so it books without
   * a file (owner rule 2026-12-10: no other new cost books without its invoice, or a "Bonnetje zonder factuur" by hand).
   */
  readonly costStatementDocument = signal(false);
  /**
   * A container invoice the popup just saved on a transaction that does not simply equal it (2026-12-17): the detail of
   * that line opens its own linking step with this container's payee chosen, then clears this. Linking stays his click.
   */
  readonly containerToLink = signal<{ lineId: number; orderId: number; payee: Payee } | null>(null);
  /** "Zoek in mail" on a cost (2026-12-10): set by MailInvoiceState while the server can search his mail; the cost menu offers it. */
  readonly mailCostSearch = signal<((cost: CompanyCost) => void) | null>(null);
  private duplicating = false;
  /** Dupliceren: the original's documents, linked to the copy once it is booked (a forwarder's invoice booked line by line). */
  readonly costCarriedDocuments = signal<MediaAssetSummary[]>([]);

  /** The cost form; `regime: true` opens it on the Btw-regeling disclosure. */
  openCost(cost: CompanyCost | null, files: readonly File[] = [], options: { regime?: boolean } = {}): void {
    if (cost?.ticaSettlementId) { this.openTicaSettlement(cost.ticaSettlementId); return; }
    this.duplicating = false;
    this.costCarriedDocuments.set([]);
    this.costBankTransaction.set(null);
    this.costStatementDocument.set(false);
    this.costFiles.set([...files]);
    this.costSheetFocus.set(options.regime ? 'regime' : null);
    this.costDueError.set('');
    this.costOpening.update((count) => count + 1);
    this.costDraft.set(cost ? { ...cost } : blankCost(this.today()));
  }

  /**
   * "Boeken" on a cost pattern (§3.8; the row, the swipe and the phone's
   * "Boek"): the cost registration of this transaction starts from the latest
   * cost of that pattern.
   */
  bookPattern(line: BankStatementLine, costId: number): void {
    const cost = this.costs().find((item) => item.id === costId);
    if (!cost) { this.openCostFromBank(line); return; }
    // A partly linked transaction books its open rest (2026-12-17).
    const gross = Math.abs(this.lineToLink(line).amountEur), vat = cost.vatPct ?? 0;
    this.openCostFromBank(line, { category: cost.category, description: cost.description, party: cost.party || line.counterparty || null,
      vatPct: cost.vatPct, vatRegime: cost.vatRegime, vatRegimeConfirmed: !!cost.vatRegime, supplierCountry: cost.supplierCountry, costKind: cost.costKind,
      expenseType: cost.expenseType, vatDeductiblePct: cost.vatDeductiblePct, taxDeductiblePct: cost.taxDeductiblePct, salesChannel: cost.salesChannel,
      amountInclEur: gross, amountExclEur: Math.round((gross / (1 + vat / 100)) * 100) / 100 });
  }

  /**
   * Starts from known cash facts only; the document must supply its VAT
   * treatment and invoice date. `prefill` starts from more: Bankkosten and
   * Rente (Boeken als), or the latest cost of a cost pattern. `files` are
   * queued on the sheet ("Factuur of bon zelf opladen" picks them first).
   * `statement`: Bankkosten / Rente, whose document is the bank statement.
   */
  openCostFromBank(line: BankStatementLine, prefill: Partial<CompanyCost> = {}, files: readonly File[] = [], options: { statement?: boolean } = {}): void {
    if (this.saving()) return;
    /* A transaction that carries a part already opens on what is still open on it (2026-12-17). */
    const current = this.lineToLink(line);
    const registration = this.costBankCreatePending();
    if (registration) {
      if (registration.line.id !== line.id) {
        this.ui.toast('Bevestig eerst de vorige kostregistratie. Open daarvoor dezelfde banktransactie.', 'err'); return;
      }
      this.openCost({ ...registration.cost, paidOn: bankTransactionDay(registration.line) }, registration.files);
      this.costBankTransaction.set(registration.line);
      return;
    }
    const pending = this.bankCostLinkPending();
    if (pending) {
      const cost = this.costs().find(row => row.id === pending.costId);
      if (cost) this.paySheet.set({ costs: [cost] });
      this.ui.toast('Rond eerst de bewaarde kost en haar bankkoppeling af. Er wordt geen tweede kost aangemaakt.', 'err');
      return;
    }
    if (!Number.isFinite(current.amountEur) || current.amountEur >= 0 || current.allocated || current.salesPaymentId != null || this.archivedBankLine(current)) {
      this.ui.toast('Kies een vrije uitgaande transactie van een actieve bankrekening.', 'err');
      return;
    }
    const day = bankTransactionDay(current), gross = -current.amountEur;
    /* A card payment names the card holder as counterparty: the merchant is the party (2026-12-17). */
    const title = bankTextOf(current).title;
    const party = CARD_PAYMENT.test(current.reference ?? '') || (current.counterparty ?? '').trim() ? (title === 'Banktransactie' || title === 'Kaartbetaling' ? '' : title) : '';
    this.openCost({ ...blankCost(day), date: day, paidOn: day, description: party.slice(0, 300), party: party.slice(0, 200) || null,
      /* The bank text is no invoice number: only one it names ('FACTUUR 3024508'); a statement line keeps its text. */
      reference: (options.statement ? (current.reference ?? '').slice(0, 100) : invoiceNumberIn(current.reference ?? '')) || null, amountExclEur: gross, amountInclEur: gross,
      vatPct: null, vatRegime: null, vatRegimeConfirmed: false, supplierCountry: null,
      costKind: null, expenseType: null, vatDeductiblePct: null, taxDeductiblePct: null, ...prefill }, files, { regime: !prefill.vatRegime });
    this.costBankTransaction.set(current);
    this.costStatementDocument.set(options.statement === true);
  }

  /** The original's documents onto the copy (same files, one more link each); a failure leaves the copy without them and says so. */
  private async linkCarried(costId: number, assets: readonly MediaAssetSummary[]): Promise<void> {
    try {
      for (const asset of assets) await this.media.addLink(asset.id, { targetType: 'COMPANY_COST', targetId: costId, role: 'INTERNAL' });
      await this.reload(['attachments']);
    } catch (failure: unknown) {
      this.ui.toast(`De kost is geboekt, de factuur van het origineel niet: ${messageOf(failure, 'voeg ze opnieuw toe')}`, 'err');
    }
  }

  /** A copy dated today, open, not tied to a recurring definition; its payments, due day and payment reference stay with the original, its documents come along. */
  duplicateCost(cost: CompanyCost): void {
    const { payments: _payments, paidEur: _paid, openEur: _open, cashTotalEur: _cash, bankStatementLineId: _line, paymentReference: _reference, ...rest } = cost;
    this.openCost({ ...rest, id: null, date: this.today(), dueDate: null, paidOn: null, recurringCostId: null, createdAt: null,
      /* An investment is written off from its own invoice: the start follows the new date. */
      ...(cost.costKind === 'INVESTMENT' ? { depreciationStart: this.today() } : {}) });
    this.duplicating = true;
    this.costCarriedDocuments.set(cost.id ? this.attachmentsFor(cost.id) : []);
  }

  /**
   * Books or corrects a cost. With a picked bank transaction the cost is
   * linked to it (the transaction is the payment); a cost that becomes paid
   * without one gets a toast that offers the movement form ('Op de bank
   * noteren'). Since 2026-10-16 the form notes no bank line by itself.
   */
  async saveCost(draft: CompanyCost, options: { bankTransaction?: BankStatementLine | null; /** What follows the toast; then no bank movement is offered. */ note?: string | null;
    /** The cost is one part of the transaction, the rest stays to link (2026-12-17); the rest of a transaction always is. */ part?: boolean;
    /** The toast's button instead of 'Op de bank noteren' ("Rest van deze factuur boeken"). */ action?: { label: string; run: () => void } } = {}): Promise<CompanyCost | null> {
    if (this.saving()) return null;
    if (!draft.id && options.bankTransaction) return this.createCostFromBank(draft, options.bankTransaction, options.part === true || isRest(options.bankTransaction), options.action);
    const pending = this.bankCostLinkPending();
    if (options.bankTransaction && pending) {
      const cost = this.costs().find(row => row.id === pending.costId);
      if (cost) this.paySheet.set({ costs: [cost] });
      this.ui.toast('De kost is al bewaard. Probeer de openstaande bankkoppeling opnieuw; maak geen nieuwe kost.', 'err');
      return null;
    }
    const part = !!options.bankTransaction && (options.part === true || isRest(options.bankTransaction));
    if (options.bankTransaction && !part && !bankAmountsMatch(-options.bankTransaction.amountEur, cashTotalOf(draft))) {
      this.ui.toast('Het totaal inclusief btw mag maximaal € 0,02 afwijken van de gekozen banktransactie. Gebruik Betaling noteren voor een deelbetaling.', 'err'); return null;
    }
    this.saving.set(true);
    const before = draft.id ? this.costs().find((row) => row.id === draft.id) : null;
    /* An answer closes the popup it belongs to, never one he opened meanwhile. */
    const opening = this.costOpening(), copied = this.costCarriedDocuments();
    try {
      if (!draft.id) draft = { ...draft, party: await this.mendedParty(draft.party) };
      const body: CompanyCost = { ...draft, ...(options.bankTransaction ? { paidOn: null } : {}), party: draft.party || null, reference: draft.reference || null, notes: draft.notes || null,
        amountInclEur: Number.isFinite(draft.amountInclEur as number) && (draft.amountInclEur as number) !== 0 ? draft.amountInclEur : null };
      this.costDueError.set('');
      let saved = draft.id ? await this.finance.updateCost(draft.id, body) : await this.finance.createCost(body);
      this.costs.update((rows) => (draft.id ? rows.map((row) => (row.id === saved.id ? saved : row)) : [saved, ...rows]));
      /*
       * "Vervalt op" is the server's own on a PUT (2026-10-16): a changed due date goes through its endpoint after the save.
       * The PUT is in by then (the list shows it); a refused date keeps the sheet open with the reason under the field.
       */
      if (draft.id && this.cashRound() && (draft.dueDate ?? null) !== (saved.dueDate ?? null)) {
        try {
          saved = await this.finance.setCostDueDate(draft.id, draft.dueDate ?? null);
          this.costs.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
        } catch (failure: unknown) {
          this.costDueError.set(`De andere wijzigingen zijn bewaard, de vervaldag niet: ${messageOf(failure, 'probeer opnieuw')}`);
          return null;
        }
      }
      const text = this.duplicating && !draft.id ? 'Kost gedupliceerd' : draft.id ? 'Kost bewaard' : 'Kost geboekt';
      const carried = !draft.id && saved.id ? copied : [];
      if (opening === this.costOpening()) this.costCarriedDocuments.set([]);
      if (carried.length && saved.id) void this.linkCarried(saved.id, carried);
      /* A cost that just became paid can go onto the bank in one more tap, or right away when the form said so. */
      const newlyPaid = !!saved.paidOn && !before?.paidOn && !!saved.id;
      this.duplicating = false;
      if (options.bankTransaction && saved.id) {
        this.bankCostLinkPending.set({ costId: saved.id, line: options.bankTransaction });
        this.bankCostLinkError.set('');
        try {
          const line = await this.banking.addCostPayment(options.bankTransaction.id, saved.id, false, part);
          this.bankStatements.update(rows => [line, ...rows.filter(row => row.id !== line.id)]);
          this.bankCostLinkPending.set(null);
          void this.refreshBank(); void this.refreshCosts();
          const open = openOfLine(line);
          this.ui.toast(open ? `Kost bewaard · nog ${formatEuro(Math.abs(open))} te koppelen` : 'Kost bewaard en banktransactie gekoppeld', 'ok');
      this.flash(line.id);
        } catch (failure) {
          this.bankCostLinkError.set(`Kost bewaard. De bankbetaling kon nog niet worden bevestigd: ${messageOf(failure, 'Probeer opnieuw.')} Opnieuw proberen maakt geen extra betaling.`);
          this.paySheet.set({ costs: [saved] });
        }
      } else {
        this.ui.toast(options.note ? `${text}. ${options.note}` : text, 'ok', options.action ?? (newlyPaid && !options.note ? { label: 'Op de bank noteren', run: () => this.openMovement(this.costMovement(saved)) } : undefined));
      }
      if (opening === this.costOpening()) { this.costDraft.set(null); this.costBankTransaction.set(null); }
      /* The server learned the name; the Aan wie list follows. */
      if (saved.party) void this.reload(['parties']);
      return saved;
    } catch (failure: unknown) {
      if (!draft.id && unanswered(failure)) this.saveUnsure.set(true);
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * The name a new cost is booked on (2026-12-17): when the list holds it as the bank cut it ('Ea Ncode.Nl'), that entry
   * takes the whole spelling first, so no second name appears; the server renames its bookings along. Failing that, the
   * stored name is used.
   */
  private async mendedParty(name: string | null): Promise<string | null> {
    const wanted = name?.trim() ?? '', stored = wanted ? this.costPartyFor(wanted) : null;
    if (!stored?.id || !isCutName(stored.name, wanted)) return name;
    try {
      const saved = await this.finance.updateCostParty(stored.id, { ...stored, name: wanted });
      this.costParties.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
      const old = partyKey(stored.name);
      this.costs.update((rows) => rows.map((row) => (partyKey(row.party) === old ? { ...row, party: saved.name } : row)));
      return saved.name;
    } catch { return stored.name; }
  }

  /**
   * `part` (2026-12-17): the cost is one part of the transaction, at most what is still open on it, and the rest stays to
   * link. A waiting registration keeps its own flag: the retry is the same request.
   */
  private async createCostFromBank(draft: CompanyCost, line: BankStatementLine, part = false, action?: { label: string; run: () => void }): Promise<CompanyCost | null> {
    const pending = this.costBankCreatePending();
    const asPart = pending ? pending.part : part;
    const fits = asPart ? Math.round(cashTotalOf(draft) * 100) <= Math.round(-line.amountEur * 100) + 2 && cashTotalOf(draft) > 0 : bankAmountsMatch(-line.amountEur, cashTotalOf(draft));
    if (line.amountEur >= 0 || !fits) {
      this.ui.toast(asPart ? `De factuur is hoger dan wat op deze transactie nog te koppelen is (${formatEuro(-line.amountEur)}).`
        : 'Kies een uitgaande banktransactie die maximaal € 0,02 van het factuurtotaal verschilt.', 'err'); return null;
    }
    const cost: CompanyCost = { ...draft, id: null, paidOn: null, party: (pending ? draft.party : await this.mendedParty(draft.party)) || null,
      reference: draft.reference || null, notes: draft.notes || null,
      amountInclEur: Number.isFinite(draft.amountInclEur as number) && draft.amountInclEur !== 0 ? draft.amountInclEur : null };
    if (pending && (pending.line.id !== line.id || JSON.stringify(pending.cost) !== JSON.stringify(cost))) {
      this.ui.toast('De vorige registratie is nog niet bevestigd. Open dezelfde banktransactie opnieuw en bevestig de oorspronkelijke gegevens.', 'err'); return null;
    }
    const opening = this.costOpening(), copied = this.costCarriedDocuments();
    const operation = pending ?? { requestId: crypto.randomUUID(), line, cost, files: [...this.costFiles()], part: asPart };
    this.costBankCreatePending.set(operation);
    this.costBankCreateConflict.set('');
    this.saving.set(true);
    try {
      const result = await this.finance.createCostFromBank(line.id, { requestId: operation.requestId, cost: operation.cost, ...(operation.part ? { part: true } : {}) });
      this.costs.update(rows => [result.cost, ...rows.filter(row => row.id !== result.cost.id)]);
      this.bankStatements.update(rows => [result.line, ...rows.filter(row => row.id !== result.line.id)]);
      this.costBankCreatePending.set(null);
      /* Only the popup this answer belongs to closes, never one he opened meanwhile. */
      if (opening === this.costOpening()) { this.costBankTransaction.set(null); this.costDraft.set(null); this.costCarriedDocuments.set([]); }
      this.duplicating = false;
      if (copied.length && result.cost.id) void this.linkCarried(result.cost.id, copied);
      /* A part: what is still open on the transaction, to link next. */
      const open = operation.part ? openOfLine(result.line) : 0;
      this.ui.toast(open ? `Kost geboekt · nog ${formatEuro(Math.abs(open))} te koppelen` : 'Kost bewaard en banktransactie gekoppeld', 'ok', action);
      void this.refreshBank(); void this.refreshCosts();
      if (result.cost.party) void this.reload(['parties']);
      return result.cost;
    } catch (failure: unknown) {
      const status = failure && typeof failure === 'object' && 'status' in failure ? Number(failure.status) : 0;
      // A validation rejection precedes every write; uncertain outcomes keep their immutable retry identity.
      if (status === 400 || status === 422) this.costBankCreatePending.set(null);
      if (unanswered(failure)) { this.saveUnsure.set(true); void this.recheckBooked(); }
      if (status === 409) this.costBankCreateConflict.set(messageOf(failure, 'Deze banktransactie heeft intussen een andere registratie. Vernieuw de banktransactie om de bestaande koppeling te bekijken.'));
      this.ui.toast(messageOf(failure, 'De registratie kon niet worden bevestigd. Probeer opnieuw; dezelfde kostregistratie wordt hergebruikt.'), 'err');
      return null;
    } finally { this.saving.set(false); }
  }

  /** A definite conflict may abandon its local draft after a fresh bank read; financial records are never undone. */
  async reviewCostBankConflict(): Promise<void> {
    const operation = this.costBankCreatePending();
    if (!operation || !this.costBankCreateConflict() || this.saving()) return;
    this.saving.set(true);
    try {
      await this.reload(['statements', 'costs', 'incoming', 'orders', 'payments']);
      const errors = this.sourceErrors(['statements', 'costs']);
      if (errors.length) { this.ui.toast(errors.join(' · '), 'err'); return; }
      const line = this.bankStatements().find(row => row.id === operation.line.id);
      /* A transaction may carry several costs (2026-12-17): the one of this registration first. */
      const onLine = this.costs().filter(row => row.bankStatementLineId === operation.line.id || row.payments?.some(payment => payment.bankStatementLineId === operation.line.id));
      const cost = onLine.find(row => (row.reference ?? '') === (operation.cost.reference ?? '') && row.description === operation.cost.description) ?? onLine[0];
      this.costBankCreatePending.set(null); this.costBankCreateConflict.set('');
      this.costBankTransaction.set(null); this.costDraft.set(null);
      this.go({ view: 'bank', tab: 'movements', account: line?.account ?? operation.line.account, q: '', link: '', dir: '', period: 'all', from: '', to: '' });
      this.ui.toast((line?.allocated || line?.salesPaymentId ? 'De bestaande bankkoppeling is opnieuw geladen.' : 'De banktransactie is opnieuw geladen. Controleer de eerdere registratie.')
        + (operation.files.length ? ' De gekozen bestanden zijn nog niet geüpload.' : ''), 'ok',
        cost?.id ? { label: 'Kost bekijken', run: () => this.inspectItem({ kind: 'cost', id: cost.id! }) } : undefined);
    } finally { this.saving.set(false); }
  }

  /** The bank movement that goes with a payment on a cost (its amount and day), or with what is still open on it; the marker finds it back. */
  costMovement(cost: CompanyCost, payment: CostPayment | null = null): MovementPrefill {
    const marker = payment?.id ? bankMarker('kostbetaling', payment.id) : cost.id ? bankMarker('kost', cost.id) : null;
    const amount = payment ? payment.amountEur : openOf(cost) || cashTotalOf(cost);
    return { direction: amount < 0 ? 'INCOMING' : 'OUTGOING', amount: Math.abs(amount), day: payment?.paidOn ?? cost.paidOn ?? this.today(),
      counterparty: (cost.party ?? '').slice(0, 300),
      reference: marker ? this.markedReference(cost.reference || cost.description, marker) : cost.reference || cost.description };
  }

  /** The payment a bank line covers, by the line's marker or hard link; the bank panel opens its cost. */
  costOfPayment(paymentId: number): CompanyCost | null {
    return this.costs().find((cost) => (cost.payments ?? []).some((payment) => payment.id === paymentId)) ?? null;
  }

  private markedReference(text: string | null, marker: string): string {
    const head = (text ?? '').trim().slice(0, 500 - marker.length - 3);
    return head ? `${head} · ${marker}` : marker;
  }

  deleteCost(cost: CompanyCost): void {
    if (cost.ticaSettlementId) { this.openTicaSettlement(cost.ticaSettlementId); return; }
    if (!cost.id) return;
    const bank = this.backToLink([cost]);
    this.ui.confirm({
      title: 'Kost verwijderen',
      message: `${escapeHtml(cost.description)} van ${escapeHtml(displayDay(cost.date))} verdwijnt uit de boeken.${bank}`,
      confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      try {
        await this.finance.deleteCost(cost.id!);
        this.costs.update((rows) => rows.filter((row) => row.id !== cost.id));
        this.costDraft.set(null);
        if (this.inspect()?.kind === 'cost' && this.inspect()?.id === cost.id) this.closeInspector();
        this.ui.toast('Kost verwijderd');
        if (bank) void this.refreshBank();
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      }
    });
  }

  /** The delete question's word on the bank: the server takes the payments off with the cost, so what they were linked to is to link again. '' without a link. */
  private backToLink(costs: readonly CompanyCost[]): string {
    const lines = new Set(costs.flatMap((cost) => [cost.bankStatementLineId, ...(cost.payments ?? []).map((payment) => payment.bankStatementLineId)]).filter((id) => !!id)).size;
    return !lines ? '' : ` ${lines === 1 ? 'De banktransactie staat' : `De ${lines} banktransacties staan`} daarna weer bij Te koppelen.`;
  }

  /* ------------------------------------------------------ attachments */

  private async reloadAttachments(): Promise<void> {
    await this.reload(['attachments']);
  }

  /** The invoice or receipt goes into the library, filed under Kosten / year, and hangs on this cost. */
  async attach(costId: number, files: readonly File[]): Promise<void> {
    if (!files.length) return;
    this.uploading.set(true);
    let done = 0;
    try {
      for (const file of files) {
        /* A photo of the receipt goes up as a PDF. */
        const result = await this.media.upload(await imageAsPdf(file));
        await this.media.addLink(result.asset.id, { targetType: 'COMPANY_COST', targetId: costId, role: 'INTERNAL' });
        done += 1;
      }
      this.ui.toast(done === 1 ? 'Document bij de kost gezet' : `${done} documenten bij de kost gezet`, 'ok');
    } catch (failure: unknown) {
      this.ui.toast(`${messageOf(failure, 'Opladen mislukt').replace(/\.$/, '')}. De kost blijft bewaard; voeg de ontbrekende bestanden opnieuw toe.`, 'err',
        { label: 'Kost bekijken', run: () => this.inspectItem({ kind: 'cost', id: costId }) });
    } finally {
      await this.reloadAttachments();
      this.uploading.set(false);
    }
  }

  /** Files being cut loose right now; their × is disabled so a double click sends one call. */
  readonly detaching = signal<ReadonlySet<number>>(new Set());

  /** Cuts the file loose from the cost; the file itself stays in the library. */
  async detach(asset: MediaAssetSummary, costId: number): Promise<void> {
    const link = (asset.links ?? []).find((row) => row.targetType === 'COMPANY_COST' && row.targetId === costId);
    if (!link || this.detaching().has(asset.id)) return;
    this.detaching.update((ids) => new Set([...ids, asset.id]));
    try {
      await this.media.removeLink(asset.id, link.id);
      await this.reloadAttachments();
      this.ui.toast('Document losgemaakt');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Losmaken mislukt'), 'err');
    } finally {
      this.detaching.update((ids) => new Set([...ids].filter((id) => id !== asset.id)));
    }
  }

  async openAttachment(asset: MediaAssetSummary): Promise<void> {
    try {
      saveBlob(await this.media.download(asset.id), asset.originalFilename || asset.name);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Openen mislukt'), 'err');
    }
  }

  /** Delen beside a cost's document: its original, under the name its download has. */
  shareAttachment(asset: MediaAssetSummary): void {
    void this.sharing.shareFetched(`asset:${asset.id}:${asset.currentVersionId}`, () => this.media.download(asset.id),
      asset.originalFilename || asset.name, asset.contentType);
  }

  /* --------------------------------------------------------------- pay */

  readonly paySheet = signal<{ costs: CompanyCost[]; existingPayment?: CostPayment } | null>(null);

  openPay(costs: readonly CompanyCost[]): void {
    const open = costs.filter((cost) => !!cost.id && !cost.ticaSettlementId && openOf(cost) !== 0);
    if (!open.length) {
      this.ui.toast(costs.length === 1 ? 'Deze kost is al betaald' : 'Deze kosten zijn al betaald');
      return;
    }
    this.bankCostLinkError.set('');
    this.paySheet.set({ costs: open });
  }

  openBankCostPayment(cost: CompanyCost, payment: CostPayment): void {
    if (cost.ticaSettlementId || payment.settlementOffset) return;
    this.bankCostLinkError.set('');
    this.paySheet.set({ costs: [cost], existingPayment: payment });
  }

  deferBankCostLink(): void {
    this.bankCostLinkPending.set(null); this.bankCostLinkError.set(''); this.paySheet.set(null);
    this.ui.toast('Je kunt de banktransactie later koppelen. Controleer de betalingen op deze kost voordat je handmatig een betaling toevoegt.');
  }

  /** The account this device remembered for 'Bankbeweging noteren' (its stored `on` is ignored since 2026-10-16). */
  payToBank(): PayToBankPreference {
    return readPayToBank(globalThis.localStorage);
  }

  /** A phone swipe opens the same payment sheet, including existing bank transactions. */
  swipePay(cost: CompanyCost): void {
    if (!this.busy() && !this.saving()) this.openPay([cost]);
  }

  /**
   * Pays what is still open on each cost on a day, one by one under the busy
   * lock (the server writes one payment per cost). The toast offers to undo
   * it. No bank line is noted here: a picked transaction is the movement, a
   * manual one goes through 'Bankbeweging noteren' (2026-10-16).
   */
  async markPaid(costs: readonly CompanyCost[], options: PayOptions): Promise<boolean> {
    const targets = costs.filter((cost) => !!cost.id && !cost.ticaSettlementId && openOf(cost) !== 0);
    if (!targets.length || this.busy()) return false;
    const done: PaidEntry[] = [];
    let firstError = '';
    this.busy.set(true);
    this.progress.set({ done: 0, total: targets.length });
    try {
      for (const cost of targets) {
        try {
          const saved = await this.finance.markCostPaid(cost.id!, options.paidOn);
          this.replaceCost(saved);
          const payment = newPaymentOf(cost, saved);
          done.push({ cost: saved, paidOn: options.paidOn, paymentId: payment?.id ?? null, line: null });
        } catch (failure: unknown) {
          firstError ||= messageOf(failure, 'Betaald zetten mislukt');
        }
        this.progress.update((progress) => progress && { ...progress, done: progress.done + 1 });
      }
    } finally {
      this.busy.set(false);
      this.progress.set(null);
    }
    this.paySheet.set(null);
    if (!done.length) {
      this.ui.toast(firstError || 'Betaald zetten mislukt', 'err');
      return false;
    }
    if (done.length < targets.length) {
      this.ui.toast(`${done.length} van ${targets.length} gelukt; ${firstError}`, 'err');
      void this.refreshCosts();
      return true;
    }
    const text = done.length === 1
      ? `${done[0].cost.description} betaald op ${shortDay(options.paidOn)}`
      : `${done.length} kosten betaald op ${shortDay(options.paidOn)}`;
    this.ui.toast(text, 'ok', { label: 'Ongedaan maken', run: () => void this.undoPaid(done) });
    return true;
  }

  /**
   * Notes one payment on a cost (less, the whole remainder or more than it).
   * The cost comes back with its payments and what is still open.
   */
  async addPayment(cost: CompanyCost, options: { paidOn: string; amountEur: number; note?: string | null }): Promise<boolean> {
    if (!cost.id || this.saving()) return false;
    this.saving.set(true);
    try {
      const saved = await this.finance.addCostPayment(cost.id, { paidOn: options.paidOn, amountEur: round2(options.amountEur), account: null, note: options.note ?? null });
      this.replaceCost(saved);
      const payment = newPaymentOf(cost, saved);
      const open = openOf(saved);
      this.ui.toast(open !== 0 ? `Betaling van ${formatEuro(payment?.amountEur ?? options.amountEur)} genoteerd · nog ${formatEuro(open)} open`
        : `${saved.description} volledig betaald`, 'ok');
      void this.refreshCosts();
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Betaling noteren mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /** Keep the saved payment id until its selected bank line is linked; retries never create another payment. */
  readonly bankCostLinkPending = signal<{ costId: number; paymentId?: number; line: BankStatementLine } | null>(null);
  readonly bankCostLinkError = signal('');

  async addPaymentFromBank(cost: CompanyCost, line: BankStatementLine, existingPayment: CostPayment | null = null): Promise<boolean> {
    if (!cost.id || this.saving() || Math.sign(cashTotalOf(cost)) !== -Math.sign(line.amountEur)) return false;
    /* A larger or partly linked transaction (2026-12-17): the payment goes on what is open on it, the rest stays to link (`part`). */
    const open = Math.abs(Math.round(openOfLine(line) * 100));
    const paying = Math.abs(Math.round((existingPayment ? existingPayment.amountEur : openOf(cost)) * 100));
    const part = partlyLinked(line) || open > paying + 2;
    if (existingPayment && paying > open + 2) {
      this.bankCostLinkError.set('De betaling is hoger dan wat op deze transactie nog te koppelen is.'); return false;
    }
    const pending = this.bankCostLinkPending();
    if (pending && (pending.costId !== cost.id || pending.line.id !== line.id)) {
      this.bankCostLinkError.set('Rond eerst de openstaande bankkoppeling af of kies Koppeling later.'); return false;
    }
    this.saving.set(true); this.bankCostLinkError.set('');
    try {
      const paymentId = pending?.paymentId ?? existingPayment?.id;
      this.bankCostLinkPending.set({ costId: cost.id, ...(paymentId ? { paymentId } : {}), line });
      const linked = paymentId
        ? await this.banking.linkPayments(line.id, { costPaymentId: paymentId, ...(part ? { part: true, expectedOpenEur: openSeenEur(line) } : {}) })
        : await this.banking.addCostPayment(line.id, cost.id, false, part);
      this.bankStatements.update(rows => [linked, ...rows.filter(row => row.id !== linked.id)]);
      this.bankCostLinkPending.set(null);
      void this.refreshCosts(); void this.refreshBank();
      this.ui.toast(partlyLinked(linked) ? `Betaling gekoppeld · nog ${formatEuro(Math.abs(openOfLine(linked)))} te koppelen` : 'Betaling bewaard en banktransactie gekoppeld', 'ok');
      return true;
    } catch (failure) {
      this.bankCostLinkError.set(this.bankCostLinkPending()
        ? `De bankbetaling kon nog niet worden bevestigd: ${messageOf(failure, 'Probeer opnieuw.')} Opnieuw proberen maakt geen extra betaling.`
        : messageOf(failure, 'Betaling bewaren mislukt.'));
      return false;
    } finally { this.saving.set(false); }
  }

  /**
   * Betaald zetten for a selection with one transaction (2026-12-17): every cost is paid what is open on it, on that transaction, in one
   * call (cost-payments); a larger or partly linked transaction keeps its rest to link. "Ongedaan maken" takes these payments off it again.
   */
  async payCostsFromBank(costs: readonly CompanyCost[], line: BankStatementLine): Promise<boolean> {
    const targets = costs.filter((cost) => !!cost.id && !cost.ticaSettlementId && openOf(cost) !== 0);
    if (targets.length > 20) { this.ui.toast(MAX_COSTS_ON_LINE, 'err'); return false; }
    if (!targets.length || this.busy() || this.saving()) return false;
    const sum = Math.abs(targets.reduce((total, cost) => total + Math.round(openOf(cost) * 100), 0));
    const part = partlyLinked(line) || Math.abs(Math.round(openOfLine(line) * 100)) > sum + 2;
    const known = new Set(this.costs().flatMap((cost) => (cost.payments ?? []).map((payment) => payment.id)));
    const onLine = new Set(this.costs().flatMap((cost) => (cost.payments ?? []).filter((payment) => payment.bankStatementLineId === line.id).map((payment) => payment.id)));
    this.saving.set(true);
    try {
      const linked = await this.banking.addCostPayments(line.id, targets.map((cost) => cost.id!), part);
      this.bankStatements.update((rows) => [linked, ...rows.filter((row) => row.id !== linked.id)]);
      await Promise.all([this.reloadNow(['costs', 'recurring']), this.refreshBank()]);
      const ids = targets.map((cost) => cost.id!);
      // A payment without a transaction that the set took along (a credit note taken off, 2026-12-17) only comes off again; new ones are deleted too.
      const made = this.costs().filter((cost) => ids.includes(cost.id!)).flatMap((cost) => (cost.payments ?? [])
        .filter((payment) => payment.bankStatementLineId === line.id && payment.id != null && !onLine.has(payment.id)).map((payment) => ({ costId: cost.id!, id: payment.id!, made: !known.has(payment.id) })));
      const rest = partlyLinked(linked) ? ` · nog ${formatEuro(Math.abs(openOfLine(linked)))} te koppelen` : '';
      const text = `${targets.length} kosten betaald met één transactie${rest}`;
      if (made.length) this.ui.toast(text, 'ok', { label: 'Ongedaan maken', run: () => void this.undoCostsFromBank(line, made) });
      else this.ui.toast(text, 'ok');
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Koppelen mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  private async undoCostsFromBank(line: BankStatementLine, made: readonly { costId: number; id: number; made: boolean }[]): Promise<void> {
    if (this.busy() || this.saving() || !made.length) return;
    this.saving.set(true);
    try {
      await this.banking.unlinkPayments(line.id, made.map((payment) => `c${payment.id}`));
      for (const payment of made) if (payment.made) this.replaceCost(await this.finance.deleteCostPayment(payment.costId, payment.id));
      await Promise.all([this.refreshCosts(), this.refreshBank()]);
      this.ui.toast('Betalingen teruggezet');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /** Takes one payment off a cost; a bank line it was on stays (the bank's truth), only the link goes. */
  async deletePayment(cost: CompanyCost, payment: CostPayment): Promise<boolean> {
    if (!cost.id || !payment.id || this.saving()) return false;
    this.saving.set(true);
    try {
      this.replaceCost(await this.finance.deleteCostPayment(cost.id, payment.id));
      this.ui.toast('Betaling verwijderd');
      if (payment.bankStatementLineId) void this.refreshBank();
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /** Reverts only what nobody touched since: the payment this action wrote (when still there and on no other line), and lines not linked since. */
  private async undoPaid(entries: readonly PaidEntry[]): Promise<void> {
    if (this.busy()) {
      this.ui.toast('Even wachten: er loopt nog een actie.');
      return;
    }
    let skipped = false;
    let failed = '';
    this.busy.set(true);
    this.progress.set({ done: 0, total: entries.length });
    try {
      for (const entry of entries) {
        const current = this.costs().find((cost) => cost.id === entry.cost.id);
        const payment = entry.paymentId ? (current?.payments ?? []).find((row) => row.id === entry.paymentId) : undefined;
        if (payment && (!payment.bankStatementLineId || payment.bankStatementLineId === entry.line?.id)) {
          try {
            this.replaceCost(await this.finance.deleteCostPayment(current!.id!, payment.id!));
          } catch (failure: unknown) { failed ||= messageOf(failure, 'Terugzetten mislukt'); }
        } else if (!entry.paymentId && current && current.paidOn === entry.paidOn && !current.payments?.length) {
          /* An older server without payments: the paid date is the switch. */
          try {
            this.replaceCost(await this.finance.updateCost(current.id!, { ...current, paidOn: null }));
          } catch (failure: unknown) { failed ||= messageOf(failure, 'Terugzetten mislukt'); }
        } else skipped = true;
        if (entry.line) {
          const line = this.bankStatements().find((row) => row.id === entry.line!.id);
          if (line && line.salesPaymentId === null && line.source !== 'ODOO') {
            try {
              await this.banking.delete(line.id);
              this.bankStatements.update((rows) => rows.filter((row) => row.id !== line.id));
            } catch (failure: unknown) { failed ||= messageOf(failure, 'Bankbeweging intrekken mislukt'); }
          } else if (line) skipped = true;
        }
        this.progress.update((progress) => progress && { ...progress, done: progress.done + 1 });
      }
    } finally {
      this.busy.set(false);
      this.progress.set(null);
    }
    if (entries.some((entry) => entry.line)) void this.refreshBank();
    if (failed) this.ui.toast(failed, 'err');
    else if (skipped) this.ui.toast('Niet alles ongedaan gemaakt: intussen gewijzigd.');
    else this.ui.toast('Betaling teruggezet');
  }

  /** 'Weer open zetten': every payment goes (the bank lines stay), after a confirm; a legacy paid cost without rows just loses its date. */
  async markUnpaid(cost: CompanyCost): Promise<void> {
    if (cost.ticaSettlementId) return;
    const payments = (cost.payments ?? []).filter((payment) => !!payment.id);
    if (!cost.id || (!payments.length && !cost.paidOn) || this.busy() || this.saving()) return;
    if (!payments.length) {
      this.saving.set(true);
      try {
        this.replaceCost(await this.finance.updateCost(cost.id, { ...cost, paidOn: null }));
        this.ui.toast('Weer open gezet');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Terugzetten mislukt'), 'err');
      } finally {
        this.saving.set(false);
      }
      return;
    }
    const n = payments.length;
    const k = payments.filter((payment) => !!payment.bankStatementLineId).length;
    const total = round2(payments.reduce((sum, payment) => sum + payment.amountEur, 0));
    const lines = k === 0 ? '' : `; ${k === 1 ? 'de bankbeweging blijft' : `de ${k} bankbewegingen blijven`} staan`;
    this.ui.confirm({
      title: 'Weer open zetten',
      message: `${n === 1 ? 'De betaling' : `De ${n} betalingen`} (${escapeHtml(formatEuro(total))}) ${n === 1 ? 'wordt' : 'worden'} verwijderd${escapeHtml(lines)}.`,
      confirmLabel: 'Weer open zetten', danger: true,
    }, async () => {
      if (this.saving()) return;
      this.saving.set(true);
      try {
        for (const payment of payments) this.replaceCost(await this.finance.deleteCostPayment(cost.id!, payment.id!));
        this.ui.toast('Weer open gezet');
        if (k > 0) void this.refreshBank();
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Terugzetten mislukt'), 'err');
        void this.refreshCosts();
      } finally {
        this.saving.set(false);
      }
    });
  }

  private replaceCost(saved: CompanyCost): void {
    this.costs.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
    this.costDraft.update((draft) => (draft && draft.id === saved.id ? saved : draft));
  }

  /* -------------------------------------------------------------- bulk */

  /** Runs one call per item, in order, under the busy lock; a partial failure says how far it got. */
  private async runBulk<T>(items: readonly T[], work: (item: T) => Promise<void>, doneText: (count: number) => string): Promise<void> {
    if (!items.length || this.busy()) return;
    let ok = 0;
    let firstError = '';
    this.busy.set(true);
    this.progress.set({ done: 0, total: items.length });
    try {
      for (const item of items) {
        try { await work(item); ok += 1; } catch (failure: unknown) { firstError ||= messageOf(failure, 'Mislukt'); }
        this.progress.update((progress) => progress && { ...progress, done: progress.done + 1 });
      }
    } finally {
      this.busy.set(false);
      this.progress.set(null);
    }
    if (ok < items.length) {
      this.ui.toast(`${ok} van ${items.length} gelukt; ${firstError}`, 'err');
      await this.refreshCosts();
    } else this.ui.toast(doneText(ok));
  }

  setCategory(costs: readonly CompanyCost[], code: string): Promise<void> {
    return this.runBulk(costs.filter((cost) => !!cost.id && !cost.ticaSettlementId), async (cost) => {
      /* Goederen is goods for the return; leaving it, the kind does not stick to the next category. An investment stays one. */
      const costKind = cost.costKind === 'INVESTMENT' ? cost.costKind : code === 'GOEDEREN' ? 'GOODS' as const : cost.category === 'GOEDEREN' ? null : cost.costKind;
      this.replaceCost(await this.finance.updateCost(cost.id!, { ...cost, category: code, costKind }));
    }, (count) => `${count} ${count === 1 ? 'kost' : 'kosten'} naar ${categoryLabel(code)}`);
  }

  /** 'Klopt': the derived regime of these costs stands; costs without a regime need the form instead. */
  confirmRegime(costs: readonly CompanyCost[]): Promise<void> {
    return this.runBulk(costs.filter((cost) => !!cost.id && !cost.ticaSettlementId && !!cost.vatRegime && !cost.vatRegimeConfirmed), async (cost) => {
      this.replaceCost(await this.finance.updateCost(cost.id!, { ...cost, vatRegimeConfirmed: true }));
    }, (count) => `${count} ${count === 1 ? 'btw-regeling' : 'btw-regelingen'} bevestigd`);
  }

  deleteCosts(costs: readonly CompanyCost[]): void {
    const targets = costs.filter((cost) => !!cost.id && !cost.ticaSettlementId);
    if (!targets.length) return;
    if (targets.length === 1) { this.deleteCost(targets[0]); return; }
    const bank = this.backToLink(targets);
    this.ui.confirm({
      title: 'Kosten verwijderen', message: `${targets.length} kosten verdwijnen uit de boeken.${bank}`, confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      await this.runBulk(targets, async (cost) => {
        await this.finance.deleteCost(cost.id!);
        this.costs.update((rows) => rows.filter((row) => row.id !== cost.id));
      }, (count) => `${count} kosten verwijderd`);
      if (bank) void this.refreshBank();
    });
  }

  async downloadDocuments(costs: readonly CompanyCost[], share = false): Promise<void> {
    const ids = [...new Set(costs.flatMap((cost) => this.attachmentsFor(cost.id).map((asset) => asset.id)))];
    if (!ids.length) {
      this.ui.toast('Deze kosten hebben geen documenten');
      return;
    }
    if (share) {
      const name = `kosten-documenten-${this.today()}.zip`;
      void this.sharing.share(`cost-docs:${ids.join(',')}`, async () => [asFile(await this.media.downloadZip(ids, 'original'), name, ZIP_TYPE)], name, 'Ophalen mislukt');
      return;
    }
    try {
      saveBlob(await this.media.downloadZip(ids, 'original'), `kosten-documenten-${this.today()}.zip`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Downloaden mislukt'), 'err');
    }
  }

  /** The list as the accountant wants it: semicolons, a decimal comma, a BOM. With share, to the share sheet in the same tap. */
  exportCsv(rows: readonly CostLedgerRow[], filename: string, share = false): void {
    if (!rows.length) {
      this.ui.toast('Niets om te exporteren');
      return;
    }
    const file = csvFile(costLedgerCsv(rows, this.categoryName, undefined, this.channelName, returnVatOf, costRegimeCells), filename);
    if (share) void shareFiles([file], filename, (text) => this.ui.toast(text));
    else saveBlob(file, filename);
  }

  /** Delen of a CSV works here (the share sheet takes CSV files). */
  readonly csvShare = shareSupported(CSV_TYPE);

  /** The menu item of exportThisYear, named for what it exports: "Exporteer kosten 2026 (CSV)". */
  exportThisYearLabel(): string { return `Exporteer kosten ${this.today().slice(0, 4)} (CSV)`; }

  /** 'Exporteer CSV' where a section has no list of its own: every cost and container payment of this year. */
  exportThisYear(share = false): void {
    const year = this.today().slice(0, 4);
    this.exportCsv(this.ledger().filter((row) => row.date >= `${year}-01-01` && row.date <= `${year}-12-31`), `kosten-${year}.csv`, share);
  }

  /** The two CSVs of a quarter's package (made in the browser at once) and the ids of the documents for its zip. */
  private accountantParts(year: number, quarter: number): { csvs: File[]; ids: number[] } {
    const first = (quarter - 1) * 3 + 1;
    const from = `${year}-${String(first).padStart(2, '0')}-01`;
    const to = new Date(Date.UTC(year, first + 2, 0)).toISOString().slice(0, 10);
    const rows = this.ledger().filter((row) => row.date >= from && row.date <= to);
    const names = (row: CostLedgerRow): string => this.attachmentsFor(row.cost?.id).map((asset) => asset.originalFilename || asset.name).join(', ');
    const csvs = [
      csvFile(costLedgerCsv(rows, this.categoryName, names, this.channelName, returnVatOf, costRegimeCells), `kosten-${year}-Q${quarter}.csv`),
      csvFile(vatReturnCsv(this.vatReturnFor(year, quarter)), `btw-aangifte-${year}-Q${quarter}.csv`),
    ];
    const ids = [...new Set(rows.flatMap((row) => this.attachmentsFor(row.cost?.id).map((asset) => asset.id)))];
    return { csvs, ids };
  }

  /** CSV of a quarter with the file names, the VAT return of that quarter as CSV, plus a zip of the documents linked to its company costs. */
  async accountantPackage(year: number, quarter: number): Promise<void> {
    if (this.containersLoading()) {
      this.ui.toast('Containers laden…');
      return;
    }
    const { csvs, ids } = this.accountantParts(year, quarter);
    saveBlob(csvs[0], csvs[0].name);
    /* One download after another: mobile Safari keeps only the first of several started at once. */
    await downloadPause();
    saveBlob(csvs[1], csvs[1].name);
    if (!ids.length) return;
    try {
      const zip = await this.media.downloadZip(ids, 'original');
      await downloadPause();
      saveBlob(zip, `kosten-${year}-Q${quarter}-documenten.zip`);
    } catch {
      this.ui.toast('Documenten downloaden mislukt; de CSV is bewaard.', 'err');
    }
  }

  /**
   * The package in one share sheet (one mail to the accountant): the two CSVs and the documents' zip. The first tap
   * makes the zip; when that took longer than the tap lasts, the sheet's button reads "Nu delen". Where the zip cannot
   * be shared, the three files download as before. Resolves the outcome (null while it waits for "Nu delen").
   */
  async shareAccountantPackage(run: ShareRun, year: number, quarter: number): Promise<ShareOutcome | null> {
    if (this.containersLoading()) {
      this.ui.toast('Containers laden…');
      return null;
    }
    const { csvs, ids } = this.accountantParts(year, quarter);
    const key = `package:${year}-${quarter}:${ids.join(',')}:${csvs.map((file) => file.size).join(',')}`;
    return run.run(key, async () => {
      if (!ids.length) return csvs;
      return [...csvs, asFile(await this.media.downloadZip(ids, 'original'), `kosten-${year}-Q${quarter}-documenten.zip`, ZIP_TYPE)];
    }, `Boekhouderspakket ${year} Q${quarter}`);
  }

  /* --------------------------------------------------------- recurring */

  readonly recurringDraft = signal<RecurringCost | null>(null);

  openRecurring(definition: RecurringCost | null): void {
    this.recurringDraft.set(definition ? { ...definition } : blankRecurring(this.today()));
  }

  /**
   * The days a save of a stored definition books at once. The server counts
   * the rhythm of the form from the day after the last booking and books each
   * day up to today without a cost: on a resume, but also for another first
   * day, rhythm or last day.
   */
  resumeBacklog(draft: RecurringCost): string[] {
    const stored = draft.id ? this.recurring().find((row) => row.id === draft.id) : null;
    if (!stored || !draft.active) return [];
    const from = stored.lastBookedOn ? addDays(stored.lastBookedOn, 1) : draft.startDate;
    const booked = new Set(this.costs().filter((cost) => cost.recurringCostId === stored.id).map((cost) => cost.date));
    return occurrencesBetween(draft, from, this.today()).filter((day) => !booked.has(day));
  }

  /** Saves the form; a save that books past periods is confirmed first, the same as the switch on the row. */
  saveRecurring(draft: RecurringCost): void {
    if (this.saving()) return;
    const days = this.resumeBacklog(draft);
    const missed = days.length;
    if (!missed) { void this.persistRecurring(draft); return; }
    const periods = missed === 1 ? 'periode' : 'periodes', since = escapeHtml(displayDay(days[0]));
    const changed = this.recurring().some((row) => row.id === draft.id && row.active);
    this.ui.confirm(changed ? {
      title: 'Vaste kost bewaren',
      message: `Bewaren boekt meteen ${missed} ${periods} sinds ${since}. Wil je dat niet, kies dan bij "Eerste keer op" een dag na vandaag.`,
      confirmLabel: 'Bewaren',
    } : {
      title: 'Vaste kost hervatten',
      message: `Hervatten boekt meteen ${missed} gemiste ${periods} sinds ${since}.`,
      confirmLabel: 'Hervatten',
    }, () => void this.persistRecurring(draft));
  }

  private async persistRecurring(draft: RecurringCost): Promise<boolean> {
    if (this.saving()) return false;
    this.saving.set(true);
    try {
      const body: RecurringCost = { ...draft, party: draft.party || null, reference: draft.reference || null, notes: draft.notes || null, endDate: draft.endDate || null };
      const before = this.costs().length;
      const saved = draft.id ? await this.finance.updateRecurringCost(draft.id, body) : await this.finance.createRecurringCost(body);
      this.recurring.update((rows) => (draft.id ? rows.map((row) => (row.id === saved.id ? saved : row)) : [saved, ...rows]));
      /* The server books what already fell due (on create and on every update); show that straight away. */
      await this.refreshCosts();
      const booked = this.costs().length - before;
      const periods = booked > 0 ? `, ${booked} ${booked === 1 ? 'periode' : 'periodes'} geboekt` : '';
      this.ui.toast(`${draft.id ? 'Vaste kost bewaard' : 'Vaste kost ingesteld'}${periods}`, 'ok');
      this.recurringDraft.set(null);
      if (saved.party) void this.reload(['parties']);
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Pause or resume. Resuming books every missed period at once (the
   * server runs bookDue on update), so a backlog is confirmed first.
   */
  setRecurringActive(definition: RecurringCost, active: boolean): void {
    if (!definition.id || definition.active === active) return;
    /* An ended series stays off on the server until its last day moves: the form opens for that. */
    if (active && !definition.nextDate && definition.endDate) {
      this.openRecurring({ ...definition, active });
      this.ui.toast(`${definition.name} is afgelopen. Pas "Laatste keer op" aan om te hervatten.`);
      return;
    }
    const missed = active && definition.nextDate && definition.nextDate <= this.today()
      ? occurrencesBetween(definition, definition.nextDate, this.today()).length : 0;
    const apply = async (): Promise<void> => {
      if (this.saving()) return;
      this.saving.set(true);
      try {
        const before = this.costs().length;
        const saved = await this.finance.updateRecurringCost(definition.id!, { ...definition, active });
        this.recurring.update((rows) => rows.map((row) => (row.id === saved.id ? saved : row)));
        await this.refreshCosts();
        const booked = this.costs().length - before;
        this.ui.toast(active ? `Hervat: ${definition.name}${booked > 0 ? `, ${booked} ${booked === 1 ? 'periode' : 'periodes'} geboekt` : ''}` : `Gepauzeerd: ${definition.name}`);
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, active ? 'Hervatten mislukt' : 'Pauzeren mislukt'), 'err');
      } finally {
        this.saving.set(false);
      }
    };
    if (missed > 0) {
      this.ui.confirm({
        title: 'Vaste kost hervatten',
        message: `Hervatten boekt meteen ${missed} gemiste ${missed === 1 ? 'periode' : 'periodes'} sinds ${escapeHtml(displayDay(definition.nextDate!))}.`,
        confirmLabel: 'Hervatten',
      }, () => void apply());
    } else void apply();
  }

  deleteRecurring(definition: RecurringCost): void {
    if (!definition.id) return;
    this.ui.confirm({
      title: 'Vaste kost verwijderen',
      message: `${escapeHtml(definition.name)} wordt niet meer geboekt. De kosten die al geboekt zijn, blijven staan.`,
      confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      try {
        await this.finance.deleteRecurringCost(definition.id!);
        this.recurring.update((rows) => rows.filter((row) => row.id !== definition.id));
        this.recurringDraft.set(null);
        if (this.inspect()?.kind === 'recurring' && this.inspect()?.id === definition.id) this.inspect.set(null);
        this.ui.toast('Vaste kost verwijderd');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      }
    });
  }

  /** The phone's "Boek nu": a tap writes data, so it asks first; the desk's "Nu boeken" button books at once. */
  confirmBookNow(): void {
    if (this.booking()) return;
    const n = this.dueNow().length;
    this.ui.confirm({ title: 'Vaste kosten boeken', message: `${n} vaste ${n === 1 ? 'kost' : 'kosten'} nu boeken? Daarna staan ze bij Te betalen.`, confirmLabel: 'Nu boeken' },
      () => void this.bookNow());
  }

  async bookNow(): Promise<void> {
    if (this.booking()) return;
    this.booking.set(true);
    try {
      const booked = await this.finance.bookRecurringCosts();
      await this.refreshCosts();
      this.ui.toast(booked.length ? `${booked.length} ${booked.length === 1 ? 'vaste kost' : 'vaste kosten'} geboekt` : 'Niets te boeken: alles is al in de boeken', 'ok');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Boeken mislukt'), 'err');
    } finally {
      this.booking.set(false);
    }
  }

  /* ----------------------------------------------------------- aan wie */

  readonly costPartyDraft = signal<CostParty | null>(null);
  readonly costPartyAliases = signal<CostPartyAlias[]>([]);

  /** The party sheet: a stored name to edit, or a new one (with a name typed elsewhere, when given). */
  openCostParty(party: CostParty | null, name = ''): void {
    this.costPartyDraft.set(party ? { ...party } : blankCostParty(name));
    this.costPartyAliases.set([]);
    if (party?.id) void this.loadCostPartyAliases(party.id);
  }

  private async loadCostPartyAliases(id: number): Promise<void> {
    try {
      const aliases = await this.finance.costPartyAliases(id);
      if (this.costPartyDraft()?.id === id) this.costPartyAliases.set(aliases);
    } catch (failure: unknown) {
      if (this.costPartyDraft()?.id === id) this.ui.toast(messageOf(failure, 'Andere namen laden mislukt'), 'err');
    }
  }

  mergeCostParty(source: CostParty, targetId: number): void {
    const target = this.costParties().find((row) => row.id === targetId);
    if (!source.id || !target || target.id === source.id || this.saving()) return;
    this.ui.confirm({
      title: 'Namen samenvoegen',
      message: `${escapeHtml(source.name)} wordt een andere naam voor ${escapeHtml(target.name)}. Facturen en betalingen blijven behouden. Je kunt de naam later weer apart tonen.`,
      confirmLabel: 'Samenvoegen',
    }, async () => {
      this.saving.set(true);
      try {
        const saved = await this.finance.mergeCostParty(source.id!, targetId);
        await this.reload(['parties']);
        this.openCostParty(saved);
        this.ui.toast(`Samengevoegd bij ${saved.name}`, 'ok');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Samenvoegen mislukt'), 'err');
      } finally {
        this.saving.set(false);
      }
    });
  }

  async restoreCostParty(alias: CostPartyAlias): Promise<void> {
    if (!alias.party.id || this.saving()) return;
    this.saving.set(true);
    try {
      const restored = await this.finance.restoreCostParty(alias.party.id);
      await this.reload(['parties']);
      const current = this.costParties().find((row) => row.id === this.costPartyDraft()?.id);
      if (current) this.openCostParty(current);
      this.ui.toast(`${restored.name} staat weer apart in de lijst`, 'ok');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Naam herstellen mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /** Creates or updates a name in the list; a new name renames the bookings on the old one (the server cascades). */
  async saveCostParty(draft: CostParty | null = this.costPartyDraft()): Promise<CostParty | null> {
    if (!draft || this.saving()) return null;
    const name = draft.name.trim().replace(/\s+/g, ' ');
    if (!name) {
      this.ui.toast('Geef een naam', 'err');
      return null;
    }
    const before = draft.id ? this.costParties().find((row) => row.id === draft.id) : null;
    this.saving.set(true);
    try {
      const body: CostParty = { ...draft, name, category: (draft.category ?? '').trim().toUpperCase() || null,
        salesChannel: (draft.salesChannel ?? '').trim().toUpperCase() || null, iban: (draft.iban ?? '').replace(/\s+/g, '').toUpperCase() || null };
      const saved = draft.id ? await this.finance.updateCostParty(draft.id, body) : await this.finance.createCostParty(body);
      this.costParties.update((rows) => (draft.id ? rows.map((row) => (row.id === saved.id ? saved : row)) : [...rows, saved]).sort(byName));
      const renamed = !!before && before.name !== saved.name;
      /* The rename ran through the costs, recurring costs and bank lines on the server: show them renamed before saying so. */
      if (renamed) await this.reload(['costs', 'recurring', 'statements', 'parties']);
      this.ui.toast(!draft.id ? `${saved.name} staat in de lijst Aan wie` : renamed ? `Hernoemd naar ${saved.name}; de boekingen zijn mee aangepast` : 'Aan wie bewaard', 'ok');
      this.costPartyDraft.set(null);
      return saved;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  deleteCostParty(party: CostParty): void {
    if (!party.id) return;
    this.ui.confirm({
      title: 'Uit de lijst Aan wie halen',
      message: `${escapeHtml(party.name)} verdwijnt uit de lijst. Boekingen op deze naam blijven staan; de naam komt terug in de lijst zodra je er opnieuw op boekt.`,
      confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      try {
        await this.finance.deleteCostParty(party.id!);
        this.costParties.update((rows) => rows.filter((row) => row.id !== party.id));
        this.costPartyDraft.set(null);
        this.ui.toast('Uit de lijst gehaald');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      }
    });
  }

  /* ----------------------------------------------------------- beurzen */

  readonly fairDraft = signal<Fair | null>(null);

  openFair(fair: Fair | null): void {
    this.fairDraft.set(fair ? { ...fair } : blankFair());
  }

  /** Creates (the server derives the code from the label) or renames and switches a fair. */
  async saveFair(draft: Fair | null = this.fairDraft()): Promise<Fair | null> {
    if (!draft || this.saving()) return null;
    const label = draft.label.trim().replace(/\s+/g, ' ');
    if (!label) {
      this.ui.toast('Geef de beurs een naam', 'err');
      return null;
    }
    this.saving.set(true);
    try {
      const saved = draft.id ? await this.finance.updateFair(draft.id, { label, active: draft.active }) : await this.finance.createFair({ label });
      this.putFair(saved);
      this.ui.toast(draft.id ? 'Beurs bewaard' : `Beurs ${saved.label} toegevoegd`, 'ok');
      this.fairDraft.set(null);
      return saved;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  /** 'Andere…' in the cost form: a fair by name, straight into the list; null when the server refused (the toast says why). */
  createFair(label: string): Promise<Fair | null> {
    return this.saveFair({ ...blankFair(), label });
  }

  async setFairActive(fair: Fair, active: boolean): Promise<void> {
    if (!fair.id || fair.active === active || this.saving()) return;
    this.saving.set(true);
    try {
      this.putFair(await this.finance.updateFair(fair.id, { label: fair.label, active }));
      this.ui.toast(active ? `${fair.label} staat weer aan` : `${fair.label} staat uit`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, active ? 'Aanzetten mislukt' : 'Uitzetten mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /** The server refuses while a cost or recurring cost still carries the code; its message says to switch the fair off instead. */
  deleteFair(fair: Fair): void {
    if (!fair.id) return;
    this.ui.confirm({
      title: 'Beurs verwijderen',
      message: `${escapeHtml(fair.label)} verdwijnt uit de lijst. Een beurs met kosten erop kun je niet verwijderen; zet ze dan uit.`,
      confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      try {
        await this.finance.deleteFair(fair.id!);
        this.fairs.update((rows) => rows.filter((row) => row.id !== fair.id));
        this.fairDraft.set(null);
        this.ui.toast('Beurs verwijderd');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      }
    });
  }

  private putFair(saved: Fair): void {
    this.fairs.update((rows) => (rows.some((row) => row.id === saved.id) ? rows.map((row) => (row.id === saved.id ? saved : row)) : [...rows, saved]).sort(byLabel));
  }

  /* ---------------------------------------------------- bank readings */

  readonly bankDraft = signal<BankBalance | null>(null);
  readonly accountCheck = signal<{ key: string } | null>(null);

  /** A new reading for an account (its label prefilled), or an empty one for a new account. */
  openBank(balance: BankBalance | null, key = ''): void {
    const account = this.bankLedger().accounts.find(row => row.account === this.canonicalAccount(key));
    this.bankDraft.set(balance ? { ...balance } : blankBalance(account?.source === 'ODOO' ? addDays(this.today(), -1) : this.today(), key ? this.canonicalAccount(key) : ''));
  }

  /** 'Klopt het saldo?' for an account with a reading (an Odoo account on yesterday's closing balance); the first reading otherwise. */
  checkOrFill(key: string): void {
    const account = this.accountsView().find((row) => row.account === key);
    if (account?.reading && (account.source !== 'ODOO' || this.closingCheck(key))) this.accountCheck.set({ key });
    else this.openBank(null, key);
  }

  /**
   * An Odoo account is checked on a closing balance: Odoo hands over booking days without a clock, so its checkpoints
   * are the end of a past day (the Saldo invullen rule). Yesterday and Enrosed's figure at its end; null for another
   * account or while that figure is not known.
   */
  closingCheck(key: string): { day: string; expectedEur: number } | null {
    const account = this.accountsView().find((row) => row.account === key);
    if (account?.source !== 'ODOO') return null;
    const day = addDays(this.today(), -1);
    const expectedEur = this.dayEndEur(day, key);
    return expectedEur === null ? null : { day, expectedEur };
  }

  async saveBank(draft: BankBalance): Promise<boolean> {
    if (this.saving()) return false;
    this.saving.set(true);
    try {
      const body: BankBalance = { ...draft, account: this.canonicalAccount(draft.account), notes: draft.notes || null };
      const saved = draft.id ? await this.finance.updateBankBalance(draft.id, body) : await this.finance.createBankBalance(body);
      this.balances.update((rows) => (draft.id ? rows.map((row) => (row.id === saved.id ? saved : row)) : [saved, ...rows]));
      this.ui.toast(draft.id ? 'Saldo bewaard' : 'Saldo ingevuld', 'ok');
      this.bankDraft.set(null);
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Writes what the bank app says as a reading taken now (an Odoo account: as the closing balance of the day it was
   * checked on, closingCheck); the difference goes into its notes.
   */
  async checkAccount(key: string, balanceEur: number, closing: { day: string; expectedEur: number } | null = null): Promise<boolean> {
    const account = this.accountsView().find((row) => row.account === key);
    if (!account || this.saving() || !Number.isFinite(balanceEur)) return false;
    const difference = Math.round(balanceEur * 100) - Math.round((closing ? closing.expectedEur : account.currentEur ?? 0) * 100);
    const asOfAt = closing ? null : new Date().toISOString();
    this.saving.set(true);
    try {
      const saved = await this.finance.createBankBalance({
        id: null, account: account.account, date: closing ? closing.day : receiptLocalParts(asOfAt!, BANK_ZONE).day, asOfAt, timeZone: closing ? null : BANK_ZONE,
        balanceEur: round2(balanceEur),
        notes: difference === 0 ? 'Gecontroleerd met bankapp' : `Gecontroleerd; verschil ${formatEuro(difference / 100)} met berekend saldo`,
      });
      this.balances.update((rows) => [saved, ...rows]);
      this.accountCheck.set(null);
      this.ui.toast(difference === 0 ? 'Saldo klopt' : `Nieuw saldo bewaard · verschil ${formatEuro(difference / 100)}`);
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  deleteBank(balance: BankBalance): void {
    if (!balance.id) return;
    this.ui.confirm({
      title: 'Saldo verwijderen',
      message: `Het saldo van ${escapeHtml(balance.account)} op ${escapeHtml(balance.date)} verdwijnt.`,
      confirmLabel: 'Verwijderen', danger: true,
    }, async () => {
      try {
        await this.finance.deleteBankBalance(balance.id!);
        this.balances.update((rows) => rows.filter((row) => row.id !== balance.id));
        this.bankDraft.set(null);
        this.ui.toast('Saldo verwijderd');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
      }
    });
  }

  /* ---------------------------------------------------- bank movements */

  readonly movementDraft = signal<MovementDraft | null>(null);
  readonly movementBusy = signal(false);
  readonly movementError = signal('');

  /** The movement form from anywhere; the account comes from the prefill, this device's pay account, or the only one. */
  openMovement(prefill: MovementPrefill = {}): void {
    const options = this.manualAccountOptions();
    const remembered = this.payToBank().accountKey;
    const given = prefill.accountKey && prefill.accountKey !== NO_ACCOUNT ? prefill.accountKey : '';
    const key = given || (options.some((option) => option.key === remembered) ? remembered : '')
      || (options.length === 1 ? options[0].key : '');
    this.movementError.set('');
    this.movementDraft.set({
      direction: prefill.direction ?? 'INCOMING', amount: prefill.amount ?? 0, account: key ? this.canonicalAccount(key) : '',
      day: prefill.day ?? this.today(), time: prefill.time ?? null, timeZone: BANK_ZONE,
      counterparty: prefill.counterparty ?? '', reference: prefill.reference ?? '', requestId: crypto.randomUUID(),
    });
  }

  closeMovement(): void {
    if (this.movementBusy()) return;
    this.movementDraft.set(null);
    this.movementError.set('');
  }

  /** "nu" is the current time today and midday on another day; an explicit HH:MM gets its seconds. */
  movementTime(draft: MovementDraft): string {
    if (draft.time) return draft.time.length === 5 ? `${draft.time}:00` : draft.time;
    const now = receiptLocalParts(Date.now(), draft.timeZone);
    return draft.day === now.day ? now.time : '12:00:00';
  }

  async saveMovement(): Promise<boolean> {
    const draft = this.movementDraft();
    if (!draft || this.movementBusy()) return false;
    let body: BankMovementRequest;
    try {
      if (!draft.account.trim()) throw new Error('Vul de bankrekening in.');
      if (!this.manualAccountAllowed(draft.account)) throw new Error('Deze rekening ontvangt banktransacties via Odoo of is gearchiveerd. Koppel een bestaande banktransactie.');
      if (!Number.isFinite(draft.amount) || draft.amount <= 0) throw new Error('Vul een bedrag groter dan nul in.');
      if (Math.abs(draft.amount * 100 - Math.round(draft.amount * 100)) > 0.00001) throw new Error('Gebruik maximaal twee decimalen voor het bankbedrag.');
      const timing = receiptRequest({ amount: draft.amount, day: draft.day, time: this.movementTime(draft), timeZone: draft.timeZone, reference: draft.reference });
      body = { account: this.canonicalAccount(draft.account), amountEur: timing.amountEur, direction: draft.direction,
        bookedAt: timing.receivedAt, timeZone: timing.timeZone, reference: timing.reference,
        counterparty: draft.counterparty.trim() || null, requestId: draft.requestId };
    } catch (failure) {
      this.movementError.set((failure as Error).message.replace('Een ontvangen betaling', 'Een bankbeweging'));
      return false;
    }
    this.movementBusy.set(true);
    this.movementError.set('');
    try {
      const saved = await this.banking.create(body);
      this.bankStatements.update((rows) => [saved, ...rows.filter((row) => row.id !== saved.id)]);
      this.movementDraft.set(null);
      this.ui.toast('Bankbeweging bewaard', 'ok', this.hiddenByFilters(saved) ? {
        label: 'Tonen', run: () => this.go({ view: 'bank', tab: 'movements', dir: '', link: '', account: '', q: '', period: 'all', from: '', to: '' }),
      } : undefined);
      void this.refreshBank();
      /* An outgoing line to a name teaches the server a payee; incoming money comes from customers. */
      if (body.direction === 'OUTGOING' && body.counterparty) void this.reload(['parties']);
      return true;
    } catch (failure: unknown) {
      this.movementError.set(messageOf(failure, 'Bankbeweging bewaren mislukt'));
      return false;
    } finally {
      this.movementBusy.set(false);
    }
  }

  /** Whether the Bewegingen list as filtered now would hide a line. */
  private hiddenByFilters(line: BankStatementLine): boolean {
    const location = this.location();
    if (location.view !== 'bank' || location.tab !== 'movements') return false;
    const day = paymentLocalDay({ receivedAt: line.bookedAt, timeZone: line.timeZone });
    const range = this.rangeOf(location);
    const text = [line.reference, line.counterparty, line.account].join(' ').toLocaleLowerCase('nl-BE');
    return (location.dir === 'in' && line.amountEur < 0) || (location.dir === 'out' && line.amountEur > 0)
      || (location.link === 'unlinked' && settledLine(line))
      || (!!location.account && this.canonicalAccount(location.account) !== this.canonicalAccount(line.account))
      || (!!location.q.trim() && !text.includes(location.q.trim().toLocaleLowerCase('nl-BE')))
      || (!!range.from && day < range.from) || (!!range.to && day > range.to);
  }

  /* ------------------------------------------------ linking a bank transaction */

  /** The transaction being linked, booked or unlinked right now; one at a time. */
  readonly linking = signal<number | null>(null);
  /** "Betalingen zonder transactie" as a sheet over Transacties. */
  readonly unbankedOpen = signal(false);
  /** "Gezocht vanuit: {party} · {description}" over Transacties after "Transactie zoeken"; it goes with that search (the location effect). */
  readonly searchedFrom = signal<string | null>(null);
  /** The amount "Transactie zoeken" put in the search: the chip stays while Transacties still searches it ("Ruimer zoeken" keeps it). */
  private searchedQuery: string | null = null;
  /** "Boeken als…" on this line. */
  readonly bookAsLine = signal<BankStatementLine | null>(null);
  /** Boeken als opened by the detail's Transactiekosten card: already on Bankkosten (the sheet takes it once). */
  readonly bookAsFee = signal<BookAsFee | null>(null);
  /** "Bij PO-… boeken", "Container kiezen…" or "Algemene bankkost" on that card: the sheet on that choice, booked with its own Boeken. */
  openBookAsFee(line: BankStatementLine, fee: Omit<BookAsFee, 'lineId'>): void {
    this.bookAsFee.set({ lineId: line.id, ...fee });
    this.bookAsLine.set(line);
  }
  /** "Splitsen…" from the list (⋯, key S): the detail opens this line in its split, then clears it. */
  readonly splitOnOpen = signal<number | null>(null);
  /** Open the existing Odoo document picker on this transaction after leaving Boeken als. */
  readonly receivedDocumentLine = signal<number | null>(null);
  /** "{k} exacte suggesties koppelen". */
  readonly exactLinksOpen = signal(false);
  /** ⋯ › "Gearchiveerde rekeningen". */
  readonly archivedOpen = signal(false);
  /** The Kaslijn's "Buffer voor 'krap'" sheet. */
  readonly bufferOpen = signal(false);

  /** A new container term takes the bank's day and euro, one EUR payment on its term (today's sheet logic). */
  termPart(line: BankStatementLine, target: Extract<LinkTarget, { kind: 'term-new' }>): BankPurchasePaymentPart {
    return { paidOn: this.lineDay(line), amount: Math.abs(round2(line.amountEur)), currency: 'EUR', amountEur: null,
      label: target.payable.termLabel || 'Bankbetaling', payee: target.payable.payee, instalmentDue: target.payable.due, settles: false };
  }

  /**
   * Links a transaction to one target (§3.6): the call of its kind, the bank
   * refreshed (and the containers when a purchase payment was touched), and
   * the notice as a toast with "Ongedaan maken". Returns the refusal, or ''.
   */
  async linkLine(whole: BankStatementLine, target: LinkTarget, options: { follow?: boolean; keepAs?: KeepAs; surplus?: Surplus;
    feeEur?: number | null; parts?: BankPurchasePaymentPart[]; toast?: boolean; confirmNew?: boolean } = {}): Promise<string> {
    if (this.linking() !== null) return 'Er loopt al een koppeling.';
    /* What is still open on it (2026-12-17): a partly linked transaction links its rest, and the undo takes off only this link's own parts. */
    const line = this.lineToLink(whole);
    const shared = isRest(line);
    /* An existing cost payment or receipt follows the bank only on a server that knows followBank; the preview and toast say what really happens. */
    const follow = (options.follow ?? true) && (target.kind === 'purchase-existing' || this.cashRound());
    const choice = { follow, keepAs: options.keepAs ?? 'TRANSACTIEKOSTEN' as KeepAs, surplus: options.surplus ?? 'ADJUST', feeEur: options.feeEur ?? null,
      cashRound: this.cashRound(), confirmNew: options.confirmNew === true };
    const parts = options.parts ?? (target.kind === 'term-new' ? [this.termPart(line, target)] : []);
    // A term typed lower than the transaction (Details): the toast says what stays to link, as the preview did.
    const termEur = target.kind === 'term-new' && parts.length && parts.every((part) => (part.currency ?? 'EUR') === 'EUR')
      ? parts.reduce((sum, part) => sum + Math.round(Math.abs(part.amount) * 100), 0) / 100 : null;
    const preview = changePreview(target, { amountEur: line.amountEur, day: this.lineDay(line), accountLabel: this.accountLabel(line.account) }, choice.follow, choice.keepAs,
      choice.surplus, choice.feeEur, null, termEur);
    /* "Ongedaan maken" removes only the Transactiekosten this link made, never one that was there already. */
    const known = new Set(this.payments().map((row) => row.id));
    const knownCost = new Set(this.costs().flatMap((cost) => (cost.payments ?? []).map((payment) => payment.id)));
    const costOnLine = new Set(this.costs().flatMap((cost) => (cost.payments ?? []).filter((payment) => payment.bankStatementLineId === line.id).map((payment) => payment.id)));
    this.linking.set(line.id);
    try {
      const outcome = await runLink({ banking: this.banking, sourcing: this.sourcing, finance: this.finance }, line, target, choice, parts);
      this.bankStatements.update((rows) => rows.map((row) => outcome.lines.find((saved) => saved.id === row.id) ?? row));
      const purchase = target.kind === 'term-new' || target.kind === 'purchase-existing';
      // The undo is built from these lists: they must be the ones read after the link.
      await Promise.all([this.refreshBank(), this.reloadNow(['costs', 'payments', ...(purchase ? ['containers' as const] : [])])]);
      this.flash(line.id);
      if (options.toast !== false) {
        // Amount or day followed the bank, also a payment kept with its difference as Transactiekosten (bank-part moves its day).
        const followed = preview.rows.some((row) => (row.label === 'Bedrag' || row.label === 'Betaald op' || row.label === 'Ontvangen op') && row.changed)
          && !['sales-new', 'cost-new', 'costs-new', 'term-new'].includes(target.kind);
        const notice = outcome.serverNotice ? `Gekoppeld aan ${target.title}. ${outcome.serverNotice}` : preview.notice;
        // Money out: the undo takes off exactly what this click put on the transaction, also when it was free (another part may follow).
        const own = target.kind === 'sales-new' || target.kind === 'sales-existing' ? null : this.ownParts(line.id, target, outcome, known, knownCost, costOnLine);
        if (own && !own.only.length) this.ui.toast(`${target.title} staat al op deze transactie.`);
        else this.ui.toast(notice, 'ok', { label: 'Ongedaan maken', run: () => void this.undoLinkLine(line, target, outcome, followed, known, own) });
      }
      return '';
    } catch (failure: unknown) {
      const message = messageOf(failure, 'Koppelen mislukt');
      if (options.toast !== false) this.ui.toast(message, 'err');
      this.refreshIfChanged(message);
      return message;
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * The server refused because the transaction changed since the screen was read ("intussen gewijzigd": a part linked in
   * another tab or on the phone): the bank is read again so the screen shows the new open amount. Returns the message.
   */
  refreshIfChanged(message: string): string {
    if (message.includes('intussen gewijzigd')) void this.refreshBank();
    return message;
  }

  /** "Ongedaan maken" after a link: unlinks, removes what the link created; never restores old amounts (the toast says so). */
  private async undoLinkLine(line: BankStatementLine, target: LinkTarget, outcome: LinkOutcome, followed: boolean, known: ReadonlySet<number>,
    own: { only: string[]; costPayments: { costId: number; id: number }[] } | null = null): Promise<void> {
    if (this.linking() !== null) { this.ui.toast('Even wachten: er loopt nog een actie.'); return; }
    // Money out without own parts is never undone: an empty list would take everything off and delete an older payment.
    if (target.kind !== 'sales-new' && target.kind !== 'sales-existing' && !own?.only.length) return;
    // Only payments this click made are deleted (ownParts keeps the ones that were not there before).
    const costPaymentId = target.kind === 'cost-new' ? own?.costPayments.find((payment) => payment.costId === target.costId)?.id ?? null : null;
    const costPayments = target.kind === 'costs-new' ? own?.costPayments ?? [] : [];
    this.linking.set(line.id);
    try {
      await undoLink({ banking: this.banking, sourcing: this.sourcing, finance: this.finance }, line, target,
        { costPaymentId, costPayments, purchase: outcome.purchasePayments, known, only: own?.only ?? null });
      await Promise.all([this.refreshBank(), this.reload(['costs', 'payments', 'containers'])]);
      this.flash(line.id);
      const paid = target.kind === 'purchase-existing' ? this.payments().find((row) => row.id === target.paymentId)
        : target.kind === 'cost-existing' ? this.costs().flatMap((cost) => cost.payments ?? []).find((row) => row.id === target.costPaymentId) : null;
      this.ui.toast(followed && paid ? `Ontkoppeld. De betaling houdt ${formatEuro(paid.amountEur)} op ${shortDay(paid.paidOn)}; pas ze aan in de betaling als dat niet klopt.` : 'Ontkoppeld.');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken mislukt'), 'err');
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * What one link put on a transaction (2026-12-17), read after the reload: the cost payments that were not there before (c<id>), the
   * payment it linked and the ones it made (p<id>). "Ongedaan maken" takes off just these; a payment a container term answered with that
   * existed before is not this click's.
   */
  private ownParts(lineId: number, target: LinkTarget, outcome: LinkOutcome, known: ReadonlySet<number>, knownCost: ReadonlySet<number | null | undefined>,
    costOnLine: ReadonlySet<number | null | undefined>): { only: string[]; costPayments: { costId: number; id: number }[] } {
    // A set takes a cost's payment without a transaction along (a credit note taken off): it is this click's to take off, not to delete.
    const costPayments = this.costs().flatMap((cost) => (cost.payments ?? []).filter((payment) => payment.bankStatementLineId === lineId && payment.id != null
      && (!knownCost.has(payment.id) || (target.kind === 'cost-existing' && payment.id === target.costPaymentId)
        || (target.kind === 'costs-new' && target.costIds.includes(cost.id!) && !costOnLine.has(payment.id)))).map((payment) => ({ costId: cost.id!, id: payment.id! })));
    const purchase = this.payments().filter((payment) => payment.bankStatementLineId === lineId
      && (!known.has(payment.id) || (target.kind === 'purchase-existing' && (payment.id === target.paymentId || outcome.purchasePayments.some((row) => row.id === payment.id)))));
    return { only: [...costPayments.map((payment) => `c${payment.id}`), ...purchase.map((payment) => `p${payment.id}`)],
      costPayments: costPayments.filter((payment) => !knownCost.has(payment.id)) };
  }

  /**
   * "Verdelen over containers" (owner addition 2026-10-15): one transfer that
   * paid a term of several containers, every part on its own container, in
   * one atomic call. The toast's "Ongedaan maken" unlinks and removes them.
   */
  async linkContainers(line: BankStatementLine, parts: BankPurchasePaymentPart[], numbers: readonly string[]): Promise<string> {
    /* An older server reads only the request's order and would book every part on the first container. */
    if (!this.cashRound()) return SERVER_PENDING;
    if (this.linking() !== null || !parts.length) return 'Er loopt al een koppeling.';
    this.linking.set(line.id);
    try {
      // The split of a partly linked transaction's rest (its open part, openPart) leaves what it carries already.
      const shared = isRest(line);
      const known = new Set(this.payments().map((row) => row.id));
      const result = await this.banking.addPurchasePayment(line.id, parts[0].purchaseOrderId!, parts, shared, openSeenEur(line));
      this.bankStatements.update((rows) => rows.map((row) => (row.id === result.line.id ? result.line : row)));
      await Promise.all([this.refreshBank(), this.reload(['payments', 'containers'])]);
      // One container ('Splitsen'): its name, with its parts when there are several; else the containers.
      const text = numbers.length === 1 ? `Gekoppeld aan ${numbers[0]}${parts.length > 1 ? ` (${parts.length} delen)` : ''}.` : `Gekoppeld aan ${numbers.length} containers (${numbers.join(', ')}).`;
      this.containerToast(text, line, result.payments, known);
      return '';
    } catch (failure: unknown) {
      return this.refreshIfChanged(messageOf(failure, 'Koppelen mislukt'));
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * "Verdelen over containers" with an open payment among the parts (Emre,
   * 2026-10-16): one POST …/purchase-share links it with its part (it
   * follows the line) and adds the new ones. No "Ongedaan maken": undoing
   * would delete the open payments it linked; "Koppeling losmaken" on the
   * line stays.
   */
  async shareContainers(line: BankStatementLine, parts: BankPurchaseSharePart[], rows: readonly { name: string; amountEur: number }[]): Promise<string> {
    if (!this.cashRound()) return SERVER_PENDING;
    if (this.linking() !== null || !parts.length) return 'Er loopt al een koppeling.';
    this.linking.set(line.id);
    try {
      const result = await this.banking.sharePurchasePayment(line.id, parts, isRest(line), openSeenEur(line));
      this.bankStatements.update((items) => items.map((row) => (row.id === result.line.id ? result.line : row)));
      await Promise.all([this.refreshBank(), this.reload(['payments', 'containers'])]);
      // One amount per container: the parts of one container ('Splitsen': goods + Transactiekosten) add up.
      const byName = new Map<string, number>();
      rows.forEach((row, index) => byName.set(row.name, (byName.get(row.name) ?? 0) + Math.round((result.parts[index]?.amountEur ?? row.amountEur) * 100)));
      this.ui.toast(shareToast([...byName].map(([name, amount]) => ({ name, amountEur: amount / 100 }))), 'ok');
      return '';
    } catch (failure: unknown) {
      const response = failure as { status?: number; error?: { message?: unknown } | null } | null;
      const reason = typeof response?.error?.message === 'string' && response.error.message.trim();
      return (response?.status === 404 || response?.status === 405) && !reason ? 'Verdelen over containers kan zodra de server bijgewerkt is.' : this.refreshIfChanged(messageOf(failure, 'Koppelen mislukt'));
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * Transactiekosten on a bank line of their own, booked on a container
   * (Boeken als › Bankkosten › Bij een container, or the suggestion; Emre
   * 2026-10-19): a new Bijkomende kosten payment (transaction-fees.ts) on the
   * line, in the container's nacalculatie, never a company cost. The toast's
   * "Ongedaan maken" unlinks and removes it. Returns the refusal, or ''.
   */
  async bookContainerFee(line: BankStatementLine, orderId: number, toastFailure = true): Promise<string> {
    if (this.linking() !== null) return 'Er loopt al een koppeling.';
    const view = this.purchaseViews().find((item) => item.order.id === orderId);
    const name = containerName({ id: orderId, number: view?.order.number, alias: view?.order.alias });
    /* On a partly linked transaction the charge is its open rest (2026-12-17). */
    const open = this.lineToLink(line), shared = isRest(open);
    const known = new Set(this.payments().map((row) => row.id));
    this.linking.set(line.id);
    try {
      const result = await this.banking.addPurchasePayment(line.id, orderId, [feePaymentPart(this.lineDay(line), Math.abs(open.amountEur))], shared, openSeenEur(open));
      this.bankStatements.update((rows) => [result.line, ...rows.filter((row) => row.id !== result.line.id)]);
      await this.refreshBank(); await this.reload(['costs', 'payments', 'containers']);
      this.flash(line.id);
      this.containerToast(`Transactiekosten ${formatEuro(Math.abs(open.amountEur))} bij ${name} (Bijkomende kosten)`, line, result.payments, known);
      return '';
    } catch (failure: unknown) {
      const message = messageOf(failure, 'Boeken mislukt');
      if (toastFailure) this.ui.toast(message, 'err');
      return this.refreshIfChanged(message);
    } finally {
      this.linking.set(null);
    }
  }

  /** The toast after new container payments; "Ongedaan maken" only for payments this click made (`known`: the ids from before). */
  private containerToast(text: string, line: BankStatementLine, payments: readonly { id: number; orderId: number }[], known: ReadonlySet<number>): void {
    const made = payments.filter((payment) => !known.has(payment.id));
    if (!made.length) { this.ui.toast('Deze betaling staat al op de transactie.'); return; }
    this.ui.toast(text, 'ok', { label: 'Ongedaan maken', run: () => void this.undoContainers(line, made) });
  }

  /** Takes off exactly these payments (never the whole transaction: another part may hang on it) and deletes them. */
  private async undoContainers(line: BankStatementLine, payments: readonly { id: number; orderId: number }[]): Promise<void> {
    if (this.linking() !== null || !payments.length) return;
    this.linking.set(line.id);
    try {
      await this.banking.unlinkPayments(line.id, payments.map((payment) => `p${payment.id}`));
      for (const payment of payments) await this.sourcing.deletePayment(payment.orderId, payment.id);
      await Promise.all([this.refreshBank(), this.reload(['payments', 'containers'])]);
      this.ui.toast('Ontkoppeld.');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken mislukt'), 'err');
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * "Koppeling losmaken" of a linked line. An outgoing line asks with
   * everything it carries and comes off it cleanly (bank-unlink.ts: a part of
   * a payment in parts goes back or leaves, Transactiekosten and a difference
   * cost go). `keepPayments` (Splitsing aanpassen, which links the same
   * payments again) and a receipt keep the old unlink: the payments stay; a
   * receipt the link created goes. `only` (Splitsing aanpassen): just those
   * parts come off; a cost beside them stays on the transaction.
   */
  unlinkLine(line: BankStatementLine, keepPayments = false, only: readonly string[] = []): void {
    if (this.linking() !== null) return;
    const receipt = line.salesPaymentId != null;
    if (!receipt && !keepPayments) { void this.unlinkWithPlan(line); return; }
    this.ui.confirm({ title: 'Koppeling losmaken',
      message: receipt && line.allocationCreatedPayment ? 'Koppeling losmaken? De ontvangst die bij het koppelen werd aangemaakt, wordt verwijderd.' : 'Koppeling losmaken? De betalingen blijven staan.',
      confirmLabel: 'Koppeling losmaken', danger: true }, async () => {
      this.linking.set(line.id);
      try {
        if (receipt) await this.banking.unallocate(line.id); else await this.banking.unlinkPayments(line.id, only);
        await Promise.all([this.refreshBank(), this.reload(['costs', 'payments', 'containers'])]);
        this.flash(line.id);
        this.ui.toast('Koppeling losgemaakt');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Losmaken mislukt'), 'err');
      } finally {
        this.linking.set(null);
      }
    });
  }

  /** "Losmaken" of one part of a transaction that carries several, or is partly linked (2026-12-17): `key` is the part's c<id>, k<id> or p<id>; the others stay. */
  unlinkPart(line: BankStatementLine, key: string): void {
    if (this.linking() !== null || !/^[ckp]\d+$/.test(key)) return;
    void this.unlinkWithPlan(line, key);
  }

  private async unlinkWithPlan(line: BankStatementLine, only: string | null = null): Promise<void> {
    const done = await this.unlinks.run(line, (on) => this.linking.set(on ? line.id : null), only);
    if (!done) return;
    await Promise.all([this.refreshBank(), this.reload(['costs', 'payments', 'containers'])]);
    this.flash(line.id);
  }

  /** "Ongedaan maken" of "Boeken als…" (both legs of a transfer or cancellation). */
  async unclassifyLine(line: BankStatementLine): Promise<void> {
    if (line.ticaSettlementId) { this.openTicaSettlement(line.ticaSettlementId); return; }
    if (this.linking() !== null) return;
    this.linking.set(line.id);
    try {
      await this.banking.unclassify(line.id);
      await this.refreshBank();
      this.flash(line.id);
      this.ui.toast(line.classification === 'CANCELLATION' ? 'Annulatie ongedaan gemaakt: beide bankregels zijn vrij' : 'Boeken als ongedaan gemaakt');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken mislukt'), 'err');
    } finally {
      this.linking.set(null);
    }
  }

  /**
   * "Transactie zoeken" for a payment without a transaction (§3.11): Transacties
   * in the payment's direction, five days either side, the amount as search;
   * the party is shown, not filtered (bank names differ).
   */
  searchTransaction(payment: { amountEur: number; paidOn: string; party?: string | null; description?: string | null; account?: string | null; incoming?: boolean }): void {
    const amount = Math.abs(round2(payment.amountEur)).toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const account = payment.account ? this.canonicalAccount(payment.account) : '';
    this.searchedFrom.set([payment.description, payment.party].filter(Boolean).join(' · ') || null);
    this.searchedQuery = amount;
    this.unbankedOpen.set(false);
    this.go({ view: 'bank', tab: 'movements', dir: payment.incoming ? 'in' : 'out', link: '', q: amount,
      from: addDays(payment.paidOn, -5), to: addDays(payment.paidOn, 5), account: account && this.bankLedger().accounts.some((row) => row.account === account && !row.archived) ? account : '' }, 'push');
  }

  /** `b` without a manual account (every account comes from Odoo): say so instead of opening the form. */
  noteOnOdoo(): void {
    const label = this.accountsView().filter((account) => account.source === 'ODOO').map((account) => account.label).join(', ') || 'je rekening';
    this.ui.toast(`Transacties van ${label} komen uit Odoo`);
  }

  /* ------------------------------------------------ accounts that count, the buffer */

  /** "Telt mee in de kasprognose" on or off (§3.12); turning off asks first. */
  setCountsInCash(key: string, counts: boolean): void {
    const label = this.accountLabel(key);
    const apply = async (): Promise<void> => {
      try {
        const saved = await this.banking.setCountsInCash(key, counts);
        this.bankAccounts.update((rows) => rows.some((row) => row.key === saved.key) ? rows.map((row) => (row.key === saved.key ? saved : row)) : [...rows, saved]);
        this.ui.toast(`${label} telt ${counts ? 'weer' : 'niet meer'} mee in de kasprognose`);
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      }
    };
    if (counts) { void apply(); return; }
    this.ui.confirm({ title: 'Niet meetellen', message: `${escapeHtml(label)} niet meetellen in de kaslijn en de kasprognose? Het saldo blijft op Bank staan.`,
      confirmLabel: 'Niet meetellen' }, () => void apply());
  }

  /** The buffer of "krap" (null goes back to € 10.000); one amount for the company, also in Analyses. */
  async saveBuffer(eur: number | null): Promise<boolean> {
    try {
      this.cashSettings.set(await this.cash.saveSettings(eur));
      this.ui.toast(eur === null ? 'Buffer terug op € 10.000' : `Buffer bewaard: ${formatEuro(eur)}`);
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
      return false;
    }
  }
}

/** A CSV with the BOM the accountant's Excel needs, as a file (Delen and Downloaden alike). */
function csvFile(text: string, name: string): File {
  return new File(['\ufeff' + text], name, { type: CSV_TYPE });
}
