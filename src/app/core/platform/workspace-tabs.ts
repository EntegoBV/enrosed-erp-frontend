import { DOCUMENT, Location } from '@angular/common';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import {
  ActivatedRouteSnapshot, BaseRouteReuseStrategy, DetachedRouteHandle, NavigationStart, Router, Scroll,
  destroyDetachedRouteHandle,
} from '@angular/router';
import { Auth } from '../api/auth';
import { InFlight } from '../api/in-flight';
import { DesktopViewport } from './desktop-viewport';

// Only reviewed, single-outlet staff screens. Never retain the login, portals,
// Mail, uploads, posting forms, or routes that execute a command on opening.
const READABLE = new Set([
  'products', 'products/:id', 'products/:id/edit', 'stock', 'categories', 'suppliers', 'customers',
  'sales', 'sales/:id', 'sales/:id/edit', 'purchasing', 'purchasing/:id', 'purchasing/:id/edit',
  'activity', 'analyses/:section', 'palletberekening', 'revisions', 'contacten', 'stock-locations',
  'prospects', 'prospects/:id', 'contactaanvragen',
]);
/** These never wait alive, but their tab does go back to them. */
const PLACES = new Set(['settings', 'products/:id/translations', 'stock/inventaris/telling/:id', 'stock/inventaris/afsluiting/:id']);
const COMMAND = /^(new|nieuw|create|action|tracking|apply|payee|due|section|kies|token|focus|returnTo)$/i;
const LIMIT = 8;
const LIFETIME = 5 * 60_000;

type Position = { windowY: number; panes: [HTMLElement, number, number][] };
type Page = Position & {
  handle: DetachedRouteHandle; title: string; url: string; expires: number; timer: ReturnType<typeof setTimeout>;
};
/** `canSuspend`: may this page wait alive behind another. `tabState`: what it shows (a list's search, filters and chosen row),
 * as the history state its constructor reads, for when the page has to be built again. `unsaved`: typing that is not saved. */
type View = { canSuspend?: () => boolean; tabState?: () => Record<string, unknown>; unsaved?: () => boolean };
/** Where a tab goes back to when its page could not wait. `fresh`: he has not been there yet. */
type Place = { url: string; state?: Record<string, unknown>; height: number; fresh?: boolean };
const routePath = (route: ActivatedRouteSnapshot) => '/' + route.url.map(s => s.path).join('/');

/** A detached view lives in this window only. Angular still runs the normal
 * leave and access guards before the outlet changes hands. An expired or
 * invalidated view is destroyed with its child views and subscriptions. */
@Injectable({ providedIn: 'root' })
export class WorkspaceTabs extends BaseRouteReuseStrategy {
  private readonly injector = inject(Injector);
  private readonly doc = inject(DOCUMENT);
  private readonly location = inject(Location);
  private readonly desktop = inject(DesktopViewport);
  private readonly destroy = inject(DestroyRef);
  private readonly pages = new Map<string, Page>();
  private readonly places = new Map<string, Place>();
  /** The link of the tab an address belongs to (Workspace). */
  tabOf: (url: string) => string | undefined = () => undefined;
  private readonly changed = signal(0);
  private readonly scrolled = new Set<HTMLElement>();
  private readonly session = computed(() => {
    // The router constructs its reuse strategy before Auth can inject Router.
    if (!this.desktop.active()) return null;
    return this.injector.get(Auth).workspaceSession();
  });
  private owner: symbol | null = null;
  private readonly active = signal<View | null>(null);
  private opened = 0;
  private wrote = 0;
  private leaving = '';
  private position: Position | null = null;
  private returning: Page | null = null;
  private picked: Page | null = null;
  private channel?: BroadcastChannel;

  /** Install once from the shell, after Router construction. */
  connect(router: Router): void {
    effect(() => {
      const session = this.session();
      if (this.owner !== session) untracked(() => {
        this.owner = null;
        this.opened = 0;
        this.places.clear();
        this.clear();
      });
    });
    effect(() => this.desktop.keep.set(!!this.active()?.unsaved?.()));
    // A field hands over what is typed when it loses the focus: before any page answers whether it may go. Not when the app
    // asks that itself, every half minute while a newer build waits (unsavedWork in reload-guard.ts): he keeps his cursor.
    window.addEventListener('beforeunload', event => { if (event.isTrusted) (this.doc.activeElement as HTMLElement | null)?.blur(); }, true);
    try {
      this.channel = new BroadcastChannel('enrosed.workspace.changed');
      this.channel.onmessage = () => { this.opened = 0; this.clear(); };
    } catch { /* A private window can still reuse its own views. */ }

    // Remember just the panes that scrolled instead of measuring a large
    // table's entire DOM on every navigation. The row of tabs is no pane of the page: it shows the tab in front.
    const note = (event: Event) => {
      const target = event.target;
      if (this.desktop.active() && target instanceof HTMLElement && target.closest('#inhoud') && !target.closest('app-workspace-strip')) {
        this.scrolled.add(target);
      }
    };
    this.doc.addEventListener('scroll', note, { capture: true, passive: true });
    const subscription = router.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.returning = null;
        this.picked = null;
        // A list may have used Location.replaceState for its search or sort.
        this.leaving = event.navigationTrigger === 'imperative' ? this.location.path(true) : router.url;
        // "Factuur maken" goes straight to the invoice: the quote he leaves does not have it yet, and is read again when he returns.
        if (Date.now() - this.wrote < 1500) this.opened = 0;
      } else if (event instanceof Scroll) {
        const page = this.returning;
        this.returning = null;
        if (!page) {
          const height = (router.lastSuccessfulNavigation()?.extras.info as { height?: number } | undefined)?.height;
          if (height) this.descend(height);
          return;
        }
        // The router resets document scrolling on Scroll. Restore after it,
        // never over a newer navigation, and leave the browser focus alone.
        queueMicrotask(() => {
          if (router.lastSuccessfulNavigation()?.id !== event.routerEvent.id || !this.desktop.active()) return;
          this.doc.title = page.title;
          window.scrollTo({ top: page.windowY, behavior: 'instant' });
          for (const [pane, left, top] of page.panes) {
            if (!pane.isConnected) continue;
            pane.scrollTo({ left, top, behavior: 'instant' });
            this.scrolled.add(pane);
          }
          // Reached by the plain link of the menu, a list that keeps its own filters gets its own address back.
          if (this.active()?.tabState && this.location.path() !== page.url) this.location.replaceState(page.url, '', this.location.getState());
        });
      }
    });
    this.destroy.onDestroy(() => {
      this.doc.removeEventListener('scroll', note, true);
      subscription.unsubscribe();
      this.channel?.close();
      this.clear();
    });
  }

  /** A page that was built again, back at the height he left it: once it is long enough, unless he moves himself first. */
  private descend(height: number): void {
    const here = (): string => this.location.path().split('?')[0];
    const path = here(), until = Date.now() + 4000, own = new AbortController();
    for (const type of ['wheel', 'pointerdown', 'keydown']) this.doc.addEventListener(type, () => own.abort(), { capture: true, passive: true, signal: own.signal });
    const step = (): void => {
      if (own.signal.aborted || Date.now() > until || here() !== path) return own.abort();
      if (this.doc.documentElement.scrollHeight - window.innerHeight < height) return void requestAnimationFrame(step);
      own.abort();
      window.scrollTo({ top: height, behavior: 'instant' });
    };
    requestAnimationFrame(step);
  }

  enter(component: unknown): void {
    this.active.set(component && typeof component === 'object' ? component as View : null);
    this.scrolled.clear();
    this.opened = this.returning ? this.returning.expires - LIFETIME : Date.now();
    const session = this.session();
    if (this.owner !== session) {
      this.places.clear();
      this.clear();
    }
    this.owner = session;
  }

  private eligible(route: ActivatedRouteSnapshot): boolean {
    return !route.parent?.parent && !!this.owner && this.owner === this.session() && READABLE.has(route.routeConfig?.path ?? '')
      && this.plain(route);
  }
  private plain(route: ActivatedRouteSnapshot): boolean { return !route.fragment && !route.queryParamMap.keys.some(k => COMMAND.test(k)); }

  override shouldReuseRoute(next: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(next, current)
      && !(this.desktop.active() && READABLE.has(current.routeConfig?.path ?? '') && routePath(next) !== routePath(current));
  }

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    this.position = null;
    this.remember(route);
    if (!this.eligible(route)) return false;
    if (this.opened + LIFETIME <= Date.now() || this.injector.get(InFlight).writes
      || this.active()?.canSuspend?.() === false
      || this.doc.querySelector('#inhoud :is(.overlay, .cm, .wk-popover, [data-kit-overlay], dialog[open], .load-error, app-load-error, app-order-pallets-3d)')) return false;
    this.position = {
      windowY: window.scrollY,
      panes: [...this.scrolled].filter(p => p.isConnected).map(p => [p, p.scrollLeft, p.scrollTop]),
    };
    return true;
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const key = routePath(route);
    const known = this.pages.get(key);
    if (!handle) {
      // Angular uses store(null) when transferring the handle back to the
      // outlet. The live view must not be destroyed in this branch.
      if (known) {
        clearTimeout(known.timer);
        this.pages.delete(key);
        this.picked = null;
        this.returning = known;
        this.changed.update(v => v + 1);
      }
      return;
    }
    if (known) this.drop(key);
    const expires = this.opened + LIFETIME;
    this.pages.set(key, {
      handle, expires, url: this.leftAs(key), title: this.doc.title, ...this.position!,
      timer: setTimeout(() => this.drop(key), Math.max(0, expires - Date.now())),
    });
    this.position = null;
    this.changed.update(v => v + 1);
    // The destination may be the oldest tab. Wait until Angular has taken it.
    if (this.pages.size > LIMIT) queueMicrotask(() => {
      while (this.pages.size > LIMIT) this.drop(this.pages.keys().next().value!);
    });
  }

  private leftAs(key: string): string { return this.leaving.split(/[?#]/)[0] === key ? this.leaving : key; }
  /**
   * A write or expiry should refresh a page, not take away his search or his place in it, so its tab knows what it showed
   * and how far down he was whether or not the page itself can wait. In memory only, and never an address with a command.
   */
  private remember(route: ActivatedRouteSnapshot): void {
    const key = routePath(route), link = this.tabOf(key), kind = route.routeConfig?.path ?? '', again = READABLE.has(kind) || PLACES.has(kind);
    // A form under a list ('/products/new') is no place of that list.
    if (!link || !this.owner || this.owner !== this.session() || (!again && key !== link)) return;
    this.places.set(link, { url: again && this.plain(route) ? this.leftAs(key) : key, state: this.active()?.tabState?.(), height: window.scrollY });
    this.changed.update(v => v + 1);
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    if (!this.eligible(route)) return false;
    const page = this.pages.get(routePath(route));
    // Angular checks first with the new snapshot and again with the
    // stored one. A list can have changed its address via replaceState.
    if (page && this.picked === page) return true;
    if (!page || page.expires <= Date.now()) return false;
    // Explicit filters and links always take precedence over a suspended tab.
    const params = route.queryParams;
    if (!Object.keys(params).length) return true;
    const saved = this.injector.get(Router).parseUrl(page.url).queryParams;
    return JSON.stringify(params) === JSON.stringify(saved);
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    if (!this.shouldAttach(route)) return null;
    this.picked = this.pages.get(routePath(route))!;
    return this.picked.handle;
  }

  /** Real, transient address for the strip. Never written to storage. */
  address(link: string): string {
    this.changed();
    if (!this.owner || this.owner !== this.session()) return link;
    // A card and its editor share a single recent tab. Reopen the last
    // of the two, including its filters, instead of always choosing read mode.
    for (const key of [...this.pages.keys()].reverse()) {
      if (key === link || key === link + '/edit') return this.pages.get(key)!.url;
    }
    return this.places.get(link)?.url ?? link;
  }
  /** What that tab showed and how far down he was, for the navigation back to it. */
  placeOf(link: string): Place | undefined { return this.owner && this.owner === this.session() ? this.places.get(link) : undefined; }

  /** A tab he has not visited yet, or one that has to show something else: where it goes when he opens it. */
  point(link: string, url: string): void {
    this.dismiss(link);
    this.places.set(link, { url, height: 0, fresh: true });
    this.changed.update(v => v + 1);
  }
  /** He is there: the address it was opened with is used up, or a command in it would run again on every visit. */
  visited(link: string): void {
    if (!this.places.get(link)?.fresh) return;
    this.places.delete(link);
    this.changed.update(v => v + 1);
  }

  dismiss(link: string): void {
    this.places.delete(link);
    this.drop(link);
    this.drop(link + '/edit');
  }
  /** The record that was deleted last, as '/sales/31': its tab goes too (workspace-strip.ts). */
  readonly deleted = signal('');
  /** After a change on the server; `deleted` is the path of the request when that was a DELETE. */
  written(deleted = ''): void {
    this.wrote = Date.now();
    const [, kind, id] = /^\/api\/(sales-orders|purchase-orders|products|prospects)\/(\d+)$/.exec(deleted) ?? [];
    if (id) {
      this.deleted.set(`/${kind === 'purchase-orders' ? 'purchasing' : kind.replace('-orders', '')}/${id}`);
      // Its own page is still in front, and must not wait behind the list he goes back to.
      this.opened = 0;
    }
    this.clear();
    try { this.channel?.postMessage('changed'); } catch { /* closing window */ }
  }
  private clear(): void { for (const key of this.pages.keys()) this.drop(key); }
  private drop(key: string): void {
    const page = this.pages.get(key);
    if (!page) return;
    clearTimeout(page.timer);
    this.pages.delete(key);
    destroyDetachedRouteHandle(page.handle);
    this.changed.update(v => v + 1);
  }
}
