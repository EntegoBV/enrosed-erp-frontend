import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { SalesOrderView } from './models';
import type { AiTranslated } from './chat-api';

/*
 * "Versturen met AI" (2026-12-11, backend be.enrosed.sales.quoteai, /api/quote-send-ai). On a quote's send sheet:
 * - facts: what the customer may want to hear with this quote, read-only (stock per line with what is on its way, how
 *   full the last carrier is and what would fill it, prices seen before, the website login, the request, new version,
 *   validity, delivery); each one a tick box;
 * - message: Claude writes the extra words from the ticked facts (only their keys go up; the server makes the facts
 *   again), in the chosen language, with an optional wish; only on his click;
 * - preview: the customer mail as the send would build it, with those words, without sending.
 * The send itself stays SalesApi.sendQuote, with `extraMessage`. A server without this answers 404: the sheet then
 * offers no AI.
 */

export interface QuoteAiFact {
  key: string;
  /** Aanvraag, Voorraad, Levering, Lading, Klant, Offerte. */
  group: string;
  label: string;
  detail: string | null;
  /** Ticked when the sheet opens. */
  on: boolean;
  /** GRANT_LOGIN: ticked, the send also gives the website login (its own mail). */
  action: 'GRANT_LOGIN' | null;
  /** The sentence Claude gets for this fact. */
  claude: string;
}

export interface QuoteAiFacts {
  available: boolean;
  orderId: number;
  number: string | null;
  /** The customer's language code: the default for the message. */
  language: string;
  languages: { code: string; label: string }[];
  to: string | null;
  /** What stops a sending, as the send itself would say it; empty when it can leave. */
  blockers: string[];
  facts: QuoteAiFact[];
}

export interface QuoteSource {
  key: string;
  kind: 'ERP' | 'IN' | 'OUT';
  day: string;
  title: string;
  text: string;
  recommended: boolean;
  threadId: number | null;
}

export interface QuoteBackground {
  orderId: number;
  stamp: string;
  customer: string | null;
  contact: string | null;
  recipient: string | null;
  validUntil: string | null;
  lines: number;
  sources: QuoteSource[];
  mailAvailable: boolean;
}

export interface QuoteChoices {
  stamp: string;
  goal: 'OFFER' | 'REPLY' | 'FOLLOW_UP' | 'DELIVERY';
  tone: 'SHORT' | 'WARM' | 'BUSINESS';
  sources: string[];
}

export interface QuoteAdvice {
  summary: string;
  picks: { factKey: string; why: string; sourceKey: string }[];
  check: string;
}

export interface QuoteAiWritten {
  text: string;
  language: string;
  facts: string[];
  model: string;
}

export type QuoteStyle = 'IMPROVE' | 'SHORTER' | 'FRIENDLY' | 'FORMAL';

export interface QuoteText {
  text: string;
  truncated: boolean;
}

export interface QuoteMailPreview {
  to: string;
  cc: string | null;
  subject: string;
  html: string;
}

@Injectable({ providedIn: 'root' })
export class QuoteSendAiApi {
  private readonly http = inject(HttpClient);

  status(): Promise<{ available: boolean }> {
    return firstValueFrom(this.http.get<{ available: boolean }>(api('/api/quote-send-ai/status')));
  }

  facts(orderId: number): Promise<QuoteAiFacts> {
    return firstValueFrom(this.http.get<QuoteAiFacts>(api(`/api/quote-send-ai/${orderId}/facts`)));
  }

  context(orderId: number): Promise<QuoteBackground> {
    return firstValueFrom(this.http.get<QuoteBackground>(api(`/api/quote-send-ai/${orderId}/context`)));
  }

  advice(orderId: number, choices: QuoteChoices): Promise<QuoteAdvice> {
    return firstValueFrom(this.http.post<QuoteAdvice>(api(`/api/quote-send-ai/${orderId}/advice`), choices));
  }

  write(orderId: number, body: { facts: string[]; language: string; wish: string; context?: QuoteChoices }): Promise<QuoteAiWritten> {
    return firstValueFrom(this.http.post<QuoteAiWritten>(api(`/api/quote-send-ai/${orderId}/message`), body));
  }

  /** Mail's standalone writing tools. Only the draft goes along, without a mailbox, recipient or thread. */
  translate(text: string, to: string): Promise<AiTranslated> {
    return firstValueFrom(this.http.post<AiTranslated>(api('/api/inbox/ai/translate-text'), { text, to }));
  }

  rewrite(text: string, to: string, style: QuoteStyle, wish?: string): Promise<QuoteText> {
    return firstValueFrom(this.http.post<QuoteText>(api('/api/inbox/ai/rewrite-text'), { text, to, style, wish }));
  }

  preview(orderId: number, extraMessage: string, mailLanguage: string): Promise<QuoteMailPreview> {
    return firstValueFrom(this.http.post<QuoteMailPreview>(api(`/api/quote-send-ai/${orderId}/preview`), { extraMessage, mailLanguage }));
  }

  /**
   * The quote's own send (POST /api/sales-orders/{id}/send, as SalesApi.sendQuote) with the words he kept as
   * `extraMessage`; no personal message, so the mail keeps its opening sentence. Kept here, out of SalesApi, so the
   * first bundle and the plain send stay byte for byte as they were.
   */
  send(orderId: number, choice: QuoteAiSend, webOrderRevision?: number | null, belowMinimumAccepted = false): Promise<SalesOrderView> {
    const query = typeof webOrderRevision === 'number' ? `?webOrderRevision=${webOrderRevision}` : '';
    return firstValueFrom(this.http.post<SalesOrderView>(api(`/api/sales-orders/${orderId}/send${query}`),
      { message: '', extraMessage: choice.extraMessage.trim(), mailLanguage: choice.mailLanguage, belowMinimumAccepted }));
  }
}

/** How long one answer of the status holds. */
const HOLD_MS = 10 * 60_000;

/**
 * Whether a quote's send sheet offers "Met AI" (GET /api/quote-send-ai/status): one call per ten minutes for the whole
 * app; an older server (404) or a failed call reads as no. Only the sales screens inject it (lazy chunks).
 */
@Injectable({ providedIn: 'root' })
export class QuoteSendAiStatus {
  private readonly api = inject(QuoteSendAiApi);
  /** null until the first answer. */
  readonly available = signal<boolean | null>(null);
  private pending: Promise<boolean> | null = null;
  private checkedAt = 0;

  check(): Promise<boolean> {
    if (this.pending && Date.now() - this.checkedAt < HOLD_MS) return this.pending;
    this.checkedAt = Date.now();
    this.pending = this.api.status()
      .then((answer) => answer?.available === true)
      .catch(() => false)
      .then((available) => { this.available.set(available); return available; });
    return this.pending;
  }
}

/** What the AI sheet hands its host to send: the words he kept, and whether the website login goes along. */
export interface QuoteAiSend {
  extraMessage: string;
  /** One outgoing mail, including the subject and signature. The PDF keeps the customer's language. */
  mailLanguage: string;
  grantLogin: boolean;
}
