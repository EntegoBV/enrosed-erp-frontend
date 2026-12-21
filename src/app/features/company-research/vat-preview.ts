import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { Auth } from '../../core/api/auth';
import { CompanyResearchApi, CustomerSource, ResearchView, VatPreview } from '../../core/api/company-research-api';
import { Icon } from '../../shared/icon';
import { CompanyFields, CompanyPatch, CompanySuggestionPanel } from './company-suggestion';

type Query = {company: string; countryCode: string; vatNumber: string};

function key(customer: CompanyFields) {
  return JSON.stringify([customer.company, customer.countryCode, customer.vatNumber, customer.id]);
}

@Component({
  selector: 'app-vat-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanySuggestionPanel, Icon],
  template: `
    <section aria-label="Bedrijfsgegevens opzoeken">
      <div class="actions">
        @if (ai()) {
          <button class="btn btn--primary" type="button" [disabled]="busy() || !canSearch()" (click)="search()">
            <app-icon name="auto" [size]="17"/>{{ busy() && running() ? 'AI onderzoekt…' : autoFill() ? 'Zoek met AI en vul in' : 'Zoek bedrijf met AI' }}
          </button>
        }
        <button class="btn btn--sm" type="button" [disabled]="busy() || !customer().vatNumber?.trim()" (click)="check()">
          <app-icon name="bank" [size]="16"/>{{ busy() && !running() ? 'VIES raadplegen…' : ai() ? 'Alleen btw controleren' : 'Btw controleren en adres zoeken' }}
        </button>
      </div>
      @if (ai() && !preview() && !message()) {
        <small>AI zoekt op naam, land en btw-nummer. {{ autoFill() ? 'Alleen lege velden met bevestigde gegevens worden ingevuld.' : 'Kies zelf welke gegevens je overneemt.' }}</small>
      }
      @if (message() || busy()) {
        <div class="status" role="status" [class.busy]="busy()">
          @if (busy()) { <i></i> }
          <span>{{ message() || (running() ? 'Bedrijf en registratie zoeken…' : 'Btw-nummer controleren…') }}</span>
        </div>
      }
      @if (preview(); as result) {
        @let info = report();
        @let offer = result.suggestion || result.reviewAddress;
        <div class="result">
          <div class="head">
            @if (result.vat.name || offer?.company) { <b>{{ offer?.company || result.vat.name }}</b> }
            @if (result.vat.status === 'VALID' || offer?.alternative) {
              <span class="valid"><app-icon name="check" [size]="13"/> Btw geldig</span>
            }
          </div>
          @if (result.vat.address && !offer?.address) { <p>{{ result.vat.address }}</p> }
          @if (info?.activity; as business) {
            <p>{{ business.text }} <a [href]="business.url" target="_blank" rel="noopener noreferrer">{{ business.source }} ↗</a></p>
          } @else if (info?.registry?.activity) { <p>{{ info?.registry?.activity }}</p> }
          @if (info?.analysis?.holder?.activity; as fact) {
            <p><b>Activiteit bij het nummer</b> · {{ fact.text }} <a [href]="fact.url" target="_blank" rel="noopener noreferrer">{{ fact.source }} ↗</a></p>
          }
          @if (info?.founded || info?.turnover || info?.analysis?.profile?.links?.length) {
            <div class="head">
              @if (info?.founded; as year) { <a [href]="year.url" target="_blank" rel="noopener noreferrer">Sinds {{ year.text }} ↗</a> }
              @if (info?.turnover; as turnover) { <a [href]="turnover.url" target="_blank" rel="noopener noreferrer">Omzet {{ turnover.year }} · {{ turnover.amount }} ↗</a> }
              @for (link of info?.analysis?.profile?.links; track link.url) {
                <a [href]="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }} ↗</a>
              }
            </div>
          }
          @if (autoFill() && filled && offer && fresh()) {
            <p class="filled">{{ offer.address }} {{ offer.postalCode }} {{ offer.city }}</p>
            <details>
              <summary>Vergelijk met de officiële gegevens</summary>
              <app-company-suggestion [customer]="customer()" [suggestion]="offer" [editing]="true"
                [holder]="result.reviewAddress ? result.vat.name : null" [supplemental]="supplemental()" [otherOffice]="info?.analysis?.holder?.office?.text ?? null"
                (apply)="use($event)" />
            </details>
          } @else if (offer && fresh()) {
            <app-company-suggestion [customer]="customer()" [suggestion]="offer" [editing]="true"
              [holder]="result.reviewAddress ? result.vat.name : null" [supplemental]="supplemental()" [otherOffice]="info?.analysis?.holder?.office?.text ?? null"
              [application]="application()" (apply)="use($event)" />
          } @else if (offer && !busy()) {
            <p>Dit voorstel is ouder dan één dag. Controleer het nummer opnieuw.</p>
            @if (ai()) { <button type="button" class="btn btn--sm" (click)="search(true)">Voorstel vernieuwen</button> }
          }
        </div>
      }
    </section>
  `,
  styles: `
    :host { min-width: 0; display: block; }
    section, .result { display: grid; grid-template-columns: minmax(0,1fr); gap: 9px; color: var(--ink); font-size: 13px; overflow-wrap: anywhere; }
    .actions, .head, .status, .valid { display: flex; align-items: center; gap: 8px; }
    .actions, .head { flex-wrap: wrap; }
    button.btn { min-height: 43px; white-space: normal; gap: 6px; height: auto; font-size: 13px; }
    p, small { margin: 0; color: var(--ink-2); line-height: 1.45; }
    small, a { font-size: 12.5px; }
    .status { color: var(--ink-2); font-weight: 570; line-height: 1.42; }
    .busy { color: var(--rose-dark); }
    i { display: block; border: 2px solid var(--rose-line); border-top-color: var(--rose-dark); flex: none; width: 15px; height: 15px; border-radius: 50%; animation: spin 1s linear infinite; }
    .result { border: 1px solid var(--rose-line); border-radius: 14px; padding: 12px; background: var(--surface-2); }
    .filled { font-weight: 630; color: var(--ink); }
    .filled:empty { display: none; }
    summary { cursor: pointer; color: var(--rose-dark); min-height: 36px; font-weight: 630; padding-block: 6px; }
    .head:empty { display: none; }
    .valid { background: var(--ok-soft); color: var(--ok); font-size: 12px; border-radius: 8px; padding: 3px 7px; font-weight: 660; gap: 4px; }
    a { color: var(--rose-dark); text-underline-offset: 3px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { i { animation: none; } }
    @media (max-width: 540px) { .actions button { width: 100%; } .result { padding: 9px; } }
  `,
})
export class VatPreviewCard {
  readonly customer = input.required<CompanyFields>();
  readonly application = input(false);
  readonly supplemental = input<CustomerSource[]>([]);
  readonly ai = input(false);
  readonly autoFill = input(false);
  readonly apply = output<CompanyPatch>();
  readonly preview = signal<VatPreview | null>(null);
  readonly report = signal<ResearchView['report']>(null);
  readonly busy = signal(false);
  readonly running = signal(false);
  readonly message = signal('');
  readonly fresh = computed(() => {
    const result = this.preview();
    const date = result?.suggestion?.checkedAt ?? result?.reviewAddress?.checkedAt;
    return !!date && Date.parse(date) + 86400000 > Date.now();
  });
  readonly canSearch = computed(() => {
    const c = this.customer();
    return !!c.countryCode && ((c.company ?? '').trim().length >= 3 || !!c.vatNumber?.trim());
  });
  private readonly research = inject(CompanyResearchApi);
  private readonly auth = inject(Auth);
  private readonly identity = computed(() => key(this.customer()));
  private work = new Subscription();
  private expected = '';
  private session: unknown;
  private timer?: ReturnType<typeof setTimeout>;
  filled = false;
  private original = '';

  constructor() {
    effect(() => {
      const current = this.identity();
      const session = this.auth.workspaceSession();
      if (current !== this.expected || session !== this.session) this.reset();
      this.expected = current;
      this.session = session;
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private stop() { clearTimeout(this.timer); this.work.unsubscribe(); }

  private reset() {
    this.stop();
    this.work = new Subscription();
    this.preview.set(null);
    this.report.set(null);
    this.busy.set(false);
    this.running.set(false);
    this.message.set('');
    this.filled = false;
  }

  private live() {
    return !this.work.closed && this.expected === this.identity() && this.session === this.auth.workspaceSession();
  }

  use(patch: CompanyPatch) {
    if (!this.live() || !this.fresh()) return;
    this.expected = key({ ...this.customer(), ...patch });
    this.filled = true;
    this.apply.emit(patch);
  }

  private show(result: VatPreview) {
    this.preview.set(result);
    const vat = result.vat;
    if (result.suggestion?.alternative) this.message.set('Een passend btw-nummer is onafhankelijk bevestigd in VIES.');
    else switch (vat.status) {
      case 'VALID':
        this.message.set(vat.countryMismatch ? 'Btw geldig. Het land wijkt af. Controleer het land op de fiche.'
          : vat.nameMatch === 'DIFFERENT' ? 'Btw geldig. De naam wijkt af. Controleer de houder vóór je het adres overneemt.'
          : vat.name ? 'VIES bevestigt dit btw-nummer.' : 'VIES bevestigt het nummer zonder bedrijfsnaam.');
        break;
      case 'PENDING': this.message.set('Btw-nummer controleren…'); break;
      case 'MISSING': this.message.set('Geen bevestigd btw-nummer op deze naam en dit land gevonden.'); break;
      case 'FORMAT': this.message.set('Controleer de landcode, lengte en cijfers van het btw-nummer.'); break;
      case 'INVALID': this.message.set('VIES bevestigt geen registratie voor EU-handel.'); break;
      case 'UNSUPPORTED': this.message.set('Dit land valt buiten VIES.'); break;
      default: this.message.set('VIES is tijdelijk niet bereikbaar. Probeer het later opnieuw.');
    }
  }

  check() {
    const {company, countryCode, vatNumber} = this.customer();
    if (!this.auth.workspaceSession() || this.busy() || !vatNumber?.trim()) return;
    this.reset();
    this.busy.set(true);
    this.work.add(this.research.preview(company, countryCode, vatNumber).subscribe({
      next: result => {
        if (!this.live()) return;
        this.show(result);
        this.busy.set(false);
      },
      error: error => {
        this.busy.set(false);
        this.message.set(error.status === 429 ? 'De controlelimiet is bereikt. Probeer het later opnieuw.'
          : 'De btw-controle is tijdelijk niet beschikbaar.');
      },
    }));
  }

  search(refresh = false) {
    if (!this.auth.workspaceSession() || !this.canSearch() || !this.ai() || this.busy()) return;
    this.reset();
    const c = this.customer();
    const company = (c.company || '').trim();
    if (company && c.contact?.trim().toLowerCase() === company.toLowerCase()) {
      this.message.set('Gebruik een bedrijfsnaam die verschilt van de contactpersoon of controleer alleen het btw-nummer.');
      return;
    }
    this.original = JSON.stringify([c.address, c.city, c.postalCode]);
    this.busy.set(true);
    this.running.set(true);
    this.lookup({company, countryCode: c.countryCode, vatNumber: c.vatNumber?.trim() || ''}, refresh ? 'refresh' : 'open', Date.now());
  }

  private lookup(query: Query, mode: 'open' | 'poll' | 'refresh', start: number) {
    if (!this.live()) return;
    this.work.add(this.research.draft(query.company, query.countryCode, query.vatNumber, mode).subscribe({
      next: view => {
        if (!this.live()) return;
        const pending = view.state === 'RUNNING';
        const data = view.report;
        const current = data && (view.state === 'READY' || (pending && data.aiState === 'PENDING'));
        if (data && current) {
          this.report.set(data);
          this.show({ vat: data.vat, suggestion: data.suggestion ?? null, reviewAddress: data.reviewAddress });
          const s = data.suggestion, c = this.customer();
          if (this.autoFill() && !c.id && !this.filled && s && this.fresh() && !data.identityConflict
            && (data.vat.status === 'VALID' || s.alternative) && c.countryCode === s.countryCode) {
            const patch: CompanyPatch = {};
            if (!c.company?.trim() && s.company) patch.company = s.company;
            if (!c.vatNumber?.trim() && s.vatNumber) patch.vatNumber = s.vatNumber;
            if (s.address && s.postalCode && s.city && !c.address?.trim() && !c.postalCode?.trim() && !c.city?.trim()
                && this.original === JSON.stringify([c.address, c.city, c.postalCode])) {
              Object.assign(patch, {address: s.address, postalCode: s.postalCode, city: s.city});
            }
            if (Object.keys(patch).length) this.use(patch);
          }
        }
        if (pending && Date.now() - start < 180000) {
          this.message.set(!data || data.vat.status === 'MISSING' && !data.suggestion ? 'Registers en bedrijfswebsites doorzoeken…'
            : this.filled ? 'Gevonden gegevens ingevuld. Het bedrijfsprofiel wordt nog aangevuld…' : 'Bedrijfsprofiel en online kanalen zoeken…');
          this.timer = setTimeout(() => this.lookup(query, 'poll', start), Date.now() - start < 12000 ? 1200 : 2800);
          return;
        }
        this.busy.set(false);
        this.running.set(false);
        if (view.state === 'READY' && data) {
          if (this.filled) this.message.set('Gegevens ingevuld. Controleer ze vóór je opslaat.');
        } else this.message.set(view.state === 'LIMITED' ? 'De limiet voor AI-onderzoek is bereikt. Alleen btw controleren blijft beschikbaar.'
          : view.state === 'SKIPPED' ? 'Controleer de bedrijfsnaam en het land bij het btw-nummer.'
          : 'De uitgebreide check is nog niet beschikbaar. Probeer later opnieuw.');
      },
      error: () => {
        this.busy.set(false);
        this.running.set(false);
        this.message.set('Het onderzoek kon niet geladen worden. Je kunt opnieuw zoeken of alleen het btw-nummer controleren.');
      },
    }));
  }
}
