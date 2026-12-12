import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Customer } from '../../core/api/models';
import { Sheet } from '../../shared/ui';

@Component({
  selector: 'app-sales-customer-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    <button class="input studio-customer-trigger" type="button" [id]="buttonId()" [disabled]="disabled()"
            aria-haspopup="dialog" [attr.aria-expanded]="open()" (click)="show()">
      <span>{{ selected()?.company || 'Klant kiezen' }}</span>
      <span aria-hidden="true">⌄</span>
    </button>
    @if (open() && !disabled()) {
      <app-sheet class="studio-customer-dialog" title="Klant kiezen" (closed)="open.set(false)">
        <div body>
          <div class="studio-picker-search">
            <input #search data-initial-focus class="input" type="search" autocomplete="off" aria-label="Zoek een klant"
                   placeholder="Naam, plaats of btw-nummer" [value]="query()"
                   (input)="query.set(search.value)" (keydown.enter)="chooseOnlyMatch()" />
          </div>
          <div class="studio-customer-options" aria-label="Klanten">
            @for (customer of matches(); track customer.id) {
              <button type="button" class="studio-customer-option" [attr.aria-pressed]="customer.id === value()"
                      (click)="choose(customer)">
                <span class="studio-customer-option__name">
                  <strong>{{ customer.company }}</strong>
                  @if (customer.city || customer.countryCode || customer.vatNumber) {
                    <small>{{ locationLabel(customer) }}</small>
                  }
                </span>
                @if (customer.id === value()) { <span aria-hidden="true">✓</span> }
              </button>
            } @empty {
              <div class="empty" role="status">Geen klanten gevonden</div>
            }
          </div>
        </div>
      </app-sheet>
    }
  `,
})
export class SalesCustomerPicker {
  readonly customers = input.required<readonly Customer[]>();
  readonly buttonId = input.required<string>();
  readonly value = input<number | null | undefined>();
  readonly disabled = input(false);
  readonly changed = output<number>();

  readonly open = signal(false);
  readonly query = signal('');
  readonly selected = computed(() => this.customers().find((customer) => customer.id === this.value()));
  readonly matches = computed(() => {
    const terms = this.query().trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return this.customers().filter((customer) => {
      if (customer.id === null) return false;
      const label = [customer.company, customer.contact, customer.city, customer.countryCode, customer.vatNumber]
        .join(' ').toLocaleLowerCase();
      return terms.every((term) => label.includes(term));
    });
  });

  locationLabel(customer: Customer): string {
    return [customer.city, customer.countryCode, customer.vatNumber].filter(Boolean).join(' · ');
  }

  show(): void {
    this.query.set('');
    this.open.set(true);
  }

  choose(customer: Customer): void {
    if (customer.id === null || this.disabled()) return;
    if (customer.id !== this.value()) this.changed.emit(customer.id);
    this.open.set(false);
  }

  chooseOnlyMatch(): void {
    if (this.matches().length === 1) this.choose(this.matches()[0]);
  }
}
