import { FileHold, MailFileShare } from './ui/mail-file-share';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EnvironmentInjector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { chatKeyOfParty, chatLink } from '../../core/api/chat-api';
import { ContactsApi, type Contact } from '../../core/api/contacts-api';
import { CrmApi, type CrmCard as CrmCardData, type CrmFile, type CrmPerson, type CrmTimelineItem } from '../../core/api/crm-api';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import { InboxApi, type InboxNote, type InboxParty, type InboxPartyType, type InboxTask } from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { Ui } from '../../shared/ui';
import { formatBytes } from '../../shared/format-bytes';
import { ContactSheet } from '../contacts/contact-sheet';
import { CRM_STATUSES } from '../customers/customer-form';
import { CustomerSheet } from '../customers/customer-sheet';
import { crmGlyph } from './crm/crm-kit';
import { chatTime, markCut, watchCut } from './ui/mail-kit';
import { MailCrmStyles } from './crm/crm-styles';
import { NOTE_ICON, NOTE_LABEL, TO_ANSWER, languageName, relationLink, statusLabel, statusTone, taskTone, taskWhen, telHref, waitsOnUs } from './crm-model';
import { CrmNoteSheet, CrmTagSheet, CrmTaskSheet } from './crm-sheets';
import { ClaudeDesk, type ClaudeHost } from './claude/claude-desk';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL, euroWords, momentFacts, momentIcon, momentRoute, momentTitle, momentTone, partyRoute, todayIso } from './inbox-model';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';
import { MailIcon, type MailIconName } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem } from './ui/mail-overlay';
import { MailUndo } from './ui/mail-undo';

type TimelineFilter = 'ALL' | 'MAIL' | 'DOCS' | 'NOTES' | 'FILES';

/** One line of the timeline as the card draws it. */
interface TimelineRow {
  key: string;
  kind: CrmTimelineItem['kind'];
  icon: string;
  glyph: MailIconName;
  tone: string;
  title: string;
  text: string | null;
  time: string;
  pill: { label: string; tone: string } | null;
  route: { path: string | unknown[]; query: Record<string, string | number> } | null;
  note: InboxNote | null;
}

interface FigureCell { label: string; value: string; sub: string | null; warn: boolean }

/** One fact of the relation (a 44 px row: the label in caption over the value). */
interface Fact { key: string; label: string; value: string; kind: 'text' | 'mail' | 'tel' | 'web' }

/** How many lines of the timeline stand before "Alles tonen". */
const TIMELINE_SHORT = 3;

/**
 * One relation's card (round 9, web-architecture 8.1; design/reference SPEC-visual 2.23): the 96 mark, the name once in
 * the title size, the kind word and place, a status pill; Mail, Bellen (only with a telephone), Notitie, Taak and Meer
 * as 44 px discs with a word; a customer's money as 2 × 2 tiles of 64 px; the facts as 44 px rows; labels as capsules;
 * contact persons; the open tasks; "Media, links en documenten" with its count; the timeline behind "Alles tonen"; at
 * the foot Gegevens bewerken (and, beside a chat whose place wires them, Anders koppelen and Ontkoppelen).
 *
 * `mode`: 'page' (Relaties' main column, a pushed level on one pane) or 'drawer' (beside a chat in Chats: its own
 * 360 px column on a desk, over the chat on a laptop, a level of its own on the phone and the Duo). In the drawer the
 * place draws the head (close or back); the card's menu holds "Openen in Relaties" and never "Chat openen", and
 * `closed` asks the place to close the drawer (a chat-level sheet must be in sight, "Chat openen", a contact that is
 * gone). Optional, for the place that wires them (additions to 8.1, see the package report): `autoLinked` shows the
 * line "Automatisch gekoppeld · Klopt niet" (`unlinkAuto`), `linkable` the foot's Anders koppelen (`relink`) and
 * Ontkoppelen (`unlink`).
 *
 * The party's own data (name, status, addresses) is the ERP's: "Gegevens bewerken" opens the customer's or the
 * contact's sheet in place (a supplier's or prospect's page), nothing is changed here. Notes and tasks are the CRM's
 * own. "Mail" and every address open the relation's chat with the writing bar ready (MailStore.compose). It follows
 * the server quietly (the store's change token). Menus go through the mail's overlay layer; ERP sheets are rendered at
 * the card's root, never inside a head. Rules in crm/crm-card.scss (and crm/crm-base.scss through MailCrmStyles).
 */
@Component({
  selector: 'app-crm-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[attr.data-mode]': 'mode()' },
  imports: [NgTemplateOutlet, RouterLink, FileHold, MailCrmStyles, MailIcon, InboxAvatar, CrmNoteSheet, CrmTaskSheet, CrmTagSheet, CustomerSheet, ContactSheet],
  templateUrl: './crm-card.html',
  styleUrl: './crm/crm-card.scss',
})
export class CrmCard {
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  readonly layout = inject(MailLayout);
  private readonly overlay = inject(MailOverlay);
  private readonly undo = inject(MailUndo);
  private readonly crm = inject(CrmApi);
  private readonly inbox = inject(InboxApi);
  private readonly fileShare = inject(MailFileShare);
  private readonly sales = inject(SalesApi);
  private readonly contacts = inject(ContactsApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  /** For a wait that outlives the card (afterDrawer): the application's render, not this view's. */
  private readonly env = inject(EnvironmentInjector);

  readonly type = input.required<InboxPartyType>();
  readonly id = input.required<number>();
  /** A note or task changed: the list beside the card counts again. */
  readonly changed = output<void>();
  /** The relation's name, once it is known (the phone names its bar after it). */
  readonly named = output<string>();
  /** Where the card stands: Relaties' main column ('page'), or the drawer beside a chat ('drawer'). */
  readonly mode = input<'page' | 'drawer'>('page');
  /** The drawer asks its place to close (web-architecture 8.1). */
  readonly closed = output<void>();
  /** Drawer: the automatic reading linked this chat to the relation; the card starts with "Automatisch gekoppeld · Klopt niet". */
  readonly autoLinked = input(false);
  /** Drawer: the place wires Anders koppelen (`relink`) and Ontkoppelen (`unlink`); without it the foot has neither. */
  readonly linkable = input(false);
  readonly relink = output<void>();
  readonly unlink = output<void>();
  /** "Klopt niet" under "Automatisch gekoppeld": only what the automatic reading linked comes off. */
  readonly unlinkAuto = output<void>();

  readonly filters: readonly { id: TimelineFilter; label: string }[] = [
    { id: 'ALL', label: 'Alles' }, { id: 'MAIL', label: 'Mail' }, { id: 'DOCS', label: 'Documenten' }, { id: 'NOTES', label: 'Notities' },
  ];
  readonly card = signal<CrmCardData | null>(null);
  readonly items = signal<CrmTimelineItem[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly filter = signal<TimelineFilter>('ALL');
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly noteSheet = signal<{ note: InboxNote | null; kind: InboxNote['kind']; body?: string } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null; detail?: string } | null>(null);
  /** The customer's sheet: an existing customer to change, or a new one made from this prospect (prefill, then the CRM's data moves over). */
  readonly customerSheet = signal<{ customer: Customer | null; countries: Country[]; prefill: Partial<Customer> | null } | null>(null);
  /** The contact's own form ("Gegevens bewerken" on a contact's card), with the contact as the ERP has it. */
  readonly contactSheet = signal<Contact | null>(null);
  readonly tagSheet = signal(false);
  /** The files of this relation's mail (read once the card stands); null until then. */
  readonly files = signal<CrmFile[] | null>(null);
  /** "Media, links en documenten" is open. */
  readonly filesOpen = signal(false);
  /** The whole timeline is shown ("Alles tonen"), with its filters. */
  readonly timelineOpen = signal(false);
  readonly downloading = signal<number | null>(null);
  private readonly claude = inject(ClaudeDesk);
  /** The relation as Claude's host on its own page (beside a chat the chat is the host). */
  private claudeHost: ClaudeHost | null = null;
  readonly aiAvailable = computed(() => this.store.summary()?.aiAvailable === true);
  /** When "Bellen" was tapped: coming back to the app within a quarter of an hour offers to note the call. */
  private calledAt = 0;

  readonly drawer = computed(() => this.mode() === 'drawer');
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  readonly many = computed(() => (this.store.summary()?.staff.length ?? 1) > 1);
  readonly partyOf = computed<InboxParty | null>(() => {
    const card = this.card();
    return card ? { type: card.type, id: card.id, name: card.name } : null;
  });

  /**
   * The tiles under the actions: a customer's money and the conversations (four), the conversations alone for a
   * supplier or prospect (two); a contact (the accountant, a carrier) has none. The words behind a figure stand in its
   * title (a desk's hover).
   */
  readonly figures = computed<FigureCell[]>(() => {
    const card = this.card();
    if (!card || card.type === 'CONTACT') return [];
    const cells: FigureCell[] = [];
    const money = card.figures;
    if (money) {
      cells.push({ label: 'Open offertes', value: String(money.openQuotes), sub: money.openQuotes ? `${euroWords(money.openQuotesTotal)} excl. btw` : null, warn: false });
      cells.push({ label: 'Omzet 12 mnd', value: euroWords(money.invoicedYear), sub: 'excl. btw', warn: false });
      cells.push({
        label: 'Openstaand', value: euroWords(money.unpaidTotal), sub: money.unpaidCount ? (money.unpaidCount === 1 ? '1 factuur' : `${money.unpaidCount} facturen`) : null,
        warn: money.unpaidCount > 0,
      });
      cells.push({ label: 'Gesprekken', value: String(card.threads), sub: card.openThreads ? `${card.openThreads} ${TO_ANSWER.toLowerCase()}` : null, warn: false });
    } else {
      cells.push({ label: 'Gesprekken', value: String(card.threads), sub: null, warn: false });
      cells.push({ label: TO_ANSWER, value: String(card.openThreads), sub: null, warn: false });
    }
    return cells;
  });
  /** While the card loads, its tiles already stand (nothing jumps): four for a customer, two for a supplier or prospect. */
  readonly figureSlots = computed(() => (this.type() === 'CONTACT' ? 0 : this.type() === 'CUSTOMER' ? 4 : 2));

  /** The facts as 44 px rows: whom to ask for, every address, the telephone, the site, where, the VAT number, the language, the website login. */
  readonly facts = computed<Fact[]>(() => {
    const card = this.card();
    if (!card) return [];
    const facts: Fact[] = [];
    if (card.contact) facts.push({ key: 'contact', label: 'Contact', value: card.contact, kind: 'text' });
    card.emails.forEach((email, index) => facts.push({ key: 'mail' + index, label: 'E-mail', value: email, kind: 'mail' }));
    if (card.phone) facts.push({ key: 'tel', label: 'Telefoon', value: card.phone, kind: 'tel' });
    if (card.website) facts.push({ key: 'web', label: 'Website', value: card.website, kind: 'web' });
    if (card.address) facts.push({ key: 'address', label: 'Adres', value: card.address, kind: 'text' });
    if (card.vatNumber) facts.push({ key: 'vat', label: 'Btw', value: card.vatNumber, kind: 'text' });
    const language = languageName(card.language);
    if (language) facts.push({ key: 'language', label: 'Taal', value: language, kind: 'text' });
    const login = this.loginLine(card);
    if (login) facts.push({ key: 'login', label: 'Website-login', value: login, kind: 'text' });
    return facts;
  });

  readonly rows = computed<TimelineRow[]>(() => {
    const now = this.store.now();
    const today = todayIso(now);
    return this.items().map((item) => this.row(item, now, today));
  });
  readonly shown = computed(() => {
    const filter = this.filter();
    return this.rows().filter((row) => filter === 'ALL' || (filter === 'MAIL' && row.kind === 'THREAD') || (filter === 'DOCS' && row.kind === 'MOMENT')
      || (filter === 'NOTES' && (row.kind === 'NOTE' || row.kind === 'TASK' || row.kind === 'TOUCH')));
  });
  /** The timeline as it stands: the newest few until "Alles tonen". */
  readonly visibleRows = computed(() => (this.timelineOpen() ? this.shown() : this.rows().slice(0, TIMELINE_SHORT)));

  /** The status pill (a customer's): the status menu opens at it, also from the card's menu. */
  private readonly pill = viewChild<ElementRef<HTMLElement>>('pill');
  /** The timeline's filter chips (once "Alles tonen" is pressed): their end fades while more follows. */
  private readonly chipRow = viewChild<ElementRef<HTMLElement>>('chips');

  private version = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      this.type();
      this.id();
      untracked(() => {
        this.card.set(null);
        this.items.set([]);
        this.nextCursor.set(null);
        this.filter.set('ALL');
        this.files.set(null);
        this.filesOpen.set(false);
        this.timelineOpen.set(false);
        this.contactSheet.set(null);
        void this.load();
      });
    });
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.load(true));
    });
    effect((onCleanup) => onCleanup(watchCut(this.chipRow()?.nativeElement)));
    afterRenderEffect(() => {
      this.layout.state();
      markCut(this.chipRow()?.nativeElement);
    });
    /* Back in the app after "Bellen": one tap notes the call. */
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible' || !this.calledAt) return;
      const away = Date.now() - this.calledAt;
      this.calledAt = 0;
      if (away > 4_000 && away < 15 * 60_000) this.ui.toast('Gebeld?', 'ok', { label: 'Noteren', run: () => this.addNote('CALL') });
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      document.removeEventListener('visibilitychange', onVisible);
      if (this.claudeHost) this.claude.detach(this.claudeHost);
    });
  }

  /** Reads the card and the first page of its timeline; quiet keeps what is shown until the answer is in. Then the files, for their count. */
  async load(quiet = false): Promise<void> {
    const version = ++this.version;
    const type = this.type();
    const id = this.id();
    if (!quiet) {
      this.loading.set(true);
      this.error.set(null);
    }
    try {
      const [card, timeline] = await Promise.all([this.crm.card(type, id), this.crm.timeline(type, id, null, Math.min(60, Math.max(30, this.items().length)))]);
      if (version !== this.version || this.destroyed) return;
      this.card.set(card);
      this.items.set(timeline.items);
      this.nextCursor.set(timeline.nextCursor);
      this.named.emit(card.name);
      void this.loadFiles();
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed || quiet) return;
      this.error.set(messageOf(failure, 'De relatie kon niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  async older(): Promise<void> {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore()) return;
    const version = this.version;
    this.loadingMore.set(true);
    try {
      const page = await this.crm.timeline(this.type(), this.id(), cursor, 30);
      if (version !== this.version || this.destroyed) return;
      const known = new Set(this.items().map((item) => item.key));
      this.items.update((items) => [...items, ...page.items.filter((item) => !known.has(item.key))]);
      this.nextCursor.set(page.nextCursor);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Oudere regels laden is niet gelukt.'), 'err');
    } finally {
      this.loadingMore.set(false);
    }
  }

  /* ------------------------------------------------------------ files */

  setFilter(filter: TimelineFilter): void {
    this.filter.set(filter);
    if (filter === 'FILES') this.filesOpen.set(true);
  }

  private async loadFiles(): Promise<void> {
    const version = this.version;
    try {
      const files = await this.crm.files(this.type(), this.id());
      if (version === this.version && !this.destroyed) this.files.set(files);
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed) return;
      if (this.filesOpen()) this.ui.toast(messageOf(failure, 'De bestanden konden niet worden geladen.'), 'err');
      this.files.set([]);
    }
  }

  fileFacts(file: CrmFile): string {
    return [formatBytes(file.sizeBytes), file.direction === 'OUT' ? 'van ons' : null, chatTime(file.at, this.store.now())].filter(Boolean).join(' · ');
  }

  fileGlyph(file: CrmFile): MailIconName {
    return file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType.startsWith('image/') ? 'image' : 'file';
  }

  /** A long press or right-click on a file: Delen and Downloaden. */
  fileMenu(file: CrmFile, at: Element | { x: number; y: number }): void {
    void this.fileShare.menu(file, at, () => void this.download(file));
  }

  async download(file: CrmFile): Promise<void> {
    if (this.downloading() !== null) return;
    this.downloading.set(file.id);
    try {
      saveBlob(await this.inbox.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het bestand kon niet worden opgehaald.'), 'err');
    } finally {
      this.downloading.set(null);
    }
  }

  /* ------------------------------------------------------------ words */

  statusText(card: CrmCardData): string {
    return statusLabel(card.status) ?? PARTY_LABEL[card.type];
  }

  /** The pill's paint: the status's tone in the mail's calm colours (accent, amber, danger, or neutral). */
  pillTone(card: CrmCardData): string {
    const tone = card.status ? statusTone(card.status) : 'tone-grey';
    return tone === 'tone-green' ? 'is-good' : tone === 'tone-amber' ? 'is-warm' : tone === 'tone-danger' ? 'is-bad' : 'is-quiet';
  }

  /** "Klant · Antwerpen, BE · sinds 2024": only what is known, the kind only when the pill says the status. */
  metaLine(card: CrmCardData): string {
    const since = card.since ? `sinds ${card.since.slice(0, 4)}` : null;
    return [statusLabel(card.status) ? PARTY_LABEL[card.type] : null, card.meta, since].filter(Boolean).join(' · ');
  }

  whenOf(task: InboxTask): string {
    return taskWhen(task, this.store.now());
  }

  toneOf(task: InboxTask): string {
    return taskTone(task.due);
  }

  /** Whose task it is, when the team has more than one person. */
  whoseOf(task: InboxTask): string {
    return task.assigneeName && this.many() ? task.assigneeName : '';
  }

  tel(phone: string): string {
    return telHref(phone);
  }

  /** "Bellen" was tapped: remembered, so the return to the app can offer to note the call. */
  called(): void {
    this.calledAt = Date.now();
  }

  whatsapp(phone: string): string {
    return `https://wa.me/${telHref(phone).replace(/^tel:\+?/, '')}`;
  }

  /** "Bestelt om de 62 dagen · laatste 80 dagen geleden", when the customer has invoices. */
  buyingLine(card: CrmCardData): string | null {
    const buying = card.insight;
    if (!buying || buying.orders === 0 || buying.daysSince === null) return null;
    const last = buying.daysSince === 0 ? 'laatste factuur vandaag' : buying.daysSince === 1 ? 'laatste factuur gisteren' : `laatste factuur ${buying.daysSince} dagen geleden`;
    return buying.everyDays ? `Bestelt om de ${buying.everyDays} dagen · ${last}` : `${buying.orders === 1 ? '1 factuur' : buying.orders + ' facturen'} · ${last}`;
  }

  topLine(card: CrmCardData): string | null {
    const top = card.insight?.top ?? [];
    return top.length ? top.map((entry) => `${entry.name} (${entry.quantity})`).join(' · ') : null;
  }

  /** "Actief · laatst 3 dec", for a customer with a login on the website. */
  loginLine(card: CrmCardData): string | null {
    const login = card.webLogin;
    if (!login) return null;
    const state = login.status === 'ACTIVE' ? 'Actief' : login.status === 'INVITED' ? 'Uitgenodigd' : login.status === 'DISABLED' ? 'Uitgezet' : login.status.toLowerCase();
    return `${state}${login.lastLoginAt ? ' · laatst ' + chatTime(login.lastLoginAt, this.store.now()) : ''}`;
  }

  personLine(person: CrmPerson): string {
    return [person.email, person.mails === 1 ? '1 mail' : `${person.mails} mails`, chatTime(person.lastAt, this.store.now())].join(' · ');
  }

  siteHref(site: string): string {
    return /^https?:\/\//i.test(site) ? site : `https://${site}`;
  }

  canMail(card: CrmCardData): boolean {
    return this.hasMailbox() && card.emails.length > 0;
  }

  private row(item: CrmTimelineItem, now: number, today: string): TimelineRow {
    const base = { key: item.key, kind: item.kind, time: chatTime(item.at, now), pill: null, route: null, note: null };
    if (item.thread) {
      const thread = item.thread;
      const open = waitsOnUs(thread, today);
      /* One mark only: the conversation waits on us. Its own address still stands: the mail app opens the chat it
         belongs to, at this conversation. */
      const icon = thread.lastDirection === 'OUT' ? 'reply' : 'mail';
      return {
        ...base, icon, glyph: crmGlyph(icon), tone: open ? 'accent' : 'quiet', title: thread.subject,
        text: thread.snippet || null, pill: open ? { label: TO_ANSWER, tone: 'is-warm' } : null,
        route: { path: ['/mail', thread.id], query: {} },
      };
    }
    if (item.moment) {
      const moment = item.moment;
      const icon = momentIcon(moment);
      return { ...base, icon, glyph: crmGlyph(icon, 'quotes'), tone: momentTone(moment), title: momentTitle(moment), text: momentFacts(moment) || null, route: momentRoute(moment) };
    }
    if (item.note) {
      const note = item.note;
      const icon = NOTE_ICON[note.kind];
      return { ...base, icon, glyph: crmGlyph(icon, 'note'), tone: 'note', title: `${NOTE_LABEL[note.kind]} · ${note.by}`, text: note.body, note };
    }
    if (item.task) {
      return { ...base, icon: 'check', glyph: 'task', tone: 'good', title: `Klaar: ${item.task.title}`, text: item.task.doneBy };
    }
    const touch = item.touch;
    return { ...base, icon: 'activity', glyph: 'clock', tone: 'quiet', title: touch?.label ?? '', text: touch?.by ?? null };
  }

  /* ------------------------------------------------------------ acting */

  /**
   * The relation's chat, ready to write in. An address that was clicked (one of its addresses, a contact person) is
   * where the mail goes; "Mail" alone writes in the chat as it stands, to the people of its newest conversation. From the
   * drawer this goes to the chat beside it (the card closes, MailStore.openChat); where the drawer is a level of its own
   * it first steps back to that chat (afterDrawer), so Back never finds the card again.
   */
  mail(card: CrmCardData, address?: string): void {
    const party = { type: card.type, id: card.id, name: card.name };
    this.afterDrawer(() => this.store.compose(address ? [address] : [], party));
  }

  /**
   * Where the drawer is a history level of its own (one pane: the phone, the Duo folded, compact height), a way to the
   * chat beside it first closes that level (the place steps back to the chat), then goes on once that navigation has
   * ended. History then never holds [chat, card, chat]: a browser or system Back from the chat never reopens the card
   * (round 9 review F7). It goes on after the render that took the level away, so the chat is in front (no longer
   * inert) when its writing bar takes the cursor. With two panes the card's level takes no history step, and the way
   * goes on at once. The wait outlives this card (it is gone once its level closes), and gives up after 1.5 s, when the
   * place did not navigate.
   */
  private afterDrawer(then: () => void): void {
    if (!this.drawer() || this.layout.panes() !== 1) {
      then();
      return;
    }
    const env = this.env;
    let done = false;
    const go = (navigated: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub.unsubscribe();
      if (navigated) afterNextRender(then, { injector: env });
      else then();
    };
    /* Only an ended navigation brings a render for sure; a cancelled or skipped one goes on at once. */
    const sub = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) go(true);
      else if (event instanceof NavigationCancel || event instanceof NavigationError || event instanceof NavigationSkipped) go(false);
    });
    const timer = setTimeout(() => go(false), 1500);
    this.closed.emit();
  }

  addNote(kind: InboxNote['kind']): void {
    this.noteSheet.set({ note: null, kind });
  }

  editNote(note: InboxNote): void {
    this.noteSheet.set({ note, kind: note.kind });
  }

  noteSaved(): void {
    this.noteSheet.set(null);
    void this.load(true);
    void this.store.poll();
    this.changed.emit();
  }

  addTask(): void {
    this.taskSheet.set({ task: null });
  }

  editTask(task: InboxTask): void {
    this.taskSheet.set({ task });
  }

  taskSaved(): void {
    this.taskSheet.set(null);
    void this.load(true);
    void this.store.poll();
    this.changed.emit();
  }

  /** A task ticked off: the mail's undo bar takes it back within 5 s (no toast, D14). */
  async finish(task: InboxTask): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.crm.changeTask(task.id, { done: true });
      await this.load(true);
      void this.store.poll();
      this.changed.emit();
      this.undo.show({
        text: `Taak klaar · ${task.title}`,
        undo: () => this.crm.changeTask(task.id, { done: false }).then(() => { void this.load(true); void this.store.poll(); this.changed.emit(); }, () => undefined),
      });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De taak kon niet worden gewijzigd.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** The card's "Meer" (the actions row's last disc): a menu at its button in the overlay layer. */
  async openMore(event: Event | null): Promise<void> {
    const anchor = (event?.currentTarget as Element | null) ?? null;
    const id = await this.overlay.menu({ items: this.moreItems(), anchor: anchor ?? { x: 24, y: 120 }, title: this.card()?.name || 'Relatie' });
    if (id) this.pickMore(id);
  }

  moreItems(): MailMenuItem[] {
    const card = this.card();
    if (!card) return [];
    const items: MailMenuItem[] = [];
    if (card.phone) items.push({ id: 'whatsapp', label: 'WhatsApp', hint: card.phone, iconName: 'send' });
    items.push({ id: 'call', label: 'Gebeld noteren', iconName: 'phone' });
    items.push({ id: 'meeting', label: 'Gesproken noteren', iconName: 'customers' });
    items.push({ id: 'tags', label: 'Labels', hint: card.tags.length ? card.tags.join(', ') : undefined, iconName: 'tag', divider: true });
    if (card.type === 'CUSTOMER') items.push({ id: 'status', label: 'Status wijzigen', hint: statusLabel(card.status) ?? 'Geen status', iconName: 'activity' });
    if (card.type === 'PROSPECT') items.push({ id: 'convert', label: 'Klant maken', hint: 'Met alles wat hier staat', iconName: 'customers' });
    if (this.drawer()) {
      /* Beside its chat the card never opens that chat again; the relation's own place is one row away (8.1). */
      items.push({ id: 'relations', label: 'Openen in Relaties', iconName: 'customers', divider: true });
    } else {
      items.push({
        id: 'chat', label: 'Chat openen', hint: card.threads ? (card.threads === 1 ? '1 gesprek' : `${card.threads} gesprekken`) : undefined, iconName: 'inbox', divider: true,
      });
    }
    items.push({ id: 'edit', label: 'Gegevens bewerken', hint: card.type === 'CUSTOMER' || card.type === 'CONTACT' ? undefined : 'In het ERP', iconName: 'pencil' });
    return items;
  }

  /** A row of the card's "…" (its own menu, or the native bar's: `host`, whose Status choices then tell the host). */
  pickMore(id: string, host = false): void {
    const card = this.card();
    if (!card) return;
    if (id === 'call') this.addNote('CALL');
    else if (id === 'meeting') this.addNote('MEETING');
    else if (id === 'whatsapp' && card.phone) window.open(this.whatsapp(card.phone), '_blank', 'noopener');
    else if (id === 'tags') this.tagSheet.set(true);
    else if (id === 'status') void this.openStatus(null, host);
    else if (id === 'convert') void this.makeCustomer(card);
    else if (id === 'chat') this.openChat(card);
    else if (id === 'relations') void this.router.navigate(relationLink(card.type, card.id));
    else if (id === 'edit') void this.edit(card);
  }

  /** The relation's chat: every conversation with them in one view (beside the chat already: the drawer closes). */
  private openChat(card: CrmCardData): void {
    if (this.drawer()) {
      this.closed.emit();
      return;
    }
    const chat = chatLink(chatKeyOfParty(card.type, card.id));
    void this.router.navigate([chat.path], { queryParams: chat.query });
  }

  /**
   * Anders koppelen: the chat's Koppelen sheet lives in the chat. Where the card is a level of its own (the phone, the
   * Duo) the chat is out of sight, so the drawer closes first and the sheet rises over the chat.
   */
  relinkPressed(): void {
    if (this.layout.drawer() === 'push') this.closed.emit();
    this.relink.emit();
  }

  /* ------------------------------------------------------------ status, labels, briefing */

  /** A customer's status, one press away: the ERP's own five, at the pill (or, from the menu, at the pill too). */
  async openStatus(event: Event | null, host = false): Promise<void> {
    const card = this.card();
    if (!card || card.type !== 'CUSTOMER' || this.busy()) return;
    const anchor = (event?.currentTarget as Element | null) ?? this.pill()?.nativeElement ?? { x: 24, y: 160 };
    const id = await this.overlay.menu({ items: this.statusItems(), anchor, title: 'Status', host });
    if (id) void this.pickStatus(id);
  }

  statusItems(): MailMenuItem[] {
    const current = this.card()?.status ?? null;
    return CRM_STATUSES.map((status) => ({ id: status.value, label: status.label, checked: current === status.value }));
  }

  /**
   * A customer's status is the ERP's own field: saved the way the customer's sheet saves it (the whole customer
   * through the ERP's own call, so its checks and its Logboek line apply), with only the status changed.
   */
  async pickStatus(status: string): Promise<void> {
    const card = this.card();
    if (!card || card.type !== 'CUSTOMER' || card.status === status || this.busy()) return;
    this.busy.set(true);
    try {
      const customer = (await this.sales.customers()).find((entry) => entry.id === card.id);
      if (!customer) throw new Error('Deze klant bestaat niet meer.');
      /* Without the contact moments in the body the ERP keeps the ones it has (CustomerService.update). */
      await this.sales.updateCustomer(card.id, { ...customer, crmStatus: status as Customer['crmStatus'], touchpoints: undefined });
      await this.load(true);
      this.changed.emit();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De status kon niet worden gewijzigd.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  tagsSaved(tags: string[]): void {
    this.tagSheet.set(false);
    const card = this.card();
    if (card) this.card.set({ ...card, tags });
    this.changed.emit();
  }

  /**
   * Samenvatten (ai-ontwerp 5.7, the briefing before a call): Claude's panel with "Relatie" chosen. Beside a chat the
   * chat is the panel's host; on the relation's own page the card is.
   */
  summarize(opener: Element): void {
    const card = this.card();
    if (!card || !this.aiAvailable()) return;
    if (!this.drawer()) {
      const host = this.claudeHost?.id === `rel:${card.type}:${card.id}` ? this.claudeHost : this.relationHost(card);
      this.claudeHost = host;
      this.claude.attach(host);
    }
    this.claude.summarize('relation', opener);
  }

  private relationHost(card: CrmCardData): ClaudeHost {
    return {
      id: `rel:${card.type}:${card.id}`, chatKey: null, ai: this.aiAvailable, context: signal(card.name), threadId: signal(null),
      relation: signal({ type: card.type, id: card.id }), newest: signal(null), writer: signal(null), canNote: signal(true), canPlan: signal(false),
      note: (text) => this.noteSheet.set({ note: null, kind: 'NOTE', body: text }),
      task: (text) => this.taskSheet.set({ task: null, detail: text }),
      plan: () => undefined,
      openFile: () => undefined,
    };
  }

  /** A prospect becomes a customer: the ERP's own new-customer form, filled from the prospect; once saved, the CRM's data moves over. */
  private async makeCustomer(card: CrmCardData): Promise<void> {
    try {
      const countries = await this.sales.countries();
      const prefill: Partial<Customer> = { company: card.name, email: card.emails[0] ?? '' };
      if (card.countryCode && countries.some((country) => country.code === card.countryCode)) prefill.countryCode = card.countryCode;
      if (card.phone) prefill.phone = card.phone;
      this.customerSheet.set({ customer: null, countries, prefill });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het klantformulier kon niet worden geopend.'), 'err');
    }
  }

  /** The customer's or the contact's own sheet in place; a supplier or prospect has a page of its own in the ERP. */
  async edit(card: CrmCardData): Promise<void> {
    if (card.type === 'CONTACT') {
      try {
        const contact = await this.contacts.get(card.id);
        /* Another card may have opened meanwhile: its form is not this one. */
        if (!this.destroyed && this.type() === 'CONTACT' && this.id() === card.id) this.contactSheet.set(contact);
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Het contact kon niet worden geopend.'), 'err');
      }
      return;
    }
    if (card.type !== 'CUSTOMER') {
      const target = partyRoute({ type: card.type, id: card.id, name: card.name });
      void this.router.navigate([target.path], { queryParams: target.query });
      return;
    }
    try {
      const [customers, countries] = await Promise.all([this.sales.customers(), this.sales.countries()]);
      const customer = customers.find((entry) => entry.id === card.id);
      if (customer) this.customerSheet.set({ customer, countries, prefill: null });
      else this.ui.toast('Deze klant bestaat niet meer.', 'err');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    }
  }

  async customerSaved(customer: Customer): Promise<void> {
    const made = this.customerSheet()?.customer === null;
    this.customerSheet.set(null);
    const card = this.card();
    if (made && card?.type === 'PROSPECT' && customer.id !== null) {
      /* The prospect is a customer now: its conversations, notes, tasks and labels go with it. */
      try {
        await this.crm.convertProspect(card.id, customer.id);
        this.changed.emit();
        void this.store.poll();
        /* Beside a chat: the customer's chat takes the prospect's place (its key changed); else the customer's card. With
           one pane the card's level closes first and the customer's chat then replaces the prospect's history entry,
           so no Back leads to the prospect that is gone (two panes: openChat replaces by itself). */
        if (this.drawer()) {
          const key = chatKeyOfParty('CUSTOMER', customer.id);
          const router = this.router;
          const store = this.store;
          const onePane = this.layout.panes() === 1;
          this.afterDrawer(() => {
            if (onePane) void router.navigate(['/mail'], { queryParams: { chat: key, m: null, kaart: null }, queryParamsHandling: 'merge', replaceUrl: true });
            else store.openChat(key);
          });
        } else void this.router.navigate(relationLink('CUSTOMER', customer.id));
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'De klant is gemaakt, maar de gegevens van de prospect zijn niet overgezet.'), 'err');
      }
      return;
    }
    void this.load(true);
    this.changed.emit();
  }

  /** The contact's form saved (and said so): the card and the list beside it read again; mail may now find its way to this contact. */
  contactSaved(): void {
    this.contactSheet.set(null);
    void this.load(true);
    void this.store.poll();
    this.changed.emit();
  }

  /** The contact is gone: nothing is left to show here, so the list takes over (beside a chat: the drawer closes). */
  contactRemoved(): void {
    this.contactSheet.set(null);
    void this.store.poll();
    this.changed.emit();
    if (this.drawer()) this.closed.emit();
    else void this.router.navigate(['/mail/relaties'], { queryParamsHandling: 'preserve', replaceUrl: true });
  }
}
