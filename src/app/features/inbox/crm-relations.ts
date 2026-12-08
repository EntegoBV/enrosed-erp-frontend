import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect, inject, input, signal,
  untracked, viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Contact } from '../../core/api/contacts-api';
import { CrmApi, type CrmRelation, type CrmSegment, type CrmSort } from '../../core/api/crm-api';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import type { InboxPartyType } from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { IosTabbar } from '../../shared/ios-tabbar';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { CustomerSheet } from '../customers/customer-sheet';
import { CrmCard } from './crm-card';
import { TO_ANSWER, relationLink, statusLabel, typeOfWord } from './crm-model';
import { InboxAvatar } from './inbox-avatar';
import { rowTime, todayIso } from './inbox-model';
import { MailStore } from './mail-store';

const PAGE = 50;
/** How many labels the selection's menu lists (the most used first): the menu stays short enough for a phone held sideways. */
const MENU_LABELS = 5;

/** The unfolded iPhone Duo held sideways (the rule of inbox-page.ts): the one phone pose with room for the list and a card side by side. */
const HINGE_MEDIA = '(hover: none) and (orientation: landscape) and (min-width: 860px) and (max-width: 960px) and (min-height: 560px)';
/** The shell's marks on <html> that say which device and pose this is (nav-rail.ts, duo-status-bar.ts, the native host). */
const LAYOUT_MARKS = ['data-nav-rail', 'data-duo', 'data-host', 'data-host-device'];

const TYPES: readonly { id: InboxPartyType; label: string; param: string }[] = [
  { id: 'CUSTOMER', label: 'Klanten', param: 'klanten' },
  { id: 'PROSPECT', label: 'Prospects', param: 'prospects' },
  { id: 'SUPPLIER', label: 'Leveranciers', param: 'leveranciers' },
  { id: 'CONTACT', label: 'Contacten', param: 'contacten' },
];

const SEGMENTS: readonly { id: CrmSegment; label: string; param: string | null }[] = [
  { id: 'ALL', label: 'Iedereen', param: null },
  { id: 'ACTIVE', label: 'Met contact', param: 'contact' },
  { id: 'OPEN', label: TO_ANSWER, param: 'open' },
  { id: 'FOLLOWUP', label: 'Op te volgen', param: 'opvolgen' },
  { id: 'QUIET', label: 'Lang stil', param: 'stil' },
  { id: 'NEW', label: 'Nieuw', param: 'nieuw' },
];

/**
 * The relations of the CRM (/mail/relaties, /mail/relaties/<klant|leverancier|prospect|contact>/<id>): every
 * customer, supplier, prospect and contact the ERP knows, the ones we last had contact with first, each with what
 * waits (a conversation on us, a task, a quote on them). Emre, 2026-12-07: "het moet echt een CRM systeem worden".
 *
 * Desk: the list beside the open relation's card, like the chats. Phone: the list, the card as the next screen. One
 * route serves both addresses (mail.routes.ts). What is shown is in the address: ?soort= (klanten, prospects,
 * leveranciers, contacten), ?selectie= (contact, open, opvolgen, stil, nieuw), ?volgorde=naam, ?label= (a label of
 * the CRM's own). The selection's menu also exports what is shown (a CSV for a spreadsheet) and makes a new customer
 * or a new contact (the accountant, a carrier) with the ERP's own forms. Rules in crm.scss.
 */
@Component({
  selector: 'app-crm-relations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '(click)': 'rememberList($event)' },
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Skeleton, LoadError, ContextMenu, InboxAvatar, CrmCard, CustomerSheet, ContactSheet],
  templateUrl: './crm-relations.html',
  styleUrl: './crm.scss',
})
export class CrmRelations {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly injector = inject(Injector);
  /** True on the unfolded iPhone Duo held sideways: the list and the card stand side by side on the hinge. */
  readonly split = signal(false);
  private hinge: MediaQueryList | null = null;
  private marks: MutationObserver | null = null;

  /** The relation in the address, bound by the router. */
  readonly kind = input<string | undefined>();
  readonly id = input<string | undefined>();
  readonly opened = computed(() => {
    const type = typeOfWord(this.kind());
    const id = Number(this.id());
    return type && Number.isInteger(id) && id > 0 ? { type, id } : null;
  });
  /** The open relation's name, for the phone's bar (the card tells it once it has loaded). */
  readonly openName = signal('');

  readonly types = TYPES;
  readonly type = signal<InboxPartyType | 'ALL'>('ALL');
  readonly segment = signal<CrmSegment>('ALL');
  readonly sort = signal<CrmSort>('RECENT');
  readonly query = signal('');
  readonly rows = signal<CrmRelation[]>([]);
  readonly counts = signal<Record<InboxPartyType, number> | null>(null);
  readonly nextCursor = signal<string | null>(null);
  readonly ready = signal(false);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly filterMenu = signal<MenuPoint | null | false>(false);
  /** The label the list is narrowed to (?label=), and every label in use with how many relations carry it. */
  readonly tag = signal<string | null>(null);
  readonly tags = signal<{ tag: string; count: number }[]>([]);
  readonly exporting = signal(false);
  /** The ERP's own new-customer form, opened from the menu. */
  readonly customerSheet = signal<{ countries: Country[] } | null>(null);
  /** The form of a new contact, opened from the menu or from the empty list of contacts. */
  readonly contactSheet = signal(false);

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  readonly narrowed = computed(() => !!this.query().trim() || this.type() !== 'ALL' || this.segment() !== 'ALL' || this.tag() !== null);
  readonly segmentLabel = computed(() => (this.segment() === 'ALL' ? null : SEGMENTS.find((entry) => entry.id === this.segment())?.label ?? null));
  /** The chip Contacten alone, nothing searched or selected: an empty list then means there are no contacts yet. */
  readonly contactsOnly = computed(() => this.type() === 'CONTACT' && !this.query().trim() && this.segment() === 'ALL' && this.tag() === null);

  private version = 0;
  private what = '';
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private observer: IntersectionObserver | null = null;
  private cameFromList = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((params) => {
      this.type.set(TYPES.find((entry) => entry.param === params.get('soort'))?.id ?? 'ALL');
      this.segment.set(SEGMENTS.find((entry) => entry.param === params.get('selectie'))?.id ?? 'ALL');
      this.sort.set(params.get('volgorde') === 'naam' ? 'NAME' : 'RECENT');
      this.tag.set(params.get('label')?.trim().slice(0, 40) || null);
      const what = [this.type(), this.segment(), this.sort(), this.tag() ?? ''].join('|');
      if (what !== this.what) {
        this.what = what;
        void this.reload();
      }
    });
    void this.loadTags();
    /* Mail came in, a note or a task was written: the list follows quietly. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.reload(true));
    });
    /* The next page loads before the end of the list is reached. On a desk and on the hinge the rows scroll in a box
       of their own: the sentinel is watched against that box (after the render, when the layout's classes stand), or
       its 240 px head start would be measured against the window and never count. */
    afterRenderEffect(() => {
      const sentinel = this.more()?.nativeElement;
      this.split();
      this.observer?.disconnect();
      this.observer = null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void this.loadMore();
      }, { root: sentinel.closest('.crm-rel__rows, .crm--split .crm-phone__list'), rootMargin: '240px' });
      this.observer.observe(sentinel);
    });
    effect(() => {
      if (!this.opened()) untracked(() => this.openName.set(''));
    });
    /* The side-by-side box is as tall as the room under whatever stands above it (nothing, or a native bar): measured. */
    effect(() => {
      const side = this.split();
      const box = this.box()?.nativeElement;
      if (!box) return;
      if (side) afterNextRender(() => this.fitSplit(), { injector: this.injector });
      else box.style.removeProperty('--mail-top');
    });
    afterNextRender(() => {
      this.hinge = window.matchMedia(HINGE_MEDIA);
      this.hinge.addEventListener('change', this.onLayout);
      window.addEventListener('resize', this.onLayout);
      /* The shell marks the rail on <html> only a frame after a turn (core/platform/nav-rail.ts): the layout follows the marks too. */
      this.marks = new MutationObserver(this.onLayout);
      this.marks.observe(document.documentElement, { attributes: true, attributeFilter: LAYOUT_MARKS });
      this.onLayout();
    });
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.searchTimer);
      this.observer?.disconnect();
      this.marks?.disconnect();
      this.hinge?.removeEventListener('change', this.onLayout);
      window.removeEventListener('resize', this.onLayout);
    });
  }

  /** Whether the hinge layout applies: the pose on a Duo the shell marked, as a PWA with its rail or inside a native app. */
  private readonly onLayout = (): void => {
    const root = document.documentElement;
    const duo = (root.hasAttribute('data-duo') && root.hasAttribute('data-nav-rail'))
      || (root.hasAttribute('data-host') && root.getAttribute('data-host-device') === 'duo');
    this.split.set(!this.desktop.active() && duo && !!this.hinge?.matches);
    this.fitSplit();
  };

  private fitSplit(): void {
    const box = this.box()?.nativeElement;
    if (!box || !this.split()) return;
    box.style.setProperty('--mail-top', `${Math.max(0, Math.round(box.getBoundingClientRect().top + window.scrollY))}px`);
  }

  /** Reads the first page for the shown choice; quiet keeps the rows in view meanwhile (as many as were shown). */
  async reload(quiet = false): Promise<void> {
    const version = ++this.version;
    const keep = quiet ? Math.min(100, Math.max(PAGE, this.rows().length)) : PAGE;
    if (!quiet) {
      this.ready.set(false);
      this.rows.set([]);
      this.nextCursor.set(null);
    }
    this.loading.set(true);
    try {
      const page = await this.crm.relations({ type: this.type(), segment: this.segment(), sort: this.sort(), q: this.query(), limit: keep, tag: this.tag() });
      if (version !== this.version || this.destroyed) return;
      this.rows.set(page.items);
      this.counts.set(page.counts);
      this.nextCursor.set(page.nextCursor);
      this.error.set(null);
      this.ready.set(true);
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed) return;
      this.error.set(messageOf(failure, 'De relaties konden niet worden geladen.'));
      if (!quiet) this.ready.set(true);
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore() || this.loading()) return;
    const version = this.version;
    this.loadingMore.set(true);
    try {
      const page = await this.crm.relations({ type: this.type(), segment: this.segment(), sort: this.sort(), q: this.query(), limit: PAGE, cursor, tag: this.tag() });
      if (version !== this.version || this.destroyed) return;
      const known = new Set(this.rows().map((row) => row.type + row.id));
      this.rows.update((rows) => [...rows, ...page.items.filter((row) => !known.has(row.type + row.id))]);
      this.nextCursor.set(page.nextCursor);
    } catch (failure: unknown) {
      if (version === this.version) this.ui.toast(messageOf(failure, 'Meer relaties laden is niet gelukt.'), 'err');
    } finally {
      this.loadingMore.set(false);
    }
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.reload(), value.trim() ? 260 : 0);
  }

  clearFilters(): void {
    clearTimeout(this.searchTimer);
    const hadQuery = !!this.query().trim();
    this.query.set('');
    if (this.type() !== 'ALL' || this.segment() !== 'ALL' || this.tag() !== null) {
      void this.router.navigate([], { queryParams: { soort: null, selectie: null, label: null }, queryParamsHandling: 'merge', replaceUrl: true });
      if (!hadQuery) return;
    }
    void this.reload();
  }

  countOf(type: InboxPartyType): number | string {
    return this.counts()?.[type] ?? '';
  }

  linkOf(row: CrmRelation): unknown[] {
    return relationLink(row.type, row.id);
  }

  timeOf(at: string): string {
    return rowTime(at, this.store.now());
  }

  /** The quiet line of a row: the status when it says something, then where they are (or their address). */
  whereOf(row: CrmRelation): string {
    return [statusLabel(row.status), row.meta ?? row.email].filter(Boolean).join(' · ');
  }

  /* ------------------------------------------------------------ selection and order */

  openFilter(event: Event | null): void {
    const rect = this.desktop.active() ? (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect() : undefined;
    this.filterMenu.set(rect ? { x: Math.max(8, rect.left), y: rect.bottom + 4 } : null);
  }

  filterItems(): ContextMenuItem[] {
    const active = this.tag();
    /* The most used labels, and the chosen one even when it is further down. */
    const labels = this.tags().filter((entry, index) => index < MENU_LABELS || entry.tag === active);
    return [
      ...SEGMENTS.map((entry) => ({ id: `segment:${entry.id}`, label: entry.label, checked: this.segment() === entry.id })),
      { id: 'sort:RECENT', label: 'Laatste contact eerst', checked: this.sort() === 'RECENT', divider: true },
      { id: 'sort:NAME', label: 'Op naam', checked: this.sort() === 'NAME' },
      ...labels.map((entry, index) => ({ id: `label:${entry.tag}`, label: `Label: ${entry.tag}`, checked: active === entry.tag, divider: index === 0, iconName: 'tag' })),
      { id: 'export', label: 'Deze lijst exporteren (CSV)', iconName: 'download', divider: true, disabled: this.exporting() },
      { id: 'new', label: 'Nieuwe klant', iconName: 'plus' },
      { id: 'new-contact', label: 'Nieuw contact', iconName: 'plus' },
    ];
  }

  pickFilter(id: string): void {
    this.filterMenu.set(false);
    if (id === 'export') { void this.export(); return; }
    if (id === 'new') { void this.newCustomer(); return; }
    if (id === 'new-contact') { this.contactSheet.set(true); return; }
    const at = id.indexOf(':');
    const kind = id.slice(0, at);
    const value = id.slice(at + 1);
    const queryParams = kind === 'segment'
      ? { selectie: SEGMENTS.find((entry) => entry.id === value)?.param ?? null }
      : kind === 'label' ? { label: this.tag() === value ? null : value }
      : { volgorde: value === 'NAME' ? 'naam' : null };
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /* ------------------------------------------------------------ labels, export, a new customer or contact */

  private async loadTags(): Promise<void> {
    try {
      const tags = await this.crm.tags();
      if (!this.destroyed) this.tags.set(tags);
    } catch { /* the list works without the labels' menu */ }
  }

  /** A card changed something the list shows (a note, a task, a label): the rows and the labels follow. */
  cardChanged(): void {
    void this.reload(true);
    void this.loadTags();
  }

  /** What is shown now (kind, selection, search, label) as a file for a spreadsheet. */
  async export(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    try {
      const blob = await this.crm.exportRelations({ type: this.type(), segment: this.segment(), q: this.query().trim(), tag: this.tag() });
      saveBlob(blob, `relaties-${todayIso(this.store.now())}.csv`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Exporteren is niet gelukt.'), 'err');
    } finally {
      this.exporting.set(false);
    }
  }

  async newCustomer(): Promise<void> {
    try {
      this.customerSheet.set({ countries: await this.sales.countries() });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het klantformulier kon niet worden geopend.'), 'err');
    }
  }

  customerSaved(customer: Customer): void {
    this.customerSheet.set(null);
    void this.reload(true);
    if (customer.id !== null) void this.router.navigate(relationLink('CUSTOMER', customer.id), { queryParamsHandling: 'preserve' });
  }

  /** A new contact is stored (the form said so): the list reads again and its card opens. */
  contactSaved(contact: Contact): void {
    this.contactSheet.set(false);
    void this.reload(true);
    void this.router.navigate(relationLink('CONTACT', contact.id), { queryParamsHandling: 'preserve' });
  }

  /* ------------------------------------------------------------ the phone's card */

  /** The phone's back from a card: the list it was opened from, or the list as the address says. */
  closeCard(): void {
    if (this.cameFromList) {
      this.cameFromList = false;
      this.location.back();
    } else {
      void this.router.navigate(['/mail/relaties'], { queryParamsHandling: 'preserve', replaceUrl: true });
    }
  }

  /** A row was tapped: back then returns to this list. */
  protected rememberList(event: Event): void {
    if (event.target instanceof Element && event.target.closest('.crm-rrow')) this.cameFromList = true;
  }
}
