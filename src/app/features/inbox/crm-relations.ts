import { CSV_TYPE, asFile, shareSupported } from '../../core/api/share';
import { MailFileShare } from './ui/mail-file-share';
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
import type { HostAction, HostMenuItem } from '../../core/platform/host';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { NavHistory } from '../../core/platform/nav-history-service';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { HybridActions } from '../../shared/hybrid-actions';
import { HostPage, menuRows } from '../../shared/host-page';
import { keyContext } from '../../shared/key-context';
import { Ui } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { CustomerSheet } from '../customers/customer-sheet';
import { ClaudeSeat } from './claude/claude-seat';
import { CrmCard } from './crm-card';
import { chatTime, markCut, watchCut, watchLargeTitle } from './ui/mail-kit';
import { MailCrmStyles } from './crm/crm-styles';
import { TO_ANSWER, relationLink, statusLabel, typeOfWord } from './crm-model';
import { InboxAvatar } from './inbox-avatar';
import { todayIso } from './inbox-model';
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';
import { MailFrame } from './ui/mail-frame';
import { MailIcon } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem } from './ui/mail-overlay';

const PAGE = 50;
/** The most relations the server gives in one answer. */
const MAX_PAGE = 100;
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

/** The joined screen of two panes: the list and every card beside it count as one native screen (NavHistory.join). */
const JOINED = [{ path: '/mail/relaties', below: true }] as const;

/**
 * The relations of the CRM (/mail/relaties, /mail/relaties/<klant|leverancier|prospect|contact>/<id>): every
 * customer, supplier, prospect and contact the ERP knows, the ones we last had contact with first, each with what
 * waits (a conversation on us, a task, a quote on them). Emre, 2026-12-07: "het moet echt een CRM systeem worden".
 *
 * Round 9 (web-architecture 8.3): one frame in every layout (MailFrame, span 'split'). The list in the list slot: a head
 * with the title, Selectie en volgorde, Nieuwe relatie (a desk keeps its search field under it; touch opens search in
 * the head's place, and the large title scrolls under the head, which then shows it on glass); one row of kind chips
 * with counts; rows of 72 px with a 52 mark and ONE figure per row on every layout (figureOf). The card (CrmCard,
 * mode 'page') in the main slot: beside the list with two panes (a row replaces the card, no history step), a pushed
 * level with one pane (back to the list, the frame's edge swipe too). Nothing here depends on the layout around the
 * frame, a slot or the list; the leaf controls do (a back chevron only with one pane).
 *
 * Two panes are one native screen: the descriptor (no native title, each column has its own head), the list and its
 * cards join one screen (NavHistory.join). What is shown is in the address: ?soort= (klanten, prospects,
 * leveranciers, contacten), ?selectie= (contact, open, opvolgen, stil, nieuw), ?volgorde=naam, ?label=. The
 * selection's menu also exports what is shown (a CSV) and makes a new customer or a new contact with the ERP's own
 * forms. Rules in crm/crm-relations.scss (and crm/crm-base.scss through MailCrmStyles).
 */
@Component({
  selector: 'app-crm-relations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '(click)': 'rememberList($event)', '(window:keydown)': 'onKey($event)' },
  imports: [HybridActions, NgTemplateOutlet, RouterLink, MailCrmStyles, MailFrame, MailIcon, InboxAvatar, CrmCard, CustomerSheet, ContactSheet, HostPage, ClaudeSeat],
  templateUrl: './crm-relations.html',
  styleUrl: './crm/crm-relations.scss',
})
export class CrmRelations {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly bridge = inject(HostBridge);
  readonly layout = inject(MailLayout);
  private readonly overlay = inject(MailOverlay);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly history = inject(NavHistory);
  private readonly ret = inject(WorkspaceReturn);
  private readonly injector = inject(Injector);
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  private readonly listBox = viewChild<ElementRef<HTMLElement>>('listBox');
  private readonly cardBox = viewChild<ElementRef<HTMLElement>>('cardBox');
  private readonly largeTitle = viewChild<ElementRef<HTMLElement>>('largetitle');
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchinput');
  private readonly chipRow = viewChild<ElementRef<HTMLElement>>('chips');
  /** The card on screen: the descriptors carry its actions and its menu. */
  readonly cardRef = viewChild(CrmCard);

  /** The relation in the address, bound by the router. */
  readonly kind = input<string | undefined>();
  readonly id = input<string | undefined>();
  readonly opened = computed(() => {
    const type = typeOfWord(this.kind());
    const id = Number(this.id());
    return type && Number.isInteger(id) && id > 0 ? { type, id } : null;
  });
  /** The open relation's name, for the one-pane head (the card tells it once it has loaded). */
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
  /** The label the list is narrowed to (?label=), and every label in use with how many relations carry it. */
  readonly tag = signal<string | null>(null);
  readonly tags = signal<{ tag: string; count: number }[]>([]);
  readonly exporting = signal(false);
  /** The ERP's own new-customer form, opened from the menu. */
  readonly customerSheet = signal<{ countries: Country[] } | null>(null);
  /** The form of a new contact, opened from the menu or from the empty list of contacts. */
  readonly contactSheet = signal(false);
  /** Touch: the search field stands in the head's place. */
  readonly searchOpen = signal(false);
  /** Touch: the large title has scrolled under the head, which shows it on glass. */
  readonly collapsed = signal(false);
  /** One pane: the card's name has scrolled under its head, which then names it. */
  readonly cardCollapsed = signal(false);

  readonly beside = computed(() => this.layout.panes() === 2);
  readonly compact = computed(() => this.layout.state() === 'compact');
  /** Two panes and a card open: another row replaces it (Back never walks through cards, decision 25). */
  readonly rowReplaces = computed(() => this.beside() && this.opened() !== null);
  /** The rows' mark: 52, 40 in compact height, 44 in the open Duo's 288 px list (SPEC-visual 2.5). */
  readonly markSize = computed(() => (this.compact() ? 40 : this.layout.state() === 'duo-up' ? 44 : 52));
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  readonly narrowed = computed(() => !!this.query().trim() || this.type() !== 'ALL' || this.segment() !== 'ALL' || this.tag() !== null);
  /** A selection, an order or a label is chosen: the Selectie button shows it. */
  readonly selecting = computed(() => this.segment() !== 'ALL' || this.sort() !== 'RECENT' || this.tag() !== null);
  readonly segmentLabel = computed(() => (this.segment() === 'ALL' ? null : SEGMENTS.find((entry) => entry.id === this.segment())?.label ?? null));
  /** The chip Contacten alone, nothing searched or selected: an empty list then means there are no contacts yet. */
  readonly contactsOnly = computed(() => this.type() === 'CONTACT' && !this.query().trim() && this.segment() === 'ALL' && this.tag() === null);
  /** Every relation of the shown search and selection, for the chip Alle. */
  readonly total = computed(() => {
    const counts = this.counts();
    return counts ? TYPES.reduce((sum, entry) => sum + (counts[entry.id] ?? 0), 0) : null;
  });
  /** The chosen kind in one word (compact height shows it beside the title). */
  readonly kindWord = computed(() => TYPES.find((entry) => entry.id === this.type())?.label ?? 'Alle');

  /* ------------------------------------------------------------ the native host's descriptors (web-architecture 9.1) */

  /** One pane, the list: Relaties as a mail root, Selectie as a native menu of ticked rows, the list's own '…'. */
  readonly listHost = computed<HostPageInput>(() => ({
    title: 'Relaties',
    largeTitle: false,
    back: mailRootBack(this.bridge, this.ret),
    accessory: composeAction(this.hasMailbox()),
    actions: [this.selectAction()],
    menu: this.listRows(),
    ...mailWorkspace(this.bridge, this.store.summary(), 'relations'),
  }));

  /** One pane, the card: its name, back to Relaties, Mail, and the card's '…'. */
  readonly cardHost = computed<HostPageInput>(() => ({
    title: this.openName() || 'Relatie',
    largeTitle: false,
    back: { label: 'Relaties', url: '' },
    actions: this.cardActions(),
    menu: this.cardMenu(),
    tabBar: 'hidden',
  }));

  /**
   * Two panes, one native screen: a large title the web draws in its list column (so the native bar shows none and is
   * never condensed), the mail root's back and compose, the mail tabs. The web heads show their titles only there (9.2),
   * so the bar carries the list's Selectie always, then the open card's Mail; its '…' holds the open card's rows, then
   * the list's own (export, a new customer or contact) and Instellingen (round 9 review F2; the search field is the
   * list's first row).
   */
  readonly splitHost = computed<HostPageInput>(() => {
    const card: HostMenuItem[] = this.opened() ? this.cardMenu() : [];
    if (card.length) card.push({ separator: true });
    return {
      title: 'Relaties',
      largeTitle: true,
      back: mailRootBack(this.bridge, this.ret),
      accessory: composeAction(this.hasMailbox()),
      actions: [this.selectAction(), ...(this.opened() ? this.cardActions() : [])],
      menu: [...card, ...this.listRows()],
      ...mailWorkspace(this.bridge, this.store.summary(), 'relations'),
    };
  });

  /** The descriptor of what is in front: the split with two panes, else the card or the list. */
  readonly host = computed<HostPageInput>(() => (this.beside() ? this.splitHost() : this.opened() ? this.cardHost() : this.listHost()));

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
    /* Two panes are one native screen: the list and its cards count as one while they stand; a turn to one pane parts
       them again (the release on the open page), leaving keeps them joined (NavHistory.join, web-architecture 9.3). */
    effect((onCleanup) => {
      if (!this.beside()) return;
      const release = this.history.join(JOINED);
      onCleanup(release);
    });
    /* The next page loads before the end of the list is reached: the sentinel is watched against the list's own scroller,
       anew after every read (an end reached while the rows were being read again asks for nothing by itself). */
    afterRenderEffect(() => {
      this.rows();
      const sentinel = this.more()?.nativeElement;
      const root = this.listBox()?.nativeElement ?? null;
      this.observer?.disconnect();
      this.observer = null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void this.loadMore();
      }, { root, rootMargin: '240px' });
      this.observer.observe(sentinel);
    });
    /* Touch: the large title, once under the head, makes the head show it on glass. */
    effect((onCleanup) => {
      const stop = watchLargeTitle(this.largeTitle()?.nativeElement, this.listBox()?.nativeElement, this.listBox()?.nativeElement.parentElement?.querySelector<HTMLElement>(':scope > .crm-head'), (value) => this.collapsed.set(value));
      onCleanup(stop);
    });
    /* The chips' end fades while more follows: on scroll, and when the counts, the chosen chips or the width change. */
    effect((onCleanup) => onCleanup(watchCut(this.chipRow()?.nativeElement)));
    afterRenderEffect(() => {
      this.counts();
      this.segmentLabel();
      this.tag();
      this.layout.state();
      markCut(this.chipRow()?.nativeElement);
    });
    /* One pane: the card's head names the relation once the card's own name has scrolled under it. */
    effect((onCleanup) => {
      const box = this.cardBox()?.nativeElement;
      if (!box) return;
      const mark = (): void => {
        const name = box.querySelector<HTMLElement>('.crm-card__name');
        const head = box.parentElement?.querySelector<HTMLElement>(':scope > .crm-head');
        const under = !!name && name.getBoundingClientRect().bottom < (head?.getBoundingClientRect().bottom ?? 0) + 4;
        if (under !== this.cardCollapsed()) this.cardCollapsed.set(under);
      };
      box.addEventListener('scroll', mark, { passive: true });
      onCleanup(() => box.removeEventListener('scroll', mark));
    });
    effect(() => {
      if (!this.opened()) untracked(() => { this.openName.set(''); this.cardCollapsed.set(false); });
    });
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.searchTimer);
      this.observer?.disconnect();
    });
  }

  /** Reads the first page for the shown choice; quiet keeps the rows in view meanwhile (as many as were shown). */
  async reload(quiet = false): Promise<void> {
    const version = ++this.version;
    const keep = quiet ? Math.max(PAGE, this.rows().length) : PAGE;
    const asked = { type: this.type(), segment: this.segment(), sort: this.sort(), q: this.query(), tag: this.tag() };
    if (!quiet) {
      this.ready.set(false);
      this.rows.set([]);
      this.nextCursor.set(null);
    }
    this.loading.set(true);
    try {
      let page = await this.crm.relations({ ...asked, limit: Math.min(MAX_PAGE, keep) });
      /* More were shown than one answer holds: read on, or the list jumps up. Not the old rows and cursor after the new
         ones: the cursor counts places, and every relation that came or went would shift them. */
      for (let read = MAX_PAGE; read < keep && page.nextCursor && version === this.version && !this.destroyed; read += MAX_PAGE) {
        const next = await this.crm.relations({ ...asked, limit: Math.min(MAX_PAGE, keep - read), cursor: page.nextCursor });
        const known = new Set(page.items.map((row) => row.type + row.id));
        page = { ...next, items: [...page.items, ...next.items.filter((row) => !known.has(row.type + row.id))] };
      }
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

  /** Touch: the search field takes the head's place, the keyboard comes up. */
  openSearch(): void {
    this.searchOpen.set(true);
    afterNextRender(() => this.searchField()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Touch: "Annuleer" puts the head back and the whole list with it. */
  closeSearch(): void {
    this.searchOpen.set(false);
    if (this.query()) this.search('');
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

  countOf(type: InboxPartyType): number | null {
    return this.counts()?.[type] ?? null;
  }

  linkOf(row: CrmRelation): unknown[] {
    return relationLink(row.type, row.id);
  }

  isOpen(row: CrmRelation): boolean {
    const open = this.opened();
    return !!open && open.type === row.type && open.id === row.id;
  }

  timeOf(at: string): string {
    return chatTime(at, this.store.now());
  }

  /** The quiet line of a row: the status when it says something, then where they are (or their address). */
  whereOf(row: CrmRelation): string {
    return [statusLabel(row.status), row.meta ?? row.email].filter(Boolean).join(' · ');
  }

  /**
   * The one figure a row ends with (Emre's rule: tint the figure, no glyph groups): a conversation that waits on us
   * first ('2 open', tinted), else a quote that waits on them, else the tasks.
   */
  figureOf(row: CrmRelation): { text: string; open: boolean } | null {
    if (row.openThreads > 0) return { text: `${row.openThreads} open`, open: true };
    if (row.openQuotes > 0) return { text: `${row.openQuotes} ${row.openQuotes === 1 ? 'offerte' : 'offertes'}`, open: false };
    if (row.openTasks > 0) return { text: `${row.openTasks} ${row.openTasks === 1 ? 'taak' : 'taken'}`, open: false };
    return null;
  }

  /* ------------------------------------------------------------ selection and order */

  /** The choices of Selectie: who (one ticked), the order (one ticked) and the labels (the chosen one ticked); the host's native menu. */
  selectionItems(): MailMenuItem[] {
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

  /**
   * The head's menu. With a rail (a desk, the open Duo held sideways, compact) it is "Selectie en volgorde": who, the
   * order, the labels as a submenu, the export. Without one (the stack, the open Duo upright) it is the head's "…":
   * the same as three submenus, then Instellingen and the way to the ERP (the Chats head's rule). Compact height adds
   * the kinds on top (its chips stand behind this button).
   */
  menuItems(): MailMenuItem[] {
    const active = this.tag();
    const segments: MailMenuItem[] = SEGMENTS.map((entry) => ({ id: `segment:${entry.id}`, label: entry.label, checked: this.segment() === entry.id }));
    const orders: MailMenuItem[] = [
      { id: 'sort:RECENT', label: 'Laatste contact eerst', checked: this.sort() === 'RECENT' }, { id: 'sort:NAME', label: 'Op naam', checked: this.sort() === 'NAME' },
    ];
    const labels: MailMenuItem[] = this.tags().filter((entry, index) => index < MENU_LABELS * 2 || entry.tag === active)
      .map((entry) => ({ id: `label:${entry.tag}`, label: entry.tag, hint: String(entry.count), checked: active === entry.tag }));
    const items: MailMenuItem[] = [];
    if (this.compact()) {
      items.push({ id: 'kind:ALL', label: 'Alle', checked: this.type() === 'ALL' });
      items.push(...TYPES.map((entry) => ({ id: `kind:${entry.id}`, label: entry.label, hint: String(this.countOf(entry.id) ?? ''), checked: this.type() === entry.id })));
    }
    const exportRow: MailMenuItem = { id: 'export', label: 'Exporteren (CSV)', iconName: 'download', divider: true, disabled: this.exporting() };
    const shareRow: MailMenuItem = { id: 'export-share', label: 'CSV delen', iconName: 'share', disabled: this.exporting() };
    if (this.layout.rail()) {
      items.push(...segments.map((item, index) => ({ ...item, divider: index === 0 && items.length > 0 })));
      items.push(...orders.map((item, index) => ({ ...item, divider: index === 0 })));
      if (labels.length) items.push({ id: 'labels', label: 'Label', iconName: 'tag', divider: true, children: labels });
      items.push(exportRow);
      if (this.csvShare) items.push(shareRow);
    } else {
      items.push({ id: 'segments', label: 'Selectie', iconName: 'filter', hint: this.segmentLabel() ?? undefined, divider: items.length > 0, children: segments });
      items.push({ id: 'orders', label: 'Volgorde', iconName: 'clock', hint: this.sort() === 'NAME' ? 'Op naam' : undefined, children: orders });
      if (labels.length) items.push({ id: 'labels', label: 'Label', iconName: 'tag', hint: active ?? undefined, children: labels });
      items.push(exportRow);
      if (this.csvShare) items.push(shareRow);
      items.push({ id: 'settings', label: 'Instellingen', iconName: 'settings', divider: true });
      items.push({ id: 'erp', label: 'Naar de ERP', iconName: 'erp' });
    }
    return items;
  }

  /** The head's Selectie (rail) or "…" (no rail), at its button; the host's Selectie (a host without submenus) at a point. */
  async openSelect(event: Event | null): Promise<void> {
    const anchor = (event?.currentTarget as Element | null) ?? { x: 24, y: 96 };
    const id = await this.overlay.menu({ items: event ? this.menuItems() : this.selectionItems(), anchor, title: 'Selectie en volgorde', align: 'start', host: !event });
    if (id) this.pickFilter(id);
  }

  /** "Nieuwe relatie": the ERP's own forms of a customer or a contact (a prospect and a supplier are made in the ERP). */
  async openNew(event: Event): Promise<void> {
    const id = await this.overlay.menu({
      items: [{ id: 'new', label: 'Nieuwe klant', iconName: 'customers' }, { id: 'new-contact', label: 'Nieuw contact', iconName: 'person' }],
      anchor: event.currentTarget as Element, title: 'Nieuwe relatie',
    });
    if (id) this.pickFilter(id);
  }

  pickFilter(id: string): void {
    if (id === 'export') { void this.export(); return; }
    if (id === 'export-share') { this.shareExport(); return; }
    if (id === 'new') { void this.newCustomer(); return; }
    if (id === 'new-contact') { this.contactSheet.set(true); return; }
    if (id === 'settings') { void this.router.navigate(['/mail/instellingen']); return; }
    if (id === 'erp') { void this.router.navigate(['/dashboard']); return; }
    const at = id.indexOf(':');
    const kind = id.slice(0, at);
    const value = id.slice(at + 1);
    if (at < 0 || !['segment', 'label', 'sort', 'kind'].includes(kind)) return;
    const queryParams = kind === 'segment'
      ? { selectie: SEGMENTS.find((entry) => entry.id === value)?.param ?? null }
      : kind === 'label' ? { label: this.tag() === value ? null : value }
      : kind === 'kind' ? { soort: TYPES.find((entry) => entry.id === value)?.param ?? null }
      : { volgorde: value === 'NAME' ? 'naam' : null };
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /* ------------------------------------------------------------ the host's actions */

  /** A native item of what is in front: the split's, the card's or the list's. */
  hostAction(event: HostActionEvent): void {
    if (this.beside()) this.splitAction(event);
    else if (this.opened()) this.cardAction(event);
    else this.listAction(event);
  }

  /** The list's native items: compose, Selectie (its rows, or the parent from a host without submenus), the '…'. */
  listAction(event: HostActionEvent): void {
    switch (event.id) {
      case 'compose': this.store.compose(); break;
      case 'select': void this.openSelect(null); break;
      case 'refresh': event.finish(this.refresh()); break;
      default: this.pickFilter(event.id);
    }
  }

  /** The card's native items: back, Mail, and the card's own '…' rows. */
  cardAction(event: HostActionEvent): void {
    const card = this.cardRef();
    if (event.id === 'back') { this.closeCard(); return; }
    if (event.id === 'refresh') { event.finish(Promise.all([card?.load(true), this.refresh()])); return; }
    if (event.id === 'compose') { this.store.compose(); return; }
    if (!card) return;
    if (event.id === 'mail') {
      const data = card.card();
      if (data && card.canMail(data)) card.mail(data);
      return;
    }
    card.pickMore(event.id, true);
  }

  /** The split's native items: compose and refresh for both columns, Selectie and the list's own rows, the rest is the open card's. */
  splitAction(event: HostActionEvent): void {
    if (event.id === 'refresh') { event.finish(Promise.all([this.refresh(), this.cardRef()?.load(true)])); return; }
    if (event.id === 'compose') { this.store.compose(); return; }
    if (event.id === 'back') return;
    if (event.id === 'select' || event.id === 'settings' || event.id.includes(':') || LIST_ROWS.some((row) => row.id === event.id)) { this.listAction(event); return; }
    this.cardAction(event);
  }

  /** A refresh: the counts, the rows as many as shown, the labels. */
  private refresh(): Promise<unknown> {
    return Promise.all([this.store.poll(), this.reload(true), this.loadTags()]);
  }

  /** The list's Selectie as a native menu of ticked rows (who, the order, the labels). */
  private selectAction(): HostAction {
    return { id: 'select', label: 'Selectie', symbol: this.selecting() ? MAIL_SYMBOLS.filterOn : MAIL_SYMBOLS.filter, children: menuRows(this.selectionItems()) };
  }

  /** The list's own '…' rows: the export, a new customer or contact, Instellingen. */
  private listRows(): HostMenuItem[] {
    return [...LIST_ROWS.map((row): HostMenuItem => ({ ...row, disabled: row.id === 'export' && this.exporting() })), { separator: true },
      { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings }];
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

  /** Delen of the same CSV (fetched on the tap; a toast offers "Nu delen" when that took too long). */
  readonly csvShare = shareSupported(CSV_TYPE);
  private readonly fileShare = inject(MailFileShare);

  shareExport(): void {
    const filters = { type: this.type(), segment: this.segment(), q: this.query().trim(), tag: this.tag() };
    const name = `relaties-${todayIso(this.store.now())}.csv`;
    void this.fileShare.shareMade(`relations:${JSON.stringify(filters)}`, async () => [asFile(await this.crm.exportRelations(filters), name, CSV_TYPE)], name);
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
    if (customer.id !== null) void this.router.navigate(relationLink('CUSTOMER', customer.id), { queryParamsHandling: 'preserve', replaceUrl: this.rowReplaces() });
  }

  /** A new contact is stored (the form said so): the list reads again and its card opens. */
  contactSaved(contact: Contact): void {
    this.contactSheet.set(false);
    void this.reload(true);
    void this.router.navigate(relationLink('CONTACT', contact.id), { queryParamsHandling: 'preserve', replaceUrl: this.rowReplaces() });
  }

  /* ------------------------------------------------------------ keys (desk) */

  /**
   * A desk's "/" goes to the search field (its key hint says so), as on Chats: never while typing, never under a menu
   * or a sheet, never with a modifier (round 9 review F4). The app's own "/" is off in the bare mail shell.
   */
  protected onKey(event: KeyboardEvent): void {
    if (event.key !== '/' || !this.desktop.active() || event.defaultPrevented || event.altKey) return;
    const context = keyContext(event, null);
    if (context.typing || context.overlayOpen || context.mod) return;
    const field = this.searchField()?.nativeElement;
    if (!field) return;
    event.preventDefault();
    field.focus();
    field.select();
  }

  /* ------------------------------------------------------------ the card as a pushed level */

  /** Back from a card (one pane: its chevron, the frame's edge swipe, the host's back): the list it was opened from. */
  closeCard(): void {
    if (this.cameFromList && !this.beside()) {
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
