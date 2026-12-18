import { Injectable, inject, signal } from '@angular/core';
import { ChatApi, errorCodeOf, type ChatFile, type ChatKey, type ChatMessage } from '../../../core/api/chat-api';
import { readableFailure } from '../../../core/api/errors';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { MailStore } from '../mail-store';

/** Only these become a URL of our own origin (the lock of inbox-body.ts's SAFE_PICTURE); the server's thumbnails are JPEG. */
const SAFE_PICTURE = /^image\/(png|jpeg|gif|webp)$/i;
/** Without thumbnails a picture is read whole only up to this size; a larger one is a tile. */
const WHOLE_MOST = 2 * 1024 * 1024;
/** At most this many reads at a time (Gmail's limit per mailbox) and this many URLs kept (the least recently used is revoked). */
const READS = 3;
const KEPT = 120;
/** A 409 BUSY (Gmail busy, the mailbox to be connected again) is asked again after these waits, then given up for now. */
const BUSY_WAITS_MS = [2500, 8000];
/** The chat's pictures for the gallery: at most this many pages of GET /chat/files. */
const FILE_PAGES = 3;

/** How a read ended when it gave no picture: for good (a tile from now on) or for now (asked again on the next call). */
type Failure = 'final' | 'later';

/**
 * The bytes of pictures in a chat as object URLs (round 9, web-architecture 4.10).
 *
 * - `thumb(file, size)`: with the capability `thumbs` and `file.thumb` the server's JPEG thumbnail (`s` 320 px for grids
 *   and tiles, a PDF's first page included; `m` 960 px for a single picture and the gallery's first paint); without it
 *   the whole picture when it is png, jpeg, gif or webp and at most 2 MB; else null (a tile). A thumbnail refused for
 *   good (404 `NO_THUMB`) falls back the same way: the whole picture when it may be read whole, else the file is
 *   `refused` from then on and `pictured` turns false (a document tile; a PDF without its page).
 * - `full(file)`: the whole picture (png, jpeg, gif, webp), else null. Asked first in the line: someone looks at it.
 * - `pictured(file)`: whether a file is drawn as a picture (grid, gallery) or as a document tile; `refused(file)`: no
 *   picture of it can be shown (a signal underneath: views that read either follow it).
 * - `chatPictures(key, mails)`: a chat's pictures for the gallery, oldest first (with `fast` from GET /chat/files).
 *
 * The bytes are read with the app's HttpClient (an <img> cannot carry the login), three at a time; 120 URLs are kept and
 * the least recently used one is revoked when a new one comes. A 404 (`NO_THUMB`, or the file is gone) is final for
 * the session: the same call answers null at once. A 409 `BUSY` is asked again twice (2.5 s, 8 s later), then left
 * for the next call. Only png, jpeg, gif and webp ever become a URL (a blob URL is our own origin: an SVG or an HTML
 * "picture" opened in a tab of its own would run as us); the type is read from the answer, not from the file's name.
 */
@Injectable({ providedIn: 'root' })
export class MailMedia {
  private readonly api = inject(InboxApi);
  private readonly chats = inject(ChatApi);
  private readonly store = inject(MailStore);
  /** Every read that was asked, by key (`ts12`, `tm12` thumbnails, `f12` the whole file): its URL, or null. */
  private readonly urls = new Map<string, Promise<string | null>>();
  /** The URLs that exist now, least recently used first. */
  private readonly made = new Map<string, string>();
  /** The bytes behind each URL that exists now, so a picture on screen can go to the share sheet in the same tap. */
  private readonly blobs = new Map<string, Blob>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  /** Files no picture of which can be shown (a refused thumbnail, no whole picture to fall back on). */
  private readonly none = signal<ReadonlySet<number>>(new Set());

  /** The bytes of a URL this cache made and still holds (null once revoked). */
  blobOf(url: string): Blob | null {
    return this.blobs.get(url) ?? null;
  }

  thumb(file: InboxAttachment, size: 's' | 'm'): Promise<string | null> {
    if (!this.store.can('thumbs') || !file.thumb) return this.plain(file) ? this.whole(file, false) : Promise.resolve(null);
    const key = `t${size}${file.id}`;
    /* A null that stays known is final (NO_THUMB, not a picture): the whole picture, or nothing for good. */
    return this.url(key, () => this.api.thumbnail(file.id, size), false).then((url) => (url || !this.urls.has(key) ? url : this.fallback(file)));
  }

  full(file: InboxAttachment): Promise<string | null> {
    if (!SAFE_PICTURE.test(file.mimeType)) return Promise.resolve(null);
    return this.whole(file, true);
  }

  /** The server makes thumbnails (capability `thumbs`; read inside a computed to follow it). */
  thumbs(): boolean {
    return this.store.can('thumbs');
  }

  /** A picture the app can show (a grid cell, the gallery) rather than a document tile; never an inline picture. */
  pictured(file: InboxAttachment): boolean {
    if (file.inline || !/^image\//i.test(file.mimeType) || this.refused(file)) return false;
    return (this.store.can('thumbs') && !!file.thumb) || this.plain(file);
  }

  /** No picture of this file can be shown: its thumbnail was refused for good and it may not be read whole. */
  refused(file: InboxAttachment): boolean {
    return this.none().has(file.id);
  }

  /**
   * A chat's pictures for the gallery, oldest first: with the capability `fast` every real file of the chat's stored
   * mails (GET /chat/files, up to three pages), else the pictures of the mails read in. Inline pictures are never listed.
   */
  async chatPictures(key: ChatKey, mails: readonly ChatMessage[]): Promise<InboxAttachment[]> {
    if (this.store.can('fast')) {
      try {
        const files: InboxAttachment[] = [];
        let before: string | null = null;
        for (let page = 0; page < FILE_PAGES; page++) {
          const answer: { items: ChatFile[]; nextCursor: string | null } = await this.chats.chatFiles(key, { before, limit: 100 });
          for (const file of answer.items) {
            files.push({ id: file.id, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes, inline: false,
              width: file.width, height: file.height, thumb: file.thumb });
          }
          before = answer.nextCursor;
          if (!before) break;
        }
        return files.filter((file) => this.pictured(file)).reverse();
      } catch { /* the mails read in, below */ }
    }
    return mails.flatMap((mail) => mail.attachments.filter((file) => this.pictured(file)));
  }

  /** Png, jpeg, gif or webp of at most 2 MB: may be read whole for a cell. */
  private plain(file: InboxAttachment): boolean {
    return SAFE_PICTURE.test(file.mimeType) && file.sizeBytes <= WHOLE_MOST;
  }

  /** After a final refusal of a thumbnail: the whole picture; when that cannot be (or ends final too) the file is refused. */
  private async fallback(file: InboxAttachment): Promise<string | null> {
    const url = this.plain(file) ? await this.whole(file, false) : null;
    if (!url && (!this.plain(file) || this.urls.has(`f${file.id}`))) this.none.update((set) => new Set(set).add(file.id));
    return url;
  }

  /** The whole picture; the gallery's reads go first in the line. */
  private whole(file: InboxAttachment, urgent: boolean): Promise<string | null> {
    return this.url(`f${file.id}`, () => this.api.attachment(file.id, { cache: this.store.can('fast') }), urgent);
  }

  private url(key: string, read: () => Promise<Blob>, urgent: boolean): Promise<string | null> {
    const known = this.urls.get(key);
    if (known) {
      const made = this.made.get(key);
      /* Used again: it is the most recent now, the last to be revoked. */
      if (made !== undefined) { this.made.delete(key); this.made.set(key, made); }
      return known;
    }
    const asked: Promise<string | null> = this.fetch(read, urgent).then((blob) => {
      /* The type the server answered decides, never the name: anything else stays bytes, never a URL. */
      if (!SAFE_PICTURE.test(blob.type) || this.urls.get(key) !== asked) return null;
      const url = URL.createObjectURL(blob);
      this.made.set(key, url);
      this.blobs.set(url, blob);
      this.trim();
      return url;
    }, async (failure: unknown) => {
      if (await this.failure(failure) === 'later' && this.urls.get(key) === asked) this.urls.delete(key);
      return null;
    });
    this.urls.set(key, asked);
    return asked;
  }

  /** One read in its turn; a BUSY answer waits and goes again (twice), letting the others through meanwhile. */
  private async fetch(read: () => Promise<Blob>, urgent: boolean): Promise<Blob> {
    for (let attempt = 0; ; attempt++) {
      await this.slot(urgent);
      let failure: unknown;
      try {
        return await read();
      } catch (error: unknown) {
        failure = error;
      } finally {
        this.release();
      }
      const wait = BUSY_WAITS_MS[attempt];
      if (wait === undefined || (failure as { status?: number } | null)?.status !== 409 || errorCodeOf(await readableFailure(failure)) !== 'BUSY') throw failure;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  /** 404 (NO_THUMB, or the file is gone) is final; BUSY, THUMBS_OFF, the network or the server's own trouble: later. */
  private async failure(failure: unknown): Promise<Failure> {
    const status = (failure as { status?: number } | null)?.status;
    if (status === 404) return 'final';
    const code = errorCodeOf(await readableFailure(failure));
    return code === 'NO_THUMB' ? 'final' : 'later';
  }

  private slot(urgent: boolean): Promise<void> {
    if (this.running < READS) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const go = (): void => { this.running++; resolve(); };
      if (urgent) this.waiting.unshift(go);
      else this.waiting.push(go);
    });
  }

  private release(): void {
    this.running = Math.max(0, this.running - 1);
    this.waiting.shift()?.();
  }

  /** Over 120 URLs: the least recently used goes (revoked); a later call reads it again. */
  private trim(): void {
    while (this.made.size > KEPT) {
      const [key, url] = this.made.entries().next().value as [string, string];
      URL.revokeObjectURL(url);
      this.blobs.delete(url);
      this.made.delete(key);
      this.urls.delete(key);
    }
  }
}
