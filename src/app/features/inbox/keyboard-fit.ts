import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/** A visual viewport this much shorter than the window is a keyboard (iOS shortens only the visual viewport). */
const KEYBOARD_PX = 80;
/** Under this visible height a search sheet takes the whole screen, as Messages' new message does. */
const SHORT_PX = 500;

/**
 * A search sheet above the keyboard (round 8, P28; the people picker and Koppelen): placed on the sheet's content root,
 * it marks the sheet's .overlay while a keyboard stands, so the sheet's own rules can keep the card in the part of the
 * screen the keyboard leaves:
 * - .is-kb, with --kb-vv-h (the visible height) and --kb-vv-top (where the visible part starts), while the visual
 *   viewport is 80 px or more shorter than the window;
 * - .is-kb-short as well while that visible height is under 500 px.
 * It follows the visual viewport's resize and scroll and the focus coming and going (iOS shortens the viewport a moment
 * after the focus, and lengthens it a moment after the blur). Nothing without a visual viewport; everything it set goes
 * when the sheet does.
 */
@Directive({ selector: '[appKeyboardFit]' })
export class KeyboardFit {
  constructor() {
    const doc = inject(DOCUMENT);
    const view = doc.defaultView;
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const viewport = view?.visualViewport ?? null;
    if (!view || !viewport) return;
    let overlay: HTMLElement | null = null;
    let frame = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const clear = (): void => {
      if (!overlay) return;
      overlay.classList.remove('is-kb', 'is-kb-short');
      overlay.style.removeProperty('--kb-vv-h');
      overlay.style.removeProperty('--kb-vv-top');
    };
    const fit = (): void => {
      frame = 0;
      overlay ??= host.closest<HTMLElement>('.overlay');
      if (!overlay) return;
      const height = viewport.height;
      if (view.innerHeight - height < KEYBOARD_PX) { clear(); return; }
      overlay.classList.add('is-kb');
      overlay.classList.toggle('is-kb-short', height < SHORT_PX);
      overlay.style.setProperty('--kb-vv-h', `${Math.round(height)}px`);
      overlay.style.setProperty('--kb-vv-top', `${Math.round(Math.max(0, viewport.offsetTop))}px`);
    };
    const schedule = (): void => { if (!frame) frame = view.requestAnimationFrame(fit); };
    /* The keyboard comes and goes a little after the focus does: look again then. */
    const later = (): void => {
      schedule();
      for (const delay of [120, 360]) {
        const timer = setTimeout(() => { timers.delete(timer); schedule(); }, delay);
        timers.add(timer);
      }
    };

    afterNextRender(() => {
      viewport.addEventListener('resize', schedule);
      viewport.addEventListener('scroll', schedule);
      doc.addEventListener('focusin', later);
      doc.addEventListener('focusout', later);
      fit();
    });
    inject(DestroyRef).onDestroy(() => {
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      doc.removeEventListener('focusin', later);
      doc.removeEventListener('focusout', later);
      view.cancelAnimationFrame(frame);
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      /* A sheet on its way out keeps its place while it leaves (its overlay goes with it); one that stays is set back. */
      queueMicrotask(() => { if (overlay?.isConnected && !overlay.closest('.mo-leaving')) clear(); });
    });
  }
}
