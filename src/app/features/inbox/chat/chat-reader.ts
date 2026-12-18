import { FileHold, MailFileShare } from '../ui/mail-file-share';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { ChatApi, type ChatMessage } from '../../../core/api/chat-api';
import { saveBlob } from '../../../core/api/download';
import { messageOf } from '../../../core/api/errors';
import { InboxApi, type InboxAddress, type InboxAttachment } from '../../../core/api/inbox-api';
import { HostBridge } from '../../../core/platform/host-bridge';
import { fileTypeLabel, formatBytes } from '../../../shared/format-bytes';
import { Ui, escapeHtml } from '../../../shared/ui';
import { InboxAvatar } from '../inbox-avatar';
import { InboxBody } from '../inbox-body';
import { clockTime, dayLabel, dayOf, middleCut } from '../inbox-model';
import { MailLayout } from '../mail-layout';
import { MailIcon } from '../ui/mail-icon';
import { ChatGallery } from './chat-gallery';
import { MailMedia } from './mail-media';
import { unsubscribeLink } from './unsubscribe-link';

/** Movement before a drag picks its axis. */
const AXIS_LOCK_PX = 10;
/** A drag that starts this close to the sheet's left edge is the back gesture (touch, one pane). */
const EDGE_PX = 24;
/** A drag down past this, or faster than this, closes the sheet (the half sheet's numbers, mail-overlay.ts). */
const CLOSE_PX = 120;
const CLOSE_SPEED = 0.6;
/** The back gesture closes past this share of the width, or faster than this (the frame's numbers, mail-frame.ts). */
const BACK_SHARE = 0.35;
const BACK_SPEED = 0.5;
/** How long the way out takes: --em-t-move (240 ms), 150 ms with reduced motion. */
const LEAVE_MS = 250;
const LEAVE_REDUCED_MS = 160;
/** A grid shows four pictures; more is "+N" over the fourth (reference 2.17). */
const GRID_MOST = 4;

/** A mail can be shown whole only after this call: a shell, or a page read without HTML (html=0) of a mail that has HTML. */
function needsBody(mail: ChatMessage): boolean {
  return !mail.bodyLoaded || (mail.bodyReady && mail.hasHtml === true && !mail.bodyHtml);
}

/** "Ines De Backer <ines@bloemen-debacker.example>", or the address alone. */
function person(address: InboxAddress | null | undefined): string {
  if (!address) return '';
  const name = address.name?.trim();
  return name && name !== address.email ? `${name} <${address.email}>` : address.email;
}

/** "dinsdag 9 december 2026 om 14:32", always the 24-hour clock, Brussels time. */
function fullDate(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('nl-BE', {
    timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
}

/** A picture's own shape for a single picture: between 3 : 4 and 16 : 9, else 4 : 3 (reference 2.17). */
function ratioOf(file: InboxAttachment): number {
  const width = file.width ?? 0;
  const height = file.height ?? 0;
  if (width <= 0 || height <= 0) return 4 / 3;
  return Math.min(16 / 9, Math.max(3 / 4, width / height));
}

const isPdf = (file: InboxAttachment): boolean => file.mimeType.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.fileName);

/**
 * The reader: one mail as it came (round 9, web-architecture 4.11; design/reference SPEC-visual 2.24). Inputs `mail`
 * (required), `canReply` ("Beantwoorden"), `canForward` ("Doorsturen"), `notice` (a Meldingen mail: "Afgehandeld");
 * outputs `closed`, `reply`, `forward`, `archive`. The host renders it in the chat pane's overlay seat (`.mt-over`) and
 * takes it away on `closed`.
 *
 * - It lies over the chat pane only (position: absolute; inset: 0; z-index 20, above the card that lies over a chat):
 *   with a pointer a white panel 16 px from the pane's edges that fades in from .98, the pane dimmed behind it; on
 *   touch a full-height sheet that rises from the foot (one pane: the whole screen). The list beside it stays usable.
 * - Bar: the sender's mark, name, address and day, and a close disc; glass (it takes the chat header's place in the
 *   glass budget), the mail passes under it. A press on the name shows Van, Aan, Cc, Datum. The subject in the title
 *   size, then the mail whole in the existing sandboxed frame (InboxBody: no script rights, its own content
 *   policy, other servers' pictures only after "Afbeeldingen tonen"); the files under it (pictures as a grid with
 *   thumbnails, documents as tiles, a PDF with its first page when the server makes thumbnails); "Afgehandeld",
 *   "Doorsturen" and "Beantwoorden" stand in the white foot strip while the mail scrolls.
 * - A page read without HTML (html=0) or a shell: the mail is read whole first (POST /chat/bodies, with HTML).
 * - Closed by Esc, the close disc, a press beside the panel; on touch by a drag down on the bar and by the back gesture
 *   (a drag from the left edge, one pane). The gallery opens from a picture over the same box; Esc closes it first.
 * - It carries `data-kit-overlay`, so the place's shortcuts (J, K, E, U ...) rest while it is open; inside the ERP app
 *   on one pane it tells the host that a sheet is open (the native bars step aside).
 */
@Component({
  selector: 'app-chat-reader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [ChatGallery, FileHold, InboxAvatar, InboxBody, MailIcon],
  host: {
    role: 'dialog', 'aria-modal': 'true', '[attr.aria-label]': 'subject()', 'data-kit-overlay': '',
    '[class.is-leaving]': 'leaving()', '[class.is-touch]': '!layout.pointer()', '[class.is-one]': 'layout.panes() === 1', '[class.is-low]': "layout.state() === 'compact'",
    '(document:keydown.escape)': 'escape($event)',
  },
  template: `
    <div class="rd-scrim" (click)="close()"></div>
    <!-- Tab goes round inside the reader: these two edges hand the focus to the other end. -->
    <i class="mu-sr" tabindex="0" aria-hidden="true" (focus)="wrap($event, false)"></i>
    <section class="rd-panel">
      <header class="rd-bar mu-glass">
        <button class="rd-who" type="button" [attr.aria-expanded]="facts()" aria-controls="rd-facts" (click)="facts.set(!facts())">
          <app-inbox-avatar [name]="sender()" [size]="36" [kind]="notice() ? 'NOTIFICATION' : 'CONVERSATION'" />
          <span>
            <b>{{ sender() }}</b>
            <small>@if (address(); as from) {<span>{{ from }}</span>}<span>{{ address() ? '· ' : '' }}{{ when() }}</span><app-mail-icon [name]="facts() ? 'up' : 'down'" [size]="12" /></small>
          </span>
        </button>
        @if (canTask()) {
          <button class="mu-disc rd-task" type="button" aria-label="Opvolgtaak" title="Opvolgtaak" aria-haspopup="dialog"
                  (click)="task.emit(shown())"><app-mail-icon name="task" /></button>
        }
        <button class="mu-disc rd-close" type="button" aria-label="Sluiten" (click)="close()"><app-mail-icon name="close" /></button>
      </header>
      <div class="rd-scroll" tabindex="-1">
        <div class="rd-col">
          <i class="rd-edge"></i>
          @if (facts()) {
            <dl class="rd-facts" id="rd-facts">
              @for (row of factRows(); track row.label) { <dt>{{ row.label }}</dt><dd>{{ row.value }}</dd> }
            </dl>
          }
          <!-- At most three lines of the title size; a press shows the whole subject. -->
          <div class="rd-topic">
            <h1 class="rd-subject" [class.is-open]="subjectOpen()" [attr.title]="subject()" (click)="subjectOpen.set(!subjectOpen())">{{ subject() }}</h1>
            @if (unsubscribe()) {
              <button type="button" class="mu-btn mu-btn--quiet rd-unsubscribe" aria-haspopup="dialog" (click)="askUnsubscribe()">Afmelden</button>
            }
          </div>
          <app-inbox-body class="rd-body" [message]="shown()" />
          @if (failed()) {
            <p class="rd-failed"><span>De volledige mail kon niet gelezen worden.</span>
              <button class="mu-btn mu-btn--quiet" type="button" (click)="retry()">Opnieuw</button></p>
          }
          @if (photos().length || docs().length) {
            <div class="rd-files">
              @if (photos().length) {
                @let more = photos().length - grid().length;
                <div class="rd-photos" [class.is-one]="photos().length === 1" [attr.data-n]="grid().length" [style.--rd-ratio]="single()">
                  @for (file of grid(); track file.id; let i = $index) {
                    <button class="rd-photo mu-press" type="button" (click)="openGallery(i)"
                            [attr.aria-label]="more > 0 && i === grid().length - 1 ? 'Nog ' + (more + 1) + ' foto\\'s' : 'Foto: ' + file.fileName">
                      <app-mail-icon name="image" [size]="22" />
                      @if (thumbs().get(file.id); as src) { <img [src]="src" alt="" draggable="false" [class.is-in]="loaded().has(file.id)" (load)="shownPicture(file.id)" /> }
                      @if (more > 0 && i === grid().length - 1) { <b>+{{ more + 1 }}</b> }
                    </button>
                  }
                </div>
              }
              @if (docs().length) {
                <ul class="rd-docs" aria-label="Bijlagen">
                  @for (file of docs(); track file.id; let i = $index) {
                    <li>
                      <button class="rd-doc mu-press" type="button" [class.is-two]="tall().has(i)" [disabled]="saving() === file.id" (click)="download(file)" (fileHold)="fileMenu(file, $event)"
                              [attr.aria-label]="'Downloaden: ' + file.fileName + ', ' + meta(file)">
                        @if (paged(file)) {
                          <!-- The first page's box stands before the page arrives (it never jumps), a quiet sheet if it never does. -->
                          <span class="rd-doc__page">@if (thumbs().get(file.id); as page) {<img [src]="page" alt="" draggable="false" [class.is-in]="loaded().has(file.id)" (load)="shownPicture(file.id)" />}</span>
                        }
                        <span class="rd-doc__row">
                          <span [class.is-pdf]="pdf(file)"><app-mail-icon [name]="pdf(file) ? 'pdf' : 'file'" [size]="22" /></span>
                          <span><b class="mu-clamp-2">{{ name(file) }}</b><i>{{ meta(file) }}</i></span>
                          <app-mail-icon class="rd-doc__get" name="download" [size]="20" />
                        </span>
                      </button>
                    </li>
                  }
                </ul>
              }
            </div>
          }
          @if (notice() || canForward() || canReply()) {
            <div class="rd-acts">
              @if (notice()) { <button class="mu-btn rd-act" type="button" (click)="archive.emit()"><app-mail-icon name="check" />Afgehandeld</button> }
              @if (canForward()) { <button class="mu-btn rd-act" type="button" (click)="forward.emit(shown())"><app-mail-icon name="forward-mail" />Doorsturen</button> }
              @if (canReply()) { <button class="mu-btn mu-btn--accent rd-act" type="button" (click)="reply.emit(shown())"><app-mail-icon name="reply" />Beantwoorden</button> }
            </div>
          }
        </div>
      </div>
    </section>
    <i class="mu-sr" tabindex="0" aria-hidden="true" (focus)="wrap($event, true)"></i>
    @if (galleryAt(); as start) {
      <!-- The gallery is a chunk of its own: read on the first picture's press, not with the reader. -->
      @defer (on immediate) { <app-chat-gallery [photos]="photos()" [start]="start - 1" (closed)="galleryShut()" /> }
    }
  `,
  styleUrl: './reader.scss',
})
export class ChatReader {
  private readonly chats = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly fileShare = inject(MailFileShare);
  private readonly media = inject(MailMedia);
  readonly layout = inject(MailLayout);
  private readonly bridge = inject(HostBridge);
  private readonly ui = inject(Ui);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly mail = input.required<ChatMessage>();
  readonly canReply = input(false);
  /** "Doorsturen" in the foot (reference 2.24): the server's outbox carries forwards (capabilities `forward` and `outbox`). */
  readonly canForward = input(false);
  readonly canTask = input(false);
  readonly task = output<ChatMessage>();
  readonly notice = input(false);
  readonly closed = output<void>();
  readonly reply = output<ChatMessage>();
  /** "Doorsturen": the host closes the reader and "Nieuw bericht" asks to whom, as the bubble menu's Doorsturen does. */
  readonly forward = output<ChatMessage>();
  readonly archive = output<void>();

  /** The mail as read whole (with its HTML) when the chat's page did not bring it. */
  private readonly fetched = signal<ChatMessage | null>(null);
  readonly failed = signal(false);
  readonly leaving = signal(false);
  /** Van, Aan, Cc, Datum under the bar. */
  readonly facts = signal(false);
  /** The whole subject, past its three lines. */
  readonly subjectOpen = signal(false);
  /** The gallery, from this picture (1-based: 0 is a picture too, null is closed). */
  readonly galleryAt = signal<number | null>(null);
  readonly saving = signal<number | null>(null);
  /** Object URLs of the pictures and PDF pages read so far (MailMedia owns and revokes them). */
  readonly thumbs = signal<ReadonlyMap<number, string>>(new Map());
  readonly loaded = signal<ReadonlySet<number>>(new Set());
  /** Per document: the characters of its name that the tile's two lines hold, measured (none yet: the whole name). */
  private readonly room = signal<ReadonlyMap<number, number>>(new Map());
  /** Documents (by place) whose name row is 72 high: a name of two lines, or a tile beside one in its row (reference 2.17). */
  readonly tall = signal<ReadonlySet<number>>(new Set());

  /** What the reader draws: the mail read whole when there is one, else the chat's own object. */
  readonly shown = computed(() => {
    const mail = this.mail();
    const whole = this.fetched();
    return whole && whole.id === mail.id && !(mail.bodyLoaded && mail.bodyHtml) ? whole : mail;
  });
  readonly sender = computed(() => {
    const from = this.shown().from;
    return from?.name?.trim() || from?.email || 'Onbekende afzender';
  });
  /** The second line: the address when a name stands above it (it gives way first), then the day: "ines@… · vandaag 14:32". */
  readonly address = computed(() => {
    const from = this.shown().from;
    return from?.name?.trim() && from.email !== from.name.trim() ? from.email : '';
  });
  readonly when = computed(() => {
    const at = this.shown().sentAt;
    return [dayLabel(dayOf(at), Date.now()), clockTime(at)].filter(Boolean).join(' ');
  });
  /** The mail's own subject as it was sent (the conversation's otherwise). */
  readonly subject = computed(() => {
    const mail = this.shown();
    return (mail.ownSubject ?? mail.subject ?? '').trim() || '(geen onderwerp)';
  });
  readonly unsubscribe = computed(() => unsubscribeLink(this.shown(), this.host.ownerDocument));

  askUnsubscribe(): void {
    const url = this.unsubscribe();
    const id = this.shown().id;
    if (!url) return;
    this.ui.confirm({
      title: 'Afmeldlink openen?',
      message: 'Controleer de link van de afzender naar <strong>' + escapeHtml(url.hostname) + '</strong>. '
        + 'De website kan je al bij het openen afmelden.<br><br><code class="mail-unsubscribe-link">' + escapeHtml(url.href) + '</code>',
      confirmLabel: 'Link openen',
    }, () => {
      if (!this.gone && !this.leaving() && this.shown().id === id && this.unsubscribe()?.href === url.href) {
        window.open(url.href, '_blank', 'noopener,noreferrer');
      }
    });
  }
  readonly factRows = computed(() => {
    const mail = this.shown();
    const list = (people: readonly InboxAddress[] | undefined): string => (people ?? []).map(person).join(', ');
    const rows = [{ label: 'Van', value: person(mail.from) }];
    if (mail.to.length) rows.push({ label: 'Aan', value: list(mail.to) });
    if (mail.cc.length) rows.push({ label: 'Cc', value: list(mail.cc) });
    if (mail.bcc?.length) rows.push({ label: 'Bcc', value: list(mail.bcc) });
    rows.push({ label: 'Datum', value: fullDate(mail.sentAt) });
    if (mail.mailbox) rows.push({ label: 'Mailbox', value: mail.mailbox });
    return rows.filter((row) => row.value);
  });

  /** The mail's real files (pictures inside the text are not listed again). */
  private readonly files = computed(() => this.shown().attachments.filter((file) => !file.inline));
  /** Pictures the app can show (a grid, the gallery) and the rest as document tiles. */
  readonly photos = computed(() => this.files().filter((file) => this.media.pictured(file)));
  readonly docs = computed(() => this.files().filter((file) => !this.media.pictured(file)));
  readonly grid = computed(() => this.photos().slice(0, GRID_MOST));
  /** The single picture's own shape (its box stands before the picture arrives). */
  readonly single = computed(() => {
    const photos = this.photos();
    return photos.length === 1 ? String(ratioOf(photos[0])) : null;
  });

  private fetching: number | null = null;
  /** The tiles and widths the names were last fitted to. */
  private fitted = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private gone = false;
  private told = false;
  /** Where the focus was before the reader opened: it goes back there when the reader closes. */
  private readonly before = (globalThis.document?.activeElement as HTMLElement | null) ?? null;
  private drag: { id: number; x: number; y: number; at: number; dx: number; dy: number; axis: 'x' | 'y' | null; edge: boolean; width: number; height: number } | null = null;

  constructor() {
    /* A shell, or a page without HTML: the mail is read whole first. */
    effect(() => {
      const mail = this.mail();
      if (!needsBody(mail)) return;
      untracked(() => {
        if (this.fetched()?.id !== mail.id && this.fetching !== mail.id) void this.load(mail.id);
      });
    });
    /* The pictures of the grid (a single one at 960 px) and the first pages of PDFs, as they come. */
    effect(() => {
      const grid = this.grid();
      const docs = this.docs();
      const mailId = this.shown().id;
      untracked(() => {
        for (const file of grid) void this.media.thumb(file, grid.length === 1 ? 'm' : 's').then((url) => this.putThumb(mailId, file.id, url));
        for (const file of docs) if (this.paged(file)) void this.media.thumb(file, 's').then((url) => this.putThumb(mailId, file.id, url));
      });
    });
    /* Inside the ERP app, one pane: the native bars step aside while the sheet is open (as an app-sheet does). */
    effect(() => {
      const one = this.layout.panes() === 1 && this.layout.hosted;
      untracked(() => {
        if (one !== this.told) { this.told = one; this.bridge.overlay(one); }
      });
    });
    const isolate = (event: Event): void => event.stopPropagation();
    const down = (event: PointerEvent): void => this.down(event);
    /* The document names are fitted to their tiles' width: when the column changes (files arrive, a fold, a turn). */
    let frame = 0;
    let sizes: ResizeObserver | undefined;
    afterNextRender(() => {
      /* The old chat's own wheel and touch listeners (round 8) need not hear the reader's scrolling. */
      this.host.addEventListener('wheel', isolate, { passive: true });
      this.host.addEventListener('touchmove', isolate, { passive: true });
      this.host.querySelector('.rd-panel')?.addEventListener('pointerdown', down as EventListener);
      this.host.querySelector<HTMLElement>('.rd-scroll')?.focus({ preventScroll: true });
      sizes = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => this.fit()); });
      sizes.observe(this.host.querySelector('.rd-col')!);
    });
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      sizes?.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(this.timer);
      this.unfollow();
      this.host.removeEventListener('wheel', isolate);
      this.host.removeEventListener('touchmove', isolate);
      this.host.querySelector('.rd-panel')?.removeEventListener('pointerdown', down as EventListener);
      if (this.told) this.bridge.overlay(false);
      /* The focus goes back where it was (the bubble's "Volledige mail"), when it was in the reader or nowhere. */
      const active = globalThis.document?.activeElement;
      if (this.before?.isConnected && (!active || active === globalThis.document.body || this.host.contains(active))) this.before.focus({ preventScroll: true });
    });
  }

  /** Closes with the way out (a fade, or the sheet going down); the host takes the reader away on `closed`. */
  close(): void {
    if (this.leaving()) return;
    this.leaving.set(true);
    /* At once, not at the next check: a sheet let go by the finger goes on down from where it is. */
    this.host.classList.add('is-leaving');
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (!this.gone) this.closed.emit(); }, reduced ? LEAVE_REDUCED_MS : LEAVE_MS);
  }

  /**
   * Esc: the gallery first (it hears Esc itself, after this listener: it is left to it), then the reader. A layer above
   * that took it already (a menu) leaves it alone.
   */
  escape(event: Event): void {
    if (event.defaultPrevented || this.galleryAt() !== null || this.ui.confirmRequest()) return;
    event.preventDefault();
    this.close();
  }

  retry(): void {
    void this.load(this.mail().id);
  }

  openGallery(index: number): void {
    this.galleryAt.set(index + 1);
  }

  /** The gallery closed: the focus goes back to the picture that opened it (a press does not focus a button in WebKit). */
  galleryShut(): void {
    const at = this.galleryAt() ?? 1;
    this.galleryAt.set(null);
    this.host.querySelectorAll<HTMLElement>('.rd-photo')[Math.min(at, GRID_MOST) - 1]?.focus();
  }

  /**
   * One of the two focus edges got the focus. From inside (Tab past the last control, Shift+Tab before the first, out
   * of the mail's frame) it goes round to the other end; from outside it goes to the edge's own end.
   */
  wrap(event: FocusEvent, end: boolean): void {
    const from = event.relatedTarget as Node | null;
    const all = [...this.host.querySelectorAll<HTMLElement>('.rd-panel :is(button:enabled, a, iframe)')].filter((el) => el.getClientRects().length);
    (end === (!from || this.host.contains(from)) ? all[0] : all.at(-1))?.focus();
  }

  shownPicture(id: number): void {
    if (!this.loaded().has(id)) this.loaded.update((set) => new Set(set).add(id));
  }

  /** A document: saved as the chat's tiles save it (in the ERP app the host's own viewer). */
  async download(file: InboxAttachment): Promise<void> {
    if (this.saving() !== null) return;
    this.saving.set(file.id);
    try {
      saveBlob(await this.inbox.attachment(file.id), file.fileName);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De bijlage kon niet worden opgehaald.'), 'err');
    } finally {
      this.saving.set(null);
    }
  }

  /** A long press or right-click on a document: Delen and Downloaden. */
  fileMenu(file: InboxAttachment, at: Element | { x: number; y: number }): void {
    void this.fileShare.menu(file, at, () => void this.download(file));
  }

  pdf(file: InboxAttachment): boolean {
    return isPdf(file);
  }

  /** A PDF whose first page the server makes (capability `thumbs`): its tile shows that page above the name (not once refused). */
  paged(file: InboxAttachment): boolean {
    return isPdf(file) && !!file.thumb && this.media.thumbs() && !this.media.refused(file);
  }

  /** The name whole, or cut in the middle when the tile's two lines do not hold it, so the extension stays ("Offerte ENR…Dome.pdf"). */
  name(file: InboxAttachment): string {
    return middleCut(file.fileName, this.room().get(file.id) ?? 1e3);
  }

  /**
   * Measures each document name in its tile (a hidden copy of the name, unclamped): the whole name when two lines hold
   * it, else the longest middle cut that fits. A name row is 72 high when its name, or one beside it in its row, takes
   * two lines (56 otherwise), so the tiles of a row line up.
   */
  private fit(): void {
    const names = [...this.host.querySelectorAll<HTMLElement>('.rd-doc b')];
    const docs = this.docs();
    const key = docs.map((file, i) => `${file.id}:${names[i]?.clientWidth}`).join();
    if (!names.length || names.length !== docs.length || key === this.fitted) return;
    this.fitted = key;
    const columns = getComputedStyle(names[0].closest('ul')!).gridTemplateColumns.split(' ').length;
    const room = new Map<number, number>();
    const two = docs.map((file, i) => {
      const b = names[i];
      /* A plain <b> beside it: the name's own font, no clamp. */
      const probe = document.createElement('b');
      probe.style.cssText = `position:absolute;visibility:hidden;display:block;width:${b.clientWidth}px`;
      b.after(probe);
      const line = parseFloat(getComputedStyle(b).lineHeight);
      const lines = (most: number): number => { probe.textContent = middleCut(file.fileName, most); return Math.round(probe.scrollHeight / line); };
      let most = file.fileName.length;
      if (lines(most) > 2) {
        let low = 8;
        let high = most - 1;
        while (low < high) { const mid = (low + high + 1) >> 1; if (lines(mid) > 2) high = mid - 1; else low = mid; }
        most = low;
      }
      room.set(file.id, most);
      const wraps = lines(most) > 1;
      probe.remove();
      return wraps;
    });
    this.room.set(room);
    this.tall.set(new Set(docs.map((_, i) => i).filter((i) => two.slice(i - (i % columns), i - (i % columns) + columns).includes(true))));
  }

  /** "PDF · 184 kB". */
  meta(file: InboxAttachment): string {
    return [fileTypeLabel(file.fileName, file.mimeType), formatBytes(file.sizeBytes)].filter(Boolean).join(' · ');
  }

  private async load(id: number): Promise<void> {
    this.fetching = id;
    this.failed.set(false);
    try {
      const answer = await this.chats.bodies([id]);
      const whole = answer.items.find((item) => item.id === id);
      if (this.gone || this.mail().id !== id) return;
      if (whole) this.fetched.set({ ...whole, unsubscribeUrl: whole.unsubscribeUrl ?? this.mail().unsubscribeUrl });
      else this.failed.set(true);
    } catch {
      if (!this.gone && this.mail().id === id) this.failed.set(true);
    } finally {
      if (this.fetching === id) this.fetching = null;
    }
  }

  private putThumb(mailId: number, fileId: number, url: string | null): void {
    if (!url || this.gone || this.shown().id !== mailId || this.thumbs().get(fileId) === url) return;
    this.thumbs.update((map) => new Map(map).set(fileId, url));
  }

  /* ------------------------------------------------------------ touch: down on the bar, back from the left edge */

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
    if (event.pointerType !== 'touch' || this.drag || this.leaving() || this.galleryAt() !== null) return;
    const panel = event.currentTarget as HTMLElement;
    const box = panel.getBoundingClientRect();
    const target = event.target as Element | null;
    /* The back gesture: one pane, from the left edge (the frame's own edge swipe must not take it: the reader goes, not the chat). */
    const edge = this.layout.panes() === 1 && event.clientX - box.left <= EDGE_PX;
    const onBar = !!target?.closest('.rd-bar') && !target.closest('button:not(.rd-who)');
    if (!edge && !onBar) return;
    if (edge) event.stopPropagation();
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, dx: 0, dy: 0, axis: null, edge, width: box.width, height: box.height };
    this.follow();
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    if (!drag.axis) {
      if (Math.max(Math.abs(drag.dx), Math.abs(drag.dy)) < AXIS_LOCK_PX) return;
      const axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? 'x' : 'y';
      /* From the edge only sideways counts; on the bar only down. */
      if ((drag.edge && (axis !== 'x' || drag.dx < 0)) || (!drag.edge && (axis !== 'y' || drag.dy < 0))) {
        this.drag = null;
        this.unfollow();
        return;
      }
      drag.axis = axis;
      this.host.setPointerCapture?.(event.pointerId);
      this.host.classList.add('is-dragging');
    }
    const along = drag.axis === 'x' ? Math.max(0, drag.dx) : Math.max(0, drag.dy);
    this.host.style.setProperty(drag.axis === 'x' ? '--rd-dx' : '--rd-dy', `${Math.round(along)}px`);
    this.host.style.setProperty('--rd-p', String(Math.min(1, along / (drag.axis === 'x' ? drag.width : drag.height))));
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.unfollow();
    if (!drag.axis) return;
    const time = Math.max(1, event.timeStamp - drag.at);
    const along = drag.axis === 'x' ? drag.dx : drag.dy;
    const goes = event.type === 'pointerup' && (drag.axis === 'x'
      ? along > drag.width * BACK_SHARE || along / time > BACK_SPEED
      : along > CLOSE_PX || along / time > CLOSE_SPEED);
    this.host.classList.remove('is-dragging');
    if (goes) {
      this.host.classList.toggle('is-sideways', drag.axis === 'x');
      this.host.classList.toggle('is-flung', drag.axis === 'y');
      this.close();
    } else {
      this.host.style.removeProperty('--rd-dx');
      this.host.style.removeProperty('--rd-dy');
      this.host.style.removeProperty('--rd-p');
    }
  }
}
