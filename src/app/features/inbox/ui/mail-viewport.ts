import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { typing } from '../../../core/platform/duo-canvas';

/** A keyboard is at least this tall; less is a browser bar sliding in or out. */
const KEYBOARD_PX = 80;
/** The last sample also follows DuoCanvas's 600 ms focus latch. No continuous polling. */
const SETTLE_MS = [120, 360, 680];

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
       it (a keyboard already up when a field took the focus was missed: no is-kb, the writing row under iOS's bar).
       Per width (duo-web D5): a fold while writing brings a width whose resting height was taken at another; a width first
       seen while writing takes its first height (the fold comes before the keyboard). */
    const heights = new Map<number, number>();
    const write = (): void => {
      frame = 0;
      const inner = view.innerHeight;
      const hosted = box.hasAttribute('data-hosted');
      const standalone = !hosted &&
        (installed.matches || (view.navigator as Navigator & { standalone?: boolean }).standalone === true);
      // typing() is a Duo-only latch. Also handle ordinary iPhones and a focused
      // editor restored before our focus listeners were attached.
      const field = view.document.activeElement;
      const editing = !!field?.matches(
        'textarea,[contenteditable=true],input:not([type=checkbox],[type=radio],[type=button],[type=file],[type=submit],[type=range],[type=color])',
      ) && !field.closest('[inert]');
      const zoomed = !!viewport && Math.abs(viewport.scale - 1) > .01;
      const openDuo = !hosted && touch.matches && (box.dataset['layout'] === 'duo-side'
        || (box.dataset['layout'] === 'stack' && view.document.documentElement.dataset['duoOpen'] === 'up'));
      const height = viewport && viewport.height > 0 ? Math.min(viewport.height, inner) : inner;
      const seen = heights.get(view.innerWidth);
      /* A width first seen while writing in the home-screen app (a turn with the keyboard up): the screen's side for that
         orientation is the window at rest there (no browser bars); else the first height seen. */
      const short = Math.min(view.screen?.width || 0, view.screen?.height || 0);
      const guess = seen === undefined && editing && standalone && short > 0
        ? Math.max(inner, view.innerWidth > short + 1 ? short : Math.max(view.screen.width, view.screen.height)) : inner;
      if (seen === undefined || (!editing && (!typing() || inner > seen))) heights.set(view.innerWidth, seen === undefined ? guess : inner);
      const resting = heights.get(view.innerWidth) ?? inner;
      // A detached editor may leave both visualViewport readings frozen at the
      // keyboard bounds. Return both panes to CSS at rest: fixed in the PWA,
      // dynamic viewport units in Safari so the browser bars still take space.
      const rest = !zoomed && !editing && (standalone || openDuo);
      const keyboard = touch.matches && !zoomed && !rest &&
        (inner - height >= KEYBOARD_PX || ((editing || typing()) && resting - inner >= KEYBOARD_PX));
      // WebKit can restore height before offsetTop. A full-height, unzoomed
      // viewport cannot still be panned down by the keyboard's old offset.
      const offset = viewport ? Math.max(0, viewport.offsetTop) : 0;
      const top = openDuo && !zoomed && !keyboard ? Math.min(offset, inner - height) : offset;
      const now = rest ? (standalone ? 'fill' : 'dynamic') : `${Math.round(height * 100) / 100}|${Math.round(top * 100) / 100}|${keyboard}`;
      if (now === last) return;
      last = now;
      box.classList.toggle('mf-fill', rest && standalone);
      if (rest) {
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
      for (const delay of SETTLE_MS) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          schedule();
        }, delay);
        timers.add(timer);
      }
    };
    const stop = new AbortController();
    const options = { signal: stop.signal, passive: true };
    // Dismissing a split keyboard can keep a focused editor and deliver the
    // last viewport event before the geometry actually settles.
    const changed = touch.matches ? settle : schedule;
    viewport?.addEventListener('resize', changed, options);
    viewport?.addEventListener('scroll', changed, options);
    view.addEventListener('resize', changed, options);
    view.addEventListener('orientationchange', settle, options);
    view.addEventListener('pageshow', settle, options);
    installed.addEventListener('change', settle, options);
    view.document.addEventListener('visibilitychange', () => {
      if (view.document.visibilityState === 'visible') settle();
    }, options);
    view.document.addEventListener('focusin', settle, options);
    view.document.addEventListener('focusout', settle, options);
    // A route change can remove the focused editor without a focusout. The
    // shell reports main → list even when the two panes stay mounted.
    const pane = touch.matches ? new MutationObserver(settle) : null;
    pane?.observe(box, { attributeFilter: ['data-front', 'data-layout'] });
    write();
    settle();
    return () => {
      stop.abort();
      pane?.disconnect();
      if (frame) view.cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      box.style.removeProperty('--mf-vvh');
      box.style.removeProperty('--mf-vvt');
      box.classList.remove('is-kb', 'mf-fill');
      this.up.set(false);
    };
  }
}
