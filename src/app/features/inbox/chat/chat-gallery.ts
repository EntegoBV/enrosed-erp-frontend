import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, effect, inject, input, output, signal,
  untracked,
} from '@angular/core';
import { saveBlob } from '../../../core/api/download';
import { messageOf } from '../../../core/api/errors';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { Ui } from '../../../shared/ui';
import { MailLayout } from '../mail-layout';
import { MailIcon } from '../ui/mail-icon';
import { MailMedia } from './mail-media';
import { asFile, shareFiles, shareSupported } from '../../../core/api/share';
import { MailFileShare } from '../ui/mail-file-share';

/** Movement before a drag picks its axis (the kit's row swipes use the same). */
const AXIS_LOCK_PX = 10;
/** A sideways drag past this share of the width, or faster than this (px per ms), goes to the next picture. */
const STEP_SHARE = 0.22;
const STEP_SPEED = 0.45;
/** A drag down past this, or faster than this, closes (the half sheet's numbers, mail-overlay.ts). */
const CLOSE_PX = 120;
const CLOSE_SPEED = 0.6;
/** A press that moved less than this is a tap. */
const TAP_PX = 6;
/** The gap between two pictures while they slide (px). */
const GAP_PX = 16;

/** One of the three pictures on the stage: the one shown (0) and its neighbours (-1, 1), so a swipe shows the next at once. */
interface Slide { file: InboxAttachment; offset: -1 | 0 | 1; url: string | null; none: boolean }

/**
 * The pictures of a chat or of one mail, one at a time (round 9, web-architecture 4.11; frozen interface 11.3). It lies
 * over its pane with two panes (position: absolute; inset: 0; z-index 21, above the reader's 20); with one pane it is the
 * whole screen, the compact state's rail included (position: fixed on the app's own box, which follows the visual
 * viewport). Its host gives `photos` (MailMedia.chatPictures for a chat, the mail's own pictures for the reader) and
 * `start`.
 *
 * - The picture shown first is the server's 960 px thumbnail (capability `thumbs`), then the whole picture; its two
 *   neighbours are read beside it, so a swipe never waits. A file that gives no picture (HEIC, a damaged file) shows its
 *   name, and the download button keeps the file one press away.
 * - Arrow keys, the two side buttons (pointer only) and a swipe go from picture to picture (no wrap at the ends);
 *   Esc, the close button, a press beside the picture and a drag down close it. It fades in and out (--em-t-quick).
 * - Gestures listen with plain DOM listeners (zoneless: a template listener per pointer move would check the whole
 *   place); only a finger or a mouse that went down on the stage is followed.
 * - It carries `data-kit-overlay`, so the place's shortcuts (J, K, E, U ...) rest while it is open. Tab goes round inside
 *   it; when it closes the focus goes back where it was (the picture that opened it).
 */
@Component({
  selector: 'app-chat-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon],
  host: {
    role: 'dialog', 'aria-modal': 'true', 'aria-label': "Foto's", tabindex: '-1', 'data-kit-overlay': '',
    '[class.is-leaving]': 'leaving()', '[class.is-screen]': 'layout.panes() === 1', '(document:keydown)': 'key($event)',
  },
  template: `
    <i class="mu-sr" tabindex="0" aria-hidden="true" (focus)="wrap($event, false)"></i>
    <div class="gl-stage">
      @for (slide of slides(); track slide.file.id) {
        <figure class="gl-slide" [attr.data-at]="slide.offset" [style.--gl-at]="slide.offset" [attr.aria-hidden]="slide.offset !== 0 ? 'true' : null">
          @if (slide.url; as src) {
            <img [src]="src" [alt]="slide.file.fileName" draggable="false" />
          } @else if (slide.none) {
            <span><app-mail-icon name="image" [size]="40" />Geen voorbeeld</span>
          }
        </figure>
      }
    </div>
    <div class="gl-top">
      <button class="gl-disc" type="button" aria-label="Sluiten" (click)="close()"><app-mail-icon name="close" [size]="22" /></button>
      <b aria-live="polite">@if (photos().length > 1) {{{ at() + 1 }} van {{ photos().length }}}</b>
      <span class="gl-acts">
        @if (canShare()) {
          <button class="gl-disc" type="button" aria-label="Delen" [disabled]="!current()" (click)="share()"><app-mail-icon name="share" [size]="22" /></button>
        }
        <button class="gl-disc" type="button" aria-label="Downloaden" [disabled]="saving() || !current()" (click)="download()"><app-mail-icon name="download" [size]="22" /></button>
      </span>
    </div>
    @if (photos().length > 1) {
      <button class="gl-disc gl-step" type="button" aria-label="Vorige" [disabled]="at() === 0" (click)="step(-1)"><app-mail-icon name="back" [size]="22" /></button>
      <button class="gl-disc gl-step" type="button" aria-label="Volgende" [disabled]="at() >= photos().length - 1" (click)="step(1)"><app-mail-icon name="forward" [size]="22" /></button>
    }
    @if (current(); as file) { <p class="gl-name">{{ file.fileName }}</p> }
    <i class="mu-sr" tabindex="0" aria-hidden="true" (focus)="wrap($event, true)"></i>
  `,
  styles: `
    app-chat-gallery { position: absolute; inset: 0; z-index: 21; display: block; overflow: hidden; outline: 0; color: #fff; touch-action: none; user-select: none;
      -webkit-user-select: none; font: var(--em-fw-regular) var(--em-fs-caption)/var(--em-lh-caption) var(--em-font); animation: gl-in var(--em-t-quick);
      transition: opacity var(--em-t-quick); }
    app-chat-gallery.is-screen { position: fixed; inset: var(--mf-vvt, 0px) 0 auto; height: var(--mf-vvh, 100dvh); }
    app-chat-gallery::before { content: ''; position: absolute; inset: 0; background: #100d0c; opacity: calc(1 - var(--gl-fade, 0)); }
    app-chat-gallery.is-leaving { opacity: 0; pointer-events: none; }
    @keyframes gl-in { from { opacity: 0; } }
    app-chat-gallery .gl-stage { position: absolute; inset: 0; cursor: zoom-out; }
    /* One definite cell, so the picture's max-height resolves: a portrait picture fits the height, a small one is not blown up. */
    app-chat-gallery .gl-slide { position: absolute; inset: calc(var(--safe-t) + 64px) 0 calc(var(--safe-b) + 44px); display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      place-items: center; margin: 0; padding: 0 12px; transform: translate(calc(var(--gl-at) * (100% + ${GAP_PX}px) + var(--gl-dx, 0px))); }
    app-chat-gallery .gl-slide[data-at='0'] { transform: translate(var(--gl-dx, 0px), var(--gl-dy, 0px)); }
    app-chat-gallery:is(.is-sliding, .is-springing) .gl-slide { transition: transform var(--em-t-move) var(--em-ease); }
    app-chat-gallery .gl-slide img { max-width: 100%; max-height: 100%; object-fit: contain; cursor: default; -webkit-user-drag: none; animation: gl-in var(--em-t-quick); }
    app-chat-gallery .gl-slide > span { display: grid; justify-items: center; gap: 8px; font-weight: 600; opacity: .8; }
    app-chat-gallery :is(.gl-top, .gl-step, .gl-name) { z-index: 2; opacity: calc(1 - 2 * var(--gl-fade, 0)); }
    app-chat-gallery .gl-top { position: absolute; inset: 0 0 auto; display: flex; align-items: center; justify-content: space-between; padding: calc(var(--safe-t) + 10px) 12px 10px;
      pointer-events: none; }
    app-chat-gallery .gl-disc { position: relative; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%;
      background: rgba(255, 255, 255, .14); color: #fff; cursor: pointer; pointer-events: auto; transition: transform var(--em-t-press) ease-out; }
    app-chat-gallery .gl-disc:active:not(:disabled) { transform: scale(var(--em-press-scale)); background: rgba(255, 255, 255, .24); }
    app-chat-gallery .gl-disc:disabled { opacity: .35; cursor: default; }
    app-chat-gallery .gl-disc:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    app-chat-gallery .gl-acts { display: flex; gap: 10px; }
    app-chat-gallery .gl-top b { position: absolute; left: 50%; transform: translateX(-50%); font-weight: 600; font-variant-numeric: tabular-nums; }
    app-chat-gallery .gl-step { position: absolute; top: calc(50% - 22px); left: 12px; display: none; }
    app-chat-gallery .gl-step + .gl-step { left: auto; right: 12px; }
    app-chat-gallery .gl-name { position: absolute; inset: auto 16px calc(var(--safe-b) + 14px); margin: 0; overflow: hidden; opacity: .86; text-align: center; text-overflow: ellipsis;
      white-space: nowrap; pointer-events: none; }
    @media (hover: hover) {
      app-chat-gallery .gl-step { display: grid; }
      app-chat-gallery .gl-disc:not(:disabled):hover { background: rgba(255, 255, 255, .24); }
    }
    @media (prefers-reduced-motion: reduce) { app-chat-gallery .gl-slide:not([data-at='0']) { visibility: hidden; } }
  `,
})
export class ChatGallery {
  private readonly media = inject(MailMedia);
  private readonly api = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly layout = inject(MailLayout);
  /** Where the focus was when the gallery opened (the picture pressed): it goes back there when the gallery closes. */
  private readonly before = (globalThis.document?.activeElement as HTMLElement | null) ?? null;

  readonly photos = input.required<readonly InboxAttachment[]>();
  readonly start = input(0);
  readonly closed = output<void>();

  /** The picture shown. */
  readonly at = signal(0);
  /** The best URL read so far per file (the 960 px thumbnail, then the whole picture). */
  private readonly urls = signal<ReadonlyMap<number, string>>(new Map());
  /** Files whose reads all ended without a picture. */
  private readonly none = signal<ReadonlySet<number>>(new Set());
  readonly leaving = signal(false);
  readonly saving = signal(false);
  private readonly fileShare = inject(MailFileShare);
  /** Pictures go to the share sheet where the browser takes files (not inside the old ENROSED ERP). */
  readonly canShare = signal(shareSupported('image/jpeg'));

  readonly current = computed(() => this.photos()[this.at()] ?? null);
  readonly slides = computed<Slide[]>(() => {
    const photos = this.photos();
    const at = this.at();
    const urls = this.urls();
    const none = this.none();
    const slides: Slide[] = [];
    for (const offset of [-1, 0, 1] as const) {
      const file = photos[at + offset];
      if (file) slides.push({ file, offset, url: urls.get(file.id) ?? null, none: none.has(file.id) && !urls.has(file.id) });
    }
    return slides;
  });

  /** Asked reads per file (so each is asked once while the gallery is open) and the files shown whole already. */
  private readonly asked = new Set<string>();
  private readonly whole = new Set<number>();
  private drag: { id: number; x: number; y: number; at: number; dx: number; dy: number; axis: 'x' | 'y' | null; mouse: boolean; target: EventTarget | null } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;

  constructor() {
    /* The first picture is `start`; when the list changes while open (the chat read more), the picture shown stays. */
    let shownId: number | null = null;
    effect(() => {
      const photos = this.photos();
      const start = this.start();
      untracked(() => {
        const keep = shownId === null ? -1 : photos.findIndex((file) => file.id === shownId);
        this.at.set(keep >= 0 ? keep : Math.min(Math.max(0, start), Math.max(0, photos.length - 1)));
      });
    });
    /* The shown picture whole; its neighbours as thumbnails (or whole, without thumbnails), so a swipe shows them at once. */
    effect(() => {
      const photos = this.photos();
      const at = this.at();
      untracked(() => {
        shownId = photos[at]?.id ?? null;
        for (const offset of [0, 1, -1]) {
          const file = photos[at + offset];
          if (file) this.read(file, offset === 0);
        }
      });
    });
    const down = (event: PointerEvent): void => this.down(event);
    afterNextRender(() => {
      this.host.focus({ preventScroll: true });
      this.host.querySelector('.gl-stage')?.addEventListener('pointerdown', down as EventListener);
    });
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      clearTimeout(this.timer);
      this.host.querySelector('.gl-stage')?.removeEventListener('pointerdown', down as EventListener);
      this.unfollow();
      const active = globalThis.document?.activeElement;
      if (this.before?.isConnected && (!active || active === globalThis.document.body || this.host.contains(active))) this.before.focus({ preventScroll: true });
    });
  }

  /** Closes with a fade; the host takes the gallery away on `closed`. */
  close(): void {
    if (this.leaving()) return;
    this.leaving.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (!this.gone) this.closed.emit(); }, 170);
  }

  /** A focus edge got the focus: from inside it goes round to the other end, from outside to the edge's own end. */
  wrap(event: FocusEvent, end: boolean): void {
    const from = event.relatedTarget as Node | null;
    const all = [...this.host.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter((el) => el.getClientRects().length);
    (end === (!from || this.host.contains(from)) ? all[0] : all[all.length - 1])?.focus();
  }

  step(by: -1 | 1): void {
    const next = this.at() + by;
    if (next < 0 || next >= this.photos().length || this.host.classList.contains('is-sliding')) return;
    this.slide(by);
  }

  key(event: KeyboardEvent): void {
    if (event.defaultPrevented || this.leaving()) return;
    if (event.key === 'Escape') { event.preventDefault(); this.close(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); this.step(-1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); this.step(1); }
  }

  /** Delen of the picture: the whole picture on screen goes in this tap; one not read whole yet is fetched first. */
  share(): void {
    const file = this.current();
    if (!file) return;
    const url = this.whole.has(file.id) ? this.urls().get(file.id) : undefined;
    const blob = url ? this.media.blobOf(url) : null;
    if (blob) void shareFiles([asFile(blob, file.fileName, blob.type || file.mimeType)], file.fileName, (text) => this.ui.toast(text));
    else void this.fileShare.share(file);
  }

  /** The file itself, as the chat's tiles save it (in the ERP app the host's own viewer). */
  async download(): Promise<void> {
    const file = this.current();
    if (!file || this.saving()) return;
    this.saving.set(true);
    try {
      saveBlob(await this.api.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De bijlage kon niet worden opgehaald.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /* ------------------------------------------------------------ pictures */

  private read(file: InboxAttachment, shown: boolean): void {
    if (!this.asked.has(`m${file.id}`)) {
      this.asked.add(`m${file.id}`);
      this.track(file.id, this.media.thumb(file, 'm').then((url) => { if (url && !this.whole.has(file.id)) this.put(file.id, url); }));
    }
    if (shown && !this.asked.has(`f${file.id}`)) {
      this.asked.add(`f${file.id}`);
      this.track(file.id, this.media.full(file).then((url) => { if (url) { this.whole.add(file.id); this.put(file.id, url); } }));
    }
  }

  /** Reads still running per file: when the last one ended without a picture, its slide says so. */
  private readonly running = new Map<number, number>();

  private track(id: number, read: Promise<void>): void {
    this.running.set(id, (this.running.get(id) ?? 0) + 1);
    void read.finally(() => {
      const left = (this.running.get(id) ?? 1) - 1;
      this.running.set(id, left);
      if (!this.gone && left === 0 && !this.urls().has(id)) this.none.update((set) => new Set(set).add(id));
    });
  }

  private put(id: number, url: string): void {
    if (this.gone || this.urls().get(id) === url) return;
    this.urls.update((map) => new Map(map).set(id, url));
  }

  /* ------------------------------------------------------------ gestures */

  private readonly onMove = (event: PointerEvent): void => this.move(event);
  private readonly onUp = (event: PointerEvent): void => this.up(event);
  private following = false;

  private follow(): void {
    if (this.following) return;
    this.following = true;
    this.host.addEventListener('pointermove', this.onMove);
    this.host.addEventListener('pointerup', this.onUp);
    this.host.addEventListener('pointercancel', this.onUp);
  }

  private unfollow(): void {
    if (!this.following) return;
    this.following = false;
    this.host.removeEventListener('pointermove', this.onMove);
    this.host.removeEventListener('pointerup', this.onUp);
    this.host.removeEventListener('pointercancel', this.onUp);
  }

  private down(event: PointerEvent): void {
    if (this.drag || this.leaving() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, dx: 0, dy: 0, axis: null, mouse: event.pointerType === 'mouse', target: event.target };
    this.follow();
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    /* A mouse only clicks: it goes from picture to picture with the arrows and the keys. */
    if (drag.mouse) return;
    if (!drag.axis) {
      if (Math.max(Math.abs(drag.dx), Math.abs(drag.dy)) < AXIS_LOCK_PX) return;
      drag.axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? 'x' : 'y';
      this.host.setPointerCapture?.(event.pointerId);
      this.host.classList.remove('is-springing');
    }
    if (drag.axis === 'x') {
      const count = this.photos().length;
      const at = this.at();
      /* At an end the picture resists: a third of the finger's way. */
      const end = (drag.dx > 0 && at === 0) || (drag.dx < 0 && at >= count - 1);
      this.host.style.setProperty('--gl-dx', `${Math.round(end ? drag.dx / 3 : drag.dx)}px`);
    } else {
      const dy = Math.max(-40, drag.dy);
      this.host.style.setProperty('--gl-dy', `${Math.round(dy)}px`);
      this.host.style.setProperty('--gl-fade', String(Math.min(1, Math.max(0, dy) / 360)));
    }
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.unfollow();
    const time = Math.max(1, event.timeStamp - drag.at);
    if (!drag.axis) {
      /* A tap beside the picture closes (the picture itself, the buttons: nothing). */
      const target = drag.target as Element | null;
      if (event.type === 'pointerup' && Math.hypot(drag.dx, drag.dy) < TAP_PX && !target?.closest?.('img, button')) this.close();
      return;
    }
    if (drag.axis === 'x') {
      const width = this.host.clientWidth || 1;
      const by = drag.dx < 0 ? 1 : -1;
      const next = this.at() + by;
      const far = Math.abs(drag.dx) > width * STEP_SHARE || Math.abs(drag.dx) / time > STEP_SPEED;
      if (event.type === 'pointerup' && far && next >= 0 && next < this.photos().length) this.slide(by);
      else this.spring();
      return;
    }
    if (event.type === 'pointerup' && (drag.dy > CLOSE_PX || drag.dy / time > CLOSE_SPEED)) {
      this.host.style.setProperty('--gl-dy', `${Math.round(Math.max(drag.dy, 0) + 80)}px`);
      this.host.classList.add('is-springing');
      this.close();
    } else {
      this.spring();
    }
  }

  /** Back to rest, with the move. */
  private spring(): void {
    this.host.classList.add('is-springing');
    this.host.style.setProperty('--gl-dx', '0px');
    this.host.style.setProperty('--gl-dy', '0px');
    this.host.style.setProperty('--gl-fade', '0');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.host.classList.remove('is-springing'), 260);
  }

  /**
   * Slides to the neighbour: the stage moves one picture (with the move), then the neighbour becomes the one shown and
   * the offset goes back to 0 in the same frame (the slides are keyed by file, so nothing is drawn twice).
   */
  private slide(by: -1 | 1): void {
    this.host.classList.remove('is-springing');
    this.host.classList.add('is-sliding');
    this.host.style.setProperty('--gl-dx', `calc(${-by} * (100% + ${GAP_PX}px))`);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.gone) return;
      this.host.classList.remove('is-sliding');
      this.at.update((at) => Math.min(Math.max(0, at + by), this.photos().length - 1));
      this.changes.detectChanges();
      this.host.style.setProperty('--gl-dx', '0px');
    }, reduced ? 0 : 250);
  }
}
