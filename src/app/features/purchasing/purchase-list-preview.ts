import { ChangeDetectionStrategy, Component, Injectable, inject, input, resource } from '@angular/core';
import { AuthImage } from '../../core/api/auth-image';
import type { LandedCostLine, PurchaseOrderView } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { Icon } from '../../shared/icon';
import { EurPipe, NumPipe } from '../../shared/pipes';

/**
 * Costing lines identify variants by productId but carry no pictures. Share one
 * supplier lookup across tab switches, scoped to this visit to the register.
 * Retain only the small ERP photo paths, never the supplier rows or image bytes.
 */
@Injectable()
export class PurchasePreviewPhotos {
  private readonly sourcing = inject(SourcingApi);
  private readonly requests = new Map<number, Promise<Map<number, string>>>();

  forSupplier(id: number): Promise<Map<number, string>> {
    const known = this.requests.get(id);
    if (known) return known;
    const request = this.sourcing.supplierProducts(id).then(rows => {
      const photos = new Map<number, string>();
      for (const { productId, photoUrl } of rows) {
        if (photoUrl?.startsWith('/api/')) photos.set(productId, photoUrl);
      }
      return photos;
    }).catch(() => {
      this.requests.delete(id);
      return new Map<number, string>();
    });
    this.requests.set(id, request);
    return request;
  }
}

@Component({
  selector: 'app-purchase-preview-cargo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, Icon, NumPipe, EurPipe],
  template: `
    @for (line of lines(); track line) {
      <div class="po-item">
        <span class="cargo-photo" aria-hidden="true">
          <app-icon name="products" [size]="19" />
          @if (photos.value()?.get(line.productId); as url) {
            <img #image [appAuthSrc]="url" appAuthLazy alt="" width="34" height="34"
                 decoding="async" draggable="false" (error)="image.removeAttribute('src')" />
          }
        </span>
        <span class="product">{{ line.productName }}
          <small>{{ line.quantity | num }} stuks · {{ line.cartons | num }} dozen</small>
        </span>
        <b>{{ line.totalEur | eur }}</b>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .product { flex: 1 1 0; min-width: 0; }
    .cargo-photo {
      display: grid; place-items: center; flex: 0 0 34px; height: 34px;
      border-radius: 9px; overflow: hidden; background: var(--surface-2); color: var(--muted);
    }
    .cargo-photo > * { grid-area: 1 / 1; }
    img { display: block; object-fit: contain; background: var(--surface-2); }
    img:not([src]) { visibility: hidden; }
  `],
})
export class PurchasePreviewCargo {
  readonly lines = input.required<readonly LandedCostLine[]>();
  readonly supplierId = input.required<number>();
  private readonly index = inject(PurchasePreviewPhotos);
  readonly photos = resource({
    params: () => this.supplierId(),
    loader: ({ params }) => this.index.forSupplier(params),
  });
}

@Component({
  selector: 'app-purchase-preview-route',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let from = row().costLabels?.loadingPort?.trim() || row().order.departurePort?.trim();
    @let to = row().costLabels?.destinationPort?.trim() || row().order.destinationPort?.trim();
    @if (from || to) {
      <section aria-label="Vaarroute">
        <div class="ports">
          <strong><span class="sr-only">Van </span>{{ from || 'Onbekend' }}</strong>
          <span class="crossing" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
                 stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 10V6h12v4M10 6V3h4v3M6 17l-3-6 9-3 9 3-3 6M12 8v8" />
              <path d="M2 20q2.5 2 5 0t5 0 5 0 5 0" />
            </svg>
            <span class="tip"></span>
          </span>
          <strong><span class="sr-only">Naar </span>{{ to || 'Onbekend' }}</strong>
        </div>
        <div class="plan"><span>Planning</span><strong>{{ planning() }}</strong></div>
      </section>
    } @else {
      <div class="po-item"><span>Planning</span><b>{{ planning() }}</b></div>
    }
  `,
  styles: [`
    :host { display: block; }
    section {
      display: grid; gap: 5px; padding: 9px 11px; margin: 7px 0 2px;
      background: color-mix(in srgb, var(--rose-soft) 64%, var(--surface));
      border-radius: 12px; line-height: 1.35;
    }
    .ports, .plan { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .ports strong { font-size: 14px; letter-spacing: -.015em; }
    strong { overflow-wrap: anywhere; color: var(--ink); }
    strong:last-child { text-align: right; }
    .crossing {
      display: flex; align-items: center; justify-content: center; position: relative;
      min-width: 39px; flex: 1; gap: 5px; color: var(--rose-dark);
    }
    .crossing::before, .crossing::after {
      content: ''; flex: 1; border-top: 1px dashed currentColor; opacity: .7;
    }
    .crossing svg { flex: none; }
    .tip {
      position: absolute; right: 0; width: 6px; height: 6px;
      border-block-start: 1.5px solid; border-inline-end: 1.5px solid; transform: rotate(45deg);
    }
    .plan { color: var(--muted); font-size: 12px; }
    .plan strong { font-weight: 570; }
  `],
})
export class PurchasePreviewRoute {
  readonly row = input.required<PurchaseOrderView>();
  readonly planning = input.required<string>();
}
