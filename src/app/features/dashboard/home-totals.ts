import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { salesAnalysis } from '../analyses/analysis-metrics';
import { eurWhole } from '../finance/cash-format';
import { ageText } from './home-figures';
import { HomeData } from './home-data';
import { counted } from './widgets/home-w';

@Component({
  selector: 'app-home-totals',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <ul aria-label="Financieel overzicht">
      @for (metric of metrics(); track metric.label) {
        @let value = amount(metric.value);
        <li>
          <a [routerLink]="metric.link" [queryParams]="metric.query">
            <span class="label">{{ metric.label }}</span>
            <strong [style.--n]="value.length">{{ value }}</strong>
            <span class="caption">{{ metric.caption }}</span>
          </a>
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    ul {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      padding: 0;
      margin: 0;
      list-style: none;
    }
    li { container-type: inline-size; }
    a {
      display: grid;
      align-content: start;
      gap: 3px;
      height: 100%;
      padding: 12px 14px;
      border-radius: 14px;
      background: var(--surface);
      border: 1px solid var(--line);
      box-shadow: var(--sh-1);
      color: var(--ink);
      text-decoration: none;
    }
    a:hover { background: color-mix(in srgb, var(--rose-soft) 55%, var(--surface-2)); }
    a:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    .label { font-size: 13px; font-weight: 580; }
    .caption { font-size: 12px; }
    .label, .caption { color: var(--muted); line-height: 1.3; }
    /* One line at every width: only an amount too long for its tile (30 px is its padding and border) gets smaller; the captions stay level. */
    strong {
      font-size: min(24px, calc((100cqi - 30px) / (var(--n) * .54)));
      font-weight: 740;
      font-variant-numeric: tabular-nums;
      line-height: 28.8px;
      letter-spacing: -.025em;
      white-space: nowrap;
    }
    @media (max-width: 899.98px) {
      ul { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      strong { font-size: clamp(18px, 5vw, 24px); }
    }
  `,
})
export class HomeTotals {
  private readonly data = inject(HomeData);
  private readonly invoiced = computed(() => {
    if (this.data.combined('verkoop') !== 'ready') return null;
    const { monthStart, today } = this.data.windows();
    return salesAnalysis(this.data.salesOrders(), [], { from: monthStart, to: today, today }).invoices.issuedValueEur;
  });
  readonly amount = eurWhole;
  readonly metrics = computed(() => {
    const cash = this.data.cash();
    const ages = cash.accounts.map(account => account.ageDays).filter((days): days is number => days !== null);
    const receivables = this.data.combined('verkoop') === 'ready' ? this.data.receivables() : null;
    return [
      {
        label: 'Op de bank',
        value: cash.startEur,
        caption: cash.state === 'no-reading' ? 'Saldo invullen' : ages.length ? 'Bijgewerkt ' + ageText(Math.max(...ages)) : 'Banksaldo',
        link: cash.state === 'no-reading' ? '/costs' : '/analyses/cash',
        query: cash.state === 'no-reading' ? { view: 'bank' } : null,
      },
      {
        label: 'Te ontvangen',
        value: receivables?.totalEur ?? null,
        caption: receivables ? counted(receivables.count, 'open factuur', 'open facturen') : 'Openstaande facturen',
        link: '/sales',
        query: { scope: 'ALL', tab: 'FACTUUR', payment: 'open' },
      },
      {
        label: 'Nu te betalen',
        value: this.data.payNowEur(),
        caption: 'Open kosten en containertermijnen',
        link: '/costs',
        query: { view: 'open', tab: 'all' },
      },
      {
        label: 'Gefactureerd',
        value: this.invoiced(),
        caption: 'Deze maand · incl. btw',
        link: '/analyses/sales',
        query: { periode: 'maand' },
      },
    ];
  });
}
