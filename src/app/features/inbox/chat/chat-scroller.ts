/*
 * The one scroller of a chat (round 9, web-architecture 4.5). No Angular in here; nothing in it triggers change
 * detection.
 *
 * The box (.mt-scroll) is a reversed flex box with one child, the thread: it starts at its bottom and measures scrolling
 * from there, so with no script a chat opens at its newest mail, a short chat stands at the foot, and nothing that
 * grows while the reader is at the bottom (a late body, a new mail, a taller writing row, a keyboard, a turn) can push
 * the newest mail out of sight. Growth above the reader (an older page, a body further up) does not move the view.
 *
 * One ResizeObserver is the only script that moves the view by itself. Its targets: the writing row (its height goes
 * to --mc-h on the chat pane), the thread, the pane (for the box, which fills it) and the header. The rule: at the
 * bottom, do nothing; scrolled up, when the thread's size changed or the layout changed (a new width of the box, a new
 * header), put the first item in sight back where it stood under the header's line, through every round in which that
 * change arrives. A change of the box's height or of the row alone is not compensated: the conversation rides up with
 * the row and the keyboard, as in WhatsApp. `hold(element)` makes the next change of the thread keep that element
 * instead, pinned or not ("Lees meer", a translation that flips).
 *
 * Positions are read with getBoundingClientRect and moved with scrollBy; no code computes with scrollTop (its sign
 * differs between engines in a reversed box). The one absolute position used is the box's start, scrollTo({ top: 0 }),
 * which is the bottom in both engines. The records are taken again right after every programmatic scroll: a resize can
 * be delivered before the scroll event, and a stale record would then undo the scroll.
 */

/** What the chat hears, only when one of them changed. */
export interface ScrollerState {
  /** The thread's end is within 48 px of the writing row. */
  pinned: boolean;
  /** The reader is more than one box height above the end (the jump button shows). */
  far: boolean;
}

export interface ScrollerParts {
  /** The chat pane: --mc-h is written on it. */
  pane: HTMLElement;
  /** The header that lies over the box: a change of its height is a change of the layout. */
  head: HTMLElement;
  /** .mt-scroll */
  box: HTMLElement;
  /** .mt-thread, the box's one child. */
  thread: HTMLElement;
  /** The thread's items in document order (the anchors), and its day sections. */
  items: string;
  days: string;
  /** The line that asks for older mails (.mt-older). */
  older: string;
}

/** Within this distance of the row the reader counts as at the bottom. */
const PINNED_PX = 48;
/** The scroller's top padding is the header's line plus this. */
const HEAD_GAP = 8;
/** The scroller's bottom padding is the writing row (--mc-h) plus this (thread.scss). */
const BAR_GAP = 10;
/** How long after the last scroll event the box still counts as scrolling (a stuck day pill fades after it). */
const SCROLLING_MS = 1000;
/** A layout change arrives in a few rounds (the viewport, then its insets, then the classes): within this time after one, every change keeps the first item in sight. */
const TURN_MS = 400;

export class ChatScroller {
  private readonly pane: HTMLElement;
  private readonly box: HTMLElement;
  private readonly thread: HTMLElement;
  private readonly parts: ScrollerParts;
  private readonly observer: ResizeObserver | null;
  private bar: Element | null = null;
  /** The row's own height as last observed, and the --mc-h last written (-1: none). */
  private barBlock = 0;
  private barHeight = -1;
  private anchor: Element | null = null;
  /** The anchor's top, measured from the header's line. */
  private anchorTop = 0;
  private held: Element | null = null;
  private heldTop = 0;
  private heldFrame = 0;
  private isPinned = true;
  private isFar = false;
  /** The box's (the pane's) width and height and the header's height at the last round. */
  private width = -1;
  private height = -1;
  private headHeight = -1;
  private threadHeight = -1;
  /** Until when (performance.now()) a layout change is still arriving. */
  private turnUntil = 0;
  private stuck: Element | null = null;
  private list: NodeListOf<Element> | null = null;
  private sections: NodeListOf<Element> | null = null;
  private readonly listeners: ((state: ScrollerState) => void)[] = [];
  private readonly widthListeners: (() => void)[] = [];
  private scrolling: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private gestureStart: number | null = null;
  private lastGesture = 0;

  constructor(parts: ScrollerParts) {
    this.parts = parts;
    this.pane = parts.pane;
    this.box = parts.box;
    this.thread = parts.thread;
    this.box.addEventListener('scroll', this.onScroll, { passive: true });
    this.box.addEventListener('touchstart', this.touchContact, { passive: true });
    this.box.addEventListener('wheel', this.wheelContact, { passive: true });
    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => this.resized(entries));
    /* Border boxes: a row whose padding changes (the bottom inset) is a change of the row. The pane stands for the box (the
       box fills it): a bottom padding taller than the box (the old --mc-h right after a keyboard came up over a short
       pane) grows the box itself for a moment, and the --mc-h this observer writes in its own round would change an
       observed size inside that round ("ResizeObserver loop completed with undelivered notifications"); the pane
       never grows with its content. */
    this.observer?.observe(this.thread, { box: 'border-box' });
    this.observer?.observe(this.pane, { box: 'border-box' });
    this.observer?.observe(parts.head, { box: 'border-box' });
    this.mark();
  }

  /** The writing row (or what stands in its place); null: none. Its height is --mc-h on the pane. */
  setBar(bar: Element | null): void {
    if (bar === this.bar) return;
    if (this.bar) this.observer?.unobserve(this.bar);
    this.bar = bar;
    if (bar) this.observer?.observe(bar, { box: 'border-box' });
    else {
      this.barBlock = 0;
      this.writeBar();
    }
  }

  /** The items changed without the thread's size changing (a re-keyed item): the anchors are looked up again. */
  invalidate(): void {
    this.list = null;
    this.sections = null;
  }

  pinned(): boolean {
    this.mark();
    return this.isPinned;
  }

  /** The distance from the thread's end to where it stands at the bottom, in px. */
  fromBottom(): number {
    return Math.max(0, this.thread.getBoundingClientRect().bottom - this.endLine());
  }

  /**
   * To the newest mail (after a send, the jump button). `smooth`: the last screen glides (at most about 350 ms); a
   * longer way is jumped first.
   */
  toNewest(smooth = false): void {
    this.showContact();
    if (this.destroyed) return;
    if (smooth) {
      const far = this.fromBottom() - this.box.clientHeight;
      if (far > this.box.clientHeight / 2) this.box.scrollBy({ top: far, behavior: 'instant' as ScrollBehavior });
      this.box.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      this.box.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    this.mark();
  }

  /**
   * An element into view (a search hit, the unread marker): 'start' under the header's line, 'center' in the middle of
   * what is visible between header and row, 'third' one third down from the header's line.
   */
  reveal(element: Element, block: 'start' | 'center' | 'third'): void {
    this.showContact();
    if (this.destroyed || !element.isConnected) return;
    const rect = element.getBoundingClientRect();
    const top = this.headLine() + HEAD_GAP;
    const room = Math.max(0, this.endLine() - top);
    const want = block === 'start' ? top : block === 'third' ? top + room / 3 - Math.min(rect.height, room / 3) / 2 : top + (room - rect.height) / 2;
    const moved = rect.top - (block === 'center' && rect.height > room ? top : want);
    if (Math.abs(moved) >= 0.5) this.box.scrollBy({ top: moved, behavior: 'instant' as ScrollBehavior });
    this.mark();
  }

  /** The next change of the thread keeps this element's top where it stands now, pinned or not. */
  hold(element: Element | null): void {
    if (!element?.isConnected) return;
    this.held = element;
    this.heldTop = element.getBoundingClientRect().top - this.headLine();
    cancelAnimationFrame(this.heldFrame);
    /* A change that never comes (nothing grew) must not keep this for an unrelated one later. */
    this.heldFrame = requestAnimationFrame(() => {
      this.heldFrame = requestAnimationFrame(() => {
        if (this.held === element) this.held = null;
      });
    });
  }

  /** The band a bubble can be seen in, in viewport pixels: from under the header's line to the writing row's top. */
  sight(): { top: number; bottom: number } {
    return { top: this.headLine() + HEAD_GAP, bottom: this.endLine() + BAR_GAP };
  }

  /** Whether an element stands wholly between the header's line and the writing row. */
  inSight(element: Element): boolean {
    const rect = element.getBoundingClientRect();
    return rect.top >= this.headLine() && rect.bottom <= this.endLine() + 10;
  }

  /** Whether the line that asks for older mails is within `px` above the header's line (after a page of short mails). */
  nearTop(px: number): boolean {
    const line = this.thread.querySelector(this.parts.older);
    return !!line && line.getBoundingClientRect().bottom > this.headLine() - px;
  }

  onState(listener: (state: ScrollerState) => void): void {
    this.listeners.push(listener);
    listener({ pinned: this.isPinned, far: this.isFar });
  }

  /** The box got another width (a turn, a fold, a layout state, the card drawer): told in the observer's round, after the reader was put back. */
  onWidth(listener: () => void): void {
    this.widthListeners.push(listener);
  }

  destroy(): void {
    this.destroyed = true;
    this.box.removeEventListener('scroll', this.onScroll);
    this.box.removeEventListener('touchstart', this.touchContact);
    this.box.removeEventListener('wheel', this.wheelContact);
    this.observer?.disconnect();
    clearTimeout(this.scrolling);
    cancelAnimationFrame(this.heldFrame);
    this.listeners.length = 0;
    this.widthListeners.length = 0;
  }

  /* ------------------------------------------------------------ inside */

  /** Only deliberate vertical reading gestures can tuck away the contact.
   * Keep the header box mounted so the transcript, reply and search do not jump. */
  showContact(): void {
    this.gestureStart = null;
    this.pane.removeAttribute('data-contact-hidden');
  }

  private readonly touchContact = (): void => {
    if (this.pane.closest('.mail--desk, [data-hosted]')) return;
    this.lastGesture = performance.now();
    this.gestureStart = this.thread.getBoundingClientRect().top;
  };

  private readonly wheelContact = (event: WheelEvent): void => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (this.gestureStart === null || performance.now() - this.lastGesture > 260) this.touchContact();
    else this.lastGesture = performance.now();
  };

  private readingGesture(): void {
    if (this.gestureStart === null) return;
    const top = this.thread.getBoundingClientRect().top;
    if (performance.now() - this.lastGesture > 1600 || this.pane.matches('.has-quiet, :has(.mt-find, .is-writer)')) {
      this.gestureStart = null;
      return;
    }
    this.lastGesture = performance.now();
    const hidden = this.pane.hasAttribute('data-contact-hidden');
    const delta = this.gestureStart - top;
    const nearStart = top >= this.headLine() - 3;
    if (nearStart || (hidden ? delta < -12 : delta > 30)) {
      this.pane.toggleAttribute('data-contact-hidden', !nearStart && !hidden);
      this.gestureStart = top;
    } else {
      this.gestureStart = hidden ? Math.min(top, this.gestureStart) : Math.max(top, this.gestureStart);
    }
  }

  private readonly onScroll = (): void => {
    if (this.destroyed) return;
    this.box.classList.add('is-scrolling');
    clearTimeout(this.scrolling);
    this.scrolling = setTimeout(() => this.box.classList.remove('is-scrolling'), SCROLLING_MS);
    /* A scroll event can come after the layout changed and before the observer's round of that change (a programmatic
       scroll of the round before): the records would then be taken from a place nobody put the reader in. The round
       that is due takes them, after it put the reader back. */
    if (this.pendingRound()) return;
    this.readingGesture();
    this.mark();
  };

  /** Whether a size the observer watches changed since its last round (its round for that change is still to come). */
  private pendingRound(): boolean {
    if (this.threadHeight < 0) return false;
    const off = (a: number, b: number): boolean => b >= 0 && Math.abs(a - b) >= 1;
    return off(this.thread.getBoundingClientRect().height, this.threadHeight) || off(this.pane.getBoundingClientRect().width, this.width)
      || off(this.parts.head.getBoundingClientRect().height, this.headHeight);
  }

  private resized(entries: ResizeObserverEntry[]): void {
    if (this.destroyed) return;
    let grew = false;
    let turned = false;
    let taller = false;
    let headed = false;
    let barred = false;
    for (const entry of entries) {
      const size = entry.borderBoxSize?.[0];
      const rect = size ? null : entry.target.getBoundingClientRect();
      const block = Math.round(size?.blockSize ?? rect!.height);
      if (entry.target === this.bar) {
        this.barBlock = block;
        barred = true;
      } else if (entry.target === this.thread) {
        grew = true;
        this.threadHeight = size?.blockSize ?? rect!.height;
        this.invalidate();
      } else if (entry.target === this.pane) {
        const width = Math.round(size?.inlineSize ?? rect!.width);
        turned ||= this.width >= 0 && width !== this.width;
        taller ||= this.height >= 0 && block !== this.height;
        this.width = width;
        this.height = block;
      } else if (entry.target === this.parts.head) {
        headed ||= this.headHeight >= 0 && block !== this.headHeight;
        this.headHeight = block;
      }
    }
    /* The row's height, again when the box or the header changed: what the box can hold under the header changed with them. */
    if (barred || taller || headed) this.writeBar();
    /* A new width (a turn, a fold, a layout state, the drawer) or a new header re-lays everything out: the reader keeps the
       first item in sight, through every round of the change. A new height alone (a keyboard, a browser bar, with the
       header that goes with a keyboard in compact) keeps the distance to the end, as WhatsApp does. */
    const now = performance.now();
    if (turned || headed) this.showContact();
    if (grew || taller || barred) this.gestureStart = null;
    if (turned || (headed && !taller)) this.turnUntil = now + TURN_MS;
    if (now < this.turnUntil) grew = true;
    const keep = this.held ?? (this.isPinned ? null : this.anchor);
    const was = this.held ? this.heldTop : this.anchorTop;
    if (grew && keep?.isConnected) {
      const moved = keep.getBoundingClientRect().top - (this.headLine() + was);
      /* Same frame: nothing is painted in between. */
      if (Math.abs(moved) >= 0.5) this.box.scrollBy({ top: moved, behavior: 'instant' as ScrollBehavior });
    }
    if (grew) this.held = null;
    this.mark();
    if (turned) for (const listener of this.widthListeners) listener();
  }

  /**
   * The row's height as --mc-h, never more than the box can hold under its top padding (a keyboard over the folded Duo
   * held sideways leaves about 100 px): a bottom padding taller than the box would grow the box past the pane and put
   * the thread's end out of reach. Read before the write, so nothing is laid out twice.
   */
  private writeBar(): void {
    const room = Math.floor(this.pane.getBoundingClientRect().height - (parseFloat(getComputedStyle(this.box).paddingTop) || 0) - BAR_GAP);
    const height = Math.max(0, Math.min(this.barBlock, room));
    if (height === this.barHeight) return;
    this.barHeight = height;
    this.pane.style.setProperty('--mc-h', `${height}px`);
  }

  /** The line under the header (and the quiet line under it): what stands above it is out of the reader's sight. */
  private headLine(): number {
    return this.box.getBoundingClientRect().top + (parseFloat(getComputedStyle(this.box).paddingTop) || 0) - HEAD_GAP;
  }

  /** Where the thread's end stands when the reader is at the bottom: the box's foot less its bottom padding. */
  private endLine(): number {
    return this.box.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(this.box).paddingBottom) || 0);
  }

  /**
   * The records: pinned or not; the first item whose bottom is below the header's line and its top (binary search over
   * the items); the day whose section spans that line (its pill is the floating one).
   */
  private mark(): void {
    if (this.destroyed) return;
    const line = this.headLine();
    const fromBottom = Math.max(0, this.thread.getBoundingClientRect().bottom - this.endLine());
    this.isPinned = fromBottom <= PINNED_PX;
    const items = (this.list ??= this.thread.querySelectorAll(this.parts.items));
    let low = 0;
    let high = items.length - 1;
    let found = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (items[mid].getBoundingClientRect().bottom > line) {
        found = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    this.anchor = found >= 0 ? items[found] : null;
    this.anchorTop = this.anchor ? this.anchor.getBoundingClientRect().top - line : 0;
    const days = (this.sections ??= this.thread.querySelectorAll(this.parts.days));
    let stuck: Element | null = null;
    for (let at = days.length - 1; at >= 0; at--) {
      const rect = days[at].getBoundingClientRect();
      if (rect.top < line - 1) {
        if (rect.bottom > line) stuck = days[at];
        break;
      }
    }
    if (stuck !== this.stuck) {
      this.stuck?.removeAttribute('data-stuck');
      stuck?.setAttribute('data-stuck', '');
      this.stuck = stuck;
    }
    const far = fromBottom > this.box.clientHeight;
    if (far !== this.isFar || this.isPinned !== this.lastPinned) {
      this.isFar = far;
      this.lastPinned = this.isPinned;
      for (const listener of this.listeners) listener({ pinned: this.isPinned, far });
    }
  }

  private lastPinned = true;
}
