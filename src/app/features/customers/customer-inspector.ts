import { CompanyResearchCard } from '../company-research/company-research-card';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { countryName } from '../../core/api/geo';
import { Customer } from '../../core/api/models';
import { CustomerPicker } from '../../shared/customer-picker';
import { CustomerInsightBlock } from './customer-insight';
import { DossierMail } from '../../shared/dossier-mail';
import { Icon } from '../../shared/icon';
import { crmStatusLabel, customerSince } from './customer-form';

@Component({
  selector: 'app-customer-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanyResearchCard, DossierMail, Icon, CustomerPicker, CustomerInsightBlock, RouterLink],
  styleUrl: './customer-inspector.scss',
  template: `
    @let account = customer();
    <section class="inspector" [class.compact]="!!choices()" aria-label="Klantgegevens">
      <header class="identity">
        <span class="avatar" aria-hidden="true">{{ account.company.trim().slice(0, 1).toUpperCase() }}</span>
        <div>
          <h2 [class.sr-only]="canSwitch()">{{ account.company }}</h2>
          @if (canSwitch()) {
            <!-- Jump by country, VAT or e-mail inside the current results.
                 This changes only the preview, never the active filters. -->
            <app-customer-picker label="Klant bekijken" [customers]="choices() ?? []" [value]="account.id"
                                 [selectedLabel]="account.company" (changed)="picked.emit($event)" />
          }
          @if (account.contact) { <p>{{ account.contact }}</p> }
        </div>
      </header>

      @if (account.crmStatus || since()) {
        <div class="status">
          @if (account.crmStatus) { <span>{{ crmStatusLabel(account.crmStatus) }}</span> }
          @if (since(); as date) { <small>{{ date }}</small> }
        </div>
      }

      @if (account.id; as id) {
        @defer (on viewport) {
          <app-company-research kind="CUSTOMER" [requestId]="id" [customer]="account" [compact]="true"
                                [identity]="checkIdentity()" [overviewLink]="true" (openDossier)="research.emit()" (edit)="review.emit()" />
        } @placeholder { <div>Bedrijfscheck</div> }
      }

      <dl>
        <div><dt>E-mail</dt><dd>
          @if (account.email) { <a routerLink="/mail" [queryParams]="{ nieuw: 1, aan: account.email }">{{ account.email }}</a> }
          @else { <span class="missing">Geen e-mailadres</span> }
        </dd></div>
        @if (account.phone) {
          <div><dt>Telefoon</dt><dd><a [href]="'tel:' + account.phone">{{ account.phone }}</a></dd></div>
        }
        @if (account.address || address() || country()) {
          <div><dt>Adres</dt><dd>
            @if (account.address) { <span>{{ account.address }}</span> }
            @if (address(); as line) { <span>{{ line }}</span> }
            @if (country(); as countryName) { <span>{{ countryName }}</span> }
          </dd></div>
        }
        @if (account.vatNumber) { <div><dt>Btw-nummer</dt><dd>{{ account.vatNumber }}</dd></div> }
        @if (account.incoterm) { <div><dt>Levering</dt><dd>{{ account.incoterm }}</dd></div> }
        @if (account.paymentTerms) { <div><dt>Betaling</dt><dd>{{ account.paymentTerms }}</dd></div> }
      </dl>

      @if (account.id; as customerId) {
        <!-- The list keeps a hidden inspector on phones. Only the visible one needs mail. -->
        @defer (on viewport) {
          <app-customer-insight [customerId]="customerId" />
          <app-dossier-mail kind="customer" [recordId]="customerId" />
        } @placeholder { <div></div> }
      }

      @if (showEdit()) {
        <button class="btn btn--primary" type="button" (click)="edit.emit()">
          <app-icon name="pencil" [size]="16" /> Bewerken
        </button>
      }
    </section>
  `,
})
export class CustomerInspector {
  readonly customer = input.required<Customer>();
  readonly choices = input<readonly Customer[] | null>(null);
  protected readonly canSwitch = computed(() => (this.choices()?.length ?? 0) > 1);
  readonly picked = output<number>();
  readonly showEdit = input(true);
  readonly edit = output<void>();
  readonly review = output<void>();
  readonly research = output<void>();
  readonly checkIdentity = computed(() => {
    const {company, countryCode, vatNumber, contact} = this.customer();
    return JSON.stringify([company, countryCode, vatNumber, contact]);
  });
  readonly crmStatusLabel = crmStatusLabel;
  readonly since = computed(() => customerSince(this.customer().createdAt));
  readonly country = computed(() => countryName(this.customer().countryCode));
  readonly address = computed(() => [this.customer().postalCode, this.customer().city].filter(Boolean).join(' '));
}
