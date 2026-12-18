import type { BankingApi, BankPurchasePaymentPart, BankStatementLine } from '../../core/api/banking-api';
import type { FinanceApi } from '../../core/api/finance-api';
import type { BankPartHigher, PaymentSplitResult, PurchasePayment } from '../../core/api/models';
import type { SourcingApi } from '../../core/api/sourcing-api';
import { isRest, openSeenEur } from '../../shared/bank-open';
import type { KeepAs, LinkTarget, Surplus } from './bank-change-preview';

/*
 * The calls behind "Koppelen" on a transaction (spec-bank-forecast §3.6):
 * one function per target kind, with "Betaling volgt de bank" (the payment
 * takes the line's amount, day and account) or "Betaling houden, verschil
 * als Transactiekosten / Koersverschil" (Bankkosten for /links' own choice).
 * followPurchaseLink is the only place that reads round 2's follow operation
 * (bank-part with its `higher` choice and B2's `feeEur`, 2026-10-19).
 * followBank and keepDifferenceAs go to the server only when it knows them
 * (cashRound); a purchase payment follows through round 2 either way.
 */

export interface LinkApis { banking: BankingApi; sourcing: SourcingApi; finance: FinanceApi; }
export interface LinkChoice {
  follow: boolean;
  keepAs: KeepAs;
  /** A larger transaction on a purchase payment that follows: the payment takes it, the rest is the inspection via the supplier or Transactiekosten, or it stays to link (REST). */
  surplus: Surplus;
  /** 'Waarvan transactiekosten' of a USD/CNY purchase payment that follows: that euro becomes Transactiekosten, the payment's euro the rest. */
  feeEur?: number | null;
  /** The server knows followBank / keepDifferenceAs (the 2026-10-16 round). */
  cashRound: boolean;
  /** A new cost payment beside an existing one that is not on the bank: "Ik heb de bestaande betalingen gecontroleerd; dit is een nieuwe betaling." */
  confirmNew?: boolean;
}
export interface LinkOutcome {
  /** The linked line(s) as the server returned them. */
  lines: BankStatementLine[];
  /** Payments the link created (a new cost payment is found back after the refresh). */
  purchasePayments: PurchasePayment[];
  /** Round 2's own sentence of what followed, when the server sent one. */
  serverNotice: string | null;
}

const cents = (value: number): number => Math.round(value * 100);

/**
 * Round 2's follow (R2-2): one transaction linked to one purchase payment,
 * which takes its day and euro; a smaller one carves the line's part out, a
 * larger one needs `higher`. A USD/CNY payment is compared in its own
 * currency on the server and never gets `higher`; its Transactiekosten go as
 * `feeEur` (B2).
 */
export function followPurchaseLink(sourcing: Pick<SourcingApi, 'linkPaymentPart'>, paymentId: number, lineId: number,
  choice: { higher: BankPartHigher | null; amount?: number | null; withPaymentIds?: readonly number[]; feeEur?: number | null; expectedOpenEur?: number | null }): Promise<PaymentSplitResult> {
  return sourcing.linkPaymentPart(paymentId, lineId, choice.amount ?? null, { higher: choice.higher, withPaymentIds: choice.withPaymentIds ?? [],
    ...(choice.feeEur ? { feeEur: choice.feeEur } : {}), expectedOpenEur: choice.expectedOpenEur ?? null });
}

/**
 * One link: the call of its target kind (the table of §3.6). `parts` are the purchase payments a new container term gets. `line` is what is
 * linked (FinanceState.lineToLink): the rest of a partly linked transaction sends `part`, and so does a link that leaves a rest (2026-12-17).
 */
export async function runLink(apis: LinkApis, line: BankStatementLine, target: LinkTarget, choice: LinkChoice,
  parts: BankPurchasePaymentPart[] = []): Promise<LinkOutcome> {
  const lineCents = Math.abs(cents(line.amountEur));
  const rest = isRest(line);
  // What the screen showed as still to link, beside every `part`: a new part is told from a lost answer, a changed transaction is refused.
  const seen = openSeenEur(line);
  switch (target.kind) {
    case 'sales-new':
      return { lines: [await apis.banking.allocate(line.id, target.salesOrderId, null)], purchasePayments: [], serverNotice: null };
    case 'sales-existing':
      return { lines: [await apis.banking.allocate(line.id, target.salesOrderId, target.paymentId, choice.follow && choice.cashRound)], purchasePayments: [], serverNotice: null };
    case 'cost-new':
      return { lines: [await apis.banking.addCostPayment(line.id, target.costId, choice.confirmNew === true, rest || lineCents > Math.abs(cents(target.openEur)) + 2)],
        purchasePayments: [], serverNotice: null };
    case 'costs-new':
      return { lines: [await apis.banking.addCostPayments(line.id, target.costIds, rest || lineCents > Math.abs(cents(target.openEur)) + 2, choice.confirmNew === true)],
        purchasePayments: [], serverNotice: null };
    case 'cost-existing': {
      // Kept as it is on a larger transaction: the rest stays to link.
      const follow = choice.follow && choice.cashRound;
      return { lines: [await apis.banking.linkPayments(line.id, { costPaymentId: target.costPaymentId, ...(follow ? { followBank: true } : {}),
        ...(rest || (!follow && lineCents > cents(target.amountEur) + 2) ? { part: true, expectedOpenEur: seen } : {}) })], purchasePayments: [], serverNotice: null };
    }
    case 'term-new': {
      // Euro parts that together stay below the transaction ("Rest blijft te koppelen", or a smaller amount in Details) leave the rest to link.
      const euro = parts.every((item) => (item.currency ?? 'EUR') === 'EUR');
      const paid = parts.reduce((sum, item) => sum + cents(Math.abs(item.amount)), 0);
      const result = await apis.banking.addPurchasePayment(line.id, target.orderId, parts, rest || (euro && paid < lineCents - 2), seen);
      return { lines: [result.line], purchasePayments: result.payments, serverNotice: null };
    }
    case 'purchase-existing': {
      const higher = lineCents > cents(target.amountEur) + 2;
      const foreign = target.currency !== 'EUR';
      // "Betaling houden" with the difference as Transactiekosten: the payment keeps its euro, the rest is a Bijkomende kosten payment on the line.
      const keepFee = !choice.follow && higher && choice.keepAs === 'TRANSACTIEKOSTEN';
      if (choice.follow || keepFee || lineCents < cents(target.amountEur) - 2) {
        const feeEur = keepFee ? (foreign ? (lineCents - cents(target.amountEur)) / 100 : null) : foreign ? choice.feeEur ?? null : null;
        const result = await followPurchaseLink(apis.sourcing, target.paymentId, line.id,
          { higher: higher && !foreign ? (keepFee ? 'FEE' : choice.surplus) : null, feeEur, expectedOpenEur: seen });
        return { lines: result.lines, purchasePayments: result.payments, serverNotice: result.notice ?? null };
      }
      const keep = higher && choice.cashRound && choice.keepAs !== 'TRANSACTIEKOSTEN' ? { keepDifferenceAs: choice.keepAs } : {};
      return { lines: [await apis.banking.linkPayments(line.id, { purchasePaymentIds: [target.paymentId], ...keep, ...(rest ? { part: true, expectedOpenEur: seen } : {}) })], purchasePayments: [], serverNotice: null };
    }
  }
}

/** A Transactiekosten payment that bank-part made on this line for a purchase payment: not the payment itself, and not there before the link. */
function createdFee(payment: PurchasePayment, lineId: number, paymentId: number, known: ReadonlySet<number>): boolean {
  return payment.id !== paymentId && !known.has(payment.id) && payment.payee === 'OTHER' && payment.label === 'Transactiekosten'
    && payment.bankStatementLineId === lineId;
}

/**
 * "Ongedaan maken" on the toast: unlinks, and deletes the payment(s) the link
 * created for a new cost or container term, or the Transactiekosten bank-part
 * made beside a purchase payment (the server keeps them on unlink; `known` are
 * the payment ids from before the link). Old amounts are never restored (the
 * toast says so when the payment had followed the bank). Money out takes off
 * exactly `only`, what this link put there (2026-12-17): without it nothing
 * happens, because an empty list would unlink the whole transaction, and a
 * payment that existed before the click is never deleted.
 */
export async function undoLink(apis: LinkApis, line: BankStatementLine, target: LinkTarget,
  created: { costPaymentId?: number | null; costPayments?: readonly { costId: number; id: number }[]; purchase?: readonly PurchasePayment[]; known?: ReadonlySet<number>;
    /** The transaction carried something before this link (2026-12-17): only what the link put there comes off (c<id>, p<id>). */
    only?: readonly string[] | null }): Promise<void> {
  if (target.kind === 'sales-new' || target.kind === 'sales-existing') {
    await apis.banking.unallocate(line.id);
    return;
  }
  if (!created.only?.length) return;
  await apis.banking.unlinkPayments(line.id, created.only);
  if (target.kind === 'cost-new' && created.costPaymentId) await apis.finance.deleteCostPayment(target.costId, created.costPaymentId);
  if (target.kind === 'costs-new') for (const payment of created.costPayments ?? []) await apis.finance.deleteCostPayment(payment.costId, payment.id);
  if (target.kind === 'term-new') {
    for (const payment of created.purchase ?? []) if (!created.known?.has(payment.id)) await apis.sourcing.deletePayment(payment.orderId, payment.id);
  }
  if (target.kind === 'purchase-existing' && created.known) {
    for (const payment of created.purchase ?? []) {
      if (createdFee(payment, line.id, target.paymentId, created.known)) await apis.sourcing.deletePayment(payment.orderId, payment.id);
    }
  }
}
