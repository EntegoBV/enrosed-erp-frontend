import { Injectable, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { FINANCE_NAV } from '../../features/finance/finance-sections';
import { WorkspaceTabs } from './workspace-tabs';
import { Auth } from '../api/auth';
import { NAV_DEVICE, NAV_GROUPS, NAV_HOME, NAV_MORE, NAV_WORKSPACES, navItemVisible, navItemUrl, type NavItem } from './nav-items';

type Preferences = { compact: boolean; width: number; pins: string[] };
const defaults: Preferences = { compact: false, width: 228, pins: [] };
const items: NavItem[] = [NAV_HOME, ...NAV_GROUPS.flatMap(g => g.items), ...NAV_WORKSPACES, ...NAV_DEVICE, NAV_MORE,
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
];
const recordLabels: Record<string, string> = { sales: 'Verkooporder', purchasing: 'Inkooporder', products: 'Product', prospects: 'Prospect' };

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
  readonly recent = signal<NavItem[]>([]);
  readonly tabs = inject(WorkspaceTabs);
  readonly current = computed(() => {
    const item = this.itemFor(this.url());
    const record = this.tabs.record();
    return item && record?.link === item.link && record.label ? { ...item, label: record.label } : item;
  });
  private itemFor(url: string): NavItem | undefined {
    const path = url.split(/[?#]/)[0];
    const targets = this.targets();
    const match = /^\/(sales|purchasing|products|prospects)\/(\d+)(?:\/edit)?$/.exec(path);
    if (match) {
      const parent = targets.find(t => t.link === '/' + match[1]);
      if (parent) {
        const link = '/' + match[1] + '/' + match[2];
        return { ...parent, label: recordLabels[match[1]] + ' #' + match[2], id: link, link };
      }
    }
    return targets.find(t => navItemUrl(t) === url) ?? targets.find(t => t.link === path && !t.query);
  }
  readonly previous = computed(() => this.recent().filter(item => item.id !== this.current()?.id).slice(0, 4)
    .map(item => ({ ...item, address: this.router.parseUrl(this.tabs.address(navItemUrl(item))) })));
  // The recent history is most-recent-first, while visible tabs keep their
  // position across a click. A new destination fills the next free slot.
  private readonly stripIds = linkedSignal<string[], string[]>({
    source: () => {
      const current = this.current();
      return current ? [...this.previous().map(page => page.id), current.id] : [];
    },
    computation: (next, previous) => {
      const keep = (previous?.value ?? []).filter(id => next.includes(id));
      return [...keep, ...next.filter(id => !keep.includes(id))];
    },
  });
  readonly strip = computed(() => {
    const current = this.current();
    if (!current) return [];
    const items = [...this.previous(), { ...current, address: this.router.parseUrl(this.url()) }];
    const ids = this.stripIds();
    return items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  });
  dismiss(item: NavItem): void {
    this.tabs.dismiss(item.link);
    this.recent.update(items => items.filter(t => t.id !== item.id));
  }
  readonly open = signal(false);
  readonly resizing = signal(false);
  readonly navItemUrl = navItemUrl;

  constructor() {
    effect(() => {
      const user = this.user();
      this.open.set(false);
      this.recent.set([]);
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
          this.recent.set(recent.ids.slice(0, 8).flatMap((id: unknown) => {
            if (typeof id !== 'string') return [];
            const item = targets.find(t => t.id === id) ?? (id.startsWith('/') ? this.itemFor(id) : undefined);
            return item && item.id === id ? [item] : [];
          }));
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
      const ids = this.recent().map(t => t.id);
      try { sessionStorage.setItem('erp.workspace.recent', JSON.stringify({ user, ids })); } catch { /* memory only */ }
    });
    effect(() => {
      const current = this.current();
      if (!current || current === NAV_HOME || current === NAV_MORE) return;
      const previous = untracked(this.recent);
      this.recent.set([current, ...previous.filter(t => t.link !== current.link || navItemUrl(t) !== navItemUrl(current))].slice(0, 8));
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
