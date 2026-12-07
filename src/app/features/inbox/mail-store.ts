import { Injectable, computed, inject, signal } from '@angular/core';
import {
  InboxApi, type InboxFilter, type InboxMailbox, type InboxMailboxes, type InboxParty, type InboxStateFilter, type InboxSummary,
} from '../../core/api/inbox-api';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { WorkQueue } from '../../core/api/work-queue';
import type { IosTab } from '../../shared/ios-tabbar';
import { MailPush } from './mail-push';

/** A folder of the mail app: one of the three states, everything, or the starred conversations. */
export type MailFolder = 'OPEN' | 'WAITING' | 'DONE' | 'ALL' | 'STARRED';

export const FOLDERS: readonly { id: MailFolder; label: string; short: string; icon: string; param: string | null }[] = [
  { id: 'OPEN', label: 'Open', short: 'Open', icon: 'inbox', param: null },
  { id: 'WAITING', label: 'Wacht', short: 'Wacht', icon: 'recent', param: 'wacht' },
  { id: 'DONE', label: 'Afgehandeld', short: 'Klaar', icon: 'tick', param: 'klaar' },
  { id: 'ALL', label: 'Alles', short: 'Alles', icon: 'mail', param: 'alles' },
  { id: 'STARRED', label: 'Met ster', short: 'Ster', icon: 'star', param: 'ster' },
];

/** The kinds of contact a list can be narrowed to, with their word in the address (?soort=). */
export const KINDS: readonly { id: InboxFilter; label: string; icon: string; param: string }[] = [
  { id: 'CUSTOMER', label: 'Klanten', icon: 'customers', param: 'klanten' },
  { id: 'SUPPLIER', label: 'Leveranciers', icon: 'suppliers', param: 'leveranciers' },
  { id: 'PROSPECT', label: 'Prospects', icon: 'search', param: 'prospects' },
  { id: 'UNLINKED', label: 'Onbekend', icon: 'info', param: 'onbekend' },
  { id: 'AUTOMATED', label: 'Meldingen', icon: 'bell', param: 'meldingen' },
];

/** The three places of the app: the mail, the relations, what to follow up. */
export type MailSection = 'inbox' | 'relations' | 'tasks' | 'pipeline';

export function folderOf(param: string | null | undefined): MailFolder {
  return FOLDERS.find((folder) => folder.param === param)?.id ?? 'OPEN';
}

export function kindOf(param: string | null | undefined): InboxFilter {
  return KINDS.find((kind) => kind.param === param)?.id ?? 'ALL';
}

/** The state a folder asks the server for; Met ster looks through every state. */
export function folderState(folder: MailFolder): InboxStateFilter {
  return folder === 'STARRED' ? 'ALL' : folder;
}

/** How often the open mail app asks whether anything changed (one cheap call). */
const POLL_MS = 20_000;

/**
 * What the mail app's shell and its screens share: the summary (counts, staff, the state of the connections), the
 * mailboxes, the clock, and the one "new mail" form. The shell keeps it fresh while the app is open: a cheap summary
 * every 20 seconds and whenever the app comes back into view; `changes` moves when the server's change token did,
 * and the lists then read themselves again, quietly.
 */
@Injectable({ providedIn: 'root' })
export class MailStore {
  private readonly api = inject(InboxApi);
  private readonly crm = inject(CrmApi);
  private readonly work = inject(WorkQueue);
  private readonly push = inject(MailPush);

  readonly summary = signal<InboxSummary | null>(null);
  /** The mailboxes with what the server offers (Google set up or not, the example mailbox); null until read once. */
  readonly connections = signal<InboxMailboxes | null>(null);
  readonly mailboxes = computed<InboxMailbox[] | null>(() => this.connections()?.items ?? null);
  readonly now = signal(Date.now());
  /** Counts up each time the server says something changed. */
  readonly changes = signal(0);
  /** The new mail being written, with what it starts from; null when no form is open. */
  readonly composing = signal<{ to: string[]; party: InboxParty | null; text?: string; subject?: string } | null>(null);
  /** A text waiting to be put in the answer of a conversation (a reminder chosen on Opvolgen); the conversation takes it once. */
  readonly pendingInsert = signal<{ threadId?: number | null; key?: string | null; text: string; subject?: string | null } | null>(null);
  /** The answer templates, read once and again after a change in the settings; null until read. */
  readonly templates = signal<CrmTemplate[] | null>(null);
  /** My follow-up tasks of today and earlier: the number beside Opvolgen. */
  readonly tasksDue = computed(() => this.summary()?.tasksDue ?? 0);

  private lastToken: string | null = null;
  private polling = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private watchers = 0;

  /** Called by the shell while it lives; the returned function stops the watch. */
  watch(): () => void {
    this.watchers++;
    if (this.watchers === 1) {
      this.timer = setInterval(() => void this.poll(), POLL_MS);
      document.addEventListener('visibilitychange', this.onVisible);
      window.addEventListener('focus', this.onVisible);
      void this.poll();
      void this.loadMailboxes();
    }
    return () => {
      this.watchers = Math.max(0, this.watchers - 1);
      if (this.watchers > 0) return;
      clearInterval(this.timer);
      document.removeEventListener('visibilitychange', this.onVisible);
      window.removeEventListener('focus', this.onVisible);
    };
  }

  private readonly onVisible = (): void => {
    if (document.visibilityState === 'visible') void this.poll();
  };

  /** One cheap call: the counts, and whether anything changed since the last one. */
  async poll(): Promise<void> {
    if (this.polling || document.visibilityState !== 'visible') return;
    this.polling = true;
    try {
      const summary = await this.api.summary();
      this.summary.set(summary);
      this.now.set(Date.now());
      this.work.inboxOpen.set(summary.open);
      /* The number on the app's icon: what waits on us. */
      this.push.badge(summary.open);
      /* A mailbox came or went (connected in another tab, the example one added): the side list follows. */
      if ((this.connections()?.items.length ?? summary.mailboxes) !== summary.mailboxes) void this.loadMailboxes();
      const moved = this.lastToken !== null && this.lastToken !== summary.changeToken;
      this.lastToken = summary.changeToken;
      if (moved) this.changes.update((count) => count + 1);
    } catch { /* the next round tries again; a list's own error says when the server is away */ } finally {
      this.polling = false;
    }
  }

  async loadMailboxes(): Promise<void> {
    try {
      this.connections.set(await this.api.mailboxes());
    } catch { /* the settings screen reports a failure; the side list simply stays as it was */ }
  }

  compose(to: string[] = [], party: InboxParty | null = null, text?: string, subject?: string): void {
    this.composing.set({ to, party, text, subject });
  }

  async loadTemplates(force = false): Promise<void> {
    if (this.templates() && !force) return;
    try {
      this.templates.set(await this.crm.templates());
    } catch { /* the conversation simply offers no quick answers */ }
  }

  /** The phone's tab bar, the same on every screen of the app: Inbox, Relaties, Opvolgen, Pijplijn. */
  tabs(active: MailSection): IosTab[] {
    const info = this.summary();
    return [
      { id: 'inbox', label: 'Inbox', icon: 'inbox', link: '/mail', active: active === 'inbox', badge: info?.open || null, info: { nav: 'tab' } },
      { id: 'relations', label: 'Relaties', icon: 'customers', link: '/mail/relaties', active: active === 'relations', info: { nav: 'tab' } },
      { id: 'tasks', label: 'Opvolgen', icon: 'check', link: '/mail/opvolgen', active: active === 'tasks', badge: info?.tasksDue || null, info: { nav: 'tab' } },
      { id: 'pipeline', label: 'Pijplijn', icon: 'analytics', link: '/mail/pijplijn', active: active === 'pipeline', info: { nav: 'tab' } },
    ];
  }
}
