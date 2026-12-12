import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { typing } from '../../../core/platform/duo-canvas';

/** A keyboard is at least this tall; less is a browser bar sliding in or out. */
const KEYBOARD_PX = 80;
/** iOS moves the visual viewport a moment after a field takes or loses the focus: look again then. */
const FOCUS_LOOKS_MS = [120, 360];

/**
 * A home-screen launch can report an old, shorter Safari visual viewport until
 * the first resume. Leave the resting PWA pinned to the layout viewport in CSS.
 * Browser chrome, zoom and a keyboard still need the visible height and offset.
 */
@Injectable({ providedIn: 'root' })
export class MailViewport {
  private readonly view = inject(DOCUMENT).defaultView;
  private readonly up = signal(false);
  /** A touch keyboard is up. */
  readonly keyboard: Signal<boolean> = this.up.asReadonly();

  /** Starts following the visual viewport for `box`; the returned function stops. */
  start(box: HTMLElement): () => void {
    const view = this.view;
    if (!view) return () => undefined;
    const viewport = view.visualViewport;
    const touch = view.matchMedia('(hover: none)');
    const installed = view.matchMedia('(display-mode: standalone)');
    /* Strip mode's rules (the Duo's strip as an inset): a chunk of their own, on touch screens only. */
    if (touch.matches) void import('./mail-strip');
    let frame = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let last = '';
    /* The window at the last look while no field had the focus: a keyboard that shrinks the layout viewport itself (the
       visual viewport shrinks with it, so the first test never fires) shows as the window's height dropping at the same
       width while a field is in use (duo-canvas.ts `typing`). ux4: the last look BEFORE the focus, not the first after
       it (a keyboard already up when a field took the focus was missed: no is-kb, the writing row under iOS's bar). */
    let at: number[] | null = null;
    const write = (): void => {
      frame = 0;
      const inner = view.innerHeight;
      const standalone = !box.hasAttribute('data-hosted') &&
        (installed.matches || (view.navigator as Navigator & { standalone?: boolean }).standalone === true);
      // typing() is a Duo-only latch. Also handle ordinary iPhones and a focused
      // editor restored before our focus listeners were attached.
      const editing = !!view.document.activeElement?.matches(
        'textarea,[contenteditable=true],input:not([type=checkbox],[type=radio],[type=button],[type=file],[type=submit],[type=range],[type=color])',
      );
      const zoomed = !!viewport && Math.abs(viewport.scale - 1) > .01;
      const fill = standalone && !zoomed && !editing;
      const height = viewport && viewport.height > 0 ? Math.min(viewport.height, inner) : inner;
      const top = viewport ? Math.max(0, viewport.offsetTop) : 0;
      if (!typing() && !editing) at = [view.innerWidth, inner];
      const keyboard = touch.matches && !zoomed && !fill &&
        (inner - height >= KEYBOARD_PX || ((editing || typing()) && !!at && at[0] === view.innerWidth && at[1] - inner >= KEYBOARD_PX));
      const now = fill ? 'fill' : `${Math.round(height * 100) / 100}|${Math.round(top * 100) / 100}|${keyboard}`;
      if (now === last) return;
      last = now;
      box.classList.toggle('mf-fill', fill);
      if (fill) {
        box.style.removeProperty('--mf-vvh');
        box.style.removeProperty('--mf-vvt');
      } else {
        box.style.setProperty('--mf-vvh', `${Math.round(height * 100) / 100}px`);
        box.style.setProperty('--mf-vvt', `${Math.round(top * 100) / 100}px`);
      }
      box.classList.toggle('is-kb', keyboard);
      this.up.set(keyboard);
    };
    const schedule = (): void => {
      if (!frame) frame = view.requestAnimationFrame(write);
    };
    const settle = (): void => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      schedule();
      for (const delay of FOCUS_LOOKS_MS) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          schedule();
        }, delay);
        timers.add(timer);
      }
    };
    const stop = new AbortController();
    const options = { signal: stop.signal, passive: true };
    viewport?.addEventListener('resize', schedule, options);
    viewport?.addEventListener('scroll', schedule, options);
    view.addEventListener('resize', schedule, options);
    view.addEventListener('orientationchange', settle, options);
    view.addEventListener('pageshow', settle, options);
    installed.addEventListener('change', settle, options);
    view.document.addEventListener('visibilitychange', () => {
      if (view.document.visibilityState === 'visible') settle();
    }, options);
    view.document.addEventListener('focusin', settle, options);
    view.document.addEventListener('focusout', settle, options);
    write();
    settle();
    return () => {
      stop.abort();
      if (frame) view.cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      box.style.removeProperty('--mf-vvh');
      box.style.removeProperty('--mf-vvt');
      box.classList.remove('is-kb', 'mf-fill');
      this.up.set(false);
    };
  }
}
