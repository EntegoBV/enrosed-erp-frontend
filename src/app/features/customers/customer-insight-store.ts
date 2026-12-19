import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/api/api.config';
import type { ResearchView } from '../../core/api/company-research-api';
import { Auth } from '../../core/api/auth';
import type { ErpExplainAnswer } from '../../core/api/erp-ai-api';
import type { CustomerInsight } from './customer-insight-model';

export interface SavedAdvice {
  id: number;
  createdAt: string;
  basis: CustomerInsight;
  answer: ErpExplainAnswer;
}
interface History { items: SavedAdvice[]; more: boolean; }
interface InsightView {
  customerId: number;
  checkedAt: string;
  refreshNeeded: boolean;
  aiAvailable: boolean;
  adviceState: 'IDLE' | 'RUNNING' | 'FAILED' | 'BUSY' | 'LIMITED' | 'INTERRUPTED';
  adviceCurrent: boolean;
  data: { figures: CustomerInsight };
  history: History;
  companyCheck?: ResearchView | null;
}

/** One live state per open customer and staff session. The durable copy lives only in the ERP. */
export class InsightState {
  readonly view = signal<InsightView | null>(null);
  readonly reading = signal(false);
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly older = signal<SavedAdvice[]>([]);
  readonly loadingHistory = signal(false);
  readonly historyError = signal('');
  readonly historyMore = signal(false);
  readonly figures = computed(() => this.view()?.data.figures ?? null);
  readonly latest = computed(() => this.view()?.history.items[0] ?? null);
  readonly running = computed(() => this.submitting() || (this.view()?.adviceState === 'RUNNING' && !this.error()));
  readonly failure = computed(() => {
    switch (this.view()?.adviceState) {
      case 'LIMITED': return 'De limiet voor AI-advies is bereikt. Probeer het later opnieuw.';
      case 'FAILED': return 'Er kwam geen bruikbaar advies terug. Je eerdere inzichten blijven bewaard.';
      case 'INTERRUPTED': return 'De vorige berekening werd onderbroken. Probeer opnieuw.';
      case 'BUSY': return 'De AI is even bezet. Probeer het straks opnieuw.';
      default: return '';
    }
  });
  private readonly url: string;
  private viewers = 0;
  private polling?: ReturnType<typeof setTimeout>;
  private lastRead = 0;

  constructor(readonly id: number, private readonly http: HttpClient, private readonly active: () => boolean) {
    this.url = api('/api/customers/' + id + '/insight');
  }

  attach() {
    this.viewers++;
    // The preview and edit sheet often mount together. A single read keeps them in sync.
    if (!this.view() || Date.now() - this.lastRead > 2000 || this.running()) void this.load();
    return () => {
      if (--this.viewers === 0) this.stop();
    };
  }

  inUse() { return this.viewers > 0 || this.reading() || this.submitting(); }
  stop() { clearTimeout(this.polling); }

  private accept(next: InsightView) {
    if (!this.active() || next.customerId !== this.id) return;
    if (this.latest()?.id !== next.history.items[0]?.id || this.view()?.history.more !== next.history.more) {
      this.older.set(next.history.items.slice(1));
      this.historyMore.set(next.history.more);
    }
    this.lastRead = Date.now();
    this.view.set(next);
  }

  private schedulePoll() {
    this.stop();
    if (this.active() && this.viewers && this.running()) this.polling = setTimeout(() => void this.load(false, true), 1200);
  }

  async load(refresh = false, poll = false) {
    if (!this.active() || this.reading() || this.submitting()) return;
    this.stop();
    this.reading.set(true);
    this.error.set('');
    try {
      const fetch = (fresh: boolean) => firstValueFrom(this.http.get<InsightView>(this.url + (fresh ? '?refresh=true' : ''), { timeout: 20000 }));
      const value = await fetch(refresh);
      this.accept(value);
      if (value.refreshNeeded && !refresh && this.active() && (!poll || value.adviceState !== 'RUNNING')) {
        this.accept(await fetch(true));
      }
    } catch (failure) {
      if (!this.active()) return;
      if ([401, 403, 404].includes((failure as { status?: number }).status ?? 0)) this.view.set(null);
      this.error.set(this.view() ? 'Niet bijgewerkt. Je ziet het laatst bewaarde inzicht.' : 'Het inzicht kon niet laden.');
    } finally {
      this.reading.set(false);
      this.schedulePoll();
    }
  }

  async ask() {
    if (!this.active() || this.reading() || this.running() || !this.view()?.aiAvailable || !this.figures()?.documents) return;
    this.submitting.set(true);
    this.error.set('');
    try {
      // The server computes the figures. The browser never supplies editable advice or financial data.
      const suffix = this.view()?.adviceCurrent ? '?regenerate=true' : '';
      this.accept(await firstValueFrom(this.http.post<InsightView>(this.url + '/advice' + suffix, null, { timeout: 20000 })));
    } catch {
      if (this.active()) this.error.set('Geen bevestiging ontvangen. Laad het inzicht opnieuw om de voortgang te zien.');
    } finally {
      this.submitting.set(false);
      this.schedulePoll();
    }
  }

  async more() {
    const before = this.older().at(-1)?.id;
    const latest = this.latest()?.id;
    if (!before || this.loadingHistory() || !this.active()) return;
    this.historyError.set('');
    this.loadingHistory.set(true);
    try {
      const page = await firstValueFrom(this.http.get<History>(this.url + '/history', { params: { before }, timeout: 12000 }));
      if (!this.active() || this.latest()?.id !== latest) return;
      this.older.update(rows => [...rows, ...page.items]);
      this.historyMore.set(page.more);
    } catch {
      if (this.active()) this.historyError.set('Eerdere adviezen konden niet laden.');
    } finally { this.loadingHistory.set(false); }
  }
}

@Injectable({ providedIn: 'root' })
export class CustomerInsightStore {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly cache = new Map<number, InsightState>();
  private owner: symbol | null = null;

  constructor() {
    effect(() => this.reset(this.auth.workspaceSession()));
  }

  private reset(session: symbol | null) {
    if (session === this.owner) return;
    for (const state of this.cache.values()) state.stop();
    this.cache.clear();
    this.owner = session;
  }

  forCustomer(id: number): InsightState | null {
    const session = this.auth.workspaceSession();
    this.reset(session);
    if (!session || id <= 0) return null;
    const state = this.cache.get(id) ?? new InsightState(id, this.http, () => this.auth.workspaceSession() === session);
    this.cache.delete(id);
    this.cache.set(id, state);
    return state;
  }

  trim() {
    for (const [id, state] of this.cache) {
      if (this.cache.size <= 20) break;
      if (!state.inUse()) { state.stop(); this.cache.delete(id); }
    }
  }
}
