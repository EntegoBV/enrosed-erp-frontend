import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, effect, inject, input, untracked } from '@angular/core';
import { MailLayout } from '../mail-layout';

/** What the writer sheet reads on the writing bar (ChatComposer is this; a type, so the two files make no cycle). */
export interface WriterSheetHost {
  sheetTitle(): string;
  closeSheet(): void;
}

/** A pull this far down (px), or a quick flick, closes the sheet. */
const CLOSE_AT = 72;
const FLICK = 0.6;
/**
 * Fix round (F4): below this visible height (the folded Duo sideways with its keyboard up: 190) the sheet drops the
 * conversation kept above it and its grabber row (⌄ moves beside Send), so the field keeps three lines or more.
 */
const LOW_PX = 300;

/**
 * The folded Duo's writer sheet (UX round, point 6.3): Emre's "iOS-venster naar boven ... de volledige breedte". On a
 * folded Duo outside the native app, a press in the writing field turns the bar itself into a sheet that slides up over
 * the whole width (x 0 to the page's right edge, into the strip when the page has one) and stands on the keyboard; the
 * conversation stays in sight above it, dimmed. This component adds only the sheet's own parts: the dimmed conversation
 * (a press closes), the sheet's ground, the grabber with the chat's name (a pull down closes). The field, "+", Send and
 * Claude are the bar's own (one draft, one outbox, one undo): writer-sheet.scss lays them out while this is in the bar.
 * Lazy: the bar creates it through @defer only when the sheet opens.
 */
@Component({
  selector: 'app-writer-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './writer-sheet.scss',
  template: `
    <div class="ws__scrim" aria-hidden="true" (pointerdown)="$event.preventDefault()" (click)="bar().closeSheet()"></div>
    <div class="ws__ground" aria-hidden="true"></div>
    <div class="ws__head" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)">
      <span class="ws__grab" aria-hidden="true"></span>
      <b class="ws__title">{{ bar().sheetTitle() }}</b>
      <button class="ws__close" type="button" aria-label="Sluiten" (pointerdown)="$event.preventDefault(); $event.stopPropagation()" (click)="bar().closeSheet()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>
    </div>
  `,
})
export class WriterSheet {
  readonly bar = input.required<WriterSheetHost>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private start: { y: number; at: number; id: number } | null = null;

  constructor() {
    /* A low screen (sideways with the keyboard up): the sheet is all field (is-low on the bar, writer-sheet.scss). */
    const view = typeof window === 'undefined' ? null : window.visualViewport;
    const low = (): void => {
      this.sheet()?.classList.toggle('is-low', (view?.height ?? window.innerHeight) < LOW_PX);
    };
    /*
     * Fix round (F1, to be confirmed on his Duo only): Safari's home-screen app keeps the page out of the folded Duo's
     * right bar and paints that bar in the page's background colour. While the sheet is open, that colour is the
     * sheet's ground, so the bar can read as the sheet's own edge. Not where the page has the strip (the sheet runs
     * into it there). The colours as they stood come back when the sheet goes.
     */
    const root = document.documentElement;
    const painted: [HTMLElement, string][] = [];
    afterNextRender(() => {
      low();
      view?.addEventListener('resize', low);
      window.addEventListener('resize', low);
      const ground = this.host.nativeElement.querySelector<HTMLElement>('.ws__ground');
      const colour = ground ? getComputedStyle(ground).backgroundColor : '';
      if (colour && root.hasAttribute('data-duo') && !root.hasAttribute('data-side-strip')) {
        for (const element of [root, document.body]) {
          painted.push([element, element.style.backgroundColor]);
          element.style.backgroundColor = colour;
        }
      }
    });
    inject(DestroyRef).onDestroy(() => {
      view?.removeEventListener('resize', low);
      window.removeEventListener('resize', low);
      this.sheet()?.classList.remove('is-low');
      for (const [element, before] of painted) element.style.backgroundColor = before;
    });
    /* Unfolded or turned into a pose with room (the open Duo, a desk window): the sheet goes, the bar is inline again. */
    const layout = inject(MailLayout);
    effect(() => {
      const state = layout.state();
      if (state !== 'stack' && state !== 'compact') untracked(() => this.bar().closeSheet());
    });
  }

  /** The bar (the sheet): the pull moves its parts, not the dimmed conversation. */
  private sheet(): HTMLElement | null {
    return this.host.nativeElement.parentElement;
  }

  down(event: PointerEvent): void {
    if (event.button !== 0) return;
    /* The text keeps the focus (and the keyboard stays up) while the sheet is pulled. */
    event.preventDefault();
    this.start = { y: event.clientY, at: performance.now(), id: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.sheet()?.classList.add('is-pulled');
  }

  move(event: PointerEvent): void {
    if (!this.start || event.pointerId !== this.start.id) return;
    const dy = Math.max(0, event.clientY - this.start.y);
    this.sheet()?.style.setProperty('--ws-pull', `${dy}px`);
  }

  up(event: PointerEvent): void {
    if (!this.start || event.pointerId !== this.start.id) return;
    const dy = Math.max(0, event.clientY - this.start.y);
    const speed = dy / Math.max(1, performance.now() - this.start.at);
    this.start = null;
    const sheet = this.sheet();
    sheet?.classList.remove('is-pulled');
    sheet?.style.removeProperty('--ws-pull');
    if (event.type === 'pointerup' && (dy > CLOSE_AT || (dy > 16 && speed > FLICK))) this.bar().closeSheet();
  }
}
