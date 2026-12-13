import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import type { CrmAiDraft } from '../../../core/api/crm-api';

/*
 * Claude in the writing bar, UX round point 3 (plan 7.1, 7.2): the choices for one conversation and the draft call with
 * its new optional fields. A file of the mail page's lazy chunk on purpose: core/api/crm-api.ts is imported by ERP pages,
 * so it does not grow. Every field is optional on both sides (contract C3): `{ hint }` alone is round 9's draft.
 */

/** What Claude does with the text: REPLY writes an answer (the text, if any, counts as notes); the others rework the text. */
export type AiTask = 'REPLY' | 'IMPROVE' | 'SHORTER' | 'FORMAL' | 'FRIENDLY' | 'TRANSLATE';
/** The language of the result: the newest incoming mail's (today's rule), the customer's on file, or one picked. */
export type AiLanguage = 'MAIL' | 'CUSTOMER' | 'OTHER';

/** GET /api/inbox/threads/{id}/ai/options (capability `ai-options`). */
export interface AiOptions {
  mailLanguage: string | null;
  customerLanguage: string | null;
  languages: { code: string; name: string }[];
  /** false: the ERP block would hold nothing for this conversation (its switch is greyed). */
  hasErpFacts: boolean;
  hasNotes: boolean;
  /**
   * ux2 (backend r9ux2/be): what the ERP switch shares, in Dutch lines ("Klantgegevens · In gesprek", "1 open offerte");
   * [] for a chat linked to no relation (the switch is hidden then). Missing on an older server.
   */
  erpShared?: string[];
}

/** POST /api/inbox/threads/{id}/ai/draft: only what was chosen is sent; the server's defaults are today's draft. */
export interface AiDraftRequest {
  hint?: string;
  task?: AiTask;
  language?: AiLanguage;
  languageCode?: string;
  formal?: boolean;
  useHistory?: boolean;
  useErp?: boolean;
  useNotes?: boolean;
  text?: string;
}

@Injectable({ providedIn: 'root' })
export class AiApi {
  private readonly http = inject(HttpClient);

  /** The choices the server knows for one conversation; `no-store`, asked when the sheet opens. */
  options(threadId: number): Promise<AiOptions> {
    return firstValueFrom(this.http.get<AiOptions>(api(`/api/inbox/threads/${threadId}/ai/options`)));
  }

  /** A concept (or the writer's text reworked); the answer is round 9's AiDraft. */
  draft(threadId: number, request: AiDraftRequest): Promise<CrmAiDraft> {
    return firstValueFrom(this.http.post<CrmAiDraft>(api(`/api/inbox/threads/${threadId}/ai/draft`), request));
  }

  /** Author-only preview for replies and new mail. */
  ownText(text: string, to: string, style: string | null): Promise<{text:string; truncated:boolean}> {
    const endpoint = style ? 'rewrite-text' : 'translate-text';
    return firstValueFrom(this.http.post<{text:string; truncated:boolean}>(api('/api/inbox/ai/' + endpoint),
      style ? { text, to, style } : { text, to }));
  }
}
