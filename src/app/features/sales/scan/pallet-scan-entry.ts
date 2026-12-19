import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { SalesOrderView } from '../../../core/api/models';
import { PalletScanPanel } from './pallet-scan-panel';

/** Leave the camera, decoder and picking session unloaded until a staff member opens this order. */
@Component({
  selector: 'app-pallet-scan-entry',
  imports: [PalletScanPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (available()) {
      <button type="button" class="scan-open" aria-haspopup="dialog" [disabled]="disabled()"
              [title]="disabled() ? 'Bewaar eerst de order' : 'Omdozen scannen'" (click)="opened.set(view().order.id)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M6 8v8m4-8v8m3-8v8m2-8v8m3-8v8"/>
        </svg>
        {{ title() }}
        @if (last()?.id === view().order.id && last()?.tally) { <span class="recent">{{ last()?.tally }}</span> }
      </button>
      @defer (when opened()) {
        @if (opened() === view().order.id) {
          <app-pallet-scan-panel [orderId]="view().order.id" [customer]="customer()" (closed)="finished($event)" />
        }
      } @loading { <span role="status">Scanner openen…</span> }
        @error { <span role="alert">Scanner niet geladen. Vernieuw de pagina.</span> }
    }
  `,
  styles: `
    :host {display:block}
    :host:empty {display:none}
    .scan-open {display:inline-flex;align-items:center;justify-content:center;gap:8px;
      border:1px solid color-mix(in srgb,var(--accent,#600d2e) 18%,transparent);border-radius:14px;
      color:var(--accent,#600d2e);background:color-mix(in srgb,currentColor 7%,var(--surface,#fff));
      font:inherit;font-weight:650;font-size:14px;cursor:pointer;min-height:44px;width:100%;padding:8px 14px}
    .scan-open:hover {background:color-mix(in srgb,currentColor 13%,var(--surface,#fff))}
    .scan-open:disabled {opacity:.55;cursor:default}
    .scan-open svg {width:22px;height:22px}
    .recent {border-radius:16px;padding:3px 8px;background:var(--rose-soft);font-variant-numeric:tabular-nums;font-size:13px}
    :host(.scan-header) .scan-open {min-height:34px;border-radius:10px;font-size:13px;padding:5px 12px;white-space:nowrap}
    :host(.scan-header) .scan-open svg {width:18px;height:18px}
    :host(.scan-summary) {margin:10px 12px}
    :host(.scan-summary) .scan-open {min-height:48px}
    @media(prefers-reduced-motion:no-preference){.scan-open:active {transform:scale(.982)}.scan-open{transition:transform .15s,background .16s}}
  `
})
export class PalletScanEntry {
  readonly view = input.required<SalesOrderView>();
  readonly customer = input<string | null | undefined>();
  readonly disabled = input(false);
  readonly opened = signal<number | null>(null);
  readonly last = signal<{ id: number; tally: string } | null>(null);
  readonly title = computed(() => {
    const order = this.view().order;
    return order.archivedAt || order.goodsShippedAt || ['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(order.status)
      ? 'Telling bekijken' : order.palletProfile === 'DEENSE_KAR' ? 'Kar scannen' : 'Pallet scannen';
  });

  finished(tally: string): void {
    this.last.set({ id: this.view().order.id, tally });
    this.opened.set(null);
  }
  readonly available = computed(() => {
    const data = this.view();
    return data.order.id > 0 && data.order.docType !== 'CREDITNOTA' && data.order.loadMode !== 'LOOSE_CARTONS'
      && data.order.purpose !== 'PARTNER_ADVANCE' && data.advanceBilling?.stage !== 'ADVANCE'
      && !data.reportBacked && !data.webOrder?.customerCancelledAt
      && data.priced?.lines?.some(line => !line.unavailable && line.cartons > 0);
  });
}
