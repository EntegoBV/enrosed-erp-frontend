import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '../../shared/icon';
import { CompanyReport, CustomerSource, Fact } from '../../core/api/company-research-api';

/** Separate statements attributed to a public page from interpretation and unsupported model recollection. */
@Component({
  selector: 'app-company-analysis',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @let data = report();
    @let info = data.analysis;
    @let holder = info?.holder;
    @let profile = info?.profile;
    @if (data.identityConflict && !data.vat.countryMismatch) {
      <section class="profile holder">
        <h4><b><app-icon name="bank" [size]="16"/></b>Activiteiten bij het btw-nummer</h4>
        <p>{{ data.vat.name }} · {{ data.vat.number }}</p>
        <p class="notice">Een handelsnaam kan verschillen van de officiële naam. Controleer of beide namen bij dezelfde onderneming horen.</p>
        @for (item of holderRows(); track item.label) {
          <div class="finding">
            <div class="headline"><strong>{{ item.label }}</strong>
              <a [href]="item.fact.url" target="_blank" rel="noopener noreferrer">{{ item.fact.source }} ↗</a></div>
            <p>{{ item.fact.text }}</p>
          </div>
        }
        @if (!holder?.activity && !hasActivity()) { <p class="notice">VIES vermeldt geen activiteit. Er is nog geen betrouwbare bedrijfsbeschrijving bij dit nummer.</p> }
        @if (!holder?.turnover) { <p class="notice">Geen onderbouwde jaaromzet voor dit nummer.</p> }
        @if (holder?.context) {
          <div class="finding"><strong>AI · Sectorkennis over de nummerhouder</strong><p>{{ holder?.context }}</p>
            @if (holder?.question) { <p>{{ holder?.question }}</p> }
          </div>
        }
      </section>
    }
    @if (registeredActivity(); as registered) {
      <section class="profile">
        <h4><b><app-icon name="bank" [size]="16"/></b>Geregistreerde activiteit</h4>
        <div class="finding">
          <p>{{ registered.text }}</p>
          <a [href]="registered.url" target="_blank" rel="noopener noreferrer">{{ registered.source }} ↗</a>
        </div>
      </section>
    }
    @if (rows().length) {
      <section class="profile">
        <h4><b><app-icon name="auto" [size]="16"/></b>{{ info?.byName ? 'Zoekresultaat op naam en land' : 'Bedrijfsprofiel' }}<small>AI</small></h4>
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
    } @else if (data.aiState !== 'PENDING' && !data.identityConflict && !registeredActivity()) {
      <p class="notice">{{ availability() }}</p>
    } @else if (data.aiState === 'PENDING') {
      <p class="notice">AI doorzoekt bedrijfswebsites, registers en publicaties…</p>
    }
    @if (info?.opportunity || profile?.context || profile?.consideration || profile?.nextStep) {
      <section class="interpretation">
        <h4>Betekenis voor ENROSED <small>AI-inschatting</small></h4>
        @if (info?.byName) { <p class="notice">Deze duiding gaat alleen over de gevonden handelsnaam.</p> }
        @if (profile?.context) { <strong>Sectorkennis</strong><p>{{ profile?.context }}</p> }
        @if (info?.opportunity) { <strong>Mogelijke aansluiting</strong><p>{{ info?.opportunity }}</p> }
        @if (profile?.consideration) { <strong>Nog te toetsen</strong><p>{{ profile?.consideration }}</p> }
        @if (profile?.nextStep) { <strong>Volgende stap</strong><p>{{ profile?.nextStep }}</p> }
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
    .profile { background: var(--surface); border: 1px solid var(--line); padding: 17px; border-radius: 17px; box-shadow: 0 3px 8px #2c192007; }
    .holder .notice { margin-top: 8px; line-height: 1.5; color: var(--ink-2); }
    .profile h4 { align-items: center; color: var(--ink); font-size: 15px; }
    .profile h4 small { color: var(--ai-ink); background: var(--ai-soft); padding: 3px 7px; border-radius: 7px; margin-left: auto; font-size: 11px; font-weight: 720; }
    .profile h4 b { width: 31px; height: 31px; border-radius: 10px; display: grid; place-items: center; color: var(--ai-ink); background: var(--ai-soft); }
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
    .interpretation { background: linear-gradient(120deg,var(--ai-soft),color-mix(in srgb,var(--ai-soft) 55%,var(--surface))); border: 1px solid color-mix(in srgb,var(--ai-ink) 12%,transparent); border-radius: 17px; padding: 16px; }
    .interpretation h4 { color: var(--ink); justify-content: space-between; }
    .interpretation strong { display: block; margin-top: 10px; color: var(--rose-dark); }
    .hypothesis { background: var(--warn-soft); color: var(--warn); }
    .hypothesis small { display: block; margin-top: 6px; color: var(--warn); }
    @container (max-width: 355px) { section, .hypothesis { padding: 11px; } p { font-size: 13px; } }
  `,
})
export class CompanyAnalysis {
  readonly report = input.required<CompanyReport>();
  readonly supplemental = input<CustomerSource[]>([]);
  readonly hasActivity = computed(() => this.supplemental().some(item => item.scope === 'NUMBER' && item.activity));
  readonly holderRows = computed(() => {
    const h = this.report().analysis?.holder;
    if (!h) return [];
    const items: [string, Fact | null][] = [
      ['Activiteit', h.activity], ['Activiteitscode', h.classification], ['Rechtsvorm', h.legalForm],
      ['Ingeschreven', h.registration], ['Register', h.reference], ['Personeel', h.employees],
      ['Opgericht', h.founded], ['Adres in bedrijfsbron', h.office],
      ['Jaaromzet', h.turnover ? {text: h.turnover.amount + ' · ' + h.turnover.year, source: h.turnover.source, url: h.turnover.url} : null],
    ];
    return items.flatMap(([label, fact]) => fact ? [{label, fact}] : []);
  });
  readonly registeredActivity = computed(() => {
    const data = this.report(), reg = data.registry;
    if (data.identityConflict || data.activity || !reg?.activity || !reg.url || /^NAF [\d.]+\w?$/.test(reg.activity)) return null;
    return {text: reg.activity, url: reg.url, source: reg.source};
  });
  readonly rows = computed(() => {
    const data = this.report(), info = data.analysis;
    const entries: [string, Fact | null | undefined][] = [
      ['Activiteit', info?.byName ? info.nameActivity : data.activity],
      ['Activiteitscode', info?.profile?.classification], ['Ingeschreven', info?.profile?.registration],
      ['Rechtsvorm', data.registry?.legalForm ? null : info?.profile?.legalForm],
      ['Aanbod', info?.products], ['Klanten', data.market ?? info?.profile?.audience],
      ['Positionering', info?.profile?.positioning],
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
