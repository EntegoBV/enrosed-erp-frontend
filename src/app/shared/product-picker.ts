import type { salesStockGuide } from '../core/api/sales-stock-guide';
import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CartonQuantity } from './carton-quantity';
import { FormsModule } from '@angular/forms';
import { AuthImage } from '../core/api/auth-image';
import { ErpLists } from '../core/api/erp-lists';
import { Category, Currency, ExpectedStock, Product, ProductFamily } from '../core/api/models';
import { Sheet } from './ui';
import { CurPipe, NumPipe } from './pipes';
import { orderPickerBatch, orderPickerProducts } from './product-picker-order';
import { cartonQuantityNotice } from './carton-quantity-notice';
import { Icon } from './icon';
import { PickerDetails } from './product-picker-details';
import { PickerStock, cartonBreakdown } from './product-picker-stock';
import { productSalesUnit, unitCount } from '../features/products/product-sales-unit';
import { orderStepOf, orderStepSentence, unitsPerOrderStep } from '../features/products/product-order-step';
import { parseCount } from '../features/products/stock-booking';
import { COLOUR_SWATCHES, STANDARD_COLOURS } from '../core/api/geo';
import {
  ProductPickerCategoryKey,
  filterProductPicker,
  productPickerCategories,
  productPickerCategoryName,
  productPickerColours,
} from './product-picker-filters';
import {
  ProductPickerFamilyGroup,
  productPickerGroupOpen,
  productPickerFamilySelectionState,
  productPickerFamilySections,
  productPickerGroupSummary,
  productPickerVariantLabel,
  toggleProductPickerFamilySelection,
} from './product-picker-family-groups';
import { salesPhotoUrl } from './sales-photo';
import { PickerPriceHold } from './picker-price-hold';
import { IncomingPill } from './incoming-pill';
import { brusselsToday, incomingOf, incomingSum, type Incoming } from './product-incoming';
import { Segmented, type SegmentOption } from './segmented';
import { DesktopViewport } from '../core/platform/desktop-viewport';
import { QUANTITY_UNITS, SalesQuantityEntry, cartonUnits, inCartons } from './sales-quantity-entry';

/**
 * Picking a product with a search field instead of a dropdown.
 *
 * A dropdown of dozens of articles is unworkable on a phone: you scroll a
 * list you cannot search and the names get clipped. Here you type a few
 * letters, a SKU or a barcode and see the photo, the carton content and
 * the stock right away.
 *
 * The quantity is entered in pieces and rounded up to a full carton at
 * once, with the correction visible under the field — no surprise
 * afterwards.
 */
/** Everything the quick-create form measures; the parent builds the product. */
export interface ProductDraft {
  name: string;
  lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  cartonLengthCm: number | null; cartonWidthCm: number | null; cartonHeightCm: number | null;
  piecesPerCarton: number;
  weightKg: number | null;
  exwPrice: number;
  exwCurrency: string;
}

type ProductPickerFamilyLanes = readonly [
  readonly ProductPickerFamilyGroup[],
  readonly ProductPickerFamilyGroup[],
];

/** Two independent, contiguous columns; mobile naturally keeps source order. */
function productPickerFamilyLanes(groups: readonly ProductPickerFamilyGroup[]): ProductPickerFamilyLanes {
  const splitAt = Math.ceil(groups.length / 2);
  return [groups.slice(0, splitAt), groups.slice(splitAt)];
}

/** The list the picker opened on last, where there is temporary stock; that stock when nothing is remembered. */
const SCOPE_KEY = 'enrosed.sales.pickerScope';

function storedScope(): 'temporary' | 'all' {
  try { return localStorage.getItem(SCOPE_KEY) === 'all' ? 'all' : 'temporary'; } catch { return 'temporary'; }
}

@Component({
  selector: 'app-product-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, AuthImage, Sheet, CurPipe, NumPipe, PickerPriceHold, IncomingPill, Segmented, Icon, PickerStock, PickerDetails],
  template: `
    <app-sheet class="studio-product-dialog" [class.studio-order-dialog]="groupByFamily()" [title]="heading()" [wide]="groupByFamily()" [variant]="variant()" (closed)="cancelled.emit()">
      <div body>
        @if (!createMode()) {
        <div class="search-bar studio-picker-search" [class.sales-entry-bar]="salesStep()">
          <input
            class="input"
            type="search"
            inputmode="search"
            aria-label="Zoek producten"
            autocomplete="off"
            [placeholder]="salesStep() ? 'Nog een product zoeken…' : 'Zoek op naam, kleur, maat, leverancier, SKU of barcode…'"
            [ngModel]="query()"
            (ngModelChange)="searchAgain($event)"
          />
          @if (salesStep() && cartonEntry()) {
            <app-segmented label="Aantal invoeren in" [variant]="desktop.active() ? 'desk' : 'ios'" [options]="quantityUnits"
                           [value]="quantityEntry.unit()" (changed)="setQuantityEntry($event)" />
          }
        </div>
        @if (guide()?.failed()) {
          <p role="alert" class="picker-failure">Tijdelijke voorraad niet geladen. Je ziet de werkelijke voorraad.
            <button type="button" class="btn btn--sm" (click)="guide()?.refresh()">Opnieuw laden</button>
          </p>
        }
        @else if (stockChoice() && !chosen() && !quantityStep()) {
          <!-- The temporary stock is the short list people sell from: it opens first, with its colours already in view. -->
          <app-segmented class="picker-scope" label="Welke producten" [variant]="desktop.active() ? 'desk' : 'ios'" [options]="scopeOptions()" [value]="scope()" (changed)="setScope($event)" />
        }
        @if (warehouseFailed()) {
          <p role="alert" class="picker-failure">Werkelijke voorraad niet vernieuwd. Je ziet de laatst bekende aantallen.
            <button type="button" class="btn btn--sm" (click)="refreshWarehouse()">Opnieuw laden</button>
          </p>
        }
        <!-- What is coming could not be read: said once, here, so an empty colour is not taken for "nothing is coming". -->
        @if (stockAware() && incomingState() !== 'ready') {
          <button class="picker-coming-failed" type="button" [disabled]="incomingState() === 'loading'" (click)="incomingRetry.emit()">
            {{ incomingState() === 'loading' ? 'Onderweg laden…' : 'Onderweg niet geladen · opnieuw' }}
          </button>
        }
        @if (!chosen() && !quantityStep() && (categoryOptions().length || !groupByFamily())) {
          <div class="picker-filters" [class.studio-picker-filters]="groupByFamily()" aria-label="Producten filteren">
            <div class="picker-filter">
              <span class="picker-filter__label">Categorie</span>
              <div class="picker-chips" role="group" aria-label="Filter op categorie">
                <button class="picker-chip" type="button"
                        [class.picker-chip--active]="categoryFilter() === null"
                        [attr.aria-pressed]="categoryFilter() === null"
                        (click)="setCategoryFilter(null)">
                  Alle <small>{{ inScope().length }}</small>
                </button>
                @for (category of categoryOptions(); track category.key) {
                  <button class="picker-chip" type="button"
                          [class.picker-chip--active]="categoryFilter() === category.key"
                          [attr.aria-pressed]="categoryFilter() === category.key"
                          (click)="setCategoryFilter(category.key)">
                    {{ category.name }} <small>{{ category.count }}</small>
                  </button>
                }
              </div>
            </div>

            @if (!groupByFamily()) {
            <div class="picker-filter">
              <span class="picker-filter__label">Kleur</span>
              <div class="picker-chips" role="group" aria-label="Filter op kleur">
                <button class="picker-chip" type="button"
                        [class.picker-chip--active]="colourFilter() === null"
                        [attr.aria-pressed]="colourFilter() === null"
                        (click)="colourFilter.set(null)">
                  Alle kleuren
                </button>
                @for (colour of colourOptions(); track colour.key) {
                  <button class="picker-chip picker-chip--colour" type="button"
                          [class.picker-chip--active]="colourFilter() === colour.key"
                          [attr.aria-pressed]="colourFilter() === colour.key"
                          (click)="colourFilter.set(colour.key)">
                    <i class="picker-colour-dot" [class.picker-colour-dot--empty]="!colour.hex"
                       [style.background]="colour.hex || 'var(--surface-2)'" aria-hidden="true"></i>
                    {{ colour.name }} <small>{{ colour.count }}</small>
                  </button>
                }
              </div>
            </div>
            }
          </div>
        }
        }

        @if (createMode()) {
          <!-- Measure the article in your hand and go: everything the
               calculation needs, nothing it does not. Optional fields can
               stay empty and be completed later on the product. -->
          <div class="field">
            <label class="req" for="qc-name">Naam</label>
            <input class="input" id="qc-name" [ngModel]="draftName()"
                   (ngModelChange)="draftName.set($event)" />
          </div>
          <div class="field">
            <label for="qc-size">Afmeting product (B × D × H cm) <span class="opt"></span></label>
            <div class="dims-row" id="qc-size">
              <input class="input num right" type="number" min="0" placeholder="B"
                     [ngModel]="draftL()" (ngModelChange)="draftL.set($event)" />
              <input class="input num right" type="number" min="0" placeholder="D"
                     [ngModel]="draftW()" (ngModelChange)="draftW.set($event)" />
              <input class="input num right" type="number" min="0" placeholder="H"
                     [ngModel]="draftH()" (ngModelChange)="draftH.set($event)" />
            </div>
          </div>
          <div class="field">
            <label for="qc-carton">Omdoos (B × D × H cm) <span class="opt"></span></label>
            <div class="dims-row" id="qc-carton">
              <input class="input num right" type="number" min="0" placeholder="B"
                     [ngModel]="draftCL()" (ngModelChange)="draftCL.set($event)" />
              <input class="input num right" type="number" min="0" placeholder="D"
                     [ngModel]="draftCW()" (ngModelChange)="draftCW.set($event)" />
              <input class="input num right" type="number" min="0" placeholder="H"
                     [ngModel]="draftCH()" (ngModelChange)="draftCH.set($event)" />
            </div>
            <span class="hint">De omdoos bepaalt het volume in de container.</span>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="req" for="qc-per">Stuks per doos</label>
              <input class="input num right" id="qc-per" type="number" min="1"
                     [ngModel]="draftPer()" (ngModelChange)="draftPer.set($event)" />
            </div>
            <div class="field">
              <label for="qc-weight">Gewicht/doos kg <span class="opt"></span></label>
              <input class="input num right" id="qc-weight" type="number" min="0" step="0.1"
                     [ngModel]="draftWeight()" (ngModelChange)="draftWeight.set($event)" />
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="req" for="qc-exw">EXW-prijs per stuk</label>
              <input class="input num right" id="qc-exw" type="number" min="0" step="0.01"
                     [ngModel]="draftExw()" (ngModelChange)="draftExw.set($event)" />
            </div>
            <div class="field">
              <label for="qc-cur">Munt</label>
              <select class="select" id="qc-cur" [ngModel]="draftCurrency()"
                      (ngModelChange)="draftCurrency.set($event)">
                <option value="USD">USD</option>
                <option value="CNY">CNY</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
          </div>
        } @else if (chosen(); as product) {
          <div class="picker-chosen">
            <div class="row">
              @if (salesPhotoUrl(product); as photo) {
                <img class="thumb" appAuthThumbnail [appAuthSrc]="photo" [alt]="product.name" />
              } @else {
                <div class="thumb thumb--placeholder">◈</div>
              }
              <div class="grow">
                <div class="strong">{{ product.describedAs }}</div>
                <div class="small muted">
                  <span class="row wrap" style="gap:5px">
                    <span>
                      {{ categoryName(product) }} · {{ product.sku }}
                      · {{ product.carton.piecesPerCarton }} {{ salesUnit(product).plural }} per doos
                      @if (supplierName(product)) { · {{ supplierName(product) }} }
                    </span>
                    @if (stockAware()) {
                      <span>·</span>
                      <span class="stock-dot" [class]="'stock-dot--' + stockLevel(product)"></span>
                      <span>{{ stockLabel(product) }}</span>
                    }
                  </span>
                </div>
              </div>
              <button class="btn btn--sm" type="button" (click)="clear()">Wijzig</button>
            </div>

            @if (!selectionOnly()) {
            <div class="field mt-12">
              <label class="req" for="pick-qty">Aantal {{ salesUnit(product).plural }}</label>
              <div class="studio-qty">
                <button type="button" aria-label="Verlaag aantal" [disabled]="carton.value() <= defaultQuantity(product)"
                        (click)="stepChosenQuantity(product, -1)">−</button>
                <input class="input num right" id="pick-qty" type="text" inputmode="numeric" autocomplete="off"
                       [ngModel]="countText(product, carton.value())" (ngModelChange)="carton.set(typedCount(product, $event))" />
                <button type="button" aria-label="Verhoog aantal" (click)="stepChosenQuantity(product, 1)">+</button>
              </div>
              @if (carton.pending(); as note) {
                @if (enforceCartons()) {
                  <span class="hint warn-text">
                    Wordt zo <b>{{ note.to | num }}</b> —
                    @if (sellsPerCarton(product)) { er gaan er {{ product.carton.piecesPerCarton }} in een doos. }
                    @else { {{ orderStepText(product) }}. }
                  </span>
                } @else if (cartonNotice(carton.value(), product); as cartonNote) {
                  <span class="hint carton-quantity-note" role="status">{{ cartonNote }}</span>
                }
              } @else if (carton.applied(); as note) {
                <span class="hint warn-text">
                  Bijgesteld van {{ note.from | num }} naar <b>{{ note.to | num }}</b>.
                </span>
              } @else if (sellsPerCarton(product)) {
                <span class="hint">{{ cartons() | num }} volle doos(en).</span>
              } @else {
                <span class="hint">{{ orderStepText(product) }}.</span>
              }
            </div>

            <!-- Stock only matters when selling from it; a purchase is
                 what fills it, so there the warnings would be nonsense. -->
            @if (!stockAware()) {
            } @else if (!confirmed(product)) {
              <div class="alert alert--warn mt-8">
                <span class="alert__icon">?</span>
                <div>
                  <b>Voorraad nog niet bevestigd.</b>
                  Controleer de levertermijn voordat je deze regel aan de klant toezegt.
                </div>
              </div>
            } @else if (!hasEnoughStock()) {
              <div class="alert alert--warn mt-8">
                <span class="alert__icon">!</span>
                <div>
                  <b>Onvoldoende voorraad.</b>
                  Beschikbaar {{ stock(product) | num }} van de {{ carton.value() | num }} {{ salesUnit(product).plural }}.
                  Controleer de levertermijn voordat je deze toezegt.
                </div>
              </div>
            }
            }
          </div>
        } @else if (quantityStep()) {
          <!-- Several products at once: every chosen product gets its
               number here, then the whole batch lands on the order. -->
          @if (cartonEntry() && !salesStep()) {
            <app-segmented class="picker-entry" label="Aantal invoeren in" [variant]="desktop.active() ? 'desk' : 'ios'" [options]="quantityUnits" [value]="quantityEntry.unit()" (changed)="setQuantityEntry($event)" />
          }
          @if (groupByFamily()) {
          <div class="picker-grouped picker-grouped--batch" [class.sales-batch]="salesStep()">
            @for (section of batchFamilySections(); track section.key) {
              <section class="picker-category" [attr.aria-labelledby]="'picker-batch-' + section.key">
                <header class="picker-category__head">
                  <strong [id]="'picker-batch-' + section.key">{{ section.name }}</strong>
                  <span>{{ section.productCount }} product{{ section.productCount === 1 ? '' : 'en' }}</span>
                </header>
                @for (group of section.groups; track group.key) {
                  <section class="picker-family picker-family--batch">
                    @if (!salesStep()) {
                      <header class="picker-family__batch-head">
                        <strong>{{ group.name }}</strong>
                        <span>{{ selectedCount(group) }} gekozen</span>
                      </header>
                    }
                    @for (product of group.products; track product.id) {
                      @if (batchEntry(product.id); as entry) {
                      <div class="picker-batch__row picker-batch__row--nested">
                        @if (salesStep()) {
                          <button type="button" class="sales-item" aria-haspopup="dialog"
                                  [attr.aria-label]="detailsLabel(product, group.name)" (click)="inspect(product, group.name)">
                            @if (salesPhotoUrl(product); as photo) {
                              <img class="thumb" appAuthThumbnail [appAuthSrc]="photo" alt="" />
                            } @else {
                              <span class="thumb thumb--placeholder"><app-icon name="image" [size]="22" /></span>
                            }
                            <span class="sales-copy">
                              <strong>{{ group.name }} <app-icon name="chevron-right" [size]="14" /></strong>
                              @if (variantLabel(product) !== group.name || product.sku) {
                                <span class="sales-variant">
                                  @if (variantLabel(product) !== group.name) {
                                    <b>@if (product.colour) { <i class="picker-colour-dot" [style.background]="variantColourHex(product) || 'var(--surface-2)'"></i> }{{ variantLabel(product) }}</b>
                                  }
                                  @if (product.sku) { <span>{{ product.sku }}</span> }
                                </span>
                              }
                              <span class="sales-price">
                                @if (showPrice()) {
                                  <b [attr.title]="priceMark(product)">@if (priceMark(product)) { <span class="picker-price__mark">K</span> } {{ price(product) | cur: priceCurrency(product) }} / {{ salesUnit(product).singular }}</b>
                                }
                                @if (product.carton.piecesPerCarton; as per) { <span>{{ per | num }} per omdoos</span> }
                              </span>
                            </span>
                          </button>
                          <app-picker-stock [product]="product" [count]="confirmed(product) ? stock(product) : null"
                            [temporary]="temporary(product) != null" [loading]="stockLoading()" [requested]="entry.quantity"
                            [cartons]="byCarton()" [incoming]="comingShort(entry)" />
                        } @else {
                        @if (salesPhotoUrl(entry.product); as photo) {
                          <img class="thumb thumb--variant" appAuthThumbnail [appAuthSrc]="photo" [alt]="entry.product.name" />
                        } @else {
                          <div class="thumb thumb--variant thumb--placeholder">◈</div>
                        }
                        <div class="picker-batch__body">
                          <div class="strong picker-variant-name">
                            @if (entry.product.colour) {
                              <i class="picker-colour-dot"
                                 [class.picker-colour-dot--empty]="!variantColourHex(entry.product)"
                                 [style.background]="variantColourHex(entry.product) || 'var(--surface-2)'"
                                 aria-hidden="true"></i>
                            }
                            {{ variantLabel(entry.product) }}
                          </div>
                          <div class="small muted">
                            {{ entry.product.sku }} · {{ entry.product.carton.piecesPerCarton }}/doos
                            @if (byCarton()) { · {{ entry.quantity | num }} {{ salesUnit(entry.product).plural }} }
                            @else if (entry.quantity > 0 && (entry.product.carton.piecesPerCarton ?? 0) > 0) {
                              · {{ entry.quantity / (entry.product.carton.piecesPerCarton ?? 1) | num: 1 }} doos(en)
                            }
                          </div>

                          @if (showPrice()) {
                            <div class="small studio-picker-price">{{ price(entry.product) | cur: priceCurrency(entry.product) }} / {{ salesUnit(entry.product).singular }}</div>
                          }
                          @if (cartonNotice(entry.quantity, entry.product); as cartonNote) {
                            <div class="carton-quantity-note" role="status">{{ cartonNote }}</div>
                          }
                        </div>
                        }
                        <div class="picker-count">
                        <div class="studio-qty studio-qty--batch">
                          <button type="button" [attr.aria-label]="'Verlaag aantal ' + entry.product.name"
                                  [disabled]="entry.quantity <= startQuantity(entry.product)"
                                  (click)="stepBatchQuantity(entry, -1)">−</button>
                          <input class="input num right picker-batch__qty" type="text" inputmode="numeric" autocomplete="off"
                                 [attr.aria-label]="'Aantal ' + (byCarton() ? 'omdozen' : salesUnit(entry.product).plural) + ' ' + variantLabel(entry.product) + ' van ' + group.name"
                                 [ngModel]="countText(entry.product, entryQuantity(entry))" (ngModelChange)="typeBatchQuantity(entry, $event)" />
                          <button type="button" [attr.aria-label]="'Verhoog aantal ' + entry.product.name"
                                  (click)="stepBatchQuantity(entry, 1)">+</button>
                        </div>
                        @if (salesStep()) {
                          <span class="sales-equivalent">{{ quantityEquivalent(entry) }}</span>
                        }
                        </div>
                        <button class="picker-batch__remove" type="button"
                                [attr.aria-label]="variantLabel(entry.product) + ' van ' + group.name + ' weglaten'"
                                (click)="toggle(entry.product)">
                          @if (salesStep()) { <app-icon name="trash" [size]="18" /> } @else { × }
                        </button>
                        @if (salesStep() && cartonNotice(entry.quantity, product); as note) {
                          <div class="carton-quantity-note" role="status">{{ note }}</div>
                        }
                      </div>
                      }
                    }
                  </section>
                }
              </section>
            }
          </div>
          } @else {
          <div class="picker-batch">
            @for (entry of batch(); track entry.product.id) {
              <div class="picker-batch__row">
                @if (salesPhotoUrl(entry.product); as photo) {
                  <img class="thumb" appAuthThumbnail [appAuthSrc]="photo" [alt]="entry.product.name" />
                } @else {
                  <div class="thumb thumb--placeholder">◈</div>
                }
                <div class="picker-batch__body">
                  <div class="strong">{{ entry.product.name }}</div>
                  <div class="small muted">
                    {{ categoryName(entry.product) }} · {{ entry.product.sku }}@if (entry.product.colour) { · {{ entry.product.colour }}}
                    · {{ entry.product.carton.piecesPerCarton }}/doos
                    @if (entry.quantity > 0 && (entry.product.carton.piecesPerCarton ?? 0) > 0) {
                      · {{ entry.quantity / (entry.product.carton.piecesPerCarton ?? 1) | num: 1 }} doos(en)
                    }
                  </div>
                  @if (cartonNotice(entry.quantity, entry.product); as cartonNote) {
                    <div class="carton-quantity-note" role="status">{{ cartonNote }}</div>
                  }
                </div>
                <div class="studio-qty studio-qty--batch">
                  <button type="button" [attr.aria-label]="'Verlaag aantal ' + entry.product.name"
                          [disabled]="entry.quantity <= startQuantity(entry.product)"
                          (click)="stepBatchQuantity(entry, -1)">−</button>
                  <input class="input num right picker-batch__qty" type="text" inputmode="numeric" autocomplete="off"
                       [attr.aria-label]="'Aantal ' + (byCarton() ? 'omdozen' : salesUnit(entry.product).plural) + ' ' + entry.product.name"
                       [ngModel]="countText(entry.product, entryQuantity(entry))" (ngModelChange)="typeBatchQuantity(entry, $event)" />
                  <button type="button" [attr.aria-label]="'Verhoog aantal ' + entry.product.name"
                          (click)="stepBatchQuantity(entry, 1)">+</button>
                </div>
                <button class="picker-batch__remove" type="button" [attr.aria-label]="entry.product.name + ' weglaten'"
                        (click)="toggle(entry.product)">×</button>
              </div>
            }
          </div>
          }
          @if (!salesStep() || !byCarton()) { <span class="hint" [class.sales-hint]="salesStep()">{{ batchHint() }}</span> }
        } @else {
          @if (groupByFamily()) {
          <div class="picker-grouped">
            @for (section of familySections(); track section.key) {
              <section class="picker-category" [attr.aria-labelledby]="'picker-category-' + section.key">
                <header class="picker-category__head">
                  <strong [id]="'picker-category-' + section.key">{{ section.name }}</strong>
                  <span>{{ section.groups.length }} reeks{{ section.groups.length === 1 ? '' : 'en' }} · {{ section.productCount }} product{{ section.productCount === 1 ? '' : 'en' }}</span>
                </header>
                <div class="picker-family-layout">
                @for (lane of section.lanes; track $index) {
                  @if (lane.length) {
                  <div class="picker-family-lane">
                  @for (group of lane; track group.key) {
                  <section class="picker-family" [class.picker-family--open]="isGroupOpen(group)">
                    <header class="picker-family__head">
                      <button class="picker-family__toggle" type="button"
                              [attr.aria-expanded]="isGroupOpen(group)"
                              [attr.aria-controls]="'picker-family-' + group.key"
                              (click)="toggleGroupOpen(group)">
                        @if (group.photo) {
                          <img class="thumb picker-family__photo" appAuthThumbnail [appAuthSrc]="group.photo" [alt]="group.name" />
                        } @else {
                          <span class="thumb picker-family__photo thumb--placeholder" aria-hidden="true">◈</span>
                        }
                        <span class="picker-family__copy">
                          <strong>{{ group.name }}</strong>
                          @if (groupSupplier(group); as supplier) {
                            <span class="picker-family__supplier">{{ supplier }}</span>
                          }
                          <span class="picker-family__summary">
                            {{ groupSummary(group) }}
                            @if (group.colours.length) {
                              <span class="picker-family__dots" aria-hidden="true">
                                @for (colour of group.colours.slice(0, 8); track colour.name) {
                                  <i [class.picker-colour-dot--empty]="!colour.hex"
                                     [style.background]="colour.hex || 'var(--surface-2)'"></i>
                                }
                                @if (group.colours.length > 8) { <small>+{{ group.colours.length - 8 }}</small> }
                              </span>
                            }
                          </span>
                          <!-- A folded series says what is coming for its colours that are empty or tight. -->
                          @if (groupComing(group); as inc) {
                            <span class="picker-coming"><app-incoming-pill variant="inline" [value]="inc" /></span>
                          }
                        </span>
                        <svg class="picker-family__chevron" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                          <path d="m6.5 8 3.5 3.5L13.5 8" fill="none" stroke="currentColor"
                                stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                      </button>
                      @if (mode() === 'multi') {
                        <button class="picker-family__select" type="button"
                                [class.picker-family__select--partial]="groupSelectionState(group) === 'partial'"
                                [class.picker-family__select--all]="groupSelectionState(group) === 'all'"
                                [attr.aria-pressed]="groupSelectionState(group) === 'partial'
                                  ? 'mixed' : groupSelectionState(group) === 'all'"
                                [attr.aria-label]="groupSelectionLabel(group)"
                                (click)="toggleGroupSelection(group)">
                          <span aria-hidden="true">{{ groupSelectionState(group) === 'all' ? '✓' : groupSelectionState(group) === 'partial' ? '−' : '+' }}</span>
                        </button>
                      }
                    </header>
                    @if (isGroupOpen(group)) {
                      <div class="picker-family__variants" [id]="'picker-family-' + group.key"
                           role="group" [attr.aria-label]="'Varianten van ' + group.name">
                        @for (product of group.products; track product.id) {
                          <div class="picker-choice" [class.sales-choice]="salesPicker()">
                          @if (salesPicker()) {
                            <button class="sales-inspect" type="button" aria-haspopup="dialog" [attr.aria-label]="detailsLabel(product, group.name)"
                                    title="Productdetails bekijken" (click)="inspect(product, group.name)">
                              @if (salesPhotoUrl(product); as photo) {
                                <img class="thumb thumb--variant" appAuthThumbnail [appAuthSrc]="photo" alt="" />
                              } @else {
                                <span class="thumb thumb--variant thumb--placeholder"><app-icon name="image" [size]="18" /></span>
                              }
                              <app-icon name="expand" [size]="12" />
                            </button>
                          }
                          <button class="picker-item picker-item--nested" type="button"
                                  [class.picker-item--selected]="isSelected(product)"
                                  [attr.aria-pressed]="mode() === 'multi' ? isSelected(product) : null"
                                  [appPickerPriceHold]="showPrice() && !!priceMark(product)" (priceHeld)="holdPrice(product)"
                                  (click)="mode() === 'multi' ? toggle(product) : choose(product)">
                            @if (mode() === 'multi') {
                              <span class="picker-item__check" aria-hidden="true">{{ isSelected(product) ? '✓' : '' }}</span>
                            }
                            @if (!salesPicker()) {
                              @if (salesPhotoUrl(product); as photo) {
                                <img class="thumb thumb--variant" appAuthThumbnail [appAuthSrc]="photo" [alt]="product.name" />
                              } @else {
                                <span class="thumb thumb--variant thumb--placeholder" aria-hidden="true">◈</span>
                              }
                            }
                            <span class="picker-item__body">
                              <span class="picker-item__title picker-variant-name">
                                @if (product.colour) {
                                  <i class="picker-colour-dot"
                                     [class.picker-colour-dot--empty]="!variantColourHex(product)"
                                     [style.background]="variantColourHex(product) || 'var(--surface-2)'"
                                     aria-hidden="true"></i>
                                }
                                {{ variantLabel(product) }}
                              </span>
                              <span class="picker-item__meta">
                                {{ product.sku }} · {{ product.carton.piecesPerCarton }}/doos
                              </span>
                              @if (stockAware()) {
                                <span class="picker-item__meta row wrap" style="gap:3px 5px">
                                  <span class="stock-dot" [class]="'stock-dot--' + stockLevel(product)"></span>
                                  <span [class.picker-temporary]="temporary(product) != null">{{ stockLabel(product) }}</span>
                                  @if (coming(product); as inc) { <app-incoming-pill variant="inline" [value]="inc" /> }
                                </span>
                              }
                            </span>
                            @if (showPrice()) {
                              <span class="picker-item__end">
                                <span class="picker-price" [class.picker-price--held]="heldPrice() === product.id" [class.picker-price--agreed]="!!priceMark(product)">
                                  @if (priceMark(product); as mark) {
                                    <span class="picker-price__mark" aria-hidden="true">K</span>
                                    <span class="picker-price__tip" aria-hidden="true">{{ mark }}</span>
                                    <span class="sr-only">{{ mark }}</span>
                                  }
                                  {{ price(product) | cur: priceCurrency(product) }}
                                </span>
                                <small>per {{ salesUnit(product).singular }}</small>
                              </span>
                            }
                          </button>
                          </div>
                        }
                      </div>
                    }
                  </section>
                  }
                  </div>
                  }
                }
                </div>
              </section>
            } @empty {
              <div class="empty">
                <div class="empty__title">Niets gevonden</div>
                @if (scope() === 'temporary') {
                  <div class="empty__text">Niet bij de tijdelijke voorraad.</div>
                  <button class="btn btn--sm mt-8" type="button" (click)="setScope('all', false)">Zoek in alle producten</button>
                } @else {
                <div class="empty__text">Probeer een deel van de reeksnaam, leverancier, kleur, maat, SKU of barcode.</div>
                }
                @if (allowCreate() && query().trim().length >= 2) {
                  <button class="btn btn--primary mt-8" type="button" (click)="startCreate()">
                    + „{{ query().trim() }}” aanmaken en toevoegen
                  </button>
                }
              </div>
            }
          </div>
          } @else {
          <div class="picker-list">
            @for (product of matches(); track product.id) {
              <button class="picker-item" type="button" [class.picker-item--selected]="isSelected(product)"
                      [attr.aria-pressed]="mode() === 'multi' ? isSelected(product) : null"
                      [appPickerPriceHold]="showPrice() && !!priceMark(product)" (priceHeld)="holdPrice(product)"
                      (click)="mode() === 'multi' ? toggle(product) : choose(product)">
                @if (mode() === 'multi') {
                  <span class="picker-item__check" aria-hidden="true">{{ isSelected(product) ? '✓' : '' }}</span>
                }
                @if (salesPhotoUrl(product); as photo) {
                  <img class="thumb" appAuthThumbnail [appAuthSrc]="photo" [alt]="product.name" />
                } @else {
                  <div class="thumb thumb--placeholder">◈</div>
                }
                <div class="picker-item__body">
                  <div class="picker-item__title">{{ product.name }}</div>
                  <div class="picker-item__category">{{ categoryName(product) }}</div>
                  <div class="picker-item__meta">
                    {{ product.sku }}
                    @if (product.colour) { · {{ product.colour }} }
                    @if (product.variantSize) { · {{ product.variantSize }} }
                    · {{ product.carton.piecesPerCarton }}/doos
                  </div>
                  @if (stockAware()) {
                    <div class="picker-item__meta row" style="gap:5px">
                      <span class="stock-dot" [class]="'stock-dot--' + stockLevel(product)"></span>
                      <span [class.picker-temporary]="temporary(product) != null">{{ stockLabel(product) }}</span>
                    </div>
                  }
                </div>
                @if (showPrice()) {
                  <div class="picker-item__end">
                    <span class="picker-price" [class.picker-price--held]="heldPrice() === product.id" [class.picker-price--agreed]="!!priceMark(product)">
                      @if (priceMark(product); as mark) {
                        <span class="picker-price__mark" aria-hidden="true">K</span>
                        <span class="picker-price__tip" aria-hidden="true">{{ mark }}</span>
                        <span class="sr-only">{{ mark }}</span>
                      }
                      {{ price(product) | cur: priceCurrency(product) }}
                    </span>
                    <small>per {{ salesUnit(product).singular }}</small>
                  </div>
                }
              </button>
            } @empty {
              <div class="empty">
                <div class="empty__title">Niets gevonden</div>
                @if (scope() === 'temporary') {
                  <div class="empty__text">Niet bij de tijdelijke voorraad.</div>
                  <button class="btn btn--sm mt-8" type="button" (click)="setScope('all', false)">Zoek in alle producten</button>
                } @else {
                <div class="empty__text">Probeer een deel van de naam, leverancier, kleur, maat, SKU of barcode.</div>
                }
                @if (allowCreate() && query().trim().length >= 2) {
                  <!-- Straight from the gap to a new product: at a fair the
                       article in your hand often is not in the system yet. -->
                  <button class="btn btn--primary mt-8" type="button"
                          (click)="startCreate()">
                    + „{{ query().trim() }}" aanmaken en toevoegen
                  </button>
                }
              </div>
            }
          </div>
          }
          @if (allowCreate()) {
            <!-- Always reachable, not only when the search comes up empty:
                 you should not have to type to discover it. -->
            <button class="btn btn--block btn--quiet mt-8" type="button"
                    (click)="startCreate()">
              + Nieuw product aanmaken
            </button>
          }
        }
      </div>

      <div foot style="display:contents">
        @if (createMode()) {
          <button class="btn picker-footer-button" type="button" (click)="createMode.set(false)">Terug</button>
          <button class="btn btn--primary picker-footer-button" type="button"
                  [disabled]="!draftName().trim() || draftPer() < 1"
                  (click)="submitCreate()">
            <span class="picker-footer-label--wide">Aanmaken en toevoegen</span>
            <span class="picker-footer-label--compact">Aanmaken</span>
          </button>
        } @else if (mode() === 'multi' && quantityStep()) {
          <button class="btn picker-footer-button" type="button" (click)="quantityStep.set(false)">Terug</button>
          <span class="spacer picker-footer-spacer"></span>
          <button class="btn btn--primary picker-footer-button" type="button"
                  [disabled]="!batchReady()" (click)="confirmBatch()">
            <span class="picker-footer-label--wide">
              {{ batch().length }} product{{ batch().length === 1 ? '' : 'en' }} toevoegen
            </span>
            <span class="picker-footer-label--compact">Toevoegen · {{ batch().length }}</span>
          </button>
        } @else if (mode() === 'multi') {
          <button class="btn picker-footer-button" type="button" (click)="cancelled.emit()">Annuleren</button>
          <span class="spacer picker-footer-spacer"></span>
          <button class="btn btn--primary picker-footer-button" type="button"
                  [disabled]="!selected().size" (click)="toQuantities()">
            <span class="picker-footer-label--wide">
              @if (selected().size) { {{ selected().size }} gekozen · aantallen › } @else { Kies producten }
            </span>
            <span class="picker-footer-label--compact">
              @if (selected().size) { Aantallen · {{ selected().size }} › } @else { Kies producten }
            </span>
          </button>
        } @else {
        <button class="btn" type="button" (click)="cancelled.emit()">Annuleren</button>
        <button
          class="btn btn--primary"
          type="button"
          [disabled]="!chosen() || (!selectionOnly() && carton.value() <= 0)"
          (click)="confirm()"
        >
          {{ selectionOnly() ? 'Product kiezen' : 'Toevoegen' }}
        </button>
        }
      </div>
    </app-sheet>
    @if (inspected(); as view) {
      @let product = view.product;
      @let entry = batchEntry(product.id);
      <app-picker-details [product]="product" [name]="view.name"
        [count]="confirmed(product) ? stock(product) : null" [temporary]="temporary(product) != null" [loading]="stockLoading()"
        [quantity]="entry?.quantity ?? 0" [quantityStep]="quantityStep()" [cartons]="byCarton()"
        [incoming]="entry ? comingShort(entry) : coming(product)" [price]="showPrice() ? price(product) : null"
        [priceMark]="priceMark(product)" [currency]="priceCurrency(product)" (closed)="inspection.set(null)" />
    }
  `,
  styles: `
    .picker-count { display:contents }
    .picker-failure { color:var(--warn); font-size:13px }
    .picker-choice:not(.sales-choice) { display:contents }
    .picker-choice:not(.sales-choice):not(:last-child) .picker-item--nested { border-bottom:1px solid var(--line) }
    .sales-choice { display:flex; align-items:stretch; min-width:0; border-bottom:1px solid var(--line) }
    .sales-choice:last-child { border-bottom:none }
    .sales-choice .picker-item { min-width:0; flex:1; padding-inline-start:8px!important; border:0 }
    .sales-choice .picker-item__body { overflow-wrap:anywhere }
    .sales-choice .picker-item__check { flex:none }
    .sales-inspect { position:relative; flex:none; width:54px; padding:0; display:grid; place-items:center;
      border:0; background:transparent; color:var(--ink-2); cursor:pointer }
    .sales-inspect>app-icon { position:absolute; top:calc(50% + 6px); right:2px; padding:3px; border-radius:50%;
      background:var(--surface); box-shadow:0 1px 5px #0002; display:grid; place-items:center }
    .sales-entry-bar { display:flex; align-items:center; gap:14px }
    .sales-entry-bar .input { min-width:0; flex:1 }
    .sales-entry-bar app-segmented { flex:none; margin:0 }
    .sales-hint { display:block; font-size:12px; line-height:1.45; color:var(--muted); margin:10px 0 0 }
    .sales-batch .picker-category { padding:0; container-type:inline-size }
    .sales-batch .picker-category__head { margin:0; padding:8px 14px }
    .sales-batch .picker-family { margin:0; border:0; border-radius:0; box-shadow:none }
    .sales-batch .picker-family:last-child .picker-batch__row:last-child { border-bottom:0 }
    .sales-batch .picker-batch__row { display:grid; grid-template-columns:minmax(0,1.8fr) minmax(154px,1fr) 146px 36px;
      gap:10px 14px; align-items:center; padding:14px; background:var(--surface) }
    .sales-item { display:flex; align-items:center; gap:13px; font:inherit; text-align:left; color:inherit; background:none;
      padding:0; min-width:0; border:none; cursor:pointer; border-radius:10px }
    .sales-item .thumb { width:64px; height:64px; flex:none; border-radius:11px; object-fit:cover; border:1px solid var(--line) }
    .sales-copy { display:grid; min-width:0; gap:4px; font-size:12px; line-height:1.38; overflow-wrap:anywhere }
    .sales-copy strong { font-size:14.5px; font-weight:680; color:var(--ink); line-height:1.25 }
    .sales-copy strong app-icon { vertical-align:middle; color:var(--rose-dark) }
    .sales-variant,.sales-price { display:flex; align-items:baseline; flex-wrap:wrap; gap:2px 10px; color:var(--muted) }
    .sales-variant b,.sales-price b { font-weight:570; color:var(--ink-2) }
    .sales-price b { font-variant-numeric:tabular-nums }
    .sales-variant .picker-colour-dot { display:inline-block; margin-right:5px; vertical-align:-1px }
    .sales-batch .picker-count { display:grid; min-width:0; gap:5px; justify-items:stretch }
    .sales-batch .studio-qty { width:100%; grid-template-columns:40px minmax(0,1fr) 40px; grid-area:auto }
    .sales-batch .studio-qty button,.sales-batch .studio-qty .input { min-height:40px; height:40px }
    .sales-batch .studio-qty .input { text-align:center; font-variant-numeric:tabular-nums; padding-inline:2px }
    .sales-equivalent { color:var(--muted); text-align:center; font-size:12px; font-variant-numeric:tabular-nums; line-height:1.35 }
    .sales-batch .picker-batch__remove { display:grid; place-items:center; min-width:36px; width:36px; height:40px; grid-area:auto }
    .sales-batch .carton-quantity-note { grid-column:1/-1; margin:0 }
    .sales-item:focus-visible, .sales-inspect:focus-visible, .sales-batch .picker-batch__remove:focus-visible {
      outline:2px solid var(--rose); outline-offset:-2px }
    @media (hover:hover) {
      .sales-item:hover strong { color:var(--rose-dark); text-decoration:underline; text-underline-offset:3px }
      .sales-item:hover .thumb, .sales-inspect:hover .thumb { border-color:var(--rose) }
      .sales-batch .picker-batch__remove:hover { color:var(--danger); background:color-mix(in srgb,var(--danger) 9%,transparent) }
    }
    @container (max-width:620px) {
      .sales-batch .picker-batch__row { grid-template-columns:minmax(0,1fr) 144px; gap:12px 8px; padding:14px 16px }
      .sales-batch .sales-item { grid-area:1/1/2/-1; margin-right:43px; gap:11px }
      .sales-item .thumb { width:54px; height:54px }
      .sales-batch .picker-batch__remove { grid-area:1/2; justify-self:end; width:44px; height:44px }
      .sales-batch app-picker-stock { grid-area:2/1 }
      .sales-batch .picker-count { grid-area:2/2 }
      .sales-batch .studio-qty { grid-template-columns:44px minmax(0,1fr) 44px }
      .sales-batch .studio-qty button,.sales-batch .studio-qty .input { min-height:44px; height:44px }
    }
    @container (max-width:340px) {
      .sales-batch .picker-batch__row { padding:12px 10px; grid-template-columns:minmax(0,1fr) 132px }
      .sales-item .thumb { width:46px; height:46px }
      .sales-copy strong { font-size:14px }
    }
    @media (max-width:679.98px), (hover:none) and (max-width:1023.98px) {
      .sales-entry-bar { flex-wrap:wrap; gap:9px }
      .sales-entry-bar .input { flex:1 0 100% }
      .sales-entry-bar app-segmented { width:100% }
      .sales-batch.picker-grouped { margin:0 -16px }
      .sales-hint { margin-bottom:5px }
      .sales-choice .picker-item { gap:7px; padding-right:10px }
      .sales-inspect { width:48px }
    }
    .dims-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
    .picker-scope, .picker-entry { margin: 10px 0 0; }
    .picker-entry { margin-bottom: 10px; max-width: 260px; }
    .picker-temporary { color: var(--ink); font-weight: 700; font-variant-numeric: tabular-nums; }
    .picker-filters { display: grid; gap: 10px; margin: 12px 0 14px; }
    .picker-filter { min-width: 0; }
    .picker-filter__label { display: block; margin-bottom: 5px; color: var(--muted); font-size: 10px;
      font-weight: 760; letter-spacing: .08em; text-transform: uppercase; }
    .picker-chips { display: flex; gap: 6px; margin: 0 -16px; padding: 0 16px 3px; overflow-x: auto;
      scrollbar-width: none; scroll-snap-type: x proximity; }
    .picker-chips::-webkit-scrollbar { display: none; }
    .picker-chip { min-height: 34px; flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 7px 10px;
      border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2);
      font: inherit; font-size: 11.5px; font-weight: 650; white-space: nowrap; cursor: pointer; scroll-snap-align: start; }
    .picker-chip small { color: var(--muted); font-size: 9.5px; font-weight: 700; }
    .picker-chip--active { border-color: var(--rose); background: var(--rose-soft); color: var(--rose-dark); }
    .picker-chip--active small { color: currentColor; opacity: .72; }
    .picker-colour-dot { width: 11px; height: 11px; flex: none; border: 1px solid rgb(0 0 0 / 16%); border-radius: 50%; }
    .picker-colour-dot--empty { background: linear-gradient(135deg, transparent 44%, var(--muted) 46% 54%, transparent 56%)!important; }
    .picker-grouped { display: grid; gap: 14px; margin: 0 -16px; }
    .picker-family-layout { min-width: 0; display: flex; flex-direction: column; }
    .picker-family-lane { display: contents; }
    .picker-category__head { min-height: 34px; padding: 8px 16px; display: flex; align-items: baseline;
      justify-content: space-between; gap: 10px; background: var(--surface-2); border-block: 1px solid var(--line); }
    .picker-category__head strong { font-size: 10px; font-weight: 780; letter-spacing: .07em; text-transform: uppercase; }
    .picker-category__head span { min-width: 0; overflow: hidden; color: var(--muted); font-size: 10px;
      text-overflow: ellipsis; white-space: nowrap; }
    .picker-family { margin: 0 10px 8px; overflow: hidden; border: 1px solid var(--line); border-radius: 15px;
      align-self: stretch; background: var(--surface); box-shadow: 0 2px 9px rgb(0 0 0 / 3%); }
    .picker-family--open { border-color: var(--rose-line); box-shadow: 0 5px 16px color-mix(in srgb, var(--rose) 8%, transparent); }
    .picker-family__head { display: grid; grid-template-columns: minmax(0,1fr) 44px; align-items: stretch; }
    .picker-family__toggle { min-height: 66px; min-width: 0; padding: 8px 6px 8px 9px; display: grid;
      grid-template-columns: 46px minmax(0,1fr) 24px; align-items: center; gap: 9px; border: 0;
      background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .picker-family__toggle:active { background: var(--surface-2); }
    .picker-family__photo { width: 46px; height: 46px; border-radius: 12px; }
    .picker-family__copy { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .picker-family__copy>strong { display: -webkit-box; overflow: hidden; font-size: 14px; font-weight: 680;
      line-height: 1.15; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .picker-family__supplier { overflow: hidden; color: var(--rose-dark); font-size: 9.5px;
      font-weight: 720; letter-spacing: .035em; text-overflow: ellipsis; white-space: nowrap; }
    .picker-family__summary { min-width: 0; display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 11px; }
    .picker-family__dots { min-width: 0; display: inline-flex; align-items: center; gap: 3px; }
    .picker-family__dots i { width: 9px; height: 9px; flex: none; border: 1px solid rgb(0 0 0 / 14%); border-radius: 50%; }
    .picker-family__dots small { font-size: 9px; }
    .picker-coming { display: block; min-width: 0; font-size: 11px; line-height: 1.35; }
    .picker-coming-failed { display: block; width: 100%; min-height: 44px; margin: -8px 0 4px; padding: 0 2px; border: 0; background: none;
      color: var(--rose-dark); font: inherit; font-size: 12px; font-weight: 650; text-align: left; cursor: pointer; }
    .picker-coming-failed:disabled { color: var(--muted); cursor: default; }
    .picker-family__chevron { color: var(--muted); transition: transform .16s ease; }
    .picker-family--open .picker-family__chevron { transform: rotate(180deg); }
    .picker-family__select { width: 44px; min-height: 44px; display: grid; place-items: center; border: 0;
      border-left: 1px solid var(--line); background: var(--surface-2); color: var(--rose-dark); font: inherit; cursor: pointer; }
    .picker-family__select span { width: 24px; height: 24px; display: grid; place-items: center; border: 1.5px solid var(--line-strong);
      border-radius: 8px; background: var(--surface); font-size: 15px; font-weight: 800; }
    .picker-family__select--partial span { border-color: var(--rose); background: var(--rose-soft); }
    .picker-family__select--all span { border-color: var(--action); background: var(--action); color: #fff; }
    .picker-family__variants { border-top: 1px solid var(--line); background: var(--surface-2); box-shadow: inset 3px 0 var(--line-strong); }
    .picker-item--nested { min-height: 58px; padding-left: 14px!important; background: var(--surface-2); }
    .picker-item--nested:last-child { border-bottom: 0; }
    .thumb--variant { width: 38px; height: 38px; border-radius: 10px; }
    .picker-variant-name { display: flex; align-items: center; gap: 6px; }
    .picker-family__batch-head { min-height: 40px; padding: 8px 11px; display: flex; align-items: center;
      justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--line); }
    .picker-family__batch-head strong { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
    .picker-family__batch-head span { color: var(--muted); font-size: 10px; white-space: nowrap; }
    .picker-batch__row--nested { padding: 9px 10px; background: var(--surface-2); }
    .picker-list { display: flex; flex-direction: column; margin: 0 -16px; }
    .picker-item--selected { background: var(--rose-soft); }
    .picker-item__check { flex: 0 0 auto; width: 22px; height: 22px; display: inline-flex; align-items: center;
      justify-content: center; border: 1.5px solid var(--line-strong); border-radius: 6px; background: var(--surface);
      color: var(--rose-dark); font-size: 13px; font-weight: 800; }
    .picker-item--selected .picker-item__check { border-color: var(--action); background: var(--action); color: #fff; }
    .picker-batch { display: grid; }
    .picker-batch__row { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--line); }
    .picker-batch__body { flex: 1; min-width: 0; }
    .picker-batch__body .strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .picker-batch__body .small { overflow-wrap: anywhere; }
    .carton-quantity-note { display: block; margin-top: 2px; color: var(--muted); font-size: 11px;
      line-height: 1.35; }
    .picker-batch__qty { width: 96px; }
    .picker-batch__remove { width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent;
      color: var(--muted); font-size: 20px; line-height: 1; cursor: pointer; }
    .picker-batch__remove:hover { background: var(--surface-2); color: var(--ink); }
    .picker-footer-label--compact { display: none; }
    .picker-item {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      padding: 10px 16px;
      border: 0;
      border-bottom: 1px solid var(--line);
      background: transparent;
      text-align: left;
      cursor: pointer;
      min-height: 60px;
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      user-select: none;
    }
    .picker-item:active { background: var(--surface-2); }
    .picker-item__body { flex: 1; min-width: 0; }
    .picker-item__title { font-size: 14.5px; font-weight: 620; }
    .picker-item__category { margin: 1px 0; color: var(--rose-dark); font-size: 9.5px; font-weight: 760;
      letter-spacing: .04em; text-transform: uppercase; }
    .picker-item__meta { font-size: 12px; color: var(--muted); }
    .picker-item__end { font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; }
    .picker-item__end small { display: block; color: var(--muted); font-size: 10.5px; font-weight: 500; }
    /* The customer's own price: the quiet K of the sales lines; its note shows on hover (desk) or a long press (phone). */
    .picker-price { position: relative; display: inline-flex; align-items: center; gap: 4px; }
    .picker-price__mark { width: 15px; height: 15px; flex: none; display: inline-grid; place-items: center; border-radius: 5px;
      background: var(--rose-soft); color: var(--rose-dark); font-size: 9px; font-weight: 800; line-height: 1; }
    .picker-price__tip { position: absolute; top: 50%; right: calc(100% + 8px); z-index: 3; padding: 5px 9px; border-radius: 8px;
      background: var(--ink); color: var(--surface); font-size: 11.5px; font-weight: 600; line-height: 1.3; white-space: nowrap;
      transform: translateY(-50%); pointer-events: none; box-shadow: 0 6px 16px rgb(0 0 0 / 16%);
      visibility: hidden; opacity: 0; transition: opacity .12s ease, visibility 0s linear .12s; }
    .picker-price--held .picker-price__tip { visibility: visible; opacity: 1; transition: none; }
    @media (hover: hover) and (pointer: fine) {
      .picker-item__end:hover .picker-price__tip { visibility: visible; opacity: 1;
        transition: opacity .12s ease .25s, visibility 0s linear .25s; }
    }
    /* Stock dot: red empty, orange tight, green ample. Colour alone is not
       enough, so a text always sits next to it. */
    .stock-dot {
      width: 8px; height: 8px; border-radius: 50%;
      display: inline-block; flex: none;
    }
    .stock-dot--none { background: var(--danger); }
    .stock-dot--low { background: var(--warn); }
    .stock-dot--ok { background: var(--ok); }
    .stock-dot--unknown { background: var(--muted); }

    .picker-chosen {
      border: 1px solid var(--line-strong);
      border-radius: var(--r-sm);
      padding: 12px;
      background: var(--surface-2);
    }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .picker-category, .picker-family, .picker-family--batch { min-width: 0; }
      .picker-family { margin: 0 10px 7px; border-radius: 13px; }
      .picker-family__toggle { min-height: 62px; padding: 7px 5px 7px 8px;
        grid-template-columns: 42px minmax(0,1fr) 20px; gap: 8px; }
      .picker-family__photo { width: 42px; height: 42px; border-radius: 11px; }
      .picker-family__copy { gap: 3px; }
      .picker-family__copy>strong { font-size: 13.5px; }
      .picker-family__summary { gap: 5px; font-size: 10.5px; }
      .picker-item--nested { min-height: 56px; gap: 9px; padding: 8px 10px 8px 12px!important; }
      .picker-item--nested .picker-item__meta { font-size: 10.5px; }
      .picker-item--nested .picker-item__end { font-size: 12px; }
      /* Everything is small on the phone (Emre): an agreed price stands out as a pill with its K. */
      .picker-price--agreed { padding: 2px 8px 2px 3px; border-radius: 999px; background: var(--rose-soft); color: var(--rose-dark); }
      .picker-price--agreed .picker-price__mark { width: 17px; height: 17px; background: var(--surface); }
      .picker-batch__row--nested { display: grid; grid-template-columns: 36px minmax(0,1fr) 44px;
        gap: 6px; padding: 8px 9px; }
      .picker-batch__row--nested .thumb--variant { width: 36px; height: 36px; }
      .picker-batch__qty { width: 64px; min-width: 0; padding-inline: 6px; }
      .picker-batch__remove { width: 44px; height: 44px; }
      .picker-footer-button { min-width: 0; padding-inline: 13px; font-size: 13px; }
      .picker-footer-spacer { display: none; }
      .picker-footer-label--wide { display: none; }
      .picker-footer-label--compact { display: inline; }
    }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      .picker-grouped { margin-inline: 0; grid-template-columns: minmax(0, 1fr); align-items: start; }
      .picker-category { min-width: 0; padding: 0 8px 8px; overflow: hidden;
        border: 1px solid var(--line); border-radius: 16px; }
      .picker-category__head { margin-inline: -8px; border-top: 0; }
      .picker-family-layout { gap: 8px; }
      .picker-family { min-width: 0; margin: 0; }
      .picker-grouped--batch { grid-template-columns: 1fr; }
    }
    @media (min-width: 900px) {
      .picker-family-layout { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: start; gap: 8px; }
      .picker-family-lane { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
    }
    @media (pointer: coarse) {
      .picker-chip, .picker-batch__remove { min-width: 44px; min-height: 44px; }
    }
  `,
})
export class ProductPicker implements OnInit, OnDestroy {
  /** 'ios' on the phone (the bottom sheet with the iOS look); the desk keeps the dialog. */
  readonly variant = input<'default' | 'ios'>('default');
  readonly salesPhotoUrl = salesPhotoUrl;
  /** The product's own unit ("Aantal bowls"); the host screen loads the unit names. */
  readonly salesUnit = productSalesUnit;
  readonly heading = input('Product toevoegen');
  readonly products = input.required<Product[]>();
  readonly categories = input<readonly Category[]>([]);
  /** Optional family metadata supplies the shared range name and canonical member order. */
  readonly families = input<readonly ProductFamily[]>([]);
  /** Order editors opt in to the shared category -> range -> variant hierarchy. */
  readonly groupByFamily = input(false);
  /** Settings can reuse the picker without forcing an unrelated quantity step. */
  readonly selectionOnly = input(false);
  readonly showPrice = input(true);
  /** Optional business context shown and searched alongside the catalogue hierarchy. */
  readonly supplierNameOf = input<(product: Product) => string | null>(() => null);
  /** The price to display; the caller decides which one that is. */
  readonly priceOf = input<(product: Product) => number>((product) =>
    product.computedSalesPriceEur);
  /**
   * A quiet "K" before a price that is the customer's own agreed price; the
   * text names the standard price beside it, shown on hover (desk) or a long
   * press (phone), so nobody forgets the customer pays something else (Emre,
   * 2026-11-06). Null: a plain price.
   */
  readonly priceMarkOf = input<(product: Product) => string | null>(() => null);
  /** The row whose price note a long press shows; it fades 2.6 s after the finger lifts. */
  readonly heldPrice = signal<number | null>(null);
  private heldPriceTimer: ReturnType<typeof setTimeout> | null = null;
  /* Whether a finger or button is down: a long press fires while it still is, and its note waits for the lift. */
  private pointerDown = false;
  private readonly trackPointer = (event: Event): void => {
    this.pointerDown = event.type === 'pointerdown';
    if (!this.pointerDown && this.heldPrice() !== null && this.heldPriceTimer === null) this.fadeHeldPrice();
  };
  /** Sales defaults to EUR; purchasing supplies the product's agreed EXW currency. */
  readonly currencyOf = input<(product: Product) => Currency>(() => 'EUR');
  /**
   * Whether quantities snap to full cartons.
   *
   * Sales orders must (half a carton breaks volume, pallets and freight
   * further down). Purchasing only warns: a supplier can perfectly well ship
   * a three-piece sample, and silently inflating an order to a supplier costs
   * real money.
   */
  readonly enforceCartons = input(true);
  /**
   * Selling: the document's lines offer "per stuk" for a product that rounds, so the hint may point there. The
   * sales screens set it from what the server offers on the document; elsewhere it stays false and the hint
   * promises nothing (an exempt document keeps exact pieces, an older server has no choice).
   */
  readonly perPieceOnLine = input(false);

  readonly picked = output<{ product: Product; quantity: number }>();
  /** Multi mode: the whole batch at once, each with its quantity. */
  readonly pickedMany = output<{ product: Product; quantity: number }[]>();
  readonly cancelled = output<void>();
  /** 'single': pick one, type its number. 'multi': tick several, then numbers for all. */
  readonly mode = input<'single' | 'multi'>('single');
  /** Whether stock levels and shortfall warnings are shown - selling from stock cares, buying does not. */
  readonly stockAware = input(true);
  readonly guide = input<ReturnType<typeof salesStockGuide>>();
  temporary(product: Product) {
    return product.id == null ? undefined : this.guide()?.active()[product.id];
  }
  private readonly lists = inject(ErpLists);
  private readonly warehouse = signal<ReadonlyMap<number, Pick<Product, 'stockQuantity' | 'inventoryKnown'>>>(new Map());
  readonly warehouseFailed = signal(false);
  private warehouseRequest = 0;

  /** A long-open draft may predate the latest receipt. Refresh only inventory, never prices or selected quantities. */
  async refreshWarehouse(maxAgeMs = 0): Promise<void> {
    if (!this.salesPicker()) return;
    const request = ++this.warehouseRequest;
    try {
      const products = await this.lists.fresh('products', maxAgeMs);
      if (request !== this.warehouseRequest) return;
      this.warehouse.set(new Map(products.flatMap(({ id, stockQuantity, inventoryKnown }) =>
        id == null ? [] : [[id, { stockQuantity, inventoryKnown }] as const])));
      this.warehouseFailed.set(false);
    } catch {
      if (request === this.warehouseRequest) this.warehouseFailed.set(true);
    }
  }

  ngOnInit(): void { void this.refreshWarehouse(15_000); }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (!document.hidden) void this.refreshWarehouse();
  }

  private physical(product: Product) {
    return product.id == null ? product : this.warehouse().get(product.id) ?? product;
  }

  stock(product: Product) { return this.temporary(product) ?? this.physical(product).stockQuantity; }
  confirmed(product: Product) {
    return this.temporary(product) != null || (this.physical(product).inventoryKnown && Number.isFinite(this.stock(product)));
  }

  /* ---- the temporary stock as a list of its own (2026-12-15) ---- */

  /** Products with temporary stock left to sell; a count of 0 means sold out, so it stays under all products. */
  private readonly temporaryProducts = computed(() => this.guide()
    ? this.products().filter((product) => (this.temporary(product) ?? 0) > 0) : []);
  /** The choice is offered where there is something to choose, never in a picker that only names one product. */
  readonly stockChoice = computed(() => !this.selectionOnly() && this.temporaryProducts().length > 0);
  private readonly scopeChoice = signal<'temporary' | 'all'>(storedScope());
  readonly scope = computed(() => (this.stockChoice() ? this.scopeChoice() : 'all'));
  /** What the list, its filters and its counts are about. */
  readonly inScope = computed(() => (this.scope() === 'temporary' ? this.temporaryProducts() : this.products()));
  readonly scopeOptions = computed<SegmentOption[]>(() => [
    { id: 'temporary', label: 'Tijdelijke voorraad', count: this.temporaryProducts().length },
    { id: 'all', label: 'Alle producten', count: this.products().length },
  ]);

  /** Remembered for the next time, except when a search without a hit looks further just this once. */
  setScope(scope: string, remember = true): void {
    const next = scope === 'all' ? 'all' : 'temporary';
    this.scopeChoice.set(next);
    if (remember) try { localStorage.setItem(SCOPE_KEY, next); } catch { /* private mode: the choice lasts this visit */ }
    /* A category without any of these products would leave an empty list. */
    if (!this.categoryOptions().some((option) => option.key === this.categoryFilter())) this.setCategoryFilter(null);
  }

  /* ---- numbers typed per omdoos (2026-12-15) ---- */

  /** The sales screens let the numbers be typed in omdozen; purchasing has its own choice on the order. */
  readonly cartonEntry = input(false);
  readonly quantityEntry = inject(SalesQuantityEntry);
  readonly desktop = inject(DesktopViewport);
  readonly quantityUnits = QUANTITY_UNITS;
  readonly byCarton = computed(() => this.cartonEntry() && this.quantityEntry.byCarton());

  /** Where a number starts and how far − and + go: the product's own step, per omdoos a full one. */
  startQuantity(product: Product): number {
    return this.byCarton() ? Math.max(cartonUnits(product), this.defaultQuantity(product)) : this.defaultQuantity(product);
  }

  entryQuantity(entry: { product: Product; quantity: number }): number {
    return this.byCarton() ? inCartons(entry.quantity, cartonUnits(entry.product)) : entry.quantity;
  }

  typeBatchQuantity(entry: { product: Product; quantity: number }, text: string): void {
    const count = this.typedCount(entry.product, text);
    this.setBatchQuantity(entry.product.id!, this.byCarton() ? count * cartonUnits(entry.product) : count);
  }

  /** The counts as typed, per product. */
  private readonly typedCounts = signal<ReadonlyMap<number, string>>(new Map());

  /** Keeps the text and reads it: "1.200" is 1200; what is no whole number counts as 0, which cannot be added. */
  typedCount(product: Product, text: string): number {
    this.typedCounts.update((map) => new Map(map).set(product.id!, text));
    return parseCount(text) ?? 0;
  }

  /** What a count box shows: the text as typed, or the number once − and + or a full carton changed it. */
  countText(product: Product, count: number): string | number {
    const typed = this.typedCounts().get(product.id!);
    return typed !== undefined && (parseCount(typed) ?? 0) === count ? typed : count;
  }

  /** To omdozen: what does not fill its last omdoos goes up to a full one, so every box shows a whole number. */
  setQuantityEntry(unit: string): void {
    this.quantityEntry.set(unit);
    if (!this.byCarton()) return;
    this.selected.update((map) => new Map([...map].map(([id, entry]) => {
      const units = cartonUnits(entry.product);
      return [id, { ...entry, quantity: Math.ceil(entry.quantity / units) * units }] as const;
    })));
  }
  /**
   * What is coming per product id (GET expected-stock?arrived=true), from a host that sells from stock. A product
   * that is empty or tight then says so in its stock line, summed on its folded series; empty for every other host.
   */
  readonly incoming = input<ReadonlyMap<number, ExpectedStock>>(new Map());
  /** 'failed': the host has no answer to pass in `incoming`; one line under the search says so. 'loading': its retry runs. */
  readonly incomingState = input<'ready' | 'loading' | 'failed'>('ready');
  /** The line under the search was pressed: the host loads what is coming again. */
  readonly incomingRetry = output<void>();
  /** Purchasing opts in because its source is already in canonical catalogue order. */
  readonly preserveSourceOrder = input(false);

  /** Only the grouped multi-pick for sales. Purchasing and single selection keep their own controls. */
  readonly salesPicker = computed(() => this.mode() === 'multi' && this.groupByFamily() && this.stockAware());
  readonly salesStep = computed(() => this.salesPicker() && this.quantityStep());
  readonly stockLoading = computed(() => !!this.guide() && !this.guide()?.snapshot() && !this.guide()?.failed());
  readonly inspection = signal<{ id: number; name: string } | null>(null);
  readonly inspected = computed(() => {
    const picked = this.inspection();
    const product = picked && this.products().find(p => p.id === picked.id);
    return product ? { product, name: picked.name } : null;
  });

  inspect(product: Product, name: string): void {
    if (product.id != null) this.inspection.set({ id: product.id, name });
  }

  detailsLabel(product: Product, name: string): string {
    const variant = this.variantLabel(product);
    return ['Bekijk', name, variant !== name ? variant : '', product.sku].filter(Boolean).join(' ');
  }

  quantityEquivalent(entry: { product: Product; quantity: number }): string {
    const { product, quantity } = entry;
    return this.byCarton() ? unitCount(productSalesUnit(product), quantity)
      : cartonBreakdown(quantity, product) ?? productSalesUnit(product).plural;
  }

  /* ---- multi mode ---- */
  readonly selected = signal(new Map<number, { product: Product; quantity: number }>());
  readonly quantityStep = signal(false);
  private readonly groupOpenOverrides = signal(new Map<string, boolean>());

  /**
   * Typing in the search always searches, also from the quantity step:
   * the sheet walks back to the list with the picks kept, so one more
   * product is a few letters away instead of a dead field.
   */
  searchAgain(value: string): void {
    this.query.set(value);
    if (this.quantityStep()) this.quantityStep.set(false);
  }
  readonly batch = computed(() => orderPickerBatch(
    [...this.selected().values()], this.products(), this.preserveSourceOrder()));
  readonly batchFamilySections = computed(() => productPickerFamilySections(
    this.batch().map((entry) => entry.product), this.families(), this.categories(), {
      // Search caps the number of families. Every picked row must remain editable, also across searches.
      query: '', category: null, limit: this.batch().length,
    }));
  readonly batchReady = computed(() => this.batch().length > 0 && this.batch().every((entry) => entry.quantity > 0));

  /** "1 bowl meer = 16": the notice in the product's own unit; a sale per display or per unit has no carton to fill. */
  cartonNotice(quantity: number, product: Product): string | null {
    if (!this.sellsPerCarton(product)) return null;
    return cartonQuantityNotice(quantity, product.carton.piecesPerCarton, productSalesUnit(product));
  }

  /** Buying always thinks in cartons; selling only for a product sold per full carton ("Verkocht per"). */
  sellsPerCarton(product: Product): boolean {
    return !this.enforceCartons() || orderStepOf(product) === 'CARTON';
  }

  /** Where a new pick starts: one order step when selling (carton, display or unit), one carton when buying. */
  defaultQuantity(product: Product): number {
    return this.enforceCartons() ? unitsPerOrderStep(product) : product.carton.piecesPerCarton ?? 1;
  }

  /** "Verkocht per display (8 bowls)", "Verkocht per stolp". */
  orderStepText(product: Product): string {
    return orderStepSentence(product, productSalesUnit(product));
  }

  /**
   * Under the numbers of a batch: buying may take half a carton; selling starts each product on its own step, and
   * loose pieces are a choice on the sales line itself (a number off the step gets "houden" there) - said only
   * where that line offers it: perPieceOnLine, and a picked product that rounds.
   */
  readonly batchHint = computed(() => this.byCarton() ? 'Aantal omdozen per product.' : !this.enforceCartons()
    ? 'Aantal stuks per product; start op één doos. Een halve doos mag bij inkoop.'
    : this.batch().every((entry) => orderStepOf(entry.product) === 'CARTON')
      ? this.perPieceOnLine() && this.batch().some((entry) => unitsPerOrderStep(entry.product) > 1)
        ? 'Start met één omdoos per product. Per stuk kies je daarna op de regel.'
        : 'Je begint met één omdoos per product.'
      : 'Je begint per product met de besteleenheid die is ingesteld.');

  isSelected(product: Product): boolean {
    return this.selected().has(product.id!);
  }

  toggle(product: Product): void {
    this.selected.update((map) => {
      const next = new Map(map);
      if (next.has(product.id!)) next.delete(product.id!);
      else next.set(product.id!, { product, quantity: this.startQuantity(product) });
      return next;
    });
    if (this.quantityStep() && !this.selected().size) this.quantityStep.set(false);
  }

  groupSelectionState(group: ProductPickerFamilyGroup): 'none' | 'partial' | 'all' {
    return productPickerFamilySelectionState(group, this.selected());
  }

  selectedCount(group: ProductPickerFamilyGroup): number {
    const selected = this.selected();
    return group.products.filter((product) =>
      product.id !== null && selected.has(product.id)).length;
  }

  groupSelectionLabel(group: ProductPickerFamilyGroup): string {
    const state = this.groupSelectionState(group);
    if (state === 'all') return `Alle varianten van ${group.name} deselecteren`;
    if (state === 'partial') return `Overige varianten van ${group.name} selecteren`;
    const available = group.products.filter((product) => product.id !== null).length;
    return `Alle ${available} varianten van ${group.name} selecteren`;
  }

  /** One explicit family action, while preserving every variant's own default (order step or carton). */
  toggleGroupSelection(group: ProductPickerFamilyGroup): void {
    this.selected.update((current) => toggleProductPickerFamilySelection(group, current,
      (product) => this.startQuantity(product)));
    if (this.quantityStep() && !this.selected().size) this.quantityStep.set(false);
  }

  isGroupOpen(group: ProductPickerFamilyGroup): boolean {
    return this.groupOpenOverrides().get(group.key)
      ?? (this.scope() === 'temporary' || productPickerGroupOpen(this.query(), undefined));
  }

  toggleGroupOpen(group: ProductPickerFamilyGroup): void {
    const open = this.isGroupOpen(group);
    this.groupOpenOverrides.update((current) => new Map(current).set(group.key, !open));
  }

  batchEntry(productId: number | null): { product: Product; quantity: number } | null {
    return productId === null ? null : this.selected().get(productId) ?? null;
  }

  toQuantities(): void {
    if (!this.selected().size) return;
    this.quantityStep.set(true);
    void this.refreshWarehouse(15_000);
  }

  stepChosenQuantity(product: Product, direction: -1 | 1): void {
    this.carton.set(this.steppedQuantity(product, this.carton.value(), direction));
  }

  stepBatchQuantity(entry: { product: Product; quantity: number }, direction: -1 | 1): void {
    if (entry.product.id === null) return;
    this.setBatchQuantity(entry.product.id, this.steppedQuantity(entry.product, entry.quantity, direction));
  }

  private steppedQuantity(product: Product, quantity: number, direction: -1 | 1): number {
    const step = this.startQuantity(product) || 1;
    return Math.max(step, quantity + step * direction);
  }

  setBatchQuantity(productId: number, quantity: number): void {
    this.selected.update((map) => {
      const entry = map.get(productId);
      if (!entry) return map;
      return new Map(map).set(productId, { ...entry, quantity: Math.max(0, Math.round(quantity || 0)) });
    });
  }

  confirmBatch(): void {
    if (!this.batchReady()) return;
    this.pickedMany.emit(this.batch());
    /* The page closes this sheet at the next render: until then a second click finds nothing to add. */
    this.selected.set(new Map());
  }
  /** When on, an empty search offers creating the product right there. */
  readonly allowCreate = input(false);
  /** Default currency for a quick-created product (the supplier's). */
  readonly createCurrency = input('USD');
  readonly create = output<ProductDraft>();

  /* Quick-create: measure the article in your hand, fill it in here, and
     it lands on the order without leaving the sheet. */
  readonly createMode = signal(false);
  readonly draftName = signal('');
  readonly draftL = signal<number | null>(null);
  readonly draftW = signal<number | null>(null);
  readonly draftH = signal<number | null>(null);
  readonly draftCL = signal<number | null>(null);
  readonly draftCW = signal<number | null>(null);
  readonly draftCH = signal<number | null>(null);
  readonly draftPer = signal(1);
  readonly draftWeight = signal<number | null>(null);
  readonly draftExw = signal(0);
  readonly draftCurrency = signal('USD');

  startCreate(): void {
    this.draftName.set(this.query().trim());
    this.draftCurrency.set(this.createCurrency());
    this.createMode.set(true);
  }

  submitCreate(): void {
    if (!this.createMode()) return;
    this.create.emit({
      name: this.draftName().trim(),
      lengthCm: this.draftL(), widthCm: this.draftW(), heightCm: this.draftH(),
      cartonLengthCm: this.draftCL(), cartonWidthCm: this.draftCW(),
      cartonHeightCm: this.draftCH(),
      piecesPerCarton: Math.max(1, Math.round(this.draftPer() || 1)),
      weightKg: this.draftWeight(),
      exwPrice: this.draftExw() || 0,
      exwCurrency: this.draftCurrency(),
    });
    this.createMode.set(false);
  }

  readonly query = signal('');
  readonly categoryFilter = signal<ProductPickerCategoryKey | null>(null);
  readonly colourFilter = signal<string | null>(null);
  readonly chosen = signal<Product | null>(null);
  /* Selling snaps to the product's order step; buying only compares with the carton. */
  readonly carton = new CartonQuantity(
    () => { const product = this.chosen(); return product ? this.defaultQuantity(product) : 1; },
    () => this.enforceCartons());

  readonly categoryOptions = computed(() =>
    productPickerCategories(this.inScope(), this.categories()));
  readonly colourOptions = computed(() =>
    productPickerColours(
      this.inScope(), this.categories(), this.categoryFilter(), STANDARD_COLOURS, COLOUR_SWATCHES));
  readonly familySections = computed(() => productPickerFamilySections(
    orderPickerProducts(this.inScope(), this.preserveSourceOrder()),
    this.families(),
    this.categories(),
    {
      query: this.query(),
      category: this.categoryFilter(),
      searchTextOf: (product) => this.supplierName(product),
    },
  ).map((section) => ({ ...section, lanes: productPickerFamilyLanes(section.groups) })));
  readonly matches = computed(() => filterProductPicker(
    orderPickerProducts(this.inScope(), this.preserveSourceOrder()), this.categories(), {
    query: this.query(),
    category: this.categoryFilter(),
    colour: this.colourFilter(),
    searchTextOf: (product) => this.supplierName(product),
  }));

  setCategoryFilter(category: ProductPickerCategoryKey | null): void {
    this.categoryFilter.set(category);
    const colour = this.colourFilter();
    if (colour !== null && !this.colourOptions().some((option) => option.key === colour)) {
      this.colourFilter.set(null);
    }
  }

  categoryName(product: Product): string {
    return productPickerCategoryName(product, this.categories());
  }

  groupSummary(group: ProductPickerFamilyGroup): string {
    const summary = productPickerGroupSummary(group);
    if (this.salesPicker() && group.products.length === 1 && !this.isGroupOpen(group)) return this.stockLabel(group.lead);
    if (!this.guide()?.snapshot()?.enabled || this.scope() === 'temporary') return summary;
    const marked = group.products.filter(product => this.temporary(product) != null);
    if (!marked.length) return summary;
    if (group.products.length === 1) return this.stockLabel(marked[0]);
    return summary + ' · ' + marked.length + ' tijdelijk';
  }

  supplierName(product: Product): string | null {
    return this.supplierNameOf()(product)?.trim() || null;
  }

  groupSupplier(group: ProductPickerFamilyGroup): string | null {
    const names = [...new Set(group.products
      .map((product) => this.supplierName(product))
      .filter((name): name is string => Boolean(name)))];
    return names.length ? names.join(' · ') : null;
  }

  variantLabel(product: Product): string {
    return productPickerVariantLabel(product);
  }

  variantColourHex(product: Product): string | null {
    if (product.colourHex?.trim()) return product.colourHex.trim();
    const colour = product.colour?.trim().toLocaleLowerCase('nl-BE');
    if (!colour) return null;
    return Object.entries(COLOUR_SWATCHES).find(([name]) =>
      name.toLocaleLowerCase('nl-BE') === colour)?.[1] ?? null;
  }

  constructor() {
    for (const type of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(type, this.trackPointer, true);
  }

  ngOnDestroy(): void {
    this.warehouseRequest++;
    this.carton.destroy();
    if (this.heldPriceTimer !== null) clearTimeout(this.heldPriceTimer);
    for (const type of ['pointerdown', 'pointerup', 'pointercancel']) document.removeEventListener(type, this.trackPointer, true);
  }

  /** Enough stock for what is being asked? */
  readonly hasEnoughStock = computed(() => {
    const product = this.chosen();
    return product ? !this.confirmed(product) || this.stock(product) >= this.carton.value() : true;
  });

  /** Grof niveau voor de stip: leeg, krap of ruim. */
  stockLevel(product: Product): 'none' | 'low' | 'ok' | 'unknown' {
    if (this.stockLoading() || !this.confirmed(product)) return 'unknown';
    if (this.stock(product) <= 0) return 'none';
    /* Under ten cartons we call tight; below that you run out fast. */
    return this.stock(product) < (product.carton.piecesPerCarton ?? 1) * 10 ? 'low' : 'ok';
  }

  private readonly today = brusselsToday();
  private readonly comingByProduct = computed(() => {
    const map = new Map<number, Incoming>();
    if (!this.stockAware()) return map;
    for (const [id, item] of this.incoming()) {
      const value = incomingOf(item, this.today);
      if (value) map.set(id, value);
    }
    return map;
  });
  /** Per series key: its colours that are empty or tight, together. */
  private readonly comingByGroup = computed(() => {
    const map = new Map<string, Incoming>();
    if (!this.comingByProduct().size) return map;
    for (const section of this.familySections()) {
      for (const group of section.groups) {
        const value = incomingSum(group.products.filter((product) => this.coming(product)).map((product) => this.incoming().get(product.id!)), this.today);
        if (value) map.set(group.key, value);
      }
    }
    return map;
  });

  /** What is coming for a product whose stock is empty, tight or unconfirmed; null when it has plenty or nothing comes. */
  coming(product: Product): Incoming | null {
    if (product.id == null || this.stockLevel(product) === 'ok') return null;
    return this.comingByProduct().get(product.id) ?? null;
  }

  groupComing(group: ProductPickerFamilyGroup): Incoming | null {
    return this.comingByGroup().get(group.key) ?? null;
  }

  /** The quantity step: what is coming once more is asked than there is in stock (or the stock is not confirmed). */
  comingShort(entry: { product: Product; quantity: number }): Incoming | null {
    const product = entry.product;
    if (product.id == null || (this.confirmed(product) && entry.quantity <= Math.max(0, this.stock(product)))) return null;
    return this.comingByProduct().get(product.id) ?? null;
  }

  stockLabel(product: Product): string {
    if (this.stockLoading()) return 'voorraad laden…';
    if (this.salesPicker() && this.confirmed(product)) {
      const count = this.stock(product);
      const text = unitCount(productSalesUnit(product), count);
      const cartons = this.byCarton() && count > 0 ? cartonBreakdown(count, product) : null;
      const label = this.temporary(product) != null ? 'Tijdelijk ' + text
        : count > 0 ? text + ' op voorraad' : this.coming(product) ? 'geen voorraad' : 'geen voorraad — op bestelling';
      return cartons ? label + ' · ' + cartons : label;
    }
    if (this.temporary(product) != null) {
      const full = Math.floor(this.stock(product) / cartonUnits(product));
      return 'Tijdelijk ' + this.stock(product).toLocaleString('nl-BE') + ' ' + productSalesUnit(product).short
        + (cartonUnits(product) > 1 && full > 0 ? ` · ${full.toLocaleString('nl-BE')} ${full === 1 ? 'omdoos' : 'omdozen'}` : '');
    }
    if (!this.confirmed(product)) return 'voorraad nog niet bevestigd';
    /* What is coming says more than "op bestelling". */
    if (this.stock(product) <= 0) return this.coming(product) ? 'geen voorraad' : 'geen voorraad — op bestelling';
    return unitCount(productSalesUnit(product), this.stock(product)) + ' op voorraad';
  }

  readonly cartons = computed(() => {
    const product = this.chosen();
    if (!product) return 0;
    const per = Math.max(1, product.carton.piecesPerCarton ?? 1);
    return Math.ceil(Math.max(0, this.carton.value()) / per);
  });

  price(product: Product): number {
    return this.priceOf()(product);
  }

  priceMark(product: Product): string | null {
    return this.priceMarkOf()(product);
  }

  holdPrice(product: Product): void {
    if (product.id == null) return;
    if (this.heldPriceTimer !== null) clearTimeout(this.heldPriceTimer);
    this.heldPriceTimer = null;
    this.heldPrice.set(product.id);
    /* The menu key has no finger to lift. */
    if (!this.pointerDown) this.fadeHeldPrice();
  }

  private fadeHeldPrice(): void {
    if (this.heldPriceTimer !== null) clearTimeout(this.heldPriceTimer);
    this.heldPriceTimer = setTimeout(() => {
      this.heldPriceTimer = null;
      this.heldPrice.set(null);
    }, 2600);
  }

  priceCurrency(product: Product): Currency {
    return this.currencyOf()(product);
  }

  choose(product: Product): void {
    this.chosen.set(product);
    /* One carton (selling: one order step) as the starting point: at the table
       you type the real number anyway, and ten boxes preloaded reads as a pushy default. */
    this.carton.reset(this.defaultQuantity(product));
  }

  clear(): void {
    this.chosen.set(null);
    this.query.set('');
  }

  confirm(): void {
    const product = this.chosen();
    if (!product || (!this.selectionOnly() && this.carton.value() <= 0)) return;
    this.picked.emit({
      product,
      quantity: this.selectionOnly() ? 1 : this.carton.finalValue(),
    });
  }
}
