import { SplitHandle } from '../../../shared/split-handle';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, effect, inject, input, output, untracked, viewChild } from '@angular/core';
import { MailLayout, type MailFront } from '../mail-layout';

/** A drag from this close to the frame's left edge is the back gesture (one pane, the home-screen app). */
const EDGE_PX = 24;
/** Movement before a drag picks its axis. */
const AXIS_LOCK_PX = 10;
/** Released past this share of the width, or faster than this (px per ms), the drag goes back. */
const BACK_SHARE = 0.35;
const BACK_SPEED = 0.5;
/** A push lasts --em-t-push (280 ms); the frame keeps its moving class a little longer. */
const MOVE_MS = 340;

/**
 * The frame of a mail place (round 9, web-architecture 2.4): three panes, always rendered, that CSS lays out per
 * layout state (mail-frame.scss): the list (`[mfList]`), the main (`[mfMain]`: a chat, a card, a full page) and the
 * drawer (`[mfDrawer]`: the relation card beside a chat).
 *
 * - Two panes: list and main side by side; `open` only decides which one is filled, never what shows.
 * - One pane: the drawer when `drawer`, else the main when `open` is 'main', else the list. The panes lie on top of each
 *   other; the hidden ones are `visibility: hidden` and inert, never `display: none` (their scroll survives). Changing
 *   which one is in front is a push of 280 ms (the incoming pane from the right, the leaving one a quarter to the left).
 * - `span` 'full': no list column (Opvolgen, Offertes, Instellingen); `root` false: a pushed full page.
 * - `(back)`: the edge swipe of the home-screen app went back (one pane, not inside the native host); the place steps
 *   back in history and the move finishes from where the finger left it. The gesture listens with plain DOM listeners
 *   (never template listeners: in this zoneless app each of those would check the place's whole view, its list
 *   included, on every mouse move), and follows a finger only while one is down at the edge.
 * The frame reports what is in front to MailLayout, and the shell writes it on app-mail-app (data-front, data-tabs).
 * Trap rule: a pane at rest has no transform, filter, backdrop-filter, contain or will-change (an ERP sheet opened inside
 * must see the viewport); transforms exist only while a pane moves or while it is hidden.
 */
@Component({
  selector: 'app-mail-frame',
  imports: [SplitHandle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: {
    '[attr.data-open]': 'open()',
    '[attr.data-span]': 'span()',
    '[attr.data-drawer]': "drawer() ? 'open' : null",
    '[attr.data-front]': 'front()',
    '[attr.data-panes]': 'layout.panes()',
    '[attr.data-layout]': 'layout.state()',
    '[attr.data-drawer-as]': 'layout.drawer()',
    '[class.has-edge]': 'edge()',
  },
  template: `
    @if (layout.panes() === 2 && (span() === 'split' || canFocus()) && !layout.hosted && (layout.pointer() || layout.openDuo())) {
      <app-split-handle side="left" [hidden]="span() === 'full'" [collapsible]="canFocus()"
        (collapse)="layout.readingMode.set(true)" [attr.title]="canFocus() ? 'Sleep naar links voor alleen dit gesprek' : null"
        [minimum]="layout.openDuo() ? 270 : 312"
        [reserve]="layout.openDuo() ? 324 : drawer() && layout.drawer() === 'beside' ? 824 : 430"
        label="Breedte berichtenlijst" measuredPane=".mf-list" [storage]="layout.openDuo() ? '' : 'mail'" />
    }
    <section class="mf-list" [attr.inert]="listHidden() ? '' : null" [attr.aria-hidden]="listHidden() ? 'true' : null"><ng-content select="[mfList]" /></section>
    <section class="mf-main" [attr.inert]="mainHidden() ? '' : null" [attr.aria-hidden]="mainHidden() ? 'true' : null"><ng-content select="[mfMain]" /></section>
    <aside class="mf-drawer" [attr.inert]="drawerHidden() ? '' : null" [attr.aria-hidden]="drawerHidden() ? 'true' : null"><ng-content select="[mfDrawer]" /></aside>
  `,
})
export class MailFrame {
  readonly open = input.required<'list' | 'main'>();
  readonly drawer = input(false);
  readonly canFocus = input(false);
  readonly separator = viewChild(SplitHandle);
  readonly span = input<'split' | 'full'>('split');
  readonly root = input(true);
  readonly back = output<void>();

  readonly layout = inject(MailLayout);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** What a one-pane layout shows. */
  readonly front = computed<MailFront>(() => (this.drawer() ? 'drawer' : this.span() === 'full' || this.open() === 'main' ? 'main' : 'list'));
  private readonly one = computed(() => this.layout.panes() === 1);
  readonly listHidden = computed(() => this.span() === 'full' || (this.one() && this.front() !== 'list'));
  readonly mainHidden = computed(() => (this.one() ? this.front() !== 'main' : this.drawer() && this.layout.drawer() === 'push'));
  readonly drawerHidden = computed(() => !this.drawer());
  /** The back gesture of the home-screen app: one pane, a level above the list, no host (its own back works there). */
  readonly edge = computed(() => this.one() && this.front() !== 'list' && this.layout.standalone() && !this.layout.hosted);

  private moveTimer: ReturnType<typeof setTimeout> | undefined;
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;
  private drag: { id: number; x: number; y: number; at: number; dx: number; locked: boolean; width: number } | null = null;

  constructor() {
    /* The shell's attributes: what is in front, and whether the tab bar of a one-pane layout shows (a split place's list,
       a full place at its root). Two panes always show their navigation. */
    effect(() => {
      const front = this.front();
      const tabs = !this.one() || (this.span() === 'split' ? front === 'list' : this.root() && front === 'main') ? 'show' : 'hide';
      untracked(() => this.layout.setReport(this, { front, tabs }));
    });
    /* A change of what is in front, on one pane: the push runs (CSS transitions on mounted panes). A turn or a fold
       changes the layout, not the front: nothing slides then. */
    let shownFront: MailFront | null = null;
    let shownState = untracked(() => this.layout.state());
    effect(() => {
      const front = this.front();
      const state = this.layout.state();
      untracked(() => {
        const moved = shownFront !== null && front !== shownFront && state === shownState && this.layout.panes() === 1;
        shownFront = front;
        shownState = state;
        if (moved) this.moving();
        if (this.host.classList.contains('is-releasing')) {
          clearTimeout(this.releaseTimer);
          this.host.classList.remove('is-releasing');
          this.host.style.removeProperty('--mf-drag');
        }
      });
    });
    /* The back gesture starts with a plain pointerdown (no change detection); the rest of a drag is heard only while a
       finger that went down at the edge is on the glass. */
    const down = (event: PointerEvent): void => this.down(event);
    this.host.addEventListener('pointerdown', down, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.moveTimer);
      clearTimeout(this.releaseTimer);
      this.host.removeEventListener('pointerdown', down);
      this.unfollow();
      this.layout.setReport(this, null);
    });
  }

  private readonly onMove = (event: PointerEvent): void => this.move(event);
  private readonly onUp = (event: PointerEvent): void => this.up(event);
  private readonly onCancel = (): void => this.cancel();
  private following = false;

  /** Hears the drag's moves and its end (only between an edge press and its release). */
  private follow(): void {
    if (this.following) return;
    this.following = true;
    this.host.addEventListener('pointermove', this.onMove, { passive: true });
    this.host.addEventListener('pointerup', this.onUp, { passive: true });
    this.host.addEventListener('pointercancel', this.onCancel, { passive: true });
  }

  private unfollow(): void {
    if (!this.following) return;
    this.following = false;
    this.host.removeEventListener('pointermove', this.onMove);
    this.host.removeEventListener('pointerup', this.onUp);
    this.host.removeEventListener('pointercancel', this.onCancel);
  }

  /** Transitions on for one move (a pane at rest carries no transform and no transition). */
  private moving(): void {
    clearTimeout(this.moveTimer);
    this.host.classList.add('is-moving');
    this.moveTimer = setTimeout(() => this.host.classList.remove('is-moving'), MOVE_MS);
  }

  /* ------------------------------------------------------------ the back gesture (web-architecture 7.3) */

  private down(event: PointerEvent): void {
    if (event.pointerType !== 'touch' || this.drag || !this.edge()) return;
    const box = this.host.getBoundingClientRect();
    if (event.clientX - box.left > EDGE_PX) return;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, dx: 0, locked: false, width: box.width };
    this.follow();
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.locked) {
      if (Math.abs(dy) > AXIS_LOCK_PX && Math.abs(dy) >= Math.abs(dx)) {
        this.drag = null;
        this.unfollow();
        return;
      }
      if (Math.abs(dx) < AXIS_LOCK_PX || dx < 0) return;
      drag.locked = true;
      this.host.setPointerCapture?.(event.pointerId);
      this.host.classList.add('is-dragging');
    }
    drag.dx = Math.max(0, dx);
    this.host.style.setProperty('--mf-drag', `${Math.round(drag.dx)}px`);
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.unfollow();
    if (!drag.locked) return;
    const speed = drag.dx / Math.max(1, event.timeStamp - drag.at);
    this.host.classList.remove('is-dragging');
    if (drag.dx > drag.width * BACK_SHARE || speed > BACK_SPEED) {
      /* Kept where the finger left it until the front changes; the push then finishes from there. */
      this.host.classList.add('is-releasing');
      this.moving();
      clearTimeout(this.releaseTimer);
      this.releaseTimer = setTimeout(() => this.snapBack(), 700);
      this.back.emit();
    } else {
      this.snapBack();
    }
  }

  private cancel(): void {
    if (!this.drag) return;
    const locked = this.drag.locked;
    this.drag = null;
    this.unfollow();
    this.host.classList.remove('is-dragging');
    if (locked) this.snapBack();
  }

  private snapBack(): void {
    this.host.classList.remove('is-releasing');
    this.moving();
    this.host.style.removeProperty('--mf-drag');
  }
}
