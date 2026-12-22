/**
 * The in-app navigation history as a stack, the way the browser keeps it.
 *
 * Back labels and the way up need to know which screen sits *under* the
 * current one: "‹ Verkoop" only when location.back() really returns to
 * Verkoop. A plain "previous URL" is wrong after a pop (Verkoop → Order 79
 * → Klant → back: the previous URL is Klant, the screen below is Verkoop)
 * and after replaceUrl navigations (list filters, workspace tabs).
 *
 * Entries are keyed by the router's navigation id:
 * - an imperative navigation pushes (dropping any forward entries);
 * - replaceUrl (or skipLocationChange) replaces the top;
 * - popstate moves to the entry the browser restored, and that entry takes
 *   the pop's own id: Angular rewrites the restored browser entry with the
 *   new navigationId (HistoryStateManager.setBrowserUrl replaces the state
 *   when the location already equals the target), so the next return to it
 *   reports the new id. The entry is found by its place in the browser's
 *   history (`page`, the router's ɵrouterPageId: the same before and after
 *   a reload, never twice in one stack), or by the restored id where no
 *   page is known. An entry we do not know, or one that shows another
 *   screen (history from before a reload, where the ids started at 1
 *   again), restarts the stack there, because we cannot know what lies
 *   below it.
 * - a reload the app starts itself (a newer build, a missing chunk) keeps
 *   the stack (keepNavStack, adoptNavStack): the browser keeps its entries
 *   across a reload, so back labels, the way up and the native host's
 *   stack depth stay what they were. The router's ids start at 1 again
 *   after it, so an id can then stand twice; the page never does.
 *
 * The screen below is the first entry under the current one that shows
 * another screen: the sections of one screen (/analyses/:section, whose
 * strip pushes an entry per section) count as one, as iOS never pushes for
 * in-screen sections. So do the entries a joined screen grouped
 * (JoinedScreen: a list beside its detail, the mail split on the open Duo,
 * NavEntry.screen), also after its page is gone. Back goes there in one
 * step (history.go(-n)).
 *
 * lastUrlFor(path) keeps the last full URL seen per path, so "way up" can
 * return to the list with its filters (/sales?tab=facturen&scope=PARTNER)
 * when history cannot. Pure and import-free: node-tested.
 */

export interface NavEntry {
  /** The router's navigation id. */
  id: number;
  /** The final URL (after redirects). */
  url: string;
  /** The browser entry's place in history (the router's ɵrouterPageId), where known. */
  page?: number;
  /**
   * The native host starts a stack of its own here: the login page, and
   * the screen that replaces it after the sign-in (hostStack, screensBelow).
   * The PWA's own below()/up()/back() do not read it.
   */
  root?: boolean;
  /**
   * The screen a join made this entry part of (joinScreens: the mail split's
   * list and chats are one screen). It stays after the split's page is gone,
   * as the native stack keeps that screen; a replace and a return by history
   * keep it too. Without it the entry's screen is navScreen(url).
   */
  screen?: string;
}

export interface NavStack {
  readonly entries: readonly NavEntry[];
  /** The current entry; -1 while empty. */
  readonly index: number;
  /** The last full URL seen per path. */
  readonly lastUrls: Readonly<Record<string, string>>;
}

export interface NavRecord {
  id: number;
  url: string;
  trigger: 'imperative' | 'popstate' | 'hashchange';
  /** replaceUrl or skipLocationChange: no new browser history entry. */
  replace?: boolean;
  /** The navigation id the browser restored on popstate (restoredState.navigationId). */
  restoredId?: number | null;
  /** The place in the browser's history of the entry the navigation ended on (history.state.ɵrouterPageId). */
  page?: number | null;
}

export function navPath(url: string): string {
  const cut = url.search(/[?#]/);
  const path = cut < 0 ? url : url.slice(0, cut);
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

export function emptyNavStack(): NavStack {
  return { entries: [], index: -1, lastUrls: {} };
}

/**
 * The entry a popstate landed on, or -1. By its place in the browser's history where that is known (it survives a
 * reload and never stands twice), else by the id the browser restored. After a reload the ids start at 1 again: an older
 * browser entry can carry the id of another screen's entry, so the path must agree either way (a page may change its
 * own query in place).
 */
function restoredEntry(stack: NavStack, nav: NavRecord): number {
  const path = navPath(nav.url);
  const agrees = (at: number): number => (at >= 0 && navPath(stack.entries[at].url) === path ? at : -1);
  if (nav.page != null) {
    const byPage = stack.entries.findIndex((e) => e.page === nav.page);
    if (byPage >= 0) return agrees(byPage);
    /* Every entry knows its page and none has this one: the browser is on an entry from before the stack started. */
    if (stack.entries.every((e) => e.page !== undefined)) return -1;
  }
  return nav.restoredId == null ? -1 : agrees(stack.entries.findIndex((e) => e.id === nav.restoredId));
}

export function recordNavigation(stack: NavStack, nav: NavRecord): NavStack {
  const entry: NavEntry = { id: nav.id, url: nav.url };
  if (nav.page != null) entry.page = nav.page;
  /* Signed out (or never in): the native host's stack starts over at the login page. */
  if (navPath(nav.url) === '/login') entry.root = true;
  const lastUrls = { ...stack.lastUrls, [navPath(nav.url)]: nav.url };

  if (nav.trigger === 'popstate' || nav.trigger === 'hashchange') {
    const at = restoredEntry(stack, nav);
    if (at >= 0) {
      const entries = stack.entries.slice();
      /* The restored entry now carries the pop's id (Angular rewrote its state) and the URL the router settled on; it
         keeps being a root and the screen a join made it part of. */
      const was = stack.entries[at];
      if (was.root) entry.root = true;
      entry.screen = was.screen;
      entries[at] = entry;
      return { entries, index: at, lastUrls };
    }
    return { entries: [entry], index: 0, lastUrls };
  }

  if (nav.replace && stack.index >= 0) {
    const entries = stack.entries.slice(0, stack.index + 1);
    const was = stack.entries[stack.index];
    /* The screen that replaces a root (the sign-in's replaceUrl navigation to the dashboard or returnTo) is the root then. */
    if (was.root) entry.root = true;
    /* A replace stays on its browser entry, and in its screen: the native stack replaced that screen in place (a
       workspace tab tapped in the mail split). */
    if (entry.page === undefined && was.page !== undefined) entry.page = was.page;
    entry.screen = was.screen;
    entries[stack.index] = entry;
    return { entries, index: stack.index, lastUrls };
  }

  const entries = [...stack.entries.slice(0, stack.index + 1), entry];
  return { entries, index: entries.length - 1, lastUrls };
}

export function currentNavEntry(stack: NavStack): NavEntry | null {
  return stack.entries[stack.index] ?? null;
}

/** The entry location.back() returns to, or null when back would leave the app. */
export function navEntryBelow(stack: NavStack): NavEntry | null {
  return stack.index > 0 ? stack.entries[stack.index - 1] : null;
}

/** Screens whose sections are routes of their own: one screen for the way back. */
const SECTIONED_SCREENS: readonly string[] = ['/analyses'];

/**
 * A screen that shows a list and its detail side by side right now (the mail
 * split on the open Duo): every URL with this path (a router path without a
 * trailing slash; with `below`, every path under it too) counts as one
 * screen, so a tap inside it never grows the stack. Except: the query pairs
 * in `apart` ('soort=meldingen', as they stand in the URL) keep a URL a
 * screen of its own. NavHistory.join adds one while its split is on.
 */
export interface JoinedScreen {
  path: string;
  below?: boolean;
  apart?: readonly string[];
}

/** The joined screen a URL is part of: its path, with the `apart` pairs the URL carries, sorted; undefined outside them. */
function joinedScreen(url: string, joined: readonly JoinedScreen[]): string | undefined {
  const path = navPath(url);
  for (const { path: root, below, apart = [] } of joined) {
    if (path === root || (below && path.startsWith(root + '/'))) {
      const query = `&${url.split(/[?#]/)[1]}&`;
      const pairs = apart.filter((pair) => query.includes(`&${pair}&`)).sort();
      return pairs.length ? root + '?' + pairs.join('&') : root;
    }
  }
  return undefined;
}

/**
 * Which screen a URL shows, for "the screen below": the URL itself, or the
 * sectioned screen it is a section of (/analyses/sales → /analyses). A
 * query-only change stays another entry: /settings?sectie=… is a view of
 * its own, reached from the overview at /settings. Inside a joined screen
 * it is that screen's path, with the `apart` pairs the URL carries, sorted
 * (/mail?chat=x → /mail; /mail?soort=meldingen&chat=y → /mail?soort=meldingen).
 */
export function navScreen(url: string, joined: readonly JoinedScreen[] = []): string {
  const path = navPath(url);
  return joinedScreen(url, joined) ?? SECTIONED_SCREENS.find((root) => path === root || path.startsWith(root + '/')) ?? url;
}

/** The screen an entry shows: the one a join made it part of (NavEntry.screen), else its URL's (navScreen). */
export function entryScreen(entry: NavEntry): string {
  return entry.screen ?? navScreen(entry.url);
}

/**
 * A join starts (`on`) or ends on the open page (NavHistory.join), at the
 * current entry when the joined screen shows it:
 * - on: the joined screen's own entries from the current one down, and the
 *   entries below that already shared the current one's screen (a
 *   workspace tab replaced that screen in place), become one screen, each
 *   stamped with it (NavEntry.screen);
 * - off (the split turned off, the page stays): those own entries are
 *   screens of their own again, so the stack grows by the detail.
 * A page that goes away keeps its entries joined: the caller leaves them,
 * as the native stack still has them as one screen below the next.
 */
export function joinScreens(stack: NavStack, joined: readonly JoinedScreen[], on: boolean): NavStack {
  const top = currentNavEntry(stack);
  const screen = top && joinedScreen(top.url, joined);
  if (!screen) return stack;
  const shared = entryScreen(top);
  const entries = stack.entries.slice();
  for (let at = stack.index; at >= 0 && (joinedScreen(entries[at].url, joined) === screen || (on && entryScreen(entries[at]) === shared)); at--) {
    entries[at] = { ...entries[at], screen: on ? screen : undefined };
  }
  return { ...stack, entries };
}

/** The first entry below the current one that shows another screen, and how many steps back it lies. */
export function screenBelow(stack: NavStack): { entry: NavEntry; steps: number } | null {
  const current = currentNavEntry(stack);
  if (!current) return null;
  const screen = entryScreen(current);
  for (let at = stack.index - 1; at >= 0; at--) {
    if (entryScreen(stack.entries[at]) !== screen) return { entry: stack.entries[at], steps: stack.index - at };
  }
  return null;
}

/** The last full URL seen for a path (its query and fragment included), or null. */
export function lastUrlFor(stack: NavStack, path: string): string | null {
  return stack.lastUrls[navPath(path)] ?? null;
}

/**
 * How to go up to a parent screen: history back (steps entries) when the
 * screen below is that parent (filters and scroll kept), otherwise a
 * navigation to the last URL seen for the parent's path, or the parent URL
 * itself.
 */
export function upTarget(stack: NavStack, parentUrl: string): { back: true; steps: number } | { back: false; url: string } {
  const below = screenBelow(stack);
  const parentPath = navPath(parentUrl);
  if (below && navPath(below.entry.url) === parentPath) return { back: true, steps: below.steps };
  return { back: false, url: lastUrlFor(stack, parentPath) ?? parentUrl };
}

/**
 * The screens under and including the current one, bottom first, as the
 * native host mirrors them (enrosed-erp-ios: one NavigationStack entry per
 * screen). Consecutive entries of one screen (the sections of /analyses, a
 * replaceUrl filter change) count once, keeping the URL they settled on;
 * forward entries are left out. A root entry (the login page, and the
 * screen the sign-in replaces it with) starts the stack over, so the shell
 * pops to its root on sign-out and the signed-in screen is a root again.
 * The entries of a joined screen count once too (entryScreen). Empty while
 * nothing was recorded.
 */
export function hostStack(stack: NavStack): string[] {
  const screens: string[] = [];
  let last = '';
  for (let at = 0; at <= stack.index; at++) {
    const entry = stack.entries[at];
    const screen = entryScreen(entry);
    if (entry.root) screens.length = 0;
    if (screens.length && screen === last) screens[screens.length - 1] = entry.url;
    else screens.push(entry.url);
    last = screen;
  }
  return screens;
}

/**
 * The entry `count` screens below the current one and how many history
 * steps back it lies, or the deepest one history still has (fewer screens)
 * with `short` saying how many screens were missing; null when nothing lies
 * below at all (the native back then means the web's own back control).
 * Never steps below a root entry: what history keeps under the login page
 * is not the shell's stack.
 */
export function screensBelow(stack: NavStack, count: number): { entry: NavEntry; steps: number; short: number } | null {
  const current = currentNavEntry(stack);
  if (!current || count <= 0) return null;
  let screen = entryScreen(current);
  let remaining = count;
  let found: { entry: NavEntry; steps: number } | null = null;
  for (let at = stack.index - 1; at >= 0 && remaining > 0; at--) {
    if (stack.entries[at + 1].root) break;
    const next = entryScreen(stack.entries[at]);
    if (next === screen) continue;
    screen = next;
    remaining--;
    found = { entry: stack.entries[at], steps: stack.index - at };
  }
  return found ? { ...found, short: remaining } : null;
}

/* ------------------------------------------------- across the app's own reload */

/** A navigation that failed on a missing chunk: the page that loads next takes it up again. */
export interface FailedNavigation {
  /** Its target, before redirects. */
  url: string;
  /** It takes its screen's place in the history (the sign-in, a workspace's tab). */
  replace: boolean;
  /** A back or forward: how many entries from the screen on view (-1: one back); 0 for any other. */
  steps: number;
}

/** A stack kept across a reload the app starts itself (a newer build, a missing chunk). */
export interface KeptNavStack {
  /** Date.now() when kept. */
  at: number;
  /** history.length when kept: a reload adds no entry. */
  length: number;
  /** Bottom .. current; forward entries are left out. */
  entries: NavEntry[];
  lastUrls: Record<string, string>;
  failed?: FailedNavigation;
}

/** How long a kept stack stays valid. Long on purpose: iOS can freeze the app in the middle of the reload and finish it hours later. */
export const NAV_KEEP_MS = 24 * 60 * 60_000;
/** How long a failed navigation kept with it is still taken up: after a longer wait the screen that was left just opens. */
export const NAV_RESUME_MS = 2 * 60_000;

/**
 * The stack up to the current entry, to be adopted by the page that loads next. Null while there is nothing to keep, or
 * when the current entry's place in history is unknown: adoptNavStack could not tell that it is the same entry.
 */
export function keepNavStack(stack: NavStack, now: number, historyLength: number): KeptNavStack | null {
  const current = currentNavEntry(stack);
  if (!current || current.page === undefined) return null;
  return {
    at: now, length: historyLength,
    entries: stack.entries.slice(0, stack.index + 1).map((entry) => ({ ...entry })),
    lastUrls: { ...stack.lastUrls },
  };
}

/** Where the page that just loaded stands in the browser's history. */
export interface NavPlace {
  /** The address bar's path (query and fragment allowed). */
  path: string;
  /** history.state.ɵrouterPageId, or null. */
  page: number | null;
  /** history.length. */
  length: number;
  now: number;
}

function isNavEntry(value: unknown): value is NavEntry {
  const entry = value as Partial<NavEntry> | null;
  return !!entry && typeof entry === 'object' && typeof entry.id === 'number' && typeof entry.url === 'string'
    && (entry.page === undefined || typeof entry.page === 'number') && (entry.root === undefined || typeof entry.root === 'boolean');
}

/**
 * The kept stack as this page's stack, or null. Only when it is certain that the browser is on the entry the stack's
 * top describes: the same place in history, the same path, the same number of entries, kept not too long ago. Anything
 * else (a manual reload later, another tab's copy, a load that became a new entry) starts the stack over as before.
 */
export function adoptNavStack(kept: unknown, place: NavPlace): NavStack | null {
  const value = kept as Partial<KeptNavStack> | null;
  if (!value || typeof value !== 'object') return null;
  if (typeof value.at !== 'number' || place.now - value.at < 0 || place.now - value.at > NAV_KEEP_MS) return null;
  if (value.length !== place.length) return null;
  if (!Array.isArray(value.entries) || !value.entries.length || !value.entries.every(isNavEntry)) return null;
  const top = value.entries[value.entries.length - 1];
  if (top.page === undefined || top.page !== place.page || navPath(top.url) !== navPath(place.path)) return null;
  const lastUrls: Record<string, string> = {};
  if (value.lastUrls && typeof value.lastUrls === 'object') {
    for (const [path, url] of Object.entries(value.lastUrls)) if (typeof url === 'string') lastUrls[path] = url;
  }
  return { entries: value.entries.map((entry) => ({ ...entry })), index: value.entries.length - 1, lastUrls };
}

/** The failed navigation kept with a stack that was adopted: recent, and to a path of the app; else null. */
export function adoptFailed(kept: unknown, now: number): FailedNavigation | null {
  const { at, failed } = kept as KeptNavStack;
  return failed && now - at <= NAV_RESUME_MS && /^\/(?!\/)/.test(failed.url) ? failed : null;
}
