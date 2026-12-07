import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { InboxMoment, InboxNote, InboxParty, InboxPartyType, InboxTask, InboxThreadRow } from './inbox-api';

/*
 * The CRM side of the mail app: relations (every customer, supplier and prospect with what happened), internal notes,
 * follow-up tasks and proposals, answer templates. The contract with the backend's InboxCrmResource (/api/inbox);
 * keep both in step. Names, status and money are the ERP's own: read here, changed where they always were.
 */

export type CrmSegment = 'ALL' | 'ACTIVE' | 'OPEN' | 'FOLLOWUP' | 'QUIET' | 'NEW';
export type CrmSort = 'RECENT' | 'NAME';

export interface CrmRelation {
  type: InboxPartyType;
  id: number;
  name: string;
  /** City and country as the ERP has them. */
  meta: string | null;
  email: string | null;
  phone: string | null;
  /** The customer's CRM status (NIEUW, IN_GESPREK, ACTIEF, SLAPEND, VERLOREN) or the prospect's own. */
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
  kind: 'QUOTE_QUIET' | 'QUOTE_SEEN' | 'REQUEST_OPEN';
  party: InboxParty;
  documentId: number;
  documentNumber: string;
  days: number;
  /** Incl. VAT; null when the document could not be priced. */
  amount: number | null;
  /** The conversation the document was mailed in, when it left through a mailbox. */
  threadId: number | null;
  language: string | null;
  since: string;
  /** The party's first address, for a reminder that starts a new conversation. */
  email: string | null;
}

export interface CrmTemplate {
  id: number;
  title: string;
  /** nl, fr, en ...; null fits every language. */
  language: string | null;
  /** The kind of mail it answers (an InboxTopic) or REMINDER; null fits every mail. */
  topic: string | null;
  body: string;
  position: number;
}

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

  relations(query: { type?: InboxPartyType | 'ALL'; segment?: CrmSegment; q?: string; sort?: CrmSort; limit?: number; cursor?: string | null } = {}):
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
    return firstValueFrom(this.http.get<CrmRelationPage>(api('/api/inbox/relations'), { params }));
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

  addTemplate(input: Pick<CrmTemplate, 'title' | 'language' | 'topic' | 'body'>): Promise<CrmTemplate> {
    return firstValueFrom(this.http.post<CrmTemplate>(api('/api/inbox/templates'), input));
  }

  changeTemplate(id: number, input: Pick<CrmTemplate, 'title' | 'language' | 'topic' | 'body'>): Promise<CrmTemplate> {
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
