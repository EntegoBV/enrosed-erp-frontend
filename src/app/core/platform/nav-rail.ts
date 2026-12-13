import { signal } from '@angular/core';
import { PHONE_MEDIA } from './desktop-viewport';
import { watchWindow } from './duo-canvas';
import { navRailFor, stripSide, type RailSide, type SafeInsets } from './rail-position';

export { navRailFor, stripSide, STRIP_MIN, STRIP_OTHER_MAX, type NavRail, type RailSide, type SafeInsets } from './rail-position';

/**
 * A touch screen of the phone shell held sideways, at least 340 px high: the rail without a strip. Lower (a phone
 * browser's landscape tab with its bars, about 300 px) the icon-only rail and its '+' (318 px) would run off the
 * top, so the bottom bar stays. At least 540 px wide (2026-12-10): the folded Duo upright (382) whose keyboard shrinks
 * the layout viewport is no sideways screen; a landscape iPhone (568 and up) and the folded Duo sideways (594) are.
 */
export const RAIL_LANDSCAPE_MEDIA = '(hover: none) and (min-width: 540px) and (max-width: 1023.98px) and (orientation: landscape) and (min-height: 340px)';

// Keep additional destinations behind More when the two fixed navigation
// buttons and a list's create button would otherwise clip the main tabs.
export const compactDuoRail = signal(false);

const PROBE_ATTR = 'data-safe-area-probe';
const NO_INSETS: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The hidden fixed probe padded by env(safe-area-inset-*): one per document, made on first use. */
function safeAreaProbe(doc: Document): HTMLElement {
  const found = doc.querySelector<HTMLElement>(`[${PROBE_ATTR}]`);
  if (found) return found;
  const probe = doc.createElement('div');
  probe.setAttribute(PROBE_ATTR, '');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;'
    + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  doc.body.appendChild(probe);
  return probe;
}

/** The page's safe-area insets in px, read now (resolved by the browser; a custom property holding env() may not be). */
export function readSafeInsets(doc: Document): SafeInsets {
  const view = doc.defaultView;
  if (!view || !doc.body) return NO_INSETS;
  const style = view.getComputedStyle(safeAreaProbe(doc));
  const px = (value: string) => parseFloat(value) || 0;
  return { top: px(style.paddingTop), right: px(style.paddingRight), bottom: px(style.paddingBottom), left: px(style.paddingLeft) };
}

function setData(root: HTMLElement, key: 'navRail' | 'sideStrip' | 'hybridStrip', value: string | null): void {
  if (value === null) delete root.dataset[key];
  else if (root.dataset[key] !== value) root.dataset[key] = value;
}

/**
 * Keeps `data-nav-rail` / `data-side-strip` on <html> current: now, on every resize (a fold or unfold, a turn of
 * the phone), and when either media query flips. The insets come from the hidden probe (readSafeInsets); iOS can
 * settle them a moment after the resize, so each change is read twice. Returns the uninstall.
 */
export function installNavRail(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view || typeof view.matchMedia !== 'function' || !doc.body) return () => undefined;
  const root = doc.documentElement;
  const probe = safeAreaProbe(doc);
  const phone = view.matchMedia(PHONE_MEDIA);
  const landscape = view.matchMedia(RAIL_LANDSCAPE_MEDIA);

  // Hybrid keeps its bottom tabs. Only the context actions and Home + can
  // share the ordinary rail's axis. Never infer usable space from screen.width:
  // the installed app and a browser tab can have different web viewports.
  const hybridStrip = (): void => {
    let side: RailSide | null = null;
    if (root.hasAttribute('data-duo-hybrid') && phone.matches && view.innerWidth <= 500) {
      const insets = readSafeInsets(doc);
      if (stripSide(insets) === 'right') {
        const viewport = view.visualViewport;
        const x = view.innerWidth - insets.right / 2;
        const bottom = viewport ? viewport.offsetTop + viewport.height : view.innerHeight;
        const end = Math.min(bottom - 8, view.innerHeight - insets.bottom - 14);
        // Check the whole target fits the current web area, even with the
        // keyboard up. Match the upper exclusion used by Product and Sales.
        if (end - 50 >= view.innerHeight * .52 && x + 26 <= (viewport?.width ?? view.innerWidth)
            && doc.elementFromPoint(x, end - 26)) side = 'right';
      }
    }
    setData(root, 'hybridStrip', side);
  };
  const apply = (): void => {
    hybridStrip();
    if (root.hasAttribute('data-duo-classic')) {
      setData(root, 'sideStrip', null);
      setData(root, 'navRail', null);
      return;
    }
    // Keep portrait stable when the keyboard shrinks the viewport. The canvas
    // controls the open Duo pose even if the height drops below the media query.
    const pose = root.dataset['duoOpen'];
    const safe = readSafeInsets(doc);
    const rail = navRailFor(phone.matches, landscape.matches && pose !== 'up', safe, pose === 'side');
    const start = rail.strip === 'right' ? Math.max(212, view.innerHeight * .32) : safe.top + 10;
    compactDuoRail.set(pose === 'side' && view.innerHeight - start - Math.max(16, safe.bottom) < 510);
    setData(root, 'sideStrip', rail.strip);
    // Folded, some browsers keep the hardware strip outside the viewport.
    // Use a narrow icon rail inside the web canvas when that strip is unavailable.
    const folded = root.hasAttribute('data-duo-closed')
      && phone.matches && view.innerWidth <= 500 && view.innerHeight >= 390;
    setData(root, 'navRail', rail.side ?? (folded ? 'right' : null));
  };

  /* iOS can settle the insets after the resize, and a home-screen app's insets can arrive after its first frame:
     each change is read next frame and again at 300 ms (watchWindow, the canvas's watcher: installed after it, the rail
     reads its fresh mark at the same moments), and the start is read again at 1 s and 3 s. */
  const unwatch = watchWindow(view, apply, [phone, landscape]);
  // Standalone WebKit may update env() without another resize.
  const observer = new ResizeObserver(apply);
  observer.observe(probe, { box: 'border-box' });
  const mode = new MutationObserver(apply);
  mode.observe(root, { attributes: true, attributeFilter: ['data-duo-classic', 'data-duo-hybrid', 'data-duo-closed', 'data-duo-open'] });
  // The pose watcher intentionally holds its state while a field has focus.
  view.visualViewport?.addEventListener('resize', hybridStrip);
  const timers = [setTimeout(apply, 1000), setTimeout(apply, 3000)];
  return () => {
    unwatch();
    observer.disconnect();
    mode.disconnect();
    view.visualViewport?.removeEventListener('resize', hybridStrip);
    for (const timer of timers) clearTimeout(timer);
    probe.remove();
    setData(root, 'sideStrip', null);
    setData(root, 'navRail', null);
    setData(root, 'hybridStrip', null);
  };
}
