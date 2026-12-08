import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { ChatApi, type ChatKey } from '../../core/api/chat-api';
import type { InboxStaff, InboxState, InboxThreadRow } from '../../core/api/inbox-api';
import { InboxChat } from './inbox-chat';

/**
 * The place of the old conversation in the page of before round 7 (`/mail/<threadId>`): it shows the chat that
 * conversation belongs to, at the conversation's newest mail. Everything a conversation did now lives in
 * inbox-chat; what is kept here is only the surface that page binds (its inputs, its outputs, the methods it calls),
 * so the page keeps working until it draws `app-inbox-chat` itself. From then on this file has no user and goes.
 * `changed` and `loaded` carried a conversation's row; a chat has no such row, so they stay silent: that page reads
 * its list again on the server's change token anyway.
 */
@Component({
  selector: 'app-inbox-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InboxChat],
  host: { style: 'display:flex;flex-direction:column;min-width:0;min-height:100%' },
  template: `
    @if (target(); as chat) {
      <app-inbox-chat #chat style="flex:1" [chatKey]="chat.key" [focusMessage]="chat.messageId" [ownMore]="ownMore()" (moved)="moved($event)" />
    }
  `,
})
export class InboxThread {
  private readonly api = inject(ChatApi);
  private readonly chat = viewChild<InboxChat>('chat');

  readonly threadId = input.required<number>();
  readonly preview = input<InboxThreadRow | null>(null);
  readonly staff = input<readonly InboxStaff[]>([]);
  readonly manyMailboxes = input(false);
  readonly ownMore = input(false);
  readonly changed = output<InboxThreadRow>();
  readonly loaded = output<InboxThreadRow>();

  /** The chat the conversation belongs to, and the mail to open it at. */
  readonly target = signal<{ key: ChatKey; messageId: number | null } | null>(null);
  private version = 0;

  constructor() {
    effect(() => {
      const id = this.threadId();
      untracked(() => void this.load(id));
    });
  }

  async load(id: number = this.threadId()): Promise<void> {
    const version = ++this.version;
    this.target.set(null);
    try {
      const target = await this.api.ofThread(id);
      if (version === this.version) this.target.set(target);
    } catch { /* the page's own list says when the server is away */ }
  }

  async refresh(): Promise<void> {
    await this.chat()?.refresh();
  }

  reply(): void {
    this.chat()?.focusComposer();
  }

  /** The page's key E: Afgehandeld. The other two states have no control any more. */
  async setState(state: InboxState): Promise<void> {
    if (state === 'DONE') await this.chat()?.archive();
  }

  openMore(event: Event | null): void {
    this.chat()?.openMore(event);
  }

  /** The chat got another key (linked, unlinked, a first mail to a known relation): it is shown under that key from here on. */
  moved(key: ChatKey): void {
    this.target.set({ key, messageId: null });
  }
}
