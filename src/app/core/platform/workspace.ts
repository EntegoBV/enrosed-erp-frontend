import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { FINANCE_NAV } from '../../features/finance/finance-sections';
import { WorkspaceTabs } from './workspace-tabs';
import { tabPosition } from './workspace-tab-choice';
import { Auth } from '../api/auth';
import { NAV_DEVICE, NAV_GROUPS, NAV_HOME, NAV_MORE, NAV_WORKSPACES, navItemVisible, navItemUrl, type NavItem } from './nav-items';

type Preferences = { compact: boolean; width: number; pins: string[] };
const defaults: Preferences = { compact: false, width: 228, pins: [] };
/** Away from their menu group the 'Verkoop', 'Voorraad' and 'Inkoop' of Analyses could be the lists. */
const named = (item: NavItem): NavItem => /^analyses-(overview|sales|inventory|purchasing)$/.test(item.id) ? { ...item, label: 'Analyse ' + item.label.toLowerCase() } : item;
const items: NavItem[] = [NAV_HOME, ...NAV_GROUPS.flatMap(g => g.items.map(named)), ...NAV_WORKSPACES, ...NAV_DEVICE, NAV_MORE,
  { id: 'preferences', label: 'Instellingen', icon: 'settings', link: '/settings' },
  { id: 'contacts', label: 'Contacten', icon: 'customers', link: '/contacten' },
  { id: 'appearance', label: 'Weergave & kleur', icon: 'appearance', link: '/settings', query: { sectie: 'appearance' }, hint: 'Donker licht thema' },
  { id: 'partner-portal', label: 'Partnerportaal', icon: 'link', link: '/settings', query: { sectie: 'partner-portal' }, hint: 'Login partner gebruikers' },
  { id: 'edit-legal', label: 'Voorwaarden bewerken', icon: 'book', link: '/settings', query: { sectie: 'legal' } },
  { id: 'mail-preferences', label: 'Mailinstellingen', icon: 'settings', link: '/mail/instellingen' },
  { id: 'mail-follow', label: 'Opvolgen', icon: 'mail', link: '/mail/opvolgen', hint: 'Mail taken' },
  { id: 'website-layout', label: 'Website-indeling', icon: 'globe', link: '/website/layout' },
  ...FINANCE_NAV.filter(f => f.id !== 'invoices').map(f => ({
    id: 'finance-' + f.id, label: f.label, icon: f.icon, link: '/costs', query: f.target, hint: f.hint,
  })),
  { id: 'planner', label: 'Agenda', icon: 'calendar', link: '/dashboard/agenda' },
  { id: 'tracking', label: 'Track & trace', icon: 'truck', link: '/purchasing/tracking' },
  { id: 'transparent', label: 'Transparante foto’s', icon: 'media', link: '/products/transparant' },
  { id: 'catalog-texts', label: 'Catalogusteksten', icon: 'book', link: '/catalog/texts' },
];
const recordLabels: Record<string, string> = { sales: 'Verkooporder', purchasing: 'Inkooporder', products: 'Product', prospects: 'Prospect' };

/** A tab of the strip. `kept`: opened on purpose, it stays until he closes it. `used` grows with every visit. */
type Tab = { item: NavItem; kept: boolean; used: number };
const MOST_TABS = 24;

/** Keep only validated staff destinations. No tokens, personal names, searches or form contents in storage. */
@Injectable({ providedIn: 'root' })
export class Workspace {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly user = computed(() => this.auth.isPartner() ? null : this.auth.user()?.username ?? null);
  private readonly url = toSignal(this.router.events.pipe(filter(e => e instanceof NavigationEnd), map(e => e.urlAfterRedirects)), { initialValue: this.router.url });
  readonly targets = computed(() => items.filter(item => this.user() && navItemVisible(item, this.user())));
  readonly preferences = signal<Preferences>(defaults);
  readonly pins = computed(() => this.preferences().pins.map(id => this.targets().find(t => t.id === id)).filter((t): t is NavItem => !!t));
  /** The open tabs, each in its own place in the row; the names of records live in memory only. */
  private readonly opened = signal<readonly Tab[]>([]);
  private front: string | null = null;
  private readonly visited = signal<NavItem[]>([]);
  readonly history = computed(() => this.visited().filter(item => item.id !== this.current()?.id).slice(0, 4));
  private readonly names = signal<ReadonlyMap<string, string>>(new Map());
  readonly tabs = inject(WorkspaceTabs);
  readonly current = computed(() => this.itemFor(this.url()));
  private itemFor(url: string): NavItem | undefined {
    const path = url.split(/[?#]/)[0];
    const targets = this.targets();
    const match = /^\/(sales|purchasing|products|prospects)\/(\d+)(?:\/(?:edit|translations))?$/.exec(path);
    if (match) {
      const parent = targets.find(t => t.link === '/' + match[1]);
      if (parent) {
        const link = '/' + match[1] + '/' + match[2];
        return { ...parent, label: recordLabels[match[1]] + ' #' + match[2], id: link, link };
      }
    }
    const item = targets.find(t => navItemUrl(t) === url) ?? targets.find(t => t.link === path && !t.query)
      // Not in the menu, like a count of the Jaarinventaris: the tab of the page it is part of.
      ?? targets.filter(t => !t.query && path.startsWith(t.link + '/')).sort((a, b) => b.link.length - a.link.length)[0];
    // Instellingen is one page, also for what he typed in it, so its sections share one tab.
    return item?.link === '/settings' ? { ...item, id: 'preferences', query: undefined } : item;
  }
  private linkOf(url: string): string | undefined {
    const item = this.itemFor(url);
    return item && navItemUrl(item);
  }
  private readonly shown = computed(() => {
    const tabs = this.opened().map(({ item, used }) => ({ item, used, name: this.nameOf(item) }));
    return tabs.map(({ item, used, name }) => ({
      ...item, used, name: name.text, label: name.full,
      // An order of a customer always shows its number; a container or a product when another open tab starts with the same name.
      number: item.link.startsWith('/sales/') || tabs.some(other => other.item !== item && other.name.text.slice(0, 12) === name.text.slice(0, 12)) ? name.number : '',
    }));
  });
  private nameOf(item: NavItem): { text: string; number: string; full: string } {
    const [text, number = ''] = (this.names().get(item.id) ?? item.label).split('\n');
    return text === number || !number ? { text, number: '', full: text } : { text, number, full: `${text} · ${number}` };
  }
  /** The strip: every tab with the address it goes back to. */
  readonly strip = computed(() => this.shown().map((item) => ({ ...item, url: this.tabs.address(navItemUrl(item)) })));
  /** The four pages he saw last, for the search. */
  readonly previous = computed(() => this.strip().filter(item => item.id !== this.current()?.id).sort((a, b) => b.used - a.used).slice(0, 4));
  /** The tab that was just opened behind this page. */
  readonly arrived = signal<{ id: string; label: string } | null>(null);

  /**
   * Open a page of the ERP in a tab of its own, behind this page or (`go`) at once. False: the strip has no tab for
   * this address. `name` is what the row called it, until the page itself says so (nameTab).
   */
  openTab(url: string, name?: string | null, go = false): boolean {
    const item = this.itemFor(url);
    if (!item || item === NAV_HOME || item === NAV_MORE) return false;
    if (name && item.id.startsWith('/') && !this.names().has(item.id)) this.nameTab(name, item.id);
    const here = item.id === this.current()?.id;
    if (!here && url !== navItemUrl(item)) this.tabs.point(navItemUrl(item), url);
    this.place(item, true);
    if (here || go) void this.router.navigateByUrl(url);
    else this.arrived.set({ id: item.id, label: this.nameOf(item).full });
    return true;
  }
  /** To a tab's address, with what its page showed when he left it, and as far down. */
  goTo(url: string): Promise<boolean> {
    const place = this.tabs.placeOf(this.linkOf(url) ?? '');
    return this.router.navigateByUrl(url, { state: place?.state, info: { height: place?.height } });
  }
  /** The page of a record says what its tab is called: 'name', or 'name\nnumber' when a number tells two of them apart. */
  nameTab(name: string, id = this.current()?.id): void {
    if (id?.startsWith('/') && this.names().get(id) !== name) this.names.update(names => new Map(names).set(id, name));
  }
  /** The tabs of records whose name is not known yet: names are never stored, and some links do not say one. */
  nameless(): string[] { return this.opened().map(tab => tab.item.id).filter(id => id.startsWith('/') && !this.names().has(id)); }
  /** Close a tab. The one in front goes back to the page he saw before it, unless that page asks to stay. */
  async closeTab(id: string): Promise<void> {
    const back = this.current()?.id === id ? this.previous()[0]?.url ?? '/dashboard' : null;
    if (back && await this.goTo(back) === false) return;
    this.forget(tab => tab.item.id === id);
  }
  /** Only this tab stays. The one in front may ask to stay too, and then they all do. */
  async closeOthers(id: string): Promise<void> {
    const current = this.current()?.id, stays = this.strip().find(tab => tab.id === id);
    if (stays && id !== current && this.opened().some(tab => tab.item.id === current) && await this.goTo(stays.url) === false) return;
    this.forget(tab => tab.item.id !== id);
  }
  moveTab(id: string, to: number): void {
    this.opened.update(tabs => {
      const tab = tabs.find(t => t.item.id === id), rest = tabs.filter(t => t !== tab);
      return tab ? [...rest.slice(0, to), { ...tab, kept: true }, ...rest.slice(to)] : tabs;
    });
  }
  forget(gone: (tab: Tab) => boolean): void {
    const tabs = this.opened(), closed = tabs.filter(gone);
    if (!closed.length) return;
    this.opened.set(tabs.filter(tab => !closed.includes(tab)));
    this.visited.update(items => items.filter(item => !closed.some(tab => tab.item.id === item.id)));
    if (closed.some(tab => tab.item.id === this.front)) this.front = null;
    for (const { item } of closed) this.tabs.dismiss(navItemUrl(item));
    this.names.update(names => new Map([...names].filter(([id]) => !closed.some(tab => tab.item.id === id))));
  }
  private place(item: NavItem, kept: boolean): void {
    const current = this.current()?.id;
    const tabs = this.opened();
    const index = tabPosition(tabs, this.front, item.id, kept);
    const slot = tabs[index];
    if (!kept) {
      const previous = tabs.find(tab => tab.item.id === this.front)?.item;
      if (previous && previous.id !== item.id) {
        const named = { ...previous, label: this.nameOf(previous).full };
        this.visited.update(items => [named, ...items.filter(old => old.id !== named.id)].slice(0, 5));
      }
      this.front = item.id;
    }
    const next = [...tabs];
    const tab = { item, kept: kept || !!slot?.kept, used: kept ? slot?.used ?? 0 : Math.max(0, ...tabs.map(t => t.used)) + 1 };
    if (index < 0) next.push(tab);
    else next[index] = tab;
    if (next.length > MOST_TABS) {
      const oldest = next.filter(t => t.item.id !== item.id && t.item.id !== current).sort((a, b) => a.used - b.used)[0];
      next.splice(next.indexOf(oldest), 1);
    }
    // Keep the router's own short-lived scroll and filter history available for Back.
    this.opened.set(next);
    if (slot && slot.item.id !== item.id) this.names.update(names => {
      const copy = new Map(names);
      copy.delete(slot.item.id);
      return copy;
    });
  }
  readonly open = signal(false);
  readonly resizing = signal(false);
  readonly navItemUrl = navItemUrl;

  constructor() {
    this.tabs.tabOf = url => this.linkOf(url);
    effect(() => {
      const user = this.user();
      this.open.set(false);
      this.opened.set([]);
      this.front = null;
      this.visited.set([]);
      this.names.set(new Map());
      this.preferences.set(defaults);
      if (!user) {
        try { sessionStorage.removeItem('erp.workspace.recent'); } catch { /* private window */ }
        return;
      }
      try {
        // Only known menu IDs and validated numeric record links survive a
        // reload in this browser tab. Queries, names and forms stay in memory.
        const recent = JSON.parse(sessionStorage.getItem('erp.workspace.recent') ?? 'null');
        if (recent?.user === user && Array.isArray(recent.ids)) {
          const targets = this.targets();
          const [kept, seen] = [recent.kept, recent.seen].map(ids => Array.isArray(ids) ? ids : []);
          // Migrate old sessions with six automatically opened pages, preserving every deliberate tab.
          const regular = [...seen].reverse().find(id => !kept.includes(id) && recent.ids.includes(id));
          this.opened.set(recent.ids.slice(0, MOST_TABS).flatMap((id: unknown) => {
            if (typeof id !== 'string' || (id !== regular && !kept.includes(id))) return [];
            const known = targets.find(t => t.id === id), item = this.itemFor(known ? navItemUrl(known) : id);
            return item && item.id === id ? [{ item, kept: kept.includes(id), used: seen.indexOf(id) }] : [];
          }));
          this.front = untracked(this.opened).find(tab => tab.item.id === recent.active)?.item.id ?? null;
        }
      } catch { /* private window */ }
      try {
        const saved = JSON.parse(localStorage.getItem('erp.workspace.' + user) ?? 'null');
        if (saved && Array.isArray(saved.pins)) this.preferences.set({
          compact: saved.compact === true, width: this.bound(saved.width), pins: saved.pins.filter((id: unknown) => typeof id === 'string').slice(0, 10),
        });
      } catch { /* private window */ }
    });
    effect(() => {
      const user = this.user();
      if (!user) return;
      const tabs = this.opened(), idsOf = (some: readonly Tab[]) => some.map(t => t.item.id);
      // `ids` in the order of the row, `seen` in the order he last saw them.
      const recent = { user, active: this.front, ids: idsOf(tabs), kept: idsOf(tabs.filter(t => t.kept)), seen: idsOf([...tabs].sort((a, b) => a.used - b.used)) };
      try { sessionStorage.setItem('erp.workspace.recent', JSON.stringify(recent)); } catch { /* memory only */ }
    });
    effect(() => {
      const current = this.current();
      if (!current || current === NAV_HOME || current === NAV_MORE) return;
      untracked(() => {
        this.arrived.set(null);
        this.tabs.visited(navItemUrl(current));
        this.place(current, false);
      });
    });
  }

  update(patch: Partial<Preferences>): void {
    this.preferences.update(p => ({ ...p, ...patch }));
    if (this.user()) {
      try { localStorage.setItem('erp.workspace.' + this.user(), JSON.stringify(this.preferences())); } catch { /* session only */ }
    }
  }
  togglePin(id: string): void {
    const pins = this.preferences().pins;
    this.update({ pins: pins.includes(id) ? pins.filter(p => p !== id) : [id, ...pins].slice(0, 10) });
  }
  bound(n: number): number { return Number.isFinite(n) ? Math.min(352, Math.max(218, Math.round(n))) : defaults.width; }
  resize(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary) return;
    const node = event.currentTarget as HTMLElement;
    const initial = this.preferences().width;
    node.setPointerCapture(event.pointerId);
    this.resizing.set(true);
    const move = (e: PointerEvent) => this.preferences.update(p => ({ ...p, width: this.bound(initial + e.clientX - event.clientX) }));
    const end = () => {
      this.resizing.set(false);
      this.update({ width: this.preferences().width });
      node.removeEventListener('pointermove', move);
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('lostpointercapture', end, { once: true });
  }
  resizeKey(event: KeyboardEvent): void {
    const step = event.key === 'ArrowLeft' ? -12 : event.key === 'ArrowRight' ? 12 : 0;
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    this.update({ width: this.bound(step ? this.preferences().width + step : event.key === 'Home' ? 218 : 352) });
  }
}
