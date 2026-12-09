import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ChatMessage } from '../../../core/api/chat-api';
import { InboxBody } from '../inbox-body';
import { MailIcon } from '../ui/mail-icon';

/**
 * The reader: one mail as it came (round 9, web-architecture 4.11). STUB of wave 1 with its final interface, so every
 * branch can open it from a bubble's "Volledige mail"; web-reader fills it (the bar, the zoom, html=0, the gallery, the
 * attachment tiles, the touch sheet). It lies over its pane (position: absolute; inset: 0): over the chat pane only with
 * two panes. The mail's HTML stays in InboxBody's sandboxed frame, unchanged.
 * Inputs: `mail` (required), `canReply` ("Beantwoorden"), `notice` (a Meldingen mail: "Afgehandeld").
 * Outputs: `closed` (Esc, the close button), `reply`, `archive`.
 */
@Component({
  selector: 'app-chat-reader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InboxBody, MailIcon],
  host: { role: 'dialog', 'aria-modal': 'true', '[attr.aria-label]': "mail().subject || 'Mail'", '(document:keydown.escape)': 'escape($event)' },
  template: `
    <header class="rd-bar">
      <button class="rd-disc" type="button" aria-label="Sluiten" (click)="closed.emit()"><app-mail-icon name="close" [size]="20" /></button>
      <span class="rd-who"><b>{{ sender() }}</b><small>{{ when() }}</small></span>
      @if (notice()) { <button class="rd-btn" type="button" (click)="archive.emit()">Afgehandeld</button> }
      @if (canReply()) { <button class="rd-btn rd-btn--accent" type="button" (click)="reply.emit(mail())">Beantwoorden</button> }
    </header>
    <div class="rd-scroll">
      <h1 class="rd-subject">{{ mail().subject || '(geen onderwerp)' }}</h1>
      <app-inbox-body [message]="mail()" [fit]="false" />
    </div>
  `,
  styles: `
    :host { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; background: var(--em-c-surface, #fff); color: var(--em-c-ink, #1a1614); }
    .rd-bar { display: flex; align-items: center; gap: 12px; flex: none; min-height: 60px; padding: var(--safe-t, 0px) 12px 0; border-bottom: 1px solid var(--em-c-hairline, #e9e3de); }
    .rd-disc { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--em-c-ink2, #4a423e); cursor: pointer; }
    .rd-who { display: grid; flex: 1; min-width: 0; }
    .rd-who b, .rd-who small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rd-who b { font-weight: 600; font-size: var(--em-fs-name, 16px); line-height: var(--em-lh-name, 22px); }
    .rd-who small { color: var(--em-c-muted, #736a64); font-size: var(--em-fs-caption, 12px); line-height: var(--em-lh-caption, 16px); }
    .rd-btn { min-height: 36px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--em-c-tile-on-theirs, #f4f1ed); color: var(--em-c-ink2, #4a423e); font-weight: 600; cursor: pointer; }
    .rd-btn--accent { background: var(--em-c-accent, #1f7a4d); color: #fff; }
    .rd-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 24px 24px; }
    .rd-subject { max-width: var(--em-sz-reader-max, 720px); margin: 20px auto 16px; font-size: var(--em-fs-title, 20px); line-height: var(--em-lh-title, 26px); font-weight: 700; }
    app-inbox-body { display: block; max-width: var(--em-sz-reader-max, 720px); margin: 0 auto; }
  `,
})
export class ChatReader {
  readonly mail = input.required<ChatMessage>();
  readonly canReply = input(false);
  readonly notice = input(false);
  readonly closed = output<void>();
  readonly reply = output<ChatMessage>();
  readonly archive = output<void>();

  readonly sender = computed(() => this.mail().from?.name || this.mail().from?.email || '');
  readonly when = computed(() => {
    const at = new Date(this.mail().sentAt);
    return Number.isNaN(at.getTime()) ? '' : at.toLocaleString('nl-BE', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  });

  escape(event: Event): void {
    if (event.defaultPrevented) return;
    event.preventDefault();
    this.closed.emit();
  }
}
