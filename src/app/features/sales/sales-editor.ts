import { CompanyResearchCard } from '../company-research/company-research-card';
import { PalletScanEntry } from './scan/pallet-scan-entry';
import { linkShareSupported, shareLink } from '../../core/api/share';
import { salesStockGuide } from '../../core/api/sales-stock-guide';
import { euroText, otherBasisPrice, productSalesUnit, salesQuantityDetail, salesQuantityLabel } from '../products/product-sales-unit';
import { orderStepMultiple, orderStepNotice, orderStepOf, roundToOrderStep, unitsPerOrderStep } from '../products/product-order-step';
import { partCartonNote, perPieceOptions, salesLineWithPerPiece } from './sales-per-piece';
import { Segmented } from '../../shared/segmented';
import { canReopenSalesDocument, reopenMessage, saveWithShipmentCheck, SHIPPED_DRAFT_NOTE } from './sales-reopen';
import { QUANTITY_FIELD_SELECTOR, showServerQuantities } from './sales-quantity-fields';
import { canCreateCreditNote, creditNoteNextStep, creditNoteSettlement, creditReasonLabel, euro, isCreditNote, isDeadCreditNote } from './sales-credit-note';
import { SalesOffsetSheet } from './sales-offset-sheet';
import { TEMPORARY_DELETION_NOTICE } from '../../shared/deleted-item-notice';
import { SalesLineRestoreSheet } from './sales-line-restore-sheet';
import { salesLineUnavailable, salesUnavailableLineCount, salesLineRequestedQuantity, salesLineWithAvailability, salesAvailabilityBlockReason, salesAllProductsUnavailable, salesFrozenLineChangeAllowed, salesPalletsWithoutUnavailable } from './sales-line-availability';
import { SalesSplitSheet } from './sales-split-sheet';
import { SalesFulfillmentCard } from './sales-fulfillment-card';
import { salesSplitBlockReason } from './sales-split-state';
import type { CreditNoteProposal, ExpectedStock, SalesSplitResult } from '../../core/api/models';
import { IncomingPill } from '../../shared/incoming-pill';
import { brusselsToday, incomingMap, type Incoming } from '../../shared/product-incoming';
import { SalesInvoiceDeclaration } from './sales-invoice-declaration';
import { advanceContentsFor, advanceContentsSummary, advancePlanningHint, isAdvanceInvoice } from './sales-advance-contents-state';
import { SalesAdvanceContents } from './sales-advance-contents';
import { SalesAdvanceInvoices } from './sales-advance-invoices';
import { SalesReceipts } from './sales-receipts';
import { DossierMail } from '../../shared/dossier-mail';
import { SalesDocumentNote } from './sales-document-note';
import { canCreateInvoiceFromQuote, invoiceNotesAgreement, webOrderInvoiceFirst, webOrderInvoiceReady, webOrderNotice, webOrderSendChoice, webOrderSendCopy, webOrderSendsForApproval, WEB_ORDER_RELOADED } from './sales-invoice-actions';
import type { WebOrderAgreement, WebOrderSendMode } from './sales-invoice-actions';
import { leaveInvoice } from './sales-invoice-minimum';
import { SalesWebOrderNote } from './sales-web-order-note';
import { SalesWebOrderSendChoice } from './sales-web-order-send-choice';
import { SalesCustomerAddressNotice } from './sales-customer-address-notice';
import { SalesVatChoice } from './sales-vat-choice';
import { SalesVatChoiceApi, type SalesVatRoute } from '../../core/api/sales-vat-choice-api';
import { isServiceTreatment, vatTreatmentLabel } from './sales-vat-choice-state';
import { CustomerSheet } from '../customers/customer-sheet';
import { advanceAgreementFor, SalesAdvanceAgreement } from './sales-advance-agreement';
import { displayedPaymentTerms, displayedSalesProfit, isAdvanceDocument, isPartnerDocument, skipsShipping, withPaymentState } from './sales-payment-state';
import { LinePriceSource, linePriceState, type LinePriceChoice, type LinePriceState } from './line-price-source';
import { CustomerPriceSaveTrigger, SalesCustomerPriceSave, customerPriceCandidates, type CustomerPriceCandidate, type CustomerPricesSaved } from './sales-customer-price-save';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, HostListener } from '@angular/core';
import { Location } from '@angular/common';
import { CustomerPriceApi } from '../../core/api/customer-price-api';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api/catalog-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { AuctionSettlementSheet, AuctionSheetLine } from './auction-settlement-sheet';
import { PartnerLinkSheet } from './partner-link-sheet';
import { isSettlementInvoice, separateCostPerPiece, salesDocumentKind } from './partner-settlement';
import { REPORT_BACKED_LABEL, REPORT_LOCK_NOTE, isReportBacked, shipsViaReports } from './report-backed';
import { reportBreakdownOf } from './report-backed-breakdown';
import { ReportBackedCostSheet, ReportCostRequest } from './report-backed-cost-sheet';
import { reportLineCost, reportLineMargin, reportMeldingQuery, reportProceeds } from './report-backed-cost';
import { partnerShortName } from '../../shared/partner-short-name';
import { SALES_CHANNELS, channelChoices, channelCode } from './sales-channels';
import { AuthImage } from '../../core/api/auth-image';
import { SalesApi } from '../../core/api/sales-api';
import { mergeOrderAfterSave, shippingFields, shippingSnapshot, withoutShipping } from '../../core/api/sales-shipping';
import { OrderPallet,
  Carrier, Category, Country, Customer, CustomerPortalLink, FreightPricingStrategy, LANGUAGES, LanguageCode,
  MarkupMode, OrderStep, Product, ProductFamily, QuoteEvent, QuoteRevision, PricedLine, SalesExtraLine, SalesLinePriceSource, SalesOrder, SalesOrderLine, SalesOrderView, PurchaseOrderView,
} from '../../core/api/models';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import { HostStickyBand } from '../../shared/host-page';
import type { HostAction, HostMenuItem } from '../../core/platform/host';
import { PageHeader } from '../../shared/page-header';
import { Icon } from '../../shared/icon';
import type { ContextMenuItem } from '../../shared/context-menu';
import { HybridActions } from '../../shared/hybrid-actions';
import { CustomerPicker } from '../../shared/customer-picker';
import { ProductPicker } from '../../shared/product-picker';
import { QUANTITY_UNITS, SalesQuantityEntry, cartonUnits, inCartons } from '../../shared/sales-quantity-entry';
import { DateField } from '../../shared/date-field';
import { WeekField } from '../../shared/week-field';
import { messageOf } from '../../core/api/errors';
import { STANDARD_PAYMENT_TERMS } from '../../core/api/geo';
import { WorkQueue } from '../../core/api/work-queue';
import { escapeHtml, Sheet, Ui } from '../../shared/ui';
import { QuoteSendAi } from './quote-send-ai';
import { QuoteSendAiApi, QuoteSendAiStatus, type QuoteAiSend } from '../../core/api/quote-send-ai-api';
import { LoginRequestApi } from '../../core/api/login-request-api';
import { linkToast } from '../customers/customer-login-state';
import { DesktopViewport, deskViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { CbmPipe, DateNlPipe, DateTimeNlPipe, EurPipe, NumPipe, PctPipe, WeekNlPipe, centUp, costPlusMarkup, hasSubCents, shownDifference } from '../../shared/pipes';
import { QuantityPipe } from '../../shared/quantity.pipe';
import { selectAfterFocus } from '../../shared/number-text';
import { STATUS_LABEL, customerHasQuote, customerMessageIsReadOnly, originalCustomerMessage, internalNotesForDisplay, isWebsiteQuoteRequest, replaceInternalNotesForDisplay, statusClass, websiteCartonRequests, websitePricesSeen, statusOf,
  cancelledByCustomer, customerCanStillChange, documentDeletable, isWebOrder, isWebOrderConflict, openDeliveryTerm, webOrderInvoiceable, webOrderRevision } from './quote-status';
import {
  normalizeManualPalletType, ShippingOrderPatch, ShippingPalletAction, ShippingPlanner,
} from './shipping-planner';
import { checkLayout, copiedLayout, freightGap, isKarOrder, layoutComplete, plannerSpec } from './shipping-planner-model';
import { OrderPallets3d } from './order-pallets-3d';
import { orderPallets3d } from './order-pallets-3d-model';
import { PALLET_LEGACY_MAX_HEIGHT_CM, carrierNoun, carrierWords, type CarrierWords } from './pallet-calculator-model';
import {
  automaticLinePallets, automaticPallets, nextPalletLabel, palletTypeLabel, relabelPallets, shippedPallets, trimPallets,
} from './pallet-stack';
import {
  isLocallyDeletableSalesDocument, salesDocumentLabel,
} from './sales-list-swipe';
import { salesLineSections } from './sales-product-line-groups';
import { SalesPdfSheet } from './sales-pdf-sheet';
import { containerNumberHint, containerPhrase, linkedPurchaseOrderId, salesContainerName, salesContainerNumber } from '../purchasing/container-name';
import { advanceInvoiceBlock, billingKind, billingTag, invoiceActionLabel, invoiceConfirmOptions, isAdvanceBillingInvoice, isDeductionLine, isFinalBillingInvoice } from './sales-advance-billing';
import { SalesAdvanceBillingCard } from './sales-advance-billing-card';
import { SalesPaymentSplit } from './sales-payment-split';
import { SalesAdvanceDeductions } from './sales-advance-deductions';
import { SalesAdvanceInvoiceSheet } from './sales-advance-invoice-sheet';
import { salesCostBuild, type SalesCostRow } from './sales-cost-build';
import { salesStockCostRows } from './sales-stock-cost';
import { StockBatchApi } from '../../core/api/stock-batch-api';
import type { SalesStockCost } from '../../core/api/stock-batch-models';
import { batchFormat } from '../../core/api/stock-batch-units';
import { ProductCostHistorySheet } from '../products/product-cost-history-sheet';
import { salesNumber } from '../../shared/sales-number';

/**
 * What the pallet fits of a draft depend on: the figures on screen belong to the draft when this matches. The spill in
 * it (2026-11-26) is the draft's PICK (order.palletSpillCm), as every other part is the draft's own; the spill the server
 * then counted with (totals.palletSpillCm, 0 when it priced the document without its spill) is an answer, not part of the key.
 * On a document that stores a spill the floor also depends on whether it has a hand layout: the server sets the spill
 * aside only for a document without hand pallets, and counts on the stored spill again once it has them. So "a hand
 * layout or none" is part of the key there: right after Automatisch the figures on screen are still those of the hand
 * layout (the automatic pallets beneath it, counted with the spill), and Zelf indelen must not copy them. A document
 * that stores no spill (every one from before 2026-11-26) has the key it always had.
 */
function layoutKey(order: SalesOrder): string {
  return JSON.stringify([order.loadMode ?? 'PALLETS', order.palletProfile ?? 'EURO_120X80', order.maxPalletHeightCm ?? null,
    order.palletSpillCm ?? null, ...((order.palletSpillCm ?? 0) > 0 ? [order.pallets.length > 0] : []),
    order.lines.map((line) => [line.productId, line.quantity, salesLineUnavailable(line), line.perPiece === true])]);
}

/**
 * Sales order and quote.
 *
 * The server calculates; this screen shows and edits. After every change
 * the priced result comes back, so there is no second calculation engine
 * here to drift from the first.
 */
@Component({
  selector: 'app-sales-editor',
  host: { '[class.sales-wide]': 'landscapeEditor()', '[class.sales-closed-quote]': 'closedQuote()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PalletScanEntry, CompanyResearchCard, CustomerPicker, SalesPaymentSplit, SalesVatChoice, SalesLineRestoreSheet, SalesCustomerPriceSave, CustomerPriceSaveTrigger, SalesSplitSheet, SalesFulfillmentCard, SalesInvoiceDeclaration, SalesAdvanceContents, SalesAdvanceInvoices, SalesDocumentNote, DossierMail, SalesAdvanceAgreement, SalesReceipts, SalesOffsetSheet, SalesAdvanceBillingCard, SalesAdvanceDeductions, SalesAdvanceInvoiceSheet, SalesWebOrderNote, SalesWebOrderSendChoice, SalesCustomerAddressNotice, CustomerSheet, FormsModule, AuthImage, PageHeader, Sheet, ProductPicker, Segmented, DateField, WeekField, QuantityPipe,
            ShippingPlanner, OrderPallets3d, SalesPdfSheet, AuctionSettlementSheet, PartnerLinkSheet, ProductCostHistorySheet, ReportBackedCostSheet, QuoteSendAi,
            EurPipe, NumPipe, PctPipe, CbmPipe, DateNlPipe, DateTimeNlPipe, WeekNlPipe, RouterLink, HostStickyBand, LinePriceSource, IncomingPill, HybridActions, Icon],
  template: `
    @if (view(); as data) {
      <app-page-header #editorHeader [title]="salesNumber(data.order)" [tabName]="customerName() + '\n' + salesNumber(data.order)" [subtitle]="customerName()"
                       [showBack]="true" [hidePhoneBack]="hybrid() || closedQuote()" [showBell]="false"
                       [titleEditable]="mobileCommercialEditable() && !!data.order.number && !data.order.goodsShippedAt"
                       (titleChange)="patch({ number: $event })"
                       [host]="hostPage()" (hostAction)="hostAction($event)">
        <div class="quote-header-actions">
          <!-- 'In verwerking nemen' needs the room on a phone; the hero below carries the same total. -->
          @if (!advanceAgreement() && !webOrderOpen()) {
          <div class="quote-header-total" aria-label="Offertetotaal exclusief btw">
            <span>Totaal</span>
            <strong>{{ data.priced.totals.total | eur: (isPartnerDocument(data.order) ? 2 : 0) }}</strong>
          </div>
          }
          @if (hybrid()) {
            <app-hybrid-actions [items]="hybridActions()" primary="save" [title]="salesNumber(data.order)"
                            (pick)="pickHybridAction($event, editorHeader)" />
          } @else {
            <!-- One primary at a time: with unsaved changes the only next
                 step is saving; once saved, sending takes the spot. -->
            @if (showDocumentSave()) {
              <button class="btn btn--primary btn--sm quote-header-button" type="button"
                      [disabled]="saving() || saveConflict()" (click)="save()">
                {{ saving() ? 'Bezig…' : 'Opslaan' }}
              </button>
            }
            @if (!closedQuote()) {
              <button class="btn btn--sm quote-header-button" type="button"
                      (click)="openPdfSheet()">PDF</button>
            }
            @if (webOrderOpen()) {
              <button class="btn btn--primary btn--sm quote-header-button" type="button"
                      [disabled]="busy() || documentMutationBusy()" style="min-height:44px" (click)="openTake()">In verwerking nemen</button>
            } @else if (canReopen(data)) {
              @if (!closedQuote()) {
                <button class="btn btn--primary btn--sm quote-header-button" type="button"
                        [disabled]="busy() || dirty() || documentMutationBusy()" style="min-height:44px" (click)="reopen()">Heropen</button>
              }
            } @else if (showHeaderSend(data)) {
              <button class="btn btn--sm quote-header-button quote-header-button--send" type="button"
                      [class.quote-header-button--send-quiet]="dirty() || invoiceFirst(data)"
                      [disabled]="sending()"
                      [attr.aria-label]="sendChoice() ? sendLabel(data) : sendForApproval() ? 'Versturen ter goedkeuring' : data.order.sentAt ? 'Offerte opnieuw versturen' : 'Offerte versturen'"
                      (click)="openSend()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
                     stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4 22-7z"/>
                </svg>
                <span>{{ sendChoice() ? (sendChoice()!.defaultMode === 'invoice' ? 'Factuur' : 'Ter goedkeuring') : sendForApproval() ? 'Ter goedkeuring' : data.order.sentAt ? 'Opnieuw' : 'Verstuur' }}</span>
              </button>
            }
            @if (canCancel() && !closedDuo()) {
              <button class="btn btn--sm quote-header-button quote-header-button--desktop" type="button"
                      [disabled]="busy()" (click)="openCancel()">{{ cancelLabel(data, 'Annuleren') }}</button>
            }
          }
        </div>
      </app-page-header>

      @let railSteps = closedDuo() || landscapeEditor();
      <main class="content sales-page erp-workspace erp-workspace--edit erp-workspace--sales">
        <div class="sales-editor-overview" [attr.tabindex]="landscapeEditor() ? 0 : null">
        <!-- A compact cockpit: status, readiness and commercial scale are
             visible before somebody starts editing a long order. -->
        <section class="quote-hero erp-workspace__hero" aria-labelledby="quote-overview-title">
          <div class="quote-hero__top">
            <div>
              <div class="quote-hero__label-row">
                <div class="quote-hero__eyebrow" id="quote-overview-title">
                  {{ documentKind() }}
                </div>
                @if (isWebOrder()) {
                  <span class="website-request-pill">
                    <span aria-hidden="true">↗</span> Websitebestelling
                  </span>
                } @else if (websiteRequest(data.order)) {
                  <span class="website-request-pill">
                    <span aria-hidden="true">↗</span> Nieuwe aanvraag
                  </span>
                }
              </div>
              @if (orderCustomer()) {
                <!-- The name opens the customer sheet (Klant bewerken, as in Klanten) over the document. -->
                <button class="quote-hero__customer hero-customer" type="button" aria-haspopup="dialog" (click)="openCustomer()"><span class="hero-customer__name">{{ customerName() }}</span><span class="hero-customer__chev" aria-hidden="true">›</span></button>
              } @else {
                <div class="quote-hero__customer">{{ customerName() }}</div>
              }
              <div class="quote-hero__meta">
                {{ data.order.countryCode || 'Nog geen leverland' }}
                · {{ isServiceDoc() ? 'dienst' : data.order.incoterm || 'Geen incoterm' }}
              </div>
              @if (billingTag(); as tag) { <a class="adv-tag" [routerLink]="['/sales', billingQuoteId()]">{{ tag }}</a> }
            </div>
            <button class="history-button" type="button" (click)="toggleHistory()"
                    [attr.aria-expanded]="historyOpen()" aria-controls="quote-history">
              <span class="badge" [class]="'badge--' + statusOf(data).cls">
                {{ statusOf(data).label }}
              </span>
              @if (data.order.sourceQuoteId && data.sourceQuoteNumber) {
                <a class="quote-hero__link" [routerLink]="['/sales', data.order.sourceQuoteId]" (click)="$event.stopPropagation()">uit {{ data.sourceQuoteNumber }}</a>
              } @else if (data.invoicedAsId) {
                <a class="quote-hero__link" [routerLink]="['/sales', data.invoicedAsId]" (click)="$event.stopPropagation()">{{ data.invoicedAs || 'Conceptfactuur' }}</a>
              }
              <span aria-hidden="true" class="history-button__chev"
                    [class.history-button__chev--open]="historyOpen()">⌄</span>
              <span class="sr-only">Geschiedenis tonen</span>
            </button>
          </div>

          <div class="quote-hero__facts" aria-label="Offerte-overzicht">
            @if (isAdvanceInvoice(data)) {
            <div class="hero-fact"><span class="hero-fact__label">Producten</span><strong>{{ advanceSummary(data).lines ?? '—' }}</strong><span>{{ advanceSummary(data).pieces }}</span></div>
            <div class="hero-fact"><span class="hero-fact__label">Lading container</span><strong>{{ advanceSummary(data).load }}</strong><span>{{ advanceSummary(data).volume }}</span></div>
            } @else {<div class="hero-fact">
              @if (isServiceDoc() && !isCreditNoteDoc()) {
              <span class="hero-fact__label">Regels</span>
              <strong>{{ (data.order.extraLines ?? []).length }}</strong>
              <span>zonder producten</span>
              } @else {
              <span class="hero-fact__label">Producten</span>
              <strong>{{ data.priced.lines.length }}</strong>
              <span>{{ data.priced.totals.pieces | num }} {{ quantityLabel(data.priced.lines) }}</span>
              }
            </div>
            @if (isCreditNoteDoc()) {
            <!-- A credit note delivers nothing: the tile that matters is the tegoed. -->
            <div class="hero-fact">
              <span class="hero-fact__label">Tegoed</span>
              <strong>{{ data.priced.totals.totalInclVat | eur: 0 }}</strong>
              <span>{{ data.order.status === 'CONCEPT' ? 'incl. btw · na uitreiken' : 'incl. btw' }}</span>
            </div>
            } @else if (reportLocked()) {
            <!-- From Veilingverkopen: nothing is delivered; what the meldingen brought in is the figure. -->
            <div class="hero-fact">
              <span class="hero-fact__label">Netto opbrengst</span>
              <strong>{{ reportNetFigure() === null ? '—' : (reportNetFigure()! | eur: 0) }}</strong>
              <span>{{ reportMeldingenLine() }}</span>
            </div>
            } @else if (isServiceDoc()) {
            <!-- A service: nothing is delivered. -->
            <div class="hero-fact">
              <span class="hero-fact__label">Soort</span>
              <strong>Dienst</strong>
              <span>geen levering</span>
            </div>
            } @else {
            <div class="hero-fact">
              <span class="hero-fact__label">Levering</span>
              @if (isLooseCartons(data)) {
                <strong>{{ data.priced.totals.cbm | cbm }}</strong>
                <span>
                  {{ data.priced.totals.cartons | num }}
                  {{ data.priced.totals.cartons === 1 ? 'losse doos' : 'losse dozen' }}
                </span>
              } @else {
                <strong>{{ palletFigure(data) }}</strong>
                <span>
                  {{ loadNoun(data, palletTotal(data)) }}
                </span>
              }
            </div>
            }
            }
            <div class="hero-fact hero-fact--total">
              @if (advanceAgreement()) {
                <span class="hero-fact__label">Betaalplan</span><strong>{{ advanceAgreement()!.rows.length }} termijnen</strong><span>Slotfactuur na verkoop</span>
              } @else {
              <span class="hero-fact__label">{{ isCreditNoteDoc() ? 'Totaal creditnota' : isInvoiceDoc() ? 'Factuurtotaal' : 'Offertetotaal' }}</span>
              <strong>{{ data.priced.totals.total | eur: (isPartnerDocument(data.order) ? 2 : 0) }}</strong>
              <span>{{ data.priced.totals.vatLegalMention ? 'BTW verlegd' : 'excl. BTW' }}</span>
              }
            </div>
          </div>

          @if (!isPartnerDocument(data.order) && !reportLocked() && data.advanceBilling?.stage !== 'ADVANCE' && data.order.countryCode && data.priced.validation.minOrderValue > 0) {
            <!-- The country's minimum rides with the totals, in view the
                 whole time you build; green the moment it is met. -->
            <div class="hero-min" [class.hero-min--ok]="data.priced.validation.meetsMinimum" role="status">
              <span class="hero-min__label">Minimumorder {{ data.priced.validation.minOrderValue | eur: 0 }}</span>
              <b>
                @if (data.priced.validation.meetsMinimum) { ✓ bereikt }
                @else { nog − {{ data.priced.validation.shortfall | eur: 0 }} }
              </b>
              <i class="hero-min__track" aria-hidden="true"><i [style.width.%]="minimumPercent()"></i></i>
            </div>
          }

          @if (data.awaitingResend) {
            <!-- An adopted proposal drops the quote back to concept, but the
                 customer is still waiting. Keep saying so until it goes out. -->
            <button class="hero-waiting" type="button" (click)="openSend()">
              <i aria-hidden="true">⏳</i>
              <span><b>Klant wacht op de nieuwe versie</b> — voorstel overgenomen, nog niet verstuurd</span>
              <b class="hero-waiting__go" aria-hidden="true">Verstuur ›</b>
            </button>
          }

          @if (historyOpen()) {
            <div class="quote-history" id="quote-history">
              <div class="quote-history__title">Geschiedenis</div>
              @for (step of history(); track step.id) {
                <div class="step" [class.step--customer]="step.byCustomer">
                  <span class="step__dot"></span>
                  <div class="step__body">
                    <div class="step__title">{{ step.summary }}</div>
                    <div class="step__meta">
                      {{ step.at | dateTimeNl }}@if (step.actor) { · {{ step.actor }} }
                    </div>
                    @if (step.detail) { <div class="step__detail">{{ step.detail }}</div> }
                  </div>
                </div>
              } @empty {
                <p class="small muted">Nog niets gebeurd met deze offerte.</p>
              }
            </div>
          }
        </section>

        <app-pallet-scan-entry class="scan-summary" [view]="data" [customer]="customerName()" [disabled]="dirty() || saving() || pricingStale()" />
        @if (deliveryAction(data); as term) {
          <section class="term-action" aria-labelledby="term-heading">
            @if (term === 'send') {
              <div>
                <strong id="term-heading">Levertermijn versturen</strong>
                <span>Alle leverweken zijn ingevuld. Controleer de offerte en de ontvanger voor je verstuurt.</span>
              </div>
              <button type="button" class="btn btn--sm btn--primary" aria-haspopup="dialog"
                      [disabled]="saving() || sending() || busy() || dirty() || !!saveError() || saveConflict()"
                      (click)="openSend()">Mail controleren</button>
            } @else {
              <div>
                <strong id="term-heading">Levertermijn invullen</strong>
                <span>{{ term.line.description || term.line.sku || 'Product ' + term.line.productId }}</span>
              </div>
              <button type="button" class="btn btn--sm btn--primary"
                      [disabled]="saving() || sending() || busy() || saveConflict()"
                      (click)="openDeliveryWeek(term.line.productId)">Leverweek kiezen</button>
            }
          </section>
        }
        <!-- Keep the state of a website order next to the open promise. Only its lead is the live
             region; the compare line follows typing and saving and would be read out again each time. -->
        @if (webOrderNotice(); as notice) {
          <div class="web-order-banner">
            <p role="status"><span aria-hidden="true">↗</span> <b>Websitebestelling</b> · {{ notice.lead }}</p>
            @for (line of notice.lines; track line.text) { <p [class.web-order-banner__gold]="line.gold">{{ line.text }}</p> }
          </div>
        }
        <!-- The customer record lacks the address an invoice needs: said where staff work on the document, with the
             delivery address of the order as the one-step fix. Renders nothing (and takes no room) otherwise. -->
        <app-sales-customer-address-notice [view]="data" [blocked]="dirty() || saving() || sending() || documentMutationBusy()" (changed)="customerAddressTaken($event)" />
        <app-dossier-mail kind="sales" [recordId]="data.order.id" [version]="mailVersion()" [sale]="data" [history]="history()" />

        <app-sales-advance-invoices [order]="data.order" [containerName]="containerLabel()" />
        <app-sales-advance-billing [view]="data" variant="ios" [blocked]="dirty() || saving() || sending() || documentMutationBusy() || invoiceBlockedByOrder(data)" (create)="openAdvanceSheet()" (finalInvoice)="makeInvoiceFromEditor(data)" />
        <app-sales-document-note [notes]="mobileCustomerAuthoredMessage(data) ? mobileCustomerNote(data) : data.order.notes" [fromCustomer]="mobileCustomerAuthoredMessage(data)" [order]="!!(data.webOrder || data.delivery)" />
        <!-- Mounted only when there is something to show: an empty host with its margin would move every plain document. -->
        @if (data.webOrder || data.delivery) {
          <app-sales-web-order-note class="web-order-note" [view]="data" [blocked]="dirty() || saving() || sending() || documentMutationBusy()" (changed)="webOrderMailed($event)" />
        }
        <app-sales-fulfillment-card [view]="data" [blocked]="dirty() || saving() || mobileSplitBusy()" (changed)="mobileFulfillmentChanged($event)" />
        @if (!data.order.goodsShippedAt && !data.fulfillment && !isPartnerDocument(data.order) && !isCreditNoteDoc() && !isWebOrder() && !isServiceDoc()) {
          <section class="mobile-split-entry"><div><b>Een deel later leveren?</b><span>{{ mobileSplitBlockReason(data) || 'Verplaats producten naar een gekoppelde nalevering.' }}</span></div><button class="btn btn--sm" type="button" [disabled]="!!mobileSplitBlockReason(data) || dirty() || saving() || sending() || documentMutationBusy() || invoiceConversionBusy()" (click)="openMobileSplit()">Order splitsen</button></section>
        }

        @if (saveError()) {
          <div class="alert alert--warn quote-action-error" role="alert" data-save-alert>
            <span class="alert__icon">!</span>
            <div class="grow"><b>Nog niet opgeslagen</b><div class="small">{{ saveError() }}</div></div>
            <div class="quote-action-error__actions">
              <button class="btn btn--sm" [class.btn--primary]="saveConflict()" type="button" [disabled]="saving()"
                      (click)="reloadLatestOrder()">{{ saveConflict() ? 'Laatste versie laden' : 'Serverversie laden' }}</button>
              @if (!saveConflict()) {
                <button class="btn btn--sm btn--primary" type="button" [disabled]="saving() || !dirty()"
                        (click)="save()">Opnieuw opslaan</button>
              }
            </div>
          </div>
        } @else if (previewError()) {
          <div class="alert alert--warn quote-action-error" role="alert">
            <span class="alert__icon">!</span>
            <div class="grow"><b>Prijsvoorbeeld is mogelijk verouderd</b><div class="small">{{ previewError() }}</div></div>
            <button class="btn btn--sm" type="button" (click)="retryPreview()">Prijzen opnieuw berekenen</button>
          </div>
        }

        @if (referenceError()) {
          <div class="alert alert--warn reference-alert" role="status">
            <span class="alert__icon">!</span>
            <div class="grow">
              <b>Keuzelijsten konden niet volledig laden</b>
              <div class="small">{{ referenceError() }}</div>
            </div>
            <button class="btn btn--sm" type="button" (click)="retryReference()">Opnieuw</button>
          </div>
        }

        @if ((websiteRequest(data.order) || (isWebOrder() && data.order.status === 'CONCEPT')) && !customerChanged()) {
          <app-company-research kind="SALE" [requestId]="data.order.id" [compact]="true"
            [identity]="data.order.customerId + '|' + orderCustomer()?.company + '|' + orderCustomer()?.countryCode + '|' + orderCustomer()?.vatNumber" />
        }
        @if (websiteRequest(data.order)) {
          <section class="website-review card" aria-labelledby="website-review-title">
            <header class="website-review__head">
              <div>
                @if (!isWebOrder()) {
                  <span class="website-review__eyebrow">Eerste controle</span>
                  <h2 id="website-review-title">Maak de websiteaanvraag klaar als offerte</h2>
                  <p>Controleer de aanvraag op deze drie punten vóór u ze naar de klant verstuurt.</p>
                } @else {
                  <span class="website-review__eyebrow">Controle</span>
                  <h2 id="website-review-title">Controleer de websitebestelling</h2>
                  <p>Controleer deze drie punten. Ongewijzigd: factuur maken zonder versturen. Gewijzigd: versturen ter goedkeuring.</p>
                }
              </div>
              <span class="website-review__source">Bron: website</span>
            </header>
            <div class="website-review__grid">
              <button type="button" (click)="scrollToSection('order-lines')">
                <span class="website-review__step">1 · Producten, dozen &amp; prijzen</span>
                <strong>{{ data.priced.totals.pieces | num }} {{ quantityLabel(data.priced.lines) }} · {{ data.priced.totals.cartons | num }} dozen</strong>
                <small>Huidig offertetotaal {{ data.priced.totals.total | eur }} · controleer de stukprijzen.</small>
                @if (!isWebOrder()) { <small class="website-review__prices">{{ websitePricesSeen(data).text }}</small> }
                @if (websiteCartons(data.order).length) {
                  <em class="website-review__warning">
                    {{ websiteCartons(data.order).length }}
                    {{ websiteCartons(data.order).length === 1 ? 'product heeft' : 'producten hebben' }}
                    nog geen bevestigde doosinhoud
                  </em>
                  @for (request of websiteCartons(data.order); track request.productId ?? request.sku) {
                    <small>
                      {{ request.sku || ('Product ' + request.productId) }} ·
                      {{ request.cartons || '?' }} {{ isWebOrder() ? 'bestelde' : 'aangevraagde' }} dozen
                    </small>
                  }
                } @else {
                  <small>Aantallen volgen per product het bestelveelvoud (doos, display of stuk).</small>
                }
                <span class="website-review__go">Productregels controleren ›</span>
              </button>
              <button type="button" (click)="scrollToSection('quote-setup')">
                <span class="website-review__step">2 · Klant &amp; btw</span>
                <strong>{{ vatLabel(data.priced.totals.vatTreatment) }}</strong>
                <small>BTW-nummer: {{ customerVatNumber() || 'ontbreekt' }}</small>
                @if (data.priced.totals.vatTreatment === 'INTRACOMMUNAUTAIR') {
                  <em class="website-review__warning">
                    Bekijk de VIES-controle bij Bedrijfscheck. Controleer de btw-behandeling vóór verzending.
                  </em>
                } @else {
                  <small>Controleer klant, land en btw-behandeling.</small>
                }
                <span class="website-review__go">Klantgegevens controleren ›</span>
              </button>
              <button type="button" (click)="scrollToSection('quote-logistics')">
                <span class="website-review__step">3 · Levering &amp; vracht</span>
                <strong>{{ freightStrategyLabel(data) }}</strong>
                <small>
                  @if (data.order.freight === 'TE_BEPALEN' || karFreightOpen(data)) {
                    Vrachtprijs moet nog worden ingevuld
                  } @else {
                    {{ data.priced.totals.freight | eur }} vracht
                  }
                </small>
                <span class="website-review__go">Levering controleren ›</span>
              </button>
            </div>
          </section>
        }

        @if (isCreditNoteDoc() && data.creditedInvoiceNumber) {
          <div class="credit-banner" role="status"><span aria-hidden="true">↩</span><span><b>Creditnota op <a [routerLink]="['/sales', data.creditedInvoiceId]">{{ data.creditedInvoiceNumber }}</a></b> · alleen regels van die factuur, hoogstens de gefactureerde aantallen.</span></div>
        }
        @if (advanceAgreement(); as agreement) {
          <app-sales-advance-agreement [agreement]="agreement" />
        } @else if (!canEdit() && isCreditNoteDoc()) {
          <div class="alert alert--info quote-lock">
            <span class="alert__icon">✓</span>
            <div class="grow">
              <b>Deze creditnota staat vast</b>
              <div class="small">Bedragen veranderen niet meer; het tegoed handel je af bij Controle.</div>
            </div>
          </div>
        } @else if (isInvoiceDoc() && canReopen(data)) {
          <div class="alert alert--info quote-lock">
            <div class="grow"><b>Factuur bewerken</b>
              <div class="small">Heropen de factuur als concept om wijzigingen aan te brengen.</div>
            </div>
            <button type="button" class="btn btn--sm" [disabled]="busy() || saving() || sending() || dirty() || documentMutationBusy()"
                    (click)="reopen()">Heropenen</button>
          </div>
        } @else if (isInvoiceDoc() && data.order.goodsShippedAt && data.order.status === 'CONCEPT') {
          <div class="alert alert--info quote-lock" role="status">
            <div class="grow"><b>Factuur heropend</b><div class="small">{{ shippedDraftNote }}</div></div>
          </div>
        } @else if (!canEdit() && !webOrderOpen()) {
          <div class="alert alert--info quote-lock">
            <span class="alert__icon">✓</span>
            <div class="grow">
              <b>Deze {{ data.order.docType === 'FACTUUR' ? 'factuur' : isWebOrder() ? 'versie van de bestelling' : 'offerteversie' }} staat vast</b>
              <div class="small">
                Klant, aantallen en prijzen veranderen niet meer via dit scherm.
                {{ canEditTerms() ? 'Transport en leverweken kun je aanpassen zolang de ' + documentWord() + ' nog openstaat. Transport wordt automatisch opgeslagen.' : 'Deze ' + documentWord() + ' is afgesloten; transport kan niet meer worden aangepast.' }}
              </div>
            </div>
            <button class="btn btn--sm" type="button" [disabled]="busy()"
                    (click)="duplicate()">{{ copyActionLabel(data) }}</button>
          </div>
        }
        @if (reportLocked() && canEdit()) {
          <div class="alert alert--info quote-lock">
            <span class="alert__icon">✓</span>
            <div class="grow"><b>{{ reportBackedLabel }}</b><div class="small">{{ reportLockNote }}</div></div>
            <a class="btn btn--sm" routerLink="/veilingverkopen" [queryParams]="reportMeldingLink()">Veilingverkopen</a>
          </div>
        }

        @if (pendingRevision(); as revision) {
          <section class="card revision-card" id="quote-revision" aria-labelledby="revision-title">
            <div class="card__head">
              <h2 id="revision-title">De klant vraagt een wijziging</h2>
              <span class="spacer"></span>
              <span class="badge badge--gold">wacht op ons</span>
            </div>
            <div class="card__body">
              @if (revision.message) {
                <p class="small" style="margin-bottom:10px">"{{ revision.message }}"</p>
              }
              <div class="small muted" style="margin-bottom:12px">
                Voorgesteld door {{ revision.proposedBy || 'de klant' }}
              </div>
              @for (line of revision.lines; track line.productId) {
                <div class="stat-row">
                  <span>{{ productName(line.productId) }}</span>
                  <span class="num">
                    {{ currentQuantity(line.productId) | num }} → <b>{{ line.quantity | num }}</b>
                  </span>
                </div>
              }
              <div class="mt-12">
                <!-- The explanation lives inside each button: no paragraph to
                     misalign, and the choice explains itself at the point of
                     tapping. -->
                <button class="btn btn--primary btn--block btn--stacked" type="button"
                        (click)="approve(revision, true)">
                  <span>Wijzigen</span>
                  <span class="btn__sub">overnemen en zelf nog bijsturen</span>
                </button>
                <button class="btn btn--block btn--stacked mt-8" type="button"
                        (click)="approve(revision, false)">
                  <span>Overnemen</span>
                  <span class="btn__sub">precies zoals de klant vroeg</span>
                </button>
                <button class="btn btn--block btn--quiet mt-8" type="button"
                        (click)="reject(revision)">Afwijzen</button>
              </div>
            </div>
          </section>
        }

        </div>
        <div class="workflow-layout erp-workspace__layout">
        <nav class="workflow-nav erp-workspace__section-nav" hostStickyBand aria-label="Onderdelen van de offerte">
          @if (closedQuote()) {
            <div class="sales-editor-tools" role="group" aria-label="Offerteacties">
              <button type="button" (click)="editorHeader.back()">
                <app-icon name="chevron-left" [size]="20" />Terug
              </button>
              <button type="button" aria-haspopup="dialog" (click)="openPdfSheet()">
                <app-icon name="pdf" [size]="20" />PDF
              </button>
              @if (!webOrderOpen() && canReopen(data)) {
                <button type="button" aria-haspopup="dialog" [disabled]="busy() || dirty() || documentMutationBusy()"
                        (click)="reopen()">
                  <app-icon name="restore" [size]="19" />Heropen
                </button>
              }
            </div>
          }
          @if (railSteps) {
            <button type="button" class="sales-step-arrow" [attr.aria-disabled]="phoneStepAt() === 0"
                    [attr.aria-label]="phoneStepAt() ? 'Terug naar ' + phoneStepLabels[phoneSteps()[phoneStepAt() - 1]] : 'Vorige stap'"
                    (click)="phoneStepAt() > 0 && previousPhoneStep()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 15 7-7 7 7"/></svg>
            </button>
          }
          <div class="sales-step-list">
          @for (item of workflowNav(); track item.id; let number = $index) {
            <!-- On the phone, Status lives inside the Controle step; an
                 invoice has no send step at all. -->
            @if (item.id !== 'quote-status' ? true : (desktop.active() && !isInvoiceDoc())) {
            @let current = desktop.active() ? activeSection() === item.id : stepOfId(item.id) === phoneStep();
            @let caption = railSteps ? phoneStepLabels[stepOfId(item.id)] : item.label;
            @let hint = workflowHint(item.id);
            <button type="button"
                    class="erp-workspace__section-link"
                    [class.workflow-nav__active]="current"
                    [class.active]="current"
                    [class.erp-workspace__section-link--complete]="workflowComplete(item.id)"
                    [class.erp-workspace__section-link--attention]="workflowAttention(item.id)"
                    [attr.aria-controls]="railSteps ? item.id : null"
                    [attr.aria-current]="current ? 'step' : null"
                    [attr.aria-label]="(railSteps ? 'Stap ' + (number + 1) + ' van ' + phoneSteps().length + ', ' : '') + caption + ': ' + hint"
                    [attr.title]="railSteps ? hint : null"
                    (click)="goToStep(item.id)">
              <span class="workflow-nav__mark erp-workspace__section-mark" aria-hidden="true">{{ railSteps ? number + 1 : workflowMark(item.id, number + 1) }}</span>
              <span class="workflow-nav__copy erp-workspace__section-copy">
                <b>{{ caption }}</b>
                <small>{{ hint }}</small>
              </span>
            </button>
            }
          }
          </div>
          @if (railSteps) {
            @let next = phoneSteps()[phoneStepAt() + 1];
            <button type="button" class="sales-step-arrow" [attr.aria-disabled]="next == null"
                    [attr.aria-label]="next == null ? 'Volgende stap' : 'Volgende: ' + phoneStepLabels[next]"
                    (click)="next != null && nextPhoneStep()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg>
            </button>
            <span class="sr-only" role="status">Stap {{ phoneStepAt() + 1 }} van {{ phoneSteps().length }}, {{ phoneStepLabels[phoneStep()] }}</span>
          }
        </nav>
        <div class="workflow-content erp-workspace__content">


        <!-- ==================================== order -->
        @if (continuousForm() || phoneStep() === 0) {
        <section class="card form-card erp-workspace__section" id="quote-setup" aria-labelledby="quote-setup-title">
          <button class="section-toggle" type="button" (click)="toggle('order')"
                  [attr.aria-expanded]="isOpen('order')" aria-controls="quote-setup-body">
            <span class="section-toggle__number">1</span>
            <span class="section-toggle__copy">
              <strong id="quote-setup-title">{{ isCreditNoteDoc() ? 'Klant & creditnota' : 'Klant & offerte' }}</strong>
              <span>{{ orderSummary() }}</span>
            </span>
            <span class="section-toggle__chev" aria-hidden="true"
                  [class.section-toggle__chev--open]="isOpen('order')">›</span>
          </button>
          <div class="collapse" id="quote-setup-body"
               [class.collapse--open]="isOpen('order')"><div class="collapse__inner">
          <div class="card__body">
            <fieldset class="form-lock" [disabled]="!canEdit()">
            @if (isCreditNoteDoc()) {
            <p class="card-intro">Klant en leverland volgen de factuur. Kies de datum; de toelichting staat onder de reden op de creditnota.</p>
            } @else {
            <p class="card-intro">
              Kies eerst voor wie de offerte is. Leverland en voorwaarden worden waar mogelijk
              van de klant overgenomen.
            </p>
            }
            <div class="form-grid">
              <div class="field span-2">
                <label class="req" for="so-customer">Klant</label>
                <app-customer-picker buttonId="so-customer" [customers]="customers()" [value]="data.order.customerId"
                    [disabled]="mobileFinanciallyLocked() || isCreditNoteDoc() || advanceLocked() || reportLocked()"
                    (changed)="setCustomer($event)" />
                @if (isCreditNoteDoc() && data.creditedInvoiceNumber) { <span class="hint">Klant en land volgen factuur <a [routerLink]="['/sales', data.creditedInvoiceId]">{{ data.creditedInvoiceNumber }} ›</a></span> }
                @else if (customerVatNumber()) { <span class="hint">BTW {{ customerVatNumber() }} · {{ vatLabel(data.priced.totals.vatTreatment) }}</span> }
              </div>
              <div class="span-2"><app-sales-vat-choice variant="ios" [view]="data" [blocked]="dirty() || saving() || sending() || documentMutationBusy()" [save]="saveVatChoice" /></div>
              <div class="field-duo">
                <div class="field">
                  <label class="req" for="so-country">Land van levering</label>
                  <select class="select" id="so-country" [disabled]="mobileFinanciallyLocked() || isCreditNoteDoc() || advanceLocked() || reportLocked()" [ngModel]="data.order.countryCode"
                          (ngModelChange)="patch({ countryCode: $event })">
                    @for (country of countries(); track country.code) {
                      <option [ngValue]="country.code">{{ country.name }}</option>
                    }
                  </select>
                </div>
                @if (!isServiceDoc()) {
                <div class="field">
                  <label for="so-incoterm">Incoterm</label>
                  <select class="select" id="so-incoterm" [ngModel]="data.order.incoterm"
                          (ngModelChange)="patch({ incoterm: $event })">
                    @for (term of incoterms; track term) {
                      <option [ngValue]="term">{{ term }}</option>
                    }
                  </select>
                </div>
                }
              </div>
              <div class="field">
                <label for="so-pay">Betaalvoorwaarden <span class="opt"></span></label>
                <select class="select" id="so-pay" [ngModel]="paymentChoice()"
                        (ngModelChange)="pickPaymentTerms($event)">
                  <option value="">Van de klant{{ customerPaymentTerms() ? ' · ' + customerPaymentTerms() : '' }}</option>
                  @for (term of paymentTermsList; track term) {
                    <option [value]="term">{{ term }}</option>
                  }
                  <option value="__other__">Anders…</option>
                </select>
                @if (customPaymentTerms()) {
                  <input class="input mt-8" aria-label="Eigen betaalvoorwaarden"
                         placeholder="Eigen voorwaarden…" [ngModel]="data.order.paymentTerms"
                         (ngModelChange)="patch({ paymentTerms: $event })" />
                }
                <app-sales-payment-split variant="ios" [terms]="effectivePaymentTerms()" [fromCustomer]="!data.order.paymentTerms" [totalEur]="paymentSplitTotal(data)"
                                         [receivedEur]="paymentSplitReceived(data)" [editable]="canEdit()" (termsChange)="setPaymentSplit($event)" />
                <span class="hint">
                  Standaard gebruiken we de voorwaarden uit het klantprofiel.
                </span>
              </div>
              <div class="field">
                <label for="so-channel">Verkoopkanaal</label>
                <select class="select" id="so-channel" [disabled]="mobileFinanciallyLocked()" [ngModel]="channelCode(data.order.salesChannel)" (ngModelChange)="patch({ salesChannel: $event })">
                  @for (channel of channels; track channel.code) { <option [value]="channel.code">{{ channel.label }}</option> }
                </select>
                <span class="hint">{{ channelHint(data.order.salesChannel) }}</span>
              </div>
              <div class="field">
                <label for="so-date">Datum</label>
                <app-date-field fieldId="so-date" [value]="data.order.orderDate"
                                (valueChange)="setOrderDate($event)" />
              </div>
              @if (isCreditNoteDoc()) {
                <div class="field">
                  <label for="so-credit-reason">Reden</label>
                  <input class="input" id="so-credit-reason" [value]="creditReason()" readonly aria-readonly="true" />
                  <span class="hint">Vast sinds het maken van de creditnota; de toelichting hieronder staat eronder op het document.</span>
                </div>
              } @else if (isInvoiceDoc()) {
                <div class="field">
                  <label for="so-due">Vervaldatum</label>
                  <app-date-field fieldId="so-due" [value]="data.order.invoiceDueDate ?? ''"
                                  (valueChange)="patch({ invoiceDueDate: $event })" />
                  <span class="hint">Tot wanneer de klant heeft om te betalen.</span>
                </div>
              } @else {
                <div class="field">
                  <label for="so-valid">Geldig tot</label>
                  <app-date-field fieldId="so-valid" [value]="data.order.validUntil"
                                  (valueChange)="patch({ validUntil: $event })" />
                </div>
              }
            </div>

            <details class="progressive-panel"
                     [open]="!!data.order.notes || !!visibleInternalNotes(data.order)">
              <summary>
                <span>Notities</span>
                <span class="progressive-panel__summary">
                  {{ data.order.notes || visibleInternalNotes(data.order) ? 'ingevuld' : 'optioneel' }}
                </span>
              </summary>
              <div class="progressive-panel__body form-grid">
                <div class="field span-2">
                  <label for="so-notes">{{ mobileCustomerAuthoredMessage(data) ? 'Bericht van klant' : 'Documentnotitie' }} <span class="opt"></span></label>
                  <textarea class="textarea" id="so-notes" [readonly]="mobileCustomerAuthoredMessage(data)" [ngModel]="mobileCustomerAuthoredMessage(data) ? mobileCustomerNote(data) : data.order.notes"
                            (ngModelChange)="!mobileCustomerAuthoredMessage(data) && patch({ notes: $event })"
                            placeholder="Bijvoorbeeld een afspraak of persoonlijke toelichting."></textarea>
                  <span class="hint">{{ mobileCustomerAuthoredMessage(data) ? (isWebOrder() || data.delivery ? 'Bij de bestelling' : 'Originele aanvraag') + ' · alleen lezen. Gebruik interne notities voor je eigen aanvulling.' : 'Zichtbaar voor de klant.' }}</span>
                </div>
                <div class="field span-2">
                  <label for="so-internal">Interne notities <span class="opt"></span></label>
                  <textarea class="textarea" id="so-internal"
                            [ngModel]="visibleInternalNotes(data.order)"
                            (ngModelChange)="setVisibleInternalNotes($event)"
                            placeholder="Wat moet het team over deze order weten?"></textarea>
                  <span class="hint">Alleen zichtbaar in het ERP.</span>
                </div>
              </div>
            </details>
            </fieldset>
          </div>
          </div></div>
        </section>

        <!-- Pricing is important but not part of every edit. It remains one
             obvious, resumable section instead of a wall of fields. -->

        }

        <!-- ==================================== lines -->
        @if (continuousForm() || phoneStep() === 1) {
        @if (isAdvanceInvoice(data)) { <section id="order-lines" class="erp-workspace__section"><app-sales-advance-contents [view]="data" [products]="products()" /></section> } @else {<section class="card products-card erp-workspace__section" id="order-lines" aria-labelledby="order-lines-title">
          <div class="products-card__head">
            <div class="section-heading">
              <span class="section-heading__number">2</span>
              <div>
                <h2 id="order-lines-title">Producten</h2>
                <p>{{ data.priced.lines.length ? (data.priced.totals.pieces | num) + ' ' + quantityLabel(data.priced.lines) + (isCreditNoteDoc() ? ' op deze creditnota' : ' in deze offerte') : (isCreditNoteDoc() ? 'Alleen regels van de factuur, hoogstens de gefactureerde aantallen' : 'Bouw de offerte regel voor regel op') }}</p>
              </div>
            </div>
            @if (data.priced.lines.length && !isCreditNoteDoc()) {
              <button class="btn btn--primary btn--sm add-product" type="button"
                      [disabled]="!mobileCommercialEditable() || !available().length" (click)="openPicker()">
                <span aria-hidden="true">＋</span> Product
              </button>
            }
          </div>

          @if (data.priced.lines.length) {
            <button type="button" class="studio-order-summary" (click)="scrollToSection('quote-check')">
              <span>Producttotaal excl. btw</span>
              <strong>{{ data.priced.totals.goodsTotal | eur }}</strong>
              <span aria-hidden="true">›</span>
            </button>
            @if (mobileCommercialEditable() && !isCreditNoteDoc()) {
              <app-segmented class="line-entry" variant="ios" label="Aantal invoeren in" [options]="quantityUnits" [value]="quantityEntry.unit()" (changed)="setQuantityEntry($event)" />
            }
          }
            @if (!isCreditNoteDoc() && !reportLocked() && !data.order.goodsShippedAt) {
              @if (stockGuide.failed()) { <p class="alert alert--warn" role="alert">Tijdelijke voorraad niet geladen. Je ziet de gewone voorraad.</p> }
              @else if (stockGuide.snapshot()?.enabled) {
                <p class="small muted" style="padding:8px 16px;line-height:1.45">Tijdelijke verkoopvoorraad aan. Controleer de levertermijn op het klantdocument.</p>
              }
            }
          @if (allProductsUnavailable()) { <p class="line-availability-notice" role="status">Alle producten staan tijdelijk op 0. Je kunt dit concept bewaren; herstel minstens één product voordat je verstuurt of uitgeeft.</p> }
          <div class="product-lines">
            @if (data.priced.lines.length) {
            @for (section of lineSections(); track section.key) {
              <section class="po-line-section"
                       [attr.aria-labelledby]="'sales-line-category-' + section.key">
                <header class="po-line-section__head">
                  <h3 [id]="'sales-line-category-' + section.key">{{ section.label }}</h3>
                  <span>{{ section.lines.length }} product{{ section.lines.length === 1 ? '' : 'en' }}</span>
                </header>
                @for (familyGroup of section.families; track familyGroup.key) {
                <section class="po-family"
                         [attr.aria-labelledby]="'sales-line-family-' + familyGroup.key">
                  <header class="po-family__head">
                    <span class="po-family__identity">
                      <small>{{ familyGroup.familyId === null ? 'Los product' : 'Productreeks' }}</small>
                      <strong [id]="'sales-line-family-' + familyGroup.key">{{ familyGroup.label }}</strong>
                      @if (familyGroup.swatches.length) {
                        <span class="po-family__swatches"
                              [attr.aria-label]="'Kleuren in ' + familyGroup.label">
                          @for (swatch of familyGroup.swatches; track swatch.key) {
                            <i class="line-colour-dot" [class.line-colour-dot--empty]="!swatch.hex"
                               [style.background]="swatch.hex || 'transparent'"
                               [title]="swatch.label"></i>
                          }
                        </span>
                      }
                    </span>
                    <span class="po-family__totals">
                      <strong>{{ familyGroup.lines.length }}
                        {{ familyGroup.lines.length === 1 ? 'variant' : 'varianten' }}</strong>
                      @if (unavailableLineCount(familyGroup.lines) === familyGroup.lines.length) {
                        <small>Tijdelijk niet beschikbaar</small><b>—</b>
                      } @else {
                        <small>{{ familyGroup.pieces | num }} {{ quantityLabel(familyGroup.lines) }} · {{ familyGroup.cartons | num }} {{ familyGroup.cartons === 1 ? 'doos' : 'dozen' }} · {{ familyGroup.cbm | cbm }}</small>
                        @if (unavailableLineCount(familyGroup.lines); as unavailable) { <small>{{ unavailable }} niet beschikbaar</small> }
                        <b>{{ familyGroup.totalEur | eur }}</b>
                      }
                    </span>
                  </header>
                  <div class="po-family__variants">
            @for (line of familyGroup.lines; track line.productId) {
              <article class="order-line" [class.order-line--unavailable]="lineUnavailable(line.productId)" [attr.aria-labelledby]="'line-title-' + line.productId">
                <div class="order-line__head">
                  <!-- Photo and name walk through to the product itself. -->
                  <a class="order-line__link" [routerLink]="['/products', line.productId]"
                     [title]="line.description + ' openen'">
                  @if (line.photoUrl) {
                    <img class="order-line__photo" [appAuthSrc]="line.photoUrl" appAuthLazy
                         alt="" loading="lazy" />
                  } @else {
                    <span class="order-line__photo order-line__photo--empty" aria-hidden="true">◇</span>
                  }
                  <div class="order-line__identity">
                    <span class="order-line__index">Regel {{ salesLineNumber(line.productId) }} · {{ line.sku }}</span>
                    <h3 [id]="'line-title-' + line.productId">{{ line.description }}</h3>
                    @if (!lineUnavailable(line.productId)) { <span>
                      {{ line.cartons | num }} {{ line.cartons === 1 ? 'doos' : 'dozen' }}@if (linePartCarton(line); as part) {, {{ part }}} ·
                      @if (!isLooseCartons(data) && !data.order.pallets.length) {
                        {{ linePallets(data, line) }} {{ loadNoun(data, linePallets(data, line)) }} ·
                      }
                      {{ line.cbm | cbm }}
                    </span> }
                  </div>
                  </a>
                  <div class="order-line__amount" [class.order-line__amount--waiting]="figuresWaiting()">
                    <strong>@if (lineUnavailable(line.productId)) { — } @else { {{ line.net | eur }} }</strong>
                    @if (!lineUnavailable(line.productId) && line.discountPct) {
                      <span>Regelkorting −{{ line.discountPct | pct: 1 }}</span>
                    }
                  </div>
                  <!-- Small and out of the way: the row is about the product,
                       not about deleting it. -->
                  <button class="order-line__remove" type="button" [disabled]="!mobileCommercialEditable()"
                          title="Regel verwijderen" [attr.aria-label]="line.description + ' verwijderen'"
                          (click)="removeLine(line.productId)">×</button>
                </div>

                @if (lineUnavailable(line.productId)) {
                  <div class="line-availability line-availability--paused"><div><b>Tijdelijk niet beschikbaar · 0 {{ lineUnit(line.productId).short }}</b><span>Niet meegerekend in deze order.@if (lineRequestedQuantity(line.productId); as requested) { Bewaard: {{ requested | num }} {{ lineUnit(line.productId).plural }}. }</span>@if (lineAvailabilityRestoreHint(line.productId); as hint) { <span>{{ hint }}</span> }</div>
                    @if (canToggleLineAvailability(line.productId)) { <button class="btn btn--sm" type="button" (click)="toggleLineAvailability(line.productId)">Herstel@if (lineRequestedQuantity(line.productId); as requested) { {{ requested | num }} {{ lineUnit(line.productId).short }} }</button> }
                  </div>
                } @else {
                <!-- On a sent quote keep the full price visible even beside the Duo strip. -->
                @let editable = mobileCommercialEditable();
                <div class="line-fields" [class.line-fields--fixed]="!editable">
                  <div class="field">
                    <label [attr.for]="'q-' + line.productId">Aantal {{ entryUnit(line.productId) }}</label>
                    <!-- A line that counts per piece tints its number (a state on the figure, not a glyph) and shows its switch. -->
                    @if (editable) {
                      <input class="input num" [class.input--per-piece]="perPieceOn(line.productId)" [id]="'q-' + line.productId" type="number"
                             min="0" step="1" inputmode="numeric"
                             [attr.data-quantity-line]="line.productId" [ngModel]="entryQuantity(line)"
                             (ngModelChange)="typeLineQuantity(line.productId, $event)"
                             (blur)="flushPreview()" (keydown.enter)="flushPreview()" />
                    } @else {
                      <output [id]="'q-' + line.productId">{{ entryQuantity(line) | num }}</output>
                    }
                    @if (entryByCarton()) { <span class="hint">= {{ currentQuantity(line.productId) | num }} {{ lineUnit(line.productId).plural }}</span> }
                    @if (perPieceSwitch(line.productId)) {
                      <app-segmented class="line-per" label="Aantal per" variant="ios" [options]="perPieceOptions(line.productId)"
                                     [attr.data-per-piece-line]="line.productId"
                                     [value]="linePerPiece(line.productId) ? 'piece' : 'step'"
                                     (changed)="setLinePerPiece(line.productId, $event === 'piece')" />
                    }
                    @if (linePending()[line.productId]; as to) {
                      <span class="hint warn-text" role="status">{{ lineStepNotice(line.productId) }}: wordt <b>{{ to | num }} {{ lineUnit(line.productId).short }}</b></span>
                      @if (canKeepPieces(line.productId)) {
                        <button class="line-keep" type="button" [attr.data-per-piece-line]="line.productId" (click)="setLinePerPiece(line.productId, true)">{{ currentQuantity(line.productId) | num }} houden</button>
                      }
                    }
                    @if (creditLineHint(line.productId, line.quantity); as hint) { <span class="credit-line-hint">{{ hint }}</span> }
                  </div>
                  <div class="field">
                    <!-- A customer price wears a K beside the label (the marker brings the label along); a line on it
                         also tints its price field, since a glyph alone is small on a phone. -->
                    @let priceState = linePriceState(line);
                    @if (priceState) {
                      <app-line-price-source [state]="priceState" [editable]="mobileCommercialEditable()" [heading]="line.description"
                                             [labelText]="lineUnit(line.productId).priceLabel" [labelFor]="'p-' + line.productId"
                                             [customerId]="view()?.order.customerId ?? null" [productId]="line.productId" [excludeDocumentId]="view()?.order.id ?? null"
                                             (use)="useLinePrice(line.productId, $event)" />
                    } @else {
                      <label [attr.for]="'p-' + line.productId">{{ lineUnit(line.productId).priceLabel }}</label>
                    }
                    @if (editable) {
                      <div class="input-affix" [class.input-affix--agreed]="priceState?.source === 'CUSTOMER'">
                        <input class="input num" [id]="'p-' + line.productId" type="number"
                               min="0" step="0.01" inputmode="decimal"
                               [ngModel]="shownLinePrice(line)" (focus)="focusLinePrice(line, $event)"
                               (ngModelChange)="setLinePrice(line, $event)"
                               (blur)="creditPriceBlur(line.productId, $event)" />
                        <!-- The discount hides behind its own vertical tab: two
                             calm fields until you actually want a third. -->
                        @if (!isCreditNoteDoc()) {
                        <button class="input-affix__suffix discount-tab" type="button"
                                [class.discount-tab--on]="discountShown(line)"
                                [attr.aria-expanded]="discountShown(line)"
                                (click)="toggleDiscountOpen(line.productId)">korting</button>
                        }
                      </div>
                    } @else {
                      @let amount = unitPriceOf(line);
                      <output [id]="'p-' + line.productId">{{ amount == null ? '—' : (amount | eur) }}</output>
                    }
                    @if (creditPriceHint(line.productId); as hint) { <span class="hint danger-text" role="alert">{{ hint }}</span> }
                  </div>
                  @if (!editable && !isCreditNoteDoc()) {
                    <button class="fixed-discount" type="button" aria-label="Extra korting" title="Extra korting"
                            [attr.aria-expanded]="discountShown(line)" (click)="toggleDiscountOpen(line.productId)">%</button>
                  }
                  @if (discountShown(line)) {
                  <div class="field">
                    <label [attr.for]="'d-' + line.productId">Extra korting</label>
                    <div class="input-affix">
                      @if (discountMode(line.productId) === 'EUR') {
                        <input class="input num" [id]="'d-' + line.productId" type="number"
                               min="0" step="0.01" inputmode="decimal"
                               [disabled]="!mobileCommercialEditable()" [ngModel]="lineDiscountEur(line)"
                               (ngModelChange)="setLineDiscountEur(line, +$event)" />
                      } @else {
                        <input class="input num" [id]="'d-' + line.productId" type="number"
                               min="0" max="100" step="0.5" inputmode="decimal"
                               [disabled]="!mobileCommercialEditable()" [ngModel]="line.manualPercent"
                               (ngModelChange)="setLine(line.productId, { manualDiscountPct: +$event })" />
                      }
                      <button class="input-affix__suffix discount-flip" type="button"
                              [title]="discountMode(line.productId) === 'EUR' ? 'Wissel naar procent' : 'Wissel naar euro'"
                              (click)="flipDiscountMode(line.productId)">
                        {{ discountMode(line.productId) === 'EUR' ? '€' : '%' }} ⇄
                      </button>
                    </div>
                    @if (discountMode(line.productId) === 'EUR' && line.manualPercent) {
                      <span class="hint">= {{ line.manualPercent | pct: 2 }}</span>
                    }
                  </div>
                  }
                </div>
                <!-- The price field says what it is for ("Prijs per diamant");
                     the display side of it follows here. -->
                @if (lineQuantityDetail(line); as detail) {
                  <p class="line-unit-context">{{ detail }}@if (lineOtherPrice(line); as other) { · {{ other.sign }} {{ other.price | eur: 2 }} per {{ other.unit }}@if (lineDiscounted(line)) {, vóór korting} }.</p>
                }
                @if (line.nextTierAtQuantity) {
                  <div class="tier-nudge">
                    <span aria-hidden="true">↗</span>
                    <span>Nog <b>{{ line.nextTierAtQuantity - line.quantity | num }}</b> {{ lineUnit(line.productId).plural }} voor {{ line.nextTierPercent | pct: 1 }} korting</span>
                  </div>
                }

                @if (!isCreditNoteDoc() && !reportLocked()) {
                <div class="delivery order-line__delivery">
                  @let temp = temporaryLine(line);
                  @let needsWeek = temp ? !weekOf(line.productId) : !line.inStock && !line.deliveryWeek;
                  <div class="delivery-row">
                    <span class="stock-dot"
                          [class.stock-dot--none]="temp ? temp.short > 0 : line.inventoryKnown && !line.inStock && !line.deliveryWeek"
                          [class.stock-dot--low]="!temp && !line.inventoryKnown && !line.deliveryWeek"
                          [class.stock-dot--ok]="temp ? !temp.short : line.inStock || line.deliveryWeek"></span>
                    <span class="delivery-row__copy">
                      @if (temp) {
                        <b>Tijdelijk {{ temp.count | num }} {{ lineUnit(line.productId).short }}</b>
                        <span [class.danger-text]="temp.short > 0">{{ temp.short ? (temp.short | num) + ' tekort' : 'Voldoende' }}@if (weekOf(line.productId)) { · {{ weekOf(line.productId) | weekNl: 'short' }} }</span>
                      } @else if (!line.inventoryKnown && !line.deliveryWeek) {
                        <b>Voorraad nog niet bevestigd</b>
                        <span>Vul de leverweek in zodra de beschikbaarheid is bevestigd.</span>
                      } @else if (line.inStock) {
                        <b>Op voorraad</b>
                        <span>Leverbaar vanaf {{ line.deliveryDate | dateNl }}@if (line.deliveryWeek) { · {{ line.deliveryWeek | weekNl: 'short' }} }</span>
                      } @else if (line.deliveryWeek) {
                        <b>Levering {{ line.deliveryWeek | weekNl }}</b>
                        <span>{{ line.shortfall ?? 0 | num }} {{ lineUnit(line.productId).plural }} niet op voorraad</span>
                      } @else {
                        <b class="danger-text">Levertermijn nodig</b>
                        <span>{{ line.shortfall ?? 0 | num }} {{ lineUnit(line.productId).plural }} niet op voorraad</span>
                      }
                      <!-- Not covered by stock, on a document that still delivers: what is coming, and when, answers
                           the delivery term. A load that failed says so instead of reading as "nothing is coming". -->
                      @if (temp ? temp.short > 0 : !line.inventoryKnown || !line.inStock) {
                        @if (lineComing(line.productId); as inc) { <app-incoming-pill variant="inline" [value]="inc" /> }
                        @else if (incomingMissing()) {
                          <button class="coming-retry" type="button" [disabled]="incomingState() === 'loading'" (click)="retryIncoming()">{{ incomingState() === 'loading' ? 'Onderweg laden…' : 'Onderweg niet geladen · opnieuw' }}</button>
                        }
                      }
                    </span>
                    <button class="delivery-edit" type="button" [disabled]="!canEditTerms() || reportLocked()"
                            [attr.aria-label]="editingDelivery() === line.productId
                              ? 'Leverweek sluiten voor ' + line.description
                              : (needsWeek
                                ? 'Leverweek invullen voor ' + line.description
                                : 'Leverweek wijzigen voor ' + line.description)"
                            [attr.aria-expanded]="editingDelivery() === line.productId"
                            [attr.aria-controls]="'delivery-week-' + line.productId"
                            (click)="toggleDelivery(line.productId)">
                      {{ editingDelivery() === line.productId
                          ? 'Sluiten'
                          : (needsWeek ? 'Invullen' : 'Wijzigen') }}
                    </button>
                  </div>
                  @if (editingDelivery() === line.productId) {
                    <div class="delivery-week" [id]="'delivery-week-' + line.productId">
                      <div class="field">
                        <label [attr.for]="'w-' + line.productId">Beloofde leverweek
                          @if (!needsWeek && data.order.deliveryTerms !== 'TE_BEPALEN') { <span class="opt"></span> }
                        </label>
                        <app-week-field [fieldId]="'w-' + line.productId"
                                        [value]="weekOf(line.productId)"
                                        (valueChange)="setLine(line.productId, { deliveryWeek: $event })" />
                        <span class="hint">Deze week wordt zichtbaar voor de klant.</span>
                      </div>
                    </div>
                  }
                </div>
                }

                @if (!isCreditNoteDoc() && canToggleLineAvailability(line.productId)) { <div class="line-availability"><button type="button" (click)="toggleLineAvailability(line.productId)">Tijdelijk niet beschikbaar</button><span>Voor deze order op 0 zetten.</span></div> }

                @if (isAdvance(data.order)) {
                  <p class="line-internal__note">Voorschot voor de containerfinanciering. Het resultaat wordt berekend bij elke uitgegeven veilingafrekening.</p>
                } @else if (showsMargin()) { <details class="line-internal">
                  <summary class="line-internal__summary">
                    <span class="line-internal__title">
                      <strong>Marge per {{ lineUnit(line.productId).singular }}</strong>
                    </span>
                    <span class="line-internal__profit"
                          [class.line-internal__profit--negative]="lineMarginPerUnit(line) < 0">
                      {{ lineMarginPerUnit(line) < 0 ? 'Verlies' : 'Winst' }}
                      {{ absolute(lineMarginPerUnit(line)) | eur: 2 }} / {{ lineUnit(line.productId).singular }}
                    </span>
                  </summary>

                  <div class="line-internal__body">
                    <dl class="line-internal__units">
                      <!-- Tapping the cost opens where every cent came from. -->
                      <button class="line-internal__unit line-internal__unit--btn" type="button"
                              (click)="openCostSheet(line)">
                        <dt>{{ reportLocked() ? 'Inkoop · opbouw' : line.stockUnitCost != null ? 'Kost bij levering' : 'Gelande kost' }} <i class="stock-tile__chev" aria-hidden="true"></i></dt>
                        <dd>{{ lineCostPerUnit(line) | eur }}<small>/ {{ lineUnit(line.productId).singular }}</small></dd>
                      </button>
                      <div class="line-internal__unit">
                        <dt>Netto verkoop</dt>
                        <dd>{{ line.netUnitPrice | eur: 2 }}<small>/ {{ lineUnit(line.productId).singular }}</small></dd>
                      </div>
                    </dl>

                    <div class="line-internal__total">
                      <span>
                        Marge na alle kortingen · {{ line.marginEur < 0 ? 'verlies' : 'winst' }}
                        <small>{{ line.quantity | num }} {{ lineUnit(line.productId).plural }}, na regelkorting</small>
                      </span>
                      <strong [class.ok-text]="line.marginEur >= 0"
                              [class.danger-text]="line.marginEur < 0">
                        {{ absolute(line.marginEur) | eur: 2 }}
                      </strong>
                    </div>
                    <p class="line-internal__note">
                      Vóór orderkorting en vracht; de definitieve winst staat bij Controleren.
                    </p>
                  </div>
                </details> }
                }

              </article>
            }
                  </div>
                </section>
                }
              </section>
            }
            <!-- Typed prices that are not the customer's own: one press makes them the customer's (klantprijzen). -->
            @if (customerPriceCandidates().length; as count) {
              <app-customer-price-save-trigger variant="phone" [count]="count" (pressed)="openCustomerPriceSave()" />
            }
            } @else if (advanceLocked()) {
              <p class="adv-lock" role="note">{{ data.order.status === 'CONCEPT' ? advanceLockNote : 'Een voorschotfactuur heeft geen productregels; ze factureert alleen het voorschotbedrag.' }}</p>
            } @else {
              <div class="products-empty">
                <div class="products-empty__art" aria-hidden="true"><span>＋</span></div>
                <h3>Nog geen producten</h3>
                <p>Voeg een product toe, kies het aantal en de prijs wordt meteen berekend.</p>
                <button class="btn btn--primary" type="button"
                        [disabled]="!mobileCommercialEditable() || !available().length"
                        (click)="openPicker()">Eerste product toevoegen</button>
              </div>
            }

            <!-- A line of your own next to the products: assembly, an extra
                 transport leg, a sample. It reads as its own line on the
                 document and stays outside the tier discounts. -->
            @if ((data.order.extraLines ?? []).length || mobileCommercialEditable()) {
              <div class="extra-lines" aria-label="Andere regels">
                <div class="extra-lines__head">
                  <strong>{{ isCreditNoteDoc() ? 'Bedragen zonder product' : 'Andere regels' }}</strong>
                  <small>{{ isCreditNoteDoc() ? 'Een bedrag op de creditnota zonder productregel, excl. btw' : 'Eigen lijn op het document, buiten de staffels' }}</small>
                </div>
                @for (extra of data.order.extraLines ?? []; track $index; let i = $index) {
                  <div class="extra-line">
                    <input class="input extra-line__what" type="text" maxlength="120"
                           placeholder="Omschrijving, bv. montage ter plaatse"
                           [attr.aria-label]="'Omschrijving regel ' + (i + 1)"
                           [disabled]="!mobileCommercialEditable() || extraLineLocked(extra)"
                           [ngModel]="extra.description"
                           (ngModelChange)="setExtraLine(i, { description: $event })" />
                    <input class="input num extra-line__qty" type="number" min="0" step="1" inputmode="decimal"
                           [attr.aria-label]="'Aantal regel ' + (i + 1)"
                           [disabled]="!mobileCommercialEditable() || extraLineLocked(extra)"
                           [ngModel]="extra.quantity"
                           (ngModelChange)="setExtraLine(i, { quantity: +$event })" />
                    <div class="input-affix extra-line__price">
                      <input class="input num" type="number" step="0.01" inputmode="decimal"
                             placeholder="Prijs per stuk"
                             [attr.aria-label]="'Prijs per stuk regel ' + (i + 1)"
                             [disabled]="!mobileCommercialEditable() || extraLineLocked(extra)"
                             [ngModel]="shownExtraPrice(i, extra.unitPriceEur)" (focus)="focusExtraPrice(i, extra.unitPriceEur, $event)" (blur)="extraPriceFocus.set(null)"
                             (ngModelChange)="setExtraLine(i, { unitPriceEur: $event === '' || $event === null ? null : +$event })" />
                      <span class="input-affix__suffix">EUR</span>
                    </div>
                    <strong class="num extra-line__total">{{ extraLineTotal(extra) | eur }}</strong>
                    <button class="other-cost__remove" type="button" [disabled]="!mobileCommercialEditable() || extraLineLocked(extra)"
                            [attr.aria-label]="'Verwijder ' + (extra.description || 'regel ' + (i + 1))"
                            (click)="removeExtraLine(i)">×</button>
                  </div>
                }
                @if (mobileCommercialEditable()) {
                  <button class="other-costs__add" type="button" (click)="addExtraLine()">
                    <span aria-hidden="true">+</span>
                    <b>Andere regel</b>
                    <small>montage, transport extra, staal … eigen prijs, geen staffel</small>
                  </button>
                }
              </div>
            }
          </div>
        </section>
            }

        <!-- Pricing rules ride with the products: they shape the same lines. -->
        }

        <!-- ==================================== transport and delivery -->
        @if ((continuousForm() || phoneStep() === 2) && !reportLocked()) {
        @if (isAdvanceInvoice(data)) { <section id="quote-logistics" class="erp-workspace__section"><app-sales-advance-contents [view]="data" mode="delivery" /></section> }
        @else if (isCreditNoteDoc()) { <section id="quote-logistics" class="card erp-workspace__section" aria-label="Levering"><p class="credit-card-note"><b>Geen levering · creditnota.</b> Niet van toepassing op een creditnota. Vracht crediteer je als aparte regel bij Controle.</p></section> }
        @else if (isServiceDoc()) { <!-- A service: nothing to deliver, no Levering step. --> }
        @else {<section class="card logistics-card erp-workspace__section" id="quote-logistics" aria-labelledby="logistics-title">
          <div class="section-card-head">
            <div class="section-heading">
              <span class="section-heading__number">3</span>
              <div>
                <h2 id="logistics-title">Transport &amp; levering</h2>
                <p>{{ palletSummary() }}</p>
              </div>
            </div>
          </div>
          <app-pallet-scan-entry [view]="data" [customer]="customerName()" [disabled]="dirty() || saving() || pricingStale()" />
          <div class="logistics-grid">
            <!-- The facts first, the planner one tap away: on a phone you read
                 the delivery before you touch it. -->
            <dl class="desk-facts logistics-facts">
              <div><dt>Lading</dt><dd>
                @if (isLooseCartons(data)) {
                  {{ data.priced.totals.cartons | num }} losse {{ data.priced.totals.cartons === 1 ? 'doos' : 'dozen' }}
                  <small>{{ data.priced.totals.cbm | cbm }} · {{ data.priced.totals.weightKg | num: 0 }} kg</small>
                } @else {
                  {{ palletFigure(data) }}
                  {{ loadNoun(data, palletTotal(data)) }}
                  <small>{{ data.order.pallets.length ? 'zelf ingedeeld' : 'automatische indeling' }} · {{ data.priced.totals.cartons | num }} dozen · {{ data.priced.totals.cbm | cbm }}</small>
                }
              </dd></div>
              <div><dt>Vracht</dt><dd>
                @if (data.order.freight === 'TE_BEPALEN') {
                  <span class="danger-text">nog te bepalen</span><small>de klant ziet nog geen bedrag</small>
                } @else if (karFreightOpen(data)) {
                  <span class="danger-text">nog in te vullen</span><small>{{ freightStrategyLabel(data) }}</small>
                } @else {
                  {{ data.priced.totals.freight | eur }}<small>{{ freightStrategyLabel(data) }} · {{ freightBasisLabel(data) }}</small>
                }
              </dd></div>
              @if (transitDays(); as days) {
                <div><dt>Transit</dt><dd>± {{ days }} {{ days === 1 ? 'werkdag' : 'werkdagen' }}<small>naar {{ orderCountryName() }}</small></dd></div>
              }
              <div><dt>Levering</dt><dd>{{ deliverySummary(data) }}</dd></div>
              @if (!isLooseCartons(data) && data.order.pallets.length) {
                <div><dt>{{ loadWords(data).list }}</dt><dd>
                  @for (pallet of data.order.pallets; track $index) {
                    <span class="logistics-pallet">{{ pallet.label || loadWords(data).label + ' ' + ($index + 1) }} · {{ palletCartonCount(pallet) | num }} {{ palletCartonCount(pallet) === 1 ? 'doos' : 'dozen' }}@if (pallet.heightCm) { · {{ pallet.heightCm | num: 0 }} cm }</span>
                  }
                </dd></div>
              }
            </dl>
            @if (!isLooseCartons(data) && data.order.pallets.length && (layoutCheck()?.loose ?? 0) > 0) {
              <div class="logistics-option__warning row wrap">
                <b class="grow">{{ layoutCheck()!.loose | num }} los</b>
                @if (canEditShipping() && layoutCheck()!.looseFitting) {
                  <button class="btn btn--sm" type="button" [disabled]="pricingStale()" (click)="refreshLayout()">Indeling bijwerken</button>
                }
              </div>
            }
            @if (can3dOrder()) {
              <button class="btn btn--block" type="button" aria-haspopup="dialog" [disabled]="pricingStale()" (click)="pallets3d.set(0)">{{ loadWords(data).list }} in 3D bekijken</button>
            }
            <button class="btn btn--primary btn--block logistics-open" type="button" [disabled]="!canEditShipping()"
                    (click)="palletSheet.set(true)" aria-haspopup="dialog">
              Transport &amp; levering aanpassen
            </button>
            @if (canEditShipping()) {
              <p class="hint" role="status">{{ transportSaveStatus() }}</p>
              @if (transportRefused()) {
                <p class="hint hint--warn">{{ saveError() }}</p>
                <div class="row wrap">
                  <button class="btn btn--sm" type="button" [disabled]="transportSaving()" (click)="flushTransport()">Opnieuw</button>
                  <button class="btn btn--sm btn--quiet" type="button" [disabled]="transportSaving()" (click)="discardTransport()">Wijzigingen weggooien</button>
                </div>
              }
              @if (data.order.sentAt && !isInvoiceDoc()) {
                <p class="hint">Wijzigingen staan na opslaan in de online offerte en een nieuwe PDF. De eerdere e-mailbijlage blijft gelijk; gebruik ‘Opnieuw versturen’ als je de klant wilt verwittigen.</p>
              }
            }
          </div>
        </section>
            }
        }

        <!-- ==================================== totals: the overview -->
        @if (continuousForm() || phoneStep() === 3) {
        <section class="card totals-card erp-workspace__section" id="quote-check" aria-labelledby="totals-title">
          <div class="section-card-head">
            <div class="section-heading">
              <span class="section-heading__number">{{ noDelivery() ? 3 : 4 }}</span>
              <div>
                <h2 id="totals-title">Controleren</h2>
                <p>{{ advanceAgreement() ? 'Opgeslagen voorschottermijnen en latere slotfactuur' : 'Bedragen en voorwaarden vóór het versturen' }}</p>
              </div>
            </div>
          </div>
          <div class="card__body">
            <app-sales-advance-deductions [view]="data" />
            <app-sales-receipts [view]="data" [dirty]="dirty()" [openRequest]="receiptOpenRequest()" (changed)="paymentReceived($event)" (applyRequested)="openOffset($event)" />
            <app-sales-invoice-declaration [view]="data" [dirty]="dirty() || saving()" />
            @if (isClaimDoc() && (data.order.status === 'CONCEPT' || (!data.order.sentAt && ['UITGEREIKT', 'BETAALD'].includes(data.order.status)))) {
              <button class="btn btn--sm" type="button" [disabled]="sending() || dirty()" (click)="openSend()">{{ isCreditNoteDoc() ? 'Creditnota e-mailen…' : 'Factuur e-mailen…' }}</button>
            }
            @if (data.order.sourcePurchaseOrderId && !data.order.partnerPurchaseOrderId && !isCreditNoteDoc()) { <p class="tiny muted">Reguliere verkoop uit <a [routerLink]="['/purchasing', data.order.sourcePurchaseOrderId]" [attr.title]="containerNumber() ? 'Inkooporder ' + containerNumber() : null">{{ containerLabel() || 'deze container' }}</a>.</p> }
            @if (advanceAgreement(); as agreement) {
              <p class="hint">De opgeslagen betaalafspraak staat bovenaan. De slotfactuur volgt na de veiling.</p>
            } @else if (isCreditNoteDoc()) {
              @if (data.creditedInvoiceNumber) { <p class="hint">Op factuur <a [routerLink]="['/sales', data.creditedInvoiceId]">{{ data.creditedInvoiceNumber }}</a> · {{ creditReason() }}</p> }
            } @else if (data.order.partnerPurchaseOrderId) {
              <section class="desk-partner" aria-label="Partnercontainer">
                <p class="desk-form__group">Partnercontainer · {{ isSettlement(data.order) ? (data.settlement?.finalSettlement === false ? 'deelafrekening' : 'slotafrekening') : 'voorschot' }}</p>
                @if (!isSettlement(data.order)) { <p class="hint">Dit voorschot is één afzonderlijke factuur. Beheer bedragen, mijlpalen en vervaldata van de <a [routerLink]="['/purchasing', data.order.partnerPurchaseOrderId]" [queryParams]="{ section: 'payments' }">factuurtermijnen op de container</a>.</p> }
                @if (isSettlement(data.order)) {
                  <p class="desk-partner__copy">Dit is de veilingafrekening van <a [routerLink]="['/purchasing', data.order.partnerPurchaseOrderId]" [attr.title]="containerNumber() ? 'Inkooporder ' + containerNumber() : null">{{ containerLabel() ? containerPhrase(containerLabel()) : 'deze partnercontainer' }}</a>: per product de kost die wij financierden plus <b>{{ data.order.partnerSharePct | num }} %</b> van de winst op de veiling. {{ reportLocked() ? 'De opbouw per product zie je onder de marge van elke regel.' : 'De berekening per product staat in de notities.' }}</p>
                } @else {
                  <p class="desk-partner__copy">De partner bestelt <a [routerLink]="['/purchasing', data.order.partnerPurchaseOrderId]" [attr.title]="containerNumber() ? 'Inkooporder ' + containerNumber() : null">{{ containerLabel() ? containerPhrase(containerLabel()) : 'deze container' }}</a> mee en verkoopt de goederen op de veiling. Na de veiling volgt de afrekening per product: de kost die wij financierden terug en <b>{{ data.order.partnerSharePct | num }} %</b> van de winst voor ons.</p>
                  <div class="desk-partner__facts"><span>Op dit document, excl. btw en vracht</span><b>{{ costBasis(data) | eur }}</b></div>
                  <div class="desk-partner__actions">
                    <button class="btn btn--primary btn--sm" type="button" (click)="settlementOpen.set(true)">Veilingafrekening maken</button>
                    <button class="linklike" type="button" [disabled]="mobileFinanciallyLocked() || reportLocked() || !!data.order.goodsShippedAt" (click)="partnerLinkOpen.set(true)">Koppeling wijzigen</button>
                    <button class="linklike" type="button" [disabled]="busy()" (click)="unlinkPartner(data)">Ontkoppelen</button>
                  </div>
                }
              </section>
            } @else if (reportLocked()) {
              <p class="desk-partner__copy">Uit veilingverkopen · eigen voorraad: per product onze kost plus ons deel van de winst. De opbouw per product zie je onder de marge van elke regel.</p>
            } @else if (!isWebOrder()) {
              <p class="desk-partner-offer">Betaalt een partner deze goederen mee?
                <button class="linklike" type="button" [disabled]="mobileFinanciallyLocked() || reportLocked() || !!data.order.goodsShippedAt" (click)="partnerLinkOpen.set(true)">Container / soort verkoop kiezen</button></p>
            }
            <!-- What is actually in the box, before any figure: the check
                 starts with the order as the customer will read it. -->
            @if (!advanceAgreement()) {
            <ol class="check-lines">
              @for (line of isAdvanceInvoice(data) ? [] : data.priced.lines; track line.productId) {
                <li>
                  @if (line.photoUrl) {
                    <img class="check-lines__photo" [appAuthSrc]="line.photoUrl" appAuthLazy alt="" loading="lazy" />
                  } @else {
                    <span class="check-lines__photo check-lines__photo--empty" aria-hidden="true">◇</span>
                  }
                  <span class="check-lines__what">
                    <b>{{ line.description }}</b>
                    <small>{{ line.quantity | num }} {{ line.quantity === 1 ? lineUnit(line.productId).singular : lineUnit(line.productId).plural }} × {{ line.unitPrice | eur: 2 }} per {{ lineUnit(line.productId).singular }}@if (lineOtherPrice(line); as other) { · {{ other.sign }} {{ other.price | eur: 2 }} {{ other.per }}@if (lineDiscounted(line)) {, vóór korting}}@if (line.discountPct) { · −{{ line.discountPct | pct: 1 }}}
                      @if (!isCreditNoteDoc() && !reportLocked()) { · @if (temporaryLine(line); as temp) { {{ temp.label }} } @else { {{ line.inStock ? 'op voorraad' : (line.deliveryWeek ? ('levering ' + (line.deliveryWeek | weekNl: 'short')) : 'levertijd onbekend') }}@if (line.deliveryDate) { · leverbaar vanaf {{ line.deliveryDate | dateNl }}} } }</small>
                  </span>
                  <span class="num check-lines__amount">{{ line.net | eur }}</span>
                </li>
              } @empty {
                @if (!isAdvanceInvoice(data)) { <li class="hint">Nog geen producten op de order.</li> }
              }
              @for (extra of data.priced.extraLines ?? []; track $index) {
                <li>
                  <span class="check-lines__photo check-lines__photo--empty" aria-hidden="true">＋</span>
                  <span class="check-lines__what">
                    <b>{{ extra.description }}</b>
                    <small>{{ extra.quantity | quantity }} × {{ extra.unitPrice | eur: 2 }} · {{ isCreditNoteDoc() ? 'bedrag zonder product' : 'eigen regel, buiten de staffels' }}</small>
                  </span>
                  <span class="num check-lines__amount">{{ extra.total | eur }}</span>
                </li>
              }
              @if (!isAdvanceInvoice(data) && !isCreditNoteDoc() && !reportLocked() && data.priced.lines.length) {
                <li class="check-lines__delivery">
                  <span class="check-lines__delivery-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M3 7h11v8H3zM14 10h4l3 3v2h-7zM7.5 17.5m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0M17.5 17.5m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0" /></svg>
                  </span>
                  <span class="check-lines__delivery-copy">
                    <b>Levering</b>
                    <span>{{ deliverySummary(data) }}</span>
                  </span>
                </li>
              }
            </ol>



            <!-- Reads like a till receipt: three section lines, discounts
                 only when they exist, one bold total at the foot. -->
            <section class="receipt" aria-labelledby="price-breakdown-title">
              <h3 id="price-breakdown-title" class="receipt__title">Prijsopbouw</h3>

              <div class="receipt__row receipt__row--head">
                <span>Goederen</span>
                <span class="num">{{ data.priced.totals.goodsTotal | eur }}</span>
              </div>
              @if (!isPartnerDocument(data.order) && !reportLocked() && data.advanceBilling?.stage !== 'ADVANCE' && data.order.countryCode && data.priced.validation.minOrderValue > 0 && !data.priced.validation.meetsMinimum) {
                <!-- The minimum reads the goods (plus the free lines that add to them), so its line lives here. -->
                <div class="receipt-min receipt-min--goods">
                  <div class="receipt-min__row">
                    <span>Min {{ data.priced.validation.minOrderValue | eur: 0 }}</span>
                  </div>
                  <i class="receipt-min__track" aria-hidden="true"><i [style.width.%]="minimumPercent()"></i></i>
                </div>
              }
              @if (data.priced.totals.lineDiscountTotal || data.priced.totals.orderDiscountAmount) {
                <div class="receipt__row receipt__row--sub">
                  <span>Bruto</span><span class="num">{{ data.priced.totals.gross | eur }}</span>
                </div>
                @if (data.priced.totals.lineDiscountTotal) {
                  <div class="receipt__row receipt__row--sub receipt__row--minus">
                    <span>Kortingen op regels</span><span class="num">− {{ data.priced.totals.lineDiscountTotal | eur }}</span>
                  </div>
                }
                @if (data.priced.totals.orderDiscountAmount) {
                  <div class="receipt__row receipt__row--sub receipt__row--minus">
                    <span>Orderkorting {{ data.priced.totals.orderDiscountPercent | pct: 1 }}</span>
                    <span class="num">− {{ data.priced.totals.orderDiscountAmount | eur }}</span>
                  </div>
                }
              }
              @if (data.priced.totals.extraDiscountAmount) {
                <div class="receipt__row receipt__row--sub receipt__row--minus">
                  <span>{{ data.order.extraDiscountLabel || 'Extra korting' }}
                    {{ data.order.extraDiscountPct | pct: 1 }}</span>
                  <span class="num">− {{ data.priced.totals.extraDiscountAmount | eur }}</span>
                </div>
              }
              <!-- The one commercial lever at check time: an order discount
                   for a fair or a deal, as a percentage or an amount. -->
              @if (canEdit() && !isCreditNoteDoc() && !advanceLocked() && !reportLocked()) {
                @if (!orderDiscountOpen()) {
                  <button class="receipt-korting__add" type="button"
                          (click)="orderDiscountOpen.set(true)">
                    {{ data.priced.totals.extraDiscountAmount
                        ? 'Korting aanpassen' : '+ Korting op het order, bv. beurs' }}
                  </button>
                } @else {
                  <div class="receipt-korting">
                    <div class="discount-flip2" role="group" aria-label="Korting in euro of procent">
                      <button type="button" [class.discount-flip2__on]="orderDiscountShown() === 'PCT'"
                              (click)="orderDiscountShown.set('PCT')">%</button>
                      <button type="button" [class.discount-flip2__on]="orderDiscountShown() === 'EUR'"
                              (click)="orderDiscountShown.set('EUR')">€</button>
                    </div>
                    @if (orderDiscountShown() === 'PCT') {
                      <input class="input num" type="number" min="0" max="100" step="0.5"
                             placeholder="%" aria-label="Korting in procent"
                             [ngModel]="data.order.extraDiscountPct"
                             (ngModelChange)="setOrderDiscountPct($event)" />
                    } @else {
                      <input class="input num" type="number" min="0" step="0.01"
                             placeholder="€" aria-label="Korting in euro"
                             [ngModel]="orderDiscountEur(data)"
                             (ngModelChange)="setOrderDiscountEur($event)" />
                    }
                    <input class="input receipt-korting__name" placeholder="Naam, bv. beurskorting"
                           [ngModel]="data.order.extraDiscountLabel"
                           (ngModelChange)="patch({ extraDiscountLabel: $event })" />
                    <button class="receipt-korting__done" type="button" aria-label="Klaar"
                            (click)="orderDiscountOpen.set(false)">✓</button>
                  </div>
                }
              }

              @if ((data.priced.extraLines ?? []).length) {
                <div class="receipt__row receipt__row--head">
                  <span>{{ isCreditNoteDoc() ? 'Bedragen zonder product' : 'Andere regels' }}</span>
                  <span class="num">{{ data.priced.totals.extraLinesTotal | eur }}</span>
                </div>
                @for (extra of data.priced.extraLines ?? []; track $index) {
                  <div class="receipt__row receipt__row--sub">
                    <span>{{ extra.description }} · {{ extra.quantity | quantity }} × {{ extra.unitPrice | eur: 2 }}</span>
                    <span class="num">{{ extra.total | eur }}</span>
                  </div>
                }
              }
              @if ((!isCreditNoteDoc() && !reportLocked()) || data.priced.totals.freight + data.priced.totals.handling > 0) {
              <div class="receipt__row receipt__row--head">
                <span>{{ isCreditNoteDoc() ? 'Vracht en handling gecrediteerd' : 'Verzending' }}</span>
                <span class="num">
                  @if (data.order.freight === 'TE_BEPALEN') {
                    <span class="danger-text">nog te bepalen</span>
                  } @else if (karFreightOpen(data)) {
                    <span class="danger-text">nog in te vullen</span>
                  } @else {
                    {{ data.priced.totals.freight + data.priced.totals.handling | eur }}
                  }
                </span>
              </div>
              }
              @if (data.order.freight !== 'TE_BEPALEN' && !karFreightOpen(data) && (!reportLocked() || data.priced.totals.freight)) {
                <div class="receipt__row receipt__row--sub">
                  <span>Vracht · {{ freightBasisLabel(data) }}</span>
                  <span class="num">{{ data.priced.totals.freight | eur }}</span>
                </div>
              }
              @if (data.priced.totals.handling) {
                <div class="receipt__row receipt__row--sub">
                  <span>Administratie</span><span class="num">{{ data.priced.totals.handling | eur }}</span>
                </div>
              }

              <div class="receipt__row receipt__row--head">
                <span>BTW {{ data.priced.totals.vatLegalMention ? '0% · verlegd' : (data.priced.totals.vatRatePct | pct: 1) }}</span>
                <span class="num">{{ (data.priced.totals.vatLegalMention ? 0 : data.priced.totals.vatAmount) | eur }}</span>
              </div>

              <div class="receipt__row receipt__row--total">
                <span>{{ isCreditNoteDoc() ? 'Totaal creditnota' : 'Totaal' }}
                  <span class="receipt__profit" [class.receipt__profit--negative]="displayedProfit(data) < 0">
                    @if (isAdvance(data.order)) { Voorschot = financiering }
                    @else if (isCreditNoteDoc()) { tegoed voor de klant }
                    @else { {{ isPartnerDocument(data.order) ? 'gerealiseerd resultaat' : 'winst' }} {{ displayedProfit(data) >= 0 ? '+' : '' }}{{ displayedProfit(data) | eur: 0 }} }
                  </span>
                </span>
                <span class="num">{{ (data.priced.totals.vatLegalMention ? data.priced.totals.total : data.priced.totals.totalInclVat) | eur }}</span>
              </div>
            </section>
            }
          </div>
        </section>

        <!-- ==================================== sending the quote (a claim document is issued, not sent) -->
        @if (!isClaimDoc()) {
        <section class="card send-card erp-workspace__section" id="quote-status" aria-labelledby="send-title">
          <div class="send-card__head">
            <div class="send-card__icon" [class.send-card__icon--ok]="!sendIssues().length"
                 aria-hidden="true">{{ sendIssues().length ? '!' : '✓' }}</div>
            <div>
              <h2 id="send-title">
                {{ sendIssues().length ? 'Nog niet klaar om te versturen' : 'Klaar voor de klant' }}
              </h2>
              <p>
                {{ sendIssues().length
                    ? 'Los onderstaande punten op; daarna kun je meteen versturen.'
                    : (data.awaitingResend
                        ? 'Voorstel van de klant overgenomen — verstuur de nieuwe versie.'
                        : 'Klant en producten zijn gecontroleerd.') }}
              </p>
            </div>
          </div>
          <div class="send-card__body">
            @if (sendIssues().length) {
              <!-- Every open point is its own row: a checklist to tick off,
                   not a paragraph to decipher. -->
              <ul class="send-checklist">
                @for (issue of sendIssues(); track issue) {
                  <li>
                    <button type="button" (click)="fixIssue(issue)">
                      <i aria-hidden="true">!</i><span>{{ issue }}</span>
                      <b aria-hidden="true">›</b>
                    </button>
                  </li>
                }
              </ul>
            } @else {
              <ul class="send-checklist">
                <li class="send-checklist__ok"><i aria-hidden="true">✓</i>
                  <span>{{ isAdvanceInvoice(data) ? 'Klant en voorschotbedrag zijn gecontroleerd. De containerinhoud staat bij Producten.' : !data.priced.validation.meetsMinimum ? 'Onder de minimumorder. Je kunt bij verzending een uitzondering bevestigen.' : 'Klant, producten, ' + loadWords(data).other + ' en minimumorder zijn in orde.' }}</span></li>
              </ul>
            }
            <!-- One quiet row: the destructive act far left, the way
                 forward far right, nothing shouting. -->
            <div class="status-actions">
              @if (closedDuo() && canCancel()) {
                <button #cancelQuote class="btn btn--danger" type="button" aria-haspopup="dialog"
                        [disabled]="busy() || dirty() || saving() || sending() || documentMutationBusy() || invoiceConversionBusy() || deleting()"
                        (click)="cancelQuote.focus({ preventScroll: true }); openCancel()">{{ cancelLabel(data) }}</button>
              }
              @if (canDelete()) {
                <button class="delete-draft" type="button" [disabled]="deleting()"
                        (click)="remove()">
                  {{ deleting()
                      ? (isInvoiceDoc() ? 'Factuur verwijderen…' : isWebOrder() ? 'Bestelling verwijderen…' : 'Offerte verwijderen…')
                      : (isInvoiceDoc() ? 'Deze factuur verwijderen' : isWebOrder() ? 'Deze bestelling verwijderen' : 'Deze offerte verwijderen') }}
                </button>
              }
              <span class="status-actions__spacer" aria-hidden="true"></span>
              @if (customerPortalLink(); as portalLink) {
                @if (portalLink.available && portalLink.url) {
                  <button class="btn" type="button" (click)="copyLink()">
                    Klantlink kopiëren
                  </button>
                  @if (linkShare) { <button class="btn" type="button" (click)="shareCustomerLink()">Klantlink delen</button> }
                }
              }
              @if (canCreateInvoice(data)) {
                <button class="btn" [class.btn--primary]="invoiceFirst(data)" type="button" [disabled]="invoiceConversionBusy() || dirty() || saving() || sending()"
                        [title]="dirty() ? 'Sla de wijzigingen eerst op' : ''" (click)="makeInvoiceFromEditor(data)">
                  {{ invoiceConversionBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken zonder versturen') }}
                </button>
              }
              @if (webOrderOpen()) {
                <button class="btn btn--primary" type="button" [disabled]="busy() || documentMutationBusy()" (click)="openTake()">In verwerking nemen</button>
              } @else if (!webOrderCancelled()) {
              <button class="btn" [class.btn--primary]="!invoiceFirst(data)" type="button"
                      [disabled]="sending() || sendIssues().length > 0"
                      (click)="openSend()">
                {{ sendLabel(data) }}
              </button>
              }
            </div>
          </div>
        </section>
        }
        }

        </div>
        </div>
      </main>

      @if (!desktop.active()) {
        <!-- On a closed Duo the step controls live in the rail above. The
             remaining actions follow the form, with the same preflight. -->
        <div class="sales-mobile-dock erp-workspace__mobile-dock" role="group"
             [attr.aria-label]="railSteps ? 'Offerteacties' : 'Offerte navigatie en acties'">
          @if (!railSteps) {
            @if (phoneStepAt() > 0) {
              <button class="sales-mobile-dock__back" type="button" (click)="previousPhoneStep()"
                      [attr.aria-label]="'Terug naar ' + phoneStepLabels[phoneSteps()[phoneStepAt() - 1]]">‹</button>
            }
            <span class="sales-mobile-dock__context">
              <small>Stap {{ phoneStepAt() + 1 }} van {{ phoneSteps().length }}</small>
              <strong>{{ phoneStepLabels[phoneStep()] }}</strong>
            </span>
          }
          @if (showDocumentSave()) {
            @if (!hybrid()) {
              <button class="btn btn--primary sales-mobile-dock__save" type="button" [disabled]="saving() || saveConflict()" (click)="save()">
                {{ saving() ? 'Opslaan…' : 'Opslaan' }}
              </button>
            }
          } @else if (transportQueued() || transportSaving()) {
            <span class="tiny muted" role="status">{{ saveError() ? 'Niet opgeslagen' : 'Opslaan…' }}</span>
          }
          <!-- On a continuous form the final actions are already below Controle.
               Mounting them on scroll would move the end of the document. -->
          @if (!closedDuo() && phoneStepAt() < phoneSteps().length - 1) {
            @if (!landscapeEditor()) {
              <button class="sales-mobile-dock__next" type="button" (click)="nextPhoneStep()"
                      [attr.aria-label]="'Volgende: ' + phoneStepLabels[phoneSteps()[phoneStepAt() + 1]]">
                <span aria-hidden="true">›</span>
              </button>
            }
          } @else if (webOrderOpen()) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="busy() || documentMutationBusy()" (click)="openTake()">In verwerking nemen</button>
          } @else if (webOrderCancelled()) {
            @if (!hybrid() && !closedQuote()) {
              <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                      (click)="openPdfSheet()">PDF bekijken</button>
            }
          } @else if (!dirty() && pendingRevision()) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    (click)="focusPendingRevision()">Wijziging beoordelen</button>
          } @else if (!dirty() && data.order.status === 'GEACCEPTEERD' && invoiceBlockedByOrder(data)) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="busy()" (click)="duplicate()">Nieuwe kopie</button>
          } @else if (!dirty() && !isClaimDoc() && data.order.status === 'GEACCEPTEERD') {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="invoiceConversionBusy() || saving()" (click)="makeInvoiceFromEditor(data)">
              {{ advanceAgreement() ? 'Voorschotten beheren' : data.invoicedAsId ? 'Naar factuur' : invoiceConversionBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken') }}
            </button>
          } @else if (!dirty() && !isInvoiceDoc()
                     && canReopen(data)) {
            @if (!hybrid() && !closedQuote()) {
              <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                      [disabled]="busy() || dirty() || documentMutationBusy()" style="min-height:44px" (click)="reopen()">Heropenen</button>
            }
          } @else if (!dirty() && invoiceFirst(data)) {
            <!-- An unchanged website order is invoiced without a second signature. -->
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="invoiceConversionBusy() || saving() || sending()" (click)="makeInvoiceFromEditor(data)">
              {{ invoiceConversionBusy() ? 'Factuur maken…' : 'Factuur maken' }}
            </button>
          } @else if (!dirty() && !isClaimDoc() && !sendIssues().length) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="sending()" (click)="openSend()">{{ sendChoice() ? sendLabel(data) : sendForApproval() ? 'Versturen ter goedkeuring' : 'Versturen' }}</button>
          } @else if (!dirty() && !isClaimDoc() && sendIssues().length) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    (click)="fixIssue(sendIssues()[0])">
              {{ sendIssues().length }} open {{ sendIssues().length === 1 ? 'punt' : 'punten' }}
            </button>
          } @else if (!dirty() && isCreditNoteDoc() && data.order.status === 'CONCEPT') {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    [disabled]="busy() || documentMutationBusy()" (click)="issueCreditNote(true)">Uitreiken</button>
          } @else if (!hybrid() && !dirty() && isClaimDoc()) {
            <button class="btn btn--primary sales-mobile-dock__primary" type="button"
                    (click)="openPdfSheet()">PDF bekijken</button>
          }
        </div>
      }

      @if (costSheet(); as sheet) {
        <app-sheet [title]="sheet.heading + ' · ' + sheet.title" (closed)="closeCostSheet()">
          <div body>
            @if (sheet.rows.length) {
              <dl class="cost-sheet">
                @for (row of sheet.rows; track $index) {
                  <div [class.cost-sheet__sum]="row.sum">
                    <dt>{{ row.label }}@if (row.hint) { <small>{{ row.hint }}</small> }</dt>
                    <dd class="num">{{ row.eur | eur }}</dd>
                  </div>
                }
              </dl>
              @if (sheet.source) { <p class="hint">{{ sheet.source }}</p> }
              @if (sheet.missing) {
                <p class="hint">{{ sheet.missing }}@if (sheet.product) { · <button class="linklike" type="button" (click)="costHistoryOpen.set(true)">Historiek ›</button>}</p>
              }
            } @else {
              <p class="hint">Opbouw laden…</p>
            }
          </div>
          <div foot style="display:contents">
            <span class="spacer"></span>
            <button class="btn" type="button" (click)="closeCostSheet()">Sluiten</button>
          </div>
        </app-sheet>
        @if (costHistoryOpen() && sheet.product; as product) {
          <app-product-cost-history-sheet [product]="product" (closed)="costHistoryOpen.set(false)" />
        }
      }
      @if (reportCost(); as request) {
        <app-report-backed-cost-sheet [request]="request" [breakdown]="reportBreakdown()" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="reportCost.set(null)" />
      }

      @if (mobileSplitOpen()) { <app-sales-split-sheet [view]="data" [dirty]="dirty()" [externalBusy]="saving() || sending() || documentMutationBusy() || invoiceConversionBusy()" (busyChange)="mobileSplitBusy.set($event)" (saved)="mobileSplitSaved($event)" (closed)="closeMobileSplit()" /> }
      @if (offsetOpen()) { <app-sales-offset-sheet [credit]="data" [targetId]="offsetTarget()" (closed)="offsetOpen.set(false)" (changed)="offsetApplied($event)" /> }
      @if (restoreLine(); as restore) { <app-sales-line-restore-sheet [description]="restore.description" [unitsPerStep]="restore.unitsPerStep" [multiple]="lineStepMultiple(restore.productId, restore.unitsPerStep)" [units]="lineUnit(restore.productId).plural" (restored)="confirmRestoreLine($event)" (closed)="restoreLine.set(null)" /> }
      @if (customerPriceSaveOpen() && data.order.customerId != null) {
        <app-sales-customer-price-save [customerId]="data.order.customerId" [customerName]="customerName()" [salesOrderId]="data.order.id"
                                       [candidates]="customerPriceCandidates()" (saved)="customerPricesSaved($event)" (closed)="customerPriceSaveOpen.set(false)" />
      }

      @if (pdfSheet()) {
        <app-sales-pdf-sheet
          [orderId]="data.order.id"
          [orderNumber]="salesNumber(data.order)"
          [customerName]="customerName()"
          [customerLanguage]="customerLanguage()"
          [invoice]="isInvoiceDoc()"
          [creditNote]="isCreditNoteDoc()"
          [agreementQuote]="!!advanceAgreement()"
          [dirty]="dirty()"
          [saving]="saving()"
          [view]="data"
          [products]="products()"
          [handLayout]="canEditShipping() && !mobileFinanciallyLocked()"
          (layout)="handlePalletAction({ type: 'set-layout', pallets: $event })"
          (saveRequested)="save()"
          (closed)="pdfSheet.set(false)"
        />
      }

      @if (customerSheet(); as customer) {
        <app-customer-sheet [customer]="customer" [countries]="countries()" [removable]="false"
                            (closed)="customerSheet.set(null)" (saved)="customerSaved()" />
      }

      @if (palletSheet()) {
        <app-sheet title="Transport &amp; levering" [wide]="true" variant="ios" (closed)="closeShipping()">
          <div body>
            @if (view(); as data) {
              <app-shipping-planner
                [view]="data"
                [products]="products()"
                [canEdit]="canEditShipping() && !mobileFinanciallyLocked()"
                [splitFreight]="mobileFinanciallyLocked() && canEdit()"
                [pricing]="pricingStale()"
                [carriers]="carriers()"
                [customerPostcode]="customerPostcode()"
                [countryName]="orderCountryName()"
                [issued]="issuedBefore()"
                (patch)="applyShippingPatch($event)"
                (action)="handlePalletAction($event)"
              />
            }
          </div>
          <div foot style="display:contents">
            <div role="status" class="small grow">{{ transportSaveStatus() }}
              @if (transportRefused()) {
                <p>{{ saveError() }}</p><button class="btn btn--sm" type="button" [disabled]="transportSaving()" (click)="flushTransport()">Opnieuw</button>
              }
            </div>
            <button class="btn btn--primary" type="button" (click)="closeShipping()">Klaar</button>
          </div>
        </app-sheet>
      }

      @let editorPallet3d = pallets3d();
      @if (editorPallet3d !== null) {
        @if (view(); as data) {
          <app-order-pallets-3d [view]="data" [products]="products()" [start]="editorPallet3d" (closed)="pallets3d.set(null)"
                                [handLayout]="canEditShipping() && !mobileFinanciallyLocked()" (layout)="handlePalletAction({ type: 'set-layout', pallets: $event })" />
        }
      }

    @if (settlementOpen()) {
      @if (view(); as data) {
        <app-auction-settlement-sheet [lines]="auctionLines(data)" [customerId]="data.order.customerId" [customerName]="customerName()"
                                      [purchaseOrderId]="data.order.partnerPurchaseOrderId ?? null" [reference]="partnerReference()" [sourceId]="data.order.id"
                                      [costSharePct]="settlementCostShare(data)" [separateUnitEur]="separateUnitEur()" [profitSharePct]="data.order.partnerSharePct ?? 50"
                                      (closed)="settlementOpen.set(false)" />
      }
    }
    @if (partnerLinkOpen()) {
      @if (view(); as data) {
        <app-partner-link-sheet [order]="data.order" (closed)="partnerLinkOpen.set(false)" (linked)="applyPartner($event)" />
      }
    }
    @if (advanceSheetOpen()) {
      @if (view(); as data) { <app-sales-advance-invoice-sheet [view]="data" (closed)="advanceSheetOpen.set(false)" (conflict)="reloadAfterConflict()" /> }
    }
    @if (picking()) {
        <app-product-picker [guide]="stockGuide"
          heading="Producten toevoegen"
          [products]="available()"
          [categories]="categories()"
          [families]="families()"
          [groupByFamily]="true"
          [preserveSourceOrder]="true"
          [priceOf]="priceOf"
          [priceMarkOf]="priceMarkOf"
          [incoming]="incomingItems()"
          [incomingState]="incomingState()"
          (incomingRetry)="retryIncoming()"
          [perPieceOnLine]="perPieceOnLines()"
          [cartonEntry]="true"
          mode="multi"
          (picked)="addLine($event)"
          (pickedMany)="addLines($event)"
          (cancelled)="picking.set(false)"
        />
      }

      @if (cancelSheet()) {
        <app-sheet [title]="cancelLabel(data)" (closed)="cancelSheet.set(false)">
          <div body>
            <p class="small muted" style="margin-bottom:14px">
              @if (isWebOrder()) {
                De klant plaatste deze bestelling via de website. Ze gaat op “Geannuleerd”; de klant ziet dat onder Mijn bestellingen.
              } @else if (websiteRequest(data.order) && !data.order.sentAt) {
                De klant stuurde deze aanvraag via de website en kreeg nog geen offerte. Ze gaat op “Geannuleerd”; er volgt geen offerte. Heropenen kan later nog.
              } @else {
                De offerte gaat op “Geannuleerd” en kan niet meer aanvaard worden. Heropenen kan later nog; dan staat ze weer op concept.
              }
            </p>
            <div class="field">
              <label for="cancel-message">Bericht aan de klant <span class="opt"></span></label>
              <textarea class="textarea" id="cancel-message" rows="3" [ngModel]="cancelMessage()"
                        (ngModelChange)="cancelMessage.set($event)" [placeholder]="isWebOrder() ? 'bijv. zoals afgesproken aan de telefoon' : 'bijv. de gevraagde kleur is niet meer leverbaar; u krijgt een nieuwe offerte'"></textarea>
            </div>
            <label class="switch-row" [class.switch-row--on]="cancelNotify()">
              <span class="switch-row__copy">
                <b>Klant verwittigen per e-mail</b>
                <small>
                  @if (isWebOrder() && !customerEmail()) { De klantgegevens hebben geen e-mailadres: er vertrekt geen mail. De klant ziet de annulering onder Mijn bestellingen. }
                  @else if (isWebOrder()) { De klant krijgt in zijn eigen taal een mail dat de bestelling geannuleerd is. }
                  @else if (!customerEmail() && customerHasQuote(data.order)) { De klant heeft geen e-mailadres; de offertepagina toont wel dat ze geannuleerd is. }
                  @else if (!customerEmail()) { De klant heeft geen e-mailadres: er vertrekt geen mail. }
                  @else if (websiteRequest(data.order) && !data.order.sentAt) { De aanvraag is nog nooit verstuurd. De klant krijgt in zijn eigen taal een mail dat de aanvraag geannuleerd is en er geen offerte volgt, met een knop om een nieuwe aanvraag te starten. }
                  @else if (customerHasQuote(data.order) && data.order.status !== 'CONCEPT') { Naar {{ customerEmail() }}, met de link naar de offertepagina, waar ze als geannuleerd staat. }
                  @else { Naar {{ customerEmail() }}, in de taal van de klant: de offerte is geannuleerd. }
                </small>
              </span>
              <input class="switch-row__input" type="checkbox" role="switch" [attr.aria-checked]="cancelNotify()"
                     [disabled]="!cancelMailPossible()" [ngModel]="cancelNotify()" (ngModelChange)="cancelNotify.set($event)" />
              <span class="switch-row__track" aria-hidden="true"><i></i></span>
            </label>
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" (click)="cancelSheet.set(false)">Terug</button>
            <button class="btn btn--primary" type="button" [disabled]="busy()" (click)="cancel()">
              {{ busy() ? 'Bezig…' : cancelLabel(data) }}
            </button>
          </div>
        </app-sheet>
      }

      @if (takeSheet()) {
        <app-sheet title="Bestelling in verwerking nemen?" (closed)="takeSheet.set(false)">
          <div body><p style="font-size:14.5px;line-height:1.55">De klant kan de bestelling daarna niet meer wijzigen of annuleren op de website en krijgt hiervan een e-mail.</p></div>
          <div foot style="display:contents">
            <button class="btn" type="button" data-initial-focus (click)="takeSheet.set(false)">Terug</button>
            <button class="btn btn--primary" type="button" [disabled]="busy() || documentMutationBusy()" (click)="take()">{{ documentMutationBusy() ? 'Bezig…' : 'In verwerking nemen' }}</button>
          </div>
        </app-sheet>
      }

      @if (sendSheet()) {
        <app-sheet [title]="sendCopy()?.title ?? (isCreditNoteDoc() ? 'Creditnota versturen' : isInvoiceDoc() ? 'Factuur versturen' : 'Offerte versturen')" (closed)="sendSheet.set(false)">
          <div body>
            @if (sendChoice()) {
              <!-- A taken website order: the invoice (the customer agreed) or this version for approval. -->
              <app-web-order-send-choice [view]="data" variant="ios" [(mode)]="sendMode" [(agreedVia)]="sendAgreedVia" />
            } @else {
            <p class="small muted" style="margin-bottom:14px">
              {{ sendCopy()?.body ?? (isCreditNoteDoc() ? 'De klant krijgt de creditnota-PDF in bijlage, met de factuur waarop ze slaat en de stand van het tegoed.' : isInvoiceDoc() ? 'De klant krijgt de factuur-PDF in bijlage met de betaalgegevens.' : 'De klant krijgt de PDF in bijlage en een link om de offerte online te bekijken, te tekenen of een wijziging voor te stellen.') }}
            </p>
            }
            @if (!isClaimDoc() && !data.priced.validation.meetsMinimum) {
              <p class="alert alert--warn" role="status" style="margin-bottom:14px">
                Je zit {{ data.priced.validation.shortfall | eur }} onder de minimumorder van {{ data.priced.validation.minOrderValue | eur }}.
                Na klikken op versturen kun je dit eenmalig bevestigen met ‘Toch versturen’.
              </p>
            }
            <div class="field">
              <label for="send-message">Persoonlijk bericht</label>
              <textarea class="textarea" id="send-message" [ngModel]="sendMessage()"
                        (ngModelChange)="sendMessage.set($event)"></textarea>
            </div>
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" (click)="sendSheet.set(false)">Annuleren</button>
            @if (aiOffered()) {
              <button class="btn" type="button" [disabled]="sending() || sendIssues().length > 0" (click)="openAiSend()">Met AI…</button>
            }
            <button class="btn btn--primary" type="button"
                    [disabled]="sending() || sendIssues().length > 0 || sendConfirmBlocked()"
                    (click)="confirmSend()">{{ sending() ? 'Bezig…' : sendConfirmLabel() }}</button>
          </div>
        </app-sheet>
      }

      @if (aiSendOpen()) {
        @defer (on immediate) {
          <app-quote-send-ai [orderId]="data.order.id" variant="ios" [busy]="sending()"
                             (closed)="aiSendOpen.set(false)" (send)="sendWithAi($event)" />
        }
      }
    } @else {
      <app-page-header [title]="loadError() ? 'Document niet beschikbaar' : 'Document laden'" subtitle="Verkoop" [showBack]="true"
                       [showBell]="false" />
      <main class="content sales-state" aria-live="polite">
        @if (loadError()) {
          <section class="card load-error" role="alert">
            <div class="load-error__icon" aria-hidden="true">!</div>
            <h2>Document niet beschikbaar</h2>
            <p>{{ loadError() }}</p>
            <div class="load-error__actions">
              <a class="btn" routerLink="/sales">Terug naar verkoop</a>
              @if (validOrderId()) {
                <button class="btn btn--primary" type="button" (click)="retryLoad()">
                  Opnieuw proberen
                </button>
              }
            </div>
          </section>
        } @else if (loading()) {
          <div class="skel loading-hero" aria-hidden="true"></div>
          <div class="skel loading-card" aria-hidden="true"></div>
          <div class="skel loading-card" aria-hidden="true"></div>
          <span class="sr-only">Document laden…</span>
        } @else {
          <section class="card load-error" role="status">
            <div class="load-error__icon" aria-hidden="true">?</div>
            <h2>Geen offerte geselecteerd</h2>
            <p>Ga terug naar Verkoop en open een offerte.</p>
            <a class="btn btn--primary" routerLink="/sales">Naar verkoop</a>
          </section>
        }
      </main>
    }
  `,
  styles: [`
    .quote-hero__link { margin-left: 6px; color: inherit; font-size: 12px; font-weight: 650; text-decoration: underline; text-underline-offset: 2px; }
    :host { display:block }
    .sales-page { max-width:1120px;padding-bottom:96px }
    .sales-editor-overview { display:contents }
    .sales-page>*+*,.sales-editor-overview>*+* { margin-top:12px }
    #quote-setup,#order-lines,#quote-logistics,#quote-check,#quote-status { scroll-margin-top:calc(var(--appbar-h) + 76px) }
    .sr-only { position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0 }

    .quote-header-actions { display:flex;align-items:center;gap:5px }
    .quote-header-total { min-width:0;padding-right:3px;display:flex;flex-direction:column;align-items:flex-end;line-height:1.08;white-space:nowrap }
    .quote-header-total span { display:none;color:var(--muted);font-size:8.5px;font-weight:720;letter-spacing:.06em;text-transform:uppercase }
    .quote-header-total strong { font-size:12px;font-variant-numeric:tabular-nums }
    .quote-header-button { min-width:0;padding-inline:10px }
    /* The send pill: the one action that moves the quote forward, dressed to
       belong to the header instead of floating on it. While there are unsaved
       changes it steps back so Opslaan can lead. */
    .quote-header-button--send { gap:6px;border:none;color:#fff;font-weight:650;padding-inline:13px;
      background:linear-gradient(135deg,var(--rose-mid),var(--brand-deep));
      box-shadow:0 3px 10px color-mix(in srgb,var(--rose-dark) 28%,transparent),inset 0 1px 0 rgb(255 255 255/.18) }
    .quote-header-button--send svg { width:13px;height:13px;flex:none;margin-left:-1px }
    .quote-header-button--send-quiet { background:var(--rose-soft);color:var(--rose-dark);
      box-shadow:none;border:1px solid var(--rose-line) }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) { .quote-header-button--desktop { display:none } }
    @media(max-width:380px) {
      .quote-header-actions { gap:3px }
      .quote-header-total { padding-right:0 }
      .quote-header-total strong { font-size:11px }
      .quote-header-button { padding-inline:7px;font-size:12px }
    }
    @media(max-width:430px) {
      .quote-header-total { display:none }
    }

    .quote-hero { overflow:hidden;border-radius:22px;color:#fff;background:var(--hero);box-shadow:0 12px 32px rgb(22 30 58/.15) }
    /* The status goes under the name when both do not fit: with its link it is wide enough to cover the name. */
    .quote-hero__top { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px }
    .quote-hero__top>div:first-child { min-width:0;flex:1 1 130px }
    .quote-hero__label-row { display:flex;align-items:center;flex-wrap:wrap;gap:7px }
    .quote-hero__eyebrow { color:rgb(255 255 255/.58);font-size:10px;font-weight:750;letter-spacing:.14em;text-transform:uppercase }
    .website-request-pill { display:inline-flex;align-items:center;gap:5px;padding:4px 8px;
      border:1px solid rgb(255 255 255/.3);border-radius:999px;background:#fff;color:#5f2437;
      font-size:9.5px;font-weight:800;letter-spacing:.02em;box-shadow:0 4px 14px rgb(0 0 0/.14) }
    .website-request-pill>span { font-size:11px;line-height:1 }
    .quote-hero__customer { margin-top:3px;font-size:clamp(20px,6vw,28px);font-weight:740;line-height:1.18;letter-spacing:-.025em }
    .quote-hero__meta { margin-top:4px;color:rgb(255 255 255/.66);font-size:12px }
    .history-button { max-width:100%;min-height:44px;padding:5px 8px 5px 6px;display:flex;flex-wrap:wrap;align-items:center;gap:5px;border:1px solid rgb(255 255 255/.14);border-radius:99px;background:rgb(255 255 255/.09);cursor:pointer;flex:none }
    .history-button .badge { background:#fff;border-color:#fff;color:#2c231f }
    .history-button__chev { color:rgb(255 255 255/.7);transition:transform .18s }
    .history-button__chev--open { transform:rotate(180deg) }
    .quote-hero__facts { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid rgb(255 255 255/.1);background:rgb(0 0 0/.1) }
    .hero-fact { min-width:0;padding:12px 7px;text-align:center }
    .hero-fact+.hero-fact { border-left:1px solid rgb(255 255 255/.1) }
    .hero-fact__label { display:block;color:rgb(255 255 255/.54);font-size:9px;font-weight:720;letter-spacing:.08em;text-transform:uppercase }
    .hero-fact strong { display:block;overflow:hidden;font-size:17px;font-variant-numeric:tabular-nums;text-overflow:ellipsis;white-space:nowrap }
    .hero-fact>span:last-child { display:block;color:rgb(255 255 255/.58);font-size:10px }
    .hero-fact--total strong { color:color-mix(in srgb,var(--rose-mid) 35%,#fff) }
    .quote-history { padding:6px 18px 14px;border-top:1px solid rgb(255 255 255/.1) }
    .quote-history__title { padding:10px 0 4px;color:rgb(255 255 255/.52);font-size:10px;font-weight:720;letter-spacing:.1em;text-transform:uppercase }
    .quote-history .step+.step { border-color:rgb(255 255 255/.1) }
    .quote-history .step__meta,.quote-history .step__detail { color:rgb(255 255 255/.55) }
    .quote-history .step__dot { background:rgb(255 255 255/.42) }
    .term-action {
      display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:14px;
      border:1px solid var(--line);border-radius:18px;background:var(--surface);
    }
    .term-action > div { flex:1 1 190px;min-width:0;display:grid;gap:4px;overflow-wrap:anywhere }
    .term-action strong { color:var(--ink);font-size:15px;line-height:1.28 }
    .term-action span { color:var(--muted);font-size:13px;line-height:1.4 }
    .term-action .btn { flex:1 0 auto;min-height:44px;max-width:100%;white-space:normal }
    .reference-alert,.quote-lock { align-items:center;flex-wrap:wrap }
    .reference-alert .btn,.quote-lock .btn { min-height:44px;margin-left:auto }
    .quote-action-error { align-items:center;flex-wrap:wrap }
    .quote-action-error__actions { display:flex;flex-wrap:wrap;gap:8px }
    .quote-action-error .btn { min-height:48px }
    .website-review { overflow:hidden;border-color:color-mix(in srgb,var(--gold) 58%,var(--line));
      background:linear-gradient(145deg,color-mix(in srgb,var(--gold-soft) 42%,var(--surface)),var(--surface) 56%) }
    .website-review__head { display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:18px;
      border-bottom:1px solid color-mix(in srgb,var(--gold) 34%,var(--line)) }
    .website-review__eyebrow { display:block;margin-bottom:4px;color:var(--rose-dark);font-size:11px;font-weight:820;
      letter-spacing:.11em;text-transform:uppercase }
    .website-review h2 { font-size:18px;line-height:1.25 }
    .website-review__head p { margin-top:5px;color:var(--muted);font-size:14px;line-height:1.45 }
    .web-order-banner { display:grid;gap:5px;margin:0 0 16px;padding:12px 14px;border:1px solid color-mix(in srgb,var(--gold) 45%,var(--line));border-radius:14px;
      background:color-mix(in srgb,var(--gold-soft) 30%,var(--surface)) }
    .web-order-banner p > span[aria-hidden] { margin-right:5px }
    .web-order-banner p { margin:0;color:var(--ink-2);font-size:13px;line-height:1.45;overflow-wrap:anywhere }
    .web-order-banner p.web-order-banner__gold { padding:7px 9px;border-left:3px solid var(--gold);border-radius:8px;background:var(--gold-soft);color:var(--ink) }
    .web-order-note { margin:0 0 16px }
    .website-review__source { flex:none;padding:7px 10px;border:1px solid color-mix(in srgb,var(--gold) 45%,var(--line));
      border-radius:999px;background:var(--surface);color:var(--rose-dark);font-size:12px;font-weight:780 }
    .website-review__grid { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;background:color-mix(in srgb,var(--gold) 30%,var(--line)) }
    .website-review__grid>button { min-width:0;min-height:172px;padding:16px;display:flex;align-items:flex-start;
      flex-direction:column;gap:5px;border:0;background:var(--surface);color:var(--ink);font:inherit;text-align:left;cursor:pointer }
    .website-review__grid>button:hover { background:color-mix(in srgb,var(--gold-soft) 36%,var(--surface)) }
    .website-review__grid>button:focus-visible { position:relative;z-index:1;outline:3px solid var(--rose);outline-offset:-3px }
    .website-review__step { color:var(--rose-dark);font-size:11px;font-weight:820;letter-spacing:.06em;text-transform:uppercase }
    .website-review__grid strong { font-size:15px;line-height:1.35 }
    .website-review__grid small,.website-review__warning { color:var(--muted);font-size:13px;line-height:1.4;font-style:normal }
    .website-review__warning { color:var(--danger);font-weight:680 }
    .website-review__grid small.website-review__prices { color:var(--ink);font-weight:760 }
    .website-review__prices::first-letter { text-transform:uppercase }
    .website-review__go { margin-top:auto;color:var(--rose-dark);font-size:13px;font-weight:780 }
    @media(max-width:560px) {
      .quote-action-error { align-items:stretch;flex-direction:column }
      .quote-action-error__actions { display:grid;grid-template-columns:1fr }
      .quote-action-error .btn { width:100% }
      .website-review__head { align-items:stretch;flex-direction:column;padding:16px }
      .website-review__source { align-self:flex-start }
      .website-review__grid { grid-template-columns:1fr }
      .website-review__grid>button { min-height:0;padding:16px }
      .website-review__go { margin-top:7px }
    }
    .revision-card { border-color:color-mix(in srgb,var(--gold) 48%,var(--line)) }

  `, `

    .workflow-layout { position:relative }
    .sales-step-list { display:contents }
    /* The stepper: one glass pill with equal segments, the current step a
       raised white thumb, the marks and labels centred on one axis. It
       owns every property the generic section rail would otherwise lend
       it (margins, hairlines, scrolling), so it sits flush in the column. */
    .workflow-content { min-width:0;margin-top:0 }
    .workflow-content>*+* { margin-top:0 }

    .form-lock { border:0;margin:0;min-inline-size:0;padding:0 }
    .section-toggle { width:100%;min-height:68px;padding:12px 14px;display:flex;align-items:center;gap:11px;border:0;background:var(--surface);text-align:left;cursor:pointer }
    .section-toggle:hover { background:var(--surface-2) }
    .section-toggle__number,.section-heading__number { width:32px;height:32px;flex:none;display:grid;place-items:center;border-radius:11px;background:var(--rose-soft);color:var(--rose-dark);font-size:13px;font-weight:780 }
    .section-toggle__icon { width:32px;height:32px;flex:none;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--surface-2);color:var(--muted);font-weight:720 }
    .section-toggle__copy { min-width:0;flex:1;display:flex;flex-direction:column }
    .section-toggle__copy strong { font-size:15px }
    .section-toggle__copy>span { overflow:hidden;color:var(--muted);font-size:11.5px;text-overflow:ellipsis;white-space:nowrap }
    .section-toggle__chev { color:var(--muted);font-size:18px;transition:transform .2s }
    .section-toggle__chev--open { transform:rotate(90deg) }
    .form-card .collapse--open { border-top:1px solid var(--line) }
    .card-intro,.panel-help { margin:0 0 14px;color:var(--muted);font-size:12px }
    .progressive-panel,.line-pricing,.cost-breakdown { border:1px solid var(--line);border-radius:13px;background:var(--surface-2);overflow:hidden }
    .progressive-panel { margin-top:4px }
    .progressive-panel summary,.line-pricing summary { min-height:48px;padding:11px 12px;display:flex;align-items:center;gap:10px;cursor:pointer;list-style:none;font-size:12.5px;font-weight:670 }
    .progressive-panel summary::-webkit-details-marker,.line-pricing summary::-webkit-details-marker { display:none }
    .progressive-panel summary:before,.line-pricing summary:before { content:'+';width:20px;height:20px;display:grid;place-items:center;flex:none;border-radius:50%;background:var(--surface);color:var(--muted);font-size:16px;font-weight:400 }
    .progressive-panel[open] summary:before,.line-pricing[open] summary:before { content:'−' }
    .progressive-panel summary>span:first-of-type,.line-pricing summary>span:first-of-type { flex:1 }
    .progressive-panel__summary,.line-pricing summary>span:last-child { color:var(--muted);font-size:11px;font-weight:520 }
    .progressive-panel__body { padding:14px 12px 0;border-top:1px solid var(--line);background:var(--surface) }
    .segmented { display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border:1px solid var(--line);border-radius:13px;background:var(--surface-2) }
    .segmented button { min-height:42px;padding:8px;border:0;border-radius:9px;background:transparent;color:var(--muted);font-size:12.5px;font-weight:650;cursor:pointer }
    .segmented .segmented__active { background:var(--surface);color:var(--ink);box-shadow:0 1px 5px rgb(26 22 20/.09) }
    .price-field { max-width:260px;margin:14px 0 0 }
    .mode-explanation { margin-top:12px;display:flex;gap:7px;color:var(--muted);font-size:12px }
    .mode-explanation span { color:var(--ok) }
    .price-discount-fields { padding-bottom:14px }
  `, `

    .products-card__head,.section-card-head { padding:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid var(--line) }
    .section-heading { min-width:0;display:flex;align-items:center;gap:10px }
    .section-heading h2 { font-size:15px;line-height:1.25 }
    .section-heading p { overflow:hidden;color:var(--muted);font-size:11.5px;text-overflow:ellipsis;white-space:nowrap }
    .add-product { flex:none }
    .product-lines { padding:10px;background:color-mix(in srgb,var(--bg) 68%,var(--surface)) }
    .order-line { padding:12px;border:1px solid var(--line);border-radius:15px;background:var(--surface);box-shadow:0 1px 5px rgb(26 22 20/.04) }
    .order-line+.order-line { margin-top:10px }
    .order-line__head { display:flex;gap:10px;align-items:center }
    .order-line__photo { width:48px;height:48px;flex:none;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);object-fit:cover }
    .order-line__photo--empty { display:grid;place-items:center;color:var(--muted-2);font-size:20px }
    .order-line__identity { flex:1;min-width:0;display:flex;flex-direction:column }
    .order-line__identity h3 { overflow:hidden;font-size:14px;line-height:1.25;text-overflow:ellipsis;white-space:nowrap }
    .order-line__identity>span { color:var(--muted);font-size:10.5px }
    .order-line__index { color:var(--muted-2)!important;font-size:9.5px!important;font-weight:700;text-transform:uppercase }
    .order-line__amount { display:flex;flex-direction:column;align-items:flex-end }
    .order-line__amount strong { font-size:14px;font-variant-numeric:tabular-nums }
    .order-line__amount span { color:var(--ok);font-size:10px }
    .order-line__amount--waiting { opacity:.45 }
    .line-quick-controls { margin-top:10px;display:grid;grid-template-columns:minmax(108px,.42fr) minmax(0,1fr);gap:8px;align-items:stretch }
    .order-line--unavailable { border-style:dashed; background:var(--surface-2) }.order-line--unavailable .order-line__photo{opacity:.7}.line-availability{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 0;font-size:11px;color:var(--muted)}.line-availability>button{min-height:44px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:inherit;font-weight:600}.line-availability--paused>div{display:grid;gap:5px;min-width:0}.line-availability b{font-size:12px;color:var(--ink)}.line-availability span{line-height:1.6}.line-availability-notice{padding:13px;border-radius:12px;background:var(--rose-soft);font-size:12px;line-height:1.6}.line-availability--paused>.btn{flex:none}@media(max-width:420px){.line-availability{align-items:flex-start;flex-direction:column}.line-availability--paused>.btn{width:100%}}
    .mobile-split-entry { display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px;margin:0 0 16px;border:1px solid var(--line);border-radius:16px;background:var(--surface) }.mobile-split-entry>div{min-width:0;display:grid;gap:5px}.mobile-split-entry b{font-size:12px}.mobile-split-entry span{font-size:11px;line-height:1.5;color:var(--muted)}.mobile-split-entry>.btn{min-height:44px;flex:none}@media(max-width:420px){.mobile-split-entry{align-items:stretch;flex-direction:column}.mobile-split-entry>.btn{width:100%}}
    .quantity-editor { min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:13px;background:var(--surface-2) }
    .quantity-editor:focus-within { border-color:var(--rose);box-shadow:0 0 0 3px var(--rose-soft) }
    .quantity-editor .field { height:100%;margin:0;padding:8px 10px 6px;display:grid;grid-template-rows:auto minmax(28px,1fr);align-content:center }
    .quantity-editor label { color:var(--ink-2);font-size:10.5px;line-height:1.15 }
    .quantity-editor .input { width:100%;min-height:28px;height:28px;padding:0;border:0;background:transparent;box-shadow:none;font-size:15px;font-weight:680;outline:0 }
    .tier-nudge { margin-top:5px;padding:5px 9px;display:flex;gap:7px;border-radius:9px;background:var(--gold-soft);color:light-dark(#78591f,var(--gold));font-size:11px }
    .line-pricing { margin:0 }
    .line-pricing[open] { grid-column:1/-1 }
    .line-pricing summary { min-height:58px;padding:7px 9px;display:grid;grid-template-columns:20px minmax(0,1fr);grid-template-rows:auto auto;column-gap:9px;row-gap:2px;align-content:center }
    .line-pricing summary:before { grid-column:1;grid-row:1/3 }
    .line-pricing summary>span:first-of-type { grid-column:2;grid-row:1;font-size:10.5px;line-height:1.15 }
    .line-pricing summary>span:last-child { grid-column:2;grid-row:2;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px }
    .line-pricing__fields { display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:12px 10px 0;border-top:1px solid var(--line);background:var(--surface) }
    .order-line__delivery { margin-top:10px;padding:10px }
    .delivery-row { display:flex;align-items:center;gap:8px }
    .delivery-row__copy { min-width:0;flex:1;display:flex;flex-direction:column;font-size:11.5px }
    .delivery-row__copy b { font-size:12px }
    .delivery-row__copy span { color:var(--muted);white-space:normal;overflow-wrap:anywhere;line-height:1.35 }
    .coming-retry { align-self:flex-start;min-height:44px;padding:0;border:0;background:none;color:var(--rose-dark);font:inherit;font-weight:650;text-align:left;cursor:pointer }
    .coming-retry:disabled { color:var(--muted);cursor:default }
    .delivery-edit,.remove-line,.delete-draft { min-height:44px;padding:7px 9px;border:0;border-radius:10px;background:transparent;color:var(--rose-dark);font-size:11.5px;font-weight:680;cursor:pointer }
    .delivery-week { margin-top:10px;padding-top:10px;border-top:1px solid var(--line) }
    .delivery-week .field { margin:0 }
    .line-internal { margin-top:10px;border:1px solid #e8d3ae;border-radius:13px;background:var(--surface);overflow:hidden }
    .line-internal__summary { min-height:50px;padding:8px 10px;display:grid;grid-template-columns:minmax(0,1fr) auto 16px;gap:8px;align-items:center;background:var(--warn-soft);cursor:pointer;list-style:none }
    .line-internal { container-type:inline-size }
    @container (max-width: 245px) {
      .line-internal__summary { grid-template-columns:minmax(0,1fr) 16px;gap:4px 8px }
      .line-internal .line-internal__profit { grid-column:1;justify-self:start;max-width:100%;white-space:normal;overflow-wrap:anywhere }
      .line-internal__summary::after { grid-area:1 / 2 / span 2 / 3 }
    }
    .line-internal__summary::-webkit-details-marker { display:none }
    .line-internal__summary:after { content:'⌄';color:var(--muted);font-size:14px;transition:transform .18s }
    .line-internal[open] .line-internal__summary:after { transform:rotate(180deg) }
    .line-internal__title { min-width:0;display:flex;flex-direction:column;gap:1px }
    .line-internal__title strong { color:var(--ink);font-size:11.5px;line-height:1.25;overflow-wrap:break-word }
    .line-internal__profit { flex:none;padding:5px 7px;border-radius:999px;background:var(--ok-soft);color:var(--ok);font-size:9.5px;font-weight:760;font-variant-numeric:tabular-nums;white-space:nowrap }
    .line-internal__profit--negative { background:var(--danger-soft);color:var(--danger) }
    .line-internal__body { border-top:1px solid #ecdcbf }
    .line-internal__units { margin:0;padding:9px;display:grid;grid-template-columns:1fr 1fr;gap:7px }
    .line-internal__units>div { min-width:0;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2) }
    .line-internal__units dt { color:var(--muted);font-size:9.5px;line-height:1.25 }
    .line-internal__units dd { margin:3px 0 0;color:var(--ink);font-size:14px;font-weight:720;font-variant-numeric:tabular-nums;line-height:1.2 }
    .line-internal__units dd small { margin-left:3px;color:var(--muted);font-size:8.5px;font-weight:560 }
    .line-internal__units .line-internal__unit-profit { grid-column:1/-1;border-color:#c6e5d5;background:var(--ok-soft) }
    .line-internal__unit-profit dd { color:var(--ok) }
    .line-internal__units .line-internal__unit-profit--negative { border-color:#efcac6;background:var(--danger-soft) }
    .line-internal__unit-profit--negative dd { color:var(--danger) }
    .line-internal__total { margin:0 9px;padding:10px 2px 9px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line) }
    .line-internal__total>span { min-width:0;display:flex;flex-direction:column;color:var(--ink);font-size:11px;font-weight:680 }
    .line-internal__total small { margin-top:1px;color:var(--muted);font-size:9px;font-weight:520 }
    .line-internal__total strong { flex:none;font-size:17px;font-variant-numeric:tabular-nums }
    .line-internal__note { margin:0;padding:0 11px 10px;color:var(--muted);font-size:9px;line-height:1.4 }
    .order-line__foot { margin-top:8px;display:flex;align-items:center;justify-content:flex-end;gap:8px }
    .remove-line,.delete-draft { color:var(--danger) }
    .order-line { position:relative }
    .order-line__head { padding-right:30px }
    .order-line__remove { position:absolute;top:8px;right:8px;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--muted-2);font-size:17px;line-height:1;cursor:pointer }
    .order-line__remove:hover:not(:disabled) { background:var(--danger-soft);color:var(--danger) }
    .order-line__remove:disabled { display:none }
    .order-line__head:has(.order-line__remove:disabled) { padding-right:0 }
    .discount-flip { cursor:pointer;font-weight:700 }
    .check-lines { list-style:none;margin:0 0 14px;padding:0;border:1px solid var(--line);border-radius:14px;background:var(--surface-2);overflow:hidden }
    .check-lines li { display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--line);background:var(--surface) }
    .check-lines li:last-child { border-bottom:0 }
    .check-lines__photo { width:36px;height:36px;flex:none;border-radius:9px;object-fit:cover;background:var(--surface-2) }
    .check-lines__photo--empty { display:grid;place-items:center;color:var(--muted-2) }
    .check-lines__what { display:grid;flex:1;min-width:0 }
    .check-lines__what b { font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap }
    .check-lines__what small { color:var(--muted);font-size:11px }
    .check-lines__amount { font-weight:700;font-size:13px;white-space:nowrap }
    .check-lines__delivery { display:flex;gap:11px;align-items:center;padding:11px 12px !important;
      background:linear-gradient(120deg,var(--rose-soft),color-mix(in srgb,var(--rose-soft) 55%,var(--surface))) !important }
    .check-lines__delivery-icon { display:grid;place-items:center;width:34px;height:34px;flex:none;border-radius:50%;
      background:var(--surface);border:1px solid var(--rose-line);box-shadow:0 2px 8px rgb(31 25 22/8%) }
    .check-lines__delivery-icon svg { width:19px;height:19px;fill:none;stroke:var(--rose-dark);stroke-width:1.5;stroke-linejoin:round }
    .check-lines__delivery-copy { display:grid }
    .check-lines__delivery-copy b { color:var(--rose-dark);font-size:10px;font-weight:780;letter-spacing:.07em;text-transform:uppercase }
    .check-lines__delivery-copy span { color:var(--ink-2);font-size:12.5px;font-weight:600 }
    .receipt-min { margin-top:12px }
    .receipt-min--goods { margin:2px 0 8px;padding-left:14px }
    .receipt-min__row { display:flex;align-items:baseline;justify-content:flex-end;gap:10px;margin-bottom:5px }
    .receipt-min__row span { color:var(--muted);font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase }
    .receipt-min__row b { color:var(--warn);font-size:12px;font-weight:800 }
    .receipt-min__track { display:block;height:4px;border-radius:99px;background:var(--line);overflow:hidden }
    .receipt-min__track i { display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#e7b566,var(--warn)) }
    .check-total { display:grid;justify-items:center;gap:3px;margin:0 0 12px;padding:18px 14px;border-radius:18px;
      background:var(--hero);color:#fff;text-align:center }
    .check-total__label { color:rgb(255 255 255/.65);font-size:10.5px;font-weight:750;letter-spacing:.07em;text-transform:uppercase }
    .check-total__value { font-size:30px;font-weight:800;letter-spacing:-.02em }
    .check-total__incl { color:rgb(255 255 255/.75);font-size:12px }
    .check-total__profit { margin-top:5px;padding:3px 11px;border-radius:999px;background:rgb(120 190 140/.25);color:#9fe0b4;font-size:11.5px;font-weight:750 }
    .check-total__profit--negative { background:rgb(220 120 110/.25);color:#f2b0a8 }
    .receipt { margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:16px;background:var(--surface-2) }
    .receipt__title { margin:0 0 8px;color:var(--muted);font-size:11px;font-weight:780;letter-spacing:.07em;text-transform:uppercase }
    .receipt__row { display:flex;justify-content:space-between;gap:12px;padding:6px 0;font-size:13px }
    .receipt__row--head { font-weight:700;border-top:1px solid var(--line);padding-top:9px;margin-top:3px }
    .receipt__row--head:first-of-type { border-top:0;margin-top:0;padding-top:0 }
    .receipt__row--sub { padding:2px 0 2px 14px;color:var(--ink-2);font-size:12.5px }
    .receipt__row--minus span:last-child { color:var(--ok) }
    .receipt__row--total { margin-top:8px;padding-top:11px;border-top:2px solid var(--ink);font-size:15px;font-weight:800 }
    .receipt__note { margin:9px 0 0;color:var(--muted);font-size:11.5px;line-height:1.5 }
    .line-fields { display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px }
    .line-fields .input { min-width:0 }
    .line-fields.line-fields--fixed {
      grid-template-columns:minmax(0, .9fr) minmax(0, 1.1fr) auto;gap:8px;align-items:center;
      padding:7px 8px 7px 11px;border-radius:12px;background:var(--surface-2);
    }
    .line-fields--fixed .field { min-width:0;margin:0;gap:3px;overflow-wrap:anywhere }
    .line-fields--fixed .field:nth-of-type(3) { grid-column:1 / -1 }
    .line-fields--fixed output { font-size:15px;line-height:1.2;font-weight:700;font-variant-numeric:tabular-nums }
    .fixed-discount { min-width:44px;min-height:44px;border:1px solid var(--line);border-radius:11px;background:var(--surface);color:var(--rose-dark);font:inherit;font-weight:650 }
    .fixed-discount[aria-expanded=true] { color:white;background:var(--action) }
    @media (max-width:500px) {
      .order-line__identity h3,.order-line__index { white-space:normal;overflow-wrap:anywhere }
      .line-fields .input { padding-inline:7px }
      .line-fields input.num::-webkit-inner-spin-button { appearance:none }
      .order-line__head,.order-line__head .order-line__link { gap:7px }
    }
    .line-unit-context { margin:8px 0 0;color:var(--muted);font-size:11px;line-height:1.45;overflow-wrap:anywhere }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .line-fields { grid-template-columns:110px 130px minmax(150px,220px) } }
    .receipt__min { position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px;
      margin:4px 0 6px;padding:8px 11px 12px;border:1px solid #eddcb9;border-radius:11px;background:var(--warn-soft);
      color:var(--warn);font-size:12px;font-weight:650 }
    .receipt__min b { font-weight:800 }
    .receipt__min-track { position:absolute;left:11px;right:11px;bottom:6px;display:block;height:3px;border-radius:99px;background:rgb(0 0 0/8%);overflow:hidden }
    .receipt__min-track i { display:block;height:100%;background:var(--warn) }
    .receipt__profit { margin-left:8px;padding:2px 9px;border-radius:999px;background:var(--ok-soft);color:var(--ok);font-size:11px;font-weight:750;vertical-align:2px }
    .receipt__profit--negative { background:var(--danger-soft);color:var(--danger) }
    .discount-tab { writing-mode:vertical-rl;text-orientation:mixed;padding:0 3px;font-size:9px;font-weight:750;
      letter-spacing:.08em;text-transform:uppercase;color:var(--muted);cursor:pointer }
    .discount-tab--on { background:var(--rose-soft);color:var(--rose-dark) }
    .line-internal__unit--btn { border:1px solid var(--line);border-radius:11px;background:var(--surface);
      font:inherit;text-align:left;cursor:pointer;transition:background .15s ease }
    .line-internal__unit--btn:hover { background:var(--surface-2) }
    .line-internal__unit--btn dt { display:flex;align-items:center;gap:5px }
    .stock-tile__chev { display:inline-grid;place-items:center;width:14px;height:14px;border:1px solid var(--line-strong);
      border-radius:50%;background:var(--surface) }
    .stock-tile__chev::before { content:'';width:4px;height:4px;margin-top:-1px;border-right:1.4px solid var(--ink-2);
      border-bottom:1.4px solid var(--ink-2);transform:rotate(45deg) }
    .cost-sheet { margin:0;padding:0 }
    .cost-sheet div { display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--line) }
    .cost-sheet dt { color:var(--ink-2);font-size:12.5px }
    .cost-sheet dt small { display:block;color:var(--muted);font-size:10.5px;font-weight:500 }
    .cost-sheet dd { margin:0;font-size:13px;font-weight:650 }
    .cost-sheet__sum { font-weight:800 }
    .cost-sheet__sum dt { color:var(--ink);font-weight:750 }
    .cost-sheet ~ .hint { margin:10px 0 0;color:var(--muted);font-size:12px;line-height:1.45 }
    .pricing-row { display:flex;align-items:center;gap:11px;width:100%;padding:13px 16px;border:0;background:transparent;
      font:inherit;text-align:left;cursor:pointer }
    .pricing-row:hover { background:var(--surface-2) }
    .pricing-row__copy { display:grid;flex:1;min-width:0 }
    .pricing-row__copy strong { font-size:14px }
    .pricing-row__copy small { color:var(--muted);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap }
    .pricing-row__chev { width:7px;height:7px;flex:none;border-right:1.6px solid var(--muted);border-bottom:1.6px solid var(--muted);
      transform:rotate(45deg);transition:transform .15s ease }
    .pricing-row__chev--open { transform:rotate(-135deg) }
    .pricing-card__head { display:flex;align-items:center;gap:11px;padding:14px 16px 4px }
    .pricing-card__icon { width:32px;height:32px;flex:none;display:grid;place-items:center;border:1px solid var(--line);
      border-radius:11px;background:var(--surface-2);color:var(--muted);font-weight:720 }
    .pricing-card__head h2 { font-size:15px }
    .pricing-card__head p { color:var(--muted);font-size:11.5px }
    .pricing-card__body { padding:10px 16px 14px;display:grid;gap:10px }
    .pricing-card__row { display:flex;flex-wrap:wrap;align-items:center;gap:10px }
    .pricing-card__row--center { justify-content:center }
    .pricing-help { margin:2px 0 -2px;color:var(--muted);font-size:11.5px }
    .pricing-card__markup { width:150px;flex:none }
    .pricing-card__markup .input-affix__suffix { font-size:11px;white-space:nowrap }
    .pricing-card__label { flex:1;min-width:170px }
    .pricing-card__hint { flex:1;min-width:170px }
    .field-duo { display:grid;grid-template-columns:1fr 1fr;gap:10px }
    .order-line__link { display:flex;flex:1;min-width:0;gap:10px;align-items:center;color:inherit;text-decoration:none }
    .order-line__link:hover h3 { color:var(--rose-dark);text-decoration:underline }
    .hero-min { position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 10px;
      margin-top:10px;padding:8px 12px 13px;border-radius:12px;background:rgb(255 255 255/.09);
      color:#f4cf9a;font-size:12px;font-weight:650 }
    .hero-min--ok { color:#9fe0b4 }
    .hero-min b { font-weight:800 }
    .hero-min__label { color:rgb(255 255 255/.72) }
    .hero-min__track { position:absolute;left:12px;right:12px;bottom:6px;display:block;height:3px;border-radius:99px;background:rgb(255 255 255/.15);overflow:hidden }
    .hero-min__track i { display:block;height:100%;background:currentColor }
    .hero-waiting { display:flex;align-items:center;gap:9px;width:100%;margin-top:8px;padding:9px 12px;
      border:none;border-radius:12px;background:linear-gradient(120deg,rgb(244 207 154/.18),rgb(244 207 154/.08));
      color:#f4cf9a;font:inherit;font-size:12px;font-weight:650;text-align:left;cursor:pointer }
    .hero-waiting i { font-style:normal;flex:none }
    .hero-waiting span { flex:1;min-width:0 }
    .hero-waiting span b { font-weight:800 }
    .hero-waiting__go { flex:none;font-weight:800;white-space:nowrap }
    .sales-mobile-dock { display:flex;align-items:center;gap:7px }
    .sales-mobile-dock__back,.sales-mobile-dock__next { width:42px;height:42px;display:grid;flex:none;place-items:center;padding:0;border:0;border-radius:13px;background:var(--surface-2);color:var(--ink);font:inherit;font-size:23px;cursor:pointer }
    .sales-mobile-dock__next { background:var(--ink);color:var(--surface) }
    .sales-mobile-dock__context { min-width:52px;display:grid;flex:1;line-height:1.15 }
    .sales-mobile-dock__context small { color:var(--muted);font-size:8.5px;font-weight:650;text-transform:uppercase }
    .sales-mobile-dock__context strong { overflow:hidden;font-size:11.5px;text-overflow:ellipsis;white-space:nowrap }
    .sales-mobile-dock .btn { min-height:42px;margin:0;padding-inline:11px }
    .sales-mobile-dock__save:disabled { opacity:.58 }
    .sales-mobile-dock__primary { flex:none }
    @media(max-width:390px) { .sales-mobile-dock__primary { flex:1 }.sales-mobile-dock__save { padding-inline:9px!important } }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .sales-mobile-dock { display:none } }
    .products-empty { padding:38px 18px 42px;text-align:center }
    .products-empty__art { width:64px;height:64px;margin:0 auto 12px;display:grid;place-items:center;border:1px dashed var(--rose-mid);border-radius:20px;background:var(--rose-soft);color:var(--rose-dark);font-size:28px }
    .products-empty h3 { font-size:16px }
    .products-empty p { max-width:340px;margin:4px auto 16px;color:var(--muted);font-size:12.5px }

  `, `

    .logistics-grid { padding:10px;background:var(--surface-2) }
    .logistics-option { display:grid;grid-template-columns:38px minmax(0,1fr) auto;gap:9px;align-items:center;padding:11px;border:1px solid var(--line);border-radius:14px;background:var(--surface) }
    .logistics-option__icon { width:38px;height:38px;display:grid;place-items:center;border-radius:11px;background:var(--surface-2);color:var(--muted);font-size:17px }
    .logistics-option__copy { min-width:0;display:flex;flex-direction:column }
    .logistics-option__copy strong { font-size:13px }
    .logistics-option__copy span { overflow:hidden;color:var(--muted);font-size:11px;text-overflow:ellipsis;white-space:nowrap }
    .logistics-option__copy .danger-text { color:var(--danger) }
    .logistics-option .badge { grid-column:2;justify-self:start }
    .logistics-option>.btn { min-height:44px }
    .logistics-option__warning { grid-column:1/-1;padding:8px 10px;border-radius:9px;background:var(--warn-soft);color:var(--warn);font-size:11.5px }
    .logistics-facts { margin-bottom:10px } .logistics-pallet { display:block;font-weight:500 } .logistics-open { margin-top:10px } .logistics-option__warning { margin-top:8px }
    .freight-options { grid-column:1/-1;padding-top:10px;border-top:1px solid var(--line) }
    .check-option { min-height:52px;padding:10px;display:flex;gap:10px;border:1px solid var(--line);border-radius:11px;cursor:pointer }
    .check-option input { width:20px;height:20px;margin:1px 0;accent-color:var(--rose) }
    .check-option span { display:flex;flex-direction:column }
    .check-option strong { font-size:12.5px }
    .check-option small { color:var(--muted);font-size:10.5px }
    .freight-options .field { margin:12px 0 0 }
    .input-prefix { display:flex }
    .input-prefix>span { min-width:42px;display:grid;place-items:center;border:1px solid var(--line-strong);border-right:0;border-radius:var(--r-sm) 0 0 var(--r-sm);background:var(--surface-2);color:var(--muted) }
    .input-prefix .input { border-radius:0 var(--r-sm) var(--r-sm) 0 }
  `, `

    .total-highlight { display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr);gap:8px;margin-bottom:12px }
    .total-highlight>div { min-width:0;padding:13px 12px;display:flex;flex-direction:column;border-radius:13px;background:#241c18;color:#fff }
    .total-highlight>div+div { background:var(--rose-soft);color:var(--ink) }
    .total-highlight span { color:rgb(255 255 255/.58);font-size:9px;font-weight:700;text-transform:uppercase }
    .total-highlight>div+div span,.total-highlight>div+div small { color:var(--muted) }
    .total-highlight strong { overflow:hidden;font-size:clamp(17px,5vw,22px);font-variant-numeric:tabular-nums;text-overflow:ellipsis;white-space:nowrap }
    .total-highlight small { color:rgb(255 255 255/.52);font-size:10px }
    .quote-total__meta { display:flex;align-items:center;gap:7px;min-width:0;white-space:nowrap }
    .quote-profit { color:#63d69c;font-weight:720;font-variant-numeric:tabular-nums }
    .quote-profit--negative { color:#ff8b84 }
    .minimum-check { margin-bottom:12px;padding:11px;display:grid;grid-template-columns:1fr auto;gap:8px 12px;border:1px solid #f0dcbc;border-radius:13px;background:var(--warn-soft) }
    .minimum-check--ok { border-color:#c6e5d5;background:var(--ok-soft) }
    .minimum-check__copy { display:flex;flex-direction:column }
    .minimum-check__copy strong { font-size:12.5px }
    .minimum-check__copy span { color:var(--muted);font-size:10.5px }
    .minimum-check__value { align-self:center;color:var(--warn);font-size:12px;font-weight:760 }
    .minimum-check--ok .minimum-check__value { color:var(--ok);font-size:17px }
    .minimum-check .meter__track { grid-column:1/-1;height:5px }
    .cost-breakdown__head { min-height:44px;padding:9px 12px;display:flex;align-items:center;gap:10px }
    .cost-breakdown__head h3 { font-size:12.5px;font-weight:700 }
    .cost-breakdown__body { padding:4px 12px 12px;border-top:1px solid var(--line);background:var(--surface) }
    .send-card { border-color:color-mix(in srgb,var(--rose) 22%,var(--line)) }
    .send-card__head { padding:16px;display:flex;align-items:center;gap:12px }
    .send-card__icon { width:40px;height:40px;flex:none;display:grid;place-items:center;border-radius:13px;background:var(--warn-soft);color:var(--warn);font-size:18px;font-weight:780 }
    .send-card__icon--ok { background:var(--ok-soft);color:var(--ok) }
    .send-card__head h2 { font-size:15px }
    .send-card__head p { color:var(--muted);font-size:11.5px }
    .send-card__body { padding:0 14px 14px }
    .send-checklist { margin:0 0 14px;padding:4px 0;display:grid;gap:7px;list-style:none }
    .send-checklist li { border:1px solid #f0dcbc;border-radius:11px;background:var(--warn-soft);font-size:12px;color:var(--warn-ink) }
    .send-checklist li > button { display:flex;width:100%;gap:9px;align-items:flex-start;padding:9px 11px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer }
    .send-checklist li > button:hover span { text-decoration:underline }
    .send-checklist b { margin-left:auto;align-self:center;color:var(--warn);font-size:14px;font-weight:700 }
    .send-checklist__ok { display:flex;gap:9px;align-items:flex-start;padding:9px 11px }
    .send-checklist i { display:grid;place-items:center;width:18px;height:18px;flex:none;margin-top:-1px;border-radius:50%;background:var(--warn);color:var(--surface);font-size:11px;font-style:normal;font-weight:800 }
    .send-checklist__ok { border-color:#c6e5d5!important;background:var(--ok-soft)!important;color:var(--ok)!important }
    .send-checklist__ok i { background:var(--ok) }
    @media(max-width:350px) { .total-highlight { grid-template-columns:1fr } }
    .receipt-korting__add { margin:6px 0 2px;padding:6px 2px;border:0;background:transparent;color:var(--rose-dark);font:inherit;font-size:11px;font-weight:680;cursor:pointer;text-align:left }
    .receipt-korting__add:hover { text-decoration:underline }
    .receipt-korting { display:flex;align-items:center;gap:6px;margin:6px 0 2px }
    .receipt-korting .input { min-height:38px;padding:6px 8px;font-size:12px }
    .receipt-korting .num { max-width:86px }
    .receipt-korting__name { flex:1;min-width:0 }
    .receipt-korting__done { display:grid;place-items:center;width:34px;height:38px;flex:none;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--ok);font-size:14px;cursor:pointer }
    .discount-flip2 { display:inline-flex;flex:none;border:1px solid var(--line);border-radius:10px;overflow:hidden }
    .discount-flip2 button { min-width:34px;min-height:38px;border:0;background:var(--surface);color:var(--muted);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer }
    .discount-flip2__on { background:var(--rose-soft)!important;color:var(--rose-dark)!important }
    .status-actions { display:flex;align-items:center;gap:8px }
    .status-actions__spacer { flex:1 }
    .status-actions .btn--primary { min-width:150px }
    .status-actions .delete-draft { min-height:0;padding:6px 2px;color:var(--danger);opacity:.75 }
    .status-actions .delete-draft:hover { opacity:1;text-decoration:underline }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .status-actions { flex-direction:column-reverse;align-items:stretch }
      .status-actions__spacer { display:none }
      .status-actions .delete-draft { margin:4px auto 0 }
    }

    .sales-state { max-width:760px }
    .loading-hero { height:150px;margin-bottom:12px;border-radius:22px }
    .loading-card { height:92px;margin-bottom:10px;border-radius:16px }
    .load-error { padding:24px;text-align:center }
    .load-error__icon { width:48px;height:48px;margin:0 auto 12px;display:grid;place-items:center;border-radius:16px;background:var(--danger-soft);color:var(--danger);font-size:20px;font-weight:760 }
    .load-error h2 { font-size:17px }
    .load-error p { max-width:420px;margin:5px auto 16px;color:var(--muted);font-size:13px }
    .load-error__actions { display:flex;justify-content:center;flex-wrap:wrap;gap:8px }
    .load-error .btn { min-height:48px }

    @media(max-width:520px) {
      .load-error__actions { display:grid;grid-template-columns:1fr }
      .load-error__actions .btn { width:100% }
      .reference-alert .btn,.quote-lock .btn { margin-left:0;width:100% }
      .products-card__head { align-items:flex-start }
      .add-product { min-height:42px;padding-inline:12px }
      .section-heading p { max-width:190px }
      .logistics-option .badge { display:none }
    }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      .quote-hero__top { padding:22px 24px 20px }
      .quote-header-total span { display:block }
      .workflow-nav { max-width:640px;margin-inline:auto }
      .workflow-nav button { flex-direction:row;gap:7px;font-size:11.5px }
      .product-lines,.logistics-grid { padding:14px }
      .order-line { padding:16px }
      .line-quick-controls { grid-template-columns:180px minmax(0,1fr);gap:10px }
      .tier-nudge { align-items:center }

      .line-internal__units .line-internal__unit-profit { grid-column:auto }
    }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      .sales-page { padding-bottom:24px }
      #quote-setup,#order-lines,#quote-logistics,#quote-check,#quote-status { scroll-margin-top:calc(var(--appbar-h) + 28px) }
      .workflow-layout { display:grid;grid-template-columns:minmax(0,1fr) 168px;gap:16px;align-items:start }
      .workflow-content { grid-column:1;grid-row:1;margin-top:0 }
      .workflow-nav { grid-column:2;grid-row:1;top:calc(var(--appbar-h) + 16px);max-width:none;margin:0;grid-template-columns:1fr;gap:3px;padding:6px;border-radius:15px }
      .workflow-nav button { min-height:44px;flex-direction:row;justify-content:flex-start;gap:8px;padding:7px 9px;font-size:12px;text-align:left }
      .workflow-nav__copy small { display:block }
      .quote-hero__customer { overflow:hidden;text-overflow:ellipsis;white-space:nowrap }
      .quote-hero__customer.hero-customer { display:inline-flex;align-items:baseline }
      .quote-hero__customer .hero-customer__name { min-width:0;overflow:hidden;text-overflow:ellipsis }
      .quote-hero__customer .hero-customer__chev { flex:none }
      .order-line__head { grid-template-columns:56px minmax(0,1fr) auto }
      .order-line__photo { width:56px;height:56px }
    }
  `],
})
export class SalesEditor {
  readonly stockGuide = salesStockGuide();
  /** A concept invoice or credit note has no number until it leaves: the header reads "Conceptfactuur". */
  readonly salesNumber = salesNumber;
  readonly unavailableLineCount = salesUnavailableLineCount;
  readonly restoreLine = signal<{ orderId: number; productId: number; description: string; unitsPerStep: number } | null>(null);
  readonly allProductsUnavailable = computed(() => salesAllProductsUnavailable(this.view()));
  lineUnavailable(productId: number): boolean { return salesLineUnavailable(this.view()?.order.lines.find(line => line.productId === productId)); }
  lineRequestedQuantity(productId: number): number | null { return salesLineRequestedQuantity(this.view()?.order.lines.find(line => line.productId === productId)); }
  lineAvailabilityRestoreHint(productId: number): string | null {
    return this.mobileFinanciallyLocked() && this.lineUnavailable(productId) && !this.lineRequestedQuantity(productId)
      ? 'Aantal niet vastgelegd bij splitsen; voeg dit product toe aan een nieuwe order.' : null;
  }
  canToggleLineAvailability(productId: number): boolean {
    const data = this.view();
    return !!data?.order.lines.some(line => line.productId === productId) && this.canEdit()
      && !this.saving() && !this.sending() && !this.invoiceConversionBusy() && !this.lineAvailabilityRestoreHint(productId) && !salesAvailabilityBlockReason(data);
  }
  toggleLineAvailability(productId: number): void {
    if (!this.canToggleLineAvailability(productId)) return;
    const data = this.view()!, line = data.order.lines.find(line => line.productId === productId)!;
    if (salesLineUnavailable(line) && !salesLineRequestedQuantity(line)) {
      if (data.fulfillment?.financialsLocked) return;
      this.restoreLine.set({ orderId: data.order.id, productId,
        description: data.priced.lines.find(line => line.productId === productId)?.description ?? 'Product', unitsPerStep: this.unitsPerStep(productId) });
      return;
    }
    this.changeLineAvailability(productId, !salesLineUnavailable(line));
  }
  confirmRestoreLine(quantity: number): void {
    const restore = this.restoreLine();
    if (!restore || this.view()?.order.id !== restore.orderId || !this.canToggleLineAvailability(restore.productId)
      || !this.lineUnavailable(restore.productId) || this.mobileFinanciallyLocked()
      || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity % restore.unitsPerStep !== 0) return;
    this.changeLineAvailability(restore.productId, false, quantity); this.restoreLine.set(null);
  }
  private changeLineAvailability(productId: number, unavailable: boolean, restoreQuantity?: number): void {
    if (!this.canToggleLineAvailability(productId)) return;
    this.enqueue(order => {
      const line = order.lines.find(item => item.productId === productId);
      if (!line) return null;
      const updated = salesLineWithAvailability(line, unavailable, restoreQuantity);
      if (!updated) return null;
      const next = { ...order, lines: order.lines.map(item => item === line ? updated : item) };
      return { ...next, pallets: salesPalletsWithoutUnavailable(next) };
    });
    this.linePending.update(values => { const next = { ...values }; delete next[productId]; return next; });
  }
  /* ---- website orders: read-only until staff take them, and every write presents this screen's revision ---- */
  readonly isWebOrder = computed(() => isWebOrder(this.view()));
  /** The customer may still change or cancel: nothing is edited, sent or invoiced from here until the order is taken. */
  readonly webOrderOpen = computed(() => customerCanStillChange(this.view()));
  readonly webOrderCancelled = computed(() => cancelledByCustomer(this.view()));
  readonly webOrderNotice = computed(() => webOrderNotice(this.view(), (value) => new DateTimeNlPipe().transform(value), this.dirty()));
  /** Every send of a website order that is still a concept asks the customer to approve this version. */
  readonly sendForApproval = computed(() => webOrderSendsForApproval(this.view()));
  readonly sendCopy = computed(() => webOrderSendCopy(this.view()));
  /** How the fixed-version notes name the document: one word per kind, and a website order is never called an offerte there. */
  readonly documentWord = computed(() => {
    const docType = this.view()?.order.docType ?? 'OFFERTE';
    if (docType === 'FACTUUR') return 'factuur';
    if (docType === 'CREDITNOTA') return 'creditnota';
    return this.isWebOrder() ? 'bestelling' : 'offerte';
  });
  /** Unchanged website order: the invoice is the primary action, sending the secondary one. */
  invoiceFirst(data: SalesOrderView): boolean { return webOrderInvoiceFirst(data); }
  readonly takeSheet = signal(false);
  /** The save the server refused because the customer changed the order: only loading the latest version helps. */
  private readonly conflictMessage = signal<string | null>(null);
  readonly saveConflict = computed(() => !!this.saveError() && this.saveError() === this.conflictMessage());
  /** A website order whose figures are not the ordered or approved ones: no invoice and no advance invoice. */
  invoiceBlockedByOrder(data: SalesOrderView): boolean {
    return customerCanStillChange(data) || (isWebOrder(data) && !webOrderInvoiceable(data));
  }
  /** 'Bestelling annuleren' on a website order in every state; a legacy request keeps its wording until it is sent. */
  cancelLabel(data: SalesOrderView, fallback = 'Offerte annuleren'): string {
    if (isWebOrder(data)) return 'Bestelling annuleren';
    return this.websiteRequest(data.order) && !data.order.sentAt ? 'Aanvraag annuleren' : fallback;
  }
  sendLabel(data: SalesOrderView): string {
    const choice = webOrderSendChoice(data);
    if (choice) return choice.defaultMode === 'invoice' ? 'Factuur versturen' : 'Versturen ter goedkeuring';
    return webOrderSendsForApproval(data) ? 'Versturen ter goedkeuring' : data.order.sentAt ? 'Opnieuw versturen' : 'Versturen';
  }
  /** Under the desk's next step: what the send sheet offers a taken website order. */
  sendHint(data: SalesOrderView): string {
    if (openDeliveryTerm(data.order, data.priced.lines) === 'send') return 'met de ingevulde levertermijn';
    const choice = webOrderSendChoice(data);
    if (!choice) return data.awaitingResend ? 'de klant wacht op de nieuwe versie' : 'klaar voor de klant';
    if (choice.invoiceBlock) return 'factuur kan nog niet';
    return choice.needsAgreement ? 'klant akkoord · of ter goedkeuring' : 'gelijk aan de bestelling';
  }
  /**
   * The server mails a cancellation only when the customer record holds an
   * address, for a website order too (it then picks the ordering login as the
   * recipient). Without one nothing leaves, so the switch and the toast must
   * not promise a mail.
   */
  readonly cancelMailPossible = computed(() => !!this.customerEmail());

  /**
   * The note sent a customer mail and hands back the server's view. With
   * unsaved edits on screen only the order block is taken over: adopting the
   * whole view would drop what staff typed. (The note's buttons are disabled
   * then; this is the safety net for an answer that arrives late.)
   */
  webOrderMailed(updated: SalesOrderView): void {
    const current = this.view();
    if (!current || current.order.id !== updated.order.id) return;
    this.mailVersion.update(n => n + 1);
    if (this.dirty() || this.saving()) { this.view.set({ ...current, webOrder: updated.webOrder }); return; }
    this.adopt(updated);
  }

  /**
   * "Leveradres overnemen" filled the customer record and hands back the
   * server's view. The order itself did not change; with unsaved edits on
   * screen only the notice is taken over (its button is disabled then; this
   * is the safety net for a late answer). The cached customer list is read
   * again: the postal code it now carries drives the freight preview.
   */
  customerAddressTaken(updated: SalesOrderView): void {
    const current = this.view();
    if (!current || current.order.id !== updated.order.id) return;
    if (this.dirty() || this.saving()) this.view.set({ ...current, invoiceCustomer: updated.invoiceCustomer });
    else this.adopt(updated);
    void this.sales.customers().then((customers) => this.customers.set(customers)).catch(() => undefined);
  }

  openTake(): void {
    if (!this.webOrderOpen() || this.busy() || this.documentMutationBusy()) return;
    this.takeSheet.set(true);
  }

  /** 'In verwerking nemen': from here on the order is staff's and the customer is told by mail. */
  async take(): Promise<void> {
    const data = this.view();
    if (!data || !customerCanStillChange(data) || this.busy() || this.documentMutationBusy()) return;
    this.documentMutationBusy.set(true); this.busy.set(true);
    try {
      const taken = await this.sales.takeIntoProcessing(data.order.id, webOrderRevision(data));
      if (this.view()?.order.id !== data.order.id) return;
      this.takeSheet.set(false);
      this.adopt(taken, false);
      this.mailVersion.update(n => n + 1);
      void this.loadHistory(data.order.id);
      void this.work.refresh(true);
      this.ui.toast('In verwerking genomen · de klant krijgt een e-mail');
    } catch (failure: unknown) {
      this.actionFailed(failure, 'In verwerking nemen mislukt', data.order.id);
    } finally { this.documentMutationBusy.set(false); this.busy.set(false); }
  }

  /**
   * Toasts a failed action. When the customer changed or cancelled the
   * website order meanwhile, the server wrote nothing and this copy is stale:
   * the latest version loads by itself. Unsaved edits are never dropped
   * silently; they get the save alert with 'Laatste versie laden' instead.
   *
   * `orderId` is the document the action ran on. This screen is reused when
   * only the id in the address changes, so an answer can arrive after the
   * user moved on: it is then only toasted, and never touches the sheets, the
   * save alert or the view of the document now on screen.
   */
  protected actionFailed(failure: unknown, fallback: string, orderId: number): void {
    const message = messageOf(failure, fallback);
    if (this.view()?.order.id !== orderId || !isWebOrderConflict(failure)) { this.ui.toast(message, 'err'); return; }
    this.sendSheet.set(false); this.cancelSheet.set(false); this.takeSheet.set(false);
    if (this.dirty()) { this.ui.toast(message, 'err'); this.showSaveConflict(message); return; }
    this.ui.toast(WEB_ORDER_RELOADED, 'err');
    this.reloadAfterConflict();
  }

  /** The refused save or action stays on screen with the one way out; on a phone the alert sits far above the fold. */
  private showSaveConflict(message: string): void {
    this.conflictMessage.set(message);
    this.saveError.set(message);
    setTimeout(() => globalThis.document?.querySelector('[data-save-alert]')?.scrollIntoView({ block: 'center' }), 0);
  }

  /** Reloads without asking: the caller knows there is nothing local to lose. */
  reloadAfterConflict(): void {
    const id = this.view()?.order.id;
    if (id != null) void this.reload(id);
  }

  readonly mobileSplitOpen = signal(false);
  readonly mobileSplitBusy = signal(false);
  readonly mobileSplitBlockReason = salesSplitBlockReason;
  readonly mobileFinanciallyLocked = computed(() => !!this.view()?.fulfillment?.financialsLocked);
  readonly mobileCommercialEditable = computed(() => this.canEdit() && !this.mobileFinanciallyLocked() && !this.advanceLocked() && !this.reportLocked());
  readonly mobileCustomerAuthoredMessage = customerMessageIsReadOnly;
  readonly mobileCustomerNote = originalCustomerMessage;

  openMobileSplit(): void {
    if (this.dirty() || this.saving() || this.sending() || this.documentMutationBusy() || this.invoiceConversionBusy()
      || this.mobileSplitBusy() || this.mobileSplitBlockReason(this.view()) || this.view()?.webOrder) return;
    this.mobileSplitOpen.set(true);
  }
  closeMobileSplit(): void {
    if (this.mobileSplitBusy()) return;
    this.mobileSplitOpen.set(false);
    if (!this.dirty()) this.reloadLatestOrder();
  }
  mobileSplitSaved(result: SalesSplitResult): void {
    this.mobileSplitOpen.set(false); this.mobileSplitBusy.set(false);
    if (this.view()?.order.id !== result.current.order.id || this.dirty()) return;
    this.adopt(result.current); this.refreshWorkQueue();
    this.ui.toast(`Order gesplitst · ${salesNumber(result.later.order)} voor de nalevering`);
  }
  mobileFulfillmentChanged(updated: SalesOrderView): void {
    if (this.view()?.order.id !== updated.order.id || this.dirty() || this.saving() || this.mobileSplitBusy()) return;
    this.adopt(updated); this.refreshWorkQueue();
  }

  readonly advanceAgreement = computed(() => advanceAgreementFor(this.view()));
  readonly isPartnerDocument = isPartnerDocument;
  readonly isAdvance = isAdvanceDocument;
  /** A partner advance or a regular voorschotfactuur: no goods, so no shipping step. */
  readonly skipsShipping = skipsShipping;
  readonly isAdvanceInvoice = isAdvanceInvoice;
  readonly advanceSummary = advanceContentsSummary;
  readonly displayedProfit = displayedSalesProfit;
  paymentLabel(order: SalesOrder, fallback?: string): string {
    return this.advanceAgreement() ? 'Volgens het opgeslagen betaalplan' : displayedPaymentTerms(order, fallback);
  }
  readonly receiptOpenRequest = signal(0);
  paymentReceived(fresh: SalesOrderView): void {
    const current = this.view();
    if (current && current.order.id !== fresh.order.id) return;
    if (!current || !this.dirty()) {
      this.adopt(fresh);
    } else {
      // A payment response confirms payment fields, never local commercial edits.
      ++this.previewVersion;
      this.view.set(withPaymentState(current, fresh));
      try {
        const saved = JSON.parse(this.savedOrder()) as SalesOrder;
        this.savedOrder.set(JSON.stringify({ ...saved, status: fresh.order.status, paidAt: fresh.order.paidAt }));
      } catch { /* Keep the existing dirty baseline if it cannot be read. */ }
    }
    void this.loadHistory(fresh.order.id);
  }

  protected readonly sales = inject(SalesApi);
  protected readonly catalog = inject(CatalogApi);
  private readonly stockBatches = inject(StockBatchApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly customerPriceApi = inject(CustomerPriceApi);
  protected readonly router = inject(Router);
  private readonly location = inject(Location);
  protected readonly ui = inject(Ui);
  private readonly work = inject(WorkQueue);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly canCreateInvoice = canCreateInvoiceFromQuote;
  /** The invoice notes that the customer agreed outside the link (a sent quote, an order never approved). */
  readonly notesAgreement = invoiceNotesAgreement;
  readonly invoiceConversionBusy = signal(false);

  protected refreshWorkQueue(): void { void this.work.refresh(true); }

  makeInvoiceFromEditor(data: SalesOrderView): void {
    if (this.invoiceConversionBusy() || this.dirty() || this.saving() || this.sending()) return;
    const agreement = advanceAgreementFor(data);
    if (agreement) {
      void this.router.navigate(['/purchasing', agreement.purchaseOrderId], { queryParams: { section: 'payments' } });
      return;
    }
    if (data.invoicedAsId) {
      void this.router.navigate(['/sales', data.invoicedAsId]);
      return;
    }
    if (!canCreateInvoiceFromQuote(data)) return;
    const confirm = invoiceConfirmOptions(data, escapeHtml, invoiceNotesAgreement(data));
    if ('refused' in confirm) { this.ui.toast(confirm.refused, 'err'); return; }
    this.ui.confirm(confirm, () => { void this.createDraftInvoice(data); });
  }

  /* ---- voorschotfacturen and the slotfactuur of a regular quote (desk and phone) ---- */
  readonly advanceSheetOpen = signal(false);
  /** 'Voorschotfactuur · offerte OF-…' or 'Slotfactuur · offerte OF-…' on those invoices. */
  readonly billingTag = computed(() => billingTag(this.view()));
  readonly billingQuoteId = computed(() => this.view()?.advanceBilling?.quoteId ?? null);
  readonly invoiceActionLabel = invoiceActionLabel;

  openAdvanceSheet(): void {
    const data = this.view();
    if (!data || this.dirty() || this.saving() || this.sending() || this.documentMutationBusy() || advanceInvoiceBlock(data) || this.invoiceBlockedByOrder(data)) return;
    this.advanceSheetOpen.set(true);
  }

  /**
   * A regular voorschotfactuur is the server's: its one amount line, no
   * products, no freight or discount of its own (an update puts the made
   * advance back). To change it, delete the concept and make a new advance.
   */
  readonly advanceLocked = computed(() => isAdvanceBillingInvoice(this.view()));
  /** Made from the partner's meldingen (Veilingverkopen): lines, extras and customer follow them and stay as invoiced. */
  readonly reportLocked = computed(() => isReportBacked(this.view()));
  readonly reportLockNote = REPORT_LOCK_NOTE;
  readonly reportBackedLabel = REPORT_BACKED_LABEL;
  readonly reportBacked = isReportBacked;
  /** Its stock left with the meldingen: no shipment to offer (the server stamps it at issue). */
  readonly shipsViaReports = shipsViaReports;
  /** The way from bruto to this document per product (asked once per report-backed document; null = not on the server). */
  readonly reportBreakdown = reportBreakdownOf(() => this.view());
  /** Where the document's Veilingverkopen links go: its meldingen, never the page's own first filter. */
  readonly reportMeldingLink = computed(() => reportMeldingQuery(this.reportBreakdown()));
  /** The open margin popup of a report-backed line. */
  readonly reportCost = signal<ReportCostRequest | null>(null);
  /** Netto opbrengst of the meldingen behind this document; null while unknown. */
  readonly reportNetFigure = computed(() => reportProceeds(this.reportBreakdown(), this.view()?.settlement?.lines));
  /** "3 meldingen · veiling", or a pointer while the breakdown is unknown. */
  readonly reportMeldingenLine = computed(() => {
    const meldingen = this.reportBreakdown()?.meldingen ?? [];
    if (!meldingen.length) return 'uit veilingverkopen';
    const channels = new Set(meldingen.map((melding) => melding.channel));
    const kind = channels.size > 1 ? 'veiling en direct' : channels.has('DIRECT') ? 'direct' : 'veiling';
    return `${meldingen.length} ${meldingen.length === 1 ? 'melding' : 'meldingen'} · ${kind}`;
  });
  /** Our margin on a line: on a report-backed document the breakdown's value − cost, the same figure its popup highlights. */
  lineMargin(line: PricedLine): number {
    return this.reportLocked() ? reportLineMargin(this.reportBreakdown(), line.productId, line.marginEur) : line.marginEur;
  }
  /**
   * The margin per unit as it reads: the net price per unit and the cost per unit each rounded up to the cent, then
   * their difference, so "€ 17,49 / stuk" next to "kost € 12,06" reads "€ 5,43" (owner, 2026-12-17).
   */
  lineMarginPerUnit(line: PricedLine): number {
    if (!(line.quantity > 0)) return 0;
    if (this.reportLocked()) return this.lineMargin(line) / line.quantity;
    return shownDifference(line.netUnitPrice, this.lineCostPerUnit(line));
  }
  /** The cost under a margin: on a report-backed document the inkoopkost per unit of the breakdown. */
  lineCostPerUnit(line: PricedLine): number {
    return this.reportLocked() ? reportLineCost(this.reportBreakdown(), line.productId, line.quantity, line.landedUnitCost) : line.landedUnitCost;
  }
  /** Opens the margin popup of a report-backed line: what the clicked cell showed (per unit or the whole line). */
  private openReportCost(line: PricedLine, mode: 'unit' | 'line'): void {
    const data = this.view();
    if (!data) return;
    const unit = this.lineUnit(line.productId);
    this.reportCost.set({
      title: line.description, mode, productId: line.productId, quantity: line.quantity,
      unit: { singular: unit.singular, plural: unit.plural, piecesPerDisplay: unit.isDisplay ? unit.piecesPerDisplay : null, pieceOne: unit.piece.one },
      line: { net: line.net, landedUnitCost: line.landedUnitCost, marginEur: this.lineMargin(line) },
      settlementLine: data.settlement?.lines?.find((item) => item.productId === line.productId) ?? null,
      sharePct: data.order.partnerSharePct ?? null,
      partner: partnerShortName(this.customerName()),
    });
  }
  /** The way on from a frozen document: a copy, the container's partner invoices, or the meldingen behind it. */
  copyActionLabel(data: SalesOrderView): string {
    return isReportBacked(data) ? 'Veilingverkopen' : isPartnerDocument(data.order) ? 'Partnerfacturen beheren' : 'Nieuwe kopie';
  }
  readonly advanceLockNote = 'Het bedrag van een voorschotfactuur staat vast; verwijder dit concept en maak een nieuw voorschot vanuit de offerte om het te wijzigen.';

  /** A slotfactuur's 'Voorschotfactuur F-… van …' line and every line of a voorschotfactuur are the server's: never edited or removed here. */
  extraLineLocked(line: SalesExtraLine | null | undefined): boolean {
    const data = this.view();
    if (!line) return false;
    return isAdvanceBillingInvoice(data) || (isFinalBillingInvoice(data) && isDeductionLine(line.description, data?.advanceDeductions));
  }

  private async createDraftInvoice(data: SalesOrderView): Promise<void> {
    if (this.invoiceConversionBusy() || this.dirty() || this.saving() || this.sending()
      || this.view()?.order.id !== data.order.id || !canCreateInvoiceFromQuote(data)) return;
    this.invoiceConversionBusy.set(true);
    try {
      /* The revision of this screen's copy, read inline: the node tests run this method without its imports. */
      const invoice = await this.sales.createInvoiceFrom(data.order.id, data.webOrder?.revision ?? null, invoiceNotesAgreement(data));
      this.refreshWorkQueue();
      this.ui.toast(`${salesNumber(invoice.order)} aangemaakt · niet verstuurd`);
      await this.router.navigate(['/sales', invoice.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Factuur maken mislukt', data.order.id);
    } finally {
      this.invoiceConversionBusy.set(false);
    }
  }

  readonly id = input<string>('');
  readonly validOrderId = computed(() => {
    const value = Number(this.id());
    return Number.isInteger(value) && value > 0;
  });
  /* ---- the discount field hides behind its vertical tab ---- */
  private readonly discountOpens = signal(new Map<number, boolean>());

  discountShown(line: PricedLine): boolean {
    return this.discountOpens().get(line.productId) ?? !!line.manualPercent;
  }

  toggleDiscountOpen(productId: number): void {
    const line = this.view()?.priced.lines.find((item) => item.productId === productId);
    const open = line ? this.discountShown(line) : false;
    this.discountOpens.update((map) => new Map(map).set(productId, !open));
  }

  /* ---- where the landed cost came from, one tap deep ---- */
  /**
   * The cost frozen on the line, with its parts only when a history row of the product kept them
   * for exactly that cost (salesCostBuild): never today's container calculation under it. After
   * shipment (stock batches) the line carries the stock cost instead: the sheet lists the batches
   * the pieces left from (salesStockCostRows), the expected cost apart.
   */
  readonly costSheet = signal<{ request: number; heading: string; title: string; rows: SalesCostRow[]; source: string | null;
    missing: string | null; product: Product | null } | null>(null);
  /** The product's Kostprijshistoriek, stacked on the cost sheet. */
  readonly costHistoryOpen = signal(false);
  /** Each opening of the cost sheet: a late answer fills only the sheet it was asked for, never another line's (same product or not). */
  private costSheetRequests = 0;
  /** The batches a shipped order's pieces left from, per order id while the view lives; a failed load is asked again next time. */
  private readonly stockCostCache = new Map<number, Promise<SalesStockCost | null>>();

  private salesStockCost(orderId: number): Promise<SalesStockCost | null> {
    let load = this.stockCostCache.get(orderId);
    if (!load) {
      load = this.stockBatches.salesStockCost(orderId).catch(() => {
        this.stockCostCache.delete(orderId);
        return null;
      });
      this.stockCostCache.set(orderId, load);
    }
    return load;
  }

  async openCostSheet(line: PricedLine, mode: 'unit' | 'line' = 'unit'): Promise<void> {
    if (this.reportLocked()) { this.openReportCost(line, mode); return; }
    const request = ++this.costSheetRequests;
    this.costHistoryOpen.set(false);
    const orderId = this.view()?.order.id;
    const stockUnitCost = line.stockUnitCost ?? null;
    this.costSheet.set({ request, heading: stockUnitCost != null ? 'Kost bij levering' : 'Gelande kost', title: line.description,
      rows: [], source: null, missing: null, product: null });
    const [product, history, stock] = await Promise.all([
      this.catalog.product(line.productId).catch(() => null),
      /* Null, not []: a failed request says nothing about what the history kept. */
      this.catalog.productCostHistory(line.productId).catch(() => null),
      stockUnitCost != null && orderId != null ? this.salesStockCost(orderId) : Promise.resolve(null),
    ]);
    const order = this.view()?.order;
    const unit = this.lineUnit(line.productId);
    const stockLine = stockUnitCost != null && stock?.shipped
      ? stock.lines.find((item) => item.productId === line.productId) ?? null : null;
    let rows: SalesCostRow[];
    let source: string | null = null;
    let missing: string | null = null;
    if (stockUnitCost != null && stockLine) {
      rows = salesStockCostRows(stockLine, batchFormat(unit), stockUnitCost, line.expectedUnitCost ?? null, this.documentWord());
    } else {
      /* Before shipment, or the batches did not load: the document's own cost and its kept parts. */
      const build = salesCostBuild({ costEur: line.expectedUnitCost ?? line.landedUnitCost, unit, docType: order?.docType, history,
        currentCostEur: product?.landedCostEur, containerSale: order?.sourcePurchaseOrderId != null && !order.partnerPurchaseOrderId });
      rows = [...build.rows];
      /* The margin below reads the stock cost: it stays in the sheet. */
      if (stockUnitCost != null) rows.push({ label: 'Kost bij levering', hint: `per ${unit.singular}`, eur: stockUnitCost });
      source = build.source;
      missing = build.missing;
    }
    const advance = order && isAdvanceDocument(order);
    rows.push({ label: advance ? `Voorschot per ${unit.singular}` : 'Netto verkoop', eur: line.netUnitPrice });
    if (!advance && this.showsMargin()) rows.push({ label: `${this.marginPerUnit(line) < 0 ? 'Verlies' : 'Winst'} per ${unit.singular}`,
      eur: this.marginPerUnit(line), sum: true });
    this.costSheet.update((sheet) => sheet?.request === request
      ? { ...sheet, rows, source, missing, product } : sheet);
  }

  closeCostSheet(): void {
    this.costHistoryOpen.set(false);
    this.costSheet.set(null);
  }

  /* ---- extra line discount, thought in percent or in euros ---- */
  private readonly discountModes = signal(new Map<number, 'PCT' | 'EUR'>());

  discountMode(productId: number): 'PCT' | 'EUR' {
    return this.discountModes().get(productId) ?? 'PCT';
  }

  flipDiscountMode(productId: number): void {
    const next = this.discountMode(productId) === 'EUR' ? 'PCT' : 'EUR';
    this.discountModes.update((map) => new Map(map).set(productId, next));
  }

  temporaryLine(line: PricedLine) {
    return this.stillDelivers() ? this.stockGuide.line(line) : null;
  }

  /** One sentence about when the goods can leave. */
  deliverySummary(data: SalesOrderView): string {
    const lines = data.priced.lines;
    const transit = this.transitDays();
    const transitText = transit
      ? ` Transittijd ± ${transit} ${transit === 1 ? 'werkdag' : 'werkdagen'} naar ${this.orderCountryName()}.`
      : '';
    if (lines.some(line => this.temporaryLine(line))) {
      const shortages = lines.filter(line => !line.unavailable && (this.temporaryLine(line)?.short ?? !line.inStock));
      return (shortages.length ? 'Controleer de beschikbaarheid van ' + shortages.length + ' regel(s).' : 'Voldoende volgens de verkoopvoorraad.')
        + ' Tijdelijke aantallen wijzigen de levering op het document niet.';
    }
    if (lines.every((line) => line.inStock)) {
      return 'Alles op voorraad - kan meteen geleverd worden.' + transitText;
    }
    const weeks = lines.map((line) => line.deliveryWeek).filter((week): week is string => !!week);
    const unknown = lines.filter((line) => !line.inStock && !line.deliveryWeek).length;
    if (unknown) return 'Levertijd nog te bevestigen voor ' + unknown + ' regel(s).' + transitText;
    const latest = weeks.sort().at(-1);
    return (latest ? 'Volledig leverbaar tegen week ' + latest + '.'
      : 'Levertijd nog te bevestigen.') + transitText;
  }

  /** Road days to the delivery country, from the country configuration. */
  readonly transitDays = computed(() => {
    const code = this.view()?.order.countryCode;
    const days = this.countries().find((country) => country.code === code)?.transitDays;
    return days && days > 0 ? days : null;
  });

  lineDiscountEur(line: PricedLine): number {
    return Math.round(line.gross * (line.manualPercent ?? 0)) / 100;
  }

  /** Typed in euros, stored as the percent the pricing engine speaks. */
  setLineDiscountEur(line: PricedLine, amount: number): void {
    if (!(line.gross > 0)) return;
    const pct = Math.max(0, Math.min(100, (amount / line.gross) * 100));
    this.setLine(line.productId, { manualDiscountPct: Math.round(pct * 10000) / 10000 });
  }

  /* ---- partner container: shared by the desk and the phone editor ---- */
  /** The auction settlement of the partner deal starts from here. */
  readonly settlementOpen = signal(false);
  /** The partner container itself: its number for the settlement text, its costing for the cost per piece. */
  readonly partnerContainer = signal<PurchaseOrderView | null>(null);
  /** Our own name for the linked container (alias, else number): the loaded partner container first, else the server's live name. */
  readonly containerLabel = computed(() => salesContainerName(this.view(), this.partnerContainer()?.order));
  /** The PO number beside that name, only when it differs. */
  readonly containerNumber = computed(() => containerNumberHint(this.containerLabel(), salesContainerNumber(this.view(), this.partnerContainer()?.order)));
  readonly containerId = computed(() => linkedPurchaseOrderId(this.view()?.order));
  readonly containerPhrase = containerPhrase;
  /** The settlement's reference: our container name, as the partner's auction statement should read it. */
  readonly partnerReference = computed(() => this.partnerContainer() ? this.containerLabel() : null);
  /** Inspection and other costs the container keeps apart from the piece price, per piece, for the settlement preview. */
  readonly separateUnitEur = computed(() => this.partnerContainer()?.reconciliation ? 0 : separateCostPerPiece(this.partnerContainer()?.costing.totals));

  private readonly partnerContainerLoader = effect(() => {
    const id = this.view()?.order.partnerPurchaseOrderId ?? null;
    this.partnerContainer.set(null);
    if (id == null) return;
    this.sourcing.purchaseOrder(id)
      .then((view) => this.partnerContainer.set(view))
      .catch(() => this.partnerContainer.set(null));
  });

  /**
   * The products of this document as they appear on the partner's auction
   * statement. The cost per piece is what this container cost us landed;
   * only without the container does the product card's landed cost step in.
   */
  auctionLines(data: SalesOrderView): AuctionSheetLine[] {
    const reconciliation = this.partnerContainer()?.reconciliation;
    if (reconciliation) return reconciliation.lines.filter((line) => line.productId != null && line.unitCostQuantity > 0).map((line) => ({
      productId: line.productId!, name: line.productName, quantity: line.unitCostQuantity,
      landedUnitEur: line.forecastExternalEur / line.unitCostQuantity,
    }));
    const containerCost = new Map((this.partnerContainer()?.costing.lines ?? []).map((line) => [line.productId, line.landedUnitEur] as const));
    return data.priced.lines.map((line) => ({
      productId: line.productId, name: line.description, quantity: line.quantity,
      landedUnitEur: containerCost.get(line.productId) ?? line.landedUnitCost ?? 0,
    }));
  }

  /** What we still recover of the landed cost: whatever the partner did not pay up front. */
  settlementCostShare(data: SalesOrderView): number {
    const customer = this.customers().find((row) => row.id === data.order.customerId);
    return Math.min(100, Math.max(0, 100 - (customer?.partnerCostPct ?? 100)));
  }
  readonly isSettlement = isSettlementInvoice;
  readonly partnerLinkOpen = signal(false);
  readonly channels = channelChoices([]);
  readonly channelCode = channelCode;
  channelHint(code: string | null | undefined): string {
    return SALES_CHANNELS.find((channel) => channel.code === channelCode(code))?.hint ?? 'Eigen kanaal';
  }
  applyPartner(view: SalesOrderView): void {
    this.adopt(view);
    void this.loadHistory(view.order.id);
  }

  unlinkPartner(data: SalesOrderView): void {
    this.ui.confirm({
      title: 'Ontkoppelen van de partnercontainer',
      message: `${salesNumber(data.order)} telt daarna weer als een gewoon document; de container staat dan op ons eigen geld.`,
      confirmLabel: 'Ontkoppelen', danger: true,
    }, async () => {
      try {
        this.applyPartner(await this.sales.setPartnerDeal(data.order.id, { purchaseOrderId: null, sharePct: null, reference: null }));
        this.ui.toast('Losgekoppeld van de partnercontainer');
      } catch (failure: unknown) {
        this.ui.toast(messageOf(failure, 'Ontkoppelen mislukt'), 'err');
      }
    });
  }

  /** What the partner paid us for the goods and the extra lines: the basis the auction profit is measured against. */
  costBasis(data: SalesOrderView): number {
    return (data.priced.totals.goodsTotal ?? 0) + (data.priced.totals.extraLinesTotal ?? 0);
  }


  readonly workflowSections = [
    { id: 'quote-setup', label: 'Klant' },
    { id: 'order-lines', label: 'Producten' },
    { id: 'quote-logistics', label: 'Levering' },
    { id: 'quote-check', label: 'Controle' },
    { id: 'quote-status', label: 'Status' },
  ] as const;
  readonly activeSection = signal<(typeof this.workflowSections)[number]['id']>('quote-setup');

  /**
   * The rail is more than navigation: every stop tells the operator whether
   * that part of the quote is already usable. These checks only explain the
   * existing server-backed data; sending still uses the full preflight below.
   */
  workflowComplete(id: (typeof this.workflowSections)[number]['id']): boolean {
    const data = this.view();
    if (!data) return false;
    if (id === 'quote-setup') {
      return !!this.customers().find((customer) => customer.id === data.order.customerId)
        && !!data.order.countryCode;
    }
    if (id === 'order-lines') {
      if (isAdvanceInvoice(data)) {
        const lines = advanceContentsFor(data)?.lines ?? [];
        return lines.length > 0 && lines.every(line => line.quantity > 0);
      }
      if (this.isServiceDoc()) return this.serviceLines(data) > 0;
      const active = data.priced.lines.filter(line => !this.lineUnavailable(line.productId));
      return active.length > 0 && active.every((line) => line.quantity > 0 && line.unitPrice > 0);
    }
    if (id === 'quote-logistics') {
      if (isAdvanceInvoice(data)) return advancePlanningHint(data) !== 'Nog te bevestigen';
      return !data.priced.validation.freightPricingIssue && !this.layoutAttention(data);
    }
    if (id === 'quote-check') {
      /* An invoice or a credit note is issued, not sent: the quote's send checklist does not apply. */
      return (data.order.docType ?? 'OFFERTE') !== 'OFFERTE'
        ? this.workflowComplete('quote-setup') && this.workflowComplete('order-lines')
        : this.sendIssues().length === 0;
    }
    return data.order.status !== 'CONCEPT' || (!this.isInvoiceDoc() && this.sendIssues().length === 0);
  }

  workflowAttention(id: (typeof this.workflowSections)[number]['id']): boolean {
    return !!this.view() && !this.workflowComplete(id);
  }

  workflowMark(id: (typeof this.workflowSections)[number]['id'], number: number): string {
    if (this.workflowComplete(id)) return '✓';
    if (this.workflowAttention(id)) return '!';
    return `${number}`;
  }

  workflowHint(id: (typeof this.workflowSections)[number]['id']): string {
    const data = this.view();
    if (!data) return 'Laden…';
    if (id === 'quote-setup') {
      const customer = this.customers().find((item) => item.id === data.order.customerId);
      return customer ? customer.company : 'Klant kiezen';
    }
    if (id === 'order-lines') {
      if (isAdvanceInvoice(data)) return advanceContentsSummary(data).productLines;
      if (this.isServiceDoc()) { const own = this.serviceLines(data); return own ? `${own} ${own === 1 ? 'regel' : 'regels'}` : 'Regel toevoegen'; }
      if (!data.priced.lines.length) return 'Product toevoegen';
      if (this.allProductsUnavailable()) return 'Alles tijdelijk niet beschikbaar';
      const excluded = data.order.lines.filter(salesLineUnavailable).length;
      if (excluded) return `${data.order.lines.length - excluded} actief · ${excluded} niet beschikbaar`;
      return `${data.priced.lines.length} ${data.priced.lines.length === 1 ? 'regel' : 'regels'}`;
    }
    if (id === 'quote-logistics') {
      if (data.order.docType === 'CREDITNOTA') return 'Geen levering · creditnota';
      if (isAdvanceInvoice(data)) return advancePlanningHint(data);
      if (data.priced.validation.freightPricingIssue) return 'Vracht nakijken';
      if (this.layoutAttention(data)) return 'Indeling nakijken';
      return data.order.freight === 'TE_BEPALEN' ? 'Vracht later' : 'Volledig';
    }
    if (id === 'quote-check') {
      const open = (data.order.docType ?? 'OFFERTE') !== 'OFFERTE'
        ? Number(!this.workflowComplete('quote-setup')) + Number(!this.workflowComplete('order-lines'))
        : this.sendIssues().length;
      if (open) return `${open} open ${open === 1 ? 'punt' : 'punten'}`;
      return euro(data.priced.totals.total);
    }
    return this.label(data.order.status);
  }

  /* ---- the phone walks the order as a stepper, ending on the overview ---- */
  readonly desktop = inject(DesktopViewport);
  private readonly canvas = inject(DuoCanvas);
  readonly closedDuo = this.canvas.closed;
  readonly closedQuote = computed(() => this.closedDuo() && !this.desktop.active() && !this.isClaimDoc()
    && !document.documentElement.hasAttribute('data-host'));
  // A browser with side chrome may report a smaller canvas than the installed app.
  private readonly wideTouch = window.matchMedia('(hover: none) and (min-width: 680px) and (max-width: 960px) and (min-height: 460px) and (orientation: landscape)');
  private readonly wideBrowser = signal(this.wideTouch.matches);
  readonly landscapeEditor = computed(() => !document.documentElement.hasAttribute('data-host')
    && (this.canvas.pose() === 'side' || this.wideBrowser()));
  readonly hybrid = this.canvas.hybrid;
  // Keep the selected section mounted through a fold. Only the closed Duo
  // needs continuous scrolling through the steps on the phone.
  readonly continuousForm = computed(() => this.desktop.active() || this.closedDuo());
  readonly phoneStep = signal(0);
  readonly phoneStepLabels = ['Gegevens', 'Producten', 'Levering', 'Controle'] as const;
  /** The phone's steps (indexes into phoneStepLabels): a document from Veilingverkopen has no Levering. */
  readonly phoneSteps = computed<readonly number[]>(() => (this.noDelivery() ? [0, 1, 3] : [0, 1, 2, 3]));
  /** Where phoneStep stands in that list (0 when it is not in it). */
  readonly phoneStepAt = computed(() => Math.max(0, this.phoneSteps().indexOf(this.phoneStep())));
  /** The rail's stops: Levering only on a document that delivers. */
  readonly workflowNav = computed(() => this.workflowSections.filter((item) => item.id !== 'quote-logistics' || !this.noDelivery()));

  readonly showDocumentSave = computed(() => this.canEdit() && this.documentDirty() && !this.transportSaving());

  showHeaderSend(data: SalesOrderView): boolean {
    return !this.isClaimDoc() && ['CONCEPT', 'VERZONDEN', 'BEKEKEN'].includes(data.order.status);
  }

  /** Hybrid keeps the phone stepper, including its final preflight action.
   * Move the header controls beside the form without repeating that action. */
  readonly hybridActions = computed<ContextMenuItem[]>(() => {
    const data = this.view();
    if (!data) return [];
    const items: ContextMenuItem[] = [{ id: 'back', label: 'Terug', iconName: 'chevron-left' }];
    const primary = this.hostPage()?.primary;
    if (primary?.id === 'save') {
      items.push({ id: 'save', label: this.saving() ? 'Opslaan…' : 'Opslaan', iconName: 'check', disabled: primary.disabled });
    }
    items.push({ id: 'openPdfSheet', label: 'PDF', iconName: 'pdf' });
    const finalAction = this.phoneStepAt() === this.phoneSteps().length - 1 ? primary?.id : null;
    if (this.webOrderOpen()) {
      if (finalAction !== 'openTake') items.push({ id: 'openTake', label: 'In verwerking nemen', iconName: 'inbox', disabled: this.busy() || this.documentMutationBusy() });
    } else if (this.canReopen(data)) {
      items.push({ id: 'reopen', label: 'Heropenen', iconName: 'restore', disabled: this.busy() || this.dirty() || this.documentMutationBusy() });
    } else if (this.showHeaderSend(data) && finalAction !== 'openSend') {
      items.push({ id: 'openSend', label: this.sendLabel(data), iconName: 'send', disabled: this.sending() });
    }
    if (this.canCancel()) items.push({
      id: 'openCancel', label: this.cancelLabel(data), iconName: 'close', danger: true, disabled: this.busy(),
    });
    return items;
  });

  pickHybridAction(item: ContextMenuItem, header: PageHeader): void {
    if (!this.hybridActions().some(action => action.id === item.id && !action.disabled)) return;
    if (item.id === 'back') return header.back();
    this.hostAction(item);
  }

  /**
   * The native host's chrome: Opslaan while something is unsaved, else the dock's step primary (the same chain as
   * the phone dock, whose buttons the host hides), PDF, Annuleren in the menu; a dirty editor guards the back swipe.
   */
  readonly hostPage = computed<HostPageInput | null>(() => {
    const data = this.view();
    if (!data) return null;
    const dirty = this.dirty();
    let primary: HostAction | null = null;
    if (this.showDocumentSave()) {
      primary = { id: 'save', label: 'Opslaan', symbol: 'checkmark', disabled: this.saving() || this.saveConflict() };
    } else if (this.webOrderOpen()) {
      primary = { id: 'openTake', label: 'In verwerking nemen', disabled: this.busy() || this.documentMutationBusy() };
    } else if (this.webOrderCancelled()) {
      primary = { id: 'pdfView', label: 'PDF bekijken', icon: 'pdf' };
    } else if (!dirty && this.pendingRevision()) {
      primary = { id: 'focusPendingRevision', label: 'Wijziging beoordelen' };
    } else if (!dirty && data.order.status === 'GEACCEPTEERD' && this.invoiceBlockedByOrder(data)) {
      primary = { id: 'duplicate', label: 'Nieuwe kopie', icon: 'copy', disabled: this.busy() };
    } else if (!dirty && !this.isClaimDoc() && data.order.status === 'GEACCEPTEERD') {
      primary = { id: 'makeInvoice', label: this.advanceAgreement() ? 'Voorschotten beheren' : data.invoicedAsId ? 'Naar factuur' : invoiceActionLabel(data, 'Factuur maken'),
        symbol: 'doc.badge.plus', disabled: this.invoiceConversionBusy() || this.saving() };
    } else if (!dirty && !this.isInvoiceDoc() && this.canReopen(data)) {
      primary = { id: 'reopen', label: 'Heropenen', disabled: this.busy() || this.documentMutationBusy() };
    } else if (!dirty && this.invoiceFirst(data)) {
      primary = { id: 'makeInvoice', label: 'Factuur maken', disabled: this.invoiceConversionBusy() || this.saving() || this.sending() };
    } else if (!dirty && !this.isClaimDoc() && !this.sendIssues().length) {
      primary = { id: 'openSend', label: this.sendChoice() ? this.sendLabel(data) : this.sendForApproval() ? 'Versturen ter goedkeuring' : 'Versturen', disabled: this.sending() };
    } else if (!dirty && !this.isClaimDoc() && this.sendIssues().length) {
      const count = this.sendIssues().length;
      primary = { id: 'fixIssue', label: `${count} open ${count === 1 ? 'punt' : 'punten'}` };
    } else if (!dirty && this.isCreditNoteDoc() && data.order.status === 'CONCEPT') {
      primary = { id: 'issueCreditNote', label: 'Uitreiken', disabled: this.busy() || this.documentMutationBusy() };
    } else if (!dirty && this.isClaimDoc()) {
      primary = { id: 'pdfView', label: 'PDF bekijken', icon: 'pdf' };
    }
    const menu: HostMenuItem[] = [];
    if (this.canCancel()) menu.push({ id: 'openCancel', label: this.cancelLabel(data, 'Annuleren'), icon: 'close', destructive: true, disabled: this.busy() });
    return {
      subtitle: dirty ? 'Niet opgeslagen' : this.customerName(),
      primary, actions: [{ id: 'openPdfSheet', label: 'PDF', icon: 'pdf' }], menu, guardsBack: dirty,
    };
  });

  hostAction(event: Pick<HostActionEvent, 'id'>): void {
    const data = this.view();
    switch (event.id) {
      case 'save': void this.save(); break;
      case 'openTake': this.openTake(); break;
      case 'pdfView': case 'openPdfSheet': this.openPdfSheet(); break;
      case 'focusPendingRevision': this.focusPendingRevision(); break;
      case 'duplicate': void this.duplicate(); break;
      case 'makeInvoice': if (data) this.makeInvoiceFromEditor(data); break;
      case 'reopen': this.reopen(); break;
      case 'openSend': this.openSend(); break;
      case 'fixIssue': { const issue = this.sendIssues()[0]; if (issue) this.fixIssue(issue); break; }
      case 'issueCreditNote': this.issueCreditNote(true); break;
      case 'openCancel': this.openCancel(); break;
    }
  }

  stepOfId(id: (typeof this.workflowSections)[number]['id']): number {
    return this.stepOf(id);
  }

  private stepOf(id: (typeof this.workflowSections)[number]['id']): number {
    return id === 'quote-setup' ? 0 : id === 'order-lines' ? 1
      : id === 'quote-logistics' && !this.noDelivery() ? 2 : 3;
  }

  nextPhoneStep(): void {
    const steps = this.phoneSteps();
    const next = steps[this.phoneStepAt() + 1];
    if (next != null) this.goToStep(this.workflowSections[next].id);
  }

  previousPhoneStep(): void {
    const previous = this.phoneSteps()[this.phoneStepAt() - 1];
    if (previous != null) this.goToStep(this.workflowSections[previous].id);
  }

  goToStep(id: (typeof this.workflowSections)[number]['id']): void {
    // The full first step starts with the advance/split cards. Validation
    // links can still target the customer form directly via scrollToSection.
    if (this.closedDuo() && id === 'quote-setup') {
      this.phoneStep.set(0);
      window.scrollTo({ top: 0, behavior: 'instant' });
      this.scheduleSectionUpdate();
      return;
    }
    this.scrollToSection(id);
  }

  focusPendingRevision(): void {
    this.phoneStep.set(0);
    requestAnimationFrame(() => {
      document.getElementById('quote-revision')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  readonly paymentTermsList = STANDARD_PAYMENT_TERMS;
  /** True while terms outside the standard list are being typed. */
  readonly customPaymentTerms = signal(false);

  paymentChoice(): string {
    if (this.customPaymentTerms()) return '__other__';
    const terms = this.view()?.order.paymentTerms ?? '';
    if (!terms) return '';
    return (this.paymentTermsList as readonly string[]).includes(terms) ? terms : '__other__';
  }

  pickPaymentTerms(choice: string): void {
    if (choice === '__other__') {
      this.customPaymentTerms.set(true);
      return;
    }
    this.customPaymentTerms.set(false);
    this.patch({ paymentTerms: choice || null });
  }

  readonly incoterms = ['EXW', 'FOB', 'CIF', 'DAP', 'DDP'];

  readonly view = signal<SalesOrderView | null>(null);
  protected readonly mailVersion = signal(0);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly referenceError = signal('');
  readonly saveError = signal<string | null>(null);
  readonly previewError = signal<string | null>(null);
  /** A typed quantity waits for its figures: the amounts on screen still belong to the previous number. */
  readonly figuresWaiting = signal(false);
  readonly customers = signal<Customer[]>([]);
  readonly carriers = signal<Carrier[]>([]);

  readonly isInvoiceDoc = computed(() => (this.view()?.order.docType ?? 'OFFERTE') === 'FACTUUR');

  /* ---- credit notes: the document that reduces an invoice --------------- */
  readonly isCreditNoteDoc = computed(() => isCreditNote(this.view()?.order));
  /** A credit note corrects an invoice; it tells no margin or profit story anywhere. Quotes and invoices keep theirs. */
  readonly showsMargin = computed(() => !this.isCreditNoteDoc());
  /** An invoice or a credit note: the money UI applies to both. */
  readonly isClaimDoc = computed(() => this.isInvoiceDoc() || this.isCreditNoteDoc());
  readonly canCreateCreditNote = computed(() => canCreateCreditNote(this.view()));
  readonly creditSheetOpen = signal(false);
  readonly offsetOpen = signal(false);
  readonly offsetTarget = signal<number | null>(null);
  /** The credited invoice (its open amount drives 'Verrekenen met F-…') and the proposal (per-line caps of a concept). */
  readonly creditOriginal = signal<SalesOrderView | null>(null);
  readonly creditProposal = signal<CreditNoteProposal | null>(null);
  private creditContextVersion = 0;
  readonly creditOriginalOpenEur = computed(() => Math.max(0, this.creditOriginal()?.paymentSummary?.remainingEur ?? 0));
  readonly creditSettlement = computed(() => creditNoteSettlement(this.view()?.paymentSummary, this.view()?.order.status));
  /** Cancelled, rejected or expired: the tegoed lapsed and counts nowhere. */
  readonly creditDead = computed(() => isDeadCreditNote(this.view()?.order));
  readonly creditStep = computed(() => { const data = this.view(); return data && this.isCreditNoteDoc() ? creditNoteNextStep(data, this.creditOriginalOpenEur()) : null; });
  /** Prices typed above a concept credit note's cap, by product: the model keeps the cap, the field says so until it is left. */
  readonly creditPriceOver = signal<Record<number, number>>({});
  creditPriceHint(productId: number): string | null {
    const typed = this.creditPriceOver()[productId];
    const cap = typed === undefined ? null : this.creditLineCap(productId);
    return cap ? `Hoogstens ${euro(cap.priceMax)} per stuk, de gefactureerde prijs · gerekend met ${euro(cap.priceMax)}` : null;
  }
  /** Leaving the field writes the price that counts back into it, so field and amount agree. */
  creditPriceBlur(productId: number, event: FocusEvent): void {
    this.priceFocus.set(null);
    this.typedPrice.set(null);
    if (this.creditPriceOver()[productId] === undefined) return;
    const cap = this.creditLineCap(productId);
    const input = event.target as HTMLInputElement | null;
    if (cap && input) input.value = hasSubCents(cap.priceMax) ? centUp(cap.priceMax).toFixed(2) : String(cap.priceMax);
    this.creditPriceOver.update((map) => { const next = { ...map }; delete next[productId]; return next; });
  }
  readonly creditReason = computed(() => creditReasonLabel(this.view()?.order.creditReason));
  readonly canCancelCreditNote = computed(() => {
    const data = this.view();
    return !!data && this.isCreditNoteDoc() && ['UITGEREIKT', 'VERZONDEN', 'BEKEKEN'].includes(data.order.status)
      && !data.order.archivedAt && !data.order.goodsReturnedAt && !(data.paymentSummary?.payments?.length) && !this.documentMutationBusy();
  });
  /** Only a standard credit note with product lines on a shipped invoice takes goods back, once. */
  readonly canReturnGoods = computed(() => {
    const data = this.view();
    if (!data || !this.isCreditNoteDoc() || (data.order.purpose ?? 'STANDARD') !== 'STANDARD') return false;
    return ['UITGEREIKT', 'VERZONDEN', 'BEKEKEN', 'BETAALD'].includes(data.order.status) && data.priced.lines.some((line) => line.quantity > 0)
      && !data.order.goodsReturnedAt && !!this.creditOriginal()?.order.goodsShippedAt && !isReportBacked(this.creditOriginal());
  });
  readonly returnSheet = signal<{ rows: { name: string; photoUrl: string | null; qty: number; unitLabel: string; before: number | null; after: number | null }[]; pieces: number; number: string } | null>(null);
  /** Every adopted view refetches its context: the open amount changes with each offset or receipt. */
  protected loadCreditContext(view: SalesOrderView): void {
    const version = ++this.creditContextVersion;
    const originalId = isCreditNote(view.order) ? (view.order.creditedInvoiceId ?? view.creditedInvoiceId ?? null) : null;
    if (originalId == null) { this.creditOriginal.set(null); this.creditProposal.set(null); return; }
    void this.sales.order(originalId).then((original) => { if (version === this.creditContextVersion) this.creditOriginal.set(original); }).catch(() => undefined);
    if (view.order.status === 'CONCEPT') {
      void this.sales.creditNoteProposal(originalId).then((proposal) => { if (version === this.creditContextVersion) this.creditProposal.set(proposal); }).catch(() => undefined);
    } else this.creditProposal.set(null);
  }
  /** A concept credit note: how many pieces of this product may still be credited, and the price ceiling. */
  creditLineCap(productId: number): { invoiced: number; max: number; priceMax: number } | null {
    if (!this.isCreditNoteDoc()) return null;
    const line = this.creditProposal()?.lines.find((item) => item.productId === productId);
    if (!line) return null;
    let saved = 0;
    try { saved = (JSON.parse(this.savedOrder()) as SalesOrder).lines.find((item) => item.productId === productId)?.quantity ?? 0; } catch { saved = 0; }
    return { invoiced: line.invoicedQuantity, max: Math.max(0, line.invoicedQuantity - line.alreadyCreditedQuantity + saved), priceMax: line.netUnitPriceEur };
  }
  creditLineHint(productId: number, quantity: number): string | null {
    const cap = this.creditLineCap(productId);
    return cap ? `van ${cap.invoiced.toLocaleString('nl-BE')} gefactureerd · nog ${Math.max(0, cap.max - quantity).toLocaleString('nl-BE')} te crediteren` : null;
  }
  openCreditSheet(): void { if (this.canCreateCreditNote() && !this.dirty() && !this.saving()) this.creditSheetOpen.set(true); }
  /** The sheet navigates to the new credit note; the invoice on screen refreshes its 'Creditnota in concept' link meanwhile. */
  creditCreated(_view: SalesOrderView): void {
    this.creditSheetOpen.set(false);
    const id = this.view()?.order.id;
    if (!id || this.dirty()) return;
    void this.sales.order(id).then((fresh) => { if (this.view()?.order.id === id && !this.dirty()) this.adopt(fresh); }).catch(() => undefined);
  }
  openOffset(target: number | null): void {
    if (!this.isCreditNoteDoc() || this.dirty() || this.saving() || this.documentMutationBusy()) return;
    this.offsetTarget.set(target); this.offsetOpen.set(true);
  }
  offsetApplied(fresh: SalesOrderView): void {
    this.offsetOpen.set(false);
    if (this.view()?.order.id !== fresh.order.id) return;
    this.adopt(fresh); void this.loadHistory(fresh.order.id); this.refreshWorkQueue();
  }
  /** 'Uitreiken': the concept credit note is fixed; no mail goes out. */
  issueCreditNote(thenView = false): void {
    const data = this.view();
    if (!data || !this.isCreditNoteDoc() || data.order.status !== 'CONCEPT' || this.dirty() || this.saving() || this.busy() || this.documentMutationBusy()) return;
    this.ui.confirm({ title: 'Creditnota uitreiken', message: `<b>${escapeHtml(salesNumber(data.order))}</b> wordt vastgezet. Er gaat geen e-mail uit.`, confirmLabel: 'Uitreiken' },
      () => { void this.confirmIssueCreditNote(data.order.id, thenView); });
  }
  private async confirmIssueCreditNote(orderId: number, thenView: boolean): Promise<void> {
    if (this.view()?.order.id !== orderId || this.dirty() || this.documentMutationBusy()) return;
    this.documentMutationBusy.set(true); this.busy.set(true);
    try {
      const fresh = await this.sales.issueInvoice(orderId);
      if (this.view()?.order.id !== orderId) return;
      this.adopt(fresh); void this.loadHistory(orderId); this.refreshWorkQueue();
      this.ui.toast('Creditnota uitgereikt');
      if (thenView) await this.router.navigate(['/sales', orderId]);
    } catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Creditnota uitreiken mislukt'), 'err'); }
    finally { this.documentMutationBusy.set(false); this.busy.set(false); }
  }
  /** Cancelling keeps the number reserved and lets the invoice count in full again. */
  cancelCreditNote(): void {
    const data = this.view();
    if (!data || !this.canCancelCreditNote() || this.busy()) return;
    this.ui.confirm({ title: 'Creditnota annuleren', message: `<b>${escapeHtml(salesNumber(data.order))}</b> vervalt; het nummer blijft gereserveerd. De factuur telt weer volledig.`, confirmLabel: 'Creditnota annuleren', danger: true },
      async () => {
        if (this.view()?.order.id !== data.order.id || this.busy()) return;
        this.busy.set(true); this.documentMutationBusy.set(true);
        try { this.adopt(await this.sales.cancelQuote(data.order.id, '', false)); void this.loadHistory(data.order.id); this.refreshWorkQueue(); this.ui.toast('Creditnota geannuleerd'); }
        catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Annuleren mislukt'), 'err'); }
        finally { this.busy.set(false); this.documentMutationBusy.set(false); }
      });
  }
  /** Taking goods back is deliberate: first every product with its stock before and after. */
  async openReturnSheet(data: SalesOrderView): Promise<void> {
    if (!this.canReturnGoods() || this.documentMutationBusy()) return;
    let stockById = new Map<number, number>();
    try {
      const products = await this.catalog.products();
      stockById = new Map(products.filter((product) => product.id !== null).map((product) => [product.id!, product.stockQuantity ?? 0]));
    } catch { /* best effort; the rows then read "onbekend" */ }
    const rows = data.priced.lines.filter((line) => line.quantity > 0).map((line) => {
      const before = stockById.has(line.productId) ? stockById.get(line.productId)! : null;
      return { name: line.description, photoUrl: line.photoUrl, qty: line.quantity, unitLabel: this.lineUnit(line.productId).plural, before, after: before === null ? null : before + line.quantity };
    });
    this.returnSheet.set({ rows, pieces: data.priced.totals.pieces, number: salesNumber(data.order) });
  }
  async confirmReturnGoods(): Promise<void> {
    const data = this.view();
    if (!data || !this.returnSheet() || this.documentMutationBusy()) return;
    this.documentMutationBusy.set(true);
    try {
      const fresh = await this.sales.returnGoods(data.order.id);
      if (this.view()?.order.id !== data.order.id) return;
      this.adopt(fresh); void this.loadHistory(data.order.id); this.returnSheet.set(null);
      this.ui.toast('Goederen terug in voorraad geboekt');
    } catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Retour boeken mislukt'), 'err'); }
    finally { this.documentMutationBusy.set(false); }
  }
  /** "Verkoopofferte", "Voorschotfactuur", "Slotfactuur": what this document is. */
  readonly documentKind = computed(() => {
    if (this.advanceAgreement()) return 'Offerte met betaalplan';
    const order = this.view()?.order;
    if (!order) return 'Verkoopofferte';
    const billing = billingKind(this.view());
    if (billing) return billing;
    const kind = salesDocumentKind(order, this.view()?.settlement?.finalSettlement);
    return kind === 'Offerte' ? 'Verkoopofferte' : kind === 'Verkoopfactuur' ? 'Factuur' : kind;
  });

  /* --- the order discount at check time, in percent or euro --- */
  readonly orderDiscountOpen = signal(false);
  readonly orderDiscountShown = signal<'PCT' | 'EUR'>('PCT');

  setOrderDiscountPct(raw: unknown): void {
    const value = raw === null || raw === '' ? null : Math.min(100, Math.max(0, Number(raw) || 0));
    this.patch({ extraDiscountPct: value });
  }

  /** The euro face of the same discount; a typed amount converts to percent. */
  orderDiscountEur(data: SalesOrderView): number | null {
    return data.priced.totals.extraDiscountAmount || null;
  }

  setOrderDiscountEur(raw: unknown): void {
    const data = this.view();
    if (!data) return;
    const amount = raw === null || raw === '' ? null : Math.max(0, Number(raw) || 0);
    if (amount === null) { this.patch({ extraDiscountPct: null }); return; }
    const base = data.priced.totals.subtotal - data.priced.totals.orderDiscountAmount;
    if (base <= 0) return;
    this.patch({ extraDiscountPct: Math.min(100, +(amount / base * 100).toFixed(4)) });
  }

  /**
   * A complaint you can tap: every open point walks straight to the place
   * where it is solved, instead of leaving the reader to guess.
   */
  fixIssue(issue: string): void {
    const text = issue.toLowerCase();
    /* "kar" as a word ("Een kar weegt…", "karren", "karindeling"), never the "kar" in "karton". */
    if (text.includes('vracht') || text.includes('pallet') || text.includes('omdo')
        || text.includes('transport') || /\bkar(ren|indeling)?\b/.test(text)) {
      /* A document from Veilingverkopen ships nothing: its Controle is the place, never the transport sheet. */
      if (this.noDelivery()) { this.scrollToSection('quote-check'); return; }
      this.palletSheet.set(true);
      return;
    }
    if (text.includes('klant') || text.includes('e-mail') || text.includes('land')) {
      this.scrollToSection('quote-setup');
      return;
    }
    if (text.includes('product') || text.includes('minimum') || text.includes('regel')) {
      this.scrollToSection('order-lines');
      return;
    }
    this.scrollToSection('quote-setup');
  }

  readonly orderCountryName = computed(() => {
    const code = this.view()?.order.countryCode;
    return this.countries().find((country) => country.code === code)?.name ?? code ?? null;
  });

  /** Postcode of the order's customer; the staffel resolves its zone with it. */
  readonly customerPostcode = computed(() => {
    const id = this.view()?.order.customerId;
    return this.customers().find((customer) => customer.id === id)?.postalCode ?? null;
  });
  readonly countries = signal<Country[]>([]);
  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly families = signal<ProductFamily[]>([]);
  readonly revisions = signal<QuoteRevision[]>([]);
  readonly customerPortalLink = signal<CustomerPortalLink | null>(null);

  readonly picking = signal(false);
  readonly sendSheet = signal(false);
  readonly cancelSheet = signal(false);
  readonly cancelMessage = signal('');
  readonly cancelNotify = signal(true);
  /** An open quote can be withdrawn; invoices and closed quotes cannot. */
  readonly canCancel = computed(() => {
    const data = this.view();
    if (!data || this.isInvoiceDoc() || this.isCreditNoteDoc()) return false;
    return ['CONCEPT', 'VERZONDEN', 'BEKEKEN', 'WIJZIGING_GEVRAAGD'].includes(data.order.status);
  });
  readonly customerEmail = computed(() => {
    const id = this.view()?.order.customerId;
    return this.customers().find((customer) => customer.id === id)?.email?.trim() || '';
  });
  readonly sendMessage = signal('');
  readonly sending = signal(false);
  /* "Versturen met AI" (2026-12-11): a choice beside the plain send, which stays the default. */
  private readonly quoteAiStatus = inject(QuoteSendAiStatus);
  private readonly quoteAi = inject(QuoteSendAiApi);
  private readonly customerLogins = inject(LoginRequestApi);
  readonly aiSendOpen = signal(false);
  /** A quote that leaves as a quote, on a server that has the AI. */
  readonly aiOffered = computed(() => !this.isClaimDoc() && !this.sendsInvoice() && this.quoteAiStatus.available() === true);
  /** The send sheet of a taken website order: the invoice or the approval, and how the customer agreed. */
  readonly sendChoice = computed(() => webOrderSendChoice(this.view()));
  readonly sendMode = signal<WebOrderSendMode>('invoice');
  readonly sendAgreedVia = signal<WebOrderAgreement | null>(null);
  /** The sheet's button sends the invoice: a taken website order with Factuur picked. */
  readonly sendsInvoice = computed(() => !!this.sendChoice() && this.sendMode() === 'invoice');
  readonly sendConfirmLabel = computed(() => this.sendsInvoice() ? 'Factuur versturen' : (this.sendCopy()?.confirm ?? 'Versturen'));
  /** Factuur picked while the invoice cannot go yet, or the agreement is still to be picked. */
  readonly sendConfirmBlocked = computed(() => this.sendsInvoice() && !webOrderInvoiceReady(this.sendChoice(), this.sendAgreedVia()));

  /** Pallet management opens as a sheet: full height, scrollable, phone-first. */
  readonly palletSheet = signal(false);
  /** The pallet (from 0) the 3D view of the order's pallets opened on; null while it is shut. */
  readonly pallets3d = signal<number | null>(null);
  /** 3D from the delivery facts too: it also serves a document whose transport no longer changes (accepted, shipped). */
  readonly can3dOrder = computed(() => {
    const data = this.view();
    return !!data && this.products().length > 0 && orderPallets3d(data).length > 0;
  });

  /** Is an action running that should block the buttons? */
  readonly busy = signal(false);
  /** Which line has its delivery-term block folded open. */
  readonly editingDelivery = signal<number | null>(null);

  /**
   * The first line of a sent quote that still needs its delivery week, while
   * that week may still be filled in here: the next step then reads
   * 'Levertermijn invullen' instead of a resend that would leave without it.
   */
  deliveryAction(data: SalesOrderView) {
    if (!this.canEditTerms() || this.isClaimDoc() || isReportBacked(data) || data.invoicedAsId
      || data.order.signedByName || data.order.paidAt || data.order.goodsShippedAt
      || data.webOrder?.customerCancelledAt || !data.priced.lines.length) return null;
    return openDeliveryTerm(data.order, data.priced.lines);
  }

  termToFill(data: SalesOrderView): PricedLine | null {
    const open = this.deliveryAction(data);
    return open && open !== 'send' ? open.line : null;
  }

  /**
   * Opens one line's week field and brings it into view: the next step
   * 'Levertermijn invullen' and the `?leverweek=` link of the document page
   * land here. On the phone the field sits in the Producten step.
   */
  openDeliveryWeek(productId: number): void {
    const data = this.view();
    if (!data || !this.canEditTerms() || this.reportLocked()
      || !data.priced.lines.some((line) => line.productId === productId && !line.unavailable)) return;
    this.editingDelivery.set(productId);
    if (!this.desktop.active()) this.phoneStep.set(this.stepOf('order-lines'));
    afterNextRender(() => {
      this.host.nativeElement.querySelector<HTMLElement>(`#dw-${productId}, #delivery-week-${productId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, { injector: this.injector });
  }

  /**
   * `?leverweek=<product>` from the document page: open that week once, then
   * drop it from the address. Quietly (no router navigation): the router would
   * scroll back to the top after the field came into view.
   */
  private openLinkedDeliveryWeek(): void {
    const tree = this.router.parseUrl(this.router.url);
    if (!('leverweek' in tree.queryParams)) return;
    const productId = Number(tree.queryParams['leverweek']);
    const { leverweek: _used, ...rest } = tree.queryParams;
    tree.queryParams = rest;
    this.location.replaceState(this.router.serializeUrl(tree));
    if (Number.isInteger(productId) && productId > 0) this.openDeliveryWeek(productId);
  }
  readonly historyOpen = signal(false);
  readonly pdfSheet = signal(false);
  readonly pdfLanguage = signal<LanguageCode>('NL');
  readonly pdfFilename = signal('');
  readonly languages = LANGUAGES;

  /** The language belonging to this customer; the pick-list's starting point. */
  readonly customerLanguage = computed<LanguageCode>(() => {
    const id = this.view()?.order.customerId;
    return this.customers().find((c) => c.id === id)?.language ?? 'NL';
  });
  readonly history = signal<QuoteEvent[]>([]);
  /** The document the history on screen was read for; null while none could be read. */
  private readonly historyOf = signal<number | null>(null);
  /**
   * An invoice that was issued before. "Uitgeven zonder e-mail" leaves no sent date, and putting the
   * invoice back on concept leaves only the step in its history; while that history is not in, the
   * invoice counts as issued. The planner's one-tap return of a 220 cm height asks this.
   */
  readonly issuedBefore = computed(() => {
    const order = this.view()?.order;
    if (!order || order.docType !== 'FACTUUR') return false;
    return this.historyOf() !== order.id || this.history().some((step) => step.type === 'UITGEREIKT');
  });

  /** The pick-lists and the catalogue, loaded once; an order waits for them before it shows. */
  private referenceLoad: Promise<void> = Promise.resolve();

  constructor() {
    const resize = () => this.wideBrowser.set(this.wideTouch.matches);
    this.wideTouch.addEventListener('change', resize);
    this.destroyRef.onDestroy(() => this.wideTouch.removeEventListener('change', resize));
    this.referenceLoad = this.loadReference();
    const scheduleSectionUpdate = () => this.scheduleSectionUpdate();
    // A keyboard can shrink just the visual viewport, or the whole window.
    // Neither changes the folded pose. Reposition the rail without replacing
    // the field being edited, including when iOS pans to keep it visible.
    effect((onCleanup) => {
      const wide = this.landscapeEditor();
      if (!this.closedDuo() && !wide) return;
      const box = this.host.nativeElement;
      const viewport = window.visualViewport;
      const fitRail = () => {
        const height = Math.min(window.innerHeight, viewport?.height || window.innerHeight);
        const tight = height < (wide ? 360 : 520) || window.innerHeight - height > 90;
        // Moving the rail inside the form changes the available line width.
        // Keep the field (or the current section) at its reading position
        // when WebKit opens or closes the keyboard.
        const reflow = box.classList.contains('sales-viewport-tight') !== tight && window.scrollY > 0;
        const anchor = reflow ? box.querySelector<HTMLElement>('.workflow-content :is(input,textarea,select):focus')
          ?? box.querySelector<HTMLElement>('#' + this.workflowSections[untracked(this.phoneStep)].id) : null;
        const before = anchor?.getBoundingClientRect().top;
        box.classList.toggle('sales-viewport-tight', tight);
        if (tight) {
          const covered = Math.max(0, window.innerHeight - height - (viewport?.offsetTop ?? 0));
          box.style.setProperty('--sales-visible', height + 'px');
          box.style.setProperty('--sales-covered', covered + 'px');
        }
        if (anchor && before != null) {
          const shift = anchor.getBoundingClientRect().top - before;
          if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
        }
        this.scheduleSectionUpdate();
      };
      // Reflow after a preview, expanding details or loading the revision
      // history can move the section boundary without a window scroll.
      const observer = new ResizeObserver(scheduleSectionUpdate);
      observer.observe(box);
      box.addEventListener('focusin', scheduleSectionUpdate);
      box.addEventListener('focusout', scheduleSectionUpdate);
      fitRail();
      window.addEventListener('resize', fitRail);
      viewport?.addEventListener('resize', fitRail);
      viewport?.addEventListener('scroll', fitRail);
      onCleanup(() => {
        observer.disconnect();
        box.removeEventListener('focusin', scheduleSectionUpdate);
        box.removeEventListener('focusout', scheduleSectionUpdate);
        window.removeEventListener('resize', fitRail);
        viewport?.removeEventListener('resize', fitRail);
        viewport?.removeEventListener('scroll', fitRail);
        box.classList.remove('sales-viewport-tight');
        box.style.removeProperty('--sales-visible');
        box.style.removeProperty('--sales-covered');
      });
    });
    /* Lines name each product's unit ("16 bowls"); "stuks" until the list arrives. */
    void this.catalog.unitNames().catch(() => undefined);
    /* A reused editor on a document without Levering: a stale Levering step moves on to Controle. */
    effect(() => {
      if (this.noDelivery() && this.phoneStep() === 2) untracked(() => this.phoneStep.set(3));
    });
    /* Another document in this screen (a link in the customer's price popup): the open customer sheet was the old one's. */
    effect(() => {
      this.id();
      untracked(() => this.customerSheet.set(null));
    });
    effect(() => {
      const rawId = this.id();
      const routeId = Number(rawId);
      if (Number.isInteger(routeId) && routeId > 0) {
        void this.reload(routeId);
      } else {
        this.loading.set(false);
        this.view.set(null);
        this.loadError.set(rawId ? 'Het ordernummer in de link is ongeldig.' : '');
      }
    });
    window.addEventListener('scroll', scheduleSectionUpdate, { passive: true });
    window.addEventListener('resize', scheduleSectionUpdate, { passive: true });
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('scroll', scheduleSectionUpdate);
      window.removeEventListener('resize', scheduleSectionUpdate);
      if (this.sectionFrame !== null) cancelAnimationFrame(this.sectionFrame);
      if (this.shippingTimer !== null) clearTimeout(this.shippingTimer);
      if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    });
    effect(() => {
      if (this.view()) this.scheduleSectionUpdate();
    });
    // The form switches between a continuous document and a single step.
    // Keep the current field or step in view when preceding sections leave
    // or re-enter the DOM. A keyboard resize doesn't change the pose.
    let folded = this.closedDuo();
    let landscape = this.landscapeEditor();
    effect(() => {
      if (folded === this.closedDuo() && landscape === this.landscapeEditor()) return;
      folded = this.closedDuo();
      landscape = this.landscapeEditor();
      afterNextRender(() => this.restorePhonePosition(), { injector: this.injector });
    });
  }

  private async loadReference(): Promise<void> {
    this.referenceError.set('');
    try {
      const [customers, countries, products, categories, families, carriers] = await Promise.all([
        this.sales.customers(), this.sales.countries(), this.catalog.products(),
        this.catalog.categories().catch(() => [] as Category[]),
        this.catalog.productFamilies().catch(() => [] as ProductFamily[]),
        this.sales.carriers().catch(() => []),
      ]);
      this.customers.set(customers);
      this.countries.set(countries);
      this.products.set(products);
      this.categories.set(categories);
      this.families.set(families);
      this.carriers.set(carriers.filter((carrier) => carrier.active));
    } catch (failure: unknown) {
      this.referenceError.set(messageOf(failure, 'Klanten, landen of producten ontbreken'));
    }
  }

  protected async reload(orderId: number): Promise<void> {
    this.loading.set(true);
    this.loadError.set('');
    this.view.set(null);
    /* The 3D belonged to the document that was there: it must not open again by itself on the next one. */
    this.pallets3d.set(null);
    this.customerPortalLink.set(null);
    try {
      /* Everything the screen shows arrives together: the customers and the
         catalogue decide the customer panel and how the lines group, the diary
         and the portal link fill their own panels. Painting before any of it
         is in would let the page jump into place a moment later. */
      const [view, revisions] = await Promise.all([
        this.sales.order(orderId), this.sales.revisionsFor(orderId),
        this.referenceLoad,
        this.loadHistory(orderId).catch(() => undefined),
        this.loadCustomerPortalLink(orderId),
      ]);
      this.adopt(view);
      /* Own terms open with their text field: "Anders…" already stands picked, and picking it again changes nothing. */
      const terms = view.order.paymentTerms;
      this.customPaymentTerms.set(!!terms && !(this.paymentTermsList as readonly string[]).includes(terms));
      this.revisions.set(revisions);
      this.openLinkedDeliveryWeek();
    } catch (failure: unknown) {
      this.view.set(null);
      this.loadError.set(messageOf(failure, 'Het document kon niet worden geladen'));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadCustomerPortalLink(orderId: number): Promise<void> {
    try {
      this.customerPortalLink.set(await this.sales.portalLink(orderId));
    } catch {
      this.customerPortalLink.set(null);
    }
  }

  retryReference(): void {
    this.referenceLoad = this.loadReference();
  }

  retryLoad(): void {
    const routeId = Number(this.id());
    if (Number.isInteger(routeId) && routeId > 0) void this.reload(routeId);
  }

  readonly pendingRevision = computed(
    () => this.revisions().find((revision) => revision.status === 'IN_AFWACHTING') ?? null);

  readonly available = computed(() => {
    const used = new Set((this.view()?.order.lines ?? []).map((line) => line.productId));
    return this.products().filter((product) => !used.has(product.id!));
  });
  readonly lineSections = computed(() => salesLineSections(
    this.view()?.priced.lines ?? [], this.products(), this.categories(), this.families()));

  salesLineNumber(productId: number): number {
    return (this.view()?.priced.lines.findIndex((line) => line.productId === productId) ?? -1) + 1;
  }

  /** The bar follows what the server says is still missing: the goods and the free lines that add to them. */
  readonly minimumPercent = computed(() => {
    const data = this.view();
    if (!data) return 0;
    const { minOrderValue: minimum, meetsMinimum, shortfall } = data.priced.validation;
    if (!minimum || meetsMinimum) return 100;
    return Math.max(0, Math.min(100, ((minimum - shortfall) / minimum) * 100));
  });

  /** Commercial fields belong to the draft version only. */
  readonly documentMutationBusy = signal(false);
  readonly canEdit = computed(() => !this.documentMutationBusy() && !this.mobileSplitBusy() && !this.advanceAgreement()
    && this.view()?.order.status === 'CONCEPT' && !this.view()?.order.archivedAt
    /* A website order stays the customer's until staff take it into processing. */
    && !this.view()?.webOrder?.customerEditable);

  /** A customer-link token alone is not use; sending, viewing or deciding is. */
  readonly canDelete = computed(() => {
    const data = this.view();
    /* A website order is deleted once it is cancelled or declined; any other document only as a never-used concept. */
    return !!data && this.revisions().length === 0 && !(data.creditNotes?.length)
      && documentDeletable(data, () => isLocallyDeletableSalesDocument(data.order));
  });
  readonly deleting = signal(false);

  /** Open delivery promises may still be completed without unlocking prices. */
  readonly canEditTerms = computed(() => {
    if (this.documentMutationBusy() || this.mobileSplitBusy() || this.advanceAgreement() || this.view()?.order.archivedAt
      || this.view()?.webOrder?.customerEditable) return false;
    const status = this.view()?.order.status;
    return status === 'CONCEPT' || status === 'VERZONDEN' || status === 'BEKEKEN';
  });

  /** Transport & levering may change: never on a document made from Veilingverkopen (it ships nothing; the server freezes its freight). */
  readonly canEditShipping = computed(() => {
    const data = this.view();
    return !!data && this.canEditTerms() && !data.invoicedAsId && !data.order.paidAt
      && !data.order.signedByName && (!data.order.goodsShippedAt || (data.order.docType === 'FACTUUR' && this.canEdit()))
      && !isAdvanceBillingInvoice(data) && !isReportBacked(data)
      && (data.order.docType !== 'FACTUUR' || data.order.status === 'CONCEPT');
  });

  /** The same preflight the server enforces, phrased before the user taps send. */
  readonly sendIssues = computed(() => {
    const data = this.view();
    if (!data) return ['De offerte wordt nog geladen'];
    const issues: string[] = [];
    const invoice = data.order.docType === 'FACTUUR' || data.order.docType === 'CREDITNOTA';
    if (!(invoice ? ['CONCEPT', 'UITGEREIKT', 'BETAALD'] : ['CONCEPT', 'VERZONDEN', 'BEKEKEN']).includes(data.order.status)) {
      issues.push(`Status ${this.label(data.order.status).toLowerCase()} laat versturen niet toe`);
    }
    const customer = this.customers().find((item) => item.id === data.order.customerId);
    if (!customer) issues.push('Kies een klant');
    else if (!customer.email?.trim()) issues.push(`${customer.company} heeft geen e-mailadres`);
    // Issued invoices are immutable; the server validates draft issuance and the frozen document.
    if (data.order.status === 'CONCEPT' && salesAllProductsUnavailable(data)) issues.push('Alle producten staan tijdelijk op 0. Herstel minstens één product voordat je verstuurt of uitgeeft.');
    if (invoice) return issues;
    if (!data.order.countryCode) issues.push('Kies een land van levering');
    /* A service has no products by design: one line of its own with a description is what it sells. */
    if (this.isServiceDoc()) {
      if (!this.serviceLines(data)) issues.push('Voeg minstens één regel met omschrijving toe');
      /* The server sends no quote without product lines by the customer link (QuoteService.send): say so here,
         not after the press. A service is invoiced directly, or its quote PDF goes out by hand. */
      issues.push('Een offerte zonder productregels gaat niet via de klantlink: stuur de PDF zelf, of maak een factuur');
    }
    else if (!data.priced.validation.hasLines) issues.push('Voeg minstens één product toe');
    if (data.priced.lines.some((line) => !this.lineUnavailable(line.productId) && line.quantity <= 0)) {
      issues.push(websiteCartonRequests(data.order).length
        ? 'Bepaal de doosinhoud en vul voor elk aangevraagd product een positief aantal in'
        : 'Vul voor elk product een positief aantal in');
    }
    if (!this.advanceAgreement() && data.priced.lines.some((line) => !this.lineUnavailable(line.productId) && !(line.unitPrice > 0))) {
      issues.push('Vul voor elk product een geldige stukprijs groter dan € 0 in');
    }
    /* A service ships nothing: the server skips these checks too (validateForSend). */
    if (!this.isServiceDoc()) {
    if (data.order.loadMode === 'LOOSE_CARTONS'
        && data.priced.validation.productsWithoutCartonDimensions?.length) {
      issues.push('Vul de buitenmaten van alle omdozen in');
    }
    /* On the Deense kar every check speaks of karren (and its 450 kg). */
    const kar = isKarOrder(data.order);
    const words = carrierWords(data.order.palletProfile);
    if (data.order.loadMode !== 'LOOSE_CARTONS'
        && data.priced.validation.productsWithoutPalletFit?.length) {
      issues.push(`Controleer de omdoosmaten: niet elk product past op de ${kar ? 'Deense kar' : 'gekozen pallet'}`);
    }
    if (data.order.loadMode !== 'LOOSE_CARTONS' && data.order.pallets.length) {
      if (data.priced.totals.unassignedCartons > 0) {
        issues.push(`Wijs alle dozen toe aan de handmatige ${words.other}`);
      }
      if (this.overassigned()) issues.push(`Er zijn meer dozen op ${words.other} gezet dan besteld`);
      if (data.order.pallets.some((pallet) => pallet.items.length === 0)) {
        issues.push(`Verwijder lege ${words.other} of zet er producten op`);
      }
      if (data.order.pallets.some((pallet) =>
          pallet.items.some((item) => item.cartons <= 0))) {
        issues.push(`Vul op elke ${words.one} een geldig aantal dozen in`);
      }
      const lineIds = new Set(data.priced.lines.map((line) => line.productId));
      if (data.order.pallets.some((pallet) =>
          pallet.items.some((item) => !lineIds.has(item.productId)))) {
        issues.push(`Vernieuw de ${kar ? 'karindeling' : 'palletindeling'}: er staat een verwijderd product op`);
      }
      /* The bounds the server counted with: the wood or the kar's base, and the document's height. */
      const spec = plannerSpec(data);
      if (data.order.pallets.some((pallet) => pallet.heightCm != null
          && (pallet.heightCm < spec.baseHeightCm || pallet.heightCm > spec.maxHeightCm))) {
        issues.push(`Controleer de gemeten hoogte van de handmatige ${words.other}`);
      }
      const check = this.layoutCheck();
      if (check?.tooHigh) issues.push(`Een ${words.one} is hoger dan de maximale laadhoogte`);
      if (check?.tooHeavy) issues.push(`Een ${words.one} weegt meer dan ${spec.maxWeightKg} kg`);
    }
    if (data.priced.validation.freightPricingIssue) {
      issues.push(data.priced.validation.freightPricingIssue);
    } else if (data.order.freight !== 'TE_BEPALEN') {
      const strategy = data.order.freightPricingStrategy
        ?? (data.order.manualFreightEur != null || kar ? 'FIXED' : 'COUNTRY_PALLET');
      if (strategy === 'PER_CBM' && !(data.order.freightRatePerCbmEur! > 0)) {
        issues.push('Vul een vrachttarief per m³ in');
      }
      if (strategy === 'FIXED' && data.order.manualFreightEur == null) {
        issues.push('Vul het vaste vrachtbedrag in');
      }
      if (strategy === 'COUNTRY_PALLET' && data.order.loadMode === 'LOOSE_CARTONS') {
        issues.push('Kies voor losse dozen een m³-tarief of vast vrachtbedrag');
      }
      /* Landentarief and the staffels price pallets: a kar's freight is a fixed amount by hand. */
      if (kar && data.order.loadMode !== 'LOOSE_CARTONS' && (strategy === 'COUNTRY_PALLET' || strategy === 'CARRIER')) {
        issues.push('Kies voor karren een vast vrachtbedrag');
      }
    }
    }
    if (data.order.orderDate && data.order.validUntil
        && data.order.validUntil < data.order.orderDate) {
      issues.push('Geldig-totdatum ligt vóór de offertedatum');
    }
    // A shortfall is confirmed once at dispatch. It does not block the send sheet.
    return issues;
  });

  label = (status: SalesOrder['status']) => STATUS_LABEL[status];
  statusOf = statusOf;
  cls = statusClass;
  readonly customerHasQuote = customerHasQuote;
  readonly websiteRequest = isWebsiteQuoteRequest;
  /** A website request: whether the customer already saw prices on the website, as the intake stored it. */
  readonly websitePricesSeen = websitePricesSeen;
  readonly websiteCartons = websiteCartonRequests;
  readonly visibleInternalNotes = internalNotesForDisplay;

  setVisibleInternalNotes(notes: string): void {
    this.patch({
      internalNotes: replaceInternalNotesForDisplay(this.view()?.order, notes),
    });
  }

  customerName(): string {
    const id = this.view()?.order.customerId;
    return this.customers().find((c) => c.id === id)?.company ?? 'Geen klant';
  }

  /** The document's customer from the cached list; null while there is none or the list has not arrived. */
  readonly orderCustomer = computed(() => {
    const id = this.view()?.order.customerId;
    return this.customers().find((customer) => customer.id === id) ?? null;
  });

  /**
   * The customer sheet over the document ("Klant bewerken", the sheet of Klanten), opened from the customer's name in
   * the hero. It holds the customer as it was when it opened: a list read again behind it never resets what is typed.
   */
  readonly customerSheet = signal<Customer | null>(null);
  /** True while the customer is read again for the sheet. */
  private readonly openingCustomer = signal(false);

  /** Reads the customer first: the sheet writes every field back, so an older copy would undo a later change. */
  async openCustomer(): Promise<void> {
    const order = this.view()?.order;
    if (order?.customerId == null || this.openingCustomer()) return;
    this.openingCustomer.set(true);
    try {
      const customers = await this.sales.customers();
      const current = this.view()?.order;
      if (!current || current.id !== order.id || current.customerId !== order.customerId) return;
      this.customers.set(customers);
      const customer = this.orderCustomer();
      if (customer) this.customerSheet.set(customer);
      else this.ui.toast('Deze klant bestaat niet meer.', 'err');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    } finally {
      this.openingCustomer.set(false);
    }
  }

  /**
   * The sheet stored the customer. The cached list is read again (name, contact, language and terms on screen come
   * from it), and so is the document: the server prices it with the customer's record (VAT, the address notice).
   * Unsaved edits are re-priced instead, as after any edit: the answer keeps the draft and brings the new figures.
   * While a write is under way only the address notice is taken over; that write's answer reads the new record.
   */
  customerSaved(): void {
    this.customerSheet.set(null);
    void this.sales.customers().then((customers) => this.customers.set(customers)).catch(() => undefined);
    const data = this.view();
    if (!data) return;
    if (this.dirty() && this.canEdit() && !this.saving() && !this.busy() && !this.documentMutationBusy()) {
      this.schedulePreview();
      return;
    }
    const orderId = data.order.id;
    void this.sales.order(orderId).then((fresh) => {
      const current = this.view();
      if (!current || current.order.id !== orderId) return;
      if (this.dirty() || this.saving() || this.transportSaving() || this.busy() || this.documentMutationBusy()) {
        this.view.set({ ...current, invoiceCustomer: fresh.invoiceCustomer });
      } else {
        this.adopt(fresh, false);
      }
    }).catch(() => undefined);
  }

  customerVatNumber(): string | null {
    const id = this.view()?.order.customerId;
    return this.customers().find((customer) => customer.id === id)?.vatNumber?.trim() || null;
  }

  /** The customer profile's payment terms, which the document follows while it has none of its own. */
  customerPaymentTerms(): string | null {
    const id = this.view()?.order.customerId;
    return this.customers().find((customer) => customer.id === id)?.paymentTerms?.trim() || null;
  }

  /** What prints on the document: its own terms, else the customer's. */
  effectivePaymentTerms(): string | null {
    return this.view()?.order.paymentTerms?.trim() || this.customerPaymentTerms();
  }

  /** The document total the Betaalverdeling splits, as the Prijs tab shows it. */
  paymentSplitTotal(data: SalesOrderView): number {
    return data.priced.totals.vatLegalMention ? data.priced.totals.total : data.priced.totals.totalInclVat;
  }

  /** Received on an issued invoice, so each part shows Ontvangen / Deels / Open; null elsewhere. */
  paymentSplitReceived(data: SalesOrderView): number | null {
    if (data.order.docType !== 'FACTUUR' || data.order.status === 'CONCEPT' || !data.paymentSummary) return null;
    return data.paymentSummary.receivedEur;
  }

  /** A percentage typed in the Betaalverdeling becomes this document's own terms. */
  setPaymentSplit(terms: string): void {
    this.customPaymentTerms.set(!(this.paymentTermsList as readonly string[]).includes(terms));
    this.patch({ paymentTerms: terms });
  }

  productName(productId: number): string {
    return this.products().find((product) => product.id === productId)?.describedAs
      ?? '#' + productId;
  }

  lineUnit(productId: number) {
    return productSalesUnit(this.products().find((product) => product.id === productId));
  }

  lineQuantityDetail(line: PricedLine): string | null {
    return salesQuantityDetail(this.products().find((product) => product.id === line.productId), line.quantity);
  }

  /** The display side of the line's price, before discount: "= € 35,40 per display van 12". */
  lineOtherPrice(line: PricedLine) {
    return otherBasisPrice(this.products().find((product) => product.id === line.productId), line.unitPrice);
  }

  /** A staffel or extra korting on the line: the display figure under the price is then "vóór korting". */
  lineDiscounted(line: PricedLine): boolean {
    return (line.discountPct || line.tierPercent || line.manualPercent || 0) > 0;
  }

  /** Customer prices are pinned on regular quotes and invoices only: not on partner deals, container-cost pricing or credit notes. */
  private readonly customerPricesApply = computed(() => {
    const order = this.view()?.order;
    return !!order && !isCreditNote(order) && !isPartnerDocument(order) && order.markupMode !== 'CONTAINER_COST';
  });

  /**
   * Whether a product added here takes the customer's agreed price on save, as the server's
   * pinsCustomerPrices decides: a regular quote or invoice of a customer, never a credit note, a
   * partner document, container-cost pricing, an advance invoice or a split part.
   */
  private readonly pinsAgreedPrices = computed(() => {
    const data = this.view();
    const order = data?.order;
    return !!data && order?.customerId != null && this.customerPricesApply()
      && data.advanceBilling?.stage !== 'ADVANCE' && !data.fulfillment;
  });
  /** The customer whose agreed prices the picker needs: the draft's, while products can be added; null otherwise. */
  private readonly agreedPricesCustomer = computed(() =>
    this.pinsAgreedPrices() && this.canEdit() ? this.view()?.order.customerId ?? null : null);
  /** The active agreed prices of one customer by product, for the picker. */
  private readonly agreedPrices = signal<{ customerId: number; byProduct: ReadonlyMap<number, number> } | null>(null);
  private agreedPricesAsk = 0;
  private agreedPricesShown = 0;
  /* Loaded as soon as the customer is known, so the picker shows the agreed price the moment it opens. */
  private readonly agreedPricesLoader = effect(() => {
    if (this.agreedPricesCustomer() !== null) untracked(() => this.loadAgreedPrices());
  });

  /** The quiet marker beside a line's price (round 3b); null when the customer has no price for it and the line is not on one. */
  linePriceState(line: PricedLine): LinePriceState | null {
    if (!this.customerPricesApply()) return null;
    let draft = this.view()?.order.lines.find((item) => item.productId === line.productId);
    /* A customer price that is neither today's nor the one pinned on the saved line was typed over:
       the server stores it as the line's own price, so the marker says so before Opslaan too. */
    if (draft?.priceSource === 'CUSTOMER' && !this.customerChanged() && (draft.unitPriceEur ?? 0) > 0
        && !this.agreedAmount(line, draft.unitPriceEur!)) draft = { ...draft, priceSource: 'MANUAL' };
    return linePriceState(draft, line, this.lineUnit(line.productId).singular, this.customerChanged());
  }

  /** "Standaardprijs gebruiken" or the customer's price from the marker: into the draft like a typed price, saved with Opslaan. */
  useLinePrice(productId: number, choice: LinePriceChoice): void {
    this.setLine(productId, { unitPriceEur: choice.unitPriceEur, priceSource: choice.source });
  }

  /**
   * A line's price field shows two decimals, rounded up, and the exact stored price only while it has focus
   * (a container-cost price of 0,9564 reads 0,96). Nothing is written back unless he types.
   * It reads the draft's own price first: the priced line only follows after the server's preview, so a typed
   * price must not fall back to the old one when he leaves the field.
   */
  readonly priceFocus = signal<number | null>(null);
  /** The line whose price is being typed: a 0 stays in its field until the field is left, or "0,50" could never be typed. */
  private readonly typedPrice = signal<number | null>(null);
  unitPriceOf(line: PricedLine): number | null | undefined {
    const own = this.view()?.order.lines.find((item) => item.productId === line.productId)?.unitPriceEur;
    /* For the server 0 is no price of its own: the line is charged as if the field were empty, and shows that price. */
    return this.typedPrice() === line.productId ? own ?? line.unitPrice : own || line.unitPrice;
  }
  /** The exact price has more decimals than the shown one: the field is then selected again, or a new price lands behind it. */
  focusLinePrice(line: PricedLine, event: FocusEvent): void {
    this.priceFocus.set(line.productId);
    const price = this.unitPriceOf(line);
    if (price != null && hasSubCents(price)) selectAfterFocus(event);
  }
  shownLinePrice(line: PricedLine): number | string | null | undefined {
    const price = this.unitPriceOf(line);
    return this.priceFocus() !== line.productId && price != null && hasSubCents(price) ? centUp(price).toFixed(2) : price;
  }

  /**
   * A typed price is the line's own (MANUAL), except the customer's price of
   * today or the price pinned on the saved line typed again: that stays the
   * customer's price, as the server keeps it, and follows a later change of
   * customer.
   */
  setLinePrice(line: PricedLine, typed: number | null): void {
    this.typedPrice.set(line.productId);
    const price = +(typed ?? 0);
    this.setLine(line.productId, { unitPriceEur: price, priceSource: this.agreedAmount(line, price) ? 'CUSTOMER' : 'MANUAL' });
  }

  private agreedAmount(line: PricedLine, price: number): boolean {
    if (!this.customerPricesApply() || !(price > 0)) return false;
    const same = (value: number | null | undefined): boolean => value != null && value > 0 && Math.abs(value - price) < 0.00005;
    if (same(line.customerUnitPriceEur)) return true;
    /* The old customer's pin is not this customer's price. */
    if (this.customerChanged()) return false;
    const saved = this.savedDocument()?.lines.find((item) => item.productId === line.productId);
    return saved?.priceSource === 'CUSTOMER' && same(saved.unitPriceEur);
  }

  /*
   * "Als klantprijs bewaren" (Emre, 2026-11-25): the prices typed on this document become the customer's own, so their
   * website login shows them at once and the next documents take them (sales-customer-price-save.ts).
   */

  /**
   * The typed prices that are not the customer's price of today, on a document that takes the customer's prices
   * (pinsAgreedPrices). Not while the draft has another customer than the saved document (the server ties the save to
   * the document's customer), nor while a website order is still the customer's to change. A customer price typed
   * over counts as typed, as the marker reads it.
   */
  readonly customerPriceCandidates = computed<CustomerPriceCandidate[]>(() => {
    const data = this.view();
    if (!data || !this.pinsAgreedPrices() || this.customerChanged() || data.webOrder?.customerEditable) return [];
    const asStored = (line: SalesOrderLine): SalesOrderLine => {
      if (line.priceSource !== 'CUSTOMER' || !((line.unitPriceEur ?? 0) > 0)) return line;
      const priced = data.priced.lines.find((item) => item.productId === line.productId);
      return priced && this.agreedAmount(priced, line.unitPriceEur!) ? line : { ...line, priceSource: 'MANUAL' };
    };
    const known = this.agreedPrices();
    return customerPriceCandidates({ ...data.order, lines: data.order.lines.map(asStored) }, data.priced.lines, this.products(),
      (productId) => this.lineUnit(productId).singular, known?.customerId === data.order.customerId ? known.byProduct : null);
  });
  readonly customerPriceSaveOpen = signal(false);

  openCustomerPriceSave(): void {
    if (this.customerPriceCandidates().length) this.customerPriceSaveOpen.set(true);
  }

  /**
   * The prices are the customer's now. The lines' figures follow at once (the next preview brings the server's); on a
   * concept each line moves to the klantprijs in the draft, like "Klantprijs gebruiken" in the marker, and is saved
   * with Opslaan. A sent or issued document keeps its lines: only the customer's prices changed.
   */
  customerPricesSaved(event: CustomerPricesSaved): void {
    this.customerPriceSaveOpen.set(false);
    const current = this.view();
    if (!current) return;
    this.view.set({ ...current, priced: { ...current.priced, lines: current.priced.lines.map((line) =>
      event.prices.has(line.productId) ? { ...line, customerUnitPriceEur: event.prices.get(line.productId)! } : line) } });
    if (this.canEdit()) {
      for (const [productId, price] of event.prices) {
        const line = this.view()?.order.lines.find((item) => item.productId === productId);
        if (line && line.priceSource !== 'CUSTOMER' && Math.abs((line.unitPriceEur ?? 0) - price) < 0.00005) {
          this.setLine(productId, { unitPriceEur: price, priceSource: 'CUSTOMER' });
        }
      }
    }
    this.loadAgreedPrices();
  }

  quantityLabel(lines: readonly PricedLine[]): string {
    return salesQuantityLabel(lines.map((line) => this.products().find((product) => product.id === line.productId)));
  }

  currentQuantity(productId: number): number {
    return this.view()?.order.lines.find((l) => l.productId === productId)?.quantity ?? 0;
  }

  /**
   * The server owns pricing. Its line margin is the net line amount minus
   * landed cost, after line discount and before order-level adjustments.
   * Dividing that returned value keeps this unit figure exactly aligned with
   * the total shown alongside it instead of recreating pricing in the UI.
   */
  marginPerUnit(line: PricedLine): number {
    return line.quantity > 0 ? line.marginEur / line.quantity : 0;
  }

  absolute(value: number): number {
    return Math.abs(value);
  }

  /* --------------------------------------------------------- mutating */

  /* ---- draft, preview, save ---------------------------------------- */

  /* Commercial edits remain a draft. Transport saves automatically through
     the same serial writer, with a narrow endpoint for already-sent quotes. */
  private readonly savedOrder = signal<string>('');
  /** The saved document, read once per save instead of once per line and render. */
  private readonly savedDocument = computed<SalesOrder | null>(() => {
    try { return JSON.parse(this.savedOrder()) as SalesOrder; } catch { return null; }
  });
  /** The draft has another customer than the saved document: a save pins its customer prices again (contract decision 2). */
  protected readonly customerChanged = computed(() => {
    const order = this.view()?.order;
    const saved = this.savedDocument();
    return !!order && !!saved && order.customerId !== saved.customerId;
  });
  readonly saving = signal(false);
  readonly dirty = computed(() => {
    const data = this.view();
    return !!data && JSON.stringify(data.order) !== this.savedOrder();
  });
  readonly documentDirty = computed(() => {
    const order = this.view()?.order;
    if (order?.goodsShippedAt && this.canEdit()) return this.dirty();
    return !!order && !!this.savedOrder()
      && JSON.stringify(withoutShipping(order)) !== JSON.stringify(withoutShipping(JSON.parse(this.savedOrder())));
  });
  readonly shippingDirty = computed(() => {
    const order = this.view()?.order;
    return !!order && !!this.savedOrder()
      && JSON.stringify(shippingSnapshot(order)) !== JSON.stringify(shippingSnapshot(JSON.parse(this.savedOrder())));
  });
  readonly transportSaving = signal(false);
  /**
   * A transport change of its own that no save has taken along yet. A hand
   * layout that only followed the lines (a removed product, a lowered
   * quantity) belongs to that edit of the lines: it waits for Opslaan and
   * the leave question, and no autosave, Klaar or leaving sends it.
   */
  readonly transportQueued = signal(false);
  /** A sent document's freight basis that cannot price yet (no rate, no amount): its save waits instead of being refused. */
  readonly transportHold = computed(() => {
    const order = this.view()?.order;
    return order && this.shippingDirty() && !this.canEdit() ? freightGap(order) : null;
  });
  readonly transportRefused = computed(() => this.transportQueued() && this.shippingDirty() && !!this.saveError());
  readonly transportSaveStatus = computed(() => {
    if (this.view()?.order.goodsShippedAt) return 'Sla de transportwijzigingen samen met de factuur op.';
    const hold = this.transportHold();
    if (this.transportRefused()) return 'Transport niet opgeslagen';
    if (hold) return `Nog niet opgeslagen · ${hold.charAt(0).toLowerCase()}${hold.slice(1)}`;
    if (this.transportQueued() || this.transportSaving()) return 'Transport wordt opgeslagen…';
    /* Shipping-dirty with nothing queued: a hand layout that followed the lines, which no autosave sends. */
    return this.shippingDirty() ? 'Indeling gaat mee met Opslaan' : 'Transport automatisch opgeslagen';
  });
  /** The draft the figures on screen were priced for (layoutKey). */
  private readonly pricedFor = signal('');
  /** The figures are being worked out again: a pallet layout cut from them now would be cut from an older draft. */
  readonly pricingStale = computed(() => {
    const order = this.view()?.order;
    return !!order && (this.figuresWaiting() || layoutKey(order) !== this.pricedFor());
  });
  private shippingTimer: ReturnType<typeof setTimeout> | null = null;
  private saveOperation: Promise<boolean> | null = null;
  private transportOperation: Promise<boolean> | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewVersion = 0;

  /**
   * A view straight from the server: what is shown is what is saved.
   *
   * Any staff write takes an untaken website order into processing; when
   * that happened without the button, the screen says so once.
   */
  protected adopt(view: SalesOrderView, announceProcessing = true): void {
    if (this.previewTimer !== null) { clearTimeout(this.previewTimer); this.previewTimer = null; }
    ++this.previewVersion;
    const previous = this.view();
    if (announceProcessing && previous?.order.id === view.order.id && previous.webOrder
        && !previous.webOrder.processingStartedAt && view.webOrder?.processingStartedAt) {
      this.ui.toast('Bestelling is nu in verwerking; de klant kan ze niet meer wijzigen.');
    }
    this.view.set(view);
    this.savedOrder.set(JSON.stringify(view.order));
    this.pricedFor.set(layoutKey(view.order));
    /* What the server holds is on screen now; only an autosave still under way keeps its change queued. */
    if (!this.transportOperation && this.shippingTimer === null) this.transportQueued.set(false);
    this.saveError.set(null);
    this.previewError.set(null);
    this.figuresWaiting.set(false);
    this.typedLine.set(null);
    /* The server's view replaces the draft: nothing typed is waiting any more. What it still rounds is said again. */
    this.linePending.set({});
    this.announceRounding(view.priced.lines, view.order);
    this.loadCreditContext(view);
  }

  /** Applies a change to the draft and re-prices it; a typed quantity re-prices after the typing pause. */
  private enqueue(make: (order: SalesOrder) => SalesOrder | null, typing = false): void {
    const data = this.view();
    if (!data || !this.canEdit()) return;
    const next = make(data.order);
    if (!next || !this.mobileAcceptsDraft(data, next)) return;
    this.view.set({ ...data, order: next });
    this.schedulePreview(typing);
  }

  /** Split products and their pricing stay frozen while the allowed commercial overrides remain editable. */
  private mobileAcceptsDraft(data: SalesOrderView, next: SalesOrder): boolean {
    if (customerMessageIsReadOnly(data) && next.notes !== data.order.notes) {
      this.ui.toast('Het oorspronkelijke bericht van de klant is alleen lezen.', 'err'); return false;
    }
    const availabilityChanged = data.order.lines.some(line => {
      const changed = next.lines.find(item => item.id === line.id && item.productId === line.productId);
      return changed && (salesLineUnavailable(changed) !== salesLineUnavailable(line) || changed.requestedQuantity !== line.requestedQuantity);
    });
    if (availabilityChanged && salesAvailabilityBlockReason(data)) return false;
    if (!data.fulfillment?.financialsLocked) return true;
    const editable = new Set(['notes', 'internalNotes', 'paymentTerms', 'deliveryTerms', 'orderDate', 'validUntil', 'invoiceDueDate', 'incoterm', 'manualFreightEur', 'extraDiscountPct', 'extraDiscountLabel', 'lines', 'pallets']);
    const fields = new Set([...Object.keys(data.order), ...Object.keys(next)]);
    const changedFrozenField = [...fields].some(field => !editable.has(field)
      && JSON.stringify(data.order[field as keyof SalesOrder]) !== JSON.stringify(next[field as keyof SalesOrder]));
    const linesAllowed = next.lines.length === data.order.lines.length && data.order.lines.every((line, index) => salesFrozenLineChangeAllowed(line, next.lines[index]));
    const palletsAllowed = JSON.stringify(next.pallets) === JSON.stringify(data.order.pallets)
      || availabilityChanged && JSON.stringify(next.pallets) === JSON.stringify(salesPalletsWithoutUnavailable({ ...data.order, lines: next.lines }));
    if (changedFrozenField || !linesAllowed || !palletsAllowed) {
      this.ui.toast('De producten en staffels van deze verdeling staan vast. Transport, extra korting en afspraken blijven aanpasbaar.', 'err'); return false;
    }
    return true;
  }

  /**
   * The server rounds a quantity up to the product's order step (a full
   * carton, a display or one unit), and its answer is
   * what the quantity field shows. An answer between two digits rewrote
   * the field under the fingers (9, then 0, became 300), so a typed
   * quantity waits five seconds - or until the field is left or Enter is
   * pressed, see flushPreview. Every other edit re-prices at once.
   */
  private schedulePreview(typing = false): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    /* An answer still under way prices an older draft: it no longer counts. */
    ++this.previewVersion;
    if (typing) this.figuresWaiting.set(true);
    this.previewTimer = setTimeout(() => { this.previewTimer = null; void this.preview(); }, typing ? 5000 : 250);
  }

  /** Done typing: the figures follow now instead of after the pause. */
  flushPreview(): void {
    if (this.previewTimer === null) return;
    clearTimeout(this.previewTimer);
    this.previewTimer = null;
    void this.preview();
  }

  private async preview(): Promise<void> {
    this.layoutFollowsLines();
    const data = this.view();
    if (!data) return;
    const version = ++this.previewVersion;
    try {
      const fresh = await this.sales.previewOrder(data.order.id, data.order);
      const current = this.view();
      if (version !== this.previewVersion || !current) return;
      this.view.set({ ...fresh, order: current.order });
      this.pricedFor.set(layoutKey(data.order));
      this.previewError.set(null);
      this.figuresWaiting.set(false);
      this.typedLine.set(null);
      this.announceRounding(fresh.priced.lines, current.order);
      this.syncQuantityFields();
    } catch (failure: unknown) {
      if (version !== this.previewVersion) return;
      this.figuresWaiting.set(false);
      this.typedLine.set(null);
      this.previewError.set(messageOf(
        failure,
        'Controleer de verbinding voordat je de offerte opslaat of verstuurt.',
      ));
    }
  }

  retryPreview(): void {
    void this.preview();
  }

  /**
   * Once the answer is on screen, every quantity field shows the server's
   * quantity of its line (per omdoos: in omdozen) - [ngModel] skips a value that did not change, so a
   * typed 13 that the server rounds back to the 24 already bound stayed 13.
   * The field being typed in is left alone and catches up when it is left,
   * unless a newer number in it is still waiting for its price.
   */
  private syncQuantityFields(): void {
    afterNextRender(() => this.showServerQuantities(), { injector: this.injector });
  }

  private showServerQuantities(): void {
    const host = this.host.nativeElement;
    const focused = showServerQuantities(host.querySelectorAll<HTMLInputElement>(QUANTITY_FIELD_SELECTOR),
      /* In the unit the boxes count: per omdoos the server's 800 pieces read 20. */
      (this.view()?.priced.lines ?? []).map((line) => ({ productId: line.productId, quantity: this.entryQuantity(line) })),
      host.ownerDocument.activeElement);
    focused?.addEventListener('blur', () => { if (!this.figuresWaiting()) this.showServerQuantities(); }, { once: true });
  }

  /** Serialize writes; a second click or autosave waits instead of silently doing nothing. */
  save(): Promise<boolean> {
    if (this.saveOperation) {
      return this.saveOperation.then(saved => saved && this.dirty() ? this.save() : saved);
    }
    const operation = this.persistOrder();
    this.saveOperation = operation;
    return operation.finally(() => { if (this.saveOperation === operation) this.saveOperation = null; });
  }

  private async persistOrder(): Promise<boolean> {
    this.layoutFollowsLines();
    const current = this.view();
    if (!current) return false;
    if (!this.dirty()) return true;
    /* Any staff write takes an untaken website order into processing and mails the customer. That happens through
       the button only: no save, and above all no autosave, may do it behind the user's back. */
    if (current.webOrder?.customerEditable) {
      this.saveError.set('De klant kan deze bestelling nog wijzigen. Neem ze eerst in verwerking; je wijzigingen blijven in dit scherm staan.');
      return false;
    }
    /* The server refused this copy as stale: saving it again can only be refused again. */
    if (this.saveError() !== null && this.saveError() === this.conflictMessage()) {
      this.showSaveConflict(this.saveError()!);
      return false;
    }
    const fullDraft = this.canEdit();
    if (!fullDraft && (!this.canEditShipping() || this.documentDirty())) {
      this.saveError.set(this.documentMutationBusy()
        ? 'Wacht tot de huidige factuuractie is afgerond. Je wijzigingen blijven in dit scherm staan.'
        : 'Deze documentversie staat vast. Je lokale wijzigingen blijven in dit scherm staan; ze kunnen niet over de uitgegeven versie worden opgeslagen.');
      return false;
    }
    /* A sent document's freight must be able to price: the server refuses the basis otherwise, so it is not sent. */
    const gap = fullDraft ? null : freightGap(current.order);
    if (gap) { this.saveError.set(gap); return false; }
    const data = { ...current, order: structuredClone(current.order) };
    if (this.previewTimer !== null) { clearTimeout(this.previewTimer); this.previewTimer = null; }
    this.saving.set(true);
    this.saveError.set(null);
    const sentQuantities = new Map(data.order.lines.map((line) => [line.productId, line.quantity]));
    /* The pallet height goes along only when it was changed here, and then with the mark that says so:
       without a height the server keeps the document's own. A screen opened before the server put a
       concept quote back on the standard (2026-11-10, 220 to 260 cm) would otherwise write its old 220
       back with any other save; the answer brings the server's height onto the screen
       (mergeOrderAfterSave compares with data.order). The spill (2026-11-26) goes the same way: only when it was
       changed here, a number then (0 too); without one the server keeps the document's own, so a screen that
       still holds an older spill never writes it back. What travels is the draft's pick (order.palletSpillCm),
       which only the Spill stepper changes: never the spill the figures were counted with (totals.palletSpillCm),
       so a document the server priced without its spill keeps the pick it stores through every save.
       No stored spill and 0 count the same, so a draft back at 0 ("+" then "−" on a document from before) never
       gives a document its first stored spill: it would log "Spill: leeg → 0" for nothing and bring "Standaard",
       one tap from re-counting a sent document at 2 cm. A stored 2 stepped to 0 differs and is sent. */
    const stored = this.savedDocument();
    let sent: SalesOrder = data.order;
    if ((sent.maxPalletHeightCm ?? null) === (stored?.maxPalletHeightCm ?? null)) sent = { ...sent, maxPalletHeightCm: null };
    if ((sent.palletSpillCm ?? 0) === (stored?.palletSpillCm ?? 0)) sent = { ...sent, palletSpillCm: null };
    const heightPicked = sent.maxPalletHeightCm != null;
    try {
      const saved = fullDraft
        ? await saveWithShipmentCheck(this.ui, salesNumber(data.order), confirmation =>
            this.sales.updateOrder(data.order.id, sent, webOrderRevision(current), heightPicked, confirmation))
        : await this.sales.updateShipping(data.order.id, shippingSnapshot(sent), webOrderRevision(current), heightPicked);
      if (!saved) return false;
      const latest = this.view();
      if (!latest || latest.order.id !== data.order.id) return true;
      const merged = mergeOrderAfterSave(saved.order, data.order, latest.order);
      this.adopt(saved);
      this.view.set({ ...saved, order: merged });
      /* Still dirty: the preview after this answer brings the fields in line. */
      if (this.dirty()) this.schedulePreview();
      else this.syncQuantityFields();
      /* The server rounds up to each product's order step (carton, display
         or unit); when it did, say so - a silently changed number reads as a bug. */
      const rounded = saved.order.lines.filter((line) =>
        sentQuantities.has(line.productId) && sentQuantities.get(line.productId) !== line.quantity);
      if (rounded.length) {
        const parts = rounded.map((line) =>
          `${sentQuantities.get(line.productId)} → ${line.quantity} ${this.lineUnit(line.productId).short}`);
        this.ui.toast(`Opgeslagen — aantal afgerond op het bestelveelvoud: ${parts.join(' · ')}`);
      } else if (!this.transportSaving()) {
        this.ui.toast('Opgeslagen');
      }
      this.linePending.set({});
      return true;
    } catch (failure: unknown) {
      const message = messageOf(
        failure,
        'Controleer de verbinding met Enrosed en probeer opnieuw.',
      );
      if (isWebOrderConflict(failure)) {
        /* The answer belongs to the document that was saved; another one may be on screen by now. */
        if (this.view()?.order.id !== data.order.id) { this.ui.toast(message, 'err'); return false; }
        /* The transport autosave of a fixed version holds nothing but the refused change: load the latest by itself. */
        if (!fullDraft) { this.ui.toast(WEB_ORDER_RELOADED, 'err'); this.reloadAfterConflict(); return false; }
        this.ui.toast(message, 'err');
        this.showSaveConflict(message);
        return false;
      }
      this.saveError.set(message);
      this.ui.toast(message, 'err');
      return false;
    } finally {
      this.saving.set(false);
      /* The save took the waiting recalculation along; a refused save would leave the typed quantity unpriced. */
      if (this.figuresWaiting() && this.previewTimer === null) void this.preview();
    }
  }

  /** A field takes over what is typed when it loses the focus; the browser's Back and a reload leave it in the field. */
  private takeOverTyped(): void { (document.activeElement as HTMLElement | null)?.blur?.(); }

  canDeactivate(): boolean | Promise<boolean> {
    this.takeOverTyped();
    /* Leaving: the 3D covers the screen, and the leave question must not open unseen under it. */
    this.pallets3d.set(null);
    if (this.transportSaving() || this.transportQueued()) {
      /* A refused transport save keeps nobody in: the leave question offers 'Niet opslaan'. */
      return this.flushTransport().then(saved => saved ? this.canDeactivate() : this.askToLeave());
    }
    if (this.saving() || this.mobileSplitBusy()) return false;
    if (!this.dirty()) return true;
    return this.askToLeave();
  }

  private askToLeave(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.ui.confirm(
        {
          title: 'Niet-opgeslagen wijzigingen',
          message: 'Je hebt wijzigingen die nog niet zijn opgeslagen. Opslaan voor je verdergaat?',
          confirmLabel: 'Opslaan',
          secondaryLabel: 'Niet opslaan',
        },
        async () => { await this.save(); resolve(!this.dirty()); },
        () => resolve(true),
        /* Annuleren keeps the editor; the guard answers, so the router cancels and the native bar hears of it. */
        () => resolve(false),
      );
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    this.takeOverTyped();
    if (!this.dirty() && !this.mobileSplitBusy()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  @HostListener('document:keydown', ['$event'])
  saveShortcut(event: KeyboardEvent): void {
    if (!this.host.nativeElement.isConnected) return;
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's'
        || !this.dirty() || this.saving()) return;
    event.preventDefault();
    void this.save();
  }

  reloadLatestOrder(): void {
    const data = this.view();
    if (!data || this.loading() || this.saving()) return;
    const reload = (): void => void this.reload(data.order.id);
    if (!this.dirty()) {
      reload();
      return;
    }
    const label = this.saveConflict() ? 'Laatste versie laden' : 'Serverversie laden';
    this.ui.confirm({
      title: label,
      message: data.webOrder ? 'Je niet-opgeslagen wijzigingen worden vervangen door de laatste versie van de bestelling.'
        : 'Je niet-opgeslagen offertewijzigingen worden vervangen door de laatst opgeslagen versie.',
      confirmLabel: label,
      danger: true,
    }, reload);
  }

  patch(changes: Partial<SalesOrder>): void {
    if (!this.canEdit()) {
      this.ui.toast('Deze documentversie staat vast. Beheer partnerfacturen via de inkooporder; voor reguliere verkoop kun je een nieuwe kopie maken.', 'err');
      return;
    }
    this.saveError.set(null);
    this.enqueue((order) => ({ ...order, ...changes }));
  }

  setCustomer(customerId: number): void {
    const customer = this.customers().find((c) => c.id === customerId);
    this.patch({
      customerId,
      countryCode: customer?.countryCode ?? this.view()?.order.countryCode ?? null,
      incoterm: customer?.incoterm ?? 'DAP',
    });
  }

  /** An invoice or credit note has no "Geldig tot" on screen, yet the server refuses one before the date: it moves along. */
  setOrderDate(orderDate: string): void {
    const validUntil = this.view()?.order.validUntil;
    this.patch(this.isClaimDoc() && validUntil && validUntil < orderDate ? { orderDate, validUntil: orderDate } : { orderDate });
  }

  weekOf(productId: number): string {
    return this.view()?.order.lines.find((l) => l.productId === productId)?.deliveryWeek ?? '';
  }

  /** Announced order-step correction per line: the server rounds on save. */
  readonly linePending = signal<Record<number, number>>({});
  /** The line whose number is being typed, until the figures of the draft come back (figuresWaiting goes off). */
  private readonly typedLine = signal<number | null>(null);

  /**
   * The quantity lands in the draft at once. A figure off the order step is
   * kept as typed with a notice of what the server will make of it on save -
   * nothing is rounded under someone's fingers. A step of one (sold per
   * unit, or a document the server does not round) has nothing to announce.
   */
  setLineQuantity(productId: number, raw: number | null | ''): void {
    if (!this.mobileCommercialEditable()) return;
    if (raw === null || raw === '' || !Number.isFinite(raw) || raw < 0 || this.lineUnavailable(productId)) return;
    /* A credit note never exceeds what the invoice still allows, and prices the exact quantity: no order-step snap. */
    const cap = this.creditLineCap(productId);
    if (cap) {
      this.linePending.update((map) => { const next = { ...map }; delete next[productId]; return next; });
      this.setLine(productId, { quantity: Math.max(1, Math.min(cap.max, Math.round(raw))) }, true);
      return;
    }
    if (raw === 0 && this.currentQuantity(productId) > 0 && this.canToggleLineAvailability(productId)) {
      this.changeLineAvailability(productId, true); return;
    }
    const wanted = raw;
    const step = this.unitsPerStep(productId);
    const snapped = step > 1 ? roundToOrderStep(wanted, step) : wanted;
    const offStep = snapped !== wanted && wanted > 0;
    this.linePending.update((map) => {
      const next = { ...map };
      if (offStep) next[productId] = snapped;
      else delete next[productId];
      return next;
    });
    this.typedLine.set(productId);
    this.setLine(productId, { quantity: wanted }, true);
  }

  /* ---- typed per omdoos (2026-12-15) ------------------------------- */

  readonly quantityEntry = inject(SalesQuantityEntry);
  readonly quantityUnits = QUANTITY_UNITS;

  /** The boxes count omdozen: the choice, where quantities can be typed. A credit note gives back pieces. */
  entryByCarton(): boolean {
    return this.quantityEntry.byCarton() && this.mobileCommercialEditable() && !this.isCreditNoteDoc();
  }

  /** A number still being typed is priced first, so every box shows it in the unit just chosen. */
  setQuantityEntry(unit: string): void {
    this.flushPreview();
    this.quantityEntry.set(unit);
  }

  /** Sales units behind one typed unit of this line's box. */
  private entryUnits(productId: number): number {
    return this.entryByCarton() ? cartonUnits(this.products().find((product) => product.id === productId)) : 1;
  }

  /** "omdozen", else the line's own unit. */
  entryUnit(productId: number): string {
    return this.entryByCarton() ? 'omdozen' : this.lineUnit(productId).plural;
  }

  /** What the line's box shows: its quantity as the figures beside it have it, in the chosen unit. */
  entryQuantity(line: PricedLine): number {
    return inCartons(line.quantity, this.entryUnits(line.productId));
  }

  typeLineQuantity(productId: number, raw: number | null | ''): void {
    const units = this.entryUnits(productId);
    this.setLineQuantity(productId, typeof raw === 'number' && units > 1 ? Math.round(raw * units) : raw);
  }

  /** Saves the draft before an action reads the order on the server. */
  private async flushPendingEdits(): Promise<boolean> {
    this.linePending.set({});
    if (!(await this.flushTransport())) return false;
    do {
      if (!(await this.save())) return false;
    } while (this.dirty());
    return true;
  }

  /**
   * Sales units the next save rounds this line to. The server's 1 means it
   * does not round here (partner deal, container-cost pricing, split
   * allocation). Above 1 the document rounds, and a save rounds with the
   * product's step of today, not the one a loaded line was stamped with
   * before the product changed. A line not priced yet takes the product's
   * step; an older server sends none and rounds to full cartons.
   */
  private unitsPerStep(productId: number): number {
    const line = this.view()?.priced.lines.find((candidate) => candidate.productId === productId);
    /* Where the line can be switched the draft decides at once: for a moment after a press the answer on screen still
       says the other side. */
    if (line?.perPieceChoice === true) return this.linePerPiece(productId) ? 1 : this.stepWhenRounded(productId);
    const priced = line?.unitsPerOrderStep;
    const product = this.products().find((candidate) => candidate.id === productId);
    const server = priced != null && Number.isSafeInteger(priced) && priced >= 1 ? priced : null;
    return server !== null && (server === 1 || !product) ? server : unitsPerOrderStep(product);
  }

  /** The step a line rounds to when it does not count per piece: the product's of today, else the priced line's own. */
  private stepWhenRounded(productId: number): number {
    const product = this.products().find((candidate) => candidate.id === productId);
    if (product) return unitsPerOrderStep(product);
    const priced = this.view()?.priced.lines.find((line) => line.productId === productId)?.unitsPerOrderStep;
    return priced != null && Number.isSafeInteger(priced) && priced > 1 ? priced : 1;
  }

  /* ---- per piece on one line (2026-11-10) --------------------------- */

  /** The server offers the choice on this line: the document rounds and the product's order step is above 1. */
  perPieceChoice(productId: number): boolean {
    return this.view()?.priced.lines.find((line) => line.productId === productId)?.perPieceChoice === true;
  }

  /** The draft's choice: what the screen shows at once, before the answer. */
  linePerPiece(productId: number): boolean {
    return this.view()?.order.lines.find((line) => line.productId === productId)?.perPiece === true;
  }

  /** The quantity field wears the state: a line that can be switched and counts per piece. */
  perPieceOn(productId: number): boolean {
    return this.perPieceChoice(productId) && this.linePerPiece(productId);
  }

  /**
   * The switch is drawn on a line that counts per piece, and on one just switched back until it is saved. Every
   * other line stays as it was (all products are per omdoos: it would sit on every line, for a rare choice). The
   * way in is the notice with its "houden", which a number off the step always brings. A line at whole cartons
   * has no direct way in, though per piece still changes something there (the customer's quote link takes any
   * number, his documents count the line in pieces): type a number off the step, "houden", then the number wanted.
   */
  perPieceSwitch(productId: number): boolean {
    if (!this.mobileCommercialEditable() || !this.perPieceChoice(productId)) return false;
    return this.view()?.order.lines.find((line) => line.productId === productId)?.perPiece != null;
  }

  /**
   * The way out under a rounding notice: keep the typed number, per piece. Not beside the switch (a saved choice
   * just switched back): there the switch is the way back, one control at a time. Not while its own number is
   * still being typed either: the notice may come and go per digit, a 44 px button with it would move the card.
   */
  canKeepPieces(productId: number): boolean {
    return this.mobileCommercialEditable() && this.perPieceChoice(productId) && !this.linePerPiece(productId)
      && !this.perPieceSwitch(productId) && !(this.figuresWaiting() && this.typedLine() === productId);
  }

  /** "Stolp | Omdoos": the unit, then the product's order step, in the words of the notice beside it. */
  perPieceOptions(productId: number) {
    return perPieceOptions(this.lineOrderStep(productId), this.lineUnit(productId).singular);
  }

  /** The desk's hover text on the switch, which has no caption of its own: "Aantal per stolp of per omdoos". */
  perPieceTitle(productId: number): string {
    return `Aantal per ${this.lineUnit(productId).singular} of per ${this.lineOrderStep(productId) === 'PACKAGE' ? 'display' : 'omdoos'}`;
  }

  /** The cartons of a per-piece line whose last one is not full: "niet vol" / "laatste niet vol". */
  linePartCarton(line: PricedLine): string | null {
    return partCartonNote(line.perPiece === true, line.quantity, line.cartons,
      this.products().find((product) => product.id === line.productId)?.carton?.piecesPerCarton);
  }

  /** Per piece keeps the number as typed; back to the step announces what the server makes of it, as a typed number does. */
  setLinePerPiece(productId: number, on: boolean): void {
    if (!this.mobileCommercialEditable() || !this.perPieceChoice(productId) || this.lineUnavailable(productId)) return;
    if (this.linePerPiece(productId) === on) return;
    const stored = this.savedDocument()?.lines.some((line) => line.productId === productId && line.perPiece === true) ?? false;
    this.enqueue((order) => ({ ...order,
      lines: order.lines.map((line) => line.productId === productId ? salesLineWithPerPiece(line, on, stored) : line) }));
    if (this.linePerPiece(productId) !== on) return;
    const quantity = this.currentQuantity(productId);
    const snapped = on ? quantity : roundToOrderStep(quantity, this.stepWhenRounded(productId));
    this.linePending.update((map) => {
      const next = { ...map };
      if (snapped !== quantity && quantity > 0) next[productId] = snapped;
      else delete next[productId];
      return next;
    });
    this.keepPerPieceFocus(productId);
  }

  /**
   * The pressed control can go with the change: "houden" once the line counts per piece, the switch of a choice
   * taken back before it was saved. Focus then lands on the control that took its place (the switch's chosen side,
   * or "houden" again), so a keyboard or VoiceOver user goes on from this line and hears its state. The quantity
   * field is the last resort, and only for focus that sat on the control: a tap on the phone leaves none there,
   * and a field focused by script would raise the keyboard.
   */
  private keepPerPieceFocus(productId: number): void {
    const doc = this.host.nativeElement.ownerDocument;
    const scope = `[data-per-piece-line="${productId}"]`;
    const held = doc.activeElement instanceof Element && doc.activeElement.closest(scope) !== null;
    afterNextRender(() => {
      const active = doc.activeElement;
      if (active && active !== doc.body && active.isConnected) return;
      const host = this.host.nativeElement;
      const place = host.querySelector<HTMLElement>(`${scope} [aria-checked="true"]`)
        ?? host.querySelector<HTMLElement>(`button${scope}`)
        ?? (held ? host.querySelector<HTMLElement>(`[data-quantity-line="${productId}"]`) : null);
      place?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  /**
   * The picker may end its hint with "Per stuk kies je daarna op de regel": the server offers that choice on this
   * document (a line carries perPieceChoice, so it rounds and the server knows the choice) and the draft did not
   * just turn to exact pieces. An empty document, an exempt one or an older server: the hint does not promise it.
   */
  readonly perPieceOnLines = computed(() => {
    const data = this.view();
    return !!data && !isPartnerDocument(data.order) && data.order.markupMode !== 'CONTAINER_COST'
      && data.priced.lines.some((line) => line.perPieceChoice === true);
  });

  /**
   * After an answer: a quantity the server rounds up that nothing announced yet (a line added through the picker,
   * a container's exact pieces) gets the notice a typed one gets, and a line it does not round loses it. Only on
   * lines the server offers the choice on (an older server: none, so nothing changes) and only while the lines
   * can be edited: a fixed version is never rounded, whatever a preview of today's step says.
   */
  private announceRounding(priced: readonly PricedLine[], order: SalesOrder): void {
    if (!this.mobileCommercialEditable()) return;
    const pending = this.linePending();
    let next: Record<number, number> | null = null;
    for (const line of order.lines) {
      const answer = priced.find((candidate) => candidate.productId === line.productId);
      if (answer?.perPieceChoice !== true) continue;
      const to = !salesLineUnavailable(line) && line.perPiece !== true && line.quantity > 0 && answer.quantity > line.quantity
        ? answer.quantity : undefined;
      if (pending[line.productId] === to) continue;
      next ??= { ...pending };
      if (to === undefined) delete next[line.productId];
      else next[line.productId] = to;
    }
    if (next) this.linePending.set(next);
  }

  /** The product's "Verkocht per", for wording: the priced line's, else the catalogue's. */
  private lineOrderStep(productId: number): OrderStep {
    return this.view()?.priced.lines.find((line) => line.productId === productId)?.orderStep
      ?? orderStepOf(this.products().find((product) => product.id === productId));
  }

  /** "Volle doos" or "Per display van 8", before ": wordt 16". */
  lineStepNotice(productId: number): string {
    return orderStepNotice(this.lineOrderStep(productId), this.unitsPerStep(productId));
  }

  /** "volle dozen van 12 stolpen" / "displays van 8 bowls"; null when any whole number fits. */
  lineStepMultiple(productId: number, unitsPerStep: number): string | null {
    return orderStepMultiple(this.lineOrderStep(productId), unitsPerStep, this.lineUnit(productId));
  }

  setLine(productId: number,
          changes: { quantity?: number; unitPriceEur?: number | null; priceSource?: SalesLinePriceSource | null;
                     manualDiscountPct?: number; deliveryWeek?: string }, typing = false): void {
    if (changes.unitPriceEur !== undefined && changes.unitPriceEur !== null) {
      const cap = this.creditLineCap(productId);
      if (cap) {
        /* The invoiced price as he reads it (two decimals, rounded up) means the exact invoiced price. */
        const typed = Math.abs(changes.unitPriceEur - centUp(cap.priceMax)) < 1e-6 ? cap.priceMax : changes.unitPriceEur;
        const over = Number.isFinite(typed) && typed > cap.priceMax + 0.00005;
        this.creditPriceOver.update((map) => {
          if (over) return { ...map, [productId]: typed };
          if (map[productId] === undefined) return map;
          const next = { ...map }; delete next[productId]; return next;
        });
        changes = { ...changes, unitPriceEur: Math.max(0.0001, Math.min(cap.priceMax, Number.isFinite(typed) ? typed : cap.priceMax)) };
      }
    }
    if (!this.canEdit()) {
      const deliveryOnly = Object.keys(changes).length === 1
          && Object.prototype.hasOwnProperty.call(changes, 'deliveryWeek');
      if (deliveryOnly && this.canEditTerms()) {
        void this.saveDeliveryWeek(productId, changes.deliveryWeek?.trim() || null);
      }
      return;
    }
    this.enqueue((order) => ({
      ...order,
      lines: order.lines.map((line) =>
        line.productId === productId ? { ...line, ...changes } : line),
    }), typing);
  }

  private async saveDeliveryWeek(productId: number, deliveryWeek: string | null): Promise<void> {
    if (!(await this.flushTransport())) return;
    while (this.saveOperation) {
      if (!(await this.saveOperation)) return;
    }
    const current = this.view();
    /* canEditTerms already refuses an untaken website order; said again here because this is an autosave. */
    if (!current || !this.canEditTerms() || current.webOrder?.customerEditable) return;
    const submitted = structuredClone(current.order);
    const operation = (async (): Promise<boolean> => {
      this.saving.set(true);
      this.saveError.set(null);
      try {
        const saved = await this.sales.updateDeliveryTerms(submitted.id, [{ productId, deliveryWeek }], webOrderRevision(current));
        const latest = this.view();
        if (!latest || latest.order.id !== submitted.id) return true;
        const merged = mergeOrderAfterSave(saved.order, submitted, latest.order);
        this.adopt(saved);
        this.view.set({ ...saved, order: merged });
        if (this.dirty()) this.schedulePreview();
        return true;
      } catch (failure: unknown) {
        const message = messageOf(failure, 'Leverweek opslaan mislukt');
        if (isWebOrderConflict(failure)) {
          /* Same handling as every other write: only on the document it belongs to, reload when nothing is unsaved. */
          if (this.view()?.order.id !== submitted.id) { this.ui.toast(message, 'err'); return false; }
          if (!this.dirty()) { this.ui.toast(WEB_ORDER_RELOADED, 'err'); this.reloadAfterConflict(); return false; }
          this.ui.toast(message, 'err');
          this.showSaveConflict(message);
          return false;
        }
        this.saveError.set(message);
        this.ui.toast(message, 'err');
        return false;
      } finally { this.saving.set(false); }
    })();
    this.saveOperation = operation;
    await operation.finally(() => { if (this.saveOperation === operation) this.saveOperation = null; });
  }

  removeLine(productId: number): void {
    this.enqueue((order) => ({
      ...order,
      lines: order.lines.filter((line) => line.productId !== productId),
      /* Its omdozen leave the hand layout in the same change: a save never sends pallets with a product the order lost. */
      pallets: trimPallets(order.pallets, new Map([[productId, 0]])),
    }));
  }

  /* ---- free lines: an own line on the document, outside the tiers ---- */
  addExtraLine(): void {
    if (!this.canEdit()) return;
    this.enqueue((order) => ({
      ...order,
      extraLines: [...(order.extraLines ?? []), { description: '', quantity: 1, unitPriceEur: null }],
    }));
  }

  /** A free line's price field, like a product line's: two decimals rounded up at rest, the exact stored price with focus. */
  readonly extraPriceFocus = signal<number | null>(null);
  focusExtraPrice(index: number, price: number | null | undefined, event: FocusEvent): void {
    this.extraPriceFocus.set(index);
    if (price != null && hasSubCents(price)) selectAfterFocus(event);
  }
  shownExtraPrice(index: number, price: number | null | undefined): number | string | null | undefined {
    return this.extraPriceFocus() !== index && price != null && hasSubCents(price) ? centUp(price).toFixed(2) : price;
  }

  setExtraLine(index: number, changes: Partial<SalesExtraLine>): void {
    if (!this.canEdit() || this.extraLineLocked(this.view()?.order.extraLines?.[index])) return;
    this.enqueue((order) => ({
      ...order,
      extraLines: (order.extraLines ?? []).map((line, i) => (i === index ? { ...line, ...changes } : line)),
    }));
  }

  removeExtraLine(index: number): void {
    if (!this.canEdit() || this.extraLineLocked(this.view()?.order.extraLines?.[index])) return;
    this.enqueue((order) => ({
      ...order,
      extraLines: (order.extraLines ?? []).filter((_, i) => i !== index),
    }));
  }

  extraLineTotal(line: SalesExtraLine): number {
    return Math.round((line.quantity || 0) * (line.unitPriceEur || 0) * 100) / 100;
  }

  openPicker(): void {
    if (!this.mobileCommercialEditable() || this.isCreditNoteDoc()) return;
    /* Prices changed on the customer sheet in the meantime show too; until the answer the loaded ones stand. */
    this.loadAgreedPrices();
    /* What is coming, fresh for this pick; the last answer stands until the new one is in. */
    this.loadIncoming();
    void this.stockGuide.refresh();
    this.picking.set(true);
  }

  /* ---- what is coming (purchase orders): the picker's status and a short line's ---- */
  /** Per product id, as GET expected-stock?arrived=true answers; empty until the first answer is in. */
  readonly incomingItems = signal<ReadonlyMap<number, ExpectedStock>>(new Map());
  /**
   * 'failed': no answer is in hand and the last load failed, so the picker and a short line say so with a retry
   * instead of reading as "nothing is coming". 'loading': that retry runs. A refresh that fails while an answer
   * is on screen keeps that answer and stays 'ready'.
   */
  readonly incomingState = signal<'ready' | 'loading' | 'failed'>('ready');
  private readonly incomingToday = brusselsToday();
  private readonly incomingByProduct = computed(() => incomingMap([...this.incomingItems().values()], this.incomingToday));
  private incomingAsk = 0;
  /** The request whose answer is on screen; 0 while there is none. */
  private incomingShown = 0;
  /**
   * This document still has goods to deliver: not a credit note, not shipped, not a voorschot without a delivery,
   * not refused or cancelled. Only then a short line has a delivery term for what is coming to answer.
   */
  private readonly stillDelivers = computed(() => {
    const data = this.view();
    return !!data && !this.isCreditNoteDoc() && !data.order.goodsShippedAt && !skipsShipping(data)
      && data.order.status !== 'AFGEWEZEN' && data.order.status !== 'GEANNULEERD';
  });
  /** A line that is not covered by stock: its status needs the answer before the picker was ever opened. */
  private readonly incomingWanted = computed(() => this.stillDelivers() && !!this.view()?.priced.lines.some((line) => this.temporaryLine(line)?.short ?? !line.inStock));
  private readonly incomingLoader = effect(() => {
    if (this.incomingWanted()) untracked(() => this.loadIncoming());
  });
  /** A short line cannot say what is coming because the load failed (or its retry runs). */
  readonly incomingMissing = computed(() => this.stillDelivers() && this.incomingState() !== 'ready');

  private loadIncoming(): void {
    const ask = ++this.incomingAsk;
    this.sourcing.incomingStock().then((items) => {
      /* An older answer never replaces a newer one; a newer load that fails leaves the last answer standing. */
      if (ask < this.incomingShown) return;
      this.incomingShown = ask;
      this.incomingItems.set(new Map(items.map((item) => [item.productId, item])));
      this.incomingState.set('ready');
    }, () => {
      /* Said only with no answer in hand, and only by the newest request: an older one may still answer. */
      if (this.incomingShown === 0 && ask === this.incomingAsk) this.incomingState.set('failed');
    });
  }

  retryIncoming(): void {
    if (this.incomingState() !== 'failed') return;
    this.incomingState.set('loading');
    this.loadIncoming();
  }

  /** What is coming for the product of a line that stock does not cover (short, or not confirmed); null when nothing is, and on a document that delivers nothing any more. */
  lineComing(productId: number | null): Incoming | null {
    return productId === null || !this.stillDelivers() ? null : this.incomingByProduct().get(productId) ?? null;
  }

  /** Price the picker shows: what a new line of THIS order gets for that product, the customer's agreed price first. */
  readonly priceOf = (product: Product): number => this.agreedPrice(product) ?? this.standardPriceOf(product);

  /** The picker's quiet K on an agreed price: hovering (desk) or a long press (phone) names the standard price beside it. */
  readonly priceMarkOf = (product: Product): string | null => {
    if (this.agreedPrice(product) === null) return null;
    const standard = this.standardPriceOf(product);
    return standard > 0 ? `Klantprijs · standaard ${euroText(standard)}` : 'Klantprijs · geen standaardprijs';
  };

  /**
   * What THIS order charges for the product without an agreed price, as the server's
   * unitPriceFor: a fixed catalogue price holds under an order markup too.
   */
  private standardPriceOf(product: Product): number {
    const order = this.view()?.order;
    if (order?.markupMode === 'CONTAINER_COST') return product.landedCostEur ?? 0;
    if (order?.markupMode !== 'ORDER') return product.computedSalesPriceEur;
    if ((product.fixedSalesPriceEur ?? 0) > 0) return product.fixedSalesPriceEur!;
    const cost = product.landedCostEur ?? 0;
    const markup = order.orderMarkupPct ?? 0;
    return costPlusMarkup(cost, markup);
  }

  /** The customer's agreed price a new line of this document takes on save; null where none applies or none is loaded. */
  private agreedPrice(product: Product): number | null {
    const known = this.agreedPrices();
    if (!known || product.id == null || !this.pinsAgreedPrices() || known.customerId !== this.view()?.order.customerId) return null;
    return known.byProduct.get(product.id) ?? null;
  }

  /** Quietly (re)loads the active agreed prices of the draft's customer; without them the picker shows the catalogue price. */
  private loadAgreedPrices(): void {
    const customerId = untracked(() => this.agreedPricesCustomer());
    if (customerId === null) return;
    const ask = ++this.agreedPricesAsk;
    this.customerPriceApi.list(customerId).then((rows) => {
      /* An older answer never replaces a newer one; a newer load that fails leaves the last answer standing. */
      if (ask < this.agreedPricesShown) return;
      this.agreedPricesShown = ask;
      const byProduct = new Map<number, number>();
      for (const row of rows) if (row.status === 'ACTIVE' && row.priceExclVat > 0) byProduct.set(row.productId, row.priceExclVat);
      this.agreedPrices.set({ customerId, byProduct });
    }, () => undefined);
  }

  vatLabel(treatment: string): string { return vatTreatmentLabel(treatment); }

  /** A service by choice (Btw-regeling › Dienst): nothing is shipped, so no delivery, freight or incoterm. */
  readonly isServiceDoc = computed(() => isServiceTreatment(this.view()?.priced.totals.vatTreatment));
  /** The lines a service sells: its own lines that say what they are. */
  private serviceLines(data: SalesOrderView): number {
    return (data.order.extraLines ?? []).filter((line) => !!line.description?.trim()).length;
  }
  /** No Levering step: a document from Veilingverkopen (the meldingen shipped it) or a service. */
  readonly noDelivery = computed(() => this.reportLocked() || this.isServiceDoc());

  /**
   * The Btw-regeling control picked a route. The save runs here, not in the control: the control is
   * destroyed when its rail tab or phone step is left, and the repriced document must still land.
   */
  readonly saveVatChoice = async (route: SalesVatRoute, confirmed: boolean): Promise<void> => {
    const id = this.view()?.order.id;
    if (id == null) return;
    this.vatChoiceSaved(await this.vatChoiceApi.save(id, route, confirmed));
  };
  private readonly vatChoiceApi = inject(SalesVatChoiceApi);

  /** The server's repriced document replaces the one on screen. */
  vatChoiceSaved(updated: SalesOrderView): void {
    const current = this.view();
    if (!current || current.order.id !== updated.order.id) return;
    /* The control waits while the document is dirty, so this is a late answer under fresh edits: keep them and
       price the draft again on the stored new route (a save under way brings its own answer; a typing pause
       already waits to price). Never the stored document's pricing under unsaved edits. */
    if (this.dirty() || this.saving()) {
      if (!this.saving() && this.previewTimer === null) this.schedulePreview();
      return;
    }
    this.adopt(updated);
  }

  addLine(choice: { product: Product; quantity: number }): void {
    this.addLines([choice]);
  }

  /** Several products at once, ticked first and given their numbers afterwards, as on a purchase order. */
  addLines(choices: { product: Product; quantity: number }[]): void {
    this.picking.set(false);
    if (!choices.length) return;
    this.enqueue((order) => ({
      ...order,
      lines: [...order.lines, ...choices.map((choice) => ({
        id: null, productId: choice.product.id!, quantity: choice.quantity,
        unitPriceEur: null, manualDiscountPct: null, deliveryWeek: null }))],
    }));
  }

  /* ------------------------------------------------------------ quote */

  async openSend(): Promise<void> {
    if (this.webOrderOpen()) return;
    void this.quoteAiStatus.check();
    /* First save, then send: pressing Verstuur with unsaved changes
       writes them before anything leaves. */
    if (this.dirty() && !(await this.save())) return;
    /* Blocked is fine, silent is not: say the first open point and walk
       there, instead of a button that mysteriously does nothing. */
    const issues = this.sendIssues();
    if (issues.length) {
      this.ui.toast(issues[0], 'err');
      this.scrollToSection('quote-status');
      return;
    }
    if (!(await this.flushPendingEdits())) return;
    if (this.sendIssues().length) {
      this.ui.toast(this.sendIssues()[0], 'err');
      return;
    }
    this.sendMessage.set('');
    this.sendMode.set(this.sendChoice()?.defaultMode ?? 'approval');
    this.sendAgreedVia.set(null);
    this.sendSheet.set(true);
  }

  confirmSend(): void {
    if (this.sendsInvoice()) void this.sendWebOrderInvoice();
    else void this.send();
  }

  /** From the send sheet to the AI sheet: the plain sheet closes, its personal message is not used there. */
  openAiSend(): void {
    if (!this.aiOffered() || this.sending()) return;
    this.sendSheet.set(false);
    this.aiSendOpen.set(true);
  }

  /**
   * Versturen from the AI sheet: the same send as the plain one (same checks, same endpoint) with the words he kept as
   * the extra message; then, when he ticked it, the website login through the customer sheet's own "Login geven".
   */
  async sendWithAi(choice: QuoteAiSend): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    let actingId = this.view()?.order.id ?? -1;
    try {
      if (!(await this.flushPendingEdits())) return;
      const data = this.view();
      if (!data) return;
      actingId = data.order.id;
      if (this.sendIssues().length) {
        this.ui.toast(this.sendIssues()[0], 'err');
        return;
      }
      const sent = await leaveInvoice(this.ui, 'mail',
        accepted => this.quoteAi.send(data.order.id, choice, webOrderRevision(data), accepted));
      if (!sent) return;
      this.adopt(sent);
      this.mailVersion.update(n => n + 1);
      this.aiSendOpen.set(false);
      void this.work.refresh(true);
      this.ui.toast(webOrderSendCopy(data)?.toast ?? 'Offerte verstuurd naar de klant');
      if (choice.grantLogin && sent.order.customerId) await this.grantLoginAfterSend(sent.order.customerId);
      await this.router.navigate(['/sales', sent.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Versturen mislukt', actingId);
    } finally {
      this.sending.set(false);
    }
  }

  /** The website login after the quote left: "Login geven" with the customer's own address and its own mail. */
  private async grantLoginAfterSend(customerId: number): Promise<void> {
    try {
      const granted = await this.customerLogins.grantLogin(customerId, null);
      const toast = linkToast(granted.account.email, granted.invitation);
      const why = granted.invitation.error ?? toast.text;
      this.ui.toast(toast.kind === 'ok' ? 'Websitelogin gegeven · ' + toast.text
        : 'Websitelogin gegeven, maar ' + why.charAt(0).toLowerCase() + why.slice(1), toast.kind);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De websitelogin kon niet gegeven worden; doe het vanuit de klant.'), 'err');
    }
  }

  /**
   * "Factuur versturen" from the send sheet of a taken website order: the
   * server records how the customer agreed (other figures than the ordered
   * ones only), makes the invoice and mails it, or does nothing at all.
   * The screen then moves to the invoice.
   */
  async sendWebOrderInvoice(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    let actingId = this.view()?.order.id ?? -1;
    try {
      if (!(await this.flushPendingEdits())) return;
      const data = this.view();
      if (!data) return;
      actingId = data.order.id;
      if (this.sendIssues().length) {
        this.ui.toast(this.sendIssues()[0], 'err');
        return;
      }
      const choice = webOrderSendChoice(data);
      if (!webOrderInvoiceReady(choice, this.sendAgreedVia())) return;
      const agreedVia = choice!.needsAgreement ? this.sendAgreedVia() : null;
      const message = this.sendMessage();
      const invoice = await leaveInvoice(this.ui, 'mail', belowMinimumAccepted =>
        this.sales.invoiceWebOrder(data.order.id, { agreedVia, message, belowMinimumAccepted }, webOrderRevision(data)));
      if (!invoice) return;
      this.sendSheet.set(false);
      void this.work.refresh(true);
      this.ui.toast(`Factuur ${salesNumber(invoice.order)} verstuurd naar de klant`);
      await this.router.navigate(['/sales', invoice.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Factuur versturen mislukt', actingId);
    } finally {
      this.sending.set(false);
    }
  }

  async send(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    /* The document the send runs on; the failure handler must not act on another one that is on screen by then. */
    let actingId = this.view()?.order.id ?? -1;
    try {
      if (!(await this.flushPendingEdits())) return;
      const data = this.view();
      if (!data) return;
      actingId = data.order.id;
      if (this.sendIssues().length) {
        this.ui.toast(this.sendIssues()[0], 'err');
        return;
      }
      /* A document under the minimum order asks "Toch versturen?" first; a no keeps the sheet open. */
      const message = this.sendMessage();
      const sent = await leaveInvoice(this.ui, 'mail',
        (belowMinimumAccepted) => this.sales.sendQuote(data.order.id, message, webOrderRevision(data), belowMinimumAccepted));
      if (!sent) return;
      this.adopt(sent);
      this.mailVersion.update(n => n + 1);
      this.sendSheet.set(false);
      void this.work.refresh(true);
      this.ui.toast(webOrderSendCopy(data)?.toast ?? `${data.order.docType === 'CREDITNOTA' ? 'Creditnota' : data.order.docType === 'FACTUUR' ? 'Factuur' : 'Offerte'} verstuurd naar de klant`);
      await this.router.navigate(['/sales', sent.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Versturen mislukt', actingId);
    } finally {
      this.sending.set(false);
    }
  }

  /**
   * Puts a rejected quote back on concept.
   *
   * A "no" is rarely the end: usually it was too expensive or the delivery
   * date did not suit. Then you want to adjust that same quote and resend
   * instead of retyping everything.
   */
  openCancel(): void {
    this.cancelMessage.set('');
    /* A quote the customer never received is cancelled quietly; telling them is a choice. */
    const order = this.view()?.order;
    this.cancelNotify.set(this.cancelMailPossible() && (this.isWebOrder() || (isWebsiteQuoteRequest(order) && !order?.sentAt) || customerHasQuote(order)));
    this.cancelSheet.set(true);
  }

  async cancel(): Promise<void> {
    const data = this.view();
    if (!data || this.busy()) return;
    this.busy.set(true);
    try {
      const notify = this.cancelNotify() && this.cancelMailPossible();
      /* Cancelling an untaken website order also takes it; the cancellation is what the screen reports. */
      this.adopt(await this.sales.cancelQuote(data.order.id, this.cancelMessage(), notify, webOrderRevision(data)), false);
      if (notify) this.mailVersion.update(n => n + 1);
      this.cancelSheet.set(false);
      const what = isWebOrder(data) ? 'Bestelling' : 'Offerte';
      this.ui.toast(notify ? `${what} geannuleerd; de klant is verwittigd` : `${what} geannuleerd`);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Annuleren mislukt', data.order.id);
    } finally {
      this.busy.set(false);
    }
  }

  readonly canReopen = canReopenSalesDocument;
  readonly shippedDraftNote = SHIPPED_DRAFT_NOTE;
  reopen(): void {
    const data = this.view();
    if (!data || !this.canReopen(data) || this.busy() || this.saving() || this.sending() || this.documentMutationBusy() || this.dirty()) return;
    this.ui.confirm({ title: 'Terug naar concept',
      message: reopenMessage(data),
      confirmLabel: 'Heropenen als concept',
    }, () => { void this.confirmReopen(data.order.id); });
  }
  private async confirmReopen(orderId: number): Promise<void> {
    const data = this.view();
    if (!data || data.order.id !== orderId || !this.canReopen(data) || this.dirty() || this.busy() || this.saving() || this.sending() || this.documentMutationBusy()) return;
    this.documentMutationBusy.set(true); this.busy.set(true);
    try {
      const fresh = await this.sales.reopenQuote(orderId, webOrderRevision(data));
      if (this.view()?.order.id !== orderId) return;
      this.customerPortalLink.set(null);
      this.adopt(fresh);
      void this.loadCustomerPortalLink(orderId);
      void this.work.refresh(true);
      this.ui.toast(`${fresh.order.docType === 'CREDITNOTA' ? 'Creditnota' : fresh.order.docType === 'FACTUUR' ? 'Factuur' : 'Offerte'} staat weer op concept`);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Heropenen mislukt', orderId);
    } finally { this.documentMutationBusy.set(false); this.busy.set(false); }
  }

  /** Partner claims must be managed on their schedule; regular sales can start a clean copy. */
  async duplicate(): Promise<void> {
    const data = this.view();
    if (!data || this.busy()) return;
    /* An invoice from the meldingen is never copied (the server refuses): its way on is Veilingverkopen. */
    if (isReportBacked(data)) { await this.router.navigate(['/veilingverkopen']); return; }
    const purchaseId = this.advanceAgreement()?.purchaseOrderId ?? data.order.partnerPurchaseOrderId;
    if (this.advanceAgreement() || isPartnerDocument(data.order)) {
      if (purchaseId) await this.router.navigate(['/purchasing', purchaseId], { queryParams: { section: 'payments' } });
      else this.ui.toast('Beheer partnerfacturen vanuit de gekoppelde inkooporder.', 'err');
      return;
    }
    this.busy.set(true);
    try {
      const copy = await this.sales.duplicateOrder(data.order.id);
      this.ui.toast('Nieuwe conceptkopie gemaakt');
      await this.router.navigate(['/sales', copy.order.id, 'edit']);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Kopie maken mislukt'), 'err');
    } finally {
      this.busy.set(false);
    }
  }

  effectiveFreightStrategy(data: SalesOrderView): FreightPricingStrategy {
    return data.order.freightPricingStrategy
      ?? (data.order.manualFreightEur != null || isKarOrder(data.order) ? 'FIXED' : 'COUNTRY_PALLET');
  }

  /** The most recent step, shown next to the status badge. */
  readonly lastEvent = computed(() => this.history()[0] ?? null);

  toggleHistory(): void {
    this.historyOpen.set(!this.historyOpen());
  }

  /** History loads with the order: the status bar shows its last step. */
  protected async loadHistory(orderId: number): Promise<void> {
    try {
      this.history.set(await this.sales.history(orderId));
      this.historyOf.set(orderId);
    } catch {
      this.history.set([]);
      this.historyOf.set(null);
    }
  }

  /** Folds a line's delivery-term block open or closed. */
  toggleDelivery(productId: number): void {
    this.editingDelivery.set(this.editingDelivery() === productId ? null : productId);
  }

  /**
   * Opens the PDF sheet with the customer's language preselected.
   *
   * Preselected because nine times out of ten it is right - sending uses it
   * anyway. The pick-list is there for the tenth: a quick English copy for
   * someone passing it around internally, without touching the language on
   * the customer file.
   */
  async openPdfSheet(): Promise<void> {
    if (!(await this.flushTransport())) return;
    this.pdfLanguage.set(this.customerLanguage());
    const data = this.view();
    /* Prefilled with number and customer: recognisable in any download
       folder, and the sequence number stays in the name by default. */
    this.pdfFilename.set(data
      ? `${salesNumber(data.order)} - ${this.customerName() || 'klant'}`.trim()
      : '');
    this.pdfSheet.set(true);
  }

  /** The customer link to the share sheet (url and title only), where the browser can. */
  readonly linkShare = linkShareSupported();

  shareCustomerLink(): void {
    const portalLink = this.customerPortalLink();
    const data = this.view();
    if (!portalLink?.available || !portalLink.url || !data) return;
    void shareLink(portalLink.url, salesNumber(data.order));
  }

  async copyLink(): Promise<void> {
    const portalLink = this.customerPortalLink();
    if (!portalLink?.available || !portalLink.url) return;
    await navigator.clipboard.writeText(portalLink.url);
    this.ui.toast('Klantlink gekopieerd');
  }

  /* ---------------------------------------------------------- changes */

  /**
   * Adopts the customer's proposal.
   *
   * Either way their quantities land on the order and the quote falls back
   * to concept. The difference is what you do next: *Wijzigen* scrolls the
   * screen to the lines so you can adjust right away, *Overnemen* leaves it
   * as the customer asked. Two buttons instead of one, because "agreed" and
   * "agreed provided that" are two different answers.
   */
  approve(revision: QuoteRevision, thenEdit: boolean): void {
    this.ui.confirm(
      {
        title: thenEdit ? 'Overnemen en bijsturen' : 'Voorstel overnemen',
        message: thenEdit
          ? 'De aantallen van de klant komen op de order te staan. Daarna kan je ze zelf '
            + 'nog aanpassen voor je opnieuw verstuurt.'
          : 'De aantallen van de klant worden overgenomen. De offerte gaat terug naar '
            + 'concept zodat je nog kan bijsturen voor je opnieuw verstuurt.',
        confirmLabel: thenEdit ? 'Overnemen en bijsturen' : 'Overnemen',
      },
      async () => {
        const orderId = revision.salesOrderId;
        if (this.view()?.order.id !== orderId || this.busy()) return;
        this.busy.set(true);
        try {
          const fresh = await this.sales.approveRevision(revision.id, 'Verkoop', '');
          /* The tab counter and the bell must drop this immediately. */
          void this.work.refresh(true);
          if (this.view()?.order.id !== orderId) return;
          this.customerPortalLink.set(null);
          this.adopt(fresh);
          void this.loadCustomerPortalLink(orderId);
          await this.refreshRevisions(orderId);
          this.ui.toast(thenEdit ? 'Overgenomen — pas gerust nog aan' : 'Voorstel overgenomen');

          if (thenEdit) {
            /* Scroll to the lines: that is where you want to act now, and on
               a phone they sit a screen lower otherwise. */
            setTimeout(() => {
              document.getElementById('order-lines')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 100);
          }
        } catch (failure: unknown) {
          this.actionFailed(failure, 'Voorstel overnemen mislukt', orderId);
        } finally {
          this.busy.set(false);
        }
      },
    );
  }

  reject(revision: QuoteRevision): void {
    this.ui.confirm(
      {
        title: 'Voorstel afwijzen',
        message: 'De offerte blijft zoals ze verstuurd is.',
        confirmLabel: 'Afwijzen', danger: true,
      },
      async () => {
        const orderId = revision.salesOrderId;
        if (this.view()?.order.id !== orderId || this.busy()) return;
        this.busy.set(true);
        try {
          const fresh = await this.sales.rejectRevision(revision.id, 'Verkoop', '');
          void this.work.refresh(true);
          if (this.view()?.order.id !== orderId) return;
          this.adopt(fresh);
          await this.refreshRevisions(orderId);
          this.ui.toast('Voorstel afgewezen');
        } catch (failure: unknown) {
          this.actionFailed(failure, 'Voorstel afwijzen mislukt', orderId);
        } finally {
          this.busy.set(false);
        }
      },
    );
  }

  /** After an answer to a proposal. That answer is already given: a list that does not load is no failure of it. */
  private async refreshRevisions(orderId: number): Promise<void> {
    const revisions = await this.sales.revisionsFor(orderId).catch(() => null);
    if (revisions && this.view()?.order.id === orderId) this.revisions.set(revisions);
  }

  remove(): void {
    const data = this.view();
    if (!data || !this.canDelete() || this.deleting() || this.ui.confirmRequest() !== null) return;
    const label = data.webOrder ? 'Bestelling' : salesDocumentLabel(data.order.docType);
    const customer = this.customerName();
    this.ui.confirm(
      {
        title: `${label} verwijderen`,
        message: `Weet je zeker dat je ${label.toLowerCase()} `
          + `<b>${escapeHtml(salesNumber(data.order))}</b> van `
          + `<b>${escapeHtml(customer)}</b> wilt verwijderen?<br><br>`
          + (this.dirty() ? 'Niet-opgeslagen wijzigingen gaan ook verloren.<br><br>' : '')
          + TEMPORARY_DELETION_NOTICE,
        confirmLabel: 'Verwijderen', danger: true,
      },
      () => { void this.deleteAndLeave(data, label); },
    );
  }

  private async deleteAndLeave(
    data: SalesOrderView,
    label: string,
  ): Promise<void> {
    if (this.deleting()) return;
    this.deleting.set(true);
    try {
      await this.sales.deleteOrder(data.order.id, webOrderRevision(data));
      /* Prevent the unsaved-changes guard from trying to save a deleted row. */
      this.savedOrder.set(JSON.stringify(data.order));
      void this.work.refresh(true);
      this.ui.toast(`${label} verwijderd`);
      await this.router.navigate(['/sales']);
    } catch (failure: unknown) {
      this.actionFailed(failure, `${label} verwijderen mislukt`, data.order.id);
      this.deleting.set(false);
    }
  }
  /* --------------------------------------------------------- sections */

  /** Start with the customer context visible; pricing stays progressive. */
  readonly openSections = signal(new Set<string>(['order']));

  toggle(name: string): void {
    const next = new Set(this.openSections());
    if (next.has(name)) { next.delete(name); } else { next.add(name); }
    this.openSections.set(next);
  }

  isOpen(name: string): boolean {
    return this.openSections().has(name);
  }

  scrollToSection(id: string): void {
    /* A document from Veilingverkopen has no Levering: a jump there lands on Controle. */
    if (id === 'quote-logistics' && this.noDelivery()) id = 'quote-check';
    if (!this.desktop.active()) {
      const step = this.stepOf(id as (typeof this.workflowSections)[number]['id']);
      this.phoneStep.set(step);
      if (this.closedDuo()) {
        const section = document.getElementById(id) ?? document.getElementById(this.workflowSections[step].id);
        if (section) this.alignFoldedSection(section);
      } else if (this.landscapeEditor()) {
        afterNextRender(() => {
          if (!this.landscapeEditor() || this.phoneStep() !== step) return;
          const section = document.getElementById(id) ?? document.getElementById(this.workflowSections[step].id);
          if (section) this.alignFoldedSection(section);
          this.revealRailStep();
        }, { injector: this.injector });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    if (this.workflowSections.some((item) => item.id === id)) {
      this.activeSection.set(id as (typeof this.workflowSections)[number]['id']);
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private sectionReadingTop(): number {
    const host = this.host.nativeElement;
    const bar = host.querySelector('.appbar');
    // On the folded quotation the header leaves with the document. Even
    // a tap from the top must align to the inset left after that scroll.
    if (this.closedQuote()) {
      const inset = bar ? parseFloat(getComputedStyle(bar).paddingTop) || 0 : 0;
      return Math.max(inset, window.visualViewport?.offsetTop ?? 0);
    }
    const header = bar?.getBoundingClientRect().bottom ?? 0;
    // The side rail's bottom is near the bottom of the screen and cannot
    // serve as the reading line of a horizontal sticky navigation bar.
    if (this.closedDuo() || this.landscapeEditor()) return Math.max(header, window.visualViewport?.offsetTop ?? 0);
    if (deskViewport(window)) return header;
    return host.querySelector('.workflow-nav')?.getBoundingClientRect().bottom ?? header;
  }

  private alignFoldedSection(section: HTMLElement): void {
    // The form scrolls with the document. An instant jump keeps repeated
    // arrow taps from racing intermediate scroll events of earlier jumps.
    const page = document.scrollingElement ?? document.documentElement;
    const top = page.scrollTop + section.getBoundingClientRect().top - this.sectionReadingTop() - 8;
    window.scrollTo({ top, behavior: 'instant' });
    this.scheduleSectionUpdate();
  }

  private restorePhonePosition(): void {
    if (this.desktop.active() || !this.view()) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.host.nativeElement.contains(focused)
        && focused.matches('.workflow-content :is(input, textarea, select)')) {
      focused.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    } else if (this.phoneStep() > 0) {
      const section = document.getElementById(this.workflowSections[this.phoneStep()].id);
      if (section) {
        if (this.closedDuo() || this.landscapeEditor()) this.alignFoldedSection(section);
        else section.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
    this.scheduleSectionUpdate();
  }

  private revealRailStep(): void {
    // Scroll the list alone. scrollIntoView here would also move the page
    // and, with the keyboard up, may pan WebKit's visual viewport.
    const list = this.host.nativeElement.querySelector<HTMLElement>('.sales-step-list');
    if (!list || list.scrollHeight <= list.clientHeight) return;
    // Tabbing through the links must not pull the focused link out of view.
    const button = list.querySelector(':focus-visible') ?? list.children.item(this.phoneStepAt());
    if (!(button instanceof HTMLElement)) return;
    const top = button.offsetTop;
    const bottom = top + button.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  private sectionFrame: number | null = null;

  private scheduleSectionUpdate(): void {
    if (this.sectionFrame !== null) return;
    this.sectionFrame = requestAnimationFrame(() => {
      this.sectionFrame = null;
      this.updateActiveSection();
    });
  }

  /** Follow the section just below the sticky chrome, including at page end. */
  private updateActiveSection(): void {
    const sections = this.workflowSections.flatMap((item) => {
      const element = document.getElementById(item.id);
      return element ? [{ item, element }] : [];
    });
    if (!sections.length) return;

    const readingTop = this.sectionReadingTop();
    const activationLine = readingTop + 24;
    let current = sections[0].item.id;
    for (const section of sections) {
      if (section.element.getBoundingClientRect().top <= activationLine) {
        current = section.item.id;
      } else {
        break;
      }
    }
    const page = document.scrollingElement ?? document.documentElement;
    const atPageEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
    let visible = atPageEnd ? sections.at(-1)!.item.id : current;
    // When two steps share a screen, the field being edited wins. This
    // keeps its input mounted if the phone opens with the keyboard up.
    const field = document.activeElement;
    if (this.closedDuo() && field?.matches('input, textarea, select')) {
      const rect = field.getBoundingClientRect();
      const viewport = window.visualViewport;
      if (rect.bottom > readingTop && rect.top < (viewport ? viewport.offsetTop + viewport.height : window.innerHeight)) {
        visible = sections.find(({ element }) => element.contains(field))?.item.id ?? visible;
      }
    }
    this.activeSection.set(visible);
    if (this.closedDuo()) {
      this.phoneStep.set(this.stepOf(visible));
    }
    if (this.closedDuo() || this.landscapeEditor()) {
      this.revealRailStep();
    }
  }

  orderSummary(): string {
    const data = this.view();
    if (!data) return '';
    const customer = this.customers().find((c) => c.id === data.order.customerId);
    const parts = [customer?.company ?? 'Geen klant', data.order.countryCode ?? '',
        this.isServiceDoc() ? '' : data.order.incoterm ?? ''].filter(Boolean);
    return parts.join(' · ');
  }


  palletSummary(): string {
    const data = this.view();
    if (!data) return '';
    const totals = data.priced.totals;
    if (this.isLooseCartons(data)) {
      return `${this.countLabel(totals.cartons, 'doos', 'dozen')} · `
        + `${new CbmPipe().transform(totals.cbm)} · los geladen`;
    }
    const words = carrierWords(data.order.palletProfile);
    if (!totals.palletsManual) {
      return `automatisch · ${this.countLabel(automaticPallets(totals), words.one, words.other)}`;
    }
    const rest = totals.unassignedCartons > 0
        ? ` · ${this.countLabel(totals.unassignedCartons, 'doos', 'dozen')} los` : '';
    return `${this.countLabel(totals.palletsManual, words.one, words.other)} · handmatig${rest}`;
  }

  /* ---------------------------------------------------------- pallets */

  applyShippingPatch(changes: ShippingOrderPatch): void {
    this.enqueueShipping(order => ({ ...order, ...changes }));
  }

  private enqueueShipping(make: (order: SalesOrder) => SalesOrder | null): void {
    const data = this.view();
    if (!data || !this.canEditShipping()) return;
    const next = make(data.order);
    if (!next || !this.mobileAcceptsDraft(data, next)) return;
    this.view.set({ ...data, order: next });
    // The full draft may include a stock correction. Never submit that draft from a transport timer.
    if (data.order.goodsShippedAt) {
      this.saveError.set(null);
      this.schedulePreview();
      return;
    }
    this.transportQueued.set(true);
    this.saveError.set(null);
    this.schedulePreview();
    if (this.shippingTimer !== null) { clearTimeout(this.shippingTimer); this.shippingTimer = null; }
    /* A sent document's freight is saved once its basis can price: a rate still to be typed is not a refusal. */
    if (this.transportHold()) return;
    this.shippingTimer = setTimeout(() => { this.shippingTimer = null; void this.flushTransport(); }, 300);
  }

  flushTransport(): Promise<boolean> {
    if (this.shippingTimer !== null) { clearTimeout(this.shippingTimer); this.shippingTimer = null; }
    if (this.transportOperation) return this.transportOperation;
    /* Nothing of its own to save: a layout that followed the lines goes with the document's Opslaan. */
    if (!this.transportQueued()) return Promise.resolve(true);
    const hold = this.transportHold();
    if (hold) { this.saveError.set(hold); return Promise.resolve(false); }
    const operation = (async () => {
      this.transportSaving.set(true);
      try {
        /* Each save takes the queued change along; one made while it is under way queues again. */
        while (this.transportQueued() && this.shippingDirty()) {
          this.transportQueued.set(false);
          if (!(await this.save())) { this.transportQueued.set(true); return false; }
        }
        return true;
      } finally {
        this.transportSaving.set(false);
        if (!this.shippingDirty()) this.transportQueued.set(false);
      }
    })();
    this.transportOperation = operation;
    return operation.finally(() => { if (this.transportOperation === operation) this.transportOperation = null; });
  }

  /**
   * Klaar, ×, Escape, the backdrop: the sheet always closes. A refused save
   * stays in the Levering card, with Opnieuw and Wijzigingen weggooien.
   */
  closeShipping(): void {
    this.palletSheet.set(false);
    /* A save the server just refused is not sent again on its own; Opnieuw does that. */
    if (this.transportQueued() && !this.transportRefused()) void this.flushTransport();
  }

  /** "Wijzigingen weggooien": the transport as last saved; the rest of the draft stays. */
  discardTransport(): void {
    const data = this.view();
    if (!data || !this.savedOrder() || this.transportSaving()) return;
    if (this.shippingTimer !== null) { clearTimeout(this.shippingTimer); this.shippingTimer = null; }
    const saved = JSON.parse(this.savedOrder()) as SalesOrder;
    const order: Record<string, unknown> = { ...data.order };
    for (const field of shippingFields) order[field] = saved[field];
    this.view.set({ ...data, order: order as unknown as SalesOrder });
    this.transportQueued.set(false);
    this.saveError.set(null);
    this.schedulePreview();
  }

  handlePalletAction(event: ShippingPalletAction): void {
    switch (event.type) {
      case 'auto-layout': void this.autoLayout(); break;
      case 'add-pallet': this.addPallet(); break;
      case 'clear-layout': this.clearPallets(); break;
      case 'move-pallet': this.movePallet(event.index, event.direction); break;
      case 'reorder-pallet': this.reorderPallet(event.fromIndex, event.toIndex); break;
      case 'remove-pallet': this.removePallet(event.index); break;
      case 'rename-pallet': this.renamePallet(event.index, event.label); break;
      case 'set-pallet-type': this.setPalletType(event.index, event.palletType); break;
      case 'set-pallet-height': this.setPalletHeight(event.index, event.heightCm); break;
      case 'set-layout': this.enqueueShipping((order) => ({ ...order, pallets: event.pallets.map((pallet) => ({ ...pallet, items: pallet.items.map((item) => ({ ...item })) })) })); break;
      case 'add-item': this.addItem(event.palletIndex, event.productId); break;
      case 'set-item-cartons':
        this.setItemCartons(event.palletIndex, event.productId, event.cartons);
        break;
    }
  }

  palletCartonCount(pallet: OrderPallet): number {
    return pallet.items.reduce((sum, item) => sum + item.cartons, 0);
  }

  isLooseCartons(data: SalesOrderView): boolean {
    return data.order.loadMode === 'LOOSE_CARTONS';
  }

  freightStrategyLabel(data: SalesOrderView): string {
    const strategy = data.order.freightPricingStrategy
      ?? (data.order.manualFreightEur != null || isKarOrder(data.order) ? 'FIXED' : 'COUNTRY_PALLET');
    if (strategy === 'PER_CBM') return 'Tarief per m³';
    if (strategy === 'FIXED') return 'Vast bedrag';
    if (strategy === 'PICKUP') return 'Afhalen';
    if (strategy === 'CARRIER') {
      return this.carriers().find((carrier) => carrier.id === data.order.freightCarrierId)?.name
        ?? 'Verzendorganisatie';
    }
    return 'Landentarief';
  }

  freightBasisLabel(data: SalesOrderView): string {
    const strategy = data.order.freightPricingStrategy
      ?? (data.order.manualFreightEur != null || isKarOrder(data.order) ? 'FIXED' : 'COUNTRY_PALLET');
    if (strategy === 'FIXED') return 'vast bedrag';
    if (strategy === 'PER_CBM') {
      return `${new CbmPipe().transform(data.priced.totals.cbm)} · per m³`;
    }
    const totals = data.priced.totals;
    const words = carrierWords(data.order.palletProfile);
    return totals.palletsManual > 0
      ? `${this.countLabel(totals.palletsManual, words.one, words.other)} · handmatig`
      : this.countLabel(automaticPallets(totals), words.one, words.other);
  }

  /** The words of the order's carrier: pallet / pallets, or kar / karren on the Deense kar. */
  loadWords(data: SalesOrderView): CarrierWords {
    return carrierWords(data.order.palletProfile);
  }

  /** "pallet" or "pallets" ("kar" or "karren") for a count of the order's carriers. */
  loadNoun(data: SalesOrderView, count: number): string {
    return carrierNoun(count, this.loadWords(data));
  }

  /** A kar order's freight that cannot price yet, Vast bedrag without its amount as the switch to the kar leaves it: no "€ 0". */
  karFreightOpen(data: SalesOrderView): boolean {
    return isKarOrder(data.order) && freightGap(data.order) !== null;
  }

  private countLabel(count: number, singular: string, plural: string): string {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  /** Cartons of this product already on any pallet. */
  private assignedFor(productId: number): number {
    return (this.view()?.order.pallets ?? [])
        .flatMap((pallet) => pallet.items)
        .filter((item) => item.productId === productId)
        .reduce((sum, item) => sum + item.cartons, 0);
  }

  /** The catalogue by id: a hand pallet's height is judged as its omdozen go on it as full as they go (checkLayout). */
  private readonly layoutProducts = computed(() => new Map(this.products().flatMap((product) =>
    product.id == null ? [] : [[product.id, product] as const])));

  /** A hand layout as it stands: empty pallets, products gone, too high (estimated too), too heavy, too many or loose omdozen. */
  readonly layoutCheck = computed(() => {
    const data = this.view();
    return data && !this.isLooseCartons(data) && data.order.pallets.length ? checkLayout(data, this.layoutProducts()) : null;
  });

  /** Does the manual layout still match the order's cartons, the height and the weight? */
  layoutOk(): boolean {
    const check = this.layoutCheck();
    return !check || layoutComplete(check);
  }

  /** The pallets need a look: a product that fits no pallet, or a hand layout that is not complete. */
  layoutAttention(data: SalesOrderView): boolean {
    if (this.isLooseCartons(data)) return false;
    return !!data.priced.validation.productsWithoutPalletFit?.length || !this.layoutOk();
  }

  /** The pallets the order ships on: the hand layout, else the automatic count. */
  palletTotal(data: SalesOrderView): number {
    return shippedPallets(data.priced.totals);
  }

  /** The hero's pallet count: '–' rather than 0 when products fit no pallet. */
  palletFigure(data: SalesOrderView): string {
    const count = this.palletTotal(data);
    return !count && data.priced.validation.productsWithoutPalletFit?.length ? '–' : String(count);
  }

  /** The automatic pallets one line stands on, products sharing a pallet each counting it. */
  linePallets(data: SalesOrderView, line: PricedLine): number {
    return automaticLinePallets(data.priced.totals, line);
  }

  private overassigned(): boolean {
    const data = this.view();
    if (!data) return false;
    return data.priced.lines.some((line) =>
        this.assignedFor(line.productId) > line.cartons);
  }

  setPalletHeight(index: number, raw: string | number | null): void {
    const rounded = Math.round(Number(raw));
    /* The bounds the server counted with: the wood or the kar's base, and the document's height. */
    const data = this.view();
    const spec = data ? plannerSpec(data) : null;
    const minimum = Math.ceil(spec?.baseHeightCm ?? 14.4);
    const maximum = Math.floor(spec?.maxHeightCm ?? PALLET_LEGACY_MAX_HEIGHT_CM);
    const value = raw === '' || raw === null || !Number.isFinite(rounded) || rounded <= 0
      ? null
      : Math.max(minimum, Math.min(maximum, rounded));
    this.mutatePallets((pallets) => {
      if (pallets[index]) pallets[index] = { ...pallets[index], heightCm: value };
      return pallets;
    });
  }

  setPalletType(index: number, value: string): void {
    if (value === '__other__') {
      const custom = window.prompt('Soort pallet');
      if (!custom || !custom.trim()) return;
      value = custom.trim();
    }
    value = normalizeManualPalletType(value);
    this.mutatePallets((pallets) => {
      if (pallets[index]) pallets[index] = { ...pallets[index], type: value };
      return pallets;
    });
  }

  /*
   * Every pallet mutation clones and edits INSIDE the save queue's
   * builder. Cloning at click time captured a stale list: three quick
   * taps on "remove" all removed the same pallet from the same copy.
   */
  private mutatePallets(mutate: (pallets: OrderPallet[]) => OrderPallet[]): void {
    this.enqueueShipping((order) => ({
      ...order,
      pallets: mutate(order.pallets.map((pallet) => ({
        ...pallet,
        type: normalizeManualPalletType(pallet.type),
        items: pallet.items.map((item) => ({ ...item })),
      }))),
    }));
  }

  /**
   * "Zelf indelen" starts from the automatic pallets, one to one (copiedLayout: the server's layout under its
   * rule, every copied pallet of a PACKED document with the run it comes from). The figures are brought up to
   * date first, so the pallets are never cut from an older pallet type, height or quantity; a remake under a
   * hand layout copies from the figures of the draft without that layout (layoutFigures).
   */
  async autoLayout(): Promise<void> {
    if (!this.canEditShipping() || !(await this.pricingSettled())) return;
    const figures = await this.layoutFigures();
    if (figures) this.enqueueShipping((order) => ({ ...order, pallets: copiedLayout(order, figures) }));
  }

  /**
   * The figures a hand layout is copied from: those on screen, which pricingSettled has just brought up to date.
   * One exception (2026-11-26): a REMAKE ("Indeling opnieuw maken" after another pallet type, "Indeling
   * bijwerken") on a document that stores a spill. Under a hand layout the server counts on the stored spill
   * (its rule "a spill never costs a pallet" prices a document without its spill only while it has no hand
   * pallets), so the automatic pallets beneath the layout can be one carrier more than Automatisch shows, and a
   * remake copied that one more (the quote of 80 Rose in Dome 7×23 + 17 Flowerbox 16: 4 pallets where
   * Automatisch says 3). So the pallets are copied from what the server answers for this very draft WITHOUT its
   * hand layout: asked once, read only, nothing saved or shown in between. A remake then gives what Automatisch
   * followed by Zelf indelen gives. A document that stores no spill, and Zelf indelen from Automatisch, copy from
   * the figures on screen as they always did. Null: it could not be asked or the draft moved on; said, nothing changes.
   */
  private async layoutFigures(): Promise<SalesOrderView | null> {
    const data = this.view();
    if (!data || !data.order.pallets.length || !((data.order.palletSpillCm ?? 0) > 0)) return data;
    const bare: SalesOrder = { ...data.order, pallets: [] };
    try {
      const figures = await this.sales.previewOrder(bare.id, bare);
      const now = this.view()?.order;
      if (now && now.id === bare.id && layoutKey({ ...now, pallets: [] }) === layoutKey(bare)) return figures;
      this.ui.toast('De cijfers worden nog bijgewerkt; probeer het zo opnieuw.', 'err');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De indeling kon niet opnieuw worden gemaakt; probeer het zo opnieuw.'), 'err');
    }
    return null;
  }

  /** "Indeling bijwerken" (Levering): the hand layout made again for the order as it is now, with a way back. */
  async refreshLayout(): Promise<void> {
    const before = this.view()?.order.pallets;
    if (!before?.length) return;
    const snapshot = structuredClone(before);
    await this.autoLayout();
    if (this.view()?.order.pallets === before) return;
    this.ui.toast('Indeling bijgewerkt', 'ok', { label: 'Ongedaan maken', run: () => this.applyShippingPatch({ pallets: snapshot }) });
  }

  /** Waits until the figures belong to the draft on screen; says so when they cannot be brought up to date. */
  private async pricingSettled(): Promise<boolean> {
    for (let attempt = 0; attempt < 3 && this.pricingStale(); attempt++) {
      if (this.previewTimer !== null) { clearTimeout(this.previewTimer); this.previewTimer = null; }
      await this.preview();
    }
    if (!this.pricingStale()) return true;
    this.ui.toast(this.previewError() ?? 'De cijfers worden nog bijgewerkt; probeer het zo opnieuw.', 'err');
    return false;
  }

  /**
   * A lowered quantity takes its omdozen off the hand layout, the last
   * pallets first, once the quantity counts (it is priced or saved) and
   * never between two typed digits; a pallet left empty goes.
   */
  private layoutFollowsLines(): void {
    const data = this.view();
    if (!data || !this.canEdit() || !data.order.pallets.length) return;
    const limits = new Map<number, number>();
    for (const item of data.order.pallets.flatMap((pallet) => pallet.items)) {
      if (limits.has(item.productId)) continue;
      const line = data.order.lines.find((candidate) => candidate.productId === item.productId);
      const cartons = line ? this.draftCartons(line) : 0;
      if (cartons !== null) limits.set(item.productId, cartons);
    }
    const pallets = trimPallets(data.order.pallets, limits);
    if (pallets !== data.order.pallets) this.view.set({ ...data, order: { ...data.order, pallets } });
  }

  /** The whole omdozen the server will count for a draft line; null when this screen cannot tell. */
  private draftCartons(line: SalesOrder['lines'][number]): number | null {
    if (salesLineUnavailable(line)) return 0;
    const quantity = roundToOrderStep(Math.max(0, Number(line.quantity) || 0), this.unitsPerStep(line.productId));
    if (quantity <= 0) return 0;
    const priced = this.view()?.priced.lines.find((candidate) => candidate.productId === line.productId);
    if (priced && priced.quantity === quantity) return priced.cartons;
    const perCarton = this.products().find((product) => product.id === line.productId)?.carton?.piecesPerCarton;
    return perCarton && perCarton > 0 ? Math.ceil(quantity / perCarton) : null;
  }

  addPallet(): void {
    this.mutatePallets((pallets) => {
      pallets.push({ id: null, label: nextPalletLabel(pallets, carrierWords(this.view()?.order.palletProfile).label), type: palletTypeLabel(this.view()?.order.palletProfile),
        heightCm: null, items: [] });
      return pallets;
    });
  }

  /* Removing or moving renumbers the pallets still called "Pallet n" (or "Kar n"), so the pakbon never lists a number twice. */
  removePallet(index: number): void {
    this.mutatePallets((pallets) => {
      pallets.splice(index, 1);
      return relabelPallets(pallets);
    });
  }

  movePallet(index: number, direction: number): void {
    const count = this.view()?.order.pallets.length ?? 0;
    const target = index + direction;
    if (index < 0 || index >= count || target < 0 || target >= count) return;
    this.mutatePallets((pallets) => {
      [pallets[index], pallets[target]] = [pallets[target], pallets[index]];
      return relabelPallets(pallets);
    });
  }

  reorderPallet(fromIndex: number, toIndex: number): void {
    const count = this.view()?.order.pallets.length ?? 0;
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)
        || fromIndex === toIndex || fromIndex < 0 || toIndex < 0
        || fromIndex >= count || toIndex >= count) return;
    this.mutatePallets((pallets) => {
      const [moved] = pallets.splice(fromIndex, 1);
      pallets.splice(toIndex, 0, moved);
      return relabelPallets(pallets);
    });
  }

  renamePallet(index: number, label: string): void {
    this.mutatePallets((pallets) => {
      if (pallets[index]) pallets[index] = { ...pallets[index], label: label.trim() };
      return pallets;
    });
  }

  /** A product put on a pallet takes everything that is still loose; already on it, it grows by that. */
  addItem(palletIndex: number, productId: number): void {
    if (!productId) return;
    this.mutatePallets((pallets) => {
      const line = this.view()?.priced.lines.find((l) => l.productId === productId);
      const assigned = pallets.flatMap((pallet) => pallet.items)
          .filter((item) => item.productId === productId)
          .reduce((sum, item) => sum + item.cartons, 0);
      const remaining = line ? line.cartons - assigned : 0;
      const pallet = pallets[palletIndex];
      if (remaining > 0 && pallet) {
        const item = pallet.items.find((candidate) => candidate.productId === productId);
        if (item) item.cartons += remaining;
        else pallet.items.push({ productId, cartons: remaining });
      }
      return pallets;
    });
  }

  /** Never more than the line holds: what the other pallets carry is taken already; 0 takes the product off. */
  setItemCartons(palletIndex: number, productId: number, cartons: number): void {
    this.mutatePallets((pallets) => {
      const items = pallets[palletIndex]?.items ?? [];
      const index = items.findIndex((item) => item.productId === productId);
      if (index < 0) return pallets;
      const line = this.view()?.priced.lines.find((candidate) => candidate.productId === productId);
      const elsewhere = pallets.reduce((sum, pallet, at) => at === palletIndex ? sum
        : sum + pallet.items.filter((item) => item.productId === productId).reduce((total, item) => total + item.cartons, 0), 0);
      const count = Math.min(Math.max(0, (line?.cartons ?? 0) - elsewhere), Math.max(0, Math.floor(cartons || 0)));
      if (count <= 0) items.splice(index, 1);
      else items[index] = { ...items[index], cartons: count };
      return pallets;
    });
  }

  clearPallets(): void {
    this.applyShippingPatch({ pallets: [] });
  }

}
