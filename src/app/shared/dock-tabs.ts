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
    const reset = () => { this.anchor = Math.max(0, window.scrollY); this.folded.set(false); };
    const update = () => {
      this.frame = 0;
      const y = Math.max(0, window.scrollY);
      if (y < 20 || document.documentElement.hasAttribute('data-nav-rail')) { reset(); return; }
      if (!this.folded()) {
        this.anchor = Math.min(this.anchor, y);
        if (y < 72 || y - this.anchor < 38 || !this.nav.offsetWidth || !this.nav.querySelector('.active')) return;
        if (document.querySelector('[data-kit-overlay], .overlay, dialog[open]') || this.nav.matches(':focus-within:has(:focus-visible)')) return;
        this.nav.style.setProperty('--dock-open', this.nav.offsetWidth + 'px');
        this.folded.set(true);
        this.anchor = y;
      } else {
        this.anchor = Math.max(this.anchor, Math.min(y, document.documentElement.scrollHeight - window.innerHeight));
        if (this.anchor - y > 14) reset();
      }
    };
    window.addEventListener('scroll', () => {
      if (this.phone.matches && !this.frame) this.frame = requestAnimationFrame(update);
    }, { passive: true, signal });
    window.addEventListener('resize', () => { reset(); this.nav.style.removeProperty('--dock-open'); }, { signal });
    document.addEventListener('click', event => {
      if (this.folded() && event.target instanceof Element && event.target.closest('.dock-add')) reset();
    }, { capture: true, signal });
    this.nav.addEventListener('click', event => {
      if (!this.folded()) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      reset();
    }, { capture: true, signal });
    this.nav.addEventListener('keydown', event => {
      if (event.key === 'Tab') reset();
    }, { signal });
    router.events.pipe(takeUntilDestroyed()).subscribe(e => { if (e instanceof NavigationEnd) { reset(); this.nav.style.removeProperty('--dock-open'); } });
  }
  ngOnDestroy(): void {
    this.listeners.abort();
    cancelAnimationFrame(this.frame);
  }
}
