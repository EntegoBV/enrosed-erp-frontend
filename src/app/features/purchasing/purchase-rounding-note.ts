import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { LandedCostLine } from '../../core/api/models';
import { EurPipe, shownRest } from '../../shared/pipes';

/** Per-unit rounding only explains the displayed prices. It is never a cost item. */
@Component({
  selector: 'app-purchase-rounding-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EurPipe],
  template: `
    @if (difference(); as difference) {
      <details>
        <summary>Hoe is dit afgerond?</summary>
        <p>De kostprijs wordt pas na het optellen afgerond. Rond je elke kost apart naar boven af,
          dan kom je {{ (difference < 0 ? -difference : difference) | eur }} {{ difference < 0 ? 'hoger' : 'lager' }} uit.</p>
      </details>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    details { margin-inline: 12px; color: var(--muted); font-size: 13px; line-height: 1.4; white-space: normal; }
    :host(.ios-section__foot) { margin-top: 0; }
    :host(.ios-section__foot) details { margin-inline: 0; }
    summary { display: block; width: fit-content; margin-left: auto; padding: 8px 0; cursor: pointer;
      text-decoration: underline dotted; text-underline-offset: 3px; }
    summary::-webkit-details-marker { display: none; }
    summary:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    p { margin: 0 0 8px; color: var(--ink-2); text-align: left; }
  `,
})
export class PurchaseRoundingNote {
  readonly line = input.required<LandedCostLine>();
  readonly difference = computed(() => {
    const line = this.line();
    if (!(line.quantity > 0)) return 0;
    // Douanewaarde is a subtotal of the first three parts.
    const parts = [line.goodsEur, line.originEur, line.freightEur, line.dutyEur, line.destinationEur, line.extraRevenueEur,
      line.separateEur && line.separateEur > 0 ? line.separateEur : 0];
    return shownRest(line.landedUnitEur, parts.map(part => (part ?? 0) / line.quantity));
  });
}
