import { computed, signal } from '@angular/core';
import type { QuoteSendAiApi, QuoteText } from '../../core/api/quote-send-ai-api';

/** Only the customer text can become extraMessage. Source and reading stay in the open sheet. */
export interface DraftOrigin {
  language: string;
  /** The selected facts, or the user's own Dutch input. */
  facts?: string;
  settings?: string;
  source?: string;
}

type Reading =
  | { state: 'loading' | 'error' | 'changed' }
  | { state: 'ready'; text: string };

export class QuoteDraft {
  readonly text = signal('');
  readonly origin: DraftOrigin | null;
  private readonly reading = signal<{ source: string; result: Reading } | null>(null);
  readonly dutch = computed<Reading | null>(() => {
    const source = this.text().trim();
    if (!source || !this.origin || this.origin.language === 'nl') return null;
    const reading = this.reading();
    return reading?.source === source ? reading.result : { state: 'changed' };
  });

  constructor(readonly initial = '', origin: DraftOrigin | null = null, readonly fromFields = false) {
    this.text.set(initial);
    this.origin = origin;
  }

  keepDutch(source: string, text: string): void {
    if (source === this.text().trim() && text) this.reading.set({ source, result: { state: 'ready', text } });
  }

  /** Keep each request with its own version, even if a rewrite or undo finishes first. */
  async readInDutch(api: Pick<QuoteSendAiApi, 'translate'>): Promise<void> {
    const state = this.dutch()?.state;
    if (state !== 'changed' && state !== 'error') return;
    const source = this.text().trim();
    const pending = { source, result: { state: 'loading' } } as const;
    this.reading.set(pending);
    let result: Reading;
    try {
      const answer = await api.translate(source, 'nl');
      const text = answer.text.trim();
      result = text && !answer.truncated && answer.language === 'nl' ? { state: 'ready', text } : { state: 'error' };
    } catch {
      result = { state: 'error' };
    }
    if (this.reading() === pending) this.reading.set({ source, result });
  }

  /** Never replace a draft with a partial response or silently shorten a customer message. */
  static problem(answer: QuoteText): string | null {
    if (answer.truncated || !answer.text?.trim()) return 'Het antwoord is onvolledig. Probeer het opnieuw.';
    if (answer.text.trim().length > 4000) return 'Het bericht is langer dan 4.000 tekens. Kies een kortere tekst.';
    return null;
  }
}
