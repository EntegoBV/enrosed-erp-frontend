import { MailInvoiceCard } from './mail-invoice-cards';
import { MailInvoiceState } from './mail-invoice-state';

import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import type { BankPurchasePaymentPart, BankStatementLine, ReceivedOdooInvoice } from '../../core/api/banking-api';
import { messageOf } from '../../core/api/errors';
import type { MediaAssetSummary } from '../../core/api/media-models';
import type { Currency, Payee, PurchaseDocument, PurchaseInvoice, PurchaseInvoiceFile } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { Icon } from '../../shared/icon';
import { EurPipe } from '../../shared/pipes';
import { Sheet } from '../../shared/ui';
import { invoiceCoverage, invoiceFileText, invoiceLine, payeeInvoices, viaSupplier } from '../purchasing/purchase-invoices';
import { PurchaseInvoiceSheet, type InvoiceSheetAction, type InvoiceSheetSubmit } from '../purchasing/purchase-invoice-sheet';
import { surplusQuestion } from '../purchasing/purchase-payment-links';
import { BankAllocationSteps } from './bank-allocation-steps';
import { BankLineExplain } from './bank-assist-cards';
import { crypticLine } from './bank-assist-state';
import { KEEP_LABEL, changePreview } from './bank-change-preview';
import type { ChangePreview, KeepAs, LinkTarget } from './bank-change-preview';
import { BankMovementPanel } from './bank-movement-panel';
import { BankMailReview } from './bank-mail-review';
import { allocatedLine, feeLike, legDistance, lineStatus, linkedContainers, pairedTransfer, suggestedContainers, vatPeriodLabel } from './bank-suggestions';
import type { LineSuggestion } from './bank-suggestions';
import { isLinkTarget } from './bank-match';
import type { OdooBill } from './bank-match';
import { BankMatchState } from './bank-match-state';
import { CLASSIFICATION_LABEL } from './cash-forecast';
import { dayMonth as ddmm } from './cash-format';
import { ContainerSplit } from './container-split';
import { agreedByPayee, invoiceEurAt, saveContainerInvoice } from './container-invoice-save';
import { dayMonth, dayMonthYear, signedEur as signedMoney } from './finance-format';
import { containerName } from '../purchasing/container-name';
import { SERVER_PENDING } from './finance-state';
import { feePaymentPart, goodsAfterFee } from './transaction-fees';
import type { FeeCard } from './transaction-fees';
import { AI_READS } from '../../shared/ai-fill-note';
import type { BankAllocationTarget } from './bank-allocation-targets';
import type { LineAdvice } from './invoice-reading-state';

const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const WEEKDAY_LONG = new Intl.DateTimeFormat('nl-BE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const PAYEE_LABEL: Readonly<Record<string, string>> = { SUPPLIER: 'Leverancier', LOGISTICS: 'Douane & transport', SEPARATE: 'Inspectie & andere kosten', OTHER: 'Bijkomende kosten' };
/** Inkoop's payee tones (purchase-payment-ledger PAYEE_TONE). */
const PAYEE_TONE: Readonly<Record<string, string>> = { SUPPLIER: 'tone-accent', LOGISTICS: 'tone-blue', SEPARATE: 'tone-amber', OTHER: 'tone-grey' };
const STATUS_LABEL: Readonly<Record<string, string>> = { CONCEPT: 'Concept', BESTELD: 'Besteld', ONDERWEG: 'Onderweg', ONTVANGEN: 'Ontvangen' };
const cents = (value: number): number => Math.round(value * 100);
type View = 'auto' | 'search' | 'containers';

/** One part on a linked line, as "Gekoppeld aan" lists it. */
interface LinkedPart { key: string; title: string; sub: string | null; amountEur: number; open: () => void; others: { text: string; lineId: number }[];
  /** A container part's payee colour (Inkoop's tones), so who got what reads at a glance. */
  tone?: string | null; }
/** One line under "Factuur": an invoice with data, an invoice file without (a PI too), or a cost's document. */
interface InvoiceRow {
  key: string; text: string; coverage: string | null;
  /** "Bestand ↗": a container file, or a cost's document in the library. */
  file: { orderId: number; documentId: number; name: string } | { asset: MediaAssetSummary } | null;
  /** "Gegevens invullen" on a container's invoice file without data. */
  fill: { orderId: number; file: PurchaseInvoiceFile } | null;
  /** "Aanpassen" on a container's invoice with data (the CI correcting the PI's data). */
  edit?: { orderId: number; invoice: PurchaseInvoice } | null;
}
/**
 * What "Factuur" shows for one linked part (Emre, 2026-10-19): a container
 * payee's invoices and files, a cost's documents, or the sales invoice.
 * `title` names the part when the line has several; `missing` is "Nog geen
 * factuur" (never for Bijkomende kosten); `add` is "Factuur toevoegen…".
 */
interface InvoiceBlock {
  key: string; title: string | null; rows: InvoiceRow[]; missing: string | null;
  add: { orderId: number; payee: Payee } | { costId: number } | null;
}

/**
 * One bank transaction with its own address (line=): the desk inspector
 * (424 px) and the phone sheet (spec-bank-forecast §3.5). By its status it
 * shows the best match with "Wat verandert" (Suggestie), the three ways to
 * link it (Te koppelen), what it is linked to with the invoice, the container
 * and the proof (Gekoppeld), or what it was booked as (Geboekt als). It is a
 * BankMovementPanel, so the linking state machine of the old allocation
 * sheet (and its tests) carry over unchanged.
 */
@Component({
  selector: 'app-transaction-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, Icon, EurPipe, Sheet, BankAllocationSteps, ContainerSplit, PurchaseInvoiceSheet, BankLineExplain, BankMailReview, MailInvoiceCard],
  styleUrl: './bank-movement-panel.scss',
  host: { style: 'display: contents' },
  template: `
    @if (state.desk() || inline()) {
      <div class="fin-txd fin-txd--drop" [class.fin-txd--duo]="inline()" (dragover)="detailDragOver($event)" (dragleave)="detailDragLeave($event)" (drop)="detailDrop($event)">
        @if (detailDropping()) { <div class="wk-drop">{{ dropText() }}</div> }
        <header class="wk-inspector__head fin-txd__head">
          <span class="fin-txd__position">
            @if (view() === 'containers' && line(); as transaction) {
              <span>{{ titleOf(transaction) }}</span><b>{{ abs(transaction.amountEur) | eur }}</b>
            } @else { {{ positionText() }} }
          </span>
          @if (!inline() && position(); as pos) {
            <button class="wk-kbd fin-txd__step" type="button" title="Vorige (K)" aria-label="Vorige transactie" [disabled]="pos.index === 0" (click)="step(-1)">K</button>
            <button class="wk-kbd fin-txd__step" type="button" title="Volgende (J)" aria-label="Volgende transactie" [disabled]="pos.index >= pos.total - 1" (click)="step(1)">J</button>
          }
          <span class="fin-txd__spacer"></span>
          @if (inline() && line(); as row) {
            <button type="button" class="ios-circle" [attr.aria-label]="'Meer acties voor ' + titleOf(row)" (click)="lineMenu(row, null)"><app-icon name="more" [size]="18" /></button>
          }
          <button class="wk-btn wk-btn--ghost wk-btn--icon wk-btn--sm" type="button" aria-label="Sluiten" (click)="state.closeInspector()"><app-icon name="close" [size]="16" /></button>
        </header>
        <ng-container *ngTemplateOutlet="body" />
        <footer class="wk-inspector__foot fin-txd__foot"><ng-container *ngTemplateOutlet="foot" /></footer>
      </div>
    } @else {
      <app-sheet variant="ios" title="Transactie" closeLabel="Transactie sluiten" (closed)="state.closeInspector()">
        <div body class="fin-txd fin-txd--phone"><ng-container *ngTemplateOutlet="body" /></div>
        <div foot class="fin-txd__foot fin-txd__foot--phone"><ng-container *ngTemplateOutlet="foot" /></div>
      </app-sheet>
    }
    @if (invoicing(); as open) {
      @if (invoicingView(); as view) {
        <!-- Inkoop's invoice sheet on the transaction (as purchase-editor hosts it): the file goes up as the payee's invoice kind, then the invoice. -->
        <app-purchase-invoice-sheet [action]="open.action" [invoices]="view.invoices ?? []" [agreed]="invoicingAgreed()" [inspectionAgreedEur]="view.order.inspectionCostEur ?? 0"
          [eurOf]="invoiceEurOf" [busy]="invoiceBusy()" (submit)="submitInvoice($event)" (cancel)="closeInvoice()"
          (openFile)="state.openPurchaseFile(view.order.id, $event, open.action.documentName || open.action.file?.originalFilename || '')" />
      }
    }

    <ng-template #body>
      @if (line(); as row) {
        <section class="wk-section fin-txd__hero" [class.tx-split-hero]="view() === 'containers' && (inline() || state.desk())">
          <div class="tx-caption">
            <span class="fin-txd__dir">{{ row.amountEur > 0 ? 'Ontvangen van' : 'Betaald aan' }}</span>
            <span [class]="'wk-pill ' + statusTone(row)">{{ statusLabel(row) }}</span>
          </div>
          <div class="fin-txd__who"><h2 class="fin-txd__party">{{ titleOf(row) }}</h2>
            <strong class="fin-txd__amount" [class.wk-amount--in]="row.amountEur > 0">{{ row.amountEur > 0 ? '+' : '−' }} {{ abs(row.amountEur) | eur }}</strong></div>
          @if (cleanSub(row); as clean) { <span class="fin-txd__meta fin-txd__clean">{{ clean }}</span> }
          <span class="fin-txd__meta">{{ meta(row) }}</span>
          @if (row.reference) { <code class="fin-txd__ref">{{ row.reference }}</code> }
          @if (row.sourceReconciled || !state.officialBankLine(row)) {
            <span class="fin-txd__pills">
              @if (row.sourceReconciled) { <span class="wk-pill tone-ok">Afgepunt in Odoo ✓</span> }
              @if (!state.officialBankLine(row)) { <span class="wk-pill tone-grey">Historische registratie</span> }
            </span>
          }
          <span class="fin-txd__saldo">{{ saldoAfter(row) }}</span>
          <!-- Wat is dit? (2026-12-10): what Claude makes of the bank text, on request; never a booking. -->
          <app-bank-line-explain [line]="row" [offer]="explainOffered()" />
          <!-- The phone row has no ⋯ any more: every line action (Intrekken too) is here, the sheet's own ⋯ at the top right (critique B6). -->
          @if (!state.desk() && !inline()) { <button class="ios-circle fin-txd__more" type="button" [attr.aria-label]="'Meer acties voor ' + titleOf(row)" (click)="lineMenu(row, null)"><app-icon name="more" [size]="20" /></button> }
        </section>

        @let open = status() === 'OPEN' || status() === 'SUGGESTED';
        @if (!open || view() !== 'containers') {
          <section class="tx-tools" aria-label="Andere manieren om deze transactie te verwerken">
            @if (open && row.amountEur < 0) {
              <button type="button" [disabled]="!selected() || busy() || ownReading()" aria-label="Factuur of bon uploaden" (click)="uploadOwnInvoice()"><app-icon name="upload" [size]="16"/>{{ ownReading() ? 'Lezen…' : 'Uploaden' }}</button>
            }
            <button type="button" [attr.aria-expanded]="mailLine() === row.id" aria-label="Zoek in inkomende mail" (click)="mailLine.set(mailLine() === row.id ? null : row.id)"><app-icon name="mail" [size]="16"/>Mail</button>
            @if (open) {
              @if (row.amountEur < 0) {
                <button type="button" [disabled]="busy() || !state.cashRound()" [attr.title]="state.cashRound() ? 'Goederen, transport of andere kosten verdelen' : serverPending" (click)="openSplit(best() ?? engineTarget())">
                  <app-icon name="split" [size]="16" />Splitsen
                </button>
              }
              <button type="button" [disabled]="busy()" title="Btw, bankkosten, overboeking of andere boeking" (click)="state.bookAsLine.set(row)"><app-icon name="tag" [size]="16"/>Boeken als</button>
            }
          </section>
          @if (mailLine() === row.id) {
            <section class="wk-section tx-mail" aria-label="Inkomende mail">
              @if (open && mailWords().length) {
                <button class="btn btn--sm" type="button" [disabled]="busy() || mailSearching()" (click)="searchMail(row)">
                  <app-icon name="search" [size]="15" />{{ mailSearching() ? 'Bijlagen zoeken…' : 'Zoek de factuur in bijlagen' }}
                </button>
                <app-mail-invoice-card [searchKey]="'line:' + row.id" [line]="row" [disabled]="busy() || ownReading()" (upload)="uploadOwnInvoice()" />
              }
              @defer (on immediate) {
                <app-bank-mail-review [context]="mailContext()" />
              } @loading { <p class="fin-hint">Zoeken voorbereiden…</p> }
                @error { <p class="fin-hint">De mailzoeker kon niet laden. Probeer opnieuw.</p> }
            </section>
          }
        }

        @if (advice(); as tip) {
          <!-- A read invoice of this transaction that is a container's or already a cost (2026-12-10): a recommendation, never a link by itself. -->
          <section class="wk-section" aria-label="Aanbeveling uit de factuur">
            <div class="fin-txd__match">
              <div class="fin-txd__match-head"><b>{{ adviceTitle(tip) }}</b><button class="wk-link" type="button" aria-label="Aanbeveling sluiten" (click)="dismissAdvice()">Sluiten</button></div>
              <span class="fin-hint">Uit {{ tip.fileName }}</span>
              @if (tip.proposal.reasons.length) { <div class="fin-txd__reasons">@for (reason of tip.proposal.reasons; track reason) { <span class="wk-pill wk-pill--outline">{{ reason }}</span> }</div> }
              @for (warning of adviceWarnings(tip, row); track warning) { <p class="fin-hint fin-hint--warn">{{ warning }}</p> }
              @if (tip.linking) {
                <p class="fin-hint">Controleer hieronder en koppel. Daarna opent Factuur toevoegen met deze factuur.</p>
              } @else {
                <div class="fin-txd__ai-actions">
                  @if (tip.kind === 'container') {
                    @if (adviceTarget(tip, row); as target) { <button class="wk-btn wk-btn--sm wk-btn--primary btn btn--primary" type="button" [disabled]="busy()" (click)="adviceLink(tip, target)">Als containerbetaling koppelen</button> }
                    @else { <button class="wk-btn wk-btn--sm btn" type="button" [disabled]="invoiceBusy()" (click)="adviceInvoiceOnly(tip)">Factuur bij {{ tip.proposal.container?.orderNumber }} zetten</button> }
                  } @else {
                    <button class="wk-btn wk-btn--sm wk-btn--primary btn btn--primary" type="button" [disabled]="busy()" (click)="adviceLinkCost(tip, row)">Die kost koppelen</button>
                  }
                  <button class="wk-link" type="button" (click)="adviceAsCost(tip, row)">{{ tip.kind === 'container' ? 'Toch als kost boeken' : 'Toch als nieuwe kost' }}</button>
                </div>
              }
              <details class="fin-txd__details"><summary>Wat leest de AI?</summary><p class="fin-hint">{{ aiReads }}</p></details>
            </div>
          </section>
        }

        @switch (status()) {
          @case ('BOOKED') {
            <section class="wk-section">
              <h3 class="wk-section__title">Geboekt als {{ classLabel(row) }}</h3>
              @if (row.classification === 'INTERNAL_TRANSFER' || row.classification === 'CANCELLATION') { <p class="fin-txd__line">{{ transferText(row) }}</p> }
              @if (row.classification === 'CANCELLATION') {
                <p class="fin-hint">Afschrijving en terugbetaling zijn samen geboekt. Ongedaan maken maakt beide bankregels vrij.</p>
                @if (row.transferLineId) { <button class="fin-inline-btn" type="button" (click)="state.inspectRelated({ kind: 'line', id: row.transferLineId })">Tegenboeking bekijken</button> }
              } @else if (!row.ticaSettlementId) {
                <p class="fin-hint">Wil je deze boeking wijzigen of koppelen aan een tegenboeking? Maak eerst de boeking ongedaan.</p>
              }
              @if (row.classification === 'VAT' && row.vatPeriod) { <p class="fin-txd__line">{{ vatLabel(row.vatPeriod) }}</p> }
              @if (row.ticaSettlementId && row.ticaSettlementAmountEur != null) {
                <p class="fin-txd__line">Afrekening {{ row.ticaSettlementAmountEur | eur }} · bankverschil {{ row.amountEur - row.ticaSettlementAmountEur | eur }}</p>
              }
              @if (row.classificationNote) { <p class="fin-txd__line">{{ row.classificationNote }}</p> }
              @if (row.classifiedBy || row.classifiedAt) { <p class="fin-hint">Geboekt door {{ row.classifiedBy || 'onbekend' }}{{ row.classifiedAt ? ' op ' + stampShort(row.classifiedAt) : '' }}</p> }
            </section>
          }
          @case ('LINKED') {
            <section class="wk-section">
              <h3 class="wk-section__title">Gekoppeld aan</h3>
              @for (part of linkedParts(); track part.key) {
                <button class="fin-txd__part" type="button" (click)="part.open()"><span><b>@if (part.tone) { <span class="wk-dot fin-txd__dot" [class]="part.tone" aria-hidden="true"></span> }{{ part.title }}</b>@if (part.sub) { <small>{{ part.sub }}</small> }</span><span class="fin-txd__part-amount">{{ part.amountEur | eur }}</span></button>
                @for (other of part.others; track other.lineId) { <button class="wk-link fin-txd__other" type="button" (click)="state.openLine(other.lineId)">{{ other.text }} ›</button> }
              } @empty { <p class="fin-hint">{{ row.allocationLabel || 'Gekoppeld' }}</p> }
              @if (linkedParts().length) {
                <p class="fin-txd__sum" [class.is-off]="!sumMatches()">{{ sumMatches() ? 'Samen gelijk aan de transactie ' + eur(abs(row.amountEur)) + ' ✓' : 'Verschil ' + signed(sumDifference()) }}</p>
              }
            </section>
            @if (invoiceBlocks().length) {
              <!-- Every linked part with its invoice: the container payee's invoices and files (a PI too), a cost's documents; own uploads go here, outside Peppol. -->
              <section class="wk-section">
                <h3 class="wk-section__title">Factuur</h3>
                @for (block of invoiceBlocks(); track block.key) {
                  @if (block.title) { <p class="fin-txd__inv-title">{{ block.title }}</p> }
                  @for (invoice of block.rows; track invoice.key) {
                    <p class="fin-txd__line fin-txd__invoice"><span>{{ invoice.text }}</span>
                      @if (invoice.file) { <button class="wk-link" type="button" (click)="openInvoiceFile(invoice)">Bestand ↗</button> }
                      @if (invoice.fill; as fill) { <button class="wk-link" type="button" [disabled]="invoiceBusy()" (click)="fillInvoice(fill)">Gegevens invullen</button> }
                      @if (invoice.edit; as edit) { <button class="wk-link" type="button" [disabled]="invoiceBusy()" (click)="editInvoice(edit)">Aanpassen</button> }
                      @if (invoice.coverage) { <small>{{ invoice.coverage }}</small> }</p>
                  }
                  @if (block.missing || block.add) {
                    <p class="fin-txd__line fin-txd__invoice">@if (block.missing) { <span>{{ block.missing }}</span> }
                      @if (block.add) { <button class="wk-link" type="button" [disabled]="invoiceBusy() || invoiceReading()" (click)="addInvoice(block)">{{ invoiceReading() ? 'Factuur lezen…' : 'Factuur toevoegen…' }}</button> }</p>
                  }
                }
              </section>
            }
            @if (linkedOrder(); as view) {
              <section class="wk-section">
                <h3 class="wk-section__title">Container</h3>
                <button class="fin-txd__part" type="button" (click)="state.inspectRelated({ kind: 'container', id: view.order.id })"><span><b>{{ containerLine(view) }}</b><small>nog open {{ (view.reconciliation?.totals?.remainingEur ?? 0) | eur }}</small></span><app-icon name="chevron-right" [size]="14" /></button>
              </section>
            }
            @if (linkedPurchases().length) {
              <section class="wk-section">
                <h3 class="wk-section__title">Betaalbewijs</h3>
                <p class="fin-hint">Een gekoppelde banktransactie is al het bewijs; een bestand is optioneel.</p>
                @for (file of proofFiles(); track file.id) { <button class="wk-link fin-txd__file" type="button" (click)="openProof(file)"><app-icon name="document" [size]="14" />{{ file.label || file.originalFilename }}</button> }
              </section>
            }
            <section class="wk-section">
              <h3 class="wk-section__title">Geschiedenis</h3>
              <p class="fin-hint fin-txd__history">{{ record(row) }}</p>
            </section>
          }
          @default {
            @if (view() === 'containers') {
              <section class="wk-section tx-distribution">
                @if (localLoading()) { <p class="fin-hint" role="status">Containers en betalingen laden…</p> }
                @else if (localError() || localBankProblem()) {
                  <p class="fin-error" role="alert">{{ localBankProblem() || localError() }}</p>
                  @if (!localBankProblem()) { <button class="wk-link" type="button" (click)="loadLocalDocuments()">Opnieuw laden</button> }
                } @else {
                  <app-container-split [line]="row" [hint]="supplierHint()" (cancel)="closeSplit()" (done)="view.set('auto')" />
                }
              </section>
            } @else if (best(); as match) {
              <section class="wk-section">
                <h3 class="wk-section__title">Beste match @if (suggestion()?.exact) { <span class="wk-pill tone-ok">exact</span> }</h3>
                <div class="fin-txd__match">
                  <div class="fin-txd__match-head"><b>@for (run of titleRuns(match.title); track $index) {<span [class.fin-txd__whole]="run.whole">{{ run.text }}</span>}</b><button class="wk-link" type="button" (click)="openTarget(match)">Openen ›</button></div>
                  <dl class="fin-txd__compare">
                    @for (row of compareRows(); track row.label) { <div><dt>{{ row.label }}</dt><dd [class.is-ok]="row.ok">{{ row.value }}</dd></div> }
                  </dl>
                  @if (reasons().length) { <div class="fin-txd__reasons">@for (reason of reasons(); track reason) { <span class="wk-pill wk-pill--outline">{{ reason }}</span> }</div> }
                  @if (aiShown()) { <ng-container *ngTemplateOutlet="aiNote" /> }
                </div>
                @if (preview(); as change) { <ng-container *ngTemplateOutlet="whatChanges; context: { $implicit: change, target: match, row: row }" /> }
                @if (isNewTarget(match)) {
                  <details class="fin-txd__details"><summary>Details</summary><app-bank-allocation-steps [panel]="this" only="preview" /></details>
                }
              </section>
              @if (alternatives().length) {
                <section class="wk-section">
                  <h3 class="wk-section__title">Andere mogelijkheden <button class="wk-link" type="button" (click)="searchAll()">Zoek in ENROSED ›</button></h3>
                  @for (other of alternatives(); track $index) {
                    <button class="fin-txd__part" type="button" (click)="choose(other.target)"><span><b>{{ other.target.title }}</b><small>{{ other.reasons.join(' · ') }}</small></span>
                      <span class="fin-txd__part-amount">{{ amountOf(other.target) | eur }}@if (!isNewTarget(other.target)) { <small>volgt bank</small> }</span></button>
                  }
                </section>
              } @else {
                <!-- No other candidate: the steps (Factuur of uitgave, Al genoteerd, Nog te registreren) stay one click away. -->
                <section class="wk-section"><button class="wk-link" type="button" (click)="searchAll()">Zoek in ENROSED ›</button></section>
              }
            } @else {
              <section class="wk-section fin-txd__steps">
                <div class="tx-step" aria-live="polite">
                  <span>{{ reviewing() ? '2' : '1' }} / 2</span>
                  <h3>{{ reviewing() ? 'Controleer de koppeling' : 'Waar hoort dit bedrag bij?' }}</h3>
                </div>
                @if (pattern(); as hint) {
                  <p class="fin-hint fin-txd__pattern"><span>{{ hint }}</span><button class="wk-btn wk-btn--sm wk-btn--primary btn btn--primary" type="button" (click)="bookPattern(row)">Boeken</button></p>
                }
                @if (bill(); as found) {
                  <!-- A Peppol/Odoo bill as the best match: Peppol / Odoo below opens with it chosen; "Registreren en koppelen" stays his click. -->
                  <div class="fin-txd__match" style="margin-bottom: 10px">
                    <div class="fin-txd__match-head"><b>@for (run of titleRuns(found.title); track $index) {<span [class.fin-txd__whole]="run.whole">{{ run.text }}</span>}</b><span class="fin-txd__part-amount">{{ found.amountEur | eur }}</span></div>
                    @if (reasons().length) { <div class="fin-txd__reasons">@for (reason of reasons(); track reason) { <span class="wk-pill wk-pill--outline">{{ reason }}</span> }</div> }
                    @if (aiShown()) { <ng-container *ngTemplateOutlet="aiNote" /> }
                  </div>
                }
                <app-bank-allocation-steps [panel]="this" />
                @if (engineTarget(); as target) {
                  @if (enginePreview(); as change) { <ng-container *ngTemplateOutlet="whatChanges; context: { $implicit: change, target: target, row: row }" /> }
                }
              </section>
            }
          }
        }
      } @else {
        <p class="wk-empty__text fin-insp-missing">Deze transactie staat niet (meer) in de lijst.</p>
      }
    </ng-template>

    <!--
      "Wat verandert" (spec §3.6) of one target: the best match, or the one existing payment picked under
      "Al genoteerd". Rows, the switch "Betaling volgt de bank", the rest of a smaller purchase payment, the
      choice for a larger one, and "Betaling houden" when the switch is off.
    -->
    <ng-template #whatChanges let-change let-target="target" let-row="row">
      <div class="fin-txd__change">
        <h4>Wat verandert</h4>
        @let asking = surplusAsked(change, target);
        @if (!asking) {
          <div class="bank-alloc-change" role="table" aria-label="Wat verandert">
            <div class="bank-alloc-change__row bank-alloc-change__row--head" role="row"><span role="columnheader"></span><span role="columnheader">Betaling nu</span><span role="columnheader">Na koppelen</span></div>
            @for (item of change.rows; track item.label) {
              <div class="bank-alloc-change__row" role="row" [class.is-changed]="item.changed"><span role="rowheader">{{ item.label }}</span><span role="cell">{{ item.now }}</span><span role="cell">{{ item.after }}</span></div>
            }
          </div>
        }
        @if (followableFor(target)) {
          <label class="fin-switch-row"><input [class.fin-switch]="state.desk()" [class.ios-switch]="!state.desk()" type="checkbox" [checked]="follow()" [disabled]="change.mode === 'lower' && target.kind === 'purchase-existing'" (change)="follow.set($any($event.target).checked)" />
            <span><b>Betaling volgt de bank</b><small>{{ asking ? 'Kies hieronder wat er met het verschil gebeurt.' : change.followText }}</small></span></label>
        }
        @if (change.restText) { <p class="fin-hint">{{ change.restText }}</p> }
        @if (change.mode === 'higher' && target.kind === 'purchase-existing' && target.currency === 'EUR' && follow()) {
          <!-- Nothing chosen beforehand (Emre, 2026-10-16: one transfer paid three containers, 'Bedrag aanpassen' was the trap): the split first. -->
          <div class="fin-txd__radios" role="radiogroup" [attr.aria-label]="surplusQuestion(change.differenceEur)">
            <b>{{ surplusQuestion(change.differenceEur) }}</b>
            @if (state.cashRound()) {
              <label><input type="radio" name="surplus" [checked]="false" (change)="openSplit(target)" /><span>Splitsen…<small>Over containers, termijnen of transactiekosten</small></span></label>
            }
            <label><input type="radio" name="surplus" [checked]="surplus() === 'ADJUST'" (change)="surplus.set('ADJUST')" /><span>Bedrag aanpassen naar {{ eur(abs(row.amountEur)) }}</span></label>
            @if (target.hasInspectionAfspraak) { <label><input type="radio" name="surplus" [checked]="surplus() === 'INSPECTION'" (change)="surplus.set('INSPECTION')" /><span>Rest als inspectie via leverancier</span></label> }
            <label><input type="radio" name="surplus" [checked]="surplus() === 'FEE'" (change)="surplus.set('FEE')" /><span>Rest als transactiekosten<small>Bijkomende kosten van de container</small></span></label>
          </div>
        }
        @if (foreignFeeAsked(target)) {
          <!-- USD/CNY: the bank's charge in the same debit stays off the payment's euro (B2 feeEur). -->
          <label class="fin-txd__fee"><span>Waarvan transactiekosten (€) <span class="opt"></span></span>
            <input class="input num" type="text" inputmode="decimal" autocomplete="off" [value]="outgoingFeeInput()" (input)="outgoingFeeInput.set($any($event.target).value)" /></label>
          @if (outgoingFeeInvalid()) { <p class="fin-hint fin-hint--warn">De transactiekosten moeten kleiner zijn dan de transactie.</p> }
        }
        @if (!follow() && change.keepAllowed && state.cashRound()) {
          <label class="fin-txd__keep">Betaling houden, verschil {{ eur(change.differenceEur) }} als
            <select class="select" [value]="keepAs()" (change)="keepAs.set($any($event.target).value)"><option value="TRANSACTIEKOSTEN">Transactiekosten van de container</option><option value="KOERSVERSCHIL">Koersverschil</option></select></label>
        } @else if (change.blockedText || (!follow() && change.keepAllowed)) { <p class="fin-hint fin-hint--warn">{{ change.blockedText || keepOnlyEqual }}</p> }
      </div>
    </ng-template>

    <!-- Under Claude's pick: hide it for good, and what Claude was given (said once, here). -->
    <ng-template #aiNote>
      <p class="fin-hint"><button class="wk-link" type="button" [disabled]="aiDismissing()" (click)="dismissAi()">Niet juist</button></p>
      <details class="fin-txd__details"><summary>Wat ziet Claude?</summary><p class="fin-hint">{{ aiWords }}</p></details>
    </ng-template>

    <ng-template #foot>
      @if (line(); as row) {
        @switch (status()) {
          @case ('BOOKED') {
            @if (row.ticaSettlementId) { <button class="wk-btn btn" type="button" (click)="state.openTicaSettlement(row.ticaSettlementId)">TICA-afrekening ›</button> }
            @else { <button class="wk-btn btn" type="button" [disabled]="state.linking() !== null" (click)="state.unclassifyLine(row)">{{ row.classification === 'CANCELLATION' ? 'Annulatie van beide ongedaan maken' : 'Boeking ongedaan maken' }}</button> }
            <button class="wk-btn btn" type="button" [disabled]="busy() || state.linking() !== null" (click)="next()">Volgende <app-icon name="chevron-right" [size]="14"/></button>
          }
          @case ('LINKED') {
            @if (linkedPurchases().length >= 2) { <button class="wk-btn btn" type="button" [disabled]="state.linking() !== null" (click)="adjustSplit(row)">Splitsing aanpassen</button> }
            <button class="wk-btn wk-btn--danger btn" type="button" [disabled]="state.linking() !== null" (click)="state.unlinkLine(row)">Koppeling losmaken</button>
            <button class="wk-btn btn" type="button" (click)="openLinked(row)">Openen</button>
          }
          @default {
            @if (view() === 'containers') {
              @if (splitter(); as split) { <ng-container [ngTemplateOutlet]="split.actions()" /> }
              @else { <button type="button" class="btn wk-btn" (click)="closeSplit()">Annuleren</button> }
            } @else if (best(); as match) {
              <button class="wk-btn wk-btn--primary btn btn--primary" type="button" [disabled]="!canLinkBest()" (click)="linkBest(row, match)">{{ state.linking() === row.id ? 'Koppelen…' : primaryLabel() }}</button>
              <button class="wk-btn btn" type="button" [disabled]="busy() || state.linking() !== null" (click)="next()">Volgende <app-icon name="chevron-right" [size]="14"/></button>
            } @else {
              @if (!engineTarget() && (reviewing() || localBankProblem() || localError() || receivedError()) && allocationBlockedReason(); as reason) { <p class="fin-txd__reason" role="status">{{ reason }}</p> }
              <button class="wk-btn wk-btn--primary btn btn--primary" type="button" [disabled]="engineTarget() ? !canLinkEngine() : !allocationReady()" (click)="submitEngine(row)">{{ engineTarget() ? (state.linking() === row.id ? 'Koppelen…' : enginePreview()?.primaryLabel ?? 'Koppelen') : allocationActionLabel() }}</button>
              <button class="wk-btn btn" type="button" [disabled]="busy() || state.linking() !== null" (click)="next()">Volgende <app-icon name="chevron-right" [size]="14"/></button>
            }
          }
        }
      }
    </ng-template>
  `,
})
export class TransactionDetail extends BankMovementPanel {
  /** The cleaned reference above the raw one, only when cleaning changed something: a clean reference is not read twice. */
  cleanSub(row: BankStatementLine): string {
    const sub = this.textOf(row).sub;
    return sub && sub !== (row.reference ?? '').replace(/\s+/g, ' ').trim() ? sub : '';
  }
  private readonly injector = inject(Injector);
  private readonly purchases = inject(SourcingApi);
  private readonly matching = inject(BankMatchState);
  readonly lineId = input.required<number>();
  readonly inline = input(false);
  readonly splitter = viewChild(ContainerSplit);
  private readonly detail = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly reviewing = computed(() => {
    switch (this.allocationStep()) {
      case 'documents': return !!this.localSelectedKey();
      case 'new': return !!this.receivedSelectedId() || !!this.receivedPreview();
      case 'payments': return this.allocationMode() === 'expense' ? !!this.outgoingSelected().length : !!this.choice();
    }
  });
  /** Zoek in mail (provided by CostsPage; absent elsewhere). */
  readonly mail = inject(MailInvoiceState, { optional: true });
  /** The words for the open outgoing transaction; none (and no button) without a mailbox or a name. */
  readonly mailWords = computed(() => {
    const row = this.selected();
    return row && row.amountEur < 0 && this.mail?.available() ? this.mail.lineWords(row) : [];
  });
  readonly mailSearching = computed(() => { const row = this.selected(); return !!row && this.mail?.entry(`line:${row.id}`)?.status === 'searching'; });
  searchMail(row: { id: number }): void {
    const line = this.selected();
    if (line && line.id === row.id) void this.mail?.searchLine(line);
  }

  /** The list the detail was opened from, for "Transactie {i} van {n} te koppelen" and J / K. */
  readonly order = input<readonly number[]>([]);

  readonly view = signal<View>('auto');
  readonly follow = signal(true);
  /** "Betaling houden, verschil als …" of a purchase payment: Transactiekosten of the container or Koersverschil (never a company Bankkosten as well). */
  readonly keepAs = signal<KeepAs>('TRANSACTIEKOSTEN');
  /** A larger transaction on a purchase payment: nothing chosen beforehand (null), the link waits for the answer. */
  readonly surplus = signal<'ADJUST' | 'INSPECTION' | 'FEE' | null>(null);
  /** "Splitsen…" chosen as that answer: the split starts on this payment's container and payment. */
  readonly splitFrom = signal<{ orderId: number; paymentId?: number; termKey?: string } | null>(null);
  readonly surplusQuestion = surplusQuestion;
  /** Another candidate picked under "Andere mogelijkheden"; the best match otherwise. */
  readonly chosen = signal<LinkTarget | null>(null);
  readonly proofFiles = signal<PurchaseDocument[]>([]);
  readonly keepOnlyEqual = 'Betaling houden kan alleen als de bedragen gelijk zijn (± € 0,02).';
  readonly serverPending = SERVER_PENDING;

  readonly line = computed(() => this.state.bankStatements().find((row) => row.id === this.lineId()) ?? null);
  readonly mailLine = signal<number | null>(null);
  readonly mailContext = computed(() => this.bankMailContext(this.line()!));
  /** "Wat is dit?" is offered on a line whose bank text says little, and on one still to link that no rule or AI match places. */
  readonly explainOffered = computed(() => { const row = this.line(); return !!row && (this.status() === 'OPEN' || crypticLine(row)); });
  readonly suggestion = computed<LineSuggestion | undefined>(() => { const row = this.line(); return row ? this.suggestionOf(row) : undefined; });
  readonly status = computed(() => { const row = this.line(); return row ? lineStatus(row, this.suggestion()) : 'OPEN'; });
  /** The best match to link with one button: a document, term or payment (never a cost pattern: that one registers a cost). */
  readonly best = computed<LinkTarget | null>(() => {
    if (this.view() === 'search' || this.status() !== 'SUGGESTED') return null;
    const chosen = this.chosen();
    if (chosen) return this.enriched(chosen);
    const target = this.suggestion()?.target;
    return target && isLinkTarget(target) ? this.enriched(target) : null;
  });
  readonly reasons = computed(() => {
    const chosen = this.chosen();
    if (!chosen) return this.suggestion()?.reasons ?? [];
    return this.suggestion()?.others.find((other) => other.target === chosen)?.reasons ?? [];
  });
  readonly alternatives = computed(() => {
    const suggestion = this.suggestion();
    if (!suggestion || !isLinkTarget(suggestion.target)) return suggestion?.others ?? [];
    const all = [{ target: suggestion.target, reasons: suggestion.reasons }, ...suggestion.others];
    const best = this.chosen() ?? suggestion.target;
    return all.filter((row) => row.target !== best).slice(0, 3);
  });
  /** A Peppol/Odoo bill as the best match (never linked from a list): above the steps, which open on Peppol / Odoo with it chosen. */
  readonly bill = computed<OdooBill | null>(() => { const target = this.suggestion()?.target; return target?.kind === 'odoo-bill' ? target : null; });
  /** Claude's pick is the match on screen (nothing else chosen under "Andere mogelijkheden"): "Niet juist" and "Wat ziet Claude?" go with it. */
  readonly aiShown = computed(() => this.suggestion()?.source === 'ai' && !this.chosen());
  readonly aiDismissing = signal(false);
  readonly aiWords = 'Claude krijgt van deze transactie de dag, de naam van de tegenpartij en de mededeling (zonder rekening- en kaartnummers), '
    + 'en van de mogelijke documenten de soort, de naam, het nummer en de datum. Geen bedragen. Claude koppelt niets.';
  /** The line and bill the steps were opened on, so a bill is chosen once and his own tab choice stays. */
  private billChosen = '';
  /**
   * A cost pattern or a container's Transactiekosten: the hint above the three ways, booked with one button
   * ("Kost · Telefoon & internet · zoals de vorige 3 keer", "Transactiekosten · PO-2026-005 (Yunnan Pubei)"). The
   * Transactiekosten card says the latter itself where it shows ('Factuur of uitgave', no own document chosen) and
   * offers that container: only there the hint steps aside.
   */
  readonly pattern = computed(() => {
    const target = this.suggestion()?.target;
    if (target?.kind === 'cost-pattern') return target.label;
    if (target?.kind !== 'container-fee') return null;
    const cardShown = this.allocationStep() === 'documents' && !this.localDocument();
    return cardShown && this.feeCardState()?.book?.orderId === target.orderId ? null : target.label;
  });
  /**
   * "Transactiekosten" at the top of 'Factuur of uitgave' (Emre, 2026-10-20): an open charge (feeLike) with the
   * transfer it belongs to (pairedTransfer; KBC books each foreign transfer's fee as its own line the same day). Its
   * transfer pays one container, or the line's suggestion names one (the list's 'Boeken'): "Bij {container} boeken";
   * otherwise "Container kiezen…", the transfer's containers (else those its best match points at) leading. Both,
   * and "Algemene bankkost", open Boeken als on Bankkosten: he books there with Boeken, never in one click. Not on
   * money in, a linked or booked line, or no charge.
   */
  private readonly feeCardState = computed<FeeCard | null>(() => {
    const row = this.line();
    if (!row || allocatedLine(row) || !feeLike(row)) return null;
    const payments = this.state.payments();
    const lines = this.state.bankStatements().filter((line) => this.state.officialBankLine(line) && !this.state.archivedBankLine(line));
    const transfer = pairedTransfer(row, lines, (line) => this.state.lineDay(line), (key) => this.state.canonicalAccount(key), payments);
    const target = this.suggestion()?.target;
    const suggested = target?.kind === 'container-fee' ? target.orderId : null;
    if (!transfer) return { text: 'Hoort deze kost bij een container?', book: suggested !== null ? this.feeBook(suggested) : null, first: [] };
    const text = `Bij de overschrijving aan ${this.titleOf(transfer)} · ${signedMoney(transfer.amountEur)} · ${dayMonth(this.state.lineDay(transfer))}`;
    const linked = linkedContainers(transfer.id, payments);
    const one = linked.length === 1 ? linked[0] : suggested;
    return { text, book: one !== null ? this.feeBook(one) : null, first: linked.length ? linked : suggestedContainers(this.suggestionOf(transfer)) };
  });
  /** "Bij {container} boeken" on a container Boeken als can pick (non-concept, not archived); else none: "Container kiezen…". */
  private feeBook(orderId: number): FeeCard['book'] {
    const order = this.state.purchaseViews().find((view) => view.order.id === orderId)?.order;
    return order && order.status !== 'CONCEPT' && !order.archivedAt ? { orderId, label: `Bij ${containerName(order)} boeken` } : null;
  }
  override feeCard(): FeeCard | null { return this.feeCardState(); }
  override openFeeBooking(where: 'COMPANY' | 'CONTAINER', orderId: number | null): void {
    const row = this.line(), card = this.feeCardState();
    if (!row || !card) return;
    this.state.openBookAsFee(row, { where, orderId: where === 'CONTAINER' ? orderId : null, first: where === 'CONTAINER' ? card.first : [] });
  }
  readonly preview = computed(() => {
    const row = this.line(), target = this.best();
    if (!row || !target) return null;
    // A new term books its fee and euro inspection (Details) as payments of their own: its Bedrag is the rest (termParts).
    const term = target.kind === 'term-new';
    return changePreview(target, { amountEur: row.amountEur, day: this.state.lineDay(row), accountLabel: this.accountName(row.account) },
      this.effectiveFollow(target), this.keepAs(), this.surplus() ?? 'ADJUST', term ? this.purchaseFee() : this.feeFor(target),
      term && target.payable.payee === 'SUPPLIER' && this.purchaseCurrency() === 'EUR' ? this.purchaseInspection() : null);
  });
  /** 'Waarvan transactiekosten (€)' counts for a USD/CNY purchase payment that follows the bank (a euro one takes "Rest als transactiekosten"). */
  foreignFeeAsked(target: LinkTarget): boolean { return target.kind === 'purchase-existing' && target.currency !== 'EUR' && this.follow(); }
  private feeFor(target: LinkTarget): number | null { return this.foreignFeeAsked(target) && !this.outgoingFeeInvalid() ? this.outgoingFee() : null; }
  /** The switch as the server can carry it out: an existing cost payment or receipt follows the bank only from the 2026-10-16 round on (linkLine's rule). */
  private effectiveFollow(target: LinkTarget): boolean {
    return this.follow() && (target.kind === 'purchase-existing' || this.state.cashRound());
  }
  /** Follow the bank can be switched for an existing payment (cost and receipt only when the server knows it). */
  followableFor(target: LinkTarget | null): boolean {
    return !!target && (target.kind === 'purchase-existing' || ((target.kind === 'cost-existing' || target.kind === 'sales-existing') && this.state.cashRound()));
  }
  readonly primaryLabel = computed(() => this.preview()?.primaryLabel ?? 'Koppelen');
  /** What may be linked as the preview stands (the best match and "Al genoteerd" alike). */
  private linkAllowed(target: LinkTarget, preview: ChangePreview): boolean {
    if (this.state.linking() !== null || preview.blockedText || this.surplusAsked(preview, target)) return false;
    if (this.foreignFeeAsked(target) && this.outgoingFeeInvalid()) return false;
    if (!this.state.cashRound() && (target.kind === 'cost-existing' || target.kind === 'sales-existing') && preview.mode !== 'equal') return false;
    if (!this.state.cashRound() && target.kind === 'purchase-existing' && !this.follow() && preview.mode !== 'equal') return false;
    return true;
  }
  readonly canLinkBest = computed(() => {
    const target = this.best(), preview = this.preview(), row = this.line();
    if (!target || !preview || !row || !this.linkAllowed(target, preview)) return false;
    if (this.isNewTarget(target)) return this.localDocument()?.key === this.targetKey(target) && this.canLinkLocal();
    return true;
  });
  readonly compareRows = computed(() => {
    const target = this.best(), row = this.line();
    if (!target || !row) return [];
    const rows: { label: string; value: string; ok?: boolean }[] = [];
    const line = Math.abs(row.amountEur);
    if (target.kind === 'term-new') {
      rows.push({ label: 'Afspraak termijn', value: euro.format(target.payable.plannedEur) });
      if (target.payable.paidEur) rows.push({ label: 'Al betaald', value: euro.format(target.payable.paidEur) });
      const view = this.state.purchaseViews().find((item) => item.order.id === target.orderId);
      const invoice = target.payable.invoiceNumber ? view?.invoices?.find((item) => item.number === target.payable.invoiceNumber) : undefined;
      if (target.payable.invoiceNumber) rows.push({ label: 'Factuur', value: invoice ? `${invoice.number} · ${euro.format(invoice.amountEur ?? invoice.amount)}` : target.payable.invoiceNumber });
    } else if (target.kind === 'cost-new' || target.kind === 'sales-new') {
      rows.push({ label: target.kind === 'cost-new' ? 'Nog open op de kost' : 'Nog open op de factuur', value: euro.format(target.openEur) });
    } else {
      rows.push({ label: 'Betaling', value: `${euro.format(target.amountEur)} op ${dayMonth(target.kind === 'sales-existing' ? target.receivedOn : target.paidOn)}` });
    }
    const other = this.amountOf(target);
    rows.push({ label: 'Deze transactie', value: euro.format(line) });
    const difference = (cents(line) - cents(other)) / 100;
    rows.push({ label: 'Verschil', value: signedMoney(difference) + (Math.abs(cents(difference)) <= 2 ? ' ✓' : ''), ok: Math.abs(cents(difference)) <= 2 });
    return rows;
  });
  /**
   * A single existing payment chosen in "Al genoteerd" (Te koppelen): it follows the bank too, through the best
   * match's "Wat verandert" and call (§3.6). A purchase payment goes this way as one payment alone; round 2's own
   * table stays for what §3.6 does not cover: a USD/CNY part named in its own currency, the goods with their inspection.
   */
  readonly engineTarget = computed<LinkTarget | null>(() => {
    if (this.allocationStep() !== 'payments') return null;
    if (this.allocationMode() === 'sales') {
      const choice = this.choice();
      if (!choice?.existingPaymentId) return null;
      const payment = this.state.incomingPayments().find((row) => row.id === choice.existingPaymentId);
      return payment ? { kind: 'sales-existing', salesOrderId: choice.salesOrderId, paymentId: payment.id, title: `Factuur ${choice.number}`, amountEur: Math.abs(payment.amountEur),
        receivedOn: payment.receivedAt.slice(0, 10), account: payment.bankAccount ? this.accountName(payment.bankAccount) : null } : null;
    }
    const chosen = this.chosenOutgoing();
    if (chosen.length !== 1) return null;
    if (chosen[0].kind === 'purchase') return this.purchaseEngineTarget(chosen[0].id);
    const cost = this.state.costs().find((row) => row.id === chosen[0].ownerId);
    const payment = cost?.payments?.find((row) => row.id === chosen[0].id);
    return cost && payment ? { kind: 'cost-existing', costId: cost.id!, costPaymentId: payment.id!, title: `Kost · ${cost.description}`, amountEur: Math.abs(payment.amountEur),
      paidOn: payment.paidOn, account: payment.account ? this.accountName(payment.account) : null, proofCount: this.state.attachmentsFor(cost.id).length } : null;
  });
  readonly enginePreview = computed(() => {
    const row = this.line(), target = this.engineTarget();
    return row && target ? changePreview(target, { amountEur: row.amountEur, day: this.state.lineDay(row), accountLabel: this.accountName(row.account) },
      this.effectiveFollow(target), this.keepAs(), this.surplus() ?? 'ADJUST', this.feeFor(target)) : null;
  });
  readonly canLinkEngine = computed(() => {
    const target = this.engineTarget(), preview = this.enginePreview();
    return !!target && !!preview && this.linkAllowed(target, preview);
  });
  /** Which existing payment the engine shows: another one starts again from "Betaling volgt de bank" (as choose() does). */
  private readonly engineKey = computed(() => {
    const target = this.engineTarget();
    if (!target) return '';
    return target.kind === 'purchase-existing' || target.kind === 'sales-existing' ? `${target.kind}:${target.paymentId}`
      : target.kind === 'cost-existing' ? `${target.kind}:${target.costPaymentId}` : target.kind;
  });
  /** Round 2's own surplus choices and table step aside while the detail shows §3.6 for the chosen payment. */
  override ownsChange(): boolean { return this.engineTarget()?.kind === 'purchase-existing'; }
  /** One purchase payment as the best match would have it (bank-suggestions' target, enriched the same way). */
  private purchaseEngineTarget(paymentId: number): LinkTarget | null {
    const part = this.outgoingPart();
    if (!part || part.row.id !== paymentId || part.withIds.length || part.refused || (part.foreign && this.outgoingForeignInput().trim())) return null;
    const payment = this.state.payments().find((row) => row.id === paymentId);
    if (!payment) return null;
    const order = containerName({ id: payment.orderId, number: payment.orderNumber, alias: payment.orderAlias });
    const groupSize = payment.groupId != null ? this.state.payments().filter((row) => row.groupId === payment.groupId).length : 1;
    return this.enriched({ kind: 'purchase-existing', orderId: payment.orderId, paymentId: payment.id, title: `Inkoop · ${order}${payment.label ? ' · ' + payment.label : ''}`,
      amountEur: payment.amountEur, paidOn: payment.paidOn, currency: payment.currency ?? 'EUR', amount: payment.amount ?? payment.amountEur, account: null, proofCount: 0,
      hasInspectionAfspraak: false, groupSize });
  }

  /* ---- linked */
  readonly linkedPurchases = computed(() => { const row = this.line(); return row ? this.state.payments().filter((payment) => payment.bankStatementLineId === row.id) : []; });
  readonly linkedParts = computed<LinkedPart[]>(() => {
    const row = this.line();
    if (!row) return [];
    const parts: LinkedPart[] = [];
    for (const payment of this.linkedPurchases()) {
      const group = payment.groupId != null ? this.state.payments().filter((item) => item.groupId === payment.groupId).sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id) : [];
      const index = group.findIndex((item) => item.id === payment.id);
      const payee = PAYEE_LABEL[payment.payee ?? 'SUPPLIER'];
      const label = (payment.label ?? '').trim();
      // Who got what first ('Leverancier · 1/3 bij bestelling', 'Transactiekosten'), the container under it; never the payee twice.
      const what = label === 'Transactiekosten' ? label : label && label.toLocaleLowerCase('nl-BE') !== payee.toLocaleLowerCase('nl-BE') ? `${payee} · ${label}` : payee;
      parts.push({ key: `p${payment.id}`, amountEur: payment.amountEur, open: () => this.state.inspectRelated({ kind: 'container', id: payment.orderId }),
        tone: PAYEE_TONE[payment.payee ?? 'SUPPLIER'], title: what,
        sub: group.length > 1 ? `${this.orderName(payment)} · deel ${index + 1} van ${group.length}` : this.orderName(payment),
        others: group.filter((item) => item.id !== payment.id && item.bankStatementLineId != null).map((item) => {
          const other = this.state.bankStatements().find((line) => line.id === item.bankStatementLineId);
          return { lineId: item.bankStatementLineId!, text: `andere delen: ${other ? this.accountName(other.account) : 'op de bank'} ${ddmm(item.paidOn)} ${euro.format(item.amountEur)}` };
        }) });
    }
    for (const cost of this.state.costs()) {
      const payments = (cost.payments ?? []).filter((payment) => payment.bankStatementLineId === row.id);
      for (const payment of payments) parts.push({ key: `c${payment.id}`, title: `Kost · ${cost.description}`, sub: cost.party, amountEur: payment.amountEur, others: [],
        open: () => this.state.inspectRelated({ kind: 'cost', id: cost.id! }) });
      if (!payments.length && cost.bankStatementLineId === row.id) parts.push({ key: `k${cost.id}`, title: `Kost · ${cost.description}`, sub: cost.party, amountEur: cost.cashTotalEur ?? 0, others: [],
        open: () => this.state.inspectRelated({ kind: 'cost', id: cost.id! }) });
    }
    if (row.salesOrderId) {
      const view = this.state.salesOrders().find((item) => item.order.id === row.salesOrderId);
      parts.push({ key: `s${row.salesOrderId}`, title: `Factuur ${view?.order.number ?? '#' + row.salesOrderId}`, sub: view ? this.customerName(view.order.customerId) : null,
        amountEur: Math.abs(row.allocatedAmountEur ?? row.amountEur), others: [], open: () => this.state.openInvoice(row.salesOrderId!) });
    }
    return parts;
  });
  private readonly partsCents = computed(() => this.linkedParts().reduce((sum, part) => sum + cents(Math.abs(part.amountEur)), 0));
  readonly sumMatches = computed(() => { const row = this.line(); return !!row && Math.abs(this.partsCents() - Math.abs(cents(row.amountEur))) <= 2; });
  readonly sumDifference = computed(() => { const row = this.line(); return row ? (Math.abs(cents(row.amountEur)) - this.partsCents()) / 100 : 0; });
  /** The one container the line paid (several: none, each part opens its own). */
  readonly linkedOrder = computed(() => {
    const orders = [...new Set(this.linkedPurchases().map((payment) => payment.orderId))];
    return orders.length === 1 ? this.state.purchaseViews().find((view) => view.order.id === orders[0]) ?? null : null;
  });
  /**
   * "Factuur" of a linked line, one block per part: the sales invoice; per
   * container and payee its invoices (the primary with round 2's "Geldt voor
   * alle betalingen van …") and its files without data, a PI too; per cost
   * its documents. An inspection is via the supplier only on this line beside
   * the goods (viaSupplier, the server's rule) and then has no block of its
   * own: the goods' invoice is it, never shown twice. A lab fee in its own
   * transfer keeps its own invoice.
   */
  readonly invoiceBlocks = computed<InvoiceBlock[]>(() => {
    const row = this.line();
    if (!row) return [];
    const blocks: InvoiceBlock[] = [];
    if (row.salesOrderId) {
      const view = this.state.salesOrders().find((item) => item.order.id === row.salesOrderId);
      if (view) blocks.push({ key: `s${row.salesOrderId}`, title: null, missing: null, add: null, rows: [{ key: 'sales', coverage: null, file: null, fill: null,
        text: `Factuur ${view.order.number} · ${euro.format(view.paymentSummary?.invoiceTotalEur ?? view.priced?.totals?.totalInclVat ?? 0)}` }] });
    }
    const linked = this.linkedPurchases();
    for (const orderId of new Set(linked.map((payment) => payment.orderId))) {
      const view = this.state.purchaseViews().find((item) => item.order.id === orderId);
      if (!view) continue;
      const ofOrder = linked.filter((payment) => payment.orderId === orderId);
      const payees = [...new Set(ofOrder.map((payment) => payment.payee ?? 'SUPPLIER'))];
      for (const payee of payees) {
        const via = payee === 'SEPARATE' && ofOrder.some((payment) => payment.payee === 'SEPARATE' && viaSupplier(payment, ofOrder, view.order.inspectionViaSupplier));
        const found = payeeInvoices(view, payee, via);
        if (found.viaSupplier && payees.includes('SUPPLIER')) continue;
        const branch = this.state.containerTree(view).find((item) => item.payee === payee);
        const nodes = branch ? [...branch.terms.flatMap((term) => term.payments), ...branch.payments] : [];
        const rows: InvoiceRow[] = found.invoices.map((invoice, index) => ({ key: `i${invoice.id}`, text: invoiceLine(invoice), fill: null, edit: { orderId, invoice },
          file: invoice.documentId != null ? { orderId, documentId: invoice.documentId, name: invoice.documentName || invoice.number } : null,
          coverage: found.viaSupplier ? 'via de leverancier' : index > 0 ? 'extra factuur' : invoice.paymentIds !== undefined
            ? invoiceCoverage(invoice, nodes.map((node) => ({ parts: node.parts.length ? node.parts : [{ id: node.id }] })), PAYEE_LABEL[payee]).text : null }));
        for (const file of found.files) rows.push({ key: `f${file.documentId}`, text: invoiceFileText(file), coverage: null,
          file: { orderId, documentId: file.documentId, name: file.originalFilename }, fill: { orderId, file } });
        blocks.push({ key: `p${orderId}:${payee}`, title: `${containerName(view.order)} · ${PAYEE_LABEL[payee]}`, rows,
          missing: found.missing ? 'Nog geen factuur' : null, add: { orderId, payee: found.viaSupplier ? 'SUPPLIER' : payee } });
      }
    }
    for (const cost of this.state.costs()) {
      if (cost.id == null || (cost.bankStatementLineId !== row.id && !(cost.payments ?? []).some((payment) => payment.bankStatementLineId === row.id))) continue;
      const files = this.state.attachmentsFor(cost.id);
      blocks.push({ key: `c${cost.id}`, title: `Kost · ${cost.description}`, missing: files.length ? null : 'Nog geen factuur of bon', add: { costId: cost.id },
        rows: files.map((asset) => ({ key: `a${asset.id}`, text: asset.name || asset.originalFilename, coverage: null, file: { asset }, fill: null })) });
    }
    return blocks.length > 1 ? blocks : blocks.map((block) => ({ ...block, title: null }));
  });

  /* ---- "Factuur toevoegen…" / "Gegevens invullen" at the transaction (outside Peppol) */
  /** The container payee whose invoice the hosted Inkoop sheet is adding (purchase-editor's `invoicing`). */
  readonly invoicing = signal<{ orderId: number; action: InvoiceSheetAction } | null>(null);
  readonly invoiceBusy = signal(false);
  readonly invoicingView = computed(() => { const open = this.invoicing(); return open ? this.state.purchaseViews().find((view) => view.order.id === open.orderId) ?? null : null; });
  /** The Afspraak per payee for the sheet's comparison; Bijkomende kosten have none. */
  readonly invoicingAgreed = computed<Partial<Record<Payee, number | null>>>(() => agreedByPayee(this.invoicingView()));
  /** An invoice's euro at the container rate (the transport rate for Douane & transport), as purchase-editor's invoiceEurOf. */
  readonly invoiceEurOf = (amount: number, currency: Currency, payee: Payee): number => invoiceEurAt(this.invoicingView()?.order, amount, currency, payee);
  /** "Factuur toevoegen…": the invoice sheet for a container payee, the file dialog for a cost (its documents in the library). */
  addInvoice(block: InvoiceBlock): void {
    const add = block.add;
    if (!add || this.invoiceBusy() || this.invoiceReading()) return;
    if ('costId' in add) void this.state.pickFiles().then((files) => this.state.attach(add.costId, files));
    /* With reading (2026-12-10): the file first, read, then the sheet prefilled; without a file the sheet as before. */
    else if (this.reading?.available()) void this.state.pickFiles('application/pdf,image/*').then((files) => this.addInvoiceWith(block, files));
    else this.invoicing.set({ orderId: add.orderId, action: { payee: add.payee } });
  }
  /** A container payee's "Factuur toevoegen…" with a file (picked or dropped): read, then the sheet with what it says. */
  async addInvoiceWith(block: InvoiceBlock, files: readonly File[]): Promise<void> {
    const add = block.add;
    if (!add || 'costId' in add) return;
    const file = files[0];
    if (!file || !this.reading) { this.invoicing.set({ orderId: add.orderId, action: { payee: add.payee } }); return; }
    this.invoiceReading.set(true);
    try { this.invoicing.set({ orderId: add.orderId, action: await this.reading.readContainerFile(file, add.payee) }); }
    finally { this.invoiceReading.set(false); }
  }
  /** "Factuur lezen…" on the link while a picked container invoice is read. */
  readonly invoiceReading = signal(false);

  /* ---- a read invoice of this transaction (2026-12-10) */
  readonly aiReads = AI_READS;
  /** The recommendation for this transaction, while it is open (not linked or booked; a pending "koppelen" stays until it is linked). */
  readonly advice = computed<LineAdvice | null>(() => {
    const tip = this.reading?.adviceFor(this.lineId()) ?? null;
    return tip && (tip.linking || (this.status() !== 'LINKED' && this.status() !== 'BOOKED')) ? tip : null;
  });
  adviceTitle(tip: LineAdvice): string {
    const proposal = tip.proposal;
    if (tip.kind === 'existing') return `Deze factuur staat al als kost: ${proposal.duplicate?.description || proposal.duplicate?.reference || 'kost'}`;
    const container = proposal.container;
    const who = proposal.supplier?.name ?? (container?.payee === 'SUPPLIER' ? container.supplier : null) ?? proposal.partyName;
    return `Dit lijkt een factuur${who ? ' van ' + who : ''} voor ${container?.orderNumber ?? 'een container'}`;
  }
  /** The proposal's warnings about this transaction: its own amount against the invoice's. */
  adviceWarnings(tip: LineAdvice, row: BankStatementLine): string[] {
    const total = tip.proposal.totalEur;
    const own = tip.proposal.warnings.filter((warning) => !warning.startsWith('Factuur €'));
    return total !== null && Math.abs(cents(total) - cents(Math.abs(row.amountEur))) > 2 ? [...own, `Factuur ${euro.format(total)} — transactie ${euro.format(Math.abs(row.amountEur))}`] : own;
  }
  /** The container term this transaction most likely pays: an open part of the likely payee, the one of the line's amount first. */
  adviceTarget(tip: LineAdvice, row: BankStatementLine): BankAllocationTarget | null {
    const parts = tip.proposal.container?.parts ?? [];
    const payee = tip.proposal.container?.payee;
    const exact = parts.find((part) => Math.abs(cents(part.remainingEur) - cents(Math.abs(row.amountEur))) <= 2);
    const part = exact ?? parts.find((item) => item.payee === payee) ?? parts[0];
    return part ? this.localDocuments().find((document) => document.key === part.key) ?? null : null;
  }
  /** "Als containerbetaling koppelen": that term chosen in the steps (its preview and Koppelen in the foot); the file waits for the link. */
  adviceLink(tip: LineAdvice, target: BankAllocationTarget): void {
    if (this.busy()) return;
    this.view.set('search');
    this.setAllocationStep('documents');
    this.chooseLocalDocument(target);
    this.reading?.advice.set({ ...tip, linking: true });
  }
  /** No open term: the invoice goes onto the container only, prefilled. */
  adviceInvoiceOnly(tip: LineAdvice): void {
    const container = tip.proposal.container;
    if (!container || !this.reading) return;
    this.invoicing.set({ orderId: container.orderId, action: this.reading.containerAction(tip.proposal, tip.files[0] ?? null, container.payee,
      { fileName: tip.fileName, reasons: tip.proposal.reasons, warnings: tip.proposal.warnings }) });
    this.reading.advice.set(null);
  }
  /** "Die kost koppelen": the file goes onto that cost, and the cost is linked through the existing step when it can be. */
  async adviceLinkCost(tip: LineAdvice, row: BankStatementLine): Promise<void> {
    const cost = tip.proposal.duplicate;
    if (!cost?.id || this.busy()) return;
    this.reading?.advice.set(null);
    void this.state.attach(cost.id, tip.files);
    const target = this.localDocuments().find((document) => document.key === `cost:${cost.id}`);
    if (!target || this.selected()?.id !== row.id) return;
    this.view.set('search');
    this.setAllocationStep('documents');
    this.chooseLocalDocument(target);
    if (this.canLinkLocal()) await this.linkLocalDocument();
  }
  adviceAsCost(tip: LineAdvice, row: BankStatementLine): void {
    this.reading?.advice.set(null);
    this.reading?.openCostOnLine(tip.proposal, row, tip.files, tip.fileName);
  }
  dismissAdvice(): void { this.reading?.advice.set(null); }

  /* ---- a file dropped on the transaction (desk) */
  readonly detailDropping = signal(false);
  /** An open outgoing transaction takes its own invoice; a linked one with one part takes that part's invoice. */
  private readonly dropKind = computed<'own' | 'block' | null>(() => {
    const row = this.line();
    if (!row) return null;
    const status = this.status();
    if (status !== 'LINKED' && status !== 'BOOKED') return row.amountEur < 0 ? 'own' : null;
    return status === 'LINKED' && this.invoiceBlocks().filter((block) => !!block.add).length === 1 ? 'block' : null;
  });
  readonly dropText = computed(() => this.dropKind() === 'own'
    ? (this.reading?.available() ? 'Laat los: AI leest de factuur van deze transactie' : 'Laat los om de factuur bij deze transactie te boeken')
    : 'Laat los om de factuur toe te voegen');
  detailDragOver(event: DragEvent): void {
    if (!this.dropKind() || !event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    this.detailDropping.set(true);
  }
  detailDragLeave(event: DragEvent): void {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !(event.currentTarget as HTMLElement).contains(next)) this.detailDropping.set(false);
  }
  detailDrop(event: DragEvent): void {
    this.detailDropping.set(false);
    const kind = this.dropKind(), row = this.line();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!kind || !row || !files.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (kind === 'own') {
      if (this.busy() || this.ownReading()) return;
      if (this.reading) void this.reading.readForLine(row, files);
      else this.state.openCostFromBank(row, {}, files);
      return;
    }
    const block = this.invoiceBlocks().find((item) => !!item.add);
    const add = block?.add;
    if (!block || !add) return;
    if ('costId' in add) void this.state.attach(add.costId, files);
    else void this.addInvoiceWith(block, files);
  }
  /** "Gegevens invullen" on an invoice file without data (a PI): it becomes the invoice with data, its file kept. */
  fillInvoice(fill: { orderId: number; file: PurchaseInvoiceFile }): void {
    if (!this.invoiceBusy()) this.invoicing.set({ orderId: fill.orderId, action: { payee: fill.file.payee, file: fill.file } });
  }
  /** "Aanpassen" on an invoice with data: the same sheet on that invoice (PUT), so the CI corrects the PI's data instead of adding a second. */
  editInvoice(edit: { orderId: number; invoice: PurchaseInvoice }): void {
    if (!this.invoiceBusy()) this.invoicing.set({ orderId: edit.orderId, action: { payee: edit.invoice.payee, invoice: edit.invoice } });
  }
  openInvoiceFile(row: InvoiceRow): void {
    const file = row.file;
    if (!file) return;
    if ('asset' in file) void this.state.openAttachment(file.asset);
    else void this.state.openPurchaseFile(file.orderId, file.documentId, file.name);
  }
  closeInvoice(): void { if (!this.invoiceBusy()) this.invoicing.set(null); }
  /** As purchase-editor's submitInvoice: a new file goes up once (a retry reuses it), then the invoice; the containers reload. */
  async submitInvoice(submission: InvoiceSheetSubmit): Promise<void> {
    const open = this.invoicing();
    if (!open || this.invoiceBusy()) return;
    const orderId = open.orderId;
    this.invoiceBusy.set(true);
    try {
      await saveContainerInvoice(this.purchases, orderId, submission, (doc) =>
        this.invoicing.update((current) => current ? { ...current, action: { ...current.action, documentId: doc.id, documentName: doc.originalFilename } } : current));
      this.invoicing.set(null);
      this.ui.toast('Factuur bewaard', 'ok');
      await this.state.reload(['containers']);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Factuur bewaren mislukt'), 'err');
    } finally {
      this.invoiceBusy.set(false);
    }
  }

  /* ---- position in the list it came from */
  readonly position = computed(() => {
    const order = this.order(), index = order.indexOf(this.lineId());
    return index < 0 || order.length < 2 ? null : { index, total: order.length };
  });
  readonly positionText = computed(() => {
    const pos = this.position();
    return pos ? `Transactie ${pos.index + 1} van ${pos.total}${this.state.location().link === 'unlinked' ? ' te koppelen' : ''}` : 'Transactie';
  });

  /**
   * Where a container split starts: the payment 'Splitsen…' was chosen
   * for, else the best match's container on its payment or term,
   * else the counterparty's supplier.
   */
  readonly supplierHint = computed(() => {
    const counterparty = this.line()?.counterparty ?? '';
    const from = this.splitFrom();
    if (from) return { ...from, counterparty };
    const target = this.suggestion()?.target;
    if (target?.kind === 'purchase-existing') return { orderId: target.orderId, paymentId: target.paymentId, counterparty };
    if (target?.kind === 'term-new') return { orderId: target.orderId, termKey: target.payable.key, counterparty };
    return { orderId: null, counterparty };
  });
  /** A larger transaction on one euro purchase payment that follows the bank, and nothing chosen yet: the question waits for its answer. */
  surplusAsked(change: ChangePreview, target: LinkTarget): boolean {
    return change.mode === 'higher' && target.kind === 'purchase-existing' && target.currency === 'EUR' && this.follow() && this.surplus() === null;
  }
  closeSplit(): void {
    if (this.state.linking() !== null) return;
    this.view.set(this.splitOrigin);
  }
  private splitOrigin: View = 'auto';
  openSplit(target: LinkTarget | null): void {
    if (this.view() !== 'containers') this.splitOrigin = this.view();
    const local = this.allocationStep() === 'documents' ? this.localDocument() : null;
    this.splitFrom.set(target?.kind === 'purchase-existing' ? { orderId: target.orderId, paymentId: target.paymentId }
      : target?.kind === 'term-new' ? { orderId: target.orderId, termKey: target.payable.key }
      : local?.kind === 'purchase' ? { orderId: local.id, termKey: local.key } : null);
    this.view.set('containers');
  }
  override containerSplitOffered(): boolean { return this.state.cashRound(); }
  override openContainerSplit(payment: { id: number; ownerId: number }): void {
    this.splitOrigin = this.view();
    this.splitFrom.set({ orderId: payment.ownerId, paymentId: payment.id });
    this.view.set('containers');
  }

  constructor() {
    super();
    effect(() => {
      this.lineId();
      this.mailLine.set(null);
      afterNextRender(() => {
        const panel = this.detail.nativeElement.querySelector('.fin-txd');
        const container = panel?.closest<HTMLElement>('.fin-bank-aside, .wk-inspector, .sheet__body');
        if (container) container.scrollTop = 0;
      }, { injector: this.injector });
    });
    /*
     * The detail runs the old sheet's state machine on its own line: opened on arrival, closed when the line is linked or
     * gone. "Splitsen…" from the list (its ⋯, key S) opens the line in the split (FinanceState.splitOnOpen).
     */
    effect(() => {
      const row = this.line();
      const split = this.state.splitOnOpen();
      untracked(() => {
        if (split !== null && split === row?.id) this.state.splitOnOpen.set(null);
        if (!row || this.allocated(row)) { if (this.selected()) this.closeAllocation(); return; }
        if (this.selected()?.id !== row.id) {
          this.view.set('auto'); this.chosen.set(null); this.follow.set(true); this.surplus.set(null); this.splitFrom.set(null); this.keepAs.set('TRANSACTIEKOSTEN');
          this.outgoingFeeInput.set('');
          void this.openAllocation(row);
        }
        if (split === row.id && row.amountEur < 0 && this.state.cashRound()) this.openSplit(null);
      });
    });
    /* "Al genoteerd" shows only with something in it: an empty one falls back to "Factuur of uitgave" once the sources are in. */
    effect(() => {
      if (this.allocationStep() === 'payments' && !this.existingCount() && !this.localLoading() && this.selected()) untracked(() => this.allocationStep.set('documents'));
    });
    /* A choice in Boeken als reuses the Odoo importer, including its preview and duplicate checks. */
    effect(() => {
      const requested = this.state.receivedDocumentLine();
      const selected = this.selected();
      if (requested == null || selected?.id !== requested || this.lineId() !== requested) return;
      untracked(() => {
        this.view.set('search');
        this.setAllocationStep('new');
        this.state.receivedDocumentLine.set(null);
      });
    });
    /* A Peppol/Odoo bill as the best match: the same importer opens on that bill (its preview and duplicate checks), once per line and bill. */
    effect(() => {
      const bill = this.bill(), selected = this.selected(), busy = this.busy(), lineId = this.lineId();
      untracked(() => {
        if (selected?.id !== lineId) { this.billChosen = ''; return; }
        const key = bill ? `${lineId}:${bill.moveId}` : '';
        if (!bill || busy || this.billChosen === key) return;
        this.billChosen = key;
        this.setAllocationStep('new');
        void this.selectReceivedInvoice({ id: bill.moveId } as ReceivedOdooInvoice);
      });
    });
    /* A best match on a document or term is chosen in the state machine too, so its preview, duplicate check and fields apply. */
    effect(() => {
      const target = this.best();
      const loaded = this.localDocuments().length;
      untracked(() => {
        if (!target || !this.isNewTarget(target) || !loaded || this.selected()?.id !== this.lineId() || this.allocationStep() === 'new') return;
        const key = this.targetKey(target);
        if (this.localSelectedKey() === key) return;
        const document = this.localDocuments().find((row) => row.key === key);
        if (document) { this.allocationStep.set('documents'); this.chooseLocalDocument(document); }
      });
    });
    /* Another payment picked under "Al genoteerd": the switch on, nothing chosen for a larger transaction, Transactiekosten (as for a best match). */
    effect(() => {
      if (!this.engineKey()) return;
      untracked(() => { this.follow.set(true); this.surplus.set(null); this.keepAs.set('TRANSACTIEKOSTEN'); });
    });
    /* "Als containerbetaling koppelen" went through: "Factuur toevoegen…" of that container opens with the read invoice. */
    effect(() => {
      const tip = this.reading?.advice(), row = this.line(), status = this.status();
      if (!tip?.linking || !row || tip.lineId !== row.id || status !== 'LINKED') return;
      untracked(() => {
        const container = tip.proposal.container, reading = this.reading;
        reading?.advice.set(null);
        const payment = container ? this.linkedPurchases().find((item) => item.orderId === container.orderId) : undefined;
        if (!container || !payment || !reading) return;
        this.invoicing.set({ orderId: container.orderId, action: reading.containerAction(tip.proposal, tip.files[0] ?? null, payment.payee ?? container.payee,
          { fileName: tip.fileName, reasons: tip.proposal.reasons.filter((reason) => !/^(Bedrag gelijk|Transactie van|Mededeling)/.test(reason)), warnings: [] }) });
      });
    });
    /* The proof files of the linked purchase payments (round 2's list). */
    effect(() => {
      const ids = this.linkedPurchases().map((payment) => payment.id);
      const orders = [...new Set(this.linkedPurchases().map((payment) => payment.orderId))];
      untracked(() => {
        this.proofFiles.set([]);
        for (const orderId of orders) void this.sourcingDocuments(orderId).then((docs) => this.proofFiles.update((files) =>
          [...files, ...docs.filter((doc) => doc.paymentId != null && ids.includes(doc.paymentId))]));
      });
    });
  }

  private async sourcingDocuments(orderId: number): Promise<PurchaseDocument[]> {
    try { return await this.purchases.documents(orderId); } catch { return []; }
  }
  async openProof(file: PurchaseDocument): Promise<void> {
    await this.openPurchaseFile(file.orderId, file.id, file.originalFilename);
  }

  /** A suggestion's target with what the bank side knows: the account, the proof, the inspection Afspraak. */
  private enriched(target: LinkTarget): LinkTarget {
    if (target.kind !== 'purchase-existing') return target;
    const payment = this.state.payments().find((row) => row.id === target.paymentId);
    const view = this.state.purchaseViews().find((row) => row.order.id === target.orderId);
    const separate = view?.reconciliation?.streams.find((stream) => stream.payee === 'SEPARATE');
    const offered = (payment?.payee ?? 'SUPPLIER') === 'SUPPLIER' && target.currency === 'EUR' && (!!view?.order.inspectionViaSupplier || (separate?.plannedEur ?? 0) > 0);
    return { ...target, hasInspectionAfspraak: offered, proofCount: this.proofFiles().filter((file) => file.paymentId === target.paymentId).length };
  }
  isNewTarget(target: LinkTarget): boolean { return target.kind === 'cost-new' || target.kind === 'sales-new' || target.kind === 'term-new'; }
  targetKey(target: LinkTarget): string {
    return target.kind === 'cost-new' ? `cost:${target.costId}` : target.kind === 'sales-new' ? `sales:${target.salesOrderId}` : target.kind === 'term-new' ? target.payable.key : '';
  }
  amountOf(target: LinkTarget): number {
    return target.kind === 'cost-new' || target.kind === 'sales-new' ? target.openEur : target.kind === 'term-new' ? target.payable.remainingEur : target.amountEur;
  }
  /** "Boeken" beside the hint: the cost registration prefilled from a cost pattern, or the Transactiekosten on their container (the row's action). */
  bookPattern(row: BankStatementLine): void {
    const target = this.suggestion()?.target;
    if (target?.kind === 'cost-pattern') this.state.bookPattern(row, target.costId);
    else if (target?.kind === 'container-fee') void this.state.bookContainerFee(row, target.orderId);
  }
  choose(target: LinkTarget): void { this.chosen.set(target); this.follow.set(true); this.surplus.set(null); this.outgoingFeeInput.set(''); }
  /**
   * "Niet juist" under Claude's pick: hidden for good; the line is "Te koppelen" again. The steps had the pick chosen for
   * him (its document or term, or its bill on Peppol / Odoo): they start over as on arrival, so the rejected pick is not
   * left chosen behind an active Koppelen.
   */
  async dismissAi(): Promise<void> {
    const row = this.line();
    if (!row || this.aiDismissing()) return;
    this.aiDismissing.set(true);
    try {
      await this.matching.dismiss(row.id);
      this.ui.toast('Suggestie verborgen');
      if (this.selected()?.id === row.id && !this.allocated(row)) {
        this.view.set('auto'); this.chosen.set(null); this.follow.set(true); this.surplus.set(null); this.splitFrom.set(null); this.keepAs.set('TRANSACTIEKOSTEN');
        this.outgoingFeeInput.set('');
        void this.openAllocation(row);
      }
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Verbergen mislukt'), 'err');
    } finally {
      this.aiDismissing.set(false);
    }
  }
  searchAll(): void { this.view.set('search'); this.setAllocationStep('documents'); this.localSelectedKey.set(null); }

  openTarget(target: LinkTarget): void {
    if (target.kind === 'cost-new' || target.kind === 'cost-existing') this.state.inspectRelated({ kind: 'cost', id: target.costId });
    else if (target.kind === 'sales-new' || target.kind === 'sales-existing') this.state.openInvoice(target.salesOrderId);
    else this.state.inspectRelated({ kind: 'container', id: target.orderId });
  }

  /** "Koppelen" on the best match: the link of §3.6 with its follow choice; a new container term takes the fields of "Details". */
  async linkBest(row: BankStatementLine, target: LinkTarget): Promise<void> {
    if (!this.canLinkBest()) return;
    const parts = target.kind === 'term-new' ? this.termParts(row, target) : undefined;
    const failure = await this.state.linkLine(row, target, { follow: this.follow(), keepAs: this.keepAs(), surplus: this.surplus() ?? 'ADJUST', feeEur: this.feeFor(target), parts,
      confirmNew: target.kind === 'cost-new' && this.localNewConfirmed() });
    if (!failure) this.afterLink();
  }
  /**
   * The purchase payment(s) of a new term from the state machine's fields (currency, amount, the inspection paid with it,
   * the Transactiekosten in the same debit: the goods take the rest, the fee is its own Bijkomende kosten payment).
   */
  private termParts(row: BankStatementLine, target: Extract<LinkTarget, { kind: 'term-new' }>): BankPurchasePaymentPart[] {
    const amount = this.parsedAmount(), currency = this.purchaseCurrency();
    const inspection = target.payable.payee === 'SUPPLIER' ? this.purchaseInspection() : null;
    const fee = this.purchaseFee();
    const base = this.state.termPart(row, target);
    if (amount === null) return [base];
    const goods = goodsAfterFee(amount, currency, row.amountEur, fee);
    const parts: BankPurchasePaymentPart[] = inspection !== null
      ? [{ ...base, amount: Math.round((goods.amount - inspection) * 100) / 100, currency, amountEur: goods.amountEur },
        { ...base, payee: 'SEPARATE', instalmentDue: null, amount: inspection, currency, amountEur: null, inspectionViaSupplier: true, label: `${base.label} · inspectie` }]
      : [{ ...base, ...goods, currency }];
    return fee !== null ? [...parts, feePaymentPart(base.paidOn, fee)] : parts;
  }
  private parsedAmount(): number | null {
    const text = this.purchaseAmountInput().trim().replace(/\./g, '').replace(',', '.');
    const value = Number(text);
    return text && Number.isFinite(value) && value > 0 ? value : null;
  }
  /** The footer of "Te koppelen": one existing cost payment or receipt follows the bank; anything else is the old sheet's submit. */
  async submitEngine(row: BankStatementLine): Promise<void> {
    const target = this.engineTarget();
    if (!target) { await this.submitAllocation(); return; }
    if (!this.canLinkEngine()) return;
    const failure = await this.state.linkLine(row, target, { follow: this.effectiveFollow(target), keepAs: this.keepAs(), surplus: this.surplus() ?? 'ADJUST', feeEur: this.feeFor(target) });
    if (!failure) this.afterLink();
  }
  /** On a phone the sheet moves on to the next transaction still to link. */
  private afterLink(): void {
    if (!this.state.desk()) this.next(true);
  }
  next(unlinkedOnly = false): void {
    const order = this.order().length ? this.order() : this.state.bankStatements().filter((line) => this.state.officialBankLine(line) && !this.state.archivedBankLine(line))
      .sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt) || b.id - a.id).map((line) => line.id);
    const index = order.indexOf(this.lineId());
    const rest = [...order.slice(index + 1), ...order.slice(0, Math.max(0, index))];
    const nextId = rest.find((id) => { const line = this.state.bankStatements().find((item) => item.id === id); return !!line && (!unlinkedOnly || !this.allocated(line)); });
    if (nextId != null) this.state.go({ line: nextId }); else this.state.closeInspector();
  }
  step(delta: number): void {
    const pos = this.position();
    if (!pos) return;
    const id = this.order()[pos.index + delta];
    if (id != null) this.state.go({ line: id });
  }
  /**
   * S, C, U, O and L while this transaction is open (CostsPage sends them
   * here, whatever list is behind it): S opens "Splitsen" of an outgoing
   * transaction (an incoming one has none), L links the best match with the
   * switches as they stand; the rest act as on its row.
   */
  override handle(command: string): boolean {
    const row = this.line();
    if (!row) return false;
    const open = this.status() !== 'LINKED' && this.status() !== 'BOOKED';
    if (command === 'split' && open) { if (row.amountEur < 0 && this.state.cashRound()) this.openSplit(null); return true; }
    const match = this.best();
    if (command === 'link' && match) { if (this.canLinkBest()) void this.linkBest(row, match); return true; }
    return super.handle(command);
  }
  /** "Splitsing aanpassen": unlink, then reopen "Al genoteerd" with the parts selected. */
  adjustSplit(row: BankStatementLine): void {
    const keys = this.linkedPurchases().map((payment) => `purchase:${payment.id}`);
    this.state.unlinkLine(row, true);
    const stop = effect(() => {
      const current = this.line();
      if (!current || this.allocated(current) || this.selected()?.id !== current.id) return;
      untracked(() => { this.view.set('search'); this.setAllocationStep('payments'); this.allocationMode.set('expense'); this.outgoingSelected.set(keys); });
      stop.destroy();
    }, { injector: this.injector });
  }

  /* ---- words */
  /**
   * A match card's title in runs, each word with a digit in it one piece ('247-88123', 'VF-2026-0010'): a narrow phone
   * wraps the title between words, never inside a number at its hyphen.
   */
  titleRuns(title: string): { text: string; whole: boolean }[] {
    return title.split(/(\S*\d\S*)/).map((text, index) => ({ text, whole: index % 2 === 1 })).filter((run) => run.text !== '');
  }
  meta(row: BankStatementLine): string {
    const day = WEEKDAY_LONG.format(new Date(`${this.state.lineDay(row)}T12:00:00Z`)).replace(/\./g, '');
    return this.imported(row) ? `${this.accountName(row.account)} · via Odoo · ${day}` : `${this.accountName(row.account)} · handmatig · ${day} · ${this.clock(row)}`;
  }
  saldoAfter(row: BankStatementLine): string {
    const balance = this.state.running().get(`bank:${row.id}`);
    if (balance?.accountAfterEur != null) return `Saldo na deze transactie ${euro.format(balance.accountAfterEur)}`;
    return balance?.unknownBefore ? `Saldo onbekend vóór ${ddmm(balance.unknownBefore)}` : 'Saldo onbekend · vul eerst een saldo in';
  }
  classLabel(row: BankStatementLine): string { return row.classification ? CLASSIFICATION_LABEL[row.classification] : ''; }
  transferText(row: BankStatementLine): string {
    const other = row.transferLineId != null ? this.state.bankStatements().find((line) => line.id === row.transferLineId) : undefined;
    if (!other) return row.classification === 'CANCELLATION' ? 'Tegenboeking niet geladen' : 'Andere kant staat niet in Enrosed';
    const amount = `${other.amountEur > 0 ? '+' : '−'} ${euro.format(Math.abs(other.amountEur))}`;
    if (row.classification === 'CANCELLATION') return `Tegenboeking: ${this.titleOf(other)} · ${amount} · ${dayMonthYear(this.state.lineDay(other))} · ${this.accountName(other.account)}`;
    return `⇄ ${this.accountName(other.account)} ${amount} · ${legDistance(this.state.lineDay(row), this.state.lineDay(other))}`;
  }
  vatLabel(period: string): string { return vatPeriodLabel(period); }
  stampShort(instant: string): string {
    const date = new Date(instant);
    return Number.isFinite(date.getTime()) ? `${date.toLocaleDateString('nl-BE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Brussels' })} ${date.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' })}` : '';
  }
  containerLine(view: { order: { id?: number; number: string; alias?: string | null; status: string; expectedArrival?: string | null; receivedOn?: string | null } }): string {
    const arrival = view.order.receivedOn ?? view.order.expectedArrival;
    return [containerName(view.order), STATUS_LABEL[view.order.status] ?? view.order.status, arrival ? `aankomst ${dayMonth(arrival)}` : ''].filter(Boolean).join(' · ');
  }
  eur(value: number): string { return euro.format(value); }
  /** "− € 95,58" / "+ € 0,01": the sign before the euro. */
  signed(value: number): string { return signedMoney(value); }
  /** A container payment's container by its name (alias, else number). */
  orderName(payment: { orderId: number; orderNumber?: string | null; orderAlias?: string | null }): string {
    return containerName({ id: payment.orderId, number: payment.orderNumber, alias: payment.orderAlias });
  }
  keepWord(value: KeepAs): string { return KEEP_LABEL[value]; }
}
