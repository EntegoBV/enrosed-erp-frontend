import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { Icon } from '../../shared/icon';
import { DateNlPipe, DateTimeNlPipe, EurPipe } from '../../shared/pipes';
import { CustomerInsightStore } from '../customers/customer-insight-store';

/** This panel reads the ERP independently. Nothing in it is sent to research providers. */
@Component({
  selector: 'app-company-relation',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, DateNlPipe, DateTimeNlPipe, EurPipe],
  template: `
    @let current = state();
    <section aria-label="Handelsrelatie met ENROSED">
      <header>
        <span><app-icon name="sales" [size]="17" /></span>
        <h4>Bij ENROSED</h4>
        <small>Interne cijfers</small>
      </header>
      @if (current?.figures(); as f) {
        @if (f.documents) {
          <div class="metrics">
            <div><small>Gefactureerd in {{ f.year }}</small><b>{{ f.invoicedThisYear | eur }}</b><span>Excl. btw</span></div>
            <div><small>Openstaand</small><b>{{ f.openInclVat | eur }}</b>
              @if (f.overdueInclVat > 0) { <span class="overdue">{{ f.overdueInclVat | eur }} vervallen</span> }
              @else { <span>Incl. btw</span> }
            </div>
            <div><small>Bestellingen in 12 mnd.</small><b>{{ f.ordersLast12Months }}</b>
              <span>{{ f.lastOrder ? 'Laatste op ' + (f.lastOrder | dateNl) : 'Nog geen bestelling' }}</span>
            </div>
            <div><small>Open offertes</small><b>{{ f.openQuotes }}</b><span>{{ f.openQuotesExclVat | eur }} excl. btw</span></div>
          </div>
          @if (f.avgDaysToPay !== null || f.rhythmDays !== null) {
            <div class="pattern">
              @if (f.avgDaysToPay !== null) {
                <span><app-icon name="recent" [size]="14" />{{ f.avgDaysToPay === 0 ? 'Betaalt gemiddeld op factuurdatum' : 'Betaalt gemiddeld na ' + days(f.avgDaysToPay) }}</span>
              }
              @if (f.rhythmDays !== null) { <span><app-icon name="repeat" [size]="14"/>Bestelt gemiddeld om de {{ days(f.rhythmDays) }}</span> }
            </div>
          }
          @if (f.top.length) {
            <h5>Meest gekocht · 12 maanden</h5>
            @for (item of f.top.slice(0,3); track $index) {
              <div class="product"><span>{{ item.name }}</span><strong>{{ item.revenueExclVat | eur }}</strong></div>
            }
          }
        } @else {
          <p>Er zijn nog geen offertes of facturen op deze klantfiche.</p>
        }
        @if (current?.latest(); as advice) {
          <details class="advice">
            <summary>Bewaard verkoopadvies · {{ advice.createdAt | dateTimeNl }}</summary>
            @if (!current?.view()?.adviceCurrent) { <p>Dit advies hoort bij een eerdere stand van de klantcijfers.</p> }
            @for (bullet of advice.answer.bullets; track $index) { <p>{{ bullet.text }}</p> }
            @if (advice.answer.suggestion) { <p><b>{{ advice.answer.suggestion }}</b></p> }
          </details>
        }
        <footer>ERP · {{ current?.view()?.checkedAt | dateTimeNl }}</footer>
      } @else if (current?.error()) {
        <p>{{ current?.error() }} <button type="button" (click)="current?.load()">Opnieuw laden</button></p>
      } @else { <p>Interne cijfers ophalen…</p> }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; container-type: inline-size; }
    section { padding: 18px; border: 1px solid var(--line); background: var(--surface); border-radius: 17px;
      box-shadow: 0 3px 8px #2c192007; color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; }
    header, header > span, .product, .pattern, .pattern span { display: flex; align-items: center; gap: 8px; }
    header { flex-wrap: wrap; }
    h4, h5 { margin: 0; } h4 { font-size: 15px; font-weight: 720; } h5 { margin-block: 14px 5px; font-size: 13px; }
    header > span { width: 31px; height: 31px; justify-content: center; color: var(--ok); background: var(--ok-soft); border-radius: 10px; }
    header small { margin-left: auto; font-size: 12px; color: var(--muted); }
    .metrics { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 9px; margin-top: 13px; }
    .metrics div { display: flex; flex-direction: column; min-width: 0; background: var(--surface-2); padding: 11px; border-radius: 12px; gap: 3px; }
    .metrics small, .metrics span, footer, p, .pattern { color: var(--muted); font-size: 12px; }
    .metrics b { font-size: clamp(14px,4cqi,20px); letter-spacing: -.025em; font-weight: 720; line-height: 1.15; }
    .metrics .overdue { color: var(--warn); font-weight: 650; }
    .pattern { margin-top: 12px; flex-wrap: wrap; } .pattern span { gap: 5px; }
    p { margin: 13px 0 0; font-size: 13px; }
    .product { justify-content: space-between; gap: 4px 12px; flex-wrap: wrap; padding: 7px 0; border-top: 1px solid var(--line); }
    .advice { margin-top: 10px; padding: 11px; background: var(--ai-soft); border-radius: 12px; }
    .advice summary { cursor: pointer; color: var(--ai-ink); font-size: 13px; font-weight: 630; }
    .advice p { color: var(--ink-2); margin: 7px 0 0; }
    footer { padding-top: 9px; }
    button { font: inherit; color: var(--rose-dark); font-weight: bold; border: 0; background: none; cursor: pointer; }
    @container (min-width: 640px) { .metrics { grid-template-columns: repeat(4, minmax(0,1fr)); } }
    @container (max-width: 370px) { section { padding: 14px; } .metrics div { padding: 9px; } .metrics b { font-size: 14px; } }
    @container (max-width: 274px) { .metrics { grid-template-columns: 1fr; } }
  `,
})
export class CompanyRelation {
  readonly customerId = input.required<number>();
  private readonly store = inject(CustomerInsightStore);
  readonly state = computed(() => this.store.forCustomer(this.customerId()));
  constructor() {
    effect(cleanup => {
      const current = this.state();
      if (!current) return;
      const detach = untracked(() => current.attach());
      cleanup(() => untracked(() => { detach(); this.store.trim(); }));
    });
  }
  days(days: number) { return days + (days === 1 ? ' dag' : ' dagen'); }
}
