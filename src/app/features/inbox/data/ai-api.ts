import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import { ChatApi, type AiTranslated, type ChatKey } from '../../../core/api/chat-api';
import type { CrmAiDraft } from '../../../core/api/crm-api';

/*
 * Claude's calls for Mail (ai-ontwerp 6). A file of the mail page's lazy chunk on purpose: core/api/crm-api.ts is
 * imported by ERP pages, so it does not grow. Every field is optional on both sides: `{ hint }` alone is round 9's draft.
 */

/** What Claude does with the text: REPLY writes an answer (the text, if any, counts as notes); the others rework the text. */
export type AiTask = 'REPLY' | 'IMPROVE' | 'SHORTER' | 'FORMAL' | 'FRIENDLY';
/**
 * The language of the result: the newest incoming mail's (today's rule), the customer's on file, one picked, or TEXT:
 * the language his own text is in (a task on text; capability `ai-own-language`, else an older server reads it as MAIL).
 */
export type AiLanguage = 'MAIL' | 'CUSTOMER' | 'OTHER' | 'TEXT';

/** GET /api/inbox/threads/{id}/ai/options (capability `ai-options`). */
export interface AiOptions {
  mailLanguage: string | null;
  customerLanguage: string | null;
  languages: { code: string; name: string }[];
  /** false: the ERP block would hold nothing for this conversation. */
  hasErpFacts: boolean;
  hasNotes: boolean;
  /** What the ERP switch shares, in Dutch lines ("1 open offerte"); [] for a chat linked to no relation. Missing on an older server. */
  erpShared?: string[];
}

/** POST /api/inbox/threads/{id}/ai/draft (and /draft/stream, C5): only what was chosen is sent. */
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
  private readonly chats = inject(ChatApi);

  /** The choices the server knows for one conversation. */
  options(threadId: number): Promise<AiOptions> {
    return firstValueFrom(this.http.get<AiOptions>(api(`/api/inbox/threads/${threadId}/ai/options`)));
  }

  /** A concept (or a text reworked in the conversation's light); round 9's AiDraft. */
  draft(threadId: number, request: AiDraftRequest): Promise<CrmAiDraft> {
    return firstValueFrom(this.http.post<CrmAiDraft>(api(`/api/inbox/threads/${threadId}/ai/draft`), request));
  }

  /** The same, streamed (capability `ai-draft-stream`): `onText` gets the text so far; `done` carries the Dutch reading. */
  draftStream(threadId: number, request: AiDraftRequest, onText: (soFar: string) => void, signal: AbortSignal): Promise<AiTranslated> {
    return this.chats.stream(`/api/inbox/threads/${threadId}/ai/draft/stream`, request, onText, signal);
  }

  /** His own text, better or shorter in its own language; `wish` (C4) is "Zelf zeggen". Only the text goes along. */
  rewrite(text: string, style: AiTask | null, wish?: string): Promise<{ text: string; truncated: boolean }> {
    const body: Record<string, string> = { text, to: 'SAME' };
    if (style) body['style'] = style;
    if (wish) body['wish'] = wish;
    return firstValueFrom(this.http.post<{ text: string; truncated: boolean }>(api('/api/inbox/ai/rewrite-text'), body));
  }

  /** His own text in another language (two letters), streamed. */
  translate(text: string, to: string, key: ChatKey | null, onText: (soFar: string) => void, signal: AbortSignal): Promise<AiTranslated> {
    return this.chats.stream('/api/inbox/ai/translate-text/stream', { text, to, key }, onText, signal);
  }
}
