import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Icon } from './icon';

// Only combinations understood by both ErpAiPrompts and answerQuestion.
// Choosing an example never calls an API or submits its parent form.
const questions = [
  'Hoeveel staat er open bij klanten?',
  'Wat is de waarde van de open offertes?',
  'Wat is de voorraadwaarde vandaag?',
  'Welke producten verkochten het best vorige maand?',
  'Omzet per maand dit jaar',
];

@Component({
  selector: 'app-question-examples',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '(window:resize)': 'close()', '(document:pointerdown)': 'outside($event)', '(document:focusin)': 'outside($event)' },
  template: `
    <button class="trigger" type="button" aria-label="Voorbeeldvragen" title="Voorbeeldvragen"
      [attr.aria-expanded]="opened()" [attr.aria-controls]="menuId"
      (click)="toggle()" (keydown.arrowdown)="show($event)" (keydown.escape)="escape($event)">
      <app-icon name="chevron-down" [size]="16" />
    </button>
    <div #panel class="examples" [id]="menuId" popover="manual" role="group" aria-label="Voorbeeldvragen"
         (keydown)="navigate($event)">
      @for (question of options; track question) {
        <button type="button" (click)="choose(question)">{{ question }}<app-icon name="chevron-right" [size]="13" /></button>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex: none; }
    button { font: inherit; background: transparent; color: var(--ink); cursor: pointer; border: 0; }
    .trigger { display: grid; place-items: center; width: 30px; height: 30px; color: var(--rose); border-radius: 50%; }
    .trigger[aria-expanded=true],button:hover,button:focus-visible { background:var(--rose-soft); color:var(--rose-dark); }
    button:focus-visible { outline: 2px solid var(--rose-mid); outline-offset:-2px; }
    .examples {
      box-sizing: border-box; position: fixed; inset: auto; margin: 0; overflow-y: auto; overscroll-behavior: contain;
      background: var(--glass-sheen), var(--glass-bg-strong); border: 1px solid var(--glass-edge); border-radius: 18px;
      box-shadow: var(--glass-highlight),var(--sh-3); padding: 5px;
      -webkit-backdrop-filter:var(--glass-filter); backdrop-filter:var(--glass-filter);
    }
    .examples:not(.visible) { display:none; }
    .examples.visible { z-index: 1050; }
    .examples button { display:flex; text-align:left; justify-content:space-between; align-items:center; gap:8px;
      width:100%; min-height:35px; border-radius:12px; padding:8px 11px; font-size:13px; line-height:1.35; }
    app-icon { flex:none; }
    @media (pointer:coarse) {
      .trigger { width:44px; height:44px; }
      .examples button { min-height:46px; font-size:15px; }
      .examples { border-radius:22px; }
    }
    @media (prefers-reduced-transparency:reduce) { .examples { background:var(--surface); } }
  `,
})
export class QuestionExamples {
  private static next = 0;
  readonly menuId = 'erp-questions-' + QuestionExamples.next++;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  readonly field = input.required<HTMLInputElement>();
  readonly selected = output<string>();
  readonly opened = signal(false);
  readonly options = questions;

  // Scrolling inside the list keeps it open. Scrolling the page moves the anchor.
  private readonly onScroll = (event: Event) => {
    if (!this.panel().nativeElement.contains(event.target as Node)) this.close();
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', this.onScroll, true));
  }

  outside(event: Event): void {
    if (this.opened() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  toggle(): void { if (this.opened()) this.close(); else this.show(); }

  show(event?: Event): void {
    event?.preventDefault();
    const sheet = this.panel().nativeElement;
    const field = this.field();
    const box = field.closest('form')!.getBoundingClientRect();
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const style = getComputedStyle(root);
    const space = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    let left = 10 + space('--safe-l'), right = innerWidth - 10 - space('--safe-r');
    let top = (viewport?.offsetTop ?? 0) + space('--safe-t') + 8;
    let bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - space('--safe-b') - 8;
    const x = space('--hinge-x'), y = space('--fold-y');
    if (root.dataset['duoOpen'] === 'side' && x) {
      if ((box.left + box.right) / 2 < x) right = x - 12;
      else left = x + 12;
    } else if (root.dataset['duoOpen'] === 'up' && y) {
      if ((box.top + box.bottom) / 2 < y) bottom = Math.min(bottom, y - 14);
      else top = Math.max(top, y + 14);
    }
    const width = Math.min(380, right - left);
    const below = bottom - box.bottom - 6, above = box.top - top - 6;
    const down = below >= Math.min(248, above);
    sheet.style.width = width + 'px';
    sheet.style.left = Math.max(left, Math.min(box.right - width, right - width)) + 'px';
    sheet.style.maxHeight = Math.max(50, down ? below : above) + 'px';
    if (!this.opened()) {
      sheet.classList.add('visible');
      sheet.showPopover?.();
      document.addEventListener('scroll', this.onScroll, true);
    }
    sheet.style.top = (down ? box.bottom + 6 : box.top - sheet.offsetHeight - 6) + 'px';
    this.opened.set(true);
    sheet.querySelector('button')?.focus({ preventScroll: true });
    sheet.scrollTop = 0;
  }

  close(): void {
    if (!this.opened()) return;
    document.removeEventListener('scroll', this.onScroll, true);
    const sheet = this.panel().nativeElement;
    sheet.hidePopover?.();
    sheet.classList.remove('visible');
    this.opened.set(false);
  }

  choose(question: string): void {
    this.close();
    this.selected.emit(question);
    this.field().focus({ preventScroll: true });
  }

  escape(event: Event): void {
    if (!this.opened()) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
    this.field().focus({ preventScroll: true });
  }

  navigate(event: KeyboardEvent): void {
    if (event.key === 'Escape') return this.escape(event);
    const items = Array.from(this.panel().nativeElement.querySelectorAll('button'));
    const index = items.indexOf(event.target as HTMLButtonElement);
    const keys: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
    if (!(event.key in keys)) return;
    event.preventDefault();
    event.stopPropagation();
    items[(keys[event.key] + items.length) % items.length]?.focus();
  }
}
