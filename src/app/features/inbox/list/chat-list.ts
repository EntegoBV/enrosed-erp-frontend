import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect, inject, input,
  linkedSignal, signal, untracked, viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import { ChatApi, type ChatKey, type ChatRow } from '../../../core/api/chat-api';
import { DesktopViewport } from '../../../core/platform/desktop-viewport';
import { HostBridge } from '../../../core/platform/host-bridge';
import { LoadError } from '../../../shared/load-error';
import { ChatCache } from '../data/chat-cache';
import { ChatDrafts } from '../data/chat-drafts';
import { MailOutbox } from '../data/mail-outbox';
import type { InboxPage } from '../inbox-page';
import { MailLayout } from '../mail-layout';
import { MailStore } from '../mail-store';
import { MailIcon } from '../ui/mail-icon';
import { MailMotion } from '../ui/mail-motion';
import { RowViews, brusselsClock, chatTime, hitViews, serverPending, type ListEnv, type RowOverlay, type RowView } from './list-model';
import { markCut, revealPressed, watchCut, watchLargeTitle } from '../ui/mail-kit';
import { ListSwipe } from './list-swipe';
import { MailSearch } from '../data/search-api';
import { SearchPanel } from './search-panel';

/** Two lists of views with the same view objects in the same order are the same (a poll changes nothing then). */
const sameViews = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((view, index) => view === b[index]);

/**
 * While a search also finds files, the chats it finds show this many first ("Alle chats" shows the rest): the files stay
 * in sight (fix round, F8: three on touch, where the screen is short).
 */
const CHATS_FOUND = 5;
const CHATS_FOUND_TOUCH = 3;

/** A row hovered this long with a pointer reads its chat into the cache (web-architecture 4.13, 11.6). */
const PREFETCH_MS = 150;
/** A finger that rests this long on a row (a tap, not the start of a scroll) reads its chat in before the tap ends. */
const PRESS_PREFETCH_MS = 40;
/** A finger that moves this far is scrolling or swiping, not tapping. */
const PRESS_SLOP_PX = 8;
/** The sends that are still open (a SENT entry has settled into a mail). */
const OPEN_SENDS = new Set(['HELD', 'SENDING', 'FAILED', 'MAYBE_SENT']);

/**
 * The rows of the chat list (round 9, web-architecture 6.2, 6.6, 6.7, 6.10): one `<a>` per chat printed from its view-model,
 * no per-row buttons, listeners or wrappers. What acts on a row is shared and delegated on this box with plain DOM
 * listeners (never template listeners, which in this zoneless app would check the list on every pointer move): the
 * hover group (a pointer: Afgehandeld and the row menu at the row's end, a 150 ms rest reads the chat in), the
 * right-click menu, and the swipe (touch: the one underlay behind the moved row). A component of its own, so a keystroke
 * in the search field or the 20-second tick never checks two thousand rows: only a new list of views does.
 */
@Component({
  selector: 'app-mail-chat-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'ml-rows' },
  template: `
    <div class="ml-under" #under aria-hidden="true">
      @if (swiped(); as s) {
        <span class="ml-under__start"><button class="ml-under__btn" type="button" tabindex="-1" (click)="underDone()">
          <svg class="mi" focusable="false"><use [attr.href]="s.archived ? '#mi-restore' : '#mi-check'" /></svg>{{ s.archived ? 'Terugzetten' : 'Afgehandeld' }}</button></span>
        <span class="ml-under__end">
          <button class="ml-under__btn ml-under__btn--read" type="button" tabindex="-1" (click)="underRead()">
            <svg class="mi" focusable="false"><use href="#mi-mail" /></svg>{{ s.unread ? 'Gelezen' : 'Ongelezen' }}</button>
          <button class="ml-under__btn ml-under__btn--more" type="button" tabindex="-1" (click)="underMore()">
            <svg class="mi" focusable="false"><use href="#mi-more" /></svg>Meer</button>
        </span>
      }
    </div>
    @for (v of views(); track v.key) {
      <a class="ml-row" [attr.href]="v.href" [attr.data-row]="v.key" [attr.data-open]="v.key" [class.is-unread]="v.unread > 0" [class.is-current]="v.current" [class.is-before]="v.beforeCurrent" [class.is-notice]="v.notice"
         [attr.aria-current]="v.current ? 'true' : null" [attr.aria-label]="v.label">
        <span class="ml-mark" [class.is-plain]="v.plain" [class.is-square]="v.square" [style.--em-hue]="v.hue">@if (v.glyph) {<svg class="mi" focusable="false"><use [attr.href]="'#mi-' + v.glyph" /></svg>} @else {{{ v.initials }}}</span>
        <span class="ml-top"><span class="ml-name">{{ v.name }}</span><span class="ml-time" [attr.data-tone]="v.timeTone || null">{{ v.time }}</span></span>
        <span class="ml-bot">
          @if (v.subject) {
            <span class="ml-prev ml-prev--notice"><span class="ml-subj">{{ v.subject }}</span><span class="ml-words">{{ v.preview }}</span></span>
          } @else {
            <span class="ml-prev">@switch (v.lead) {
              @case ('tick') {<svg class="mi ml-lead" focusable="false"><use href="#mi-tick" /></svg>}
              @case ('clip') {<svg class="mi ml-lead" focusable="false"><use href="#mi-clip" /></svg>}
              @case ('clock') {<svg class="mi ml-lead" focusable="false"><use href="#mi-clock" /></svg>}
              @case ('failed') {<svg class="mi ml-lead ml-lead--bad" focusable="false"><use href="#mi-alert" /></svg>}
              @case ('amber') {<svg class="mi ml-lead ml-lead--amber" focusable="false"><use href="#mi-warn" /></svg>}
              @case ('draft') {<b class="ml-draft">Concept:&#32;</b>}
            }{{ v.preview }}</span>
          }
          @if (v.pinned) {
            <span class="ml-side ml-pin" title="Vastgemaakt"><svg class="mi" focusable="false"><use href="#mi-pin" /></svg></span>
          }
          @if (v.countText) {
            <span class="mu-count ml-side" [class.is-pop]="v.pop">{{ v.countText }}</span>
          } @else if (v.archivedWord) {
            <span class="mu-count mu-count--grey ml-side ml-word">{{ v.archivedWord }}</span>
          } @else if (v.reminder) {
            <span class="ml-side ml-remind"><svg class="mi" focusable="false"><use href="#mi-clock" /></svg>{{ v.reminder }}</span>
          }
        </span>
      </a>
    }
    <div class="ml-hover" #hover>
      <button class="ml-hover__btn" type="button" tabindex="-1" data-act="done" (click)="hoverDone()">
        <svg class="mi ml-hover__done" focusable="false"><use href="#mi-check" /></svg><svg class="mi ml-hover__back" focusable="false"><use href="#mi-restore" /></svg></button>
      <button class="ml-hover__btn" type="button" tabindex="-1" data-act="menu" aria-haspopup="menu" title="Meer" (click)="hoverMenu($event)">
        <svg class="mi" focusable="false"><use href="#mi-down" /></svg></button>
    </div>
  `,
})
export class ChatRows {
  readonly views = input.required<readonly RowView[]>();
  readonly place = input.required<InboxPage>();

  private readonly layout = inject(MailLayout);
  private readonly cache = inject(ChatCache);
  private readonly injector = inject(Injector);
  private readonly motion = inject(MailMotion);
  private readonly bridge = inject(HostBridge);
  private readonly box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly under = viewChild.required<ElementRef<HTMLElement>>('under');
  private readonly hover = viewChild.required<ElementRef<HTMLElement>>('hover');

  /** The row whose actions the underlay shows (a swipe started on it). */
  readonly swiped = signal<{ key: ChatKey; archived: boolean; unread: boolean } | null>(null);
  private swipe: ListSwipe | null = null;
  /** The row under the pointer (the hover group stands at its end), and the 150 ms before its chat is read in. */
  private hoverRow: HTMLElement | null = null;
  private prefetchTimer: ReturnType<typeof setTimeout> | undefined;
  /** A row being pressed: where the press began, and the moment its chat is read in (a finger that rests). */
  private press: { x: number; y: number; timer: ReturnType<typeof setTimeout> | undefined } | null = null;

  constructor() {
    afterNextRender(() => {
      const box = this.box;
      box.addEventListener('pointerover', this.onOver, { passive: true });
      box.addEventListener('pointerleave', this.onLeave, { passive: true });
      box.addEventListener('pointerdown', this.onDown, { passive: true });
      box.addEventListener('pointermove', this.onPressMove, { passive: true });
      box.addEventListener('pointercancel', this.onPressEnd, { passive: true });
      box.addEventListener('contextmenu', this.onMenu);
      this.swipe = new ListSwipe(box, this.under().nativeElement, {
        rowOf: (target) => {
          const row = target instanceof Element ? target.closest<HTMLElement>('a.ml-row[data-row]') : null;
          return row && box.contains(row) ? row : null;
        },
        guarded: () => this.layout.panes() === 1,
        started: (row) => {
          const found = this.rowOf(row);
          this.swiped.set(found ? { key: found.key, archived: found.archived, unread: found.unread > 0 } : null);
        },
        commit: (row) => {
          const found = this.rowOf(row);
          if (!found) return;
          if (this.layout.hosted) this.bridge.haptic('light');
          void this.place().archiveRow(found, !found.archived);
        },
        opened: () => undefined,
      });
    });
    /* The chat of the row under the pointer opened (a click, a key): its hover group takes the row's new tint, and its
       hover read is not needed any more. */
    effect(() => {
      this.place().chatKey();
      afterNextRender(() => this.hoverCurrent(), { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.prefetchTimer);
      this.onPressEnd();
      this.box.removeEventListener('pointerover', this.onOver);
      this.box.removeEventListener('pointerleave', this.onLeave);
      this.box.removeEventListener('pointerdown', this.onDown);
      this.box.removeEventListener('pointermove', this.onPressMove);
      this.box.removeEventListener('pointercancel', this.onPressEnd);
      this.box.removeEventListener('contextmenu', this.onMenu);
      this.swipe?.destroy();
    });
  }

  /** The list's order changes (a chat that got mail goes to the top, a handled one leaves): the rows in sight slide (FLIP). */
  flip(apply: () => void): void {
    const scroller = this.box.closest<HTMLElement>('.ml-scroll');
    this.unhover();
    if (scroller) this.motion.flip(scroller, apply, 'data-row');
    else apply();
  }

  /** A row element's chat, as the list holds it now. */
  private rowOf(element: HTMLElement | null): ChatRow | null {
    const key = element?.dataset['row'];
    return key ? this.place().rows().find((row) => row.key === key) ?? null : null;
  }

  /* ------------------------------------------------------------ the pointer's hover group (6.6) */

  private readonly onOver = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    const target = event.target as Element;
    if (this.hover().nativeElement.contains(target)) return;
    const row = target.closest<HTMLElement>('a.ml-row[data-row]');
    if (!row) {
      this.unhover();
      return;
    }
    if (row !== this.hoverRow) this.setHover(row);
  };

  private readonly onLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') this.unhover();
  };

  /**
   * A row pressed: its chat is read in now (4.13), so the chat that opens on the click finds it on its way. A mouse
   * reads at once (the hover's own read is not needed any more); a finger only once it rests (a scroll starts on a
   * row too), which still gains most of the time a tap takes.
   */
  private readonly onDown = (event: PointerEvent): void => {
    clearTimeout(this.prefetchTimer);
    this.onPressEnd();
    if (!event.isPrimary || event.button > 0) return;
    const key = this.rowOf((event.target as Element).closest<HTMLElement>('a.ml-row[data-row]'))?.key;
    if (!key || key === this.place().chatKey()) return;
    const read = (): void => {
      this.press = null;
      if (key !== this.place().chatKey()) this.cache.prefetch(key);
    };
    if (event.pointerType === 'mouse') {
      read();
      return;
    }
    this.press = { x: event.clientX, y: event.clientY, timer: setTimeout(read, PRESS_PREFETCH_MS) };
  };

  private readonly onPressMove = (event: PointerEvent): void => {
    const press = this.press;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRESS_SLOP_PX) this.onPressEnd();
  };

  private readonly onPressEnd = (): void => {
    clearTimeout(this.press?.timer);
    this.press = null;
  };

  /** The hover group over the row that just became the open chat: its tint follows the row's (accentSoft, not hover). */
  private hoverCurrent(): void {
    const row = this.hoverRow;
    if (!row?.isConnected) return;
    this.hover().nativeElement.classList.toggle('is-current', row.classList.contains('is-current'));
    if (row.dataset['row'] === this.place().chatKey()) clearTimeout(this.prefetchTimer);
  }

  /** Places the group at a row's end with style writes only (no change detection) and reads its chat in after a rest. */
  private setHover(row: HTMLElement): void {
    this.hoverRow?.classList.remove('is-hover');
    this.hoverRow = row;
    row.classList.add('is-hover');
    const found = this.rowOf(row);
    const group = this.hover().nativeElement;
    /* At the row's preview lines (where the count stands): the row's own offset plus its second line's. */
    group.style.top = `${row.offsetTop + (row.querySelector<HTMLElement>('.ml-bot')?.offsetTop ?? 0)}px`;
    group.classList.add('is-on');
    group.classList.toggle('is-current', row.classList.contains('is-current'));
    const archived = !!found?.archived;
    group.classList.toggle('is-archived', archived);
    const done = group.querySelector<HTMLElement>('[data-act="done"]');
    const name = found?.name ?? '';
    done?.setAttribute('title', archived ? 'Terugzetten' : 'Afgehandeld');
    done?.setAttribute('aria-label', `${archived ? 'Terugzetten' : 'Afgehandeld'}: ${name}`);
    group.querySelector<HTMLElement>('[data-act="menu"]')?.setAttribute('aria-label', `Meer: ${name}`);
    clearTimeout(this.prefetchTimer);
    const key = found?.key;
    if (key && key !== this.place().chatKey()) this.prefetchTimer = setTimeout(() => { if (key !== this.place().chatKey()) this.cache.prefetch(key); }, PREFETCH_MS);
  }

  private unhover(): void {
    clearTimeout(this.prefetchTimer);
    this.hoverRow?.classList.remove('is-hover');
    this.hoverRow = null;
    this.hover().nativeElement.classList.remove('is-on');
  }

  hoverDone(): void {
    const row = this.rowOf(this.hoverRow);
    if (row) this.place().doneByPointer(row);
  }

  hoverMenu(event: MouseEvent): void {
    const row = this.rowOf(this.hoverRow);
    if (row) void this.place().openRowMenu(null, row, event.currentTarget as Element);
  }

  /** Right-click on a row: its menu at the pointer (a selection being copied keeps the browser's own menu). */
  private readonly onMenu = (event: MouseEvent): void => {
    const element = (event.target as Element).closest<HTMLElement>('a.ml-row[data-row]');
    const row = this.rowOf(element);
    if (!row) return;
    void this.place().openRowMenu(event, row);
  };

  /* ------------------------------------------------------------ the underlay's buttons (a row standing open, 6.7) */

  private openRow(): ChatRow | null {
    return this.rowOf(this.swipe?.open ?? null);
  }

  underDone(): void {
    const row = this.openRow();
    this.swipe?.close(false);
    if (row) void this.place().archiveRow(row, !row.archived);
  }

  underRead(): void {
    const row = this.openRow();
    this.swipe?.close();
    if (row) this.place().toggleRead(row);
  }

  underMore(): void {
    const element = this.swipe?.open ?? null;
    const row = this.rowOf(element);
    this.swipe?.close();
    if (row) void this.place().openRowMenu(null, row, element);
  }
}

/**
 * The chat list (round 9, web-architecture 6): the list column of the Chats place, inside the frame's list slot (its host
 * is `display: contents`, so the head and the scroller are the slot's own flex children). Desk: the 56 px head ("Chats",
 * Toon alleen, Nieuw bericht), the 36 px search field, then the scroller. Touch: a 44 px button row over the scroller
 * (glass once the 34 px title has scrolled under it), the search taking its place while searching. In the scroller: the
 * chips (one row, sticky), the Meldingen row, a line when a mailbox needs connecting, the rows, and while searching the
 * groups "In Meldingen" and "Berichten". The data, the address and every action stay with the place (InboxPage); this
 * component prints them and keeps the scroller's own manners: the title that collapses, the chips' fade, the row first in
 * view through a turn, the next page at the end, the arrow keys through the search results.
 */
@Component({
  selector: 'app-mail-chat-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, RouterLink, LoadError, MailIcon, ChatRows, SearchPanel],
  templateUrl: './chat-list.html',
  styleUrl: './list.scss',
})
export class ChatList {
  readonly place = input.required<InboxPage>();

  readonly desktop = inject(DesktopViewport);
  readonly layout = inject(MailLayout);
  readonly store = inject(MailStore);
  /** The search's chips, Claude's filters and the files found (InboxPage's; the lazy search panel draws them). */
  readonly find = inject(MailSearch);
  private readonly drafts = inject(ChatDrafts);
  private readonly outbox = inject(MailOutbox);
  private readonly chats = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly injector = inject(Injector);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly largeTitle = viewChild<ElementRef<HTMLElement>>('largetitle');
  private readonly chipRow = viewChild<ElementRef<HTMLElement>>('chips');
  private readonly more = viewChild<ElementRef<HTMLElement>>('more');
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchinput');
  private readonly rowsView = viewChild(ChatRows);

  /** The touch list's large title has scrolled under the button row: that row shows the title, on glass. */
  readonly collapsed = signal(false);
  /** Touch: the search field takes the button row's place. */
  readonly searchOpen = signal(false);
  /** compact (the folded Duo held sideways, a phone held sideways): no large title, one preview line, chips behind "…". */
  readonly compact = computed(() => this.layout.state() === 'compact');

  /* ------------------------------------------------------------ view-models (6.2) */

  private readonly views = new RowViews();
  private readonly noticeViews = new RowViews();
  /** The Brussels day and hour: the rows' time words and amber tints follow them, nothing else of the 20-second tick. */
  private readonly stamp = computed(() => {
    const clock = brusselsClock(this.store.now());
    return `${clock.day} ${clock.hour}`;
  });
  /** The signed-in user's first name: our own mail's preview ends without it. */
  private readonly me = computed(() => {
    const name = (this.auth.user()?.displayName ?? '').trim();
    return name.includes('@') ? '' : name.split(/\s+/)[0] ?? '';
  });
  /** Our mailboxes' signatures, each on one line: our own previews end without them. */
  private readonly signatures = computed(() => [...new Set((this.store.mailboxes() ?? [])
    .map((box) => (box.signature ?? '').replace(/\s+/g, ' ').trim()).filter((text) => text.length >= 8))], { equal: (a, b) => a.join('|') === b.join('|') });
  /** The list's address without its chat: a row's link adds its own. */
  readonly hrefBase = computed(() => {
    const place = this.place();
    const params = new URLSearchParams();
    const show = place.shows.find((entry) => entry.id === place.show())?.param;
    if (show) params.set('toon', show);
    const kind = place.kindParam();
    if (kind) params.set('soort', kind);
    const box = place.mailboxId();
    if (box !== null) params.set('box', String(box));
    const query = params.toString();
    return `/mail?${query ? `${query}&` : ''}`;
  });
  private readonly env = computed<ListEnv>(() => {
    const stamp = this.stamp();
    const place = this.place();
    const clean = this.store.can('clean');
    const notices = place.automatic();
    const filter = place.show();
    const me = this.me();
    const signatures = this.signatures();
    return {
      stamp: `${stamp}|${clean ? 1 : 0}|${notices ? 1 : 0}|${filter}|${me}|${signatures.join('|')}`, nowMs: untracked(() => this.store.now()),
      today: stamp.slice(0, 10), clean, notices, filter, hrefBase: this.hrefBase(), me, signatures,
    };
  }, { equal: (a, b) => a.stamp === b.stamp && a.hrefBase === b.hrefBase });
  /** What each row needs beyond the server's row: open beside the list, a draft, an open send of the client's own. */
  private readonly overlay = computed<(row: ChatRow, next: ChatRow | undefined) => RowOverlay>(() => {
    const place = this.place();
    const open = place.beside() ? place.chatKey() : null;
    this.drafts.version();
    const sends = new Map<ChatKey, { state: string; text: string }>();
    for (const entry of this.outbox.entries()) if (OPEN_SENDS.has(entry.state)) sends.set(entry.key, { state: entry.state, text: entry.body });
    return (row, next) => ({
      current: row.key === open, beforeCurrent: !!next && next.key === open, draft: this.drafts.preview(row.key),
      pending: sends.get(row.key) ?? serverPending(row.pending),
    });
  });
  readonly rowViews = computed(() => this.views.map(this.place().rows(), this.env(), this.overlay()), { equal: sameViews });
  /** Fix round (F8): the files without words (the "Bestanden" chip of the chips): the newest files of every chat. */
  readonly browsingFiles = computed(() => this.find.files() && !this.place().searching() && this.find.show() !== 'ALL' && !this.compact());
  /** Fix round (F9): the words found nothing and read as a question (3 words or more): the empty list asks Claude. */
  readonly askHere = computed(() => {
    const words = this.place().query().trim();
    const asked = this.find.asked();
    return this.find.ai() && words.split(/\s+/).length >= 3 && !(asked && asked.field === this.place().query());
  });
  /** "Alle chats" was pressed for this search. */
  readonly chatsAll = signal(false);
  /** The rows drawn: while a search also finds files, its first chats only (CHATS_FOUND), so the Bestanden group stays near. */
  readonly shownRows = computed(() => {
    const all = this.rowViews();
    const most = this.desktop.active() ? CHATS_FOUND : CHATS_FOUND_TOUCH;
    return this.place().searching() && !this.chatsAll() && this.find.fileTotal() > 0 && all.length > most ? all.slice(0, most) : all;
  }, { equal: sameViews });
  /** "In Meldingen" while searching: the same rows in their compact shape, the subject as their line. */
  readonly noticeRows = computed(() => {
    const env = this.env();
    return this.noticeViews.map(this.place().notices(), { ...env, notices: true, stamp: `${env.stamp}|n` }, this.overlay());
  }, { equal: sameViews });
  /** "Berichten" while searching: one row per chat, the newest hit's words marked. */
  readonly hitRows = computed(() => {
    const place = this.place();
    this.stamp();
    /* Van mij / Van hen (the search's chip, or Claude's) narrow the mails found by who sent them. */
    const direction = this.find.direction();
    const hits = direction ? place.hits().filter((hit) => hit.direction === direction) : place.hits();
    return hitViews(hits, place.foundWords(), untracked(() => this.store.now()), place.beside() ? place.chatKey() : null, this.hrefBase(), this.me(),
      this.signatures());
  });

  /** The Meldingen row's line: the newest sender and subject, else what Meldingen holds. */
  readonly peekLine = computed(() => {
    const peek = this.place().peek();
    if (!peek) return 'Automatische mail en nieuwsbrieven';
    const subject = (peek.subject ?? '').replace(/\s+/g, ' ').trim();
    return subject ? `${peek.name} · ${subject}` : peek.name;
  });
  readonly peekTime = computed(() => {
    const peek = this.place().peek();
    return peek ? chatTime(peek.lastMessageAt, this.store.now(), this.stamp().slice(0, 10)) : '';
  });
  /**
   * The user's own sends that did not leave (5.6: "Een mail is niet vertrokken"): the server's count (summary.outbox,
   * also what another device or a closed tab left), else what this device holds (the round-8 transport).
   */
  readonly unsent = computed(() => {
    const own = this.outbox.entries().filter((entry) => entry.mine && (entry.state === 'FAILED' || entry.state === 'MAYBE_SENT')).length;
    const counts = this.store.summary()?.outbox;
    return Math.max(own, counts ? counts.failed + counts.maybeSent : 0);
  });

  /** The banner opens the chat of such a send: this device's own first, else the first the server lists. */
  async openUnsent(): Promise<void> {
    const own = this.outbox.entries().find((entry) => entry.mine && (entry.state === 'FAILED' || entry.state === 'MAYBE_SENT'));
    if (own) {
      this.store.openChat(own.key);
      return;
    }
    try {
      const item = (await this.chats.outboxList({ mine: true })).items.find((entry) => entry.state === 'FAILED' || entry.state === 'MAYBE_SENT');
      if (item) this.store.openChat(item.chatKey);
    } catch { /* not reachable now: the banner stays, a press later asks again */ }
  }

  /** The Meldingen row's grey count pops again when its figure changes (as a row's count does: RowView.pop). */
  readonly noticePop = linkedSignal<number, boolean>({
    source: () => this.store.unreadNotices(),
    computation: (count, before) => (before && before.source && count && count !== before.source ? !before.value : before?.value ?? false),
  });

  /** The row walked to with the arrow keys from the search field (its index among the walkable rows), -1 for none. */
  private walked = -1;
  /**
   * The row the keyboard gave the focus (Tab, ↑ ↓, J K), told when it took the focus: its ring showed then. A row a
   * pointer focused does not count, although Chrome rings it too once any key goes down.
   */
  private keyRow: HTMLElement | null = null;
  /**
   * The first row wholly in view and how far it stood below the line where rows start to show (under the touch head and
   * the sticky chips), noted while the list scrolls; null at the list's top. A turn, a fold or a resize puts that row
   * back there (the head and the rows' height differ per layout, and iOS has no scroll anchoring).
   */
  private anchor: { key: string; offset: number } | null = null;
  /** Two panes opened with a chat (a deep link, a turn): its row is brought into the list's sight once it is there. */
  private revealPending = false;
  private moreObserver: IntersectionObserver | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);

    /* A plain click on a row, a found Meldingen chat or a found mail opens it (delegated: no listener per row). A
       middle click or one with a modifier keeps the link's own manners (a new tab). How a row got the focus is noted
       when it gets it (keyRow). */
    effect((onCleanup) => {
      const list = this.scroller()?.nativeElement;
      if (!list) return;
      const click = (event: MouseEvent): void => this.open(event);
      const focusin = (event: FocusEvent): void => {
        const row = (event.target as Element).closest<HTMLElement>('a.ml-row[data-row]');
        this.keyRow = row?.matches(':focus-visible') ? row : null;
      };
      list.addEventListener('click', click);
      list.addEventListener('focusin', focusin);
      onCleanup(() => {
        list.removeEventListener('click', click);
        list.removeEventListener('focusin', focusin);
      });
    });

    /* The row first in view is noted while the list scrolls (rAF-throttled, no change detection). */
    effect((onCleanup) => {
      const list = this.scroller()?.nativeElement;
      if (!list) return;
      let frame = 0;
      const note = (): void => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.anchor = this.firstInView(list); });
      };
      list.addEventListener('scroll', note, { passive: true });
      onCleanup(() => {
        list.removeEventListener('scroll', note);
        cancelAnimationFrame(frame);
      });
    });
    /* ... and put back after a change of layout (WF-R13); two panes again with a chat open show its row too. */
    let shown: { layout: string; panes: 1 | 2 } | null = null;
    effect(() => {
      const layout = `${this.layout.state()} ${this.desktop.active()}`;
      const panes = this.layout.panes();
      untracked(() => {
        const anchor = this.anchor;
        if (shown && layout !== shown.layout && anchor) {
          const reveal = panes === 2 && shown.panes === 1 && this.place().chatKey() !== null;
          afterNextRender(() => this.keepAnchor(anchor, reveal), { injector: this.injector });
        }
        shown = { layout, panes };
      });
    });

    /* Two panes that start with a chat open (a deep link, a turn from one pane): its row is brought into sight. */
    effect(() => {
      const beside = this.place().beside();
      untracked(() => {
        if (!beside || this.place().chatKey() === null) return;
        this.revealPending = true;
        afterNextRender(() => { if (this.revealOpenRow()) this.revealPending = false; }, { injector: this.injector });
      });
    });

    /* The touch list's large title: once it has scrolled under the button row, that row shows the title on glass. */
    effect((onCleanup) => {
      const root = this.scroller()?.nativeElement;
      const head = root?.parentElement?.querySelector<HTMLElement>('.ml-head');
      const stop = watchLargeTitle(this.largeTitle()?.nativeElement, root, head, (value) => untracked(() => this.collapsed.set(value)));
      onCleanup(stop);
    });

    /* The sentinel under the rows: reaching it reads the next page, 240 px before the end of the list's own scroller.
       Not while a search found mails: they stand under the chats ("Meer laden" still reads more). */
    effect(() => {
      const sentinel = this.more()?.nativeElement;
      const root = this.scroller()?.nativeElement ?? null;
      this.moreObserver?.disconnect();
      this.moreObserver = null;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return;
      this.moreObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !this.place().hits().length) void this.place().loadMore();
      }, { root, rootMargin: '240px' });
      this.moreObserver.observe(sentinel);
    });

    /* The chips scroll sideways: the pressed view is brought into sight when the list opens on it or comes back to it,
       and the row fades at its end while there is more (P35). Their figures change their width. */
    afterRenderEffect(() => {
      const row = this.chipRow()?.nativeElement;
      const place = this.place();
      place.show();
      this.store.summary();
      place.narrowed();
      if (!row) return;
      revealPressed(row, row.querySelector<HTMLElement>('[data-view][aria-pressed="true"]'));
      markCut(row);
    });
    effect((onCleanup) => onCleanup(watchCut(this.chipRow()?.nativeElement)));

    /* A search that is left (cleared, another view) walks nowhere; new words show their first chats again. */
    effect(() => {
      this.place().query();
      this.place().hits();
      untracked(() => {
        this.walk(null);
        this.chatsAll.set(false);
      });
    });

    destroyRef.onDestroy(() => this.moreObserver?.disconnect());
  }

  /* ------------------------------------------------------------ what the place asks of the list */

  /** A fresh list: back to its top. */
  toTop(): void {
    this.scroller()?.nativeElement.scrollTo({ top: 0 });
  }

  /** The rows are in (a reload answered): a split that started with a chat open shows its row; the sentinel is looked at anew. */
  loaded(): void {
    afterNextRender(() => {
      if (this.revealPending && this.revealOpenRow()) this.revealPending = false;
      const sentinel = this.more()?.nativeElement;
      if (!sentinel || !this.moreObserver) return;
      this.moreObserver.unobserve(sentinel);
      this.moreObserver.observe(sentinel);
    }, { injector: this.injector });
  }

  /** The list's order changes: the rows in sight slide (FLIP); without rows on screen it simply changes. */
  flip(apply: () => void): void {
    const rows = this.rowsView();
    if (rows) rows.flip(apply);
    else apply();
  }

  /**
   * A row (by key) into the list's own scroller, as little as it takes (J, K, the arrow keys). With `focus` the row takes
   * the keyboard's focus too (J and K: the focus goes along with the chat that opens, so E and U act on that one).
   */
  bringIntoView(key: ChatKey, focus = false): void {
    afterNextRender(() => {
      const list = this.scroller()?.nativeElement;
      const row = list?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);
      if (!list || !row) return;
      this.reveal(list, row);
      if (focus) row.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  /** Whether the keyboard put the focus on this row (E and U act on it then, else on the open chat). */
  keyed(row: Element): boolean {
    return row === this.keyRow;
  }

  /** The search field takes the cursor (/ on a desk; touch: the search takes the button row's place first). */
  focusSearch(): void {
    if (!this.desktop.active() && !(this.layout.hosted && !this.place().beside())) this.searchOpen.set(true);
    afterNextRender(() => {
      const field = this.searchField()?.nativeElement;
      field?.focus();
      field?.select();
    }, { injector: this.injector });
  }

  openSearch(): void {
    this.searchOpen.set(true);
    afterNextRender(() => this.searchField()?.nativeElement.focus(), { injector: this.injector });
  }

  closeSearch(): void {
    this.searchOpen.set(false);
    if (this.place().query()) this.place().search('');
    else this.find.reset();
  }

  /**
   * Keys in the search field: ↓ and ↑ walk every group of the results (rows, In Meldingen, Berichten) while the cursor
   * stays in the field; Enter opens the walked row (a found mail at that mail), else puts the keyboard away; Esc clears
   * the words, a second Esc leaves the field.
   */
  searchKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = this.walkable();
      if (!items.length) return;
      event.preventDefault();
      const next = this.walked < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1)
        : Math.min(items.length - 1, Math.max(0, this.walked + (event.key === 'ArrowDown' ? 1 : -1)));
      this.walk(next);
    } else if (event.key === 'Enter') {
      const item = this.walked >= 0 ? this.walkable()[this.walked] : null;
      if (item) {
        event.preventDefault();
        /* A file tile or the ask row (the search panel's data-walk) does what its press does. */
        if (item.hasAttribute('data-walk')) item.click();
        else this.openElement(item);
      } else {
        (event.target as HTMLElement).blur();
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (this.place().query()) this.place().search('');
      else (event.target as HTMLElement).blur();
      if (!this.desktop.active()) this.closeSearch();
    }
  }

  /** ↓ and ↑ with a row in focus: the next or previous row of the list takes the focus (Enter opens it, as a link does). */
  moveFocus(from: Element, step: 1 | -1): boolean {
    const items = this.walkable();
    const index = items.findIndex((item) => item === from || item.contains(from));
    if (index < 0) return false;
    const next = items[Math.min(items.length - 1, Math.max(0, index + step))];
    if (next === items[index]) return true;
    next.focus({ preventScroll: true });
    const list = this.scroller()?.nativeElement;
    if (list) this.reveal(list, next);
    return true;
  }

  /** ↓ and ↑ on a row of the list (not in a field): the focus walks the rows. */
  rowKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const target = event.target as Element | null;
    if (!target || target.closest('input, textarea, [contenteditable]') || event.altKey || event.metaKey || event.ctrlKey) return;
    if (this.moveFocus(target, event.key === 'ArrowDown' ? 1 : -1)) event.preventDefault();
  }

  /** The rows a key walks: the ask row, chats, file tiles, found Meldingen chats, found mails, in their order on screen. */
  private walkable(): HTMLElement[] {
    const list = this.scroller()?.nativeElement;
    return list ? [...list.querySelectorAll<HTMLElement>('a[data-open], [data-walk]:not(:disabled)')] : [];
  }

  private walk(index: number | null): void {
    const list = this.scroller()?.nativeElement;
    list?.querySelector('.is-walked')?.classList.remove('is-walked');
    const field = this.searchField()?.nativeElement;
    if (index === null || !list) {
      this.walked = -1;
      field?.removeAttribute('aria-activedescendant');
      return;
    }
    const item = this.walkable()[index];
    this.walked = item ? index : -1;
    if (!item) return;
    item.classList.add('is-walked');
    if (!item.id) item.id = `ml-walk-${index}`;
    field?.setAttribute('aria-activedescendant', item.id);
    this.reveal(list, item);
  }

  /** A row's chat opens (a plain click, Enter on a walked row): with two panes and a chat open it replaces, else pushes. */
  private open(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLElement>('a[data-open]');
    if (!link) return;
    event.preventDefault();
    this.openElement(link);
  }

  private openElement(link: HTMLElement): void {
    const key = link.dataset['open'];
    if (!key) return;
    const message = Number(link.dataset['m']);
    this.place().openRowChat(key, Number.isInteger(message) && message > 0 ? message : null);
  }

  /* ------------------------------------------------------------ the list's place in its scroller */

  /** Scrolls an element of the list into the scroller's sight, as little as it takes, under the sticky chips. */
  private reveal(list: HTMLElement, element: HTMLElement): void {
    const box = list.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const top = this.rowsTop(list) + 4;
    if (rect.top < top) list.scrollTop -= Math.ceil(top - rect.top);
    else if (rect.bottom > box.bottom - this.footRoom(list)) list.scrollTop += Math.ceil(rect.bottom - box.bottom + this.footRoom(list));
  }

  /** What stands over the scroller's foot (its bottom padding: the floating tab bar of a one-pane list). */
  private footRoom(list: HTMLElement): number {
    return parseFloat(getComputedStyle(list).paddingBottom) || 0;
  }

  /** The open chat's row into the list's sight (two panes); false while the row is not drawn yet. */
  private revealOpenRow(): boolean {
    const key = this.place().chatKey();
    const list = this.scroller()?.nativeElement;
    if (key === null || !list || !this.place().beside()) return false;
    const row = list.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);
    if (!row) return false;
    this.reveal(list, row);
    return true;
  }

  /** Where rows start to show in the list's scroller: under its top padding (the touch head) and the sticky chip bar. */
  private rowsTop(list: HTMLElement): number {
    return list.getBoundingClientRect().top + (parseFloat(getComputedStyle(list).paddingTop) || 0) + (this.chipRow()?.nativeElement.parentElement?.offsetHeight ?? 0);
  }

  /** The first row wholly in view (its key, and its top against rowsTop); null at the list's top or without rows. */
  private firstInView(list: HTMLElement): { key: string; offset: number } | null {
    if (list.scrollTop < 1) return null;
    const items = list.querySelectorAll<HTMLElement>('.ml-rows > a.ml-row');
    const top = this.rowsTop(list);
    let low = 0;
    let high = items.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (items[mid].getBoundingClientRect().top >= top - 0.5) high = mid;
      else low = mid + 1;
    }
    const item = items[Math.min(low, items.length - 1)];
    const key = item?.getAttribute('data-row');
    return item && key ? { key, offset: item.getBoundingClientRect().top - top } : null;
  }

  /** After a change of layout: the noted row back where it stood; with `reveal` then the open chat's row in sight beside it. */
  private keepAnchor(anchor: { key: string; offset: number }, reveal: boolean): void {
    const list = this.scroller()?.nativeElement;
    const item = list?.querySelector<HTMLElement>(`.ml-rows > a.ml-row[data-row="${CSS.escape(anchor.key)}"]`);
    if (!list || !item) return;
    const shift = item.getBoundingClientRect().top - (this.rowsTop(list) + anchor.offset);
    if (Math.abs(shift) >= 1) list.scrollTop += Math.round(shift);
    if (reveal) this.revealOpenRow();
  }
}

