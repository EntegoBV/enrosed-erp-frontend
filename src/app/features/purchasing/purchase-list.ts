import { DuoCanvas } from '../../core/platform/duo-canvas';
import { Workspace } from '../../core/platform/workspace';
import { QuickAdd } from '../../shared/quick-add';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { TEMPORARY_DELETION_NOTICE } from '../../shared/deleted-item-notice';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, HostListener, ViewEncapsulation, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SourcingApi } from '../../core/api/sourcing-api';
import { ErpLists } from '../../core/api/erp-lists';
import { PurchaseOrderView, Supplier } from '../../core/api/models';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { PageHeader } from '../../shared/page-header';
import {
  CONTAINER_TYPES, DEFAULT_PURCHASE_CONTAINER_TYPE, PURCHASE_CONTAINER_TYPES, PurchaseContainerType, containerLabel,
} from '../../core/api/geo';
import { escapeHtml, Sheet, Ui } from '../../shared/ui';
import { Skeleton } from '../../shared/skeleton';
import {
  OrderRegister, OrderRegisterBar, OrderRegisterColumn, OrderRegisterFoot, OrderRegisterPreview, OrderRegisterStyles, OrderRegisterTools,
  REGISTER_DOCK_MIN_PX, REGISTER_ONE_ROW_MIN_PX, rowsFillPanel, walkRows, wholeParts, type RegisterFigure, type RegisterPreview, type RegisterView,
} from '../../shared/order-register';
import { Icon } from '../../shared/icon';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { LOAD_ERROR_FALLBACK, LoadError } from '../../shared/load-error';
import { keyContext } from '../../shared/key-context';
import { partyMark, type PartyMark } from '../../shared/party-mark';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { drawerUnderHeader, elementWidth } from '../../shared/workspace-layout';
import { containerPayables } from '../finance/payables';
import { containerName, containerNumberHint, containerTab } from './container-name';
import { PurchasePreviewCargo, PurchasePreviewPhotos, PurchasePreviewRoute } from './purchase-list-preview';
import {
  fillTone, groupSums, isPaymentReason, keepEuro, listPayments, matchesQuery, nextArrival, planningLine, sectionHint, shortSupplier, stageSections, statusLine,
  type ListPayment, type StageKey,
} from './purchase-list-model';
import { CbmPipe, DateNlPipe, EurPipe, NumPipe, formatEur } from '../../shared/pipes';
import { centUp } from '../../shared/money';
import { messageOf } from '../../core/api/errors';
import { SupplierAddress } from '../../shared/supplier-address';
import { Auth } from '../../core/api/auth';
import { Fx } from '../../core/api/fx';
import { purchaseFxDefaults, purchaseFxReference } from './purchase-price-context';
import {
  ROW_LONG_PRESS_MS, ROW_LONG_PRESS_SLOP_PX, RowSwipeSide, clampRowSwipeOffset, restingRowOffset,
  rowSwipeDecision,
} from '../../shared/row-actions';

/**
 * The list's area stylesheet (Inkoop redesign, 2026-10-17): styles/purchase-list.scss
 * stays global CSS with every rule under app-purchase-list, loaded with this
 * screen's lazy chunk instead of styles.scss (the initial bundle's 1 MB error
 * budget). Encapsulation None keeps the selectors as written; renders nothing.
 */
@Component({
  selector: 'app-purchase-list-styles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { hidden: '' },
  template: '',
  styleUrl: '../../../styles/purchase-list.scss',
})
export class PurchaseListStyles {}

/** A subtitle or caption while the list is not known yet: keeps the line's height and says nothing (no false '0'). */
const NOT_KNOWN_YET = '\u00a0';

const PURCHASE_STATUS_LABEL: Record<string, string> = {
  CONCEPT: 'Concept', BESTELD: 'Besteld', ONDERWEG: 'Onderweg', ONTVANGEN: 'Ontvangen',
};

/** The quick filters: everything, due now, on the water, or what waits on us. */
type QuickFilter = 'ALL' | 'DUE' | 'ONDERWEG' | 'ATTENTION';
type PurchaseRegisterFilters = { query: string; supplier: number | null; status: QuickFilter };

function purchaseRegisterFilters(value: unknown): PurchaseRegisterFilters | null {
  if (!value || typeof value !== 'object') return null;
  const filters = value as Partial<PurchaseRegisterFilters>;
  return {
    query: typeof filters.query === 'string' ? filters.query : '',
    supplier: Number.isSafeInteger(filters.supplier) ? filters.supplier as number : null,
    status: filters.status === 'DUE' || filters.status === 'ONDERWEG' || filters.status === 'ATTENTION' ? filters.status : 'ALL',
  };
}

@Component({
  selector: 'app-purchase-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.rg-two-rows]': 'twoRows()' },
  providers: [PurchasePreviewPhotos],
  imports: [QuickAdd, RouterLink, FormsModule, NgTemplateOutlet, PageHeader, Sheet, Skeleton, SupplierAddress, Icon, Segmented, ContextMenu, LoadError, PurchaseListStyles,
            OrderRegisterStyles, OrderRegisterBar, OrderRegisterColumn, OrderRegisterFoot, OrderRegisterTools, OrderRegisterPreview, EurPipe, NumPipe, CbmPipe, DateNlPipe, PurchasePreviewCargo, PurchasePreviewRoute],
  template: `
    <app-order-register-styles hidden /><app-purchase-list-styles />
    <app-page-header title="Inkoop" [large]="sideBySide() ? false : undefined"
                     [subtitle]="desktop.active() || sideBySide() ? '' : phoneCaption()" [host]="hostPage" (hostAction)="hostAction($event)">
      @if (desktop.active()) {
        <app-segmented class="pl-tabs" label="Werklijst of archief" semantics="tabs" [options]="tabOptions()"
                       [value]="archiveTab() ? 'archive' : 'active'" (changed)="showArchive($event === 'archive')" />
        <div class="wk-search pl-search">
          <app-icon name="search" [size]="16" />
          <input #searchField type="search" data-page-search [placeholder]="compactBar() ? 'Container of PO' : 'Zoek container, PO of leverancier'" aria-label="Inkooporders zoeken"
                 autocomplete="off" [value]="query()" (input)="query.set($any($event.target).value)" (keydown.escape)="escapeSearch($event)" />
          <kbd class="wk-kbd" aria-hidden="true">/</kbd>
          <button class="wk-search__clear" type="button" aria-label="Zoekopdracht wissen" (click)="query.set('')"><app-icon name="close" [size]="14" /></button>
        </div>
        @if (supplierChoices().length > 1 || supplierFilter() !== null) {
          <span class="wk-chip pl-select" [class.is-on]="supplierFilter() !== null" [attr.title]="supplierFilter() !== null ? supplierName(supplierFilter()!) : null">
            @if (supplierFilter() !== null) { @let mark = markOf(supplierFilter()!); <span class="pl-mark" aria-hidden="true" [style.background]="mark.color">{{ mark.initials }}</span> }
            <span class="pl-select__label">{{ supplierFilter() === null ? 'Leverancier' : shortSupplier(supplierName(supplierFilter()!)) }}</span><app-icon name="chevron-down" [size]="12" />
            <select class="pl-select__native" aria-label="Filter op leverancier" [ngModel]="supplierFilter()" (ngModelChange)="supplierFilter.set($event)">
              <option [ngValue]="null">Alle leveranciers</option>
              @for (supplier of supplierChoices(); track supplier.id) { <option [ngValue]="supplier.id">{{ supplier.name }}</option> }
            </select>
          </span>
        }
        <a class="wk-btn wk-btn--icon pl-track" routerLink="/purchasing/tracking" title="Track & trace" aria-label="Track &amp; trace"><app-icon name="globe" [size]="16" /></a>
        <button class="btn btn--primary btn--sm pl-new-btn" type="button" title="Nieuwe calculatie (N)" (click)="startNew()"><app-icon name="plus" [size]="16" /><span class="pl-new-btn__label">Nieuw</span></button>
      } @else if (sideBySide() && !hosted) {
        <ng-container *ngTemplateOutlet="phoneTabs" />
        <ng-container *ngTemplateOutlet="phoneActions" />
      }
    </app-page-header>

    <ng-template #phoneTabs>
      <app-segmented variant="ios" class="pl-tabs" label="Werklijst of archief" semantics="tabs" [options]="tabOptions()"
                     [value]="archiveTab() ? 'archive' : 'active'" (changed)="showArchive($event === 'archive')" />
    </ng-template>
    <ng-template #phoneActions>
      @if (sideBySide()) {
        <button #searchToggle type="button" class="pl-filter" [class.pl-filter--on]="searchOpen() || !!query()"
                aria-controls="pl-mobile-search" [attr.aria-expanded]="searchOpen()"
                [attr.aria-label]="searchOpen() ? 'Zoekveld sluiten' : 'Inkooporders zoeken' + (query() ? ', ' + query() : '')"
                (click)="searchOpen() ? closeSideSearch() : openSideSearch()">
          <app-icon name="search" [size]="20" />
        </button>
      }
      <button class="pl-filter" type="button" [class.pl-filter--on]="filterCount() > 0" aria-haspopup="dialog"
              [attr.aria-label]="filterCount() ? 'Filters, ' + filterCount() + ' aan' : 'Filters'" (click)="filtersOpen.set(true)">
        <app-icon name="filter" [size]="20" />
        @if (filterCount()) { <span class="pl-filter__badge" aria-hidden="true">{{ filterCount() }}</span> }
      </button>
      <a class="pl-filter" routerLink="/purchasing/tracking" aria-label="Track &amp; trace" title="Track & trace"><app-icon name="globe" [size]="20" /></a>
    </ng-template>

    @if (desktop.active()) {
      <div class="content rg" [class.rg--docked]="panelRow() && docked()">
        <div class="wk-card rg-card">
          <app-order-register-bar [views]="views()" [settings]="register.settings()" [saved]="register.saved() !== null"
                                  [panel]="panelOpen()" (panelChange)="showPanel($event)" (viewPicked)="pickView($event)" (settingsChange)="register.update($event)" (applySaved)="applyRegisterFilters()"
                                  (saveCurrent)="saveRegisterFilters()" (removeSaved)="register.save(null)" />
          @if (loadError(); as error) {
            <app-load-error [message]="error" [busy]="loading()" (retry)="reload()" />
          } @else if (loading()) {
            <app-skeleton kind="table" [rows]="8" role="status" aria-label="Inkooporders laden" />
          } @else if (!sections().length) {
            <ng-container *ngTemplateOutlet="emptyState" />
          } @else {
            <div class="wk-table rg-table" role="table" [attr.aria-label]="archiveTab() ? 'Archief' : 'Inkooporders'">
              <div class="wk-thead" role="row">
                <span class="wk-th" registerColumn="name" [register]="register">Container</span>
                <span class="wk-th rg-away" role="columnheader">Lading</span>
                <span class="wk-th" registerColumn="planning" [register]="register">Planning</span>
                <span class="wk-th" registerColumn="due" [register]="register">Betaling</span>
                <span class="wk-th wk-th--num" registerColumn="amount" [register]="register" title="Totaal geland">Geland</span>
                <span class="wk-th" role="columnheader"><span class="sr-only">Acties</span></span>
              </div>
              @for (section of sections(); track section.key) {
                @let shut = isFolded(section.key);
                <!-- The whole head folds and unfolds; the button is its keyboard way in (its click bubbles here). -->
                @if (register.settings().grouped) {
                  <div class="rg-group" role="row" [class.rg-group--fold]="canFold()" (click)="canFold() && toggleFold(section.key)">
                    <span class="rg-group__label" role="rowheader">
                      @if (canFold()) {
                        <button class="rg-group__fold" type="button" [attr.aria-expanded]="!shut"
                                [attr.aria-label]="(shut ? 'Toon ' : 'Verberg ') + section.label"><app-icon name="chevron-down" [size]="14" /></button>
                      }
                      <b>{{ section.label }}</b>
                      <span class="rg-group__count">{{ section.rows.length }}</span>
                      @if (section.hint && (shut || section.hintWarn)) { <span class="rg-group__hint" [class.rg-warn]="section.hintWarn">{{ section.hint }}</span> }
                    </span>
                    @if (section.nowEur > 0) { <span class="rg-group__due rg-warn" role="cell">{{ section.nowEur | eur: 0 }} nu</span> }
                    @if (section.totalEur > 0) { <span class="rg-group__total" role="cell">{{ section.totalEur | eur: 0 }}</span> }
                  </div>
                }
                @if (!shut) {
                  @for (row of section.rows; track row.order.id) {
                    @let pay = paymentOf(row);
                    @let mark = markOf(row.order.supplierId);
                    @let totals = row.costing.totals;
                    @let fill = fillOf(row);
                    <div class="swipe pl-swipe rg-line" role="none"
                         [animate.leave]="leavingId() === row.order.id ? 'mo-leave' : ''"
                         [class.swipe--open]="rowOpenSide(row.order.id) === 'end'"
                         [class.swipe--open-start]="rowOpenSide(row.order.id) === 'start'"
                         [class.swipe--dragging]="draggingOrderId() === row.order.id"
                         [style.--swipe-offset]="draggingOrderId() === row.order.id ? swipeOffset() + 'px' : null"
                         (pointerdown)="notePointer($event)">
                      <button class="swipe__archive" type="button" (click)="toggleArchive(row)"
                              [disabled]="confirming() || archivingOrderId() !== null"
                              [attr.aria-label]="(row.order.archivedAt ? 'Terugzetten uit archief: ' : 'Archiveren: ') + containerName(row.order)">
                        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                          <path d="M3 6h18v4H3z" /><path d="M5 10v9h14v-9" /><path d="M10 14h4" />
                        </svg>
                        <span>{{ row.order.archivedAt ? 'Terug' : 'Archief' }}</span>
                      </button>
                      <a class="wk-tr wk-tr--link swipe__row rg-row" role="row" [routerLink]="['/purchasing', row.order.id]" [attr.data-turn-anchor]="'/purchasing/' + row.order.id"
                         [attr.data-register-row]="row.order.id" [attr.data-tab-name]="containerTab(row.order)" [attr.aria-selected]="panelRow() ? panelRow() === row : null" [attr.title]="rowTip(row)"
                         (pointerdown)="startSwipe($event, row)"
                         (pointermove)="moveSwipe($event, row)"
                         (pointerup)="finishSwipe($event, row)"
                         (pointercancel)="cancelSwipe($event)"
                         (wheel)="wheelSwipe($event, row)"
                         (contextmenu)="openRowMenu($event, row)"
                         (dragstart)="$event.preventDefault()"
                         (keydown.space)="$event.preventDefault(); togglePreview(row)"
                         (click)="blockWhenSwiped($event)"
                         (keydown)="rowKey($event, row)">
                        <span class="rg-who" role="cell">
                          <span class="rg-mark" aria-hidden="true" [style.--mark]="mark.color">{{ mark.initials }}</span>
                          <span class="rg-who__text">
                            <b class="rg-name">{{ containerName(row.order) }}</b>
                            <!-- The PO number where there is room for it, and always when two containers here have the same name. -->
                            @let po = poHint(row);
                            @let twin = !!po && twins().has(containerName(row.order));
                            <span class="rg-sub rg-parts">@if (twin) { <span class="rg-narrow">{{ po }}</span> }<span>@if (twin) { <span class="rg-narrow">· </span> }{{ shortSupplier(supplierName(row.order.supplierId)) }}</span>
                              @if (row.order.partnerCustomerId != null) { <span class="pl-tag">Partner</span> }
                              @if (po) { <span class="rg-wide">· {{ po }}</span> }</span>
                            <span class="rg-sub rg-small">{{ shortContainer(row.order.containerType) }} · @if (!totals.cartons) { nog leeg } @else if (fill) { <span class="rg-fill__pct" [class]="'rg-fill--' + fill.tone">{{ fill.pct | num: 0 }} %</span> } @else { {{ totals.cbm | cbm }} }</span>
                          </span>
                        </span>
                        <span class="rg-cell rg-away" role="cell">
                          @if (totals.cartons) {
                            <span class="rg-fill" [class]="fill ? 'rg-fill--' + fill.tone : ''">{{ shortContainer(row.order.containerType) }}
                              @if (fill) { <span class="rg-meter rg-wide" aria-hidden="true"><i [style.width.%]="fill.pct > 100 ? 100 : fill.pct"></i></span><span class="rg-fill__pct">{{ fill.pct | num: 0 }} %</span> }
                            </span>
                            <span class="rg-sub"><span class="rg-wide">{{ totals.cartons | num }} dozen · </span>{{ totals.cbm | cbm }}</span>
                          } @else {
                            <span class="rg-main rg-quiet">{{ shortContainer(row.order.containerType) }}</span>
                            <span class="rg-sub">nog leeg</span>
                          }
                        </span>
                        <span class="rg-cell" role="cell">
                          <span class="rg-main" [class.rg-quiet]="row.order.status === 'CONCEPT'">{{ planningOf(row) }}</span>
                          @if (rowTask(row); as task) { <span class="rg-sub rg-warn">{{ task }}</span> }
                        </span>
                        <span class="rg-cell" role="cell">
                          @switch (pay?.state) {
                            @case ('due') { <span class="rg-main rg-warn">{{ pay!.nowEur | eur: 0 }} nu</span>@if (pay!.laterEur > 0) { <span class="rg-sub">{{ pay!.laterEur | eur: 0 }} later</span> } }
                            @case ('later') { <span class="rg-main rg-quiet">{{ pay!.laterEur | eur: 0 }} later</span> }
                            @case ('paid') { <span class="rg-main rg-ok">betaald</span> }
                            @default { <span class="rg-main rg-quiet" aria-label="Nog geen betaling">—</span> }
                          }
                        </span>
                        <span class="rg-cell rg-total" role="cell">@if (totals.totalEur) { {{ totals.totalEur | eur: 0 }} } @else { <span class="rg-quiet">—</span> }</span>
                        <span role="cell"></span>
                      </a>
                      <span class="rg-acts">
                        <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon rg-look" type="button" aria-label="In het zijpaneel tonen" title="Zijpaneel (spatie)"
                                (click)="togglePreview(row)"><app-icon name="eye" [size]="16" /></button>
                        <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon" type="button" aria-haspopup="menu" [attr.aria-expanded]="rowMenu()?.row === row"
                                [attr.aria-label]="'Acties voor ' + containerName(row.order)" title="Acties (rechtermuisknop)" (click)="openRowMenu($event, row)"><app-icon name="more" [size]="16" /></button>
                      </span>
                      @if (row.order.status !== 'ONTVANGEN') {
                        <button class="swipe__delete" type="button" (click)="remove(row.order.id, row.order.number)"
                                [disabled]="confirming() || deletingOrderId() === row.order.id"
                                [attr.aria-busy]="deletingOrderId() === row.order.id"
                                [attr.aria-label]="'Inkooporder ' + containerName(row.order) + ' verwijderen'"
                                title="Inkooporder verwijderen">
                          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                               stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
                               aria-hidden="true" focusable="false">
                            <path d="M4 7h16" /><path d="M9 7V5h6v2" />
                            <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
                          </svg>
                        </button>
                      }
                    </div>
                  }
                }
              }
            </div>
            <app-order-register-foot [count]="footCount()" [narrowed]="!!filterCount() || !!query().trim()" [figures]="footFigures()" (cleared)="clearFilters(); query.set('')" />
          }
        </div>
        @if (panelRow(); as row) {
          @if (docked()) {
            <aside class="rg-side po-inspect" aria-label="Inkoopdossier"><ng-container *ngTemplateOutlet="dossier; context: { $implicit: row }" /></aside>
          } @else {
            <aside #drawer class="rg-side rg-side--drawer po-inspect" aria-label="Inkoopdossier"><ng-container *ngTemplateOutlet="dossier; context: { $implicit: row }" /></aside>
          }
        }
      </div>
    } @else {
      <div class="content pl pl--phone">
        @if (!sideBySide()) {
          <ng-container *ngTemplateOutlet="phoneTabs" />
        } @else if (hosted) {
          <!-- Native chrome hides the entire web header. Keep the same tools inside the first pane. -->
          <div class="pl-native-toolbar"><ng-container *ngTemplateOutlet="phoneTabs" /><ng-container *ngTemplateOutlet="phoneActions" /></div>
        }
        <div class="ios-search pl-isearch" id="pl-mobile-search" [class.pl-isearch--closed]="sideBySide() && !searchOpen()">
          <div class="ios-search__field">
            <app-icon name="search" [size]="17" />
            <input #phoneSearch type="search" data-page-search placeholder="Zoek container of PO" aria-label="Inkooporders zoeken"
                   (focus)="searchOpen.set(true)" (blur)="!sideBySide() && searchOpen.set(false)"
                   (keydown.escape)="closeSideSearch($event)" (keydown.enter)="closeSideSearch($event)"
                   autocomplete="off" enterkeyhint="search" [value]="query()" (input)="query.set($any($event.target).value)" />
            @if (query()) {
              <button class="ios-search__clear" type="button" aria-label="Zoekopdracht wissen" (click)="query.set(''); sideBySide() && phoneSearch.focus()"><app-icon name="close" [size]="16" /></button>
            }
          </div>
          @if (sideBySide()) {
            <button type="button" class="ios-search__cancel" (click)="closeSideSearch()">Klaar</button>
          } @else {
            <ng-container *ngTemplateOutlet="phoneActions" />
          }
        </div>
        @if (ready() && !sideBySide()) {
          @let tile = quick();
          @if (tile.nowEur > 0 || tile.attention > 0 || statusFilter() === 'DUE' || statusFilter() === 'ATTENTION') {
            <div class="pl-quick" role="group" aria-label="Snelfilters">
              @if (tile.nowEur > 0 || statusFilter() === 'DUE') {
                <button class="pl-qchip pl-qchip--warn" type="button" [attr.aria-pressed]="statusFilter() === 'DUE'" (click)="toggleQuick('DUE')">{{ tile.nowEur | eur: 0 }} nu te betalen <span aria-hidden="true">›</span></button>
              }
              @if (tile.attention > 0 || statusFilter() === 'ATTENTION') {
                <button class="pl-qchip" type="button" [attr.aria-pressed]="statusFilter() === 'ATTENTION'" (click)="toggleQuick('ATTENTION')">Actie vereist <b>{{ tile.attention }}</b></button>
              }
            </div>
          }
        }

        @if (sideOrder(); as row) {
          <aside class="register-side po-inspect" aria-label="Inkoopdossier"><ng-container *ngTemplateOutlet="dossier; context: { $implicit: row }" /></aside>
        }
        <ng-container *ngTemplateOutlet="registerTools" />

        @if (loadError(); as error) {
          <app-load-error [message]="error" [busy]="loading()" (retry)="reload()" />
        } @else if (loading()) {
          <div class="pl-loading" role="status" aria-label="Inkooporders laden"><app-skeleton kind="group" [rows]="5" /></div>
        } @else if (!sections().length) {
          <ng-container *ngTemplateOutlet="emptyState" />
        } @else {
          @let all = sections();
          <div class="po-results">
          <div class="pl-lead"><ng-container *ngTemplateOutlet="phoneSection; context: { $implicit: all[0] }" /></div>
          @if (all.length > 1) {
            <div class="pl-rest">
              @for (section of all.slice(1); track section.key) { <ng-container *ngTemplateOutlet="phoneSection; context: { $implicit: section }" /> }
            </div>
          }
          </div>
        }
      </div>
    }

    <!-- The order beside the list: the Duo's right page and the desk's side panel. -->
    <ng-template #dossier let-row>
      @let detail = sideDetails()!;
      @let totals = row.costing.totals;
      @let order = row.order;
      <header>
        <div>
          <h2>{{ detail.title }}</h2><span>{{ statusLabel(order.status) }}</span>
          @if (desktop.active()) { <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon po-close" type="button" aria-label="Zijpaneel sluiten" title="Sluiten (Esc)" (click)="closePanel()"><app-icon name="close" [size]="15" /></button> }
        </div>
        <p>@if (poHint(row); as po) { {{ po }} · }{{ supplierName(order.supplierId) }} · {{ order.orderDate | dateNl }}@if (order.partnerCustomerId != null) { <span class="pl-tag">Partner</span> }</p>
        <nav aria-label="In dit dossier">
          @for (view of dossierViews; track view.key) {
            <button type="button" [attr.aria-pressed]="dossierTab() === view.key" (click)="dossierTab.set(view.key); resetDossier()">{{ view.name }}</button>
          }
        </nav>
      </header>
      <div class="po-inspect__body" #dossierScroll tabindex="0" role="region" aria-label="Dossiergegevens">
        @switch (dossierTab()) {
          @case ('producten') {
            <div class="po-stat"><b>{{ totals.pieces | num }} stuks</b><span>{{ totals.cartons | num }} dozen · {{ totals.cbm | cbm }}</span></div>
            @if (row.costing.lines.length) {
              <app-purchase-preview-cargo [supplierId]="order.supplierId" [lines]="row.costing.lines" />
            } @else { <p>Nog geen producten toegevoegd.</p> }
          }
          @case ('betalingen') {
            <div class="po-stat"><b>{{ totals.totalEur | eur }}</b><span>Totaal geland</span></div>
            @if (paymentOf(row); as pay) {
              <div class="po-item">Nu te betalen<b>{{ pay.nowEur | eur }}</b></div>
              <div class="po-item">Later<b>{{ pay.laterEur | eur }}</b></div>
            }
            @for (message of row.attention; track $index) { <p class="po-attention">{{ message }}</p> }
            <a class="po-item" [routerLink]="['/purchasing', order.id]" [queryParams]="{tab:'kosten'}">Kosten bekijken <app-icon name="chevron-right" [size]="16"/></a>
          }
          @default {
            @if (desktop.active()) { @for (message of row.attention; track $index) { <p class="po-attention">{{ keepEuro(message) }}</p> } }
            @for (fact of detail.facts; track fact.label) {
              @if (fact.label === 'Planning') {
                <app-purchase-preview-route [row]="row" [planning]="fact.value" />
              } @else {
                <div class="po-item"><span>{{ fact.label }}</span><b>{{ fact.value }}</b></div>
              }
            }
            <a class="po-item" [routerLink]="['/purchasing', order.id]" [queryParams]="{tab:'dossier'}">Dossier en documenten <app-icon name="chevron-right" [size]="16" /></a>
          }
        }
      </div>
      <footer>
        <a class="btn" [routerLink]="['/purchasing', order.id]" [queryParams]="{tab: dossierTab()}">Openen</a>
        <a class="btn btn--primary" [routerLink]="['/purchasing', order.id, 'edit']" [queryParams]="{tab: dossierTab()}">Bewerken</a>
      </footer>
    </ng-template>

    <!-- One phone section (Inkoop); the lead section and the rest are placed apart on the open Duo held sideways. -->
    <ng-template #phoneSection let-section>
            @let shut = isFolded(section.key);
            <!-- A section is one card: its head (name, count, what it holds) folds and unfolds it; folded, the card is that head. -->
            <section class="pl-section pl-acc" [class.pl-acc--shut]="shut" [attr.aria-label]="section.label">
              <div class="ios-group pl-acc__card">
                @if (register.settings().grouped) {
                  @if (canFold()) {
                  <button class="pl-acc__head" type="button" [attr.aria-expanded]="!shut" (click)="toggleFold(section.key)">
                    <ng-container *ngTemplateOutlet="accHead; context: { $implicit: section }" />
                    <app-icon class="pl-acc__chev" name="chevron-down" [size]="16" />
                  </button>
                } @else {
                  <div class="pl-acc__head pl-acc__head--static"><ng-container *ngTemplateOutlet="accHead; context: { $implicit: section }" /></div>
                }
  }
                @if (!shut) {
                @for (row of section.rows; track row.order.id) {
                  @let pay = paymentOf(row);
                  @let mark = markOf(row.order.supplierId);
                  <div class="swipe pl-swipe" role="none"
                       [animate.leave]="leavingId() === row.order.id ? 'mo-leave' : ''"
                       [class.swipe--open]="rowOpenSide(row.order.id) === 'end'"
                       [class.swipe--open-start]="rowOpenSide(row.order.id) === 'start'"
                       [class.swipe--dragging]="draggingOrderId() === row.order.id"
                       [style.--swipe-offset]="draggingOrderId() === row.order.id ? swipeOffset() + 'px' : null">
                    <button class="swipe__archive" type="button" (click)="toggleArchive(row)"
                            [disabled]="confirming() || archivingOrderId() !== null"
                            [attr.aria-label]="(row.order.archivedAt ? 'Terugzetten uit archief: ' : 'Archiveren: ') + containerName(row.order)">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M3 6h18v4H3z" /><path d="M5 10v9h14v-9" /><path d="M10 14h4" />
                      </svg>
                      <span>{{ row.order.archivedAt ? 'Terug' : 'Archief' }}</span>
                    </button>
                    <a class="ios-cell swipe__row pl-prow" [routerLink]="sideBySide() ? null : ['/purchasing', row.order.id]" [attr.data-turn-anchor]="'/purchasing/' + row.order.id"
                       [class.register-selected]="sideBySide() && sideDetails()?.route?.[1] === row.order.id"
                       [attr.aria-pressed]="sideBySide() ? sideDetails()?.route?.[1] === row.order.id : null"
                       [attr.tabindex]="sideBySide() ? 0 : null" [attr.role]="sideBySide() ? 'button' : null"
                       (keydown.enter)="sideBySide() && pickRow($event, row)" (keydown.space)="sideBySide() && pickRow($event, row)"
                       (pointerdown)="startSwipe($event, row)"
                       (pointermove)="moveSwipe($event, row)"
                       (pointerup)="finishSwipe($event, row)"
                       (pointercancel)="cancelSwipe($event)"
                       (wheel)="wheelSwipe($event, row)"
                       (contextmenu)="openRowMenu($event, row)"
                       (dragstart)="$event.preventDefault()"
                       (click)="pickRow($event, row)">
                      <span class="ios-cell__body">
                        <span class="pl-ptitle">{{ containerName(row.order) }}</span>
                        <span class="pl-psub pl-pwho"><span class="pl-mark" aria-hidden="true" [style.background]="mark.color">{{ mark.initials }}</span><span class="pl-pwho__name">{{ shortSupplier(supplierName(row.order.supplierId)) }}</span><span class="pl-pwho__facts">&nbsp;· {{ phoneContainer(row.order.containerType) }}@if (fillOf(row); as fill) { · <span [class]="'pl-fill--' + fill.tone">{{ fill.pct | num: 0 }} %</span> }</span>@if (row.order.partnerCustomerId != null) { <span class="pl-tag">Partner</span> }</span>
                        @if (row.attention?.length) {
                          <span class="pl-pattn"><b>{{ row.attention!.length }}</b><span>{{ sideBySide() ? keepEuro(row.attention![0]) : keepEuro(row.attention!.join(' · ')) }}</span></span>
                        }
                      </span>
                      <span class="ios-cell__trail pl-ptrail">
                        <span class="pl-ptotal">{{ row.costing.totals.totalEur | eur: 0 }}</span>
                        @if (pay?.state === 'due') { <span class="pl-pline pl-warn">{{ pay!.nowEur | eur: 0 }} nu</span> }
                        @else { <span class="pl-pline">{{ planningOf(row) }}</span> }
                      </span>
                    </a>
                    @if (row.order.status !== 'ONTVANGEN') {
                      <button class="swipe__delete" type="button" (click)="remove(row.order.id, row.order.number)"
                              [disabled]="confirming() || deletingOrderId() === row.order.id"
                              [attr.aria-busy]="deletingOrderId() === row.order.id"
                              [attr.aria-label]="'Inkooporder ' + containerName(row.order) + ' verwijderen'"
                              title="Inkooporder verwijderen">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
                             aria-hidden="true" focusable="false">
                          <path d="M4 7h16" /><path d="M9 7V5h6v2" />
                          <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
                        </svg>
                      </button>
                    }
                  </div>
                }
                }
              </div>
            </section>
    </ng-template>
    <ng-template #accHead let-section>
      <span class="pl-acc__label">{{ section.label }}</span>
      <span class="pl-acc__count">{{ section.rows.length }}</span>
      @if (section.nowEur > 0) { <span class="pl-acc__meta pl-warn">{{ section.nowEur | eur: 0 }} nu</span> }
      @else if (section.hint) { <span class="pl-acc__meta" [class.pl-warn]="section.hintWarn">{{ section.hint }}</span> }
    </ng-template>
    <ng-template #emptyState>
      @if (query().trim()) {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets gevonden voor “{{ query().trim() }}”</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Zoek op herkenbare naam, PO-nummer, leverancier of product.</p>
          <button [class]="desktop.active() ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="query.set('')">Zoekopdracht wissen</button>
        </div>
      } @else if (filterCount()) {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets met deze filters</h2>
          <button [class]="desktop.active() ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="clearFilters()">Alle tonen</button>
        </div>
      } @else if (archiveTab()) {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets in het archief</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Gearchiveerde containers blijven hier zoals ze waren.</p>
        </div>
      } @else {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Nog geen inkooporders</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Maak een calculatie voor een container; bestellen doe je later.</p>
          <button [class]="desktop.active() ? 'wk-btn wk-btn--primary' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="startNew()">Nieuwe calculatie</button>
        </div>
      }
    </ng-template>

    <app-quick-add place="purchasing" (create)="startNew()" />

    <ng-template #registerTools>
      <app-order-register-tools [count]="resultCaption()"
                                [settings]="register.settings()" [saved]="register.saved() !== null"
                                (settingsChange)="register.update($event)" (applySaved)="applyRegisterFilters()"
                                (saveCurrent)="saveRegisterFilters()" (removeSaved)="register.save(null)" />
    </ng-template>

    @if (preview(); as details) {
      <app-order-register-preview [data]="details" [phone]="!desktop.active()" (closed)="preview.set(null)" />
    }

    @if (rowMenu(); as menu) {
      <app-context-menu class="pl-menu" [title]="containerName(menu.row.order)" [items]="rowMenuItems(menu.row)" [anchor]="menu.anchor"
                        variant="ios" cancelLabel="Annuleren" (pick)="pickRowMenu($event, menu.row)" (closed)="rowMenu.set(null)" />
    }

    <!-- The phone's Filters: the quick filters of the desk tiles and the supplier, each as a list with a tick. -->
    @if (filtersOpen()) {
      <app-sheet variant="ios" title="Filters" (closed)="filtersOpen.set(false)">
        <div body class="pl-fsheet">
          @if (ready()) { <p class="pl-fcount" aria-live="polite"><strong>{{ filtered().length }}</strong> van {{ pile().length }}</p> }
          <section class="ios-section">
            <div class="ios-section__head"><h2>Tonen</h2></div>
            <div class="ios-group" role="radiogroup" aria-label="Tonen">
              @for (option of quickOptions(); track option.key) {
                <button class="ios-cell" type="button" role="radio" [attr.aria-checked]="statusFilter() === option.key"
                        (click)="sideBySide() ? toggleQuick(option.key) : statusFilter.set(option.key)">
                  <span class="ios-cell__body"><span class="ios-cell__title">{{ option.label }}</span></span>
                  @if (ready()) { <span class="ios-cell__value" [class.pl-warn]="option.key === 'DUE' && option.warn">{{ option.value }}</span> }
                  @if (statusFilter() === option.key) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                </button>
              }
            </div>
          </section>
          @if (supplierChoices().length > 1 || supplierFilter() !== null) {
            <section class="ios-section">
              <div class="ios-section__head"><h2>Leverancier</h2></div>
              <div class="ios-group" role="radiogroup" aria-label="Leverancier">
                <button class="ios-cell" type="button" role="radio" [attr.aria-checked]="supplierFilter() === null" (click)="supplierFilter.set(null)">
                  <span class="ios-cell__body"><span class="ios-cell__title">Alle leveranciers</span></span>
                  @if (supplierFilter() === null) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                </button>
                @for (supplier of supplierChoices(); track supplier.id) {
                  @let mark = markOf(supplier.id);
                  <button class="ios-cell pl-fsupplier" type="button" role="radio" [attr.aria-checked]="supplierFilter() === supplier.id" (click)="supplierFilter.set(supplier.id)">
                    <span class="pl-mark pl-mark--lg" aria-hidden="true" [style.background]="mark.color">{{ mark.initials }}</span>
                    <span class="ios-cell__body"><span class="ios-cell__title">{{ supplier.name }}</span></span>
                    @if (supplierFilter() === supplier.id) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                  </button>
                }
              </div>
            </section>
          }
        </div>
        <div foot style="display:contents">
          @if (filterCount()) { <button class="btn" type="button" (click)="clearFilters()">Filters wissen</button> }
          <span class="spacer"></span>
          <button class="btn btn--primary" type="button" (click)="filtersOpen.set(false)">Klaar</button>
        </div>
      </app-sheet>
    }

    @if (picking()) {
      <app-sheet title="Nieuwe inkoopcalculatie" variant="ios" (closed)="picking.set(false)">
        <div body class="pl-new">
          <div class="field">
            <label for="po-supplier">Leverancier</label>
            <select class="select" id="po-supplier" [ngModel]="chosen()"
                    (ngModelChange)="chosen.set(+$event)">
              @for (supplier of suppliers(); track supplier.id) {
                <option [ngValue]="supplier.id">{{ supplier.name }} ({{ supplier.currency }})</option>
              }
            </select>
          </div>
          @if (chosenSupplier(); as supplier) {
            <div class="chosen-supplier" aria-label="Gekozen leverancier">
              <span class="chosen-supplier__mark" aria-hidden="true">
                {{ supplier.name.charAt(0) || '?' }}
              </span>
              <span class="chosen-supplier__copy">
                <strong>{{ supplier.name }}</strong>
                <app-supplier-address [supplier]="supplier" [inline]="true" />
                <small>
                  {{ supplier.incoterm || 'Geen incoterm' }}
                  @if (supplier.portOfLoading) { · {{ supplier.portOfLoading }} }
                </small>
              </span>
            </div>
          }
          <fieldset class="container-choice">
            <legend>Container</legend>
            <div class="container-choice__grid" aria-label="Containertype kiezen">
              @for (type of purchaseContainerTypes; track type.value) {
                <button class="container-choice__option" type="button"
                        [class.container-choice__option--on]="chosenContainerType() === type.value"
                        [attr.aria-pressed]="chosenContainerType() === type.value"
                        (click)="chosenContainerType.set(type.value)">
                  <span>{{ type.shortLabel }}</span>
                  <strong>{{ type.capacityCbm }} m³</strong>
                  <small>{{ type.note }}</small>
                </button>
              }
            </div>
            <p>Deze laadruimte stuurt de vulgraad, vrije ruimte en eventuele overloop.</p>
          </fieldset>
          <div class="field-row">
            <div class="field"><label for="po-cny">Koers RMB → USD</label>
              <input class="input num right" id="po-cny" type="number" step="0.0001"
                     [ngModel]="cnyToUsd()" (ngModelChange)="setCnyToUsd($event)" />
              @if (automaticRates(); as automatic) {
                <span class="hint">
                  Automatisch · ECB {{ marketReference()!.cnyToUsd | num: 4 }} +
                  {{ automatic.marginPct | num: 0 }}% marge = {{ automatic.cnyToUsd | num: 4 }} ·
                  {{ automatic.asOf | dateNl }}
                </span>
              } @else if (fx.failed()) {
                <span class="hint hint--warn">Actuele koers niet beschikbaar · vul handmatig in</span>
              } @else {
                <span class="hint">Actuele veilige inkoopkoers laden…</span>
              }
            </div>
            <div class="field"><label for="po-usd">Koers USD → EUR</label>
              <input class="input num right" id="po-usd" type="number" step="0.0001"
                     [ngModel]="usdToEur()" (ngModelChange)="setUsdToEur($event)" />
              @if (automaticRates(); as automatic) {
                <span class="hint">
                  Automatisch · ECB {{ marketReference()!.usdToEur | num: 4 }} +
                  {{ automatic.marginPct | num: 0 }}% marge = {{ automatic.usdToEur | num: 4 }} ·
                  {{ automatic.asOf | dateNl }}
                </span>
              } @else if (fx.failed()) {
                <span class="hint hint--warn">Actuele koers niet beschikbaar · vul handmatig in</span>
              } @else {
                <span class="hint">Actuele veilige inkoopkoers laden…</span>
              }
            </div>
          </div>
          <p class="small muted">
            De koersen worden op de order vastgeklikt, zodat een oude calculatie niet verandert
            als de koers beweegt.
          </p>
          <p class="po-creator-note">
            <span aria-hidden="true">●</span>
            Aangemeld als <b>{{ auth.username() || 'onbekend' }}</b> · wordt als maker opgeslagen
          </p>
        </div>
        <div foot style="display:contents">
          <button class="btn" type="button" (click)="picking.set(false)">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="!ratesReady() || creating()" (click)="create()">{{ creating() ? 'Bezig…' : 'Aanmaken' }}</button>
        </div>
      </app-sheet>
    }
  `,
  styles: [`
    .swipe--dragging { user-select: none; }
    .swipe--dragging .swipe__row { transform: translateX(var(--swipe-offset, 0px)); transition: none; }
    .swipe__row { touch-action: pan-y; }
    .chosen-supplier{display:grid;grid-template-columns:36px minmax(0,1fr);gap:9px;margin:0 0 14px;padding:10px;border:1px solid var(--line);border-radius:13px;background:var(--surface-2)}
    .chosen-supplier__mark{display:grid;width:36px;height:36px;place-items:center;border-radius:10px;background:var(--rose-soft);color:var(--rose-dark);font-weight:760;text-transform:uppercase}
    .chosen-supplier__copy{display:flex;min-width:0;flex-direction:column}.chosen-supplier__copy strong{overflow:hidden;font-size:12px;text-overflow:ellipsis;white-space:nowrap}.chosen-supplier__copy small{color:var(--muted);font-size:9.5px}
    .container-choice{min-width:0;margin:0 0 15px;padding:0;border:0}.container-choice legend{margin-bottom:7px;color:var(--ink-2);font-size:12px;font-weight:700}.container-choice__grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.container-choice__option{display:grid;min-width:0;gap:2px;padding:10px 8px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink-2);font:inherit;text-align:left;cursor:pointer}.container-choice__option span{font-size:12px;font-weight:760}.container-choice__option strong{font-size:15px}.container-choice__option small{overflow:hidden;color:var(--muted);font-size:9.5px;text-overflow:ellipsis;white-space:nowrap}.container-choice__option--on{border-color:var(--rose);background:var(--rose-soft);box-shadow:0 0 0 1px color-mix(in srgb,var(--rose) 12%,transparent);color:var(--rose-dark)}.container-choice__option--on small{color:var(--rose-dark)}.container-choice>p{margin:6px 1px 0;color:var(--muted);font-size:10.5px}
    .po-creator-note{display:flex;align-items:center;gap:6px;margin-top:10px;color:var(--muted);font-size:11.5px}.po-creator-note span{color:var(--ok);font-size:7px}.po-creator-note b{color:var(--ink-2)}
  `],
})
export class PurchaseList {
  readonly register = new OrderRegister('enrosed.studio.purchase', purchaseRegisterFilters);
  readonly preview = signal<RegisterPreview | null>(null);

  saveRegisterFilters(): void {
    this.register.save({ query: this.query(), supplier: this.supplierFilter(), status: this.statusFilter() });
    this.ui.toast('Filters bewaard');
  }

  applyRegisterFilters(): void {
    const saved = this.register.saved();
    if (!saved) return;
    this.query.set(saved.query);
    this.supplierFilter.set(saved.supplier);
    this.statusFilter.set(saved.status);
  }

  private readonly canvas = inject(DuoCanvas);
  private readonly workspace = inject(Workspace);
  private readonly selectedOrderId = signal<number | null>(null);
  readonly sideBySide = computed(() => this.canvas.pose() === 'side');
  readonly dossierViews = [
    { key: 'overzicht', name: 'Overzicht' }, { key: 'producten', name: 'Lading' }, { key: 'betalingen', name: 'Betaling' },
  ] as const;
  readonly dossierTab = signal<(typeof this.dossierViews)[number]['key']>('overzicht');
  private readonly dossierScroll = viewChild<ElementRef<HTMLElement>>('dossierScroll');
  resetDossier(): void { this.dossierScroll()?.nativeElement.scrollTo(0, 0); }
  readonly sideOrder = computed(() => {
    if (!this.sideBySide() && !this.panelOpen()) return null;
    const visible = this.sections().flatMap(section => section.rows);
    return visible.find(item => item.order.id === this.selectedOrderId())
      ?? this.sections().find(section => !this.isFolded(section.key))?.rows[0] ?? visible[0] ?? null;
  });
  readonly sideDetails = computed(() => {
    const row = this.sideOrder();
    return row ? this.orderDetails(row) : null;
  });

  pickRow(event: Event, row: PurchaseOrderView): void {
    this.blockWhenSwiped(event);
    if (event.defaultPrevented || !this.sideBySide()) return;
    event.preventDefault();
    this.selectedOrderId.set(row.order.id);
    this.resetDossier();
  }

  /** The desk shows a row in the side panel, the phone in a sheet. */
  showPreview(row: PurchaseOrderView): void {
    if (!this.desktop.active()) { this.preview.set(this.orderDetails(row)); return; }
    this.selectOrder(row.order.id);
    this.showPanel(true);
  }
  /** The space bar and the eye: once more closes it. */
  togglePreview(row: PurchaseOrderView): void {
    if (this.panelRow() === row) this.closePanel();
    else this.showPreview(row);
  }

  private selectOrder(id: number): void {
    this.openRow.set(null);
    if (this.selectedOrderId() === id) return;
    this.selectedOrderId.set(id);
    this.resetDossier();
  }

  /* ---- the desk's side panel (order-register.ts: rowsFillPanel) */
  private readonly drawer = viewChild<ElementRef<HTMLElement>>('drawer');
  private readonly pageWidth = elementWidth(() => this.host.nativeElement);
  readonly docked = computed(() => this.pageWidth() >= REGISTER_DOCK_MIN_PX);
  /** On half a screen the title, the tabs, the search and Nieuw do not fit on one row. */
  readonly twoRows = computed(() => this.desktop.active() && this.pageWidth() > 0 && this.pageWidth() < REGISTER_ONE_ROW_MIN_PX);
  readonly panelOpen = computed(() => this.desktop.active() && this.register.panelOpen(this.docked()));
  readonly panelRow = computed(() => this.panelOpen() ? this.sideOrder() : null);
  showPanel(open: boolean): void { this.register.setPanel(open, this.docked()); }
  closePanel(): void { this.showPanel(false); }

  private orderDetails(row: PurchaseOrderView): RegisterPreview | null {
    const order = row.order;
    if (order.id === null) return null;
    const totals = row.costing.totals;
    const number = new NumPipe();
    const currency = new EurPipe();
    const fill = this.fillOf(row);
    const pay = this.paymentOf(row);
    const payment = pay?.state === 'paid' ? 'Alles betaald'
      : [pay?.nowEur ? currency.transform(pay.nowEur) + ' nu' : '', pay?.laterEur ? currency.transform(pay.laterEur) + ' later' : ''].filter(Boolean).join(' · ');
    return {
      title: containerName(order),
      subtitle: this.rowTitle(row),
      route: ['/purchasing', order.id],
      facts: [
        { label: 'Planning', value: this.planningOf(row) + (order.status === 'ONTVANGEN' && order.stockBooked === false ? ' · voorraad nog te boeken' : '') },
        { label: 'Lading', value: wholeParts([this.shortContainer(order.containerType), number.transform(totals.cartons) + ' dozen',
          new CbmPipe().transform(totals.cbm), fill ? number.transform(fill.pct, 0) + '% gevuld' : ''].filter(Boolean).join(' · ')) },
        { label: 'Totaal geland', value: currency.transform(totals.totalEur) },
        ...(payment ? [{ label: 'Betaling', value: wholeParts(payment) }] : []),
      ],
      attention: row.attention,
    };
  }

  statusLabel(status: string): string {
    return PURCHASE_STATUS_LABEL[status] ?? status;
  }

  readonly containerLabel = containerLabel;
  readonly containerName = containerName;
  readonly containerTab = containerTab;
  readonly keepEuro = keepEuro;
  readonly shortSupplier = shortSupplier;
  readonly desktop = inject(DesktopViewport);
  readonly hosted = inject(HostBridge).present;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');
  private readonly phoneSearch = viewChild<ElementRef<HTMLInputElement>>('phoneSearch');
  private readonly searchToggle = viewChild<ElementRef<HTMLButtonElement>>('searchToggle');
  private readonly changes = inject(ChangeDetectorRef);
  readonly searchOpen = signal(false);

  openSideSearch(): void {
    // Reveal and focus inside this gesture so WebKit can open the keyboard.
    this.searchOpen.set(true);
    this.changes.detectChanges();
    this.phoneSearch()?.nativeElement.focus({ preventScroll: true });
  }

  closeSideSearch(event?: Event): void {
    if (!this.sideBySide() || (event instanceof KeyboardEvent && event.isComposing)) return;
    event?.preventDefault();
    this.searchOpen.set(false);
    this.searchToggle()?.nativeElement.focus({ preventScroll: true });
  }

  private readonly sourcing = inject(SourcingApi);
  private readonly lists = inject(ErpLists);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly ui = inject(Ui);
  readonly fx = inject(Fx);
  readonly auth = inject(Auth);

  readonly orders = signal<PurchaseOrderView[]>([]);
  /** The quick filter behind the tiles (desk) and the Filters sheet (phone). */
  readonly statusFilter = signal<QuickFilter>('ALL');
  /** One supplier, or all (null). */
  readonly supplierFilter = signal<number | null>(null);
  /** The phone's Filters sheet. */
  readonly filtersOpen = signal(false);
  /** The drawer under the working list. */
  readonly archiveTab = signal(false);
  readonly activeOrders = computed(() => this.orders().filter((row) => !row.order.archivedAt));
  readonly archivedOrders = computed(() => this.orders().filter((row) => !!row.order.archivedAt));

  showArchive(on: boolean): void {
    if (this.archiveTab() === on) return;
    this.archiveTab.set(on);
    this.openRow.set(null);
  }

  /** The search over the current tab: herkenbare naam, PO number, supplier, maker and products (purchase-list-model). */
  readonly query = signal('');
  /** The current tab's containers. */
  readonly pile = computed(() => this.archiveTab() ? this.archivedOrders() : this.activeOrders());
  /** The pile after the search and the supplier: what the tiles count. */
  private readonly scoped = computed(() => {
    const query = this.query();
    const supplier = this.supplierFilter();
    return this.pile().filter((row) => (supplier === null || row.order.supplierId === supplier)
      && matchesQuery(row, this.supplierName(row.order.supplierId), query));
  });
  readonly filtered = computed(() => {
    const key = this.statusFilter();
    const rows = this.scoped();
    if (key === 'ALL') return rows;
    if (key === 'ATTENTION') return rows.filter((row) => row.attention?.length);
    if (key === 'DUE') return rows.filter((row) => this.paymentOf(row)?.state === 'due');
    return rows.filter((row) => row.order.status === key);
  });

  /** One section per stage (Onderweg, Besteld, Calculaties, Ontvangen), with what it still asks now. */
  readonly sections = computed(() => {
    const stages = stageSections(this.filtered());
    const fields = (row: PurchaseOrderView) => {
      const { order } = row, pay = this.paymentOf(row);
      return {
        name: containerName(order), date: order.orderDate ?? '', amount: row.costing.totals.totalEur,
        planning: (order.status === 'ONTVANGEN' ? order.receivedOn : order.status === 'CONCEPT' ? null : order.expectedArrival) ?? '',
        // What is due now leads; what comes later only orders the rest.
        due: (pay?.nowEur ?? 0) + (pay?.laterEur ?? 0) / 1e9,
      };
    };
    const lead = stages[0];
    const sections = !this.register.settings().grouped && lead
      ? [{ ...lead, label: 'Containers', rows: stages.flatMap(stage => stage.rows) }]
      : stages;
    return sections.map(section => ({
      ...section, rows: this.register.sorted(section.rows, fields),
      nowEur: groupSums(section.rows.map(row => this.paymentOf(row))).nowEur,
      totalEur: section.rows.reduce((sum, row) => sum + centUp(row.costing.totals.totalEur), 0),
      ...sectionHint(section.key, section.rows.map(row => row.order)),
    }));
  });

  /** The Betaling column: the same open container amounts as Kosten & bank's Te betalen (F10). */
  private readonly payments = computed(() => { const rows = this.orders(); return listPayments(rows, containerPayables(rows)); });
  paymentOf(row: PurchaseOrderView): ListPayment | undefined { return this.payments().get(row.order.id); }

  /** The tiles' figures; they follow the search and the supplier, not the quick filter itself. */
  readonly quick = computed(() => {
    const rows = this.scoped();
    const sums = groupSums(rows.map((row) => this.paymentOf(row)));
    const onderweg = rows.filter((row) => row.order.status === 'ONDERWEG');
    return {
      nowEur: sums.nowEur, laterEur: sums.laterEur, all: rows.length,
      due: rows.filter((row) => this.paymentOf(row)?.state === 'due').length,
      onderweg: onderweg.length, next: nextArrival(onderweg.map((row) => row.order)),
      attention: rows.filter((row) => row.attention?.length).length,
    };
  });
  /** Pressing a pressed tile shows everything again. */
  toggleQuick(key: QuickFilter): void {
    this.statusFilter.set(this.statusFilter() === key ? 'ALL' : key);
  }
  /** The desk bar's quick filters: only the ones that hold something, and the one that is on. */
  readonly views = computed<RegisterView[]>(() => {
    const tile = this.quick(), on = this.statusFilter();
    const views: RegisterView[] = [{ id: 'ALL', label: 'Alles', value: this.ready() ? String(tile.all) : null, on: on === 'ALL' }];
    if (!this.ready()) return views;
    if (tile.due || on === 'DUE') views.push({ id: 'DUE', label: 'Nu te betalen', value: formatEur(tile.nowEur), warn: tile.nowEur > 0, on: on === 'DUE' });
    if (tile.onderweg || on === 'ONDERWEG') {
      views.push({ id: 'ONDERWEG', label: 'Onderweg', value: String(tile.onderweg), on: on === 'ONDERWEG', hint: tile.next ? `Eerste aankomst ${tile.next}` : null });
    }
    if (tile.attention || on === 'ATTENTION') views.push({ id: 'ATTENTION', label: 'Actie vereist', value: String(tile.attention), warn: tile.attention > 0, on: on === 'ATTENTION' });
    return views;
  });
  pickView(id: string): void { this.toggleQuick(id as QuickFilter); }

  /** The line under the rows: how many show, and what is still to pay after today. */
  readonly footCount = computed(() => {
    const shown = this.filtered().length, all = this.pile().length, word = all === 1 ? 'container' : 'containers';
    return shown === all ? `${all} ${word}` : `${shown} van ${all} ${word}`;
  });
  readonly footFigures = computed<RegisterFigure[]>(() => {
    const { laterEur } = groupSums(this.filtered().map((row) => this.paymentOf(row)));
    return laterEur > 0 ? [{ label: 'Later te betalen', value: formatEur(laterEur) }] : [];
  });
  /** The phone sheet's rows: the tiles as a list. */
  readonly quickOptions = computed(() => {
    const tile = this.quick();
    const euro = formatEur(tile.nowEur);
    return [
      { key: 'ALL' as const, label: 'Alles', value: String(tile.all), warn: false },
      { key: 'DUE' as const, label: 'Nu te betalen', value: euro, warn: tile.nowEur > 0 },
      { key: 'ONDERWEG' as const, label: 'Onderweg', value: String(tile.onderweg), warn: false },
      { key: 'ATTENTION' as const, label: 'Actie vereist', value: String(tile.attention), warn: false },
    ];
  });
  /** Suppliers that have orders (either tab), by name. */
  readonly supplierChoices = computed(() => {
    const ids = new Set(this.orders().map((row) => row.order.supplierId));
    return [...ids].map((id) => ({ id, name: this.supplierName(id) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'nl-BE'));
  });
  readonly filterCount = computed(() => (this.statusFilter() !== 'ALL' ? 1 : 0) + (this.supplierFilter() !== null ? 1 : 0));
  clearFilters(): void {
    this.statusFilter.set('ALL');
    this.supplierFilter.set(null);
  }

  readonly tabOptions = computed<SegmentOption[]>(() => [
    { id: 'active', label: 'Inkooporders', count: this.ready() ? this.activeOrders().length : null },
    { id: 'archive', label: 'Archief', count: this.ready() ? this.archivedOrders().length : null },
  ]);
  /** One live summary on the left page, including any filters hidden in the toolbar. */
  readonly resultCaption = computed(() => {
    if (!this.ready()) return '';
    const count = `${this.filtered().length} van ${this.pile().length}`;
    if (!this.sideBySide()) return count;
    const parts = [count];
    const active = this.quickOptions().find(option => option.key === this.statusFilter());
    if (active && active.key !== 'ALL') parts.push(`${active.label} ${active.value}`);
    else if (this.quick().nowEur > 0) parts.push(`${formatEur(this.quick().nowEur)} nu te betalen`);
    const supplier = this.supplierFilter();
    if (supplier !== null) parts.push(shortSupplier(this.supplierName(supplier)));
    const term = this.query().trim();
    if (term && !this.searchOpen()) parts.push(`“${term.length > 32 ? term.slice(0, 32) + '…' : term}”`);
    return parts.join(' · ');
  });
  /** The phone's large-title caption: what is due now on this tab, else the count; with a search or filter, what shows of how many. */
  readonly phoneCaption = computed(() => {
    if (!this.ready()) return NOT_KNOWN_YET;
    if (this.query().trim() !== '' || this.filterCount()) return `${this.filtered().length} van ${this.pile().length}`;
    const now = groupSums(this.pile().map((row) => this.paymentOf(row))).nowEur;
    if (now > 0) return `${formatEur(now)} nu te betalen`;
    return this.archiveTab() ? `${this.archivedOrders().length} in het archief` : `${this.activeOrders().length} containers`;
  });

  /** The PO number under the name, only when the name is not the number (F12). */
  poHint(row: PurchaseOrderView): string | null { return containerNumberHint(containerName(row.order), row.order.number) || null; }
  /** The names that more than one container on this tab has. */
  readonly twins = computed(() => {
    const names = this.pile().map((row) => containerName(row.order));
    return new Set(names.filter((name, at) => names.indexOf(name) !== at));
  });
  /** What left the row (full supplier, maker, order day) as its tooltip. */
  rowTitle(row: PurchaseOrderView): string {
    return [this.supplierName(row.order.supplierId), row.order.number, row.createdBy?.displayName ? `door ${row.createdBy.displayName}` : null,
      `besteld ${new DateNlPipe().transform(row.order.orderDate)}`, statusLine(row.order)].filter(Boolean).join(' · ');
  }
  /** The desk row's tooltip: the same, and everything that waits on us. */
  rowTip(row: PurchaseOrderView): string {
    return [this.rowTitle(row), ...(row.attention ?? []).map(keepEuro)].join('\n');
  }
  /** What waits on us besides paying, which the Betaling cell already says. */
  rowTask(row: PurchaseOrderView): string | null {
    if (row.order.status === 'ONTVANGEN' && row.order.stockBooked === false) return 'nog bij te boeken';
    const reasons = (row.attention ?? []).filter((reason) => !isPaymentReason(reason));
    if (!reasons.length) return null;
    return (reasons[0] === 'Track & trace ontbreekt' ? 'geen track & trace' : reasons[0]) + (reasons.length > 1 ? ` +${reasons.length - 1}` : '');
  }
  planningOf(row: PurchaseOrderView): string { return planningLine(row.order); }
  markOf(supplierId: number): PartyMark { return partyMark(supplierId, this.supplierName(supplierId)); }
  shortContainer(type: string | null | undefined): string {
    return CONTAINER_TYPES.find((option) => option.value === type)?.shortLabel ?? containerLabel(type);
  }
  /** The phone row's size: '40 ft' (the desk's Lading and the detail keep 'HQ'). */
  phoneContainer(type: string | null | undefined): string {
    return this.shortContainer(type).split(' ').slice(0, 2).join(' ');
  }
  /** The fill as the desk shows it: none for a container priced delivered duty paid (no own loading). */
  fillOf(row: PurchaseOrderView): { pct: number; tone: string } | null {
    const fill = row.costing.containerFill;
    const lines = row.order.lines ?? [];
    if (!fill || !(fill.capacityCbm > 0) || (lines.length > 0 && lines.every((line) => (line.priceBasis ?? 'EXW') === 'DDP'))) return null;
    return { pct: fill.fillPercent, tone: fillTone(fill.fillPercent, fill.overflowCbm) || 'plain' };
  }
  readonly suppliers = signal<Supplier[]>([]);
  private readonly supplierById = computed(() =>
    new Map(this.suppliers().map((supplier) => [supplier.id, supplier])));
  readonly loading = signal(true);
  /** Drawn from an earlier copy and not yet confirmed by the server: row actions wait. */
  readonly confirming = signal(false);
  private loadVersion = 0;
  /** The list could not load (B2): app-load-error with 'Opnieuw proberen'. */
  readonly loadError = signal<string | null>(null);
  /** The containers are known: until then (loading, or a failed load) no count or sum shows, never a false '0' or '€ 0'. */
  readonly ready = computed(() => !this.loading() && !this.loadError());
  readonly picking = signal(false);
  /** 'Aanmaken' runs once (F3). */
  readonly creating = signal(false);
  readonly chosen = signal<number | null>(null);
  readonly purchaseContainerTypes = PURCHASE_CONTAINER_TYPES;
  readonly chosenContainerType = signal<PurchaseContainerType>(DEFAULT_PURCHASE_CONTAINER_TYPE);
  readonly cnyToUsd = signal<number | null>(null);
  readonly usdToEur = signal<number | null>(null);
  readonly marketReference = computed(() => purchaseFxReference(this.fx.series()));
  readonly automaticRates = computed(() => purchaseFxDefaults(this.marketReference()));
  readonly ratesReady = computed(() => positiveRate(this.cnyToUsd()) && positiveRate(this.usdToEur()));
  private cnyRateEdited = false;
  private usdRateEdited = false;

  /** Up to 1100px wide the toolbar is tight: the search gets a shorter placeholder so neither it nor the title is cut (N10). */
  readonly compactBar = signal(false);

  constructor() {
    drawerUnderHeader(this.drawer);
    rowsFillPanel({
      open: () => this.panelOpen(), show: (id) => this.selectOrder(id),
      openDocument: (id) => void this.router.navigate(['/purchasing', id]),
    });
    this.readSearch(this.route.snapshot.queryParamMap);
    // Attach list state only to this browser history entry. Back from a dossier
    // restores its list, while a fresh navigation still starts unfiltered.
    const state = history.state?.purchaseList;
    if (state && !this.route.snapshot.queryParamMap.has('q') && state.owner === this.auth.username()) {
      this.selectedOrderId.set(state.id);
      this.dossierTab.set(state.tab);
      this.query.set(state.search);
      this.statusFilter.set(state.status);
      this.supplierFilter.set(state.supplier);
      this.archiveTab.set(state.archive);
    }
    effect(() => {
      const state = this.tabState();
      if ((this.sideOrder() || this.desktop.active()) && this.router.url.startsWith('/purchasing')) history.replaceState({ ...history.state, ...state }, '');
    });
    // Initial requests wait for suppliers. Later shortcuts reuse the loaded list.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      if (!this.loading() && params.get('nieuw') === '1') this.openRequestedCalculation();
    });
    /* A query-only navigation reuses this list. The native host's open of /purchasing?q=… onto it (a search hand-off;
       host-bridge-impl marks it nav 'replace') reads the address again, on the working list with every status. */
    this.route.queryParamMap.pipe(
      filter((_, index) => index > 0 && (this.router.currentNavigation()?.extras.info as { nav?: string } | undefined)?.nav === 'replace'),
      takeUntilDestroyed(),
    ).subscribe((params) => {
      this.clearFilters();
      this.showArchive(false);
      this.openRow.set(null);
      this.readSearch(params);
    });
    if (typeof matchMedia === 'function') {
      const destroyRef = inject(DestroyRef);
      for (const [query, target] of [['(max-width: 1100px)', this.compactBar]] as const) {
        const media = matchMedia(query);
        const follow = (): void => target.set(media.matches);
        follow();
        media.addEventListener('change', follow);
        destroyRef.onDestroy(() => media.removeEventListener('change', follow));
      }
    }
    void this.load();
    /* Fill each untouched field as soon as the daily reference arrives. */
    effect(() => this.applyAutomaticRates(this.automaticRates()));
    if (!this.fx.series()) void this.fx.load();
  }

  /** ?q=: read once, then it leaves the address, so Terug from a container never brings back a search cleared since. */
  private readSearch(params: ParamMap): void {
    this.query.set(params.get('q')?.slice(0, 200) ?? '');
    if (params.has('q')) void this.router.navigate([], { relativeTo: this.route, queryParams: { q: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  reload(): void { void this.load(); }

  private async load(): Promise<void> {
    const version = ++this.loadVersion;
    /* A copy from earlier in this session draws at once (erp-lists.ts); row actions wait for the server (confirming). */
    const orderRead = this.lists.read('purchaseOrders');
    const supplierRead = this.lists.read('suppliers');
    const drew = !this.orders().length && !!orderRead.stale && !!supplierRead.stale;
    this.confirming.set(true);
    this.loadError.set(null);
    if (drew) this.show(orderRead.stale!, supplierRead.stale!, false);
    else this.loading.set(true);
    let orders: { value: PurchaseOrderView[]; changed: boolean }, suppliers: { value: Supplier[]; changed: boolean };
    try {
      [orders, suppliers] = await Promise.all([orderRead.answer, supplierRead.answer]);
    } catch (failure: unknown) {
      if (version !== this.loadVersion) return;
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
      this.loading.set(false);
      this.confirming.set(false);
      return;
    }
    if (version !== this.loadVersion) return;
    if (!drew || orders.changed || suppliers.changed) this.show(orders.value, suppliers.value, !drew);
    this.confirming.set(false);
    if (this.picking() && !this.suppliers().length) {
      this.picking.set(false);
      this.ui.toast('Maak eerst een leverancier aan', 'err');
    }
  }

  private show(orders: PurchaseOrderView[], suppliers: Supplier[], first: boolean): void {
    /* The partner tag comes from the order itself (F11): no sales list on this screen. */
    this.orders.set(orders);
    this.restoreFolds();
    this.suppliers.set(suppliers);
    if (first || this.chosen() === null || !suppliers.some((supplier) => supplier.id === this.chosen())) this.chosen.set(suppliers[0]?.id ?? null);
    const wasLoading = this.loading();
    this.loading.set(false);
    if (wasLoading) this.openRequestedCalculation();
  }

  /** What the list shows, for the browser history and its tab (WorkspaceTabs); never in storage. */
  tabState(): Record<string, unknown> {
    return { purchaseList: { owner: this.auth.username(), id: this.sideOrder()?.order.id ?? null, tab: this.dossierTab(), search: this.query(),
      status: this.statusFilter(), supplier: this.supplierFilter(), archive: this.archiveTab() } };
  }

  /**
   * /purchasing?nieuw=1&leverancier={id} (Leveranciers' 'Nieuwe calculatie', F19): the new-calculation
   * sheet opens with that supplier chosen; the query leaves the address so Back does not open it again.
   */
  private openRequestedCalculation(): void {
    const params = this.route.snapshot.queryParamMap;
    if (params.get('nieuw') !== '1') return;
    const id = Number(params.get('leverancier'));
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    if (!this.suppliers().length) { this.ui.toast('Maak eerst een leverancier aan', 'err'); return; }
    if (this.supplierById().has(id)) this.chosen.set(id);
    this.startNew();
  }

  supplierName(id: number): string {
    return this.supplierById().get(id)?.name ?? 'Onbekend';
  }


  readonly chosenSupplier = computed(() => {
    const id = this.chosen();
    return id === null ? null : this.supplierById().get(id) ?? null;
  });

  /** One row shows an action at a time, like iOS; a committed delete still asks for confirmation. */
  readonly openRow = signal<{ id: number; side: RowSwipeSide } | null>(null);
  readonly draggingOrderId = signal<number | null>(null);
  readonly swipeOffset = signal(0);
  readonly deletingOrderId = signal<number | null>(null);
  readonly archivingOrderId = signal<number | null>(null);
  /** The row whose menu is open (⋯, a long press or a right-click), and where it opens on a desk. */
  readonly rowMenu = signal<{ row: PurchaseOrderView; anchor: MenuPoint | null } | null>(null);
  /** The row that is being archived or deleted: only that one leaves with a motion. */
  readonly leavingId = signal<number | null>(null);
  private lastPointer: MenuPoint | null = null;
  private swipeHandled = false;
  private pointerSwipe: { pointerId: number; orderId: number; startX: number; startY: number;
    startOffset: number; horizontal: boolean; row: HTMLElement;
    hold: ReturnType<typeof setTimeout> | null } | null = null;
  private swipeResetTimer: ReturnType<typeof setTimeout> | null = null;
  /* Trackpads swipe with a horizontal scroll: gathered per gesture. */
  private wheelTotal = 0;
  private wheelOrderId: number | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | null = null;

  rowOpenSide(id: number): RowSwipeSide | null {
    const open = this.openRow();
    return open !== null && open.id === id ? open.side : null;
  }

  /** A received container is history: it can be archived, never deleted. */
  private canDelete(row: PurchaseOrderView): boolean {
    return row.order.status !== 'ONTVANGEN';
  }

  startSwipe(event: PointerEvent, row: PurchaseOrderView): void {
    if (row.order.id === null || !event.isPrimary || event.button !== 0
        || this.deletingOrderId() !== null || this.archivingOrderId() !== null) return;
    if (this.swipeResetTimer !== null) clearTimeout(this.swipeResetTimer);
    this.swipeHandled = false;
    const open = this.openRow();
    if (open !== null && open.id !== row.order.id) this.openRow.set(null);
    const target = event.currentTarget as HTMLElement;
    const active = {
      pointerId: event.pointerId, orderId: row.order.id,
      startX: event.clientX, startY: event.clientY,
      startOffset: restingRowOffset(this.rowOpenSide(row.order.id)),
      horizontal: false, row: target,
      hold: null as ReturnType<typeof setTimeout> | null,
    };
    /* A press that stays put opens the row menu: the long press of a phone,
       and just as well a mouse button held down. */
    active.hold = setTimeout(() => {
      if (this.pointerSwipe !== active || active.horizontal) return;
      this.swipeHandled = true;
      this.releaseSwipePointer(active);
      this.resetPointerSwipe();
      this.deferSwipeClickRelease();
      this.openRowMenu(null, row);
    }, ROW_LONG_PRESS_MS);
    this.pointerSwipe = active;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      this.clearHold(active);
      this.pointerSwipe = null;
    }
  }

  moveSwipe(event: PointerEvent, row: PurchaseOrderView): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId || active.orderId !== row.order.id) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.horizontal) {
      if (Math.hypot(dx, dy) < ROW_LONG_PRESS_SLOP_PX) return;
      this.clearHold(active);
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) return;
      active.horizontal = true;
      this.swipeHandled = true;
      this.draggingOrderId.set(active.orderId);
    }
    event.preventDefault();
    event.stopPropagation();
    this.swipeOffset.set(clampRowSwipeOffset(active.startOffset + dx, true, this.canDelete(row)));
  }

  finishSwipe(event: PointerEvent, row: PurchaseOrderView): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
    this.clearHold(active);
    if (active.horizontal) {
      event.preventDefault();
      event.stopPropagation();
      this.settleSwipe(row, this.swipeOffset());
      this.deferSwipeClickRelease();
    }
    this.releaseSwipePointer(active);
    this.resetPointerSwipe();
  }

  /** Where the row was let go decides: bin, archive, a button left showing, or folded back. */
  private settleSwipe(row: PurchaseOrderView, offset: number): void {
    const decision = rowSwipeDecision(offset);
    if (decision.action === 'commit') {
      this.openRow.set(null);
      if (decision.side === 'end') this.remove(row.order.id, row.order.number);
      else void this.toggleArchive(row);
      return;
    }
    this.openRow.set(decision.action === 'reveal' && decision.side !== null
      ? { id: row.order.id, side: decision.side } : null);
  }

  cancelSwipe(event: PointerEvent): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
    this.clearHold(active);
    if (active.horizontal) this.deferSwipeClickRelease();
    else this.swipeHandled = false;
    this.releaseSwipePointer(active);
    this.resetPointerSwipe();
  }

  /** A hard two-finger swipe on a trackpad reads as the same gesture, both ways. */
  wheelSwipe(event: WheelEvent, row: PurchaseOrderView): void {
    if (row.order.id === null || this.deletingOrderId() !== null || this.archivingOrderId() !== null) return;
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    if (this.wheelOrderId !== row.order.id) {
      const open = this.openRow();
      if (open !== null && open.id !== row.order.id) this.openRow.set(null);
      this.wheelOrderId = row.order.id;
      this.wheelTotal = 0;
    }
    this.wheelTotal += event.deltaX;
    if (this.wheelTimer !== null) clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => { this.wheelOrderId = null; this.wheelTotal = 0; }, 250);
    /* Scrolling right slides the row left onto the bin; the other way onto the archive. */
    const offset = clampRowSwipeOffset(-this.wheelTotal, true, this.canDelete(row));
    if (rowSwipeDecision(offset).action === 'commit') {
      this.wheelOrderId = null;
      this.wheelTotal = 0;
    }
    this.settleSwipe(row, offset);
  }

  /** The row's choices as a menu: ⋯, a long press on a phone, a right-click on a desk. */
  openRowMenu(event: Event | null, row: PurchaseOrderView): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.openRow.set(null);
    const mouse = event instanceof MouseEvent && (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY } : null;
    const target = event?.currentTarget instanceof Element ? event.currentTarget.getBoundingClientRect() : null;
    this.rowMenu.set({ row, anchor: mouse ?? (target ? { x: target.left, y: target.bottom } : this.lastPointer) });
  }

  /** Where the last press on a row was: a long press opens the menu there. */
  notePointer(event: PointerEvent): void { this.lastPointer = { x: event.clientX, y: event.clientY }; }

  /** Openen names the container in a line (N11); Archiveren or Terugzetten; Verwijderen… unless received. */
  rowMenuItems(row: PurchaseOrderView): ContextMenuItem[] {
    const order = row.order;
    const ordered = `besteld ${new DateNlPipe().transform(order.orderDate)}`, desk = this.desktop.active();
    /* The hint says what the row leaves out: on the desk that is little. */
    const hint = desk ? [this.poHint(row), ordered] : [this.supplierName(order.supplierId), this.poHint(row), row.createdBy?.displayName, ordered,
      this.statusLabel(order.status), formatEur(row.costing.totals.totalEur), order.status === 'ONTVANGEN' && order.receivedOn && `ontvangen ${new DateNlPipe().transform(order.receivedOn)}`];
    const items: ContextMenuItem[] = [
      { id: 'open', label: 'Openen', iconName: 'chevron-right', hint: hint.filter(Boolean).join(' · ') },
      ...(this.desktop.active() ? [{ id: 'tab', label: 'Openen in nieuw tabblad', iconName: 'external' } satisfies ContextMenuItem] : []),
      { id: 'preview', label: this.desktop.active() ? 'In het zijpaneel tonen' : 'Voorvertoning', iconName: 'eye' },
      { id: 'archive', label: order.archivedAt ? 'Terugzetten uit archief' : 'Archiveren', iconName: order.archivedAt ? 'restore' : 'archive',
        hint: order.archivedAt ? 'Terug naar de werklijst' : 'Uit de werklijst, naar het tabblad Archief', disabled: this.confirming() || this.archivingOrderId() !== null },
    ];
    if (order.status !== 'ONTVANGEN') {
      items.push({ id: 'delete', label: 'Verwijderen…', iconName: 'trash', hint: 'Tijdelijk, na bevestiging', danger: true, divider: true,
        disabled: this.confirming() || this.deletingOrderId() !== null });
    }
    return items;
  }

  pickRowMenu(item: ContextMenuItem, row: PurchaseOrderView): void {
    this.rowMenu.set(null);
    if (item.id === 'open') void this.router.navigate(['/purchasing', row.order.id]);
    else if (item.id === 'tab') this.workspace.openTab(`/purchasing/${row.order.id}`, containerTab(row.order));
    else if (item.id === 'preview') this.showPreview(row);
    else if (item.id === 'archive') void this.toggleArchive(row);
    else if (item.id === 'delete') this.remove(row.order.id, row.order.number);
  }

  /** Off the working list into the archive drawer, or back; the order itself stays as it is. */
  async toggleArchive(row: PurchaseOrderView): Promise<void> {
    if (this.confirming() || this.archivingOrderId() !== null || row.order.id === null) return;
    const id = row.order.id;
    const toArchive = !row.order.archivedAt;
    this.rowMenu.set(null);
    this.openRow.set(null);
    this.archivingOrderId.set(id);
    try {
      const updated = toArchive
        ? await this.sourcing.archivePurchaseOrder(id) : await this.sourcing.unarchivePurchaseOrder(id);
      this.leavingId.set(id);
      this.orders.update((rows) => rows.map((candidate) => candidate.order.id === id ? updated : candidate));
      const name = containerName(row.order);
      this.ui.toast(toArchive ? `${name} gearchiveerd` : `${name} terug op de lijst`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, toArchive ? 'Archiveren mislukt' : 'Terugzetten mislukt'), 'err');
    } finally {
      this.archivingOrderId.set(null);
    }
  }

  private clearHold(active: { hold: ReturnType<typeof setTimeout> | null }): void {
    if (active.hold !== null) {
      clearTimeout(active.hold);
      active.hold = null;
    }
  }

  private resetPointerSwipe(): void {
    this.pointerSwipe = null;
    this.draggingOrderId.set(null);
    this.swipeOffset.set(0);
  }

  private deferSwipeClickRelease(): void {
    if (this.swipeResetTimer !== null) clearTimeout(this.swipeResetTimer);
    this.swipeResetTimer = setTimeout(() => {
      this.swipeHandled = false;
      this.swipeResetTimer = null;
    }, 400);
  }

  private releaseSwipePointer(active: { pointerId: number; row: HTMLElement }): void {
    try {
      if (active.row.hasPointerCapture(active.pointerId)) {
        active.row.releasePointerCapture(active.pointerId);
      }
    } catch {
      /* A cancelled pointer has already been released by the browser. */
    }
  }

  /** A tap on a swiped-open row folds it back instead of navigating. */
  blockWhenSwiped(event: Event): void {
    if (this.openRow() !== null || this.swipeHandled) {
      event.preventDefault();
      event.stopPropagation();
      if (!this.swipeHandled) this.openRow.set(null);
    }
  }

  remove(id: number, number: string): void {
    if (this.confirming() || this.deletingOrderId() !== null || this.ui.confirmRequest() !== null) return;
    const row = this.orders().find((candidate) => candidate.order.id === id);
    if (row?.order.status === 'ONTVANGEN') {
      this.openRow.set(null);
      this.ui.toast('Ontvangen inkooporders kunnen niet worden verwijderd', 'err');
      return;
    }
    /* The row's own name (containerName), the PO number as small print when the name is not the number. */
    const name = row ? containerName(row.order) : number;
    const hint = containerNumberHint(name, number);
    this.ui.confirm(
      { title: 'Inkooporder verwijderen',
        message: `Inkooporder <b>${escapeHtml(name)}</b>${hint ? ` (${escapeHtml(hint)})` : ''} tijdelijk verwijderen?`
          + '<br><br>' + TEMPORARY_DELETION_NOTICE,
        confirmLabel: 'Verwijderen', danger: true },
      async () => {
        this.deletingOrderId.set(id);
        try {
          await this.sourcing.deletePurchaseOrder(id);
          this.openRow.set(null);
          this.leavingId.set(id);
          this.orders.update((orders) =>
            orders.filter((candidate) => candidate.order.id !== id));
          this.ui.toast('Inkooporder verwijderd');
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
        } finally {
          this.deletingOrderId.set(null);
        }
      });
  }

  /** The native host's chrome: the '+' Calculatie and the section's title menu. */
  readonly hostPage: HostPageInput = { accessory: { id: 'startNew', label: 'Calculatie', icon: 'plus', prominent: true }, titleMenu: 'auto' };

  hostAction(event: HostActionEvent): void {
    if (event.id === 'startNew') this.startNew();
  }

  startNew(): void {
    /* Only judge the supplier list once it is actually loaded - an
       in-flight empty list is not "no suppliers". */
    if (!this.loading() && !this.suppliers().length) {
      this.ui.toast('Maak eerst een leverancier aan', 'err');
      return;
    }
    this.cnyRateEdited = false;
    this.usdRateEdited = false;
    this.chosenContainerType.set(DEFAULT_PURCHASE_CONTAINER_TYPE);
    this.cnyToUsd.set(null);
    this.usdToEur.set(null);
    this.applyAutomaticRates(this.automaticRates());
    this.picking.set(true);
  }

  setCnyToUsd(value: number | string | null): void {
    this.cnyRateEdited = true;
    this.cnyToUsd.set(Number(value));
  }

  setUsdToEur(value: number | string | null): void {
    this.usdRateEdited = true;
    this.usdToEur.set(Number(value));
  }

  private applyAutomaticRates(rates: ReturnType<typeof purchaseFxDefaults>): void {
    if (!rates) return;
    if (!this.cnyRateEdited) this.cnyToUsd.set(rates.cnyToUsd);
    if (!this.usdRateEdited) this.usdToEur.set(rates.usdToEur);
  }

  async create(): Promise<void> {
    const supplierId = this.chosen();
    const cnyToUsd = this.cnyToUsd();
    const usdToEur = this.usdToEur();
    if (this.creating() || supplierId === null || !positiveRate(cnyToUsd) || !positiveRate(usdToEur)) return;
    this.creating.set(true);
    try {
      const view = await this.sourcing.createPurchaseOrder(
        supplierId, cnyToUsd, usdToEur, 10, this.chosenContainerType());
      this.picking.set(false);
      await this.router.navigate(['/purchasing', view.order.id, 'edit']);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Calculatie aanmaken mislukt'), 'err');
    } finally {
      this.creating.set(false);
    }
  }

  /* Keep manual stage folds for this browser session. Search and filters reopen the stages. */
  private readonly foldChoices = signal<Record<string, boolean>>({});
  private static readonly FOLD_KEY = 'enrosed.inkoop.stages';
  readonly canFold = computed(() => this.register.settings().grouped && this.query().trim() === '' && this.statusFilter() === 'ALL');
  private foldId(key: StageKey): string { return (this.archiveTab() ? 'archive:' : 'active:') + key; }
  isFolded(key: StageKey): boolean {
    if (!this.canFold()) return false;
    return this.foldChoices()[this.foldId(key)] ?? false;
  }
  toggleFold(key: StageKey): void {
    const next = { ...this.foldChoices(), [this.foldId(key)]: !this.isFolded(key) };
    this.foldChoices.set(next);
    try { sessionStorage.setItem(PurchaseList.FOLD_KEY, JSON.stringify(next)); } catch { /* without storage the fold lasts this view */ }
  }
  private restoreFolds(): void {
    try {
      localStorage.removeItem(PurchaseList.FOLD_KEY);
      const raw: unknown = JSON.parse(sessionStorage.getItem(PurchaseList.FOLD_KEY) ?? '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        this.foldChoices.set(Object.fromEntries(Object.entries(raw).filter(([, value]) => typeof value === 'boolean')) as Record<string, boolean>);
      }
    } catch { /* nothing remembered */ }
  }

  /* The open Duo also accepts / to reveal its search. Other shortcuts stay on the desk. */
  escapeSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    event.preventDefault();
    if (this.query()) this.query.set('');
    else input.blur();
  }

  rowKey(event: KeyboardEvent, row: PurchaseOrderView): void {
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      event.preventDefault();
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.openRow.set(null);
      this.rowMenu.set({ row, anchor: { x: rect.left + 24, y: rect.bottom } });
    }
  }

  @HostListener('document:keydown', ['$event'])
  onListKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (!this.desktop.active() && !(this.sideBySide() && event.key === '/')) return;
    const context = keyContext(event, this.host.nativeElement);
    if (context.typing || context.overlayOpen || !context.inScope) return;
    if (event.key === '/') {
      event.preventDefault();
      if (this.sideBySide()) this.openSideSearch();
      else this.searchField()?.nativeElement.focus();
    } else if ((event.key === 'n' || event.key === 'N') && !event.shiftKey) {
      event.preventDefault();
      this.startNew();
    } else if (event.key === 'Escape' && this.panelRow()) {
      event.preventDefault();
      this.closePanel();
    } else {
      walkRows(event, this.host.nativeElement);
    }
  }
}

function positiveRate(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}
