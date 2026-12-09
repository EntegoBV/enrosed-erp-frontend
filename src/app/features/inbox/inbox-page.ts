import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect,
  inject, signal, untracked, viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink, type ParamMap, type Params } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import {
  ChatApi, chatKeyOfParty, parseChatKey, type ChatFilter, type ChatHit, type ChatKey, type ChatListQuery, type ChatPage, type ChatRow, type ChatUndo,
} from '../../core/api/chat-api';
import { InboxApi, type InboxPartyType } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import type { HostAction, HostTitleRow } from '../../core/platform/host';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { navPath } from '../../core/platform/nav-history';
import { NavHistory } from '../../core/platform/nav-history-service';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { HostPage, menuRows } from '../../shared/host-page';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { IosTabbar } from '../../shared/ios-tabbar';
import { keyContext } from '../../shared/key-context';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { SwipeActions } from '../../shared/swipe-actions';
import { Ui } from '../../shared/ui';
import { KIND_WORD } from './crm-model';
import { InboxAvatar } from './inbox-avatar';
import { InboxChat } from './inbox-chat';
import { markWords, parseAddresses, reminderChoices, reminderDay, rowTime, searchWords, shortName, snippetAfterSubject } from './inbox-model';
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout, type MailSplit } from './mail-layout';
import { KINDS, MailStore, SHOWS, kindOf, showOf, type MailKind } from './mail-store';

const PAGE = 40;
/** The most rows the server gives in one answer. */
const MOST = 100;
/** The most Meldingen chats a search of the people's chats answers (withNotices): with that many there may be more. */
const NOTICES_MOST = 10;
/** The longest search an address may bring (?q=, the native search's hand-off). */
const QUERY_MOST = 200;
/** How long a scroll after a layout change or a return is the page settling (the router's scroll to the top, a restore), not the reader's. */
const SETTLE_MS = 400;
/** The list's own action ids in a descriptor (the split routes the rest to the chat). */
const LIST_ACTIONS = new Set(['compose', 'filter', 'settings', 'back']);
/** The settings row of the lists' native '…'. */
const SETTINGS_ROW = { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings };

/** How long someone's mail may wait before its row says so. */
const LATE_MS = 48 * 3_600_000;
/** How long "Ongedaan maken" stands on its toast (shared/ui.ts: 6 s for a toast with an action), and a moment more. */
const UNDO_MS = 6_500;
/** A second press this soon after the button under the pointer handled a chat is the same press (a double click, the next row sliding under it). */
const DONE_AGAIN_MS = 450;

/** The old words for one relation's mail in the address, each with the kind of chat it now opens. */
const PARTY_WORDS: readonly { word: string; type: InboxPartyType }[] = [
  { word: 'klant', type: 'CUSTOMER' }, { word: 'leverancier', type: 'SUPPLIER' }, { word: 'prospect', type: 'PROSPECT' }, { word: 'contact', type: 'CONTACT' },
];

/** A row's menu, or its days for "Herinner mij": the row and where it opens (a desk's pointer; a phone's sheet has none). */
interface RowMenu { row: ChatRow; point: MenuPoint | null }

/**
 * The chats of the mail app (/mail; round 7, Emre: "het moet echt gelijk WhatsApp zijn"): one list of everyone we
 * mail with, newest first, each chat every conversation with that correspondent. No folders: a chat is in the list
 * until someone says Afgehandeld, and a new mail brings it back by itself.
 *
 * Desk (inside the shell's side bar, mail-app.ts): the list (search, two-line rows, a button for Afgehandeld under
 * the pointer) beside the open chat, each scrolling on its own. Phone: the kit's iOS bar with "Chats" as large title,
 * search, one row of chips (Alle, Ongelezen, Te beantwoorden, Afgehandeld), one inset group whose rows swipe right
 * to Afgehandeld and left to Ongelezen and Meer, and the app's tab bar with "Nieuw bericht" beside it; a chat is the
 * next screen. On the unfolded iPhone Duo held sideways the two stand side by side and meet on the hinge. The chat
 * itself is app-inbox-chat (inbox-chat.ts); this page only hosts it.
 *
 * What is shown is in the address: ?chat=<key> (the open chat; the list stays as it is while one opens), ?m=<mail>
 * (a mail to stand at), ?toon= (ongelezen, beantwoorden, afgehandeld, ster; none is Alle), ?soort= (klanten,
 * leveranciers, contacten, prospects, onbekend, meldingen), ?box=<mailbox>. Old addresses still land: /mail/<id> of
 * one conversation, ?klant= / ?leverancier= / ?prospect= / ?contact=, ?map= and ?nieuw=1 (&aan=) are translated
 * once and replaced (readAddress).
 * Searching looks through every chat, the handled ones too, and through the text of the mails: the mails found
 * stand under the chats as a group of their own, and one opens its chat at that mail.
 * Fresh mail: the shell's store asks the server every 20 seconds; when its change token moved the list reads itself
 * again, quietly, and the open chat is told. The row of the chat being read stays where it stands until another is
 * opened: nothing jumps under the pointer. Rules in inbox-page.scss, all under app-inbox-page (encapsulation off).
 *
 * Round 8 (2026-12-09), the phone and the open iPhone Duo:
 * - Meldingen (automatic senders, newsletters, our own system mail) is a pinned row at the top of Chats with its unread
 *   figure, and a screen of its own pushed from there (back 'Chats'; Alle and Ongelezen). A search of the chats finds
 *   Meldingen too ('In Meldingen'), and its mails found stand one row per chat.
 * - Every screen gives the native host an explicit descriptor (the list, Meldingen, a chat, the split), so its buttons,
 *   menus and tabs are native: a chat's bar is its name and who-line, Afgehandeld, the '…' rows and the relation card.
 * - The open Duo (MailLayout.split: 'hinge' held sideways, 'wide' upright) shows the list beside the chat, each column
 *   scrolling on its own under its own glass header, as one native screen (NavHistory.join): a tap from chat to chat
 *   replaces, one back leaves Mail, a turn to one column pushes the chat. The list keeps its place per layout.
 * - In Enrosed Mail's detail column (HostBridge.role 'detail') only the chat is drawn, never the list.
 */
@Component({
  selector: 'app-inbox-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Skeleton, LoadError, ContextMenu, SwipeActions, HostPage, InboxAvatar, InboxChat],
  templateUrl: './inbox-page.html',
  styleUrls: ['./inbox-page.scss', './inbox-split.scss'],
})
export class InboxPage {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  /** The native host (present inside the apps): the page's descriptors, the app and the role of this web view. */
  readonly bridge = inject(HostBridge);
  private readonly chats = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly history = inject(NavHistory);
  private readonly returns = inject(WorkspaceReturn);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The open chat, in whichever layout draws it. */
  private readonly chatView = viewChild<InboxChat>('chat');
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  /** What scrolls the rows where the list scrolls on its own (a desk, the Duo's first column); on a phone the page does. */
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  /** The list column's own glass header in the split. */
  private readonly colHead = viewChild<ElementRef<HTMLElement>>('colhead');
  /** The phone's row of chips. */
  private readonly chipRow = viewChild<ElementRef<HTMLElement>>('chips');

  /** The phone's chips: Met ster is a filter behind the button, like the kinds. */
  readonly shows = SHOWS.filter((show) => show.id !== 'STARRED');
  /** Meldingen has two: everything, and what is still unread. */
  private readonly noticeShows = this.shows.filter((show) => show.id === 'ALL' || show.id === 'UNREAD');
  /** Enrosed Mail's detail column: the chat alone (or a calm empty page), never the list or a split. */
  readonly detailRole = this.bridge.role === 'detail';
  /** The open iPhone Duo's list beside a chat: 'hinge' (sideways, the columns meet on the hinge), 'wide' (upright), else null. */
  readonly split = inject(MailLayout).split;

  /* ------------------------------------------------------------ what is shown (from the address) */

  readonly chatKey = signal<ChatKey | null>(null);
  /** The mail the open chat stands at: a search hit, an old link to one conversation. */
  readonly focusMessage = signal<number | null>(null);
  readonly show = signal<ChatFilter>('ALL');
  readonly kind = signal<MailKind>('ALL');
  readonly mailboxId = signal<number | null>(null);
  readonly query = signal('');

  readonly rows = signal<ChatRow[]>([]);
  /** A search of the chats: the Meldingen chats the words find too (at most NOTICES_MOST). */
  readonly notices = signal<ChatRow[]>([]);
  /** The mails found by their text, with the words they were found with. */
  readonly hits = signal<ChatHit[]>([]);
  private readonly hitWords = signal('');
  readonly nextCursor = signal<string | null>(null);

  /** The list answered once: rows and the empty state may show. */
  readonly ready = signal(false);
  readonly loading = signal(false);
  /** Another list is on its way (a chip, a kind, a search): the rows in view are still the ones before it. */
  readonly swapping = signal(false);
  readonly loadingMore = signal(false);
  readonly listError = signal<string | null>(null);
  /** The old address of one conversation is being turned into its chat. */
  readonly opening = signal(false);
  /** Either layout that shows the list beside the chat. */
  private readonly beside = computed(() => this.desktop.active() || this.split() !== null);
  /** A row tapped in the split while a chat is open replaces that chat's history entry (list to chat pushes). */
  readonly rowReplaces = computed(() => this.split() !== null && this.chatKey() !== null);
  readonly rowMenu = signal<RowMenu | null>(null);
  readonly reminderMenu = signal<RowMenu | null>(null);
  /** The kinds to narrow to: false closed, null the phone's sheet, a point the desk popover. */
  readonly filterMenu = signal<MenuPoint | null | false>(false);
  /** The open chat as a row, also when the list does not hold it (a deep link, another view). */
  private readonly openFallback = signal<ChatRow | null>(null);

  private listVersion = 0;
  private what = '';
  /** The question the rows in view answer; null before the first answer and after a failed one. */
  private shown: ChatListQuery | null = null;
  /** The words of the newest question for the list, answered or not ('' without a search). */
  private searched = '';
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private addressRead: unknown = null;
  /** How an old address arrived, kept for the step that replaces it with today's. */
  private arrival: boolean | null = null;
  private resolving: number | null = null;
  /** The phone's back from a chat: a step back in history when the app itself stepped onto the chat, else a step to the list. */
  private backSteps = false;
  /** Meldingen was pushed from within the app (the Chats list's row): its back 'Chats' goes back in history. */
  private noticesPushed = false;
  /** Which half of the mail the list shows, and the words each half was last searched with (each screen keeps its own search). */
  private scopeShown: 'people' | 'notices' | null = null;
  private readonly scopeWords: Record<'people' | 'notices', string> = { people: '', notices: '' };
  /** The ?q= each half last took from the address: the same one again (a merge keeps it there) never retypes its search. */
  private readonly addressWords: Record<'people' | 'notices', string> = { people: '', notices: '' };
  /** Where the list stood in each layout (P27): the window's scroll on a phone, the list column's in a split. */
  private readonly scrolls: Partial<Record<'phone' | MailSplit, number>> = {};
  /** The layout the list was last drawn in; null before the first one. */
  private layoutShown: 'phone' | MailSplit | null = null;
  /** Until then a scroll is the page settling (SETTLE_MS), not the reader: it is not kept. */
  private settleUntil = 0;
  /** The split started with a chat open (a turn, a deep link): its row is brought into the list's sight once it is there. */
  private revealPending = false;
  /** Where the open chat stands, or last stood, in the list: J and K go on from there. */
  private lastIndex = 0;
  private moreObserver: IntersectionObserver | null = null;
  /** When the button under the pointer last handled a chat (DONE_AGAIN_MS). */
  private doneAt = 0;
  /** The reads that wait for Afgehandeld's undo to have had its time (archiveRow), per chat. */
  private readonly pendingReads = new Map<ChatKey, ReturnType<typeof setTimeout>>();
  /** Each row's first words as its second line shows them (snipOf); a row is a new object whenever it changes. */
  private readonly snips = new WeakMap<ChatRow, string>();

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  /** Meldingen: automatic senders, newsletters and our own system mail, a place of its own beside the chats. */
  readonly automatic = computed(() => this.kind() === 'NOTIFICATIONS');
  readonly searching = computed(() => searchWords(this.query()) !== '');
  readonly openRow = computed(() => {
    const key = this.chatKey();
    if (key === null) return null;
    const fallback = this.openFallback();
    return this.rows().find((row) => row.key === key) ?? this.notices().find((row) => row.key === key) ?? (fallback?.key === key ? fallback : null);
  });
  /** The name of the open chat for the phone's bar: its row, else what the app last called it, else its address. */
  readonly title = computed(() => {
    const key = this.chatKey();
    return this.openRow()?.name ?? (key ? this.store.nameOf(key) ?? parseChatKey(key)?.email : null) ?? 'Chat';
  });
  /** The open chat's name once the chat itself knows it (a deep link names nobody before it is read). */
  readonly chatTitle = computed(() => this.chatView()?.row()?.name ?? this.title());
  /** The views as chips: the four of the chats, Alle and Ongelezen in Meldingen. */
  readonly chipShows = computed(() => (this.automatic() ? this.noticeShows : this.shows));
  /**
   * The Meldingen row at the top of Chats (decision 5, phone and split): only on the whole list, Alle, nothing searched
   * or narrowed. Never on a desk (Meldingen is a place in its side bar) nor in Meldingen itself.
   */
  readonly pinned = computed(() => !this.desktop.active() && !this.automatic() && this.show() === 'ALL' && !this.searching() && !this.narrowed().length);
  /** The desk list's heading: the side bar's place. */
  readonly heading = computed(() => (this.automatic() ? 'Meldingen' : this.shows.find((entry) => entry.id === this.show())?.label ?? 'Chats'));
  readonly phoneTitle = computed(() => (this.automatic() ? 'Meldingen' : 'Chats'));
  readonly searchHint = computed(() => (this.automatic() ? 'Zoek in de meldingen' : 'Zoek in chats en mails'));
  readonly emptyTitle = computed(() => {
    switch (this.show()) {
      case 'UNREAD': return 'Niets ongelezen';
      case 'TO_ANSWER': return 'Niets te beantwoorden';
      case 'ARCHIVED': return 'Nog niets afgehandeld';
      default: return this.automatic() ? 'Geen meldingen' : 'Alles afgehandeld';
    }
  });
  readonly syncTime = computed(() => rowTime(this.store.summary()?.lastSyncAt, this.store.now()));
  /**
   * What narrows the list beside its view, each as a chip that takes itself away: the kind, Met ster, the mailbox.
   * Meldingen is a screen of its own (a place in a desk's side bar), never a chip.
   */
  readonly narrowed = computed(() => {
    const chips: { key: string; label: string; clear: Params }[] = [];
    const kind = this.kind();
    if (kind !== 'ALL' && kind !== 'NOTIFICATIONS') {
      chips.push({ key: 'kind', label: KINDS.find((entry) => entry.id === kind)?.label ?? '', clear: { soort: null } });
    }
    if (this.show() === 'STARRED') chips.push({ key: 'star', label: 'Met ster', clear: { toon: null } });
    const box = this.mailboxId();
    if (box !== null) chips.push({ key: 'box', label: this.store.mailboxes()?.find((entry) => entry.id === box)?.email ?? 'Eén mailbox', clear: { box: null } });
    return chips;
  });
  /**
   * The mails found, one row per chat (P03: a name's nine mails were nine equal rows): the newest mail's line with the
   * searched words marked, how many mails it stands for, whether the chat is one of Meldingen. A tap opens the chat at
   * that newest mail.
   */
  readonly hitGroups = computed(() => {
    const now = this.store.now();
    const words = this.hitWords();
    const groups = new Map<ChatKey, ChatHit[]>();
    for (const hit of this.hits()) {
      const group = groups.get(hit.chatKey);
      if (group) group.push(hit);
      else groups.set(hit.chatKey, [hit]);
    }
    return [...groups.values()].map((hits) => {
      const hit = hits.reduce((newest, next) => (Date.parse(next.sentAt) > Date.parse(newest.sentAt) ? next : newest));
      return {
        hit, count: hits.length, notice: hits.some((entry) => entry.scope === 'notifications'),
        time: rowTime(hit.sentAt, now), parts: markWords(hit.excerpt || hit.subject, words),
      };
    });
  });
  /** 'Meer in Meldingen': the search answered as many Meldingen chats as it gives, so there may be more. */
  readonly moreNotices = computed(() => this.notices().length >= NOTICES_MOST);
  /** The words the rows in view were found with (for 'Meer in Meldingen'). */
  readonly foundWords = computed(() => this.hitWords());
  /** The cursor goes to the open chat's writing bar: it was opened to write in ("Nieuw bericht", "Mail" on a relation). */
  readonly writing = computed(() => this.chatKey() !== null && this.store.writing() === this.chatKey());

  /* ------------------------------------------------------------ the native host's descriptors (decision 3) */

  /**
   * The phone list's native chrome (one column). Chats: the way back to where the person came from (none in Enrosed
   * Mail), Nieuw bericht, 'Toon alleen' as a menu of choices, Instellingen in the '…', the mail tabs. Meldingen: back
   * 'Chats', nothing to write or narrow. The large title is IosNav's own (folded sideways it goes into the bar).
   */
  readonly listHost = computed<HostPageInput>(() => {
    const workspace = mailWorkspace(this.bridge, this.store.summary(), 'inbox');
    if (this.automatic()) return { title: 'Meldingen', back: { label: 'Chats', url: '' }, accessory: null, actions: [], menu: [SETTINGS_ROW], ...workspace, refreshable: true };
    return {
      title: 'Chats', back: mailRootBack(this.bridge, this.returns), accessory: composeAction(this.hasMailbox()),
      actions: [this.filterAction()], menu: [SETTINGS_ROW], ...workspace, refreshable: true,
    };
  });

  /**
   * A chat's native chrome on its own screen (a phone, Enrosed Mail's detail column): its name over its who-line, back
   * to the screen below by its name (none in the detail column), Afgehandeld or Terugzetten, the chat's '…' rows, the
   * relation card or Koppelen in the title's menu, no tab bar.
   */
  readonly chatHost = computed<HostPageInput>(() => {
    const chat = this.chatView();
    const row = chat?.row() ?? this.openRow();
    return {
      title: this.chatTitle(), subtitle: chat && row ? chat.whoLine(row) : null, largeTitle: false,
      back: this.detailRole ? null : { label: this.history.belowLabel() || 'Chats', url: '' },
      ...this.chatItems(chat, row), tabBar: 'hidden', refreshable: true,
    };
  });

  /**
   * The split's native chrome: one screen for both columns. No native title (largeTitle, never condensed: each column
   * has its own header), the list's way back and Nieuw bericht, and the open chat's Afgehandeld, '…' and card.
   */
  readonly splitHost = computed<HostPageInput>(() => {
    const notices = this.automatic();
    const chat = this.chatView();
    const items = this.chatKey() !== null ? this.chatItems(chat, chat?.row() ?? this.openRow()) : { actions: [], menu: [], titleMenu: null };
    return {
      title: this.phoneTitle(), largeTitle: true,
      back: notices ? { label: 'Chats', url: '' } : mailRootBack(this.bridge, this.returns),
      accessory: notices ? null : composeAction(this.hasMailbox()),
      ...items, ...mailWorkspace(this.bridge, this.store.summary(), 'inbox'), refreshable: true,
    };
  });

  /** Enrosed Mail's detail column with no chat chosen: an empty page without a title or tabs. */
  readonly emptyHost: HostPageInput = { title: '', largeTitle: false, tabBar: 'hidden' };
  /** An old address being turned into its chat: the chat's bar without its buttons yet. */
  readonly openingHost = computed<HostPageInput>(() => ({
    title: 'Chat', largeTitle: false, back: this.detailRole ? null : { label: this.history.belowLabel() || 'Chats', url: '' }, tabBar: 'hidden',
  }));

  /** 'Toon alleen' as a native menu of choices (filter:<id> children, the chosen ones ticked); its own sheet where a host draws no submenus. */
  private filterAction(): HostAction {
    return {
      id: 'filter', label: 'Toon alleen', symbol: this.narrowed().length ? MAIL_SYMBOLS.filterOn : MAIL_SYMBOLS.filter,
      children: menuRows(this.filterItems().map((item) => ({ ...item, id: `filter:${item.id}` }))),
    };
  }

  /** A chat's items for a descriptor: Afgehandeld or Terugzetten, its '…' rows, and the card (linked) or Koppelen (an unlinked person). */
  private chatItems(chat: InboxChat | undefined, row: ChatRow | null): Pick<HostPageInput, 'actions' | 'menu' | 'titleMenu'> {
    if (!row) return { actions: [], menu: [], titleMenu: null };
    const party = row.party;
    const card = party ? `/mail/relaties/${KIND_WORD[party.type]}/${party.id}` : null;
    const titleMenu: HostTitleRow[] | null = card ? [{ id: `nav:${card}`, label: 'Relatiekaart', symbol: MAIL_SYMBOLS.card, current: false, url: card }]
      : row.kind === 'CONVERSATION' ? [{ id: 'link', label: 'Koppelen', symbol: MAIL_SYMBOLS.link, current: false, url: '' }] : null;
    return {
      actions: [row.archived ? { id: 'restore', label: 'Terugzetten', symbol: MAIL_SYMBOLS.restore } : { id: 'archive', label: 'Afgehandeld', symbol: MAIL_SYMBOLS.archive }],
      menu: chat ? menuRows(chat.moreItems()) : [], titleMenu,
    };
  }

  /** The list's native actions (the phone's list, Meldingen; the split's list part). */
  listAction(event: HostActionEvent): void {
    const id = event.id;
    if (id === 'compose') this.store.compose();
    else if (id === 'filter') this.openFilter(null);
    else if (id.startsWith('filter:')) this.pickFilter(id.slice('filter:'.length));
    else if (id === 'settings') void this.router.navigate(['/mail/instellingen']);
    else if (id === 'refresh') event.finish(Promise.all([this.store.poll(), this.reload(true)]));
    else if (id === 'back') this.closeNotices();
  }

  /** A chat's native actions: Afgehandeld, a pull to refresh, every row of its '…' and title menu (Terugzetten, the children). */
  chatAction(event: HostActionEvent): void {
    const chat = this.chatView();
    if (!chat) return;
    if (event.id === 'archive') void chat.archive();
    else if (event.id === 'refresh') event.finish(chat.refresh());
    else chat.pickMore(event.id);
  }

  /** The split: the list's actions as on the phone, the rest the open chat's; a pull refreshes both columns. */
  splitAction(event: HostActionEvent): void {
    const id = event.id;
    if (id === 'refresh') event.finish(Promise.all([this.store.poll(), this.reload(true), this.chatView()?.refresh()]));
    else if (LIST_ACTIONS.has(id) || id.startsWith('filter:')) this.listAction(event);
    else this.chatAction(event);
  }

  /** The bar's round button beside a chat's name: Afgehandeld, or Terugzetten for a handled chat. */
  archiveOpen(chat: InboxChat): void {
    if (chat.row()?.archived) chat.pickMore('restore');
    else void chat.archive();
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    /* The address says what is shown. Both halves of it call the same reader, which looks at the address as a whole. */
    merge(this.route.paramMap, this.route.queryParamMap).pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.readAddress());

    /* The server said something changed: the list follows quietly, and the open chat is told. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.refresh());
    });

    /* Going back from a chat on the phone: the list returns where it stood (or, never shown in this layout, to the chat
       it comes back from) and takes in what changed. */
    let wasOpen: ChatKey | null = null;
    effect(() => {
      const open = this.chatKey();
      const beside = this.beside();
      untracked(() => {
        if (wasOpen !== null && open === null && !beside) {
          this.restoreWindow(wasOpen);
          if (!this.detailRole) void this.reload(true);
        }
        wasOpen = open;
      });
    });

    /* The open Duo's split is one native screen (P01): /mail with any query, the chat beside the list, counts as one
       while it lasts; Meldingen (soort=meldingen) stays a screen of its own. The release on a turn to one column parts
       them again, so the native stack grows by the chat; a release while leaving keeps the split one screen below. */
    const splitOn = computed(() => this.split() !== null);
    effect((onCleanup) => {
      if (!splitOn()) return;
      const release = this.history.join([{ path: '/mail', apart: ['soort=meldingen'] }]);
      onCleanup(release);
    });

    /* P27: the list keeps its place in each layout. A turn draws the list anew: it returns to where it stood in that
       layout, and a split that starts with a chat open brings that chat's row into sight. */
    effect(() => {
      const layout = this.split() ?? 'phone';
      if (this.desktop.active() || this.detailRole) return;
      untracked(() => {
        const before = this.layoutShown;
        if (before === layout) return;
        this.layoutShown = layout;
        this.settleUntil = Date.now() + SETTLE_MS;
        if (layout !== 'phone') {
          this.revealPending = this.chatKey() !== null;
          afterNextRender(() => this.restoreSplit(layout), { injector: this.injector });
        } else if (before !== null && this.chatKey() === null && !this.opening()) {
          this.restoreWindow();
        }
      });
    });
    /* The split's list column: its place for that layout, and the hairline under its header once rows run under it. */
    effect((onCleanup) => {
      const layout = this.split();
      const list = layout ? this.scroller()?.nativeElement : undefined;
      if (!layout || !list) return;
      const onScroll = (): void => {
        this.colHead()?.nativeElement.classList.toggle('is-under', list.scrollTop > 0);
        if (Date.now() > this.settleUntil) this.scrolls[layout] = list.scrollTop;
      };
      list.addEventListener('scroll', onScroll, { passive: true });
      onCleanup(() => list.removeEventListener('scroll', onScroll));
    });

    /* A chat opened to write in keeps that only while it is the open one. */
    effect(() => {
      const key = this.chatKey();
      untracked(() => {
        const writing = this.store.writing();
        if (writing !== null && writing !== key) this.store.writing.set(null);
      });
    });
    /* "Nieuw bericht" for the chat that is open already: its writing bar takes the cursor at once. */
    effect(() => {
      this.store.writeAsks();
      untracked(() => {
        const key = this.store.writing();
        if (key !== null && key === this.chatKey()) this.chatView()?.focusComposer();
      });
    });

    /* The sentinel under the rows: reaching it reads the next page. Where the list scrolls on its own, that scroller
       is the root, so the next page is on its way 240 px before the end there too. Not while a search found mails:
       they stand under the chats, and chats read in by themselves would keep pushing them out of reach ("Meer
       laden" still reads more). */
    effect(() => {
      const sentinel = this.more()?.nativeElement;
      const root = this.beside() ? this.scroller()?.nativeElement ?? null : null;
      this.moreObserver?.disconnect();
      this.moreObserver = null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      this.moreObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !this.hits().length) void this.loadMore();
      }, { root, rootMargin: '240px' });
      this.moreObserver.observe(sentinel);
    });

    /* The phone's list scrolls with the window: where it stands is kept while it is in view (not under a chat). */
    afterNextRender(() => window.addEventListener('scroll', this.onWindowScroll, { passive: true }));
    /* The phone's chips scroll sideways: the pressed view is brought into sight when the list opens on it or comes back
       to it, and the row fades at its end while there is more (P35). Their figures change their width. */
    afterRenderEffect(() => {
      const row = this.chipRow()?.nativeElement;
      this.show();
      this.store.summary();
      this.narrowed();
      if (!row) return;
      revealPressed(row);
      markCut(row);
    });
    effect((onCleanup) => {
      const row = this.chipRow()?.nativeElement;
      if (!row) return;
      const update = (): void => markCut(row);
      row.addEventListener('scroll', update, { passive: true });
      const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
      resize?.observe(row);
      onCleanup(() => {
        row.removeEventListener('scroll', update);
        resize?.disconnect();
      });
    });
    destroyRef.onDestroy(() => {
      this.destroyed = true;
      /* The store outlives the page: a chat that was opened to write in is not opened that way again on return. */
      this.store.writing.set(null);
      clearTimeout(this.searchTimer);
      this.moreObserver?.disconnect();
      window.removeEventListener('scroll', this.onWindowScroll);
    });
  }

  /* ------------------------------------------------------------ the list's place (P27) */

  private readonly onWindowScroll = (): void => {
    if (this.split() === null && !this.desktop.active() && this.chatKey() === null && !this.opening() && Date.now() > this.settleUntil) {
      this.scrolls.phone = window.scrollY;
    }
  };

  /**
   * The phone's list back where it stood, after the router's own scroll to the top that follows every navigation (twice:
   * a slow frame). A list never shown in this layout (the chat was opened in the split, then the Duo folded) brings the
   * chat it comes back from into sight instead.
   */
  private restoreWindow(from: ChatKey | null = null): void {
    const top = this.scrolls.phone;
    this.settleUntil = Date.now() + SETTLE_MS;
    for (const delay of [0, 80]) {
      setTimeout(() => {
        if (this.destroyed || this.chatKey() !== null || this.split() !== null) return;
        if (top !== undefined) {
          if (window.scrollY !== top) window.scrollTo(0, top);
        } else if (from !== null) {
          this.host.nativeElement.querySelector(`[data-row="${CSS.escape(from)}"]`)?.scrollIntoView({ block: 'center' });
        }
      }, delay);
    }
  }

  /** The split's list column where it stood in this layout, the open chat's row in sight. */
  private restoreSplit(layout: MailSplit): void {
    const list = this.scroller()?.nativeElement;
    if (!list || this.split() !== layout) return;
    this.settleUntil = Date.now() + SETTLE_MS;
    list.scrollTop = this.scrolls[layout] ?? 0;
    this.colHead()?.nativeElement.classList.toggle('is-under', list.scrollTop > 0);
    if (this.revealPending && this.revealOpenRow()) this.revealPending = false;
  }

  /**
   * Brings the open chat's row into the split's list column, as little as it takes (the 'nearest' of scrollIntoView,
   * inside the column only: never the page): under the column's sticky header, above its foot. False while the row
   * is not drawn yet (the list is still on its way).
   */
  private revealOpenRow(): boolean {
    const key = this.chatKey();
    const list = this.scroller()?.nativeElement;
    if (key === null || !list || this.split() === null) return false;
    const row = list.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);
    if (!row) return false;
    const box = list.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    const top = box.top + (this.colHead()?.nativeElement.offsetHeight ?? 0) + 8;
    const bottom = box.bottom - (parseFloat(getComputedStyle(list).paddingBottom) || 0);
    this.settleUntil = Date.now() + SETTLE_MS;
    if (rect.top < top) list.scrollTop -= Math.ceil(top - rect.top);
    else if (rect.bottom > bottom) list.scrollTop += Math.ceil(rect.bottom - bottom);
    const layout = this.split();
    if (layout) this.scrolls[layout] = list.scrollTop;
    return true;
  }

  /* ------------------------------------------------------------ the address */

  /**
   * Takes what is shown from the address. An old address is translated first and replaced, so the rest of the page
   * only knows today's words: /mail/<id> asks the server which chat that conversation belongs to; one relation's
   * mail (?klant= and its kin) is that relation's chat; ?map=klaar and ?map=ster are ?toon=; ?nieuw=1 opens a chat
   * to write in (the one ?chat= names, the relation's, the one of ?aan=), or the people picker.
   * Round 8: ?q= (the native search's hand-off, 'Meer in Meldingen') is searched for when it is new in the address;
   * typing never writes it there. Chats and Meldingen each keep their own search.
   */
  private readAddress(): void {
    const snapshot = this.route.snapshot;
    if (snapshot === this.addressRead) return;
    this.addressRead = snapshot;
    const params = snapshot.queryParamMap;
    const navigation = this.router.currentNavigation();
    /* A step of the app's own onto a new history entry: the phone's back from a chat can take it back. */
    const pushed = !!navigation && navigation.trigger === 'imperative' && !navigation.extras.replaceUrl && navigation.previousNavigation !== null;
    const thread = threadOf(snapshot.paramMap.get('id'));
    const patch = oldWords(params);
    const write = params.get('nieuw') === '1';
    /* An old address takes two steps (as it came, then replaced by its translation): the first says how it arrived. */
    const arrived = this.arrival ?? pushed;
    this.arrival = thread !== null || patch ? arrived : null;
    if (thread !== null) {
      /* The phone shows a waiting screen meanwhile; its back goes where the chat's own will. */
      this.backSteps = arrived;
      void this.resolveThread(thread, patch ?? {}, write);
    } else if (this.resolving !== null) {
      /* The address moved on (the chat was found, or the reader went back meanwhile): the question is no longer open. */
      this.resolving = null;
      this.opening.set(false);
    }
    if (thread === null && patch) {
      const party = partyOf(params);
      const key = party ? chatKeyOfParty(party.type, party.id) : null;
      const named = params.get('chat');
      if (key && named === null) patch['chat'] = key;
      if (write) {
        /* To whom: the chat the address names, else the relation's (to the ?aan= address when one is given), else the
           address's (or its relation's); else the picker asks. */
        const target = (named !== null && parseChatKey(named) ? named : null) ?? key;
        const to = parseAddresses(params.get('aan') ?? '').addresses[0];
        if (target) this.store.startChat(target, to ? { to } : {});
        else if (to) void this.store.writeTo(to);
        else this.store.picking.set({});
      }
      void this.router.navigate(['/mail'], { queryParams: patch, queryParamsHandling: 'merge', replaceUrl: true });
      return;
    }

    const key = params.get('chat');
    const message = Number(params.get('m'));
    const kind = kindOf(params.get('soort'));
    /* Meldingen entered by a step of the app's own (the Chats list's row): its back 'Chats' is a step back. */
    if (kind === 'NOTIFICATIONS' && !this.automatic()) this.noticesPushed = pushed;
    this.show.set(showOf(params.get('toon')));
    this.kind.set(kind);
    const box = Number(params.get('box'));
    this.mailboxId.set(Number.isInteger(box) && box > 0 ? box : null);
    const searched = this.takeQuery(kind === 'NOTIFICATIONS' ? 'notices' : 'people', params.get('q'));
    this.setChat(key !== null && parseChatKey(key) ? key : null, Number.isInteger(message) && message > 0 ? message : null, arrived);
    /* Only a change of what is shown reads the list again (or words the address brought); opening a chat keeps it. */
    const what = [this.show(), this.kind(), this.mailboxId()].join('|');
    if ((what !== this.what || searched) && !this.detailRole) {
      this.what = what;
      clearTimeout(this.searchTimer);
      void this.reload();
    }
  }

  /**
   * The words to search with for the half of the mail on view: each screen keeps its own (Chats' search stands again on
   * the way back from Meldingen), and a ?q= that is new in the address takes over (trimmed, at most QUERY_MOST letters).
   * True when the words changed.
   */
  private takeQuery(scope: 'people' | 'notices', param: string | null): boolean {
    const before = this.query();
    if (scope !== this.scopeShown) {
      if (this.scopeShown) this.scopeWords[this.scopeShown] = before;
      this.query.set(this.scopeWords[scope]);
      this.scopeShown = scope;
    }
    const typed = (param ?? '').trim().slice(0, QUERY_MOST);
    if (typed !== this.addressWords[scope]) {
      this.addressWords[scope] = typed;
      if (typed && typed !== this.query()) this.query.set(typed);
    }
    return searchWords(this.query()) !== searchWords(before);
  }

  private setChat(key: ChatKey | null, message: number | null, arrived: boolean): void {
    const before = this.chatKey();
    if (key !== null && before === null) {
      this.backSteps = arrived;
      if (!this.beside() && !this.desktop.active() && Date.now() > this.settleUntil) this.scrolls.phone = window.scrollY;
    }
    /* The row of the chat that was being read stayed where it stood; now that another opens (or none) it goes with what the list shows. */
    if (before !== null && before !== key) this.rows.update((rows) => rows.filter((row) => row.key !== before || this.fits(row)));
    if (key !== null) {
      const index = this.rows().findIndex((row) => row.key === key);
      if (index >= 0) this.lastIndex = index;
    }
    this.chatKey.set(key);
    this.focusMessage.set(key === null ? null : message);
  }

  /**
   * /mail/<id>: the chat that conversation belongs to takes the address, at the conversation's newest mail (with
   * ?nieuw=1 its writing bar takes the cursor).
   */
  private async resolveThread(id: number, patch: Record<string, string | null>, write: boolean): Promise<void> {
    if (this.resolving === id) return;
    this.resolving = id;
    this.opening.set(true);
    try {
      const found = await this.chats.ofThread(id);
      if (this.destroyed || this.resolving !== id) return;
      if (write) this.store.startChat(found.key);
      await this.router.navigate(['/mail'], {
        queryParams: { ...patch, chat: found.key, m: found.messageId }, queryParamsHandling: 'merge', replaceUrl: true,
      });
    } catch (failure: unknown) {
      if (this.destroyed || this.resolving !== id) return;
      this.ui.toast(messageOf(failure, 'Dit gesprek kon niet worden geopend.'), 'err');
      await this.router.navigate(['/mail'], { queryParams: patch, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /* ------------------------------------------------------------ list */

  /**
   * Reads the first page of what is shown. The rows in view stay until the answer is in: no skeleton on every
   * keystroke or chip, only before the very first answer. Quiet: a background refresh of the same list, which keeps
   * as many rows as were shown and the open chat's row where it stands.
   */
  async reload(quiet = false): Promise<void> {
    const version = ++this.listVersion;
    const query = this.listQuery();
    /* A refresh keeps rows only of the question they answered: with another one on its way (words typed, a chip) it becomes that list. */
    const fresh = !quiet || JSON.stringify(query) !== JSON.stringify(this.shown);
    const limit = fresh ? PAGE : Math.min(MOST, Math.max(PAGE, this.rows().length));
    this.searched = query.q ?? '';
    this.loading.set(true);
    if (fresh) this.swapping.set(true);
    try {
      const page = await this.chats.list({ ...query, limit });
      if (version !== this.listVersion || this.destroyed) return;
      if (fresh) {
        this.rows.set(page.items);
        this.nextCursor.set(page.nextCursor);
        this.scroller()?.nativeElement.scrollTo({ top: 0 });
      } else {
        this.takeQuiet(page, limit);
      }
      this.shown = query;
      this.notices.set(page.notices ?? []);
      this.hits.set(page.hits ?? []);
      this.hitWords.set(this.searched);
      this.listError.set(null);
      this.ready.set(true);
      this.watchMore();
      /* A split that started with a chat open: its row once the rows are drawn. */
      if (this.revealPending) afterNextRender(() => { if (this.revealOpenRow()) this.revealPending = false; }, { injector: this.injector });
    } catch (failure: unknown) {
      if (version !== this.listVersion || this.destroyed) return;
      this.listError.set(messageOf(failure, 'De chats konden niet worden geladen.'));
      /* Under the error the rows of another view or search would say the wrong thing; a refresh keeps its own. */
      if (fresh) {
        this.rows.set([]);
        this.notices.set([]);
        this.hits.set([]);
        this.nextCursor.set(null);
        this.shown = null;
      }
      this.ready.set(true);
    } finally {
      if (version === this.listVersion) {
        this.loading.set(false);
        this.swapping.set(false);
      }
    }
  }

  /**
   * A background refresh's answer. One answer holds at most a hundred rows; a list scrolled further keeps its older
   * rows under the fresh ones (they still follow the old cursor), so it never collapses under the reader.
   */
  private takeQuiet(page: ChatPage, limit: number): void {
    const shown = this.rows();
    let items = page.items;
    let cursor = page.nextCursor;
    const last = items[items.length - 1];
    if (shown.length > limit && cursor && last) {
      const fresh = new Set(items.map((row) => row.key));
      const until = Date.parse(last.lastMessageAt);
      const older = shown.filter((row) => !fresh.has(row.key) && Date.parse(row.lastMessageAt) <= until);
      if (older.length) {
        items = [...items, ...older];
        cursor = this.nextCursor();
      }
    }
    this.rows.set(this.withOpenRow(items));
    this.nextCursor.set(cursor);
  }

  async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    const query = this.shown;
    if (!cursor || !query || this.loadingMore() || this.loading()) return;
    const version = this.listVersion;
    this.loadingMore.set(true);
    let added = 0;
    try {
      /* The next page of the list in view: its own question, not words typed since (Meldingen only come with the first). */
      const page = await this.chats.list({ ...query, withNotices: undefined, cursor, limit: PAGE });
      if (version !== this.listVersion || this.destroyed) return;
      const known = new Set(this.rows().map((row) => row.key));
      const next = page.items.filter((row) => !known.has(row.key));
      added = next.length;
      this.rows.update((rows) => [...rows, ...next]);
      this.nextCursor.set(page.nextCursor);
    } catch (failure: unknown) {
      if (version === this.listVersion) this.ui.toast(messageOf(failure, 'Meer chats laden is niet gelukt.'), 'err');
    } finally {
      this.loadingMore.set(false);
      /* A short page can leave the sentinel in view, and the observer only tells when that changes: look again. */
      if (added > 0) this.watchMore();
    }
  }

  /** Looks at the sentinel anew once the rows are drawn: an observer reports again when it starts to watch. */
  private watchMore(): void {
    afterNextRender(() => {
      const sentinel = this.more()?.nativeElement;
      if (!sentinel || !this.moreObserver) return;
      this.moreObserver.unobserve(sentinel);
      this.moreObserver.observe(sentinel);
    }, { injector: this.injector });
  }

  /** The question for the list in view; a search of the people's chats also asks for the Meldingen it finds (P03). */
  private listQuery(): ChatListQuery {
    const kind = this.kind();
    const q = searchWords(this.query()) || undefined;
    const people = kind !== 'NOTIFICATIONS';
    return {
      scope: people ? 'people' : 'notifications', filter: this.show(), kind: people ? kind : 'ALL',
      mailboxId: this.mailboxId() ?? undefined, q, withNotices: people && !!q ? true : undefined,
    };
  }

  /** A fresh page never drops the chat being read: its row stays where it stood until another is opened. */
  private withOpenRow(items: ChatRow[]): ChatRow[] {
    const key = this.chatKey();
    if (key === null || !this.beside() || items.some((row) => row.key === key)) return items;
    const index = this.rows().findIndex((row) => row.key === key);
    if (index < 0) return items;
    const kept = [...items];
    kept.splice(Math.min(index, kept.length), 0, this.rows()[index]);
    return kept;
  }

  /**
   * Something changed on the server: the list again, and the chat being read asks for itself. Not by its row: the
   * row that is kept in place for the reader would never tell that mail came in.
   */
  private async refresh(): Promise<void> {
    void this.chatView()?.refresh();
    /* Enrosed Mail's detail column draws no list. */
    if (!this.detailRole) await this.reload(true);
  }

  /** Whether a row belongs in the list as it is shown; a search through Alle shows the handled chats too. */
  private fits(row: ChatRow): boolean {
    switch (this.show()) {
      case 'UNREAD': return row.unread > 0;
      case 'TO_ANSWER': return row.toAnswer;
      case 'ARCHIVED': return row.archived;
      case 'STARRED': return row.starred;
      default: return !row.archived || this.searched !== '';
    }
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.searchTimer);
    /* One letter asks nothing; the list reads again when the words it was asked with are no longer the ones typed. */
    const words = searchWords(value);
    if (words === this.searched) return;
    this.searchTimer = setTimeout(() => void this.reload(), words ? 260 : 0);
  }

  clearSearch(event: Event): void {
    if (!this.query()) return;
    event.stopPropagation();
    this.search('');
  }

  /** Everything that narrows the list goes: the words, the kind, Met ster, the mailbox. The view (a chip, a place) stays. */
  clearFilters(): void {
    clearTimeout(this.searchTimer);
    this.query.set('');
    const chips = this.narrowed();
    if (chips.length) {
      void this.router.navigate(['/mail'], { queryParams: Object.assign({}, ...chips.map((chip) => chip.clear)) as Params, queryParamsHandling: 'merge', replaceUrl: true });
    } else {
      void this.reload();
    }
  }

  /**
   * Meldingen's back 'Chats': a step back in history when the Chats list's row pushed it (in the split also past the
   * chats opened beside it: they are one screen), else to the chats in place.
   */
  closeNotices(): void {
    const below = this.history.below();
    if (this.noticesPushed && below !== null && navPath(below) === '/mail' && kindOf(this.router.parseUrl(below).queryParamMap.get('soort')) !== 'NOTIFICATIONS') {
      this.history.back('/mail');
    } else {
      void this.router.navigate(['/mail'], { queryParams: { soort: null, toon: null, chat: null, m: null, q: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /** The figure on a chip: chats with unread mail, chats that wait on us; in Meldingen its unread chats. */
  countOf(show: ChatFilter): number {
    const info = this.store.summary();
    if (!info) return 0;
    if (this.automatic()) return show === 'UNREAD' ? info.unreadNotices ?? 0 : 0;
    return show === 'UNREAD' ? info.unreadChats ?? 0 : show === 'TO_ANSWER' ? info.toAnswer ?? 0 : 0;
  }

  /** No mailbox yet, on a server that offers the example one (test, local): one press shows what the app does. */
  readonly addingDemo = signal(false);

  async addDemo(): Promise<void> {
    if (this.addingDemo()) return;
    this.addingDemo.set(true);
    try {
      await this.inbox.addDemoMailbox();
      await Promise.all([this.store.loadMailboxes(), this.store.poll()]);
      await this.reload();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De voorbeeldmailbox kon niet worden toegevoegd.'), 'err');
    } finally {
      this.addingDemo.set(false);
    }
  }

  /* ------------------------------------------------------------ rows */

  /** Someone's mail that has waited more than two days for our answer: its time is tinted, here and on the phone. */
  lateOf(row: ChatRow): boolean {
    return row.toAnswer && row.kind === 'CONVERSATION' && row.lastDirection === 'IN' && this.store.now() - Date.parse(row.lastMessageAt) > LATE_MS;
  }

  timeOf(at: string): string {
    return rowTime(at, this.store.now());
  }

  /** The first words after the subject; a subject the server made from them is not said twice ("Tot morgen! · Tot morgen!"). */
  snipOf(row: ChatRow): string {
    let snip = this.snips.get(row);
    if (snip === undefined) {
      snip = row.subject ? snippetAfterSubject(row.subject, row.snippet) : row.snippet ?? '';
      this.snips.set(row, snip);
    }
    return snip;
  }

  /** "morgen", "ma 14 dec": the day a chat comes back by itself; a desk row shows a clock with it as its title, a phone row the day itself. */
  reminderOf(row: ChatRow): string | null {
    return reminderDay(row.reminderOn, this.store.now());
  }

  /** A handled chat says so where the list holds the others too: among search results, beside its open chat. */
  pillOf(row: ChatRow): string | null {
    return row.archived && this.show() !== 'ARCHIVED' ? 'Afgehandeld' : null;
  }

  /** The open chat changed (read, Afgehandeld, a sent mail, a link): its row follows where it stands, and so do the counts. */
  chatChanged(row: ChatRow): void {
    const fallback = this.openFallback();
    const before = this.rows().find((entry) => entry.key === row.key) ?? (fallback?.key === row.key ? fallback : null);
    this.openFallback.set(row);
    this.rows.update((rows) => rows.map((entry) => (entry.key === row.key ? row : entry)));
    /* The counts move only with what they count: a chat that was merely read in (J, K) asks the server nothing more. */
    if (!before || before.unread !== row.unread || before.toAnswer !== row.toAnswer || before.archived !== row.archived) void this.store.poll();
  }

  /**
   * The open chat got another key (its address was linked to a relation, a first mail went to someone known): the
   * address follows without a new history entry and without moving the reader, and its row takes the new key (or
   * leaves, when the relation's chat already has a row).
   */
  chatMoved(key: ChatKey): void {
    const before = this.chatKey();
    if (before === null || before === key) return;
    const known = this.openFallback();
    this.rows.update((rows) => {
      const listed = rows.some((row) => row.key === key);
      return rows.flatMap((row) => (row.key !== before ? [row] : listed ? [] : [known?.key === key ? known : { ...row, key }]));
    });
    void this.router.navigate(['/mail'], { queryParams: { chat: key, m: null }, queryParamsHandling: 'merge', replaceUrl: true, scroll: 'manual' });
    void this.store.poll();
  }

  /** The chat asks to be left (Afgehandeld on a phone, a contact that was removed): back to the list; beside the list its place empties. */
  chatClosed(): void {
    if (this.beside()) void this.router.navigate(['/mail'], { queryParams: { chat: null, m: null }, queryParamsHandling: 'merge', replaceUrl: true });
    else this.closeChat();
  }

  /** The phone's back from a chat: the screen it was opened from, or the list. */
  closeChat(): void {
    if (this.backSteps) {
      this.location.back();
    } else {
      void this.router.navigate(['/mail'], { queryParams: { chat: null, m: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /* ------------------------------------------------------------ acting from the list */

  /**
   * Afgehandeld, or back among the chats, from the list itself (a swipe, the button under the pointer, the menu).
   * The row follows at once, as the finger expects; the server's answer comes after it, and a refusal reads the list
   * again. Handled means read too, so the count on the Chats tab follows what was dealt with, but only once
   * "Ongedaan maken" has had its time: an undo then finds every mail as unread as it was (the server can only mark one
   * conversation unread again), and Gmail never hears of a read that was taken back. The toast is the chat's name on
   * one short line beside its "Ongedaan maken" (a name and a word do not fit one line of a toast beside it): handled one
   * after another, the toasts stack, and each says whom its undo brings back.
   */
  async archiveRow(row: ChatRow, archived: boolean): Promise<void> {
    const reads = archived && row.unread > 0;
    /* A read still waiting for this chat goes: it is handled again, or put back by hand. */
    this.dropRead(row.key);
    this.place(archived ? { ...row, archived: true, toAnswer: false, unread: 0 } : { ...row, archived: false }, false);
    try {
      const answer = await this.chats.setArchived(row.key, archived);
      this.place(reads ? { ...answer.chat, unread: 0 } : answer.chat);
      if (!archived) return;
      if (reads) {
        this.pendingReads.set(row.key, setTimeout(() => {
          this.pendingReads.delete(row.key);
          void this.readHandled(answer.chat);
        }, UNDO_MS));
      }
      /* What happened and to whom, on one line beside its undo (P43). */
      this.ui.toast(`Afgehandeld · ${shortName(answer.chat.name || row.name)}`, 'ok', {
        label: 'Ongedaan maken',
        run: () => {
          this.dropRead(row.key);
          void this.undoArchive(row.key, answer.undo);
        },
      });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, archived ? 'Afhandelen is niet gelukt.' : 'Terugzetten is niet gelukt.'), 'err');
      void this.reload(true);
    }
  }

  /**
   * The read that goes with Afgehandeld, after its undo had its time. Not when the list shows the chat back among the
   * others meanwhile (put back, or newer mail came in: that mail nobody has seen yet). The row and the counts follow,
   * also when the list was left in the meantime.
   */
  private async readHandled(handled: ChatRow): Promise<void> {
    const now = this.rows().find((row) => row.key === handled.key);
    if (now && (!now.archived || Date.parse(now.lastMessageAt) > Date.parse(handled.lastMessageAt))) return;
    try {
      const next = await this.chats.setRead(handled.key, true);
      if (this.destroyed) void this.store.poll();
      else this.place(next);
    } catch { /* the chat stays unread: Ongelezen still lists it */ }
  }

  private dropRead(key: ChatKey): void {
    clearTimeout(this.pendingReads.get(key));
    this.pendingReads.delete(key);
  }

  private async undoArchive(key: ChatKey, undo: ChatUndo[]): Promise<void> {
    try {
      await this.chats.setArchived(key, false, undo);
      if (key === this.chatKey()) void this.chatView()?.refresh();
      void this.reload(true);
      void this.store.poll();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
    }
  }

  /** The round button under the pointer (a desk): one press handles one chat, also as a double click or while the next row slides under it. */
  doneByPointer(row: ChatRow): void {
    const now = Date.now();
    if (now - this.doneAt < DONE_AGAIN_MS) return;
    this.doneAt = now;
    void this.archiveRow(row, !row.archived);
  }

  toggleRead(row: ChatRow): void {
    /* Read or unread by hand wins over the read Afgehandeld still has waiting. */
    this.dropRead(row.key);
    void this.act(() => this.chats.setRead(row.key, row.unread > 0));
  }

  toggleStar(row: ChatRow): void {
    void this.act(() => this.chats.setStarred(row.key, !row.starred));
  }

  private async act(action: () => Promise<ChatRow>): Promise<void> {
    try {
      this.place(await action());
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    }
  }

  /**
   * A row after something was done to it from the list: it follows where it stands, or leaves a list it no longer
   * fits. The row of the chat being read stays beside its chat. Once the server answered (`settled`) that chat reads
   * itself again and the counts follow.
   */
  private place(row: ChatRow, settled = true): void {
    const reading = row.key === this.chatKey();
    const stays = this.fits(row) || (reading && this.beside());
    this.rows.update((rows) => (stays ? rows.map((entry) => (entry.key === row.key ? row : entry)) : rows.filter((entry) => entry.key !== row.key)));
    if (!settled) return;
    if (reading) {
      this.openFallback.set(row);
      void this.chatView()?.refresh();
    }
    void this.store.poll();
  }

  /** A full swipe to the right: Afgehandeld, the house's "done" side; on a handled chat it puts it back. */
  swiped(row: ChatRow, side: 'start' | 'end'): void {
    if (side === 'start') void this.archiveRow(row, !row.archived);
  }

  /** The row's menu: a right click on a desk, "Meer" behind a phone's swipe to the left. */
  openRowMenu(event: MouseEvent | null, row: ChatRow): void {
    event?.preventDefault();
    this.rowMenu.set({ row, point: event ? { x: event.clientX, y: event.clientY } : null });
  }

  rowMenuItems(row: ChatRow): ContextMenuItem[] {
    const items: ContextMenuItem[] = [
      row.archived ? { id: 'archive', label: 'Terugzetten', iconName: 'restore' } : { id: 'archive', label: 'Afgehandeld', iconName: 'tick' },
      { id: 'read', label: row.unread > 0 ? 'Als gelezen markeren' : 'Als ongelezen markeren', iconName: 'mail' },
      { id: 'star', label: row.starred ? 'Ster weghalen' : 'Ster geven', iconName: row.starred ? 'star-fill' : 'star' },
    ];
    /* A reminder brings a chat back among the ones to answer; a handled chat is put back first. */
    if (!row.archived) items.push({ id: 'remind', label: 'Herinner mij', hint: reminderDay(row.reminderOn, this.store.now()) ?? undefined, iconName: 'recent' });
    return items;
  }

  pickRowMenu(menu: RowMenu, id: string): void {
    this.rowMenu.set(null);
    /* The row as it is now: the menu may have stood open while mail came in. */
    const row = this.rows().find((entry) => entry.key === menu.row.key) ?? menu.row;
    if (id === 'archive') void this.archiveRow(row, !row.archived);
    else if (id === 'read') this.toggleRead(row);
    else if (id === 'star') this.toggleStar(row);
    else if (id === 'remind') this.reminderMenu.set({ row, point: menu.point });
  }

  /** "Herinner mij": the days the chat can come back on, the chosen one ticked; a set day can be taken away. */
  reminderItems(row: ChatRow): ContextMenuItem[] {
    const items: ContextMenuItem[] = reminderChoices(this.store.now()).map((choice) => ({
      id: choice.date ?? '', label: choice.label, hint: choice.hint, checked: row.reminderOn === choice.date,
    }));
    if (row.reminderOn) items.push({ id: 'none', label: 'Geen herinnering', divider: true });
    return items;
  }

  pickReminder(row: ChatRow, id: string): void {
    this.reminderMenu.set(null);
    void this.act(() => this.chats.setReminder(row.key, id === 'none' ? null : id));
  }

  /* ------------------------------------------------------------ the kinds */

  openFilter(event: Event | null): void {
    const rect = this.desktop.active() ? (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect() : undefined;
    this.filterMenu.set(rect ? { x: Math.max(8, rect.left), y: rect.bottom + 4 } : null);
  }

  /**
   * What the list can be narrowed to, the chosen ones ticked: the kinds, Met ster, and on a phone the mailboxes when
   * there are several. Meldingen is a screen of its own (the row on top of Chats; a desk's side bar), never a kind here.
   */
  filterItems(): ContextMenuItem[] {
    const desk = this.desktop.active();
    const kind = this.kind();
    const boxes = desk ? [] : this.store.mailboxes() ?? [];
    return [
      ...KINDS.filter((entry) => entry.id !== 'NOTIFICATIONS').map((entry) => ({ id: entry.param, label: entry.label, iconName: entry.icon, checked: kind === entry.id })),
      { id: 'ster', label: 'Met ster', iconName: 'star', checked: this.show() === 'STARRED', divider: true },
      ...(boxes.length > 1 ? boxes.map((box, index) => ({ id: `box:${box.id}`, label: box.email, iconName: 'mail', checked: this.mailboxId() === box.id, divider: index === 0 })) : []),
    ];
  }

  /** A second choice of the same one lets go of it. */
  pickFilter(id: string): void {
    this.filterMenu.set(false);
    const box = id.startsWith('box:') ? Number(id.slice('box:'.length)) : null;
    const queryParams: Params = box !== null ? { box: this.mailboxId() === box ? null : box }
      : id === 'ster' ? { toon: this.show() === 'STARRED' ? null : 'ster' } : { soort: this.kind() === kindOf(id) ? null : id };
    void this.router.navigate(['/mail'], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /* ------------------------------------------------------------ keys (desk) */

  /**
   * J/K walk the list, R goes to the writing bar, E marks Afgehandeld, U turns read and unread, C starts a new
   * message, "/" goes to the search: only on a desk, never while typing or under a sheet.
   */
  @HostListener('window:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!this.desktop.active() || event.defaultPrevented || event.altKey) return;
    const context = keyContext(event, null);
    if (context.typing || context.overlayOpen || context.mod) return;
    const key = event.key.toLowerCase();
    const open = this.openRow();
    if (key === 'j' || key === 'k') {
      const rows = this.rows();
      if (!rows.length) return;
      const at = rows.findIndex((row) => row.key === this.chatKey());
      /* Without an open chat in the list: J takes the row where the last one stood, K the one above it. */
      const next = Math.min(rows.length - 1, Math.max(0, at >= 0 ? at + (key === 'j' ? 1 : -1) : this.lastIndex - (key === 'j' ? 0 : 1)));
      if (next === at) return;
      event.preventDefault();
      void this.router.navigate(['/mail'], { queryParams: { chat: rows[next].key, m: null }, queryParamsHandling: 'merge' });
      afterNextRender(() => this.host.nativeElement.querySelector(`[data-row="${CSS.escape(rows[next].key)}"]`)?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
    } else if (key === 'r' && this.chatView()) {
      event.preventDefault();
      this.chatView()?.focusComposer();
    } else if (key === 'e' && this.chatView() && !open?.archived) {
      event.preventDefault();
      void this.chatView()?.archive();
    } else if (key === 'u' && open) {
      event.preventDefault();
      this.toggleRead(open);
    } else if (key === 'c' && this.hasMailbox()) {
      event.preventDefault();
      this.store.compose();
    } else if (key === '/') {
      const field = this.host.nativeElement.querySelector<HTMLInputElement>('[data-page-search]');
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.select();
    }
  }
}

/**
 * Scrolls a sideways chip row so its pressed view chip stands whole in sight, the row's inset beside it. Only the row
 * moves (never the page, as scrollIntoView could); a chip in sight already leaves it as it is.
 */
function revealPressed(row: HTMLElement): void {
  const chip = row.querySelector<HTMLElement>('[data-view][aria-pressed="true"]');
  if (!chip || row.scrollWidth <= row.clientWidth) return;
  const box = row.getBoundingClientRect();
  const rect = chip.getBoundingClientRect();
  const inset = 16;
  if (rect.right > box.right - inset) row.scrollLeft += Math.ceil(rect.right - box.right + inset);
  else if (rect.left < box.left + inset) row.scrollLeft -= Math.ceil(box.left + inset - rect.left);
}

/** Marks a sideways chip row that has more to its right (.is-cut: its end fades), as it stands now. */
function markCut(row: HTMLElement): void {
  row.classList.toggle('is-cut', Math.ceil(row.scrollLeft + row.clientWidth) < row.scrollWidth - 1);
}

/** The conversation of an old /mail/<id> address; null for today's /mail. */
function threadOf(id: string | null): number | null {
  const thread = Number(id);
  return id !== null && Number.isInteger(thread) && thread > 0 ? thread : null;
}

/** The relation whose mail an old address asked for (?klant=12): the first of the old words with a usable id. */
function partyOf(params: ParamMap): { type: InboxPartyType; id: number } | null {
  for (const entry of PARTY_WORDS) {
    const id = Number(params.get(entry.word));
    if (params.has(entry.word) && Number.isInteger(id) && id > 0) return { type: entry.type, id };
  }
  return null;
}

/**
 * The old words of an address as what to change in it: every one of them goes, and ?map=klaar and ?map=ster come
 * back as ?toon= (the other folders are gone: Alle holds them). Null for an address without old words.
 */
function oldWords(params: ParamMap): Record<string, string | null> | null {
  const patch: Record<string, string | null> = {};
  for (const word of ['map', 'nieuw', 'aan', ...PARTY_WORDS.map((entry) => entry.word)]) {
    if (params.has(word)) patch[word] = null;
  }
  if (!Object.keys(patch).length) return null;
  const map = params.get('map');
  if (!params.has('toon') && (map === 'klaar' || map === 'ster')) patch['toon'] = map === 'klaar' ? 'afgehandeld' : 'ster';
  return patch;
}
