import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { chatKeyOfParty, chatLink } from '../../core/api/chat-api';
import { ContactsApi, type Contact } from '../../core/api/contacts-api';
import { CrmApi, type CrmCard as CrmCardData, type CrmFile, type CrmPerson, type CrmTimelineItem } from '../../core/api/crm-api';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import { InboxApi, type InboxNote, type InboxParty, type InboxPartyType, type InboxTask } from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { HostBridge } from '../../core/platform/host-bridge';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import { formatBytes } from '../../shared/format-bytes';
import { ContactSheet } from '../contacts/contact-sheet';
import { CRM_STATUSES } from '../customers/customer-form';
import { CustomerSheet } from '../customers/customer-sheet';
import { NOTE_ICON, NOTE_LABEL, TO_ANSWER, languageName, relationLink, statusLabel, statusTone, taskTone, taskWhen, telHref, waitsOnUs } from './crm-model';
import { CrmAiSheet, CrmNoteSheet, CrmTagSheet, CrmTaskSheet } from './crm-sheets';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL, euroWords, momentFacts, momentIcon, momentRoute, momentTitle, momentTone, partyRoute, rowTime, todayIso } from './inbox-model';
import { MailStore } from './mail-store';

type TimelineFilter = 'ALL' | 'MAIL' | 'DOCS' | 'NOTES' | 'FILES';

/** One line of the timeline as the card draws it. */
interface TimelineRow {
  key: string;
  kind: CrmTimelineItem['kind'];
  icon: string;
  tone: string;
  title: string;
  text: string | null;
  time: string;
  pill: { label: string; tone: string } | null;
  route: { path: string | unknown[]; query: Record<string, string | number> } | null;
  note: InboxNote | null;
}

interface FigureCell { label: string; value: string; sub: string | null; warn: boolean }

/**
 * One relation's card: who they are and where they stand (status, since when, language), the actions (mail, call,
 * note, task), a customer's money in four figures, how to reach them, what is still to do, and the timeline of
 * everything that happened: conversations, the ERP's documents and requests, notes, finished tasks, contact moments.
 * A contact (the accountant, a carrier) has the same card without a status, money or a buying line: its role stands
 * where a customer's place does.
 *
 * The party's own data (name, status, addresses) is the ERP's: "Gegevens bewerken" opens the customer's or the
 * contact's sheet in place (a supplier's or prospect's page), nothing is changed here. Notes and tasks are the CRM's
 * own. "Mail" and every address open the relation's chat with the writing bar ready (MailStore.compose); a
 * conversation in the timeline opens that chat at the conversation. It follows the server quietly (the store's
 * change token). Rules in crm.scss under .crm-card.
 */
@Component({
  selector: 'app-crm-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    NgTemplateOutlet, RouterLink, Icon, Skeleton, LoadError, ContextMenu, InboxAvatar, CrmNoteSheet, CrmTaskSheet, CrmTagSheet, CrmAiSheet, CustomerSheet, ContactSheet,
  ],
  templateUrl: './crm-card.html',
  styleUrls: ['./crm.scss', './crm-duo.scss'],
})
export class CrmCard {
  readonly desktop = inject(DesktopViewport);
  private readonly bridge = inject(HostBridge);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  private readonly crm = inject(CrmApi);
  private readonly inbox = inject(InboxApi);
  private readonly sales = inject(SalesApi);
  private readonly contacts = inject(ContactsApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);

  readonly type = input.required<InboxPartyType>();
  readonly id = input.required<number>();
  /** A phone layout without a page bar for this card (the open Duo's split in the home-screen app): its head carries the "…". */
  readonly ownMore = input(false);
  /** The head's own "…": never in Enrosed Mail's detail column, whose descriptor carries the card's rows (decision 2). */
  readonly showMore = computed(() => this.ownMore() && this.bridge.role !== 'detail');
  /** A note or task changed: the list beside the card counts again. */
  readonly changed = output<void>();
  /** The relation's name, once it is known (the phone names its bar after it). */
  readonly named = output<string>();
  /* LEGACY r9 (web-architecture 8.1, frozen in wave 1): where the card stands (the Relaties page, or the drawer beside a
     chat) and the drawer's close. web-crm gives them their meaning; until then `mode` is ignored and `closed` never fires. */
  readonly mode = input<'page' | 'drawer'>('page');
  readonly closed = output<void>();

  readonly filters: readonly { id: TimelineFilter; label: string }[] = [
    { id: 'ALL', label: 'Alles' }, { id: 'MAIL', label: 'Mail' }, { id: 'DOCS', label: 'Documenten' }, { id: 'NOTES', label: 'Notities' },
    { id: 'FILES', label: 'Bestanden' },
  ];
  readonly card = signal<CrmCardData | null>(null);
  readonly items = signal<CrmTimelineItem[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly filter = signal<TimelineFilter>('ALL');
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly noteSheet = signal<{ note: InboxNote | null; kind: InboxNote['kind'] } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null } | null>(null);
  readonly moreMenu = signal<MenuPoint | null | false>(false);
  /** The customer's sheet: an existing customer to change, or a new one made from this prospect (prefill, then the CRM's data moves over). */
  readonly customerSheet = signal<{ customer: Customer | null; countries: Country[]; prefill: Partial<Customer> | null } | null>(null);
  /** The contact's own form ("Gegevens bewerken" on a contact's card), with the contact as the ERP has it. */
  readonly contactSheet = signal<Contact | null>(null);
  readonly statusMenu = signal<MenuPoint | null | false>(false);
  readonly tagSheet = signal(false);
  /** The files of this relation's mail, read when "Bestanden" is chosen; null until then. */
  readonly files = signal<CrmFile[] | null>(null);
  readonly downloading = signal<number | null>(null);
  /** The briefing Claude wrote, in its sheet; null when closed. */
  readonly aiSheet = signal<{ loading: boolean; text: string; error: string | null; keeping: boolean } | null>(null);
  readonly aiAvailable = computed(() => this.store.summary()?.aiAvailable === true);
  /** When "Bellen" was tapped: coming back to the app within a quarter of an hour offers to note the call. */
  private calledAt = 0;

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  readonly many = computed(() => (this.store.summary()?.staff.length ?? 1) > 1);
  readonly partyOf = computed<InboxParty | null>(() => {
    const card = this.card();
    return card ? { type: card.type, id: card.id, name: card.name } : null;
  });

  /** The figures under the head: a customer's money, and the conversations; a contact (the accountant, a carrier) has none. */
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
    }
    cells.push({ label: 'Gesprekken', value: String(card.threads), sub: card.openThreads ? `${card.openThreads} ${TO_ANSWER.toLowerCase()}` : null, warn: false });
    return cells;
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
        this.aiSheet.set(null);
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
    });
  }

  /** Reads the card and the first page of its timeline; quiet keeps what is shown until the answer is in. */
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
      if (this.files() !== null) void this.loadFiles();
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
    if (filter === 'FILES' && this.files() === null) void this.loadFiles();
  }

  private async loadFiles(): Promise<void> {
    const version = this.version;
    try {
      const files = await this.crm.files(this.type(), this.id());
      if (version === this.version && !this.destroyed) this.files.set(files);
    } catch (failure: unknown) {
      if (version === this.version) {
        this.files.set([]);
        this.ui.toast(messageOf(failure, 'De bestanden konden niet worden geladen.'), 'err');
      }
    }
  }

  fileFacts(file: CrmFile): string {
    return [formatBytes(file.sizeBytes), file.direction === 'OUT' ? 'van ons' : null, rowTime(file.at, this.store.now())].filter(Boolean).join(' · ');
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

  statusTone(card: CrmCardData): string {
    return card.status ? statusTone(card.status) : 'tone-grey';
  }

  /** "Klant · Antwerpen, BE · sinds 2024 · Frans": only what is known, the kind only when the pill says the status. */
  metaLine(card: CrmCardData): string {
    const since = card.since ? `sinds ${card.since.slice(0, 4)}` : null;
    return [statusLabel(card.status) ? PARTY_LABEL[card.type] : null, card.meta, since, languageName(card.language)].filter(Boolean).join(' · ');
  }

  whenOf(task: InboxTask): string {
    return taskWhen(task, this.store.now());
  }

  toneOf(task: InboxTask): string {
    return taskTone(task.due);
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

  /** "Weblogin actief · laatst 3 dec", for a customer with a login on the website. */
  loginLine(card: CrmCardData): string | null {
    const login = card.webLogin;
    if (!login) return null;
    const state = login.status === 'ACTIVE' ? 'actief' : login.status === 'INVITED' ? 'uitgenodigd' : login.status === 'DISABLED' ? 'uitgezet' : login.status.toLowerCase();
    return `Weblogin ${state}${login.lastLoginAt ? ' · laatst ' + rowTime(login.lastLoginAt, this.store.now()) : ''}`;
  }

  personLine(person: CrmPerson): string {
    return [person.email, person.mails === 1 ? '1 mail' : `${person.mails} mails`, rowTime(person.lastAt, this.store.now())].join(' · ');
  }

  siteHref(site: string): string {
    return /^https?:\/\//i.test(site) ? site : `https://${site}`;
  }

  canMail(card: CrmCardData): boolean {
    return this.hasMailbox() && card.emails.length > 0;
  }

  private row(item: CrmTimelineItem, now: number, today: string): TimelineRow {
    const base = { key: item.key, kind: item.kind, time: rowTime(item.at, now), pill: null, route: null, note: null };
    if (item.thread) {
      const thread = item.thread;
      const open = waitsOnUs(thread, today);
      /* One mark only: the conversation waits on us. Its own address still stands: the mail app opens the chat it
         belongs to, at this conversation. */
      return {
        ...base, icon: thread.lastDirection === 'OUT' ? 'reply' : 'mail', tone: open ? 'accent' : 'quiet', title: thread.subject,
        text: thread.snippet || null, pill: open ? { label: TO_ANSWER, tone: 'tone-amber' } : null,
        route: { path: ['/mail', thread.id], query: {} },
      };
    }
    if (item.moment) {
      const moment = item.moment;
      return { ...base, icon: momentIcon(moment), tone: momentTone(moment), title: momentTitle(moment), text: momentFacts(moment) || null, route: momentRoute(moment) };
    }
    if (item.note) {
      const note = item.note;
      return { ...base, icon: NOTE_ICON[note.kind], tone: 'note', title: `${NOTE_LABEL[note.kind]} · ${note.by}`, text: note.body, note };
    }
    if (item.task) {
      return { ...base, icon: 'check', tone: 'good', title: `Klaar: ${item.task.title}`, text: item.task.doneBy };
    }
    const touch = item.touch;
    return { ...base, icon: 'activity', tone: 'quiet', title: touch?.label ?? '', text: touch?.by ?? null };
  }

  /* ------------------------------------------------------------ acting */

  /**
   * The relation's chat, ready to write in. An address that was clicked (one of its addresses, a contact person) is
   * where the mail goes; "Mail" alone writes in the chat as it stands, to the people of its newest conversation.
   */
  mail(card: CrmCardData, address?: string): void {
    this.store.compose(address ? [address] : [], { type: card.type, id: card.id, name: card.name });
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

  async finish(task: InboxTask): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.crm.changeTask(task.id, { done: true });
      await this.load(true);
      void this.store.poll();
      this.changed.emit();
      this.ui.toast('Taak klaar', 'ok', {
        label: 'Ongedaan maken',
        run: () => void this.crm.changeTask(task.id, { done: false }).then(() => { void this.load(true); void this.store.poll(); this.changed.emit(); }, () => undefined),
      });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De taak kon niet worden gewijzigd.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** The "…" of a relation; the phone's page bar opens it too. */
  openMore(event: Event | null): void {
    const rect = this.desktop.active() ? (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect() : undefined;
    this.moreMenu.set(rect ? { x: Math.max(8, rect.right - 260), y: rect.bottom + 4 } : null);
  }

  moreItems(): ContextMenuItem[] {
    const card = this.card();
    if (!card) return [];
    const items: ContextMenuItem[] = [];
    if (this.aiAvailable() && !this.desktop.active()) items.push({ id: 'brief', label: 'Briefing van Claude', hint: 'Voor je belt', iconName: 'auto' });
    if (card.phone) items.push({ id: 'whatsapp', label: 'WhatsApp', hint: card.phone, iconName: 'send' });
    items.push({ id: 'call', label: 'Gebeld noteren', iconName: 'phone' });
    items.push({ id: 'meeting', label: 'Gesproken noteren', iconName: 'customers' });
    items.push({ id: 'tags', label: 'Labels', hint: card.tags.length ? card.tags.join(', ') : undefined, iconName: 'tag', divider: true });
    if (card.type === 'CUSTOMER') items.push({ id: 'status', label: 'Status wijzigen', hint: statusLabel(card.status) ?? 'Geen status', iconName: 'activity' });
    if (card.type === 'PROSPECT') items.push({ id: 'convert', label: 'Klant maken', hint: 'Met alles wat hier staat', iconName: 'customers' });
    items.push({
      id: 'chat', label: 'Chat openen', hint: card.threads ? (card.threads === 1 ? '1 gesprek' : `${card.threads} gesprekken`) : undefined, iconName: 'inbox', divider: true,
    });
    items.push({ id: 'edit', label: 'Gegevens bewerken', hint: card.type === 'CUSTOMER' || card.type === 'CONTACT' ? undefined : 'In het ERP', iconName: 'pencil' });
    return items;
  }

  pickMore(id: string): void {
    this.moreMenu.set(false);
    const card = this.card();
    if (!card) return;
    if (id === 'call') this.addNote('CALL');
    else if (id === 'meeting') this.addNote('MEETING');
    else if (id === 'brief') void this.brief();
    else if (id === 'whatsapp' && card.phone) window.open(this.whatsapp(card.phone), '_blank', 'noopener');
    else if (id === 'tags') this.tagSheet.set(true);
    else if (id === 'status') this.statusMenu.set(null);
    else if (id === 'convert') void this.makeCustomer(card);
    else if (id === 'chat') this.openChat(card);
    else if (id === 'edit') void this.edit(card);
  }

  /** The relation's chat: every conversation with them in one view. */
  private openChat(card: CrmCardData): void {
    const chat = chatLink(chatKeyOfParty(card.type, card.id));
    void this.router.navigate([chat.path], { queryParams: chat.query });
  }

  /* ------------------------------------------------------------ status, labels, briefing */

  openStatus(event: Event | null): void {
    const rect = this.desktop.active() ? (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect() : undefined;
    this.statusMenu.set(rect ? { x: Math.max(8, rect.left), y: rect.bottom + 4 } : null);
  }

  statusItems(): ContextMenuItem[] {
    const current = this.card()?.status ?? null;
    return CRM_STATUSES.map((status) => ({ id: status.value, label: status.label, checked: current === status.value }));
  }

  /**
   * A customer's status is the ERP's own field: saved the way the customer's sheet saves it (the whole customer
   * through the ERP's own call, so its checks and its Logboek line apply), with only the status changed.
   */
  async pickStatus(status: string): Promise<void> {
    this.statusMenu.set(false);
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
      this.ui.toast(`Status: ${statusLabel(status) ?? status}`);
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

  /** What to know before calling: Claude reads the card and the newest of the timeline, and writes a few Dutch lines. */
  async brief(): Promise<void> {
    const type = this.type();
    const id = this.id();
    this.aiSheet.set({ loading: true, text: '', error: null, keeping: false });
    try {
      const brief = await this.crm.aiBrief(type, id);
      if (this.aiSheet() && this.id() === id) this.aiSheet.set({ loading: false, text: brief.text, error: null, keeping: false });
    } catch (failure: unknown) {
      if (this.aiSheet()) this.aiSheet.set({ loading: false, text: '', error: messageOf(failure, 'De briefing is niet gelukt. Probeer het opnieuw.'), keeping: false });
    }
  }

  async keepBrief(text: string): Promise<void> {
    const sheet = this.aiSheet();
    const party = this.partyOf();
    if (!sheet || !party || sheet.keeping) return;
    this.aiSheet.set({ ...sheet, keeping: true });
    try {
      await this.crm.addNote({ partyType: party.type, partyId: party.id, kind: 'NOTE', body: `Briefing (Claude):\n${text}` });
      this.aiSheet.set(null);
      this.noteSaved();
    } catch (failure: unknown) {
      this.aiSheet.set({ ...sheet, keeping: false });
      this.ui.toast(messageOf(failure, 'De notitie kon niet worden bewaard.'), 'err');
    }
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
  private async edit(card: CrmCardData): Promise<void> {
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
        void this.router.navigate(relationLink('CUSTOMER', customer.id));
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

  /** The contact is gone: nothing is left to show here, so the list takes over. */
  contactRemoved(): void {
    this.contactSheet.set(null);
    void this.store.poll();
    this.changed.emit();
    void this.router.navigate(['/mail/relaties'], { queryParamsHandling: 'preserve', replaceUrl: true });
  }
}
