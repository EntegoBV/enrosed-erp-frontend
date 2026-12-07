import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input,
  output, signal, untracked, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import {
  InboxApi, type InboxAttachment, type InboxMessage, type InboxMoment, type InboxNote, type InboxStaff, type InboxState, type InboxSuggestion,
  type InboxTask, type InboxThreadDetail, type InboxThreadRow,
} from '../../core/api/inbox-api';
import { Auth } from '../../core/api/auth';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import type { Country, Customer } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { formatBytes } from '../../shared/format-bytes';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { CustomerSheet } from '../customers/customer-sheet';
import {
  NOTE_ICON, NOTE_LABEL, TOPIC_ICON, TOPIC_LABEL, fillTemplate, firstName, languageName, relationLink, taskWhen, telHref, templatesFor, type TemplateFacts,
} from './crm-model';
import { CrmAiSheet, CrmNoteSheet, CrmTaskSheet } from './crm-sheets';
import { InboxAvatar } from './inbox-avatar';
import { InboxBody } from './inbox-body';
import { InboxComposer, InboxDrafts } from './inbox-composer';
import { InboxLinkSheet } from './inbox-link-sheet';
import {
  PARTY_LABEL, STATE_LABEL, STATE_TONE, attachmentIcon, clockTime, dayLabel, dayOf, followUpChoices, followUpWords, momentFacts, momentIcon,
  momentNote, momentRoute, momentTitle, momentTone, partyRoute, threadName,
} from './inbox-model';
import { MailStore } from './mail-store';

/** One mail as the chat draws it. */
interface MailItem {
  type: 'mail';
  key: string;
  mail: InboxMessage;
  /** The day line above it, when this mail is the first of its day. */
  day: string | null;
  /** The "Nieuw" line above it: the first mail that was unread when the conversation opened. */
  fresh: boolean;
  /** The sender's name above an incoming bubble, when it is another person than the bubble before. */
  from: string | null;
  time: string;
  /** A laid-out mail (tables, pictures) takes the conversation's width instead of a bubble's. */
  wide: boolean;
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
}

/** An internal note written in this conversation: ours alone, never sent. */
interface NoteItem {
  type: 'note';
  key: string;
  note: InboxNote;
  day: string | null;
  time: string;
  title: string;
  icon: string;
}

/** A follow-up task that hangs on this conversation, at the moment it was made. */
interface TaskItem {
  type: 'task';
  key: string;
  task: InboxTask;
  day: string | null;
  time: string;
  facts: string;
}

type ChatItem = MailItem | MomentItem | NoteItem | TaskItem;

/** One smart find above the chat: what the mail is about, its language, haste, a telephone or website to tap. */
interface SmartChip { key: string; icon: string; label: string; href: string | null; external: boolean; urgent: boolean }

/**
 * One conversation: who it is with, the mails in order, and the only place its state changes.
 *
 * Reading: the mails stand as a chat (Emre, 2026-12-07: "beetje zoals WhatsApp"): theirs left, ours right in the
 * accent tint, each with its time, a line where a new day starts and "Nieuw" above the first unread one. The
 * conversation opens at its newest mail, or at that line. Quoted earlier mail stays folded, so a reply reads as the
 * few lines someone wrote; a laid-out mail (tables, pictures) takes the full width. Opening a conversation marks it
 * read, here and in Gmail. The name in the head opens the customer's sheet (a supplier's or prospect's page); an
 * address nobody knows yet offers "Koppelen", which can also make a new customer of it.
 * Acting: a desk writes in the bar under the chat, which grows into the full form (recipients, files) once it has the
 * focus; a phone has a glass dock whose "Antwoord" opens that form in a sheet. A sent answer puts the conversation
 * on Wacht. Open, Wacht (with the day it should come back) and Afgehandeld are the three states: on a desk in the
 * head, on a phone in the dock; the list hears every change through `changed` and decides what stays in view.
 * The rules live in inbox-thread.scss, all under app-inbox-thread (encapsulation off, like the list recipe).
 */
@Component({
  selector: 'app-inbox-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    RouterLink, NgTemplateOutlet, Icon, Skeleton, LoadError, Sheet, ContextMenu, InboxAvatar, InboxBody, InboxComposer, InboxLinkSheet, CustomerSheet, CrmNoteSheet,
    CrmTaskSheet, CrmAiSheet,
  ],
  templateUrl: './inbox-thread.html',
  styleUrl: './inbox-thread.scss',
})
export class InboxThread {
  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(InboxApi);
  private readonly crm = inject(CrmApi);
  private readonly sales = inject(SalesApi);
  private readonly auth = inject(Auth);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly drafts = inject(InboxDrafts);
  readonly store = inject(MailStore);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly composer = viewChild<InboxComposer>('composer');
  private readonly footer = viewChild<ElementRef<HTMLElement>>('foot');
  /** The first mail that was unread when the conversation opened: "Nieuw" stands above it until another opens. */
  private readonly firstUnread = signal<number | null>(null);
  /** Until when the view keeps to its newest mail while the mails above still find their height. */
  private stickUntil = 0;
  private readonly sheetComposer = viewChild<InboxComposer>('sheetComposer');

  readonly threadId = input.required<number>();
  /** The row as the list knows it: its name and subject stand while the mail loads. */
  readonly preview = input<InboxThreadRow | null>(null);
  readonly staff = input<readonly InboxStaff[]>([]);
  /** More than one mailbox in play: the head then says which one this conversation sits in. */
  readonly manyMailboxes = input(false);
  /**
   * A phone layout without a page bar for this conversation (the unfolded Duo held sideways, beside the list): its
   * head carries the "…" that the bar carries elsewhere.
   */
  readonly ownMore = input(false);
  /** Every change of the conversation as a list row: read, star, state, owner, party, a new mail. */
  readonly changed = output<InboxThreadRow>();
  /** The conversation arrived from the server (the page names its phone bar after it). */
  readonly loaded = output<InboxThreadRow>();

  readonly detail = signal<InboxThreadDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly replySheet = signal(false);
  readonly linkOpen = signal(false);
  readonly downloading = signal<number | null>(null);
  /** The moment whose document PDF is being made. */
  readonly pdfLoading = signal<string | null>(null);
  /** false: closed; null: the phone's sheet; a point: the desk popover. */
  readonly waitMenu = signal<MenuPoint | null | false>(false);
  readonly moreMenu = signal<MenuPoint | null | false>(false);
  readonly customerSheet = signal<{ customer: Customer | null; countries: Country[]; prefill: Partial<Pick<Customer, 'company' | 'contact' | 'email' | 'phone' | 'vatNumber'>> | null } | null>(null);
  /** The note being written or changed, and the task; null when closed. */
  readonly noteSheet = signal<{ note: InboxNote | null } | null>(null);
  readonly taskSheet = signal<{ task: InboxTask | null } | null>(null);
  /** The list of answer templates: false closed, null the phone's sheet, a point the desk popover. */
  readonly templateMenu = signal<MenuPoint | null | false>(false);
  /** Claude is writing a concept answer. */
  readonly aiBusy = signal(false);
  /** The concept in Dutch, to check what a reply in another language says; null when there is none. */
  readonly aiDutch = signal<string | null>(null);
  /** Mails translated into Dutch on a click, by mail id; `translating` is the one on its way. */
  readonly translations = signal<Readonly<Record<number, string>>>({});
  readonly translating = signal<number | null>(null);
  /** The summary Claude wrote, in its sheet; null when closed. */
  readonly aiSheet = signal<{ loading: boolean; text: string; error: string | null; truncated: boolean; keeping: boolean } | null>(null);
  /** The server has a key for Claude: without one none of this is offered. */
  readonly aiAvailable = computed(() => this.store.summary()?.aiAvailable === true);
  readonly now = signal(Date.now());
  /** Re-read on every draft change the composer makes (it writes the store, this reads it when the form closes). */
  private readonly draftTick = signal(0);

  private version = 0;
  private destroyed = false;
  /** One quiet re-read at a time; a second request while it runs is made up for right after it. */
  private refreshing = false;
  private refreshAgain = false;

  constructor() {
    effect(() => {
      const id = this.threadId();
      untracked(() => {
        this.detail.set(null);
        this.replySheet.set(false);
        this.linkOpen.set(false);
        this.firstUnread.set(null);
        this.aiDutch.set(null);
        this.translations.set({});
        this.aiSheet.set(null);
        void this.load(id);
      });
    });
    /* The writing bar grows when it wakes up and with every line typed: a reader who stood at the newest mail keeps it in view. */
    let barHeight = 0;
    let barObserver: ResizeObserver | null = null;
    effect((onCleanup) => {
      const bar = this.footer()?.nativeElement;
      if (!bar || typeof ResizeObserver === 'undefined') return;
      barHeight = bar.getBoundingClientRect().height;
      barObserver = new ResizeObserver(() => {
        const height = bar.getBoundingClientRect().height;
        const grew = height - barHeight;
        barHeight = height;
        const pane = this.scroller();
        if (grew > 0 && pane && pane.scrollHeight - pane.scrollTop - pane.clientHeight - grew < 48) requestAnimationFrame(() => { pane.scrollTop = pane.scrollHeight; });
      });
      barObserver.observe(bar);
      onCleanup(() => barObserver?.disconnect());
    });
    void this.store.loadTemplates();
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
  }

  /* ------------------------------------------------------------ loading */

  async load(id: number = this.threadId()): Promise<void> {
    const version = ++this.version;
    this.loading.set(true);
    this.error.set(null);
    try {
      const detail = await this.api.thread(id);
      if (version !== this.version || this.destroyed) return;
      this.show(detail, true);
      if (detail.unread) void this.markRead(detail);
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed) return;
      this.error.set(messageOf(failure, 'Het gesprek kon niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  /**
   * Reads the conversation again without clearing the screen. The page asks after every change on the server (the
   * conversation may sit in another folder than the list shows, so no row can tell that mail came in), which is why
   * this only redraws when the conversation itself differs, keeps the mails that did not change as the objects they
   * were (their frames are not written again), and leaves a round that failed to the next one.
   */
  async refresh(): Promise<void> {
    const asked = this.detail();
    if (!asked || this.loading()) return;
    if (this.refreshing) { this.refreshAgain = true; return; }
    const version = this.version;
    this.refreshing = true;
    try {
      const detail = await this.api.thread(asked.id);
      if (version !== this.version || this.destroyed) return;
      const shown = this.detail();
      if (!shown || shown.id !== detail.id) return;
      /* The screen changed while the answer was on its way (a sent reply, another state): that answer may be older
         than what is shown. Ask once more instead of drawing it. */
      if (shown !== asked) { this.refreshAgain = true; return; }
      if (JSON.stringify(shown) === JSON.stringify(detail)) return;
      const before = new Map(shown.messages.map((mail) => [mail.id, mail]));
      const fresh = detail.messages.filter((mail) => !before.has(mail.id));
      const knownMoments = new Set((shown.moments ?? []).map((moment) => moment.key));
      const freshMoments = (detail.moments ?? []).filter((moment) => !knownMoments.has(moment.key));
      const atEnd = this.atLatest();
      this.show({ ...detail, messages: detail.messages.map((mail) => sameMail(before.get(mail.id), mail) ?? mail) }, false);
      this.changed.emit(detail);
      if (fresh.length) {
        /* New mail while reading: "Nieuw" moves to it, and a reader who stood at the end follows it. */
        this.firstUnread.set(fresh.find((mail) => mail.direction === 'IN')?.id ?? this.firstUnread());
        if (atEnd) this.follow();
        if (detail.unread) void this.markRead(detail);
      } else if (freshMoments.length && atEnd) {
        /* The ERP took a step meanwhile (an invoice sent from another screen): a reader at the end sees it come in. */
        this.follow();
      }
    } catch { /* the list's own refresh reports a lost connection; this one stays quiet */ } finally {
      this.refreshing = false;
      if (this.refreshAgain && !this.destroyed) {
        this.refreshAgain = false;
        void this.refresh();
      }
    }
  }

  private show(detail: InboxThreadDetail, first: boolean): void {
    this.now.set(Date.now());
    this.detail.set(detail);
    if (first) {
      this.loaded.emit(detail);
      const unread = detail.messages.find((mail) => mail.unread && mail.direction === 'IN');
      /* "Nieuw" only when something older stands above it: one unread mail alone needs no line. */
      this.firstUnread.set(unread && unread !== detail.messages[0] ? unread.id : null);
      this.follow();
      this.takePending(detail);
    }
  }

  /** A text chosen elsewhere for this conversation's answer (a reminder on Opvolgen): the answer opens with it. */
  private takePending(detail: InboxThreadDetail): void {
    const pending = this.store.pendingInsert();
    if (!pending || pending.threadId !== detail.id) return;
    this.store.pendingInsert.set(null);
    if (!detail.canSend || !pending.text) return;
    this.reply();
    afterNextRender(() => (this.desktop.active() ? this.composer() : this.sheetComposer())?.insert(pending.text), { injector: this.injector });
  }

  /* ------------------------------------------------------------ the chat */

  /**
   * The mails with what stands between them: day lines, "Nieuw", a name where the sender changes, and what the ERP
   * did with this party in the meantime (a quote sent, the customer's yes on the link, the invoice paid), each at
   * its moment. A moment ends a run of one sender: the next bubble names its sender again.
   */
  readonly chat = computed<ChatItem[]>(() => {
    const detail = this.detail();
    if (!detail) return [];
    const now = this.now();
    const fresh = this.firstUnread();
    const entries: { at: number; mail?: InboxMessage; moment?: InboxMoment; note?: InboxNote; task?: InboxTask }[] = [
      ...detail.messages.map((mail) => ({ at: Date.parse(mail.sentAt), mail })),
      ...(detail.moments ?? []).map((moment) => ({ at: Date.parse(moment.at), moment })),
      ...(detail.notes ?? []).map((note) => ({ at: Date.parse(note.at), note })),
      ...(detail.tasks ?? []).map((task) => ({ at: Date.parse(task.createdAt), task })),
    ];
    /* A stable sort: mails keep their order among themselves, and a mail goes before a moment of the same instant. */
    entries.sort((a, b) => (a.at || 0) - (b.at || 0));
    let day = '';
    let sender = '';
    return entries.map((entry): ChatItem => {
      const at = entry.mail?.sentAt ?? entry.moment?.at ?? entry.note?.at ?? entry.task!.createdAt;
      const entryDay = dayOf(at);
      const newDay = entryDay !== day;
      day = entryDay;
      const dayText = newDay ? dayLabel(entryDay, now) : null;
      if (entry.moment) {
        const moment = entry.moment;
        sender = '';
        return {
          type: 'moment', key: 'm' + moment.key, moment, day: dayText, time: clockTime(moment.at), title: momentTitle(moment),
          facts: momentFacts(moment), note: momentNote(moment), icon: momentIcon(moment), tone: momentTone(moment), route: momentRoute(moment),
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
      const key = mail.direction === 'OUT' ? '\u0000us' : mail.from.email.toLowerCase();
      const from = mail.direction === 'IN' && (key !== sender || newDay) ? this.fromName(mail) : null;
      sender = key;
      return {
        type: 'mail', key: 'x' + mail.id, mail, day: dayText, fresh: mail.id === fresh, from, time: clockTime(mail.sentAt),
        wide: !!mail.bodyHtml && /<table\b|<img\b/i.test(mail.bodyHtml),
      };
    });
  });

  /** What scrolls the chat: the pane beside the list (desk, the unfolded Duo held sideways), else the page. */
  private scroller(): HTMLElement | null {
    return this.host.nativeElement.closest<HTMLElement>('.ibx-pane');
  }

  /** Whether the reader stands at the newest mail (within a bubble's height of the end). */
  private atLatest(): boolean {
    const pane = this.scroller();
    if (pane) return pane.scrollHeight - pane.scrollTop - pane.clientHeight < 120;
    const page = document.documentElement;
    return page.scrollHeight - window.scrollY - window.innerHeight < 160;
  }

  /** Goes to the "Nieuw" line, else to the newest mail, and keeps to it while the mails above find their height. */
  private follow(): void {
    this.stickUntil = Date.now() + 2500;
    afterNextRender(() => this.toLatest(), { injector: this.injector });
    /* Frames and the writing bar settle a moment later than the first paint: look again a few times while following. */
    for (const delay of [120, 400, 900, 1600]) setTimeout(() => { if (!this.destroyed && Date.now() < this.stickUntil) this.toLatest(); }, delay);
  }

  private toLatest(): void {
    const fresh = this.firstUnread();
    const line = fresh !== null ? this.host.nativeElement.querySelector<HTMLElement>(`#ibx-m-${fresh}`)?.previousElementSibling : null;
    if (line instanceof HTMLElement) {
      line.scrollIntoView({ block: 'start' });
      return;
    }
    const pane = this.scroller();
    if (pane) pane.scrollTop = pane.scrollHeight;
    else window.scrollTo(0, document.documentElement.scrollHeight);
  }

  /** A mail's text found its height (a frame loaded, a picture arrived): the view keeps its place at the end for a moment. */
  bodySized(): void {
    if (Date.now() < this.stickUntil) this.toLatest();
  }

  /** The reader scrolls: the view stops following. */
  @HostListener('wheel')
  @HostListener('touchmove')
  released(): void {
    this.stickUntil = 0;
  }

  private async markRead(detail: InboxThreadDetail): Promise<void> {
    try {
      const row = await this.api.setRead(detail.id, true);
      this.patch(row);
    } catch { /* reading still works; the row stays bold until the next refresh */ }
  }

  /** Takes a changed row into the open conversation and tells the list. */
  private patch(row: InboxThreadRow): void {
    const current = this.detail();
    if (current && current.id === row.id) {
      this.detail.set({ ...current, ...row, messages: row.unread ? current.messages : current.messages.map((mail) => (mail.unread ? { ...mail, unread: false } : mail)) });
    }
    this.changed.emit(row);
  }

  /* ------------------------------------------------------------ words */

  nameOf(row: InboxThreadRow): string {
    return threadName(row);
  }

  stateLabel(state: InboxState): string {
    return STATE_LABEL[state];
  }

  stateTone(state: InboxState): string {
    return STATE_TONE[state];
  }

  /** The line under the name: the person, their address, and the mailbox when there are several. */
  whoLine(thread: InboxThreadDetail): string {
    const person = thread.party && thread.counterpartName !== thread.party.name ? thread.counterpartName : null;
    const facts = [person && person !== thread.counterpartEmail ? person : null, thread.counterpartEmail, this.manyMailboxes() ? thread.mailbox : null];
    return facts.filter(Boolean).join(' · ');
  }

  partyTitle(thread: InboxThreadDetail): string {
    return thread.party ? `${PARTY_LABEL[thread.party.type]} openen` : '';
  }

  /** The quiet line under the subject: the day a waiting conversation comes back. */
  factLine(thread: InboxThreadDetail): string | null {
    return thread.state === 'WAITING' ? followUpWords(thread.followUpOn, this.now()) : null;
  }

  /** Who the answer goes to, in the words of the writing bar. */
  personOf(thread: InboxThreadDetail): string {
    const name = thread.counterpartName && thread.counterpartName !== thread.counterpartEmail ? thread.counterpartName : threadName(thread);
    return name.length > 32 ? `${name.slice(0, 31)}…` : name;
  }

  fromName(mail: InboxMessage): string {
    if (mail.direction === 'OUT') return mail.sentBy || mail.from.name || 'Wij';
    return mail.from.name || mail.from.email;
  }

  /** "aan A, B · cc C": only when a mail went to more than one address. */
  toLine(mail: InboxMessage): string | null {
    if (mail.to.length + mail.cc.length < 2) return null;
    const names = (list: InboxMessage['to']): string => list.map((address) => address.name || address.email).join(', ');
    return `aan ${names(mail.to)}${mail.cc.length ? ` · cc ${names(mail.cc)}` : ''}`;
  }

  bytes(size: number): string {
    return formatBytes(size);
  }

  fileIcon(file: InboxAttachment): string {
    return attachmentIcon(file);
  }

  /** The files a reader can take; pictures drawn inside the text are not listed again. */
  filesOf(mail: InboxMessage): InboxAttachment[] {
    return mail.attachments.filter((file) => !file.inline);
  }

  hasDraft(): boolean {
    this.draftTick();
    this.replySheet();
    const detail = this.detail();
    return !!detail && this.drafts.has(`reply:${detail.id}`);
  }

  /* ------------------------------------------------------------ the smart reading */

  /**
   * What the server read in the newest mail, as quiet chips under the head: what it is about, the language when it
   * is not Dutch, haste, and a telephone or website from the signature to tap.
   */
  smartChips(thread: InboxThreadDetail): SmartChip[] {
    if (thread.kind !== 'CONVERSATION') return [];
    const chips: SmartChip[] = [];
    if (thread.urgent) chips.push({ key: 'urgent', icon: 'alert', label: 'Dringend', href: null, external: false, urgent: true });
    if (thread.topic) chips.push({ key: 'topic', icon: TOPIC_ICON[thread.topic], label: TOPIC_LABEL[thread.topic], href: null, external: false, urgent: false });
    const language = thread.language && thread.language !== 'nl' ? languageName(thread.language) : null;
    if (language) chips.push({ key: 'language', icon: 'globe', label: language, href: null, external: false, urgent: false });
    for (const phone of thread.insight?.found?.phones ?? []) chips.push({ key: 'p' + phone, icon: 'phone', label: phone, href: telHref(phone), external: false, urgent: false });
    for (const site of thread.insight?.found?.websites ?? []) chips.push({ key: 's' + site, icon: 'external', label: site, href: `https://${site}`, external: true, urgent: false });
    return chips;
  }

  /** The party an unknown sender most resembles, when the server found one. */
  suggestion(thread: InboxThreadDetail): InboxSuggestion | null {
    return thread.party ? null : thread.insight?.suggestions[0] ?? null;
  }

  reasonWords(hit: InboxSuggestion): string {
    const words: Record<InboxSuggestion['reason'], string> = {
      ADDRESS: 'zelfde adres', COMPANY: 'zelfde bedrijf', CONTACT: 'zelfde contactpersoon', NAME: 'zelfde naam', DOMAIN: 'domein lijkt op de naam',
      SIGNATURE: 'naam in de ondertekening',
    };
    return words[hit.reason];
  }

  /** One tap on the proposal: the conversation and this address belong to that party from now on. */
  async linkSuggested(hit: InboxSuggestion): Promise<void> {
    const detail = this.detail();
    if (!detail || this.busy()) return;
    this.busy.set(true);
    try {
      this.linked(await this.api.link(detail.id, { type: hit.type, id: hit.id }, 'ADDRESS'));
      this.ui.toast(`Gekoppeld aan ${hit.name}`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Koppelen is niet gelukt.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** The answers this conversation offers by itself: in its language, the ones about its topic first. */
  quickReplies(thread: InboxThreadDetail): CrmTemplate[] {
    if (!thread.canSend || thread.kind !== 'CONVERSATION') return [];
    return templatesFor(this.store.templates() ?? [], thread.language, thread.topic, 3);
  }

  private templateFacts(thread: InboxThreadDetail): TemplateFacts {
    const number = [...thread.messages].reverse().find((mail) => mail.erpDocumentNumber)?.erpDocumentNumber
      ?? [...(thread.moments ?? [])].reverse().find((moment) => moment.documentNumber)?.documentNumber ?? '';
    return {
      /* Whom the greeting names: the person who signed the mail, else the contact person the ERP has for this party. */
      name: firstName(thread.insight?.found?.person) || thread.partyContact || '', company: thread.party?.name ?? thread.insight?.found?.company ?? '', number,
      me: this.auth.user()?.displayName ?? '',
    };
  }

  /** A template's text with this conversation's facts filled in. */
  fill(template: CrmTemplate, thread: InboxThreadDetail): string {
    return fillTemplate(template.body, this.templateFacts(thread));
  }

  /** What a task made in this conversation starts as: an answer to the person who wrote. */
  taskTitle(thread: InboxThreadDetail): string {
    return `Opvolgen: ${thread.subject}`.slice(0, 200);
  }

  me(): string | null {
    return this.auth.user()?.username ?? null;
  }

  /** Puts a template in the answer, its blanks filled in; the writer still reads and sends it. */
  useTemplate(template: CrmTemplate): void {
    const detail = this.detail();
    if (!detail || !detail.canSend) return;
    const text = this.fill(template, detail);
    if (this.desktop.active()) {
      this.composer()?.insert(text);
    } else {
      this.replySheet.set(true);
      afterNextRender(() => this.sheetComposer()?.insert(text), { injector: this.injector });
    }
  }

  openTemplates(event: Event | null): void {
    this.templateMenu.set(this.anchor(event, 300));
  }

  /** Every template, the conversation's language first. */
  templateItems(): ContextMenuItem[] {
    const language = this.detail()?.language ?? 'nl';
    const all = this.store.templates() ?? [];
    const mine = all.filter((template) => !template.language || template.language === language);
    const others = all.filter((template) => template.language && template.language !== language);
    return [
      ...mine.map((template) => ({ id: String(template.id), label: template.title })),
      ...others.map((template, index) => ({ id: String(template.id), label: template.title, hint: (template.language ?? '').toUpperCase(), divider: index === 0 })),
    ];
  }

  pickTemplate(id: string): void {
    this.templateMenu.set(false);
    const template = (this.store.templates() ?? []).find((entry) => String(entry.id) === id);
    if (template) this.useTemplate(template);
  }

  /* ------------------------------------------------------------ Claude on a click */

  /**
   * A concept answer from Claude, in the other party's language. What the writer already typed counts as notes on
   * what to say ("levering kan in week 3, prijs blijft"); with an empty form Claude answers from the conversation.
   * The concept lands in the form, never in the mail: the writer reads it, changes it and sends it. For a reply in
   * another language the same text in Dutch stands beside it, so the writer knows what goes out.
   */
  async aiDraft(): Promise<void> {
    const detail = this.detail();
    if (!detail || !detail.canSend || this.aiBusy()) return;
    if (!this.desktop.active() && !this.replySheet()) {
      this.replySheet.set(true);
      await new Promise<void>((done) => afterNextRender(() => done(), { injector: this.injector }));
    }
    const form = (): InboxComposer | undefined => (this.desktop.active() ? this.composer() : this.sheetComposer());
    const hint = form()?.body().trim() ?? '';
    this.aiBusy.set(true);
    try {
      const draft = await this.crm.aiDraft(detail.id, hint);
      if (this.destroyed || this.detail()?.id !== detail.id) return;
      form()?.replace(draft.text);
      this.aiDutch.set(draft.dutch);
      this.ui.toast(draft.truncated ? 'Concept van Claude, op de nieuwste mails' : 'Concept van Claude: lees het na', 'ok',
        hint ? { label: 'Mijn tekst terug', run: () => { form()?.replace(hint); this.aiDutch.set(null); } } : undefined);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Claude kon geen concept schrijven. Probeer het opnieuw.'), 'err');
    } finally {
      this.aiBusy.set(false);
    }
  }

  /** A mail in another language can be read in Dutch: offered in a conversation Claude can translate. */
  canTranslate(thread: InboxThreadDetail, mail: InboxMessage): boolean {
    return this.aiAvailable() && mail.direction === 'IN' && !!thread.language && thread.language !== 'nl' && mail.bodyReady && !(mail.id in this.translations());
  }

  async translate(mail: InboxMessage): Promise<void> {
    if (this.translating() !== null) return;
    this.translating.set(mail.id);
    try {
      const translated = await this.crm.aiTranslate(mail.id);
      if (this.destroyed) return;
      this.translations.update((known) => ({ ...known, [mail.id]: translated.truncated ? `${translated.text}\n\n(Het vervolg van deze lange mail is niet vertaald.)` : translated.text }));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Vertalen is niet gelukt. Probeer het opnieuw.'), 'err');
    } finally {
      this.translating.set(null);
    }
  }

  /** The conversation summed up in a few Dutch lines, to read and, when wanted, to keep as an internal note. */
  async summarize(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    this.aiSheet.set({ loading: true, text: '', error: null, truncated: false, keeping: false });
    try {
      const summary = await this.crm.aiSummary(detail.id);
      /* Only into the sheet that asked: another conversation opened meanwhile has its own. */
      if (this.aiSheet() && this.detail()?.id === detail.id) this.aiSheet.set({ loading: false, text: summary.text, error: null, truncated: summary.truncated, keeping: false });
    } catch (failure: unknown) {
      if (this.aiSheet() && this.detail()?.id === detail.id) this.aiSheet.set({ loading: false, text: '', error: messageOf(failure, 'Samenvatten is niet gelukt. Probeer het opnieuw.'), truncated: false, keeping: false });
    }
  }

  async keepSummary(text: string): Promise<void> {
    const detail = this.detail();
    const sheet = this.aiSheet();
    if (!detail || !sheet || sheet.keeping) return;
    this.aiSheet.set({ ...sheet, keeping: true });
    try {
      await this.crm.addNote({ threadId: detail.id, kind: 'NOTE', body: `Samenvatting (Claude):\n${text}` });
      this.aiSheet.set(null);
      void this.refresh().then(() => this.follow());
      void this.store.poll();
    } catch (failure: unknown) {
      this.aiSheet.set({ ...sheet, keeping: false });
      this.ui.toast(messageOf(failure, 'De notitie kon niet worden bewaard.'), 'err');
    }
  }

  /* ------------------------------------------------------------ notes and tasks */

  addNote(): void {
    this.noteSheet.set({ note: null });
  }

  editNote(note: InboxNote): void {
    if (note.mine) this.noteSheet.set({ note });
  }

  /** A note or task was written, changed or removed: the conversation reads itself again and follows to the end. */
  crmSaved(): void {
    const added = this.noteSheet()?.note === null || this.taskSheet()?.task === null;
    this.noteSheet.set(null);
    this.taskSheet.set(null);
    void this.refresh().then(() => { if (added) this.follow(); });
    void this.store.poll();
  }

  addTask(): void {
    this.taskSheet.set({ task: null });
  }

  editTask(task: InboxTask): void {
    this.taskSheet.set({ task });
  }

  /** The relation's card in the CRM: who they are, their money and everything that happened. */
  openCard(): void {
    const party = this.detail()?.party;
    if (party) void this.router.navigate(relationLink(party.type, party.id));
  }

  /* ------------------------------------------------------------ acting */

  reply(): void {
    const detail = this.detail();
    if (!detail || !detail.canSend) return;
    if (this.desktop.active()) {
      this.composer()?.focus();
    } else {
      this.replySheet.set(true);
      afterNextRender(() => this.sheetComposer()?.focus(), { injector: this.injector });
    }
  }

  replySent(detail: InboxThreadDetail): void {
    this.aiDutch.set(null);
    this.replySheet.set(false);
    this.draftTick.update((tick) => tick + 1);
    this.firstUnread.set(null);
    this.show(detail, false);
    this.follow();
    this.changed.emit(detail);
  }

  async setState(state: InboxState, followUpOn: string | null = null): Promise<void> {
    const detail = this.detail();
    if (!detail || this.busy()) return;
    if (detail.state === state && (state !== 'WAITING' || detail.followUpOn === followUpOn)) return;
    this.busy.set(true);
    try {
      this.patch(await this.api.setState(detail.id, state, followUpOn));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De status kon niet worden gewijzigd.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  async toggleStar(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      this.patch(await this.api.setStarred(detail.id, !detail.starred));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De ster kon niet worden gewijzigd.'), 'err');
    }
  }

  openWait(event: Event | null): void {
    this.waitMenu.set(this.anchor(event, 236));
  }

  waitItems(): ContextMenuItem[] {
    const detail = this.detail();
    return followUpChoices(this.now()).map((choice) => ({
      id: choice.id, label: choice.label, hint: choice.hint,
      checked: detail?.state === 'WAITING' && (detail.followUpOn ?? null) === choice.date,
    }));
  }

  pickWait(id: string): void {
    this.waitMenu.set(false);
    const choice = followUpChoices(this.now()).find((entry) => entry.id === id);
    if (choice) void this.setState('WAITING', choice.date);
  }

  /** The "…" of a conversation; the phone's page header opens it too. */
  openMore(event: Event | null): void {
    this.moreMenu.set(this.anchor(event, 280));
  }

  moreItems(): ContextMenuItem[] {
    const detail = this.detail();
    if (!detail) return [];
    const me = this.auth.user()?.username ?? null;
    const items: ContextMenuItem[] = [];
    if (!this.desktop.active()) items.push({ id: 'star', label: detail.starred ? 'Ster weghalen' : 'Ster geven', iconName: detail.starred ? 'star-fill' : 'star' });
    items.push({ id: 'unread', label: 'Als ongelezen markeren', iconName: 'mail' });
    items.push({ id: 'note', label: 'Notitie schrijven', hint: 'Alleen voor ons', iconName: 'note', divider: true });
    items.push({ id: 'task', label: 'Taak maken', iconName: 'check' });
    if (detail.canSend && (this.store.templates()?.length ?? 0) > 0 && !this.desktop.active()) items.push({ id: 'template', label: 'Antwoorden met een sjabloon', iconName: 'book' });
    if (this.aiAvailable()) {
      if (detail.canSend && !this.desktop.active()) items.push({ id: 'ai-draft', label: 'Concept van Claude', hint: 'In de taal van de klant', iconName: 'auto' });
      if (detail.messages.length > 1) items.push({ id: 'ai-summary', label: 'Samenvatten', hint: 'Door Claude, in het Nederlands', iconName: 'auto' });
    }
    if (detail.party) {
      items.push({ id: 'card', label: 'Relatiekaart', hint: detail.party.name, iconName: 'customers', divider: true });
      items.push({ id: 'all', label: `Alles van deze ${PARTY_LABEL[detail.party.type].toLocaleLowerCase('nl')}`, hint: 'Gesprekken, documenten en aanvragen', iconName: 'list' });
      items.push({ id: 'party', label: 'Gegevens bewerken', iconName: 'pencil' });
      items.push({ id: 'link', label: 'Anders koppelen', iconName: 'link' });
      items.push({ id: 'unlink', label: 'Ontkoppelen', iconName: 'unlink' });
    } else {
      items.push({ id: 'link', label: 'Koppelen', iconName: 'link' });
    }
    const staff = this.staff();
    if (staff.length > 1) {
      staff.forEach((person, index) => items.push({
        id: `assign:${person.username}`, label: person.username === me ? 'Voor mij' : `Voor ${person.displayName}`, checked: detail.assignee === person.username,
        divider: index === 0,
      }));
      items.push({ id: 'assign:', label: 'Voor niemand', checked: !detail.assignee });
    }
    return items;
  }

  pickMore(id: string): void {
    this.moreMenu.set(false);
    if (id === 'star') void this.toggleStar();
    else if (id === 'unread') void this.markUnread();
    else if (id === 'note') this.addNote();
    else if (id === 'task') this.addTask();
    else if (id === 'template') this.openTemplates(null);
    else if (id === 'ai-draft') void this.aiDraft();
    else if (id === 'ai-summary') void this.summarize();
    else if (id === 'card') this.openCard();
    else if (id === 'all') this.openAll();
    else if (id === 'party') this.openParty();
    else if (id === 'link') this.linkOpen.set(true);
    else if (id === 'unlink') void this.unlink();
    else if (id.startsWith('assign:')) void this.assign(id.slice('assign:'.length) || null);
  }

  /**
   * The party's own view in the mail app: its conversations with what the ERP did with it above them. Where this
   * conversation stands beside the list (a desk, the Duo held sideways) it stays open; a phone goes to the list.
   */
  private openAll(): void {
    const detail = this.detail();
    const party = detail?.party;
    if (!detail || !party) return;
    const param = party.type === 'SUPPLIER' ? 'leverancier' : party.type === 'PROSPECT' ? 'prospect' : 'klant';
    const beside = this.desktop.active() || this.ownMore();
    void this.router.navigate(beside ? ['/mail', detail.id] : ['/mail'], { queryParams: { [param]: party.id } });
  }

  /** Where a menu opens: under its button on a desk, as the phone's sheet (null) otherwise. */
  private anchor(event: Event | null, width: number): MenuPoint | null {
    if (!this.desktop.active()) return null;
    const rect = (event?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect();
    return rect ? { x: Math.max(8, rect.right - width), y: rect.bottom + 4 } : { x: 24, y: 80 };
  }

  private async markUnread(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const row = await this.api.setRead(detail.id, false);
      this.detail.set({ ...detail, ...row });
      this.changed.emit(row);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Markeren is niet gelukt.'), 'err');
    }
  }

  private async assign(username: string | null): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      this.patch(await this.api.assign(detail.id, username));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Toewijzen is niet gelukt.'), 'err');
    }
  }

  private async unlink(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const next = await this.api.unlink(detail.id);
      this.show(next, false);
      this.changed.emit(next);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Ontkoppelen is niet gelukt.'), 'err');
    }
  }

  linked(detail: InboxThreadDetail): void {
    this.linkOpen.set(false);
    this.show(detail, false);
    this.changed.emit(detail);
  }

  /** The customer's sheet in place; a supplier or prospect has a page of its own. */
  async openParty(): Promise<void> {
    const party = this.detail()?.party;
    if (!party) return;
    if (party.type !== 'CUSTOMER') {
      const target = partyRoute(party);
      void this.router.navigate([target.path], { queryParams: target.query });
      return;
    }
    try {
      const [customers, countries] = await Promise.all([this.sales.customers(), this.sales.countries()]);
      const customer = customers.find((entry) => entry.id === party.id);
      if (customer) this.customerSheet.set({ customer, countries, prefill: null });
      else this.ui.toast('Deze klant bestaat niet meer.', 'err');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    }
  }

  /** From Koppelen: the person who wrote becomes a new customer, their name and address already filled in. */
  async newCustomer(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;
    try {
      const countries = await this.sales.countries();
      this.linkOpen.set(false);
      /* What the sender's signature gave away fills the form: the person, the company, a telephone, a VAT number. */
      const found = detail.insight?.found ?? null;
      const contact = found?.person ?? (detail.counterpartName !== detail.counterpartEmail ? detail.counterpartName : '');
      const prefill: Partial<Pick<Customer, 'company' | 'contact' | 'email' | 'phone' | 'vatNumber'>> = { contact, email: detail.counterpartEmail };
      if (found?.company) prefill.company = found.company;
      if (found?.phones[0]) prefill.phone = found.phones[0];
      if (found?.vatNumber) prefill.vatNumber = found.vatNumber;
      this.customerSheet.set({ customer: null, countries, prefill });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    }
  }

  async customerSaved(customer: Customer): Promise<void> {
    const made = this.customerSheet()?.customer === null;
    this.customerSheet.set(null);
    const detail = this.detail();
    if (made && detail && customer.id !== null) {
      /* The new customer gets this conversation, and this address from now on. */
      try {
        this.linked(await this.api.link(detail.id, { type: 'CUSTOMER', id: customer.id }, 'ADDRESS'));
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'De klant is gemaakt, maar koppelen is niet gelukt.'), 'err');
      }
      return;
    }
    /* A changed name or address can change who this conversation belongs to. */
    void this.refresh();
  }

  async download(file: InboxAttachment): Promise<void> {
    if (this.downloading() !== null) return;
    this.downloading.set(file.id);
    try {
      saveBlob(await this.api.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De bijlage kon niet worden opgehaald.'), 'err');
    } finally {
      this.downloading.set(null);
    }
  }

  /** The document of a moment as the customer got it (the ERP makes the PDF again, as it does everywhere). */
  async documentPdf(moment: InboxMoment): Promise<void> {
    if (moment.documentId === null || this.pdfLoading() !== null) return;
    this.pdfLoading.set(moment.key);
    try {
      saveBlob(await this.sales.quotePdf(moment.documentId), `${moment.documentNumber ?? 'document'}.pdf`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De PDF kon niet worden gemaakt.'), 'err');
    } finally {
      this.pdfLoading.set(null);
    }
  }
}

/** The mail as it was shown when nothing in it changed, so its frame is not written again; undefined when it did. */
function sameMail(shown: InboxMessage | undefined, fresh: InboxMessage): InboxMessage | undefined {
  return shown && JSON.stringify(shown) === JSON.stringify(fresh) ? shown : undefined;
}
