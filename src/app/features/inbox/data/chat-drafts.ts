import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Auth } from '../../../core/api/auth';
import type { ChatKey, ChatSubject } from '../../../core/api/chat-api';
import type { MailForward } from '../mail-store';

/** What Claude's translation or concept replaced, kept one tap away above the text field. */
export interface ComposerAside {
  revision?: string;
  label: string;
  text: string;
  /** The text that goes back into the field; null when there is nothing to put back. */
  restore: string | null;
  /** The words on the button that puts it back. */
  back: string;
  /**
   * What made it, for the one-line accessory of the writing row: `translated` ("Vertaald naar Frans · vorige tekst";
   * `text` is the own Dutch text, sent along as `dutch`), `concept` ("Concept van Claude · vorige tekst") or `improved`
   * ("Verbeterd · vorige tekst"). Absent on a round-8 draft: read from `label`.
   */
  kind?: 'translated' | 'concept' | 'improved';
  /** The text Claude put in the field. */
  given?: string;
  /** The exact outgoing text that the Dutch reading in text belongs to. Older drafts may only contain the input. */
  reviewed?: string;
  /** The language the text was put in (two letters), when known. */
  language?: string | null;
  /** The gaps Claude left (`[laadreferentie]`): Versturen asks while one still stands in the text (ai-ontwerp 5.6). */
  gaps?: string[];
  /** "vorige tekst" was pressed: his own words stand in the field, `restore` holds Claude's ("nieuwste tekst"). */
  swapped?: boolean;
}

/** Round 9: the mail one answer is written to (a bubble's "Beantwoorden"): what its reply bar shows. */
export interface ComposerReply {
  id: number;
  threadId: number;
  /** The conversation's subject, bare. */
  subject: string;
  /** The first words of the mail answered, on one line. */
  words: string;
}

/** What someone was writing in a chat: kept while they look at another chat, gone once it is sent. */
export interface ChatDraft {
  body: string;
  /** The conversation the answer goes into: null is the chat's own choice (its newest), 'new' a new subject. */
  target: number | 'new' | null;
  /** That conversation as it was last listed: the answer stays there when it leaves the chat's list (its mail moved on). */
  held: ChatSubject | null;
  subject: string;
  /** Recipients changed by hand; null follows the conversation's own. */
  to: string[] | null;
  cc: string[] | null;
  /** The sender chosen by hand (mailbox and address); null follows the chat's own. */
  from: string | null;
  /** The language "Vertaal" was last asked for in a chat whose own language is not known. */
  lang: string | null;
  /** Language of a returned send, retained only while its body stays the same. */
  mailLanguage?: string | null;
  aside: ComposerAside | null;
  /**
   * The chat's newest mail (its time) when the conversation, subject or address came with the start (a person picked
   * on a relation's card or in the picker, a reminder); null when they are the chat's own or the writer's.
   */
  picked: string | null;
  /** Round 9: Bcc by hand (only sent through the server's outbox); absent or null: none. */
  bcc?: string[] | null;
  /** Round 9: the one mail this answer is written to (its reply bar); absent or null: none. */
  reply?: ComposerReply | null;
  /** Doorsturen: the mail this draft passes on (its forward bar; `target` is then 'new'); absent or null: none. */
  forward?: MailForward | null;
  /**
   * Round 9: the names of the files the bar held. A File cannot be stored: a draft that comes back after a reload says
   * so ("Bijlagen opnieuw toevoegen"). Absent or empty: none.
   */
  fileNames?: string[];
}

/**
 * A draft as it is kept on the device (round 9, web-architecture 5.5): today's draft, when it was last changed (ms),
 * and `clientId`: the id of the send this draft will become, made and kept before the first try (be-contract 4.2), so
 * a send repeated after a lost answer never makes a second mail.
 */
export interface StoredDraft extends ChatDraft {
  at: number;
  clientId: string;
}

/** localStorage, one entry per signed-in user: `{ [chatKey]: StoredDraft }`. */
const STORE_PREFIX = 'enrosed.mail.drafts.v1.';
/** A write waits this long after the last change (and happens at once when the page is hidden or left). */
const WRITE_MS = 400;
/** At most this many drafts and this many characters of JSON are kept; the oldest go first. */
const MOST_DRAFTS = 200;
const MOST_CHARS = 256 * 1024;
/** What a draft shows in the list ("Concept: ..."): its first words (fix round: as many as three lines take; the row clamps). */
const PREVIEW_CHARS = 330;

/** A fresh send id (be-contract 4.2: 8..64 of A-Z a-z 0-9 . _ : -). */
export function newClientId(): string {
  const crypto = globalThis.crypto;
  if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Unsent text per chat (round 7; round 9 keeps it on the device, decision 13): what was being written in a chat stays
 * while other chats are read, and after a reload or a restart, per signed-in user. Signing out forgets the drafts in
 * memory; the stored ones stay under that user's key and are never shown to another user (a shared office PC).
 *
 * Files: a File cannot be stored. The files of a chat's writing bar are kept in memory while the app is open (another
 * chat read in between loses nothing); on the device a draft keeps only their names, so a draft that comes back after
 * a reload says "Bijlagen opnieuw toevoegen".
 *
 * Written 400 ms after the last change and at once when the page is hidden or left; read at start and when another tab
 * changed them (the `storage` event: what the other tab wrote is taken, but a change here that was not written yet
 * stays).
 *
 * Round 9 changes the meaning of "unsaved" (web-architecture 5.5): stored drafts survive a reload, so `unsaved` is
 * only what a reload would lose: a write still waiting, files in a writing bar, a send the server does not have yet
 * (`holdOutbox`, set by MailOutbox). The shell marks itself data-unsaved with it, and the reload for a newer build
 * (core/platform/reload-guard.ts) waits for it.
 */
@Injectable({ providedIn: 'root' })
export class ChatDrafts {
  private readonly auth = inject(Auth);
  private readonly drafts = new Map<ChatKey, StoredDraft>();
  /** The files of each chat's writing bar, in memory only (a File cannot be stored). */
  private readonly attached = new Map<ChatKey, readonly File[]>();
  private readonly changes = signal(0);
  private readonly writing = signal(false);
  private readonly files = signal(false);
  private readonly outbox = signal(false);
  /** Whose drafts these are. */
  private owner: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When this tab last wrote the map: a change made after it is not on the device yet. */
  private writtenAt = 0;

  /** Moves with every change of any draft: the list reads `preview` again. */
  readonly version = this.changes.asReadonly();
  /** What a reload would lose: a write still waiting, files in a writing bar, a send the server does not have yet. */
  readonly unsaved = computed(() => this.writing() || this.files() || this.outbox());

  constructor() {
    /* Signing in or out swaps the map at once; every use below checks again, whatever ran first. */
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.mine(user));
    });
    const view = typeof window === 'undefined' ? null : window;
    if (!view) return;
    const flush = (): void => this.flush();
    const hidden = (): void => { if (document.visibilityState === 'hidden') this.flush(); };
    const other = (event: StorageEvent): void => {
      if (event.storageArea === view.localStorage && event.key === this.storeKey()) this.readStored(true);
    };
    view.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    view.addEventListener('storage', other);
    inject(DestroyRef).onDestroy(() => {
      this.flush();
      view.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      view.removeEventListener('storage', other);
    });
  }

  get(key: ChatKey): ChatDraft | null {
    this.mine();
    return this.drafts.get(key) ?? null;
  }

  /**
   * Keeps what is written in a chat; its send id stays the same until the draft is sent or cleared. `version` moves only
   * when the chat's preview changed (typing past the first words reads nothing again in the list).
   */
  set(key: ChatKey, draft: ChatDraft): void {
    this.mine();
    const before = this.drafts.get(key);
    this.drafts.set(key, { ...draft, at: Date.now(), clientId: before?.clientId ?? newClientId() });
    this.changed(previewOf(before) !== previewOf(draft));
  }

  clear(key: ChatKey): void {
    this.mine();
    const files = this.attached.delete(key);
    if (files) this.recountFiles();
    const before = this.drafts.get(key);
    if (!this.drafts.delete(key)) return;
    this.changed(previewOf(before) !== null);
  }

  /**
   * A chat got another key (linked, unlinked): what was being written goes with it, its files too. What is being
   * written wins over an older draft the other key kept (the field never swaps the words just typed for older ones), a
   * forward without a note only over one without words; an empty draft (a send id alone) leaves the other key's draft
   * as it was.
   */
  move(from: ChatKey, to: ChatKey): void {
    this.mine();
    if (from === to) return;
    const files = this.attached.get(from);
    if (files) {
      this.attached.delete(from);
      if (files.length || !this.attached.has(to)) this.attached.set(to, files);
      this.recountFiles();
    }
    const draft = this.drafts.get(from);
    if (!draft) return;
    this.drafts.delete(from);
    const forward = !!draft.forward && !this.drafts.get(to)?.body.trim();
    if (!this.drafts.has(to) || !!draft.body.trim() || !!files?.length || forward) this.drafts.set(to, draft);
    this.changed();
  }

  /** The first words of a chat's draft, on one line ("Concept:" in the list); null without text. */
  preview(key: ChatKey): string | null {
    this.mine();
    return previewOf(this.drafts.get(key));
  }

  /** The files a chat's writing bar holds (memory only: gone after a reload); empty without any. */
  filesOf(key: ChatKey): readonly File[] {
    this.mine();
    return this.attached.get(key) ?? [];
  }

  /** The files of a chat's writing bar: kept in memory while the app is open (a reload would lose them: `unsaved`). */
  setFiles(key: ChatKey, files: readonly File[]): void {
    this.mine();
    if (files.length) this.attached.set(key, [...files]);
    else if (!this.attached.delete(key)) return;
    this.recountFiles();
  }

  /**
   * The id the next send from this chat goes out with: the draft's own (made and kept now when it has none), so a
   * repeated try of the same text carries the same id (be-contract 4.2).
   */
  clientIdOf(key: ChatKey): string {
    this.mine();
    const draft = this.drafts.get(key);
    if (draft) return draft.clientId;
    const id = newClientId();
    this.drafts.set(key, { ...EMPTY_DRAFT, at: Date.now(), clientId: id });
    this.changed(false);
    return id;
  }

  /** A new send id for a chat's draft: after an undo or "Bewerken" the text that comes back is a new send. */
  renewClientId(key: ChatKey): string {
    this.mine();
    const id = newClientId();
    const draft = this.drafts.get(key);
    this.drafts.set(key, { ...(draft ?? EMPTY_DRAFT), at: Date.now(), clientId: id });
    this.changed(false);
    return id;
  }

  /** A send the server does not have yet (a reload would lose it): set by MailOutbox. */
  holdOutbox(held: boolean): void {
    this.outbox.set(held);
  }

  /** Writes what waits at once (the page is hidden or left). */
  flush(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.write();
  }

  /* ------------------------------------------------------------ inside */

  /** The drafts are those of whoever is signed in now: another person, or nobody, starts with their own (or none). */
  private mine(user: string | null = untracked(() => this.auth.user()?.username ?? null)): void {
    if (user === this.owner) return;
    /* What the last user typed is written under their own key before the map changes hands. */
    this.flush();
    this.owner = user;
    this.drafts.clear();
    this.attached.clear();
    this.recountFiles();
    this.readStored(false);
    /* What was just read is on the device: only a change after this moment counts as not written yet. */
    this.writtenAt = Date.now();
    this.changes.update((count) => count + 1);
  }

  private storeKey(): string | null {
    return this.owner ? STORE_PREFIX + this.owner : null;
  }

  /**
   * Takes the stored drafts of the signed-in user: at start, and when another tab wrote them (`other`). From another
   * tab its drafts win, except a draft changed here after this tab last wrote (it is not on the device yet: it stays,
   * and is written with the next write).
   */
  private readStored(other: boolean): void {
    const key = this.storeKey();
    if (!key) return;
    let stored: Record<string, StoredDraft> = {};
    try {
      const text = localStorage.getItem(key);
      if (text) stored = JSON.parse(text) as Record<string, StoredDraft>;
    } catch { /* unreadable or blocked storage: the drafts in memory stay as they are */ return; }
    const unwritten = other ? [...this.drafts.entries()].filter(([, draft]) => draft.at > this.writtenAt) : [];
    this.drafts.clear();
    for (const [chat, draft] of Object.entries(stored ?? {})) {
      if (draft && typeof draft === 'object' && typeof draft.body === 'string') {
        this.drafts.set(chat, {
          ...EMPTY_DRAFT, ...draft, at: Number(draft.at) || 0,
          clientId: typeof draft.clientId === 'string' && draft.clientId ? draft.clientId : newClientId(),
        });
      }
    }
    for (const [chat, draft] of unwritten) {
      const theirs = this.drafts.get(chat);
      if (!theirs || theirs.at < draft.at) this.drafts.set(chat, draft);
    }
    if (!other) return;
    this.changes.update((count) => count + 1);
  }

  private changed(previewMoved = true): void {
    if (previewMoved) this.changes.update((count) => count + 1);
    clearTimeout(this.timer);
    this.writing.set(true);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.write();
    }, WRITE_MS);
  }

  /** The map to the device: the newest first, at most MOST_DRAFTS and MOST_CHARS of JSON. */
  private write(): void {
    this.writing.set(false);
    this.writtenAt = Date.now();
    const key = this.storeKey();
    if (!key) return;
    const kept = [...this.drafts.entries()].filter(([, draft]) => worthKeeping(draft)).sort((a, b) => b[1].at - a[1].at).slice(0, MOST_DRAFTS);
    let text = JSON.stringify(Object.fromEntries(kept));
    while (text.length > MOST_CHARS && kept.length) {
      kept.pop();
      text = JSON.stringify(Object.fromEntries(kept));
    }
    try {
      if (kept.length) localStorage.setItem(key, text);
      else localStorage.removeItem(key);
    } catch { /* storage full or blocked: the drafts stay in memory for this session */ }
  }

  private recountFiles(): void {
    this.files.set(this.attached.size > 0);
  }
}

const EMPTY_DRAFT: ChatDraft = {
  body: '', target: null, held: null, subject: '', to: null, cc: null, from: null, lang: null, aside: null, picked: null, bcc: null, reply: null,
  forward: null, fileNames: [],
};

/** The first words of a draft on one line; null without text. */
function previewOf(draft: ChatDraft | null | undefined): string | null {
  const body = draft?.body.replace(/\s+/g, ' ').trim();
  /* (list-model cuts a full-length one back to a word, with an ellipsis: that code stays out of the mail shell) */
  return body ? body.slice(0, PREVIEW_CHARS) : null;
}

/** A draft worth a place on the device: text, or a choice of where it goes (a send id alone is not). */
function worthKeeping(draft: ChatDraft): boolean {
  return !!draft.body.trim() || !!draft.subject.trim() || draft.target !== null || !!draft.to || !!draft.cc || !!draft.from || !!draft.lang || !!draft.aside
    || !!draft.bcc?.length || !!draft.reply || !!draft.fileNames?.length;
}
