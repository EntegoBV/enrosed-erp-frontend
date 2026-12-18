import { Directive, ElementRef, Injectable, NgZone, OnDestroy, inject, output } from '@angular/core';
import { messageOf } from '../../../core/api/errors';
import { InboxApi } from '../../../core/api/inbox-api';
import { ShareRun, asFile, shareSupported } from '../../../core/api/share';
import { ROW_LONG_PRESS_MS, ROW_LONG_PRESS_SLOP_PX } from '../../../shared/row-actions';
import { Ui } from '../../../shared/ui';
import { MailOverlay, type MailMenuItem, type MailMenuRequest } from './mail-overlay';

/** An attachment as the mail screens know it. */
export interface MailFile {
  id: number;
  fileName: string;
  mimeType: string;
}

/**
 * Delen of a mail attachment (the web Mail): the plain tap keeps downloading; a long press or a right-click gives
 * "Delen" and "Downloaden". The bytes come from GET /attachments/{id}; a share that took longer than the tap lasts asks
 * one more tap on the toast ("Nu delen").
 */
@Injectable({ providedIn: 'root' })
export class MailFileShare {
  private readonly inbox = inject(InboxApi);
  private readonly overlay = inject(MailOverlay);
  private readonly ui = inject(Ui);
  readonly run = new ShareRun((text) => this.ui.toast(text));

  /** The two-line menu at the tile (or the pointer); Downloaden runs the screen's own download. */
  async menu(file: MailFile, anchor: Element | { x: number; y: number }, download: () => void, own?: WeakSet<MailMenuRequest>): Promise<void> {
    const items: MailMenuItem[] = [
      ...(shareSupported(file.mimeType) ? [{ id: 'share', label: 'Delen', iconName: 'share' as const }] : []),
      { id: 'download', label: 'Downloaden', iconName: 'download' },
    ];
    const request: MailMenuRequest = { items, anchor, title: file.fileName };
    own?.add(request);
    const chosen = await this.overlay.menu(request);
    if (chosen === 'share') void this.share(file);
    else if (chosen === 'download') download();
  }

  async share(file: MailFile): Promise<void> {
    await this.shareMade(`a${file.id}`, async () => [asFile(await this.inbox.attachment(file.id), file.fileName, file.mimeType)], file.fileName);
  }

  /** Any made file of the mail screens (a sent document's PDF too), with the toast's "Nu delen" when the tap ran out. */
  async shareMade(key: string, make: () => Promise<File[]>, title: string): Promise<void> {
    try {
      const outcome = await this.run.run(key, make, title);
      if ((outcome === null || outcome === 'again') && this.run.isReady(key)) {
        this.ui.toast('Klaar om te delen', 'ok', { label: 'Nu delen', run: () => void this.run.now() });
      }
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het bestand kon niet worden opgehaald.'), 'err');
    }
  }
}

/**
 * `(fileHold)` on a file tile: a right-click (pointer) or a long press (touch) emits where; the click that follows a
 * long press does not reach the tile's own (click), so the plain tap keeps downloading and the hold only opens the menu.
 */
@Directive({ selector: '[fileHold]' })
export class FileHold implements OnDestroy {
  readonly fileHold = output<Element | { x: number; y: number }>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private start: { x: number; y: number; id: number } | null = null;
  private heldAt = 0;
  private readonly off: (() => void)[] = [];

  constructor() {
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void => {
      this.element.addEventListener(type, fn as EventListener, options);
      this.off.push(() => this.element.removeEventListener(type, fn as EventListener, options));
    };
    this.zone.runOutsideAngular(() => {
      on('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        /* Touch: the long press below already opened the menu (iOS sends no contextmenu, Android does). */
        if (Date.now() - this.heldAt < 900) return;
        this.zone.run(() => this.fileHold.emit({ x: event.clientX, y: event.clientY }));
      });
      on('pointerdown', (event) => {
        if (event.pointerType === 'mouse' || event.button > 0) return;
        this.cancel();
        this.start = { x: event.clientX, y: event.clientY, id: event.pointerId };
        this.timer = setTimeout(() => {
          this.timer = null;
          this.heldAt = Date.now();
          this.zone.run(() => this.fileHold.emit(this.element));
        }, ROW_LONG_PRESS_MS);
      }, { passive: true });
      on('pointermove', (event) => {
        if (this.start && event.pointerId === this.start.id
          && Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) > ROW_LONG_PRESS_SLOP_PX) this.cancel();
      }, { passive: true });
      on('pointerup', () => this.cancel(), { passive: true });
      on('pointercancel', () => this.cancel(), { passive: true });
      /* The click after a long press: swallowed before the tile's own handler (capture on the tile itself). */
      on('click', (event) => {
        if (Date.now() - this.heldAt < 900) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      }, { capture: true });
    });
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.start = null;
  }

  ngOnDestroy(): void {
    this.cancel();
    this.off.forEach((fn) => fn());
  }
}
