import { ChangeDetectionStrategy, Component, DestroyRef, Injectable, ViewEncapsulation, inject, signal } from '@angular/core';

/** What the bar says and does. */
export interface MailUndoRequest {
  /** "Afgehandeld · Rick" */
  text: string;
  /** Reopening within five seconds restores the exact state before handling. */
  handledKey?: string;
  undo: () => void | Promise<void>;
  /** Runs when the bar goes without an undo (its time is over, another bar took its place, the app closes). */
  commit?: () => void;
  /** How long it stands (D14: 5 s). */
  ms?: number;
}

interface ShownUndo extends MailUndoRequest {
  id: number;
  timer: ReturnType<typeof setTimeout>;
}

const UNDO_MS = 5000;
let serial = 0;

/**
 * The mail app's one undo bar (round 9, web-architecture 3.6, decision 14): "Afgehandeld · Rick" with "Ongedaan maken"
 * for 5 seconds, at the foot of the list column (above the tab bar where there is one), never over the writing bar.
 * One bar at a time: a second request commits the first. Sends have their own undo (the state line under the bubble).
 */
@Injectable({ providedIn: 'root' })
export class MailUndo {
  /** The bar's: what stands now. */
  readonly current = signal<ShownUndo | null>(null);

  show(request: MailUndoRequest): void {
    this.flush();
    const id = ++serial;
    const timer = setTimeout(() => this.finish(id, false), request.ms ?? UNDO_MS);
    this.current.set({ ...request, id, timer });
  }

  /** The bar goes now, its change kept (commit runs). */
  flush(): void {
    const shown = this.current();
    if (shown) this.finish(shown.id, false);
  }

  undoHandled(key: string): boolean {
    if (this.current()?.handledKey !== key) return false;
    this.undo();
    return true;
  }

  /** The bar's button: the change is taken back. */
  undo(): void {
    const shown = this.current();
    if (shown) this.finish(shown.id, true);
  }

  private finish(id: number, undo: boolean): void {
    const shown = this.current();
    if (!shown || shown.id !== id) return;
    clearTimeout(shown.timer);
    this.current.set(null);
    if (undo) void shown.undo();
    else shown.commit?.();
  }
}

/** The bar itself (app-mail-undo), rendered once by the shell; mail-overlay.scss places it per layout. */
@Component({
  selector: 'app-mail-undo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    @if (bar.current(); as shown) {
      <div class="mx-undo" role="status" aria-live="polite">
        <span class="mx-undo__text">{{ shown.text }}</span>
        <button class="mx-undo__btn mu-press" type="button" (click)="bar.undo()">Ongedaan maken</button>
      </div>
    }
  `,
})
export class MailUndoBar {
  readonly bar = inject(MailUndo);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.bar.flush());
  }
}
