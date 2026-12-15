import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import type { ChatKey } from '../../../core/api/chat-api';
import type { InboxAddress, InboxParty } from '../../../core/api/inbox-api';

/*
 * Betalingen (capability `categories`, CONTRACT-MAIL 4): one row per bill, newest first, over all mail of 90 days.
 * A bill opens at its own mail: /mail?chat=<chatKey>&m=<messageId>.
 */

export interface BillFile { id: number; fileName: string; mimeType: string; sizeBytes: number }

/** PAID closes the bill; BOOKED ("Geboekt") and BANK ("Op de bank 12 dec") are a word on the row. */
export interface BillErp { state: 'PAID' | 'BOOKED' | 'BANK'; key: string; label: string; on: string | null }

export interface Bill {
  messageId: number;
  threadId: number;
  chatKey: ChatKey;
  name: string;
  party: InboxParty | null;
  initials: string;
  hue: number;
  from: InboxAddress;
  subject: string;
  excerpt: string;
  sentAt: string;
  unread: boolean;
  files: BillFile[];
  hasFiles: boolean;
  /** As read from the mail; null when not clearly read. */
  reference: string | null;
  amount: string | null;
  reminder: boolean;
  mails: number;
  notice: boolean;
  open: boolean;
  closedBy: 'DONE' | 'ERP' | null;
  doneAt: string | null;
  doneByName: string | null;
  erp: BillErp | null;
}

export interface BillPage {
  items: Bill[];
  nextCursor: string | null;
  /** Open bills in all (the figure on Betalingen). */
  open: number;
  /** Open bills whose newest mail is older than 30 days: what `olderThanDays: 30` ticks (absent on an older server). */
  olderThan30?: number;
  stamp?: string | null;
}

/** What a tick changed: the open figure after it and the rows that changed (an undo sends exactly those back). */
export interface BillDone { open: number; olderThan30?: number; messageIds: number[] }

export type BillState = 'open' | 'done';

/** A bill row's id in the list (data-row): its mail. */
export function billId(bill: Bill): string {
  return `b${bill.messageId}`;
}

@Injectable({ providedIn: 'root' })
export class BillsApi {
  private readonly http = inject(HttpClient);

  /** One page of bills; with `stamp` a 204 answers null (nothing changed). */
  list(state: BillState, cursor: string | null, limit: number, stamp?: string | null): Promise<BillPage | null> {
    let params = new HttpParams().set('state', state).set('limit', limit);
    if (cursor) params = params.set('cursor', cursor);
    if (stamp !== undefined && stamp !== null) params = params.set('stamp', stamp);
    return firstValueFrom(this.http.get<BillPage | null>(api('/api/inbox/bills'), { params }));
  }

  /** Ticks or unticks bills; answers the open count and the rows that changed (what an undo sends back). */
  done(body: { messageIds: number[]; done: boolean } | { olderThanDays: number; done: true }): Promise<BillDone> {
    return firstValueFrom(this.http.post<BillDone>(api('/api/inbox/bills/done'), body));
  }
}
