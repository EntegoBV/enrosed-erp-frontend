import { PDF_TYPE, shareSupported } from '../../core/api/share';
import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import type { Payee, PurchaseDocument, PurchaseInvoice, PurchaseInvoiceFile, PurchasePayment } from '../../core/api/models';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { keyContext } from '../../shared/key-context';
import { MenuTrigger } from '../../shared/menu-trigger';
import { CurPipe, DateNlPipe, EurPipe } from '../../shared/pipes';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import {
  PAYEE_ICON, PAYEE_LABEL, PAYEE_SHORT, PAYEE_TONE, SUPPLIER_GOODS, differenceLines, differenceWord, ledgerDifferenceNote, payeeDifferenceText, payeeRowAction,
  sortLedgerRows, type Due,
  type LedgerCredit, type LedgerRow, type LedgerTodo, type PayeeLedger, type LedgerTerm, type PaymentLedger, type PurchasePaymentAction,
  type PurchaseSettleRequest, type SupplierCreditAction,
} from './purchase-payment-ledger';
import {
  creditMenuItems, formatEur, signedEur, invoiceMenuItems, payeeMenuItems, payeeRowMenuItems, paymentMenuItems, settleWith, termHasMenu, termMenuItems,
  termPayment, todoCopy,
} from './purchase-payment-menus';
import { invoiceCoverage, invoiceFileText, invoiceLine, invoiceTermsLine, payeeInvoiceComparison } from './purchase-invoices';
import { PurchaseNacalcSummaryCard } from './purchase-nacalc-summary';
import type { PurchaseNacalcSummary } from './purchase-payment-result-metrics';
import { paymentOriginLabel } from './purchase-payment-origin';
import { transactionPartText, type OrderTransaction, type TransactionElsewhere } from './purchase-bank-transactions';
import { bankTextOf } from '../finance/bank-text';
import { containerName } from './container-name';

type LedgerFilter = 'ALL' | Payee | 'NO_PROOF';
type MenuState =
  | { kind: 'payees'; point: MenuPoint }
  | { kind: 'more'; point: MenuPoint }
  | { kind: 'term'; point: MenuPoint; term: LedgerTerm }
  | { kind: 'payee'; point: MenuPoint; payee: PayeeLedger }
  | { kind: 'payment'; point: MenuPoint; row: LedgerRow }
  | { kind: 'credit'; point: MenuPoint; credit: LedgerCredit }
  | { kind: 'proofs'; point: MenuPoint; row: LedgerRow }
  | { kind: 'invoice'; point: MenuPoint; payee: PayeeLedger; invoice: PurchaseInvoice }
  | { kind: 'invoice-file'; point: MenuPoint; payee: PayeeLedger; file: PurchaseInvoiceFile }
  | { kind: 'transaction'; point: MenuPoint; transaction: OrderTransaction };

/** What the invoice rows ask of the host: add one, correct one, or fill in the data of an invoice file. */
export interface InvoiceRequest { payee: Payee; invoice?: PurchaseInvoice; file?: PurchaseInvoiceFile }

/**
 * Betalingen on the desk: money out of the container as a workbench. The
 * equation strip answers "what do I still pay and what is due now", the
 * payee table shows every agreement closing to the cent with its invoices,
 * the ledger lists every payment with its betaalbewijs (the bank transaction;
 * a payment paid in parts with one sub-row per transfer), and the side cards
 * say what to do and how the payees add up to the landed total. Files and bank
 * transactions are added in 'Aanpassen'. Styles: styles/purchase-payments.scss.
 */
@Component({
  selector: 'app-purchase-payment-workbench',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, ContextMenu, Icon, MenuTrigger, Skeleton, PurchaseNacalcSummaryCard, EurPipe, CurPipe, DateNlPipe],
  host: { '(keydown)': 'onKey($event)' },
  template: `
    <div class="pw">
      <div class="wk-toolbar wk-toolbar--sticky pw-bar">
        <div class="wk-toolbar__lead">
          <div class="pw-bar__copy">
            <h2 class="wk-toolbar__title" id="purchase-payments-title">{{ state() === 'loading' ? 'Betalingen laden…' : state() === 'error' ? 'Betalingen niet actueel' : 'Betalingen' }}</h2>
            <p class="pw-bar__sub">Per ontvanger: wat is afgesproken, wat is betaald en wat nog open staat.</p>
          </div>
        </div>
        <div class="wk-toolbar__tools">
          <div class="wk-split">
            <button class="wk-btn wk-btn--primary" type="button" [disabled]="!actionable()" (click)="addMain()"><app-icon name="plus" [size]="16" />Betaling</button>
            <button class="wk-btn wk-btn--primary" type="button" aria-label="Betaling aan…" [disabled]="!actionable()" (click)="openMenu('payees', $event)"><app-icon name="chevron-down" [size]="14" /></button>
          </div>
          <button class="wk-btn" type="button" [disabled]="!actionable()" (click)="linkBank.emit()"><app-icon name="bank" [size]="15" />Transactie koppelen</button>
          <button class="wk-btn" type="button" [disabled]="!actionable() || !settleTarget()" [title]="settleHint()" (click)="settleMain()">Afrekenen…</button>
          @if (settleHintVisible()) { <span class="pw-bar__hint">{{ settleHint() }}</span> }
          <button class="wk-btn" type="button" [disabled]="busy()" (click)="planChange.emit()">Betaalplan…</button>
          <button class="wk-btn wk-btn--icon" type="button" aria-label="Meer acties" (click)="openMenu('more', $event)"><app-icon name="more" [size]="18" /></button>
        </div>
      </div>
      @if (notice(); as text) {
        <div class="wk-banner wk-banner--inset pw-note pw-notice" role="status">
          <app-icon name="bank" [size]="16" />
          <span class="wk-banner__text">{{ text }}</span>
          <span class="wk-banner__actions"><button class="wk-btn wk-btn--sm wk-btn--icon" type="button" aria-label="Melding sluiten" (click)="dismissNotice.emit()"><app-icon name="close" [size]="14" /></button></span>
        </div>
      }
      @if (dirty()) {
        <div class="wk-banner wk-banner--warn wk-banner--inset pw-note" role="status">
          <app-icon name="alert" [size]="16" />
          <span class="wk-banner__text">Niet-opgeslagen wijzigingen aan de order. Die worden eerst opgeslagen voordat je een betaling noteert of afrekent.</span>
          <span class="wk-banner__actions"><button class="wk-btn wk-btn--sm" type="button" [disabled]="saving()" (click)="save.emit()">{{ saving() ? 'Opslaan…' : 'Opslaan' }}</button></span>
        </div>
      }
      @switch (state()) {
        @case ('loading') {
          <div class="pw-content"><app-skeleton kind="stats" [rows]="4" /><app-skeleton kind="list" [rows]="4" />
            <p class="pw-muted pw-late">Blijft dit laden? <button class="wk-link" type="button" (click)="refresh.emit()">Opnieuw laden</button></p></div>
        }
        @case ('error') {
          <div class="wk-banner wk-banner--danger wk-banner--inset pw-note" role="alert">
            <app-icon name="alert" [size]="16" />
            <span class="wk-banner__text">{{ error() || 'Het betalingsoverzicht kon niet worden geladen.' }}</span>
            <span class="wk-banner__actions"><button class="wk-btn wk-btn--sm" type="button" (click)="refresh.emit()">Opnieuw laden</button></span>
          </div>
        }
        @default {
          @if (ledger(); as book) {
            @let sum = book.summary;
            <div class="wk-strip pw-strip" aria-label="Afspraak, betaald en open" [class.is-loading]="state() === 'refreshing'">
              <div class="wk-strip__item pw-cell"><span class="wk-strip__label">Afspraak</span><span class="wk-strip__value">{{ sum.agreedEur | eur }}</span><small class="pw-strip__sub">leverancier, transport en inspectie</small></div>
              <span class="wk-strip__op pw-op" aria-hidden="true">−</span>
              <div class="wk-strip__item pw-cell"><span class="wk-strip__label">Betaald</span><span class="wk-strip__value">{{ sum.paidOnAgreementEur | eur }}</span><small class="pw-strip__sub">volgens afspraak</small></div>
              @if (sum.differenceEur !== 0) {
                <span class="wk-strip__op pw-op pw-strip__wide" aria-hidden="true">±</span>
                <div class="wk-strip__item pw-strip__wide"><span class="wk-strip__label">Verschil</span>
                  <span class="wk-strip__value">{{ abs(sum.differenceEur) | eur }} {{ sum.differenceEur < 0 ? 'minder' : 'meer' }}</span>
                  <small class="pw-strip__sub">{{ differenceNote(sum) }}</small></div>
              }
              <span class="wk-strip__op pw-op" aria-hidden="true">=</span>
              <div class="wk-strip__item pw-cell"><span class="wk-strip__label">Open</span><span class="wk-strip__value">{{ sum.openEur | eur }}</span><small class="pw-strip__sub">@if (sum.laterEur > 0) { waarvan later {{ sum.laterEur | eur }} } @else if (sum.openEur > 0) { volledig nu te betalen } @else { niets meer open }</small></div>
              @if (sum.additionalEur > 0) {
                <span class="wk-strip__sep pw-strip__wide" aria-hidden="true"></span>
                <div class="wk-strip__item pw-strip__wide"><span class="wk-strip__label">Bijkomende kosten</span><span class="wk-strip__value">{{ sum.additionalEur | eur }}</span><small class="pw-strip__sub">zonder afspraak</small></div>
              }
              <div class="wk-strip__item pw-cell pw-now" [class.is-due]="sum.dueNowEur > 0">
                @if (sum.headline.kind === 'concept') {
                  <span class="wk-strip__label">Status</span><span class="wk-strip__value">Nog niet besteld</span>
                  @if (planLabel()) { <small class="pw-strip__sub">{{ planLabel() }}</small> }
                } @else if (sum.dueNowEur > 0) {
                  <span class="wk-strip__label">Nu te betalen</span><span class="wk-strip__value">{{ sum.dueNowEur | eur }}</span>
                  @if (sum.next; as next) {
                    <small class="pw-strip__sub">Volgende: {{ next.label }}@if (next.due) { · {{ label(next.payee) }} }</small>
                    <button class="wk-btn wk-btn--sm wk-btn--primary" type="button" [disabled]="!actionable()"
                            (click)="add.emit({ payee: next.payee, amount: next.amountEur, label: next.label, due: next.due })">Noteer</button>
                  }
                } @else if (sum.openEur > 0) {
                  <span class="wk-strip__label">Nu te betalen</span><span class="wk-strip__value">Niets</span>
                  @if (sum.next; as next) { <small class="pw-strip__sub">Volgende: {{ next.label }} · {{ next.when }}</small> }
                } @else if (sum.paymentCount || sum.paidTotalEur > 0) {
                  <span class="wk-strip__label">Status</span><span class="wk-strip__value">Alles betaald</span><small class="pw-strip__sub">{{ sum.paidTotalEur | eur }} betaald</small>
                } @else {
                  <span class="wk-strip__label">Status</span><span class="wk-strip__value">Nog geen bedragen</span>
                }
              </div>
            </div>
            <div class="pw-content" [class.is-loading]="state() === 'refreshing'" [attr.inert]="state() === 'refreshing' ? '' : null" [attr.aria-busy]="state() === 'refreshing'">
              <div class="pw-main">
                <div class="pw-summary">
                  <p class="pw-formula">Afspraak {{ sum.agreedEur | eur }} − betaald {{ sum.paidOnAgreementEur | eur }}@for (line of differenceLines(sum); track line.label) { {{ line.op }} {{ line.eur | eur }} {{ line.op === '−' ? 'minder' : 'meer' }} betaald} = open {{ sum.openEur | eur }}@if (sum.additionalEur > 0) { · bijkomende kosten {{ sum.additionalEur | eur }} }</p>
                  @if (sum.agreedEur > 0) {
                    <div class="pw-meter">
                      <div class="wk-meter" role="img" [attr.aria-label]="'Betaald ' + pct(sum.meter.paidPct) + '%, nu te betalen ' + pct(sum.meter.duePct) + '%, later ' + pct(sum.meter.laterPct) + '%'">
                        <i class="tone-ok" [style.width.%]="sum.meter.paidPct"></i><i class="tone-warn" [style.width.%]="sum.meter.duePct"></i><i class="is-rest" [style.width.%]="sum.meter.laterPct"></i>
                      </div>
                      @if (sum.meter.agreedPct !== null) { <span class="pw-meter__mark" [style.left.%]="sum.meter.agreedPct" title="Einde van de afspraak"></span> }
                    </div>
                  }
                  @if (sum.additionalEur > 0 || sum.missingProofCount || !sum.known) {
                    <p class="pw-foot">@if (sum.additionalEur > 0) { Totaal betaald {{ sum.paidTotalEur | eur }} incl. {{ sum.additionalEur | eur }} bijkomende kosten }@if (sum.missingProofCount) { @if (sum.additionalEur > 0) { · }<button class="wk-link" type="button" (click)="setFilter('NO_PROOF')">{{ sum.missingProofCount }} zonder betaalbewijs ›</button> }@if (!sum.known) { @if (sum.additionalEur > 0 || sum.missingProofCount) { · }Voorlopige cijfers }</p>
                  }
                  @if (!sum.balanced) { <p class="pw-foot wk-amount--warn" role="status">Bedragen sluiten niet: een betaling mist de eurowaarde. Controleer de betalingen.</p> }
                </div>

                <section class="pw-section" aria-labelledby="pw-payees-title">
                  <h3 class="pw-section__title" id="pw-payees-title">Per ontvanger</h3>
                  <div class="wk-table pw-payees" [class.pw-payees--diff]="showDifference()" role="treegrid" aria-labelledby="pw-payees-title">
                    <div class="wk-thead" role="row">
                      <span class="wk-th" role="columnheader"><span class="sr-only">Openklappen</span></span>
                      <span class="wk-th" role="columnheader">Ontvanger</span>
                      <span class="wk-th wk-th--num" role="columnheader">Afspraak</span>
                      <span class="wk-th wk-th--num" role="columnheader">Betaald</span>
                      @if (showDifference()) { <span class="wk-th wk-th--num" role="columnheader" data-pw-hide="narrow">Verschil</span> }
                      <span class="wk-th wk-th--num" role="columnheader">Open</span>
                      <span class="wk-th wk-th--num" role="columnheader" data-pw-hide="mid">Nu te betalen</span>
                      <span class="wk-th" role="columnheader" data-pw-hide="tiny">Status</span>
                      <span class="wk-th" role="columnheader"><span class="sr-only">Acties</span></span>
                    </div>
                    @for (item of agreements(); track item.payee) {
                      <div class="wk-tr wk-tr--link pw-payee-row" role="row" tabindex="0" aria-level="1" [attr.aria-selected]="selectedPayee() === item.payee" [attr.data-payee]="item.payee"
                           [attr.aria-expanded]="expandable(item) ? isExpanded(item.payee) : null"
                           appMenuTrigger (menuTrigger)="menu.set({ kind: 'payee', point: $event, payee: item })"
                           (click)="rowClick($event, item.payee)" (dblclick)="toggle(item.payee)"
                           (keydown)="onPayeeKey($event, item.payee)">
                        <span class="wk-td" role="gridcell">
                          @if (expandable(item)) {
                            <button class="pw-chev" type="button" [attr.aria-expanded]="isExpanded(item.payee)" [attr.aria-label]="(isExpanded(item.payee) ? 'Dichtklappen: ' : 'Openklappen: ') + item.label"
                                    (click)="$event.stopPropagation(); toggle(item.payee)"><app-icon name="chevron-right" [size]="14" /></button>
                          }
                        </span>
                        <span class="wk-td" role="gridcell"><span class="pw-payee"><span class="pw-tile" [class]="item.tone"><app-icon [name]="item.icon" [size]="14" /></span>
                          <span class="pw-payee__copy"><b>{{ item.label }}</b><span class="wk-td__sub pw-basis" [title]="item.basis">{{ basis(item) }}</span>
                            @if (basisVia(item)) { <span class="wk-td__sub pw-basis-via">via leverancier</span> }
                            @if (item.dueNowEur > 0) { <span class="wk-td__sub pw-when-mid">{{ item.dueNowEur | eur }} nu</span> }
                            <span class="pw-when-tiny"><span class="wk-pill" [class]="pill(item.status.tone)">{{ item.status.label }}</span></span></span></span></span>
                        <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ item.agreedEur | eur }}</span>
                        <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ item.paidEur | eur }}</span>
                        @if (showDifference()) {
                          <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="narrow">@if (item.differenceEur) { {{ abs(item.differenceEur) | eur }}<span class="wk-td__sub pw-diff-word">{{ differenceWord(item) }}</span> }</span>
                        }
                        <span class="wk-td wk-td--num wk-amount wk-amount--strong" role="gridcell">{{ item.openEur | eur }}
                          @if (showDifference() && item.differenceEur) { <span class="wk-td__sub pw-open-sub pw-when-narrow">{{ differenceText(item) }}</span> }</span>
                        <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="mid" [class.wk-amount--warn]="item.dueNowEur > 0">@if (item.dueNowEur > 0) { {{ item.dueNowEur | eur }} }</span>
                        <span class="wk-td wk-td--wrap" role="gridcell" data-pw-hide="tiny">
                          <span class="wk-pill" [class]="pill(item.status.tone)">{{ item.status.label }}</span>
                          @if (item.smallDifference) {
                            <button class="wk-link pw-status-link" type="button" [disabled]="!actionable()" (click)="$event.stopPropagation(); settle.emit(item.settleDefault)">Verschil van {{ item.openEur | eur }} afrekenen</button>
                          } @else if (item.canUndoSettle) {
                            <button class="wk-link pw-status-link" type="button" [disabled]="!actionable()" (click)="$event.stopPropagation(); undoSettle.emit({ payee: item.payee })">Afrekening ongedaan maken</button>
                          } @else if (nextSub(item); as sub) {
                            <span class="wk-td__sub pw-status-sub">{{ sub }}</span>
                          }
                        </span>
                        <span class="wk-td wk-td--actions" role="gridcell">
                          @switch (rowAction(item)) {
                            @case ('add') { <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); addFor(item)">Noteer</button> }
                            @case ('settle') { <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); settle.emit(item.settleDefault)">Afrekenen…</button> }
                          }
                          <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor ' + item.label" (click)="$event.stopPropagation(); openMenu('payee', $event, item)"><app-icon name="more" [size]="16" /></button>
                        </span>
                      </div>
                      @if (isExpanded(item.payee)) {
                        <ng-container *ngTemplateOutlet="invoiceRows; context: { $implicit: item }" />
                        @if (item.payee === 'SUPPLIER') {
                          @for (term of item.terms; track term.due) {
                            <div class="wk-tr wk-tr--sub" role="row" aria-level="2">
                              <span class="wk-td" role="gridcell"></span>
                              <span class="wk-td" role="gridcell"><span class="pw-sub">{{ term.label }}@if (termSub(term); as sub) { <span class="wk-td__sub">{{ sub }}</span> }</span></span>
                              <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ term.fullEur | eur }}</span>
                              <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ term.paidEur | eur }}</span>
                              @if (showDifference()) {
                                <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="narrow">@if (term.differenceEur) { {{ abs(term.differenceEur) | eur }}<span class="wk-td__sub pw-diff-word">{{ differenceWord(term) }}</span> }</span>
                              }
                              <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ term.openEur | eur }}</span>
                              <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="mid">@if (term.state === 'due' && !term.settled && term.openEur > 0) { {{ term.openEur | eur }} }</span>
                              <span class="wk-td wk-td--wrap" role="gridcell" data-pw-hide="tiny"><span class="wk-pill" [class]="pill(term.status.tone)">{{ term.statusSplit?.pill ?? term.status.label }}</span>
                                @if (term.statusSplit; as split) { <span class="wk-td__sub pw-status-sub">{{ split.rest }}</span> }
                                @if (term.statusNote) { <span class="wk-td__sub pw-status-sub">{{ term.statusNote }}</span> }</span>
                              <span class="wk-td wk-td--actions" role="gridcell">
                                @if (term.openEur > 0 && !term.settled) {
                                  <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="add.emit({ payee: 'SUPPLIER', amount: term.openEur, label: term.label, due: term.due })">Noteer</button>
                                } @else if (term.canSettle) {
                                  <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="settle.emit({ payee: 'SUPPLIER', scope: 'TERM', due: term.due })">Afrekenen…</button>
                                }
                                @if (termHasMenu(term)) {
                                  <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor ' + term.label" (click)="openTermMenu(term, $event)"><app-icon name="more" [size]="16" /></button>
                                }
                              </span>
                            </div>
                          } @empty {
                            <div class="wk-tr wk-tr--sub pw-note-row" role="row" aria-level="2"><span class="wk-td wk-td--wrap" role="gridcell">Geen betaalplan ingesteld
                              <button class="wk-btn wk-btn--sm" type="button" [disabled]="busy()" (click)="planChange.emit()">Betaalplan…</button></span></div>
                          }
                        } @else {
                          <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--caption" role="row" aria-level="2">
                            <span class="wk-td" role="gridcell" [class.wk-amount--warn]="!item.compositionConsistent">{{ item.compositionConsistent ? 'Opbouw uit Kosten' : 'Opbouw uit Kosten · wijkt af van de afspraak' }}</span>
                          </div>
                          @for (line of item.composition; track line.label) {
                            <div class="wk-tr wk-tr--sub pw-comp-row" role="row" aria-level="2">
                              <span class="wk-td pw-comp__label" role="gridcell">{{ line.label }}@if (line.hint) { <span class="wk-td__sub">{{ line.hint }}</span> }</span>
                              <span class="wk-td wk-td--num wk-amount pw-comp__amount" role="gridcell">{{ line.amountEur | eur }}</span>
                            </div>
                          }
                          @if (item.paymentCount) {
                            <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--link" role="row" aria-level="2">
                              <span class="wk-td" role="gridcell">{{ item.paymentCount }} {{ item.paymentCount === 1 ? 'betaling' : 'betalingen' }} · {{ item.paidEur | eur }} betaald
                                <button class="wk-link" type="button" (click)="$event.stopPropagation(); setFilter(item.payee); scrollToLedger()">Toon betalingen ›</button></span>
                            </div>
                          }
                        }
                      }
                      @if (item.credits.length) {
                        <!-- Tegoed leverancier: money the supplier owes back; it lowers the eindkost, never Betaald or Open. -->
                        <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--caption" role="row" aria-level="2">
                          <span class="wk-td" role="gridcell">Tegoed leverancier · {{ item.creditEur | eur }}@if (item.creditOpenEur > 0) { · {{ item.creditOpenEur | eur }} nog te ontvangen }</span>
                        </div>
                        @for (credit of item.credits; track credit.id) {
                          <div class="wk-tr wk-tr--sub pw-credit-row" role="row" aria-level="2"
                               appMenuTrigger (menuTrigger)="menu.set({ kind: 'credit', point: $event, credit })">
                            <span class="wk-td pw-credit__label" role="gridcell">
                              <span class="pw-credit__what">{{ credit.reasonLabel }} · {{ credit.notedOn | dateNl }}@if (credit.note) { <span class="wk-td__sub">{{ credit.note }}</span> }</span>
                              <span class="wk-pill" [class]="pill(credit.tone)">{{ credit.statusLabel }}</span>
                            </span>
                            <span class="wk-td wk-td--num wk-amount pw-credit__amount" role="gridcell">− {{ credit.amountEur | eur }}@if (credit.foreign) { <span class="wk-td__sub">{{ credit.amount | cur: credit.currency }}</span> }</span>
                            <span class="wk-td wk-td--actions pw-credit__actions" role="gridcell">
                              @if (creditItems(credit).length) {
                                <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor tegoed ' + credit.reasonLabel" (click)="$event.stopPropagation(); openCreditMenu(credit, $event)"><app-icon name="more" [size]="16" /></button>
                              }
                            </span>
                          </div>
                        }
                      }
                    }
                    <ng-template #invoiceRows let-item>
                      <!-- The payee's invoices: number, date and amount against the Afspraak; the supplier's terms point to its primary one. -->
                      @for (invoice of item.invoices; track invoice.id; let first = $first) {
                        @let cover = coverage(item, invoice);
                        <div class="wk-tr wk-tr--sub pw-invoice-row" role="row" aria-level="2">
                          <span class="wk-td pw-invoice__label" role="gridcell"><span class="pw-invoice__text">{{ invoiceText(item, invoice, first) }}</span>
                            <!-- What the invoice covers sits on the invoice itself: the payments (all, or how many) and the supplier's terms. -->
                            <span class="wk-td__sub pw-invoice__cover">{{ cover.text }}@if (first && item.payee === 'SUPPLIER' && termsLine(item)) { · {{ termsLine(item) }} }</span>
                            @if (invoice.notes) { <span class="wk-td__sub">{{ invoice.notes }}</span> }</span>
                          <span class="wk-td wk-td--actions pw-invoice__actions" role="gridcell">
                            @if (roundOnServer() && !cover.all) { <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); assignInvoice.emit(invoice)">Toewijzen aan alle betalingen</button> }
                            @if (invoice.documentId != null) { <button class="wk-link pw-invoice__file" type="button" data-pw-hide="narrow" (click)="invoiceFile.emit({ documentId: invoice.documentId, name: invoice.documentName })">Bestand openen</button> }
                            <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor factuur ' + invoice.number" (click)="$event.stopPropagation(); openInvoiceMenu(item, invoice, $event)"><app-icon name="more" [size]="16" /></button>
                          </span>
                        </div>
                      } @empty {
                        <!-- An invoice file (a PI too) is there: its line with 'Gegevens invullen' says enough. -->
                        @if (item.payee === 'SUPPLIER' && roundOnServer() && !item.invoiceFiles.length) {
                          <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--caption" role="row" aria-level="2">
                            <span class="wk-td" role="gridcell">Nog geen factuur <button class="wk-link" type="button" [disabled]="!actionable()" (click)="$event.stopPropagation(); invoice.emit({ payee: item.payee })">Factuur toevoegen…</button></span>
                          </div>
                        }
                      }
                      @if (item.viaSupplier) {
                        <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--caption" role="row" aria-level="2">
                          <span class="wk-td" role="gridcell">{{ item.viaSupplierPaid ? 'Inspectie via leverancier · zelfde transactie als de goederen' : 'Inspectie via leverancier · nog niet betaald' }}
                            @if (!item.invoices.length) { <span class="wk-td__sub">{{ item.supplierInvoice ? 'Factuur via leverancier · ' + item.supplierInvoice.number : 'Factuur van de leverancier nog niet ingevoerd' }}</span> }</span>
                        </div>
                      }
                      @if (item.invoiceFiles.length > 3 && !filesOpen().has(item.payee)) {
                        <div class="wk-tr wk-tr--sub pw-comp-row pw-comp-row--link" role="row" aria-level="2">
                          <span class="wk-td" role="gridcell"><button class="wk-link" type="button" (click)="$event.stopPropagation(); openFiles(item.payee)">{{ item.invoiceFiles.length }} factuurbestanden zonder gegevens ›</button></span>
                        </div>
                      } @else {
                        @for (file of item.invoiceFiles; track file.documentId) {
                          <div class="wk-tr wk-tr--sub pw-invoice-row pw-invoice-row--file" role="row" aria-level="2">
                            <span class="wk-td pw-invoice__label" role="gridcell"><span class="pw-invoice__text">{{ fileText(file) }}</span></span>
                            <span class="wk-td wk-td--actions pw-invoice__actions" role="gridcell">
                              <button class="wk-link pw-invoice__file" type="button" data-pw-hide="narrow" (click)="invoiceFile.emit({ documentId: file.documentId, name: file.originalFilename })">Bestand openen</button>
                              <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); invoice.emit({ payee: item.payee, file })">Gegevens invullen</button>
                              <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor ' + file.originalFilename" (click)="$event.stopPropagation(); openInvoiceFileMenu(item, file, $event)"><app-icon name="more" [size]="16" /></button>
                            </span>
                          </div>
                        }
                      }
                    </ng-template>
                    <div class="wk-tr wk-tr--total" role="row">
                      <span class="wk-td" role="gridcell"></span>
                      <span class="wk-td" role="gridcell">Totaal@if (sum.dueNowEur > 0) { <span class="wk-td__sub pw-when-mid">{{ sum.dueNowEur | eur }} nu</span> }</span>
                      <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ sum.agreedEur | eur }}</span>
                      <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ sum.paidOnAgreementEur | eur }}</span>
                      @if (showDifference()) {
                        <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="narrow">@if (sum.differenceEur) { {{ abs(sum.differenceEur) | eur }}<span class="wk-td__sub pw-diff-word">{{ differenceWord(sum) }}</span> }</span>
                      }
                      <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ sum.openEur | eur }}</span>
                      <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="mid">@if (sum.dueNowEur > 0) { {{ sum.dueNowEur | eur }} }</span>
                    </div>
                    @if (additional(); as other) {
                      <div class="wk-tr wk-tr--muted pw-divider pw-payee-row" role="row" aria-level="1" [attr.aria-selected]="selectedPayee() === 'OTHER'" tabindex="0" data-payee="OTHER"
                           appMenuTrigger (menuTrigger)="menu.set({ kind: 'payee', point: $event, payee: other })" (click)="rowClick($event, 'OTHER')"
                           (keydown)="onPayeeKey($event, 'OTHER')">
                        <span class="wk-td" role="gridcell"></span>
                        <span class="wk-td" role="gridcell"><span class="pw-payee"><span class="pw-tile" [class]="other.tone"><app-icon [name]="other.icon" [size]="14" /></span>
                          <span class="pw-payee__copy"><b>{{ other.label }}</b><span class="wk-td__sub pw-basis">{{ other.basis }}</span></span></span></span>
                        <span class="wk-td wk-td--num" role="gridcell"></span>
                        <span class="wk-td wk-td--num wk-amount" role="gridcell">{{ other.paidEur | eur }}</span>
                        @if (showDifference()) { <span class="wk-td wk-td--num" role="gridcell" data-pw-hide="narrow"></span> }
                        <span class="wk-td wk-td--num" role="gridcell"></span>
                        <span class="wk-td wk-td--num" role="gridcell" data-pw-hide="mid"></span>
                        <span class="wk-td" role="gridcell" data-pw-hide="tiny"><span class="wk-pill" [class]="pill(other.status.tone)">{{ other.status.label }}</span></span>
                        <span class="wk-td wk-td--actions" role="gridcell">
                          <button class="wk-btn wk-btn--sm" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); add.emit({ payee: 'OTHER' })">Noteer</button>
                          <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor ' + other.label" (click)="$event.stopPropagation(); openMenu('payee', $event, other)"><app-icon name="more" [size]="16" /></button>
                        </span>
                      </div>
                    }
                  </div>
                </section>

                <!-- Op de bank (2026-11-04): each bank transaction that paid this container and who got what of it ("splitsen naar transport en leverancier"). -->
                <section class="pw-section" aria-labelledby="pw-bank-title">
                  <div class="pw-section__head">
                    <h3 class="pw-section__title" id="pw-bank-title">Op de bank@if (transactions().length) { · {{ transactions().length }} }</h3>
                  </div>
                  @if (!transactions().length) {
                    <p class="pw-muted pw-bank-empty">Nog geen banktransactie bij deze container. <button class="wk-link" type="button" [disabled]="!actionable()" (click)="linkBank.emit()">Transactie koppelen</button></p>
                  } @else {
                    <div class="wk-table pw-banktx" role="grid" aria-labelledby="pw-bank-title">
                      <div class="wk-thead" role="row">
                        <span class="wk-th" role="columnheader">Datum</span>
                        <span class="wk-th" role="columnheader">Transactie</span>
                        <span class="wk-th" role="columnheader" data-pw-hide="narrow">Verdeling</span>
                        <span class="wk-th wk-th--num" role="columnheader">Bedrag</span>
                        <span class="wk-th" role="columnheader"><span class="sr-only">Acties</span></span>
                      </div>
                      @for (tx of transactions(); track tx.lineId) {
                        <div class="wk-tr" role="row" appMenuTrigger (menuTrigger)="menu.set({ kind: 'transaction', point: $event, transaction: tx })">
                          <span class="wk-td wk-amount" role="gridcell">{{ tx.day | dateNl }}</span>
                          <span class="wk-td" role="gridcell"><b class="pw-banktx__name">{{ txTitle(tx) }}</b>
                            @if (txAccount(tx); as account) { <span class="wk-td__sub">{{ account }}</span> }
                            <span class="wk-td__sub pw-when-narrow pw-banktx__sub">{{ txSplit(tx) }}</span></span>
                          <span class="wk-td pw-banktx__split" role="gridcell" data-pw-hide="narrow">
                            @for (part of tx.parts; track part.paymentId) {
                              <span class="wk-pill" [class]="tone(part.payee)" [title]="partTitle(part)">{{ partShort(part) }} {{ part.amountEur | eur }}</span>
                            }
                            @for (other of tx.elsewhere; track other.orderId) {
                              <span class="pw-banktx__other">{{ otherName(other) }} {{ other.amountEur | eur }}</span>
                            }
                            @if (tx.otherEur > 0) { <span class="pw-banktx__other">elders {{ tx.otherEur | eur }}</span> }
                            @if (tx.openEur > 0) { <span class="pw-banktx__other">nog {{ tx.openEur | eur }} te koppelen</span> }
                          </span>
                          <span class="wk-td wk-td--num wk-amount wk-amount--strong" role="gridcell">{{ tx.amountEur | eur }}</span>
                          <span class="wk-td wk-td--actions" role="gridcell">
                            <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor transactie ' + txTitle(tx)"
                                    (click)="$event.stopPropagation(); openTransactionMenu(tx, $event)"><app-icon name="more" [size]="16" /></button>
                          </span>
                        </div>
                      }
                    </div>
                  }
                </section>

                <section class="pw-section" aria-labelledby="pw-ledger-title">
                  <div class="pw-section__head">
                    <h3 class="pw-section__title" id="pw-ledger-title">{{ ledgerTitle() }}</h3>
                    <div class="wk-chips" role="group" aria-label="Betalingen filteren">
                      @for (chip of filterChips(); track chip.id) {
                        <button class="wk-chip" type="button" [attr.aria-pressed]="filter() === chip.id" (click)="setFilter(chip.id)">@if (chip.id === 'NO_PROOF') { <span class="wk-dot tone-warn" aria-hidden="true"></span> }{{ chip.label }}</button>
                      }
                    </div>
                  </div>
                  @if (!book.rows.length) {
                    <div class="wk-empty">
                      <span class="wk-empty__icon"><app-icon name="receipt" [size]="22" /></span>
                      <p class="wk-empty__title">Nog geen betalingen</p>
                      @if (sum.headline.kind === 'concept') {
                        <p class="wk-empty__text">Betalingen noteer je zodra de container besteld is.</p>
                        <div class="wk-empty__actions"><button class="wk-btn" type="button" [disabled]="!actionable()" (click)="addMain()">Betaling noteren</button></div>
                      } @else {
                        <p class="wk-empty__text">Noteer de eerste betaling zodra het geld vertrokken is en koppel de banktransactie.</p>
                        <div class="wk-empty__actions"><button class="wk-btn wk-btn--primary" type="button" [disabled]="!actionable()" (click)="addMain()"><app-icon name="plus" [size]="16" />Betaling noteren</button></div>
                      }
                    </div>
                  } @else if (!ledgerRows().length) {
                    <div class="wk-empty"><p class="wk-empty__text">Geen betalingen voor dit filter.</p>
                      <div class="wk-empty__actions"><button class="wk-btn" type="button" (click)="setFilter('ALL')">Alle tonen</button></div></div>
                  } @else {
                    <div class="wk-table pw-ledger" role="grid" aria-labelledby="pw-ledger-title">
                      <div class="wk-thead" role="row">
                        <span class="wk-th" role="columnheader" [attr.aria-sort]="ariaSort('date')"><button class="wk-th__btn" type="button" (click)="sortBy('date')">Datum@if (sort().key === 'date') { <app-icon [name]="sortIcon('date')" [size]="12" /> }</button></span>
                        <span class="wk-th" role="columnheader" data-pw-hide="mid">Ontvanger</span>
                        <span class="wk-th" role="columnheader">Omschrijving</span>
                        <span class="wk-th wk-th--num" role="columnheader" data-pw-hide="mid">Bedrag</span>
                        <span class="wk-th wk-th--num" role="columnheader" [attr.aria-sort]="ariaSort('amount')"><button class="wk-th__btn" type="button" (click)="sortBy('amount')">In euro@if (sort().key === 'amount') { <app-icon [name]="sortIcon('amount')" [size]="12" /> }</button></span>
                        <span class="wk-th" role="columnheader" data-pw-hide="mid">Afrekening</span>
                        <span class="wk-th wk-th--num" role="columnheader">Betaalbewijs</span>
                        <span class="wk-th" role="columnheader"><span class="sr-only">Acties</span></span>
                      </div>
                      @for (row of ledgerRows(); track row.id) {
                        <div class="wk-tr" role="row" [id]="'pw-row-' + row.id" [attr.tabindex]="tabStop() === row.id ? 0 : -1" [attr.aria-selected]="selectedRow() === row.id"
                             appMenuTrigger (menuTrigger)="menu.set({ kind: 'payment', point: $event, row })"
                             (click)="selectedRow.set(row.id)" (focus)="selectedRow.set(row.id)" (dblclick)="edit.emit(row.payment)" (keydown)="onRowKey($event, row)">
                          <span class="wk-td wk-amount" role="gridcell">{{ row.paidOn | dateNl }}@if (row.parts.length > 1) { <span class="wk-td__sub">eerste {{ dayShort(row.firstPaidOn) }}</span> }</span>
                          <span class="wk-td" role="gridcell" data-pw-hide="mid"><span class="wk-pill" [class]="tone(row.payee)">{{ row.payeeShort }}</span></span>
                          <span class="wk-td" role="gridcell">
                            <span class="pw-desc"><span class="wk-pill pw-when-mid pw-desc__payee" [class]="tone(row.payee)">{{ row.payeeShort }}</span>{{ row.label || '—' }}@if (row.parts.length > 1) { <span class="wk-pill pw-settles">{{ row.parts.length }} transacties</span> }@if (row.settlesLabel) { <span class="wk-pill pw-settles pw-when-mid">{{ row.settlesLabel }}</span> }</span>
                            @if (rowSubParts(row); as parts) {
                              @if (parts.length) { <span class="wk-td__sub pw-desc__sub">@for (part of parts; track $index; let last = $last) { <span class="pw-nowrap">{{ part }}</span>@if (!last) { · } }</span> }
                            }
                            @if (rowOrigin(row); as origin) { <span class="wk-td__sub">{{ origin }}</span> }
                          </span>
                          <span class="wk-td wk-td--num wk-amount" role="gridcell" data-pw-hide="mid">@if (row.foreign) { {{ row.amount | cur: row.currency }} }</span>
                          <span class="wk-td wk-td--num wk-amount wk-amount--strong" role="gridcell">@if (finite(row.amountEur)) { {{ row.amountEur | eur }} } @else { — }
                            @if (row.foreign) { <span class="wk-td__sub pw-when-mid">{{ row.amount | cur: row.currency }}</span> }</span>
                          <span class="wk-td wk-td--wrap" role="gridcell" data-pw-hide="mid">{{ row.settlesLabel || '' }}</span>
                          <span class="wk-td pw-proof" role="gridcell">
                            @if (row.creditOffset) {
                              <span class="wk-amount--muted">verrekend tegoed</span>
                            } @else {
                              @if (row.bank.linked > 0) {
                                <span class="wk-pill pw-bank" [class.tone-warn]="row.bank.linked < row.bank.total" [title]="bankTitle(row)"><app-icon name="bank" [size]="12" /> {{ row.parts.length > 1 ? row.bank.linked + '/' + row.bank.total + ' op de bank' : 'op de bank' }}</span>
                              }
                              @if (row.hasProof === true) {
                                <button class="wk-btn wk-btn--sm wk-btn--ghost pw-proof__btn" type="button" [title]="proofNames(row)" [attr.aria-label]="row.proofCount === 1 ? 'Bewijs openen: ' + row.proofs![0].originalFilename : row.proofCount + ' bewijzen'" (click)="$event.stopPropagation(); openProof(row, $event)"><app-icon name="clip" [size]="14" /><span class="pw-proof__name">{{ row.proofCount === 1 ? row.proofs![0].originalFilename : row.proofCount + ' bewijzen' }}</span></button>
                              } @else if (row.proven === false && row.bank.linked === 0) {
                                <span class="wk-amount--warn pw-proof__missing">geen betaalbewijs</span>
                              }
                            }
                          </span>
                          <span class="wk-td wk-td--actions" role="gridcell">
                            <button class="wk-btn wk-btn--sm wk-btn--ghost pw-edit" type="button" data-pw-hide="narrow" [disabled]="!actionable()" (click)="$event.stopPropagation(); edit.emit(row.payment)">Aanpassen</button>
                            <button class="wk-btn wk-btn--sm wk-btn--icon pw-more" type="button" [attr.aria-label]="'Acties voor ' + row.title" (click)="$event.stopPropagation(); openMenu('payment', $event, row)"><app-icon name="more" [size]="16" /></button>
                          </span>
                        </div>
                        @if (row.parts.length > 1) {
                          @for (part of row.parts; track part.id) {
                            <div class="wk-tr wk-tr--sub pw-part-row" role="row"><span class="wk-td" role="gridcell">{{ partLine(part) }}</span></div>
                          }
                        }
                      }
                    </div>
                  }
                </section>
              </div>

              <aside class="pw-side" aria-label="Te doen, opbouw en nacalculatie">
                <div>
                  <section class="wk-card">
                    <header class="wk-card__head"><h3 class="wk-card__title">Te doen</h3></header>
                    <div class="wk-card__body">
                      @if (book.todos.length) {
                        <div class="desk-actions">
                          @for (todo of book.todos; track todo.key) {
                            <button class="desk-action" type="button" [disabled]="busy() && todo.kind !== 'proof' && todo.kind !== 'incomplete'" (click)="runTodo(todo)">
                              <span><b>{{ todoTitle(todo) }}</b><small>{{ todoDetail(todo) }}</small></span><em class="pw-todo__go">{{ todoAction(todo) }} ›</em>
                            </button>
                          }
                        </div>
                      } @else {
                        <p class="pw-muted">Niets te doen · alles is bij</p>
                      }
                      @if (sum.fxEur > 0) {
                        <!-- The bank's exchange rate on a foreign amount paid as agreed: said here, never a 'nakijken' to-do. -->
                        <p class="pw-fx-note" role="note"><b>Koersverschil {{ sum.fxEur | eur }} (bank)</b><small>Bankkoers t.o.v. de orderkoers · in vreemde munt betaald zoals afgesproken</small></p>
                      }
                      @if (partnerLinked()) {
                        <p class="pw-muted pw-card__foot"><button class="wk-link" type="button" (click)="openPartner.emit()">Verkoopdocumenten van deze container ›</button></p>
                      }
                    </div>
                  </section>
                </div>
                <div>
                  <section class="wk-card">
                    <header class="wk-card__head"><h3 class="wk-card__title">Zo is het totaal opgebouwd</h3><button class="wk-link wk-card__trail" type="button" (click)="openCosts.emit('plan')">Kosten ›</button></header>
                    <div class="wk-card__body">
                      <dl class="wk-equation">
                        @for (row of book.bridge.rows; track row.key) {
                          @if (row.subtotal) {
                            <div class="is-sub pw-bridge__subtotal"><dt><span class="wk-equation__op" aria-hidden="true">=</span>{{ row.label }}@if (row.note) { <span class="wk-td__sub">{{ row.note }}</span> }</dt><dd>{{ signedEur(row.amountEur) }}</dd></div>
                          } @else {
                            <div><dt>{{ row.label }}@if (row.note) { <span class="wk-td__sub">{{ row.note }}</span> }</dt><dd>{{ signedEur(row.amountEur) }}</dd></div>
                          }
                        }
                        @if (book.bridge.consistent) {
                          <div class="is-total"><dt><span class="wk-equation__op" aria-hidden="true">=</span>{{ book.bridge.totalLabel }}</dt><dd>{{ book.bridge.totalEur | eur }}</dd></div>
                        } @else {
                          <div class="is-total"><dt>{{ book.bridge.totalLabel }}</dt><dd>{{ book.bridge.totalEur | eur }}</dd></div>
                        }
                      </dl>
                      @if (!book.bridge.consistent) { <p class="pw-muted wk-amount--warn">De onderdelen sluiten niet exact aan op het totaal; controleer de kosten.</p> }
                    </div>
                  </section>
                </div>
                @if (nacalc()) {
                  <div><app-purchase-nacalc-summary [summary]="nacalc()" [dirty]="dirty()" (open)="openCosts.emit('actual')" /></div>
                }
              </aside>
            </div>
            <footer class="wk-statusbar pw-status">
              <span>{{ sum.paymentCount }} {{ sum.paymentCount === 1 ? 'betaling' : 'betalingen' }}@if (sum.missingProofCount) { · {{ sum.missingProofCount }} zonder betaalbewijs } · in euro zoals geboekt</span>
              <span class="wk-statusbar__end pw-keys"><kbd class="wk-kbd">N</kbd> nieuw · <kbd class="wk-kbd">A</kbd> afrekenen · <kbd class="wk-kbd">↩</kbd> aanpassen · <kbd class="wk-kbd">⌥1</kbd> <kbd class="wk-kbd">⌥2</kbd> <kbd class="wk-kbd">⌥3</kbd> weergave</span>
            </footer>
          }
        }
      }
    </div>
    @if (menu(); as open) {
      <app-context-menu [title]="menuTitle(open)" [anchor]="open.point" [items]="menuItems(open)" (pick)="pick(open, $event)" (closed)="menu.set(null)" />
    }
  `,
  styles: `:host { display: block; min-width: 0; }`,
})
export class PurchasePaymentWorkbench {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);

  readonly ledger = input<PaymentLedger | null>(null);
  /** '− € 0,01' in the bridge (F25). */
  readonly signedEur = signedEur;
  readonly state = input<'loading' | 'refreshing' | 'error' | 'ready'>('ready');
  readonly error = input<string | null>(null);
  readonly busy = input(false);
  readonly dirty = input(false);
  readonly saving = input(false);
  readonly pdfBusy = input(false);
  readonly orderId = input.required<number>();
  readonly planLabel = input('');
  /** A partner co-finances the container: the Te doen card links to its documents. */
  readonly partnerLinked = input(false);
  /** The Nacalculatie in one glance; null hides the card. */
  readonly nacalc = input<PurchaseNacalcSummary | null>(null);
  /** The server knows invoices and payments in parts (paymentRoundOnServer); false hides every new action. */
  readonly roundOnServer = input(false);
  /** '{account label} · {dd/MM}' of a bank line the host has loaded; null shows plain 'op de bank'. */
  readonly bankLineLabel = input<(lineId: number) => string | null>(() => null);
  /** Op de bank: the transactions that paid this container (purchase-bank-transactions.ts). */
  readonly transactions = input<readonly OrderTransaction[]>([]);
  /** 'Transactie koppelen': a transaction shared over this container's parts (purchase-bank-link-sheet.ts). */
  readonly linkBank = output<void>();
  /** 'Losmaken…' of a transaction, by its bank line id. */
  readonly unlinkTransaction = output<number>();
  /** The transaction in Kosten & bank, by its bank line id. */
  readonly openTransaction = output<number>();
  /** What the last link changed ('Bedrag en datum gevolgd van de transactie: …'), until it is closed. */
  readonly notice = input<string | null>(null);
  readonly dismissNotice = output<void>();
  /** 'Toewijzen aan alle betalingen': every payment of the invoice's payee points to it. */
  readonly assignInvoice = output<PurchaseInvoice>();
  readonly add = output<PurchasePaymentAction>();
  readonly edit = output<PurchasePayment>();
  /** 'Transactie toevoegen…' on a payment fully on the bank: its sheet opens with the bank picker. */
  readonly addTransfer = output<PurchasePayment>();
  readonly download = output<PurchaseDocument>();
  /** Add an invoice, correct one, or fill in the data of an invoice file ('Gegevens invullen'). */
  readonly invoice = output<InvoiceRequest>();
  readonly removeInvoice = output<PurchaseInvoice>();
  /** Open the file of an invoice or of an invoice file without data. */
  readonly invoiceFile = output<{ documentId: number; name: string | null }>();
  /** 'Inspectie via leverancier' on (true) or off. */
  readonly inspectionVia = output<boolean>();
  readonly settle = output<PurchaseSettleRequest>();
  readonly undoSettle = output<{ payee: Payee; due?: Due | null }>();
  readonly planChange = output<void>();
  readonly move = output<{ payment: PurchasePayment; payee: Payee }>();
  readonly remove = output<PurchasePayment>();
  readonly refresh = output<void>();
  readonly save = output<void>();
  readonly exportPdf = output<void>();
  /** Delen of the same PDF (made on the tap). */
  readonly sharePdf = output<void>();
  /** 'actual' opens the Nacalculatie, 'plan' the calculation in Kosten. */
  readonly openCosts = output<'actual' | 'plan'>();
  readonly openPartner = output<void>();
  /** Tegoed leverancier: note one, or act on an existing one. */
  readonly credit = output<SupplierCreditAction>();

  readonly selectedPayee = signal<Payee | null>(null);
  readonly filter = signal<LedgerFilter>('ALL');
  readonly expanded = signal<ReadonlySet<Payee>>(new Set());
  readonly selectedRow = signal<number | null>(null);
  readonly sort = signal<{ key: 'date' | 'amount'; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  readonly menu = signal<MenuState | null>(null);
  /** Payees whose many invoice files (more than three) were expanded. */
  readonly filesOpen = signal<ReadonlySet<Payee>>(new Set());
  private seeded = false;

  readonly abs = Math.abs;
  readonly differenceLines = differenceLines;
  readonly actionable = computed(() => !this.busy() && this.state() === 'ready' && !!this.ledger());
  readonly agreements = computed(() => (this.ledger()?.visible ?? []).filter(item => item.payee !== 'OTHER'));
  readonly additional = computed(() => this.ledger()?.visible.find(item => item.payee === 'OTHER') ?? null);
  /** The supplier's terms: a payment of a netted term is settled with the whole supplier (settleWith). */
  readonly supplierTerms = computed(() => this.ledger()?.payees.find(item => item.payee === 'SUPPLIER')?.terms ?? []);
  /** The selected payee, or the only one that can be settled. */
  readonly settleTarget = computed(() => {
    const payees = this.ledger()?.payees ?? [];
    const selected = this.selectedPayee();
    if (selected) return payees.find(item => item.payee === selected && item.canSettle) ?? null;
    const settleable = payees.filter(item => item.canSettle);
    return settleable.length === 1 ? settleable[0] : null;
  });
  /** Why 'Afrekenen…' is disabled: nothing chosen, or nothing to settle for the chosen payee. */
  readonly settleHint = computed(() => {
    if (this.settleTarget()) return '';
    const selected = this.selectedPayee();
    if (selected) return `Niets af te rekenen bij ${PAYEE_LABEL[selected]}`;
    return this.ledger()?.payees.some(item => item.canSettle) ? 'Kies eerst een ontvanger' : 'Niets af te rekenen';
  });
  /** The Verschil column only earns its room once some payee or term was paid or settled for another amount. */
  readonly showDifference = computed(() => {
    const book = this.ledger();
    return !!book && (book.summary.differenceEur !== 0
      || book.payees.some(item => item.differenceEur !== 0 || item.terms.some(term => term.differenceEur !== 0)));
  });
  /** The hint beside the disabled 'Afrekenen…' button, only while there is something to settle. */
  readonly settleHintVisible = computed(() => !this.settleTarget() && !!this.ledger()?.payees.some(item => item.canSettle));
  readonly ledgerTitle = computed(() => {
    const filter = this.filter();
    return filter === 'ALL' ? 'Alle betalingen' : filter === 'NO_PROOF' ? 'Betalingen zonder betaalbewijs' : 'Betalingen aan ' + PAYEE_LABEL[filter];
  });
  readonly filterChips = computed(() => {
    const book = this.ledger();
    if (!book?.rows.length) return [];
    const chips: { id: LedgerFilter; label: string }[] = [{ id: 'ALL', label: 'Alle' }];
    for (const item of book.payees) if (item.paymentCount) chips.push({ id: item.payee, label: PAYEE_SHORT[item.payee] });
    if (book.summary.missingProofCount) chips.push({ id: 'NO_PROOF', label: `Zonder betaalbewijs (${book.summary.missingProofCount})` });
    return chips;
  });
  readonly ledgerRows = computed(() => {
    const filter = this.filter();
    const rows = (this.ledger()?.rows ?? []).filter(row => filter === 'ALL' || (filter === 'NO_PROOF' ? row.proven === false : row.payee === filter));
    const sort = this.sort();
    return sort.key === 'date' && sort.dir === 'desc' ? rows : sortLedgerRows(rows, sort.key, sort.dir);
  });
  /** Roving tabindex: the selected row, else the first one. */
  readonly tabStop = computed(() => {
    const rows = this.ledgerRows();
    const selected = this.selectedRow();
    return rows.some(row => row.id === selected) ? selected : rows[0]?.id ?? null;
  });

  constructor() {
    // The supplier's terms are what a buyer looks at first: open them once when there are several.
    effect(() => {
      const supplier = this.ledger()?.payees.find(item => item.payee === 'SUPPLIER');
      if (this.seeded || !supplier || supplier.terms.length < 2) return;
      this.seeded = true;
      untracked(() => this.expanded.update(open => new Set([...open, 'SUPPLIER'])));
    });
  }

  readonly termHasMenu = termHasMenu;

  label(payee: Payee): string { return PAYEE_LABEL[payee]; }
  tone(payee: Payee): string { return PAYEE_TONE[payee]; }
  pill(tone: 'warn' | 'ok' | 'neutral'): string { return tone === 'warn' ? 'tone-warn' : tone === 'ok' ? 'tone-ok' : ''; }
  pct(value: number): number { return Math.round(value); }
  finite(value: number): boolean { return Number.isFinite(value); }
  actor(value: string): string { return value.replace(/^.*[\\/]/, '').split('@')[0]; }
  /** A payee without composition still opens when it has invoices, invoice files or the inspection is paid via the supplier. */
  expandable(item: PayeeLedger): boolean {
    return item.payee === 'SUPPLIER' || item.composition.length > 0 || item.invoices.length > 0 || item.invoiceFiles.length > 0 || item.viaSupplier;
  }
  isExpanded(payee: Payee): boolean { return this.expanded().has(payee); }
  /** The supplier's plan is spelled out by its term rows once they are open; the basis then keeps only what is paid for (goods, + zeevracht under CIF). */
  basis(item: PayeeLedger): string {
    if (item.payee === 'SUPPLIER') return item.terms.length && this.isExpanded('SUPPLIER') ? item.basis.split(' · ')[0] || SUPPLIER_GOODS : item.basis;
    // The Afspraak in short ('Afspraak € 300,00'); 'via leverancier' goes on its own line (basisVia), the title has it whole.
    if (item.payee === 'SEPARATE' && (item.agreedEur ?? 0) > 0) return `Afspraak ${formatEur(item.agreedEur!)}`;
    return item.basis;
  }
  /** Inspectie & andere kosten paid through the supplier: 'via leverancier' as its own line under the Afspraak, so the narrow name column never cuts it. */
  basisVia(item: PayeeLedger): boolean { return item.payee === 'SEPARATE' && (item.agreedEur ?? 0) > 0 && item.viaSupplier; }
  proofNames(row: LedgerRow): string { return (row.proofs ?? []).map(proof => proof.originalFilename).join(', '); }

  /** 'Factuur CI-2026-118 · 20/08/2026 · € 31.048,04 · gelijk aan de afspraak'; a later invoice of the payee is 'extra factuur'. */
  invoiceText(item: PayeeLedger, invoice: PurchaseInvoice, primary: boolean): string {
    if (!primary) return invoiceLine(invoice) + ' · extra factuur';
    const comparison = payeeInvoiceComparison(item);
    return invoiceLine(invoice) + (comparison ? ' · ' + comparison.text : '');
  }

  termsLine(item: PayeeLedger): string { return invoiceTermsLine(item.terms); }
  /** 'Proforma (PI) · PI CULINAN.xlsx', 'invoice.pdf · zonder gegevens'. */
  fileText(file: PurchaseInvoiceFile): string { return invoiceFileText(file); }

  openFiles(payee: Payee): void { this.filesOpen.update(open => new Set([...open, payee])); }

  /** The line under a payment, in parts that never break inside: its term, the invoice it belongs to ('CI-2026-118' whole) and who noted it. */
  rowSubParts(row: LedgerRow): string[] {
    return [row.termLabel, row.invoice ? (row.invoice.viaSupplier ? 'via factuur ' : 'factuur ') + row.invoice.number : null,
      row.actor ? this.actor(row.actor) : null].filter((part): part is string => !!part);
  }
  rowOrigin(row: LedgerRow): string {
    return [...new Set(row.parts.map(part => paymentOriginLabel(part.payment.origin)).filter(Boolean))].join(' · ');
  }
  dayShort(iso: string): string { return iso.slice(8, 10) + '/' + iso.slice(5, 7); }

  /** 'Geldt voor alle betalingen van Leverancier (3)' or 'Geldt voor 2 van 3 betalingen van Leverancier'. */
  coverage(item: PayeeLedger, invoice: PurchaseInvoice): { all: boolean; text: string } {
    return invoiceCoverage(invoice, item.rows, item.label);
  }

  /**
   * The line under a term: its moment (unless the name says it already), the
   * payments tied to it and, when one was paid in parts, its bank transfers
   * ('bij vertrek · 2 betalingen · 3 transacties'). A credit offset is a
   * payment without a transfer.
   */
  termSub(term: LedgerTerm): string {
    const rows = (this.ledger()?.rows ?? []).filter(row => term.paymentIds.includes(row.id));
    const transfers = rows.reduce((sum, row) => sum + (row.creditOffset ? 0 : row.parts.length), 0);
    const moment = term.label.includes(term.moment) ? null : term.moment;
    return [moment, rows.length ? `${rows.length} ${rows.length === 1 ? 'betaling' : 'betalingen'}` : null,
      transfers > rows.filter(row => !row.creditOffset).length ? `${transfers} transacties` : null].filter(Boolean).join(' · ');
  }

  /** The bank line(s) of a payment, for the pill's tooltip. */
  bankTitle(row: LedgerRow): string {
    const labels = row.parts.map(part => part.bankStatementLineId != null ? this.bankLineLabel()(part.bankStatementLineId) : null).filter(Boolean);
    return labels.length ? 'Op de bank: ' + labels.join(', ') : 'Als bankbeweging genoteerd';
  }

  /** One transfer of a payment paid in parts: '10/09 · € 10.000,00 · op de bank (KBC)' or '… · niet op de bank'. */
  partLine(part: LedgerRow['parts'][number]): string {
    const day = part.paidOn.slice(8, 10) + '/' + part.paidOn.slice(5, 7);
    const label = part.bankStatementLineId != null ? this.bankLineLabel()(part.bankStatementLineId) : null;
    const account = label?.split(' · ')[0];
    const bank = part.onBank ? 'op de bank' + (account ? ` (${account})` : '') : 'niet op de bank';
    return `${day} · ${Number.isFinite(part.amountEur) ? formatEur(part.amountEur) : '—'} · ${bank}`;
  }

  /** The one text button of a payee row: the ledger's shared rule, the same as the Nacalculatie's. */
  rowAction(item: PayeeLedger): 'add' | 'settle' | null {
    return payeeRowAction(item);
  }

  /** The Verschil in words: 'Koersverschil € 44,80 (bank)' when the bank's rate is all of it (payeeDifferenceText). */
  readonly differenceText = payeeDifferenceText;
  readonly differenceWord = differenceWord;
  readonly differenceNote = ledgerDifferenceNote;

  /** What comes next under the status pill, unless the pill already says it. */
  nextSub(item: PayeeLedger): string | null {
    const next = item.next;
    if (!next || item.status.kind === 'LATER') return null;
    if (next.now && !next.due && next.amountEur === item.openEur) return null;
    const label = next.due ? next.label : '';
    const when = !next.now && !next.label.toLowerCase().includes(next.when) ? next.when : '';
    return [label, formatEur(next.amountEur), when].filter(Boolean).join(' · ');
  }

  /** '+ € 120,00' or '− € 50,00'; zero stays a plain amount. */
  signed(value: number): string {
    if (!value) return formatEur(0);
    return (value > 0 ? '+ ' : '− ') + formatEur(Math.abs(value));
  }

  /** From the Nacalculatie: select the payee, show its payments and put the keyboard on its row. */
  focusPayee(payee: Payee): void {
    this.selectedPayee.set(payee);
    this.filter.set(payee);
    const item = this.ledger()?.payees.find(candidate => candidate.payee === payee);
    if (item && this.expandable(item)) this.expanded.update(open => new Set([...open, payee]));
    requestAnimationFrame(() => this.host.nativeElement.querySelector<HTMLElement>('.pw-payee-row[data-payee="' + payee + '"]')?.focus());
  }

  scrollToLedger(): void {
    this.host.nativeElement.querySelector('#pw-ledger-title')?.scrollIntoView({ block: 'start' });
  }

  toggle(payee: Payee): void {
    const item = this.ledger()?.payees.find(candidate => candidate.payee === payee);
    if (!item || !this.expandable(item)) return;
    this.expanded.update(open => {
      const next = new Set(open);
      if (next.has(payee)) next.delete(payee); else next.add(payee);
      return next;
    });
  }

  /**
   * A row click selects; the click that trails a long-press menu (the menu
   * trigger marks it handled) and the second click of a double-click, which
   * expands the row, leave the selection alone.
   */
  rowClick(event: MouseEvent, payee: Payee): void {
    if (event.defaultPrevented || event.detail > 1) return;
    this.selectPayee(payee);
  }

  /** A click selects the payee and shows only its payments; a second click shows everything again. */
  selectPayee(payee: Payee): void {
    const again = this.selectedPayee() === payee;
    this.selectedPayee.set(again ? null : payee);
    this.filter.set(again ? 'ALL' : payee);
  }

  setFilter(filter: LedgerFilter): void {
    this.filter.set(filter);
    this.selectedPayee.set(filter === 'ALL' || filter === 'NO_PROOF' ? null : filter);
  }

  sortBy(key: 'date' | 'amount'): void {
    this.sort.update(sort => sort.key === key ? { key, dir: sort.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' });
  }

  ariaSort(key: 'date' | 'amount'): string | null {
    const sort = this.sort();
    return sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : null;
  }

  sortIcon(key: 'date' | 'amount'): string {
    const sort = this.sort();
    return sort.key === key && sort.dir === 'asc' ? 'chevron-up' : 'chevron-down';
  }

  /** '+ Betaling': the selected payee, else whoever is next, else the supplier. */
  addMain(): void {
    if (!this.actionable()) return;
    const book = this.ledger()!;
    const payee = this.selectedPayee() ?? book.summary.next?.payee ?? 'SUPPLIER';
    const item = book.payees.find(candidate => candidate.payee === payee);
    if (item) this.addFor(item); else this.add.emit({ payee });
  }

  addFor(item: PayeeLedger): void {
    const next = item.next;
    this.add.emit(next?.now ? { payee: item.payee, amount: next.amountEur, label: next.label, due: next.due } : { payee: item.payee });
  }

  settleMain(): void {
    const target = this.settleTarget();
    if (target && this.actionable()) this.settle.emit(target.settleDefault);
  }

  openMenu(kind: 'payees' | 'more' | 'payee' | 'payment', event: MouseEvent, subject?: PayeeLedger | LedgerRow): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const point = { x: rect.left, y: rect.bottom + 4 };
    if (kind === 'payee') this.menu.set({ kind, point, payee: subject as PayeeLedger });
    else if (kind === 'payment') this.menu.set({ kind, point, row: subject as LedgerRow });
    else if (kind === 'payees') this.menu.set({ kind, point });
    else this.menu.set({ kind, point });
  }

  openCreditMenu(credit: LedgerCredit, event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'credit', point: { x: rect.left, y: rect.bottom + 4 }, credit });
  }

  creditItems(credit: LedgerCredit): ContextMenuItem[] { return creditMenuItems(credit, !this.actionable()); }

  openInvoiceMenu(payee: PayeeLedger, invoice: PurchaseInvoice, event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'invoice', point: { x: rect.left, y: rect.bottom + 4 }, payee, invoice });
  }

  /** An invoice file without data: open it or fill in its data (the text buttons give way to this ⋯ on a narrow desk). */
  openInvoiceFileMenu(payee: PayeeLedger, file: PurchaseInvoiceFile, event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'invoice-file', point: { x: rect.left, y: rect.bottom + 4 }, payee, file });
  }

  openTermMenu(term: LedgerTerm, event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'term', point: { x: rect.left, y: rect.bottom + 4 }, term });
  }

  openTransactionMenu(transaction: OrderTransaction, event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'transaction', point: { x: rect.left, y: rect.bottom + 4 }, transaction });
  }
  /** The transaction as Kosten & bank names it (the counterparty, cleaned). */
  txTitle(transaction: OrderTransaction): string { return transaction.line ? bankTextOf(transaction.line).title : 'Banktransactie'; }
  txAccount(transaction: OrderTransaction): string | null { return this.bankLineLabel()(transaction.lineId)?.split(' · ')[0] ?? null; }
  txSplit(transaction: OrderTransaction): string {
    return [...transaction.parts.map(part => `${this.partShort(part)} ${formatEur(part.amountEur)}`),
      ...transaction.elsewhere.map(other => `${this.otherName(other)} ${formatEur(other.amountEur)}`),
      ...(transaction.otherEur > 0 ? [`elders ${formatEur(transaction.otherEur)}`] : []),
      ...(transaction.openEur > 0 ? [`nog ${formatEur(transaction.openEur)} te koppelen`] : [])].join(' · ');
  }
  /** A part's pill word: Transactiekosten by name, else the payee's short word. */
  partShort(part: OrderTransaction['parts'][number]): string { return part.label?.trim() === 'Transactiekosten' ? 'Transactiekosten' : PAYEE_SHORT[part.payee]; }
  partTitle(part: OrderTransaction['parts'][number]): string { const words = transactionPartText(part); return words.sub ? `${words.title} · ${words.sub}` : words.title; }
  otherName(other: TransactionElsewhere): string { return containerName({ id: other.orderId, number: other.number, alias: other.alias }); }

  /** One proof opens at once; several get a menu listing each file. */
  openProof(row: LedgerRow, event: MouseEvent): void {
    const proofs = row.proofs ?? [];
    if (proofs.length === 1) { this.download.emit(proofs[0]); return; }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ kind: 'proofs', point: { x: rect.left, y: rect.bottom + 4 }, row });
  }

  menuTitle(open: MenuState): string {
    switch (open.kind) {
      case 'payees': return 'Betaling aan…';
      case 'more': return 'Betalingen';
      case 'payee': return open.payee.label;
      case 'payment': return open.row.title;
      case 'proofs': return 'Betaalbewijs';
      case 'term': return open.term.label;
      case 'credit': return 'Tegoed · ' + open.credit.reasonLabel;
      case 'invoice': return 'Factuur ' + open.invoice.number;
      case 'invoice-file': return open.file.originalFilename;
      case 'transaction': return this.txTitle(open.transaction);
    }
  }

  menuItems(open: MenuState): ContextMenuItem[] {
    const busy = !this.actionable();
    switch (open.kind) {
      case 'payees': return payeeMenuItems(this.ledger());
      case 'more': return [
        { id: 'pdf', label: 'Betalingen & kostprijs (PDF)', iconName: 'document', disabled: this.dirty() || this.pdfBusy(),
          hint: this.dirty() ? 'Sla de order eerst op' : undefined },
        ...(shareSupported(PDF_TYPE) ? [{ id: 'pdf-share', label: 'Betalingen & kostprijs delen', iconName: 'share', disabled: this.dirty() }] : []),
        { id: 'costs', label: 'Nacalculatie openen', iconName: 'layers' },
        { id: 'finance', label: 'Toon in Kosten & bank', iconName: 'bank' },
        { id: 'refresh', label: 'Vernieuwen', iconName: 'refresh', divider: true },
      ];
      case 'payee': return payeeRowMenuItems(open.payee, busy, this.roundOnServer());
      case 'payment': return paymentMenuItems(open.row, { move: true, busy, addTransfer: this.roundOnServer() });
      case 'proofs': return (open.row.proofs ?? []).map(proof => ({ id: 'open:' + proof.id, label: proof.originalFilename, iconName: 'document' }));
      case 'term': return termMenuItems(open.term, busy);
      case 'credit': return creditMenuItems(open.credit, busy);
      case 'invoice': return invoiceMenuItems(open.invoice, busy, this.roundOnServer() && !this.coverage(open.payee, open.invoice).all);
      case 'invoice-file': return [
        { id: 'file', label: 'Bestand openen', iconName: 'document' },
        { id: 'fill', label: 'Gegevens invullen', iconName: 'pencil', disabled: busy },
      ];
      case 'transaction': return [
        { id: 'open', label: 'Openen in Kosten & bank', iconName: 'bank' },
        { id: 'unlink', label: 'Losmaken…', iconName: 'unlink', disabled: busy, divider: true },
      ];
    }
  }

  pick(open: MenuState, item: ContextMenuItem): void {
    this.menu.set(null);
    if (open.kind === 'payees') { this.add.emit({ payee: item.id as Payee }); return; }
    if (open.kind === 'transaction') {
      if (item.id === 'unlink') this.unlinkTransaction.emit(open.transaction.lineId);
      else this.openTransaction.emit(open.transaction.lineId);
      return;
    }
    if (open.kind === 'more') {
      if (item.id === 'pdf') this.exportPdf.emit();
      else if (item.id === 'pdf-share') this.sharePdf.emit();
      else if (item.id === 'costs') this.openCosts.emit('actual');
      else if (item.id === 'finance') void this.router.navigate(['/costs'], { queryParams: { container: this.orderId() } });
      else this.refresh.emit();
      return;
    }
    if (open.kind === 'term') {
      const term = open.term;
      if (item.id === 'add') this.add.emit({ payee: 'SUPPLIER', amount: term.openEur, label: term.label, due: term.due });
      else if (item.id === 'undo') this.undoSettle.emit({ payee: 'SUPPLIER', due: term.due });
      else if (item.id === 'edit') {
        const row = termPayment(term, this.ledger()?.rows ?? []);
        if (row) this.edit.emit(row.payment);
      } else this.settle.emit({ payee: 'SUPPLIER', scope: 'TERM', due: term.due });
      return;
    }
    if (open.kind === 'credit') {
      this.credit.emit({ kind: item.id as 'refund' | 'offset' | 'edit' | 'remove' | 'undo-refund' | 'open-offset', credit: open.credit.credit });
      return;
    }
    if (open.kind === 'invoice-file') {
      if (item.id === 'file') this.invoiceFile.emit({ documentId: open.file.documentId, name: open.file.originalFilename });
      else if (item.id === 'fill') this.invoice.emit({ payee: open.payee.payee, file: open.file });
      return;
    }
    if (open.kind === 'invoice') {
      const invoice = open.invoice;
      if (item.id === 'edit') this.invoice.emit({ payee: open.payee.payee, invoice });
      else if (item.id === 'file' && invoice.documentId != null) this.invoiceFile.emit({ documentId: invoice.documentId, name: invoice.documentName });
      else if (item.id === 'remove') this.removeInvoice.emit(invoice);
      else if (item.id === 'assign') this.assignInvoice.emit(invoice);
      return;
    }
    if (open.kind === 'payee') {
      const payee = open.payee;
      if (item.id === 'credit') { this.credit.emit({ kind: 'add' }); return; }
      if (item.id === 'invoice') { this.invoice.emit({ payee: payee.payee }); return; }
      if (item.id === 'inspection-via') { this.inspectionVia.emit(!payee.viaSupplier); return; }
      if (item.id === 'add') this.addFor(payee);
      else if (item.id === 'settle') this.settle.emit(payee.settleDefault);
      else if (item.id === 'undo') this.undoSettle.emit({ payee: payee.payee });
      else if (item.id === 'plan') this.planChange.emit();
      else this.setFilter(payee.payee);
      return;
    }
    const row = open.row;
    if (item.id.startsWith('open:')) {
      const document = row.proofs?.find(proof => 'open:' + proof.id === item.id);
      if (document) this.download.emit(document);
      return;
    }
    if (item.id.startsWith('invoice-file:')) {
      const document = row.invoiceFiles.find(file => 'invoice-file:' + file.id === item.id);
      if (document) this.download.emit(document);
      return;
    }
    if (item.id.startsWith('move:')) { this.move.emit({ payment: row.payment, payee: item.id.slice(5) as Payee }); return; }
    switch (item.id) {
      case 'edit': this.edit.emit(row.payment); break;
      case 'add-transfer': this.addTransfer.emit(row.payment); break;
      case 'invoice-file': if (row.invoice?.documentId != null) this.invoiceFile.emit({ documentId: row.invoice.documentId, name: row.invoice.number }); break;
      case 'settle': this.settle.emit(settleWith(row, this.supplierTerms())); break;
      case 'remove': if (row.parts.length < 2) this.remove.emit(row.payment); break;
    }
  }

  todoTitle(todo: LedgerTodo): string { return todoCopy(todo).title; }
  todoDetail(todo: LedgerTodo): string { return todoCopy(todo).detail; }
  todoAction(todo: LedgerTodo): string { return todoCopy(todo).action; }

  runTodo(todo: LedgerTodo): void {
    switch (todo.kind) {
      case 'pay': this.add.emit({ payee: todo.payee, amount: todo.amountEur, label: todo.label, due: todo.due }); break;
      case 'settle': case 'review': case 'budget': this.settle.emit(todo.request); break;
      case 'incomplete': this.setFilter(todo.payee); break;
      case 'credit': this.focusPayee('SUPPLIER'); break;
      case 'proof': this.setFilter('NO_PROOF'); break;
    }
  }

  /** N adds, A settles; never while typing or behind a sheet or menu. */
  onKey(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    const context = keyContext(event, this.host.nativeElement);
    if (context.typing || context.overlayOpen) return;
    const key = event.key.toLowerCase();
    if (key === 'n') { event.preventDefault(); this.addMain(); }
    else if (key === 'a') { event.preventDefault(); this.settleMain(); }
  }

  /**
   * The payee rows as a tree: Space selects (and filters), Enter or the
   * arrows open and close the terms or build-up, up and down move between
   * payees. A button inside the row keeps its own keys.
   */
  onPayeeKey(event: KeyboardEvent, payee: Payee): void {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
    const item = this.ledger()?.payees.find(candidate => candidate.payee === payee);
    const expandable = !!item && this.expandable(item);
    switch (event.key) {
      case ' ': event.preventDefault(); this.selectPayee(payee); return;
      case 'Enter': event.preventDefault(); if (expandable) this.toggle(payee); else this.selectPayee(payee); return;
      case 'ArrowRight': case 'ArrowLeft':
        event.preventDefault();
        if (expandable && this.isExpanded(payee) !== (event.key === 'ArrowRight')) this.toggle(payee);
        return;
      case 'ArrowDown': case 'ArrowUp': {
        event.preventDefault();
        const rows = [...this.host.nativeElement.querySelectorAll<HTMLElement>('.pw-payee-row')];
        const index = rows.indexOf(event.currentTarget as HTMLElement);
        rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
        return;
      }
    }
  }

  /** The ledger grid: arrows move, Enter edits, Delete removes, Escape lets go. */
  onRowKey(event: KeyboardEvent, row: LedgerRow): void {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target !== event.currentTarget) return;
    const rows = this.ledgerRows();
    const index = rows.findIndex(item => item.id === row.id);
    switch (event.key) {
      case 'ArrowDown': case 'ArrowUp': {
        event.preventDefault();
        const next = rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
        if (!next) return;
        this.selectedRow.set(next.id);
        this.host.nativeElement.querySelector<HTMLElement>('#pw-row-' + next.id)?.focus();
        return;
      }
      case 'Enter': event.preventDefault(); if (this.actionable()) this.edit.emit(row.payment); return;
      case 'Delete': case 'Backspace':
        event.preventDefault();
        if (row.parts.length > 1) { this.ui.toast('Verwijderen kan per transactie in Aanpassen', 'err'); return; }
        if (this.actionable()) this.remove.emit(row.payment);
        return;
      case 'Escape': event.preventDefault(); this.selectedRow.set(null); return;
    }
  }
}
