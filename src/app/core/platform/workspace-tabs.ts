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
const LIMIT = 8;
const LIFETIME = 5 * 60_000;

type Position = { windowY: number; panes: [HTMLElement, number, number][] };
type Page = Position & {
  handle: DetachedRouteHandle; title: string; url: string; expires: number; timer: ReturnType<typeof setTimeout>;
};
/** `canSuspend`: may this page wait alive behind another. `tabState`: what the list shows (search, filters, the chosen row),
 * as the history state its constructor reads, for when the page has to be built again. */
type View = { canSuspend?: () => boolean; tabState?: () => Record<string, unknown> };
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
  private readonly filters = new Map<string, string>();
  private readonly states = new Map<string, Record<string, unknown>>();
  private readonly changed = signal(0);
  private readonly scrolled = new Set<HTMLElement>();
  private readonly session = computed(() => {
    // The router constructs its reuse strategy before Auth can inject Router.
    if (!this.desktop.active()) return null;
    return this.injector.get(Auth).workspaceSession();
  });
  private owner: symbol | null = null;
  private active: View | null = null;
  private opened = 0;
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
        this.forgetLists();
        this.clear();
      });
    });
    try {
      this.channel = new BroadcastChannel('enrosed.workspace.changed');
      this.channel.onmessage = () => { this.opened = 0; this.clear(); };
    } catch { /* A private window can still reuse its own views. */ }

    // Remember just the panes that scrolled instead of measuring a large
    // table's entire DOM on every navigation.
    const note = (event: Event) => {
      const target = event.target;
      if (this.desktop.active() && target instanceof HTMLElement && target.closest('#inhoud')) {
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
      } else if (event instanceof Scroll && this.returning) {
        const page = this.returning;
        this.returning = null;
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

  enter(component: unknown): void {
    this.active = component && typeof component === 'object' ? component as View : null;
    this.scrolled.clear();
    this.opened = this.returning ? this.returning.expires - LIFETIME : Date.now();
    const session = this.session();
    if (this.owner !== session) {
      this.forgetLists();
      this.clear();
    }
    this.owner = session;
  }

  private eligible(route: ActivatedRouteSnapshot): boolean {
    return !route.parent?.parent && !!this.owner && this.owner === this.session() && READABLE.has(route.routeConfig?.path ?? '')
      && !route.fragment && !route.queryParamMap.keys.some(k =>
        /^(new|nieuw|create|action|tracking|apply|payee|due|section|kies|token|focus|returnTo)$/i.test(k));
  }

  override shouldReuseRoute(next: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(next, current)
      && !(this.desktop.active() && READABLE.has(current.routeConfig?.path ?? '') && routePath(next) !== routePath(current));
  }

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    this.position = null;
    if (!this.eligible(route)) return false;
    this.rememberList(routePath(route));
    if (this.opened + LIFETIME <= Date.now() || this.injector.get(InFlight).writes
      || this.active?.canSuspend?.() === false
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
   * A write or expiry should refresh rows, not take away the list's search, so its tab knows what it showed whether or
   * not the page itself can wait. Only the address of a normal list and its own state, in memory, never a command.
   */
  private rememberList(key: string): void {
    if (!/^\/(products|stock|sales|purchasing|customers|suppliers|prospects)$/.test(key)) return;
    const url = this.leftAs(key), state = this.active?.tabState?.();
    if (url.includes('?')) this.filters.set(key, url);
    else this.filters.delete(key);
    if (state) this.states.set(key, state);
    else this.states.delete(key);
    this.changed.update(v => v + 1);
  }
  private forgetLists(): void { this.filters.clear(); this.states.clear(); }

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

  /** Real, transient address for the recent strip. Never written to storage. */
  address(link: string): string {
    this.changed();
    if (!this.owner || this.owner !== this.session()) return link;
    // A card and its editor share a single recent tab. Reopen the last
    // of the two, including its filters, instead of always choosing read mode.
    for (const key of [...this.pages.keys()].reverse()) {
      if (key === link || key === link + '/edit') return this.pages.get(key)!.url;
    }
    return this.filters.get(link) ?? link;
  }
  /** What the list on that address showed, for the navigation back to its tab (`history.state`). */
  stateOf(link: string): Record<string, unknown> | undefined { return this.owner && this.owner === this.session() ? this.states.get(link) : undefined; }

  /** A tab he has not visited yet, or one that has to show something else: where it goes when he opens it. */
  point(link: string, url: string): void {
    this.dismiss(link);
    this.filters.set(link, url);
    this.changed.update(v => v + 1);
  }

  dismiss(link: string): void {
    this.filters.delete(link);
    this.states.delete(link);
    this.drop(link);
    this.drop(link + '/edit');
  }
  written(): void {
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
