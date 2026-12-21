import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Icon } from '../../shared/icon';
import { CompanyReport } from '../../core/api/company-research-api';

/** Source-linked operational facts are kept separate from commercial hypotheses and draft conversation text. */
@Component({
  selector: 'app-company-trade',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.wide]': 'standalone()' },
  template: `
    @let reportData = report();
    @let info = reportData.analysis;
    @let profile = info?.profile;
    @let data = profile?.dossier;
    @if (data?.findings?.length) {
      <section class="trade" aria-label="Handelsprofiel">
        <header><span class="symbol"><app-icon name="truck" [size]="17"/></span>
          <h4>Handel in detail</h4><small class="count">{{ data?.findings?.length }} onderdelen</small>
        </header>
        @if (info?.byName) { <p class="muted">Gevonden op handelsnaam. Controleer de koppeling met de btw-houder.</p> }
        @for (row of data?.findings; track row.label) {
          <div class="observation">
            <div class="line"><strong>{{ row.label }}</strong>
              <a [href]="row.fact.url" target="_blank" rel="noopener noreferrer">{{ row.fact.source }} ↗</a>
            </div>
            <p>{{ row.fact.text }}</p>
          </div>
        }
      </section>
    }
    @if (insights().length || info?.question || data?.localQuestion) {
      <section class="advice" aria-label="Commerciële analyse">
        <header><span class="symbol"><app-icon name="auto" [size]="18"/></span>
          <h4>Betekenis voor ENROSED</h4><small>AI-inschatting</small>
        </header>
        @if (info?.byName) { <p class="muted">Duiding voor de handelsnaam. De koppeling met het nummer is onzeker.</p> }
        @for (row of insights(); track row.label) {
          <div class="point">
            <strong>{{ row.label }}</strong>
            <p>{{ row.text }}</p>
          </div>
        }
        @if (data?.localQuestion || info?.question; as question) {
          <div class="opening">
            <div class="line"><strong>Vraag voor het eerste gesprek</strong>
              @if (data?.localQuestion) { <small>{{ data?.language }}</small> }
            </div>
            <p class="phrase" #questionText>{{ question }}</p>
            @if (data?.localQuestion && data?.translation) { <p class="muted">{{ data?.translation }}</p> }
            <button type="button" class="btn btn--sm" (click)="copy(question, questionText)">
              <app-icon [name]="copied() === question ? 'check' : 'copy'" [size]="15"/>
              {{ copied() === question ? 'Vraag gekopieerd' : 'Vraag kopiëren' }}
            </button>
            @if (blocked()) { <small role="status">Kopieer de geselecteerde vraag handmatig.</small> }
          </div>
        }
        @if (extra().length) {
          <details>
            <summary>Sectorkennis en vervolg</summary>
            @for (row of extra(); track row.label) {
              <div class="point"><strong>{{ row.label }}</strong><p>{{ row.text }}</p></div>
            }
          </details>
        }
      </section>
    }
  `,
  styles: `
    :host { min-width: 0; display: grid; gap: 12px; }
    :host:empty { display: none; }
    @container dossier (min-width: 740px) { :host.wide:has(.trade + .advice) { grid-template-columns: minmax(0,1.08fr) minmax(0,1fr); align-items: start; } }
    section { border-radius: 17px; padding: 16px; border: 1px solid var(--line); background: var(--surface);
      color: var(--ink); min-width: 0; overflow-wrap: anywhere; font-size: 14px; line-height: 1.48; }
    .trade { box-shadow: 0 3px 8px #2c192007; }
    header, .line, button.btn { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; }
    h4 { flex: 1 1 125px; margin: 0; font-size: 15px; font-weight: 720; line-height: 1.25; }
    .symbol { background: var(--ok-soft); color: var(--ok); display: grid; place-items: center; width: 31px; height: 31px; border-radius: 10px; }
    .line { align-items: baseline; justify-content: space-between; }
    .observation { padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--line); }
    p { margin: 4px 0 0; }
    small, .muted, a { color: var(--ink-2); font-size: 12.5px; }
    a { font-weight: 540; color: var(--rose-dark); text-underline-offset: 3px; }
    strong { font-size: 13px; font-weight: 670; }
    .count { color: var(--ok); font-size: 12px; font-weight: 640; }
    .advice { background: linear-gradient(132deg,var(--ai-soft),color-mix(in srgb,var(--ai-soft) 46%,var(--surface)));
      border-color: color-mix(in srgb,var(--ai-ink) 15%, var(--surface)); }
    .advice strong, .advice summary { color: var(--ai-ink); }
    .advice .symbol { background: var(--surface); color: var(--ai-ink); }
    .point, .opening, details { margin-top: 13px; }
    .opening { padding: 13px; border-radius: 13px; background: var(--surface); border: 1px solid var(--line); }
    .phrase { user-select: text; font-weight: 570; }
    .opening .muted { margin-top: 8px; }
    .opening button.btn { font-size: 12px; min-height: 36px; margin-top: 10px; color: var(--rose-dark); height: auto; white-space: normal; }
    summary { font-size: 13px; font-weight: 630; cursor: pointer; min-height: 30px; }
    @container (max-width: 365px) { section { padding: 13px; } .opening { padding: 11px; } }
  `,
})
export class CompanyTrade {
  readonly report = input.required<CompanyReport>();
  readonly standalone = input(false);
  readonly copied = signal('');
  readonly blocked = signal(false);
  readonly groups = computed(() => {
    const info = this.report().analysis, p = info?.profile, d = p?.dossier;
    const main: [string, string | undefined | null][] = [
      ['Rol in de keten', d?.role],
      ['Mogelijke aansluiting', info?.opportunity],
      ['Voorstel om te testen', d?.testOffer],
      ['Eerst afstemmen', d?.followUp ?? p?.consideration],
    ];
    const background: [string, string | undefined | null][] = [
      ['Sectorkennis', p?.context],
      ['Nog te toetsen', d?.followUp ? p?.consideration : null],
      ['Volgende stap', p?.nextStep],
    ];
    const used = new Set<string>();
    const unique = (rows: typeof main) => rows.flatMap(([label, text]) => {
      const key = text?.trim().toLowerCase();
      if (!text || !key || used.has(key)) return [];
      used.add(key);
      return [{ label, text }];
    });
    const direct = unique(main), more = unique(background);
    return direct.length > 1 ? { direct, more } : { direct: [...direct, ...more], more: [] };
  });
  readonly insights = computed(() => this.groups().direct);
  readonly extra = computed(() => this.groups().more);

  async copy(text: string, field: HTMLElement) {
    this.blocked.set(false);
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(text);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(field);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      this.blocked.set(true);
    }
  }
}
