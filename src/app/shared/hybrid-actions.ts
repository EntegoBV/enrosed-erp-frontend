import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender,
  computed, effect, inject, input, output, signal, viewChild,
} from '@angular/core';
import { ContextMenu, type ContextMenuItem } from './context-menu';
import { Icon } from './icon';

/**
 * Context commands for a folded phone. The page supplies the commands and
 * owns their effects. No duplicate page, cloned controls or synthetic clicks.
 * Anchor inside the safe canvas, above the tallest of the phone docks.
 */
@Component({
  selector: 'app-hybrid-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, ContextMenu],
  template: `
    <div #track class="track">
      <div #rail class="rail" role="group" [attr.aria-label]="title()" [class.folded]="folded()"
           [class.start]="atStart() && !folded() && !moved()"
           [style.--lift.px]="lift()" [style.--rows]="direct().length + (extra().length ? 1 : 0)"
           (pointerdown)="start($event)" (pointermove)="move($event)" (pointercancel)="end()" (pointerup)="end()"
           (keydown.escape)="shrink()" (keydown.home)="lift.set(0)">
        <div class="stack" [attr.inert]="folded() ? '' : null">
          @for (item of direct(); track item.id) {
            <button type="button" [attr.aria-label]="item.label" [title]="item.label" [disabled]="item.disabled"
                    [attr.aria-haspopup]="item.iconName === 'more' ? 'dialog' : null"
                    [class.primary]="item.id === primary()" (click)="choose(item)">
              <app-icon [name]="item.iconName || 'more'" [size]="21" />
            </button>
          }
          @if (extra().length) {
            <button type="button" aria-label="Meer acties" title="Meer acties" aria-haspopup="dialog"
                    (click)="menu.set(true)"><app-icon name="more" [size]="22" /></button>
          }
        </div>
        @if (folded()) {
          <button #handle type="button" class="handle" aria-label="Acties uitklappen" aria-expanded="false"
                  [class.attention]="attention()" (click)="expand()" (focus)="onFocus($event)">
            <app-icon name="more" [size]="23" />
          </button>
        }
      </div>
    </div>
    @if (menu() && extra().length) {
      <app-context-menu [title]="title()" [items]="extra()" variant="ios"
                        (pick)="choose($event)" (closed)="menu.set(false)" />
    }
  `,
  styles: `
    :host { display: contents; }
    .track {
      position: fixed; right: calc(var(--safe-r) + 8px); top: calc(var(--safe-t) + var(--hybrid-top, min(19dvh, 108px)));
      bottom: calc(var(--safe-b) + min(25dvh, 104px)); width: 52px;
      pointer-events: none; z-index: var(--hybrid-z, 39);
    }
    .rail {
      position: absolute; width: 52px; border-radius: 27px; overflow: hidden;
      bottom: clamp(0px, var(--lift), 100% - var(--extent));
      pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none;
      --extent: calc(var(--rows) * 44px + 8px); height: var(--extent); padding: 4px; box-sizing: border-box;
      background: var(--glass-sheen), var(--glass-bg-strong); color: var(--ink);
      box-shadow: var(--glass-highlight), 0 0 0 .5px var(--glass-edge), 0 4px 20px rgb(22 4 14 / 16%);
      -webkit-backdrop-filter: var(--glass-filter); backdrop-filter: var(--glass-filter);
    }
    .start { bottom: max(0px, var(--hybrid-start, 0px) - var(--extent)); }
    .stack { position: absolute; inset: auto 4px 4px; }
    .folded { --extent: 52px; }
    .folded .stack { opacity: 0; pointer-events: none; transform: scale(.85); }
    button {
      position: relative; display: grid; place-items: center; padding: 0; margin: 0;
      width: 44px; height: 44px; border: 0; border-radius: 50%; color: inherit;
      background: transparent; cursor: pointer; touch-action: none;
    }
    button.primary { color: white; background: var(--action); box-shadow: inset 0 1px 1px #fff3; }
    button:disabled { opacity: .46; cursor: default; }
    button:focus-visible { outline: 2px solid var(--rose-dark); outline-offset: -3px; }
    button.primary:focus-visible { outline-color: white; }
    button:enabled:active { transform: scale(.9); }
    .handle { color: var(--rose-dark); }
    .handle app-icon { transform: rotate(90deg); }
    .attention::after { content: ''; position: absolute; top: 5px; right: 6px; border-radius: 50%; width: 8px; height: 8px; background: var(--rose-dark); }
    @media (prefers-reduced-motion: no-preference) {
      .rail { transition: height .28s cubic-bezier(.2,.8,.24,1), bottom .28s cubic-bezier(.2,.8,.24,1); }
      .rail:active { transition: none; }
      .stack { transition: opacity .16s, transform .24s; }
      button { transition: transform .15s; }
    }
    @media (forced-colors: active) { .rail { outline: 1px solid; } }
    @media print { .track { display: none; } }
  `,
})
export class HybridActions {
  readonly items = input.required<readonly ContextMenuItem[]>();
  readonly title = input('Acties');
  readonly primary = input('');
  readonly attention = input(false);
  readonly limit = input(4);
  readonly atStart = signal(true);
  readonly moved = signal(false);
  readonly pick = output<ContextMenuItem>();
  get anchor(): HTMLElement { return this.rail().nativeElement; }
  readonly folded = signal(false);
  readonly menu = signal(false);
  readonly lift = signal(0);
  private readonly slots = signal(4);
  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly rail = viewChild.required<ElementRef<HTMLElement>>('rail');
  private readonly handle = viewChild<ElementRef<HTMLButtonElement>>('handle');
  readonly direct = computed(() => {
    const all = this.items();
    const commands = all.filter(a => !a.danger);
    const slots = Math.min(this.limit(), this.slots());
    const count = slots - Number(commands.length < all.length || all.length > slots);
    return commands.slice(0, count);
  });
  readonly extra = computed(() => this.items().filter(item => !this.direct().includes(item)));
  private drag?: { start: number; lift: number };
  private dragged = false;
  private returning = false;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const rail = this.rail().nativeElement;
      const track = this.track().nativeElement;
      const doc = rail.ownerDocument;
      const stop = new AbortController();
      const capture = { signal: stop.signal, capture: true, passive: true };
      // Focusing a field may scroll either viewport *after* focusin. Place
      // the entire target pill, including a newly enabled Save, on the free
      // side of that field. Coalesce layout reads during keyboard animation.
      let frame = 0;
      const clearFocus = () => {
        if (frame || !doc.activeElement?.matches('input,textarea,select,[contenteditable=true],:focus-visible')) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const field = doc.activeElement;
          if (!field || this.drag || rail.contains(field) || this.menu() || field.closest('[role="dialog"],dialog')) return;
          const area = track.getBoundingClientRect();
          const box = field.getBoundingClientRect();
          if (box.right < area.left || box.top > area.bottom || box.bottom < area.top) return;
          const rows = this.direct().length + Number(!!this.extra().length);
          const height = this.folded() ? 52 : 8 + rows * 44;
          const roomAbove = box.top - area.top - 8;
          const roomBelow = area.bottom - box.bottom - 8;
          if (Math.max(roomAbove, roomBelow) < height) this.folded.set(true);
          this.moved.set(true);
          this.lift.set(roomBelow >= height || roomBelow >= roomAbove ? 0 : area.bottom - box.top + 8);
        });
      };
      this.avoidField = clearFocus;
      const observer = new ResizeObserver(() => {
        this.slots.set(Math.max(1, Math.min(4, Math.floor((track.clientHeight - 8) / 44))));
        this.lift.set(0);
        clearFocus();
      });
      observer.observe(track);

      // A scroller can be the document, a pane or the mail thread. Ignore
      // horizontal carousels, overscroll bounce and modal sheet scrolling.
      let source: Element | null = null;
      let from = 0;
      doc.addEventListener('scroll', event => {
        if (this.menu() || this.drag || rail.matches(':has(:focus-visible)')) return;
        const el = event.target === doc ? doc.scrollingElement : event.target as Element;
        if (!el || el.clientHeight < 120 || el.scrollHeight <= el.clientHeight || el.closest('[role="dialog"],dialog')) return;
        const y = Math.max(0, Math.min(el.scrollTop, el.scrollHeight - el.clientHeight));
        clearFocus();
        if (source !== el) { source = el; from = 0; }
        this.atStart.set(y <= 1);
        if (y <= 1 || y < from - 10) this.folded.set(false);
        else if (y > from + 16) this.folded.set(true);
        else return;
        from = y;
      }, capture);

      // Keep a field or control readable even when focus moves without
      // scrolling. A tap outside the pill also tucks it away on short pages.
      doc.addEventListener('pointerdown', e => {
        if (!this.menu() && !rail.contains(e.target as Node)) this.folded.set(true);
      }, capture);
      doc.addEventListener('focusin', clearFocus, capture);
      doc.defaultView?.visualViewport?.addEventListener('resize', clearFocus, capture);
      // A drag ending on a command must never dispatch it.
      rail.addEventListener('click', event => {
        if (this.dragged && event.detail) { event.stopImmediatePropagation(); event.preventDefault(); }
        this.dragged = false;
      }, { capture: true, signal: stop.signal });
      destroy.onDestroy(() => { stop.abort(); observer.disconnect(); cancelAnimationFrame(frame); });
    });
    effect(() => {
      if (this.attention()) {
        this.folded.set(false);
        this.avoidField?.();
      }
    });
  }

  private avoidField?: () => void;

  start(event: PointerEvent): void {
    this.dragged = false;
    const rail = this.rail().nativeElement;
    this.drag = { start: event.clientY, lift: this.track().nativeElement.clientHeight - rail.offsetTop - rail.offsetHeight };
  }
  move(event: PointerEvent): void {
    if (!this.drag || !event.buttons) return;
    const dy = this.drag.start - event.clientY;
    if (!this.dragged && Math.abs(dy) < 7) return;
    this.dragged = true;
    this.moved.set(true);
    const rail = this.rail().nativeElement;
    rail.setPointerCapture(event.pointerId);
    this.lift.set(Math.max(0, Math.min(this.track().nativeElement.clientHeight - rail.offsetHeight, this.drag.lift + dy)));
  }
  end(): void { this.drag = undefined; }
  shrink(): void {
    this.folded.set(true);
    this.returning = true;
    requestAnimationFrame(() => {
      this.handle()?.nativeElement.focus({ preventScroll: true });
      this.returning = false;
    });
  }
  onFocus(event: FocusEvent): void {
    if (!this.returning && (event.target as Element).matches(':focus-visible')) this.expand(true);
  }
  expand(focus = false): void {
    this.folded.set(false);
    this.lift.set(0);
    const rail = this.rail().nativeElement;
    if (focus) requestAnimationFrame(() => rail.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true }));
  }
  choose(item: ContextMenuItem): void {
    if (item.disabled) return;
    this.menu.set(false);
    this.pick.emit(item);
  }
}
