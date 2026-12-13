import { effect, type Signal } from '@angular/core';
import { PHONE_MEDIA } from './desktop-viewport';
import { watchWindow } from './duo-canvas';

/**
 * Where the phone's tab bar stands (2026-10-29, the iPhone Duo follow-up). iOS 27.1 apps on an iPhone Duo move
 * their tab bar, toolbars and back button into a strip on the side of the screen (84 pt wide, the status bar at
 * its top, the tab bar at its bottom): folded upright and sideways, and unfolded sideways; only the unfolded
 * upright pose keeps bars at the top and bottom. A home-screen web app does not reach into that strip: iOS keeps
 * it outside the page (the page is 382 wide folded, 867 unfolded sideways) and paints it in the page's colour
 * (seen on Emre's Duo, 2026-10-29). An HTML tab bar stays where its CSS puts it, so the shell follows the system
 * as far as the page goes:
 * - the page sees the strip: one side's safe-area inset of STRIP_MIN px or more, the other side and the top
 *   (nearly) free. The tab bar stands in that strip, on its side (`data-side-strip` and `data-nav-rail` on
 *   <html>); the page already keeps clear of it through --safe-l / --safe-r;
 * - no strip, on the open Duo held sideways (duo-canvas.ts: the two-page canvas, round 8): the tab bar stands at the
 *   page's left edge (`data-nav-rail="left"`). Its lane comes off the first page (399.5 | 391.5 pt), and both pages
 *   still meet on the hinge, as every canvas rule measures the first column as the hinge less --safe-l. On the right
 *   (Emre, 2026-10-29, before the canvas reached the home-screen app) the second page was 315.5 pt; reverting is the
 *   one `duoSide` condition in navRailFor;
 * - no strip, but another touch screen of the phone shell held sideways (the Duo folded sideways, a landscape
 *   iPhone): the tab bar stands at the right edge, against the strip where there is one, and the page keeps clear
 *   of it (`data-nav-rail="right"`);
 * - otherwise it stays at the bottom (no attribute).
 * styles/nav-rail.scss draws the rail; the shell opens the long-press menu beside it (tab-menu.ts
 * tabMenuSidePlacement). The decision functions are pure.
 */

export type RailSide = 'left' | 'right';

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The narrowest side inset (px) that counts as the Duo's strip (84 there). A notch in landscape (about 59, and on both sides) does not. */
export const STRIP_MIN = 72;
/** The most the other side and the top may report for a strip (px): the strip is the only inset beside the bottom. */
export const STRIP_OTHER_MAX = 16;
/**
 * A touch screen of the phone shell held sideways, at least 340 px high: the rail without a strip. Lower (a phone
 * browser's landscape tab with its bars, about 300 px) the icon-only rail and its '+' (318 px) would run off the
 * top, so the bottom bar stays. At least 540 px wide (2026-12-10): the folded Duo upright (382) whose keyboard shrinks
 * the layout viewport is no sideways screen; a landscape iPhone (568 and up) and the folded Duo sideways (594) are.
 */
export const RAIL_LANDSCAPE_MEDIA = '(hover: none) and (min-width: 540px) and (max-width: 1023.98px) and (orientation: landscape) and (min-height: 340px)';
/*
 * The iPhone Duo folded upright (the page 382 px wide beside the strip iOS keeps outside it) tried a rail at the
 * page's right edge for an afternoon (2026-10-29): it cost 60 of 382 px and the rows were drawn for more, so on
 * Emre's word ("fix zoals vroeger") the bottom bar is back there. The strip itself is for the native shell
 * (enrosed-erp-ios), where the page sees it as an inset and the rail stands in it.
 */

/** The side of the Duo's strip as the page sees it, or null when the insets are those of any other screen. */
export function stripSide(insets: SafeInsets): RailSide | null {
  if (insets.top > STRIP_OTHER_MAX) return null;
  if (insets.right >= STRIP_MIN && insets.left <= STRIP_OTHER_MAX) return 'right';
  if (insets.left >= STRIP_MIN && insets.right <= STRIP_OTHER_MAX) return 'left';
  return null;
}

export interface NavRail {
  /** Where the tab bar stands; null keeps it at the bottom. */
  side: RailSide | null;
  /** The side of the strip it stands in, when the page sees one. */
  strip: RailSide | null;
}

/**
 * The rail for the phone shell (phone), a sideways touch screen (landscape), the page's safe-area insets and the open
 * Duo held sideways (duoSide: the left edge).
 */
export function navRailFor(phone: boolean, landscape: boolean, insets: SafeInsets, duoSide = false): NavRail {
  if (!phone) return { side: null, strip: null };
  const strip = stripSide(insets);
  if (strip) return { side: strip, strip };
  return { side: duoSide ? 'left' : landscape ? 'right' : null, strip: null };
}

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
export function installNavRail(doc: Document, dashboard?: Signal<boolean>): () => void {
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
    /* The open Duo held sideways: the canvas's own mark (installDuoCanvas, duoOpenPose), so the rail and the two pages
       follow one pose. */
    const pose = root.dataset['duoOpen'];
    // A keyboard can temporarily make a portrait window wider than tall.
    // Keep the dashboard tools and destinations on a single right axis even
    // when the OS strip is outside WebKit. Other split views keep their lane.
    const home = pose === 'side' && dashboard?.();
    const rail = navRailFor(phone.matches, (landscape.matches || !!home) && pose !== 'up', readSafeInsets(doc), pose === 'side' && !home);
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
  // Changing destinations does not generate a resize event.
  const route = dashboard && effect(() => { dashboard(); apply(); });
  // Standalone WebKit may update env() without another resize.
  const observer = new ResizeObserver(apply);
  observer.observe(probe, { box: 'border-box' });
  const mode = new MutationObserver(apply);
  mode.observe(root, { attributes: true, attributeFilter: ['data-duo-classic', 'data-duo-hybrid'] });
  // The pose watcher intentionally holds its state while a field has focus.
  view.visualViewport?.addEventListener('resize', hybridStrip);
  const timers = [setTimeout(apply, 1000), setTimeout(apply, 3000)];
  return () => {
    unwatch();
    route?.destroy();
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
