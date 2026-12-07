import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ChatKey, ChatRow } from '../../core/api/chat-api';

/**
 * One chat: every mail with one correspondent in one view, with the writing bar under it (round 7). This file is the
 * agreed surface between the list (inbox-page) and the chat; the chat itself is built on top of it.
 *
 * Inputs: `chatKey` (required), `preview` (the row as the list knows it, shown while the chat loads), `focusMessage`
 * (a mail to scroll to: a search hit or an old link), `writing` (put the cursor in the writing bar when the chat
 * opens: a new chat), `ownMore` (a layout without a page bar for this chat: the head then carries the "..." itself).
 * Outputs: `changed` (the chat as a list row after anything changed: read, Afgehandeld, a sent mail, a link),
 * `moved` (the chat's key changed, e.g. after linking: the host goes to the new key), `closed` (the chat asks to be
 * left: after Afgehandeld on a phone).
 * Methods the host calls: `refresh()` (something changed on the server), `focusComposer()`, `archive()`,
 * `openMore(event)`.
 */
@Component({
  selector: 'app-inbox-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
export class InboxChat {
  readonly chatKey = input.required<ChatKey>();
  readonly preview = input<ChatRow | null>(null);
  readonly focusMessage = input<number | null>(null);
  readonly writing = input(false);
  readonly ownMore = input(false);
  readonly changed = output<ChatRow>();
  readonly moved = output<ChatKey>();
  readonly closed = output<void>();

  async refresh(): Promise<void> { /* built in round 7 */ }
  focusComposer(): void { /* built in round 7 */ }
  async archive(): Promise<void> { /* built in round 7 */ }
  openMore(event: Event | null): void { void event; }
}
