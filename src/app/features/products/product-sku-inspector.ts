import { ChangeDetectionStrategy, Component, inject, input, output, resource } from '@angular/core';
import { CatalogApi } from '../../core/api/catalog-api';
import { PickerDetails } from '../../shared/product-picker-details';
import { Sheet } from '../../shared/ui';
import { PurchaseActivity } from '../activity/purchase-activity';
import type { SkuConflict } from './product-sku-conflict';

/** Inspect the owner without leaving an unsaved product or closing the copy dialog. */
@Component({
  selector: 'app-product-sku-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, PickerDetails, PurchaseActivity],
  template: `
    @if (conflict().deletedProductId; as key) {
      <app-sheet [title]="'Logboek · ' + conflict().sku" [backdropCloses]="true" (closed)="closed.emit()">
        <div body>
          <p>Verwijderd artikel {{ key }}</p>
          <app-purchase-activity entityType="PRODUCT" [orderId]="key" />
        </div>
        <div foot style="display:contents">
          <button type="button" class="btn btn--primary" (click)="closed.emit()">Terug naar concept</button>
        </div>
      </app-sheet>
    } @else if (owner.hasValue()) {
      @let product = owner.value();
      <app-picker-details [product]="product" [name]="product.name"
          [count]="product.inventoryKnown ? product.stockQuantity : null" [price]="product.computedSalesPriceEur"
          backLabel="concept" (closed)="closed.emit()" />
    } @else {
      <app-sheet title="Artikel" [backdropCloses]="true" (closed)="closed.emit()">
        <div body>
          @if (owner.error()) {
            <p role="alert">Artikel laden mislukt.</p>
            <button type="button" class="btn" (click)="owner.reload()">Opnieuw</button>
          } @else { <p role="status">Artikel laden…</p> }
        </div>
        <div foot style="display:contents"><button type="button" class="btn" (click)="closed.emit()">Terug naar concept</button></div>
      </app-sheet>
    }
  `,
})
export class ProductSkuInspector {
  readonly conflict = input.required<SkuConflict>();
  readonly closed = output<void>();
  private readonly catalog = inject(CatalogApi);
  readonly owner = resource({
    params: () => this.conflict().productId ?? undefined,
    loader: ({params}) => this.catalog.product(params),
  });
}
