import { Icon } from '../../shared/icon';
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
  imports: [RouterLink, Icon],
  template: `
    <ul aria-label="Financieel overzicht">
      @for (metric of metrics(); track metric.label) {
        <li>
          <a [routerLink]="metric.link" [queryParams]="metric.query">
            <span class="label"><i [class]="metric.tone"><app-icon [name]="metric.icon" [size]="15" /></i>{{ metric.label }}<app-icon class="follow" name="chevron-right" [size]="14" /></span>
            <strong>{{ amount(metric.value) }}</strong>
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
    .label { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 620; }
    .label .follow { margin-left: auto; opacity: .7; }
    .label i { display: grid; place-items: center; flex: none; width: 27px; height: 27px; border-radius: 9px; color: var(--rose-dark); background: var(--rose-soft); }
    .label .balance { background: var(--blue-soft); color: var(--blue); }
    .label .incoming { background: var(--ok-soft); color: var(--ok); }
    .label .outgoing { background: var(--warn-soft); color: var(--warn); }
    strong { margin-top: 5px; }
    @media (max-width: 430px) {
      .label { gap: 6px; font-size: 12px; }
      .label .follow { display: none; }
      .label i { width: 23px; height: 23px; }
      a { padding: 10px 11px; }
    }
    .caption { font-size: 12px; }
    .label, .caption { color: var(--muted); line-height: 1.3; }
    strong {
      font-size: 24px;
      font-weight: 740;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
      letter-spacing: -.025em;
      overflow-wrap: anywhere;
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
        label: 'Op de bank', icon: 'bank', tone: 'balance',
        value: cash.startEur,
        caption: cash.state === 'no-reading' ? 'Saldo invullen' : ages.length ? 'Bijgewerkt ' + ageText(Math.max(...ages)) : 'Banksaldo',
        link: cash.state === 'no-reading' ? '/costs' : '/analyses/cash',
        query: cash.state === 'no-reading' ? { view: 'bank' } : null,
      },
      {
        label: 'Te ontvangen', icon: 'arrow-in', tone: 'incoming',
        value: receivables?.totalEur ?? null,
        caption: receivables ? counted(receivables.count, 'open factuur', 'open facturen') : 'Openstaande facturen',
        link: '/sales',
        query: { scope: 'ALL', tab: 'FACTUUR', payment: 'open' },
      },
      {
        label: 'Nu te betalen', icon: 'arrow-out', tone: 'outgoing',
        value: this.data.payNowEur(),
        caption: 'Vervallen kosten en containertermijnen',
        link: '/costs',
        query: { view: 'open', tab: 'all' },
      },
      {
        label: 'Gefactureerd', icon: 'receipt', tone: 'issued',
        value: this.invoiced(),
        caption: 'Deze maand · incl. btw',
        link: '/analyses/sales',
        query: { periode: 'maand' },
      },
    ];
  });
}
