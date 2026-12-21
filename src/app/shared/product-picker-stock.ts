import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Product } from '../core/api/models';
import { productSalesUnit, unitCount } from '../features/products/product-sales-unit';
import { IncomingPill } from './incoming-pill';
import type { Incoming } from './product-incoming';
import { cartonUnits } from './sales-quantity-entry';

/** Count only full outer cartons. Remainders are still part of the stock in sales units. */
export function cartonBreakdown(quantity: number, product: Product): string | null {
  const per = cartonUnits(product);
  if (per <= 1 || quantity < 0) return null;
  const full = Math.floor(quantity / per);
  const loose = quantity % per;
  if (full === 0 && loose > 0) return 'Geen volle omdoos';
  return full.toLocaleString('nl-BE') + (full === 1 ? ' omdoos' : ' omdozen')
    + (loose ? ' + ' + loose.toLocaleString('nl-BE') + ' los' : '');
}

/** The same availability in the quantity step and the product sheet. All comparisons are in sales units. */
@Component({
  selector: 'app-picker-stock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IncomingPill],
  template: `
    <div class="stock" [class.short]="missing() > 0 || (count() ?? 0) <= 0" [class.unknown]="loading() || count() === null">
      <span class="source">{{ loading() ? 'Voorraad laden…' : temporary() ? 'Tijdelijke voorraad' : 'Werkelijke voorraad' }}</span>
      @if (!loading()) {
        @if (count() === null) {
          <strong>Nog niet bevestigd</strong>
        } @else {
          <strong>{{ cartons() && boxes() ? boxes() : pieces() }}</strong>
          @if (boxes()) { <span class="unit">{{ cartons() ? pieces() : boxes() }}</span> }
        }
        <span class="warning" aria-live="polite">{{ missing() > 0 ? units(missing()) + ' tekort' : '' }}</span>
        @if (incoming(); as delivery) { <app-incoming-pill variant="inline" [value]="delivery" /> }
      }
    </div>
  `,
  styles: `
    :host { display:block; min-width:0 }
    .stock { display:grid; justify-items:start; gap:3px; font-size:12px; line-height:1.35;
      font-variant-numeric:tabular-nums; overflow-wrap:anywhere; --tone:var(--ok) }
    .source { color:var(--ink-2); font-weight:550; display:flex; align-items:center; gap:6px; font-size:11.5px }
    .source::before { content:""; width:7px; height:7px; border-radius:50%; flex:none; background:var(--tone) }
    .stock strong { font-size:14px; font-weight:690; color:var(--ink) }
    .unit { color:var(--muted) }
    .short { --tone:var(--danger) }
    .unknown { --tone:var(--muted) }
    .unknown strong { font-size:13px; font-weight:580 }
    .warning { color:var(--danger); background:var(--danger-soft, color-mix(in srgb,var(--danger) 9%,transparent));
      border-radius:6px; padding:3px 7px; font-weight:660; font-size:11.5px }
    .warning:empty { display:none }
    app-incoming-pill { max-width:100%; margin-top:2px }
  `,
})
export class PickerStock {
  readonly product = input.required<Product>();
  readonly count = input.required<number | null>();
  readonly requested = input(0);
  readonly temporary = input(false);
  readonly cartons = input(false);
  readonly loading = input(false);
  readonly incoming = input<Incoming | null>(null);
  readonly missing = computed(() => {
    const count = this.count();
    return count == null ? 0 : Math.max(0, this.requested() - Math.max(0, count));
  });
  readonly pieces = computed(() => this.units(this.count() ?? 0));
  readonly boxes = computed(() => cartonBreakdown(this.count() ?? 0, this.product()));

  units(count: number): string {
    return unitCount(productSalesUnit(this.product()), count);
  }
}
