import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import { Auth } from './auth';
import type {
  InboxAddress, InboxAttachment, InboxDirection, InboxInsight, InboxKind, InboxMoment, InboxNote, InboxParty, InboxPartyType,
  InboxRemember, InboxState, InboxTask, InboxTopic,
} from './inbox-api';

/*
 * Chats (round 7, 2026-12-08; Emre: "het moet echt gelijk whatsapp zijn", "alles aanelkaar wiren"). A chat is every
 * conversation with one correspondent: the customer, supplier, prospect or contact the mail is linked to, else the
 * address of someone nobody linked yet. Gmail threads stay what is stored and what an answer goes into; the chat is
 * the view over them. This file is the contract with the backend (be.enrosed.inbox.InboxChatResource and friends,
 * /api/inbox/chat...); keep both in step.
 *
 * Words: a chat is "Afgehandeld" (archived) from the moment someone says so until a mail comes in after that moment.
 * "Te beantwoorden" = one of its conversations waits on us (state OPEN, or WAITING whose reminder day has come).
 */

/** 'customer-12' | 'supplier-3' | 'prospect-9' | 'contact-4' | 'e-rick@esta.nl' (address in lower case). */
export type ChatKey = string;

/** people: mail from persons (the chats); notifications: automatic senders, newsletters and our own system mail. */
export type ChatScope = 'people' | 'notifications';
/** ALL = every chat that is not Afgehandeld. */
export type ChatFilter = 'ALL' | 'UNREAD' | 'TO_ANSWER' | 'ARCHIVED' | 'STARRED';
/** Which kind of correspondent a list is narrowed to; UNLINKED = an address nobody linked yet. */
export type ChatKind = 'ALL' | InboxPartyType | 'UNLINKED';
export type ChatLinkSource = 'ADDRESS' | 'DOMAIN' | 'DOCUMENT' | 'MANUAL' | 'AI';

const PARTY_WORD: Readonly<Record<InboxPartyType, string>> = { CUSTOMER: 'customer', SUPPLIER: 'supplier', PROSPECT: 'prospect', CONTACT: 'contact' };

export function chatKeyOfParty(type: InboxPartyType, id: number): ChatKey {
  return `${PARTY_WORD[type]}-${id}`;
}

export function chatKeyOfAddress(email: string): ChatKey {
  return `e-${email.trim().toLocaleLowerCase('en')}`;
}

/** The party or the address a key names; null for something that is no key. */
export function parseChatKey(key: string | null | undefined): { party: { type: InboxPartyType; id: number } | null; email: string | null } | null {
  if (!key) return null;
  if (key.startsWith('e-')) return key.length > 2 ? { party: null, email: key.slice(2) } : null;
  const match = /^(customer|supplier|prospect|contact)-(\d+)$/.exec(key);
  if (!match) return null;
  const type = (Object.keys(PARTY_WORD) as InboxPartyType[]).find((entry) => PARTY_WORD[entry] === match[1]);
  return type ? { party: { type, id: Number(match[2]) }, email: null } : null;
}

/** Where a chat lives in the app: /mail?chat=<key> (the list stays as it is while a chat opens). */
export function chatLink(key: ChatKey): { path: string; query: Record<string, string> } {
  return { path: '/mail', query: { chat: key } };
}

export interface ChatRow {
  key: ChatKey;
  /** The company when the chat is linked, else the person who wrote, else the address. Never empty. */
  name: string;
  party: InboxParty | null;
  /** The person of the newest mail from the other side (their name falls back to the address). */
  counterpartName: string;
  counterpartEmail: string;
  /** Of the chat's newest conversation. */
  kind: InboxKind;
  /** ISO instant of the newest mail in the chat. */
  lastMessageAt: string;
  lastDirection: InboxDirection;
  /** Subject of the conversation that holds the newest mail. */
  subject: string;
  /** The start of the newest mail. */
  snippet: string;
  /** One Dutch line about the newest mail from the other side (the automatic reading); null when there is none or it is not the newest mail. */
  summary: string | null;
  /** Unread mails from the other side. */
  unread: number;
  /** How many conversations (Gmail threads) the chat joins. */
  threads: number;
  /** One of its conversations waits on us. */
  toAnswer: boolean;
  /** Afgehandeld: handled by someone and nothing came in since. */
  archived: boolean;
  starred: boolean;
  hasAttachments: boolean;
  /** yyyy-MM-dd: the earliest day a waiting conversation of this chat comes back ("Herinner mij"); null without one. */
  reminderOn: string | null;
  assignee: string | null;
  assigneeName: string | null;
  /** Two letters, lower case: the language the other side writes in (the automatic reading, else the rules, else the relation's language). */
  language: string | null;
  urgent: boolean;
  topic: InboxTopic | null;
  /*
   * Round 8 (2026-12-09), each optional: an older server leaves them out. Which half of the mail the chat is in, the
   * row's second line as the server words it, the mark's letters and its hue (one of 162, 24, 284, 206, 338, 46, 122,
   * 250: background hsl(h 46% 91%), text hsl(h 48% 27%)).
   */
  scope?: ChatScope;
  preview?: string;
  initials?: string;
  hue?: number;
}

/** A mail found by its text: shown under the chats while searching. */
export interface ChatHit {
  messageId: number;
  chatKey: ChatKey;
  chatName: string;
  subject: string;
  /** The words around the match, one line. */
  excerpt: string;
  sentAt: string;
  direction: InboxDirection;
  /** Round 8: the half of the mail the hit's chat is in (with `withNotices` both halves answer); absent on an older server. */
  scope?: ChatScope;
}

export interface ChatPage {
  items: ChatRow[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
  /** Only with `q`, on the first page: up to 20 mails whose subject or text holds the words, newest first. */
  hits: ChatHit[];
  /** Round 8, only with `withNotices`: up to 10 Meldingen chats the words find, the handled ones too; absent on an older server. */
  notices?: ChatRow[];
}

export interface ChatListQuery {
  scope?: ChatScope;
  filter?: ChatFilter;
  kind?: ChatKind;
  mailboxId?: number;
  /** Searches every chat, also the ones that are Afgehandeld: names, addresses, subjects and the text of mails. */
  q?: string;
  /**
   * Round 8: a search of the people's chats (scope people, `q` of 2 or more letters, no cursor) also answers the
   * Meldingen chats it finds (`notices`), and its mail hits come from both halves. Sent as withNotices=true.
   */
  withNotices?: boolean;
  cursor?: string | null;
  limit?: number;
}

/** One mail in a chat. The body fields are null until `bodyLoaded`; ask `ChatApi.bodies` for mails that come into view. */
export interface ChatMessage {
  id: number;
  /** The conversation (Gmail thread) this mail belongs to, its subject and its mailbox. */
  threadId: number;
  subject: string;
  mailboxId: number;
  mailbox: string;
  direction: InboxDirection;
  from: InboxAddress;
  to: InboxAddress[];
  cc: InboxAddress[];
  sentAt: string;
  snippet: string;
  unread: boolean;
  /** True once the three body fields below are filled in this object. */
  bodyLoaded: boolean;
  /** False when the body could not be read from the mailbox; the snippet is all there is then. */
  bodyReady: boolean;
  /** Sanitised HTML for the sandboxed frame (see InboxMessage.bodyHtml); null for a text-only mail. */
  bodyHtml: string | null;
  bodyText: string | null;
  quotedText: string | null;
  hasQuote: boolean;
  hasAttachments: boolean;
  /** Filled together with the body. */
  attachments: InboxAttachment[];
  /** Display name of the staff member who sent it from here; null otherwise. */
  sentBy: string | null;
  erpDocumentId: number | null;
  erpDocumentNumber: string | null;
  /** The mail in Dutch when it was translated before (kept on the server); null otherwise. */
  translation: string | null;
  /** One Dutch line about this mail (the automatic reading); null without one. */
  summary: string | null;
}

/** An address the caller may send from: a connected mailbox's own address or one of its Gmail "send mail as" identities. */
export interface ChatSender {
  mailboxId: number;
  email: string;
  name: string | null;
}

/** A conversation of the chat an answer can go into. */
export interface ChatSubject {
  threadId: number;
  subject: string;
  lastMessageAt: string;
  mailboxId: number;
  /** Who an answer in this conversation goes to by default (our own addresses left out). */
  to: InboxAddress[];
  cc: InboxAddress[];
  /** Our address the other side wrote to in this conversation's newest mail, when it is one we can send from. */
  from: string | null;
}

export interface ChatDetail {
  chat: ChatRow;
  /** Oldest first: the newest mails of the chat (a page), or the page before `before`. */
  messages: ChatMessage[];
  /** Pass back as `before` for older mails; null when there are none. */
  olderCursor: string | null;
  /** What the ERP did with the chat's party in the time this page spans (first page: up to now); empty for an unlinked chat. */
  moments: InboxMoment[];
  /** First page only: the internal notes and follow-up tasks of the chat (its conversations and its party). */
  notes: InboxNote[];
  tasks: InboxTask[];
  /** First page only: the people on the other side seen in this chat. */
  emails: InboxAddress[];
  /** First page only, unlinked chats: what the newest sender's signature gives away and who they resemble. */
  insight: InboxInsight | null;
  linkSource: ChatLinkSource | null;
  /** The linked party's contact person as the ERP has it. */
  partyContact: string | null;
  /** False while no mailbox of this chat can send (to be connected again), or the chat is only notifications. */
  canSend: boolean;
  senders: ChatSender[];
  /** The sender an answer starts with: the address they wrote to, else the caller's own choice, else the mailbox. */
  defaultFrom: string | null;
  /** First page only: the chat's conversations, newest first (at most 20); the first is where an answer goes by default. Empty for a chat without mail. */
  subjects: ChatSubject[];
  /** Mails from the other side are shown in Dutch by themselves in this chat. */
  autoTranslate: boolean;
}

export interface ChatSendInput {
  key: ChatKey;
  /** Plain text; the server adds the signature and, for an answer, the quoted mail. */
  body: string;
  /** Answer in this conversation; null or absent starts a new one. */
  threadId?: number | null;
  /** A new conversation's subject; empty lets the server make one from the first line. */
  subject?: string | null;
  /** Absent: the conversation's default recipients, or the chat's address for a new one. */
  to?: string[];
  cc?: string[];
  /** One of the chat's `senders`; absent: the default. */
  from?: string | null;
  /** New conversation only: the mailbox to send from (absent: the sender's, else the chat's newest, else the caller's first). */
  mailboxId?: number | null;
}

export interface ChatSendResult {
  /** The chat after sending; its key can differ from the one asked (a first mail to a known relation). */
  chat: ChatRow;
  threadId: number;
  /** The mail(s) that were added, bodies loaded. */
  messages: ChatMessage[];
}

/** What "Afgehandeld" changed, to put back with "Ongedaan maken". */
export interface ChatUndo {
  threadId: number;
  state: InboxState;
  followUpOn: string | null;
}

/** Someone a new chat can start with. */
export interface ChatRecipient {
  key: ChatKey;
  name: string;
  /** The address a first mail goes to; null for a relation without one. */
  email: string | null;
  party: InboxParty | null;
  /** One short fact: the person's company, the place, "Boekhouder". */
  meta: string | null;
  /** ISO instant of the newest mail with them; null when there is none yet. */
  lastMessageAt: string | null;
}

export interface ChatSenders {
  items: ChatSender[];
  /** The address this staff member chose to send from; null = the mailbox's own. */
  preferred: string | null;
}

export interface AiSettings {
  /** The server has a key for Claude. */
  available: boolean;
  /** New incoming mail is read by itself (language, kind, one Dutch line, a proposed relation). The whole team's choice. */
  auto: boolean;
  /** Mails read today and the most that are read in a day. */
  autoToday: number;
  autoDailyMax: number;
}

export interface AiTranslated {
  text: string;
  /** Two letters, lower case: the language the text was written in (a mail) or is now in (own text). */
  language: string | null;
  truncated: boolean;
}

export interface RenderedTemplate {
  text: string;
  language: string;
  /** False when the text is the template as written (Dutch, or no AI on the server). */
  translated: boolean;
}

@Injectable({ providedIn: 'root' })
export class ChatApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  list(query: ChatListQuery = {}): Promise<ChatPage> {
    let params = new HttpParams();
    const set = (key: string, value: string | number | null | undefined): void => {
      if (value !== null && value !== undefined && value !== '') params = params.set(key, String(value));
    };
    set('scope', query.scope);
    set('filter', query.filter);
    set('kind', query.kind);
    set('mailboxId', query.mailboxId);
    set('q', query.q?.trim());
    if (query.withNotices) set('withNotices', 'true');
    set('cursor', query.cursor);
    set('limit', query.limit);
    return firstValueFrom(this.http.get<ChatPage>(api('/api/inbox/chats'), { params }));
  }

  /**
   * A chat with a page of its mails. `before` (an olderCursor) gives the page before; `through` (a mail id) makes
   * the first page reach back to that mail, for a search hit or an old link. A chat nobody wrote with yet answers
   * with an empty page, so a new chat can be opened before its first mail.
   */
  detail(key: ChatKey, options: { before?: string | null; through?: number | null; limit?: number } = {}): Promise<ChatDetail> {
    let params = new HttpParams().set('key', key);
    if (options.before) params = params.set('before', options.before);
    if (options.through) params = params.set('through', String(options.through));
    if (options.limit) params = params.set('limit', String(options.limit));
    return firstValueFrom(this.http.get<ChatDetail>(api('/api/inbox/chat'), { params }));
  }

  /** The bodies of up to 12 mails, read from the mailbox when they were not kept yet. Answers the mails whole. */
  bodies(ids: number[]): Promise<{ items: ChatMessage[] }> {
    return firstValueFrom(this.http.post<{ items: ChatMessage[] }>(api('/api/inbox/chat/bodies'), { ids }));
  }

  /** The chat a conversation belongs to, with that conversation's newest mail: old /mail/<threadId> links land here. */
  ofThread(threadId: number): Promise<{ key: ChatKey; messageId: number | null }> {
    return firstValueFrom(this.http.get<{ key: ChatKey; messageId: number | null }>(api(`/api/inbox/threads/${threadId}/chat`)));
  }

  setRead(key: ChatKey, read: boolean): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/read'), { key, read }));
  }

  /** Afgehandeld (archived: true) or back among the chats; `restore` puts the conversations' states back for an undo. */
  setArchived(key: ChatKey, archived: boolean, restore: ChatUndo[] = []): Promise<{ chat: ChatRow; undo: ChatUndo[] }> {
    return firstValueFrom(this.http.post<{ chat: ChatRow; undo: ChatUndo[] }>(api('/api/inbox/chat/archive'), { key, archived, restore }));
  }

  setStarred(key: ChatKey, starred: boolean): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/star'), { key, starred }));
  }

  /** "Herinner mij": the chat comes back as "te beantwoorden" on that day (yyyy-MM-dd); null takes the reminder away. */
  setReminder(key: ChatKey, on: string | null): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/reminder'), { key, on }));
  }

  assign(key: ChatKey, username: string | null): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/assignee'), { key, username }));
  }

  /** Links the chat's mail to a relation; answers the key the chat has from now on. */
  link(key: ChatKey, party: { type: InboxPartyType; id: number }, remember: InboxRemember): Promise<{ key: ChatKey }> {
    return firstValueFrom(this.http.post<{ key: ChatKey }>(api('/api/inbox/chat/party'), { key, ...party, remember }));
  }

  /**
   * Takes the relation off the chat's mail; answers the key of the chat that holds the newest of that mail afterwards.
   * `onlyAi` ("Klopt niet" under "Automatisch gekoppeld"): only the conversations the automatic reading linked lose
   * the relation; whatever a person or the address rules linked stays where it is.
   */
  unlink(key: ChatKey, options: { onlyAi?: boolean } = {}): Promise<{ key: ChatKey }> {
    return firstValueFrom(this.http.post<{ key: ChatKey }>(api('/api/inbox/chat/unlink'), { key, onlyAi: options.onlyAi === true }));
  }

  setAutoTranslate(key: ChatKey, on: boolean): Promise<{ autoTranslate: boolean }> {
    return firstValueFrom(this.http.post<{ autoTranslate: boolean }>(api('/api/inbox/chat/auto-translate'), { key, on }));
  }

  send(input: ChatSendInput, files: File[] = []): Promise<ChatSendResult> {
    const form = new FormData();
    form.append('payload', JSON.stringify(input));
    for (const file of files) form.append('files', file, file.name);
    return firstValueFrom(this.http.post<ChatSendResult>(api('/api/inbox/chat/messages'), form));
  }

  /** People a new chat can start with: relations, contacts and addresses seen in mail. Empty `q`: the newest chats. */
  recipients(q: string): Promise<ChatRecipient[]> {
    const params = new HttpParams().set('q', q.trim());
    return firstValueFrom(this.http.get<ChatRecipient[]>(api('/api/inbox/recipients'), { params }));
  }

  senders(): Promise<ChatSenders> {
    return firstValueFrom(this.http.get<ChatSenders>(api('/api/inbox/senders')));
  }

  setPreferredSender(email: string | null): Promise<ChatSenders> {
    return firstValueFrom(this.http.put<ChatSenders>(api('/api/inbox/senders/preferred'), { email }));
  }

  /* ------------------------------------------------------------------ Claude: the fast jobs */

  aiSettings(): Promise<AiSettings> {
    return firstValueFrom(this.http.get<AiSettings>(api('/api/inbox/ai/settings')));
  }

  setAiSettings(change: { auto: boolean }): Promise<AiSettings> {
    return firstValueFrom(this.http.put<AiSettings>(api('/api/inbox/ai/settings'), change));
  }

  /**
   * A mail in Dutch. A translation made before answers at once; a new one arrives piece by piece through `onText`
   * (the text so far) and is kept on the server.
   */
  translateMail(messageId: number, onText: (soFar: string) => void): Promise<AiTranslated> {
    return this.stream(`/api/inbox/mails/${messageId}/ai/translate/stream`, {}, onText);
  }

  /** The writer's own text in another language (two letters), before sending. `key` lets the server know whom it is for. */
  translateText(input: { text: string; to: string; key?: ChatKey | null }, onText: (soFar: string) => void): Promise<AiTranslated> {
    return this.stream('/api/inbox/ai/translate-text/stream', input, onText);
  }

  /** A template's text in a language, its blanks still in place; made once per language and kept. */
  renderTemplate(id: number, language: string): Promise<RenderedTemplate> {
    return firstValueFrom(this.http.post<RenderedTemplate>(api(`/api/inbox/templates/${id}/render`), { language }));
  }

  /**
   * One streamed answer: lines of JSON, {"t":"delta","text":"..."} for each piece, then {"t":"done","text":<all>,
   * "language":..,"truncated":..} or {"t":"error","message":".."}. A refusal before the first byte is an ordinary
   * error answer (409 with a Dutch message), thrown in the shape messageOf reads.
   */
  private async stream(path: string, body: unknown, onText: (soFar: string) => void): Promise<AiTranslated> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' };
    const login = this.auth.header();
    if (login) headers['Authorization'] = login;
    let response: Response;
    try {
      response = await fetch(api(path), { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
    } catch {
      throw new HttpErrorResponse({ status: 0, error: new Error('offline') });
    }
    if (response.status === 401) {
      this.auth.logout();
      void this.router.navigate(['/login']);
      throw new HttpErrorResponse({ status: 401 });
    }
    if (!response.ok || !response.body) {
      let error: unknown = null;
      try { error = await response.json(); } catch { /* no readable body */ }
      throw new HttpErrorResponse({ status: response.status, error });
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    let soFar = '';
    let done: AiTranslated | null = null;
    const take = (line: string): void => {
      const text = line.trim();
      if (!text) return;
      let event: { t?: string; text?: string; language?: string | null; truncated?: boolean; message?: string };
      try { event = JSON.parse(text) as typeof event; } catch { return; }
      if (event.t === 'delta' && typeof event.text === 'string') {
        soFar += event.text;
        onText(soFar);
      } else if (event.t === 'done') {
        done = { text: typeof event.text === 'string' ? event.text : soFar, language: event.language ?? null, truncated: event.truncated === true };
      } else if (event.t === 'error') {
        throw new HttpErrorResponse({ status: 409, error: { message: event.message ?? '' } });
      }
    };
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffered += decoder.decode(chunk.value, { stream: true });
      let newline = buffered.indexOf('\n');
      while (newline >= 0) {
        take(buffered.slice(0, newline));
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf('\n');
      }
    }
    take(buffered + decoder.decode());
    if (!done) throw new HttpErrorResponse({ status: 0, error: new Error('interrupted') });
    return done;
  }
}
