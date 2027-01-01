import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthImage } from '../core/api/auth-image';
import type { Currency, Product } from '../core/api/models';
import { orderStepLabel } from '../features/products/product-order-step';
import { productSalesUnit, unitCount } from '../features/products/product-sales-unit';
import { Icon } from './icon';
import { CurPipe } from './pipes';
import type { Incoming } from './product-incoming';
import { productPickerVariantLabel } from './product-picker-family-groups';
import { PickerStock } from './product-picker-stock';
import { salesPhoto } from './sales-photo';
import { Sheet } from './ui';

/** Read-only, over the picker. Closing it returns focus to the selected variant, with the draft still in place. */
@Component({
  selector: 'app-picker-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, CurPipe, Icon, PickerStock, RouterLink, Sheet],
  template: `
    <app-sheet title="Productdetails" [wide]="!!photo()" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="details" [class.illustrated]="!!photo()">
        @let p = product();
        @if (photo(); as current) {
          <div class="gallery">
            <img class="stage" [appAuthSrc]="current.mediumUrl || current.url" appAuthSize="medium" appAuthKeepSize appAuthFirst
                 [alt]="name() + ' · ' + variant(p)" />
            @if (p.photos.length > 1) {
              <div class="strip" role="group" aria-label="Productfoto’s">
                @for (image of p.photos; track image.url) {
                  <button type="button" [attr.aria-label]="'Foto ' + ($index + 1)" [attr.aria-pressed]="image.url === current.url"
                          (click)="chosenPhoto.set(image.url)"><img [appAuthSrc]="image.url" alt="" /></button>
                }
              </div>
            }
          </div>
        }
        <div class="facts">
          <h3>{{ name() }}</h3>
          <div class="variant">
            @if (variant(p) !== name()) { <b>{{ variant(p) }}</b> }
            @if (p.sku) { <span>{{ p.sku }}</span> }
          </div>
          <div class="figures">
            <app-picker-stock [product]="p" [count]="count()" [temporary]="temporary()" [loading]="loading()"
                              [requested]="quantity()" [cartons]="cartons()" [incoming]="incoming()" />
            @if (price() != null) {
              <div class="price">
                <span>{{ priceMark() ? 'Klantprijs' : 'Verkoopprijs' }}</span>
                <strong>{{ price() | cur: currency() }}</strong>
                <span>per {{ unit().singular }}</span>
              </div>
            }
          </div>
          <dl>
            @if (quantity() > 0) { <div><dt>Gekozen</dt><dd>{{ unitCount(unit(), quantity()) }}</dd></div> }
            @if (p.carton.piecesPerCarton; as per) { <div><dt>Per omdoos</dt><dd>{{ unitCount(unit(), per) }}</dd></div> }
            <div><dt>Besteleenheid</dt><dd>{{ step(p, unit()) }}</dd></div>
            @if (dimensions(); as size) { <div><dt>Afmetingen</dt><dd>{{ size }}</dd></div> }
            @if (p.barcodeInner) { <div><dt>Barcode product</dt><dd>{{ p.barcodeInner }}</dd></div> }
            @if (p.barcodeOuter) { <div><dt>Barcode omdoos</dt><dd>{{ p.barcodeOuter }}</dd></div> }
          </dl>
          @if (p.description) { <p>{{ p.description }}</p> }
        </div>
      </div>
      <div foot class="actions">
        @if (product().id != null) {
          <a class="btn" [routerLink]="['/products', product().id]"
             aria-label="Productfiche openen">Productfiche <app-icon name="chevron-right" [size]="15" /></a>
        }
        <button class="btn btn--primary" type="button" (click)="closed.emit()">Terug naar {{ backLabel() || (quantityStep() ? 'aantallen' : 'selectie') }}</button>
      </div>
    </app-sheet>
  `,
  styles: `
    .details, .gallery, .facts { display:grid; min-width:0; gap:12px; grid-template-columns:minmax(0,1fr) }
    .stage { display:block; width:100%; height:clamp(136px,24dvh,240px); border-radius:13px; object-fit:contain; background:#fff }
    .strip { display:flex; gap:6px; overflow-x:auto; padding:2px; min-width:0 }
    .strip button { display:block; width:46px; height:46px; padding:2px; border:1px solid var(--line); background:var(--surface);
      cursor:pointer; flex:none; border-radius:10px }
    .strip button[aria-pressed=true] { border-color:var(--rose); box-shadow:0 0 0 1px var(--rose) }
    .strip img { display:block; width:100%; height:100%; object-fit:cover; border-radius:7px }
    .facts { overflow-wrap:anywhere; font-size:13px; line-height:1.4; font-variant-numeric:tabular-nums }
    h3 { margin:0; font-size:18px; line-height:1.24; color:var(--ink) }
    .variant { display:flex; align-items:baseline; gap:4px 12px; flex-wrap:wrap; margin-top:-7px; color:var(--muted) }
    .variant b { color:var(--ink-2); font-weight:600 }
    .figures { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:12px 14px; border-radius:12px; background:var(--surface-2) }
    .price { display:grid; gap:3px; align-content:start; text-align:right; color:var(--ink-2); font-size:11.5px }
    .price strong { font-size:14px; color:var(--ink) }
    dl,p { margin:0 }
    dl div { display:flex; justify-content:space-between; align-items:baseline; gap:6px 12px; padding-block:8px }
    dl div + div { border-top:1px solid var(--line) }
    dt { color:var(--muted) }
    dd { margin:0; text-align:right; font-weight:580 }
    p { white-space:pre-line; color:var(--ink-2) }
    .actions { display:flex; align-items:center; flex-wrap:wrap; width:100%; justify-content:space-between; gap:8px }
    .actions .btn { text-decoration:none; white-space:normal; gap:5px; min-width:0 }
    @media(min-width:840px) {
      .illustrated { grid-template-columns:minmax(0,1fr) minmax(0,1.15fr); align-items:start; gap:24px; padding:6px 2px }
      .gallery .stage { height:clamp(250px,46dvh,380px); object-fit:contain; border:1px solid var(--line) }
      .facts h3 { font-size:21px }
    }
    @media(max-width:480px) { .actions .btn { flex:1 1 115px; padding:8px 7px; font-size:12.5px; min-height:44px } }
  `,
})
export class PickerDetails {
  readonly product = input.required<Product>();
  readonly name = input.required<string>();
  readonly count = input.required<number | null>();
  readonly temporary = input(false);
  readonly loading = input(false);
  readonly quantity = input(0);
  readonly quantityStep = input(false);
  readonly backLabel = input('');
  readonly cartons = input(false);
  readonly incoming = input<Incoming | null>(null);
  readonly price = input<number | null>(null);
  readonly priceMark = input<string | null>(null);
  readonly currency = input<Currency>('EUR');
  readonly closed = output<void>();
  readonly chosenPhoto = signal<string | null>(null);
  readonly photo = computed(() => this.product().photos.find(item => item.url === this.chosenPhoto()) ?? salesPhoto(this.product()));
  readonly unit = computed(() => productSalesUnit(this.product()));
  readonly variant = productPickerVariantLabel;
  readonly unitCount = unitCount;
  readonly step = orderStepLabel;
  readonly dimensions = computed(() => {
    const size = this.product().dimensions;
    const values = [size?.lengthCm, size?.widthCm, size?.heightCm];
    return values.every(value => value != null && value > 0)
      ? values.map(value => value!.toLocaleString('nl-BE')).join(' × ') + ' cm' : null;
  });
}
