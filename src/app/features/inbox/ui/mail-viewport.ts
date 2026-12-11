import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { typing } from '../../../core/platform/duo-canvas';

/** A keyboard is at least this tall; less is a browser bar sliding in or out. */
const KEYBOARD_PX = 80;
/** iOS moves the visual viewport a moment after a field takes or loses the focus: look again then. */
const FOCUS_LOOKS_MS = [120, 360];

/**
 * The visual viewport, for the mail app's box (round 9, web-architecture 4.6). The shell (app-mail-app) is a fixed box
 * that follows what is visible: on the visual viewport's resize and scroll, and 120 ms and 360 ms after a focus change,
 * once per frame, this writes on the box:
 * - `--mf-vvh`: the visual viewport's height, `--mf-vvt`: its offsetTop;
 * - the class `is-kb` while a touch screen's visual viewport is 80 px or more shorter than the window (a keyboard), or
 *   while a text field has the focus and the window is 80 px or more lower than before the focus, at the same width (a
 *   keyboard that shrinks the layout viewport, 2026-12-10).
 * That is all the script there is for the keyboard: the box shrinks to what is visible, every pane with it, the writing
 * bar stands on the keyboard, the bottom-anchored chat keeps its newest mail in sight.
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
      /* Never taller than the window (a stale visual viewport would put the box's foot under the keyboard). */
      const height = viewport ? Math.min(viewport.height, inner) : inner;
      const top = viewport ? Math.max(0, viewport.offsetTop) : 0;
      if (!typing()) at = [view.innerWidth, inner];
      const keyboard = touch.matches && (inner - height >= KEYBOARD_PX || (typing() && !!at && at[0] == view.innerWidth && at[1] - inner >= KEYBOARD_PX));
      const now = `${Math.round(height * 100) / 100}|${Math.round(top * 100) / 100}|${keyboard}`;
      if (now === last) return;
      last = now;
      box.style.setProperty('--mf-vvh', `${Math.round(height * 100) / 100}px`);
      box.style.setProperty('--mf-vvt', `${Math.round(top * 100) / 100}px`);
      box.classList.toggle('is-kb', keyboard);
      this.up.set(keyboard);
    };
    const schedule = (): void => {
      if (!frame) frame = view.requestAnimationFrame(write);
    };
    const focused = (): void => {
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
    view.addEventListener('orientationchange', schedule, options);
    view.document.addEventListener('focusin', focused, options);
    view.document.addEventListener('focusout', focused, options);
    write();
    return () => {
      stop.abort();
      if (frame) view.cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      box.style.removeProperty('--mf-vvh');
      box.style.removeProperty('--mf-vvt');
      box.classList.remove('is-kb');
      this.up.set(false);
    };
  }
}
