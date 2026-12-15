import type { OpenSheet } from './mail-overlay';

/** What the layer knows about places (MailOverlays): the band an anchor's page allows, an anchor's box, the open Duo upright. */
export interface SheetRoom {
  bounds(anchor: Element | null): { box: DOMRect; left: number; right: number; edgeLeft: number; edgeRight: number };
  anchorRect(anchor: Element | { x: number; y: number }, box: DOMRect): { left: number; top: number; right: number; bottom: number };
  upright(): boolean;
  element(sheet: OpenSheet): HTMLElement | null;
  sheets(): readonly OpenSheet[];
}

/**
 * MailOverlay's sheets in their place (a chunk of its own: the mail shell is at its budget; read in when the layer first
 * draws, so a sheet never waits for it). A sheet is placed when drawn; after a turn or a fold again in the new pose (duo-web
 * D1), and again when it grows or shrinks (a popover above its anchor, ai-ontwerp F3). The focus moves only the first time.
 * focusTwin (below) lives here for the same reason.
 */
export class SheetPlacer {
  private frame = 0;
  private readonly grown = new ResizeObserver(() => {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      for (const sheet of this.room.sheets()) {
        const element = this.room.element(sheet);
        if (element && !sheet.leaving && Math.abs(element.offsetHeight - Number(element.dataset['placedH'] ?? 0)) >= 1) this.place(sheet, true);
      }
    });
  });

  constructor(private readonly room: SheetRoom) {}

  placeAll(sheets: readonly OpenSheet[], again: boolean): void {
    for (const sheet of sheets) if (!sheet.leaving) this.place(sheet, again);
  }

  stop(): void {
    this.grown.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private place(sheet: OpenSheet, again: boolean): void {
    const element = this.room.element(sheet);
    if (!element || (!again && element.classList.contains('is-placed'))) return;
    const first = !element.dataset['placedH'];
    if (first) this.grown.observe(element);
    for (const name of ['width', 'left', 'top', 'transform-origin']) element.style.removeProperty(name);
    element.classList.remove('is-tall');
    const anchor = sheet.options.anchor ?? null;
    const { box, left: minX, right: maxX, edgeLeft, edgeRight } = this.room.bounds(anchor ?? sheet.opener);
    if (sheet.mode === 'popover') {
      element.style.width = `${Math.min(sheet.width ?? 360, maxX - minX)}px`;
      const at = anchor ? this.room.anchorRect(anchor, box) : { left: minX, top: box.height / 2, right: minX, bottom: box.height / 2 };
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const x = Math.min(Math.max(at.left, minX), Math.max(minX, maxX - width));
      const above = at.top - 8 - height;
      const y = above >= 8 ? above : Math.max(8, Math.min(at.bottom + 8, box.height - 8 - height));
      element.style.left = `${Math.round(x)}px`;
      element.style.top = `${Math.round(y)}px`;
      element.style.transformOrigin = `left ${above >= 8 ? 'bottom' : 'top'}`;
    } else if (sheet.mode === 'dialog') {
      const width = Math.min(sheet.width ?? 480, maxX - minX);
      element.style.width = `${width}px`;
      element.style.left = `${Math.round(minX + (maxX - minX - width) / 2)}px`;
    } else {
      const width = Math.min(edgeRight - edgeLeft, 640);
      element.style.width = `${width}px`;
      element.style.left = `${Math.round((edgeLeft + (edgeRight - edgeLeft - width) / 2) * 2) / 2}px`;
      /* The open Duo upright: a sheet ends below the crease (45 %) or takes the whole height. */
      if (this.room.upright()) element.classList.toggle('is-tall', element.offsetHeight > box.height * 0.45);
    }
    element.classList.add('is-placed');
    element.dataset['placedH'] = String(element.offsetHeight);
    if (first) element.focus({ preventScroll: true });
  }
}

/** A control's name: its label, else its words. */
function nameOf(el: Element): string {
  return (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * The focus is nowhere and its opener was removed or hidden by a turn (the folded Duo's side rail goes with the stack,
 * duo-web D6): the visible control with the same name takes it, one that opens the same kind of popup first.
 */
export function focusTwin(opener: HTMLElement): void {
  const now = document.activeElement;
  if ((opener.isConnected && opener.getClientRects().length > 0) || (now && now !== document.body)) return;
  const name = nameOf(opener);
  const popup = opener.getAttribute('aria-haspopup');
  if (!name) return;
  const twins = Array.from(document.querySelectorAll<HTMLElement>('button, [role=button], a[href]'))
    .filter((el) => !el.closest('app-mail-overlays, [inert]') && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && nameOf(el) === name)
    .sort((a, b) => Number(b.getAttribute('aria-haspopup') === popup) - Number(a.getAttribute('aria-haspopup') === popup));
  /* The first that takes the focus (one in a pane out of sight does not). */
  for (const el of twins) {
    el.focus({ preventScroll: true });
    if (document.activeElement === el) return;
  }
}
