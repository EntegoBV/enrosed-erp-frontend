import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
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
  /** Display name of the colleague who handled the chat, absent on old servers. */
  handledByName?: string | null;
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
  /*
   * Round 9 (design/be-contract.md 3.7, 4.6, 5.5, 8.2, 8.5), each optional: an older server leaves them out. What kind
   * of words `preview` holds (unknown: TEXT); the newest open send of the chat; the newest change to its mails or marks;
   * pinned for the team; the scope chosen by hand for an address without a relation.
   */
  previewKind?: ChatPreviewKind;
  /** A confirmed Cc, kept apart from the direct conversation's own subject and reply target. */
  ccActivity?: { sourceKey: ChatKey; messageId: number; threadId: number; sentAt: string; email: string; subject: string } | null;
  pending?: ChatPending | null;
  changedAt?: string;
  pinned?: boolean;
  scopeRule?: ChatScope | null;
  /*
   * Capability `categories` (CONTRACT-MAIL 2): the categories the server counts this chat in, the badge's first; null
   * while the mail is not sorted. `hit`: in a sales list, the mail that asked.
   */
  tags?: string[] | null;
  hit?: { messageId: number; subject: string; from: string; sentAt: string } | null;
  /**
   * 2026-12-18, optional: an older server leaves it out. ISO instant of the newest mail from the other side among the
   * conversations of the list the row stands in; the start of time (1970-01-01T00:00:00Z) when they never wrote there.
   * Afgehandeld sends it back (seenAt).
   */
  lastInboundAt?: string | null;
}

/**
 * What Afgehandeld sends as `seenAt`: the newest mail FROM THE OTHER SIDE the screen showed, the row's `lastInboundAt`
 * and, in an open chat, its incoming mails on screen. Our own mails never count: a mail of theirs dated before our reply
 * that the sync brought in after the screen showed that reply is still unseen. null (send nothing, the mark is what the
 * server holds, as before): a row without `lastInboundAt`, from an older server.
 */
export function seenAt(row: ChatRow, mails: readonly { direction: InboxDirection; sentAt: string }[] = []): string | null {
  if (!row.lastInboundAt) return null;
  let newest = row.lastInboundAt;
  for (const mail of mails) if (mail.direction === 'IN' && Date.parse(mail.sentAt) > Date.parse(newest)) newest = mail.sentAt;
  return newest;
}

/** Round 9: what a row's `preview` holds (be-contract 3.7). Unknown: TEXT. */
export type ChatPreviewKind = 'TEXT' | 'SUMMARY' | 'FILES' | 'SUBJECT' | 'EMPTY' | 'CC';

/** Round 9: the newest open send of a chat, as its row carries it (be-contract 4.6). */
export interface ChatPending {
  id: number;
  clientId: string;
  state: OutboxItemState;
  preview: string;
  at: string;
  mine: boolean;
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
  /** Round 9, only with `withPinned` (capability `fast`): the pinned chats, oldest pin first; leave their keys out of `items`. */
  pinned?: ChatRow[];
  /** Round 9, only with the `stamp` flag: send it back to get a 204 when nothing changed (be-contract 5.2). */
  stamp?: string | null;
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
  /** Round 9 (capability `fast`): the pinned chats come along as `ChatPage.pinned` (first page of people, ALL, no q/kind/mailbox). */
  withPinned?: boolean;
  /** Capability `categories`: one category's chats, from all mail (CONTRACT-MAIL 3). */
  category?: string;
}

/** The document's own ERP mail and exact number matches, newest first. */
export interface DocumentMailPage {
  items: {
    id: number;
    direction: InboxDirection;
    sentAt: string;
    who: string | null;
    subject: string | null;
    why: string | null;
    internal?: boolean;
    erpDocumentId?: number | null;
  }[];
  more: boolean;
  /** One visible team receipt whose customer mail can be retrieved without sending again. */
  recoverableId?: number | null;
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
  /** Optional, unverified List-Unsubscribe link. Mail must ask before navigating to it. */
  unsubscribeUrl?: string | null;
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
  /*
   * Round 9 (design/be-contract.md 3.1, 4.7, 7), each optional: an older server leaves them out. Draw a bubble from
   * `ownText ?? bodyText ?? snippet`; `chain` holds the earlier mails carried inside this one (only when `chainState` is
   * SPLIT; unknown chainState: WHOLE); `subjectLine` is the bubble's bold first line (null: none).
   */
  ownText?: string | null;
  signatureText?: string | null;
  footerText?: string | null;
  chainState?: ChatChainState | null;
  chain?: ChainPart[];
  rich?: boolean;
  /** The mail has an HTML version, also when this answer left `bodyHtml` out (html=0). Absent: `bodyHtml != null`. */
  hasHtml?: boolean;
  automated?: boolean;
  ownSubject?: string | null;
  subjectLine?: string | null;
  startsThread?: boolean;
  inReplyToId?: number | null;
  /** The client id of the outbox item this mail came from; null for other mail. */
  clientId?: string | null;
  bcc?: InboxAddress[];
  /** Mails of the same Gmail conversation stand in another chat (capability `legs`): offer "Toon hele gesprek". */
  spansChats?: boolean;
  /**
   * Claude C2 (CONTRACT-MAIL): the bill this mail belongs to in the caller's Betalingen, and whether it asks for a price.
   * Both null while the server's `categories` is off; absent on an older server: then the local rules decide.
   */
  bill?: MessageBill | null;
  asksPrice?: boolean | null;
}

/** C2: a mail's bill, as its row in Betalingen. */
export interface MessageBill {
  /** The bill row's mail: open the invoice there. */
  messageId: number;
  reference: string | null;
  amount: string | null;
  reminder: boolean;
  mails: number;
  open: boolean;
  closedBy: 'DONE' | 'ERP' | null;
  doneAt: string | null;
  doneByName: string | null;
  erp: { state: 'PAID' | 'BOOKED' | 'BANK'; key: string; label: string; on: string | null } | null;
}

/** Round 9: whether earlier mails were taken out of a mail (be-contract 3.1). Unknown: WHOLE. */
export type ChatChainState = 'NONE' | 'SPLIT' | 'INTERLEAVED' | 'WHOLE';

/** Round 9: an earlier mail carried inside a mail, `index` 0 the one it answers or forwards (be-contract 3.1). */
export interface ChainPart {
  index: number;
  /** Unknown: REPLY. */
  kind: 'REPLY' | 'FORWARD';
  from: { name: string | null; email: string | null };
  sentAt: string | null;
  /** The date as the carrying mail writes it: shown when `sentAt` is null. */
  sentText: string | null;
  subject: string | null;
  text: string;
  truncated: boolean;
  /** The app has this mail: its id. */
  messageId: number | null;
  /** The chat that mail stands in now; null exactly when `messageId` is null. */
  chatKey: ChatKey | null;
  /** An older mail of the conversation already carries this part: draw nothing. */
  repeat: boolean;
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
  /** Round 9, first page only (capability `outbox`): the open sends of this chat, oldest first, `now` null (be-contract 4.6). */
  outbox?: OutboxItem[];
  /** Round 9, only with the `stamp` flag: send it back to get a 204 when nothing changed (be-contract 5.2). */
  stamp?: string | null;
}

/** Round 9: what `ChatApi.detail` can ask besides the page (be-contract 5.1). */
export interface ChatDetailOptions {
  /** Bound the HTTP read itself so a stalled request releases its network slot. */
  timeoutMs?: number;
  before?: string | null;
  through?: number | null;
  limit?: number;
  /** How many of the page's newest stored bodies come along (0..100; the server's default 12). */
  bodies?: number;
  /** false: no `bodyHtml` in this answer (`hasHtml` says whether it exists). */
  html?: boolean;
  /** true: a shell whose body is stored lists its attachments too. */
  files?: boolean;
  /** Only the mails of this conversation ("Toon alleen dit onderwerp"). */
  thread?: number | null;
}

export interface ChatSendInput {
  key: ChatKey;
  /** Plain text; the server adds the signature and, for an answer, the quoted mail. */
  body: string;
  /** Language of the outgoing words, when known. The server chooses a fallback. */
  mailLanguage?: string | null;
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

export interface ChatArchived {
  chat: ChatRow;
  undo: ChatUndo[];
  /** Also identifies the previous mark when no conversation changed state. Absent on older servers. */
  undoToken?: string | null;
}

/* ------------------------------------------------------------------ round 9: sending with a hold (be-contract 4) */

/** The states of a send on the server. Unknown: show as SENDING. (The client's view of a send: MailOutbox's OutboxState.) */
export type OutboxItemState = 'HELD' | 'SENDING' | 'SENT' | 'FAILED' | 'MAYBE_SENT' | 'CANCELLED' | 'DISMISSED';

/** What POST /outbox takes as its `payload` part (capability `outbox`; `forwardOfMessageId` needs `forward`). */
export interface OutboxInput {
  /** 8..64 of A-Z a-z 0-9 . _ : -, made by the client and kept with the draft before the first try. */
  clientId: string;
  key: ChatKey;
  body: string;
  mailLanguage?: string | null;
  threadId?: number | null;
  replyToMessageId?: number | null;
  subject?: string | null;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  from?: string | null;
  mailboxId?: number | null;
  /** 0..30; the server's default 10. */
  holdSeconds?: number;
  quote?: boolean;
  signature?: 'FULL' | 'NAME' | 'NONE' | 'AUTO';
  /** The Dutch text written before "Vertaal": kept with the sent mail as its `translation`. */
  dutch?: string | null;
  forwardOfMessageId?: number | null;
  forwardFiles?: boolean;
  allowDuplicate?: boolean;
}

/** One send on the server. */
export interface OutboxItem {
  id: number;
  clientId: string;
  chatKey: ChatKey;
  threadId: number | null;
  replyToMessageId: number | null;
  forwardOfMessageId: number | null;
  state: OutboxItemState;
  createdAt: string;
  /** When the hold ends, on the server's clock: count down with `sendAt - now`, never with the device's clock. */
  sendAt: string;
  /** The server's clock when this answer was made; null inside ChatDetail.outbox. */
  now: string | null;
  mailboxId: number;
  from: { name: string | null; email: string };
  to: InboxAddress[];
  cc: InboxAddress[];
  bcc: InboxAddress[];
  subject: string;
  body: string;
  mailLanguage?: string | null;
  quote: boolean;
  signature: 'FULL' | 'NAME' | 'NONE';
  files: { id: number; fileName: string; mimeType: string; sizeBytes: number }[];
  sentBy: string;
  /** The caller sent it: only then may the caller cancel, retry or dismiss. */
  mine: boolean;
  messageId: number | null;
  sentAt: string | null;
  error: { code: string; message: string; retryable: boolean } | null;
}

export interface OutboxAnswer {
  item: OutboxItem;
  chat: ChatRow | null;
  /** This clientId was sent before: `item` is that first item as it stands now; nothing new was stored. */
  repeated: boolean;
}

export interface OutboxStatus {
  item: OutboxItem;
  /** The stored mail once the item is SENT and stored, else null. */
  message: ChatMessage | null;
  chat: ChatRow | null;
}

/** What an answer to one particular mail starts with (be-contract 4.8). */
export interface ReplyDefaults {
  messageId: number;
  threadId: number;
  mailboxId: number;
  subject: string;
  to: InboxAddress[];
  cc: InboxAddress[];
  /** Our address that mail was written to, when the mailbox can send as it; else null (use defaultFrom). */
  from: string | null;
  quote: { from: InboxAddress; sentAt: string; excerpt: string };
}

/** Round 9 (capability `fast`): one real file of a chat's mails (be-contract 6.4). */
export interface ChatFile {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  thumb: boolean;
  messageId: number;
  threadId: number;
  at: string;
  direction: InboxDirection;
}

/** Round 9 (capability `fast`): a mail found inside one chat (be-contract 8.3). */
export interface ChatSearchHit {
  messageId: number;
  threadId: number;
  sentAt: string;
  direction: InboxDirection;
  excerpt: string;
}

/** Round 9 (capability `legs`): one mail of a Gmail conversation across its chats, as a shell (be-contract 7). */
export interface WholeThreadItem {
  chatKey: ChatKey;
  chatName: string;
  message: ChatMessage;
}

/**
 * Round 9: the machine code of a refusal (`{status, code, message}`, be-contract 9); null when the server gave none
 * (decide on the sentence then, as round 8 did).
 */
export function errorCodeOf(failure: unknown): string | null {
  const body = (failure as { error?: unknown } | null | undefined)?.error;
  const code = body && typeof body === 'object' ? (body as { code?: unknown }).code : null;
  return typeof code === 'string' && code ? code : null;
}

/** Someone a new chat can start with. */
export interface ChatRecipient {
  key: ChatKey;
  source?: 'THREAD' | 'RELATED' | 'ERP' | 'SENT' | 'RECENT';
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
  /** A streamed answer (C5): its Dutch reading, null when it is Dutch itself. */
  dutch?: string | null;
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

  /**
   * The chats. Round 9 (capability `fast`): with `stamp` (the last `ChatPage.stamp`, '' for the first call) a 204
   * answers null: nothing changed since that stamp.
   */
  list(query?: ChatListQuery): Promise<ChatPage>;
  list(query: ChatListQuery & { stamp: string | null }): Promise<ChatPage | null>;
  list(query: ChatListQuery & { stamp?: string | null } = {}): Promise<ChatPage | null> {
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
    if (query.withPinned) set('withPinned', 'true');
    set('category', query.category);
    if (query.stamp !== undefined && query.stamp !== null) params = params.set('stamp', query.stamp);
    return firstValueFrom(this.http.get<ChatPage | null>(api('/api/inbox/chats'), { params }));
  }

  /**
   * A chat with a page of its mails. `before` (an olderCursor) gives the page before; `through` (a mail id) makes
   * the first page reach back to that mail, for a search hit or an old link. A chat nobody wrote with yet answers
   * with an empty page, so a new chat can be opened before its first mail.
   */
  detail(key: ChatKey, options?: ChatDetailOptions): Promise<ChatDetail>;
  /** Round 9 (capability `fast`): with `stamp` (the last `ChatDetail.stamp`, '' for the first call) a 204 answers null. */
  detail(key: ChatKey, options: ChatDetailOptions & { stamp: string | null }): Promise<ChatDetail | null>;
  detail(key: ChatKey, options: ChatDetailOptions & { stamp?: string | null } = {}): Promise<ChatDetail | null> {
    let params = new HttpParams().set('key', key);
    if (options.before) params = params.set('before', options.before);
    if (options.through) params = params.set('through', String(options.through));
    if (options.limit) params = params.set('limit', String(options.limit));
    if (options.bodies !== undefined) params = params.set('bodies', String(options.bodies));
    if (options.html === false) params = params.set('html', '0');
    if (options.files) params = params.set('files', '1');
    if (options.thread) params = params.set('thread', String(options.thread));
    if (options.stamp !== undefined && options.stamp !== null) params = params.set('stamp', options.stamp);
    return firstValueFrom(this.http.get<ChatDetail | null>(api('/api/inbox/chat'), { params, timeout: options.timeoutMs ?? 12000 }));
  }

  /**
   * The bodies of up to 12 mails, read from the mailbox when they were not kept yet. Answers the mails whole. Round 9
   * (capability `fast`): `html: false` leaves `bodyHtml` out (`hasHtml` says whether there is one).
   */
  bodies(ids: number[], options: { html?: boolean } = {}): Promise<{ items: ChatMessage[] }> {
    const params = options.html === false ? new HttpParams().set('html', '0') : new HttpParams();
    return firstValueFrom(this.http.post<{ items: ChatMessage[] }>(api('/api/inbox/chat/bodies'), { ids }, { params }));
  }

  /** The chat a conversation belongs to, with that conversation's newest mail: old /mail/<threadId> links land here. */
  ofThread(threadId: number): Promise<{ key: ChatKey; messageId: number | null }> {
    return firstValueFrom(this.http.get<{ key: ChatKey; messageId: number | null }>(api(`/api/inbox/threads/${threadId}/chat`)));
  }

  ofMail(id: number): Promise<{ key: ChatKey; messageId: number }> {
    return firstValueFrom(this.http.get<{ key: ChatKey; messageId: number }>(api(`/api/inbox/mails/${id}/chat`), { timeout: 12000 }));
  }

  salesMails(id: number): Promise<DocumentMailPage> {
    return firstValueFrom(this.http.get<DocumentMailPage>(api(`/api/inbox/documents/SALES/${id}/mails`), { timeout: 12000 }));
  }

  restoreSalesMail(id: number, receipt: number): Promise<{ messageId: number }> {
    return firstValueFrom(this.http.post<{ messageId: number }>(
      api(`/api/inbox/documents/SALES/${id}/mails/${receipt}/restore`), {}, { timeout: 45000 }));
  }

  /** handled: the read that goes with Afgehandeld; the server then leaves any mail that came in after the mark unread. */
  setRead(key: ChatKey, read: boolean, handled = false, undoToken?: string | null): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/read'), handled ? { key, read, handled, undoToken } : { key, read }));
  }

  /**
   * Afgehandeld (archived: true) or back among the chats; `restore` puts the conversations' states back for an undo.
   * `seenAt` (see seenAt()): the newest mail from the other side the screen showed, as the server sent it. The mark is
   * then never later, so a mail synced just before the click that the screen did not show yet brings the chat back at
   * once and stays unread.
   */
  setArchived(key: ChatKey, archived: boolean, options: { seenAt?: string | null; restore?: ChatArchived } = {}): Promise<ChatArchived> {
    const body = archived ? { key, archived, seenAt: options.seenAt ?? undefined }
      : { key, archived, restore: options.restore?.undo, undoToken: options.restore?.undoToken };
    return firstValueFrom(this.http.post<ChatArchived>(api('/api/inbox/chat/archive'), body));
  }

  setStarred(key: ChatKey, starred: boolean): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/star'), { key, starred }));
  }

  /**
   * "Herinner mij": the chat comes back as "te beantwoorden" on that day (yyyy-MM-dd); null takes the reminder away.
   * Round 9 (capability `fast`, decision 14): `reopen` with `on` null brings the chat back to "Te beantwoorden".
   */
  setReminder(key: ChatKey, on: string | null, options: { reopen?: boolean } = {}): Promise<ChatRow> {
    const body: Record<string, unknown> = { key, on };
    if (on === null && options.reopen) body['reopen'] = true;
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/reminder'), body));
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

  /* ---------------------------------------------------------------- round 9: the outbox (capability `outbox`) */

  /**
   * A send with a hold: stored at once, sent when the hold is over (default 10 s). A network error or a timeout: the
   * same call again with the same clientId is safe (`repeated` then says so). 409 refusals carry a `code` (be-contract 4.9).
   */
  outboxSend(input: OutboxInput, files: File[] = []): Promise<OutboxAnswer> {
    const form = new FormData();
    form.append('payload', JSON.stringify(input));
    for (const file of files) form.append('files', file, file.name);
    return firstValueFrom(this.http.post<OutboxAnswer>(api('/api/inbox/outbox'), form));
  }

  /** The open sends of the mailboxes the caller sees; `mine` only the caller's; `clientId` that one send in any state (0 or 1). */
  outboxList(options: { mine?: boolean; clientId?: string } = {}): Promise<{ items: OutboxItem[]; now: string }> {
    let params = new HttpParams();
    if (options.mine) params = params.set('mine', 'true');
    if (options.clientId) params = params.set('clientId', options.clientId);
    return firstValueFrom(this.http.get<{ items: OutboxItem[]; now: string }>(api('/api/inbox/outbox'), { params }));
  }

  outboxGet(id: number): Promise<OutboxStatus> {
    return firstValueFrom(this.http.get<OutboxStatus>(api(`/api/inbox/outbox/${id}`)));
  }

  /** Undo, only while HELD: 409 TOO_LATE (with `item`) once it is on its way. */
  outboxCancel(id: number): Promise<OutboxItem> {
    return firstValueFrom(this.http.post<OutboxItem>(api(`/api/inbox/outbox/${id}/cancel`), null));
  }

  /** Only FAILED with error.retryable: the same item goes again (no second mail can come of it). Never MAYBE_SENT. */
  outboxRetry(id: number): Promise<OutboxItem> {
    return firstValueFrom(this.http.post<OutboxItem>(api(`/api/inbox/outbox/${id}/retry`), null));
  }

  /** FAILED or MAYBE_SENT off the screen; the answer still carries `body`. */
  outboxDismiss(id: number): Promise<OutboxItem> {
    return firstValueFrom(this.http.delete<OutboxItem>(api(`/api/inbox/outbox/${id}`)));
  }

  /** What an answer to this one mail starts with: its recipients, sender and subject (be-contract 4.8). */
  replyDefaults(messageId: number): Promise<ReplyDefaults> {
    return firstValueFrom(this.http.get<ReplyDefaults>(api(`/api/inbox/mails/${messageId}/reply-defaults`)));
  }

  /* ---------------------------------------------------------------- round 9: fast, legs */

  /** Every real file of a chat's stored mails, newest first (capability `fast`). */
  chatFiles(key: ChatKey, options: { before?: string | null; limit?: number } = {}): Promise<{ items: ChatFile[]; nextCursor: string | null }> {
    let params = new HttpParams().set('key', key);
    if (options.before) params = params.set('before', options.before);
    if (options.limit) params = params.set('limit', String(options.limit));
    return firstValueFrom(this.http.get<{ items: ChatFile[]; nextCursor: string | null }>(api('/api/inbox/chat/files'), { params }));
  }

  /** Search inside one chat (capability `fast`): 2 characters or more; jump to a hit with detail(key, { through }). */
  chatSearch(key: ChatKey, q: string, limit?: number): Promise<{ total: number; hits: ChatSearchHit[] }> {
    let params = new HttpParams().set('key', key).set('q', q.trim());
    if (limit) params = params.set('limit', String(limit));
    return firstValueFrom(this.http.get<{ total: number; hits: ChatSearchHit[] }>(api('/api/inbox/chat/search'), { params }));
  }

  /** Vastmaken for the team (capability `fast`): at most three; a fourth answers 409 PIN_LIMIT. */
  setPinned(key: ChatKey, pinned: boolean): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/pin'), { key, pinned }));
  }

  /** "Naar Meldingen" / "Dit is een persoon" for an address without a relation; null lets the server judge again (capability `fast`). */
  setScope(key: ChatKey, scope: ChatScope | null): Promise<ChatRow> {
    return firstValueFrom(this.http.post<ChatRow>(api('/api/inbox/chat/scope'), { key, scope }));
  }

  /** Every mail of the Gmail conversation a conversation belongs to, across its chats, as shells (capability `legs`). */
  wholeThread(threadId: number): Promise<{ items: WholeThreadItem[] }> {
    return firstValueFrom(this.http.get<{ items: WholeThreadItem[] }>(api(`/api/inbox/threads/${threadId}/whole`)));
  }

  /** People a new chat can start with: relations, contacts and addresses seen in mail. Empty `q`: the newest chats. */
  recipients(q: string, byAddress = false, threadId?: number, to?: string): Promise<ChatRecipient[]> {
    let params = new HttpParams().set('q', q.trim());
    if (byAddress) params = params.set('addresses', 'true');
    if (byAddress && threadId != null) params = params.set('threadId', threadId);
    if (byAddress && to) params = params.set('to', to);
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
   * error answer (409 with a Dutch message), thrown in the shape messageOf reads. `signal` stops it (Claude's Stop).
   */
  async stream(path: string, body: unknown, onText: (soFar: string) => void, signal?: AbortSignal): Promise<AiTranslated> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' };
    const login = this.auth.header();
    if (login) headers['Authorization'] = login;
    let response: Response;
    try {
      response = await fetch(api(path), { method: 'POST', headers, body: JSON.stringify(body ?? {}), signal, redirect: 'error' });
    } catch {
      throw new HttpErrorResponse({ status: 0, error: new Error('offline') });
    }
    if (response.status === 401) {
      this.auth.endSession(login);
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
      let event: { t?: string; text?: string; language?: string | null; truncated?: boolean; message?: string; dutch?: string | null };
      try { event = JSON.parse(text) as typeof event; } catch { return; }
      if (event.t === 'delta' && typeof event.text === 'string') {
        soFar += event.text;
        onText(soFar);
      } else if (event.t === 'done') {
        done = { text: typeof event.text === 'string' ? event.text : soFar, language: event.language ?? null, truncated: event.truncated === true,
          dutch: typeof event.dutch === 'string' ? event.dutch : null };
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
