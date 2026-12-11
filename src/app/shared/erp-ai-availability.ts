import { Injectable, inject, signal } from '@angular/core';
import { ErpAiApi } from '../core/api/erp-ai-api';
import { messageOf } from '../core/api/errors';

/** A failed AI call in words: the server's own sentence (409, 413, 429), "kan nu niet" for a server without it (404). */
export function erpAiMessage(failure: unknown, fallback = 'De AI kon dit niet verwerken.'): string {
  const status = (failure as { status?: number } | null)?.status;
  if (status === 404) return 'De AI is nog niet beschikbaar op de server.';
  const message = messageOf(failure, fallback);
  return status === 409 && message.startsWith('Deze wijziging conflicteert') ? fallback : message;
}

/**
 * Whether the ERP's AI (GET /api/erp-ai/status) can be asked: one question per app session while it says yes, asked
 * again on the next check after a no (a key set later, a network hiccup). An older server answers 404: no.
 * The screens show their AI buttons only once this says yes.
 */
@Injectable({ providedIn: 'root' })
export class ErpAiAvailability {
  private readonly api = inject(ErpAiApi);
  /** null until the first answer. */
  readonly available = signal<boolean | null>(null);
  private request: Promise<boolean> | null = null;

  check(): Promise<boolean> {
    this.request ??= this.api.status()
      .then((status) => status?.available === true, () => false)
      .then((available) => {
        this.available.set(available);
        if (!available) this.request = null;
        return available;
      });
    return this.request;
  }
}
