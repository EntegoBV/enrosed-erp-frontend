import { Injectable, computed, signal } from '@angular/core';
import type { ChatKey } from '../../../core/api/chat-api';
import { BULK_MOST } from '../data/bulk-api';

/**
 * ux3 (point D): the chat list's selection, one per visit of the Chats place (InboxPage provides it). On: rows toggle
 * instead of opening; the head says how many are chosen; Verwijderen and Spam act on them (ChatList). A long press on
 * touch, the avatar's ring or Shift-click with a pointer, or "Selecteren" in a menu starts it.
 */
@Injectable()
export class ChatSelect {
  readonly on = signal(false);
  readonly keys = signal<ReadonlySet<ChatKey>>(new Set<ChatKey>());
  readonly count = computed(() => this.keys().size);
  /** Where a Shift-click's range starts: the row chosen last. */
  private anchor: ChatKey | null = null;

  start(key: ChatKey | null = null): void {
    this.on.set(true);
    this.keys.set(new Set(key ? [key] : []));
    this.anchor = key;
  }

  has(key: ChatKey): boolean {
    return this.keys().has(key);
  }

  toggle(key: ChatKey): void {
    const next = new Set(this.keys());
    if (next.has(key)) next.delete(key);
    else if (next.size < BULK_MOST) next.add(key);
    this.keys.set(next);
    this.anchor = key;
  }

  /** Shift-click: every row from the last one chosen to this one, in the list's order, joins. */
  range(key: ChatKey, order: readonly ChatKey[]): void {
    const from = this.anchor ? order.indexOf(this.anchor) : -1;
    const to = order.indexOf(key);
    if (from < 0 || to < 0) {
      this.toggle(key);
      return;
    }
    const next = new Set(this.keys());
    for (const entry of order.slice(Math.min(from, to), Math.max(from, to) + 1)) if (next.size < BULK_MOST) next.add(entry);
    this.keys.set(next);
    this.anchor = key;
  }

  /** "Alles": every row in the list (at most 200); again with all of them chosen: none. */
  all(order: readonly ChatKey[]): void {
    const keys = this.keys();
    const shown = order.slice(0, BULK_MOST);
    this.keys.set(shown.length && shown.every((key) => keys.has(key)) ? new Set<ChatKey>() : new Set(shown));
  }

  /** Only these stay chosen (the ones a run could not do). */
  keep(keys: readonly ChatKey[]): void {
    this.keys.set(new Set(keys));
  }

  done(): void {
    this.on.set(false);
    this.keys.set(new Set<ChatKey>());
    this.anchor = null;
  }
}
