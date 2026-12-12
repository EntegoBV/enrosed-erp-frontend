import { DestroyRef, Directive, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { duoOpenPose, watchWindow } from '../../core/platform/duo-canvas';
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
  readonly split = signal(false);
  readonly vertical = signal(false);
  readonly inStrip = signal(false);
  readonly actions = signal(false);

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
      const folded = width <= 500 && height > width;
      const landscape = duoOpenPose(width, height, touch.matches, true) === 'side';
      // The top half belongs to the system. Five 44 pt targets, their
      // border and the home-indicator clearance have to fit below it.
      const room = height * .48 - Math.max(16, safe.bottom) - 8;
      const content = width - safe.left - safe.right - (strip ? 0 : 76);
      const vertical = touch.matches && (folded || landscape) && room >= 230
        && content >= (landscape ? 778 : 300);
      this.split.set(landscape);
      this.vertical.set(vertical);
      this.inStrip.set(vertical && strip);
      // Put the existing menu trigger below the tabs only if its own row
      // also fits. It stays in the top toolbar on shorter screens.
      this.actions.set(vertical && room >= 280);
    };
    const stop = watchWindow(win, update, [touch]);
    // The safe inset can arrive after the initial viewport in standalone mode.
    const inset = doc.querySelector('[data-safe-area-probe]');
    const observer = new ResizeObserver(update);
    if (inset) observer.observe(inset, { box: 'border-box' });
    inject(DestroyRef).onDestroy(() => { stop(); observer.disconnect(); });
  }
}
