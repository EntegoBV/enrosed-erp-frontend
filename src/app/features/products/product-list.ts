import { studioEnabled } from './studio-photos';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { QuickAdd } from '../../shared/quick-add';
import { GridColumns, GridLayout } from '../../shared/grid-columns';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location, NgStyle, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { CatalogApi } from '../../core/api/catalog-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { AuthImage } from '../../core/api/auth-image';
import { Category, Product, ProductFamily, StockLevel, ExpectedStock, StockLocation } from '../../core/api/models';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { EurPipe } from '../../shared/pipes';
import { escapeHtml, Ui } from '../../shared/ui';
import { messageOf } from '../../core/api/errors';
import { COLOUR_SWATCHES } from '../../core/api/geo';
import { Icon } from '../../shared/icon';
import { describePublicationIssues } from './publication-issues';
import { salesPhotoUrl } from '../../shared/sales-photo';
import { productSalesUnit } from './product-sales-unit';
import { ProductExportSheet } from './product-export-sheet';
import { LoadError, LOAD_ERROR_FALLBACK } from '../../shared/load-error';
import {
  SORT_OPTIONS, STATUS_OPTIONS, listQueryString, readListQuery, sortButtonLabel, type ListCategory, type ListSort, type ListState, type ListStatus,
} from './product-list-query';
import { IncomingPill } from '../../shared/incoming-pill';
import { brusselsToday, incomingMap, incomingSum, type Incoming } from '../../shared/product-incoming';
import { matchesWords } from '../../shared/search-words';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import { Sheet } from '../../shared/ui';
import { ProductListStyles } from './product-list-styles';
import { productMargin } from './product-figures';
import { ProductListTable, type ProductListTableHost } from './product-list-table';
import type { MenuPoint } from '../../shared/context-menu-position';
import { keyContext } from '../../shared/key-context';

/**
 * One row in the list: a product on its own, or a series (family) that
 * folds its colour and size variants away behind a head row.
 */
interface ProductGroup {
  key: string;
  family: ProductFamily | null;
  name: string;
  products: Product[];
  photo: string | null;
  colours: { name: string; hex: string | null }[];
  sizes: string[];
  stock: number;
  /** The variant whose figures stand for the series on the head row. */
  lead: Product;
  priceVaries: boolean;
  costVaries: boolean;
}

interface ProductSection {
  key: string;
  /** Null when the list is not cut up: one nameless section holds all. */
  name: string | null;
  count: number;
  groups: ProductGroup[];
}

/** Red is the house colour: it stands for a series unless told otherwise. */
function isRed(colour: string | null | undefined): boolean {
  const value = (colour ?? '').trim().toLowerCase();
  return value === 'rood' || value === 'red' || value === 'rouge' || value === 'rot';
}

type SortKey = ListSort;

interface ProductSwipe {
  pointerId: number;
  productId: number;
  startX: number;
  startY: number;
  startOffset: number;
  horizontal: boolean;
  row: HTMLElement;
}

@Component({
  selector: 'app-product-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onDocumentKey($event)' },
  imports: [QuickAdd, NgStyle, GridColumns, Skeleton, RouterLink, AuthImage, PageHeader, Icon, EurPipe, NgTemplateOutlet,
    ProductExportSheet, LoadError, ContextMenu, Sheet, ProductListTable,
    ProductListStyles, IncomingPill],
  template: `
    <app-page-header title="Producten" [large]="closedDuo() || duoSide() ? false : undefined" [subtitle]="listSubtitle()" [host]="hostPage" (hostAction)="hostAction($event)">
      @if (desktop.active()) {
        <label class="wk-search pl-search">
          <app-icon name="search" [size]="15" />
          <input type="search" data-page-search [placeholder]="roomy() ? 'Zoek naam, SKU, kleur of barcode' : 'Zoek product…'" aria-label="Producten zoeken"
                 [value]="query()" (input)="setQuery($any($event.target).value)" (keydown.escape)="clearSearch($event)" />
          <button class="wk-search__clear" type="button" aria-label="Zoekterm wissen" (click)="setQuery('')"><app-icon name="close" [size]="13" /></button>
          <span class="wk-kbd" aria-hidden="true">/</span>
        </label>
        @if (studioEnabled) {
          <a class="btn btn--sm pl-tool" routerLink="/products/fotos-4k" title="4K-foto’s" aria-label="4K-foto’s">
            <app-icon name="media" [size]="16" /><span>4K-foto’s</span>
          </a>
        }
        <button class="btn btn--sm pl-tool" type="button" title="Exporteren" aria-label="Exporteren"
                aria-haspopup="dialog" (click)="exportOpen.set(true)">
          <app-icon name="download" [size]="16" /><span>Exporteren</span>
        </button>
        <a class="btn btn--primary btn--sm" routerLink="/products/new">+ Nieuw</a>
      } @else {
        <a class="btn btn--sm btn--icon-mobile" routerLink="/stock" title="Voorraad" aria-label="Voorraad">
          <app-icon name="stock" [size]="18" />
        </a>
        <button class="btn btn--sm" [class.btn--icon-mobile]="closedDuo()" type="button" title="Exporteren" aria-label="Exporteren"
                aria-haspopup="dialog" (click)="exportOpen.set(true)">
          <app-icon name="download" [size]="16" /> @if (!closedDuo()) { Exporteren }
        </button>
      }
    </app-page-header>

    @if (desktop.active()) {
      <div class="content pl-content" [class.pl-dense]="layout.compact()">
        <div class="wk-subbar pl-subbar">
          <div class="pl-subbar__chips" role="group" aria-label="Categorie">
            @if (categoriesFolded()) {
              <button class="wk-chip" type="button" aria-haspopup="menu" [attr.aria-pressed]="categoryFilter() !== null"
                      [title]="categoryChipLabel()" (click)="openMenu('category', $event)"><span>{{ categoryChipLabel() }}</span> <app-icon name="chevron-down" [size]="13" /></button>
            } @else {
              <button class="wk-chip" type="button" [attr.aria-pressed]="categoryFilter() === null" (click)="setCategory(null)">
                Alle <span class="pl-chip-count">{{ chipTotal() }}</span></button>
              @for (chip of categoryChips(); track chip.key) {
                <button class="wk-chip" type="button" [attr.aria-pressed]="categoryFilter() === chip.id" (click)="setCategory(chip.id)">
                  {{ chip.label }} <span class="pl-chip-count">{{ chip.count }}</span></button>
              }
            }
          </div>
          <span class="pl-subbar__sep" aria-hidden="true"></span>
          @if (attentionCount() !== null) {
            <button class="wk-chip tone-warn" type="button" [attr.aria-pressed]="statusFilter() === 'NEEDS_WORK'" (click)="toggleAttention()">
              Aandacht <span class="pl-chip-count">{{ attentionCount() }}</span></button>
          }
          <button class="wk-chip" type="button" aria-haspopup="menu" [attr.aria-pressed]="statusFilter() !== 'ALL' && statusFilter() !== 'NEEDS_WORK'"
                  [disabled]="familyLoading() || familyLoadError()" (click)="openMenu('status', $event)">
            {{ statusChipLabel() }} <app-icon name="chevron-down" [size]="13" /></button>
          <div class="wk-subbar__end pl-subbar__end">
            <ng-container *ngTemplateOutlet="displaySwitch" />
            @if (wide() && !photos()) {
              <button type="button" class="pl-display pl-detail-switch" title="Detailpaneel" aria-label="Detailpaneel"
                      [attr.aria-pressed]="inspectTable()" (click)="inspectTable.set(!inspectTable())">
                <app-icon name="eye" [size]="16"/>
              </button>
              <button type="button" class="wk-btn wk-btn--sm pl-columns" title="Kolommen aanpassen" aria-label="Kolommen aanpassen" (click)="columnDialog.open.set(true)">
                <app-icon name="sidebar" [size]="16"/><span>Kolommen</span>
              </button>
            }
            <button class="wk-btn wk-btn--ghost wk-btn--sm pl-sort" type="button" aria-haspopup="menu" [title]="sortButton()" (click)="openMenu('sort', $event)">
              <app-icon name="order" [size]="14" /><span>{{ sortButton() }}</span></button>
            @if (!loading()) { <span class="pl-subbar__count">{{ filtered().length }} van {{ products().length }}</span> }
            @if (hasFilters()) { <button class="wk-link" type="button" (click)="resetFilters()">Filters wissen</button> }
          </div>
        </div>

        @if (familyLoadError()) {
          <div class="family-load-warning pl-warning" role="alert">
            <span>Publicatiestatus en varianten zijn niet geladen.</span>
            <button class="wk-btn wk-btn--sm" type="button" [class.is-busy]="familyLoading()" [disabled]="familyLoading()"
                    (click)="retryFamilies()"><app-icon name="refresh" [size]="13" />Opnieuw proberen</button>
          </div>
        }
        @if (incomingFailed()) {
          <div class="family-load-warning pl-warning" role="status">
            <span>Onderweg is niet geladen.</span>
            <button class="wk-btn wk-btn--sm" type="button" [class.is-busy]="incomingLoading()" [disabled]="incomingLoading()"
                    (click)="retryIncoming()"><app-icon name="refresh" [size]="13" />Opnieuw proberen</button>
          </div>
        }

        @if (loadError(); as error) {
          <div class="wk-card"><app-load-error [message]="error" [busy]="loading()" (retry)="reload()" /></div>
        } @else if (loading()) {
          <div class="wk-card pl-card"><app-skeleton kind="table" [rows]="8" /></div>
        } @else if (!sections().length && !demoGroups().length) {
          <div class="wk-card">
            @if (products().length) {
              <div class="wk-empty">
                <div class="wk-empty__icon"><app-icon name="search" [size]="22" /></div>
                <h2 class="wk-empty__title">Geen producten gevonden</h2>
                <p class="wk-empty__text">Pas je zoekopdracht of filters aan.</p>
                <div class="wk-empty__actions"><button class="wk-btn" type="button" (click)="resetFilters()">Filters wissen</button></div>
              </div>
            } @else {
              <div class="wk-empty">
                <div class="wk-empty__icon"><app-icon name="products" [size]="22" /></div>
                <h2 class="wk-empty__title">Nog geen producten</h2>
                <p class="wk-empty__text">Voeg je eerste product toe; kleuren en maten hang je daarna aan de reeks.</p>
                <div class="wk-empty__actions"><a class="wk-btn wk-btn--primary" routerLink="/products/new">+ Nieuw product</a></div>
              </div>
            }
          </div>
        } @else if (photos()) {
          <div class="pl-photo-workspace">
            <ng-container *ngTemplateOutlet="gallery" />
            @if (split()) { <ng-container *ngTemplateOutlet="inspector" /> }
          </div>
        } @else if (wide()) {
          <div class="pl-ledger" [class.pl-ledger--open]="inspectTable()">
          <div #ledgerScroll class="wk-card pl-card mo-fade" [class.pl-custom]="layout.customized()" [class.pl-dense]="layout.compact()"
               [ngStyle]="columnStyles()">
            <app-product-list-table [host]="this" />
          </div>
          @if (inspectTable()) { <ng-container *ngTemplateOutlet="inspector" /> }
          </div>
        } @else {
          <!-- 680–899: the phone rows in cards, a section per category. -->
          @for (section of sections(); track section.key) {
            <section class="pl-msection">
              @if (section.name !== null) {
                <h2 class="pl-msection__head">{{ section.name }} <small>{{ section.count }}</small></h2>
              }
              <div class="ios-group ios-group--thumbs pl-mgroup">
                @for (group of section.groups; track group.key) {
                  <ng-container *ngTemplateOutlet="phoneGroup; context: { $implicit: group }" />
                }
              </div>
            </section>
          }
          @if (demoGroups().length) {
            <section class="pl-msection">
              <button class="pl-msection__head pl-msection__toggle" type="button" [attr.aria-expanded]="showDemoFold()" (click)="toggleDemo()">
                Demoproducten <small>{{ demoCount() }}</small> <app-icon class="plp-demo__chev" [class.plp-demo__chev--open]="showDemoFold()" name="chevron-down" [size]="14" />
              </button>
              @if (showDemoFold()) {
                <div class="ios-group ios-group--thumbs pl-mgroup">
                  @for (group of demoGroups(); track group.key) {
                    <ng-container *ngTemplateOutlet="phoneGroup; context: { $implicit: group }" />
                  }
                </div>
              }
            </section>
          }
        }
      </div>
    } @else {
      <div class="content plp" [class.pl-dense]="layout.compact()" [class.plp-split]="split()">
        <div class="ios-search plp-search">
          <label class="ios-search__field"><app-icon name="search" [size]="16" />
            <input type="search" [placeholder]="closedDuo() ? 'Zoeken' : 'Zoek product…'" aria-label="Zoek product op naam, SKU, kleur of barcode"
                   [value]="query()" (input)="setQuery($any($event.target).value)" (keydown.escape)="closedDuo() ? clearSearch($event) : null" />
            <button class="ios-search__clear" type="button" aria-label="Zoekterm wissen" (click)="setQuery('')"><app-icon name="close" [size]="14" /></button>
          </label>
          <ng-container *ngTemplateOutlet="displaySwitch" />
          <button class="ios-circle plp-filter" type="button" aria-label="Filters en volgorde" aria-haspopup="dialog"
                  (click)="filterSheetOpen.set(true)">
            <app-icon name="filter" [size]="18" />
            @if (sheetFilterCount(); as n) { <span class="ios-count plp-filter__badge">{{ n }}</span> }
          </button>
        </div>
        <div class="ios-chips plp-chips" role="group" aria-label="Categorie en aandacht" (focusin)="revealChip($event)">
          @if (studioEnabled) {
            <a class="ios-chip" routerLink="/products/fotos-4k"><app-icon name="media" [size]="15" /> 4K-foto’s</a>
          }
          @if (closedDuo()) {
            <button class="ios-chip plp-category" type="button" aria-haspopup="dialog" [attr.aria-expanded]="deskMenu()?.kind === 'category'"
                    [class.plp-category--active]="categoryFilter() !== null" (click)="openMenu('category', $event)">
              <span>{{ categoryFilter() === null ? 'Alle categorieën' : categoryChipLabel() }}</span>
              <app-icon name="chevron-down" [size]="15" />
            </button>
          } @else {
            <button class="ios-chip" type="button" [attr.aria-pressed]="categoryFilter() === null" (click)="setCategory(null)">Alle</button>
            @for (chip of categoryChips(); track chip.key) {
              <button class="ios-chip" type="button" [attr.aria-pressed]="categoryFilter() === chip.id" (click)="setCategory(chip.id)">
                {{ chip.label }} <span class="plp-chip-count">{{ chip.count }}</span>
              </button>
            }
          }
          @if (attentionCount() !== null) {
            <button class="ios-chip plp-chip--warn" type="button" [attr.aria-pressed]="statusFilter() === 'NEEDS_WORK'" (click)="toggleAttention()">
              Aandacht @if (attentionCount()) { <span class="ios-chip__badge plp-chip__badge--warn">{{ attentionCount() }}</span> }
            </button>
          }
          @if (closedDuo() && activeFilterCount()) {
            <button class="ios-circle" type="button" title="Filters en volgorde wissen" aria-label="Filters en volgorde wissen"
                    (click)="resetSelection()"><app-icon name="close" [size]="16" /></button>
          }
          @if (hybrid()) { <span #chipEnd class="plp-chip-end" aria-hidden="true"></span> }
        </div>
        <div #register class="pl-mobile-register" [attr.tabindex]="duoSide() ? 0 : null"
             [attr.role]="duoSide() ? 'region' : null" [attr.aria-label]="duoSide() ? 'Productlijst' : null">
        @if (incomingFailed()) {
          <div class="family-load-warning plp-warning" role="status">
            <span>Onderweg is niet geladen.</span>
            <button class="wk-btn wk-btn--sm" type="button" [class.is-busy]="incomingLoading()" [disabled]="incomingLoading()"
                    (click)="retryIncoming()"><app-icon name="refresh" [size]="13" />Opnieuw proberen</button>
          </div>
        }
        @if (familyLoadError()) {
          <div class="family-load-warning plp-warning" role="alert">
            <span>Publicatiestatus en varianten zijn niet geladen.</span>
            <button class="wk-btn wk-btn--sm" type="button" [class.is-busy]="familyLoading()" [disabled]="familyLoading()"
                    (click)="retryFamilies()"><app-icon name="refresh" [size]="13" />Opnieuw proberen</button>
          </div>
        }

        @if (photos() && groups().length && !loading() && !loadError()) {
          <ng-container *ngTemplateOutlet="gallery" />
        } @else {
        @for (section of sections(); track section.key) {
          <section class="ios-section">
            @if (section.name !== null) {
              <div class="ios-section__head"><h2>{{ section.name }}</h2><span class="ios-section__trail">{{ section.count }}</span></div>
            }
            <div class="ios-group ios-group--thumbs">
              @for (group of section.groups; track group.key) {
                <ng-container *ngTemplateOutlet="phoneGroup; context: { $implicit: group }" />
              }
            </div>
          </section>
        } @empty {
          @if (loadError(); as error) {
            <app-load-error [message]="error" [busy]="loading()" (retry)="reload()" />
          } @else if (loading()) {
            <app-skeleton kind="group" [rows]="6" />
          } @else if (products().length) {
            <div class="ios-empty">
              <span class="ios-empty__icon"><app-icon name="search" [size]="26" /></span>
              <p class="ios-empty__title">Geen producten gevonden</p>
              <p class="ios-empty__text">Pas je zoekopdracht of filters aan.</p>
              <button class="ios-capsule ios-capsule--tinted" type="button" (click)="resetFilters()">Filters wissen</button>
            </div>
          } @else if (!demoGroups().length) {
            <div class="ios-empty">
              <span class="ios-empty__icon"><app-icon name="products" [size]="26" /></span>
              <p class="ios-empty__title">Nog geen producten</p>
              <p class="ios-empty__text">Voeg je eerste product toe; kleuren en maten hang je daarna aan de reeks.</p>
              <a class="ios-capsule ios-capsule--tinted" routerLink="/products/new">+ Nieuw product</a>
            </div>
          }
        }

        @if (demoGroups().length && !loading()) {
          <section class="ios-section plp-demo">
            <button class="ios-section__head plp-demo__head" type="button" [attr.aria-expanded]="showDemoFold()" (click)="demoOpen.set(!showDemoFold())">
              <h2>Demoproducten</h2>
              <span class="ios-section__trail">{{ demoCount() }} <app-icon class="plp-demo__chev" [class.plp-demo__chev--open]="showDemoFold()" name="chevron-down" [size]="14" /></span>
            </button>
            @if (showDemoFold()) {
              <div class="ios-group ios-group--thumbs">
                @for (group of demoGroups(); track group.key) {
                  <ng-container *ngTemplateOutlet="phoneGroup; context: { $implicit: group }" />
                }
              </div>
            }
          </section>
        }
        }
        </div>
        @if (split()) { <ng-container *ngTemplateOutlet="inspector" /> }
      </div>
    }

    <ng-template #displaySwitch>
      <button type="button" class="pl-display pl-density" title="Compacte weergave" aria-label="Compacte weergave"
              [attr.aria-pressed]="layout.compact()" (click)="layout.toggleDensity()">
        <app-icon name="density" [size]="17" />
      </button>
      <button class="pl-display" type="button" [attr.aria-label]="photos() ? 'Toon lijst' : 'Toon fotoweergave'"
              [title]="photos() ? 'Toon lijst' : 'Toon fotoweergave'" [attr.aria-pressed]="photos()" (click)="changeDisplay()">
        <app-icon [name]="photos() ? 'list' : 'grid'" [size]="17" />
      </button>
    </ng-template>

    <ng-template #gallery>
      <div class="pl-gallery">
        @for (group of groups(); track group.key) {
          <button type="button" class="pl-tile" (click)="inspect(group)" [class.pl-chosen]="split() && currentGroup()?.key === group.key"
                  [attr.aria-haspopup]="split() ? null : 'dialog'">
            <span class="pl-art">
              @if (group.photo) { <img [appAuthSrc]="group.photo" alt="" loading="lazy" /> }
              @else { <app-icon name="image" [size]="26" /> }
              @if (group.products.length > 1) { <small>{{ group.products.length }} varianten</small> }
            </span>
            <strong>{{ group.name }}@if (groupAllDemo(group)) { <small> · demo</small> }</strong>
            <span class="pl-facts">
              @if (salesPrice(group.lead); as price) { <b>{{ price | eur }}{{ group.priceVaries ? ' ≠' : '' }}</b> }
              <span>{{ stockLabel(group.stock) }} op voorraad</span>
            </span>
          </button>
        }
      </div>
    </ng-template>
    <ng-template #detail let-group let-product="product">
          <div class="pl-preview">
            @if (salesPhotoUrl(product); as url) { <img class="pl-preview__art" [appAuthSrc]="url" [alt]="product.name" /> }
            <div class="pl-variant-list">
              @for (choice of group.products; track choice.id) {
                <button class="pl-variant" type="button" [attr.aria-pressed]="choice === product" (click)="chooseVariant(choice)">
                  @if (salesPhotoUrl(choice); as url) { <img [appAuthSrc]="url" alt="" /> }
                  <span>{{ choice.colour || choice.name }}<small>{{ choice.sku }}</small></span>
                </button>
              }
            </div>
            <div class="pl-facts">
              <span>{{ stockLabel(stockOf(product)) }} op voorraad</span>
              @if (salesPrice(product); as price) { <b>{{ price | eur }} per {{ salesUnit(product).singular }}</b> }
            </div>
            @if (incomingFor(product); as incoming) { <app-incoming-pill [value]="incoming" /> }
          </div>
    </ng-template>
    <ng-template #actions let-product>
          <div class="pl-preview__actions">
            <a class="btn" [routerLink]="['/products', product.id, 'edit']">Bewerken</a>
            <a class="btn btn--primary" [routerLink]="['/products', product.id]">Open product</a>
          </div>
    </ng-template>
    <ng-template #inspector>
      @if (currentGroup(); as group) {
        @if (currentProduct(); as product) {
          <aside #inspectorPane class="pl-inspector" aria-label="Productdetails" [attr.tabindex]="duoSide() ? 0 : null">
            <div class="pl-inspector__title">
              <h2>{{ group.name }}</h2>
              @if (desktop.active() && !photos()) {
                <button type="button" class="wk-btn wk-btn--icon" (click)="inspectTable.set(false)" aria-label="Detailpaneel sluiten"><app-icon name="close" [size]="16" /></button>
              }
            </div>
            <ng-container *ngTemplateOutlet="detail; context: { $implicit: group, product: product }" />
            @if (purchasePrice(product); as cost) {
              <div class="pl-facts"><span>Kostprijs</span><b>{{ cost | eur }}</b></div>
            }
            @if (marginFor(product); as margin) {
              <div class="pl-facts"><span>Marge per {{ salesUnit(product).singular }}</span><b>{{ margin.eur | eur }} · {{ margin.pct }}%</b></div>
            }
            <ng-container *ngTemplateOutlet="actions; context: { $implicit: product }" />
          </aside>
        }
      }
    </ng-template>
    @if (!split() && preview(); as group) {
      @if (previewProduct(); as product) {
        <app-sheet [title]="group.name" [backdropCloses]="true" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="preview.set(null)">
          <div body><ng-container *ngTemplateOutlet="detail; context: { $implicit: group, product: product }" /></div>
          <div foot style="display:contents"><ng-container *ngTemplateOutlet="actions; context: { $implicit: product }" /></div>
        </app-sheet>
      }
    }

    <ng-template #phoneGroup let-group>
      @if (group.products.length === 1) {
        <ng-container *ngTemplateOutlet="phoneRow; context: { $implicit: group.products[0], nested: false }" />
      } @else {
        <!-- The series head folds its colours open in place; the whole row is the toggle. -->
        @let onway = groupIncoming(group);
        <button class="plp-row plp-head" type="button" [class.plp-head--open]="isOpen(group)"
                [attr.aria-expanded]="isOpen(group)" (click)="toggle(group)">
          @if (group.photo) {
            <img class="ios-thumb" [appAuthSrc]="group.photo" [alt]="group.name" draggable="false" />
          } @else {
            <span class="ios-thumb plp-thumb--empty" aria-hidden="true">◈</span>
          }
          <span class="plp-body">
            <span class="plp-name">{{ group.name }}</span>
            <span class="plp-meta">
              <span>{{ groupSummary(group) }}</span>
              @if (group.colours.length) {
                <span class="plp-dots" aria-hidden="true">
                  @for (colour of group.colours.slice(0, 8); track colour.name) {
                    <i [style.background]="colour.hex || 'var(--surface-2)'" [class.plp-dot--empty]="!colour.hex"></i>
                  }
                  @if (group.colours.length > 8) { <small>+{{ group.colours.length - 8 }}</small> }
                </span>
              }
              <app-icon class="plp-chev" name="chevron-down" [size]="14" />
            </span>
            @if (groupAllDemo(group) || groupAttention(group)) {
              <span class="plp-chips-line">
                @if (groupAllDemo(group)) { <span class="plp-chip plp-chip--demo">demo</span> }
                @if (groupAttention(group); as attention) { <span class="plp-chip" [attr.title]="groupTooltip(group)">{{ attention }}</span> }
              </span>
            }
            <span class="plp-price">
              @if (salesPrice(group.lead); as price) {
                <span class="plp-nw"><b>{{ price | eur }}</b>@if (group.priceVaries) {<i class="plp-varies" title="Verschilt per variant">≠</i>} per {{ salesUnit(group.lead).singular }}</span>
              } @else { <span>Nog geen prijs</span> }
              @if (purchasePrice(group.lead); as cost) {
                · <span class="plp-nw">kost {{ cost | eur }}@if (group.costVaries) {<i class="plp-varies" title="Verschilt per variant">≠</i>}</span>
              }
            </span>
          </span>
          <span class="plp-end" [attr.aria-label]="endLabel(group.stock, group.lead, onway)">
            <strong [class.zero]="!group.stock">{{ stockLabel(group.stock) }}</strong>
            <small>{{ group.stock === 1 ? salesUnit(group.lead).singular : salesUnit(group.lead).plural }}</small>
            @if (onway) { <app-incoming-pill variant="phone" [value]="onway" [strong]="!group.stock" /> }
          </span>
        </button>
        @if (isOpen(group)) {
          @for (product of group.products; track product.id) {
            <ng-container *ngTemplateOutlet="phoneRow; context: { $implicit: product, nested: true }" />
          }
        }
      }
    </ng-template>

    <ng-template #phoneRow let-product let-nested="nested">
      @let onway = incomingFor(product);
      <div class="swipe plp-swipe" [class.plp-swipe--nested]="nested"
           [class.swipe--open]="swiped() === product.id"
           [class.swipe--dragging]="draggingProductId() === product.id"
           [style.--swipe-offset]="draggingProductId() === product.id ? swipeOffset() + 'px' : null"
           [animate.enter]="nested ? 'mo-enter' : ''" [animate.leave]="removingId() === product.id ? 'mo-leave' : ''">
        <a class="swipe__row plp-row" [class.plp-row--nested]="nested" [class.plp-row--inactive]="!product.active"
           [routerLink]="split() ? null : ['/products', product.id]"
           [class.pl-chosen]="split() && currentProduct()?.id === product.id"
           [attr.role]="split() ? 'button' : null" [attr.tabindex]="split() ? 0 : null"
           [attr.aria-pressed]="split() ? currentProduct()?.id === product.id : null"
           (keydown.enter)="split() && selectRow($event, product)"
           (keydown.space)="split() && selectRow($event, product)"
           (pointerdown)="startSwipe($event, product)"
           (pointermove)="moveSwipe($event, product)"
           (pointerup)="finishSwipe($event)"
           (pointercancel)="cancelSwipe($event)"
           (dragstart)="$event.preventDefault()"
           (click)="selectRow($event, product)">
          @if (salesPhotoUrl(product); as photo) {
            <img class="ios-thumb" [class.ios-thumb--sm]="nested" [appAuthSrc]="photo" [alt]="product.name" draggable="false" />
          } @else {
            <span class="ios-thumb plp-thumb--empty" [class.ios-thumb--sm]="nested" aria-hidden="true">◈</span>
          }
          <span class="plp-body">
            @if (nested) {
              <span class="plp-name plp-name--variant">
                @if (colourHex(product); as hex) { <i class="plp-cdot" [style.background]="hex" aria-hidden="true"></i> }
                {{ variantLabel(product) || product.name }}
              </span>
              <span class="plp-meta mono">{{ product.sku || 'Geen SKU' }}</span>
            } @else {
              <span class="plp-name">{{ product.name }}</span>
              <span class="plp-meta">{{ productMeta(product) }}</span>
            }
            @if (product.demo || attentionLabel(product, nested)) {
              <span class="plp-chips-line">
                @if (product.demo) { <span class="plp-chip plp-chip--demo">demo</span> }
                @if (attentionLabel(product, nested); as attention) {
                  <span class="plp-chip" [class.plp-chip--muted]="!product.active"
                        [attr.title]="product.active ? issueTooltip(product, nested) : null">{{ attention }}</span>
                }
              </span>
            }
            <span class="plp-price">
              @if (salesPrice(product); as price) { <span class="plp-nw"><b>{{ price | eur }}</b> per {{ salesUnit(product).singular }}</span> } @else { <span>Nog geen prijs</span> }
              @if (purchasePrice(product); as cost) { · <span class="plp-nw">kost {{ cost | eur }}</span> }
            </span>
          </span>
          <span class="plp-end" [attr.title]="stockBreakdown(product)"
                [attr.aria-label]="endLabel(stockOf(product), product, onway)">
            <strong [class.zero]="!stockOf(product)">{{ stockLabel(stockOf(product)) }}</strong>
            <small>{{ stockOf(product) === 1 ? salesUnit(product).singular : salesUnit(product).plural }}</small>
            @if (onway) { <app-incoming-pill variant="phone" [value]="onway" [strong]="!stockOf(product)" /> }
          </span>
        </a>
        <button class="swipe__delete" type="button"
                [disabled]="deleting() !== null"
                [attr.aria-label]="'Product ' + product.name + ' verwijderen'"
                [attr.title]="'Product verwijderen'"
                (focus)="revealDelete(product.id)"
                (keydown.escape)="closeDelete($event)"
                (click)="remove(product)">
          <app-icon name="trash" [size]="20" />
        </button>
      </div>
    </ng-template>

    <app-quick-add place="products" />

    @if (exportOpen()) {
      <app-product-export-sheet [availableProducts]="!loading() && !loadError() ? products() : null"
                              [availableFamilies]="!familyLoading() && !familyLoadError() ? families() : null" (closed)="exportOpen.set(false)" />
    }
    @if (deskMenu(); as menu) {
      <app-context-menu [title]="menu.title" [variant]="closedDuo() ? 'ios' : 'default'" [anchor]="menu.at" [items]="menu.items"
                        (pick)="pickDeskMenu($event)" (closed)="deskMenu.set(null)" />
    }
    @if (filterSheetOpen()) {
      <app-sheet variant="ios" title="Filters en volgorde" (closed)="filterSheetOpen.set(false)">
        <div body class="plp-sheet">
          <section class="ios-section">
            <div class="ios-section__head"><h2>Publicatie</h2></div>
            <div class="ios-group" role="radiogroup" aria-label="Publicatie">
              @for (option of statusOptions; track option.key) {
                <button class="ios-cell" type="button" role="radio" [attr.aria-checked]="statusFilter() === option.key"
                        [disabled]="familyLoadError() && option.key !== 'ALL'" (click)="statusFilter.set(option.key)">
                  <span class="ios-cell__body"><span class="ios-cell__title">{{ option.label }}</span></span>
                  @if (statusFilter() === option.key) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                </button>
              }
            </div>
          </section>
          <section class="ios-section">
            <div class="ios-section__head"><h2>Volgorde</h2></div>
            <div class="ios-group" role="radiogroup" aria-label="Volgorde">
              @for (option of sortOptions(); track option.key) {
                <button class="ios-cell" type="button" role="radio" [attr.aria-checked]="sortKey() === option.key" (click)="sortKey.set(option.key)">
                  <span class="ios-cell__body"><span class="ios-cell__title">{{ option.label }}</span></span>
                  @if (sortKey() === option.key) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                </button>
              }
            </div>
          </section>
        </div>
        <div foot style="display:contents">
          @if (sheetFilterCount()) { <button class="btn" type="button" (click)="clearSheetFilters()">Filters wissen</button> }
          <span class="spacer"></span>
          <button class="btn btn--primary" type="button" (click)="filterSheetOpen.set(false)">
            Toon {{ filtered().length }} {{ filtered().length === 1 ? 'product' : 'producten' }}
          </button>
        </div>
      </app-sheet>
    }
    <!-- The list's partial arrives with this lazy chunk (see ProductListStyles). -->
    <app-grid-columns #columnDialog [grid]="layout" />
    <app-product-list-styles />
  `,
})
export class ProductList implements ProductListTableHost {
  private readonly catalog = inject(CatalogApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly ui = inject(Ui);
  /** Thumbnails follow the Hoofdfoto rule, the same photo quotes and invoices print. */
  readonly salesPhotoUrl = salesPhotoUrl;
  /** What each price is for: "per diamant", "per display". */
  readonly salesUnit = productSalesUnit;

  readonly photos = signal(this.photoPreference());
  readonly preview = signal<ProductGroup | null>(null);
  private readonly duo = inject(DuoCanvas);
  readonly closedDuo = this.duo.closed;
  protected readonly duoSide = computed(() => this.duo.pose() === 'side');
  protected readonly hybrid = this.duo.hybrid;
  private readonly chipEnd = viewChild<ElementRef<HTMLElement>>('chipEnd');
  private readonly selectedId = signal<number | null>(null);
  readonly inspectTable = signal(false);
  private readonly ledgerScroll = viewChild<ElementRef<HTMLElement>>('ledgerScroll');
  private readonly register = viewChild<ElementRef<HTMLElement>>('register');
  private readonly inspectorPane = viewChild<ElementRef<HTMLElement>>('inspectorPane');
  marginFor(product: Product) { return productMargin(this.salesPrice(product), this.purchasePrice(product)); }
  readonly split = computed(() => this.duoSide() || (this.desktop.active() && this.full() && this.photos()));
  readonly currentGroup = computed(() => {
    const id = this.selectedId();
    return this.groups().find(g => g.products.some(p => p.id === id)) ?? (this.photos() ? this.groups()[0] : this.sections()[0]?.groups[0]) ?? this.groups()[0] ?? null;
  });
  readonly currentProduct = computed(() => {
    const group = this.currentGroup();
    return group?.products.find(p => p.id === this.selectedId()) ?? group?.lead ?? null;
  });
  readonly previewProduct = computed(() => {
    const group = this.preview();
    return group?.products.find(product => product.id === this.selectedId()) ?? group?.lead ?? null;
  });
  inspect(group: ProductGroup): void {
    this.chooseVariant(group.lead);
    if (!this.split()) this.preview.set(group);
  }
  chooseVariant(product: Product): void { this.selectedId.set(product.id); }
  selectRow(event: Event, product: Product): void {
    this.blockWhenSwiped(event, product.id);
    if (event.defaultPrevented || !this.split()) return;
    event.preventDefault();
    this.chooseVariant(product);
  }
  readonly layout = new GridLayout('erp.product.columns', [
    { id: 'stock', label: 'Voorraad', width: 100, min: 84 },
    { id: 'arrival', label: 'Onderweg', width: 124, min: 102 },
    { id: 'cost', label: 'Kostprijs', width: 92, min: 82 },
    { id: 'price', label: 'Catalogusprijs', width: 122, min: 116 },
    { id: 'margin', label: 'Marge', width: 70, min: 64 },
    { id: 'publication', label: 'Publicatie', width: 120, min: 108 },
  ]);
  readonly columnStyles = computed(() => {
    const css: Record<string, string> = {};
    if (!this.layout.customized()) return css;
    const columns = this.layout.visible();
    css['--tracks'] = ['40px', 'minmax(174px, 1fr)', ...columns.map(c => c.width + 'px'), '32px'].join(' ');
    css['--min-table'] = (278 + columns.reduce((n, c) => n + c.width, 0) + (columns.length + 2) * 12) + 'px';
    this.layout.columns().forEach((col, rank) => {
      css['--rank-' + col.id] = String(rank + 1);
      css['--display-' + col.id] = col.hidden ? 'none' : 'grid';
    });
    return css;
  });
  private photoPreference(): boolean {
    try { return localStorage.getItem('erp.product.display') === 'photos'; } catch { return false; }
  }
  changeDisplay(): void {
    this.photos.update(v => !v);
    try { localStorage.setItem('erp.product.display', this.photos() ? 'photos' : 'list'); } catch { /* session only */ }
  }

  readonly desktop = inject(DesktopViewport);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(HostBridge);
  private readonly listElement = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Desk widths: the table from 900, the full column set and the category chips from 1360. */
  readonly wide = this.media('(min-width: 900px)');
  readonly full = this.media('(min-width: 1360px)');
  /** From 1180 the search rests wide enough for the full placeholder; below it the shorter one (colour search still works). */
  readonly roomy = this.media('(min-width: 1180px)');

  readonly query = signal('');
  /** The search as the address bar has it: written 300 ms after the typing stops. */
  private readonly urlQuery = signal('');
  private queryTimer: ReturnType<typeof setTimeout> | null = null;
  readonly categoryFilter = signal<ListCategory>(null);
  readonly statusFilter = signal<ListStatus>('ALL');
  readonly sortKey = signal<SortKey>('STOCK_SMART');
  readonly statusOptions = STATUS_OPTIONS;
  readonly filterSheetOpen = signal(false);
  readonly studioEnabled = studioEnabled;
  readonly hostPage: HostPageInput = {
    accessory: { id: 'nav:/products/new', label: 'Product', icon: 'plus', prominent: true },
    actions: [
      { id: 'nav:/stock', label: 'Voorraad', icon: 'stock' },
      ...(studioEnabled ? [{ id: 'nav:/products/fotos-4k', label: '4K-foto’s', icon: 'media' }] : []),
      { id: 'export', label: 'Exporteren', icon: 'download' },
    ],
    titleMenu: 'auto',
  };

  hostAction(event: HostActionEvent): void {
    if (event.id === 'export') this.exportOpen.set(true);
  }
  /** The row being deleted: only that one leaves with motion, never rows a filter hides. */
  readonly removingId = signal<number | null>(null);
  readonly filtersOpen = signal(false);
  readonly exportOpen = signal(false);
  /** How many of category, status and sorting stand off their default. */
  readonly activeFilterCount = computed(() =>
    (this.categoryFilter() !== null ? 1 : 0)
    + (!this.familyLoadError() && this.statusFilter() !== 'ALL' ? 1 : 0)
    + (this.sortKey() !== 'STOCK_SMART' ? 1 : 0));
  readonly sortOptions = computed(() => SORT_OPTIONS);
  readonly sortLabel = computed(() =>
    this.sortOptions().find((option) => option.key === this.sortKey())?.label ?? SORT_OPTIONS[0].label);
  readonly loading = signal(true);
  /** The products or categories did not load: the list says so instead of a skeleton forever. */
  readonly loadError = signal<string | null>(null);
  readonly deleting = signal<number | null>(null);
  readonly swiped = signal<number | null>(null);
  readonly draggingProductId = signal<number | null>(null);
  readonly swipeOffset = signal(0);

  private pointerSwipe: ProductSwipe | null = null;
  private swipeHandled = false;
  private swipeResetTimer: ReturnType<typeof setTimeout> | null = null;

  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  private readonly categoryMap = computed(() =>
    new Map(this.categories().map((category) => [category.id, category])));
  readonly families = signal<ProductFamily[]>([]);
  readonly familyLoading = signal(true);
  readonly familyLoadError = signal(false);
  private readonly familyMap = computed(() =>
    new Map(this.families().filter((family) => family.id !== null)
      .map((family) => [family.id!, family])));

  constructor() {
    // The marker follows asynchronous category/count changes and the optional Aandacht chip.
    afterRenderEffect((cleanup) => {
      const end = this.chipEnd()?.nativeElement;
      const row = end?.parentElement;
      if (!end || !row || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(([entry]) => {
        row.classList.toggle('plp-chips--more', !entry.isIntersecting);
      }, { root: row });
      observer.observe(end);
      cleanup(() => {
        observer.disconnect();
        row.classList.remove('plp-chips--more');
      });
    });
    // When the same selection moves into the inspector, discard its old modal.
    effect(() => { if (this.split()) this.preview.set(null); });
    /* Names the unit under each price ("per diamant"); "per stuk" until it arrives. */
    void this.catalog.unitNames().catch(() => undefined);
    /* The list opens as the address says (back from a product restores it), then writes every change back. */
    this.openAs(readListQuery(this.route.snapshot.queryParams));
    this.keepLedgerPosition();
    if (this.route.snapshot.queryParamMap.has('q')) this.releaseSearch();
    /* A query-only navigation reuses this list: the native host's open of /products?q=… onto it (a search hand-off;
       host-bridge-impl marks it nav 'replace') opens it as that address says again. */
    this.route.queryParams.pipe(
      filter((_, index) => index > 0 && (this.router.currentNavigation()?.extras.info as { nav?: string } | undefined)?.nav === 'replace'),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((params) => {
      this.openAs(readListQuery(params));
      if (params['q'] !== undefined) this.releaseSearch();
    });
    effect(() => {
      const search = this.addressSearch();
      untracked(() => this.writeUrl(search));
    });
    this.destroyRef.onDestroy(() => { if (this.queryTimer !== null) clearTimeout(this.queryTimer); });
    void this.load();
  }

  /** Resume only this history entry. The Duo scrollports also temporarily
   * disappear when the display folds. Keep their positions independently. */
  private keepLedgerPosition(): void {
    const navigation = this.router.currentNavigation();
    const saved = navigation?.extras.state?.['productLedger'];
    const sameList = navigation?.trigger === 'popstate' && saved && Number.isFinite(saved.top)
      && saved.query === this.addressSearch();
    const restoreTable = sameList && !saved.duo && this.desktop.active() && this.wide() && !this.photos();
    const restoreDuo = sameList && saved.duo && this.duoSide() && this.photos() === saved.photos;
    if (restoreTable || restoreDuo) {
      this.inspectTable.set(restoreTable && saved.inspect === true);
      this.selectedId.set(Number.isInteger(saved.product) ? saved.product : null);
      this.demoOpen.set(saved.demo !== false);
    }
    if (restoreTable) {
      let pending = true;
      afterRenderEffect(() => {
        const table = this.ledgerScroll()?.nativeElement;
        if (!pending || !table) return;
        pending = false;
        table.scrollTop = saved.top;
        table.scrollLeft = saved.left || 0;
      });
    }
    // Changing a product only resets the preview. Neither tapping a colour
    // nor unfolding a family should write to the list's scroll position.
    const listKey = computed(() => listQueryString({
      q: this.query(), category: this.categoryFilter(), status: this.statusFilter(), sort: this.sortKey(), open: [],
    }) + (this.photos() ? '#photos' : ''));
    const detailKey = computed(() => this.currentGroup()?.key ?? '');
    this.keepDuoPane(this.register, listKey, restoreDuo ? saved.top : 0);
    this.keepDuoPane(this.inspectorPane, detailKey, restoreDuo && Number.isFinite(saved.detail) ? saved.detail : 0);
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (!this.listElement.nativeElement.isConnected || !(event instanceof NavigationStart) || event.navigationTrigger !== 'imperative') return;
      const table = (this.duoSide() ? this.register() : this.ledgerScroll())?.nativeElement;
      if (!table || this.location.path().split('?')[0] !== '/products') return;
      const query = this.addressSearch();
      const productLedger = {
        top: table.scrollTop, left: table.scrollLeft, query, inspect: this.inspectTable(),
        product: this.selectedId(), demo: this.demoOpen(),
        ...(this.duoSide() ? { duo: true, photos: this.photos(), detail: this.inspectorPane()?.nativeElement.scrollTop } : {}),
      };
      this.location.replaceState('/products', query.slice(1), { ...this.location.getState() as object, productLedger });
    });
  }

  private keepDuoPane(element: () => ElementRef<HTMLElement> | undefined, key: () => string, top: number): void {
    let lastKey: string | undefined;
    afterRenderEffect(cleanup => {
      if (!this.duoSide() || this.loading()) return;
      const pane = element()?.nativeElement;
      if (!pane) return;
      const current = key();
      if (lastKey !== undefined && lastKey !== current) top = 0;
      lastKey = current;
      pane.scrollTop = top;
      const remember = () => { if (this.duoSide()) top = Math.max(0, pane.scrollTop); };
      pane.addEventListener('scroll', remember, { passive: true });
      cleanup(() => pane.removeEventListener('scroll', remember));
    });
  }

  /** The list as an address opens it; a typing timer still running cannot bring the earlier search back. */
  private openAs(state: ListState): void {
    if (this.queryTimer !== null) { clearTimeout(this.queryTimer); this.queryTimer = null; }
    this.query.set(state.q);
    this.urlQuery.set(state.q);
    this.categoryFilter.set(state.category);
    this.statusFilter.set(state.status);
    this.sortKey.set(state.sort);
    this.openOverrides.set(new Map(state.open.map((key) => [key, true])));
  }

  /** The list's state as its address carries it (writeUrl). */
  private addressSearch(): string {
    return listQueryString({
      q: this.urlQuery(),
      category: this.categoryFilter(),
      status: this.familyLoadError() ? 'ALL' : this.statusFilter(),
      sort: this.sortKey(),
      open: [...this.openOverrides()].filter(([, open]) => open).map(([key]) => key),
    });
  }

  /**
   * In the native host the router's own URL lets go of ?q= once the list has read it, as soon as the navigation that
   * brought it has ended. The host compares a search hand-off with the page's url, which is router.url, and writeUrl's
   * replaceState never moves it: after the field was cleared or retyped, 'Producten: "…"' with the text the router still
   * had was 'already there' and did nothing. The address keeps q (written again after the replace), so Terug still opens
   * the list with its search. Never inside the navigation that is still activating: a Terug's pop would be lost.
   */
  private releaseSearch(): void {
    if (!this.host.present) return;
    const id = this.router.currentNavigation()?.id;
    const release = (): void => {
      const running = this.router.currentNavigation();
      if ((running && running.id !== id) || this.router.url.split('?')[0] !== '/products') return;
      if (!this.router.parseUrl(this.router.url).queryParamMap.has('q')) return;
      void this.router.navigate([], { relativeTo: this.route, queryParams: { q: null }, queryParamsHandling: 'merge', replaceUrl: true })
        .then((done) => { if (done) this.writeUrl(this.addressSearch()); });
    };
    if (id === undefined) { queueMicrotask(release); return; }
    /* By hand rather than with take(1): that operator alone reshuffled the lazy chunks (+3 kB, the Kosten and Verkoop screens). */
    const ended = this.router.events.subscribe((event) => {
      if (!(event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) || event.id !== id) return;
      ended.unsubscribe();
      if (event instanceof NavigationEnd) queueMicrotask(release);
    });
    this.destroyRef.onDestroy(() => ended.unsubscribe());
  }

  private media(query: string) {
    const matches = signal(false);
    const list = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
    if (list) {
      matches.set(list.matches);
      const change = (event: MediaQueryListEvent) => matches.set(event.matches);
      list.addEventListener('change', change);
      this.destroyRef.onDestroy(() => list.removeEventListener('change', change));
    }
    return matches.asReadonly();
  }

  /* ---- the desk subbar and its menus ---- */
  readonly deskMenu = signal<{ kind: 'category' | 'status' | 'sort'; title: string; at: MenuPoint; items: ContextMenuItem[] } | null>(null);
  /** Below 1360, or with more than five categories, the chips fold into one "Categorie ▾". */
  readonly categoriesFolded = computed(() => !this.full() || this.categoryChips().filter((chip) => chip.id !== 'none').length > 5);
  /**
   * "Alle" counts every product, as the subtitle and "x van y" do (demo
   * pieces included). A category chip counts its products outside the
   * Demoproducten fold, so a category of demo pieces alone gets no chip.
   */
  readonly chipTotal = computed(() => this.products().length);
  readonly categoryChipLabel = computed(() => {
    const category = this.categoryFilter();
    if (category === null) return 'Categorie';
    return this.categoryChips().find((chip) => chip.id === category)?.label ?? 'Categorie';
  });
  readonly statusChipLabel = computed(() => {
    const status = this.statusFilter();
    return status === 'ALL' || status === 'NEEDS_WORK' ? 'Publicatie' : STATUS_OPTIONS.find((option) => option.key === status)?.label ?? 'Publicatie';
  });
  readonly sortButton = computed(() => sortButtonLabel(this.sortKey()));

  openMenu(kind: 'category' | 'status' | 'sort', event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = { x: kind === 'sort' ? box.right : box.left, y: box.bottom + 6 };
    if (kind === 'category') {
      this.deskMenu.set({ kind, at, title: 'Categorie', items: [
        { id: 'all', label: `Alle categorieën · ${this.chipTotal()}`, checked: this.categoryFilter() === null },
        ...this.categoryChips().map((chip) => ({ id: String(chip.id), label: `${chip.label} · ${chip.count}`, checked: this.categoryFilter() === chip.id })),
      ] });
    } else if (kind === 'status') {
      this.deskMenu.set({ kind, at, title: 'Publicatie', items: STATUS_OPTIONS.map((option) => ({
        id: option.key, label: option.label, checked: this.statusFilter() === option.key || (option.key === 'ALL' && this.statusFilter() === 'NEEDS_WORK'),
      })) });
    } else {
      this.deskMenu.set({ kind, at, title: 'Volgorde', items: SORT_OPTIONS.map((option) => ({ id: option.key, label: option.label, checked: this.sortKey() === option.key })) });
    }
  }

  pickDeskMenu(item: ContextMenuItem): void {
    const menu = this.deskMenu();
    this.deskMenu.set(null);
    if (!menu) return;
    if (menu.kind === 'category') this.setCategory(item.id === 'all' ? null : item.id === 'none' ? 'none' : Number(item.id));
    else if (menu.kind === 'status') this.statusFilter.set(item.id as ListStatus);
    else this.sortKey.set(item.id as ListSort);
  }

  setSort(sort: ListSort): void {
    this.sortKey.set(sort);
  }

  toggleDemo(): void {
    this.demoOpen.set(!this.showDemoFold());
  }

  /** Esc in the search clears it first; a second Esc leaves the field. */
  clearSearch(event: Event): void {
    if (!this.query()) { (event.target as HTMLElement).blur(); return; }
    event.preventDefault();
    this.setQuery('');
  }

  /** '/' focuses the search (until the shell listens for it everywhere). */
  onDocumentKey(event: KeyboardEvent): void {
    if (!this.listElement.nativeElement.isConnected || event.key !== '/' || !this.desktop.active()) return;
    const context = keyContext(event, null);
    if (context.typing || context.overlayOpen || context.mod) return;
    const field = document.querySelector<HTMLInputElement>('app-product-list [data-page-search]');
    if (!field) return;
    event.preventDefault();
    field.focus();
  }

  familyKnown(): boolean {
    return !this.familyLoading() && !this.familyLoadError();
  }

  /** Location.replaceState: no history entry and no navigation, only while the list is the screen. */
  private writeUrl(search: string): void {
    const [path, current = ''] = this.location.path().split('?');
    if (path !== '/products' || !this.router.url.startsWith('/products')) return;
    if ((current ? `?${current}` : '') === search) return;
    this.location.replaceState('/products', search.slice(1), this.location.getState());
  }

  setQuery(value: string): void {
    this.query.set(value);
    if (this.queryTimer !== null) clearTimeout(this.queryTimer);
    this.queryTimer = setTimeout(() => { this.queryTimer = null; this.urlQuery.set(value); }, 300);
  }

  protected revealChip(event: FocusEvent): void {
    if (!this.hybrid() || !(event.target instanceof HTMLElement)) return;
    event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  setCategory(category: ListCategory): void {
    this.categoryFilter.set(category);
  }

  /** Aandacht and the Publicatie choice set the same filter: one replaces the other. */
  toggleAttention(): void {
    this.statusFilter.set(this.statusFilter() === 'NEEDS_WORK' ? 'ALL' : 'NEEDS_WORK');
  }

  /** The phone filter badge: publication (other than Aandacht, which has its chip) and order off their default. */
  readonly sheetFilterCount = computed(() =>
    (!this.familyLoadError() && this.statusFilter() !== 'ALL' && this.statusFilter() !== 'NEEDS_WORK' ? 1 : 0)
    + (this.sortKey() !== 'STOCK_SMART' ? 1 : 0));

  clearSheetFilters(): void {
    if (this.statusFilter() !== 'NEEDS_WORK') this.statusFilter.set('ALL');
    this.sortKey.set('STOCK_SMART');
  }

  /** "78 producten · 30 reeksen": reeksen are series of two or more; empty while loading. */
  readonly listSubtitle = computed(() => {
    if (this.loading() || this.loadError()) return '';
    if (this.closedDuo() && this.hasFilters()) return `${this.filtered().length} van ${this.products().length} producten`;
    const families = new Map<number, number>();
    for (const product of this.products()) {
      if (product.familyId != null) families.set(product.familyId, (families.get(product.familyId) ?? 0) + 1);
    }
    const series = [...families.values()].filter((count) => count >= 2).length;
    const count = this.products().length;
    return `${count} product${count === 1 ? '' : 'en'}${series ? ` · ${series} reeks${series === 1 ? '' : 'en'}` : ''}`;
  });

  /** The category chips with their product counts, in the categories' own order; "Zonder categorie" when any. */
  readonly categoryChips = computed(() => {
    const counts = new Map<number | null, number>();
    for (const product of this.products()) {
      if (product.demo) continue;
      const id = product.categoryId ?? null;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const chips: { key: string; id: ListCategory; label: string; count: number }[] = this.categories()
      .filter((category) => category.id !== null && counts.has(category.id))
      .map((category) => ({ key: `c${category.id}`, id: category.id!, label: category.name, count: counts.get(category.id!) ?? 0 }));
    if (counts.has(null)) chips.push({ key: 'none', id: 'none', label: 'Zonder categorie', count: counts.get(null) ?? 0 });
    return chips;
  });

  /**
   * Aandacht: the rows (series heads and single products, demo excluded) the
   * NEEDS_WORK filter shows with today's category and search; null while the
   * publication state is not known.
   */
  readonly attentionCount = computed<number | null>(() => {
    if (this.familyLoading() || this.familyLoadError()) return null;
    const groups = new Map<string, boolean>();
    for (const product of this.products()) {
      if (!this.passes(product, this.categoryFilter(), this.query().toLowerCase().trim(), 'NEEDS_WORK')) continue;
      const key = product.familyId == null ? `p${product.id}` : `f${product.familyId}`;
      groups.set(key, (groups.get(key) ?? true) && !!product.demo);
    }
    return [...groups.values()].filter((allDemo) => !allDemo).length;
  });

  /** What a series has coming: its colours together, as one status. */
  groupIncoming(group: ProductGroup): Incoming | null {
    return this.groupIncomingByKey().get(group.key) ?? null;
  }

  /** The end column read aloud: "6.000 bowls, +15.000 Onderweg, verwacht 20/12/2026". */
  endLabel(stock: number, product: Product, onway: Incoming | null): string {
    const unit = this.salesUnit(product);
    const parts = [`${this.stockLabel(stock)} ${stock === 1 ? unit.singular : unit.plural}`];
    if (onway) parts.push(onway.label);
    return parts.join(', ');
  }

  /** A loose product's line under its name: "{kleur} · {SKU}". */
  productMeta(product: Product): string {
    return [this.variantLabel(product), product.sku || 'Geen SKU'].filter(Boolean).join(' · ');
  }

  reload(): void {
    if (!this.loading()) void this.load();
  }

  private async load(): Promise<void> {
    /* The rows paint as soon as the products are set, and the families name
       and group them; so the products wait for the families and the list
       shows once, with the right names. A failed family request still lets
       the list through, with the retry beside it. */
    this.loading.set(true);
    this.loadError.set(null);
    let products: Product[];
    let categories: Category[];
    try {
      [products, categories] = await Promise.all([
        this.catalog.products(),
        this.catalog.categories(),
        this.loadFamilies(),
      ]);
    } catch (failure: unknown) {
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
      this.loading.set(false);
      return;
    }
    this.products.set(products);
    this.categories.set(categories);
    /* Stock per location arrives beside the products; until then the
       product's own figure (the warehouse) stands in. */
    void Promise.all([this.catalog.stockLevels(), this.catalog.stockLocations()])
      .then(([levels, locations]) => {
        this.levels.set(levels);
        this.locationNames.set(new Map(locations.filter((l) => l.id !== null).map((l) => [l.id!, l.name])));
        this.activeLocations.set(locations.filter((l) => l.active && l.id !== null).sort((a, b) => a.position - b.position));
      })
      .catch(() => undefined);
    this.loadIncoming();
    this.loading.set(false);
  }

  /** What is coming per product; a failure says so with a retry and keeps what the list already had. */
  private loadIncoming(): void {
    this.incomingLoading.set(true);
    void this.sourcing.incomingStock()
      .then((expected) => {
        this.expected.set(new Map(expected.map((item) => [item.productId, item])));
        this.incomingFailed.set(false);
      })
      .catch(() => this.incomingFailed.set(true))
      .finally(() => this.incomingLoading.set(false));
  }

  retryIncoming(): void {
    if (!this.incomingLoading()) this.loadIncoming();
  }

  async retryFamilies(): Promise<void> {
    if (!this.familyLoading()) await this.loadFamilies();
  }

  private async loadFamilies(): Promise<void> {
    this.familyLoading.set(true);
    this.familyLoadError.set(false);
    try {
      this.families.set(await this.catalog.productFamilies({ maxAgeMs: 20_000 }));
    } catch {
      this.families.set([]);
      this.familyLoadError.set(true);
      this.statusFilter.set('ALL');
    } finally {
      this.familyLoading.set(false);
    }
  }

  readonly filtered = computed(() => {
    const needle = this.query().toLowerCase().trim();
    const category = this.categoryFilter();
    const status = this.familyLoadError() ? 'ALL' : this.statusFilter();
    return this.products().filter((product) => this.passes(product, category, needle, status));
  });

  /** One predicate for the list and for the Aandacht count, so the chip always equals the rows it shows. */
  private passes(product: Product, category: ListCategory, needle: string, status: ListStatus): boolean {
    if (category === 'none' ? product.categoryId != null : category !== null && product.categoryId !== category) return false;
    if (status === 'NEEDS_WORK' && (!product.active || !this.publicationIssues(product).length)) return false;
    if (status === 'WEBSITE'
        && (!this.publicationActive(product) || this.websiteStatus(product) !== 'PUBLISHED')) return false;
    if (status === 'ORDER_APP'
        && (!this.publicationActive(product) || this.orderAppStatus(product) !== 'PUBLISHED')) return false;
    if (status === 'INACTIVE' && product.active) return false;
    if (!needle) return true;
    /* Every typed word, in any order: "slim dome" finds "Rose Dome Slim 23 cm". */
    return matchesWords([
      product.sku, product.name, product.colour, product.variantSize,
      product.barcodeInner, product.barcodeOuter, product.hsCode,
      this.familyFor(product)?.name, this.familyFor(product)?.familyKey,
    ].join(' ').toLowerCase(), needle);
  }

  /**
   * Products folded per series. Search keeps a series open so the hit is
   * visible; a tap on the head overrides that for this visit.
   */
  private readonly openOverrides = signal<Map<string, boolean>>(new Map());

  readonly groups = computed<ProductGroup[]>(() => {
    const byKey = new Map<string, ProductGroup>();
    for (const product of this.filtered()) {
      const key = product.familyId == null ? `p${product.id}` : `f${product.familyId}`;
      let group = byKey.get(key);
      if (!group) {
        const family = this.familyFor(product);
        group = {
          key, family, name: family?.name || product.name, products: [], photo: null,
          colours: [], sizes: [], stock: 0, lead: product, priceVaries: false, costVaries: false,
        };
        byKey.set(key, group);
      }
      group.products.push(product);
      if (!group.photo) group.photo = salesPhotoUrl(product);
      const colour = product.colour?.trim();
      if (colour && !group.colours.some((item) => item.name === colour)) {
        group.colours.push({ name: colour, hex: this.colourHex(product) });
      }
      const size = product.variantSize?.trim();
      if (size && !group.sizes.includes(size)) group.sizes.push(size);
      group.stock += this.stockOf(product);
    }
    const groups = [...byKey.values()];
    const compare = this.comparator();
    for (const group of groups) {
      group.products.sort(compare);
      /* The card's featured variant leads; otherwise the red one - the
         house colour - and failing that the series' first variant, not
         whichever happens to sort first. */
      const byPosition = [...group.products].sort((a, b) =>
        (a.variantPosition ?? Number.MAX_SAFE_INTEGER) - (b.variantPosition ?? Number.MAX_SAFE_INTEGER)
        || (a.id ?? 0) - (b.id ?? 0));
      group.lead = group.products.find((p) => p.id === group.family?.cardFeaturedProductId)
        ?? byPosition.find((p) => isRed(p.colour))
        ?? byPosition[0];
      group.photo = salesPhotoUrl(group.lead) ?? group.photo;
      group.priceVaries = group.products.some((p) => this.salesPrice(p) !== this.salesPrice(group.lead));
      group.costVaries = group.products.some((p) => this.purchasePrice(p) !== this.purchasePrice(group.lead));
    }
    return groups.sort((a, b) => this.compareGroups(a, b));
  });

  /** Fully-demo series and loose demo pieces live behind the fold at the bottom. */
  readonly demoGroups = computed(() => this.groups().filter((group) => this.groupAllDemo(group)));
  readonly demoOpen = signal(true);
  readonly showDemoFold = computed(() => this.demoOpen() || this.query().trim().length > 0);

  /** Alphabetical unless told otherwise; names compare the Belgian way (é, ij). */
  private comparator(): (a: Product, b: Product) => number {
    const text = (pick: (p: Product) => string | null | undefined, reverse = false) =>
      (a: Product, b: Product) => (reverse ? -1 : 1)
        * (pick(a) ?? '').localeCompare(pick(b) ?? '', 'nl', { numeric: true, sensitivity: 'base' });
    const num = (pick: (p: Product) => number | null, reverse = false) =>
      (a: Product, b: Product) => {
        const left = pick(a), right = pick(b);
        if (left === null && right === null) return 0;
        if (left === null) return 1;
        if (right === null) return -1;
        return (reverse ? -1 : 1) * (left - right);
      };
    /* The default reading order of a warehouse: what you can sell now on
       top (most first), then what is on the water, then the empty shelves,
       and demo pieces - not for sale - at the very bottom. */
    const tier = (p: Product) =>
      p.demo ? 3 : (this.stockOf(p) > 0 ? 0 : (this.incomingFor(p) ? 1 : 2));
    switch (this.sortKey()) {
      case 'STOCK_SMART': return (a, b) => tier(a) - tier(b)
        || (this.stockOf(b) - this.stockOf(a))
        || text((p) => p.name)(a, b);
      case 'NAME_DESC': return text((p) => p.name, true);
      case 'SKU': return text((p) => p.sku);
      case 'STOCK_DESC': return num((p) => this.stockOf(p), true);
      case 'STOCK_ASC': return num((p) => this.stockOf(p));
      case 'PRICE_ASC': return num((p) => this.salesPrice(p));
      case 'PRICE_DESC': return num((p) => this.salesPrice(p), true);
      case 'COST_ASC': return num((p) => this.purchasePrice(p));
      case 'COST_DESC': return num((p) => this.purchasePrice(p), true);
      default: return text((p) => p.name);
    }
  }

  /**
   * A series sorts by its best-placed variant, except by name, where the
   * series name counts - the variants share it anyway.
   */
  readonly demoCount = computed(() =>
    this.demoGroups().reduce((sum, group) => sum + group.products.length, 0));

  groupAllDemo(group: ProductGroup): boolean {
    return group.products.length > 0 && group.products.every((product) => product.demo);
  }

  private compareGroups(a: ProductGroup, b: ProductGroup): number {
    const key = this.sortKey();
    if (key === 'NAME_ASC' || key === 'NAME_DESC') {
      return (key === 'NAME_DESC' ? -1 : 1)
        * a.name.localeCompare(b.name, 'nl', { numeric: true, sensitivity: 'base' });
    }
    if (key === 'STOCK_SMART') {
      const tier = (g: ProductGroup) => g.products.every((p) => p.demo) ? 3
        : (g.stock > 0 ? 0 : (g.products.some((p) => this.incomingFor(p)) ? 1 : 2));
      return tier(a) - tier(b) || (b.stock - a.stock)
        || a.name.localeCompare(b.name, 'nl', { numeric: true, sensitivity: 'base' });
    }
    return this.comparator()(a.products[0], b.products[0]);
  }

  /**
   * The groups cut into category sections, in the categories' own order;
   * products without one come last. A single filtered category needs no
   * heading, nor does a search - there the hits should stand alone.
   */
  readonly sections = computed<ProductSection[]>(() => {
    const groups = this.groups().filter((group) => !this.groupAllDemo(group));
    if (!groups.length) return [];
    if (this.categoryFilter() !== null || this.query().trim()) {
      return [{ key: 'all', name: null, count: groups.length, groups }];
    }
    const order = new Map(this.categories().map((category, index) => [category.id, index]));
    const byCategory = new Map<number | null, ProductSection>();
    for (const group of groups) {
      const categoryId = group.lead.categoryId ?? null;
      let section = byCategory.get(categoryId);
      if (!section) {
        const category = this.categoryMap().get(categoryId);
        section = {
          key: categoryId === null ? 'none' : `c${categoryId}`,
          name: category?.name ?? 'Zonder categorie',
          count: 0, groups: [],
        };
        byCategory.set(categoryId, section);
      }
      section.groups.push(group);
      section.count += group.products.length;
    }
    return [...byCategory.entries()]
      .sort(([a], [b]) => (a === null ? Infinity : order.get(a) ?? Infinity)
        - (b === null ? Infinity : order.get(b) ?? Infinity))
      .map(([, section]) => section);
  });

  isOpen(group: ProductGroup): boolean {
    return this.openOverrides().get(group.key) ?? this.query().trim().length > 0;
  }

  toggle(group: ProductGroup): void {
    const open = this.isOpen(group);
    this.openOverrides.update((map) => new Map(map).set(group.key, !open));
  }

  groupSummary(group: ProductGroup): string {
    const parts: string[] = [];
    if (group.colours.length > 1) parts.push(`${group.colours.length} kleuren`);
    if (group.sizes.length > 1) parts.push(`${group.sizes.length} maten`);
    return parts.length ? parts.join(' · ') : `${group.products.length} varianten`;
  }

  groupAttention(group: ProductGroup): string | null {
    if (this.familyLoading() || this.familyLoadError()) return null;
    const issues = group.family?.publicationIssues.length ?? 0;
    return issues ? `${issues} aandacht` : null;
  }

  /** The product's own swatch, or the standard one for that colour name. */
  colourHex(product: Product): string | null {
    const colour = product.colour?.trim();
    if (!colour) return null;
    return product.colourHex || COLOUR_SWATCHES[colour] || null;
  }

  groupStock(group: ProductGroup): string {
    return this.stockLabel(group.stock);
  }

  /** Pieces per location, loaded once beside the products; the list shows the total. */
  private readonly levels = signal<StockLevel[]>([]);
  private readonly expected = signal(new Map<number, ExpectedStock>());

  /** Today in Belgium: what "Binnenkort" and a passed date are measured against. */
  private readonly today = brusselsToday();
  private readonly incoming = computed(() => incomingMap([...this.expected().values()], this.today));
  private readonly groupIncomingByKey = computed(() => new Map(this.groups().map((group) =>
    [group.key, incomingSum(group.products.map((product) => this.expected().get(product.id!)), this.today)])));
  /** The expected-stock call failed: the list says so with a retry instead of an empty Onderweg. */
  readonly incomingFailed = signal(false);
  readonly incomingLoading = signal(false);

  /** What is coming for one product: state, word, figure and date; null when nothing is. */
  incomingFor(product: Product): Incoming | null {
    return this.incoming().get(product.id!) ?? null;
  }
  private readonly locationNames = signal(new Map<number, string>());
  private readonly stockTotals = computed(() => {
    const totals = new Map<number, number>();
    for (const level of this.levels()) totals.set(level.productId, (totals.get(level.productId) ?? 0) + level.quantity);
    return totals;
  });

  stockOf(product: Product): number {
    return this.stockTotals().get(product.id!) ?? product.stockQuantity ?? 0;
  }

  private readonly stockBreakdowns = computed(() => {
    const names = this.locationNames();
    const result = new Map<number, string>();
    if (names.size <= 1) return result;
    const lines = new Map<number, string[]>();
    for (const level of this.levels()) {
      const own = lines.get(level.productId) ?? [];
      own.push(`${names.get(level.locationId) ?? '?'}: ${level.quantity.toLocaleString('nl-BE')}`);
      lines.set(level.productId, own);
    }
    for (const [productId, own] of lines) result.set(productId, own.join(' · '));
    return result;
  });

  private readonly activeLocations = signal<StockLocation[]>([]);

  /**
   * "Tica Brussel 8": what lies outside the first location, so a second
   * location's stock shows on the row; null when only the first holds any.
   */
  otherLocationsLine(products: readonly Product[]): string | null {
    const others = this.activeLocations().slice(1);
    if (!others.length) return null;
    const ids = new Set(products.map((product) => product.id));
    const parts = others.map((location) => {
      const quantity = this.levels().filter((level) => level.locationId === location.id && ids.has(level.productId))
        .reduce((sum, level) => sum + level.quantity, 0);
      return quantity ? `${location.name} ${quantity.toLocaleString('nl-BE')}` : null;
    }).filter((part): part is string => part !== null);
    return parts.length ? parts.join(' · ') : null;
  }

  /** The series' stock per location, for the tooltip. */
  groupBreakdown(group: ProductGroup): string | null {
    const names = this.locationNames();
    if (names.size <= 1) return null;
    const ids = new Set(group.products.map((product) => product.id));
    const totals = new Map<number, number>();
    for (const level of this.levels()) {
      if (ids.has(level.productId)) totals.set(level.locationId, (totals.get(level.locationId) ?? 0) + level.quantity);
    }
    return [...totals].map(([id, quantity]) => `${names.get(id) ?? '?'}: ${quantity.toLocaleString('nl-BE')}`).join(' · ');
  }

  stockBreakdown(product: Product): string | null {
    if (this.locationNames().size <= 1) return null;
    return this.stockBreakdowns().get(product.id!) ?? '';
  }

  stockLabel(quantity: number | null): string {
    return (quantity ?? 0).toLocaleString('nl-BE');
  }

  variantLabel(product: Product): string | null {
    const parts = [product.colour, product.variantSize]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value));
    return parts.length ? parts.join(' · ') : null;
  }

  readonly hasFilters = computed(() =>
    this.query().trim().length > 0 || this.categoryFilter() !== null
      || (!this.familyLoadError() && this.statusFilter() !== 'ALL'),
  );

  /** Clears the search at once, the address bar too: a typing timer still running cannot bring it back. */
  resetFilters(): void {
    if (this.queryTimer !== null) { clearTimeout(this.queryTimer); this.queryTimer = null; }
    this.query.set('');
    this.urlQuery.set('');
    this.resetSelection();
  }

  /** Clear just the category, publication and sort controls. Keep the search in place. */
  resetSelection(): void {
    this.categoryFilter.set(null);
    this.statusFilter.set('ALL');
    this.sortKey.set('STOCK_SMART');
  }

  startSwipe(event: PointerEvent, product: Product): void {
    if (product.id === null || !event.isPrimary || event.button !== 0
        || this.deleting() !== null) return;
    if (this.swipeResetTimer !== null) clearTimeout(this.swipeResetTimer);
    this.swipeHandled = false;
    if (this.swiped() !== null && this.swiped() !== product.id) this.swiped.set(null);
    const row = event.currentTarget as HTMLElement;
    this.pointerSwipe = {
      pointerId: event.pointerId,
      productId: product.id,
      startX: event.clientX,
      startY: event.clientY,
      startOffset: this.swiped() === product.id ? -76 : 0,
      horizontal: false,
      row,
    };
    try {
      row.setPointerCapture(event.pointerId);
    } catch {
      this.pointerSwipe = null;
    }
  }

  moveSwipe(event: PointerEvent, product: Product): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId || active.productId !== product.id
        || this.deleting() !== null) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.horizontal) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) return;
      active.horizontal = true;
      this.swipeHandled = true;
      this.draggingProductId.set(active.productId);
    }
    event.preventDefault();
    event.stopPropagation();
    this.swipeOffset.set(Math.max(-76, Math.min(0, active.startOffset + dx)));
  }

  finishSwipe(event: PointerEvent): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.horizontal) {
      event.preventDefault();
      event.stopPropagation();
      this.swiped.set(this.swipeOffset() <= -38 ? active.productId : null);
      this.deferSwipeClickRelease();
    }
    this.releaseSwipePointer(active);
    this.resetPointerSwipe();
  }

  cancelSwipe(event: PointerEvent): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.horizontal) this.deferSwipeClickRelease();
    else this.swipeHandled = false;
    this.releaseSwipePointer(active);
    this.resetPointerSwipe();
  }

  blockWhenSwiped(event: Event, productId: number | null): void {
    if (this.swiped() === productId || this.swipeHandled) {
      event.preventDefault();
      event.stopPropagation();
      if (!this.swipeHandled) this.swiped.set(null);
    }
  }

  revealDelete(productId: number | null): void {
    if (productId !== null && this.deleting() === null) this.swiped.set(productId);
  }

  closeDelete(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.swiped.set(null);
    (event.currentTarget as HTMLElement).closest('.swipe')
      ?.querySelector<HTMLElement>('.swipe__row')?.focus();
  }

  private deferSwipeClickRelease(): void {
    if (this.swipeResetTimer !== null) clearTimeout(this.swipeResetTimer);
    this.swipeResetTimer = setTimeout(() => {
      this.swipeHandled = false;
      this.swipeResetTimer = null;
    }, 400);
  }

  private releaseSwipePointer(active: ProductSwipe): void {
    try {
      if (active.row.hasPointerCapture(active.pointerId)) {
        active.row.releasePointerCapture(active.pointerId);
      }
    } catch {
      /* A cancelled pointer has already been released by the browser. */
    }
  }

  private resetPointerSwipe(): void {
    this.pointerSwipe = null;
    this.draggingProductId.set(null);
    this.swipeOffset.set(0);
  }

  remove(product: Product): void {
    if (product.id === null || this.deleting() !== null) return;
    const productId = product.id;
    const family = this.familyFor(product);
    const familyMessage = family === null
      ? ''
      : family.variantCount > 1
        ? ' Alleen dit product/SKU wordt verwijderd; de andere gekoppelde producten en gedeelde websitegegevens blijven bestaan.'
        : ' De gedeelde websitegegevens blijven bewaard, maar worden zonder product niet gepubliceerd.';
    const historyMessage = ' Staat dit product al op een order of offerte, dan blijft het bewaard en kun je het alleen inactief zetten.';
    this.swiped.set(null);
    this.ui.confirm(
      {
        title: 'Product verwijderen',
        message: `<b>${escapeHtml(product.name)}</b> verwijderen?${familyMessage}${historyMessage}`,
        confirmLabel: 'Verwijderen',
        danger: true,
      },
      async () => {
        this.deleting.set(productId);
        try {
          await this.catalog.deleteProduct(productId);
          this.removingId.set(productId);
          this.products.update((products) => products.filter((item) => item.id !== productId));
          if (family?.id !== null && family?.id !== undefined) {
            this.families.update((families) => families.map((item) => item.id === family.id
              ? { ...item, variantCount: Math.max(0, item.variantCount - 1) }
              : item));
          }
          this.ui.toast('Product verwijderd');
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
        } finally {
          this.deleting.set(null);
          setTimeout(() => this.removingId.set(null), 400);
        }
      },
    );
  }

  /** The active price strategy is calculated once by the backend. */
  salesPrice(product: Product): number | null {
    return product.computedSalesPriceEur > 0 ? product.computedSalesPriceEur : null;
  }

  purchasePrice(product: Product): number | null {
    return product.landedCostEur !== null && product.landedCostEur > 0
      ? product.landedCostEur
      : null;
  }

  attentionLabel(product: Product, ownOnly = false): string | null {
    if (!product.active) return 'Inactief';
    if (this.familyLoading() || this.familyLoadError()) return null;
    const issueCount = (ownOnly ? this.variantIssues(product) : this.publicationIssues(product)).length;
    return issueCount ? `${issueCount} aandacht` : null;
  }

  /** The series' shared issues plus those naming this variant. */
  variantIssues(product: Product): string[] {
    const ownKey = product.canonicalVariantKey ?? String(product.id);
    return this.publicationIssues(product).filter((issue) => {
      const match = /\.variants\.([^.]+)\./.exec(issue);
      return !match || match[1] === ownKey;
    });
  }

  issueTooltip(product: Product, ownOnly: boolean): string {
    const issues = ownOnly ? this.variantIssues(product) : this.publicationIssues(product);
    return describePublicationIssues(issues, this.variantNames(product.familyId)).join('\n');
  }

  groupTooltip(group: ProductGroup): string {
    return describePublicationIssues(group.family?.publicationIssues ?? [],
      this.variantNames(group.family?.id ?? null)).join('\n');
  }

  private variantNames(familyId: number | null): Map<string, string> {
    const names = new Map<string, string>();
    if (familyId == null) return names;
    for (const product of this.products()) {
      if (product.familyId !== familyId) continue;
      names.set(product.canonicalVariantKey ?? String(product.id),
        this.variantLabel(product) ?? product.name);
    }
    return names;
  }

  familyFor(product: Product): ProductFamily | null {
    return product.familyId == null ? null : this.familyMap().get(product.familyId) ?? null;
  }

  publicationIssues(product: Product): string[] {
    if (this.familyLoading() || this.familyLoadError()) return [];
    const family = this.familyFor(product);
    if (family) return family.publicationIssues;
    return [];
  }

  websiteStatus(product: Product): Product['websiteStatus'] {
    return this.familyFor(product)?.websiteStatus ?? 'DRAFT';
  }

  orderAppStatus(product: Product): Product['orderAppStatus'] {
    return this.familyFor(product)?.orderAppStatus ?? 'DRAFT';
  }

  publicationActive(product: Product): boolean {
    return product.active && (this.familyFor(product)?.active ?? false);
  }
}
