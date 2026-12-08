import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { InboxMoment, InboxNote, InboxParty, InboxPartyType, InboxTask, InboxThreadRow } from './inbox-api';

/*
 * The CRM side of the mail app: relations (every customer, supplier, prospect and contact with what happened),
 * internal notes, follow-up tasks and proposals, answer templates. The contract with the backend's InboxCrmResource
 * (/api/inbox); keep both in step. Names, status and money are the ERP's own: read here, changed where they always
 * were (a contact through core/api/contacts-api.ts).
 */

export type CrmSegment = 'ALL' | 'ACTIVE' | 'OPEN' | 'FOLLOWUP' | 'QUIET' | 'NEW';
export type CrmSort = 'RECENT' | 'NAME';

export interface CrmRelation {
  type: InboxPartyType;
  id: number;
  name: string;
  /** City and country as the ERP has them; for a contact what they are to us (Boekhouder, Transport ...). */
  meta: string | null;
  email: string | null;
  phone: string | null;
  /** The customer's CRM status (NIEUW, IN_GESPREK, ACTIEF, SLAPEND, VERLOREN) or the prospect's own; a supplier and a contact have none. */
  status: string | null;
  /** The newest mail, note or sent document. */
  lastContactAt: string | null;
  openThreads: number;
  threads: number;
  openTasks: number;
  nextTaskOn: string | null;
  documents: number;
  openQuotes: number;
}

export interface CrmRelationPage {
  items: CrmRelation[];
  nextCursor: string | null;
  total: number;
  /** Per type, for the shown search and selection. */
  counts: Record<InboxPartyType, number>;
}

/** A customer's money: quotes waiting on them (excl. VAT), invoiced in twelve months (excl. VAT), still unpaid (incl. VAT). */
export interface CrmFigures {
  openQuotes: number;
  openQuotesTotal: number;
  invoicedYear: number;
  unpaidCount: number;
  unpaidTotal: number;
  documents: number;
  lastDocumentOn: string | null;
  lastDocumentNumber: string | null;
  lastDocumentId: number | null;
}

/** A contact moment ticked on the customer in the ERP. */
export interface CrmTouch {
  kind: string;
  label: string;
  at: string;
  by: string | null;
}

export interface CrmCard {
  type: InboxPartyType;
  id: number;
  name: string;
  meta: string | null;
  status: string | null;
  /** yyyy-MM-dd: since when the ERP knows them. */
  since: string | null;
  language: string | null;
  contact: string | null;
  emails: string[];
  phone: string | null;
  website: string | null;
  vatNumber: string | null;
  address: string | null;
  countryCode: string | null;
  /** The remarks kept on the party in the ERP. */
  remarks: string | null;
  figures: CrmFigures | null;
  threads: number;
  openThreads: number;
  lastInAt: string | null;
  lastOutAt: string | null;
  touches: CrmTouch[];
  /** The open follow-up tasks. */
  tasks: InboxTask[];
  /** Who wrote to us in this relation's conversations: the contact persons, collected from the mail itself. */
  people: CrmPerson[];
  /** A customer's login on the website, when they have one. */
  webLogin: { status: string; lastLoginAt: string | null; email: string | null } | null;
  /** How a customer buys; null for suppliers, prospects and contacts. */
  insight: CrmBuying | null;
  tags: string[];
}

export interface CrmPerson {
  name: string | null;
  email: string;
  lastAt: string;
  mails: number;
}

export interface CrmBuying {
  /** Invoices so far. */
  orders: number;
  lastOrderOn: string | null;
  /** The usual number of days between two invoices (from three invoices on). */
  everyDays: number | null;
  daysSince: number | null;
  /** Clearly longer ago than usual: worth a call. */
  due: boolean;
  /** What they bought most in the last twelve months. */
  top: { name: string; quantity: number }[];
}

/** A file that came or went with a relation's mail. */
export interface CrmFile {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  at: string;
  direction: 'IN' | 'OUT';
  threadId: number;
  subject: string;
}

export interface CrmDeal {
  documentId: number;
  number: string;
  party: InboxParty;
  /** Excl. VAT; null when the quote could not be priced. */
  amount: number | null;
  since: string;
  days: number;
  validUntil: string | null;
  threadId: number | null;
}

export type CrmStageCode = 'REQUEST' | 'DRAFT' | 'SENT' | 'VIEWED' | 'CHANGE' | 'WON';

export interface CrmStage {
  stage: CrmStageCode;
  count: number;
  total: number;
  deals: CrmDeal[];
}

/** Offertes: the quotes on their way by stage; open = sent, viewed and change asked; won and lost over thirty days. */
export interface CrmPipeline {
  stages: CrmStage[];
  openTotal: number;
  openCount: number;
  wonTotal: number;
  wonCount: number;
  lostCount: number;
  /** The share won of what was decided in ninety days; null without decisions. */
  wonPercent: number | null;
}

/** A concept answer from Claude: the text in the customer's language and, when that is not Dutch, the same in Dutch. */
export interface CrmAiDraft {
  text: string;
  dutch: string | null;
  language: string | null;
  /** Older mails were left out of the question. */
  truncated: boolean;
}

export interface CrmAiText {
  text: string;
  truncated: boolean;
}

export interface CrmTimelineItem {
  key: string;
  kind: 'THREAD' | 'MOMENT' | 'NOTE' | 'TASK' | 'TOUCH';
  at: string;
  thread: InboxThreadRow | null;
  moment: InboxMoment | null;
  note: InboxNote | null;
  task: InboxTask | null;
  touch: CrmTouch | null;
}

export interface CrmTimeline {
  items: CrmTimelineItem[];
  nextCursor: string | null;
}

export interface CrmTaskPage {
  items: InboxTask[];
  /** The caller's own: before today, and today. */
  overdue: number;
  today: number;
}

export interface CrmTaskInput {
  title: string;
  detail?: string | null;
  dueOn?: string | null;
  dueTime?: string | null;
  assignee?: string | null;
  partyType?: InboxPartyType | null;
  partyId?: number | null;
  threadId?: number | null;
  documentId?: number | null;
  source?: string | null;
}

/** Something worth following up that nobody wrote down. */
export interface CrmFollowUp {
  key: string;
  /** REORDER_DUE (a customer past their usual time between orders) and MAIL_WAITING (a conversation waits on us) have no document. */
  kind: 'QUOTE_QUIET' | 'QUOTE_SEEN' | 'REQUEST_OPEN' | 'REORDER_DUE' | 'MAIL_WAITING';
  party: InboxParty | null;
  documentId: number | null;
  documentNumber: string | null;
  days: number;
  /** Excl. VAT, like Offertes; null when the document could not be priced. */
  amount: number | null;
  /** The conversation the document was mailed in, when it left through a mailbox. */
  threadId: number | null;
  language: string | null;
  since: string;
  /** The party's first address, for a reminder that starts a new conversation. */
  email: string | null;
  /** REORDER_DUE: the usual number of days between two invoices. */
  everyDays: number | null;
  /** Who it is about, in words; for MAIL_WAITING also the conversation's subject. */
  name: string;
  subject: string | null;
}

/**
 * An answer the team sends often: one Dutch text (round 7). Used in a chat it is put in the other side's language
 * (ChatApi.renderTemplate), so there is one row per answer and no row per language.
 */
export interface CrmTemplate {
  id: number;
  title: string;
  /** From before round 7, when a template was written per language: the server may still send it, no screen reads it. */
  language: string | null;
  /** The kind of mail it answers (an InboxTopic) or REMINDER; null fits every mail. */
  topic: string | null;
  body: string;
  position: number;
}

export type CrmTemplateInput = Pick<CrmTemplate, 'title' | 'topic' | 'body'>;

export interface CrmNoteInput {
  partyType?: InboxPartyType | null;
  partyId?: number | null;
  threadId?: number | null;
  kind?: InboxNote['kind'];
  body: string;
}

@Injectable({ providedIn: 'root' })
export class CrmApi {
  private readonly http = inject(HttpClient);

  relations(query: { type?: InboxPartyType | 'ALL'; segment?: CrmSegment; q?: string; sort?: CrmSort; limit?: number; cursor?: string | null; tag?: string | null } = {}):
      Promise<CrmRelationPage> {
    let params = new HttpParams();
    const set = (key: string, value: string | number | null | undefined): void => {
      if (value !== null && value !== undefined && value !== '') params = params.set(key, String(value));
    };
    set('type', query.type);
    set('segment', query.segment);
    set('q', query.q?.trim());
    set('sort', query.sort);
    set('limit', query.limit);
    set('cursor', query.cursor);
    set('tag', query.tag);
    return firstValueFrom(this.http.get<CrmRelationPage>(api('/api/inbox/relations'), { params }));
  }

  /** The shown selection as a file for a spreadsheet. */
  exportRelations(query: { type?: InboxPartyType | 'ALL'; segment?: CrmSegment; q?: string; tag?: string | null }): Promise<Blob> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) if (value) params = params.set(key, String(value));
    return firstValueFrom(this.http.get(api('/api/inbox/relations/export'), { params, responseType: 'blob' }));
  }

  /** Every label in use, the most used first. */
  tags(): Promise<{ tag: string; count: number }[]> {
    return firstValueFrom(this.http.get<{ tag: string; count: number }[]>(api('/api/inbox/relations/tags')));
  }

  setTags(type: InboxPartyType, id: number, tags: string[]): Promise<string[]> {
    return firstValueFrom(this.http.put<string[]>(api(`/api/inbox/relations/${type}/${id}/tags`), { tags }));
  }

  files(type: InboxPartyType, id: number): Promise<CrmFile[]> {
    return firstValueFrom(this.http.get<CrmFile[]>(api(`/api/inbox/relations/${type}/${id}/files`)));
  }

  /** A prospect that was made a customer in the ERP: what the CRM kept on it moves to that customer. */
  convertProspect(prospectId: number, customerId: number): Promise<CrmCard> {
    return firstValueFrom(this.http.post<CrmCard>(api(`/api/inbox/relations/PROSPECT/${prospectId}/convert`), { customerId }));
  }

  pipeline(): Promise<CrmPipeline> {
    return firstValueFrom(this.http.get<CrmPipeline>(api('/api/inbox/pipeline')));
  }

  /* ---- Claude on a click: nothing is sent by itself, every answer lands where a person reads it first ---- */

  /** A concept answer for a conversation; `hint` is what the writer already typed, as notes on what to say. */
  aiDraft(threadId: number, hint: string): Promise<CrmAiDraft> {
    return firstValueFrom(this.http.post<CrmAiDraft>(api(`/api/inbox/threads/${threadId}/ai/draft`), { hint }));
  }

  aiSummary(threadId: number): Promise<CrmAiText> {
    return firstValueFrom(this.http.post<CrmAiText>(api(`/api/inbox/threads/${threadId}/ai/summary`), {}));
  }

  /** One mail in Dutch. */
  aiTranslate(messageId: number): Promise<{ text: string; language: string | null; truncated: boolean }> {
    return firstValueFrom(this.http.post<{ text: string; language: string | null; truncated: boolean }>(api(`/api/inbox/mails/${messageId}/ai/translate`), {}));
  }

  /** What to know before calling or visiting a relation. */
  aiBrief(type: InboxPartyType, id: number): Promise<CrmAiText> {
    return firstValueFrom(this.http.post<CrmAiText>(api(`/api/inbox/relations/${type}/${id}/ai/brief`), {}));
  }

  card(type: InboxPartyType, id: number): Promise<CrmCard> {
    return firstValueFrom(this.http.get<CrmCard>(api(`/api/inbox/relations/${type}/${id}`)));
  }

  timeline(type: InboxPartyType, id: number, before: string | null = null, limit = 30): Promise<CrmTimeline> {
    let params = new HttpParams().set('limit', String(limit));
    if (before) params = params.set('before', before);
    return firstValueFrom(this.http.get<CrmTimeline>(api(`/api/inbox/relations/${type}/${id}/timeline`), { params }));
  }

  addNote(input: CrmNoteInput): Promise<InboxNote> {
    return firstValueFrom(this.http.post<InboxNote>(api('/api/inbox/notes'), input));
  }

  changeNote(id: number, body: string): Promise<InboxNote> {
    return firstValueFrom(this.http.patch<InboxNote>(api(`/api/inbox/notes/${id}`), { body }));
  }

  removeNote(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/inbox/notes/${id}`)));
  }

  tasks(query: { view?: 'OPEN' | 'DONE'; owner?: 'ME' | 'ALL'; partyType?: InboxPartyType; partyId?: number; threadId?: number } = {}): Promise<CrmTaskPage> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) params = params.set(key, String(value));
    return firstValueFrom(this.http.get<CrmTaskPage>(api('/api/inbox/tasks'), { params }));
  }

  addTask(input: CrmTaskInput): Promise<InboxTask> {
    return firstValueFrom(this.http.post<InboxTask>(api('/api/inbox/tasks'), input));
  }

  /** Changes only what the patch names; `done` ticks it off or opens it again. */
  changeTask(id: number, patch: Partial<Pick<CrmTaskInput, 'title' | 'detail' | 'dueOn' | 'dueTime' | 'assignee'>> & { done?: boolean }): Promise<InboxTask> {
    return firstValueFrom(this.http.patch<InboxTask>(api(`/api/inbox/tasks/${id}`), patch));
  }

  removeTask(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/inbox/tasks/${id}`)));
  }

  followUps(): Promise<CrmFollowUp[]> {
    return firstValueFrom(this.http.get<CrmFollowUp[]>(api('/api/inbox/followups')));
  }

  dismissFollowUp(key: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(api('/api/inbox/followups/dismiss'), { key }));
  }

  templates(): Promise<CrmTemplate[]> {
    return firstValueFrom(this.http.get<CrmTemplate[]>(api('/api/inbox/templates')));
  }

  addTemplate(input: CrmTemplateInput): Promise<CrmTemplate> {
    return firstValueFrom(this.http.post<CrmTemplate>(api('/api/inbox/templates'), input));
  }

  /** A changed text is translated anew the next time it is used in another language. */
  changeTemplate(id: number, input: CrmTemplateInput): Promise<CrmTemplate> {
    return firstValueFrom(this.http.patch<CrmTemplate>(api(`/api/inbox/templates/${id}`), input));
  }

  removeTemplate(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/inbox/templates/${id}`)));
  }

  /** One banner on this phone, to see that its notifications work. */
  testPush(endpoint: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(api('/api/inbox/push/test'), { endpoint }));
  }
}
