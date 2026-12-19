import { ChatCategories } from './data/chat-categories';
import { CATEGORIES, CATEGORY_WORDS, badge, canCategorize, categories, categoryKeys, categoryOf, nextUnreadChat, type Category } from './list/mail-priority';
import { BillsApi, billId, type Bill, type BillPage } from './data/bills-api';
import { billWhat, billWord, money } from './list/bill-list';
import { ChatListCopy } from './data/chat-list-copy';
import { MailListMemory } from './data/mail-list-memory';
import { chatTime } from './ui/mail-kit';
import { HiddenSenders } from './data/hidden-senders';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, TemplateRef, ViewEncapsulation, afterNextRender, computed, effect, inject, signal, untracked, viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, type ParamMap, type Params } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import {
  ChatApi, chatKeyOfParty, parseChatKey, seenAt, type ChatArchived, type ChatFilter, type ChatHit, type ChatKey, type ChatListQuery, type ChatPage, type ChatRow,
} from '../../core/api/chat-api';
import { InboxApi, type InboxPartyType } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import type { HostAction, HostTitleRow } from '../../core/platform/host';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { navPath } from '../../core/platform/nav-history';
import { NavHistory } from '../../core/platform/nav-history-service';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { HybridActions } from '../../shared/hybrid-actions';
import { HostPage, menuRows } from '../../shared/host-page';
import { keyContext } from '../../shared/key-context';
import { Ui, escapeHtml } from '../../shared/ui';
import { CrmCard } from './crm-card';
import { ClaudeDesk } from './claude/claude-desk';
import { ClaudeSeat } from './claude/claude-seat';
import { KIND_WORD } from './crm-model';
import { CrmUnknownCard } from './crm/crm-unknown-card';
import { InboxChat } from './inbox-chat';
import { parseAddresses, reminderChoices, reminderDay, searchWords, shortName } from './inbox-model';
import { WORK_VIEWS, type QuickView } from './list/quick-views';
import { ChatList } from './list/chat-list';
import { sameRow } from './list/list-model';
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { KINDS, MailStore, SHOWS, kindOf, showOf, type MailKind } from './mail-store';
import { MailFrame } from './ui/mail-frame';
import { MailIcon } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem } from './ui/mail-overlay';
import { MailUndo } from './ui/mail-undo';
import { MailSearch, MailSearchApi } from './data/search-api';
import { parseSearchIntent } from './data/search-intent';
import { ChatSelect } from './list/chat-select';

const PAGE = 40;
/** The most rows the server gives in one answer. */
const MOST = 100;
/** The most Meldingen chats a search of the people's chats answers (withNotices): with that many there may be more. */
const NOTICES_MOST = 10;
/** The longest search an address may bring (?q=, the native search's hand-off). */
const QUERY_MOST = 200;
/** The list's own action ids in a descriptor (the split routes the rest to the chat). */
const LIST_ACTIONS = new Set(['compose', 'filter', 'settings', 'back', 'old-bills']);
/** The list's own words in the address: what the Chats tab brings back from the last visit. */
const LIST_WORDS = ['cat', 'toon', 'soort', 'box'] as const;
/** The settings row of the lists' native '…'. */
const SETTINGS_ROW = { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings };
const OLD_BILLS_ROW = { id: 'old-bills', label: 'Ouder dan 30 dagen afhandelen', symbol: MAIL_SYMBOLS.archive };

/** How long "Ongedaan maken" stands on the undo bar (decision 14: 5 s), and a moment more before the read that goes with Afgehandeld. */
const UNDO_MS = 5_500;
/** The views as chips, in the reference's order (decision 3): Alle, Ongelezen, Te beantwoorden, Met ster, Afgehandeld. */
const CHIP_ORDER: readonly ChatFilter[] = ['ALL', 'UNREAD', 'TO_ANSWER', 'STARRED', 'ARCHIVED'];
/** A second press this soon after the button under the pointer handled a chat is the same press (a double click, the next row sliding under it). */
const DONE_AGAIN_MS = 450;
/** "/" on one pane goes back to the list first; its search takes the cursor if the list is in front within this time. */
const SEARCH_AFTER_BACK_MS = 2_000;

/** The old words for one relation's mail in the address, each with the kind of chat it now opens. */
const PARTY_WORDS: readonly { word: string; type: InboxPartyType }[] = [
  { word: 'klant', type: 'CUSTOMER' }, { word: 'leverancier', type: 'SUPPLIER' }, { word: 'prospect', type: 'PROSPECT' }, { word: 'contact', type: 'CONTACT' },
];


/**
 * The chats of the mail app (/mail; round 7, Emre: "het moet echt gelijk WhatsApp zijn"): one list of everyone we
 * mail with, newest first, each chat every conversation with that correspondent. No folders: a chat is in the list
 * until someone says Afgehandeld, and a new mail brings it back by itself.
 *
 * Round 9 (web-architecture 2.5, 11.5): the place renders one app-mail-frame in every layout. The list is in the list
 * slot (its own scroller), the chat in the main slot (its seat .mf-chat), the relation card in the drawer slot
 * (&kaart=1: beside the chat from 1280 px, over it on a laptop, a level of its own on one pane and on the Duo). The
 * frame moves the panes by CSS: nothing is destroyed by a turn, a fold or a resize, so the list keeps its place and the
 * chat what is written. With one pane a row pushes the chat (one history entry) and Back returns; with two panes a row
 * replaces (Back never walks through chats, decision 25). The list's head: the title, the menu ("…", or a filter glyph
 * with a rail), Nieuw bericht; the chips are ONE row (Alle, Ongelezen, Te beantwoorden, Met ster, Afgehandeld, and what
 * narrows the list first); the Meldingen row stands on top of Alle in every layout. The list itself is app-mail-chat-list
 * (I/list/, web-architecture 6): rows printed from view-models, one shared hover group, swipe and undo bar, search
 * groups, keys; this place keeps the address, the data, the actions, the chat, the drawer and the descriptors.
 * web-chat replaces the chat in its seat.
 *
 * What is shown is in the address: ?chat=<key> (the open chat; the list stays as it is while one opens), ?m=<mail>
 * (a mail to stand at), ?toon= (ongelezen, beantwoorden, ster, afgehandeld; none is Alle), ?soort= (klanten,
 * leveranciers, contacten, prospects, onbekend, meldingen), ?box=<mailbox>, ?kaart=1 (the relation card beside the
 * chat). Old addresses still land: /mail/<id> of one conversation, ?klant= / ?leverancier= / ?prospect= / ?contact=,
 * ?map= and ?nieuw=1 (&aan=) are translated once and replaced (readAddress).
 * Searching looks through every chat, the handled ones too, and through the text of the mails: the mails found
 * stand under the chats as a group of their own, and one opens its chat at that mail.
 * Fresh mail: the shell's store asks the server every 20 seconds (10 with `fast`); when its change token moved the list
 * reads itself again, quietly, and the open chat is told. The row of the chat being read stays where it stands until
 * another is opened: nothing jumps under the pointer.
 * Inside the native host every state publishes an explicit descriptor (the list, Meldingen, a chat, the card, two panes
 * as one screen), so its buttons, menus and tabs are native (web-architecture 9.1).
 */
@Component({
  selector: 'app-inbox-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [HybridActions, NgTemplateOutlet, HostPage, InboxChat, MailFrame, MailIcon, CrmCard, CrmUnknownCard, ChatList, ClaudeSeat],
  /* One search per visit of the place: its chips, Claude's filters and the files found (data/search-api.ts). */
  providers: [MailSearch, ChatSelect],
  templateUrl: './inbox-page.html',
  styleUrls: ['./list/mail-start.scss','./list/duo-actions.scss'],
  /* The place's own markup (the list's look is list.scss): the main without a chat (6.12): the app's mark, its name and
     what waits, on the wallpaper; the drawer's head: close (beside, over) or back (a level of its own). The type
     shorthands --ml-f-* are set on app-inbox-page by list.scss. */
  styles: `

    app-inbox-page .ml-opening { padding: 24px; }
    app-inbox-page .ml-drawer { display: contents; }
    app-inbox-page .ml-drawer__head { display: flex; align-items: center; gap: 8px; height: calc(var(--em-sz-list-header) + var(--safe-t, 0px));
      padding: var(--safe-t, 0px) 12px 0 4px; border-bottom: 1px solid var(--em-c-hairline); }
    app-mail-app.mail--desk app-inbox-page .ml-drawer__head { padding-left: 12px; }
    app-inbox-page .ml-drawer__title { min-width: 0; overflow: hidden; font: var(--ml-f-name); text-overflow: ellipsis; white-space: nowrap; }
    app-inbox-page .ml-drawer__body { padding-bottom: var(--safe-b, 0px); }
    app-mail-app[data-panes='1'] app-inbox-page .ml-drawer__head:not(.is-named) .ml-drawer__title { opacity: 0; }
    app-inbox-page .ml-drawer__title { transition: opacity var(--em-t-quick) var(--em-ease); }
    /* The open Duo held sideways: nothing to press within 12 px of the fold (a box that starts exactly 12 px after it is
       hit from 0.6 px nearer in Chrome, so the head starts 16 px in, as the CRM pages' right halves do). */
    app-mail-app[data-layout='duo-side'] app-inbox-page .ml-drawer__head { padding-left: 16px; }
  `,
})
export class InboxPage {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  /** The native host (present inside the apps): the page's descriptors. */
  readonly bridge = inject(HostBridge);
  /** The layout state: one pane or two, the drawer's mode, a pointer. */
  readonly layout = inject(MailLayout);
  private readonly overlay = inject(MailOverlay);
  private readonly undo = inject(MailUndo);
  /** ux3 (point D): the list's selection (capability `bulk`). */
  readonly select = inject(ChatSelect);
  private readonly chats = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly history = inject(NavHistory);
  private readonly returns = inject(WorkspaceReturn);
  /** The search's chips, Claude's filters and the files found (the list and its lazy search panel read it). */
  readonly find = inject(MailSearch);
  private readonly searchApi = inject(MailSearchApi);
  /** The open chat (the one chat component of the place: a pose change re-uses it). */
  readonly chatView = viewChild<InboxChat>('chat');
  readonly cardRef = viewChild<CrmCard>('relationCard');
  /** The list (one instance in every layout: its scroll, its search and its rows survive a turn). */
  readonly listView = viewChild(ChatList);
  readonly inboxFrame = viewChild(MailFrame);
  private readonly folderTemplate = viewChild<TemplateRef<unknown>>('folderTemplate');
  readonly focusReader = computed(() => (this.layout.deskControls() || this.layout.landscapeRail()) && this.layout.readingMode() && !!this.chatKey() && !this.cardOpen());
  readonly folderViews = computed<QuickView[]>(() => {
    const info = this.store.summary();
    const counts = info?.counts?.people;
    return [
      {id:'inbox',label:'Postvak',icon:'mail',count:counts?.unread ?? info?.unreadChats},
      {id:'unread',label:'Ongelezen',icon:'chats',filter:'ongelezen',count:counts?.unread ?? info?.unreadChats},
      {id:'answer',label:'Te beantwoorden',icon:'reply',filter:'beantwoorden',count:counts?.toAnswer ?? info?.toAnswer},
      {id:'stars',label:'Met ster',icon:'star',filter:'ster',count:counts?.starred},
      {id:'notices',label:'Meldingen',icon:'bell',kind:'meldingen',count:info?.unreadNotices},
      {id:'done',label:'Afgehandeld',icon:'check',filter:'afgehandeld'},
    ];
  });

  /** The views as chips (decision 3): Alle, Ongelezen, Te beantwoorden, Met ster, Afgehandeld. */
  readonly shows = CHIP_ORDER.map((id) => SHOWS.find((show) => show.id === id)!);
  /** Match the phone: handled notices can be found again, even after the undo bar closes. */
  private readonly noticeShows = this.shows.filter((show) => show.id === 'ALL' || show.id === 'UNREAD' || show.id === 'ARCHIVED');
  /** Two panes side by side (desk, laptop, the open Duo): a row replaces, the open chat's row stays beside it. */
  readonly beside = computed(() => this.layout.panes() === 2);
  /** The relation card beside the open chat (?kaart=1). */
  readonly cardOpen = signal(false);
  readonly claude = inject(ClaudeDesk);
  /** Claude stands beside the mail on a desk, in the relation card's seat. */
  readonly claudeBeside = computed(() => this.claude.open() && this.claude.usable() && this.claude.place() === 'beside' && this.chatKey() !== null);
  /** On a level of its own the drawer's head names the chat once the card's own name has scrolled under it. */
  readonly cardNameGone = signal(false);
  /** The card was pushed from the chat on one pane: its back is a step back in history. */
  private cardPushed = false;

  /* ------------------------------------------------------------ what is shown (from the address) */

  readonly chatKey = signal<ChatKey | null>(null);
  /** The mail the open chat stands at: a search hit, an old link to one conversation. */
  readonly focusMessage = signal<number | null>(null);
  readonly show = signal<ChatFilter>('ALL');
  readonly kind = signal<MailKind>('ALL');
  readonly mailboxId = signal<number | null>(null);
  readonly query = signal('');

  readonly rows = signal<ChatRow[]>([]);
  readonly hidden = inject(HiddenSenders);
  readonly labels = inject(ChatCategories);
  /** The category the address names (?cat=); `category` is the one in force (a search looks through everything). */
  readonly chosen = signal<Category|null>(null);
  readonly category = computed(() => (this.searching() || this.find.filesOnly() ? null : this.chosen()));
  /** Capability `categories`: the server answers the category's list from all mail (CONTRACT-MAIL 3, 4). */
  readonly serverCategory = computed(() => (this.store.can('categories') ? this.category() : null));
  /** Betalingen with people: one row per bill (/bills); in Meldingen, or narrowed to one mailbox (/bills has none), it stays chats. */
  readonly billMode = computed(() => this.serverCategory() === 'payments' && !this.automatic() && this.mailboxId() === null);
  readonly categoryNames = CATEGORIES;
  readonly visible = computed(() => this.rows().filter(row => !this.hidden.includes(row)).map(row => this.labels.decorate(row)));
  readonly results = computed(() => {
    const key = this.category();
    if (!key) return this.visible();
    return this.serverCategory() ? this.visible().filter(canCategorize) : this.visible().filter(row => categories(row).includes(key));
  });

  /* ------------------------------------------------------------ Betalingen (capability `categories`) */

  private readonly billsApi = inject(BillsApi);
  private readonly listCopy = inject(ChatListCopy);
  private readonly memory = inject(MailListMemory);
  readonly bills = signal<Bill[]>([]);
  readonly billCursor = signal<string | null>(null);
  /** Open bills in all, as the bills list last said. */
  readonly billOpen = signal<number | null>(null);
  /** Open bills older than 30 days, as the server last said (null: an older server, or not asked yet). */
  readonly billOld = signal<number | null>(null);
  /** The rows drawn come from the encrypted copy: they do not act until the server answered. */
  readonly fromCopy = signal(false);
  /** The copy is being read (a few ms): no skeleton flashes before it. */
  readonly copyLooking = signal(false);
  /** Afgehandeld (toon=afgehandeld) shows the ticked bills. */
  readonly billState = computed(() => (this.show() === 'ARCHIVED' ? 'done' : 'open') as 'open' | 'done');
  /** Which bill list the bills in view answer ('open' | 'done'), null before the first. */
  private billsShown: string | null = null;
  private billStamp: string | null = null;
  private billPrefetched = false;
  readonly visibleNotices = computed(() => this.notices().filter(row => !this.hidden.includes(row)).map(row => this.labels.decorate(row)));
  readonly visiblePeek = computed(() => {
    const row = this.peek();
    return row && !this.hidden.includes(row) ? row : null;
  });
  private readonly hiddenKeys = computed(() => new Set([...this.rows(), ...this.notices()]
    .filter(row => this.hidden.includes(row)).map(row => row.key)));
  isHiddenKey(key: ChatKey): boolean {
    return this.hiddenKeys().has(key) || (key.startsWith('e-') && this.hidden.addresses().has(key.slice(2).toLowerCase()));
  }
  readonly visibleHits = computed(() => this.hits().filter(hit => !this.isHiddenKey(hit.chatKey)));
  /** The figures on the category buttons: the server's over all mail (BESLUITEN-MAIL 7), else the loaded chats. */
  readonly categoryCounts = computed(() => {
    const figures = this.store.figures();
    const counts = Object.fromEntries(categoryKeys.map(key => [key,figures?.[key] ?? 0])) as Record<Category,number>;
    if (figures) return counts;
    for (const row of this.visible()) for (const key of categories(row)) counts[key]++;
    return counts;
  });
  /** Whether the figures count all mail (else the loaded chats: no figures in a menu that cannot say so). */
  readonly allFigures = computed(() => !!this.store.figures());
  readonly groups = computed(() => categoryKeys.map(key => ({
    key, label:CATEGORIES[key], count:this.categoryCounts()[key],
  })));
  readonly columns = [
    {key:'name', label:'Afzender'}, {key:'subject', label:'Onderwerp en samenvatting'},
    {key:'tag', label:'Categorie'}, {key:'date', label:'Datum'},
  ] as const;
  readonly order = signal<{key:string; reverse:boolean}>({key:'date',reverse:true});
  private readonly collation = new Intl.Collator('nl-BE',{sensitivity:'base',numeric:true});

  sortInbox(key:string): void {
    this.order.update(current => ({key, reverse:current.key === key ? !current.reverse : key === 'date'}));
  }

  private readonly visited = signal<ReadonlyMap<string,string>>(new Map());
  readonly nextUnread = computed(() => {
    if (this.select.on() || this.swapping() || this.find.filesOnly() || this.cardOpen() || this.opening()) return null;
    return nextUnreadChat(this.results(),this.chatKey(),this.visited());
  });

  async advanceUnread(): Promise<void> {
    const next = this.nextUnread();
    const current = this.chatKey();
    if (!next || this.chatView()?.busy() || this.chatView()?.readerActs() || this.router.currentNavigation()) return;
    // Keep a single Back step to the filtered list, even after several messages.
    const opened = await this.router.navigate(['/mail'], {
      queryParams:{chat:next.key,m:null,kaart:null,nieuw:null},queryParamsHandling:'merge',replaceUrl:!!current,
    });
    if (opened && this.chatKey() === next.key) this.listView()?.bringIntoView(next.key,false);
  }

  /**
   * The desk overview beside the list (EIGEN-BLIK 1): for Betalingen what the list beside it does not show, every open
   * bill oldest first with its days open (all pages are read meanwhile, so the table holds what the tab counts); for
   * Afgehandeld the same bills as the list. Amounts right-aligned, never cut.
   */
  readonly deskBills = computed(() => {
    if (!this.billMode()) return null;
    const now = this.store.now();
    const open = this.billState() === 'open';
    const at = (bill: Bill): number => Date.parse(bill.sentAt);
    return [...this.bills()].sort((a, b) => (open ? at(a) - at(b) : at(b) - at(a))).map(bill => {
      const days = Math.floor((now - at(bill)) / 86_400_000);
      return { id: billId(bill), m: bill.messageId, chatKey: bill.chatKey, name: bill.name, unread: bill.unread, what: billWhat(bill),
        word: billWord(bill, !open), amount: money(bill.amount),
        when: !open ? chatTime(bill.sentAt, now) : days < 1 ? 'Vandaag' : `${days} ${days === 1 ? 'dag' : 'dagen'}` };
    });
  });

  readonly highlights = computed(() => {
    const group = this.category();
    /* A category the server answers: its rows as they are (a figure and its list never differ). */
    const priority = this.serverCategory() ? this.results() : this.visible().filter(row => categories(row).includes(group ?? 'important'));
    const selected = !group && !priority.length ? this.visible() : priority;
    const now = this.store.now();
    const entries = selected.map(row => ({id:row.key,m:null as number | null,row,tag:badge(row),time:chatTime(row.lastMessageAt,now)}));
    const {key,reverse} = this.order();
    return entries.sort((a,b) => {
      const byTime = Date.parse(a.row.lastMessageAt) - Date.parse(b.row.lastMessageAt);
      const delta = key === 'date' ? byTime : key === 'tag' ? this.collation.compare(a.tag?.label ?? '',b.tag?.label ?? '')
        : key === 'name' ? this.collation.compare(a.row.name,b.row.name) : this.collation.compare(a.row.subject || '',b.row.subject || '');
      return (reverse ? -delta : delta) || -byTime;
    });
  });

  /** The sender and category choices again on focus, at most once a minute (another device may have changed them). */
  private sendersAt = Date.now();
  @HostListener('window:focus')
  refreshSenders(): void {
    if (Date.now() - this.sendersAt < 60_000) return;
    this.sendersAt = Date.now();
    void this.hidden.reload();
    void this.labels.reload();
  }

  readonly assignable = computed(() => {
    if (!this.select.count()) return [];
    const rows = this.results().filter(row => this.select.has(row.key));
    return rows.length === this.select.count() && rows.every(canCategorize) ? rows.map(row => row.key) : [];
  });

  async assignSelection(event: Event): Promise<void> {
    const keys = this.assignable();
    if (!keys.length || this.labels.saving()) return;
    const menu = this.labels.menu(keys);
    const id = await this.overlay.menu({title:'Categorie voor mij',anchor:event.currentTarget as Element,items:menu.children ?? []});
    if (id && keys.length === this.select.count() && keys.every(key => this.select.has(key)) && await this.labels.assign(keys,id)) this.select.done();
  }

  async categoryMenu(event: Event): Promise<void> {
    /* Meldingen: the categories narrow its chats too, without figures (those count the chats with people). */
    const figures = !this.automatic() && this.allFigures();
    const id = await this.overlay.menu({
      title:'Categorie', anchor:event.currentTarget as Element, align:'start',
      items:[{id:'all',label:'Alle categorieën',checked:!this.category()},
        ...this.groups().map(group => ({id:group.key,label:group.label,checked:this.category() === group.key,hint:figures ? String(group.count) : undefined})),
        ...(this.hidden.addresses().size ? [{id:'hidden',label:'Verborgen afzenders',divider:true}] : [])],
    });
    if (id === 'hidden') void this.manageHidden(event.target as Element);
    else if (id === 'all') this.setCategory(null);
    else if (id && categoryKeys.includes(id as Category)) this.setCategory(id as Category);
  }

  /** A category is a place in the address (?cat=): Back, a refresh, a turn and Agenda keep it (BESLUITEN-MAIL 5). */
  setCategory(key: Category|null): void {
    this.visited.set(new Map());
    this.select.done();
    const next = this.chosen() === key ? null : key;
    /* Leaving Betalingen's Afgehandeld for another category starts at its open list. */
    const toon = this.show() === 'ARCHIVED' && this.billMode() ? { toon: null } : {};
    void this.router.navigate(['/mail'], { queryParams: { cat: next ? CATEGORY_WORDS[next] : null, ...toon }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  spam(key: ChatKey): void {
    if (!this.store.can('bulk') || this.listView()?.bulkBusy()) return;
    void this.listView()?.bulk('SPAM',key);
  }

  hideSender(row: ChatRow): void {
    const email = row.counterpartEmail?.trim().toLowerCase();
    if (!email || this.hidden.busy()) return;
    this.ui.confirm({
      title:'Afzender verbergen?', confirmLabel:'Verbergen',
      message:'Gesprekken met <b>' + escapeHtml(email) + '</b> als laatste afzender verdwijnen uit jouw lijst, ook bij nieuwe reclame. Je kunt dit terugdraaien via Categorieën. Mail blijft bewaard.',
    }, () => void this.updateSender(email,true,row.key));
  }

  private async updateSender(email:string, hide:boolean, key?:ChatKey): Promise<void> {
    if (!await this.hidden.change(email,hide)) {
      this.ui.toast('De afzender kon niet worden bijgewerkt. Probeer opnieuw.', 'err');
      return;
    }
    this.select.done();
    if (hide && key === this.chatKey()) this.closeChat();
    this.ui.toast(hide ? 'Afzender verborgen' : 'Afzender weer zichtbaar');
  }

  async manageHidden(anchor: Element): Promise<void> {
    const list = [...this.hidden.addresses()].sort();
    const id = await this.overlay.menu({title:'Opnieuw tonen in je inbox',anchor,
      items:list.map((email,index) => ({id:String(index),label:email,hint:'Tonen'}))});
    if (id != null && list[Number(id)]) void this.updateSender(list[Number(id)],false);
  }


  /** A search of the chats: the Meldingen chats the words find too (at most NOTICES_MOST). */
  readonly notices = signal<ChatRow[]>([]);
  /** The mails found by their text, with the words they were found with. */
  readonly hits = signal<ChatHit[]>([]);
  private readonly hitWords = signal('');
  readonly nextCursor = signal<string | null>(null);

  /** The newest Meldingen chat: the Meldingen row on top of Chats says who wrote and about what (SPEC-visual 2.4). */
  readonly peek = signal<ChatRow | null>(null);

  /** The list answered once: rows and the empty state may show. */
  readonly ready = signal(false);
  readonly loading = signal(false);
  /** Another list is on its way (a chip, a kind, a search): the rows in view are still the ones before it. */
  readonly swapping = signal(false);
  readonly loadingMore = signal(false);
  /** The last next page failed: "Meer laden" stands as the way to try again (else scrolling reads on by itself). */
  readonly moreFailed = signal(false);
  readonly listError = signal<string | null>(null);
  /** The old address of one conversation is being turned into its chat. */
  readonly opening = signal(false);
  /** A row tapped beside an open chat replaces that chat's history entry (list to chat pushes, decision 25). */
  readonly rowReplaces = computed(() => this.beside() && this.chatKey() !== null);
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
  private resolving: string | null = null;
  /** One pane's back from a chat: a step back in history when the app itself stepped onto the chat, else a step to the list. */
  private backSteps = false;
  /** Meldingen was pushed from within the app (the Chats list's row): its back 'Chats' goes back in history. */
  private noticesPushed = false;
  /** Which half of the mail the list shows, and the words each half was last searched with (each screen keeps its own search). */
  private scopeShown: 'people' | 'notices' | null = null;
  private readonly scopeWords: Record<'people' | 'notices', string> = { people: '', notices: '' };
  /** The ?q= each half last took from the address: the same one again (a merge keeps it there) never retypes its search. */
  private readonly addressWords: Record<'people' | 'notices', string> = { people: '', notices: '' };
  /** Where the open chat stands, or last stood, in the list: J and K go on from there. */
  private lastIndex = 0;
  /** When the button under the pointer last handled a chat (DONE_AGAIN_MS). */
  private doneAt = 0;
  /** The reads that wait for Afgehandeld's undo to have had its time (archiveRow), per chat. */
  private readonly pendingReads = new Map<ChatKey, ReturnType<typeof setTimeout>>();
  /** The newest question for the Meldingen row's line (an older answer arriving later is dropped). */
  private peekAsked = 0;
  /** When "/" left a chat on one pane to search (the list's field takes the cursor once the list is in front). */
  private searchAfterBack = 0;

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  /** Meldingen: automatic senders, newsletters and our own system mail, a place of its own beside the chats. */
  readonly automatic = computed(() => this.kind() === 'NOTIFICATIONS');
  readonly searching = computed(() => searchWords(this.query()) !== '');
  readonly openRow = computed(() => {
    const key = this.chatKey();
    if (key === null) return null;
    const fallback = this.openFallback();
    return this.rows().find((row) => row.key === key) ?? this.notices().find((row) => row.key === key) ?? (fallback?.key === key ? fallback : null)
      ?? billRow(this.bills().find((bill) => bill.chatKey === key && bill.messageId === this.focusMessage()) ?? this.bills().find((bill) => bill.chatKey === key));
  });
  /** The name of the open chat for the phone's bar: its row, else what the app last called it, else its address. */
  readonly title = computed(() => {
    const key = this.chatKey();
    return this.openRow()?.name ?? (key ? this.store.nameOf(key) ?? parseChatKey(key)?.email : null) ?? 'Chat';
  });
  /** The open chat's name once the chat itself knows it (a deep link names nobody before it is read). */
  readonly chatTitle = computed(() => this.chatView()?.row()?.name ?? this.title());
  /** The same views are used by the compact menu and the filter bar. */
  readonly chipShows = computed(() => (this.automatic() ? this.noticeShows : this.billMode() ? this.billShows : this.shows));
  /** Betalingen: open, or the ones handled (the other views are about chats). */
  private readonly billShows = this.shows.filter((show) => show.id === 'ALL' || show.id === 'ARCHIVED');
  /**
   * The Meldingen row at the top of Chats (decision 3, every layout): only on the whole list, Alle, nothing searched or
   * narrowed; never in Meldingen itself.
   */
  readonly pinned = computed(() => !this.automatic() && this.show() === 'ALL' && !this.searching() && !this.narrowed().length);
  /** The kind's word in the address (?soort=), for the rows' links. */
  readonly kindParam = computed(() => KINDS.find((entry) => entry.id === this.kind())?.param ?? null);
  /** The list's title: Chats, or Meldingen. */
  readonly heading = computed(() => (this.automatic() ? 'Meldingen' : 'Chats'));
  readonly phoneTitle = this.heading;
  /** compact (the folded Duo or a phone held sideways): no large title, the chosen view is the head's second line. */
  readonly compact = computed(() => this.layout.state() === 'compact');
  /** The chosen view, for the compact head's second line. */
  readonly viewWord = computed(() => {
    const view = this.shows.find((entry) => entry.id === this.show())?.chip ?? 'Alle';
    const key = this.category();
    if (!key) return view;
    const name = key === 'payments' ? 'Betalingen' : key === 'sales' ? 'Verkoopkansen' : CATEGORIES[key];
    return this.show() === 'ALL' ? name : `${name} · ${view}`;
  });
  readonly searchHint = computed(() => (this.automatic() ? 'Zoek in de meldingen' : 'Zoek in chats en mails'));
  readonly emptyTitle = computed(() => {
    if (this.billMode()) return this.billState() === 'done' ? 'Nog niets afgehandeld' : 'Geen open betalingen';
    switch (this.show()) {
      case 'UNREAD': return 'Niets ongelezen';
      case 'TO_ANSWER': return 'Niets te beantwoorden';
      case 'ARCHIVED': return 'Nog niets afgehandeld';
      default: return this.automatic() ? 'Geen meldingen' : 'Alles afgehandeld';
    }
  });
  /**
   * What narrows the list beside its view, each as a chip that takes itself away: the kind, the mailbox. Met ster is a
   * view of its own (a chip of the row, decision 3); Meldingen is a screen of its own (the row on top of Chats).
   */
  readonly narrowed = computed(() => {
    const chips: { key: string; label: string; clear: Params }[] = [];
    const kind = this.kind();
    if (kind !== 'ALL' && kind !== 'NOTIFICATIONS') {
      chips.push({ key: 'kind', label: KINDS.find((entry) => entry.id === kind)?.label ?? '', clear: { soort: null } });
    }
    const box = this.mailboxId();
    if (box !== null) chips.push({ key: 'box', label: this.store.mailboxes()?.find((entry) => entry.id === box)?.email ?? 'Eén mailbox', clear: { box: null } });
    return chips;
  });
  /** 'Meer in Meldingen': the search answered as many Meldingen chats as it gives, so there may be more. */
  readonly moreNotices = computed(() => this.notices().length >= NOTICES_MOST);
  /** The words the rows in view were found with (for 'Meer in Meldingen'). */
  readonly foundWords = computed(() => this.hitWords());
  /** The cursor goes to the open chat's writing bar: it was opened to write in ("Nieuw bericht", "Mail" on a relation). */
  readonly writing = computed(() => this.chatKey() !== null && this.store.writing() === this.chatKey());

  /* ------------------------------------------------------------ the native host's descriptors (decision 3) */

  /**
   * The list's native chrome on one pane (web-architecture 9.1). Chats: the way back to where the person came from,
   * Nieuw bericht, 'Toon alleen' as a menu of choices, Instellingen in the '…', the mail tabs. Meldingen: back 'Chats',
   * nothing to write or narrow. One title row always (largeTitle false): the strip poses keep one top inset. No
   * descriptor is `refreshable`: every pane scrolls in its own scroller, which the web view's pull never sees; fresh mail
   * comes from the poll and from the app becoming active (web-architecture 9.1).
   */
  readonly listHost = computed<HostPageInput>(() => {
    const workspace = mailWorkspace(this.bridge, this.store.summary(), 'inbox');
    if (this.automatic()) {
      return { title: 'Meldingen', largeTitle: false, back: { label: 'Chats', url: '' }, accessory: null, actions: [], menu: [SETTINGS_ROW], ...workspace };
    }
    return {
      title: 'Chats', largeTitle: false, back: mailRootBack(this.bridge, this.returns), accessory: composeAction(this.hasMailbox()),
      actions: [this.filterAction()], menu: this.oldBillsWanted() ? [OLD_BILLS_ROW, SETTINGS_ROW] : [SETTINGS_ROW], ...workspace,
    };
  });

  /**
   * A chat's native chrome on one pane: its name over its who-line, back to the screen below by its name, Afgehandeld or
   * Terugzetten, the chat's '…' rows, the relation card or Koppelen in the title's menu, no tab bar.
   */
  readonly chatHost = computed<HostPageInput>(() => {
    const chat = this.chatView();
    const row = chat?.row() ?? this.openRow();
    return {
      title: this.chatTitle(), subtitle: chat && row ? chat.whoLine(row) || null : null, largeTitle: false,
      back: { label: this.history.belowLabel() || 'Chats', url: '' },
      ...this.chatItems(chat, row), tabBar: 'hidden',
    };
  });

  /** The relation card pushed from a chat on one pane: the relation's name, back to the chat by its name. */
  readonly cardHost = computed<HostPageInput>(() => {
    const row = this.chatView()?.row() ?? this.openRow();
    return { title: row?.party?.name ?? row?.name ?? 'Relatiekaart', largeTitle: false, back: { label: this.chatTitle(), url: '' }, actions: [], menu: [], tabBar: 'hidden' };
  });

  /**
   * Two panes as one native screen: no native title (largeTitle: each column has its own header), the list's way back
   * and Nieuw bericht, and the open chat's Afgehandeld, '…' and card.
   */
  readonly splitHost = computed<HostPageInput>(() => {
    const notices = this.automatic();
    const chat = this.chatView();
    const items = this.chatKey() !== null ? this.chatItems(chat, chat?.row() ?? this.openRow()) : { actions: [], menu: [], titleMenu: null };
    return {
      title: this.phoneTitle(), largeTitle: true,
      back: notices ? { label: 'Chats', url: '' } : mailRootBack(this.bridge, this.returns),
      accessory: notices ? null : composeAction(this.hasMailbox()),
      ...items, ...mailWorkspace(this.bridge, this.store.summary(), 'inbox'),
    };
  });

  /** An old address being turned into its chat: the chat's bar without its buttons yet. */
  readonly openingHost = computed<HostPageInput>(() => ({
    title: 'Chat', largeTitle: false, back: { label: this.history.belowLabel() || 'Chats', url: '' }, tabBar: 'hidden',
  }));

  /** The descriptor of what is in front (published from the frame, from the first render on). */
  readonly descriptor = computed<HostPageInput>(() => {
    if (this.beside()) return this.splitHost();
    if (this.chatKey() !== null) return this.cardOpen() ? this.cardHost() : this.chatHost();
    return this.opening() ? this.openingHost() : this.listHost();
  });

  /** The host's actions, routed to what is in front. */
  hostAction(event: HostActionEvent): void {
    if (this.beside()) this.splitAction(event);
    else if (this.chatKey() !== null && this.cardOpen()) { if (event.id === 'back') this.closeCard(); }
    else if (this.chatKey() !== null || this.opening()) { if (event.id === 'back') this.closeChat(); else this.chatAction(event); }
    else this.listAction(event);
  }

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
    const titleMenu: HostTitleRow[] | null = card ? [{ id: 'card', label: 'Relatiekaart', symbol: MAIL_SYMBOLS.card, current: false, url: '' }]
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
    else if (id === 'old-bills') void this.tickOldBills();
  }

  /** A chat's native actions: Afgehandeld, a pull to refresh, every row of its '…' and title menu (Terugzetten, the children). */
  chatAction(event: HostActionEvent): void {
    const chat = this.chatView();
    if (!chat) return;
    if (event.id === 'card') this.openCard();
    else if (event.id === 'archive') this.archiveOpen(chat);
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

  /**
   * Afgehandeld for the open chat from outside it (the native bar's button): the list's Afgehandeld with its undo bar;
   * on one pane back to the list, where the bar shows (web-architecture 6.7). Terugzetten for a handled chat.
   */
  archiveOpen(chat: InboxChat): void {
    const row = chat.row() ?? this.openRow();
    if (!row) return;
    if (row.archived) {
      chat.pickMore('restore');
      return;
    }
    void this.archiveRow(row, true);
    if (!this.beside()) this.closeChat();
  }

  /** The end of the desk overview: in sight, the next page comes (paging by scrolling, BESLUITEN-MAIL 6). */
  private readonly deskEnd = viewChild<ElementRef<HTMLElement>>('deskEnd');

  constructor() {
    effect((onCleanup) => {
      const end = this.deskEnd()?.nativeElement;
      this.rows().length;
      if (!end) return;
      const seen = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void this.loadMore(); }, { rootMargin: '0px 0px 400px 0px' });
      seen.observe(end);
      onCleanup(() => seen.disconnect());
    });
    /* Betalingen's oldest-first table on a desk needs every open bill: the remaining pages come one after another. */
    effect(() => {
      if (!this.billMode() || this.billState() !== 'open' || !this.billCursor() || this.loadingMore() || this.loading() || this.moreFailed()) return;
      if (this.chatKey() || this.opening() || !(this.desktop.active() || this.layout.pointer())) return;
      untracked(() => void this.loadMoreBills());
    });
    effect(onCleanup => {
      const folders = this.folderTemplate();
      if (!folders || !this.layout.expandedNav()) return;
      this.layout.desktopFolders.set(folders);
      onCleanup(() => this.layout.desktopFolders.update(current => current === folders ? null : current));
    });
    inject(DestroyRef).onDestroy(() => this.layout.readingMode.set(false));
    /* The server learnt to sort (capability `categories`) while a category is on view: its own list replaces the filter. */
    let sorted = this.store.can('categories');
    effect(() => {
      const now = this.store.can('categories');
      untracked(() => {
        if (now === sorted) return;
        sorted = now;
        if (this.chosen()) void this.reload();
      });
    });
    /* Betalingen's first press is instant: its first page is read in once the list stands (web-cache 2.5). */
    effect(() => {
      const waiting = (this.store.figures()?.['payments'] ?? 0) > 0 && this.store.can('categories') && this.ready();
      untracked(() => { if (waiting && !this.billPrefetched) this.prefetchBills(); });
    });
    /* The list as it was left, for the next visit of the place (Agenda and back, Meldingen and back). */
    inject(DestroyRef).onDestroy(() => this.keepPlace(true));
    const destroyRef = inject(DestroyRef);
    /* "Nieuw bericht" and "Volledige mail" are chunks of their own: read in once the list stands, so their first press
       does not wait for the network (on a phone 0.3 to 0.4 s). Plain imports of the same files: no new chunk, nothing
       in the initial bundle; not when the device asks to save data. */
    afterNextRender(() => {
      const timer = setTimeout(() => {
        if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
        void import('./chat-picker').catch(() => undefined);
        void import('./chat/chat-reader').catch(() => undefined);
      }, 800);
      destroyRef.onDestroy(() => clearTimeout(timer));
    });
    /* The address says what is shown. Both halves of it call the same reader, which looks at the address as a whole. */
    merge(this.route.paramMap, this.route.queryParamMap).pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.readAddress());

    /* A search that is left (cleared, another place, Filters wissen) takes its chips and Claude's filters along. */
    effect(() => {
      if (!this.searching()) untracked(() => this.find.reset());
    });
    /* The search's period and direction (the chips, Claude) change the mails found: the list asks again at once. */
    let period = this.find.period();
    let direction = this.find.direction();
    effect(() => {
      const now = this.find.period();
      const way = this.find.direction();
      if (now === period && way === direction) return;
      period = now;
      direction = way;
      untracked(() => {
        if (this.searching()) {
          clearTimeout(this.searchTimer);
          void this.reload();
        }
      });
    });

    /* The server said something changed: the list follows quietly, and the open chat is told. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.refresh());
    });

    /* `fast` learnt after the list answered (a cold start on /mail asks the list before the summary is in): the pinned
       chats come in quietly, sliding in on top (6.13). A list still on its way takes them in when it answers (reload). */
    effect(() => {
      const fast = this.store.can('fast');
      untracked(() => {
        if (fast && !this.loading() && this.pinsMissing()) void this.reload(true);
      });
    });

    /* Back from a chat on one pane: the list (mounted all along, its scroll kept) takes in what changed; after "/" its
       search field takes the cursor. */
    let wasOpen: ChatKey | null = null;
    effect(() => {
      const open = this.chatKey();
      const beside = this.beside();
      untracked(() => {
        if (wasOpen !== null && open === null && !beside) {
          void this.reload(true);
          if (Date.now() - this.searchAfterBack < SEARCH_AFTER_BACK_MS) this.listView()?.focusSearch();
        }
        if (open === null) this.searchAfterBack = 0;
        wasOpen = open;
      });
    });

    /* Two panes are one native screen inside the host (P01): /mail with any query, the chat beside the list, counts as
       one while it lasts; Meldingen (soort=meldingen) stays a screen of its own. A turn to one pane parts them again. */
    effect((onCleanup) => {
      if (!this.beside()) return;
      const release = this.history.join([{ path: '/mail', apart: ['soort=meldingen'] }]);
      onCleanup(release);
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

    /* The Meldingen row's line (the newest sender and subject): asked when the row shows and whenever the mail moved. */
    let peeked = '';
    effect(() => {
      const pinned = this.pinned();
      const asked = `${this.store.changes()}|${this.store.unreadNotices()}`;
      untracked(() => {
        if (!pinned || (asked === peeked && this.peek())) return;
        peeked = asked;
        void this.peekNotices();
      });
    });

    destroyRef.onDestroy(() => {
      this.destroyed = true;
      /* The store outlives the page: a chat that was opened to write in is not opened that way again on return. */
      this.store.writing.set(null);
      clearTimeout(this.searchTimer);
    });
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
  private firstAddress = true;
  /** The chats' category while Meldingen is open (its back 'Chats' brings it again). */
  private peopleCategory: Category | null = null;

  private readAddress(): void {
    const snapshot = this.route.snapshot;
    if (snapshot === this.addressRead) return;
    this.addressRead = snapshot;
    const params = snapshot.queryParamMap;
    const navigation = this.router.currentNavigation();
    /* A step of the app's own onto a new history entry: the phone's back from a chat can take it back. */
    const pushed = !!navigation && navigation.trigger === 'imperative' && !navigation.extras.replaceUrl && navigation.previousNavigation !== null;
    const thread = positiveId(snapshot.paramMap.get('id'));
    // A sales document can include mail from several chats. Resolve the exact mail on opening.
    const mail = !thread && !params.has('chat') ? positiveId(params.get('m')) : null;
    const targetId = thread ?? mail;
    const patch = oldWords(params);
    const write = params.get('nieuw') === '1';
    /* An old address takes two steps (as it came, then replaced by its translation): the first says how it arrived. */
    const arrived = this.arrival ?? pushed;
    this.arrival = targetId !== null || patch ? arrived : null;
    if (targetId !== null) {
      /* The phone shows a waiting screen meanwhile; its back goes where the chat's own will. */
      this.backSteps = arrived;
      void this.resolveChat(targetId, mail !== null, patch ?? {}, write);
    } else if (this.resolving !== null) {
      /* The address moved on (the chat was found, or the reader went back meanwhile): the question is no longer open. */
      this.resolving = null;
      this.opening.set(false);
    }
    if (targetId === null && patch) {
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

    /* The first address of a new visit that is bare /mail (the Chats tab): the list's words as it was left, once. */
    if (this.firstAddress) {
      this.firstAddress = false;
      const kept = this.memory.takeAddress();
      if (kept && !LIST_WORDS.some((word) => params.has(word)) && !params.has('chat') && !params.has('q') && Object.values(kept).some((value) => value !== null)) {
        void this.router.navigate(['/mail'], { queryParams: kept, queryParamsHandling: 'merge', replaceUrl: true });
        return;
      }
    }
    const key = params.get('chat');
    const message = Number(params.get('m'));
    const kind = kindOf(params.get('soort'));
    /* Meldingen has its own category; the chats' one comes back with Back 'Chats'. */
    if (kind === 'NOTIFICATIONS' && !this.automatic()) this.peopleCategory = this.chosen();
    this.chosen.set(categoryOf(params.get('cat')));
    /* Meldingen entered by a step of the app's own (the Chats list's row): its back 'Chats' is a step back. */
    if (kind === 'NOTIFICATIONS' && !this.automatic()) this.noticesPushed = pushed;
    this.show.set(showOf(params.get('toon')));
    this.kind.set(kind);
    const box = Number(params.get('box'));
    this.mailboxId.set(Number.isInteger(box) && box > 0 ? box : null);
    const searched = this.takeQuery(kind === 'NOTIFICATIONS' ? 'notices' : 'people', params.get('q'));
    const chat = key !== null && parseChatKey(key) ? key : null;
    this.setChat(chat, Number.isInteger(message) && message > 0 ? message : null, arrived);
    /* The relation card beside the open chat (round 9): &kaart=1. */
    const card = chat !== null && params.get('kaart') === '1';
    if (card && !this.cardOpen()) this.cardPushed = pushed && !this.beside();
    if (card !== this.cardOpen()) this.cardNameGone.set(false);
    this.cardOpen.set(card);
    /* Only a change of what is shown reads the list again (or words the address brought); opening a chat keeps it. */
    const what = [this.show(), this.kind(), this.mailboxId(), this.chosen()].join('|');
    if (what !== this.what || searched) {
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
    const changedScope = this.scopeShown !== scope;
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
    if (changedScope || before !== this.query()) {
      this.find.reset();
      if (scope === 'people' && this.find.files()) this.find.interpret(parseSearchIntent(this.query()), this.query());
    }
    return searchWords(this.query()) !== searchWords(before);
  }

  private setChat(key: ChatKey | null, message: number | null, arrived: boolean): void {
    const before = this.chatKey();
    if (key === null || before === null) this.visited.set(new Map());
    else if (before !== key) {
      const current = this.openRow();
      if (current) this.visited.update(seen => new Map(seen).set(before,current.lastMessageAt ?? ''));
    }
    if (key !== null && before === null) this.backSteps = arrived;
    /* The row of the chat that was being read stayed where it stood; now that another opens (or none) it goes with what the list shows. */
    if (before !== null && before !== key) this.rows.update((rows) => rows.filter((row) => row.key !== before || this.fits(row)));
    if (key !== null) {
      const index = this.rows().findIndex((row) => row.key === key);
      if (index >= 0) this.lastIndex = index;
    }
    if (!key) this.layout.readingMode.set(false);
    this.chatKey.set(key);
    this.focusMessage.set(key === null ? null : message);
  }

  /**
   * /mail/<id> opens the thread's newest mail. /mail?m=<id> opens that particular mail, even after a reply.
   */
  private async resolveChat(id: number, mail: boolean, patch: Record<string, string | null>, write: boolean): Promise<void> {
    const request = (mail ? 'mail-' : 'thread-') + id;
    if (this.resolving === request) return;
    this.resolving = request;
    this.opening.set(true);
    try {
      const found = await (mail ? this.chats.ofMail(id) : this.chats.ofThread(id));
      if (this.destroyed || this.resolving !== request) return;
      if (write) this.store.startChat(found.key);
      await this.router.navigate(['/mail'], {
        queryParams: { ...patch, chat: found.key, m: found.messageId }, queryParamsHandling: 'merge', replaceUrl: true,
      });
    } catch (failure: unknown) {
      if (this.destroyed || this.resolving !== request) return;
      this.ui.toast(messageOf(failure, 'Dit gesprek kon niet worden geopend.'), 'err');
      await this.router.navigate(['/mail'], { queryParams: { ...patch, m: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /* ------------------------------------------------------------ list */

  /**
   * Reads the first page of what is shown. The rows in view stay until the answer is in: no skeleton on every
   * keystroke or chip, only before the very first answer. Quiet: a background refresh of the same list, which keeps
   * as many rows as were shown and the open chat's row where it stands.
   */
  async reload(quiet = false): Promise<void> {
    if (this.billMode()) return this.reloadBills(quiet);
    const version = ++this.listVersion;
    const query = this.listQuery();
    /* A refresh keeps rows only of the question they answered: with another one on its way (words typed, a chip) it becomes
       that list. The pinned chats on top are no other list: a refresh takes them in quietly (`fast` can be learnt after
       the first list went out). */
    let fresh = !quiet || !sameList(query, this.shown);
    const searched = !!(query.q || query.after || query.before || query.direction);
    const place = searched ? null : placeOf(query);
    /* Another place: the one in view is kept for its next visit; this one comes from memory (rows, pages, scroll) or
       from its encrypted copy, so it never starts with a skeleton (web-cache 2.3, 2.4). */
    let stamp: string | null = null;
    if (fresh && (this.billsShown || (this.shown && !sameList(query, this.shown)))) {
      this.keepPlace();
      this.billsShown = null;
    }
    const kept = fresh && place ? this.memory.get(place) : null;
    if (kept?.rows) {
      this.billsShown = null;
      this.rows.set(kept.rows);
      this.notices.set(kept.notices ?? []);
      this.hits.set([]);
      this.nextCursor.set(kept.nextCursor);
      this.shown = query;
      this.ready.set(true);
      this.listError.set(null);
      this.listView()?.toTop(kept.scrollTop);
      stamp = kept.rows.length <= PAGE ? kept.stamp : null;
      fresh = false;
    } else if (fresh && place) {
      if (!this.ready()) this.copyLooking.set(true);
      void this.listCopy.read(place).then((copy) => {
        this.copyLooking.set(false);
        if (!copy?.rows || version !== this.listVersion || this.destroyed || !this.loading()) return;
        this.billsShown = null;
        this.rows.set(copy.pinned?.length ? this.pinnedFirst({ items: copy.rows, pinned: copy.pinned, nextCursor: null, hits: [] }) : copy.rows);
        this.notices.set([]);
        this.hits.set([]);
        this.nextCursor.set(copy.nextCursor);
        this.fromCopy.set(true);
        this.ready.set(true);
        this.swapping.set(false);
        this.listView()?.toTop();
      });
    }
    const limit = fresh ? PAGE : Math.min(MOST, Math.max(PAGE, this.rows().length));
    this.searched = query.q ?? '';
    this.loading.set(true);
    if (fresh) this.swapping.set(true);
    try {
      /* A period (the date chip, Claude) limits the mails found: the server's `files` /chats takes after/before. */
      const asked = !searched && this.store.can('fast') ? { stamp: limit === PAGE ? stamp ?? '' : '' } : {};
      const answer = searched ? await this.searchApi.chats({ ...query, limit }) : await this.chats.list({ ...query, limit, ...asked });
      if (version !== this.listVersion || this.destroyed) return;
      /* 204: the rows in view are current. */
      if (!answer) {
        this.listError.set(null);
        this.ready.set(true);
        return;
      }
      const page = answer;
      if (place && limit === PAGE) void this.listCopy.save(place, { stamp: page.stamp ?? null, nextCursor: page.nextCursor, rows: page.items, pinned: page.pinned });
      if (place) this.placeStamp = page.stamp ?? null;
      const wasCopy = this.fromCopy();
      this.fromCopy.set(false);
      if (fresh && wasCopy) {
        this.takeQuiet(page, limit);
        this.listView()?.loaded();
      } else if (fresh) {
        this.rows.set(this.pinnedFirst(page));
        this.nextCursor.set(page.nextCursor);
        this.listView()?.toTop();
      } else {
        this.takeQuiet(page, limit);
      }
      this.shown = query;
      this.notices.set(page.notices ?? []);
      this.hits.set(page.hits ?? []);
      this.hitWords.set(this.searched);
      this.listError.set(null);
      this.ready.set(true);
      /* The list looks at its sentinel anew, and a split that started with a chat open shows its row once it is drawn. */
      this.listView()?.loaded();
      /* The summary said `fast` while this question was on its way: the pinned chats follow at once, quietly (the rows in
         view are this answer's, so they are not dimmed meanwhile). */
      if (this.pinsMissing()) {
        this.swapping.set(false);
        void this.reload(true);
      }
    } catch (failure: unknown) {
      if (version !== this.listVersion || this.destroyed) return;
      this.listError.set(messageOf(failure, 'De chats konden niet worden geladen.'));
      /* Under the error the rows of another view or search would say the wrong thing; a refresh keeps its own, and so
         does a place drawn from its copy (it is that place's, only older). */
      if (fresh && !this.fromCopy()) {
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

  /** The stamp of the place's last first page (sent back to get a 204 when nothing changed). */
  private placeStamp: string | null = null;

  /** The list in view, kept for the next visit of its place (memory only; the copy holds the first page). */
  private keepPlace(leaving = false): void {
    const top = this.listView()?.scrollTop() ?? 0;
    if (this.billsShown) {
      this.memory.keep(`bills|${this.billsShown}`, { bills: this.bills(), open: this.billOpen() ?? undefined, nextCursor: this.billCursor(), stamp: this.billStamp, scrollTop: top });
    } else if (this.shown && this.rows().length) {
      const searched = !!(this.shown.q || (this.shown as { after?: string }).after);
      if (!searched) {
        this.memory.keep(placeOf(this.shown), {
          rows: this.rows(), notices: this.notices(), shown: this.shown, nextCursor: this.nextCursor(), stamp: this.placeStamp, scrollTop: top,
        });
      }
    }
    if (leaving) {
      const show = this.shows.find((entry) => entry.id === this.show())?.param ?? null;
      const cat = this.chosen();
      this.memory.keepAddress({ cat: cat ? CATEGORY_WORDS[cat] : null, toon: show, soort: this.kindParam(), box: this.mailboxId() });
    }
  }

  /**
   * Betalingen: one row per bill (CONTRACT-MAIL 4). Drawn at once from memory or the encrypted copy; the server's
   * answer follows (a 204 with the stamp when nothing changed). A quiet refresh keeps the pages loaded.
   */
  private async reloadBills(quiet: boolean): Promise<void> {
    const version = ++this.listVersion;
    const state = this.billState();
    const place = `bills|${state}`;
    let fresh = !quiet || this.billsShown !== state;
    let stamp: string | null = null;
    if (fresh) {
      this.keepPlace();
      this.shown = null;
      const kept = this.memory.get(place);
      if (kept?.bills) {
        this.bills.set(kept.bills);
        this.billCursor.set(kept.nextCursor);
        this.billOpen.set(kept.open ?? null);
        this.billsShown = state;
        this.ready.set(true);
        this.listError.set(null);
        this.listView()?.toTop(kept.scrollTop);
        stamp = kept.bills.length <= PAGE ? kept.stamp : null;
        fresh = false;
      } else {
        if (!this.ready()) this.copyLooking.set(true);
        void this.listCopy.read(place).then((copy) => {
          this.copyLooking.set(false);
          if (!copy?.bills || version !== this.listVersion || this.destroyed || !this.loading()) return;
          this.bills.set(copy.bills);
          this.billCursor.set(copy.nextCursor);
          this.billOpen.set(copy.open ?? null);
          this.billsShown = state;
          this.fromCopy.set(true);
          this.ready.set(true);
          this.swapping.set(false);
          this.listView()?.toTop();
        });
      }
    } else {
      stamp = this.bills().length <= PAGE ? this.billStamp : null;
    }
    const limit = fresh ? PAGE : Math.min(MOST, Math.max(PAGE, this.bills().length));
    this.loading.set(true);
    if (fresh) this.swapping.set(true);
    try {
      const page = await this.billsApi.list(state, null, limit, limit === PAGE ? stamp ?? '' : '');
      if (version !== this.listVersion || this.destroyed) return;
      this.fromCopy.set(false);
      this.listError.set(null);
      this.ready.set(true);
      if (!page) return;
      this.billStamp = page.stamp ?? null;
      if (limit === PAGE) void this.listCopy.save(place, { stamp: page.stamp ?? null, nextCursor: page.nextCursor, bills: page.items, open: page.open });
      this.takeBills(page, limit, fresh);
      this.billsShown = state;
      this.billOpen.set(page.open);
      this.billOld.set(page.olderThan30 ?? null);
      this.listView()?.loaded();
    } catch (failure: unknown) {
      if (version !== this.listVersion || this.destroyed) return;
      this.listError.set(messageOf(failure, 'De betalingen konden niet worden geladen.'));
      if (fresh && !this.fromCopy()) {
        this.bills.set([]);
        this.billCursor.set(null);
        this.billsShown = null;
      }
      this.ready.set(true);
    } finally {
      if (version === this.listVersion) {
        this.loading.set(false);
        this.swapping.set(false);
      }
    }
  }

  /** A bills answer into the list: unchanged bills keep their objects, a list scrolled further keeps its older bills. */
  private takeBills(page: BillPage, limit: number, fresh: boolean): void {
    const shown = this.bills();
    const before = new Map(shown.map((bill) => [bill.messageId, bill]));
    let items = page.items.map((bill) => {
      const was = before.get(bill.messageId);
      return was && JSON.stringify(was) === JSON.stringify(bill) ? was : bill;
    });
    let cursor = page.nextCursor;
    if (!fresh && shown.length > limit && cursor) {
      /* The server orders by a bill's newest mail, which a row does not carry: the rows kept are those that stood below
         the page's last row already shown (a row's own date can be weeks older than its reminder). */
      const known = new Set(items.map((bill) => bill.messageId));
      const at = new Map(shown.map((bill, index) => [bill.messageId, index]));
      let edge = -1;
      for (let index = items.length - 1; index >= 0 && edge < 0; index--) edge = at.get(items[index].messageId) ?? -1;
      const older = edge < 0 ? [] : shown.slice(edge + 1).filter((bill) => !known.has(bill.messageId));
      if (older.length) {
        items = [...items, ...older];
        cursor = this.billCursor();
      }
    }
    if (items.length === shown.length && items.every((bill, index) => bill === shown[index])) {
      this.billCursor.set(cursor);
      return;
    }
    const apply = (): void => {
      this.bills.set(items);
      this.billCursor.set(cursor);
    };
    if (fresh) {
      apply();
      this.listView()?.toTop();
    } else this.reorder(apply);
  }

  private async loadMoreBills(): Promise<number> {
    const cursor = this.billCursor();
    const state = this.billsShown;
    if (!cursor || !state || this.loadingMore() || this.loading()) return 0;
    const version = this.listVersion;
    this.loadingMore.set(true);
    let added = 0;
    try {
      const page = await this.billsApi.list(state as 'open' | 'done', cursor, PAGE);
      if (version !== this.listVersion || this.destroyed || !page) return 0;
      const known = new Set(this.bills().map((bill) => bill.messageId));
      const next = page.items.filter((bill) => !known.has(bill.messageId));
      added = next.length;
      this.bills.update((bills) => [...bills, ...next]);
      this.billCursor.set(page.nextCursor);
      this.moreFailed.set(false);
      this.billOpen.set(page.open);
      this.billOld.set(page.olderThan30 ?? null);
    } catch (failure: unknown) {
      if (version === this.listVersion) {
        this.moreFailed.set(true);
        this.ui.toast(messageOf(failure, 'Meer betalingen laden is niet gelukt.'), 'err');
      }
    } finally {
      this.loadingMore.set(false);
      if (added > 0) this.listView()?.loaded();
    }
    return added;
  }

  /** Betalingen's first page, read in quietly once (idle time), so the first press shows it at once. */
  private prefetchBills(): void {
    this.billPrefetched = true;
    if (this.memory.get('bills|open')) return;
    const idle = (globalThis as { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    const run = async (): Promise<void> => {
      if (this.destroyed || this.billsShown === 'open') return;
      try {
        const page = await this.billsApi.list('open', null, PAGE, '');
        if (!page || this.destroyed || this.billsShown === 'open' || this.memory.get('bills|open')) return;
        this.memory.keep('bills|open', { bills: page.items, open: page.open, nextCursor: page.nextCursor, stamp: page.stamp ?? null, scrollTop: 0 });
        void this.listCopy.save('bills|open', { stamp: page.stamp ?? null, nextCursor: page.nextCursor, bills: page.items, open: page.open });
      } catch { /* the press asks itself */ }
    };
    if (idle) idle(() => void run(), { timeout: 3000 });
    else setTimeout(() => void run(), 300);
  }

  /** The bill a row stands for, by its mail. */
  billOf(messageId: number): Bill | null {
    return this.bills().find((bill) => bill.messageId === messageId) ?? null;
  }

  /**
   * Afgehandeld on a bill (its tick, for the whole team), or back to open from Afgehandeld. The row leaves at once; the
   * undo bar sends exactly the mails the server changed back (CONTRACT-MAIL 4).
   */
  async tickBill(bill: Bill): Promise<void> {
    if (this.fromCopy()) return;
    const done = this.billState() === 'open';
    const index = this.bills().findIndex((entry) => entry.messageId === bill.messageId);
    this.reorder(() => this.bills.update((bills) => bills.filter((entry) => entry.messageId !== bill.messageId)));
    this.billOpen.update((open) => (open === null ? open : Math.max(0, open + (done ? -1 : 1))));
    try {
      const answer = await this.billsApi.done({ messageIds: [bill.messageId], done });
      this.billOpen.set(answer.open);
      this.billOld.set(answer.olderThan30 ?? null);
      this.memory.forget(`bills|${done ? 'done' : 'open'}`);
      void this.store.poll();
      /* Nothing changed (closed already, or paid in the ERP): the row says what is true after a quiet refresh, no undo. */
      const ids = answer.messageIds;
      if (!ids.length) {
        this.putBillBack(bill, index);
        this.ui.toast(done ? 'Al afgehandeld' : bill.closedBy === 'ERP' ? 'Betaald in het ERP' : 'Niet teruggezet');
        void this.reload(true);
        return;
      }
      this.undo.show({
        text: `${done ? 'Afgehandeld' : 'Terug open'} · ${shortName(bill.name)}`,
        undo: async () => {
          this.putBillBack(bill, index);
          try {
            await this.billsApi.done({ messageIds: ids, done: !done });
            void this.store.poll();
          } catch (failure: unknown) {
            this.ui.toast(messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
            void this.reload(true);
          }
        },
      });
    } catch (failure: unknown) {
      this.putBillBack(bill, index);
      this.billOpen.update((open) => (open === null ? open : open + (done ? 1 : -1)));
      this.ui.toast(messageOf(failure, 'Afhandelen is niet gelukt.'), 'err');
    }
  }

  private putBillBack(bill: Bill, index: number): void {
    if (index < 0 || this.bills().some((entry) => entry.messageId === bill.messageId)) return;
    this.reorder(() => this.bills.update((bills) => [...bills.slice(0, index), bill, ...bills.slice(index)]));
  }

  /**
   * "Ouder dan 30 dagen afhandelen" (BESLUITEN-MAIL 1): asks once, ticks them in one go, undo in the bar. The number is
   * the server's (`olderThan30`, the very set it ticks); an older server's question goes without a number.
   */
  async tickOldBills(): Promise<void> {
    if (!this.billMode() || this.billState() !== 'open' || this.fromCopy()) return;
    const count = this.billOld();
    if (count === 0) {
      this.ui.toast('Geen betalingen ouder dan 30 dagen');
      return;
    }
    this.ui.confirm({
      title: count === null ? 'Betalingen afhandelen?' : `${count} ${count === 1 ? 'betaling' : 'betalingen'} afhandelen?`,
      confirmLabel: 'Afhandelen', message: 'Alles ouder dan 30 dagen.',
    }, () => void this.sendOldBills());
  }

  private async sendOldBills(): Promise<void> {
    const before = this.bills();
    try {
      const answer = await this.billsApi.done({ olderThanDays: 30, done: true });
      /* The rows leave by the server's answer: exactly what it ticked. */
      const gone = new Set(answer.messageIds);
      this.reorder(() => this.bills.update((bills) => bills.filter((bill) => !gone.has(bill.messageId))));
      this.billOpen.set(answer.open);
      this.billOld.set(answer.olderThan30 ?? null);
      this.memory.forget('bills|done');
      void this.store.poll();
      const ids = answer.messageIds;
      if (!ids.length) {
        this.ui.toast('Geen betalingen ouder dan 30 dagen');
        void this.reload(true);
        return;
      }
      this.undo.show({
        text: `${ids.length} afgehandeld`, ms: 8000,
        undo: async () => {
          this.reorder(() => this.bills.set(before));
          try {
            for (let at = 0; at < ids.length; at += 100) await this.billsApi.done({ messageIds: ids.slice(at, at + 100), done: false });
            void this.store.poll();
            void this.reload(true);
          } catch (failure: unknown) {
            this.ui.toast(messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
            void this.reload(true);
          }
        },
      });
      void this.reload(true);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Afhandelen is niet gelukt.'), 'err');
    }
  }

  /**
   * A background refresh's answer. One answer holds at most a hundred rows; a list scrolled further keeps its older
   * rows under the fresh ones (they still follow the old cursor), so it never collapses under the reader. A row the
   * server did not change keeps its object (its view is not made again, web-architecture 6.2); a list whose order
   * changed slides its rows to their new places (a chat that got mail goes to the top, 6.11).
   */
  private takeQuiet(page: ChatPage, limit: number): void {
    const shown = this.rows();
    const before = new Map(shown.map((row) => [row.key, row]));
    let items = this.pinnedFirst(page).map((row) => {
      const was = before.get(row.key);
      return was && sameRow(was, row) ? was : row;
    });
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
    const next = this.withOpenRow(items);
    if (next.length === shown.length && next.every((row, index) => row === shown[index])) {
      this.nextCursor.set(cursor);
      return;
    }
    const moved = next.length !== shown.length || next.some((row, index) => row.key !== shown[index]?.key);
    const apply = (): void => {
      this.rows.set(next);
      this.nextCursor.set(cursor);
    };
    if (moved) this.reorder(apply);
    else apply();
  }

  /** A change of the rows' order or number: the list slides the rows in sight (FLIP); without the list it just changes. */
  private reorder(apply: () => void): void {
    const list = this.listView();
    if (list) list.flip(apply);
    else apply();
  }

  async loadMore(): Promise<void> {
    if (this.billMode()) {
      await this.loadMoreBills();
      return;
    }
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
      this.moreFailed.set(false);
    } catch (failure: unknown) {
      if (version === this.listVersion) {
        this.moreFailed.set(true);
        this.ui.toast(messageOf(failure, 'Meer chats laden is niet gelukt.'), 'err');
      }
    } finally {
      this.loadingMore.set(false);
      /* A short page can leave the sentinel in view, and the observer only tells when that changes: look again. */
      if (added > 0) this.listView()?.loaded();
    }
  }

  /** The newest Meldingen chat, for the Meldingen row's line. */
  private async peekNotices(): Promise<void> {
    const asked = ++this.peekAsked;
    try {
      const page = await this.chats.list({ scope: 'notifications', filter: 'ALL', limit: 1 });
      if (asked === this.peekAsked && !this.destroyed) this.peek.set(page.items[0] ?? null);
    } catch { /* the row keeps the words it had */ }
  }

  /** A row, a found Meldingen chat or a found mail (at that mail): with two panes and a chat open it replaces, else it pushes. */
  openRowChat(key: ChatKey, message: number | null = null): void {
    if (this.listView()?.lookup()) this.listView()?.closeSearch(false);
    void this.router.navigate(['/mail'], {
      queryParams: { chat: key, m: message, kaart: null }, queryParamsHandling: 'merge', replaceUrl: this.rowReplaces(),
    });
  }

  /**
   * The question for the list in view; a search of the people's chats also asks for the Meldingen it finds (P03). While
   * searching, the search's period (capability `files`) limits the mails found.
   */
  private listQuery(): ChatListQuery & { after?: string; before?: string; direction?: 'IN' | 'OUT' } {
    const kind = this.kind() === 'ALL' ? this.find.relationship() ?? 'ALL' : this.kind();
    const q = searchWords(this.find.smart()?.words ?? this.query()) || undefined;
    const people = kind !== 'NOTIFICATIONS';
    /* Round 9 (`fast`, 6.13): the whole list of people, nothing narrowed, starts with the chats pinned for the team. */
    const category = q ? null : this.serverCategory();
    const pins = people && !q && !category && kind === 'ALL' && this.show() === 'ALL' && this.mailboxId() === null && this.store.can('fast');
    const period = q && this.find.files() ? this.find.period() : null;
    return {
      scope: people ? 'people' : 'notifications', filter: this.show(), kind: people ? kind : 'ALL',
      mailboxId: this.mailboxId() ?? undefined, q, withNotices: people && !!q ? true : undefined, withPinned: pins ? true : undefined,
      category: category ?? undefined,
      after: period?.after, before: period?.before,
      /* Van mij / Van hen narrow the mails found on the server (fix round): not only among the newest twenty. */
      direction: (q && this.find.files() ? this.find.direction() : null) ?? undefined,
    };
  }

  /** The list in view was asked without the pinned chats, which the question of now would bring (`fast` came later). */
  private pinsMissing(): boolean {
    return !!this.shown && !this.shown.withPinned && !!this.listQuery().withPinned;
  }

  /** The pinned chats first (oldest pin first, as the server gives them), their keys left out of the rows below (be-contract 8.2). */
  private pinnedFirst(page: ChatPage): ChatRow[] {
    const pinned = page.pinned ?? [];
    if (!pinned.length) return page.items;
    const keys = new Set(pinned.map((row) => row.key));
    return [...pinned.map((row) => (row.pinned ? row : { ...row, pinned: true })), ...page.items.filter((row) => !keys.has(row.key))];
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
    await this.reload(true);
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
    const intent = !this.automatic() && this.find.files() ? parseSearchIntent(value) : null;
    this.find.interpret(intent, value);
    clearTimeout(this.searchTimer);
    /* One letter asks nothing; the list reads again when the words it was asked with are no longer the ones typed. */
    const words = searchWords(value);
    if (words === this.searched && !intent && this.shown?.kind === this.kind()) return;
    this.searchTimer = setTimeout(() => void this.reload(), words ? 260 : 0);
  }

  /** A closed window must never let a debounced or slow result replace
   * the inbox. Start the restore before the list reapplies its position. */
  finishSearch(): void {
    clearTimeout(this.searchTimer);
    this.query.set('');
    this.find.reset();
    if (this.loading() || this.searched || !sameList(this.listQuery(),this.shown)) void this.reload();
  }

  literalSearch(includeChats = false): void {
    this.find.useLiteral();
    if (includeChats) this.find.show.set('ALL');
    clearTimeout(this.searchTimer);
    void this.reload();
  }

  clearAll(): void {
    this.find.reset();
    this.query.set('');
    clearTimeout(this.searchTimer);
    if (this.show() === 'ALL' && !this.narrowed().length && !this.chosen()) {
      void this.reload();
      return;
    }
    void this.router.navigate(['/mail'], {
      queryParams: { toon: null, box: null, soort: this.automatic() ? 'meldingen' : null, q: null, cat: null },
      queryParamsHandling: 'merge', replaceUrl: true,
    });
  }

  /**
   * "Vraag Claude" (capability `ai-search`): the words in the field as a question; what Claude understood becomes the
   * search's chips (a person, a type, a period, who sent it) and its words the field's, and both searches run with them.
   * No mail text leaves the server for it; a refusal is a toast.
   */
  async askClaude(): Promise<void> {
    const question = this.query().trim();
    if (!question || this.find.asking() || !this.find.ai()) return;
    this.find.asking.set(true);
    try {
      const answer = await this.searchApi.ask(question);
      if (this.destroyed) return;
      const before = this.find.period();
      const way = this.find.direction();
      const words = this.find.apply(answer, question);
      this.query.set(words);
      clearTimeout(this.searchTimer);
      /* A new period or direction reloads by itself (the effect above). */
      if (this.find.period() === before && this.find.direction() === way) void this.reload();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Claude kon de vraag niet lezen.'), 'err');
    } finally {
      this.find.asking.set(false);
    }
  }

  clearSearch(event: Event): void {
    if (!this.query()) return;
    event.stopPropagation();
    this.search('');
  }

  /** Everything that narrows the list goes: the words, the kind, Met ster, the mailbox. The view (a chip, a place) stays. */
  clearFilters(): void {
    clearTimeout(this.searchTimer);
    this.find.reset();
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
      const cat = this.peopleCategory;
      void this.router.navigate(['/mail'], { queryParams: { soort: null, toon: null, chat: null, m: null, q: null, cat: cat ? CATEGORY_WORDS[cat] : null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /**
   * The figure on a chip: chats with unread mail, chats that wait on us; in Meldingen its unread chats. Round 9 (`fast`):
   * the server's counts per chip (be-contract 5.4), else the summary's round-8 figures.
   */
  countOf(show: ChatFilter): number {
    const info = this.store.summary();
    if (!info) return 0;
    if (this.automatic()) return show === 'UNREAD' ? info.counts?.notifications.unread ?? info.unreadNotices ?? 0 : 0;
    const people = info.counts?.people;
    return show === 'UNREAD' ? people?.unread ?? info.unreadChats ?? 0 : show === 'TO_ANSWER' ? people?.toAnswer ?? info.toAnswer ?? 0 : 0;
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

  /* ------------------------------------------------------------ the open chat */

  /** The open chat changed (read, Afgehandeld, a sent mail, a link): its row follows where it stands, and so do the counts. */
  chatChanged(row: ChatRow): void {
    const fallback = this.openFallback();
    const before = this.rows().find((entry) => entry.key === row.key) ?? (fallback?.key === row.key ? fallback : null);
    this.openFallback.set(row);
    if (this.automatic() && row.scope === 'people') {
      // One address, two lists: the detail represents the person. Keep the notification's own subject and mark.
      if (!fallback || fallback.unread !== row.unread || fallback.archived !== row.archived) void this.reload(true);
    } else {
      this.rows.update((rows) => rows.map((entry) => (entry.key === row.key ? row : entry)));
    }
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

  /** The chat asks to be left (Afgehandeld on one pane, a contact that was removed): back to the list; beside the list its place empties. */
  chatClosed(): void {
    if (this.beside()) void this.router.navigate(['/mail'], { queryParams: { chat: null, m: null, kaart: null }, queryParamsHandling: 'merge', replaceUrl: true });
    else this.closeChat();
  }

  /** One pane's back from a chat (its back chevron, the edge swipe, the host's back): the screen it was opened from, or the list. */
  /**
   * ux3 (point D): chats sent to Gmail's bin or spam leave the list (the rows slide, FLIP); an open one of them closes.
   * Their undo reads the list again.
   */
  dropRows(keys: ReadonlySet<ChatKey>): void {
    if (!keys.size) return;
    const open = this.chatKey();
    this.reorder(() => this.rows.update((rows) => rows.filter((row) => !keys.has(row.key))));
    if (open && keys.has(open)) this.closeChat();
    void this.store.poll();
  }

  closeChat(): void {
    if (this.backSteps) {
      this.location.back();
    } else {
      void this.router.navigate(['/mail'], { queryParams: { chat: null, m: null, kaart: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  /**
   * The relation card beside the open chat (the chat's name area, its "…" › Relatiekaart): &kaart=1, pushed on one pane
   * (Back returns to the chat), replaced with two (web-architecture 2.5).
   */
  openCard(): void {
    if (this.claudeBeside()) this.claude.close(false);
    if (this.chatKey() === null || this.cardOpen()) return;
    const push = !this.beside();
    void this.router.navigate(['/mail'], { queryParams: { kaart: 1 }, queryParamsHandling: 'merge', replaceUrl: !push });
  }

  closeCard(): void {
    if (!this.cardOpen()) return;
    if (this.cardPushed && !this.beside()) {
      this.cardPushed = false;
      this.location.back();
    } else {
      void this.router.navigate(['/mail'], { queryParams: { kaart: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  drawerScrolled(body: HTMLElement): void {
    if (this.beside()) return;
    const name = body.querySelector<HTMLElement>('.crm-card__name, .uc-name');
    const gone = !!name && name.getBoundingClientRect().bottom <= body.getBoundingClientRect().top + 4;
    if (gone !== this.cardNameGone()) this.cardNameGone.set(gone);
  }

  /** The frame's back gesture (one pane, the home-screen app): one level back. */
  frameBack(): void {
    if (this.cardOpen()) this.closeCard();
    else if (this.chatKey() !== null) this.closeChat();
    else if (this.automatic()) this.closeNotices();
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
    /* Where the row stood: its undo puts it back there at once, as it was (unread too), before the server confirms. */
    const index = this.rows().findIndex((entry) => entry.key === row.key);
    /* A read still waiting for this chat goes: it is handled again, or put back by hand. */
    this.dropRead(row.key);
    this.place(archived ? { ...row, archived: true, toAnswer: false, unread: 0 } : { ...row, archived: false }, false);
    try {
      /* The mark covers what the row showed: a mail synced a moment ago that it did not show yet brings the chat back
         in the server's answer at once, with its unread mail, and no read follows. */
      const answer = await this.chats.setArchived(row.key, archived, { seenAt: archived ? seenAt(row) : null });
      const back = archived && !answer.chat.archived;
      if (back) this.restoreRow(answer.chat, index);
      this.place(reads && !back ? { ...answer.chat, unread: 0 } : answer.chat);
      if (!archived) return;
      if (reads && !back) {
        this.pendingReads.set(row.key, setTimeout(() => {
          this.pendingReads.delete(row.key);
          void this.readHandled(answer);
        }, UNDO_MS));
      }
      /* What happened and to whom, on the mail app's one undo bar (decision 14: 5 s, at the foot of the list). */
      this.undo.show({
        text: `Afgehandeld · ${shortName(answer.chat.name || row.name)}`,
        undo: () => {
          this.dropRead(row.key);
          this.restoreRow(row, index);
          void this.undoArchive(row.key, answer);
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
  private async readHandled({ chat: handled, undoToken }: ChatArchived): Promise<void> {
    const now = this.rows().find((row) => row.key === handled.key);
    if (now && (!now.archived || Date.parse(now.lastMessageAt) > Date.parse(handled.lastMessageAt))) return;
    try {
      /* handled: the server reads only what was handled, so a mail that came in during the wait stays unread (the
         check above only sees what the list already shows). */
      const next = await this.chats.setRead(handled.key, true, true, undoToken);
      if (this.destroyed) void this.store.poll();
      else this.place(next);
    } catch { /* the chat stays unread: Ongelezen still lists it */ }
  }

  /** Afgehandeld taken back: the row as it was, at the place it left (the server's answer follows with a quiet refresh). */
  private restoreRow(row: ChatRow, index: number): void {
    if (index < 0 || !this.fits(row) || (row.scope && row.scope !== (this.automatic() ? 'notifications' : 'people'))) return;
    const rows = this.rows();
    if (rows.some((entry) => entry.key === row.key)) {
      this.rows.set(rows.map((entry) => (entry.key === row.key ? row : entry)));
      return;
    }
    this.reorder(() => this.rows.update((list) => [...list.slice(0, index), row, ...list.slice(index)]));
  }

  private dropRead(key: ChatKey): void {
    clearTimeout(this.pendingReads.get(key));
    this.pendingReads.delete(key);
  }

  private async undoArchive(key: ChatKey, restore: ChatArchived): Promise<void> {
    try {
      await this.chats.setArchived(key, false, { restore });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
    } finally {
      // The immediately restored row can be out of date if someone else handled this chat meanwhile.
      if (key === this.chatKey()) void this.chatView()?.refresh();
      if (!this.destroyed) void this.reload(true);
      void this.store.poll();
    }
  }

  /** The round button under the pointer (a desk): one press handles one chat, also as a double click or while the next row slides under it. */
  doneByPointer(row: ChatRow): void {
    /* A row drawn from the encrypted copy does not act: newer mail may be in that chat (chat-list-copy). */
    if (this.fromCopy()) return;
    const now = Date.now();
    if (now - this.doneAt < DONE_AGAIN_MS) return;
    this.doneAt = now;
    void this.archiveRow(row, !row.archived);
  }

  async readMany(rows: ChatRow[], read: boolean): Promise<void> {
    const failed: ChatKey[] = [];
    for (const row of rows) {
      if (this.destroyed || !this.select.on()) break;
      if (!this.select.has(row.key) || (row.unread === 0) === read) continue;
      this.dropRead(row.key);
      try {
        const updated = await this.chats.setRead(row.key,read);
        this.place(updated,false);
        if (row.key === this.chatKey()) {
          this.openFallback.set(updated);
          void this.chatView()?.refresh();
        }
      } catch { failed.push(row.key); }
    }
    void this.store.poll();
    if (failed.length) {
      this.select.keep(failed);
      this.ui.toast('Niet bijgewerkt: ' + failed.length + '. Probeer het opnieuw.', 'err');
    } else this.select.done();
  }

  toggleRead(row: ChatRow): void {
    if (this.fromCopy()) return;
    /* Read or unread by hand wins over the read Afgehandeld still has waiting. */
    this.dropRead(row.key);
    const read = row.unread > 0;
    void this.act(row, { ...row, unread: read ? 0 : 1 }, () => this.chats.setRead(row.key, read), read ? 'Als gelezen markeren is niet gelukt.' : 'Als ongelezen markeren is niet gelukt.');
  }

  toggleStar(row: ChatRow): void {
    void this.act(row, { ...row, starred: !row.starred }, () => this.chats.setStarred(row.key, !row.starred), 'De ster is niet gelukt.');
  }

  /**
   * Read, ster, herinner from the list (web-architecture 6.11): the row changes at once (it leaves a view it no longer
   * fits), the server's answer follows; a refusal puts the row back as it was, with one line.
   */
  private async act(row: ChatRow, next: ChatRow, action: () => Promise<ChatRow>, failed: string): Promise<void> {
    const index = this.rows().findIndex((entry) => entry.key === row.key);
    this.place(next, false);
    try {
      this.place(await action());
    } catch (failure: unknown) {
      this.restoreRow(row, index);
      this.ui.toast(messageOf(failure, failed), 'err');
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
    if (this.automatic() && row.scope === 'people') {
      // A newer human reply may still be open even when the older notification just left this list.
      void this.reload(true);
    } else if (stays) this.rows.update((rows) => rows.map((entry) => (entry.key === row.key ? row : entry)));
    else if (this.rows().some((entry) => entry.key === row.key)) this.reorder(() => this.rows.update((rows) => rows.filter((entry) => entry.key !== row.key)));
    if (!settled) return;
    if (reading) {
      this.openFallback.set(row);
      void this.chatView()?.refresh();
    }
    void this.store.poll();
  }

  /**
   * The row's menu (through the mail app's overlay layer): a right-click at the pointer, "Meer" behind a swipe to the
   * left at the row. Afgehandeld or Terugzetten, read or unread, the star, and "Herinner mij" with its days as a submenu.
   */
  async openRowMenu(event: MouseEvent | null, row: ChatRow, anchor: Element | null = null): Promise<void> {
    if (event?.type === 'contextmenu' && getSelection()?.toString()) return;
    event?.preventDefault();
    if (this.fromCopy()) return;
    const at: Element | { x: number; y: number } = event && event.type === 'contextmenu' ? { x: event.clientX, y: event.clientY }
      : anchor ?? document.querySelector(`app-mail-chat-list [data-row="${CSS.escape(row.key)}"]`) ?? { x: 24, y: 120 };
    const id = await this.overlay.menu({ items: this.rowMenuItems(row), anchor: at, title: row.name });
    if (id) this.pickRowMenu(row, id);
  }

  rowMenuItems(row: ChatRow): MailMenuItem[] {
    const items: MailMenuItem[] = [
      /* ux3 (point D): the selection starts with this row (capability bulk; a long press on touch starts it too). */
      ...(this.store.can('bulk') && !this.select.on() ? [{ id: 'select', label: 'Selecteren', iconName: 'check' }] : []),
      ...(canCategorize(row) ? [this.labels.menu([row.key])] : []),
      row.archived ? { id: 'archive', label: 'Terugzetten', iconName: 'restore' } : { id: 'archive', label: 'Afgehandeld', iconName: 'check' },
      { id: 'read', label: row.unread > 0 ? 'Als gelezen markeren' : 'Als ongelezen markeren', iconName: 'mail' },
      { id: 'star', label: row.starred ? 'Ster weghalen' : 'Ster geven', iconName: row.starred ? 'star-fill' : 'star' },
    ];
    /* A reminder brings a chat back among the ones to answer; a handled chat is put back first. */
    if (!row.archived) {
      items.push({
        id: 'remind', label: 'Herinner mij', hint: reminderDay(row.reminderOn, this.store.now()) ?? undefined, iconName: 'clock',
        children: this.reminderItems(row).map((item) => ({ ...item, id: `remind:${item.id}` })),
      });
    }
    /* Round 9 (`fast`, 6.13): pinned for the team (at most three), and for an address without a relation the half of
       the mail it belongs to. */
    if (this.store.can('fast')) {
      if (!row.archived && row.kind === 'CONVERSATION') items.push({ id: 'pin', label: row.pinned ? 'Losmaken' : 'Vastmaken', iconName: 'pin' });
      if (!row.party && row.key.startsWith('e-')) {
        items.push({ id: 'scope', label: (row.scope ?? (row.kind === 'NOTIFICATION' ? 'notifications' : 'people')) === 'notifications' ? 'Dit is een persoon' : 'Naar Meldingen', iconName: 'bell' });
      }
    }
    /* The relation card beside the chat (an address without a relation: who it may be, and Koppelen). */
    if (row.kind === 'CONVERSATION') items.push({ id: 'card', label: 'Relatiekaart', iconName: 'card', divider: true });
    if (row.counterpartEmail?.trim()) items.push({id:'hide', label:'Afzender verbergen', iconName:'person',divider:true});
    if (this.store.can('bulk') && !this.select.on()) items.push({id:'spam',label:'Chat als spam markeren…',iconName:'alert',danger:true});
    return items;
  }

  pickRowMenu(menuRow: ChatRow, id: string): void {
    /* The row as it is now: the menu may have stood open while mail came in. */
    const row = this.rows().find((entry) => entry.key === menuRow.key) ?? menuRow;
    if (id === 'select') this.select.start(row.key);
    else if (id.startsWith('category:')) void this.labels.assign([row.key],id);
    else if (id === 'spam') this.spam(row.key);
    else if (id === 'hide') this.hideSender(row);
    else if (id === 'archive') void this.archiveRow(row, !row.archived);
    else if (id === 'read') this.toggleRead(row);
    else if (id === 'star') this.toggleStar(row);
    else if (id.startsWith('remind:')) this.pickReminder(row, id.slice('remind:'.length));
    else if (id === 'pin') void this.pin(row);
    else if (id === 'scope') void this.moveScope(row);
    else if (id === 'card') {
      void this.router.navigate(['/mail'], {
        queryParams: { chat: row.key, m: null, kaart: 1 }, queryParamsHandling: 'merge', replaceUrl: this.rowReplaces() && this.beside(),
      });
    }
  }

  /** Vastmaken / Losmaken (6.13): the row shows its pin at once; the list then reads itself again, the pinned chats first. */
  private async pin(row: ChatRow): Promise<void> {
    const on = !row.pinned;
    await this.act(row, { ...row, pinned: on }, () => this.chats.setPinned(row.key, on), on ? 'Vastmaken is niet gelukt.' : 'Losmaken is niet gelukt.');
    void this.reload(true);
  }

  /**
   * "Naar Meldingen" / "Dit is een persoon" (6.13, be-contract 8.5): an address's mail goes to the other half from now on.
   * Its row leaves the list at once; the undo bar can take it back (the rule the server had before).
   */
  private async moveScope(row: ChatRow): Promise<void> {
    const now = row.scope ?? (row.kind === 'NOTIFICATION' ? 'notifications' : 'people');
    const to = now === 'notifications' ? 'people' : 'notifications';
    const index = this.rows().findIndex((entry) => entry.key === row.key);
    if (index >= 0) this.reorder(() => this.rows.update((rows) => rows.filter((entry) => entry.key !== row.key)));
    try {
      await this.chats.setScope(row.key, to);
      void this.store.poll();
      this.undo.show({
        text: `${to === 'notifications' ? 'Naar Meldingen' : 'Naar de chats'} · ${shortName(row.name)}`,
        undo: async () => {
          this.restoreRow(row, index);
          try {
            await this.chats.setScope(row.key, row.scopeRule ?? null);
            void this.reload(true);
            void this.store.poll();
          } catch (failure: unknown) {
            this.ui.toast(messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
          }
        },
      });
    } catch (failure: unknown) {
      this.restoreRow(row, index);
      this.ui.toast(messageOf(failure, 'Verplaatsen is niet gelukt.'), 'err');
    }
  }

  /** "Herinner mij": the days the chat can come back on, the chosen one ticked; a set day can be taken away. */
  reminderItems(row: ChatRow): MailMenuItem[] {
    const items: MailMenuItem[] = reminderChoices(this.store.now()).map((choice) => ({
      id: choice.date ?? '', label: choice.label, hint: choice.hint, checked: row.reminderOn === choice.date,
    }));
    if (row.reminderOn) items.push({ id: 'none', label: 'Geen herinnering', divider: true });
    return items;
  }

  /** A day, or 'none': taking a reminder away brings the chat back to "Te beantwoorden" on a server with `fast` (decision 14). */
  pickReminder(row: ChatRow, id: string): void {
    const off = id === 'none';
    const reopen = off && this.store.can('fast');
    const next: ChatRow = { ...row, reminderOn: off ? null : id, toAnswer: reopen ? true : row.toAnswer };
    void this.act(row, next, () => this.chats.setReminder(row.key, off ? null : id, { reopen }), 'De herinnering is niet gelukt.');
  }

  /* ------------------------------------------------------------ the head's menu and the kinds */

  /**
   * The head's menu. With a rail (desk, laptop, the open Duo held sideways): "Toon alleen", the kinds (and the
   * mailboxes as a submenu when there are several). Without a rail (the stack, the open Duo upright): "Toon alleen" as
   * a submenu, then Instellingen and Naar de ERP (the rail's foot has them otherwise). compact: the views first (the
   * chips are behind this menu there).
   */
  readonly workViews = WORK_VIEWS;
  readonly priorities = computed<QuickView[]>(() => {
    const info = this.store.summary();
    return [
      { id:'answer', label:'Te beantwoorden', icon:'reply', filter:'beantwoorden', count:info?.counts?.people.toAnswer ?? info?.toAnswer },
      { id:'unread', label:'Ongelezen', icon:'mail', filter:'ongelezen', count:info?.counts?.people.unread ?? info?.unreadChats },
      { id:'tasks', label:'Opvolgen tot vandaag', icon:'tasks', route:'/mail/opvolgen', count:info?.tasksDue },
    ];
  });

  activeView(view: QuickView): boolean | null {
    if (view.route) return null;
    return !this.query() && !this.mailboxId() && !this.find.narrowed()
      && this.show() === showOf(view.filter) && this.kind() === kindOf(view.kind);
  }

  async quickMenu(event?: Event): Promise<void> {
    if (this.select.on()) return;
    const views: QuickView[] = [{ id:'all', label:'Alle chats', icon:'chats' }, ...this.priorities(), ...WORK_VIEWS];
    const anchor = event?.currentTarget instanceof Element ? event.currentTarget
      : document.querySelector('.ml-quick') ?? { x: 90, y: 48 };
    const choice = await this.overlay.menu({
      title:'Snel naar', anchor, align:'start', navigation:true,
      items: views.map(v => ({ id:v.id, label:v.label, iconName:v.icon, checked:this.activeView(v) || undefined,
        hint:v.count != null ? String(v.count) : undefined, divider:v.id === 'customers' || v.id === 'offers' })),
    });
    const view = views.find(v => v.id === choice);
    if (view) this.goView(view);
  }

  goView(view: QuickView): void {
    if (view.route) {
      void this.router.navigate([view.route], { queryParams:view.id === 'settlements' ? {tab:'afrekeningen'} : {} });
      return;
    }
    this.select.done();
    const refreshing = !!this.query() || this.find.narrowed();
    clearTimeout(this.searchTimer);
    this.scopeWords.people = '';
    this.query.set('');
    this.find.reset();
    this.listView()?.searchOpen.set(false);
    const same = this.activeView(view);
    void this.router.navigate(['/mail'], { queryParams:{ soort:view.kind, toon:view.filter }, replaceUrl:true });
    if (refreshing && same) void this.reload();
    this.listView()?.scrollToStart();
  }

  async openHeadMenu(event: Event): Promise<void> {
    const anchor = event.currentTarget as Element;
    const items = this.headItems();
    const id = await this.overlay.menu({ items, anchor, title: 'Toon alleen', align: 'start' });
    if (!id) return;
    if (id === 'select') this.select.start();
    else if (id === 'old-bills') void this.tickOldBills();
    else if (id === 'settings') void this.router.navigate(['/mail/instellingen']);
    else if (id === 'erp') void this.router.navigate(['/dashboard']);
    else if (id.startsWith('view:')) void this.router.navigate(['/mail'], { queryParams: { toon: id.slice('view:'.length) || null }, queryParamsHandling: 'merge', replaceUrl: true });
    else this.pickFilter(id);
  }

  /** Betalingen's open list: the '…' offers to handle what is older than 30 days. */
  readonly oldBillsWanted = computed(() => this.billMode() && this.billState() === 'open' && this.bills().length > 0 && this.billOld() !== 0);

  headItems(): MailMenuItem[] {
    const rail = this.layout.rail();
    const kinds = this.filterItems();
    const items: MailMenuItem[] = [];
    if (this.oldBillsWanted()) items.push({ id: 'old-bills', label: 'Ouder dan 30 dagen afhandelen', iconName: 'check' });
    /* ux3 (point D): choose chats to delete or mark as spam (capability bulk). */
    else if (this.store.can('bulk') && this.results().length) items.push({ id: 'select', label: 'Selecteren', iconName: 'check' });
    if (this.compact()) {
      for (const [index, show] of this.chipShows().entries()) {
        const count = this.countOf(show.id);
        items.push({ id: `view:${show.param ?? ''}`, label: show.chip, hint: count ? String(count) : undefined, checked: this.show() === show.id, divider: items.length === 1 && index === 0 });
      }
      /* Kind and mailbox are choices among chats with people. */
      if (this.automatic()) return items;
    }
    if (rail) {
      const boxes = kinds.filter((item) => item.id.startsWith('box:'));
      items.push(...kinds.filter((item) => !item.id.startsWith('box:')).map((item, index) => ({ ...item, divider: index === 0 && items.length > 0 })));
      if (boxes.length) items.push({ id: 'boxes', label: 'Mailbox', iconName: 'mail', divider: true, children: boxes.map((item) => ({ ...item, divider: false })) });
    } else {
      items.push({ id: 'filters', label: 'Toon alleen', iconName: 'filter', divider: items.length > 0, children: kinds });
      items.push({ id: 'settings', label: 'Instellingen', iconName: 'settings', divider: true });
      items.push({ id: 'erp', label: 'Naar de ERP', iconName: 'erp' });
    }
    return items;
  }

  /** The host's 'Toon alleen' (inside the native app the menu is native). */
  openFilter(_event: Event | null): void {
    void this.overlay.menu({ items: this.filterItems(), anchor: { x: 24, y: 96 }, title: 'Toon alleen', host: true }).then((id) => { if (id) this.pickFilter(id); });
  }

  /** What the list can be narrowed to, the chosen ones ticked: the kinds, and the mailboxes when there are several. */
  filterItems(): MailMenuItem[] {
    const kind = this.kind();
    const boxes = this.store.mailboxes() ?? [];
    return [
      ...KINDS.filter((entry) => entry.id !== 'NOTIFICATIONS').map((entry) => ({ id: entry.param, label: entry.label, iconName: entry.icon, checked: kind === entry.id })),
      ...(boxes.length > 1 ? boxes.map((box, index) => ({ id: `box:${box.id}`, label: box.email, iconName: 'mail', checked: this.mailboxId() === box.id, divider: index === 0 })) : []),
    ];
  }

  /** A second choice of the same one lets go of it. */
  pickFilter(id: string): void {
    const box = id.startsWith('box:') ? Number(id.slice('box:'.length)) : null;
    const queryParams: Params = box !== null ? { box: this.mailboxId() === box ? null : box }
      : id === 'ster' ? { toon: this.show() === 'STARRED' ? null : 'ster' } : { soort: this.kind() === kindOf(id) ? null : id };
    void this.router.navigate(['/mail'], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** Betalingen's keys: J and K walk the bills (each opens at its mail), E handles the focused or the open bill. */
  private billKey(event: KeyboardEvent, key: string, focused: string | null): void {
    const bills = this.bills();
    const at = bills.findIndex((bill) => bill.chatKey === this.chatKey() && bill.messageId === this.focusMessage());
    if (key === 'e') {
      const bill = (focused ? bills.find((entry) => billId(entry) === focused) : null) ?? bills[at];
      if (!bill) return;
      event.preventDefault();
      void this.tickBill(bill);
      return;
    }
    if (!bills.length) return;
    const next = Math.min(bills.length - 1, Math.max(0, at >= 0 ? at + (key === 'j' ? 1 : -1) : 0));
    if (next === at) return;
    event.preventDefault();
    this.openRowChat(bills[next].chatKey, bills[next].messageId);
    this.listView()?.bringIntoView(billId(bills[next]), true);
  }

  /* ------------------------------------------------------------ keys (a pointer, web-architecture 6.9) */

  /**
   * J/K open the next or previous chat (beside an open chat it replaces it: Back never walks through chats) and take the
   * focus along to its row; ↓ and ↑ walk the rows while one has the focus (the list's own keys; Enter opens it); E marks
   * Afgehandeld and U read or unread, the row the keyboard focused or else the open chat; C starts a new message; R goes
   * to the writing bar; "/" to the search (on one pane from a chat: back to the list first). Esc closes, in this order: an
   * open menu and the reader (they take their own Esc first), the relation card, the search. With a pointer only (a
   * narrow desk window too), never while typing or under a sheet.
   */
  @HostListener('window:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!(this.desktop.active() || this.layout.pointer()) || event.defaultPrevented || event.altKey) return;
    const context = keyContext(event, null);
    if (this.select.on()) return;
    if (context.typing || context.overlayOpen || this.overlay.anyOpen() || event.isComposing) return;
    if (context.mod) {
      if (event.key.toLowerCase() === 'k' && !event.shiftKey && !this.select.on()) {
        event.preventDefault();
        void this.quickMenu();
      }
      return;
    }
    if (event.key === 'Escape') {
      if (this.claude.open()) {
        event.preventDefault();
        this.claude.escape();
      } else if (this.cardOpen()) {
        event.preventDefault();
        this.closeCard();
      } else if (this.focusReader()) {
        event.preventDefault();
        this.layout.readingMode.set(false);
      } else if (this.query()) {
        event.preventDefault();
        this.search('');
      }
      return;
    }
    const key = event.key.toLowerCase();
    /* E and U act on a row the keyboard reached (↑ ↓, Tab, J K: its focus ring shows), else on the open chat. A row that
       a mouse click focused does not count (the tinted, open chat is what the reader means then); it lets go of the
       focus, so Chrome draws no ring on it for this key. */
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('a.ml-row[data-row]') : null;
    const keyed = !!row && !!this.listView()?.keyed(row);
    if (row && !keyed && /^[jkeu]$/.test(key)) row.blur();
    const focused = keyed ? row?.getAttribute('data-row') ?? null : null;
    if (this.billMode() && /^[jke]$/.test(key) && !event.metaKey) {
      this.billKey(event, key, focused);
      return;
    }
    const target = (focused !== null ? this.results().find((entry) => entry.key === focused) : null) ?? this.openRow();
    if (key === 'f' && !event.repeat && this.layout.deskControls() && this.chatKey() && !this.cardOpen() && !this.chatView()?.readerActs()) {
      event.preventDefault();
      this.layout.readingMode.update(on => !on);
    } else if (key === 'n' && !event.repeat && !event.shiftKey && this.nextUnread()) {
      event.preventDefault();
      void this.advanceUnread();
    } else if (key === 'j' || key === 'k') {
      const rows = this.results();
      if (!rows.length) return;
      const at = rows.findIndex((entry) => entry.key === this.chatKey());
      /* Without an open chat in the list: J takes the row where the last one stood, K the one above it. */
      const next = Math.min(rows.length - 1, Math.max(0, at >= 0 ? at + (key === 'j' ? 1 : -1) : this.lastIndex - (key === 'j' ? 0 : 1)));
      if (next === at) return;
      event.preventDefault();
      this.lastIndex = next;
      this.openRowChat(rows[next].key);
      /* The keyboard's focus goes along: the opened row and the focused one stay the same row. */
      this.listView()?.bringIntoView(rows[next].key, true);
    } else if (key === 'a' && !event.repeat && this.chatView() && this.claude.ai()) {
      /* Claude on the open chat (ai-ontwerp 5.12), beside J K R E U C F N. */
      event.preventDefault();
      this.claude.toggle(document.querySelector('.mt-head__ai'));
    } else if (key === 'r' && this.chatView()) {
      event.preventDefault();
      this.chatView()?.focusComposer();
    } else if (key === 'e' && target && !this.fromCopy()) {
      /* The list's Afgehandeld (its undo bar, 5 s); beside an open chat its row stays and the chat reads itself again. */
      event.preventDefault();
      void this.archiveRow(target, !target.archived);
    } else if (key === 'u' && target) {
      event.preventDefault();
      this.toggleRead(target);
    } else if (key === 'c' && this.hasMailbox()) {
      event.preventDefault();
      this.store.compose();
    } else if (key === '/') {
      event.preventDefault();
      if (this.focusReader()) {
        this.layout.readingMode.set(false);
        requestAnimationFrame(() => this.listView()?.focusSearch());
        return;
      }
      if (!this.beside() && this.chatKey() !== null && !this.cardOpen()) {
        /* One pane with a chat in front (a narrow desk window): the search is the list's, so back to the list first; the
           field takes the cursor once the list is in front (the effect on the open chat). */
        this.searchAfterBack = Date.now();
        this.closeChat();
      } else {
        this.listView()?.focusSearch();
      }
    }
  }
}

/**
 * Two questions for the list ask for the same list. `withPinned` does not count: it only adds the pinned chats on top,
 * which a quiet refresh takes in like any other change (so a refresh never throws the reader back to the top for it).
 */
function sameList(a: ChatListQuery, b: ChatListQuery | null): boolean {
  return !!b && JSON.stringify({ ...a, withPinned: undefined }) === JSON.stringify({ ...b, withPinned: undefined });
}

/** A bill as the chat's row while its chat opens (its header at once: BESLUITEN-MAIL 4). */
function billRow(bill: Bill | undefined): ChatRow | null {
  if (!bill) return null;
  return {
    key: bill.chatKey, name: bill.name, party: bill.party, counterpartName: bill.from.name ?? bill.from.email, counterpartEmail: bill.from.email,
    kind: bill.notice ? 'NOTIFICATION' : 'CONVERSATION', lastMessageAt: bill.sentAt, lastDirection: 'IN', subject: bill.subject, snippet: bill.excerpt,
    summary: null, unread: bill.unread ? 1 : 0, threads: 1, toAnswer: false, archived: false, starred: false, hasAttachments: bill.hasFiles,
    reminderOn: null, assignee: null, assigneeName: null, language: null, urgent: false, topic: null, initials: bill.initials, hue: bill.hue,
  };
}

/** A list's place for its memory and copy (web-cache 2.1): the question without words, cursor or limit. */
function placeOf(query: ChatListQuery): string {
  return [query.scope ?? 'people', query.filter ?? 'ALL', query.kind ?? 'ALL', query.mailboxId ?? '', query.category ?? ''].join('|');
}

/** Read a conversation or message id from a Mail link. */
function positiveId(id: string | null): number | null {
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
