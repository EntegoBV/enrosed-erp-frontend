import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { messageOf } from '../../core/api/errors';
import type { Currency, Payee } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { Ui } from '../../shared/ui';
import { PurchaseInvoiceSheet, type InvoiceSheetSubmit } from '../purchasing/purchase-invoice-sheet';
import { agreedByPayee, invoiceEurAt, saveContainerInvoice } from './container-invoice-save';
import { FinanceState } from './finance-state';
import { InvoiceReadingState } from './invoice-reading-state';

/**
 * Inkoop's invoice sheet on Kosten & bank for a dropped container invoice without its transaction (2026-12-10): the
 * order the reading matched, prefilled with payee, number, date, amount and the file. Saved as the transaction
 * detail saves it (container-invoice-save.ts); the containers reload.
 */
@Component({
  selector: 'app-container-invoice-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PurchaseInvoiceSheet],
  template: `
    @if (reading.containerInvoice(); as open) {
      @if (view(); as found) {
        <app-purchase-invoice-sheet [action]="open.action" [invoices]="found.invoices ?? []" [agreed]="agreed()" [inspectionAgreedEur]="found.order.inspectionCostEur ?? 0"
          [eurOf]="eurOf" [busy]="busy()" (submit)="submit($event)" (cancel)="cancel()"
          (openFile)="state.openPurchaseFile(found.order.id, $event, open.action.documentName || open.action.prefill?.file?.name || '')" />
      }
    }
  `,
})
export class ContainerInvoiceHost {
  readonly state = inject(FinanceState);
  readonly reading = inject(InvoiceReadingState);
  private readonly sourcing = inject(SourcingApi);
  private readonly ui = inject(Ui);
  readonly busy = signal(false);
  readonly view = computed(() => {
    const open = this.reading.containerInvoice();
    return open ? this.state.purchaseViews().find((row) => row.order.id === open.orderId) ?? null : null;
  });
  readonly agreed = computed(() => agreedByPayee(this.view()));
  readonly eurOf = (amount: number, currency: Currency, payee: Payee): number => invoiceEurAt(this.view()?.order, amount, currency, payee);

  cancel(): void {
    if (!this.busy()) this.reading.containerInvoice.set(null);
  }

  async submit(submission: InvoiceSheetSubmit): Promise<void> {
    const open = this.reading.containerInvoice();
    if (!open || this.busy()) return;
    this.busy.set(true);
    try {
      await saveContainerInvoice(this.sourcing, open.orderId, submission, (doc) => this.reading.containerInvoice.update((current) =>
        current ? { ...current, action: { ...current.action, documentId: doc.id, documentName: doc.originalFilename } } : current));
      this.reading.containerSaved();
      this.ui.toast('Factuur bewaard', 'ok', { label: 'Container bekijken', run: () => this.state.inspectItem({ kind: 'container', id: open.orderId }) });
      await this.state.reload(['containers']);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Factuur bewaren mislukt'), 'err');
    } finally {
      this.busy.set(false);
    }
  }
}
