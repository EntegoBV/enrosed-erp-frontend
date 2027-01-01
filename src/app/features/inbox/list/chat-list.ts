import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect, inject, input,
  linkedSignal, signal, untracked, viewChild, type TemplateRef,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import { ChatApi, type ChatKey, type ChatRow } from '../../../core/api/chat-api';
import { messageOf } from '../../../core/api/errors';
import { DesktopViewport } from '../../../core/platform/desktop-viewport';
import { HostBridge } from '../../../core/platform/host-bridge';
import { HybridActions } from '../../../shared/hybrid-actions';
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
import { BillRows } from './bill-list';
import { CATEGORY_WORDS } from './mail-priority';
import { MailSearch } from '../data/search-api';
import { SearchPanel } from './search-panel';
import { ChatSelect } from './chat-select';
import { BULK_MOST, MailBulkApi, type BulkAction, type BulkAnswer } from '../data/bulk-api';
import { MailOverlay, type MailSheetRef } from '../ui/mail-overlay';
import { MailUndo } from '../ui/mail-undo';
import { Ui } from '../../../shared/ui';
import { ROW_LONG_PRESS_MS, ROW_LONG_PRESS_SLOP_PX } from '../../../shared/row-actions';

/** Two lists of views with the same view objects in the same order are the same (a poll changes nothing then). */
const sameViews = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((view, index) => view === b[index]);

/**
 * While a search also finds files, the chats it finds show this many first ("Alle chats" shows the rest): the files stay
 * in sight (fix round, F8: three on touch, where the screen is short).
 */
const CHATS_FOUND = 5;
const CHATS_FOUND_TOUCH = 3;
type ListAnchor = { key: string; offset: number };

/** A row hovered this long with a pointer reads its chat into the cache (web-architecture 4.13, 11.6). */
const PREFETCH_MS = 150;
/** A finger that rests this long on a row (a tap, not the start of a scroll) reads its chat in before the tap ends. */
const PRESS_PREFETCH_MS = 40;
/** A finger that moves this far is scrolling or swiping, not tapping. */
const PRESS_SLOP_PX = 8;
/** The sends that are still open (a SENT entry has settled into a mail). */
const OPEN_SENDS = new Set(['HELD', 'SENDING', 'FAILED', 'MAYBE_SENT']);

/** ux3 (point D): why the server left a chat alone, in calm words (backend r9ux3/be's failed[].reason). */
const REASONS: Record<string, string> = {
  OUTBOX: 'er vertrekt nog een mail',
  GONE: 'bestaat niet meer',
  RECONNECT: 'koppel Gmail opnieuw in Instellingen',
  GMAIL: 'Gmail weigerde',
};

/** What a run left alone, in a line: "1 chat niet: er vertrekt nog een mail · 2 chats niet: Gmail weigerde". */
function failedWords(failed: readonly { chatKey: string; reason: string }[]): string {
  const counts = new Map<string, number>();
  for (const entry of failed) {
    const words = REASONS[entry.reason] ?? 'niet gelukt';
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return [...counts].map(([words, n]) => `${n} ${n === 1 ? 'chat' : 'chats'} niet: ${words}`).join(' · ');
}

/** The answer of a refused call: its status and its code (409 RECONNECT, 410 UNDO_EXPIRED). */
function refusal(failure: unknown): { status: number; code: string | null } {
  const response = failure as { status?: number; error?: { code?: unknown } | null } | null;
  const code = response?.error && typeof response.error === 'object' && typeof response.error.code === 'string' ? response.error.code : null;
  return { status: response?.status ?? 0, code };
}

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
  host: { class: 'ml-rows', '[class.is-picking]': 'select.on()', '[class.can-pick]': "store.can('bulk')" },
  template: `
    <div class="ml-under" #under inert>
      @if (swiped(); as s) {
        <span class="ml-under__end" [class.is-handled]="s.archived">
          <button class="ml-under__btn" type="button" (click)="underDone()">
            <svg class="mi" focusable="false"><use [attr.href]="s.archived ? '#mi-restore' : '#mi-check'" /></svg>{{ s.archived ? 'Heropenen' : 'Afhandelen' }}
          </button>
        </span>
        <span class="ml-under__start">
          <button class="ml-under__btn ml-under__btn--read" type="button" (click)="underRead()">
            <svg class="mi" focusable="false"><use href="#mi-mail" /></svg>{{ s.unread ? 'Gelezen' : 'Ongelezen' }}</button>
          <button class="ml-under__btn ml-under__btn--more" type="button" (click)="underMore()">
            <svg class="mi" focusable="false"><use href="#mi-more" /></svg>Meer</button>
        </span>
      }
    </div>
    @for (v of views(); track v.key) {
      <div class="ml-row-wrap">
      @if (place().desktop.active() && select.on() && store.can('bulk')) {
        <label class="ml-checkbox" [title]="'Selecteer ' + v.name">
          <input type="checkbox" [attr.aria-label]="v.name + ' selecteren'" [checked]="select.has(v.key)"
                 [disabled]="!select.has(v.key) && select.count() >= limit" (click)="check(v.key,$event)" />
        </label>
      }
      <a class="ml-row" [attr.href]="v.href" [attr.data-row]="v.key" [attr.data-turn-anchor]="v.key" [attr.data-open]="v.key" [attr.data-m]="v.href.split('&m=')[1] || null" [class.is-unread]="v.unread > 0" [class.is-current]="v.current" [class.is-before]="v.beforeCurrent" [class.is-notice]="v.notice"
         [class.is-picked]="select.on() && select.has(v.key)" [attr.aria-current]="v.current ? 'true' : null" [attr.aria-label]="select.on() ? (select.has(v.key) ? 'Geselecteerd, ' : 'Niet geselecteerd, ') + v.label : v.label">
        <span class="ml-mark" [attr.title]="store.can('bulk') ? 'Selecteer ' + v.name : null" [class.is-plain]="v.plain" [class.is-square]="v.square" [style.--em-hue]="v.hue">@if (v.glyph) {<svg class="mi" focusable="false"><use [attr.href]="'#mi-' + v.glyph" /></svg>} @else {{{ v.initials }}}</span>
        <span class="ml-top"><span class="ml-name">{{ v.name }}</span>@if (v.handled; as mark) {
          <span class="ml-handled" [title]="mark.description" aria-hidden="true"><svg class="mi"><use href="#mi-check" /></svg><span>{{ mark.word }}</span></span>
        } @else if (v.badge; as tag) {@if (tag.key !== place().category()) {<span class="ml-tag" [attr.data-tag]="tag.key">{{ tag.label }}</span>}}<span class="ml-time" [attr.data-tone]="v.timeTone || null">{{ v.time }}</span></span>
        <span class="ml-bot">
          @if (v.subject) {
            <span class="ml-prev ml-prev--notice"><span class="ml-subj">{{ v.subject }}</span><span class="ml-words">{{ v.preview }}</span></span>
          } @else {
            <span class="ml-copy">
            @if (v.topic) { <span class="ml-topic">{{ v.topic }}</span> }
            <span class="ml-prev">@switch (v.lead) {
              @case ('cc') {<b class="ml-cc">Cc</b>}
              @case ('tick') {<svg class="mi ml-lead" focusable="false"><use href="#mi-tick" /></svg>}
              @case ('clip') {<svg class="mi ml-lead" focusable="false"><use href="#mi-clip" /></svg>}
              @case ('clock') {<svg class="mi ml-lead" focusable="false"><use href="#mi-clock" /></svg>}
              @case ('failed') {<svg class="mi ml-lead ml-lead--bad" focusable="false"><use href="#mi-alert" /></svg>}
              @case ('amber') {<svg class="mi ml-lead ml-lead--amber" focusable="false"><use href="#mi-warn" /></svg>}
              @case ('draft') {<b class="ml-draft">Concept:&#32;</b>}
            }{{ v.preview }}</span></span>
          }
          @if (v.pinned) {
            <span class="ml-side ml-pin" title="Vastgemaakt"><svg class="mi" focusable="false"><use href="#mi-pin" /></svg></span>
          }
          @if (v.countText) {
            <span class="mu-count ml-side" [class.is-pop]="v.pop">{{ v.countText }}</span>
          } @else if (v.reminder) {
            <span class="ml-side ml-remind"><svg class="mi" focusable="false"><use href="#mi-clock" /></svg>{{ v.reminder }}</span>
          }
        </span>
      </a>
      </div>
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
  readonly limit = BULK_MOST;

  check(key: ChatKey, event: MouseEvent): void {
    if (!this.select.on()) this.select.start();
    if (event.shiftKey) this.select.range(key,this.views().map(view => view.key));
    else this.select.toggle(key);
  }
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
  /** ux3 (point D): the selection (InboxPage's); its rows toggle instead of opening. */
  readonly select = inject(ChatSelect);
  readonly store = inject(MailStore);
  /** A finger resting on a row (touch, capability bulk): after the long press the selection starts with that row. */
  private hold: { x: number; y: number; key: ChatKey; timer: ReturnType<typeof setTimeout> } | null = null;
  /** A long press just started the selection: the click and the context menu that follow it are not the row's. */
  private held = 0;

  /** The row whose actions the underlay shows (a swipe started on it). */
  readonly swiped = signal<{ key: ChatKey; archived: boolean; unread: boolean; seen: ChatRow['lastInboundAt'] } | null>(null);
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
      box.addEventListener('click', this.onPick);
      box.addEventListener('pointerup', this.onHoldEnd, { passive: true });
      this.swipe = new ListSwipe(box, this.under().nativeElement, {
        rowOf: (target) => {
          /* While choosing a row does not slide, nor does a row drawn from the encrypted copy. */
          if (this.select.on() || this.place().fromCopy()) return null;
          const row = target instanceof Element ? target.closest<HTMLElement>('a.ml-row[data-row]') : null;
          return row && box.contains(row) ? row : null;
        },
        guarded: () => this.layout.panes() === 1,
        started: (row) => {
          const found = this.rowOf(row);
          this.swiped.set(found ? { key: found.key, archived: found.archived, unread: found.unread > 0, seen: found.lastInboundAt } : null);
        },
        commit: (row) => {
          const found = this.rowOf(row);
          if (!found) return;
          this.applySwipe(found);
        },
        // A short swipe exposes real buttons to VoiceOver and keyboard users.
        opened: row => { this.under().nativeElement.inert = row === null; },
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
      this.box.removeEventListener('click', this.onPick);
      this.box.removeEventListener('pointerup', this.onHoldEnd);
      this.onHoldEnd();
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
    if (event.pointerType !== 'mouse' || !this.layout.pointer()) return;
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
    if (event.pointerType === 'mouse') {
      this.onHoldEnd();
      this.unhover();
    }
  };

  /**
   * A row pressed: its chat is read in now (4.13), so the chat that opens on the click finds it on its way. A mouse
   * reads at once (the hover's own read is not needed any more); a finger only once it rests (a scroll starts on a
   * row too), which still gains most of the time a tap takes.
   */
  private readonly onDown = (event: PointerEvent): void => {
    clearTimeout(this.prefetchTimer);
    this.onPressEnd();
    this.onHoldEnd();
    /* a new touch: what a long press before it swallowed is over */
    this.held = 0;
    if (!event.isPrimary || event.button > 0) return;
    if ((event.pointerType !== 'mouse' || this.layout.duo()) && this.store.can('bulk') && !this.place().fromCopy()) {
      const key = this.rowOf((event.target as Element).closest<HTMLElement>('a.ml-row[data-row]'))?.key;
      if (key) this.hold = { x: event.clientX, y: event.clientY, key, timer: setTimeout(() => this.held$(key), ROW_LONG_PRESS_MS) };
    }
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
    const hold = this.hold;
    if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > ROW_LONG_PRESS_SLOP_PX) this.onHoldEnd();
    const press = this.press;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRESS_SLOP_PX) this.onPressEnd();
  };

  private readonly onPressEnd = (): void => {
    clearTimeout(this.press?.timer);
    this.press = null;
    this.onHoldEnd();
  };

  /* ------------------------------------------------------------ ux3 (point D): choosing rows */

  private readonly onHoldEnd = (): void => {
    clearTimeout(this.hold?.timer);
    this.hold = null;
  };

  /** The long press: the selection starts with the row (or the row joins it), felt in the app. */
  private held$(key: ChatKey): void {
    this.hold = null;
    this.swipe?.close();
    this.previousPress = null;
    this.held = performance.now();
    if (this.select.on()) {
      if (!this.select.has(key)) this.select.toggle(key);
    } else this.select.start(key);
    if (this.layout.hosted) this.bridge.haptic('light');
  }

  /** A long press just happened: what follows it in the same touch (its click, the browser's context menu) is swallowed. */
  private justHeld(): boolean {
    return this.held > 0 && performance.now() - this.held < 1500;
  }

  /**
   * A click on a row while choosing toggles it (Shift: the range from the last one); with a pointer, a click on the
   * avatar's ring or a Shift-click starts the selection. Prevented here, the list's own click (open the chat) leaves it.
   */
  private previousPress: { key:string; at:number } | null = null;

  private readonly onPick = (event: MouseEvent): void => {
    const row = (event.target as Element).closest<HTMLElement>('a.ml-row[data-row]');
    const key = this.rowOf(row)?.key;
    if (!key) return;
    if (this.justHeld()) {
      event.preventDefault();
      this.held = 0;
      return;
    }
    const picking = this.select.on();
    const ring = this.layout.pointer() && !!(event.target as Element).closest('.ml-mark') && this.store.can('bulk');
    const shift = event.shiftKey && this.layout.pointer() && this.store.can('bulk');
    if (!picking && !ring && !shift) {
      // A single press still opens immediately. Mobile Safari can report
      // detail=1 on both taps, so use the row key and elapsed time as well.
      if ((this.layout.landscapeRail() || this.layout.deskControls()) &&
          event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && event.detail > 0) {
        const now = performance.now();
        if (this.previousPress?.key === key && now - this.previousPress.at <= 430 && this.place().chatKey() === key) {
          this.previousPress = null;
          event.preventDefault();
          this.layout.readingMode.set(true);
        } else this.previousPress = {key,at:now};
      }
      return;
    }
    if (!picking && this.place().fromCopy()) return;
    this.previousPress = null;
    event.preventDefault();
    if (!picking) {
      this.select.start(shift && !ring ? this.place().chatKey() : null);
      if (shift && !ring && this.place().chatKey()) this.select.range(key, this.views().map((view) => view.key));
      else this.select.toggle(key);
      return;
    }
    if (shift) this.select.range(key, this.views().map((view) => view.key));
    else this.select.toggle(key);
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
    const bounds = row.getBoundingClientRect();
    const compact = this.layout.deskControls() && this.layout.compactRows();
    // In a two-line list the overlay must stop before the next sender. In
    // preview mode put the actions alongside the first line of the snippet.
    const inset = compact ? 1 : row.querySelector<HTMLElement>('.ml-bot')?.offsetTop ?? 0;
    group.style.top = `${bounds.top - this.box.getBoundingClientRect().top + inset}px`;
    group.style.height = `${Math.max(28, bounds.height - inset - 1)}px`;
    group.classList.add('is-on');
    group.classList.toggle('is-current', row.classList.contains('is-current'));
    const archived = !!found?.archived;
    group.classList.toggle('is-archived', archived);
    const done = group.querySelector<HTMLElement>('[data-act="done"]');
    const name = found?.name ?? '';
    done?.setAttribute('title', archived ? 'Heropenen' : 'Afgehandeld');
    done?.setAttribute('aria-label', `${archived ? 'Heropenen' : 'Afgehandeld'}: ${name}`);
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
    if (this.justHeld() || (this.select.on() && !this.layout.pointer())) {
      event.preventDefault();
      return;
    }
    const element = (event.target as Element).closest<HTMLElement>('a.ml-row[data-row]');
    const row = this.rowOf(element);
    if (!row) return;
    void this.place().openRowMenu(event, row);
  };

  /* ------------------------------------------------------------ the underlay's buttons (a row standing open, 6.7) */

  private openRow(): ChatRow | null {
    return this.rowOf(this.swipe?.open ?? null);
  }

  private applySwipe(row: ChatRow): void {
    const start = this.swiped();
    // Never reverse a colleague's action or include mail that arrived mid-gesture.
    if (!start || row.key !== start.key || start.archived !== row.archived ||
        start.seen !== row.lastInboundAt || this.select.on() || this.place().fromCopy()) return;
    if (this.layout.hosted) this.bridge.haptic('light');
    void this.place().archiveRow(row, !row.archived);
  }

  underDone(): void {
    const row = this.openRow();
    this.swipe?.close();
    if (row) this.applySwipe(row);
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
  host: {
    '[class.ml-reading]': 'duoChat() !== null',
    '[class.ml-duo]': 'layout.duo()',
    '[class.ml-lookup]': 'lookup()',
    '[attr.role]': "lookup() ? 'dialog' : null",
    '[attr.aria-modal]': "lookup() ? 'true' : null",
    '[attr.aria-label]': "lookup() ? 'Zoeken in Mail' : null",
    '(keydown)': 'lookupKey($event)',
  },
  imports: [HybridActions, NgTemplateOutlet, RouterLink, LoadError, MailIcon, ChatRows, BillRows, SearchPanel],
  templateUrl: './chat-list.html',
  styleUrls: ['./list.scss', './lookup.scss'],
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
  private readonly changes = inject(ChangeDetectorRef);
  private readonly rowsView = viewChild(ChatRows);
  private readonly billsView = viewChild(BillRows);

  scrollFilters(direction: number): void {
    const row = this.chipRow()?.nativeElement;
    if (row) row.scrollBy({ left: direction * Math.max(100, row.clientWidth - 80),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  focusFilter(event: KeyboardEvent): void {
    if (!this.desktop.active() || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const row = this.chipRow()?.nativeElement;
    if (!row || !(event.target instanceof HTMLElement)) return;
    const chips = Array.from(row.querySelectorAll<HTMLElement>('.mu-chip'));
    const index = chips.indexOf(event.target);
    if (index < 0) return;
    const next = event.key === 'ArrowRight' ? chips[index + 1] : event.key === 'ArrowLeft' ? chips[index - 1]
      : event.key === 'Home' ? chips[0] : event.key === 'End' ? chips.at(-1) : null;
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus({ preventScroll: true });
    revealPressed(row, next);
  }

  /* ------------------------------------------------------------ ux3 (point D): choosing chats, Verwijderen, Spam */

  readonly select = inject(ChatSelect);
  private readonly bulkApi = inject(MailBulkApi);
  private readonly mailOverlay = inject(MailOverlay);
  private readonly undo = inject(MailUndo);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly inboxTools = viewChild<TemplateRef<unknown>>('inboxTools');
  private readonly noticeTools = viewChild<TemplateRef<unknown>>('noticeTools');
  private readonly bulkSheet = viewChild.required<TemplateRef<unknown>>('bulkSheet');
  /** What the confirm sheet says (the dryRun's counts) and whether it can go. */
  readonly hideFuture = signal(false);
  readonly bulkAsk = signal<{ owner:string; sender:string|null; action: BulkAction; text: string; left: string | null; go: boolean; mails:number; threads:number; keys: ChatKey[]; blocked: ChatKey[] } | null>(null);
  readonly bulkBusy = signal(false);
  bulkRef: MailSheetRef | null = null;
  /** "3 geselecteerd", "Selecteer chats" with none. */
  readonly pickWords = computed(() => {
    const n = this.select.count();
    return this.desktop.active() ? (n ? `${n} gekozen` : 'Kies chats') : n ? `${n} geselecteerd` : 'Selecteer chats';
  });
  readonly allPicked = computed(() => {
    const keys = this.select.keys();
    const shown = this.shownRows();
    return shown.length > 0 && shown.slice(0, 200).every((view) => keys.has(view.key));
  });

  async readSelection(event: Event): Promise<void> {
    if (!this.select.count() || this.bulkBusy() || !this.store.can('bulk')) return;
    const rows = this.place().results().filter(row => this.select.has(row.key));
    if (!rows.length) return;
    const choice = await this.mailOverlay.menu({title:rows.length + (rows.length === 1 ? ' chat voor het team' : ' chats voor het team'),
      anchor:event.currentTarget as Element,items:[
        {id:'read', label:'Als gelezen markeren',iconName:'check'},
        {id:'unread',label:'Als ongelezen markeren',iconName:'mail'},
      ]});
    if (choice !== 'read' && choice !== 'unread') return;
    if (rows.length !== this.select.count() || rows.some(row => !this.select.has(row.key))) return;
    this.bulkBusy.set(true);
    try { await this.place().readMany(rows,choice === 'read'); }
    finally { this.bulkBusy.set(false); }
  }

  pickAll(): void {
    this.select.all(this.shownRows().map((view) => view.key));
  }

  /**
   * Verwijderen / Spam: first a dryRun (what it would move), then the sheet that says so, then the run (bulkGo). A chat
   * the server cannot do now (a mail of it still on its way) is named and stays chosen.
   */
  async bulk(action: BulkAction, single?: ChatKey): Promise<void> {
    const owner = this.auth.user()?.username;
    if (!owner || !this.store.can('bulk')) return;
    const keys = single ? [single] : [...this.select.keys()];
    if (!keys.length || this.bulkBusy() || (!single && this.place().fromCopy())) return;
    if (!single && keys.some(key => !this.shownRows().some(row => row.key === key))) {
      this.select.done();
      this.ui.toast('De lijst is veranderd. Selecteer de gesprekken opnieuw.');
      return;
    }
    this.bulkBusy.set(true);
    let dry: BulkAnswer;
    try {
      dry = await this.bulkApi.run(keys, action, true);
    } catch (failure: unknown) {
      this.bulkBusy.set(false);
      this.refused(failure, 'Dat lukte nu niet. Probeer het opnieuw.');
      return;
    }
    this.bulkBusy.set(false);
    if (owner !== this.auth.user()?.username) return;
    const blocked = new Set(dry.failed.map((entry) => entry.chatKey));
    const go = keys.filter((key) => !blocked.has(key));
    const chats = go.length;
    const mails = dry.mails;
    const what = `${dry.threads} ${dry.threads === 1 ? "mailwisseling" : "mailwisselingen"} · ${mails} ${mails === 1 ? 'mail' : 'mails'} van ${chats} ${chats === 1 ? 'chat' : 'chats'}`;
    const text = !chats ? 'Hier kan nu niets mee.'
      : action === 'SPAM' ? `${what} naar spam in Gmail. Dit geldt voor de volledige mailwisselingen in de gedeelde mailbox.`
      : `${what} naar de prullenbak van Gmail. Je kan dit 30 dagen terughalen in Gmail.`;
    // Hide is a personal preference, separate from a shared Gmail move. Always opt in per review.
    const place = this.place();
    const target = action === 'SPAM' && keys.length === 1 && go.length === 1 ? keys[0] : null;
    const row = target ? (place.chatKey() === target ? place.chatView()?.row() ?? place.openRow() : place.rows().find(r => r.key === target)) : null;
    const email = row?.key === target ? row?.counterpartEmail?.trim().toLowerCase() : null;
    const sender = email?.includes('@') && !place.hidden.addresses().has(email) ? email : null;
    this.hideFuture.set(false);
    this.bulkAsk.set({ owner, sender, action, text, left: dry.failed.length ? failedWords(dry.failed) : null, go: chats > 0 && chats === dry.chats && dry.mails > 0 && dry.threads > 0, mails:dry.mails, threads:dry.threads, keys: go, blocked: [...blocked] });
    const ref = this.mailOverlay.sheet(this.bulkSheet(), { mode: this.desktop.active() ? 'dialog' : 'half', title: action === 'SPAM' ? 'Als spam markeren' : 'Verwijderen', width: 400 });
    this.bulkRef = ref;
    void ref.closed.then(() => {
      if (this.bulkRef === ref) this.bulkRef = null;
    });
  }

  /** The sheet's Naar prullenbak / Naar spam: the run; the rows go, the undo bar comes, what failed stays chosen. */
  async bulkGo(): Promise<void> {
    const ask = this.bulkAsk();
    this.bulkRef?.close();
    if (!ask?.go || this.bulkBusy() || ask.owner !== this.auth.user()?.username) return;
    const sender = this.hideFuture() ? ask.sender : null;
    this.bulkBusy.set(true);
    let answer: BulkAnswer;
    try {
      // A shared mailbox can receive replies while the confirmation sheet is open.
      const current = await this.bulkApi.run(ask.keys, ask.action, true);
      if (ask.owner !== this.auth.user()?.username || current.failed.length || current.chats !== ask.keys.length || current.mails !== ask.mails || current.threads !== ask.threads) {
        this.bulkBusy.set(false);
        this.ui.toast('De inhoud is veranderd. Controleer de selectie opnieuw. Er is niets verplaatst.', 'err');
        return;
      }
      answer = await this.bulkApi.run(ask.keys, ask.action);
    } catch (failure: unknown) {
      this.bulkBusy.set(false);
      this.refused(failure, ask.action === 'SPAM' ? 'Als spam markeren is niet gelukt.' : 'Verwijderen is niet gelukt.');
      return;
    }
    this.bulkBusy.set(false);
    if (ask.owner !== this.auth.user()?.username) return;
    const failed = new Set(answer.failed.map((entry) => entry.chatKey));
    const gone = new Set(ask.keys.filter((key) => !failed.has(key)));
    const place = this.place();
    /* The rows go now; a chat with a mail newer than the last sync comes back with the server's next read (not fought). */
    place.dropRows(gone);
    /* What the server left alone (named in the sheet already, or by this run) stays chosen. */
    const keep = [...ask.blocked.filter((key) => !gone.has(key)), ...failed];
    if (keep.length && this.select.on()) this.select.keep(keep);
    else this.select.done();
    if (failed.size) this.ui.toast(failedWords(answer.failed), 'err');
    if (!gone.size) return;
    const n = gone.size;
    let hiddenHere = false;
    if (sender && answer.done === 1 && !failed.size && !place.hidden.addresses().has(sender)) {
      hiddenHere = await place.hidden.change(sender,true);
      if (ask.owner !== this.auth.user()?.username) return;
      if (!hiddenHere) this.ui.toast('Naar spam verplaatst. De afzender kon niet worden verborgen.','err');
    }
    const token = answer.undoToken;
    this.undo.show({
      text: hiddenHere ? 'Naar spam verplaatst en afzender verborgen' : `${n} ${n === 1 ? 'chat' : 'chats'} ${ask.action === 'SPAM' ? 'naar spam' : 'verwijderd'}`,
      ms: 8000,
      undo: async () => {
        if (!token || ask.owner !== this.auth.user()?.username) return;
        try {
          const restored = await this.bulkApi.undo(token);
          if (ask.owner !== this.auth.user()?.username) return;
          if (restored.failed.length) this.ui.toast(failedWords(restored.failed),'err');
          if (sender && hiddenHere && restored.done === 1 && !restored.failed.length && !await place.hidden.change(sender,false)) {
            this.ui.toast('Mail teruggezet. Kies Tonen bij Verborgen afzenders in Categorieën.','err');
          }
        } catch (failure: unknown) {
          const expired = refusal(failure).status === 410;
          this.ui.toast(expired ? 'Ongedaan maken kan niet meer. Terughalen kan nog in Gmail.' : messageOf(failure, 'Ongedaan maken is niet gelukt.'), 'err');
        }
        void place.reload(true);
        void this.store.poll();
      },
    });
  }

  /** A refused call: Google refused the mailbox (409 RECONNECT, nothing moved) has its way to Instellingen. */
  private refused(failure: unknown, fallback: string): void {
    if (refusal(failure).code === 'RECONNECT') {
      this.ui.toast(messageOf(failure, 'Google weigerde: koppel Gmail opnieuw.'), 'err', {
        label: 'Mailbox koppelen', run: () => void this.router.navigate(['/mail/instellingen']),
      });
      return;
    }
    this.ui.toast(messageOf(failure, fallback), 'err');
  }

  /** The touch list's large title has scrolled under the button row: that row shows the title, on glass. */
  readonly collapsed = signal(false);
  /** Keep the existing scroller, previews, filters and active result across rotations. */
  readonly searchOpen = signal(false);
  readonly lookup = computed(() => this.searchOpen() && !this.layout.hosted);
  private readonly finderButton = viewChild<ElementRef<HTMLButtonElement>>('finderButton');
  private readonly lookupRoot = inject<ElementRef<HTMLElement>>(ElementRef);
  private previousLookup: { text:string; notices:boolean } | undefined;
  private beforeSearch = 0;
  private beforeAnchor: ListAnchor | null = null;
  private restoreFrame = 0;
  private restoreScroll: number | null = null;
  readonly persistentSearch = computed(() => !this.layout.hosted && !this.desktop.active() && this.layout.state() !== 'compact');

  scrollToStart(): void {
    this.scroller()?.nativeElement.scrollTo({ top:0 });
  }
  /** compact (the folded Duo held sideways, a phone held sideways): no large title, one preview line, chips behind "…". */
  readonly compact = computed(() => this.layout.state() === 'compact');
  /** Only a selected chat narrows the Duo list. Keep the same rows, filters and search field mounted. */
  readonly duoChat = computed(() => this.layout.state() === 'duo-side' ? this.place().chatKey() : null);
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
    const cat = place.chosen();
    if (cat) params.set('cat', CATEGORY_WORDS[cat]);
    const query = params.toString();
    return `/mail?${query ? `${query}&` : ''}`;
  });
  private readonly env = computed<ListEnv>(() => {
    const stamp = this.stamp();
    const place = this.place();
    const clean = this.store.can('clean');
    const notices = place.automatic();
    const me = this.me();
    const signatures = this.signatures();
    return {
      stamp: `${stamp}|${clean ? 1 : 0}|${notices ? 1 : 0}|${me}|${signatures.join('|')}`, nowMs: untracked(() => this.store.now()),
      today: stamp.slice(0, 10), clean, notices, hrefBase: this.hrefBase(), me, signatures,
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
  readonly rowViews = computed(() => this.views.map(this.place().results(), this.env(), this.overlay()), { equal: sameViews });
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
    return this.noticeViews.map(this.place().visibleNotices(), { ...env, notices: true, stamp: `${env.stamp}|n` }, this.overlay());
  }, { equal: sameViews });
  /**
   * Contact matches and individual mail matches have distinct destinations. The server also finds a chat by its subject
   * and its mails ("linde levering"): the names that hold the words stand first, below the others stands the subject.
   */
  readonly lookupPeople = computed(() => {
    const words = this.place().foundWords().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return this.place().results().map(row => {
      const who = [row.name, row.counterpartEmail, row.counterpartName].join(' ').toLocaleLowerCase();
      const missing = words.filter(word => !who.includes(word)).length;
      return { key: row.key, name: row.name, missing, line: (missing ? row.subject : null) || row.counterpartEmail };
    }).sort((a, b) => a.missing - b.missing);
  });
  lookupLink(key:ChatKey): string {
    return this.hrefBase() + 'chat=' + encodeURIComponent(key);
  }

  /** One link per matching message in the finder. */
  readonly hitRows = computed(() => {
    const place = this.place();
    this.stamp();
    /* Van mij / Van hen (the search's chip, or Claude's) narrow the mails found by who sent them. */
    const direction = this.find.direction();
    const hits = direction ? place.visibleHits().filter((hit) => hit.direction === direction) : place.visibleHits();
    return hitViews(hits, place.foundWords(), untracked(() => this.store.now()), place.beside() ? place.chatKey() : null, this.hrefBase(), this.me(),
      this.signatures(),this.lookup());
  });

  /** The Meldingen row's line: the newest sender and subject, else what Meldingen holds. */
  readonly peekLine = computed(() => {
    const peek = this.place().visiblePeek();
    if (!peek) return 'Automatische mail en nieuwsbrieven';
    const subject = (peek.subject ?? '').replace(/\s+/g, ' ').trim();
    return subject ? `${peek.name} · ${subject}` : peek.name;
  });
  readonly peekTime = computed(() => {
    const peek = this.place().visiblePeek();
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
  private anchor: ListAnchor | null = null;
  /** A search may list the same conversation twice, as a chat and as a matching message. */
  private duoOrigin: HTMLElement | null = null;
  /** Two panes opened with a chat (a deep link, a turn): its row is brought into the list's sight once it is there. */
  private revealPending = false;
  private moreObserver: IntersectionObserver | null = null;

  constructor() {
    // A one-pane navigation or an outside shortcut must also release the modal.
    effect(() => {
      if (!this.lookup()) return;
      const place = this.place();
      if ((!place.beside() && place.chatKey()) || this.layout.readingMode() || this.select.on()) {
        untracked(() => this.closeSearch(false));
      }
    });
    // The outer navigation owns the trailing controls on a folded Duo.
    effect(onCleanup => {
      const notices = this.place().automatic();
      const tools = notices ? this.noticeTools() : this.inboxTools();
      if (!tools || this.layout.front() !== 'list' || this.layout.tabs() !== 'show' || this.select.on()) return;
      if (notices ? !this.layout.sideRail() : !this.layout.foldedRail()) return;
      this.layout.inboxActions.set(tools);
      onCleanup(() => this.layout.inboxActions.update(value => value === tools ? null : value));
    });
    const destroyRef = inject(DestroyRef);

    /* ux3 (point D): Esc ends the choosing (an open sheet or menu takes Esc first); so does opening the search on touch. */
    effect((onCleanup) => {
      if (!this.select.on()) return;
      const key = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('app-mail-overlays .mx-menu, app-mail-overlays .mx-sheet')) return;
        this.select.done();
      };
      document.addEventListener('keydown', key);
      onCleanup(() => document.removeEventListener('keydown', key));
    });
    effect(() => {
      if (this.searchOpen()) untracked(() => this.select.done());
    });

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
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.anchor = this.firstInView(list); this.lastTop = list.scrollTop; });
      };
      const cancel = (): void => {
        cancelAnimationFrame(this.restoreFrame);
        this.restoreFrame = 0;
      };
      list.addEventListener('scroll', note, { passive: true });
      list.addEventListener('wheel', cancel, { passive:true });
      list.addEventListener('pointerdown', cancel, { passive:true });
      onCleanup(() => {
        list.removeEventListener('scroll', note);
        list.removeEventListener('wheel', cancel);
        list.removeEventListener('pointerdown', cancel);
        cancel();
        cancelAnimationFrame(frame);
      });
    });
    /* Opening or closing a chat in place changes the rows before it: keep the reader's place. At the end of the list a
       shorter list may clamp scrollTop, so remember the original anchor until the user scrolls or chooses another chat.
       A turn or a fold is core/platform/turn-anchor.ts's (data-turn-anchor on the rows): it waits for the marks. */
    let shown: { layout: string; chat: ChatKey | null } | null = null;
    let opened: { anchor: ListAnchor | null; top: number } | null = null;
    effect(() => {
      const layout = `${this.layout.state()} ${this.desktop.active()}`;
      const chat = this.duoChat();
      const before = shown;
      shown = { layout, chat };
      if (!before || (layout === before.layout && chat === before.chat)) return;
      const anchor = this.anchor;
      const closing = layout === before.layout && !chat ? before.chat : null;
      afterNextRender(() => {
        const list = this.scroller()?.nativeElement;
        if (!list) return;
        if (closing && opened && Math.abs(list.scrollTop - opened.top) < 1) {
          if (opened.anchor) this.keepAnchor(opened.anchor);
          else list.scrollTop = 0;
        } else if (anchor && layout === before.layout && (!chat || !before.chat)) {
          this.keepAnchor(anchor);
        }
        if (chat) this.revealOpenRow();
        if (closing) this.restoreRowFocus(list, closing);
        if (!chat || this.duoOrigin?.dataset['open'] !== chat) this.duoOrigin = null;
        opened = chat && !before.chat && layout === before.layout ? { anchor, top: list.scrollTop } : null;
      }, { injector: this.injector });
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
        const place = this.place();
        if (entries.some((entry) => entry.isIntersecting) && !place.hits().length && (place.billMode() ? place.bills().length : place.results().length)) void place.loadMore();
      }, { root, rootMargin: '240px' });
      this.moreObserver.observe(sentinel);
    });

    /* The chips scroll sideways: the pressed view is brought into sight when the list opens on it or comes back to it,
       and the row fades at its end while there is more (P35). Their figures change their width. */
    afterRenderEffect(() => {
      const row = this.chipRow()?.nativeElement;
      const place = this.place();
      this.duoChat();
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

  /** A fresh list: back to its top; a list from memory: back where it was left, once drawn. */
  toTop(top = 0): void {
    this.scroller()?.nativeElement.scrollTo({ top: 0 });
    /* WebKit lays the long list out a frame later: the place is put back once more then. */
    if (top > 0) afterNextRender(() => {
      const list = this.scroller()?.nativeElement;
      if (!list) return;
      let frames = 30;
      const put = (): void => {
        list.scrollTo({ top });
        if (Math.abs(list.scrollTop - top) <= 2 || --frames <= 0) return;
        this.restoreFrame = requestAnimationFrame(put);
      };
      put();
    }, { injector: this.injector });
  }

  /** Where the list was last scrolled to (noted while it scrolls: it is read when the list goes). */
  private lastTop = 0;
  scrollTop(): number {
    return this.scroller()?.nativeElement.scrollTop || this.lastTop;
  }

  /** The rows are in (a reload answered): a split that started with a chat open shows its row; the sentinel is looked at anew. */
  loaded(): void {
    afterNextRender(() => {
      this.restorePosition();
      if (this.revealPending && this.revealOpenRow()) this.revealPending = false;
      const sentinel = this.more()?.nativeElement;
      if (!sentinel || !this.moreObserver) return;
      this.moreObserver.unobserve(sentinel);
      this.moreObserver.observe(sentinel);
    }, { injector: this.injector });
  }

  /** The list's order changes: the rows in sight slide (FLIP); without rows on screen it simply changes. */
  flip(apply: () => void): void {
    const rows = this.billsView() ?? this.rowsView();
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

  /** WebKit needs the mounted input and focus in the same tap handler. */
  focusSearch(): void {
    this.openSearch();
    this.searchField()?.nativeElement.select();
  }

  openSearch(): void {
    if (this.lookup()) {
      this.searchField()?.nativeElement.focus({preventScroll:true});
      return;
    }
    const place = this.place();
    cancelAnimationFrame(this.restoreFrame);
    const list = this.scroller()?.nativeElement;
    this.beforeSearch = list?.scrollTop ?? 0;
    this.beforeAnchor = list ? this.firstInView(list) : null;
    this.restoreScroll = null;
    if (!this.layout.hosted || place.beside()) this.searchOpen.set(true);
    if (this.lookup() && !place.query() && !this.find.narrowed() &&
        this.previousLookup?.notices === place.automatic() && this.previousLookup.text) {
      place.search(this.previousLookup.text);
    }
    this.changes.detectChanges();
    this.scrollToStart();
    this.searchField()?.nativeElement.focus({preventScroll:true});
  }

  private restorePosition(): void {
    if (this.restoreScroll === null || this.lookup() || this.place().loading()) return;
    const scroller = this.scroller()?.nativeElement;
    if (!scroller) return;
    const anchor = this.beforeAnchor;
    scroller.scrollTop = this.restoreScroll;
    this.restoreScroll = null;
    this.beforeAnchor = null;
    if (!anchor) return;
    // Chromium estimates the heights of content-visibility:auto rows before
    // laying them out. Preserve the actual conversation, including its offset
    // beneath the sticky filters. A new gesture immediately cancels this pass.
    const settle = (remaining: number): void => {
      this.restoreFrame = 0;
      if (!scroller.isConnected || this.lookup()) return;
      this.keepAnchor(anchor);
      if (remaining > 0) this.restoreFrame = requestAnimationFrame(() => settle(remaining - 1));
    };
    this.restoreFrame = requestAnimationFrame(() => settle(2));
  }

  closeSearch(returnFocus = true): void {
    const place = this.place();
    const modal = this.lookup();
    if (modal) {
      this.previousLookup = {text:place.query(),notices:place.automatic()};
      this.restoreScroll = this.beforeSearch;
    }
    this.searchOpen.set(false);
    this.walk(null);
    place.finishSearch();
    if (!modal) return;
    afterNextRender(() => {
      if (!place.loading() && !place.searching()) this.restorePosition();
      if (returnFocus) this.finderButton()?.nativeElement.focus({preventScroll:true});
    },{injector:this.injector});
  }

  lookupKey(event:KeyboardEvent): void {
    if (!this.lookup() || event.defaultPrevented || event.isComposing || this.mailOverlay.anyOpen()) return;
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeSearch();
    } else if (event.key === 'Tab') {
      const nodes = [...this.lookupRoot.nativeElement.querySelectorAll<HTMLElement>(
        'input:not(:disabled),button:not(:disabled),a[href],[tabindex="0"]'
      )].filter(element => element.tabIndex >= 0 && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
      const first = nodes[0], last = nodes.at(-1);
      if (first && last && (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({preventScroll:true});
      }
    }
  }

  /**
   * Keys in the search field: ↓ and ↑ walk every group of the results (rows, In Meldingen, Berichten) while the cursor
   * stays in the field; Enter opens the selected result, Escape closes the search window.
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
      if (this.searchOpen()) this.closeSearch();
      else if (this.place().query()) this.place().search('');
      else (event.target as HTMLElement).blur();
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
    if (event.key === ' ' && this.store.can('bulk') && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const row = (event.target as Element | null)?.closest('[data-row]')?.getAttribute('data-row') as ChatKey | null;
      if (row && this.shownRows().some(view => view.key === row)) {
        event.preventDefault();
        if (event.repeat || this.bulkBusy()) return;
        if (!this.select.on()) this.select.start(row);
        else if (event.shiftKey) this.select.range(row,this.shownRows().map(view => view.key));
        else this.select.toggle(row);
      }
      return;
    }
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
    if (this.layout.state() === 'duo-side') this.duoOrigin = link;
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

  /** What stands over the scroller's foot (same clearance as native focus scrolling). */
  private footRoom(list: HTMLElement): number {
    return parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0;
  }

  /** The open chat's row into the list's sight (two panes); false while the row is not drawn yet. */
  private revealOpenRow(): boolean {
    const key = this.place().chatKey();
    const list = this.scroller()?.nativeElement;
    if (key === null || !list || !this.place().beside()) return false;
    const row = this.openLink(list, key);
    if (!row) return false;
    this.reveal(list, row);
    return true;
  }

  private openLink(list: HTMLElement, key: ChatKey): HTMLElement | null {
    if (this.duoOrigin?.dataset['open'] === key && list.contains(this.duoOrigin)) return this.duoOrigin;
    return list.querySelector<HTMLElement>(`a.ml-row[data-open="${CSS.escape(key)}"]`);
  }

  /** Where rows start to show in the list's scroller: under its top padding (the touch head) and the sticky chip bar. */
  private rowsTop(list: HTMLElement): number {
    return list.getBoundingClientRect().top + (parseFloat(getComputedStyle(list).paddingTop) || 0) + (this.chipRow()?.nativeElement.parentElement?.offsetHeight ?? 0);
  }

  /** The first row wholly in view (its key, and its top against rowsTop); null at the list's top or without rows. */
  private firstInView(list: HTMLElement): ListAnchor | null {
    if (list.scrollTop < 1) return null;
    const items = list.querySelectorAll<HTMLElement>('.ml-rows > .ml-row-wrap > a.ml-row');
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

  /** After a change of layout, put the noted row back where it stood. */
  private keepAnchor(anchor: ListAnchor): void {
    const list = this.scroller()?.nativeElement;
    const item = list?.querySelector<HTMLElement>(`.ml-rows > .ml-row-wrap > a.ml-row[data-row="${CSS.escape(anchor.key)}"]`);
    if (!list || !item) return;
    const shift = item.getBoundingClientRect().top - (this.rowsTop(list) + anchor.offset);
    if (Math.abs(shift) >= 1) list.scrollTop += Math.round(shift);
  }

  /** The chat's close button has gone. Never take focus from an active search, menu or another control. */
  private restoreRowFocus(list: HTMLElement, key: ChatKey): void {
    const row = this.openLink(list, key);
    const doc = list.ownerDocument;
    if (!row || (doc.activeElement !== doc.body && doc.activeElement !== row) || this.mailOverlay.anyOpen()) return;
    this.reveal(list, row);
    row.focus({ preventScroll: true });
  }
}

