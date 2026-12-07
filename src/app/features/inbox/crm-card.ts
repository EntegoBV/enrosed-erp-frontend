import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { CrmApi, type CrmCard as CrmCardData, type CrmTimelineItem } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import type { InboxNote, InboxParty, InboxPartyType, InboxTask } from '../../core/api/inbox-api';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import { CustomerSheet } from '../customers/customer-sheet';
import { KIND_WORD, NOTE_ICON, NOTE_LABEL, languageName, statusLabel, statusTone, taskTone, taskWhen, telHref } from './crm-model';
import { CrmNoteSheet, CrmTaskSheet } from './crm-sheets';
import { InboxAvatar } from './inbox-avatar';
import {
  PARTY_LABEL, STATE_LABEL, STATE_TONE, euroWords, momentFacts, momentIcon, momentRoute, momentTitle, momentTone, partyRoute, rowTime,
} from './inbox-model';
import { MailStore } from './mail-store';

type TimelineFilter = 'ALL' | 'MAIL' | 'DOCS' | 'NOTES';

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
 *
 * The party's own data (name, status, addresses) is the ERP's: "Gegevens bewerken" opens the customer's sheet in
 * place (a supplier's or prospect's page), nothing is changed here. Notes and tasks are the CRM's own. It follows
 * the server quietly (the store's change token). Rules in crm.scss under .crm-card.
 */
@Component({
  selector: 'app-crm-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, RouterLink, Icon, Skeleton, LoadError, ContextMenu, InboxAvatar, CrmNoteSheet, CrmTaskSheet, CustomerSheet],
  templateUrl: './crm-card.html',
  styleUrl: './crm.scss',
})
export class CrmCard {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);

  readonly type = input.required<InboxPartyType>();
  readonly id = input.required<number>();
  /** A phone layout without a page bar for this card (the unfolded Duo held sideways, beside the list): its head carries the "…". */
  readonly ownMore = input(false);
  /** A note or task changed: the list beside the card counts again. */
  readonly changed = output<void>();
  /** The relation's name, once it is known (the phone names its bar after it). */
  readonly named = output<string>();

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
  readonly noteSheet = signal<{ note: InboxNote | null; kind: InboxNote['kind'] } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null } | null>(null);
  readonly moreMenu = signal<MenuPoint | null | false>(false);
  readonly customerSheet = signal<{ customer: Customer; countries: Country[] } | null>(null);

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  readonly many = computed(() => (this.store.summary()?.staff.length ?? 1) > 1);
  readonly partyOf = computed<InboxParty | null>(() => {
    const card = this.card();
    return card ? { type: card.type, id: card.id, name: card.name } : null;
  });

  /** The figures under the head: a customer's money, and for everyone the conversations. */
  readonly figures = computed<FigureCell[]>(() => {
    const card = this.card();
    if (!card) return [];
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
    cells.push({ label: 'Gesprekken', value: String(card.threads), sub: card.openThreads ? `${card.openThreads} open` : null, warn: false });
    return cells;
  });

  readonly rows = computed<TimelineRow[]>(() => {
    const now = this.store.now();
    const card = this.card();
    return this.items().map((item) => this.row(item, now, card));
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
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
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

  siteHref(site: string): string {
    return /^https?:\/\//i.test(site) ? site : `https://${site}`;
  }

  canMail(card: CrmCardData): boolean {
    return this.hasMailbox() && card.emails.length > 0;
  }

  private row(item: CrmTimelineItem, now: number, card: CrmCardData | null): TimelineRow {
    const base = { key: item.key, kind: item.kind, time: rowTime(item.at, now), pill: null, route: null, note: null };
    if (item.thread) {
      const thread = item.thread;
      return {
        ...base, icon: thread.lastDirection === 'OUT' ? 'reply' : 'mail', tone: thread.state === 'OPEN' ? 'accent' : 'quiet', title: thread.subject,
        text: thread.snippet || null, pill: thread.state === 'DONE' ? null : { label: STATE_LABEL[thread.state], tone: STATE_TONE[thread.state] },
        route: { path: ['/mail', thread.id], query: card ? { [KIND_WORD[card.type]]: card.id } : {} },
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

  mail(card: CrmCardData, address?: string): void {
    const to = address ?? card.emails[0];
    this.store.compose(to ? [to] : [], { type: card.type, id: card.id, name: card.name });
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
    return [
      { id: 'call', label: 'Gebeld noteren', iconName: 'phone' },
      { id: 'meeting', label: 'Gesproken noteren', iconName: 'customers' },
      { id: 'threads', label: 'Alle gesprekken', hint: card.threads ? String(card.threads) : undefined, iconName: 'inbox', divider: true },
      { id: 'edit', label: 'Gegevens bewerken', hint: card.type === 'CUSTOMER' ? undefined : 'In het ERP', iconName: 'pencil' },
    ];
  }

  pickMore(id: string): void {
    this.moreMenu.set(false);
    const card = this.card();
    if (!card) return;
    if (id === 'call') this.addNote('CALL');
    else if (id === 'meeting') this.addNote('MEETING');
    else if (id === 'threads') void this.router.navigate(['/mail'], { queryParams: { [KIND_WORD[card.type]]: card.id } });
    else if (id === 'edit') void this.edit(card);
  }

  /** The customer's own sheet in place; a supplier or prospect has a page of its own in the ERP. */
  private async edit(card: CrmCardData): Promise<void> {
    if (card.type !== 'CUSTOMER') {
      const target = partyRoute({ type: card.type, id: card.id, name: card.name });
      void this.router.navigate([target.path], { queryParams: target.query });
      return;
    }
    try {
      const [customers, countries] = await Promise.all([this.sales.customers(), this.sales.countries()]);
      const customer = customers.find((entry) => entry.id === card.id);
      if (customer) this.customerSheet.set({ customer, countries });
      else this.ui.toast('Deze klant bestaat niet meer.', 'err');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    }
  }

  customerSaved(): void {
    this.customerSheet.set(null);
    void this.load(true);
    this.changed.emit();
  }
}
