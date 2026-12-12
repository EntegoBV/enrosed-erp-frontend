import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  afterRenderEffect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DesktopViewport } from '../core/platform/desktop-viewport';
import { Sheet } from './ui';
import { Icon } from './icon';
import { clampMenuPosition } from './context-menu-position';
import type { MenuPoint } from './context-menu-position';

export interface ContextMenuItem {
  id: string;
  label: string;
  hint?: string;
  /** A glyph or emoji in front of the label; ignored when iconName is set. */
  icon?: string;
  /** An app-icon name in front of the label, the workspace way (no emoji). */
  iconName?: string;
  /** Shows a tick at the end: the current choice of a sort or view menu. */
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a hairline above this item. */
  divider?: boolean;
  /**
   * A submenu, one level deep: the native host draws it (menuRows in shared/host-page.ts). This menu ignores it; the
   * page opens a second sheet with these rows when the item itself is picked.
   */
  children?: ContextMenuItem[];
}

/**
 * One menu, two shapes: a small popover at the pointer on a desk, a bottom
 * sheet on a phone. The caller decides what is in it and what a choice
 * means; this only shows, positions and closes.
 */
@Component({
  selector: 'app-context-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon],
  template: `
    @if (desktop.active()) {
      <div class="cm__backdrop" (click)="close()" (contextmenu)="$event.preventDefault(); close()"></div>
      <div #menu class="cm" role="menu" [attr.aria-label]="heading() || 'Acties'"
           [style.left.px]="position().x" [style.top.px]="position().y">
        @if (heading()) { <div class="cm__head">{{ heading() }}</div> }
        @for (item of items(); track item.id) {
          @if (item.divider) { <hr class="cm__divider" /> }
          <button class="cm__item" type="button"
                  [attr.role]="item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'"
                  [attr.aria-checked]="item.checked !== undefined ? !!item.checked : null"
                  [class.cm__item--danger]="item.danger" [disabled]="item.disabled"
                  (click)="choose(item)">
            @if (item.iconName) { <app-icon class="cm__icon" [name]="item.iconName" [size]="18" /> }
            @else if (item.icon) { <i aria-hidden="true">{{ item.icon }}</i> }
            <span><b>{{ item.label }}</b>@if (item.hint) { <small>{{ item.hint }}</small> }</span>
            @if (item.checked) { <app-icon class="cm__tick" name="tick" [size]="16" /> }
          </button>
        }
      </div>
    } @else {
      <app-sheet [title]="heading() || 'Acties'" [variant]="variant()" (closed)="close()">
        <div body class="desk-actions">
          @for (item of items(); track item.id) {
            <button class="desk-action" type="button" [class.desk-action--danger]="item.danger"
                    [attr.role]="item.checked !== undefined ? 'menuitemcheckbox' : null"
                    [attr.aria-checked]="item.checked !== undefined ? !!item.checked : null"
                    [disabled]="item.disabled" (click)="choose(item)">
              @if (item.iconName) { <app-icon class="cm__icon" [name]="item.iconName" [size]="18" /> }
              @else if (item.icon) { <i aria-hidden="true">{{ item.icon }}</i> }
              <span><b>{{ item.label }}</b>@if (item.hint) { <small>{{ item.hint }}</small> }</span>
              @if (item.checked) { <app-icon class="cm__tick" name="tick" [size]="16" /> }
            </button>
          }
        </div>
        <!-- Only projected when set, so a sheet without it keeps an empty foot. -->
        @if (cancelLabel()) {
          <button foot class="btn" type="button" (click)="close()">{{ cancelLabel() }}</button>
        }
      </app-sheet>
    }
  `,
  styles: `
    :host { display: contents; }
    .cm__backdrop { position: fixed; inset: 0; z-index: 60; }
    .cm {
      position: fixed; z-index: 61; min-width: 220px; max-width: min(320px, calc(100vw - 16px));
      padding: 6px; border: 1px solid var(--glass-edge); border-radius: 18px;
      background: var(--glass-sheen), var(--glass-bg-strong);
      backdrop-filter: var(--glass-filter); -webkit-backdrop-filter: var(--glass-filter);
      box-shadow: var(--glass-shadow), var(--glass-highlight);
      animation: mo-lift-in var(--dur-1, .12s) var(--ease-out, ease-out);
    }
    .cm__head {
      padding: 6px 10px 7px; color: var(--muted); font-size: 11px; font-weight: 750;
      letter-spacing: .05em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .cm__divider { margin: 5px 6px; border: 0; border-top: 1px solid var(--line); }
    .cm__item {
      display: flex; width: 100%; align-items: center; gap: 10px; padding: 8px 10px;
      border: 0; border-radius: 8px; background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer;
    }
    .cm__item:hover, .cm__item:focus-visible { background: var(--rose-soft); outline: none; }
    .cm__item:disabled { opacity: .45; cursor: default; }
    .cm__item i { width: 20px; flex: none; text-align: center; font-style: normal; font-size: 15px; }
    .cm__item span { display: grid; min-width: 0; gap: 1px; }
    .cm__item b { font-size: 13px; font-weight: 600; }
    .cm__item small { color: var(--muted); font-size: 11px; }
    .cm__item--danger b { color: var(--danger); }
    .desk-action i { width: 22px; text-align: center; }
    /* The phone sheet greys a disabled choice as the desk popover does. */
    .desk-action:disabled { background: none; cursor: default; opacity: .45; }
    .cm__icon { flex: none; color: var(--ink-2); }
    .cm__tick { margin-left: auto; color: var(--rose); }
    .desk-action .cm__tick { margin-left: auto; }
  `,
})
export class ContextMenu {
  readonly desktop = inject(DesktopViewport);

  readonly items = input<ContextMenuItem[]>([]);
  readonly heading = input('', { alias: 'title' });
  /** Where the pointer was; the popover opens there, clamped to the window. */
  readonly anchor = input<MenuPoint | null>(null);
  /** 'ios' gives the phone sheet the workspace kit's iOS 26 look; the desk popover is unchanged. */
  readonly variant = input<'default' | 'ios'>('default');
  /** When set, the phone sheet ends with this button, e.g. 'Annuleren'. */
  readonly cancelLabel = input('');
  readonly pick = output<ContextMenuItem>();
  readonly closed = output<void>();

  readonly position = signal<MenuPoint>({ x: 8, y: 8 });
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');
  private focused = false;
  /** What had focus when the menu opened (a row from Shift+F10, ⋯): the desk popover gives it back on close, as a sheet does. */
  private readonly opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement : null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      const opener = this.opener;
      /* The phone sheet restores focus itself. A choice that opened a dialog or moved focus elsewhere keeps it there. */
      if (!opener || !this.desktop.active()) return;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (opener.isConnected && (!active || active === document.body)) opener.focus({ preventScroll: true });
      });
    });
    afterRenderEffect(() => {
      const element = this.menu()?.nativeElement;
      const anchor = this.anchor();
      if (!element || !anchor) return;
      const rect = element.getBoundingClientRect();
      const next = clampMenuPosition(anchor, { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight });
      untracked(() => this.position.set(next));
      if (!this.focused) {
        this.focused = true;
        element.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
      }
    });
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.desktop.active()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...(this.menu()?.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  }

  choose(item: ContextMenuItem): void {
    if (item.disabled) return;
    this.pick.emit(item);
  }

  close(): void {
    this.closed.emit();
  }
}
