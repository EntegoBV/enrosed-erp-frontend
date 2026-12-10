import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import type { ChatMessage } from '../../core/api/chat-api';
import { InboxApi } from '../../core/api/inbox-api';
import { MailMedia } from './chat/mail-media';
import { MailIcon } from './ui/mail-icon';

/** A stretch of plain mail text: words, or a link the reader can follow. */
interface TextPart { text: string; url: string | null }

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
 * The text of one mail, whole, as it came: the reader's body (web-architecture 4.11). The chat's bubbles draw the
 * mail's own words themselves (chat/thread-model.ts); this is the original behind "Volledige mail".
 *
 * Mail HTML is somebody else's page, so it never joins ours: the server strips it (no script, no form) and it is
 * drawn here in a frame without script rights and with its own content policy. That policy also keeps pictures on
 * other servers from loading until the reader asks ("Afbeeldingen tonen"): opening a mail then tells its sender
 * nothing. The frame is as tall as its text (no scroll inside a scroll) and a mail wider than the column is zoomed to
 * fit whole, the way a phone mail app does. Pictures that travel inside the mail (a logo in a signature) are fetched
 * with our own login and shown at once. The earlier mails and the signature are open from the start.
 * A plain-text mail is `bodyText`, then the earlier mails (`quotedText`) as a quiet block of their own, with links.
 * A mail whose body was never read from the mailbox shows its first words.
 */
@Component({
  selector: 'app-inbox-body',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  template: `
    @let mail = message();
    @if (!mail.bodyLoaded) {
      <p class="ibx-body__text">{{ mail.snippet }}</p>
    } @else if (!mail.bodyReady) {
      <p class="ibx-body__text">{{ mail.snippet }}</p>
      <p class="ibx-body__note">De volledige tekst is niet uit de mailbox gelezen.</p>
    } @else if (html()) {
      @if (remoteImages() && !imagesShown()) {
        <button class="ibx-body__chip" type="button" (click)="showImages.set(true)"><app-mail-icon name="image" [size]="18" />Afbeeldingen tonen</button>
      }
      <iframe #frame class="ibx-body__frame" title="Tekst van het bericht" scrolling="no" referrerpolicy="no-referrer"
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" [style.height.px]="height()"></iframe>
    } @else {
      @let all = wholeText();
      <p class="ibx-body__text">@for (part of all.parts; track $index) {@if (part.url) {<a [href]="part.url" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a>} @else {{{ part.text }}}}</p>
      @if (all.quote; as quote) {
        <p class="ibx-body__text ibx-body__text--quote">@for (part of quote; track $index) {@if (part.url) {<a [href]="part.url" target="_blank" rel="noopener noreferrer nofollow">{{ part.text }}</a>} @else {{{ part.text }}}}</p>
      }
    }
  `,
  /* The mail app's sizes and colours (tokens on app-mail-app, with fallbacks); "Afbeeldingen tonen" a capsule button
     (36 desk, 44 touch: the token's height). */
  styles: `
    :host { display: block; min-width: 0; }
    .ibx-body__frame { display: block; width: 100%; border: 0; background: transparent; }
    .ibx-body__text { margin: 0; color: var(--em-c-ink, #1a1614); font-size: var(--em-fs-body, 14.5px); line-height: var(--em-lh-body, 20px);
      white-space: pre-wrap; overflow-wrap: anywhere; }
    .ibx-body__text a { color: var(--em-c-accent, #1f7a4d); }
    .ibx-body__text--quote { margin-top: var(--em-sp-16, 16px); padding-left: 12px; border-left: 3px solid var(--em-c-hairline-strong, #ddd5cb);
      color: var(--em-c-ink2, #4a423e); }
    .ibx-body__note { margin: 8px 0 0; color: var(--em-c-muted, #736a64); font-size: var(--em-fs-caption, 12px); line-height: var(--em-lh-caption, 16px); }
    .ibx-body__chip { display: inline-flex; align-items: center; gap: 6px; height: var(--em-sz-header-button, 36px); margin: 0 0 var(--em-sp-16, 16px); padding: 0 16px;
      border: 0; border-radius: 999px; background: var(--em-c-tile-on-theirs, #f4f1ed); color: var(--em-c-ink2, #4a423e); font: inherit;
      font-size: var(--em-fs-sub, 13.5px); font-weight: 600; line-height: var(--em-lh-sub, 18px); cursor: pointer; transition: transform var(--em-t-press, 90ms) ease-out; }
    .ibx-body__chip:active { transform: scale(var(--em-press-scale, .97)); }
    .ibx-body__chip:focus-visible { outline: 2px solid var(--em-c-accent, #1f7a4d); outline-offset: 2px; }
    @media (hover: hover) { .ibx-body__chip:hover { background: var(--em-c-neutral-soft, #ece7e1); } }
  `,
})
export class InboxBody {
  private readonly api = inject(InboxApi);
  private readonly media = inject(MailMedia);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  readonly message = input.required<ChatMessage>();

  /** The frame's height: that of its text. A first guess keeps the page from jumping far when the text arrives. */
  readonly height = signal(120);
  readonly showImages = signal(false);
  /** Asked for, or a mail the ERP made itself (a quote, an invoice): its pictures are our own, nobody counts the look. */
  readonly imagesShown = computed(() => this.showImages() || !!this.message().erpDocumentId);

  /**
   * The mail's HTML once its body is here and readable, else null. A string, so the frame's effect below runs again
   * only when the text itself changed: a new object of the same mail (read meanwhile, a translation kept) writes nothing.
   */
  readonly html = computed(() => {
    const mail = this.message();
    return mail.bodyLoaded && mail.bodyReady ? mail.bodyHtml : null;
  });
  /**
   * The plain text: `bodyText` with its signature, then the earlier mails (`quotedText`) as a block of their own
   * (be-contract 3.2: "bodyText, then a blank line, then quotedText"). Runs of blank lines become one; no word goes.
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
    afterNextRender(() => {
      /* The column can change width (a resized window, an unfolded phone): the zoom and the height follow. */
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
      /* A key typed after a click into the mail stays in the frame's own document: the reader passes Esc on to the page,
         where the reader and the gallery close on it. Our listener, added from outside: the frame still runs no script. */
      doc.addEventListener('keydown', (event) => {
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
      + `[data-inbox-quote]{display:block;margin-top:10px}`
      + `img[data-inbox-cid]:not([src]){display:none}`
      + `</style></head><body>${shown}</body></html>`;
  }

  /** Fits a mail wider than the column (zoomed to fit whole) and makes the frame as tall as the text. */
  private measure(): void {
    const frame = this.frame()?.nativeElement;
    const doc = frame?.contentDocument;
    const body = doc?.body;
    if (!frame || !doc || !body) return;
    body.style.zoom = '';
    const available = frame.clientWidth;
    if (available <= 0) return;
    const needed = doc.documentElement.scrollWidth;
    if (needed > available + 1) body.style.zoom = String(Math.max(0.1, available / needed));
    const height = Math.ceil(body.getBoundingClientRect().height);
    if (height > 0 && Math.abs(height - this.height()) >= 1) this.height.set(height);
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
