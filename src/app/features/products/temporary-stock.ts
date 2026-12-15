import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthImage } from '../../core/api/auth-image';
import type { Category, Product, ProductFamily } from '../../core/api/models';
import type { salesStockGuide } from '../../core/api/sales-stock-guide';
import { NumPipe } from '../../shared/pipes';
import { productPickerFamilySections, productPickerVariantLabel } from '../../shared/product-picker-family-groups';
import { cartonUnits, inCartons } from '../../shared/sales-quantity-entry';
import { salesPhotoUrl } from '../../shared/sales-photo';
import { productSalesUnit } from './product-sales-unit';

interface TemporaryRow { product: Product; count: number; cartons: number | null }

/**
 * Voorraad › Tijdelijk (2026-12-15): what can be sold from the temporary stock, per series in catalogue order, with the
 * ordinary stock beside it. Reading only; "Aantallen wijzigen" in the page header opens the list to type in.
 */
@Component({
  selector: 'app-temporary-stock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, NumPipe, RouterLink],
  template: `
    @if (guide().failed()) {
      <div class="ts-note" role="alert"><span>Tijdelijke voorraad niet geladen.</span><button class="btn btn--sm" type="button" (click)="guide().refresh()">Opnieuw</button></div>
    } @else if (!marked()) {
      <div class="ts-note"><span>Nog geen tijdelijke aantallen ingevuld.</span><button class="btn btn--sm" type="button" (click)="edit.emit()">Aantallen invullen</button></div>
    } @else {
      <p class="ts-sum"><b>{{ available() | num }}</b> {{ available() === 1 ? 'artikel' : 'artikelen' }} te verkopen@if (soldOut(); as none) { · <span class="ts-none">{{ none | num }} uitverkocht</span> }</p>
      <div class="ts-card" role="table" aria-label="Tijdelijke voorraad">
        <div class="ts-row ts-row--head" role="row"><span role="columnheader">Product</span><span role="columnheader">Tijdelijk</span><span role="columnheader">Omdozen</span><span role="columnheader">Gewone voorraad</span></div>
        @for (group of groups(); track group.key) {
          <h3 class="ts-group">{{ group.name }}</h3>
          @for (row of group.rows; track row.product.id) {
            <a class="ts-row" role="row" [routerLink]="['/products', row.product.id]">
              <span class="ts-product" role="cell">
                @if (photo(row.product); as url) { <img [appAuthSrc]="url" alt="" /> } @else { <i class="ts-blank" aria-hidden="true">◈</i> }
                <span><b>@if (row.product.colourHex) { <i class="ts-dot" [style.background]="row.product.colourHex" aria-hidden="true"></i> }{{ variant(row.product) }}</b><small>{{ row.product.sku }}</small></span>
              </span>
              <span class="ts-count" role="cell" [class.ts-none]="!row.count">@if (row.count) { <b>{{ row.count | num }}</b><small>{{ unit(row.product).plural }}</small> } @else { <b>uitverkocht</b> }</span>
              <span class="ts-cartons" role="cell">@if (row.count && row.cartons !== null) { {{ row.cartons.toLocaleString('nl-BE') }}<small class="ts-phone">&ngsp;{{ row.cartons === 1 ? 'omdoos' : 'omdozen' }}</small> } @else if (row.count) { <span class="ts-desk">—</span> }</span>
              <span class="ts-ordinary" role="cell"><small class="ts-phone">gewoon&ngsp;</small>{{ row.product.inventoryKnown ? (row.product.stockQuantity | num) : 'onbekend' }}</span>
            </a>
          }
        } @empty { <p class="ts-empty">Geen artikelen gevonden.</p> }
      </div>
    }
  `,
  styles: `
    :host { display:block; }
    .ts-sum { margin:0 0 10px; color:var(--muted); font-size:13px; } .ts-sum b { color:var(--ink); }
    .ts-none, .ts-none b { color:var(--danger); }
    .ts-note { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 16px; border:1px solid var(--line); border-radius:14px; background:var(--surface); font-size:14px; }
    .ts-card { overflow:hidden; border:1px solid var(--line); border-radius:16px; background:var(--surface); }
    .ts-row { display:grid; grid-template-columns:minmax(0,1fr) 130px 90px 130px; align-items:center; gap:12px; padding:8px 16px; border-top:1px solid var(--line); color:inherit; text-decoration:none; font-size:13.5px; font-variant-numeric:tabular-nums; }
    .ts-row > :nth-child(n+2) { text-align:right; }
    a.ts-row:hover { background:color-mix(in srgb,var(--rose-soft) 45%,var(--surface)); }
    .ts-row--head { border-top:0; background:var(--surface-2); color:var(--muted); font-size:10.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; }
    .ts-group { margin:0; padding:12px 16px 6px; border-top:1px solid var(--line); font-size:13px; font-weight:700; }
    .ts-group + .ts-row { border-top:0; }
    .ts-product { display:flex; align-items:center; gap:10px; min-width:0; } .ts-product > span { min-width:0; overflow-wrap:anywhere; } .ts-product b { font-weight:600; }
    .ts-product img, .ts-blank { width:38px; height:38px; flex:none; border-radius:10px; object-fit:cover; background:#fff; } .ts-blank { display:grid; place-items:center; background:var(--surface-2); color:var(--muted); font-style:normal; }
    .ts-dot { display:inline-block; width:10px; height:10px; margin-right:6px; border:1px solid rgb(0 0 0 / 16%); border-radius:50%; }
    small { color:var(--muted); font-size:12px; } .ts-product small { display:block; }
    .ts-count b { font-size:15px; font-weight:700; } .ts-count small { margin-left:4px; } .ts-none b { font-size:13px; } .ts-ordinary { color:var(--muted); }
    .ts-phone { display:none; } .ts-empty { margin:0; padding:18px 16px; color:var(--muted); font-size:13.5px; }
    @media (max-width:679.98px), (hover:none) and (max-width:1023.98px) {
      :host { padding:0 var(--ios-inset,16px) 16px; }
      .ts-row--head, .ts-desk { display:none; } .ts-phone { display:inline; }
      .ts-row { grid-template-columns:minmax(0,1fr) auto; grid-template-areas:'product count' 'product cartons' 'product ordinary'; gap:0 12px; min-height:60px; padding:9px 14px; }
      .ts-product { grid-area:product; } .ts-count { grid-area:count; } .ts-cartons { grid-area:cartons; font-size:12px; } .ts-ordinary { grid-area:ordinary; font-size:12px; }
      .ts-product img, .ts-blank { width:44px; height:44px; } .ts-group { padding-inline:14px; }
    }
  `,
})
export class TemporaryStock {
  readonly guide = input.required<ReturnType<typeof salesStockGuide>>();
  readonly products = input.required<readonly Product[]>();
  readonly families = input<readonly ProductFamily[]>([]);
  readonly categories = input<readonly Category[]>([]);
  readonly query = input('');
  readonly edit = output<void>();

  readonly photo = salesPhotoUrl;
  readonly variant = productPickerVariantLabel;
  readonly unit = productSalesUnit;

  private readonly rows = computed<TemporaryRow[]>(() => {
    const quantities = this.guide().active();
    return this.products().flatMap((product) => {
      const count = product.id == null ? undefined : quantities[product.id];
      const per = cartonUnits(product);
      return count == null ? [] : [{ product, count, cartons: per > 1 ? inCartons(count, per) : null }];
    });
  });
  readonly marked = computed(() => this.rows().length);
  readonly available = computed(() => this.rows().filter((row) => row.count > 0).length);
  readonly soldOut = computed(() => this.marked() - this.available());
  readonly groups = computed(() => {
    const byId = new Map(this.rows().map((row) => [row.product.id, row]));
    return productPickerFamilySections(this.rows().map((row) => row.product), this.families(), this.categories(),
      { query: this.query(), category: null, limit: Number.MAX_SAFE_INTEGER })
      .flatMap((section) => section.groups)
      .map((group) => ({ key: group.key, name: group.name, rows: group.products.map((product) => byId.get(product.id)!) }));
  });
}
