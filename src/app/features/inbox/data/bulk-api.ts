import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import type { ChatKey } from '../../../core/api/chat-api';

/** What a selection of chats can be sent to in Gmail. */
export type BulkAction = 'TRASH' | 'SPAM';

/** The answer of POST /api/inbox/chats/bulk (capability `bulk`): the counts, the chats it could not do, the undo's token. */
export interface BulkAnswer {
  chats: number;
  mails: number;
  threads: number;
  /** How many chats it did (0 for a dryRun). */
  done: number;
  /** A chat it left alone and why ("OUTBOX": a mail of that chat is still on its way). */
  failed: { chatKey: ChatKey; reason: string }[];
  /** For POST /bulk/undo, for at least 60 s (absent on a dryRun). */
  undoToken?: string | null;
}

/** The most chats one call takes. */
export const BULK_MOST = 200;

/**
 * ux3 (Emre 2026-12-11, point D: "chats selecteren, verwijderen, als spam markeren"): the selection's calls. A lazy file
 * of the /mail page (never core/api, which the ERP's initial bundle carries). Capability `bulk`; without it nothing of
 * the selection shows.
 */
@Injectable({ providedIn: 'root' })
export class MailBulkApi {
  private readonly http = inject(HttpClient);

  /** The chats' mails to Gmail's bin or spam; `dryRun` only counts. */
  async run(chatKeys: readonly ChatKey[], action: BulkAction, dryRun = false): Promise<BulkAnswer> {
    const answer = await firstValueFrom(this.http.post<Partial<BulkAnswer> | null>(api('/api/inbox/chats/bulk'), { chatKeys, action, dryRun }));
    return {
      chats: Number(answer?.chats) || 0,
      mails: Number(answer?.mails) || 0,
      threads: Number(answer?.threads) || 0,
      done: typeof answer?.done === 'number' ? answer.done : 0,
      failed: Array.isArray(answer?.failed) ? answer.failed.filter((entry) => !!entry && typeof entry.chatKey === 'string') : [],
      undoToken: typeof answer?.undoToken === 'string' ? answer.undoToken : null,
    };
  }

  /** Takes a run back (410 once its time is over). */
  async undo(undoToken: string): Promise<Pick<BulkAnswer,'done'|'failed'>> {
    const answer = await firstValueFrom(this.http.post<Partial<BulkAnswer>>(api('/api/inbox/chats/bulk/undo'), { undoToken }));
    return {done:answer?.done ?? 0,failed:Array.isArray(answer?.failed) ? answer.failed : []};
  }
}
