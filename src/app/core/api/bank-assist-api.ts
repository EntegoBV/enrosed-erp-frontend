import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { ExpenseType, VatRegime } from './models';

/*
 * Extra AI on Bank and Transacties (2026-12-10, be.enrosed.finance.assist). Two questions to Claude, both only on his
 * act: what a few bank lines are (the server reads the lines itself: day, counterparty and the masked mededeling, never
 * an amount, an account or a card number), and a plain-Dutch question about the bank turned into a filter (only the
 * question, today's date and his Aan wie names go out; the ERP computes the answer from its own data). Nothing here
 * links or books. The shapes are exactly the server's JSON.
 */

export type BankAssistConfidence = 'HIGH' | 'MEDIUM' | 'LOW';
export type BankAssistCategory = 'BEURS' | 'HUUR' | 'BOEKHOUDER' | 'TRANSPORT' | 'MARKETING' | 'SOFTWARE' | 'VERZEKERING' | 'REIS' | 'MATERIAAL' | 'LOON' | 'ANDERE';

/** One of his Aan wie names, as the proposals take them (at most 400; name ≤ 120). */
export interface BankAssistParty { name: string; category: string | null; vatRegime: VatRegime | null }

/** What Claude made of one bank line; a line Claude skipped has none. */
export interface BankAssistProposal {
  lineId: number;
  /** The cleaned, human name of who was paid; never a card or account number. May be '' (the screen falls back to the bank title). */
  merchant: string;
  /** Exactly one of the given party names when it is the same business, else null. */
  party: string | null;
  category: BankAssistCategory | null;
  /** Short Dutch, ≤ 80; may be ''. */
  description: string;
  /** One Dutch line, ≤ 160: what this transaction is; may be ''. */
  explanation: string;
  /** ISO-2 of the merchant when the text shows it. */
  country: string | null;
  vatRegime: VatRegime | null;
  expenseType: Exclude<ExpenseType, 'CUSTOM'> | null;
  /** The bank's own charges (kosten, aanrekening, intrest). */
  bankFee: boolean;
  /** Looks like a private expense (supermarket, clothing…): a hint only. */
  personal: boolean;
  confidence: BankAssistConfidence;
}

export interface BankAssistProposals { model: string; proposals: BankAssistProposal[] }

export type BankQuestionDirection = 'OUT' | 'IN' | 'ALL';
export type BankQuestionStatus = 'ALL' | 'OPEN' | 'LINKED';
export type BankQuestionShow = 'LIST' | 'TOTAL' | 'COUNT' | 'BY_MONTH' | 'BY_PARTY' | 'LARGEST';

/** A question turned into a filter; with `understood: false` everything but model and title is null. */
export interface BankQuestionFilter {
  model: string;
  understood: boolean;
  /** Dutch, ≤ 80: the question as he will see it answered. */
  title: string;
  direction?: BankQuestionDirection | null;
  /** yyyy-MM-dd or null. */
  from?: string | null;
  to?: string | null;
  /** Any of these in the counterparty, the mededeling or the linked cost's party (lower case, ≤ 6). */
  words?: string[] | null;
  /** Only names from the given list (≤ 6). */
  parties?: string[] | null;
  /** Category codes of the linked cost (≤ 4). */
  categories?: string[] | null;
  /** Euro, positive. */
  minAmount?: number | null;
  maxAmount?: number | null;
  status?: BankQuestionStatus | null;
  show?: BankQuestionShow | null;
  /** For LARGEST and LIST, 1–50. */
  limit?: number | null;
}

@Injectable({ providedIn: 'root' })
export class BankAssistApi {
  private readonly http = inject(HttpClient);

  /** Whether the server can ask Claude (key set and switched on); an older server answers 404. */
  status(): Promise<{ available: boolean }> {
    return firstValueFrom(this.http.get<{ available: boolean }>(api('/api/bank-assist/status')));
  }

  /** 1 to 25 bank lines; 400 bad input, 409 no answer, 429 too many for now (Dutch `message`). */
  proposals(lineIds: readonly number[], parties: readonly BankAssistParty[]): Promise<BankAssistProposals> {
    return firstValueFrom(this.http.post<BankAssistProposals>(api('/api/bank-assist/proposals'), { lineIds, parties }));
  }

  /** A question (≤ 300) with today's date and his Aan wie names; the same errors. */
  question(question: string, today: string, parties: readonly string[]): Promise<BankQuestionFilter> {
    return firstValueFrom(this.http.post<BankQuestionFilter>(api('/api/bank-assist/question'), { question, today, parties }));
  }
}
