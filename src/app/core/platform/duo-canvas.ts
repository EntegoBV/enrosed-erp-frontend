import { Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { HostBridge } from './host-bridge';

/**
 * The iPhone Duo's canvas (round 8, 2026-12-09): one place that knows the hinge and the pose, for the app's web view
 * (the native host) and the home-screen app alike. Before, the hinge was the number 475.5 typed in a dozen files and the
 * pose a media query copied into each of them (P47).
 *
 * - Open sideways ('side'): the window is 951 x 669 in the app (the 84 pt strip is its right safe inset, so the page is
 *   867 wide) and 867 x 669 in the home-screen app. The hinge runs down the display 475.5 pt from the page's left edge:
 *   two pages meet there (Emre: "niet per se dezelfde schermen als desktop, maar niet gelijk mobiel").
 * - Open upright ('up'): 669 x 951, the fold across the display 475.5 pt from the top.
 * - Folded sideways (compact height): 678 x 466 in the app, 594 x 466 in the home-screen app. iOS shows no large titles
 *   in a compact height, so the pages fold theirs into the bar (IosNav, PageHeader).
 *
 * The pose comes from the window's size and a touch screen, never from `screen` (WebKit keeps reporting the folded
 * 466 x 678 after unfolding) and never from hinge callbacks. The side floor is 360 px, not the old 560: a keyboard that
 * shrinks the layout viewport keeps the two pages. On a Duo installDuoCanvas keeps on <html>:
 * - --hinge-x and --fold-y (475.5px), for every stylesheet: never type the number;
 * - data-duo-open="side|up" (the SCSS names in styles/_duo.scss) and data-compact-h.
 * ERP and mail code read the pose from DuoCanvas, never from a media query of their own. Only @angular/core and the
 * bridge's facade here, and as little code as can be: this file is in the initial bundle.
 */

/** The hinge, in pt from the page's left edge, open sideways. */
export const HINGE_X = 475.5;
/** The fold, in pt from the top, open upright. */
export const FOLD_Y = 475.5;

export type DuoOpen = 'side' | 'up';
export type DuoSide = 'left' | 'right';

/** The open Duo's pose from the window: 'side' (two pages on the hinge), 'up' (the fold across), else null. */
export function duoOpenPose(width: number, height: number, touch: boolean, duo: boolean): DuoOpen | null {
  return !duo || !touch ? null
    : width > height && width >= 860 && width <= 960 && height >= 360 ? 'side'
      : height > width && width >= 640 && width <= 700 && height >= 800 ? 'up' : null;
}

/** The folded Duo held sideways: a compact height (under 500 pt). */
export function compactPose(width: number, height: number, touch: boolean, duo: boolean): boolean {
  return duo && touch && width > height && height < 500;
}

/* Written by installDuoCanvas only; DuoCanvas hands them out as read-only signals. */
const pose = signal<DuoOpen | null>(null);
const compact = signal(false);
/** The last press on the page while the pose is 'side': where (clientX) and when. */
let press = { x: 0, at: 0 };

const sideAt = (x: number): DuoSide => (x < HINGE_X ? 'left' : 'right');

/**
 * Marks the Duo's canvas on <html> and keeps it current: now, on a resize (a fold, an unfold, a turn), an
 * orientationchange, a pageshow, the page coming back into view and the touch query's change, each read again the next
 * frame and 300 ms later (iOS settles the window after the event, as installNavRail reads it). While the pose is 'side' a
 * passive capture listener notes each press (DuoCanvas.sideOf). Off a Duo it does nothing. Returns the uninstall.
 */
export function installDuoCanvas(doc: Document, duo: boolean): () => void {
  const view = doc.defaultView;
  if (!duo || !view) return () => undefined;
  const root = doc.documentElement;
  const touch = view.matchMedia('(hover: none)');
  root.style.setProperty('--hinge-x', `${HINGE_X}px`);
  root.style.setProperty('--fold-y', `${FOLD_Y}px`);
  const apply = (): void => {
    const width = view.innerWidth;
    const height = view.innerHeight;
    const open = duoOpenPose(width, height, touch.matches, true);
    if (open) root.setAttribute('data-duo-open', open);
    else root.removeAttribute('data-duo-open');
    compact.set(root.toggleAttribute('data-compact-h', compactPose(width, height, touch.matches, true)));
    pose.set(open);
  };
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (): void => {
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(apply);
    clearTimeout(timer);
    timer = setTimeout(apply, 300);
  };
  const events: [EventTarget, string, (event: Event) => void][] = [
    [touch, 'change', schedule], [view, 'resize', schedule], [view, 'orientationchange', schedule], [view, 'pageshow', schedule],
    [doc, 'visibilitychange', () => { if (doc.visibilityState === 'visible') schedule(); }],
    [doc, 'pointerdown', (event) => { if (pose() === 'side') press = { x: (event as PointerEvent).clientX, at: Date.now() }; }],
  ];
  apply();
  /* Capture and passive for all: the press is noted before the page handles it; the rest fire at their target. */
  for (const [target, type, listener] of events) target.addEventListener(type, listener, { capture: true, passive: true });
  return () => {
    for (const [target, type, listener] of events) target.removeEventListener(type, listener, true);
    view.cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}

/**
 * The pose for code: `pose()` and `compact()` follow <html>'s marks, and on the open Duo held sideways `sideOf` says in
 * which of the two pages something belongs (a popup beside the control that opened it, a toast where the last press
 * was).
 */
@Injectable({ providedIn: 'root' })
export class DuoCanvas {
  private readonly bridge = inject(HostBridge);
  /** 'side', 'up' or null (not an open Duo). */
  readonly pose: Signal<DuoOpen | null> = pose;
  /** The folded Duo held sideways. */
  readonly compact: Signal<boolean> = compact;

  /**
   * The page an opener's popup belongs to, open sideways only (null otherwise): the right one for a native strip or bar
   * button touched in the last 0.7 s (the strip is on the right), else the side of the opener's centre, else of a press
   * in the last 1.5 s, else the left.
   */
  sideOf(opener?: Element | null): DuoSide | null {
    if (pose() !== 'side') return null;
    const now = Date.now();
    const box = opener?.isConnected ? opener.getBoundingClientRect() : null;
    return this.touched(now - 700) ? 'right' : box?.width && box.height ? sideAt(box.left + box.width / 2)
      : now - press.at < 1500 ? sideAt(press.x) : 'left';
  }

  /** The side of the last press, or the right when the native chrome was touched after it (open sideways only). */
  lastSide(): DuoSide | null {
    return pose() !== 'side' ? null : this.touched(press.at) ? 'right' : press.at ? sideAt(press.x) : 'left';
  }

  /** The native chrome (a strip or bar button, back, a tab) was touched after `since`: the page saw no press for it. */
  private touched(since: number): boolean {
    return this.bridge.present && this.bridge.touchedAt > since;
  }
}
