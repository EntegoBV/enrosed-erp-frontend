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
  partId: string;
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
}

/** At most 8 hits, best first; `skipped` counts the mailboxes that could not be searched. */
export interface MailInvoiceSearch {
  available: boolean;
  hits: MailInvoiceHit[];
  skipped: number;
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

  /** The bytes of one listed part as a File with its own name. 400 malformed, 404 gone or not his, 429, 502. */
  async file(hit: Pick<MailInvoiceHit, 'mailboxId' | 'messageId'>, part: Pick<MailInvoiceFile, 'partId' | 'fileName' | 'mimeType'>): Promise<File> {
    const params = new HttpParams().set('mailboxId', String(hit.mailboxId)).set('messageId', hit.messageId).set('partId', part.partId);
    const blob = await firstValueFrom(this.http.get(api('/api/mail-invoices/file'), { params, responseType: 'blob' }));
    return new File([blob], part.fileName || 'bijlage', { type: blob.type || part.mimeType || 'application/octet-stream' });
  }
}
