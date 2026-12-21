import {
  Directive, ElementRef, OnDestroy, afterNextRender, booleanAttribute, effect, inject, input, untracked,
} from '@angular/core';
import { DesktopViewport } from '../platform/desktop-viewport';
import { PhotoCache } from './photo-cache';
import type { PhotoRank, PhotoTicket } from './photo-cache';

/**
 * Shows a photo that sits behind the login.
 *
 * A plain src on an img tag cannot send an Authorization header, so the
 * bytes come through the shared photo queue and cache (photo-cache.ts):
 * the screen's text first, then what is on screen, at most a few at a time,
 * and a photo seen before at once. The place keeps a calm fill until the
 * photo fades in (not with reduced motion); its size comes from the place's
 * own CSS.
 *
 * Every image waits until it is on screen or near it. `appAuthEager` asks
 * without that (an image that never enters the viewport: hidden sources for
 * the 3D view, print copies); `appAuthFirst` - and every view that keeps its
 * size or asks the original - is one he opened himself and skips the queue.
 * `appAuthLazy` is the default now and kept for older templates.
 */
@Directive({ selector: 'img[appAuthSrc]', host: { class: 'auth-img auth-img--wait' } })
export class AuthImage implements OnDestroy {
  private readonly element = inject<ElementRef<HTMLImageElement>>(ElementRef);
  private readonly cache = inject(PhotoCache);
  private readonly desktop = inject(DesktopViewport);

  readonly source = input.required<string | null>({ alias: 'appAuthSrc' });
  /** Small list cells only. Older APIs ignore the query flag and return their normal 480px image. */
  readonly thumbnail = input(false, { alias: 'appAuthThumbnail', transform: booleanAttribute });
  /** Lists default to small; viewers opt into medium or the untouched original. */
  readonly rendition = input<'small' | 'medium' | 'original'>('small', { alias: 'appAuthSize' });
  /**
   * A phone gets the small rendition even where medium is asked: lists stay
   * light. A view that exists to judge a photo ("Bekijk groot", the photo
   * sheet's stage) opts out and gets the asked rendition on every device.
   */
  readonly keepSize = input(false, { alias: 'appAuthKeepSize', transform: booleanAttribute });
  /** The default now: kept so older templates still compile. */
  readonly lazy = input(false, { alias: 'appAuthLazy', transform: booleanAttribute });
  /** Ask without waiting for the viewport (still after the screen's data). */
  readonly eager = input(false, { alias: 'appAuthEager', transform: booleanAttribute });
  /** He opened this photo himself: no queue, no waiting. */
  readonly first = input(false, { alias: 'appAuthFirst', transform: booleanAttribute });

  private url: string | null = null;
  private ticket: PhotoTicket | null = null;
  /** Object URLs this image holds in the cache: the photo, and a smaller one shown meanwhile. */
  private shown: string | null = null;
  private stand: string | null = null;
  private visible = false;
  private near = false;
  private watched = false;
  /** The last photo that failed: asked again when the place is shown again. */
  private failed: [string, string | null] | null = null;

  constructor() {
    afterNextRender(() => {
      this.watched = true;
      this.cache.watch(this.element.nativeElement, (visible, near) => {
        this.visible = visible;
        this.near = near;
        if (this.ticket) this.cache.rerank(this.ticket, this.rank());
        else if (this.failed && (visible || near)) { const [url, small] = this.failed; this.failed = null; this.show(url, small); }
      });
    });

    effect(() => {
      const requested = this.rendition();
      const keep = this.keepSize();
      const size = renditionFor(requested, this.desktop.active(), keep);
      const source = screenPhotoUrl(this.source(), size);
      const url = this.thumbnail() && !keep && size === 'small' && source?.endsWith('/renditions/small')
        ? source + '?thumbnail=true' : source;
      const small = size === 'medium' ? screenPhotoUrl(this.source(), 'small') : null;
      this.eager(); this.first();
      untracked(() => this.show(url, small));
    });
  }

  ngOnDestroy(): void {
    if (this.watched) this.cache.unwatch(this.element.nativeElement);
    this.drop();
  }

  private rank(): PhotoRank {
    if (this.first() || this.keepSize() || this.rendition() === 'original') return 0;
    if (this.visible) return 1;
    return this.near || this.eager() ? 2 : 3;
  }

  private show(url: string | null, small: string | null): void {
    if (url === this.url) {
      if (this.ticket) this.cache.rerank(this.ticket, this.rank());
      return;
    }
    this.drop();
    this.failed = null;
    this.url = url;
    const image = this.element.nativeElement;
    if (!url) {
      image.removeAttribute('src');
      image.classList.remove('auth-img--wait', 'auth-img--in');
      return;
    }
    const known = this.cache.hold(url);
    if (known) {
      this.shown = known;
      this.put(known, false);
      return;
    }
    image.classList.add('auth-img--wait');
    /* A smaller copy already here stands in while the larger one comes. */
    const stand = small && small !== url ? this.cache.hold(small) : null;
    if (stand) { this.stand = stand; this.put(stand, false); } else image.removeAttribute('src');
    const ticket = this.cache.ask(url, this.rank());
    this.ticket = ticket;
    ticket.done.then(
      (objectUrl) => {
        if (this.ticket !== ticket) { this.cache.release(objectUrl); return; }
        this.ticket = null;
        this.shown = objectUrl;
        this.put(objectUrl, !this.stand);
        this.let(this.stand);
        this.stand = null;
      },
      () => {
        /* Not kept: the same place asks again when it is shown again. */
        if (this.ticket !== ticket) return;
        this.ticket = null;
        this.url = null;
        this.failed = [url, small];
      },
    );
  }

  private put(objectUrl: string, fade: boolean): void {
    const image = this.element.nativeElement;
    image.src = objectUrl;
    if (!fade || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      image.classList.remove('auth-img--wait', 'auth-img--in');
      return;
    }
    /* The fill stays under the photo until it has faded in. */
    image.classList.add('auth-img--in');
    /* A timer, not animationend: a place whose own CSS sets an animation never fires ours. */
    setTimeout(() => { if (image.src === objectUrl) image.classList.remove('auth-img--wait', 'auth-img--in'); }, 260);
  }

  private let(objectUrl: string | null): void {
    if (objectUrl) this.cache.release(objectUrl);
  }

  private drop(): void {
    if (this.ticket) this.cache.cancel(this.ticket);
    this.ticket = null;
    this.let(this.shown);
    this.let(this.stand);
    this.shown = this.stand = null;
    this.url = null;
  }
}

/** The rendition really fetched: a phone takes small for medium unless the image asked to keep its size. */
export function renditionFor(
  requested: 'small' | 'medium' | 'original',
  desktop: boolean,
  keepSize = false,
): 'small' | 'medium' | 'original' {
  return requested === 'medium' && !desktop && !keepSize ? 'small' : requested;
}

/** Only known ERP photo routes are transformed; downloads and unrelated media stay intact. */
export function screenPhotoUrl(url: string | null, size: 'small' | 'medium' | 'original'): string | null {
  if (!url || size === 'original') return url;
  const product = url.match(/^(.*\/api\/products\/\d+\/photos\/-?\d+)(?:\/renditions\/(?:small|medium))?(\?[^#]*)?$/);
  if (product) return `${product[1]}/renditions/${size}${product[2] ?? ''}`;
  const family = url.match(/^(.*\/api\/product-families\/\d+\/images\/\d+)\/(?:small|medium|large|original)(\?[^#]*)?$/);
  if (family) return `${family[1]}/${size}${family[2] ?? ''}`;
  return url;
}
