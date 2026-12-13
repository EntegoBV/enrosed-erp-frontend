import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender,
  computed, inject, input, output, signal, viewChild,
} from '@angular/core';
import { ContextMenu, type ContextMenuItem } from './context-menu';
import { Icon } from './icon';

/** The closed Duo's context actions share the available strip or use a
 * single in-page lane. The main tabs keep their own bottom row. */
@Component({
  selector: 'app-hybrid-actions',
  host: { 'data-fixed-bar': '' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, ContextMenu],
  template: `
    <div class="commands" [class.captioned]="!!captions()" role="group" [attr.aria-label]="title()">
      @if (back(); as item) {
        <button type="button" class="back" [attr.aria-label]="item.label" [title]="item.label"
                [disabled]="item.disabled" (click)="choose(item)">
          <app-icon [name]="item.iconName || 'chevron-left'" [size]="21" />
        </button>
      }
      <ng-content />
      <div class="tools">
        @for (item of commands(); track item.id) {
          <button type="button" [attr.aria-label]="item.label" [title]="item.label" [disabled]="item.disabled"
                  [class.with-caption]="!!captions()?.[item.id]"
                  [attr.aria-haspopup]="item.iconName === 'more' ? 'dialog' : null"
                  [class.primary]="item.id === primary() && !item.disabled" (click)="choose(item)">
            <app-icon [name]="item.iconName || 'more'" [size]="20" />
            @if (captions()?.[item.id]; as caption) { <span aria-hidden="true">{{ caption }}</span> }
          </button>
        }
        @if (extra().length) {
          <button #more type="button" aria-label="Meer acties" title="Meer acties" [attr.aria-haspopup]="anchoredMenu() ? 'menu' : 'dialog'"
                  [attr.aria-expanded]="menu()" (click)="menu.set(true)"><app-icon name="more" [size]="22" /></button>
        }
      </div>
    </div>
    @if (menu() && extra().length) {
      <app-context-menu [trigger]="anchoredMenu() ? moreButton()?.nativeElement ?? null : null" [title]="title()" [items]="extra()" variant="ios"
                        (pick)="choose($event)" (closed)="menu.set(false)" />
    }
  `,
  styles: `
    :host {
      --edge-b: max(calc(var(--safe-b) + var(--hybrid-bottom, var(--hybrid-above, 84px))), var(--keyboard, 0px));
      --edge-t: max(calc(var(--safe-t) + var(--hybrid-below, 54px)), var(--pan, 0px), var(--hybrid-start, 0px));
      display: block; position: fixed; z-index: 31;
      right: var(--hybrid-right, env(safe-area-inset-right, 0px)); bottom: var(--edge-b);
      width: var(--hybrid-width, 44px); color: var(--ink);
    }
    .commands {
      display: flex; flex-direction: column; align-items: center; gap: 7px;
      max-height: calc(100dvh - var(--edge-t) - var(--edge-b));
      padding: 3px 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: none;
    }
    .tools, .back {
      flex: none; background: var(--glass-sheen), var(--glass-bg-strong);
      border-radius: 24px; box-shadow: var(--glass-highlight), 0 1px 4px #23041420;
      -webkit-backdrop-filter: var(--glass-filter); backdrop-filter: var(--glass-filter);
    }
    .tools:empty { display: none; }
    .commands.captioned {
      scrollbar-width: thin; scroll-padding-block: 4px;
      gap: var(--rail-gap, 7px); padding-block: var(--rail-inset, 3px);
      .tools { width: 100%; padding-block: 0; border-radius: 22px; }
      .tools button { width: 100%; min-height: 44px; height: auto; align-content: center; gap: 2px; }
      .tools button.primary::before { width: 34px; margin-inline: auto; }
      .tools button.with-caption { padding: 3px 1px; }
      .tools button:not(.with-caption) + .with-caption::after {
        content: ''; position: absolute; inset: 0 10px auto; height: 1px; background: var(--line);
      }
      span { font-size: 11px; font-weight: 600; line-height: 1.15; overflow-wrap: anywhere; max-width: 100%; }
    }
    button {
      position: relative; flex: none; isolation: isolate; display: grid; place-items: center; padding: 0; margin: 0;
      width: 44px; height: 44px; border: 0; border-radius: 22px; color: inherit;
      background: transparent; cursor: pointer; touch-action: manipulation;
    }
    button.primary { color: white; }
    button.primary::before { content: ''; position: absolute; z-index: -1; inset: 5px; background: var(--action); border-radius: 50%; }
    button:disabled { opacity: .46; }
    button:focus-visible { outline: 2px solid var(--rose-dark); outline-offset: -3px; }
    @media print { :host { display: none; } }
  `,
})
export class HybridActions {
  readonly items = input.required<readonly ContextMenuItem[]>();
  readonly title = input('Acties');
  readonly primary = input('');
  readonly limit = input(4);
  readonly captions = input<Readonly<Record<string, string>>>();
  readonly anchoredMenu = input(false);
  readonly moreButton = viewChild<ElementRef<HTMLButtonElement>>('more');
  readonly pick = output<ContextMenuItem>();
  readonly anchor = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly menu = signal(false);
  readonly direct = computed(() => {
    const all = this.items();
    const commands = all.filter(a => !a.danger);
    const slots = this.limit();
    return commands.slice(0, slots - Number(commands.length < all.length || all.length > slots));
  });
  // Keep the command budget inclusive of Back, including while scrolling.
  readonly back = computed(() => this.direct().find(item => item.id === 'back'));
  readonly commands = computed(() => this.direct().filter(item => item.id !== 'back'));
  readonly extra = computed(() => this.items().filter(item => !this.direct().includes(item)));

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const doc = this.anchor.ownerDocument;
      const stop = new AbortController();
      const win = doc.defaultView;
      const viewport = win?.visualViewport;
      if (win && viewport) {
        const fit = () => {
          const inset = win.innerHeight - viewport.offsetTop - viewport.height;
          this.anchor.style.setProperty('--keyboard', Math.max(0, inset + 8) + 'px');
          this.anchor.style.setProperty('--pan', Math.max(0, viewport.offsetTop + 6) + 'px');
        };
        fit();
        viewport.addEventListener('resize', fit, { signal: stop.signal });
        viewport.addEventListener('scroll', fit, { signal: stop.signal });
      }
      destroy.onDestroy(() => stop.abort());
    });
  }

  choose(item: ContextMenuItem): void {
    if (item.disabled) return;
    this.menu.set(false);
    this.pick.emit(item);
  }
}
