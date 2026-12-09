import { Injectable, effect, inject, untracked } from '@angular/core';
import { Auth } from '../../../core/api/auth';
import { ChatApi, type ChatDetail, type ChatKey, type ChatMessage } from '../../../core/api/chat-api';
import { MailStore } from '../mail-store';

/** The chats kept: the twelve opened most recently. */
const MOST = 12;

interface Cached {
  detail: ChatDetail;
  mails: ChatMessage[];
}

/**
 * The last pages of the chats opened most recently, in memory (round 9, web-architecture 4.13): a chat seen before is
 * drawn from here in the first frame of the push, and its refresh changes only what differs. Emptied when the signed-in
 * user changes, like the drafts. `prefetch(key)` reads a chat's first page in the background (a row hovered for 150 ms
 * with a pointer): reading in marks nothing read (only the chat itself does, when it shows).
 */
@Injectable({ providedIn: 'root' })
export class ChatCache {
  private readonly api = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly store = inject(MailStore);
  private readonly kept = new Map<ChatKey, Cached>();
  private readonly asking = new Set<ChatKey>();

  constructor() {
    effect(() => {
      this.auth.user();
      untracked(() => this.kept.clear());
    });
  }

  get(key: ChatKey): { detail: ChatDetail; mails: ChatMessage[] } | null {
    const cached = this.kept.get(key);
    if (!cached) return null;
    /* The most recent use goes to the end: the oldest is the first to go. */
    this.kept.delete(key);
    this.kept.set(key, cached);
    return cached;
  }

  put(key: ChatKey, detail: ChatDetail, mails: ChatMessage[]): void {
    this.kept.delete(key);
    this.kept.set(key, { detail, mails });
    while (this.kept.size > MOST) {
      const oldest = this.kept.keys().next().value;
      if (oldest === undefined) break;
      this.kept.delete(oldest);
    }
  }

  /** Reads a chat's first page into the cache, unless it is there or on its way. With `fast`: every stored body as text. */
  prefetch(key: ChatKey): void {
    if (this.kept.has(key) || this.asking.has(key)) return;
    this.asking.add(key);
    const fast = this.store.can('fast');
    const asked = fast ? this.api.detail(key, { bodies: 40, html: false, files: true }) : this.api.detail(key);
    void asked.then((detail) => {
      if (!this.kept.has(key)) this.put(key, detail, detail.messages);
    }).catch(() => undefined).finally(() => this.asking.delete(key));
  }

  drop(key: ChatKey): void {
    this.kept.delete(key);
  }
}
