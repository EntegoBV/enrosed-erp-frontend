import { ChangeDetectionStrategy, Component, ElementRef, OnChanges, OnDestroy, afterNextRender, inject, input, output, signal } from '@angular/core';

/** A grid separator. The grid owns its default width and can return to it with a double click. */
@Component({
  selector: 'app-split-handle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  host: {
    role: 'separator', tabindex: '0', 'aria-orientation': 'vertical',
    '[attr.aria-label]': 'label()', '[attr.aria-valuemin]': 'minimum()', '[attr.aria-valuemax]': 'maximum()',
    '[attr.aria-valuenow]': 'width()', '[class.leading]': 'side() === "left"', '[class.dragging]': 'dragging()',
    '(pointerdown)': 'start($event)', '(pointermove)': 'move($event)', '(lostpointercapture)': 'end()',
    '(pointerup)': 'release($event)', '[class.can-close]': 'closing()',
    '(keydown)': 'key($event)', '(dblclick)': 'reset()',
  },
  styles: `
    :host { position: absolute; top: 0; bottom: 0; right: calc(var(--wk-inspector-w) - 5px);
      width: 10px; z-index: 4; cursor: col-resize; touch-action: none; user-select: none; }
    :host(.leading) { right: auto; left: calc(var(--mf-list-w) - 5px); }
    :host::before { content: ''; position: absolute; width: 3px; height: 36px; border-radius: 4px;
      background: var(--line-strong); top: calc(50% - 18px); left: 3px; transition: background .12s, height .18s, top .18s; }
    :host(:hover)::before, :host(:focus-visible)::before, :host(.dragging)::before { background: var(--rose-mid); top: 0; height: 100%; }
  `,
})
export class SplitHandle implements OnChanges, OnDestroy {
  readonly label = input('Breedte detailpaneel');
  readonly side = input<'left' | 'right'>('right');
  readonly storage = input.required<string>();
  readonly minimum = input(340);
  /** Only a pane with a separate way back may close beyond its minimum. */
  readonly collapsible = input(false);
  readonly collapse = output<void>();
  readonly closing = signal(false);
  readonly reserve = input(560);
  /** Optional direct child whose measured width includes CSS clamp() and viewport insets. */
  readonly measuredPane = input('');
  readonly measuredOffset = input(0);
  private parent?: HTMLElement;
  readonly maximum = signal(600);
  readonly width = signal(360);
  readonly dragging = signal(false);
  private readonly node = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private observer?: ResizeObserver;
  private desired: number | null = null;
  private drag?: { x: number; width: number; id: number };
  private get property(): string { return this.side() === 'left' ? '--mf-list-w' : '--wk-inspector-w'; }

  constructor() {
    afterNextRender(() => {
      const parent = this.node.parentElement;
      if (!parent) return;
      this.parent = parent;
      try {
        const saved = this.storage() ? Number(localStorage.getItem('erp.split.' + this.storage())) : 0;
        if (Number.isFinite(saved) && saved > 0) this.desired = saved;
      } catch { /* use grid default */ }
      this.observer = new ResizeObserver(() => this.apply());
      this.observer.observe(parent);
      this.apply();
    });
  }
  ngOnChanges(): void { if (this.parent) this.apply(); }
  private apply(): void {
    const parent = this.parent;
    if (!parent) return;
    this.maximum.set(Math.max(this.minimum(), Math.min(660, parent.clientWidth - this.reserve())));
    if (this.desired === null) {
      parent.style.removeProperty(this.property);
      const pane = this.measuredPane() ? parent.querySelector<HTMLElement>(':scope > ' + this.measuredPane()) : null;
      const measured = pane ? pane.getBoundingClientRect().width + this.measuredOffset() : parseFloat(getComputedStyle(parent).getPropertyValue(this.property));
      if (Number.isFinite(measured)) this.width.set(Math.round(measured));
    } else {
      this.width.set(Math.max(this.minimum(), Math.min(this.maximum(), Math.round(this.desired))));
      parent.style.setProperty(this.property, this.width() + 'px');
    }
  }
  start(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    if (this.desired === null) this.apply();
    this.node.setPointerCapture(e.pointerId);
    this.drag = { x: e.clientX, width: this.width(), id: e.pointerId };
    this.dragging.set(true);
  }
  move(e: PointerEvent): void {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    this.desired = this.drag.width + (e.clientX - this.drag.x) * (this.side() === 'right' ? -1 : 1);
    this.closing.set(this.collapsible() && this.desired < this.minimum() - 64);
    this.apply();
  }
  release(e: PointerEvent): void {
    // Lost capture or a cancelled drag never hides content. Retain the width from before this pull.
    if (!this.drag || this.drag.id !== e.pointerId || !this.collapsible()) return;
    this.move(e);
    if (!this.closing()) return;
    this.desired = this.drag.width;
    this.apply();
    this.end();
    this.collapse.emit();
  }
  end(): void {
    this.closing.set(false);
    this.drag = undefined;
    this.dragging.set(false);
    this.desired = this.width();
    if (!this.storage()) return;
    try { localStorage.setItem('erp.split.' + this.storage(), String(this.width())); } catch { /* session only */ }
  }
  reset(): void {
    this.desired = null;
    this.apply();
    if (!this.storage()) return;
    try { localStorage.removeItem('erp.split.' + this.storage()); } catch { /* session only */ }
  }
  key(e: KeyboardEvent): void {
    if (e.key === 'Enter' && this.collapsible()) {
      e.preventDefault();
      e.stopPropagation();
      this.collapse.emit();
      return;
    }
    if (e.key === 'Home') { e.preventDefault(); this.reset(); return; }
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    this.desired = this.width() + step * (this.side() === 'right' ? -16 : 16);
    this.apply();
    this.end();
  }
  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.parent?.style.removeProperty(this.property);
    this.parent = undefined;
  }
}
