import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { Signal } from '@angular/core';
import { HostBridge } from './host-bridge';
import type { ClosedMode } from './closed-duo-layout';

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
 * 466 x 678 after unfolding) and never from hinge callbacks. The pose goes by the width only (ux2): a keyboard that
 * shrinks the layout viewport keeps the open pose. On a Duo installDuoCanvas keeps on <html>:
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

/**
 * The open Duo's pose from the window: 'side' (two pages on the hinge), 'up' (the fold across), else null. By the width
 * alone (ux2, 2026-12-10, Emre: "alles wit" after unfolding while writing): a keyboard that shrinks the layout viewport
 * made the open Duo upright 669 x ~600, which read as no open pose, so the folded writer sheet stayed over the whole
 * unfolded screen. Only the open Duo is 640-674 wide (folded sideways is 594, or 678 in the app) or 860-960 wide.
 */
export function duoOpenPose(width: number, height: number, touch: boolean, duo: boolean): DuoOpen | null {
  return !duo || !touch ? null
    : width > height && width >= 860 && width <= 960 ? 'side'
      : width >= 640 && width < 675 && height >= 300 ? 'up' : null;
}

/**
 * The folded Duo held sideways: a compact height (under 500 pt) in a window narrower than the open canvas. Not the open
 * Duo held sideways whose window a keyboard shrinks below 500 pt: it keeps its two pages (the 360 floor above) and its
 * titles, so the page does not jump at every search field. At least 540 wide (2026-12-10): folded sideways is 594 (the
 * home-screen app) or 678 (the app); the folded Duo upright (382) is never compact, whatever its keyboard does.
 */
export function compactPose(width: number, height: number, touch: boolean, duo: boolean): boolean {
  return duo && touch && width > height && height < 500 && width >= 540 && width < 860;
}

/* Written by installDuoCanvas only; DuoCanvas hands them out as read-only signals. */
const pose = signal<DuoOpen | null>(null);
/**
 * The pose latch (2026-12-10, Emre: answering folded brought the left menu): a text field has the focus, or had it less
 * than 600 ms ago. A keyboard that shrinks the layout viewport (382 x 678 becomes 382 x 340) is no turn: while this holds
 * at the same window width, watchWindow keeps every mark it wrote (the pose, compact, the rail), so MailLayout's state,
 * which reads the pose, holds too. A width change (a turn, a fold) always goes through. Set by watchWindow's focus
 * listeners; MailViewport reads it for a keyboard that shrinks the layout viewport.
 */
export const typing = signal(false);
/* What takes a keyboard (the app has no contenteditable editor); a switch, a box or a button brings none (fix round). */
const FIELD = 'textarea,input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=file],[type=color])';
/** Ticks once a turn's marks stand (written by turn-anchor.ts, a chunk of its own; read by what places itself). */
export const turned = signal(0);
const compact = signal(false);
const closed = signal(false);
const hybrid = signal(false);
/** The last press on the page while the pose is 'side': where (clientX) and when. */
let press = { x: 0, at: 0 };

const sideAt = (x: number): DuoSide => (x < HINGE_X ? 'left' : 'right');

/**
 * Runs `apply` now and again after every change of the window: a resize (a fold, an unfold, a turn), an
 * orientationchange, a pageshow, the visual viewport's resize, the page coming back into view and a change of one of
 * `queries`, each read the next frame and again 300 ms later (iOS settles the window and its insets after the event).
 * One watcher for the canvas and the rail (installNavRail): the rail, installed after the canvas, reads the canvas's
 * fresh mark at every moment. The uninstall aborts `stop` (the caller's own listeners can share it).
 */
export function watchWindow(view: Window, apply: () => void, queries: MediaQueryList[], stop = new AbortController()): () => void {
  const doc = view.document;
  const options = { signal: stop.signal };
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: ReturnType<typeof setTimeout> | undefined;
  /* The width at the last apply: the latch (typing) holds only at that width. */
  let width = 0;
  const run = (): void => {
    if (!typing() || view.innerWidth != width) {
      width = view.innerWidth;
      apply();
    }
  };
  const schedule = (): void => {
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(run);
    clearTimeout(timer);
    timer = setTimeout(run, 300);
  };
  for (const query of queries) query.addEventListener('change', schedule, options);
  for (const type of ['resize', 'orientationchange', 'pageshow']) view.addEventListener(type, schedule, options);
  view.visualViewport?.addEventListener('resize', schedule, options);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') schedule(); }, options);
  doc.addEventListener('focusin', (event) => {
    if (!(event.target as Element).matches?.(FIELD)) return;
    clearTimeout(release);
    // A native date input can refocus while Angular writes its value. Defer
    // the signal write until rendering ends, still before the next resize frame.
    queueMicrotask(() => {
      if (!stop.signal.aborted && doc.activeElement?.matches(FIELD)) typing.set(true);
    });
  }, options);
  /* 600 ms after a field let go (the keyboard has gone down by then): the latch ends unless another field took over. */
  doc.addEventListener('focusout', () => {
    clearTimeout(release);
    release = setTimeout(() => {
      if (stop.signal.aborted) return;
      typing.set(!!doc.activeElement?.matches(FIELD));
      schedule();
    }, 600);
  }, options);
  run();
  return () => {
    stop.abort();
    view.cancelAnimationFrame(frame);
    clearTimeout(timer);
    clearTimeout(release);
  };
}

/**
 * Marks the Duo's canvas on <html> and keeps it current (watchWindow, with the touch query). While the pose is 'side' a
 * passive capture listener notes each press before the page handles it (DuoCanvas.sideOf). Off a Duo it does nothing.
 * Returns the uninstall.
 */
export function installDuoCanvas(doc: Document, duo: boolean, mode?: Signal<ClosedMode>): () => void {
  const view = doc.defaultView;
  if (!duo || !view) return () => undefined;
  const root = doc.documentElement;
  const touch = view.matchMedia('(hover: none)');
  /* Appended: the serialized inline style ends each declaration with ';'. */
  root.style.cssText += `--hinge-x:${HINGE_X}px;--fold-y:${FOLD_Y}px`;
  const stop = new AbortController();
  doc.addEventListener('pointerdown', (event) => {
    if (pose() === 'side') press = { x: event.clientX, at: Date.now() };
  }, { capture: true, passive: true, signal: stop.signal });
  const update = () => {
    const width = view.innerWidth;
    const height = view.innerHeight;
    const open = duoOpenPose(width, height, touch.matches, true);
    if (open) root.dataset['duoOpen'] = open;
    else delete root.dataset['duoOpen'];
    const sideways = !open && compactPose(width, height, touch.matches, true);
    // A keyboard can make a folded portrait viewport shorter than its width.
    const folded = !!mode && !open && touch.matches && width <= 500;
    const layout = mode && (folded || sideways) ? mode() : 'duo';
    // Both phone layouts use every available point. Hybrid adds context
    // actions only where supplied, never a lane or a different page tree.
    const standard = layout !== 'duo';
    root.toggleAttribute('data-duo-classic', standard);
    hybrid.set(root.toggleAttribute('data-duo-hybrid', layout === 'hybrid'));
    closed.set(root.toggleAttribute('data-duo-closed', folded && !standard));
    compact.set(root.toggleAttribute('data-compact-h', sideways && !standard));
    pose.set(open);
  };
  // Apply preference changes without a resize or remounting the routed view.
  if (mode) effect(() => { mode(); untracked(update); });
  return watchWindow(view, update, [touch], stop);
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
  /** The landscape web app owns the action strip. The native shell provides its own controls. */
  readonly webSide = computed(() => this.pose() === 'side' && !this.bridge.present);
  // Pages with a custom way back (e.g. a purchase step handoff) keep it.
  // The shell owns the one fixed control, including while a page is loading.
  private backAction: (() => void) | null = null;
  bindBack(active: () => boolean, action: () => void): void {
    effect(cleanup => {
      if (!this.webSide() || !active()) return;
      this.backAction = action;
      cleanup(() => { if (this.backAction === action) this.backAction = null; });
    });
  }
  goBack(fallback: () => void): void { (this.backAction ?? fallback)(); }

  /** The folded Duo held sideways. */
  readonly compact: Signal<boolean> = compact;
  /** Closed, upright web canvas using the enhanced Duo controls. */
  readonly closed: Signal<boolean> = closed;
  readonly hybrid: Signal<boolean> = hybrid;

  /**
   * The page an opener's popup belongs to, open sideways only (null otherwise):
   * - the right one for a native strip or bar button touched in the last 0.7 s, after the last press (the strip is on
   *   the right);
   * - else the side of a press in the last second: the tap that opened it. WebKit gives a tapped button no focus, so the
   *   opener a popup passes (document.activeElement) is then <body> or a field still focused elsewhere;
   * - else the opener's page (a keyboard), when it lies on one side of the hinge: not <body> or <html>, which fill the
   *   window, nor a row across both pages;
   * - else of a press in the last 1.5 s, else the left.
   */
  sideOf(opener?: Element | null): DuoSide | null {
    if (pose() !== 'side') return null;
    const now = Date.now();
    /* A detached opener measures 0 x 0. */
    const box = opener?.getBoundingClientRect();
    return this.touched(Math.max(now - 700, press.at)) ? 'right' : now - press.at < 1000 ? sideAt(press.x)
      : box?.height && (box.right <= HINGE_X || box.left >= HINGE_X) ? sideAt(box.left)
        : now - press.at < 1500 ? sideAt(press.x) : 'left';
  }

  /**
   * The side of the last press (the left before any), or the right when the native chrome was touched after it (open
   * sideways only).
   */
  lastSide(): DuoSide | null {
    return pose() !== 'side' ? null : this.touched(press.at) ? 'right' : sideAt(press.x);
  }

  /**
   * The native chrome (a strip or bar button, back, a tab) was touched after `since`: the page saw no press for it.
   * touchedAt stays 0 without the host (only its commands set it).
   */
  private touched(since: number): boolean {
    return this.bridge.touchedAt > since;
  }
}
