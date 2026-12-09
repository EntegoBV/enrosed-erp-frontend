import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import type { InboxAttachment } from '../../../core/api/inbox-api';
import { MailIcon } from '../ui/mail-icon';
import { MailMedia } from './mail-media';

/**
 * The pictures of a chat, one at a time (round 9, web-architecture 4.11). STUB of wave 1 with its final interface;
 * web-reader fills it (the chat's files with `fast`, swipe, the drag down, the fade). It lies over its pane.
 * Inputs: `photos` (required), `start` (the index shown first). Output: `closed` (Esc, the close button).
 */
@Component({
  selector: 'app-chat-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  host: { role: 'dialog', 'aria-modal': 'true', 'aria-label': "Foto's", '(document:keydown)': 'key($event)' },
  template: `
    <button class="gl-close" type="button" aria-label="Sluiten" (click)="closed.emit()"><app-mail-icon name="close" [size]="22" /></button>
    @if (url(); as src) { <img class="gl-img" [src]="src" [alt]="photos()[at()]?.fileName ?? ''" /> }
    @else { <p class="gl-name">{{ photos()[at()]?.fileName }}</p> }
    @if (photos().length > 1) {
      <button class="gl-step gl-step--back" type="button" aria-label="Vorige" (click)="step(-1)"><app-mail-icon name="back" [size]="24" /></button>
      <button class="gl-step gl-step--next" type="button" aria-label="Volgende" (click)="step(1)"><app-mail-icon name="forward" [size]="24" /></button>
    }
  `,
  styles: `
    :host { position: absolute; inset: 0; z-index: 21; display: grid; place-items: center; background: rgba(26, 22, 20, .92); color: #fff; }
    .gl-img { max-width: calc(100% - 96px); max-height: calc(100% - 96px); object-fit: contain; }
    .gl-name { font-size: 15px; }
    .gl-close, .gl-step { position: absolute; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: rgba(255, 255, 255, .14); color: #fff; cursor: pointer; }
    .gl-close { top: calc(var(--safe-t, 0px) + 12px); right: 12px; }
    .gl-step { top: 50%; transform: translateY(-50%); }
    .gl-step--back { left: 12px; }
    .gl-step--next { right: 12px; }
  `,
})
export class ChatGallery {
  private readonly media = inject(MailMedia);
  readonly photos = input.required<readonly InboxAttachment[]>();
  readonly start = input(0);
  readonly closed = output<void>();
  readonly at = signal(0);
  readonly url = signal<string | null>(null);

  constructor() {
    effect(() => this.at.set(Math.min(Math.max(0, this.start()), Math.max(0, this.photos().length - 1))));
    effect(() => {
      const file = this.photos()[this.at()];
      this.url.set(null);
      if (file) void this.media.full(file).then((url) => { if (this.photos()[this.at()] === file) this.url.set(url); });
    });
  }

  step(by: number): void {
    const count = this.photos().length;
    if (count) this.at.update((at) => (at + by + count) % count);
  }

  key(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); this.closed.emit(); }
    else if (event.key === 'ArrowLeft') this.step(-1);
    else if (event.key === 'ArrowRight') this.step(1);
  }
}
