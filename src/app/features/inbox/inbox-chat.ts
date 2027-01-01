import { ChatCategories } from './data/chat-categories';
import { canCategorize } from './list/mail-priority';
import { handledMark } from './list/handled';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import type { TemplateRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import {
  ChatApi, chatKeyOfParty, parseChatKey, seenAt, type ChatArchived, type ChatDetail, type ChatKey, type ChatMessage, type ChatRow, type ChatSearchHit, type ChatSendResult,
} from '../../core/api/chat-api';
import { ContactsApi, type Contact, type ContactInput } from '../../core/api/contacts-api';
import { CrmApi } from '../../core/api/crm-api';
import { saveBlob } from '../../core/api/download';
import { PDF_TYPE, asFile, shareSupported } from '../../core/api/share';
import { messageOf } from '../../core/api/errors';
import {
  InboxApi, type InboxAttachment, type InboxMoment, type InboxNote, type InboxPartyType, type InboxRemember, type InboxSuggestion, type InboxTask,
} from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { HybridActions } from '../../shared/hybrid-actions';
import type { ContextMenuItem } from '../../shared/context-menu';
import { HostBridge } from '../../core/platform/host-bridge';
import { formatBytes } from '../../shared/format-bytes';
import { ROW_LONG_PRESS_MS, ROW_LONG_PRESS_SLOP_PX, ROW_SWIPE_AXIS_LOCK_PX, ROW_SWIPE_EDGE_GUARD_PX } from '../../shared/row-actions';
import { Ui, escapeHtml } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { CustomerSheet } from '../customers/customer-sheet';
import { ChatComposer } from './chat-composer';
import { guessLanguage, sameText } from './chat-language';
import { usesEnrosedSignature } from './data/mail-signature';
import { ChatFiles } from './chat/chat-files';
import { ChatGallery } from './chat/chat-gallery';
import { ChatReader } from './chat/chat-reader';
import { ChatScroller } from './chat/chat-scroller';
import { addressRows, copyContent, sameCopy, type CopyContent, type CopyLink } from './chat/message-envelope';
import { MailMedia } from './chat/mail-media';
import { bareSubject, buildThread, documentHint, itemsOf, ownWords, type MailItem, type NoteItem, type ThreadDay, type ThreadItem } from './chat/thread-model';
import { KIND_WORD, firstName, telHref, type TemplateFacts } from './crm-model';
import { CrmNoteSheet, CrmTaskSheet } from './crm-sheets';
import { AppInstall } from '../../core/platform/app-install';
import { environment } from '../../../environments/environment';
import { ClaudeDesk, type ClaudeHost } from './claude/claude-desk';
import { ClaudeRow, type ClaudePill } from './claude/claude-row';
import { FIRST_READ_MS, openingPage } from './data/chat-opening';
import { ChatCache, RECENT_MAIL } from './data/chat-cache';
import { ChatPreview, type StoredExcerpt } from './data/chat-preview';
import { ChatDrafts } from './data/chat-drafts';
import { MailOutbox, type OutboxEntry } from './data/mail-outbox';
import { suggestMail, type MailSuggestion } from './data/mail-suggestion';
import { stepOf, type MailStep } from './claude/mail-step';
import type { FoundFile } from './data/search-api';
import { InboxAvatar } from './inbox-avatar';
import { InboxLinkSheet } from './inbox-link-sheet';
import { clockTime, dayLabel, dayOf, dayWords, middleCut, parseAddresses, partyRoute, shiftDay, shortName, todayIso, workday } from './inbox-model';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';
import { MailIcon } from './ui/mail-icon';
import { MailFileShare } from './ui/mail-file-share';
import { MailOverlay, type MailMenuItem, type MailMenuRequest } from './ui/mail-overlay';
import { MailUndo } from './ui/mail-undo';

/** A mail in Dutch, asked from Claude here: it streams in (busy); an empty text says the mail was Dutch already. */
interface Translation {
  text: string;
  busy: boolean;
}

/**
 * A mail's Dutch reading: none (Dutch, or nothing to show), one to ask from Claude, one on its way, or one to show
 * (kept on the server, or asked here).
 */
type DutchState = 'none' | 'ask' | 'busy' | 'ready';

/** What a bubble shows of its Dutch reading: the text in place of the mail's own (null: the mail itself), and its caption. */
export interface DutchView {
  text: string | null;
  /** 'dutch': "Vertaald · origineel"; 'original': "Origineel · vertaling"; 'busy': "Vertalen…"; null: nothing. */
  caption: 'dutch' | 'original' | 'busy' | null;
}

const NO_DUTCH: DutchView = { text: null, caption: null };

/**
 * "Nu vertalen" (dutch) or "Origineel tonen" (original) per chat, for as long as the app stays open; a chat without
 * one follows its own "Altijd vertalen".
 */
const SHOWN_LANGUAGE = new Map<ChatKey, 'dutch' | 'original'>();

/** A telephone or website from an unknown sender's signature, to tap. */
interface Find { key: string; icon: string; label: string; href: string; external: boolean }

type CustomerPrefill = Partial<Pick<Customer, 'company' | 'contact' | 'email' | 'phone' | 'vatNumber'>>;

/** A bubble whose body is asked for comes within this distance of the view: 1,200 px above it, 600 px below (4.5). */
const NEAR_MARGIN = '1200px 0px 600px 0px';
/** A card's words: about three lines' worth and some (the clamp shows three). */
const CARD_CHARS = 400;
/** A new or sent bubble keeps its entrance class this long (the flourish takes --em-t-move). */
const ARRIVED_MS = 900;
/** The ring of a mail that was jumped to fades in 900 ms (the reference's "selected"). */
const MARKED_MS = 1400;
/** The reply swipe (4.9): 1:1 for 24 px, then at half speed to 72 px; past 56 px a release answers. */
const SWIPE_FOLLOW = 24;
const SWIPE_MAX = 72;
const SWIPE_ANSWER = 56;
/** The activity mark of older mails shows only after this long (no spinner for a quick page). */
const OLDER_MARK_MS = 300;

/**
 * One chat (round 9: web-architecture 4; decisions 1, 4, 5, 7, 10, 15-17, 23, 24). Every mail with one correspondent in
 * one view, theirs left and ours right, like WhatsApp: runs of bubbles with one tail, the subject as the bold first line
 * of a conversation's first bubble, a reply strip where a mail answers one that is not directly above it, the earlier
 * mails a mail carries as muted bubbles of their own, ERP moments and tasks as capsules, notes as yellow bubbles of
 * ours, a day pill that sticks while scrolling and fades at rest, the unread marker, a jump button with a count. Our
 * sends are bubbles at once (MailOutbox), with their state line under them ("Ongedaan maken · 8 s").
 *
 * The data layer is round 8's, kept as written: open, load, show, refresh, merge, loadOlder, the body pump, read and
 * the chat's actions, the "…", translation, Claude's summary, notes and tasks, linking. The view is new: the thread is
 * drawn from `buildThread` (chat/thread-model.ts), the one scroller is ChatScroller (chat/chat-scroller.ts): a reversed
 * flex box with the header and the writing row lying over it and one ResizeObserver, no timers.
 *
 * Inputs: `chatKey` (required), `preview` (the row as the list knows it, shown while the chat loads), `focusMessage` (a
 * mail to go to: a search hit or an old link), `writing` (put the cursor in the writing bar when the chat opens).
 * Outputs: `changed` (the chat as a list row), `moved` (the chat's key changed), `closed` (the chat asks to be left),
 * `back` (the header's back chevron, one pane), `card` (the header's name area: the relation card drawer).
 * Methods the place calls: `refresh()`, `focusComposer()`, `archive()`, `moreItems()`, `pickMore(id)`, `whoLine(row)`,
 * `row()`, `detail()`, `newContact()`, `newCustomer()`, `linkSuggested(hit)`, `unlink(onlyAi)`, `suggestion()`, `finds()`.
 * Styles: chat/thread.scss (header, scroller, pills, marker, jump button, capsules) and chat/bubble.scss (bubbles),
 * encapsulation off, every selector under app-inbox-chat.
 */
@Component({
  selector: 'app-inbox-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    RouterLink, MailIcon, InboxAvatar, ChatComposer, InboxLinkSheet, CustomerSheet, ContactSheet, CrmNoteSheet, CrmTaskSheet, ChatReader,
    ChatFiles, ChatGallery, HybridActions, NgTemplateOutlet, ClaudeRow,
  ],
  templateUrl: './inbox-chat.html',
  styleUrls: ['./chat/thread.scss', './chat/bubble.scss', './chat/folded-reader.scss', './chat/suggestion.scss', './chat/desktop-reader.scss','./chat/preview.scss','./chat/reading-glass.scss','./chat/message-envelope.scss'],
})
export class InboxChat {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly layout = inject(MailLayout);
  readonly outbox = inject(MailOutbox);
  private readonly api = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly contacts = inject(ContactsApi);
  private readonly auth = inject(Auth);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly drafts = inject(ChatDrafts);
  private readonly overlay = inject(MailOverlay);
  readonly claude = inject(ClaudeDesk);
  private readonly undoBar = inject(MailUndo);
  private readonly media = inject(MailMedia);
  private readonly cache = inject(ChatCache);
  private readonly stored = inject(ChatPreview);
  readonly excerpts = signal<StoredExcerpt[]>([]);
  private readonly bridge = inject(HostBridge);
  private readonly injector = inject(Injector);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly composer = viewChild(ChatComposer);
  private readonly railActions = viewChild<TemplateRef<unknown>>('railActions');
  private readonly paneRef = viewChild.required<ElementRef<HTMLElement>>('pane');
  private readonly headRef = viewChild.required<ElementRef<HTMLElement>>('head');
  private readonly boxRef = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly threadRef = viewChild.required<ElementRef<HTMLElement>>('thread');

  readonly chatKey = input.required<ChatKey>();
  readonly preview = input<ChatRow | null>(null);
  readonly focusMessage = input<number | null>(null);
  readonly writing = input(false);
  readonly nextName = input<string|null>(null);
  readonly advance = output<void>();
  readonly changed = output<ChatRow>();
  readonly moved = output<ChatKey>();
  readonly closed = output<void>();
  readonly back = output<void>();
  readonly card = output<void>();
  /** The list owns the Gmail preview, confirmation and undo for the entire chat. */
  readonly spam = output<ChatKey>();
  private readonly categories = inject(ChatCategories);
  readonly hideSender = output<ChatRow>();

  /** The chat as the server last gave its newest page: who it is with, and what only that page carries. */
  readonly detail = signal<ChatDetail | null>(null);
  /** Every mail read in so far, oldest first: the newest page and the older ones fetched while scrolling up. */
  private readonly mails = signal<ChatMessage[]>([]);
  private readonly moments = signal<InboxMoment[]>([]);
  /** Asks the page before the oldest mail shown; null when there is none. */
  readonly olderCursor = signal<string | null>(null);
  /** Reading older mails failed: they wait for a press instead of trying again by themselves. */
  readonly olderFailed = signal(false);
  /** Older mails are on their way for more than 300 ms: a small mark at the very top. */
  readonly olderSlow = signal(false);
  readonly loading = signal(true);
  readonly slow = signal(false);
  private slowTimer?: ReturnType<typeof setTimeout>;
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** The first incoming mail that was unread when the chat opened, and how many: the marker stands above it until the chat is left or we send. */
  private readonly firstUnread = signal<number | null>(null);
  private readonly unreadCount = signal(0);
  /** The mail a search hit, an old link or a reply strip pointed at: flashed for a moment. */
  readonly marked = signal<number | null>(null);
  /** Mails in Dutch asked for here, by mail id (the ones the server kept come with the mail). */
  readonly paired = signal<ReadonlySet<number>>(new Set());
  readonly translationErrors = signal<Readonly<Record<number, string>>>({});
  readonly translations = signal<Readonly<Record<number, Translation>>>({});
  /** This chat's "Nu vertalen" (dutch) or "Origineel tonen" (original) while the app stays open; null follows "Altijd vertalen". */
  private readonly shownLanguage = signal<'dutch' | 'original' | null>(null);
  /** The mails whose bubble shows the other language than the chat does. */
  private readonly flipped = signal<ReadonlySet<number>>(new Set<number>());
  readonly downloading = signal<number | null>(null);
  /** The moment whose document PDF is being made ('x' and a mail's id: a document tile's). */
  readonly pdfLoading = signal<string | null>(null);
  /** The mail in the reader (web-reader's app-chat-reader), over this pane. */
  readonly readerId = signal<number | null>(null);
  /** The pictures in the gallery, over this pane. */
  readonly gallery = signal<{ photos: readonly InboxAttachment[]; start: number } | null>(null);
  readonly filesOpen = signal(false);
  readonly canBrowseFiles = computed(() => !!this.store.summary()?.capabilities?.includes('files') && !!this.detail()?.subjects.length);
  readonly linkOpen = signal(false);
  /** The note being written or changed, and the task; null when closed. */
  readonly noteSheet = signal<{ note: InboxNote | null; body?: string } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null; threadId: number | null; title: string; detail: string } | null>(null);
  // Loading an older page or a batch of bodies only changes some message objects.
  private readonly suggestionCache = new WeakMap<ChatMessage, MailSuggestion | null>();
  /** The local rules' reading of each mail of theirs (number, amount, kind): the steps' fallback without the server's C2. */
  readonly suggestions = computed(() => {
    const detail = this.detail();
    const cues = new Map<number, MailSuggestion>();
    if (!detail || detail.chat.kind === 'INTERNAL') return cues;
    for (const mail of this.threadPage()?.mails ?? this.mails()) {
      let cue = this.suggestionCache.get(mail);
      if (cue === undefined) {
        cue = suggestMail(mail, detail);
        this.suggestionCache.set(mail, cue);
      }
      if (cue) cues.set(mail.id, cue);
    }
    return cues;
  });
  readonly customerSheet = signal<{ customer: Customer | null; countries: Country[]; prefill: CustomerPrefill | null } | null>(null);
  readonly contactSheet = signal<{ contact: Contact | null; prefill: Partial<ContactInput> | null } | null>(null);
  readonly now = signal(Date.now());
  /** Bubbles opened whole ("Lees meer", an earlier mail's "meer", someone else's note, all recipients), by item key. */
  readonly expanded = signal<ReadonlySet<string>>(new Set<string>());
  /** Bubbles whose text is cut by the clamp (measured once when they come near), by item key. */
  readonly clamped = signal<ReadonlySet<string>>(new Set<string>());
  /** Bubbles the clamp would cut only in their sign-off: drawn whole instead of "Lees meer" (review EYE-5), by item key. */
  readonly whole = signal<ReadonlySet<string>>(new Set<string>());
  /** "Toon alleen dit onderwerp": one conversation of the chat; null shows all of them. */
  readonly onlyThread = signal<{ id: number; subject: string } | null>(null);
  readonly addressRows = addressRows;
  readonly copyLink = computed(() => {
    const copy = this.detail()?.chat.ccActivity;
    if (!copy || this.onlyThread() || this.mails().some((m) => m.id === copy.messageId)) return null;
    return copy;
  });
  readonly copyDate = computed(() => {
    const sent = this.copyLink()?.sentAt;
    return sent ? [dayLabel(dayOf(sent), this.now()), clockTime(sent)].filter(Boolean).join(' · ') : '';
  });
  private readonly copyState = signal<{ link: CopyLink; loading: boolean; data: CopyContent | null } | null>(null);
  readonly shownCopy = computed(() => {
    const state = this.copyState();
    return state && sameCopy(state.link, this.copyLink()) ? state : null;
  });
  /** With `fast`: that conversation's own page (else the mails read in are filtered). */
  private readonly threadPage = signal<{ id: number; mails: ChatMessage[] } | null>(null);
  /** The reader is more than one screen above the end. */
  readonly far = signal(false);
  /** Mails that came in below the reader while it was scrolled up: the jump button's count. */
  readonly unseen = signal(0);
  /** Items that just came (a send, a mail arriving): they enter with the one flourish. */
  readonly arrived = signal<ReadonlySet<string>>(new Set<string>());
  /** Object URLs of the pictures in bubbles (MailMedia), by attachment id. */
  readonly photoUrls = signal<Readonly<Record<number, string>>>({});
  /** A file is dragged over the pane: "Laat los om toe te voegen". */
  readonly dropping = signal(false);
  /** The visually hidden live region: "Nieuw bericht van Ines". */
  readonly live = signal('');
  /** The stored mail of a send of this device (the legacy transport's mail carries no clientId): mail id → clientId. */
  private readonly sentKeys = signal<ReadonlyMap<number, string>>(new Map<number, string>());

  readonly onePane = computed(() => this.layout.panes() === 1);
  private readonly hybrid = inject(DuoCanvas).hybrid;
  readonly hybridChat = computed(() => this.hybrid() && this.onePane() && !this.finding());
  readonly hybridItems = computed<ContextMenuItem[]>(() => {
    const items: ContextMenuItem[] = [{ id: 'back', label: 'Terug naar Chats', iconName: 'chevron-left' }];
    const row = this.row();
    if (row) {
      if (this.layout.hybridActions()) items.push({
        id: row.archived ? 'restore' : 'archive', label: row.archived ? 'Markering weghalen' : 'Afgehandeld',
        iconName: row.archived ? 'restore' : 'check', disabled: !this.detail() || this.busy(),
      });
      if (this.findable() && this.detail()?.subjects?.length) items.push({ id: 'search', label: 'Zoek in chat', iconName: 'search' });
      items.push({ id: 'more', label: 'Meer', iconName: 'more', disabled: !this.detail() });
    }
    return items;
  });
  pickHybrid(item: ContextMenuItem, anchor: HTMLElement): void {
    if (item.id === 'back') this.back.emit();
    else if (item.id === 'archive') void this.archive();
    else if (item.id === 'restore') this.pickMore('restore');
    else if (item.id === 'search') this.openFind();
    else if (item.id === 'more') void this.openMenu(anchor);
  }
  /** A mouse or a trackpad: the hover chevron, right-click, double-click. */
  readonly pointer = this.layout.pointer;
  /** Little height in sight (a phone held sideways, a keyboard up): the writing bar keeps lower caps. */
  private readonly loaded = computed(() => this.detail() !== null);
  /** The server has a key for Claude: without one none of its help is offered. */
  readonly aiAvailable = computed(() => this.store.summary()?.aiAvailable === true);
  /** Who the chat is with: as the server says once it is read in, as the list's row says until then. */
  readonly row = computed<ChatRow | null>(() => {
    const preview = this.preview();
    return this.detail()?.chat ?? (preview && preview.key === this.chatKey() ? preview : null);
  });
  /** Automatic mail nobody answers (Meldingen): every mail a card, no writing bar. */
  readonly reading = computed(() => {
    const detail = this.detail();
    return !!detail && detail.chat.kind !== 'CONVERSATION' && !detail.canSend;
  });
  /** Their mail shows in Dutch: "Nu vertalen" for this chat, else its "Altijd vertalen" (unless "Origineel tonen"). */
  readonly showDutch = computed(() => {
    const shown = this.shownLanguage();
    return shown === 'dutch' || (shown === null && this.detail()?.autoTranslate === true);
  });
  /** The open sends of this chat (MailOutbox): drawn as our bubbles with their state line. */
  readonly pending = computed<readonly OutboxEntry[]>(() => this.outbox.pending(this.detail()?.chat.key ?? this.chatKey()));
  /** Our own addresses: "jou" in a recipients line, our side of a jump line. */
  private readonly ours = computed<ReadonlySet<string>>(() => {
    const set = new Set<string>();
    for (const sender of this.detail()?.senders ?? []) set.add(sender.email.toLowerCase());
    for (const box of this.store.mailboxes() ?? []) set.add(box.email.toLowerCase());
    return set;
  });
  /** The days of the thread, from the mails, moments, notes, tasks and open sends (thread-model.ts). */
  readonly days = computed<ThreadDay[]>(() => {
    const detail = this.detail();
    if (!detail) return [];
    const only = this.onlyThread();
    const page = this.threadPage();
    this.translations();
    this.flipped();
    this.showDutch();
    return buildThread({
      chatKey: detail.chat.key,
      mails: only && page && page.id === only.id ? page.mails : this.mails(),
      moments: this.moments(), notes: detail.notes, tasks: detail.tasks, pending: this.pending(), now: this.now(),
      firstUnread: this.firstUnread(), unreadCount: this.unreadCount(), older: !!this.olderCursor() && !only, notice: this.reading(),
      me: this.auth.user()?.displayName ?? null, ours: this.ours(), sentKeys: this.sentKeys(),
      dutch: (mail) => this.dutchView(mail).text, nameOf: (key) => this.store.nameOf(key), thread: only?.id ?? null,
      pictured: (file) => this.media.pictured(file), signatures: this.signatures(), signatureOf: (entry) => this.signatureOf(entry),
    });
  });
  /** Wait for the server's translated ENROSED signature instead of briefly showing the mailbox's custom text. */
  private signatureOf(entry: OutboxEntry): string | null {
    const boxes = this.store.mailboxes() ?? [];
    const input = entry.input;
    const from = input.from?.toLowerCase() ?? null;
    const thread = input.threadId ?? null;
    const boxId = input.mailboxId ?? (thread !== null ? this.mails().find((mail) => mail.threadId === thread)?.mailboxId : undefined);
    const box = (boxId !== undefined ? boxes.find((each) => each.id === boxId) : undefined)
      ?? (from ? boxes.find((each) => each.email.toLowerCase() === from || each.sendAs?.some((as) => as.email.toLowerCase() === from)) : undefined);
    if (usesEnrosedSignature(from ?? box?.email, input.forwardOfMessageId, input.signature)) return null;
    return box?.signature ?? null;
  }
  /** Our mailboxes' signatures, each on one line (as the list reads them): used to recognise the closing. */
  private readonly signatures = computed(() => [...new Set((this.store.mailboxes() ?? [])
    .map((box) => (box.signature ?? '').replace(/\s+/g, ' ').trim()).filter((text) => text.length >= 8))], { equal: (a, b) => a.join('|') === b.join('|') });
  /** The language the chat has (the automatic reading, the rules, the relation; two letters); null while nobody knows. */
  private readonly language = computed(() => this.detail()?.chat.language?.toLowerCase() || null);
  /**
   * The language the other side writes in: the chat's own, else what their newest mails read as. Vertaal in the
   * writing bar goes straight to it; null while nobody can tell.
   */
  readonly theirLanguage = computed(() => {
    const known = this.language();
    if (known) return known;
    const mails = this.mails();
    for (let at = mails.length - 1, looked = 0; at >= 0 && looked < 4; at--) {
      if (mails[at].direction !== 'IN') continue;
      looked++;
      const guess = this.guess(mails[at]);
      if (guess) return guess;
    }
    return null;
  });
  /** Notes and tasks have something to hang on: the relation, or a conversation of the chat. */
  readonly canNote = computed(() => {
    const detail = this.detail();
    return !!detail && (!!detail.chat.party || detail.subjects.length > 0);
  });
  /** The party an unknown sender most resembles, when the server found one. */
  readonly suggestion = computed<InboxSuggestion | null>(() => {
    const detail = this.detail();
    return detail && !detail.chat.party ? detail.insight?.suggestions[0] ?? null : null;
  });
  /** The addresses on the other side, for Koppelen: the one address of a chat nobody linked, else everyone seen in the relation's mail. */
  readonly linkEmails = computed<string[]>(() => {
    const detail = this.detail();
    if (!detail) return [];
    const address = parseChatKey(detail.chat.key)?.email;
    return address ? [address] : detail.emails.map((entry) => entry.email);
  });
  /** A telephone or website from an unknown sender's signature: to call back before deciding who it is. */
  readonly finds = computed<Find[]>(() => {
    const found = this.detail()?.insight?.found;
    if (!found) return [];
    return [
      ...found.phones.map((phone) => ({ key: 'p' + phone, icon: 'phone', label: phone, href: telHref(phone), external: false })),
      ...found.websites.map((site) => ({ key: 's' + site, icon: 'external', label: site, href: `https://${site}`, external: true })),
    ];
  });
  readonly needsLink = computed(() => {
    const chat = this.detail()?.chat;
    return !!chat && !chat.party && chat.kind === 'CONVERSATION';
  });

  /** What a template's blanks are filled with: whom the greeting names, the company, the document the chat names, who writes. */
  readonly facts = computed<TemplateFacts>(() => {
    const detail = this.detail();
    const me = this.auth.user()?.displayName ?? '';
    if (!detail) return { name: '', company: '', number: '', me };
    const chat = detail.chat;
    const mails = this.mails();
    const moments = this.moments();
    let number = '';
    for (let at = mails.length - 1; at >= 0 && !number; at--) number = mails[at].erpDocumentNumber ?? '';
    for (let at = moments.length - 1; at >= 0 && !number; at--) number = moments[at].documentNumber ?? '';
    const person = chat.counterpartName && chat.counterpartName !== chat.counterpartEmail && chat.counterpartName !== chat.party?.name ? chat.counterpartName : '';
    return {
      name: firstName(detail.insight?.found?.person) || firstName(person) || detail.partyContact || '',
      company: chat.party?.name ?? detail.insight?.found?.company ?? '', number, me,
    };
  });

  /** Counts up with every chat and every full load: a page that comes back for another one is dropped. */
  private version = 0;
  /** Counts up with every other chat only: a mail's body or translation stays good when the same chat is read in again. */
  private chat = 0;
  private olderToken = 0;
  private olderTimer: ReturnType<typeof setTimeout> | undefined;
  /** The chat this one moved to by itself (its mail went there): says so once it is read in. */
  private arriving: ChatKey | null = null;
  /** The key the host was asked to go to and has not reached yet: no re-read of the old key meanwhile. */
  private movingTo: ChatKey | null = null;
  /** The language each mail reads as, by its object. */
  private readonly guesses = new WeakMap<ChatMessage, string | null>();
  private destroyed = false;
  private refreshing = false;
  private refreshAgain = false;
  /** Counts what this screen changed itself: a re-read that was asked before it may be older than the screen. */
  private edits = 0;
  /** The newest page as the server last gave it: a re-read that says the same changes nothing. */
  private lastJson = '';
  /** With `fast`: the stamp of the last page (a 204 says nothing changed). */
  private stamp: string | null = null;
  /** This chat was read in before `fast` was known and has been asked light once since. */
  private lightAsked = false;
  /** The mail the view goes to when the chat is drawn (a search hit, an old link). */
  private goal: number | null = null;
  /** The view stands where the chat opens: only then may scrolling near the top read older mails. */
  private positioned = false;
  /** The chat whose first drawing is still to be put in place (and to fade in beside the list). */
  private placeAfterRender = false;
  private swapIn = false;
  private loadingOlder = false;
  private keepUnread = false;
  /** The mails whose bubble is near the view right now. */
  private readonly nearNow = new Set<number>();
  /** The bubbles near the view whose clamp is measured (a mail's and an earlier mail's), by item key. */
  private readonly nearKeys = new Set<string>();
  private readonly attempts = new Map<number, number>();
  private fetching: number | null = null;
  private bodiesFailed = 0;
  private bodiesWait = 0;
  private bodiesRetry: ReturnType<typeof setTimeout> | undefined;
  private translating = 0;
  private autoPaused = false;
  private readonly streamed = new Map<number, string>();
  private streamFrame = 0;
  private near: IntersectionObserver | null = null;
  private readonly watched = new WeakSet<Element>();
  /** The text length and width each bubble's clamp was measured at (a body that came, another column width: measured again). */
  private readonly measured = new Map<string, string>();
  private readonly photoAsked = new Set<number>();
  /** The open sends this chat has drawn already (a new one enters with the flourish and takes the view to the end). */
  private knownPending = new Set<string>();
  private scroller: ChatScroller | null = null;
  private markTimer: ReturnType<typeof setTimeout> | undefined;
  private gestureStop: (() => void) | null = null;

  constructor() {
    // Project the existing controls, never the writer. Folding, changing the
    // split or dismissing the keyboard must not re-create the draft or field.
    effect(onCleanup => {
      if (!this.layout.sideRail() || this.layout.front() !== 'main' || this.readerMail() || this.gallery()) return;
      const actions = this.railActions();
      if (!actions) return;
      this.layout.readerActions.set(actions);
      onCleanup(() => this.layout.readerActions.update(current => current === actions ? null : current));
    });
    /* UX round, point 6.3: with the writer sheet open the conversation's foot is the sheet's ground (it stands over the
       whole screen; the conversation ends above it), and the bar again once it closed. The ground comes with the
       sheet's lazy part: looked for over a few frames. */
    effect(() => {
      const open = this.composer()?.sheet() ?? false;
      untracked(() => {
        let frames = 0;
        const look = (): void => {
          if (this.destroyed) return;
          this.rendered();
          const ground = this.paneRef().nativeElement.querySelector(':scope > app-chat-composer.is-sheet .ws__ground');
          if (open && !ground && ++frames < 30) requestAnimationFrame(look);
          else if (open) this.scroller?.toNewest();
        };
        afterNextRender(look, { injector: this.injector });
      });
    });
    effect(() => {
      const key = this.chatKey();
      untracked(() => {
        this.movingTo = null;
        /* The chat already stands under this key (a first mail linked it, the host followed `moved`): a quiet re-read. */
        if (this.detail()?.chat.key === key) void this.refresh();
        else this.open();
      });
    });
    /* Another mail to go to in the chat that is open (the next search hit): there when it is read in, else read in with it. */
    effect(() => {
      const id = this.focusMessage();
      untracked(() => {
        if (id === null || !this.detail()) return;
        if (!this.loading() && this.mails().some((mail) => mail.id === id)) this.goTo(id);
        else void this.load();
      });
    });
    /* A chat read in before the first summary said whether the server has the light page (a deep link at the app's start)
       is read once more, light, when it turns out to have it: from then on its refreshes carry the stamp (4.13). */
    effect(() => {
      const light = this.store.can('fast') && this.loaded() && !this.loading();
      untracked(() => {
        if (!light || this.stamp !== null || this.lightAsked) return;
        this.lightAsked = true;
        void this.refresh();
      });
    });
    /* A new chat: the cursor stands in the writing bar. */
    effect(() => {
      if (this.writing() && this.loaded()) untracked(() => this.focusComposer());
    });
    /* A text chosen elsewhere for this chat (a reminder on Opvolgen, a mail started from a relation's card). */
    effect(() => {
      if (this.store.pendingInsert() && this.loaded()) untracked(() => this.takePending());
    });
    /* A send of this chat settled with the server's answer: its mail joins the thread under the send's key. */
    effect(() => {
      const settled = this.outbox.settled();
      if (settled) untracked(() => this.settle(settled.clientId, settled.asked, settled.result, settled.origin));
    });
    /* A new open send: it enters with the flourish, the unread marker goes, the view goes to the newest. */
    effect(() => {
      const entries = this.pending();
      untracked(() => {
        const fresh = entries.filter((entry) => !this.knownPending.has(entry.clientId));
        if (!fresh.length) return;
        for (const entry of fresh) this.knownPending.add(entry.clientId);
        const mine = fresh.filter((entry) => entry.mine && entry.state === 'HELD');
        if (!mine.length) return;
        this.firstUnread.set(null);
        this.arrive(mine.map((entry) => 'c' + entry.clientId));
        afterNextRender(() => this.scroller?.toNewest(), { injector: this.injector });
      });
    });
    /* After every drawing of the thread: the observers see the new bubbles, the clamps are measured, the view is placed. */
    effect(() => {
      this.days();
      this.detail()?.canSend;
      this.olderCursor();
      untracked(() => afterNextRender(() => this.rendered(), { injector: this.injector }));
    });
    void this.store.loadTemplates();

    afterNextRender(() => {
      this.scroller = new ChatScroller({
        pane: this.paneRef().nativeElement, head: this.headRef().nativeElement, box: this.boxRef().nativeElement, thread: this.threadRef().nativeElement,
        items: '.mt-day > [data-k]', days: '.mt-day', older: '.mt-older',
      });
      this.scroller.onState((state) => {
        this.far.set(state.far);
        if (state.pinned && this.unseen()) this.unseen.set(0);
      });
      /* Another column width (a turn, a fold, the card drawer, a window) wraps every bubble anew: their clamps are measured again. */
      this.scroller.onWidth(() => this.measure());
      window.addEventListener('online', this.onOnline);
      this.gestureStop = this.gestures(this.threadRef().nativeElement);
      this.dropZone(this.paneRef().nativeElement);
      this.rendered();
    });
    /* Claude's panel is about the chat on screen (ClaudeDesk); another key is another host, leaving takes it along. */
    let claudeHost: ClaudeHost | null = null;
    effect(() => {
      const key = this.chatKey();
      untracked(() => {
        claudeHost = this.claudeHostOf(key);
        this.claude.attach(claudeHost);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      if (claudeHost) this.claude.detach(claudeHost);
      this.destroyed = true;
      clearTimeout(this.slowTimer);
      this.version++;
      this.chat++;
      clearTimeout(this.bodiesRetry);
      clearTimeout(this.olderTimer);
      clearTimeout(this.markTimer);
      window.removeEventListener('online', this.onOnline);
      cancelAnimationFrame(this.streamFrame);
      this.near?.disconnect();
      this.scroller?.destroy();
      this.gestureStop?.();
      /* A menu of this chat closes with it (and the native host hears overlay(false)). */
      const menu = this.overlay.openMenu();
      if (menu && this.ownMenus.has(menu.request)) this.overlay.closeMenu(null);
    });
  }

  /* ------------------------------------------------------------ loading */

  /** Another chat: the header from the list's row at once and, from the cache, the mails it had; then its newest page. */
  private open(): void {
    this.scroller?.showContact();
    clearTimeout(this.slowTimer);
    this.slow.set(false);
    const key = untracked(() => this.chatKey());
    const had = !!this.detail();
    this.detail.set(null);
    this.mails.set([]);
    this.moments.set([]);
    this.olderCursor.set(null);
    this.olderFailed.set(false);
    this.olderSlow.set(false);
    this.firstUnread.set(null);
    this.unreadCount.set(0);
    this.marked.set(null);
    this.translations.set({});
    this.paired.set(new Set());
    this.translationErrors.set({});
    this.shownLanguage.set(SHOWN_LANGUAGE.get(key) ?? null);
    this.flipped.set(new Set<number>());
    this.expanded.set(new Set<string>());
    this.copyState.set(null);
    this.clamped.set(new Set<string>());
    this.whole.set(new Set<string>());
    this.onlyThread.set(null);
    this.threadPage.set(null);
    this.unseen.set(0);
    this.arrived.set(new Set<string>());
    this.photoUrls.set({});
    this.photoAsked.clear();
    this.measured.clear();
    this.readerId.set(null);
    if (untracked(() => this.finding())) this.closeFind();
    this.gallery.set(null);
    this.filesOpen.set(false);
    this.linkOpen.set(false);
    this.noteSheet.set(null);
    this.taskSheet.set(null);
    this.customerSheet.set(null);
    this.contactSheet.set(null);
    this.busy.set(false);
    this.error.set(null);
    this.chat++;
    this.nearNow.clear();
    this.nearKeys.clear();
    this.attempts.clear();
    this.streamed.clear();
    this.fetching = null;
    this.bodiesFailed = 0;
    this.bodiesWait = 0;
    clearTimeout(this.bodiesRetry);
    this.translating = 0;
    this.autoPaused = false;
    this.keepUnread = false;
    this.positioned = false;
    this.loadingOlder = false;
    this.goal = null;
    this.lastJson = '';
    this.stamp = null;
    this.lightAsked = false;
    this.knownPending = new Set(untracked(() => this.outbox.pending(key)).map((entry) => entry.clientId));
    this.near?.disconnect();
    this.near = null;
    this.swapIn = had && this.layout.panes() === 2;
    /* A chat seen before is drawn from the cache in the first frame (4.13); its refresh follows. A page a prefetch read
       in moments ago (a row hovered or pressed) is shown as read in, without a second read; one still on its way is
       waited for instead of asked again. */
    const through = untracked(() => this.focusMessage());
    const direct = through === null;
    this.excerpts.set([]);
    /* Opened at a mail (a bill, a sales hit): the cache too, when its page holds that mail (mail-categorieen 8.8). */
    const kept = this.cache.peek(key);
    const cached = direct || kept?.mails.some((mail) => mail.id === through) ? this.cache.get(key) : null;
    /* Unread mail that neither the kept page nor its refresh brings: load() reads it in before anything is shown. */
    const unread = Math.max(cached?.detail.chat.unread ?? 0, untracked(() => this.row())?.unread ?? 0);
    if (cached && (unreadIn(cached.mails) >= unread || (!cached.fresh && unread <= RECENT_MAIL.limit))) {
      this.version++;
      this.loading.set(false);
      if (cached.fresh) {
        this.lightAsked = true;
        this.stamp = cached.detail.stamp ?? null;
        this.show(tidy({ ...cached.detail, messages: cached.mails }), through);
        return;
      }
      this.show({ ...cached.detail, messages: cached.mails }, through, true);
      void this.refresh();
      return;
    }
    void this.load(direct ? this.cache.flying(key) : null);
  }

  /**
   * Reads the chat's newest page, reaching back to the mail that was asked for when there is one. `prefetched`: a read
   * of that page on its way (its answer is this read's; when it fails the chat asks itself).
   */
  async load(prefetched: Promise<ChatDetail | null> | null = null): Promise<void> {
    const key = this.chatKey();
    const version = ++this.version;
    const through = untracked(() => this.focusMessage());
    this.loading.set(true);
    clearTimeout(this.slowTimer);
    this.slow.set(false);
    const current = () => !this.destroyed && version === this.version && this.chatKey() === key;
    if (!this.detail()) {
      this.slowTimer = setTimeout(() => {
        if (current() && this.loading() && !this.detail()) this.slow.set(true);
      }, 1250);
    }
    if (!through && !this.detail()) {
      // Do not wait for storage before starting the HTTP request.
      void this.stored.read(key).then(rows => {
        if (!this.destroyed && version === this.version && this.loading() && !this.detail() && this.chatKey() === key) {
          this.excerpts.set(rows);
        }
      });
    }
    this.error.set(null);
    try {
      const options = through ? { through, bodies:40, html:false, files:true } : RECENT_MAIL;
      const newest = await openingPage(key,options,prefetched,params => this.api.detail(key,params),current);
      if (!newest || !current()) return;
      const detail = await this.withUnread(tidy(newest));
      if (!current()) return;
      this.lightAsked = true;
      this.stamp = detail.stamp ?? null;
      this.show(detail, through);
      /* Another mail was asked for while this page was on its way (the next search hit): there, or read in with it. */
      const asked = untracked(() => this.focusMessage());
      if (asked !== null && asked !== through) {
        if (this.mails().some((mail) => mail.id === asked)) this.goTo(asked);
        else queueMicrotask(() => { if (!this.destroyed) void this.load(); });
      }
    } catch (failure: unknown) {
      if (!current()) return;
      const code = (failure as { status?: number } | null)?.status;
      if (code === 401 || code === 403 || code === 404) {
        this.excerpts.set([]);
        this.cache.drop(key);
        void this.stored.remove(key);
      }
      if (this.detail()) this.ui.toast(messageOf(failure, 'Die mail kon niet worden geladen.'), 'err');
      else this.error.set(messageOf(failure, 'De chat kon niet worden geladen.'));
    } finally {
      if (version === this.version) {
        clearTimeout(this.slowTimer);
        this.slow.set(false);
        this.loading.set(false);
      }
    }
  }

  /** Opening a chat marks all of it read: the unread mails before its first page come along, so their line stands above them. */
  private async withUnread(detail: ChatDetail): Promise<ChatDetail> {
    if (!detail.olderCursor || unreadIn(detail.messages) >= detail.chat.unread) return detail;
    try {
      const older = tidy(await this.api.detail(detail.chat.key, {
        before: detail.olderCursor, limit: 100, bodies: 40, html: false, files: true, timeoutMs: FIRST_READ_MS,
      }));
      const known = new Set(detail.messages.map((mail) => mail.id));
      return {
        ...detail, messages: [...older.messages.filter((mail) => !known.has(mail.id)), ...detail.messages],
        moments: mergeMoments(detail.moments, older.moments), olderCursor: older.olderCursor,
      };
    } catch {
      return detail;
    }
  }

  private show(detail: ChatDetail, focus: number | null, cached = false): void {
    this.edits++;
    this.lastJson = cached ? '' : JSON.stringify(detail);
    this.excerpts.set([]);
    if (!cached && focus === null) void this.stored.save(detail);
    this.now.set(Date.now());
    this.detail.set(detail);
    /* The same chat read in again (to reach back to another mail): what was read before keeps its object and its body. */
    const known = new Map(this.mails().map((mail) => [mail.id, mail]));
    this.mails.set(detail.messages.map((mail) => mergeMail(known.get(mail.id), mail)));
    this.moments.set(detail.moments);
    this.olderCursor.set(detail.olderCursor);
    this.olderFailed.set(false);
    const unread = detail.messages.filter((mail) => mail.unread && mail.direction === 'IN');
    /* The marker only when something older stands above it: one unread mail alone needs no line. */
    const first = unread[0];
    const marker = !!first && (first !== detail.messages[0] || !!detail.olderCursor);
    this.firstUnread.set(marker ? first.id : null);
    this.unreadCount.set(marker ? Math.max(unread.length, detail.chat.unread) : 0);
    this.goal = focus !== null && detail.messages.some((mail) => mail.id === focus) ? focus : null;
    if (this.goal !== null) this.flash(this.goal);
    this.positioned = false;
    this.placeAfterRender = true;
    if (detail.outbox) this.outbox.adopt(detail.chat.key, detail.outbox);
    this.outbox.seen(detail.chat.key, this.mails());
    this.cache.put(detail.chat.key, detail, this.mails());
    this.changed.emit(detail.chat);
    if (detail.chat.unread > 0) void this.markRead();
    if (this.arriving === detail.chat.key) this.ui.toast(detail.chat.party ? `Gekoppeld aan ${detail.chat.name}` : 'Ontkoppeld');
    this.arriving = null;
  }

  /**
   * Reads the newest page again without clearing the screen. The host asks after every change on the server, also
   * changes that are not this chat's, so this redraws only when the answer differs (with `fast` the stamp gets a 204),
   * keeps the mails that did not change as the objects they were, leaves the older pages alone and leaves a round
   * that failed to the next one.
   */
  async refresh(): Promise<void> {
    const shown = this.detail();
    if (!shown || this.loading() || this.movingTo) return;
    if (this.refreshing) { this.refreshAgain = true; return; }
    const version = this.version;
    const edits = this.edits;
    this.refreshing = true;
    try {
      let detail: ChatDetail | null = null;
      let same = false;
      try {
        const fast = this.store.can('fast');
        const answer = fast
          ? await this.api.detail(shown.chat.key, { ...RECENT_MAIL, stamp: this.stamp ?? '' })
          : await this.api.detail(shown.chat.key);
        if (answer === null) same = true;
        else if (answer.chat.key === shown.chat.key) detail = tidy(answer);
        else return;
      } catch (failure: unknown) {
        /* A relation that is gone answers 404: its chat follows its mail below, or closes. */
        if ((failure as { status?: number } | null)?.status !== 404) throw failure;
      }
      if (version !== this.version || this.destroyed) return;
      if (same) return;
      if (edits !== this.edits) { this.refreshAgain = true; return; }
      if (!detail || this.left(detail)) {
        this.cache.drop(shown.chat.key);
        void this.stored.remove(shown.chat.key);
        if (await this.followMail(shown.chat.key, version)) return;
        if (!detail) {
          this.ui.toast('Deze chat bestaat niet meer.', 'err');
          this.closed.emit();
          return;
        }
      }
      this.stamp = detail.stamp ?? null;
      this.merge(detail);
      for (const mail of this.mails()) if (!mail.bodyLoaded) this.attempts.delete(mail.id);
      this.bodiesFailed = 0;
      this.bodiesAgain();
    } catch { /* the list's own refresh reports a lost connection; this one stays quiet */ } finally {
      this.refreshing = false;
      if (this.refreshAgain && !this.destroyed) {
        this.refreshAgain = false;
        void this.refresh();
      }
    }
  }

  /** Takes a fresh newest page into what is shown. */
  private merge(detail: ChatDetail): void {
    const json = JSON.stringify(detail);
    if (json === this.lastJson) return;
    this.lastJson = json;
    void this.stored.save(detail);
    const shown = this.detail();
    const before = this.mails();
    const known = new Map(before.map((mail) => [mail.id, mail]));
    const page = detail.messages.map((mail) => mergeMail(known.get(mail.id), mail));
    const inPage = new Set(page.map((mail) => mail.id));
    const first = before.findIndex((mail) => inPage.has(mail.id));
    const fresh = page.filter((mail) => !known.has(mail.id));
    /* Not pinned: a mail that comes in below the reader is counted on the jump button; pinned, the layout keeps the end in sight by itself. */
    const pinned = this.scroller?.pinned() ?? true;
    const next = first >= 0 ? [...before.slice(0, first), ...page] : page;
    if (next.length !== before.length || next.some((mail, at) => mail !== before[at])) this.mails.set(next);
    if (first < 0) this.olderCursor.set(detail.olderCursor);
    this.moments.set(first >= 0 ? mergeMoments(this.moments(), detail.moments) : detail.moments);
    this.now.set(Date.now());
    this.detail.set(detail);
    if (detail.outbox) this.outbox.adopt(detail.chat.key, detail.outbox);
    this.outbox.seen(detail.chat.key, this.mails());
    this.cache.put(detail.chat.key, detail, this.mails());
    if (!shown || JSON.stringify(shown.chat) !== JSON.stringify(detail.chat)) this.changed.emit(detail.chat);
    if (fresh.length) {
      const incoming = fresh.filter((mail) => mail.direction === 'IN');
      const sent = this.sentKeys();
      this.arrive(fresh.map((mail) => {
        const client = mail.clientId ?? sent.get(mail.id) ?? null;
        return client ? 'c' + client : 'x' + mail.id;
      }));
      if (incoming.length) {
        const writer = incoming.at(-1)!;
        this.live.set(`Nieuw bericht van ${firstName(writer.from.name) || writer.from.name || writer.from.email}`);
        if (!pinned) this.unseen.update((count) => count + incoming.length);
      }
      if (detail.chat.unread > 0 && !this.keepUnread) void this.markRead();
    }
    this.pumpTranslations();
  }

  /** The page before the oldest mail shown; the reversed box keeps the reader's place by itself. */
  async loadOlder(): Promise<void> {
    const cursor = this.olderCursor();
    const shown = this.detail();
    if (!cursor || !shown || this.loadingOlder || !this.positioned || this.loading() || this.onlyThread()) return;
    const version = this.version;
    const token = ++this.olderToken;
    let dropped = false;
    this.loadingOlder = true;
    clearTimeout(this.olderTimer);
    this.olderTimer = setTimeout(() => { if (this.loadingOlder) this.olderSlow.set(true); }, OLDER_MARK_MS);
    try {
      const fast = this.store.can('fast');
      const page = tidy(await this.api.detail(shown.chat.key, fast ? { before: cursor, bodies: 40, html: false, files: true } : { before: cursor }));
      if (version !== this.version || this.destroyed) {
        dropped = true;
        return;
      }
      const known = new Set(this.mails().map((mail) => mail.id));
      const older = page.messages.filter((mail) => !known.has(mail.id));
      this.mails.update((mails) => [...older, ...mails]);
      this.moments.set(mergeMoments(this.moments(), page.moments));
      /* A page that brings nothing new must not be asked for again and again. */
      this.olderCursor.set(older.length || page.olderCursor !== cursor ? page.olderCursor : null);
      this.olderFailed.set(false);
      afterNextRender(() => {
        /* Still near the top (a page of short mails): the next page follows at once. */
        if (this.scroller?.nearTop(1200)) void this.loadOlder();
      }, { injector: this.injector });
    } catch {
      if (version === this.version) this.olderFailed.set(true);
      else dropped = true;
    } finally {
      if (token === this.olderToken) {
        this.loadingOlder = false;
        clearTimeout(this.olderTimer);
        this.olderSlow.set(false);
        if (dropped) setTimeout(() => { if (!this.destroyed && this.scroller?.nearTop(600)) void this.loadOlder(); });
      }
    }
  }

  retryOlder(): void {
    this.olderFailed.set(false);
    void this.loadOlder();
  }

  /* ------------------------------------------------------------ after every drawing */

  /**
   * The thread was drawn: the bar the scroller measures (the writing row, or what stands in its place), the observer
   * of what is near (bodies, pictures, older mails), the clamps of the bubbles near the view, and where the chat opens.
   */
  private rendered(): void {
    if (this.destroyed || !this.scroller) return;
    const pane = this.paneRef().nativeElement;
    const bar = pane.querySelector(':scope > app-chat-composer.is-sheet .ws__ground') ?? pane.querySelector(':scope > app-chat-composer.mc')
      ?? pane.querySelector(':scope > .mt-foot');
    this.scroller.setBar(bar);
    this.scroller.invalidate();
    this.watch();
    this.measure();
    if (this.placeAfterRender && this.detail()) {
      this.placeAfterRender = false;
      this.place();
    }
  }

  /**
   * Where the chat opens (4.5): a search hit or an old link, else an unread marker that is not in sight at the bottom
   * (one third down), else the end (a chat that is re-used for another one keeps no old place).
   */
  private place(): void {
    const scroller = this.scroller;
    if (!scroller) return;
    const thread = this.threadRef().nativeElement;
    const goal = this.goal !== null ? thread.querySelector(`[data-mail="${this.goal}"]`) : null;
    if (goal) {
      const room = this.boxRef().nativeElement.clientHeight * 0.6;
      scroller.reveal(goal, goal.getBoundingClientRect().height > room ? 'start' : 'center');
    } else {
      scroller.toNewest();
      const marker = thread.querySelector('.mt-unread');
      if (marker && !scroller.inSight(marker)) scroller.reveal(marker, 'third');
    }
    this.goal = null;
    this.positioned = true;
    if (this.swapIn) {
      this.swapIn = false;
      thread.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'linear' });
    }
    /* A page that does not fill the view: the observer may have spoken before the view stood. */
    if (scroller.nearTop(1200)) void this.loadOlder();
  }

  /** A mail that is already read in (the next search hit in the same chat): revealed and flashed. */
  private goTo(id: number): void {
    const bubble = this.threadRef().nativeElement.querySelector(`[data-mail="${id}"]`);
    if (bubble) this.scroller?.reveal(bubble, bubble.getBoundingClientRect().height > this.boxRef().nativeElement.clientHeight * 0.6 ? 'start' : 'center');
    this.flash(id);
  }

  /** The ring of a mail that was gone to: accentSoft over the bubble, fading out. */
  private flash(id: number): void {
    this.marked.set(id);
    clearTimeout(this.markTimer);
    this.markTimer = setTimeout(() => this.marked.set(null), MARKED_MS);
  }

  /** Keys that just came enter with the flourish (the class goes again after it ran). */
  private arrive(keys: string[]): void {
    if (!keys.length) return;
    this.arrived.update((set) => new Set([...set, ...keys]));
    setTimeout(() => this.arrived.update((set) => {
      const next = new Set(set);
      for (const key of keys) next.delete(key);
      return next;
    }), ARRIVED_MS);
  }

  /**
   * Watches what is drawn: the bubbles near the view (bodies, pictures, clamps), a send on its way and the earlier mails
   * (their clamp) and the line that asks for older mails.
   */
  private watch(): void {
    if (this.destroyed) return;
    if (!this.near && typeof IntersectionObserver !== 'undefined') {
      this.near = new IntersectionObserver((entries) => this.sighted(entries), { root: this.boxRef().nativeElement, rootMargin: NEAR_MARGIN });
    }
    for (const element of Array.from(this.threadRef().nativeElement.querySelectorAll<HTMLElement>('[data-mail], .mb.is-pending[data-k], .mb--earlier[data-k], .mt-older'))) {
      if (this.watched.has(element)) continue;
      this.watched.add(element);
      if (this.near) {
        this.near.observe(element);
        continue;
      }
      if (element.dataset['mail']) this.nearNow.add(Number(element.dataset['mail']));
      if (element.dataset['k']) this.nearKeys.add(element.dataset['k']);
    }
    if (!this.near) {
      this.pumpBodies();
      this.pumpTranslations();
    }
  }

  private sighted(entries: IntersectionObserverEntry[]): void {
    let older = false;
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      if (element.classList.contains('mt-older')) {
        older = entry.isIntersecting;
        continue;
      }
      const key = element.dataset['k'];
      if (key && entry.isIntersecting) this.nearKeys.add(key);
      else if (key) this.nearKeys.delete(key);
      const id = Number(element.dataset['mail']);
      if (!id) continue;
      if (entry.isIntersecting) this.nearNow.add(id);
      else this.nearNow.delete(id);
    }
    if (older) void this.loadOlder();
    this.measure();
    this.pumpBodies();
    this.pumpTranslations();
    this.pumpPhotos();
  }

  /**
   * Whether a bubble near the view is cut by its clamp (16 lines on a desk, 12 on touch, an earlier mail 6): measured
   * once per text and width, in the observer's batch, after a drawing or when the column's width changed; never on scroll.
   */
  private measure(): void {
    const thread = this.threadRef().nativeElement;
    let changed: Set<string> | null = null;
    let grown: Set<string> | null = null;
    for (const key of this.nearKeys) {
      const text = thread.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"] > .mb__box :is(.mb__text, .mb__card-line)`);
      if (!text) continue;
      const record = `${text.textContent?.length ?? 0}@${text.clientWidth}`;
      if (this.measured.get(key) === record) continue;
      this.measured.set(key, record);
      /* Measured under the clamp: a bubble drawn whole for its sign-off takes the clamp back while it is measured. */
      const bubble = text.closest('.mb');
      const wasWhole = !!bubble?.classList.contains('is-whole');
      if (wasWhole) bubble!.classList.remove('is-whole');
      const over = text.scrollHeight > text.clientHeight + 1;
      const whole = over && onlySignOffBeyond(text);
      if (wasWhole) bubble!.classList.add('is-whole');
      const cut = over && !whole;
      if (cut !== this.clamped().has(key)) {
        changed ??= new Set(this.clamped());
        if (cut) changed.add(key);
        else changed.delete(key);
      }
      if (whole !== this.whole().has(key)) {
        grown ??= new Set(this.whole());
        if (whole) grown.add(key);
        else grown.delete(key);
      }
    }
    if (changed) this.clamped.set(changed);
    if (grown) this.whole.set(grown);
  }

  /* ------------------------------------------------------------ bodies on demand */

  /**
   * Asks the bodies of the mails near the view that have none yet: the lowest first, at most eight mails of at most
   * six conversations a call, one call at a time. A mail the server answered as not readable is asked once more, then
   * left with its first words. A call that got no answer counts for no mail: asked again a little later.
   */
  private pumpBodies(): void {
    if (this.fetching !== null || this.destroyed || Date.now() < this.bodiesWait) return;
    const want: number[] = [];
    const threads = new Set<number>();
    const mails = this.mails();
    for (let at = mails.length - 1; at >= 0 && want.length < 8; at--) {
      const mail = mails[at];
      if (mail.bodyLoaded || !this.nearNow.has(mail.id) || (this.attempts.get(mail.id) ?? 0) >= 2) continue;
      if (!threads.has(mail.threadId) && threads.size >= 6) continue;
      threads.add(mail.threadId);
      want.push(mail.id);
    }
    if (!want.length) return;
    const chat = this.chat;
    this.fetching = chat;
    let answered = false;
    const fast = this.store.can('fast');
    this.api.bodies(want, fast ? { html: false } : {}).then(
      (answer) => {
        if (chat !== this.chat || this.destroyed) return;
        answered = true;
        this.bodiesFailed = 0;
        this.bodiesRead(want, answer.items);
      },
      () => {
        if (chat !== this.chat || this.destroyed) return;
        const wait = Math.min(30_000, 1_500 * 2 ** this.bodiesFailed++);
        this.bodiesWait = Date.now() + wait;
        clearTimeout(this.bodiesRetry);
        this.bodiesRetry = setTimeout(() => this.bodiesAgain(), wait);
      },
    ).finally(() => {
      if (this.fetching === chat) this.fetching = null;
      if (answered && chat === this.chat) this.pumpBodies();
    });
  }

  private bodiesAgain(): void {
    clearTimeout(this.bodiesRetry);
    this.bodiesWait = 0;
    if (!this.destroyed) this.pumpBodies();
  }

  private readonly onOnline = (): void => {
    if (!this.detail() && this.error() && !this.loading()) void this.load();
    else this.bodiesAgain();
  };

  /** The bodies arrived: each shell is replaced once by the whole mail (the scroller keeps the reader's place). */
  private bodiesRead(asked: number[], items: ChatMessage[]): void {
    const whole = new Map(items.map((mail) => [mail.id, mail]));
    for (const id of asked) if (!whole.get(id)?.bodyLoaded) this.attempts.set(id, (this.attempts.get(id) ?? 0) + 1);
    this.mails.update((mails) => mails.map((mail) => {
      const read = whole.get(mail.id);
      if (mail.bodyLoaded || !asked.includes(mail.id)) return mail;
      if (read?.bodyLoaded) return read;
      return (this.attempts.get(mail.id) ?? 0) >= 2 ? { ...(read ?? mail), bodyLoaded: true, bodyReady: false } : mail;
    }));
    this.pumpTranslations();
    this.pumpPhotos();
  }

  /** The pictures of the bubbles near the view: thumbnails (MailMedia), three reads at a time. */
  private pumpPhotos(): void {
    for (const mail of this.mails()) {
      if (!this.nearNow.has(mail.id)) continue;
      const pictures = (mail.attachments ?? []).filter((file) => this.media.pictured(file));
      const size = pictures.length === 1 ? 'm' : 's';
      for (const file of pictures.slice(0, 4)) {
        if (this.photoAsked.has(file.id)) continue;
        this.photoAsked.add(file.id);
        const chat = this.chat;
        void this.media.thumb(file, size).then((url) => {
          if (url && chat === this.chat && !this.destroyed) this.photoUrls.update((urls) => ({ ...urls, [file.id]: url }));
        });
      }
    }
  }

  /* ------------------------------------------------------------ read, star, Afgehandeld, reminder, owner */

  private async markRead(): Promise<void> {
    const key = this.detail()?.chat.key;
    if (!key) return;
    const version = this.version;
    try {
      const row = await this.api.setRead(key, true);
      if (version !== this.version || this.destroyed) return;
      this.mails.update((mails) => (mails.some((mail) => mail.unread) ? mails.map((mail) => (mail.unread ? { ...mail, unread: false } : mail)) : mails));
      this.patch(row);
    } catch { /* reading still works; the row stays bold until the next refresh */ }
  }

  /** Takes a changed row into the open chat and tells the list. */
  private patch(row: ChatRow): void {
    if (this.destroyed) {
      /* The chat was left meanwhile (Afgehandeld on one pane, then "Ongedaan maken"): the list reads itself again. */
      this.store.changes.update((count) => count + 1);
      void this.store.poll();
      return;
    }
    this.edits++;
    const current = this.detail();
    if (current && current.chat.key === row.key) this.detail.set({ ...current, chat: row });
    this.changed.emit(row);
  }

  /** One action on the whole chat; a failure says so and changes nothing. */
  private async act(action: (key: ChatKey) => Promise<ChatRow>, problem: string): Promise<boolean> {
    const key = this.detail()?.chat.key;
    if (!key) return false;
    try {
      this.patch(await action(key));
      return true;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, problem), 'err');
      return false;
    }
  }

  /**
   * Handling adds a shared mark without navigating. Undo also restores the previous conversation states.
   */
  async archive(): Promise<void> {
    const detail = this.detail();
    if (!detail || this.busy() || detail.chat.archived) return;
    const key = detail.chat.key;
    this.busy.set(true);
    try {
      /* The mark covers what the chat showed from them: its row's newest incoming mail or the newest incoming mail on
         screen, whichever is later (never our own reply). */
      const answer = await this.api.setArchived(key, true, { seenAt: seenAt(detail.chat, this.mails()) });
      this.patch(answer.chat);
      if (!answer.chat.archived) {
        this.ui.toast('Er is nieuwe mail. De chat blijft open.');
        return;
      }
      this.undoBar.show({ handledKey: key, text: `Afgehandeld · ${shortName(detail.chat.name)}`, undo: () => void this.unarchive(key, answer) });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Afhandelen is niet gelukt.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  private async unarchive(key: ChatKey, restore?: ChatArchived): Promise<void> {
    if (!restore && this.undoBar.undoHandled(key)) return;
    try {
      this.patch((await this.api.setArchived(key, false, { restore })).chat);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Terugzetten is niet gelukt.'), 'err');
      if (!this.destroyed && this.detail()?.chat.key === key) void this.refresh();
      void this.store.poll();
    }
  }

  private async setRead(read: boolean): Promise<void> {
    if (await this.act((key) => this.api.setRead(key, read), 'Markeren is niet gelukt.')) this.keepUnread = !read;
  }

  /* ------------------------------------------------------------ the "…" */

  /** The header's "…": the mail app's menu at its button (one level of submenus). */
  async openMenu(anchor: Element): Promise<void> {
    if (!this.detail()) return;
    await this.chooseMore({ items: this.moreItems(), anchor, title: this.row()?.name || 'Chat', align: 'end',
      navigation: this.layout.duo() });
  }

  /** The chat's menus (the "…", a parent's choices, a bubble's) close with it: a pick never reaches a chat that is gone. */
  private readonly ownMenus = new WeakSet<MailMenuRequest>();

  private async chooseMore(request: MailMenuRequest): Promise<void> {
    const chat = this.chat;
    this.ownMenus.add(request);
    const id = await this.overlay.menu(request);
    if (!id || this.destroyed || chat !== this.chat) return;
    this.pickMore(id);
  }

  /** Prefer an explicit topic filter over an unrelated draft in the same relationship. */
  private activeTopic(): number | null {
    return this.onlyThread()?.id ?? this.answerThread();
  }

  /** "Claude" in the chat's "…" and a mail's: the panel, no submenu (ai-ontwerp 5.4). */
  private claudeItem(): MailMenuItem | null {
    return this.aiAvailable() && this.detail()?.chat.kind === 'CONVERSATION' ? { id: 'claude', label: 'Claude', iconName: 'sparkle' } : null;
  }

  /** The sparkle in the header (desk): opens or closes the panel. */
  openAssistant(anchor: Element): void {
    this.claude.toggle(anchor);
  }

  /** Claude about one mail: its conversation becomes the writer's (unless the writer holds text for another). */
  private claudeOn(mail: ChatMessage, opener: Element | null): void {
    const bar = this.composer();
    if (bar && bar.targetSubject()?.threadId !== mail.threadId && !bar.body().trim() && bar.subjects().some((entry) => entry.threadId === mail.threadId)) {
      bar.pickTarget(String(mail.threadId));
    }
    this.claude.show(opener);
  }

  /**
   * The rows under the mails of theirs (ai-ontwerp 5.3, 5.4). Under the newest one, when we have not answered it: the
   * step, then the pills (at most two together) and the sparkle. Under older ones only a step for a bill, TICA or a price.
   * Steps need no AI: without it they stand alone.
   */
  readonly claudeRows = computed(() => {
    const rows = new Map<number, { step: MailStep | null; pill: ClaudePill | null; pills: ClaudePill[]; sparkle: boolean }>();
    const detail = this.detail();
    if (!detail || detail.chat.kind === 'INTERNAL') return rows;
    const cues = this.suggestions();
    const ai = this.aiAvailable() && detail.canSend;
    const last = itemsOf(this.days()).at(-1);
    const newest = last && last.kind === 'mail' && last.side === 'theirs' && last.card !== 'notice' ? last.mail : null;
    for (const mail of this.threadPage()?.mails ?? this.mails()) {
      if (mail.direction !== 'IN') continue;
      const step = stepOf(mail, cues.get(mail.id) ?? null, mail === newest);
      const pill = step && { id: step.kind, label: step.label, icon: step.icon };
      if (mail !== newest || !ai) {
        if (step) rows.set(mail.id, { step, pill, pills: [], sparkle: false });
        continue;
      }
      const pills: ClaudePill[] = [];
      if (this.globeOf(mail) === 'off') pills.push({ id: 'TRANSLATE', label: 'Vertalen', icon: 'globe' });
      pills.push({ id: 'REPLY', label: 'Antwoord', icon: 'reply' });
      rows.set(mail.id, { step, pill, pills: pills.slice(0, step ? 1 : 2), sparkle: true });
    }
    return rows;
  });

  /** A press in the row under a mail: the step, Antwoord in the panel at once, Vertalen in the bubble, the sparkle opens the panel. */
  claudePicked(id: string, from: HTMLElement, mail: ChatMessage): void {
    if (id === 'step') {
      const step = this.claudeRows().get(mail.id)?.step;
      if (step) this.takeStep(step, mail, from);
    } else if (id === 'TRANSLATE') this.flipDutch(mail, from.closest('.mb') ?? null);
    else if (id === 'REPLY') {
      const bar = this.composer();
      if (bar && bar.targetSubject()?.threadId !== mail.threadId && !bar.body().trim()) bar.pickTarget(String(mail.threadId));
      /* The answer is to this mail, also while the field holds text for another subject. */
      this.claude.act('REPLY', from, mail.threadId);
    } else this.claude.toggle(from);
  }

  /**
   * A step (5.3): Offerte maken opens the ERP's "Offerte uit tekst" with this mail (B6: its id only, the ERP reads the
   * text and the customer with his own rights); the others open their card in the panel. A bill's card shows the mail
   * of that bill with the PDF (a reminder without one opens the invoice's own mail).
   */
  private takeStep(step: MailStep, mail: ChatMessage, from: HTMLElement): void {
    if (step.kind === 'quote') {
      void this.router.navigate(['/sales'], { queryParams: { nieuw: 'tekst', mail: mail.id } });
      return;
    }
    const pdf = (entry: ChatMessage): boolean => (entry.attachments ?? []).some((file) => !file.inline && /\.pdf$/i.test(file.fileName));
    const bill = step.bill;
    const kin = bill ? this.mails().filter((entry) => entry.bill?.messageId === bill.messageId).reverse() : [];
    const own = [mail, ...kin].find(pdf) ?? kin[0] ?? mail;
    this.claude.card({ kind: step.kind, mail: own, step }, from);
  }

  /** The newest mail of the subject the panel names (theirs first): what Inplannen reads. */
  private topicMail(): ChatMessage | undefined {
    const threadId = this.activeTopic();
    if (threadId === null) return undefined;
    const mails = this.mails().filter((mail) => mail.threadId === threadId);
    return [...mails].reverse().find((mail) => mail.direction === 'IN') ?? mails.at(-1);
  }

  /** What the panel reads of this chat (ClaudeDesk's host); one per chat key. */
  private claudeHostOf(key: ChatKey): ClaudeHost {
    const party = computed(() => this.detail()?.chat.party ?? null);
    return {
      id: key, chatKey: key, ai: this.aiAvailable,
      context: computed(() => {
        const detail = this.detail();
        const threadId = this.activeTopic();
        const subject = detail?.subjects.find((entry) => entry.threadId === threadId)?.subject ?? detail?.subjects[0]?.subject ?? '';
        const theirs = [...this.mails()].reverse().find((mail) => mail.direction === 'IN' && (threadId === null || mail.threadId === threadId));
        const who = theirs?.from.name?.trim() || detail?.chat.name || '';
        return [who, bareSubject(subject)].filter(Boolean).join(' · ');
      }),
      threadId: computed(() => this.activeTopic()),
      relation: computed(() => { const owner = party(); return owner ? { type: owner.type, id: owner.id } : null; }),
      newest: computed(() => this.mails().at(-1)?.id ?? null),
      writer: computed(() => this.composer() ?? null),
      canNote: this.canNote,
      canPlan: computed(() => this.canNote() && !!this.detail()?.messages.length),
      note: (text) => { if (this.canNote()) this.noteSheet.set({ note: null, body: text }); },
      task: (text) => { const threadId = this.activeTopic(); if (threadId !== null) this.addTask(undefined, { threadId, summary: text }); },
      plan: () => this.planMail(this.topicMail()),
      openFile: (file) => void this.download(file),
    };
  }

  /**
   * Where a parent row's choices open when a host sends the parent's id (a host that draws no submenus): at the header's
   * "…". Inside the native app that button is the native bar's and the web's has no box (release B1): then at the chat's
   * right edge, just under what lies over the conversation's top (the top inset, the web's header where it shows, the
   * quiet line), the scroller's own top padding: never under the native bar.
   */
  private moreAnchor(): Element | { x: number; y: number } {
    const button = this.host.nativeElement.querySelector('.mt-head__more');
    if (button?.getClientRects().length) return button;
    const pane = this.paneRef().nativeElement.getBoundingClientRect();
    const top = parseFloat(getComputedStyle(this.boxRef().nativeElement).paddingTop) || 0;
    return { x: pane.right - 8, y: pane.top + top };
  }

  /**
   * Zoek in chat (4.15) needs `fast` and the web's header, its place: inside the native app on one pane that header is
   * the native bar (the web's is not drawn), so the search is not offered there (release B1).
   */
  readonly handled = computed(() => {
    const row = this.row();
    return row ? handledMark(row) : null;
  });
  readonly findable = computed(() => this.store.can('fast') && !(this.layout.hosted && this.onePane()));

  private senderActions(): MailMenuItem[] {
    const detail = this.detail();
    if (!detail?.subjects.length || detail.chat.kind === 'INTERNAL') return [];
    const actions: MailMenuItem[] = [];
    if (detail.chat.counterpartEmail?.trim()) actions.push({ id: 'hideSender', label: 'Afzender verbergen', iconName: 'person' });
    if (this.store.can('bulk')) actions.push({ id: 'spam', label: 'Chat als spam markeren…', iconName: 'alert', danger: true, disabled: this.busy() });
    return actions;
  }

  /** Spell out what the checkmark does. Gmail actions always target the whole chat. */
  private readonly install = inject(AppInstall);
  private liveThread(): number | null {
    if (this.layout.hosted || this.install.platform() !== 'ios' || environment.environmentLabel != null) return null;
    const topic = this.activeTopic();
    return topic && Number.isSafeInteger(topic) && topic > 0 ? topic : null;
  }

  moreItems(): MailMenuItem[] {
    const detail = this.detail();
    if (!detail) return [];
    const chat = detail.chat;
    const duo = this.layout.duo();
    // In a short landscape window the strip hides Files. Only omit actions that are reachable.
    const filesInStrip = this.layout.foldedRail()
      && !!this.host.nativeElement.closest('app-mail-frame')?.querySelector('.ml-si--files')?.getClientRects().length;
    const shortcuts: MailMenuItem[] = [
      ...(this.findable() && !this.desktop.active() && !this.layout.duo() && detail.subjects.length ? [{ id: 'find', label: 'Zoek in chat', iconName: 'search' }] : []),
      ...(this.canBrowseFiles() && !this.desktop.active() && !filesInStrip ? [{ id: 'files', label: 'Bijlagen in chat', iconName: 'clip' }] : []),
    ];
    // The short folded rail can hide its file shortcut. Retain the fallback below the sender actions.
    const folded = this.layout.foldedRail();
    const items: MailMenuItem[] = folded ? [] : [...shortcuts];
    if (this.liveThread()) items.unshift({ id: 'mail-live', label: 'Open in Mail · Live', iconName: 'mail' });
    const assistant = this.claudeItem();
    if (assistant) items.push(assistant);
    if (!this.layout.hosted && !this.layout.duo()) items.push(chat.archived
      ? { id: 'restore', label: 'Markering weghalen', iconName: 'restore', disabled: this.busy(), divider: !!items.length }
      : { id: 'archive', label: 'Chat afhandelen', iconName: 'check', disabled: this.busy(), divider: !!items.length });
    items.push(chat.unread > 0 ? { id: 'read', label: 'Markeer als gelezen', iconName: 'mail' }
      : { id: 'unread', label: 'Markeer als ongelezen', iconName: 'mail' });
    const sender = this.senderActions();
    if (!duo && sender.length) items.push({ ...sender[0], divider: true }, ...sender.slice(1));
    if (this.nextName() && !this.desktop.active()) {
      items.push({id:'next-unread',label:'Volgende ongelezen chat',iconName:'next-unread',disabled:this.busy()});
    }
    if (canCategorize(chat)) items.push(this.categories.menu([chat.key]));
    items.push({ id: 'star', label: chat.starred ? 'Ster verwijderen' : 'Ster toevoegen', iconName: chat.starred ? 'star-fill' : 'star', divider: !duo && !!sender.length });
    if (detail.subjects.length) {
      items.push({
        id: 'remind', label: 'Herinner mij', hint: chat.reminderOn ? dayWords(chat.reminderOn, todayIso(this.now())) : undefined, iconName: 'recent',
        children: this.remindItems().map((item) => ({ ...item, id: `remind:${item.id}` })),
      });
    }
    const work: MailMenuItem[] = [];
    if (this.canNote() && this.detail()?.messages.length) work.push({id:'agenda',label:'In agenda plannen',iconName:'calendar'});
    if (this.canNote()) work.push({ id: 'note', label: 'Notitie toevoegen', iconName: 'note' }, { id: 'task', label: 'Taak maken', iconName: 'task' });
    if (duo && work.length > 1) {
      items.push({ id: 'follow-up', label: 'Opvolgen', iconName: 'calendar', children: work.splice(0) });
    }
    if (this.aiAvailable() && chat.kind === 'CONVERSATION' && (this.theirLanguage() !== 'nl' || detail.autoTranslate || this.showDutch())) {
      work.push({
        id: 'translate', label: 'Vertalen', iconName: 'globe', children: [
          { id: 'translate:now', label: this.showDutch() ? 'Origineel tonen' : 'Nu vertalen', iconName: 'globe' },
          { id: 'translate:auto', label: 'Altijd vertalen', checked: detail.autoTranslate },
        ],
      });
    }
    const who: MailMenuItem[] = [];
    if (chat.counterpartEmail?.trim()) {
      const copy = { id: 'copyAddress', label: 'E-mailadres kopiëren', iconName: 'copy' };
      if (duo) sender.unshift(copy);
      else who.push(copy);
    }
    if (duo && sender.length) {
      who.push(sender.length === 1 ? sender[0] : { id: 'sender', label: 'Afzender', iconName: 'person', children: sender });
    }
    if (chat.party) {
      if (!this.layout.duo()) who.push({ id: 'card', label: 'Relatiekaart', iconName: 'customers' });
      who.push({
        id: 'koppeling', label: 'Koppeling', iconName: 'link', children: [
          { id: 'party', label: 'Gegevens bewerken', iconName: 'pencil' }, { id: 'link', label: 'Anders koppelen', iconName: 'link' },
          { id: 'unlink', label: 'Ontkoppelen', iconName: 'unlink' },
        ],
      });
    } else if (chat.kind === 'CONVERSATION' && !(duo && this.needsLink())) {
      who.push({ id: 'link', label: 'Koppelen', iconName: 'link' });
    }
    const staff = this.store.summary()?.staff ?? [];
    if (staff.length > 1) {
      const me = this.auth.user()?.username ?? null;
      const owner = staff.find((person) => person.username === chat.assignee);
      who.push({
        id: 'assign', label: 'Toegewezen aan', hint: chat.assignee ? firstName(owner?.displayName ?? chat.assigneeName ?? chat.assignee) || chat.assignee : 'Niemand',
        iconName: 'tag', children: [
          ...staff.map((person) => ({ id: `assign:${person.username}`, label: person.username === me ? 'Mij' : person.displayName, checked: chat.assignee === person.username })),
          { id: 'assign:', label: 'Niemand', checked: !chat.assignee },
        ],
      });
    }
    for (const group of [folded ? shortcuts : [], work, who]) if (group.length) items.push({ ...group[0], divider: true }, ...group.slice(1));
    return items;
  }

  /**
   * One row of the "…" or of the host's bar: every id moreItems() gives, its children's ids, and 'archive' and
   * 'restore'. A parent's id (a host that draws no submenus sends it) opens its children as a menu of their own.
   */
  pickMore(id: string): void {
    if (id === 'mail-live') {
      const thread = this.liveThread();
      if (thread) window.location.assign('enrosed-mail://thread/' + thread);
      return;
    }
    if (id === 'find') { this.openFind(); return; }
    const detail = this.detail();
    if (!detail) return;
    const parent = this.moreItems().find((item) => item.id === id && !!item.children?.length);
    if (parent) {
      void this.chooseMore({ items: parent.children ?? [], anchor: this.moreAnchor(), title: parent.label, align: 'end', host: true });
      return;
    }
    if (id === 'archive') void this.archive();
    else if (id === 'spam' && this.store.can('bulk') && !this.busy()) this.spam.emit(detail.chat.key);
    else if (id === 'next-unread' && this.nextName() && !this.busy()) this.advance.emit();
    else if (id.startsWith('category:')) void this.categories.assign([detail.chat.key],id);
    else if (id === 'hideSender' && detail.chat.counterpartEmail) this.hideSender.emit(detail.chat);
    else if (id === 'copyAddress') void this.copyValue(detail.chat.counterpartEmail, 'E-mailadres');
    else if (id === 'files' && this.canBrowseFiles()) this.filesOpen.set(true);
    else if (id === 'restore') void this.unarchive(detail.chat.key);
    else if (id === 'unread' || id === 'read') void this.setRead(id === 'read');
    else if (id === 'star') void this.act((key) => this.api.setStarred(key, !detail.chat.starred), 'De ster kon niet worden gewijzigd.');
    else if (id.startsWith('remind:')) this.pickRemind(id.slice('remind:'.length));
    else if (id === 'translate:now') this.translateNow();
    else if (id === 'translate:auto' || id === 'auto') void this.setAutoTranslate(!detail.autoTranslate);
    else if (id === 'note') this.addNote();
    else if (id === 'agenda') this.planMail();
    else if (id === 'task') this.addTask();
    else if (id === 'claude') this.claude.show(this.host.nativeElement.querySelector('.mt-head__more'));
    else if (id === 'card') this.openCard();
    else if (id === 'party') void this.editParty();
    else if (id === 'link') this.linkOpen.set(true);
    else if (id === 'unlink') this.unlink();
    else if (id.startsWith('assign:')) void this.act((key) => this.api.assign(key, id.slice('assign:'.length) || null), 'Toewijzen is niet gelukt.');
  }

  /** "Herinner mij": the days the chat can come back as "te beantwoorden", on working days. */
  remindItems(): MailMenuItem[] {
    const today = todayIso(this.now());
    const on = this.detail()?.chat.reminderOn ?? null;
    const items: MailMenuItem[] = REMIND_DAYS.map((choice) => {
      const date = workday(shiftDay(today, choice.days));
      return { id: choice.id, label: choice.label, hint: dayWords(date, today), checked: on === date };
    });
    if (on) items.push({ id: 'none', label: 'Geen herinnering', iconName: 'close', divider: true });
    return items;
  }

  /**
   * A day of "Herinner mij" (its own id, or the "…"'s 'remind:' one), or 'none'. Taking a reminder away brings the chat
   * back to "Te beantwoorden" on a server with `fast` (decision 14).
   */
  pickRemind(id: string): void {
    if (id.startsWith('remind:')) id = id.slice('remind:'.length);
    const today = todayIso(this.now());
    const choice = REMIND_DAYS.find((entry) => entry.id === id);
    const date = choice ? workday(shiftDay(today, choice.days)) : null;
    if (!choice && id !== 'none') return;
    const reopen = date === null && this.store.can('fast');
    void this.act((key) => this.api.setReminder(key, date, reopen ? { reopen: true } : {}), 'De herinnering kon niet worden gezet.')
      .then((done) => { if (done && date) this.ui.toast(`Herinnering ${dayWords(date, today)}`); });
  }

  /* ------------------------------------------------------------ words */

  /**
   * The header's second line (and the host's subtitle): Afgehandeld or the reminder day first, then who it is: for a
   * relation the firm or the person and the kind ("Bloemen De Backer · klant"); for an address nobody linked only the
   * address, as WhatsApp shows the number of someone unknown (the quiet line under the header says "Onbekend adres").
   */
  whoLine(row: ChatRow): string {
    const parts: string[] = [];
    const mark = this.layout.hosted && handledMark(row);
    if (mark) parts.push(mark.description);
    else if (!row.archived && row.reminderOn) parts.push(`Herinnering ${dayWords(row.reminderOn, todayIso(this.now()))}`);
    if (row.party) {
      const firm = row.party.name && row.party.name !== row.name ? row.party.name : null;
      const person = row.counterpartName && row.counterpartName !== row.name && row.counterpartName !== row.counterpartEmail ? row.counterpartName : null;
      const who = firm ?? person;
      if (who) parts.push(who);
      parts.push(KIND_WORD[row.party.type]);
    } else if (row.counterpartEmail && row.counterpartEmail !== row.name) {
      parts.push(row.counterpartEmail);
    }
    return parts.join(' · ');
  }

  reasonWords(hit: InboxSuggestion): string {
    const words: Record<InboxSuggestion['reason'], string> = {
      ADDRESS: 'zelfde adres', COMPANY: 'zelfde bedrijf', CONTACT: 'zelfde contactpersoon', NAME: 'zelfde naam', DOMAIN: 'domein lijkt op de naam',
      SIGNATURE: 'naam in de ondertekening',
    };
    return words[hit.reason];
  }

  bytes(size: number): string {
    return formatBytes(size);
  }

  /** A file name for a tile: cut in the middle so the extension stays. */
  cut(name: string): string {
    return middleCut(name, this.layout.foldedRail() || this.layout.hybridActions() ? 30 : 34);
  }

  /** A file name is a hint, never a link to a record or evidence of its status. */
  fileMeta(file: InboxAttachment): string {
    const dot = file.fileName.lastIndexOf('.');
    const type = dot > 0 ? file.fileName.slice(dot + 1, dot + 5).toUpperCase() : (file.mimeType.split('/')[1] ?? '').slice(0, 4).toUpperCase();
    const hint = this.isPdf(file) ? documentHint(file.fileName) : null;
    return [hint, type, formatBytes(file.sizeBytes)].filter(Boolean).join(' · ');
  }

  isPdf(file: InboxAttachment): boolean {
    return /pdf/i.test(file.mimeType) || /\.pdf$/i.test(file.fileName);
  }

  me(): string | null {
    return this.auth.user()?.username ?? null;
  }

  /** The conversation an answer goes into (the one chosen in the writing bar, else the chat's newest): Claude's summary, a note and a task hang on it. */
  answerThread(): number | null {
    return this.composer()?.targetSubject()?.threadId ?? this.detail()?.subjects[0]?.threadId ?? null;
  }

  /** Seconds left of a held send's undo window ("Ongedaan maken · 8 s"). */
  secondsLeft(entry: OutboxEntry): number {
    return Math.max(0, Math.ceil((entry.holdEndsAt - this.outbox.now()) / 1000));
  }

  /** A picture's box before it loads: its own shape between 3 : 4 and 16 : 9 (4 : 3 without a size). */
  ratio(file: InboxAttachment): string {
    const width = file.width ?? 0;
    const height = file.height ?? 0;
    const shape = width > 0 && height > 0 ? Math.min(16 / 9, Math.max(3 / 4, width / height)) : 4 / 3;
    return String(Math.round(shape * 1000) / 1000);
  }

  /* ------------------------------------------------------------ one mail in Dutch */

  private dutchState(mail: ChatMessage): DutchState {
    const local = this.translations()[mail.id];
    if (local) return local.busy ? 'busy' : local.text ? 'ready' : 'none';
    // A sent mail may already carry the writer's Dutch draft, even when its language is uncertain.
    if (mail.direction === 'OUT' && mail.translation) return 'ready';
    if (this.foreignMail(mail) === false) return 'none';
    if (mail.translation) return 'ready';
    if (!this.aiAvailable() || !mail.bodyLoaded || !mail.bodyReady) return 'none';
    return 'ask';
  }

  /** Read just this message in parallel, independently of the chat-wide language setting. */
  readAlong(mail: ChatMessage): void {
    this.scroller?.hold(this.bubbleOf(mail.id));
    this.paired.update(ids => new Set(ids).add(mail.id));
    this.translationErrors.update(errors => ({ ...errors, [mail.id]: '' }));
    if (this.dutchText(mail) || this.translations()[mail.id]?.busy) return;
    if (!this.aiAvailable()) {
      this.translationErrors.update(errors => ({ ...errors, [mail.id]: 'Vertalen is momenteel niet beschikbaar.' }));
      return;
    }
    void this.translate(mail, false);
  }

  showOriginal(mail: ChatMessage): void {
    this.scroller?.hold(this.bubbleOf(mail.id));
    const paired = new Set(this.paired());
    paired.delete(mail.id);
    this.paired.set(paired);
    const flipped = new Set(this.flipped());
    if (this.showDutch() && mail.direction === 'IN') flipped.add(mail.id);
    else flipped.delete(mail.id);
    this.flipped.set(flipped);
  }

  /** Only incoming mail follows the chat preference. Sent mail always starts with the text as sent. */
  dutchView(mail: ChatMessage): DutchView {
    if (this.paired().has(mail.id)) return NO_DUTCH;
    const flipped = this.flipped().has(mail.id);
    const automatic = mail.direction === 'IN' && this.showDutch();
    if (!automatic && !flipped && !(mail.direction === 'OUT' && mail.translation)) return NO_DUTCH;
    const state = this.dutchState(mail);
    if (state === 'none') return NO_DUTCH;
    const wantDutch = automatic !== flipped;
    if (!wantDutch) return state === 'ask' ? NO_DUTCH : { text: null, caption: 'original' };
    if (state === 'ask') return NO_DUTCH;
    const text = this.dutchText(mail);
    if (state === 'busy') return text ? { text, caption: 'busy' } : { text: null, caption: 'busy' };
    return text ? { text, caption: 'dutch' } : NO_DUTCH;
  }

  /** "Nu vertalen" for this chat (while the app stays open), or back to the originals. */
  private translateNow(): void {
    const key = this.detail()?.chat.key;
    if (!key) return;
    const shown = this.showDutch() ? 'original' : 'dutch';
    SHOWN_LANGUAGE.set(key, shown);
    this.shownLanguage.set(shown);
    this.flipped.set(new Set<number>());
    this.autoPaused = false;
    this.pumpTranslations();
  }

  /** The caption under a bubble, or the menu's Vertalen: its original, or its Dutch reading again (asked now when there is none yet). */
  flipDutch(mail: ChatMessage, element?: Element | null): void {
    if (this.paired().has(mail.id)) return this.showOriginal(mail);
    this.scroller?.hold(element ?? this.bubbleOf(mail.id));
    const flipped = new Set(this.flipped());
    const request = this.dutchState(mail) === 'ask';
    // A retry after a failed request should still reveal the translation.
    if (request) {
      if (mail.direction === 'IN' && this.showDutch()) flipped.delete(mail.id);
      else flipped.add(mail.id);
    } else if (!flipped.delete(mail.id)) flipped.add(mail.id);
    this.flipped.set(flipped);
    if (request) void this.translate(mail, false);
  }

  /**
   * The globe by a bubble's tick (ux2, Emre 2026-12-10: "als een email buiten engels of nederlands is ... wereld icoon
   * om meteen naar nederlands te vertalen"): only for a mail whose own words clearly read as another language than
   * Dutch or English (chat-language's guess; no globe when it cannot tell). 'on' (tinted) when a Dutch reading is kept or
   * was made here: a press then flips without a new call; 'off' when a press asks for just this mail (AI on).
   */
  globeOf(mail: ChatMessage): 'on' | 'off' | null {
    const guess = this.guess(mail);
    if (!guess || guess === 'nl' || guess === 'en') return null;
    if (this.dutchText(mail)) return 'on';
    const state = this.dutchState(mail);
    return state === 'busy' ? 'on' : state === 'ask' ? 'off' : null;
  }

  private foreignMail(mail: ChatMessage): boolean | null {
    const guess = this.guess(mail);
    if (guess) return guess !== 'nl';
    if (mail.translation) return !sameText(mail.translation, mail.ownText ?? mail.bodyText ?? mail.snippet);
    const language = this.theirLanguage();
    return language ? language !== 'nl' : null;
  }

  private guess(mail: ChatMessage): string | null {
    let guess = this.guesses.get(mail);
    if (guess === undefined) {
      guess = guessLanguage(mail.ownText ?? mail.bodyText ?? mail.snippet);
      this.guesses.set(mail, guess);
    }
    return guess;
  }

  dutchText(mail: ChatMessage): string {
    return this.translations()[mail.id]?.text || mail.translation || '';
  }

  private translated(id: number, translation: Translation | null): void {
    this.translations.update((known) => {
      const next = { ...known };
      if (translation) next[id] = translation;
      else delete next[id];
      return next;
    });
  }

  /**
   * One mail in Dutch: it streams in in place of the mail's text and the server keeps it. By hand a failure says why;
   * asked by the chat itself the first failure says so once and stops the asking for this chat.
   */
  private async translate(mail: ChatMessage, auto: boolean): Promise<void> {
    if (this.translations()[mail.id]?.busy) return;
    const chat = this.chat;
    this.translating++;
    this.translated(mail.id, { text: '', busy: true });
    try {
      const result = await this.api.translateMail(mail.id, (soFar) => { if (chat === this.chat) this.streaming(mail.id, soFar); });
      if (chat !== this.chat || this.destroyed) return;
      this.streamed.delete(mail.id);
      if (result.language?.toLowerCase() === 'nl') {
        this.translated(mail.id, { text: '', busy: false });
        if (!auto && !this.paired().has(mail.id)) this.ui.toast('Deze mail is al in het Nederlands.');
        return;
      }
      this.scroller?.hold(this.bubbleOf(mail.id));
      this.translated(mail.id, { text: result.truncated ? `${result.text}\n\n(Het vervolg van deze lange mail is niet vertaald.)` : result.text, busy: false });
    } catch (failure: unknown) {
      if (chat !== this.chat || this.destroyed) return;
      this.streamed.delete(mail.id);
      this.translated(mail.id, null);
      const error = messageOf(failure, 'Vertalen is niet gelukt. Probeer het opnieuw.');
      if (this.paired().has(mail.id)) this.translationErrors.update(errors => ({ ...errors, [mail.id]: error }));
      else if (!auto || !this.autoPaused) this.ui.toast(error, 'err');
      if (auto) this.autoPaused = true;
    } finally {
      if (chat === this.chat) {
        this.translating = Math.max(0, this.translating - 1);
        this.pumpTranslations();
      }
    }
  }

  /** A piece of a translation arrived: drawn once a frame (the scroller keeps the reader's place while it grows). */
  private streaming(id: number, text: string): void {
    this.streamed.set(id, text);
    if (this.streamFrame) return;
    this.streamFrame = requestAnimationFrame(() => {
      this.streamFrame = 0;
      if (this.destroyed || !this.streamed.size) return;
      this.translations.update((known) => {
        const next = { ...known };
        for (const [mail, soFar] of this.streamed) if (next[mail]?.busy) next[mail] = { text: soFar, busy: true };
        return next;
      });
      this.streamed.clear();
    });
  }

  /** While the chat shows their mail in Dutch: the mails near the view without a reading yet are asked for, two at a time, the lowest first. */
  private pumpTranslations(): void {
    if (!this.showDutch() || !this.aiAvailable() || this.autoPaused || this.destroyed) return;
    const mails = this.mails();
    const flipped = this.flipped();
    for (let at = mails.length - 1; at >= 0 && this.translating < 2; at--) {
      const mail = mails[at];
      if (mail.direction === 'IN' && this.nearNow.has(mail.id) && !flipped.has(mail.id) && this.dutchState(mail) === 'ask') void this.translate(mail, true);
    }
  }

  /** "Altijd vertalen" on or off: the chat follows the switch again. */
  private async setAutoTranslate(on: boolean): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const answer = await this.api.setAutoTranslate(detail.chat.key, on);
      const current = this.detail();
      if (!current || current.chat.key !== detail.chat.key) return;
      this.edits++;
      this.autoPaused = false;
      SHOWN_LANGUAGE.delete(current.chat.key);
      this.shownLanguage.set(null);
      this.flipped.set(new Set<number>());
      this.detail.set({ ...current, autoTranslate: answer.autoTranslate });
      this.pumpTranslations();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    }
  }

  /* ------------------------------------------------------------ notes and tasks */

  addNote(): void {
    if (this.canNote()) this.noteSheet.set({ note: null });
  }

  editNote(note: InboxNote): void {
    if (note.mine) this.noteSheet.set({ note });
  }

  planMail(mail?:ChatMessage):void {
    const source=mail ?? this.detail()?.messages.at(-1);
    if(!source || !this.canNote())return;
    const title=source.subject || '';
    const words=source.ownText || source.bodyText || source.snippet || '';
    // Navigation info is transient. Never put message text in a URL or browser history.
    void this.router.navigate(['/mail/agenda'],{info:{mailPlan:{title,text:[title,words].join('\n').trim().slice(0,3800)}}});
  }

  /** Freeze the chosen conversation before the editor opens. A newer mail or a draft on a different topic must not retarget a task. */
  addTask(mail?: ChatMessage, context?: { threadId: number; summary: string }): void {
    const detail = this.detail();
    if (!detail || !this.canNote()) return;
    const threadId = mail?.threadId ?? context?.threadId ?? this.activeTopic();
    const subject = bareSubject(mail?.ownSubject) || bareSubject(mail?.subject)
      || bareSubject(detail.subjects.find(entry => entry.threadId === threadId)?.subject) || detail.chat.name;
    const title = `Opvolgen · ${subject}`.slice(0, 200);
    const description = context?.summary ?? '';
    this.taskSheet.set({ task: null, threadId, title, detail: description.length > 5000 ? description.slice(0, 4999) + '…' : description });
  }

  editTask(task: InboxTask): void {
    this.taskSheet.set({ task, threadId: null, title: '', detail: '' });
  }

  /** The task capsule's round box: done (or open again), at once. */
  async tickTask(task: InboxTask): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    const done = task.doneAt === null;
    const swap = (next: InboxTask): void => {
      const current = this.detail();
      if (current) this.detail.set({ ...current, tasks: current.tasks.map((entry) => (entry.id === next.id ? next : entry)) });
    };
    swap({ ...task, doneAt: done ? new Date().toISOString() : null, due: done ? 'DONE' : task.due });
    try {
      swap(await this.crm.changeTask(task.id, { done }));
      void this.store.poll();
    } catch (failure: unknown) {
      swap(task);
      this.ui.toast(messageOf(failure, 'De taak kon niet worden gewijzigd.'), 'err');
    }
  }

  /** A note or task was written, changed or removed: the chat reads itself again and, for a new one, goes to the end. */
  crmSaved(): void {
    const added = this.noteSheet()?.note === null || this.taskSheet()?.task === null;
    this.noteSheet.set(null);
    this.taskSheet.set(null);
    this.noted(added);
  }

  private noted(added: boolean): void {
    this.edits++;
    void this.refresh().then(() => { if (added && !this.destroyed) afterNextRender(() => this.scroller?.toNewest(true), { injector: this.injector }); });
    void this.store.poll();
  }

  /* ------------------------------------------------------------ who it is: the card, Koppelen */

  /** The relation card (the header's name area, the "…"'s Relatiekaart): the drawer beside the chat (the place opens it). */
  openCard(): void {
    if (this.row()) this.card.emit();
  }

  /* ------------------------------------------------------------ our sends: the state line under the bubble */

  /** "Ongedaan maken": the send is taken back and its text, subject, recipients and files are in the bar again. */
  async undoSend(entry: OutboxEntry): Promise<void> {
    const back = await this.outbox.undo(entry.clientId);
    if (back) this.backInBar(back, 'CANCELLED', 'Het versturen is ongedaan gemaakt.');
  }

  /** The server may answer late: when the bar is gone or has another chat by then, the text waits in its own chat's draft. */
  private backInBar(back: OutboxEntry, code: string | null, message: string): void {
    const composer = this.composer();
    if (!composer?.holds(back.key)) {
      this.outbox.giveBackEntry(back, code, message, false);
      return;
    }
    composer.takeBack(back);
    composer.focus();
  }

  retrySend(entry: OutboxEntry): void {
    void this.outbox.retry(entry.clientId);
  }

  /**
   * "Bewerken" (failed: it did not leave) puts the text back in the bar (5.6). "Wissen" (it may have left) only takes the
   * amber bubble away: its text in the field would be one Enter away from a second mail (the reason it has no "Opnieuw").
   */
  async editSend(entry: OutboxEntry): Promise<void> {
    const back = await this.outbox.discard(entry.clientId);
    if (back && entry.state === 'FAILED') this.backInBar(back, null, back.message ?? 'De mail is niet vertrokken.');
  }

  /** A send of this chat settled (MailOutbox.settled): its mail joins the thread under the send's key, so the bubble simply becomes the mail. */
  private settle(clientId: string, asked: ChatKey, result: ChatSendResult, origin: ChatKey = asked): void {
    const detail = this.detail();
    if (!detail || asked !== detail.chat.key) return;
    const ours = result.messages.filter((mail) => mail.direction === 'OUT');
    const stored = ours.find((mail) => mail.clientId === clientId) ?? ours.at(-1);
    if (stored && !stored.clientId) this.sentKeys.update((map) => new Map(map).set(stored.id, clientId));
    this.mailSent({ asked, origin, result });
  }

  /**
   * A mail left: it stands in the chat now that the server answered (today's merge). A chat the mail took under another
   * key (a first mail linked it) goes there; a send that came along with this chat when it moved stays here, whatever
   * chat the server names for it (it may still name the one it was asked in).
   */
  private mailSent(event: { asked: ChatKey; origin: ChatKey; result: ChatSendResult }): void {
    const detail = this.detail();
    const result = event.result;
    if (!detail || event.asked !== detail.chat.key) return;
    const follow = result.chat.key !== detail.chat.key && event.origin === detail.chat.key;
    const chat = follow || result.chat.key === detail.chat.key ? result.chat : detail.chat;
    const known = new Set(this.mails().map((mail) => mail.id));
    const added = result.messages.filter((mail) => !known.has(mail.id));
    if (!added.length && JSON.stringify(detail.chat) === JSON.stringify(chat)) return;
    this.edits++;
    if (added.length) this.mails.update((mails) => [...mails, ...added]);
    /* The sends still open go along with the chat. */
    if (follow) this.outbox.move(detail.chat.key, result.chat.key);
    this.detail.set({ ...detail, chat });
    this.firstUnread.set(null);
    this.changed.emit(chat);
    void this.store.poll();
    if (follow) this.moved.emit(result.chat.key);
    void this.refresh();
  }

  /* ------------------------------------------------------------ acting on a bubble (4.9) */

  /** The item of a bubble element (the delegated listeners). */
  private itemOf(element: Element | null): ThreadItem | null {
    const key = element?.closest<HTMLElement>('[data-k]')?.dataset['k'];
    return key ? itemsOf(this.days()).find((item) => item.key === key) ?? null : null;
  }

  private bubbleOf(id: number): Element | null {
    return this.threadRef().nativeElement.querySelector(`[data-mail="${id}"]`);
  }

  /** The menu of a bubble: at the hover chevron or the pointer (a desk), at the lifted bubble with its tray (touch). */
  async openBubbleMenu(item: ThreadItem, anchor: Element | { x: number; y: number }, touch: boolean): Promise<void> {
    const chat = this.chat;
    const bubble = this.threadRef().nativeElement.querySelector(`[data-k="${item.key}"]`);
    const { tray, items } = this.bubbleActions(item, touch);
    if (!items.length && !tray.length) return;
    const lift = touch ? bubble?.querySelector('.mb__box, .mt-cap__in') ?? null : null;
    if (touch && this.bridge.present) this.bridge.haptic('light');
    /* A bubble half under the header or the row comes wholly into sight first: it is lifted out of the dimmed rest. */
    if (lift && this.scroller && !this.scroller.inSight(lift)) {
      this.scroller.reveal(lift, 'start');
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
    }
    const back = lift ? await this.roomForMenu(lift, touch && items.length > 0 && tray.length > 0, (items.length ? items : tray).length) : null;
    const request: MailMenuRequest = {
      items: items.length ? items : tray, anchor: lift ?? anchor, title: 'Bericht', lift, tray: touch && items.length ? tray : undefined,
    };
    this.ownMenus.add(request);
    const id = await this.overlay.menu(request);
    back?.();
    if (id && !this.destroyed && chat === this.chat) this.bubbleAction(item, id);
  }

  /**
   * A lifted bubble gets its tray above and its menu under it (reference 2.19). The conversation slides up just as far
   * as the menu needs under the bubble (the newest bubble cannot scroll any higher), never so far that the bubble's top
   * leaves the band under the header and the tray; a bubble taller than that keeps its top in sight and the menu lies
   * over its foot (the overlay cuts the lift off there with a fade). A bubble with room enough stays where it is. Inside
   * the native app the tray's room starts under the native bar (the top inset): the bar is the host's, not the web's.
   * Returns how the conversation slides back.
   */
  private async roomForMenu(lift: Element, tray: boolean, rows: number): Promise<(() => void) | null> {
    const scroller = this.scroller;
    const app = this.host.nativeElement.closest('app-mail-app');
    if (!scroller || !app) return null;
    const box = app.getBoundingClientRect();
    const rect = lift.getBoundingClientRect();
    const style = getComputedStyle(app);
    const row = parseFloat(style.getPropertyValue('--em-sz-menu-item')) || 44;
    /* The menu's rows, its 6 px padding above and below, its 1 px edge and 2 px to spare. */
    const menu = Math.min(rows, 7) * row + 16;
    const sight = scroller.sight();
    const hostTop = this.layout.hosted ? parseFloat(style.getPropertyValue('--safe-t')) || 0 : 0;
    const top = Math.max(sight.top, box.top + 8 + hostTop + (tray ? 56 : 0));
    const bottom = Math.min(sight.bottom, box.bottom - 16 - menu);
    /* Down when the bubble's top stands under the tray's room (a header lower than the tray is tall), else up for the
       menu, never down for it (a bubble whose foot has room already: release review R1). */
    const down = top - rect.top;
    const shift = Math.round(down > 0 ? -down : Math.max(0, Math.min(rect.bottom - bottom, rect.top - top)));
    if (Math.abs(shift) < 1) return null;
    const thread = this.threadRef().nativeElement;
    const time = parseFloat(style.getPropertyValue('--em-t-quick')) || 160;
    thread.style.transition = `transform ${time}ms var(--em-ease)`;
    thread.style.transform = `translateY(${-shift}px)`;
    /* The menu and the spot are placed from the bubble where it ends: wait for the slide itself (getAnimations starts it
       now), not for a timer that may fire before its last frame (the spot then stayed where the bubble was). */
    const sliding = thread.getAnimations().map((animation) => animation.finished.then(() => undefined, () => undefined));
    await Promise.race([Promise.all(sliding), new Promise<void>((done) => setTimeout(done, time + 150))]);
    return () => {
      thread.style.transform = '';
      setTimeout(() => { if (!thread.style.transform) thread.style.removeProperty('transition'); }, time + 50);
    };
  }

  private async copyValue(value: string | null | undefined, what: string): Promise<void> {
    if (!value?.trim()) { this.ui.toast('Er is geen tekst om te kopiëren.', 'err'); return; }
    try {
      await navigator.clipboard.writeText(value.trim());
      this.ui.toast(what + ' gekopieerd');
    } catch {
      this.ui.toast('Kopiëren is niet gelukt. Controleer de klembordtoegang van je browser.', 'err');
    }
  }

  /** Keep original text, translation and addressing distinct. Never copy a clipped preview as a complete mail. */
  private copyFields(mail: ChatMessage) {
    return [
      { id: 'copy:body', label: 'Berichttekst', value: mail.bodyLoaded && mail.bodyReady ? ownWords(mail).text : '', iconName: 'mail' },
      { id: 'copy:dutch', label: 'Nederlandse vertaling', value: this.translations()[mail.id]?.busy ? '' : this.dutchText(mail), iconName: 'globe' },
      { id: 'copy:subject', label: 'Onderwerp', value: mail.ownSubject || mail.subject, iconName: 'note' },
      { id: 'copy:email', label: 'E-mailadres afzender', value: mail.from?.email, iconName: 'mail' },
      { id: 'copy:name', label: 'Naam afzender', value: mail.from?.name, iconName: 'person' },
    ].filter(field => field.value?.trim());
  }

  /** On touch keep reply, forward and follow-up in the quick tray above the selected bubble. */
  private bubbleActions(item: ThreadItem, touch: boolean): { tray: MailMenuItem[]; items: MailMenuItem[] } {
    const copy: MailMenuItem = { id: 'copy', label: item.kind === 'note' ? 'Notitie kopiëren' : 'Tekst kopiëren', iconName: 'copy' };
    if (item.kind === 'earlier' || item.kind === 'note') return { tray: [], items: [copy] };
    if (item.kind === 'event') {
      if (!item.pdf) return { tray: [], items: [] };
      const share: MailMenuItem[] = shareSupported(PDF_TYPE) ? [{ id: 'pdf-share', label: 'Delen', iconName: 'share' }] : [];
      return { tray: [], items: [...share, { id: 'pdf', label: 'PDF downloaden', iconName: 'download' }] };
    }
    if (item.kind === 'pending') {
      const entry = item.entry;
      const rows: MailMenuItem[] = [copy];
      if (entry.state === 'HELD' && entry.mine) rows.unshift({ id: 'undo', label: 'Ongedaan maken', iconName: 'restore' });
      if (entry.state === 'FAILED' && entry.retryable) rows.unshift({ id: 'retry', label: 'Opnieuw versturen', iconName: 'send' });
      if (entry.state === 'FAILED') rows.push({ id: 'edit', label: 'Bewerken', iconName: 'compose' });
      if (entry.state === 'MAYBE_SENT') rows.push({ id: 'dismiss', label: 'Wissen', iconName: 'close', danger: true });
      return { tray: [], items: rows };
    }
    if (item.kind !== 'mail') return { tray: [], items: [] };
    const mail = item.mail;
    const fields = this.copyFields(mail);
    const copyMail: MailMenuItem | null = fields.length ? {
      id: 'copyMail', label: 'Kopiëren', iconName: 'copy', children: fields.map(({ id, label, iconName }) => ({ id, label, iconName })),
    } : null;
    const assistant = this.claudeItem();
    const canSend = !!this.detail()?.canSend;
    const view = this.dutchView(mail);
    const reply: MailMenuItem | null = canSend && !item.card ? { id: 'reply', label: 'Beantwoorden', iconName: 'reply' } : null;
    /* Doorsturen (4.15): only through the server's outbox, which carries what is passed on (be-contract 4.2). */
    const forward: MailMenuItem | null = !item.card && this.canForward() ? { id: 'forward', label: 'Doorsturen', iconName: 'forward-mail' } : null;
    const translate: MailMenuItem | null = this.paired().has(mail.id) || view.caption === 'dutch'
      ? { id: 'original', label: 'Origineel tonen', iconName: 'globe' }
      : this.dutchText(mail) || (this.aiAvailable() && item.text.trim()) ? { id: 'translate', label: 'Vertaal naar Nederlands', iconName: 'globe' } : null;
    const full: MailMenuItem = { id: 'full', label: 'Volledige mail', iconName: 'mail' };
    const task: MailMenuItem | null = this.canNote() ? { id: 'task', label: 'Opvolgtaak', iconName: 'task' } : null;
    const only: MailMenuItem | null = this.onlyThread() ? null : { id: 'only', label: 'Toon alleen dit onderwerp', iconName: 'filter' };
    const sender = mail.direction === 'IN' ? this.senderActions() : [];
    if (sender.length) sender[0].divider = true;
    const agenda: MailMenuItem | null = this.canNote() ? {id:'agenda',label:'In agenda plannen',iconName:'calendar'} : null;
    const entries = touch ? [copyMail, agenda, assistant, translate, full, only] : [reply, forward, copyMail, assistant, translate, full, task, agenda, only];
    return {
      tray: touch ? [reply, forward, task].filter((entry): entry is MailMenuItem => !!entry) : [],
      items: [...entries.filter((entry): entry is MailMenuItem => !!entry), ...sender],
    };
  }

  private bubbleAction(item: ThreadItem, id: string): void {
    if (id === 'copy') {
      const text = item.kind === 'mail' || item.kind === 'pending' || item.kind === 'earlier' ? item.text : item.kind === 'note' ? item.note.body : '';
      void this.copyValue(text, item.kind === 'note' ? 'Notitie' : 'Tekst');
      return;
    }
    if (item.kind === 'event') {
      if (id === 'pdf') this.documentPdf(item.moment);
      else if (id === 'pdf-share' && item.moment.documentId !== null) this.shareDocument(item.moment.documentId, item.moment.documentNumber);
      return;
    }
    if (item.kind === 'pending') {
      if (id === 'undo') void this.undoSend(item.entry);
      else if (id === 'retry') this.retrySend(item.entry);
      else if (id === 'edit' || id === 'dismiss') void this.editSend(item.entry);
      return;
    }
    if (item.kind !== 'mail') return;
    const mail = item.mail;
    if (id === 'reply') this.reply(mail);
    else if (id.startsWith('copy:')) {
      const field = this.copyFields(mail).find(field => field.id === id);
      if (field) void this.copyValue(field.value, field.label);
    }
    else if (id === 'claude') this.claudeOn(mail, this.bubbleOf(mail.id));
    else if (id === 'spam' && mail.direction === 'IN') this.pickMore(id);
    else if (id === 'hideSender' && mail.direction === 'IN') {
      const row = this.detail()?.chat;
      if (row && mail.from?.email) this.hideSender.emit({ ...row, counterpartEmail: mail.from.email, counterpartName: mail.from.name || mail.from.email });
    }
    else if (id === 'translate') this.readAlong(mail);
    else if (id === 'original') this.showOriginal(mail);
    else if (id === 'full') this.openReader(mail);
    else if (id === 'forward') this.forward(mail);
    else if (id === 'agenda') this.planMail(mail);
    else if (id === 'task') this.addTask(mail);
    else if (id === 'only') void this.showOnly(mail);
  }

  /**
   * Answer this mail (Beantwoorden, a swipe right, a double-click): the writing bar's reply bar (web-composer) and the
   * send goes into that mail's conversation.
   */
  reply(mail: ChatMessage): void {
    const composer = this.composer();
    if (!composer || !this.detail()?.canSend) return;
    composer.replyTo(mail);
    composer.focus();
  }

  /* ------------------------------------------------------------ Zoek in chat (4.15, capability `fast`) */

  /** The header is a search field: the chat's mails that hold the words, newest first; up goes to older hits. */
  readonly finding = signal(false);
  readonly findHits = signal<readonly ChatSearchHit[]>([]);
  readonly findTotal = signal(0);
  readonly findAt = signal(0);
  readonly findWords = computed(() => {
    const hits = this.findHits();
    if (!hits.length) return this.findAsked() ? 'Niets' : '';
    return `${this.findAt() + 1} van ${hits.length}${this.findTotal() > hits.length ? '+' : ''}`;
  });
  private readonly findAsked = signal(false);
  private findTimer: ReturnType<typeof setTimeout> | undefined;
  private findVersion = 0;

  openFind(): void {
    if (!this.findable() || !this.detail()) return;
    this.finding.set(true);
    this.changes.detectChanges();
    this.host.nativeElement.querySelector<HTMLInputElement>('.mt-find input')?.focus({ preventScroll: true });
  }

  closeFind(): void {
    clearTimeout(this.findTimer);
    this.findVersion++;
    this.finding.set(false);
    this.findHits.set([]);
    this.findTotal.set(0);
    this.findAt.set(0);
    this.findAsked.set(false);
  }

  /** Typed words: asked 300 ms after the last key, from two characters. */
  findTyped(words: string): void {
    clearTimeout(this.findTimer);
    const key = this.detail()?.chat.key;
    const version = ++this.findVersion;
    if (!key || words.trim().length < 2) {
      this.findHits.set([]);
      this.findAsked.set(false);
      return;
    }
    this.findTimer = setTimeout(async () => {
      try {
        const answer = await this.api.chatSearch(key, words, 200);
        if (version !== this.findVersion) return;
        this.findHits.set(answer.hits ?? []);
        this.findTotal.set(answer.total ?? answer.hits?.length ?? 0);
        this.findAsked.set(true);
        this.findAt.set(0);
        if (answer.hits?.length) this.showHit(answer.hits[0].messageId);
      } catch (failure: unknown) {
        if (version === this.findVersion) this.ui.toast(messageOf(failure, 'Zoeken is niet gelukt.'), 'err');
      }
    }, 300);
  }

  /** The next hit: older (up, Enter) or newer (down). */
  findStep(older: boolean): void {
    const hits = this.findHits();
    if (!hits.length) return;
    const at = Math.min(hits.length - 1, Math.max(0, this.findAt() + (older ? 1 : -1)));
    this.findAt.set(at);
    this.showHit(hits[at].messageId);
  }

  /** The search covers the entire chat, even while the reader shows just one topic. */
  private showHit(id: number): void {
    if (!this.onlyThread() || this.bubbleOf(id)) {
      void this.revealMail(id);
      return;
    }
    this.onlyThread.set(null);
    this.threadPage.set(null);
    afterNextRender(() => void this.revealMail(id), { injector: this.injector });
  }

  findKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeFind();
    } else if (event.key === 'Enter' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.findStep(event.key !== 'ArrowDown');
    }
  }

  /** Doorsturen (4.15): "Nieuw bericht" chooses who gets it; that chat's writing row then shows the mail in its forward bar. */
  forward(mail: ChatMessage): void {
    const words = (mail.ownText ?? mail.bodyText ?? mail.snippet ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const files = mail.attachments?.filter((file) => !file.inline).length ?? 0;
    this.store.forward({
      id: mail.id, subject: bareSubject(mail.subject) || '(geen onderwerp)', words,
      attachmentCount: mail.hasAttachments && !files && !mail.bodyLoaded ? undefined : files,
    });
  }

  /** "Toon alleen dit onderwerp": one conversation, with a chip under the header; with `fast` its own page. */
  async showOnly(mail: ChatMessage): Promise<void> {
    const subject = mail.subjectLine?.trim() || bareSubject(mail.subject) || '(geen onderwerp)';
    this.onlyThread.set({ id: mail.threadId, subject });
    afterNextRender(() => this.scroller?.toNewest(), { injector: this.injector });
    if (!this.store.can('fast')) return;
    const key = this.detail()?.chat.key;
    if (!key) return;
    try {
      const page = await this.api.detail(key, { thread: mail.threadId, bodies: 40, html: false, files: true });
      if (this.onlyThread()?.id === mail.threadId && this.detail()?.chat.key === key) this.threadPage.set({ id: mail.threadId, mails: page.messages ?? [] });
    } catch { /* the mails read in are filtered */ }
  }

  clearOnly(): void {
    this.onlyThread.set(null);
    this.threadPage.set(null);
    afterNextRender(() => this.scroller?.toNewest(), { injector: this.injector });
  }

  /** Reveal a reply, search hit or attachment's original message, including older pages. */
  async revealMail(id: number | null, fileThread?: number): Promise<void> {
    if (id === null) return;
    const bubble = this.bubbleOf(id);
    if (bubble) {
      this.scroller?.reveal(bubble, 'center');
      this.flash(id);
      return;
    }
    const key = this.detail()?.chat.key;
    if (!key) return;
    const chat = this.chat;
    try {
      const fast = this.store.can('fast');
      const options = fast ? { through: id, bodies: 40, html: false, files: true } : { through: id };
      const page = tidy(await this.api.detail(key, options));
      if (chat !== this.chat || this.detail()?.chat.key !== key) return;
      if (page.messages.some(mail => mail.id === id)) {
        const known = new Set(this.mails().map(mail => mail.id));
        const missing = page.messages.filter(mail => !known.has(mail.id));
        if (missing.length) {
          this.mails.update(mails => [...missing, ...mails].sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id - b.id));
          this.moments.set(mergeMoments(this.moments(), page.moments));
          if (this.mails()[0]?.id === page.messages[0]?.id) this.olderCursor.set(page.olderCursor);
        }
      } else if (fileThread && page.olderCursor && fast) {
        // A chat page stops at 400 messages. An older attachment may still be reachable within its own topic.
        const topic = await this.api.detail(key, { ...options, thread: fileThread });
        if (chat !== this.chat || this.detail()?.chat.key !== key) return;
        const target = topic.messages.find(mail => mail.id === id && mail.threadId === fileThread);
        if (target) {
          this.onlyThread.set({ id: fileThread, subject: bareSubject(target.subject) || '(geen onderwerp)' });
          this.threadPage.set({ id: fileThread, mails: topic.messages });
        }
      }
      afterNextRender(() => {
        if (chat !== this.chat || this.detail()?.chat.key !== key) return;
        const found = this.bubbleOf(id);
        if (found) {
          this.scroller?.reveal(found, 'center');
          this.flash(id);
        } else if (fileThread) this.ui.toast('Dit bericht is niet beschikbaar in de chat.', 'err');
      }, { injector: this.injector });
    } catch (failure: unknown) {
      if (chat === this.chat) this.ui.toast(messageOf(failure, 'Die mail kon niet worden geladen.'), 'err');
    }
  }

  /** "Lees meer": the rest of the mail in place, growing downward under the reader's eye; a very long one opens the reader. */
  readMore(item: MailItem, element: Element): void {
    if (item.long) {
      this.openReader(item.mail);
      return;
    }
    this.open1(item.key, element);
  }

  /** One part of a bubble opened whole (an earlier mail's "meer", someone else's note, all recipients), held in place. */
  open1(key: string, element: Element | null): void {
    this.scroller?.hold(element?.closest('[data-k]') ?? element);
    this.expanded.update((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /** Fetch exactly one visible message on demand. No visit to the original
   * conversation, no read receipt, and no copy in the recipient's cache. */
  async toggleCopy(link: CopyLink, button: HTMLElement, retry = false): Promise<void> {
    const header = button.closest('.mt-copy')?.querySelector('.mt-copy__header') ?? button;
    this.scroller?.hold(header);
    if (!retry && this.shownCopy()) {
      this.copyState.set(null);
      return;
    }
    const pending = { link, loading: true, data: null };
    this.copyState.set(pending);
    let data: CopyContent | null = null;
    try {
      const answer = await this.api.bodies([link.messageId], { html: false });
      data = copyContent(link, answer.items);
    } catch { /* Retry lives inside the copy. The rest of the chat stays available. */ }
    if (this.destroyed || this.copyState() !== pending) return;
    if (!sameCopy(link, this.copyLink())) {
      this.copyState.set(null);
      return;
    }
    if (this.scroller?.inSight(header)) this.scroller.hold(header);
    this.copyState.set({ link, loading: false, data });
  }

  /** The jump button: to the newest mail, the count goes. */
  toNewest(): void {
    this.unseen.set(0);
    this.scroller?.toNewest(true);
  }

  /** A picture in a bubble: the gallery over this pane, at that picture. */
  openGallery(item: MailItem, index: number): void {
    this.gallery.set({ photos: item.photos, start: index });
  }

  /* ------------------------------------------------------------ the delegated listeners: right-click, double-click, long press, swipe */

  /**
   * A right-click on a bubble: its menu at the pointer. The browser's own menu stays inside a text selection, on a link
   * and on what has no menu of its own (the unread marker, a jump line, a task). On touch the long press owns the
   * bubbles (gestures(), which also keeps the browser's callout away from them).
   */
  onContextMenu(event: MouseEvent): void {
    if (!this.layout.pointer()) return;
    const target = event.target as Element | null;
    const item = this.itemOf(target);
    if (!item || target?.closest('a[href]')) return;
    const tile = target?.closest<HTMLElement>('[data-file]');
    if (tile && item.kind === 'mail') {
      event.preventDefault();
      this.fileMenuFor = Number(tile.dataset['file']);
      void this.openFileMenu(item, { x: event.clientX, y: event.clientY }, false);
      return;
    }
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim() && target && selection.containsNode(target, true)) return;
    const { tray, items } = this.bubbleActions(item, false);
    if (!items.length && !tray.length) return;
    event.preventDefault();
    void this.openBubbleMenu(item, { x: event.clientX, y: event.clientY }, false);
  }

  /** A double-click on a bubble answers it (a pointer only). */
  onDoubleClick(event: MouseEvent): void {
    if (!this.layout.pointer()) return;
    const target = event.target as Element | null;
    if (target?.closest('button, a')) return;
    const item = this.itemOf(target);
    if (item?.kind !== 'mail' || item.card) return;
    window.getSelection()?.removeAllRanges();
    this.reply(item.mail);
  }

  /**
   * Long press and the reply swipe on touch (4.9), as plain DOM listeners on the thread (a template listener on every
   * pointer move would check the view each time): pointermove is listened to only between a touch's down and up. The
   * bubbles carry touch-action: pan-y, so a vertical drag stays the browser's scroll and a sideways one arrives here.
   */
  private gestures(thread: HTMLElement): () => void {
    let state: {
      id: number; x: number; y: number; at: number; item: ThreadItem; box: HTMLElement; li: HTMLElement; timer: ReturnType<typeof setTimeout>;
      axis: 'x' | 'y' | null; dx: number; answered: boolean; edge: boolean; tile: HTMLElement | null;
    } | null = null;
    const pane = (): DOMRect => this.paneRef().nativeElement.getBoundingClientRect();
    const end = (): void => {
      if (!state) return;
      clearTimeout(state.timer);
      thread.removeEventListener('pointermove', move);
      thread.removeEventListener('pointerup', up);
      thread.removeEventListener('pointercancel', up);
      const done = state;
      state = null;
      if (done.axis === 'x') {
        done.li.classList.remove('is-swiping', 'is-answer');
        done.li.classList.add('is-springing');
        done.box.style.transform = '';
        done.li.style.removeProperty('--mb-swipe');
        setTimeout(() => done.li.classList.remove('is-springing'), 260);
        if (done.dx >= SWIPE_ANSWER && done.item.kind === 'mail') this.reply(done.item.mail);
      }
    };
    const move = (event: PointerEvent): void => {
      if (!state || event.pointerId !== state.id) return;
      const dx = event.clientX - state.x;
      const dy = event.clientY - state.y;
      if (state.axis === null) {
        if (Math.hypot(dx, dy) > ROW_LONG_PRESS_SLOP_PX) clearTimeout(state.timer);
        if (Math.abs(dx) < ROW_SWIPE_AXIS_LOCK_PX && Math.abs(dy) < ROW_SWIPE_AXIS_LOCK_PX) return;
        const sideways = Math.abs(dx) > Math.abs(dy) && dx > 0 && !state.edge && state.item.kind === 'mail' && !state.item.card && !!this.detail()?.canSend;
        if (!sideways) {
          state.axis = 'y';
          end();
          return;
        }
        state.axis = 'x';
        state.li.classList.add('is-swiping');
      }
      if (state.axis !== 'x') return;
      const pull = Math.max(0, dx);
      const offset = pull <= SWIPE_FOLLOW ? pull : Math.min(SWIPE_MAX, SWIPE_FOLLOW + (pull - SWIPE_FOLLOW) / 2);
      state.dx = offset;
      state.box.style.transform = `translateX(${offset}px)`;
      state.li.style.setProperty('--mb-swipe', String(Math.max(0, Math.min(1, (offset - 16) / (SWIPE_ANSWER - 16)))));
      const past = offset >= SWIPE_ANSWER;
      if (past !== state.answered) {
        state.answered = past;
        state.li.classList.toggle('is-answer', past);
        if (past && this.bridge.present) this.bridge.haptic('light');
      }
    };
    const up = (event: PointerEvent): void => {
      if (state && event.pointerId === state.id) end();
    };
    const down = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' || state || event.button > 0) return;
      const target = event.target as Element | null;
      const li = target?.closest<HTMLElement>('.mb[data-k], .mt-cap[data-k]');
      const item = this.itemOf(li ?? null);
      if (!li || !item || target?.closest('input, textarea')) return;
      const box = li.querySelector<HTMLElement>('.mb__box') ?? li;
      const edge = event.clientX - pane().left < ROW_SWIPE_EDGE_GUARD_PX;
      const timer = setTimeout(() => {
        if (!state || state.axis !== null) return;
        const pressed = state;
        end();
        if (this.overlay.anyOpen()) return;
        if (pressed.tile && pressed.item.kind === 'mail') void this.openFileMenu(pressed.item, pressed.tile, true);
        else void this.openBubbleMenu(pressed.item, pressed.box, true);
      }, ROW_LONG_PRESS_MS);
      const tile = target?.closest<HTMLElement>('[data-file]') ?? null;
      state = { id: event.pointerId, x: event.clientX, y: event.clientY, at: Date.now(), item, box, li, timer, axis: null, dx: 0, answered: false, edge, tile };
      thread.addEventListener('pointermove', move, { passive: true });
      thread.addEventListener('pointerup', up, { passive: true });
      thread.addEventListener('pointercancel', up, { passive: true });
    };
    /* The long press opens the menu; the browser's own callout and the click that follows a long press stay away. */
    const callout = (event: Event): void => {
      if (!this.layout.pointer() && (event.target as Element | null)?.closest('.mb[data-k], .mt-cap[data-k]')) event.preventDefault();
    };
    thread.addEventListener('pointerdown', down, { passive: true });
    thread.addEventListener('contextmenu', callout);
    return () => {
      end();
      thread.removeEventListener('pointerdown', down);
      thread.removeEventListener('contextmenu', callout);
    };
  }

  /** The whole pane takes a dropped file (5.7): a veil says so, the writing bar gets the files. Plain listeners (a drag fires often). */
  private dropZone(pane: HTMLElement): void {
    let depth = 0;
    const files = (event: DragEvent): boolean => !!event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files');
    pane.addEventListener('dragenter', (event) => {
      if (!files(event) || !this.detail()?.canSend) return;
      depth++;
      if (!this.dropping()) this.dropping.set(true);
    });
    pane.addEventListener('dragover', (event) => {
      if (!files(event) || !this.detail()?.canSend) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    pane.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (!depth && this.dropping()) this.dropping.set(false);
    });
    pane.addEventListener('drop', (event) => {
      depth = 0;
      if (this.dropping()) this.dropping.set(false);
      if (event.defaultPrevented || !files(event) || !this.detail()?.canSend) return;
      event.preventDefault();
      const dropped = Array.from(event.dataTransfer?.files ?? []);
      if (dropped.length) this.composer()?.addFiles(dropped);
    });
  }

  /* ------------------------------------------------------------ linking */

  /** One tap on the proposal: the chat's mail and this address belong to that relation from now on. */
  linkSuggested(hit: InboxSuggestion): void {
    void this.linkTo({ type: hit.type, id: hit.id }, hit.name);
  }

  private async linkTo(party: { type: InboxPartyType; id: number }, name: string,
                       options: { made?: boolean; remember?: InboxRemember; moved?: 'missing' | 'always' | null } = {}): Promise<void> {
    const key = this.detail()?.chat.key;
    if (!key || this.busy()) return;
    const made = options.made === true;
    this.busy.set(true);
    try {
      const next = await this.api.link(key, party, options.remember ?? 'ADDRESS');
      this.linked({ key: next.key, name }, !made);
    } catch (failure: unknown) {
      const missing = (failure as { status?: number } | null)?.status === 404;
      if (options.moved === 'always' || (options.moved === 'missing' && missing)) {
        this.linked({ key: chatKeyOfParty(party.type, party.id), name }, !made);
      } else {
        const problem = !made ? 'Koppelen is niet gelukt.' : party.type === 'CONTACT' ? 'Het contact is gemaakt, maar koppelen is niet gelukt.'
          : 'De klant is gemaakt, maar koppelen is niet gelukt.';
        this.ui.toast(messageOf(failure, problem), 'err');
      }
    } finally {
      this.busy.set(false);
    }
  }

  private holdsAddress(emails: string | null | undefined): boolean {
    const detail = this.detail();
    const address = detail ? parseChatKey(detail.chat.key)?.email : null;
    return !!address && parseAddresses(emails ?? '').addresses.includes(address);
  }

  linked(next: { key: ChatKey; name: string }, say = true): void {
    if (say) this.ui.toast(`Gekoppeld aan ${next.name}`);
    this.rekeyed(next.key);
  }

  /**
   * The relation comes off the chat's mail. "Klopt niet" (`onlyAi`) takes off only what the automatic reading linked;
   * Ontkoppelen takes it off all of the chat's mail: for a chat of several conversations that is asked first.
   */
  unlink(onlyAi = false): void {
    const detail = this.detail();
    if (!detail || this.busy()) return;
    const key = detail.chat.key;
    if (onlyAi || detail.chat.threads <= 1) {
      void this.runUnlink(key, onlyAi);
      return;
    }
    this.ui.confirm({
      title: 'Ontkoppelen', message: `Alle mail van <b>${escapeHtml(detail.chat.name)}</b> wordt losgekoppeld en staat daarna weer per afzender.`,
      confirmLabel: 'Ontkoppelen', danger: true,
    }, () => void this.runUnlink(key, false));
  }

  private async runUnlink(key: ChatKey, onlyAi: boolean): Promise<void> {
    if (this.busy() || this.detail()?.chat.key !== key) return;
    this.busy.set(true);
    try {
      this.rekeyed((await this.api.unlink(key, { onlyAi })).key);
      this.ui.toast('Ontkoppeld');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ontkoppelen is niet gelukt.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  private rekeyed(key: ChatKey): void {
    const before = this.detail()?.chat.key;
    this.linkOpen.set(false);
    this.edits++;
    void this.store.poll();
    if (this.destroyed) return;
    if (before && before !== key) this.moveTo(key);
    else void this.refresh();
  }

  /** The chat goes on under another key: what was being written goes along, and the host follows. */
  private moveTo(key: ChatKey): void {
    const before = this.detail()?.chat.key;
    if (!before || before === key) return;
    const composer = this.composer();
    if (composer) composer.carryTo(key);
    else this.drafts.move(before, key);
    /* Its open sends go along: a held send keeps its undo in sight, a refusal its red line (5.6). */
    this.outbox.move(before, key);
    this.movingTo = key;
    setTimeout(() => { if (this.movingTo === key) this.movingTo = null; }, 3000);
    this.moved.emit(key);
  }

  /** Nothing of what is shown is under this chat's key any more: where its mail went. */
  private async followMail(from: ChatKey, version: number): Promise<boolean> {
    const threads = [this.composer()?.answering() ?? null, this.mails().at(-1)?.threadId ?? null]
      .filter((thread, at, all): thread is number => thread !== null && all.indexOf(thread) === at);
    let next: ChatKey | null = null;
    for (const thread of threads) {
      try {
        const key = (await this.api.ofThread(thread)).key;
        if (key && key !== from) {
          next = key;
          break;
        }
      } catch { /* that conversation is out of sight now: the next one */ }
    }
    if (version !== this.version || this.destroyed || this.movingTo || this.detail()?.chat.key !== from) return true;
    if (!next) return false;
    this.arriving = next;
    this.moveTo(next);
    return true;
  }

  private left(detail: ChatDetail): boolean {
    const shown = new Set(this.mails().map((mail) => mail.id));
    return shown.size > 0 && !detail.messages.some((mail) => shown.has(mail.id));
  }

  /** "Gegevens bewerken": the customer's or the contact's form in place; a supplier or prospect has a page of its own in the ERP. */
  async editParty(): Promise<void> {
    const party = this.detail()?.chat.party;
    if (!party) return;
    try {
      if (party.type === 'CUSTOMER') {
        const [customers, countries] = await Promise.all([this.sales.customers(), this.sales.countries()]);
        const customer = customers.find((entry) => entry.id === party.id);
        if (customer) this.customerSheet.set({ customer, countries, prefill: null });
        else this.ui.toast('Deze klant bestaat niet meer.', 'err');
      } else if (party.type === 'CONTACT') {
        this.contactSheet.set({ contact: await this.contacts.get(party.id), prefill: null });
      } else {
        const target = partyRoute(party);
        void this.router.navigate([target.path], { queryParams: target.query });
      }
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, party.type === 'CONTACT' ? 'Het contact kon niet worden geopend.' : 'De klant kon niet worden geopend.'), 'err');
    }
  }

  private writer(detail: ChatDetail): string {
    const chat = detail.chat;
    return detail.insight?.found?.person || (chat.counterpartName && chat.counterpartName !== chat.counterpartEmail ? chat.counterpartName : '');
  }

  private address(detail: ChatDetail): string {
    return parseChatKey(detail.chat.key)?.email ?? detail.chat.counterpartEmail;
  }

  /** The person who wrote becomes a new customer, with what the signature gave away. */
  async newCustomer(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const countries = await this.sales.countries();
      this.linkOpen.set(false);
      const found = detail.insight?.found ?? null;
      const prefill: CustomerPrefill = { contact: this.writer(detail), email: this.address(detail) };
      if (found?.company) prefill.company = found.company;
      if (found?.phones[0]) prefill.phone = found.phones[0];
      if (found?.vatNumber) prefill.vatNumber = found.vatNumber;
      this.customerSheet.set({ customer: null, countries, prefill });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    }
  }

  customerSaved(customer: Customer): void {
    const made = this.customerSheet()?.customer === null;
    this.customerSheet.set(null);
    if (made && customer.id !== null) {
      void this.linkTo({ type: 'CUSTOMER', id: customer.id }, customer.company || 'de nieuwe klant', { made: true, moved: this.holdsAddress(customer.email) ? 'missing' : null });
    } else {
      void this.refresh();
    }
  }

  /** The person who wrote becomes a contact (the accountant, a carrier). */
  newContact(): void {
    const detail = this.detail();
    if (!detail) return;
    const found = detail.insight?.found ?? null;
    const person = this.writer(detail);
    const prefill: Partial<ContactInput> = { name: found?.company || person, email: this.address(detail) };
    if (found?.company && person) prefill.person = person;
    if (found?.phones[0]) prefill.phone = found.phones[0];
    const language = this.theirLanguage();
    if (language) prefill.language = language;
    this.linkOpen.set(false);
    this.contactSheet.set({ contact: null, prefill });
  }

  contactSaved(contact: Contact): void {
    const made = this.contactSheet()?.contact === null;
    this.contactSheet.set(null);
    if (!made) {
      void this.refresh();
      return;
    }
    if (this.holdsAddress(contact.email)) void this.linkTo({ type: 'CONTACT', id: contact.id }, contact.name, { made: true, remember: 'NONE', moved: 'always' });
    else void this.linkTo({ type: 'CONTACT', id: contact.id }, contact.name, { made: true });
  }

  contactRemoved(): void {
    this.contactSheet.set(null);
    this.store.changes.update((count) => count + 1);
    void this.store.poll();
    this.closed.emit();
  }

  /* ------------------------------------------------------------ writing */

  /** Puts the cursor in the writing bar (the host's key R, a new chat). */
  focusComposer(): void {
    if (!this.detail()?.canSend) return;
    const composer = this.composer();
    if (composer) composer.focus();
    else afterNextRender(() => this.composer()?.focus(), { injector: this.injector });
  }

  /** A text chosen elsewhere for this chat: it stands in the writing bar. */
  private takePending(): void {
    const pending = this.store.pendingInsert();
    const detail = this.detail();
    if (!pending || !detail) return;
    const mine = pending.key ? pending.key === detail.chat.key || pending.key === this.chatKey()
      : !!pending.threadId && detail.subjects.some((entry) => entry.threadId === pending.threadId);
    if (!mine) return;
    this.store.pendingInsert.set(null);
    if (!detail.canSend || (!pending.text && !pending.subject && !pending.to && !pending.forward)) return;
    if (pending.forward) {
      const forward = pending.forward;
      afterNextRender(() => {
        this.composer()?.forwardOf(forward, pending.to ?? null);
        if (pending.text) this.composer()?.insert(pending.text);
        this.composer()?.focus();
      }, { injector: this.injector });
      return;
    }
    afterNextRender(() => this.composer()?.insert(pending.text, { threadId: pending.threadId ?? null, subject: pending.subject ?? null, to: pending.to ?? null }),
      { injector: this.injector });
  }

  /* ------------------------------------------------------------ files */

  /** A file search covers the entire chat, even while the reader shows just one topic. */
  showFileMessage(file: FoundFile): void {
    this.filesOpen.set(false);
    if (file.chatKey !== this.detail()?.chat.key) return;
    if (this.onlyThread() && !this.bubbleOf(file.messageId)) {
      this.onlyThread.set(null);
      this.threadPage.set(null);
    }
    afterNextRender(() => {
      if (file.chatKey === this.detail()?.chat.key) void this.revealMail(file.messageId, file.threadId);
    }, { injector: this.injector });
  }

  async download(file: Pick<InboxAttachment, 'id' | 'fileName'>): Promise<void> {
    if (this.downloading() !== null) return;
    /* The click that follows a long press that opened the file's menu. */
    if (Date.now() - this.fileMenuAt < 700) return;
    this.downloading.set(file.id);
    try {
      saveBlob(await this.inbox.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De bijlage kon niet worden opgehaald.'), 'err');
    } finally {
      this.downloading.set(null);
    }
  }

  private readonly fileShare = inject(MailFileShare);
  private fileMenuAt = 0;
  private fileMenuFor: number | null = null;

  /** A long press (touch) or right-click on an attachment tile (data-file): "Delen" and "Downloaden"; the plain tap still downloads. */
  private async openFileMenu(item: MailItem, anchor: Element | { x: number; y: number }, touch: boolean): Promise<void> {
    const id = anchor instanceof HTMLElement ? Number(anchor.dataset['file']) : this.fileMenuFor;
    const file = item.files.find((one) => one.id === id);
    if (!file) return;
    this.fileMenuAt = Date.now();
    if (touch && this.bridge.present) this.bridge.haptic('light');
    await this.fileShare.menu(file, anchor, () => { this.fileMenuAt = 0; void this.download(file); }, this.ownMenus);
  }

  /** A sent quote, invoice or credit note again as a PDF (the same make as its download), to the share sheet. */
  private shareDocument(documentId: number, number: string | null): void {
    const party = this.detail()?.chat.name?.trim();
    const name = `${[number ?? 'document', party].filter(Boolean).join(' - ')}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
    void this.fileShare.shareMade(`d${documentId}`, async () => [asFile(await this.sales.quotePdf(documentId), name, PDF_TYPE)], number ?? 'Document');
  }

  /** The document of a moment as the customer got it (the ERP makes the PDF again, as it does everywhere). */
  documentPdf(moment: InboxMoment): void {
    if (moment.documentId !== null) void this.pdf(moment.key, moment.documentId, moment.documentNumber);
  }

  /** The document of a document tile (a mail the ERP sent with it), the same way. */
  mailPdf(mail: ChatMessage): void {
    if (mail.erpDocumentId !== null) void this.pdf('x' + mail.id, mail.erpDocumentId, mail.erpDocumentNumber);
  }

  private async pdf(key: string, documentId: number, number: string | null): Promise<void> {
    if (this.pdfLoading() !== null) return;
    this.pdfLoading.set(key);
    try {
      saveBlob(await this.sales.quotePdf(documentId), `${number ?? 'document'}.pdf`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De PDF kon niet worden gemaakt.'), 'err');
    } finally {
      this.pdfLoading.set(null);
    }
  }

  /** A note: one's own opens its sheet; someone else's opens whole in place. */
  tapNote(item: NoteItem, element: Element): void {
    if (item.note.mine) this.editNote(item.note);
    else this.open1(item.key, element);
  }

  /** The reader with the mail as it came ("Volledige mail", a card, a very long mail). */
  openReader(mail: ChatMessage): void {
    this.readerId.set(mail.id);
  }

  /** The reader's "Beantwoorden". */
  replyFromReader(mail: ChatMessage): void {
    this.readerId.set(null);
    this.reply(mail);
  }

  /** Doorsturen is offered (4.15): only through the server's outbox, which carries what is passed on (be-contract 4.2). */
  readonly canForward = computed(() => this.store.can('forward') && this.store.can('outbox'));

  /** The reader's "Doorsturen" (reference 2.24): the reader closes, as for Beantwoorden; "Nieuw bericht" asks to whom. */
  forwardFromReader(mail: ChatMessage): void {
    this.readerId.set(null);
    this.forward(mail);
  }

  /**
   * ux3: what the Duo's strip holds while the reader is open (inbox-page.html .ml-stripacts): the mail and the reader's
   * own foot actions (Afgehandeld for a Meldingen mail, Doorsturen, Beantwoorden), the same conditions as there.
   */
  readonly readerActs = computed(() => {
    const mail = this.readerMail();
    if (!mail) return null;
    return { mail, notice: this.reading(), forward: this.canForward(), reply: !!this.detail()?.canSend && !this.reading() };
  });

  /** The strip's back while the reader is open: the reader closes the way its own ✕ closes it (with its leave). */
  closeReader(): void {
    const own = this.host.nativeElement.querySelector<HTMLButtonElement>('app-chat-reader .rd-close');
    if (own) own.click();
    else this.readerId.set(null);
  }

  /** The strip's Afgehandeld for a Meldingen mail in the reader (the reader's foot does the same). */
  readerArchive(): void {
    this.readerId.set(null);
    void this.archive();
  }

  /** The mail in the reader, as it stands now (its body may still come). */
  readonly readerMail = computed(() => {
    const id = this.readerId();
    return id === null ? null : this.mails().find((mail) => mail.id === id) ?? this.threadPage()?.mails.find((mail) => mail.id === id) ?? null;
  });

  /**
   * A card's words (UX round, point 2): a Meldingen card its one-line reading first; a laid-out mail its own words with
   * its own line breaks (blank lines as one break), about 400 characters (the card shows four lines, then "Lees meer").
   * A shell's words are its preview; the own text takes over once the body is read.
   */
  cardWords(item: MailItem): string {
    const words = (item.signature ? item.text.replace(item.signature, '') : item.text)
      .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();
    if (item.card === 'notice' && item.mail.summary) return item.mail.summary;
    if (!words) return item.mail.summary ?? '';
    return words.length > CARD_CHARS ? `${words.slice(0, CARD_CHARS).replace(/\s+\S*$/, '')}…` : words;
  }
}

const REMIND_DAYS: readonly { id: string; label: string; days: number }[] = [
  { id: 'd1', label: 'Morgen', days: 1 }, { id: 'd3', label: 'Over 3 dagen', days: 3 }, { id: 'd7', label: 'Over een week', days: 7 },
  { id: 'd14', label: 'Over twee weken', days: 14 },
];

/**
 * Whether all that a bubble's clamp hides is its sign-off (review EYE-5): the writer's words end within the clamp.
 * Then the bubble is drawn whole, so "Lees meer" never opens only "Groeten, Griet" nor cuts the last real line.
 */
function onlySignOffBeyond(text: HTMLElement): boolean {
  /* The sign-off: the marked parts that end the text, over its last paragraphs (a signature with blank lines); the time's space aside. */
  let signOff: Element | null = null;
  outer: for (let para = text.lastElementChild; para; para = para.previousElementSibling) {
    for (let node = para.lastChild; node; node = node.previousSibling) {
      if (node instanceof Element && node.classList.contains('mb__soft')) signOff = node;
      else if (!(node instanceof Element && node.classList.contains('mb__space')) && node.nodeType !== Node.COMMENT_NODE && node.textContent?.trim()) break outer;
    }
  }
  if (!signOff) return false;
  const words = document.createRange();
  words.setStart(text, 0);
  words.setEndBefore(signOff);
  let bottom = Number.NEGATIVE_INFINITY;
  for (const rect of words.getClientRects()) if (rect.height > 0) bottom = Math.max(bottom, rect.bottom);
  return bottom > Number.NEGATIVE_INFINITY && bottom <= text.getBoundingClientRect().top + text.clientHeight + 1;
}

/** A page as the screen reads it: a list the server left out counts as empty. */
function tidy(detail: ChatDetail): ChatDetail {
  return {
    ...detail, messages: detail.messages ?? [], moments: detail.moments ?? [], notes: detail.notes ?? [], tasks: detail.tasks ?? [], emails: detail.emails ?? [],
    senders: detail.senders ?? [], subjects: detail.subjects ?? [],
  };
}

const unreadIn = (mails: readonly ChatMessage[]): number => mails.filter((mail) => mail.unread && mail.direction === 'IN').length;

/** A mail without what only arrives with its body: what a shell and the whole mail have in common. */
function shellOf(mail: ChatMessage): string {
  return JSON.stringify({
    ...mail, bodyLoaded: false, bodyReady: true, bodyHtml: null, bodyText: null, quotedText: null, hasQuote: false, attachments: [], ownText: null,
    signatureText: null, footerText: null, chain: [],
  });
}

/**
 * The mail to show after a re-read: the object that was shown when nothing in it changed (its bubble is not drawn
 * again), and a body that was read before stays when the fresh page brings the mail as a shell.
 */
function mergeMail(shown: ChatMessage | undefined, fresh: ChatMessage): ChatMessage {
  if (!shown) return fresh;
  if (fresh.bodyLoaded) return JSON.stringify(shown) === JSON.stringify(fresh) ? shown : fresh;
  if (shellOf(shown) === shellOf(fresh)) return shown;
  if (!shown.bodyLoaded) return fresh;
  return {
    ...fresh, bodyLoaded: true, bodyReady: shown.bodyReady, bodyHtml: shown.bodyHtml, bodyText: shown.bodyText, quotedText: shown.quotedText,
    hasQuote: shown.hasQuote, attachments: shown.attachments, ownText: shown.ownText, signatureText: shown.signatureText, footerText: shown.footerText,
    chain: shown.chain, chainState: shown.chainState,
  };
}

/** The moments of two pages as one list, oldest first, each once (a fresh one replaces the one shown). */
function mergeMoments(shown: InboxMoment[], fresh: InboxMoment[]): InboxMoment[] {
  if (!fresh.length) return shown;
  const byKey = new Map(shown.map((moment) => [moment.key, moment]));
  let changed = false;
  for (const moment of fresh) {
    const before = byKey.get(moment.key);
    if (before && JSON.stringify(before) === JSON.stringify(moment)) continue;
    byKey.set(moment.key, moment);
    changed = true;
  }
  return changed ? [...byKey.values()].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0)) : shown;
}
