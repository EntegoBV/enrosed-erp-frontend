import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, effect, inject, input, untracked } from '@angular/core';
import { DuoCanvas } from '../../../core/platform/duo-canvas';
import { MailLayout } from '../mail-layout';

/** What the writer sheet reads on the writing bar (ChatComposer is this; a type, so the two files make no cycle). */
export interface WriterSheetHost {
  sheetTitle(): string;
  closeSheet(): void;
  /** ux3, point C: the subject line in the sheet's head (in the place of the chat's name). */
  subjectLine(): { text: string; empty: boolean };
  subjectEditing(): boolean;
  subjectValue(): string;
  editSubject(): void;
  typedSubject(value: string): void;
  doneSubject(value: string): void;
  /** "Nieuw onderwerp: dit wordt een nieuw gesprek" under the subject, when an answer's subject is changed. */
  subjectNote(): string | null;
  focus(): void;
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
    <div class="ws__scrim" aria-hidden="true" (mousedown)="$event.preventDefault()" (click)="bar().closeSheet()"></div>
    <div class="ws__ground" aria-hidden="true"></div>
    <div class="ws__head" [attr.aria-label]="bar().sheetTitle()" role="group" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)">
      <span class="ws__grab" aria-hidden="true"></span>
      <!-- ux3 (point C): the subject in the chat name's place. A line until pressed, then the field: the sheet holds one
           text field otherwise, so iOS has no field above or below the text to step to. -->
      @if (bar().subjectEditing()) {
        <input class="ws__subj" type="text" maxlength="250" autocomplete="off" enterkeyhint="next" aria-label="Onderwerp" placeholder="Onderwerp"
               [value]="bar().subjectValue()" (pointerdown)="$event.stopPropagation()" (input)="bar().typedSubject($any($event.target).value)"
               (keydown)="subjectKey($event)" (blur)="bar().doneSubject($any($event.target).value)" />
      } @else {
        @let line = bar().subjectLine();
        <button class="ws__subj ws__subj--line" type="button" [class.is-empty]="line.empty" aria-label="Onderwerp wijzigen"
                (pointerdown)="$event.stopPropagation()" (mousedown)="$event.preventDefault()" (click)="bar().editSubject()">{{ line.text }}</button>
      }
      @if (bar().subjectNote(); as note) { <span class="ws__note" role="status">{{ note }}</span> }
      <button class="ws__close" type="button" aria-label="Sluiten" (pointerdown)="$event.stopPropagation()" (mousedown)="$event.preventDefault()" (click)="bar().closeSheet()">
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
     * ux2 (2026-12-10): the fix round's F1 lever (html and body took the sheet's near-white ground while it was open) is
     * gone. On his Duo the bar beside the page turned white while writing, and with the sheet left open on the open Duo
     * (below) the whole screen read as white. The page's ground stays the chat's.
     * The sheet belongs to the folded Duo: an unfold or a turn (another window width, or an open pose) closes it, also
     * when a keyboard that is still up makes the open Duo's window short.
     */
    const width = window.innerWidth;
    const resized = (): void => {
      low();
      if (window.innerWidth !== width || document.documentElement.hasAttribute('data-duo-open')) this.bar().closeSheet();
    };
    afterNextRender(() => {
      low();
      view?.addEventListener('resize', low);
      window.addEventListener('resize', resized);
    });
    inject(DestroyRef).onDestroy(() => {
      view?.removeEventListener('resize', low);
      window.removeEventListener('resize', resized);
      this.sheet()?.classList.remove('is-low');
    });
    /* Unfolded or turned into a pose with room (the open Duo, a desk window): the sheet goes, the bar is inline again. */
    const layout = inject(MailLayout);
    const canvas = inject(DuoCanvas);
    effect(() => {
      const state = layout.state();
      if ((state !== 'stack' && state !== 'compact') || canvas.pose()) untracked(() => this.bar().closeSheet());
    });
  }

  /** Enter goes on to the text (the subject line again); Esc too, without the change. */
  subjectKey(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') (event.target as HTMLInputElement).value = this.bar().subjectValue();
    this.bar().focus();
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
