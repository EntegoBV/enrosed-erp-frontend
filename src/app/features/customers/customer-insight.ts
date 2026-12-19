import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { displayDay } from '../../shared/display-date';
import { CompanyResearchCard } from '../company-research/company-research-card';
import { Icon } from '../../shared/icon';
import { DateTimeNlPipe, EurPipe } from '../../shared/pipes';
import { orderLate } from './customer-insight-model';
import { CustomerInsightStore } from './customer-insight-store';

/** Prefetch a single customer's snapshot when the sheet appears. Folding never destroys the state or its advice. */
@Component({
  selector: 'app-customer-insight',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanyResearchCard, Icon, EurPipe, DateTimeNlPipe, NgTemplateOutlet],
  template: `
    @let current = state();
    @let view = current?.view();
    @let figures = current?.figures();
    @let last = current?.latest();
    <button class="ci-toggle" type="button" [attr.aria-expanded]="expanded()" (click)="toggle()">
      <b>Inzicht</b>
      <small [class.has-advice]="!!last">
        @if (current?.running()) { Advies wordt gemaakt… }
        @else if (last) { <app-icon name="auto" [size]="13" /> Advies bewaard }
        @else { Bestellingen en betalingen }
      </small>
      <app-icon name="chevron-down" [size]="15" />
    </button>
    @if (expanded() && current) {
      <div class="ci-body">
        @if (current.error()) {
          <p class="notice" role="status">{{ current.error() }}
            <button type="button" (click)="current.load(true)" [disabled]="current.reading()">Opnieuw laden</button>
          </p>
        }
        @if (view && figures) {
          <div class="stamp">
            <span>{{ current.reading() && !current.running() ? 'Cijfers bijwerken…' : 'Bewaard' }} · {{ view.checkedAt | dateTimeNl }}</span>
            <button type="button" (click)="current.load(true)" [disabled]="current.reading() || current.submitting()"
                    title="Alleen de cijfers opnieuw berekenen">Vernieuwen</button>
          </div>
          @if (view.companyCheck; as check) {
            @defer (on immediate) {
              <app-company-research kind="CUSTOMER" [requestId]="customerId()" [compact]="true" [saved]="check" />
            }
          }
          @if (!figures.documents) {
            <p class="quiet">Nog geen offerte of factuur voor deze klant.</p>
          } @else {
            <div class="numbers">
              <div>
                <span>Gefactureerd {{ figures.year }}</span>
                <strong>{{ figures.invoicedThisYear | eur }}</strong>
                <small>Excl. btw · {{ figures.year - 1 }} tot {{ day(figures.yearAgo, figures.year - 1) }}</small>
                <b>{{ figures.invoicedSamePeriodLastYear | eur }}</b>
              </div>
              <div>
                <span>Openstaand</span>
                <strong>{{ figures.openInclVat | eur }}</strong>
                <small>Incl. btw</small>
                @if (figures.overdueInclVat > 0) { <b class="warning">{{ figures.overdueInclVat | eur }} vervallen</b> }
                @else if (figures.openInclVat > 0) { <b class="good">Niets vervallen</b> }
              </div>
            </div>
            <dl>
              <div><dt>Laatste bestelling</dt><dd [class.warning]="late()">
                @if (figures.lastOrder) { {{ day(figures.lastOrder, figures.year) }} · {{ ago(figures.daysSinceLastOrder ?? 0) }} }
                @else { Nog geen }
              </dd></div>
              <div><dt>Bestelritme</dt><dd>{{ rhythm() }}</dd></div>
              <div><dt>Betaalt gemiddeld</dt><dd>{{ figures.avgDaysToPay === null ? 'Nog onbekend' : figures.avgDaysToPay === 0 ? 'Op de factuurdag' : 'Na ' + days(figures.avgDaysToPay) }}</dd></div>
              @if (figures.openQuotes) {
                <div><dt>Open offertes</dt><dd>{{ figures.openQuotes }} · {{ figures.openQuotesExclVat | eur }} excl. btw</dd></div>
              }
            </dl>
          }

          @if (last || view.aiAvailable && figures.documents || current.running() || current.failure()) {
            <section class="advice" aria-label="AI-advies">
              <div class="ai-title"><app-icon name="auto" [size]="16"/><b>AI-advies</b>
                @if (last) { <small>{{ last.createdAt | dateTimeNl }}</small> }
              </div>
              @if (current.running()) {
                <p class="quiet" role="status">Advies wordt gemaakt en automatisch bewaard. Je kunt deze fiche sluiten.</p>
              } @else if (current.failure()) {
                <p class="warning" role="status">{{ current.failure() }}</p>
              }
              @if (last) {
                @if (!view.adviceCurrent) {
                  <p class="notice">Dit advies hoort bij een eerdere stand. De cijfers of de periode zijn veranderd.</p>
                }
                <ng-container [ngTemplateOutlet]="adviceText" [ngTemplateOutletContext]="{ $implicit: last }" />
              }
              @if (view.aiAvailable && figures.documents && !current.running()) {
                <button class="ask" type="button" (click)="current.ask()" [disabled]="current.reading() || !!current.error()">
                  {{ current.failure() ? 'Opnieuw proberen' : last ? 'Nieuw AI-advies' : 'AI-advies maken' }}
                </button>
              }
              @if (current.older().length) {
                <details class="past">
                  <summary>Eerdere adviezen</summary>
                  @for (saved of current.older(); track saved.id) {
                    <details class="entry">
                      <summary>{{ saved.createdAt | dateTimeNl }}</summary>
                      <ng-container [ngTemplateOutlet]="adviceText" [ngTemplateOutletContext]="{ $implicit: saved }" />
                    </details>
                  }
                  @if (current.historyError()) { <p class="warning">{{ current.historyError() }}</p> }
                  @if (current.historyMore()) {
                    <button type="button" [disabled]="current.loadingHistory()" (click)="current.more()">Oudere adviezen laden</button>
                  }
                </details>
              }
              <details class="privacy"><summary>Wat ziet de AI?</summary>
                <p>Alleen de cijfers en topproducten van deze klant, zonder klantnaam of contactgegevens. Advies blijft intern bewaard bij deze klant.</p>
              </details>
            </section>
          }
          @if (figures.top.length) {
            <section class="products">
              <b>Topproducten · 12 maanden</b>
              @for (row of figures.top; track $index; let i = $index) {
                <div class="product"><span>{{ i + 1 }}</span><span>{{ row.name }}</span><b>{{ row.revenueExclVat | eur }}</b></div>
              }
            </section>
          }
        } @else if (current.reading()) {
          <p role="status" class="quiet">Klantcijfers ophalen…</p>
        }
      </div>
    }
    <ng-template #adviceText let-item>
      <ul>
        @for (bullet of item.answer.bullets; track $index) {
          <li [class.positive]="bullet.tone === 'GOOD'" [class.caution]="bullet.tone === 'WARN'">{{ bullet.text }}</li>
        }
      </ul>
      @if (item.answer.suggestion) { <p class="tip">{{ item.answer.suggestion }}</p> }
      <details class="basis">
        <summary>Cijfers bij dit advies</summary>
        <dl>
          <div><dt>Gefactureerd {{ item.basis.year }}</dt><dd>{{ item.basis.invoicedThisYear | eur }} excl. btw</dd></div>
          <div><dt>{{ item.basis.year - 1 }} tot {{ day(item.basis.yearAgo, item.basis.year - 1) }}</dt><dd>{{ item.basis.invoicedSamePeriodLastYear | eur }} excl. btw</dd></div>
          <div><dt>Open incl. btw</dt><dd>{{ item.basis.openInclVat | eur }}</dd></div>
          <div><dt>Vervallen</dt><dd>{{ item.basis.overdueInclVat | eur }}</dd></div>
          <div><dt>Open offertes</dt><dd>{{ item.basis.openQuotes }} · {{ item.basis.openQuotesExclVat | eur }} excl. btw</dd></div>
          <div><dt>Bestellingen</dt><dd>{{ item.basis.ordersLast12Months }} in 12 maanden</dd></div>
          <div><dt>Laatste bestelling</dt><dd>{{ item.basis.lastOrder ? day(item.basis.lastOrder, 0) : 'Nog geen' }}</dd></div>
          <div><dt>Bestelritme</dt><dd>{{ item.basis.rhythmDays === null ? 'Onbekend' : 'Om de ' + days(item.basis.rhythmDays) }}</dd></div>
          <div><dt>Betaalt gemiddeld</dt><dd>{{ item.basis.avgDaysToPay === null ? 'Onbekend' : item.basis.avgDaysToPay === 0 ? 'Op de factuurdag' : 'Na ' + days(item.basis.avgDaysToPay) }}</dd></div>
          @for (product of item.basis.top; track $index) {
            <div><dt>{{ product.name }}</dt><dd>{{ product.revenueExclVat | eur }} excl. btw</dd></div>
          }
        </dl>
      </details>
    </ng-template>
  `,
  styles: `
    :host { display:block; min-width:0; container-type:inline-size; color:var(--ink); font-size:13px; line-height:1.45; }
    button, summary { cursor:pointer; font:inherit; font-weight:650; color:var(--action); }
    button { border:0; background:transparent; min-height:36px; padding:0; }
    button:disabled { opacity:.62; cursor:default; }
    button:focus-visible, summary:focus-visible { outline:2px solid var(--action); outline-offset:2px; }
    button.ci-toggle, .stamp, .ai-title { display:flex; align-items:center; gap:8px; }
    button.ci-toggle { width:100%; min-height:36px; color:var(--ink); text-align:left; }
    .ci-toggle small { flex:1; min-width:0; color:var(--ink-2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; font-weight:450; }
    .ci-toggle .has-advice { display:flex; align-items:center; gap:4px; color:var(--ai-ink); font-weight:600; }
    .ci-toggle > app-icon { flex:none; color:var(--muted); }
    .ci-toggle[aria-expanded=true] > app-icon { transform:rotate(180deg); }
    .ci-body { display:grid; gap:10px; grid-template-columns:minmax(0,1fr); overflow-wrap:anywhere; }
    p, ul, dl, dd { margin:0; }
    .stamp { flex-wrap:wrap; justify-content:space-between; color:var(--muted); font-size:12px; border-top:1px solid var(--line); }
    .numbers { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
    .numbers div { background:var(--surface); padding:12px; border-radius:12px; display:flex; flex-direction:column; gap:2px; }
    .numbers span, .numbers small, .numbers b { font-size:12px; color:var(--ink-2); }
    .numbers small { margin-top:3px; }
    .numbers strong { font-size:clamp(16px,4cqw,20px); letter-spacing:-.02em; }
    .numbers strong, .numbers b, dd, .product b { font-variant-numeric:tabular-nums; }
    dl > div { display:grid; grid-template-columns:minmax(0,41%) minmax(0,1fr); gap:8px; padding:7px 0; border-top:1px solid var(--line); }
    dt { color:var(--ink-2); }
    dd { font-weight:560; text-align:right; }
    .quiet, .privacy { color:var(--ink-2); font-size:12.5px; }
    .notice { padding:8px 10px; border-radius:10px; color:var(--warn); background:var(--warn-soft); }
    .warning, .numbers b.warning { color:var(--warn); }
    .numbers b.good { color:var(--ok); }
    .advice { display:grid; gap:8px; padding:13px; border:1px solid var(--ai-line); border-radius:13px; background:var(--surface); }
    .ai-title { color:var(--ai-ink); flex-wrap:wrap; }
    .ai-title small { font-size:12px; margin-left:auto; color:var(--muted); }
    ul { padding-left:18px; display:grid; gap:5px; }
    li::marker { color:var(--ai); }
    li.caution::marker { color:var(--warn); }
    li.positive::marker { color:var(--ok); }
    .tip { font-weight:600; }
    .ask { justify-self:start; background:var(--ai-soft); color:var(--ai-ink); border-radius:12px; padding:7px 13px; }
    .basis, .entry { font-size:12px; }
    summary { font-size:12px; padding:5px 0; }
    .privacy summary, .basis summary { color:var(--muted); font-weight:550; }
    .past { border-top:1px solid var(--line); padding-top:5px; }
    .entry { margin:4px 0; padding:4px 10px; border-radius:10px; background:var(--surface-2); }
    .entry .tip { margin:6px 0; }
    .products { display:grid; gap:6px; padding-top:4px; }
    .product { display:grid; grid-template-columns:15px minmax(0,1fr) auto; gap:5px; }
    .product span:first-child { color:var(--muted); }
    @container(max-width:350px){.numbers div{padding:9px}.numbers span,.numbers small,.numbers b{font-size:11.5px}.stamp{gap:4px}.advice{padding:10px}}
    @container(max-width:278px){.numbers{grid-template-columns:1fr}dl > div{grid-template-columns:1fr;gap:1px}dd{text-align:left}}
    @media print { :host { display:none !important; } }
  `,
})
export class CustomerInsightBlock {
  readonly customerId = input.required<number>();
  private readonly store = inject(CustomerInsightStore);
  readonly expanded = signal(false);
  readonly state = computed(() => this.store.forCustomer(this.customerId()));
  readonly late = computed(() => {
    const value = this.state()?.figures();
    return !!value && orderLate(value);
  });
  readonly rhythm = computed(() => {
    const value = this.state()?.figures();
    if (!value) return '';
    const count = value.ordersLast12Months;
    const times = count + '× in 12 maanden';
    if (value.rhythmDays === null) return count ? times : 'Geen in de laatste 12 maanden';
    const every = value.rhythmDays < 14 ? this.days(value.rhythmDays) : Math.round(value.rhythmDays / 7) + ' weken';
    return 'Om de ' + every + ' · ' + times;
  });

  constructor() {
    effect(cleanup => {
      const current = this.state();
      this.expanded.set(false);
      if (current) {
        const detach = untracked(() => current.attach());
        cleanup(() => untracked(() => { detach(); this.store.trim(); }));
      }
    });
  }

  toggle() {
    this.expanded.update(open => !open);
    const current = this.state();
    const at = current?.view()?.checkedAt;
    if (this.expanded() && current && at && Date.now() - Date.parse(at) > 60000) void current.load();
  }

  day(iso: string, year: number) { return displayDay(iso.slice(0, 10), 'nl-BE', Number(iso.slice(0, 4)) !== year); }
  days(count: number) { return count + (count === 1 ? ' dag' : ' dagen'); }
  ago(days: number) {
    if (days <= 0) return 'vandaag';
    if (days === 1) return 'gisteren';
    if (days < 14) return days + ' dagen geleden';
    if (days < 70) return Math.round(days / 7) + ' weken geleden';
    const months = Math.round(days / 30.44);
    return months < 24 ? months + ' maanden geleden' : Math.round(days / 365) + ' jaar geleden';
  }
}
