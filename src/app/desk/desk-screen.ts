/**
 * Keeps `<html data-desk>` right while the app runs: a computer with a mouse (`data-desk-device`, set by the script in
 * index.html) on a staff screen of the ERP, which is the app's `.shell` without `shell--bare` (app.ts: the login page,
 * a customer's quote, the partner portal, the terms for a customer and the Mail app are bare).
 * Until the app has drawn its shell, the first guess of index.html stands.
 */
export const DESK_DEVICE_MEDIA = '(min-width: 680px) and (hover: hover) and (pointer: fine)';
/** The kit's stylesheet: index.html links it from the body. */
const DESK_STYLES_LINK = 'link[rel="stylesheet"][href$="desk.css"]';

/** True while the desk kit applies; every behaviour asks this when its event arrives. */
export function deskOn(doc: Document): boolean {
  return doc.documentElement.hasAttribute('data-desk');
}

const followers = new WeakMap<Document, Array<(on: boolean) => void>>();

/**
 * Tells `follower` each time the kit starts or stops applying (the route left the staff screens, the pointer became a
 * finger). A behaviour that holds something on the page (a tip and the title it set aside, a panel's place, a measure
 * on <html>) gives it back there: once `data-desk` is gone, no event of its own may ever arrive. Returns the undo.
 */
export function onDeskChange(doc: Document, follower: (on: boolean) => void): () => void {
  const list = followers.get(doc) ?? [];
  followers.set(doc, list);
  list.push(follower);
  return () => {
    const at = list.indexOf(follower);
    if (at >= 0) list.splice(at, 1);
  };
}

/**
 * The kit's stylesheet is really there. The script never runs without it: its tips would be bare boxes in the middle
 * of the window. A request that failed has no rules to read (Chromium throws on them, other browsers have no sheet),
 * and a host that answers a missing file with its own page (200, text/html) gives a sheet without rules.
 */
function stylesLoaded(link: HTMLLinkElement | null): boolean {
  try {
    return (link?.sheet?.cssRules.length ?? 0) > 0;
  } catch {
    return false;
  }
}

export function installDeskScreen(doc: Document): () => void {
  const root = doc.documentElement;
  const view = doc.defaultView;
  if (!view || typeof view.matchMedia !== 'function' || typeof MutationObserver !== 'function') return () => {};
  const device = view.matchMedia(DESK_DEVICE_MEDIA);
  const styles = doc.querySelector<HTMLLinkElement>(DESK_STYLES_LINK);
  let shell: Element | null = null;
  const sync = (): void => {
    if (!shell?.isConnected) {
      shell = doc.querySelector('app-root > .shell');
      classes.disconnect();
      if (shell) classes.observe(shell, { attributes: true, attributeFilter: ['class'] });
    }
    if (!shell) return;
    const on = device.matches && root.hasAttribute('data-desk-device') && !shell.classList.contains('shell--bare') && stylesLoaded(styles);
    if (on === root.hasAttribute('data-desk')) return;
    root.toggleAttribute('data-desk', on);
    for (const follower of [...(followers.get(doc) ?? [])]) follower(on);
  };
  const classes = new MutationObserver(sync);
  /* The shell is the app root's first element and stays for the whole session; wait for it once. */
  const appRoot = doc.querySelector('app-root');
  const arrival = new MutationObserver(() => {
    if (doc.querySelector('app-root > .shell')) { arrival.disconnect(); sync(); }
  });
  if (appRoot && !doc.querySelector('app-root > .shell')) arrival.observe(appRoot, { childList: true });
  device.addEventListener('change', sync);
  /* A stylesheet that was not wanted yet when the page loaded (a narrow window) can arrive after the kit's script. */
  styles?.addEventListener('load', sync);
  sync();
  return () => {
    classes.disconnect();
    arrival.disconnect();
    device.removeEventListener('change', sync);
    styles?.removeEventListener('load', sync);
  };
}
