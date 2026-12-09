import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterRenderEffect, computed, effect, inject, input, signal, untracked,
  viewChild,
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
import type { HostAction, HostMenuItem } from '../../core/platform/host';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { NavHistory } from '../../core/platform/nav-history-service';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { HostPage, menuRows } from '../../shared/host-page';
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
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';

const PAGE = 50;
/** How many labels the selection's menu lists (the most used first): the menu stays short enough for a phone held sideways. */
const MENU_LABELS = 5;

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

/** The rows of the list's own menu ('…'): what the selection's web sheet ends with, as native rows. */
const LIST_ROWS: readonly { id: string; label: string; icon: string }[] = [
  { id: 'export', label: 'Exporteren (CSV)', icon: 'download' },
  { id: 'new', label: 'Nieuwe klant', icon: 'plus' },
  { id: 'new-contact', label: 'Nieuw contact', icon: 'plus' },
];

/** The joined screen of the mail split: the list and every card beside it count as one native screen (NavHistory.join). */
const JOINED = [{ path: '/mail/relaties', below: true }] as const;

/**
 * The relations of the CRM (/mail/relaties, /mail/relaties/<klant|leverancier|prospect|contact>/<id>): every
 * customer, supplier, prospect and contact the ERP knows, the ones we last had contact with first, each with what
 * waits (a conversation on us, a task, a quote on them). Emre, 2026-12-07: "het moet echt een CRM systeem worden".
 *
 * Desk: the list beside the open relation's card, like the chats. Phone: the list, the card as the next screen. On an
 * open iPhone Duo (MailLayout.split, round 8) the list and the card stand side by side: held sideways they meet on the
 * hinge, upright the list is a 320 px column. That split is one native screen: the page publishes its descriptor
 * through [hostPage] (no native title, each column its own glass header), its list and its cards join one screen
 * (NavHistory.join), and a card tapped beside another replaces it. Enrosed Mail's detail web view (role 'detail')
 * shows a card alone, never the list. One route serves every address (mail.routes.ts). What is shown is in the
 * address: ?soort= (klanten, prospects, leveranciers, contacten), ?selectie= (contact, open, opvolgen, stil, nieuw),
 * ?volgorde=naam, ?label= (a label of the CRM's own). The selection's menu also exports what is shown (a CSV for a
 * spreadsheet) and makes a new customer or a new contact (the accountant, a carrier) with the ERP's own forms. Every
 * phone screen publishes its own host descriptor (decision 3). Rules in crm.scss and crm-duo.scss.
 */
@Component({
  selector: 'app-crm-relations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '(click)': 'rememberList($event)' },
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Skeleton, LoadError, ContextMenu, InboxAvatar, CrmCard, CustomerSheet, ContactSheet, HostPage],
  templateUrl: './crm-relations.html',
  styleUrls: ['./crm.scss', './crm-duo.scss'],
})
export class CrmRelations {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly bridge = inject(HostBridge);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly history = inject(NavHistory);
  private readonly ret = inject(WorkspaceReturn);
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  private readonly listBox = viewChild<ElementRef<HTMLElement>>('listBox');
  /** The card on screen (phone, split or detail): the descriptors carry its actions and its menu. */
  private readonly cardRef = viewChild(CrmCard);
  /** The open iPhone Duo's split: 'hinge' held sideways, 'wide' upright, null one level at a time (MailLayout). */
  readonly split = inject(MailLayout).split;
  /** Enrosed Mail's detail web view: a card alone (or a calm empty block), never the list. */
  readonly detail = this.bridge.role === 'detail';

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
  /** A selection, an order or a label is chosen: the Selectie button shows it. */
  readonly selecting = computed(() => this.segment() !== 'ALL' || this.sort() !== 'RECENT' || this.tag() !== null);
  readonly segmentLabel = computed(() => (this.segment() === 'ALL' ? null : SEGMENTS.find((entry) => entry.id === this.segment())?.label ?? null));
  /** The chip Contacten alone, nothing searched or selected: an empty list then means there are no contacts yet. */
  readonly contactsOnly = computed(() => this.type() === 'CONTACT' && !this.query().trim() && this.segment() === 'ALL' && this.tag() === null);

  /* ------------------------------------------------------------ the native host's descriptors (decision 3) */

  /** The phone's list: Relaties as a mail root, Selectie as a native menu of ticked rows, the list's own '…'. */
  readonly listHost = computed<HostPageInput>(() => ({
    title: 'Relaties',
    back: mailRootBack(this.bridge, this.ret),
    accessory: composeAction(this.hasMailbox()),
    actions: [{
      id: 'select', label: 'Selectie', symbol: this.selecting() ? MAIL_SYMBOLS.filterOn : MAIL_SYMBOLS.filter, children: menuRows(this.selectionItems()),
    }],
    menu: [...LIST_ROWS.map((row): HostMenuItem => ({ ...row, disabled: row.id === 'export' && this.exporting() })), { separator: true },
      { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings }],
    ...mailWorkspace(this.bridge, this.store.summary(), 'relations'),
    refreshable: true,
  }));

  /** The phone's card: its name, back to Relaties (none in Enrosed Mail's detail column), Mail, and the card's '…'. */
  readonly cardHost = computed<HostPageInput>(() => ({
    title: this.openName() || 'Relatie',
    back: this.detail ? null : { label: 'Relaties', url: '' },
    actions: this.cardActions(),
    menu: this.cardMenu(),
    tabBar: 'hidden',
    refreshable: true,
  }));

  /**
   * The split, one native screen: a large title the web draws in its list column (so the native bar shows none and is
   * never condensed), the mail root's back and compose, the open card's Mail and '…', the mail tabs.
   */
  readonly splitHost = computed<HostPageInput>(() => ({
    title: 'Relaties',
    largeTitle: true,
    back: mailRootBack(this.bridge, this.ret),
    accessory: composeAction(this.hasMailbox()),
    actions: this.opened() ? this.cardActions() : [],
    menu: this.opened() ? this.cardMenu() : [],
    ...mailWorkspace(this.bridge, this.store.summary(), 'relations'),
    refreshable: true,
  }));

  /** Enrosed Mail's detail column without a relation: a calm empty page, no title, no tabs. */
  readonly emptyHost: HostPageInput = { title: '', largeTitle: false, tabBar: 'hidden' };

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
    /* The split is one native screen: the list and its cards count as one while it stands; a turn to one column parts
       them again (the release on the open page), leaving keeps them joined (NavHistory.join). */
    const joined = computed(() => this.split() !== null);
    effect((onCleanup) => {
      if (!joined()) return;
      const release = this.history.join(JOINED);
      onCleanup(release);
    });
    /* The next page loads before the end of the list is reached. On a desk and in the split the rows scroll in a box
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
    /* The split's list column: its header is glass from the start, with its hairline once rows run under it. */
    afterRenderEffect((onCleanup) => {
      const list = this.listBox()?.nativeElement;
      const head = list?.querySelector<HTMLElement>('.crm-colhead');
      if (!list || !head) return;
      const mark = (): void => { head.classList.toggle('is-stuck', list.scrollTop > 1); };
      mark();
      list.addEventListener('scroll', mark, { passive: true });
      onCleanup(() => list.removeEventListener('scroll', mark));
    });
    effect(() => {
      if (!this.opened()) untracked(() => this.openName.set(''));
    });
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.searchTimer);
      this.observer?.disconnect();
    });
  }

  /** Reads the first page for the shown choice; quiet keeps the rows in view meanwhile (as many as were shown). */
  async reload(quiet = false): Promise<void> {
    /* Enrosed Mail's detail column never shows the list. */
    if (this.detail) return;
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

  /**
   * The one figure a phone row ends with (Emre's rule: tint the figure, no glyph groups): a conversation that waits on
   * us first ('2 open', tinted), else a quote that waits on them, else the tasks.
   */
  figureOf(row: CrmRelation): { text: string; open: boolean } | null {
    if (row.openThreads > 0) return { text: `${row.openThreads} open`, open: true };
    if (row.openQuotes > 0) return { text: `${row.openQuotes} ${row.openQuotes === 1 ? 'offerte' : 'offertes'}`, open: false };
    if (row.openTasks > 0) return { text: `${row.openTasks} ${row.openTasks === 1 ? 'taak' : 'taken'}`, open: false };
    return null;
  }

  /* ------------------------------------------------------------ selection and order */

  openFilter(event: Event | null): void {
    const rect = this.desktop.active() ? (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect() : undefined;
    this.filterMenu.set(rect ? { x: Math.max(8, rect.left), y: rect.bottom + 4 } : null);
  }

  /** The choices of Selectie: who (one ticked), the order (one ticked) and the labels (the chosen one ticked). */
  selectionItems(): ContextMenuItem[] {
    const active = this.tag();
    /* The most used labels, and the chosen one even when it is further down. */
    const labels = this.tags().filter((entry, index) => index < MENU_LABELS || entry.tag === active);
    return [
      ...SEGMENTS.map((entry) => ({ id: `segment:${entry.id}`, label: entry.label, checked: this.segment() === entry.id })),
      { id: 'sort:RECENT', label: 'Laatste contact eerst', checked: this.sort() === 'RECENT', divider: true },
      { id: 'sort:NAME', label: 'Op naam', checked: this.sort() === 'NAME' },
      ...labels.map((entry, index) => ({ id: `label:${entry.tag}`, label: `Label: ${entry.tag}`, checked: active === entry.tag, divider: index === 0, iconName: 'tag' })),
    ];
  }

  /** The web's own sheet of Selectie (the phone's button, a host that draws no submenus): the choices, then the list's own rows. */
  filterItems(): ContextMenuItem[] {
    return [
      ...this.selectionItems(),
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
    if (at < 0 || !['segment', 'label', 'sort'].includes(kind)) return;
    const queryParams = kind === 'segment'
      ? { selectie: SEGMENTS.find((entry) => entry.id === value)?.param ?? null }
      : kind === 'label' ? { label: this.tag() === value ? null : value }
      : { volgorde: value === 'NAME' ? 'naam' : null };
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /* ------------------------------------------------------------ the host's actions */

  /** The phone list's native items: compose, Selectie (its rows, or the parent from a host without submenus), the '…'. */
  listAction(event: HostActionEvent): void {
    switch (event.id) {
      case 'compose': this.store.compose(); break;
      case 'select': this.openFilter(null); break;
      case 'settings': void this.router.navigate(['/mail/instellingen']); break;
      case 'refresh': event.finish(this.refresh()); break;
      default: this.pickFilter(event.id);
    }
  }

  /** The phone card's native items: Mail, and the card's own '…' rows. */
  cardAction(event: HostActionEvent): void {
    const card = this.cardRef();
    if (event.id === 'refresh') { event.finish(Promise.all([card?.load(true), this.refresh()])); return; }
    if (event.id === 'compose') { this.store.compose(); return; }
    if (!card) return;
    if (event.id === 'mail') {
      const data = card.card();
      if (data && card.canMail(data)) card.mail(data);
      return;
    }
    card.pickMore(event.id);
  }

  /** The split's native items: compose and refresh for both columns, the rest is the open card's. */
  splitAction(event: HostActionEvent): void {
    if (event.id === 'refresh') { event.finish(Promise.all([this.refresh(), this.cardRef()?.load(true)])); return; }
    if (event.id === 'compose') { this.store.compose(); return; }
    if (event.id === 'back') return;
    this.cardAction(event);
  }

  /** Pull to refresh: the counts, the rows as many as shown, the labels. */
  private refresh(): Promise<unknown> {
    return Promise.all([this.store.poll(), this.reload(true), this.loadTags()]);
  }

  /** The card's one native action: Mail, greyed while it has no address or no mailbox is connected. */
  private cardActions(): HostAction[] {
    const card = this.cardRef();
    const data = card?.card() ?? null;
    return [{ id: 'mail', label: 'Mail', symbol: MAIL_SYMBOLS.mail, disabled: !card || !data || !card.canMail(data) }];
  }

  /** The card's '…' as native rows (CrmCard.moreItems). */
  private cardMenu(): HostMenuItem[] {
    const card = this.cardRef();
    return card ? menuRows(card.moreItems()) : [];
  }

  /* ------------------------------------------------------------ labels, export, a new customer or contact */

  private async loadTags(): Promise<void> {
    if (this.detail) return;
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
