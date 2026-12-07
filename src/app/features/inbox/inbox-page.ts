import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input,
  signal, untracked, viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  InboxApi, type InboxFilter, type InboxMoment, type InboxOwnerFilter, type InboxPartyType, type InboxState, type InboxThreadDetail,
  type InboxThreadRow,
} from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { IosTabbar } from '../../shared/ios-tabbar';
import { keyContext } from '../../shared/key-context';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { SwipeActions } from '../../shared/swipe-actions';
import { Ui } from '../../shared/ui';
import { TOPIC_LABEL, relationLink } from './crm-model';
import { InboxAvatar } from './inbox-avatar';
import {
  STATE_LABEL, STATE_TONE, momentFacts, momentIcon, momentRoute, momentTitle, momentTone, rowTime, threadName,
} from './inbox-model';

/** How many of a contact's ERP moments stand above its conversations before "Alles". */
const MOMENTS_SHOWN = 3;
import { InboxThread } from './inbox-thread';
import { FOLDERS, KINDS, MailStore, folderOf, folderState, kindOf, type MailFolder } from './mail-store';

const OWNER_KEY = 'enrosed.inbox.owner';
const PAGE = 40;

/**
 * The unfolded iPhone Duo held sideways (the hinge rule of styles/nav-rail.scss and host-r5): the one phone pose with
 * room for the list and a conversation side by side. They meet on the hinge, 475.5 px from the page's left edge.
 */
const HINGE_MEDIA = '(hover: none) and (orientation: landscape) and (min-width: 860px) and (max-width: 960px) and (min-height: 560px)';

interface Scope { type: InboxPartyType; id: number; name: string | null }

/** How long a customer's mail may wait before its row says so. */
const LATE_MS = 48 * 3_600_000;

/**
 * The conversations of the mail app (/mail, /mail/<id>): the mail of every connected mailbox, each conversation with
 * the customer, supplier or prospect it belongs to and one work state.
 *
 * Desk (inside the shell's side bar, mail-app.ts): the list (the folder's name, Mij · Iedereen, search, two-line
 * rows) beside the open conversation, each scrolling on its own. Phone: the kit's iOS bar with the folder as large
 * title, search, chips per kind of contact, one inset group whose rows swipe to Wacht and Afgehandeld, and the
 * folders as the tab bar with "new mail" beside it; a conversation is the next screen. On the unfolded iPhone Duo
 * held sideways the two stand side by side and meet on the hinge.
 * One route serves both addresses (mail.routes.ts), so opening a conversation never rebuilds the list. What is shown
 * is in the address: ?map= (wacht, klaar, alles, ster; none is Open), ?soort= (klanten, leveranciers, prospects,
 * onbekend, meldingen), ?box=<mailbox>, and from the ERP ?klant= / ?leverancier= / ?prospect= for one contact's
 * conversations and ?nieuw=1 (&aan=) for a new mail.
 * Fresh mail: the shell's store asks the server every 20 seconds; when its change token moved the list reads itself
 * again, quietly. A row that leaves the shown folder through the open conversation stays until another is opened:
 * nothing jumps under the pointer. Rules in inbox-page.scss, all under app-inbox-page (encapsulation off).
 */
@Component({
  selector: 'app-inbox-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Segmented, Skeleton, LoadError, ContextMenu, SwipeActions, InboxAvatar, InboxThread,
  ],
  templateUrl: './inbox-page.html',
  styleUrl: './inbox-page.scss',
})
export class InboxPage {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  private readonly api = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly thread = viewChild<InboxThread>('thread');
  private readonly pane = viewChild<ElementRef<HTMLElement>>('pane');
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');

  /** The conversation in the address (/mail/<id>), bound by the router. */
  readonly id = input<string | undefined>();
  readonly threadId = computed(() => {
    const id = Number(this.id());
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  readonly kinds = KINDS;
  /** The kinds a desk list narrows to with its chips; Meldingen is a place of its own in the side bar. */
  readonly contactKinds = KINDS.filter((kind) => kind.id !== 'AUTOMATED');
  readonly ownerOptions: SegmentOption[] = [{ id: 'ME', label: 'Mij' }, { id: 'ALL', label: 'Iedereen' }];

  /* ------------------------------------------------------------ what is shown (from the address) */

  readonly folder = signal<MailFolder>('OPEN');
  readonly kind = signal<InboxFilter>('ALL');
  readonly mailboxId = signal<number | null>(null);
  /** One contact's conversations only (a deep link from the customer's sheet). */
  readonly scope = signal<Scope | null>(null);
  readonly owner = signal<InboxOwnerFilter>(restoreOwner());
  readonly query = signal('');

  readonly rows = signal<InboxThreadRow[]>([]);
  readonly nextCursor = signal<string | null>(null);

  /**
   * One contact's view: what the ERP did with them stands above their conversations (Emre, 2026-12-07: invoices,
   * quotes and requests "ook gekoppeld hier in de CRM"), the newest three at first, all of them on a click.
   */
  readonly moments = signal<InboxMoment[]>([]);
  readonly momentsCursor = signal<string | null>(null);
  readonly momentsAll = signal(false);
  readonly loadingMoments = signal(false);
  private momentsVersion = 0;
  readonly momentRows = computed(() => {
    const now = this.store.now();
    const all = this.moments();
    return (this.momentsAll() ? all : all.slice(0, MOMENTS_SHOWN)).map((moment) => ({
      key: moment.key, title: momentTitle(moment), facts: momentFacts(moment), icon: momentIcon(moment), tone: momentTone(moment),
      route: momentRoute(moment), time: rowTime(moment.at, now),
    }));
  });
  readonly momentsHidden = computed(() => Math.max(0, this.moments().length - MOMENTS_SHOWN));
  /** The shown choice answered once: rows and the empty state may show. */
  readonly ready = signal(false);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly listError = signal<string | null>(null);
  /** True on the unfolded iPhone Duo held sideways: list and conversation stand side by side on the hinge. */
  readonly split = signal(false);
  /** Either layout that shows the list beside the conversation. */
  private readonly beside = computed(() => this.desktop.active() || this.split());
  readonly rowMenu = signal<{ row: InboxThreadRow; point: MenuPoint } | null>(null);
  /** The open conversation as a row, also when the list does not hold it (a deep link, another folder). */
  private readonly openFallback = signal<InboxThreadRow | null>(null);

  private listVersion = 0;
  private what = '';
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  /** Where the phone's list stood when a conversation opened over it, and whether it was opened from the list. */
  private listScroll = 0;
  private cameFromList = false;
  private moreObserver: IntersectionObserver | null = null;
  private hinge: MediaQueryList | null = null;

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  /**
   * Meldingen is a place of its own, not a filter inside a folder: automatic mail arrives handled, so "Open, narrowed
   * to Meldingen" would always be empty. It lists every automatic conversation, whatever its state or owner.
   */
  readonly automatic = computed(() => !this.scope() && this.kind() === 'AUTOMATED');
  readonly narrowed = computed(() => !!this.query().trim() || (this.kind() !== 'ALL' && !this.automatic()) || !!this.scope() || this.mailboxId() !== null);
  readonly openRow = computed(() => {
    const id = this.threadId();
    if (id === null) return null;
    return this.rows().find((row) => row.id === id) ?? (this.openFallback()?.id === id ? this.openFallback() : null);
  });
  /** The name of the open conversation, for the phone's bar. */
  readonly title = computed(() => {
    const row = this.openRow();
    return row ? threadName(row) : 'Gesprek';
  });
  /** The list's heading: the folder. One contact's conversations are shown whole, whatever the folder in the address says. */
  readonly heading = computed(() => (this.scope() ? 'Gesprekken' : this.automatic() ? 'Meldingen' : FOLDERS.find((entry) => entry.id === this.folder())?.label ?? 'Open'));
  readonly emptyTitle = computed(() => {
    if (this.automatic()) return 'Geen meldingen';
    switch (this.folder()) {
      case 'OPEN': return 'Niets open';
      case 'WAITING': return 'Niets in de wacht';
      case 'DONE': return 'Nog niets afgehandeld';
      case 'STARRED': return 'Geen gesprekken met een ster';
      default: return 'Nog geen gesprekken';
    }
  });
  readonly syncTime = computed(() => rowTime(this.store.summary()?.lastSyncAt, this.store.now()));

  /** The phone's large title: the app's tabs name the place, the folders are a control under it. */
  readonly phoneTitle = computed(() => (this.scope() ? 'Gesprekken' : this.automatic() ? 'Meldingen' : 'Inbox'));
  /** The phone's folders: Open with what waits on us, Wacht, Afgehandeld, Alles (Met ster is a chip beside the kinds). */
  readonly folderOptions = computed<SegmentOption[]>(() => {
    const info = this.store.summary();
    return FOLDERS.filter((folder) => folder.id !== 'STARRED').map((folder) => ({
      id: folder.id, label: folder.short, count: folder.id === 'OPEN' ? info?.open || null : null,
    }));
  });
  /** The mailbox the list is narrowed to, as a chip that takes itself away. */
  readonly boxChip = computed(() => {
    const box = this.mailboxId();
    return box === null ? null : this.store.mailboxes()?.find((entry) => entry.id === box)?.email ?? 'Eén mailbox';
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((params) => {
      this.folder.set(folderOf(params.get('map')));
      this.kind.set(kindOf(params.get('soort')));
      const box = Number(params.get('box'));
      this.mailboxId.set(Number.isInteger(box) && box > 0 ? box : null);
      const scope = scopeOf(params.get('klant'), params.get('leverancier'), params.get('prospect'));
      const before = this.scope();
      if ((scope?.type ?? null) !== (before?.type ?? null) || (scope?.id ?? null) !== (before?.id ?? null)) this.scope.set(scope);
      if (params.get('nieuw') === '1') {
        const to = params.get('aan');
        this.store.compose(to ? [to] : [], scope ? { type: scope.type, id: scope.id, name: scope.name ?? '' } : null);
        void this.router.navigate([], { queryParams: { nieuw: null, aan: null }, queryParamsHandling: 'merge', replaceUrl: true });
      }
      /* Only a change of what is shown reads the list again; opening a conversation keeps it. */
      const what = [this.folder(), this.kind(), this.mailboxId(), scope?.type, scope?.id].join('|');
      if (what !== this.what) {
        this.what = what;
        void this.reload();
      }
    });

    /* The server said something changed: the list follows quietly, and so does the open conversation. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.refresh());
    });

    /* Going back from a conversation on the phone: the list returns where it stood and takes in what changed. */
    let wasReading = false;
    effect(() => {
      const reading = this.threadId() !== null;
      const beside = this.beside();
      untracked(() => {
        if (wasReading && !reading && !beside) {
          const top = this.listScroll;
          setTimeout(() => window.scrollTo(0, top), 0);
          void this.reload(true);
        }
        wasReading = reading;
      });
    });

    /* The sentinel under the rows: reaching it reads the next page. */
    effect(() => {
      const sentinel = this.more()?.nativeElement;
      this.moreObserver?.disconnect();
      this.moreObserver = null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      this.moreObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void this.loadMore();
      }, { rootMargin: '240px' });
      this.moreObserver.observe(sentinel);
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
      this.onLayout();
    });
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.searchTimer);
      this.moreObserver?.disconnect();
      this.hinge?.removeEventListener('change', this.onLayout);
      window.removeEventListener('resize', this.onLayout);
    });
  }

  /** Whether the hinge layout applies: the pose (the media query) on a Duo the shell marked, as a PWA with its rail or inside a native app. */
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

  /* ------------------------------------------------------------ list */

  /** Reads the first page for the shown choice. Quiet: the rows stay in view meanwhile (a background refresh). */
  async reload(quiet = false): Promise<void> {
    const version = ++this.listVersion;
    const keep = quiet ? Math.min(100, Math.max(PAGE, this.rows().length)) : PAGE;
    if (!quiet) {
      this.ready.set(false);
      this.rows.set([]);
      this.nextCursor.set(null);
    }
    void this.loadMoments(quiet);
    this.loading.set(true);
    try {
      const page = await this.api.threads({ ...this.listQuery(), limit: keep });
      if (version !== this.listVersion || this.destroyed) return;
      this.rows.set(this.withOpenRow(page.items));
      this.nextCursor.set(page.nextCursor);
      this.listError.set(null);
      this.ready.set(true);
      /* The scope's name comes with its first row. */
      const scope = this.scope();
      const named = page.items.find((row) => row.party && scope && row.party.type === scope.type && row.party.id === scope.id)?.party?.name;
      if (scope && named && scope.name !== named) this.scope.set({ ...scope, name: named });
    } catch (failure: unknown) {
      if (version !== this.listVersion || this.destroyed) return;
      this.listError.set(messageOf(failure, 'De mail kon niet worden geladen.'));
      if (!quiet) this.ready.set(true);
    } finally {
      if (version === this.listVersion) this.loading.set(false);
    }
  }

  /**
   * The scoped contact's moments: the first page with the list (quiet: kept in view and as many as were shown), or
   * the next older page. Without a scope there are none.
   */
  async loadMoments(quiet = false, older = false): Promise<void> {
    const scope = this.scope();
    const version = ++this.momentsVersion;
    if (!scope) {
      this.moments.set([]);
      this.momentsCursor.set(null);
      this.momentsAll.set(false);
      return;
    }
    if (!quiet && !older) {
      this.moments.set([]);
      this.momentsCursor.set(null);
      this.momentsAll.set(false);
    }
    const before = older ? this.momentsCursor() : null;
    if (older && !before) return;
    this.loadingMoments.set(true);
    try {
      const page = await this.api.moments({ type: scope.type, id: scope.id }, before, older ? 30 : Math.min(100, Math.max(30, this.moments().length)));
      if (version !== this.momentsVersion || this.destroyed) return;
      if (older) {
        const known = new Set(this.moments().map((moment) => moment.key));
        this.moments.update((shown) => [...shown, ...page.items.filter((moment) => !known.has(moment.key))]);
      } else {
        this.moments.set(page.items);
      }
      this.momentsCursor.set(page.nextCursor);
      /* A contact without mail has no row to name it; the address book does. */
      const shown = this.scope();
      if (shown && !shown.name && page.partyName && shown.type === scope.type && shown.id === scope.id) this.scope.set({ ...shown, name: page.partyName });
    } catch (failure: unknown) {
      /* The conversations are what this page is for; a failed side block says so once, on a click only. */
      if (older && version === this.momentsVersion) this.ui.toast(messageOf(failure, 'Oudere documenten laden is niet gelukt.'), 'err');
    } finally {
      if (version === this.momentsVersion) this.loadingMoments.set(false);
    }
  }

  async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore() || this.loading()) return;
    const version = this.listVersion;
    this.loadingMore.set(true);
    try {
      const page = await this.api.threads({ ...this.listQuery(), cursor, limit: PAGE });
      if (version !== this.listVersion || this.destroyed) return;
      const known = new Set(this.rows().map((row) => row.id));
      this.rows.update((rows) => [...rows, ...page.items.filter((row) => !known.has(row.id))]);
      this.nextCursor.set(page.nextCursor);
    } catch (failure: unknown) {
      if (version === this.listVersion) this.ui.toast(messageOf(failure, 'Meer gesprekken laden is niet gelukt.'), 'err');
    } finally {
      this.loadingMore.set(false);
    }
  }

  private listQuery() {
    const scope = this.scope();
    /* One contact's conversations and Meldingen are shown whole: every state, whoever owns them. */
    const whole = !!scope || this.automatic();
    const folder = whole ? 'ALL' : this.folder();
    return {
      state: folderState(folder), starred: folder === 'STARRED' ? true : undefined, owner: whole ? ('ALL' as const) : this.owner(),
      filter: scope ? ('ALL' as const) : this.kind(), q: this.query(), partyType: scope?.type, partyId: scope?.id, mailboxId: this.mailboxId() ?? undefined,
    };
  }

  /** A fresh page never drops the conversation being read: its row stays where it stood until another is opened. */
  private withOpenRow(items: InboxThreadRow[]): InboxThreadRow[] {
    const id = this.threadId();
    if (id === null || !this.beside() || items.some((row) => row.id === id)) return items;
    const index = this.rows().findIndex((row) => row.id === id);
    if (index < 0) return items;
    const kept = [...items];
    kept.splice(Math.min(index, kept.length), 0, this.rows()[index]);
    return kept;
  }

  /**
   * Something changed on the server: the list again, and the conversation being read asks for itself. Not by its row:
   * an answered conversation sits in Wacht while the list shows Open, and one read from Wacht or Afgehandeld leaves
   * that list the moment mail comes in, so the row that is kept in place would never tell.
   */
  private async refresh(): Promise<void> {
    void this.thread()?.refresh();
    await this.reload(true);
  }

  /** The phone's folder control: the folder goes into the address, like the desk's side bar links. */
  setFolder(folder: MailFolder): void {
    const param = FOLDERS.find((entry) => entry.id === folder)?.param ?? null;
    void this.router.navigate(['/mail'], { queryParams: { map: param }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** The card of the contact whose conversations are shown. */
  cardLink(scope: Scope): unknown[] {
    return relationLink(scope.type, scope.id);
  }

  /** What a conversation is about, as one quiet word on its row; nothing for automatic mail. */
  topicOf(row: InboxThreadRow): string | null {
    return row.topic && row.kind === 'CONVERSATION' ? TOPIC_LABEL[row.topic] : null;
  }

  setOwner(owner: InboxOwnerFilter): void {
    if (this.owner() === owner) return;
    this.owner.set(owner);
    try { localStorage.setItem(OWNER_KEY, owner); } catch { /* private mode: this session only */ }
    void this.reload();
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.reload(), value.trim() ? 260 : 0);
  }

  clearSearch(event: Event): void {
    if (!this.query()) return;
    event.stopPropagation();
    this.search('');
  }

  clearScope(): void {
    void this.router.navigate([], { queryParams: { klant: null, leverancier: null, prospect: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  clearFilters(): void {
    clearTimeout(this.searchTimer);
    const hadQuery = !!this.query().trim();
    this.query.set('');
    if (this.kind() !== 'ALL' || this.scope() || this.mailboxId() !== null) {
      void this.router.navigate([], { queryParams: { soort: null, box: null, klant: null, leverancier: null, prospect: null }, queryParamsHandling: 'merge', replaceUrl: true });
      if (!hadQuery) return;
    }
    void this.reload();
  }

  /** No mailbox yet, on a server that offers the example one (test, local): one press shows what the app does. */
  readonly addingDemo = signal(false);

  async addDemo(): Promise<void> {
    if (this.addingDemo()) return;
    this.addingDemo.set(true);
    try {
      await this.api.addDemoMailbox();
      await Promise.all([this.store.loadMailboxes(), this.store.poll()]);
      await this.reload();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De voorbeeldmailbox kon niet worden toegevoegd.'), 'err');
    } finally {
      this.addingDemo.set(false);
    }
  }

  compose(): void {
    const scope = this.scope();
    this.store.compose([], scope ? { type: scope.type, id: scope.id, name: scope.name ?? '' } : null);
  }

  /* ------------------------------------------------------------ rows */

  nameOf(row: InboxThreadRow): string {
    return threadName(row);
  }

  stateLabel(state: InboxState): string {
    return STATE_LABEL[state];
  }

  stateTone(state: InboxState): string {
    return STATE_TONE[state];
  }

  /** A conversation that has waited more than two days for our answer: its time is tinted, here and on the phone. */
  lateOf(row: InboxThreadRow): boolean {
    return row.state === 'OPEN' && row.kind === 'CONVERSATION' && row.lastDirection === 'IN' && this.store.now() - Date.parse(row.lastMessageAt) > LATE_MS;
  }

  rowTime(at: string): string {
    return rowTime(at, this.store.now());
  }

  /** A row says its state only where the list mixes them: in Open every row is open, and the folder's name says so. */
  showPill(row: InboxThreadRow): boolean {
    /* Automatic mail is handled on arrival; a row there says its state only when someone took it up again. */
    if (this.automatic()) return row.state !== 'DONE';
    const folder = this.scope() ? 'ALL' : this.folder();
    return folder === 'ALL' || folder === 'STARRED' || row.state !== folder;
  }

  /** The open conversation changed (read, state, party, a sent answer): its row follows, and so do the counts. */
  rowChanged(row: InboxThreadRow | InboxThreadDetail): void {
    const next = asRow(row);
    this.openFallback.set(next);
    this.rows.update((rows) => rows.map((entry) => (entry.id === next.id ? next : entry)));
    void this.store.poll();
  }

  /** A conversation opened by its address alone (a deep link): its row gives the phone bar its name. */
  threadLoaded(row: InboxThreadRow): void {
    this.openFallback.set(asRow(row));
  }

  /** A state change from the list itself (a swipe, the right-click menu): the row leaves a folder it no longer fits. */
  async quickState(row: InboxThreadRow, state: InboxState, undo = true): Promise<void> {
    const before = { state: row.state, followUpOn: row.followUpOn };
    try {
      const next = await this.api.setState(row.id, state, null);
      this.placeRow(next);
      if (undo) {
        this.ui.toast(STATE_LABEL[state], 'ok', {
          label: 'Ongedaan maken',
          run: () => void this.api.setState(row.id, before.state, before.followUpOn).then(() => { void this.reload(true); void this.store.poll(); }, () => undefined),
        });
      }
      void this.store.poll();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De status kon niet worden gewijzigd.'), 'err');
    }
  }

  swiped(row: InboxThreadRow, side: 'start' | 'end'): void {
    if (side === 'end') void this.quickState(row, row.state === 'DONE' ? 'OPEN' : 'DONE');
    else if (row.state !== 'DONE') void this.quickState(row, row.state === 'OPEN' ? 'WAITING' : 'OPEN');
  }

  private placeRow(row: InboxThreadRow): void {
    const folder = this.scope() ? 'ALL' : this.folder();
    const fits = folder === 'ALL' || folder === 'STARRED' || row.state === folder;
    const reading = row.id === this.threadId() && this.beside();
    this.rows.update((rows) => (fits || reading ? rows.map((entry) => (entry.id === row.id ? row : entry)) : rows.filter((entry) => entry.id !== row.id)));
    if (reading) void this.thread()?.refresh();
  }

  openRowMenu(event: MouseEvent, row: InboxThreadRow): void {
    event.preventDefault();
    this.rowMenu.set({ row, point: { x: event.clientX, y: event.clientY } });
  }

  rowMenuItems(row: InboxThreadRow): ContextMenuItem[] {
    const states: ContextMenuItem[] = (['OPEN', 'WAITING', 'DONE'] as InboxState[])
      .filter((state) => state !== row.state)
      .map((state) => ({ id: `state:${state}`, label: STATE_LABEL[state], iconName: state === 'DONE' ? 'tick' : state === 'WAITING' ? 'recent' : 'inbox' }));
    return [
      ...states,
      { id: 'read', label: row.unread ? 'Als gelezen markeren' : 'Als ongelezen markeren', iconName: 'mail', divider: true },
      { id: 'star', label: row.starred ? 'Ster weghalen' : 'Ster geven', iconName: row.starred ? 'star-fill' : 'star' },
    ];
  }

  pickRowMenu(row: InboxThreadRow, id: string): void {
    this.rowMenu.set(null);
    if (id.startsWith('state:')) void this.quickState(row, id.slice('state:'.length) as InboxState);
    else if (id === 'read') void this.rowAction(() => this.api.setRead(row.id, row.unread));
    else if (id === 'star') void this.rowAction(() => this.api.setStarred(row.id, !row.starred));
  }

  private async rowAction(action: () => Promise<InboxThreadRow>): Promise<void> {
    try {
      const next = await action();
      this.rows.update((rows) => rows.map((entry) => (entry.id === next.id ? next : entry)));
      if (next.id === this.threadId()) void this.thread()?.refresh();
      void this.store.poll();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    }
  }

  /** The phone's back from a conversation: the list it was opened from, or the list of this folder. */
  closeThread(): void {
    if (this.cameFromList) {
      this.cameFromList = false;
      this.location.back();
    } else {
      void this.router.navigate(['/mail'], { queryParamsHandling: 'preserve', replaceUrl: true });
    }
  }

  /* ------------------------------------------------------------ keys (desk) */

  /** J/K walk the list, R answers, E marks Afgehandeld, C writes a new mail: only on a desk, never while typing or under a sheet. */
  @HostListener('window:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!this.desktop.active() || event.defaultPrevented || event.altKey) return;
    const context = keyContext(event, null);
    if (context.typing || context.overlayOpen || context.mod) return;
    const key = event.key.toLowerCase();
    if (key === 'j' || key === 'k') {
      const rows = this.rows();
      if (!rows.length) return;
      const at = rows.findIndex((row) => row.id === this.threadId());
      const next = at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)));
      if (rows[next].id === this.threadId()) return;
      event.preventDefault();
      void this.router.navigate(['/mail', rows[next].id], { queryParamsHandling: 'preserve' });
      afterNextRender(() => this.host.nativeElement.querySelector(`[data-row="${rows[next].id}"]`)?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
    } else if (key === 'r' && this.thread()) {
      event.preventDefault();
      this.thread()?.reply();
    } else if (key === 'e' && this.thread()) {
      event.preventDefault();
      void this.thread()?.setState('DONE');
    } else if (key === 'c' && this.hasMailbox()) {
      event.preventDefault();
      this.compose();
    }
  }

  /** The phone remembers where its list stood before a conversation covers it. */
  @HostListener('click', ['$event'])
  rememberScroll(event: Event): void {
    if (!(event.target instanceof Element) || !event.target.closest('.ibx-row')) return;
    this.cameFromList = true;
    if (!this.beside()) this.listScroll = window.scrollY;
  }
}

function restoreOwner(): InboxOwnerFilter {
  try {
    return localStorage.getItem(OWNER_KEY) === 'ME' ? 'ME' : 'ALL';
  } catch {
    return 'ALL';
  }
}

function scopeOf(customer: string | null, supplier: string | null, prospect: string | null): Scope | null {
  const pick = (value: string | null, type: InboxPartyType): Scope | null => {
    const id = Number(value);
    return value && Number.isInteger(id) && id > 0 ? { type, id, name: null } : null;
  };
  return pick(customer, 'CUSTOMER') ?? pick(supplier, 'SUPPLIER') ?? pick(prospect, 'PROSPECT');
}

/** The list's fields of a conversation, without its mails. */
function asRow(row: InboxThreadRow | InboxThreadDetail): InboxThreadRow {
  const { id, mailboxId, mailbox, subject, snippet, lastMessageAt, lastDirection, messageCount, unread, starred, hasAttachments, state, followUpOn, assignee,
    assigneeName, kind, party, counterpartName, counterpartEmail, topic, urgent, language } = row;
  return { id, mailboxId, mailbox, subject, snippet, lastMessageAt, lastDirection, messageCount, unread, starred, hasAttachments, state, followUpOn, assignee,
    assigneeName, kind, party, counterpartName, counterpartEmail, topic, urgent, language };
}
