import { Directive, ElementRef, OnDestroy, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';

/**
 * Only the web bar shrinks. The iOS host supplies its own tabs, and the
 * landscape rail leaves the full height of the content available already.
 */
@Directive({
  selector: 'nav[appDockTabs]',
  host: { '[class.dock-folded]': 'folded()', '[attr.aria-description]': "folded() ? 'Tik voor alle tabbladen' : null" },
})
export class DockTabs implements OnDestroy {
  private readonly nav = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly phone = matchMedia('(max-width:679.98px), (hover:none) and (max-width:1023.98px)');
  private readonly listeners = new AbortController();
  readonly folded = signal(false);
  private anchor = 0;
  private frame = 0;

  constructor() {
    const router = inject(Router);
    if (document.documentElement.hasAttribute('data-host')) return;
    const signal = this.listeners.signal;
    const reset = () => {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.anchor = Math.max(0, window.scrollY);
      this.folded.set(false);
    };
    const update = () => {
      this.frame = 0;
      const y = Math.max(0, window.scrollY);
      // The open portrait canvas keeps a full-width bar in its reserved footer.
      if (y < 20 || document.documentElement.matches('[data-nav-rail], [data-duo-open="up"]')) { reset(); return; }
      if (!this.folded()) {
        this.anchor = Math.min(this.anchor, y);
        if (y < 72 || y - this.anchor < 38 || !this.nav.offsetWidth || !this.nav.querySelector('.active')) return;
        if (document.querySelector('[data-kit-overlay], .overlay, dialog[open]') || this.nav.matches(':focus-within:has(:focus-visible)')) return;
        this.folded.set(true);
        this.anchor = y;
      } else {
        // Folding can shorten the document when the receipt button moves
        // beside the dock. Clamping at the new end isn't an upward gesture.
        const end = document.documentElement.scrollHeight - window.innerHeight;
        this.anchor = Math.min(end, Math.max(this.anchor, y));
        if (this.anchor - y > 14) reset();
      }
    };
    window.addEventListener('scroll', () => {
      if (this.phone.matches && !this.frame) this.frame = requestAnimationFrame(update);
    }, { passive: true, signal });
    window.addEventListener('resize', reset, { signal });
    // A cross-window preference switch can change the bar's orientation
    // without resizing. Never carry a folded tab into the new rail.
    const rail = new MutationObserver(reset);
    rail.observe(document.documentElement, { attributes: true, attributeFilter: ['data-nav-rail'] });
    signal.addEventListener('abort', () => rail.disconnect(), { once: true });
    document.addEventListener('click', event => {
      if (this.folded() && event.target instanceof Element && event.target.closest('.dock-add')) reset();
    }, { capture: true, signal });
    const expand = () => {
      // When the two floating actions unstack, keep an already-visible
      // last line above both of them without triggering another fold.
      const page = document.scrollingElement;
      const atEnd = this.folded() && page && page.scrollHeight - page.clientHeight - page.scrollTop < 2
        && document.querySelector('.mpo-dock--receive');
      reset();
      if (atEnd && page) requestAnimationFrame(() => {
        if (!atEnd.isConnected || signal.aborted) return;
        this.anchor = page.scrollHeight - page.clientHeight;
        page.scrollTop = this.anchor;
      });
    };
    this.nav.addEventListener('click', event => {
      if (!this.folded()) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      expand();
    }, { capture: true, signal });
    this.nav.addEventListener('keydown', event => {
      if (event.key === 'Tab') expand();
    }, { signal });
    router.events.pipe(takeUntilDestroyed()).subscribe(e => {
      if (!(e instanceof NavigationEnd)) return;
      reset();
      // On short landscape windows the tab list scrolls independently.
      // Start each new page with Home reachable, without moving keyboard focus.
      if (document.documentElement.dataset['duoOpen'] === 'side' && !this.nav.matches(':has(:focus-visible)')) {
        this.nav.scrollTop = 0;
      }
    });
  }
  ngOnDestroy(): void {
    this.listeners.abort();
    cancelAnimationFrame(this.frame);
  }
}
