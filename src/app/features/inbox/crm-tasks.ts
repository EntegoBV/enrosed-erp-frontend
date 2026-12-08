import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { ChatApi, chatLink } from '../../core/api/chat-api';
import { CrmApi, type CrmFollowUp, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import type { InboxParty, InboxTask } from '../../core/api/inbox-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { IosTabbar } from '../../shared/ios-tabbar';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import {
  TASK_GROUPS, fillTemplate, followUpFacts, followUpIcon, followUpLink, followUpTask, followUpTitle, followUpTone, reminderSubject, taskTone, taskWhen, templatesFor,
} from './crm-model';
import { CrmTaskSheet } from './crm-sheets';
import { MailStore } from './mail-store';

const OWNER_KEY = 'enrosed.crm.tasks.owner';

interface TaskForm { task: InboxTask | null; party: InboxParty | null; documentId: number | null; threadId: number | null; title: string; source: string | null }

/**
 * Opvolgen (/mail/opvolgen): what still has to be done with customers. On top the proposals nobody wrote down (a
 * quote without reaction, a website request without a quote, a conversation that waits on us, a customer past their
 * usual time between two orders; the server reads them from the ERP's documents and the mail), then the follow-up
 * tasks by day: Te laat, Vandaag, Deze week, Later, Zonder dag. A tick finishes a task (the toast
 * undoes it); a task opens its form. Mij · Iedereen is remembered. The phones hear a task at its hour (InboxPush).
 * Desk: one calm column inside the shell's side bar. Phone: the kit's iOS page with the app's tab bar, "+" beside it.
 * Rules in crm.scss under .crm.
 */
@Component({
  selector: 'app-crm-tasks',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Segmented, Skeleton, LoadError, ContextMenu, CrmTaskSheet],
  templateUrl: './crm-tasks.html',
  styleUrl: './crm.scss',
})
export class CrmTasks {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  private readonly crm = inject(CrmApi);
  private readonly chat = inject(ChatApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly ownerOptions: SegmentOption[] = [{ id: 'ME', label: 'Mij' }, { id: 'ALL', label: 'Iedereen' }];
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
  readonly proposalMenu = signal<CrmFollowUp | null>(null);

  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);
  /** More than one colleague: only then does "van wie" mean anything. */
  readonly many = computed(() => (this.store.summary()?.staff.length ?? 1) > 1);
  readonly groups = computed(() => TASK_GROUPS.map((group) => ({ ...group, items: this.tasks().filter((task) => task.due === group.id) })).filter((group) => group.items.length));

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
        this.ui.toast('Taak klaar', 'ok', {
          label: 'Ongedaan maken',
          run: () => void this.crm.changeTask(task.id, { done: false }).then(() => { void this.load(true); void this.store.poll(); }, () => undefined),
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

  iconOf(item: CrmFollowUp): string {
    return followUpIcon(item);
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

  proposalItems(item: CrmFollowUp): ContextMenuItem[] {
    const items: ContextMenuItem[] = [];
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
    this.proposalMenu.set(null);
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
