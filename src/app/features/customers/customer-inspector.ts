import { RouterLink } from '@angular/router';
import { NumPipe } from '../../shared/pipes';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { countryName } from '../../core/api/geo';
import { Customer } from '../../core/api/models';
import { CustomerPicker } from '../../shared/customer-picker';
import { Icon } from '../../shared/icon';
import { crmStatusLabel, customerSince } from './customer-form';

@Component({
  selector: 'app-customer-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, CustomerPicker, RouterLink, NumPipe],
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

      @if (account.partner && account.id) {
        <section class="cl-agreement" aria-label="Standaard partnerafspraak">
          <h3>Partner · nieuwe containers</h3>
          <div><span>Partner financiert vooraf</span><b>{{ (account.partnerCostPct ?? 100) | num }}%</b></div>
          <div><span>Resultaat voor ENROSED</span><b>{{ (account.partnerSharePct ?? 50) | num }}%</b></div>
          <a routerLink="/purchasing" [queryParams]="{ partnerId: account.id }" [info]="{ partnerId: account.id, name: account.company }"
             (click)="containers.emit()">Containers van deze partner <app-icon name="chevron-right" [size]="15" /></a>
        </section>
      }
      <dl>
        <div><dt>E-mail</dt><dd>
          @if (account.email) { <a [href]="'mailto:' + account.email">{{ account.email }}</a> }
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
  readonly containers = output<void>();
  readonly crmStatusLabel = crmStatusLabel;
  readonly since = computed(() => customerSince(this.customer().createdAt));
  readonly country = computed(() => countryName(this.customer().countryCode));
  readonly address = computed(() => [this.customer().postalCode, this.customer().city].filter(Boolean).join(' '));
}
