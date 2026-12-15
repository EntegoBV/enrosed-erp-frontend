import { Injectable, effect, inject, untracked } from '@angular/core';
import { FIRST_READ_MS } from './chat-opening';
import { Auth } from '../../../core/api/auth';
import { ChatApi, type ChatDetail, type ChatKey, type ChatMessage } from '../../../core/api/chat-api';

/** One request shape for the prefetch, first load and change check. Older
 * pages and explicit search jumps can still request a larger window. */
export const RECENT_MAIL = {limit:12, bodies:12, html:false, files:true} as const;

/** The chats kept: the twelve opened most recently. */
const MOST = 12;
/** A page a prefetch read in this long ago is as good as the chat's own first read: it is shown without a second one. */
const FRESH_MS = 3_000;

interface Cached {
  detail: ChatDetail;
  mails: ChatMessage[];
  /** When a prefetch read it in (ms); 0 for what the chat itself last showed. */
  read: number;
}

/**
 * The last pages of the chats opened most recently, in memory (round 9, web-architecture 4.13): a chat seen before is
 * drawn from here in the first frame of the push, and its refresh changes only what differs. Emptied when the signed-in
 * user changes, like the drafts. `prefetch(key)` reads a chat's first page in the background (a row hovered for 150 ms
 * with a pointer, a row pressed): reading in marks nothing read (only the chat itself does, when it shows). A read
 * still on its way is shared (`flying`): the chat that opens meanwhile waits for it instead of asking a second time.
 */
@Injectable({ providedIn: 'root' })
export class ChatCache {
  private readonly api = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly kept = new Map<ChatKey, Cached>();
  private readonly asking = new Map<ChatKey, Promise<ChatDetail | null>>();

  constructor() {
    effect(() => {
      this.auth.user();
      untracked(() => {
        this.kept.clear();
        this.asking.clear();
      });
    });
  }

  /** A chat's kept page; `fresh`: a prefetch read it in moments ago (shown as read, no second read needed). */
  get(key: ChatKey): { detail: ChatDetail; mails: ChatMessage[]; fresh: boolean } | null {
    const cached = this.kept.get(key);
    if (!cached) return null;
    /* The most recent use goes to the end: the oldest is the first to go. */
    this.kept.delete(key);
    this.kept.set(key, { ...cached, read: 0 });
    return { detail: cached.detail, mails: cached.mails, fresh: cached.read > 0 && Date.now() - cached.read < FRESH_MS };
  }

  /** A chat's kept mails without counting as a use. */
  peek(key: ChatKey): { mails: ChatMessage[] } | null {
    return this.kept.get(key) ?? null;
  }

  put(key: ChatKey, detail: ChatDetail, mails: ChatMessage[], read = 0): void {
    this.kept.delete(key);
    this.kept.set(key, { detail, mails, read });
    while (this.kept.size > MOST) {
      const oldest = this.kept.keys().next().value;
      if (oldest === undefined) break;
      this.kept.delete(oldest);
    }
  }

  /**
   * Reads a chat's first page into the cache, unless it is there or on its way: the page the chat itself asks for first
   * (with `fast` every stored body as text, and the stamp its refreshes ask with).
   */
  prefetch(key: ChatKey): void {
    if (this.kept.has(key) || this.asking.has(key)) return;
    const user = untracked(() => this.auth.user()?.username ?? null);
    const asked: Promise<ChatDetail | null> = this.api.detail(key, { ...RECENT_MAIL, stamp: '', timeoutMs: FIRST_READ_MS })
      .then((detail) => {
        /* Someone else signed in meanwhile: their cache starts empty. */
        if (this.asking.get(key) !== asked || detail?.chat.key !== key || user !== untracked(() => this.auth.user()?.username ?? null)) return null;
        if (!this.kept.has(key)) this.put(key, detail, detail.messages ?? [], Date.now());
        return detail;
      })
      .catch(() => null)
      .finally(() => { if (this.asking.get(key) === asked) this.asking.delete(key); });
    this.asking.set(key, asked);
  }

  /** The read of a chat's first page that is on its way (null: none, or it failed: the chat asks itself). */
  flying(key: ChatKey): Promise<ChatDetail | null> | null {
    return this.asking.get(key) ?? null;
  }

  drop(key: ChatKey): void {
    this.asking.delete(key);
    this.kept.delete(key);
  }
}
