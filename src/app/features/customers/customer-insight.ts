import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ErpAiApi, type ErpExplainAnswer } from '../../core/api/erp-ai-api';
import type { SalesOrderView } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { messageOf } from '../../core/api/errors';
import { ErpAiAvailability, erpAiMessage } from '../../shared/erp-ai-availability';
import { Icon } from '../../shared/icon';
import { EurPipe } from '../../shared/pipes';
import { Skeleton } from '../../shared/skeleton';
import { customerInsight, insightFacts, orderLate, type CustomerInsight } from './customer-insight-model';

/** The one sentence behind "Wat ziet de AI?" (SPEC4). */
const CUSTOMER_SEES = 'De AI krijgt de cijfers hierboven van deze klant.';

/**
 * GET /api/sales-orders brings every document; one answer serves the sheets opened within a minute (flipping through
 * Klanten), a failed one is asked again.
 */
let ordersCache: { at: number; request: Promise<SalesOrderView[]> } | null = null;
function ordersOnce(sales: SalesApi): Promise<SalesOrderView[]> {
  if (ordersCache && Date.now() - ordersCache.at < 60_000) return ordersCache.request;
  const request = sales.orders();
  ordersCache = { at: Date.now(), request };
  request.catch(() => { if (ordersCache?.request === request) ordersCache = null; });
  return request;
}

const nl = (value: number): string => value.toLocaleString('nl-BE');

/** "02/10", or "02/10/2025" in another year than today's. */
function dayText(iso: string, today: string): string {
  const short = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return iso.slice(0, 4) === today.slice(0, 4) ? short : `${short}/${iso.slice(0, 4)}`;
}

function agoText(days: number): string {
  if (days <= 0) return 'vandaag';
  if (days === 1) return 'gisteren';
  if (days < 14) return `${days} dagen geleden`;
  if (days < 70) return `${Math.round(days / 7)} weken geleden`;
  const months = Math.round(days / 30.44);
  return months < 24 ? `${months} maanden geleden` : `${Math.round(days / 365)} jaar geleden`;
}

/**
 * Klant-inzicht in the customer sheet (AI in de ERP, 2026-12-11): the figures of customer-insight-model.ts and, on his
 * tap, "AI-advies": the explain endpoint (screen CUSTOMER) gets exactly those figures and answers two to four bullets
 * and one suggestion. Rendered only once the block is opened (its own chunk); nothing here changes anything.
 */
@Component({
  selector: 'app-customer-insight',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, EurPipe, Skeleton],
  template: `
    @if (loading()) {
      <app-skeleton kind="lines" [rows]="4" />
    } @else if (error()) {
      <p class="ci-none">{{ error() }} <button class="linklike" type="button" (click)="reload()">Opnieuw proberen</button></p>
    } @else if (insight(); as figures) {
      @if (!figures.documents) {
        <p class="ci-none">Nog geen offerte of factuur voor deze klant.</p>
      } @else {
        <dl class="ci-figs">
          <div class="ci-fig"><dt>Laatste bestelling</dt>
            <dd [class.ci-warn]="late()">@if (figures.lastOrder) { {{ day(figures.lastOrder) }} · {{ ago(figures.daysSinceLastOrder ?? 0) }} } @else { nog geen }</dd></div>
          <div class="ci-fig"><dt>Bestelt</dt><dd>{{ rhythm() }}</dd></div>
          <div class="ci-fig"><dt>Gefactureerd {{ figures.year }}</dt>
            <dd><b>{{ figures.invoicedThisYear | eur }}</b> <small>excl. btw</small>
              <small class="ci-sub">{{ figures.year - 1 }} tot {{ day(figures.yearAgo) }}: {{ figures.invoicedSamePeriodLastYear | eur }}</small></dd></div>
          <div class="ci-fig"><dt>Open</dt>
            <dd>{{ figures.openInclVat | eur }} <small>incl. btw</small>
              @if (figures.overdueInclVat > 0) { <small class="ci-sub ci-warn">{{ figures.overdueInclVat | eur }} vervallen</small> }</dd></div>
          <div class="ci-fig"><dt>Betaalt na</dt><dd>{{ figures.avgDaysToPay === null ? '—' : 'gem. ' + days(figures.avgDaysToPay) }}</dd></div>
          @if (figures.openQuotes) {
            <div class="ci-fig"><dt>Open offertes</dt><dd>{{ figures.openQuotes }} · {{ figures.openQuotesExclVat | eur }} <small>excl. btw</small></dd></div>
          }
        </dl>
        @if (figures.top.length) {
          <div class="ci-top">
            <p class="ci-label">Top producten · 12 maanden</p>
            @for (row of figures.top; track row.name; let index = $index) {
              <div class="ci-top__row"><span class="ci-top__rank">{{ index + 1 }}</span><span class="ci-top__name">{{ row.name }}</span><b>{{ row.revenueExclVat | eur }}</b></div>
            }
          </div>
        }

        @if (advice(); as answer) {
          <div class="ci-ai" role="status" aria-live="polite">
            <p class="ci-ai__head"><app-icon name="auto" [size]="15" /><b>AI-advies</b></p>
            <ul class="ci-ai__list">
              @for (bullet of answer.bullets; track $index) {
                <li [class.ci-tone--good]="bullet.tone === 'GOOD'" [class.ci-tone--warn]="bullet.tone === 'WARN'">{{ bullet.text }}</li>
              }
            </ul>
            @if (answer.suggestion) { <p class="ci-ai__tip">{{ answer.suggestion }}</p> }
            <details class="ci-about"><summary>Wat ziet de AI?</summary><p>{{ sees }}</p></details>
          </div>
        } @else if (asking()) {
          <p class="ci-ai ci-ai--quiet" role="status"><app-icon name="auto" [size]="14" /><span>Even kijken…</span></p>
        } @else if (adviceError(); as failure) {
          <p class="ci-ai ci-ai--quiet" role="status"><span>{{ failure }}</span><button class="wk-link" type="button" (click)="ask()">Opnieuw</button></p>
        } @else if (aiReady()) {
          <button class="ci-ask" type="button" (click)="ask()"><app-icon name="auto" [size]="15" />AI-advies</button>
        }
      }
    }
  `,
  styles: `
    :host { display: grid; gap: 10px; min-width: 0; }
    .ci-none { margin: 0; color: var(--ink-2); font-size: 13px; line-height: 1.45; }
    .ci-figs { display: grid; margin: 0; border-top: 1px solid var(--rose-line); }
    .ci-fig { display: grid; grid-template-columns: minmax(96px, 40%) minmax(0, 1fr); gap: 2px 12px; align-items: baseline; padding: 8px 0;
      border-bottom: 1px solid var(--rose-line); }
    .ci-fig dt { color: var(--ink-2); font-size: 12.5px; }
    .ci-fig dd { margin: 0; min-width: 0; font-size: 13.5px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .ci-fig dd small { color: var(--ink-2); font-size: 12px; }
    .ci-sub { display: block; margin-top: 1px; }
    .ci-fig .ci-warn, .ci-fig dd.ci-warn { color: var(--warn); font-weight: 650; }
    .ci-label { margin: 0 0 2px; color: var(--ink-2); font-size: 12.5px; }
    .ci-top { display: grid; min-width: 0; }
    .ci-top__row { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 5px 0; font-size: 13px; }
    .ci-top__rank { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .ci-top__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ci-top__row b { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ci-ask { display: inline-flex; align-items: center; justify-self: start; gap: 6px; min-height: 36px; padding: 6px 14px; border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 30%, transparent); background: var(--surface); color: var(--rose-dark, var(--rose));
      font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
    .ci-ask app-icon { color: var(--rose, currentColor); }
    .ci-ai { display: grid; gap: 6px; margin: 0; padding: 10px 12px; border-radius: 12px; font-size: 12.5px; line-height: 1.45; color: var(--ink-2);
      background: var(--surface); border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 22%, transparent); }
    .ci-ai--quiet { display: flex; align-items: center; gap: 6px; background: transparent; border-style: dashed; color: var(--muted); }
    .ci-ai--quiet span { flex: 1; min-width: 0; }
    .ci-ai app-icon { flex: none; color: var(--rose, currentColor); }
    .ci-ai__head { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--ink); font-size: 13px; }
    .ci-ai__list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
    .ci-ai__list li { position: relative; padding-left: 14px; color: var(--ink); font-size: 13px; overflow-wrap: anywhere; }
    .ci-ai__list li::before { content: ''; position: absolute; left: 2px; top: .55em; width: 6px; height: 6px; border-radius: 50%; background: var(--muted-2); }
    .ci-ai__list li.ci-tone--good::before { background: var(--ok); }
    .ci-ai__list li.ci-tone--warn::before { background: var(--warn); }
    .ci-ai__tip { margin: 2px 0 0; color: var(--ink); font-size: 13px; font-weight: 650; overflow-wrap: anywhere; }
    .ci-about summary { width: max-content; color: var(--muted); font-size: 12px; cursor: pointer; }
    .ci-about p { margin: 4px 0 0; color: var(--muted); }
  `,
})
export class CustomerInsightBlock {
  readonly customerId = input.required<number>();

  private readonly sales = inject(SalesApi);
  private readonly ai = inject(ErpAiApi);
  private readonly availability = inject(ErpAiAvailability);

  readonly sees = CUSTOMER_SEES;
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly insight = signal<CustomerInsight | null>(null);
  readonly advice = signal<ErpExplainAnswer | null>(null);
  readonly asking = signal(false);
  readonly adviceError = signal<string | null>(null);
  readonly aiReady = computed(() => this.availability.available() === true);
  /** Drops the answer of a load or an ask that another customer has overtaken. */
  private version = 0;

  readonly late = computed(() => { const figures = this.insight(); return !!figures && orderLate(figures); });
  /** "elke ~6 weken · 5× in 12 maanden". */
  readonly rhythm = computed(() => {
    const figures = this.insight();
    if (!figures) return '';
    const count = figures.ordersLast12Months;
    const times = `${count}× in 12 maanden`;
    if (figures.rhythmDays === null) return count ? times : 'niet in de laatste 12 maanden';
    const every = figures.rhythmDays < 14 ? `elke ~${this.days(figures.rhythmDays)}` : `elke ~${Math.round(figures.rhythmDays / 7)} weken`;
    return `${every} · ${times}`;
  });

  readonly day = (iso: string): string => dayText(iso, this.insight()?.today ?? '');
  readonly ago = agoText;
  days(count: number): string { return `${nl(count)} ${count === 1 ? 'dag' : 'dagen'}`; }

  constructor() {
    void this.availability.check();
    effect(() => {
      const customerId = this.customerId();
      untracked(() => void this.load(customerId));
    });
  }

  reload(): void {
    ordersCache = null;
    void this.load(this.customerId());
  }

  private async load(customerId: number): Promise<void> {
    const version = ++this.version;
    this.loading.set(true);
    this.error.set(null);
    this.advice.set(null);
    this.adviceError.set(null);
    try {
      const orders = await ordersOnce(this.sales);
      if (version !== this.version) return;
      this.insight.set(customerInsight(orders, customerId));
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.insight.set(null);
      this.error.set(messageOf(failure, 'Niet geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  async ask(): Promise<void> {
    const figures = this.insight();
    if (!figures || this.asking()) return;
    const version = this.version;
    this.asking.set(true);
    this.adviceError.set(null);
    try {
      const answer = await this.ai.explain({
        screen: 'CUSTOMER', title: 'Klant-inzicht', period: { from: figures.yearAgo, to: figures.today }, facts: insightFacts(figures),
      });
      if (version === this.version) this.advice.set(answer);
    } catch (failure: unknown) {
      if (version === this.version) this.adviceError.set(erpAiMessage(failure));
    } finally {
      this.asking.set(false);
    }
  }
}
