import { Injectable, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { Location, ViewportScroller } from '@angular/common';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationStart, Router, Scroll } from '@angular/router';
import {
  adoptFailed, adoptNavStack, currentNavEntry, emptyNavStack, hostStack, joinScreens, keepNavStack, lastUrlFor, navPath, navScreen,
  recordNavigation, screenBelow, screensBelow, upTarget,
} from './nav-history';
import type { FailedNavigation, JoinedScreen, NavRecord, NavStack } from './nav-history';
import { screenLabel } from './return-label';

/** sessionStorage: the stack kept across a reload the app starts itself (nav-history.ts keepNavStack). */
const KEPT_KEY = 'enrosed.nav.kept';

/**
 * The in-app history as the browser keeps it (see nav-history.ts), for back
 * labels and the way up.
 *
 * - below(): the screen back returns to, or null when back would leave the
 *   app (deep link, reload). The sections of one screen (/analyses/:section)
 *   count as one: back skips them in one step;
 * - belowLabel(): that screen's phone label ("Verkoop", "Order", "Meer");
 * - up(parentUrl): the desk crumb and a detail screen's way up. History
 *   back when the screen below is the parent (its filters and scroll kept),
 *   otherwise the last URL seen for the parent's path, or the parent;
 * - back(fallbackUrl): history back to the screen below when there is one,
 *   otherwise fallbackUrl.
 * - join(screens): while a list shows its detail beside it (the mail split),
 *   its entries count as one screen (nav-history.ts JoinedScreen,
 *   joinScreens), for all of the above and the native stack: one native
 *   back leaves the whole split. Returns the release. The entries stay one
 *   screen after the page has gone (the native stack keeps that screen);
 *   only a release on the open page (the split turned off) parts them;
 * - nameScreen(url, label): a screen names itself once it knows what it shows
 *   (a sales document: 'Offerte'); labelOf(url) and belowLabel() then use it.
 *
 * Navigations it starts carry info { nav: 'pop' } for the phone motion.
 * Instantiated by the App shell so it records from the first navigation.
 *
 * A reload the app starts itself (a newer build, a missing chunk) calls
 * keepForReload() first; the page that loads next adopts that stack, so the
 * back label, the way up and the native host's stack depth are what they
 * were. A reload by hand keeps nothing and starts the stack over, as before.
 * After a missing chunk that page also goes on to where the failed navigation
 * was going (resume).
 */
@Injectable({ providedIn: 'root' })
export class NavHistory {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly scroller = inject(ViewportScroller);
  private readonly injector = inject(Injector);
  /** Kept with the stack by adoptKept(), so declared before it. */
  private failed: FailedNavigation | null = null;
  private readonly stack = signal(this.adoptKept() ?? emptyNavStack());
  /**
   * The stack was adopted from before a reload the app started itself: until the first navigation has ended, its top is
   * the reloaded screen while router.url still reads '/'.
   */
  readonly kept = this.stack().index >= 0;
  private pending: Omit<NavRecord, 'url'> | null = null;
  /** A back the guard refused: where the page stood, until its way forward again has passed the router's scroller. */
  private refused: { path: string; position: [number, number] } | null = null;
  /**
   * The screens joined right now (join): a new entry of theirs joins at once, and screenOf names a URL by them. The
   * stack itself keeps who is joined (NavEntry.screen), so every reader below follows it through stack().
   */
  private joined: readonly JoinedScreen[] = [];
  /** The names screens gave themselves (nameScreen), by path. */
  private readonly names = signal<Readonly<Record<string, string>>>({});

  readonly current = computed(() => currentNavEntry(this.stack())?.url ?? null);
  private readonly screenBelow = computed(() => screenBelow(this.stack()));
  readonly below = computed(() => this.screenBelow()?.entry.url ?? null);
  readonly belowLabel = computed(() => {
    const below = this.below();
    return below ? this.labelOf(below) : '';
  });
  /** The screens up to the current one, bottom first (nav-history.ts hostStack), for the native host's stack. */
  readonly hostStack = computed(() => hostStack(this.stack()));

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        const extras = this.router.currentNavigation()?.extras;
        this.pending = {
          id: event.id,
          trigger: event.navigationTrigger ?? 'imperative',
          replace: !!(extras?.replaceUrl || extras?.skipLocationChange),
          restoredId: event.restoredState?.navigationId ?? null,
        };
        if (event.navigationTrigger !== 'popstate') this.refused = null;
      } else if (event instanceof NavigationEnd) {
        const pending = this.pending?.id === event.id
          ? this.pending
          : { id: event.id, trigger: 'imperative' as const, replace: false, restoredId: null };
        this.pending = null;
        const page = this.pageId();
        /* A tap inside a joined split: the new entry joins its screen. */
        this.stack.update((stack) => joinScreens(recordNavigation(stack, { ...pending, url: event.urlAfterRedirects, page }), this.joined, true));
        /* The load's own navigation (the first): a click that came before it ended, or the login page, goes first. */
        if (this.failed && event.id === 1) this.resume(this.failed);
      } else if (event instanceof NavigationCancel) {
        /* A navigation that never happened records nothing (an app link handed to the other app aborts it at its start). */
        const pending = this.pending;
        if (pending?.id !== event.id) return;
        this.pending = null;
        if (event.code === NavigationCancellationCode.GuardRejected && pending.trigger === 'popstate') {
          this.refused = { path: navPath(this.router.url), position: this.scroller.getScrollPosition() };
        }
      } else if (event instanceof Scroll) {
        this.keepRefusedPosition();
      }
    });
  }

  /**
   * A refused back goes forward again (canceledNavigationResolution 'computed', app.config.ts) and the router's scroller
   * sends that navigation to the top like any other: Annuleren on the leave question jumped to the top of the form. This
   * event reaches us before the scroller's own listener, so the position goes back right after it, before a paint.
   */
  private keepRefusedPosition(): void {
    const refused = this.refused;
    this.refused = null;
    if (refused && navPath(this.router.url) === refused.path) {
      queueMicrotask(() => this.scroller.scrollToPosition(refused.position, { behavior: 'instant' }));
    }
  }

  /** The current browser entry's place in history: the router writes it into every entry's state (canceledNavigationResolution 'computed'). */
  private pageId(): number | null {
    const state = this.location.getState() as { ɵrouterPageId?: unknown } | null;
    return typeof state?.ɵrouterPageId === 'number' ? state.ɵrouterPageId : null;
  }

  /** On to the page a missing chunk kept closed. The screen that was left has rendered by then, and back leads to it. */
  private resume({ url, replace, steps }: FailedNavigation): void {
    afterNextRender(() => {
      if (steps) this.location.historyGo(steps);
      else void this.router.navigateByUrl(url, { replaceUrl: replace });
    }, { injector: this.injector });
  }

  /** The navigation that fails right now, for keepForReload(). On a back or forward the browser already stands on its target's entry. */
  failedNavigation(url: string): FailedNavigation {
    const here = currentNavEntry(this.stack())?.page;
    return { url, replace: this.pending?.replace ?? false, steps: here === undefined ? 0 : (this.pageId() ?? here) - here };
  }

  /** The stack a reload of our own left behind, once: the key goes whether it fits or not. */
  private adoptKept(): NavStack | null {
    try {
      const store = globalThis.sessionStorage;
      const raw = store?.getItem(KEPT_KEY);
      if (!raw) return null;
      store.removeItem(KEPT_KEY);
      const kept: unknown = JSON.parse(raw);
      const now = Date.now();
      const stack = adoptNavStack(kept, {
        path: this.location.path(true), page: this.pageId(), length: globalThis.history?.length ?? 0, now,
      });
      if (stack) this.failed = adoptFailed(kept, now);
      return stack;
    } catch {
      return null;
    }
  }

  /**
   * Keeps the stack for the page about to reload itself. False when it could not be kept: the stack then starts over,
   * as after any reload, and inside the native host the caller must not reload a pushed screen (the shell would slide
   * back to a root that shows it). `failed`: the navigation that page takes up again, unless it leads to this address.
   */
  keepForReload(failed?: FailedNavigation): boolean {
    const kept = keepNavStack(this.stack(), Date.now(), globalThis.history?.length ?? 0);
    if (!kept) return false;
    try {
      const store = globalThis.sessionStorage;
      if (!store) return false;
      if (failed && failed.url !== this.location.path(true)) kept.failed = failed;
      store.setItem(KEPT_KEY, JSON.stringify(kept));
      return true;
    } catch {
      return false;
    }
  }

  /** The reload did not happen after all: a later reload by hand must not adopt this stack. */
  dropKept(): void {
    try {
      globalThis.sessionStorage?.removeItem(KEPT_KEY);
    } catch {
      /* Nothing was kept then. */
    }
  }

  /**
   * Counts the entries of these screens as one screen, from the current one down and for every new one, until the
   * returned function runs (it removes exactly these). The mail pages call it while their split is on; the host stack,
   * the back label and the way back follow at once. The entries joined so far stay one screen when the page goes (a
   * navigation is under way): the native stack keeps the split as one screen below the next. A release on the open page
   * (the split turned off) parts them again, and the stack grows by the detail.
   */
  join(screens: readonly JoinedScreen[]): () => void {
    const added = screens.map((screen) => ({ ...screen }));
    this.joined = [...this.joined, ...added];
    this.stack.update((stack) => joinScreens(stack, added, true));
    return () => {
      this.joined = this.joined.filter((screen) => !added.includes(screen));
      if (!this.router.currentNavigation()) this.stack.update((stack) => joinScreens(stack, added, false));
    };
  }

  /**
   * The screen a URL shows now (nav-history.ts navScreen, the joined screens included): the one its entry joins when
   * it is recorded. The entries already recorded keep their own (entryScreen), also after their split's page went.
   */
  screenOf(url: string): string {
    return navScreen(url, this.joined);
  }

  /** A screen's own name for its path, once it knows it: '/sales/117' is an 'Offerte'. */
  nameScreen(url: string, label: string): void {
    const path = navPath(url);
    this.names.update((names) => (names[path] === label ? names : { ...names, [path]: label }));
  }

  /**
   * The phone label of a URL's screen: the name it gave itself, else return-label.ts screenLabel of its screen. A
   * joined split is named after the list it shows (/mail?chat=x there: 'Chats'; a card in Relaties: 'Relaties').
   */
  labelOf(url: string): string {
    return this.names()[navPath(url)] ?? screenLabel(this.screenOf(url));
  }

  /** The last full URL seen for a path (with its query), or null. */
  lastUrlFor(path: string): string | null {
    return lastUrlFor(this.stack(), path);
  }

  /** Where up() goes as a link target (for an href that ⌘-click can open). */
  upHref(parentUrl: string): string {
    const target = upTarget(this.stack(), parentUrl);
    return target.back ? (this.below() ?? parentUrl) : target.url;
  }

  up(parentUrl: string): void {
    const target = upTarget(this.stack(), parentUrl);
    if (target.back) this.location.historyGo(-target.steps);
    else void this.router.navigateByUrl(target.url, { info: { nav: 'pop' } });
  }

  /**
   * The native host popped `count` screens: history back to the screen that
   * many screens below (as far as history reaches); when nothing lies below,
   * `webBack` runs the page's own back control instead (a workspace's way
   * out, a folder's level up). Returns false when it had to fall back.
   */
  popScreens(count: number, webBack: () => void): boolean {
    const target = screensBelow(this.stack(), count);
    if (target) { this.location.historyGo(-target.steps); return true; }
    webBack();
    return false;
  }

  back(fallbackUrl: string): void {
    const below = this.screenBelow();
    if (below) { this.location.historyGo(-below.steps); return; }
    /* A fallback with its own query is meant as it is; a bare path returns with the filters last seen there. */
    const url = /[?#]/.test(fallbackUrl) ? fallbackUrl : (this.lastUrlFor(fallbackUrl) ?? fallbackUrl);
    void this.router.navigateByUrl(url, { info: { nav: 'pop' } });
  }
}
