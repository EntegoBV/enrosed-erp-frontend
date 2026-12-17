import type { PurchaseInstalmentReconciliation, PurchaseOrderView, PurchaseReconciliation } from '../../core/api/models';
import { formatEur } from '../../shared/money';

export type ReconciliationStream = PurchaseReconciliation['streams'][number];
export type ContainerCostFilter = 'active' | 'all' | 'open' | 'finalized' | 'higher' | 'lower';

const EURO = { format: (value: number): string => formatEur(value) };

/**
 * Display vocabulary only: settlement decisions and all cost allocations belong to the server.
 * The words match the payee statuses of purchase-payment-ledger, so Betalingen and Analyses agree.
 * The supplier's terms count too: a term settled on its own makes the paid supplier 'afgerekend',
 * exactly when the ledger offers to undo that settlement.
 */
export function reconciliationStatusLabel(stream: ReconciliationStream, terms?: readonly PurchaseInstalmentReconciliation[]): string {
  switch (stream.status) {
    case 'PLANNED': return 'Gepland';
    case 'UNPAID': return 'Open';
    case 'PARTIAL': return 'Deels betaald';
    case 'PAID': return stream.explicitlySettled || terms?.some(term => term.explicitlySettled) ? 'Betaald · afgerekend' : 'Betaald';
    // Nothing open and paid beyond the agreement: the ledger's 'Betaald · € 0,50 te veel'.
    case 'OVERPAID': return stream.finalized ? 'Afgerekend · meer betaald'
      : Math.round(stream.remainingEur * 100) === 0 && stream.overpaidEur > 0 ? `Betaald · ${EURO.format(unsettledOverpaid(stream, terms))} te veel`
      : 'Te veel betaald · nakijken';
    case 'SETTLED_LOWER': return 'Afgerekend · minder betaald';
    case 'NOT_APPLICABLE': return 'Geen kosten';
    case 'ADDITIONAL': return stream.payee === 'OTHER' ? 'Bijkomend' : 'Betaald zonder afspraak';
  }
}

/**
 * The overpayment nobody settled yet, as the ledger names it: a supplier term
 * settled on its own keeps its confirmed overrun out of it. Without terms,
 * the stream's own figure.
 */
function unsettledOverpaid(stream: ReconciliationStream, terms?: readonly PurchaseInstalmentReconciliation[]): number {
  const open = terms?.length ? terms.filter(term => !term.finalized)
    .reduce((sum, term) => sum + Math.round((Number.isFinite(term.overpaidEur) ? term.overpaidEur : 0) * 100), 0) : 0;
  return open > 0 ? open / 100 : stream.overpaidEur;
}

/** A historical or cached response can still carry just the saved container calculation. */
export function purchaseExternalCost(view: PurchaseOrderView): number {
  return view.reconciliation?.totals.forecastExternalEur
    ?? Math.max(0, (view.costing.totals.totalWithSeparateCostsEur ?? view.costing.totals.totalEur)
      - (view.costing.totals.extraRevenueEur ?? 0));
}

export interface ContainerCostRow {
  view: PurchaseOrderView;
  reconciliation: PurchaseReconciliation;
}

export function containerCostRows(
  purchases: readonly PurchaseOrderView[], filter: ContainerCostFilter = 'active', search = '',
): ContainerCostRow[] {
  const query = search.trim().toLocaleLowerCase('nl-BE');
  return purchases.flatMap((view): ContainerCostRow[] => {
    const reconciliation = view.reconciliation;
    if (!reconciliation) return [];
    if (filter !== 'all' && view.order.status === 'CONCEPT') return [];
    if (query && !`${view.order.number} ${view.order.alias ?? ''}`.toLocaleLowerCase('nl-BE').includes(query)) return [];
    if (filter === 'open' && reconciliation.totals.finalized) return [];
    if (filter === 'finalized' && !reconciliation.totals.finalized) return [];
    // Compare forecasts, never paid-minus-budget: a deposit is not a saving.
    if (filter === 'higher' && reconciliation.totals.varianceEur <= 0) return [];
    if (filter === 'lower' && reconciliation.totals.varianceEur >= 0) return [];
    return [{ view, reconciliation }];
  }).sort((left, right) =>
    right.view.order.orderDate.localeCompare(left.view.order.orderDate)
    || right.view.order.id - left.view.order.id);
}

/**
 * Sum server amounts without netting away supplier overruns against customs savings.
 * The supplier credit is its own part of the variance (the server's forecast is
 * paid + open − credit), so the difference rows add up with it (design/analyses2 D-C1);
 * openCount counts the containers with something still to pay (D-C2).
 */
export function containerCostTotals(rows: readonly ContainerCostRow[]) {
  const total = {
    plannedEur: 0, paidEur: 0, remainingEur: 0, forecastEur: 0, varianceEur: 0,
    overpaidEur: 0, settledSavingEur: 0, additionalEur: 0, supplierCreditEur: 0,
    finalizedCount: 0, provisionalCount: 0, paymentCount: 0, openCount: 0,
  };
  for (const { reconciliation } of rows) {
    const amounts = reconciliation.totals;
    total.plannedEur += amounts.plannedExternalEur;
    total.paidEur += amounts.paidEur;
    total.remainingEur += amounts.remainingEur;
    total.forecastEur += amounts.forecastExternalEur;
    total.varianceEur += amounts.varianceEur;
    total.supplierCreditEur += amounts.supplierCreditEur ?? 0;
    if (amounts.finalized) total.finalizedCount++;
    else total.provisionalCount++;
    if (Math.round(amounts.remainingEur * 100) > 0) total.openCount++;
    for (const stream of reconciliation.streams) {
      total.overpaidEur += stream.overpaidEur;
      total.settledSavingEur += stream.settledSavingEur;
      total.paymentCount += stream.paymentCount ?? 0;
      if (stream.payee === 'OTHER') total.additionalEur += stream.paidEur;
    }
  }
  // Round only presentation aggregates; the server owns original cents and unit precision.
  return { ...total,
    plannedEur: cents(total.plannedEur), paidEur: cents(total.paidEur),
    remainingEur: cents(total.remainingEur), forecastEur: cents(total.forecastEur),
    varianceEur: cents(total.varianceEur), overpaidEur: cents(total.overpaidEur),
    settledSavingEur: cents(total.settledSavingEur), additionalEur: cents(total.additionalEur),
    supplierCreditEur: cents(total.supplierCreditEur),
  };
}

export type ContainerCostTotals = ReturnType<typeof containerCostTotals>;

function cents(value: number): number { return Math.round(value * 100) / 100; }
