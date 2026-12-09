import { Injectable, inject } from '@angular/core';
import type { InboxAttachment } from '../../../core/api/inbox-api';
import { InboxApi } from '../../../core/api/inbox-api';
import { MailStore } from '../mail-store';

/** Only these become a URL of our own origin (the lock of inbox-body.ts's SAFE_PICTURE); the server's thumbnails are JPEG. */
const SAFE_PICTURE = /^image\/(png|jpeg|gif|webp)$/i;
/** Without thumbnails a picture is read whole only up to this size. */
const WHOLE_MOST = 2 * 1024 * 1024;
/** At most this many reads at a time (Gmail's limit per mailbox) and this many URLs kept (the oldest is revoked). */
const READS = 3;
const KEPT = 120;

/**
 * The bytes of pictures in a chat as object URLs (round 9, web-architecture 4.10). STUB of wave 1 with its final
 * interface: web-reader fills it (BUSY retries, NO_THUMB tiles, the gallery's first paint). What it does already:
 * - `thumb(file, size)`: with the capability `thumbs` the server's thumbnail (`s` 320 px, `m` 960 px); without it the
 *   whole picture when it is png, jpeg, gif or webp and at most 2 MB; else null (a tile).
 * - `full(file)`: the whole picture (png, jpeg, gif, webp), else null.
 * The bytes are read with the app's HttpClient (an <img> cannot carry the login), three at a time; 120 URLs are kept,
 * the oldest revoked. Only safe picture types ever become a URL.
 */
@Injectable({ providedIn: 'root' })
export class MailMedia {
  private readonly api = inject(InboxApi);
  private readonly store = inject(MailStore);
  private readonly urls = new Map<string, Promise<string | null>>();
  private readonly made = new Map<string, string>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  thumb(file: InboxAttachment, size: 's' | 'm'): Promise<string | null> {
    if (this.store.can('thumbs') && file.thumb) return this.url(`t${size}${file.id}`, () => this.api.thumbnail(file.id, size));
    if (!SAFE_PICTURE.test(file.mimeType) || file.sizeBytes > WHOLE_MOST) return Promise.resolve(null);
    return this.full(file);
  }

  full(file: InboxAttachment): Promise<string | null> {
    if (!SAFE_PICTURE.test(file.mimeType)) return Promise.resolve(null);
    return this.url(`f${file.id}`, () => this.api.attachment(file.id, { cache: this.store.can('fast') }));
  }

  private url(key: string, read: () => Promise<Blob>): Promise<string | null> {
    const known = this.urls.get(key);
    if (known) return known;
    const made = this.slot().then(read).then((blob) => {
      if (!SAFE_PICTURE.test(blob.type)) return null;
      const url = URL.createObjectURL(blob);
      this.made.set(key, url);
      this.trim();
      return url;
    }).catch(() => {
      this.urls.delete(key);
      return null;
    }).finally(() => this.release());
    this.urls.set(key, made);
    return made;
  }

  private slot(): Promise<void> {
    if (this.running < READS) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.waiting.push(() => { this.running++; resolve(); }));
  }

  private release(): void {
    this.running = Math.max(0, this.running - 1);
    this.waiting.shift()?.();
  }

  private trim(): void {
    while (this.made.size > KEPT) {
      const [key, url] = this.made.entries().next().value as [string, string];
      URL.revokeObjectURL(url);
      this.made.delete(key);
      this.urls.delete(key);
    }
  }
}
