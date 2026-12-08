import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

/*
 * Bank matching with Claude (2026-12-08): for an open bank transaction the
 * rules could not place, the server asks Claude which one of the candidates
 * the screen sends it pays. The shapes are exactly the server's JSON
 * (be.enrosed.finance.matching). Claude gets no amounts; the server compares
 * them and sends a word. Nothing here links: a pick is only a suggestion the
 * screen shows after checking it against its own fresh candidates, and
 * accepting it is the existing Koppelen or "Registreren en koppelen".
 */

export type BankAiKind = 'SALES_INVOICE' | 'SALES_RECEIPT' | 'COST' | 'COST_PAYMENT' | 'CONTAINER_TERM' | 'CONTAINER_PAYMENT' | 'ODOO_BILL';
export type BankAiSignal = 'NAME' | 'NUMBER' | 'TEXT' | 'HISTORY';

/** One document the line may pay, as the screen built it. */
export interface BankAiCandidate {
  /** ^(cost|costpay|sales|salespay|container|purchase|odoo):[A-Za-z0-9:_-]{1,60}$, unique in the request. */
  key: string;
  kind: BankAiKind;
  /** Cut at 120. */
  title: string;
  /** Cut at 120. */
  party: string | null;
  /** PO, invoice numbers, reference; cut at 80. */
  number: string | null;
  /** Above 0; compared on the server, never sent on to Claude. */
  amountEur: number;
  /** YYYY-MM-DD. */
  date: string | null;
  /** How often this counterparty was linked to this party before, 0..999. */
  earlier: number;
}

/** What Claude answered for one line; stored on the server, one row per line. */
export interface BankAiAnswer {
  lineId: number;
  candidateKeys: string[];
  pickKey: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  signal: BankAiSignal | null;
  outcome: 'PICKED' | 'NONE' | 'REFUSED';
  dismissed: boolean;
  askedAt: string;
}

/** Without a key, or switched off: `{ available: false, answers: [] }`; an older server answers 404. */
export interface BankAiOverview {
  available: boolean;
  answers: BankAiAnswer[];
}

@Injectable({ providedIn: 'root' })
export class BankAiApi {
  private readonly http = inject(HttpClient);

  /** Every stored answer whose line still reads as it did; read-only. */
  overview(): Promise<BankAiOverview> {
    return firstValueFrom(this.http.get<BankAiOverview>(api('/api/bank-ai')));
  }

  /** Asks Claude about one line (1 to 25 candidates); a stored answer comes back without a new question. */
  ask(lineId: number, candidates: readonly BankAiCandidate[]): Promise<BankAiAnswer> {
    return firstValueFrom(this.http.post<BankAiAnswer>(api(`/api/bank-ai/lines/${lineId}`), { candidates }));
  }

  /** "Niet juist": the pick stays hidden for good. */
  dismiss(lineId: number): Promise<BankAiAnswer> {
    return firstValueFrom(this.http.post<BankAiAnswer>(api(`/api/bank-ai/lines/${lineId}/dismiss`), {}));
  }
}
