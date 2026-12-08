import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { BankAiApi } from '../../core/api/bank-ai-api';
import type { BankAiAnswer, BankAiCandidate } from '../../core/api/bank-ai-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import { InvoiceFinderApi } from '../../core/api/invoice-finder-api';
import type { InvoiceRow } from '../../core/api/invoice-finder-api';
import type { OdooBill } from './bank-match';
import { aiQuestions } from './bank-suggestions';
import { FinanceState } from './finance-state';
import type { FinanceSource } from './finance-state';

/** At most this many questions to Claude per page load. */
const AI_PER_LOAD = 12;
/** Claude is asked only when these sources loaded cleanly: a question on stale data would be stored as if it were current. */
const AI_SOURCES: readonly FinanceSource[] = ['statements', 'costs', 'orders', 'payments', 'containers', 'customers', 'suppliers'];

/**
 * The incoming Odoo bills of "Nieuw in Odoo" as suggestion candidates: EUR, a positive total, and either registrable or
 * blocked only because the Odoo source is the demo (so the local demo shows them). The title reads like the finder's
 * row: "Peppol · Verhoeven Transport BV · VT-2026-0412".
 */
function billsOf(rows: readonly InvoiceRow[]): OdooBill[] {
  const bills: OdooBill[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const odoo = row.odoo;
    if (row.source !== 'ODOO' || row.direction !== 'IN' || !odoo || !(odoo.registrable || odoo.blockedBy === 'DEMO') || row.currency !== 'EUR'
      || row.amount == null || !(row.amount > 0) || seen.has(odoo.moveId)) continue;
    seen.add(odoo.moveId);
    const party = row.party?.name?.trim() || null, number = row.number?.trim() || null, day = (row.date ?? '').slice(0, 10);
    bills.push({ kind: 'odoo-bill', moveId: odoo.moveId, title: [row.peppolState ? 'Peppol' : 'Odoo', party, number].filter(Boolean).join(' · '),
      amountEur: Math.round(row.amount * 100) / 100, credit: row.kind === 'CREDIT_NOTE', party, number, day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null });
  }
  return bills;
}

const sameBills = (left: readonly OdooBill[], right: readonly OdooBill[]): boolean => left.length === right.length && left.every((bill, index) => {
  const other = right[index];
  return bill.moveId === other.moveId && bill.title === other.title && bill.amountEur === other.amountEur && bill.credit === other.credit
    && bill.party === other.party && bill.number === other.number && bill.day === other.day;
});

/** A stored answer that settles a line for good: dismissed ("Niet juist") or refused by Claude. */
const settled = (answer: BankAiAnswer | undefined): boolean => !!answer && (answer.dismissed || answer.outcome === 'REFUSED');

/** Ask (again) only without an answer, or when the line now has a candidate the stored answer never saw. */
const askAgain = (answer: BankAiAnswer | undefined, candidates: readonly BankAiCandidate[]): boolean =>
  !answer || (!settled(answer) && candidates.some((candidate) => !(answer.candidateKeys ?? []).includes(candidate.key)));

/**
 * Bank matching beyond the rules (2026-12-08), for the whole of Kosten & bank: the Peppol/Odoo bills that wait in Odoo
 * as candidates, Claude's stored answers, and the quiet loop that asks Claude about open lines no rule could place.
 * It writes only FinanceState.odooBills and aiPicks; nothing here links, books or creates a payment: a suggestion is
 * accepted with the existing Koppelen or "Registreren en koppelen". Never a toast of its own; a failure only means
 * fewer suggestions. Provided by CostsPage next to FinanceState.
 */
@Injectable()
export class BankMatchState {
  private readonly state = inject(FinanceState);
  private readonly finder = inject(InvoiceFinderApi);
  private readonly api = inject(BankAiApi);

  /** The server asks Claude (it has the key and it is switched on); false until the overview says so, and after a failure or a 404. */
  readonly available = signal(false);
  /** The latest bills request answered (or failed): Claude waits for it, so a question never misses a bill. */
  private readonly billsSettled = signal(false);
  private readonly costCount = computed(() => this.state.costs().length);
  private billTicket = 0;
  private overviewTicket = 0;
  /** Answers learned while an overview was on its way: they win over it. */
  private readonly newer = new Map<number, BankAiAnswer>();

  /* The loop: one question at a time, each line once per page load, at most AI_PER_LOAD, stopped by the first failure. */
  private readonly asking = signal(false);
  private readonly tried = new Set<number>();
  private asked = 0;
  private stopped = false;

  /** The open line whose suggestion is a bill, by the bill's move id; none when two lines point at the same bill. */
  private readonly billLines = computed(() => {
    const lines = new Map(this.state.bankStatements().map((line) => [line.id, line]));
    const found = new Map<number, BankStatementLine | null>();
    for (const { lineId, target } of this.state.suggestions().values()) {
      if (target.kind !== 'odoo-bill') continue;
      const line = lines.get(lineId);
      if (line) found.set(target.moveId, found.has(target.moveId) ? null : line);
    }
    return found;
  });

  constructor() {
    /* After every load, and when a cost comes or goes (a registered bill is a cost now): the bills again. */
    effect(() => {
      const loaded = this.state.loadedAt() !== null;
      this.costCount();
      if (loaded) untracked(() => void this.loadBills());
    });
    /* After every load: whether Claude is there, and every stored answer. */
    effect(() => {
      if (this.state.loadedAt() !== null) untracked(() => void this.loadOverview());
    });
    /* The next question, once everything it is built from is in and clean. */
    effect(() => {
      if (!this.available() || !this.billsSettled() || this.asking() || this.state.loading() || this.state.containersLoading() || this.state.linking() !== null
        || this.state.sourceErrors(AI_SOURCES).length || (!this.state.suppliers().length && this.state.purchaseViews().length > 0)) return;
      if (this.stopped || this.asked >= AI_PER_LOAD) return;
      const stored = this.state.aiPicks();
      const question = aiQuestions(this.state.suggestionInput(), this.state.suggestions(), (lineId) => this.tried.has(lineId) || settled(stored.get(lineId)))
        .find((row) => askAgain(stored.get(row.lineId), row.candidates));
      if (question) untracked(() => void this.ask(question));
    });
  }

  /** The open line suggested for a bill (Facturen's dashed chip, the register sheet's preselected transaction). */
  lineForBill(moveId: number | null | undefined): BankStatementLine | null {
    return moveId == null ? null : this.billLines().get(moveId) ?? null;
  }

  /** "Niet juist": the pick is hidden for good, here and on every other screen. Throws when the server refused. */
  async dismiss(lineId: number): Promise<void> {
    const answer = await this.api.dismiss(lineId);
    this.remember({ ...answer, lineId, dismissed: true });
  }

  private remember(answer: BankAiAnswer): void {
    this.newer.set(answer.lineId, answer);
    this.state.aiPicks.update((answers) => new Map(answers).set(answer.lineId, answer));
  }

  private async loadBills(): Promise<void> {
    const ticket = ++this.billTicket;
    this.billsSettled.set(false);
    let bills: OdooBill[] = [];
    try {
      const page = await this.finder.list({ direction: 'IN', scope: 'ODOO_NEW', limit: 100 });
      bills = billsOf(page.rows ?? []);
    } catch {
      /* No Odoo, an older server or a failure: no bills, the rules and Claude go on without them. */
    }
    if (ticket !== this.billTicket) return;
    if (!sameBills(this.state.odooBills(), bills)) this.state.odooBills.set(bills);
    this.billsSettled.set(true);
  }

  private async loadOverview(): Promise<void> {
    const ticket = ++this.overviewTicket;
    this.newer.clear();
    try {
      const overview = await this.api.overview();
      if (ticket !== this.overviewTicket) return;
      const answers = new Map((overview.answers ?? []).map((answer) => [answer.lineId, answer]));
      for (const [lineId, answer] of this.newer) answers.set(lineId, answer);
      this.state.aiPicks.set(answers);
      this.available.set(overview.available === true);
    } catch {
      /* A 404 (an older server) or a failure: no questions; the answers already on screen stay. */
      if (ticket === this.overviewTicket) this.available.set(false);
    }
  }

  private async ask(question: { lineId: number; candidates: BankAiCandidate[] }): Promise<void> {
    this.tried.add(question.lineId);
    this.asked++;
    this.asking.set(true);
    try {
      const answer = await this.api.ask(question.lineId, question.candidates);
      if (answer?.lineId === question.lineId) this.remember(answer);
      else this.stopped = true;
    } catch {
      /* Busy, a cap, no answer from Claude, the line changed: no more questions this page load, and no toast. */
      this.stopped = true;
    } finally {
      this.asking.set(false);
    }
  }
}
