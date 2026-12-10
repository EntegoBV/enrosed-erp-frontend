import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import type { ChatMessage } from '../../core/api/chat-api';
import { InboxApi } from '../../core/api/inbox-api';
import { Icon } from '../../shared/icon';
import { MailMedia } from './chat/mail-media';
import { splitSignature } from './inbox-model';

/** A stretch of plain mail text: words, or a link the reader can follow. */
interface TextPart { text: string; url: string | null }

/** A plain-text mail as a bubble draws it: the words, and what waits behind "•••" (the signature, the quoted mail). */
interface PlainText { parts: TextPart[]; signature: string | null; quote: string | null }

/** The picture types a mail may show inline. */
const SAFE_PICTURE = /^image\/(png|jpeg|gif|webp)$/i;

const URL_IN_TEXT = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;

/** An attribute that points at a picture on another server: renamed until the reader asks for the pictures. */
const REMOTE_ATTRIBUTE = /\s(src|srcset|background)(\s*=\s*["']?\s*https?:)/gi;

/** The mail's HTML with every <img src/srcset> and `background` that points at another server renamed (data-ibx-…). */
function quietRemote(html: string): string {
  return html.replace(/<[a-z][^>]*\s(?:src|srcset|background)\s*=\s*["']?\s*https?:[^>]*>/gi, (tag) => tag.replace(REMOTE_ATTRIBUTE, ' data-ibx-$1$2'));
}

/** Plain text with its web addresses as links. */
function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), url: null });
    parts.push({ text: match[0], url: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), url: null });
  return parts;
}

/**
 * The text of one mail.
 *
 * Mail HTML is somebody else's page, so it never joins ours: the server strips it (no script, no form) and it is
 * drawn here in a frame without script rights and with its own content policy. That policy also keeps pictures on
 * other servers from loading until the reader asks: opening a mail then tells its sender nothing. The frame is as
 * tall as its text (no scroll inside a scroll) and a mail wider than the pane is scaled to fit, the way a phone
 * mail app does. Pictures that travel inside the mail (a logo in a signature) are fetched with our own login and
 * shown at once. The quoted earlier mail stays folded behind "•••". Plain-text mail is drawn as text, with its
 * links clickable.
 * In a chat a mail arrives as a shell first (round 7): its first words stand until the chat has asked for the body.
 * The frame itself is made only once the bubble came near the view (`near`; it then stays), and it is written again
 * only when the mail's HTML or the picture rule changed, never because the chat handed in a fresh object of the same
 * mail. In a bubble (`fit`) the frame is only as wide as its text wants to be, so a two-line answer makes a small
 * bubble; `sized` tells the chat each time the height settled, so it can keep its place.
 * Plain text is calm (round 8, Emre: "vol text"): runs of blank lines become one, and the signature folds behind the
 * same "•••" as the quote. `dutch` puts a Dutch reading in place of the mail's own text (the chat's "Vertalen"),
 * drawn the same calm way; the quote then stays out (it was not translated).
 * Round 9 (web-architecture 4.11): `whole` is the reader's mode. The mail is shown as it came: an HTML mail with its
 * quote and signature open from the start and no "•••"; a plain mail as `bodyText`, a blank line and `quotedText`, with
 * links; the frame as wide as the reader's column, a wider mail zoomed to fit. The frame itself is the same in both
 * modes: no script rights, its own content policy, other servers' pictures only after "Afbeeldingen tonen".
 */
@Component({
  selector: 'app-inbox-body',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.is-fit]': 'fit() && !whole() && drawn() && !!html() && dutch() === null', '[class.is-whole]': 'whole()' },
  template: `
    @let mail = message();
    @let own = dutch() === null || whole();
    @if (own && !mail.bodyLoaded) {
      <p class="ibx-body__text">{{ mail.snippet }}</p>
    } @else if (own && !mail.bodyReady) {
      <p class="ibx-body__text">{{ mail.snippet }}</p>
      <p class="ibx-body__note">De volledige tekst is niet uit de mailbox gelezen.</p>
    } @else if (own && html()) {
      @if (drawn()) {
        @if (remoteImages() && !imagesShown()) {
          <button class="ibx-body__chip" type="button" (click)="showImages.set(true)"><app-icon name="image" [size]="whole() ? 18 : 14" />Afbeeldingen tonen</button>
        }
        <iframe #frame class="ibx-body__frame" title="Tekst van het bericht" scrolling="no" referrerpolicy="no-referrer"
                sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" [style.height.px]="height()"></iframe>
        @if (mail.hasQuote && !whole()) {
          <button class="ibx-body__more" type="button" [attr.aria-expanded]="quoteOpen()" (click)="quoteOpen.set(!quoteOpen())"
                  [attr.aria-label]="quoteOpen() ? 'Eerdere berichten verbergen' : 'Eerdere berichten tonen'">•••</button>
        }
      } @else {
        <p class="ibx-body__text">{{ mail.snippet }}</p>
      }
    } @else if (whole()) {
      <!-- The reader: the mail as it came, its signature and the earlier mails included. -->
      @let all = wholeText();
      <p class="ibx-body__text">@for (part of all.parts; track $index) {@if (part.url) {<a [href]="part.url" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a>} @else {{{ part.text }}}}</p>
      @if (all.quote; as quote) {
        <p class="ibx-body__text ibx-body__text--quote">@for (part of quote; track $index) {@if (part.url) {<a [href]="part.url" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a>} @else {{{ part.text }}}}</p>
      }
    } @else {
      @let plain = text();
      <p class="ibx-body__text">@for (part of plain.parts; track $index) {@if (part.url) {<a [href]="part.url" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a>} @else {{{ part.text }}}}</p>
      @if (plain.signature || plain.quote) {
        <button class="ibx-body__more" type="button" [attr.aria-expanded]="quoteOpen()" (click)="quoteOpen.set(!quoteOpen())"
                [attr.aria-label]="quoteOpen() ? 'Rest van de mail verbergen' : 'Rest van de mail tonen'">•••</button>
        @if (quoteOpen()) {
          @if (plain.signature) { <p class="ibx-body__text ibx-body__text--sig">{{ plain.signature }}</p> }
          @if (plain.quote) { <p class="ibx-body__text ibx-body__text--quote">{{ plain.quote }}</p> }
        }
      }
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    /* A bubble wraps its text: the frame takes the width the text asks for (measured), never more than the bubble may be. */
    :host(.is-fit) { width: var(--ibx-fit, 420px); max-width: 100%; }
    .ibx-body__frame { display: block; width: 100%; border: 0; background: transparent; }
    .ibx-body__text { margin: 0; color: var(--ink); font-size: var(--ibx-body-size, 14.5px); line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
    .ibx-body__text a { color: var(--rose-dark); }
    .ibx-body__text--quote { margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--line-strong); color: var(--ink-2); }
    .ibx-body__text--sig { margin-top: 8px; color: var(--ink-2); }
    .ibx-body__note { margin: 8px 0 0; color: var(--muted); font-size: 12.5px; }
    .ibx-body__chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; margin: 0 0 10px; padding: 0 11px; border: 1px solid var(--line);
      border-radius: 999px; background: var(--surface); color: var(--ink-2); font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
    .ibx-body__more { display: inline-grid; place-items: center; height: 20px; margin-top: 8px; padding: 0 9px; border: 0; border-radius: 999px;
      background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink-2); font: inherit; font-size: 13px; font-weight: 800;
      letter-spacing: .08em; line-height: 1; cursor: pointer; }
    .ibx-body__more[aria-expanded='true'] { background: var(--rose-soft); color: var(--rose-dark); }
    .ibx-body__chip:focus-visible, .ibx-body__more:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    @media (hover: hover) { .ibx-body__chip:hover { border-color: var(--line-strong); } .ibx-body__more:hover { background: color-mix(in srgb, var(--ink) 13%, transparent); } }
    /* A phone: larger words, and both reach 44 px of touch through an invisible edge. */
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .ibx-body__chip { position: relative; height: 36px; padding: 0 14px; font-size: 14px; }
      .ibx-body__more { position: relative; height: 28px; padding: 0 14px; font-size: 15px; }
      .ibx-body__chip::after, .ibx-body__more::after { content: ''; position: absolute; inset: -8px -4px; }
    }
    /* The reader (whole): the mail app's sizes and colours (tokens on app-mail-app, with fallbacks), the quote as a quiet
       block under the words, "Afbeeldingen tonen" a capsule button (36 desk, 44 touch). */
    :host(.is-whole) .ibx-body__text { color: var(--em-c-ink, #1a1614); font-size: var(--em-fs-body, 14.5px); line-height: var(--em-lh-body, 20px); }
    :host(.is-whole) .ibx-body__text a { color: var(--em-c-accent, #1f7a4d); }
    :host(.is-whole) .ibx-body__text--quote { margin-top: var(--em-sp-16, 16px); padding-left: 12px; border-left: 3px solid var(--em-c-hairline-strong, #ddd5cb);
      color: var(--em-c-ink2, #4a423e); }
    :host(.is-whole) .ibx-body__note { color: var(--em-c-muted, #736a64); font-size: var(--em-fs-caption, 12px); line-height: var(--em-lh-caption, 16px); }
    :host(.is-whole) .ibx-body__chip { position: relative; gap: 6px; height: var(--em-sz-header-button, 36px); margin: 0 0 var(--em-sp-16, 16px); padding: 0 16px;
      border: 0; background: var(--em-c-tile-on-theirs, #f4f1ed); color: var(--em-c-ink2, #4a423e); font-size: var(--em-fs-sub, 13.5px); font-weight: 600;
      line-height: var(--em-lh-sub, 18px); transition: transform var(--em-t-press, 90ms) ease-out; }
    :host(.is-whole) .ibx-body__chip:active { transform: scale(var(--em-press-scale, .97)); }
    :host(.is-whole) .ibx-body__chip:focus-visible { outline-color: var(--em-c-accent, #1f7a4d); }
    @media (hover: hover) { :host(.is-whole) .ibx-body__chip:hover { border-color: transparent; background: var(--em-c-neutral-soft, #ece7e1); } }
  `,
})
export class InboxBody {
  private readonly api = inject(InboxApi);
  private readonly media = inject(MailMedia);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  readonly message = input.required<ChatMessage>();
  /** Inside a chat bubble: the frame is as wide as its text, so short mail makes a small bubble. */
  readonly fit = input(false);
  /** The bubble is near the view. An HTML mail gets its frame from then on; it is not taken away when the bubble leaves again. */
  readonly near = input(true);
  /** A Dutch reading to show in place of the mail's own text (plain, calm); null shows the mail itself. */
  readonly dutch = input<string | null>(null);
  /**
   * Round 9: the reader's mode (web-architecture 4.11). The mail whole, as it came: the earlier mails and the signature
   * open from the start, no "•••", no Dutch reading, the frame as wide as its column.
   */
  readonly whole = input(false);
  /** The height settled (first paint, a picture that arrived, a fold that opened). */
  readonly sized = output<void>();
  /** The width the text asks for, in px, once measured. */
  readonly fitWidth = signal<string | null>(null);

  /** The frame's height: that of its text. A first guess keeps the page from jumping far when the text arrives. */
  readonly height = signal(120);
  readonly showImages = signal(false);
  /** Asked for, or a mail the ERP made itself (a quote, an invoice): its pictures are our own, nobody counts the look. */
  readonly imagesShown = computed(() => this.showImages() || !!this.message().erpDocumentId);
  readonly quoteOpen = signal(false);
  /** The folded part (earlier mails) is open: asked for in a bubble, always in the reader. */
  private readonly unfolded = computed(() => this.whole() || this.quoteOpen());
  /**
   * True from the first time the bubble was near the view, and from then on. A latch read while the template is
   * drawn, so a mail that is near at its first paint has its frame in that paint and not one later.
   */
  readonly drawn = computed(() => {
    if (this.near()) this.wasNear = true;
    return this.wasNear;
  });
  private wasNear = false;

  /**
   * The mail's HTML once its body is here and readable, else null. A string, so the frame's effect below runs again
   * only when the text itself changed: a new object of the same mail (read meanwhile, a translation kept) writes nothing.
   */
  readonly html = computed(() => {
    const mail = this.message();
    return mail.bodyLoaded && mail.bodyReady ? mail.bodyHtml : null;
  });
  /**
   * Plain text as the bubble draws it: three line breaks or more are one blank line, the signature folds away with
   * the quote. A Dutch reading takes the mail's own text's place, without the quote.
   */
  readonly text = computed<PlainText>(() => {
    const dutch = this.dutch();
    const mail = this.message();
    const own = (dutch ?? mail.bodyText ?? mail.snippet ?? '').replace(/\r\n?/g, '\n').replace(/\n[ \t]*(?:\n[ \t]*){2,}/g, '\n\n').trim();
    const split = splitSignature(own);
    return { parts: linkify(split ? split.body : own), signature: split?.signature ?? null, quote: dutch === null ? mail.quotedText || null : null };
  });
  /**
   * The reader's plain text (whole): `bodyText` with its signature, then the earlier mails (`quotedText`) as a block of
   * their own (be-contract 3.2: "bodyText, then a blank line, then quotedText"). Runs of blank lines become one; no word goes.
   */
  readonly wholeText = computed<{ parts: TextPart[]; quote: TextPart[] | null }>(() => {
    const mail = this.message();
    const calm = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n[ \t]*(?:\n[ \t]*){2,}/g, '\n\n').trim();
    const quote = mail.quotedText ? calm(mail.quotedText) : '';
    return { parts: linkify(calm(mail.bodyText ?? mail.snippet ?? '')), quote: quote ? linkify(quote) : null };
  });
  /** True when the mail points at pictures on other servers, which stay away until asked for. */
  readonly remoteImages = computed(() => {
    const html = this.html() ?? '';
    return /<img\b[^>]*\ssrc\s*=\s*["']?https?:/i.test(html) || /url\(\s*["']?https?:/i.test(html) || /\sbackground\s*=\s*["']?https?:/i.test(html);
  });

  /** Blob addresses handed to inline pictures; released when the mail changes or leaves. */
  private objectUrls: string[] = [];
  private renderVersion = 0;
  private resize: ResizeObserver | null = null;
  private frameRequest = 0;

  constructor() {
    /* The frame's document: written when the frame is made, and again when the mail's HTML changes or pictures are allowed. */
    effect(() => {
      const frame = this.frame()?.nativeElement;
      const html = this.html();
      const images = this.imagesShown();
      if (!frame || !html) return;
      untracked(() => this.render(frame, html, images));
    });
    /* Folding the quote is a class on the frame's body, then the height follows. */
    effect(() => {
      const open = this.unfolded();
      const frame = this.frame()?.nativeElement;
      const body = frame?.contentDocument?.body;
      if (!body) return;
      body.classList.toggle('ibx-quote-open', open);
      untracked(() => this.measure());
    });
    afterNextRender(() => {
      if (!this.html()) this.sized.emit();
      /* The pane can change width (a resized window, an unfolded phone): the fit and the height follow. */
      if (typeof ResizeObserver === 'undefined') return;
      /* Measured on the next frame, never inside the observer's own round: a size it changes there would loop. */
      this.resize = new ResizeObserver(() => {
        cancelAnimationFrame(this.frameRequest);
        this.frameRequest = requestAnimationFrame(() => this.measure());
      });
      this.resize.observe(this.host.nativeElement);
    });
    inject(DestroyRef).onDestroy(() => {
      this.renderVersion++;
      cancelAnimationFrame(this.frameRequest);
      this.resize?.disconnect();
      this.releaseUrls();
    });
  }

  private render(frame: HTMLIFrameElement, html: string, images: boolean): void {
    const version = ++this.renderVersion;
    this.releaseUrls();
    const style = getComputedStyle(this.host.nativeElement);
    const ink = style.getPropertyValue('--ink').trim() || '#1a1614';
    const link = style.getPropertyValue('--ibx-link').trim() || style.getPropertyValue('--rose-dark').trim() || '#145c39';
    const line = style.getPropertyValue('--line-strong').trim() || '#d8d0c9';
    const size = style.getPropertyValue('--ibx-body-size').trim() || '14.5px';
    const leading = style.getPropertyValue('--ibx-body-lh').trim() || '1.55';
    const pictures = images ? "data: blob: https: http:" : 'data: blob:';
    /* Until they are asked for, pictures on other servers are not even named in the frame (no request, nothing for the
       content policy to refuse); the policy stays the lock for what this misses (a picture in CSS). */
    const shown = images ? html : quietRemote(html);
    frame.onload = () => {
      if (version !== this.renderVersion) return;
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.body?.classList.toggle('ibx-quote-open', this.unfolded());
      /* A key typed after a click into the mail stays in the frame's own document: the reader passes Esc on to the page,
         where the reader and the gallery close on it. Our listener, added from outside: the frame still runs no script. */
      if (this.whole()) doc.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') this.host.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      /* Pictures arrive after the text: every one that loads can change the height. */
      doc.addEventListener('load', () => this.measure(), true);
      this.measure();
      void this.inlinePictures(doc, version);
    };
    /* The text starts at the frame's top and ends at its foot, like a plain-text mail: the first block's top margin and
       the last shown block's bottom margin (before the folded quote) go, also inside a wrapper or two (our own sent
       mail is div > p, its signature div > p). */
    const first = 'body>:first-child';
    const last = ':is(body>:last-child:not([data-inbox-quote]),body>:has(+[data-inbox-quote]))';
    frame.srcdoc = `<!doctype html><html lang="und"><head><meta charset="utf-8">`
      + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${pictures}; style-src 'unsafe-inline'; font-src data:">`
      + `<meta name="referrer" content="no-referrer"><base target="_blank"><style>`
      + `html{color-scheme:light}body{display:flow-root;margin:0;padding:0;color:${ink};font:${size}/${leading} -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}`
      + `${first},${first}>:first-child,${first}>:first-child>:first-child{margin-top:0}`
      + `${last},${last}>:last-child,${last}>:last-child>:last-child{margin-bottom:0}`
      + `img{max-width:100%;height:auto}a{color:${link}}pre{white-space:pre-wrap}table{max-width:100%}`
      + `blockquote{margin:0 0 0 .8ex;padding-left:1ex;border-left:2px solid ${line}}`
      + `[data-inbox-quote]{display:none}body.ibx-quote-open [data-inbox-quote]{display:block;margin-top:10px}`
      + `img[data-inbox-cid]:not([src]){display:none}`
      + `</style></head><body>${shown}</body></html>`;
  }

  /** Fits a mail wider than the pane and makes the frame as tall as the text. */
  private measure(): void {
    const frame = this.frame()?.nativeElement;
    const doc = frame?.contentDocument;
    const body = doc?.body;
    if (!frame || !doc || !body) return;
    body.style.zoom = '';
    if (this.fit() && !this.whole()) {
      /* What the text would take on one line, capped by CSS at what the bubble may be: the frame follows at once. */
      body.style.width = 'max-content';
      const natural = Math.ceil(body.getBoundingClientRect().width) + 1;
      body.style.width = '';
      const width = `${Math.max(72, natural)}px`;
      if (this.fitWidth() !== width) {
        this.fitWidth.set(width);
        this.host.nativeElement.style.setProperty('--ibx-fit', width);
      }
    }
    const available = frame.clientWidth;
    if (available <= 0) return;
    const needed = doc.documentElement.scrollWidth;
    /* The reader fits a wide mail whole (a newsletter of 2,000 px on a phone too); a bubble keeps a floor of 30 %. */
    if (needed > available + 1) body.style.zoom = String(Math.max(this.whole() ? 0.1 : 0.3, available / needed));
    const height = Math.ceil(body.getBoundingClientRect().height);
    if (height > 0 && Math.abs(height - this.height()) >= 1) {
      this.height.set(height);
      queueMicrotask(() => this.sized.emit());
    }
  }

  /** Pictures inside the mail: fetched with our login, shown from memory. */
  private async inlinePictures(doc: Document, version: number): Promise<void> {
    const pictures = Array.from(doc.querySelectorAll<HTMLImageElement>('img[data-inbox-cid]'));
    await Promise.all(pictures.map(async (picture) => {
      const id = Number(picture.getAttribute('data-inbox-cid'));
      if (!Number.isFinite(id) || id <= 0) return;
      /* A picture the mail lists: through MailMedia (one read for the bubble and the reader, three at a time, the same
         lock on the type; the URL is MailMedia's to keep and to revoke). */
      const file = this.message().attachments.find((attachment) => attachment.id === id);
      if (file) {
        const url = await this.media.full(file);
        if (url && version === this.renderVersion) picture.src = url;
        return;
      }
      try {
        const blob = await this.api.attachment(id);
        if (version !== this.renderVersion) return;
        /* Only plain pictures are drawn: a blob address belongs to our own origin, so an SVG or HTML "picture" opened
           in a tab of its own would run as us. The server sends such files as a download; this is the second lock. */
        if (!SAFE_PICTURE.test(blob.type)) return;
        const url = URL.createObjectURL(blob);
        this.objectUrls.push(url);
        picture.src = url;
      } catch { /* a logo that does not load is not worth a message */ }
    }));
  }

  private releaseUrls(): void {
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls = [];
  }
}
