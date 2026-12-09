import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input,
  output, signal, untracked, viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import {
  ChatApi, chatKeyOfParty, parseChatKey, type ChatDetail, type ChatKey, type ChatMessage, type ChatRow, type ChatSendResult, type ChatUndo,
} from '../../core/api/chat-api';
import { ContactsApi, type Contact, type ContactInput } from '../../core/api/contacts-api';
import { CrmApi } from '../../core/api/crm-api';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import {
  InboxApi, type InboxAttachment, type InboxMoment, type InboxNote, type InboxPartyType, type InboxRemember, type InboxSuggestion, type InboxTask,
} from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { formatBytes } from '../../shared/format-bytes';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { Ui, escapeHtml } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { CustomerSheet } from '../customers/customer-sheet';
import { ChatComposer } from './chat-composer';
import { guessLanguage, sameText } from './chat-language';
import { ChatReader } from './chat/chat-reader';
import { ChatDrafts } from './data/chat-drafts';
import { MailOutbox, type OutboxEntry } from './data/mail-outbox';
import { NOTE_ICON, NOTE_LABEL, firstName, taskWhen, telHref, type TemplateFacts } from './crm-model';
import { CrmAiSheet, CrmNoteSheet, CrmTaskSheet } from './crm-sheets';
import { InboxAvatar } from './inbox-avatar';
import { InboxBody } from './inbox-body';
import { InboxLinkSheet } from './inbox-link-sheet';
import {
  attachmentIcon, clockTime, dayLabel, dayOf, dayWords, documentWord, euroWords, momentFacts, momentIcon, momentNote, momentRoute, momentTitle, momentTone,
  parseAddresses, partyRoute, restatesSubject, shiftDay, shortName, todayIso, workday,
} from './inbox-model';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';

/** One mail as the chat draws it. */
interface MailItem {
  type: 'mail';
  key: string;
  mail: ChatMessage;
  /** The day line above it, when this mail is the first of its day. */
  day: string | null;
  /** The subject line above it, when this mail belongs to another conversation than the mail before. */
  subject: string | null;
  /** The "Nieuw" line above it: the first mail that was unread when the chat opened. */
  fresh: boolean;
  /** The sender's name above an incoming bubble, when it is another person than the bubble before. */
  from: string | null;
  /** "aan A, B · cc C": only when the mail went to more than one address. */
  to: string | null;
  time: string;
  /** A laid-out mail (tables) takes the chat's width instead of a bubble's. */
  wide: boolean;
  /** What the mail asks, in one Dutch line (the automatic reading): shown under a mail that is not Dutch, when it says more than the subject. */
  gist: string | null;
  /** The files a reader can take; pictures drawn inside the text are not listed again, nor the PDF of a document card. */
  files: InboxAttachment[];
  /** A mail the ERP sent with a document: drawn as the document's card instead of the whole mail. */
  doc: DocCard | null;
}

/** The card of a mail the ERP sent with a document: "Offerte ENR-2026-0002 · € 4.505,69", then "PDF · Openen in het ERP". */
interface DocCard {
  id: number;
  number: string;
  title: string;
}

/** One step the ERP took with this party (a document sent, a website request, a payment), between the mails. */
interface MomentItem {
  type: 'moment';
  key: string;
  moment: InboxMoment;
  day: string | null;
  time: string;
  title: string;
  facts: string;
  note: string | null;
  icon: string;
  tone: string;
  route: { path: string; query: Record<string, string> } | null;
  /** The pill has a second line to open (facts, a note, the document). */
  more: boolean;
}

/** An internal note written in this chat: ours alone, never sent. */
interface NoteItem {
  type: 'note';
  key: string;
  note: InboxNote;
  day: string | null;
  time: string;
  title: string;
  icon: string;
}

/** A follow-up task that hangs on this chat, at the moment it was made. */
interface TaskItem {
  type: 'task';
  key: string;
  task: InboxTask;
  day: string | null;
  time: string;
  facts: string;
}

type ChatItem = MailItem | MomentItem | NoteItem | TaskItem;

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

/** What a bubble shows of its Dutch reading: the text in place of the mail's own (null: the mail itself), and its toggle's word. */
interface DutchView {
  text: string | null;
  toggle: 'Origineel' | 'Vertaling' | null;
}

const NO_DUTCH: DutchView = { text: null, toggle: null };

/** A second menu of the "…" (Herinner mij, Vertalen, Koppeling, Toegewezen aan): its parent's id, where the first stood. */
interface SubMenu {
  id: string;
  title: string;
  anchor: MenuPoint | null;
}

/**
 * "Nu vertalen" (dutch) or "Origineel tonen" (original) per chat, for as long as the app stays open; a chat without
 * one follows its own "Altijd vertalen".
 */
const SHOWN_LANGUAGE = new Map<ChatKey, 'dutch' | 'original'>();

/** A telephone or website from an unknown sender's signature, to tap. */
interface Find { key: string; icon: string; label: string; href: string; external: boolean }

type CustomerPrefill = Partial<Pick<Customer, 'company' | 'contact' | 'email' | 'phone' | 'vatNumber'>>;

/** How far above and below the view a mail counts as near: its body is asked for and its frame made. */
const NEAR_MARGIN = '600px 0px';
/** How long the view keeps to its place (the newest mail, "Nieuw", a mail that was asked for) while the mails find their height. */
const STICK_MS = 2500;
/** Under this height in sight the writing bar keeps lower caps (a phone held sideways, a keyboard up). */
const SHORT_VIEW = 520;
/** A moment of a document within this time of the mail the ERP sent it with is that mail: its card says it already. */
const DOC_MOMENT_MS = 15 * 60_000;

/**
 * One chat: every mail with one correspondent in one view, with the writing bar under it (round 7; Emre, 2026-12-07:
 * "het moet echt gelijk whatsapp zijn", "alles aanelkaar wiren"). The correspondent is the customer, supplier,
 * prospect or contact the mail is linked to, else the address of someone nobody linked yet. Gmail threads stay what
 * is stored and what an answer goes into; where the conversation changes a small line names the subject.
 *
 * Inputs: `chatKey` (required), `preview` (the row as the list knows it, shown while the chat loads), `focusMessage`
 * (a mail to go to: a search hit or an old link), `writing` (put the cursor in the writing bar when the chat opens:
 * a new chat), `ownMore` (a layout without a page bar for this chat: the head then carries the name and the "…").
 * Outputs: `changed` (the chat as a list row: once it is read in, and after anything changed), `moved` (the chat's
 * key changed, e.g. after linking: the host goes to the new key), `closed` (the chat asks to be left).
 * Methods the host calls: `refresh()` (something changed on the server), `focusComposer()`, `archive()`,
 * `openMore(event)`, `openWho()`, `openCard()`, `whoLine(row)`, and the "…" as rows for its own bar: `moreItems()`
 * (three groups; Herinner mij, Vertalen, Koppeling and Toegewezen aan carry their choices as `children`) with
 * `pickMore(id)`, which takes every id of those rows and their children, and 'archive' and 'restore'.
 *
 * One header (round 8): on a phone the page's bar names the chat (the name, the who-line, the card), so the chat draws
 * no head of its own there. Beside the list and on a desk the head stays: who it is, Afgehandeld and the "…".
 *
 * Reading. Theirs left, ours right, a line per day, "Nieuw" above the first unread mail, the sender's name only where
 * more than one person writes, and a subject line only where the subject changes; what the ERP did with the
 * relation, our notes and tasks stand between the mails at their moment. The chat opens at the mail that was asked
 * for, else at "Nieuw", else at its newest mail, and marks itself read. Only the newest page is read in; older mails
 * follow while scrolling up, with the reader's place kept. A mail is a shell with its first words until its bubble
 * comes near the view: then its body is asked for (a few at a time) and its frame made. An unchanged mail keeps its
 * object over every re-read, so no frame is written twice. When the mail shown leaves the chat's key (the automatic
 * reading or a colleague linked it to a relation, unlinked it, removed the relation) the chat follows its newest mail
 * to where it went, with what was being written.
 * Two ways of scrolling: inside the host's `.ibx-pane` (a desk, the Duo held sideways) with the writing bar sticky at
 * its foot, or with the window (a phone) with the bar fixed above the keyboard. The measures the layout needs go down
 * as custom properties on this element (see `fit()`).
 * Under the newest mail stands what is true of the chat right now: Afgehandeld and the reminder as quiet words,
 * "Automatisch gekoppeld" with "Klopt niet" (which takes off only what the automatic reading linked), and for an
 * address nobody linked yet one quiet line: who it resembles with one tap to link it, else Koppelen and Nieuw
 * contact. The chat opens there, so it is in sight without a place of its own above the mails.
 * Their mail in Dutch (round 8: one chat-wide choice, no button per mail): with "Nu vertalen" (this chat, while the
 * app stays open) or "Altijd vertalen" a mail that does not read as Dutch (its own words, else the chat's language; a
 * chat whose language nobody knows counts too, and the server says when a mail was Dutch after all) shows its Dutch
 * reading in place of its own text, with one quiet word to see the original. Missing readings are asked as the mails
 * come near the view, two at a time; they stream in and the server keeps them.
 * Calm (Emre: "vol text"): a mail the ERP sent with a document is that document's card, its whole mail one tap away
 * in a reader sheet; the ERP's own moment of it is not drawn again. Moments are small pills that open a second line,
 * notes a slim tinted line. Automatic mail (Meldingen) reads as a page: full width, the sender over each mail.
 * The rules live in inbox-chat.scss and chat-calm.scss, under app-inbox-chat and its wrapper .ibx-ch (encapsulation
 * off, like the list).
 */
@Component({
  selector: 'app-inbox-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    RouterLink, Icon, Skeleton, LoadError, ContextMenu, InboxAvatar, InboxBody, ChatComposer, InboxLinkSheet, CustomerSheet, ContactSheet,
    CrmNoteSheet, CrmTaskSheet, CrmAiSheet, ChatReader,
  ],
  host: { '[class.is-paned]': 'paned()' },
  templateUrl: './inbox-chat.html',
  styleUrls: ['./inbox-chat.scss', './chat-calm.scss'],
})
export class InboxChat {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  private readonly api = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly contacts = inject(ContactsApi);
  private readonly auth = inject(Auth);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly drafts = inject(ChatDrafts);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly composer = viewChild(ChatComposer);
  private readonly head = viewChild<ElementRef<HTMLElement>>('head');

  readonly chatKey = input.required<ChatKey>();
  readonly preview = input<ChatRow | null>(null);
  readonly focusMessage = input<number | null>(null);
  readonly writing = input(false);
  readonly ownMore = input(false);
  readonly changed = output<ChatRow>();
  readonly moved = output<ChatKey>();
  readonly closed = output<void>();
  /* LEGACY r9 (web-architecture 11.2, frozen interface 4.14): the head's back chevron (one pane) and its name area (the card drawer). */
  readonly back = output<void>();
  readonly card = output<void>();
  /** LEGACY r9: one pane (the back chevron shows), and the chat's open sends (plain lines above the bar, with their undo). */
  private readonly layout = inject(MailLayout);
  readonly outbox = inject(MailOutbox);
  readonly onePane = computed(() => this.layout.panes() === 1);
  readonly outboxLines = computed<readonly OutboxEntry[]>(() => this.outbox.pending(this.detail()?.chat.key ?? this.chatKey()));

  /** The chat as the server last gave its newest page: who it is with, and what only that page carries. */
  readonly detail = signal<ChatDetail | null>(null);
  /** Every mail read in so far, oldest first: the newest page and the older ones fetched while scrolling up. */
  private readonly mails = signal<ChatMessage[]>([]);
  private readonly moments = signal<InboxMoment[]>([]);
  /** Asks the page before the oldest mail shown; null when there is none. */
  readonly olderCursor = signal<string | null>(null);
  /** Reading older mails failed: they wait for a press instead of trying again by themselves. */
  readonly olderFailed = signal(false);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** The first mail that was unread when the chat opened: "Nieuw" stands above it until another chat opens. */
  private readonly firstUnread = signal<number | null>(null);
  /** The mail a search hit or an old link pointed at: marked for a moment. */
  readonly marked = signal<number | null>(null);
  /** The mails whose bubble came near the view: their frame may be made. */
  readonly seen = signal<ReadonlySet<number>>(new Set<number>());
  /** Mails in Dutch asked for here, by mail id (the ones the server kept come with the mail). */
  private readonly translations = signal<Readonly<Record<number, Translation>>>({});
  /** This chat's "Nu vertalen" (dutch) or "Origineel tonen" (original) while the app stays open; null follows "Altijd vertalen". */
  private readonly shownLanguage = signal<'dutch' | 'original' | null>(null);
  /** The mails whose bubble shows the other language than the chat does (a tap on "Origineel" or "Vertaling"). */
  private readonly flipped = signal<ReadonlySet<number>>(new Set<number>());
  readonly downloading = signal<number | null>(null);
  /** The moment whose document PDF is being made ('x' and a mail's id: a document card's). */
  readonly pdfLoading = signal<string | null>(null);
  /** false: closed; null: the phone's sheet; a point: the desk popover. */
  readonly moreMenu = signal<MenuPoint | null | false>(false);
  /** A second menu of the "…", one at a time: in its place, never over it. */
  readonly subMenu = signal<SubMenu | null>(null);
  /** The moment pill whose second line is open. */
  readonly openMoment = signal<string | null>(null);
  /** Someone else's note, opened to read whole (one's own opens its sheet). */
  readonly openNote = signal<number | null>(null);
  /** The mail shown whole in the reader sheet (a document card's "Toon volledige mail"). */
  readonly readerId = signal<number | null>(null);
  readonly linkOpen = signal(false);
  /** The note being written or changed, and the task; null when closed. */
  readonly noteSheet = signal<{ note: InboxNote | null } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null } | null>(null);
  /** The summary Claude wrote, in its sheet; null when closed. */
  readonly aiSheet = signal<{ threadId: number; loading: boolean; text: string; error: string | null; truncated: boolean; keeping: boolean } | null>(null);
  readonly customerSheet = signal<{ customer: Customer | null; countries: Country[]; prefill: CustomerPrefill | null } | null>(null);
  readonly contactSheet = signal<{ contact: Contact | null; prefill: Partial<ContactInput> | null } | null>(null);
  readonly now = signal(Date.now());
  /** Measured: whether the chat scrolls inside the host's pane; null until the first measure. */
  private readonly inPane = signal<boolean | null>(null);
  /**
   * The chat scrolls inside the host's pane (a desk, the Duo held sideways); false: the window scrolls (a phone).
   * Until it is measured, a desk or a host that wants the chat's own "…" (beside the list) counts as a pane: the
   * writing bar must not stand fixed over the list for a frame.
   */
  readonly paned = computed(() => this.inPane() ?? (this.desktop.active() || this.ownMore()));

  private readonly loaded = computed(() => this.detail() !== null);
  /** The server has a key for Claude: without one none of its help is offered. */
  readonly aiAvailable = computed(() => this.store.summary()?.aiAvailable === true);
  /** Who the chat is with: as the server says once it is read in, as the list's row says until then. */
  readonly row = computed<ChatRow | null>(() => {
    const preview = this.preview();
    return this.detail()?.chat ?? (preview && preview.key === this.chatKey() ? preview : null);
  });
  /** A phone whose page bar already names the chat (the name, who it is, the card): the chat draws no head of its own. */
  readonly slim = computed(() => !this.desktop.active() && !this.ownMore());
  /** Automatic mail nobody answers (Meldingen): read as a page, without bubbles and without a writing bar. */
  readonly reading = computed(() => {
    const detail = this.detail();
    return !!detail && detail.chat.kind !== 'CONVERSATION' && !detail.canSend;
  });
  /** Their mail shows in Dutch: "Nu vertalen" for this chat, else its "Altijd vertalen" (unless "Origineel tonen"). */
  readonly showDutch = computed(() => {
    const shown = this.shownLanguage();
    return shown === 'dutch' || (shown === null && this.detail()?.autoTranslate === true);
  });
  /** The rows of the second menu that is open: its parent's children, as they stand now. */
  readonly subItems = computed<ContextMenuItem[]>(() => {
    const id = this.subMenu()?.id;
    return id ? this.moreItems().find((item) => item.id === id)?.children ?? [] : [];
  });
  /** The mail in the reader sheet, as it stands now (its body may still come). */
  readonly readerMail = computed(() => {
    const id = this.readerId();
    return id === null ? null : this.mails().find((mail) => mail.id === id) ?? null;
  });
  /** A phone whose page scrolls: the writing bar is fixed to the window's foot. */
  readonly fixedBar = computed(() => !this.desktop.active() && !this.paned());
  /** Little height in sight (a phone held sideways, a keyboard up): the writing bar keeps lower caps. */
  readonly short = signal(false);
  /** The language the chat has (the automatic reading, the rules, the relation; two letters); null while nobody knows. */
  private readonly language = computed(() => this.detail()?.chat.language?.toLowerCase() || null);
  /**
   * The language the other side writes in: the chat's own, else what their newest mails read as (an old chat whose
   * short mails the server could not place). Vertaal in the writing bar goes straight to it; null while nobody can tell.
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

  /**
   * The mails with what stands between them: day lines, the subject where it changes, "Nieuw", a name where the
   * sender changes in a chat where more than one person writes (as in WhatsApp's groups: with one person every bubble
   * on the left is theirs), and what the ERP did with this party, our notes and our tasks, each at its moment.
   * Anything that is not a mail ends a run of one sender: the next bubble names its sender again. A conversation under
   * the same subject as the one before gets no line, nor does a subject that is only the mail's own first words (a
   * first mail whose subject the server made from its text). A mail the ERP sent with a document is that document's
   * card, and the ERP's moment of it (within a quarter of an hour) is not drawn again. Automatic mail names its
   * sender over every mail (it reads as a page).
   */
  readonly items = computed<ChatItem[]>(() => {
    const detail = this.detail();
    if (!detail) return [];
    const mails = this.mails();
    const moments = this.moments();
    const now = this.now();
    const fresh = this.firstUnread();
    const page = this.reading();
    const named = page || new Set(mails.filter((mail) => mail.direction === 'IN').map(personOf)).size > 1;
    /* Notes and tasks from before the oldest mail read in wait for the page they belong to: above mails they have not
       met yet they would stand in the wrong place. */
    const from = this.olderCursor() && mails.length ? Date.parse(mails[0].sentAt) || 0 : Number.NEGATIVE_INFINITY;
    const sent = mails.filter((mail) => mail.direction === 'OUT' && mail.erpDocumentId !== null);
    const told = (moment: InboxMoment): boolean => moment.documentId !== null && sent.some((mail) => mail.erpDocumentId === moment.documentId
      && Math.abs((Date.parse(mail.sentAt) || 0) - (Date.parse(moment.at) || 0)) <= DOC_MOMENT_MS);
    const all: { at: number; mail?: ChatMessage; moment?: InboxMoment; note?: InboxNote; task?: InboxTask }[] = [
      ...mails.map((mail) => ({ at: Date.parse(mail.sentAt) || 0, mail })),
      ...moments.filter((moment) => !told(moment)).map((moment) => ({ at: Date.parse(moment.at) || 0, moment })),
      ...detail.notes.map((note) => ({ at: Date.parse(note.at) || 0, note })),
      ...detail.tasks.map((task) => ({ at: Date.parse(task.createdAt) || 0, task })),
    ];
    const entries = all.filter((entry) => !!entry.mail || entry.at >= from);
    /* A stable sort: mails keep their order among themselves, and a mail goes before a moment of the same instant. */
    entries.sort((a, b) => a.at - b.at);
    let day = '';
    let sender = '';
    let thread: number | null = null;
    let topic = '';
    return entries.map((entry): ChatItem => {
      const at = entry.mail?.sentAt ?? entry.moment?.at ?? entry.note?.at ?? entry.task!.createdAt;
      const entryDay = dayOf(at);
      const newDay = entryDay !== day;
      day = entryDay;
      const dayText = newDay ? dayLabel(entryDay, now) || null : null;
      if (entry.moment) {
        const moment = entry.moment;
        sender = '';
        const facts = momentFacts(moment);
        const note = momentNote(moment);
        const route = momentRoute(moment);
        return {
          type: 'moment', key: 'm' + moment.key, moment, day: dayText, time: clockTime(moment.at), title: momentTitle(moment), facts, note,
          icon: momentIcon(moment), tone: momentTone(moment), route, more: !!(facts || note || route || moment.documentId !== null),
        };
      }
      if (entry.note) {
        const note = entry.note;
        sender = '';
        return { type: 'note', key: 'n' + note.id, note, day: dayText, time: clockTime(note.at), title: `${NOTE_LABEL[note.kind]} · ${note.by}`, icon: NOTE_ICON[note.kind] };
      }
      if (entry.task) {
        const task = entry.task;
        sender = '';
        const when = task.doneAt ? 'Klaar' : taskWhen(task, now);
        return {
          type: 'task', key: 'k' + task.id, task, day: dayText, time: clockTime(task.createdAt),
          facts: [when, task.assigneeName].filter(Boolean).join(' · '),
        };
      }
      const mail = entry.mail!;
      const who = mail.direction === 'OUT' ? '\u0000us' : personOf(mail);
      const turn = mail.threadId !== thread;
      thread = mail.threadId;
      const name = named && mail.direction === 'IN' && (page || who !== sender || newDay || turn) ? mail.from.name || mail.from.email : null;
      sender = who;
      let subject: string | null = null;
      if (turn) {
        const text = (mail.subject ?? '').trim();
        const bare = bareSubject(text);
        if (bare !== topic && !opensWith(text, mail)) subject = text || '(geen onderwerp)';
        topic = bare;
      }
      const doc = mail.direction === 'OUT' && mail.erpDocumentId !== null ? docCard(mail, moments) : null;
      /* The document's own PDF is the card's: it is not listed again. */
      const own = doc ? `${doc.number}.pdf`.toLocaleLowerCase('en') : null;
      return {
        type: 'mail', key: 'x' + mail.id, mail, day: dayText, subject, fresh: mail.id === fresh,
        from: name, to: toLine(mail), time: clockTime(mail.sentAt), wide: !!mail.bodyHtml && /<table\b/i.test(mail.bodyHtml),
        /* The one Dutch line of the automatic reading, under a mail that is not Dutch, when it says more than the subject. */
        gist: mail.direction === 'IN' && mail.summary && !restatesSubject(mail.summary, mail.subject) && this.foreignMail(mail) === true ? mail.summary : null,
        files: (mail.attachments ?? []).filter((file) => !file.inline && file.fileName.toLocaleLowerCase('en') !== own),
        doc,
      };
    });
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
    /* The person who signed the newest mail, else the person it came from, else the contact person the ERP has. */
    const person = chat.counterpartName && chat.counterpartName !== chat.counterpartEmail && chat.counterpartName !== chat.party?.name ? chat.counterpartName : '';
    return {
      name: firstName(detail.insight?.found?.person) || firstName(person) || detail.partyContact || '',
      company: chat.party?.name ?? detail.insight?.found?.company ?? '', number, me,
    };
  });

  /** Counts up with every chat and every full load: a page that comes back for another one is dropped. */
  private version = 0;
  /**
   * Counts up with every other chat only. What belongs to a mail (its body, its translation) or to the chat (Claude's
   * summary) stays good when the same chat is read in again to reach another mail; only another chat drops it.
   */
  private chat = 0;
  /** Counts up with every read of older mails: the one that ends last lets go of the flag that keeps a second one out. */
  private olderToken = 0;
  /** The chat this one moved to by itself (its mail went there): says so once it is read in. */
  private arriving: ChatKey | null = null;
  /** The key the host was asked to go to and has not reached yet: no re-read of the old key meanwhile. */
  private movingTo: ChatKey | null = null;
  /** The language each mail reads as, by its object (an unchanged mail keeps its object, and so its guess). */
  private readonly guesses = new WeakMap<ChatMessage, string | null>();
  private destroyed = false;
  /** One quiet re-read at a time; a second request while it runs is made up for right after it. */
  private refreshing = false;
  private refreshAgain = false;
  /** Counts what this screen changed itself (a sent mail, read, a note): a re-read that was asked before it may be older than the screen. */
  private edits = 0;
  /** The newest page as the server last gave it: a re-read that says the same changes nothing. */
  private lastJson = '';
  /** Until when the view keeps to its place while the mails find their height. */
  private stickUntil = 0;
  /** The mail the view goes to (a search hit, an old link); null goes to "Nieuw" or the newest mail. */
  private goal: number | null = null;
  /** The view goes to the newest mail, also when a "Nieuw" line stands above it. */
  private toNewest = false;
  /** The view stands where the chat opens: only then may scrolling near the top read older mails. */
  private positioned = false;
  private loadingOlder = false;
  /** Someone marked the chat unread by hand: it stays so until it is opened again. */
  private keepUnread = false;
  /** The mails whose bubble is near the view right now. */
  private readonly nearNow = new Set<number>();
  /** How often the server answered a mail's body as not readable. */
  private readonly attempts = new Map<number, number>();
  /** The chat a batch of bodies is on its way for; null when none is. */
  private fetching: number | null = null;
  /** Calls for bodies that got no answer in a row (no connection): the next waits longer, up to half a minute. */
  private bodiesFailed = 0;
  /** Until when (ms) no body is asked after a call without answer. */
  private bodiesWait = 0;
  private bodiesRetry: ReturnType<typeof setTimeout> | undefined;
  private translating = 0;
  /** A translation asked by "Altijd vertalen" failed: no more are asked by themselves in this chat. */
  private autoPaused = false;
  private readonly streamed = new Map<number, string>();
  private streamFrame = 0;
  private near: IntersectionObserver | null = null;
  private nearRoot: HTMLElement | null = null;
  /** Without scroll anchoring in the browser the chat keeps the reader's place itself when a mail above grows. */
  private sizes: ResizeObserver | null = null;
  private heights = new WeakMap<Element, number>();
  private whole: ResizeObserver | null = null;
  private fitFrame = 0;
  /** The frame that is waiting was asked by the window or the keyboard (not by the chat's own size). */
  private fitViewport = false;
  private barHeight = 0;
  /** How tall the host's page bar above the chat is on a phone (0 without one). */
  private barTop = 0;
  private keyboard = 0;
  private pane: HTMLElement | null = null;
  /**
   * Whether the reader stood at the newest mail at the last scroll: read before the window changes (a turn, a
   * keyboard), so the newest mail stays in sight after it. A chat opens at its newest mail.
   */
  private wasAtEnd = true;
  private scrollFrame = 0;
  /** An invisible box as tall as the bottom inset (--safe-b), to read it in pixels. */
  private insetProbe: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const key = this.chatKey();
      untracked(() => {
        this.movingTo = null;
        /* The chat already stands under this key (a first mail linked it, the host followed `moved`): no empty screen, a quiet re-read. */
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
    /* A new chat: the cursor stands in the writing bar. */
    effect(() => {
      if (this.writing() && this.loaded()) untracked(() => this.focusComposer());
    });
    /* A text chosen elsewhere for this chat (a reminder on Opvolgen, a mail started from a relation's card). */
    effect(() => {
      if (this.store.pendingInsert() && this.loaded()) untracked(() => this.takePending());
    });
    /* Whatever is drawn is watched: which mails are near the view, and (without scroll anchoring) how tall they are. */
    effect(() => {
      this.items();
      this.olderCursor();
      if (!this.loaded()) return;
      untracked(() => afterNextRender(() => this.watch(), { injector: this.injector }));
    });
    void this.store.loadTemplates();

    afterNextRender(() => {
      window.addEventListener('resize', this.onViewport);
      window.addEventListener('online', this.onOnline);
      window.visualViewport?.addEventListener('resize', this.onViewport);
      window.visualViewport?.addEventListener('scroll', this.onViewport);
      /* The window's scroll and the pane's (scroll events do not bubble: caught on the way down). */
      document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      if (typeof ResizeObserver !== 'undefined') {
        /* The chat grew or shrank (a short chat on a phone has room under it that the writing bar may use): measured on the next frame, never inside the observer's own round. */
        this.whole = new ResizeObserver(() => this.fitSoon());
        this.whole.observe(this.host.nativeElement);
      }
      this.fit();
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.version++;
      this.chat++;
      clearTimeout(this.bodiesRetry);
      window.removeEventListener('resize', this.onViewport);
      window.removeEventListener('online', this.onOnline);
      window.visualViewport?.removeEventListener('resize', this.onViewport);
      window.visualViewport?.removeEventListener('scroll', this.onViewport);
      document.removeEventListener('scroll', this.onScroll, { capture: true });
      this.pane?.removeEventListener('pointerdown', this.onPanePress);
      this.insetProbe?.remove();
      cancelAnimationFrame(this.fitFrame);
      cancelAnimationFrame(this.scrollFrame);
      cancelAnimationFrame(this.streamFrame);
      this.near?.disconnect();
      this.sizes?.disconnect();
      this.whole?.disconnect();
    });
  }

  /* ------------------------------------------------------------ loading */

  /** Another chat: an empty screen with the list's row in its head, then its newest page. */
  private open(): void {
    this.detail.set(null);
    this.mails.set([]);
    this.moments.set([]);
    this.olderCursor.set(null);
    this.olderFailed.set(false);
    this.firstUnread.set(null);
    this.marked.set(null);
    this.seen.set(new Set<number>());
    this.translations.set({});
    this.shownLanguage.set(SHOWN_LANGUAGE.get(untracked(() => this.chatKey())) ?? null);
    this.flipped.set(new Set<number>());
    this.linkOpen.set(false);
    this.moreMenu.set(false);
    this.subMenu.set(null);
    this.openMoment.set(null);
    this.openNote.set(null);
    this.readerId.set(null);
    this.noteSheet.set(null);
    this.taskSheet.set(null);
    this.aiSheet.set(null);
    this.customerSheet.set(null);
    this.contactSheet.set(null);
    this.busy.set(false);
    this.chat++;
    this.nearNow.clear();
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
    this.stickUntil = 0;
    this.lastJson = '';
    this.barHeight = 0;
    this.wasAtEnd = true;
    this.near?.disconnect();
    this.near = null;
    this.sizes?.disconnect();
    this.sizes = null;
    this.heights = new WeakMap<Element, number>();
    void this.load();
  }

  /** Reads the chat's newest page, reaching back to the mail that was asked for when there is one. */
  async load(): Promise<void> {
    const key = this.chatKey();
    const version = ++this.version;
    const through = untracked(() => this.focusMessage());
    this.loading.set(true);
    this.error.set(null);
    try {
      let detail: ChatDetail;
      try {
        detail = await this.api.detail(key, through ? { through } : {});
      } catch (failure: unknown) {
        /* A mail that is not (or no longer) in this chat must not keep the chat itself shut: once more without it. */
        const status = (failure as { status?: number } | null)?.status;
        if (!through || !status || status < 400 || status >= 500) throw failure;
        if (version !== this.version || this.destroyed) return;
        detail = await this.api.detail(key);
      }
      if (version !== this.version || this.destroyed) return;
      this.show(tidy(detail), through);
      /* Another mail was asked for while this page was on its way (the next search hit): there, or read in with it. */
      const asked = untracked(() => this.focusMessage());
      if (asked !== null && asked !== through) {
        if (this.mails().some((mail) => mail.id === asked)) this.goTo(asked);
        else queueMicrotask(() => { if (!this.destroyed) void this.load(); });
      }
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed) return;
      /* Reaching back to a mail in a chat that is on screen: the chat stays, a toast says what went wrong. */
      if (this.detail()) this.ui.toast(messageOf(failure, 'Die mail kon niet worden geladen.'), 'err');
      else this.error.set(messageOf(failure, 'De chat kon niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  private show(detail: ChatDetail, focus: number | null): void {
    this.edits++;
    this.lastJson = JSON.stringify(detail);
    this.now.set(Date.now());
    this.detail.set(detail);
    /* The same chat read in again (to reach back to another mail): what was read before keeps its object and its body. */
    const known = new Map(this.mails().map((mail) => [mail.id, mail]));
    this.mails.set(detail.messages.map((mail) => mergeMail(known.get(mail.id), mail)));
    this.moments.set(detail.moments);
    this.olderCursor.set(detail.olderCursor);
    this.olderFailed.set(false);
    const unread = detail.messages.find((mail) => mail.unread && mail.direction === 'IN');
    /* "Nieuw" only when something older stands above it: one unread mail alone needs no line. */
    this.firstUnread.set(unread && (unread !== detail.messages[0] || !!detail.olderCursor) ? unread.id : null);
    this.goal = focus !== null && detail.messages.some((mail) => mail.id === focus) ? focus : null;
    this.marked.set(this.goal);
    /* Where the chat opens the mails are in view at once: their frames are made with the first paint, not a moment after it. */
    this.sawAt(this.goal ?? this.firstUnread() ?? detail.messages.at(-1)?.id ?? null);
    this.positioned = false;
    this.follow();
    /* The host hears who this is as soon as it is known: a chat opened by its address alone has no row in the list. */
    this.changed.emit(detail.chat);
    if (detail.chat.unread > 0) void this.markRead();
    /* The chat came here by itself (its mail was linked or unlinked elsewhere): one line says where it stands now. */
    if (this.arriving === detail.chat.key) this.ui.toast(detail.chat.party ? `Gekoppeld aan ${detail.chat.name}` : 'Ontkoppeld');
    this.arriving = null;
  }

  /**
   * Reads the newest page again without clearing the screen. The host asks after every change on the server, also
   * changes that are not this chat's, so this redraws only when the answer differs, keeps the mails that did not
   * change as the objects they were (their frames are not written again; a body read before stays), leaves the older
   * pages alone and leaves a round that failed to the next one.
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
      try {
        detail = tidy(await this.api.detail(shown.chat.key));
      } catch (failure: unknown) {
        /* A relation that is gone answers 404: its chat follows its mail below, or closes. */
        if ((failure as { status?: number } | null)?.status !== 404) throw failure;
      }
      if (version !== this.version || this.destroyed) return;
      /* The screen changed while the answer was on its way (a sent mail, read): that answer may be older than what
         is shown. Ask once more instead of drawing it. */
      if (edits !== this.edits) { this.refreshAgain = true; return; }
      /* Nothing that is shown is under this key any more (the automatic reading or a colleague linked the mail to a
         relation, unlinked it, removed the relation): the chat goes where its newest mail went, with what was being
         written, instead of emptying under the reader (an answer would then leave as a new conversation). */
      if (!detail || this.left(detail)) {
        if (await this.followMail(shown.chat.key, version)) return;
        if (!detail) {
          this.ui.toast('Deze chat bestaat niet meer.', 'err');
          this.closed.emit();
          return;
        }
      }
      this.merge(detail);
      /* A body that would not come before is worth asking again now that the server answers. */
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
    const shown = this.detail();
    const before = this.mails();
    const known = new Map(before.map((mail) => [mail.id, mail]));
    const page = detail.messages.map((mail) => mergeMail(known.get(mail.id), mail));
    const inPage = new Set(page.map((mail) => mail.id));
    const first = before.findIndex((mail) => inPage.has(mail.id));
    const fresh = page.filter((mail) => !known.has(mail.id));
    const atEnd = this.atEnd();
    /* With a mail in common the older pages stay above the fresh one, and what left the page's stretch (a mail that
       moved to another chat) goes; with nothing in common the chat starts again from this page. */
    const next = first >= 0 ? [...before.slice(0, first), ...page] : page;
    if (next.length !== before.length || next.some((mail, at) => mail !== before[at])) this.mails.set(next);
    if (first < 0) this.olderCursor.set(detail.olderCursor);
    const moments = first >= 0 ? mergeMoments(this.moments(), detail.moments) : detail.moments;
    const grew = moments.length > this.moments().length || detail.notes.length > (shown?.notes.length ?? 0) || detail.tasks.length > (shown?.tasks.length ?? 0);
    this.moments.set(moments);
    this.now.set(Date.now());
    this.detail.set(detail);
    if (!shown || JSON.stringify(shown.chat) !== JSON.stringify(detail.chat)) this.changed.emit(detail.chat);
    if (fresh.length) {
      /* New mail while reading: "Nieuw" moves to it, and a reader who stood at the end follows it. */
      const incoming = fresh.find((mail) => mail.direction === 'IN');
      if (incoming) this.firstUnread.set(incoming.id);
      if (atEnd) {
        this.sawAt(fresh[fresh.length - 1].id);
        this.follow(!incoming);
      }
      if (detail.chat.unread > 0 && !this.keepUnread) void this.markRead();
    } else if (atEnd && (grew || (!!shown && footOf(shown) !== footOf(detail)))) {
      /* The ERP took a step meanwhile, a colleague wrote a note, or what stands under the newest mail changed
         (Afgehandeld, a reminder, a link): a reader at the end sees it come in, nothing slides under the writing bar. */
      this.follow(true);
    }
    this.pumpTranslations();
  }

  /** The page before the oldest mail shown, with the reader's place kept. */
  async loadOlder(): Promise<void> {
    const cursor = this.olderCursor();
    const shown = this.detail();
    /* Not while the chat is read in again (the next search hit): that page brings its own cursor. */
    if (!cursor || !shown || this.loadingOlder || !this.positioned || this.loading()) return;
    const version = this.version;
    /* The page is dropped when the chat was read in again meanwhile (the next search hit), but the flag is let go of
       all the same: else no older mail would ever be read again in this chat. */
    const token = ++this.olderToken;
    let dropped = false;
    this.loadingOlder = true;
    try {
      const page = tidy(await this.api.detail(shown.chat.key, { before: cursor }));
      if (version !== this.version || this.destroyed) {
        dropped = true;
        return;
      }
      const known = new Set(this.mails().map((mail) => mail.id));
      const older = page.messages.filter((mail) => !known.has(mail.id));
      const place = this.place();
      this.mails.update((mails) => [...older, ...mails]);
      this.moments.set(mergeMoments(this.moments(), page.moments));
      /* A page that brings nothing new must not be asked for again and again. */
      this.olderCursor.set(older.length || page.olderCursor !== cursor ? page.olderCursor : null);
      this.olderFailed.set(false);
      afterNextRender(() => {
        this.keep(place);
        /* Still near the top (a page of short mails): the next page follows at once. */
        if (this.topNear()) void this.loadOlder();
      }, { injector: this.injector });
    } catch {
      if (version === this.version) this.olderFailed.set(true);
      else dropped = true;
    } finally {
      if (token === this.olderToken) {
        this.loadingOlder = false;
        /* A dropped page leaves the line at the top asking: the observer does not say so again while it stays in
           sight, and the read-in that dropped it may have looked while this flag still kept it out. */
        if (dropped) setTimeout(() => { if (!this.destroyed && this.topNear()) void this.loadOlder(); });
      }
    }
  }

  retryOlder(): void {
    this.olderFailed.set(false);
    void this.loadOlder();
  }

  /* ------------------------------------------------------------ bodies on demand */

  /** Watches what is drawn: which bubbles are near the view, the line that asks for older mails, and the bubbles' heights. */
  private watch(): void {
    if (this.destroyed) return;
    const root = this.scroller();
    if (typeof IntersectionObserver !== 'undefined') {
      if (!this.near || this.nearRoot !== root) {
        this.near?.disconnect();
        this.nearNow.clear();
        this.nearRoot = root;
        this.near = new IntersectionObserver((entries) => this.sighted(entries), { root, rootMargin: NEAR_MARGIN });
      }
    }
    if (!this.sizes && !ANCHORED && typeof ResizeObserver !== 'undefined') this.sizes = new ResizeObserver((entries) => this.resized(entries));
    for (const element of this.host.nativeElement.querySelectorAll<HTMLElement>('.ibx-chat > :is(.ibx-b, .ibx-m, .ibx-n, .ibx-older)')) {
      if (element.classList.contains('ibx-b') || element.classList.contains('ibx-older')) {
        if (this.near) this.near.observe(element);
        /* A browser without the observer reads every mail in at once. */
        else if (element.dataset['mail']) this.sight(Number(element.dataset['mail']), true);
      }
      if (!element.classList.contains('ibx-older')) this.sizes?.observe(element);
    }
    if (!this.near) {
      this.seen.set(new Set(this.nearNow));
      this.pumpBodies();
      this.pumpTranslations();
    }
    this.fit();
  }

  /** The mails around one the view is about to stand at count as seen before the observer says so. */
  private sawAt(id: number | null): void {
    const mails = this.mails();
    const at = id === null ? -1 : mails.findIndex((mail) => mail.id === id);
    if (at < 0) return;
    const seen = new Set(this.seen());
    for (const mail of mails.slice(Math.max(0, at - 6), at + 7)) seen.add(mail.id);
    this.seen.set(seen);
  }

  private sight(id: number, near: boolean): void {
    if (near) this.nearNow.add(id);
    else this.nearNow.delete(id);
  }

  private sighted(entries: IntersectionObserverEntry[]): void {
    let older = false;
    let added: Set<number> | null = null;
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      if (element.classList.contains('ibx-older')) {
        older = entry.isIntersecting;
        continue;
      }
      const id = Number(element.dataset['mail']);
      if (!id) continue;
      this.sight(id, entry.isIntersecting);
      if (entry.isIntersecting && !this.seen().has(id)) (added ??= new Set(this.seen())).add(id);
    }
    if (added) this.seen.set(added);
    if (older) void this.loadOlder();
    this.pumpBodies();
    this.pumpTranslations();
  }

  /**
   * Asks the bodies of the mails near the view that have none yet: the lowest first, at most eight mails of at most
   * six conversations a call (the server reads that many unread conversations from the mailbox at once), one call at
   * a time. A mail the server answered as not readable is asked once more, then left with its first words. A call
   * that got no answer at all (the connection dropped for a moment: a lift, Wi-Fi to 4G) counts for no mail: the
   * bodies are asked again a little later, sooner when the device is back online, and after every fresh read.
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
    this.api.bodies(want).then(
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

  /** The wait after a call without answer is over (or the device is online again): the bodies near the view are asked again. */
  private bodiesAgain(): void {
    clearTimeout(this.bodiesRetry);
    this.bodiesWait = 0;
    if (!this.destroyed) this.pumpBodies();
  }

  private readonly onOnline = (): void => this.bodiesAgain();

  /** The bodies arrived: each shell is replaced once by the whole mail. */
  private bodiesRead(asked: number[], items: ChatMessage[]): void {
    const whole = new Map(items.map((mail) => [mail.id, mail]));
    const stick = Date.now() < this.stickUntil;
    for (const id of asked) if (!whole.get(id)?.bodyLoaded) this.attempts.set(id, (this.attempts.get(id) ?? 0) + 1);
    this.mails.update((mails) => mails.map((mail) => {
      const read = whole.get(mail.id);
      if (mail.bodyLoaded || !asked.includes(mail.id)) return mail;
      if (read?.bodyLoaded) return read;
      /* Not readable, twice: the first words are all there is; said so under them, and not asked again. */
      return (this.attempts.get(mail.id) ?? 0) >= 2 ? { ...(read ?? mail), bodyLoaded: true, bodyReady: false } : mail;
    }));
    if (stick) afterNextRender(() => this.settle(), { injector: this.injector });
    this.pumpTranslations();
  }

  /* ------------------------------------------------------------ where the view stands */

  /** What scrolls the chat: the pane beside the list (a desk, the unfolded Duo held sideways), else the page. */
  private scroller(): HTMLElement | null {
    return this.host.nativeElement.closest<HTMLElement>('.ibx-pane');
  }

  /** Whether the reader stands at the newest mail (within a bubble's height of the end); `slack` is what the foot just grew by. */
  private atEnd(slack = 0): boolean {
    const pane = this.scroller();
    if (pane) return pane.scrollHeight - pane.scrollTop - pane.clientHeight - slack < 120;
    return document.documentElement.scrollHeight - window.scrollY - window.innerHeight - slack < 160;
  }

  private toEnd(): void {
    const pane = this.scroller();
    if (pane) pane.scrollTop = pane.scrollHeight;
    else window.scrollTo(0, document.documentElement.scrollHeight);
  }

  private scrollBy(distance: number): void {
    const pane = this.scroller();
    if (pane) pane.scrollTop += distance;
    else window.scrollBy(0, distance);
  }

  /**
   * The line under the chat's sticky head, in the window: what stands above it is out of the reader's sight. Never
   * higher than the top of what scrolls (a head that scrolled away with the mails on a short screen).
   */
  private topLine(): number {
    const top = this.scroller()?.getBoundingClientRect().top ?? this.barTop;
    return Math.max(top, this.head()?.nativeElement.getBoundingClientRect().bottom ?? top);
  }

  /** Whether the oldest mail shown is within reach of the view's top: time to read the page before it. */
  private topNear(): boolean {
    const line = this.host.nativeElement.querySelector('.ibx-older');
    return !!line && line.getBoundingClientRect().bottom > this.topLine() - 600;
  }

  /**
   * Goes to where the chat opens (the mail that was asked for, else "Nieuw", else the newest mail) and keeps to it
   * while the mails find their height. `newest` goes to the end whatever stands above it: after something of our own
   * was added there (a sent mail, a note), an older "Nieuw" line is not where the reader looks.
   */
  private follow(newest = false): void {
    this.toNewest = newest;
    if (newest) this.goal = null;
    this.stickUntil = Date.now() + STICK_MS;
    afterNextRender(() => {
      this.settle();
      this.positioned = true;
      /* A page that does not fill the view: the observer may have spoken before the view stood, so look once here. */
      if (this.topNear()) void this.loadOlder();
    }, { injector: this.injector });
    /* Frames and the writing bar settle a moment later than the first paint: look again a few times while following. */
    for (const delay of [120, 400, 900, 1600]) setTimeout(() => { if (!this.destroyed && Date.now() < this.stickUntil) this.settle(); }, delay);
    setTimeout(() => { if (!this.destroyed && Date.now() >= this.stickUntil) this.goal = null; }, STICK_MS + 50);
  }

  /** The mail that was asked for, else the "Nieuw" line, else the newest mail. */
  private settle(): void {
    if (this.toNewest) {
      this.toEnd();
      return;
    }
    const root = this.host.nativeElement;
    const bubble = this.goal !== null ? root.querySelector<HTMLElement>(`#ibx-m-${this.goal}`) : null;
    if (bubble) {
      const room = (this.scroller()?.clientHeight ?? window.innerHeight) * 0.6;
      bubble.scrollIntoView({ block: bubble.offsetHeight > room ? 'start' : 'center' });
      return;
    }
    const line = root.querySelector<HTMLElement>('.ibx-day--new');
    if (line) line.scrollIntoView({ block: 'start' });
    else this.toEnd();
  }

  /** A mail that is already read in (the next search hit in the same chat). */
  private goTo(id: number): void {
    this.goal = id;
    this.marked.set(id);
    this.follow();
  }

  /**
   * A mail's text found its height (a frame loaded, a picture arrived): the view keeps its place for a moment. The
   * height reaches the page with the next render, so the view is put back right after that render, before anything
   * is painted: a tall mail that grows above the newest one never shows its top for a frame.
   */
  bodySized(): void {
    if (Date.now() >= this.stickUntil) return;
    afterNextRender(() => { if (!this.destroyed && Date.now() < this.stickUntil) this.settle(); }, { injector: this.injector });
  }

  /** The reader scrolls: the view stops following. */
  @HostListener('wheel')
  @HostListener('touchmove')
  released(): void {
    this.stickUntil = 0;
    this.goal = null;
  }

  /** Scrolling with the keys counts too, outside a text field. */
  @HostListener('window:keydown', ['$event'])
  keyed(event: KeyboardEvent): void {
    if (!this.stickUntil || !['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    this.released();
  }

  /** A press on the pane itself is a press on its scroll bar. */
  private readonly onPanePress = (event: Event): void => {
    if (event.target === this.pane) this.released();
  };

  /** The first thing in the reader's sight with where it stands, to put it back there after mails were added above it. */
  private place(): { element: HTMLElement; top: number } | null {
    const line = this.topLine();
    for (const element of this.host.nativeElement.querySelectorAll<HTMLElement>('.ibx-chat > :is(.ibx-b, .ibx-m, .ibx-n)')) {
      const rect = element.getBoundingClientRect();
      if (rect.bottom > line) return { element, top: rect.top };
    }
    return null;
  }

  private keep(place: { element: HTMLElement; top: number } | null): void {
    if (!place || !place.element.isConnected || Date.now() < this.stickUntil) return;
    const moved = place.element.getBoundingClientRect().top - place.top;
    if (Math.abs(moved) >= 1) this.scrollBy(moved);
  }

  /** Without scroll anchoring: a mail above the reader's sight grew (its body came, its frame found its height), so the view moves with it. */
  private resized(entries: ResizeObserverEntry[]): void {
    const line = this.topLine();
    let shift = 0;
    for (const entry of entries) {
      const height = entry.contentRect.height;
      const before = this.heights.get(entry.target);
      this.heights.set(entry.target, height);
      if (before === undefined || before === height) continue;
      if (entry.target.getBoundingClientRect().top < line) shift += height - before;
    }
    if (shift && Date.now() >= this.stickUntil) this.scrollBy(shift);
  }

  /* ------------------------------------------------------------ the measures of the writing bar */

  private readonly onViewport = (): void => {
    this.fitSoon(true);
  };

  /** The reader scrolled (or the view was put somewhere): whether it stands at the newest mail now, once a frame. */
  private readonly onScroll = (): void => {
    if (this.scrollFrame) return;
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = 0;
      /* Not while a change of the window waits to be measured: that place is the one after the turn, not before it. */
      if (!this.destroyed && !this.fitFrame) this.wasAtEnd = this.atEnd();
    });
  };

  /** The cursor went into the writing bar or out of it (a sheet's field keeps the keyboard up): the layout follows. */
  @HostListener('focusin')
  @HostListener('focusout')
  focusMoved(): void {
    this.fitSoon();
  }

  private fitSoon(viewport = false): void {
    this.fitViewport ||= viewport;
    if (this.fitFrame) return;
    this.fitFrame = requestAnimationFrame(() => {
      this.fitFrame = 0;
      const moved = this.fitViewport;
      this.fitViewport = false;
      if (this.destroyed) return;
      /* Where the reader stood before the window changed (a turn, a keyboard coming up): a reader at the newest mail
         stays there, also while the bubbles find their new height. */
      const keep = moved && this.wasAtEnd && this.loaded();
      this.fit();
      if (keep) {
        this.toEnd();
        this.follow(true);
      }
    });
  }

  /**
   * The measures the layout needs, as custom properties on this element: how much of the keyboard reaches into the
   * chat (--ibx-kb; the bar stands on it: in a pane only the part above the pane's foot), the pane's own bottom and top
   * padding (--ibx-pane-pb: the sticky bar stays above it; --ibx-pane-pt: the sticky head covers it, so no mail shows
   * above the head), how much of the bottom inset the bar keeps clear (--ibx-safe-b: none while the keyboard is up), the
   * height in sight (--ibx-vh; the text field and the bar keep caps on it), the room the chat keeps free under its last
   * mail (--ibx-end-pad), how tall the chat is at least on a phone (--ibx-fill), where a head sticks on a phone
   * (--ibx-stick) and where a line scrolled to stops (--ibx-top: under the head, or under the page's bar on a phone,
   * where the chat has no head). The classes: is-typing while a keyboard is up, is-writing while it is up for the
   * writing bar itself (a sheet's field changes nothing of the chat's layout).
   */
  private fit(): void {
    const element = this.host.nativeElement;
    const pane = this.scroller();
    if (pane !== this.pane) {
      this.pane?.removeEventListener('pointerdown', this.onPanePress);
      pane?.addEventListener('pointerdown', this.onPanePress);
      this.pane = pane;
    }
    this.inPane.set(!!pane);
    const view = window.visualViewport;
    /* A keyboard is taller than 80 px; anything less is a bar of the browser sliding in or out. */
    const covered = !this.desktop.active() && view ? Math.round(window.innerHeight - view.height - view.offsetTop) : 0;
    this.keyboard = covered >= 80 ? covered : 0;
    const paneStyle = pane ? getComputedStyle(pane) : null;
    const paneFoot = paneStyle ? parseFloat(paneStyle.paddingBottom) || 0 : 0;
    /* What lies under a pane's foot (the window's edge below it) is not the chat's: the keyboard and the bottom inset
       count only as far as they reach above that foot. */
    const below = pane ? Math.max(0, window.innerHeight - pane.getBoundingClientRect().bottom) : 0;
    const keyboard = Math.max(0, this.keyboard - below);
    const inset = this.keyboard > 0 ? 0 : Math.max(0, this.bottomInset() - below);
    element.style.setProperty('--ibx-pane-pt', `${paneStyle ? parseFloat(paneStyle.paddingTop) || 0 : 0}px`);
    /* A phone's page scrolls with the window: the chat is at least as tall as the room the page leaves it, so a short
       chat stands at the foot, just above the writing bar, as it does in a pane. */
    const page = pane ? null : element.closest<HTMLElement>('.ios-page');
    const fill = page ? window.innerHeight - (window.scrollY + element.getBoundingClientRect().top) - (parseFloat(getComputedStyle(page).paddingBottom) || 0) : 0;
    element.style.setProperty('--ibx-fill', `${Math.max(0, Math.floor(fill))}px`);
    let room = 0;
    if (pane) {
      room = Math.max(0, keyboard - paneFoot);
    } else if (this.barHeight > 0) {
      /* The bar is fixed over the window's foot: the chat keeps as much free under its last mail as the page does not already give. */
      const under = document.documentElement.scrollHeight - (window.scrollY + element.getBoundingClientRect().bottom);
      room = Math.max(0, Math.ceil(this.barHeight + this.keyboard - under));
    }
    /* On a phone the page's bar sticks above the chat (it names the chat: there is no head of the chat's own); without one, the top inset. */
    const bar = pane ? null : this.barAbove();
    this.barTop = bar ?? 0;
    element.style.setProperty('--ibx-stick', bar === null ? 'var(--safe-t, 0px)' : `${bar}px`);
    const head = this.head()?.nativeElement;
    const top = head ? (parseFloat(getComputedStyle(head).top) || 0) + head.offsetHeight + 8 : (bar ?? 0) + 8;
    const height = Math.round(view?.height ?? window.innerHeight);
    element.style.setProperty('--ibx-kb', `${keyboard}px`);
    element.style.setProperty('--ibx-pane-pb', `${paneFoot}px`);
    element.style.setProperty('--ibx-safe-b', `${inset}px`);
    element.style.setProperty('--ibx-vh', `${height}px`);
    element.style.setProperty('--ibx-end-pad', `${room}px`);
    element.style.setProperty('--ibx-top', `${Math.round(top)}px`);
    element.classList.toggle('is-typing', this.keyboard > 0);
    const active = document.activeElement;
    element.classList.toggle('is-writing', this.keyboard > 0 && !!active && !!element.querySelector('.cc')?.contains(active));
    this.short.set(height < SHORT_VIEW);
  }

  /** The bottom inset (the home indicator's room, --safe-b) in pixels, read off an invisible box as tall as it. */
  private bottomInset(): number {
    let probe = this.insetProbe;
    if (!probe) {
      probe = this.insetProbe = document.createElement('i');
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:absolute;width:0;height:var(--safe-b,0px);visibility:hidden;pointer-events:none';
      this.host.nativeElement.append(probe);
    }
    return probe.offsetHeight;
  }

  /** The height of the page bar that sticks above this chat (the host's app-ios-nav on a phone); null when there is none. */
  private barAbove(): number | null {
    for (let node: Element | null = this.host.nativeElement; node && !node.classList.contains('ios-page'); node = node.parentElement) {
      for (let before = node.previousElementSibling; before; before = before.previousElementSibling) {
        const bar = before.matches('.ios-nav') ? before : before.querySelector('.ios-nav');
        if (bar instanceof HTMLElement && bar.offsetHeight > 0 && getComputedStyle(bar).position === 'sticky') return bar.offsetHeight;
      }
    }
    return null;
  }

  /** The writing bar grew (it woke up, a line was typed, the details opened): a reader who stood at the newest mail keeps it in view. */
  barResized(height: number): void {
    const grew = height - this.barHeight;
    this.barHeight = height;
    /* In a pane the bar already took its room from the mails; on a phone the room only follows now. */
    const atEnd = grew > 0 && this.atEnd(this.paned() ? grew : 0);
    /* On the next frame: this comes from the bar's own size observer, and a size changed inside its round would loop. */
    requestAnimationFrame(() => {
      if (this.destroyed) return;
      this.fit();
      if (atEnd) this.toEnd();
    });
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

  /** Takes a changed row into the open chat and tells the list; `follow`: a reader at the end stays there. */
  private patch(row: ChatRow, follow = true): void {
    if (this.destroyed) {
      /* The chat was left meanwhile (Afgehandeld on a phone, then "Ongedaan maken"): the list reads itself again. */
      this.store.changes.update((count) => count + 1);
      void this.store.poll();
      return;
    }
    this.edits++;
    const current = this.detail();
    /* What stands under the newest mail can grow (Afgehandeld, a reminder): a reader at the end stays at the end. */
    const atEnd = follow && Date.now() >= this.stickUntil && this.atEnd();
    if (current && current.chat.key === row.key) this.detail.set({ ...current, chat: row });
    this.changed.emit(row);
    if (atEnd) afterNextRender(() => { if (!this.destroyed) this.toEnd(); }, { injector: this.injector });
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
   * Afgehandeld: the chat leaves the list until a mail comes in. An undo toast says which chat and puts it back with
   * the states its conversations had; a phone goes back to the list.
   */
  async archive(): Promise<void> {
    const detail = this.detail();
    if (!detail || this.busy() || detail.chat.archived) return;
    const key = detail.chat.key;
    this.busy.set(true);
    try {
      const answer = await this.api.setArchived(key, true);
      /* A phone goes back to the list: nothing to follow there. */
      const leaves = this.fixedBar();
      this.patch(answer.chat, !leaves);
      this.ui.toast(`Afgehandeld · ${shortName(detail.chat.name)}`, 'ok', { label: 'Ongedaan maken', run: () => void this.unarchive(key, answer.undo) });
      if (leaves && !this.destroyed) this.closed.emit();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Afhandelen is niet gelukt.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  private async unarchive(key: ChatKey, restore: ChatUndo[] = []): Promise<void> {
    try {
      this.patch((await this.api.setArchived(key, false, restore)).chat);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Terugzetten is niet gelukt.'), 'err');
    }
  }

  private async setRead(read: boolean): Promise<void> {
    if (await this.act((key) => this.api.setRead(key, read), 'Markeren is niet gelukt.')) this.keepUnread = !read;
  }

  /* ------------------------------------------------------------ the "…" */

  /** The "…" of a chat; the phone's page bar opens it too. */
  openMore(event: Event | null): void {
    if (!this.detail()) return;
    this.subMenu.set(null);
    this.moreMenu.set(this.anchor(event, 280));
  }

  /**
   * The "…" in three groups (round 8, at most ten rows): the chat itself (read, star, Herinner mij), what we do with it
   * (a note, a task, Claude's summary, Vertalen) and who it is (the card and Koppeling, or Koppelen; Toegewezen aan).
   * Afgehandeld is not here: the page's bar and the head carry it. A row with `children` is a choice of choices: a
   * native menu draws them as its submenu and sends the child's id; the web opens a second sheet with them.
   */
  moreItems(): ContextMenuItem[] {
    const detail = this.detail();
    if (!detail) return [];
    const chat = detail.chat;
    const items: ContextMenuItem[] = [
      chat.unread > 0 ? { id: 'read', label: 'Als gelezen markeren', iconName: 'mail' } : { id: 'unread', label: 'Als ongelezen markeren', iconName: 'mail' },
      { id: 'star', label: chat.starred ? 'Ster weghalen' : 'Ster geven', iconName: chat.starred ? 'star-fill' : 'star' },
    ];
    if (detail.subjects.length) {
      items.push({
        id: 'remind', label: 'Herinner mij', hint: chat.reminderOn ? dayWords(chat.reminderOn, todayIso(this.now())) : undefined, iconName: 'recent',
        children: this.remindItems().map((item) => ({ ...item, id: `remind:${item.id}` })),
      });
    }
    const work: ContextMenuItem[] = [];
    if (this.canNote()) work.push({ id: 'note', label: 'Notitie schrijven', hint: 'Alleen voor ons', iconName: 'note' }, { id: 'task', label: 'Taak maken', iconName: 'check' });
    if (this.aiAvailable() && detail.subjects.length) work.push({ id: 'summary', label: 'Samenvatten', hint: 'Door Claude, in het Nederlands', iconName: 'auto' });
    /* A chat in Dutch has nothing to translate; what is on can always be put off. */
    if (this.aiAvailable() && chat.kind === 'CONVERSATION' && (this.theirLanguage() !== 'nl' || detail.autoTranslate || this.showDutch())) {
      work.push({
        id: 'translate', label: 'Vertalen', hint: 'Hun mails in het Nederlands', iconName: 'globe', children: [
          { id: 'translate:now', label: this.showDutch() ? 'Origineel tonen' : 'Nu vertalen', iconName: 'globe' },
          { id: 'translate:auto', label: 'Altijd vertalen', checked: detail.autoTranslate },
        ],
      });
    }
    const who: ContextMenuItem[] = [];
    if (chat.party) {
      who.push({ id: 'card', label: 'Relatiekaart', hint: chat.party.name, iconName: 'customers' });
      who.push({
        id: 'koppeling', label: 'Koppeling', iconName: 'link', children: [
          { id: 'party', label: 'Gegevens bewerken', iconName: 'pencil' }, { id: 'link', label: 'Anders koppelen', iconName: 'link' },
          { id: 'unlink', label: 'Ontkoppelen', iconName: 'unlink' },
        ],
      });
    } else if (chat.kind === 'CONVERSATION') {
      who.push({ id: 'link', label: 'Koppelen', iconName: 'link' });
    }
    const staff = this.store.summary()?.staff ?? [];
    if (staff.length > 1) {
      const me = this.auth.user()?.username ?? null;
      const owner = staff.find((person) => person.username === chat.assignee);
      who.push({
        id: 'assign', label: 'Toegewezen aan', hint: chat.assignee ? owner?.displayName ?? chat.assigneeName ?? chat.assignee : 'Niemand', iconName: 'tag', children: [
          ...staff.map((person) => ({ id: `assign:${person.username}`, label: person.username === me ? 'Mij' : person.displayName, checked: chat.assignee === person.username })),
          { id: 'assign:', label: 'Niemand', checked: !chat.assignee },
        ],
      });
    }
    for (const group of [work, who]) if (group.length) items.push({ ...group[0], divider: true }, ...group.slice(1));
    return items;
  }

  /**
   * One row of the "…", of its second menus or of the host's bar: every id moreItems() gives, its children's ids,
   * and 'archive' and 'restore'. A parent's id (a host that does not draw submenus sends it) opens its second menu.
   */
  pickMore(id: string): void {
    const anchor = this.moreMenu() || this.subMenu()?.anchor || null;
    this.moreMenu.set(false);
    this.subMenu.set(null);
    const detail = this.detail();
    if (!detail) return;
    const parent = this.moreItems().find((item) => item.id === id && !!item.children?.length);
    if (parent) {
      /* One sheet at a time: the second takes the first one's place. */
      this.subMenu.set({ id, title: parent.label, anchor: this.desktop.active() ? anchor ?? this.anchor(null, 280) : null });
      return;
    }
    if (id === 'archive') void this.archive();
    else if (id === 'restore') void this.unarchive(detail.chat.key);
    else if (id === 'unread' || id === 'read') void this.setRead(id === 'read');
    else if (id === 'star') void this.act((key) => this.api.setStarred(key, !detail.chat.starred), 'De ster kon niet worden gewijzigd.');
    else if (id.startsWith('remind:')) this.pickRemind(id.slice('remind:'.length));
    else if (id === 'translate:now') this.translateNow();
    else if (id === 'translate:auto' || id === 'auto') void this.setAutoTranslate(!detail.autoTranslate);
    else if (id === 'note') this.addNote();
    else if (id === 'task') this.addTask();
    else if (id === 'summary') void this.summarize();
    else if (id === 'card') this.openCard();
    else if (id === 'party') void this.editParty();
    else if (id === 'link') this.linkOpen.set(true);
    else if (id === 'unlink') this.unlink();
    else if (id.startsWith('assign:')) void this.act((key) => this.api.assign(key, id.slice('assign:'.length) || null), 'Toewijzen is niet gelukt.');
  }

  /** "Herinner mij": the days the chat can come back as "te beantwoorden", on working days. */
  remindItems(): ContextMenuItem[] {
    const today = todayIso(this.now());
    const on = this.detail()?.chat.reminderOn ?? null;
    const items: ContextMenuItem[] = REMIND_DAYS.map((choice) => {
      const date = workday(shiftDay(today, choice.days));
      return { id: choice.id, label: choice.label, hint: dayWords(date, today), checked: on === date };
    });
    if (on) items.push({ id: 'none', label: 'Geen herinnering', iconName: 'close', divider: true });
    return items;
  }

  /** A day of "Herinner mij" (its own id, or the "…"'s 'remind:' one), or 'none'. */
  pickRemind(id: string): void {
    if (id.startsWith('remind:')) id = id.slice('remind:'.length);
    const today = todayIso(this.now());
    const choice = REMIND_DAYS.find((entry) => entry.id === id);
    const date = choice ? workday(shiftDay(today, choice.days)) : null;
    if (!choice && id !== 'none') return;
    void this.act((key) => this.api.setReminder(key, date), 'De herinnering kon niet worden gezet.')
      .then((done) => { if (done && date) this.ui.toast(`Herinnering ${dayWords(date, today)}`); });
  }

  /** Where a menu opens: under its button on a desk, as the phone's sheet (null) otherwise. */
  private anchor(event: Event | null, width: number): MenuPoint | null {
    if (!this.desktop.active()) return null;
    const rect = (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
    return rect ? { x: Math.max(8, rect.right - width), y: rect.bottom + 4 } : { x: 24, y: 80 };
  }

  /* ------------------------------------------------------------ words */

  /** The quiet line under the name: the person who writes and their address, or how many addresses the relation writes from. */
  whoLine(row: ChatRow): string {
    const emails = this.detail()?.emails ?? [];
    const person = row.counterpartName && row.counterpartName !== row.name && row.counterpartName !== row.counterpartEmail ? row.counterpartName : null;
    const address = emails.length > 1 ? `${emails.length} adressen` : emails[0]?.email ?? row.counterpartEmail;
    const line = [person, address && address !== row.name ? address : null].filter(Boolean).join(' · ');
    return line || (row.party || row.kind !== 'CONVERSATION' ? address : 'Nog niet gekoppeld');
  }

  /** The words at the foot of the mails about the chat's state: Afgehandeld, and the day it comes back. */
  stateWords(row: ChatRow): string[] {
    const words: string[] = [];
    if (row.archived) words.push('Afgehandeld');
    if (row.reminderOn) words.push(`Herinnering ${dayWords(row.reminderOn, todayIso(this.now()))}`);
    return words;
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

  fileIcon(file: InboxAttachment): string {
    return attachmentIcon(file);
  }

  me(): string | null {
    return this.auth.user()?.username ?? null;
  }

  /** The conversation an answer goes into (the one chosen in the writing bar, else the chat's newest): Claude's summary, a note and a task hang on it. */
  answerThread(): number | null {
    return this.composer()?.targetSubject()?.threadId ?? this.detail()?.subjects[0]?.threadId ?? null;
  }

  /** What a task made in this chat starts as. */
  taskTitle(): string {
    const detail = this.detail();
    if (!detail) return '';
    const thread = this.answerThread();
    const subject = detail.subjects.find((entry) => entry.threadId === thread)?.subject || detail.chat.name;
    return `Opvolgen: ${subject}`.slice(0, 200);
  }

  /* ------------------------------------------------------------ their mail in Dutch */

  /**
   * An incoming mail's Dutch reading. A mail that reads as Dutch has none, also when an earlier ask kept a copy of its
   * own text on the server. Any other mail has one: one whose words say it is not Dutch, and one that cannot tell by
   * itself in a chat that is not known as Dutch (the server answers when it was Dutch after all, and it has none).
   */
  private dutchState(mail: ChatMessage): DutchState {
    if (mail.direction !== 'IN') return 'none';
    const local = this.translations()[mail.id];
    /* An entry without text: the mail turned out to be Dutch already. */
    if (local) return local.busy ? 'busy' : local.text ? 'ready' : 'none';
    if (this.foreignMail(mail) === false) return 'none';
    if (mail.translation) return 'ready';
    if (!this.aiAvailable() || !mail.bodyLoaded || !mail.bodyReady) return 'none';
    return 'ask';
  }

  /**
   * What a bubble shows while the chat shows their mail in Dutch: the Dutch text in place of the mail's own (while it
   * streams in too), with "Origineel" to see the mail itself; a bubble turned back to its original offers
   * "Vertaling", and so does a mail whose reading was not asked yet (the chat asks it by itself as it comes near).
   */
  dutchView(mail: ChatMessage): DutchView {
    if (!this.showDutch()) return NO_DUTCH;
    const state = this.dutchState(mail);
    if (state === 'none') return NO_DUTCH;
    if (state === 'ask' || this.flipped().has(mail.id)) return { text: null, toggle: 'Vertaling' };
    const text = this.dutchText(mail);
    return text ? { text, toggle: state === 'busy' ? null : 'Origineel' } : NO_DUTCH;
  }

  /** "Nu vertalen" for this chat (while the app stays open), or back to the originals when its mails show in Dutch. */
  private translateNow(): void {
    const key = this.detail()?.chat.key;
    if (!key) return;
    const atEnd = this.atEnd();
    const shown = this.showDutch() ? 'original' : 'dutch';
    SHOWN_LANGUAGE.set(key, shown);
    this.shownLanguage.set(shown);
    this.flipped.set(new Set<number>());
    this.autoPaused = false;
    this.pumpTranslations();
    this.keepEnd(atEnd);
  }

  /** The quiet word on a bubble: its original, or its Dutch reading again (asked now when there is none yet). */
  flipDutch(mail: ChatMessage): void {
    const atEnd = this.atEnd();
    const flipped = new Set(this.flipped());
    const back = flipped.delete(mail.id);
    if (!back && this.dutchState(mail) !== 'ask') flipped.add(mail.id);
    this.flipped.set(flipped);
    if (this.dutchState(mail) === 'ask') void this.translate(mail, false);
    this.keepEnd(atEnd);
  }

  /** The texts changed language (and height): a reader who stood at the newest mail stays there while they settle. */
  private keepEnd(atEnd: boolean): void {
    if (atEnd) this.follow(true);
  }

  /**
   * Whether a mail is in another language than Dutch: by its own words first, then by a kept translation that is
   * not its own text again, then by the language of the chat; null when nothing tells.
   */
  private foreignMail(mail: ChatMessage): boolean | null {
    const guess = this.guess(mail);
    if (guess) return guess !== 'nl';
    if (mail.translation) return !sameText(mail.translation, mail.bodyText ?? mail.snippet);
    const language = this.theirLanguage();
    return language ? language !== 'nl' : null;
  }

  /** The language a mail reads as by its own words (its text, else its first words); null when they do not tell. */
  private guess(mail: ChatMessage): string | null {
    let guess = this.guesses.get(mail);
    if (guess === undefined) {
      guess = guessLanguage(mail.bodyText ?? mail.snippet);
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
   * asked by the chat itself ("Nu vertalen", "Altijd vertalen") the first failure says so once and stops the asking
   * for this chat (a limit that was reached would otherwise be hit again for every mail).
   */
  private async translate(mail: ChatMessage, auto: boolean): Promise<void> {
    if (this.translations()[mail.id]?.busy) return;
    /* A translation belongs to its mail: reading the same chat in again (the next search hit) keeps it coming. */
    const chat = this.chat;
    this.translating++;
    this.translated(mail.id, { text: '', busy: true });
    try {
      const result = await this.api.translateMail(mail.id, (soFar) => { if (chat === this.chat) this.streaming(mail.id, soFar); });
      if (chat !== this.chat || this.destroyed) return;
      this.streamed.delete(mail.id);
      if (result.language?.toLowerCase() === 'nl') {
        /* The mail was Dutch already: it shows as it is. */
        this.translated(mail.id, { text: '', busy: false });
        if (!auto) this.ui.toast('Deze mail is al in het Nederlands.');
        return;
      }
      const atEnd = this.atEnd();
      this.translated(mail.id, { text: result.truncated ? `${result.text}\n\n(Het vervolg van deze lange mail is niet vertaald.)` : result.text, busy: false });
      if (atEnd) afterNextRender(() => this.toEnd(), { injector: this.injector });
    } catch (failure: unknown) {
      if (chat !== this.chat || this.destroyed) return;
      this.streamed.delete(mail.id);
      this.translated(mail.id, null);
      if (!auto || !this.autoPaused) this.ui.toast(messageOf(failure, 'Vertalen is niet gelukt. Probeer het opnieuw.'), 'err');
      if (auto) this.autoPaused = true;
    } finally {
      if (chat === this.chat) {
        this.translating = Math.max(0, this.translating - 1);
        this.pumpTranslations();
      }
    }
  }

  /** A piece of a translation arrived: drawn once a frame, and a reader at the newest mail follows the text down. */
  private streaming(id: number, text: string): void {
    this.streamed.set(id, text);
    if (this.streamFrame) return;
    this.streamFrame = requestAnimationFrame(() => {
      this.streamFrame = 0;
      if (this.destroyed || !this.streamed.size) return;
      const atEnd = this.atEnd();
      this.translations.update((known) => {
        const next = { ...known };
        for (const [mail, soFar] of this.streamed) if (next[mail]?.busy) next[mail] = { text: soFar, busy: true };
        return next;
      });
      this.streamed.clear();
      if (atEnd) afterNextRender(() => this.toEnd(), { injector: this.injector });
    });
  }

  /**
   * While the chat shows their mail in Dutch: the mails near the view that have no Dutch reading yet are asked for,
   * two at a time, the lowest first (not the ones turned back to their original).
   */
  private pumpTranslations(): void {
    if (!this.showDutch() || !this.aiAvailable() || this.autoPaused || this.destroyed) return;
    const mails = this.mails();
    const flipped = this.flipped();
    for (let at = mails.length - 1; at >= 0 && this.translating < 2; at--) {
      const mail = mails[at];
      if (this.nearNow.has(mail.id) && !flipped.has(mail.id) && this.dutchState(mail) === 'ask') void this.translate(mail, true);
    }
  }

  /** "Altijd vertalen" on or off: the chat follows the switch again (a "Nu vertalen" or "Origineel tonen" of this session lets go). */
  private async setAutoTranslate(on: boolean): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const answer = await this.api.setAutoTranslate(detail.chat.key, on);
      const current = this.detail();
      if (!current || current.chat.key !== detail.chat.key) return;
      this.edits++;
      this.autoPaused = false;
      const atEnd = this.atEnd();
      SHOWN_LANGUAGE.delete(current.chat.key);
      this.shownLanguage.set(null);
      this.flipped.set(new Set<number>());
      this.detail.set({ ...current, autoTranslate: answer.autoTranslate });
      this.pumpTranslations();
      this.keepEnd(atEnd);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    }
  }

  /* ------------------------------------------------------------ Claude: the summary */

  /** The conversation an answer goes into, summed up in a few Dutch lines: to read and, when wanted, to keep as an internal note. */
  async summarize(): Promise<void> {
    const threadId = this.answerThread();
    if (threadId === null) return;
    /* The chat's own: reading the same chat in again (the next search hit) leaves it coming. */
    const chat = this.chat;
    this.aiSheet.set({ threadId, loading: true, text: '', error: null, truncated: false, keeping: false });
    try {
      const summary = await this.crm.aiSummary(threadId);
      /* Only into the sheet that asked: another chat opened meanwhile has its own. */
      if (chat === this.chat && this.aiSheet()?.threadId === threadId) this.aiSheet.set({ threadId, loading: false, text: summary.text, error: null, truncated: summary.truncated, keeping: false });
    } catch (failure: unknown) {
      if (chat !== this.chat || this.aiSheet()?.threadId !== threadId) return;
      this.aiSheet.set({ threadId, loading: false, text: '', error: messageOf(failure, 'Samenvatten is niet gelukt. Probeer het opnieuw.'), truncated: false, keeping: false });
    }
  }

  async keepSummary(text: string): Promise<void> {
    const sheet = this.aiSheet();
    const party = this.detail()?.chat.party ?? null;
    if (!sheet || sheet.keeping) return;
    this.aiSheet.set({ ...sheet, keeping: true });
    try {
      await this.crm.addNote({ threadId: sheet.threadId, partyType: party?.type ?? null, partyId: party?.id ?? null, kind: 'NOTE', body: `Samenvatting (Claude):\n${text}` });
      this.aiSheet.set(null);
      this.noted(true);
    } catch (failure: unknown) {
      this.aiSheet.set({ ...sheet, keeping: false });
      this.ui.toast(messageOf(failure, 'De notitie kon niet worden bewaard.'), 'err');
    }
  }

  /* ------------------------------------------------------------ notes and tasks */

  addNote(): void {
    if (this.canNote()) this.noteSheet.set({ note: null });
  }

  editNote(note: InboxNote): void {
    if (note.mine) this.noteSheet.set({ note });
  }

  addTask(): void {
    if (this.canNote()) this.taskSheet.set({ task: null });
  }

  editTask(task: InboxTask): void {
    this.taskSheet.set({ task });
  }

  /** A note or task was written, changed or removed: the chat reads itself again and, for a new one, follows to the end. */
  crmSaved(): void {
    const added = this.noteSheet()?.note === null || this.taskSheet()?.task === null;
    this.noteSheet.set(null);
    this.taskSheet.set(null);
    this.noted(added);
  }

  private noted(added: boolean): void {
    this.edits++;
    void this.refresh().then(() => { if (added && !this.destroyed) this.follow(true); });
    void this.store.poll();
  }

  /* ------------------------------------------------------------ who it is: the card, Koppelen */

  /**
   * The name in the head (LEGACY r9): the card drawer beside the chat (the place opens it: &kaart=1) for a relation and
   * for an address nobody linked yet (its drawer offers Koppelen). It no longer navigates to Relaties.
   * @deprecated round 9: the head emits `card`.
   */
  openWho(): void {
    if (this.row()) this.card.emit();
  }

  /** The relation card (the "…"'s Relatiekaart): the drawer beside the chat (LEGACY r9: `card`, the place opens it). */
  openCard(): void {
    if (this.row()) this.card.emit();
  }

  /* ------------------------------------------------------------ LEGACY r9: the open sends, as plain lines above the bar */

  /** Seconds left of a held send's undo window ("Ongedaan maken · 8 s"). */
  secondsLeft(entry: OutboxEntry): number {
    return Math.max(0, Math.ceil((entry.holdEndsAt - this.outbox.now()) / 1000));
  }

  /** "Ongedaan maken": the send is taken back and its text, subject, recipients and files are in the bar again. */
  async undoSend(entry: OutboxEntry): Promise<void> {
    const back = await this.outbox.undo(entry.clientId);
    if (back) this.composer()?.takeBack(back);
  }

  retrySend(entry: OutboxEntry): void {
    void this.outbox.retry(entry.clientId);
  }

  /** "Bewerken" (failed) and "Wissen" (may have left): off the screen, the text back in the bar. */
  async editSend(entry: OutboxEntry): Promise<void> {
    const back = await this.outbox.discard(entry.clientId);
    if (back && entry.state === 'FAILED') this.composer()?.takeBack(back);
  }

  /** One tap on the proposal: the chat's mail and this address belong to that relation from now on. */
  linkSuggested(hit: InboxSuggestion): void {
    void this.linkTo({ type: hit.type, id: hit.id }, hit.name);
  }

  /**
   * Links the chat's mail to a relation. `made`: the relation was just made in its own form, which said so in a
   * toast: one action, one toast, so the link adds none (a failure still says what went wrong). `moved`: it was made
   * with this chat's own address, so the server may have moved the mail along while saving it. With 'missing' a link
   * that finds nothing left (404) is no failure; with 'always' no failure is (a contact: saving it moved the mail for
   * certain). The chat then goes to the relation's key.
   */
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

  /** Whether a relation's address field (one or more addresses) holds the address of this chat. */
  private holdsAddress(emails: string | null | undefined): boolean {
    const detail = this.detail();
    const address = detail ? parseChatKey(detail.chat.key)?.email : null;
    return !!address && parseAddresses(emails ?? '').addresses.includes(address);
  }

  /** The chat's mail belongs to a relation now: its key changed with that, and the host follows. `say`: a toast tells so. */
  linked(next: { key: ChatKey; name: string }, say = true): void {
    if (say) this.ui.toast(`Gekoppeld aan ${next.name}`);
    this.rekeyed(next.key);
  }

  /**
   * The relation comes off the chat's mail, which stands under its senders' addresses again. "Klopt niet" under
   * "Automatisch gekoppeld" (`onlyAi`) takes off only what the automatic reading linked; what a person or the address
   * rules linked stays where it is. Ontkoppelen in the "…" takes it off all of the chat's mail and forgets the
   * addresses that brought it there: for a chat of several conversations that is asked first, as no one tap undoes it.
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

  /**
   * The chat goes on under another key: what was being written goes along (still an answer in the conversation it
   * was going into), and the host follows.
   */
  private moveTo(key: ChatKey): void {
    const before = this.detail()?.chat.key;
    if (!before || before === key) return;
    const composer = this.composer();
    if (composer) composer.carryTo(key);
    else this.drafts.move(before, key);
    /* Until the host is there the old key is not read again (it would only find the mail gone and move a second time). */
    this.movingTo = key;
    setTimeout(() => { if (this.movingTo === key) this.movingTo = null; }, 3000);
    this.moved.emit(key);
  }

  /**
   * Nothing of what is shown is under this chat's key any more: where its mail went. An answer being written goes
   * with the conversation it answers (a person picked on the relation's card may not be the one who wrote last);
   * otherwise the chat follows its newest mail. True when the chat follows it there (or something else changed
   * meanwhile, so the page that was asked for is out of date anyway).
   */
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

  /** Whether a fresh page holds none of the mails that are shown (all of them left this key). */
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

  /** The name of the person who wrote, when the mail gave more than an address. */
  private writer(detail: ChatDetail): string {
    const chat = detail.chat;
    return detail.insight?.found?.person || (chat.counterpartName && chat.counterpartName !== chat.counterpartEmail ? chat.counterpartName : '');
  }

  private address(detail: ChatDetail): string {
    return parseChatKey(detail.chat.key)?.email ?? detail.chat.counterpartEmail;
  }

  /** The person who wrote becomes a new customer, with what the signature gave away (the person, the company, a telephone, a VAT number). */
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
    /* The new customer gets this chat's mail, and this address from now on. */
    if (made && customer.id !== null) {
      void this.linkTo({ type: 'CUSTOMER', id: customer.id }, customer.company || 'de nieuwe klant', { made: true, moved: this.holdsAddress(customer.email) ? 'missing' : null });
    } else {
      /* A changed name or address can change who this chat belongs to. */
      void this.refresh();
    }
  }

  /** The person who wrote becomes a contact (the accountant, a carrier): the company or the person as its name, the address the mail came from. */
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

  /**
   * The contact form was saved. A new contact with this chat's address already has the address's mail: the server
   * moved it while saving the contact, so the chat goes to the contact's key, and the link that follows only takes
   * along what saving leaves behind (mail someone unlinked by hand) without remembering anything (the contact itself
   * holds the address). A new contact without this address (changed in the form, or made for a relation's chat) is
   * linked as Koppelen does it. A changed contact can change whose mail this is.
   */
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

  /** The contact this chat was with is gone: so is the chat under that name; the list shows where its mail went. */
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

  /**
   * A text chosen elsewhere for this chat: it stands in the writing bar, as an answer in the conversation it names or
   * under its subject. With an address (`to`: one particular person of a relation, from the relation's card or the
   * picker) the mail goes to that address: in the newest conversation that already goes to it, else as a new subject
   * to it; such a start may come without any text.
   */
  private takePending(): void {
    const pending = this.store.pendingInsert();
    const detail = this.detail();
    if (!pending || !detail) return;
    const mine = pending.key ? pending.key === detail.chat.key || pending.key === this.chatKey()
      : !!pending.threadId && detail.subjects.some((entry) => entry.threadId === pending.threadId);
    if (!mine) return;
    this.store.pendingInsert.set(null);
    if (!detail.canSend || (!pending.text && !pending.subject && !pending.to)) return;
    afterNextRender(() => this.composer()?.insert(pending.text, { threadId: pending.threadId ?? null, subject: pending.subject ?? null, to: pending.to ?? null }),
      { injector: this.injector });
  }

  /** A mail left: it stands in the chat now that the server answered, and the view follows it. */
  mailSent(event: { asked: ChatKey; result: ChatSendResult }): void {
    const detail = this.detail();
    const result = event.result;
    /* Written in a chat that is no longer the one shown: the list hears it through the server's change. */
    if (!detail || event.asked !== detail.chat.key) return;
    this.edits++;
    const known = new Set(this.mails().map((mail) => mail.id));
    this.mails.update((mails) => [...mails, ...result.messages.filter((mail) => !known.has(mail.id))]);
    this.detail.set({ ...detail, chat: result.chat });
    this.firstUnread.set(null);
    this.sawAt(this.mails().at(-1)?.id ?? null);
    this.follow(true);
    this.changed.emit(result.chat);
    void this.store.poll();
    /* A first mail to an address the server knows: the chat is that relation's from here on. */
    if (result.chat.key !== detail.chat.key) this.moved.emit(result.chat.key);
    /* The conversations an answer can go into, and the reminder a sent answer sets, follow. */
    void this.refresh();
  }

  /* ------------------------------------------------------------ files */

  async download(file: InboxAttachment): Promise<void> {
    if (this.downloading() !== null) return;
    this.downloading.set(file.id);
    try {
      saveBlob(await this.inbox.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De bijlage kon niet worden opgehaald.'), 'err');
    } finally {
      this.downloading.set(null);
    }
  }

  /** The document of a moment as the customer got it (the ERP makes the PDF again, as it does everywhere). */
  documentPdf(moment: InboxMoment): void {
    if (moment.documentId !== null) void this.pdf(moment.key, moment.documentId, moment.documentNumber);
  }

  /** The document of a document card (a mail the ERP sent with it), the same way. */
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

  /* ------------------------------------------------------------ the calm extras: moments, notes, the whole mail */

  /** A moment pill opens its second line (the facts, the document) or closes it again. */
  toggleMoment(key: string): void {
    this.openMoment.update((open) => (open === key ? null : key));
  }

  /** A note: one's own opens its sheet; someone else's opens to read whole, or closes again. */
  tapNote(note: InboxNote): void {
    if (note.mine) this.editNote(note);
    else this.openNote.update((open) => (open === note.id ? null : note.id));
  }

  /** A document card's "Toon volledige mail": the mail itself in the reader sheet. */
  openReader(mail: ChatMessage): void {
    this.readerId.set(mail.id);
  }
}

/** Whether the browser keeps the reader's place by itself when something above it grows. */
const ANCHORED = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('overflow-anchor', 'auto');

const REMIND_DAYS: readonly { id: string; label: string; days: number }[] = [
  { id: 'd1', label: 'Morgen', days: 1 }, { id: 'd3', label: 'Over 3 dagen', days: 3 }, { id: 'd7', label: 'Over een week', days: 7 },
  { id: 'd14', label: 'Over twee weken', days: 14 },
];

/** A page as the screen reads it: a list the server left out counts as empty. */
function tidy(detail: ChatDetail): ChatDetail {
  return {
    ...detail, messages: detail.messages ?? [], moments: detail.moments ?? [], notes: detail.notes ?? [], tasks: detail.tasks ?? [], emails: detail.emails ?? [],
    senders: detail.senders ?? [], subjects: detail.subjects ?? [],
  };
}

/** Who wrote a mail, as one person: their name (one person may write from two addresses), else their address. */
function personOf(mail: ChatMessage): string {
  return (mail.from.name || mail.from.email).trim().toLowerCase();
}

/** A subject as it reads without "Re:", "Fwd:" and the like: two conversations under the same words need one line. */
function bareSubject(subject: string): string {
  return subject.toLowerCase().replace(/^\s*((re|fw|fwd|aw|wg|tr|antw|sv|rv)\s*:\s*)+/, '').replace(/\s+/g, ' ').trim();
}

/** Whether a subject is only the mail's own first words (the server made it from the text): its line would say the same twice. */
function opensWith(subject: string, mail: ChatMessage): boolean {
  const flat = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();
  const wanted = flat(subject).replace(/[\s.…]+$/, '');
  if (wanted.length < 12) return false;
  /* A greeting line may stand before it ("Dag Erik,"): the server skips that when it makes the subject. */
  const at = flat(mail.bodyText ?? mail.snippet ?? '').indexOf(wanted);
  return at >= 0 && at <= 40;
}

/** What stands under the newest mail, in one string: when it changes, a reader at the end is kept there. */
function footOf(detail: ChatDetail): string {
  const chat = detail.chat;
  return [chat.archived, chat.reminderOn, detail.linkSource, chat.party?.id ?? null, detail.insight?.suggestions[0]?.id ?? null].join('|');
}

/** "aan A, B · cc C": only when a mail went to more than one address. */
function toLine(mail: ChatMessage): string | null {
  if (mail.to.length + mail.cc.length < 2) return null;
  const names = (list: ChatMessage['to']): string => list.map((address) => address.name || address.email).join(', ');
  return `aan ${names(mail.to)}${mail.cc.length ? ` · cc ${names(mail.cc)}` : ''}`;
}

/**
 * The kind of document an ERP mail's subject names, in the languages the ERP writes them ("Quotation ENR-2026-0002
 * from Enrosed", "Demande d'offre … annulée"): the server leaves the moment of a mailed document out of the chat (the
 * mail is that moment), so the subject is what is left to tell it. Null when it names none.
 */
function documentTypeOfSubject(subject: string | null | undefined): 'OFFERTE' | 'FACTUUR' | 'CREDITNOTA' | null {
  const text = subject ?? '';
  if (/\b(credit ?nota|credit ?note|avoir|gutschrift|nota di credito|nota de cr[eé]dito)\b/i.test(text)) return 'CREDITNOTA';
  if (/\b(factuur|invoice|facture|rechnung|fattura|factura)\b/i.test(text)) return 'FACTUUR';
  if (/\b(offerte|quotation|quote|devis|offre|angebot|preventivo|presupuesto|oferta)\b/i.test(text)) return 'OFFERTE';
  return null;
}

/**
 * The card of a mail the ERP sent with a document: its word and number ("Offerte ENR-2026-0002": the type from a
 * moment of the same document, else from the mail's subject, else "Document"), and the total when a moment of it
 * knows one.
 */
function docCard(mail: ChatMessage, moments: InboxMoment[]): DocCard {
  const same = moments.filter((moment) => moment.documentId === mail.erpDocumentId);
  const typed = same.find((moment) => !!moment.documentType)?.documentType ?? documentTypeOfSubject(mail.subject);
  const priced = same.filter((moment) => moment.amount !== null && moment.amount !== undefined).at(-1);
  const number = mail.erpDocumentNumber?.trim() || '';
  const title = [documentWord(typed) + (number ? ` ${number}` : ''), priced ? euroWords(priced.amount) : ''].filter(Boolean).join(' · ');
  return { id: mail.erpDocumentId!, number: number || 'document', title };
}

/** A mail without what only arrives with its body: what a shell and the whole mail have in common. */
function shellOf(mail: ChatMessage): string {
  return JSON.stringify({ ...mail, bodyLoaded: false, bodyReady: true, bodyHtml: null, bodyText: null, quotedText: null, hasQuote: false, attachments: [] });
}

/**
 * The mail to show after a re-read: the object that was shown when nothing in it changed (its frame is not written
 * again), and a body that was read before stays when the fresh page brings the mail as a shell.
 */
function mergeMail(shown: ChatMessage | undefined, fresh: ChatMessage): ChatMessage {
  if (!shown) return fresh;
  if (fresh.bodyLoaded) return JSON.stringify(shown) === JSON.stringify(fresh) ? shown : fresh;
  if (shellOf(shown) === shellOf(fresh)) return shown;
  if (!shown.bodyLoaded) return fresh;
  return {
    ...fresh, bodyLoaded: true, bodyReady: shown.bodyReady, bodyHtml: shown.bodyHtml, bodyText: shown.bodyText, quotedText: shown.quotedText,
    hasQuote: shown.hasQuote, attachments: shown.attachments,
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
