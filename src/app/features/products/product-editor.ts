import { capitalize, DEFAULT_UNIT_KEY, otherBasisPrice, packagingSummary, priceBasisChange, priceBasisConfirmation, productSalesUnit, salesQuantityDetail, unitCount, unitName } from './product-sales-unit';
import { ProductSalesSetup } from './product-sales-setup';
import { ProductChannelPrice } from './product-channel-price';
import { ProductCustomerPrices } from './product-customer-prices';
import { StockMovementSource, stockMovementDeletable } from './stock-movement-source';
import { looseStockText, stockAmountText, stockMovementAfter, stockMovementDelta } from './stock-quantity';
import { ProductCostHistorySheet } from './product-cost-history-sheet';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  HostListener,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild, untracked } from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api/catalog-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { AuthImage } from '../../core/api/auth-image';
import { Category, Currency, HsCode, Product, ProductFamily, ProductFamilyIdentityFinalization, ProductFamilyMember, ProductFamilyText, ProductPublicTranslationsSnapshot, Supplier, LanguageCode, Dimensions, StockMovement, ProductStock, UnitName } from '../../core/api/models';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { StockBookingSheet, type StockBooked } from './stock-booking-sheet';
import { stockCellEdit, type BookingKind } from './stock-booking';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import { HostPage, HostStickyBand, menuRows } from '../../shared/host-page';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { productTab } from '../../shared/product-tab';
import { HybridActions } from '../../shared/hybrid-actions';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { autoCartonWeightKg, autoPiecesPerCarton } from './carton-auto';
import { calculateGpCapacity, gpCapacityHint, isAutoGpCapacity } from './carton-capacity';
import { PhotoManager } from '../../shared/photo-manager';
import { DecimalInput } from '../../shared/decimal-input';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { escapeHtml, Sheet, Ui } from '../../shared/ui';
import { AmountPipe, CbmPipe, DateTimeNlPipe, EurPipe, NumPipe, KgPipe, costPlusMarkup, shownDifference } from '../../shared/pipes';
import { messageOf } from '../../core/api/errors';
import { STANDARD_COLOURS, COLOUR_SWATCHES } from '../../core/api/geo';
import { ProductPublicationEditor } from './product-publication-editor';
import { WebsiteStockAction, WebsiteStockSheet } from './website-stock';
import { ProductSupplierAgreementEditor } from './product-supplier-agreement-editor';
import type { ProductSupplierChange, ProductSupplierRow } from '../../core/api/product-supplier-models';
import { ProductSupplierList } from './product-supplier-list';
import {
  agreementSupplierChoices, mirrorPatch, noteWrite, otherActiveCount, purchaseFieldsForPut, purchaseMode, sortSupplierRows,
  supplierMissing, type SupplierRowsState,
} from './product-suppliers';
import { ProductPhotosPanel } from './product-photos-panel';
import { salesPhoto } from '../../shared/sales-photo';
import { ProductVariantGroup } from './product-variant-group';
import {
  ProductFamilySharedFieldsApply,
  ProductFamilySharedFieldsSheet,
} from './product-family-shared-fields-sheet';
import type { ProductFamilySharedField } from './product-family-shared-fields';
import {
  conceptBeforeIdentity, hasFinalizableDraftIdentity, identityChangedElsewhere, identityDiffersOnServer,
  identityRefusedByServer, identitySavedRestRefused, keepTypedIdentity, keepTypedVariantKeys,
  planProductFamilyIdentityFinalization, ProductFamilyIdentityFinalizationError, withConceptStatuses,
} from './product-family-identity';
import { plainPublicationRefusal } from './publication-issues';
import {
  productCatalogNavigation,
  productVariantNavigation,
  productVariantOptionLabel,
} from './product-variant-navigation';
import { productEditorReady, visibleProductEditorTab } from './product-editor-state';
import { effectiveOrderStep, orderStepOf } from './product-order-step';
import { SkuSuggester } from './product-sku-suggester';
import { SkuConflict, skuConflictOf } from './product-sku-conflict';
import { ProductSkuInspector } from './product-sku-inspector';

function blankProduct(supplierId: number | null, currency: Currency): Product {
  return {
    id: null, familyId: null, canonicalVariantKey: null, canonicalBarcode: null,
    variantPosition: 0,
    inventoryKnown: true, sku: null, name: '',
    dimensions: { lengthCm: null, widthCm: null, heightCm: null, weightKg: null },
    packaging: { kind: 'NONE', dimensions: { lengthCm: null, widthCm: null, heightCm: null, weightKg: null }, barcode: null, piecesPerUnit: null, salesUnit: 'PIECE', unitKey: 'stuk', orderStep: 'CARTON' },
    colour: null, colourHex: null, variantSize: null,
    description: null, categoryId: null, supplierId, supplierNote: null, active: true, demo: false,
    familyKey: null, publicHandle: null, websiteStatus: 'DRAFT', orderAppStatus: 'DRAFT',
    barcodeInner: '', barcodeOuter: '', hsCode: '',
    carton: { lengthCm: null, widthCm: null, heightCm: null, piecesPerCarton: 1, weightKg: null },
    exwPrice: 0, exwCurrency: currency, extraUnitCost: 0,
    landedCostEur: null, landedCostSource: null,
    markupPct: 45, fixedSalesPriceEur: null,
    computedSalesPriceEur: 0,
    stockQuantity: 0,
    photos: [],
    texts: [], publicationIssues: [],
  };
}

/**
 * The default order of the catalogue list: category after category in the
 * categories' own order (no category last), names A-Z inside each. Stepping
 * through the editor then follows what the eye just saw in the list.
 */
@Component({
  selector: 'app-product-editor',
  host: { id: 'product-editor-workspace' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [KgPipe, 
    FormsModule, PageHeader, PhotoManager, ProductPhotosPanel, ProductSkuInspector, ProductPublicationEditor, ProductSupplierAgreementEditor,
    ProductVariantGroup, ProductFamilySharedFieldsSheet, WebsiteStockAction, WebsiteStockSheet, Sheet, AmountPipe, EurPipe, NumPipe, CbmPipe,
    DateTimeNlPipe, DecimalInput, RouterLink, AuthImage, Icon, ContextMenu, HybridActions, Segmented, NgTemplateOutlet, ProductSalesSetup, ProductCostHistorySheet,
    Skeleton, StockBookingSheet, ProductChannelPrice, ProductCustomerPrices, StockMovementSource, ProductSupplierList, HostPage, HostStickyBand],
  template: `
    @if (!desktop.active()) {
      @if (wideEditor()) {
        @if (editorReady()) {
          <app-hybrid-actions class="duo-product-actions" title="Productacties" primary="save"
                              [limit]="dockPhotoNote() ? 1 : 2" [items]="wideActions()"
                              [captions]="actionLabels()" (pick)="pickWideAction($event)" />
        }
      } @else {
        @let hybridReady = hybrid() && editorReady();
        <header class="product-mobile-header" [hostPage]="hostPage()" (hostAction)="hostAction($event)">
          @if (!hybridReady) {
            <a class="product-mobile-back" [class.ios-capsule]="!phoneBackCompact()" [class.ios-circle]="phoneBackCompact()"
               [routerLink]="mobileBackRoute()"
               [attr.aria-label]="!isNew() && editorReady() ? 'Terug naar product' : 'Terug naar Producten'"><app-icon name="chevron-left" [size]="18" />@if (!phoneBackCompact()) {<span>{{ !isNew() && editorReady() ? 'Product' : 'Producten' }}</span>}</a>
          }
          <div class="product-mobile-title">
            <h1 [title]="draft().name">{{ editorReady() ? (draft().name || 'Nieuw product') : 'Product laden…' }}</h1>
            @if (hybridReady) {
              <span role="status">{{ isNew() ? (draft().name ? 'Nieuw product · ' : '') : 'Bewerken · ' }}{{ hybridStatus() }}</span>
            } @else if (!isNew() || draft().name) {
              <span>{{ isNew() ? 'Nieuw product' : 'Bewerken' }}</span>
            }
          </div>
          @if (!hybridReady) {
            @if (editorReady() && !isNew()) {
              <button class="product-mobile-actions ios-capsule" type="button" aria-haspopup="dialog"
                      [attr.aria-expanded]="!!toolbarMenu()" [disabled]="toolbarBusy()"
                      (click)="openToolbarMenu($event)">Acties</button>
            } @else {
              <span class="product-mobile-actions" aria-hidden="true"></span>
            }
          }
          @if (hybridReady) {
            <app-hybrid-actions title="Productacties" [items]="hybridItems()" primary="save"
                              (pick)="pickHybrid($event)">
              <ng-container *ngTemplateOutlet="mobileTabs" />
            </app-hybrid-actions>
          }
        </header>
      }
    }
    <ng-template #mobileTabs>
      <div class="product-mobile-tabs" role="group" aria-label="Bewerkonderdeel">
        @for (tab of mobilePrimaryTabs; track tab.id) {
          <button type="button" [attr.data-section]="tab.id" [class.is-active]="activeTab() === tab.id"
                  [attr.aria-pressed]="activeTab() === tab.id" [attr.aria-controls]="tab.id" (click)="showTab(tab.id)">
            <app-icon [name]="tabIcon(tab.id)" [size]="19" /><span>{{ tab.label }}</span>
          </button>
        }
        <button type="button" [class.is-active]="mobileMoreActive()" [attr.aria-expanded]="mobileSectionsOpen()"
                [attr.aria-current]="mobileMoreActive() ? 'location' : null"
                [attr.aria-label]="moreLabel() + (mobileMoreActive() ? ', huidig onderdeel ' + mobileSectionLabel() : '')"
                aria-haspopup="dialog" (click)="mobileSectionsOpen.set(true)">
          <app-icon [name]="hybrid() ? 'more' : 'settings'" [size]="19" /><span>{{ mobileMoreActive() && !hybrid() ? mobileSectionLabel() : 'Meer' }}</span>
        </button>
      </div>
    </ng-template>
    @if (desktop.active()) {
    <app-page-header
      [title]="id() && id() !== 'new' ? 'Product bewerken' : 'Nieuw product'"
      [tabName]="savedDraft() ? productTab(savedDraft()!) : null"
      [subtitle]="editorReady() ? (draft().colour || 'Productgegevens') : productLoadError() ? 'Niet geladen' : 'Product laden…'"
      [showBack]="true"
      [showBell]="false"
    >
      <!-- One product model, one colour at a time. The arrows never leave
           this family; the unsaved-changes guard still asks before leaving. -->
      @if (!isNew() && variantNeighbours(); as around) {
        <span class="product-nav" role="group" aria-label="Kleurvarianten">
          <a class="product-nav__btn" [class.product-nav__btn--off]="!around.previous"
             [routerLink]="around.previous ? ['/products', around.previous.productId, 'edit'] : null"
             [attr.aria-disabled]="!around.previous"
             [attr.aria-label]="around.previous ? 'Vorige kleur: ' + variantOptionLabel(around.previous) : 'Geen vorige kleur'"
             [title]="around.previous ? 'Vorige kleur: ' + variantOptionLabel(around.previous) : 'Dit is de eerste kleur'">‹</a>
          <small class="product-nav__pos" [title]="variantOptionLabel(around.current)">Kleur {{ around.index + 1 }}/{{ around.total }}</small>
          <a class="product-nav__btn" [class.product-nav__btn--off]="!around.next"
             [routerLink]="around.next ? ['/products', around.next.productId, 'edit'] : null"
             [attr.aria-disabled]="!around.next"
             [attr.aria-label]="around.next ? 'Volgende kleur: ' + variantOptionLabel(around.next) : 'Geen volgende kleur'"
             [title]="around.next ? 'Volgende kleur: ' + variantOptionLabel(around.next) : 'Dit is de laatste kleur'">›</a>
        </span>
      }
      <button class="btn btn--primary btn--sm" type="button"
              [disabled]="saveBusy() || dockPhotoNote()"
              (click)="save()">{{ saveActionLabel() }}</button>
    </app-page-header>
    }

    <header class="editor-toolbar">
      <div class="editor-toolbar__title">
        @if (editorReady() && !isNew()) {
          <a class="editor-toolbar__crumb" [routerLink]="['/products', draft().id]" [title]="savedDraft()?.name || draft().name">{{ savedDraft()?.name || draft().name || 'Product' }}</a>
        } @else {
          <a class="editor-toolbar__crumb" routerLink="/products">Producten</a>
        }
        <app-icon class="editor-toolbar__sep" name="chevron-right" [size]="14" aria-hidden="true" />
        <div class="editor-toolbar__titles">
          <h1>{{ id() && id() !== 'new' ? 'Bewerken' : 'Nieuw product' }}</h1>
          <span class="editor-save-status" role="status" [class.is-dirty]="workspaceDirty()">
            {{ !editorReady() ? (productLoadError() ? 'Niet geladen' : 'Laden…') : saveBusy() ? saveActionLabel() : skuConflict() ? 'Kies een andere SKU' : workspaceDirty() ? 'Niet-opgeslagen wijzigingen' : channelPrices()?.dirty() ? 'TICA-prijs apart opslaan' : 'Geen openstaande wijzigingen' }}
          </span>
        </div>
      </div>
      <div class="editor-toolbar__actions">
        @if (editorReady() && !isNew()) {
          @if (catalogueNeighbours(); as around) {
            <span class="editor-toolbar__nav" role="group" aria-label="Door producten bladeren">
              <a class="editor-toolbar__step" data-product-step="previous"
                 [routerLink]="around.previous && !toolbarBusy() ? ['/products', around.previous.productId, 'edit'] : null"
                 [queryParams]="{ tab: activeTab() }"
                 [attr.aria-disabled]="!around.previous || toolbarBusy()"
                 [attr.tabindex]="!around.previous || toolbarBusy() ? -1 : 0"
                 [attr.aria-label]="catalogueStepLabel('previous')" [title]="catalogueStepLabel('previous')">‹</a>
              <small class="editor-toolbar__position" [attr.aria-label]="'Kleur ' + (around.index + 1) + ' van ' + around.total"
                     [title]="around.current.groupName + ' · ' + around.current.optionLabel">{{ around.total > 1 ? 'Kleur ' + (around.index + 1) + '/' + around.total : 'Product' }}</small>
              <a class="editor-toolbar__step" data-product-step="next"
                 [routerLink]="around.next && !toolbarBusy() ? ['/products', around.next.productId, 'edit'] : null"
                 [queryParams]="{ tab: activeTab() }"
                 [attr.aria-disabled]="!around.next || toolbarBusy()"
                 [attr.tabindex]="!around.next || toolbarBusy() ? -1 : 0"
                 [attr.aria-label]="catalogueStepLabel('next')" [title]="catalogueStepLabel('next')">›</a>
            </span>
          }
          <button class="btn btn--sm editor-toolbar__menu" type="button" aria-haspopup="menu"
                  [attr.aria-expanded]="!!toolbarMenu()" [disabled]="toolbarBusy()"
                  (click)="openToolbarMenu($event)" (keydown.arrowdown)="$event.preventDefault(); openToolbarMenu($event)">
            Acties <span aria-hidden="true">⌄</span>
          </button>
        }
        <button class="btn btn--sm btn--primary" type="button" [disabled]="saveBusy() || dockPhotoNote()" (click)="save()">{{ saveActionLabel() }}</button>
      </div>
    </header>

    @if (toolbarMenu(); as anchor) {
      <app-context-menu title="Productacties" [items]="toolbarMenuItems()" [anchor]="anchor"
                        (pick)="pickToolbarAction($event)" (closed)="closeToolbarMenu()" />
    }

    @if (productLoadError()) {
      <div class="content product-load-error" role="alert">
        <span><b>Product kon niet worden geladen</b><small>{{ productLoadError() }}</small></span>
        <button class="btn btn--sm" type="button" (click)="retryProductLoad()">Opnieuw proberen</button>
      </div>
    }

    @if (editorReady()) {
    @if (!desktop.active()) {
      <section class="product-mobile-identity" [class.has-loose-stock]="stockLooseTotal() > 0" aria-label="Huidige productvariant">
        <button class="product-mobile-photo" type="button" (click)="showTab('media')" aria-label="Productfoto’s bewerken">
          @if (heroPhoto(); as photo) { <img [appAuthSrc]="photo.url" [alt]="draft().name" /> }
          @else { <app-icon name="media" [size]="24" /> }
          <span><app-icon name="media" [size]="12" /></span>
        </button>
        @if (wideEditor()) {
          <div class="product-mobile-title">
            <h1>{{ draft().name || 'Nieuw product' }}</h1>
            <span role="status">Stap {{ phoneTabIndex() + 1 }} van {{ phoneTabs().length }} · {{ hybridStatus() }}</span>
          </div>
        }
        <div class="product-mobile-variant">
          <strong>@if (draft().colourHex) { <i [style.background]="draft().colourHex"></i> }{{ draft().colour || 'Kleur nog kiezen' }}@if (draft().variantSize) { · {{ draft().variantSize }} }</strong>
          <span><span [class.mono]="!!draft().sku">{{ draft().sku || selectedCategoryName() || 'Nieuwe variant' }}</span>
            @if (!isNew() && variantNeighbours(); as around) {
              @if (!wideEditor() && around.total > 1) {
                <span class="product-mobile-colours" role="group" aria-label="Kleurvariant kiezen">
                  <a [routerLink]="around.previous ? ['/products', around.previous.productId, 'edit'] : null" [attr.aria-disabled]="!around.previous" [attr.aria-label]="around.previous ? 'Vorige kleur: ' + variantOptionLabel(around.previous) : 'Geen vorige kleur'"><app-icon name="chevron-left" [size]="15" /></a>
                  <small class="mono">{{ around.index + 1 }}/{{ around.total }}</small>
                  <a [routerLink]="around.next ? ['/products', around.next.productId, 'edit'] : null" [attr.aria-disabled]="!around.next" [attr.aria-label]="around.next ? 'Volgende kleur: ' + variantOptionLabel(around.next) : 'Geen volgende kleur'"><app-icon name="chevron-right" [size]="15" /></a>
                </span>
              }
            }
          </span>
          @if (wideEditor() && variantNeighbours() && !isNew()) {
            <app-icon name="chevron-down" [size]="16" />
            <select class="product-variant-picker" aria-label="Kleurvariant kiezen" [disabled]="toolbarBusy()"
                    (change)="changeWideVariant($event)">
              @for (member of family()?.members; track member.productId) {
                <option [value]="member.productId" [selected]="member.productId === draft().id">{{ variantOptionLabel(member) }}</option>
              }
            </select>
          }
        </div>
        <div class="product-mobile-metrics">
          <button type="button" (click)="showTab('sales')" [attr.aria-label]="'Verkoopprijs per ' + salesUnit(draft()).singular + ': ' + (salesPrice() > 0 ? (salesPrice() | eur: 2) : 'instellen')"><small>per {{ salesUnit(draft()).singular }}</small><b>{{ salesPrice() > 0 ? (salesPrice() | eur: 2) : 'Instellen' }}</b></button>
          <button type="button" (click)="showTab('stock')" [attr.aria-label]="'Voorraad: ' + workspaceStockLabel()"><small>voorraad</small><b>{{ workspaceStockLabel() }}@if (workspaceStockLabel() !== 'Onbekend' && stockLevels() === null) { {{ salesUnit(draft()).plural }} }</b></button>
        </div>
      </section>
    }
    <div class="product-editor-lead erp-workspace erp-workspace--product erp-workspace--edit">
      <div class="content product-editor-lead__content">
        <section class="erp-workspace__hero product-editor-hero" aria-label="Product in één oogopslag">
          <div class="erp-workspace__media product-editor-hero__media">
            @if (heroPhoto(); as cover) {
              <img [appAuthSrc]="cover.mediumUrl || cover.url" appAuthSize="medium" [alt]="(draft().name || 'Nieuw product') + ' — hoofdfoto'"
                   loading="lazy" />
              @if (mediaPhotoCount() > 1) {
                <span class="product-editor-hero__photo-count">+{{ mediaPhotoCount() - 1 }}</span>
              }
            } @else {
              <span class="product-editor-hero__placeholder" aria-hidden="true">✦</span>
              <small>Nog geen foto</small>
            }
          </div>

          <div class="erp-workspace__identity product-editor-hero__identity">
            <span class="erp-workspace__eyebrow">
              {{ selectedCategoryName() || (isNew() ? 'Nieuw catalogusproduct' : 'Productdossier') }}@if (draft().sku) {<span class="product-editor-hero__sku"> · {{ draft().sku }}</span>}
            </span>
            <h2 class="erp-workspace__title">{{ draft().name || 'Geef dit product een naam' }}</h2>
            <div class="erp-workspace__badges" aria-label="Productstatus">
              <span class="erp-workspace__badge"
                    [class.erp-workspace__badge--ok]="draft().active && !draft().demo"
                    [class.erp-workspace__badge--warn]="!draft().active || draft().demo">
                {{ draft().active ? (draft().demo ? 'Demo' : 'Actief') : 'Inactief' }}
              </span>
              @if (draft().colour || draft().variantSize) {
                <span class="erp-workspace__badge product-editor-hero__variant">@if (draft().colourHex) {<i [style.background]="draft().colourHex"></i>}{{ draft().colour }}@if (draft().colour && draft().variantSize) { · }{{ draft().variantSize }}</span>
              }
              @if (workspaceDirty()) {
                <span class="erp-workspace__badge erp-workspace__badge--dirty">Niet opgeslagen</span>
              }
              @if (desktop.active() && !isNew() && variantNeighbours(); as around) {
                <span class="product-nav editor-variant-nav" role="group" aria-label="Kleurvarianten">
                  <a class="product-nav__btn" [class.product-nav__btn--off]="!around.previous"
                     [routerLink]="around.previous ? ['/products', around.previous.productId, 'edit'] : null"
                     [attr.aria-disabled]="!around.previous"
                     [attr.aria-label]="around.previous ? 'Vorige kleur: ' + variantOptionLabel(around.previous) : 'Geen vorige kleur'">‹</a>
                  <small>Kleur {{ around.index + 1 }}/{{ around.total }}</small>
                  <a class="product-nav__btn" [class.product-nav__btn--off]="!around.next"
                     [routerLink]="around.next ? ['/products', around.next.productId, 'edit'] : null"
                     [attr.aria-disabled]="!around.next"
                     [attr.aria-label]="around.next ? 'Volgende kleur: ' + variantOptionLabel(around.next) : 'Geen volgende kleur'">›</a>
                </span>
              }
            </div>
          </div>

          <!-- The five figures the form drives, live from the draft: a typed price moves Verkoopprijs and Marge at once. -->
          <div class="pe-strip" aria-label="Kerncijfers">
            <button class="pe-fig" type="button" (click)="showTab('stock')">
              <small>Voorraad</small>
              <strong>{{ workspaceStockLabel() }}@if (workspaceStockLabel() !== 'Onbekend' && stockLevels() === null) {<em>{{ salesUnit(draft()).plural }}</em>}</strong>
              <span>{{ isNew() ? 'na aanmaken' : 'alle locaties' }}</span>
            </button>
            <button class="pe-fig" type="button" (click)="draft().id !== null ? costHistoryOpen.set(true) : showTab('purchasing')"
                    [title]="draft().id !== null ? 'Kostprijshistoriek' : 'Inkoop & kostprijs'">
              <small>Kostprijs <app-icon name="chevron-right" [size]="12" /></small>
              @if (draft().landedCostEur; as landed) {
                <strong>{{ landed | eur: 2 }}</strong>
                <span>geland@if (draft().landedCostSource) { · <span class="pe-nowrap">{{ draft().landedCostSource }}</span>}</span>
              } @else {
                <strong>—</strong>
                <span>nog geen kostprijs</span>
              }
            </button>
            <button class="pe-fig" type="button" (click)="showTab('sales')">
              <small>Verkoopprijs</small>
              <strong [class.is-dirty]="savedPriceDiffers()">{{ salesPrice() > 0 ? (salesPrice() | eur: 2) : '—' }}@if (salesPrice() > 0) {<em>per {{ salesUnit(draft()).singular }}</em>}</strong>
              <span>{{ priceStrategy() === 'FIXED' ? 'vaste prijs' : '+ ' + (draft().markupPct ?? 0) + ' % op de kostprijs' }}</span>
              @if (savedPriceDiffers()) {
                <span class="pe-fig__saved">bewaard {{ savedDraft()!.computedSalesPriceEur | eur: 2 }}</span>
              }
            </button>
            <button class="pe-fig" type="button" (click)="showTab('sales')"
                    [class.pe-fig--ok]="draft().landedCostEur && salesPrice() > 0 && unitMargin() >= 0"
                    [class.pe-fig--bad]="draft().landedCostEur && salesPrice() > 0 && unitMargin() < 0">
              <small>Marge</small>
              @if (draft().landedCostEur && salesPrice() > 0) {
                <strong>{{ unitMargin() | eur: 2 }}<em>per {{ salesUnit(draft()).singular }}</em></strong>
                <span>{{ marginPercent() | num: 0 }} % van de prijs</span>
              } @else {
                <strong>—</strong>
                <span>{{ draft().landedCostEur ? 'nog geen prijs' : 'nog geen kostprijs' }}</span>
              }
            </button>
            <button class="pe-fig" type="button" (click)="openPublicationWorkspace()"
                    [class.pe-fig--ok]="workspacePublicationLive()"
                    [class.pe-fig--warn]="workspacePublicationNeedsAttention()">
              <small>Publicatie</small>
              <strong class="pe-fig__word">{{ workspacePublicationShortLabel() }}</strong>
              <span>website &amp; orderapp</span>
            </button>
          </div>
        </section>
      </div>
    </div>

    <div class="content product-editor-page erp-workspace erp-workspace--product erp-workspace--edit">
      <nav class="subnav erp-workspace__nav" hostStickyBand aria-label="Productonderdelen">
        @if (wideEditor()) {
          <app-segmented variant="ios" class="ios-seg--stacked" semantics="tabs" label="Productonderdelen"
                         [controls]="activeTab()" [options]="wideSteps()" [value]="activeTab()" (changed)="showTab($event)" />
        } @else if (!desktop.active() && !hybrid()) {
          <ng-container *ngTemplateOutlet="mobileTabs" />
        }
        <p class="editor-nav-label">Productgegevens</p>
        <label class="editor-section-picker" for="editor-section-select">
          <span>Onderdeel</span>
          <select id="editor-section-select" class="select" [ngModel]="activeTab()" (ngModelChange)="showTab($event)">
            @for (tab of visibleTabs(); track tab.id) { <option [value]="tab.id">{{ tab.label }}</option> }
          </select>
        </label>
        <div class="subnav__rail erp-workspace__nav-rail">
          @for (tab of visibleTabs(); track tab.id) {
            <button class="erp-workspace__nav-item" type="button" [class.active]="activeTab() === tab.id"
                    [attr.aria-current]="activeTab() === tab.id ? 'location' : null"
                    [attr.aria-controls]="tab.id"
                    (click)="showTab(tab.id)">
              <app-icon [name]="tabIcon(tab.id)" [size]="19" />
              <span>{{ tab.label }}<small>{{ tabDescription(tab.id) }}</small></span>
              @if (tabState(tab.id) === 'warn') { <b class="editor-nav-warning" aria-label="Verplichte gegevens ontbreken">!</b> }
            </button>
          }
        </div>
        @if (!isNew()) {
          <a class="editor-translation-link" [routerLink]="['/products', draft().id, 'translations']"><app-icon name="countries" [size]="17" /> Vertalingen <span aria-hidden="true">↗</span></a>
        }
      </nav>
      <fieldset class="editor-canvas erp-workspace__main" [disabled]="formWriteBusy()" [attr.aria-busy]="formWriteBusy()" [attr.data-tab]="activeTab()"
           [class.editor-canvas--last]="isLastPhoneTab()">
      @if (activeTab() !== 'media') {
        @if (sectionSaveHint(activeTab()); as hint) {
          @if (activeTab() === 'stock') {
            <!-- Desk: a chip with the sentence as its title; phone: the sentence, as before. -->
            <div class="editor-section-note editor-section-note--stock"><span class="editor-save-chip" [title]="hint"><app-icon name="check" [size]="14" />Bewaart meteen</span><app-icon name="activity" [size]="17" /><p>{{ hint }}</p></div>
          } @else {
            <div class="editor-section-note"><app-icon name="settings" [size]="17" /><p>{{ hint }}</p></div>
          }
        }
      }
      @if (saveError() && !skuConflict()) {
        <div class="editor-feedback editor-feedback--error" role="alert"><b>Opslaan niet voltooid</b><p>{{ saveError() }}</p></div>
      }
      <ng-template #skuWarning let-conflict>
        <div class="sku-conflict" role="alert">
          <strong>{{ conflict.message }}</strong>
          @if (conflict.productId) {
            <a [href]="'/products/' + conflict.productId" aria-haspopup="dialog" (click)="inspectSku($event, conflict)">
              Artikel openen <span aria-hidden="true">›</span>
            </a>
          } @else if (conflict.deletedProductId) {
            <a [href]="'/activity?type=PRODUCT&id=' + conflict.deletedProductId" aria-haspopup="dialog" (click)="inspectSku($event, conflict)">
              Logboek openen <span aria-hidden="true">›</span>
            </a>
          }
        </div>
      </ng-template>
      @if (missingFields().length) {
        <details class="editor-feedback editor-required">
          <summary>{{ missingFields().length }} {{ missingFields().length === 1 ? 'verplicht gegeven ontbreekt' : 'verplichte gegevens ontbreken' }}</summary>
          <div>@for (item of missingFields(); track item.field) { <button class="btn btn--sm" type="button" (click)="focusField(item.tab, item.field)">{{ item.label }} <span aria-hidden="true">→</span></button> }</div>
        </details>
      }
      <!-- ============================================ product -->
      <section class="card editor-section erp-workspace__section" id="identity" aria-labelledby="identity-title">
        <div class="card__head section-head erp-workspace__section-head">
          <span class="section-head__number erp-workspace__section-index" aria-hidden="true">01</span>
          <div><h2 id="identity-title">Basisgegevens</h2><p>Identiteit, variant en artikelafmetingen</p></div>
          <span class="spacer"></span>
          <!-- Active/inactive sits in the section head: it is a status, not
               a field among the fields. -->
          <select class="select select--status" aria-label="Productstatus"
                  [class.select--status-off]="!draft().active"
                  [class.select--status-demo]="draft().active && draft().demo"
                  [ngModel]="!draft().active ? 'inactief' : (draft().demo ? 'demo' : 'actief')"
                  (ngModelChange)="patch({ active: $event !== 'inactief', demo: $event === 'demo' })">
            <option value="actief">Actief</option>
            <option value="demo">Demo</option>
            <option value="inactief">Inactief</option>
          </select>
        </div>
        <div class="card__body identity-layout">
          <div class="form-grid identity-layout__main">
            <div class="field identity-name">
              <label class="req" for="p-name">Productnaam intern</label>
              <input class="input" id="p-name" [ngModel]="draft().name"
                     (ngModelChange)="patch({ name: $event })" />
            </div>
            <div class="field span-2 identity-sku">
              <label for="p-sku">Artikelcode (SKU)</label>
              @if (isNew()) {
                <span class="magic-field">
                  <input class="input mono" id="p-sku" maxlength="255" spellcheck="false" autocomplete="off"
                         [ngModel]="draft().sku" [placeholder]="newSku.busy() ? '' : 'BOWL-M-RD'"
                         (ngModelChange)="patch({ sku: emptyToNull($event) }); newSku.type($event)"
                         [attr.aria-invalid]="skuConflict() ? 'true' : null"
                         [attr.aria-describedby]="skuConflict() ? 'p-sku-error' : 'p-sku-hint'" />
                  <button class="magic-field__btn" type="button" title="AI een code laten kiezen"
                          aria-label="AI een code laten kiezen" [disabled]="newSku.busy() || !draft().name.trim()"
                          (click)="newSku.again()">✦</button>
                </span>
                <span class="hint" id="p-sku-hint" role="status">{{ newSku.note() || (draft().sku ? 'Unieke code: model–maat–kleur.' : 'AI kiest een code zodra naam en kleur ingevuld zijn.') }}</span>
              } @else {
              <input class="input mono" id="p-sku" maxlength="255" spellcheck="false"
                     [ngModel]="draft().sku" placeholder="BOWL-M-RD"
                     (ngModelChange)="patch({ sku: emptyToNull($event) })"
                     [attr.aria-invalid]="skuConflict() ? 'true' : null"
                     [attr.aria-describedby]="skuConflict() ? 'p-sku-error' : 'p-sku-hint'" />
              <span class="hint" id="p-sku-hint">Unieke code: model–maat–kleur, bijvoorbeeld DOM-12X25-RD of BOWL-M-RD.</span>
              }
              @if (skuConflict(); as conflict) {
                <div id="p-sku-error"><ng-container *ngTemplateOutlet="skuWarning; context: { $implicit: conflict }" /></div>
              }
              <details class="hint">
                <summary>Kleur- en formaatcodes</summary>
                <p>RD rood · PK roze · CP kersenroze · WH wit · BL blauw · NV marineblauw · LB lichtblauw · MX gemengd · PD panda.</p>
                <p>DOM stolp · BOWL bowl · M/XL maat · 12X25 afmeting in cm · NB zonder geschenkdoosje.</p>
              </details>
            </div>
                <div class="field identity-colour">
                  <label class="req" for="p-colour">Kleur</label>
                  <!-- Compact: a dropdown with the current swatch dot in
                       front of it. Colours typed on other products join the
                       list; "Anders…" opens a name field. An exact sample is
                       picked on the dot and turns the colour into a custom
                       one on purpose - no clear button needed. -->
                  <div class="colour-control">
                    <select class="select" id="p-colour" [ngModel]="colourChoice()"
                            (ngModelChange)="pickColour($event)">
                      <option value="">Geen kleur</option>
                      @for (option of standardColours(); track option) {
                        <option [value]="option">{{ option }}</option>
                      }
                      <option value="__other__">Anders…</option>
                    </select>
                    <label class="colour-swatch-picker colour-dot" title="Exacte kleurstaal kiezen">
                      <input class="sr-only" type="color"
                             [value]="pickerColour(draft().colourHex || swatchFor(draft().colour || ''))"
                             (input)="setProductColourHex($event)" />
                      <i [style.backgroundColor]="draft().colour ? (draft().colourHex || swatchFor(draft().colour!)) : 'transparent'"
                         [class.colour-dot--empty]="!draft().colour" aria-hidden="true"></i>
                    </label>
                  </div>
                  @if (customColour() || colourChoice() === '__other__') {
                    <input class="input mt-8" aria-label="Eigen kleur"
                           placeholder="Naam van de kleur…" [ngModel]="draft().colour"
                           (ngModelChange)="setProductColour($event)" />
                    <span class="hint">Tik op het bolletje voor de exacte staal
                      @if (draft().colourHex) { ({{ draft().colourHex }}) }</span>
                  }
                </div>
                <div class="field">
                  <label for="p-variant-size">Maat <span class="opt"></span></label>
                  <input class="input" id="p-variant-size" maxlength="80"
                         placeholder="Bijv. S, XL of 30 cm"
                         aria-describedby="p-variant-size-hint"
                         [ngModel]="draft().variantSize"
                         (ngModelChange)="patch({ variantSize: emptyToNull($event) })" />
                  <span class="hint" id="p-variant-size-hint">Geldt voor alle talen.</span>
                </div>
            <div class="field identity-category">
              <label for="p-category">Categorie <span class="opt"></span></label>
              <select class="select" id="p-category" [ngModel]="draft().categoryId"
                      (ngModelChange)="patch({ categoryId: $event === null ? null : +$event })">
                <option [ngValue]="null">— geen categorie —</option>
                @for (category of categories(); track category.id) {
                  <option [ngValue]="category.id">{{ category.name }}</option>
                }
              </select>
            </div>
            <details class="identity-extra identity-extra--article span-2" [open]="desktop.active()">
              <summary><span>Artikelgegevens<small>Leverancier en omschrijving</small></span><span aria-hidden="true">⌄</span></summary>
              <div class="identity-extra__body form-grid">
            @if (purchaseMode() === 'new' || purchaseMode() === 'legacy') {
            <div class="field span-2">
              <label class="req" for="p-supplier">Leverancier</label>
              <select class="select" id="p-supplier" [ngModel]="draft().supplierId"
                      (ngModelChange)="setSupplier(+$event)">
                @for (supplier of suppliers(); track supplier.id) {
                  <option [ngValue]="supplier.id">
                    {{ supplier.name }} — {{ supplier.city }} ({{ supplier.currency }})
                  </option>
                }
              </select>
            </div>
            } @else {
            <!-- Several suppliers (2026-10-25): the rows in Inkoop own the supplier; here only the Voorkeur. -->
            <div class="field span-2 supplier-line" id="p-supplier-line">
              <span class="supplier-line__label">Leverancier</span>
              <div class="supplier-line__value">
                <b [title]="preferredSupplierName()">{{ preferredSupplierName() || '—' }}</b>
                @if (purchaseMode() === 'rows' && otherSupplierCount() > 0) { <span class="supplier-line__more">+{{ otherSupplierCount() }}</span> }
                <button class="linklike supplier-line__edit" type="button" (click)="focusField('purchasing', 'ps-add')">Wijzigen in Inkoop ›</button>
              </div>
            </div>
            }
            <div class="field span-2">
              <label for="p-description">Omschrijving op offerte <span class="opt"></span></label>
              <textarea class="textarea" id="p-description" rows="3"
                        placeholder="Korte omschrijving voor verkoopdocumenten"
                        [ngModel]="draft().description"
                        (ngModelChange)="patch({ description: $event })"></textarea>
            </div>
              </div>
            </details>
            <details class="identity-extra identity-extra--variants span-2" [open]="desktop.active()">
              <summary><span>Kleurvarianten<small>Reeks koppelen en beheren</small></span><span aria-hidden="true">⌄</span></summary>
              <div class="identity-extra__body">
            @if (isNew()) {
              <!-- A sibling can be chosen before the product exists; the
                   editor links it right after create, so "save first" is
                   no longer a step the user has to know about. -->
              <app-product-variant-group class="variant-editor-group span-2"
                                         [product]="draft()" [family]="null"
                                         [deferred]="true" [disabled]="saving()"
                                         (pending)="pendingVariant.set($event)" />
              @if (pendingVariant(); as sibling) {
                <div class="variant-editor-card span-2 variant-pending" role="status">
                  <div>
                    <span>Wordt gekoppeld bij aanmaken</span>
                    <b>{{ sibling.name }}</b>
                    <small>{{ sibling.sku }}{{ sibling.colour ? ' · ' + sibling.colour : '' }}</small>
                  </div>
                  <button class="btn btn--sm" type="button" (click)="pendingVariant.set(null)">
                    Ongedaan
                  </button>
                </div>
              }
            } @else if (familyLoading()) {
              <div class="variant-editor-card span-2" role="status" aria-label="Varianten laden"><app-skeleton kind="lines" [rows]="2" /></div>
            } @else if (familyLoadError()) {
              <div class="variant-editor-card variant-editor-card--error span-2" role="alert">
                <div><b>Varianten niet geladen</b><small>De andere productvelden blijven bewerkbaar.</small></div>
                <button class="btn btn--sm" type="button" (click)="retryFamily()">Opnieuw proberen</button>
              </div>
            } @else {
              <app-product-variant-group class="variant-editor-group span-2"
                                         [product]="draft()" [family]="family()"
                                         [disabled]="saving() || sharedFieldsBusy() || photoUploading() || agreementBusy() || translationSaving() || translationDirty()"
                                         (linked)="onVariantLinked($event)"
                                         (familyChange)="onFamilyChange($event)" />
            }
              </div>
            </details>
          </div>

          <details class="identity-extra identity-extra--measurements" [open]="desktop.active()">
            <summary><span>Afmetingen &amp; verpakking<small>Product, geschenkdoosje of display en barcode</small></span><span aria-hidden="true">⌄</span></summary>
          <div class="identity-layout__measurements">
          <fieldset class="measure-group">
            <legend>Productafmeting</legend>
            <div class="measure-grid measure-grid--4">
              <label class="measure-field">
                <span>Breedte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().dimensions.lengthCm"
                         (ngModelChange)="patchDimensions({ lengthCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
              <label class="measure-field">
                <span>Diepte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().dimensions.widthCm"
                         (ngModelChange)="patchDimensions({ widthCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
              <label class="measure-field">
                <span>Hoogte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().dimensions.heightCm"
                         (ngModelChange)="patchDimensions({ heightCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
              <label class="measure-field">
                <span>Gewicht</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().dimensions.weightKg"
                         (ngModelChange)="patchDimensions({ weightKg: num($event) })" />
                  <small>kg</small>
                </span>
              </label>
            </div>
            <p>Het artikel zelf, zonder de omdoos.</p>
          </fieldset>

          <!-- Presentation packaging: a gift box or display is a third size,
               between the bare article and the shipping carton. -->
          <fieldset class="measure-group">
            <legend>Geschenkdoosje of display</legend>
            <!-- Kind, count and price basis are set in the sales card (Verkoopprijs);
                 the physical facts of the packaging stay here. -->
            <p class="pss-basis-line"><b>{{ packagingLine() }}</b>
              <button class="linklike" type="button" (click)="editSalesSetup()">Wijzigen bij {{ desktop.active() ? 'Verkoopprijs' : 'Prijs' }} ›</button></p>
            @if ((draft().packaging?.kind ?? 'NONE') !== 'NONE') {
              <div class="measure-grid measure-grid--4 mt-8">
                <label class="measure-field">
                  <span>Breedte</span>
                  <span class="measure-field__control">
                    <input class="input num right" appDecimal
                           [ngModel]="draft().packaging.dimensions.lengthCm"
                           (ngModelChange)="patchPackagingDimensions({ lengthCm: num($event) })" />
                    <small>cm</small>
                  </span>
                </label>
                <label class="measure-field">
                  <span>Diepte</span>
                  <span class="measure-field__control">
                    <input class="input num right" appDecimal
                           [ngModel]="draft().packaging.dimensions.widthCm"
                           (ngModelChange)="patchPackagingDimensions({ widthCm: num($event) })" />
                    <small>cm</small>
                  </span>
                </label>
                <label class="measure-field">
                  <span>Hoogte</span>
                  <span class="measure-field__control">
                    <input class="input num right" appDecimal
                           [ngModel]="draft().packaging.dimensions.heightCm"
                           (ngModelChange)="patchPackagingDimensions({ heightCm: num($event) })" />
                    <small>cm</small>
                  </span>
                </label>
                <label class="measure-field">
                  <span>Gewicht incl. product</span>
                  <span class="measure-field__control">
                    <input class="input num right" appDecimal
                           [ngModel]="draft().packaging.dimensions.weightKg"
                           (ngModelChange)="patchPackagingDimensions({ weightKg: num($event) })" />
                    <small>kg</small>
                  </span>
                </label>
              </div>
              <p>Buitenmaat van {{ draft().packaging.kind === 'DISPLAY' ? 'de display, zoals die' : 'het geschenkdoosje, zoals dat' }} in de winkel staat. Het gewicht is dat van {{ draft().packaging.kind === 'DISPLAY' ? 'de gevulde display' : 'het geschenkdoosje mét het product erin' }}; daarmee rekent de omdoos.</p>
              <div class="field mt-8">
                <label for="p-packaging-barcode">Barcode op {{ draft().packaging.kind === 'DISPLAY' ? 'de display' : 'het geschenkdoosje' }} <span class="opt"></span></label>
<span class="magic-field">
              <input class="input mono" id="p-packaging-barcode" inputmode="numeric"
                       [ngModel]="draft().packaging.barcode" placeholder="EAN-13"
                       (ngModelChange)="patchPackaging({ barcode: $event }); check($event, 'packaging')" />
              <!-- The next free code from the company's EAN list, one tap. -->
              <button class="magic-field__btn" type="button" title="Vrije EAN uit de lijst halen"
                      aria-label="Vrije EAN uit de lijst halen" [disabled]="takingCode()"
                      (click)="takeCode('packaging')">✦</button>
            </span>
                @if (packagingCheck(); as result) {
                  <span class="hint" [class.danger-text]="!result.valid">{{ result.message }}</span>
                }
              </div>
            }
          </fieldset>

          <div class="field">
            <label for="p-inner">Barcode (stuk) <span class="opt"></span></label>
<span class="magic-field">
              <input class="input mono" id="p-inner" inputmode="numeric"
                   [ngModel]="draft().barcodeInner" placeholder="EAN-13"
                   (ngModelChange)="patch({ barcodeInner: $event }); check($event, 'inner')" />
              <!-- The next free code from the company's EAN list, one tap. -->
              <button class="magic-field__btn" type="button" title="Vrije EAN uit de lijst halen"
                      aria-label="Vrije EAN uit de lijst halen" [disabled]="takingCode()"
                      (click)="takeCode('inner')">✦</button>
            </span>
            @if (innerCheck(); as result) {
              <span class="hint" [class.danger-text]="!result.valid">{{ result.message }}</span>
            }
          </div>
          </div>
          </details>
        </div>
      </section>

      <!-- ============================================ foto's -->
      <section class="card editor-section erp-workspace__section" id="media" aria-labelledby="media-title">
        <div class="card__head section-head erp-workspace__section-head">
          <span class="section-head__number erp-workspace__section-index" aria-hidden="true">02</span>
          <div><h2 id="media-title">Foto's</h2></div>
          <span class="spacer"></span>
          <!-- The photo panel owns the website status pill; it is drawn here, next to the title. -->
          @if (photoWorkspace() === 'series') {
            @if (photosPanel()?.pillTemplate(); as pill) { <ng-container [ngTemplateOutlet]="pill" /> }
          }
        </div>
        <div class="card__body photo-workspace">
          @if (photoWorkspace() === 'series') {
            <!-- Series photos are part of the translation revision: a photo change under
                 unsaved or saving translations would make that save fail. -->
            <app-product-photos-panel
              [product]="draft()"
              [members]="family()?.members ?? []"
              [revision]="photoRevision()"
              [disabled]="saving() || sharedFieldsBusy() || translationSaving() || translationDirty()"
              [pick]="photoPick()"
              (pickHandled)="clearPhotoPick()"
              (changed)="refreshPhotoState()"
            />
          }
          <!-- Products outside a saved series keep the own-photo manager. It stays mounted
               so a queue picked before the first save survives the switch to the series panel. -->
          <div class="photo-scope-panel" [hidden]="photoWorkspace() === 'series'">
            <app-photo-manager
              [productId]="draft().id"
              [photos]="photoWorkspace() === 'series' ? [] : draft().photos"
              [disabled]="saving() || translationSaving() || translationDirty()"
              (changed)="onPhotosChanged($event)"
            />
            @if (family()) {
              <p class="photo-scope-hint">{{ isNew()
                ? 'Na het aanmaken beheer je hier ook de foto’s van de reeks en kies je per kleur de foto voor website en catalogus.'
                : 'Sla het product op in deze reeks; daarna beheer je hier ook de foto’s van de reeks.' }}</p>
            }
          </div>
        </div>
      </section>

      <!-- ============================================ verpakking -->
      <section class="card editor-section erp-workspace__section" id="packaging" aria-labelledby="packaging-title">
        <div class="card__head section-head erp-workspace__section-head">
          <span class="section-head__number erp-workspace__section-index" aria-hidden="true">03</span>
          <div><h2 id="packaging-title">Omdoos</h2><p>Doosinhoud, maten, gewicht en transportcapaciteit</p></div>
        </div>
        <div class="card__body">
          <fieldset class="measure-group">
            <legend>Kartonafmeting</legend>
            <div class="measure-grid">
              <label class="measure-field">
                <span>Breedte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().carton.lengthCm"
                         (ngModelChange)="patchCarton({ lengthCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
              <label class="measure-field">
                <span>Diepte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().carton.widthCm"
                         (ngModelChange)="patchCarton({ widthCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
              <label class="measure-field">
                <span>Hoogte</span>
                <span class="measure-field__control">
                  <input class="input num right" appDecimal
                         [ngModel]="draft().carton.heightCm"
                         (ngModelChange)="patchCarton({ heightCm: num($event) })" />
                  <small>cm</small>
                </span>
              </label>
            </div>
          </fieldset>
          <div class="form-grid">
            <div class="field">
              <label class="req" for="p-ppc">{{ salesUnit(draft()).pluralLabel }} per karton</label>
              <input class="input num right" id="p-ppc" type="number" min="1" step="1"
                     inputmode="numeric" [ngModel]="draft().carton.piecesPerCarton"
                     [placeholder]="autoCartonPieces() !== null ? 'auto: ' + autoCartonPieces() : ''"
                     (ngModelChange)="patchCarton({ piecesPerCarton: $event === null || $event === '' ? null : Math.max(1, Math.round(+$event)) })" />
              @if (autoCartonPieces() !== null) {
                <span class="hint">Leeg = automatisch uit de product- en kartonafmetingen.</span>
              }
              @if (quantityDetail(draft(), draft().carton.piecesPerCarton ?? autoCartonPieces() ?? 0); as detail) { <span class="hint">{{ detail }} per omdoos.</span> }
            </div>
            <div class="field">
              <label for="p-weight">Gewicht per karton <span class="opt"></span></label>
              <div class="input-affix">
                <input class="input num right" id="p-weight" appDecimal
                       inputmode="decimal" [ngModel]="draft().carton.weightKg"
                       [placeholder]="autoCartonWeight() !== null ? 'auto: ' + (autoCartonWeight() | num: 3) : ''"
                       (ngModelChange)="patchCarton({ weightKg: num($event) })" />
                <span class="input-affix__suffix">kg</span>
              </div>
              @if (autoCartonWeight() !== null) {
                <span class="hint">Leeg = aantal verkoopeenheden per karton × verpakt gewicht per eenheid.</span>
              }
            </div>
            <div class="field">
              <label for="p-20ft">{{ salesUnit(draft()).pluralLabel }} per 20ft GP <span class="opt"></span></label>
              <input class="input num right" id="p-20ft" type="number" min="1" max="2147483647" step="1"
                     inputmode="numeric" [ngModel]="draft().carton.piecesPer20Ft ?? null"
                     [placeholder]="isAutoGpCapacity(gpCapacity()) ? 'Auto: ' + (gpCapacity().value | num) : ''"
                     (ngModelChange)="patchCarton({ piecesPer20Ft: $event === null || $event === '' ? null : Math.max(1, Math.round(+$event)) })" />
              <span class="hint">Vul alleen een handmatig bevestigd aantal producteenheden in. Leeg = automatisch uit de omdoos of het bevestigde 40’ HC-aantal.</span>
              @if (isAutoGpCapacity(gpCapacity())) {
                <span class="hint"><b>Auto</b> · {{ gpCapacity().value | num }} {{ salesUnit(draft()).plural }}. {{ gpCapacityHint(gpCapacity(), draft().carton) }}</span>
              }
            </div>
            <div class="field">
              <label for="p-hc">{{ salesUnit(draft()).pluralLabel }} per 40' HC <span class="opt"></span></label>
              <input class="input num right" id="p-hc" type="number" min="1" step="1"
                     inputmode="numeric" [ngModel]="draft().carton.piecesPerHc ?? null"
                     [placeholder]="autoHcCapacity() !== null ? 'auto: ' + (autoHcCapacity() | num) : ''"
                     (ngModelChange)="patchCarton({ piecesPerHc: $event === null || $event === '' ? null : Math.max(1, Math.round(+$event)) })" />
              <span class="hint">Handmatig geteld. Leeg = automatisch uit de kartonafmetingen en verkoopeenheden per karton.</span>
            </div>
            <div class="field">
              <label for="p-outer">Omdoosbarcode <span class="opt"></span></label>
<span class="magic-field">
              <input class="input mono" id="p-outer" inputmode="numeric"
                     [ngModel]="draft().barcodeOuter" placeholder="EAN-13 of ITF-14"
                     (ngModelChange)="patch({ barcodeOuter: $event }); check($event, 'outer')" />
              <!-- The next free code from the company's EAN list, one tap. -->
              <button class="magic-field__btn" type="button" title="Vrije EAN uit de lijst halen"
                      aria-label="Vrije EAN uit de lijst halen" [disabled]="takingCode()"
                      (click)="takeCode('outer')">✦</button>
            </span>
              @if (outerCheck(); as result) {
                <span class="hint" [class.danger-text]="!result.valid">{{ result.message }}</span>
              }
            </div>
          </div>
          <div class="alert alert--info mt-8">
            <span class="alert__icon">◈</span>
            <div>
              <b>{{ cartonCbm() | cbm }} per doos</b> ({{ pieceCbm() | num: 5 }} m³ per {{ salesUnit(draft()).singular }}).
            </div>
          </div>

        </div>
      </section>

      <!-- ======================================== purchasing -->
    <section class="card editor-section erp-workspace__section" id="purchasing" aria-labelledby="purchasing-title">
      <div class="card__head section-head erp-workspace__section-head">
        <span class="section-head__number erp-workspace__section-index" aria-hidden="true">04</span>
        <div><h2 id="purchasing-title">Inkoop</h2><p>Leveranciers, EXW-prijs en kostprijsopbouw</p></div>
      </div>
      <div class="card__body">
        @if (purchaseMode() === 'rows') {
          <app-product-supplier-list [productId]="draft().id ?? 0" [rows]="supplierRows()" [suppliers]="suppliers()"
                                     [unitSingular]="salesUnit(draft()).singular" [disabled]="formWriteBusy()" [desktop]="desktop.active()"
                                     (changed)="onSupplierRowsChanged($event)" (reload)="reloadSupplierRows()" />
        } @else if (purchaseMode() === 'loading') {
          <div class="supplier-rows-loading" role="status" aria-label="Leveranciers laden"><app-skeleton kind="lines" [rows]="2" /></div>
        } @else if (purchaseMode() === 'legacy' && supplierRowsState() === 'error') {
          <p class="supplier-rows-error" role="status">Leveranciers konden niet laden · <button class="linklike" type="button" (click)="reloadSupplierRows()">Opnieuw</button></p>
        }
        <div class="form-grid">
          @if (purchaseMode() === 'new' || purchaseMode() === 'legacy') {
          <div class="field">
            <label class="req" for="p-exw">EXW-prijs per {{ salesUnit(draft()).singular }}</label>
            <input class="input num right" id="p-exw" appDecimal cents
                   inputmode="decimal" [ngModel]="draft().exwPrice"
                   (ngModelChange)="patch({ exwPrice: +$event })" />
          </div>
          <div class="field">
            <label for="p-cur">Munt</label>
            <select class="select" id="p-cur" [ngModel]="draft().exwCurrency"
                    (ngModelChange)="patch({ exwCurrency: $event })">
              <option value="USD">USD — dollar</option>
              <option value="CNY">CNY — Chinese yuan</option>
              <option value="EUR">EUR — euro</option>
            </select>
          </div>
          <div class="field">
            <label for="p-extra">Extra kost per {{ salesUnit(draft()).singular }} (bijvoorbeeld display, geschenkdoosje) <span class="opt"></span></label>
            <div class="input-affix">
              <input class="input num right" id="p-extra" appDecimal cents
                     inputmode="decimal" [ngModel]="draft().extraUnitCost"
                     (ngModelChange)="patch({ extraUnitCost: +$event })" />
              <span class="input-affix__suffix">{{ draft().exwCurrency }}</span>
            </div>
            <span class="hint">Wat de leverancier per {{ salesUnit(draft()).singular }} extra rekent bovenop de EXW-prijs: een display, een giftbox, een inlay. Telt mee in de kostprijs.</span>
          </div>
          }
          <div class="field">
            <label for="p-hs">HS-code <span class="opt"></span></label>
            <select class="select" id="p-hs" [ngModel]="draft().hsCode"
                    (ngModelChange)="patch({ hsCode: $event })">
              <option value="">— geen tariefcode —</option>
              @for (code of hsCodes(); track code.code) {
                <option [value]="code.code">
                  {{ code.code }} — {{ code.description }} ({{ code.dutyRatePct }} %)
                </option>
              }
            </select>
            <span class="hint">Bepaalt het invoerrecht op de inkoopcalculatie.</span>
          </div>
        </div>

        @if (draft().landedCostEur) {
          <div class="stat-row stat-row--sub">
            <span>Kostprijs incl. vracht &amp; rechten</span>
            <span class="num strong rose-text">{{ draft().landedCostEur | eur }}</span>
          </div>
          <div class="stat-row stat-row--muted">
            <span>Berekend uit {{ draft().landedCostSource }}</span>
            <span>@if (draft().id !== null) {<button class="linklike" type="button" (click)="costHistoryOpen.set(true)">Kostprijshistoriek ›</button>}</span>
          </div>
        } @else {
          <div class="alert alert--warn mt-8">
            <span class="alert__icon">!</span>
            <div>Nog geen kostprijs. Zet dit product op een inkoopcalculatie.</div>
          </div>
        }
      </div>
    </section>


      <!-- ============================================= sales -->
      <section class="card editor-section erp-workspace__section" id="sales" aria-labelledby="sales-title">
        <div class="card__head section-head erp-workspace__section-head">
          <span class="section-head__number erp-workspace__section-index" aria-hidden="true">05</span>
          <div><h2 id="sales-title">Verkoop</h2><p>Hoe je verkoopt, catalogusprijs en marge</p></div>
        </div>
        <div class="card__body">
          <!-- How the product is sold: unit name, packaging and count, price
               basis and order step in one card (2026-10-15). -->
          <app-product-sales-setup
            [product]="draft()" [saved]="savedDraft()" [units]="unitChoiceList()" [price]="salesPrice()"
            [fixedPrice]="priceStrategy() === 'FIXED'" [cartonCount]="draft().carton.piecesPerCarton || autoCartonPieces()"
            [family]="family()" [disabled]="formWriteBusy()" [desktop]="desktop.active()" [(expanded)]="salesSetupOpen"
            (packagingChange)="patchPackaging($event)" (priceChange)="setFixedSalesPrice($event)"
            (copyToFamily)="openSharedFields(['PACKAGING'])" (editCarton)="focusField('packaging', 'p-ppc')" />

          <fieldset class="price-method">
            <legend>Catalogusprijs</legend>
            <div class="price-method__options" role="group" aria-label="Prijsstrategie">
              <button type="button"
                      [class.price-method__active]="priceStrategy() === 'FIXED'"
                      [attr.aria-pressed]="priceStrategy() === 'FIXED'"
                      (click)="setPriceStrategy('FIXED')">
                <b>Vaste verkoopprijs per {{ salesUnit(draft()).singular }}</b>
                <small>Blijft hetzelfde bedrag</small>
              </button>
              <button type="button"
                      [class.price-method__active]="priceStrategy() === 'MARKUP'"
                      [attr.aria-pressed]="priceStrategy() === 'MARKUP'"
                      (click)="setPriceStrategy('MARKUP')">
                <b>Kostprijs + opslag</b>
                <small>Beweegt mee met je kostprijs</small>
              </button>
            </div>
          </fieldset>

          @if (priceStrategy() === 'MARKUP') {
            <div class="field">
              <label for="p-markup">Opslag op kostprijs</label>
              <div class="input-affix">
                <input class="input num right" id="p-markup" type="number" min="0" step="1"
                       inputmode="decimal" [ngModel]="draft().markupPct"
                       (ngModelChange)="setMarkup($event)" />
                <span class="input-affix__suffix">%</span>
              </div>
              <span class="hint">De verkoopprijs wordt opnieuw berekend als de kostprijs wijzigt.</span>
            </div>
          } @else {
            <div class="field">
              <label class="req" for="p-price">Vaste verkoopprijs per {{ salesUnit(draft()).singular }}</label>
              <div class="input-affix">
                <input class="input num right" id="p-price" appDecimal cents roundUp
                       inputmode="decimal" [ngModel]="draft().fixedSalesPriceEur"
                       [placeholder]="draft().landedCostEur
                         ? 'kostprijs ' + (draft().landedCostEur | eur: 2) : ''"
                       (ngModelChange)="setFixedSalesPrice($event)" />
                <span class="input-affix__suffix">EUR / {{ salesUnit(draft()).singular }}</span>
              </div>
              @if (otherPrice(draft(), draft().fixedSalesPriceEur); as other) { <span class="hint"><b>{{ other.text }}</b></span> }
              @if ((draft().fixedSalesPriceEur ?? 0) <= 0) {
                <span class="hint danger-text">Vul een bedrag hoger dan € 0 in.</span>
              } @else if (draft().landedCostEur; as landed) {
                @if (draft().fixedSalesPriceEur; as fixed) {
                  <span class="hint"
                        [class.warn-text]="fixed < landed">
                    Kostprijs {{ landed | eur: 2 }} —
                    @if (fixed < landed) {
                      deze prijs ligt <b>onder kostprijs</b>
                    } @else {
                      marge {{ shownDifference(fixed, landed) | eur }} per {{ salesUnit(draft()).singular }}
                    }
                  </span>
                } @else {
                  <span class="hint">Kostprijs {{ landed | eur: 2 }}</span>
                }
              } @else {
                <span class="hint">Dit bedrag blijft gelijk als je kostprijs later verandert.</span>
              }
            </div>
          }
          <div class="price-preview">
            <div>
              <span class="price-preview__label">Catalogusprijs per {{ salesUnit(draft()).singular }}</span>
              <strong class="num">{{ salesPrice() | eur }}</strong>
              <small>{{ priceStrategy() === 'FIXED' ? 'Vaste prijs' : 'Kostprijs + opslag' }}</small>
              @if (otherPrice(draft(), salesPrice()); as other) { <small>{{ other.text }}</small> }
              <!-- Customers with an own price: a chip, and once the price is typed "2 klanten hebben een eigen prijs". -->
              <app-product-customer-prices class="pcu-dark" [product]="savedDraft()" [changed]="savedPriceDiffers()" />
            </div>
            <!-- Two aligned rows: label left, figure right, nothing wraps. -->
            <dl class="price-preview__meta">
              <dt>Voorraad</dt>
              <dd class="num">{{ workspaceStockLabel() }}</dd>
              <dt>Marge per {{ salesUnit(draft()).singular }}</dt>
              <dd class="num">{{ unitMargin() | eur }}</dd>
            </dl>
          </div>
          <app-product-channel-price [product]="draft()" [initialLocationId]="ticaStockLocationId()" [initialLocationName]="ticaLocation()" [editable]="true" [disabled]="formWriteBusy()" />
        </div>
      </section>

      <!-- ======================================== stock -->
      <!-- Stock lives apart from the product form: purchase receipts feed
           it, a recount corrects it on the spot, and the book below says
           where every figure came from. -->
      <section class="card editor-section erp-workspace__section" id="stock" aria-labelledby="stock-title">
        <div class="card__head section-head erp-workspace__section-head">
          <span class="section-head__number erp-workspace__section-index" aria-hidden="true">06</span>
          <div><h2 id="stock-title">Voorraad</h2><p>Locaties, correcties, schade en bewegingen</p></div>
          <span class="spacer"></span>
          @if (!isNew() && stockLevels(); as levels) {
            <strong class="num stock-now">{{ workspaceStockLabel() }}</strong>
          }
        </div>
        <div class="card__body">
          @if (isNew()) {
            <p class="hint">Voorraad komt er zodra het product is aangemaakt.</p>
          } @else {
            <!-- One line per location. The warehouse is what the website
                 sells from; a stand sells on the spot. Correcting is per
                 line, saved at once, apart from Opslaan. -->
            @if (stockLevels(); as levels) {
              <!-- The same smart shape as the stock page: type straight into
                   a tile and the correction books itself; the actions sit in
                   one iOS-style row below. -->
              <p class="hint stock-hint">@if (wideEditor()) { Een ontvangen inkooporder verhoogt de voorraad automatisch. } @else { Tik een getal aan en het wordt meteen als correctie geboekt. Groeit vanzelf wanneer een inkooporder op Ontvangen gaat. }</p>
              <div class="history-levels stock-tiles">
                @for (level of levels; track level.locationId) {
                  <label class="history-levels__tile">
                    <small>{{ level.name }}{{ level.countsForWebsite ? ' · alle kanalen' : '' }}</small>
                    <input class="history-levels__qty num" type="text" inputmode="numeric" autocomplete="off"
                           [attr.aria-label]="'Voorraad op ' + level.name"
                           [value]="level.quantity"
                           (keydown.enter)="$any($event.target).blur()"
                           (keydown.escape)="$any($event.target).value = level.quantity; $any($event.target).blur()"
                           (change)="quickSetStock(level, $any($event.target))" />
                    @if (level.loosePieces) { <small>+ {{ looseText(level.loosePieces, draft()) }} · blijven behouden</small> }
                  </label>
                }
              </div>

              <!-- One action at a time, each in its own sheet - the same
                   pattern as the stock page. -->
              <div class="book-actions book-actions--two" role="group" aria-label="Voorraadacties">
                @if (levels.length > 1) {
                  <button class="book-action" type="button" (click)="openBooking('TRANSFER')">
                    <i aria-hidden="true">⇄</i><span>Verplaatsen</span>
                  </button>
                } @else {
                  <a class="book-action" routerLink="/stock-locations">
                    <i aria-hidden="true">+</i><span>Locatie</span>
                  </a>
                }
                <button class="book-action" type="button" (click)="openBooking('DAMAGED')">
                  <i aria-hidden="true" class="book-action__warn">!</i><span>Stuk / demo</span>
                </button>
              </div>
              @if (lossCounters(); as loss) {
                @if (loss.damaged || loss.demo) {
                  <p class="stock-loss">
                    @if (loss.damaged) { <span><b>{{ loss.damaged | num }}</b> beschadigd</span> }
                    @if (loss.demo) { <span><b>{{ loss.demo | num }}</b> als demo weggegeven</span> }
                  </p>
                }
              }
            } @else {
              <app-skeleton kind="lines" [rows]="2" />
            }

            @if (savedFamily(); as saved) {
              <app-website-stock-action [family]="saved" [productId]="draft().id" [disabled]="saveBusy() || stockSaving()"
                                        (open)="websiteStockOpen.set(true)" />
            }
            <h3 class="stock-history__title">Geschiedenis</h3>
            @if (stockHistory(); as history) {
              @if (history.length) {
                <!-- Swipe a line left to show its bin; deleting always asks
                     first (there is no undo), and the count itself never changes. -->
                <ol class="stock-history">
                  @for (move of editorHistoryOpen() ? history : history.slice(0, 2); track move.id) {
                    <li class="swipe stock-history__item" [class.swipe--open]="moveSwiped() === move.id"
                        [class.swipe--dragging]="moveDragging() === move.id"
                        [class.stock-history__item--leaving]="moveDeleting() === move.id"
                        [style.--swipe-offset]="moveDragging() === move.id ? moveOffset() + 'px' : null">
                      <div class="swipe__row stock-history__row"
                           (touchstart)="moveSwipeStart($event, move.id)"
                           (touchmove)="moveSwipeMove($event, move)"
                           (touchend)="moveSwipeEnd(move)"
                           (touchcancel)="moveSwipeEnd(move)"
                           (click)="moveSwiped() !== null && moveSwiped.set(null)">
                        <span class="stock-history__delta num" [class.stock-history__delta--minus]="move.delta * (move.unitPieces || 1) + (move.looseDelta || 0) < 0">
                          {{ moveDelta(move, draft()) }}
                        </span>
                        <span class="stock-history__what">
                          <b>{{ move.kindLabel }}@if (move.reference) { {{ move.kind === 'TRANSFER_OUT' || move.kind === 'TRANSFER_IN' ? '' : '·' }} {{ move.reference }}}</b>
                          <small>@if (move.locationName) { {{ move.locationName }} · }{{ move.at | dateTimeNl }} · {{ move.actor }}</small>
                          <app-stock-movement-source [move]="move" />
                        </span>
                        <span class="stock-history__after num">= {{ moveAfter(move, draft()) }}</span>
                        @if (canDeleteMove(move)) { <button class="stock-history__bin" type="button" title="Regel verwijderen"
                                aria-label="Regel verwijderen" (click)="deleteMove(move); $event.stopPropagation()">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M4 7h16" /><path d="M9 7V5h6v2" />
                            <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
                          </svg>
                        </button> }
                      </div>
                      @if (canDeleteMove(move)) { <button class="swipe__delete" type="button" [disabled]="moveDeleting() !== null"
                              aria-label="Regel verwijderen" (click)="deleteMove(move)">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M4 7h16" /><path d="M9 7V5h6v2" />
                          <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
                        </svg>
                      </button> }
                    </li>
                  }
                </ol>
                @if (history.length > 2) {
                  <button class="history-more" type="button" [attr.aria-expanded]="editorHistoryOpen()"
                          (click)="editorHistoryOpen.set(!editorHistoryOpen())">
                    {{ editorHistoryOpen() ? 'Minder tonen' : 'Alles tonen (' + history.length + ')' }}
                    <i class="history-more__chev" [class.history-more__chev--open]="editorHistoryOpen()" aria-hidden="true"></i>
                  </button>
                }
              } @else {
                <p class="hint">Nog geen bewegingen geboekt. Alles wat vanaf nu binnenkomt of geteld wordt, staat hier.</p>
              }
            } @else {
              <app-skeleton kind="lines" [rows]="2" />
            }
          }
        </div>
      </section>

      <!-- Several suppliers: another supplier's row shows its own note and photos (saved through the row's note call). -->
      <app-product-supplier-agreement-editor
        class="card editor-section erp-workspace__section" id="agreements"
        [productId]="draft().id"
        [supplierId]="agreementOtherRow()?.supplierId ?? draft().supplierId"
        [persistedSupplierId]="agreementOtherRow()?.supplierId ?? savedSupplierId()"
              [productDirty]="dirty()"
        [supplierName]="agreementOtherRow()?.supplierName ?? selectedSupplierName()"
        [note]="agreementNote()"
        [sharingAllowed]="!agreementOtherRow()"
        [disabled]="saving() || photoUploading() || translationSaving()"
        (noteChange)="changeAgreementNote($event)"
        (applicabilitySaved)="agreementGroupSaved()"
      >
        @if (agreementChoices().length >= 2) {
          <div agreementSupplier class="field agreement-supplier">
            <label for="pa-supplier">Leverancier</label>
            <select class="select" id="pa-supplier" [disabled]="agreementDirty()" [attr.title]="agreementDirty() ? 'Eerst opslaan' : null"
                    [ngModel]="agreementSelectedId()" (ngModelChange)="agreementSupplierId.set($event)">
              @for (choice of agreementChoices(); track choice.id) {
                <option [ngValue]="choice.id">{{ choice.label }}</option>
              }
            </select>
          </div>
        }
      </app-product-supplier-agreement-editor>

      <!-- Public content is desktop work: long texts, translations and
           image curation do not belong on a phone at the fair. -->
      <div class="editor-desktop-only erp-workspace__section" id="publication">
      <app-product-publication-editor
        [expanded]="activeTab() === 'publication'"
        [product]="draft()"
        [family]="family()"
        [savedFamily]="savedFamily()"
        [categories]="categories()"
        [busy]="saving() || photoUploading() || agreementBusy() || translationSaving()"
        [familyLoading]="familyLoading()"
        [familyLoadError]="familyLoadError()"
        (productChange)="draft.set($event)"
        (familyChange)="onFamilyChange($event)"
        (websiteStockRequested)="websiteStockOpen.set(true)"
        (createFamilyRequested)="startNewFamily()"
        (retryFamilyRequested)="retryFamily()"
        (translationDirtyChange)="translationDirty.set($event)"
        (translationSavingChange)="translationSaving.set($event)"
        (translationsSaved)="onPublicTranslationsSaved($event)"
      />
      </div>

      @if (publishFix(); as plan) {
        <app-sheet title="Even invullen om op te slaan" (closed)="publishFix.set(null)">
          <div body>
            <p class="small muted" style="margin:0 0 12px">
              Dit product zit in een gepubliceerde familie. Zonder deze gegevens zou de
              website-pagina van <b>{{ plan.family }}</b> stukgaan, daarom is de wijziging
              nog niet opgeslagen. Vul ze hier in en het gaat meteen door.
            </p>
            @for (item of plan.items; track item.field) {
              <div class="fix-item">
                <div class="fix-item__head">
                  <b>{{ item.label }} vertalen</b>
                  @if (item.base) {
                    <button class="linklike" type="button" (click)="fillAll(item, item.base)">
                      "{{ item.base }}" overal
                    </button>
                  }
                </div>
                <div class="fix-item__grid">
                  @for (lang of item.languages; track lang) {
                    <label class="fix-item__lang">
                      <span>{{ lang }}</span>
                      <input class="input input--sm" [value]="item.values[lang] ?? ''"
                             (input)="item.values[lang] = $any($event.target).value" />
                    </label>
                  }
                </div>
              </div>
            }
            @if (plan.swatch) {
              <div class="fix-item">
                <div class="fix-item__head"><b>Kleurstaal voor "{{ draft().colour }}"</b></div>
                <label class="fix-item__lang" style="max-width:200px">
                  <span>Kleur</span>
                  <input type="color" [value]="plan.swatchHex"
                         (input)="plan.swatchHex = $any($event.target).value" />
                </label>
              </div>
            }
            @for (note of plan.notes; track note) {
              <div class="fix-note">{{ note }}</div>
            }
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" (click)="publishFix.set(null)">Annuleren</button>
            <button class="btn btn--primary" type="button" [disabled]="saving()"
                    (click)="applyPublishFix()">
              {{ plan.items.length || plan.swatch ? 'Invullen en opslaan' : 'Sluiten' }}
            </button>
          </div>
        </app-sheet>
      }

      @if (sharedFieldsOpen()) {
        @if (family(); as group) {
          <app-product-family-shared-fields-sheet
            [open]="true"
            [source]="draft()"
            [family]="group"
            [products]="catalogueProducts()"
            [busy]="sharedFieldsBusy()"
            [saveFirst]="dirty() || familyDirty() || agreementDirty()"
            [initialFields]="sharedFieldsInitial()"
            (close)="closeSharedFields()"
            (apply)="applySharedFields($event)" />
        }
      }

      @if (leaveQuestion(); as answer) {
        <app-sheet title="Wijzigingen opslaan?" (closed)="answer(null)">
          <div body>
            <p class="small muted" style="margin:0">
              Je hebt dit product gewijzigd maar nog niet opgeslagen.
            </p>
          </div>
          <div foot style="display:contents">
            <button class="btn btn--quiet" type="button" (click)="answer(false)">Niet opslaan</button>
            <button class="btn btn--primary" type="button" (click)="answer(true)">Opslaan</button>
          </div>
        </app-sheet>
      }

      @if (costHistoryOpen() && draft().id !== null) {
        <app-product-cost-history-sheet [product]="savedDraft() ?? draft()" (closed)="costHistoryOpen.set(false)" />
      }

      @if (copying()) {
        <app-sheet title="Nieuwe variant" (closed)="closeCopySheet()">
          <div body class="variant-copy">
            <section class="variant-copy__source" aria-label="Bronproduct">
              <span class="variant-copy__eyebrow">Kopie van · laatst opgeslagen</span>
              <strong>{{ copySource().name }}</strong>
              <div>
                @if (copySource().sku) { <span class="mono">{{ copySource().sku }}</span> }
                <span>{{ copySource().colour || 'Geen kleur' }}</span>
                @if (copySource().variantSize) { <span>{{ copySource().variantSize }}</span> }
              </div>
              <small>
                @if (copySource().familyId) {
                  Variantgroep: {{ family()?.name || copySource().name }}
                } @else {
                  Nog geen varianten gekoppeld
                }
              </small>
            </section>

            <p class="variant-copy__explanation">
              Productafmetingen, verpakking en prijzen gaan mee. De nieuwe variant start met
              <b>0 voorraad</b>; foto's, barcodes en publicatiestatussen gaan niet mee.
            </p>

            @if (copyVariantLoading()) {
              <div class="small muted" role="status">
                Bestaande varianten controleren…
              </div>
            } @else if (copyVariantCheckFailed()) {
              <div class="alert alert--danger" role="alert">
                <span>Controle van bestaande varianten lukte niet.</span>
                <button class="btn btn--sm" type="button" (click)="loadCopyVariants()">
                  Opnieuw proberen
                </button>
              </div>
            } @else if (copyVariants().length) {
              <div class="variant-copy__existing">
                <span class="tiny muted">Bestaat al bij de gekoppelde producten</span>
                <div>
                  @for (variant of copyVariants(); track variant.id) {
                    <span class="badge badge--neutral variant-chip">
                      {{ variant.colour || 'Geen kleur' }}
                      @if (variant.variantSize) { <span>· {{ variant.variantSize }}</span> }
                      @if (variant.sku) { <small class="mono">{{ variant.sku }}</small> }
                    </span>
                  }
                </div>
              </div>
            }

            <div class="variant-copy__options">
            <div class="field variant-copy__field">
              <label for="copy-colour">Kleur <span class="opt"></span></label>
              <select class="select" id="copy-colour" data-initial-focus
                      [ngModel]="copyColourChoice()"
                      (ngModelChange)="pickCopyColour($event)"
                      [attr.aria-invalid]="copyVariantConflict() ? 'true' : null"
                      aria-describedby="copy-variant-help">
                <option value="">Geen kleur</option>
                @for (option of standardColours(); track option) {
                  <option [value]="option">{{ option }}</option>
                }
                <option value="__other__">Andere kleur invoeren…</option>
              </select>
              @if (copyCustomColour()) {
                <input class="input" aria-label="Andere kleur voor de nieuwe variant"
                       placeholder="Bijv. Terracotta" maxlength="80" autocomplete="off"
                       [ngModel]="copyColour()"
                       (ngModelChange)="setCopyColour($event)" />
              }
              <div style="display:flex;gap:6px">
                <label class="colour-swatch-picker" title="Optionele exacte kleurstaal">
                  <input class="sr-only" type="color"
                         [value]="pickerColour(copyColourHex())"
                         (input)="setCopyColourHex($event)" />
                  @if (copyColourHex()) {
                    <i [style.backgroundColor]="copyColourHex()" aria-hidden="true"></i>
                    <span>{{ copyColourHex() }}</span>
                  } @else {
                    <span>+ Kleurstaal</span>
                  }
                </label>
                @if (copyColourHex()) {
                  <button class="btn btn--sm" type="button" aria-label="Kleurstaal wissen"
                          style="width:38px;padding:0"
                          title="Kleurstaal wissen" (click)="copyColourHex.set(null)">×</button>
                }
              </div>
            </div>

            <div class="field variant-copy__field">
              <label for="copy-size">Maat <span class="opt"></span></label>
              <input class="input" id="copy-size" maxlength="80"
                     placeholder="Bijv. S, XL of 30 cm"
                     [ngModel]="copySize()" (ngModelChange)="copySize.set($event)"
                     [attr.aria-invalid]="copyVariantConflict() ? 'true' : null"
                     aria-describedby="copy-variant-help" />
            </div>
            </div>

            @if (copyVariantConflict(); as conflict) {
              <span class="hint danger-text" id="copy-variant-help">{{ conflict }}</span>
            } @else {
              <span class="hint" id="copy-variant-help">
                Pas kleur, maat of beide aan. Dezelfde kleur kan in meerdere maten bestaan.
              </span>
            }

            <div class="field">
              <label for="copy-sku">Artikelcode (SKU)</label>
              <span class="magic-field">
                <input class="input mono" id="copy-sku" maxlength="255" spellcheck="false" autocomplete="off"
                       [ngModel]="copySku()" (ngModelChange)="copySku.set($event); copySkuSuggester.type($event)"
                       [attr.aria-invalid]="copySkuConflict() ? 'true' : null"
                       aria-describedby="copy-sku-hint" />
                <button class="magic-field__btn" type="button" title="AI een code laten kiezen"
                        aria-label="AI een code laten kiezen"
                        [disabled]="copySkuSuggester.busy() || !copySkuKey()"
                        (click)="copySkuSuggester.again()">✦</button>
              </span>
              @if (copySkuConflict(); as conflict) {
                <div id="copy-sku-hint"><ng-container *ngTemplateOutlet="skuWarning; context: { $implicit: conflict }" /></div>
              } @else {
                <span class="hint" id="copy-sku-hint" role="status">{{ copySkuSuggester.note() || (copySku() ? 'Unieke code: model–maat–kleur.' : 'AI kiest een code zodra de kleur of maat anders is.') }}</span>
              }
            </div>

            @if (!copySource().familyId) {
              <p class="hint">De kopie wordt meteen als variant aan dit product gekoppeld.</p>
            }
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" [disabled]="saving()"
                    (click)="closeCopySheet()">Annuleren</button>
            <button class="btn btn--primary" type="button"
                    [disabled]="!canCopyVariant()" (click)="copy()">
              {{ saving() ? 'Variant maken…' : 'Variant maken' }}
            </button>
          </div>
        </app-sheet>
      }
      </fieldset>

      <!-- A wide desk keeps the figures the form drives in view: the cost
           chain, the carton, what still blocks saving or publishing, and
           the ways out. Narrower screens leave it out; the hero carries the two numbers. -->
      <aside class="editor-rail" aria-label="Samenvatting van dit product">
        <section class="editor-rail__card">
          <h3>Kostprijs &amp; marge</h3>
          <div class="desk-chain">
            <div class="desk-chain__row"><i></i><span>EXW-prijs <small>{{ draft().exwCurrency || 'USD' }}@if (draft().extraUnitCost) { · + {{ draft().extraUnitCost | amount }} extra per {{ salesUnit(draft()).singular }} }</small></span><b>{{ draft().exwPrice !== null && draft().exwPrice !== undefined ? (draft().exwPrice | amount) : '—' }}</b></div>
            <div class="desk-chain__row desk-chain__row--sub"><i>=</i><span>Kostprijs <small>@if (draft().landedCostSource) {geland · uit <span class="pe-nowrap">{{ draft().landedCostSource }}</span>} @else {nog geen calculatie}</small></span><b>{{ draft().landedCostEur !== null && draft().landedCostEur !== undefined ? (draft().landedCostEur | eur: 2) : '—' }}</b></div>
            <div class="desk-chain__row"><i>+</i><span>{{ priceStrategy() === 'FIXED' ? 'Vaste verkoopprijs' : 'Opslag' }} <small>{{ priceStrategy() === 'FIXED' ? 'los van de kost' : (draft().markupPct ?? 0) + ' % op de kostprijs' }}</small></span><b>{{ priceStrategy() === 'FIXED' ? '' : (unitMargin() | eur) }}</b></div>
            <div class="desk-chain__row desk-chain__row--total"><i>=</i><span>Verkoopprijs per {{ salesUnit(draft()).singular }} <small>marge {{ unitMargin() | eur: 2 }} · {{ marginPercent() | num: 0 }} %</small></span><b>{{ salesPrice() > 0 ? (salesPrice() | eur: 2) : '—' }}</b></div>
          </div>
          <button class="linklike editor-rail__link" type="button" (click)="showTab('sales')">Prijs aanpassen ›</button>
        </section>

        <section class="editor-rail__card">
          <h3>Omdoos</h3>
          <dl class="desk-facts">
            <div><dt>Inhoud</dt><dd>{{ (draft().carton.piecesPerCarton || autoCartonPieces()) ? ((draft().carton.piecesPerCarton || autoCartonPieces()) | num) + ' ' + salesUnit(draft()).plural : '—' }}@if (!draft().carton.piecesPerCarton && autoCartonPieces()) { <small>automatisch uit de maten</small> }</dd></div>
            <div><dt>Maat</dt><dd>{{ draft().carton.lengthCm && draft().carton.widthCm && draft().carton.heightCm ? (draft().carton.lengthCm | num) + ' × ' + (draft().carton.widthCm | num) + ' × ' + (draft().carton.heightCm | num) + ' cm' : '—' }}<small>{{ cartonCbm() | cbm }} per doos · {{ pieceCbm() | cbm }} per {{ salesUnit(draft()).singular }}</small></dd></div>
            <div><dt>Gewicht</dt><dd>{{ draft().carton.weightKg ? (draft().carton.weightKg | kg) : (autoCartonWeight() ? (autoCartonWeight() | kg) : '—') }}@if (!draft().carton.weightKg && autoCartonWeight()) { <small>uit het stukgewicht</small> }</dd></div>
            <div><dt>20ft GP</dt><dd>{{ gpCapacity().value !== null ? (gpCapacity().value | num) + ' ' + salesUnit(draft()).plural : '—' }}<small [title]="gpCapacityHint(gpCapacity(), draft().carton)">{{ isAutoGpCapacity(gpCapacity()) ? 'Auto' : gpCapacity().source === 'MANUAL' ? 'handmatig bevestigd' : 'onvoldoende gegevens' }}</small></dd></div>
            <div><dt>40' HC</dt><dd>{{ (draft().carton.piecesPerHc || autoHcCapacity()) ? ((draft().carton.piecesPerHc || autoHcCapacity()) | num) + ' ' + salesUnit(draft()).plural : '—' }}</dd></div>
          </dl>
          <button class="linklike editor-rail__link" type="button" (click)="showTab('packaging')">Omdoos aanpassen ›</button>
        </section>

        <section class="editor-rail__card" [class.editor-rail__card--warn]="missingFields().length">
          <h3>{{ missingFields().length ? 'Nog in te vullen' : 'Klaar om op te slaan' }}</h3>
          @if (missingFields().length) {
            <ul class="editor-rail__list">
              @for (item of missingFields(); track item.field) {
                <li><button type="button" (click)="focusField(item.tab, item.field)"><i aria-hidden="true">!</i><span>{{ item.label }}</span><b aria-hidden="true">›</b></button></li>
              }
            </ul>
          } @else {
            <p class="editor-rail__ok"><span aria-hidden="true">✓</span> Leverancier, naam, kleur, omdoos en prijs zijn ingevuld.</p>
          }
          @if (readinessIssues().length) {
            <p class="editor-rail__note">Website: {{ readinessIssues().length }} {{ readinessIssues().length === 1 ? 'punt' : 'punten' }} open. <button class="linklike" type="button" (click)="showTab('publication')">Bekijken ›</button></p>
          }
        </section>

      </aside>
    </div>

    @if (!desktop.active()) {
      @if (!hybrid() && !wideEditor()) {
        <nav class="erp-workspace__mobile-actions product-editor-dock" aria-label="Product opslaan">
          <span class="product-editor-dock__context" [class.product-editor-dock__photos]="dockPhotoNote()" role="status">
            <strong>{{ mobileSaveStatus() }}</strong>
            <small>{{ dockPhotoNote() ? 'Hier hoef je niet op te slaan' : saveBusy() ? 'Even geduld' : skuConflict() ? 'Kies een andere SKU' : workspaceDirty() ? 'Bewaar deze productvariant' : channelPrices()?.dirty() ? 'Gebruik de knop bij de TICA-prijs' : 'Je kunt verder bewerken' }}</small>
          </span>
          <button class="btn product-editor-dock__save" type="button"
                  [class.btn--primary]="workspaceDirty()"
                  [class.erp-workspace__primary--dirty]="workspaceDirty()"
                  [disabled]="mobileSave().disabled" (click)="save()">
            <span class="product-save-check" aria-hidden="true">✓</span>{{ mobileSave().label }}
          </button>
        </nav>
      }
      @if (mobileSectionsOpen()) {
        <app-sheet [title]="hybrid() ? moreLabel() : 'Productonderdelen'" (closed)="mobileSectionsOpen.set(false)">
          <div body class="product-section-sheet">
          @if (hybrid()) {
            <div class="desk-actions" role="group" aria-label="Overige productonderdelen">
              @for (tab of additionalTabs(); track tab.id) {
                <button class="desk-action" type="button" [attr.data-section]="tab.id"
                        [attr.aria-pressed]="activeTab() === tab.id" (click)="showTab(tab.id)">
                  <app-icon [name]="tabIcon(tab.id)" [size]="19" />
                  <span><b>{{ tab.label }}</b><small>{{ tabDescription(tab.id) }}</small></span>
                  @if (activeTab() === tab.id) { <app-icon name="tick" [size]="18" /> }
                </button>
              }
            </div>
            @if (!isNew()) {
              <h3>Acties</h3>
              <div class="desk-actions" role="group" aria-label="Productacties">
                @for (item of toolbarMenuItems(); track item.id) {
                  <button class="desk-action" type="button" [class.desk-action--danger]="item.danger"
                          [disabled]="item.disabled" (click)="pickToolbarAction(item)">
                    <app-icon [name]="actionIcons[item.id]" [size]="19" />
                    <span><b>{{ item.label }}</b><small>{{ item.hint }}</small></span>
                  </button>
                }
              </div>
            }
          } @else {
          <p>Kies wat je wilt aanpassen.</p><div class="product-section-choices">
            @for (tab of phoneTabs(); track tab.id) {
              <button type="button" [attr.data-section]="tab.id" [class.is-active]="activeTab() === tab.id"
                      [attr.aria-pressed]="activeTab() === tab.id" (click)="showTab(tab.id)">
                <span class="product-section-icon"><app-icon [name]="tabIcon(tab.id)" [size]="23" /></span>
                <span class="product-section-copy"><strong>{{ tab.label }}</strong><small>{{ tabDescription(tab.id) }}</small></span>
                <span class="product-section-arrow" aria-hidden="true">{{ activeTab() === tab.id ? '✓' : '›' }}</span>
              </button>
            }
          </div>@if (!isNew()) { <a class="product-section-translation" [routerLink]="['/products', draft().id, 'translations']"><app-icon name="countries" [size]="19" /> Namen &amp; vertalingen <span aria-hidden="true">↗</span></a> }
          }
          </div>
        </app-sheet>
      }
    }

    @if (websiteStockOpen() && savedFamily(); as saved) {
      <app-website-stock-sheet [family]="saved" [productId]="draft().id"
                               (saved)="onWebsiteStockSaved($event)" (closed)="websiteStockOpen.set(false)" />
    }

    @if (inspectingSku(); as conflict) {
      <app-product-sku-inspector [conflict]="conflict" (closed)="inspectingSku.set(null)" />
    }

    <!-- Voorraad boeken: the one sheet for every booking (the tiles keep their guarded on-blur recount). -->
    @if (bookingSheet(); as booking) {
      <app-stock-booking-sheet [product]="draft()" [levels]="stockLevels() ?? []" [kind]="booking.kind" [locationId]="booking.locationId"
                               (booked)="afterBooking($event)" (closed)="bookingSheet.set(null)" />
    }
    } @else if (!productLoadError()) {
      <div class="editor-loading content" role="status"><span class="editor-loading__shape"></span><h2>Product laden…</h2><p>De gegevens en varianten worden opgehaald.</p></div>
    }

  `,
  styles: `
    .sku-conflict{display:grid;justify-items:start;gap:4px;padding:10px 12px;border-radius:12px;background:var(--danger-soft);color:var(--danger);font-size:13px;line-height:1.45;overflow-wrap:anywhere}
    .sku-conflict strong{font-weight:600}
    .sku-conflict a{display:inline-flex;align-items:center;gap:6px;min-height:44px;color:var(--ink);font-weight:650;text-underline-offset:3px}
    .sku-conflict a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
    .identity-sku:has(#p-sku-error) #p-sku-hint{display:none}
    #p-sku[aria-invalid=true],#copy-sku[aria-invalid=true]{border-color:var(--danger)}
    :host#product-editor-workspace [data-section] { --section-tone: var(--rose-dark); }
    :host#product-editor-workspace [data-section='media'], :host#product-editor-workspace [data-section='agreements'] { --section-tone: color-mix(in srgb, #8859c5 85%, var(--ink)); }
    :host#product-editor-workspace [data-section='sales'], :host#product-editor-workspace [data-section='stock'] { --section-tone: color-mix(in srgb, #218363 85%, var(--ink)); }
    :host#product-editor-workspace [data-section='packaging'] { --section-tone: color-mix(in srgb, #bb761b 85%, var(--ink)); }
    :host#product-editor-workspace [data-section='purchasing'] { --section-tone: color-mix(in srgb, #377ac5 85%, var(--ink)); }
    :host#product-editor-workspace .product-section-sheet > p { margin: 0 0 16px; font-size: 13px; color: var(--muted); }
    :host#product-editor-workspace .product-section-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    :host#product-editor-workspace .product-section-choices > button { position: relative; display: flex; flex-direction: column;
      align-items: flex-start; gap: 13px; min-height: 132px; padding: 15px; border: 1px solid var(--line); border-radius: 21px;
      background: var(--surface); color: var(--ink); text-align: left; transition: background 160ms ease, border-color 160ms ease; }
    :host#product-editor-workspace .product-section-choices > button.is-active { background: color-mix(in srgb, var(--section-tone) 6%, var(--surface)); border-color: color-mix(in srgb, var(--section-tone) 48%, var(--line)); }
    :host#product-editor-workspace .product-section-choices > button:active { background: var(--surface-2); }
    :host#product-editor-workspace .product-section-choices > button:focus-visible { outline: 2px solid var(--section-tone); outline-offset: 3px; }
    :host#product-editor-workspace .product-section-icon { display: grid; place-items: center; width: 43px; height: 43px; border-radius: 14px;
      background: color-mix(in srgb, var(--section-tone) 12%, var(--surface)); color: var(--section-tone); }
    :host#product-editor-workspace .product-section-copy { display: grid; gap: 5px; min-width: 0; }
    :host#product-editor-workspace .product-section-copy strong { font-size: 14px; line-height: 1.2; }
    :host#product-editor-workspace .product-section-copy small { font-size: 11px; line-height: 1.35; color: var(--muted); }
    :host#product-editor-workspace .product-section-arrow { position: absolute; right: 15px; top: 22px; color: var(--section-tone); }
    :host#product-editor-workspace .product-section-translation { min-height: 48px; margin-top: 14px; border-radius: 16px; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      :host#product-editor-workspace .section-head { align-items: center; }
      :host#product-editor-workspace .product-editor-dock { border-radius: 22px 22px 0 0; }
      :host#product-editor-workspace .product-editor-dock__save { min-height: 48px; border-radius: 16px; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host#product-editor-workspace .product-section-choices > button { transition: none; }
    }
    .colour-control { display: flex; align-items: center; gap: 8px; }
    .colour-control .select { flex: 1; }
    .colour-dot { display: inline-flex; cursor: pointer; }
    .colour-dot i {
      width: 30px; height: 30px; border-radius: 50%;
      border: 1px solid rgb(0 0 0 / 14%); box-shadow: inset 0 0 0 2px var(--surface);
    }
    .colour-dot--empty { background: repeating-linear-gradient(45deg, #eee 0 4px, #fff 4px 8px) !important; }
    .fix-item { margin-bottom: 14px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; }
    .fix-item__head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
    .fix-item__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
    .fix-item__lang { display: flex; align-items: center; gap: 6px; font-size: 12px; }
    .fix-item__lang span { min-width: 22px; font-weight: 700; color: var(--muted); }
    .fix-note { font-size: 12.5px; color: var(--ink-2); padding: 6px 0; border-top: 1px solid var(--line); }
    .select--status {
      width: auto; min-height: 34px; padding: 4px 30px 4px 12px;
      font-size: 13px; font-weight: 650;
      background-color: var(--ok-soft, #eaf5ee); color: var(--ok, #2e7d4f);
      border-color: transparent; border-radius: 999px;
    }
    .select--status-off { background-color: var(--surface-2); color: var(--muted); }
    .select--status-demo { background-color: var(--warn-soft); color: var(--warn); }
    .variant-pending { border-color: var(--rose-soft); background: var(--rose-soft); }
    /* Several suppliers (2026-10-25): the Voorkeur line in Basisgegevens, the rows' loading/failed states, the Afspraken choice. */
    .supplier-line__label { font-size: 12.5px; font-weight: 650; color: var(--ink-2); }
    .supplier-line__value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; min-width: 0; min-height: 46px;
      padding: 11px 14px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-2); }
    .supplier-line__value b { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; font-weight: 650; }
    .supplier-line__more { color: var(--muted); font-size: 13px; font-weight: 700; }
    .supplier-line__edit { margin-left: auto; font-size: 12.5px; font-weight: 650; text-decoration: none; white-space: nowrap; }
    .supplier-rows-loading { margin-bottom: 14px; }
    .supplier-rows-error { margin: 0 0 10px; color: var(--muted); font-size: 12.5px; }
    .supplier-rows-error .linklike { font-size: 12.5px; font-weight: 650; }
    .agreement-supplier { margin: 0; max-width: 420px; }
    /* Phone: only the active section is in the DOM flow; desktop: all. */
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .editor-canvas .editor-section,
      .editor-canvas .editor-desktop-only { display: none; }
      .editor-canvas[data-tab="identity"] #identity,
      .editor-canvas[data-tab="media"] #media,
      .editor-canvas[data-tab="packaging"] #packaging,
      .editor-canvas[data-tab="purchasing"] #purchasing,
      .editor-canvas[data-tab="sales"] #sales,
      .editor-canvas[data-tab="stock"] #stock,
      .editor-canvas[data-tab="agreements"] #agreements { display: block; }
    }

    .editor-section { scroll-margin-top: calc(var(--appbar-h) + 12px); }
    .editor-section + .editor-section { margin-top: 16px; }
    .section-head { min-height: 66px; padding: 12px 14px; }
    .section-head h2 { font-size: 15px; line-height: 1.2; }
    .section-head p { margin-top: 2px; color: var(--muted); font-size: 11.5px; line-height: 1.35; }

    .measure-group {
      min-width: 0; margin: 2px 0 16px; padding: 12px; border: 1px solid var(--line);
      border-radius: var(--r-sm); background: var(--surface-2);
    }
    .measure-group legend { padding: 0 5px; color: var(--ink-2); font-size: 12.5px; font-weight: 650; }
    .measure-group > p { margin-top: 7px; color: var(--muted); font-size: 11.5px; }
    .variant-editor-card {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      margin-top: -4px; padding: 11px 12px; border: 1px solid var(--line);
      border-radius: var(--r-sm); background: var(--surface-2);
    }
    .variant-editor-group { display: block; margin-top: -4px; }
    .variant-editor-card--error { border-color: #eddcb9; background: var(--warn-soft); }
    .variant-editor-card > div { display: grid; gap: 2px; min-width: 0; }
    .variant-editor-card span { color: var(--rose); font-size: 9.5px; font-weight: 750;
      letter-spacing: .06em; text-transform: uppercase; }
    .variant-editor-card b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
    .variant-editor-card small { color: var(--muted); font-size: 10.5px; line-height: 1.35; }
    .measure-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
    .measure-grid--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    /* Four measures on a narrow phone: two rows of two, not four slivers. */
    @media (max-width: 420px) { .measure-grid--4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .measure-field { min-width: 0; display: flex; flex-direction: column; gap: 4px; color: var(--muted);
      font-size: 10.5px; font-weight: 650; }
    .measure-field__control { min-width: 0; display: flex; align-items: stretch; }
    .measure-field__control .input { min-width: 0; padding: 10px 7px; border-radius: 10px 0 0 10px; }
    .measure-field__control small { display: grid; place-items: center; padding: 0 6px;
      border: 1px solid var(--line-strong); border-left: 0; border-radius: 0 10px 10px 0;
      background: var(--surface); color: var(--muted); font-size: 10px; font-weight: 650; }

    /* Desktop idiom only (the rail breakpoint); a phone has no room next
       to Opslaan and goes back to the list anyway. */
    .product-nav { display: none; }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .product-nav { display: inline-flex; } }
    .magic-field { position: relative; display: block; }
    .magic-field .input { padding-right: 44px; }
    .magic-field__btn { position: absolute; right: 5px; top: 50%; transform: translateY(-50%); width: 32px; height: 32px;
      border: 0; border-radius: 8px; background: var(--rose-soft); color: var(--rose-dark); font-size: 15px;
      cursor: pointer; }
    .magic-field__btn:hover { background: var(--rose-line); }
    .magic-field__btn:disabled { opacity: .5; cursor: wait; }
    .stock-now { font-size: 16px; }
    .stock-hint { margin: 0 0 10px; }
    .stock-tiles { display: flex; flex-wrap: wrap; gap: 8px; margin: 2px 0 6px; }
    .history-levels__tile { display: grid; gap: 2px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); min-width: 104px; }
    .history-levels__tile small { color: var(--muted); font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
    .history-levels__qty { width: 100%; min-width: 0; padding: 2px 4px; margin: 0 -4px; border: 1px solid transparent; border-radius: 6px;
      background: transparent; color: inherit; font: inherit; font-size: 16px; font-weight: 700; -moz-appearance: textfield; }
    .history-levels__qty::-webkit-outer-spin-button, .history-levels__qty::-webkit-inner-spin-button { display: none; }
    .history-levels__qty:hover { border-color: var(--line); background: var(--surface); }
    .history-levels__qty:focus { outline: none; border-color: var(--rose); background: var(--surface); }
    .book-actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0 6px; max-width: 430px; }
    .book-actions--two { grid-template-columns: repeat(2, 1fr); max-width: 300px; }
    .book-action { display: grid; justify-items: center; gap: 4px; padding: 10px 6px 8px;
      border: 1px solid var(--line); border-radius: 13px; background: var(--surface-2); color: var(--ink-2);
      font: inherit; font-size: 11.5px; font-weight: 650; text-decoration: none; cursor: pointer;
      transition: transform .12s ease, background .15s ease; }
    .book-action:active { transform: scale(.96); }
    .book-action:hover { background: var(--surface); border-color: var(--line-strong); }
    .book-action i { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%;
      background: var(--surface); border: 1px solid var(--line-strong); font-style: normal; font-size: 15px; font-weight: 700; }
    .book-action__warn { background: var(--warn-soft) !important; border-color: #eddcb9 !important; color: var(--warn); }
    .history-more { display: flex; align-items: center; gap: 6px; width: 100%; justify-content: center;
      padding: 9px 0 2px; border: 0; background: transparent; color: var(--rose-dark);
      font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
    .history-more__chev { width: 7px; height: 7px; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor;
      transform: rotate(45deg); transition: transform .15s ease; }
    .history-more__chev--open { transform: rotate(-135deg); }
    .stock-loss { display: flex; flex-wrap: wrap; gap: 14px; margin: 8px 0 0; color: var(--muted); font-size: 12px; }
    .stock-loss b { color: var(--ink); }
    .stock-history__title { margin: 18px 0 6px; color: var(--muted); font-size: 11px; font-weight: 750;
      letter-spacing: .06em; text-transform: uppercase; }
    .stock-history { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line); }
    .stock-history__item { border-bottom: 1px solid var(--line); }
    /* The row follows the finger all the way; past the threshold it
       slides out entirely instead of parking halfway. */
    .stock-history__item.swipe--dragging .swipe__row {
      transform: translateX(var(--swipe-offset, 0px)); transition: none; }
    .stock-history__item--leaving .swipe__row { transform: translateX(-110%); opacity: .3;
      transition: transform .2s ease, opacity .2s ease; }
    .stock-history__row { display: grid; grid-template-columns: minmax(64px, 90px) minmax(0, 1fr) minmax(0, 150px) auto; align-items: center;
      gap: 10px; padding: 8px 0; }
    /* Desktop: the bin sits at the row's edge and shows on hover; a mouse
       cannot swipe. */
    .stock-history__bin { display: none; width: 28px; height: 28px; padding: 0; border: 0;
      border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; }
    .stock-history__bin svg { width: 16px; height: 16px; fill: none; stroke: currentColor;
      stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .stock-history__bin:hover { background: var(--danger-soft, #fbe9e7); color: var(--danger); }
    @media (hover: hover) and (pointer: fine) {
      .stock-history__bin { display: inline-flex; align-items: center; justify-content: center; opacity: 0; }
      .stock-history__row:hover .stock-history__bin, .stock-history__bin:focus-visible { opacity: 1; }
    }
    .stock-history__delta { font-weight: 750; color: var(--ok, #2e7d4f); }
    .stock-history__delta--minus { color: var(--danger); }
    .stock-history__what { display: grid; min-width: 0; }
    .stock-history__what b { font-weight: 650; font-size: 13px; }
    .stock-history__what small { color: var(--muted); font-size: 11.5px; }
    .stock-history__after { color: var(--muted); font-size: 12.5px; text-align: right; overflow-wrap: anywhere; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) { .stock-history__row { grid-template-columns: 64px minmax(0, 1fr) auto; } .stock-history__after { grid-column: 2; text-align: left; } }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
    .price-preview {
      display: flex; align-items: flex-end; justify-content: space-between; gap: 14px;
      margin-top: 2px; padding: 15px; border-radius: var(--r-sm);
      background: linear-gradient(145deg, #211a17, #382923); color: #fff;
    }
    .price-preview > div:first-child { display: flex; flex-direction: column; }
    .price-preview__label { color: #c7bdb7; font-size: 9.5px; font-weight: 750;
      letter-spacing: .1em; text-transform: uppercase; }
    .price-preview strong { margin-top: 2px; font-size: 25px; line-height: 1.1; letter-spacing: -.025em; }
    .price-preview small { margin-top: 3px; color: #a99d96; font-size: 10.5px; }
    .price-preview__meta {
      display: grid; grid-template-columns: auto auto; column-gap: 10px; row-gap: 4px;
      align-items: baseline; margin: 0; flex: none;
      color: #c7bdb7; font-size: 11px; white-space: nowrap;
    }
    .price-preview__meta dt { margin: 0; }
    .price-preview__meta dd { margin: 0; color: #fff; font-weight: 700; text-align: right; }
    .price-preview__label { white-space: nowrap; }

    .price-method { min-width: 0; margin: 0 0 14px; padding: 0; border: 0; }
    .price-method legend { margin-bottom: 7px; font-weight: 650; }
    .price-method__options { display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
      padding: 4px; border: 1px solid var(--line); border-radius: 13px; background: var(--surface-2); }
    .price-method button { min-width: 0; min-height: 58px; display: flex; flex-direction: column;
      justify-content: center; gap: 2px; padding: 8px 9px; border: 0; border-radius: 9px;
      background: transparent; color: var(--muted); text-align: left; cursor: pointer; }
    .price-method button small { font-size: 9.5px; line-height: 1.25; }
    .price-method .price-method__active { background: var(--surface); color: var(--ink);
      box-shadow: 0 1px 5px rgb(26 22 20 / 9%); }

    .variant-copy { display: flex; flex-direction: column; gap: 15px; }
    .variant-copy__source {
      display: flex; flex-direction: column; gap: 5px; padding: 14px;
      border: 1px solid var(--rose-line); border-radius: var(--r-sm);
      background: color-mix(in srgb, var(--surface) 82%, var(--rose-soft));
    }
    .variant-copy__eyebrow { color: var(--rose); font-size: 9.5px; font-weight: 800;
      letter-spacing: .1em; text-transform: uppercase; }
    .variant-copy__source > strong { overflow-wrap: anywhere; font-size: 15px; line-height: 1.25; }
    .variant-copy__source > div { display: flex; flex-wrap: wrap; gap: 8px; color: var(--ink-2);
      font-size: 10.5px; }
    .variant-copy__source > small { color: var(--muted); font-size: 10.5px; }
    .variant-copy__explanation { color: var(--ink-2); font-size: 12.5px; line-height: 1.5; }
    .variant-copy__existing > span { display: block; margin-bottom: 7px; }
    .variant-copy__existing > div { display: flex; flex-wrap: wrap; gap: 5px; }
    .variant-chip { gap: 5px; }
    .variant-chip small { color: var(--muted); font-size: 9.5px; }
    .variant-copy__field { margin: 0; }

    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      .section-head { padding-inline: 18px; }
      .editor-section .card__body { padding: 18px; }
      .measure-grid { gap: 10px; }
      .variant-copy__source { padding: 16px; }
    }
    @media (max-width: 520px) {
      .variant-editor-card { align-items: stretch; flex-direction: column; }
      .variant-editor-card .btn { align-self: flex-start; }
    }
  `,
})
export class ProductEditor implements OnDestroy {
  readonly salesUnit = productSalesUnit;
  readonly otherPrice = otherBasisPrice;
  readonly quantityDetail = salesQuantityDetail;
  readonly capitalize = capitalize;
  /** The selected editor section, shared by desktop navigation and the mobile picker. */
  readonly activeTab = signal('identity');
  readonly productTab = productTab;
  readonly formWriteBusy = computed(() => this.saving() || this.photoUploading() || this.agreementBusy() || this.translationSaving() || this.sharedFieldsBusy() || !!this.channelPrices?.()?.saving());
  readonly channelPrices = viewChild(ProductChannelPrice);
  readonly toolbarBusy = computed(() => this.formWriteBusy() || this.stockSaving() || this.takingCode());
  readonly mobileSectionsOpen = signal(false);
  /** Kostprijshistoriek, opened from the landed cost in the Inkoop section. */
  readonly costHistoryOpen = signal(false);
  readonly mobilePrimaryTabs = [{ id: 'identity', label: 'Basis' }, { id: 'media', label: 'Foto’s' }, { id: 'sales', label: 'Prijs' }];
  readonly moreLabel = computed(() => this.hybrid() && !this.isNew() ? 'Meer onderdelen en acties' : 'Meer onderdelen');
  readonly actionIcons: Record<string, string> = { shared: 'layers', variant: 'copy', translations: 'countries', delete: 'trash' };
  readonly mobileMoreActive = computed(() => !this.mobilePrimaryTabs.some(tab => tab.id === this.activeTab()));
  readonly mobileSectionLabel = computed(() => ({ packaging: 'Omdoos', purchasing: 'Inkoop', stock: 'Voorraad', agreements: 'Afspraken' } as Record<string, string>)[this.activeTab()] ?? 'Meer');
  private tabScrollFrame = 0;

  /* The draft as last loaded or saved; anything different is unsaved
     work. JSON is crude but honest - it also catches a field typed and
     typed back, which then correctly counts as clean. */
  private readonly baseline = signal('');
  readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.baseline());
  private markClean(): void { this.baseline.set(JSON.stringify(this.draft())); }

  /** Phone flow: the tabs you can actually complete on a phone. */
  readonly phoneTabs = computed(() => this.tabs().filter((t) => t.id !== 'publication'));
  readonly additionalTabs = computed(() => this.phoneTabs().filter(tab => !this.mobilePrimaryTabs.some(primary => primary.id === tab.id)));
  /* Website only exists on a desktop screen; below that the tab is just
     a dead end, so it is not offered. */
  readonly desktop = inject(DesktopViewport);
  readonly visibleTabs = computed(() => this.desktop.active() ? this.tabs() : this.phoneTabs());
  readonly phoneTabIndex = computed(() =>
    Math.max(0, this.phoneTabs().findIndex((tab) => tab.id === this.activeTab())));
  readonly isLastPhoneTab = computed(() => {
    const list = this.phoneTabs();
    return this.phoneTabIndex() >= list.length - 1;
  });
  nextTab(): void {
    const list = this.phoneTabs();
    const index = this.phoneTabIndex();
    const next = list[Math.min(index + 1, list.length - 1)];
    if (next) this.showTab(next.id);
  }
  previousTab(): void {
    const list = this.phoneTabs();
    const previous = list[Math.max(0, this.phoneTabIndex() - 1)];
    if (previous) this.showTab(previous.id);
  }

  /* ---- publication blockers, made fixable ------------------------ */

  readonly publishFix = signal<PublishFixPlan | null>(null);
  readonly fixLanguages: LanguageCode[] = ['NL', 'FR', 'EN', 'DE', 'ES', 'PL', 'PT', 'TR', 'EL'];

  /**
   * Turns the family guard's refusal ("...niet publiceerbaar: key; key")
   * into a plan: per missing text of THIS product one row with an input
   * per language, a swatch row when the colour sample is missing, and
   * plain-language notes for what belongs elsewhere (family copy, other
   * variants). Null when the message is not a publication blocker.
   */
  planPublishFix(message: string): PublishFixPlan | null {
    const marker = 'niet publiceerbaar: ';
    const at = message.indexOf(marker);
    if (at < 0) return null;
    const family = /productfamilie\s+(\S+)\s+niet/.exec(message)?.[1] ?? '';
    const issues = message.slice(at + marker.length).split(';').map((i) => i.trim()).filter(Boolean);
    const draft = this.draft();
    /* The backend keys a variant by its canonical key, falling back to
       the product id - mirror that so "mine" is recognised either way. */
    const myKey = draft.canonicalVariantKey || String(draft.id ?? '');
    const fieldLabel: Record<string, string> = { name: 'Naam', color: 'Kleur' };
    const base: Record<string, string> = { name: draft.name ?? '', color: draft.colour ?? '' };
    const items = new Map<string, PublishFixItem>();
    const notes: string[] = [];
    let swatch = false;
    const langs = (list: Set<string>) => [...list].join(', ');
    const others = new Map<string, Set<string>>();
    const familyTexts = new Map<string, Set<string>>();

    for (const issue of issues) {
      const variant = /\.variants\.([^.]+)\.([A-Z]{2}|[a-z]{2})\.(size|name|color)$/i.exec(issue);
      if (variant) {
        const [, key, lang, field] = variant;
        /* The Maat is one value for every language (the product's own
           variantSize), so a per-language size is never asked for here. */
        if (field.toLowerCase() === 'size') continue;
        const code = lang.toUpperCase() as LanguageCode;
        if (key === myKey) {
          const item = items.get(field) ?? { field, label: fieldLabel[field] ?? field,
            base: base[field] ?? '', languages: [], values: {} as Record<string, string> };
          if (!item.languages.includes(code)) {
            item.languages.push(code);
            item.values[code] = item.base;
          }
          items.set(field, item);
        } else {
          const set = others.get(`${key}|${fieldLabel[field] ?? field}`) ?? new Set<string>();
          set.add(code);
          others.set(`${key}|${fieldLabel[field] ?? field}`, set);
        }
        continue;
      }
      const familyText = /\.([A-Z]{2}|[a-z]{2})\.(\w+)$/i.exec(issue);
      if (issue.startsWith('website.') && familyText && !issue.includes('.variants.')) {
        const set = familyTexts.get(familyText[2]) ?? new Set<string>();
        set.add(familyText[1].toUpperCase());
        familyTexts.set(familyText[2], set);
        continue;
      }
      if (/Kleurstaal ontbreekt/.test(issue) && draft.colour && !draft.colourHex) { swatch = true; continue; }
      notes.push(issue);
    }
    for (const [key, set] of others) {
      const [variant, field] = key.split('|');
      notes.push(`Variant ${variant}: ${field.toLowerCase()} nog niet vertaald in ${langs(set)} - open dat product.`);
    }
    for (const [field, set] of familyTexts) {
      notes.push(`Familietekst "${field}" ontbreekt in ${langs(set)} - Website & publicatie (desktop).`);
    }
    if (!items.size && !swatch && !notes.length) return null;
    return { family, items: [...items.values()], swatch, swatchHex: '#A91F32', notes };
  }

  fillAll(item: PublishFixItem, value: string): void {
    for (const lang of item.languages) item.values[lang] = value;
    this.publishFix.update((plan) => plan ? { ...plan } : plan);
  }

  /** Writes the filled-in texts (and swatch), then saves the product again. */
  async applyPublishFix(): Promise<void> {
    const plan = this.publishFix();
    const productId = this.draft().id;
    if (!plan || this.saving()) return;
    if (productId === null) {
      this.ui.toast('Maak het product eerst zonder familie aan; koppel daarna de variant.', 'err');
      return;
    }
    this.saving.set(true);
    try {
      if (plan.items.length) {
        const snapshot = await this.catalog.productPublicTranslations(productId);
        /* Only the listed name/colour fields change; a stored per-language
           size goes back untouched (the size-neutral backend ignores it). */
        const texts = [...snapshot.productTexts];
        for (const item of plan.items) {
          for (const lang of item.languages) {
            const value = (item.values[lang] ?? '').trim();
            if (!value) continue;
            let text = texts.find((t) => t.language === lang);
            if (!text) {
              text = { language: lang, name: null, description: null, colour: null, variantSize: null };
              texts.push(text);
            }
            if (item.field === 'name') text.name = value;
            else if (item.field === 'color') text.colour = value;
          }
        }
        await this.catalog.updateProductPublicTranslations(productId, {
          revision: snapshot.revision, familyId: snapshot.familyId,
          familyTexts: snapshot.familyTexts, productTexts: texts, images: snapshot.images,
        });
      }
      if (plan.swatch) this.patch({ colourHex: plan.swatchHex.toUpperCase() });
      this.publishFix.set(null);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Invullen mislukt'), 'err');
      return;
    } finally {
      this.saving.set(false);
    }
    await this.save();
  }

  /** The three-way question when leaving with unsaved work. */
  readonly leaveQuestion = signal<((keep: boolean | null) => void) | null>(null);

  /** Sibling chosen while the product had no id; linked right after create. */
  readonly pendingVariant = signal<Product | null>(null);

  ngOnDestroy(): void {
    if (this.tabScrollFrame) cancelAnimationFrame(this.tabScrollFrame);
    ++this.productLoadVersion;
    ++this.familyLoadVersion;
    this.copySkuSuggester.reset();
    this.newSku.reset();
  }

  readonly tabs = computed(() => {
    const list = [
      { id: 'identity', label: 'Basisgegevens' },
      { id: 'media', label: "Foto's" },
      { id: 'packaging', label: 'Omdoos' },
      { id: 'purchasing', label: 'Inkoop & kostprijs' },
      { id: 'sales', label: 'Verkoopprijs' },
      { id: 'stock', label: 'Voorraad' },
      { id: 'agreements', label: 'Leveranciersafspraken' },
      { id: 'publication', label: 'Website & orderapp' },
    ];
    return list;
  });

  tabIcon(id: string): string {
    return ({ identity: 'products', media: 'media', packaging: 'purchase', purchasing: 'suppliers', sales: 'sales', stock: 'stock', agreements: 'pdf', publication: 'countries' } as Record<string, string>)[id] ?? 'products';
  }

  tabDescription(id: string): string {
    return ({ identity: 'Artikel, kleur en afmetingen', media: 'Productfoto’s en galerij', packaging: 'Inhoud en transportmaten', purchasing: 'Leverancier en kosten', sales: 'Hoe je verkoopt, prijs en marge', stock: 'Aantallen per locatie', agreements: 'Notities en bijlagen', publication: 'Publicatie en teksten' } as Record<string, string>)[id] ?? '';
  }

  /** Null for the tabs that save with Opslaan like any form (Basisgegevens, Omdoos, Inkoop, Verkoopprijs): no note there. */
  sectionSaveHint(id: string): string | null {
    if (id === 'media') return this.isNew()
      ? 'Foto’s worden samen met het nieuwe product opgeslagen.'
      : 'Foto’s, fotokeuzes en de volgorde worden meteen bewaard; Opslaan is daarvoor niet nodig.';
    if (id === 'stock') return 'Een aangepast voorraadaantal wordt direct geboekt zodra je het veld verlaat. Verplaatsen en stuk/demo bevestig je apart.';
    if (id === 'agreements') return 'Sla je notitie op met Opslaan. Fotoacties worden apart verwerkt; controleer ook de opslagstatus bij de bijlagen.';
    if (id === 'publication') return 'Zichtbaarheid sla je bovenaan op. Voorraadmeldingen en vertalingen hebben een eigen opslagknop.';
    return null;
  }

  showTab(id: string): void {
    this.mobileSectionsOpen.set(false);
    const next = visibleProductEditorTab(id, this.visibleTabs().map(tab => tab.id));
    this.activeTab.set(next);
    if (this.tabScrollFrame) cancelAnimationFrame(this.tabScrollFrame);
    if (this.wideEditor()) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    // Let Angular reveal the selected section before measuring its scroll position.
    this.tabScrollFrame = requestAnimationFrame(() => {
      this.tabScrollFrame = requestAnimationFrame(() => {
        this.tabScrollFrame = 0;
        if (this.activeTab() !== next || !this.editorReady()) return;
        const canvas = document.querySelector<HTMLElement>('#product-editor-workspace .editor-canvas');
        const target = canvas ?? document.getElementById(next);
        target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      });
    });
  }

  openPublicationWorkspace(): void {
    if (this.desktop.active()) {
      this.showTab('publication');
      return;
    }
    const productId = this.draft().id;
    if (productId !== null) {
      void this.router.navigate(['/products', productId, 'translations']);
      return;
    }
    this.ui.toast('Maak het product eerst aan; daarna kun je de publieke teksten invullen.');
  }

  private readonly catalog = inject(CatalogApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly ui = inject(Ui);

  readonly id = input<string>('');
  /** ?tab=stock opens that section straight away (the view page links here). */
  readonly tab = input<string>('');
  readonly ticaStockLocationId = input<string>('');
  readonly ticaLocation = input<string>('');
  /** ?tab=media&kies=catalogus (or website, offertes) opens that picker of the photo section once. */
  readonly kies = input<string>('');
  readonly action = input<string>('');
  readonly supplier = input<string>('');
  readonly returnTo = input<string>('');

  /** Colours already in use on other products, with the swatch they carry. */
  private readonly usedColours = signal<Map<string, string | null>>(new Map());
  /** Fresh catalogue labels for the target colours in the family sheet. */
  readonly catalogueProducts = signal<Product[]>([]);
  private readonly navFamiliesReady = signal(false);

  readonly variantOptionLabel = productVariantOptionLabel;
  readonly catalogueNeighbours = computed(() => !this.editorReady() || this.isNew() || !this.navFamiliesReady() ? null
    : productCatalogNavigation(this.catalogueProducts(), this.families(), this.categories(), this.draft().id));
  /**
   * The native host's chrome (the phone header and the dock are hidden there): the name as the title, the dock's
   * state as the subtitle, Opslaan/Aanmaken as the primary, the toolbar menu's rows as the menu, the way back.
   */
  readonly hostPage = computed<HostPageInput>(() => {
    const ready = this.editorReady();
    const isNew = this.isNew();
    const draft = this.draft();
    const busy = this.saveBusy();
    const dirty = this.workspaceDirty();
    const toProduct = !isNew && ready;
    return {
      title: ready ? (draft.name || 'Nieuw product') : 'Product laden',
      subtitle: this.dockPhotoNote() ? 'Foto’s worden meteen bewaard' : busy ? this.saveActionLabel() : this.skuConflict() ? 'Kies een andere SKU' : dirty ? 'Wijzigingen klaar' : isNew ? (draft.name ? 'Nieuw product' : '') : 'Alles opgeslagen',
      back: { label: toProduct ? 'Product' : 'Producten', url: toProduct ? `/products/${draft.id}` : '/products' },
      primary: { id: 'save', label: isNew ? 'Aanmaken' : 'Opslaan', symbol: isNew ? 'plus' : 'checkmark', disabled: busy || !dirty },
      actions: [],
      menu: ready && !isNew ? menuRows(this.toolbarMenuItems()) : [],
      guardsBack: this.dirty() || this.familyDirty() || this.agreementDirty(),
    };
  });

  hostAction(event: HostActionEvent): void {
    if (event.id === 'save') { void this.save(); return; }
    const item = this.toolbarMenuItems().find((candidate) => candidate.id === event.id);
    if (item) this.pickToolbarAction(item);
  }

  private readonly canvas = inject(DuoCanvas);
  readonly hybrid = this.canvas.hybrid;
  readonly wideEditor = this.canvas.webSide;
  readonly wideSteps = computed<SegmentOption[]>(() => {
    const labels: Record<string, string> = { identity: 'Basis', media: 'Foto’s', purchasing: 'Inkoop', sales: 'Prijs', agreements: 'Afspraken' };
    return this.phoneTabs().map(({ id, label }) => ({
      id, label: labels[id] ?? label, icon: this.tabIcon(id),
      ariaLabel: [label, this.tabHint(id)].filter(Boolean).join(', '),
      dot: this.tabState(id) === 'warn' ? 'warn' : null,
    }));
  });
  readonly mobileBackRoute = computed(() => !this.isNew() && this.editorReady() ? ['/products', this.draft().id] : ['/products']);
  readonly mobileSaveStatus = computed(() => this.dockPhotoNote() ? 'Foto’s worden meteen bewaard'
    : this.saveBusy() ? this.saveActionLabel() : this.skuConflict() ? 'Niet opgeslagen' : this.workspaceDirty() ? 'Wijzigingen klaar'
    : this.channelPrices()?.dirty() ? 'TICA-prijs apart opslaan' : 'Alles opgeslagen');
  readonly hybridStatus = computed(() => !this.saveBusy() && this.saveError() ? 'Opslaan niet voltooid'
    : this.isNew() && !this.workspaceDirty() && !this.saveBusy() ? 'Vul de gegevens in' : this.mobileSaveStatus());
  readonly mobileSave = computed<ContextMenuItem>(() => ({
    id: 'save', label: this.saveBusy() ? 'Opslaan…' : this.isNew() ? 'Aanmaken' : 'Opslaan',
    iconName: this.isNew() ? 'plus' : 'check', disabled: this.saveBusy() || !this.workspaceDirty(),
  }));
  readonly hybridItems = computed<ContextMenuItem[]>(() => [
    { id: 'back', label: this.isNew() ? 'Terug naar Producten' : 'Terug naar product', iconName: 'chevron-left' },
    this.mobileSave(),
  ]);
  changeWideVariant(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const id = Number(select.value);
    // Keep the actual selection if the leave guard refuses the switch.
    select.value = String(this.draft().id);
    if (this.toolbarBusy() || !this.family()?.members.some(member => member.productId === id)) return;
    void this.router.navigate(['/products', id, 'edit'], { queryParams: { tab: this.activeTab() }, replaceUrl: true });
  }
  readonly actionLabels = computed(() => ({ save: this.mobileSave().label }));
  readonly wideActions = computed<ContextMenuItem[]>(() => [
    ...(!this.dockPhotoNote() ? [this.mobileSave()] : []),
    ...(!this.isNew() ? this.toolbarMenuItems().map(item => ({ ...item, iconName: this.actionIcons[item.id] })) : []),
  ]);
  pickWideAction(item: ContextMenuItem): void {
    if (!this.wideEditor() || !this.wideActions().some(row => row.id === item.id && !row.disabled)) return;
    if (item.id === 'save') void this.save();
    else this.pickToolbarAction(item);
  }

  pickHybrid(item: ContextMenuItem): void {
    if (!this.hybrid() || !this.editorReady() || !this.hybridItems().some(row => row.id === item.id && !row.disabled)) return;
    if (item.id === 'back') void this.router.navigate(this.mobileBackRoute());
    else if (item.id === 'save') void this.save();
  }

  readonly toolbarMenu = signal<MenuPoint | null>(null);
  private toolbarMenuTrigger: HTMLElement | null = null;
  private toolbarMenuDesktop: boolean | null = null;
  readonly toolbarMenuItems = computed<ContextMenuItem[]>(() => {
    const family = this.family(), product = this.draft();
    const busy = this.toolbarBusy() || !this.editorReady();
    const translationPending = this.translationDirty();
    const hasOtherVariants = family?.id === product.familyId && !!family?.members.some(member => member.productId !== product.id);
    return [
      { id: 'shared', label: 'Naar de reeks kopiëren', hint: hasOtherVariants ? 'Gegevens toepassen op andere kleuren' : 'Koppel eerst een andere kleur aan de reeks', disabled: busy || translationPending || !hasOtherVariants },
      { id: 'variant', label: 'Kopiëren als variant', hint: 'Nieuwe kleur of maat met de gegevens van dit product', disabled: busy || translationPending },
      { id: 'translations', label: 'Vertalingen', hint: 'Namen en teksten per taal', disabled: busy },
      { id: 'delete', label: 'Verwijderen', hint: 'Je bevestigt dit in de volgende stap', danger: true, divider: true, disabled: busy || translationPending },
    ];
  });

  catalogueStepLabel(direction: 'previous' | 'next'): string {
    const around = this.catalogueNeighbours(), target = around?.[direction];
    if (!target) return direction === 'previous' ? 'Geen vorig product' : 'Geen volgend product';
    const changesProduct = direction === 'previous' ? around!.previousChangesProduct : around!.nextChangesProduct;
    return changesProduct
      ? `${direction === 'previous' ? 'Vorig' : 'Volgend'} product: ${target.groupName} · ${target.optionLabel}`
      : `${direction === 'previous' ? 'Vorige' : 'Volgende'} kleur: ${target.optionLabel}`;
  }

  openToolbarMenu(event: Event): void {
    if (!this.editorReady() || this.isNew() || this.toolbarBusy()) return;
    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)) return;
    this.toolbarMenuTrigger = trigger;
    this.toolbarMenuDesktop = this.desktop.active();
    const rect = trigger.getBoundingClientRect();
    this.toolbarMenu.set({ x: rect.right - 280, y: rect.bottom + 8 });
  }

  closeToolbarMenu(): void {
    this.toolbarMenu.set(null);
    this.toolbarMenuTrigger?.focus({ preventScroll: true });
    this.toolbarMenuTrigger = null;
  }

  private syncToolbarViewport(): void {
    const desktop = this.desktop.active();
    if (this.toolbarMenuDesktop === null || this.toolbarMenuDesktop === desktop) return;
    this.toolbarMenu.set(null);
    this.toolbarMenuTrigger = null;
    this.toolbarMenuDesktop = desktop;
  }

  @HostListener('document:keydown', ['$event'])
  toolbarMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab' && this.desktop.active() && this.toolbarMenu()) this.closeToolbarMenu();
  }

  pickToolbarAction(item: ContextMenuItem): void {
    if (!this.toolbarMenuItems().some(current => current.id === item.id && !current.disabled)) return;
    this.mobileSectionsOpen.set(false);
    this.closeToolbarMenu();
    if (item.id === 'shared') this.openSharedFields(null);
    else if (item.id === 'variant') this.startCopy();
    else if (item.id === 'translations') void this.router.navigate(['/products', this.draft().id, 'translations']);
    else if (item.id === 'delete') this.remove();
  }

  readonly variantNeighbours = computed(() =>
    this.familyLoading() || this.familyLoadError()
      ? null
      : productVariantNavigation(this.family(), this.draft().id));

  /**
   * The pick-list: the standard colours, then every colour typed once on
   * any product (Navy, Cherry Pink, …). A colour entered via "Anders…"
   * is saved with the product and shows up here for the next one, so
   * the list grows with the catalogue instead of forcing retyping.
   */
  readonly standardColours = computed<readonly string[]>(() => {
    const extra = [...this.usedColours().keys()]
        .filter((colour) => !(STANDARD_COLOURS as readonly string[]).includes(colour))
        .sort((a, b) => a.localeCompare(b, 'nl'));
    return [...STANDARD_COLOURS, ...extra];
  });
  /** True while a colour outside the list is being typed. */
  readonly customColour = signal(false);

  /** What the select should show for the current draft colour. */
  colourChoice(): string {
    if (this.customColour()) return '__other__';
    const colour = this.draft().colour ?? '';
    if (!colour) return '';
    return this.standardColours().includes(colour) ? colour : '__other__';
  }

  pickColour(choice: string): void {
    if (choice === '__other__') {
      const current = this.draft().colour ?? '';
      if (this.standardColours().includes(current)) {
        this.patch({ colour: '', colourHex: null });
      }
      this.customColour.set(true);
      return;
    }
    this.customColour.set(false);
    /* Choosing from the list means the list's swatch - also when the name
       was already this one but carried a hand-picked sample. */
    const swatch = choice ? (COLOUR_SWATCHES[choice] ?? this.usedColours().get(choice) ?? null) : null;
    this.patch({ colour: choice, colourHex: swatch });
  }

  setProductColour(colour: string): void {
    /* Typed in the name field: it stays open, also when the text is empty for a moment or
       passes a list colour ("Rood" on the way to "Roodbruin"). */
    this.customColour.set(true);
    const changed = this.normalizeColour(colour) !== this.normalizeColour(this.draft().colour);
    /* A standard colour brings its own swatch; a hand-picked sample on the
       same colour stays, a colour change starts from the default again. */
    const swatch = COLOUR_SWATCHES[colour.trim()] ?? this.usedColours().get(colour.trim()) ?? null;
    this.patch({ colour, ...(changed ? { colourHex: swatch } : {}) });
  }

  emptyToNull(value: string | null | undefined): string | null {
    return value?.trim() || null;
  }

  pickerColour(value: string | null | undefined): string {
    return /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : '#b01f3f';
  }

  setProductColourHex(event: Event): void {
    /* An exact sample on a list colour is, by definition, no longer that
       list colour: the chip flips to "Anders" with the name kept. */
    if (!this.customColour() && this.colourChoice() !== '__other__') this.customColour.set(true);
    this.patch({ colourHex: this.colourFromPicker(event) });
  }

  swatchFor(colour: string): string {
    return COLOUR_SWATCHES[colour] ?? this.usedColours().get(colour) ?? '#d9d2cc';
  }

  readonly draft = signal<Product>(blankProduct(null, 'USD'));
  /** Supplier whose private agreement photos currently belong to on the server. */
  readonly savedSupplierId = signal<number | null>(null);
  readonly suppliers = signal<Supplier[]>([]);

  /* ---- several suppliers (2026-10-25): the product's supplier rows ---- */
  readonly supplierRows = signal<ProductSupplierRow[]>([]);
  readonly supplierRowsState = signal<SupplierRowsState>('loading');
  /** The product the rows belong to; rows of another product read as still loading. */
  private readonly supplierRowsProductId = signal<number | null>(null);
  private supplierRowsVersion = 0;
  /** The supplier whose agreement the Afspraken tab shows; null follows the Voorkeur. */
  readonly agreementSupplierId = signal<number | null>(null);
  /** Unsaved agreement notes of the other suppliers' rows, keyed by supplier id (null clears). */
  readonly rowNoteDrafts = signal<Record<number, string | null>>({});
  readonly purchaseMode = computed(() => {
    const product = this.draft();
    const fits = product.id !== null && this.supplierRowsProductId() === product.id;
    return purchaseMode(product.id, fits ? this.supplierRowsState() : 'loading', fits ? this.supplierRows().length : 0,
      product.supplierId);
  });
  readonly preferredSupplierName = computed(() =>
    this.supplierRows().find((row) => row.preferred)?.supplierName ?? this.selectedSupplierName());
  readonly otherSupplierCount = computed(() => otherActiveCount(this.supplierRows()));
  /** Rows of this product with two or more suppliers: the Afspraken tab offers the choice. */
  private readonly agreementRows = computed(() =>
    this.purchaseMode() === 'rows' && this.supplierRows().length >= 2 ? this.supplierRows() : []);
  readonly agreementChoices = computed(() => agreementSupplierChoices(this.agreementRows()));
  readonly agreementSelectedId = computed(() => {
    const rows = this.agreementRows();
    const chosen = this.agreementSupplierId();
    if (chosen !== null && rows.some((row) => row.supplierId === chosen)) return chosen;
    return rows.find((row) => row.preferred)?.supplierId ?? this.draft().supplierId;
  });
  /** The chosen row when it is not the Voorkeur: the tab shows its own note and photos. */
  readonly agreementOtherRow = computed(() => {
    const row = this.agreementRows().find((item) => item.supplierId === this.agreementSelectedId());
    return row && !row.preferred ? row : null;
  });
  readonly agreementNote = computed(() => {
    const row = this.agreementOtherRow();
    if (!row) return this.draft().supplierNote;
    const drafts = this.rowNoteDrafts();
    return row.supplierId in drafts ? drafts[row.supplierId] : row.supplierNote;
  });
  /** A row note typed and not saved yet; a draft equal to its row's note is clean. */
  readonly rowNotesDirty = computed(() => {
    const rows = this.supplierRows();
    return Object.entries(this.rowNoteDrafts()).some(([supplierId, note]) => {
      const row = rows.find((item) => item.supplierId === Number(supplierId));
      return !!row && (note ?? '') !== (row.supplierNote ?? '');
    });
  });

  changeAgreementNote(note: string | null): void {
    const row = this.agreementOtherRow();
    if (!row) {
      this.patch({ supplierNote: note });
      return;
    }
    this.rowNoteDrafts.update((drafts) => ({ ...drafts, [row.supplierId]: note }));
  }

  /** The rows of one product; a late answer of another product is dropped. A failure falls back to today's fields,
      unless this product's rows are on screen: those stay. */
  private async loadSupplierRows(productId: number): Promise<void> {
    const version = ++this.supplierRowsVersion;
    if (this.supplierRowsProductId() !== productId) {
      this.supplierRows.set([]);
      this.rowNoteDrafts.set({});
      this.agreementSupplierId.set(null);
      this.supplierRowsState.set('loading');
      this.supplierRowsProductId.set(productId);
    } else if (this.supplierRowsState() === 'error') {
      this.supplierRowsState.set('loading');
    }
    try {
      const rows = await this.catalog.productSuppliers(productId);
      if (version !== this.supplierRowsVersion || this.supplierRowsProductId() !== productId) return;
      this.supplierRows.set(sortSupplierRows(rows));
      this.supplierRowsState.set('ready');
    } catch {
      if (version !== this.supplierRowsVersion || this.supplierRowsProductId() !== productId) return;
      if (this.purchaseMode() !== 'rows') this.supplierRowsState.set('error');
    }
  }

  reloadSupplierRows(): void {
    const productId = this.draft().id;
    if (productId !== null) void this.loadSupplierRows(productId);
  }

  /**
   * A row write answered with the rows and the product's mirror. The mirror
   * lands in the draft and in its baseline (as afterBooking does), so other
   * unsaved edits stay unsaved and the row change never reads as one. A typed,
   * unsaved agreement note stays with the supplier it was typed for.
   */
  onSupplierRowsChanged(change: ProductSupplierChange): void {
    const before = this.draft();
    const baseline = this.baseline();
    const saved = baseline ? JSON.parse(baseline) as Product : null;
    const patch = mirrorPatch(change.product);
    const nextPreferred = change.product.supplierId;
    const noteTyped = !!saved && (before.supplierNote ?? '') !== (saved.supplierNote ?? '');
    const rows = sortSupplierRows(change.rows);
    /* A read still under way is older than this answer. */
    ++this.supplierRowsVersion;
    this.supplierRows.set(rows);
    if (before.supplierId !== nextPreferred) {
      const drafts = { ...this.rowNoteDrafts() };
      const carried = nextPreferred !== null && nextPreferred in drafts ? drafts[nextPreferred] : undefined;
      if (nextPreferred !== null) delete drafts[nextPreferred];
      if (noteTyped && before.supplierId !== null && rows.some((row) => row.supplierId === before.supplierId)) {
        drafts[before.supplierId] = before.supplierNote;
      }
      this.rowNoteDrafts.set(drafts);
      /* Unsaved agreement work keeps showing the supplier it belongs to. */
      if (this.agreementSupplierId() === null && before.supplierId !== null
          && (noteTyped || (this.agreementEditor()?.dirty() ?? false))) {
        this.agreementSupplierId.set(before.supplierId);
      }
      this.draft.update((p) => ({ ...p, ...patch, ...(carried !== undefined ? { supplierNote: carried } : {}) }));
    } else {
      this.draft.update((p) => ({ ...p, ...patch, ...(noteTyped ? { supplierNote: p.supplierNote } : {}) }));
    }
    if (saved) this.baseline.set(JSON.stringify({ ...saved, ...patch }));
    this.savedSupplierId.set(nextPreferred);
  }

  /**
   * The other suppliers' agreement notes, each through its row's note call.
   * A success clears that draft; a failure keeps it (agreementDirty stays true)
   * and answers the partial-save message.
   */
  private async saveRowNotes(productId: number): Promise<string | null> {
    let failure: string | null = null;
    for (const [key, note] of Object.entries(this.rowNoteDrafts())) {
      const supplierId = Number(key);
      const row = this.supplierRows().find((item) => item.supplierId === supplierId);
      if (row && (note ?? '') !== (row.supplierNote ?? '')) {
        try {
          const change = await this.catalog.updateProductSupplierNote(productId, row.id, noteWrite(note, row));
          if (this.draft().id !== productId) return failure;
          this.onSupplierRowsChanged(change);
        } catch (error: unknown) {
          failure ??= `Product opgeslagen · afspraak ${row.supplierName} niet opgeslagen: ${messageOf(error, 'Opslaan mislukt')}`;
          if ((error as { status?: number } | null)?.status === 409) void this.loadSupplierRows(productId);
          continue;
        }
      }
      this.rowNoteDrafts.update((drafts) => {
        const next = { ...drafts };
        delete next[supplierId];
        return next;
      });
    }
    return failure;
  }
  readonly categories = signal<Category[]>([]);
  readonly hsCodes = signal<HsCode[]>([]);
  readonly families = signal<ProductFamily[]>([]);
  readonly family = signal<ProductFamily | null>(null);
  readonly familyLoading = signal(false);
  readonly familyLoadError = signal(false);
  readonly sharedFieldsOpen = signal(false);
  /** Ticked when the sheet opens; null ticks every field. */
  readonly sharedFieldsInitial = signal<readonly ProductFamilySharedField[] | null>(null);
  readonly sharedFieldsBusy = signal(false);
  private familyLoadVersion = 0;
  /** The series as last loaded or saved (the server's). The publication editor reads it: the identity fields follow this, not the draft. */
  readonly savedFamily = signal<ProductFamily | null>(null);
  readonly websiteStockOpen = signal(false);
  private readonly savedProductFamilyId = signal<number | null>(null);
  private productLoadVersion = 0;
  private activeProductId: number | null = null;
  /** On its way from a new product's entry to the product that entry already created: nothing here to ask about. */
  private openingCreatedProduct = false;
  /** The product just deleted here: what was typed on it has nothing left to be saved on. */
  private deletedProductId = 0;
  readonly familyDirty = computed(() =>
    JSON.stringify(this.family()) !== JSON.stringify(this.savedFamily()));
  readonly saving = signal(false);
  /** Saved at least once on this screen: the button then reads "Opnieuw opslaan". */
  readonly savedHere = signal(history.state?.savedHere === true);
  readonly saveError = signal<string | null>(null);
  readonly skuConflict = signal<SkuConflict | null>(null);
  readonly inspectingSku = signal<SkuConflict | null>(null);
  inspectSku(event: MouseEvent, conflict: SkuConflict): void {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    this.inspectingSku.set(conflict);
  }
  private readonly refusedCopySku = signal<SkuConflict | null>(null);
  readonly productLoadError = signal<string | null>(null);
  readonly productLoading = signal(false);
  readonly editorReady = computed(() => productEditorReady(this.id(), this.draft().id,
    this.productLoading(), this.productLoadError()));
  readonly translationDirty = signal(false);
  readonly translationSaving = signal(false);
  readonly priceStrategy = signal<'MARKUP' | 'FIXED'>('MARKUP');
  private readonly priceTouched = signal(false);
  private readonly lastMarkupPct = signal(45);
  readonly copying = signal(false);
  readonly copyColour = signal('');
  readonly copyColourHex = signal<string | null>(null);
  readonly copySize = signal('');
  readonly copyCustomColour = signal(false);
  readonly copyProducts = signal<Product[]>([]);
  readonly copyVariantLoading = signal(false);
  readonly copyVariantCheckFailed = signal(false);
  readonly copySku = signal('');
  readonly copySkuSuggester = new SkuSuggester(
    (request) => this.catalog.suggestSku(request),
    () => this.copySkuKey() === null ? null : {
      sourceProductId: this.copySource().id, siblingProductId: null,
      name: this.copySource().name, colour: this.copyColour().trim(), variantSize: this.copySize().trim(),
      dimensions: this.skuDimensions(this.copySource()), packaging: packagingSummary(this.copySource()),
    },
    (sku) => this.copySku.set(sku));
  /** A new product's code: from its name and colour on, and from the product it will be linked to. */
  readonly newSku = new SkuSuggester(
    (request) => this.catalog.suggestSku(request),
    () => {
      const draft = this.draft();
      return !this.isNew() || !draft.name.trim() ? null : {
        sourceProductId: null, siblingProductId: this.pendingVariant()?.id ?? null,
        name: draft.name.trim(), colour: draft.colour?.trim() || null, variantSize: draft.variantSize?.trim() || null,
        dimensions: this.skuDimensions(draft), packaging: packagingSummary(draft),
      };
    },
    (sku) => this.patch({ sku: sku || null }));

  private skuDimensions(product: Product): string | null {
    const { lengthCm, widthCm, heightCm } = product.dimensions ?? {};
    return [lengthCm, widthCm, heightCm].some((value) => !!value)
      ? [lengthCm, widthCm, heightCm].map((value) => value || '?').join(' x ') : null;
  }
  readonly stockHistory = signal<StockMovement[] | null>(null);

  private async loadStockHistory(productId: number): Promise<void> {
    if (this.draft().id !== productId) return;
    this.stockHistory.set(null);
    try {
      const history = await this.catalog.stockMovements(productId);
      if (this.draft().id === productId) this.stockHistory.set(history);
    } catch {
      if (this.draft().id === productId) this.stockHistory.set([]);
    }
  }

  /* ---- every other booking: the Voorraad boeken sheet ---- */
  readonly bookingSheet = signal<{ kind: BookingKind; locationId: number | null } | null>(null);

  openBooking(kind: BookingKind): void {
    this.stockEditing.set(null);
    this.bookingSheet.set({ kind, locationId: null });
  }

  /** The figure the sheet booked lands in the draft and its baseline, so the editor never reads dirty from it. */
  afterBooking(event: StockBooked): void {
    this.bookingSheet.set(null);
    const id = this.draft().id;
    if (id === null) return;
    const apply = (saved: Product) => {
      this.draft.update((p) => ({ ...p, stockQuantity: saved.stockQuantity, inventoryKnown: saved.inventoryKnown }));
      const baseline = this.baseline();
      if (baseline) {
        const parsed = JSON.parse(baseline) as Product;
        this.baseline.set(JSON.stringify({ ...parsed, stockQuantity: saved.stockQuantity, inventoryKnown: saved.inventoryKnown }));
      }
    };
    if (event.product) apply(event.product);
    else void this.catalog.product(id).then(apply).catch(() => undefined);
    void this.loadStockHistory(id);
    void this.loadStockLevels(id);
  }

  /* ---- broken or given away: the counters from the stock book ---- */
  /** Lifetime counts from the stock book: how much broke, how much went out as demo. */
  readonly lossCounters = computed(() => {
    const moves = this.stockHistory();
    if (!moves) return null;
    let damaged = 0, demo = 0;
    for (const move of moves) {
      if (move.kind === 'DAMAGED') damaged += Math.abs(move.delta);
      if (move.kind === 'DEMO') demo += Math.abs(move.delta);
    }
    return { damaged, demo };
  });

  /* ---- strike a line from the stock book: swipe left, no question ---- */
  readonly moveSwiped = signal<number | null>(null);
  readonly canDeleteMove = stockMovementDeletable;
  readonly moveDeleting = signal<number | null>(null);
  private moveTouchX = 0;
  private moveTouchY = 0;
  private moveSwipeHandled = false;

  readonly moveDragging = signal<number | null>(null);
  readonly moveOffset = signal(0);
  private moveHorizontal = false;

  moveSwipeStart(event: TouchEvent, id: number): void {
    this.moveTouchX = event.touches[0].clientX;
    this.moveTouchY = event.touches[0].clientY;
    this.moveSwipeHandled = false;
    this.moveHorizontal = false;
    if (this.moveSwiped() !== null && this.moveSwiped() !== id) this.moveSwiped.set(null);
  }

  moveSwipeMove(event: TouchEvent, move: StockMovement): void {
    if (this.moveSwipeHandled || !stockMovementDeletable(move)) return;
    const dx = event.touches[0].clientX - this.moveTouchX;
    const dy = event.touches[0].clientY - this.moveTouchY;
    if (!this.moveHorizontal) {
      if (Math.hypot(dx, dy) < 8 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      this.moveHorizontal = true;
      this.moveDragging.set(move.id);
    }
    /* Already open: the finger starts from the parked position. */
    const base = this.moveSwiped() === move.id ? -76 : 0;
    this.moveOffset.set(Math.min(0, base + dx));
  }

  moveSwipeEnd(move: StockMovement): void {
    if (this.moveDragging() !== move.id) return;
    const offset = this.moveOffset();
    this.moveDragging.set(null);
    this.moveOffset.set(0);
    this.moveSwipeHandled = true;
    this.moveSwiped.set(offset < -40 ? move.id : null);
  }

  /** A history line goes only after a question: the API cannot bring it back. */
  deleteMove(move: StockMovement): void {
    if (this.draft().id === null || this.moveDeleting() !== null || !stockMovementDeletable(move)) return;
    this.ui.confirm({
      title: 'Regel verwijderen',
      message: 'Deze regel verdwijnt uit de geschiedenis. Het voorraadaantal verandert niet.',
      confirmLabel: 'Verwijderen',
      danger: true,
    }, () => void this.removeMove(move), undefined, () => this.moveSwiped.set(null));
  }

  private async removeMove(move: StockMovement): Promise<void> {
    const productId = this.draft().id;
    if (productId === null || this.moveDeleting() !== null || !stockMovementDeletable(move)) return;
    this.moveDeleting.set(move.id);
    this.moveSwiped.set(null);
    try {
      await this.catalog.deleteStockMovement(productId, move.id);
      this.stockHistory.update((history) => history?.filter((item) => item.id !== move.id) ?? null);
      this.ui.toast(`Regel verwijderd · voorraad blijft ${this.workspaceStockLabel()}`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Regel verwijderen mislukt'), 'err');
    } finally {
      this.moveDeleting.set(null);
    }
  }

  /** The pieces per location; null while loading. */
  readonly stockLevels = signal<ProductStock[] | null>(null);
  readonly stockTotal = computed(() => (this.stockLevels() ?? []).reduce((sum, level) => sum + level.quantity, 0));
  readonly stockLooseTotal = computed(() => (this.stockLevels() ?? []).reduce((sum, level) => sum + (level.loosePieces ?? 0), 0));
  readonly looseText = looseStockText;
  readonly moveDelta = stockMovementDelta;
  readonly moveAfter = stockMovementAfter;
  /** The location being corrected, or null. */
  readonly stockEditing = signal<number | null>(null);
  readonly stockDraft = signal<number | null>(null);
  readonly stockSaving = signal(false);

  private async loadStockLevels(productId: number): Promise<void> {
    try {
      const levels = await this.catalog.productStock(productId);
      if (this.draft().id === productId) this.stockLevels.set(levels);
    } catch {
      if (this.draft().id === productId) this.stockLevels.set([]);
    }
  }

  readonly editorHistoryOpen = signal(false);

  /**
   * A figure typed straight into a tile: booked at once as a correction,
   * read as on /stock ("1.000" is a thousand). Empty, letters, a minus, a
   * decimal or "1e3" is no count: the old figure comes back, nothing books.
   */
  async quickSetStock(level: ProductStock, field: HTMLInputElement): Promise<void> {
    const before = level.quantity;
    if (this.stockSaving() || this.saveBusy()) { field.value = String(before); return; }
    const edit = stockCellEdit(field.value, before);
    if (edit.action !== 'book') {
      field.value = String(before);
      if (edit.action === 'revert') this.ui.toast('Niet geboekt: geen geldig aantal', 'err');
      return;
    }
    this.stockDraft.set(edit.quantity);
    try {
      await this.saveStock(level.locationId);
    } finally {
      if (this.stockLevels()?.find((item) => item.locationId === level.locationId)?.quantity === before) {
        field.value = String(before);
      }
    }
  }

  startStockEdit(level: ProductStock): void {
    this.stockDraft.set(level.quantity);
    this.stockEditing.set(level.locationId);
    setTimeout(() => document.getElementById('p-stock-' + level.locationId)?.focus());
  }

  async saveStock(locationId: number): Promise<void> {
    const id = this.draft().id;
    const quantity = this.stockDraft();
    if (id === null || this.stockSaving()) return;
    if (quantity === null || !Number.isInteger(Number(quantity)) || Number(quantity) < 0) {
      this.ui.toast('Niet geboekt: geen geldig aantal', 'err');
      return;
    }
    this.stockSaving.set(true);
    try {
      const saved = await this.catalog.setStock(id, Number(quantity), locationId);
      if (this.draft().id !== id) return;
      /* Only the stock figures change; the rest of the form keeps the
         user's unsaved edits. */
      this.draft.update((p) => ({ ...p, stockQuantity: saved.stockQuantity, inventoryKnown: saved.inventoryKnown }));
      /* The baseline follows, or the form would count a saved stock figure
         as an unsaved change and nag on leaving. */
      const baseline = this.baseline();
      if (baseline) {
        const parsed = JSON.parse(baseline) as Product;
        this.baseline.set(JSON.stringify(
          { ...parsed, stockQuantity: saved.stockQuantity, inventoryKnown: saved.inventoryKnown }));
      }
      this.stockEditing.set(null);
      this.ui.toast(`Voorraad gezet op ${unitCount(productSalesUnit(this.draft()), Number(quantity))}`, 'ok');
      void this.loadStockHistory(id);
      void this.loadStockLevels(id);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Voorraad aanpassen mislukt'), 'err');
    } finally {
      this.stockSaving.set(false);
    }
  }

  readonly innerCheck = signal<{ valid: boolean; message: string } | null>(null);
  readonly outerCheck = signal<{ valid: boolean; message: string } | null>(null);
  readonly packagingCheck = signal<{ valid: boolean; message: string } | null>(null);
  readonly photoManager = viewChild(PhotoManager);
  readonly photosPanel = viewChild(ProductPhotosPanel);
  readonly photoUploading = computed(() => {
    const manager = this.photoManager();
    return (!!manager && (manager.busy() || manager.roleBusy() !== null))
      || (this.photosPanel()?.busy() ?? false);
  });
  /**
   * Series photos need the product saved in its series: the photo overview and
   * every photo command work on the server's membership, not on an unsaved move.
   */
  readonly photoWorkspace = computed<'series' | 'own'>(() => {
    const product = this.draft();
    const familyId = this.savedProductFamilyId();
    return product.id !== null && familyId !== null && (product.familyId ?? null) === familyId ? 'series' : 'own';
  });
  /** Own photos plus the series photos of this colour: exactly what the product view shows. */
  readonly mediaPhotoCount = computed(() =>
    this.draft().photos.length + (this.photoManager()?.pendingCount() ?? 0));
  /** The Hoofdfoto rule shared with lists and documents, never simply photos[0]. */
  readonly heroPhoto = computed(() => salesPhoto(this.draft()));
  /** Tells the photo panel to fetch its overview again after saves outside it. */
  readonly photoRevision = signal(0);
  readonly agreementEditor = viewChild(ProductSupplierAgreementEditor);
  readonly agreementBusy = computed(() => this.agreementEditor()?.busy() ?? false);
  /** Photos, captions and colours in the agreement editor, plus the other suppliers' unsaved notes. */
  readonly agreementDirty = computed(() => (this.agreementEditor()?.dirty() ?? false) || this.rowNotesDirty());
  private agreementGroupError: string | null = null;
  agreementGroupSaved(): void {
    if (this.agreementGroupError !== null && this.saveError() === this.agreementGroupError) {
      this.saveError.set(null);
    }
    this.agreementGroupError = null;
  }
  readonly selectedSupplierName = computed(() =>
    this.suppliers().find((supplier) => supplier.id === this.draft().supplierId)?.name ?? '');
  readonly selectedCategoryName = computed(() =>
    this.categories().find((category) => category.id === this.draft().categoryId)?.name ?? '');

  /** The picker a link asked for, while the photo section is the open tab. */
  readonly photoPick = computed<'website' | 'catalogus' | 'offertes' | null>(() => {
    const wanted = this.kies();
    return this.activeTab() === 'media' && (wanted === 'website' || wanted === 'catalogus' || wanted === 'offertes') ? wanted : null;
  });
  /** Phone dock on the photo tab: nothing waits for "Opslaan", photos of a saved product are saved at once. */
  readonly dockPhotoNote = computed(() =>
    this.activeTab() === 'media' && this.draft().id !== null && !this.saveBusy() && !this.workspaceDirty());

  /** The asked picker opened (or cannot): the parameter leaves the address, so a reload does not open it again. */
  clearPhotoPick(): void {
    if (!this.kies()) return;
    void this.router.navigate([], { queryParams: { kies: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** One shared action state for the app bar, workspace hero and mobile dock. */
  readonly saveBusy = computed(() =>
    !this.editorReady() || this.saving() || this.photoUploading() || this.agreementBusy()
      || this.translationSaving() || this.translationDirty() || !!this.channelPrices?.()?.saving());
  readonly workspaceDirty = computed(() =>
    this.dirty() || this.familyDirty() || this.agreementDirty() || this.translationDirty()
      || (this.photoManager()?.pendingCount() ?? 0) > 0);
  readonly saveActionLabel = computed(() => {
    if (!this.editorReady()) return this.productLoading() ? 'Product laden…' : 'Product niet geladen';
    if (this.channelPrices?.()?.saving()) return 'TICA-prijs opslaan…';
    if (this.saving()) return 'Bezig…';
    if (this.photoUploading()) return 'Foto’s…';
    if (this.agreementBusy()) return 'Afspraken…';
    if (this.translationSaving()) return 'Vertalingen…';
    if (this.translationDirty()) return 'Vertaling eerst opslaan';
    if (this.isNew()) return 'Product aanmaken';
    if (this.workspaceDirty()) return 'Wijzigingen opslaan';
    return this.savedHere() ? 'Opnieuw opslaan' : 'Opslaan';
  });

  readonly workspaceStockLabel = computed(() => {
    if (this.isNew()) return '0';
    const levels = this.stockLevels();
    if (levels !== null) return stockAmountText({ quantity: this.stockTotal(), loosePieces: this.stockLooseTotal() }, this.draft());
    const product = this.draft();
    return product.inventoryKnown
      ? product.stockQuantity.toLocaleString('nl-BE')
      : 'Onbekend';
  });

  readonly workspacePublicationLive = computed(() => {
    if (this.familyLoading() || this.familyLoadError() || this.familyDirty()) return false;
    const baseline = this.baseline();
    if (baseline && JSON.parse(baseline).active !== this.draft().active) return false;
    const family = this.savedFamily();
    if (!family || !family.active || !this.draft().active) return false;
    return family.websiteStatus === 'PUBLISHED' || family.orderAppStatus === 'PUBLISHED';
  });
  readonly workspacePublicationNeedsAttention = computed(() =>
    this.familyLoadError() || (!!this.family() && this.readinessIssues().length > 0));
  readonly workspacePublicationShortLabel = computed(() => {
    if (this.familyLoading()) return '—';
    if (this.familyLoadError()) return 'Onbekend';
    const baseline = this.baseline();
    const activeChanged = !!baseline && JSON.parse(baseline).active !== this.draft().active;
    if (this.familyDirty() || activeChanged) return 'Publicatiewijziging nog opslaan';
    const family = this.family();
    if (!family) return 'Niet gestart';
    if (!family.active || !this.draft().active) return 'Inactief';
    const website = family.websiteStatus === 'PUBLISHED';
    const orderApp = family.orderAppStatus === 'PUBLISHED';
    if (website && orderApp) return 'Beide live';
    if (website) return 'Website live';
    if (orderApp) return 'Orderapp live';
    return this.readinessIssues().length ? `${this.readinessIssues().length} aandacht` : 'Concept';
  });
  readonly workspacePublicationLabel = computed(() => {
    const status = this.workspacePublicationShortLabel();
    return status === 'Publicatiewijziging nog opslaan' ? status : `Publicatie · ${status}`;
  });

  /** The duplicate endpoint copies the saved product, not unsaved form edits. */
  readonly copySource = computed(() =>
    this.copyProducts().find((product) => product.id === this.draft().id) ?? this.draft());

  readonly copyVariants = computed(() => {
    const source = this.copySource();
    const familyId = source.familyId ?? null;
    if (familyId === null) return [];
    return this.copyProducts().filter((product) =>
      product.id !== source.id
      && product.familyId === familyId);
  });

  readonly copyVariantConflict = computed(() => {
    const colour = this.copyColour().trim();
    const size = this.copySize().trim();
    const source = this.copySource();
    if (this.sameVariantCombination(colour, size, source)) {
      return 'Pas de kleur of maat aan ten opzichte van het bronproduct.';
    }
    const duplicate = this.copyVariants().find((variant) =>
      this.sameVariantCombination(colour, size, variant));
    if (duplicate) {
      const label = [colour || 'Geen kleur', size || 'Geen maat'].join(' · ');
      return `${label} bestaat al bij de gekoppelde producten${duplicate.sku ? ` (${duplicate.sku})` : ''}.`;
    }
    return null;
  });

  /** What the copy's code depends on; null while there is nothing new to name yet. */
  readonly copySkuKey = computed<string | null>(() =>
    !this.copying() || this.copyVariantLoading() || this.copyVariantCheckFailed() || this.copyVariantConflict() ? null
      : JSON.stringify([this.copySource().id, this.normalizeColour(this.copyColour()), this.copySize().trim().toLowerCase()]));

  readonly copySkuConflict = computed<SkuConflict | null>(() => {
    const sku = this.copySku().trim().toUpperCase();
    const refused = this.refusedCopySku();
    if (refused && refused.sku === this.copySku().trim()) return refused;
    const owner = sku ? this.copyProducts().find((product) => product.sku?.trim().toUpperCase() === sku) : undefined;
    return owner ? {sku, productId: owner.id, deletedProductId: null,
      message: `SKU ${owner.sku} hoort al bij ${[owner.name, owner.colour, owner.variantSize].filter(Boolean).join(' · ')}. Kies een andere SKU.`} : null;
  });

  readonly canCopyVariant = computed(() =>
    !this.saving()
    && !this.copySkuConflict()
    && !this.photoUploading()
    && !this.agreementBusy()
    && !this.translationSaving()
    && !this.translationDirty()
    && !this.copyVariantLoading()
    && !this.copyVariantCheckFailed()
    && !this.copyVariantConflict());

  constructor() {
    effect(() => {
      if (!this.copying() || !this.copySkuConflict()) return;
      requestAnimationFrame(() => {
        const warning = document.querySelector('#copy-sku-hint .sku-conflict');
        warning?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      });
    });
    effect(() => {
      const conflict = this.skuConflict();
      const sku = this.draft().sku?.trim();
      const id = this.id();
      if (conflict && (sku !== conflict.sku || this.skuConflictEditor !== id)) {
        this.skuConflict.set(null);
        if (this.saveError() === conflict.message) this.saveError.set(null);
      }
    });
    effect(() => this.syncToolbarViewport());
    effect(() => {
      const key = this.copySkuKey();
      untracked(() => this.copySkuSuggester.follow(key));
    });
    effect(() => {
      const { name, colour, variantSize } = this.draft();
      const isNew = this.isNew();
      const key = name.trim().length > 2 && colour?.trim()
        ? JSON.stringify([name.trim(), this.normalizeColour(colour), variantSize?.trim().toLowerCase() ?? '', this.pendingVariant()?.id ?? null])
        : null;
      if (this.saving()) return;
      /* Once it exists its code is its own: forget the proposal, never clear the field. */
      untracked(() => isNew ? this.newSku.follow(key) : this.newSku.reset());
    });
    effect(() => {
      const current = this.activeTab();
      const valid = visibleProductEditorTab(current, this.visibleTabs().map(tab => tab.id));
      if (valid !== current) untracked(() => this.showTab(valid));
    });
    /* A product without a saved series has no pickers: the request is dropped, not kept for later. */
    effect(() => {
      if (this.photoPick() && this.editorReady() && this.photoWorkspace() === 'own') untracked(() => this.clearPhotoPick());
    });
    void this.loadReference();
    void this.loadFamilies();
    void this.catalog.unitNames().then((names) => this.unitNames.set(names)).catch(() => undefined);
    /* React to the route id only. Everything else runs untracked: loadProduct
       reads and writes draft/translation signals synchronously, and with
       those as dependencies the effect re-ran on its own writes before
       activeProductId was set - an endless stream of GET /api/products/:id
       until the browser ran out of sockets. */
    effect(() => {
      const routeId = this.id();
      untracked(() => {
        this.toolbarMenu.set(null);
        if (routeId && routeId !== 'new') {
          const productId = +routeId;
          if (!Number.isSafeInteger(productId) || productId <= 0) {
            ++this.productLoadVersion;
            this.productLoading.set(false);
            this.productLoadError.set('Dit product kon niet worden gevonden.');
            return;
          }
          if (this.activeProductId !== null && productId !== this.activeProductId
              && (this.translationSaving()
                || (this.translationDirty() && !this.confirmDiscardTranslations()))) {
            const currentId = this.activeProductId;
            queueMicrotask(() => void this.router.navigate(
              ['/products', currentId, 'edit'], { replaceUrl: true }));
            return;
          }
          if (productId !== this.activeProductId) void this.loadProductAfterChannelGuard(productId);
        } else {
          ++this.productLoadVersion;
          this.productLoading.set(false);
          this.productLoadError.set(null);
          this.activeProductId = null;
          this.syncPriceStrategy(this.draft());
          this.markClean();
          /* A reload of, or a return to, a new product's entry that already got its id (rememberCreatedProduct): that product. */
          const created = (this.location.getState() as { createdProductId?: unknown } | null)?.createdProductId;
          if (typeof created === 'number') {
            this.openingCreatedProduct = true;
            queueMicrotask(() => void this.router.navigate(['/products', created, 'edit'], { replaceUrl: true, queryParamsHandling: 'preserve' }));
          }
        }
      });
    });
  }

  /** Angular can reuse this editor for another variant; protect the separate channel draft there too. */
  private async loadProductAfterChannelGuard(productId: number): Promise<void> {
    const currentId = this.activeProductId;
    const prices = this.channelPrices?.();
    if (currentId !== null && currentId !== productId && prices && !(await prices.canDeactivate())) {
      if (Number(this.id()) === productId) await this.router.navigate(['/products', currentId, 'edit'], { replaceUrl: true });
      return;
    }
    if (Number(this.id()) === productId) await this.loadProduct(productId);
  }

  async retryProductLoad(): Promise<void> {
    const productId = Number(this.id());
    if (Number.isInteger(productId) && productId > 0) await this.loadProduct(productId);
  }

  private async loadProduct(productId: number): Promise<void> {
    const version = ++this.productLoadVersion;
    this.productLoading.set(true);
    this.productLoadError.set(null);
    if (this.draft().id !== productId) {
      ++this.familyLoadVersion;
      this.websiteStockOpen.set(false);
      this.setFamilyDraft(null);
      this.savedProductFamilyId.set(null);
      this.savedSupplierId.set(null);
      this.translationDirty.set(false);
      this.translationSaving.set(false);
      /* The next product starts from its own colour, not from the previous one's name field. */
      this.customColour.set(false);
      this.draft.set(blankProduct(null, 'USD'));
      this.markClean();
    }
    /* The supplier rows come with the product (several suppliers, 2026-10-25). */
    void this.loadSupplierRows(productId);
    try {
      const product = await this.catalog.product(productId);
      if (version !== this.productLoadVersion || Number(this.id()) !== productId) return;
      /* The variant group is part of the first paint: it loads before the form fills. */
      await this.loadFamilyForProduct(product);
      if (version !== this.productLoadVersion || Number(this.id()) !== productId) return;
      this.savedProductFamilyId.set(product.familyId ?? null);
      this.savedSupplierId.set(product.supplierId ?? null);
      this.activeProductId = productId;
      this.draft.set(product);
      void this.loadStockHistory(productId);
      const stockLevelsRequest = this.loadStockLevels(productId);
      const wanted = this.tab();
      this.activeTab.set(visibleProductEditorTab(wanted || this.activeTab(), this.visibleTabs().map(tab => tab.id)));
      /* Arriving from the product page's "Beschadigd" / "Demo": open that form at once. */
      const action = this.action();
      if (action === 'damaged' || action === 'demo') {
        const levels = await stockLevelsRequest.then(() => this.stockLevels() ?? []);
        if (version !== this.productLoadVersion || Number(this.id()) !== productId) return;
        if (levels.length) this.bookingSheet.set({ kind: action === 'damaged' ? 'DAMAGED' : 'DEMO', locationId: null });
      }
      this.syncPriceStrategy(product);
      this.markClean();
      this.showSeriesCategory();
    } catch (failure: unknown) {
      if (version !== this.productLoadVersion || Number(this.id()) !== productId) return;
      this.productLoadError.set(messageOf(failure, 'Controleer de verbinding en probeer opnieuw.'));
    } finally {
      if (version === this.productLoadVersion && Number(this.id()) === productId) {
        this.productLoading.set(false);
        if (this.editorReady() && this.tab()) this.showTab(this.activeTab());
      }
    }
  }

  private async loadFamilies(): Promise<void> {
    this.navFamiliesReady.set(false);
    try {
      const families = await this.catalog.productFamilies();
      this.families.set(families);
      const product = this.draft();
      if (product.id !== null && this.family() === null) {
        await this.loadFamilyForProduct(product);
      }
      this.navFamiliesReady.set(true);
    } catch {
      /* Product work remains usable while the family endpoint is unavailable. */
      this.families.set([]);
    }
  }

  private async loadFamilyForProduct(product: Product): Promise<void> {
    const version = ++this.familyLoadVersion;
    const familyId = product.familyId ?? null;
    if (familyId === null) {
      this.familyLoading.set(false);
      this.familyLoadError.set(false);
      this.setFamilyDraft(null);
      return;
    }
    this.familyLoading.set(true);
    this.familyLoadError.set(false);
    /* A listed series that disagrees with the product on the category may be old: then the server is asked. */
    let family = familyId === null
      ? null
      : this.families().find((item) => item.id === familyId && item.categoryId === product.categoryId) ?? null;

    if (!family && familyId !== null) {
      try {
        family = await this.catalog.productFamily(familyId);
      } catch {
        if (version !== this.familyLoadVersion) return;
        family = null;
        this.familyLoadError.set(true);
      }
    }
    if (version !== this.familyLoadVersion) return;
    if (!this.familyLoadError()) this.setFamilyDraft(family);
    this.familyLoading.set(false);
    this.showSeriesCategory();
  }

  /** In a series the category is that of the series: the field shows it, also when the product's own row is behind. */
  private showSeriesCategory(): void {
    const family = this.family();
    const product = this.draft();
    if (family?.categoryId == null || family.id !== product.familyId
        || product.categoryId !== this.savedDraft()?.categoryId) return;
    this.patchSaved({ categoryId: family.categoryId });
  }

  retryFamily(): void {
    const product = this.draft();
    if (!this.familyLoading() && product.familyId !== null) void this.loadFamilyForProduct(product);
  }

  private async loadReference(): Promise<void> {
    const failed: string[] = [];
    /* A list that does not come leaves the others usable and keeps what it showed. */
    const listOf = <T>(name: string, request: Promise<T[]>, shown: T[]): Promise<T[]> =>
      request.catch(() => { failed.push(name); return shown; });
    const [suppliers, categories, hsCodes, allProducts] = await Promise.all([
      listOf('leveranciers', this.sourcing.suppliers(), this.suppliers()),
      listOf('categorieën', this.catalog.categories(), this.categories()),
      listOf('HS-codes', this.catalog.hsCodes(), this.hsCodes()),
      this.catalog.products().catch(() => this.catalogueProducts()),
    ]);
    this.suppliers.set(suppliers);
    this.categories.set(categories);
    this.hsCodes.set(hsCodes);
    this.catalogueProducts.set(allProducts);
    const used = new Map<string, string | null>();
    for (const product of allProducts) {
      const colour = product.colour?.trim();
      if (!colour) continue;
      if (!used.has(colour) || (!used.get(colour) && product.colourHex)) {
        used.set(colour, product.colourHex ?? null);
      }
    }
    this.usedColours.set(used);
    if (failed.length && this.editorElement.nativeElement.isConnected) {
      this.ui.toast(`${capitalize(failed.join(', '))} niet geladen.`, 'err',
        { label: 'Opnieuw', run: () => void this.loadReference() });
    }

    /* A new product's form is open while the lists load: only the supplier is still filled in, with its
       currency unless a price was already typed in the one shown. */
    const draft = this.draft();
    if ((!this.id() || this.id() === 'new') && draft.supplierId === null && suppliers.length) {
      const supplierId = this.supplier() ? +this.supplier() : (suppliers[0]?.id ?? null);
      const currency = suppliers.find((s) => s.id === supplierId)?.currency ?? 'USD';
      const touched = !!draft.exwPrice || !!draft.extraUnitCost || draft.exwCurrency !== 'USD';
      this.patchSaved({ supplierId, ...(touched ? {} : { exwCurrency: currency }) });
    }
  }

  readonly isNew = computed(() => this.draft().id === null);

  readonly cartonCbm = computed(() => {
    const c = this.draft().carton;
    return ((c.lengthCm ?? 0) * (c.widthCm ?? 0) * (c.heightCm ?? 0)) / 1_000_000;
  });
  readonly pieceCbm = computed(() =>
    this.cartonCbm() / Math.max(1, this.draft().carton.piecesPerCarton ?? 1));

  readonly salesPrice = computed(() => {
    const product = this.draft();
    if (product.id !== null && !this.priceTouched()) return product.computedSalesPriceEur;
    if (this.priceStrategy() === 'FIXED') return product.fixedSalesPriceEur ?? 0;
    const cost = product.landedCostEur ?? 0;
    return costPlusMarkup(cost, product.markupPct);
  });

  /** Phone bar: a name longer than the room beside "‹ Product" folds the back capsule to a circle. */
  readonly phoneBackCompact = computed(() => (this.draft().name || '').trim().length > 16);

  /** A typed price that differs from the saved one: the hero shows "bewaard € x" on its own line. */
  readonly savedPriceDiffers = computed(() => {
    const saved = this.savedDraft();
    if (!saved || !this.priceTouched()) return false;
    return Math.round((saved.computedSalesPriceEur ?? 0) * 100) !== Math.round(this.salesPrice() * 100);
  });

  /** The price minus the cost, each as it reads (rounded up to the cent), so the figures beside each other add up. */
  readonly unitMargin = computed(() => shownDifference(this.salesPrice(), this.draft().landedCostEur ?? 0));
  /** Difference of two prices as shown, for the template (price hint under a fixed price). */
  protected readonly shownDifference = shownDifference;

  /** The server's unit list ("Stuk", "Bowl", "Stolp", …); empty until it arrives. */
  readonly unitNames = signal<UnitName[]>([]);
  /** The stored key as the server reads it: blank means "stuk". */
  readonly selectedUnitKey = computed(() =>
    this.draft().packaging?.unitKey?.trim().toLowerCase() || DEFAULT_UNIT_KEY);
  /** Without the list (still loading, or an older server) only the current unit is shown. */
  readonly unitChoiceList = computed(() => {
    const names = this.unitNames();
    return names.length ? names : [unitName(this.selectedUnitKey())];
  });
  /** The product as last loaded or saved, for the sales card's warnings; null while it is new. */
  readonly savedDraft = computed<Product | null>(() => {
    try {
      const saved = JSON.parse(this.baseline() || 'null') as Product | null;
      return saved?.id != null ? saved : null;
    } catch {
      return null;
    }
  });
  /** Phone: the sales card opened past its one-sentence summary. */
  readonly salesSetupOpen = signal(false);
  /** "Display met 12 diamanten · prijs per diamant", in Basisgegevens. */
  readonly packagingLine = computed(() => packagingSummary(this.draft()));
  /** A saved product's price basis about to change: Opslaan asks first. */
  readonly priceBasisChange = computed(() => priceBasisChange(this.savedDraft(), this.draft()));

  /** From Basisgegevens to the packaging row of the sales card. */
  editSalesSetup(): void {
    this.salesSetupOpen.set(true);
    this.focusField('sales', 'p-packaging-kind');
  }

  /** The margin as a share of the sales price, for the rail. */
  marginPercent(): number {
    const price = this.salesPrice();
    return price > 0 ? (this.unitMargin() / price) * 100 : 0;
  }

  /** Jumps to a section and lands the cursor in the field that is still empty. */
  focusField(tab: string, field: string): void {
    this.showTab(tab);
    setTimeout(() => {
      const target = document.getElementById(field);
      let parent = target?.parentElement;
      while (parent) { if (parent instanceof HTMLDetailsElement) parent.open = true; parent = parent.parentElement; }
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }, 350);
  }

  readonly readinessIssues = computed(() => {
    const family = this.family();
    const product = this.draft();
    // Only the stable family FK/publication draft owns public state. Legacy
    // flat statuses on an unlinked SKU must never make it look publishable.
    const publicationStarted = family !== null;
    if (!publicationStarted) return [];
    const server = family?.publicationIssues ?? [];
    const issues: string[] = [...server];
    if (!product.active) issues.push('Zet het product actief.');
    if (!product.name.trim()) issues.push('Vul een productnaam in.');
    if (!product.categoryId) issues.push('Kies een categorie.');
    if (!family) {
      issues.push('Start gedeelde websitegegevens voor deze productreeks.');
    } else {
      if (!family.name.trim()) issues.push('Vul de publieke productnaam in.');
      /* The server already counts a saved series without URL; twice was one point too many, and
         the local half followed the draft, so the count dropped on the first typed character. */
      if (!family.publicHandle?.trim() && !server.includes(MISSING_PUBLIC_URL_ISSUE)) {
        issues.push('Vul een stabiele publieke URL in.');
      }
      if (!family.images.length) issues.push('Voeg minstens één publieke productfoto toe.');
    }
    if (this.salesPrice() <= 0) issues.push('Stel een verkoopprijs in.');
    if (!product.carton.piecesPerCarton || product.carton.piecesPerCarton < 1) {
      issues.push('Vul een geldige doosinhoud in.');
    }
    return [...new Set(issues)];
  });

  scrollToSection(id: string): void {
    const section = document.getElementById(id);
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  num(value: unknown): number | null {
    if (value === null || value === '' || value === undefined) return null;
    return Number(value);
  }

  patch(changes: Partial<Product>): void {
    this.draft.update((product) => ({ ...product, ...changes }));
  }

  /** Values that came from the server or the editor itself: in the baseline too, so they do not read as unsaved. */
  private patchSaved(changes: Partial<Product>): void {
    this.patch(changes);
    this.baseline.update((saved) => saved ? JSON.stringify({ ...(JSON.parse(saved) as Product), ...changes }) : saved);
  }

  patchDimensions(changes: Partial<Product['dimensions']>): void {
    this.draft.update((p) => ({ ...p, dimensions: { ...p.dimensions, ...changes } }));
  }

  patchPackaging(changes: Partial<Product['packaging']>): void {
    this.draft.update((p) => {
      const packaging = { ...this.packagingOf(p), ...changes };
      /* Sold per display, then the display itself goes (another kind): per
         unit at once; the server refuses "per verpakking" without packaging.
         Retyping the count (8, then 1, then 12) or switching the basis keeps
         the choice: the sales card reads it as per unit meanwhile, and save()
         stores what it shows. */
      const lostDisplay = changes.kind != null && changes.kind !== 'DISPLAY' && packaging.orderStep === 'PACKAGE';
      return { ...p, packaging: lostDisplay ? { ...packaging, orderStep: 'UNIT' } : packaging };
    });
  }

  /** Saved as the sales card reads it: "per display" without a display to count is stored per unit. */
  settleOrderStep(): void {
    const step = effectiveOrderStep(this.draft());
    if (step !== orderStepOf(this.draft())) this.patchPackaging({ orderStep: step });
  }

  patchPackagingDimensions(changes: Partial<Dimensions>): void {
    this.draft.update((p) => {
      const packaging = this.packagingOf(p);
      return { ...p, packaging: { ...packaging, dimensions: { ...packaging.dimensions, ...changes } } };
    });
  }

  /** Products loaded from an older API answer may not carry packaging yet. */
  private packagingOf(product: Product): Product['packaging'] {
    return product.packaging
      ?? { kind: 'NONE', dimensions: { lengthCm: null, widthCm: null, heightCm: null }, barcode: null };
  }

  protected readonly Math = Math;

  /** Whole units per axis when nobody typed a count. */
  readonly autoCartonPieces = computed(() => autoPiecesPerCarton(this.draft()));

  /** Pieces (typed or derived) times the piece's own weight. */
  readonly autoCartonWeight = computed(() => autoCartonWeightKg(this.draft(),
    this.draft().carton.piecesPerCarton ?? this.autoCartonPieces()));

  /** Preview only: derived 20ft values never enter the manual draft field. */
  readonly gpCapacity = computed(() => calculateGpCapacity({
    ...this.draft().carton,
    piecesPerCarton: (this.draft().carton.piecesPerCarton ?? 0) > 0
      ? this.draft().carton.piecesPerCarton : this.autoCartonPieces(),
  }));
  readonly isAutoGpCapacity = isAutoGpCapacity;
  readonly gpCapacityHint = gpCapacityHint;

  /** Full cartons that fit 68 m³, times the carton's content; null without sizes. */
  readonly autoHcCapacity = computed(() => {
    const carton = this.draft().carton;
    const l = carton.lengthCm, w = carton.widthCm, h = carton.heightCm;
    if (!l || !w || !h) return null;
    const cbm = (l / 100) * (w / 100) * (h / 100);
    if (!(cbm > 0)) return null;
    /* A hair of float slack so 68/0.16 counts as 425, like the backend's exact division. */
    return Math.floor(68 / cbm + 1e-9) * Math.max(1, carton.piecesPerCarton ?? this.autoCartonPieces() ?? 1);
  });

  patchCarton(changes: Partial<Product['carton']>): void {
    this.draft.update((p) => ({ ...p, carton: { ...p.carton, ...changes } }));
  }

  onPublicTranslationsSaved(snapshot: ProductPublicTranslationsSnapshot): void {
    if (this.draft().id !== snapshot.productId
        || (this.family()?.id ?? null) !== snapshot.familyId) return;
    this.draft.update((product) => ({
      ...product,
      texts: structuredClone(snapshot.productTexts),
      publicationIssues: structuredClone(snapshot.product.publicationIssues),
    }));
    this.family.update((family) => family
      ? this.mergePublicTranslations(family, snapshot)
      : family);
    this.savedFamily.update((family) => family
      ? this.mergePublicTranslations(family, snapshot)
      : family);
    this.families.update((families) => families.map((family) =>
      family.id === snapshot.familyId
        ? this.mergePublicTranslations(family, snapshot)
        : family));
    this.translationDirty.set(false);
  }

  onFamilyChange(family: ProductFamily): void {
    this.family.set(family);
    this.patch({
      familyId: family.id,
      familyKey: family.familyKey,
      ...this.variantPublicationFields(),
    });
  }

  /** Mirror only the saved stock notices into draft and baseline. Keep every other pending field intact. */
  onWebsiteStockSaved(fresh: ProductFamily): void {
    this.families.update(list => list.map(item => item.id === fresh.id ? fresh : item));
    const notices = new Map(fresh.members.map(member => [member.productId, member.websiteStock]));
    const merge = (family: ProductFamily | null) => family && family.id === fresh.id ? {
      ...family,
      members: family.members.map(member => ({ ...member, websiteStock: notices.get(member.productId) })),
    } : family;
    this.family.update(merge);
    this.savedFamily.update(merge);
  }

  async onVariantLinked(family: ProductFamily): Promise<void> {
    if (this.translationDirty() || this.translationSaving()) return;
    const productId = this.draft().id;
    /* The server reloads the series; unsaved series edits go with that, as always. Not the identity
       of the same series while it is still open: a colour is linked or taken out half way the code
       list, and the key, URL and codes typed so far must still be there afterwards. */
    const draft = this.family();
    const saved = this.savedFamily();
    const typed = draft && saved && draft.id !== null && draft.id === family.id && saved.id === family.id
        && hasFinalizableDraftIdentity(saved) && hasFinalizableDraftIdentity(family)
      ? structuredClone(keepTypedIdentity(family, draft, saved))
      : null;
    this.replaceFamily(family);
    if (typed) this.onFamilyChange(typed);
    this.savedProductFamilyId.set(family.id);
    if (productId === null) return;

    /* The link is saved already, also when the product below does not come. */
    this.patchSaved({ familyId: family.id, familyKey: family.familyKey, ...this.variantPublicationFields() });
    this.saving.set(true);
    try {
      const serverProduct = await this.catalog.product(productId);
      this.patchSaved({
        categoryId: family.categoryId,
        canonicalVariantKey: serverProduct.canonicalVariantKey,
        variantPosition: serverProduct.variantPosition,
        photos: serverProduct.photos,
        publicationIssues: serverProduct.publicationIssues,
        describedAs: serverProduct.describedAs,
        cartonCbm: serverProduct.cartonCbm,
        pieceCbm: serverProduct.pieceCbm,
      });
      this.photoRevision.update((revision) => revision + 1);
    } catch {
      this.ui.toast('Variant gekoppeld, maar de bijgewerkte productgegevens konden niet worden geladen.', 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /** The family-copy sheet; `fields` ticks only those (the sales card ticks the packaging), else all. */
  openSharedFields(fields: readonly ProductFamilySharedField[] | null = null): void {
    const product = this.draft();
    const family = this.family();
    if (product.id === null || family?.id === null || family?.id !== product.familyId
        || family.members.filter((member) => member.productId !== product.id).length === 0) {
      this.ui.toast('Koppel eerst minstens één andere kleur aan deze productreeks.', 'err');
      return;
    }
    if (this.translationDirty() || this.translationSaving()) {
      this.ui.toast('Bewaar eerst de vertalingen onderaan; de rest slaat vanzelf op bij het kopiëren.', 'err');
      this.showTab('publication');
      return;
    }
    this.sharedFieldsInitial.set(fields);
    this.sharedFieldsOpen.set(true);
  }

  closeSharedFields(): void {
    if (!this.sharedFieldsBusy()) this.sharedFieldsOpen.set(false);
  }

  /** Saves the source when needed, then runs one all-or-nothing family update on the server. */
  async applySharedFields(request: ProductFamilySharedFieldsApply): Promise<void> {
    if (this.sharedFieldsBusy()) return;
    this.sharedFieldsBusy.set(true);
    try {
      if (this.translationDirty() || this.translationSaving()) {
        this.ui.toast('Sla eerst de vertalingen op.', 'err');
        return;
      }
      if (this.dirty() || this.familyDirty() || this.agreementDirty()) {
        await this.save();
        if (this.dirty() || this.familyDirty() || this.agreementDirty()) return;
      }

      const source = this.draft();
      if (source.id === null || source.familyId !== request.expectedFamilyId) {
        this.ui.toast('De productreeks is intussen gewijzigd. Open de reeks opnieuw.', 'err');
        this.sharedFieldsOpen.set(false);
        return;
      }

      const result = await this.catalog.applyProductSharedFields(source.id, request);
      this.sharedFieldsOpen.set(false);
      const resultMessage = result.updatedProducts === 0
        ? 'De gekozen gegevens stonden al gelijk.'
        : `${result.updatedProducts} kleur${result.updatedProducts === 1 ? '' : 'en'} bijgewerkt`;
      try {
        const [freshFamily, freshProducts] = await Promise.all([
          this.catalog.productFamily(request.expectedFamilyId),
          this.catalog.products().catch(() => this.catalogueProducts()),
        ]);
        this.replaceFamily(freshFamily);
        this.catalogueProducts.set(freshProducts);
        this.ui.toast(resultMessage, 'ok');
      } catch {
        this.ui.toast(`${resultMessage} · herladen van de reeks lukte niet`, 'err');
      }
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Productreeks bijwerken mislukt'), 'err');
    } finally {
      this.sharedFieldsBusy.set(false);
    }
  }

  startNewFamily(): void {
    if (this.translationDirty() || this.translationSaving()) return;
    const product = this.draft();
    const category = this.categories().find((item) => item.id === product.categoryId);
    const familyKey = this.slug(product.name) || 'nieuwe-productfamilie';
    const englishText: ProductFamilyText = {
      language: 'EN',
      name: product.name.trim() || null,
      summary: null,
      description: null,
      format: null,
      highlights: [],
      tags: [],
      seoTitle: null,
      seoDescription: null,
    };
    const family: ProductFamily = {
      id: null,
      familyKey,
      publicHandle: familyKey,
      categoryId: product.categoryId,
      categoryKey: category?.code ?? null,
      categoryName: category?.name ?? null,
      categoryPosition: category?.position ?? 0,
      collectionKey: null,
      collections: [],
      productPosition: this.families().length,
      cardFeaturedProductId: null,
      tags: [],
      websiteStatus: 'DRAFT',
      orderAppStatus: 'DRAFT',
      catalogueStatus: 'DRAFT',
      active: true,
      name: product.name.trim(),
      summary: null,
      description: null,
      format: null,
      highlights: [],
      seoTitle: null,
      seoDescription: null,
      dimensions: null,
      texts: [englishText],
      packages: [],
      images: [],
      externalIdentifiers: [],
      priceObservations: [],
      provenance: [],
      conflicts: [],
      publicationIssues: [],
      members: [],
      variantCount: 1,
    };
    this.family.set(family);
    this.patch({
      familyId: null,
      familyKey: family.familyKey,
      ...this.variantPublicationFields(),
    });
    queueMicrotask(() => document.getElementById('publication')?.setAttribute('open', ''));
  }

  private setFamilyDraft(family: ProductFamily | null): void {
    const current = family ? structuredClone(family) : null;
    this.family.set(current);
    this.savedFamily.set(family ? structuredClone(family) : null);
  }

  private mergePublicTranslations(
    family: ProductFamily,
    snapshot: ProductPublicTranslationsSnapshot,
  ): ProductFamily {
    if (!snapshot.family) return family;
    const imageTranslations = new Map(snapshot.images.map((image) => [image.imageId, image]));
    return {
      ...family,
      name: snapshot.family.name,
      summary: snapshot.family.summary,
      description: snapshot.family.description,
      format: snapshot.family.format,
      highlights: structuredClone(snapshot.family.highlights),
      seoTitle: snapshot.family.seoTitle,
      seoDescription: snapshot.family.seoDescription,
      texts: structuredClone(snapshot.familyTexts),
      publicationIssues: structuredClone(snapshot.family.publicationIssues),
      images: family.images.map((image) => {
        const translated = imageTranslations.get(image.id);
        return translated
          ? { ...image, altTexts: structuredClone(translated.altTexts) }
          : image;
      }),
    };
  }

  private replaceFamily(family: ProductFamily): void {
    this.setFamilyDraft(family);
    this.families.update((families) => families.some((item) => item.id === family.id)
      ? families.map((item) => item.id === family.id ? family : item)
      : [...families, family]);
    this.patch({
      familyId: family.id,
      familyKey: family.familyKey,
      ...this.variantPublicationFields(),
    });
  }

  private slug(value: string): string {
    return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  setPriceStrategy(strategy: 'MARKUP' | 'FIXED'): void {
    if (strategy === this.priceStrategy()) return;
    this.priceTouched.set(true);

    const product = this.draft();
    if (strategy === 'FIXED') {
      const currentPrice = this.salesPrice();
      this.lastMarkupPct.set(product.markupPct ?? 0);
      this.priceStrategy.set('FIXED');
      this.patch({
        markupPct: 0,
        fixedSalesPriceEur: currentPrice > 0 ? currentPrice : null,
      });
      return;
    }

    const cost = product.landedCostEur ?? 0;
    const fixedPrice = product.fixedSalesPriceEur ?? 0;
    /* Rounded DOWN to hundredths of a percent: the price is then rounded up, so rounding the markup up as well would make it climb a cent. */
    const equivalentMarkup = cost > 0 && fixedPrice >= cost
      ? Math.floor(((fixedPrice / cost) - 1) * 10_000 + 1e-6) / 100
      : this.lastMarkupPct();
    this.lastMarkupPct.set(equivalentMarkup);
    this.priceStrategy.set('MARKUP');
    this.patch({ markupPct: equivalentMarkup, fixedSalesPriceEur: null });
  }

  setMarkup(value: unknown): void {
    this.priceTouched.set(true);
    const markupPct = Math.max(0, this.num(value) ?? 0);
    this.lastMarkupPct.set(markupPct);
    this.patch({ markupPct, fixedSalesPriceEur: null });
  }

  setFixedSalesPrice(value: unknown): void {
    this.priceTouched.set(true);
    this.patch({ fixedSalesPriceEur: this.num(value), markupPct: 0 });
  }

  private syncPriceStrategy(product: Product): void {
    this.priceTouched.set(false);
    if (product.fixedSalesPriceEur !== null && product.fixedSalesPriceEur > 0) {
      this.priceStrategy.set('FIXED');
      if (product.markupPct !== 0) this.patch({ markupPct: 0 });
      return;
    }
    /* A brand-new product opens on a fixed price - that is how prices
       are agreed at the fair; markup stays one tap away. */
    if (product.id === null) {
      this.lastMarkupPct.set(product.markupPct ?? 0);
      this.priceStrategy.set('FIXED');
      if (product.markupPct !== 0) this.patch({ markupPct: 0 });
      return;
    }
    this.priceStrategy.set('MARKUP');
    this.lastMarkupPct.set(product.markupPct ?? 0);
    if (product.fixedSalesPriceEur !== null) this.patch({ fixedSalesPriceEur: null });
  }

  /** Photo endpoints return a full server product; keep concurrent form edits intact. */
  onPhotosChanged(serverProduct: Product): void {
    if (serverProduct.id !== this.draft().id) return;
    const withServerMedia = (current: Product): Product => ({
      ...current,
      photos: serverProduct.photos,
      publicationIssues: serverProduct.publicationIssues,
      describedAs: serverProduct.describedAs,
      cartonCbm: serverProduct.cartonCbm,
      pieceCbm: serverProduct.pieceCbm,
    });
    this.draft.update(withServerMedia);
    /* Photos are already saved on the server: they must not read as an unsaved product edit. */
    this.baseline.update((saved) => {
      try {
        return saved ? JSON.stringify(withServerMedia(JSON.parse(saved) as Product)) : saved;
      } catch {
        return saved;
      }
    });
  }

  /**
   * The photo panel saved something on the server. Series photos change the
   * product's projections and the family's images, choices and publication
   * issues, so both are fetched again; unsaved form edits stay untouched.
   */
  async refreshPhotoState(): Promise<void> {
    const productId = this.draft().id;
    const familyId = this.savedProductFamilyId();
    if (productId === null) return;
    const version = this.productLoadVersion;
    try {
      const [product, family] = await Promise.all([
        this.catalog.product(productId),
        familyId === null ? Promise.resolve(null) : this.catalog.productFamily(familyId),
      ]);
      if (version !== this.productLoadVersion || this.draft().id !== productId) return;
      this.onPhotosChanged(product);
      if (family) this.mergeFamilyPhotoState(family);
    } catch {
      this.ui.toast('De foto is bewaard, maar het product kon niet worden ververst. Herlaad de pagina.', 'err');
    }
  }

  /**
   * Takes the photo-owned part of a fresh family. Without unsaved family edits
   * the whole family is replaced; with them, only the photo fields move into
   * both the draft and its baseline, so the pending edits stay pending. The
   * product draft is left alone: photo work never changes its membership.
   * The members and their count come along (photo state, and a colour copied
   * in meanwhile); variant codes that are being typed stay in the draft.
   */
  private mergeFamilyPhotoState(fresh: ProductFamily): void {
    if (this.family()?.id !== fresh.id) return;
    /* The identity became final elsewhere (another tab, or a save whose answer got lost): the
       fields follow what the server has, so they close here too, whatever was being typed. */
    if (hasFinalizableDraftIdentity(this.savedFamily()) && !hasFinalizableDraftIdentity(fresh)) {
      this.adoptFinalizedIdentity(fresh);
    }
    this.families.update((families) => families.map((item) => item.id === fresh.id ? fresh : item));
    if (!this.familyDirty()) {
      this.setFamilyDraft(fresh);
      return;
    }
    const draftMembers = this.family()?.members ?? [];
    const savedMembers = this.savedFamily()?.members ?? [];
    const withPhotoState = (family: ProductFamily | null, members: ProductFamilyMember[]): ProductFamily | null => family && {
      ...family,
      images: structuredClone(fresh.images),
      cataloguePhotoOptions: structuredClone(fresh.cataloguePhotoOptions),
      catalogueOverviewPhotoId: fresh.catalogueOverviewPhotoId,
      catalogueDetailPhotoId: fresh.catalogueDetailPhotoId,
      catalogueDetailSize: fresh.catalogueDetailSize,
      websiteQuotePhotoId: fresh.websiteQuotePhotoId,
      effectiveWebsiteQuotePhotoId: fresh.effectiveWebsiteQuotePhotoId,
      members,
      variantCount: fresh.variantCount,
      publicationIssues: [...fresh.publicationIssues],
    };
    /* The server's members, with a variant code that is being typed kept in the draft. */
    this.family.update((family) => withPhotoState(family, keepTypedVariantKeys(fresh.members, draftMembers, savedMembers)));
    this.savedFamily.update((family) => withPhotoState(family, structuredClone(fresh.members)));
  }

  setSupplier(supplierId: number): void {
    const currentId = this.draft().supplierId;
    if (currentId === supplierId) return;
    const hasAgreement = !!this.draft().supplierNote?.trim()
      || (this.agreementEditor()?.photoCount() ?? 0) > 0;
    if (currentId !== null && hasAgreement) {
      const current = this.suppliers().find((supplier) => supplier.id === currentId)?.name
        ?? 'de huidige leverancier';
      const next = this.suppliers().find((supplier) => supplier.id === supplierId)?.name
        ?? 'de nieuwe leverancier';
      this.ui.confirm({
        title: 'Leverancier en afspraken wijzigen',
        message: `De afspraken bij <b>${escapeHtml(current)}</b> worden niet overgenomen naar <b>${escapeHtml(next)}</b>. Opgeslagen foto’s blijven aan de vorige leverancier gekoppeld; niet-geüploade foto’s worden verwijderd. Doorgaan?`,
        confirmLabel: 'Leverancier wijzigen',
        danger: true,
      }, () => this.applySupplier(supplierId));
      return;
    }
    this.applySupplier(supplierId);
  }

  private applySupplier(supplierId: number): void {
    const supplier = this.suppliers().find((item) => item.id === supplierId);
    const supplierChanged = this.draft().supplierId !== null
      && this.draft().supplierId !== supplierId;
    this.patch({
      supplierId,
      ...(this.isNew() && supplier ? { exwCurrency: supplier.currency } : {}),
      ...(supplierChanged ? { supplierNote: null } : {}),
    });
    if (supplierChanged) this.ui.toast('Nieuwe leverancier gekozen · maak de afspraken opnieuw');
  }

  /* ---- a free code from the company's EAN list ---- */
  readonly takingCode = signal(false);

  async takeCode(which: 'inner' | 'outer' | 'packaging'): Promise<void> {
    if (this.takingCode()) return;
    this.takingCode.set(true);
    try {
      /* Only a look: a code leaves the list when this product is saved, so one that was just put in another field here is
         still in it. Two levels never share a code. */
      const listed = await this.catalog.barcodePool();
      const { barcodeInner, barcodeOuter, packaging } = this.draft();
      const others = Object.entries({ inner: barcodeInner, outer: barcodeOuter, packaging: packaging?.barcode })
        .filter(([level]) => level !== which).map(([, code]) => code?.trim());
      const free = listed.filter((code) => !others.includes(code));
      if (!free.length) {
        this.ui.toast('Geen vrije EAN-codes meer in de lijst; voeg er eerst toe onder Instellingen', 'err');
        return;
      }
      if (which === 'inner') this.patch({ barcodeInner: free[0] });
      else if (which === 'outer') this.patch({ barcodeOuter: free[0] });
      else this.patchPackaging({ barcode: free[0] });
      void this.check(free[0], which);
      this.ui.toast(`${free[0]} klaargezet · verlaat de lijst bij Opslaan (${free.length} vrij)`, 'ok');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Geen code gekregen'), 'err');
    } finally {
      this.takingCode.set(false);
    }
  }

  /**
   * Lets the server verify the check digit and whether the code is still
   * free - one place where those rules live. A taken code names the
   * product and level it sits on.
   */
  async check(value: string, which: 'inner' | 'outer' | 'packaging'): Promise<void> {
    const target = which === 'inner' ? this.innerCheck
      : which === 'outer' ? this.outerCheck : this.packagingCheck;
    if (!value) { target.set(null); return; }
    target.set(await this.catalog.checkBarcode(value, this.draft().id));
  }

  copyColourChoice(): string {
    if (this.copyCustomColour()) return '__other__';
    return this.copyColour();
  }

  pickCopyColour(choice: string): void {
    if (choice === '__other__') {
      this.copyCustomColour.set(true);
      this.setCopyColour('');
      return;
    }
    this.copyCustomColour.set(false);
    this.setCopyColour(choice);
  }

  setCopyColour(colour: string): void {
    const changed = this.normalizeColour(colour) !== this.normalizeColour(this.copyColour());
    this.copyColour.set(colour);
    if (changed) this.copyColourHex.set(null);
  }

  setCopyColourHex(event: Event): void {
    this.copyColourHex.set(this.colourFromPicker(event));
  }

  startCopy(): void {
    if (this.photoUploading() || this.agreementBusy()
        || this.translationDirty() || this.translationSaving()) return;
    const source = this.draft();
    const colour = source.colour ?? '';
    this.copyColour.set(colour);
    this.copyColourHex.set(source.colourHex ?? null);
    this.copySize.set(source.variantSize ?? '');
    this.copyCustomColour.set(
      !!colour && !this.standardColours().includes(colour),
    );
    this.copyProducts.set([]);
    this.copyVariantCheckFailed.set(false);
    this.refusedCopySku.set(null);
    this.copySku.set('');
    this.copySkuSuggester.reset();
    this.copying.set(true);
    void this.loadCopyVariants();
  }

  closeCopySheet(): void {
    if (!this.saving()) this.copying.set(false);
  }

  async loadCopyVariants(): Promise<void> {
    this.copyVariantLoading.set(true);
    this.copyVariantCheckFailed.set(false);
    try {
      this.copyProducts.set(await this.catalog.products());
    } catch {
      this.copyProducts.set([]);
      this.copyVariantCheckFailed.set(true);
    } finally {
      this.copyVariantLoading.set(false);
    }
  }

  /** Makes the copy and jumps straight to it, ready to adjust. */
  async copy(): Promise<void> {
    if (this.saving() || this.agreementBusy() || this.translationDirty() || this.translationSaving()) return;
    const source = this.draft();
    const conflict = this.copyVariantConflict();
    if (conflict) {
      this.ui.toast(conflict, 'err');
      return;
    }
    this.saving.set(true);
    try {
      await this.copySkuSuggester.settle();
      const copy = await this.catalog.duplicateProduct(source.id!, {
        colour: this.copyColour().trim(),
        colourHex: this.copyColourHex() ?? '',
        variantSize: this.copySize().trim(),
        sku: this.copySku().trim(),
      });
      this.copying.set(false);
      /* The copy is a new member of the series, and the list this editor keeps is from before it:
         the copy's editor (this same component) would show the code list without the new colour,
         and saving the identity there is refused with "SKU-lidmaatschap is gewijzigd". */
      if (copy.familyId != null) await this.refreshCachedFamily(copy.familyId);
      this.ui.toast(`${copy.sku} aangemaakt en gekoppeld — vul de barcodes en foto's nog aan`);
      // The write has completed; the leave guard can now review any source edits.
      this.saving.set(false);
      await this.router.navigate(['/products', copy.id, 'edit']);
    } catch (failure: unknown) {
      const conflict = skuConflictOf(failure);
      if (conflict) {
        this.refusedCopySku.set(conflict);
        requestAnimationFrame(() => document.getElementById('copy-sku')?.focus({preventScroll: true}));
      } else this.ui.toast(messageOf(failure, 'Kopiëren mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Fetches one series again into the list loadFamilyForProduct reads; without an answer the entry
   * goes, so the next open fetches it. When it is the series on screen (the leave question kept us
   * on the source product), that one takes the new member too, pending edits kept.
   */
  private async refreshCachedFamily(familyId: number): Promise<void> {
    const fresh = await this.catalog.productFamily(familyId).catch(() => null);
    this.families.update((families) => fresh === null
      ? families.filter((item) => item.id !== familyId)
      : families.some((item) => item.id === familyId)
        ? families.map((item) => item.id === familyId ? fresh : item)
        : [...families, fresh]);
    if (fresh) this.mergeFamilyPhotoState(fresh);
  }

  private normalizeColour(value: string | null | undefined): string {
    return (value ?? '').trim().toLocaleLowerCase('nl-BE');
  }

  private normalizeSize(value: string | null | undefined): string {
    return (value ?? '').trim().toLocaleLowerCase('nl-BE');
  }

  private sameVariantCombination(colour: string, size: string, product: Product): boolean {
    return this.normalizeColour(colour) === this.normalizeColour(product.colour)
      && this.normalizeSize(size) === this.normalizeSize(product.variantSize);
  }

  private colourFromPicker(event: Event): string {
    return (event.target as HTMLInputElement).value.toUpperCase();
  }

  /** What still has to be filled in before the product can be saved, per section. */
  readonly missingFields = computed(() => {
    const draft = this.draft();
    const missing: { tab: string; field: string; label: string }[] = [];
    const supplier = supplierMissing(this.purchaseMode(), this.supplierRows().length, draft.supplierId);
    if (supplier) missing.push(supplier);
    if (!draft.name.trim()) missing.push({ tab: 'identity', field: 'p-name', label: 'productnaam' });
    if (!(draft.colour ?? '').trim()) missing.push({ tab: 'identity', field: 'p-colour', label: 'kleur' });
    if ((draft.carton.piecesPerCarton ?? 0) <= 0 && this.autoCartonPieces() === null) {
      missing.push({ tab: 'packaging', field: 'p-ppc', label: `${productSalesUnit(draft).plural} per karton (of vul de afmetingen in)` });
    }
    if (draft.packaging.kind === 'DISPLAY' && !((draft.packaging.piecesPerUnit ?? 0) >= 1)) {
      missing.push({ tab: 'sales', field: 'p-packaging-pieces', label: `${productSalesUnit(draft).piece.other} in één display` });
    }
    if (this.priceStrategy() === 'FIXED' && (draft.fixedSalesPriceEur ?? 0) <= 0) {
      missing.push({ tab: 'sales', field: 'p-price', label: 'vaste verkoopprijs (hoger dan € 0)' });
    }
    return missing;
  });

  private static readonly CHECKED_TABS = new Set(['identity', 'packaging', 'sales']);

  /** The stepper's verdict per section: done, something missing, or nothing to check. */
  tabState(tab: string): 'done' | 'warn' | 'plain' {
    if (this.missingFields().some((item) => item.tab === tab)) return 'warn';
    return ProductEditor.CHECKED_TABS.has(tab) ? 'done' : 'plain';
  }

  tabHint(tab: string): string {
    const count = this.missingFields().filter((item) => item.tab === tab).length;
    if (count) return `${count} veld${count === 1 ? '' : 'en'} ontbreek${count === 1 ? 't' : 'en'}`;
    return ProductEditor.CHECKED_TABS.has(tab) ? 'compleet' : '';
  }

  private skuConflictEditor: string | undefined;

  async save(): Promise<void> {
    if (!this.editorReady()) return;
    if (this.channelPrices?.()?.saving()) return;
    const busy = () => this.saving() || this.photoUploading() || this.agreementBusy() || this.translationSaving();
    if (busy()) return;
    /* Every reason not to save is said out loud and the screen jumps to
       the field - a greyed-out button explained nothing. The check reads
       the automatic carton count as filled in, so it changes nothing yet. */
    const missing = this.missingFields();
    if (missing.length) {
      const first = missing[0];
      this.ui.toast(`Nog invullen: ${missing.map((m) => m.label).join(', ')}.`, 'err');
      this.focusField(first.tab, first.field);
      return;
    }
    /* The series identity is checked before any question is asked: its message comes first. */
    let identityFinalization: ProductFamilyIdentityFinalization | null;
    try {
      identityFinalization = this.plannedIdentityFinalization();
    } catch (failure: unknown) {
      const message = messageOf(failure, 'Opslaan mislukt');
      this.identityError = { message, refused: null };
      this.saveError.set(message);
      this.ui.toast(message, 'err');
      this.showIdentityField(failure);
      return;
    }
    /* The identity passes its check, so what the banner still says about it is no longer true:
       it goes now, before the questions, or Annuleren would leave it standing. */
    this.forgetIdentityError(identityFinalization);
    /* A new price basis converts nothing on its own: say what stays as it is,
       and ask before anything in the draft changes, so Annuleren leaves it
       exactly as it was. The answer is awaited: a caller that saves first
       (copy to the colours, Opslaan when leaving) goes on after Bewaren and
       stops on Annuleren. */
    const basisChange = this.priceBasisChange();
    if (basisChange) {
      const draft = this.draft();
      const confirmed = await new Promise<boolean>((resolve) => this.ui.confirm({
        title: 'Prijsbasis wijzigen?',
        message: escapeHtml(priceBasisConfirmation(this.savedDraft(), draft, basisChange, this.salesPrice(),
          draft.carton.piecesPerCarton || this.autoCartonPieces(), draft.stockQuantity)),
        confirmLabel: 'Bewaren',
      }, () => resolve(true), undefined, () => resolve(false)));
      if (!confirmed || busy()) return;
    }
    /* The URL can be typed in any order now, so any Opslaan, on any tab, may be the one that makes
       it permanent: one last look. Annuleren leaves everything typed and editable. */
    if (identityFinalization) {
      const url = `/products/${identityFinalization.publicHandle}`;
      const confirmed = await new Promise<boolean>((resolve) => this.ui.confirm({
        title: 'URL vastleggen?',
        message: `<b>${escapeHtml(url)}</b> is daarna definitief, samen met de reeks- en variantcodes.`,
        confirmLabel: 'Vastleggen',
      }, () => resolve(true), undefined, () => resolve(false)));
      if (!confirmed || busy()) return;
    }
    if ((this.draft().carton.piecesPerCarton ?? 0) <= 0 && this.autoCartonPieces() !== null) {
      /* Left empty on purpose: the sizes already say what fits. */
      this.patchCarton({ piecesPerCarton: this.autoCartonPieces() });
    }
    if (!this.draft().carton.weightKg && this.autoCartonWeight() !== null) {
      this.patchCarton({ weightKg: this.autoCartonWeight() });
    }
    this.settleOrderStep();
    const wasNew = this.isNew();
    const queuedPhotoCount = this.photoManager()?.pendingCount() ?? 0;
    this.saveError.set(null);
    this.skuConflict.set(null);
    this.identityError = null;
    this.saving.set(true);
    try {
      if (wasNew) await this.newSku.settle();
      await this.persistFamilyDraft();
      const product = this.draft();
      const photoManager = this.photoManager();
      const saved = product.id === null
        ? await this.createWithPendingPhotos(product, photoManager)
        : await this.updateWithPendingPhotos(product, photoManager);
      if (!saved) return;

      this.draft.set(saved);
      this.savedProductFamilyId.set(saved.familyId ?? null);
      this.savedSupplierId.set(saved.supplierId ?? null);
      const agreementResult = saved.id === null
        ? null
        : await this.agreementEditor()?.flush(saved.id) ?? null;
      const rowNoteFailure = saved.id === null ? null : await this.saveRowNotes(saved.id);
      this.markClean();
      /* The server made the product's own row by now, or gave the Voorkeur's row a new version with its note:
         the next price change is refused on the old one. */
      if (!wasNew && saved.id !== null) void this.loadSupplierRows(saved.id);
      /* Colour, activity and membership shape the photo overview too. */
      this.photoRevision.update((revision) => revision + 1);
      const agreementRemaining = agreementResult?.remaining ?? 0;
      if (this.agreementDirty() || agreementRemaining > 0 || agreementResult?.groupPending) {
        const partialMessage = agreementResult?.groupPending
          ? 'Product opgeslagen · de kleurkoppeling is nog niet opgeslagen. Controleer de afspraak en pas de kleuren opnieuw toe.'
          : agreementRemaining > 0
          ? `Product opgeslagen · ${agreementRemaining} afspraakfoto${agreementRemaining === 1 ? '' : '’s'} nog niet geüpload. Probeer de resterende afspraken opnieuw op te slaan.`
          : rowNoteFailure
          ?? 'Product opgeslagen · één of meer bijschriften bij de afspraakfoto’s zijn nog niet opgeslagen. Probeer opnieuw.';
        this.agreementGroupError = agreementResult?.groupPending ? partialMessage : null;
        this.saveError.set(partialMessage);
        this.savedHere.set(true);
        this.ui.toast(partialMessage, 'err');
        return;
      }
      const publicationIssueCount = Math.max(
        this.family()?.publicationIssues.length ?? 0,
        saved.publicationIssues.length,
      );
      this.ui.toast(this.channelPrices?.()?.dirty()
          ? 'Product opgeslagen · sla de TICA-prijs apart op bij Verkoop'
          : publicationIssueCount
          ? `Opgeslagen · nog ${publicationIssueCount} publicatiepunt(en)`
          : (wasNew
            ? (queuedPhotoCount ? 'Product met foto’s aangemaakt' : 'Product aangemaakt')
            : 'Opgeslagen'));
      /* Saving keeps you on the form: the next tweak is usually seconds
         away. A caller that sent us here with a return address (a sales
         order creating a product) still gets its product back. */
      // All writes and queued uploads succeeded. Internal navigation must obey
      // the same guard as user navigation, which blocks while saving is true.
      this.saving.set(false);
      const back = this.returnTo();
      if (back) {
        await this.router.navigateByUrl(back);
        return;
      }
      this.savedHere.set(true);
      if (saved.id !== null) { void this.loadStockHistory(saved.id); void this.loadStockLevels(saved.id); }
      /* Also a later try of a new product whose first save only got half way: until now it stood on /products/new. */
      if (saved.id !== null && (!this.id() || this.id() === 'new')) {
        await this.router.navigate(['/products', saved.id, 'edit'],
          { replaceUrl: true, state: { savedHere: true } });
      }
    } catch (failure: unknown) {
      const conflict = skuConflictOf(failure);
      if (conflict && conflict.sku === this.draft().sku?.trim()) {
        this.skuConflictEditor = this.id();
        this.skuConflict.set(conflict);
        this.saveError.set(conflict.message);
        this.focusField('identity', 'p-sku');
        return;
      }
      const fallback = wasNew && this.draft().id !== null
        ? 'Product is aangemaakt, maar kon nog niet volledig worden afgewerkt'
        : 'Opslaan mislukt';
      /* The server lists a missing URL as "Publieke handle ontbreekt"; the form has one name for it. */
      const message = plainPublicationRefusal(messageOf(failure, fallback));
      /* A publication blocker is not a dead end: open the fix sheet with
         the missing pieces spelled out, fillable on the spot. */
      const plan = this.planPublishFix(message);
      if (plan) {
        this.publishFix.set(plan);
        return;
      }
      /* A refusal of typed identity values (it points at a field) is remembered with the command
         it answered: it leaves the banner once other values pass the check. */
      this.identityError = failure instanceof ProductFamilyIdentityFinalizationError && failure.field !== null
        ? { message, refused: JSON.stringify(identityFinalization) }
        : null;
      this.saveError.set(message);
      this.ui.toast(message, 'err');
      this.showIdentityField(failure);
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * A refused series identity is shown where it is typed, like every other reason not to save:
   * the save may have been pressed on another tab. Nothing happens for other failures, or where
   * the section does not exist (the phone).
   */
  private showIdentityField(failure: unknown): void {
    if (!(failure instanceof ProductFamilyIdentityFinalizationError) || failure.field === null) return;
    if (!this.visibleTabs().some((tab) => tab.id === 'publication')) return;
    this.focusField('publication', failure.field);
  }

  /**
   * The identity message in the banner, and the command the server refused with it (null: a local
   * check, nothing was sent). Only used to take that message away again.
   */
  private identityError: { message: string; refused: string | null } | null = null;

  /**
   * The identity check passed with `plan`. A local message is solved by that; a refusal by the
   * server is, unless the very same command would go out again.
   */
  private forgetIdentityError(plan: ProductFamilyIdentityFinalization | null): void {
    const shown = this.identityError;
    if (shown === null || (shown.refused !== null && shown.refused === JSON.stringify(plan))) return;
    if (this.saveError() === shown.message) this.saveError.set(null);
    this.identityError = null;
  }

  /**
   * The one-time identity command this save will send, or null. Throws the local validation
   * message; the series is only read, nothing is sent.
   */
  private plannedIdentityFinalization(): ProductFamilyIdentityFinalization | null {
    const desired = this.family();
    if (!desired || desired.id === null || !this.familyDirty()) return null;
    return planProductFamilyIdentityFinalization(this.savedFamily(), desired);
  }

  private async persistFamilyDraft(): Promise<void> {
    const desired = this.family();
    if (!desired || !this.familyDirty()) return;

    const previous = this.savedFamily();
    let saved: ProductFamily;
    if (desired.id === null) {
      saved = await this.catalog.createProductFamily(desired);
    } else {
      const familyId = desired.id;
      const finalization = planProductFamilyIdentityFinalization(previous, desired);
      if (finalization) {
        /* The server finalises only a series it has as concept on every channel, and reads that
           from what is stored: a channel the form just put on concept is saved first. */
        const concept = previous ? conceptBeforeIdentity(previous) : null;
        if (concept) {
          try {
            this.adoptConceptStatuses(await this.catalog.updateProductFamily(familyId, concept));
          } catch (failure: unknown) {
            throw await this.seriesUpdateFailure(failure, familyId, previous);
          }
        }
        let finalized: ProductFamily;
        try {
          finalized = await this.catalog.finalizeDraftProductFamilyIdentity(familyId, finalization);
        } catch (failure: unknown) {
          /* The identity was refused as a whole. Either this editor's copy of the series is old,
             or it is said in the words of the form, at its field. */
          const reason = refusalReason(failure);
          if (!reason) throw failure;
          throw await this.seriesChangedElsewhere(familyId, previous)
            ?? identityRefusedByServer(reason, this.family() ?? desired);
        }
        /* The identity is permanent on the server from here on, whatever happens to the rest of
           this save: the draft and its baseline take it now, so a refusal below leaves the
           fields read-only and makes the next save an ordinary update. */
        this.adoptFinalizedIdentity(finalized);
        try {
          saved = await this.saveFamilyFields(familyId, this.family() ?? desired, previous, desired);
        } catch (failure: unknown) {
          throw identitySavedRestRefused(messageOf(failure, 'de rest is nog niet opgeslagen'));
        }
      } else {
        try {
          saved = await this.saveFamilyFields(familyId, desired, previous, desired);
        } catch (failure: unknown) {
          throw await this.seriesUpdateFailure(failure, familyId, previous);
        }
      }
    }

    this.setFamilyDraft(saved);
    this.families.update((families) => {
      const index = families.findIndex((item) => item.id === saved.id);
      return index < 0
        ? [...families, saved]
        : families.map((item) => item.id === saved.id ? saved : item);
    });
    const savedMember = saved.members.find((member) => member.productId === this.draft().id);
    this.patch({
      familyId: saved.id,
      familyKey: saved.familyKey,
      ...(savedMember
        ? {
            canonicalVariantKey: savedMember.canonicalVariantKey,
            variantPosition: savedMember.position,
          }
        : {}),
      ...this.variantPublicationFields(),
    });
  }

  /**
   * A refused series request may mean that this editor's copy is not the server's any more: the
   * identity was made final in another tab or by another hand, the answer of an earlier save got
   * lost, a colour was linked meanwhile. The series is fetched once. When its identity differs
   * from `built`, the copy the request was built from, the form takes the server's over (fields
   * closed on a final identity, the other edits still pending) and the message to show comes
   * back. Null: the copy is still right, or the series could not be fetched.
   */
  private async seriesChangedElsewhere(
    familyId: number,
    built: ProductFamily | null,
  ): Promise<ProductFamilyIdentityFinalizationError | null> {
    if (!built) return null;
    let fresh: ProductFamily;
    try {
      fresh = await this.catalog.productFamily(familyId);
    } catch {
      return null;
    }
    if (this.family()?.id !== fresh.id || !identityDiffersOnServer(built, fresh)) return null;
    this.mergeFamilyPhotoState(fresh);
    const now = this.savedFamily();
    return identityChangedElsewhere(now !== null && !identityDiffersOnServer(now, fresh));
  }

  /**
   * What to throw for a failed ordinary series update. 422 is the server saying that the key or
   * URL in the request is not its own; this form cannot type those on a final identity, so the
   * copy it holds may be old. Anything else is passed on as it is.
   */
  private async seriesUpdateFailure(
    failure: unknown,
    familyId: number,
    built: ProductFamily | null,
  ): Promise<unknown> {
    if ((failure as { status?: number } | null)?.status !== 422) return failure;
    return await this.seriesChangedElsewhere(familyId, built) ?? failure;
  }

  /**
   * The update that goes before the one-time identity is on the server as `updated`: every
   * channel is concept there. The baseline takes that; the draft too, except a channel the form
   * wants live, which is saved after the identity.
   */
  private adoptConceptStatuses(updated: ProductFamily): void {
    this.family.update((family) => family && family.id === updated.id
      ? withConceptStatuses(family, updated, true)
      : family);
    this.savedFamily.update((family) => family && family.id === updated.id
      ? withConceptStatuses(family, updated, false)
      : family);
    this.families.update((families) =>
      families.map((item) => item.id === updated.id ? structuredClone(updated) : item));
  }

  /**
   * The ordinary series update with `body`, then the photo order and the alt texts of `desired`
   * that differ from `previous`. `body` is `desired`, or `desired` with a just finalised identity.
   */
  private async saveFamilyFields(
    familyId: number,
    body: ProductFamily,
    previous: ProductFamily | null,
    desired: ProductFamily,
  ): Promise<ProductFamily> {
    let saved = await this.catalog.updateProductFamily(familyId, body);
    if (saved.id === null || previous?.id !== desired.id) return saved;

    const desiredImages = [...desired.images].sort((left, right) => left.position - right.position);
    const previousImages = [...previous.images].sort((left, right) => left.position - right.position);
    const desiredIds = desiredImages.map((image) => image.id);
    const previousIds = previousImages.map((image) => image.id);
    if (desiredIds.join(',') !== previousIds.join(',')) {
      saved = await this.catalog.reorderProductFamilyImages(familyId, desiredIds);
    }

    for (const image of desired.images) {
      const before = previous.images.find((item) => item.id === image.id);
      for (const alt of image.altTexts) {
        const oldAlt = before?.altTexts.find((item) => item.language === alt.language)?.alt ?? '';
        const nextAlt = alt.alt ?? '';
        if (oldAlt !== nextAlt) {
          saved = await this.catalog.updateProductFamilyImageAlt(
            familyId, image.id, alt.language, nextAlt);
        }
      }
    }
    return saved;
  }

  /**
   * The one-time identity is on the server (finalised by this save, or seen in a fresh copy). The
   * draft and its baseline both take it, as the photo fields do in mergeFamilyPhotoState, so
   * other pending edits stay pending and the fields close. This product's own copy of the key
   * and code follows in draft and baseline too: a product PUT with the old code would put the
   * old code back, and nothing here is left to save.
   */
  private adoptFinalizedIdentity(finalized: ProductFamily): void {
    const withIdentity = (family: ProductFamily | null): ProductFamily | null =>
      family && family.id === finalized.id
        ? {
            ...family,
            familyKey: finalized.familyKey,
            publicHandle: finalized.publicHandle,
            members: structuredClone(finalized.members),
            variantCount: finalized.variantCount,
            publicationIssues: [...finalized.publicationIssues],
          }
        : family;
    this.family.update(withIdentity);
    this.savedFamily.update(withIdentity);
    /* A sibling opened next takes the series from this list (loadFamilyForProduct). */
    this.families.update((families) =>
      families.map((item) => item.id === finalized.id ? structuredClone(finalized) : item));
    const member = finalized.members.find((item) => item.productId === this.draft().id);
    const withProductIdentity = (product: Product): Product => product.familyId === finalized.id
      ? {
          ...product,
          familyKey: finalized.familyKey,
          ...(member ? { canonicalVariantKey: member.canonicalVariantKey } : {}),
        }
      : product;
    this.draft.update(withProductIdentity);
    this.baseline.update((saved) => {
      try {
        return saved ? JSON.stringify(withProductIdentity(JSON.parse(saved) as Product)) : saved;
      } catch {
        return saved;
      }
    });
  }

  /** Public handle and channel state belong to the family, never to one colour SKU. */
  private variantPublicationFields(): Pick<Product, 'publicHandle' | 'websiteStatus' | 'orderAppStatus'> {
    return { publicHandle: null, websiteStatus: 'DRAFT', orderAppStatus: 'DRAFT' };
  }

  private async createWithPendingPhotos(
    product: Product,
    photoManager: PhotoManager | undefined,
  ): Promise<Product | null> {
    /* Incoming photos are deliberately ignored by the product endpoint.
       A requested publish state must therefore wait until the queued files
       are uploaded to the newly assigned id. */
    const staged: Product = {
      ...product,
      websiteStatus: product.websiteStatus === 'PUBLISHED' ? 'DRAFT' : product.websiteStatus,
      orderAppStatus: product.orderAppStatus === 'PUBLISHED' ? 'DRAFT' : product.orderAppStatus,
    };
    const created = await this.catalog.createProduct(staged);
    const sibling = this.pendingVariant();
    if (created.id !== null && sibling?.id != null) {
      try {
        const family = await this.catalog.linkProductVariant(created.id, sibling.id);
        created.familyId = family.id;
        this.pendingVariant.set(null);
        this.ui.toast(`Gekoppeld aan ${sibling.name}`, 'ok');
      } catch (failure) {
        this.ui.toast(messageOf(failure, 'Variant koppelen mislukt - het product is wel aangemaakt'), 'err');
      }
    }
    this.savedProductFamilyId.set(created.familyId ?? null);
    this.draft.set({
      ...created,
      websiteStatus: product.websiteStatus,
      orderAppStatus: product.orderAppStatus,
    });
    if (created.id !== null) this.rememberCreatedProduct(created.id);

    if (created.id !== null && !await this.flushPendingPhotos(photoManager, created.id, true)) {
      return null;
    }

    const publicationWasStaged = staged.websiteStatus !== product.websiteStatus
      || staged.orderAppStatus !== product.orderAppStatus;
    if (!publicationWasStaged || created.id === null) return this.draft();

    return this.catalog.updateProduct(created.id, {
      ...product,
      id: created.id,
      sku: created.sku,
      familyId: null,
      photos: this.draft().photos,
    });
  }

  private async updateWithPendingPhotos(
    product: Product,
    photoManager: PhotoManager | undefined,
  ): Promise<Product | null> {
    if (product.id === null) return null;
    if (!await this.flushPendingPhotos(photoManager, product.id, false)) return null;
    const desiredFamilyId = product.familyId ?? null;
    const familyChanged = desiredFamilyId !== this.savedProductFamilyId();
    const movesToFamily = familyChanged && desiredFamilyId !== null;
    /* The server moves the whole series to the category it gets here; null keeps the series where it is. */
    const keepsCategory = !familyChanged && desiredFamilyId !== null
      && product.categoryId === this.savedDraft()?.categoryId && this.family()?.categoryId !== null;
    const body = {
      ...product,
      categoryId: keepsCategory ? null : product.categoryId,
      /* Several suppliers: with rows the four purchase fields go as null (keep); the rows own them. */
      ...purchaseFieldsForPut(this.purchaseMode(), product),
      /* A non-null family move belongs in the same transaction as the product edits.
         Null on the ordinary PUT preserves the current family; unlink is explicit below. */
      familyId: movesToFamily ? desiredFamilyId : null,
    };
    let updated = await this.catalog.updateProduct(product.id, body);
    /* Taken out of the series in another window meanwhile: null then emptied the product's own category. */
    if (keepsCategory && updated.categoryId === null && product.categoryId !== null) {
      updated = await this.catalog.updateProduct(product.id, { ...body, categoryId: product.categoryId });
    }
    /* The next save of the series sends its category along, so the copy in this editor follows the answer. */
    const follow = (family: ProductFamily | null) =>
      family && family.id === updated.familyId && family.categoryId !== updated.categoryId
        ? { ...family, categoryId: updated.categoryId } : family;
    this.family.update(follow);
    this.savedFamily.update(follow);
    if (!familyChanged || desiredFamilyId !== null) return updated;
    return this.catalog.assignProductFamily(product.id, null);
  }

  private async flushPendingPhotos(
    photoManager: PhotoManager | undefined,
    productId: number,
    newlyCreated: boolean,
  ): Promise<boolean> {
    if (!photoManager?.pendingCount()) return true;
    const uploads = await photoManager.uploadPending(productId, true);
    if (!uploads.remaining) return true;

    this.ui.toast(
      newlyCreated
        ? `Product aangemaakt; ${uploads.remaining} foto('s) wachten op opnieuw proberen`
        : `${uploads.remaining} foto('s) wachten nog; je wijzigingen zijn niet verloren`,
      'err',
    );
    return false;
  }

  /**
   * Keep the assigned id on refresh without destroying the local photo queue: it goes with this history entry (the effect
   * in the constructor reads it) and the URL stays the router's. The address bar with the new id left the router on
   * /products/new, so a refused back, which comes forward to this entry again, was a navigation to another screen: the
   * leave question a second time, and Niet opslaan reopened the product instead of leaving. save() navigates when all went well.
   */
  private rememberCreatedProduct(productId: number): void {
    const [path, query = ''] = this.location.path(true).split('?');
    this.location.replaceState(path, query, { ...(this.location.getState() as object | null), createdProductId: productId });
  }

  remove(): void {
    if (this.photoUploading() || this.agreementBusy() || this.translationDirty() || this.translationSaving()) return;
    const product = this.draft();
    this.ui.confirm(
      {
        title: 'Product verwijderen',
        message: `<b>${escapeHtml(product.name)}</b> verwijderen? Producten die al op een order staan, kunnen niet worden verwijderd; zet die inactief.`,
        confirmLabel: 'Verwijderen', danger: true,
      },
      async () => {
        try {
          await this.catalog.deleteProduct(product.id!);
          this.deletedProductId = product.id!;
          this.ui.toast('Product verwijderd');
          await this.router.navigate(['/products']);
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
        }
      },
    );
  }

  private readonly editorElement = inject<ElementRef<HTMLElement>>(ElementRef);
  canSuspend(): boolean {
    return this.editorReady() && !this.workspaceDirty() && !this.toolbarBusy() && !this.channelPrices()?.dirty();
  }

  canDeactivate(): boolean | Promise<boolean> {
    if (this.openingCreatedProduct || this.draft().id === this.deletedProductId) return true;
    const channelPrices = this.channelPrices?.();
    if (channelPrices?.saving()) return false;
    if (channelPrices?.dirty()) return channelPrices.canDeactivate().then(allowed => allowed ? this.canDeactivate() : false);
    if (this.saving() || this.photoUploading() || this.translationSaving()
        || this.agreementBusy() || this.sharedFieldsBusy() || this.stockSaving() || this.takingCode()) return false;
    if (this.translationDirty() && !this.confirmDiscardTranslations()) return false;
    const pendingWork = () => this.dirty() || this.familyDirty() || this.agreementDirty()
      || (this.photoManager()?.pendingCount() ?? 0) > 0;
    if (!pendingWork()) return true;
    /* Discarding translations does not discard the rest of the editor. */
    return new Promise<boolean>((resolve) => {
      this.leaveQuestion.set(async (keep) => {
        this.leaveQuestion.set(null);
        if (keep === null) { resolve(false); return; }
        if (keep) {
          await this.save();
          resolve(!pendingWork());
          return;
        }
        resolve(true);
      });
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.dirty() && !this.familyDirty() && !this.agreementDirty()
        && !(this.photoManager()?.pendingCount() ?? 0)
        && !this.translationDirty() && !this.translationSaving() && !this.agreementBusy()
        && !this.saving() && !this.photoUploading() && !this.sharedFieldsBusy()
        && !this.stockSaving() && !this.takingCode()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  /** Familiar desktop shortcut; it calls the exact same save path as every visible action. */
  @HostListener('window:keydown', ['$event'])
  saveShortcut(event: KeyboardEvent): void {
    if (!this.editorElement.nativeElement.isConnected) return;
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    const productWorkChanged = this.dirty() || this.familyDirty() || this.agreementDirty()
      || (this.photoManager()?.pendingCount() ?? 0) > 0;
    if (productWorkChanged && !this.saveBusy() && !this.websiteStockOpen()) void this.save();
  }

  private confirmDiscardTranslations(): boolean {
    return window.confirm(
      'Je hebt vertalingen die nog niet zijn opgeslagen. Deze vertaalwijzigingen laten vervallen? Andere productwijzigingen worden daarna apart gecontroleerd.',
    );
  }
}


/** How the server lists a saved series without a public URL (ProductFamilyDto.publicationIssues). */
const MISSING_PUBLIC_URL_ISSUE = 'Publieke handle ontbreekt';

/** The server's own sentence of a refused request (409 or 422); null for anything else, a dropped connection included. */
function refusalReason(failure: unknown): string | null {
  const response = failure as { status?: number; error?: { message?: unknown } | string | null } | null;
  const body = response?.error;
  const message = body && typeof body === 'object' ? body.message : null;
  return (response?.status === 409 || response?.status === 422) && typeof message === 'string' && message.trim()
    ? message.trim()
    : null;
}


/** One missing text of this product, fillable per language. */
interface PublishFixItem {
  field: 'name' | 'color' | string;
  label: string;
  base: string;
  languages: LanguageCode[];
  values: Record<string, string>;
}

interface PublishFixPlan {
  family: string;
  items: PublishFixItem[];
  swatch: boolean;
  swatchHex: string;
  notes: string[];
}
