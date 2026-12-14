import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ProductDesk } from './product-desk';
import { ProductView } from './product-view';

/**
 * One route, the right screen for the room: the product desk on a wide
 * viewport, the guided product view on a phone. Both read the product id
 * from the route themselves.
 */
@Component({
  selector: 'app-product-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ProductDesk, ProductView],
  template: `
    @if (desktop.active()) {
      <app-product-desk />
    } @else {
      <app-product-view />
    }
  `,
})
export class ProductScreen {
  readonly desktop = inject(DesktopViewport);
  private readonly desk = viewChild(ProductDesk);
  workspaceRecord() {
    const product = this.desk()?.product();
    return product?.id ? { link: '/products/' + product.id, label: product.name + (product.sku ? ' · ' + product.sku : '') } : null;
  }

  canSuspend(): boolean {
    const desk = this.desk();
    return !!desk?.product() && !desk.loadError() && desk.lightbox() < 0 && desk.agreementLightbox() < 0;
  }
}
