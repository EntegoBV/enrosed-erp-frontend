import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { HOST_VERSION, cleanLabel } from './host';
import { stripSide } from './nav-rail';
import { resolveSymbol, workspaceOf } from './host-symbols';
import type {
  HostAction, HostCommand, HostMenuItem, HostNav, HostNavDirection, HostNavRow, HostPage, HostSession, HostStackEntry, HostTheme, HostTitleRow,
  HostWindow,
} from './host';
import { HostBridge } from './host-bridge';
import type { HostBridgeImplementation, HostContribution, HostPageSource } from './host-bridge';
import { NavHistory } from './nav-history-service';
import { navPath } from './nav-history';
import { WorkspaceReturn } from './workspace-return';
import { NAV_GROUPS, NAV_WORKSPACES, navItemActive, navItemIsNew, navItemUrl, navItemVisible } from './nav-items';
import type { NavCountKey, NavItem } from './nav-items';
import { tabMenuFor } from './tab-menu';
import { PHONE_TABS, PHONE_TAB_PAGES, phoneTabForUrl } from './phone-tabs';
import { navDirection, navInfoDirection } from './nav-direction';
import { returnLabel, screenLabel } from './return-label';
import { WorkQueue } from '../api/work-queue';
import { Auth, isPartnerUser } from '../api/auth';
import { api } from '../api/api.config';
import type { CurrentUser } from '../api/models';
import { Theme } from './theme';
import { scrollBehavior } from '../../shared/motion';

/**
 * The heavy half of the bridge to the native host (host-bridge.ts is the
 * facade): composing a page's descriptor from its sources, publishing it
 * once per frame, the host's commands and the shell-level messages. Loaded
 * by the facade through `import()` only inside a host, so none of this and
 * none of what it imports (the symbol tables, the tab menu, the nav items,
 * the theme) reaches the PWA's initial bundle.
 */

interface Owner {
  source: HostPageSource;
  ids: Set<string>;
  page: HostPage | null;
}

const COMMAND_TYPES: readonly HostCommand['type'][] = ['action', 'back', 'open', 'tabRoot', 'lifecycle', 'refresh', 'insets', 'sessionCheck'];
/**
 * The commands a person causes on the native chrome; the page sees no pointer event for them (HostBridge.touchedAt).
 * Not `refresh`: the shell also sends it by itself when the app comes to the front with a stale Home (NativeHub
 * askHomeIfStale), and a pull to refresh is a drag on the page, whose touches the page sees.
 */
const PERSON_COMMANDS: ReadonlySet<HostCommand['type']> = new Set(['action', 'back', 'open', 'tabRoot']);
/** An action that arrives while no page has bound yet waits this long for one. */
const HELD_ACTION_MS = 3000;
/** After a reload with a kept stack the bare page waits this long for the first navigation to end; then it goes out as on a cold start. */
const KEPT_STACK_WAIT_MS = 10_000;
const FALLBACK_MS = 300;
const REFRESH_TIMEOUT_MS = 15000;
/** A sheet that hands over to the next one within this time keeps the native chrome hidden in between (P46). */
const OVERLAY_HANDOVER_MS = 120;
/** `nav` goes out a second after its last change. */
const NAV_DEBOUNCE_MS = 1000;
/**
 * The lists that read `?q=` on open (customer-list, product-list, sales-list, purchase-list, the mail app's Chats):
 * native search hands the typed text over.
 */
const NAV_SEARCH: HostNav['search'] = [
  { label: 'Klanten', url: '/customers?q=' }, { label: 'Producten', url: '/products?q=' },
  { label: 'Verkoop', url: '/sales?q=' }, { label: 'Inkoop', url: '/purchasing?q=' }, { label: 'Mail', url: '/mail?q=' },
];
/** The most rows a submenu carries (the contract's maxItems for `children`). */
const CHILDREN_MAX = 24;

function bellLabel(count: number): string {
  return count === 0 ? 'Meldingen' : count === 1 ? '1 klant wacht' : `${count} klanten wachten`;
}

/** True for the path itself and anything below it, never for a longer sibling (/mailbox). */
function under(path: string, root: string): boolean {
  return path === root || path.startsWith(root + '/');
}

/**
 * The place of the mail app a URL stands in (round 8): the chats (/mail with any query, and /mail/<digits>), Relaties,
 * Opvolgen or Offertes (its old address /mail/pijplijn too); null for anything else. Enrosed Mail draws these places
 * natively, so a person's way from one to another there goes to the app (appLinkFor).
 */
function mailPlace(url: string): string | null {
  const path = navPath(url);
  if (path === '/mail' || /^\/mail\/\d+$/.test(path)) return 'chats';
  if (under(path, '/mail/relaties')) return 'relaties';
  if (under(path, '/mail/opvolgen')) return 'opvolgen';
  if (under(path, '/mail/offertes') || under(path, '/mail/pijplijn')) return 'offertes';
  return null;
}

/**
 * A header's title, or null while Angular has not set it yet. A page's effect (bind) is a root effect, and those run
 * before the views: a header that has just been made still waits for its first render, so its required title has no value
 * and reading it throws (NG0950). That error ended the whole render, and the page stayed empty. The read counts all the
 * same: the effect runs again once the title is set, in the same tick.
 */
function titleOf(source: HostPageSource): string | null {
  try { return source.title(); } catch { return null; }
}

/**
 * The ERP menu as the native host mirrors it (`nav`, plan 3.6): every NAV_GROUPS row this person sees (onlyUser), the
 * workspaces, the phone tabs' pages, symbols resolved as for the bars, the WorkQueue counts and the "nieuw" pills.
 */
function navMessage(user: CurrentUser | null, counts: Readonly<Record<NavCountKey, number>>): HostNav {
  const username = user?.username ?? null;
  const row = (item: NavItem): HostNavRow => {
    const out: HostNavRow = { id: item.id, label: item.label, url: navItemUrl(item),
      symbol: resolveSymbol({ icon: item.icon, label: item.label }) ?? 'circle.dashed' };
    if (item.short) out.short = item.short;
    const count = item.countKey ? counts[item.countKey] : 0;
    if (count > 0) out.count = count;
    if (navItemIsNew(item)) out.isNew = true;
    if (item.tabRoot) out.tabRoot = true;
    return out;
  };
  const nav: HostNav = {
    type: 'nav', user: { name: user?.displayName ?? '' }, tabPages: PHONE_TAB_PAGES,
    groups: NAV_GROUPS.map((group) => ({
      id: group.id, label: group.label, tone: group.tone,
      symbol: resolveSymbol({ icon: group.meerIcon ?? group.icon, label: group.label }) ?? 'circle.dashed',
      rows: group.items.filter((item) => navItemVisible(item, username)).map(row),
    })),
    workspaces: NAV_WORKSPACES.map(row),
    search: NAV_SEARCH,
  };
  if (username) nav.user.username = username;
  return nav;
}

@Injectable({ providedIn: 'root' })
export class HostBridgeImpl implements HostBridgeImplementation {
  private readonly bridge = inject(HostBridge);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly history = inject(NavHistory);
  private readonly injector = inject(Injector);
  private readonly win = this.document.defaultView as (Window & HostWindow) | null;

  private owner: Owner | null = null;
  private pending: HostPage | null = null;
  private frame = 0;
  private lastSent = '';
  private lastCondensed: boolean | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private publishedUrl: string | null = null;
  private navStartUrl: string | null = null;
  /**
   * The URL of the host's last `open` command, and the id of its navigation once that started, until it ended
   * (NavigationEnd, Cancel, Error or Skipped): what the host opens itself is never handed to the other app again.
   */
  private hostOpen: { url: string; id: number } | null = null;
  private refreshFinish: (() => void) | null = null;
  /** The last `session` and `nav` this web view sent (JSON): each goes out again only when it changed. */
  private lastSession = '';
  private lastNav = '';
  /**
   * Actions that arrived before this document's first page had bound: the native bar keeps its buttons while the page
   * loads again (a reload for a newer build), and a tap on one reaches the new document before its first page. Each runs
   * once a page names its id, or is logged after HELD_ACTION_MS. Between two pages of a running document nothing is
   * held: an action for the page that just left must not run on the next one.
   */
  private heldActions: { id: string; at: number }[] = [];
  private everBound = false;
  private readonly createdAt = Date.now();

  /** The URL the router settled on; read by the compose effect so a navigation republishes. */
  private readonly navUrl = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );

  /* ---------------------------------------------------------------- pages */

  bind(source: HostPageSource, destroyRef: DestroyRef): void {
    const owner: Owner = { source, ids: new Set(), page: null };
    const ref = effect(() => {
      const page = this.compose(owner);
      if (page) untracked(() => this.publish(owner, page));
    }, { injector: this.injector });
    destroyRef.onDestroy(() => {
      ref.destroy();
      if (this.owner === owner) {
        this.owner = null;
        /* The next header publishes within a frame; otherwise the bare page says what the URL is. */
        this.scheduleFallback();
      }
    });
  }

  /** The page as its sources say it now; null before the header has its title (titleOf). */
  private compose(owner: Owner): HostPage | null {
    const src = owner.source;
    const url = this.navUrl();
    const input = src.input() ?? null;
    const explicit = input !== null;
    const mirror = explicit ? null : src.mirror?.() ?? null;
    const named = input?.title ?? titleOf(src);
    if (named === null) return null;
    const title = cleanLabel(named) || 'Enrosed';
    const subtitleRaw = input?.subtitle !== undefined ? input.subtitle : src.subtitle?.();
    const subtitle = cleanLabel(subtitleRaw ?? '') || undefined;
    const largeTitle = input?.largeTitle ?? src.largeTitle?.() ?? false;
    const condensed = largeTitle ? src.condensed?.() ?? false : true;
    const titleEditable = input?.titleEditable ?? src.titleEditable?.() ?? false;
    const back = input?.back !== undefined ? input.back ?? undefined : src.back?.() ?? undefined;
    const bell = src.bell?.() ?? null;
    /* The hand-over state, not the count: a sheet that opens the next one keeps the native chrome hidden (P46). */
    const overlay = this.bridge.overlayShown();
    const contribution = this.contributionFor(url);

    const ids = new Set<string>();
    /* `checked` only as a boolean; `children` one level deep (theirs dropped), their ids the page's ids too. */
    const normalise = (action: HostAction, child = false): HostAction => {
      ids.add(action.id);
      const symbol = resolveSymbol(action);
      const out: HostAction = { ...action, label: cleanLabel(action.label) };
      if (symbol) out.symbol = symbol;
      if (!out.badge) delete out.badge;
      if (typeof out.checked !== 'boolean') delete out.checked;
      delete out.children;
      const children = child ? [] : (action.children ?? []).slice(0, CHILDREN_MAX)
        .map((item): HostMenuItem => ('separator' in item ? item : normalise(item, true)));
      if (children.some((item) => !('separator' in item))) out.children = children;
      return out;
    };
    const normaliseMenu = (items: readonly HostMenuItem[]): HostMenuItem[] => items.map((item) => ('separator' in item ? item : normalise(item)));

    let primary = (explicit ? input.primary : mirror?.primary) ?? undefined;
    if (primary) primary = normalise({ prominent: true, ...primary });
    const actions = (explicit ? input.actions ?? [] : mirror?.actions ?? []).map((action) => normalise(action));
    if (bell && !ids.has('bell')) {
      actions.push(normalise({ id: 'bell', label: bellLabel(bell.count), icon: 'bell', badge: bell.count || undefined }));
      /* The header's own bell is no page id: runAction opens it itself. */
      ids.delete('bell');
    }
    const menu = normaliseMenu(explicit ? input.menu ?? [] : mirror?.menu ?? []);
    if (titleEditable && !ids.has('editTitle')) menu.push(normalise({ id: 'editTitle', label: 'Nummer wijzigen', symbol: 'pencil.line' }));
    if (contribution?.menu?.length) {
      if (menu.length) menu.push({ separator: true });
      menu.push(...normaliseMenu(contribution.menu));
    }
    const accessory = (explicit ? input.accessory : mirror?.accessory) ?? undefined;
    /* 'auto': the section's pages; an array: the page's own rows, `nav:<url>` pages or page actions (a chat's Relatiekaart, Koppelen). */
    const rows = input?.titleMenu;
    const titleMenu = rows === 'auto' ? this.autoTitleMenu(url) : rows?.map((row) => {
      const out: HostTitleRow = { ...row, symbol: resolveSymbol({ symbol: row.symbol || undefined, icon: row.icon, label: row.label }) ?? 'circle.dashed' };
      if (!out.count) delete out.count;
      return out;
    });
    for (const row of titleMenu ?? []) ids.add(row.id);
    /* A /mail page that hides the tab bar itself (a chat, a relation card, Instellingen) carries no tabs: the shell of
       round 8 (6bd6f79) reads 'hidden' with mail tabs as the mail tab bar (release M1). A page without its own tabBar
       (the probe) keeps the workspace's tabs, from its first descriptor on (round 8, P10). */
    const hidesTabs = input?.tabBar === 'hidden' && workspaceOf(url) === 'mail';
    const workspaceTabs = hidesTabs ? undefined : input?.workspaceTabs ?? contribution?.workspaceTabs ?? mirror?.workspaceTabs ?? undefined;

    const stack = this.stackFor(url, title);
    owner.ids = ids;
    const page: HostPage = {
      type: 'page', url, title, chrome: input?.chrome ?? true, statusBar: input?.statusBar ?? 'dark', largeTitle, condensed, stack,
      actions, menu, tabBar: input?.tabBar ?? (workspaceTabs ? contribution?.tabBar ?? workspaceOf(url) ?? 'hidden' : 'erp'),
      source: explicit ? 'host' : 'mirror',
    };
    if (subtitle) page.subtitle = subtitle;
    if (titleEditable) page.titleEditable = true;
    if (back) page.back = back;
    if (primary) page.primary = primary;
    if (titleMenu?.length) page.titleMenu = titleMenu;
    if (accessory) page.accessory = normalise({ prominent: accessory.icon === 'plus' || accessory.symbol === 'plus', ...accessory });
    if (workspaceTabs) page.workspaceTabs = workspaceTabs.map((tab) => ({ ...tab, symbol: tab.symbol || resolveSymbol({ icon: tab.icon, label: tab.label }) || 'circle.dashed' }));
    if (input?.guardsBack) page.guardsBack = true;
    if (overlay) page.overlay = true;
    if (input?.refreshable) page.refreshable = true;
    if (input?.tabBar === undefined) (page as HostPage & { probe?: boolean }).probe = true;
    return page;
  }

  /** The section's pages as title-menu rows: the tab bar's long-press list, with the queue's counts. */
  private autoTitleMenu(url: string): HostTitleRow[] | undefined {
    const tab = phoneTabForUrl(url);
    const menu = tabMenuFor(tab, NAV_GROUPS);
    if (!menu) return undefined;
    const work = this.injector.get(WorkQueue);
    return menu.rows.map((row) => {
      const target = navItemUrl(row.item);
      const count = row.item.countKey ? work[row.item.countKey]() : 0;
      const entry: HostTitleRow = {
        id: 'nav:' + target, label: row.label, icon: row.item.icon, symbol: resolveSymbol({ icon: row.item.icon, label: row.label }) ?? 'circle.dashed',
        current: navItemActive(row.item, url) && phoneTabForUrl(target) === tab, url: target,
      };
      if (count) entry.count = count;
      return entry;
    });
  }

  /** The screens below by their own names where they gave one (NavHistory.nameScreen: 'Verkoop › Offerte › ENR-2026-0031'). */
  private stackFor(url: string, title: string): HostStackEntry[] {
    const entries: HostStackEntry[] = this.history.hostStack().map((entry) => ({ url: entry, title: this.history.labelOf(entry) || returnLabel(entry) }));
    const top = entries[entries.length - 1];
    if (!top || top.url !== url) entries.push({ url, title });
    else top.title = title;
    return entries;
  }

  private contributionFor(url: string): HostContribution | null {
    const workspace = workspaceOf(url);
    if (!workspace) return null;
    return this.bridge.contributions().get(workspace) ?? null;
  }

  private publish(owner: Owner, page: HostPage): void {
    this.owner = owner;
    this.everBound = true;
    owner.page = page;
    this.pending = page;
    this.markBar(page);
    this.cancelFallback();
    this.scheduleFlush();
    if (this.heldActions.length) this.runHeldActions(owner);
  }

  /** The held actions this page knows run now, in a microtask of their own (publish runs inside the compose effect). */
  private runHeldActions(owner: Owner): void {
    const now = Date.now();
    /* The header's own bell is no page id (compose takes it out of `ids`): it runs once the header has one. */
    const known = (id: string): boolean => owner.ids.has(id) || (id === 'bell' && !!owner.source.bell?.());
    const due = this.heldActions.filter((held) => now - held.at <= HELD_ACTION_MS && known(held.id));
    if (!due.length) return;
    this.heldActions = this.heldActions.filter((held) => !due.includes(held));
    queueMicrotask(() => { for (const held of due) this.runAction(held.id); });
  }

  private holdAction(id: string): void {
    const held = { id, at: Date.now() };
    this.heldActions.push(held);
    setTimeout(() => {
      if (!this.heldActions.includes(held)) return;
      this.heldActions = this.heldActions.filter((other) => other !== held);
      this.bridge.send({ type: 'log', level: 'warn', text: `action ${id} without a page` });
    }, HELD_ACTION_MS);
  }

  /**
   * What the native bar does on this page, for host.scss: `large` when the web shows the large title (the bar's title
   * comes and goes with it), `inline` when the bar's title is always on, nothing without chrome (the login page). With
   * data-host-strip it sets the top offsets of a strip pose, which then no longer follow the bar's title.
   */
  private markBar(page: HostPage): void {
    const root = this.document.documentElement;
    if (page.chrome) root.setAttribute('data-host-bar', page.largeTitle ? 'large' : 'inline');
    else root.removeAttribute('data-host-bar');
  }

  private scheduleFlush(): void {
    const view = this.win;
    if (!view) return;
    view.cancelAnimationFrame(this.frame);
    this.frame = view.requestAnimationFrame(() => this.flush());
  }

  /** One post per frame, only when something changed; the tab-bar probe reads the DOM as it is now. */
  private flush(): void {
    const page = this.pending;
    if (!page) return;
    this.pending = null;
    const url = this.router.url;
    const out: HostPage & { probe?: boolean } = { ...page, url };
    if (out.probe) {
      delete out.probe;
      const probe = this.probeTabBar();
      if (probe === 'erp') out.tabBar = 'erp';
      else if (out.workspaceTabs) out.tabBar = this.contributionFor(url)?.tabBar ?? workspaceOf(url) ?? 'hidden';
      else out.tabBar = 'hidden';
    }
    if (out.stack[out.stack.length - 1]?.url !== url) out.stack = this.stackFor(url, out.title);
    const json = JSON.stringify(out);
    this.publishedUrl = url;
    if (json === this.lastSent) return;
    this.lastSent = json;
    this.bridge.send(out);
    if (this.lastCondensed !== out.condensed) {
      this.lastCondensed = out.condensed;
      this.bridge.send({ type: 'scroll', condensed: out.condensed });
    }
  }

  /** The ERP tab bar as the existing CSS decides it: hidden by the editors, the catalogue studio, the PO dock and the workspace pages. */
  private probeTabBar(): 'erp' | 'hidden' {
    const bar = this.document.querySelector('.tabbar');
    if (!bar || !this.win) return 'hidden';
    return this.win.getComputedStyle(bar).display === 'none' ? 'hidden' : 'erp';
  }

  private scheduleFallback(): void {
    this.cancelFallback();
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      /* After a reload of our own NavHistory's kept stack has the reloaded screen on top while router.url still reads '/':
         a bare page for '/' would go out one deeper and the shell would push a screen that does not exist. A cold start
         has no kept stack and is unchanged. */
      if (this.history.kept && !this.router.navigated && Date.now() - this.createdAt < KEPT_STACK_WAIT_MS) { this.scheduleFallback(); return; }
      const url = this.router.url;
      if (this.owner && this.publishedUrl === url) return;
      const title = screenLabel(url) || returnLabel(url) || 'Enrosed';
      const contribution = this.contributionFor(url);
      const page: HostPage & { probe?: boolean } = {
        type: 'page', url, title, chrome: true, statusBar: 'dark', largeTitle: false, condensed: true, stack: this.stackFor(url, title),
        actions: [], menu: contribution?.menu ? [...contribution.menu] : [], tabBar: 'hidden', source: 'mirror', probe: true,
      };
      if (contribution?.workspaceTabs) page.workspaceTabs = contribution.workspaceTabs;
      this.pending = page;
      this.markBar(page);
      this.flush();
    }, FALLBACK_MS);
  }

  private cancelFallback(): void {
    if (this.fallbackTimer !== null) clearTimeout(this.fallbackTimer);
    this.fallbackTimer = null;
  }

  /* ------------------------------------------------------------- commands */

  private dispatch(command: HostCommand): void {
    if (PERSON_COMMANDS.has(command.type)) this.bridge.touchedAt = Date.now();
    switch (command.type) {
      case 'action': this.runAction(command.id); break;
      case 'back': this.history.popScreens(command.count ?? 1, () => this.webBack()); break;
      case 'open': {
        const nav: HostNavDirection = command.nav ?? 'push';
        /* NavigationStart carries the URL as the router serialises it. */
        this.hostOpen = { url: this.router.serializeUrl(this.router.parseUrl(command.url)), id: 0 };
        void this.router.navigateByUrl(command.url, { info: { nav }, replaceUrl: nav === 'replace' || nav === 'tab' });
        break;
      }
      case 'tabRoot': this.win?.scrollTo({ top: 0, behavior: scrollBehavior() }); break;
      case 'lifecycle':
        if (command.state === 'active') void this.injector.get(WorkQueue).refresh();
        if (command.state === 'active' || command.state === 'background') this.bridge.noteLifecycle(command.state);
        break;
      case 'refresh': this.runRefresh(); break;
      case 'insets': {
        const { top, right, bottom, left } = command;
        this.bridge.insets.set({ top, right, bottom, left });
        const root = this.document.documentElement;
        const style = root.style;
        style.setProperty('--host-safe-t', `${top}px`);
        style.setProperty('--host-safe-r', `${right}px`);
        style.setProperty('--host-safe-b', `${bottom}px`);
        style.setProperty('--host-safe-l', `${left}px`);
        /* The window's insets, so the shell's own BarLayout thresholds: a Duo pose with the bars in the side strip. */
        root.toggleAttribute('data-host-strip', stripSide({ top, right, bottom, left }) !== null);
        break;
      }
      case 'sessionCheck': this.injector.get(Auth).recheckSession(); break;
      default: this.bridge.send({ type: 'log', level: 'warn', text: `unknown command ${(command as { type?: string }).type}` });
    }
  }

  private runAction(id: string): void {
    const owner = this.owner;
    if (id === 'editTitle' && owner?.source.onTitle) { void this.editTitle(owner); return; }
    /* The reserved pull-to-refresh id, unless the page declared a `refresh` action or menu row of its own (Kosten & bank's Vernieuwen). */
    if (id === 'refresh' && !owner?.ids.has(id)) { this.runRefresh(); return; }
    if (owner?.source.mirror?.()?.click(id)) return;
    if (id.startsWith('nav:')) { void this.router.navigateByUrl(id.slice(4), { info: { nav: 'push' } }); return; }
    if (id.startsWith('ext:')) { this.bridge.send({ type: 'openExternal', url: id.slice(4) }); return; }
    if (id === 'workspaceBack') { this.leaveTo(this.injector.get(WorkspaceReturn).phoneUrl()); return; }
    if (owner?.ids.has(id)) { owner.source.onAction({ id, finish: () => undefined }); return; }
    for (const contribution of this.bridge.contributions().values()) if (contribution.action?.(id)) return;
    if (id === 'bell' && owner?.source.bell) { owner.source.bell()?.open(); return; }
    if (owner) owner.source.onAction({ id, finish: () => undefined });
    else if (!this.everBound) this.holdAction(id);
    else this.bridge.send({ type: 'log', level: 'warn', text: `action ${id} without a page` });
  }

  /**
   * A native back with nothing below in history: a page whose back control
   * names a url leaves without growing the stack; otherwise the page's own
   * control runs (a folder up, a document's section).
   */
  private webBack(): void {
    const url = this.owner?.page?.back?.url;
    if (url) this.leaveTo(url);
    else this.owner?.source.onBack();
  }

  /**
   * Leaves for `url` the way the native stack expects: history back when
   * that screen lies below (hostStack and screensBelow collapse the same
   * screens), else a replace, so the depth never grows. A forward
   * navigation here would push the origin on top of the workspace in the
   * shell's NavigationStack.
   */
  private leaveTo(url: string): void {
    const screens = this.history.hostStack();
    const at = screens.slice(0, -1).map(navPath).lastIndexOf(navPath(url));
    if (at >= 0) { this.history.popScreens(screens.length - 1 - at, () => undefined); return; }
    void this.router.navigateByUrl(url, { info: { nav: 'pop' }, replaceUrl: true });
  }

  /**
   * Round 8's hand-offs between Enrosed and Enrosed Mail (contract openExternal): the app link a navigation goes to
   * instead, or null to navigate here as always. Only a navigation a person started (imperative, never the first one
   * of the document, never the host's own `open`: the caller leaves those out), never from or to /login:
   * - in Enrosed Mail ('mail'), a route outside /mail opens Enrosed; a /mail route of another place than the page's
   *   own opens Enrosed Mail there (it draws the places natively), but a relation card and /mail/instellingen open here;
   * - in Enrosed with Enrosed Mail installed (mailApp), the way into /mail from outside it opens Enrosed Mail.
   */
  private appLinkFor(event: NavigationStart, from: string): string | null {
    if (event.navigationTrigger !== 'imperative' || !this.router.navigated) return null;
    const to = event.url;
    const path = navPath(to);
    if (navPath(from) === '/login' || path === '/login') return null;
    if (this.bridge.app === 'mail') {
      if (!under(path, '/mail')) return 'enrosed://app' + to;
      if (/^\/mail\/relaties\/[^/]+\/[^/]+$/.test(path) || under(path, '/mail/instellingen')) return null;
      return mailPlace(to) !== mailPlace(from) ? 'enrosedmail://app' + to : null;
    }
    return this.bridge.mailApp && under(path, '/mail') && !under(navPath(from), '/mail') ? 'enrosedmail://app' + to : null;
  }

  /** Pull to refresh: the page's own refresh when it declares one, else the work queue; `refreshDone` either way. */
  private runRefresh(): void {
    const owner = this.owner;
    this.finishRefresh();
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      this.refreshFinish = null;
      this.bridge.send({ type: 'refreshDone' });
    };
    this.refreshFinish = finish;
    const timer = setTimeout(finish, REFRESH_TIMEOUT_MS);
    const settle = (work?: Promise<unknown> | void): void => {
      void Promise.resolve(work).catch(() => undefined).then(() => { clearTimeout(timer); finish(); });
    };
    if (owner?.page?.refreshable) owner.source.onAction({ id: 'refresh', finish: settle });
    else settle(this.injector.get(WorkQueue).refresh(true));
  }

  private finishRefresh(): void {
    this.refreshFinish?.();
  }

  private async editTitle(owner: Owner): Promise<void> {
    const current = owner.page?.title ?? '';
    const value = await this.bridge.prompt({ title: 'Nummer wijzigen', value: current, confirm: 'Opslaan' }).catch(() => null);
    const next = (value ?? '').trim();
    if (next && next !== current) owner.source.onTitle?.(next);
  }

  /* ------------------------------------------------------------- the shell */

  /**
   * Registers the command handlers with the host script, tells it the web
   * is ready and starts the shell-level messages (ready, auth, badges,
   * theme, nav.willChange). The facade calls it once, in host mode only.
   */
  start(): void {
    if (!this.win) return;
    const win = this.win;
    const receive = (json: string | object): void => {
      try {
        const command = (typeof json === 'string' ? JSON.parse(json) : json) as HostCommand;
        if (command && typeof command === 'object' && typeof command.type === 'string') this.dispatch(command);
      } catch (failure) {
        this.bridge.send({ type: 'log', level: 'error', text: `bad command: ${failure instanceof Error ? failure.message : String(failure)}` });
      }
    };
    const global = win.enrosedHost;
    if (global && typeof global.on === 'function') {
      for (const type of COMMAND_TYPES) global.on(type, receive);
    } else if (global) {
      global.receive = receive;
    } else {
      win.enrosedHost = { version: HOST_VERSION, platform: 'ios', device: this.bridge.device ?? 'phone', receive };
    }
    global?.ready?.();

    /* `overlay` (P46): open as soon as a sheet is, closed only OVERLAY_HANDOVER_MS after the last one went, and a sheet
       that opens meanwhile takes the close back unsent. '+' → Sjabloon or '…' → Herinner mij used to send true, false,
       true a millisecond apart, and the shell showed its strip items, title and tab bar for a frame in between. */
    let closing: ReturnType<typeof setTimeout> | undefined;
    const tell = (open: boolean): void => {
      clearTimeout(closing);
      this.bridge.overlayShown.set(open);
      this.bridge.send({ type: 'overlay', open });
    };
    /** The navigation under way to another screen (its id), for the overlay's close at its end. */
    let leaving = 0;

    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        const from = this.router.url;
        const open = this.hostOpen;
        if (open && !open.id && open.url === event.url) open.id = event.id;
        /* First: a person's way to the other app's part goes there as an app link, and this navigation never happens. */
        const link = open?.id === event.id ? null : this.appLinkFor(event, from);
        if (link) {
          this.bridge.send({ type: 'openExternal', url: link });
          /* Aborted (NavigationCancel, code Aborted) a microtask later, before it recognises anything: every listener has
             seen this NavigationStart first. navStartUrl stays as it is, so our cancel branch stays silent; no nav.willChange. */
          const navigation = this.router.currentNavigation();
          queueMicrotask(() => navigation?.abort());
          return;
        }
        this.navStartUrl = event.url;
        const extras = this.router.currentNavigation()?.extras;
        const named = navInfoDirection(extras?.info);
        /* One screen for the native stack: the sections of /analyses, a joined split (NavHistory.join). */
        const sameScreen = this.history.screenOf(from) === this.history.screenOf(event.url);
        leaving = sameScreen ? 0 : event.id;
        let direction: HostNavDirection;
        if (event.navigationTrigger === 'popstate') direction = 'pop';
        else if ((extras?.info as { nav?: string } | undefined)?.nav === 'replace') direction = 'replace';
        else if (extras?.replaceUrl || extras?.skipLocationChange) direction = named === 'tab' ? 'tab' : 'replace';
        else {
          const computed = named ?? navDirection(from, event.url, event.navigationTrigger ?? 'imperative', extras?.info, PHONE_TABS);
          /* One web view per native tab (design §2.4.5): the web's tab rule does not apply, and a new history entry
             that shows another screen grows the stack, so the shell pushes and needs its snapshot first. */
          if (computed === 'tab' || (computed === 'none' && !sameScreen)) direction = 'push';
          else direction = computed === 'none' ? 'replace' : computed;
        }
        /* A step inside one screen never grows or shrinks the native stack: a tap in the mail split on the open Duo. */
        if (sameScreen && (direction === 'push' || direction === 'pop')) direction = 'replace';
        this.bridge.send({ type: 'nav.willChange', direction, to: event.url });
        return;
      }
      /* The host's own navigation ended (a skip to the URL already open brings no NavigationStart, only its URL). */
      const open = this.hostOpen;
      if (open && (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError || event instanceof NavigationSkipped)
          && (open.id ? open.id === event.id : event instanceof NavigationSkipped && event.url === open.url)) {
        this.hostOpen = null;
      }
      if (event instanceof NavigationEnd) {
        /* A redirect settled elsewhere: the host's latest URL must be the one the page will carry. */
        if (this.navStartUrl !== null && event.urlAfterRedirects !== this.navStartUrl) {
          this.bridge.send({ type: 'nav.willChange', direction: 'replace', to: event.urlAfterRedirects });
        }
        this.navStartUrl = null;
        /* A sheet's row took the person to another screen (the bell's row, an Analyses drill row, the type picker), and
           no sheet is open there: its chrome comes at once, as before P46, not bare for OVERLAY_HANDOVER_MS (the shell
           hides the chrome of every screen of the tab while `overlay` is on). The hand-over wait stays for one screen. */
        if (event.id === leaving && !this.bridge.overlays() && this.bridge.overlayShown()) tell(false);
        this.scheduleFallback();
      } else if (event instanceof NavigationError || event instanceof NavigationSkipped || (event instanceof NavigationCancel
          && event.code !== NavigationCancellationCode.Redirect
          && event.code !== NavigationCancellationCode.SupersededByNewNavigation)) {
        /* The navigation never happened (a guard refused it, the leave question answered Annuleren; or a later one to the
           URL the router is already on took its place while its chunk was loading): the shell's latest URL comes back to the
           page it still shows, and that page goes out again, since the shell dropped what arrived in between as stale. A
           redirect or a superseding navigation needs nothing here when it brings its own NavigationStart; one to the current
           URL brings none, only this NavigationSkipped. A skip with nothing pending (a refused back's way forward) changes nothing. */
        if (this.navStartUrl === null) return;
        this.navStartUrl = null;
        this.bridge.send({ type: 'nav.willChange', direction: 'replace', to: this.router.url });
        this.lastSent = '';
        if (this.owner?.page) { this.pending = this.owner.page; this.scheduleFlush(); } else this.scheduleFallback();
      }
    });

    /* The count drives `overlay` (tell, above). The close checks the count again when it fires: this effect runs a tick
       after the count changes, so a sheet opened in the last moments of the wait may not have taken the close back yet. */
    const sheetOpen = computed(() => this.bridge.overlays() > 0);
    effect(() => {
      const open = sheetOpen();
      untracked(() => {
        clearTimeout(closing);
        const shown = this.bridge.overlayShown();
        if (open && !shown) tell(true);
        else if (!open && shown) closing = setTimeout(() => { if (!this.bridge.overlays()) tell(false); }, OVERLAY_HANDOVER_MS);
      });
    }, { injector: this.injector });

    const auth = this.injector.get(Auth);
    const work = this.injector.get(WorkQueue);
    const theme = this.injector.get(Theme);
    effect(() => { this.bridge.send({ type: 'auth', loggedIn: auth.isLoggedIn() }); }, { injector: this.injector });
    /* The login for the native glances (plan 3.2): at boot and after every sign-in, a signed session token only. */
    effect(() => {
      const header = auth.header();
      const user = auth.user();
      untracked(() => this.sendSession(auth, header, user));
    }, { injector: this.injector });
    /* nav and badges carry this web view's own queue counts: neither goes out before that queue answered once, asked
       while signed in (a refresh shares the bell's fetch or reuses a fresh one). A new web view's queue starts empty, and
       its zero counts would blank the menu's counts, the tab badges and the bell's level until it answered. */
    const queueAnswered = signal(false);
    let queueAsked = false;
    const askQueue = (): void => {
      if (queueAsked) return;
      queueAsked = true;
      untracked(() => void work.refresh().finally(() => queueAnswered.set(true)));
    };
    /* The menu for the native search, sidebar and router (plan 3.6): after ready, then on every change, a second later. */
    effect((onCleanup) => {
      /* The staff menu only: the partner portal is not offered in the app, a partner session gets no nav. */
      const user = auth.isLoggedIn() && !auth.isPartner() ? auth.user() : null;
      const counts = { actionCount: work.actionCount(), revisionCount: work.revisionCount(), loginRequestCount: work.loginRequestCount(),
        partnerSalesOpen: work.partnerSalesOpen(), inboxOpen: work.inboxOpen() };
      if (!user) { this.lastNav = ''; return; }
      if (!queueAnswered()) { askQueue(); return; }
      const timer = setTimeout(() => {
        const nav = navMessage(user, counts);
        const json = JSON.stringify(nav);
        if (json === this.lastNav) return;
        this.lastNav = json;
        this.bridge.send(nav);
      }, NAV_DEBOUNCE_MS);
      onCleanup(() => clearTimeout(timer));
    }, { injector: this.injector });
    effect(() => {
      if (!queueAnswered()) { if (auth.isLoggedIn()) askQueue(); return; }
      const sales = work.actionCount();
      /* Behind the Meer tab: the login requests and, on the phone, the Inbox. */
      const more = work.loginRequestCount() + work.inboxOpen();
      this.bridge.send({ type: 'badges', sales, more, bell: sales });
    }, { injector: this.injector });
    effect(() => {
      theme.current();
      theme.dark();
      /* The palette class lands in Theme's own effect: read the colours a tick later. */
      queueMicrotask(() => this.bridge.send({ type: 'theme', ...this.themeColours() }));
    }, { injector: this.injector });

    this.bridge.send({
      type: 'ready', hostVersion: HOST_VERSION, app: this.buildId(), loggedIn: auth.isLoggedIn(), theme: this.themeColours(),
      url: `${win.location.pathname}${win.location.search}`,
    });
    this.scheduleFallback();
  }

  /**
   * `session` (plan 3.2): the stored credential as it is, for a signed session token only (a legacy username:password
   * never crosses; auth.ts exchanges it on start and this runs again). Once per change: at boot, after a sign-in, after
   * another web view's sign-in reached this one (sessionCheck). Never logged here.
   */
  private sendSession(auth: Auth, header: string | null, user: CurrentUser | null): void {
    const prefix = 'Basic ';
    if (!header) { this.lastSession = ''; return; }
    const expiresAt = auth.sessionExpiresAt();
    if (!header.startsWith(prefix) || !user?.username || auth.credentialKind() !== 'session-v1' || !expiresAt) return;
    /* The native glances call staff endpoints: a partner session never goes to the keychain. */
    if (isPartnerUser(user)) return;
    const session: HostSession = {
      type: 'session', kind: 'session-v1', username: user.username, credential: header.slice(prefix.length), expiresAt, apiBase: api(''),
    };
    if (user.displayName) session.displayName = user.displayName;
    const json = JSON.stringify(session);
    if (json === this.lastSession) return;
    this.lastSession = json;
    this.bridge.send(session);
  }

  private themeColours(): HostTheme {
    const style = this.win?.getComputedStyle(this.document.documentElement);
    const read = (name: string, fallback: string): string => (style?.getPropertyValue(name).trim() || fallback);
    return { accent: read('--brand', '#600d2e'), accentDark: read('--brand-deep', '#3e071e'), background: read('--ios-bg', '#f6f4f6') };
  }

  /** The main script's file name: production builds hash it, so it names the build. */
  private buildId(): string {
    const src = this.document.querySelector<HTMLScriptElement>('script[src*="main"]')?.getAttribute('src') ?? '';
    return src.split('/').pop() || 'dev';
  }
}
