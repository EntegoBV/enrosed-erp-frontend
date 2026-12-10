import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from './icon';

/** What a popup filled in from a read invoice says about it (Kosten & bank, 2026-12-10). */
export interface AiFillNote {
  fileName: string;
  /** Instead of "Ingevuld uit {file} — controleer even" (an invoice that is already a cost). */
  title?: string | null;
  /** Short Dutch reasons ("Aan wie herkend op btw-nummer"), at most four. */
  reasons: readonly string[];
  /** In the warn tone ("Factuur € 242,00 — transactie € 240,00"). */
  warnings: readonly string[];
}

/** The one fixed sentence behind "Wat leest de AI?". */
export const AI_READS = 'De AI krijgt enkel dit document te zien en leest wat erop staat. Het zoeken naar de transactie, de container en Aan wie '
  + 'gebeurt hier in de ERP. Er wordt niets geboekt of gekoppeld zonder jouw klik.';

/**
 * The calm banner at the top of a popup that a read invoice filled in: the file, the reasons as small pills, the
 * warnings in the warn tone, and "Wat leest de AI?". With `reading` it says the file is being read; with `failed`
 * only "Niet automatisch gelezen". Nothing here acts.
 */
@Component({
  selector: 'app-ai-fill-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'ai-note', '[class.ai-note--quiet]': 'reading() || !!failed()', role: 'status' },
  template: `
    @if (reading()) {
      <p class="ai-note__head"><app-icon name="auto" [size]="15" /><span>Factuur lezen…</span></p>
    } @else if (failed()) {
      <p class="ai-note__head"><span>{{ failed() }}</span></p>
    } @else if (note(); as fill) {
      <p class="ai-note__head"><app-icon name="auto" [size]="15" /><span>@if (fill.title) { {{ fill.title }} · <b>{{ fill.fileName }}</b> } @else { Ingevuld uit <b>{{ fill.fileName }}</b> — controleer even }</span></p>
      @if (fill.reasons.length) { <span class="ai-note__pills">@for (reason of fill.reasons; track reason) { <span class="wk-pill wk-pill--outline">{{ reason }}</span> }</span> }
      @for (warning of fill.warnings; track warning) { <p class="ai-note__warn">{{ warning }}</p> }
      <details class="ai-note__about"><summary>Wat leest de AI?</summary><p>{{ reads }}</p></details>
    }
  `,
  styles: `
    :host { display: grid; gap: 6px; grid-column: 1 / -1; margin: 0 0 12px; padding: 10px 12px; border-radius: 12px;
      background: color-mix(in srgb, var(--rose-soft, #fbeee9) 70%, transparent); border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 22%, transparent);
      font-size: 12.5px; line-height: 1.45; color: var(--ink-2); }
    :host(.ai-note--quiet) { background: transparent; border-style: dashed; color: var(--muted); }
    .ai-note__head { display: flex; align-items: center; gap: 6px; margin: 0; min-width: 0; overflow-wrap: anywhere; }
    .ai-note__head app-icon { flex: none; color: var(--rose, currentColor); }
    .ai-note__pills { display: flex; flex-wrap: wrap; gap: 4px; }
    .ai-note__pills .wk-pill { white-space: normal; height: auto; min-height: 20px; }
    .ai-note__warn { margin: 0; color: var(--warn); }
    .ai-note__about summary { cursor: pointer; color: var(--muted); font-size: 12px; width: max-content; }
    .ai-note__about p { margin: 4px 0 0; color: var(--muted); }
  `,
})
export class AiFillNoteBanner {
  readonly note = input<AiFillNote | null>(null);
  readonly reading = input(false);
  /** "Niet automatisch gelezen", or the server's own sentence. */
  readonly failed = input<string | null>(null);
  readonly reads = AI_READS;
}
