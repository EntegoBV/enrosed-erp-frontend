/**
 * The native host (enrosed-erp-ios, 2026-10-29): the ERP runs inside a
 * WKWebView whose SwiftUI shell draws the tab bar, the navigation bar and
 * the toolbar items (on an iPhone Duo in the side strip). The web publishes
 * what every screen needs in its chrome (a page descriptor) and the shell
 * renders it; the shell sends back action ids, back pops, URLs to open.
 *
 * This file is the pure half: detection, the contract's types and the raw
 * transport. No Angular, no DOM beyond what a function is handed. The
 * contract itself is tools/host-contract.json (kept in both repos);
 * `core/platform/host-bridge.ts` is the injectable half (a facade the PWA
 * carries), `host-bridge-impl.ts` and `host-symbols.ts` (the SF Symbol
 * tables) the lazy chunk it loads inside a host.
 *
 * Detection: `window.enrosedHost` (a WKUserScript at document start, so it
 * is there before Angular boots) or the user-agent suffix
 * `EnrosedHost/1 (iOS; duo|phone)`. Without either nothing here does
 * anything and the PWA is untouched: every host style lives under
 * `:root[data-host]` (styles/host.scss) and every message behind
 * `HostBridge.present`.
 */

export const HOST_VERSION = 1;

export type HostDevice = 'duo' | 'phone';

export interface HostInfo {
  version: number;
  platform: 'ios';
  device: HostDevice;
  /** Round 8: the native app around the page, Enrosed ('erp') or Enrosed Mail ('mail'). */
  app: 'erp' | 'mail';
  /** 'detail': Enrosed Mail's one detail web view of its chat split (the chat, the picker, a card, the settings alone). */
  role: 'main' | 'detail';
  /** Enrosed only: Enrosed Mail is installed, so a person's way into /mail opens that app. */
  mailApp: boolean;
}

/** What the host's document-start script defines on `window`. */
export interface EnrosedHostGlobal {
  version?: number;
  platform?: string;
  device?: string;
  /** Round 8, each optional: a missing or unknown value is the default (erp, main, false). */
  app?: string;
  role?: string;
  mailApp?: boolean;
  /** Native → web: a command, as a JSON string or an object. */
  receive?: (json: string | object) => void;
  /** Registers the web's handler for one command type. */
  on?: (type: string, handler: (command: HostCommand) => void) => void;
  /** The web has registered its handlers: queued commands may be replayed. */
  ready?: () => void;
}

interface WebKitHandlers {
  enrosed?: { postMessage(message: string): void };
  enrosedAsk?: { postMessage(message: string): Promise<unknown> };
}

export interface HostWindow {
  enrosedHost?: EnrosedHostGlobal;
  webkit?: { messageHandlers?: WebKitHandlers };
  navigator?: { userAgent?: string };
}

const UA_SUFFIX = /EnrosedHost\/(\d+)(?:\s*\(iOS;\s*(duo|phone)\))?/;

/**
 * The host behind this window, or null for a browser (the PWA). The user agent alone (no script yet) names no app:
 * it is Enrosed's main web view without Enrosed Mail (erp, main, false).
 */
export function detectHost(win: HostWindow | null | undefined, userAgent?: string | null): HostInfo | null {
  const global = win?.enrosedHost;
  if (global && typeof global === 'object') return hostInfo(typeof global.version === 'number' ? global.version : HOST_VERSION, global.device, global);
  const ua = userAgent ?? win?.navigator?.userAgent ?? '';
  const match = UA_SUFFIX.exec(ua);
  return match ? hostInfo(Number(match[1]) || HOST_VERSION, match[2]) : null;
}

/** The host's facts with their defaults: a missing or unknown value is a phone, Enrosed, the main web view, no Enrosed Mail. */
function hostInfo(version: number, device: string | undefined, global?: EnrosedHostGlobal): HostInfo {
  return {
    version, platform: 'ios', device: device === 'duo' ? 'duo' : 'phone', app: global?.app === 'mail' ? 'mail' : 'erp',
    role: global?.role === 'detail' ? 'detail' : 'main', mailApp: global?.mailApp === true,
  };
}

/**
 * Marks the document for the host styles: `<html data-host="ios"
 * data-host-device="duo" data-host-app="erp|mail">`, plus
 * `data-host-role="detail"` in Enrosed Mail's detail web view only. Runs
 * first in App's constructor, before the nav rail and the Duo status bar,
 * which host mode skips. Idempotent.
 */
export function installHost(doc: Document): HostInfo | null {
  const root = doc.documentElement;
  const info = detectHost(doc.defaultView as unknown as HostWindow | null, doc.defaultView?.navigator.userAgent);
  if (!info) return null;
  if (root.dataset['host'] !== info.platform) root.dataset['host'] = info.platform;
  if (root.dataset['hostDevice'] !== info.device) root.dataset['hostDevice'] = info.device;
  root.dataset['hostApp'] = info.app;
  if (info.role === 'detail') root.dataset['hostRole'] = 'detail';
  else delete root.dataset['hostRole'];
  installHostStyles(doc);
  return info;
}

/** The id of the host-only stylesheet's link (installHostStyles). */
export const HOST_STYLES_ID = 'enrosed-host-styles';

/**
 * Round 5's host-only stylesheet (styles/host-r5.scss: the wide landscape canvas of the unfolded iPhone Duo, glass and
 * motion, the folded screen). A global style bundle of its own that the build does not inject (angular.json,
 * `inject: false`, bundle `host-r5`, unhashed), so the PWA and the desk never download it and the initial bundle stays
 * under its 1 MB budget; the page links it the moment it knows it runs inside the app, after styles.css as before. Vercel
 * serves unhashed files with max-age=0, must-revalidate, so a new build's file is fetched again.
 */
export function installHostStyles(doc: Document): void {
  if (doc.getElementById(HOST_STYLES_ID)) return;
  const link = doc.createElement('link');
  link.id = HOST_STYLES_ID;
  link.rel = 'stylesheet';
  link.href = 'host-r5.css';
  doc.head.appendChild(link);
}

/** True once installHost marked this document (readable without the bridge, e.g. by saveBlob). */
export function hostInstalled(doc: Document | null | undefined): boolean {
  return !!doc?.documentElement.dataset['host'];
}

/* ---------------------------------------------------------------- contract */

export type HostTabBar = 'erp' | 'hidden' | 'costs' | 'files' | 'website' | 'mail';
export type HostStatusBar = 'dark' | 'light';
export type HostHaptic = 'selection' | 'light' | 'medium' | 'success' | 'warning' | 'error';
export type HostNavDirection = 'push' | 'pop' | 'replace' | 'tab';

/**
 * One toolbar or menu item. `icon` is an icon.ts name, `symbol` the SF Symbol (HOST_SYMBOLS resolves one from the other).
 * Round 8: `checked` draws a menu row as a choice (ticked or not); `children` makes the item open a menu of those rows,
 * one level deep. The host sends the chosen child's id; a host that draws no children sends the parent's own id, and
 * the page then opens its own sheet with the same rows.
 */
export interface HostAction {
  id: string;
  label: string;
  symbol?: string;
  icon?: string;
  prominent?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  badge?: number;
  checked?: boolean;
  children?: HostMenuItem[];
}

export type HostMenuItem = HostAction | { separator: true };

/**
 * A row of the title menu (the section's pages, as the tab bar's long press lists them). `nav:<url>` rows open that
 * page; since round 8 any other id is a page action with url '' (a chat's Relatiekaart or Koppelen).
 */
export interface HostTitleRow {
  id: string;
  label: string;
  symbol: string;
  icon?: string;
  count?: number;
  current: boolean;
  url: string;
}

/** A tab of a workspace's own tab set (Kosten & bank, Documenten & media, Website, the mail app inside Enrosed). */
export interface HostTab {
  id: string;
  label: string;
  symbol: string;
  icon?: string;
  badge?: number;
  warn?: boolean;
  active: boolean;
  url: string;
}

export interface HostStackEntry {
  url: string;
  title: string;
}

export interface HostBack {
  label: string;
  url: string;
}

/** The page descriptor: everything the shell draws for the screen on view. */
export interface HostPage {
  type: 'page';
  url: string;
  title: string;
  subtitle?: string;
  chrome: boolean;
  statusBar: HostStatusBar;
  largeTitle: boolean;
  condensed: boolean;
  titleEditable?: boolean;
  back?: HostBack;
  stack: HostStackEntry[];
  primary?: HostAction;
  actions: HostAction[];
  menu: HostMenuItem[];
  titleMenu?: HostTitleRow[];
  accessory?: HostAction;
  tabBar: HostTabBar;
  workspaceTabs?: HostTab[];
  guardsBack?: boolean;
  overlay?: boolean;
  refreshable?: boolean;
  source: 'host' | 'mirror';
}

export interface HostTheme {
  accent: string;
  accentDark: string;
  background: string;
}

/**
 * `session` (round 4): the stored login for the native glances (widgets, Siri, the Live Activity). HostBridgeImpl
 * sends it inside a host only, and only for a signed session token (kind session-v1, never a legacy password
 * credential); native takes it only from the main frame of the web origin and keeps it in the keychain.
 */
export interface HostSession {
  type: 'session';
  kind: 'session-v1';
  username: string;
  displayName?: string;
  /** localStorage enrosed.auth as stored: base64(username:token), sent verbatim after 'Basic '. */
  credential: string;
  /** ISO instant, localStorage enrosed.auth.expiresAt. */
  expiresAt: string;
  /** The build's API_BASE (native allowlists it). */
  apiBase: string;
}

/** A Te doen row of the `today` snapshot. */
export interface HostTodayTask {
  key: string;
  tier: 'nu' | 'vandaag' | 'ooknog';
  title: string;
  context?: string;
  chip?: { label: string; tone?: string };
  eur?: number;
  /** A router url; absent for the bell and planner targets. */
  url?: string;
}

/** `today` (round 4): what the Home computed, for the Vandaag widget (features/dashboard/home-today.ts, at most 8 KB). */
export interface HostToday {
  type: 'today';
  /** ISO instant the Home loaded these figures. */
  at: string;
  /** The Home's day YYYY-MM-DD (the phone's calendar; day 0 of cash.spark). Native judges "van gisteren" by `at`. */
  day: string;
  complete: boolean;
  /** The web's own words for the sources that failed. */
  missing: string[];
  cash?: {
    state: 'loading' | 'computing' | 'ready' | 'partial' | 'no-bank' | 'no-reading';
    startEur?: number;
    lowest?: { day: string; eur: number; warn: boolean };
    tight?: { from: string; to: string; lowestEur: number };
    /** At most 30 daily balances from today. */
    spark?: number[];
    url?: string;
  };
  /** Kosten & bank's "Nu te betalen" (HomeData.payNowEur): open costs dated today or earlier plus the container terms due now. */
  payNowEur?: number;
  tasks: { count: number; nu: number; top: HostTodayTask[] };
  waiting: { count: number };
  tica?: { todayEur?: number; todayPieces?: number };
  /** The rest of today's agenda; kind is EVENT, TASK, CONTAINER or MONEY. */
  agenda?: { time?: string; title: string; kind?: string; url?: string }[];
  arrivals?: { orderId: number; name: string; day: string; late?: boolean }[];
}

/** A page of the ERP menu in `nav`. */
export interface HostNavRow {
  id: string;
  label: string;
  short?: string;
  url: string;
  symbol: string;
  count?: number;
  isNew?: boolean;
  tabRoot?: boolean;
}

/** `nav` (round 4): the ERP menu for the native search, sidebar and router, as the web shows it to this person. */
export interface HostNav {
  type: 'nav';
  user: { name: string; username?: string };
  tabPages: Readonly<Record<string, readonly string[]>>;
  groups: { id: string; label: string; symbol: string; tone?: string; rows: HostNavRow[] }[];
  workspaces: HostNavRow[];
  /** The lists that read ?q=: native appends the typed text to `url`. */
  search: { label: string; url: string }[];
}

export type HostMessage =
  | { type: 'ready'; hostVersion: number; app: string; loggedIn: boolean; theme: HostTheme; url: string }
  | { type: 'auth'; loggedIn: boolean }
  | ({ type: 'theme' } & HostTheme)
  | { type: 'badges'; sales: number; more: number; bell: number }
  | { type: 'nav.willChange'; direction: HostNavDirection; to: string }
  | HostPage
  | { type: 'scroll'; condensed: boolean }
  | { type: 'overlay'; open: boolean }
  | { type: 'haptic'; kind: HostHaptic }
  | { type: 'file'; name: string; mime: string; base64: string }
  | { type: 'share'; title: string; url?: string; text?: string }
  | { type: 'openExternal'; url: string }
  | { type: 'refreshDone' }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; text: string }
  | HostSession
  | HostToday
  | HostNav;

/** Questions the web asks and waits for (the `enrosedAsk` handler replies). */
export type HostAsk =
  | { type: 'confirm'; title: string; message?: string; confirm: string; cancel: string; destructive?: boolean; secondary?: string }
  | { type: 'prompt'; title: string; message?: string; value: string; placeholder?: string; confirm: string; cancel: string };

export interface HostConfirmReply { ok: boolean; secondary?: boolean }
export interface HostPromptReply { value: string | null }

export type HostCommand =
  | { type: 'action'; id: string }
  | { type: 'back'; count?: number }
  | { type: 'open'; url: string; nav?: HostNavDirection }
  | { type: 'tabRoot' }
  | { type: 'lifecycle'; state: 'active' | 'background' }
  | { type: 'refresh' }
  | { type: 'insets'; top: number; right: number; bottom: number; left: number }
  | { type: 'sessionCheck' };

/* --------------------------------------------------------------- transport */

/** Posts a fire-and-forget message; false when no host handler is there. */
export function postHostMessage(win: HostWindow | null | undefined, message: HostMessage): boolean {
  const handler = win?.webkit?.messageHandlers?.enrosed;
  if (!handler) return false;
  try {
    handler.postMessage(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

/** Asks the host and resolves with its reply; rejects when there is no ask handler. */
export function askHost(win: HostWindow | null | undefined, question: HostAsk): Promise<unknown> {
  const handler = win?.webkit?.messageHandlers?.enrosedAsk;
  if (!handler) return Promise.reject(new Error('no host ask handler'));
  try {
    return Promise.resolve(handler.postMessage(JSON.stringify(question)));
  } catch (failure) {
    return Promise.reject(failure);
  }
}

/** The largest blob that travels as base64 over the bridge; bigger ones take the WKDownload path. */
export const HOST_FILE_MAX_BYTES = 20 * 1024 * 1024;

/**
 * Hands a blob to the host as `file {name, mime, base64}`. Returns true when
 * the host takes it (the caller then skips its anchor download); false in
 * a browser, without a handler, or for a blob over the limit.
 */
export function postHostFile(win: HostWindow | null | undefined, doc: Document | null | undefined, blob: Blob, name: string): boolean {
  if (!hostInstalled(doc) || !win?.webkit?.messageHandlers?.enrosed || blob.size > HOST_FILE_MAX_BYTES) return false;
  const reader = new FileReader();
  reader.onload = () => {
    const result = typeof reader.result === 'string' ? reader.result : '';
    const base64 = result.slice(result.indexOf(',') + 1);
    postHostMessage(win, { type: 'file', name, mime: blob.type || 'application/octet-stream', base64 });
  };
  reader.readAsDataURL(blob);
  return true;
}

/* ------------------------------------------------------------------ labels */

/** A label without a trailing ellipsis (no label ends in "…") or a leading '+', collapsed and trimmed; a question mark stays. */
export function cleanLabel(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').replace(/^\+\s*/, '').replace(/(…|\.\.\.)\s*$/, '').trim();
}
