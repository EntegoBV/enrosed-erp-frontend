import { Injectable, inject, signal } from '@angular/core';
import { ErpAiApi } from './erp-ai-api';

/** How long one answer of GET /api/erp-ai/status holds (a key set or switched off on the server shows within this). */
const HOLD_MS = 10 * 60_000;

/**
 * Whether the ERP can ask Claude (GET /api/erp-ai/status): the question fields on Analyses and Home, ⌘K and "Uitleg"
 * show only then. One call per ten minutes for the whole app; an older server (404) or a failed call reads as no.
 * Only lazy screens inject it, so it never reaches the first bundle.
 */
@Injectable({ providedIn: 'root' })
export class ErpAiStatus {
  private readonly api = inject(ErpAiApi);
  /** null until the first answer. */
  readonly available = signal<boolean | null>(null);
  private pending: Promise<boolean> | null = null;
  private checkedAt = 0;

  check(): Promise<boolean> {
    if (this.pending && Date.now() - this.checkedAt < HOLD_MS) return this.pending;
    this.checkedAt = Date.now();
    this.pending = this.api.status()
      .then((answer) => answer?.available === true)
      .catch(() => false)
      .then((available) => { this.available.set(available); return available; });
    return this.pending;
  }

  /** The server answered 404 to an AI call: it has no AI (yet); ask again after the hold. */
  markUnavailable(): void {
    this.available.set(false);
    this.pending = Promise.resolve(false);
    this.checkedAt = Date.now();
  }
}
