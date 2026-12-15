import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injectable, TemplateRef, ViewEncapsulation, afterRenderEffect, computed, effect, inject,
  signal, untracked,
} from '@angular/core';
import type { Signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { DuoCanvas } from '../../../core/platform/duo-canvas';
import { turned } from '../../../core/platform/turn-anchor';
import { HostBridge } from '../../../core/platform/host-bridge';
import { MailLayout } from '../mail-layout';
import { MailIcon, mailIconOf, type MailIconName } from './mail-icon';

/** One row of a menu: the shape of shared/context-menu's ContextMenuItem (its old glyph names are mapped). */
export interface MailMenuItem {
  id: string;
  label: string;
  hint?: string;
  iconName?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** A hairline above this row. */
  divider?: boolean;
  /** One level of submenu: a flyout beside the row with a pointer; the same card swapping its rows on touch. */
  children?: MailMenuItem[];
}

export interface MailMenuRequest {
  /** A navigation menu can use the available height to show all destinations. */
  navigation?: boolean;
  items: MailMenuItem[];
  /** The button the menu belongs to, or a point (a right-click). */
  anchor: Element | { x: number; y: number };
  /** The menu's name for assistive technology. */
  title?: string;
  /** Which edge of the anchor the menu lines up with; by default the one nearer the window's middle. */
  align?: 'start' | 'end';
  side?: 'below' | 'above';
  /** The wide reply sheet keeps its keyboard, selection and own actions while this menu floats over it. */
  writer?: HTMLElement;
  /** An element lifted out of the dimmed rest while the menu is open (a bubble on touch: `.is-lifted`). */
  lift?: Element | null;
  /** Touch quick actions: a capsule of up to five 40 px buttons above the anchor (web-architecture 4.9). */
  tray?: MailMenuItem[];
  /**
   * The menu answers a native item (a host that draws no submenus sent a parent row's id): inside the native app the
   * host hears overlay(true) while it is open (release B1). A menu the web opens itself does not tell, as on
   * production: the shell then hides its tab bar, the bottom inset shrinks and the page slides under a placed menu.
   */
  host?: boolean;
}

export type MailSheetMode = 'auto' | 'popover' | 'half' | 'dialog';

export interface MailSheetOptions {
  /** auto: a popover with a pointer, a half sheet on touch. */
  mode: MailSheetMode;
  anchor?: Element | null;
  title?: string;
  width?: number;
  /**
   * The mode and width for the pose of the moment, when they depend on it: asked again after every turn or fold (the
   * open Duo's centred Claude card, the folded Duo's popover). Without it `mode` and `width` hold in every pose.
   */
  pick?: () => { mode: MailSheetMode; width?: number };
}

export interface MailSheetRef {
  close(): void;
  readonly closed: Promise<void>;
}

interface OpenMenu {
  id: number;
  request: MailMenuRequest;
  resolve: (id: string | null) => void;
  /** What had the focus: it gets it back. */
  opener: HTMLElement | null;
  /** The button the menu belongs to (WebKit gives a tapped button no focus, so it may not be the opener). */
  button: HTMLElement | null;
  touch: boolean;
  /** Opened from the keyboard (Enter or Space on its button, "/", the context-menu key): its first row takes the focus. */
  keys: boolean;
  /** The native host heard overlay(true) for it: closeMenu tells it false, once. */
  told: boolean;
}

interface OpenSheet {
  id: number;
  template: TemplateRef<unknown>;
  options: MailSheetOptions;
  mode: 'popover' | 'half' | 'dialog';
  width: number | undefined;
  ref: MailSheetRef;
  leaving: boolean;
  told: boolean;
  done: () => void;
  opener: HTMLElement | null;
}

/** How long a sheet takes to leave before it is removed (the reference's `settle` is 320 ms; leaving is quicker). */
const LEAVE_MS = 200;
let serial = 0;

/*
 * A half sheet follows the finger down: the values of shared/sheet-drag.ts (the ERP kit's sheets), copied, not imported:
 * that module lives only in the initial bundle, and a lazy import of it makes main.js export it (web-architecture 0.1).
 */
const DRAG_CLOSE_PX = 120;
const DRAG_CLOSE_SPEED = 0.6;
const RUBBER_BAND = 0.35;
const dragOffset = (dy: number): number => (dy >= 0 ? dy : dy * RUBBER_BAND);
const dragCloses = (dy: number, speed: number): boolean => dy > DRAG_CLOSE_PX || speed > DRAG_CLOSE_SPEED;

/**
 * The mail app's one layer for menus, popovers, half sheets and dialogs (round 9, web-architecture 3.6). The layer
 * (app-mail-overlays, MailOverlays) is the last child of app-mail-app: inside the box that follows the visual viewport,
 * so what it holds stands above a keyboard by itself, and with no transformed, blurred or contained ancestor.
 *
 * - `menu(request)`: a popover menu at an element or a point, one level of submenus, arrow keys, type-ahead, Esc.
 *   Resolves the chosen id, or null. Never a tall bottom sheet: on touch it is the same popover at its button, at most
 *   seven rows before it scrolls. On the open Duo held sideways it opens in the page of its anchor.
 * - `sheet(template, options)`: the caller's template in a popover (anchored, pointer), a half sheet (touch, from the
 *   foot), or a dialog (a desk); `auto` picks popover or half by the pointer. On touch the host hears overlay(true).
 * Inside the native app a menu that answers a native item (`request.host`) tells the host too (release B1):
 * overlay(true) when it opens, overlay(false) once when it closes, whichever way (a pick, a press beside it, Esc, a
 * turn, a navigation, the layer going); its bar items, strip and tab bar give way meanwhile. No menu or tray starts
 * under the native bar or the Duo's strip (hostInsets), told or not.
 * The ERP's app-sheet stays for the existing forms and is not routed through here.
 */
@Injectable({ providedIn: 'root' })
export class MailOverlay {
  private readonly layout = inject(MailLayout);
  private readonly bridge = inject(HostBridge);
  /** The layer's: the menu on screen (one at a time). */
  readonly openMenu = signal<OpenMenu | null>(null);
  /** The layer's: the sheets on screen, the newest last. */
  readonly openSheets = signal<readonly OpenSheet[]>([]);
  readonly anyOpen: Signal<boolean> = computed(() => this.openMenu() !== null || this.openSheets().some((sheet) => !sheet.leaving));
  /**
   * The last input was a key, not a pointer: a menu opened now is a keyboard opening. (A focused text field always
   * matches :focus-visible, so the opener's focus ring cannot tell a click on "+" beside the field from a key.)
   */
  private lastWasKey = false;

  constructor() {
    /* A navigation (the native back, a tab, a link) takes the menu's place with it. */
    inject(Router).events.subscribe((event) => { if (event instanceof NavigationStart) this.closeMenu(null); });
    if (typeof document === 'undefined') return;
    document.addEventListener('keydown', () => { this.lastWasKey = true; }, { capture: true, passive: true });
    document.addEventListener('pointerdown', () => { this.lastWasKey = false; }, { capture: true, passive: true });
  }

  menu(request: MailMenuRequest): Promise<string | null> {
    this.closeMenu(null);
    return new Promise<string | null>((resolve) => {
      request.lift?.classList.add('is-lifted');
      const told = this.bridge.present && !!request.host;
      if (told) this.bridge.overlay(true);
      this.openMenu.set({ id: ++serial, request, resolve, opener: focusedElement(), button: request.anchor instanceof HTMLElement ? request.anchor : null, touch: !this.layout.pointer(), keys: this.lastWasKey, told });
    });
  }

  sheet(template: TemplateRef<unknown>, options: MailSheetOptions): MailSheetRef {
    const { mode, width } = this.shape(options);
    let done: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => { done = resolve; });
    const id = ++serial;
    const ref: MailSheetRef = { close: () => this.closeSheet(id), closed };
    const told = mode !== 'popover' && !this.layout.pointer();
    if (told) this.bridge.overlay(true);
    this.openSheets.update((list) => [...list, { id, template, options, mode, width, ref, leaving: false, told, done, opener: focusedElement() }]);
    return ref;
  }

  /** The sheet's mode and width in the pose of the moment. */
  shape(options: MailSheetOptions): { mode: 'popover' | 'half' | 'dialog'; width: number | undefined } {
    const want = options.pick?.() ?? options;
    return { mode: want.mode === 'auto' ? (this.layout.pointer() ? 'popover' : 'half') : want.mode, width: want.width ?? options.width };
  }

  /** The layer's, after a turn or a fold: each open sheet takes the mode and width of the new pose. */
  reshape(): void {
    this.openSheets.update((list) => list.map((sheet) => {
      if (sheet.leaving) return sheet;
      const { mode, width } = this.shape(sheet.options);
      return mode === sheet.mode && width === sheet.width ? sheet : { ...sheet, mode, width };
    }));
  }

  /** The layer's and the menu's own: the menu is done (an id, or null when dismissed). */
  closeMenu(value: string | null): void {
    const open = untracked(() => this.openMenu());
    if (!open) return;
    this.openMenu.set(null);
    if (open.told) this.bridge.overlay(false);
    open.request.lift?.classList.remove('is-lifted');
    /* Back to its button also when the tap gave that no focus (WebKit), as Chromium does (duo-web D6). */
    giveBack(open.opener ?? open.button);
    open.resolve(value);
  }

  /** The sheet leaves (a short fade or slide), then it is removed and `closed` resolves. */
  closeSheet(id: number): void {
    const sheet = untracked(() => this.openSheets()).find((entry) => entry.id === id);
    if (!sheet || sheet.leaving) return;
    this.openSheets.update((list) => list.map((entry) => (entry.id === id ? { ...entry, leaving: true } : entry)));
    if (sheet.told) this.bridge.overlay(false);
    giveBack(sheet.opener);
    setTimeout(() => {
      this.openSheets.update((list) => list.filter((entry) => entry.id !== id));
      sheet.done();
    }, LEAVE_MS);
  }

  /** The newest open thing closes (Esc, the system back): true when something did. */
  closeTop(): boolean {
    if (untracked(() => this.openMenu())) {
      this.closeMenu(null);
      return true;
    }
    const top = untracked(() => this.openSheets()).filter((sheet) => !sheet.leaving).at(-1);
    if (!top) return false;
    this.closeSheet(top.id);
    return true;
  }
}

/** The click that follows a press outside a menu or a popover lands nowhere (the press only closed it). */
function eatClick(): void {
  const eat = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener('click', eat, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', eat, { capture: true }), 450);
}

function focusedElement(): HTMLElement | null {
  const active = typeof document === 'undefined' ? null : document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * The focus back where it was, when it is now nowhere in particular (on the body, or in the layer that closes). A turn
 * or a fold can remove or hide the opener (the folded Duo's side rail goes with the stack, duo-web D6): once the new
 * layout stands, the visible control with the same name takes the focus instead.
 */
function giveBack(opener: HTMLElement | null): void {
  if (!opener) return;
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest('app-mail-overlays')) return;
  if (opener.isConnected) queueMicrotask(() => opener.focus({ preventScroll: true }));
  const name = nameOf(opener);
  if (!name) return;
  const again = (): void => {
    const now = document.activeElement;
    if ((opener.isConnected && opener.getClientRects().length > 0) || (now && now !== document.body)) return;
    const popup = opener.getAttribute('aria-haspopup');
    const twins = Array.from(document.querySelectorAll<HTMLElement>('button, [role=button], a[href]'))
      .filter((el) => !el.closest('app-mail-overlays, [inert]') && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && nameOf(el) === name)
      .sort((a, b) => Number(b.getAttribute('aria-haspopup') === popup) - Number(a.getAttribute('aria-haspopup') === popup));
    /* The first that takes the focus (one in a pane out of sight does not). */
    for (const twin of twins) {
      twin.focus({ preventScroll: true });
      if (document.activeElement === twin) return;
    }
  };
  /* The marks of a turn come a frame later and again at 300 ms (watchWindow). */
  requestAnimationFrame(() => requestAnimationFrame(again));
  for (const ms of [360, 700]) setTimeout(again, ms);
}

/** A control's name: its label, else its words. */
function nameOf(el: Element): string {
  return (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
}

/** A row as the layer draws it. */
interface MenuRow {
  item: MailMenuItem;
  glyph: MailIconName | null;
  parent: boolean;
}

/**
 * The layer itself (app-mail-overlays): rendered once by the shell as the last child of app-mail-app. It draws the
 * menu (with its flyout or swapped rows), the touch tray, the lifted element's spotlight, and the sheets; it places
 * them against their anchors after they are drawn, inside the anchor's page on the open Duo held sideways.
 */
@Component({
  selector: 'app-mail-overlays',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, MailIcon],
  host: { '[class.is-open]': 'overlay.anyOpen()', '(document:keydown)': 'onKey($event)', '(window:resize)': 'onResize()' },
  template: `
    @if (overlay.openMenu(); as open) {
      <div class="mx-scrim" (pointerdown)="dismiss($event)" (contextmenu)="$event.preventDefault()"></div>
      @if (open.request.lift) { <div class="mx-spot" #spot aria-hidden="true"></div> }
      @if (open.request.tray?.length) {
        <div class="mx-tray" #tray role="toolbar" [attr.aria-label]="open.request.title || 'Snelle acties'" data-kit-overlay>
          @for (item of open.request.tray; track item.id) {
            <button class="mx-tray__btn mu-press" type="button" [disabled]="item.disabled" [attr.aria-label]="item.label" [attr.title]="item.label"
                    (click)="pick(item)">@if (glyphOf(item); as glyph) { <app-mail-icon [name]="glyph" [size]="22" /> } @else { {{ item.label }} }</button>
          }
        </div>
      }
      <div class="mx-menu" #menu role="menu" tabindex="-1" data-kit-overlay [attr.aria-label]="open.request.title || null" [class.is-touch]="open.touch" [class.mx-menu--nav]="open.request.navigation === true"
           (mousedown)="open.request.writer && $event.preventDefault()" (keydown)="menuKey($event, 0)">
        @if (swapped(); as parent) {
          <button class="mx-menu__item mx-menu__back" type="button" role="menuitem" tabindex="-1" (click)="unswap()" (pointerenter)="hover($event)">
            <app-mail-icon name="back" [size]="18" /><span class="mx-menu__label">{{ parent.label }}</span></button>
          <div class="mx-menu__sep" role="separator"></div>
        }
        @for (row of rows(); track row.item.id) {
          @if (row.item.divider && !$first) { <div class="mx-menu__sep" role="separator"></div> }
          <button class="mx-menu__item" type="button" [attr.role]="row.item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'" tabindex="-1"
                  [disabled]="row.item.disabled" [class.is-danger]="row.item.danger" [class.is-open]="flyout()?.id === row.item.id" [attr.aria-haspopup]="row.parent ? 'menu' : null" [attr.aria-expanded]="row.parent ? flyout()?.id === row.item.id : null"
                  [attr.aria-checked]="row.item.checked ?? null" [attr.data-id]="row.item.id" (click)="pick(row.item, $event)" (pointerenter)="hover($event, row.item)">
            <span class="mx-menu__label">{{ row.item.label }}</span>
            @if (row.item.hint) { <span class="mx-menu__hint">{{ row.item.hint }}</span> }
            @if (row.parent) { <app-mail-icon class="mx-menu__glyph" name="forward" [size]="16" /> }
            @else if (row.item.checked) { <app-mail-icon class="mx-menu__glyph mx-menu__tick" name="check" [size]="18" /> }
            @else if (row.glyph) { <app-mail-icon class="mx-menu__glyph" [name]="row.glyph" [size]="18" /> }
          </button>
        }
      </div>
      @if (flyout(); as parent) {
        <div class="mx-menu mx-menu--sub" #sub role="menu" tabindex="-1" data-kit-overlay [attr.aria-label]="parent.label" (keydown)="menuKey($event, 1)">
          @for (row of flyoutRows(); track row.item.id) {
            @if (row.item.divider && !$first) { <div class="mx-menu__sep" role="separator"></div> }
            <button class="mx-menu__item" type="button" [attr.role]="row.item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'" tabindex="-1"
                    [disabled]="row.item.disabled" [class.is-danger]="row.item.danger" [attr.aria-checked]="row.item.checked ?? null" [attr.data-id]="row.item.id" (click)="pick(row.item, $event)" (pointerenter)="hover($event)">
              <span class="mx-menu__label">{{ row.item.label }}</span>
              @if (row.item.hint) { <span class="mx-menu__hint">{{ row.item.hint }}</span> }
              @if (row.item.checked) { <app-mail-icon class="mx-menu__glyph mx-menu__tick" name="check" [size]="18" /> }
              @else if (row.glyph) { <app-mail-icon class="mx-menu__glyph" [name]="row.glyph" [size]="18" /> }
            </button>
          }
        </div>
      }
    }
    @for (sheet of overlay.openSheets(); track sheet.id) {
      <div class="mx-scrim" [class.is-dim]="sheet.mode !== 'popover'" [class.is-leaving]="sheet.leaving" (pointerdown)="sheetScrim($event, sheet)"></div>
      <div class="mx-sheet" [attr.data-mode]="sheet.mode" [class.is-leaving]="sheet.leaving" [attr.data-sheet]="sheet.id" role="dialog" aria-modal="true" tabindex="-1"
           [attr.aria-label]="sheet.options.title || null" data-kit-overlay>
        @if (sheet.mode === 'half') {
          <div class="mx-sheet__grab" (pointerdown)="dragStart($event, sheet)" (pointermove)="dragMove($event)" (pointerup)="dragEnd($event, sheet)"
               (pointercancel)="dragEnd($event, sheet)"><span aria-hidden="true"></span>
            @if (sheet.options.title) {
              <div class="mx-sheet__head"><b>{{ sheet.options.title }}</b>
                <button class="mx-sheet__done mu-press" type="button" (pointerdown)="$event.stopPropagation()" (click)="sheet.ref.close()">Klaar</button></div>
            }
          </div>
        } @else if (sheet.options.title && sheet.mode === 'dialog') {
          <div class="mx-sheet__head"><b>{{ sheet.options.title }}</b>
            <button class="mu-disc mu-disc--quiet" type="button" aria-label="Sluiten" (click)="sheet.ref.close()"><app-mail-icon name="close" [size]="20" /></button></div>
        }
        <div class="mx-sheet__body"><ng-container [ngTemplateOutlet]="sheet.template" [ngTemplateOutletContext]="{ $implicit: sheet.ref }" /></div>
      </div>
    }
  `,
})
export class MailOverlays {
  readonly overlay = inject(MailOverlay);
  private readonly layout = inject(MailLayout);
  private readonly canvas = inject(DuoCanvas);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Touch: the submenu shown in place of the rows; pointer: the submenu shown beside its row. Each belongs to one menu. */
  private readonly swap = signal<{ menu: number; item: MailMenuItem } | null>(null);
  private readonly fly = signal<{ menu: number; item: MailMenuItem } | null>(null);
  /** When a pointer's hover last opened a flyout (the click that follows it keeps it open). */
  private flownAt = 0;
  readonly swapped = computed(() => { const swap = this.swap(); return swap && swap.menu === this.overlay.openMenu()?.id ? swap.item : null; });
  readonly flyout = computed(() => { const fly = this.fly(); return fly && fly.menu === this.overlay.openMenu()?.id ? fly.item : null; });
  readonly rows = computed<MenuRow[]>(() => toRows(this.swapped()?.children ?? this.overlay.openMenu()?.request.items ?? []));
  readonly flyoutRows = computed<MenuRow[]>(() => toRows(this.flyout()?.children ?? []));
  private typed = '';
  private typedAt = 0;
  private drag: { id: number; y: number; at: number; dy: number; element: HTMLElement } | null = null;

  constructor() {
    /* The menu, its tray, its spotlight and its flyout stand against their anchors once they are drawn. */
    let shown: number | null = null;
    afterRenderEffect({
      write: (onCleanup) => {
        const open = this.overlay.openMenu();
        this.swapped();
        this.flyout();
        const fresh = open !== null && open.id !== shown;
        shown = open?.id ?? null;
        if (open) this.placeMenu(open, fresh);
        const writer = open?.request.writer;
        if (!open || !writer) return;
        // MailViewport applies keyboard changes after the browser event. Follow
        // the resulting boxes, including height-only resizes with the menu up.
        const observer = new ResizeObserver(() => {
          if (this.overlay.openMenu() !== open) return;
          if (!writer.isConnected || !writer.offsetHeight || this.layout.state() !== 'duo-side') {
            this.overlay.closeMenu(null);
          } else this.placeMenu(open, false);
        });
        observer.observe(this.host.nativeElement);
        observer.observe(writer);
        onCleanup(() => observer.disconnect());
      },
    });
    /*
     * Sheets stand in their place once drawn. After a turn or a fold (`turned`: the new pose's marks stand) each takes the
     * mode and width of the new pose and is placed again (duo-web D1); one that grows or shrinks is placed again too (a
     * popover above its anchor, ai-ontwerp F3). The focus moves only at the first placing.
     */
    effect(() => {
      turned();
      untracked(() => this.overlay.reshape());
    });
    let frame = 0;
    const grown = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const sheet of untracked(() => this.overlay.openSheets())) {
          const element = this.sheetElement(sheet);
          if (element && !sheet.leaving && Math.abs(element.offsetHeight - Number(element.dataset['placedH'] ?? 0)) >= 1) this.placeSheet(sheet, true);
        }
      });
    });
    let seen = untracked(turned);
    afterRenderEffect({
      write: () => {
        const sheets = this.overlay.openSheets();
        const turn = turned();
        const again = turn !== seen;
        seen = turn;
        for (const sheet of sheets) {
          const element = this.sheetElement(sheet);
          if (!sheet.leaving && element && !element.dataset['placedH']) grown.observe(element);
          if (!sheet.leaving) this.placeSheet(sheet, again);
        }
      },
    });
    inject(DestroyRef).onDestroy(() => {
      grown.disconnect();
      cancelAnimationFrame(frame);
      this.overlay.closeMenu(null);
      for (const sheet of untracked(() => this.overlay.openSheets())) this.overlay.closeSheet(sheet.id);
    });
  }

  glyphOf(item: MailMenuItem): MailIconName | null {
    return mailIconOf(item.iconName);
  }

  /** A press outside the menu: it closes, and the press does nothing else (as a native menu: no click lands under it). */
  dismiss(event: PointerEvent): void {
    event.preventDefault();
    eatClick();
    this.overlay.closeMenu(null);
  }

  sheetScrim(event: PointerEvent, sheet: OpenSheet): void {
    event.preventDefault();
    if (this.overlay.openSheets().at(-1)?.id !== sheet.id) return;
    eatClick();
    sheet.ref.close();
  }

  pick(item: MailMenuItem, event?: MouseEvent): void {
    if (item.disabled) return;
    const open = this.overlay.openMenu();
    if (item.children?.length && open) {
      if (open.touch || !event) {
        this.swap.set({ menu: open.id, item });
        this.fly.set(null);
        this.focusSoon(0, 0);
      } else {
        /* A pointer's hover opened the flyout just before the click most people make: the click keeps it open (a click
           toggles it only when it was not opened by that hover, e.g. a second click on an open parent long after). */
        const shown = this.flyout()?.id === item.id;
        const justHovered = shown && performance.now() - this.flownAt < 600;
        this.fly.set(shown && !justHovered ? null : { menu: open.id, item });
        if (event.detail === 0) this.focusSoon(1, 0);
      }
      return;
    }
    this.overlay.closeMenu(item.id);
  }

  unswap(): void {
    const parent = this.swapped();
    this.swap.set(null);
    this.focusSoon(0, Math.max(0, this.rows().findIndex((row) => row.item.id === parent?.id)));
  }

  /** The pointer over a row: it takes the focus (the keys go on from there) and opens or closes the flyout. */
  hover(event: PointerEvent, item?: MailMenuItem): void {
    if (event.pointerType !== 'mouse') return;
    const button = event.currentTarget as HTMLElement;
    const open = this.overlay.openMenu();
    if (open?.request.writer?.contains(document.activeElement)) return;
    if (!(button as HTMLButtonElement).disabled) button.focus({ preventScroll: true });
    if (!open || open.touch || !item) return;
    if (item.children?.length) {
      if (this.flyout()?.id !== item.id) this.flownAt = performance.now();
      this.fly.set({ menu: open.id, item });
    } else if (button.closest('.mx-menu--sub') === null) this.fly.set(null);
  }

  /** Keys inside a menu (level 0, or the flyout 1): arrows, Home, End, Enter, Space, right and left, type-ahead. */
  menuKey(event: KeyboardEvent, level: 0 | 1): void {
    const list = this.items(level);
    if (!list.length) return;
    const active = document.activeElement as HTMLElement | null;
    const at = list.indexOf(active as HTMLButtonElement);
    const move = (to: number): void => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus({ preventScroll: false });
    };
    switch (event.key) {
      case 'ArrowDown': move(at + 1); return;
      case 'ArrowUp': move(at < 0 ? list.length - 1 : at - 1); return;
      case 'Home': move(0); return;
      case 'End': move(list.length - 1); return;
      case 'ArrowRight': {
        const id = active?.getAttribute('data-id');
        const item = level === 0 ? this.rows().find((row) => row.item.id === id)?.item : undefined;
        const open = this.overlay.openMenu();
        if (item?.children?.length && open && !open.touch) {
          event.preventDefault();
          this.fly.set({ menu: open.id, item });
          this.focusSoon(1, 0);
        } else if (item?.children?.length) {
          event.preventDefault();
          this.pick(item);
        }
        return;
      }
      case 'ArrowLeft':
        if (level === 1) {
          event.preventDefault();
          const parent = this.flyout();
          this.fly.set(null);
          this.focusSoon(0, Math.max(0, this.rows().findIndex((row) => row.item.id === parent?.id)));
        } else if (this.swapped()) {
          event.preventDefault();
          this.unswap();
        }
        return;
      case 'Tab':
        event.preventDefault();
        this.overlay.closeMenu(null);
        return;
      default:
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && event.key !== ' ') {
          const now = Date.now();
          this.typed = (now - this.typedAt > 700 ? '' : this.typed) + event.key.toLocaleLowerCase('nl');
          this.typedAt = now;
          const from = at < 0 ? 0 : at + (this.typed.length === 1 ? 1 : 0);
          for (let step = 0; step < list.length; step++) {
            const button = list[(from + step) % list.length];
            if ((button.querySelector('.mx-menu__label')?.textContent ?? '').trim().toLocaleLowerCase('nl').startsWith(this.typed)) {
              event.preventDefault();
              button.focus({ preventScroll: false });
              return;
            }
          }
        }
    }
  }

  /** Esc closes the newest layer (a flyout, swapped rows, the menu, the top sheet); it goes no further. */
  onKey(event: KeyboardEvent): void {
    const writer = this.overlay.openMenu()?.request.writer;
    if (writer?.contains(document.activeElement) && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      this.menuKey(event, 0);
      return;
    }
    if (event.key !== 'Escape' || !this.overlay.anyOpen()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (this.flyout()) {
      const parent = this.flyout();
      this.fly.set(null);
      this.focusSoon(0, Math.max(0, this.rows().findIndex((row) => row.item.id === parent?.id)));
    } else if (this.swapped()) {
      this.unswap();
    } else {
      this.overlay.closeTop();
    }
  }

  /** A turn or a fold: a menu's place is gone with it. */
  onResize(): void {
    const open = this.overlay.openMenu();
    if (open && !open.request.writer) this.overlay.closeMenu(null);
  }

  /* ------------------------------------------------------------ a half sheet follows the finger down */

  dragStart(event: PointerEvent, sheet: OpenSheet): void {
    const element = (event.currentTarget as HTMLElement).closest<HTMLElement>('.mx-sheet');
    if (!element || event.button > 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.drag = { id: sheet.id, y: event.clientY, at: event.timeStamp, dy: 0, element };
    element.classList.add('is-dragging');
  }

  dragMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    drag.dy = event.clientY - drag.y;
    drag.element.style.setProperty('--mx-drag', `${Math.round(dragOffset(drag.dy))}px`);
  }

  dragEnd(event: PointerEvent, sheet: OpenSheet): void {
    const drag = this.drag;
    if (!drag || drag.id !== sheet.id) return;
    this.drag = null;
    drag.element.classList.remove('is-dragging');
    const velocity = drag.dy / Math.max(1, event.timeStamp - drag.at);
    if (event.type === 'pointerup' && dragCloses(drag.dy, velocity)) {
      sheet.ref.close();
    } else {
      drag.element.style.removeProperty('--mx-drag');
    }
  }

  /* ------------------------------------------------------------ places */

  private items(level: 0 | 1): HTMLButtonElement[] {
    const menu = this.host.nativeElement.querySelectorAll<HTMLElement>('.mx-menu')[level];
    return menu ? Array.from(menu.querySelectorAll<HTMLButtonElement>('.mx-menu__item:not(:disabled)')) : [];
  }

  private focusSoon(level: 0 | 1, index: number): void {
    if (this.overlay.openMenu()?.request.writer?.contains(document.activeElement)) {
      // The touch submenu reuses the same scrolling card. Show its Back row
      // even when the previous set of actions was scrolled to its last row.
      this.host.nativeElement.querySelector<HTMLElement>('.mx-menu')?.scrollTo(0, 0);
      return;
    }
    requestAnimationFrame(() => this.items(level)[index]?.focus({ preventScroll: true }));
  }

  /**
   * The layer's box and the band the anchor's page allows: `left`/`right` for a floating box (8 from the edges),
   * `edgeLeft`/`edgeRight` for an edge-to-edge one. The open Duo held sideways: never across the hinge, nothing within
   * 12 px of it (--em-sz-duo-hinge-guard).
   */
  private bounds(anchor: Element | null): { box: DOMRect; left: number; right: number; edgeLeft: number; edgeRight: number } {
    const box = this.host.nativeElement.getBoundingClientRect();
    /* Inside the native app a floating box also stays 8 off the side insets: the Duo's strip is the host's. */
    const inset = this.hostInsets();
    let left = 8 + inset.left;
    let right = box.width - 8 - inset.right;
    let edgeLeft = 0;
    let edgeRight = box.width;
    const side = this.layout.state() === 'duo-side' ? this.canvas.sideOf(anchor) : null;
    if (side) {
      const hinge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hinge-x')) - box.left;
      if (Number.isFinite(hinge)) {
        if (side === 'left') { right = Math.min(right, hinge - 12); edgeRight = hinge - 12; }
        else { left = Math.max(left, hinge + 12); edgeLeft = hinge + 12; }
      }
    }
    return { box, left, right, edgeLeft, edgeRight };
  }

  /**
   * Inside the native app, what its chrome takes (B1): the top inset (--safe-t: the status bar and the native bar, a
   * constant on the Duo's strip poses) and the side insets (the Duo's strip). Elsewhere nothing.
   */
  private hostInsets(): { top: number; left: number; right: number } {
    if (!this.layout.hosted) return { top: 0, left: 0, right: 0 };
    const style = getComputedStyle(this.host.nativeElement);
    const px = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;
    return { top: px('--safe-t'), left: px('--safe-l'), right: px('--safe-r') };
  }

  /** The anchor's rectangle, in the layer's coordinates. */
  private anchorRect(anchor: Element | { x: number; y: number }, box: DOMRect): { left: number; top: number; right: number; bottom: number } {
    if (anchor instanceof Element) {
      const rect = anchor.getBoundingClientRect();
      return { left: rect.left - box.left, top: rect.top - box.top, right: rect.right - box.left, bottom: rect.bottom - box.top };
    }
    return { left: anchor.x - box.left, top: anchor.y - box.top, right: anchor.x - box.left, bottom: anchor.y - box.top };
  }

  private placeMenu(open: OpenMenu, fresh: boolean): void {
    const root = this.host.nativeElement;
    const menu = root.querySelector<HTMLElement>('.mx-menu:not(.mx-menu--sub)');
    if (!menu) return;
    const anchorElement = open.request.anchor instanceof Element ? open.request.anchor : null;
    const { box, left: minX, right: maxX } = this.bounds(anchorElement);
    const at = this.anchorRect(open.request.anchor, box);
    const writer = open.request.writer;
    const inset = writer ? parseFloat(getComputedStyle(root).getPropertyValue('--safe-t')) || 0 : this.hostInsets().top;
    const top = 8 + inset;
    if (writer) {
      // Prefer a scrollable card ending just above +. If the anchor is
      // unusually high the existing collision logic can flip it below.
      const room = Math.floor(Math.max(at.top - top - 6, box.height - 8 - at.bottom - 6, 0));
      menu.style.maxHeight = `min(${room}px, 7 * var(--em-sz-menu-item) + 12px)`;
      if (fresh) menu.scrollTop = 0;
      // Keep the existing AI shortcut independently tappable if available.
      // The rest of the scrim (especially over Send) still eats outside taps.
      const scrim = root.querySelector<HTMLElement>('.mx-scrim');
      const shortcut = writer.querySelector('.mc__spark-in:enabled, .mc__go[data-go="claude"]');
      if (scrim && shortcut) {
        const { left, right, top, bottom } = this.anchorRect(shortcut, box);
        scrim.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0,
          ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`;
      } else scrim?.style.removeProperty('clip-path');
    } else {
      menu.style.removeProperty('max-height');
      root.querySelector<HTMLElement>('.mx-scrim')?.style.removeProperty('clip-path');
    }
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const pointLike = !anchorElement;
    const align = open.request.align ?? (pointLike ? 'start' : (at.left + at.right) / 2 > (minX + maxX) / 2 ? 'end' : 'start');
    let x = align === 'end' ? at.right - width : at.left;
    x = Math.min(Math.max(x, minX), Math.max(minX, maxX - width));
    /* The touch tray (4.9): 8 above the lifted element; a menu that has no room under the element goes above the tray. */
    const tray = root.querySelector<HTMLElement>('.mx-tray');
    let trayTop: number | null = null;
    if (tray) {
      const trayWidth = tray.offsetWidth;
      const tx = Math.min(Math.max(at.left, minX), Math.max(minX, maxX - trayWidth));
      trayTop = Math.max(top, at.top - 8 - tray.offsetHeight);
      tray.style.left = `${Math.round(tx)}px`;
      tray.style.top = `${Math.round(trayTop)}px`;
      tray.classList.add('is-placed');
    }
    const gap = tray ? 8 : pointLike ? 2 : 6;
    const below = at.bottom + gap;
    const above = (trayTop !== null ? trayTop - 8 : at.top - gap) - height;
    const fitsBelow = below + height <= box.height - 8;
    /* Where neither side has room: a menu that opens upward stays as high as it may (over as little of its button as it
       can), one that opens downward as low as it may. */
    let y = open.request.side === 'above' ? (above >= top ? above : fitsBelow ? below : top)
      : fitsBelow ? below : above >= top ? above : Math.max(top, box.height - 8 - height);
    y = Math.max(top, Math.min(y, box.height - 8 - height));
    const fromAbove = y >= at.bottom;
    menu.style.left = `${Math.round(x)}px`;
    menu.style.top = `${Math.round(y)}px`;
    menu.style.transformOrigin = `${align === 'end' ? 'right' : 'left'} ${fromAbove ? 'top' : 'bottom'}`;
    menu.classList.add('is-placed');
    const lift = open.request.lift;
    const spot = root.querySelector<HTMLElement>('.mx-spot');
    if (lift && spot) {
      const rect = this.anchorRect(lift, box);
      /* A bubble taller than the room: the menu lies over its foot, and the lift ends 8 above the menu with a fade. */
      const cut = y > rect.top + 48 && y < rect.bottom + gap;
      const bottom = cut ? y - 8 : rect.bottom;
      spot.style.left = `${Math.round(rect.left)}px`;
      spot.style.top = `${Math.round(rect.top)}px`;
      spot.style.width = `${Math.round(rect.right - rect.left)}px`;
      spot.style.height = `${Math.round(bottom - rect.top)}px`;
      spot.style.borderRadius = getComputedStyle(lift).borderRadius;
      spot.classList.toggle('is-cut', cut);
    }
    const sub = root.querySelector<HTMLElement>('.mx-menu--sub');
    const parentId = this.flyout()?.id;
    const row = parentId ? menu.querySelector<HTMLElement>(`.mx-menu__item[data-id="${CSS.escape(parentId)}"]`) : null;
    if (sub && row) {
      const rect = row.getBoundingClientRect();
      const subWidth = sub.offsetWidth;
      const subHeight = sub.offsetHeight;
      let sx = rect.right - box.left + 4;
      if (sx + subWidth > maxX) sx = rect.left - box.left - 4 - subWidth;
      sx = Math.min(Math.max(sx, minX), Math.max(minX, maxX - subWidth));
      const sy = Math.max(top, Math.min(rect.top - box.top - 6, box.height - 8 - subHeight));
      sub.style.left = `${Math.round(sx)}px`;
      sub.style.top = `${Math.round(sy)}px`;
      sub.classList.add('is-placed');
    }
    if (fresh) {
      /* The first row takes the focus only for a keyboard opening (Enter or Space on the button); a click focuses the card. */
      if (open.keys) this.items(0)[0]?.focus({ preventScroll: true });
      else if (!writer?.contains(document.activeElement)) menu.focus({ preventScroll: true });
    }
  }

  private sheetElement(sheet: OpenSheet): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(`.mx-sheet[data-sheet="${sheet.id}"]`);
  }

  /** A sheet in its place; `again` after a turn, a fold or a change of its height (the focus stays where it is). */
  private placeSheet(sheet: OpenSheet, again = false): void {
    const element = this.sheetElement(sheet);
    if (!element || (!again && element.classList.contains('is-placed'))) return;
    const first = !element.dataset['placedH'];
    for (const name of ['width', 'left', 'top', 'transform-origin']) element.style.removeProperty(name);
    element.classList.remove('is-tall');
    const anchor = sheet.options.anchor ?? null;
    const { box, left: minX, right: maxX, edgeLeft, edgeRight } = this.bounds(anchor ?? sheet.opener);
    if (sheet.mode === 'popover') {
      element.style.width = `${Math.min(sheet.width ?? 360, maxX - minX)}px`;
      const at = anchor ? this.anchorRect(anchor, box) : { left: minX, top: box.height / 2, right: minX, bottom: box.height / 2 };
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const x = Math.min(Math.max(at.left, minX), Math.max(minX, maxX - width));
      const above = at.top - 8 - height;
      const y = above >= 8 ? above : Math.max(8, Math.min(at.bottom + 8, box.height - 8 - height));
      element.style.left = `${Math.round(x)}px`;
      element.style.top = `${Math.round(y)}px`;
      element.style.transformOrigin = `left ${above >= 8 ? 'bottom' : 'top'}`;
    } else if (sheet.mode === 'dialog') {
      const width = Math.min(sheet.width ?? 480, maxX - minX);
      element.style.width = `${width}px`;
      element.style.left = `${Math.round(minX + (maxX - minX - width) / 2)}px`;
    } else {
      const width = Math.min(edgeRight - edgeLeft, 640);
      element.style.width = `${width}px`;
      element.style.left = `${Math.round((edgeLeft + (edgeRight - edgeLeft - width) / 2) * 2) / 2}px`;
      /* The open Duo upright: a sheet ends below the crease (45 %) or takes the whole height. */
      if (this.layout.state() === 'duo-up') element.classList.toggle('is-tall', element.offsetHeight > box.height * 0.45);
    }
    element.classList.add('is-placed');
    element.dataset['placedH'] = String(element.offsetHeight);
    if (first) element.focus({ preventScroll: true });
  }
}

/** Rows of a menu: the glyph of each, and whether it opens a submenu. */
function toRows(items: MailMenuItem[]): MenuRow[] {
  return items.map((item) => ({ item, glyph: mailIconOf(item.iconName), parent: !!item.children?.length }));
}
