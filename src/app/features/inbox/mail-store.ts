import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { ChatApi, chatKeyOfAddress, chatKeyOfParty, type ChatFilter, type ChatKey, type ChatKind } from '../../core/api/chat-api';
import { InboxApi, type InboxMailbox, type InboxMailboxes, type InboxParty, type InboxSummary } from '../../core/api/inbox-api';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { WorkQueue } from '../../core/api/work-queue';
import { HostBridge } from '../../core/platform/host-bridge';
import { parseAddresses } from './inbox-model';
import { MailLayout } from './mail-layout';
import { MailPush } from './mail-push';
import type { MailIconName } from './ui/mail-icon';

/**
 * What the chat list shows, with its word in the address (?toon=): all chats including handled ones (none), or one
 * narrower view. `label` names the place in the desk's side bar, `chip` the phone's chip.
 */
export const SHOWS: readonly { id: ChatFilter; label: string; chip: string; icon: string; param: string | null }[] = [
  { id: 'ALL', label: 'Chats', chip: 'Alle', icon: 'inbox', param: null },
  { id: 'UNREAD', label: 'Ongelezen', chip: 'Ongelezen', icon: 'mail', param: 'ongelezen' },
  { id: 'TO_ANSWER', label: 'Te beantwoorden', chip: 'Te beantwoorden', icon: 'reply', param: 'beantwoorden' },
  { id: 'ARCHIVED', label: 'Afgehandeld', chip: 'Afgehandeld', icon: 'tick', param: 'afgehandeld' },
  { id: 'STARRED', label: 'Met ster', chip: 'Met ster', icon: 'star', param: 'ster' },
];

/** A kind of correspondent, or Meldingen: the other half of the mail (automatic senders, newsletters, our own system mail). */
export type MailKind = ChatKind | 'NOTIFICATIONS';

/** The kinds a list can be narrowed to, with their word in the address (?soort=). */
export const KINDS: readonly { id: Exclude<MailKind, 'ALL'>; label: string; icon: string; param: string }[] = [
  { id: 'CUSTOMER', label: 'Klanten', icon: 'customers', param: 'klanten' },
  { id: 'SUPPLIER', label: 'Leveranciers', icon: 'suppliers', param: 'leveranciers' },
  { id: 'CONTACT', label: 'Contacten', icon: 'book', param: 'contacten' },
  { id: 'PROSPECT', label: 'Prospects', icon: 'search', param: 'prospects' },
  { id: 'UNLINKED', label: 'Onbekend', icon: 'info', param: 'onbekend' },
  { id: 'NOTIFICATIONS', label: 'Meldingen', icon: 'bell', param: 'meldingen' },
];

/** The places of the app: the chats, the relations, what to follow up, the quotes on their way. */
export type MailSection = 'inbox' | 'relations' | 'tasks' | 'pipeline';

/**
 * A place of the app as the navigation draws it (round 9, web-architecture 2.5): the rail's buttons, the tab bar's tabs.
 * `badge`: the accent count (Chats: chats with people that hold unread mail; Opvolgen: tasks due); `warn`: the amber dot
 * (Instellingen: a mailbox must be connected again).
 */
export interface MailPlace {
  id: MailSection | 'settings';
  label: string;
  icon: MailIconName;
  link: string;
  badge: number | null;
  warn: boolean;
}

/** What a round-9 server can do (design/be-contract.md 2): a feature is offered only when its word is in the summary. */
export type MailCapability = 'clean' | 'outbox' | 'forward' | 'fast' | 'thumbs' | 'legs' | 'bulk' | 'categories';

export function showOf(param: string | null | undefined): ChatFilter {
  return SHOWS.find((show) => show.param === param)?.id ?? 'ALL';
}

export function kindOf(param: string | null | undefined): MailKind {
  return KINDS.find((kind) => kind.param === param)?.id ?? 'ALL';
}

/**
 * What a chat that is opened to write in starts with: a text and a subject that wait in its writing bar, the name its
 * bar shows meanwhile, and `to`: one particular address of a relation that was chosen (an address on its card, a typed
 * address in the picker), which the answer then goes to instead of the people of the chat's newest conversation.
 */
export interface ChatStart {
  text?: string;
  subject?: string;
  name?: string;
  to?: string;
  /** Doorsturen (4.15): the mail passed on; the chosen chat's writing row shows it in the reply bar's place. */
  forward?: MailForward;
}

/** A mail being passed on ("Doorsturen", capability `forward`): what the forward bar says about it. */
export interface MailForward {
  id: number;
  subject: string;
  words: string;
  /** Number of original files the server includes, if the message listed them. */
  attachmentCount?: number;
}

/** Old words of the address that an opened chat takes away with it (see inbox-page.ts, "old addresses"). */
const OLD_WORDS = { nieuw: null, aan: null, onderwerp: null, klant: null, leverancier: null, prospect: null, contact: null, map: null } as const;

/** How often the open mail app asks whether anything changed (one cheap call); with `fast` the server answers 204 when nothing did. */
const POLL_MS = 20_000;
/** The last category figures per user (numbers only). */
const FIGURES = 'enrosed.mail.figures.';
const FAST_POLL_MS = 10_000;

/**
 * What the mail app's shell and its screens share: the summary (counts, staff, the state of the connections), the
 * mailboxes, the clock, and the way into a chat to write in ("Nieuw bericht"). The shell keeps it fresh while the app
 * is open: a cheap summary every 20 seconds and whenever the app comes back into view; `changes` moves when the
 * server's change token did, and the lists then read themselves again, quietly.
 */
@Injectable({ providedIn: 'root' })
export class MailStore {
  private readonly api = inject(InboxApi);
  private readonly chats = inject(ChatApi);
  private readonly crm = inject(CrmApi);
  private readonly work = inject(WorkQueue);
  private readonly push = inject(MailPush);
  private readonly router = inject(Router);
  private readonly bridge = inject(HostBridge);
  /** One pane or two: opening a chat beside an open one replaces its history entry. */
  private readonly layout = inject(MailLayout);

  readonly summary = signal<InboxSummary | null>(null);
  /** The mailboxes with what the server offers (Google set up or not, the example mailbox); null until read once. */
  readonly connections = signal<InboxMailboxes | null>(null);
  readonly mailboxes = computed<InboxMailbox[] | null>(() => this.connections()?.items ?? null);
  readonly now = signal(Date.now());
  /** Counts up each time the server says something changed. */
  readonly changes = signal(0);
  /** "Nieuw bericht" without a person yet: the people picker is open, with what waits for whoever is chosen; null when closed. */
  readonly picking = signal<ChatStart | null>(null);
  /** The chat whose writing bar takes the cursor when it opens (a new chat, "Mail" on a relation); the list lets go of it when another chat opens. */
  readonly writing = signal<ChatKey | null>(null);
  /** Counts up each time a chat is asked for to write in: the one that is open already hears it too. */
  readonly writeAsks = signal(0);
  /** A text waiting to be put in the writing bar of a chat (a reminder chosen on Opvolgen, a first mail); the chat takes it once. */
  /** `to`: a chat started for one particular address of a relation: the answer goes to that address (a new subject when no conversation of the chat already goes to it). */
  readonly pendingInsert = signal<{ threadId?: number | null; key?: string | null; text: string; subject?: string | null; to?: string | null;
    forward?: MailForward | null } | null>(null);
  /** The answer templates, read once and again after a change in the settings; null until read. */
  readonly templates = signal<CrmTemplate[] | null>(null);
  /** My follow-up tasks of today and earlier: the number beside Opvolgen. */
  readonly tasksDue = computed(() => this.summary()?.tasksDue ?? 0);
  /** Meldingen chats with unread mail: the figure on the Chats list's Meldingen row (0 on a server from before round 8). */
  readonly unreadNotices = computed(() => this.summary()?.unreadNotices ?? 0);

  private readonly auth = inject(Auth);
  readonly staffName = this.auth.username;
  /**
   * The category figures (capability `categories`): the summary's, else the last ones this user saw (localStorage,
   * numbers only), so the buttons never start at 0 (BESLUITEN-MAIL 7).
   */
  readonly figures = computed<Record<string, number> | null>(() => {
    const summary = this.summary();
    if (summary) return summary.capabilities?.includes('categories') ? summary.counts?.categories ?? null : null;
    return this.kept();
  });

  constructor() {
    /* Another user (or none): nothing of the one before stays (the counts, the token, the names). */
    let user = untracked(() => this.auth.workspaceSession());
    effect(() => {
      const now = this.auth.workspaceSession();
      untracked(() => {
        if (now !== user) {
          this.summary.set(null);
          this.connections.set(null);
          this.templates.set(null);
          this.pendingInsert.set(null);
          this.picking.set(null);
          this.writing.set(null);
          this.lastToken = null;
          this.names.clear();
        }
        user = now;
      });
    });
  }

  /** What a chat is called where no list row says it: the phone's bar over a chat opened from the picker or a relation's card. */
  private readonly names = new Map<ChatKey, string>();
  private lastToken: string | null = null;
  private polling = false;
  /** Someone asked while a poll was running (an action whose answer the counts must follow): one more round after it. */
  private pollAgain = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private watchers = 0;
  /** The native host's lifecycle listener while the watch runs (HostBridge.onLifecycle's unsubscribe). */
  private stopLifecycle: (() => void) | null = null;

  /**
   * Called by the shell while it lives; the returned function stops the watch. Inside the native app the page stays
   * 'visible' while the app sleeps: its `lifecycle active` (back to the app) asks too (P44).
   */
  watch(): () => void {
    this.watchers++;
    if (this.watchers === 1) {
      document.addEventListener('visibilitychange', this.onVisible);
      window.addEventListener('focus', this.onVisible);
      this.stopLifecycle = this.bridge.onLifecycle((state) => { if (state === 'active') void this.poll(); });
      void this.poll();
      void this.loadMailboxes();
    }
    return () => {
      this.watchers = Math.max(0, this.watchers - 1);
      if (this.watchers > 0) return;
      clearTimeout(this.timer);
      this.timer = undefined;
      document.removeEventListener('visibilitychange', this.onVisible);
      window.removeEventListener('focus', this.onVisible);
      this.stopLifecycle?.();
      this.stopLifecycle = null;
    };
  }

  private readonly onVisible = (): void => {
    if (document.visibilityState === 'visible') void this.poll();
  };

  /**
   * One cheap call: the counts, and whether anything changed since the last one. A call while one runs is not dropped:
   * that one may have counted before the change it is asked for, so one more round follows it.
   */
  async poll(): Promise<void> {
    const owner = this.auth.workspaceSession();
    if (!owner || document.visibilityState !== 'visible') {
      this.schedule();
      return;
    }
    if (this.polling) {
      this.pollAgain = true;
      return;
    }
    this.polling = true;
    try {
      /* Round 9 (capability `fast`, be-contract 5.2): asked with the last change token, the server answers 204 when
         nothing changed (null here): the counts stand, only the clock moves. */
      const summary = this.can('fast') ? await this.api.summary({ token: this.lastToken }) : await this.api.summary();
      if (owner !== this.auth.workspaceSession()) return;
      this.now.set(Date.now());
      if (!summary) return;
      this.summary.set(summary);
      const figures = summary.counts?.categories;
      const user = this.auth.user()?.username;
      try {
        if (user && figures && summary.capabilities?.includes('categories')) localStorage.setItem(FIGURES + user, JSON.stringify(figures));
        else if (user) localStorage.removeItem(FIGURES + user);
      } catch { /* private mode */ }
      /* The one mail number (decision 6): chats with people that hold unread mail, in the menu, on Meer and Vandaag as on
         the Chats tab; a server from before the chats knows what waits on us, an older one its open conversations. */
      this.work.inboxOpen.set(summary.unreadChats ?? summary.toAnswer ?? summary.open);
      /* The number on the app's icon is the same: chats with unread mail. */
      this.push.badge(summary.unreadChats ?? 0);
      /* A mailbox came or went (connected in another tab, the example one added): the side list follows. */
      if ((this.connections()?.items.length ?? summary.mailboxes) !== summary.mailboxes) void this.loadMailboxes();
      const moved = this.lastToken !== null && this.lastToken !== summary.changeToken;
      this.lastToken = summary.changeToken;
      if (moved) this.changes.update((count) => count + 1);
    } catch { /* the next round tries again; a list's own error says when the server is away */ } finally {
      this.polling = false;
      if (this.pollAgain) {
        this.pollAgain = false;
        void this.poll();
      } else {
        this.schedule();
      }
    }
  }

  /** The next round: 10 s on a server with `fast` (a 204 costs nothing), else 20 s; none while nothing watches. */
  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = this.watchers > 0 ? setTimeout(() => void this.poll(), this.can('fast') ? FAST_POLL_MS : POLL_MS) : undefined;
  }

  /** Whether the server has a round-9 feature: its word in the last summary's `capabilities` (read inside a computed to follow it). */
  can(word: MailCapability): boolean {
    const summary = this.summary();
    /* Before the first summary a list asks as it did last time: Betalingen is the server's list from the first frame. */
    if (!summary && word === 'categories') return !!this.kept();
    return summary?.capabilities?.includes(word) ?? false;
  }

  /** The last category figures this user saw (localStorage, numbers only); null without. */
  private readonly kept = computed<Record<string, number> | null>(() => {
    const user = this.auth.user()?.username;
    try {
      const kept = user ? JSON.parse(localStorage.getItem(FIGURES + user) ?? 'null') : null;
      return kept && typeof kept === 'object' ? kept as Record<string, number> : null;
    } catch { return null; }
  });

  /**
   * The places of the app, in the navigation's order: Chats, Relaties, Agenda, Offertes, then Instellingen (the
   * rail's foot; without a rail it is a row of the Chats header's menu).
   */
  places(): MailPlace[] {
    const info = this.summary();
    const count = (value: number | undefined): number | null => (value && value > 0 ? Math.floor(value) : null);
    return [
      { id: 'inbox', label: 'Chats', icon: 'chats', link: '/mail', badge: count(info?.unreadChats), warn: false },
      { id: 'relations', label: 'Relaties', icon: 'relations', link: '/mail/relaties', badge: null, warn: false },
      { id: 'tasks', label: 'Agenda', icon: 'calendar', link: '/mail/agenda', badge: count(info?.tasksDue), warn: false },
      { id: 'pipeline', label: 'Offertes', icon: 'quotes', link: '/mail/offertes', badge: null, warn: false },
      { id: 'settings', label: 'Instellingen', icon: 'settings', link: '/mail/instellingen', badge: null, warn: (info?.needsReconnect ?? 0) > 0 },
    ];
  }

  async loadMailboxes(): Promise<void> {
    try {
      const owner = this.auth.workspaceSession();
      if (!owner) return;
      const boxes = await this.api.mailboxes();
      if (owner === this.auth.workspaceSession()) this.connections.set(boxes);
    } catch { /* the settings screen reports a failure; the side list simply stays as it was */ }
  }

  /**
   * "Nieuw bericht". With a relation or an address the chat itself opens, the cursor in its writing bar (a text and a
   * subject wait there through `pendingInsert`); without either the people picker comes first. Of several addresses
   * the first one counts. With a relation, an address given is the one that was chosen (an address on its card): the
   * mail goes there, not to the people of the chat's newest conversation; give the relation alone to write in its chat
   * as it stands.
   */
  compose(to: string[] = [], party: InboxParty | null = null, text?: string, subject?: string): void {
    const address = parseAddresses(to.join(' ')).addresses[0];
    if (party) {
      this.write(chatKeyOfParty(party.type, party.id), { text, subject, name: party.name, to: address });
      return;
    }
    if (address) void this.writeTo(address, { text, subject });
    else this.picking.set({ text, subject });
  }

  /** Opens a chat to write in. */
  write(key: ChatKey, start: ChatStart = {}): void {
    this.startChat(key, start);
    this.openChat(key);
  }

  /**
   * An address alone: the chat of the relation it belongs to when the server knows it as theirs (the mail then goes to
   * this very address), else the address's own chat (a first mail to a known relation moves it there by itself).
   */
  async writeTo(address: string, start: ChatStart = {}): Promise<void> {
    const email = address.trim().toLocaleLowerCase('en');
    let key = chatKeyOfAddress(email);
    let name = start.name;
    let to = start.to;
    try {
      const known = (await this.chats.recipients(email)).find((entry) => entry.email?.toLocaleLowerCase('en') === email);
      if (known) {
        key = known.key;
        name ??= known.name;
        if (known.key !== chatKeyOfAddress(email)) to ??= email;
      }
    } catch { /* without the address book the address's own chat opens */ }
    this.write(key, { ...start, name, to });
  }

  /** Makes a chat ready to write in without going there: for a caller that is on its way to the chat's address itself. */
  startChat(key: ChatKey, start: ChatStart = {}): void {
    this.picking.set(null);
    if (start.name) this.names.set(key, start.name);
    if (start.text || start.subject || start.to || start.forward) {
      this.pendingInsert.set({ key, text: start.text ?? '', subject: start.subject ?? null, to: start.to ?? null, forward: start.forward ?? null });
    }
    this.writing.set(key);
    this.writeAsks.update((count) => count + 1);
  }

  /**
   * Goes to a chat (/mail?chat=<key>, with ?m= at one of its mails) from anywhere in the app. On the chat list the
   * list stays as it is: its view, kind and mailbox stay in the address. From another screen the address is the
   * chat alone (that screen's own words, like the ?soort= of Relaties, do not come along). As a row's tap: with two
   * panes and a chat open already, the new one takes its history entry (Back never walks through chats, decision 25),
   * and the relation card closes.
   */
  openChat(key: ChatKey, message: number | null = null): void {
    const url = this.router.url;
    const path = url.split(/[?#]/)[0];
    const onList = path === '/mail' || /^\/mail\/\d+$/.test(path);
    const replaces = onList && this.layout.panes() === 2 && this.router.parseUrl(url).queryParamMap.get('chat') !== null;
    void this.router.navigate(['/mail'], {
      queryParams: { ...OLD_WORDS, chat: key, m: message, kaart: null }, queryParamsHandling: onList ? 'merge' : 'replace', replaceUrl: replaces,
    });
  }

  /**
   * Doorsturen (4.15): "Nieuw bericht" opens to choose who gets the mail; that chat opens with the mail in its writing
   * row's forward bar (MailApp.picked → write → pendingInsert). Only with the server's outbox and `forward`.
   */
  forward(mail: MailForward): void {
    if (!this.can('forward') || !this.can('outbox')) return;
    this.picking.set({ forward: mail });
  }

  /** The name a chat was met with outside the list (the picker, a relation's card); null when none was. */
  nameOf(key: ChatKey): string | null {
    return this.names.get(key) ?? null;
  }

  async loadTemplates(force = false): Promise<void> {
    if (this.templates() && !force) return;
    try {
      const owner = this.auth.workspaceSession();
      if (!owner) return;
      const templates = await this.crm.templates();
      if (owner === this.auth.workspaceSession()) this.templates.set(templates);
    } catch { /* the chat simply offers no quick answers */ }
  }
}
