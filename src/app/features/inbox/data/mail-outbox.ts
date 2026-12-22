import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Auth } from '../../../core/api/auth';
import {
  ChatApi, errorCodeOf, parseChatKey, type ChatKey, type ChatMessage, type ChatSendInput, type ChatSendResult, type OutboxInput, type OutboxItem,
} from '../../../core/api/chat-api';
import { messageOf } from '../../../core/api/errors';
import { Ui, escapeHtml } from '../../../shared/ui';
import { MailStore } from '../mail-store';
import { ChatDrafts, newClientId, type ChatDraft } from './chat-drafts';

/** A send as the views see it (the contract's words; an unknown server state shows as SENDING). */
export type OutboxState = 'HELD' | 'SENDING' | 'SENT' | 'FAILED' | 'MAYBE_SENT';

/** What the writing row hands over: the contract's OutboxInput without the server's defaults. */
export interface OutboxDraft {
  clientId: string;
  key: ChatKey;
  body: string;
  mailLanguage?: string | null;
  /** Existing send adopted after a reload. New drafts use the server's default FULL. */
  signature?: OutboxItem['signature'];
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
  /**
   * Doorsturen (4.15, capability `forward`): the mail passed on under the text (a forward is always a new conversation;
   * its files go along). Only the server's outbox carries it.
   */
  forwardOfMessageId?: number | null;
  /** The forwarded mail as the bubble names it while it is on its way ("Bestelling Valentijn"); never posted. */
  forwardSubject?: string | null;
  /** The bar as it stood at Versturen, without its text: an undo and "Bewerken" bring it back in any bar; never posted. */
  bar?: ChatDraft;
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
  /** The chat the send is drawn in now (it follows a chat that moved: `move`). */
  asked: ChatKey;
  /** The chat it was asked in (`input.key`): another one when the chat moved meanwhile. */
  origin: ChatKey;
  result: ChatSendResult;
}

/**
 * A send that came back to the writer before anything was stored, or that was taken back late (round 9): the entry is
 * off the screen and its text belongs in the writing bar again. `code` is the server's (be-contract 4.9), or the
 * client's own `CANCELLED` (an undo that reached the server late); `details`: the recipients need a look (the bar opens
 * its details).
 */
export interface OutboxReturn {
  entry: OutboxEntry;
  code: string | null;
  message: string;
  details: boolean;
}

/** Which way a send goes: the server's outbox (capability `outbox`) or the synchronous round-8 call. */
type Transport = 'server' | 'legacy';
/** An entry as it is mirrored on the device: without its files, with its transport and the tab that holds it. */
type StoredEntry = Omit<OutboxEntry, 'files'> & { via?: Transport; tab?: string };

/** The hold of a send (decision 7): 10 s to take it back. */
const HOLD_MS = 10_000;
/** A synchronous send may take up to 150 s (Gmail's 120 s and the server's own work); later than that it may have left. */
const SEND_LIMIT_MS = 155_000;
/** Server outbox: the status is asked every 2 s from 1 s after the hold, for at most 150 s (be-contract 4.4). */
const POLL_MS = 2_000;
const POLL_AFTER_MS = 1_000;
const POLL_LIMIT_MS = 150_000;
/** Server outbox: a POST without an answer is tried again with the same clientId, waiting a little longer each time. */
const REPOST_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
/** A SENT item whose mail is not in the chat yet keeps its tick this long at most (the next refresh brings the mail). */
const SENT_KEEP_MS = 120_000;
/** localStorage, one entry per signed-in user: the entries without their files. */
const STORE_PREFIX = 'enrosed.mail.outbox.v1.';
/**
 * Web Locks: a tab holds a lock of its own from its first send on the device until the page goes (the browser lets go
 * of it then), so a stored send whose tab's lock is free was left by a closed tab. One tab at a time claims what closed
 * tabs left (a lock per user).
 */
const TAB_LOCK = 'enrosed.mail.outbox.tab.';
const CLAIM_LOCK = 'enrosed.mail.outbox.claim.';
/** A tab that closed is claimed from after this long: a tab that reloads takes its own sends back first. */
const CLAIM_AFTER_MS = 2_500;
/** A MAYBE_SENT send is found again by its first words (normalised) in a later outgoing mail of the same chat. */
const MATCH_CHARS = 200;
const MAYBE_WORDS = 'De mail is mogelijk toch vertrokken. Kijk in Verzonden voor je opnieuw verstuurt.';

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
/** Refusals that need a look at the recipients: the writing bar opens its details. */
const DETAIL_CODES = new Set(['ADDRESS_INVALID', 'NO_RECIPIENT', 'TOO_MANY_RECIPIENTS', 'SENDER_NOT_ALLOWED', 'MAILBOX_GONE']);

/**
 * Sending through an outbox (round 9, web-architecture 5.6, decision 7): the bubble is there at once with a clock,
 * "Ongedaan maken" for 10 s, then one grey tick; a failure keeps the text ("Niet verzonden · Opnieuw"); a send that may
 * have left is amber ("Mogelijk toch vertrokken") and is never sent again by itself.
 *
 * This is the one way a mail leaves the web app. Two transports behind one API, chosen per send:
 * - server (capability `outbox`, be-contract 4): `POST /outbox` with the draft's clientId at once; the server holds the
 *   mail and sends it when the hold is over, also when this tab is gone. The countdown follows the server's clock
 *   (`sendAt - now`). A POST without an answer is repeated with the same clientId (no second mail can come of it). A
 *   refusal (409 before anything was stored) takes the entry away and gives the text back (`returned`); DUPLICATE asks
 *   "Toch versturen?"; OUTBOX_OFF goes the legacy way. Undo is `cancel` (TOO_LATE: it is on its way, the entry stays);
 *   from 1 s after the hold the status is asked every 2 s, for at most 150 s, until SENT, FAILED or MAYBE_SENT. Retry
 *   and dismiss are the server's calls. `adopt` takes the chat's own list of open items (a reload, another device).
 * - legacy (a round-8 server, or the switch off): the entry is HELD on the client for 10 s, then one ChatApi.send
 *   (never a second try by itself; it may take 150 s). The answer settles it; a failure is sorted by its `code`, else by
 *   its sentence. On this transport a mail does not leave when the browser is closed during the hold.
 * Every entry of the user's own is mirrored without its files in localStorage, marked with the tab that holds it: what
 * a closed tab left is claimed by the next tab (a legacy hold comes back as FAILED with its text, a legacy send that was
 * under way as MAYBE_SENT; a server entry asks the server how it stands). A send another open tab holds stays that
 * tab's: it is never shown here as failed, so it cannot be sent twice (Web Locks tell an open tab from a closed one).
 * The views draw `pending(key)` as pending bubbles with their state line, and follow `settled` (today's mailSent merge).
 * A send that comes back to its writer is told by the writing bar that shows its chat (`showing`), else here, with
 * "Openen"; its text waits in that chat's draft, above what was written there meanwhile.
 */
@Injectable({ providedIn: 'root' })
export class MailOutbox {
  private readonly api = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly drafts = inject(ChatDrafts);
  private readonly store = inject(MailStore);
  private readonly ui = inject(Ui);
  private readonly list = signal<readonly OutboxEntry[]>([]);
  /** Sends whose undo waits for the server's answer: off the screen at once (shown again when it was too late). */
  private readonly hiding = signal<ReadonlySet<string>>(new Set<string>());
  private readonly lastSettled = signal<OutboxSettled | null>(null);
  private readonly lastReturn = signal<OutboxReturn | null>(null);
  private readonly clock = signal(Date.now());
  /** One timer per entry: the legacy hold, the next status ask, a repeated POST, the end of a SENT tick. */
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly via = new Map<string, Transport>();
  /** Server: the POST of an entry while it waits for its answer (undo waits for it). */
  private readonly posting = new Map<string, Promise<void>>();
  /** Server: when the status asks of an entry began (they stop 150 s later). */
  private readonly pollSince = new Map<string, number>();
  /** Server: an undo that came while the POST had no answer yet: cancelled as soon as the server names the item. */
  private readonly cancelWanted = new Set<string>();
  /** Server: a POST of this entry got no answer (a network error): the server may hold it all the same. */
  private readonly unsure = new Set<string>();
  private ticker: ReturnType<typeof setInterval> | undefined;
  private owner: string | null = null;
  /** This tab (this page's outbox): the mark on the sends it mirrors on the device. */
  private readonly tab = newClientId();
  /** This tab's own lock: asked for at its first mirrored send, held while the page lives (true once held). */
  private tabLock: Promise<boolean> | null = null;
  private releaseTab: (() => void) | null = null;
  /** Other open tabs with sends on the device: when one closes, what it left is claimed here. */
  private readonly watched = new Map<string, AbortController>();
  /** The chat each writing bar shows (a send of it that comes back is told there), and the names chats were shown with. */
  private readonly bars = new Map<object, ChatKey>();
  private readonly names = new Map<ChatKey, string>();

  readonly entries: Signal<readonly OutboxEntry[]> = computed(() => {
    const hidden = this.hiding();
    const list = this.list();
    return hidden.size ? list.filter((entry) => !hidden.has(entry.clientId)) : list;
  });
  /** The newest send that settled with the server's answer (a new object each time). */
  readonly settled: Signal<OutboxSettled | null> = this.lastSettled.asReadonly();
  /** The newest send that came back to the writer (a refusal, a late undo): its text goes back into the bar. */
  readonly returned: Signal<OutboxReturn | null> = this.lastReturn.asReadonly();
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
    const view = typeof window === 'undefined' ? null : window;
    /* Back online: a server send that waits for its POST's answer is tried again at once. */
    const online = (): void => {
      for (const entry of untracked(() => this.list())) {
        if (this.via.get(entry.clientId) === 'server' && entry.serverId === null && !this.posting.has(entry.clientId)) this.later(entry.clientId, 0, () => this.post(entry.clientId));
      }
    };
    /* This tab is looked at again: a tab closed meanwhile may have left sends on the device. */
    const seen = (): void => {
      if (document.visibilityState === 'visible') void this.claim();
    };
    /* Another tab changed the mirror: its sends are its own; when it closes, what it left comes here. */
    const stored = (event: StorageEvent): void => {
      if (this.owner && event.key === STORE_PREFIX + this.owner) this.watchStored();
    };
    view?.addEventListener('online', online);
    view?.addEventListener('storage', stored);
    view?.document.addEventListener('visibilitychange', seen);
    inject(DestroyRef).onDestroy(() => {
      for (const timer of this.timers.values()) clearTimeout(timer);
      clearInterval(this.ticker);
      for (const stop of this.watched.values()) stop.abort();
      this.releaseTab?.();
      view?.removeEventListener('online', online);
      view?.removeEventListener('storage', stored);
      view?.document.removeEventListener('visibilitychange', seen);
    });
  }

  /**
   * The writing bar tells which chat it shows (null when it goes): a send of that chat that comes back (a refusal, a
   * late undo) is told in that bar, its text back in the field; one of a chat no bar shows is told here, with "Openen".
   */
  showing(bar: object, chat: { key: ChatKey; name?: string | null } | null): void {
    if (!chat) {
      this.bars.delete(bar);
      return;
    }
    this.bars.set(bar, chat.key);
    if (chat.name?.trim()) this.names.set(chat.key, chat.name.trim());
  }

  /** The open sends of one chat, oldest first (read inside a computed: it follows `entries`). */
  pending(key: ChatKey): readonly OutboxEntry[] {
    return this.entries().filter((entry) => entry.key === key);
  }

  /**
   * A chat goes on under another key (linked, unlinked, its mail moved): its open sends are drawn there from now on, so
   * a held, failed or doubtful send stays in sight in the chat that moved (and on its row). What was asked does not
   * change: the send goes as it was asked (`input`), the server's item keeps its own chat.
   */
  move(from: ChatKey, to: ChatKey): void {
    if (from === to || !untracked(() => this.list()).some((entry) => entry.key === from)) return;
    this.list.update((list) => list.map((entry) => (entry.key === from ? { ...entry, key: to } : entry)));
    const name = this.names.get(from);
    if (name && !this.names.has(to)) this.names.set(to, name);
    this.mirror();
  }

  /**
   * A send, answered at once: the bubble is drawn from the returned entry. The draft of the chat goes now (the text is
   * in the entry; undo puts it back through the writing bar's takeBack). Through the server's outbox when the server
   * has one (capability `outbox`), else held here for 10 s.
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
    /* The countdown starts from this moment, not from the clock's last tick (else it reads 11 s for a moment). */
    this.clock.set(now);
    this.drafts.clear(draft.key);
    const server = untracked(() => this.store.can('outbox'));
    this.via.set(entry.clientId, server ? 'server' : 'legacy');
    if (server) void this.post(entry.clientId);
    else this.later(entry.clientId, HOLD_MS, () => this.fire(entry.clientId));
    this.mirror();
    return entry;
  }

  /**
   * "Ongedaan maken": only while HELD and the user's own. The entry leaves; its text, subject and files come back (the
   * caller puts them in the bar). Server: the item is cancelled first; null when it was too late (it is on its way: the
   * entry stays, without its undo) or the server could not be asked.
   */
  async undo(clientId: string): Promise<OutboxEntry | null> {
    const entry = this.find(clientId);
    if (!entry || entry.state !== 'HELD' || !entry.mine) return null;
    if (this.via.get(clientId) !== 'server') {
      this.stopTimer(clientId);
      this.remove(clientId);
      return entry;
    }
    /* The bubble goes at once (the press is answered in the same frame); its text comes back with the server's yes. */
    this.hide(clientId, true);
    const back = await this.undoServer(entry);
    if (this.find(clientId) && !this.cancelWanted.has(clientId)) {
      /* Too late (it is on its way) or not reached: the bubble is back with its clock, and says why. */
      this.hide(clientId, false);
      if (this.find(clientId)?.state !== 'HELD') this.ui.toast('Te laat om ongedaan te maken: de mail is onderweg.');
    }
    return back;
  }

  /** The server's side of an undo: wait for the POST's answer when it has none yet, then cancel the item. */
  private async undoServer(entry: OutboxEntry): Promise<OutboxEntry | null> {
    const clientId = entry.clientId;
    if (entry.serverId === null) {
      /* The POST has no answer yet: wait for it (normally a moment), at most until the hold would be over. */
      const waiting = this.posting.get(clientId);
      if (waiting) await Promise.race([waiting, sleep(Math.max(0, entry.holdEndsAt - Date.now()) + 2_000)]);
    }
    const now = this.find(clientId);
    if (!now) return null;
    if (now.serverId === null) {
      if (this.unsure.has(clientId) || this.posting.has(clientId)) {
        /* No answer yet: the server may have it. It is cancelled once the server names it, and the text then comes back. */
        this.cancelWanted.add(clientId);
        return null;
      }
      /* The server refused it or it waits for "Toch versturen?": nothing was stored, so it simply goes. */
      this.stopTimer(clientId);
      this.remove(clientId);
      return now;
    }
    return this.cancel(now);
  }

  /** "Opnieuw": only FAILED and retryable. Legacy: with its files still at hand. */
  async retry(clientId: string): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.state !== 'FAILED' || !entry.retryable || !entry.mine) return;
    if (this.via.get(clientId) === 'server' && entry.serverId !== null) {
      this.patch(clientId, { state: 'SENDING', message: null, retryable: false });
      try {
        this.accept(clientId, await this.api.outboxRetry(entry.serverId));
      } catch (failure: unknown) {
        if (!this.find(clientId)) return;
        const code = errorCodeOf(failure);
        /* NOT_RETRYABLE: as it stands now (it may have changed on another device); anything else: try again later. */
        this.patch(clientId, { state: 'FAILED', retryable: code !== 'NOT_RETRYABLE' && code !== 'NOT_YOURS', message: messageOf(failure, entry.message ?? '') || entry.message });
        if (code === 'NOT_RETRYABLE') void this.ask(clientId);
      }
      return;
    }
    if (this.via.get(clientId) === 'server' && entry.serverId === null) {
      /* Refused or never taken: a new POST with the same clientId (nothing was stored under it). */
      if (entry.files.length < entry.fileNames.length) return;
      this.patch(clientId, { state: 'HELD', message: null, retryable: false, holdEndsAt: Date.now() + HOLD_MS });
      void this.post(clientId);
      return;
    }
    if (entry.files.length < entry.fileNames.length) return;
    this.patch(clientId, { state: 'SENDING', message: null, retryable: false });
    await this.fire(clientId, true);
  }

  /**
   * "Bewerken" (FAILED) and "Wissen" (MAYBE_SENT): off the screen; the entry comes back so its text can return to the
   * field. Server: `DELETE /outbox/{id}` first (its answer still carries the body); null when the server refused.
   */
  async discard(clientId: string): Promise<OutboxEntry | null> {
    const entry = this.find(clientId);
    if (!entry || (entry.state !== 'FAILED' && entry.state !== 'MAYBE_SENT')) return null;
    if (this.via.get(clientId) === 'server' && entry.serverId !== null && entry.mine) {
      const user = this.owner;
      try {
        const item = await this.api.outboxDismiss(entry.serverId);
        return this.takeOut(entry, user, item?.body);
      } catch (failure: unknown) {
        const code = errorCodeOf(failure);
        if (code === 'OUTBOX_GONE' || status(failure) === 404) return this.takeOut(entry, user);
        if (code === 'ACTIVE') void this.ask(clientId);
        this.ui.toast(messageOf(failure, 'Dit lukte niet. Probeer het opnieuw.'), 'err');
        return null;
      }
    }
    this.stopTimer(clientId);
    this.remove(clientId);
    return entry;
  }

  /**
   * The open sends the server lists for a chat (ChatDetail.outbox, first page, capability `outbox`): a reload or another
   * device. Unknown items are added (somebody else's without undo: `mine` false); known ones take the server's state;
   * a server entry of this chat the list no longer has is done. Items that wait or are being sent are followed.
   */
  adopt(key: ChatKey, items: readonly OutboxItem[]): void {
    this.mine();
    const now = Date.now();
    const listed = new Set(items.map((item) => item.clientId));
    const follow: string[] = [];
    this.list.update((list) => {
      /* A send that came along with a chat that moved here was asked under another key: the server may still list it
         there, so its absence here does not end it (its status asks and the mails read in do). */
      const kept = list.filter((entry) => entry.key !== key || entry.serverId === null || listed.has(entry.clientId) || entry.input.key !== key);
      const next = [...kept];
      for (const item of items) {
        const state = viewState(item.state);
        if (state === null) continue;
        const at = next.findIndex((entry) => entry.clientId === item.clientId);
        const sendAt = Date.parse(item.sendAt);
        const fields: Partial<OutboxEntry> = {
          state, serverId: item.id, mine: item.mine, retryable: state === 'FAILED' && !!item.error?.retryable, message: item.error?.message ?? null,
        };
        this.via.set(item.clientId, 'server');
        if (at >= 0) {
          /* A hold this tab started keeps its own countdown (from the server's clock); an adopted one counts to sendAt. */
          next[at] = { ...next[at], ...fields };
        } else {
          next.push({
            clientId: item.clientId, key, state, body: item.body, subject: item.subject || null, createdAt: Date.parse(item.createdAt) || now,
            holdEndsAt: Number.isFinite(sendAt) ? sendAt : now, mine: item.mine, retryable: !!fields.retryable, message: fields.message ?? null,
            fileNames: (item.files ?? []).map((file) => file.fileName), files: [], serverId: item.id,
            input: {
              clientId: item.clientId, key, body: item.body, threadId: item.threadId, replyToMessageId: item.replyToMessageId,
              mailLanguage: item.mailLanguage, signature: item.signature, forwardOfMessageId: item.forwardOfMessageId,
              subject: item.threadId ? null : item.subject, to: (item.to ?? []).map((address) => address.email), cc: (item.cc ?? []).map((address) => address.email),
              bcc: (item.bcc ?? []).map((address) => address.email), from: item.from?.email ?? null, mailboxId: item.mailboxId,
            },
          });
        }
        if (state === 'HELD' || state === 'SENDING') follow.push(item.clientId);
      }
      return next;
    });
    for (const clientId of follow) if (!this.timers.has(clientId)) this.schedulePoll(clientId);
    this.mirror();
  }

  /**
   * The mails a chat read in: a send whose mail now stands in the chat is done (its clientId on the mail); a legacy
   * MAYBE_SENT send whose first words stand in an outgoing mail sent after it did leave. Either goes (the mail is there).
   */
  seen(key: ChatKey, mails: readonly ChatMessage[]): void {
    const ids = new Set(mails.map((mail) => mail.clientId).filter((id): id is string => !!id));
    for (const entry of this.list().filter((candidate) => candidate.key === key)) {
      if (ids.has(entry.clientId) && entry.state !== 'HELD') {
        this.stopTimer(entry.clientId);
        this.remove(entry.clientId);
        continue;
      }
      if (entry.state !== 'MAYBE_SENT') continue;
      const words = normalise(entry.body);
      const found = mails.some((mail) => mail.direction === 'OUT' && Date.parse(mail.sentAt) >= entry.createdAt - 60_000
        && !!words && normalise(mail.ownText ?? mail.bodyText ?? mail.snippet).startsWith(words));
      if (found) this.remove(entry.clientId);
    }
  }

  /* ------------------------------------------------------------ the server's outbox (capability `outbox`) */

  /** `POST /outbox` with the entry's clientId; repeated with the same id until the server answers. */
  private post(clientId: string, allowDuplicate = false, attempt = 0): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.serverId !== null) return Promise.resolve();
    const input: OutboxInput = outboxInput(entry.input);
    if (allowDuplicate) input.allowDuplicate = true;
    const run = (async (): Promise<void> => {
      try {
        const answer = await this.api.outboxSend(input, [...entry.files]);
        this.posting.delete(clientId);
        if (!this.find(clientId)) return;
        this.accept(clientId, answer.item);
      } catch (failure: unknown) {
        this.posting.delete(clientId);
        if (!this.find(clientId)) return;
        const code = errorCodeOf(failure);
        const answer = status(failure);
        const message = messageOf(failure, 'Versturen is mislukt; de mail is niet vertrokken.');
        if (code === 'OUTBOX_OFF') {
          /* The server's switch is off: this send goes the old way, the rest of its hold first. */
          this.via.set(clientId, 'legacy');
          this.later(clientId, Math.max(0, entry.holdEndsAt - Date.now()), () => this.fire(clientId));
          this.mirror();
        } else if (code === 'DUPLICATE') {
          this.askDuplicate(clientId, message);
        } else if (answer === 0 || answer === 408 || answer === 429 || answer >= 500) {
          /* No answer, or the server could not take it now: the same call again (the clientId makes it safe). */
          this.unsure.add(clientId);
          const wait = REPOST_MS[Math.min(attempt, REPOST_MS.length - 1)];
          this.later(clientId, wait, () => this.recover(clientId, attempt + 1));
        } else {
          this.giveBack(clientId, code, message);
        }
      }
    })();
    this.posting.set(clientId, run);
    return run;
  }

  /** After a POST without an answer: the server may have it after all (its answer got lost); else post again. */
  private async recover(clientId: string, attempt: number): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.serverId !== null) return;
    try {
      const found = (await this.api.outboxList({ clientId })).items.find((item) => item.clientId === clientId);
      if (found && this.find(clientId)) {
        this.accept(clientId, found);
        return;
      }
    } catch { /* still no server: post again below, which waits once more when it fails */ }
    if (this.find(clientId)) await this.post(clientId, false, attempt);
  }

  /** The server's item for an entry: its state, id and countdown; what follows from it. */
  private accept(clientId: string, item: OutboxItem): void {
    const entry = this.find(clientId);
    if (!entry) return;
    const state = viewState(item.state);
    if (state === null) {
      /* CANCELLED or DISMISSED (a repeated POST of a send that was taken back): nothing is open any more. */
      this.stopTimer(clientId);
      this.remove(clientId);
      return;
    }
    this.unsure.delete(clientId);
    const sendAt = Date.parse(item.sendAt);
    const serverNow = item.now ? Date.parse(item.now) : Number.NaN;
    const holdEndsAt = Number.isFinite(sendAt) ? (Number.isFinite(serverNow) ? Date.now() + (sendAt - serverNow) : sendAt) : entry.holdEndsAt;
    this.patch(clientId, {
      state, serverId: item.id, mine: item.mine, holdEndsAt: state === 'HELD' ? holdEndsAt : entry.holdEndsAt,
      retryable: state === 'FAILED' && !!item.error?.retryable, message: item.error?.message ?? null,
    });
    const wanted = this.cancelWanted.delete(clientId);
    if (wanted && state === 'HELD') {
      void this.cancel(this.find(clientId)!).then((back) => {
        if (back) this.giveBackEntry(back, 'CANCELLED', 'Het versturen is ongedaan gemaakt.', false);
        else this.hide(clientId, false);
      });
      return;
    }
    /* The undo came too late (the server sends it already): the bubble is back with its clock. */
    if (wanted) this.hide(clientId, false);
    if (state === 'HELD' || state === 'SENDING') {
      this.pollSince.delete(clientId);
      this.schedulePoll(clientId, Math.max(0, (state === 'HELD' ? holdEndsAt : Date.now()) - Date.now()) + POLL_AFTER_MS);
    } else if (state === 'SENT') {
      void this.ask(clientId);
    }
  }

  /** `POST /outbox/{id}/cancel`: the entry leaves (the caller gives its text back); TOO_LATE: it is on its way. */
  private async cancel(entry: OutboxEntry): Promise<OutboxEntry | null> {
    if (entry.serverId === null) return null;
    this.stopTimer(entry.clientId);
    const user = this.owner;
    try {
      const item = await this.api.outboxCancel(entry.serverId);
      return this.takeOut(entry, user, item?.body);
    } catch (failure: unknown) {
      if (!this.find(entry.clientId)) return null;
      const code = errorCodeOf(failure);
      const item = (failure as { error?: { item?: OutboxItem } } | null)?.error?.item;
      if (code === 'TOO_LATE') {
        if (item) this.accept(entry.clientId, item);
        else this.patch(entry.clientId, { state: 'SENDING' });
        if (!item) this.schedulePoll(entry.clientId);
      } else if (code === 'OUTBOX_GONE' || status(failure) === 404) {
        this.remove(entry.clientId);
      } else {
        /* Not reached: the hold goes on; the next status ask says how it stands. */
        this.schedulePoll(entry.clientId, POLL_MS);
        this.ui.toast(messageOf(failure, 'Ongedaan maken lukte niet. Probeer het opnieuw.'), 'err');
      }
      return null;
    }
  }

  /**
   * Off the list, for its writer: as it stands now (its chat may have moved while the server was asked), with the body
   * the server gave. null when someone else signed in meanwhile: the text never lands in their drafts.
   */
  private takeOut(entry: OutboxEntry, user: string | null, body: unknown = null): OutboxEntry | null {
    const now = this.find(entry.clientId) ?? entry;
    this.remove(entry.clientId);
    if (this.owner !== user) return null;
    return typeof body === 'string' ? { ...now, body } : now;
  }

  private schedulePoll(clientId: string, wait = POLL_MS): void {
    if (!this.pollSince.has(clientId)) this.pollSince.set(clientId, Date.now() + wait);
    this.later(clientId, wait, () => this.ask(clientId));
  }

  /** `GET /outbox/{id}`: how a send stands. SENT with its mail settles it; HELD and SENDING are asked again in 2 s. */
  private async ask(clientId: string): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.serverId === null) return;
    try {
      const answer = await this.api.outboxGet(entry.serverId);
      const now = this.find(clientId);
      if (!now) return;
      const item = answer.item;
      const state = viewState(item.state);
      if (state === null) {
        this.remove(clientId);
        return;
      }
      if (state === 'SENT') {
        this.pollSince.delete(clientId);
        if (answer.message && answer.chat) {
          this.remove(clientId);
          this.lastSettled.set({ clientId, asked: now.key, origin: now.input.key, result: { chat: answer.chat, threadId: answer.message.threadId, messages: [answer.message] } });
        } else {
          /* Gmail took it; the stored mail follows with a refresh. The tick stays until then (or SENT_KEEP_MS). */
          this.patch(clientId, { state: 'SENT', retryable: false, message: null });
          this.later(clientId, SENT_KEEP_MS, () => { this.remove(clientId); return Promise.resolve(); });
        }
        return;
      }
      this.patch(clientId, {
        state, mine: item.mine, retryable: state === 'FAILED' && !!item.error?.retryable, message: item.error?.message ?? null,
      });
      if (state === 'HELD' || state === 'SENDING') this.pollAgain(clientId);
      else this.pollSince.delete(clientId);
    } catch (failure: unknown) {
      if (!this.find(clientId)) return;
      if (errorCodeOf(failure) === 'OUTBOX_GONE' || status(failure) === 404) {
        this.remove(clientId);
        return;
      }
      this.pollAgain(clientId);
    }
  }

  /** The next status ask in 2 s, while the 150 s of asking last; after that the chat's refresh brings the rest. */
  private pollAgain(clientId: string): void {
    const since = this.pollSince.get(clientId) ?? Date.now();
    if (Date.now() - since > POLL_LIMIT_MS) {
      this.pollSince.delete(clientId);
      return;
    }
    this.later(clientId, POLL_MS, () => this.ask(clientId));
  }

  /** DUPLICATE: the same mail waits or just left. Asked once; "Toch versturen" posts it again with allowDuplicate. */
  private askDuplicate(clientId: string, message: string): void {
    this.ui.confirm(
      { title: 'Toch versturen?', message: `${escapeHtml(message)} Wil je deze mail toch nog eens versturen?`, confirmLabel: 'Toch versturen' },
      () => {
        if (!this.find(clientId)) return;
        this.patch(clientId, { holdEndsAt: Date.now() + HOLD_MS });
        void this.post(clientId, true);
      },
      undefined,
      () => this.giveBack(clientId, 'DUPLICATE', message),
    );
  }

  /** A refusal before anything was stored: the entry goes and its text goes back to the writer. */
  private giveBack(clientId: string, code: string | null, message: string): void {
    const entry = this.find(clientId);
    if (!entry) return;
    this.stopTimer(clientId);
    this.remove(clientId);
    this.giveBackEntry(entry, code, message, !!code && DETAIL_CODES.has(code));
  }

  /**
   * The text of a send back with its writer. It waits in its chat's draft, above what was written there meanwhile (so
   * nothing is lost, also when no writing bar shows that chat now); the bar that shows the chat takes it into its field
   * (`returned`) and says why. A chat no bar shows hears it here, with "Openen".
   */
  giveBackEntry(entry: OutboxEntry, code: string | null, message: string, details: boolean): void {
    const draft = this.drafts.get(entry.key);
    const input = entry.input;
    if (!draft?.body.trim()) {
      const bar = input.bar ?? draft;
      /* The conversation, or the mail answered, is gone: as the bar does with it (ChatComposer, `returned`). */
      const gone = code === 'THREAD_GONE' || code === 'REPLY_TARGET_GONE';
      this.drafts.set(entry.key, {
        body: entry.body, target: code === 'THREAD_GONE' ? 'new' : input.threadId ?? 'new', held: bar?.held ?? null,
        mailLanguage: input.mailLanguage,
        subject: input.threadId ? '' : input.subject ?? '', to: input.to?.length ? [...input.to] : null, cc: input.cc?.length ? [...input.cc] : bar?.cc ?? null,
        from: bar?.from ?? null, lang: bar?.lang ?? null, aside: bar?.aside ?? null, picked: null, bcc: input.bcc?.length ? [...input.bcc] : null,
        reply: gone ? null : bar?.reply ?? null,
        forward: input.forwardOfMessageId ? input.bar?.forward ?? { id: input.forwardOfMessageId, subject: input.forwardSubject ?? '', words: '' } : null,
        fileNames: [...entry.fileNames],
      });
    } else if (!draft.body.includes(entry.body.trim())) {
      /* Something else is being written there: its own choices stay, the text that came back goes above it. */
      this.drafts.set(entry.key, { ...draft, body: `${entry.body}\n\n${draft.body}`, mailLanguage: null, fileNames: [...(draft.fileNames ?? []), ...entry.fileNames] });
    }
    if (entry.files.length) this.drafts.setFiles(entry.key, [...this.drafts.filesOf(entry.key).filter((file) => !entry.files.includes(file)), ...entry.files]);
    this.lastReturn.set({ entry, code, message, details });
    if (![...this.bars.values()].includes(entry.key)) this.tell(entry, code, message);
  }

  /** A send of a chat no writing bar shows came back: said here, with the way to it (its text waits there). */
  private tell(entry: OutboxEntry, code: string | null, message: string): void {
    const name = this.names.get(entry.key) ?? this.store.nameOf(entry.key) ?? entry.input.to?.[0] ?? parseChatKey(entry.key)?.email ?? null;
    const open = { label: 'Openen', run: () => this.store.openChat(entry.key) };
    if (code === 'CANCELLED') this.ui.toast(name ? `Het versturen aan ${name} is ongedaan gemaakt.` : message, 'ok', open);
    else this.ui.toast(name ? `Niet verzonden aan ${name}. ${message}` : `Niet verzonden. ${message}`, 'err', open);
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
    /* A forward leaves only through the server's outbox (be-contract 4.2): never a plain mail without what it passes on. */
    if (entry.input.forwardOfMessageId) {
      this.patch(clientId, { state: 'FAILED', retryable: false, message: 'Doorsturen kan hier nog niet.' });
      return;
    }
    this.patch(clientId, { state: 'SENDING' });
    const late = setTimeout(() => {
      if (this.find(clientId)?.state === 'SENDING') this.patch(clientId, { state: 'MAYBE_SENT', retryable: false, message: MAYBE_WORDS });
    }, SEND_LIMIT_MS);
    try {
      const result = await this.api.send(sendInput(entry.input), [...entry.files]);
      clearTimeout(late);
      /* The chat it is drawn in now (it may have moved while the call was under way). */
      const now = this.find(clientId) ?? entry;
      this.remove(clientId);
      this.lastSettled.set({ clientId, asked: now.key, origin: now.input.key, result });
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
    /* A new end of the hold counts down from now (the clock ticks every 250 ms). */
    if (change.holdEndsAt !== undefined) this.clock.set(Date.now());
    this.mirror();
  }

  /** Off the screen while its undo waits for the server (or back on it). */
  private hide(clientId: string, hidden: boolean): void {
    const now = untracked(() => this.hiding());
    if (now.has(clientId) === hidden) return;
    const next = new Set(now);
    if (hidden) next.add(clientId);
    else next.delete(clientId);
    this.hiding.set(next);
  }

  private remove(clientId: string): void {
    this.hide(clientId, false);
    this.list.update((list) => list.filter((entry) => entry.clientId !== clientId));
    this.via.delete(clientId);
    this.pollSince.delete(clientId);
    this.cancelWanted.delete(clientId);
    this.unsure.delete(clientId);
    this.mirror();
  }

  /** One timer per entry: a new one replaces the one before. */
  private later(clientId: string, wait: number, run: () => Promise<void> | void): void {
    clearTimeout(this.timers.get(clientId));
    this.timers.set(clientId, setTimeout(() => {
      this.timers.delete(clientId);
      void run();
    }, Math.max(0, wait)));
  }

  private stopTimer(clientId: string): void {
    clearTimeout(this.timers.get(clientId));
    this.timers.delete(clientId);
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

  /** The entries of whoever is signed in now: another person starts with their own (what closed tabs left them). */
  private mine(user: string | null = untracked(() => this.auth.user()?.username ?? null)): void {
    if (user === this.owner) return;
    /* What the last person had under way stays on the device without this tab's mark: another tab of theirs claims it. */
    if (this.owner) this.mirror(null, false);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.via.clear();
    this.posting.clear();
    this.pollSince.clear();
    this.cancelWanted.clear();
    this.unsure.clear();
    for (const stop of this.watched.values()) stop.abort();
    this.watched.clear();
    this.owner = user;
    this.list.set([]);
    this.hiding.set(new Set<string>());
    void this.claim();
  }

  /**
   * What closed tabs left on the device becomes this tab's: at start, when this tab is looked at again, and when a tab
   * with sends on the device closes. The sends of a tab that is still open stay that tab's and are not shown here: a
   * hold another tab keeps is never "Niet verzonden · Opnieuw" here, so it cannot leave twice. One tab claims at a time
   * (a lock per user). Without Web Locks every stored send counts as left behind (the single-tab rule).
   */
  private async claim(): Promise<void> {
    const user = this.owner;
    if (!user) return;
    const locks = webLocks();
    if (!locks) {
      this.take(null);
      return;
    }
    try {
      await locks.request(CLAIM_LOCK + user, async () => {
        if (this.owner !== user) return;
        const state = await locks.query();
        const alive = new Set([...(state.held ?? []), ...(state.pending ?? [])].map((lock) => lock.name ?? ''));
        /* This tab's own lock is held before it marks what it takes: a claim after this one sees it open. */
        const left = readMirror(STORE_PREFIX + user).some((entry) => entry.tab !== this.tab && !(entry.tab && alive.has(TAB_LOCK + entry.tab)));
        if (left) await this.holdTab();
        if (this.owner === user) this.take(alive);
      });
    } catch { /* no lock now (the page is going): the next start claims */ }
  }

  /**
   * The stored sends of closed tabs (no mark, or a mark whose lock is free) become entries of this tab, the way
   * `restored` brings them back; those of open tabs (`alive`: the lock names held or asked for) stay theirs and their
   * closing is watched. The mirror then holds this tab's entries and the open tabs' ones.
   */
  private take(alive: Set<string> | null): void {
    const user = this.owner;
    if (!user) return;
    const stored = readMirror(STORE_PREFIX + user);
    const open = (entry: StoredEntry): boolean => entry.tab === this.tab || (!!alive && !!entry.tab && alive.has(TAB_LOCK + entry.tab));
    const held = new Set(stored.filter(open).map((entry) => entry.clientId));
    const have = new Set(untracked(() => this.list()).map((entry) => entry.clientId));
    const taken: OutboxEntry[] = [];
    const ask: string[] = [];
    const repost: string[] = [];
    for (const entry of stored) {
      if (open(entry)) {
        if (entry.tab && entry.tab !== this.tab) this.watch(entry.tab);
        continue;
      }
      if (held.has(entry.clientId) || have.has(entry.clientId)) continue;
      have.add(entry.clientId);
      const back = this.restored(entry, ask, repost);
      if (back) taken.push(back);
    }
    if (taken.length) this.list.update((list) => [...list, ...taken]);
    /* A server send of a closed tab: ask the server how it stands (it may have left, failed or still wait). */
    for (const clientId of ask) this.later(clientId, 0, () => this.ask(clientId));
    for (const clientId of repost) this.later(clientId, 0, () => this.recover(clientId, 0));
    /* Written only when a closed tab's entry was taken or dropped (a claim runs each time the tab is looked at). */
    if (stored.some((entry) => !open(entry))) this.mirror(open);
  }

  /**
   * One send a closed tab left. Legacy: a held send did not leave (FAILED), one that was sending may have (MAYBE_SENT).
   * Server: the entry comes back as it was and the server is asked (`ask`); one whose POST never got an answer asks by
   * its clientId (`repost`: the server may have it; else it is posted again). null: nothing to bring back.
   */
  private restored(entry: StoredEntry, ask: string[], repost: string[]): OutboxEntry | null {
    const { via = 'legacy', tab: _tab, ...rest } = entry;
    const files: readonly File[] = [];
    const named = { ...rest, fileNames: Array.isArray(rest.fileNames) ? rest.fileNames : [], files };
    if (via === 'server') {
      this.via.set(entry.clientId, 'server');
      if (entry.serverId !== null) {
        ask.push(entry.clientId);
        return named;
      }
      if (!named.fileNames.length) {
        this.unsure.add(entry.clientId);
        repost.push(entry.clientId);
        return named;
      }
      /* Its files are gone with the tab: it cannot be posted again; the text waits for "Bewerken". */
      return { ...named, state: 'FAILED', retryable: false, message: 'De app werd gesloten voor de mail vertrok; voeg de bijlagen opnieuw toe.' };
    }
    if (entry.serverId !== null) return null;
    this.via.set(entry.clientId, 'legacy');
    if (entry.state === 'HELD') return { ...named, state: 'FAILED', retryable: !named.fileNames.length, message: 'De app werd gesloten voor de mail vertrok; de mail is niet vertrokken.' };
    if (entry.state === 'SENDING') return { ...named, state: 'MAYBE_SENT', retryable: false, message: MAYBE_WORDS };
    return { ...named, retryable: entry.retryable && !named.fileNames.length };
  }

  /** This tab's own lock: asked for at its first send on the device and held until the page goes. */
  private holdTab(): Promise<boolean> {
    if (this.tabLock) return this.tabLock;
    const locks = webLocks();
    this.tabLock = !locks ? Promise.resolve(false) : new Promise<boolean>((resolve) => {
      locks.request(TAB_LOCK + this.tab, () => new Promise<void>((release) => {
        this.releaseTab = release;
        resolve(true);
      })).catch(() => resolve(false));
    });
    return this.tabLock;
  }

  /**
   * Another open tab holds sends of its own on the device: its lock is asked for, which is granted (and let go at once)
   * when that tab is gone. What it left is then claimed by a tab that is looked at, a moment later (a tab that reloads
   * takes its own back first).
   */
  private watch(tab: string): void {
    const locks = webLocks();
    if (!locks || tab === this.tab || this.watched.has(tab)) return;
    const stop = new AbortController();
    const user = this.owner;
    this.watched.set(tab, stop);
    const done = (): void => {
      if (this.watched.get(tab) === stop) this.watched.delete(tab);
    };
    locks.request(TAB_LOCK + tab, { signal: stop.signal }, () => undefined).then(() => {
      done();
      if (this.owner !== user) return;
      setTimeout(() => {
        if (this.owner === user && document.visibilityState === 'visible') void this.claim();
      }, CLAIM_AFTER_MS);
    }, done);
  }

  /** The mirror changed in another tab: the tabs that keep sends there are watched; what nobody keeps is claimed. */
  private watchStored(): void {
    const user = this.owner;
    if (!user || !webLocks()) return;
    let loose = false;
    for (const entry of readMirror(STORE_PREFIX + user)) {
      if (entry.tab && entry.tab !== this.tab) this.watch(entry.tab);
      else if (!entry.tab) loose = true;
    }
    if (loose) {
      setTimeout(() => {
        if (this.owner === user && document.visibilityState === 'visible') void this.claim();
      }, CLAIM_AFTER_MS);
    }
  }

  /**
   * The mirror on the device: this tab's own entries (without their files, marked with this tab) beside what other
   * tabs keep there; `keep` decides on those (a claim drops what closed tabs left and it did not take). `mark` false
   * leaves this tab's mark off: the person signs out here, another tab of theirs may claim what was under way.
   */
  private mirror(keep: ((entry: StoredEntry) => boolean) | null = null, mark = true): void {
    if (!this.owner) return;
    const key = STORE_PREFIX + this.owner;
    const own: StoredEntry[] = untracked(() => this.list()).filter((entry) => entry.mine && entry.state !== 'SENT')
      .map(({ files: _files, ...entry }) => ({ ...entry, via: this.via.get(entry.clientId) ?? 'legacy', ...(mark ? { tab: this.tab } : {}) }));
    /* Asked for before the first marked write: a tab that reads the mark finds this tab's lock held or asked for. */
    if (own.length && mark) void this.holdTab();
    const ids = new Set(own.map((entry) => entry.clientId));
    const others = readMirror(key).filter((entry) => entry.tab !== this.tab && !ids.has(entry.clientId) && (!keep || keep(entry)));
    const kept = [...others, ...own];
    try {
      if (kept.length) localStorage.setItem(key, JSON.stringify(kept));
      else localStorage.removeItem(key);
    } catch { /* storage full or blocked: the entries hold for this session */ }
  }
}

/** The browser's Web Locks (a secure context); null where there are none. */
function webLocks(): LockManager | null {
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { locks?: LockManager }).locks;
  return locks && typeof locks.request === 'function' && typeof locks.query === 'function' ? locks : null;
}

/** The outbox mirror of one person as stored: the entries that can be read. */
function readMirror(key: string): StoredEntry[] {
  try {
    const text = localStorage.getItem(key);
    const stored: unknown = text ? JSON.parse(text) : [];
    return Array.isArray(stored)
      ? stored.filter((entry): entry is StoredEntry => !!entry && typeof entry === 'object' && typeof (entry as StoredEntry).clientId === 'string')
      : [];
  } catch {
    return [];
  }
}

/** The old synchronous call's input from a draft (no bcc, no reply target: the round-8 server has neither). */
function sendInput(draft: OutboxDraft): ChatSendInput {
  const input: ChatSendInput = { key: draft.key, body: draft.body };
  if (draft.mailLanguage) input.mailLanguage = draft.mailLanguage;
  if (draft.threadId) input.threadId = draft.threadId;
  if (draft.subject !== undefined && draft.subject !== null) input.subject = draft.subject;
  if (draft.to) input.to = draft.to;
  if (draft.cc) input.cc = draft.cc;
  if (draft.from) input.from = draft.from;
  if (draft.mailboxId) input.mailboxId = draft.mailboxId;
  return input;
}

/** The server outbox's input from a draft (be-contract 4.2): only what was asked; the server's defaults for the rest. */
function outboxInput(draft: OutboxDraft): OutboxInput {
  const input: OutboxInput = { clientId: draft.clientId, key: draft.key, body: draft.body };
  if (draft.mailLanguage) input.mailLanguage = draft.mailLanguage;
  if (draft.threadId) input.threadId = draft.threadId;
  if (draft.replyToMessageId) input.replyToMessageId = draft.replyToMessageId;
  if (!draft.threadId && draft.subject !== undefined && draft.subject !== null) input.subject = draft.subject;
  if (draft.to) input.to = draft.to;
  if (draft.cc) input.cc = draft.cc;
  if (draft.bcc?.length) input.bcc = draft.bcc;
  if (draft.from) input.from = draft.from;
  if (!draft.threadId && draft.mailboxId) input.mailboxId = draft.mailboxId;
  if (draft.dutch?.trim()) input.dutch = draft.dutch;
  if (draft.forwardOfMessageId) input.forwardOfMessageId = draft.forwardOfMessageId;
  return input;
}

/** A server state as the views see it; null for a state that is no longer open (CANCELLED, DISMISSED). */
function viewState(state: string): OutboxState | null {
  if (state === 'CANCELLED' || state === 'DISMISSED') return null;
  return state === 'HELD' || state === 'SENT' || state === 'FAILED' || state === 'MAYBE_SENT' ? state : 'SENDING';
}

function status(failure: unknown): number {
  return failure instanceof HttpErrorResponse ? failure.status : (failure as { status?: number } | null)?.status ?? 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * What a failed synchronous send means: by its code when the server gives one (be-contract 4.9), else by its sentence
 * (maps/be-api.md 6.4). No answer (the connection broke during the call) and a server error may have sent it.
 */
function sortFailure(failure: unknown): { state: 'FAILED' | 'MAYBE_SENT' | 'SENT'; retryable: boolean; message: string } {
  const code = errorCodeOf(failure);
  const message = messageOf(failure, 'Versturen is mislukt; de mail is niet vertrokken.');
  if (code === 'SENT_NOT_STORED') return { state: 'SENT', retryable: false, message };
  if (code === 'MAYBE_SENT') return { state: 'MAYBE_SENT', retryable: false, message };
  if (code) return { state: 'FAILED', retryable: RETRY_CODES.has(code), message };
  const answer = status(failure);
  if (answer === 0 || answer >= 500) return { state: 'MAYBE_SENT', retryable: false, message: MAYBE_WORDS };
  const known = SENTENCES.find((entry) => message.startsWith(entry.start));
  if (known) return { state: known.state, retryable: known.retryable, message };
  return { state: 'FAILED', retryable: false, message };
}

function normalise(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('nl').slice(0, MATCH_CHARS);
}
