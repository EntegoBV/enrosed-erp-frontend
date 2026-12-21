import { deskOn, onDeskChange } from './desk-screen';

/**
 * Dialogs on the desk: what a window does that a phone sheet does not. Delegated listeners on the document that read
 * the markup of `<app-sheet>` (shared/ui.ts) and never call into it.
 * - First focus. Sheet falls back to the close button, so Enter closed a dialog that had just opened. On the desk a
 *   form starts in its first field when that is in view and one stray key can do no harm there (safeStart below); any
 *   other dialog takes the focus itself (Escape and Tab work, Enter does nothing). A target the dialog's author marked
 *   (autofocus, data-initial-focus) stays.
 * - The confirm question (Ui.confirm) keeps the focus where the app puts it: on Annuleren, for every question. The app
 *   marks only some of them as dangerous, and among the others are ones that issue a credit note, book a count or give a
 *   customer access: one Enter too many must not answer those. Cmd/Ctrl+Enter gives the main answer.
 * - The title bar moves the dialog, by left/top and never by a transform (a transformed dialog would become the
 *   containing block of its fixed children: the trap rule of the workspace kit). A double click puts it back.
 * - Cmd/Ctrl+Enter presses the one main button of the top dialog.
 * - A click beside a dialog that stays open: the dialog answers with a ring, so the click is not just lost.
 * - Light popups (LIGHT below) open as a panel under the control that opened them, without a dim; a press beside one
 *   closes it by pressing its own ×. The kit knows the control from the last press or key on a control outside any
 *   overlay, just before the sheet appeared; when it does not (a shortcut), the sheet stays the centred dialog.
 * - The photo lightbox (shared/photo-lightbox.ts) has keys: Escape closes it, ← and → walk the photos, each by pressing
 *   the lightbox's own button. The keys stop there, so a dialog under the lightbox does not close with it.
 */
const SHEET = '.overlay > .sheet';
const CONTROL = 'button, a, input, select, textarea, label, [role=button], [contenteditable=true]';
/** What counts as the first control of a form: every field, and the two pickers that look like one but are a button. */
const FIELD = [
  'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button])'
    + ':not([type=submit]):not([type=reset]):not([type=range]):not([type=color]):not([disabled]):not([readonly])',
  'textarea:not([disabled]):not([readonly])',
  'select:not([disabled])',
  '.customer-trigger:not([disabled])',
  '.cp-trigger:not([disabled])',
].join(', ');
const PICKER = '.customer-trigger, .cp-trigger';
/** The inputs that hold a line of text. */
const TEXT_INPUT = new Set(['text', 'search', 'email', 'tel', 'url', 'password']);
/* Places where Enter already means something of its own, and popovers inside a dialog (a native <dialog>, the kit's
   overlay registry, a workspace popover): never add the dialog's main button to a key pressed there. A combobox counts
   while its list is open; with the list closed (the supplier in Factuur boeken) it is a field like any other. */
const OWN_ENTER = '[role=combobox][aria-expanded=true], [role=listbox], [role=grid], [role=menu], .cm, .cp-pop, dialog, [data-kit-overlay], .wk-popover';
/* Layers of their own that the app draws over a dialog without a sheet: the 3D view of the pallets (its host is there
   first, while it loads, and it asks its own question), the photo lightbox, any other modal that is not a sheet. Under
   one of these the dialog is not where the user is; Sheet stands down for the 3D view too (shared/ui.ts, Escape, Tab). */
const OVER_SHEET = '.pb3, app-order-pallets-3d, .lightbox, [aria-modal=true]:not(.sheet)';
const MAIN_BUTTON = ':scope > .sheet__foot :is(.btn--primary, .wk-btn--primary)';
const DRAG_START_PX = 4;
/* Overlays of every kind: a press inside one never counts as the opener of a light popup. */
const OVERLAY = '.overlay, .cm, [data-kit-overlay], [role=dialog], [role=menu]';
/**
 * The light popups: small sheets that apply what they show at once or only show it, so a press beside them loses
 * nothing. Each is known by the component around its sheet and by the control that opens it; any other opener (or none)
 * keeps the centred dialog. A sheet joins this list only after it was checked on screen at 1070 and 1440 px.
 */
const LIGHT: ReadonlyArray<{ sheet: string; opener: string }> = [
  /* Meldingen: the bell in the page header and on the home screen (shared/notification-bell.ts). */
  { sheet: 'app-notification-bell', opener: 'app-notification-bell > .bell' },
  /* Tabel aanpassen: the column button above the product table (shared/grid-columns.ts, products/product-list.ts). */
  { sheet: 'app-grid-columns', opener: '.pl-columns' },
];
/** How long after the press the sheet may appear and still belong to it (a sheet that loads first takes a moment). */
const OPENER_MS = 1500;
/** The panel's distance from its control, and the margin it keeps inside the window. */
const PANEL_GAP = 8;
const PANEL_EDGE = 12;
/** While a panel is open its control is looked at this often: the app can move it without an event the kit hears (a
    toolbar that folds at a breakpoint, a header that grows when its data arrives). */
const PANEL_RECHECK_MS = 200;
/** A second press on the control this soon after its panel came is the end of a double click, not a press beside it. */
const DOUBLE_PRESS_MS = 500;
/** How much of a moved dialog stays inside the window: enough of the title bar to take it back. */
const KEEP_X = 96;
const KEEP_TOP = 8;
const KEEP_BOTTOM = 48;

interface Drag {
  sheet: HTMLElement;
  pointer: number;
  x: number;
  y: number;
  left: number;
  top: number;
  box: DOMRect;
  moved: boolean;
}

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && !element.closest('[hidden], [aria-hidden=true]');
}

/** How far down the body the first field may stand. In "Deelveiling afrekenen" the table comes after the dialog: until
    then a note at the foot was the first field, and the table pushed it, caret and all, out of view. */
const START_WITHIN = .75;

/** The first field of a dialog's body, if the user can see it without scrolling and it is not down at the foot. */
function firstFieldInView(sheet: HTMLElement): HTMLElement | null {
  const body = sheet.querySelector<HTMLElement>(':scope > .sheet__body');
  if (!body) return null;
  const room = body.getBoundingClientRect();
  for (const field of Array.from(body.querySelectorAll<HTMLElement>(FIELD))) {
    if (!visible(field)) continue;
    const box = field.getBoundingClientRect();
    return box.top >= room.top - 1 && box.bottom <= room.bottom + 1 && box.top < room.top + room.height * START_WITHIN ? field : null;
  }
  return null;
}

/**
 * True where the caret may stand unasked: an empty line or block of text, a search box, a picker that only opens on
 * Enter. Anywhere else the first stray key would be data the user did not mean to change: a name that is already filled
 * in, an amount, the week of every line, and some dialogs save each change at once (Transport & levering).
 */
function safeStart(field: HTMLElement): boolean {
  if (field.matches(PICKER)) return true;
  if (field instanceof HTMLTextAreaElement) return !field.value;
  return field instanceof HTMLInputElement && TEXT_INPUT.has(field.type) && (field.type === 'search' || !field.value);
}

/** Where a dialog's first focus belongs on the desk, given where Sheet put it. */
function openingFocus(sheet: HTMLElement, given: HTMLElement): HTMLElement {
  if (!given.classList.contains('sheet__close')) return given;
  const first = firstFieldInView(sheet);
  return first && safeStart(first) ? first : sheet;
}

/** The dialog the user is in: the one that holds the focus, else the last one in the document that is not leaving. */
function topSheet(doc: Document): HTMLElement | null {
  const active = doc.activeElement;
  const here = active instanceof Element ? active.closest<HTMLElement>(SHEET) : null;
  if (here && !here.closest('.mo-leaving')) return here;
  const all = Array.from(doc.querySelectorAll<HTMLElement>(SHEET)).filter((sheet) => !sheet.closest('.mo-leaving'));
  return all.length ? all[all.length - 1] : null;
}

/** True while such a layer lies over the dialog: inside it or a dialog around it, or on the page (above every dialog). */
function covered(doc: Document, sheet: HTMLElement): boolean {
  return Array.from(doc.querySelectorAll(OVER_SHEET)).some((layer) => {
    const owner = layer.closest(SHEET);
    return !owner || owner.contains(sheet);
  });
}

function putBack(sheet: HTMLElement): void {
  sheet.style.left = '';
  sheet.style.top = '';
}

/** A panel's overlay: the dialog is a light popup that stands at its control. */
function anchored(sheet: Element): boolean {
  return sheet.parentElement?.hasAttribute('data-dk-at') ?? false;
}

/**
 * Puts a panel under its control: aligned to the control's edge on the side where the control sits, kept inside the
 * window, above the control only when there is clearly more room there. The overlay must already carry data-dk-at, so
 * the panel has its own width when it is measured.
 */
function placePanel(view: Window, sheet: HTMLElement, control: HTMLElement): void {
  const frame = sheet.parentElement?.getBoundingClientRect();
  if (!frame) return;
  sheet.style.maxHeight = '';
  const at = control.getBoundingClientRect();
  const box = sheet.getBoundingClientRect();
  const right = at.left + at.width / 2 > view.innerWidth / 2;
  const left = Math.min(Math.max(right ? at.right - box.width : at.left, PANEL_EDGE), view.innerWidth - PANEL_EDGE - box.width);
  const below = view.innerHeight - PANEL_EDGE - at.bottom - PANEL_GAP;
  const above = at.top - PANEL_GAP - PANEL_EDGE;
  const under = box.height <= below || below >= above;
  const room = Math.max(under ? below : above, 120);
  const top = under ? at.bottom + PANEL_GAP : at.top - PANEL_GAP - Math.min(box.height, room);
  sheet.style.left = `${Math.round(left - frame.left)}px`;
  sheet.style.top = `${Math.round(top - frame.top)}px`;
  sheet.style.maxHeight = `${Math.floor(room)}px`;
}

export function installDeskDialogs(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};
  const root = doc.documentElement;
  let drag: Drag | null = null;
  /** The last control pressed or keyed outside any overlay: the opener of a sheet that appears just after. */
  let opener: { control: HTMLElement; at: number } | null = null;
  /** Where the last press went down: only a press that also began on the dim is a click beside the dialog. */
  let pressedOn: EventTarget | null = null;
  /** Each panel's control, how to find it again, when the panel came, and where the control stood when it was placed. */
  const panels = new WeakMap<HTMLElement, { control: HTMLElement; opener: string; at: number; stood: string }>();
  /**
   * The control a panel stands at, as it is on the page now. The app can take it away and draw a new one while the panel
   * is open (the column button exists only from 900 px, products/product-list.ts): then the new one is the control.
   */
  const controlOf = (sheet: HTMLElement): HTMLElement | null => {
    const panel = panels.get(sheet);
    if (!panel) return null;
    if (!panel.control.isConnected) panel.control = Array.from(doc.querySelectorAll<HTMLElement>(panel.opener)).find(visible) ?? panel.control;
    return panel.control.isConnected && visible(panel.control) ? panel.control : null;
  };
  let watch = 0;
  /** Every open panel under its control; again whenever that control stands somewhere else, for as long as one is open. */
  const placePanels = (): void => {
    view.clearTimeout(watch);
    let open = false;
    for (const sheet of Array.from(doc.querySelectorAll<HTMLElement>(SHEET))) {
      const panel = panels.get(sheet);
      if (!panel) continue;
      open = true;
      const control = controlOf(sheet);
      if (!control) continue;
      const box = control.getBoundingClientRect();
      const stands = [box.left, box.top, box.right, box.bottom, view.innerWidth, view.innerHeight].join(' ');
      if (stands === panel.stood) continue;
      panel.stood = stands;
      placePanel(view, sheet, control);
    }
    if (open) watch = view.setTimeout(placePanels, PANEL_RECHECK_MS);
  };

  const noteOpener = (target: EventTarget | null): void => {
    if (!(target instanceof Element) || target.closest(OVERLAY)) { opener = null; return; }
    const control = target.closest<HTMLElement>(CONTROL);
    opener = control ? { control, at: view.performance.now() } : null;
  };

  /** A sheet that just appeared: a light popup whose control is known becomes a panel at that control. */
  const arrive = (sheet: HTMLElement): void => {
    if (sheet.hasAttribute('data-dk-arrived')) return;
    sheet.setAttribute('data-dk-arrived', '');
    const overlay = sheet.parentElement;
    /* A dialog over another one that is not its ancestor (two sheets side by side in the page) dims only lightly too. */
    const under = Array.from(doc.querySelectorAll<HTMLElement>('.overlay')).some((other) => other !== overlay
      && !other.contains(overlay) && !other.hasAttribute('data-dk-at') && !other.closest('.mo-leaving'));
    if (under && overlay && !overlay.closest('app-ui-host')) overlay.setAttribute('data-dk-stacked', '');
    const control = opener && view.performance.now() - opener.at < OPENER_MS ? opener.control : null;
    opener = null;
    if (!overlay || !control?.isConnected || !visible(control)) return;
    const light = LIGHT.find((entry) => sheet.closest(entry.sheet) && control.matches(entry.opener));
    if (!light) return;
    overlay.setAttribute('data-dk-at', '');
    panels.set(sheet, { control, opener: light.opener, at: view.performance.now(), stood: '' });
    placePanels();
  };

  const onFocusIn = (event: FocusEvent): void => {
    if (!deskOn(doc)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const sheet = target.closest<HTMLElement>(SHEET);
    if (!sheet || sheet.hasAttribute('data-dk-opened')) return;
    sheet.setAttribute('data-dk-opened', '');
    arrive(sheet);
    /* Only the focus that arrives from outside is the opening one. */
    if (event.relatedTarget instanceof Node && sheet.contains(event.relatedTarget)) return;
    const wanted = openingFocus(sheet, target);
    if (wanted !== target) wanted.focus({ preventScroll: true });
  };

  const endDrag = (): void => {
    drag = null;
    root.removeAttribute('data-desk-dragging');
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!deskOn(doc) || drag || event.button !== 0 || event.pointerType !== 'mouse') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const head = target.closest('.sheet__head');
    const sheet = head?.parentElement;
    if (!head || !(sheet instanceof HTMLElement) || !sheet.matches(SHEET) || anchored(sheet) || target.closest(CONTROL)) return;
    drag = {
      sheet, pointer: event.pointerId, x: event.clientX, y: event.clientY,
      left: parseFloat(sheet.style.left) || 0, top: parseFloat(sheet.style.top) || 0,
      box: sheet.getBoundingClientRect(), moved: false,
    };
  };

  /* The title bar is a handle: pressing it must not take the caret out of the field the user was typing in. Without
     this the dialog itself (tabindex -1 in shared/ui.ts) takes the focus on the press, and what is typed after moving
     the dialog goes nowhere. The same test as the start of a drag (the drag runs on pointer events and is not
     affected), and only while the focus is inside this dialog: from anywhere else the press still brings it in. */
  const onMouseDown = (event: MouseEvent): void => {
    if (!deskOn(doc) || event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(CONTROL)) return;
    const sheet = target.closest('.sheet__head')?.parentElement;
    if (sheet instanceof HTMLElement && sheet.matches(SHEET) && !anchored(sheet) && sheet.contains(doc.activeElement)) event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointer) return;
    /* The button came up outside the window: the drag is over. */
    if (event.buttons === 0 || !drag.sheet.isConnected) { endDrag(); return; }
    let dx = event.clientX - drag.x;
    let dy = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      drag.moved = true;
      root.setAttribute('data-desk-dragging', '');
    }
    event.preventDefault();
    const box = drag.box;
    dx = Math.min(Math.max(dx, KEEP_X - box.right), view.innerWidth - KEEP_X - box.left);
    dy = Math.min(Math.max(dy, KEEP_TOP - box.top), view.innerHeight - KEEP_BOTTOM - box.top);
    drag.sheet.style.left = `${Math.round(drag.left + dx)}px`;
    drag.sheet.style.top = `${Math.round(drag.top + dy)}px`;
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (drag && event.pointerId === drag.pointer) endDrag();
  };

  const onDoubleClick = (event: MouseEvent): void => {
    if (!deskOn(doc)) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(CONTROL)) return;
    const sheet = target.closest('.sheet__head')?.parentElement;
    if (sheet instanceof HTMLElement && sheet.matches(SHEET) && !anchored(sheet)) putBack(sheet);
  };

  /* Before anything else sees the press: a press beside a panel closes it, any other press may open one. */
  const onPress = (event: PointerEvent): void => {
    pressedOn = event.target;
    if (!deskOn(doc)) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('.overlay[data-dk-at]')) {
      const sheet = target.querySelector<HTMLElement>(':scope > .sheet');
      const panel = sheet ? panels.get(sheet) : undefined;
      if (panel && view.performance.now() - panel.at < DOUBLE_PRESS_MS) {
        /* A double click on the control that opened the panel: its second press lands on the panel's overlay, which
           covers the control. The panel stays, as the dialog did before it became a panel. */
        const box = panel.control.getBoundingClientRect();
        if (event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom) return;
      }
      sheet?.querySelector<HTMLElement>(':scope > .sheet__head > .sheet__close')?.click();
      return;
    }
    noteOpener(target);
  };

  const onLightboxKey = (event: KeyboardEvent): void => {
    if (!deskOn(doc) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const box = doc.querySelector('.lightbox');
    if (!box) return;
    const button = event.key === 'Escape' ? box.querySelector<HTMLButtonElement>('.lightbox__bar button[aria-label="Sluiten"]')
      : event.key === 'ArrowLeft' ? box.querySelector<HTMLButtonElement>('.lightbox__nav--prev')
      : event.key === 'ArrowRight' ? box.querySelector<HTMLButtonElement>('.lightbox__nav--next') : null;
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat || event.key !== 'Escape') button.click();
  };

  const onKeyNote = (event: KeyboardEvent): void => {
    if (deskOn(doc) && !event.repeat && (event.key === 'Enter' || event.key === ' ')) noteOpener(event.target);
  };

  /** A dialog that dimmed lightly because another one was open under it takes the full dim once it stands alone. */
  const restack = (): void => {
    const open = Array.from(doc.querySelectorAll<HTMLElement>('.overlay'))
      .filter((overlay) => !overlay.hasAttribute('data-dk-at') && !overlay.closest('.mo-leaving'));
    for (const overlay of open) {
      if (!overlay.hasAttribute('data-dk-stacked')) continue;
      const under = open.some((other) => other !== overlay && !other.contains(overlay) && !overlay.contains(other)
        && !other.hasAttribute('data-dk-stacked'));
      if (!under) overlay.removeAttribute('data-dk-stacked');
    }
  };

  /* The opening animation: a sheet that took no focus of its own still arrives (a sheet under another one). The
     leaving animation: whatever stood over the dialog that goes is looked at again. */
  const onAnimationStart = (event: AnimationEvent): void => {
    if (!deskOn(doc)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(SHEET)) return;
    if (target.closest('.mo-leaving')) restack();
    else arrive(target);
  };

  /* A smaller window must not leave a moved dialog out of reach. */
  const onResize = (): void => {
    if (!deskOn(doc)) return;
    for (const sheet of Array.from(doc.querySelectorAll<HTMLElement>(SHEET))) {
      if (panels.has(sheet) || (!sheet.style.left && !sheet.style.top)) continue;
      const box = sheet.getBoundingClientRect();
      if (box.top < 0 || box.top > view.innerHeight - KEEP_BOTTOM || box.right < KEEP_X || box.left > view.innerWidth - KEEP_X) putBack(sheet);
    }
    placePanels();
  };

  /* The kit stopped applying while a dialog is open (the pointer became a finger): the dialog is the app's centred
     sheet again, and nothing of the kit's placing stays on it. A panel's max-height would still cut it short. */
  const onLeave = (on: boolean): void => {
    if (on) return;
    endDrag();
    view.clearTimeout(watch);
    for (const sheet of Array.from(doc.querySelectorAll<HTMLElement>(SHEET))) {
      putBack(sheet);
      if (!panels.delete(sheet)) continue;
      sheet.style.maxHeight = '';
      sheet.parentElement?.removeAttribute('data-dk-at');
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!deskOn(doc) || event.key !== 'Enter') return;
    const target = event.target;
    /* A held Enter on a button never gets here (desk-keys.ts stops its repeats); a held chord in a field presses once. */
    if (event.repeat) return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.defaultPrevented) return;
    if (target instanceof Element && target.closest(OWN_ENTER)) return;
    const sheet = topSheet(doc);
    if (!sheet || covered(doc, sheet)) return;
    const main = Array.from(sheet.querySelectorAll<HTMLButtonElement>(MAIN_BUTTON)).filter((button) => !button.disabled && visible(button));
    if (main.length !== 1) return;
    event.preventDefault();
    /* A field that takes its value on leaving must have left before the button acts. */
    const active = doc.activeElement;
    const left = active instanceof HTMLElement && active !== main[0] && sheet.contains(active) ? active : null;
    left?.blur();
    main[0].click();
    /* A form that refuses stays open: the caret goes back to where it was, so the user can type the missing value at
       once (on <body> the next Tab went to the ×). Not when the app moved the focus itself, or the dialog is going. */
    if (left?.isConnected && sheet.isConnected && !sheet.closest('.mo-leaving') && doc.activeElement === doc.body) {
      left.focus({ preventScroll: true });
    }
  };

  const onClick = (event: MouseEvent): void => {
    if (!deskOn(doc) || event.button !== 0) return;
    const overlay = event.target;
    if (!(overlay instanceof HTMLElement) || !overlay.classList.contains('overlay')) return;
    /* A press that began inside the dialog and ended on the dim (a title bar dragged against the window's top with the
       pointer going on, a selection that ran past the dialog's edge) reaches the dim as a click, and Sheet would close
       a read-only dialog on it (backdropCloses). Only a press that began on the dim is a click beside the dialog. */
    if (pressedOn !== overlay) { event.stopPropagation(); return; }
    const sheet = overlay.querySelector<HTMLElement>(':scope > .sheet');
    if (!sheet || anchored(sheet)) return;
    /* After the app had its turn and Angular drew the result (the frame after the click, as settle() in desk-menus.ts
       waits): a dialog that closes on this click is leaving by then. */
    view.requestAnimationFrame(() => view.setTimeout(() => {
      if (!sheet.isConnected || sheet.closest('.mo-leaving')) return;
      sheet.setAttribute('data-dk-nudge', '');
      view.setTimeout(() => sheet.removeAttribute('data-dk-nudge'), 140);
    }, 0));
  };

  doc.addEventListener('pointerdown', onPress, true);
  doc.addEventListener('keydown', onKeyNote, true);
  doc.addEventListener('keydown', onLightboxKey, true);
  doc.addEventListener('animationstart', onAnimationStart);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('mousedown', onMouseDown);
  doc.addEventListener('pointermove', onPointerMove);
  doc.addEventListener('pointerup', onPointerUp);
  doc.addEventListener('pointercancel', onPointerUp);
  doc.addEventListener('dblclick', onDoubleClick);
  doc.addEventListener('keydown', onKeyDown);
  /* In the capture phase: Sheet stops a click on its own dim at the overlay (shared/ui.ts onBackdrop), so it never
     reaches a listener that waits for it to bubble up to the document. */
  doc.addEventListener('click', onClick, true);
  view.addEventListener('resize', onResize);
  const unfollow = onDeskChange(doc, onLeave);
  return () => {
    endDrag();
    unfollow();
    view.clearTimeout(watch);
    doc.removeEventListener('pointerdown', onPress, true);
    doc.removeEventListener('keydown', onKeyNote, true);
    doc.removeEventListener('keydown', onLightboxKey, true);
    doc.removeEventListener('animationstart', onAnimationStart);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('pointerdown', onPointerDown);
    doc.removeEventListener('mousedown', onMouseDown);
    doc.removeEventListener('pointermove', onPointerMove);
    doc.removeEventListener('pointerup', onPointerUp);
    doc.removeEventListener('pointercancel', onPointerUp);
    doc.removeEventListener('dblclick', onDoubleClick);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('click', onClick, true);
    view.removeEventListener('resize', onResize);
  };
}
