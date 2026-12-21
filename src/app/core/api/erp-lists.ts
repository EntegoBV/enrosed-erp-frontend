import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import { Auth } from './auth';
import { InFlight } from './in-flight';
import type { TicaAnalyticsDay } from './tica-api';
import type { BankAccount, BankStatementLine } from './banking-api';
import type {
  BankBalance, Category, CompanyCost, Country, Customer, DashboardProduct, IncomingPaymentRow, PartnerFinancing, Product, ProductFamily,
  PurchaseOrderView, PurchasePaymentRow, RecurringCost, SalesOrderView, Supplier,
} from './models';

/*
 * One shared copy of the heavy GET lists, in memory only, for this page's life.
 *
 * - fresh(): always the server's answer (or one up to maxAgeMs old that no
 *   write has touched since). A known list is asked with If-None-Match; a 304
 *   means the copy is still right and costs no body. An older server without
 *   an ETag still works: the text is compared by length and hash.
 * - read(): the last copy at once (stale: it may be old) plus the server's
 *   answer later. Old rows may be drawn; old figures never decide, compute or
 *   save: those callers use fresh().
 * - Every hand-out is a fresh parse, so a caller that changes its rows
 *   changes nobody else's.
 * - A staff change (InFlight.wrote, at its start and at its end), a change in
 *   another tab and a new login make every copy unconfirmed; a new login or
 *   logout drops them all. A request that ran across a change is never shared
 *   or kept as confirmed.
 *
 * Never import this from an initial file (sales-api.ts, work-queue.ts, the
 * shell): it belongs in the lazy chunks of the screens.
 */

export interface ListTypes {
  salesOrders: SalesOrderView[];
  purchaseOrders: PurchaseOrderView[];
  dashboardProducts: DashboardProduct[];
  catalogAttention: { count: number };
  ticaAnalytics: TicaAnalyticsDay[];
  products: Product[];
  families: ProductFamily[];
  customers: Customer[];
  suppliers: Supplier[];
  partnerFinancing: PartnerFinancing[];
  countries: Country[];
  categories: Category[];
  costs: CompanyCost[];
  incomingPayments: IncomingPaymentRow[];
  bankStatements: BankStatementLine[];
  purchasePayments: PurchasePaymentRow[];
  bankBalances: BankBalance[];
  bankAccounts: BankAccount[];
  recurringCosts: RecurringCost[];
}
export type ListName = keyof ListTypes;

const PATHS: Readonly<Record<ListName, string>> = {
  salesOrders: '/api/sales-orders', purchaseOrders: '/api/purchase-orders', products: '/api/products',
  dashboardProducts: '/api/dashboard/products', catalogAttention: '/api/dashboard/catalog-attention',
  ticaAnalytics: '/api/tica/analytics',
  families: '/api/product-families', customers: '/api/customers', suppliers: '/api/suppliers',
  partnerFinancing: '/api/partner-financing', countries: '/api/countries', categories: '/api/categories',
  costs: '/api/costs', incomingPayments: '/api/incoming-payments', bankStatements: '/api/bank-statements',
  purchasePayments: '/api/purchase-payments', bankBalances: '/api/bank-balances', bankAccounts: '/api/bank-accounts',
  recurringCosts: '/api/recurring-costs',
};

/** The text of all copies together, in characters; the least used go first above it. */
const CAP_CHARS = 8_000_000;

interface Entry {
  text: string | null;
  /** The server's ETag, else a hash of the text ("h:…"). */
  tag: string | null;
  /** The generation the text was last confirmed in; confirmed while it equals the current one. */
  confirmed: number;
  at: number;
  used: number;
  flying: Promise<Fetched> | null;
  flyingGen: number;
}

interface Fetched { text: string; tag: string }

/** What read() gives: the old copy now, the server's answer later. */
export interface ListRead<T> {
  stale: T | null;
  answer: Promise<{ readonly value: T; changed: boolean }>;
}

@Injectable({ providedIn: 'root' })
export class ErpLists {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly flight = inject(InFlight);
  private readonly entries = new Map<ListName, Entry>();
  /** Other answers a screen keeps only to draw its next visit at once (keep/kept); never confirmed. */
  private readonly drawings = new Map<string, string>();
  /** Moved by another tab's change and by a new session; added to InFlight.wrote. */
  private local = 0;
  private session: symbol | null = null;

  constructor() {
    this.session = this.auth.workspaceSession();
    /* Logout or another user: forget at once, also when nothing reads. */
    effect(() => { this.auth.workspaceSession(); this.current(); });
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('enrosed.workspace.changed');
      channel.onmessage = () => { this.local++; };
    } catch { /* No channel: the next read asks the server anyway. */ }
    inject(DestroyRef).onDestroy(() => channel?.close());
  }

  /** The last copy, possibly old: only for drawing. Null when there is none. */
  peek<N extends ListName>(name: N): ListTypes[N] | null {
    this.current();
    const entry = this.entries.get(name);
    if (!entry?.text) return null;
    entry.used = Date.now();
    return JSON.parse(entry.text) as ListTypes[N];
  }

  /** Whether the copy was confirmed by the server after the last change. */
  confirmed(name: ListName): boolean {
    this.current();
    const entry = this.entries.get(name);
    return !!entry?.text && entry.confirmed === this.gen();
  }

  /**
   * The server's list. With maxAgeMs a copy that young, confirmed after the
   * last change, is enough (Home's 20 s); without it the server is always asked.
   */
  async fresh<N extends ListName>(name: N, maxAgeMs = 0): Promise<ListTypes[N]> {
    this.current();
    const entry = this.entries.get(name);
    if (maxAgeMs > 0 && entry?.text && entry.confirmed === this.gen() && Date.now() - entry.at <= maxAgeMs) {
      entry.used = Date.now();
      return JSON.parse(entry.text) as ListTypes[N];
    }
    return JSON.parse((await this.ask(name)).text) as ListTypes[N];
  }

  /** The old copy now (if any) and the server's answer; `changed` says whether it differs from that copy. */
  read<N extends ListName>(name: N): ListRead<ListTypes[N]> {
    this.current();
    const before = this.entries.get(name)?.tag ?? null;
    const stale = this.peek(name);
    const answer = this.ask(name).then((fetched) => {
      let value: ListTypes[N] | undefined;
      return {
        get value(): ListTypes[N] { return (value ??= JSON.parse(fetched.text) as ListTypes[N]); },
        changed: stale === null || fetched.tag !== before,
      };
    });
    return { stale, answer };
  }

  /** Keep another answer for drawing the next visit (same rules: memory only, gone on logout or another user). */
  keep(key: string, value: unknown): void {
    this.current();
    const text = JSON.stringify(value);
    if (text === undefined || text.length > CAP_CHARS / 4) this.drawings.delete(key);
    else this.drawings.set(key, text);
  }

  /** What keep() stored, as a fresh parse; null when there is none. Only for drawing. */
  kept<T>(key: string): T | null {
    this.current();
    const text = this.drawings.get(key);
    return text === undefined ? null : JSON.parse(text) as T;
  }

  /** Drop every copy (also done for logout and a user change). */
  clear(): void {
    this.entries.clear();
    this.drawings.clear();
    this.local++;
  }

  /* Read untracked: a caller inside an effect must not rerun on every write. */
  private gen(): number {
    return untracked(() => this.flight.wrote()) + this.local;
  }

  /** A new or ended session drops every copy before anything is handed out. */
  private current(): void {
    const session = untracked(() => this.auth.workspaceSession());
    if (session !== this.session) {
      this.session = session;
      this.clear();
    }
  }

  private entry(name: ListName): Entry {
    let entry = this.entries.get(name);
    if (!entry) {
      entry = { text: null, tag: null, confirmed: -1, at: 0, used: 0, flying: null, flyingGen: -1 };
      this.entries.set(name, entry);
    }
    return entry;
  }

  /** One request per list at a time, shared only within one generation. */
  private ask(name: ListName): Promise<Fetched> {
    const entry = this.entry(name);
    const gen = this.gen();
    if (entry.flying && entry.flyingGen === gen) return entry.flying;
    const session = this.session;
    const assertOwner = (): void => {
      if (session !== untracked(() => this.auth.workspaceSession())) throw new Error('De aanmelding is gewijzigd.');
    };
    const sentTag = entry.tag && !entry.tag.startsWith('h:') ? entry.tag : null;
    const get = (tag: string | null): Promise<{ text: string | null; etag: string | null }> =>
      firstValueFrom(this.http.get(api(PATHS[name]), {
        observe: 'response', responseType: 'text', headers: tag ? new HttpHeaders({ 'If-None-Match': tag }) : undefined,
      })).then(
        (response) => ({ text: response.body ?? '', etag: response.headers.get('ETag') }),
        (failure: unknown) => {
          assertOwner();
          if (tag && failure instanceof HttpErrorResponse && failure.status === 304) return { text: null, etag: tag };
          /* An older server refuses If-None-Match at the CORS preflight (status 0): forget the tag, ask plainly once. */
          if (tag && failure instanceof HttpErrorResponse && failure.status === 0) {
            if (entry.tag === tag) entry.tag = hashTag(entry.text ?? '');
            return get(null);
          }
          throw readable(failure);
        },
      );
    const flying = get(sentTag)
      /* A 304 for a copy that was dropped or replaced meanwhile: ask once more without one. */
      .then((first) => {
        assertOwner();
        return first.text === null && (entry.text === null || entry.tag !== sentTag) ? get(null) : first;
      })
      .then(({ text, etag }): Fetched => {
        assertOwner();
        const usable = gen === this.gen() && session === this.session && this.entries.get(name) === entry;
        if (text === null) {
          /* 304: the copy sent along is still the server's. */
          if (usable) { entry.confirmed = gen; entry.at = Date.now(); }
          entry.used = Date.now();
          return { text: entry.text!, tag: entry.tag! };
        }
        const tag = etag || hashTag(text);
        if (usable) {
          entry.text = text; entry.tag = tag; entry.confirmed = gen; entry.at = entry.used = Date.now();
          this.trim(name);
        }
        return { text, tag };
      })
      .finally(() => { if (entry.flying === flying) entry.flying = null; });
    entry.flying = flying;
    entry.flyingGen = gen;
    return flying;
  }

  private trim(keep: ListName): void {
    let total = 0;
    for (const entry of this.entries.values()) total += entry.text?.length ?? 0;
    const order = [...this.entries].filter(([name, entry]) => name !== keep && entry.text).sort((a, b) => a[1].used - b[1].used);
    for (const [, entry] of order) {
      if (total <= CAP_CHARS) break;
      total -= entry.text!.length;
      entry.text = null; entry.tag = null; entry.confirmed = -1;
    }
  }
}

/** A text error body back into its JSON object, so messageOf finds the server's sentence. */
function readable(failure: unknown): unknown {
  if (!(failure instanceof HttpErrorResponse) || typeof failure.error !== 'string') return failure;
  let error: unknown;
  try { error = JSON.parse(failure.error); } catch { return failure; }
  return new HttpErrorResponse({
    error, headers: failure.headers, status: failure.status, statusText: failure.statusText, url: failure.url ?? undefined,
  });
}

/** Length plus two 32-bit FNV-1a hashes: cheap, and a different list never collides in practice. */
export function hashTag(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return `h:${text.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`;
}
