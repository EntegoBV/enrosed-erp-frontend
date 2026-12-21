import { deskOn, onDeskChange } from './desk-screen';

/**
 * Tooltips on the desk: one small dark tip in place of the browser's own, which comes late, cannot be styled and never
 * shows for the keyboard. Its text is what the app already wrote: the `title` of the element under the pointer, or the
 * `aria-label` of an icon-only button or link (the × of every dialog, most ⋯ buttons), so no new words reach the screen.
 * - It shows after a short rest on the control, at once when the pointer comes straight from a control whose tip just
 *   showed, and on keyboard focus (always after the rest, so walking a list with the arrow keys stays calm).
 * - It goes on leave, press, key, scroll, wheel and when the control leaves the page.
 * - While the pointer is on a control with a tip its `title` is set aside, so the browser's tip cannot show as well; it
 *   is put back untouched on leave. Aside means EMPTY, not absent: an element without a title takes the advisory text
 *   of the nearest ancestor that has one (the HTML rule), so the browser would show a titled cell's or row's hint beside
 *   the kit's tip; an empty title says the element has none. And only on a present attribute is Angular's removal
 *   (`[attr.title]="… : null"`) a change the observer hears. If the app rewrites or removes the title meanwhile, that is
 *   what is kept and put back.
 * - No tip where it would only repeat words that are readable in full on the control.
 * - No tip for a row or a panel (anything wider or taller than a control, or a control whose press area is stretched
 *   over its row): a dark box over the list the user is reading is noise. Such an element keeps its `title` untouched,
 *   so the browser's own late hint still serves it.
 * The tip is the only element the kit draws. It is a child of <body> with role=tooltip, pointer-events none and the
 * popover attribute (for the top layer), and
 * carries nothing the app's overlay registries look for (.overlay, .cm, [data-kit-overlay], .toast, [role=dialog]):
 * a visible tip must never silence the page's shortcuts or the reload guard.
 */
const REST_MS = 450;
/** A tip that went less than this long ago makes the next one show at once, as on a desktop. */
const WARM_MS = 300;
const GAP_PX = 6;
const EDGE_PX = 8;
/** Above these sizes the element is a row or a panel, not a control: the kit shows no tip for it. */
const WIDE_PX = 320;
const TALL_PX = 80;
/** A control this close to the window's left edge (the folded sidebar) gets its tip beside it, not over its neighbour. */
const EDGE_RAIL_PX = 120;
const LABELLED_CONTROL = 'button, a[href], [role=button], [role=link], [role=tab], [role=menuitem]';
/** Text that names nothing: an element whose text has no letter or digit is icon-only (×, ⋯, +, an svg). */
const WORDS = /[\p{L}\p{N}]/u;
/** How far down a control the check for cut-off text looks; a control holds a few spans, not a page. */
const CLIP_SCAN_LIMIT = 40;

type Source = 'title' | 'label';

interface Target {
  element: Element;
  source: Source;
  text: string;
}

/** Letters and digits only, lower case: "Verkoop · 5" and "Verkoop 5" say the same thing. */
function gist(text: string): string {
  return Array.from(text.toLowerCase()).filter((char) => WORDS.test(char)).join('');
}

/** What the element under the pointer would show as its tip, judged on the element itself only. */
function ownTip(element: Element): Target | null {
  /* An iframe's title names the frame for a screen reader; on a component's host (app-page-header, app-load-error)
     `title` is an input of the component, not a hint. */
  if (element.tagName === 'IFRAME' || element.tagName.includes('-')) return null;
  const title = element.getAttribute('title');
  if (title !== null && title.trim()) return { element, source: 'title', text: title };
  if (!element.matches(LABELLED_CONTROL)) return null;
  const label = element.getAttribute('aria-label');
  if (!label?.trim() || WORDS.test(element.textContent ?? '')) return null;
  return { element, source: 'label', text: label };
}

/**
 * A row or a panel: too large for a tip of the kit. A control whose press area is stretched over its row by a
 * pseudo-element (the titles of "Te doen" on the home screen: ::after { position: absolute; inset: 0 }) is the row for
 * the pointer, whatever the size of its own box: the tip would come for the whole row and lie over the row's own text.
 */
function large(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (box.width > WIDE_PX || box.height > TALL_PX) return true;
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  return ['::before', '::after'].some((pseudo) => {
    const style = view.getComputedStyle(element, pseudo);
    return style.content !== 'none' && style.position === 'absolute'
      && (parseFloat(style.width) > WIDE_PX || parseFloat(style.height) > TALL_PX);
  });
}

/** The innermost element from `start` up that carries a tip, as the browser picks the innermost title. */
function findTip(start: Element, held: Target | null): Target | null {
  for (let node: Element | null = start; node; node = node.parentElement) {
    if (held && node === held.element) return held;
    const tip = ownTip(node);
    /* The innermost title is the one the browser would show; when it sits on a row, the browser keeps it. */
    if (tip) return large(node) ? null : tip;
    /* A dialog, sheet or menu is a layer of its own: the page around it does not lend it a tip. */
    if (node.matches('.overlay, .cm, dialog, [role=dialog]')) return null;
  }
  return null;
}

/** True when some text inside the control is cut off (an ellipsis or a clamp). */
function cutOff(element: Element): boolean {
  const parts = [element, ...Array.from(element.querySelectorAll('*')).slice(0, CLIP_SCAN_LIMIT)];
  return parts.some((part) => (part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1)
    || (part.clientHeight > 0 && part.scrollHeight > part.clientHeight + 1));
}

/** A tip that says only what the control already shows in full is noise. */
function repeatsVisibleText(target: Target): boolean {
  const shown = target.element instanceof HTMLElement ? target.element.innerText : target.element.textContent ?? '';
  return gist(shown) !== '' && gist(shown) === gist(target.text) && !cutOff(target.element);
}

export function installDeskTooltips(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};
  let tip: HTMLElement | null = null;
  /** The top layer (the popover API); a browser without it shows the tip as a fixed element instead. */
  const topLayer = typeof HTMLElement.prototype.showPopover === 'function';
  /** The control the tip belongs to (shown or waiting for its rest). */
  let current: Target | null = null;
  let byFocus = false;
  let shown = false;
  /** The control was pressed: no tip again until the pointer has left it. */
  let pressed = false;
  let lastHidden = 0;
  let lastPress = 0;
  let restTimer = 0;
  let watchTimer = 0;
  /** The title set aside from the element under the pointer (null: it has none), and the observer that keeps it current. */
  let aside: { element: Element; title: string | null; watch: MutationObserver } | null = null;

  const tipElement = (): HTMLElement => {
    if (tip?.isConnected) return tip;
    tip = doc.createElement('div');
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('data-dk-tip', '');
    /* A manual popover: shown, it enters the browser's top layer, above a modal <dialog> (the ⌘K palette, the
       customer picker) that no z-index can reach; it never closes another popover. */
    if (topLayer) tip.popover = 'manual';
    else tip.hidden = true;
    doc.body.append(tip);
    return tip;
  };

  const setAside = (element: Element): void => {
    if (aside?.element === element) return;
    putBack();
    const watch = new MutationObserver(() => {
      if (!aside) return;
      /* The app changed the title while it was aside: that value is the one to keep (null if it took it away). */
      aside.title = element.getAttribute('title');
      element.setAttribute('title', '');
      watch.takeRecords();
      if (current?.element === element && current.source === 'title') {
        if (aside.title?.trim()) {
          current.text = aside.title;
          if (shown && tip) { tip.textContent = aside.title; place(); }
        } else {
          hide();
        }
      }
    });
    aside = { element, title: element.getAttribute('title'), watch };
    element.setAttribute('title', '');
    watch.observe(element, { attributes: true, attributeFilter: ['title'] });
  };

  const putBack = (): void => {
    if (!aside) return;
    const { element, watch } = aside;
    /* A change the app made in this same task has not reached the observer yet: what the element carries is the app's. */
    const title = watch.takeRecords().length ? element.getAttribute('title') : aside.title;
    watch.disconnect();
    aside = null;
    if (title === null) element.removeAttribute('title');
    else element.setAttribute('title', title);
  };

  const place = (): void => {
    if (!tip || !current) return;
    const box = current.element.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    if (box.right <= EDGE_RAIL_PX) {
      const middle = box.top + box.height / 2 - height / 2;
      tip.style.left = `${Math.round(box.right + GAP_PX)}px`;
      tip.style.top = `${Math.round(Math.min(Math.max(middle, EDGE_PX), view.innerHeight - EDGE_PX - height))}px`;
      return;
    }
    let top = box.bottom + GAP_PX;
    if (top + height > view.innerHeight - EDGE_PX) {
      const above = box.top - GAP_PX - height;
      top = above >= EDGE_PX ? above : Math.max(EDGE_PX, view.innerHeight - EDGE_PX - height);
    }
    const left = Math.min(Math.max(box.left + box.width / 2 - width / 2, EDGE_PX), view.innerWidth - EDGE_PX - width);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };

  const show = (): void => {
    restTimer = 0;
    if (!current || !current.element.isConnected || !deskOn(doc)) { hide(); return; }
    if (repeatsVisibleText(current)) return;
    const element = tipElement();
    element.textContent = current.text;
    /* Shown again each time, so it comes above a dialog that opened while it was hidden. */
    if (topLayer) {
      if (element.matches(':popover-open')) element.hidePopover();
      element.showPopover();
    } else {
      element.hidden = false;
    }
    shown = true;
    place();
    view.clearInterval(watchTimer);
    /* A control can leave the page without any event reaching the document (a list re-rendered under the pointer). */
    watchTimer = view.setInterval(() => { if (!current?.element.isConnected || !deskOn(doc)) hide(); }, 200);
  };

  const hide = (): void => {
    view.clearTimeout(restTimer);
    view.clearInterval(watchTimer);
    restTimer = 0;
    if (shown) lastHidden = Date.now();
    shown = false;
    if (!tip) return;
    if (!topLayer) tip.hidden = true;
    else if (tip.matches(':popover-open')) tip.hidePopover();
  };

  /** Forget the control as well: the pointer or the focus has left it. */
  const release = (): void => {
    hide();
    current = null;
    byFocus = false;
    pressed = false;
    putBack();
  };

  const schedule = (target: Target, focus: boolean): void => {
    const warm = !focus && (shown || Date.now() - lastHidden < WARM_MS);
    hide();
    current = target;
    byFocus = focus;
    if (warm) show();
    else restTimer = view.setTimeout(show, REST_MS);
  };

  const onPointerOver = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || !deskOn(doc)) return;
    const start = event.target;
    if (!(start instanceof Element)) return;
    const target = findTip(start, current && !byFocus ? current : null);
    if (target && current && target.element === current.element && !byFocus) return;
    release();
    if (!target) return;
    /* A label tip too: the control has no title of its own, but a titled ancestor would lend it one. */
    setAside(target.element);
    schedule(target, false);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || !current || byFocus) return;
    /* The rest starts again while the pointer still travels over the control. */
    if (restTimer && !pressed) {
      view.clearTimeout(restTimer);
      restTimer = view.setTimeout(show, REST_MS);
    }
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (!current || byFocus) return;
    const next = event.relatedTarget;
    if (next instanceof Node && current.element.contains(next)) return;
    /* Leaving the window altogether, or onto an element without a tip: pointerover handles a new control. */
    if (!(next instanceof Element)) release();
  };

  const onPress = (): void => {
    lastPress = Date.now();
    if (!current) return;
    hide();
    pressed = true;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Shift' || event.key === 'Meta' || event.key === 'Control' || event.key === 'Alt') return;
    if (current) hide();
  };

  const onFocusIn = (event: FocusEvent): void => {
    if (!deskOn(doc)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches(':focus-visible')) return;
    /* A field focused by a click matches :focus-visible too; its tip belongs to the pointer, which already has it. */
    if (Date.now() - lastPress < WARM_MS) return;
    const own = ownTip(target);
    if (!own || large(target)) return;
    if (current && !byFocus) putBack();
    schedule(own, true);
  };

  const onFocusOut = (): void => {
    if (byFocus) release();
  };

  const onScroll = (): void => {
    if (current) hide();
  };

  const onBlur = (): void => release();

  const capture = { capture: true, passive: true };
  doc.addEventListener('pointerover', onPointerOver, capture);
  doc.addEventListener('pointermove', onPointerMove, capture);
  doc.addEventListener('pointerout', onPointerOut, capture);
  /* On the window: a press hides the tip before any handler of the page can stop the event. */
  view.addEventListener('pointerdown', onPress, capture);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  doc.addEventListener('scroll', onScroll, capture);
  view.addEventListener('wheel', onScroll, capture);
  view.addEventListener('blur', onBlur);
  view.addEventListener('resize', onBlur);
  /* The kit stopped applying under a tip: without the kit's styles the tip is a bare box, and no pointer event will
     put the title back (the handlers return without data-desk). Closed and given back in the same task. */
  const unfollow = onDeskChange(doc, (on) => { if (!on) release(); });
  return () => {
    release();
    unfollow();
    tip?.remove();
    doc.removeEventListener('pointerover', onPointerOver, capture);
    doc.removeEventListener('pointermove', onPointerMove, capture);
    doc.removeEventListener('pointerout', onPointerOut, capture);
    view.removeEventListener('pointerdown', onPress, capture);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.removeEventListener('scroll', onScroll, capture);
    view.removeEventListener('wheel', onScroll, capture);
    view.removeEventListener('blur', onBlur);
    view.removeEventListener('resize', onBlur);
  };
}
