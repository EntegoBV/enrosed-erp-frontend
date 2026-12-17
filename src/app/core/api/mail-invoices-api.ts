import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

/*
 * Factuur zoeken in je mail (2026-12-10, be.enrosed.inbox.MailInvoiceResource): a plain Gmail search over the connected
 * mailboxes he can see, for mails with a PDF or photo from a merchant around a day. No AI here: a found file is handled
 * like a dropped one (Factuur lezen) only on his act. The shapes are exactly the server's JSON.
 */

/** One attachment the search lists: a PDF, or a photo of at least 15 KB; at most 20 MB. */
export interface MailInvoiceFile {
  /** The Gmail part, or 'mail': the mail itself as a one-page PDF (a receipt without attachment, 2026-12-17). */
  partId: string;
  /** Set when the file is stored mail's attachment: the bytes come by this id. Absent on an older server. */
  attachmentId?: number | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** An invoice word in the file name or the subject. */
  likelyInvoice: boolean;
}

export interface MailInvoiceHit {
  mailboxId: number;
  messageId: string;
  fromName: string | null;
  fromEmail: string | null;
  subject: string | null;
  /** ISO instant. */
  sentAt: string;
  files: MailInvoiceFile[];
  /** The same mail in the ERP's mail app (/mail?chat=…&m=…) when the sync stored it; null otherwise (an older server: absent). */
  mailId?: number | null;
  chatKey?: string | null;
  /** The mail in Gmail itself, in the mailbox it was found in. */
  gmailUrl?: string | null;
  /** FILE: with its document; TEXT: the mail itself is the receipt; LINK: the invoice is behind a link in the mail (2026-12-17). */
  kind?: 'FILE' | 'TEXT' | 'LINK';
  /** Why it was found, in short Dutch ("Bedrag staat in de factuur"); certain: the name and the amount or the number agree. */
  reasons?: string[];
  certain?: boolean;
}

/** One transaction to find an invoice for (POST /match): names and references as the bank writes them. */
export interface MailInvoiceLine { id: number; day: string; amount: number; names: string[]; refs: string[] }
export interface MailInvoiceMatches { available: boolean; matches: { lineId: number; hit: MailInvoiceHit }[] }

/** At most 8 hits, best first; `skipped` counts the mailboxes that could not be searched. */
export interface MailInvoiceSearch {
  available: boolean;
  hits: MailInvoiceHit[];
  skipped: number;
  /** What the server looked for, to show ("eancode.nl, eancode"); deep: Gmail itself was searched too. Absent on an older server. */
  searchedFor?: string[];
  deep?: boolean;
}

/** What to look for: raw names and references (the server makes the variants), the amount in euro, and how far to go. */
export interface MailInvoiceQuery {
  names: readonly string[];
  refs?: readonly string[];
  amount?: number | null;
  day: string;
  before?: number;
  after?: number;
  /** False: only the mail stored here (quick, no Gmail call); true: Gmail too. */
  deep?: boolean;
}

@Injectable({ providedIn: 'root' })
export class MailInvoicesApi {
  private readonly http = inject(HttpClient);

  /** Whether he sees a connected Gmail mailbox (no Gmail call); an older server answers 404. */
  status(): Promise<{ available: boolean }> {
    return firstValueFrom(this.http.get<{ available: boolean }>(api('/api/mail-invoices/status')));
  }

  /**
   * 1–4 words (the server keeps letters, digits, space and .&'-, at most 40 each), the day (yyyy-MM-dd), and the days
   * before and after it. 400 bad input, 429 every mailbox rate limited, 502 none could be searched (Dutch `message`).
   */
  search(words: readonly string[], day: string, before?: number, after?: number): Promise<MailInvoiceSearch> {
    let params = new HttpParams().set('day', day);
    for (const word of words) params = params.append('words', word);
    if (before != null) params = params.set('before', String(before));
    if (after != null) params = params.set('after', String(after));
    return firstValueFrom(this.http.get<MailInvoiceSearch>(api('/api/mail-invoices/search'), { params }));
  }

  /**
   * The search of 2026-12-17 by raw names (the server makes the variants), references, the amount and the day; `deep`
   * false keeps to the mail stored here. `words` go along for an older server, which knows only those (and ignores the
   * rest); without any it would answer 400, so the caller sends at least one name or word.
   */
  find(query: MailInvoiceQuery, words: readonly string[]): Promise<MailInvoiceSearch> {
    let params = new HttpParams().set('day', query.day).set('deep', String(query.deep ?? true));
    for (const word of words.slice(0, 4)) params = params.append('words', word);
    for (const name of query.names.slice(0, 8)) params = params.append('name', name.slice(0, 120));
    for (const ref of (query.refs ?? []).slice(0, 8)) params = params.append('ref', ref.slice(0, 120));
    if (query.amount != null && query.amount > 0) params = params.set('amount', query.amount.toFixed(2));
    if (query.before != null) params = params.set('before', String(query.before));
    if (query.after != null) params = params.set('after', String(query.after));
    return firstValueFrom(this.http.get<MailInvoiceSearch>(api('/api/mail-invoices/search'), { params }));
  }

  /** Certain invoices in the stored mail for many transactions at once (at most 150); an older server answers 404. */
  match(lines: readonly MailInvoiceLine[]): Promise<MailInvoiceMatches> {
    return firstValueFrom(this.http.post<MailInvoiceMatches>(api('/api/mail-invoices/match'), { lines: lines.slice(0, 150) }));
  }

  /**
   * The bytes of one listed part as a File with its own name; a stored attachment by its id too, and partId 'mail' is
   * the mail itself as a PDF made by the server. 400 malformed, 404 gone or not his, 429, 502.
   */
  async file(hit: Pick<MailInvoiceHit, 'mailboxId' | 'messageId'>, part: Pick<MailInvoiceFile, 'partId' | 'fileName' | 'mimeType' | 'attachmentId'>): Promise<File> {
    let params = new HttpParams().set('mailboxId', String(hit.mailboxId)).set('messageId', hit.messageId).set('partId', part.partId);
    if (part.attachmentId != null) params = params.set('attachmentId', String(part.attachmentId));
    const blob = await firstValueFrom(this.http.get(api('/api/mail-invoices/file'), { params, responseType: 'blob' }));
    return new File([blob], part.fileName || 'bijlage', { type: blob.type || part.mimeType || 'application/octet-stream' });
  }
}
