import { DestroyRef, Directive, effect, inject, input, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DuoCanvas, watchWindow } from '../../core/platform/duo-canvas';
import { readSafeInsets, stripSide } from '../../core/platform/nav-rail';

/**
 * One set of mounted tabs across folds. The shell already subtracts safe
 * insets. Only spend extra content width when WebKit owns the system strip.
 */
@Directive({
  selector: '[appPurchaseNavigation]',
  exportAs: 'purchaseNavigation',
  host: {
    '[class.mpo-side-tabs]': 'vertical()',
    '[class.mpo-in-strip]': 'inStrip()',
    '[class.mpo-rail-actions]': 'actions()',
  },
})
export class PurchaseNavigation {
  private readonly canvas = inject(DuoCanvas);
  readonly closed = this.canvas.closed;
  readonly split = signal(false);
  readonly workspace = input(false, { alias: 'purchaseWorkspace' });
  readonly vertical = signal(false);
  readonly inStrip = signal(false);
  readonly actions = signal(false);
  readonly actionLimit = signal(8);

  constructor() {
    const doc = inject(DOCUMENT);
    const root = doc.documentElement;
    const win = doc.defaultView;
    if (!win || !root.hasAttribute('data-duo') || root.hasAttribute('data-host')) return;
    const touch = win.matchMedia('(hover: none)');
    const update = () => {
      const width = win.innerWidth;
      const height = win.innerHeight;
      const safe = readSafeInsets(doc);
      const strip = stripSide(safe) === 'right';
      const folded = this.closed();
      const landscape = this.canvas.pose() === 'side';
      if (landscape && this.workspace()) {
        this.split.set(true);
        this.vertical.set(false);
        // Keep Back and Home on the same axis as every other page.
        // Leave whole action rows below them. More absorbs the remainder.
        const first = strip ? Math.max(212, height * .32, safe.top) : safe.top + 10;
        const room = height - first - 112 - safe.bottom - 12;
        this.inStrip.set(strip && room >= 96);
        this.actionLimit.set(Math.max(2, Math.floor((room - 6) / 46)));
        this.actions.set(false);
        return;
      }
      // Below the system cluster: 6 × 44 pt + 10 pt of tab insets. On
      // a closed Duo reserve a separate Back (44 + 8) before fitting More.
      const room = height * .48 - Math.max(16, safe.bottom) - 8;
      const required = 274 + (folded ? 52 : 0);
      const content = width - safe.left - safe.right - (strip ? 0 : 76);
      const vertical = touch.matches && (folded || landscape) && room >= required
        && content >= (landscape ? 778 : 300);
      this.split.set(landscape);
      this.vertical.set(vertical);
      this.inStrip.set(vertical && strip);
      // Put the existing menu trigger below the tabs only if its own row
      // also fits. It stays in the top toolbar on shorter screens.
      this.actions.set(vertical && room >= required + 50);
    };
    const stop = watchWindow(win, update, [touch]);
    // A preference change at the same viewport width has no resize event.
    // Keep the tab buttons, edit fields and any focused control mounted.
    effect(update);
    // The safe inset can arrive after the initial viewport in standalone mode.
    const inset = doc.querySelector('[data-safe-area-probe]');
    const observer = new ResizeObserver(update);
    if (inset) observer.observe(inset, { box: 'border-box' });
    inject(DestroyRef).onDestroy(() => { stop(); observer.disconnect(); });
  }
}
