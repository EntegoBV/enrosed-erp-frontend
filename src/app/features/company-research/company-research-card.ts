import { ChangeDetectionStrategy, Component, ElementRef, viewChild, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Customer } from '../../core/api/models';
import { CompanyAnalysis } from './company-analysis';
import { CompanyPatch, CompanySuggestionPanel } from './company-suggestion';
import { Subscription } from 'rxjs';
import { Auth } from '../../core/api/auth';
import { CompanyResearchApi, ResearchKind, ResearchView, VatState } from '../../core/api/company-research-api';
import { DateNlPipe, DateTimeNlPipe } from '../../shared/pipes';

const VAT: Record<VatState, string> = {
  PENDING: 'Btw controleren…', VALID: 'Btw geldig in VIES', INVALID: 'Niet bevestigd in VIES',
  UNAVAILABLE: 'VIES niet bereikbaar', FORMAT: 'Controleer btw-nummer', UNSUPPORTED: 'Land buiten VIES',
  MISSING: 'Geen btw-nummer',
};

@Component({
  selector: 'app-company-research',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanyAnalysis, CompanySuggestionPanel, DateTimeNlPipe, DateNlPipe],
  template: `
    @let result = historic() ?? view();
    @let account = customer();
    @let data = result?.report;
    @if (kind() === 'CUSTOMER' || (result?.state !== 'SKIPPED' && result?.state !== 'OFF')) {
      <section class="research" aria-label="Bedrijfscheck" [class.compact]="compact()" [class.dossier]="kind() === 'CUSTOMER'">
        <button type="button" #heading class="summary" (click)="expanded.set(!expanded())"
                [attr.aria-expanded]="expanded()">
          <span class="title">
            <svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
              <path d="M4 20V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v4M2 20h8M8 7h1m3 0h1m-5 4h1m-1 4h1"/>
              <circle cx="16" cy="15" r="4.3"/><path d="m19.2 18.2 3 3"/>
            </svg>
            Bedrijfscheck
          </span>
          @if (kind() === 'CUSTOMER' && !data && !busy() && !expanded()) {
            <span class="brief">{{ problem() || 'Btw, adres, activiteit en jaarcijfers' }}</span>
          }
          @if (data) {
            <span class="state" [class.valid]="data.vat.status === 'VALID' && !data.warnings.length"
                  [class.caution]="data.identityConflict || data.warnings.length || data.vat.status === 'FORMAT'">
              {{ data.vat.countryMismatch ? 'Btw-land wijkt af' : data.identityConflict ? 'Naam wijkt af' : data.vat.nameMatch === 'DIFFERENT' ? 'Naam wijkt af' : vatLabels[data.vat.status] }}
            </span>
          }
          @if (!expanded() && data?.warnings?.length) { <span class="attention">Controle nodig</span> }
          @if (kind() === 'CUSTOMER' && result?.startedAt) { <span class="brief">{{ historic() ? 'Eerdere controle' : busy() ? 'Gestart' : 'Bewaard' }} · {{ result?.startedAt | dateTimeNl }}</span> }
          @if (!expanded() && data?.founded) { <span class="brief">Sinds {{ data?.founded?.text }}</span> }
          @if (!expanded() && data?.turnover; as turnover) {
            <span class="brief">Omzet {{ turnover.year }} · {{ turnover.amount }}</span>
          }
          @if (busy() || problem()) {
            <span class="progress" role="status">
              @if (busy()) { <i aria-hidden="true"></i> }
              {{ problem() ? 'Niet bijgewerkt' : result?.state === 'RUNNING' ? data?.aiState === 'PENDING' ? 'AI zoekt bronnen…' : 'Controle loopt…' : 'Gegevens ophalen…' }}
            </span>
          }
          <svg class="chevron" aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"
               stroke="currentColor" stroke-width="1.8"><path d="m5 7 5 5 5-5"/></svg>
        </button>
        @if (expanded()) {
          <div class="inside">
            @if (historic()) {
              <div class="note">Je bekijkt een eerdere controle.
                <button class="retry" type="button" (click)="historic.set(null)">Terug naar de laatste controle</button>
              </div>
            } @else if (problem()) {
              <div class="note" role="status">{{ problem() }}
                @if (result?.state !== 'OFF') {
                  <button class="retry" type="button" (click)="retry()">Opnieuw laden</button>
                }
              </div>
            }
            @if (kind() === 'CUSTOMER' && result?.state === 'NONE') {
              @let basis = result?.basis;
              <div class="intro">
                <strong>{{ basis?.company || account?.company || 'Bedrijfsnaam ontbreekt' }}</strong>
                <span class="detail">{{ basis?.country }} @if (basis?.number) { · {{ basis?.number }} }</span>
                @if (basis?.issue; as issue) {
                  <p class="attention">{{ vatLabels[issue] }}. @if (basis?.canSearchName) { We zoeken op bedrijfsnaam. }</p>
                }
                @if (basis?.countryMismatch) { <p class="attention">Het btw-land verschilt van het land op de klantfiche.</p> }
                @if (basis?.issue && !basis?.canSearchName) {
                  <p>Vul een bedrijfsnaam of een bruikbaar btw-nummer in op de klantfiche.</p>
                  @if (!editing()) { <button type="button" class="run" (click)="edit.emit()">Klantfiche bewerken</button> }
                } @else {
                  @if (basis?.issue) {
                    <p>Zoek de activiteit en het oprichtingsjaar in openbare bronnen.</p>
                  } @else {
                    <p>Controleer het btw-nummer en zoek het officiële adres, de activiteit, het startjaar en de jaarcijfers.</p>
                  }
                  <button type="button" class="run" (click)="start('open')" [disabled]="busy()">
                    {{ basis?.issue ? 'Zoek op bedrijfsnaam' : 'Start bedrijfscheck' }}
                  </button>
                  <p class="detail">De controle wordt automatisch bewaard bij deze klant.</p>
                }
              </div>
            } @else if (result?.state === 'RUNNING') {
              <p class="hint" role="status">Je kunt dit venster sluiten. De controle loopt verder en wordt automatisch bewaard.</p>
            }
            @if (data) {
              @if (result?.state === 'READY' && !historic() && !busy()) {
                <div class="saved-line">
                  <span>{{ kind() === 'CUSTOMER' ? 'Bewaard bij deze klant' : 'Rapport bewaard' }}</span>
                  @if (result?.refreshAt && !data.analysis && !cooldown()) {
                    <button class="deepen" type="button" (click)="start('refresh')">Uitgebreid onderzoeken</button>
                  }
                </div>
              }
              @if (data.retained?.length) {
                <div class="kept">
                  <strong>Uit de eerdere controle</strong>
                  @for (entry of data.retained; track entry.field) {
                    <div><span>{{ entry.field }}</span><span>{{ entry.checkedAt | dateTimeNl }}</span></div>
                  }
                </div>
              }
              @if (data.warnings.length) {
                <div class="warnings">
                  @for (warning of data.warnings; track warning) { <p>{{ warning }}</p> }
                </div>
              }
              <div class="identity">
                <div>
                  <span class="label">{{ kind() === 'SALE' ? 'Klant op de order' : kind() === 'CUSTOMER' ? 'Op de klantfiche' : 'Op de aanvraag' }}</span>
                  <strong>{{ data.company || 'Naam ontbreekt' }}</strong>
                  @if (data.vat.number) { <span class="detail">{{ data.vat.number }}</span> }
                </div>
                @if (data.vat.number || data.registry?.name) {
                  <div>
                    <span class="label">Naam bij dit nummer</span>
                    <strong>{{ data.vat.name || data.registry?.name || (busy() ? 'Bezig…' : 'Niet beschikbaar') }}</strong>
                    @if (!data.identityConflict && data.vat.nameMatch === 'MATCH') { <span class="match">Naam komt overeen</span> }
                  </div>
                }
              </div>
              @if (data.registry; as registry) {
                @if (registry.state === 'FOUND') {
                  <div class="registration">
                    @if (data.identityConflict) { <b>Registratie bij dit nummer</b> }
                    <div class="label">
                      {{ registry.registration || registry.source }}
                      @if (registry.situation) { · {{ registry.situation === 'ACTIVE' ? 'Actief' : 'Niet actief' }} }
                      @if (registry.startDate) { · {{ registry.startDate | dateNl }} }
                    </div>
                    @if (registry.legalForm) { <p>{{ registry.legalForm }}</p> }
                    @if (registry.activity) { <p>{{ registry.activity }}</p> }
                    <a [href]="registry.url" target="_blank" rel="noopener noreferrer">{{ registry.source }} ↗</a>
                  </div>
                }
              }
              @if (!data.identityConflict) {
                <div class="figures">
                  <div>
                    <span class="label">{{ data.registry?.startDate ? 'Startjaar register' : 'Oprichtingsjaar' }}</span>
                    <strong [class.missing]="!data.founded">{{ data.founded?.text || unknown() }}</strong>
                    @if (data.founded; as year) {
                      <a [href]="year.url" rel="noopener noreferrer" target="_blank">{{ year.source }} ↗</a>
                    }
                  </div>
                  <div>
                    <span class="label">Jaaromzet @if (data.turnover) { · {{ data.turnover.year }} }</span>
                    <strong [class.missing]="!data.turnover">{{ data.turnover?.amount || unknown() }}</strong>
                    @if (data.accounts?.[0]?.turnoverChange && data.accounts?.[0]?.year === data.turnover?.year) {
                      <span class="change">{{ data.accounts?.[0]?.turnoverChange }} tegenover {{ data.accounts![0].year - 1 }}</span>
                    }
                    @if (data.turnover; as revenue) {
                      <a [href]="revenue.url" rel="noopener noreferrer" target="_blank">{{ revenue.source }} ↗</a>
                    }
                  </div>
                </div>
                @if (!busy() && !data.turnover) {
                  <p class="hint">
                    @if (data.accounts?.length) { In de gevonden jaarcijfers staat geen omzetbedrag. }
                    @else if (data.analysis?.accountsSearched) { Geen verifieerbare jaaromzet gevonden in de geraadpleegde openbare bronnen. }
                    @else { Voor deze onderneming is nog geen jaaromzet bevestigd. }
                  </p>
                }
                @if (data.accounts?.length) {
                  <details class="evidence accounts">
                    <summary>Jaarcijfers · {{ data.accounts?.length }} {{ data.accounts?.length === 1 ? 'boekjaar' : 'boekjaren' }}</summary>
                    @for (book of data.accounts; track book.year) {
                      <div class="book">
                        <div><b>{{ book.year }}</b><a [href]="book.url" rel="noopener noreferrer" target="_blank">{{ book.source }} ↗</a></div>
                        <div><span>Omzet</span><strong>{{ book.turnover || 'Niet vermeld' }}</strong></div>
                        @if (book.turnoverChange) { <div><span>Omzet t.o.v. {{ book.year - 1 }}</span><strong>{{ book.turnoverChange }}</strong></div> }
                        @if (book.grossMargin) { <div><span>Brutomarge</span><strong>{{ book.grossMargin }}</strong></div> }
                        @if (book.operatingProfit) { <div><span>Bedrijfsresultaat</span><strong>{{ book.operatingProfit }}</strong></div> }
                        @if (book.assets) { <div><span>Balanstotaal</span><strong>{{ book.assets }}</strong></div> }
                        @if (book.netResult) { <div><span>Nettoresultaat</span><strong>{{ book.netResult }}</strong></div> }
                        @if (book.equity) { <div><span>Eigen vermogen</span><strong>{{ book.equity }}</strong></div> }
                      </div>
                    }
                  </details>
                }
              }
              <app-company-analysis [report]="data" />
              @if (account && data.suggestion && !historic() && fresh() && !showingPrior()) {
                <app-company-suggestion [customer]="account" [suggestion]="data.suggestion" [editing]="editing()"
                    (edit)="edit.emit()" (apply)="apply.emit($event)" />
              }
              @if (kind() !== 'CUSTOMER' && data.suggestion; as suggestion) {
                @if (suggestion.address || suggestion.alternative) {
                  <div class="registration note">
                    @if (suggestion.alternative) {
                      <b>Btw-voorstel · {{ suggestion.vatNumber }}</b>
                      <p>VIES bevestigt dit andere nummer op naam van {{ suggestion.company }}.</p>
                    }
                    @if (suggestion.address) {
                      <b>Maatschappelijke zetel</b>
                      <p>{{ suggestion.address }}, {{ suggestion.postalCode }} {{ suggestion.city }} · {{ suggestion.countryCode }}</p>
                    }
                    <a [href]="suggestion.url" target="_blank" rel="noopener noreferrer">{{ suggestion.source }} ↗</a>
                  </div>
                }
              }
              @if (data.registry?.state === 'FOUND' || data.vat.checkedAt) {
                <details class="evidence">
                  <summary>Bronnen en registratie</summary>
                  @if (data.analysis?.accountsSearched) { <p class="detail">Ook gericht gezocht naar ontbrekende jaarcijfers of de oprichtingsdatum.</p> }
                  @if (data.registry?.address) { <p>{{ data.registry?.address }}</p> }
                  @if (data.vat.address) { <p class="detail">VIES · {{ data.vat.address }}</p> }
                  @if (data.registry; as registry) {
                    @if (registry.state === 'FOUND') {
                      <div class="registry">
                        @if (registry.name && registry.name !== data.vat.name) { <b>{{ registry.name }}</b> }
                        @if (registry.otherActivities?.length) {
                          <p class="label">Overige activiteiten</p>
                          @for (item of registry.otherActivities; track item) { <p>{{ item }}</p> }
                        }
                        @if (registry.activity?.includes('NACE-BEL')) {
                          <span class="credit">Codeomschrijving van <a href="https://statbel.fgov.be/nl/over-statbel/methodologie/classificaties/nace-bel-2025" target="_blank" rel="noopener noreferrer">Statbel</a>
                          · <a href="https://statbel.fgov.be/nl/cc-40" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></span>
                        }
                      </div>
                    }
                  }
                  @if (data.vat.checkedAt) {
                    <div class="reference"><a href="https://ec.europa.eu/taxation_customs/vies/?locale=nl" target="_blank" rel="noopener noreferrer">EU VIES ↗</a>
                      · {{ data.vat.checkedAt | dateTimeNl }} · {{ data.vat.status === 'UNAVAILABLE' ? 'Poging' : 'EU-handel' }}
                    </div>
                  }
                </details>
              }
            }
            @if (result && (result.startedAt || result.state === 'LIMITED')) {
              <div class="bottom">
                <span>{{ historic() ? 'Eerdere controle' : 'Intern' }} @if (result.startedAt) { · {{ result.startedAt | dateTimeNl }} }</span>
                @if (result.refreshAt && !busy()) {
                  <button type="button" [disabled]="cooldown()" (click)="start('refresh')">
                    {{ cooldown() ? 'Zojuist gecontroleerd' : 'Opnieuw controleren' }}
                  </button>
                }
              </div>
              @if (kind() === 'CUSTOMER' && !busy() && result.report && !historic()) {
                <details class="evidence" (toggle)="loadHistory($event)">
                  <summary>Vorige controles</summary>
                  @if (historyError()) { <p class="hint">De historiek kon niet laden. Sluit en open de lijst opnieuw.</p> }
                  @else if (history(); as entries) {
                    @for (entry of entries; track entry.startedAt) {
                      <button type="button" class="history" (click)="showPrevious(entry)">
                        {{ entry.startedAt | dateTimeNl }} · {{ vatLabels[entry.report!.vat.status] }}
                      </button>
                    } @empty { <p class="hint">Geen eerdere controles bewaard voor deze bedrijfsgegevens.</p> }
                  } @else { <p class="hint">Controles laden…</p> }
                </details>
              }
            }
          </div>
        }
      </section>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; container-type: inline-size; }
    @media print { :host { display: none !important; } }
    .research { margin: 16px 0; border: 1px solid var(--line); border-radius: 17px; color: var(--ink);
      overflow: hidden; background: var(--surface); font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; }
    .compact { margin: 10px 0; }
    .dossier { border-color: var(--rose-line); }
    .dossier .summary { background: var(--rose-soft); color: var(--action); }
    .dossier .summary[aria-expanded=false] .brief:last-of-type { max-width: 100%; }
    .intro, .registration { display: grid; gap: 5px; font-size: 13px; justify-items: start; }
    .intro strong { font-size: 16px; }
    .intro .run { margin: 6px 0; min-height: 44px; border-radius: 12px; padding: 9px 16px; color: white; background: var(--rose); }
    .intro .run:disabled { opacity: .65; }
    .saved-line { color: var(--ok); font-size: 13px; font-weight: 640; display: flex; flex-wrap: wrap;
      gap: 6px; justify-content: space-between; align-items: center; }
    .saved-line span::before { content: '✓ '; }
    .saved-line .deepen { background: var(--rose-soft); color: var(--action); min-height: 40px; padding: 6px 10px; border-radius: 10px; }
    .kept { color: var(--ink-2); background: var(--surface-2); border-radius: 10px; padding: 10px 12px; font-size: 12.5px; }
    .kept > div { display: flex; flex-wrap: wrap; gap: 2px 6px; justify-content: space-between; margin-top: 3px; }
    .change { color: var(--ink-2); font-weight: 610; font-size: 12px; }
    .history { min-height: 42px; display: block; width: 100%; text-align: left; }
    .book { display: grid; gap: 5px; border-top: 1px solid var(--line); padding-block: 9px; }
    .book > div { display: flex; flex-wrap: wrap; gap: 4px 8px; justify-content: space-between; font-variant-numeric: tabular-nums; }
    .book strong { font-weight: 630; }
    .registration { color: var(--ink-2); }
    .figures { padding-top: 12px; border-top: 1px solid var(--line); }
    p { margin: 0; }
    .summary, .bottom { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
    button { font: inherit; border: 0; cursor: pointer; background: none; color: var(--action); font-weight: 650; }
    button:disabled { color: var(--muted); cursor: default; }
    .summary { text-align: left; width: 100%; padding: 14px 17px; background: var(--surface-2); color: var(--ink); }
    button:focus-visible, a:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .summary .title { display: flex; gap: 8px; align-items: center; font-size: 15px; font-weight: 720; }
    .title svg { color: var(--action); }
    .chevron { margin-left: auto; flex: none; }
    .summary[aria-expanded=true] .chevron { transform: rotate(180deg); }
    .state { border-radius: 8px; background: var(--surface); padding: 4px 8px; font-size: 12px; font-weight: 700; }
    .valid { color: var(--ok); background: var(--ok-soft); }
    .caution, .warnings { color: var(--warn); background: var(--warn-soft); }
    .attention { font-size: 12px; color: var(--warn); }
    .brief, .progress, .hint, .bottom, .reference, .detail, .note { font-size: 13px; font-weight: 450; color: var(--muted); }
    .progress i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--ai); margin-right: 4px; }
    .inside { padding: 16px 18px 10px; display: grid; gap: 14px; }
    .identity, .figures { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 14px; }
    .identity > div, .figures > div { display: flex; flex-direction: column; align-items: start; gap: 3px; }
    .label { font-size: 12px; font-weight: 600; color: var(--muted); }
    .match { color: var(--ok); font-size: 12px; font-weight: 650; }
    .warnings, .note { padding: 12px 14px; border-radius: 12px; }
    a { color: var(--action); text-underline-offset: 3px; text-decoration: underline; font-size: 13px; }
    .warnings { display: grid; gap: 5px; font-size: 13px; font-weight: 560; }
    .note { background: var(--surface-2); }
    .figures strong { font-size: 18px; letter-spacing: -.025em; font-variant-numeric: tabular-nums; }
    .figures .missing { font-size: 14px; letter-spacing: normal; font-weight: 530; }
    .evidence { color: var(--ink-2); font-size: 13px; }
    .evidence summary { min-height: 34px; cursor: pointer; font-weight: 620; line-height: 34px; }
    .evidence[open] > * + * { margin-top: 6px; }
    .registry { color: var(--ink-2); font-size: 13px; }
    .registry p { margin-top: 2px; }
    .credit { display: block; margin-top: 4px; }
    .credit, .credit a { color: var(--muted); font-size: 12px; }
    .bottom { border-top: 1px solid var(--line); justify-content: space-between; min-height: 40px; font-size: 12px; }
    .bottom button, .retry { min-height: 40px; padding: 0; font-size: 13px; }
    @container (max-width: 455px) {
      .research { margin: 6px 0 14px; }
      .inside { padding: 12px 13px 8px; gap: 10px; }
      .figures { padding-top: 9px; }
      .summary .title { font-size: 14px; }
      .title svg { width: 16px; height: 16px; }
      .summary .state { font-size: 12px; }
      .summary { gap: 6px; padding: 12px 13px; }
      .chevron { order: 1; }
      .summary .brief, .summary .progress, .summary .attention { order: 2; }
      .figures { grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr); gap: 10px; }
      .figures strong { font-size: 16px; }
      .identity { gap: 10px; font-size: 13px; }
      .bottom { gap: 2px 12px; padding-top: 7px; }
    }
    @container (max-width: 305px) { .figures, .identity { grid-template-columns: 1fr; } }
  `
})
export class CompanyResearchCard {
  readonly kind = input.required<ResearchKind>();
  readonly customer = input<Customer | null>(null);
  readonly editing = input(false);
  readonly edit = output<void>();
  readonly apply = output<CompanyPatch>();
  readonly historic = signal<ResearchView | null>(null);
  readonly history = signal<ResearchView[] | null>(null);
  readonly historyError = signal(false);
  readonly fresh = computed(() => {
    const checkedAt = this.view()?.report?.suggestion?.checkedAt;
    return !!checkedAt && Date.parse(checkedAt) + 86400000 > Date.now();
  });
  readonly showingPrior = computed(() => {
    const value = this.view();
    return !value || value.state === 'FAILED' || (value.state === 'RUNNING' && value.report?.aiState !== 'PENDING');
  });
  readonly requestId = input.required<number>();
  readonly compact = input(false);
  /** A changed buyer on the same saved order invalidates what we saw. */
  readonly identity = input<string | number | null>(null);
  readonly view = signal<ResearchView | null>(null);
  readonly vatLabels = VAT;
  readonly expanded = signal(true);
  readonly busy = signal(false);
  readonly problem = signal('');
  readonly cooldown = signal(false);
  readonly unknown = computed(() => this.busy() ? 'Bezig…' : 'Niet gevonden');
  private readonly heading = viewChild<ElementRef<HTMLButtonElement>>('heading');
  private readonly research = inject(CompanyResearchApi);
  private readonly auth = inject(Auth);
  private work = new Subscription();

  constructor() {
    effect(cleanup => {
      const session = this.auth.workspaceSession();
      const id = this.requestId();
      const kind = this.kind();
      this.identity();
      this.expanded.set(!this.compact());
      this.problem.set('');
      this.view.set(null);
      this.historic.set(null);
      this.history.set(null);
      this.busy.set(false);
      if (!session || id <= 0) return;
      untracked(() => this.start(kind === 'CUSTOMER' ? 'poll' : 'open'));
      const updates = kind === 'CUSTOMER' ? this.research.customerUpdated.subscribe(event => {
        if (event.id === id && event.from !== this) this.start('poll');
      }) : null;
      cleanup(() => { this.work.unsubscribe(); updates?.unsubscribe(); });
    });
  }

  loadHistory(event: Event) {
    if (!(event.target as HTMLDetailsElement).open || this.history()) return;
    this.historyError.set(false);
    this.work.add(this.research.previous(this.requestId()).subscribe({
      next: rows => this.history.set(rows),
      error: () => this.historyError.set(true),
    }));
  }

  showPrevious(entry: ResearchView) {
    this.historic.set(entry);
    this.heading()?.nativeElement.scrollIntoView({block: 'nearest'});
  }

  retry() {
    this.start(this.kind() === 'CUSTOMER' ? 'poll' : 'open');
  }

  start(action: 'open' | 'poll' | 'refresh') {
    const kind = this.kind();
    const id = this.requestId();
    this.work.unsubscribe();
    const scope = this.work = new Subscription();
    this.history.set(null);
    this.historyError.set(false);
    this.historic.set(null);
    this.cooldown.set(false);
    this.busy.set(true);
    this.problem.set('');
    const started = Date.now();
    const load = (mode: 'open' | 'poll' | 'refresh') => {
      const request = this.research.check(kind, id, mode);
      scope.add(request.subscribe({
        next: result => {
          this.view.set(result);
          if (kind === 'CUSTOMER' && mode !== 'poll') this.research.customerUpdated.next({id, from: this});
          if (result.state === 'RUNNING' && Date.now() - started < 180000) {
            const delay = Date.now() - started < 10000 ? 1100 : 2700;
            const timer = setTimeout(() => load('poll'), delay);
            scope.add(() => clearTimeout(timer));
            return;
          }
          this.busy.set(false);
          this.problem.set(this.explain(result.state));
          const wait = result.refreshAt ? Date.parse(result.refreshAt) - Date.now() : 0;
          this.cooldown.set(wait > 0);
          if (wait > 0) {
            const timer = setTimeout(() => this.cooldown.set(false), wait + 100);
            scope.add(() => clearTimeout(timer));
          }
        },
        error: () => {
          this.busy.set(false);
          this.problem.set('De bedrijfscheck kon niet laden. Probeer het opnieuw.');
        },
      }));
    };
    load(action);
  }

  private explain(state: string): string {
    switch (state) {
      case 'RUNNING': return 'Het onderzoek duurt langer dan verwacht.';
      case 'LIMITED': return 'De limiet voor bedrijfschecks is bereikt. Probeer het later opnieuw.';
      case 'BUSY': return 'Alle controles zijn bezet. Probeer het zo opnieuw.';
      case 'NONE': return this.kind() === 'CUSTOMER' ? '' : 'De gegevens van de aanvraag zijn veranderd.';
      case 'OFF': return 'De bedrijfscheck staat tijdelijk uit.';
      case 'FAILED': return 'Het onderzoek is onderbroken.';
      default: return '';
    }
  }
}
