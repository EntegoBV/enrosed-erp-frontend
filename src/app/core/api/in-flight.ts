import { HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';

/**
 * Requests that have not answered yet: `writes` change something (a save, an
 * upload), `reads` only fetch. Plain fields, nothing renders from them: the
 * reload for a newer build (fresh-build-service.ts) and the one for a missing
 * chunk (reload-guard.ts) read them to stay out of a running save.
 *
 * `data` counts the reads that are not bytes (photos, files): the photo queue
 * (photo-cache.ts) waits for them. `wrote` moves when a staff change starts
 * and again when it ends (auth.interceptor.ts); the shared lists
 * (erp-lists.ts) and the photo cache forget what that change may touch.
 */
@Injectable({ providedIn: 'root' })
export class InFlight {
  reads = 0;
  writes = 0;
  data = 0;
  /** When the last data read started (ms). */
  dataAt = 0;
  /** Called when `data` drops to 0. */
  quiet: (() => void) | null = null;
  readonly wrote = signal(0);
  /** The URL of the change that last moved `wrote`. */
  wroteUrl = '';
  bump(url: string): void {
    this.wroteUrl = url;
    this.wrote.update((n) => n + 1);
  }
}

/** Counts every HttpClient request while it runs. */
export const inFlightInterceptor: HttpInterceptorFn = (request, next) => {
  const inFlight = inject(InFlight);
  const key = request.method === 'GET' || request.method === 'HEAD' ? 'reads' : 'writes';
  const data = key === 'reads' && request.responseType !== 'blob' && request.responseType !== 'arraybuffer';
  inFlight[key]++;
  if (data) { inFlight.data++; inFlight.dataAt = Date.now(); }
  return next(request).pipe(finalize(() => {
    inFlight[key] = Math.max(0, inFlight[key] - 1);
    if (data && !(inFlight.data = Math.max(0, inFlight.data - 1))) inFlight.quiet?.();
  }));
};
