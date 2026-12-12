import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { ChatApi, chatLink } from '../../core/api/chat-api';
import { CrmApi, type CrmFollowUp, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import type { InboxParty, InboxTask } from '../../core/api/inbox-api';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { HybridActions } from '../../shared/hybrid-actions';
import { HostPage } from '../../shared/host-page';
import { Ui } from '../../shared/ui';
import {
  TASK_GROUPS, fillTemplate, followUpFacts, followUpIcon, followUpLink, followUpTask, followUpTitle, followUpTone, reminderSubject, taskTone, taskWhen, templatesFor,
} from './crm-model';
import { CrmTaskSheet } from './crm-sheets';
import { crmGlyph } from './crm/crm-kit';
import { watchLargeTitle } from './ui/mail-kit';
import { MailCrmStyles } from './crm/crm-styles';
import { MAIL_SYMBOLS, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';
import { MailFrame } from './ui/mail-frame';
import { MailIcon, type MailIconName } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem } from './ui/mail-overlay';
import { MailUndo } from './ui/mail-undo';

const OWNER_KEY = 'enrosed.crm.tasks.owner';

interface TaskForm { task: InboxTask | null; party: InboxParty | null; documentId: number | null; threadId: number | null; title: string; source: string | null }

/**
 * Opvolgen (/mail/opvolgen): what still has to be done with customers. The proposals nobody wrote down (a quote
 * without reaction, a website request without a quote, a conversation that waits on us, a customer past their usual
 * time between two orders; the server reads them from the ERP's documents and the mail), and the follow-up tasks by
 * day: Te laat, Vandaag, Deze week, Later, Zonder dag. A tick finishes a task (the mail's undo bar takes it back); a
 * task opens its form; a proposal opens its actions in a menu at its row. Mij · Iedereen is remembered. The phones hear
 * a task at its hour (InboxPush).
 *
 * Round 9 (web-architecture 8.4): a full page of the frame (span 'full'). Head: the title, Mij · Iedereen (two chips,
 * only with colleagues), Nieuwe taak. Body: Taken and Voorstellen, two columns of at most 560 px once the page is
 * 900 px wide (a desk, a laptop), one per page on the open Duo held sideways (Taken ends on the hinge), else one column
 * under a two-part switch. Rows are round 8's two-line rows on every layout (whoOf, whatOf, daysOf, proposalWhat). In the
 * native host the page publishes its own descriptor: 'Nieuwe taak', Mijn taken · Iedereen as a menu of two ticked
 * rows, the finished tasks and the settings in its '…'. Rules in crm/crm-tasks.scss (and crm/crm-base.scss).
 */
@Component({
  selector: 'app-crm-tasks',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [HybridActions, NgTemplateOutlet, MailCrmStyles, MailFrame, MailIcon, HostPage, CrmTaskSheet],
  templateUrl: './crm-tasks.html',
  styleUrl: './crm/crm-tasks.scss',
})
export class CrmTasks {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  readonly layout = inject(MailLayout);
  private readonly bridge = inject(HostBridge);
  private readonly ret = inject(WorkspaceReturn);
  private readonly overlay = inject(MailOverlay);
  private readonly undo = inject(MailUndo);
  private readonly crm = inject(CrmApi);
  private readonly chat = inject(ChatApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly largeTitle = viewChild<ElementRef<HTMLElement>>('largetitle');

  readonly owner = signal<'ME' | 'ALL'>(restoreOwner());
  readonly tasks = signal<InboxTask[]>([]);
  readonly proposals = signal<CrmFollowUp[]>([]);
  /** The finished tasks, once asked for; null while hidden. */
  readonly done = signal<InboxTask[] | null>(null);
  readonly ready = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly sheet = signal<TaskForm | null>(null);
  /** One column: which part the switch shows. */
  readonly part = signal<'tasks' | 'props'>('tasks');
  /** The page is 900 px wide or more (measured on its scroller): Taken and Voorstellen stand side by side. */
  readonly wide = signal(false);
  /** Touch: the large title has scrolled under the head, which shows it on glass. */
  readonly collapsed = signal(false);

  readonly compact = computed(() => this.layout.state() === 'compact');
  /** Two columns: side by side from 900 px, one per page on the open Duo held sideways. */
  readonly two = computed(() => this.layout.state() === 'duo-side' || this.wide());
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  /** More than one colleague: only then does "van wie" mean anything. */
  readonly many = computed(() => (this.store.summary()?.staff.length ?? 1) > 1);
  readonly groups = computed(() => TASK_GROUPS.map((group) => ({ ...group, items: this.tasks().filter((task) => task.due === group.id) })).filter((group) => group.items.length));

  /** The native host's descriptor (decision 3): a mail root with 'Nieuwe taak', whose tasks as ticked rows, the '…'. */
  readonly host = computed<HostPageInput>(() => {
    const me = this.owner() === 'ME';
    const owner: HostPageInput['actions'] = this.many() ? [{
      id: 'owner', label: me ? 'Mijn taken' : 'Iedereen', symbol: MAIL_SYMBOLS.owner,
      children: [{ id: 'owner:ME', label: 'Mijn taken', checked: me }, { id: 'owner:ALL', label: 'Iedereen', checked: !me }],
    }] : [];
    return {
      title: 'Opvolgen',
      largeTitle: false,
      back: mailRootBack(this.bridge, this.ret),
      accessory: { id: 'add', label: 'Nieuwe taak', symbol: MAIL_SYMBOLS.add, prominent: true },
      actions: owner,
      menu: [
        { id: 'done', label: this.done() !== null ? 'Afgewerkte taken verbergen' : 'Afgewerkte taken tonen' }, { separator: true },
        { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings },
      ],
      ...mailWorkspace(this.bridge, this.store.summary(), 'tasks'),
    };
  });

  private version = 0;
  private destroyed = false;
  /** A task named in the address (a tapped reminder): its form opens once the list is in. */
  private wanted: number | null = null;

  constructor() {
    const wanted = Number(this.route.snapshot.queryParamMap.get('taak'));
    this.wanted = Number.isInteger(wanted) && wanted > 0 ? wanted : null;
    void this.load();
    /* A colleague wrote or finished a task, a customer answered a quote: the list follows quietly. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.load(true));
    });
    /* Two columns from a page of 900 px: measured on the page's own scroller (no width query in mail CSS, 2.2). */
    effect((onCleanup) => {
      const box = this.scroller()?.nativeElement;
      if (!box || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        const wide = box.clientWidth >= 900;
        if (wide !== untracked(() => this.wide())) this.wide.set(wide);
      });
      observer.observe(box);
      onCleanup(() => observer.disconnect());
    });
    /* Touch: the large title, once under the head, makes the head show it on glass. */
    effect((onCleanup) => {
      const stop = watchLargeTitle(this.largeTitle()?.nativeElement, this.scroller()?.nativeElement, this.scroller()?.nativeElement.parentElement?.querySelector<HTMLElement>(':scope > .crm-head'), (value) => this.collapsed.set(value));
      onCleanup(stop);
    });
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
  }

  async load(quiet = false): Promise<void> {
    const version = ++this.version;
    if (!quiet) this.loading.set(true);
    try {
      const [page, proposals] = await Promise.all([this.crm.tasks({ view: 'OPEN', owner: this.owner() }), this.crm.followUps()]);
      if (version !== this.version || this.destroyed) return;
      this.tasks.set(page.items);
      this.proposals.set(proposals);
      this.error.set(null);
      this.ready.set(true);
      if (this.done() !== null) void this.loadDone();
      this.openWanted();
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed || quiet) return;
      this.error.set(messageOf(failure, 'De taken konden niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  private openWanted(): void {
    const id = this.wanted;
    if (id === null) return;
    this.wanted = null;
    void this.router.navigate([], { queryParams: { taak: null }, queryParamsHandling: 'merge', replaceUrl: true });
    const task = this.tasks().find((entry) => entry.id === id);
    if (task) this.edit(task);
  }

  private async loadDone(): Promise<void> {
    try {
      const page = await this.crm.tasks({ view: 'DONE', owner: this.owner() });
      if (!this.destroyed && this.done() !== null) this.done.set(page.items);
    } catch { /* the open tasks are what this page is for */ }
  }

  toggleDone(): void {
    if (this.done() !== null) { this.done.set(null); return; }
    this.done.set([]);
    void this.loadDone();
  }

  /** Whose tasks: the same two ticked rows as the native menu. */
  ownerItems(): MailMenuItem[] {
    const me = this.owner() === 'ME';
    return [{ id: 'owner:ME', label: 'Mijn taken', checked: me }, { id: 'owner:ALL', label: 'Iedereen', checked: !me }];
  }

  /**
   * The touch head's "…": whose tasks (with colleagues), the finished tasks, Instellingen and the way to the ERP (a
   * one-pane layout has no rail).
   */
  async openMenu(event: Event | null): Promise<void> {
    const items: MailMenuItem[] = [];
    if (this.many()) items.push(...this.ownerItems());
    items.push({ id: 'done', label: this.done() !== null ? 'Afgewerkte taken verbergen' : 'Afgewerkte taken tonen', iconName: 'check', divider: items.length > 0 });
    items.push({ id: 'settings', label: 'Instellingen', iconName: 'settings', divider: true });
    items.push({ id: 'erp', label: 'Naar de ERP', iconName: 'erp' });
    const id = await this.overlay.menu({ items, anchor: (event?.currentTarget as Element | null) ?? { x: 24, y: 96 }, title: 'Opvolgen', align: 'start' });
    if (id === 'erp') void this.router.navigate(['/dashboard']);
    else if (id) this.hostAction({ id, finish: () => undefined });
  }

  /** A native item of this page (the descriptor's ids). */
  hostAction(event: HostActionEvent): void {
    switch (event.id) {
      case 'add': this.add(); break;
      case 'owner': void this.overlay.menu({ items: this.ownerItems(), anchor: { x: 24, y: 96 }, title: 'Van wie', host: true }).then((id) => id && this.pickOwner(id)); break;
      case 'owner:ME': this.setOwner('ME'); break;
      case 'owner:ALL': this.setOwner('ALL'); break;
      case 'done': this.toggleDone(); break;
      case 'settings': void this.router.navigate(['/mail/instellingen']); break;
      case 'refresh': event.finish(Promise.all([this.load(true), this.store.poll()])); break;
    }
  }

  pickOwner(id: string): void {
    if (id === 'owner:ME' || id === 'owner:ALL') this.setOwner(id === 'owner:ME' ? 'ME' : 'ALL');
  }

  setOwner(owner: 'ME' | 'ALL'): void {
    if (this.owner() === owner) return;
    this.owner.set(owner);
    try { localStorage.setItem(OWNER_KEY, owner); } catch { /* private mode: this session only */ }
    void this.load();
  }

  /* ------------------------------------------------------------ tasks */

  whenOf(task: InboxTask): string {
    return taskWhen(task, this.store.now());
  }

  toneOf(task: InboxTask): string {
    return taskTone(task.due);
  }

  /** The quiet line under a task: whom it is about, the document, and whose it is when the list shows everyone's. */
  aboutOf(task: InboxTask): string {
    const whose = this.owner() === 'ALL' && task.assigneeName ? task.assigneeName : null;
    return [task.party?.name, task.documentNumber, whose].filter(Boolean).join(' · ');
  }

  /** A phone row's first line: whom it is about, or the task itself when it is about nobody. */
  whoOf(task: InboxTask): string {
    return task.party?.name || task.title;
  }

  /** A phone row's second line after the day: what (the task, when the first line names the relation), the document, whose. */
  whatOf(task: InboxTask): string {
    const whose = this.owner() === 'ALL' && task.assigneeName ? task.assigneeName : null;
    return [task.party?.name ? task.title : null, task.documentNumber, whose].filter(Boolean).join(' · ');
  }

  /** A proposal in whole words, for a screen reader: what it proposes and its facts. */
  proposalLabel(item: CrmFollowUp): string {
    return [this.titleOf(item), this.factsOf(item)].filter(Boolean).join(', ');
  }

  /** A phone proposal's figure: the days it has waited ('5 d'), tinted as its mark. */
  daysOf(item: CrmFollowUp): string {
    return `${item.days} d`;
  }

  /** A phone proposal's second line after its figure: what waits, in a few words ('Demande de prix…', 'Offerte ENR-2026-0031 · geen reactie'). */
  proposalWhat(item: CrmFollowUp): string {
    const doc = (word: string): string => [word, item.documentNumber].filter(Boolean).join(' ');
    switch (item.kind) {
      case 'MAIL_WAITING': return item.subject || 'Wacht op ons antwoord';
      case 'REORDER_DUE': return 'Tijd voor een nieuwe bestelling';
      case 'REQUEST_OPEN': return `${doc('Aanvraag')} · nog geen offerte`;
      case 'QUOTE_SEEN': return `${doc('Offerte')} · bekeken`;
      default: return `${doc('Offerte')} · geen reactie`;
    }
  }

  add(): void {
    this.sheet.set({ task: null, party: null, documentId: null, threadId: null, title: '', source: null });
  }

  edit(task: InboxTask): void {
    this.sheet.set({ task, party: task.party, documentId: task.documentId, threadId: null, title: task.title, source: null });
  }

  saved(): void {
    this.sheet.set(null);
    void this.load(true);
    void this.store.poll();
  }

  async toggle(task: InboxTask): Promise<void> {
    if (this.busy()) return;
    const finish = task.doneAt === null;
    this.busy.set(true);
    try {
      await this.crm.changeTask(task.id, { done: finish });
      await this.load(true);
      void this.store.poll();
      if (finish) {
        /* The mail's undo bar, 5 s (D14): no toast. */
        this.undo.show({
          text: `Taak klaar · ${task.title}`,
          undo: () => this.crm.changeTask(task.id, { done: false }).then(() => { void this.load(true); void this.store.poll(); }, () => undefined),
        });
      }
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De taak kon niet worden gewijzigd.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /* ------------------------------------------------------------ proposals */

  titleOf(item: CrmFollowUp): string {
    return followUpTitle(item);
  }

  factsOf(item: CrmFollowUp): string {
    return followUpFacts(item);
  }

  nameOf(item: CrmFollowUp): string {
    return item.party?.name ?? item.name;
  }

  iconOf(item: CrmFollowUp): MailIconName {
    return crmGlyph(followUpIcon(item), 'quotes');
  }

  markOf(item: CrmFollowUp): string {
    return followUpTone(item);
  }

  linkOf(item: CrmFollowUp): unknown[] {
    return followUpLink(item);
  }

  /** What the row's own tap does, in words. */
  linkTitle(item: CrmFollowUp): string {
    return item.kind === 'MAIL_WAITING' ? 'Gesprek openen' : item.kind === 'REORDER_DUE' ? 'Relatie openen' : 'Openen in het ERP';
  }

  /** A quote that can be reminded of: sent or seen, with its number. */
  isQuote(item: CrmFollowUp): boolean {
    return (item.kind === 'QUOTE_QUIET' || item.kind === 'QUOTE_SEEN') && item.party !== null && item.documentNumber !== null;
  }

  /** A customer to write to about a new order: needs a mailbox and their address. */
  canWrite(item: CrmFollowUp): boolean {
    return item.kind === 'REORDER_DUE' && this.hasMailbox() && !!item.email;
  }

  /** The customer's chat as it stands; without a relation (never for this proposal) the address's own chat. */
  write(item: CrmFollowUp): void {
    if (item.email) this.store.compose(item.party ? [] : [item.email], item.party);
  }

  taskFrom(item: CrmFollowUp): void {
    this.sheet.set({
      task: null, party: item.party, documentId: item.documentId, threadId: item.kind === 'MAIL_WAITING' ? item.threadId : null, title: followUpTask(item), source: item.kind,
    });
  }

  /**
   * The reminder in the customer's language, ready in the writing bar of their chat: as an answer in the conversation
   * the quote was mailed in, else as a new conversation under the reminder's own subject.
   */
  async remind(item: CrmFollowUp): Promise<void> {
    const party = item.party;
    const number = item.documentNumber;
    if (this.busy() || !party || !number) return;
    this.busy.set(true);
    try {
      await this.store.loadTemplates();
      const template = templatesFor(this.store.templates() ?? [], item.language, 'REMINDER', 1)[0];
      const body = template ? await this.inLanguage(template, item.language) : '';
      const text = fillTemplate(body, { name: '', company: party.name, number, me: this.auth.user()?.displayName ?? '' });
      const subject = reminderSubject(item.language, number);
      if (item.threadId !== null) {
        /* The chat that conversation belongs to, opened at its newest mail. The text waits there by the chat's key and
           answers in the quote's conversation; when that one is not among the chat's newest conversations it starts a
           new one under the reminder's subject, never as an answer in another conversation. Without an answer the old
           address finds the chat by itself. */
        const found = await this.chat.ofThread(item.threadId).catch(() => null);
        this.store.pendingInsert.set({ key: found?.key ?? null, threadId: item.threadId, text, subject });
        if (found) {
          const chat = chatLink(found.key);
          void this.router.navigate([chat.path], { queryParams: found.messageId ? { ...chat.query, m: String(found.messageId) } : chat.query });
        } else {
          void this.router.navigate(['/mail', item.threadId]);
        }
      } else {
        /* The relation's chat as it stands: the address on the proposal is the relation's first one, not one that was chosen. */
        this.store.compose([], party, text, subject);
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * A template is one Dutch text: for a customer who reads another language the server puts it in that language (and
   * keeps it). When it cannot (no key for Claude, a failure), the Dutch text stands in and the toast says so before
   * anything is sent.
   */
  private async inLanguage(template: CrmTemplate, language: string | null): Promise<string> {
    const code = (language ?? 'nl').trim().toLowerCase();
    if (!code || code === 'nl') return template.body;
    let text = template.body;
    let translated = false;
    try {
      const rendered = await this.chat.renderTemplate(template.id, code);
      text = rendered.text;
      translated = rendered.translated;
    } catch { /* the Dutch text stands in */ }
    if (!translated) this.ui.toast('Niet vertaald: de herinnering staat in het Nederlands.', 'err');
    return text;
  }

  async dismiss(item: CrmFollowUp): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.crm.dismissFollowUp(item.key);
      this.proposals.update((items) => items.filter((entry) => entry.key !== item.key));
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** A proposal's actions, in a menu at its row (web-architecture 8.4). */
  async openProposal(event: Event, item: CrmFollowUp): Promise<void> {
    const id = await this.overlay.menu({ items: this.proposalItems(item), anchor: event.currentTarget as Element, title: this.nameOf(item) });
    if (id) this.pickProposal(item, id);
  }

  proposalItems(item: CrmFollowUp): MailMenuItem[] {
    const items: MailMenuItem[] = [];
    if (this.isQuote(item)) items.push({ id: 'remind', label: 'Herinnering schrijven', iconName: 'mail' });
    if (this.canWrite(item)) items.push({ id: 'write', label: 'Mail schrijven', iconName: 'mail' });
    items.push({
      id: 'open', iconName: this.iconOf(item),
      label: item.kind === 'MAIL_WAITING' ? 'Gesprek openen' : item.kind === 'REORDER_DUE' ? 'Relatie openen' : item.kind === 'REQUEST_OPEN' ? 'Aanvraag openen in het ERP'
        : 'Offerte openen in het ERP',
    });
    items.push({ id: 'task', label: 'Taak maken', iconName: 'check' });
    items.push({ id: 'dismiss', label: 'Niet nodig', iconName: 'close', divider: true });
    return items;
  }

  pickProposal(item: CrmFollowUp, id: string): void {
    if (id === 'remind') void this.remind(item);
    else if (id === 'write') this.write(item);
    else if (id === 'open') void this.router.navigate(this.linkOf(item));
    else if (id === 'task') this.taskFrom(item);
    else if (id === 'dismiss') void this.dismiss(item);
  }
}

function restoreOwner(): 'ME' | 'ALL' {
  try {
    return localStorage.getItem(OWNER_KEY) === 'ALL' ? 'ALL' : 'ME';
  } catch {
    return 'ME';
  }
}
