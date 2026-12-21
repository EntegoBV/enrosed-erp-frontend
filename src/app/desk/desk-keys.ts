import { deskOn } from './desk-screen';

/**
 * Keys and list gestures on the desk.
 * - The arrow keys walk a list that has no keys of its own: with the focus on a row link or row button, ↑ and ↓ go to
 *   the next and previous row, Home and End to the first and last. Enter stays the browser's (it opens a link, presses
 *   a button). Lists that bring their own keys are left alone, by name and because their handler marks the event.
 * - Cmd/Ctrl+S never opens the browser's "Save page as": an editor that saves takes the key first (they all listen on
 *   the document, or on the window before the kit's listener); what is left is swallowed.
 * - A held Enter does not run on from a button into what that button opened (a menu, a question).
 * - The wheel never changes a number. A browser steps a focused number field on every wheel event over it, so an amount
 *   changed while the user only meant to scroll the form, and the form stood still. Here the wheel scrolls what it
 *   would scroll anywhere else; the field keeps its number and the caret.
 * The row gestures of Verkoop and Inkoop (a two-finger sideways swipe on the trackpad, a mouse button held down for the
 * row menu) are the app's own and stay as they are: the kit must never keep a pointer or wheel event from a row.
 */
/** Screens whose lists bring their own arrow keys (the menus map, section (c)), widgets with keys of their own, and the
    navigation (the sidebar belongs to the shell). */
const OWN_KEYS = [
  'app-sales-list', 'app-purchase-list', 'app-product-list', 'app-costs-page', 'app-files-desktop', 'app-supplier-list',
  'app-stock-page', 'app-douane-page', 'app-activity-page', 'app-more-page', 'app-deleted-items-page',
  'app-website-builder-page', 'app-website-categories-page',
  '[role=grid]', '[role=listbox]', '[role=menu]', '[role=tree]', '[role=tablist]', '[role=radiogroup]', '[role=toolbar]',
  '.cm', 'nav',
].join(', ');
const ROW_TARGET = 'a[href], button:not(:disabled)';
/** A row takes at least this share of its list's width: a column of rows, not a toolbar or a row of chips. */
const ROW_WIDE = 0.4;
const WALK_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

function visible(element: Element): boolean {
  return element.getClientRects().length > 0;
}

/**
 * The rows of the list the focused link or button belongs to, read from the markup alone: the controls of the same
 * tag and first class beside it (directly, or one wrapper deep, as in Klanten where each row is a `.list-item` around
 * its button), stacked one under the other and each taking a good part of the list's width. Lists differ in their
 * class names (`.wk-tr`, `.list-item`, `.prospect-row`, …); this shape is what they share.
 */
function rowsOf(focused: HTMLElement): HTMLElement[] | null {
  const first = focused.classList[0];
  if (!first) return null;
  const control = `${focused.tagName.toLowerCase()}.${CSS.escape(first)}`;
  const scopes: Array<[Element | null, string]> = [[focused.parentElement, ':scope > '], [focused.parentElement?.parentElement ?? null, ':scope > * > ']];
  for (const [scope, path] of scopes) {
    if (!scope) continue;
    /* Not a row of this list: one that lies in an area with keys of its own (the sidebar's foot link stood paired with
       the first link of the navigation beside it). */
    const rows = Array.from(scope.querySelectorAll<HTMLElement>(path + control))
      .filter((row) => visible(row) && row.matches(ROW_TARGET) && !row.closest(OWN_KEYS));
    if (rows.length < 2 || !rows.includes(focused)) continue;
    const width = scope.getBoundingClientRect().width;
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const stacked = boxes.every((box, i) => box.width >= width * ROW_WIDE && (i === 0 || box.top >= boxes[i - 1].bottom - 1));
    return stacked ? rows : null;
  }
  return null;
}

/** The element that scrolls the row: an inner pane, or the page. */
function scroller(element: Element, sideways = false): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const overflow = sideways ? style.overflowX : style.overflowY;
    const more = sideways ? node.scrollWidth > node.clientWidth : node.scrollHeight > node.clientHeight;
    if (more && (overflow === 'auto' || overflow === 'scroll')) return node;
  }
  return null;
}

/** Brings a row into view and out from under whatever sticks over it: a page or table head, a bar at the bottom. */
function reveal(doc: Document, row: Element): void {
  row.scrollIntoView({ block: 'nearest' });
  const pane = scroller(row);
  /* More than one thing can stick over a list (the page bar and a card's own head, as on Kasprognose): a pass for each. */
  for (let pass = 0; pass < 3; pass++) {
    const box = row.getBoundingClientRect();
    const x = box.left + Math.min(24, box.width / 2);
    /* What lies over the row: at its top edge (a sticky head), else at its bottom edge (a bar at the bottom of the view). */
    const probe = [box.top + 1, box.bottom - 2].map((y) => doc.elementFromPoint(x, y)).find((hit) => hit && !row.contains(hit));
    if (!probe) return;
    let cover: Element = probe;
    while (cover.parentElement && !['sticky', 'fixed'].includes(getComputedStyle(cover).position)) cover = cover.parentElement;
    /* A box around the row is no head and no foot: <html> when nothing on the way is sticky or fixed, a dialog's fixed
       overlay, a sticky pane that holds the list. Scrolling by such a box would throw the list back by up to a page. */
    if (cover.contains(row)) return;
    const mask = cover.getBoundingClientRect();
    if (mask.bottom <= box.top || mask.top >= box.bottom) return;
    const port = pane?.getBoundingClientRect();
    /* A head hangs at the top of the view: the row comes out below it. A foot or an action bar hangs at the bottom:
       the row comes out above it (scrolling back there would push it further under). Each with a little air. */
    const foot = (port?.bottom ?? doc.documentElement.clientHeight) - mask.bottom < mask.top - (port?.top ?? 0);
    const by = foot ? box.bottom - mask.top + 6 : box.top - mask.bottom - 6;
    if (pane) pane.scrollBy({ top: by });
    else doc.defaultView?.scrollBy({ top: by });
  }
}

export function installDeskKeys(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};

  /* A held Enter: its repeats stop here, before a menu or a question opened by the first press can take them. */
  const onKeyDownEarly = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || !event.repeat || !deskOn(doc)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches('button, a[href], [role=button], [role=menuitem], [role=option]')) return;
    event.preventDefault();
    event.stopPropagation();
  };

  /* After the app's own listeners (document, and the window listeners registered before the kit). */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !deskOn(doc)) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      return;
    }
    if (!WALK_KEYS.has(event.key) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const focused = doc.activeElement;
    if (!(focused instanceof HTMLElement) || !focused.matches(ROW_TARGET) || focused.closest(OWN_KEYS)) return;
    const rows = rowsOf(focused);
    if (!rows) return;
    const at = rows.indexOf(focused);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
      : Math.min(Math.max(at + (event.key === 'ArrowDown' ? 1 : -1), 0), rows.length - 1);
    event.preventDefault();
    if (next === at) return;
    rows[next].focus({ preventScroll: true });
    reveal(doc, rows[next]);
  };

  /* The listener that may stop a wheel event sits on the one number field that has the focus, never on the page: a
     page-wide one would make all scrolling wait for script. */
  let numberField: HTMLInputElement | null = null;
  /* What the wheel moves: the pane the field stands in, else the page. Never what lies behind a dialog: the app holds
     that page still with overflow, which stops the wheel but not a scroll from script. */
  const wheelScrolls = (field: Element, sideways = false): Element | Window | null => {
    const dialog = field.closest('.overlay');
    const pane = scroller(field, sideways);
    if (!dialog) return pane ?? view;
    return pane && dialog.contains(pane) ? pane : null;
  };
  const onNumberWheel = (event: WheelEvent): void => {
    /* A purely sideways turn steps nothing: the browser scrolls the table under the field itself. */
    if (!deskOn(doc) || !numberField || !event.deltaY || !event.cancelable || event.ctrlKey || event.defaultPrevented) return;
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? view.innerHeight : 1;
    wheelScrolls(numberField)?.scrollBy({ top: event.deltaY * unit, behavior: 'instant' });
    if (event.deltaX) wheelScrolls(numberField, true)?.scrollBy({ left: event.deltaX * unit, behavior: 'instant' });
  };
  const leaveNumber = (): void => {
    numberField?.removeEventListener('wheel', onNumberWheel);
    numberField = null;
  };
  const onFocusIn = (event: FocusEvent): void => {
    leaveNumber();
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type !== 'number') return;
    numberField = field;
    field.addEventListener('wheel', onNumberWheel, { passive: false });
  };

  view.addEventListener('keydown', onKeyDownEarly, true);
  view.addEventListener('keydown', onKeyDown);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', leaveNumber);
  return () => {
    leaveNumber();
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', leaveNumber);
    view.removeEventListener('keydown', onKeyDownEarly, true);
    view.removeEventListener('keydown', onKeyDown);
  };
}
