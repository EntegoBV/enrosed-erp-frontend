import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { InvoicePurpose } from '../../core/api/invoice-reading-api';
import type { CompanyCost, Payee, PurchaseOrderView, Supplier } from '../../core/api/models';

/*
 * What an invoice is for (2026-12-17): a cost, goods, freight and customs, an inspection or an investment. Goods,
 * freight and an inspection may go on a container (then it is a purchase invoice of that container, never a cost);
 * without a container they are an ordinary cost with their own category. The rules are pure; the block at the end
 * shows the chips (the sheet puts the one thing the choice needs beside them).
 */

export const PURPOSES: readonly { id: InvoicePurpose; label: string }[] = [
  { id: 'COST', label: 'Kost' }, { id: 'GOODS', label: 'Goederen' }, { id: 'FREIGHT', label: 'Vracht & douane' },
  { id: 'INSPECTION', label: 'Keuring' }, { id: 'INVESTMENT', label: 'Investering' },
];

/** The purposes that can go on a container, and the container's payee they are. */
const PAYEE: Partial<Record<InvoicePurpose, Payee>> = { GOODS: 'SUPPLIER', FREIGHT: 'LOGISTICS', INSPECTION: 'SEPARATE' };
export const containerPurpose = (purpose: InvoicePurpose): boolean => !!PAYEE[purpose];
export const payeeOfPurpose = (purpose: InvoicePurpose): Payee => PAYEE[purpose] ?? 'OTHER';
export function purposeOfPayee(payee: Payee): InvoicePurpose {
  return payee === 'SUPPLIER' ? 'GOODS' : payee === 'LOGISTICS' ? 'FREIGHT' : payee === 'SEPARATE' ? 'INSPECTION' : 'COST';
}

/** The category of a cost without a container; null keeps what the cost has. */
export function categoryOfPurpose(purpose: InvoicePurpose): string | null {
  return purpose === 'GOODS' ? 'GOEDEREN' : purpose === 'FREIGHT' ? 'TRANSPORT' : purpose === 'INSPECTION' ? 'ANDERE' : null;
}

/** What a stored cost was for: an investment, goods (category GOEDEREN), else a cost. */
export function purposeOfCost(cost: Pick<CompanyCost, 'costKind' | 'category'>): InvoicePurpose {
  if (cost.costKind === 'INVESTMENT') return 'INVESTMENT';
  if ((cost.category ?? '').trim().toUpperCase() === 'GOEDEREN') return 'GOODS';
  return 'COST';
}

/** One container in the select. */
export interface ContainerChoice { orderId: number; label: string; supplierId: number | null; ownSupplier: boolean; open: boolean }

/**
 * The containers to choose from: this supplier's open ones first, then the other live ones (not archived, not a
 * concept), newest first. "Open" = something of this payee still to pay, or not received yet.
 */
export function containerChoices(views: readonly PurchaseOrderView[], suppliers: readonly Supplier[], supplierId: number | null,
  openOrders: ReadonlySet<number>): ContainerChoice[] {
  const names = new Map(suppliers.map((row) => [row.id, row.name]));
  return views.filter((view) => !view.order.archivedAt && view.order.status !== 'CONCEPT')
    .map((view): ContainerChoice => {
      const order = view.order;
      const own = supplierId !== null && order.supplierId === supplierId;
      const open = openOrders.has(order.id) || order.status !== 'ONTVANGEN';
      const who = names.get(order.supplierId) ?? '';
      return { orderId: order.id, label: [order.alias ? `${order.alias} (${order.number})` : order.number, who].filter(Boolean).join(' · '),
        supplierId: order.supplierId, ownSupplier: own, open };
    })
    .sort((left, right) => Number(right.ownSupplier && right.open) - Number(left.ownSupplier && left.open)
      || Number(right.open) - Number(left.open) || right.orderId - left.orderId);
}

/** The one container that clearly is it: printed on the invoice, or this supplier's only open one. */
export function clearContainer(choices: readonly ContainerChoice[], printed: number | null): number | null {
  if (printed !== null && choices.some((choice) => choice.orderId === printed)) return printed;
  const own = choices.filter((choice) => choice.ownSupplier && choice.open);
  return own.length === 1 ? own[0].orderId : null;
}

/** 'Zonder container' in the select. */
export const NO_CONTAINER = 0;

/**
 * The container a choice of Waarvoor starts with: the clear one, else freight or an inspection whose amount is exactly
 * one container's open part. Null asks (several of this supplier's own, or an invoice that says it is for a container);
 * otherwise 'Zonder container', which the select still shows, so a container is always one pick away.
 */
export function startContainer(choices: readonly ContainerChoice[], purpose: InvoicePurpose, hint: { printed: number | null; byAmount: number | null; ask: boolean }): number | null {
  const clear = clearContainer(choices, hint.printed) ?? (purpose === 'GOODS' ? null : hint.byAmount);
  if (clear !== null) return clear;
  const own = choices.filter((choice) => choice.ownSupplier && choice.open);
  return own.length > 1 || (hint.ask && choices.some((choice) => choice.open)) ? null : NO_CONTAINER;
}

/** Waarvoor: the five chips; violet while the reading's choice stands. */
@Component({
  selector: 'app-invoice-purpose',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ip__chips" role="radiogroup" aria-label="Waarvoor">
      @for (choice of purposes; track choice.id) {
        <button class="ip__chip" type="button" role="radio" [attr.aria-checked]="value() === choice.id" [class.is-ai]="value() === choice.id && ai()"
                [disabled]="disabled()" (click)="changed.emit(choice.id)">{{ choice.label }}</button>
      }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; container-type: inline-size; }
    .ip__chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .ip__chip { min-height: 30px; padding: 0 11px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink-2);
      font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
    .ip__chip[aria-checked='true'] { border-color: var(--ink); background: var(--ink); color: var(--surface); }
    .ip__chip[aria-checked='true'].is-ai { border-color: var(--ai); background: var(--ai); color: var(--surface); }
    .ip__chip:disabled { opacity: .55; cursor: default; }
    @container (max-width: 450px) { .ip__chips { gap: 5px; } .ip__chip { padding: 0 9px; font-size: 12.5px; } }
    @media (hover: hover) { .ip__chip:not(:disabled):not([aria-checked='true']):hover { border-color: var(--ink-2); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) { .ip__chip { min-height: 36px; padding: 0 13px; font-size: 14px; } }
  `,
})
export class InvoicePurposeBlock {
  readonly purposes = PURPOSES;
  readonly value = input.required<InvoicePurpose>();
  /** The choice came from the reading and was not touched. */
  readonly ai = input(false);
  readonly disabled = input(false);
  readonly changed = output<InvoicePurpose>();
}
