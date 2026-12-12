import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from '../../../core/api/api.config';
import type { ChatFile, ChatKey, ChatListQuery, ChatPage } from '../../../core/api/chat-api';
import { MailStore } from '../mail-store';
import type { SearchIntent } from './search-intent';

/*
 * Search with files and an AI ask (UX round after round 9, 2026-12-10; Emre: "Zoeken moet beter kunnen alsook mss AI
 * toevoegen want soms willen we meteen bestanden zoeken"). The calls are new and live here, not in core/api (whose
 * files ERP pages import): GET /api/inbox/files (capability `files`), /chats with after/before (the same word) and
 * POST /api/inbox/ai/search (capability `ai-search`); plan 7.3-7.5. A server without the words never gets these calls.
 */

/** What the files search narrows to by type; mime type first, else the extension (server side). */
export type FileKind = 'PDF' | 'IMAGE' | 'DOC' | 'SHEET' | 'OTHER';

/** One file found across the chats: a chat's file plus where it stands. */
export interface FoundFile extends ChatFile {
  chatKey: ChatKey;
  chatName: string;
  fromName: string | null;
  subject: string | null;
}

export interface FilePage {
  /** Counted up to 500. */
  total: number;
  items: FoundFile[];
  nextCursor: string | null;
}

export interface FileQuery {
  /** 2+ letters, at most 5 words: in the file name, the mail's subject or its sender. */
  q?: string;
  kind?: FileKind;
  chat?: ChatKey;
  /** The sender's name or address, or the chat's name. */
  person?: string;
  direction?: 'IN' | 'OUT';
  /** yyyy-mm-dd, inclusive, Brussels days. */
  after?: string;
  before?: string;
  cursor?: string | null;
  limit?: number;
  /** Fix round: the list's own narrowing (one mailbox; a kind of relation as GET /chats' kind). */
  mailboxId?: number;
  chatKind?: string;
}

/** What Claude understood of a question in plain words: filters only; every field may be null. */
export interface AiSearchAnswer {
  words: string | null;
  files: boolean | null;
  kind: FileKind | null;
  person: string | null;
  chat: ChatKey | null;
  direction: 'IN' | 'OUT' | null;
  after: string | null;
  before: string | null;
  /** One Dutch line, at most 80 characters. */
  note: string | null;
}

const KINDS: readonly FileKind[] = ['PDF', 'IMAGE', 'DOC', 'SHEET', 'OTHER'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function params(entries: Record<string, string | number | boolean | null | undefined>): HttpParams {
  let out = new HttpParams();
  for (const [key, value] of Object.entries(entries)) {
    if (value !== null && value !== undefined && value !== '' && value !== false) out = out.set(key, String(value));
  }
  return out;
}

@Injectable({ providedIn: 'root' })
export class MailSearchApi {
  private readonly http = inject(HttpClient);

  /** Files across the chats the caller sees, newest first (capability `files`). */
  files(query: FileQuery): Promise<FilePage> {
    return firstValueFrom(this.http.get<FilePage>(api('/api/inbox/files'), {
      params: params({ ...query, q: query.q?.trim(), limit: query.limit ?? 40 }),
    }));
  }

  /**
   * GET /chats with the period and the direction that limit only its `hits` (capability `files`; direction since the
   * fix round, an older server leaves it out and the list narrows by itself); the rest as ChatApi.list sends it.
   */
  chats(query: ChatListQuery & { after?: string; before?: string; direction?: 'IN' | 'OUT' }): Promise<ChatPage> {
    return firstValueFrom(this.http.get<ChatPage>(api('/api/inbox/chats'), {
      params: params({
        scope: query.scope, filter: query.filter, kind: query.kind, mailboxId: query.mailboxId, q: query.q?.trim(),
        withNotices: query.withNotices, cursor: query.cursor, limit: query.limit, after: query.after, before: query.before, direction: query.direction,
      }),
    }));
  }

  /** The filters Claude reads in a question (capability `ai-search`); checked again here, a field that does not fit is null. */
  async ask(question: string): Promise<AiSearchAnswer> {
    const raw = await firstValueFrom(this.http.post<Partial<AiSearchAnswer> | null>(api('/api/inbox/ai/search'), { question: question.trim().slice(0, 300) }));
    const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
    const day = (value: unknown): string | null => (typeof value === 'string' && DAY.test(value) ? value : null);
    let after = day(raw?.after);
    let before = day(raw?.before);
    if (after && before && after > before) [after, before] = [before, after];
    return {
      words: text(raw?.words), files: raw?.files === true, kind: KINDS.includes(raw?.kind as FileKind) ? (raw?.kind as FileKind) : null,
      person: text(raw?.person), chat: text(raw?.chat), direction: raw?.direction === 'IN' || raw?.direction === 'OUT' ? raw.direction : null,
      after, before, note: text(raw?.note)?.slice(0, 120) ?? null,
    };
  }
}

/** A period of days (Brussels), with its chip words. */
export interface SearchPeriod {
  after: string;
  before: string;
  label: string;
}

/** The type chip that is pressed: everything, files only, or files of one kind. */
export type SearchShow = 'ALL' | 'FILES' | FileKind;

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const brussels = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today in Brussels, yyyy-mm-dd. */
export function brusselsDay(ms = Date.now()): string {
  return brussels.format(new Date(ms));
}

/** The last day of a month (yyyy-mm). */
function monthEnd(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** 'Deze maand', 'Vorige maand', a whole month ('nov 2026'), else '3/11 – 30/11' (24-hour world: days only). */
export function periodOf(after: string | null, before: string | null, today = brusselsDay()): SearchPeriod | null {
  if (!after && !before) return null;
  const from = after ?? '2000-01-01';
  const to = before ?? today;
  const month = today.slice(0, 7);
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const whole = from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7) && (to === monthEnd(to.slice(0, 7)) || to === today);
  const label = whole && from.slice(0, 7) === month ? 'Deze maand'
    : whole && from.slice(0, 7) === last ? 'Vorige maand'
      : whole ? `${MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`
        : `${after ? short(after) : '…'} – ${before ? short(before) : '…'}`;
  return { after: from, before: to, label };
}

function short(day: string): string {
  return `${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}`;
}

/** This month and last month, as periods. */
export function monthPeriod(which: 'this' | 'last', today = brusselsDay()): SearchPeriod {
  const year = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - (which === 'last' ? 1 : 0);
  const month = new Date(Date.UTC(year, m - 1, 1)).toISOString().slice(0, 7);
  return periodOf(`${month}-01`, which === 'this' ? today : monthEnd(month), today) as SearchPeriod;
}

/** A file's day for a tile: '3 nov', with the year when it is another one. */
export function fileDay(at: string, today = brusselsDay()): string {
  const day = brusselsDay(Date.parse(at));
  const words = `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${day.slice(0, 4)}`;
}

/** The kind of a file for its mark: the server's rule (mime type, else the extension) in short. */
export function fileKind(file: { mimeType: string; fileName: string }): FileKind {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = (/\.([a-z0-9]+)$/i.exec(file.fileName)?.[1] ?? '').toLowerCase();
  if (mime === 'application/pdf' || ext === 'pdf') return 'PDF';
  if (mime.startsWith('image/') || /^(jpe?g|png|gif|webp|heic)$/.test(ext)) return 'IMAGE';
  if (/spreadsheet|excel|csv/.test(mime) || /^(xlsx?|ods|csv)$/.test(ext)) return 'SHEET';
  if (/word|opendocument\.text|rtf|text\/plain/.test(mime) || /^(docx?|odt|rtf|txt)$/.test(ext)) return 'DOC';
  return 'OTHER';
}

/**
 * The state of one search of the Chats place (provided by InboxPage, read by the list and its lazy search panel):
 * the chips (type, who sent it, the period), what Claude understood (person, chat, note), and the files found.
 * The words themselves stay the place's (InboxPage.query): the field is the one place they are typed.
 */
@Injectable()
export class MailSearch {
  private readonly store = inject(MailStore);
  /** The server lists files across chats and takes a period for /chats (capability `files`). */
  readonly files = computed(() => this.store.summary()?.capabilities?.includes('files') ?? false);
  // The legacy endpoint can include matched contacts. Only offer the remote
  // action if the server explicitly supports a query without mailbox context.
  readonly ai = computed(() => !!this.store.summary()?.aiAvailable
    && !!this.store.summary()?.capabilities?.includes('ai-search-query-only'));

  readonly smart = signal<SearchIntent | null>(null);
  readonly relationship = signal<SearchIntent['chatKind']>(null);
  private manual: Pick<SearchIntent, 'show' | 'period' | 'direction'> | null = null;
  private literal = false;

  readonly show = signal<SearchShow>('ALL');
  /** Van mij (OUT) / Van hen (IN). */
  readonly direction = signal<'IN' | 'OUT' | null>(null);
  readonly period = signal<SearchPeriod | null>(null);
  /** From Claude: whose files (the sender, or the chat's name) and, when one chat matched, that chat. */
  readonly person = signal<string | null>(null);
  readonly chat = signal<ChatKey | null>(null);
  /** Claude's one line about what it understood. */
  readonly note = signal('');
  /** The words Claude put in the field; while the field still holds them the files search takes Claude's words. */
  readonly asked = signal<{ field: string; words: string } | null>(null);
  readonly asking = signal(false);
  /** The date choices (Deze maand, Vorige maand, Kies…) stand open under the chips. */
  readonly choosing = signal(false);
  /** How many files the words find (the panel's last answer; 0 before one): the list's empty line waits on it. */
  readonly fileTotal = signal(0);
  readonly fileBusy = signal(false);

  /** Anything narrows the search beyond its words. */
  readonly narrowed = computed(() => this.show() !== 'ALL' || this.direction() !== null || this.period() !== null || this.person() !== null || this.chat() !== null);
  /** Only files are wanted: the chats, Meldingen and mails step aside. */
  readonly filesOnly = computed(() => this.show() !== 'ALL');

  /** Everything back to a plain search (a cleared field, another place). */
  reset(): void {
    this.smart.set(null);
    this.manual = null;
    this.relationship.set(null);
    this.literal = false;
    this.show.set('ALL');
    this.direction.set(null);
    this.period.set(null);
    this.person.set(null);
    this.chat.set(null);
    this.note.set('');
    this.asked.set(null);
    this.choosing.set(false);
  }

  /** Restore only the filters the previous phrase supplied. Keep user edits. */
  interpret(intent: SearchIntent | null, field: string): void {
    const previous = this.smart();
    const manual = this.manual;
    if (previous && manual) {
      if (this.show() === previous.show) this.show.set(manual.show);
      if (this.period() === previous.period) this.period.set(manual.period);
      if (this.direction() === previous.direction) this.direction.set(manual.direction);
      this.asked.set(null);
      this.relationship.set(null);
    }
    this.smart.set(null);
    this.manual = null;
    if (!intent || this.literal) return;
    this.manual = { show: this.show(), period: this.period(), direction: this.direction() };
    if (this.show() === 'ALL' || (this.show() === 'FILES' && intent.show !== 'ALL')) this.show.set(intent.show);
    if (!this.period()) this.period.set(intent.period);
    if (!this.direction()) this.direction.set(intent.direction);
    this.relationship.set(intent.chatKind);
    this.asked.set({ field, words: intent.words });
    this.smart.set(intent);
  }

  useLiteral(): void {
    this.interpret(null, '');
    this.literal = true;
  }

  /** Claude's answer as chips; the words for the field come back (Claude's words, else the person, else the question). */
  apply(answer: AiSearchAnswer, question: string): string {
    this.show.set(answer.kind ?? (answer.files ? 'FILES' : 'ALL'));
    this.direction.set(answer.direction);
    this.period.set(periodOf(answer.after, answer.before));
    this.person.set(answer.person);
    this.chat.set(answer.chat);
    this.note.set(answer.note ?? '');
    this.choosing.set(false);
    const field = answer.words ?? answer.person ?? question;
    this.asked.set({ field, words: answer.words ?? '' });
    return field;
  }

  /** The files question for the words in the field (Claude's own words while the field holds what Claude put there). */
  fileQuery(field: string): FileQuery {
    const asked = this.asked();
    const q = asked && asked.field === field ? asked.words : field;
    const show = this.show();
    return {
      q: q.trim().length >= 2 ? q.trim() : undefined, kind: show === 'ALL' || show === 'FILES' ? undefined : show,
      direction: this.direction() ?? undefined, after: this.period()?.after, before: this.period()?.before,
      person: this.person() ?? undefined, chat: this.chat() ?? undefined,
    };
  }
}
