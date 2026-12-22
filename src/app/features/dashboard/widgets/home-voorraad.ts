import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { withAllLocations } from '../../analyses/analyses-stock';
import { HomeData } from '../home-data';
import { HomeWidget, amount, count } from './home-w';

/**
 * Voorraad (spec-home §6.6): the known stock cost and its pieces, the pieces
 * without a cost (only when there are any), and the coverage note when
 * pieces have no cost or products no known stock - the old home's formula,
 * the same as Analyses › Voorraad, over every stock location as there
 * (withAllLocations, design/analyses2 D-H2; the warehouse alone when the
 * levels could not load). In pieces: a display counts what it holds.
 */
@Component({
  selector: 'app-home-voorraad',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HomeWidget],
  template: `
    <app-home-w [variant]="variant()" kind="voorraad" title="Bekende voorraadkost" icon="stock" tone="blue" link="/analyses/inventory" [state]="state()">
      @if (state() === 'ready') {
        @let desk = variant() === 'desk';
        <span class="home-w__value">{{ whole(stock().eur) }}</span>
        <dl class="home-w__kv">
          <div><dt>{{ desk ? 'Met bekende kost' : 'Met kost' }}</dt><dd>{{ count(stock().pieces) }} st</dd></div>
          @if (stock().unvalued) { <div class="is-warn"><dt>Zonder kost</dt><dd>{{ count(stock().unvalued) }} st</dd></div> }
        </dl>
        @if (stock().unvalued || stock().unknown) {
          <span class="home-w__note is-warn">{{ desk ? 'Kostdekking is nog niet volledig' : 'Kostdekking nog niet volledig' }}</span>
        }
      }
    </app-home-w>
  `,
})
export class HomeVoorraad {
  readonly data = inject(HomeData);
  readonly variant = input<'desk' | 'phone'>('desk');
  /* The first load waits for the levels too, so the figure never jumps from the warehouse to every location. */
  readonly state = computed(() => {
    const state = this.data.combined('voorraad');
    return state === 'ready' && this.data.stockLevels() === undefined ? 'loading' : state;
  });
  readonly whole = amount;
  readonly count = count;
  readonly stock = computed(() => {
    let eur = 0;
    let pieces = 0;
    let unvalued = 0;
    let unknown = 0;
    const levels = this.data.stockLevels();
    const perUnit = new Map(levels?.map((level) => [level.productId, level.piecesPerUnit || 1]));
    for (const product of levels ? withAllLocations(this.data.products(), levels) : this.data.products()) {
      if (product.inventoryKnown !== true) { unknown++; continue; }
      if (product.stockQuantity <= 0) continue;
      const held = Math.round(product.stockQuantity * (perUnit.get(product.id!) ?? 1));
      if (product.landedCostEur == null) { unvalued += held; continue; }
      eur += product.stockQuantity * product.landedCostEur;
      pieces += held;
    }
    return { eur, pieces, unvalued, unknown };
  });
}
