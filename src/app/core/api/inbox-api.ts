import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

/*
 * The Inbox: mail conversations of the connected mailboxes, each one tied to the customer, supplier or prospect it
 * belongs to. This file is the contract with the backend package be.enrosed.inbox (/api/inbox); keep both in step.
 *
 * Words: a thread is one conversation in one mailbox. Its state is ours, not Gmail's: OPEN (we have to act),
 * WAITING (the other side has to act) or DONE. The server hands out the effective state: a WAITING thread whose
 * follow-up day has come reads OPEN again.
 */

export type InboxState = 'OPEN' | 'WAITING' | 'DONE';
/** CONTACT (round 7): someone who is no customer, supplier or prospect, kept in the ERP's contacts (core/api/contacts-api.ts). */
export type InboxPartyType = 'CUSTOMER' | 'SUPPLIER' | 'PROSPECT' | 'CONTACT';
/** CONVERSATION = people writing to us; NOTIFICATION = automatic senders and newsletters; INTERNAL = our own system mail. */
export type InboxKind = 'CONVERSATION' | 'NOTIFICATION' | 'INTERNAL';
export type InboxDirection = 'IN' | 'OUT';
/** Which threads a list shows. ALL means every CONVERSATION; AUTOMATED is NOTIFICATION plus INTERNAL. */
export type InboxFilter = 'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'PROSPECT' | 'UNLINKED' | 'AUTOMATED';
export type InboxStateFilter = InboxState | 'ALL';
export type InboxOwnerFilter = 'ME' | 'ALL';

export interface InboxParty {
  type: InboxPartyType;
  id: number;
  /** Company name of the customer or supplier, business name of the prospect, as it reads today. */
  name: string;
}

export interface InboxAddress {
  name: string | null;
  email: string;
}

export interface InboxThreadRow {
  id: number;
  mailboxId: number;
  /** Address of the mailbox the conversation sits in. */
  mailbox: string;
  subject: string;
  snippet: string;
  /** ISO instant of the newest message. */
  lastMessageAt: string;
  lastDirection: InboxDirection;
  messageCount: number;
  unread: boolean;
  starred: boolean;
  hasAttachments: boolean;
  state: InboxState;
  /** yyyy-MM-dd; the day a WAITING thread turns OPEN again. */
  followUpOn: string | null;
  /** Username of the staff member it is assigned to, with the name to show. */
  assignee: string | null;
  assigneeName: string | null;
  kind: InboxKind;
  party: InboxParty | null;
  /** The person on the other side: never empty, falls back to the address. */
  counterpartName: string;
  counterpartEmail: string;
  /** What the server read in the newest mail (plain rules, a hint): what it is about, haste, the language (nl, fr ...). */
  topic: InboxTopic | null;
  urgent: boolean;
  language: string | null;
}

/** What a mail is about, as the server's rules read it. */
export type InboxTopic = 'QUOTE' | 'ORDER' | 'INVOICE' | 'DELIVERY' | 'COMPLAINT' | 'SAMPLE';

/** What the newest sender's signature gives away: for calling back, or to fill a new customer's form. */
export interface InboxFound {
  phones: string[];
  websites: string[];
  vatNumber: string | null;
  person: string | null;
  company: string | null;
}

/** A party an unknown sender resembles, and why. */
export interface InboxSuggestion {
  type: InboxPartyType;
  id: number;
  name: string;
  meta: string | null;
  reason: 'ADDRESS' | 'COMPANY' | 'CONTACT' | 'NAME' | 'DOMAIN' | 'SIGNATURE';
}

export interface InboxInsight {
  found: InboxFound | null;
  suggestions: InboxSuggestion[];
}

/** An internal note: on a party, in a conversation, or both. Never sent. */
export interface InboxNote {
  id: number;
  party: InboxParty | null;
  threadId: number | null;
  kind: 'NOTE' | 'CALL' | 'MEETING';
  body: string;
  /** The writer's name. */
  by: string;
  at: string;
  editedAt: string | null;
  /** The caller wrote it and may change or remove it. */
  mine: boolean;
}

export type InboxTaskDue = 'OVERDUE' | 'TODAY' | 'SOON' | 'LATER' | 'NONE' | 'DONE';

/** A follow-up task; it may hang on a party, a conversation and a sales document. */
export interface InboxTask {
  id: number;
  title: string;
  detail: string | null;
  /** yyyy-MM-dd and 24-hour HH:mm; either may be absent. */
  dueOn: string | null;
  dueTime: string | null;
  assignee: string | null;
  assigneeName: string | null;
  party: InboxParty | null;
  threadId: number | null;
  threadSubject: string | null;
  documentId: number | null;
  documentNumber: string | null;
  source: string;
  createdBy: string;
  createdAt: string;
  doneAt: string | null;
  doneBy: string | null;
  due: InboxTaskDue;
}

export interface InboxThreadPage {
  items: InboxThreadRow[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

export interface InboxAttachment {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Shown inside the body (a logo in a signature), not offered as a file. */
  inline: boolean;
  /*
   * Round 9 (design/be-contract.md 6.1), each optional: an older server leaves them out (null, null, false). The
   * picture's size in pixels once its first thumbnail was made (null before: reserve a 4:3 box); `thumb`: a thumbnail
   * can be asked (GET /attachments/{id}/thumb, capability `thumbs`).
   */
  width?: number | null;
  height?: number | null;
  thumb?: boolean;
}

export interface InboxMessage {
  id: number;
  direction: InboxDirection;
  from: InboxAddress;
  to: InboxAddress[];
  cc: InboxAddress[];
  /** ISO instant. */
  sentAt: string;
  snippet: string;
  unread: boolean;
  /**
   * Sanitised HTML, safe to put in a sandboxed frame: no script, no form, no remote style. Quoted earlier mail sits
   * inside elements marked `data-inbox-quote`; an inline picture is `<img data-inbox-cid="<attachment id>">` without
   * a src. Null when the mail has only text.
   */
  bodyHtml: string | null;
  /** The plain text without the quoted earlier mail. */
  bodyText: string | null;
  /** The quoted earlier mail of a plain-text message, null when there is none. */
  quotedText: string | null;
  hasQuote: boolean;
  /** False when the body could not be read from the mailbox (connection lost); the snippet is all there is then. */
  bodyReady: boolean;
  attachments: InboxAttachment[];
  /** Display name of the staff member who sent it from the ERP; null for mail sent elsewhere and for incoming mail. */
  sentBy: string | null;
  /** The sales document the ERP sent with this mail through the chosen mailbox (a quote, an invoice), else null. */
  erpDocumentId: number | null;
  erpDocumentNumber: string | null;
}

export interface InboxThreadDetail extends InboxThreadRow {
  messages: InboxMessage[];
  /** Everyone outside our own addresses who takes part; the choices for "Koppelen". */
  participants: InboxAddress[];
  /** Who a reply goes to by default. */
  replyTo: InboxAddress[];
  replyCc: InboxAddress[];
  /** False while the mailbox has to be connected again: reading works, sending does not. */
  canSend: boolean;
  /** How the party was found; MANUAL also when someone unlinked it by hand. */
  linkSource: 'ADDRESS' | 'DOMAIN' | 'DOCUMENT' | 'MANUAL' | 'AI' | null;
  /**
   * What the ERP did with this conversation's party, oldest first, to stand among the mails: the documents the
   * conversation names, and the party's moments from a week before its first mail (up to now in its newest one).
   */
  moments: InboxMoment[];
  /** The smart reading of the newest mail from outside; null when there is nothing to say. */
  insight: InboxInsight | null;
  /** The internal notes written in this conversation, oldest first, to stand among the mails. */
  notes: InboxNote[];
  /** The follow-up tasks that hang on this conversation, open and done. */
  tasks: InboxTask[];
  /** The linked party's contact person as the ERP has it: whom a template's greeting names. */
  partyContact: string | null;
}

/**
 * One step the ERP took with a party (be.enrosed.inbox.InboxMoments): a website request or order, a quote, invoice or
 * credit note sent or issued, what the customer did on the quote link, a payment, a contact form.
 */
export type InboxMomentKind =
  | 'REQUEST' | 'ORDERED' | 'ORDER_CHANGED' | 'IN_PROCESS' | 'SENT' | 'ISSUED' | 'VIEWED' | 'CHANGE_ASKED' | 'SIGNED'
  | 'REJECTED' | 'CANCELLED' | 'PAID' | 'SHIPPED' | 'CONTACT';

export interface InboxMoment {
  /** Unique among moments: e<history id> or c<contact form id>. */
  key: string;
  kind: InboxMomentKind;
  /** ISO instant. */
  at: string;
  /** Our staff member's name, or the name the customer typed. */
  actor: string | null;
  byCustomer: boolean;
  /** The ERP's own words for the step ("Offerte verstuurd"); for a contact form its topic. */
  summary: string | null;
  /** More of the ERP's words ("Naar x@y, kopie aan z"); for a contact form the address it came from. */
  detail: string | null;
  documentId: number | null;
  documentNumber: string | null;
  documentType: 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA' | null;
  documentStatus: string | null;
  /** The document's total incl. VAT in euro; null when not known. */
  amount: number | null;
  inquiryId: number | null;
  inquiryReference: string | null;
  /** The start of a contact form's message. */
  excerpt: string | null;
}

export interface InboxMomentPage {
  items: InboxMoment[];
  /** Pass back as `before` for older moments; null when there are none. */
  nextCursor: string | null;
  /** The contact's name as the address book knows it (a contact without mail has no row to name it). */
  partyName: string | null;
}

export interface InboxStaff {
  username: string;
  displayName: string;
}

export interface InboxSummary {
  /** Threads that need us, over every mailbox the caller may see. */
  open: number;
  waiting: number;
  /** The same two for the caller alone: assigned to them, or unassigned in a mailbox they connected. */
  openMine: number;
  waitingMine: number;
  mailboxes: number;
  /** Mailboxes whose connection broke; mail stops arriving until someone connects them again. */
  needsReconnect: number;
  /** True while only the example mailbox exists. */
  demoOnly: boolean;
  /** ISO instant of the last successful sync of any mailbox; null before the first one. */
  lastSyncAt: string | null;
  /** Changes whenever a thread the caller may see changed; compare it to decide whether to reload a list. */
  changeToken: string;
  staff: InboxStaff[];
  /** The caller's follow-up tasks of today and earlier that are not done. */
  tasksDue: number;
  /** The server has a key for Claude: concept answers, translations, summaries and briefings are offered. */
  aiAvailable: boolean;
  /** Chats (round 7, see chat-api.ts) with unread mail from the other side, and chats that wait on us. */
  unreadChats: number;
  toAnswer: number;
  /** Round 8: Meldingen chats with unread mail (the count on the Chats list's Meldingen row); absent on an older server. */
  unreadNotices?: number;
  /*
   * Round 9 (design/be-contract.md 2, 4.6, 5.4), each optional: an older server leaves them out. `capabilities`: what
   * this server can do (MailCapability words; absent = none), read again at every summary. `counts`: the figures of the
   * chips and the Meldingen row (capability `fast`). `outbox`: the caller's own open sends.
   */
  capabilities?: string[];
  counts?: InboxSummaryCounts;
  outbox?: InboxOutboxCounts;
}

/** Round 9: how many rows GET /chats answers per scope and filter (be-contract 5.4). */
export interface InboxSummaryCounts {
  people: { all: number; unread: number; toAnswer: number; starred: number; archived: number };
  notifications: { all: number; unread: number };
  /** Capability `categories`: rows per category list (payments: open bills); null while the mail is not sorted. */
  categories?: Record<string, number> | null;
}

/** Round 9: the caller's own open sends; failed + maybeSent > 0 says a mail did not leave (be-contract 4.6). */
export interface InboxOutboxCounts {
  held: number;
  sending: number;
  failed: number;
  maybeSent: number;
}

export type InboxMailboxStatus = 'CONNECTED' | 'NEEDS_RECONNECT';

export interface InboxMailbox {
  id: number;
  email: string;
  displayName: string | null;
  provider: 'GMAIL' | 'DEMO';
  status: InboxMailboxStatus;
  /** One Dutch sentence about what is wrong, when something is. */
  statusDetail: string | null;
  owner: string;
  ownerName: string;
  /** TEAM: every staff member sees it; OWNER: only the one who connected it. */
  visibility: 'TEAM' | 'OWNER';
  /** True for the mailbox the caller connected. */
  mine: boolean;
  lastSyncAt: string | null;
  /** False while older mail is still being read in. */
  backfillDone: boolean;
  threadCount: number;
  /** Custom text for forwarded messages and senders without the automatic ENROSED signature. */
  signature: string | null;
  /**
   * The ERP's customer mail (quotes, invoices, cancellations, website order mails) leaves through this mailbox, so a
   * customer's answer lands in the same conversation. One mailbox at a time, a team mailbox, chosen by its owner.
   */
  erpSender: boolean;
  /** The addresses this mailbox can send from: its own and its Gmail "send mail as" identities (round 7). */
  sendAs: { email: string; name: string | null; primary: boolean; isDefault: boolean }[];
  /** One Dutch sentence when reading new mail keeps failing; null while it works. */
  syncProblem: string | null;
}

export interface InboxMailboxes {
  /** False until the server has a Google client id, secret and token key. */
  googleConfigured: boolean;
  /** The address Google must have as "Authorised redirect URI"; shown for the one-time setup. */
  redirectUri: string;
  /** True when the server offers the example mailbox (test and local only). */
  demoAvailable: boolean;
  items: InboxMailbox[];
}

export interface InboxPartyMatch extends InboxParty {
  email: string | null;
  /** City and country, or the status: one short fact to tell two namesakes apart. */
  meta: string | null;
}

export interface InboxListQuery {
  state?: InboxStateFilter;
  owner?: InboxOwnerFilter;
  filter?: InboxFilter;
  /** Only the threads of this party (the customer's conversations). */
  partyType?: InboxPartyType;
  partyId?: number;
  mailboxId?: number;
  /** Only conversations with a star (the mail app's "Met ster"). */
  starred?: boolean;
  q?: string;
  cursor?: string | null;
  limit?: number;
}

export interface InboxReplyInput {
  to: string[];
  cc: string[];
  /** Plain text; the server adds the signature and the quoted mail. */
  body: string;
  /** State of the thread after sending; WAITING when left out. */
  state?: InboxState;
  followUpOn?: string | null;
}

export interface InboxComposeInput {
  mailboxId: number;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  /** Ties the new thread to this party at once. */
  party?: { type: InboxPartyType; id: number } | null;
}

/** How a manual link is remembered: for this address, for the whole domain, or only for this thread. */
export type InboxRemember = 'ADDRESS' | 'DOMAIN' | 'NONE';

@Injectable({ providedIn: 'root' })
export class InboxApi {
  private readonly http = inject(HttpClient);

  /**
   * The counts and the change token. Round 9 (capability `fast`): with `token` (the last change token) the server
   * answers 204 when nothing changed, which comes back as null: keep what you have (be-contract 5.2).
   */
  summary(): Promise<InboxSummary>;
  summary(options: { token: string | null }): Promise<InboxSummary | null>;
  summary(options?: { token: string | null }): Promise<InboxSummary | null> {
    let params = new HttpParams();
    if (options?.token) params = params.set('token', options.token);
    return firstValueFrom(this.http.get<InboxSummary | null>(api('/api/inbox/summary'), { params }));
  }

  threads(query: InboxListQuery = {}): Promise<InboxThreadPage> {
    let params = new HttpParams();
    const set = (key: string, value: string | number | null | undefined): void => {
      if (value !== null && value !== undefined && value !== '') params = params.set(key, String(value));
    };
    set('state', query.state);
    set('owner', query.owner);
    set('filter', query.filter);
    set('partyType', query.partyType);
    set('partyId', query.partyId);
    set('mailboxId', query.mailboxId);
    if (query.starred) set('starred', 'true');
    set('q', query.q?.trim());
    set('cursor', query.cursor);
    set('limit', query.limit);
    return firstValueFrom(this.http.get<InboxThreadPage>(api('/api/inbox/threads'), { params }));
  }

  thread(id: number): Promise<InboxThreadDetail> {
    return firstValueFrom(this.http.get<InboxThreadDetail>(api(`/api/inbox/threads/${id}`)));
  }

  /** What the ERP did with one party, newest first; `before` is the page before's nextCursor. */
  moments(party: { type: InboxPartyType; id: number }, before: string | null = null, limit = 30): Promise<InboxMomentPage> {
    let params = new HttpParams().set('partyType', party.type).set('partyId', String(party.id)).set('limit', String(limit));
    if (before) params = params.set('before', before);
    return firstValueFrom(this.http.get<InboxMomentPage>(api('/api/inbox/moments'), { params }));
  }

  setRead(id: number, read: boolean): Promise<InboxThreadRow> {
    return firstValueFrom(this.http.post<InboxThreadRow>(api(`/api/inbox/threads/${id}/read`), { read }));
  }

  setStarred(id: number, starred: boolean): Promise<InboxThreadRow> {
    return firstValueFrom(this.http.post<InboxThreadRow>(api(`/api/inbox/threads/${id}/star`), { starred }));
  }

  setState(id: number, state: InboxState, followUpOn: string | null = null): Promise<InboxThreadRow> {
    return firstValueFrom(this.http.post<InboxThreadRow>(api(`/api/inbox/threads/${id}/state`), { state, followUpOn }));
  }

  assign(id: number, username: string | null): Promise<InboxThreadRow> {
    return firstValueFrom(this.http.post<InboxThreadRow>(api(`/api/inbox/threads/${id}/assignee`), { username }));
  }

  link(id: number, party: { type: InboxPartyType; id: number }, remember: InboxRemember): Promise<InboxThreadDetail> {
    return firstValueFrom(
      this.http.post<InboxThreadDetail>(api(`/api/inbox/threads/${id}/party`), { ...party, remember }),
    );
  }

  unlink(id: number): Promise<InboxThreadDetail> {
    return firstValueFrom(this.http.delete<InboxThreadDetail>(api(`/api/inbox/threads/${id}/party`)));
  }

  reply(id: number, input: InboxReplyInput, files: File[] = []): Promise<InboxThreadDetail> {
    return firstValueFrom(
      this.http.post<InboxThreadDetail>(api(`/api/inbox/threads/${id}/reply`), mailForm(input, files)),
    );
  }

  compose(input: InboxComposeInput, files: File[] = []): Promise<InboxThreadDetail> {
    return firstValueFrom(this.http.post<InboxThreadDetail>(api('/api/inbox/messages'), mailForm(input, files)));
  }

  /**
   * A file's bytes. Round 9 (capability `fast`): `cache` lets the browser keep them (an id never changes its bytes),
   * `inline` asks an inline disposition for pictures and PDFs (be-contract 6.2).
   */
  attachment(id: number, options: { cache?: boolean; inline?: boolean } = {}): Promise<Blob> {
    let params = new HttpParams();
    if (options.cache) params = params.set('cache', '1');
    if (options.inline) params = params.set('inline', '1');
    return firstValueFrom(this.http.get(api(`/api/inbox/attachments/${id}`), { params, responseType: 'blob' }));
  }

  /** A file with its own name (Content-Disposition): the ERP reads a mail's PDF by its id (B6, `/costs?factuur=<id>`). */
  async attachmentFile(id: number): Promise<File> {
    const answer = await firstValueFrom(this.http.get(api(`/api/inbox/attachments/${id}`), { observe: 'response', responseType: 'blob' }));
    const header = answer.headers.get('content-disposition') ?? '';
    const coded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
    let name = /filename="?([^";]+)"?/i.exec(header)?.[1] ?? 'factuur.pdf';
    if (coded) try { name = decodeURIComponent(coded); } catch { /* the plain name */ }
    const body = answer.body ?? new Blob();
    return new File([body], name, { type: body.type || 'application/pdf' });
  }

  /**
   * Round 9 (capability `thumbs`): a JPEG thumbnail, `s` (320 px) or `m` (960 px). 404 `NO_THUMB` is final (show the
   * tile), 409 `BUSY` asks again later (be-contract 6.3).
   */
  thumbnail(id: number, size: 's' | 'm' = 's'): Promise<Blob> {
    const params = new HttpParams().set('size', size);
    return firstValueFrom(this.http.get(api(`/api/inbox/attachments/${id}/thumb`), { params, responseType: 'blob' }));
  }

  parties(q: string): Promise<InboxPartyMatch[]> {
    const params = new HttpParams().set('q', q.trim());
    return firstValueFrom(this.http.get<InboxPartyMatch[]>(api('/api/inbox/parties'), { params }));
  }

  mailboxes(): Promise<InboxMailboxes> {
    return firstValueFrom(this.http.get<InboxMailboxes>(api('/api/inbox/mailboxes')));
  }

  /** Answers with the Google page to send the browser to; Google comes back to the server, the server to Instellingen. */
  startGoogle(): Promise<{ url: string }> {
    return firstValueFrom(this.http.post<{ url: string }>(api('/api/inbox/mailboxes/google/start'), {}));
  }

  addDemoMailbox(): Promise<InboxMailbox> {
    return firstValueFrom(this.http.post<InboxMailbox>(api('/api/inbox/mailboxes/demo'), {}));
  }

  /** Example mailbox only: lets one new mail arrive, to see the Inbox react. */
  demoMail(id: number): Promise<void> {
    return firstValueFrom(this.http.post<void>(api(`/api/inbox/mailboxes/${id}/demo-mail`), {}));
  }

  updateMailbox(
    id: number,
    change: { visibility?: 'TEAM' | 'OWNER'; signature?: string | null; displayName?: string | null; erpSender?: boolean },
  ): Promise<InboxMailbox> {
    return firstValueFrom(this.http.patch<InboxMailbox>(api(`/api/inbox/mailboxes/${id}`), change));
  }

  syncMailbox(id: number): Promise<InboxMailbox> {
    return firstValueFrom(this.http.post<InboxMailbox>(api(`/api/inbox/mailboxes/${id}/sync`), {}));
  }

  removeMailbox(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/inbox/mailboxes/${id}`)));
  }
}

/** One multipart body: the JSON under "payload", every file under "files". */
function mailForm(payload: unknown, files: File[]): FormData {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  for (const file of files) form.append('files', file, file.name);
  return form;
}
