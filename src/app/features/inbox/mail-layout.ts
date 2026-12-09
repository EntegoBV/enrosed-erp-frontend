import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject } from '@angular/core';
import type { Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';

/** How the mail app lays out a list beside a chat or a card on an open iPhone Duo. */
export type MailSplit = 'hinge' | 'wide';

/**
 * The mail split's layout (round 8): whether the open iPhone Duo shows the mail list beside a chat or a relation card.
 * - 'hinge': held sideways (DuoCanvas 'side'); the two meet on the hinge, the list's column ending at
 *   calc(var(--hinge-x) - var(--safe-l, 0px)) from the content's left edge.
 * - 'wide': upright (DuoCanvas 'up'); the list a 320 px column beside the chat (decision 2).
 * - null: one level at a time (folded, any other phone), on the desk, and in Enrosed Mail's detail web view
 *   (<html data-host-role="detail">: that view only ever shows the chat or the card).
 * <html data-mail-split="hinge|wide"> says the same to the mail stylesheets while a mail page is open; they compute the
 * columns inside their own rules (no variables here), and the mail pages register their joined screens themselves
 * (NavHistory.join). Lazy: only the mail pages inject it, never an initial-bundle file.
 */
@Injectable({ providedIn: 'root' })
export class MailLayout {
  private readonly canvas = inject(DuoCanvas);
  private readonly desktop = inject(DesktopViewport);
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly router = inject(Router);

  readonly split: Signal<MailSplit | null> = computed(() => {
    const pose = this.canvas.pose();
    if (this.desktop.active() || this.root.getAttribute('data-host-role') === 'detail') return null;
    return pose === 'side' ? 'hinge' : pose === 'up' ? 'wide' : null;
  });

  /** The settled URL: the mark stays on <html> only while a mail page is open (the service outlives the mail app). */
  private readonly url = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );

  constructor() {
    effect(() => {
      const split = this.split();
      const mail = /^\/mail(?:[/?#]|$)/.test(this.url());
      if (split && mail) this.root.setAttribute('data-mail-split', split);
      else this.root.removeAttribute('data-mail-split');
    });
  }
}
