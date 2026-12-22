import { DestroyRef, ElementRef, Signal, afterNextRender, effect, inject, signal } from '@angular/core';

/**
 * The inspector of a workspace docks as a column beside the list when the
 * page host is at least this wide; below that it slides in as a drawer
 * (.wk-inspector--drawer) over the list. Both workspaces use this rule:
 *
 *   readonly width = elementWidth(() => this.host.nativeElement);
 *   readonly docked = computed(() => this.width() >= WK_DOCK_MIN_PX);
 */
export const WK_DOCK_MIN_PX = 1000;

/**
 * The live width of an element, in CSS pixels. Call it in an injection
 * context (a field initialiser or the constructor): it measures after the
 * first render, follows the element with a ResizeObserver and stops when
 * the caller is destroyed. 0 until measured.
 */
export function elementWidth(target: () => Element | null | undefined): Signal<number> {
  const width = signal(0);
  let observer: ResizeObserver | null = null;
  afterNextRender(() => {
    const element = target();
    if (!element) return;
    width.set(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    observer = new ResizeObserver(() => {
      // Detaching a desktop tab reports zero width. Keep its inspector
      // mounted until a real measurement is available on return.
      if (element.isConnected) width.set(element.getBoundingClientRect().width);
    });
    observer.observe(element);
  });
  inject(DestroyRef).onDestroy(() => observer?.disconnect());
  return width.asReadonly();
}

/**
 * Keeps the drawer of an ERP page (.wk-inspector--drawer, a viewChild) right
 * under the page header. The strip of open tabs above the header scrolls
 * away and the header moves up with it, so no fixed `top` stays right.
 * Call it in an injection context of the page.
 */
export function drawerUnderHeader(drawer: Signal<ElementRef<HTMLElement> | undefined>): void {
  const page = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  effect((onCleanup) => {
    const panel = drawer()?.nativeElement;
    const header = page.querySelector('.appbar');
    if (!panel || !header) return;
    const place = (): void => {
      const { bottom, height } = header.getBoundingClientRect();
      // No box: detached behind another desktop tab, or hidden on paper.
      if (height) panel.style.top = `${Math.max(0, bottom)}px`;
    };
    // Also calls once at the start, before the drawer is painted.
    const observer = new ResizeObserver(place);
    observer.observe(header);
    window.addEventListener('scroll', place, { passive: true });
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener('scroll', place);
    });
  });
}
