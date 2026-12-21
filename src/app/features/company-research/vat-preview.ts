import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { Auth } from '../../core/api/auth';
import { CompanyResearchApi, VatPreview } from '../../core/api/company-research-api';
import { CompanyFields, CompanyPatch, CompanySuggestionPanel } from './company-suggestion';

@Component({
  selector: 'app-vat-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanySuggestionPanel],
  template: `
    <section aria-label="Btw-controle voor het opslaan">
      <button class="btn btn--sm" type="button" [disabled]="busy() || !customer().vatNumber?.trim()" (click)="check()">
        {{ busy() ? 'VIES raadplegen…' : 'Btw controleren en adres zoeken' }}
      </button>
      @if (message()) { <p role="status">{{ message() }}</p> }
      @if (preview(); as result) {
        @if (result.vat.name) { <b>{{ result.vat.name }}</b> }
        @if (result.vat.address) { <p>{{ result.vat.address }}</p> }
        @if (result.suggestion; as suggestion) {
          <app-company-suggestion [customer]="customer()" [suggestion]="suggestion" [editing]="true" [application]="application()" (apply)="apply.emit($event)" />
        }
      }
    </section>
  `,
  styles: `
    section { display: grid; gap: 7px; color: var(--ink); font-size: 13px; overflow-wrap: anywhere; }
    button.btn { min-height: 42px; justify-self: start; white-space: normal; height: auto; }
    p { margin: 0; color: var(--ink-2); }
  `,
})
export class VatPreviewCard {
  readonly customer = input.required<CompanyFields>();
  readonly application = input(false);
  readonly apply = output<CompanyPatch>();
  readonly preview = signal<VatPreview | null>(null);
  readonly busy = signal(false);
  readonly message = signal('');
  private readonly research = inject(CompanyResearchApi);
  private readonly auth = inject(Auth);
  private readonly identity = computed(() => {
    const {company, countryCode, vatNumber, id} = this.customer();
    return JSON.stringify([company, countryCode, vatNumber, id]);
  });
  private work?: Subscription;

  constructor() {
    effect(cleanup => {
      this.identity();
      this.auth.workspaceSession();
      this.preview.set(null);
      this.busy.set(false);
      this.message.set('');
      cleanup(() => this.work?.unsubscribe());
    });
  }

  check() {
    const {company, countryCode, vatNumber} = this.customer();
    if (!this.auth.workspaceSession() || this.busy() || !vatNumber?.trim()) return;
    this.preview.set(null);
    this.message.set('');
    this.busy.set(true);
    this.work = this.research.preview(company, countryCode, vatNumber).subscribe({
      next: result => {
        this.preview.set(result);
        this.busy.set(false);
        const vat = result.vat;
        switch (vat.status) {
          case 'VALID':
            this.message.set(vat.countryMismatch ? 'Btw geldig. Het land wijkt af. Controleer het land op de fiche.'
              : vat.nameMatch === 'DIFFERENT' ? 'Btw geldig. De opgegeven naam wijkt af. Controleer de onderneming.'
              : vat.name ? 'VIES bevestigt dit btw-nummer.' : 'VIES bevestigt het nummer zonder bedrijfsnaam.');
            break;
          case 'FORMAT': this.message.set('Controleer de landcode, lengte en cijfers van het btw-nummer.'); break;
          case 'INVALID': this.message.set('VIES bevestigt geen registratie voor EU-handel.'); break;
          case 'UNSUPPORTED': this.message.set('Dit land valt buiten VIES.'); break;
          default: this.message.set('VIES is tijdelijk niet bereikbaar. Probeer het later opnieuw.');
        }
      },
      error: error => {
        this.busy.set(false);
        this.message.set(error.status === 429 ? 'De controlelimiet is bereikt. Probeer het later opnieuw.'
          : 'De btw-controle is tijdelijk niet beschikbaar.');
      },
    });
  }
}
