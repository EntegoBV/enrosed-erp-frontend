import { computed, signal } from '@angular/core';
import type { SkuSuggestion, SkuSuggestionRequest } from '../../core/api/catalog-api';

/*
 * The SKU field of a copy or a new product (2027-01-01): a code chosen by AI as soon as the colour or size is known,
 * asked again when they change, and never over a code that was typed by hand. The server answers with a free code
 * always (its own rules make one without the AI); a failed request leaves the field empty and the server picks at saving.
 */
const PAUSE_MS = 700;

export class SkuSuggester {
  readonly busy = signal(false);
  readonly answer = signal<SkuSuggestion | null>(null);
  readonly failed = signal(false);
  private readonly typed = signal(false);
  private key: string | null = null;
  private version = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;

  /** `request` reads what is on screen now, null while there is too little to go by; `apply` fills the field. */
  constructor(
    private readonly ask: (request: SkuSuggestionRequest) => Promise<SkuSuggestion>,
    private readonly request: () => SkuSuggestionRequest | null,
    private readonly apply: (sku: string) => void,
  ) {}

  /** The line under the field; null when there is nothing to say. */
  readonly note = computed<string | null>(() => {
    if (this.busy()) return 'AI kiest een code…';
    if (this.typed()) return null;
    if (this.failed()) return 'Geen voorstel gekregen. Bij het opslaan komt er vanzelf een vrije code.';
    const answer = this.answer();
    if (!answer) return null;
    return answer.byAi ? `AI: ${answer.reason || 'past bij de andere codes.'}` : 'Automatisch gemaakt: model–maat–kleur.';
  });

  /** What the code depends on, as one text; null stops. A code that was proposed for something else goes at once. */
  follow(key: string | null): void {
    if (key === this.key) return;
    this.key = key;
    if (this.typed()) return;
    this.cancel();
    if (this.answer()) this.apply('');
    this.answer.set(null);
    this.failed.set(false);
    if (key === null) return;
    this.busy.set(true);
    this.timer = setTimeout(() => void this.run(), PAUSE_MS);
  }

  /** Typed by hand: it stays. An emptied field takes a proposal again. */
  type(value: string | null): void {
    this.cancel();
    this.answer.set(null);
    this.failed.set(false);
    this.typed.set(!!value?.trim());
  }

  /** The ✦ button: a proposal now, also over a typed code. */
  again(): void {
    this.cancel();
    this.typed.set(false);
    void this.run();
  }

  /** Before saving: what is still waiting or running is finished first. */
  async settle(): Promise<void> {
    if (this.timer !== null) void this.run();
    await this.running;
  }

  reset(): void {
    this.cancel();
    this.key = null;
    this.typed.set(false);
    this.answer.set(null);
    this.failed.set(false);
  }

  private cancel(): void {
    ++this.version;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.running = null;
    this.busy.set(false);
  }

  private run(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const request = this.request();
    if (!request) {
      this.busy.set(false);
      return Promise.resolve();
    }
    const version = ++this.version;
    this.busy.set(true);
    this.failed.set(false);
    this.running = this.ask(request).then((answer) => {
      if (version !== this.version) return;
      this.answer.set(answer);
      this.apply(answer.sku);
    }, () => {
      if (version === this.version) this.failed.set(true);
    }).finally(() => {
      if (version !== this.version) return;
      this.busy.set(false);
      this.running = null;
    });
    return this.running;
  }
}
