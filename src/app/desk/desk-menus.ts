import { deskOn } from './desk-screen';

/**
 * Menus on the desk: what a desktop menu does that the app's row menu (shared/context-menu.ts, `.cm`) does not.
 * Delegated listeners on the document that read the menu's markup and never call into it.
 * - One highlight. The mouse moves the keyboard's item along with it, and while the keys move, the mouse's highlight
 *   rests (`data-dk-keys` on the menu, styles/desk/_menus.scss), so two items never light up at once.
 * - Type-ahead. In a menu without a search field, letters go to the next item that starts with them.
 * - The row a menu is about stays marked (`data-dk-menu-row`) while the menu is open.
 * - A right-click on a row that has a ⋯ button but no right-click of its own presses that ⋯ (ROW_MENUS below).
 * - "Bewaarde filters" (a native <details>, shared/order-register.ts) closes on a press outside it and on Escape.
 * The phone shape of a menu (`.cm--touch`, the sheet) is never touched; every handler returns at once without
 * `<html data-desk>`.
 */
const MENU = '.cm:not(.cm--touch)';
const ITEM = '.cm__item';
const ROW = '[role=row]:not(.wk-thead), tr, li, .list-item';
/** Higher than this, an element that matches ROW is a section or a card, not a row a menu is about. */
const ROW_MAX_PX = 240;
const ROW_SEARCH_DEPTH = 6;
const TYPE_AHEAD_MS = 600;
const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable=false])';
const SAVED_FILTERS = 'details.register-tools__saved[open]';

/**
 * Lists whose rows have a ⋯ menu but no right-click: a right-click on such a row presses its ⋯, so the row's own menu
 * opens (at the ⋯, where that list always opens it). Only lists checked in the source and on the local stand are here;
 * `button` is looked up inside the row.
 * Not here, on purpose: Klanten (customer-list.ts) and Leveranciers (supplier-list.ts) have no ⋯ on their rows (the
 * supplier's ⋯ sits in the detail card, not in the row), so their rows keep the browser's menu. Lists with a right-click
 * of their own (Verkoop, Inkoop, Producten, Kosten & bank, Documenten, TICA) handle the event themselves.
 */
interface RowMenu {
  readonly row: string;
  readonly button: string;
}
const ROW_MENUS: readonly RowMenu[] = [
  /* Voorraad (features/products/stock-page.ts:431, ⋯ at :482): a product row. While counting, the row has no ⋯ (the
     count's own "!" button takes its place), so it keeps the browser's menu then. Series heads have no ⋯. */
  { row: 'app-stock-page .sk-tr', button: ':scope > .sk-act > button:has(> app-icon[name=more])' },
  /* Douane (features/purchasing/douane-page.ts:107, ⋯ at :118): a tariff row; the row in edit is a form without ⋯. */
  { row: 'app-douane-page .dt-row', button: ':scope > .dt-actions > button[aria-haspopup=menu]' },
  /* Home, "Te doen" (features/dashboard/home-desk.ts:284, ⋯ at :301): a task row, on the page and in its sheet. */
  { row: 'app-home-desk .home-task', button: ':scope > .home-task__menu' },
];

function usable(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && !(element instanceof HTMLButtonElement && element.disabled);
}

/** The row an element belongs to: its own row, or the one row beside it in a wrapper (Verkoop's and Inkoop's ⋯ sit
 * next to the row link, inside the swipe wrapper). */
function rowOf(element: Element): HTMLElement | null {
  let node: Element | null = element;
  for (let depth = 0; node && depth < ROW_SEARCH_DEPTH; depth++, node = node.parentElement) {
    if (node.matches(`${MENU}, .overlay, [role=table], [role=grid], table, body`)) return null;
    const row = node.matches(ROW) ? node : node.querySelectorAll(':scope > [role=row]').length === 1
      ? node.querySelector(':scope > [role=row]') : null;
    if (row instanceof HTMLElement) return row.getBoundingClientRect().height <= ROW_MAX_PX ? row : null;
  }
  return null;
}

function hasSelection(doc: Document): boolean {
  const selection = doc.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString().trim() !== '';
}

function labelOf(item: HTMLElement): string {
  return (item.querySelector('b')?.textContent ?? item.textContent ?? '').trim().toLocaleLowerCase('nl');
}

export function installDeskMenus(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};

  /* ---- The row under an open menu. ---- */
  /** What the user last pressed or typed on outside a menu: the row a menu that opens now is about. */
  let opener: Element | null = null;
  let marked: HTMLElement | null = null;
  let pending = false;

  const unmark = (): void => {
    marked?.removeAttribute('data-dk-menu-row');
    marked = null;
  };

  const syncMark = (): void => {
    pending = false;
    const menu = doc.querySelector(MENU);
    if (!menu || !deskOn(doc)) { unmark(); return; }
    /* A menu opened from a choice in the first one is about the same row. */
    if (marked?.isConnected) return;
    unmark();
    const row = opener ? rowOf(opener) : null;
    if (!row) return;
    marked = row;
    row.setAttribute('data-dk-menu-row', '');
  };

  /* After the app had its turn: Angular draws or removes the menu in the frame after the event. */
  const settle = (): void => {
    if (pending) return;
    pending = true;
    view.requestAnimationFrame(() => view.setTimeout(syncMark, 0));
  };

  const noteOpener = (event: Event): void => {
    const target = event.target;
    if (target instanceof Element && !target.closest(MENU)) opener = target;
  };

  /* ---- "Bewaarde filters". ---- */
  const closeSavedFilters = (target: EventTarget | null, refocus: boolean): void => {
    for (const details of Array.from(doc.querySelectorAll<HTMLDetailsElement>(SAVED_FILTERS))) {
      if (target instanceof Node && details.contains(target)) continue;
      const hadFocus = details.contains(doc.activeElement);
      details.open = false;
      /* Escape from elsewhere leaves the focus where it is; the <details> handles Escape inside itself. */
      if (refocus && hadFocus) details.querySelector('summary')?.focus();
    }
  };

  /* ---- Keys and the mouse inside a menu. ---- */
  let typed = '';
  let typedAt = 0;

  const typeAhead = (menu: Element, active: HTMLElement, key: string): boolean => {
    const items = Array.from(menu.querySelectorAll<HTMLElement>(`${ITEM}:not(:disabled)`)).filter(usable);
    if (!items.length) return false;
    const now = view.performance.now();
    const fresh = now - typedAt > TYPE_AHEAD_MS;
    typedAt = now;
    const letter = key.toLocaleLowerCase('nl');
    typed = fresh ? letter : typed + letter;
    /* The same letter again walks through the items that start with it; a word starts where the focus is. */
    const repeat = typed.length > 1 && [...typed].every((char) => char === letter);
    const prefix = repeat ? letter : typed;
    const from = Math.max(0, items.indexOf(active));
    const start = typed.length === 1 || repeat ? from + 1 : from;
    for (let step = 0; step < items.length; step++) {
      const item = items[(start + step) % items.length];
      if (labelOf(item).startsWith(prefix)) {
        item.focus();
        return true;
      }
    }
    return true;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!deskOn(doc)) return;
    noteOpener(event);
    settle();
    if (event.key === 'Escape') closeSavedFilters(null, true);
    const active = doc.activeElement;
    const menu = active instanceof HTMLElement ? active.closest(MENU) : null;
    if (!menu || !(active instanceof HTMLElement)) return;
    if (NAV_KEYS.has(event.key)) { menu.setAttribute('data-dk-keys', ''); return; }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.length !== 1 || event.key === ' ' || menu.querySelector('.cm__search')) return;
    if (!active.matches(ITEM)) return;
    menu.setAttribute('data-dk-keys', '');
    if (typeAhead(menu, active, event.key)) event.preventDefault();
  };

  /* The mouse takes the keyboard's item along: a desktop menu has one current item. A search field keeps the focus,
     so typing in it goes on while the mouse looks around. */
  const onPointerMove = (event: PointerEvent): void => {
    if (!deskOn(doc) || event.pointerType !== 'mouse') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const menu = target.closest(MENU);
    if (!menu) return;
    menu.removeAttribute('data-dk-keys');
    const item = target.closest<HTMLElement>(ITEM);
    const active = doc.activeElement;
    if (!item || item === active || !usable(item) || (active instanceof HTMLInputElement && menu.contains(active))) return;
    item.focus({ preventScroll: true });
  };

  /* ---- Right-click on a row that only has a ⋯. ---- */
  let selectedBeforePress = false;

  const onContextMenu = (event: MouseEvent): void => {
    if (!deskOn(doc)) return;
    noteOpener(event);
    settle();
    if (event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(FIELD) || target.closest('a[href]')) return;
    /* Text the user selected keeps the browser's menu (Kopiëren). A right-click on macOS selects the word under the
       pointer by itself, so what counts is the selection from before the press. */
    if (event.button === 2 ? selectedBeforePress : hasSelection(doc)) return;
    for (const list of ROW_MENUS) {
      const row = target.closest(list.row);
      const button = row?.querySelector<HTMLElement>(list.button);
      if (!button || !usable(button)) continue;
      event.preventDefault();
      if (hasSelection(doc)) doc.getSelection()?.removeAllRanges();
      button.click();
      return;
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!deskOn(doc)) return;
    noteOpener(event);
    if (event.button === 2) selectedBeforePress = hasSelection(doc);
    closeSavedFilters(event.target, false);
  };

  const onAfter = (): void => {
    if (deskOn(doc) || marked) settle();
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('pointermove', onPointerMove);
  doc.addEventListener('contextmenu', onContextMenu);
  doc.addEventListener('click', onAfter);
  doc.addEventListener('pointerup', onAfter);
  return () => {
    unmark();
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('pointermove', onPointerMove);
    doc.removeEventListener('contextmenu', onContextMenu);
    doc.removeEventListener('click', onAfter);
    doc.removeEventListener('pointerup', onAfter);
  };
}
