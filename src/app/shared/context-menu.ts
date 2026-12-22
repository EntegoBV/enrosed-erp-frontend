import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DesktopViewport } from '../core/platform/desktop-viewport';
import { readSafeInsets } from '../core/platform/nav-rail';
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
    @if (desktop.active() || trigger()) {
      <div class="cm__backdrop" [class.cm__shade]="!!trigger()" (click)="close()" (contextmenu)="$event.preventDefault(); close()"></div>
      <div #menu class="cm" [class.cm--touch]="!!trigger()" role="menu" [attr.aria-label]="heading() || 'Acties'"
           [style.left.px]="position().x" [style.top.px]="position().y">
        @if (heading() && !trigger()) { <div class="cm__head">{{ heading() }}</div> }
        @if (items().length > 8) {
          <label class="cm__search"><app-icon name="search" [size]="15" />
            <input #filter type="search" [placeholder]="searchLabel()" [attr.aria-label]="searchLabel()"
              [value]="query()" (input)="query.set(filter.value)" autocomplete="off" />
          </label>
          @if (!choices().length) { <p class="cm__empty" role="status">Niets gevonden</p> }
        }
        @for (item of choices(); track item.id) {
          @if (item.divider && !$first) { <hr class="cm__divider" /> }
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
          @if (items().length > 8) {
          <label class="cm__search"><app-icon name="search" [size]="15" />
            <input #filter type="search" [placeholder]="searchLabel()" [attr.aria-label]="searchLabel()"
              [value]="query()" (input)="query.set(filter.value)" autocomplete="off" />
          </label>
          @if (!choices().length) { <p class="cm__empty" role="status">Niets gevonden</p> }
        }
        @for (item of choices(); track item.id) {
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
      background: var(--glass-sheen), var(--glass-menu);
      backdrop-filter: var(--glass-filter); -webkit-backdrop-filter: var(--glass-filter);
      box-shadow: var(--glass-shadow), var(--glass-highlight);
      animation: mo-lift-in var(--dur-1, .12s) var(--ease-out, ease-out);
    }
    .cm__search {
      display: flex; align-items: center; gap: 7px; color: var(--muted);
      margin: 3px 4px 6px; background: var(--surface-2); padding: 0 9px; border-radius: 10px;
      position: sticky; top: 0; z-index: 1;
    }
    .cm__search input { width: 100%; min-width: 0; border: 0; outline: 0; background: none; min-height: 31px; font-size: 13px; color: var(--ink); }
    .cm__search:focus-within { box-shadow: 0 0 0 2px var(--rose-mid); }
    .cm__empty { font-size: 13px; color: var(--muted); padding: 8px; }
    .cm { max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain; }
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
    .cm__item[aria-checked=true] { color: var(--rose-dark); background: var(--rose-soft); }
    .cm__item:focus-visible { box-shadow: inset 0 0 0 1.5px var(--rose-mid); }
    .cm__item--danger b { color: var(--danger); }
    .cm__shade { background: color-mix(in srgb, var(--bg) 26%, transparent); touch-action: none; }
    .cm--touch { width: 264px; min-width: 0; border-radius: 25px; }
    .cm--touch .cm__item { min-height: 50px; border-radius: 18px; padding: 6px 10px; gap: 12px; }
    .cm--touch .cm__item b { font-size: 15px; font-weight: 580; overflow-wrap: anywhere; }
    .cm--touch .cm__item .cm__icon {
      display: grid; width: 34px; height: 34px; place-items: center;
      border-radius: 11px; background: var(--rose-soft); color: var(--rose-dark);
    }
    .cm--touch .cm__item:active { background: var(--rose-soft); }
    .desk-actions .cm__search { margin: 0 0 6px; border-radius: 16px; }
    .desk-actions .cm__search input { min-height: 44px; font-size: 16px; }
    .desk-actions .desk-action { min-height: 50px; border: 0; gap: 12px; padding: 8px 10px; border-radius: 15px; }
    .desk-actions .desk-action[aria-checked=true] { color: var(--rose-dark); background: var(--rose-soft); }
    .desk-action b { font-size: 15px; font-weight: 560; }
    .desk-action small { font-size: 12px; margin-top: 2px; }
    .desk-action .cm__icon { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 10px; color: var(--rose-dark); background: var(--rose-soft); }
    .desk-action--danger .cm__icon { background: var(--danger-soft); color: var(--danger); }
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
  /** A menu of more than eight gets a search field; this is what it asks for. */
  readonly searchLabel = input('Zoek een actie');
  readonly query = signal('');
  readonly choices = computed(() => {
    const words = this.query().toLocaleLowerCase('nl').trim().split(/\s+/);
    return this.items().filter(item => {
      const row = [item.label, item.hint].join(' ').toLocaleLowerCase('nl');
      return words.every(word => row.includes(word));
    });
  });
  readonly heading = input('', { alias: 'title' });
  /** Where the pointer was; the popover opens there, clamped to the window. */
  readonly anchor = input<MenuPoint | null>(null);
  /** Opt-in for short, non-destructive menus attached to a phone button. */
  readonly trigger = input<HTMLElement | null>(null);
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
      const opener = this.trigger() ?? this.opener;
      /* The phone sheet restores focus itself. A choice that opened a dialog or moved focus elsewhere keeps it there. */
      if (!opener || (!this.trigger() && !this.desktop.active())) return;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (opener.isConnected && (!active || active === document.body)) opener.focus({ preventScroll: true });
      });
    });
    afterRenderEffect(() => {
      const element = this.menu()?.nativeElement;
      const anchor = this.anchor();
      const trigger = this.trigger();
      if (!element || (!anchor && !trigger)) return;
      if (trigger) {
        this.placeAtButton(element, trigger);
      } else if (anchor) {
        const next = clampMenuPosition(anchor, element.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight });
        untracked(() => this.position.set(next));
      }
      if (!this.focused) {
        this.focused = true;
        element.querySelector<HTMLElement>('input,button:not(:disabled)')?.focus({ preventScroll: true });
      }
    });
  }

  /** Prefer the side of a rail, otherwise flip above/below a toolbar.
   * A short viewport scrolls the menu itself inside the usable rectangle. */
  private placeAtButton(menu: HTMLElement, button: HTMLElement): void {
    const safe = readSafeInsets(document);
    const rect = button.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = safe.left + 10;
    const right = window.innerWidth - safe.right - 10;
    const top = Math.max(safe.top, viewport?.offsetTop ?? 0) + 10;
    const bottom = Math.min(window.innerHeight - safe.bottom,
      viewport ? viewport.height + viewport.offsetTop : window.innerHeight) - 10;
    menu.style.maxWidth = Math.max(0, right - left) + 'px';
    menu.style.maxHeight = Math.max(0, bottom - top) + 'px';
    const width = menu.offsetWidth, height = menu.offsetHeight;
    const beside = rect.left - width - 10 >= left;
    const x = beside ? rect.left - width - 10 : rect.right - width;
    const y = beside ? rect.bottom - height
      : rect.bottom + height + 10 <= bottom ? rect.bottom + 10 : rect.top - height - 10;
    untracked(() => this.position.set({
      x: Math.max(left, Math.min(x, right - width)),
      y: Math.max(top, Math.min(y, bottom - height)),
    }));
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.trigger()) this.close();
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.desktop.active() && !this.trigger()) return;
    if (event.key === 'Escape' && this.query()) {
      event.preventDefault();
      this.query.set('');
      this.menu()?.nativeElement.querySelector('input')?.focus();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.target instanceof HTMLInputElement && event.key === 'Enter') {
      event.preventDefault();
      const first = this.choices().find(item => !item.disabled);
      if (first) this.choose(first);
      return;
    }
    if (event.key === 'Tab') { this.close(); return; }
    if (event.target instanceof HTMLInputElement && !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const buttons = [...(this.menu()?.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Home' || event.key === 'End' || index < 0) {
      buttons[event.key === 'End' || event.key === 'ArrowUp' ? buttons.length - 1 : 0].focus();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  }

  choose(item: ContextMenuItem): void {
    if (item.disabled) return;
    this.trigger()?.focus({ preventScroll: true });
    this.pick.emit(item);
  }

  close(): void {
    this.closed.emit();
  }
}
