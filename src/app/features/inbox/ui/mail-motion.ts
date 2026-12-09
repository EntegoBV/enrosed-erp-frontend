import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, afterNextRender, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';

/** The reference's `move` (tokens.json motion.move): a row that moves, a row that leaves. */
const MOVE_MS = 240;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

/**
 * The mail app's two scripted moves (round 9, web-architecture 7.1, 6.11); every other move is CSS on mounted panes.
 * - `reduced`: prefers-reduced-motion (the token block already shortens every duration to 150 ms and drops the press
 *   scale; this says to scripts that nothing should travel).
 * - `flip(container, apply, keyAttribute)`: a list whose order changes (a chat that got mail goes to the top). The tops
 *   of the children that carry `keyAttribute` (default `data-key`) and stand in sight are recorded, `apply()` changes
 *   the data, and after the next render each moved child slides from its old place (transform only, `move`). Under
 *   reduced motion `apply()` runs alone.
 */
@Injectable({ providedIn: 'root' })
export class MailMotion {
  private readonly injector = inject(Injector);
  private readonly view = inject(DOCUMENT).defaultView;
  private readonly still = signal(false);
  readonly reduced: Signal<boolean> = this.still.asReadonly();

  constructor() {
    const query = this.view && typeof this.view.matchMedia === 'function' ? this.view.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (!query) return;
    this.still.set(query.matches);
    const change = (event: MediaQueryListEvent): void => this.still.set(event.matches);
    query.addEventListener('change', change);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', change));
  }

  flip(container: HTMLElement, apply: () => void, keyAttribute = 'data-key'): void {
    if (this.still() || typeof container.animate !== 'function') {
      apply();
      return;
    }
    const box = container.getBoundingClientRect();
    const before = new Map<string, number>();
    for (const child of Array.from(container.querySelectorAll<HTMLElement>(`[${keyAttribute}]`))) {
      const rect = child.getBoundingClientRect();
      if (rect.bottom < box.top - rect.height || rect.top > box.bottom + rect.height) continue;
      before.set(child.getAttribute(keyAttribute) ?? '', rect.top);
    }
    apply();
    afterNextRender({
      read: () => {
        for (const child of Array.from(container.querySelectorAll<HTMLElement>(`[${keyAttribute}]`))) {
          const was = before.get(child.getAttribute(keyAttribute) ?? '');
          if (was === undefined) continue;
          const moved = was - child.getBoundingClientRect().top;
          if (Math.abs(moved) < 1) continue;
          child.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: EASE });
        }
      },
    }, { injector: this.injector });
  }
}
