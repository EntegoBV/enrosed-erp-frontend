import { deskOn, onDeskChange } from './desk-screen';

/**
 * Desk kit: the shell around the pages (styles/desk/_shell.scss holds the look). Delegated listeners on the document;
 * each asks deskOn() when its event arrives.
 * - The recent strip above the page: a middle click on a previous page closes it, by pressing the page's own x, as a
 *   middle click closes a tab in a desktop application. Without this the browser opened that page in a new tab.
 * - The page card's edges, for the fixed action bar (catalogue export, stock count): `--dk-main-l` and `--dk-main-r` on
 *   <html>, kept up to date while the sidebar is dragged, folded or the window changes.
 * - Toasts never cover a dialog's buttons: while a dialog would be under the stack, the stack goes to the left of the
 *   window when the dialog leaves room there, else just above the dialog's foot.
 */
const STRIP_PAGE = '.workspace-strip__link';
const SHEET = '.overlay > .sheet';
/** The toasts' distance from the window's edges on the desk (styles.scss, the desk rule of .toasts). */
const TOAST_EDGE = 20;
/** Room kept between a dialog and the toasts. */
const TOAST_GAP = 12;
/** While a toast is on screen, its place is checked again this often (a dialog can open under it, move or close). */
const TOAST_RECHECK_MS = 250;

export function installDeskShell(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};
  const root = doc.documentElement;
  const undo: Array<() => void> = [];
  const listen = <K extends keyof DocumentEventMap>(type: K, handler: (event: DocumentEventMap[K]) => void, capture = false): void => {
    doc.addEventListener(type, handler, capture);
    undo.push(() => doc.removeEventListener(type, handler, capture));
  };

  /* ---------------------------------------------------------- strip: middle click */
  const stripPage = (event: MouseEvent): HTMLElement | null =>
    event.button === 1 && deskOn(doc) && event.target instanceof Element ? event.target.closest<HTMLElement>(STRIP_PAGE) : null;
  /* No autoscroll cursor (Windows, Linux) when the middle button goes down on a page of the strip. */
  listen('mousedown', (event) => { if (stripPage(event)) event.preventDefault(); }, true);
  listen('auxclick', (event) => {
    const page = stripPage(event);
    const close = page?.querySelector<HTMLButtonElement>(':scope > button');
    if (!close) return;
    event.preventDefault();
    close.click();
  });

  /* ------------------------------------------------- page card, for the action bar */
  let main: HTMLElement | null = null;
  /* The card also changes height with every page; only a change of its edges is written. */
  const setEdge = (name: string, px: number): void => {
    const value = `${Math.round(px)}px`;
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  };
  const clearEdges = (): void => {
    root.style.removeProperty('--dk-main-l');
    root.style.removeProperty('--dk-main-r');
  };
  const measureMain = (): void => {
    if (!main?.isConnected) return;
    /* Only on a staff screen: the login page, Mail and a customer's page carry nothing of the kit, not even a measure. */
    if (!deskOn(doc)) { clearEdges(); return; }
    const box = main.getBoundingClientRect();
    setEdge('--dk-main-l', box.left);
    /* Against the layout viewport, as the fixed bar's own `right` is: innerWidth also counts a page scrollbar that
       takes room (Windows, macOS with a mouse), which would then be counted twice. */
    setEdge('--dk-main-r', root.clientWidth - box.right);
  };
  const mainSize = typeof ResizeObserver === 'function' ? new ResizeObserver(measureMain) : null;
  /* The card keeps its size when only the pointer changes (a finger, then a mouse again): measured again then too. */
  undo.push(onDeskChange(doc, measureMain));
  undo.push(() => {
    mainSize?.disconnect();
    clearEdges();
  });

  /* --------------------------------------------------------------- toasts */
  let toasts: HTMLElement | null = null;
  let recheck = 0;
  const clearPlace = (host: HTMLElement): void => {
    host.removeAttribute('data-dk-toast');
    host.style.removeProperty('--dk-toast-b');
    host.style.removeProperty('--dk-toast-r');
  };
  /** The dialog on top: the last one in the document that is drawn and not on its way out. */
  const topSheet = (): HTMLElement | null => {
    const sheets = Array.from(doc.querySelectorAll<HTMLElement>(SHEET));
    for (let i = sheets.length - 1; i >= 0; i--) {
      const sheet = sheets[i];
      if (sheet.getClientRects().length && !sheet.closest('.mo-leaving')) return sheet;
    }
    return null;
  };
  const placeToasts = (): void => {
    view.clearTimeout(recheck);
    const host = toasts;
    if (!host?.isConnected) return;
    const shown = host.querySelector('.toast') !== null && deskOn(doc);
    const sheet = shown ? topSheet() : null;
    /* Measured in the stack's own place; the attributes come back before the next paint. */
    clearPlace(host);
    /* Looked at again for as long as a toast shows: a dialog can open under a toast that is already there. */
    if (shown) recheck = view.setTimeout(placeToasts, TOAST_RECHECK_MS);
    if (!sheet) return;
    const stack = host.getBoundingClientRect();
    const dialog = sheet.getBoundingClientRect();
    const apart = dialog.right + TOAST_GAP <= stack.left || dialog.left - TOAST_GAP >= stack.right
      || dialog.bottom + TOAST_GAP <= stack.top || dialog.top - TOAST_GAP >= stack.bottom;
    if (apart) return;
    if (dialog.left - TOAST_GAP - TOAST_EDGE >= stack.width) {
      host.setAttribute('data-dk-toast', 'left');
      return;
    }
    const foot = sheet.querySelector<HTMLElement>(':scope > .sheet__foot:not(:empty)');
    /* No foot buttons: nothing down there for a toast to cover, and above a tall dialog is above the window. */
    if (!foot) return;
    const above = foot.getBoundingClientRect().top;
    host.setAttribute('data-dk-toast', 'above');
    host.style.setProperty('--dk-toast-b', `${Math.round(view.innerHeight - above + 10)}px`);
    host.style.setProperty('--dk-toast-r', `${Math.round(Math.max(TOAST_EDGE, view.innerWidth - dialog.right + 14))}px`);
  };
  const toastList = new MutationObserver(placeToasts);
  /* The kit stopped applying with the stack placed, or started with a toast and a dialog on screen. */
  undo.push(onDeskChange(doc, placeToasts));
  undo.push(() => {
    toastList.disconnect();
    view.clearTimeout(recheck);
    if (toasts) clearPlace(toasts);
  });

  /* ------------------------------------------------- finding the shell's parts once */
  /* The shell (app-root > .shell) and the toast host (app-root > app-ui-host) are drawn once and stay for the session;
     the kit can start before the app has drawn them. */
  const appRoot = doc.querySelector('app-root');
  const attach = (): boolean => {
    if (!main) {
      main = doc.querySelector<HTMLElement>('app-root > .shell > .main');
      if (main) { mainSize?.observe(main); measureMain(); }
    }
    if (!toasts) {
      toasts = doc.querySelector<HTMLElement>('app-root > app-ui-host .toasts');
      if (toasts) toastList.observe(toasts, { childList: true });
    }
    return main !== null && toasts !== null;
  };
  if (!attach() && appRoot) {
    const arrival = new MutationObserver(() => { if (attach()) arrival.disconnect(); });
    arrival.observe(appRoot, { childList: true });
    undo.push(() => arrival.disconnect());
  }

  return () => { for (const step of undo.splice(0).reverse()) step(); };
}
