import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ErpAiStatus } from '../core/api/erp-ai-status';
import { Icon } from './icon';
import { QuestionExamples } from './question-examples';

/*
 * "Vraag het je ERP" outside Analyses (2026-12-11): a slim field on Home (desk under the brief, phone on top) and the
 * ⇧⌘K / Ctrl+Shift+K bar of the desk. Enter opens /analyses/overview?vraag=…, where Analyses asks and shows the answer card
 * (features/analyses/an-ai.ts). Nothing is asked here; the field shows only when the server can ask Claude.
 */

const ASK_URL = ['/analyses', 'overview'];

@Component({
  selector: 'app-ask-erp',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, QuestionExamples],
  host: { '[class]': "'ask-host--' + variant()", '[hidden]': "variant() !== 'bar' && status.available() !== true" },
  template: `
    <form class="ask" role="search" (submit)="submit($event)">
      <app-icon name="auto" [size]="variant() === 'bar' ? 20 : 16" />
      <input #field class="ask__input" type="text" enterkeyhint="send" maxlength="300" autocomplete="off"
             [placeholder]="variant() === 'bar' ? 'Vraag iets over je cijfers…' : 'Vraag het je ERP…'" [attr.aria-label]="'Vraag iets over je cijfers'"
             [value]="draft()" (input)="draft.set($any($event.target).value)" (keydown.arrowdown)="status.available() && examples.show($event)" />
      <app-question-examples #examples [hidden]="status.available() !== true" [field]="field" (selected)="draft.set($event)" />
      @if (draft().trim()) { <button class="ask__send" type="submit" aria-label="Vragen"><app-icon name="chevron-right" [size]="16" /></button> }
    </form>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    :host([hidden]) { display: none; }
    :host(.ask-host--desk) { max-width: 560px; margin: -4px 0 18px; }
    :host(.ask-host--phone) { margin: 2px var(--ios-inset, 16px) 14px; }
    .ask { display: flex; align-items: center; gap: 8px; min-width: 0; height: 38px; padding: 0 4px 0 12px; border-radius: 12px;
      border: 1px solid color-mix(in srgb, var(--rose, #1f7a4d) 22%, var(--line)); background: color-mix(in srgb, var(--rose-soft, #e9f5ee) 45%, var(--surface, #fff)); }
    app-question-examples[hidden] { display: none; }
    .ask:focus-within { border-color: var(--rose); }
    :host(.ask-host--desk) .ask:focus-within {
      background: var(--surface); box-shadow: 0 0 0 3px var(--rose-soft);
    }
    :host(.ask-host--phone) .ask { height: 44px; }
    :host(.ask-host--bar) .ask { height: 52px; padding: 0 8px 0 16px; border: 0; border-radius: 0; background: transparent; }
    .ask app-icon { flex: none; color: var(--rose, currentColor); }
    .ask__input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: inherit; font-size: 14px; }
    :host(.ask-host--phone) .ask__input { font-size: 16px; }
    :host(.ask-host--bar) .ask__input { font-size: 17px; }
    .ask__send { display: inline-grid; place-items: center; flex: none; width: 30px; height: 30px; border: 0; border-radius: 9px; background: var(--action); cursor: pointer; }
    :host(.ask-host--phone) .ask__send { width: 36px; height: 36px; }
    .ask__send app-icon { color: #fff; }
  `,
})
export class AskErpField {
  readonly status = inject(ErpAiStatus);
  private readonly router = inject(Router);
  readonly variant = input<'desk' | 'phone' | 'bar'>('desk');
  /** The question went to Analyses (the bar closes). */
  readonly asked = output<void>();
  readonly draft = signal('');
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() { void this.status.check(); }

  focus(): void { this.field().nativeElement.focus(); }

  submit(event: Event): void {
    event.preventDefault();
    const question = this.draft().trim().slice(0, 300);
    if (!question) return;
    this.draft.set('');
    this.field().nativeElement.blur();
    this.asked.emit();
    void this.router.navigate(ASK_URL, { queryParams: { vraag: question } });
  }
}

/**
 * ⇧⌘K / Ctrl+Shift+K on the desk: a small field in the middle of the screen, mounted on the body by app-shortcut-keys.ts.
 * Enter asks (on Analyses › Overzicht), Esc or a click beside it closes. Marked as an overlay, so the page's own keys
 * stand down while it is open.
 */
@Component({
  selector: 'app-ask-erp-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AskErpField],
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <div class="askbar" data-kit-overlay role="presentation" (mousedown)="backdrop($event)">
      <div class="askbar__box" role="dialog" aria-modal="true" aria-label="Vraag het je cijfers">
        <app-ask-erp variant="bar" (asked)="closed.emit()" />
        <p class="askbar__foot">
          @if (status.available() === false) { De AI is nu niet beschikbaar. } @else { Enter: vragen · Esc: sluiten · de ERP rekent het antwoord zelf uit }
        </p>
      </div>
    </div>
  `,
  styles: `
    .askbar { position: fixed; inset: 0; z-index: 120; display: flex; justify-content: center; align-items: flex-start; padding: 18vh 16px 16px;
      background: rgb(20 16 14 / 28%); animation: askbar-in .12s ease-out; }
    .askbar__box { width: min(560px, 100%); overflow: hidden; border: 1px solid var(--line); border-radius: 16px; background: var(--surface);
      box-shadow: 0 24px 60px rgb(0 0 0 / 22%), 0 2px 8px rgb(0 0 0 / 10%); }
    .askbar__foot { margin: 0; padding: 8px 16px 10px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; }
    @keyframes askbar-in { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .askbar { animation: none; } }
  `,
})
export class AskErpBar {
  readonly status = inject(ErpAiStatus);
  readonly closed = output<void>();
  readonly field = viewChild.required(AskErpField);
  private readonly returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  constructor() {
    afterNextRender(() => this.field().focus());
  }

  backdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  close(): void {
    this.closed.emit();
    this.returnFocus?.focus?.();
  }
}
