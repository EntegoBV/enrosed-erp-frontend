import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Auth } from '../../../core/api/auth';
import {
  ChatApi, errorCodeOf, type ChatKey, type ChatMessage, type ChatSendInput, type ChatSendResult, type OutboxItem,
} from '../../../core/api/chat-api';
import { messageOf } from '../../../core/api/errors';
import { ChatDrafts } from './chat-drafts';

/** A send as the views see it (the contract's words; an unknown server state shows as SENDING). */
export type OutboxState = 'HELD' | 'SENDING' | 'SENT' | 'FAILED' | 'MAYBE_SENT';

/** What the writing row hands over: the contract's OutboxInput without the server's defaults. */
export interface OutboxDraft {
  clientId: string;
  key: ChatKey;
  body: string;
  threadId?: number | null;
  replyToMessageId?: number | null;
  subject?: string | null;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  from?: string | null;
  mailboxId?: number | null;
  /** The Dutch text written before "Vertaal": the sent bubble can flip to it. */
  dutch?: string | null;
}

/** One send as the views see it. */
export interface OutboxEntry {
  clientId: string;
  key: ChatKey;
  state: OutboxState;
  body: string;
  subject: string | null;
  /** Local clock (ms): when it was asked, and when its hold ends (from the server's sendAt - now when it has one). */
  createdAt: number;
  holdEndsAt: number;
  /** Sent by the signed-in user: only then can it be undone, retried or dismissed. */
  mine: boolean;
  /** FAILED and may be tried again (never MAYBE_SENT). */
  retryable: boolean;
  /** Why it failed, in the server's words; null otherwise. */
  message: string | null;
  fileNames: readonly string[];
  /** The client's own copies, for undo and "Bewerken" (empty after a reload: a File cannot be stored). */
  files: readonly File[];
  /** What was asked: target, recipients, sender, reply target, Dutch. */
  input: OutboxDraft;
  /** OutboxItem.id once the server took it (capability `outbox`). */
  serverId: number | null;
}

/** What the views hear when a send settles with the server's answer: the chat merges `result` (today's mailSent). */
export interface OutboxSettled {
  clientId: string;
  asked: ChatKey;
  result: ChatSendResult;
}

/** The hold of a send (decision 7): 10 s to take it back. */
const HOLD_MS = 10_000;
/** A synchronous send may take up to 150 s (Gmail's 120 s and the server's own work); later than that it may have left. */
const SEND_LIMIT_MS = 155_000;
/** localStorage, one entry per signed-in user: the entries without their files. */
const STORE_PREFIX = 'enrosed.mail.outbox.v1.';
/** A MAYBE_SENT send is found again by its first words (normalised) in a later outgoing mail of the same chat. */
const MATCH_CHARS = 200;

/** The sentences of a round-8 server (no code yet): what they mean for a send (maps/be-api.md 6.4). */
const SENTENCES: readonly { start: string; state: 'FAILED' | 'MAYBE_SENT' | 'SENT'; retryable: boolean }[] = [
  { start: 'Versturen is mislukt; de mail is niet vertrokken', state: 'FAILED', retryable: true },
  { start: 'De koppeling met Google is verlopen', state: 'FAILED', retryable: true },
  { start: 'Gmail vroeg om even te wachten', state: 'FAILED', retryable: true },
  { start: 'Deze mailbox moet opnieuw gekoppeld worden', state: 'FAILED', retryable: true },
  { start: 'De mail is mogelijk toch vertrokken', state: 'MAYBE_SENT', retryable: false },
  { start: 'De mail is verstuurd; het gesprek verschijnt', state: 'SENT', retryable: false },
];
/** The codes of a round-9 server (be-contract 4.9) that mean the mail did not leave and may be tried again. */
const RETRY_CODES = new Set(['NOT_SENT', 'RATE_LIMITED', 'RECONNECT', 'EXPIRED']);

/**
 * Sending through an outbox (round 9, web-architecture 5.6, decision 7): the bubble is there at once with a clock,
 * "Ongedaan maken" for 10 s, then one grey tick; a failure keeps the text ("Niet verzonden · Opnieuw"); a send that may
 * have left is amber ("Mogelijk toch vertrokken") and is never sent again by itself.
 *
 * From wave 1 on this is the one way a mail leaves the web app. Two transports behind one API:
 * - legacy (here, every server today): the entry is HELD on the client for 10 s, then one ChatApi.send (never a second
 *   try by itself; it may take 150 s). The answer settles it; a failure is sorted by its `code`, else by its sentence.
 *   The entries are mirrored without files in localStorage per user: a tab closed inside the hold finds its mail again
 *   as FAILED with its text; one closed while sending finds it as MAYBE_SENT. On this transport a mail does not leave
 *   when the browser is closed during the hold: only the server outbox gives that.
 * - server (capability `outbox`, be-contract 4): web-composer adds it behind the same API (POST /outbox with the
 *   draft's clientId, cancel, retry, dismiss, the status poll, `adopt`).
 * The views draw `pending(key)` as pending bubbles with their state line, and follow `settled` (today's mailSent merge).
 */
@Injectable({ providedIn: 'root' })
export class MailOutbox {
  private readonly api = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly drafts = inject(ChatDrafts);
  private readonly list = signal<readonly OutboxEntry[]>([]);
  private readonly lastSettled = signal<OutboxSettled | null>(null);
  private readonly clock = signal(Date.now());
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private owner: string | null = null;

  readonly entries: Signal<readonly OutboxEntry[]> = this.list.asReadonly();
  /** The newest send that settled with the server's answer (a new object each time). */
  readonly settled: Signal<OutboxSettled | null> = this.lastSettled.asReadonly();
  /** A clock (ms) that moves every 250 ms while a send is held: the countdown of "Ongedaan maken · 8 s". */
  readonly now: Signal<number> = this.clock.asReadonly();
  /** Something the server does not have yet (a reload would lose it). */
  readonly open = computed(() => this.list().some((entry) => entry.serverId === null && (entry.state === 'HELD' || entry.state === 'SENDING')));

  constructor() {
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.mine(user));
    });
    effect(() => {
      const open = this.open();
      untracked(() => this.drafts.holdOutbox(open));
    });
    effect(() => {
      const held = this.list().some((entry) => entry.state === 'HELD');
      untracked(() => this.tick(held));
    });
    inject(DestroyRef).onDestroy(() => {
      for (const timer of this.timers.values()) clearTimeout(timer);
      clearInterval(this.ticker);
    });
  }

  /** The open sends of one chat, oldest first (read inside a computed: it follows `entries`). */
  pending(key: ChatKey): readonly OutboxEntry[] {
    return this.list().filter((entry) => entry.key === key);
  }

  /**
   * A send, answered at once: the bubble is drawn from the returned entry. The draft of the chat goes now (the text is
   * in the entry; undo puts it back through the writing bar's takeBack).
   */
  enqueue(draft: OutboxDraft, files: File[] = []): OutboxEntry {
    this.mine();
    const now = Date.now();
    const entry: OutboxEntry = {
      clientId: draft.clientId, key: draft.key, state: 'HELD', body: draft.body, subject: draft.subject?.trim() || null, createdAt: now,
      holdEndsAt: now + HOLD_MS, mine: true, retryable: false, message: null, fileNames: files.map((file) => file.name), files: [...files],
      input: { ...draft }, serverId: null,
    };
    this.list.update((list) => [...list.filter((other) => other.clientId !== entry.clientId), entry]);
    this.drafts.clear(draft.key);
    this.timers.set(entry.clientId, setTimeout(() => void this.fire(entry.clientId), HOLD_MS));
    this.store();
    return entry;
  }

  /** "Ongedaan maken": only while HELD and the user's own. The entry leaves; its text, subject and files come back. */
  async undo(clientId: string): Promise<OutboxEntry | null> {
    const entry = this.find(clientId);
    if (!entry || entry.state !== 'HELD' || !entry.mine) return null;
    clearTimeout(this.timers.get(clientId));
    this.timers.delete(clientId);
    this.remove(clientId);
    return entry;
  }

  /** "Opnieuw": only FAILED and retryable, with its files still at hand. */
  async retry(clientId: string): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.state !== 'FAILED' || !entry.retryable || !entry.mine || entry.files.length < entry.fileNames.length) return;
    this.patch(clientId, { state: 'SENDING', message: null, retryable: false });
    await this.fire(clientId, true);
  }

  /** "Bewerken" (FAILED) and "Wissen" (MAYBE_SENT): off the screen; the entry comes back so its text can return to the field. */
  async discard(clientId: string): Promise<OutboxEntry | null> {
    const entry = this.find(clientId);
    if (!entry || (entry.state !== 'FAILED' && entry.state !== 'MAYBE_SENT')) return null;
    this.remove(clientId);
    return entry;
  }

  /**
   * The open sends the server lists for a chat (ChatDetail.outbox, first page, capability `outbox`): a reload or another
   * device. Unknown items are added (somebody else's without undo: `mine` false); known ones take the server's state;
   * a server entry of this chat the list no longer has is done.
   */
  adopt(key: ChatKey, items: readonly OutboxItem[]): void {
    this.mine();
    const now = Date.now();
    const listed = new Set(items.map((item) => item.clientId));
    this.list.update((list) => {
      const kept = list.filter((entry) => entry.key !== key || entry.serverId === null || listed.has(entry.clientId));
      const next = [...kept];
      for (const item of items) {
        const state = viewState(item.state);
        if (state === null) continue;
        const at = next.findIndex((entry) => entry.clientId === item.clientId);
        const sendAt = Date.parse(item.sendAt);
        const fields: Partial<OutboxEntry> = {
          state, serverId: item.id, mine: item.mine, retryable: state === 'FAILED' && !!item.error?.retryable, message: item.error?.message ?? null,
        };
        if (at >= 0) {
          next[at] = { ...next[at], ...fields };
        } else {
          next.push({
            clientId: item.clientId, key, state, body: item.body, subject: item.subject || null, createdAt: Date.parse(item.createdAt) || now,
            holdEndsAt: Number.isFinite(sendAt) ? sendAt : now, mine: item.mine, retryable: !!fields.retryable, message: fields.message ?? null,
            fileNames: item.files.map((file) => file.fileName), files: [], serverId: item.id,
            input: { clientId: item.clientId, key, body: item.body, threadId: item.threadId, replyToMessageId: item.replyToMessageId },
          });
        }
      }
      return next;
    });
    this.store();
  }

  /**
   * The mails a chat read in (legacy transport): a MAYBE_SENT send of that chat whose first words stand in an outgoing
   * mail sent after it did leave; it goes (the mail is in the chat).
   */
  seen(key: ChatKey, mails: readonly ChatMessage[]): void {
    const maybe = this.list().filter((entry) => entry.key === key && entry.state === 'MAYBE_SENT');
    for (const entry of maybe) {
      const words = normalise(entry.body);
      const found = mails.some((mail) => mail.direction === 'OUT' && Date.parse(mail.sentAt) >= entry.createdAt - 60_000
        && (mail.clientId === entry.clientId || (!!words && normalise(mail.ownText ?? mail.bodyText ?? mail.snippet).startsWith(words))));
      if (found) this.remove(entry.clientId);
    }
  }

  /* ------------------------------------------------------------ the legacy transport */

  /** The hold is over: one send, never a second by itself. */
  private async fire(clientId: string, again = false): Promise<void> {
    this.timers.delete(clientId);
    const entry = this.find(clientId);
    if (!entry || (entry.state !== 'HELD' && !(again && entry.state === 'SENDING'))) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.patch(clientId, { state: 'FAILED', retryable: true, message: 'Geen verbinding; de mail is niet vertrokken.' });
      return;
    }
    this.patch(clientId, { state: 'SENDING' });
    const late = setTimeout(() => {
      if (this.find(clientId)?.state === 'SENDING') {
        this.patch(clientId, { state: 'MAYBE_SENT', retryable: false, message: 'De mail is mogelijk toch vertrokken. Kijk in Verzonden voor je opnieuw verstuurt.' });
      }
    }, SEND_LIMIT_MS);
    try {
      const result = await this.api.send(sendInput(entry.input), [...entry.files]);
      clearTimeout(late);
      this.remove(clientId);
      this.lastSettled.set({ clientId, asked: entry.key, result });
    } catch (failure: unknown) {
      clearTimeout(late);
      if (!this.find(clientId)) return;
      const outcome = sortFailure(failure);
      if (outcome.state === 'SENT') this.remove(clientId);
      else this.patch(clientId, { state: outcome.state, retryable: outcome.retryable, message: outcome.message });
    }
  }

  /* ------------------------------------------------------------ inside */

  private find(clientId: string): OutboxEntry | undefined {
    return this.list().find((entry) => entry.clientId === clientId);
  }

  private patch(clientId: string, change: Partial<OutboxEntry>): void {
    this.list.update((list) => list.map((entry) => (entry.clientId === clientId ? { ...entry, ...change } : entry)));
    this.store();
  }

  private remove(clientId: string): void {
    this.list.update((list) => list.filter((entry) => entry.clientId !== clientId));
    this.store();
  }

  private tick(held: boolean): void {
    if (held && this.ticker === undefined) {
      this.clock.set(Date.now());
      this.ticker = setInterval(() => this.clock.set(Date.now()), 250);
    } else if (!held && this.ticker !== undefined) {
      clearInterval(this.ticker);
      this.ticker = undefined;
    }
  }

  /** The entries of whoever is signed in now: another person starts with their own. */
  private mine(user: string | null = untracked(() => this.auth.user()?.username ?? null)): void {
    if (user === this.owner) return;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.owner = user;
    this.list.set(this.restore());
  }

  /** What a closed tab left: a held send did not leave (FAILED), one that was sending may have (MAYBE_SENT). */
  private restore(): OutboxEntry[] {
    if (!this.owner) return [];
    try {
      const text = localStorage.getItem(STORE_PREFIX + this.owner);
      const stored = text ? (JSON.parse(text) as Omit<OutboxEntry, 'files'>[]) : [];
      return stored.filter((entry) => entry && typeof entry.clientId === 'string' && entry.serverId === null).map((entry): OutboxEntry => {
        const files: readonly File[] = [];
        if (entry.state === 'HELD') return { ...entry, files, state: 'FAILED', retryable: !entry.fileNames.length, message: 'De app werd gesloten voor de mail vertrok; de mail is niet vertrokken.' };
        if (entry.state === 'SENDING') return { ...entry, files, state: 'MAYBE_SENT', retryable: false, message: 'De mail is mogelijk toch vertrokken. Kijk in Verzonden voor je opnieuw verstuurt.' };
        return { ...entry, files, retryable: entry.retryable && !entry.fileNames.length };
      });
    } catch {
      return [];
    }
  }

  /** The mirror on the device: the user's own legacy entries, without their files. */
  private store(): void {
    if (!this.owner) return;
    const kept = this.list().filter((entry) => entry.mine && entry.serverId === null).map((entry) => ({ ...entry, files: undefined }));
    try {
      if (kept.length) localStorage.setItem(STORE_PREFIX + this.owner, JSON.stringify(kept));
      else localStorage.removeItem(STORE_PREFIX + this.owner);
    } catch { /* storage full or blocked: the entries hold for this session */ }
  }
}

/** The old synchronous call's input from a draft (no bcc, no reply target: the round-8 server has neither). */
function sendInput(draft: OutboxDraft): ChatSendInput {
  const input: ChatSendInput = { key: draft.key, body: draft.body };
  if (draft.threadId) input.threadId = draft.threadId;
  if (draft.subject !== undefined && draft.subject !== null) input.subject = draft.subject;
  if (draft.to) input.to = draft.to;
  if (draft.cc) input.cc = draft.cc;
  if (draft.from) input.from = draft.from;
  if (draft.mailboxId) input.mailboxId = draft.mailboxId;
  return input;
}

/** A server state as the views see it; null for a state that is no longer open (CANCELLED, DISMISSED). */
function viewState(state: string): OutboxState | null {
  if (state === 'CANCELLED' || state === 'DISMISSED') return null;
  return state === 'HELD' || state === 'SENT' || state === 'FAILED' || state === 'MAYBE_SENT' ? state : 'SENDING';
}

/**
 * What a failed synchronous send means: by its code when the server gives one (be-contract 4.9), else by its sentence
 * (maps/be-api.md 6.4). No answer (the connection broke during the call) and a server error may have sent it.
 */
function sortFailure(failure: unknown): { state: 'FAILED' | 'MAYBE_SENT' | 'SENT'; retryable: boolean; message: string } {
  const status = failure instanceof HttpErrorResponse ? failure.status : (failure as { status?: number } | null)?.status ?? 0;
  const message = messageOf(failure, 'Versturen is mislukt; de mail is niet vertrokken.');
  const code = errorCodeOf(failure);
  if (code === 'SENT_NOT_STORED') return { state: 'SENT', retryable: false, message };
  if (code === 'MAYBE_SENT') return { state: 'MAYBE_SENT', retryable: false, message };
  if (code) return { state: 'FAILED', retryable: RETRY_CODES.has(code), message };
  if (status === 0 || status >= 500) {
    return { state: 'MAYBE_SENT', retryable: false, message: 'De mail is mogelijk toch vertrokken. Kijk in Verzonden voor je opnieuw verstuurt.' };
  }
  const known = SENTENCES.find((entry) => message.startsWith(entry.start));
  if (known) return { state: known.state, retryable: known.retryable, message };
  return { state: 'FAILED', retryable: false, message };
}

function normalise(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('nl').slice(0, MATCH_CHARS);
}
