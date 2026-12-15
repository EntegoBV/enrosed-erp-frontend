import { Injectable, effect, inject } from '@angular/core';
import { Auth } from './auth';
import { CatalogApi } from './catalog-api';
import { InFlight } from './in-flight';
import { DesktopViewport } from '../platform/desktop-viewport';

/*
 * The photos behind the login, for every <img appAuthSrc> at once (auth-image.ts).
 *
 * - One queue for all places: at most RUNNING fetches at a time. A photo
 *   waits until the screen's own data is in (no data read under way, or
 *   QUIET_AFTER_MS after the last one started, so a long poll never holds
 *   it) and the text has painted. What is on screen goes first, then what
 *   is near or asked eagerly; a photo out of reach loses its turn.
 * - A photo he opens himself (rank 0) skips the queue and waits for nothing.
 * - One object URL per photo, shared by every <img> showing it; a byte cap
 *   drops the least used photos nobody shows. Memory only; emptied on logout
 *   or another user (partners too; a photo still loading then is not kept),
 *   and per product, family or file after a change to it. Files (media-assets)
 *   keep one URL across versions, so they are kept only while shown.
 */

/** 0 = he opened it, 1 = on screen, 2 = near or eager, 3 = out of reach (waits). */
export type PhotoRank = 0 | 1 | 2 | 3;

export interface PhotoTicket {
  readonly url: string;
  rank: PhotoRank;
  /** Order in the queue; a ticket that comes back into reach goes to the back. */
  seq: number;
  settled: boolean;
  resolve(objectUrl: string): void;
  reject(failure: unknown): void;
}

interface Held { url: string; objectUrl: string; bytes: number; refs: number; used: number; orphan: boolean }

const RUNNING = 4;
const QUIET_AFTER_MS = 600;

@Injectable({ providedIn: 'root' })
export class PhotoCache {
  private readonly catalog = inject(CatalogApi);
  private readonly flight = inject(InFlight);
  private readonly cap = (inject(DesktopViewport).active() ? 48 : 24) * 1024 * 1024;
  private readonly held = new Map<string, Held>();
  /** Every object URL handed out, also those dropped by a logout or a change while shown (revoked once nobody shows them). */
  private readonly owners = new Map<string, Held>();
  private readonly queue: PhotoTicket[] = [];
  private readonly loading = new Map<string, Promise<Blob>>();
  private bytes = 0;
  private running = 0;
  private seq = 0;
  private painted = false;
  /** Moved by every sign-in or sign-out: a photo asked before it is never kept. */
  private epoch = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private frame = false;
  private readonly watchers = new Map<Element, (visible: boolean, near: boolean) => void>();
  private readonly seen = new Map<Element, { visible: boolean; near: boolean }>();
  private readonly onScreen = typeof IntersectionObserver === 'undefined' ? null
    : new IntersectionObserver((entries) => this.observed(entries, 'visible'), { rootMargin: '0px' });
  private readonly nearBy = typeof IntersectionObserver === 'undefined' ? null
    : new IntersectionObserver((entries) => this.observed(entries, 'near'), { rootMargin: '600px' });

  constructor() {
    /* The first paint of the app comes before any photo. */
    requestAnimationFrame(() => setTimeout(() => { this.painted = true; this.pump(); }));
    this.flight.quiet = () => this.soon();
    const auth = inject(Auth);
    let identity = auth.identity();
    effect(() => {
      const now = auth.identity();
      if (now !== identity) { identity = now; this.epoch++; this.loading.clear(); this.forget(() => true); }
    });
    let wrote = this.flight.wrote();
    effect(() => {
      const now = this.flight.wrote();
      if (now === wrote) return;
      wrote = now;
      /* A change to a product, family or file may replace its photos: drop that owner's copies. */
      const owner = this.flight.wroteUrl.match(/\/api\/(products|product-families|media|media-assets)\/(\d+)(?=[/?]|$)/);
      if (owner) this.forget((url) => url.includes(`/api/${owner[1]}/${owner[2]}/`));
    });
  }

  /* --------------------------------------------------------- viewport */

  /** Tells `seen` whenever the element enters or leaves the screen or its 600 px margin. */
  watch(element: Element, seen: (visible: boolean, near: boolean) => void): void {
    if (!this.onScreen || !this.nearBy) { seen(true, true); return; }
    this.watchers.set(element, seen);
    this.seen.set(element, { visible: false, near: false });
    this.onScreen.observe(element);
    this.nearBy.observe(element);
  }

  unwatch(element: Element): void {
    if (!this.watchers.delete(element)) return;
    this.seen.delete(element);
    this.onScreen?.unobserve(element);
    this.nearBy?.unobserve(element);
  }

  private observed(entries: IntersectionObserverEntry[], kind: 'visible' | 'near'): void {
    for (const entry of entries) {
      const state = this.seen.get(entry.target);
      if (!state) continue;
      state[kind] = entry.isIntersecting;
      this.watchers.get(entry.target)?.(state.visible, state.near);
    }
  }

  /* ------------------------------------------------------------ cache */

  /** The object URL of a photo already here (one more holder), or null. */
  hold(url: string): string | null {
    const held = this.held.get(url);
    if (!held) return null;
    held.refs++;
    held.used = Date.now();
    return held.objectUrl;
  }

  /** One holder less of that object URL; a photo nobody shows may go when the cap needs room. */
  release(objectUrl: string): void {
    const held = this.owners.get(objectUrl);
    if (!held) return;
    held.refs = Math.max(0, held.refs - 1);
    /* A file's URL stays the same across its versions: keep it only while shown, so a return asks again. */
    if (!held.orphan && held.refs === 0 && held.url.includes('/api/media-assets/')) { this.forget((url) => url === held.url); return; }
    if (!held.orphan) { this.trim(); return; }
    if (held.refs === 0) {
      URL.revokeObjectURL(objectUrl);
      this.owners.delete(objectUrl);
    }
  }

  /* ------------------------------------------------------------ queue */

  /** A ticket for a photo; it resolves with a held object URL (release it later). */
  ask(url: string, rank: PhotoRank): PhotoTicket & { done: Promise<string> } {
    let resolve!: (objectUrl: string) => void;
    let reject!: (failure: unknown) => void;
    const done = new Promise<string>((ok, fail) => { resolve = ok; reject = fail; });
    const ticket = { url, rank, seq: ++this.seq, settled: false, resolve, reject, done };
    if (rank === 0) this.start(ticket);
    else { this.queue.push(ticket); this.pump(); }
    return ticket;
  }

  /** A new place in the queue: on screen, near, or out of reach (which loses the turn). */
  rerank(ticket: PhotoTicket, rank: PhotoRank): void {
    if (ticket.settled || ticket.rank === rank) return;
    if (ticket.rank === 3) ticket.seq = ++this.seq;
    ticket.rank = rank;
    if (rank === 0 && this.queue.includes(ticket)) {
      this.queue.splice(this.queue.indexOf(ticket), 1);
      this.start(ticket);
      return;
    }
    this.pump();
  }

  /** The place is gone or wants another photo: a waiting ticket leaves the queue. */
  cancel(ticket: PhotoTicket): void {
    ticket.settled = true;
    const at = this.queue.indexOf(ticket);
    if (at >= 0) this.queue.splice(at, 1);
  }

  /** After the next frame: the text a data answer brought is painted first. */
  private soon(): void {
    if (this.frame) return;
    this.frame = true;
    requestAnimationFrame(() => setTimeout(() => { this.frame = false; this.pump(); }));
  }

  private open(): boolean {
    if (!this.painted) return false;
    if (this.flight.data === 0) return true;
    const wait = this.flight.dataAt + QUIET_AFTER_MS - Date.now();
    if (wait <= 0) return true;
    if (this.timer === null) this.timer = setTimeout(() => { this.timer = null; this.pump(); }, wait);
    return false;
  }

  private pump(): void {
    if (!this.queue.length || this.running >= RUNNING || !this.open()) return;
    while (this.running < RUNNING) {
      let next: PhotoTicket | null = null;
      for (const ticket of this.queue) {
        if (ticket.rank < 3 && (!next || ticket.rank < next.rank || (ticket.rank === next.rank && ticket.seq < next.seq))) next = ticket;
      }
      if (!next) return;
      this.queue.splice(this.queue.indexOf(next), 1);
      this.start(next);
    }
  }

  private start(ticket: PhotoTicket): void {
    const known = this.hold(ticket.url);
    if (known) { this.settle(ticket, known); return; }
    const counted = ticket.rank !== 0;
    if (counted) this.running++;
    let request = this.loading.get(ticket.url);
    if (!request) {
      request = this.catalog.photoBlob(ticket.url);
      this.loading.set(ticket.url, request);
      const url = ticket.url;
      const epoch = this.epoch;
      const own = request;
      void request.then((blob) => { if (epoch === this.epoch) this.store(url, blob); }, () => undefined)
        .finally(() => { if (this.loading.get(url) === own) this.loading.delete(url); });
    }
    request.then(
      () => {
        const objectUrl = this.hold(ticket.url);
        if (objectUrl) this.settle(ticket, objectUrl);
        else if (!ticket.settled) { ticket.settled = true; ticket.reject(new Error('photo dropped')); }
      },
      (failure: unknown) => { if (!ticket.settled) { ticket.settled = true; ticket.reject(failure); } },
    ).finally(() => {
      if (counted) this.running--;
      this.pump();
    });
  }

  /** A ticket cancelled meanwhile gives its hold back at once. */
  private settle(ticket: PhotoTicket, objectUrl: string): void {
    if (ticket.settled) { this.release(objectUrl); return; }
    ticket.settled = true;
    ticket.resolve(objectUrl);
  }

  private store(url: string, blob: Blob): void {
    if (this.held.has(url)) return;
    const held: Held = { url, objectUrl: URL.createObjectURL(blob), bytes: blob.size, refs: 0, used: Date.now(), orphan: false };
    this.held.set(url, held);
    this.owners.set(held.objectUrl, held);
    this.bytes += blob.size;
    this.trim();
  }

  private trim(): void {
    if (this.bytes <= this.cap) return;
    const idle = [...this.held].filter(([, held]) => held.refs === 0).sort((a, b) => a[1].used - b[1].used);
    for (const [url, held] of idle) {
      if (this.bytes <= this.cap) return;
      URL.revokeObjectURL(held.objectUrl);
      this.held.delete(url);
      this.owners.delete(held.objectUrl);
      this.bytes -= held.bytes;
    }
  }

  /** Drops the copies `which` names; shown ones stay until their place lets go. */
  private forget(which: (url: string) => boolean): void {
    for (const [url, held] of [...this.held]) {
      if (!which(url)) continue;
      this.held.delete(url);
      this.bytes -= held.bytes;
      held.orphan = true;
      if (held.refs === 0) { URL.revokeObjectURL(held.objectUrl); this.owners.delete(held.objectUrl); }
    }
  }
}
