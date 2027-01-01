import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import type { Signal, TemplateRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { HostBridge } from '../../core/platform/host-bridge';

/** The seven layouts of the mail app (web-architecture 2.2). */
export type MailLayoutState = 'desk-wide' | 'desk' | 'laptop' | 'stack' | 'duo-side' | 'duo-up' | 'compact';
/** How the relation card stands beside a chat: its own column, over the chat's right part, or a level of its own. */
export type MailDrawerMode = 'beside' | 'over' | 'push';
/** What a one-pane layout shows in front. */
export type MailFront = 'list' | 'main' | 'drawer';
/** The layouts with two panes side by side (list and main); the others show one at a time. */
const TWO_PANES: ReadonlySet<MailLayoutState> = new Set(['desk-wide', 'desk', 'laptop', 'duo-side', 'duo-up']);

/** What a mail frame reports while it is on screen (MailFrame), for the shell's attributes. */
export interface MailFrameReport {
  front: MailFront;
  tabs: 'show' | 'hide';
}

/**
 * The mail app's layout (round 9, web-architecture 2.2): one of seven states, first match wins, read through media
 * query lists and DuoCanvas, never innerWidth.
 *
 * | state       | rule                                                                                         |
 * | duo-side    | DuoCanvas.pose() 'side' (the open Duo held sideways)                                         |
 * | duo-up      | a touch window 640-1023.98 px wide that is taller than wide, not the open Duo                 |
 * | compact     | touch, landscape, under 500 px high, 540 px and wider (DuoCanvas.compact(), or the media query) |
 * | desk-wide   | DesktopViewport.active() and 1440 px and wider                                               |
 * | desk        | DesktopViewport.active() and 1280 px and wider                                               |
 * | laptop      | DesktopViewport.active() and 900 px and wider                                                |
 * | stack       | everything else: a phone, the folded Duo upright, the open Duo upright, a desk under 900 px   |
 *
 * A keyboard that shrinks the layout viewport (2026-12-10: the folded Duo upright 382 x 678 became 382 x 340, compact,
 * the left rail while answering) changes nothing: DuoCanvas holds its pose and compact while a text field is in use
 * at the same width (duo-canvas.ts `typing`), and the media query of compact needs 540 px, so the folded Duo upright
 * (382) is never compact. The state's other inputs are widths, which a keyboard does not change.
 * The open Duo upright is the stack (ux2, 2026-12-10, Emre: two panes of 288 and 381 were cramped): one pane at a
 * time, like a phone.
 * Derived: `panes` (2 for desk-wide, desk, laptop, duo-side, duo-up), `drawer` (beside on desk-wide and desk with a rail,
 * over on smaller desktops and laptops, push elsewhere), `pointer` ((hover: hover) and (pointer: fine): hover chevrons, right-click, "Enter verstuurt"
 * when switched on).
 * Columns come from the state; manners from `pointer`: a narrow desk window is the stack with pointer manners.
 *
 * The shell (MailApp) writes the state on app-mail-app (data-layout, data-panes, data-input, data-front, data-tabs,
 * data-hosted); `<html data-mail-layout>` carries it for the few rules outside the app while a /mail address is open.
 * Lazy: only mail files inject it, never an initial-bundle file.
 */
@Injectable({ providedIn: 'root' })
export class MailLayout {
  private readonly canvas = inject(DuoCanvas);
  private readonly desktop = inject(DesktopViewport);
  private readonly bridge = inject(HostBridge);
  private readonly doc = inject(DOCUMENT);
  private readonly root = this.doc.documentElement;
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly wide = this.media('(min-width: 1440px)');
  private readonly mid = this.media('(min-width: 1280px)');
  private readonly narrow = this.media('(min-width: 900px)');
  private readonly sidebarRoom = this.media('(min-width: 1100px)');
  private readonly upright = this.media('(hover: none) and (min-width: 640px) and (max-width: 1023.98px) and (orientation: portrait)');
  private readonly low = this.media('(hover: none) and (orientation: landscape) and (max-height: 499.98px) and (min-width: 540px)');
  private readonly fine = this.media('(hover: hover) and (pointer: fine)');
  private readonly installed = this.media('(display-mode: standalone)');

  /** Inside the native host (the ERP's iOS app): the native bars carry title, back, actions and tabs. */
  readonly hosted: boolean = this.bridge.present;

  readonly state: Signal<MailLayoutState> = computed(() => {
    const pose = this.canvas.pose();
    if (pose === 'side') return 'duo-side';
    if (pose) return 'stack';
    if (this.upright()) return 'duo-up';
    if (this.canvas.compact() || this.low()) return 'compact';
    if (this.desktop.active()) {
      if (this.wide()) return 'desk-wide';
      if (this.mid()) return 'desk';
      if (this.narrow()) return 'laptop';
    }
    return 'stack';
  });
  readonly panes: Signal<1 | 2> = computed(() => (TWO_PANES.has(this.state()) ? 2 : 1));
  readonly drawer: Signal<MailDrawerMode> = computed(() => {
    const state = this.state();
    // An open folder column takes another 126–150 px. Keep a legible
    // message column when inspecting the contact on a smaller desktop.
    if (state === 'desk-wide' || (state === 'desk' && !this.expandedNav())) return 'beside';
    return state === 'desk' || state === 'laptop' ? 'over' : 'push';
  });
  /** A mouse or a trackpad: hover chevrons, right-click menus, "Enter verstuurt" (MailPrefs, off by default). */
  readonly pointer: Signal<boolean> = this.fine;
  /** The home-screen app (no browser bar): the frame's own edge swipe goes back there (web-architecture 7.3). */
  readonly standalone: Signal<boolean> = computed(() => this.installed() || (this.doc.defaultView?.navigator as { standalone?: boolean } | undefined)?.standalone === true);
  /**
   * The navigation's shape (the shell writes it as data-nav): a rail (desk, laptop, the open Duo held sideways,
   * compact), a floating tab bar (the stack, the open Duo upright), or none inside the native host.
   */
  readonly nav: Signal<'rail' | 'tabs' | 'none'> = computed(() => (this.hosted ? 'none' : this.state() === 'stack' || this.state() === 'duo-up' ? 'tabs' : 'rail'));
  /** A rail instead of a tab bar (data-nav 'rail'). */
  readonly rail: Signal<boolean> = computed(() => this.nav() === 'rail');
  /** One active reader slot: in the navigation on the open Duo, in the chat's own strip when folded.
   * Keep the composer in the pane in both cases. The native host supplies its own bars. */
  readonly landscapeRail = computed(() => this.state() === 'duo-side' && !this.hosted && !this.desktop.active());
  readonly foldedRail = computed(() => this.canvas.closed() && !this.hosted && !this.desktop.active() && this.state() === 'stack');
  readonly sideRail = computed(() => this.landscapeRail() || this.foldedRail());
  /** Closed Hybrid in the web app. The native host already supplies its own header actions. */
  readonly hybridActions = computed(() => this.canvas.hybrid() && !this.hosted && !this.desktop.active() && this.state() === 'stack');
  readonly readerActions = signal<TemplateRef<unknown> | null>(null);
  readonly openDuo = computed(() => this.landscapeRail() ||
    (this.canvas.pose() === 'up' && !this.hosted && !this.desktop.active()));
  readonly duo = computed(() => this.openDuo() || this.foldedRail() || this.hybridActions());
  readonly railRoom = signal(false);
  readonly chatActionsInRail = computed(() => this.landscapeRail() && this.railRoom()
    && this.front() === 'main' && this.readerActions() !== null);
  readonly inboxActions = signal<TemplateRef<unknown> | null>(null);

  // The desktop controls stay off the Duo, even when it is open or has a keyboard.
  readonly deskControls = computed(() => this.pointer() && !this.hosted &&
    ['desk-wide','desk','laptop'].includes(this.state()));
  readonly canExpandNav = computed(() => this.deskControls() && this.sidebarRoom());
  private readonly navChoice = signal(this.saved('pane'));
  readonly expandedNav = computed(() => this.canExpandNav() && (this.navChoice() ?? this.mid()));
  readonly compactRows = signal(this.saved('density') ?? false);
  readonly readingMode = signal(false);
  readonly desktopFolders = signal<TemplateRef<unknown> | null>(null);

  toggleNav(): void {
    const next = !this.expandedNav();
    this.navChoice.set(next);
    this.save('pane',next);
  }

  toggleRows(): void {
    this.compactRows.update(value => !value);
    this.save('density',this.compactRows());
  }

  private saved(key:string): boolean | null {
    try {
      const current = this.doc.defaultView?.localStorage.getItem('enrosed.mail.desktop.' + key);
      return current === '1' ? true : current === '0' ? false : null;
    } catch { return null; }
  }

  private save(key:string, value:boolean): void {
    try { this.doc.defaultView?.localStorage.setItem('enrosed.mail.desktop.' + key, value ? '1' : '0'); }
    catch { /* The preference remains usable in this tab. */ }
  }

  /** What the mail frame on screen reports; null while the routed place shows no frame (between two places). */
  private readonly report = signal<MailFrameReport | null>(null);
  private reporter: object | null = null;
  /** What a one-pane layout shows in front (the list when no frame reports). */
  readonly front: Signal<MailFront> = computed(() => this.report()?.front ?? 'list');
  /** Whether a one-pane layout shows the tab bar now. */
  readonly tabs: Signal<'show' | 'hide'> = computed(() => this.report()?.tabs ?? 'show');

  /** The settled URL: the marks stay on <html> only while a mail page is open (the service outlives the mail app). */
  private readonly url = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );

  constructor() {
    effect(() => {
      const mail = /^\/mail(?:[/?#]|$)/.test(this.url());
      if (mail) this.root.setAttribute('data-mail-layout', this.state());
      else this.root.removeAttribute('data-mail-layout');
    });
  }

  /** The frame on screen says what it shows (MailFrame only); `owner` is the frame, so a leaving frame never clears a newer one's report. */
  setReport(owner: object, report: MailFrameReport | null): void {
    if (report === null) {
      if (this.reporter !== owner) return;
      this.reporter = null;
      this.report.set(null);
      return;
    }
    this.reporter = owner;
    const before = this.report();
    if (!before || before.front !== report.front || before.tabs !== report.tabs) this.report.set(report);
  }

  /** A media query as a signal, kept for the service's life (the root injector's). */
  private media(query: string): Signal<boolean> {
    const view = this.doc.defaultView;
    const list = view && typeof view.matchMedia === 'function' ? view.matchMedia(query) : null;
    const value = signal(list?.matches ?? false);
    if (list) {
      const change = (event: MediaQueryListEvent): void => value.set(event.matches);
      list.addEventListener('change', change);
      this.destroyRef.onDestroy(() => list.removeEventListener('change', change));
    }
    return value.asReadonly();
  }
}
