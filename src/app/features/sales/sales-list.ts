import { PickLauncher } from './scan/pick-launcher';
import { HostBridge } from '../../core/platform/host-bridge';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { QuickAdd } from '../../shared/quick-add';
import { CustomerPicker } from '../../shared/customer-picker';
import { SalesListPreview } from './sales-list-preview';
import { SalesSplitSheet } from './sales-split-sheet';
import { salesSplitBlockReason } from './sales-split-state';
import { fulfillmentStatusOf } from './quote-status';
import type { PricedLine, SalesSplitResult } from '../../core/api/models';
import { TEMPORARY_DELETION_NOTICE } from '../../shared/deleted-item-notice';
import { isAdvanceDocument, isPartnerDocument } from './sales-payment-state';
import { invoiceReceivable } from '../finance/incoming-money';
import { NgTemplateOutlet } from '@angular/common';
import { groupSalesInvoices, type SalesListEntry, type SalesContainerGroup, type SalesSplitGroup } from './sales-list-groups';
import { SalesContainerMenu } from './sales-container-menu';
import { shippedPallets } from './pallet-stack';
import { carrierNoun, carrierWords } from './pallet-calculator-model';
import { SalesMenuTrigger } from './sales-menu-trigger';
import { isSalesMenuInteractiveChild } from './sales-menu-gesture';
import type { PartnerContainerDeletionResult } from '../../core/api/partner-container-deletion-api';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, ViewEncapsulation, computed, effect, inject, signal, viewChild,
} from '@angular/core';
import { Auth } from '../../core/api/auth';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import { filter } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { SalesApi } from '../../core/api/sales-api';
import { ErpLists } from '../../core/api/erp-lists';
import { Country, Customer, LANGUAGES, SalesOrder, SalesOrderView } from '../../core/api/models';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import { PageHeader } from '../../shared/page-header';
import { WorkQueue } from '../../core/api/work-queue';
import { escapeHtml, Sheet, Ui } from '../../shared/ui';
import { Skeleton } from '../../shared/skeleton';
import {
  OrderRegister, OrderRegisterBar, OrderRegisterColumn, OrderRegisterFoot, OrderRegisterPreview, OrderRegisterStyles, OrderRegisterTools,
  REGISTER_DOCK_MIN_PX, REGISTER_ONE_ROW_MIN_PX, rowsFillPanel, walkRows, wholeParts, type RegisterFigure, type RegisterPreview, type RegisterView,
} from '../../shared/order-register';
import { partyMark, type PartyMark } from '../../shared/party-mark';
import { brusselsToday } from '../../shared/product-incoming';
import { drawerUnderHeader, elementWidth } from '../../shared/workspace-layout';
import { Workspace } from '../../core/platform/workspace';
import { Icon } from '../../shared/icon';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { LoadError } from '../../shared/load-error';
import { keyContext } from '../../shared/key-context';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { CbmPipe, EurPipe, NumPipe, PctPipe } from '../../shared/pipes';
import { channelCode, channelLabel } from './sales-channels';
import {
  actionNeeded, countsAsNewWebsiteItem, customerCanStillChange,
  isWebOrder, isWebOrderConflict, isWebsiteQuoteRequest, statusOf, webOrderDeletable, webOrderListPill,
  webOrderRevision,
} from './quote-status';
import { messageOf } from '../../core/api/errors';
import { isSwipeDeletableSalesDocument } from './sales-list-swipe';
import { WEB_ORDER_RELOADED } from './sales-invoice-actions';
import { creditNoteSettlement, creditReasonLabel, isCreditNote } from './sales-credit-note';
import { blankCustomer, defaultCustomerCountry, VAT_REQUIRED_MESSAGE, vatCountryMismatch, vatNumberMissing } from '../customers/customer-form';
import { salesDocumentKind } from './partner-settlement';
import { billingKind, isAdvanceBillingInvoice } from './sales-advance-billing';
import { shipsViaReports } from './report-backed';
import {
  ROW_LONG_PRESS_SLOP_PX, RowSwipeSide, clampRowSwipeOffset, restingRowOffset,
  rowSwipeDecision,
} from '../../shared/row-actions';
import {
  archiveSection, buildSections, containerCount, containerHead, containerHint, containerOnePill, countText, documentSub, invoiceOverdue, invoiceSection,
  keepEuro, listCaption, listMoney, matchesWords, newestFirst, offerSection, paymentCell, phoneLines, roundedAway, salesTone, shortDay, shortKind,
  alwaysShown, splitHead, statusLine, statusParts, tabOfAddress, trailEuro, wholeEuro,
  type LinePart, type PaymentCell, type PhoneHead, type PhoneLines, type SalesDocsFilter, type SalesSection, type SalesTab, type SectionKey,
} from './sales-list-model';
import { salesNumber, salesNumberShort } from '../../shared/sales-number';
import { referenceSearchText } from '../../shared/structured-reference';
import { ErpAiAvailability } from '../../shared/erp-ai-availability';
import { QuoteFromText } from './quote-from-text';

/** A summary tile (desk) or quick chip (phone); on: null for a plain tile, else whether its filter is on. */
type TileId = 'ATTENTION' | 'WEBSITE' | 'OUTSTANDING';
interface SalesTile { id: TileId; label: string; value: string; warn: boolean; on: boolean; hint: string | null }

/**
 * The list's area stylesheet (Verkoop on the Inkoop recipe, 2026-10-19):
 * styles/sales-list.scss stays global CSS with every rule under
 * app-sales-list, loaded with this screen's lazy chunk instead of
 * styles.scss (the initial bundle's 1 MB error budget). Encapsulation None
 * keeps the selectors as written; renders nothing.
 */
@Component({
  selector: 'app-sales-list-styles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { hidden: '' },
  template: '',
  styleUrl: '../../../styles/sales-list.scss',
})
export class SalesListStyles {}

/** A subtitle or caption while the list is not known yet: keeps the line's height and says nothing (no false '0'). */
const NOT_KNOWN_YET = '\u00a0';

/** Today in Belgium, as the server writes due dates ('YYYY-MM-DD'). Every row asks, so the calendar is read once a minute. */
let dayRead = { minute: -1, day: '' };
const todayIso = (): string => {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== dayRead.minute) dayRead = { minute, day: brusselsToday() };
  return dayRead.day;
};

type SalesRegisterFilters = {
  query: string; customer: number | ''; docs: SalesDocsFilter; attention: boolean; website: boolean; open: boolean;
};

function salesRegisterFilters(value: unknown): SalesRegisterFilters | null {
  if (!value || typeof value !== 'object') return null;
  const filters = value as Partial<SalesRegisterFilters>;
  return {
    query: typeof filters.query === 'string' ? filters.query : '',
    customer: Number.isSafeInteger(filters.customer) ? filters.customer as number : '',
    docs: filters.docs === 'f' || filters.docs === 'cn' ? filters.docs : 'all',
    attention: filters.attention === true, website: filters.website === true, open: filters.open === true,
  };
}

@Component({
  selector: 'app-sales-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.rg-two-rows]': 'twoRows()' },
  imports: [PickLauncher, QuickAdd, CustomerPicker, RouterLink, FormsModule, PageHeader, Sheet, Skeleton, NgTemplateOutlet, Icon, Segmented, ContextMenu, LoadError, SalesListStyles,
            OrderRegisterStyles, OrderRegisterBar, OrderRegisterColumn, OrderRegisterFoot, OrderRegisterTools, OrderRegisterPreview, SalesListPreview, EurPipe, NumPipe, PctPipe, CbmPipe, SalesContainerMenu, SalesMenuTrigger, SalesSplitSheet, QuoteFromText],
  template: `
    <app-order-register-styles hidden /><app-sales-list-styles />
    <app-page-header title="Verkoop" [large]="compactHeading() ? false : undefined" [subtitle]="desktop.active() ? '' : phoneCaption()" [host]="hostPage()" (hostAction)="hostAction($event)">
      @if (desktop.active()) {
        <app-segmented class="sl-tabs" label="Documenten" semantics="tabs" controls="sales-document-results" [options]="tabOptions()"
                       [value]="docTab()" (changed)="switchTab($any($event))" />
        <div class="wk-search sl-search">
          <app-icon name="search" [size]="16" />
          <input #searchField id="sales-search" type="search" data-page-search [placeholder]="compactBar() ? 'Zoek' : 'Zoek klant of nummer'"
                 aria-label="Zoek klant, documentnummer of containerreferentie" autocomplete="off"
                 [value]="query()" (input)="query.set($any($event.target).value)" (keydown.escape)="escapeSearch($event)" />
          <kbd class="wk-kbd" aria-hidden="true">/</kbd>
          <button class="wk-search__clear" type="button" aria-label="Zoekopdracht wissen" (click)="query.set('')"><app-icon name="close" [size]="14" /></button>
        </div>
        @if (customersWithOrders().length > 1 || customerFilter() !== '') {
          <app-customer-picker class="sl-select" [class.is-on]="customerFilter() !== ''" mode="chip" label="Filter op klant"
                               placeholder="Klant" clearLabel="Alle klanten" [customers]="customersWithOrders()"
                               [value]="customerFilter()" [selectedLabel]="customerFilter() === '' ? '' : activeCustomerLabel()"
                               (changed)="customerFilter.set($event)" (cleared)="customerFilter.set('')" />
        }
        <!-- Up to 1100 px the button keeps its icon only: four tabs, the search and the chips need the room. -->
        <button class="btn btn--primary btn--sm sl-new-btn" type="button" (click)="startNew()" [class.sl-new-btn--icon]="compactBar()"
                [attr.aria-label]="compactBar() ? (docTab() === 'PARTNER' ? 'Container kiezen' : 'Nieuw') : null"
                [attr.title]="compactBar() ? (docTab() === 'PARTNER' ? 'Container kiezen' : 'Nieuw (N)') : null">
          @if (docTab() === 'PARTNER') { @if (compactBar()) { <app-icon name="purchase" [size]="16" /> } @else { Container kiezen } }
          @else { <app-icon name="plus" [size]="16" />@if (!compactBar()) { Nieuw } }
        </button>
      }
    </app-page-header>

    <p id="sales-menu-help" class="sr-only">Acties: houd de rij ingedrukt op een aanraakscherm, gebruik de rechtermuisknop of druk op Shift+F10.</p>

    @if (desktop.active()) {
      <div class="content rg" [class.rg--docked]="panelRow() && docked()">
        <div class="wk-card rg-card">
          <app-order-register-bar [views]="views()" [settings]="register.settings()" [saved]="register.saved() !== null"
                                  [panel]="panelOpen()" (panelChange)="showPanel($event)" (viewPicked)="pickView($event)" (settingsChange)="register.update($event)" (applySaved)="applyRegisterFilters()"
                                  (saveCurrent)="saveRegisterFilters()" (removeSaved)="register.save(null)">
            @if (docTab() === 'OFFERTE') { <app-pick-launcher [customers]="customers()" [orders]="all()" (linked)="load()" /> }
            @if (docTab() === 'FACTUUR' && (docsCounts().cn || docsFilter() !== 'all')) {
              <span class="rg-tool rg-tool--select" [class.rg-tool--on]="docsFilter() !== 'all'">
                {{ docsFilter() === 'f' ? 'Facturen' : docsFilter() === 'cn' ? 'Creditnota’s' : 'Soort' }} <app-icon name="chevron-down" [size]="12" />
                <select aria-label="Facturen of creditnota’s" (change)="filterDocs($any($event.target).value)">
                  @for (option of docsOptions(); track option.id) {
                    <option [value]="option.id" [selected]="docsFilter() === option.id">{{ option.label }}@if (ready()) { ({{ option.count }}) }</option>
                  }
                </select>
              </span>
            }
          </app-order-register-bar>
          <!-- A failed refresh keeps the list it had (a banner); only a first load that failed has nothing to show. -->
          @if (ready() && loadError(); as error) {
            <div class="wk-banner wk-banner--danger rg-banner" role="alert">
              <app-icon name="alert" [size]="16" />
              <span class="wk-banner__text"><b>Verkoopoverzicht kon niet worden vernieuwd</b> · {{ error }}</span>
              <span class="wk-banner__actions"><button class="wk-btn wk-btn--sm" type="button" [disabled]="loading()" (click)="load()">Opnieuw proberen</button></span>
            </div>
          }
          @if (!ready() && loadError(); as error) {
            <app-load-error title="Verkoopoverzicht kon niet worden geladen" [message]="error" [busy]="loading()" (retry)="load()" />
          } @else if (!ready()) {
            <app-skeleton kind="table" [rows]="8" role="status" aria-label="Verkoopdocumenten laden" />
          } @else if (!sections().length) {
            <ng-container *ngTemplateOutlet="emptyState" />
          } @else {
            <div class="wk-table rg-table" [class.rg-table--quotes]="docTab() === 'OFFERTE'" id="sales-document-results" role="table" [attr.aria-label]="tabLabel()">
              <div class="wk-thead" role="row">
                <span class="wk-th" registerColumn="name" [register]="register">{{ docTab() === 'PARTNER' ? 'Container' : 'Klant' }}</span>
                <span class="wk-th rg-load" role="columnheader">Inhoud</span>
                <span class="wk-th" role="columnheader">Status</span>
                @if (docTab() !== 'OFFERTE') { <span class="wk-th rg-away" registerColumn="due" [register]="register">Betaling</span> }
                <span class="wk-th wk-th--num" registerColumn="amount" [register]="register" title="Totaal excl. btw">Excl. btw</span>
                <span class="wk-th" role="columnheader"><span class="sr-only">Acties</span></span>
              </div>
              @for (section of sections(); track section.key) {
                @let shut = folded(section);
                <!-- The whole head folds and unfolds; the button is its keyboard way in (its click bubbles here). -->
                @if (register.settings().grouped) {
                  <div class="rg-group" role="row" [class.rg-group--fold]="canFold()" (click)="toggleFold(section)">
                    <span class="rg-group__label" role="rowheader">
                      @if (canFold()) {
                        <button class="rg-group__fold" type="button" [attr.aria-expanded]="!shut"
                                [attr.aria-label]="(shut ? 'Toon ' : 'Verberg ') + section.label"><app-icon name="chevron-down" [size]="14" /></button>
                      }
                      <b>{{ section.label }}</b>
                      <span class="rg-group__count">{{ section.count }}</span>
                      @if (section.key === 'ACTIE' ? sharedAction() : null; as action) { <span class="rg-group__hint rg-warn">{{ keepEuro(action) }}</span> }
                    </span>
                    @if (section.money; as money) {
                      <span [class]="moneyIsDue(section) ? 'rg-group__due' : 'rg-group__total'" [class.rg-warn]="money.warn" role="cell" [attr.title]="money.hint">{{ money.text }}</span>
                    }
                  </div>
                }
                @if (!shut) {
                  @for (entry of section.entries; track entry.key) {
                    @if (entry.kind === 'PARTNER_CONTAINER') {
                      <!-- A partner container as one row: name, customer and count; one pill; open or paid; the total. Click opens its documents below. -->
                      @let pill = containerPillOf(entry);
                      @let head = phoneHeadOf(entry);
                      <div class="sl-head-wrap rg-line" role="none" [class.is-picked]="holdsPicked(entry)" (pointerdown)="notePointer($event)">
                        <div class="wk-tr sl-head" role="row">
                          <span class="sl-head__cell" role="rowheader">
                            <button class="sales-container__toggle" type="button"
                                    appSalesMenu [appSalesMenuDisabled]="rowsLocked() || containerDeletingId() !== null || deletingOrderId() !== null || archivingOrderId() !== null"
                                    (salesMenu)="openContainerMenu(null, entry)" aria-haspopup="menu" aria-describedby="sales-menu-help"
                                    [id]="entry.key + '-toggle'" [attr.aria-expanded]="groupOpen(entry.key)"
                                    [attr.aria-controls]="entry.key + '-invoices'" (click)="toggleGroup(entry.key)"
                                    [attr.title]="[containerTitleOf(entry), head.attention?.text].filter(isText).join('\n')">
                              <span class="rg-who">
                                <span class="rg-mark rg-mark--plain" aria-hidden="true"><app-icon name="purchase" [size]="16" /></span>
                                <span class="rg-who__text">
                                  <b class="rg-name">{{ entry.purchaseOrderName }}<app-icon class="sl-chev" name="chevron-down" [size]="13" /></b>
                                  <span class="rg-sub">{{ customerLabel(entry.customerId) }} · {{ containerCount(entry) }}</span>
                                </span>
                              </span>
                              <span class="rg-cell rg-load">@if (entry.summary.containerPieces !== null) { <span class="rg-main">{{ entry.summary.containerPieces | num }} stuks</span> }</span>
                              <span class="rg-cell">
                                @if (pill) { <span class="wk-pill" [class]="salesTone(pill.cls)" [attr.title]="pill.title"><span class="wk-pill__dot" aria-hidden="true"></span>{{ pill.label }}</span> }
                                @if (head.attention; as attn) { <span class="rg-sub rg-warn">{{ attn.count > 1 ? attn.count + ' acties' : keepEuro(attn.text) }}</span> }
                              </span>
                              @if (docTab() !== 'OFFERTE') {
                                <span class="rg-cell rg-away">
                                  @if (entry.summary.issuedCount) {
                                    @if (entry.summary.remainingEur > 0) {
                                      <span class="rg-main" [class.rg-warn]="head.status?.kind === 'open' && head.status.overdue">{{ entry.summary.remainingEur | eur }} open</span>
                                    } @else {
                                      <span class="rg-main" [class.rg-ok]="entry.summary.receivedEur > 0">{{ entry.summary.receivedEur > 0 ? 'betaald' : 'niets open' }}</span>
                                    }
                                    @if (entry.summary.creditEur > 0) { <span class="rg-sub sl-credit">{{ entry.summary.creditEur | eur }} tegoed</span> }
                                    @else if (entry.summary.receivedEur > 0) { <span class="rg-sub">{{ entry.summary.receivedEur | eur }} ontvangen</span> }
                                  } @else { <span class="rg-main rg-quiet">—</span> }
                                </span>
                              }
                              <span class="rg-cell rg-total"><span>{{ entry.summary.totalEur | eur }}</span>
                                @if (docTab() !== 'OFFERTE' && entry.summary.remainingEur > 0) { <span class="rg-sub rg-small" [class.rg-warn]="head.status?.kind === 'open' && head.status.overdue">{{ entry.summary.remainingEur | eur }} open</span> }</span>
                              <span aria-hidden="true"></span>
                            </button>
                          </span>
                        </div>
                        <span class="rg-acts">
                          <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon" type="button" aria-haspopup="menu" [attr.aria-expanded]="containerPop()?.container === entry"
                                  [attr.aria-label]="'Acties voor container ' + entry.purchaseOrderName" title="Acties (rechtermuisknop)" (click)="openContainerMenu($event, entry)"><app-icon name="more" [size]="16" /></button>
                        </span>
                      </div>
                      <div class="sl-members" role="rowgroup" [id]="entry.key + '-invoices'" [hidden]="!groupOpen(entry.key)" [attr.aria-labelledby]="entry.key + '-toggle'">
                        @if (groupOpen(entry.key)) {
                          @for (row of entry.rows; track row.order.id) {
                            <ng-container *ngTemplateOutlet="deskRow; context: { $implicit: row, nested: true }" />
                          }
                        }
                      </div>
                    } @else if (entry.kind === 'SPLIT_ORDER') {
                      @let head = phoneHeadOf(entry);
                      @let customer = entry.rows[0].order.customerId;
                      @let mark = markOf(customer);
                      <div class="sl-head-wrap rg-line" role="none" [class.is-picked]="holdsPicked(entry)">
                        <div class="wk-tr sl-head" role="row">
                          <span class="sl-head__cell" role="rowheader">
                            <button class="sales-container__toggle" type="button" [id]="entry.key + '-toggle'" [attr.aria-expanded]="groupOpen(entry.key)"
                                    [attr.aria-controls]="entry.key + '-parts'" (click)="toggleGroup(entry.key)"
                                    [attr.title]="['Elk deel heeft een eigen document- en leverstatus.', head.attention?.text].filter(isText).join('\n')">
                              <span class="rg-who">
                                <span class="rg-mark" aria-hidden="true" [style.--mark]="mark.color">{{ mark.initials }}</span>
                                <span class="rg-who__text">
                                  <b class="rg-name">{{ customerLabel(customer) }}<app-icon class="sl-chev" name="chevron-down" [size]="13" /></b>
                                  <span class="rg-sub">{{ salesNumber(entry.rows[0].order) }} · {{ head.sub }}</span>
                                </span>
                              </span>
                              <span class="rg-cell rg-load"><span class="rg-main">{{ entry.summary.pieces | num }} st</span></span>
                              <span class="rg-cell">
                                @if (head.status; as status) { <span class="wk-pill" [class]="salesTone(status.cls)"><span class="wk-pill__dot" aria-hidden="true"></span>{{ status.text }}</span> }
                                @if (head.attention; as attn) { <span class="rg-sub rg-warn">{{ attn.count > 1 ? attn.count + ' acties' : keepEuro(attn.text) }}</span> }
                              </span>
                              @if (docTab() !== 'OFFERTE') { <span class="rg-away" aria-hidden="true"></span> }
                              <span class="rg-cell rg-total"><span>{{ entry.summary.totalEur | eur }}</span></span>
                              <span aria-hidden="true"></span>
                            </button>
                          </span>
                        </div>
                      </div>
                      <div class="sl-members" role="rowgroup" [id]="entry.key + '-parts'" [hidden]="!groupOpen(entry.key)" [attr.aria-labelledby]="entry.key + '-toggle'">
                        @if (groupOpen(entry.key)) {
                          @for (row of entry.rows; track row.order.id) {
                            <ng-container *ngTemplateOutlet="deskRow; context: { $implicit: row, nested: true }" />
                          }
                        }
                      </div>
                    } @else {
                      <ng-container *ngTemplateOutlet="deskRow; context: { $implicit: entry.row, nested: false }" />
                    }
                  }
                }
              }
            </div>
            <app-order-register-foot [count]="footCount()" [narrowed]="activeFilterCount() > 0" [figures]="footFigures()" (cleared)="clearFilters()" />
          }
        </div>
        @if (panelRow(); as row) {
          @if (docked()) {
            <app-sales-list-preview class="rg-side" [desk]="true" [row]="row" [detail]="sideDetails()!" [customer]="customerLabel(row.order.customerId)" [countries]="countries()" (closed)="closePanel()" />
          } @else {
            <app-sales-list-preview #drawer class="rg-side rg-side--drawer" [desk]="true" [row]="row" [detail]="sideDetails()!" [customer]="customerLabel(row.order.customerId)" [countries]="countries()" (closed)="closePanel()" />
          }
        }
      </div>
    } @else {
      <div class="content sl--phone">
        <app-segmented variant="ios" class="sl-tabs" label="Documenten" semantics="tabs" controls="sales-document-results" [options]="phoneTabOptions()"
                       [value]="docTab()" (changed)="switchTab($any($event))" />
        <div class="ios-search sl-isearch">
          <div class="ios-search__field">
            <app-icon name="search" [size]="17" />
            <input id="sales-search" type="search" data-page-search [placeholder]="smallPhone() ? 'Zoek klant of nummer' : sideBySide() ? 'Klant, nummer of container' : 'Zoek klant, factuur of container'"
                   aria-label="Zoek klant, documentnummer of containerreferentie" autocomplete="off" enterkeyhint="search"
                   [value]="query()" (input)="query.set($any($event.target).value)" />
            @if (query()) {
              <button class="ios-search__clear" type="button" aria-label="Zoekopdracht wissen" (click)="query.set('')"><app-icon name="close" [size]="16" /></button>
            }
          </div>
          <button class="sl-filter" type="button" aria-haspopup="dialog" [class.sl-filter--on]="sheetFilterCount() > 0"
                  [attr.aria-label]="sheetFilterCount() ? 'Filters, ' + sheetFilterCount() + ' actief' : 'Filters'" (click)="filtersOpen.set(true)">
            <app-icon name="filter" [size]="20" />
            @if (sheetFilterCount(); as active) { <span class="sl-filter__badge" aria-hidden="true">{{ active }}</span> }
          </button>
        </div>
        @if (docTab() === 'OFFERTE') { <app-pick-launcher [customers]="customers()" [orders]="all()" (linked)="load()" /> }
        <!-- The tab's quick filters as at most two chips; no row when none applies. -->
        @if (phoneChips().length) {
          <div class="ios-chips sl-ichips" role="group" aria-label="Snelfilters">
            @for (tile of phoneChips(); track tile.id) {
              <button class="ios-chip" type="button" [attr.aria-pressed]="tile.on" [attr.title]="tile.hint" (click)="pickTile(tile.id)">
                @if (tile.id === 'ATTENTION' && actionSectionHasCount()) {
                  Alleen acties<span class="sr-only">, {{ tile.value }} {{ tile.value === '1' ? 'document' : 'documenten' }}</span>
                } @else {
                  {{ tile.label }} <span class="sl-filter-value">{{ tile.value }}</span>
                }
              </button>
            }
          </div>
        }

        @if (sideOrder(); as selected) {
          <app-sales-list-preview class="register-side" [row]="selected" [detail]="sideDetails()!"
                                  [customer]="customerName(selected)" [countries]="countries()" />
        }
        <ng-container *ngTemplateOutlet="registerTools" />

        @if (ready() && loadError(); as error) {
          <div class="ios-banner ios-banner--danger" role="alert">
            <span><b>Verkoopoverzicht kon niet worden vernieuwd</b><br />{{ error }}</span>
            <button class="ios-capsule ios-capsule--sm ios-capsule--tinted" type="button" [disabled]="loading()" (click)="load()">Opnieuw proberen</button>
          </div>
        }
        @if (!ready() && loadError(); as error) {
          <app-load-error title="Verkoopoverzicht kon niet worden geladen" [message]="error" [busy]="loading()" (retry)="load()" />
        } @else if (!ready()) {
          <div class="sl-loading" role="status" aria-label="Verkoopdocumenten laden"><app-skeleton kind="group" [rows]="5" /></div>
        } @else if (!sections().length) {
          <ng-container *ngTemplateOutlet="emptyState" />
        } @else {
          <div id="sales-document-results" role="tabpanel" [attr.aria-label]="tabLabel()">
            @let all = sections();
            <div class="sl-lead"><ng-container *ngTemplateOutlet="phoneSection; context: { $implicit: all[0] }" /></div>
            @if (all.length > 1) {
              <div class="sl-rest">
                @for (section of all.slice(1); track section.key) { <ng-container *ngTemplateOutlet="phoneSection; context: { $implicit: section }" /> }
              </div>
            }
          </div>
        }
      </div>
    }

    <!-- One phone section (Verkoop); the lead section and the rest are placed apart on the open Duo held sideways. -->
    <ng-template #phoneSection let-section>
              @let shut = folded(section);
              <!-- A section is one card: its head (name, count, its money) folds and unfolds it; folded, the card is that head. -->
              <section class="sl-section sl-acc" [class.sl-acc--shut]="shut" [attr.aria-label]="section.label">
                <div class="ios-group sl-acc__card">
                  @if (register.settings().grouped) {
                  @if (canFold()) {
                    <button class="sl-acc__head" type="button" [attr.aria-expanded]="!shut" (click)="toggleFold(section)">
                      <ng-container *ngTemplateOutlet="accHead; context: { $implicit: section }" />
                      <app-icon class="sl-acc__chev" name="chevron-down" [size]="16" />
                    </button>
                  } @else {
                    <div class="sl-acc__head sl-acc__head--static"><ng-container *ngTemplateOutlet="accHead; context: { $implicit: section }" /></div>
                  }
  }
                  @if (!shut) {
                    @for (entry of section.entries; track entry.key) {
                      @if (entry.kind === 'PARTNER_CONTAINER') {
                        @let head = phoneHeadOf(entry);
                        <button class="ios-cell sl-phead" type="button"
                                appSalesMenu [appSalesMenuDisabled]="rowsLocked() || containerDeletingId() !== null || deletingOrderId() !== null || archivingOrderId() !== null"
                                (salesMenu)="openContainerMenu(null, entry)" aria-haspopup="dialog" aria-describedby="sales-menu-help"
                                [id]="entry.key + '-toggle'" [attr.aria-expanded]="groupOpen(entry.key)"
                                [attr.aria-controls]="entry.key + '-invoices'" (click)="toggleGroup(entry.key)">
                          <span class="ios-cell__body">
                            <span class="sl-ptitle" [attr.title]="entry.purchaseOrderNumber && entry.purchaseOrderNumber !== entry.purchaseOrderName ? 'Inkooporder ' + entry.purchaseOrderNumber : null">{{ entry.purchaseOrderName }}</span>
                            <span class="sl-psub">{{ head.sub }}</span>
                            @if (head.attention; as attn) {
                              <ng-container *ngTemplateOutlet="groupTasks; context: { $implicit: attn, expanded: groupOpen(entry.key) }" />
                            }
                          </span>
                          <span class="ios-cell__trail sl-ptrail">
                            <span class="sl-ptotal">{{ head.total }}</span>
                            @if (head.status; as status) {
                              @if (status.kind === 'open') { <span class="sl-pline sl-pline--open" [class.sl-warn]="status.overdue">{{ status.text }}</span> }
                              @else if (status.kind === 'tegoed') { <span class="sl-pline sl-pline--wrap sl-credit">{{ status.text }}</span> }
                              @else { <span class="wk-pill" [class]="salesTone(status.cls)">{{ status.text }}</span> }
                            }
                          </span>
                          <app-icon class="ios-cell__chev sl-pchev" name="chevron-right" [size]="16" />
                        </button>
                        <div class="sl-pmembers" role="group" [id]="entry.key + '-invoices'" [hidden]="!groupOpen(entry.key)" [attr.aria-labelledby]="entry.key + '-toggle'">
                          @if (groupOpen(entry.key)) {
                            @for (row of entry.rows; track row.order.id) {
                              <ng-container *ngTemplateOutlet="phoneRow; context: { $implicit: row, nested: true }" />
                            }
                          }
                        </div>
                      } @else if (entry.kind === 'SPLIT_ORDER') {
                        @let head = phoneHeadOf(entry);
                        <button class="ios-cell sl-phead" type="button" [id]="entry.key + '-toggle'" [attr.aria-expanded]="groupOpen(entry.key)"
                                [attr.aria-controls]="entry.key + '-parts'" (click)="toggleGroup(entry.key)"
                                title="Elk deel heeft een eigen document- en leverstatus.">
                          <span class="ios-cell__body">
                            <span class="sl-ptitle">{{ customerLabel(entry.rows[0].order.customerId) }}</span>
                            <span class="sl-psub">{{ salesNumber(entry.rows[0].order) }} · {{ head.sub }}</span>
                            @if (head.attention; as attn) {
                              <ng-container *ngTemplateOutlet="groupTasks; context: { $implicit: attn, expanded: groupOpen(entry.key) }" />
                            }
                          </span>
                          <span class="ios-cell__trail sl-ptrail">
                            <span class="sl-ptotal">{{ head.total }}</span>
                            @if (head.status; as status) { <span class="wk-pill" [class]="salesTone(status.cls)">{{ status.text }}</span> }
                          </span>
                          <app-icon class="ios-cell__chev sl-pchev" name="chevron-right" [size]="16" />
                        </button>
                        <div class="sl-pmembers" role="group" [id]="entry.key + '-parts'" [hidden]="!groupOpen(entry.key)" [attr.aria-labelledby]="entry.key + '-toggle'">
                          @if (groupOpen(entry.key)) {
                            @for (row of entry.rows; track row.order.id) {
                              <ng-container *ngTemplateOutlet="phoneRow; context: { $implicit: row, nested: true }" />
                            }
                          }
                        </div>
                      } @else {
                        <ng-container *ngTemplateOutlet="phoneRow; context: { $implicit: entry.row, nested: false }" />
                      }
                    }
                  }
                </div>
              </section>
    </ng-template>
    <ng-template #groupTasks let-attn let-expanded="expanded">
      <span class="sl-pattn">
        <span [class.sr-only]="!expanded && attn.count === 1">{{ attn.count }} {{ attn.count === 1 ? 'actie' : 'acties' }}</span>
        @if (!expanded) {
          @if (attn.count > 1) { · }
          {{ keepEuro(attn.text) }}
        }
      </span>
    </ng-template>
    <ng-template #accHead let-section>
      <span class="sl-acc__label">{{ section.label }} <span class="sl-acc__count">{{ section.count }}</span>
        @if (section.key === 'ACTIE' ? sharedAction() : null; as action) {
          <span class="sl-pattn sl-common-action">{{ keepEuro(action) }}</span>
        }
      </span>
      @if (section.money; as money) { <span class="sl-acc__meta" [class.sl-warn]="money.warn" [attr.title]="money.hint">{{ money.text }}</span> }
    </ng-template>
    <ng-template #emptyState>
      @if (query().trim()) {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets gevonden voor “{{ query().trim() }}”</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Zoek op klant, documentnummer of container.</p>
          <button [class]="desktop.active() ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="query.set('')">Zoekopdracht wissen</button>
        </div>
      } @else if (activeFilterCount()) {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets met deze filters</h2>
          <button [class]="desktop.active() ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="clearFilters()">Filters wissen</button>
        </div>
      } @else if (docTab() === 'ARCHIEF') {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Niets in het archief</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Gearchiveerde documenten blijven hier zoals ze waren.</p>
        </div>
      } @else if (docTab() === 'PARTNER') {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">Nog geen partnercontainers</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Partnerdocumenten maak je vanuit de betreffende inkoopcontainer.</p>
          <a [class]="desktop.active() ? 'wk-btn wk-btn--primary' : 'ios-capsule ios-capsule--tinted'" routerLink="/purchasing">Naar de inkoopcontainers</a>
        </div>
      } @else {
        <div [class]="desktop.active() ? 'wk-empty' : 'ios-empty'">
          <h2 [class]="desktop.active() ? 'wk-empty__title' : 'ios-empty__title'">{{ docTab() === 'OFFERTE' ? 'Nog geen offertes' : 'Nog geen facturen' }}</h2>
          <p [class]="desktop.active() ? 'wk-empty__text' : 'ios-empty__text'">Hier verschijnen de documenten voor je klanten.</p>
          <button [class]="desktop.active() ? 'wk-btn wk-btn--primary' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="startNew()">{{ docTab() === 'FACTUUR' ? 'Nieuwe factuur' : 'Nieuwe offerte' }}</button>
        </div>
      }
    </ng-template>

    <!-- A desk row: the customer with number · kind · day; under a container or split order the number leads. The linked
         documents sit in the row's tooltip. Drag left for the bin, right for the archive; hold, right-click or ⋯ for a menu. -->
    <ng-template #deskRow let-row let-nested="nested">
      @let status = statusOf(row);
      @let line = statusLineOf(row);
      @let mark = markOf(row.order.customerId);
      @let pay = docTab() === 'OFFERTE' ? null : paymentOf(row);
      <div class="swipe sl-swipe rg-line" role="none" [class.sl-swipe--nested]="nested"
           [animate.leave]="leavingId() === row.order.id ? 'mo-leave' : ''"
           [class.swipe--open]="rowOpenSide(row.order.id) === 'end'"
           [class.swipe--open-start]="rowOpenSide(row.order.id) === 'start'"
           [class.swipe--dragging]="draggingOrderId() === row.order.id"
           [style.--swipe-offset]="draggingOrderId() === row.order.id ? swipeOffset() + 'px' : null"
           (pointerdown)="notePointer($event)">
        @if (canArchive(row)) {
          <button class="swipe__archive" type="button" (click)="toggleArchive(row)"
                  [disabled]="rowsLocked() || archivingOrderId() !== null || containerDeletingId() !== null"
                  [attr.aria-label]="(row.order.archivedAt ? 'Terugzetten uit archief: ' : 'Archiveren: ') + documentLabelOf(row) + ' ' + salesNumberShort(row.order)">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M3 6h18v4H3z" /><path d="M5 10v9h14v-9" /><path d="M10 14h4" />
            </svg>
            <span>{{ row.order.archivedAt ? 'Terug' : 'Archief' }}</span>
          </button>
        }
        <a class="wk-tr wk-tr--link swipe__row rg-row" role="row" [routerLink]="['/sales', row.order.id]" [attr.data-turn-anchor]="'/sales/' + row.order.id"
           [attr.data-register-row]="row.order.id" [attr.data-tab-name]="customerName(row) + '\n' + salesNumber(row.order)" [attr.aria-selected]="panelRow() ? panelRow() === row : null" [attr.title]="rowTipOf(row)"
           appSalesMenu [appSalesMenuDisabled]="rowsLocked() || deletingOrderId() !== null || archivingOrderId() !== null || containerDeletingId() !== null"
           (salesMenu)="openRowMenu(null, row)" aria-haspopup="menu" aria-describedby="sales-menu-help"
           (pointerdown)="startSwipe($event, row)"
           (pointermove)="moveSwipe($event, row)"
           (pointerup)="finishSwipe($event, row)"
           (pointercancel)="cancelSwipe($event)"
           (wheel)="wheelSwipe($event, row)"
           (dragstart)="$event.preventDefault()"
           (keydown.space)="$event.preventDefault(); togglePreview(row)"
           (click)="blockWhenSwiped($event)">
          <span class="rg-who" role="cell">
            @if (nested) { <span class="rg-mark rg-mark--plain" aria-hidden="true"><app-icon name="document" [size]="15" /></span> }
            @else { <span class="rg-mark" aria-hidden="true" [style.--mark]="mark.color">{{ mark.initials }}</span> }
            <span class="rg-who__text">
              <b class="rg-name">{{ nested ? salesNumber(row.order) : customerLabel(row.order.customerId) }}</b>
              <span class="rg-sub rg-parts">@for (part of rowSubOf(row, nested).split(' · '); track $index) { <span>{{ $first ? '' : '· ' }}{{ part }}</span>
                @if ($first && channelCode(row.order.salesChannel) !== 'DIRECT' && !webOrder(row) && !(nested && partner(row.order))) { <span class="sl-tag sl-tag--channel">{{ channelLabel(row.order.salesChannel) }}</span> } }</span>
            </span>
          </span>
          <span class="rg-cell rg-load" role="cell"><ng-container *ngTemplateOutlet="inhoud; context: { $implicit: row }" /></span>
          <span class="rg-cell" role="cell">
            <span class="wk-pill" [class]="salesTone(status.cls)"><span class="wk-pill__dot" aria-hidden="true"></span>{{ status.label }}</span>
            <!-- A task and, as far as there is room, the status line in short. -->
            @if (rowTask(row); as task) {
              @let both = alwaysShown(line.shown);
              <span class="rg-sub rg-parts" [class.rg-parts--all]="both"><span class="rg-warn">{{ keepEuro(task) }}{{ both ? ' ·' : '' }}</span>@if (line.shown; as part) {
                <span [class]="part.cls ? 'sl-part ' + salesTone(part.cls) : ''">{{ both ? '' : '· ' }}{{ briefly(part.text) }}</span> }</span>
            } @else if (line.shown; as part) { <span class="rg-sub"><span class="sl-part" [class]="part.cls ? salesTone(part.cls) : ''">{{ part.text }}</span></span> }
          </span>
          @if (pay) {
            <span class="rg-cell rg-away" role="cell">
              @switch (pay.state) {
                @case ('open') {
                  <span class="rg-main" [class.rg-warn]="pay.overdue">{{ pay.openEur | eur }} open</span>
                  @if (pay.receivedEur > 0) { <span class="rg-sub">{{ pay.receivedEur | eur }} ontvangen</span> }
                }
                @case ('settled') { <span class="rg-main" [class.rg-ok]="pay.receivedEur > 0">{{ pay.receivedEur > 0 ? 'betaald' : 'niets open' }}</span> }
                @case ('credit') { @for (part of creditParts(row); track $index) { <span class="sl-credit" [class]="$first ? 'rg-main' : 'rg-sub'">{{ part }}</span> } }
                @default { <span class="rg-main rg-quiet">—</span> }
              }
              @if (row.creditedEur && !(pay.state === 'open' && pay.receivedEur > 0) && (pay.state === 'open' || pay.state === 'settled')) { <span class="rg-sub sl-credit">{{ row.creditedEur | eur }} gecrediteerd</span> }
            </span>
          }
          <span class="rg-cell rg-total" role="cell"><span [class.so-credit]="creditNoteRow(row)">{{ creditNoteRow(row) ? '− ' : '' }}{{ row.priced.totals.total | eur }}</span>@if (row.priced.validation.freightPricingIssue && !creditNoteRow(row)) { <small>excl. vracht</small> }
            @if (!creditNoteRow(row) && !partner(row.order) && row.priced.totals.marginPct; as margin) { <span class="rg-sub rg-margin">marge {{ margin | pct: 0 }}</span> }
            @switch (pay?.state) {
              @case ('open') { <span class="rg-sub rg-small" [class.rg-warn]="pay!.overdue">{{ pay!.openEur | eur }} open</span> }
              @case ('settled') { @if (pay!.receivedEur > 0) { <span class="rg-sub rg-small rg-ok">betaald</span> } }
              @case ('credit') { <span class="rg-sub rg-small sl-credit">{{ creditParts(row)[0] }}</span> }
            }</span>
          <span role="cell"></span>
        </a>
        <span class="rg-acts">
          <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon rg-look" type="button"
                  [attr.aria-label]="documentLabelOf(row) + ' ' + salesNumberShort(row.order) + ' in het zijpaneel tonen'" title="Zijpaneel (spatie)" (click)="togglePreview(row)"><app-icon name="eye" [size]="16" /></button>
          <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon" type="button" aria-haspopup="menu" [attr.aria-expanded]="rowMenu()?.row === row"
                  [attr.aria-label]="'Acties voor ' + documentLabelOf(row) + ' ' + salesNumberShort(row.order)" title="Acties (rechtermuisknop)" (click)="openRowMenu($event, row)"><app-icon name="more" [size]="16" /></button>
        </span>
        @if (canDelete(row)) {
          <button class="swipe__delete" type="button"
                  [disabled]="rowsLocked() || deletingOrderId() !== null || containerDeletingId() !== null"
                  [attr.aria-busy]="deletingOrderId() === row.order.id"
                  (click)="remove(row)"
                  [attr.aria-label]="documentLabelOf(row) + ' ' + salesNumberShort(row.order) + ' verwijderen'"
                  [title]="documentLabelOf(row) + ' verwijderen'">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
                 aria-hidden="true" focusable="false">
              <path d="M4 7h16" /><path d="M9 7V5h6v2" />
              <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
            </svg>
          </button>
        }
      </div>
    </ng-template>

    <!-- A phone row: the customer (the number under a container or split order), then number · day; the trail holds the
         total and one line: what is open, a tegoed, else the status. The rest sits in the menu's Openen hint. -->
    <ng-template #phoneRow let-row let-nested="nested">
      @let attn = rowAttention(row);
      @let status = statusOf(row);
      @let lines = phoneLinesOf(row);
      <div class="swipe sl-swipe" role="none" [class.sl-swipe--nested]="nested"
           [animate.leave]="leavingId() === row.order.id ? 'mo-leave' : ''"
           [class.swipe--open]="rowOpenSide(row.order.id) === 'end'"
           [class.swipe--open-start]="rowOpenSide(row.order.id) === 'start'"
           [class.swipe--dragging]="draggingOrderId() === row.order.id"
           [style.--swipe-offset]="draggingOrderId() === row.order.id ? swipeOffset() + 'px' : null">
        @if (canArchive(row)) {
          <button class="swipe__archive" type="button" (click)="toggleArchive(row)"
                  [disabled]="rowsLocked() || archivingOrderId() !== null || containerDeletingId() !== null"
                  [attr.aria-label]="(row.order.archivedAt ? 'Terugzetten uit archief: ' : 'Archiveren: ') + documentLabelOf(row) + ' ' + salesNumberShort(row.order)">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M3 6h18v4H3z" /><path d="M5 10v9h14v-9" /><path d="M10 14h4" />
            </svg>
            <span>{{ row.order.archivedAt ? 'Terug' : 'Archief' }}</span>
          </button>
        }
        <a class="ios-cell swipe__row sl-prow" [routerLink]="sideBySide() ? null : ['/sales', row.order.id]" [attr.data-turn-anchor]="'/sales/' + row.order.id"
           [class.register-selected]="sideBySide() && sideDetails()?.route?.[1] === row.order.id"
           [attr.aria-pressed]="sideBySide() ? sideDetails()?.route?.[1] === row.order.id : null"
           [attr.tabindex]="sideBySide() ? 0 : null" [attr.role]="sideBySide() ? 'button' : null"
           (keydown.enter)="sideBySide() && pickRow($event, row)" (keydown.space)="sideBySide() && pickRow($event, row)"
           appSalesMenu [appSalesMenuDisabled]="rowsLocked() || deletingOrderId() !== null || archivingOrderId() !== null || containerDeletingId() !== null"
           (salesMenu)="openRowMenu(null, row)" aria-haspopup="dialog" aria-describedby="sales-menu-help"
           (pointerdown)="startSwipe($event, row)"
           (pointermove)="moveSwipe($event, row)"
           (pointerup)="finishSwipe($event, row)"
           (pointercancel)="cancelSwipe($event)"
           (wheel)="wheelSwipe($event, row)"
           (dragstart)="$event.preventDefault()"
           (click)="pickRow($event, row)">
          <span class="ios-cell__body">
            <span class="sl-ptitle">{{ nested ? salesNumber(row.order) : customerLabel(row.order.customerId) }}</span>
            <span class="sl-psub sl-document-meta">
              <span>{{ rowSubOf(row, nested) }}@if (channelCode(row.order.salesChannel) !== 'DIRECT' && !webOrder(row) && !(nested && partner(row.order))) { <span class="sl-tag sl-tag--channel" [class.sr-only]="onlyWebsite()">{{ channelLabel(row.order.salesChannel) }}</span> }</span>
              @if (attn.length) {
                <span class="sr-only">{{ attn.length }} {{ attn.length === 1 ? 'actie' : 'acties' }}. {{ attn.join(' · ') }}</span>
                @if (attn[0] !== sharedAction()) {
                  <span aria-hidden="true" class="sl-pattn" [attr.title]="attn.join(' · ')">{{ keepEuro(attn[0]) }}@if (attn.length > 1) { <span class="sl-extra-tasks">+{{ attn.length - 1 }}</span> }</span>
                }
              }
            </span>
          </span>
          <span class="ios-cell__trail sl-ptrail">
            <span class="sl-ptotal" [class.so-credit]="creditNoteRow(row)">{{ creditNoteRow(row) ? '− ' : '' }}{{ trailEuro(row.priced.totals.total) }}</span>
            @if (row.priced.validation.freightPricingIssue && !creditNoteRow(row)) { <small class="warn-text">excl. vracht</small> }
            @switch (lines.trail.kind) {
              @case ('open') { <span class="sl-pline sl-pline--open" [class.sl-warn]="lines.trail.overdue">{{ lines.trail.text }}</span> }
              @case ('credit') { <span class="sl-pline sl-pline--wrap sl-credit">{{ lines.trail.text }}</span> }
              @default { <span class="wk-pill" [class]="salesTone(status.cls)">{{ status.label }}</span> }
            }
          </span>
        </a>
        @if (canDelete(row)) {
          <button class="swipe__delete" type="button"
                  [disabled]="rowsLocked() || deletingOrderId() !== null || containerDeletingId() !== null"
                  [attr.aria-busy]="deletingOrderId() === row.order.id"
                  (click)="remove(row)"
                  [attr.aria-label]="documentLabelOf(row) + ' ' + salesNumberShort(row.order) + ' verwijderen'"
                  [title]="documentLabelOf(row) + ' verwijderen'">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
                 aria-hidden="true" focusable="false">
              <path d="M4 7h16" /><path d="M9 7V5h6v2" />
              <path d="M6.5 7l1 13h9l1-13" /><path d="M10 11v6" /><path d="M14 11v6" />
            </svg>
          </button>
        }
      </div>
    </ng-template>

    <!-- The Inhoud column. A credit note says only what it holds: an amount-only note read "0 st · 0 regels · 1 bedrag". -->
    <ng-template #inhoud let-row>
      @if (creditNoteRow(row) || partner(row.order)) {
        <span class="rg-main rg-main--wrap">{{ inhoudText(row, true) || '—' }}</span>
      } @else {
        @let loose = row.order.loadMode === 'LOOSE_CARTONS';
        @let margin = row.priced.totals.marginPct;
        <span class="rg-main">{{ inhoudText(row) }}</span>
        @if (loose || margin) { <span class="rg-sub">@if (loose) { {{ row.priced.totals.cbm | cbm }} }@if (loose && margin) { · }@if (margin) { marge {{ margin | pct: 0 }} }</span> }
      }
    </ng-template>

    @if (docTab() === 'PARTNER') {
      <button class="fab fab--text" type="button" (click)="startNew()">Container kiezen</button>
    } @else {
      <app-quick-add [place]="docTab() === 'FACTUUR' ? 'invoices' : 'sales'" (create)="startNew()" />
    }

    @if (containerMenu(); as menuContainer) {
      <app-sales-container-menu [container]="menuContainer" [customerName]="customerName(menuContainer.rows[0])" [review]="desktop.active()"
        [facts]="containerHintOf(menuContainer)" [externalBusy]="deletingOrderId() !== null || archivingOrderId() !== null"
        (closed)="containerMenu.set(null)" (busyChange)="containerDeletingId.set($event ? menuContainer.purchaseOrderId : null)"
        (deleted)="containerDeleted($event)" />
    }
    <ng-template #registerTools>
      <app-order-register-tools [count]="ready() ? rows().length + ' van ' + pile().length : ''"
                                [settings]="register.settings()" [saved]="register.saved() !== null"
                                (settingsChange)="register.update($event)" (applySaved)="applyRegisterFilters()"
                                (saveCurrent)="saveRegisterFilters()" (removeSaved)="register.save(null)" />
    </ng-template>

    @if (preview(); as details) {
      <app-order-register-preview [data]="details" [phone]="!desktop.active()" (closed)="preview.set(null)" />
    }

    @if (containerPop(); as menu) {
      <app-context-menu class="sl-menu" [title]="'Partnercontainer ' + menu.container.purchaseOrderName" [items]="containerMenuItems(menu.container)" [anchor]="menu.anchor"
                        variant="ios" cancelLabel="Annuleren" (pick)="pickContainerMenu($event, menu.container)" (closed)="containerPop.set(null)" />
    }
    @if (rowMenu(); as menu) {
      <app-context-menu class="sl-menu" [title]="rowMenuTitle(menu.row)" [items]="rowMenuItems(menu.row)" [anchor]="menu.anchor"
                        variant="ios" cancelLabel="Annuleren" (pick)="pickRowMenu($event, menu.row)" (closed)="rowMenu.set(null)" />
    }

    <!-- The phone's Filters: the customer and, on Facturen, the open-only switch and the kind; the badge counts the choices made here. -->
    @if (filtersOpen()) {
      <app-sheet variant="ios" title="Filters" (closed)="filtersOpen.set(false)">
        <div body class="sl-fsheet">
          @if (ready()) { <p class="sl-fcount" aria-live="polite"><strong>{{ rows().length }}</strong> van {{ pile().length }} {{ pileWord() }}</p> }
          @if (docTab() === 'FACTUUR') {
            <section class="ios-section">
              <div class="ios-section__head"><h2>Facturen</h2></div>
              <div class="ios-group">
                <label class="ios-cell">
                  <span class="ios-cell__body"><span class="ios-cell__title">Alleen nog te ontvangen</span></span>
                  <input class="ios-switch" type="checkbox" role="switch" [checked]="outstandingOnly()" (change)="filterOutstanding($any($event.target).checked)" />
                </label>
              </div>
              <div class="ios-group sl-fdocs" role="radiogroup" aria-label="Facturen of creditnota’s">
                @for (option of docsOptions(); track option.id) {
                  <button class="ios-cell" type="button" role="radio" [attr.aria-checked]="docsFilter() === option.id" (click)="filterDocs(option.id)">
                    <span class="ios-cell__body"><span class="ios-cell__title">{{ option.label }}</span></span>
                    @if (ready()) { <span class="ios-cell__value">{{ option.count }}</span> }
                    @if (docsFilter() === option.id) { <app-icon class="ios-cell__tick" name="tick" [size]="18" /> }
                  </button>
                }
              </div>
            </section>
          }
          <section class="ios-section">
            <div class="ios-section__head"><h2>Klant</h2></div>
            <div class="ios-group">
              <app-customer-picker mode="cell" label="Filter op klant" clearLabel="Alle klanten"
                                   [customers]="customersWithOrders()" [value]="customerFilter()" [selectedLabel]="activeCustomerLabel()"
                                   (changed)="customerFilter.set($event)" (cleared)="customerFilter.set('')" />
            </div>
          </section>
        </div>
        <div foot style="display:contents">
          @if (sheetFilterCount()) { <button class="btn" type="button" (click)="clearSheetFilters()">Filters wissen</button> }
          <span class="spacer"></span>
          <button class="btn btn--primary" type="button" (click)="filtersOpen.set(false)">Klaar</button>
        </div>
      </app-sheet>
    }

    @if (splitRow(); as splitData) { <app-sales-split-sheet [view]="splitData" (busyChange)="splitBusy.set($event)" (saved)="splitSaved($event)" (closed)="closeSplit()" /> }

    @if (picking()) {
      <app-sheet [title]="newDocType() === 'FACTUUR' ? 'Nieuwe factuur' : 'Nieuwe offerte'" variant="ios"
                 (closed)="picking.set(false)">
        <div body class="sl-new">
          @if (loading()) {
            <app-skeleton kind="lines" [rows]="3" />
          } @else if (!addingCustomer()) {
            <div class="per-toggle doc-choice" role="group" aria-label="Documenttype">
              <button type="button" [class.on]="newDocType() === 'OFFERTE'"
                      (click)="newDocType.set('OFFERTE')">Offerte</button>
              <button type="button" [class.on]="newDocType() === 'FACTUUR'"
                      (click)="newDocType.set('FACTUUR')">Factuur</button>
            </div>
            @if (newDocType() === 'FACTUUR') {
              <p class="tiny muted" style="margin:-4px 0 10px">
                Meteen een factuur, zonder offerte vooraf — voor directe verkoop.
                Vanuit een geaccepteerde offerte maak je een factuur via de offerte zelf.
              </p>
            }
            @if (newDocType() === 'OFFERTE' && aiReady()) {
              <button class="sl-ai-way" type="button" (click)="startFromText()">
                <app-icon name="auto" [size]="16" />
                <span><b>Uit tekst of bestand</b><small>Plak een bestelling of mail, of kies een PDF of foto</small></span>
                <app-icon name="chevron-right" [size]="14" />
              </button>
            }
            <div class="field">
              <label class="req" for="so-customer">Klant</label>
              <app-customer-picker buttonId="so-customer" [customers]="customers()" [value]="chosen()"
                                         [disabled]="busy()" (changed)="selectCustomer($event)" />
            </div>
            <button class="btn btn--block" type="button" (click)="startAddCustomer()">
              + Klant staat er nog niet bij
            </button>
            <a class="sl-partner-link" routerLink="/purchasing" (click)="picking.set(false)">
              <app-icon name="purchase" [size]="17" />
              <span><b>Samen inkopen met een partner?</b><small>Kies de container om voorschot en slotfactuur te koppelen.</small></span>
              <app-icon name="chevron-right" [size]="14" />
            </a>
          } @else {
            <p class="legend"><b>*</b> verplicht — de rest kan je later aanvullen.</p>
            <div class="form-grid">
              <div class="field span-2">
                <label class="req" for="nc-company">Bedrijfsnaam</label>
                <input class="input" id="nc-company" [ngModel]="newCustomer().company"
                       (ngModelChange)="patchNew({ company: $event })" />
              </div>
              <div class="field">
                <label for="nc-contact">Contactpersoon <span class="opt"></span></label>
                <input class="input" id="nc-contact" [ngModel]="newCustomer().contact"
                       (ngModelChange)="patchNew({ contact: $event })" />
              </div>
              <div class="field">
                <label for="nc-email">E-mail <span class="opt"></span></label>
                <input class="input" id="nc-email" type="email" [ngModel]="newCustomer().email"
                       (ngModelChange)="patchNew({ email: $event })" />
                <span class="hint">Nodig zodra je de offerte wil versturen.</span>
              </div>
              <div class="field">
                <label class="req" for="nc-country">Land</label>
                <select class="select" id="nc-country" [ngModel]="newCustomer().countryCode"
                        (ngModelChange)="patchNew({ countryCode: $event })">
                  @for (country of countries(); track country.code) {
                    <option [value]="country.code">{{ country.name }}</option>
                  }
                </select>
              </div>
              <div class="field">
                <label class="req" for="nc-vat">BTW-nummer</label>
                <input class="input" id="nc-vat" [ngModel]="newCustomer().vatNumber" placeholder="bijv. BE0123456789"
                       (ngModelChange)="patchNew({ vatNumber: $event })" />
                @if (newVatCountryMismatch(); as mismatch) {
                  <span class="hint hint--warn">Landcode {{ mismatch.prefix }} in het BTW-nummer verschilt van het land ({{ mismatch.country }}). Opslaan mag; wij controleren het handmatig.</span>
                } @else {
                  <span class="hint">Verplicht. Klopt het niet met het land, dan controleren we het zelf na.</span>
                }
              </div>
              <div class="field">
                <label class="req" for="nc-language">Taal</label>
                <select class="select" id="nc-language" [ngModel]="newCustomer().language"
                        (ngModelChange)="patchNew({ language: $event })">
                  @for (language of languages; track language.code) {
                    <option [value]="language.code">{{ language.label }}</option>
                  }
                </select>
                <span class="hint">De offerte vertrekt in deze taal.</span>
              </div>
              <div class="field">
                <label for="nc-city">Stad <span class="opt"></span></label>
                <input class="input" id="nc-city" [ngModel]="newCustomer().city"
                       (ngModelChange)="patchNew({ city: $event })" />
              </div>
            </div>
          }
        </div>
        <div foot style="display:contents">
          @if (addingCustomer()) {
            <button class="btn" type="button" (click)="addingCustomer.set(false)">Terug</button>
            <button class="btn btn--primary" type="button" [disabled]="busy()"
                    (click)="saveNewCustomer()">Klant opslaan</button>
          } @else {
            <button class="btn" type="button" [disabled]="creating()"
                    (click)="picking.set(false)">Annuleren</button>
            <button class="btn btn--primary" type="button"
                    [disabled]="loading() || creating() || chosen() === null"
                    [attr.aria-busy]="creating()"
                    (click)="create()">
              {{ creating() ? 'Aanmaken…' : 'Openen' }}
            </button>
          }
        </div>
      </app-sheet>
    }

    <!-- Offerte uit tekst of bestand (AI in de ERP): its own chunk, fetched when the AI sheet is first opened. On immediate
         inside an @if, as app.ts and Mail use it: a 'when' trigger would add its runtime to the initial bundle. -->
    @if (fromText()) {
      @defer (on immediate) {
        <app-quote-from-text [customers]="customers()" [mail]="fromMail()" [shared]="fromShared()" (created)="textCreated($event)" (closed)="fromText.set(false); fromMail.set(null); fromShared.set(null)" />
      }
    }
  `,
  styles: `
    .swipe--dragging { user-select:none }
    .swipe--dragging .swipe__row { transform:translateX(var(--swipe-offset, 0px));transition:none }
    .swipe__row, .sales-container__toggle, .sl-phead { touch-action:pan-y }
    /* The long press opens the menu (the directive): no iOS callout or text selection on the way. */
    @media(pointer:coarse){[appSalesMenu]{-webkit-touch-callout:none;user-select:none}}
    .doc-choice { margin-bottom:12px }
    /* The AI way into a new quote: the rose tint and sparkle of the AI notes (shared/ai-fill-note.ts). */
    .sl-ai-way { display:flex; align-items:center; gap:10px; width:100%; min-height:52px; margin:0 0 12px; padding:8px 12px; border-radius:12px;
      border:1px solid color-mix(in srgb, var(--rose, #b5654f) 22%, transparent); background:color-mix(in srgb, var(--rose-soft, #fbeee9) 70%, transparent);
      color:var(--ink); font:inherit; text-align:left; cursor:pointer }
    .sl-ai-way > span { display:grid; gap:1px; flex:1; min-width:0 }
    .sl-ai-way b { font-size:14px }
    .sl-ai-way small { color:var(--ink-2); font-size:12px; line-height:1.35 }
    .sl-ai-way app-icon { flex:none; color:var(--rose, currentColor) }
    .sl-ai-way app-icon:last-child { color:var(--muted) }
  `,
})
export class SalesList {
  readonly register = new OrderRegister('enrosed.studio.sales', salesRegisterFilters);
  readonly preview = signal<RegisterPreview | null>(null);

  saveRegisterFilters(): void {
    this.register.save({
      query: this.query(), customer: this.customerFilter(), docs: this.docsFilter(),
      attention: this.attentionOnly(), website: this.websiteOnly(), open: this.outstandingOnly(),
    });
    this.ui.toast('Filters bewaard');
  }

  applyRegisterFilters(): void {
    const saved = this.register.saved();
    if (!saved) return;
    this.query.set(saved.query);
    this.customerFilter.set(saved.customer);
    this.docsFilter.set(this.docTab() === 'FACTUUR' ? saved.docs : 'all');
    this.attentionOnly.set(saved.attention);
    this.websiteOnly.set(this.docTab() === 'OFFERTE' && saved.website);
    this.outstandingOnly.set(this.docTab() === 'FACTUUR' && saved.open);
    this.rememberNavigation();
  }

  private readonly canvas = inject(DuoCanvas);
  private readonly hosted = inject(HostBridge).present;
  readonly compactHeading = computed(() => !this.hosted && !!this.canvas.pose());
  private readonly selectedOrderId = signal<number | null>(null);
  readonly sideBySide = computed(() => this.canvas.pose() === 'side');
  readonly sideOrder = computed(() => {
    if (!this.sideBySide() && !this.panelOpen()) return null;
    const rowsOf = (section: SalesSection) => section.entries.flatMap(entry => entry.kind === 'DOCUMENT' ? [entry.row] : entry.rows);
    const visible = this.sections().flatMap(rowsOf);
    const first = this.panelOpen() ? this.sections().find(section => !this.folded(section)) : undefined;
    return visible.find(item => item.order.id === this.selectedOrderId()) ?? (first && rowsOf(first)[0]) ?? visible[0] ?? null;
  });
  readonly sideDetails = computed(() => {
    const row = this.sideOrder();
    return row ? this.orderDetails(row) : null;
  });

  pickRow(event: Event, row: SalesOrderView): void {
    this.blockWhenSwiped(event);
    if (event.defaultPrevented || !this.sideBySide()) return;
    event.preventDefault();
    this.selectedOrderId.set(row.order.id);
  }

  /** The desk shows a row in the side panel, the phone in a sheet. */
  showPreview(row: SalesOrderView): void {
    if (!this.desktop.active()) { this.preview.set(this.orderDetails(row)); return; }
    this.selectOrder(row.order.id);
    this.showPanel(true);
  }
  /** The space bar and the eye: once more closes it. */
  togglePreview(row: SalesOrderView): void {
    if (this.panelRow() === row) this.closePanel();
    else this.showPreview(row);
  }

  private selectOrder(id: number): void {
    this.openRow.set(null);
    this.selectedOrderId.set(id);
  }

  /* ---- the desk's side panel (order-register.ts: rowsFillPanel) */
  private readonly drawer = viewChild('drawer', { read: ElementRef<HTMLElement> });
  private readonly pageWidth = elementWidth(() => this.host.nativeElement);
  readonly docked = computed(() => this.pageWidth() >= REGISTER_DOCK_MIN_PX);
  /** Beside a wide sidebar the title, four tabs, the search and Nieuw do not fit on one row. */
  readonly twoRows = computed(() => this.desktop.active() && this.pageWidth() > 0 && this.pageWidth() < REGISTER_ONE_ROW_MIN_PX);
  readonly panelOpen = computed(() => this.desktop.active() && this.register.panelOpen(this.docked()));
  readonly panelRow = computed(() => this.panelOpen() ? this.sideOrder() : null);
  showPanel(open: boolean): void { this.register.setPanel(open, this.docked()); }
  closePanel(): void { this.showPanel(false); }

  private orderDetails(row: SalesOrderView): RegisterPreview | null {
    const state = this.statusLineOf(row);
    const total = new EurPipe().transform(row.priced.totals.total);
    const payment = this.paymentOf(row);
    const paymentDetails = this.phoneMoneyFacts(row);
    if (payment.state === 'open' && !roundedAway(payment.openEur)) paymentDetails.unshift(new EurPipe().transform(payment.openEur) + ' open');
    if (payment.state === 'credit') paymentDetails.unshift(this.creditParts(row).join(' · '));
    /* On the desk the pill in the head says the status, and no line repeats another. */
    const desk = this.desktop.active();
    const standing = [desk ? null : statusOf(row).label, state.shown?.text, state.rest].filter(this.isText);
    const paid = desk ? paymentDetails.filter((text) => !standing.includes(text)) : paymentDetails;
    return {
      title: this.rowMenuTitle(row),
      subtitle: this.rowTitleOf(row),
      route: ['/sales', row.order.id],
      facts: [
        ...(standing.length ? [{ label: 'Status', value: wholeParts(standing.join(' · ')) }] : []),
        { label: 'Inhoud', value: wholeParts(this.inhoudText(row, true)) || '—' },
        { label: 'Totaal excl. btw', value: (this.creditNoteRow(row) ? '− ' : '') + total },
        ...(paid.length ? [{ label: 'Betaling', value: wholeParts(paid.join(' · ')) }] : []),
      ],
      attention: this.rowAttention(row),
    };
  }

  /** A concept invoice or credit note has no number until it leaves. */
  readonly salesNumber = salesNumber;
  readonly salesNumberShort = salesNumberShort;
  readonly splitRow = signal<SalesOrderView | null>(null);
  readonly splitBusy = signal(false);
  readonly splitBlockReason = salesSplitBlockReason;
  readonly fulfillmentStatus = fulfillmentStatusOf;
  unavailableCount(row: SalesOrderView): number {
    return (row.order.lines ?? []).filter(line => line.unavailable === true).length;
  }
  openSplit(row: SalesOrderView): void {
    if (this.rowsLocked() || this.splitBusy() || this.splitBlockReason(row)) return;
    this.rowMenu.set(null); this.openRow.set(null); this.splitRow.set(row);
  }
  closeSplit(): void { if (!this.splitBusy()) { this.splitRow.set(null); void this.load(); } }
  canDeactivate(): boolean { return !this.splitBusy(); }
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.splitBusy()) return;
    event.preventDefault(); event.returnValue = '';
  }
  async splitSaved(result: SalesSplitResult): Promise<void> {
    this.splitBusy.set(false);
    this.splitRow.set(null);
    this.expandedGroups.update(keys => new Set([...keys, `split-${result.groupId}-${result.current.order.customerId ?? 'unknown'}`]));
    this.ui.toast(`Order gesplitst · ${salesNumber(result.later.order)} voor de nalevering`);
    void this.work.refresh(true);
    await this.load();
  }

  private readonly sales = inject(SalesApi);
  private readonly lists = inject(ErpLists);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly ui = inject(Ui);
  private readonly work = inject(WorkQueue);
  private readonly workspace = inject(Workspace);
  private readonly auth = inject(Auth);
  readonly desktop = inject(DesktopViewport);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');

  readonly docTab = signal<SalesTab>('OFFERTE');

  /** The native host's chrome: the '+' (Order, or Container kiezen on Partners) and the section's title menu. */
  readonly hostPage = computed<HostPageInput>(() => ({
    accessory: this.docTab() === 'PARTNER'
      ? { id: 'startNew', label: 'Container kiezen', icon: 'purchase' }
      : { id: 'startNew', label: 'Order', icon: 'plus', prominent: true },
    titleMenu: 'auto',
  }));

  hostAction(event: HostActionEvent): void {
    if (event.id === 'startNew') this.startNew();
  }
  readonly outstandingOnly = signal(false);
  /** Facturen tab: everything, invoices only, or credit notes only (query param docs). */
  readonly docsFilter = signal<SalesDocsFilter>('all');
  readonly partner = isPartnerDocument;
  /** The pallets a row ships on: its hand layout's, else the automatic count. */
  readonly shippedPallets = shippedPallets;

  /** "pallet" or "pallets"; "kar" or "karren" for a row on the Deense kar. */
  loadNoun(row: SalesOrderView, count: number): string {
    return carrierNoun(count, carrierWords(row.order.palletProfile));
  }
  readonly creditNoteRow = (row: SalesOrderView): boolean => isCreditNote(row.order);
  readonly creditReason = (row: SalesOrderView): string => creditReasonLabel(row.order.creditReason);
  /** What a credit note still holds ('€ 100,00 tegoed' or 'afgehandeld'), then what was offset and paid back. */
  creditParts(row: SalesOrderView): string[] {
    const settlement = creditNoteSettlement(row.paymentSummary, row.order.status);
    const eur = (value: number) => new EurPipe().transform(value);
    if (['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(row.order.status)) return [`${eur(settlement.tegoedEur)} vervallen`];
    const parts = [settlement.openEur > 0 ? `${eur(settlement.openEur)} tegoed` : 'afgehandeld'];
    if (settlement.offsetEur > 0) parts.push(`${eur(settlement.offsetEur)} verrekend`);
    if (settlement.refundedEur > 0) parts.push(`${eur(settlement.refundedEur)} terugbetaald`);
    return parts;
  }
  readonly alwaysShown = alwaysShown;
  readonly docsCounts = computed(() => {
    const rows = this.inTab();
    const cn = rows.filter((row) => isCreditNote(row.order)).length;
    return { f: rows.length - cn, cn };
  });
  filterDocs(value: SalesDocsFilter): void {
    this.docsFilter.set(value);
    this.openRow.set(null);
    this.rememberNavigation();
  }
  readonly newDocType = signal<'OFFERTE' | 'FACTUUR'>('OFFERTE');
  /** Offertes: only the website queue (the Website tile). */
  readonly websiteOnly = signal(false);

  /** One row shows an action at a time; a committed delete still asks for confirmation. */
  readonly openRow = signal<{ id: number; side: RowSwipeSide } | null>(null);
  readonly draggingOrderId = signal<number | null>(null);
  readonly swipeOffset = signal(0);
  readonly deletingOrderId = signal<number | null>(null);
  readonly archivingOrderId = signal<number | null>(null);
  /** The sheet of a partner container: its actions on the phone, only the deletion on the desk. */
  readonly containerMenu = signal<SalesContainerGroup | null>(null);
  /** The desk menu of a partner container, at the pointer like the row menu. */
  readonly containerPop = signal<{ container: SalesContainerGroup; anchor: MenuPoint | null } | null>(null);
  readonly containerDeletingId = signal<number | null>(null);
  private loadVersion = 0;
  /** The row whose menu is open (⋯, a long press, a right-click or Shift+F10), and where it opens on a desk. */
  readonly rowMenu = signal<{ row: SalesOrderView; anchor: MenuPoint | null } | null>(null);
  /** The row that is being archived or deleted: only that one leaves with a motion. */
  readonly leavingId = signal<number | null>(null);
  private lastPointer: (MenuPoint & { at: number }) | null = null;
  private swipeHandled = false;
  private pointerSwipe: { pointerId: number; orderId: number; startX: number; startY: number;
    startOffset: number; horizontal: boolean; row: HTMLElement } | null = null;
  private swipeResetTimer: ReturnType<typeof setTimeout> | null = null;
  private wheelTotal = 0;
  private wheelOrderId: number | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | null = null;

  rowOpenSide(id: number): RowSwipeSide | null {
    const open = this.openRow();
    return open !== null && open.id === id ? open.side : null;
  }

  switchTab(tab: SalesTab): void {
    if (this.docTab() === tab) return;
    this.docTab.set(tab);
    this.attentionOnly.set(false);
    this.websiteOnly.set(false);
    this.outstandingOnly.set(false);
    this.docsFilter.set('all');
    this.openRow.set(null);
    this.expandedGroups.set(new Set());
    this.rememberNavigation();
  }

  filterOutstanding(value: boolean): void {
    this.outstandingOnly.set(value);
    this.rememberNavigation();
  }

  /** What the list shows beside its address, for the browser history and its tab (WorkspaceTabs); never in storage. */
  tabState(): Record<string, unknown> {
    return { salesList: { owner: this.auth.username(), tab: this.docTab(), search: this.query(), customer: this.customerFilter(),
      attention: this.attentionOnly(), website: this.websiteOnly(), id: this.selectedOrderId() } };
  }

  /** The tab and its address filters; scope is no longer written (the Partners tab replaced it). */
  private rememberNavigation(): void {
    void this.router.navigate([], { relativeTo: this.route, state: this.desktop.active() ? this.tabState() : undefined, queryParams: { scope: null, tab: this.docTab(), payment: this.outstandingOnly() ? 'open' : null, docs: this.docTab() === 'FACTUUR' && this.docsFilter() !== 'all' ? this.docsFilter() : null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** Per tab: its documents; on Partners its containers (and loose documents), the rows that tab shows. */
  readonly documentCounts = computed(() => {
    const byDocument = this.rowsByDocument();
    return { OFFERTE: byDocument.OFFERTE.length, FACTUUR: byDocument.FACTUUR.length,
      PARTNER: groupSalesInvoices(byDocument.PARTNER).length, ARCHIEF: byDocument.ARCHIEF.length };
  });

  /**
   * Rows of the active tab, before search and filters. `withArchive` adds the archive's documents of the tab's kind
   * (Facturen: regular invoices and credit notes; Partners: partner documents): Nog te ontvangen shows them when open.
   */
  private inTab(withArchive = this.outstandingOnly()): SalesOrderView[] {
    const grouped = this.rowsByDocument();
    const tab = this.docTab();
    if (withArchive && tab === 'FACTUUR') {
      /* Nog te ontvangen is all money still to come, partner invoices included: the same sum as Vandaag's Te ontvangen. */
      const invoice = (row: SalesOrderView) => (row.order.docType ?? 'OFFERTE') !== 'OFFERTE';
      return [...grouped.FACTUUR, ...grouped.PARTNER.filter(invoice), ...grouped.ARCHIEF.filter(invoice)];
    }
    if (withArchive && tab === 'PARTNER') return [...grouped.PARTNER, ...grouped.ARCHIEF.filter((row) => isPartnerDocument(row.order))];
    return grouped[tab];
  }

  /** The amber under-row line, inkoop-style: everything still waiting on us. */
  attention = (row: SalesOrderView): string[] | null => {
    const items: string[] = [];
    if (isCreditNote(row.order)) {
      if (!['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(row.order.status) && invoiceReceivable(row).creditEur > 0) items.push('Tegoed af te handelen');
      return items.length ? items : null;
    }
    const fullyCredited = this.fullyCredited(row);
    /* An invoice from the partner's meldingen ships nothing: its stock left with them (shipsViaReports). */
    const task = this.todo(row.order, row.awaitingResend, fullyCredited, isAdvanceBillingInvoice(row) || shipsViaReports(row), row.priced.lines);
    if (task) items.push(task);
    /* An overdue invoice already reads "Betaling opvolgen"; no second label. A fully credited one has nothing left to chase. */
    if (!fullyCredited && this.overdue(row.order) && !items.includes('Betaling opvolgen')) items.push('Vervallen');
    return items.length ? items : null;
  };

  /** The credit notes took the whole claim back: nothing to ship or chase any more. */
  fullyCredited(row: SalesOrderView): boolean {
    const total = Math.abs(row.paymentSummary?.invoiceTotalEur ?? row.priced.totals.totalInclVat);
    return (row.creditedEur ?? 0) > 0 && total > 0 && row.creditedEur! >= total - 0.005;
  }
  overdue(order: SalesOrder): boolean {
    return invoiceOverdue(order, todayIso());
  }
  readonly query = signal('');
  readonly picking = signal(false);
  /** Offerte uit tekst of bestand: its sheet is open (quote-from-text.ts). */
  readonly fromText = signal(false);
  /** Offerte maken from Mail (B6, `?nieuw=tekst&mail=<messageId>`): the sheet reads that mail and its customer itself. */
  readonly fromMail = signal<number | null>(null);
  /** Offerte maken from Gedeeld (`?nieuw=tekst&gedeeld=<item>`): the shared item whose file the sheet reads. */
  readonly fromShared = signal<number | null>(null);
  private readonly aiAvailability = inject(ErpAiAvailability);
  /** The AI way shows in the new-order sheet once the server says it can ask Claude. */
  readonly aiReady = computed(() => this.aiAvailability.available() === true);
  readonly chosen = signal<number | null>(null);
  readonly creating = signal(false);
  readonly loading = signal(true);
  /** The rows are not (yet) the server's answer to the last load: drawn from a copy, or that refresh failed. */
  private readonly unconfirmed = signal(false);
  /** Row actions (archive, delete, split, menus) wait for a fresh answer, also after a refused refresh. */
  readonly rowsLocked = computed(() => this.loading() || this.unconfirmed());
  readonly loadError = signal<string | null>(null);

  readonly all = signal<SalesOrderView[]>([]);
  readonly customers = signal<Customer[]>([]);
  private readonly customerById = computed(() =>
    new Map(this.customers().map((customer) => [customer.id, customer])));
  /** Offertes and Facturen: regular sales; Partners: the partner documents; Archief: everything archived. */
  private readonly rowsByDocument = computed(() => {
    const byTab: Record<SalesTab, SalesOrderView[]> = { OFFERTE: [], FACTUUR: [], PARTNER: [], ARCHIEF: [] };
    for (const row of this.all()) {
      if (row.order.archivedAt) byTab.ARCHIEF.push(row);
      else if (isPartnerDocument(row.order)) byTab.PARTNER.push(row);
      else byTab[(row.order.docType ?? 'OFFERTE') !== 'OFFERTE' ? 'FACTUUR' : 'OFFERTE'].push(row);
    }
    return byTab;
  });
  readonly languages = LANGUAGES;
  readonly countries = signal<Country[]>([]);

  /* Add a customer quickly without leaving the screen. */
  readonly addingCustomer = signal(false);
  readonly busy = signal(false);
  readonly newCustomer = signal<Customer>(blankCustomer('BE'));

  constructor() {
    drawerUnderHeader(this.drawer);
    rowsFillPanel({
      open: () => this.panelOpen(), show: (id) => this.selectOrder(id),
      openDocument: (id) => void this.router.navigate(['/sales', id]),
    });
    const query = this.route.snapshot.queryParamMap;
    this.readAddress(query);
    /* The search and filters that are not in the address: Terug from an order, or its tab, shows the list as he left it. */
    const kept = history.state?.salesList;
    if (kept && !query.has('q') && kept.owner === this.auth.username()) {
      // The menu's plain /sales can lead back to a list that stood on Facturen: the search belongs to that tab.
      if (kept.tab && !query.has('tab')) this.docTab.set(kept.tab);
      this.query.set(kept.search);
      this.customerFilter.set(kept.customer);
      this.attentionOnly.set(kept.attention);
      this.websiteOnly.set(kept.website);
      this.selectedOrderId.set(kept.id);
    }
    effect(() => {
      const state = this.tabState();
      if (this.desktop.active() && this.router.url.startsWith('/sales')) history.replaceState({ ...history.state, ...state }, '');
    });
    /* A query-only navigation reuses this list. The native host's open of /sales?… onto it (a search hand-off, the Vandaag
       widget's Facturen › Openstaand, the root of 'Nieuwe order'; host-bridge-impl marks it nav 'replace') reads the
       address again, on a list as a fresh open shows it, before the page goes out again. The web's own query changes
       (rememberNavigation, the q leaving the address) carry no such marker. */
    this.route.queryParamMap.pipe(
      filter((_, index) => index > 0 && (this.router.currentNavigation()?.extras.info as { nav?: string } | undefined)?.nav === 'replace'),
      takeUntilDestroyed(),
    ).subscribe((params) => {
      this.attentionOnly.set(false);
      this.customerFilter.set('');
      this.websiteOnly.set(false);
      this.outstandingOnly.set(false);
      this.docsFilter.set('all');
      this.docTab.set('OFFERTE');
      this.openRow.set(null);
      this.expandedGroups.set(new Set());
      this.readAddress(params);
    });
    /* Before the first load answers: the folds of this device (not in load(), which also runs after every change). */
    this.restoreFolds();
    if (typeof matchMedia === 'function') {
      const destroyRef = inject(DestroyRef);
      for (const [query, target] of [['(max-width: 1100px)', this.compactBar], ['(max-width: 389px)', this.smallPhone]] as const) {
        const media = matchMedia(query);
        const follow = (): void => target.set(media.matches);
        follow();
        media.addEventListener('change', follow);
        destroyRef.onDestroy(() => media.removeEventListener('change', follow));
      }
    }
    void this.work.refresh();
    void this.load();
    /* Before Nieuw is pressed, so the AI way is in the new-order sheet from its first frame (one GET per session once yes). */
    void this.aiAvailability.check();
    // Both the home shortcut and the command menu can open a sheet on this mounted list.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => this.openRequestedOrder(params));
  }

  private openRequestedOrder(query: ParamMap): void {
    const fresh = query.get('nieuw');
    if (fresh === '1' || fresh === 'tekst') {
      const mail = Number(query.get('mail'));
      this.fromMail.set(fresh === 'tekst' && Number.isSafeInteger(mail) && mail > 0 ? mail : null);
      /* Offerte maken from Gedeeld (`?nieuw=tekst&gedeeld=<item>`): the sheet reads the shared file, the customer preselected. */
      const shared = Number(query.get('gedeeld'));
      this.fromShared.set(fresh === 'tekst' && Number.isSafeInteger(shared) && shared > 0 ? shared : null);
      void this.router.navigate([], { queryParams: { nieuw: null, q: null, mail: null, gedeeld: null }, queryParamsHandling: 'merge', replaceUrl: true, relativeTo: this.route });
      /* 'tekst' (Offerte uit tekst on the home's '+') opens the AI sheet at once. */
      if (fresh === 'tekst') this.startFromText();
      else this.startNew();
    }
  }

  /**
   * The address's search and filters: q, scope, tab, payment=open, docs. A q is read once and then leaves the address
   * (as ?nieuw=1 does), so Terug from an order, a tab switch's merge or a second hand-off of the same text never brings
   * back a search that was cleared or retyped since.
   */
  private readAddress(query: ParamMap): void {
    this.query.set(query.get('q')?.slice(0, 200) ?? '');
    const tab = tabOfAddress(query.get('tab'), query.get('scope'));
    if (tab) this.docTab.set(tab);
    /* Nog te ontvangen and the kind belong to Facturen; an old partner link (scope=PARTNER) stays on Partners. */
    if (this.docTab() !== 'PARTNER' && this.docTab() !== 'ARCHIEF') {
      if (query.get('payment') === 'open') { this.docTab.set('FACTUUR'); this.outstandingOnly.set(true); }
      const docs = query.get('docs');
      if (docs === 'f' || docs === 'cn') { this.docTab.set('FACTUUR'); this.docsFilter.set(docs); }
    }
    if (query.has('q')) {
      void this.router.navigate([], { relativeTo: this.route, state: this.desktop.active() ? this.tabState() : undefined,
        queryParams: { q: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  async load(): Promise<void> {
    if (this.loading() && this.all().length) return;
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.unconfirmed.set(true);
    this.loadError.set(null);
    try {
      /* A copy from earlier in this session draws at once (erp-lists.ts); row actions wait for the server (rowsLocked). */
      const orders = this.lists.read('salesOrders');
      const customers = this.lists.read('customers');
      const countries = this.lists.read('countries');
      const drew = !this.all().length && !!orders.stale && !!customers.stale && !!countries.stale;
      if (drew) {
        this.all.set(orders.stale!);
        this.customers.set(customers.stale!);
        this.countries.set(countries.stale!);
      }
      const [freshOrders, freshCustomers, freshCountries] = await Promise.all([orders.answer, customers.answer, countries.answer]);
      if (version !== this.loadVersion) return;
      if (!drew || freshOrders.changed) this.all.set(freshOrders.value);
      if (!drew || freshCustomers.changed) this.customers.set(freshCustomers.value);
      if (!drew || freshCountries.changed) this.countries.set(freshCountries.value);
      this.unconfirmed.set(false);
      const customerRows = this.customers();
      const selected = this.chosen();
      this.chosen.set(customerRows.some((customer) => customer.id === selected)
        ? selected : customerRows[0]?.id ?? null);
      /* The user may already be in the new-order sheet; now the real
         decision can be made. */
      if (this.picking() && !customerRows.length) {
        this.addingCustomer.set(true);
        this.startAddCustomer();
      }
    } catch (failure: unknown) {
      if (version !== this.loadVersion) return;
      this.loadError.set(messageOf(
        failure,
        'Controleer de verbinding met Enrosed en probeer opnieuw.',
      ));
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  startAddCustomer(): void {
    /* Klanten's defaults (Vooruitbetaling, BE first), so a customer made here matches one made there. */
    this.newCustomer.set(blankCustomer(defaultCustomerCountry(this.countries().map((country) => country.code)) || 'BE'));
    this.addingCustomer.set(true);
  }

  readonly newVatCountryMismatch = computed(() =>
    vatCountryMismatch(this.newCustomer().vatNumber, this.newCustomer().countryCode));

  patchNew(changes: Partial<Customer>): void {
    this.newCustomer.update((customer) => ({ ...customer, ...changes }));
  }

  /** Saves the new customer and selects them for this order right away. */
  async saveNewCustomer(): Promise<void> {
    if (this.busy()) return;
    if (!this.newCustomer().company.trim()) {
      this.ui.toast('Bedrijfsnaam is verplicht', 'err');
      document.getElementById('nc-company')?.focus();
      return;
    }
    /* The server refuses a customer without a VAT number: the same check as Klanten. */
    if (vatNumberMissing(this.newCustomer().vatNumber)) {
      this.ui.toast(VAT_REQUIRED_MESSAGE, 'err');
      setTimeout(() => document.getElementById('nc-vat')?.focus(), 100);
      return;
    }
    this.busy.set(true);
    try {
      const saved = await this.sales.createCustomer(this.newCustomer());
      this.customers.update((list) => [...list, saved]);
      this.chosen.set(saved.id);
      this.addingCustomer.set(false);
      this.ui.toast(`${saved.company} toegevoegd`);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Klant opslaan mislukt'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  /** The tab's documents after the Facturen / Creditnota's choice: the m of 'n van m' (with 'Nog te ontvangen' the archive's open ones too). */
  readonly pile = computed(() => this.ofDocs(this.inTab()));
  /** The Facturen / Creditnota's choice over `documents`. */
  private ofDocs(documents: SalesOrderView[]): SalesOrderView[] {
    const docs = this.docTab() === 'FACTUUR' ? this.docsFilter() : 'all';
    return docs === 'all' ? documents : documents.filter((row) => isCreditNote(row.order) === (docs === 'cn'));
  }

  /** Every filter but the tiles' (Actie vereist, Website): what the tiles count, so their counts follow the search. */
  readonly searched = computed(() => {
    const keep = this.narrowing(this.inTab(), this.outstandingOnly());
    return this.pile().filter(keep);
  });

  /**
   * Every filter but the tiles' as one test: the customer, Nog te
   * ontvangen (`outstanding`) and the search, which also finds a container by the names its `documents` carry.
   */
  private narrowing(documents: readonly SalesOrderView[], outstanding: boolean): (row: SalesOrderView) => boolean {
    const customer = this.customerFilter();
    const query = this.query().trim();
    // A container is found by our own name and by its PO number: the server's live fields, else the advance's cargo snapshot.
    const containerOf = (row: SalesOrderView): number | null =>
      (isPartnerDocument(row.order) ? row.order.partnerPurchaseOrderId : row.order.sourcePurchaseOrderId) ?? null;
    const purchaseNames = new Map<number, Set<string>>();
    for (const row of documents) {
      const purchaseId = containerOf(row);
      if (purchaseId == null) continue;
      const contents = row.advanceContents;
      const names = [row.partnerContainerName, row.partnerContainerNumber,
        contents?.purchaseOrderId === purchaseId ? contents.purchaseOrderNumber : null]
        .map((name) => name?.trim() ?? '').filter((name) => !!name);
      if (!names.length) continue;
      const known = purchaseNames.get(purchaseId) ?? new Set<string>();
      names.forEach((name) => known.add(name));
      purchaseNames.set(purchaseId, known);
    }
    return (row) => {
      const credit = isCreditNote(row.order);
      if (outstanding && (['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(row.order.status)
          || (credit ? invoiceReceivable(row).creditEur <= 0 : invoiceReceivable(row).remainingEur <= 0))) return false;
      if (customer !== '' && row.order.customerId !== customer) return false;
      if (!query) return true;
      const purchaseId = containerOf(row);
      const names = purchaseId != null ? purchaseNames.get(purchaseId) : undefined;
      const container = purchaseId != null
        ? names ? [...names].join(' ') : `Inkoop #${purchaseId}`
        : '';
      /* Every word must occur, accents folded: 'cafe 2026' finds Café Brel's ENR-2026-0041. */
      return matchesWords(this.customerName(row) + ' ' + salesNumber(row.order) + ' ' + container + ' ' + (row.creditedInvoiceNumber ?? '') + ' '
        + (row.creditNotes ?? []).map((note) => note.number).join(' ') + ' ' + referenceSearchText(row.order.structuredReference), query);
    };
  }

  /** The shown documents: the search and the filters, then the pressed tile (Actie vereist, Website). */
  readonly rows = computed(() => this.searched().filter((row) => this.tileKeeps(row)));
  /** Actie vereist and Website let the row through. */
  private tileKeeps(row: SalesOrderView): boolean {
    return (!this.attentionOnly() || this.needsAction(row)) && (!this.websiteOnly() || this.inWebsiteQueue(row));
  }

  /**
   * The open documents the tiles read, without a tile's filter. On Facturen (and Partners) the archive's open invoices
   * and credit notes count too: Home and Kosten & bank count them (receivableTotals has no archive filter), so the list
   * never reads less open than they do. These are exactly the rows Nog te ontvangen shows.
   */
  private readonly openBase = computed(() => {
    if (this.docTab() !== 'FACTUUR' && this.docTab() !== 'PARTNER') return this.searched();
    const documents = this.inTab(true);
    const keep = this.narrowing(documents, true);
    return this.ofDocs(documents).filter(keep);
  });
  /** The same with the pressed tile: what the phone caption reads. */
  private readonly moneyRows = computed(() => this.openBase().filter((row) => this.tileKeeps(row)));

  /** Filtering stays per document; newest first, then containers and split orders gather their members, then the sections. */
  readonly sections = computed<SalesSection[]>(() => {
    const entries = groupSalesInvoices([...this.rows()].sort(newestFirst), (row) => this.needsAction(row));
    const grouped = buildSections(this.docTab(), entries, (row) => this.sectionOf(row), invoiceReceivable, todayIso());
    if (this.register.settings().grouped) {
      return grouped.map(section => ({ ...section, entries: this.sortRegisterEntries(section.entries) }));
    }
    const first = grouped[0];
    return first ? [{ ...first, label: this.tabLabel(), entries: this.sortRegisterEntries(entries) }] : [];
  });
  private sortRegisterEntries(entries: SalesListEntry[]): SalesListEntry[] {
    return this.register.sorted(entries, entry => {
      const row = entry.kind === 'DOCUMENT' ? entry.row : entry.rows.reduce((latest, item) => newestFirst(latest, item) <= 0 ? latest : item);
      return {
        name: entry.kind === 'PARTNER_CONTAINER' ? entry.purchaseOrderName : this.customerLabel(row.order.customerId),
        date: row.order.orderDate ?? '',
        amount: entry.kind === 'DOCUMENT' ? (this.creditNoteRow(row) ? -1 : 1) * row.priced.totals.total : entry.summary.totalEur,
        due: entry.kind === 'DOCUMENT' ? this.paymentOf(row).openEur : entry.kind === 'PARTNER_CONTAINER' ? entry.summary.remainingEur
          : entry.rows.reduce((sum, item) => sum + this.paymentOf(item).openEur, 0),
      };
    });
  }
  /** Where a row stands on the active tab. */
  private sectionOf(row: SalesOrderView): SectionKey {
    const tab = this.docTab();
    if (tab === 'ARCHIEF') return archiveSection(row.order, isPartnerDocument(row.order));
    if (tab === 'OFFERTE') return offerSection(row.order, { needsAction: this.needsAction(row), website: this.inWebsiteQueue(row) });
    return invoiceSection(row.order, this.paymentOf(row));
  }
  /** The website queue on Offertes: requests nobody looked at and orders the customer can still change, not closed or invoiced. */
  inWebsiteQueue(row: SalesOrderView): boolean {
    return (row.order.docType ?? 'OFFERTE') === 'OFFERTE' && !row.invoicedAsId && !['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(row.order.status)
      && (countsAsNewWebsiteItem(row) || customerCanStillChange(row));
  }
  readonly expandedGroups = signal<ReadonlySet<string>>(new Set());

  groupOpen(key: string): boolean { return this.expandedGroups().has(key); }
  /** The document in the side panel lies in this folded row. */
  holdsPicked(entry: SalesContainerGroup | SalesSplitGroup): boolean {
    const row = this.panelRow();
    return !!row && !this.groupOpen(entry.key) && entry.rows.includes(row);
  }

  toggleGroup(key: string): void {
    this.openRow.set(null);
    this.expandedGroups.update(current => {
      const expanded = new Set(current);
      if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
      return expanded;
    });
  }

  /** The phone's Filters sheet (Soort verkoop, Status, Klant, the Facturen choices). */
  readonly filtersOpen = signal(false);
  readonly customerFilter = signal<number | ''>('');

  /** Only customers with documents on this tab (and the chosen one), in company order. */
  readonly customersWithOrders = computed(() => {
    const ids = new Set(this.inTab(true).map((row) => row.order.customerId));
    const chosen = this.customerFilter();
    return this.customers()
      .filter((customer) => ids.has(customer.id) || customer.id === chosen)
      .sort((a, b) => a.company.localeCompare(b.company, 'nl'));
  });

  readonly activeCustomerLabel = computed(() =>
    this.customerFilter() === '' ? 'Alle klanten' : this.customerLabel(this.customerFilter() as number));

  /** The company, with its city when another customer carries the same name (two "Entego"s: Mol and Tessenderlo-Ham). */
  private readonly customerLabels = computed(() => {
    const byName = new Map<string, number>();
    for (const customer of this.customers()) {
      const name = customer.company.trim().toLowerCase();
      byName.set(name, (byName.get(name) ?? 0) + 1);
    }
    const labels = new Map<number, string>();
    for (const customer of this.customers()) {
      if (customer.id == null) continue;
      const twin = (byName.get(customer.company.trim().toLowerCase()) ?? 0) > 1;
      labels.set(customer.id, twin && customer.city ? customer.company + ' · ' + customer.city : customer.company);
    }
    return labels;
  });
  customerLabel(id: number | null): string {
    if (id == null) return 'Geen klant';
    return this.customerLabels().get(id) ?? this.customerById().get(id)?.company ?? 'Geen klant';
  }

  readonly activeFilterCount = computed(() =>
    (this.attentionOnly() ? 1 : 0) + (this.customerFilter() !== '' ? 1 : 0) + (this.query().trim() ? 1 : 0) + (this.websiteOnly() ? 1 : 0)
      + (this.outstandingOnly() ? 1 : 0) + (this.docTab() === 'FACTUUR' && this.docsFilter() !== 'all' ? 1 : 0));

  clearFilters(): void {
    this.query.set('');
    this.attentionOnly.set(false);
    this.customerFilter.set('');
    this.websiteOnly.set(false);
    this.outstandingOnly.set(false);
    this.docsFilter.set('all');
    this.rememberNavigation();
  }

  customerName(row: SalesOrderView): string {
    return this.customerById().get(row.order.customerId)?.company ?? 'Geen klant';
  }

  /** A website order stays until it is cancelled or declined: the customer sees it under their orders. */
  canDelete(row: SalesOrderView): boolean {
    return isSwipeDeletableSalesDocument(row.order) && webOrderDeletable(row);
  }

  /**
   * Archiving is a staff change: on an order the customer can still change it
   * would take the order into processing and mail the customer. That happens
   * only through the button on the document.
   */
  canArchive(row: SalesOrderView): boolean {
    return !customerCanStillChange(row);
  }

  documentLabel(order: SalesOrder): string {
    const row = this.all().find((item) => item.order.id === order.id);
    return billingKind(row) ?? salesDocumentKind(order, row?.settlement?.finalSettlement);
  }

  /** The same kind read off the row itself, for the template: documentLabel scans the whole list on every call (V-L5). */
  documentLabelOf(row: SalesOrderView): string {
    return billingKind(row) ?? salesDocumentKind(row.order, row.settlement?.finalSettlement);
  }

  startSwipe(event: PointerEvent, row: SalesOrderView): void {
    if (!event.isPrimary || event.button !== 0 || this.deletingOrderId() !== null
        || this.archivingOrderId() !== null || this.containerDeletingId() !== null) return;
    if (isSalesMenuInteractiveChild(event.currentTarget as HTMLElement, event.target)) return;
    if (this.swipeResetTimer !== null) clearTimeout(this.swipeResetTimer);
    this.swipeHandled = false;
    const open = this.openRow();
    if (open !== null && open.id !== row.order.id) this.openRow.set(null);
    const target = event.currentTarget as HTMLElement;
    const active = {
      pointerId: event.pointerId,
      orderId: row.order.id,
      startX: event.clientX,
      startY: event.clientY,
      startOffset: restingRowOffset(this.rowOpenSide(row.order.id)),
      horizontal: false,
      row: target,
    };
    this.pointerSwipe = active;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      this.pointerSwipe = null;
    }
  }

  moveSwipe(event: PointerEvent, row: SalesOrderView): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId || active.orderId !== row.order.id) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (!active.horizontal) {
      if (Math.hypot(dx, dy) < ROW_LONG_PRESS_SLOP_PX) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) return;
      active.horizontal = true;
      this.swipeHandled = true;
      this.draggingOrderId.set(active.orderId);
    }
    event.preventDefault();
    event.stopPropagation();
    this.swipeOffset.set(clampRowSwipeOffset(active.startOffset + dx, this.canArchive(row), this.canDelete(row)));
  }

  finishSwipe(event: PointerEvent, row: SalesOrderView): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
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
  private settleSwipe(row: SalesOrderView, offset: number): void {
    const decision = rowSwipeDecision(offset);
    if (decision.action === 'commit') {
      this.openRow.set(null);
      if (decision.side === 'end') this.remove(row);
      else void this.toggleArchive(row);
      return;
    }
    this.openRow.set(decision.action === 'reveal' && decision.side !== null
      ? { id: row.order.id, side: decision.side } : null);
  }

  cancelSwipe(event: PointerEvent): void {
    const active = this.pointerSwipe;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.horizontal) this.deferSwipeClickRelease();
    else this.swipeHandled = false;
    this.releaseSwipePointer(active);
    this.resetPointerSwipe();
  }

  /** A horizontal two-finger trackpad gesture follows the same thresholds, both ways. */
  wheelSwipe(event: WheelEvent, row: SalesOrderView): void {
    if (this.deletingOrderId() !== null || this.archivingOrderId() !== null || this.containerDeletingId() !== null) return;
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
    this.wheelTimer = setTimeout(() => {
      this.wheelOrderId = null;
      this.wheelTotal = 0;
    }, 250);
    /* Scrolling right slides the row left onto the bin; the other way onto the archive. */
    const offset = clampRowSwipeOffset(-this.wheelTotal, this.canArchive(row), this.canDelete(row));
    if (rowSwipeDecision(offset).action === 'commit') {
      this.wheelOrderId = null;
      this.wheelTotal = 0;
    }
    this.settleSwipe(row, offset);
  }

  /** The row's choices as a menu: ⋯, a long press on a phone, a right-click or Shift+F10 on a desk. */
  openRowMenu(event: Event | null, row: SalesOrderView): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.containerDeletingId() !== null) return;
    if (this.pointerSwipe) { this.releaseSwipePointer(this.pointerSwipe); this.resetPointerSwipe(); }
    this.containerMenu.set(null);
    this.containerPop.set(null);
    this.openRow.set(null);
    this.rowMenu.set({ row, anchor: this.menuAnchor(event) });
  }

  /**
   * Where the desk menu opens: the click on ⋯ (or the button itself from the keyboard), else the press that just
   * opened it (a right-click or a long press, from the directive), else under the focused row (Shift+F10).
   */
  private menuAnchor(event: Event | null): MenuPoint | null {
    if (event instanceof MouseEvent && (event.clientX || event.clientY)) return { x: event.clientX, y: event.clientY };
    if (event?.currentTarget instanceof Element) {
      const rect = event.currentTarget.getBoundingClientRect();
      return { x: rect.left, y: rect.bottom };
    }
    const pointer = this.lastPointer;
    if (pointer && Date.now() - pointer.at < 1500) return { x: pointer.x, y: pointer.y };
    const focused = this.host.nativeElement.ownerDocument.activeElement;
    if (focused instanceof HTMLElement && focused.matches('.rg-row, .sales-container__toggle')) {
      const rect = focused.getBoundingClientRect();
      return { x: rect.left + 24, y: rect.bottom };
    }
    return pointer ? { x: pointer.x, y: pointer.y } : null;
  }

  /** Where the last press on a row was: a right-click or a long press opens the menu there. */
  notePointer(event: PointerEvent): void { this.lastPointer = { x: event.clientX, y: event.clientY, at: Date.now() }; }

  openContainerMenu(event: Event | null, container: SalesContainerGroup): void {
    event?.preventDefault(); event?.stopPropagation();
    if (this.rowsLocked() || this.containerDeletingId() !== null || this.deletingOrderId() !== null
      || this.archivingOrderId() !== null || this.ui.confirmRequest() !== null) return;
    this.rowMenu.set(null); this.openRow.set(null);
    if (this.desktop.active()) this.containerPop.set({ container, anchor: this.menuAnchor(event) });
    else this.containerMenu.set(container);
  }

  containerMenuItems(container: SalesContainerGroup): ContextMenuItem[] {
    return [
      { id: 'toggle', label: this.groupOpen(container.key) ? 'Facturen verbergen' : 'Facturen tonen', iconName: 'receipt' },
      { id: 'open', label: 'Container openen', iconName: 'chevron-right', hint: 'Inkooporder en alle voorschotfacturen' },
      { id: 'tab', label: 'Openen in nieuw tabblad', iconName: 'external' },
      { id: 'delete', label: 'Container verwijderen…', iconName: 'trash', hint: 'Eerst zie je wat er mee verdwijnt', danger: true, divider: true,
        disabled: this.deletingOrderId() !== null || this.archivingOrderId() !== null },
    ];
  }

  pickContainerMenu(item: ContextMenuItem, container: SalesContainerGroup): void {
    this.containerPop.set(null);
    const id = container.purchaseOrderId;
    if (item.id === 'toggle') this.toggleGroup(container.key);
    else if (item.id === 'open') void this.router.navigate(['/purchasing', id], { queryParams: { section: 'payments' } });
    else if (item.id === 'tab') this.workspace.openTab(`/purchasing/${id}?section=payments`, `${container.purchaseOrderName}\n${container.purchaseOrderNumber ?? ''}`);
    else if (item.id === 'delete') this.containerMenu.set(container);
  }

  async containerDeleted(result: PartnerContainerDeletionResult): Promise<void> {
    const ids = new Set(result.deletedInvoiceIds);
    // The server returns the complete cascade, including invoices hidden by filters.
    this.loadVersion++;
    this.loading.set(false);
    this.all.update(rows => rows.filter(row => !ids.has(row.order.id)));
    const gone = new Set([`/purchasing/${result.purchaseOrderId}`, ...result.deletedInvoiceIds.map(id => `/sales/${id}`)]);
    this.workspace.forget(({ item }) => gone.has(item.id));
    this.expandedGroups.update(keys => new Set([...keys].filter(key => !key.startsWith(`container-${result.purchaseOrderId}-customer-`))));
    this.containerMenu.set(null); this.containerDeletingId.set(null); this.openRow.set(null);
    this.ui.toast(`Container en ${ids.size} ${ids.size === 1 ? 'voorschotfactuur' : 'voorschotfacturen'} tijdelijk verwijderd`);
    await this.load();
    // Notification refresh failure must not turn a successful deletion into a retry.
    void this.work.refresh(true).catch(() => undefined);
  }

  /** Off the working list into the archive drawer, or back; the document itself stays as it is. */
  async toggleArchive(row: SalesOrderView): Promise<void> {
    if (this.rowsLocked() || !this.canArchive(row) || this.archivingOrderId() !== null || this.containerDeletingId() !== null) return;
    const id = row.order.id;
    const toArchive = !row.order.archivedAt;
    const label = this.documentLabel(row.order);
    this.rowMenu.set(null);
    this.openRow.set(null);
    this.archivingOrderId.set(id);
    try {
      const revision = webOrderRevision(row);
      const updated = toArchive
        ? await this.sales.archiveOrder(id, revision) : await this.sales.unarchiveOrder(id, revision);
      this.leavingId.set(id);
      this.all.update((rows) => rows.map((candidate) => candidate.order.id === id ? updated : candidate));
      this.ui.toast(toArchive ? `${label} ${salesNumberShort(row.order)} gearchiveerd` : `${label} ${salesNumberShort(row.order)} terug op de lijst`);
    } catch (failure: unknown) {
      this.actionFailed(failure, toArchive ? 'Archiveren mislukt' : 'Terugzetten mislukt');
    } finally {
      this.archivingOrderId.set(null);
    }
  }

  /** A tap after swiping closes the action rather than opening the document. */
  blockWhenSwiped(event: Event): void {
    if (this.openRow() !== null || this.swipeHandled) {
      event.preventDefault();
      event.stopPropagation();
      if (!this.swipeHandled) this.openRow.set(null);
    }
  }

  remove(row: SalesOrderView): void {
    const order = row.order;
    if (this.rowsLocked() || !this.canDelete(row) || this.deletingOrderId() !== null || this.containerDeletingId() !== null
        || this.ui.confirmRequest() !== null) return;
    const label = this.documentLabel(order);
    const customer = this.customerName(row);
    this.openRow.set(null);
    this.ui.confirm(
      {
        title: `${label} verwijderen`,
        message: `Weet je zeker dat je ${label.toLowerCase()} <b>${escapeHtml(salesNumber(order))}</b> `
          + `van <b>${escapeHtml(customer)}</b> wilt verwijderen?<br><br>`
          + ((order.docType ?? 'OFFERTE') === 'OFFERTE'
              && (order.status !== 'CONCEPT' || order.sentAt !== null)
            ? 'De gedeelde klantlink werkt daarna niet meer.<br><br>'
            : '')
          + TEMPORARY_DELETION_NOTICE,
        confirmLabel: 'Verwijderen',
        danger: true,
      },
      async () => {
        if (this.deletingOrderId() !== null || this.containerDeletingId() !== null) return;
        this.deletingOrderId.set(order.id);
        try {
          await this.sales.deleteOrder(order.id, webOrderRevision(row));
          this.leavingId.set(order.id);
          this.all.update((orders) =>
            orders.filter((candidate) => candidate.order.id !== order.id));
          this.openRow.set(null);
          await this.work.refresh(true);
          this.ui.toast(`${label} verwijderd`);
        } catch (failure: unknown) {
          this.actionFailed(failure, `${label} verwijderen mislukt`);
        } finally {
          if (this.deletingOrderId() === order.id) this.deletingOrderId.set(null);
        }
      },
    );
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

  private resetPointerSwipe(): void {
    this.pointerSwipe = null;
    this.draggingOrderId.set(null);
    this.swipeOffset.set(0);
  }

  /**
   * Toasts a failed row action. When the customer changed or cancelled the
   * order after this list loaded, the rows are stale: they are fetched again
   * and the toast says so, as on the document screens.
   */
  private actionFailed(failure: unknown, fallback: string): void {
    if (!isWebOrderConflict(failure)) { this.ui.toast(messageOf(failure, fallback), 'err'); return; }
    this.ui.toast(WEB_ORDER_RELOADED, 'err');
    void this.load();
  }

  statusOf = statusOf;
  readonly channelCode = channelCode;
  readonly channelLabel = channelLabel;

  readonly websiteRequest = isWebsiteQuoteRequest;
  readonly webOrder = isWebOrder;

  /** Where a website order stands between the customer and us; one pill, the first that applies. */
  readonly webOrderPill = webOrderListPill;

  /** What we still must do with this document, or nothing. A voorschotfactuur (noGoods) has nothing to ship. */
  todo = (order: SalesOrder, awaitingResend = false, fullyCredited = false, noGoods = false,
          lines?: readonly PricedLine[]): string | null => {
    if (order.docType === 'CREDITNOTA') return null;
    if ((order.docType ?? 'OFFERTE') === 'FACTUUR') {
      if (order.status === 'CONCEPT' || fullyCredited) return null;
      if (this.overdue(order)) return 'Betaling opvolgen';
      if (!isAdvanceDocument(order) && !noGoods && !order.goodsShippedAt) return 'Bestelling nog te verzenden';
      return null;
    }
    return actionNeeded(order, awaitingResend, lines);
  };

  startNew(): void {
    if (this.docTab() === 'PARTNER') {
      void this.router.navigate(['/purchasing']);
      return;
    }
    this.newDocType.set(this.docTab() === 'FACTUUR' ? 'FACTUUR' : 'OFFERTE');
    this.picking.set(true);
    void this.aiAvailability.check();
    /* While the data is still loading the sheet shows a skeleton; load()
       makes the no-customers-yet call once it actually knows. Deciding on
       an empty in-flight list opened the add-customer form by accident. */
    if (this.loading()) return;
    this.addingCustomer.set(!this.customers().length);
    if (this.addingCustomer()) this.startAddCustomer();
  }

  /** Offerte uit tekst of bestand: the new-order sheet makes way for the AI sheet. */
  startFromText(): void {
    this.picking.set(false);
    this.addingCustomer.set(false);
    this.fromText.set(true);
  }

  /** The AI sheet made the concept quote: open it, as Openen does. */
  async textCreated(view: SalesOrderView): Promise<void> {
    this.fromText.set(false);
    this.fromMail.set(null);
    this.fromShared.set(null);
    await this.openCreated(view);
  }

  selectCustomer(value: number | null): void {
    const customerId = Number(value);
    this.chosen.set(Number.isInteger(customerId) && customerId > 0 ? customerId : null);
  }

  async create(): Promise<void> {
    if (this.creating()) return;
    const customerId = this.chosen();
    if (customerId === null) {
      this.ui.toast('Kies eerst een klant', 'err');
      return;
    }
    const customer = this.customers().find((c) => c.id === customerId);
    if (!customer) {
      this.chosen.set(null);
      this.ui.toast('De gekozen klant bestaat niet meer', 'err');
      return;
    }

    this.creating.set(true);
    let view: SalesOrderView;
    try {
      view = await this.sales.createOrder(
        customerId, customer.countryCode, customer.incoterm || 'DAP', this.newDocType());
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Order aanmaken mislukt'), 'err');
      this.creating.set(false);
      return;
    }

    this.picking.set(false);
    await this.openCreated(view);
    this.creating.set(false);
  }

  /** A document made here opens in its editor; when that navigation fails it stays reachable in the list. */
  private async openCreated(view: SalesOrderView): Promise<void> {
    try {
      if (await this.router.navigate(['/sales', view.order.id, 'edit'])) return;
    } catch {
      /* Keep the freshly created order reachable below. */
    }
    this.all.update((orders) => orders.some((row) => row.order.id === view.order.id)
      ? orders : [view, ...orders]);
    this.ui.toast(
      `Order ${salesNumber(view.order)} is aangemaakt. Open hem vanuit het overzicht.`, 'err');
  }

  /* ---- the list (Inkoop recipe, 2026-10-19): tabs, chips, customer groups, sums --------------------------------- */

  /**
   * The documents are known: before the first answer, or after a failed first load, no count or sum shows (never a
   * false '0'). A reload keeps them, and so does a failed one: the list stays with a banner above it.
   */
  readonly ready = computed(() => this.all().length > 0 || (!this.loading() && !this.loadError()));
  /** Actie vereist: only the documents whose amber line says something. */
  readonly attentionOnly = signal(false);
  /** Up to 1100px wide the toolbar is tight: the search gets a shorter placeholder so neither it nor the title is cut. */
  readonly compactBar = signal(false);
  /** Phones under 390px: the phone search reads like the compact desk; at 375 the full placeholder (228 px) lost its last letters. */
  readonly smallPhone = signal(false);
  readonly keepEuro = keepEuro;
  readonly containerCount = containerCount;
  readonly salesTone = salesTone;
  readonly trailEuro = trailEuro;

  private static readonly TAB_LABELS: Record<SalesTab, string> = { OFFERTE: 'Offertes', FACTUUR: 'Facturen', PARTNER: 'Partners', ARCHIEF: 'Archief' };
  readonly tabLabel = computed(() => SalesList.TAB_LABELS[this.docTab()]);
  readonly tabOptions = computed<SegmentOption[]>(() => {
    const counts = this.documentCounts(), ready = this.ready(), work = this.workTabs();
    return (['OFFERTE', 'FACTUUR', 'PARTNER', 'ARCHIEF'] as const).map((id): SegmentOption =>
      ({ id, label: SalesList.TAB_LABELS[id], count: ready ? counts[id] : null, dot: work.has(id) ? 'warn' : null }));
  });
  /** The phone's four tabs: the counts only while they fit (from 390 px, under 100; the large title's caption says the active one). */
  readonly phoneTabOptions = computed<SegmentOption[]>(() => {
    const options = this.tabOptions();
    const hideCounts = this.smallPhone() || options.some(option => (option.count ?? 0) >= 100);
    return options.map(option => ({ ...option, count: hideCounts ? null : option.count,
      dot: option.id === this.docTab() ? null : option.dot }));
  });
  /** The tabs that hold something of the bell's (the same source): their warn dot. */
  private readonly workTabs = computed(() => {
    const ids = new Set(this.work.actions().map((item) => item.orderId).filter((id): id is number => id != null));
    const byDocument = this.rowsByDocument();
    return new Set((['OFFERTE', 'FACTUUR', 'PARTNER', 'ARCHIEF'] as const).filter((tab) => byDocument[tab].some((row) => ids.has(row.order.id))));
  });

  /** The phone's large-title caption: the tab's count, on Facturen and Partners what is open; narrowed, what shows of how many. */
  readonly phoneCaption = computed(() => {
    if (!this.ready()) return NOT_KNOWN_YET;
    const tab = this.docTab();
    const open = tab === 'OFFERTE' || tab === 'ARCHIEF' ? 0 : this.shownMoney().openEur;
    if (tab === 'PARTNER') {
      const shown = this.sections().reduce((sum, section) => sum + section.entries.length, 0);
      return listCaption(tab, shown, this.documentCounts().PARTNER, this.activeFilterCount() > 0, open);
    }
    return listCaption(tab, this.rows().length, this.pile().length, this.activeFilterCount() > 0, open);
  });
  /** The word after 'n van m' in the phone's Filters sheet. */
  readonly pileWord = computed(() => ({ OFFERTE: 'offertes', FACTUUR: this.docsFilter() === 'cn' ? 'creditnota’s' : 'facturen',
    PARTNER: 'partnerdocumenten', ARCHIEF: 'in het archief' })[this.docTab()]);

  readonly actionCount = computed(() => this.searched().filter((row) => this.needsAction(row)).length);
  /** A queue made up entirely of website requests already has a channel filter. */
  readonly onlyWebsite = computed(() => this.docTab() === 'OFFERTE' && this.phoneChips().some(t => t.id === 'WEBSITE')
    && this.rows().every(r => channelCode(r.order.salesChannel) === 'WEBSITE'));
  /** Split orders can add non-actionable siblings to the section. Keep both totals in that case. */
  readonly actionSectionHasCount = computed(() => {
    if (!this.register.settings().grouped || this.websiteOnly()) return false;
    const first = this.sections()[0];
    return first?.key === 'ACTIE' && first.count === this.actionCount();
  });
  /** Show an identical reason once above a queue. Mixed tasks and split orders keep their row-level labels. */
  readonly sharedAction = computed(() => {
    if (!this.register.settings().grouped) return null;
    const first = this.sections()[0];
    if (first?.key !== 'ACTIE' || first.entries.length < 2) return null;
    let shared: string | null = null;
    for (const entry of first.entries) {
      if (entry.kind !== 'DOCUMENT') return null;
      const tasks = this.rowAttention(entry.row);
      if (tasks.length !== 1 || (shared !== null && shared !== tasks[0])) return null;
      shared = tasks[0];
    }
    return shared;
  });

  /** What the shown documents still hold, on Facturen and Partners with the archive's open ones: the phone caption. */
  readonly shownMoney = computed(() => listMoney(this.moneyRows(), invoiceReceivable, todayIso()));

  /** The tab's quick filters, on the desk's bar and as chips on the phone. Only once the list is known. */
  readonly tiles = computed<SalesTile[]>(() => {
    const tab = this.docTab(), tiles: SalesTile[] = [];
    if (!this.ready() || tab === 'PARTNER' || tab === 'ARCHIEF') return tiles;
    if (tab === 'FACTUUR') {
      const money = listMoney(this.openBase(), invoiceReceivable, todayIso());
      if (money.openEur > 0 || this.outstandingOnly()) {
        tiles.push({ id: 'OUTSTANDING', label: 'Nog te ontvangen', value: wholeEuro(money.openEur), warn: money.overdueEur > 0, on: this.outstandingOnly(),
          hint: (money.overdueEur > 0 ? `Waarvan ${wholeEuro(money.overdueEur)} vervallen. ` : '') + 'Incl. btw; ook openstaande facturen en creditnota’s in het archief' });
      }
    }
    const count = this.actionCount();
    if (count > 0 || this.attentionOnly()) {
      tiles.push({ id: 'ATTENTION', label: 'Actie vereist', value: String(count), warn: count > 0, on: this.attentionOnly(), hint: 'Toon alleen wat op ons wacht' });
    }
    const website = this.searched().filter((row) => this.inWebsiteQueue(row)).length;
    if (tab === 'OFFERTE' && (website > 0 || this.websiteOnly())) {
      tiles.push({ id: 'WEBSITE', label: 'Website', value: String(website), warn: false, on: this.websiteOnly(),
        hint: 'Websiteaanvragen en bestellingen die nog niet in verwerking zijn' });
    }
    return tiles;
  });
  /** The phone has room for two. */
  readonly phoneChips = computed(() => this.tiles().slice(0, 2));
  /** The desk bar: Alles and the quick filters (Partners and Archief have none). */
  readonly views = computed<RegisterView[]>(() => {
    if (!this.ready()) return [{ id: 'ALL', label: 'Alles', value: null, on: true }];
    const documents = this.inTab(false), all = this.ofDocs(documents).filter(this.narrowing(documents, false));
    const count = this.docTab() === 'PARTNER' ? groupSalesInvoices(all).length : all.length;
    // Not from the tiles: one that holds nothing on this tab does not show, and still filters.
    const narrowed = this.attentionOnly() || this.websiteOnly() || this.outstandingOnly();
    return [{ id: 'ALL', label: 'Alles', value: String(count), on: !narrowed }, ...this.tiles()];
  });
  /** One quick filter on or off; Alles puts them all off. */
  pickView(id: string): void {
    if (id !== 'ALL') { this.pickTile(id as TileId); return; }
    this.attentionOnly.set(false);
    this.websiteOnly.set(false);
    if (this.outstandingOnly()) this.filterOutstanding(false);
    this.openRow.set(null);
  }
  /** The line under the rows: how many show, and the tiles nobody presses. */
  readonly footCount = computed(() => {
    const tab = this.docTab();
    if (tab === 'PARTNER') {
      // Partners counts its rows: a container, or a document without one.
      const entries = this.sections().flatMap((section) => section.entries), every = this.documentCounts().PARTNER;
      if (entries.length !== every) return `${entries.length} van ${every} containers en losse documenten`;
      const containers = entries.filter((entry) => entry.kind === 'PARTNER_CONTAINER').length, loose = entries.length - containers;
      return [containers ? countText(containers, 'container', 'containers') : '', loose ? countText(loose, 'los document', 'losse documenten') : ''].filter(Boolean).join(' · ');
    }
    const shown = this.rows().length, all = this.pile().length;
    const [one, more] = tab === 'OFFERTE' ? ['offerte', 'offertes']
      : tab === 'ARCHIEF' ? ['document', 'documenten'] : this.docsFilter() === 'cn' ? ['creditnota', 'creditnota’s'] : ['factuur', 'facturen'];
    return shown === all ? countText(all, one, more) : `${shown} van ${countText(all, one, more)}`;
  });
  /** Facturen: what of Nog te ontvangen stands on another tab, so the two amounts add up. */
  private readonly openElsewhere = computed<{ label: string; eur: number; overdueEur: number } | null>(() => {
    if (this.docTab() !== 'FACTUUR' || this.outstandingOnly() || this.attentionOnly()) return null;
    const shown = new Set(this.rows()), away = this.openBase().filter((row) => !shown.has(row) && invoiceReceivable(row).remainingEur > 0);
    const { openEur: eur, overdueEur } = listMoney(away, invoiceReceivable, todayIso());
    const places = [away.some((row) => !row.order.archivedAt) ? 'bij partners' : '', away.some((row) => row.order.archivedAt) ? 'in archief' : ''];
    return eur > 0 ? { label: 'Open ' + places.filter(Boolean).join(' en '), eur, overdueEur } : null;
  });
  /** What the shown rows come to. */
  readonly footFigures = computed<RegisterFigure[]>(() => {
    const tab = this.docTab(), rows = this.rows(), money = listMoney(rows, invoiceReceivable, todayIso());
    const received = tab !== 'PARTNER' ? 0 : rows.filter((row) => row.order.docType === 'FACTUUR' && !['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(row.order.status))
      .reduce((sum, row) => sum + Math.round(invoiceReceivable(row).receivedEur * 100), 0) / 100;
    const figures: [label: string, eur: number, hint: string][] = tab === 'ARCHIEF' ? [] : tab === 'OFFERTE'
      ? [['Waarde excl. btw', money.offerEur, 'De lopende offertes die nog niet gefactureerd zijn']]
      : [['Ontvangen', received, 'Incl. btw'], ['Open', money.openEur, 'Nog te ontvangen, incl. btw'], ['Vervallen', money.overdueEur, 'Voorbij de vervaldag, incl. btw'],
        ['Tegoeden', money.tegoedEur, 'Open tegoed op creditnota’s, incl. btw']];
    const shown: RegisterFigure[] = figures.filter(([, eur]) => eur > 0).map(([label, eur, hint]) => ({ label, value: wholeEuro(eur), hint, warn: label === 'Vervallen' }));
    const elsewhere = this.openElsewhere();
    if (elsewhere) {
      const { label, eur, overdueEur: late } = elsewhere;
      shown.push({ label, value: wholeEuro(eur) + (late >= eur ? ' vervallen' : late > 0 ? `, waarvan ${wholeEuro(late)} vervallen` : ''), warn: late > 0,
        hint: 'Incl. btw; samen met Open is dit Nog te ontvangen' });
    }
    return shown;
  });

  /** A customer's mark in the row; a row without a customer keeps the question mark. */
  markOf(customerId: number | null): PartyMark { return partyMark(customerId ?? 0, customerId == null ? '' : this.customerLabel(customerId)); }
  /** What waits on us, unless the head of the queue or the Betaling cell already says it. */
  rowTask(row: SalesOrderView): string | null {
    const said = this.paymentOf(row).overdue ? ['Vervallen', 'Betaling opvolgen'] : [];
    const tasks = this.rowAttention(row).filter((task) => !said.includes(task) && task !== this.sharedAction());
    return tasks.length ? tasks[0] + (tasks.length > 1 ? ` +${tasks.length - 1}` : '') : null;
  }
  /** The desk row's tooltip: the document with its links, the channel and what is in it, its status in full and everything that waits on us. */
  rowTipOf(row: SalesOrderView): string {
    const { shown, rest } = this.statusLineOf(row), channel = row.order.salesChannel;
    return [this.rowTitleOf(row), [channelCode(channel) === 'DIRECT' ? '' : channelLabel(channel), this.inhoudText(row, true)].filter(Boolean).join(' · '),
      [shown?.text, rest].filter(Boolean).join(' · '), ...this.rowAttention(row).map(keepEuro)].filter(Boolean).join('\n');
  }
  /** The status line in a few letters, for behind a task: 'tot 20 dec', without the year of a day this year or next. */
  briefly(text: string): string {
    const year = Number(todayIso().slice(0, 4));
    return text.replace('geldig tot', 'tot').replace(` ${year}`, '').replace(` ${year + 1}`, '');
  }
  /** A section's sum stands under Betaling when it is money to come or to give back, else under Totaal. */
  moneyIsDue(section: SalesSection): boolean {
    return this.docTab() !== 'OFFERTE' && / (open|tegoed)$/.test(section.money?.text ?? '');
  }
  readonly isText = (value: string | null | undefined): value is string => !!value;

  /** A tile's filter on or off; Actie vereist and Website exclude each other. */
  pickTile(id: TileId): void {
    if (id === 'ATTENTION') { this.attentionOnly.set(!this.attentionOnly()); this.websiteOnly.set(false); }
    else if (id === 'WEBSITE') { this.websiteOnly.set(!this.websiteOnly()); this.attentionOnly.set(false); }
    else if (id === 'OUTSTANDING') this.filterOutstanding(!this.outstandingOnly());
    this.openRow.set(null);
  }

  /** The bell's website items per document: the reasons they add to the amber line (the other kinds repeat todo()). */
  private readonly webWork = computed(() => {
    const titles = new Map<number, string[]>();
    for (const item of this.work.actions()) {
      if (item.kind !== 'WEBSITE_AANVRAAG' || item.orderId == null) continue;
      titles.set(item.orderId, [...(titles.get(item.orderId) ?? []), item.title]);
    }
    return titles;
  });
  /** The amber line of a row: what waits on us, and the bell's website items for this document. */
  rowAttention(row: SalesOrderView): string[] {
    const items = [...(this.attention(row) ?? [])];
    for (const title of this.webWork().get(row.order.id) ?? []) if (!items.includes(title)) items.push(title);
    return items;
  }
  needsAction(row: SalesOrderView): boolean {
    return this.rowAttention(row).length > 0;
  }

  /** 'Verkoopfactuur · 18/10/2026 · uit ENR-2026-0041': the linked documents as text, the row menu opens them. */
  docSubOf(row: SalesOrderView): string {
    const credit = isCreditNote(row.order);
    return documentSub({ kind: this.documentLabelOf(row), date: row.order.orderDate,
      sourceQuote: row.order.sourceQuoteId ? row.sourceQuoteNumber : null,
      invoiced: row.invoicedAsId ? (row.invoicedAs ? `factuur ${row.invoicedAs}` : 'conceptfactuur') : null,
      creditedInvoice: credit ? row.creditedInvoiceNumber : null,
      creditReason: credit ? this.creditReason(row) : null });
  }
  /** 'ENR-2026-0032 · Voorschot · 11/11'; under a container or split order the number is the title: 'Voorschotfactuur · 11/11'. */
  rowSubOf(row: SalesOrderView, nested: boolean): string {
    const day = shortDay(row.order.orderDate, todayIso());
    if (nested) return [this.documentLabelOf(row), day].filter(Boolean).join(' · ');
    return [row.order.number, shortKind(this.docTab(), this.documentLabelOf(row)), day].filter(Boolean).join(' · ');
  }
  /** The row's tooltip: the customer and the document with its links ('uit ENR-…', 'op factuur …'). */
  rowTitleOf(row: SalesOrderView): string {
    return `${this.customerLabel(row.order.customerId)} · ${salesNumber(row.order)} · ${this.docSubOf(row)}`;
  }
  /** The one fact under the desk's status pill; the rest in the cell's tooltip. */
  statusLineOf(row: SalesOrderView): { shown: LinePart | null; rest: string | null } {
    return statusLine(this.statusPartsOf(row));
  }
  containerPillOf(entry: SalesContainerGroup): { label: string; cls: string; title: string } | null {
    return containerOnePill(entry, invoiceReceivable, todayIso());
  }
  /** A container row's tooltip: its PO number and every figure the row leaves out. */
  containerTitleOf(entry: SalesContainerGroup): string {
    const number = entry.purchaseOrderNumber && entry.purchaseOrderNumber !== entry.purchaseOrderName ? `Inkooporder ${entry.purchaseOrderNumber}` : null;
    return [number, ...this.containerHintOf(entry)].filter(Boolean).join(' · ');
  }
  /** The line under the status pill (sales-list-model statusParts). */
  statusPartsOf(row: SalesOrderView): LinePart[] {
    const delivery = this.fulfillmentStatus(row);
    return statusParts({
      order: row.order, invoiced: !!(row.invoicedAsId || row.invoicedAs), remainingEur: invoiceReceivable(row).remainingEur,
      expired: !!row.order.validUntil && row.order.validUntil.slice(0, 10) < todayIso() && !this.webOrder(row),
      overdue: this.overdue(row.order), webOrder: this.webOrder(row), webPill: this.webOrderPill(row),
      websiteRequest: this.websiteRequest(row.order),
      delivery: delivery ? { part: row.fulfillment?.part ?? null, label: delivery.label, cls: delivery.cls } : null,
      shipped: !!row.order.goodsShippedAt && !row.fulfillment, unavailable: this.unavailableCount(row),
    });
  }
  /** The Betaling cell: the same receivable as Kosten & bank. */
  paymentOf(row: SalesOrderView): PaymentCell {
    return paymentCell(row.order, invoiceReceivable(row), this.overdue(row.order));
  }
  /** The phone row's one trailing line under the total (sales-list-model phoneLines); a credit note hands in what it still holds. */
  phoneLinesOf(row: SalesOrderView): PhoneLines {
    return phoneLines(this.statusPartsOf(row), this.paymentOf(row),
      isCreditNote(row.order) ? creditNoteSettlement(row.paymentSummary, row.order.status).openEur : null);
  }
  /** A phone head: a partner container or a split order with a document's anatomy (sales-list-model containerHead, splitHead). */
  phoneHeadOf(entry: SalesContainerGroup | SalesSplitGroup): PhoneHead {
    const reasons = (row: SalesOrderView): string[] => this.rowAttention(row);
    return entry.kind === 'PARTNER_CONTAINER' ? containerHead(entry, this.customerLabel(entry.customerId), invoiceReceivable, todayIso(), reasons)
      : splitHead(entry, reasons);
  }
  /** The container menu's head carries what the container row leaves out (desk and phone). */
  containerHintOf(container: SalesContainerGroup): string[] {
    return containerHint(container, invoiceReceivable, todayIso());
  }

  /* ---- the phone list: the round filter button and its sheet ---------------------------------------------------- */
  /** Within Facturen: everything, the invoices or the credit notes, with their counts. */
  readonly docsOptions = computed<{ id: SalesDocsFilter; label: string; count: number }[]>(() => {
    const counts = this.docsCounts();
    return [{ id: 'all', label: 'Alle documenten', count: counts.f + counts.cn }, { id: 'f', label: 'Facturen', count: counts.f },
      { id: 'cn', label: 'Creditnota’s', count: counts.cn }];
  });
  /** The filter button's badge: how many of the sheet's choices stand off their default. */
  readonly sheetFilterCount = computed(() => (this.customerFilter() !== '' ? 1 : 0)
    + (this.docTab() === 'FACTUUR' ? (this.outstandingOnly() ? 1 : 0) + (this.docsFilter() !== 'all' ? 1 : 0) : 0));
  /** The sheet's Filters wissen: its own choices back to their default; the search and the chips stay as they are. */
  clearSheetFilters(): void {
    this.customerFilter.set('');
    this.outstandingOnly.set(false);
    this.docsFilter.set('all');
    this.rememberNavigation();
  }

  /* ---- the row menu: Openen, the linked documents, Order splitsen, Archiveren, Verwijderen… */
  rowMenuTitle(row: SalesOrderView): string {
    return `${this.webOrder(row) ? 'Bestelling' : this.documentLabelOf(row)} ${salesNumberShort(row.order)}`;
  }

  rowMenuItems(row: SalesOrderView): ContextMenuItem[] {
    const order = row.order;
    const credit = isCreditNote(order);
    const total = `${credit ? '− ' : ''}${new EurPipe().transform(row.priced.totals.total, row.fulfillment || this.partner(order) ? 2 : 0)}`;
    /* The phone row has no Inhoud and no Betaling column: there the hint carries what the row leaves out. A desk row says it all. */
    const items: ContextMenuItem[] = [{ id: 'open', label: 'Openen', iconName: 'chevron-right', hint: this.desktop.active() ? undefined
      : [this.customerName(row), statusOf(row).label, total, this.inhoudText(row, true), ...this.phoneMoneyFacts(row)].filter(Boolean).join(' · ') }];
    const tasks = this.desktop.active() ? 0 : this.rowAttention(row).length;
    if (this.desktop.active()) items.push({ id: 'tab', label: 'Openen in nieuw tabblad', iconName: 'external' });
    items.push({ id: 'preview', label: this.desktop.active() ? 'In het zijpaneel tonen' : 'Voorvertoning', iconName: 'eye',
      hint: tasks > 1 ? 'Bekijk alle ' + tasks + ' acties' : undefined });
    if (order.sourceQuoteId && row.sourceQuoteNumber) items.push({ id: 'quote', label: `Naar offerte ${row.sourceQuoteNumber}`, iconName: 'document' });
    if (row.invoicedAsId) items.push({ id: 'invoice', label: row.invoicedAs ? `Naar factuur ${row.invoicedAs}` : 'Naar conceptfactuur', iconName: 'receipt' });
    if (credit && row.creditedInvoiceId && row.creditedInvoiceNumber) {
      items.push({ id: 'credited', label: `Naar factuur ${row.creditedInvoiceNumber}`, iconName: 'receipt', hint: this.creditReason(row) });
    }
    if (!this.partner(order) && !row.fulfillment && !this.webOrder(row)) {
      const blocked = this.splitBlockReason(row);
      items.push({ id: 'split', label: 'Order splitsen', iconName: 'exchange', hint: blocked || 'Verplaats producten naar een latere levering',
        disabled: !!blocked || this.rowsLocked() || this.splitBusy() });
    }
    if (this.canArchive(row)) {
      items.push({ id: 'archive', label: order.archivedAt ? 'Terugzetten uit archief' : 'Archiveren', iconName: order.archivedAt ? 'restore' : 'archive',
        hint: order.archivedAt ? 'Terug naar de werklijst' : 'Uit de werklijst, naar het tabblad Archief',
        disabled: this.rowsLocked() || this.archivingOrderId() !== null || this.containerDeletingId() !== null });
    }
    if (this.canDelete(row)) {
      items.push({ id: 'delete', label: 'Verwijderen…', iconName: 'trash', hint: 'Tijdelijk, na bevestiging', danger: true, divider: true,
        disabled: this.rowsLocked() || this.deletingOrderId() !== null || this.containerDeletingId() !== null });
    }
    return items;
  }

  pickRowMenu(item: ContextMenuItem, row: SalesOrderView): void {
    this.rowMenu.set(null);
    const target = item.id === 'open' ? row.order.id : item.id === 'quote' ? row.order.sourceQuoteId
      : item.id === 'invoice' ? row.invoicedAsId : item.id === 'credited' ? row.creditedInvoiceId : null;
    if (target != null) void this.router.navigate(['/sales', target]);
    else if (item.id === 'tab') this.workspace.openTab(`/sales/${row.order.id}`, `${this.customerName(row)}\n${salesNumber(row.order)}`);
    else if (item.id === 'preview') this.showPreview(row);
    else if (item.id === 'split') this.openSplit(row);
    else if (item.id === 'archive') void this.toggleArchive(row);
    else if (item.id === 'delete') this.remove(row);
  }

  /**
   * The Inhoud column in a few words, for the Openen hint. Full on the phone, which has no Inhoud column: the m³ and the
   * margin too (never on a credit note or a partner document), a credit note's parts, a partner document's line.
   */
  inhoudText(row: SalesOrderView, full = false): string {
    const num = (value: number): string => new NumPipe().transform(value);
    const totals = row.priced.totals;
    if (isCreditNote(row.order)) {
      const lines = row.priced.lines.length, amounts = (row.order.extraLines ?? []).length;
      if (!full) return lines ? `${num(totals.pieces)} st` : '';
      return [lines ? `${num(totals.pieces)} st · ${countText(lines, 'regel', 'regels')}` : '', amounts ? countText(amounts, 'bedrag', 'bedragen') : '']
        .filter(Boolean).join(' · ');
    }
    if (this.partner(row.order)) return full ? row.order.extraLines?.[0]?.description || 'Gekoppeld aan de partnercontainer' : '';
    const loose = row.order.loadMode === 'LOOSE_CARTONS';
    const pallets = shippedPallets(totals);
    const parts = [`${num(totals.pieces)} st`, loose ? `${num(totals.cartons)} ${totals.cartons === 1 ? 'doos' : 'dozen'}` : `${pallets} ${this.loadNoun(row, pallets)}`];
    if (full && loose) parts.push(new CbmPipe().transform(totals.cbm));
    if (full && totals.marginPct) parts.push(`marge ${new PctPipe().transform(totals.marginPct, 0)}`);
    return parts.join(' · ');
  }

  /**
   * What the phone row leaves to the menu: the exact open amount when the trail rounded it, the due day behind it,
   * what came in and what was credited; on a credit note what was verrekend or paid back and the exact tegoed.
   */
  private phoneMoneyFacts(row: SalesOrderView): string[] {
    const eur = (value: number): string => new EurPipe().transform(value);
    const pay = this.paymentOf(row);
    const invoice = pay.state === 'open' || pay.state === 'settled';
    const credit = pay.state === 'credit' ? creditNoteSettlement(row.paymentSummary, row.order.status) : null;
    return [pay.state === 'open' && roundedAway(pay.openEur) ? `${eur(pay.openEur)} open` : null, ...this.phoneLinesOf(row).unshown,
      invoice && pay.receivedEur > 0 ? `${eur(pay.receivedEur)} ontvangen` : null,
      invoice && row.creditedEur ? `${eur(row.creditedEur)} gecrediteerd` : null,
      credit && credit.offsetEur > 0 ? `${eur(credit.offsetEur)} verrekend` : null,
      credit && credit.refundedEur > 0 ? `${eur(credit.refundedEur)} terugbetaald` : null,
      credit && roundedAway(credit.openEur) ? `${eur(credit.openEur)} tegoed` : null].filter((fact): fact is string => !!fact);
  }

  /* Keep manual section folds for this browser session. Search and filters reopen the sections. */
  private readonly foldChoices = signal<ReadonlyMap<string, boolean>>(new Map());
  private static readonly FOLD_KEY = 'enrosed.verkoop.sections';
  readonly canFold = computed(() => this.register.settings().grouped && !this.activeFilterCount() && !this.query().trim());
  folded(section: SalesSection): boolean {
    if (!this.canFold()) return false;
    return this.foldChoices().get(`${this.docTab()}:${section.key}`) ?? false;
  }
  toggleFold(section: SalesSection): void {
    if (!this.canFold()) return;
    const next = new Map(this.foldChoices());
    next.set(`${this.docTab()}:${section.key}`, !this.folded(section));
    this.foldChoices.set(next);
    try { sessionStorage.setItem(SalesList.FOLD_KEY, JSON.stringify([...next])); } catch { /* without storage the fold lasts this view */ }
  }
  private restoreFolds(): void {
    try {
      localStorage.removeItem(SalesList.FOLD_KEY);
      const raw = JSON.parse(sessionStorage.getItem(SalesList.FOLD_KEY) ?? '[]');
      if (Array.isArray(raw)) {
        this.foldChoices.set(new Map(raw.filter((pair): pair is [string, boolean] =>
          Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'boolean')));
      }
    } catch { /* nothing remembered */ }
  }

  /* ---- keyboard (desk): / search, Esc clears then leaves, ↑/↓ between rows, N a new document; Shift+F10 is the directive's */
  escapeSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    event.preventDefault();
    if (this.query()) this.query.set('');
    else input.blur();
  }

  @HostListener('document:keydown', ['$event'])
  onListKey(event: KeyboardEvent): void {
    if (!this.desktop.active() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const context = keyContext(event, this.host.nativeElement);
    if (context.typing || context.overlayOpen || !context.inScope) return;
    if (event.key === '/') {
      event.preventDefault();
      this.searchField()?.nativeElement.focus();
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
