import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { BankPurchasePaymentPart, BankStatementLine, ReceivedOdooInvoice } from '../../core/api/banking-api';
import { messageOf } from '../../core/api/errors';
import type { MediaAssetSummary } from '../../core/api/media-models';
import type { Currency, Payee, PurchaseDocument, PurchaseInvoice, PurchaseInvoiceFile } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { openOfLine, openPart, partlyLinked, settledLine } from '../../shared/bank-open';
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
import type { ChangePreview, KeepAs, LinkTarget, Surplus } from './bank-change-preview';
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
import { amountInputText } from '../purchasing/purchase-payment-amount';
import type { FeeCard } from './transaction-fees';
import { MailInvoiceCard } from './mail-invoice-cards';
import { MailInvoiceState } from './mail-invoice-state';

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
    @if (state.desk()) {
      <div class="fin-txd fin-txd--drop" (dragover)="detailDragOver($event)" (dragleave)="detailDragLeave($event)" (drop)="detailDrop($event)">
        @if (detailDropping()) { <div class="wk-drop">{{ dropText() }}</div> }
        <header class="wk-inspector__head fin-txd__head">
          <span class="fin-txd__position">{{ positionText() }}</span>
          @if (position(); as pos) {
            <button class="wk-kbd fin-txd__step" type="button" title="Vorige (K)" aria-label="Vorige transactie" [disabled]="pos.index === 0" (click)="step(-1)">K</button>
            <button class="wk-kbd fin-txd__step" type="button" title="Volgende (J)" aria-label="Volgende transactie" [disabled]="pos.index >= pos.total - 1" (click)="step(1)">J</button>
          }
          <span class="fin-txd__spacer"></span>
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
        <section class="wk-section fin-txd__hero">
          <span class="fin-txd__dir">{{ row.amountEur > 0 ? 'Ontvangen van' : 'Betaald aan' }}</span>
          <div class="fin-txd__who"><h2 class="fin-txd__party">{{ titleOf(row) }}</h2>
            <strong class="fin-txd__amount" [class.wk-amount--in]="row.amountEur > 0">{{ row.amountEur > 0 ? '+' : '−' }} {{ abs(row.amountEur) | eur }}</strong></div>
          <span class="fin-txd__meta">{{ meta(row) }}</span>
          @if (cleanSub(row); as clean) {
            <!-- The clean words once; the bank's own text (IBAN, BIC) one tap away, not a second time in full. -->
            <details class="fin-txd__raw"><summary class="fin-txd__meta fin-txd__clean">{{ clean }}</summary><code class="fin-txd__ref">{{ row.reference }}</code></details>
          } @else if (row.reference) { <code class="fin-txd__ref">{{ row.reference }}</code> }
          <span class="fin-txd__pills"><span [class]="'wk-pill ' + statusTone(row)">{{ statusLabel(row) }}</span>
            @if (row.sourceReconciled) { <span class="wk-pill tone-ok">Afgepunt in Odoo ✓</span> }
            @if (!state.officialBankLine(row)) { <span class="wk-pill tone-grey">Historische registratie</span> }</span>
          <span class="fin-txd__saldo">{{ saldoAfter(row) }}</span>
          <!-- Wat is dit? (2026-12-10): what Claude makes of the bank text, on request; never a booking. -->
          <app-bank-line-explain [line]="row" [offer]="explainOffered()" />
          <!-- The phone row has no ⋯ any more: every line action (Intrekken too) is here, the sheet's own ⋯ at the top right (critique B6). -->
          @if (!state.desk()) { <button class="ios-circle fin-txd__more" type="button" [attr.aria-label]="'Meer acties voor ' + titleOf(row)" (click)="lineMenu(row, null)"><app-icon name="more" [size]="20" /></button> }
        </section>

        @if (partlyNow()) {
          <!-- Partly linked (2026-12-17): what it carries, what is still open, then everything a free transaction shows, working on that rest. -->
          <ng-container *ngTemplateOutlet="linkedHead; context: { $implicit: row }" />
        }
        @if (invoiceShown()) {
          <!-- Factuur (2026-12-17): the one mail card, searched by itself in the stored mail 400 ms after the line opened; Verder zoeken in Gmail and Opladen… under it. -->
          <section class="wk-section fin-txd__invoice-find" aria-label="Factuur van deze betaling">
            <h3 class="wk-section__title">Factuur</h3>
            <app-mail-invoice-card [searchKey]="'line:' + row.id" [line]="work() ?? row" [disabled]="busy() || ownReading()" (upload)="uploadOwnInvoice()" />
          </section>
        } @else if (row.amountEur > 0) {
          <section class="wk-section" aria-label="Inkomende mail bij deze transactie">
            <button type="button" class="wk-link fin-txd__mail-toggle" [attr.aria-expanded]="mailLine() === row.id" (click)="mailLine.set(mailLine() === row.id ? null : row.id)">
              <app-icon name="mail" [size]="17" />{{ mailLine() === row.id ? 'Inkomende mail sluiten' : 'Zoek in inkomende mail' }}
            </button>
            @if (mailLine() === row.id) {
              @defer (on immediate) {
                <app-bank-mail-review [context]="mailContext()" />
              } @loading { <p class="fin-hint">Zoeken voorbereiden…</p> }
                @error { <p class="fin-hint">De mailzoeker kon niet laden. Probeer opnieuw.</p> }
            }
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
            <ng-container *ngTemplateOutlet="linkedHead; context: { $implicit: row }" />
            @if (invoiceBlocks().length) {
              <!-- Every linked part with its invoice: the container payee's invoices and files (a PI too), a cost's documents; own uploads go here, outside Peppol. -->
              <section class="wk-section">
                <h3 class="wk-section__title">Factuur</h3>
                @for (block of invoiceBlocks(); track block.key) {
                  @if (block.title) { <p class="fin-txd__inv-title">{{ block.title }}</p> }
                  @for (invoice of block.rows; track invoice.key) {
                    <p class="fin-txd__line fin-txd__invoice"><span>{{ invoice.text }}</span>
                      @if (invoice.file) { <button class="wk-link" type="button" (click)="openInvoiceFile(invoice)">Bestand ↗</button>
                        @if (storedShare) { <button class="wk-link" type="button" (click)="shareInvoiceFile(invoice)">Delen</button> } }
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
            @if (linkedPurchases().length && proofFiles().length) {
              <!-- The linked transaction is the proof itself: a proof file shows only when there is one. -->
              <section class="wk-section">
                <h3 class="wk-section__title">Betaalbewijs</h3>
                @for (file of proofFiles(); track file.id) { <button class="wk-link fin-txd__file" type="button" (click)="openProof(file)"><app-icon name="document" [size]="14" />{{ file.label || file.originalFilename }}</button>
                  @if (storedShare) { <button class="wk-link" type="button" [attr.aria-label]="'Delen · ' + (file.label || file.originalFilename)" (click)="sharePurchaseFile(file.orderId, file.id, file.originalFilename)">Delen</button> } }
              </section>
            }

          }
          @default {
            @if (view() === 'containers') {
              <section class="wk-section">
                <h3 class="wk-section__title">Splitsen <button class="wk-link" type="button" (click)="view.set('auto')">Terug</button></h3>
                <app-container-split [line]="work() ?? row" [hint]="supplierHint()" (done)="view.set('auto')" />
              </section>
            } @else if (best(); as match) {
              <section class="wk-section">
                <h3 class="wk-section__title">Beste match @if (suggestion()?.exact) { <span class="wk-pill tone-ok">exact</span> }</h3>
                <div class="fin-txd__match">
                  <div class="fin-txd__match-head"><b>@for (run of titleRuns(match.title); track $index) {<span [class.fin-txd__whole]="run.whole">{{ run.text }}</span>}</b>
                    @if (match.kind !== 'costs-new') { <button class="wk-link" type="button" (click)="openTarget(match)">Openen ›</button> }</div>
                  @if (match.kind === 'costs-new') {
                    <!-- Several costs paid by this one transaction: what, when, how much; each opens its cost. -->
                    <ul class="fin-txd__set">
                      @for (cost of match.rows; track cost.costId) {
                        <li><span><button class="wk-link" type="button" (click)="state.inspectRelated({ kind: 'cost', id: cost.costId })">{{ cost.title }}</button></span><small>{{ cost.day ? ddmm(cost.day) : '' }}</small><b>{{ cost.openEur | eur }}</b></li>
                      }
                    </ul>
                  }
                  <dl class="fin-txd__compare">
                    @for (row of compareRows(); track row.label) { <div><dt>{{ row.label }}</dt><dd [class.is-ok]="row.ok">{{ row.value }}</dd></div> }
                  </dl>
                  @if (reasons().length) { <div class="fin-txd__reasons">@for (reason of reasons(); track reason) { <span class="wk-pill wk-pill--outline">{{ reason }}</span> }</div> }
                  @if (aiShown()) { <ng-container *ngTemplateOutlet="aiNote" /> }
                </div>
                @if (preview(); as change) { <ng-container *ngTemplateOutlet="whatChanges; context: { $implicit: change, target: match, row: work() ?? row }" /> }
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
                  @if (enginePreview(); as change) { <ng-container *ngTemplateOutlet="whatChanges; context: { $implicit: change, target: target, row: work() ?? row }" /> }
                }
              </section>
            }
            @if (view() !== 'containers') {
              <!-- One row for the other ways (2026-12-17: the detail shorter). Splitsen: outgoing only (an incoming line has its invoice, Emre 2026-10-19), after the
                   2026-10-16 round (cashRound), and not while the larger transaction's question offers it itself. -->
              <section class="wk-section fin-txd__others">
                <small>{{ row.amountEur < 0 && !splitAsked() ? 'Over containers verdelen, of anders boeken' : 'Anders boeken: annulatie, overboeking, bankkosten, btw' }}</small>
                <span>
                  @if (row.amountEur < 0 && !splitAsked()) {
                    <button class="wk-btn wk-btn--sm" type="button" [disabled]="!state.cashRound()" [attr.title]="state.cashRound() ? null : serverPending" (click)="openSplit(null)">Splitsen…</button>
                  }
                  <button class="wk-btn wk-btn--sm" type="button" (click)="state.bookAsLine.set(row)">Boeken als…</button>
                </span>
              </section>
            }
          }
        }
      } @else {
        <p class="wk-empty__text fin-insp-missing">Deze transactie staat niet (meer) in de lijst.</p>
      }
    </ng-template>

    <!--
      "Gekoppeld aan": every part with its amount; a part comes off by itself ("Losmaken") when the transaction carries several or is
      partly linked (2026-12-17). Under it the sum ("Samen gelijk aan de transactie"), or on a partly linked one what is still open.
    -->
    <ng-template #linkedHead let-row>
      <section class="wk-section">
        <h3 class="wk-section__title">Gekoppeld aan</h3>
        @for (part of linkedParts(); track part.key) {
          @if (partUnlinkable(part)) {
            <div class="fin-txd__part-row">
              <button class="fin-txd__part" type="button" (click)="part.open()"><span><b>@if (part.tone) { <span class="wk-dot fin-txd__dot" [class]="part.tone" aria-hidden="true"></span> }{{ part.title }}</b>@if (part.sub) { <small>{{ part.sub }}</small> }</span><span class="fin-txd__part-amount">{{ part.amountEur | eur }}</span></button>
              <button class="wk-link" type="button" [disabled]="state.linking() !== null" [attr.aria-label]="'Losmaken: ' + part.title" (click)="state.unlinkPart(row, part.key)">Losmaken</button>
            </div>
          } @else {
            <button class="fin-txd__part" type="button" (click)="part.open()"><span><b>@if (part.tone) { <span class="wk-dot fin-txd__dot" [class]="part.tone" aria-hidden="true"></span> }{{ part.title }}</b>@if (part.sub) { <small>{{ part.sub }}</small> }</span><span class="fin-txd__part-amount">{{ part.amountEur | eur }}</span></button>
          }
          @for (other of part.others; track other.lineId) { <button class="wk-link fin-txd__other" type="button" (click)="state.openLine(other.lineId)">{{ other.text }} ›</button> }
        } @empty { <p class="fin-hint">{{ row.allocationLabel || 'Gekoppeld' }}</p> }
        @if (partlyNow()) {
          <p class="fin-txd__open">Nog {{ eur(openEur()) }} te koppelen</p>
        } @else if (linkedParts().length) {
          <p class="fin-txd__sum" [class.is-off]="!sumMatches()">{{ sumMatches() ? 'Samen gelijk aan de transactie ' + eur(abs(row.amountEur)) + ' ✓' : 'Verschil ' + signed(sumDifference()) }}</p>
        }
        @if (linkedOrder(); as view) {
          <!-- The container's state in one row under its part (no section of its own: the part already names it). -->
          <button class="fin-txd__part fin-txd__part--sub" type="button" (click)="state.inspectRelated({ kind: 'container', id: view.order.id })"><span><b>{{ containerLine(view) }}</b><small>nog open {{ (view.reconciliation?.totals?.remainingEur ?? 0) | eur }}</small></span><app-icon name="chevron-right" [size]="14" /></button>
        }
        <!-- Who linked it and when: one muted line here, no section of its own. -->
        <p class="fin-hint fin-txd__history">{{ record(row) }}</p>
      </section>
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
        @if (change.restText) { <p class="fin-hint" [class.fin-amber]="change.restCents > 0">{{ change.restText }}</p> }
        @if (termAsked(change, target)) {
          <!-- A larger transaction on a container term (2026-12-17): the payment takes it, or the rest stays to link. Nothing chosen beforehand. -->
          <div class="fin-txd__radios" role="radiogroup" [attr.aria-label]="surplusQuestion(change.differenceEur)">
            <b>{{ surplusQuestion(change.differenceEur) }}</b>
            @if (state.cashRound()) {
              <label><input type="radio" name="surplus" [checked]="false" (change)="openSplit(target)" /><span>Splitsen…<small>Over containers, termijnen of transactiekosten</small></span></label>
            }
            <label><input type="radio" name="surplus" [checked]="surplus() === 'ADJUST'" (change)="chooseSurplus('ADJUST', target)" /><span>Bedrag aanpassen naar {{ eur(abs(row.amountEur)) }}</span></label>
            <label><input type="radio" name="surplus" [checked]="surplus() === 'REST'" (change)="chooseSurplus('REST', target)" /><span>Rest blijft te koppelen<small>Voor een andere kost of betaling</small></span></label>
          </div>
        }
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
            <label><input type="radio" name="surplus" [checked]="surplus() === 'REST'" (change)="surplus.set('REST')" /><span>Rest blijft te koppelen<small>Voor een andere kost of betaling</small></span></label>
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
            <button class="wk-btn btn" type="button" (click)="next()">Volgende</button>
          }
          @case ('LINKED') {
            @if (linkedPurchases().length >= 2) { <button class="wk-btn btn" type="button" [disabled]="state.linking() !== null" (click)="adjustSplit(row)">Splitsing aanpassen</button> }
            <button class="wk-btn wk-btn--danger btn" type="button" [disabled]="state.linking() !== null" (click)="state.unlinkLine(row)">Koppeling losmaken</button>
            <button class="wk-btn btn" type="button" (click)="openLinked(row)">Openen</button>
          }
          @default {
            @if (view() === 'containers') {
              <button class="wk-btn btn" type="button" (click)="view.set('auto')">Terug</button>
            } @else if (best(); as match) {
              <button class="wk-btn wk-btn--primary btn btn--primary" type="button" [disabled]="!canLinkBest()" (click)="linkBest(row, match)">{{ state.linking() === row.id ? 'Koppelen…' : primaryLabel() }}</button>
              @if (partlyNow()) { <button class="wk-btn wk-btn--danger btn" type="button" [disabled]="state.linking() !== null" (click)="state.unlinkLine(row)">Koppeling losmaken</button> }
              <button class="wk-btn btn" type="button" (click)="next()">Volgende</button>
            } @else {
              @if (!engineTarget() && allocationBlockedReason(); as reason) { <p class="fin-txd__reason" role="status">{{ reason }}</p> }
              <button class="wk-btn wk-btn--primary btn btn--primary" type="button" [disabled]="engineTarget() ? !canLinkEngine() : !allocationReady()" (click)="submitEngine(row)">{{ engineTarget() ? (state.linking() === row.id ? 'Koppelen…' : enginePreview()?.primaryLabel ?? 'Koppelen') : allocationActionLabel() }}</button>
              @if (partlyNow()) { <button class="wk-btn wk-btn--danger btn" type="button" [disabled]="state.linking() !== null" (click)="state.unlinkLine(row)">Koppeling losmaken</button> }
              <button class="wk-btn btn" type="button" (click)="next()">Volgende</button>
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
  /** The list the detail was opened from, for "Transactie {i} van {n} te koppelen" and J / K. */
  readonly order = input<readonly number[]>([]);

  readonly view = signal<View>('auto');
  readonly follow = signal(true);
  /** "Betaling houden, verschil als …" of a purchase payment: Transactiekosten of the container or Koersverschil (never a company Bankkosten as well). */
  readonly keepAs = signal<KeepAs>('TRANSACTIEKOSTEN');
  /** A larger transaction on a purchase payment or container term: nothing chosen beforehand (null), the link waits for the answer. */
  readonly surplus = signal<Surplus | null>(null);
  /** "Splitsen…" chosen as that answer: the split starts on this payment's container and payment. */
  readonly splitFrom = signal<{ orderId: number; paymentId: number } | null>(null);
  readonly surplusQuestion = surplusQuestion;
  /** Another candidate picked under "Andere mogelijkheden"; the best match otherwise. */
  readonly chosen = signal<LinkTarget | null>(null);
  readonly proofFiles = signal<PurchaseDocument[]>([]);
  readonly keepOnlyEqual = 'Betaling houden kan alleen als de bedragen gelijk zijn (± € 0,02).';
  readonly serverPending = SERVER_PENDING;

  readonly line = computed(() => this.state.bankStatements().find((row) => row.id === this.lineId()) ?? null);
  /** The transaction as linking sees it (2026-12-17): a partly linked one is its open rest, free; everything that links works on this. */
  readonly work = computed(() => { const row = this.line(); return row ? openPart(row) : null; });
  /** It carries something and a rest is still to link: "Gekoppeld aan" above the ways to link that rest. */
  readonly partlyNow = computed(() => { const row = this.line(); return !!row && partlyLinked(row); });
  readonly openEur = computed(() => { const row = this.line(); return row ? Math.abs(openOfLine(row)) : 0; });
  readonly ddmm = ddmm;
  readonly mailLine = signal<number | null>(null);
  readonly mailContext = computed(() => this.bankMailContext(this.line()!));
  /** "Wat is dit?" is offered on a line whose bank text says little, and on one still to link that no rule or AI match places. */
  readonly explainOffered = computed(() => { const row = this.line(); return !!row && (this.status() === 'OPEN' || crypticLine(row)); });
  readonly suggestion = computed<LineSuggestion | undefined>(() => { const row = this.line(); return row ? this.suggestionOf(row) : undefined; });
  readonly status = computed(() => { const row = this.work(); return row ? lineStatus(row, this.suggestion()) : 'OPEN'; });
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
    const row = this.work(), target = this.best();
    if (!row || !target) return null;
    // A new term books its fee and euro inspection (Details) as payments of their own: its Bedrag is the rest (termParts).
    const term = target.kind === 'term-new';
    return changePreview(target, { amountEur: row.amountEur, day: this.state.lineDay(row), accountLabel: this.accountName(row.account) },
      this.effectiveFollow(target), this.keepAs(), this.surplus() ?? 'ADJUST', term ? this.purchaseFee() : this.feeFor(target),
      term && target.payable.payee === 'SUPPLIER' && this.purchaseCurrency() === 'EUR' ? this.purchaseInspection() : null,
      term && this.purchaseCurrency() === 'EUR' ? this.parsedAmount() : null);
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
    const target = this.best(), preview = this.preview(), row = this.work();
    if (!target || !preview || !row || !this.linkAllowed(target, preview)) return false;
    if (this.isNewTarget(target)) return this.localDocument()?.key === this.targetKey(target) && this.canLinkLocal();
    return true;
  });
  readonly compareRows = computed(() => {
    const target = this.best(), row = this.work();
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
    } else if (target.kind === 'costs-new') {
      rows.push({ label: 'Samen nog open', value: euro.format(target.openEur) });
    } else {
      rows.push({ label: 'Betaling', value: `${euro.format(target.amountEur)} op ${dayMonth(target.kind === 'sales-existing' ? target.receivedOn : target.paidOn)}` });
    }
    const other = this.amountOf(target);
    rows.push({ label: this.partlyNow() ? 'Nog te koppelen' : 'Deze transactie', value: euro.format(line) });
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
    const row = this.work(), target = this.engineTarget();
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
  /** What the parts carry together: signed, so a credit note lowers the sum (an invoice less a credit note on one transfer). */
  private readonly partsCents = computed(() => Math.abs(this.linkedParts().reduce((sum, part) => sum + cents(part.amountEur), 0)));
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

  /* ---- the invoice of this transaction: the mail card at the top (2026-12-17) */
  private readonly mail = inject(MailInvoiceState, { optional: true });
  /** "Factuur" at the top: an open outgoing transaction that is no bank charge (a charge has its Transactiekosten card). */
  readonly invoiceShown = computed(() => {
    const row = this.line(), status = this.status();
    return !!row && row.amountEur < 0 && status !== 'LINKED' && status !== 'BOOKED' && !feeLike(row);
  });
  /**
   * The container the popup just saved an invoice on for this transaction (FinanceState.containerToLink): the linking
   * step opens on that container's term of that payee (the one of the line's amount first); linking stays his click.
   */
  private takeContainerToLink(row: BankStatementLine): void {
    const ask = this.state.containerToLink();
    if (!ask || ask.lineId !== row.id) return;
    if (this.localLoading() || !this.localDocuments().length) return;
    this.state.containerToLink.set(null);
    const terms = this.localDocuments().filter((document) => document.kind === 'purchase' && document.container?.orderId === ask.orderId);
    const own = terms.filter((document) => document.container?.payee === ask.payee);
    const exact = own.find((document) => Math.abs(cents(document.container!.remainingEur) - cents(Math.abs(row.amountEur))) <= 2);
    const target = exact ?? own.find((document) => (document.container?.remainingEur ?? 0) > 0) ?? own[0] ?? terms[0];
    this.chosen.set(null);
    this.view.set('search');
    this.setAllocationStep('documents');
    if (target) this.chooseLocalDocument(target);
    else this.localSearch.set(this.state.purchaseViews().find((view) => view.order.id === ask.orderId)?.order.number ?? '');
  }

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
  shareInvoiceFile(row: InvoiceRow): void {
    const file = row.file;
    if (!file) return;
    if ('asset' in file) this.state.shareAttachment(file.asset);
    else this.state.sharePurchaseFile(file.orderId, file.documentId, file.name);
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
    if (from) return { orderId: from.orderId, paymentId: from.paymentId, counterparty };
    const target = this.suggestion()?.target;
    if (target?.kind === 'purchase-existing') return { orderId: target.orderId, paymentId: target.paymentId, counterparty };
    if (target?.kind === 'term-new') return { orderId: target.orderId, termKey: target.payable.key, counterparty };
    return { orderId: null, counterparty };
  });
  /** The larger transaction's question shows (its 'Splitsen…' radio): the offer below steps aside, one way to the same view. */
  readonly splitAsked = computed(() => {
    const best = this.best(), target = best ?? this.engineTarget(), change = best ? this.preview() : this.enginePreview();
    return this.state.cashRound() && !!target && !!change && ((change.mode === 'higher' && target.kind === 'purchase-existing' && target.currency === 'EUR' && this.follow())
      || this.termAsked(change, target));
  });
  /** A larger transaction on one euro purchase payment that follows the bank, or on a container term, and nothing chosen yet: the question waits for its answer. */
  surplusAsked(change: ChangePreview, target: LinkTarget): boolean {
    return ((change.mode === 'higher' && target.kind === 'purchase-existing' && target.currency === 'EUR' && this.follow()) || this.termAsked(change, target)) && this.surplus() === null;
  }
  /** A container term with something still open and a larger transaction (2026-12-17): "Bedrag aanpassen" or "Rest blijft te koppelen". */
  termAsked(change: ChangePreview, target: LinkTarget): boolean {
    return change.mode === 'higher' && target.kind === 'term-new' && target.payable.remainingEur > 0 && this.purchaseCurrency() === 'EUR';
  }
  /** The answer for a term: its payment is the transaction (ADJUST) or the term's open amount (REST), as Details' amount says. */
  chooseSurplus(value: Surplus, target: LinkTarget): void {
    this.surplus.set(value);
    const row = this.work();
    if (target.kind !== 'term-new' || !row) return;
    this.purchaseAmountInput.set(amountInputText(value === 'REST' ? Math.abs(target.payable.remainingEur) : Math.abs(row.amountEur)));
  }
  /** "Splitsen…": from a larger transaction's choice (that payment ticked), or the offer below (the best match's container). */
  openSplit(target: LinkTarget | null): void {
    this.splitFrom.set(target?.kind === 'purchase-existing' ? { orderId: target.orderId, paymentId: target.paymentId } : null);
    this.view.set('containers');
  }
  override containerSplitOffered(): boolean { return this.state.cashRound(); }
  override openContainerSplit(payment: { id: number; ownerId: number }): void {
    this.splitFrom.set({ orderId: payment.ownerId, paymentId: payment.id });
    this.view.set('containers');
  }

  constructor() {
    super();
    effect(() => { this.lineId(); this.mailLine.set(null); });
    /*
     * The detail runs the old sheet's state machine on its own line: opened on arrival, closed when the line is linked or
     * gone. "Splitsen…" from the list (its ⋯, key S) opens the line in the split (FinanceState.splitOnOpen).
     */
    effect(() => {
      const row = this.work();
      const split = this.state.splitOnOpen();
      // A part linked from the steps leaves a rest while the panel is still busy: once it is not, the rest opens again.
      if (this.busy()) return;
      untracked(() => {
        if (split !== null && split === row?.id) this.state.splitOnOpen.set(null);
        if (!row || this.allocated(row)) { if (this.selected()) this.closeAllocation(); return; }
        // A partly linked transaction whose open rest moved (a part linked or taken off) starts again on the new rest.
        if (this.selected()?.id !== row.id || cents(this.selected()!.amountEur) !== cents(row.amountEur)) {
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
    /* A container invoice the popup saved on this transaction: its linking step opens on that container (once the documents are in). */
    effect(() => {
      const ask = this.state.containerToLink(), row = this.line(), selected = this.selected(), loading = this.localLoading(), count = this.localDocuments().length;
      if (!ask || !row || ask.lineId !== row.id || selected?.id !== row.id || loading || !count) return;
      untracked(() => this.takeContainerToLink(row));
    });
    /* The open outgoing transaction searches its invoice in the stored mail by itself: 400 ms after it opened (J / K stay quick), once per line and visit. */
    effect((onCleanup) => {
      const id = this.lineId(), shown = this.invoiceShown(), available = this.mail?.available() ?? false;
      if (!shown || !available) return;
      const timer = setTimeout(() => untracked(() => {
        const row = this.work();
        if (row && row.id === id && this.invoiceShown()) this.mail?.autoSearchLine(row);
      }), 400);
      onCleanup(() => clearTimeout(timer));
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
    return target.kind === 'cost-new' || target.kind === 'costs-new' || target.kind === 'sales-new' ? target.openEur : target.kind === 'term-new' ? target.payable.remainingEur : target.amountEur;
  }
  /** A part comes off by itself on a transaction that carries several, or is partly linked; a sales receipt takes the whole transaction. */
  partUnlinkable(part: LinkedPart): boolean {
    if (part.key.startsWith('s') || !(this.linkedParts().length > 1 || this.partlyNow())) return false;
    // Without a credit note the others can be more than the transaction: then only "Koppeling losmaken" takes the set off (the server's rule).
    const row = this.line(), whole = row ? Math.abs(cents(row.amountEur)) : 0;
    const all = this.linkedParts().reduce((sum, item) => sum + cents(item.amountEur), 0);
    const over = (carried: number): number => Math.max(Math.abs(carried) - whole, 0);
    return over(all - cents(part.amountEur)) <= Math.max(over(all), 2);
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
    if (target.kind === 'costs-new') this.state.inspectRelated({ kind: 'cost', id: target.costIds[0] });
    else if (target.kind === 'cost-new' || target.kind === 'cost-existing') this.state.inspectRelated({ kind: 'cost', id: target.costId });
    else if (target.kind === 'sales-new' || target.kind === 'sales-existing') this.state.openInvoice(target.salesOrderId);
    else this.state.inspectRelated({ kind: 'container', id: target.orderId });
  }

  /** "Koppelen" on the best match: the link of §3.6 with its follow choice; a new container term takes the fields of "Details". */
  async linkBest(row: BankStatementLine, target: LinkTarget): Promise<void> {
    if (!this.canLinkBest()) return;
    const parts = target.kind === 'term-new' ? this.termParts(this.work() ?? row, target) : undefined;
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
  /** On a phone the sheet moves on to the next transaction still to link, once this one is done: a part leaves it open for the next part. */
  private afterLink(): void {
    const row = this.line();
    if (!this.state.desk() && (!row || settledLine(row))) this.next(true);
  }
  next(unlinkedOnly = false): void {
    const order = this.order().length ? this.order() : this.state.bankStatements().filter((line) => this.state.officialBankLine(line) && !this.state.archivedBankLine(line))
      .sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt) || b.id - a.id).map((line) => line.id);
    const index = order.indexOf(this.lineId());
    const rest = [...order.slice(index + 1), ...order.slice(0, Math.max(0, index))];
    const nextId = rest.find((id) => { const line = this.state.bankStatements().find((item) => item.id === id); return !!line && (!unlinkedOnly || !settledLine(line)); });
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
  /** "Splitsing aanpassen": unlink the container payments only (a cost beside them stays on), then reopen "Al genoteerd" with them selected. */
  adjustSplit(row: BankStatementLine): void {
    const keys = this.linkedPurchases().map((payment) => `purchase:${payment.id}`);
    this.state.unlinkLine(row, true, this.linkedPurchases().map((payment) => `p${payment.id}`));
    const stop = effect(() => {
      const current = this.line();
      // Free again, or partly linked with the costs still on it: the payments are then compared with the open rest.
      if (!current || (this.allocated(current) && !partlyLinked(current)) || this.selected()?.id !== current.id) return;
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
