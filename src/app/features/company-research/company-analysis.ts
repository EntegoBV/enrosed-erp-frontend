import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CompanyReport, Fact } from '../../core/api/company-research-api';

/** Separate statements attributed to a public page from interpretation and unsupported model recollection. */
@Component({
  selector: 'app-company-analysis',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let data = report();
    @let info = data.analysis;
    @if (rows().length) {
      <section class="profile">
        <h4><b>AI</b>{{ info?.byName ? 'Zoekresultaat op naam en land' : 'Bedrijfsprofiel' }}</h4>
        @if (info?.byName) { <p class="notice">De koppeling met het opgegeven btw-nummer is niet bevestigd.</p> }
        @for (row of rows(); track row.label) {
          <div class="finding">
            <div class="headline"><strong>{{ row.label }}</strong>
              <a [href]="row.fact.url" target="_blank" rel="noopener noreferrer">{{ row.fact.source }} ↗</a>
            </div>
            <p>{{ row.fact.text }}</p>
          </div>
        }
      </section>
    } @else if (info?.modelActivity && !data.identityConflict) {
      <div class="hypothesis">
        <strong>AI-inschatting · zonder bronbevestiging</strong>
        <p>{{ info?.modelActivity }}</p>
        <small>Herkenning door het model. Controleer dit bij de klant.</small>
      </div>
    } @else if (data.aiState !== 'PENDING' && !data.identityConflict) {
      <p class="notice">{{ availability() }}</p>
    } @else if (data.aiState === 'PENDING') {
      <p class="notice">AI doorzoekt bedrijfswebsites, registers en publicaties…</p>
    }
    @if (info?.opportunity && !data.identityConflict) {
      <section class="interpretation">
        <h4>Betekenis voor ENROSED <small>AI-inschatting</small></h4>
        <p>{{ info?.opportunity }}</p>
        @if (info?.question) {
          <strong>Vraag voor het eerste gesprek</strong>
          <p>{{ info?.question }}</p>
        }
      </section>
    }
  `,
  styles: `
    :host { display: grid; min-width: 0; gap: 12px; }
    :host:empty { display: none; }
    section, .hypothesis { padding: 13px 15px; border-radius: 13px; overflow-wrap: anywhere; }
    .profile { background: color-mix(in srgb, var(--ai-soft) 64%, var(--surface)); }
    h4, .headline { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; margin: 0; }
    h4 { font-size: 14px; font-weight: 720; color: var(--ai-ink); }
    b { border-radius: 7px; padding: 2px 6px; background: var(--ai-ink); color: var(--surface); font-size: 11px; }
    .headline { justify-content: space-between; }
    .finding { margin-top: 10px; }
    .finding + .finding { border-top: 1px solid color-mix(in srgb, var(--ai-ink) 14%, transparent); padding-top: 9px; }
    strong { font-size: 13px; font-weight: 660; }
    a { font-size: 12px; color: var(--ai-ink); text-underline-offset: 3px; text-decoration: underline; }
    p { margin: 3px 0 0; font-size: 14px; color: var(--ink); }
    small, .notice { font-size: 12.5px; font-weight: 480; color: var(--muted); }
    .interpretation { background: var(--surface-2); }
    .interpretation h4 { color: var(--ink); justify-content: space-between; }
    .interpretation strong { display: block; margin-top: 10px; color: var(--action); }
    .hypothesis { background: var(--warn-soft); color: var(--warn); }
    .hypothesis small { display: block; margin-top: 6px; color: var(--warn); }
    @container (max-width: 355px) { section, .hypothesis { padding: 11px; } p { font-size: 13px; } }
  `,
})
export class CompanyAnalysis {
  readonly report = input.required<CompanyReport>();
  readonly rows = computed(() => {
    const data = this.report(), info = data.analysis;
    const entries: [string, Fact | null | undefined][] = [
      ['Activiteit', info?.byName ? info.nameActivity : data.activity],
      ['Aanbod', info?.products], ['Klanten', data.market],
      ['Verkoopkanalen', info?.channels], ['Werkgebied', info?.reach],
    ];
    return entries.flatMap(([label, fact]) => fact ? [{ label, fact }] : []);
  });

  readonly availability = computed(() => {
    switch (this.report().aiState) {
      case 'OFF': return 'AI-onderzoek staat uit.';
      case 'UNAVAILABLE': return 'Het webonderzoek is tijdelijk niet beschikbaar.';
      case 'SKIPPED': return 'Er zijn te weinig eenduidige bedrijfsgegevens voor een AI-beschrijving.';
      default: return 'Geen duidelijke bron gevonden voor een uitgebreider bedrijfsprofiel.';
    }
  });
}
