import {
  ROW_SWIPE_AXIS_LOCK_PX, ROW_SWIPE_EDGE_GUARD_PX, clampSwipeOffset, swipeGeometry, swipeRelease, type RowSwipeSide,
} from '../../../shared/row-actions';
import { chatSwipe } from './handled';

const { start: START_ACTIONS, end: END_ACTIONS, full: FULL_SWIPE } = chatSwipe;
/** The reference's `move` (240 ms): the spring back, a row settling on its actions. */
const SETTLE_MS = 240;
/** What the list tells the controller, and hears from it. */
export interface ListSwipeHost {
  /** The row a press went down on (a chat row that swipes), or null. */
  rowOf(target: EventTarget | null): HTMLElement | null;
  /** One pane: a press within 24 px of the screen's left edge belongs to the system's back gesture. */
  guarded(): boolean;
  /** A drag took a row: the shared underlay shows that row's actions. */
  started(row: HTMLElement): void;
  /** A full right-to-left swipe runs the revealed check, once on release. */
  commit(row: HTMLElement): void;
  /** The row that stands open on its actions changed (null: none). */
  opened(row: HTMLElement | null): void;
}

/**
 * The chat list's one swipe controller (round 9, web-architecture 6.7): delegated on the rows' box with plain pointer
 * listeners (never template listeners: in this zoneless app those would check the list on every move). It moves the
 * touched row and lays the one shared underlay behind it; geometry and release come from the pure helpers of
 * shared/row-actions.ts (the 24 px edge guard, the 10 px axis lock, the same numbers as the kit's rows), so the feel is
 * today's. Touch and pen only: a mouse has the hover group and the right-click menu. One row open at a time; a tap
 * elsewhere, Esc or a scroll closes it.
 */
export class ListSwipe {
  private pointer: number | null = null;
  private row: HTMLElement | null = null;
  private startX = 0;
  private startY = 0;
  private rest = 0;
  private locked = false;
  /** The row standing open on its actions, and on which side. */
  private openRow: HTMLElement | null = null;
  private openSide: RowSwipeSide | null = null;
  // WebKit can deliver the synthetic mouse click well after a swipe has
  // settled. Consume that click until the next real press, without a timer.
  private swallowClick = false;
  private following = false;
  private documentHeard = false;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private settlingRow: HTMLElement | null = null;

  constructor(private readonly box: HTMLElement, private readonly under: HTMLElement, private readonly host: ListSwipeHost) {
    box.addEventListener('pointerdown', this.onDown, { passive: true });
    box.addEventListener('click', this.onClick, true);
  }

  destroy(): void {
    clearTimeout(this.settleTimer);
    this.box.removeEventListener('pointerdown', this.onDown);
    this.box.removeEventListener('click', this.onClick, true);
    this.unfollow();
    this.unhearDocument();
  }

  /** Back to rest (a button of the underlay ran, the list changed). */
  close(animate = true): void {
    const row = this.openRow ?? this.row;
    this.pointer = null;
    this.locked = false;
    this.unfollow();
    this.unhearDocument();
    this.openRow = null;
    this.openSide = null;
    if (row) {
      row.classList.remove('is-swiping');
      this.paint(row, 0, animate);
    } else {
      this.hideUnder();
    }
    this.row = null;
    this.host.opened(null);
  }

  /** The row that stands open on its actions (its underlay buttons act on it). */
  get open(): HTMLElement | null {
    return this.openRow;
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (!event.isPrimary || event.button !== 0 || this.pointer !== null) return;
    this.swallowClick = false;
    const target = event.target as Node;
    if (this.under.contains(target)) return;
    if (this.openRow && (!this.openRow.contains(target) || event.pointerType === 'mouse')) {
      this.swallowClick = true;
      this.close();
    }
    if (event.pointerType === 'mouse') return;
    const row = this.host.rowOf(target);
    if (!row) return;
    if (this.host.guarded() && event.clientX < ROW_SWIPE_EDGE_GUARD_PX) return;
    this.pointer = event.pointerId;
    this.row = row;
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.rest = this.openRow === row ? this.restOf(this.openSide) : 0;
    this.locked = false;
    this.follow();
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer || !this.row) return;
    const dx = event.clientX - this.startX;
    const dy = event.clientY - this.startY;
    if (!this.locked) {
      if (Math.hypot(dx, dy) < ROW_SWIPE_AXIS_LOCK_PX) return;
      /* Mostly vertical: a scroll, not a swipe. */
      if (Math.abs(dy) > Math.abs(dx)) {
        this.pointer = null;
        this.unfollow();
        return;
      }
      this.locked = true;
      try { this.box.setPointerCapture(event.pointerId); } catch { /* the pointer went already */ }
      this.row.classList.add('is-swiping');
      this.host.started(this.row);
    }
    this.paint(this.row, clampSwipeOffset(this.rest + dx, START_ACTIONS, END_ACTIONS), false);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) return;
    const row = this.row;
    this.pointer = null;
    this.unfollow();
    if (!row) return;
    if (!this.locked) {
      /* A tap on a row that stands open closes it and does nothing else. */
      if (this.openRow) {
        this.swallowClick = true;
        this.close();
      }
      this.row = null;
      return;
    }
    this.locked = false;
    this.swallowClick = true;
    // A quick flick may finish a frame beyond the last pointermove.
    const end = clampSwipeOffset(this.rest + event.clientX - this.startX, START_ACTIONS, END_ACTIONS);
    const decision = swipeRelease(end, START_ACTIONS, END_ACTIONS, FULL_SWIPE);
    if (decision.action === 'commit' && decision.side === FULL_SWIPE) {
      this.close();
      this.host.commit(row);
    } else if (decision.action === 'reveal' && decision.side) {
      this.openRow = row;
      this.openSide = decision.side;
      this.paint(row, this.restOf(decision.side), true);
      this.hearDocument();
      this.host.opened(row);
    } else {
      this.close();
    }
  };

  private readonly onCancel = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer) return;
    const row = this.row;
    this.pointer = null;
    this.unfollow();
    if (row && this.locked) this.paint(row, this.rest, true);
    this.locked = false;
  };

  private restOf(side: RowSwipeSide | null): number {
    if (side === 'start') return swipeGeometry(START_ACTIONS).rest;
    if (side === 'end') return -swipeGeometry(END_ACTIONS).rest;
    return 0;
  }

  /**
   * Moves a row and the underlay behind it. While a finger drags, both follow it at once; a release lets both settle
   * together in the reference's `move` (.is-settling), and at 0 they rest without a transform.
   */
  private paint(row: HTMLElement, offset: number, animate: boolean): void {
    clearTimeout(this.settleTimer);
    // A quick swipe on the next row may interrupt the return animation.
    if (this.settlingRow && this.settlingRow !== row) {
      this.settlingRow.classList.remove('is-settling', 'is-swiping');
      this.settlingRow.style.removeProperty('transform');
    }
    this.settlingRow = animate ? row : null;
    const under = this.under;
    row.classList.toggle('is-settling', animate);
    under.classList.toggle('is-settling', animate);
    if (offset === 0 && !animate) {
      row.style.removeProperty('transform');
      row.classList.remove('is-swiping');
      this.hideUnder();
      return;
    }
    row.style.transform = `translateX(${offset}px)`;
    if (!under.classList.contains('is-on') || under.dataset['key'] !== row.dataset['row']) {
      under.style.top = `${row.offsetTop}px`;
      under.style.height = `${row.offsetHeight}px`;
      under.dataset['key'] = row.dataset['row'] ?? '';
    }
    under.style.setProperty('--ml-x', `${Math.abs(offset)}px`);
    if (offset !== 0) under.dataset['side'] = offset > 0 ? 'start' : 'end';
    if (offset <= -swipeGeometry(END_ACTIONS).commit) under.dataset['armed'] = FULL_SWIPE;
    else delete under.dataset['armed'];
    under.classList.add('is-on');
    if (animate) {
      this.settleTimer = setTimeout(() => {
        this.settlingRow = null;
        row.classList.remove('is-settling');
        under.classList.remove('is-settling');
        if (offset === 0) {
          row.style.removeProperty('transform');
          row.classList.remove('is-swiping');
          this.hideUnder();
        }
      }, SETTLE_MS + 20);
    }
  }

  private hideUnder(): void {
    this.under.classList.remove('is-on', 'is-settling');
    delete this.under.dataset['armed'];
    delete this.under.dataset['key'];
  }

  private readonly onClick = (event: MouseEvent): void => {
    if (!this.swallowClick || event.detail === 0 || this.under.contains(event.target as Node)) return;
    this.swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  /** A press anywhere else closes the open row; on another row of the list that press does nothing more (as on iOS). */
  private readonly onOutside = (event: PointerEvent): void => {
    if (!this.box.contains(event.target as Node)) this.close();
  };

  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.close();
  };

  private readonly onScroll = (): void => this.close();

  private follow(): void {
    if (this.following) return;
    this.following = true;
    this.box.addEventListener('pointermove', this.onMove, { passive: true });
    this.box.addEventListener('pointerup', this.onUp, { passive: true });
    this.box.addEventListener('pointercancel', this.onCancel, { passive: true });
  }

  private unfollow(): void {
    if (!this.following) return;
    this.following = false;
    this.box.removeEventListener('pointermove', this.onMove);
    this.box.removeEventListener('pointerup', this.onUp);
    this.box.removeEventListener('pointercancel', this.onCancel);
  }

  private hearDocument(): void {
    if (this.documentHeard) return;
    this.documentHeard = true;
    document.addEventListener('pointerdown', this.onOutside, true);
    document.addEventListener('keydown', this.onEscape);
    this.box.closest('.ml-scroll')?.addEventListener('scroll', this.onScroll, { passive: true });
  }

  private unhearDocument(): void {
    if (!this.documentHeard) return;
    this.documentHeard = false;
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('keydown', this.onEscape);
    this.box.closest('.ml-scroll')?.removeEventListener('scroll', this.onScroll);
  }
}
