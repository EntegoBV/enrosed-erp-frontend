import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthImage } from '../../core/api/auth-image';
import { CatalogApi } from '../../core/api/catalog-api';
import { messageOf } from '../../core/api/errors';
import { Product, ProductFamily } from '../../core/api/models';
import { productPickerGroupOpen, productPickerVariantLabel } from '../../shared/product-picker-family-groups';
import { catalogueFamilies } from './catalog-studio';
import {
  catalogSearchMatch, catalogSearchText, catalogSearchWords, deselectProductIds, selectProductIds,
} from './catalog-product-selection-state';

@Component({
  selector: 'app-export-product-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, FormsModule],
  template: `
    <div class="export-picker">
      @if (loadingProducts()) {
        <p class="export-note" role="status">Producten laden…</p>
      } @else if (productsError(); as error) {
        <p class="export-error" role="alert">{{ error }}
          <button class="linklike" type="button" (click)="loadProducts()">Opnieuw proberen</button>
        </p>
      } @else {
        <label class="sr-only" for="photo-export-search">Producten zoeken</label>
        <input id="photo-export-search" class="input" type="search" placeholder="Zoek hoofdproduct, kleur, maat, SKU of barcode…"
               [ngModel]="query()" (ngModelChange)="query.set($event)" />
        <div class="export-picker__status">
          <b aria-live="polite">{{ selected().size }} gekozen</b>
          <label><input type="checkbox" [checked]="selectedOnly()" (change)="selectedOnly.set(!selectedOnly())" /> Toon alleen selectie</label>
        </div>
        <div class="export-picker__bulk">
          <button class="linklike" type="button" [disabled]="!canSelectVisible()" (click)="selectVisible()">Alle zichtbare kiezen</button>
          <button class="linklike" type="button" [disabled]="!selected().size" (click)="selected.set(emptySelection)">Selectie wissen</button>
        </div>
        <div class="export-picker__rows" role="group" [attr.aria-label]="groupLabel()">
          @for (group of visibleGroups(); track group.family.key) {
            @if (group.family.products[0].familyId == null) {
              @let product = group.family.products[0];
              <label class="export-picker__row export-picker__row--single">
                <input type="checkbox" [checked]="selected().has(product.id!)" (change)="toggleVariants([product])" />
                @if (product.colourHex) { <i class="export-swatch" [style.background-color]="product.colourHex" aria-hidden="true"></i> }
                <span><b>{{ product.name }}</b><small>{{ singleDetails(product) }}</small></span>
              </label>
            } @else {
              <div class="export-family">
                <div class="export-family__head">
                  <label class="export-family__select">
                    <input type="checkbox" [checked]="group.selectedCount === group.family.products.length"
                           [indeterminate]="group.selectedCount > 0 && group.selectedCount < group.family.products.length"
                           [attr.aria-label]="'Alle varianten van ' + group.family.name + ' kiezen'"
                           (change)="toggleVariants(group.family.products)" />
                  </label>
                  <button class="export-family__open" type="button" [attr.aria-expanded]="groupOpen(group.family.key)"
                          [attr.aria-controls]="groupOpen(group.family.key) ? 'export-' + group.family.key : null"
                          (click)="toggleGroupOpen(group.family.key)">
                    @if (group.family.photo; as photo) {
                      <img [appAuthSrc]="photo.smallUrl || photo.url" appAuthLazy alt="" />
                    }
                    <span><b>{{ group.family.name }}</b><small>{{ group.selectedCount }} van {{ group.family.products.length }} gekozen</small></span>
                    <i aria-hidden="true">⌄</i>
                  </button>
                </div>
                @if (groupOpen(group.family.key)) {
                  <div class="export-family__variants" [id]="'export-' + group.family.key">
                    @for (variant of group.visible; track variant.product.id) {
                      <label class="export-picker__row">
                        <input type="checkbox" [checked]="selected().has(variant.product.id!)" (change)="toggleVariants([variant.product])" />
                        @if (variant.product.colourHex) { <i class="export-swatch" [style.background-color]="variant.product.colourHex" aria-hidden="true"></i> }
                        <span><b>{{ variantLabel(variant.product) }}</b>
                          <small>{{ variant.product.sku || 'Zonder SKU' }}@if (!variant.product.active) { · Inactief }</small>
                        </span>
                      </label>
                    }
                  </div>
                }
              </div>
            }
          } @empty {
            <p class="export-note">{{ selectedOnly() && !selected().size ? 'Nog geen producten gekozen.' : 'Geen producten gevonden.' }}</p>
          }
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .export-note, .export-error { font-size: 13px; line-height: 1.4; }
    .export-note { color: var(--muted); }
    .export-error { color: var(--danger); }
    .export-picker__bulk { display: flex; flex-wrap: wrap; gap: 5px 16px; }
    .export-picker__bulk button { min-height: 36px; font-size: 12px; }
    .export-picker { margin-top: 12px; }
    .export-picker > input { width: 100%; }
    .export-picker__status { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 4px 0; font-size: 12px; }
    .export-picker__status label, .export-picker__row { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; }
    .export-picker input[type=checkbox] { flex: none; width: 16px; height: 16px; accent-color: var(--rose); }
    .export-picker__rows { max-height: min(230px, 30dvh); overflow-y: auto; border: 1px solid var(--line); border-radius: 9px; }
    .export-picker__rows > * + *, .export-family__variants { border-top: 1px solid var(--line); }
    .export-family__head { display: flex; align-items: stretch; background: var(--surface-2); }
    .export-family__select { display: grid; flex: none; width: 44px; place-items: center; cursor: pointer; }
    .export-family__open { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 48px; padding: 5px 10px 5px 0;
      border: 0; background: transparent; color: var(--ink); text-align: left; cursor: pointer; }
    .export-family__open img { flex: none; width: 36px; height: 36px; object-fit: contain; border-radius: 5px; background: white; }
    .export-family__open span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .export-family__open b, .export-family__open small { display: block; }
    .export-family__open b { font-size: 13px; }
    .export-family__open small { color: var(--muted); font-size: 12px; }
    .export-family__open i { color: var(--muted); font: 18px/1 sans-serif; }
    .export-family__open[aria-expanded=true] i { transform: rotate(180deg); }
    .export-picker__row { gap: 8px; padding: 5px 10px 5px 30px; }
    .export-picker__row--single { padding-left: 12px; }
    .export-swatch { flex: none; width: 12px; height: 12px; border: 1px solid var(--line); border-radius: 50%; }
    .export-picker__row + .export-picker__row { border-top: 1px solid var(--line); }
    .export-picker__row span { min-width: 0; overflow-wrap: anywhere; }
    .export-picker__row b, .export-picker__row small { display: block; font-size: 13px; }
    .export-picker__row small { color: var(--muted); font-size: 12px; }
    .export-picker__rows .export-note { margin: 10px; }
  `,
})
export class ExportProductPicker implements OnInit {
  private readonly catalog = inject(CatalogApi);
  private readonly destroy = inject(DestroyRef);
  readonly availableProducts = input<Product[] | null>(null);
  readonly availableFamilies = input<ProductFamily[] | null>(null);
  readonly groupLabel = input('Producten voor de export');
  private readonly products = signal<Product[] | null>(null);
  private readonly families = signal<ProductFamily[]>([]);
  private readonly openOverrides = signal(new Map<string, boolean>());
  readonly variantLabel = productPickerVariantLabel;
  readonly loadingProducts = signal(false);
  readonly productsError = signal<string | null>(null);
  readonly query = signal('');
  readonly selectedOnly = signal(false);
  readonly selected = model.required<ReadonlySet<number>>();
  readonly emptySelection: ReadonlySet<number> = new Set();

  private readonly groups = computed(() => {
    const products = (this.products() ?? []).filter(product => product.id != null && !product.demo);
    return catalogueFamilies(products, this.families()).map(family => ({
      family, variants: family.products.map(product => ({ product, search: catalogSearchText(product, family.name) })),
    }));
  });
  readonly visibleGroups = computed(() => {
    const words = catalogSearchWords(this.query());
    const selected = this.selected();
    const selectedOnly = this.selectedOnly();
    return this.groups().flatMap(({ family, variants }) => {
      const visible = variants.filter(({ product, search }) =>
        (!selectedOnly || selected.has(product.id!)) && catalogSearchMatch(search, words));
      const selectedCount = family.products.filter(product => selected.has(product.id!)).length;
      return visible.length ? [{ family, visible, selectedCount }] : [];
    });
  });

  private readonly visibleIds = computed(() => this.visibleGroups().flatMap(group => group.visible.map(row => row.product.id!)));
  readonly canSelectVisible = computed(() => this.visibleIds().some(id => !this.selected().has(id)));

  ngOnInit(): void { void this.loadProducts(); }

  selectVisible(): void {
    this.selected.set(selectProductIds(this.selected(), this.visibleIds()));
  }

  async loadProducts(): Promise<void> {
    if (this.products() || this.loadingProducts()) return;
    this.loadingProducts.set(true);
    this.productsError.set(null);
    try {
      const availableFamilies = this.availableFamilies();
      if (availableFamilies) this.families.set(availableFamilies);
      else {
        // Family IDs already group the products while their display names are loading.
        void this.catalog.productFamilies({ maxAgeMs: 20_000 })
          .then(families => { if (!this.destroy.destroyed) this.families.set(families); })
          .catch(() => undefined);
      }
      const products = this.availableProducts() ?? await this.catalog.products();
      if (!this.destroy.destroyed) this.products.set(products);
    } catch (failure) {
      if (!this.destroy.destroyed) this.productsError.set(messageOf(failure, 'De producten konden niet worden geladen.'));
    } finally {
      if (!this.destroy.destroyed) this.loadingProducts.set(false);
    }
  }

  singleDetails(product: Product): string {
    return [product.colour, product.variantSize, product.sku || 'Zonder SKU', product.active ? null : 'Inactief']
      .filter(Boolean).join(' · ');
  }

  groupOpen(key: string): boolean {
    return productPickerGroupOpen(this.query(), this.openOverrides().get(key) ?? (this.selectedOnly() ? true : undefined));
  }

  toggleGroupOpen(key: string): void {
    this.openOverrides.update(overrides => new Map(overrides).set(key, !this.groupOpen(key)));
  }

  toggleVariants(products: readonly Product[]): void {
    const ids = products.map(product => product.id!);
    const selected = this.selected();
    this.selected.set(ids.every(id => selected.has(id)) ? deselectProductIds(selected, ids) : selectProductIds(selected, ids));
  }
}
