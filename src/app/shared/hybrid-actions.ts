import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender,
  computed, inject, input, output, signal,
} from '@angular/core';
import { ContextMenu, type ContextMenuItem } from './context-menu';
import { Icon } from './icon';

/** Part of the existing phone header: the actions never float over the
 * document. Back and the primary command keep their place as the user reads. */
@Component({
  selector: 'app-hybrid-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, ContextMenu],
  template: `
    <div class="commands" role="group" [attr.aria-label]="title()">
      @for (item of direct(); track item.id) {
        <button type="button" [attr.aria-label]="item.label" [title]="item.label" [disabled]="item.disabled"
                [attr.aria-haspopup]="item.iconName === 'more' ? 'dialog' : null"
                [class.primary]="item.id === primary() && !item.disabled" (click)="choose(item)">
          <app-icon [name]="item.iconName || 'more'" [size]="20" />
        </button>
      }
      @if (extra().length) {
        <button type="button" aria-label="Meer acties" title="Meer acties" aria-haspopup="dialog"
                [attr.aria-expanded]="menu()" (click)="menu.set(true)"><app-icon name="more" [size]="22" /></button>
      }
    </div>
    @if (menu() && extra().length) {
      <app-context-menu [title]="title()" [items]="extra()" variant="ios"
                        (pick)="choose($event)" (closed)="menu.set(false)" />
    }
  `,
  styles: `
    :host { display: flex; flex: none; align-items: center; justify-self: end; }
    .commands { display: flex; align-items: center; position: relative; isolation: isolate; color: var(--ink); }
    .commands::before {
      content: ''; position: absolute; z-index: -1; inset: 3px 0; border-radius: 22px;
      background: var(--glass-sheen), var(--glass-bg-strong); box-shadow: var(--glass-highlight), 0 1px 5px #23041412;
      -webkit-backdrop-filter: var(--glass-filter); backdrop-filter: var(--glass-filter);
    }
    button {
      position: relative; display: grid; place-items: center; padding: 0; margin: 0;
      width: 44px; height: 44px; border: 0; border-radius: 22px; color: inherit;
      background: transparent; cursor: pointer; touch-action: manipulation;
    }
    button.primary { color: white; }
    button.primary::before { content: ''; position: absolute; z-index: -1; inset: 5px; background: var(--action); border-radius: 50%; }
    button:disabled { opacity: .46; }
    button:focus-visible { outline: 2px solid var(--rose-dark); outline-offset: -3px; }
    button:enabled:active { transform: scale(.9); }
    @media (prefers-reduced-motion: no-preference) {
      button { transition: transform .15s; }
      button app-icon { animation: reveal .18s ease-out; }
      @keyframes reveal { from { opacity: 0; transform: scale(.85); } }
    }
    @media print { :host { display: none; } }
  `,
})
export class HybridActions {
  readonly items = input.required<readonly ContextMenuItem[]>();
  readonly title = input('Acties');
  readonly primary = input('');
  readonly attention = input(false);
  readonly limit = input(4);
  readonly pick = output<ContextMenuItem>();
  readonly anchor = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly menu = signal(false);
  private readonly compact = signal(false);
  readonly direct = computed(() => {
    const all = this.items();
    const commands = all.filter(a => !a.danger);
    const slots = this.compact() && !this.attention() ? Math.min(3, this.limit()) : this.limit();
    return commands.slice(0, slots - Number(commands.length < all.length || all.length > slots));
  });
  readonly extra = computed(() => this.items().filter(item => !this.direct().includes(item)));

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const doc = this.anchor.ownerDocument;
      const stop = new AbortController();
      let from = 0;
      doc.addEventListener('scroll', () => {
        if (this.menu() || this.anchor.matches(':has(:focus-visible)')) return;
        const y = Math.max(0, doc.scrollingElement?.scrollTop ?? 0);
        if (y <= 1 || y < from - 10) this.compact.set(false);
        else if (y > from + 16) this.compact.set(true);
        else return;
        from = y;
      }, { signal: stop.signal, passive: true });
      destroy.onDestroy(() => stop.abort());
    });
  }

  choose(item: ContextMenuItem): void {
    if (item.disabled) return;
    this.menu.set(false);
    this.pick.emit(item);
  }
}
