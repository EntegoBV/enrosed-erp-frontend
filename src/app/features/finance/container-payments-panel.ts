import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, forwardRef, inject, signal, untracked } from '@angular/core';
import { PurchaseOrderView } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { MenuTrigger } from '../../shared/menu-trigger';
import { EurPipe } from '../../shared/pipes';
import { Skeleton } from '../../shared/skeleton';
import { containerCostRows, containerCostTotals } from '../purchasing/purchase-reconciliation-metrics';
import { FINANCE_SECTION, FinanceSectionApi, StripItem } from './finance-section';
import type { FinanceCommand } from './finance-shortcuts';
import { dayMonth } from './finance-format';
import { FinanceState, formatEuro } from './finance-state';
import { FinanceTable } from './finance-table';
import { meerBetaaldOf } from './finance-metrics';
import { ContainerPaymentTreeView } from './container-payment-tree-view';
import { containerName, containerNumberHint } from '../purchasing/container-name';
import type { MenuPoint } from '../../shared/context-menu-position';

const STATUS_LABEL: Readonly<Record<string, string>> = { CONCEPT: 'Concept', BESTELD: 'Besteld', ONDERWEG: 'Onderweg', ONTVANGEN: 'Ontvangen' };

/**
 * Uitgaven › Containers: what was agreed, paid and is still open per
 * container, read-only. Container payments are purchasing, not company
 * costs: no btw is derived and they are managed on the container.
 */
@Component({
  selector: 'app-container-payments-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: FINANCE_SECTION, useExisting: forwardRef(() => ContainerPaymentsPanel) }],
  imports: [Icon, EurPipe, Skeleton, MenuTrigger, ContainerPaymentTreeView],
  template: `
    @if (state.purchaseFiguresVisible()) {
      @if (state.desk()) {
        <p class="fin-note-line"><app-icon name="info" [size]="14" />Containerbetalingen zijn inkoop, geen bedrijfskosten; btw wordt niet afgeleid.</p>
        @if (state.containersLoading() && !state.purchaseViews().length) {
          <app-skeleton kind="list" [rows]="6" />
        } @else if (rows().length) {
          <div class="wk-table fin-table fin-table--containers" role="grid" aria-label="Containers">
            <div class="wk-thead" role="row">
              <span class="wk-th" role="columnheader">Container</span>
              <span class="wk-th" role="columnheader" data-hide="xs">Status</span>
              <span class="wk-th wk-th--num" role="columnheader" data-hide="sm">Afspraak</span>
              <span class="wk-th wk-th--num" role="columnheader">Betaald</span>
              <span class="wk-th wk-th--num" role="columnheader">Open</span>
              <span class="wk-th" role="columnheader" data-hide="xs">Op de bank</span>
              <span class="wk-th" role="columnheader"><span class="fin-sr">Uitklappen</span></span>
            </div>
            @for (row of rows(); track row.view.order.id) {
              @let view = row.view;
              <div class="wk-tr wk-tr--link" role="row" [attr.tabindex]="table.stop() === key(view) ? 0 : -1" [attr.data-key]="key(view)" [attr.aria-selected]="table.isSelected(key(view))"
                   [attr.aria-expanded]="expanded().has(view.order.id)" (focus)="table.focused(key(view))" (click)="table.click(key(view), $event)" (dblclick)="toggle(view.order.id)"
                   appMenuTrigger (menuTrigger)="menu(view, $event)">
                <!-- The alias takes a second line beside the inspector rather than an ellipsis. -->
                <span class="wk-td wk-td--wrap" role="gridcell"><b>{{ name(view) }}</b>@if (hint(view); as number) { <span class="fin-hint-number">{{ number }}</span> }
                  @if (view.order.archivedAt) { <span class="wk-pill wk-pill--outline">gearchiveerd</span> }</span>
                <span class="wk-td" role="gridcell" data-hide="xs"><span class="wk-pill" [class.tone-ok]="row.reconciliation.totals.finalized">{{ statusOf(view) }}</span></span>
                <span class="wk-td wk-td--num" role="gridcell" data-hide="sm">{{ row.reconciliation.totals.plannedExternalEur | eur }}</span>
                <span class="wk-td wk-td--num" role="gridcell">{{ row.reconciliation.totals.paidEur | eur }}</span>
                <span class="wk-td wk-td--num" role="gridcell"><b [class.wk-amount--warn]="row.reconciliation.totals.remainingEur > 0.005">{{ row.reconciliation.totals.remainingEur | eur }}</b>
                  <!-- Afspraak − betaald ± verschil = open: the difference in the PO page's words, Bijkomende kosten apart. -->
                  @for (line of differenceLines(row.reconciliation); track line) { <span class="fin-more-paid">{{ line }}</span> }</span>
                @let bank = onBank(view.order.id);
                <span class="wk-td fin-onbank" role="gridcell" data-hide="xs">@if (bank.total) { {{ bank.linked }} van {{ bank.total }} {{ bank.total === 1 ? 'betaling' : 'betalingen' }}@if (bank.missing) { <span class="wk-amount--warn"> · {{ bank.missing }} zonder transactie</span> } }
                  @else if (bank.deposit) { <span class="wk-amount--muted">{{ bank.deposit }}</span> } @else { — }</span>
                <span class="wk-td" role="gridcell"><button class="wk-group__toggle" type="button" tabindex="-1" [attr.aria-expanded]="expanded().has(view.order.id)" aria-label="Details tonen" (click)="$event.stopPropagation(); toggle(view.order.id)"><app-icon name="chevron-down" [size]="14" /></button></span>
              </div>
              @if (expanded().has(view.order.id)) {
                <div class="fin-expand fin-expand--tree" role="row">
                  <!-- Per payee: invoices → terms → payments, with where each payment stands on the bank. -->
                  <div class="fin-expand__streams"><app-container-payment-tree [view]="view" /></div>
                  <div class="fin-expand__payments">
                    @if (!state.paymentsFor(view.order.id).length) { <p class="fin-hint">Nog geen betalingen.</p> }
                    <button class="wk-link" type="button" (click)="state.openContainer(view.order.id)">Beheren bij de container ›</button>
                  </div>
                </div>
              }
            }
          </div>
        } @else {
          <div class="wk-empty"><span class="wk-empty__icon"><app-icon name="truck" [size]="22" /></span><p class="wk-empty__title">Geen containers met open bedragen</p>
            <p class="wk-empty__text">Kies Alles om ook afgeronde containers te zien.</p></div>
        }
      } @else {
        <div class="ios-chips" role="group" aria-label="Welke containers">
          <button class="ios-chip" type="button" [attr.aria-pressed]="!state.location().scope" (click)="state.go({ scope: '' })">Lopend</button>
          <button class="ios-chip" type="button" [attr.aria-pressed]="state.location().scope === 'all'" (click)="state.go({ scope: 'all' })">Alles</button>
          @if (state.location().container) { <button class="ios-chip" type="button" aria-pressed="true" (click)="state.go({ container: null })" aria-label="Filter op container wissen">{{ rows()[0] ? name(rows()[0].view) : 'Container' }} <app-icon name="close" [size]="12" /></button> }
        </div>
        <p class="ios-section__foot fin-ios-note">Containerbetalingen zijn inkoop, geen bedrijfskosten; btw wordt niet afgeleid.</p>
        @if (state.containersLoading() && !state.purchaseViews().length) {
          <div class="ios-card"><app-skeleton kind="list" [rows]="4" /></div>
        } @else if (rows().length) {
          <div class="ios-group ios-group--icons">
            @for (row of rows(); track row.view.order.id) {
              <button class="ios-cell ios-cell--tall" type="button" (click)="state.inspectItem({ kind: 'container', id: row.view.order.id })">
                <span class="ios-cell__lead"><span class="ios-tile ios-tile--lg ios-tile--soft tone-blue"><app-icon name="truck" [size]="18" /></span></span>
                <span class="ios-cell__body"><span class="ios-cell__title fin-wrap">{{ name(row.view) }}@if (hint(row.view); as number) { <small class="fin-hint-number">{{ number }}</small> }</span>
                  <!-- At 390 each figure keeps its words together and the line breaks at the dot rather than cutting. -->
                  <span class="ios-cell__sub fin-wrap"><span class="fin-nobreak">Betaald {{ row.reconciliation.totals.paidEur | eur }}</span> · <span class="fin-nobreak">Open {{ row.reconciliation.totals.remainingEur | eur }}</span>@for (line of differenceLines(row.reconciliation); track line) { · <span class="fin-nobreak">{{ line }}</span> }</span>
                  @let bank = onBank(row.view.order.id);
                  @if (bank.total) { <span class="ios-cell__sub fin-wrap" [class.fin-warn-text]="bank.missing > 0"><span class="fin-nobreak">Op de bank: {{ bank.linked }} van {{ bank.total }}</span>@if (bank.missing) { · <span class="fin-nobreak">{{ bank.missing }} zonder transactie</span> }</span> }</span>
                <span class="ios-cell__trail"><span class="wk-pill" [class.tone-ok]="row.reconciliation.totals.finalized">{{ statusOf(row.view) }}</span></span>
                <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
              </button>
            }
          </div>
        } @else {
          <div class="ios-empty"><span class="ios-empty__icon"><app-icon name="truck" [size]="26" /></span><p class="ios-empty__title">Geen containers met open bedragen</p></div>
        }
      }
    }
  `,
})
export class ContainerPaymentsPanel implements FinanceSectionApi {
  readonly state = inject(FinanceState);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly expanded = signal<ReadonlySet<number>>(new Set());

  readonly rows = computed(() => {
    const location = this.state.location();
    if (!this.state.purchaseFiguresVisible()) return [];
    if (location.container) return containerCostRows(this.state.purchaseViews(), 'all').filter((row) => row.view.order.id === location.container);
    return containerCostRows(this.state.purchaseViews(), location.scope === 'all' ? 'all' : 'open', location.q);
  });
  readonly totals = computed(() => containerCostTotals(this.rows()));

  readonly table = new FinanceTable({
    order: () => this.rows().map((row) => this.key(row.view)),
    host: () => this.host.nativeElement,
    inspect: (key) => this.state.inspectItem({ kind: 'container', id: Number(key.split(':')[1]) }),
  });

  readonly strip = computed<StripItem[] | null>(() => {
    if (!this.state.purchaseFiguresVisible()) return null;
    const totals = this.totals();
    return [
      { label: 'Afspraak', value: formatEuro(totals.plannedEur) },
      { label: 'Betaald', value: formatEuro(totals.paidEur) },
      ...(Math.round(this.difference().moreEur * 100) ? [{ label: 'Verschil', value: this.moreText(this.difference().moreEur), title: 'Afspraak − betaald ± verschil = open' }] : []),
      ...(Math.round(this.difference().otherEur * 100) ? [{ label: 'Bijkomende kosten', value: formatEuro(this.difference().otherEur), title: 'Betaald zonder afspraak (bijkomende kosten)' }] : []),
      { label: 'Open', value: formatEuro(totals.remainingEur), tone: totals.remainingEur > 0 ? 'warn' : 'muted' },
      { label: 'Betaald, op de bank', value: formatEuro(this.bankTotals().linkedEur) },
      { label: 'Betaald, nog niet op de bank', value: `${formatEuro(this.bankTotals().missingEur)} · ${this.bankTotals().missing}`, tone: this.bankTotals().missing ? 'warn' : 'muted' },
    ];
  });
  /** The payments of a container on the bank (a hard link or an older line's marker); credit offsets left no bank and do not count. */
  private paymentsOnBank(orderId: number): { row: { amountEur: number }; banked: boolean }[] {
    return this.state.paymentsFor(orderId).filter((row) => !row.creditOffset).map((row) => ({ row, banked: this.state.containerPaymentLine(row) !== null }));
  }
  /** "{linked} van {total} betalingen · {n} zonder transactie", or "aanbetaling verwacht {d mmm}" for an open deposit term without payments. */
  onBank(orderId: number): { linked: number; total: number; missing: number; deposit: string | null } {
    const rows = this.paymentsOnBank(orderId);
    const linked = rows.filter((row) => row.banked).length;
    let deposit: string | null = null;
    if (!rows.length && this.state.containerPayables().some((term) => term.orderId === orderId && term.due === 'ORDERED')) {
      const key = `container:${orderId}:SUPPLIER:ORDERED`;
      const item = [...this.state.kaslijn().items, ...this.state.kaslijn().excludedItems].find((row) => row.key === key);
      deposit = item ? `aanbetaling verwacht ${dayMonth(item.date)}` : 'aanbetaling verwacht';
    }
    return { linked, total: rows.length, missing: rows.length - linked, deposit };
  }
  readonly bankTotals = computed(() => {
    let linked = 0, missing = 0, count = 0;
    for (const row of this.rows()) for (const payment of this.paymentsOnBank(row.view.order.id)) {
      const value = Math.round(payment.row.amountEur * 100);
      if (payment.banked) linked += value; else { missing += value; count += 1; }
    }
    return { linkedEur: linked / 100, missingEur: missing / 100, missing: count };
  });
  readonly status = computed(() => `${this.rows().length} ${this.rows().length === 1 ? 'container' : 'containers'}`);
  /** The strip's Verschil and Bijkomende kosten over the containers on screen, summed in cents. */
  readonly difference = computed(() => {
    let more = 0, other = 0;
    for (const row of this.rows()) { const d = meerBetaaldOf(row.reconciliation); more += Math.round(d.moreEur * 100); other += Math.round(d.otherEur * 100); }
    return { moreEur: more / 100, otherEur: other / 100 };
  });
  /** "€ 4.959,42 meer" / "€ 56,36 minder", and "€ 180,00 bijkomende kosten" when paid without an Afspraak. */
  differenceLines(reconciliation: Parameters<typeof meerBetaaldOf>[0]): string[] {
    const d = meerBetaaldOf(reconciliation);
    return [Math.round(d.moreEur * 100) ? this.moreText(d.moreEur) : '', Math.round(d.otherEur * 100) ? `${formatEuro(d.otherEur)} bijkomende kosten` : ''].filter(Boolean);
  }
  moreText(eur: number): string { return `${formatEuro(Math.abs(eur))} ${eur > 0 ? 'meer' : 'minder'}`; }

  constructor() {
    /* ?container=<id> (from the purchase order) opens that container once: expanded on a desk, as a sheet on a phone. */
    let opened: number | null = null;
    effect(() => {
      const id = this.state.location().container;
      const present = this.rows().some((row) => row.view.order.id === id);
      if (!id || !present || id === opened) return;
      opened = id;
      untracked(() => {
        if (!this.state.desk()) { this.state.inspectItem({ kind: 'container', id }); return; }
        this.expanded.update((set) => new Set([...set, id]));
        setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-key="container:${id}"]`)?.scrollIntoView({ block: 'nearest' }));
      });
    });
  }

  handle(command: FinanceCommand): boolean {
    if (this.table.handle(command)) return true;
    const focus = this.table.selection().focus;
    if (!focus) return false;
    const id = Number(focus.split(':')[1]);
    if (command === 'open') { this.toggle(id); return true; }
    if (command === 'edit') { this.state.openContainer(id); return true; }
    return false;
  }

  /**
   * 'Exporteer CSV': every payment of the containers on screen (Lopend or
   * Alles, the search, or the one ?container), whatever their date.
   */
  exportCsv(share = false): void {
    const location = this.state.location();
    const ids = new Set(location.container ? [location.container] : this.rows().map((row) => row.view.order.id));
    const name = location.container ? this.rows()[0]?.view.order.number ?? `container-${location.container}` : location.scope === 'all' ? 'alle' : 'lopend';
    this.state.exportCsv(this.state.ledger().filter((row) => !!row.payment && ids.has(row.payment.orderId)),
      `containerbetalingen-${name}-${this.state.today()}.csv`, share);
  }

  toggle(id: number): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  menu(view: PurchaseOrderView, anchor: MenuPoint): void {
    this.state.openMenu({ title: view.order.number, anchor, items: [{ id: 'open', label: 'Bij de container openen', iconName: 'external' }],
      pick: () => this.state.openContainer(view.order.id) });
  }

  key(view: PurchaseOrderView): string { return `container:${view.order.id}`; }
  /** The container by its name (alias, else PO number); the number as small print when the name is the alias. */
  name(view: PurchaseOrderView): string { return containerName(view.order); }
  hint(view: PurchaseOrderView): string | null { return containerNumberHint(containerName(view.order), view.order.number); }
  statusOf(view: PurchaseOrderView): string { return view.reconciliation?.totals?.finalized ? 'Afgerond' : STATUS_LABEL[view.order.status] ?? view.order.status; }
}
