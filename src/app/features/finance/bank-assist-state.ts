import { Injectable, computed, inject, signal } from '@angular/core';
import { BankAssistApi } from '../../core/api/bank-assist-api';
import type { BankAssistParty, BankAssistProposal, BankQuestionFilter } from '../../core/api/bank-assist-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import { messageOf } from '../../core/api/errors';
import type { RecurringCost } from '../../core/api/models';
import { bankOddities } from './bank-oddities';
import type { BankOddity } from './bank-oddities';
import { answerQuestion, transactiesFilter } from './bank-question';
import type { BankAnswer, LinkedCostFacts } from './bank-question';
import { bankTextOf } from './bank-text';
import { partyRegimeOf } from './cost-regime-fields';
import { blankRecurring } from './finance-sections';
import { FinanceState } from './finance-state';

/** One request holds at most this many lines (the server's own limit). */
const BATCH = 25;
const MAX_PARTIES = 400;
const PROPOSALS_KEY = 'enrosed.bank.assist.proposals';
const PROPOSALS_KEPT = 300;
const ODDITIES_KEY = 'enrosed.bank.oddities.dismissed';
const ODDITIES_SHOWN = 3;
const NO_ANSWER = 'De AI kon geen uitleg geven.';
const NAMELESS = /^(banktransactie|kaartbetaling)$/i;
/** A title in the bank's own words: its name, or its charges. */
const BANK_WORDS = /\b(kbc|belfius|ing|bnp|paribas|fortis|argenta|wise|bank|kosten|aanrekening|intrest|rente|provisie|commissie)\b/i;

/** The one fixed sentence behind "Wat ziet de AI?" of "Wat is dit?". */
export const ASSIST_SEES = 'De AI krijgt van deze transactie de dag, de naam en de mededeling zonder rekening- en kaartnummers, en je lijst Aan wie. '
  + 'Geen bedragen. Er wordt niets geboekt of gekoppeld.';
/** The one fixed sentence behind "Wat ziet de AI?" of "Vraag het je bank". */
export const QUESTION_SEES = 'De AI krijgt enkel je vraag en je lijst Aan wie; het antwoord rekent de ERP zelf uit.';

/** A line whose bank text says little: no counterparty, or a title in the bank's own words. */
export function crypticLine(line: Pick<BankStatementLine, 'counterparty' | 'reference'>): boolean {
  if (!(line.counterparty ?? '').trim()) return true;
  const title = bankTextOf(line).title;
  return NAMELESS.test(title) || BANK_WORDS.test(title);
}

/** FNV-1a over the line's own words: a proposal is kept only while the line reads as it did. */
function textHash(line: Pick<BankStatementLine, 'counterparty' | 'reference'>): string {
  const text = `${line.counterparty ?? ''}\n${line.reference ?? ''}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}
const keyOf = (line: Pick<BankStatementLine, 'id' | 'counterparty' | 'reference'>): string => `${line.id}:${textHash(line)}`;

/* Browser storage can be missing or refuse (private window, blocked site data): every access is guarded. */
function store(kind: 'session' | 'local'): Storage | null {
  try { return kind === 'session' ? (typeof sessionStorage === 'undefined' ? null : sessionStorage) : (typeof localStorage === 'undefined' ? null : localStorage); }
  catch { return null; }
}
function readJson<T>(kind: 'session' | 'local', key: string, fallback: T): T {
  try { const raw = store(kind)?.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
function writeJson(kind: 'session' | 'local', key: string, value: unknown): void {
  try { store(kind)?.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: memory only for this visit */ }
}

const statusOf = (failure: unknown): number => (failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0);

/** A question on its way or answered, and where it was asked (Bank's field or the Transacties search). */
export interface BankQuestionState {
  text: string;
  place: 'bank' | 'transactions';
  busy: boolean;
  filter: BankQuestionFilter | null;
  error: string | null;
}

/**
 * Extra AI on Bank and Transacties (2026-12-10), provided by CostsPage beside FinanceState: whether the server can ask
 * Claude, what Claude made of a bank line ("Wat is dit?": one Dutch line, the merchant, a privé or bank-cost hint;
 * cached in memory and per tab in sessionStorage by line and text), "Vraag het je bank" (Claude turns only the question
 * into a filter; bank-question.ts computes the answer here), and "Opvallend" (bank-oddities.ts, no AI). Claude is
 * asked only on his act, one request at a time, at most 25 lines each; never in the background on load. Nothing here
 * links or books (owner rule 2026-12-10: a cost needs its invoice).
 */
@Injectable()
export class BankAssistState {
  private readonly state = inject(FinanceState);
  private readonly api = inject(BankAssistApi);

  /** The server asks Claude; false until its status said so, and after a 404 or a failure. */
  readonly available = signal(false);
  private readonly ready: Promise<void>;

  /* ------------------------------------------------------------------ proposals */

  /** By `lineId:hash(counterparty + reference)`. */
  private readonly cache = signal<ReadonlyMap<string, BankAssistProposal>>(new Map(Object.entries(readJson<Record<string, BankAssistProposal>>('session', PROPOSALS_KEY, {}))));
  /** Lines on their way to Claude. */
  readonly pending = signal<ReadonlySet<number>>(new Set());
  /** Lines Claude could not explain this visit, with the sentence to show. */
  readonly failures = signal<ReadonlyMap<number, string>>(new Map());
  private queue: number[] = [];
  private running = false;

  constructor() {
    this.ready = this.loadStatus();
  }

  private async loadStatus(): Promise<void> {
    try { this.available.set((await this.api.status()).available === true); } catch { this.available.set(false); }
  }

  /**
   * What Claude made of a line, while the line still reads as it did when asked; null without one. The seam for
   * "Factuur zoeken in je mail": merchant and explanation give the search words.
   */
  proposalFor(lineId: number): BankAssistProposal | null {
    const line = this.state.bankStatements().find((row) => row.id === lineId);
    return line ? this.cache().get(keyOf(line)) ?? null : null;
  }

  busyFor(lineId: number): boolean { return this.pending().has(lineId); }
  failureFor(lineId: number): string | null { return this.failures().get(lineId) ?? null; }

  /** "Wat is dit?" on one line. */
  explain(line: BankStatementLine): Promise<void> { return this.ask([line]); }

  /**
   * Asks Claude about the lines it has no fresh answer for: in batches of at most 25, one request at a time. A cap
   * (429) stops what still waits. Never throws; a failure shows on the line.
   */
  async ask(lines: readonly BankStatementLine[]): Promise<void> {
    await this.ready;
    if (!this.available()) return;
    const waiting = this.pending();
    const fresh = [...new Map(lines.filter((line) => !this.cache().has(keyOf(line)) && !waiting.has(line.id)).map((line) => [line.id, line])).values()];
    if (!fresh.length) return;
    this.queue.push(...fresh.map((line) => line.id));
    this.pending.update((set) => new Set([...set, ...fresh.map((line) => line.id)]));
    this.failures.update((map) => { const next = new Map(map); for (const line of fresh) next.delete(line.id); return next; });
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const ids = this.queue.splice(0, BATCH);
        try {
          const answer = await this.api.proposals(ids, this.parties());
          const lines = new Map(this.state.bankStatements().map((row) => [row.id, row]));
          const next = new Map(this.cache());
          const answered = new Set<number>();
          for (const proposal of answer.proposals ?? []) {
            const line = lines.get(proposal.lineId);
            if (!line || !ids.includes(proposal.lineId) || answered.has(proposal.lineId)) continue;
            answered.add(proposal.lineId);
            /* An empty merchant reads as the bank's own title, so the seam always has a name to search with. */
            next.set(keyOf(line), { ...proposal, merchant: proposal.merchant?.trim() || bankTextOf(line).title, explanation: proposal.explanation?.trim() ?? '' });
          }
          this.keep(next);
          const missing = ids.filter((id) => !answered.has(id));
          if (missing.length) this.fail(missing, NO_ANSWER);
        } catch (failure) {
          const status = statusOf(failure);
          this.fail(ids, status === 409 || status === 429 || status === 400 ? messageOf(failure, NO_ANSWER) : NO_ANSWER);
          if (status === 429 || status === 404) {
            const dropped = this.queue.splice(0);
            this.fail(dropped, status === 429 ? messageOf(failure, NO_ANSWER) : NO_ANSWER);
            ids.push(...dropped);
          }
          if (status === 404) this.available.set(false);
        } finally {
          const done = new Set(ids);
          this.pending.update((set) => new Set([...set].filter((id) => !done.has(id))));
        }
      }
    } finally { this.running = false; }
  }

  private fail(ids: readonly number[], message: string): void {
    if (!ids.length) return;
    this.failures.update((map) => { const next = new Map(map); for (const id of ids) next.set(id, message); return next; });
  }

  /** The newest answers win; the tab keeps at most 300 of them. */
  private keep(next: Map<string, BankAssistProposal>): void {
    const entries = [...next.entries()].slice(-PROPOSALS_KEPT);
    this.cache.set(new Map(entries));
    writeJson('session', PROPOSALS_KEY, Object.fromEntries(entries));
  }

  /** His Aan wie names with their category and regime (at most 400, names cut at 120). */
  private parties(): BankAssistParty[] {
    return this.state.costParties().slice(0, MAX_PARTIES).map((party) => ({ name: party.name.trim().slice(0, 120), category: party.category ?? null, vatRegime: party.vatRegime ?? null }))
      .filter((party) => !!party.name);
  }

  /* -------------------------------------------------------- Vraag het je bank */

  readonly question = signal<BankQuestionState | null>(null);
  private ticket = 0;

  /** A question from Bank's field or the Transacties search: Claude makes the filter, the answer is computed here. */
  async askQuestion(text: string, place: BankQuestionState['place']): Promise<void> {
    const question = text.trim().slice(0, 300);
    if (!question) return;
    const ticket = ++this.ticket;
    this.question.set({ text: question, place, busy: true, filter: null, error: null });
    await this.ready;
    if (ticket !== this.ticket) return;
    if (!this.available()) { this.question.set({ text: question, place, busy: false, filter: null, error: 'Vragen aan de AI kan nu niet.' }); return; }
    try {
      const names = this.state.costParties().slice(0, MAX_PARTIES).map((party) => party.name.trim().slice(0, 120)).filter(Boolean);
      const filter = await this.api.question(question, this.state.today(), names);
      if (ticket === this.ticket) this.question.set({ text: question, place, busy: false, filter, error: null });
    } catch (failure) {
      if (ticket === this.ticket) this.question.set({ text: question, place, busy: false, filter: null, error: messageOf(failure, 'De AI kon je vraag niet beantwoorden.') });
    }
  }

  clearQuestion(): void {
    this.ticket++;
    this.question.set(null);
  }

  /** The costs linked to each line (their payments' lines, and a legacy cost's own line). */
  private readonly linkedCosts = computed(() => {
    const map = new Map<number, LinkedCostFacts[]>();
    const add = (lineId: number | null | undefined, facts: LinkedCostFacts): void => {
      if (lineId == null) return;
      const list = map.get(lineId) ?? [];
      if (!list.some((item) => item.party === facts.party && item.category === facts.category)) list.push(facts);
      map.set(lineId, list);
    };
    for (const cost of this.state.costs()) {
      const facts = { party: cost.party ?? null, category: cost.category ?? '' };
      add(cost.bankStatementLineId, facts);
      for (const payment of cost.payments ?? []) add(payment.bankStatementLineId, facts);
    }
    return map;
  });
  private readonly activeLines = computed(() => this.state.bankStatements().filter((line) => this.state.officialBankLine(line) && !this.state.archivedBankLine(line)));

  /** The answer of the question shown, over the data on screen now (it follows a refresh). */
  readonly answer = computed<BankAnswer | null>(() => {
    const filter = this.question()?.filter;
    return filter ? answerQuestion(filter, { lines: this.activeLines(), lineDay: (line) => this.state.lineDay(line), linkedCosts: this.linkedCosts() }) : null;
  });

  /** "Toon in Transacties": the same selection with Transacties' own filters, when they can say it. */
  showInTransacties(): void {
    const filter = this.question()?.filter;
    const patch = filter ? transactiesFilter(filter) : null;
    if (!patch) return;
    const period = patch.from || patch.to ? { period: 'custom' as const, from: patch.from, to: patch.to } : { period: 'all' as const, from: '', to: '' };
    if (this.question()?.place === 'bank') this.clearQuestion();
    this.state.go({ view: 'bank', tab: 'movements', account: '', q: patch.q, dir: patch.dir, link: patch.link, ...period }, 'push');
  }

  /* ---------------------------------------------------------------- Opvallend */

  private readonly dismissed = signal<readonly string[]>(readJson<string[]>('local', ODDITIES_KEY, []).filter((id) => typeof id === 'string'));
  private readonly allOddities = computed(() => {
    const recurringLines = new Set<number>(), containerLines = new Set<number>(), names = new Map<number, string>();
    for (const cost of this.state.costs()) {
      if (cost.party?.trim()) {
        if (cost.bankStatementLineId != null) names.set(cost.bankStatementLineId, cost.party);
        for (const payment of cost.payments ?? []) if (payment.bankStatementLineId != null) names.set(payment.bankStatementLineId, cost.party);
      }
      if (!cost.recurringCostId) continue;
      if (cost.bankStatementLineId != null) recurringLines.add(cost.bankStatementLineId);
      for (const payment of cost.payments ?? []) if (payment.bankStatementLineId != null) recurringLines.add(payment.bankStatementLineId);
    }
    for (const payment of this.state.payments()) if (payment.bankStatementLineId != null) containerLines.add(payment.bankStatementLineId);
    return bankOddities({ today: this.state.today(), lines: this.activeLines(), lineDay: (line) => this.state.lineDay(line), recurringLineIds: recurringLines,
      containerLineIds: containerLines, recurringNames: this.state.recurring().flatMap((row) => [row.name, row.party ?? '']).filter(Boolean),
      nameOf: (line) => names.get(line.id) ?? (this.proposalFor(line.id)?.merchant || null) });
  });
  /** At most three, without the ones he called right. */
  readonly oddities = computed<BankOddity[]>(() => {
    const hidden = new Set(this.dismissed());
    return this.allOddities().filter((item) => !hidden.has(item.id)).slice(0, ODDITIES_SHOWN);
  });

  /** "Klopt zo": hidden for good in this browser. */
  dismissOddity(item: BankOddity): void {
    const next = [...new Set([...this.dismissed(), item.id])].slice(-500);
    this.dismissed.set(next);
    writeJson('local', ODDITIES_KEY, next);
  }

  /** The row's action: the transaction, or for a subscription the vaste kost sheet, prefilled; nothing is saved. */
  actOnOddity(item: BankOddity): void {
    if (item.kind !== 'subscription') { this.state.openLine(item.lineId); return; }
    this.state.recurringDraft.set(this.subscriptionDraft(item));
  }

  /**
   * A monthly vaste kost for a card subscription: his own name for it (and its category, rate and regime) when the
   * Aan wie list knows it, else the merchant as Software & abonnementen with a Belgian regime still to confirm; the
   * amount the newest charge (excl. from the rate); the first date one month after that charge, after today.
   */
  private subscriptionDraft(item: BankOddity): RecurringCost {
    const today = this.state.today();
    const defaults = this.state.partyDefaultsFor(item.name);
    const name = (defaults?.name ?? item.name).slice(0, 200);
    const hint = partyRegimeOf(name, this.state.costPartyFor(name), this.state.costs());
    const regime = hint?.vatRegime && hint.regimeConfirmed ? hint.vatRegime : 'BE';
    const noVat = regime === 'EXEMPT' || regime === 'OUT_OF_SCOPE' || regime === 'NO_INVOICE';
    const reverse = regime === 'EU_GOODS' || regime === 'EU_SERVICES' || regime === 'NON_EU_SERVICES';
    const vatPct = noVat ? null : defaults?.vatPct ?? 21;
    const excl = noVat || reverse || !vatPct ? item.amountEur : Math.round(item.amountEur / (1 + vatPct / 100) * 100) / 100;
    let start = item.day;
    while (start <= today) start = nextMonth(start, item.day);
    return { ...blankRecurring(today), name, party: name, category: defaults?.category || 'SOFTWARE', amountExclEur: excl, vatPct, salesChannel: defaults?.salesChannel ?? null,
      interval: 'MONTHLY', startDate: start, vatRegime: regime, vatRegimeConfirmed: regime !== 'BE' || !!hint?.regimeConfirmed,
      supplierCountry: regime === 'BE' ? 'BE' : hint?.country ?? null };
  }
}

/** One month after `day`, on the day of month of `anchor` (the 31st clamped to the month's end). */
function nextMonth(day: string, anchor: string): string {
  const year = Number(day.slice(0, 4)), month = Number(day.slice(5, 7));
  const total = year * 12 + month; // month is 1-based: this is the next month, 0-based
  const nextYear = Math.floor(total / 12), nextMonthIndex = total % 12;
  const last = new Date(Date.UTC(nextYear, nextMonthIndex + 1, 0)).getUTCDate();
  return `${nextYear}-${String(nextMonthIndex + 1).padStart(2, '0')}-${String(Math.min(Number(anchor.slice(8, 10)), last)).padStart(2, '0')}`;
}
