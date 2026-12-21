import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CompanyReport } from '../../core/api/company-research-api';
import { Icon } from '../../shared/icon';

type Book = NonNullable<CompanyReport['accounts']>[number];
const plots = [
  { key: 'turnover', label: 'Omzet' }, { key: 'netResult', label: 'Resultaat' },
  { key: 'grossMargin', label: 'Brutomarge' }, { key: 'equity', label: 'Eigen vermogen' },
] as const;
type Metric = typeof plots[number]['key'];

// Only unscaled, like-for-like amounts enter the graph. The original amount stays readable.
function absoluteAmount(value?: string | null): number | null {
  if (!value || !/^-?[\d.]+,\d{2} (?:EUR|GBP)$/.test(value)) return null;
  const amount = Number(value.replaceAll('.', '').replace(',', '.').slice(0, -4));
  return Number.isFinite(amount) ? amount : null;
}

@Component({
  selector: 'app-company-finance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @let data = report();
    @let current = chosen();
    <section class="annual" aria-label="Openbare jaarcijfers">
      <header>
        <span class="glyph"><app-icon name="analytics" [size]="18"/></span>
        <h4>Jaarcijfers</h4>
        @if (books().length > 1) { <span class="count">{{ books().length }} boekjaren</span> }
      </header>
      @if (current) {
        @if (available().length > 1) {
          <div class="metrics" role="group" aria-label="Toon financiële maatstaf">
            @for (option of available(); track option.key) {
              <button type="button" [attr.aria-pressed]="metric() === option.key" (click)="select(option.key)">{{ option.label }}</button>
            }
          </div>
        }
        <div class="lead">
          <div>
            <small>{{ metricLabel() }} · {{ current.year }}</small>
            <strong>{{ current[metric()] || 'Niet vermeld' }}</strong>
          </div>
          @if (metric() === 'turnover' && current.turnoverChange) {
            <span class="trend" [class.down]="current.turnoverChange.startsWith('-')">
              {{ current.turnoverChange }} <small>t.o.v. {{ current.year - 1 }}</small>
            </span>
          }
        </div>
        @if (books().length > 1 && bars().someValue) {
          <div class="plot" role="group" aria-label="Kies een boekjaar">
            <div class="baseline" [style.bottom.%]="bars().zero"></div>
            @for (bar of bars().values; track bar.year) {
              <button type="button" [attr.aria-pressed]="bar.year === current.year"
                (click)="year.set(bar.year)" [title]="bar.year + ' · ' + bar.label"
                [attr.aria-label]="metricLabel() + ' ' + bar.year + ' · ' + bar.label">
                @if (bar.height !== null) {
                  <span class="bar" [class.loss]="bar.loss" [style.height.%]="bar.height" [style.bottom.%]="bar.bottom"></span>
                } @else { <span class="dash">—</span> }
                <span class="year">{{ bar.year }}</span>
              </button>
            }
          </div>
        }
        <div class="ledger">
          @for (row of lines(current); track row.label) {
            <div><span>{{ row.label }}</span><b [class.loss]="row.value.startsWith('-')">{{ row.value }}</b></div>
          }
        </div>
        @if (!current.turnover) { <p class="missing">Geen omzet vermeld in deze jaarcijfers. Andere bedragen staan apart.</p> }
        <footer>
          <a target="_blank" rel="noopener noreferrer" [href]="current.url">{{ current.source }} · {{ current.year }} ↗</a>
          @if (!detail()) { <button type="button" (click)="more.emit()">Alle cijfers <app-icon name="chevron-right" [size]="14"/></button> }
        </footer>
        @if (detail() && (current.netMargin || current.equityRatio)) {
          <p class="method">@if (current.netMargin) { Nettomarge is het nettoresultaat gedeeld door de omzet. }
            @if (current.equityRatio) { Het aandeel eigen vermogen is berekend op het balanstotaal. }</p>
        }
      } @else if (data.turnover; as turnover) {
        <div class="lead"><div><small>Gepubliceerde omzet · {{ turnover.year }}</small><strong>{{ turnover.amount }}</strong></div></div>
        <a [href]="turnover.url" rel="noopener noreferrer" target="_blank">{{ turnover.source }} ↗</a>
        <p class="missing">Geen aanvullende jaarrekening gevonden voor een vergelijking.</p>
      } @else {
        <div class="missing" [class.waiting]="pending()">
          <strong>{{ pending() ? 'Jaarcijfers opzoeken…' : 'Geen bevestigde jaaromzet' }}</strong>
          <p>{{ pending() ? 'Bedrijfsregisters en openbare publicaties worden gecontroleerd.' :
                data.registry?.state === 'UNAVAILABLE' ? 'Het register is tijdelijk onbereikbaar. Een nieuwe controle kan later meer opleveren.' :
                'We vonden geen bedrag met een controleerbaar boekjaar en een bron voor deze onderneming.' }}</p>
        </div>
        @if (data.registry?.url; as url) {
          <a [href]="url" rel="noopener noreferrer" target="_blank">Bekijk het register ↗</a>
        }
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; container-type: inline-size; }
    .annual { padding: 18px; border: 1px solid var(--line); background: var(--surface); border-radius: 17px;
      box-shadow: 0 3px 8px #2c192007; color: var(--ink); font-variant-numeric: tabular-nums; }
    header, footer, .trend, .lead, .ledger > div, footer button { display: flex; align-items: center; gap: 8px; }
    h4, p { margin: 0; }
    h4 { font-size: 15px; font-weight: 720; }
    .glyph { display: grid; place-items: center; color: var(--rose-dark); width: 31px; height: 31px; background: var(--rose-soft); border-radius: 10px; }
    header .count { margin-left: auto; font-size: 12px; color: var(--muted); }
    button { font: inherit; background: none; color: var(--rose-dark); cursor: pointer; border: 0; }
    :is(button,a):focus-visible { outline: 2px solid var(--rose-dark); outline-offset: 2px; }
    .metrics { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 12px; }
    .metrics button { font-size: 12px; font-weight: 610; color: var(--ink-2); padding: 7px 9px;
      border-radius: 9px; background: var(--surface-2); min-height: 34px; }
    .metrics button[aria-pressed=true] { color: #fff; background: #69233e; }
    .lead { flex-wrap: wrap; justify-content: space-between; margin-block: 15px 8px; }
    .lead small { color: var(--muted); font-size: 12px; font-weight: 550; }
    .lead strong { display: block; font-size: clamp(18px, 5.2cqi, 25px); letter-spacing: -.025em; line-height: 1.25; }
    .trend { font-size: 12px; font-weight: 680; padding: 4px 8px; color: var(--ok); background: var(--ok-soft);
      border-radius: 8px; gap: 5px; }
    .trend.down { color: var(--warn); background: var(--warn-soft); }
    .trend small { color: inherit; font-size: 11px; }
    .plot { position: relative; display: flex; gap: 8%; height: 108px; padding-inline: 5%; margin: 15px 0 37px;
      background: repeating-linear-gradient(to top, var(--line) 0 1px, transparent 1px 33.333%); }
    .plot button { flex: 1; position: relative; display: grid; justify-items: center; font-size: 12px; }
    .plot .year { position: absolute; top: calc(100% + 6px); color: var(--muted); line-height: 20px; }
    .plot button[aria-pressed=true] .year { color: var(--rose-dark); font-weight: 750; }
    .bar { position: absolute; width: min(74%, 85px); background: #bc8e9f; border-radius: 7px 7px 2px 2px;
      background-image: linear-gradient(180deg, #ffffff15, transparent); min-height: 2px; }
    .bar.loss { background: #d7a268; border-radius: 2px 2px 7px 7px; }
    .plot button[aria-pressed=true] .bar { background: linear-gradient(180deg,#9a4064,#641632); }
    .plot button[aria-pressed=true] .bar.loss { background: #ad652f; }
    .plot button:hover .bar { box-shadow: 0 0 0 2px var(--surface), 0 0 0 3px var(--rose-dark); }
    .baseline { position: absolute; inset-inline: 0; border-top: 1px solid var(--line-strong); }
    .dash { place-self: center; font-size: 18px; color: var(--muted); }
    .ledger > div, footer { flex-wrap: wrap; gap: 3px 9px; justify-content: space-between; padding: 8px 0; font-size: 13px;
      border-top: 1px solid var(--line); }
    .ledger span { color: var(--muted); } .ledger b { font-weight: 635; } .ledger b.loss { color: var(--warn); }
    footer { padding-bottom: 0; margin-top: 5px; } footer button { font-weight: 675; gap: 3px; min-height: 34px; padding: 0; }
    a { color: var(--rose-dark); font-size: 12.5px; text-decoration: underline; text-underline-offset: 3px; }
    .missing, .method { color: var(--muted); font-size: 13px; line-height: 1.45; margin-top: 10px; }
    .missing { margin-bottom: 8px; } .missing strong { font-size: 14px; color: var(--ink); } .missing p { margin-top: 4px; }
    @container (max-width: 365px) { .annual { padding: 14px; } .plot { height: 84px; }
      .metrics button { font-size: 11.5px; padding: 7px; } }
  `,
})
export class CompanyFinance {
  readonly report = input.required<CompanyReport>();
  readonly detail = input(false);
  readonly pending = input(false);
  readonly more = output<void>();
  readonly books = computed(() => this.report().accounts ?? []);
  readonly available = computed(() => plots.filter(p => this.books().some(b => b[p.key] != null)));
  readonly requested = signal<Metric>('turnover');
  readonly year = signal<number | null>(null);
  readonly metric = computed(() => this.available().find(p => p.key === this.requested())?.key ?? this.available()[0]?.key ?? 'turnover');
  readonly metricLabel = computed(() => plots.find(p => p.key === this.metric())!.label);
  readonly chosen = computed(() => this.books().find(book => book.year === this.year()) ?? this.books()[0]);
  readonly bars = computed(() => {
    const rows = [...this.books()].reverse().map(b => ({ year: b.year, label: b[this.metric()] || 'Niet vermeld', raw: absoluteAmount(b[this.metric()]) }));
    const currencies = new Set(rows.filter(row => row.raw != null).map(row => row.label.slice(-3)));
    const present = rows.flatMap(b => b.raw !== null ? [b.raw] : []);
    const low = Math.min(0, ...present), high = Math.max(0, ...present);
    const units = 100 / (high - low || 1);
    return { zero: -low * units, someValue: present.length >= 2 && currencies.size === 1,
      values: rows.map(b => ({ ...b, bottom: (Math.min(0, b.raw ?? 0) - low) * units,
        height: b.raw == null ? null : Math.abs(b.raw) * units, loss: (b.raw ?? 0) < 0 })) };
  });

  select(key: Metric) { this.requested.set(key); this.year.set(null); }

  lines(book: Book) {
    const rows = [
      ['Jaaromzet', book.turnover], ['Nettoresultaat', book.netResult], ['Eigen vermogen', book.equity],
      [book.balance?.averageEmployees ? 'Gemiddeld aantal werknemers' : 'Personeel aan het einde van het boekjaar',
        book.balance?.averageEmployees ?? (book.staffFte ? book.staffFte + ' VTE' : null)],
      ['Einde boekjaar', book.balance?.periodEnd?.split('-').reverse().join('-')],
      ['Vaste activa', book.balance?.fixedAssets], ['Vlottende activa', book.balance?.currentAssets],
      ['Schulden binnen één jaar', book.balance?.creditorsWithinYear], ['Netto vlottende activa', book.balance?.netCurrentAssets],
      ['Brutomarge', book.grossMargin], ['Bedrijfsresultaat', book.operatingProfit], ['Nettomarge', book.netMargin],
      ['Balanstotaal', book.assets], ['Aandeel eigen vermogen', book.equityRatio], ['Schulden', book.debt], ['Geldmiddelen', book.cash],
    ];
    return rows.flatMap(([label, value], i) => value && label && (this.detail() || (i < 4 && !((i === 0 && this.metric() === 'turnover') ||
      (i === 1 && this.metric() === 'netResult') || (i === 2 && this.metric() === 'equity')))) ? [{label, value}] : []);
  }
}
