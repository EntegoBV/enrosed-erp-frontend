import { CompanyResearchCard } from '../company-research/company-research-card';
import { PalletScanEntry } from './scan/pallet-scan-entry';
import { linkShareSupported, shareLink } from '../../core/api/share';
import { shownDifference } from '../../shared/money';
import { salesStockGuide } from '../../core/api/sales-stock-guide';
import { otherBasisPrice, productSalesUnit, salesQuantityDetail, salesQuantityLabel } from '../products/product-sales-unit';
import { canReopenSalesDocument, reopenMessage } from './sales-reopen';
import { canCreateCreditNote, creditNoteJourney, creditNoteNextStep, creditNoteSettlement, creditReasonLabel, isCreditNote, isDeadCreditNote } from './sales-credit-note';
import { SalesCreditNoteSheet } from './sales-credit-note-sheet';
import { SalesOffsetSheet } from './sales-offset-sheet';
import { salesAllProductsUnavailable, salesLineUnavailable, salesLineRequestedQuantity, salesUnavailableLineCount } from './sales-line-availability';
import { SalesSplitSheet } from './sales-split-sheet';
import { SalesFulfillmentCard } from './sales-fulfillment-card';
import { salesSplitBlockReason } from './sales-split-state';
import type { OrderPallet, SalesSplitResult } from '../../core/api/models';
import { shippingSnapshot } from '../../core/api/sales-shipping';
import { cancelledByCustomer, customerCanStillChange, customerMessageIsReadOnly, documentDeletable, isWebOrder, isWebOrderConflict, openDeliveryTerm, originalCustomerMessage, webOrderInvoiceable, webOrderRevision } from './quote-status';
import { SalesWebOrderNote } from './sales-web-order-note';
import { SalesCustomerAddressNotice } from './sales-customer-address-notice';
import { isServiceTreatment, vatTreatmentLabel } from './sales-vat-choice-state';
import { CustomerSheet } from '../customers/customer-sheet';
import { TEMPORARY_DELETION_NOTICE } from '../../shared/deleted-item-notice';
import { SalesInvoiceDeclaration } from './sales-invoice-declaration';
import { advanceInvoiceJourney, invoiceJourney } from './sales-invoice-journey';
import { REPORT_SHIPPED_LABEL, isReportBacked, reportShipSplits, shipsViaReports } from './report-backed';
import { reportBreakdownOf } from './report-backed-breakdown';
import { ReportBackedCostSheet, ReportCostRequest } from './report-backed-cost-sheet';
import { OrderPallets3d } from './order-pallets-3d';
import { orderPallets3d } from './order-pallets-3d-model';
import { layoutFixed } from './load-record-model';
import { reportLineCost, reportLineMargin, reportMeldingQuery, reportProceeds } from './report-backed-cost';
import { partnerShortName } from '../../shared/partner-short-name';
import { advanceContentsSummary, advancePlanningHint, isAdvanceInvoice } from './sales-advance-contents-state';
import { SalesAdvanceContents } from './sales-advance-contents';
import { SalesAdvanceInvoices } from './sales-advance-invoices';
import { SalesReceipts } from './sales-receipts';
import { DossierMail } from '../../shared/dossier-mail';
import { SalesDocumentNote } from './sales-document-note';
import { containerNumberHint, linkedPurchaseOrderId, salesContainerName, salesContainerNumber } from '../purchasing/container-name';
import { advanceInvoiceBlock, billingKind, billingTag, invoiceActionLabel, invoiceConfirmOptions, isAdvanceBillingInvoice, liveAdvances, quoteSettlement } from './sales-advance-billing';
import { SalesAdvanceBillingCard } from './sales-advance-billing-card';
import { SalesAdvanceDeductions } from './sales-advance-deductions';
import { SalesAdvanceInvoiceSheet } from './sales-advance-invoice-sheet';
import { canCreateInvoiceFromQuote, invoiceNotesAgreement, webOrderInvoiceFirst, webOrderInvoiceReady, webOrderNeedsApproval, webOrderNotice, webOrderSendChoice, webOrderSendCopy, webOrderSendsForApproval, WEB_ORDER_RELOADED } from './sales-invoice-actions';
import type { WebOrderAgreement, WebOrderSendMode } from './sales-invoice-actions';
import { leaveInvoice } from './sales-invoice-minimum';
import { SalesWebOrderSendChoice } from './sales-web-order-send-choice';
import { advanceAgreementFor, SalesAdvanceAgreement } from './sales-advance-agreement';
import { displayedPaymentTerms, displayedSalesProfit, isAdvanceDocument, isPartnerDocument, skipsShipping } from './sales-payment-state';
import { linePriceFigures, linePriceHint, linePriceState, linePriceSummary, type LinePriceState } from './line-price-source';
import { CustomerPriceSaveTrigger, SalesCustomerPriceSave, customerPriceCandidates, type CustomerPriceCandidate, type CustomerPricesSaved } from './sales-customer-price-save';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender, afterRenderEffect, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { documentTitle } from '../../core/platform/document-title';
import { Location, NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { SalesApi } from '../../core/api/sales-api';
import { CatalogApi } from '../../core/api/catalog-api';
import { ErpLists } from '../../core/api/erp-lists';
import { AuthImage } from '../../core/api/auth-image';
import { messageOf } from '../../core/api/errors';
import { SalesOrder,
  Category, Country, Customer, CustomerPortalLink, PricedLine, Product, ProductFamily,
  QuoteEvent, QuoteRevision, QuoteStatus,
  SalesOrderView,
} from '../../core/api/models';
import { HostBridge } from '../../core/platform/host-bridge';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import type { HostAction, HostMenuItem } from '../../core/platform/host';
import { stripSide } from '../../core/platform/nav-rail';
import { HostPage, HostStickyBand } from '../../shared/host-page';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { escapeHtml, Sheet, Ui } from '../../shared/ui';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import type { ContextMenuItem } from '../../shared/context-menu';
import { HybridActions } from '../../shared/hybrid-actions';
import { Icon } from '../../shared/icon';
import { WorkQueue } from '../../core/api/work-queue';
import {
  CbmPipe, DateNlPipe, DateTimeNlPipe, EurPipe, NumPipe, PctPipe, WeekNlPipe,
} from '../../shared/pipes';
import { QuantityPipe } from '../../shared/quantity.pipe';
import { STATUS_LABEL, customerHasQuote, isWebsiteQuoteRequest, statusClass, statusOf, websitePricesSeen } from './quote-status';
import {
  isLocallyDeletableSalesDocument,
} from './sales-list-swipe';
import { salesDocumentKind } from './partner-settlement';
import { salesLineSections } from './sales-product-line-groups';
import { toggleProductGroup as nextProductGroupDisclosure } from '../../shared/product-group-disclosure';
import { SalesPdfChoice, SalesPdfSheet } from './sales-pdf-sheet';
import { shippedPallets } from './pallet-stack';
import { carrierNoun, carrierWords, type CarrierWords } from './pallet-calculator-model';
import { freightGap, isKarOrder } from './shipping-planner-model';
import { salesNumber } from '../../shared/sales-number';
import { QuoteSendAi } from './quote-send-ai';
import { QuoteSendAiApi, QuoteSendAiStatus, type QuoteAiSend } from '../../core/api/quote-send-ai-api';
import { LoginRequestApi } from '../../core/api/login-request-api';
import { linkToast } from '../customers/customer-login-state';

type SalesDetailSectionId = 'sales-products' | 'sales-delivery' | 'sales-control' | 'sales-status';

/**
 * Read-first sales order.
 *
 * Looking at an order must be safe: this page contains no fields and never
 * changes commercial data. Actions that can alter the quote live in the
 * editor, behind one explicit button.
 */
@Component({
  selector: 'app-sales-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PalletScanEntry, CompanyResearchCard, SalesSplitSheet, SalesCustomerPriceSave, CustomerPriceSaveTrigger, SalesFulfillmentCard, SalesInvoiceDeclaration, SalesAdvanceContents, SalesAdvanceInvoices, SalesDocumentNote, DossierMail, SalesAdvanceAgreement, SalesReceipts, SalesCreditNoteSheet, SalesOffsetSheet, SalesAdvanceBillingCard, SalesAdvanceDeductions, SalesAdvanceInvoiceSheet, SalesWebOrderNote, SalesWebOrderSendChoice, SalesCustomerAddressNotice, CustomerSheet, RouterLink, NgTemplateOutlet, AuthImage, PageHeader, Sheet, SalesPdfSheet, Skeleton, CbmPipe, DateNlPipe,
            DateTimeNlPipe, EurPipe, NumPipe, QuantityPipe, PctPipe, WeekNlPipe, HostPage, HostStickyBand, ReportBackedCostSheet, OrderPallets3d, QuoteSendAi, HybridActions, Icon],
  template: `
    @if (view(); as data) {
      @if (cancelSheet()) {
        <app-sheet [title]="cancelLabel()" (closed)="cancelSheet.set(false)">
          <div body>
            <p class="small muted" style="margin-bottom:14px">
              @if (isWebOrder()) {
                De klant plaatste deze bestelling via de website. Ze gaat op “Geannuleerd”; de klant ziet dat onder Mijn bestellingen.
              } @else if (isRequest()) {
                De klant stuurde deze aanvraag via de website en kreeg nog geen offerte. Ze gaat op “Geannuleerd”; er volgt geen offerte. Heropenen kan later nog.
              } @else {
                De offerte gaat op “Geannuleerd” en kan niet meer aanvaard worden. Heropenen kan later nog; dan staat ze weer op concept.
              }
            </p>
            <div class="field">
              <label for="sv-cancel-message">Bericht aan de klant <span class="opt"></span></label>
              <textarea class="textarea" id="sv-cancel-message" rows="3" [value]="cancelMessage()"
                        (input)="cancelMessage.set($any($event.target).value)"
                        [placeholder]="isWebOrder() ? 'bijv. zoals afgesproken aan de telefoon' : isRequest() ? 'bijv. zoals afgesproken aan de telefoon; een nieuwe aanvraag is altijd welkom' : 'bijv. de gevraagde kleur is niet meer leverbaar; u krijgt een nieuwe offerte'"></textarea>
            </div>
            <label class="switch-row" [class.switch-row--on]="cancelNotify()">
              <span class="switch-row__copy">
                <b>Klant verwittigen per e-mail</b>
                <small>
                  @if (isWebOrder() && !customerEmail()) { De klantgegevens hebben geen e-mailadres: er vertrekt geen mail. De klant ziet de annulering onder Mijn bestellingen. }
                  @else if (isWebOrder()) { Naar de besteller, in de taal van de bestelling: de bestelling is geannuleerd. }
                  @else if (!customerEmail() && customerHasQuote(data.order)) { De klant heeft geen e-mailadres; de offertepagina toont wel dat ze geannuleerd is. }
                  @else if (!customerEmail()) { De klant heeft geen e-mailadres: er vertrekt geen mail. }
                  @else if (isRequest()) { Naar {{ customerEmail() }}, in de taal van de klant: de aanvraag is geannuleerd, er volgt geen offerte, met een knop om een nieuwe aanvraag te starten. }
                  @else if (customerHasQuote(data.order) && data.order.status !== 'CONCEPT') { Naar {{ customerEmail() }}, in de taal van de klant, met de link naar de offertepagina waar ze als geannuleerd staat. }
                  @else { Naar {{ customerEmail() }}, in de taal van de klant: de offerte is geannuleerd. }
                </small>
              </span>
              <input class="switch-row__input" type="checkbox" role="switch" [attr.aria-checked]="cancelNotify()"
                     [disabled]="!cancelMailPossible()" [checked]="cancelNotify()" (change)="cancelNotify.set($any($event.target).checked)" />
              <span class="switch-row__track" aria-hidden="true"><i></i></span>
            </label>
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" (click)="cancelSheet.set(false)">Terug</button>
            <button class="btn btn--primary" type="button" [disabled]="cancelling()" (click)="cancel()">
              {{ cancelling() ? 'Bezig…' : cancelLabel() }}
            </button>
          </div>
        </app-sheet>
      }

      @if (takeSheet()) {
        <app-sheet title="Bestelling in verwerking nemen?" (closed)="takeSheet.set(false)">
          <div body><p style="font-size:14.5px;line-height:1.55">De klant kan de bestelling daarna niet meer wijzigen of annuleren op de website en krijgt hiervan een e-mail.</p></div>
          <div foot style="display:contents">
            <button class="btn" type="button" data-initial-focus (click)="takeSheet.set(false)">Terug</button>
            <button class="btn btn--primary" type="button" [disabled]="invoiceBusy()" (click)="take()">{{ invoiceBusy() ? 'Bezig…' : 'In verwerking nemen' }}</button>
          </div>
        </app-sheet>
      }

      @if (splitOpen()) { <app-sales-split-sheet [view]="data" [externalBusy]="invoiceBusy() || sendingQuote()" (busyChange)="splitBusy.set($event)" (saved)="splitSaved($event)" (closed)="closeSplit()" /> }
      @if (creditSheetOpen()) { <app-sales-credit-note-sheet [invoiceId]="data.order.id" (closed)="creditSheetOpen.set(false)" (created)="creditCreated($event)" /> }
      @if (advanceSheetOpen()) { <app-sales-advance-invoice-sheet [view]="data" (closed)="advanceSheetOpen.set(false)" (conflict)="reloadAfterConflict()" /> }
      @if (offsetOpen()) { <app-sales-offset-sheet [credit]="data" [targetId]="offsetTarget()" (closed)="offsetOpen.set(false)" (changed)="offsetApplied($event)" /> }
      @if (customerPriceSaveOpen() && data.order.customerId != null) {
        <app-sales-customer-price-save [customerId]="data.order.customerId" [customerName]="customerName()" [salesOrderId]="data.order.id"
                                       [candidates]="customerPriceCandidates()" (saved)="customerPricesSaved($event)" (closed)="customerPriceSaveOpen.set(false)" />
      }
      @if (returnSheet(); as ret) {
        <app-sheet title="Goederen terug in voorraad" variant="ios" (closed)="returnSheet.set(null)">
          <div body>
            <p class="ship-intro">Deze aantallen komen als retour terug in de voorraad op {{ ret.number }}. Beschadigde stukken boek je daarna apart af als beschadigd. Dit gebeurt één keer.</p>
            <ul class="ship-lines">
              @for (row of ret.rows; track $index) {
                <li>
                  @if (row.photoUrl) { <img class="ship-line__photo" [appAuthSrc]="row.photoUrl" alt="" /> } @else { <span class="ship-line__photo ship-line__photo--empty" aria-hidden="true">◈</span> }
                  <div class="ship-line__copy"><strong>{{ row.name }}</strong><span>+{{ row.qty | num }} {{ row.unitLabel }}</span></div>
                  <div class="ship-line__stock">@if (row.before !== null) { <small>voorraad</small><span>{{ row.before | num }} <b aria-hidden="true">→</b> {{ row.after | num }}</span> } @else { <small>voorraad</small><span>onbekend</span> }</div>
                </li>
              }
            </ul>
          </div>
          <div foot style="display:contents">
            <button class="btn" type="button" (click)="returnSheet.set(null)">Annuleren</button>
            <span class="spacer"></span>
            <button class="btn btn--primary" type="button" [disabled]="invoiceBusy()" (click)="confirmReturnGoods()">{{ invoiceBusy() ? 'Bezig…' : 'Retour boeken' }}</button>
          </div>
        </app-sheet>
      }

      @let viewPallet3d = pallets3d();
      @if (viewPallet3d !== null) {
        <app-order-pallets-3d [view]="data" [products]="products()" [start]="viewPallet3d" (closed)="pallets3d.set(null)"
                              [handLayout]="layoutable()" (layout)="saveLayout($event)" />
      }

      @if (pdfSheet()) {
        <app-sales-pdf-sheet
          [orderId]="data.order.id"
          [orderNumber]="salesNumber(data.order)"
          [customerName]="customerName()"
          [customerLanguage]="customer()?.language ?? 'NL'"
          [invoice]="isInvoice()"
          [creditNote]="isCreditNote()"
          [agreementQuote]="!!advanceAgreement()"
          [initialChoice]="pdfInitialChoice()"
          [view]="data"
          [products]="products()"
          [handLayout]="layoutable()"
          (layout)="saveLayout($event)"
          (closed)="closePdfSheet()"
        />
      }

      @if (customerSheet(); as customer) {
        <app-customer-sheet [customer]="customer" [countries]="countries()" [removable]="false"
                            (closed)="customerSheet.set(null)" (saved)="customerSaved()" />
      }

      @if (desktop.active()) {
        <app-page-header [title]="salesNumber(data.order)" [tabName]="customerName() + '\n' + salesNumber(data.order)" [subtitle]="customerName()"
                         [showBack]="true" [showBell]="false">
          @if (canCancel()) {
            <button class="btn btn--sm" type="button" [disabled]="cancelling()" (click)="openCancel()">
              {{ cancelLabel('Annuleren') }}
            </button>
          } @else if (canCancelCredit()) {
            <button class="btn btn--sm" type="button" [disabled]="invoiceBusy()" (click)="cancelCredit()">Annuleren</button>
          }
          @if (!isCreditNote() && !isWebOrder() && !splitBlockReason(data)) { <button class="btn btn--sm" type="button" [disabled]="invoiceBusy() || sendingQuote()" (click)="openSplit()">Order splitsen</button> }
          <button class="btn btn--sm" type="button" [disabled]="downloading()"
                  (click)="downloadPdf()">
            {{ downloading() ? 'Even wachten…' : 'PDF' }}
          </button>
          <a class="btn btn--sm" [class.btn--primary]="!webOrderOpen()" [routerLink]="['/sales', data.order.id, 'edit']">
            {{ actionLabel() }}
          </a>
          @if (webOrderOpen()) {
            <button class="btn btn--primary btn--sm" type="button" [disabled]="invoiceBusy()" (click)="openTake()">In verwerking nemen</button>
          }
        </app-page-header>
      }

      @if (hybridQuote()) {
        <app-hybrid-actions [items]="quoteActions()" primary="edit"
                            [title]="salesNumber(data.order)" (pick)="pickQuoteAction($event)" />
      } @else if (hybrid()) {
        <app-page-header [title]="salesNumber(data.order)" [large]="false" [hidePhoneBack]="true" [showBell]="false">
          <app-hybrid-actions [items]="quoteActions()" primary="edit" [title]="salesNumber(data.order)"
                              (pick)="pickQuoteAction($event)" />
        </app-page-header>
      } @else if (closedQuote()) {
        <span #quoteSlot class="shero-slot" aria-hidden="true"></span>
      }

      <ng-template #advanceBilling>
        <app-sales-advance-billing [view]="data" variant="ios" [blocked]="invoiceBusy() || sendingQuote() || invoiceBlockedByOrder(data)" (create)="openAdvanceSheet()" (finalInvoice)="makeInvoice(data)" />
      </ng-template>
      <ng-template #advanceTerms>
        @if (advanceAgreement(); as agreement) {
          <app-sales-advance-agreement [agreement]="agreement" />
        }
      </ng-template>
      <main class="content sales-view-page erp-workspace erp-workspace--detail erp-workspace--sales" [class.anim-rise]="!closedQuote()" [class.sales-view-page--hybrid-quote]="hybridQuote()" [hostPage]="hostPage()" (hostAction)="hostAction($event)">
        <div class="sales-summary" [class.sales-summary--side]="wideQuote()" [attr.tabindex]="wideQuote() ? 0 : null"
             [attr.role]="wideQuote() ? 'region' : null" [attr.aria-label]="wideQuote() ? 'Offerteoverzicht en voorschotten' : null">
        <section class="sales-hero erp-workspace__hero" [class.sales-hero--credit]="isCreditNote()" [class.sales-hero--folded]="closedQuote()" id="sales-overview" aria-labelledby="sales-overview-title">
          @if (!desktop.active() && !closedQuote() && !hybrid()) {
            <div class="shero-bar">
              @if (!canvas.webSide()) {
                <button class="shero-back" type="button" aria-label="Terug" (click)="goBack()">‹</button>
              }
              <span class="shero-spacer" [attr.data-document]="salesNumber(data.order)"></span>
              @if (canCancel()) {
                <button class="shero-pdf" type="button" [disabled]="cancelling()" [attr.aria-label]="isWebOrder() ? cancelLabel() : null" (click)="openCancel()">Annuleren</button>
              } @else if (canCancelCredit()) {
                <button class="shero-pdf" type="button" [disabled]="invoiceBusy()" (click)="cancelCredit()">Annuleren</button>
              }
              <button class="shero-pdf" type="button" [disabled]="downloading()" (click)="downloadPdf()">
                {{ downloading() ? '…' : 'PDF' }}
              </button>
              @if (!isCreditNote() || data.order.status === 'CONCEPT') { <a class="shero-edit" [routerLink]="['/sales', data.order.id, 'edit']">{{ actionLabel() }}</a> }
            </div>
          }
          <div class="sales-hero__top">
            <div class="sales-hero__identity">
              <span class="eyebrow">{{ documentKind() }}@if (hybridQuote() || ((closedQuote() || wideQuote()) && data.order.number)) { <span class="shero-number">· {{ salesNumber(data.order) }}</span> }@if (isCreditNote() && data.creditedInvoiceNumber && !isPartnerDocument(data.order)) { · op {{ data.creditedInvoiceNumber }} }</span>
              <h1 id="sales-overview-title">
                @if (customer()) {
                  <!-- The name opens the customer sheet (Klant bewerken, as in Klanten) over the document. -->
                  <button class="hero-customer" type="button" aria-haspopup="dialog" (click)="openCustomer()"><span class="hero-customer__name">{{ customerName() }}</span><span class="hero-customer__chev" aria-hidden="true">›</span></button>
                } @else { {{ customerName() }} }
              </h1>
              <p>
                {{ data.order.orderDate | dateNl }}
                <span aria-hidden="true"> · </span>
                @if (isCreditNote()) { {{ creditReason() }}@if (data.creditedInvoiceNumber) { <span aria-hidden="true"> · </span>op factuur <a class="sales-hero__link" [routerLink]="['/sales', data.creditedInvoiceId]">{{ data.creditedInvoiceNumber }}</a> } }
                @else { {{ countryName() }} }
                @if (containerId(); as purchaseId) {
                  <span aria-hidden="true"> · </span>{{ isPartnerDocument(data.order) ? '' : 'uit ' }}<a class="sales-hero__link" [routerLink]="['/purchasing', purchaseId]" [attr.title]="containerNumber() ? 'Inkooporder ' + containerNumber() : null">{{ containerLabel() }}</a>
                }
                @if (data.order.sourceQuoteId && data.sourceQuoteNumber) {
                  <span aria-hidden="true"> · </span>uit offerte <a class="sales-hero__link" [routerLink]="['/sales', data.order.sourceQuoteId]">{{ data.sourceQuoteNumber }}</a>
                }
                @if (data.invoicedAsId) {
                  <span aria-hidden="true"> · </span>{{ !data.invoicedAs ? '' : data.invoiceStatus === 'CONCEPT' ? 'factuur in concept ' : 'factuur ' }}<a class="sales-hero__link" [routerLink]="['/sales', data.invoicedAsId]">{{ data.invoicedAs || 'Conceptfactuur' }}</a>
                }
                @if (data.advanceBilling?.stage === 'ADVANCE' && billingQuoteId()) {
                  <span aria-hidden="true"> · </span>voorschot op offerte <a class="sales-hero__link" [routerLink]="['/sales', billingQuoteId()]">{{ data.advanceBilling?.quoteNumber || 'bekijken' }}</a>
                }
                @if (reportBacked(data)) { <span aria-hidden="true"> · </span><a class="sales-hero__link" routerLink="/veilingverkopen" [queryParams]="reportMeldingLink()">uit veilingverkopen</a> }
              </p>
            </div>
            @if (closedQuote()) {
              <div class="shero-tools" [class.shero-tools--rail]="quoteFitsRail()"
                   role="group" [attr.aria-label]="'Offerte ' + salesNumber(data.order)">
                <button type="button" (click)="goBack()">
                  <app-icon name="chevron-left" [size]="20" />Terug
                </button>
                <button #railPdf type="button" aria-haspopup="dialog" [disabled]="downloading()"
                        (click)="railPdf.focus({ preventScroll: true }); downloadPdf()">
                  <app-icon name="pdf" [size]="20" />PDF
                </button>
                <a [routerLink]="['/sales', data.order.id, 'edit']">
                  <app-icon name="pencil" [size]="19" />Beheren
                </a>
              </div>
            }
            <div class="sales-hero__badges">
              @if (isWebOrder()) {
                <span class="website-request-pill">
                  <span aria-hidden="true">↗</span> Websitebestelling
                </span>
              } @else if (websiteRequest(data.order)) {
                <span class="website-request-pill">
                  <span aria-hidden="true">↗</span> Websiteaanvraag
                </span>
              }
              <span class="status-pill" [class]="'status-pill status-pill--' + statusOf(data).cls">
                <span aria-hidden="true"></span>{{ statusOf(data).label }}
              </span>
            </div>
          </div>

          <div class="hero-facts" aria-label="Offerte in cijfers">
            @if (isAdvanceInvoice(data)) {
            <div><span>Producten</span><strong>{{ advanceSummary(data).lines ?? '—' }}</strong><small>{{ advanceSummary(data).pieces }}</small></div>
            <div><span>Lading container</span><strong>{{ advanceSummary(data).load }}</strong><small>{{ advanceSummary(data).volume }}</small></div>
            } @else if (isServiceDoc() && !isCreditNote()) {
            <!-- A service (Btw-regeling › Dienst): what it is, in place of pieces and pallets. -->
            <div><span>Regels</span><strong>{{ (data.order.extraLines ?? []).length }}</strong><small>zonder producten</small></div>
            <div><span>Soort</span><strong>Dienst</strong><small>geen levering</small></div>
            } @else {<div>
              <span>Producten</span>
              <strong>{{ data.priced.lines.length }}</strong>
              <small>{{ data.priced.totals.pieces | num }} {{ quantityLabel(data.priced.lines) }}</small>
            </div>
            @if (isCreditNote()) {
            <div>
              <span>Afgehandeld</span>
              <strong>{{ data.order.status === 'CONCEPT' ? '—' : ((creditSettlement().offsetEur + creditSettlement().refundedEur) | eur: 0) }}</strong>
              <small>{{ data.order.status === 'CONCEPT' ? 'nog niet uitgereikt' : 'verrekend of terugbetaald' }}</small>
            </div>
            } @else if (reportBacked(data)) {
            <!-- From Veilingverkopen: nothing is delivered; what the meldingen brought in is the figure. -->
            <div>
              <span>Netto opbrengst</span>
              <strong>{{ reportNetFigure() === null ? '—' : (reportNetFigure()! | eur: 0) }}</strong>
              <small>{{ reportMeldingenLine() }}</small>
            </div>
            } @else {
            <div>
              <span>Levering</span>
              @if (isLooseCartons(data)) {
                <strong>{{ data.priced.totals.cbm | cbm }}</strong>
                <small>
                  {{ data.priced.totals.cartons | num }}
                  {{ data.priced.totals.cartons === 1 ? 'losse doos' : 'losse dozen' }}
                </small>
              } @else {
                <strong>{{ palletCount(data) | num }}</strong>
                <small>{{ loadNoun(data, palletCount(data)) }}</small>
              }
            </div>
            }
            }
            <div class="hero-facts__total">
              @if (advanceAgreement()) {
                <span>Betaalplan</span><strong>{{ advanceAgreement()!.rows.length }} termijnen</strong><small>Slotfactuur na verkoop</small>
              } @else {
              <span>{{ isCreditNote() ? 'Totaal creditnota' : isInvoice() ? 'Factuurtotaal' : 'Offertetotaal' }}</span>
              <strong>{{ data.priced.totals.total | eur: (isPartnerDocument(data.order) ? 2 : 0) }}</strong>
              <small>{{ data.priced.totals.vatLegalMention ? 'BTW verlegd' : 'excl. BTW' }}</small>
              }
            </div>
          </div>

          <!-- The agreement in one glass row: what used to be its own
               Offertedetails card lives with the rest of the header. -->
          <div class="hero-details">
            @if (isCreditNote()) {
              <span><small>Tegoed incl. btw</small><b>{{ (data.order.status === 'CONCEPT' ? data.priced.totals.totalInclVat : creditSettlement().openEur) | eur }}</b></span>
              @if (data.creditedInvoiceId) { <a [routerLink]="['/sales', data.creditedInvoiceId]"><small>Factuur</small><b>{{ data.creditedInvoiceNumber }} ›</b></a> } @else { <span><small>Factuur</small><b>—</b></span> }
              <span><small>Reden</small><b>{{ creditReason() }}</b></span>
            } @else {
            @if (isInvoice()) {
              <span><small>Vervaldatum</small><b>{{ data.order.invoiceDueDate | dateNl }}</b></span>
            } @else {
              <span><small>Geldig tot</small><b>{{ data.order.validUntil | dateNl }}</b></span>
            }
            @if (customer()) {
              <button type="button" aria-haspopup="dialog" (click)="openCustomer()">
                <small>Contact</small><b>{{ customer()?.contact || '—' }}</b>
              </button>
            } @else {
              <span><small>Contact</small><b>—</b></span>
            }
            <span class="hero-details__pay">
              <small>Betaling</small>
              <b>{{ desktop.active() ? paymentTerms() : paymentShort() }}</b>
            </span>
            }
            <span><small>BTW</small><b>{{ data.priced.totals.vatLegalMention ? 'verlegd · 0%' : (data.priced.totals.vatRatePct | pct: 0) }}</b></span>
            @if (isInvoice() && data.creditNotes?.length) {
              <a class="hero-details__credited" [routerLink]="['/sales', data.creditNotes![0].id]"><small>Gecrediteerd</small><b>{{ data.creditNotes![0].status === 'CONCEPT' ? (data.creditNotes![0].number || 'Creditnota') + ' · concept' : (data.creditedEur | eur) + ' · ' + data.creditNotes![0].number }}{{ data.creditNotes!.length > 1 ? ' +' + (data.creditNotes!.length - 1) : '' }} ›</b></a>
            }
          </div>

          <!-- The inkoop journey, retold for a quote or an invoice; on the
               desktop the badges and the rail already say where it stands. -->
          @if (!desktop.active()) {
          <div class="stepper hero-stepper"
               [attr.aria-label]="isCreditNote() ? 'Status van de creditnota' : isInvoice() ? 'Status van de factuur' : 'Status van de offerte'">
            @for (step of journey(data.order); track step.label; let last = $last) {
              <div class="stepper__step" [attr.aria-current]="['now', 'stop', 'wait'].includes(step.state) ? 'step' : null"
                   [class.stepper__step--done]="step.state === 'done'"
                   [class.stepper__step--now]="step.state === 'now'"
                   [class.hero-stepper__step--danger]="step.kind === 'danger'"
                   [class.hero-stepper__step--gold]="step.kind === 'gold'"
                   [class.hero-stepper__step--muted]="step.kind === 'muted'">
                @if (step.label === 'Concept' && !isInvoice() && canReopen(data)) {
                  <button class="status-reopen" type="button" [disabled]="invoiceBusy() || sendingQuote() || splitBusy()" (click)="reopen()" aria-label="Heropenen als concept">↶ Concept</button>
                } @else {<span class="stepper__dot" aria-hidden="true">{{ step.mark }}</span>
                <span class="stepper__label">{{ step.label }}</span>}
              </div>
              @if (!last) {
                <span class="stepper__line" [class.stepper__line--done]="step.state === 'done'"></span>
              }
            }
          </div>
          }

          @if (isInvoice() && canReopen(data)) {
            <button class="status-reopen invoice-reopen" type="button" aria-haspopup="dialog"
                    [disabled]="invoiceBusy() || sendingQuote() || splitBusy()" (click)="reopen()">Heropenen en bewerken</button>
          }
          @if (isCreditNote()) {
            <div class="credit-strip" [class.credit-strip--done]="data.order.status !== 'CONCEPT' && !creditDead() && creditSettlement().openEur <= 0" [class.credit-strip--dead]="creditDead()">
              <span>{{ data.order.status === 'CONCEPT' ? 'Tegoed na uitreiken' : creditDead() ? 'Geannuleerd' : creditSettlement().openEur > 0 ? 'Tegoed' : 'Afgehandeld' }}</span>
              <strong>{{ creditDead() ? (creditSettlement().tegoedEur | eur) + ' vervallen' : data.order.status !== 'CONCEPT' && creditSettlement().openEur <= 0 ? ('✓ ' + (creditSettlement().tegoedEur | eur)) : '− ' + ((data.order.status === 'CONCEPT' ? data.priced.totals.totalInclVat : creditSettlement().openEur) | eur) }}</strong>
            </div>
          } @else if (!isServiceDoc()) {
          <div class="profit-strip">
            <span>{{ isAdvance(data.order) ? 'Voorschot = financiering' : isPartnerDocument(data.order) ? 'Gerealiseerd resultaat' : 'Winst' }}</span>
            <strong [class.profit-strip__negative]="displayedProfit(data) < 0">
              {{ signedMoney(displayedProfit(data)) }}
            </strong>
          </div>
          }
        </section>

          @if (wideQuote()) {
            <ng-container [ngTemplateOutlet]="advanceBilling" />
            <ng-container [ngTemplateOutlet]="advanceTerms" />
          }
        </div>

        <app-pallet-scan-entry class="scan-summary" [view]="data" [customer]="customerName()" />

        <!-- The state of a website order is the first thing to read: straight under the hero. On a phone it also
             carries the primary action, which otherwise sits three screens down in 'Volgende stap'. -->
        @if (webOrderNotice(); as notice) {
          <div class="web-order-banner">
            <p role="status"><span aria-hidden="true">↗</span> <b>Websitebestelling</b> · {{ notice.lead }}</p>
            @for (line of notice.lines; track line.text) { <p [class.web-order-banner__gold]="line.gold">{{ line.text }}</p> }
            @if (webOrderOpen() && !desktop.active()) {
              <button class="btn btn--primary btn--block web-order-banner__take" type="button" [disabled]="invoiceBusy()" (click)="openTake()">In verwerking nemen</button>
            }
          </div>
        } @else if (websiteRequest(data.order) && !isWebOrder()) {
          <!-- A website request still to answer: first whether the customer already saw prices on the website. -->
          <div class="web-order-banner">
            <p role="status"><span aria-hidden="true">↗ </span>Websiteaanvraag · <b>{{ websitePricesSeen(data).text }}</b></p>
          </div>
        }
        @if (websiteRequest(data.order) || (isWebOrder() && data.order.status === 'CONCEPT')) {
          <app-company-research kind="SALE" [requestId]="data.order.id" [compact]="true"
            [identity]="data.order.customerId + '|' + customer()?.company + '|' + customer()?.countryCode + '|' + customer()?.vatNumber" />
        }
        <!-- The customer record lacks the address an invoice needs: said where staff work on the document, with the
             delivery address of the order as the one-step fix. Renders nothing (and takes no room) otherwise. -->
        <app-sales-customer-address-notice [view]="data" [blocked]="invoiceBusy() || sendingQuote()" (changed)="customerAddressTaken($event)" />
        <app-dossier-mail kind="sales" [recordId]="data.order.id" [version]="mailVersion()" [sale]="data" [history]="history()" />
        <app-sales-advance-invoices [order]="data.order" [containerName]="containerLabel()" />
        @if (!wideQuote()) { <ng-container [ngTemplateOutlet]="advanceBilling" /> }
        @if (data.fulfillment) { <app-sales-fulfillment-card [view]="data" [blocked]="invoiceBusy() || sendingQuote()" (changed)="fulfillmentChanged($event)" /> }
        <app-sales-document-note [notes]="customerNote(data)" [fromCustomer]="customerAuthoredMessage(data)" [order]="!!(data.webOrder || data.delivery)" />
        <!-- Mounted only when there is something to show: an empty host with its margin would move every plain document. -->
        @if (data.webOrder || data.delivery) {
          <app-sales-web-order-note class="web-order-note" [view]="data" [blocked]="invoiceBusy() || sendingQuote()" (changed)="show($event); mailVersion.set(mailVersion() + 1)" />
        }

        @if (!wideQuote()) { <ng-container [ngTemplateOutlet]="advanceTerms" /> }
        <!-- The four-stop rail walks a phone through the document; a desk
             shows every section at once and needs no such bar. -->
        @if (!desktop.active()) {
        <nav #detailNav class="sales-section-nav workflow-nav erp-workspace__section-nav" hostStickyBand aria-label="Onderdelen van het verkoopdocument">
          <button class="erp-workspace__section-link" type="button"
                  [class.erp-workspace__section-link--active]="activeDetailSection() === 'sales-products'"
                  [class.workflow-nav__active]="activeDetailSection() === 'sales-products'"
                  [class.active]="activeDetailSection() === 'sales-products'"
                  [attr.aria-current]="activeDetailSection() === 'sales-products' ? 'true' : null"
                  (click)="scrollToSection('sales-products')">
            <span class="workflow-nav__mark erp-workspace__section-mark" aria-hidden="true">1</span>
            <span class="workflow-nav__copy erp-workspace__section-copy"><b>{{ isServiceDoc() ? 'Regels' : 'Producten' }}</b>
              <small>{{ isAdvanceInvoice(data) ? advanceSummary(data).productLines : isServiceDoc() ? (data.order.extraLines ?? []).length + ((data.order.extraLines ?? []).length === 1 ? ' regel' : ' regels') : data.priced.lines.length + (data.priced.lines.length === 1 ? ' regel' : ' regels') }}</small></span>
          </button>
          @if (!reportBacked(data) && !isServiceDoc()) {
          <button class="erp-workspace__section-link" type="button"
                  [class.erp-workspace__section-link--active]="activeDetailSection() === 'sales-delivery'"
                  [class.workflow-nav__active]="activeDetailSection() === 'sales-delivery'"
                  [class.active]="activeDetailSection() === 'sales-delivery'"
                  [attr.aria-current]="activeDetailSection() === 'sales-delivery' ? 'true' : null"
                  (click)="scrollToSection('sales-delivery')">
            <span class="workflow-nav__mark erp-workspace__section-mark" aria-hidden="true">2</span>
            <span class="workflow-nav__copy erp-workspace__section-copy"><b>Levering</b><small>{{ isCreditNote() ? 'Geen levering · creditnota' : deliveryState(data) }}</small></span>
          </button>
          }
          <button class="erp-workspace__section-link" type="button"
                  [class.erp-workspace__section-link--active]="activeDetailSection() === 'sales-control'"
                  [class.workflow-nav__active]="activeDetailSection() === 'sales-control'"
                  [class.active]="activeDetailSection() === 'sales-control'"
                  [attr.aria-current]="activeDetailSection() === 'sales-control' ? 'true' : null"
                  (click)="scrollToSection('sales-control')">
            <span class="workflow-nav__mark erp-workspace__section-mark" aria-hidden="true">{{ reportBacked(data) || isServiceDoc() ? 2 : 3 }}</span>
            <span class="workflow-nav__copy erp-workspace__section-copy"><b>Controle</b><small>{{ data.priced.totals.total | eur: (isPartnerDocument(data.order) ? 2 : 0) }}</small></span>
          </button>
          <button class="erp-workspace__section-link" type="button"
                  [class.erp-workspace__section-link--active]="activeDetailSection() === 'sales-status'"
                  [class.workflow-nav__active]="activeDetailSection() === 'sales-status'"
                  [class.active]="activeDetailSection() === 'sales-status'"
                  [attr.aria-current]="activeDetailSection() === 'sales-status' ? 'true' : null"
                  (click)="scrollToSection('sales-status')">
            <span class="workflow-nav__mark erp-workspace__section-mark" aria-hidden="true">{{ reportBacked(data) || isServiceDoc() ? 3 : 4 }}</span>
            <span class="workflow-nav__copy erp-workspace__section-copy"><b>Status</b><small>{{ statusOf(data).label }}</small></span>
          </button>
        </nav>
        }

        @if (pendingRevision(); as revision) {
          <section class="revision-alert" aria-labelledby="revision-alert-title">
            <span class="revision-alert__icon" aria-hidden="true">⇄</span>
            <div>
              <span class="eyebrow">Klant wacht op ons</span>
              <h2 id="revision-alert-title">De klant vraagt een wijziging</h2>
              <p>
                {{ revision.proposedBy || 'De klant' }} stuurde een voorstel met
                {{ revision.lines.length }} gewijzigde regel(s).
              </p>
            </div>
            <a class="btn btn--primary btn--sm" [routerLink]="['/sales', data.order.id, 'edit']">
              Beoordelen
            </a>
          </section>
        }

        <div class="sales-layout erp-workspace__layout">
          <div class="sales-main erp-workspace__content">
            @if (isAdvanceInvoice(data)) { <section id="sales-products" class="erp-workspace__section"><app-sales-advance-contents [view]="data" [products]="products()" /></section> } @else {<section class="section-card products-card erp-workspace__section" id="sales-products" aria-labelledby="sales-lines-title">
              <header class="section-card__head">
                <div>
                  <span class="section-kicker">Orderinhoud</span>
                  <h2 id="sales-lines-title">{{ isServiceDoc() ? 'Regels' : 'Producten' }}</h2>
                </div>
                <div class="line-head-tools">
                  @if (showsMargin() && !isServiceDoc()) {
                  <div class="profit-mode" role="group" aria-label="Winstbedrag tonen per verkoopeenheid of per regel">
                    <button type="button" [class.profit-mode__active]="profitMode() === 'UNIT'" [attr.aria-pressed]="profitMode() === 'UNIT'"
                            (click)="profitMode.set('UNIT')">Per eenheid</button>
                    <button type="button" [class.profit-mode__active]="profitMode() === 'LINE'" [attr.aria-pressed]="profitMode() === 'LINE'"
                            (click)="profitMode.set('LINE')">Hele regel</button>
                  </div>
                  }
                  <span class="section-count">
                    {{ isServiceDoc() ? (data.order.extraLines ?? []).length : data.priced.lines.length }}
                    {{ (isServiceDoc() ? (data.order.extraLines ?? []).length : data.priced.lines.length) === 1 ? 'regel' : 'regels' }}
                  </span>
                </div>
              </header>

            @if (!isCreditNote() && !reportBacked(data) && !data.order.goodsShippedAt) {
              @if (stockGuide.failed()) { <p class="alert alert--warn" role="alert">Tijdelijke voorraad niet geladen. Je ziet de gewone voorraad.</p> }
              @else if (stockGuide.snapshot()?.enabled) {
                <p class="small muted" style="padding:8px 16px;line-height:1.45">Tijdelijke verkoopvoorraad aan. Controleer de levertermijn op het klantdocument.</p>
              }
            }
              <div class="product-lines purchase-model-list">
                @for (section of lineSections(); track section.key) {
                  <section class="purchase-category" [attr.aria-labelledby]="salesCategoryHeadingId(section.key)">
                    <h3 class="purchase-category__head" [id]="salesCategoryHeadingId(section.key)">
                      <span>{{ section.label }}</span>
                      <small>{{ section.families.length }} {{ section.families.length === 1 ? 'model' : 'modellen' }} ·
                        {{ section.lines.length }} {{ section.lines.length === 1 ? 'variant' : 'varianten' }}</small>
                    </h3>
                    <div class="purchase-category__models">
                      @for (group of section.families; track group.key) {
                        <section class="purchase-model"
                                 [class.purchase-model--family]="group.familyId !== null"
                                 [class.purchase-model--standalone]="group.familyId === null"
                                 [class.purchase-model--open]="productGroupOpen(group.key)">
                          <button class="purchase-model__head" type="button"
                                  [id]="productGroupPanelId(group.key) + '-toggle'"
                                  [attr.aria-expanded]="productGroupOpen(group.key)"
                                  [attr.aria-controls]="productGroupPanelId(group.key)"
                                  (click)="toggleProductGroup(group.key)">
                            @if (group.photoUrl; as photo) {
                              <img class="purchase-model__photo" [appAuthSrc]="photo" alt="" />
                            } @else {
                              <span class="purchase-model__photo purchase-model__photo--empty" aria-hidden="true">◈</span>
                            }
                            <span class="purchase-model__copy">
                              <small>{{ group.familyId === null ? 'Product' : 'Productmodel' }}</small>
                              <strong>{{ group.label }}</strong>
                              <span>
                                {{ group.lines.length }} {{ group.lines.length === 1 ? 'variant' : 'varianten' }}
                                @if (group.swatches.length) {
                                  <span class="purchase-model__swatches" aria-label="Kleuren in dit model">
                                    @for (swatch of group.swatches.slice(0, 8); track swatch.key) {
                                      <i class="product-colour-dot"
                                         [class.product-colour-dot--empty]="!swatch.hex"
                                         [style.background]="swatch.hex || 'transparent'"
                                         [title]="swatch.label"></i>
                                    }
                                    @if (group.swatches.length > 8) {
                                      <small>+{{ group.swatches.length - 8 }}</small>
                                    }
                                  </span>
                                }
                              </span>
                              @if (unavailableLineCount(group.lines); as count) {
                                <span class="unavailable-model-label">{{ count === group.lines.length ? 'Tijdelijk niet beschikbaar' : count + ' niet beschikbaar' }}</span>
                              }
                            </span>
                            <span class="purchase-model__totals">
                              <strong>{{ group.pieces | num }} {{ quantityLabel(group.lines) }}</strong>
                              <small>{{ group.cartons | num }} dozen · {{ group.cbm | cbm }}</small>
                              @if (unavailableLineCount(group.lines) === group.lines.length) {
                                <small class="purchase-model__cost-label">Niet meegerekend</small><b>—</b>
                              } @else {
                                <small class="purchase-model__cost-label">{{ profitMode() === 'UNIT' ? 'Gem. netto / eenheid' : 'Netto verkoop' }}</small>
                                <b>{{ profitMode() === 'UNIT' ? (averageGroupUnitPrice(group.totalEur, group.pieces) | eur: 2) : (group.totalEur | eur) }}</b>
                              }
                            </span>
                            <svg class="purchase-model__chevron" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                              <path d="m6.5 8 3.5 3.5L13.5 8" fill="none" stroke="currentColor"
                                    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                            </svg>
                          </button>
                          @if (productGroupOpen(group.key)) {
                            <div class="purchase-model__variants"
                                 [id]="productGroupPanelId(group.key)"
                                 role="region"
                                 [attr.aria-labelledby]="productGroupPanelId(group.key) + '-toggle'">
                            @for (line of group.lines; track line.productId; let variantIndex = $index) {
                              <ng-container *ngTemplateOutlet="salesVariant; context: {
                                $implicit: line, group: group, section: section, variantIndex: variantIndex
                              }" />
                            }
                            </div>
                          }
                        </section>
                      }
                    </div>
                  </section>
                } @empty {
                  <!-- A service has no products by design: no empty state asking for one. -->
                  @if (!isServiceDoc()) {
                  <div class="products-empty">
                    <span aria-hidden="true">◇</span>
                    <strong>Nog geen producten</strong>
                    <p>Open Bewerken om de eerste productregel toe te voegen.</p>
                  </div>
                  }
                }
                <!-- Typed prices that are not the customer's own: one press makes them the customer's (klantprijzen). -->
                @if (customerPriceCandidates().length; as count) {
                  <app-customer-price-save-trigger variant="phone" [count]="count" (pressed)="customerPriceSaveOpen.set(true)" />
                }

                @if ((data.priced.extraLines ?? []).length) {
                  <section class="extra-lines extra-lines--read" aria-label="Andere regels">
                    <div class="extra-lines__head">
                      <strong>Andere regels</strong>
                      <small>Eigen lijnen op het document, buiten de staffels</small>
                    </div>
                    @for (extra of data.priced.extraLines ?? []; track $index) {
                      <div class="extra-line extra-line--read">
                        <span class="extra-line__what"><b>{{ extra.description }}</b><small>{{ extra.quantity | quantity }} × {{ extra.unitPrice | eur: 2 }}</small></span>
                        <strong class="num extra-line__total">{{ extra.total | eur }}</strong>
                      </div>
                    }
                  </section>
                }

                <ng-template #salesVariant let-line let-group="group" let-section="section"
                             let-variantIndex="variantIndex">
                  <article class="sales-line" [class.sales-line--variant]="group.familyId !== null" [class.sales-line--unavailable]="lineUnavailable(line)">
                    <a class="sales-line__identity" [routerLink]="['/products', line.productId]"
                       [title]="line.description + ' openen'">
                      @if (line.photoUrl) {
                        <img class="sales-line__photo" [appAuthSrc]="line.photoUrl" alt="" />
                      } @else {
                        <span class="sales-line__photo sales-line__photo--empty" aria-hidden="true">◈</span>
                      }
                      <span class="sales-line__copy">
                        <small>
                          @if (group.familyId === null) {
                            Regel {{ salesLineNumber(line.productId) }} · {{ section.label }}
                          } @else {
                            Variant {{ variantIndex + 1 }} van {{ group.lines.length }}
                            @if (line.sku) { · <span class="mono">{{ line.sku }}</span> }
                          }
                        </small>
                        <strong>{{ group.familyId === null
                          ? line.description
                          : salesVariantTitle(line.productId, line.description) }}</strong>
                        <span class="purchase-line__meta">
                          @if (productFor(line.productId); as product) {
                            @if (product.colour; as colour) {
                              <i class="product-colour-dot"
                                 [class.product-colour-dot--empty]="!product.colourHex"
                                 [style.background]="product.colourHex || 'transparent'" aria-hidden="true"></i>
                              <b>{{ colour }}</b>
                            }
                            @if (product.variantSize; as size) {
                              @if (product.colour) { <span aria-hidden="true"> · </span> }
                              <b>{{ size }}</b>
                            }
                          }
                          @if (group.familyId === null && line.sku) {
                            <span aria-hidden="true"> · </span><span class="mono">{{ line.sku }}</span>
                          }
                        </span>
                      </span>
                    </a>

                    @if (lineUnavailable(line)) {
                      <div class="line-unavailable">
                        <strong>Tijdelijk niet beschikbaar</strong>
                        <span>0 {{ lineUnit(line.productId).short }} · Niet meegerekend</span>
                        @if (lineRequestedQuantity(line); as requested) { <small>Oorspronkelijk aangevraagd: {{ requested | num }} {{ lineUnit(line.productId).short }}</small> }
                      </div>
                    } @else {
                    <div class="line-facts">
                      <span><small>Aantal</small><strong>{{ line.quantity | num }} {{ lineUnit(line.productId).short }}</strong></span>
                      <span><small>Dozen</small><strong>{{ line.cartons | num }}</strong></span>
                      @if (reportBacked(data)) {
                        <span><small>Inkoop</small><strong>{{ lineCostPerUnit(line) | eur: 2 }}</strong></span>
                      } @else {
                      <button type="button"
                              [class.line-facts__ok]="!deliveryOpen(line, data)"
                              [class.line-facts__warn]="deliveryOpen(line, data)"
                              (click)="deliveryInfo.set(line)">
                        <small>{{ temporaryLine(line, data) ? 'Tijdelijk' : 'Levering' }}</small>
                        <strong>{{ deliveryShort(line, data) }}<i aria-hidden="true">›</i></strong>
                      </button>
                      }
                    </div>

                    <!-- The stored price leads in its own unit; the display side follows. -->
                    @if (lineQuantityDetail(line); as detail) {
                      <p class="line-unit-context">{{ detail }} · {{ line.unitPrice | eur: 2 }} per {{ lineUnit(line.productId).singular }}@if (lineOtherPrice(line); as other) { · {{ other.sign }} {{ other.price | eur: 2 }} per {{ other.unit }}@if (lineDiscounted(line)) {, vóór korting} }.</p>
                    }

                    @if (showsMargin() || line.discountPct) {
                    <!-- The open panel names both prices and the badge tint indicates an agreed price. -->
                    @let priceState = linePriceState(line);
                    <button class="line-breakdown-toggle" type="button"
                            [attr.aria-expanded]="openLine() === line.productId"
                            [attr.aria-controls]="linePanelId(line.productId)"
                            (click)="toggleLine(line.productId)">
                      <span>
                        <small>Prijsopbouw</small>
                        <strong>{{ profitMode() === 'UNIT' ? 'Per ' + lineUnit(line.productId).singular + ' bekijken' : 'Hele regel bekijken' }}</strong>
                      </span>
                      <span class="line-breakdown-toggle__total" [class.line-price-pill]="!!priceState"
                            [class.line-price-pill--own]="priceState?.source === 'CUSTOMER'" [class.line-price-pill--stale]="priceState?.stale">
                        @if (priceState) { <span class="sr-only">{{ priceSummary(priceState) }}</span> }
                        {{ profitMode() === 'UNIT' ? (line.netUnitPrice | eur: 2) : (line.net | eur: 2) }}
                      </span>
                      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"
                           [class.chevron-open]="openLine() === line.productId">
                        <path d="m6.5 8 3.5 3.5L13.5 8" fill="none" stroke="currentColor"
                              stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                    </button>

                    @if (openLine() === line.productId) {
                      <div class="line-breakdown" [id]="linePanelId(line.productId)">
                        @if (priceState) {
                          <div class="line-breakdown__prices">
                            @for (figure of priceFigures(priceState); track figure.label) {
                              <div class="stat-row" [class.line-breakdown__price--current]="figure.current"><span>{{ figure.label }}</span>
                                <span class="num">{{ figure.value }} <small>per {{ priceState.unit }}</small></span></div>
                            }
                            @if (priceHint(priceState); as hint) { <p class="line-breakdown__hint">{{ hint }}</p> }
                          </div>
                        }
                        @if (line.discountPct) {
                          <div class="stat-row"><span>Regelkorting {{ line.discountPct | pct: 1 }}</span>
                            <span class="num">− {{ profitDiscount(line) | eur: 2 }}</span></div>
                        }
                        <div class="stat-row"><span>Verkoop na korting</span>
                          <span class="num">{{ profitNet(line) | eur: 2 }}</span></div>
                        @if (showsMargin()) {
                        <div class="stat-row"><span>{{ reportBacked(data) ? 'Inkoop' : 'Kostprijs' }}</span>
                          <span class="num">− {{ profitCost(line) | eur: 2 }}</span></div>
                        @if (isAdvance(data.order)) { <p class="muted">Voorschot voor de containerfinanciering. Het resultaat volgt bij elke uitgegeven veilingafrekening.</p> }
                        @else { <div class="stat-row line-breakdown__result"
                             [class.line-breakdown__result--negative]="line.marginEur < 0">
                          <span>{{ profitAmount(line) < 0 ? 'Verlies' : 'Winst' }}</span>
                          <span class="num">{{ profitPill(line) }}</span>
                        </div> }
                        @if (reportBacked(data)) {
                          <button class="line-breakdown__open" type="button" (click)="openReportCost(line)">Opbouw uit de meldingen <span aria-hidden="true">›</span></button>
                        }
                        }
                      </div>
                    }
                    }
                    }
                  </article>
                </ng-template>
              </div>
            </section>
            }


            @if (isAdvanceInvoice(data)) { <section id="sales-delivery" class="erp-workspace__section"><app-sales-advance-contents [view]="data" mode="delivery" /></section> }
            @else if (isCreditNote()) { <section class="section-card erp-workspace__section" id="sales-delivery" aria-label="Levering"><div class="credit-none-cell"><span aria-hidden="true">—</span>Geen levering · creditnota</div></section> }
            @else if (reportBacked(data)) { <!-- From Veilingverkopen: the stock left with the meldingen; nothing to deliver. --> }
            @else if (isServiceDoc()) { <!-- A service: nothing to deliver. --> }
            @else {<section class="section-card erp-workspace__section" id="sales-delivery" aria-labelledby="delivery-details-title">
              <header class="section-card__head">
                <div><span class="section-kicker">Logistiek</span><h2 id="delivery-details-title">Levering</h2></div>
                <span class="delivery-state" [class.delivery-state--open]="data.order.deliveryTerms === 'TE_BEPALEN'">
                  {{ deliveryState(data) }}
                </span>
              </header>
              <div class="details-grid">
                <div class="detail-item"><span>Leverland</span><strong>{{ countryName() }}</strong></div>
                <div class="detail-item"><span>Incoterm</span><strong>{{ data.order.incoterm || '—' }}</strong></div>
                <div class="detail-item"><span>Verzendwijze</span><strong>{{ isLooseCartons(data) ? 'Losse dozen' : loadWords(data).list }}</strong></div>
                @if (!isLooseCartons(data)) {
                  <div class="detail-item"><span>{{ loadWords(data).list }}</span><strong>{{ palletCount(data) | num }}</strong></div>
                }
                <div class="detail-item"><span>Dozen</span><strong>{{ data.priced.totals.cartons | num }}</strong></div>
                <div class="detail-item"><span>Volume</span><strong>{{ data.priced.totals.cbm | cbm }}</strong></div>
                <div class="detail-item"><span>Gewicht</span><strong>{{ data.priced.totals.weightKg | num: 1 }} kg</strong></div>
                <div class="detail-item"><span>Vracht · {{ freightStrategyLabel(data) }}</span><strong>{{ freightLabel(data) }}</strong></div>
                <div class="detail-item"><span>Levertermijn</span><strong>{{ deliveryState(data) }}</strong></div>
              </div>
              <app-pallet-scan-entry [view]="data" [customer]="customerName()" />
              @if (can3dOrder()) {
                <button class="btn btn--block delivery-3d" type="button" aria-haspopup="dialog" (click)="pallets3d.set(0)">{{ loadWords(data).list }} in 3D bekijken</button>
              }
            </section>
            }

          </div>

          <aside class="sales-side erp-workspace__rail" id="sales-control" aria-label="Totalen en acties">
            <app-sales-advance-deductions [view]="data" />
            <section class="totals-card erp-workspace__decision">
              @if (advanceAgreement()) {
                <header><span class="section-kicker">Controle</span><h2>Voorschotafspraken</h2></header>
                <p>Het opgeslagen betaalplan staat bovenaan. Het definitieve bedrag volgt op de slotfactuur na verkoop.</p>
              } @else {
              <header><span class="section-kicker">Controle</span><h2>Totalen</h2></header>
              <dl class="totals-list">
                @if (!isServiceDoc()) { <div><dt>Goederen</dt><dd>{{ data.priced.totals.goodsTotal | eur: 2 }}</dd></div> }
                <!-- The same rows as the editor's Prijsopbouw: how the goods figure came about. -->
                @if (data.priced.totals.lineDiscountTotal || data.priced.totals.orderDiscountAmount) {
                  <div><dt>Bruto</dt><dd>{{ data.priced.totals.gross | eur: 2 }}</dd></div>
                  @if (data.priced.totals.lineDiscountTotal) {
                    <div><dt>Kortingen op regels</dt><dd>− {{ data.priced.totals.lineDiscountTotal | eur: 2 }}</dd></div>
                  }
                  @if (data.priced.totals.orderDiscountAmount) {
                    <div><dt>Orderkorting <small>{{ data.priced.totals.orderDiscountPercent | pct: 1 }}</small></dt><dd>− {{ data.priced.totals.orderDiscountAmount | eur: 2 }}</dd></div>
                  }
                }
                @if (data.priced.totals.extraDiscountAmount) {
                  <div><dt>{{ data.order.extraDiscountLabel || 'Extra korting' }} <small>{{ data.order.extraDiscountPct | pct: 1 }}</small></dt><dd>− {{ data.priced.totals.extraDiscountAmount | eur: 2 }}</dd></div>
                }
                @if ((data.priced.extraLines ?? []).length) {
                  <div><dt>Andere regels</dt><dd>{{ data.priced.totals.extraLinesTotal | eur: 2 }}</dd></div>
                }
                @if (!isCreditNote() && !isServiceDoc() && (!reportBacked(data) || data.priced.totals.freight + data.priced.totals.handling)) {
                <div><dt>Vracht <small>{{ freightStrategyLabel(data) }}</small></dt><dd>{{ freightAmount(data) }}</dd></div>
                <div><dt>Handling</dt><dd>{{ data.priced.totals.handling | eur: 2 }}</dd></div>
                }
                <div class="totals-list__main"><dt>{{ isCreditNote() ? 'Totaal creditnota' : isInvoice() ? 'Factuurtotaal' : 'Offertetotaal' }} <small>excl. BTW</small></dt><dd>{{ data.priced.totals.total | eur: 2 }}</dd></div>
                <div><dt>BTW {{ data.priced.totals.vatRatePct | pct: 0 }}</dt><dd>{{ data.priced.totals.vatAmount | eur: 2 }}</dd></div>
                <div class="totals-list__incl"><dt>Inclusief BTW</dt><dd>{{ data.priced.totals.totalInclVat | eur: 2 }}</dd></div>
              </dl>
              @if (!isCreditNote() && !isServiceDoc()) {
              <div class="totals-profit">
                <div><b>{{ isPartnerDocument(data.order) ? 'Gerealiseerd resultaat' : 'Winst' }}</b><strong [class.negative]="displayedProfit(data) < 0">{{ displayedProfit(data) | eur: 2 }}</strong></div>
                <small>{{ isAdvance(data.order) ? 'Voorschot = financiering' : isPartnerDocument(data.order) ? 'Resultaat bij uitgegeven afrekening' : 'Goederenwinst vóór vrachtkosten' }}</small>
              </div>
              }
              }
              <app-sales-invoice-declaration [view]="data" />
              <section class="next-step-card" aria-labelledby="sales-next-step-title">
                <span class="section-kicker">Volgende stap</span>
                <h3 id="sales-next-step-title">{{ nextStepTitle(data) }}</h3>
                <p>{{ nextStepHelp(data) }}</p>
                @if (webOrderOpen()) {
                  <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()" (click)="openTake()">In verwerking nemen</button>
                } @else if (pendingRevision()) {
                  <a class="btn btn--primary btn--block" [routerLink]="['/sales', data.order.id, 'edit']">
                    Wijziging beoordelen
                  </a>
                } @else if (isCreditNote()) {
                  @if (creditStep(); as step) {
                    @switch (step.key) {
                      @case ('issue') {
                        <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()" (click)="issueCreditNote()">Creditnota uitreiken</button>
                        <button class="btn btn--block" type="button" [disabled]="sendingQuote()" (click)="sendSheetOpen.set(true)">Creditnota e-mailen…</button>
                      }
                      @case ('apply') { <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()" (click)="openOffset(data.creditedInvoiceId ?? null)">{{ step.label }}</button> }
                      @case ('refund') { <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()" (click)="noteRefund()">{{ step.label }}</button> }
                    }
                  }
                } @else if (isInvoice()) {
                  @if (data.order.status === 'CONCEPT') {
                    <button class="btn btn--primary btn--block" type="button" [disabled]="sendingQuote() || allProductsUnavailable()"
                            (click)="sendSheetOpen.set(true)">Factuur versturen…</button>
                  } @else if (!skipsShipping(data) && !data.order.goodsShippedAt && !shipsViaReports(data)) {
                    <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()"
                            (click)="openShipSheet(data)">Bestelling verzonden</button>
                  } @else if (data.order.status !== 'BETAALD') {
                    <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()"
                            (click)="markPaid(data)">Betaling registreren</button>
                  } @else {
                    <button class="btn btn--primary btn--block" type="button"
                            (click)="openPdfSheet(skipsShipping(data) || reportBacked(data) ? 'DOCUMENT' : 'PACKING_SLIP')">
                      {{ skipsShipping(data) || reportBacked(data) ? 'Factuur instellen' : 'Pakbon instellen' }}
                    </button>
                  }
                } @else if (data.order.status === 'CONCEPT') {
                  @if (invoiceFirst(data)) {
                    <!-- An unchanged website order is invoiced without a second signature: the invoice comes first. -->
                    <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy() || sendingQuote()"
                            (click)="makeInvoice(data)">
                      {{ invoiceBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken zonder versturen') }}
                    </button>
                  }
                  <button class="btn btn--block" [class.btn--primary]="!invoiceFirst(data)" type="button" [disabled]="sendingQuote() || allProductsUnavailable()"
                          (click)="openSendSheet()">
                    {{ sendChoice() ? (sendChoice()!.defaultMode === 'invoice' ? 'Factuur versturen…' : 'Versturen ter goedkeuring…') : sendForApproval() ? 'Versturen ter goedkeuring…' : data.order.sentAt ? 'Nieuwe versie versturen…' : 'Offerte versturen…' }}
                  </button>
                  @if (canCreateInvoice(data) && !invoiceFirst(data)) {
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy() || sendingQuote()"
                            (click)="makeInvoice(data)">
                      {{ invoiceBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken zonder versturen') }}
                    </button>
                  }
                } @else if (data.order.status === 'GEACCEPTEERD' && !invoiceBlockedByOrder(data)) {
                  <button class="btn btn--primary btn--block" type="button" [disabled]="invoiceBusy()"
                          (click)="makeInvoice(data)">
                    {{ advanceAgreement() ? 'Voorschotfacturen beheren' : data.invoicedAsId ? 'Naar ' + (data.invoicedAs ? 'factuur ' + data.invoicedAs : 'conceptfactuur') : invoiceBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken zonder versturen') }}
                  </button>
                } @else {
                  @if (openTerm(data); as term) {
                    @if (term === 'send') {
                      <!-- Every week filled in: the next sending carries the delivery term to the customer. -->
                      <button class="btn btn--primary btn--block" type="button" [disabled]="sendingQuote() || allProductsUnavailable()"
                              (click)="openSendSheet()">Opnieuw versturen…</button>
                    } @else {
                      <!-- Straight to the week field of the line that needs it. -->
                      <a class="btn btn--primary btn--block" [routerLink]="['/sales', data.order.id, 'edit']"
                         [queryParams]="{ leverweek: term.line.productId }">Leverweek invullen</a>
                    }
                  } @else if (!hybrid() && !closedQuote()) {
                    <a class="btn btn--primary btn--block" [routerLink]="['/sales', data.order.id, 'edit']">
                      {{ actionLabel() }}
                    </a>
                  }
                  @if (canCreateInvoice(data)) {
                    <!-- Sent and not answered: the confirm notes that the customer agreed outside the link. -->
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy() || sendingQuote()"
                            (click)="makeInvoice(data)">
                      {{ invoiceBusy() ? 'Factuur maken…' : invoiceActionLabel(data, 'Factuur maken zonder versturen') }}
                    </button>
                  }
                }
              </section>

              <details class="manage-more">
                <summary>Meer acties <span aria-hidden="true">⌄</span></summary>
              <div class="manage-actions">
                @if (isInvoice() && canCreateCredit()) {
                  <button class="btn btn--block" type="button" [disabled]="invoiceBusy() || sendingQuote()" (click)="creditSheetOpen.set(true)">Creditnota maken</button>
                  <p class="link-explainer">Te weinig geleverd, schade, retour of prijscorrectie.</p>
                }
                @if (!isPartner(data.order) && !data.fulfillment && !isCreditNote() && !isWebOrder()) { <button class="btn btn--block" type="button" [disabled]="!!splitBlockReason(data) || invoiceBusy() || sendingQuote()" (click)="openSplit()">Order splitsen</button>@if (splitBlockReason(data); as reason) { <p class="link-explainer">{{ reason }}</p> } }

                @if (!hybrid() && !closedQuote() && !nextStepOpensEditor(data) && (!isCreditNote() || data.order.status === 'CONCEPT')) {
                <a class="btn btn--block" [routerLink]="['/sales', data.order.id, 'edit']">
                  {{ actionLabel() }}
                </a>
                }
                @if (isCreditNote()) {
                  @if ((data.order.status === 'CONCEPT' || (!data.order.sentAt && ['UITGEREIKT', 'BETAALD'].includes(data.order.status)))) {
                    @if (data.order.status !== 'CONCEPT') { <button class="btn btn--block" type="button" [disabled]="sendingQuote()" (click)="sendSheetOpen.set(true)">Creditnota e-mailen…</button> }
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy()" (click)="markSent(data)">Markeer als verstuurd</button>
                    <p class="link-explainer">Gebruik dit alleen wanneer je de creditnota buiten het ERP bezorgde.</p>
                  }
                  @if (creditStep()?.key === 'apply' || creditStep()?.key === 'refund') {
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy()" (click)="openOffset(null)">Verrekenen met andere factuur…</button>
                    @if ((data.paymentSummary?.refundableEur ?? 0) > 0) { <button class="btn btn--block" type="button" [disabled]="invoiceBusy()" (click)="noteRefund()">Terugbetaling noteren</button> }
                  }
                  @if (canReturnGoods()) {
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy()" (click)="openReturnSheet(data)">Goederen terug in voorraad</button>
                    <p class="link-explainer">De gecrediteerde stuks komen als retour terug in de voorraad; dit gebeurt één keer.</p>
                  } @else if (data.order.goodsReturnedAt) {
                    <p class="link-explainer">Goederen terug in voorraad geboekt op {{ data.order.goodsReturnedAt | dateNl }}.</p>
                  }
                  @if (!hybrid()) { <button class="btn btn--block" type="button" (click)="openPdfSheet('DOCUMENT')">PDF instellen</button> }
                  @if (data.creditedInvoiceId) { <a class="btn btn--block" [routerLink]="['/sales', data.creditedInvoiceId]">Naar de factuur</a> }
                } @else if (isInvoice()) {
                  @if ((data.order.status === 'CONCEPT' || (!data.order.sentAt && ['UITGEREIKT', 'BETAALD'].includes(data.order.status)))) {
                    @if (data.order.status !== 'CONCEPT') { <button class="btn btn--block" type="button" [disabled]="sendingQuote() || allProductsUnavailable()" (click)="sendSheetOpen.set(true)">Factuur e-mailen…</button> }
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy() || allProductsUnavailable()"
                            (click)="markSent(data)">Markeer als verstuurd</button>
                    <p class="link-explainer">Gebruik dit alleen wanneer je de factuur buiten het ERP bezorgde.</p>
                  }
                  @if (data.order.status !== 'BETAALD' && !skipsShipping(data) && !data.order.goodsShippedAt && !shipsViaReports(data)) {
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy()"
                            (click)="markPaid(data)">Betaling registreren</button>
                  }
                  @if (reportBacked(data) && (data.order.goodsShippedAt || shipsViaReports(data))) {
                    <p class="link-explainer">{{ reportShippedLabel }} · <a routerLink="/veilingverkopen" [queryParams]="reportMeldingLink()">meldingen ›</a></p>
                  } @else if (data.order.goodsShippedAt) {
                    <p class="link-explainer">Bestelling verzonden op
                      {{ data.order.goodsShippedAt | dateNl }} — voorraad afgepunt.</p>
                  }
                  @if (!skipsShipping(data) && !reportBacked(data) && !(data.order.status === 'BETAALD' && data.order.goodsShippedAt)) {
                  <button class="btn btn--block" type="button"
                          (click)="openPdfSheet('PACKING_SLIP')">
                    Pakbon instellen
                  </button>
                  }
                  @if (data.order.sourceQuoteId; as quoteId) {
                    <a class="btn btn--block" [routerLink]="['/sales', quoteId]">
                      Naar de offerte
                    </a>
                  }
                } @else {
                  @if (data.order.status === 'CONCEPT' && advanceAgreement()) {
                    <button class="btn btn--block" type="button" [disabled]="invoiceBusy()"
                            (click)="makeInvoice(data)">
                      {{ advanceAgreement() ? 'Voorschotfacturen beheren' : invoiceBusy() ? 'Factuur maken…' : 'Factuur maken' }}
                    </button>
                  }
                }
                @if (!isInvoice() && !isCreditNote() && portalLink()?.available && portalLink()?.url) {
                  <button class="btn btn--block" type="button" [disabled]="copyingLink()"
                          (click)="copyCustomerLink()">
                    {{ copyingLink() ? 'Kopiëren…' : 'Klantlink kopiëren' }}
                  </button>
                  @if (linkShare) { <button class="btn btn--block" type="button" (click)="shareCustomerLink()">Klantlink delen</button> }
                } @else if (data.order.status === 'CONCEPT' && data.order.sentAt) {
                  <p class="link-explainer">De bestaande klantlink blijft verborgen tot deze versie opnieuw is verstuurd.</p>
                }
                @if (canDelete()) {
                  <button class="btn btn--danger btn--block manage-actions__delete" type="button"
                          [disabled]="deleting()" (click)="remove(data)">
                    {{ deleting()
                        ? (isCreditNote() ? 'Creditnota verwijderen…' : isInvoice() ? 'Factuur verwijderen…' : isWebOrder() ? 'Bestelling verwijderen…' : 'Offerte verwijderen…')
                        : (isCreditNote() ? 'Creditnota verwijderen' : isInvoice() ? 'Factuur verwijderen' : isWebOrder() ? 'Bestelling verwijderen' : 'Offerte verwijderen') }}
                  </button>
                }
              </div>
              </details>
            </section>
          </aside>

            <section class="section-card history-card erp-workspace__section" id="sales-status" aria-labelledby="quote-history-title">
              <app-sales-receipts [view]="data" [openRequest]="receiptOpenRequest()" [refundRequest]="refundOpenRequest()" (changed)="paymentReceived($event)" (applyRequested)="openOffset($event)" />
              <header class="section-card__head">
                <div><span class="section-kicker">Status</span><h2 id="quote-history-title">Geschiedenis</h2></div>
                <span class="badge" [class]="'badge badge--' + statusOf(data).cls">{{ statusOf(data).label }}</span>
              </header>
              <div class="timeline">
                @for (event of history(); track event.id) {
                  <div class="timeline__event" [class.timeline__event--customer]="event.byCustomer">
                    <span class="timeline__dot" aria-hidden="true"></span>
                    <div>
                      <strong>{{ event.summary }}</strong>
                      <p>{{ event.at | dateTimeNl }}@if (event.actor) { · {{ event.actor }} }</p>
                      @if (event.detail) { <small>{{ event.detail }}</small> }
                    </div>
                  </div>
                } @empty {
                  <p class="empty-history">Nog geen statuswijzigingen geregistreerd.</p>
                }
              </div>
            </section>
        </div>

        @if (shipSheet(); as ship) {
          <app-sheet title="Voorraad afpunten" (closed)="shipSheet.set(null)">
            <div body>
              <p class="ship-intro">Deze aantallen gaan als verkocht uit de voorraad
                op {{ ship.number }}. Dit gebeurt één keer.</p>
              <ul class="ship-lines">
                @for (row of ship.rows; track $index) {
                  <li>
                    @if (row.photoUrl) {
                      <img class="ship-line__photo" [appAuthSrc]="row.photoUrl" alt="" />
                    } @else {
                      <span class="ship-line__photo ship-line__photo--empty" aria-hidden="true">◈</span>
                    }
                    <div class="ship-line__copy">
                      <strong>{{ row.name }}</strong>
                      <span>@if (row.qty || !row.booked) {−{{ row.qty | num }} {{ row.unitLabel }}}@if (row.booked) {@if (row.qty) { · }{{ row.booked | num }} al afgeboekt}</span>
                    </div>
                    <div class="ship-line__stock"
                         [class.ship-line__stock--negative]="row.after !== null && row.after < 0">
                      @if (row.before !== null) {
                        <small>voorraad</small>
                        <span>{{ row.before | num }} <b aria-hidden="true">→</b> {{ row.after | num }}</span>
                      } @else {
                        <small>voorraad</small><span>onbekend</span>
                      }
                    </div>
                  </li>
                }
              </ul>
              @if (shipHasNegative()) {
                <p class="ship-warning">Minstens één product komt onder nul te staan —
                  controleer de telling voor je afpunt.</p>
              }
            </div>
            <div foot style="display:contents">
              <button class="btn" type="button" (click)="shipSheet.set(null)">Annuleren</button>
              <span class="spacer"></span>
              <button class="btn btn--primary" type="button" [disabled]="invoiceBusy()"
                      (click)="confirmShipFromSheet()">
                {{ invoiceBusy() ? 'Bezig…' : 'Voorraad afpunten' }}
              </button>
            </div>
          </app-sheet>
        }

        @if (sendSheetOpen()) {
      <app-sheet [title]="sendCopy()?.title ?? (isCreditNote() ? 'Creditnota versturen' : isInvoice() ? 'Factuur versturen' : 'Offerte versturen')"
                 (closed)="sendSheetOpen.set(false)">
        <div body>
          @if (sendChoice()) {
            <!-- A taken website order: the invoice (the customer agreed) or this version for approval. -->
            <app-web-order-send-choice [view]="data" variant="ios" [(mode)]="sendMode" [(agreedVia)]="sendAgreedVia" />
          } @else {
          <p class="small muted" style="margin-bottom:14px">
            {{ sendCopy()?.body ?? (isCreditNote()
                ? 'De klant krijgt de creditnota-PDF in bijlage, met de factuur waarop ze slaat en de stand van het tegoed.'
                : isInvoice()
                ? 'De klant krijgt de factuur-PDF in bijlage, met de betaalgegevens in de mail.'
                : 'De klant krijgt de PDF in bijlage en een link om online te tekenen of een wijziging voor te stellen.') }}
          </p>
          }
          @if (!isInvoice() && !isCreditNote() && !data.priced.validation.meetsMinimum) {
            <p class="alert alert--warn" role="status" style="margin-bottom:14px">
              Je zit {{ data.priced.validation.shortfall | eur }} onder de minimumorder van {{ data.priced.validation.minOrderValue | eur }}.
              Na klikken op versturen kun je dit eenmalig bevestigen met ‘Toch versturen’.
            </p>
          }
          <div class="field">
            <label for="view-send-message">Persoonlijk bericht</label>
            <textarea class="textarea" id="view-send-message" rows="3"
                      [value]="sendMessage()"
                      (input)="sendMessage.set($any($event.target).value)"></textarea>
          </div>
        </div>
        <div foot style="display:contents">
          <button class="btn" type="button" (click)="sendSheetOpen.set(false)">Annuleren</button>
          @if (aiOffered()) {
            <button class="btn" type="button" [disabled]="sendingQuote() || allProductsUnavailable()" (click)="openAiSend()">Met AI…</button>
          }
          <button class="btn btn--primary" type="button" [disabled]="sendingQuote() || allProductsUnavailable() || sendConfirmBlocked()"
                  (click)="confirmSendFromView()">{{ sendingQuote() ? 'Bezig…' : sendConfirmLabel() }}</button>
        </div>
      </app-sheet>
    }

    @if (aiSendOpen()) {
      @defer (on immediate) {
        <app-quote-send-ai [orderId]="data.order.id" variant="ios" [busy]="sendingQuote()"
                           (closed)="aiSendOpen.set(false)" (send)="sendWithAi($event)" />
      }
    }

    @if (reportCost(); as request) {
      <app-report-backed-cost-sheet [request]="request" [breakdown]="reportBreakdown()" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="reportCost.set(null)" />
    }

    @if (deliveryInfo(); as line) {
          <app-sheet [title]="'Levering · ' + line.description" (closed)="deliveryInfo.set(null)">
            <div class="delivery-sheet" body>
              @if (deliveryText(line, data) !== deliveryShort(line, data)) {
                <p>{{ deliveryText(line, data) }}</p>
              }
              <dl class="delivery-sheet__facts">
                <div><dt>Besteld</dt><dd>{{ line.quantity | num }} {{ lineUnit(line.productId).short }}</dd></div>
                @if (temporaryLine(line, data); as temp) {
                  <div><dt>Tijdelijk</dt><dd>{{ temp.count | num }} {{ lineUnit(line.productId).short }}</dd></div>
                  <div><dt>Tekort</dt><dd>{{ temp.short | num }} {{ lineUnit(line.productId).short }}</dd></div>
                } @else if (line.inventoryKnown) {
                  <div><dt>Op voorraad</dt><dd>{{ (line.stockQuantity ?? 0) | num }} {{ lineUnit(line.productId).short }}</dd></div>
                }
                @if (!temporaryLine(line, data) && line.shortfall) {
                  <div><dt>Tekort</dt><dd>{{ line.shortfall | num }} {{ lineUnit(line.productId).short }}</dd></div>
                }
                @if (line.deliveryWeek) {
                  <div><dt>Leverweek</dt><dd>{{ line.deliveryWeek | weekNl }}</dd></div>
                }
                @if (line.deliveryDate) {
                  <div><dt>{{ temporaryLine(line, data) ? 'Volgens document' : 'Leverbaar vanaf' }}</dt><dd>{{ line.deliveryDate | dateNl }}</dd></div>
                }
              </dl>
            </div>
          </app-sheet>
        }
      </main>

      <!-- Looking is looking: the phone shows no sticky action bar here; editing and sending live in the editor. -->
    } @else if (loading()) {
      <app-page-header title="Document laden" [showBack]="true" [showBell]="false" />
      <main class="content sales-view-page">
        <app-skeleton kind="card" />
        <div class="loading-grid"><app-skeleton kind="lines" [rows]="5" /><app-skeleton kind="lines" [rows]="4" /></div>
      </main>
    } @else {
      <app-page-header title="Document niet beschikbaar" [showBack]="true" [showBell]="false" />
      <main class="content sales-view-page">
        <section class="load-error">
          <span aria-hidden="true">!</span>
          <h1>Dit document kon niet worden geopend</h1>
          <p>{{ loadError() }}</p>
          <div class="load-error__actions">
            <a class="btn" routerLink="/sales">Terug naar verkoop</a>
            @if (validOrderId()) {
              <button class="btn btn--primary" type="button" (click)="retry()">Opnieuw proberen</button>
            }
          </div>
        </section>
      </main>
    }
  `,
  styles: [`
    .delivery-3d{margin-top:12px}
    .unavailable-model-label{color:light-dark(#765017,var(--warn))!important;font-weight:650}
    .sales-line--unavailable{background:color-mix(in srgb,var(--surface) 92%,#d59625)}
    .line-unavailable{display:grid;gap:4px;margin-top:12px;padding:12px 14px;border:1px solid #e2cda8;border-radius:14px;background:light-dark(#fffaf1,var(--warn-soft));color:light-dark(#765017,var(--warn))}
    .line-unavailable strong{font-size:13px}.line-unavailable span{font-size:12px}.line-unavailable small{font-size:11px}

    .sales-hero__link { color: inherit; font-weight: 650; text-decoration: underline; text-underline-offset: 2px; }
    .sales-view-page { max-width:1180px;margin-inline:auto;padding-bottom:96px;background:transparent }
    .sales-view-page>*+* { margin-top:12px }
    .sales-hero { overflow:hidden;padding:18px;border-radius:22px;background:var(--hero);color:#fff;box-shadow:var(--sh-2) }
    .sales-hero__top { display:flex;align-items:flex-start;justify-content:space-between;gap:12px }
    .shero-bar { display:flex;align-items:center;gap:8px;margin:-2px 0 12px }
    .shero-back { display:grid;place-items:center;width:34px;height:34px;padding:0 0 2px;border:0;border-radius:50%;background:rgb(255 255 255/.12);color:#fff;font-size:21px;line-height:1;cursor:pointer }
    .shero-back:active { background:rgb(255 255 255/.24) }
    .shero-spacer { flex:1 }
    .shero-pdf { padding:8px 14px;border:0;border-radius:999px;background:rgb(255 255 255/.12);color:#fff;font:inherit;font-size:12.5px;font-weight:750;cursor:pointer }
    .shero-pdf:disabled { opacity:.55 }
    .shero-edit { padding:8px 16px;border-radius:999px;background:#fff;color:#1a1614;font-size:12.5px;font-weight:750;text-decoration:none }
    .shero-edit:active { opacity:.8 }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .sales-hero { margin:-14px -12px 0;border-radius:0 0 22px 22px;padding:calc(12px + var(--safe-t)) 16px 15px }
      .sales-hero__top { flex-direction:column;align-items:center;gap:9px;text-align:center }
      .sales-hero__identity { display:flex;flex-direction:column;align-items:center }
      .sales-hero__top .sales-hero__badges { justify-content:center }
    }
    .eyebrow,.section-kicker { color:var(--rose);font-size:9.5px;font-weight:800;letter-spacing:.11em;text-transform:uppercase }
    .sales-hero .eyebrow { color:#efb8c4 }
    .sales-hero h1 { margin:3px 0 0;color:#fff;font-size:clamp(21px,6vw,30px);line-height:1.14;letter-spacing:-.03em }
    .sales-hero__identity p { margin:5px 0 0;color:rgb(255 255 255/.62);font-size:11.5px }
    .sales-hero__badges { display:flex;flex:0 0 auto;flex-wrap:wrap;justify-content:flex-end;gap:6px }
    .website-request-pill { display:inline-flex;align-items:center;gap:6px;padding:6px 10px;
      border:1px solid rgb(255 255 255/.3);border-radius:999px;background:#fff;color:#5f2437;
      font-size:10.5px;font-weight:800;box-shadow:0 5px 16px rgb(0 0 0/.16) }
    .website-request-pill>span { font-size:12px;line-height:1 }
    .web-order-banner { display:grid;gap:5px;margin:0 0 16px;padding:12px 14px;border:1px solid color-mix(in srgb,var(--gold) 45%,var(--line));border-radius:14px;
      background:color-mix(in srgb,var(--gold-soft) 30%,var(--surface)) }
    .web-order-banner p { margin:0;color:var(--ink-2);font-size:13px;line-height:1.45;overflow-wrap:anywhere }
    .web-order-banner p.web-order-banner__gold { padding:7px 9px;border-left:3px solid var(--gold);border-radius:8px;background:var(--gold-soft);color:var(--ink) }
    .web-order-banner__take { margin-top:6px;min-height:46px }
    .web-order-note { margin:0 0 16px }
    .status-pill { display:inline-flex;flex:0 0 auto;align-items:center;gap:6px;max-width:44%;padding:6px 9px;border:1px solid rgb(255 255 255/.18);border-radius:999px;background:rgb(255 255 255/.08);font-size:10.5px;font-weight:750;text-align:center }
    .sales-hero__badges .status-pill { max-width:none }
    .status-pill>span { width:7px;height:7px;border-radius:50%;background:#c6beb9 }
    .status-pill--ok>span { background:#50cc8c }.status-pill--danger>span { background:#ff8076 }.status-pill--gold>span { background:#f1c66d }.status-pill--rose>span { background:#ef8ba2 }.status-pill--blue>span { background:#81b9f5 }
    .hero-facts { display:grid;grid-template-columns:.72fr .72fr 1.35fr;gap:1px;margin-top:18px;overflow:hidden;border:1px solid rgb(255 255 255/.1);border-radius:14px;background:rgb(255 255 255/.1) }
    /* No min-width:0: a column widens to a whole amount, instead of cutting it ("€ 1.001,…") while its neighbour has room. */
    .hero-facts>div { padding:11px;background:rgb(255 255 255/.055) }
    .hero-facts span,.hero-facts small { display:block;color:rgb(255 255 255/.56);font-size:9.5px;hyphens:auto }.hero-facts strong { display:block;overflow:hidden;margin-top:2px;color:#fff;font-size:17px;line-height:1.2;text-overflow:ellipsis;white-space:nowrap }
    .hero-facts__total strong { font-size:19px }.hero-facts__total { background:rgb(255 255 255/.1)!important }
    .profit-strip { display:flex;align-items:center;justify-content:space-between;gap:12px;margin:10px -3px -3px;padding:8px 11px;border-radius:10px;background:rgb(77 203 137/.12);color:#a8e8c6;font-size:10px }
    .profit-strip strong { font-size:13px;font-variant-numeric:tabular-nums }.profit-strip .profit-strip__negative { color:#ff9189 }
    .revision-alert { display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 12px;padding:14px;border:1px solid #ead49d;border-radius:var(--r);background:var(--gold-soft);box-shadow:var(--sh-1) }
    .revision-alert__icon { display:grid;width:38px;height:38px;place-items:center;border-radius:12px;background:var(--surface);color:var(--gold);font-size:19px }
    .revision-alert h2 { margin:2px 0 0;font-size:14px }.revision-alert p { margin:3px 0 0;color:var(--muted);font-size:11.5px;line-height:1.45 }.revision-alert .btn { grid-column:1/-1 }
    .sales-layout,.sales-main { display:grid;gap:12px;min-width:0 }
    .section-card,.totals-card { overflow:hidden;border:1px solid rgb(255 255 255/.75);border-radius:var(--r);background:var(--surface);box-shadow:var(--sh-1) }
    .section-card__head { min-height:62px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-bottom:1px solid var(--line) }
    .section-card h2,.totals-card h2 { margin:2px 0 0;font-size:15px;letter-spacing:-.01em }
    .section-count,.delivery-state { flex:0 0 auto;padding:5px 8px;border-radius:999px;background:var(--surface-2);color:var(--muted);font-size:10px;font-weight:700 }
    .line-head-tools { display:flex;align-items:center;justify-content:flex-end;gap:7px;flex-wrap:wrap }
    .profit-mode { display:flex;padding:2px;border:1px solid var(--line);border-radius:9px;background:var(--surface-2) }.profit-mode button { min-height:25px;border:0;border-radius:7px;background:transparent;padding:0 7px;color:var(--muted);font-size:9px;font-weight:720;cursor:pointer }.profit-mode .profit-mode__active { background:var(--surface);color:var(--ink);box-shadow:0 1px 4px rgb(39 33 31/.1) }
    .delivery-state { background:var(--ok-soft);color:var(--ok) }.delivery-state--open { background:var(--warn-soft);color:var(--warn) }
  `, `
    .product-lines { padding:0 0 4px }
    .sales-line { padding:13px 14px;border-bottom:1px solid var(--line) }
    .sales-line:last-child { border-bottom:0 }
    .sales-line__identity { display:grid;grid-template-columns:48px minmax(0,1fr);align-items:center;gap:10px;color:inherit;text-decoration:none }
    a.sales-line__identity:hover strong { color:var(--rose-dark);text-decoration:underline }
    .sales-line__photo { width:48px;height:48px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);object-fit:cover }
    .sales-line__photo--empty { display:grid;place-items:center;color:var(--muted);font-size:20px }
    .ship-intro { margin:0 0 12px;color:var(--ink-2);font-size:12.5px;line-height:1.5 }
    .ship-lines { margin:0;padding:0;list-style:none }
    .ship-lines li { display:flex;align-items:center;gap:11px;padding:9px 0;border-top:1px solid var(--line) }
    .ship-line__photo { width:44px;height:44px;flex:none;border:1px solid var(--line);border-radius:11px;background:var(--surface-2);object-fit:cover }
    .ship-line__photo--empty { display:grid;place-items:center;color:var(--muted);font-size:18px }
    .ship-line__copy { flex:1;min-width:0 }
    .ship-line__copy strong { display:block;overflow:hidden;font-size:13px;text-overflow:ellipsis;white-space:nowrap }
    .ship-line__copy span { color:var(--muted);font-size:11.5px;font-weight:650 }
    .ship-line__stock { flex:none;text-align:right;font-variant-numeric:tabular-nums }
    .ship-line__stock small { display:block;color:var(--muted);font-size:9px;font-weight:750;letter-spacing:.07em;text-transform:uppercase }
    .ship-line__stock span { font-size:12.5px;font-weight:750 }
    .ship-line__stock b { color:var(--muted);font-weight:600 }
    .ship-line__stock--negative span { color:var(--danger) }
    .ship-warning { margin:12px 0 0;padding:9px 12px;border-radius:10px;background:var(--warn-soft);color:var(--warn);font-size:12px;font-weight:650 }
    .sales-line__copy { display:flex;min-width:0;flex-direction:column }
    .sales-line__copy small { color:var(--rose);font-size:9px;font-weight:720;text-transform:uppercase }
    .sales-line__copy strong { overflow:hidden;font-size:14px;text-overflow:ellipsis;white-space:nowrap }
    .sales-line__copy>span { overflow:hidden;color:var(--muted);font-size:11px;text-overflow:ellipsis;white-space:nowrap }
    .line-facts { display:grid;grid-template-columns:repeat(3,1fr);gap:1px;margin-top:10px;border:1px solid var(--line);border-radius:11px;background:var(--line);overflow:hidden }
    .line-unit-context { margin:8px 0 0;color:var(--muted);font-size:11px;line-height:1.45;overflow-wrap:anywhere }
    .line-facts>span,.line-facts>button { display:flex;min-width:0;flex-direction:column;padding:7px 8px;background:var(--surface-2);border:0;font:inherit;text-align:left;color:inherit }
    .line-facts>button { cursor:pointer }
    .line-facts>button strong { display:flex;align-items:center;gap:3px }
    .line-facts>button i { margin-left:auto;color:var(--muted);font-size:13px;font-style:normal;line-height:1 }
    .line-facts small { color:var(--muted);font-size:8.5px;text-transform:uppercase }
    .line-facts strong { overflow:hidden;font-size:11px;text-overflow:ellipsis;white-space:nowrap }
    .line-facts__ok strong { color:var(--ok) }
    .line-facts__warn strong { color:var(--warn) }
    .line-breakdown-toggle { display:flex;width:100%;min-height:48px;align-items:center;gap:8px;margin-top:9px;padding:7px 9px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:inherit;text-align:left;cursor:pointer }
    .line-breakdown-toggle>span:first-child { display:flex;min-width:0;flex:1;flex-direction:column }
    .line-breakdown-toggle small { color:var(--muted);font-size:9px }
    .line-breakdown-toggle strong { font-size:11px }
    .line-breakdown-toggle__total { color:var(--rose);font-size:12px;font-weight:760;font-variant-numeric:tabular-nums }
    /* Fill when the agreed price is in use, outline otherwise. A dot marks a changed price. */
    .line-price-pill { position:relative;display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:3px 10px;border-radius:999px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--muted) 38%,transparent) }
    .line-price-pill--own { background:var(--rose-soft);color:var(--rose-dark);box-shadow:none }
    .line-price-pill--stale::after { content:'';position:absolute;top:-2px;right:-2px;width:7px;height:7px;border-radius:50%;background:var(--warn);box-shadow:0 0 0 1.5px var(--surface) }
    .line-breakdown__prices { margin-bottom:3px;padding-bottom:4px;border-bottom:1px solid var(--line) }
    .line-breakdown__prices small { color:var(--muted);font-size:10px;font-weight:500 }
    .line-breakdown__price--current>span { color:var(--rose-dark)!important;font-weight:700 }
    .line-breakdown__hint { margin:2px 0 3px;color:var(--muted);font-size:11px }
    .line-breakdown-toggle svg { flex:none;color:var(--muted);transition:transform .18s }
    .line-breakdown-toggle svg.chevron-open { transform:rotate(180deg) }
    .line-breakdown { margin-top:7px;padding:5px 10px 8px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);animation:rise .18s ease }
    .stat-row { display:flex;align-items:baseline;justify-content:space-between;gap:12px }
    .line-breakdown .stat-row { padding:4px 0;font-size:11.5px }
    .line-breakdown .stat-row>span:first-child { color:var(--ink-2) }
    .line-breakdown__result { border-top:1px solid var(--line);font-weight:760 }
    .line-breakdown__result>span { color:var(--ok)!important }
    .line-breakdown__result--negative>span { color:var(--danger)!important }
    .line-breakdown__open { display:flex;width:100%;min-height:44px;align-items:center;justify-content:space-between;margin-top:6px;padding:0 2px;border:0;border-top:1px solid var(--line);background:none;color:var(--rose-dark);font:inherit;font-size:12.5px;font-weight:650;cursor:pointer }
    .negative { color:var(--danger)!important }
    .products-empty { padding:36px 18px;text-align:center;color:var(--muted) }.products-empty>span { display:block;font-size:32px;opacity:.55 }.products-empty strong { display:block;margin-top:6px;color:var(--ink-2);font-size:13px }.products-empty p { margin:4px 0 0;font-size:11.5px }
    .details-grid { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--line) }
    .detail-item { display:flex;min-width:0;flex-direction:column;padding:12px 14px;background:var(--surface) }
    .detail-item>span { color:var(--muted);font-size:9.5px;text-transform:uppercase }
    .detail-item strong { overflow-wrap:anywhere;font-size:12.5px }
    .details-grid>.detail-item:last-child:nth-child(odd) { grid-column:1/-1 }
    .delivery-sheet { display:grid;gap:12px }
    .delivery-sheet p { margin:0;color:var(--ink-2);font-size:12.5px;line-height:1.55 }
    .delivery-sheet__facts { margin:0;display:grid;gap:1px;border:1px solid var(--line);border-radius:12px;background:var(--line);overflow:hidden }
    .delivery-sheet__facts>div { display:flex;justify-content:space-between;gap:12px;padding:9px 12px;background:var(--surface);font-size:12px }
    .delivery-sheet__facts dt { color:var(--muted) }
    .delivery-sheet__facts dd { margin:0;font-weight:680;font-variant-numeric:tabular-nums }
    .timeline { padding:4px 14px 14px }.timeline__event { position:relative;display:grid;grid-template-columns:13px minmax(0,1fr);gap:9px;padding:9px 0 }.timeline__event:not(:last-child)::before { position:absolute;top:22px;bottom:-8px;left:5px;width:1px;background:var(--line);content:'' }
    .timeline__dot { position:relative;z-index:1;width:11px;height:11px;margin-top:3px;border:3px solid var(--surface);border-radius:50%;background:var(--rose);box-shadow:0 0 0 1px var(--rose) }.timeline__event--customer .timeline__dot { background:var(--gold);box-shadow:0 0 0 1px var(--gold) }
    .product-line__row { display:flex;width:100%;gap:10px;align-items:center;padding:10px 2px;border:0;background:transparent;font:inherit;text-align:left;cursor:pointer }
    .product-line__row:hover { background:var(--surface-2) }
    .product-line__photo { width:42px;height:42px;flex:none;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--surface-2);overflow:hidden;color:var(--muted-2) }
    .product-line__photo img { width:100%;height:100%;object-fit:cover }
    .product-line__copy { flex:1;min-width:0;display:grid }
    .product-line__copy h3 { overflow:hidden;font-size:13px;font-weight:650;text-overflow:ellipsis;white-space:nowrap }
    .product-line__copy small { color:var(--muted);font-size:11px;display:flex;align-items:center;gap:5px }
    .delivery-dot { width:7px;height:7px;flex:none;border-radius:50%;background:var(--warn) }
    .delivery-dot--ok { background:var(--ok) }
    .product-line__amount { flex:none;display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:750 }
    .product-line__chev { width:6px;height:6px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(45deg);transition:transform .15s ease }
    .product-line--open .product-line__chev { transform:rotate(-135deg) }
    .product-line__detail { padding:2px 2px 10px 54px }
    .line-detail { margin:0;padding:0;display:grid;gap:3px }
    .line-detail div { display:flex;justify-content:space-between;gap:10px;font-size:12px }
    .line-detail dt { color:var(--muted) }
    .line-detail dd { margin:0;font-weight:650 }
    .line-detail__profit { padding-top:5px;border-top:1px solid var(--line);font-weight:750 }
    .line-detail__profit dd { color:var(--ok) }
    .line-detail__profit dd.negative { color:var(--danger) }
    .product-line__detail .linklike { display:inline-block;margin-top:8px;font-size:12px }
    .hero-details { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .hero-details { grid-template-columns:repeat(4,minmax(0,1fr)) } }
    .hero-details>* { display:grid;gap:1px;padding:8px 11px;border-radius:11px;background:rgb(255 255 255/.08);color:inherit;text-decoration:none;align-content:center }
    .hero-details>button { width:100%;min-width:0;border:0;font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent }
    .hero-details :is(a,button):active { background:rgb(255 255 255/.16) }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) { .hero-details__pay small { display:none } }
    .hero-details small { color:rgb(255 255 255/.6);font-size:9px;font-weight:750;letter-spacing:.06em;text-transform:uppercase }
    .hero-details b { color:#fff;font-size:12px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap }
    .hero-stepper { margin-top:10px;padding:9px 12px;border-radius:13px;background:rgb(255 255 255/.08);flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none }
    .hero-stepper::-webkit-scrollbar { display:none }
    .hero-stepper .stepper__dot { width:19px;height:19px;background:transparent;border-color:rgb(255 255 255/.32);color:rgb(255 255 255/.55);font-size:9.5px }
    .hero-stepper .stepper__label { color:rgb(255 255 255/.5);font-size:10.5px;white-space:normal;overflow-wrap:anywhere;max-width:100%;text-wrap:balance }
    .status-reopen { width:100%;min-height:44px;padding:5px;border:1px solid rgb(255 255 255/.55);border-radius:11px;background:rgb(255 255 255/.08);color:#fff;font:inherit;font-size:11px;white-space:normal;cursor:pointer }
    .status-reopen.invoice-reopen { margin-top:12px;font-size:14px;font-weight:650 }
    .status-reopen:disabled { opacity:.45;cursor:default }
    .status-reopen:focus-visible { outline:2px solid #fff;outline-offset:3px }
    .hero-stepper .stepper__step--done .stepper__dot,.hero-stepper .stepper__step--now .stepper__dot { background:#fff;border-color:#fff;color:var(--brand-deep) }
    .hero-stepper .stepper__step--done .stepper__label,.hero-stepper .stepper__step--now .stepper__label { color:#fff }
    .hero-stepper .stepper__step--now .stepper__label { font-weight:700 }
    .hero-stepper .stepper__line { background:rgb(255 255 255/.18) }
    .hero-stepper .stepper__line--done { background:rgb(255 255 255/.75) }
    .hero-stepper__step--danger .stepper__dot { background:#ffb3aa!important;border-color:#ffb3aa!important;color:#5c150d!important }
    .hero-stepper__step--danger .stepper__label { color:#ffb3aa!important }
    .hero-stepper__step--gold .stepper__dot { background:#ffd57a!important;border-color:#ffd57a!important;color:#5f4200!important }
    .hero-stepper__step--gold .stepper__label { color:#ffd57a!important }
    .hero-stepper__step--muted .stepper__dot { background:rgb(255 255 255/.25)!important;border-color:transparent!important;color:#fff!important }

    .timeline strong { display:block;font-size:11.5px }.timeline p { margin:2px 0 0;color:var(--muted);font-size:9.5px }.timeline small { display:block;margin-top:4px;color:var(--ink-2);font-size:10.5px;line-height:1.45 }.empty-history { margin:12px 0 0;color:var(--muted);font-size:11.5px }
  `, `
    .totals-card { padding:15px }.totals-card header { margin-bottom:7px }.totals-list { margin:0 }.totals-list>div { display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:8px 0;border-bottom:1px solid var(--line) }.totals-list dt { color:var(--muted);font-size:11px }.totals-list dd { margin:0;font-size:12px;font-weight:680;font-variant-numeric:tabular-nums;white-space:nowrap }
    .totals-list__main { margin-top:4px;padding:12px 0!important;border-top:1px solid var(--line) }.totals-list__main dt { color:var(--ink)!important;font-weight:760 }.totals-list__main dt small { display:block;margin-top:1px;color:var(--muted);font-size:8.5px;font-weight:550 }.totals-list__main dd { font-size:17px!important }
    .totals-list__incl { border-bottom:0!important }.totals-list__incl dt,.totals-list__incl dd { color:var(--ink-2);font-weight:730 }
    .totals-profit { margin:10px 0 12px;padding:10px;border:1px solid var(--rose-line);border-radius:11px;background:var(--rose-soft) }.totals-profit>span { color:var(--rose-dark);font-size:8.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase }.totals-profit>div { display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-top:3px }.totals-profit b { font-size:11px }.totals-profit strong { color:var(--ok);font-size:14px;font-variant-numeric:tabular-nums }.totals-profit small { display:block;margin-top:3px;color:var(--muted);font-size:9.5px }
    .next-step-card { margin:12px 0;padding:12px;border:1px solid var(--rose-line);border-radius:13px;background:linear-gradient(145deg,var(--rose-soft),var(--surface)) }
    .next-step-card h3 { margin:3px 0 0;font-size:14px;letter-spacing:-.01em }
    .next-step-card p { margin:4px 0 11px;color:var(--muted);font-size:10.5px;line-height:1.45 }
    .manage-more { border-top:1px solid var(--line) }
    .manage-more>summary { min-height:44px;display:flex;align-items:center;justify-content:space-between;padding:4px 2px;color:var(--ink-2);font-size:11px;font-weight:720;cursor:pointer;list-style:none }
    .manage-more>summary::-webkit-details-marker { display:none }.manage-more[open]>summary span { transform:rotate(180deg) }
    .manage-actions { display:grid;gap:7px }.manage-actions .btn { margin:0 }.manage-actions__delete { margin-top:5px!important }.link-explainer { margin:1px 3px 0;color:var(--muted);font-size:9.5px;line-height:1.4;text-align:center }
    .sales-detail-dock { display:flex;align-items:center;gap:7px }
    .sales-detail-dock .btn { min-height:42px;margin:0;padding-inline:12px }
    .sales-detail-dock__pdf { min-width:48px;min-height:42px;border:0;border-radius:12px;background:var(--surface-2);color:var(--ink);font:inherit;font-size:11px;font-weight:760;cursor:pointer }
    .sales-detail-dock__edit { flex:1 }.sales-detail-dock__primary { flex:1 }
    .sales-side { min-width:0 }.load-error { max-width:520px;margin:28px auto!important;padding:34px 20px;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);text-align:center;box-shadow:var(--sh-1) }.load-error>span { display:grid;width:46px;height:46px;margin:0 auto 11px;place-items:center;border-radius:14px;background:var(--danger-soft);color:var(--danger);font-size:20px;font-weight:800 }.load-error h1 { font-size:17px }.load-error p { margin:5px 0 15px;color:var(--muted);font-size:13px;line-height:1.45 }.load-error__actions { display:flex;justify-content:center;flex-wrap:wrap;gap:8px }.load-error__actions .btn { min-height:48px }.loading-grid { display:grid;gap:12px;margin-top:12px }
    .vat-detail__short { display:none }
    @media(max-width:520px) { .products-card .section-card__head { align-items:flex-start;flex-direction:column }.line-head-tools { width:100%;justify-content:space-between }.profit-mode { order:2 }.section-count { order:1 }.hero-facts>div { padding:9px 8px }.hero-facts strong { font-size:15px }.hero-facts__total strong { font-size:16px }.revision-alert { padding:12px }.vat-detail__full { display:none }.vat-detail__short { display:inline;font-size:16px;letter-spacing:.08em }.load-error__actions { display:grid;grid-template-columns:1fr }.load-error__actions .btn { width:100% } }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .sales-hero { padding:22px }.hero-facts { max-width:700px }.revision-alert { grid-template-columns:auto minmax(0,1fr) auto;align-items:center }.revision-alert .btn { grid-column:auto }.sales-line { padding:15px 18px }.sales-line__identity { grid-template-columns:52px minmax(0,1fr) }.sales-line__photo { width:52px;height:52px }.loading-grid { grid-template-columns:1fr 1fr } }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) { .sales-view-page { padding-bottom:24px }#sales-products,#sales-delivery,#sales-control,#sales-status { scroll-margin-top:calc(var(--appbar-h) + 28px) }.sales-layout { grid-template-columns:minmax(0,1fr) minmax(250px,310px);align-items:start }.sales-main { grid-column:1;grid-row:1 }.sales-side { grid-column:2;grid-row:1/3;position:sticky;top:calc(var(--appbar-h) + 26px) }.history-card { grid-column:1;grid-row:2 }.details-grid { grid-template-columns:repeat(3,1fr) }.details-grid>.detail-item:last-child:nth-child(odd) { grid-column:auto }.sales-hero__top { align-items:center }.sales-hero h1 { max-width:700px }.sales-side .btn { min-height:46px }.sales-detail-dock { display:none } }
  `],
})
export class SalesView {
  readonly stockGuide = salesStockGuide();
  /** A concept invoice or credit note has no number until it leaves: the header reads "Conceptfactuur". */
  readonly salesNumber = salesNumber;
  readonly splitOpen = signal(false);
  readonly splitBusy = signal(false);
  readonly splitBlockReason = salesSplitBlockReason;
  readonly isPartner = isPartnerDocument;
  canDeactivate(): boolean {
    /* Leaving: the 3D over the screen goes first. */
    this.pallets3d.set(null);
    return !this.splitBusy();
  }
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.splitBusy()) return;
    event.preventDefault(); event.returnValue = '';
  }
  openSplit(): void { if (this.invoiceBusy() || this.sendingQuote() || this.splitBlockReason(this.view()) || this.isWebOrder()) return; this.splitOpen.set(true); }
  closeSplit(): void { if (this.splitBusy()) return; this.splitOpen.set(false); const id = this.view()?.order.id; if (id) void this.load(id); }
  splitSaved(result: SalesSplitResult): void {
    this.splitOpen.set(false); this.splitBusy.set(false);
    if (this.view()?.order.id !== result.current.order.id) return;
    this.view.set(result.current); void this.work.refresh(true);
    this.ui.toast(`Order gesplitst · ${salesNumber(result.later.order)} voor de nalevering`);
    void this.load(result.current.order.id);
  }
  fulfillmentChanged(updated: SalesOrderView): void {
    if (this.view()?.order.id !== updated.order.id) return;
    this.view.set(updated); void this.work.refresh(true);
  }

  readonly allProductsUnavailable = computed(() => salesAllProductsUnavailable(this.view()));
  readonly unavailableLineCount = salesUnavailableLineCount;
  readonly lineUnavailable = salesLineUnavailable;
  readonly lineRequestedQuantity = salesLineRequestedQuantity;
  readonly customerAuthoredMessage = customerMessageIsReadOnly;
  readonly customerNote = originalCustomerMessage;
  readonly advanceAgreement = computed(() => advanceAgreementFor(this.view()));
  /** Our own name for the linked container (alias, else number), from the server's live field or the cargo snapshot. */
  readonly containerLabel = computed(() => salesContainerName(this.view()));
  readonly containerNumber = computed(() => containerNumberHint(this.containerLabel(), salesContainerNumber(this.view())));
  readonly containerId = computed(() => linkedPurchaseOrderId(this.view()?.order));
  readonly isPartnerDocument = isPartnerDocument;
  readonly isAdvance = isAdvanceDocument;
  /** A partner advance or a regular voorschotfactuur: no goods, so no shipping step or packing slip. */
  readonly skipsShipping = skipsShipping;
  /** Made from the partner's meldingen (Veilingverkopen): its stock already left with them, nothing to ship. */
  readonly reportBacked = isReportBacked;
  readonly shipsViaReports = shipsViaReports;
  readonly reportShippedLabel = REPORT_SHIPPED_LABEL;
  readonly isAdvanceInvoice = isAdvanceInvoice;
  readonly advanceSummary = advanceContentsSummary;
  readonly displayedProfit = displayedSalesProfit;
  readonly receiptOpenRequest = signal(0);
  readonly refundOpenRequest = signal(0);
  paymentReceived(fresh: SalesOrderView): void { this.view.set(fresh); void this.sales.history(fresh.order.id).then((history) => this.history.set(history)).catch(() => undefined); }

  /* ---- credit notes ---------------------------------------------------- */
  readonly isCreditNote = computed(() => isCreditNote(this.view()?.order));
  /** A service by choice (Btw-regeling › Dienst): nothing is shipped, so no Levering, freight or goods profit. */
  readonly isServiceDoc = computed(() => isServiceTreatment(this.view()?.priced.totals.vatTreatment));
  /** A credit note corrects an invoice; it tells no margin or profit story anywhere. Quotes and invoices keep theirs. */
  readonly showsMargin = computed(() => !this.isCreditNote());
  readonly canCreateCredit = computed(() => canCreateCreditNote(this.view()));
  readonly creditSheetOpen = signal(false);
  readonly offsetOpen = signal(false);
  readonly offsetTarget = signal<number | null>(null);
  /** The credited invoice, for the open amount behind 'Verrekenen met F-…'. */
  readonly creditOriginal = signal<SalesOrderView | null>(null);
  private creditOriginalVersion = 0;
  readonly creditOriginalOpenEur = computed(() => Math.max(0, this.creditOriginal()?.paymentSummary?.remainingEur ?? 0));
  readonly creditSettlement = computed(() => creditNoteSettlement(this.view()?.paymentSummary, this.view()?.order.status));
  /** Cancelled, rejected or expired: the tegoed lapsed and counts nowhere. */
  readonly creditDead = computed(() => isDeadCreditNote(this.view()?.order));
  readonly creditStep = computed(() => { const data = this.view(); return data && this.isCreditNote() ? creditNoteNextStep(data, this.creditOriginalOpenEur()) : null; });
  readonly creditReason = computed(() => creditReasonLabel(this.view()?.order.creditReason));
  readonly canCancelCredit = computed(() => {
    const data = this.view();
    return !!data && this.isCreditNote() && ['UITGEREIKT', 'VERZONDEN', 'BEKEKEN'].includes(data.order.status)
      && !data.order.archivedAt && !data.order.goodsReturnedAt && !(data.paymentSummary?.payments?.length);
  });
  readonly canReturnGoods = computed(() => {
    const data = this.view();
    if (!data || !this.isCreditNote() || (data.order.purpose ?? 'STANDARD') !== 'STANDARD') return false;
    return ['UITGEREIKT', 'VERZONDEN', 'BEKEKEN', 'BETAALD'].includes(data.order.status) && data.priced.lines.some((line) => line.quantity > 0)
      && !data.order.goodsReturnedAt && !!this.creditOriginal()?.order.goodsShippedAt && !isReportBacked(this.creditOriginal());
  });
  readonly returnSheet = signal<{ rows: { name: string; photoUrl: string | null; qty: number; unitLabel: string; before: number | null; after: number | null }[]; number: string } | null>(null);
  private loadCreditOriginal(view: SalesOrderView | null): void {
    const version = ++this.creditOriginalVersion;
    const id = view && isCreditNote(view.order) ? (view.order.creditedInvoiceId ?? view.creditedInvoiceId ?? null) : null;
    if (id == null) { this.creditOriginal.set(null); return; }
    void this.sales.order(id).then((original) => { if (version === this.creditOriginalVersion) this.creditOriginal.set(original); }).catch(() => undefined);
  }
  creditCreated(_view: SalesOrderView): void { this.creditSheetOpen.set(false); }
  openOffset(target: number | null): void { if (!this.isCreditNote() || this.invoiceBusy()) return; this.offsetTarget.set(target); this.offsetOpen.set(true); }
  offsetApplied(fresh: SalesOrderView): void { this.offsetOpen.set(false); if (this.view()?.order.id === fresh.order.id) this.paymentReceived(fresh); void this.work.refresh(true); }
  /** 'Terugbetaling noteren': the Status section's refund sheet, prefilled with the open tegoed. */
  noteRefund(): void { this.scrollToSection('sales-status'); this.refundOpenRequest.update((value) => value + 1); }
  issueCreditNote(): void {
    const data = this.view();
    if (!data || !this.isCreditNote() || data.order.status !== 'CONCEPT' || this.invoiceBusy()) return;
    this.ui.confirm({ title: 'Creditnota uitreiken', message: `<b>${escapeHtml(salesNumber(data.order))}</b> wordt vastgezet. Er gaat geen e-mail uit.`, confirmLabel: 'Uitreiken' }, async () => {
      if (this.view()?.order.id !== data.order.id || this.invoiceBusy()) return;
      this.invoiceBusy.set(true);
      try { this.paymentReceived(await this.sales.issueInvoice(data.order.id)); void this.work.refresh(true); this.ui.toast('Creditnota uitgereikt'); }
      catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Creditnota uitreiken mislukt'), 'err'); }
      finally { this.invoiceBusy.set(false); }
    });
  }
  cancelCredit(): void {
    const data = this.view();
    if (!data || !this.canCancelCredit() || this.invoiceBusy()) return;
    this.ui.confirm({ title: 'Creditnota annuleren', message: `<b>${escapeHtml(salesNumber(data.order))}</b> vervalt; het nummer blijft gereserveerd. De factuur telt weer volledig.`, confirmLabel: 'Creditnota annuleren', danger: true }, async () => {
      if (this.view()?.order.id !== data.order.id || this.invoiceBusy()) return;
      this.invoiceBusy.set(true);
      try { this.paymentReceived(await this.sales.cancelQuote(data.order.id, '', false)); void this.work.refresh(true); this.ui.toast('Creditnota geannuleerd'); }
      catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Annuleren mislukt'), 'err'); }
      finally { this.invoiceBusy.set(false); }
    });
  }
  async openReturnSheet(data: SalesOrderView): Promise<void> {
    if (!this.canReturnGoods() || this.invoiceBusy()) return;
    const stockById = new Map(this.products().filter((product) => product.id !== null).map((product) => [product.id!, product.stockQuantity ?? 0]));
    const rows = data.priced.lines.filter((line) => line.quantity > 0).map((line) => {
      const before = stockById.has(line.productId) ? stockById.get(line.productId)! : null;
      return { name: line.description, photoUrl: line.photoUrl, qty: line.quantity, unitLabel: this.lineUnit(line.productId).plural, before, after: before === null ? null : before + line.quantity };
    });
    this.returnSheet.set({ rows, number: salesNumber(data.order) });
  }
  async confirmReturnGoods(): Promise<void> {
    const data = this.view();
    if (!data || !this.returnSheet() || this.invoiceBusy()) return;
    this.invoiceBusy.set(true);
    try { this.paymentReceived(await this.sales.returnGoods(data.order.id)); this.returnSheet.set(null); this.ui.toast('Goederen terug in voorraad geboekt'); }
    catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Retour boeken mislukt'), 'err'); }
    finally { this.invoiceBusy.set(false); }
  }

  private readonly sales = inject(SalesApi);
  private readonly catalog = inject(CatalogApi);
  private readonly lists = inject(ErpLists);
  private readonly ui = inject(Ui);
  private readonly work = inject(WorkQueue);

  readonly id = input<string>('');
  readonly validOrderId = computed(() => {
    const value = Number(this.id());
    return Number.isInteger(value) && value > 0;
  });
  readonly view = signal<SalesOrderView | null>(null);
  protected readonly mailVersion = signal(0);
  readonly customers = signal<Customer[]>([]);
  readonly countries = signal<Country[]>([]);
  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly families = signal<ProductFamily[]>([]);
  readonly revisions = signal<QuoteRevision[]>([]);
  readonly history = signal<QuoteEvent[]>([]);
  readonly desktop = inject(DesktopViewport);
  private readonly injector = inject(Injector);
  readonly canvas = inject(DuoCanvas);
  readonly hybrid = this.canvas.hybrid;
  readonly hybridQuote = computed(() => this.hybrid() && !this.isInvoice() && !this.isCreditNote());
  readonly wideQuote = computed(() => !this.hostBridge.present && this.canvas.pose() === 'side' && !this.isInvoice() && !this.isCreditNote());
  readonly closedQuote = computed(() => this.canvas.closed() && !this.desktop.active() && !this.isInvoice() && !this.isCreditNote());
  private readonly quoteSlot = viewChild<ElementRef<HTMLElement>>('quoteSlot');
  readonly quoteFitsRail = signal(false);
  readonly quoteActions = computed<ContextMenuItem[]>(() => {
    const items: ContextMenuItem[] = [{ id: 'back', label: 'Terug', iconName: 'chevron-left' }];
    if (!this.isCreditNote() || this.view()?.order.status === 'CONCEPT') {
      items.push({ id: 'edit', label: this.actionLabel(), iconName: 'pencil' });
    }
    items.push({ id: 'pdf', label: 'PDF', iconName: 'pdf', disabled: this.downloading() });
    if (this.canCancel()) items.push({
      id: 'cancel', label: this.cancelLabel(), iconName: 'close', danger: true, disabled: this.cancelling(),
    });
    else if (this.canCancelCredit()) items.push({
      id: 'cancelCredit', label: 'Creditnota annuleren', iconName: 'close', danger: true, disabled: this.invoiceBusy(),
    });
    return items;
  });

  pickQuoteAction(item: ContextMenuItem): void {
    if (!this.quoteActions().some(action => action.id === item.id && !action.disabled)) return;
    if (item.id === 'back') return this.goBack();
    if (item.id === 'edit') {
      const data = this.view();
      if (data) void this.routerNav.navigate(['/sales', data.order.id, 'edit']);
      return;
    }
    // Let the Hybrid menu return focus before the next sheet captures its
    // opener. Opening both on the same render put focus behind the new sheet.
    const orderId = this.view()?.order.id;
    afterNextRender(() => queueMicrotask(() => {
      if (this.view()?.order.id !== orderId) return;
      if (item.id === 'pdf' && !this.downloading()) this.downloadPdf();
      if (item.id === 'cancel' && this.canCancel() && !this.cancelling()) this.openCancel();
      if (item.id === 'cancelCredit') this.cancelCredit();
    }), { injector: this.injector });
  }

  private readonly browserLocation = inject(Location);

  goBack(): void {
    if (window.history.length <= 1) { void this.routerNav.navigateByUrl('/sales'); return; }
    this.browserLocation.back();
  }

  /**
   * The native host's chrome for the phone document (its hero bar is hidden there): Bewerken/Beheren as the
   * primary (In verwerking nemen while a website order waits), PDF, and Annuleren / Order splitsen in the menu.
   * In the iPhone Duo's strip poses the title is the number alone (P21): the hero right under it names the customer.
   */
  readonly hostPage = computed<HostPageInput | null>(() => {
    const data = this.view();
    if (!data) return null;
    const insets = this.hostBridge.insets();
    const strip = !!insets && stripSide(insets) !== null;
    const label = this.actionLabel();
    const edit: HostAction = { id: 'edit', label, symbol: label === 'Bewerken' ? 'pencil' : 'slider.horizontal.3' };
    const canEdit = !this.isCreditNote() || data.order.status === 'CONCEPT';
    const take = this.webOrderOpen();
    const menu: HostMenuItem[] = [];
    if (this.canCancel()) menu.push({ id: 'openCancel', label: this.cancelLabel('Annuleren'), icon: 'close', destructive: true, disabled: this.cancelling() });
    else if (this.canCancelCredit()) menu.push({ id: 'cancelCredit', label: 'Annuleren', icon: 'close', destructive: true, disabled: this.invoiceBusy() });
    if (!this.isCreditNote() && !this.isWebOrder() && !this.splitBlockReason(data)) {
      menu.push({ id: 'openSplit', label: 'Order splitsen', disabled: this.invoiceBusy() || this.sendingQuote() });
    }
    return {
      title: salesNumber(data.order), subtitle: strip ? null : this.customerName(), back: { label: this.hostBridge.belowLabel() || 'Verkoop', url: '' },
      primary: take ? { id: 'openTake', label: 'In verwerking nemen', disabled: this.invoiceBusy() } : canEdit ? edit : null,
      actions: [...(take && canEdit ? [edit] : []), { id: 'downloadPdf', label: 'PDF', icon: 'pdf', disabled: this.downloading() }],
      menu, tabBar: 'erp',
    };
  });

  hostAction(event: HostActionEvent): void {
    const data = this.view();
    switch (event.id) {
      case 'edit': if (data) void this.routerNav.navigate(['/sales', data.order.id, 'edit']); break;
      case 'downloadPdf': this.downloadPdf(); break;
      case 'openCancel': this.openCancel(); break;
      case 'cancelCredit': this.cancelCredit(); break;
      case 'openSplit': this.openSplit(); break;
      case 'openTake': this.openTake(); break;
      case 'back': this.goBack(); break;
    }
  }
  private readonly routerNav = inject(Router);
  private readonly hostBridge = inject(HostBridge);

  readonly portalLink = signal<CustomerPortalLink | null>(null);
  readonly profitMode = signal<'UNIT' | 'LINE'>('UNIT');
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly downloading = signal(false);
  readonly pdfSheet = signal(false);
  /** The pallet (from 0) the 3D view of the order's pallets opened on; null while it is shut. */
  readonly pallets3d = signal<number | null>(null);
  /** The order's pallets in 3D, also once its transport no longer changes (the warehouse loads from it). */
  readonly can3dOrder = computed(() => {
    const data = this.view();
    return !!data && this.products().length > 0 && orderPallets3d(data).length > 0;
  });
  readonly pdfInitialChoice = signal<SalesPdfChoice | null>(null);
  readonly copyingLink = signal(false);
  readonly deleting = signal(false);

  readonly customer = computed(() => {
    const customerId = this.view()?.order.customerId;
    return this.customers().find((item) => item.id === customerId) ?? null;
  });

  readonly country = computed(() => {
    const code = this.view()?.order.countryCode;
    return this.countries().find((item) => item.code === code) ?? null;
  });

  readonly pendingRevision = computed(
    () => this.revisions().find((item) => item.status === 'IN_AFWACHTING') ?? null);

  readonly actionLabel = computed(() =>
    this.view()?.order.status === 'CONCEPT' && !this.webOrderOpen() ? 'Bewerken' : 'Beheren');

  readonly lineSections = computed(() => salesLineSections(
    this.view()?.priced.lines ?? [], this.products(), this.categories(), this.families()));
  private readonly productsById = computed(() => new Map(this.products().flatMap((product) =>
    product.id === null ? [] : [[product.id, product] as const])));

  readonly detailSections: readonly SalesDetailSectionId[] = [
    'sales-products', 'sales-delivery', 'sales-control', 'sales-status',
  ];
  readonly activeDetailSection = signal<SalesDetailSectionId>('sales-products');
  private readonly detailNav = viewChild<ElementRef<HTMLElement>>('detailNav');

  scrollToSection(id: SalesDetailSectionId): void {
    this.activeDetailSection.set(id);
    const target = document.getElementById(id);
    const nav = this.detailNav()?.nativeElement;
    if (this.canvas.webSide() && target && nav) {
      // The window's phone header clearance is too tall for the landscape
      // detail pane. Align the section with its actual navigation band.
      const offset = (parseFloat(getComputedStyle(nav).top) || 0) + nav.offsetHeight + 8;
      window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top - offset, behavior: 'instant' });
    } else target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  @HostListener('window:scroll')
  trackDetailSection(): void {
    if (!this.view()) return;
    const railBottom = this.detailNav()?.nativeElement.getBoundingClientRect().bottom ?? 0;
    /* Controle is a parallel sticky rail on desktop, so it must not eclipse
       Producten merely because both columns start at the same y-position. */
    const reports = isReportBacked(this.view());
    const tracked: readonly SalesDetailSectionId[] = (this.desktop.active()
      ? ['sales-products', 'sales-delivery', 'sales-status'] as const
      : this.detailSections).filter((id) => id !== 'sales-delivery' || !reports);
    let current: SalesDetailSectionId = tracked[0];
    for (const id of tracked) {
      const section = document.getElementById(id);
      if (section && section.getBoundingClientRect().top <= railBottom + 18) current = id;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 12) {
      current = tracked[tracked.length - 1];
    }
    if (current !== this.activeDetailSection()) this.activeDetailSection.set(current);
  }

  /** One decision at a time, derived from the same statuses the action methods use. */
  hasStatusAction(data: SalesOrderView): boolean {
    if (this.pendingRevision()) return true;
    if (data.order.docType === 'CREDITNOTA') return !!this.creditStep()?.label;
    if ((data.order.docType ?? 'OFFERTE') === 'FACTUUR') {
      return data.order.status === 'CONCEPT' || (!this.skipsShipping(data) && !data.order.goodsShippedAt && !this.shipsViaReports(data))
        || data.order.status !== 'BETAALD';
    }
    return data.order.status === 'CONCEPT' || data.order.status === 'GEACCEPTEERD';
  }

  /**
   * A sent quote that still owes the customer its delivery term (quote-status openDeliveryTerm), while Beheren may still fill it in.
   * On every canvas: the folded Duo (closed and hybrid) shows the same next-step card as the phone, with its own buttons.
   */
  openTerm(data: SalesOrderView) {
    if (this.isCreditNote() || this.reportBacked(data) || data.order.archivedAt) return null;
    return openDeliveryTerm(data.order, data.priced.lines);
  }

  nextStepOpensEditor(data: SalesOrderView): boolean {
    if (data.webOrder?.customerEditable) return false;
    if (this.pendingRevision()) return true;
    if (data.order.docType === 'CREDITNOTA') return false;
    /* An approved website order whose figures moved cannot be invoiced: the editor holds 'Nieuwe kopie'. */
    if (data.webOrder && data.order.status === 'GEACCEPTEERD' && !webOrderInvoiceable(data)) return true;
    return (data.order.docType ?? 'OFFERTE') !== 'FACTUUR'
      && data.order.status !== 'CONCEPT' && data.order.status !== 'GEACCEPTEERD';
  }

  nextStepTitle(data: SalesOrderView): string {
    if (data.webOrder?.customerEditable) return 'Bestelling in verwerking nemen';
    if (data.webOrder?.customerCancelledAt) return 'Door klant geannuleerd';
    if (data.webOrder && data.order.status === 'GEACCEPTEERD' && !webOrderInvoiceable(data)) return 'Nieuwe kopie ter goedkeuring';
    if (data.webOrder && webOrderSendChoice(data)?.defaultMode === 'invoice' && data.order.status === 'CONCEPT') return 'Factuur naar de klant';
    if (data.webOrder && webOrderNeedsApproval(data)) return 'Bestelling ter goedkeuring naar de klant';
    if (data.order.docType === 'CREDITNOTA') return this.creditStep()?.title ?? 'Creditnota';
    if (data.order.status === 'CONCEPT' && salesAllProductsUnavailable(data)) return 'Wacht op beschikbare producten';
    if (this.pendingRevision()) return 'Wijzigingsvoorstel beoordelen';
    if ((data.order.docType ?? 'OFFERTE') === 'FACTUUR') {
      if (data.order.status === 'CONCEPT') return 'Factuur naar de klant';
      if ((data.creditedEur ?? 0) > 0 && data.creditedEur! >= Math.abs(data.paymentSummary?.invoiceTotalEur ?? data.priced.totals.totalInclVat) - 0.005) return 'Afgerond · gecrediteerd';
      if (!this.skipsShipping(data) && !data.order.goodsShippedAt && !this.shipsViaReports(data)) return 'Bestelling verzenden';
      if (data.order.status !== 'BETAALD') return 'Betaling registreren';
      return 'Order afgerond';
    }
    if (data.order.status === 'CONCEPT') return data.order.sentAt
      ? 'Nieuwe versie naar de klant' : 'Offerte naar de klant';
    if (data.order.status === 'GEACCEPTEERD') return advanceAgreementFor(data) ? 'Voorschotfacturen beheren' : data.invoicedAsId ? statusOf(data).label : invoiceActionLabel(data, 'Factuur maken');
    if (data.order.status === 'VERZONDEN' || data.order.status === 'BEKEKEN') {
      const term = this.openTerm(data);
      if (term) return term === 'send' ? 'Levertermijn naar de klant' : 'Levertermijn invullen';
      return 'Reactie van de klant volgen';
    }
    if (data.order.status === 'AFGEWEZEN' || data.order.status === 'VERLOPEN') {
      return 'Nieuwe versie voorbereiden';
    }
    if (data.order.status === 'GEANNULEERD') return 'Geannuleerd; heropenen kan';
    return 'Verkoopdocument beheren';
  }

  nextStepHelp(data: SalesOrderView): string {
    if (data.webOrder?.customerEditable) return 'De klant kan nog wijzigen. Neem ze in verwerking om te bewerken, te versturen of te factureren.';
    if (data.webOrder?.customerCancelledAt) return 'De klant annuleerde deze bestelling op de website; heropenen kan niet.';
    if (data.webOrder && data.order.status === 'GEACCEPTEERD' && !webOrderInvoiceable(data)) return 'De cijfers wijken af van de versie waarmee de klant akkoord ging. Maak via Beheren een nieuwe kopie en verstuur die ter goedkeuring.';
    if (data.webOrder && webOrderSendChoice(data)?.defaultMode === 'invoice' && data.order.status === 'CONCEPT') return webOrderSendChoice(data)!.needsAgreement
      ? 'Gewijzigd t.o.v. de bestelling. Ging de klant akkoord, stuur dan de factuur; anders ter goedkeuring.'
      : 'Gelijk aan de bestelling: de factuur kan meteen naar de klant.';
    if (data.webOrder && webOrderNeedsApproval(data)) return 'Deze bestelling wijkt af van wat de klant bestelde of werd al eens verstuurd. Verstuur ze ter goedkeuring, of maak de factuur als de klant buiten de link akkoord ging.';
    if (data.order.docType === 'CREDITNOTA') return this.creditStep()?.help ?? '';
    if ((data.order.docType ?? 'OFFERTE') === 'FACTUUR' && (data.creditedEur ?? 0) > 0 && data.creditedEur! >= Math.abs(data.paymentSummary?.invoiceTotalEur ?? data.priced.totals.totalInclVat) - 0.005) return 'De creditnota nam de hele factuur terug; er valt niets meer te ontvangen.';
    if (data.order.status === 'CONCEPT' && salesAllProductsUnavailable(data)) return `Dit concept blijft bewaard. Herstel minstens één product via ${this.closedQuote() ? 'Beheren' : 'Bewerken'} om het document uit te geven of te versturen.`;
    if (this.pendingRevision()) return 'De klant wacht op jouw keuze. Open het voorstel en neem de wijzigingen gericht over.';
    if ((data.order.docType ?? 'OFFERTE') === 'FACTUUR') {
      if (data.order.status === 'CONCEPT') return 'Mail de PDF vanuit het ERP, of markeer ze bij de extra acties als je ze zelf bezorgde.';
      if (!this.skipsShipping(data) && !data.order.goodsShippedAt && !this.shipsViaReports(data)) return 'Bevestig de verzending en punt de verkochte aantallen één keer uit de voorraad.';
      if (data.order.status !== 'BETAALD') return this.reportBacked(data) ? 'De voorraad ging al met de meldingen; leg de betaling vast zodra ze binnen is.' : 'Leg de betaling vast zodra het bedrag ontvangen is.';
      return this.skipsShipping(data) || this.reportBacked(data) ? 'Factuur en betaling zijn verwerkt.' : 'Factuur, verzending en betaling zijn verwerkt. De pakbon blijft beschikbaar.';
    }
    if (data.order.status === 'CONCEPT') return advanceAgreementFor(data)
      ? 'Controleer de afspraken. De voorschotfacturen maak je per termijn bij het betaalplan.'
      : 'Verstuur deze offerte of maak meteen een conceptfactuur. Bij omzetting wordt de offerte gearchiveerd; er gaat geen e-mail uit.';
    const made = data.order.status === 'GEACCEPTEERD' && !advanceAgreementFor(data) ? quoteSettlement(data) : null;
    if (made) return `${data.invoicedAs ? 'Factuur ' : ''}${made.number}${made.state ? ` · ${made.state}` : ''}. De offerte is ermee afgerond.`;
    if (data.order.status === 'GEACCEPTEERD') return advanceAgreementFor(data)
      ? 'Maak per afgesproken termijn een voorschotfactuur op de inkooporder. De slotfactuur volgt na verkoop.'
      : liveAdvances(data).length ? 'De slotfactuur neemt de offerte over en trekt de uitgereikte voorschotfacturen af; de btw volgt het saldo.'
      : 'Bevries deze afspraken in een nieuwe verkoopfactuur.';
    if (data.order.status === 'VERZONDEN' || data.order.status === 'BEKEKEN') {
      const term = this.openTerm(data);
      if (term === 'send') return 'De leverweek is ingevuld. Verstuur de offerte opnieuw, dan krijgt de klant de levertermijn.';
      if (term) return `${term.line.description} heeft nog geen leverweek. Vul de week in en verstuur de offerte opnieuw; de klant wacht op een datum.`;
      return canCreateInvoiceFromQuote(data)
        ? 'De klantlink blijft actief. Ging de klant buiten de link akkoord? Maak dan de factuur.'
        : 'De klantlink blijft actief. Open Beheren alleen als je een nieuwe versie wilt voorbereiden.';
    }
    return 'Open Beheren om deze status of een nieuwe versie verder af te handelen.';
  }

  readonly isInvoice = computed(() => (this.view()?.order.docType ?? 'OFFERTE') === 'FACTUUR');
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

  /* Cancelling from the read view: the place a website request is first
     seen, so a request sent by mistake is closed and the customer told
     without opening the editor. */
  readonly cancelSheet = signal(false);
  readonly cancelMessage = signal('');
  readonly cancelNotify = signal(false);
  readonly cancelling = signal(false);
  readonly canCancel = computed(() => {
    const data = this.view();
    if (!data || this.isInvoice() || this.isCreditNote()) return false;
    return ['CONCEPT', 'VERZONDEN', 'BEKEKEN', 'WIJZIGING_GEVRAAGD'].includes(data.order.status);
  });
  /** A website request that never became a sent quotation. */
  readonly isRequest = computed(() => {
    const order = this.view()?.order;
    return !!order && isWebsiteQuoteRequest(order) && !order.sentAt;
  });
  readonly customerEmail = computed(() => this.customer()?.email?.trim() || '');

  /* ---- website orders: read-only until staff take them, and every write presents this screen's revision ---- */
  readonly isWebOrder = computed(() => isWebOrder(this.view()));
  /** The customer may still change or cancel: nothing is sent or invoiced from here until the order is taken. */
  readonly webOrderOpen = computed(() => customerCanStillChange(this.view()));
  readonly webOrderNotice = computed(() => webOrderNotice(this.view(), (value) => new DateTimeNlPipe().transform(value)));
  /** Every send of a website order that is still a concept asks the customer to approve this version. */
  readonly sendForApproval = computed(() => webOrderSendsForApproval(this.view()));
  readonly sendCopy = computed(() => webOrderSendCopy(this.view()));
  /** Unchanged website order: the invoice is the primary action, sending the secondary one. */
  invoiceFirst(data: SalesOrderView): boolean { return webOrderInvoiceFirst(data); }
  readonly takeSheet = signal(false);
  /**
   * The server mails a cancellation only when the customer record holds an
   * address, for a website order too. Without one nothing leaves, so the
   * switch and the toast must not promise a mail.
   */
  readonly cancelMailPossible = computed(() => !!this.customerEmail());
  /** A website order whose figures are not the ordered or approved ones: no invoice and no advance invoice. */
  invoiceBlockedByOrder(data: SalesOrderView): boolean {
    return customerCanStillChange(data) || (isWebOrder(data) && !webOrderInvoiceable(data));
  }
  /** 'Bestelling annuleren' on a website order in every state; a legacy request keeps its wording until it is sent. */
  cancelLabel(fallback = 'Offerte annuleren'): string {
    return this.isWebOrder() ? 'Bestelling annuleren' : this.isRequest() ? 'Aanvraag annuleren' : fallback;
  }

  /**
   * Shows a view the server answered. Any staff write takes an untaken
   * website order into processing; when that happened without the button,
   * the screen says so once.
   */
  /** A concept whose pallets staff may still change (not archived, not the customer's own web order): 3D and Aanduiden make its hand layout. */
  readonly layoutable = computed(() => {
    const data = this.view();
    return !!data && data.order.status === 'CONCEPT' && !data.order.archivedAt && !data.webOrder?.customerEditable
      && (data.order.loadMode ?? 'PALLETS') === 'PALLETS' && data.order.docType !== 'CREDITNOTA' && !layoutFixed(data);
  });

  /** The pallets 3D or Aanduiden kept on a concept become its own layout (Zelf indelen): count and freight follow. */
  async saveLayout(pallets: OrderPallet[]): Promise<void> {
    const data = this.view();
    if (!data || !this.layoutable()) return;
    try {
      this.show(await this.sales.updateShipping(data.order.id, shippingSnapshot({ ...data.order, pallets, maxPalletHeightCm: null, palletSpillCm: null }),
        webOrderRevision(data)), false);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De indeling kon niet bewaard worden. Probeer opnieuw.'), 'err');
    }
  }

  show(fresh: SalesOrderView, announceProcessing = true): void {
    const previous = this.view();
    if (announceProcessing && previous?.order.id === fresh.order.id && previous.webOrder
        && !previous.webOrder.processingStartedAt && fresh.webOrder?.processingStartedAt) {
      this.ui.toast('Bestelling is nu in verwerking; de klant kan ze niet meer wijzigen.');
    }
    this.view.set(fresh);
  }

  /** "Leveradres overnemen" filled the customer record: show the answer and read the cached customers again. */
  customerAddressTaken(updated: SalesOrderView): void {
    if (this.view()?.order.id !== updated.order.id) return;
    this.show(updated);
    void this.sales.customers().then((customers) => this.customers.set(customers)).catch(() => undefined);
  }

  openTake(): void {
    if (!this.webOrderOpen() || this.invoiceBusy()) return;
    this.takeSheet.set(true);
  }

  /** 'In verwerking nemen': from here on the order is staff's and the customer is told by mail. */
  async take(): Promise<void> {
    const data = this.view();
    if (!data || !customerCanStillChange(data) || this.invoiceBusy()) return;
    this.invoiceBusy.set(true);
    try {
      const taken = await this.sales.takeIntoProcessing(data.order.id, webOrderRevision(data));
      if (this.view()?.order.id !== data.order.id) return;
      this.takeSheet.set(false);
      this.show(taken, false);
      this.mailVersion.update(n => n + 1);
      void this.sales.history(data.order.id).then((history) => this.history.set(history)).catch(() => undefined);
      void this.work.refresh(true);
      this.ui.toast('In verwerking genomen · de klant krijgt een e-mail');
    } catch (failure: unknown) {
      this.actionFailed(failure, 'In verwerking nemen mislukt', data.order.id);
    } finally { this.invoiceBusy.set(false); }
  }

  /**
   * Toasts a failed action. When the customer changed or cancelled the
   * website order meanwhile, the server wrote nothing and this copy is stale:
   * the latest version loads by itself (a read view has nothing local to lose).
   *
   * `orderId` is the document the action ran on. This screen is reused when
   * only the id in the address changes, so an answer can arrive after the
   * user moved on: it is then only toasted and the document now on screen is
   * left alone.
   */
  private actionFailed(failure: unknown, fallback: string, orderId: number): void {
    if (this.view()?.order.id !== orderId || !isWebOrderConflict(failure)) { this.ui.toast(messageOf(failure, fallback), 'err'); return; }
    this.ui.toast(WEB_ORDER_RELOADED, 'err');
    this.reloadAfterConflict();
  }

  reloadAfterConflict(): void {
    this.cancelSheet.set(false); this.sendSheetOpen.set(false); this.takeSheet.set(false);
    const id = this.view()?.order.id;
    if (id != null) void this.load(id);
  }

  openCancel(): void {
    this.cancelMessage.set('');
    /* A quote the customer never received is cancelled quietly; telling them is a choice. */
    this.cancelNotify.set(this.cancelMailPossible() && (this.isWebOrder() || this.isRequest() || customerHasQuote(this.view()?.order)));
    this.cancelSheet.set(true);
  }

  async cancel(): Promise<void> {
    const data = this.view();
    if (!data || this.cancelling()) return;
    this.cancelling.set(true);
    try {
      const notify = this.cancelNotify() && this.cancelMailPossible();
      const what = isWebOrder(data) ? 'Bestelling' : this.isRequest() ? 'Aanvraag' : 'Offerte';
      /* Cancelling an untaken website order also takes it; the cancellation is what the screen reports. */
      this.show(await this.sales.cancelQuote(data.order.id, this.cancelMessage(), notify, webOrderRevision(data)), false);
      if (notify) this.mailVersion.update(n => n + 1);
      this.cancelSheet.set(false);
      this.ui.toast(notify ? `${what} geannuleerd; de klant is verwittigd` : `${what} geannuleerd`);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Annuleren mislukt', data.order.id);
    } finally {
      this.cancelling.set(false);
    }
  }
  readonly canDelete = computed(() => {
    const data = this.view();
    /* A website order is deleted once it is cancelled or declined; any other document only as a never-used concept. */
    return !!data && this.revisions().length === 0 && !(data.creditNotes?.length)
      && documentDeletable(data, () => isLocallyDeletableSalesDocument(data.order));
  });
  readonly invoiceBusy = signal(false);
  readonly sendSheetOpen = signal(false);
  readonly sendMessage = signal('');
  readonly sendingQuote = signal(false);
  /** The send sheet of a taken website order: the invoice or the approval, and how the customer agreed. */
  readonly sendChoice = computed(() => webOrderSendChoice(this.view()));
  readonly sendMode = signal<WebOrderSendMode>('invoice');
  readonly sendAgreedVia = signal<WebOrderAgreement | null>(null);
  readonly sendsInvoice = computed(() => !!this.sendChoice() && this.sendMode() === 'invoice');
  readonly sendConfirmLabel = computed(() => this.sendsInvoice() ? 'Factuur versturen' : (this.sendCopy()?.confirm ?? 'Versturen'));
  readonly sendConfirmBlocked = computed(() => this.sendsInvoice() && !webOrderInvoiceReady(this.sendChoice(), this.sendAgreedVia()));

  /* "Versturen met AI" (2026-12-11): a choice beside the plain send, which stays the default. */
  private readonly quoteAiStatus = inject(QuoteSendAiStatus);
  private readonly quoteAi = inject(QuoteSendAiApi);
  private readonly customerLogins = inject(LoginRequestApi);
  readonly aiSendOpen = signal(false);
  /** A quote that leaves as a quote, on a server that has the AI. */
  readonly aiOffered = computed(() => !this.isInvoice() && !this.isCreditNote() && !this.sendsInvoice()
    && this.quoteAiStatus.available() === true);

  /** From the send sheet to the AI sheet: the plain sheet closes, its personal message is not used there. */
  openAiSend(): void {
    if (!this.aiOffered() || this.sendingQuote()) return;
    this.sendSheetOpen.set(false);
    this.aiSendOpen.set(true);
  }

  /**
   * Versturen from the AI sheet: the same send as the plain one (same endpoint, same checks) with the words he kept as
   * the extra message; then, when he ticked it, the website login through the customer sheet's own "Login geven".
   */
  async sendWithAi(choice: QuoteAiSend): Promise<void> {
    const data = this.view();
    if (!data || this.sendingQuote() || this.allProductsUnavailable() || customerCanStillChange(data)) return;
    this.sendingQuote.set(true);
    try {
      const sent = await leaveInvoice(this.ui, 'mail',
        accepted => this.quoteAi.send(data.order.id!, choice, webOrderRevision(data), accepted));
      if (!sent) return;
      this.show(sent);
      this.mailVersion.update(n => n + 1);
      this.aiSendOpen.set(false);
      void this.work.refresh(true);
      this.ui.toast(webOrderSendCopy(data)?.toast ?? 'Offerte verstuurd');
      if (choice.grantLogin && sent.order.customerId) await this.grantLoginAfterSend(sent.order.customerId);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Versturen mislukt', data.order.id);
    } finally {
      this.sendingQuote.set(false);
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

  /** The quote's send sheet starts on what the order allows: the invoice when it can go, else the approval. */
  openSendSheet(): void {
    void this.quoteAiStatus.check();
    this.sendMode.set(this.sendChoice()?.defaultMode ?? 'approval');
    this.sendAgreedVia.set(null);
    this.sendSheetOpen.set(true);
  }

  confirmSendFromView(): void {
    if (this.sendsInvoice()) void this.sendInvoiceFromView();
    else void this.sendFromView();
  }

  /** "Factuur versturen" on a taken website order: agreement, invoice and mail in one call; then the invoice opens. */
  async sendInvoiceFromView(): Promise<void> {
    const data = this.view();
    if (!data || this.sendingQuote() || this.allProductsUnavailable() || customerCanStillChange(data)) return;
    const choice = webOrderSendChoice(data);
    if (!webOrderInvoiceReady(choice, this.sendAgreedVia())) return;
    this.sendingQuote.set(true);
    try {
      const agreedVia = choice!.needsAgreement ? this.sendAgreedVia() : null;
      const message = this.sendMessage().trim();
      const invoice = await leaveInvoice(this.ui, 'mail', belowMinimumAccepted =>
        this.sales.invoiceWebOrder(data.order.id, { agreedVia, message, belowMinimumAccepted }, webOrderRevision(data)));
      if (!invoice) return;
      this.sendSheetOpen.set(false);
      this.sendMessage.set('');
      void this.work.refresh(true);
      this.ui.toast(`Factuur ${salesNumber(invoice.order)} verstuurd naar de klant`);
      await this.routerNav.navigate(['/sales', invoice.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Factuur versturen mislukt', data.order.id);
    } finally {
      this.sendingQuote.set(false);
    }
  }

  /** The next step without opening the editor: the quote leaves from here. */
  async sendFromView(): Promise<void> {
    const data = this.view();
    if (!data || this.sendingQuote() || this.allProductsUnavailable() || customerCanStillChange(data)) return;
    this.sendingQuote.set(true);
    try {
      /* A document under the minimum order asks "Toch versturen?" first; a no keeps the sheet open. */
      const message = this.sendMessage().trim();
      const sent = await leaveInvoice(this.ui, 'mail',
        (belowMinimumAccepted) => this.sales.sendQuote(data.order.id!, message, webOrderRevision(data), belowMinimumAccepted));
      if (!sent) return;
      this.show(sent);
      this.mailVersion.update(n => n + 1);
      this.sendSheetOpen.set(false);
      this.sendMessage.set('');
      this.ui.toast(webOrderSendCopy(data)?.toast ?? (data.order.docType === 'CREDITNOTA' ? 'Creditnota verstuurd' : this.isInvoice() ? 'Factuur verstuurd' : 'Offerte verstuurd'));
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Versturen mislukt', data.order.id);
    } finally {
      this.sendingQuote.set(false);
    }
  }

  readonly canReopen = canReopenSalesDocument;
  reopen(): void {
    const data = this.view();
    if (!data || !this.canReopen(data) || this.invoiceBusy() || this.sendingQuote() || this.splitBusy()) return;
    this.ui.confirm({ title: 'Terug naar concept',
      message: reopenMessage(data),
      confirmLabel: 'Heropenen als concept',
    }, () => { void this.confirmReopen(data.order.id); });
  }
  private async confirmReopen(orderId: number): Promise<void> {
    const data = this.view();
    if (!data || data.order.id !== orderId || !this.canReopen(data) || this.invoiceBusy() || this.sendingQuote() || this.splitBusy()) return;
    this.invoiceBusy.set(true);
    try {
      const fresh = await this.sales.reopenQuote(orderId, webOrderRevision(data));
      if (this.view()?.order.id !== orderId) return;
      this.show(fresh); void this.work.refresh(true);
      this.ui.toast(`${fresh.order.docType === 'CREDITNOTA' ? 'Creditnota' : fresh.order.docType === 'FACTUUR' ? 'Factuur' : 'Offerte'} staat weer op concept`);
      if (fresh.order.docType === 'FACTUUR') void this.routerNav.navigate(['/sales', orderId, 'edit']);
    } catch (failure) { this.actionFailed(failure, 'Heropenen mislukt', orderId); }
    finally { this.invoiceBusy.set(false); }
  }

  /** The quote's journey, or the invoice's shorter one. */
  journey(order: SalesOrder) {
    if (order.docType === 'CREDITNOTA') return creditNoteJourney(order, this.view()?.paymentSummary?.status, this.creditSettlement());
    if ((order.docType ?? 'OFFERTE') !== 'FACTUUR') return this.quoteJourney(order.status);
    /* A voorschotfactuur has no goods either: issue, send, receipts. */
    if (isAdvanceDocument(order) || isAdvanceBillingInvoice(this.view())) {
      return advanceInvoiceJourney(order, this.view()?.paymentSummary?.status);
    }
    return invoiceJourney(order, this.view()?.paymentSummary?.status, isReportBacked(this.view()), !(order.lines ?? []).length);
  }

  makeInvoice(data: SalesOrderView): void {
    if (this.invoiceBusy() || this.sendingQuote()) return;
    const agreement = advanceAgreementFor(data);
    if (agreement) {
      void this.routerNav.navigate(['/purchasing', agreement.purchaseOrderId], { queryParams: { section: 'payments' } });
      return;
    }
    if (data.invoicedAsId) {
      void this.routerNav.navigate(['/sales', data.invoicedAsId]);
      return;
    }
    if (!canCreateInvoiceFromQuote(data)) return;
    const confirm = invoiceConfirmOptions(data, escapeHtml, invoiceNotesAgreement(data));
    if ('refused' in confirm) { this.ui.toast(confirm.refused, 'err'); return; }
    this.ui.confirm(confirm, () => { void this.createInvoice(data); });
  }

  /* ---- voorschotfacturen and the slotfactuur of a regular quote ---- */
  readonly advanceSheetOpen = signal(false);
  readonly billingTag = computed(() => billingTag(this.view()));
  readonly billingQuoteId = computed(() => this.view()?.advanceBilling?.quoteId ?? null);
  readonly invoiceActionLabel = invoiceActionLabel;
  openAdvanceSheet(): void {
    const data = this.view();
    if (!data || this.invoiceBusy() || this.sendingQuote() || advanceInvoiceBlock(data) || this.invoiceBlockedByOrder(data)) return;
    this.advanceSheetOpen.set(true);
  }

  private async createInvoice(data: SalesOrderView): Promise<void> {
    if (this.invoiceBusy() || this.sendingQuote() || this.view()?.order.id !== data.order.id) return;
    if (advanceAgreementFor(data)) { this.makeInvoice(data); return; }
    if (!canCreateInvoiceFromQuote(data)) return;
    this.invoiceBusy.set(true);
    try {
      /* The revision of this screen's copy, read inline: the node tests run this method without its imports. */
      const invoice = await this.sales.createInvoiceFrom(data.order.id!, data.webOrder?.revision ?? null, invoiceNotesAgreement(data));
      void this.work.refresh(true);
      this.ui.toast(`${salesNumber(invoice.order)} aangemaakt · niet verstuurd`);
      await this.routerNav.navigate(['/sales', invoice.order.id]);
    } catch (failure: unknown) {
      this.actionFailed(failure, 'Factuur maken mislukt', data.order.id);
    } finally {
      this.invoiceBusy.set(false);
    }
  }

  readonly canCreateInvoice = canCreateInvoiceFromQuote;

  async markSent(data: SalesOrderView): Promise<void> {
    if (this.invoiceBusy() || this.allProductsUnavailable()) return;
    this.invoiceBusy.set(true);
    try {
      const updated = await leaveInvoice(this.ui, 'mark',
        (belowMinimumAccepted) => this.sales.markInvoiceSent(data.order.id!, belowMinimumAccepted));
      if (!updated) return;
      this.view.set(updated);
      this.ui.toast(data.order.docType === 'CREDITNOTA' ? 'Creditnota staat op verstuurd' : 'Factuur staat op verstuurd');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Status wijzigen mislukt'), 'err');
    } finally {
      this.invoiceBusy.set(false);
    }
  }

  readonly shipSheet = signal<{
    /** qty = what this sheet books now; booked = what the partner's meldingen already booked ("al afgeboekt"). */
    rows: { name: string; photoUrl: string | null; qty: number; booked: number; unitLabel: string;
            before: number | null; after: number | null }[];
    pieces: number; number: string;
  } | null>(null);

  /**
   * Deducting stock is deliberate: the sheet first shows every product with
   * its photo and the count before and after, and flags a line that would
   * push the book below zero.
   */
  async openShipSheet(data: SalesOrderView): Promise<void> {
    if (this.invoiceBusy()) return;
    let stockById = new Map<number, number>();
    try {
      const products = await this.catalog.products();
      stockById = new Map(products.filter(product => product.id !== null)
        .map(product => [product.id!, product.stockQuantity ?? 0]));
    } catch { /* stock preview is best-effort; the rows then say "onbekend" */ }
    const lines = data.priced.lines.filter(line => !salesLineUnavailable(line) && line.quantity > 0);
    /* A line the meldingen already booked leaves nothing (or only its rest) to book here. */
    const splits = reportShipSplits(data, lines);
    const rows = lines.map((line, index) => {
      const before = stockById.has(line.productId) ? stockById.get(line.productId)! : null;
      const qty = splits[index].rest;
      return { name: line.description, photoUrl: line.photoUrl, qty, booked: splits[index].booked, unitLabel: this.lineUnit(line.productId).plural,
               before, after: before === null ? null : before - qty };
    });
    this.shipSheet.set({ rows, pieces: data.priced.totals.pieces, number: salesNumber(data.order) });
  }

  shipHasNegative(): boolean {
    return (this.shipSheet()?.rows ?? []).some(row => row.after !== null && row.after < 0);
  }

  confirmShipFromSheet(): void {
    const data = this.view();
    if (!data) return;
    void this.shipGoods(data);
  }

  private async shipGoods(data: SalesOrderView): Promise<void> {
    if (this.invoiceBusy()) return;
    this.invoiceBusy.set(true);
    try {
      this.view.set(await this.sales.shipGoods(data.order.id!));
      this.history.set(await this.sales.history(data.order.id!).catch(() => this.history()));
      this.shipSheet.set(null);
      this.ui.toast('Bestelling verzonden — voorraad afgepunt');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Voorraad afpunten mislukt'), 'err');
    } finally {
      this.invoiceBusy.set(false);
    }
  }

  async markPaid(data: SalesOrderView): Promise<void> {
    this.scrollToSection('sales-status');
    this.receiptOpenRequest.update((value) => value + 1);
  }

  remove(data: SalesOrderView): void {
    if (!this.canDelete() || this.deleting() || this.ui.confirmRequest() !== null) return;
    const label = data.webOrder ? 'Bestelling' : salesDocumentKind(data.order, data.settlement?.finalSettlement);
    const customer = this.customerName();
    this.ui.confirm(
      {
        title: `${label} verwijderen`,
        message: `Weet je zeker dat je ${label.toLowerCase()} `
          + `<b>${escapeHtml(salesNumber(data.order))}</b> van `
          + `<b>${escapeHtml(customer)}</b> wilt verwijderen?<br><br>`
          + TEMPORARY_DELETION_NOTICE,
        confirmLabel: 'Verwijderen',
        danger: true,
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
      void this.work.refresh(true);
      this.ui.toast(`${label} verwijderd`);
      await this.routerNav.navigate(['/sales']);
    } catch (failure: unknown) {
      this.actionFailed(failure, `${label} verwijderen mislukt`, data.order.id);
      this.deleting.set(false);
    }
  }

  constructor() {
    // Reserve the rendered section links' height, including after a turn
    // or a text-size change, without measuring on every anchor press.
    afterRenderEffect(onCleanup => {
      if (!this.hybrid()) return;
      const nav = this.detailNav()?.nativeElement;
      const page = nav?.parentElement;
      if (!nav || !page) return;
      const observer = new ResizeObserver(() => {
        page.style.setProperty('--sales-nav-h', nav.getBoundingClientRect().height + 'px');
      });
      observer.observe(nav, { box: 'border-box' });
      onCleanup(() => {
        observer.disconnect();
        page.style.removeProperty('--sales-nav-h');
      });
    });
    // Three 44px targets and 3px padding at both ends. Keep the same elements
    // in the document if a short viewport cannot fit them above the main tabs.
    afterRenderEffect(onCleanup => {
      const slot = this.quoteSlot()?.nativeElement;
      if (!slot) {
        this.quoteFitsRail.set(false);
        return;
      }
      const measure = () => this.quoteFitsRail.set(slot.getBoundingClientRect().height >= 138);
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(slot);
      onCleanup(() => observer.disconnect());
    });
    /* Lines name each product's unit ("16 bowls"); "stuks" until the list arrives. */
    void this.catalog.unitNames().catch(() => undefined);
    /* Another document in this screen (a link in the customer's price popup): the open customer sheet was the old one's. */
    effect(() => {
      this.id();
      untracked(() => this.customerSheet.set(null));
    });
    effect(() => {
      const orderId = Number(this.id());
      /* Untracked: the lists' reads must not tie this effect to every staff write. */
      if (Number.isInteger(orderId) && orderId > 0) untracked(() => void this.load(orderId));
      else {
        this.loading.set(false);
        this.loadError.set('Het ordernummer in de link is ongeldig.');
      }
    });
    /* Every fresh view refetches the credited invoice: its open amount moves with each offset. */
    effect(() => { const view = this.view(); untracked(() => this.loadCreditOriginal(view)); });
    /* The phone hero has no page header, so nothing named the tab: it kept "Document laden". After render,
       so a leaving loading header (which hands the tab back to the route title) cannot overwrite it. */
    const tabTitle = inject(Title);
    afterRenderEffect(() => {
      const number = this.view()?.order.number;
      if (number && !this.desktop.active()) tabTitle.setTitle(documentTitle(number));
    });
  }

  /** Moved by each load: an older load that answers late draws nothing. */
  private loadSeq = 0;

  private async load(orderId: number): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set('');
    this.view.set(null);
    /* The 3D belonged to the document that was there: it must not open again by itself on the next one. */
    this.pallets3d.set(null);
    this.portalLink.set(null);
    this.openLine.set(null);
    this.openProductGroups.set(new Set());
    try {
      /*
       * The lookups name and group; they never price (erp-lists.ts). A copy from earlier in this session lets
       * only the document hold the first paint; the server's answers follow quietly. A cold start waits for all,
       * so nothing regroups after the first paint.
       */
      const read = {
        customers: this.lists.read('customers'), countries: this.lists.read('countries'), products: this.lists.read('products'),
        categories: this.lists.read('categories'), families: this.lists.read('families'),
      };
      const drawn = Object.values(read).every((entry) => entry.stale !== null);
      const lookups = Promise.all([
        read.customers.answer, read.countries.answer,
        read.products.answer.catch(() => null), read.categories.answer.catch(() => null), read.families.answer.catch(() => null),
      ]);
      const documentParts = Promise.all([
        this.sales.order(orderId),
        this.sales.revisionsFor(orderId).catch(() => [] as QuoteRevision[]),
        this.sales.history(orderId).catch(() => [] as QuoteEvent[]),
        this.sales.portalLink(orderId).catch(() => null),
      ]);
      if (drawn) lookups.catch(() => undefined);
      const [[view, revisions, history, portalLink], answered] = await Promise.all([documentParts, drawn ? null : lookups]);
      if (seq !== this.loadSeq) return;
      this.view.set(view);
      this.revisions.set(revisions);
      this.history.set(history);
      this.portalLink.set(portalLink);
      if (answered) {
        const [customers, countries, products, categories, families] = answered;
        this.customers.set(customers.value);
        this.countries.set(countries.value);
        this.products.set(products?.value ?? []);
        this.categories.set(categories?.value ?? []);
        this.families.set(families?.value ?? []);
      } else {
        this.customers.set(read.customers.stale!);
        this.countries.set(read.countries.stale!);
        this.products.set(read.products.stale!);
        this.categories.set(read.categories.stale!);
        this.families.set(read.families.stale!);
        /* Each answer as it comes: a slow list never keeps another one old. */
        const apply = <T>(answer: Promise<{ readonly value: T; changed: boolean }>, target: { set(value: T): void }) =>
          void answer.then((fresh) => { if (seq === this.loadSeq && fresh.changed) target.set(fresh.value); }, () => undefined);
        apply(read.customers.answer, this.customers);
        apply(read.countries.answer, this.countries);
        apply(read.products.answer, this.products);
        apply(read.categories.answer, this.categories);
        apply(read.families.answer, this.families);
      }
      // Open the part selected in the Duo preview once the actual document
      // has rendered. Do not follow an arbitrary fragment into a form.
      const section = this.routerNav.parseUrl(this.routerNav.url).fragment;
      if (this.canvas.webSide() && (section === 'sales-products' || section === 'sales-delivery')) {
        afterNextRender(() => {
          if (this.view()?.order.id === orderId) this.scrollToSection(section);
        }, { injector: this.injector });
      }
    } catch (failure: unknown) {
      if (seq === this.loadSeq) this.loadError.set(messageOf(failure, 'Het document kon niet worden geladen'));
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  retry(): void {
    const orderId = Number(this.id());
    if (Number.isInteger(orderId) && orderId > 0) void this.load(orderId);
  }

  salesLineNumber(productId: number): number {
    return (this.view()?.priced.lines.findIndex((line) => line.productId === productId) ?? -1) + 1;
  }

  salesCategoryHeadingId(key: string): string {
    return `sales-category-${key.replace(/[^a-z0-9-]/gi, '-')}`;
  }

  productFor(productId: number): Product | null {
    return this.productsById().get(productId) ?? null;
  }

  lineUnit(productId: number) { return productSalesUnit(this.productFor(productId)); }

  lineQuantityDetail(line: PricedLine): string | null {
    return salesQuantityDetail(this.productFor(line.productId), line.quantity);
  }

  /** Customer prices live on regular quotes and invoices only, as in the editor: no credit notes, partner deals or container-cost pricing. */
  private readonly customerPricesApply = computed(() => {
    const order = this.view()?.order;
    return !!order && !isCreditNote(order) && !isPartnerDocument(order) && order.markupMode !== 'CONTAINER_COST';
  });

  /** The K on a line's price, read only: the saved line's source beside today's catalogue and customer price. */
  linePriceState(line: PricedLine): LinePriceState | null {
    if (!this.customerPricesApply()) return null;
    const saved = this.view()?.order.lines.find((item) => item.productId === line.productId);
    return linePriceState(saved, line, this.lineUnit(line.productId).singular);
  }

  /**
   * "Als klantprijs bewaren" (Emre, 2026-11-25), as in the editor: the saved lines' typed prices that are not the
   * customer's price of today, on a document that takes the customer's prices (the editor's pinsAgreedPrices: a
   * customer, a regular document, no advance invoice, no split part); not while a website order is still the
   * customer's to change. Nothing on the document changes here: only the customer's prices.
   */
  readonly customerPriceCandidates = computed<CustomerPriceCandidate[]>(() => {
    const data = this.view();
    if (!data || data.order.customerId == null || !this.customerPricesApply() || data.advanceBilling?.stage === 'ADVANCE'
        || data.fulfillment || data.webOrder?.customerEditable) return [];
    return customerPriceCandidates(data.order, data.priced.lines, this.products(), (productId) => this.lineUnit(productId).singular);
  });
  readonly customerPriceSaveOpen = signal(false);

  /** The lines' figures follow the stored prices at once; the lines themselves stay as they are. */
  customerPricesSaved(event: CustomerPricesSaved): void {
    this.customerPriceSaveOpen.set(false);
    const current = this.view();
    if (!current) return;
    this.view.set({ ...current, priced: { ...current.priced, lines: current.priced.lines.map((line) =>
      event.prices.has(line.productId) ? { ...line, customerUnitPriceEur: event.prices.get(line.productId)! } : line) } });
  }

  readonly priceSummary = linePriceSummary;
  readonly priceFigures = linePriceFigures;
  /** Nothing can be changed here, so an older pin names the customer's price of today. */
  priceHint(state: LinePriceState): string {
    return linePriceHint(state, false);
  }

  /** The display side of the line's price, before discount: "= € 35,40 per display van 12". */
  lineOtherPrice(line: PricedLine) {
    return otherBasisPrice(this.productFor(line.productId), line.unitPrice);
  }

  /** A staffel or extra korting on the line: the display figure is then "vóór korting". */
  lineDiscounted(line: PricedLine): boolean {
    return (line.discountPct || line.tierPercent || line.manualPercent || 0) > 0;
  }

  quantityLabel(lines: readonly PricedLine[]): string {
    return salesQuantityLabel(lines.map((line) => this.productFor(line.productId)));
  }

  salesVariantTitle(productId: number, fallback: string): string {
    const product = this.productFor(productId);
    if (!product) return fallback;
    const parts = [product.colour, product.variantSize]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value));
    return parts.length ? parts.join(' · ') : fallback;
  }

  averageGroupUnitPrice(totalEur: number, pieces: number): number {
    return pieces > 0 ? totalEur / pieces : 0;
  }

  customerName(): string {
    return this.customer()?.company || 'Geen klant';
  }

  /**
   * The customer sheet over the document ("Klant bewerken", the sheet of Klanten), opened from the customer's name or
   * the Contact detail. It holds the customer as it was when it opened: a list read again behind it never resets it.
   */
  readonly customerSheet = signal<Customer | null>(null);

  /** True while the sheet waits for the server's customer record. */
  readonly openingCustomer = signal(false);

  /** The sheet saves the whole record, so it opens only from the server's list, never from an older copy. */
  async openCustomer(): Promise<void> {
    const customerId = this.view()?.order.customerId;
    if (customerId == null || this.openingCustomer()) return;
    this.openingCustomer.set(true);
    try {
      const customers = await this.lists.fresh('customers');
      if (this.view()?.order.customerId !== customerId) return;
      this.customers.set(customers);
      const customer = customers.find((item) => item.id === customerId);
      if (customer) this.customerSheet.set(customer);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Klant kon niet worden geladen'), 'err');
    } finally {
      this.openingCustomer.set(false);
    }
  }

  /** The sheet stored the customer: the cached list and the document are read again (the server prices it with the record). */
  customerSaved(): void {
    this.customerSheet.set(null);
    void this.sales.customers().then((customers) => this.customers.set(customers)).catch(() => undefined);
    const orderId = this.view()?.order.id;
    if (orderId == null) return;
    void this.sales.order(orderId).then((fresh) => {
      if (this.view()?.order.id === orderId) this.show(fresh, false);
    }).catch(() => undefined);
  }

  countryName(): string {
    return this.country()?.name || this.view()?.order.countryCode || 'Geen leverland';
  }

  /** "50% voorschot / 50% bij levering" reads as "50/50" on a phone tile. */
  paymentShort(): string {
    const label = this.paymentTerms();
    const parts = label.match(/\d+(?=\s*%)/g);
    return parts && parts.length > 1 ? parts.join('/') : label;
  }

  paymentTerms(): string {
    if (this.advanceAgreement()) return 'Volgens het opgeslagen betaalplan';
    /* Mirrors the backend: without agreed terms the house standard applies. */
    return displayedPaymentTerms(this.view()?.order, this.customer()?.paymentTerms || 'Vooruitbetaling');
  }

  palletCount(data: SalesOrderView): number {
    return shippedPallets(data.priced.totals);
  }

  /** The words of the order's carrier: pallet / pallets, or kar / karren on the Deense kar. */
  loadWords(data: SalesOrderView): CarrierWords {
    return carrierWords(data.order.palletProfile);
  }

  /** "pallet" or "pallets" ("kar" or "karren") for a count of the order's carriers. */
  loadNoun(data: SalesOrderView, count: number): string {
    return carrierNoun(count, this.loadWords(data));
  }

  isLooseCartons(data: SalesOrderView): boolean {
    return data.order.loadMode === 'LOOSE_CARTONS';
  }

  freightStrategyLabel(data: SalesOrderView): string {
    if (data.order.freight === 'TE_BEPALEN') return 'later bepalen';
    const strategy = data.order.freightPricingStrategy
      ?? (data.order.manualFreightEur != null || isKarOrder(data.order) ? 'FIXED' : 'COUNTRY_PALLET');
    if (strategy === 'PER_CBM') return 'per m³';
    if (strategy === 'FIXED') return 'vast bedrag';
    if (strategy === 'CARRIER') return 'staffel verzendorganisatie';
    if (strategy === 'PICKUP') return 'afhalen';
    return 'per pallet';
  }

  temporaryLine(line: PricedLine, data: SalesOrderView) {
    return data.order.goodsShippedAt || isCreditNote(data.order) ? null : this.stockGuide.line(line);
  }

  deliveryOpen(line: PricedLine, data: SalesOrderView): boolean {
    const temp = this.temporaryLine(line, data);
    if (temp) return temp.short > 0;
    if (salesLineUnavailable(line)) return false;
    return !line.deliveryWeek && (data.order.deliveryTerms === 'TE_BEPALEN'
      || !line.inventoryKnown || (line.shortfall ?? 0) > 0);
  }

  deliveryText(line: PricedLine, data: SalesOrderView): string {
    const temp = this.temporaryLine(line, data);
    if (temp) return temp.label;
    if (salesLineUnavailable(line)) return 'Tijdelijk niet beschikbaar';
    if (line.deliveryWeek) return new WeekNlPipe().transform(line.deliveryWeek, 'short');
    if (line.deliveryExplanation) return line.deliveryExplanation;
    if (data.order.deliveryTerms === 'TE_BEPALEN') return 'Nog te bepalen';
    if (!line.inventoryKnown) return 'Voorraad nog niet bevestigd';
    if ((line.shortfall ?? 0) > 0) return `${line.shortfall} ${this.lineUnit(line.productId).plural} tekort`;
    if (line.inStock) return 'Op voorraad';
    return 'Volgens afspraak';
  }

  /** Fact-cell version of deliveryText: always a couple of words. */
  deliveryShort(line: PricedLine, data: SalesOrderView): string {
    const temp = this.temporaryLine(line, data);
    if (temp) return temp.short ? temp.short + ' tekort' : temp.count + ' vrij';
    if (salesLineUnavailable(line)) return 'Niet beschikbaar';
    if (line.deliveryWeek) return new WeekNlPipe().transform(line.deliveryWeek, 'short');
    if ((line.shortfall ?? 0) > 0) return `${new NumPipe().transform(line.shortfall!)} tekort`;
    if (data.order.deliveryTerms === 'TE_BEPALEN') return 'Te bepalen';
    if (!line.inventoryKnown) return 'Onbevestigd';
    if (line.inStock) return 'Op voorraad';
    return 'Volgens afspraak';
  }

  deliveryState(data: SalesOrderView): string {
    if (isAdvanceInvoice(data)) return advancePlanningHint(data);
    switch (data.order.deliveryTerms) {
      case 'TE_BEPALEN': return 'Nog te bepalen';
      case 'AANGEVULD': return 'Aangevuld';
      default: return 'Volledig';
    }
  }

  freightLabel(data: SalesOrderView): string {
    if (this.karFreightOpen(data)) return 'nog in te vullen';
    return data.order.freight === 'TE_BEPALEN'
      ? 'Nog te bepalen'
      : new EurPipe().transform(data.priced.totals.freight, 2);
  }

  freightAmount(data: SalesOrderView): string {
    if (this.karFreightOpen(data)) return 'nog in te vullen';
    return data.order.freight === 'TE_BEPALEN'
      ? 'open post'
      : new EurPipe().transform(data.priced.totals.freight, 2);
  }

  /** A kar order on Vast bedrag without its amount, as the switch to the kar leaves it: "nog in te vullen", never "€ 0,00". */
  private karFreightOpen(data: SalesOrderView): boolean {
    return isKarOrder(data.order) && freightGap(data.order) !== null;
  }

  vatLabel(data: SalesOrderView): string {
    return data.priced.totals.vatLegalMention
      || `${new PctPipe().transform(data.priced.totals.vatRatePct, 0)} · ${isServiceTreatment(data.priced.totals.vatTreatment)
        ? vatTreatmentLabel(data.priced.totals.vatTreatment) : data.priced.totals.vatTreatment.toLowerCase()}`;
  }

  signedMoney(value: number): string {
    const formatted = new EurPipe().transform(Math.abs(value), 0);
    return `${value >= 0 ? '+' : '−'} ${formatted}`;
  }

  profitPill(line: PricedLine): string {
    const value = this.profitAmount(line);
    return `${value < 0 ? '−' : '+'} ${new EurPipe().transform(Math.abs(value), 2)}`;
  }

  profitDiscount(line: PricedLine): number {
    return this.profitMode() === 'UNIT' && line.quantity > 0
      ? line.discountAmount / line.quantity
      : line.discountAmount;
  }

  readonly openLine = signal<number | null>(null);
  readonly openProductGroups = signal<ReadonlySet<string>>(new Set());
  readonly deliveryInfo = signal<PricedLine | null>(null);

  /** The inkoop stepper, retold for a quote: three fixed stops, one outcome. */
  quoteJourney(status: QuoteStatus): {
    label: string; mark: string; state: 'done' | 'now' | 'todo';
    kind?: 'danger' | 'gold' | 'muted';
  }[] {
    const reached: Record<QuoteStatus, number> = { UITGEREIKT: 1,
      CONCEPT: 0, VERZONDEN: 1, BEKEKEN: 2,
      WIJZIGING_GEVRAAGD: 3, GEACCEPTEERD: 3, AFGEWEZEN: 3, VERLOPEN: 3, GEANNULEERD: 3, BETAALD: 3,
    };
    const outcome = status === 'AFGEWEZEN' ? { label: 'Afgewezen', mark: '✕', kind: 'danger' as const }
      : status === 'WIJZIGING_GEVRAAGD' ? { label: 'Wijziging', mark: '!', kind: 'gold' as const }
      : status === 'VERLOPEN' ? { label: 'Verlopen', mark: '–', kind: 'muted' as const }
      : status === 'GEANNULEERD' ? { label: 'Geannuleerd', mark: '–', kind: 'muted' as const }
      : { label: 'Geaccepteerd', mark: '✓', kind: undefined };
    const steps: { label: string; mark: string; kind?: 'danger' | 'gold' | 'muted' }[] = [
      { label: 'Concept', mark: '✓' }, { label: 'Verzonden', mark: '✓' },
      { label: 'Bekeken', mark: '✓' }, outcome,
    ];
    const now = reached[status];
    return steps.map((step, index) => ({
      label: step.label,
      mark: index < now ? '✓' : index === now ? step.mark : `${index + 1}`,
      state: index < now ? 'done' as const : index === now ? 'now' as const : 'todo' as const,
      kind: index === now ? step.kind : undefined,
    }));
  }
  linePanelId(productId: number): string { return `sales-line-breakdown-${productId}`; }
  productGroupPanelId(key: string): string {
    return `sales-product-group-${key.replace(/[^a-z0-9_-]/gi, '-')}`;
  }
  productGroupOpen(key: string): boolean { return this.openProductGroups().has(key); }
  toggleProductGroup(key: string): void {
    this.openProductGroups.update((openGroups) => nextProductGroupDisclosure(openGroups, key));
  }
  toggleLine(productId: number): void {
    this.openLine.update((current) => (current === productId ? null : productId));
  }

  /** Profit per unit is the difference of the two prices as shown, so 'Verkoop − Kostprijs = Winst' adds up; a report-backed document keeps its breakdown figure. */
  profitAmount(line: PricedLine): number {
    const reportBacked = isReportBacked(this.view());
    const margin = reportBacked ? reportLineMargin(this.reportBreakdown(), line.productId, line.marginEur) : line.marginEur;
    if (this.profitMode() !== 'UNIT' || !(line.quantity > 0)) return margin;
    return reportBacked ? margin / line.quantity : shownDifference(this.profitNet(line), this.profitCost(line));
  }

  profitNet(line: PricedLine): number {
    return this.profitMode() === 'UNIT' && line.quantity > 0
      ? line.netUnitPrice
      : line.net;
  }

  profitCost(line: PricedLine): number {
    if (isReportBacked(this.view())) {
      const unit = this.lineCostPerUnit(line);
      return this.profitMode() === 'UNIT' && line.quantity > 0 ? unit : Math.round(unit * line.quantity * 100) / 100;
    }
    return this.profitMode() === 'UNIT' && line.quantity > 0
      ? line.landedUnitCost
      : line.costTotal;
  }

  /* ---- a document from Veilingverkopen: the meldingen's figures and the margin popup ---- */
  /** The way from bruto to this document per product; null when the server has none. */
  readonly reportBreakdown = reportBreakdownOf(() => this.view());
  /** Where the document's Veilingverkopen links go: its meldingen, never the page's own first filter. */
  readonly reportMeldingLink = computed(() => reportMeldingQuery(this.reportBreakdown()));
  readonly reportCost = signal<ReportCostRequest | null>(null);
  readonly reportNetFigure = computed(() => reportProceeds(this.reportBreakdown(), this.view()?.settlement?.lines));
  readonly reportMeldingenLine = computed(() => {
    const meldingen = this.reportBreakdown()?.meldingen ?? [];
    if (!meldingen.length) return 'uit veilingverkopen';
    const channels = new Set(meldingen.map((melding) => melding.channel));
    const kind = channels.size > 1 ? 'veiling en direct' : channels.has('DIRECT') ? 'direct' : 'veiling';
    return `${meldingen.length} ${meldingen.length === 1 ? 'melding' : 'meldingen'} · ${kind}`;
  });
  lineCostPerUnit(line: PricedLine): number {
    return reportLineCost(this.reportBreakdown(), line.productId, line.quantity, line.landedUnitCost);
  }
  openReportCost(line: PricedLine): void {
    const data = this.view();
    if (!data) return;
    const unit = this.lineUnit(line.productId);
    this.reportCost.set({
      title: line.description, mode: this.profitMode() === 'UNIT' ? 'unit' : 'line', productId: line.productId, quantity: line.quantity,
      unit: { singular: unit.singular, plural: unit.plural, piecesPerDisplay: unit.isDisplay ? unit.piecesPerDisplay : null, pieceOne: unit.piece.one },
      line: { net: line.net, landedUnitCost: line.landedUnitCost, marginEur: reportLineMargin(this.reportBreakdown(), line.productId, line.marginEur) },
      settlementLine: data.settlement?.lines?.find((item) => item.productId === line.productId) ?? null,
      sharePct: data.order.partnerSharePct ?? null,
      partner: partnerShortName(this.customerName()),
    });
  }

  label = (status: QuoteStatus) => STATUS_LABEL[status];
  statusOf = statusOf;
  cls = statusClass;
  readonly customerHasQuote = customerHasQuote;
  readonly websiteRequest = isWebsiteQuoteRequest;
  /** A website request: whether the customer already saw prices on the website, as the intake stored it. */
  readonly websitePricesSeen = websitePricesSeen;

  /**
   * A quotation goes straight to its settings. An invoice first shows the
   * export menu: once goods leave, the packing slip is as likely a pick as
   * the invoice itself, and nobody should land in document settings by default.
   */
  downloadPdf(): void {
    this.openPdfSheet(this.isInvoice() ? null : 'DOCUMENT');
  }

  openPdfSheet(choice: SalesPdfChoice | null): void {
    if (!this.view()) return;
    this.pdfInitialChoice.set(choice);
    this.pdfSheet.set(true);
  }

  closePdfSheet(): void {
    this.pdfSheet.set(false);
    this.pdfInitialChoice.set(null);
  }

  /** The customer link to the share sheet (url and title only), where the browser can. */
  readonly linkShare = linkShareSupported();

  shareCustomerLink(): void {
    const link = this.portalLink();
    const data = this.view();
    if (!link?.available || !link.url || !data) return;
    void shareLink(link.url, salesNumber(data.order));
  }

  async copyCustomerLink(): Promise<void> {
    const link = this.portalLink();
    if (!link?.available || !link.url || this.copyingLink()) return;
    this.copyingLink.set(true);
    try {
      await navigator.clipboard.writeText(link.url);
      this.ui.toast('Klantlink gekopieerd');
    } catch {
      this.ui.toast('Klantlink kon niet worden gekopieerd', 'err');
    } finally {
      this.copyingLink.set(false);
    }
  }
}
