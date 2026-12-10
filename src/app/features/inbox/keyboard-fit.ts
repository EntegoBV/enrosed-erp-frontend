import { ChangeDetectionStrategy, Component, DestroyRef, Directive, ElementRef, ViewEncapsulation, afterNextRender, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/**
 * The rules the two search sheets of the mail app share ("Nieuw bericht" and Koppelen), once: each renders this
 * carrier (hidden; encapsulation off, every selector under app-mail-app). Round 9 (web-architecture 8.7):
 * - on touch the kit's search field (.mu-field, 36 high) takes 44 to press: a 4 px strip above and below it that
 *   belongs to its label (outside the input, so a tap in the text still places the cursor);
 * - above a keyboard (KeyboardFit below marks the sheet's .overlay): the card stands from the top of what is
 *   visible, never under the keyboard. !important: a keyboard is a passing state over every pose's own placement
 *   (S/host-r5/_fold-sheets.scss included; the Duo's pages keep their sides). The native title and items stand aside
 *   while a sheet is open (the contract's overlay): a strip pose of the host starts at 24 pt. In a short visible height
 *   (not on the open Duo's two pages, where a card keeps its page) the whole screen, without grab and title row.
 * What each sheet shows above the keyboard (its field row, its lines, its foot) stays in its own rules.
 */
@Component({
  selector: 'app-search-sheet-styles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '',
  styles: `
    app-search-sheet-styles{display:none}
    app-mail-app:not(.mail--desk) :is(app-chat-picker,app-inbox-link-sheet) .mu-field::before,app-mail-app:not(.mail--desk) :is(app-chat-picker,app-inbox-link-sheet) .mu-field::after{content:'';position:absolute;inset:-4px 0 auto;height:4px}
    app-mail-app:not(.mail--desk) :is(app-chat-picker,app-inbox-link-sheet) .mu-field::after{inset:auto 0 -4px}
    app-mail-app .overlay.is-kb{align-items:flex-start!important;padding-top:calc(var(--kb-vv-top,0px) + var(--safe-t,0px) + 6px)!important}
    :root[data-host][data-host-strip] app-mail-app .overlay.is-kb{--safe-t:24px}
    app-mail-app .overlay.is-kb>.sheet{max-height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px) - 12px)!important}
    app-mail-app .overlay.is-kb .sheet__head{min-height:44px;padding-block:0}
    :root:not([data-duo-open='side']) app-mail-app .overlay.is-kb-short{padding:calc(var(--kb-vv-top,0px) + var(--safe-t,0px)) env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)!important}
    :root:not([data-duo-open='side']) app-mail-app .overlay.is-kb-short>.sheet{width:100%;max-width:none!important;height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px));max-height:none!important;border-radius:0!important}
    app-mail-app .overlay.is-kb-short :is(.sheet__grab,.sheet__head){display:none}
  `,
})
export class SearchSheetStyles {}

/** A visual viewport this much shorter than the window is a keyboard (iOS shortens only the visual viewport). */
const KEYBOARD_PX = 80;
/** Under this visible height a search sheet takes the whole screen, as Messages' new message does. */
const SHORT_PX = 500;

/**
 * A search sheet above the keyboard (round 8, P28; the people picker and Koppelen): placed on the sheet's content root,
 * it marks the sheet's .overlay while a keyboard stands, so the rules of SearchSheetStyles above and the sheet's own
 * can keep the card in the part of the screen the keyboard leaves:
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
