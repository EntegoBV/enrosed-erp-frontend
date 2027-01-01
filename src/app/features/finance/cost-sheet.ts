import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BankingApi } from '../../core/api/banking-api';
import type { BankStatementLine } from '../../core/api/banking-api';
import { FinanceApi, type CostOdooSource } from '../../core/api/finance-api';
import { messageOf } from '../../core/api/errors';
import type { InvoicePurpose, InvoiceReading } from '../../core/api/invoice-reading-api';
import type { CompanyCost, Currency, ForeignAmount, Payee, PurchaseInvoice, Supplier, VatRegime } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { isRest, openOfLine, openSeenEur } from '../../shared/bank-open';
import { BankTransactionPicker } from '../../shared/bank-transaction-picker';
import { bankAmountsMatch, bankTransactionDay } from '../../shared/bank-transaction-options';
import { DateField } from '../../shared/date-field';
import { Icon } from '../../shared/icon';
import { imageAsPdf } from '../../shared/image-to-pdf';
import { DateNlPipe, EurPipe } from '../../shared/pipes';
import { Sheet, Ui } from '../../shared/ui';
import { PAYEE_LABEL } from '../purchasing/purchase-payment-ledger';
import { invoiceComparison } from '../purchasing/purchase-invoices';
import { SALES_CHANNELS } from '../sales/sales-channels';
import { isCutName } from './bank-text';
import { agreedByPayee, invoiceEurAt, saveContainerInvoice } from './container-invoice-save';
import { categoryChoices } from './cost-categories';
import { countryName, isEuMember, isFairCategory } from './cost-countries';
import { COST_CURRENCIES, type EcbRate, ecbRate, euroAt, printedRate } from './cost-currency';
import { paymentTotals } from './cost-payments';
import { CostRegimeFields, NO_VAT_REGIMES, countryAllowed, countryProblem, depreciationYearsFor, partyRegimeOf, regimePrefill, regimeProblem } from './cost-regime-fields';
import type { RegimeFields } from './cost-regime-fields';
import { duplicateCandidates, sameInvoiceNumber } from './cost-suggestions';
import { EXPENSE_PRESETS, REVERSE_CHARGE, cashTotalOf, openOf } from './finance-metrics';
import { blankCost } from './finance-sections';
import { FinanceState, formatEuro, unanswered } from './finance-state';
import { InvoiceDocument } from './invoice-document';
import { doubtLine, factCount, moneyText } from './invoice-facts';
import { bookedCostOf, bookedOnContainerOf, sameParty } from './invoice-match';
import type { InvoiceProposal } from './invoice-match';
import {
  type BankRole, type GapAnswer, type Money, type MoneyKind, type PrintedTotals, bankRole, cents, emptyMoney, inProportion, KNOWN_RATES, moneyOfInvoice, moneyOfStored, moneyOnBank,
  pickRate, refitMoney, reverseRate, serverProblem, splitLabel, splitText, storedOf, totalOfMoney, typeExcl, typeTotal, vatOfMoney,
} from './invoice-money';
import { InvoicePurposeBlock, NO_CONTAINER, categoryOfPurpose, containerChoices, containerPurpose, payeeOfPurpose, purposeOfCost, startContainer } from './invoice-purpose';
import { InvoiceReadingState, NOT_READ, restBesideVat } from './invoice-reading-state';
import type { PartyFacts } from './invoice-reading-state';
import { MailInvoiceState } from './mail-invoice-state';
import { PartyField } from './party-field';
import { type PartyCandidate, partyKey } from './party-suggestions';

/** Owner rule 2026-12-10: a new cost books only with its invoice, or as a receipt without one chosen by hand. */
const NEEDS_DOCUMENT = 'Voeg de factuur toe, of kies bij Btw ‘Bonnetje zonder factuur’';
const COUNTRY_REGIMES: ReadonlySet<string> = new Set(['EU_GOODS', 'EU_SERVICES', 'NON_EU_SERVICES', 'FOREIGN_VAT']);
const CURRENCIES: readonly Currency[] = ['EUR', 'USD', 'CNY'];
/** What a reading may fill, per field of the form: another file puts these back first. */
const READ_KEYS: Record<string, readonly (keyof CompanyCost)[]> = {
  party: ['party', 'supplierId'], date: ['date'], dueDate: ['dueDate'], reference: ['reference'], description: ['description'], category: ['category'],
  salesChannel: ['salesChannel'], paymentReference: ['paymentReference'], years: ['depreciationYears', 'depreciationStart'], costKind: ['costKind'],
  vatRegime: ['vatRegime', 'vatRegimeConfirmed', 'supplierCountry'], expenseType: ['expenseType', 'vatDeductiblePct', 'taxDeductiblePct'],
};
/** Facts of the paper itself: another invoice brings its own, so what he corrected on the last one goes with it. His choices stay. */
const PAPER: ReadonlySet<string> = new Set(['party', 'date', 'dueDate', 'reference', 'paymentReference', 'amount', 'vatPct', 'vatRegime', 'expenseType', 'years', 'container']);
/** What a check of the server speaks about: once he changed that himself, the line goes. */
const CHECK_FIELDS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^(Geen totaal|Excl\. en btw|Btw per tarief|De btw per tarief|Totaal niet)/, ['amount', 'vatPct']], [/^Factuurnummer/, ['reference']], [/^Factuurdatum/, ['date']],
  [/^Vervaldag/, ['dueDate', 'date']], [/^Als leverancier/, ['party']], [/^Gestructureerde mededeling/, ['paymentReference']],
];
/** The fields of the form a doubtful reading field touches. */
const DOUBT_FIELDS: Record<string, string[]> = {
  date: ['invoicedate'], dueDate: ['duedate'], reference: ['invoicenumber'], amount: ['totalincl', 'totalexcl', 'vatamount', 'currency'], party: ['name', 'supplier.name'],
  paymentReference: ['paymentreference'], vatRegime: ['vatregime'],
};

type VatOption = { id: string; label: string };
const RATE_OPTIONS: readonly VatOption[] = [{ id: '21', label: '21 %' }, { id: '12', label: '12 %' }, { id: '6', label: '6 %' }, { id: '0', label: '0 %' }, { id: 'other', label: 'Ander tarief…' }];
const REGIME_OPTIONS: readonly VatOption[] = [
  { id: 'reverse', label: 'Btw verlegd' }, { id: 'foreign', label: 'Buitenlandse btw' }, { id: 'exempt', label: 'Vrijgesteld' },
  { id: 'out', label: 'Niet in de aangifte' }, { id: 'import', label: 'Invoer-btw' }, { id: 'noinvoice', label: 'Bonnetje zonder factuur' },
];
const REGIME_OF_OPTION: Record<string, VatRegime> = { foreign: 'FOREIGN_VAT', exempt: 'EXEMPT', out: 'OUT_OF_SCOPE', import: 'IMPORT_VAT_PAID', noinvoice: 'NO_INVOICE' };

const kindOf = (regime: VatRegime | null | undefined): MoneyKind => (regime === 'IMPORT_VAT_PAID' ? 'import' : regime && NO_VAT_REGIMES.has(regime) ? 'none'
  : regime && REVERSE_CHARGE.has(regime) ? 'reverse' : 'invoice');
/** Whole days from one ISO day to the other; negative when it comes before. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
const ddmm = (day: string | null | undefined): string => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}` : '');
const ibanKey = (text: string | null | undefined): string => (text ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const shortNumber = (text: string): string => (text.length > 11 ? `${text.slice(0, 6)}…${text.slice(-3)}` : text);
const isCurrency = (code: string | null | undefined): code is Currency => CURRENCIES.includes((code ?? '') as Currency);
const currencyOf = (reading: InvoiceReading | null): string => (reading?.currency || 'EUR').toUpperCase();
const printedOf = (reading: InvoiceReading): PrintedTotals => ({ excl: reading.totalExcl, vat: reading.vatAmount, incl: reading.totalIncl, pct: reading.vatPct, lines: reading.vatLines ?? [] });
/** The amount fields he types in. */
type AmountField = 'excl' | 'total' | 'container' | 'euro' | 'foreign' | 'rate';

/**
 * "Factuur boeken" (2026-12-17): one popup for every invoice, from every entry. Desk: the form left, the document
 * right, a read invoice whole without scrolling at 1070 x 800; phone: one column, the document behind one row. It
 * opens at once and fills itself while he looks (violet = filled for him, until he edits it). Excl. btw is the main
 * figure and the total stays exact (invoice-money.ts). Goods, freight and an inspection may go on a container: then
 * Boeken saves the container's purchase invoice instead of a cost. Nothing is booked, linked or created without Boeken.
 * The saving rules of before stay: the bank registration retry, the Odoo lock, the document rule, the duplicates.
 */
@Component({
  selector: 'app-cost-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, Sheet, DateField, EurPipe, DateNlPipe, Icon, PartyField, CostRegimeFields, BankTransactionPicker, InvoiceDocument, InvoicePurposeBlock],
  template: `
    <app-sheet variant="ios" [title]="draft().id ? 'Kost bewerken' : state.costStatementDocument() ? 'Kost boeken' : 'Factuur boeken'" [wide]="true" (closed)="close()">
      <div body class="ks" [class.is-docopen]="docOpen()">
        <div class="ks__grid">
          <div class="ks__form">
            @if (readState() === 'reading') {
              <div class="ks__ai" role="status"><span class="ks__spin" aria-hidden="true"></span><span>AI leest de factuur…</span>
                <button class="ks__link" type="button" (click)="skipReading()">Niet wachten</button></div>
            } @else if (readState() === 'read' && reading(); as r) {
              <div class="ks__ai" role="status"><app-icon name="auto" [size]="15" /><span>Ingevuld door AI</span>
                @if (canReread()) { <button class="ks__link" type="button" (click)="reread()">Nieuw bestand lezen</button> }
                <button class="ks__link" type="button" (click)="showFacts()">{{ factTotal() }} gegevens ›</button></div>
            } @else if (readState() === 'failed') {
              <div class="ks__ai ks__ai--off" role="status"><app-icon name="auto" [size]="15" /><span>{{ failedText() }}</span>
                @if (canReread()) { <button class="ks__link" type="button" (click)="reread()">Opnieuw lezen</button> }</div>
            }
            @if (ambers().length) { <p class="ks__warn" role="status">@for (line of ambers(); track line) { <span>{{ line }}</span> }</p> }
            @for (line of notes(); track line) { <p class="ks__note">{{ line }}</p> }
            @if (sourceError()) { <p class="ks__warn" role="alert">{{ sourceError() }} <button class="ks__link" type="button" (click)="loadSource()">Opnieuw proberen</button></p> }
            @if (bankCreatePending()) {
              @if (state.costBankCreateConflict(); as conflict) {
                <p class="ks__warn" role="alert">{{ conflict }} <button class="ks__link" type="button" [disabled]="state.saving()" (click)="state.reviewCostBankConflict()">Banktransactie vernieuwen en bekijken</button></p>
              } @else { <p class="ks__note" role="status">De vorige registratie is nog niet bevestigd. Bevestig ze opnieuw; er komt geen tweede kost.</p> }
            }
            @if (booked(); as b) {
              <div class="ks__booked">
                <span><b>{{ b.title ?? 'Deze factuur staat al geboekt' }}</b><small>{{ b.text }}</small></span>
                <button class="ks__btn" type="button" (click)="openBooked()">Openen</button>
                @if (canLinkBooked()) { <button class="ks__btn" type="button" [disabled]="state.saving() || !!state.linking()" (click)="linkBooked()">Die kost koppelen</button> }
                @if (!waved()) { <button class="ks__link" type="button" (click)="bookAnyway.set(b.key)">Toch als nieuwe kost</button> }
              </div>
            }

            <fieldset class="ks__fields" [disabled]="bankCreatePending()">
              <div class="ks__f ks__f--combo">
                <span class="ks__lbl"><label for="k-party">Leverancier</label>@if (partyFact(); as fact) { <small [class.is-new]="fact.fresh">{{ fact.text }}</small> }</span>
                @if (sourceLocked()) { <span class="ks__static">{{ draft().party }}</span> }
                @else { <app-party-field fieldId="k-party" [class.is-ai]="ai('party')" [class.is-doubt]="doubt('party')" placeholder="Naam op de factuur" [value]="draft().party ?? ''"
                          [candidates]="state.invoicePartySuggestions()" [maxlength]="200" (valueChange)="typeParty($event)" (picked)="pickParty($event)" (committed)="commitParty()" /> }
              </div>

              <div class="ks__f">
                <span class="ks__lbl">Waarvoor</span>
                <app-invoice-purpose [value]="purpose()" [ai]="ai('purpose')" [disabled]="sourceLocked()" (changed)="setPurpose($event, true)" />
              </div>

              @if (containerMode()) {
                <div class="ks__row ks__row--box">
                  <label class="ks__f"><span class="ks__lbl">Container<small>{{ payeeLabel() }}</small></span>
                    <select class="select" [class.is-ai]="ai('container')" [ngModel]="containerId() ?? ''" (ngModelChange)="pickContainer($event)">
                      @if (containerId() === null) { <option value="">Kies de container…</option> }
                      @for (choice of containers(); track choice.orderId) { <option [value]="choice.orderId">{{ choice.label }}</option> }
                      <option [value]="0">Zonder container</option>
                    </select></label>
                  <label class="ks__f ks__f--main"><span class="ks__lbl">Bedrag</span>
                    <span class="ks__affix"><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" [class.is-ai]="ai('amount')" [class.is-doubt]="doubt('amount')" [ngModel]="shownContainer()"
                      (blur)="leaveAmount()" (ngModelChange)="setContainerAmount($event)" />
                      <select class="select ks__cur" aria-label="Munt" [ngModel]="cCurrency()" (ngModelChange)="setContainerCurrency($event)">@for (code of currencies; track code) { <option [value]="code">{{ code }}</option> }</select></span></label>
                </div>
                @if (agreedLine(); as line) { <p class="ks__sub" [class.is-warn]="line.warn" [class.is-ok]="line.ok">{{ line.text }}</p> }
              } @else {
                <div class="ks__row ks__row--2" [class.ks__row--inv]="purpose() === 'INVESTMENT'">
                  @if (containerField()) {
                    <label class="ks__f"><span class="ks__lbl">Container@if (containerId() === 0) { <small>{{ categoryLabel() }}</small> }</span>
                      <select class="select" [class.is-doubt]="containerAsk()" [ngModel]="containerId() ?? ''" (ngModelChange)="pickContainer($event)">
                        @if (containerId() === null) { <option value="">Kies de container…</option> }
                        @for (choice of containers(); track choice.orderId) { <option [value]="choice.orderId">{{ choice.label }}</option> }
                        <option [value]="0">Zonder container</option>
                      </select></label>
                  } @else {
                    <label class="ks__f"><span class="ks__lbl">Categorie</span>
                      <select class="select" [class.is-ai]="ai('category')" [ngModel]="categoryChoice()" (ngModelChange)="pickCategory($event)">
                        @for (category of categories(); track category.code) { <option [value]="category.code">{{ category.label }}</option> }
                        <option value="__other__">Eigen categorie…</option>
                      </select>
                      @if (customCategory()) { <input class="input" aria-label="Eigen categorie" placeholder="bijv. OPLEIDING" [ngModel]="draft().category" (ngModelChange)="edit({ category: ($event || '').toUpperCase() }, 'category')" /> }</label>
                  }
                  @if (purpose() === 'INVESTMENT') {
                    <label class="ks__f"><span class="ks__lbl">Afschrijven</span>
                      <span class="ks__affix"><input class="input" type="number" min="1" max="50" step="1" inputmode="numeric" aria-label="Afschrijven over, in jaar" [class.is-ai]="ai('years')" [ngModel]="draft().depreciationYears" (ngModelChange)="edit({ depreciationYears: $event === null || $event === '' ? null : +$event }, 'years')" /><i>jaar</i></span></label>
                  }
                  <label class="ks__f"><span class="ks__lbl">Omschrijving</span>
                    <input class="input" maxlength="300" placeholder="Wat werd er gekocht" [class.is-ai]="ai('description')" [ngModel]="draft().description" (ngModelChange)="edit({ description: $event }, 'description')" /></label>
                </div>
                @if (fairCategory()) {
                  <div class="ks__chips" role="group" aria-label="Beurs">
                    @for (fair of fairChips(); track fair.code) { <button class="ks__chip" type="button" [attr.aria-pressed]="!otherFair() && channelCode() === fair.code" (click)="pickFair(fair.code)">{{ fair.label }}</button> }
                    <button class="ks__chip" type="button" [attr.aria-pressed]="otherFair()" (click)="otherFair.set(true)">Andere…</button>
                    @if (otherFair()) {
                      <span class="ks__fairadd"><input class="input" maxlength="120" autocomplete="off" placeholder="Naam van de beurs" aria-label="Nieuwe beurs" [ngModel]="fairLabel()" (ngModelChange)="fairLabel.set($event)" (keydown.enter)="addFair()" />
                        <button class="ks__btn" type="button" [disabled]="!fairLabel().trim() || state.saving()" (click)="addFair()">Toevoegen</button></span>
                    }
                  </div>
                }
                @if (fairQuestion()) {
                  <div class="ks__chips" role="group" aria-label="Btw van de beurs"><span class="ks__q">Btw op deze beursfactuur?</span>
                    <button class="ks__chip" type="button" (click)="pickVat('21')">Belgische btw</button><button class="ks__chip" type="button" (click)="pickVat('reverse')">Btw verlegd</button></div>
                }
              }

              @if (!containerMode()) {
                @if (foreignRow()) {
                  <div class="ks__row ks__row--fx">
                    <div class="ks__f ks__f--main"><label class="ks__lbl" for="k-foreign">Bedrag op de bon</label>
                      <span class="ks__affix"><input id="k-foreign" class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00" [class.is-ai]="ai('amount')" [class.is-doubt]="doubt('amount')"
                        [ngModel]="shownForeign()" (blur)="leaveAmount()" (ngModelChange)="setForeignAmount($event)" />
                        <select class="select ks__cur" aria-label="Munt" [class.is-ai]="ai('amount')" [ngModel]="currency()" (ngModelChange)="setCurrency($event)">@for (code of currencyChoices(); track code) { <option [value]="code">{{ code }}</option> }</select></span></div>
                    <div class="ks__f"><label class="ks__lbl" for="k-rate">Koers<small>{{ currency() }} voor € 1</small></label>
                      <input id="k-rate" class="input" type="number" min="0" step="0.0001" inputmode="decimal" placeholder="0,0000" [ngModel]="shownRate()" (blur)="leaveAmount()" (ngModelChange)="setRateTyped($event)" /></div>
                  </div>
                  @if (rateLine(); as line) { <p class="ks__sub" [class.is-warn]="line.warn">{{ line.text }}</p> }
                }
                <div class="ks__row ks__row--money">
                  @if (kind() !== 'import') {
                    <label class="ks__f ks__f--main"><span class="ks__lbl">Excl. btw</span>
                      <span class="ks__affix ks__affix--eur"><i>€</i><input class="input" type="number" step="0.01" inputmode="decimal" placeholder="0,00" [attr.data-initial-focus]="!state.desk() || draft().id || reading() || pending().length ? null : ''"
                        [class.is-ai]="ai('amount')" [class.is-doubt]="doubt('amount')" [readOnly]="sourceLocked()" [ngModel]="shownExcl()" (blur)="leaveAmount()" (ngModelChange)="setExcl($event)" /></span></label>
                  }
                  <label class="ks__f"><span class="ks__lbl">Btw</span>
                    <select class="select" [class.is-ai]="vatChoice() && (ai('vatRegime') || ai('vatPct'))" [class.is-doubt]="doubt('vatRegime') || (!vatChoice() && !!reading())" [disabled]="sourceLocked()" [ngModel]="vatChoice()" (ngModelChange)="pickVat($event)">
                      @if (!vatChoice()) { <option value="">Kies…</option> }
                      @for (option of rateOptions(); track option.id) { <option [value]="option.id">{{ option.label }}</option> }
                      <option disabled>──────</option>
                      @for (option of regimeOptions; track option.id) { <option [value]="option.id">{{ option.label }}</option> }
                    </select></label>
                  <div class="ks__f"><span class="ks__lbl"><label for="k-total">{{ kind() === 'import' ? 'Invoer-btw' : 'Totaal' }}</label>
                      @if (!foreignRow() && !sourceLocked() && kind() !== 'import') {
                        <select class="ks__munt" aria-label="Munt" [ngModel]="currency()" (ngModelChange)="setCurrency($event)">@for (code of currencyChoices(); track code) { <option [value]="code">{{ code }}</option> }</select>
                      }</span>
                    <span class="ks__affix ks__affix--eur"><i>€</i><input id="k-total" class="input" type="number" step="0.01" inputmode="decimal" placeholder="0,00" [class.is-ai]="ai('amount')" [class.is-doubt]="doubt('amount')"
                      [readOnly]="totalLocked()" [ngModel]="shownTotal()" (blur)="leaveAmount()" (ngModelChange)="setTotal($event)" /></span></div>
                </div>
                @if (moneyLine() ?? (vatChoice() === 'other' ? noLine : null); as line) { <p class="ks__sub" [class.is-ok]="line.ok" [class.is-warn]="line.warn">{{ line.text }}
                  @if (vatChoice() === 'other') { <span class="ks__rate"><input class="input" type="number" min="0" max="100" step="0.01" inputmode="decimal" aria-label="Ander btw-tarief" [ngModel]="money().pct" (ngModelChange)="setOtherRate($event)" /><i>%</i></span> }
                  @if (kind() === 'reverse') { <select class="ks__mini" aria-label="Tarief voor de aangifte" [ngModel]="money().pct ?? 21" (ngModelChange)="setReverseRate(+$event)"><option [value]="21">21 %</option><option [value]="12">12 %</option><option [value]="6">6 %</option>
                    @if (oddReverse(); as odd) { <option [value]="odd">{{ odd }} %</option> }</select> }
                </p> }
                @if (askCountry()) {
                  <label class="ks__f ks__f--inline"><span class="ks__lbl">Land van de leverancier</span>
                    <select class="select" [class.is-doubt]="!draft().supplierCountry" [ngModel]="draft().supplierCountry ?? ''" (ngModelChange)="pickCountry($event)">
                      <option value="">Kies een land…</option>
                      @for (choice of countryOptions(); track choice.code) { <option [value]="choice.code">{{ choice.name }}</option> }
                    </select></label>
                }
              }

              <div class="ks__row" [class.ks__row--two]="containerMode() && cCurrency() === 'EUR'">
                <label class="ks__f"><span class="ks__lbl">Factuurnummer</span>
                  <input class="input" maxlength="100" [readOnly]="sourceLocked()" [class.is-ai]="ai('reference')" [class.is-doubt]="doubt('reference')" [ngModel]="draft().reference" (ngModelChange)="edit({ reference: $event }, 'reference')" /></label>
                <div class="ks__f"><span class="ks__lbl">{{ importVat() ? 'Datum douanedocument' : 'Factuurdatum' }}</span>
                  @if (sourceLocked()) { <span class="ks__static">{{ draft().date | dateNl }}</span> }
                  @else { <app-date-field fieldId="k-date" [class.is-ai]="ai('date')" [class.is-doubt]="doubt('date')" [value]="draft().date" (valueChange)="edit({ date: $event }, 'date')" /> }</div>
                @if (containerMode()) {
                  @if (cCurrency() !== 'EUR') {
                    <label class="ks__f"><span class="ks__lbl">In euro</span>
                      <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="orderkoers" [ngModel]="shownEuro()" (blur)="leaveAmount()" (ngModelChange)="setContainerEuro($event)" /></label>
                  }
                } @else {
                  <div class="ks__f"><span class="ks__lbl">Vervalt op</span>
                    <app-date-field fieldId="k-due" [class.is-ai]="ai('dueDate')" [class.is-doubt]="doubt('dueDate')" [value]="draft().dueDate ?? ''" (valueChange)="edit({ dueDate: $event || null }, 'dueDate'); state.costDueError.set('')" />
                    @if (dueProblem() || state.costDueError(); as problem) { <small class="ks__err" role="alert">{{ problem }}</small> }</div>
                }
              </div>

              <div class="ks__pay">
                @if (payments().length) {
                  <span class="ks__paytext"><b>Betalingen</b> {{ paidSummary() }}</span>
                } @else if (selectedBank() && becomingPaid()) {
                  <span class="ks__paytext" [class.is-ai]="bankFromOffer()"><app-icon name="check" [size]="15" />{{ bankWords() }} {{ bankDay() }} · {{ abs(selectedBank()!.amountEur) | eur }}@if (selectedBank()!.wholeEur; as whole) { van {{ abs(whole) | eur }} }</span>
                  @if (!bankOrigin() || !draft().id) { <button class="ks__link" type="button" (click)="unlinkBank()">Wijzigen</button> }
                } @else {
                  <div class="ks__seg" role="radiogroup" aria-label="Betaling">
                    <button type="button" role="radio" [attr.aria-checked]="!draft().paidOn" (click)="setPaid(false)">Nog te betalen</button>
                    <button type="button" role="radio" [attr.aria-checked]="!!draft().paidOn" [class.is-ai]="ai('paidOn')" (click)="setPaid(true)">Al betaald</button>
                  </div>
                  @if (draft().paidOn) { <app-date-field class="ks__paydate" fieldId="k-paid" [value]="draft().paidOn ?? ''" (valueChange)="edit({ paidOn: $event || null }, 'paidOn')" />
                    @if (!pickerOpen() && !bankOffer()) { <button class="ks__link" type="button" (click)="pickerOpen.set(true)">Transactie kiezen</button> } }
                  @if (bankOffer(); as offer) {
                    <span class="ks__offer"><app-icon name="auto" [size]="14" />Transactie {{ lineDay(offer) }} · {{ abs(offer.amountEur) | eur }}
                      <button class="ks__btn ks__btn--ai" type="button" (click)="takeOffer(offer)">Koppelen</button></span>
                  }
                }
              </div>
              @if (gapText(); as text) {
                <div class="ks__chips" role="group" aria-label="Welk bedrag boek je"><span class="ks__q">{{ text }}</span>
                  <button class="ks__chip" type="button" [attr.aria-pressed]="gapChoice() === 'invoice'" (click)="pickGap('invoice')">{{ gapInvoiceLabel() }}</button>
                  <button class="ks__chip" type="button" [attr.aria-pressed]="gapChoice() === 'bank'" (click)="pickGap('bank')">Alleen {{ abs(selectedBank()!.amountEur) | eur }}</button></div>
              }
              @if (aboveLine(); as above) {
                <p class="ks__sub">{{ above.text }}@if (above.choice) { <button class="ks__link" type="button" (click)="pickAbove(above.choice.answer)">{{ above.choice.label }}</button> }</p>
              }
              @if (pickerOpen() && !payments().length && draft().paidOn && !selectedBank() && becomingPaid()) {
                <app-bank-transaction-picker direction="OUTGOING" [amount]="abs(totalNow() ?? 0)" [selected]="selectedBank()" [disabled]="state.saving()" [startOpen]="true" [openParts]="true" (selectedChange)="chooseBank($event)" />
              }

              @if (containerMode()) {
                <label class="ks__f"><span class="ks__lbl">Notitie</span>
                  <input class="input" maxlength="500" [ngModel]="draft().notes" (ngModelChange)="edit({ notes: $event }, 'notes')" /></label>
              } @else {
                <details class="ks__more" [open]="moreOpen()" (toggle)="moreOpen.set($any($event.target).open)">
                  <summary><span>Meer</span>@if (moreSummary(); as text) { <small>{{ text }}</small> }<app-icon name="chevron-right" [size]="14" /></summary>
                  <div class="ks__morebody">
                    <details app-cost-regime-fields class="fin-disclosure" [class.is-ai-box]="ai('vatRegime')" [(open)]="regimeOpen" [value]="regimeValue()" [category]="draft().category"
                             [amountExclEur]="money().excl ?? 0" [countries]="state.countryChoices()" [date]="draft().date" (changed)="applyRegime($event)"></details>
                    <div class="ks__row ks__row--2">
                      <label class="ks__f"><span class="ks__lbl">Kanaal of beurs</span>
                        <select class="select" [class.is-ai]="ai('salesChannel')" [ngModel]="draft().salesChannel ?? ''" (ngModelChange)="edit({ salesChannel: $event || null }, 'salesChannel')">
                          <option value="">Algemene kost</option>
                          @for (channel of channels(); track channel.code) { <option [value]="channel.code">{{ channel.label }}</option> }
                          @if (fairChoices().length) { <optgroup label="Beurzen">@for (fair of fairChoices(); track fair.code) { <option [value]="fair.code">{{ fair.label }}</option> }</optgroup> }
                        </select></label>
                      <label class="ks__f"><span class="ks__lbl">Betaalreferentie</span>
                        <input class="input" maxlength="140" placeholder="+++…+++" [class.is-ai]="ai('paymentReference')" [class.is-doubt]="doubt('paymentReference')" [ngModel]="draft().paymentReference ?? ''" (ngModelChange)="edit({ paymentReference: $event }, 'paymentReference')" /></label>
                    </div>
                    <label class="ks__f"><span class="ks__lbl">Notities</span>
                      <textarea class="textarea" rows="2" [ngModel]="draft().notes" (ngModelChange)="edit({ notes: $event }, 'notes')"></textarea></label>
                    @if (draft().id) { <a class="ks__link" routerLink="/files" [queryParams]="{ view: 'cost', doel: draft().id }" (click)="close()">Documenten van deze kost ›</a> }
                  </div>
                </details>
              }
              @if (draft().id && !state.desk()) { <button class="ks__delete" type="button" [disabled]="state.saving()" (click)="state.deleteCost(draft())">Verwijderen</button> }
            </fieldset>

            <button class="ks__docrow" type="button" (click)="showDocument(true)"><app-icon [name]="docCount() ? 'document' : 'upload'" [size]="17" />
              <span>{{ docCount() ? 'Factuur bekijken' : 'Factuur toevoegen' }}@if (docCount()) { <small>{{ docName() }}</small> }</span><app-icon name="chevron-right" [size]="15" /></button>
          </div>

          <app-invoice-document class="ks__doc" [files]="pending()" [assets]="shownAssets()" [droppable]="!draft().id" [read]="filledFrom()" [reading]="reading()" [phone]="!state.desk()" [disabled]="bankCreatePending()"
            [closable]="docOpen()" [mailKey]="mailKey()" [(tab)]="docTab" (added)="add($event)" (removed)="unqueue($event)" (dropped)="dropCarried($event)" (taken)="add([$event])" (closed)="showDocument(false)" />
        </div>
      </div>
      <div foot style="display:contents">
        @if (draft().id && state.desk()) { <button class="btn btn--danger" type="button" [disabled]="state.saving()" (click)="state.deleteCost(draft())">Verwijderen</button> }
        <span class="ks__foot" [class.is-missing]="!!missing()">{{ footLine() }}</span>
        <button class="btn btn--primary" type="button" [disabled]="state.saving() || busy() || !!missing() || (bankCreatePending() && !!state.costBankCreateConflict())" (click)="save()">
          {{ state.saving() || busy() ? 'Bezig…' : bankCreatePending() ? 'Registratie bevestigen' : draft().id ? 'Bewaar' : 'Boeken' }}</button>
      </div>
    </app-sheet>
  `,
  styles: `
    @use '../../../styles/ai-fields' as ai;
    @include ai.fields;
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      :host ::ng-deep .sheet--wide { max-width: min(1180px, 94vw); }
    }
    .ks { container-type: inline-size; }
    .ks__grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; align-items: start; }
    .ks__form { display: grid; gap: 10px; align-content: start; min-width: 0; }
    .ks__doc { display: none; }
    .ks.is-docopen .ks__form { display: none; }
    .ks.is-docopen .ks__doc { display: flex; height: calc(100dvh - 190px); min-height: 380px; }
    @container (min-width: 720px) {
      .ks__grid { grid-template-columns: minmax(0, 1fr) minmax(0, .92fr); }
      .ks.is-docopen .ks__form { display: grid; }
      .ks__doc, .ks.is-docopen .ks__doc { display: flex; position: sticky; top: 0; height: min(660px, calc(88dvh - 150px)); min-height: 0; }
      .ks__docrow { display: none !important; }
    }
    /* His browser pane (866 px): still the form beside the document, a little tighter. */
    @container (min-width: 720px) and (max-width: 899.98px) {
      .ks__grid { grid-template-columns: minmax(0, 1.16fr) minmax(0, .84fr); gap: 14px; }
      .ks .input, .ks .select { padding-inline: 10px; font-size: 14.5px; }
      .ks .select { padding-right: 26px; background-position: right 8px center; }
      .ks app-date-field ::ng-deep .input { padding: 0 28px 0 10px; font-size: 14.5px; }
      .ks app-date-field ::ng-deep :is(.datefield__btn, .datefield__native) { right: 0; width: 28px; }
    }
    /* The folded Duo and a small phone: the two dates beside each other keep their year. */
    @container (max-width: 360px) {
      .ks app-date-field ::ng-deep .input { padding: 0 28px 0 10px; }
      .ks app-date-field ::ng-deep :is(.datefield__btn, .datefield__native) { right: 0; width: 28px; }
    }
    .ks__fields { display: grid; gap: 10px; min-width: 0; margin: 0; padding: 0; border: 0; }
    .ks__f { display: grid; gap: 3px; min-width: 0; align-content: start; }
    .ks__f--inline { max-width: 320px; }
    .ks__f--combo { position: relative; }
    .ks__lbl { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; font-size: 12px; font-weight: 600; color: var(--muted); }
    .ks__lbl label { color: inherit; }
    .ks__lbl small { min-width: 0; overflow: hidden; font-size: 11.5px; font-weight: 600; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
    .ks__lbl small.is-new { color: var(--ai-ink); }
    .ks__static { display: flex; align-items: center; min-height: 34px; color: var(--ink); overflow-wrap: anywhere; }
    .ks__row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .ks__row--2, .ks__row--two { grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); }
    .ks__row--inv { grid-template-columns: minmax(0, 1fr) 104px minmax(0, 1fr); }
    .ks__row--money { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.15fr) minmax(0, 1fr); }
    .ks__row--box { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
    .ks__row--fx { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); }
    .ks .input, .ks .select, .ks .textarea { min-width: 0; width: 100%; }
    .ks__affix { position: relative; display: flex; align-items: center; min-width: 0; }
    .ks__affix--eur i { position: absolute; left: 10px; color: var(--muted); font-style: normal; pointer-events: none; }
    .ks .ks__affix--eur .input { padding-left: 24px; }
    .ks__affix > i:last-child:not(:first-child) { margin-left: 6px; color: var(--muted); font-style: normal; }
    .ks .ks__f--main .input { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .ks__row--money .input { font-variant-numeric: tabular-nums; }
    .ks .ks__cur { flex: none; align-self: stretch; width: auto; min-width: 70px; margin-left: 6px; padding-left: 10px; padding-right: 24px; background-position: right 8px center; }
    .ks__munt { flex: none; height: 18px; margin: -2px 0; padding: 0; border: 0; background: transparent; color: var(--ink-2); font: inherit; cursor: pointer; }
    .ks__sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: -4px 0 0; font-size: 12.5px; color: var(--ink-2); }
    .ks__sub.is-ok { color: var(--ok); }
    .ks__sub.is-warn { color: var(--warn); }
    .ks__rate { display: inline-flex; align-items: center; gap: 4px; }
    .ks__rate .input { width: 76px; min-height: 28px; padding: 2px 6px; }
    .ks__mini { height: 26px; border: 1px solid var(--line-strong); border-radius: 7px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12px; }
    .ks__ai { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-height: 34px; padding: 6px 10px; border: 1px solid var(--ai-line); border-radius: 10px;
      background: var(--ai-soft); color: var(--ai-ink); font-size: 13px; font-weight: 600; }
    .ks__ai app-icon { color: var(--ai); }
    .ks__ai > span { flex: 1; min-width: 0; }
    .ks__ai--off { border-color: var(--line); background: var(--surface-2); color: var(--ink-2); }
    .ks__ai--off app-icon { color: var(--muted); }
    .ks__ai > .ks__spin { flex: none; width: 15px; height: 15px; border: 2px solid var(--ai-line); border-top-color: var(--ai); border-radius: 50%; animation: ks-spin .8s linear infinite; }
    @keyframes ks-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .ks__spin { animation: none; } }
    .ks__warn, .ks__note { margin: 0; font-size: 12.5px; line-height: 1.4; }
    .ks__warn { display: grid; gap: 2px; padding: 5px 10px; border-radius: 8px; background: var(--warn-soft); color: var(--warn); }
    .ks__note { color: var(--muted); }
    .ks__err { color: var(--danger); font-size: 12px; }
    .ks__link { padding: 0; border: 0; background: none; color: var(--accent, var(--ink)); font: inherit; font-size: 12.5px; font-weight: 650; text-decoration: underline;
      text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); text-underline-offset: 2px; cursor: pointer; }
    .ks__ai .ks__link { color: var(--ai-ink); }
    .ks__btn { min-height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
    .ks__btn--ai { border-color: var(--ai); background: var(--ai); color: var(--surface); }
    .ks__btn:disabled { opacity: .55; cursor: default; }
    .ks__booked { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 10px; border-radius: 10px; background: var(--warn-soft); }
    .ks__booked > span { display: grid; flex: 1 1 200px; min-width: 0; font-size: 13px; color: var(--ink); }
    .ks__booked small { color: var(--ink-2); font-size: 12px; overflow-wrap: anywhere; }
    .ks__chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .ks__q { font-size: 12.5px; color: var(--ai-ink); font-weight: 600; }
    .ks__chip { min-height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--ink-2); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .ks__chip[aria-pressed='true'] { border-color: var(--ink); background: var(--ink); color: var(--surface); }
    .ks__fairadd { display: flex; gap: 6px; flex: 1 1 240px; }
    .ks__pay { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; min-height: 34px; }
    .ks__paytext { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink); }
    .ks__paytext app-icon { color: var(--ok); }
    .ks__paytext.is-ai { padding: 3px 8px; border-radius: 8px; background: var(--ai-soft); color: var(--ai-ink); }
    .ks__seg { display: inline-flex; padding: 2px; border-radius: 9px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .ks__seg button { min-height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: none; color: var(--ink-2); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .ks__seg button[aria-checked='true'] { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .12); }
    .ks__seg button[aria-checked='true'].is-ai { color: var(--ai-ink); box-shadow: 0 0 0 1px var(--ai-edge); }
    .ks__paydate { width: 132px; }
    .ks__offer { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 3px 4px 3px 8px; border: 1px solid var(--ai-line); border-radius: 9px; background: var(--ai-soft);
      color: var(--ai-ink); font-size: 12.5px; font-weight: 600; }
    .ks__offer app-icon { color: var(--ai); }
    .ks__more { border-top: 1px solid var(--line); }
    .ks__more > summary { display: flex; align-items: center; gap: 8px; min-height: 36px; list-style: none; cursor: pointer; font-size: 13px; font-weight: 650; color: var(--ink-2); }
    .ks__more > summary::-webkit-details-marker { display: none; }
    .ks__more > summary small { flex: 1; min-width: 0; overflow: hidden; color: var(--muted); font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
    .ks__more > summary app-icon { margin-left: auto; color: var(--muted); transition: transform .15s; }
    .ks__more[open] > summary app-icon { transform: rotate(90deg); }
    .ks__morebody { display: grid; gap: 10px; padding: 0 0 6px; }
    .ks__delete { justify-self: stretch; min-height: 44px; border: 0; border-radius: 12px; background: var(--surface-2); color: var(--danger); font: inherit; font-weight: 600; }
    .ks__docrow { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-2);
      color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; text-align: left; cursor: pointer; }
    .ks__docrow > span { display: grid; flex: 1; min-width: 0; }
    .ks__docrow small { overflow: hidden; color: var(--muted); font-size: 12px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
    .ks__foot { flex: 1; min-width: 0; align-self: center; font-size: 12.5px; color: var(--ink-2); overflow-wrap: anywhere; }
    .ks__foot.is-missing { color: var(--warn); }
    .ks .is-ai-box { border-radius: 10px; box-shadow: 0 0 0 1px var(--ai-edge); }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .ks { padding: 4px 16px 16px; }
      .ks__row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .ks__row > :first-child:nth-last-child(3) { grid-column: 1 / -1; }
      .ks__row--2, .ks__row--two, .ks__row--box { grid-template-columns: minmax(0, 1fr); }
      .ks__row--inv { grid-template-columns: 124px minmax(0, 1fr); }
      .ks__row--fx { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); }
      .ks__row--money { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
      .ks__row--money > .ks__f--main { grid-column: 1 / -1; }
      .ks__lbl { font-size: 13px; }
      .ks__chip, .ks__seg button, .ks__btn { min-height: 36px; font-size: 14px; }
      .ks__foot { font-size: 12px; }
    }
    @media (hover: hover) { .ks__chip:not([aria-pressed='true']):hover, .ks__btn:not(:disabled):not(.ks__btn--ai):hover { border-color: var(--ink-2); } }
  `,
})
export class CostSheet {
  readonly state = inject(FinanceState);
  private readonly financeApi = inject(FinanceApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly banking = inject(BankingApi);
  private readonly ui = inject(Ui);
  private readonly readingState = inject(InvoiceReadingState, { optional: true });
  private readonly mail = inject(MailInvoiceState, { optional: true });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly abs = Math.abs;
  readonly currencies = CURRENCIES;
  readonly regimeOptions = REGIME_OPTIONS;

  readonly draft = linkedSignal<CompanyCost>(() => this.state.costDraft() ?? blankCost(this.state.today()));
  private readonly costId = computed(() => this.draft().id);
  /** What he edited by hand: a reading or a name never overwrites it. */
  private readonly touched = signal<ReadonlySet<string>>(new Set());
  /** The values filled for him and not edited since (violet). */
  readonly aiMarks = signal<ReadonlySet<string>>(new Set());
  ai(field: string): boolean { return this.aiMarks().has(field); }

  /* ---- Odoo source: an Odoo bill keeps its figures */
  readonly source = signal<CostOdooSource | null>(null);
  readonly sourceLoading = signal(false);
  readonly sourceError = signal('');
  readonly sourceLocked = computed(() => !!this.source() || this.sourceLoading() || !!this.sourceError());

  /* ---- the bank */
  readonly bankOrigin = this.state.costBankTransaction;
  readonly selectedBank = signal<BankStatementLine | null>(this.bankOrigin());
  readonly bankCreatePending = computed(() => !this.draft().id && !!this.state.costBankCreatePending() && this.state.costBankCreatePending()?.line.id === this.selectedBank()?.id);
  /** A likely transaction the reading found (offered, never linked by itself). */
  readonly bankOffer = signal<BankStatementLine | null>(null);
  readonly bankFromOffer = signal(false);
  readonly pickerOpen = signal(false);
  /** His answer to "Wat boek je?", while the transaction is not the invoice's total. */
  readonly gapChoice = signal<GapAnswer | null>(null);

  /* ---- the reading */
  private readonly entry = this.readingState?.noteFor(this.state.costDraft()) ?? null;
  /** The rest of a customs invoice whose VAT is booked (2026-12-17): that first cost is no earlier booking of this one. */
  private readonly rest = this.entry?.rest ?? null;
  readonly reading = signal<InvoiceReading | null>(null);
  readonly proposal = signal<InvoiceProposal | null>(null);
  readonly readState = signal<'idle' | 'reading' | 'read' | 'failed'>('idle');
  readonly failedText = signal(NOT_READ);
  private readonly readFileNow = signal<File | null>(null);
  /** The file whose reading stands in the form; the document beside it is that one. */
  readonly filledFrom = signal<File | null>(null);
  /** The name that reading gave: its VAT number, IBAN and address belong to that name only. */
  private readName: string | null = null;
  /** Every file read in this popup: only one that never was is offered as 'Nieuw bestand lezen'. */
  private readonly readFiles = new Set<File>();
  private learn: PartyFacts | null = this.entry?.learn ?? null;
  /** Counts the readings: the answer of one that was overtaken, or whose file went, is dropped. */
  private readTicket = 0;
  /** The form as it was before a reading filled it: another file starts from there, never from the last invoice. */
  private unread: { draft: CompanyCost; own: Money; touched: ReadonlySet<string>; marks: ReadonlySet<string>; purpose: InvoicePurpose; containerId: number | null; regimeUnsure: boolean;
    typed: number | null; currency: string; rate: number | null } | null = null;
  /** What he edited since the first reading: it belongs to the invoice that stood there. */
  private since = new Set<string>();
  readonly factTotal = computed(() => (this.reading() ? factCount(this.reading()!) : 0));

  /*
   * ---- the amount has one source: `own`, what the invoice says in euro, as read, typed or stored. `money` is what he sees
   * and books: `own` with the linked transaction worked into it (invoice-money.ts). Linking, "Wijzigen" and "Wat boek je?"
   * write no amount, so nothing old can come back.
   */
  readonly kind = computed(() => kindOf(this.draft().vatRegime));
  readonly importVat = computed(() => this.kind() === 'import');
  private readonly own = signal<Money>(emptyMoney());
  /** `own`, or while the invoice's euro is not known, what its currency comes to at the rate. */
  private readonly base = computed<Money>(() => this.rated() ?? this.own());
  private readonly ownTotal = computed(() => totalOfMoney(this.base(), this.kind()));
  /** The transaction on this cost, while it becomes paid. */
  private readonly line = computed(() => (this.selectedBank() && this.becomingPaid() ? this.selectedBank() : null));
  /** The invoice is in another currency: a transaction gives the euro. */
  private readonly foreign = computed(() => this.currency() !== 'EUR');
  /** Such an invoice as it prints its amounts, for the proportion of excl. and the total; a rate of his own counts. */
  private readonly printed = computed<Money | null>(() => {
    const reading = this.reading(), kind = this.kind(), pct = this.own().pct;
    const money = reading && this.foreign() ? moneyOfInvoice(printedOf(reading), kind) : null;
    return money && pct !== null && (kind === 'reverse' || money.pct === null || !this.free('vatPct')) ? pickRate(money, pct, kind) : money;
  });
  private roleFor(answer: GapAnswer | null): BankRole | null {
    const line = this.line();
    return line ? bankRole(this.base(), line.amountEur, this.kind(), { stored: !!this.draft().id, foreign: this.foreign(), answer }) : null;
  }
  /** What the transaction is for the amount; null without one. */
  private readonly role = computed(() => this.roleFor(this.gapChoice()));
  readonly money = computed<Money>(() => {
    const line = this.line(), role = this.role();
    const money = line && role ? moneyOnBank(this.base(), line.amountEur, this.kind(), role, this.printed()) : this.base();
    /* Foreign VAT cannot be reclaimed: without a rate the whole amount is the cost, nothing to ask. */
    return this.draft().vatRegime === 'FOREIGN_VAT' && money.excl === null && money.incl !== null ? pickRate(money, 0, 'invoice') : money;
  });
  /**
   * The amount field he is typing in shows exactly what he typed until he leaves it (or taps something that moves the
   * amount: on an iPhone a button does not take the focus); whether the total is held was settled at his first key.
   */
  readonly typing = signal<{ field: AmountField; value: number | null; held: boolean; from: Money } | null>(null);
  /** A total that is emptied and left empty gives back what stood there. */
  leaveAmount(): void {
    const typing = this.typing();
    if (typing?.value === null && (typing.field === 'total' || (typing.field === 'container' && this.cCurrency() === 'EUR' && this.kind() !== 'import'))) this.own.set(typing.from);
    this.typing.set(null);
  }
  readonly totalNow = computed(() => (this.sourceLocked() ? cashTotalOf(this.draft()) : totalOfMoney(this.money(), this.kind())));
  readonly shownExcl = computed(() => this.shown(this.sourceLocked() ? this.draft().amountExclEur : this.money().excl, 'excl'));
  readonly shownTotal = computed(() => this.shown(this.totalNow(), 'total'));
  private shown(value: number | null | undefined, field: AmountField): string | number | null {
    const typing = this.typing();
    if (typing?.field === field) return typing.value;
    return value === null || value === undefined || !Number.isFinite(value) ? null : value.toFixed(2);
  }
  readonly totalLocked = computed(() => this.sourceLocked() || this.kind() === 'reverse' || (this.money().totalFixed && this.typing()?.field !== 'total'));
  readonly stored = computed(() => {
    const draft = this.draft();
    if (!this.sourceLocked()) return storedOf(this.money(), this.kind());
    /* An Odoo bill keeps its figures; btw verlegd needs the rate he declares it at. */
    return { amountExclEur: draft.amountExclEur, amountInclEur: draft.amountInclEur ?? null, vatPct: this.kind() === 'reverse' ? this.money().pct || draft.vatPct || 21 : this.kind() === 'none' ? null : draft.vatPct };
  });

  /* ---- what it is for */
  readonly purpose = signal<InvoicePurpose>(purposeOfCost(this.draft()));
  /** null: not chosen yet; 0 (NO_CONTAINER): without; else the order id. */
  readonly containerId = signal<number | null>(null);
  /** The currency of the paper, and its total in it while that is not the euro (or beside import VAT). One pair, for a cost and a container. */
  readonly currency = signal<string>('EUR');
  private readonly cTyped = signal<number | null>(null);
  /** A container takes euro, dollars and yuan; its invoice in anything else goes on it in euro. */
  readonly cCurrency = computed<Currency>(() => { const code = this.currency(); return isCurrency(code) ? code : 'EUR'; });
  private readonly wholeTotal = computed(() => (this.kind() === 'import' ? this.reading()?.totalIncl ?? this.ownTotal() : this.ownTotal() ?? this.totalNow()));
  readonly cAmount = computed(() => (this.currency() === this.cCurrency() ? this.cTyped() : null) ?? (this.cCurrency() === 'EUR' ? this.wholeTotal() : null));
  readonly cEur = computed(() => (this.cCurrency() === 'EUR' || this.kind() === 'import' ? null : this.ownTotal()));

  /* ---- another currency on a cost (2027-01-01): what the receipt prints and the rate give the euro, until a transaction or he says what it was */
  /** The stored rate, or the one he typed. */
  private readonly rateTyped = signal<number | null>(null);
  private readonly rateDay = computed(() => this.draft().date);
  private readonly ecb = signal<EcbRate | null>(null);
  private readonly rateState = signal<'idle' | 'busy' | 'none'>('idle');
  private readonly ratePrinted = computed(() => (currencyOf(this.reading()) === this.currency() ? printedRate(this.reading()?.exchangeRate, this.ecb()?.rate) : null));
  private readonly rateBase = computed(() => this.rateTyped() ?? this.ratePrinted() ?? this.ecb()?.rate ?? null);
  private readonly rated = computed<Money | null>(() => {
    const kind = this.kind(), own = this.own();
    if (!this.foreign() || kind === 'import' || this.sourceLocked() || (this.containerMode() && this.cCurrency() !== 'EUR') || totalOfMoney(own, kind)) return null;
    const amount = this.cTyped(), euro = euroAt(amount, this.rateBase());
    if (!euro) return null;
    const printed = this.printed(), whole = printed && kind === 'invoice' && cents(totalOfMoney(printed, kind)) === cents(amount);
    return { ...(whole ? inProportion(printed, euro, kind) : typeTotal({ ...emptyMoney(), pct: own.pct }, euro, kind)), totalFixed: false };
  });
  readonly foreignRow = computed(() => this.foreign() && !this.containerMode() && this.kind() !== 'import' && !this.sourceLocked());
  readonly currencyChoices = computed(() => (COST_CURRENCIES.includes(this.currency()) ? COST_CURRENCIES : [...COST_CURRENCIES, this.currency()]));
  readonly shownForeign = computed(() => this.shown(this.cTyped(), 'foreign'));
  /** The euro came from the bank, the invoice or his hand: the rate is what the two amounts come to. */
  private readonly rateFollows = computed(() => {
    const amount = this.cTyped(), total = this.totalNow();
    if (!amount || !total) return false;
    const euro = euroAt(amount, this.rateBase());
    return this.role() === 'total' || (!this.rated() && (!euro || cents(euro) !== cents(total)));
  });
  readonly shownRate = computed(() => {
    const typing = this.typing();
    if (typing?.field === 'rate') return typing.value;
    const rate = this.rateFollows() ? this.cTyped()! / this.totalNow()! : this.rateBase();
    return rate ? rate.toFixed(4) : null;
  });
  readonly rateLine = computed<{ text: string; warn: boolean } | null>(() => {
    const ecb = this.ecb(), code = this.currency();
    if (this.rateFollows()) return { text: this.role() === 'total' ? 'Euro volgens de banktransactie' : 'Koers volgens het eurobedrag', warn: false };
    const typed = this.rateTyped();
    if (typed && typed.toFixed(4) !== ecb?.rate.toFixed(4)) return ecb ? { text: `Eigen koers · ECB ${ddmm(ecb.day)}: ${ecb.rate.toFixed(4).replace('.', ',')}`, warn: false } : null;
    if (!typed && this.ratePrinted()) return { text: 'Koers van de bon', warn: false };
    if (ecb) return { text: `ECB-koers van ${ddmm(ecb.day)}`, warn: false };
    if (this.rateState() === 'busy') return { text: 'Koers ophalen…', warn: false };
    return this.rateState() === 'none' ? { text: `Geen ECB-koers gevonden voor ${code}: vul de koers of het eurobedrag in`, warn: true } : null;
  });

  private containerDocument: { id: number; file: File; orderId: number; refused: boolean } | null = null;
  readonly busy = signal(false);

  /* ---- documents */
  readonly pending = signal<File[]>(this.state.costFiles());
  readonly attached = computed(() => this.state.attachmentsFor(this.draft().id));
  readonly shownAssets = computed(() => (this.draft().id ? this.attached() : this.state.costCarriedDocuments()));
  readonly docCount = computed(() => this.pending().length + this.shownAssets().length);
  readonly docName = computed(() => this.shownAssets()[0]?.originalFilename || this.shownAssets()[0]?.name || this.pending()[0]?.name || '');
  readonly docOpen = signal(false);
  private formTop = 0;
  readonly docTab = signal<'doc' | 'facts'>('doc');
  /** "Btw-regeling kiezen…" on a cost, or a stored cost without a regime: Meer opens on the regime. */
  readonly moreOpen = signal(!!this.draft().id && (this.state.costSheetFocus() === 'regime' || !this.draft().vatRegime));
  readonly regimeOpen = signal(!!this.draft().id && (this.state.costSheetFocus() === 'regime' || !this.draft().vatRegime));

  /** No new cost without its document (owner rule 2026-12-10): a file, a Bankkosten/Rente statement, or a receipt without invoice by his hand. */
  private readonly noInvoiceHand = signal(false);
  private readonly needsDocument = computed(() => !this.draft().id && !this.state.costStatementDocument() && !this.bankCreatePending()
    && !this.pending().length && !this.state.costCarriedDocuments().length);
  readonly documentMissing = computed(() => this.needsDocument() && !(this.draft().vatRegime === 'NO_INVOICE' && this.noInvoiceHand()));
  readonly mailKey = computed(() => (this.mail?.available() && this.documentMissing() && !this.draft().id ? 'sheet' : null));
  private mailSearched = '';

  /* ---- regime */
  /** The regime came from a reading or a rule that was not sure: it books 'te bevestigen' unless he touches it. */
  private readonly regimeUnsure = signal(false);
  readonly regimeValue = computed(() => {
    const draft = this.draft(), stored = this.stored();
    return { ...draft, ...stored, vatRegimeConfirmed: !this.regimeUnsure() || !this.free('vatRegime') };
  });

  /** The form as the popup opened, before any name or reading filled it. */
  private start: CompanyCost = this.draft();

  constructor() {
    /* "Bonnetje zonder factuur" is only ever his own pick: a copy or a pattern asks again. */
    if (!this.draft().id && !this.bankCreatePending() && this.draft().vatRegime === 'NO_INVOICE') this.write({ vatRegime: null, vatRegimeConfirmed: false });
    const draft = this.draft(), kind = kindOf(draft.vatRegime);
    /* The amount as the popup opens: on a transaction or a blank cost only the rate, else the stored or copied figures. */
    const pendingRegistration = this.bankCreatePending();
    const bank = this.bankOrigin();
    if (!draft.id && !pendingRegistration && (bank || (!(draft.amountExclEur > 0) && !(draft.amountInclEur ?? 0)))) {
      this.own.set({ ...emptyMoney(), pct: kind === 'invoice' ? draft.vatPct : kind === 'reverse' ? reverseRate(draft.vatPct) : null });
    } else {
      /* The bank holds the total only when it paid all of it; a part paid leaves the invoice's figures his to correct. */
      const money = moneyOfStored(draft, kind), total = totalOfMoney(money, kind);
      const linked = (draft.payments ?? []).filter((row) => row.bankStatementLineId != null).reduce((sum, row) => sum + cents(row.amountEur), 0);
      const held = total !== null && (draft.payments?.length ? Math.abs(Math.abs(linked) - Math.abs(cents(total))) <= 2 : draft.bankStatementLineId != null);
      this.own.set(held ? { ...money, incl: money.incl ?? total, totalFixed: true } : money);
    }
    if (draft.foreign && draft.foreign.currency !== 'EUR') {
      this.currency.set(draft.foreign.currency); this.cTyped.set(draft.foreign.amount); this.rateTyped.set(draft.foreign.rate);
    }
    /* The rate of the day of the receipt, looked up again for another day or currency. */
    effect((onCleanup) => {
      const code = this.currency(), day = this.rateDay();
      if (code === 'EUR' || !day) { untracked(() => { this.ecb.set(null); this.rateState.set('idle'); }); return; }
      let gone = false;
      onCleanup(() => { gone = true; });
      untracked(() => { this.ecb.set(null); this.rateState.set('busy'); });
      void ecbRate(code, day, this.state.today()).then((rate) => { if (!gone) { this.ecb.set(rate); this.rateState.set(rate ? 'idle' : 'none'); } });
    });
    this.start = this.draft();
    if (this.entry?.filled.size) this.aiMarks.set(new Set([...this.entry.filled].map((field) => (field === 'amountExclEur' || field === 'amountInclEur' || field === 'foreign' ? 'amount' : field))));
    if (this.entry?.failed) { this.readState.set('failed'); this.failedText.set(this.entry.failed); }
    if (!draft.vatRegimeConfirmed && draft.vatRegime) this.regimeUnsure.set(true);
    if (draft.vatRegime === 'NO_INVOICE' && draft.id) this.noInvoiceHand.set(true);

    /* Odoo: the bill's figures stay as they came. */
    effect(() => {
      this.costId();
      untracked(() => { this.source.set(null); this.sourceError.set(''); this.sourceLoading.set(false); void this.loadSource(); });
    });
    void this.readingState?.purchaseData();
    /* A transaction to a known name: its category, rate and regime, as a pick would give them. */
    if (bank && !draft.id && !pendingRegistration && !draft.vatRegime && (draft.party ?? '').trim()) this.applyParty(null);
    const proposal = this.entry?.proposal ?? null;
    if (proposal) {
      this.readFileNow.set(this.pending().find((file) => this.readingState?.readable(file)) ?? null);
      this.reading.set(proposal.reading); this.apply(proposal, false); this.readState.set('read');
      this.filledFrom.set(this.readFileNow()); this.readName = proposal.partyName;
    }
    else if (this.entry?.readFile) void this.readFile(this.entry.readFile);

    /* The mail, searched once by itself when the document is missing (stored mail only, quick). */
    effect((onCleanup) => {
      const key = this.mailKey(), bank = this.bankOrigin(), party = (this.draft().party ?? '').trim();
      if (!key || !this.mail || (!bank && party.length < 3)) return;
      const ask = `${bank?.id ?? ''}|${party.toLowerCase()}`;
      if (ask === this.mailSearched) return;
      /* At a transaction at once; a name he types once he pauses. */
      const timer = setTimeout(() => {
        this.mailSearched = ask;
        const mail = this.mail!;
        const query = bank ? mail.lineQuery(bank, party || null) : mail.costQuery({ party, date: this.draft().date, reference: this.draft().reference, amount: this.totalNow() });
        void mail.searchFor('sheet', { ...query, deep: false });
      }, this.mailSearched || !bank ? 700 : 0);
      onCleanup(() => clearTimeout(timer));
    });
  }

  async loadSource(): Promise<void> {
    const id = this.draft().id;
    if (!id || this.sourceLoading()) return;
    this.sourceLoading.set(true); this.sourceError.set('');
    try { const source = await this.financeApi.costOdooSource(id); if (this.draft().id === id) this.source.set(source); }
    catch (failure) { if (this.draft().id === id) this.sourceError.set(messageOf(failure, 'De factuurbron kon niet worden gecontroleerd. Probeer opnieuw voor je bewaart.')); }
    finally { if (this.draft().id === id) this.sourceLoading.set(false); }
  }

  /* ------------------------------------------------------------------ edits */

  /** A value filled for him: no mark is taken away. An investment is written off from its invoice date, unless he chose another day. */
  private write(changes: Partial<CompanyCost>): void {
    this.draft.update((draft) => ({ ...draft, ...('date' in changes && draft.costKind === 'INVESTMENT' && draft.depreciationStart === draft.date ? { depreciationStart: changes.date } : {}),
      ...changes, ...(this.sourceLocked() ? {
        date: draft.date, party: draft.party, reference: draft.reference, amountExclEur: draft.amountExclEur, amountInclEur: draft.amountInclEur,
      } : {}) }));
  }

  private unmark(...fields: string[]): void {
    if (this.unread) for (const field of fields) this.since.add(field);
    this.touched.update((touched) => new Set([...touched, ...fields]));
    if (fields.some((field) => this.aiMarks().has(field))) this.aiMarks.update((marks) => new Set([...marks].filter((field) => !fields.includes(field))));
  }

  private mark(...fields: string[]): void {
    this.aiMarks.update((marks) => new Set([...marks, ...fields]));
  }

  private dropMarks(...fields: string[]): void {
    this.aiMarks.update((marks) => new Set([...marks].filter((field) => !fields.includes(field))));
  }

  /** May be filled again. */
  private release(field: string): void {
    this.touched.update((touched) => new Set([...touched].filter((row) => row !== field)));
  }

  /** His own edit: written, remembered, the violet gone. */
  edit(changes: Partial<CompanyCost>, field: string): void {
    this.write(changes);
    this.unmark(field);
  }

  /** A doubtful reading field that is still as read. */
  doubt(field: string): boolean {
    const names = DOUBT_FIELDS[field];
    const doubtful = new Set((this.reading()?.doubtful ?? []).map((row) => row.toLowerCase()));
    return !!names && this.aiMarks().has(field) && names.some((name) => doubtful.has(name));
  }

  /* ------------------------------------------------------------------ reading */

  private async readFile(file: File): Promise<void> {
    const reading = this.readingState;
    if (!reading || this.draft().id) return;
    this.readFileNow.set(file);
    this.readFiles.add(file);
    this.readState.set('reading');
    const ticket = ++this.readTicket, opening = this.state.costOpening();
    const gone = (): boolean => ticket !== this.readTicket || opening !== this.state.costOpening() || !this.state.costDraft() || this.bankCreatePending();
    const result = await reading.read(file);
    if (gone()) return;
    if ('failed' in result) { this.readState.set('failed'); this.failedText.set(result.failed); return; }
    await reading.whenLoaded();
    if (gone()) return;
    const proposal = reading.propose(result.reading);
    const last = this.reading(), now = result.reading, names = [last?.supplier?.name, now.supplier?.name];
    this.reading.set(now);
    /* The same invoice again (a better scan): the number, and the same supplier where both name one. */
    this.apply(proposal, !!last && sameInvoiceNumber(last.invoiceNumber, now.invoiceNumber) && (!names[0] || !names[1] || sameParty(names[0], names[1])));
    this.filledFrom.set(file);
    this.readName = proposal.partyName;
    this.learn = reading.learnable(proposal);
    this.readState.set('read');
  }

  /** He fills it in himself: the answer that is still on its way is dropped. */
  skipReading(): void {
    this.readTicket++;
    this.readState.set(this.filledFrom() ? 'read' : 'failed');
    this.failedText.set(NOT_READ);
  }

  /** A file not read yet, or the one whose reading failed. */
  readonly canReread = computed(() => !!this.readingState?.available() && !this.draft().id && !this.bankCreatePending() && !!this.readableFile());
  private readableFile(): File | null {
    const files = this.pending().filter((file) => this.readingState?.readable(file));
    return files.find((file) => file !== this.readFileNow() && !this.readFiles.has(file)) ?? (this.readState() === 'failed' ? this.readFileNow() ?? files[0] ?? null : null);
  }

  reread(): void {
    const file = this.readableFile();
    if (file) void this.readFile(file);
  }

  showFacts(): void {
    this.docTab.set('facts');
    this.showDocument(true);
  }

  /** In one column the document takes the form's place from its top, and the form comes back where he left it. */
  showDocument(open: boolean): void {
    const host = this.host.nativeElement, body = host.querySelector('.sheet__body');
    if (open === this.docOpen() || (open && !host.querySelector<HTMLElement>('.ks__docrow')?.offsetParent)) return;
    if (open) this.formTop = body?.scrollTop ?? 0;
    this.docOpen.set(open);
    setTimeout(() => body?.scrollTo({ top: open ? 0 : this.formTop }));
  }

  /** What may still take a value: not edited by hand. */
  private free(field: string): boolean {
    return !this.touched().has(field);
  }

  /** Whether a reading may fill it: a Waarvoor he picked himself keeps its own category, kind and years. */
  private mayFill(field: string): boolean {
    if (!this.free(field)) return false;
    if (this.free('purpose')) return true;
    if (field === 'costKind') return this.purpose() === 'COST';
    if (field === 'category') return !categoryOfPurpose(this.purpose());
    return field !== 'years' || this.purpose() !== 'INVESTMENT';
  }

  /**
   * What a reading filled goes back to what stood there before it. The same invoice read again keeps everything he
   * edited. Another invoice brings its own facts: what he changed while the last one stood there goes with it; what he
   * had typed before anything was read, and left alone since, stays, and so do his own choices.
   */
  private forgetReading(sameInvoice: boolean): void {
    const unread = this.unread, kind = this.kind();
    if (!unread) return;
    if (!sameInvoice) {
      this.touched.update((touched) => new Set([...touched].filter((field) => !PAPER.has(field) || (unread.touched.has(field) && !this.since.has(field)))));
      for (const field of PAPER) this.since.delete(field);
      /* The transaction that invoice had found goes with it; one he picked himself stays. */
      if (this.bankFromOffer()) this.unlinkBank();
    }
    const back: Partial<CompanyCost> = {}, paper = (field: string): boolean => !sameInvoice && PAPER.has(field);
    for (const [field, keys] of Object.entries(READ_KEYS)) if (this.mayFill(field) || paper(field)) for (const key of keys) Object.assign(back, { [key]: unread.draft[key] });
    if (this.free('paidOn') && !this.selectedBank()) back.paidOn = unread.draft.paidOn;
    this.write(back);
    this.aiMarks.set(new Set([...unread.marks].filter((field) => this.free(field))));
    if (this.free('vatRegime') || paper('vatRegime')) this.regimeUnsure.set(unread.regimeUnsure);
    if (this.free('purpose')) this.purpose.set(unread.purpose);
    if (this.free('container')) this.containerId.set(unread.containerId);
    if (this.free('amount') || paper('amount')) {
      /* A rate he picked himself stays his. */
      this.own.set(this.free('vatPct') || paper('vatPct') ? unread.own : { ...unread.own, pct: this.own().pct });
      this.cTyped.set(unread.typed); this.currency.set(unread.currency); this.rateTyped.set(unread.rate);
    }
    else if (this.kind() !== kind) this.keep(refitMoney(this.own(), this.kind(), kind));
    this.had = {};
    this.typing.set(null);
    this.otherRate.set(false);
    this.gapChoice.set(null);
    this.bankOffer.set(null);
    this.bookAnyway.set(null);
  }

  /** Everything a proposal holds, into the fields he did not edit; each one it fills turns violet. */
  private apply(proposal: InvoiceProposal, sameInvoice: boolean): void {
    if (this.unread) this.forgetReading(sameInvoice);
    else this.unread = { draft: this.draft(), own: this.own(), touched: this.touched(), marks: this.aiMarks(), purpose: this.purpose(), containerId: this.containerId(),
      regimeUnsure: this.regimeUnsure(), typed: this.cTyped(), currency: this.currency(), rate: this.rateTyped() };
    const unread = this.unread;
    this.gapChoice.set(null);
    this.had = {};
    this.proposal.set(proposal);
    const reading = proposal.reading, fill = proposal.costDraft, marks: string[] = [], patch: Partial<CompanyCost> = {};
    const take = <K extends keyof CompanyCost>(key: K, value: CompanyCost[K] | null | undefined, field: string = key): void => {
      if (value === null || value === undefined || value === '' || !this.free(field)) return;
      patch[key] = value as CompanyCost[K];
      marks.push(field);
    };
    /* What the name of the transaction had filled goes when the invoice is somebody else's. */
    if (partyKey(this.free('party') ? fill.party : this.draft().party) !== partyKey(unread.draft.party)) {
      this.forgetName(unread.marks);
    }
    take('date', fill.date);
    take('dueDate', fill.dueDate);
    take('reference', fill.reference);
    take('description', fill.description);
    take('party', fill.party);
    if (!this.customCategory() && this.mayFill('category')) take('category', fill.category);
    take('salesChannel', fill.salesChannel);
    take('paymentReference', reading.paymentReference?.trim().slice(0, 140) || null);
    if (this.free('party') && fill.party) {
      /* Another name never keeps the supplier of the last one (a copied cost, the name of the transaction). */
      const supplier = proposal.supplier ?? this.state.supplierNamed(fill.party);
      patch.supplierId = supplier?.id ?? (partyKey(fill.party) === partyKey(this.draft().party) ? this.draft().supplierId ?? null : null);
    }
    if (this.mayFill('costKind') && reading.costKind && reading.costKind !== 'INVESTMENT') patch.costKind = reading.costKind;
    if (this.free('expenseType') && reading.expenseType && reading.expenseType !== 'MIXED') {
      const preset = EXPENSE_PRESETS.find((row) => row.code === reading.expenseType);
      if (preset) Object.assign(patch, { expenseType: preset.code, vatDeductiblePct: preset.vatPct, taxDeductiblePct: preset.taxPct });
    }
    if (fill.supplierCountry && (this.free('vatRegime') || !this.draft().supplierCountry)) patch.supplierCountry = fill.supplierCountry;
    this.write(patch);
    /* A name he is still typing is looked up when he leaves the field. */
    if (this.free('party') && fill.party) this.partyAt = partyKey(fill.party);
    if (fill.vatRegime && this.free('vatRegime')) {
      this.writeRegime({ vatRegime: fill.vatRegime, ...(fill.supplierCountry ? { supplierCountry: fill.supplierCountry } : {}) });
      this.regimeUnsure.set(!fill.vatRegimeConfirmed || (reading.doubtful ?? []).some((field) => field.toLowerCase() === 'vatregime'));
      marks.push('vatRegime');
    }
    else if (!fill.vatRegime && this.free('vatRegime') && fill.supplierCountry && fill.supplierCountry !== 'BE' && this.draft().vatRegime === 'BE') {
      const hint = regimePrefill({ country: fill.supplierCountry, vatNumber: reading.supplier?.vatNumber ?? null, vatRegime: null, regimeConfirmed: false }, fill.category ?? null);
      this.writeRegime(hint?.patch ?? { vatRegime: null, supplierCountry: fill.supplierCountry });
      this.regimeUnsure.set(true);
      if (hint) marks.push('vatRegime');
    }
    if (this.free('amount')) {
      const kind = this.kind(), read = this.readOwn(reading);
      /* A rate he picked himself stays his; btw verlegd takes the rate his own list has for this name (6 %), else 21 %. */
      const rate = !this.free('vatPct') ? this.own().pct : kind === 'reverse' && fill.vatPct && KNOWN_RATES.includes(fill.vatPct) ? fill.vatPct : null;
      /* An invoice without an amount fills none: a copied one never passes for it. */
      this.keep(read ? rate !== null ? pickRate(read, rate, kind) : read : { ...emptyMoney(), pct: this.own().pct });
      if (this.free('vatPct')) this.otherRate.set(false);
      this.readContainerAmount(reading);
      if (this.ownTotal() !== null || this.cTyped() !== null || (this.line() && this.printed())) marks.push('amount', ...(this.free('vatPct') && this.free('vatRegime') ? ['vatPct'] : []));
    }
    if (!this.draft().id && this.free('purpose')) { this.setPurpose(proposal.purpose, false); marks.push('purpose'); }
    else {
      /* A Waarvoor he picked himself: goods are goods and freight is a service for the aangifte too, an investment takes the years of its category. */
      if (containerPurpose(this.purpose())) this.alignReverse();
      if (this.purpose() === 'INVESTMENT' && this.free('years')) this.write({ depreciationYears: depreciationYearsFor(this.draft().category) });
      this.findContainer();
    }
    if (!this.bankOrigin() && this.free('paidOn') && reading.paid && (reading.paidOn || reading.invoiceDate) && !proposal.bankLine) {
      this.write({ paidOn: reading.paidOn || reading.invoiceDate });
      marks.push('paidOn');
    }
    /* A new credit note is not booked here: linked in this popup, its transaction would only look settled. */
    if (!this.bankOrigin() && !this.selectedBank() && proposal.bankLine && (reading.kind !== 'CREDIT_NOTE' || this.draft().id)) this.bankOffer.set(proposal.bankLine);
    if (this.purpose() === 'INVESTMENT' && this.free('years')) marks.push('years');
    this.mark(...marks);
  }

  /** The invoice's own amounts in euro, as it prints them; in another currency only the euro it names, else no more than its rate. */
  private readOwn(reading: InvoiceReading): Money | null {
    const kind = this.kind(), printed = moneyOfInvoice(printedOf(reading), kind);
    if (currencyOf(reading) === 'EUR') return printed;
    const blank: Money = { ...emptyMoney(), pct: kind === 'reverse' ? reverseRate(this.own().pct) : kind === 'invoice' ? printed?.pct ?? this.own().pct : null };
    if (!reading.totalEur) return blank;
    return printed ? { ...inProportion(printed, reading.totalEur, kind), totalFixed: false } : typeTotal(blank, reading.totalEur, kind);
  }

  /** The currency as read, with the invoice's total in it; an invoice in euro is its own total. */
  private readContainerAmount(reading: InvoiceReading): void {
    const currency = currencyOf(reading);
    this.currency.set(currency);
    this.cTyped.set(currency === 'EUR' ? null : reading.totalIncl ?? reading.totalExcl);
    this.rateTyped.set(null);
  }

  /* ------------------------------------------------------------------ amount */

  /** New figures of the invoice itself; a stored cost that was paid from the bank keeps its total held. */
  private keep(money: Money): void {
    this.own.set({ ...money, totalFixed: this.own().totalFixed });
  }

  /** The same with its total given: what a transaction or a payment settled does not move with a rate or a regime. */
  private settled(): Money {
    /* A total the rate gives is never kept as his: it follows the currency amount and the rate. */
    if (this.rated()) return this.own();
    const own = this.own(), total = this.ownTotal(), payments = this.payments();
    const paid = this.role() === 'total' || (!!this.draft().id && total !== null && (payments.length ? paymentTotals(total, payments).paid : !!this.before()?.paidOn));
    return paid && total !== null ? { ...own, incl: total, totalGiven: true } : own;
  }

  /** A rate with VAT on the invoice. A settled total stays and excl. moves; a total only the transaction gives stays the transaction's. */
  private setRate(pct: number): void {
    /* The rate the invoice prints gives its own figures back, to the cent. */
    const reading = this.reading(), read = reading && !this.foreign() && this.free('amount') ? this.readOwn(reading) : null;
    this.keep(read && read.pct === pct ? read : pickRate({ ...this.settled(), onBank: undefined }, pct, 'invoice'));
  }

  /** A key in an amount field: the figure as typed, and whether the total was held when he began. */
  private typed(field: AmountField, value: unknown): { amount: number | null; held: boolean } {
    const amount = value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value), now = this.typing();
    const held = now?.field === field ? now.held : this.money().totalFixed, from = now?.field === field ? now.from : this.own();
    this.typing.set({ field, value: amount, held, from });
    return { amount, held };
  }

  setExcl(value: unknown): void {
    if (this.sourceLocked()) return;
    const { amount, held } = this.typed('excl', value), own = this.own(), total = this.ownTotal(), line = this.line(), kind = this.kind();
    const same = line !== null && total !== null && Math.abs(cents(total) - cents(Math.abs(line.amountEur))) <= 2;
    /* The invoice's own total holds (it is the transaction's too): the VAT is the difference. */
    if (held && same && kind === 'invoice') this.keep(typeExcl({ ...own, incl: total, totalFixed: true, totalGiven: true }, amount, kind));
    /* Only the transaction gives this total: the figure counts as long as that does, the invoice's own stay as they are. */
    else if (held && line && kind === 'invoice') this.own.set({ ...own, onBank: amount });
    else this.keep(typeExcl(own, amount, kind));
    this.unmark('amount', 'vatPct');
  }

  setTotal(value: unknown): void {
    if (this.totalLocked()) return;
    const known = this.own().pct !== null;
    this.keep(typeTotal({ ...this.own(), totalFixed: false }, this.typed('total', value).amount, this.kind()));
    this.unmark('amount', ...(known ? ['vatPct'] : []));
  }

  setOtherRate(value: unknown): void {
    if (value === null || value === '' || !Number.isFinite(Number(value))) return;
    this.setRate(Number(value));
    this.unmark('vatPct');
  }

  setReverseRate(value: number): void {
    this.keep(pickRate(this.own(), value, 'reverse'));
    this.unmark('vatPct');
  }

  /** A stored reverse charge at a rate the list does not have. */
  readonly oddReverse = computed(() => { const pct = this.money().pct; return this.kind() === 'reverse' && pct && !KNOWN_RATES.includes(pct) ? pct : null; });
  readonly noLine: { text: string; ok?: boolean; warn?: boolean } = { text: 'Tarief' };

  /** The Btw select: one rate or one regime. */
  readonly otherRate = signal(false);
  readonly vatChoice = computed(() => {
    const regime = this.draft().vatRegime;
    if (!regime) return '';
    if (REVERSE_CHARGE.has(regime)) return 'reverse';
    const option = Object.entries(REGIME_OF_OPTION).find(([, code]) => code === regime)?.[0];
    if (option) return option;
    const money = this.money();
    if (this.otherRate()) return 'other';
    if (money.split.length > 1) return 'mixed';
    if (money.pct === null) return '';
    return [21, 12, 6, 0].includes(money.pct) ? String(money.pct) : 'other';
  });
  /** The rates an invoice prints more than one of: they stay a choice after he picked another. */
  readonly rateOptions = computed<VatOption[]>(() => {
    /* Rates of another country are no Belgian choice. */
    const read = this.reading()?.vatLines ?? [], belgian = read.length > 1 && !this.foreign() && read.every((line) => KNOWN_RATES.includes(line.rate));
    const split = this.draft().vatRegime === 'BE' && this.money().split.length > 1 ? this.money().split : belgian ? read : [];
    return split.length > 1 ? [{ id: 'mixed', label: splitLabel(split) }, ...RATE_OPTIONS] : [...RATE_OPTIONS];
  });

  pickVat(id: string): void {
    if (!id || this.sourceLocked()) return;
    if (id === 'mixed') {
      const reading = this.reading();
      if (!reading) return;
      if (this.draft().vatRegime !== 'BE') this.writeRegime({ vatRegime: 'BE', supplierCountry: 'BE', vatRegimeConfirmed: true });
      this.otherRate.set(false); this.noInvoiceHand.set(false); this.unmark('vatRegime');
      const read = this.readOwn(reading);
      if (read) this.keep(read);
      return;
    }
    /* "Ander tarief…" names no rate yet: the one he types does. */
    this.unmark('vatRegime', ...(id === 'other' ? [] : ['vatPct']));
    this.regimeUnsure.set(false);
    this.otherRate.set(id === 'other');
    if (/^\d+$/.test(id) || id === 'other') {
      if (this.draft().vatRegime !== 'BE') this.writeRegime({ vatRegime: 'BE', supplierCountry: this.draft().supplierCountry && this.draft().supplierCountry !== 'BE' && this.draft().vatRegime === 'FOREIGN_VAT' ? this.draft().supplierCountry : 'BE', vatRegimeConfirmed: true });
      this.noInvoiceHand.set(false);
      if (id !== 'other') this.setRate(Number(id));
      return;
    }
    if (id === 'reverse') { this.writeRegime({ ...this.reverseRegime(this.draft().supplierCountry), vatRegimeConfirmed: true }); this.noInvoiceHand.set(false); return; }
    const regime = REGIME_OF_OPTION[id];
    if (!regime) return;
    const country = this.draft().supplierCountry;
    this.writeRegime({ vatRegime: regime, vatRegimeConfirmed: true, ...(regime === 'FOREIGN_VAT' && (!country || country === 'BE') ? { supplierCountry: null } : {}) });
    this.noInvoiceHand.set(regime === 'NO_INVOICE');
  }

  /**
   * Btw verlegd: EU goods or services, or a service from outside the EU, from the country and what it is for. An
   * investment is a thing unless the invoice or its category says a service; `now` keeps goods goods.
   */
  private reverseRegime(country: string | null | undefined, now: VatRegime | null = null): { vatRegime: VatRegime; supplierCountry: string | null } {
    const code = (country ?? '').trim().toUpperCase(), purpose = this.purpose(), said = now ?? this.reading()?.vatRegime ?? null;
    const goods = purpose === 'GOODS' || (purpose === 'INVESTMENT' ? said ? said !== 'EU_SERVICES' : this.draft().category !== 'SOFTWARE' : now === 'EU_GOODS' || this.draft().costKind === 'GOODS');
    if (!code || code === 'BE') return { vatRegime: goods ? 'EU_GOODS' : 'EU_SERVICES', supplierCountry: null };
    return { vatRegime: isEuMember(code) ? (goods ? 'EU_GOODS' : 'EU_SERVICES') : 'NON_EU_SERVICES', supplierCountry: code };
  }

  readonly askCountry = computed(() => {
    const draft = this.draft();
    return !this.containerMode() && COUNTRY_REGIMES.has(draft.vatRegime ?? '') && !!countryProblem(draft.vatRegime, draft.supplierCountry, draft.costKind === 'GOODS');
  });
  readonly countryOptions = computed(() => {
    const regime = this.draft().vatRegime;
    const anyReverse = REVERSE_CHARGE.has(regime ?? '');
    return this.state.countryChoices().filter((choice) => choice.code !== 'BE' && (anyReverse || countryAllowed(regime, choice.code, this.draft().costKind === 'GOODS')));
  });

  pickCountry(code: string): void {
    const regime = this.draft().vatRegime;
    this.unmark('vatRegime');
    if (REVERSE_CHARGE.has(regime ?? '')) this.writeRegime({ ...this.reverseRegime(code, regime), vatRegimeConfirmed: true });
    else this.write({ supplierCountry: code || null });
  }

  /** Under the amount: the VAT, the split, verlegd, the transaction, another currency. */
  readonly moneyLine = computed<{ text: string; ok?: boolean; warn?: boolean } | null>(() => {
    const kind = this.kind(), money = this.money(), regime = this.draft().vatRegime;
    const stored = this.stored(), vat = !this.sourceLocked() ? vatOfMoney(money, kind) : kind === 'reverse' ? vatOfMoney({ ...money, excl: stored.amountExclEur, pct: stored.vatPct }, kind) : null;
    const parts: string[] = [];
    if (kind === 'reverse') parts.push(vat !== null ? `${formatEuro(vat)} btw via de aangifte` : 'Btw via de aangifte');
    else if (kind === 'none') parts.push(regime === 'NO_INVOICE' ? 'Btw niet aftrekbaar' : 'Geen btw');
    else if (kind === 'import') parts.push('Betaald op het douanedocument');
    else if (vat !== null && money.excl !== null && money.pct !== null) {
      parts.push(money.split.length > 1 ? `${splitText(money.split, formatEuro)} · btw ${formatEuro(vat)}` : regime === 'FOREIGN_VAT' && !vat ? 'Btw' : `Btw ${formatEuro(vat)}`);
      if (regime === 'FOREIGN_VAT') parts.push(`${parts.pop()} niet aftrekbaar`);
    }
    const line = this.line(), total = this.totalNow();
    if (line && !this.partly() && !this.gapText()) {
      const equal = bankAmountsMatch(Math.abs(line.amountEur), total ?? 0);
      return { text: [...parts, equal ? 'gelijk aan de bank' : `${formatEuro(Math.abs(Math.abs(line.amountEur) - (total ?? 0)))} verschil met de bank`].join(' · '), ok: equal && parts.length <= 1, warn: !equal };
    }
    return parts.length ? { text: parts.join(' · ') } : null;
  });

  /* ------------------------------------------------------------------ regime */

  /** A patch of the Btw-regeling fields (Meer): his own choice. */
  applyRegime(patch: Partial<RegimeFields>): void {
    if ('vatRegime' in patch || patch.vatRegimeConfirmed) { this.unmark('vatRegime'); this.regimeUnsure.set(false); }
    if ('vatRegime' in patch) this.noInvoiceHand.set(patch.vatRegime === 'NO_INVOICE');
    else if (patch.vatRegimeConfirmed && this.draft().vatRegime === 'NO_INVOICE') this.noInvoiceHand.set(true);
    if ('expenseType' in patch || 'vatDeductiblePct' in patch || 'taxDeductiblePct' in patch) this.unmark('expenseType');
    if ('costKind' in patch) this.unmark('costKind');
    if ('depreciationYears' in patch && patch.costKind === undefined) this.unmark('years');
    if ('costKind' in patch && (patch.costKind === 'INVESTMENT') !== (this.purpose() === 'INVESTMENT')) this.purpose.set(patch.costKind === 'INVESTMENT' ? 'INVESTMENT' : 'COST');
    this.writeRegime(patch);
  }

  /** Regime fields into the draft; a new regime refits the amount. */
  private writeRegime(patch: Partial<RegimeFields>): void {
    const before = this.kind(), had = this.own(), settled: Money = { ...this.settled(), onBank: undefined };
    const kept = before === 'invoice' ? had : this.left?.refit === had ? this.left.own : null;
    this.write(patch);
    if (!('vatRegime' in patch) || this.sourceLocked()) return;
    const after = this.kind(), reading = this.reading();
    if (after === before) return;
    /* What the invoice prints says more than one figure refitted: 100 + 21 read as verlegd is again 100 + 21. A regime he
       picked by mistake gives the figures back as they stood, their rate included. */
    const known = (reading && this.free('amount') ? this.readOwn(reading) : null) ?? (after === 'invoice' ? kept : null), fitted = known ?? refitMoney(settled, after, before);
    /* Foreign VAT has no Belgian rate to fall back on: the whole amount is the cost. */
    const whole = !known && this.draft().vatRegime === 'FOREIGN_VAT' ? totalOfMoney(settled, before) : null;
    this.keep(whole !== null ? pickRate({ ...emptyMoney(), incl: whole, totalGiven: true }, 0, 'invoice') : fitted);
    this.left = after !== 'invoice' && kept ? { own: kept, refit: this.own() } : null;
  }

  /** The figures from before a regime without its own VAT, as long as nothing was typed since. */
  private left: { own: Money; refit: Money } | null = null;

  /** A fair invoice to an organiser nobody knows: Belgian or reverse-charged VAT, asked in one line. */
  readonly fairQuestion = computed(() => {
    const draft = this.draft();
    if (draft.id || !isFairCategory(draft.category) || !this.free('vatRegime') || (this.aiMarks().has('vatRegime') && !this.regimeUnsure())) return false;
    const hint = partyRegimeOf(draft.party, this.state.costPartyFor(draft.party), this.state.costs());
    return !(hint?.vatRegime || hint?.country || hint?.vatNumber);
  });

  /* ------------------------------------------------------------------ Leverancier */

  readonly supplier = computed<Supplier | null>(() => {
    const id = this.draft().supplierId;
    return id ? this.state.suppliers().find((row) => row.id === id) ?? null : null;
  });
  /** Goods from a party that is not in Leveranciers yet (also one Aan wie knows from the bank): Boeken adds it there. */
  readonly newSupplier = computed(() => {
    const name = (this.draft().party ?? '').trim();
    return !this.draft().id && this.purpose() === 'GOODS' && !this.containerMode() && !!name && !this.supplier() && !this.state.supplierNamed(name);
  });
  readonly partyFact = computed<{ text: string; fresh: boolean } | null>(() => {
    const name = (this.draft().party ?? '').trim();
    if (!name) return null;
    const country = (code: string | null | undefined): string => (code ? countryName(code, this.state.countryChoices()) : '');
    if (this.newSupplier()) return { text: 'Komt in Leveranciers', fresh: true };
    const supplier = this.supplier() ?? this.state.supplierNamed(name);
    if (supplier) return { text: ['Leverancier', country(supplier.country)].filter(Boolean).join(' · '), fresh: false };
    const party = this.state.costPartyFor(name);
    if (party) {
      if (isCutName(party.name, name)) return { text: `Bekend als ${party.name}`, fresh: false };
      const vat = party.vatNumber?.replace(/\s+/g, '') ?? '', iban = party.iban?.replace(/\s+/g, '') ?? '';
      return { text: ['Bekend', vat ? shortNumber(vat) : iban ? shortNumber(iban) : country(party.country)].filter(Boolean).join(' · '), fresh: false };
    }
    const seen = this.state.partyDefaultsFor(name);
    if (seen) return { text: 'Bekend', fresh: false };
    return { text: ['Nieuw', country(this.draft().supplierCountry ?? this.reading()?.supplier?.country)].filter(Boolean).join(' · '), fresh: true };
  });

  typeParty(name: string): void {
    this.write({ party: name });
    this.unmark('party');
  }

  pickParty(candidate: PartyCandidate): void {
    this.write({ party: candidate.name });
    this.unmark('party');
    this.applyParty(candidate.supplierId ?? null);
  }

  /** Leaving the field: only another name is looked up, so a supplier the reading or he picked stays. */
  commitParty(): void {
    if (partyKey(this.draft().party) !== this.partyAt) this.applyParty(null);
  }
  /** The name the supplier and the known values were last looked up for. */
  private partyAt = partyKey(this.draft().party);

  /**
   * A known name fills category, rate and regime (also on a transaction), as long as he did not set them and the
   * reading did not fill them; a supplier sets its id and country. What it fills turns violet.
   */
  applyParty(supplierId: number | null): void {
    const draft = this.draft();
    if (this.sourceLocked()) return;
    const name = (draft.party ?? '').trim();
    this.partyAt = partyKey(name);
    const supplier = supplierId != null ? this.state.suppliers().find((row) => row.id === supplierId) ?? null : this.state.supplierNamed(name);
    const patch: Partial<CompanyCost> = { supplierId: supplier?.id ?? null };
    if (supplier?.country && !draft.supplierCountry) patch.supplierCountry = supplier.country;
    this.write(patch);
    if (draft.id) return;
    if (name && this.reading() && this.readingState) { this.matchAgain(name); return; }
    this.forgetName(this.aiMarks());
    const marks: string[] = [];
    const fresh = (field: string): boolean => this.free(field);
    const known = this.state.partyDefaultsFor(name);
    if (known?.category && fresh('category') && !this.customCategory() && this.purpose() === 'COST') { this.write({ category: known.category }); marks.push('category'); }
    if (known?.salesChannel && fresh('salesChannel')) { this.write({ salesChannel: known.salesChannel }); marks.push('salesChannel'); }
    if (fresh('vatRegime')) {
      const hint = partyRegimeOf(name, this.state.costPartyFor(name), this.state.costs());
      const prefill = regimePrefill(hint, this.draft().category);
      /* A habit never books without an invoice: "Bonnetje zonder factuur" is his own pick each time. */
      if (prefill?.patch.vatRegime && prefill.patch.vatRegime !== 'NO_INVOICE') {
        this.writeRegime(prefill.patch);
        this.regimeUnsure.set(!!prefill.derived || !prefill.patch.vatRegimeConfirmed);
        marks.push('vatRegime');
      }
    }
    if (known?.vatPct != null && KNOWN_RATES.includes(known.vatPct) && fresh('vatPct') && (fresh('amount') || this.own().pct === null) && this.kind() === 'invoice' && this.money().split.length < 2) {
      this.setRate(known.vatPct);
      if (this.draft().vatRegime !== 'BE' && !this.draft().vatRegime) this.writeRegime({ vatRegime: 'BE', supplierCountry: 'BE' });
      marks.push('vatPct');
    }
    this.mark(...marks);
    this.findContainer();
  }

  /** What a known name had filled (violet, not edited) goes back to how the popup opened: it belonged to that name. */
  private forgetName(marks: ReadonlySet<string>): void {
    const had = (field: string): boolean => marks.has(field) && this.free(field);
    if (had('category') && this.purpose() === 'COST') this.write({ category: this.start.category });
    if (had('salesChannel')) this.write({ salesChannel: this.start.salesChannel });
    if (had('vatRegime')) { this.writeRegime({ vatRegime: this.start.vatRegime, supplierCountry: this.start.supplierCountry }); this.regimeUnsure.set(!!this.start.vatRegime && !this.start.vatRegimeConfirmed); }
    this.dropMarks(...['category', 'salesChannel', 'vatRegime'].filter(had));
  }

  /** He says who the invoice is from: what came from the name the AI had matched (categorie, kanaal, btw, container) is looked up again for his. */
  private matchAgain(name: string): void {
    const reading = this.reading()!;
    const proposal = this.readingState!.propose({ ...reading, supplier: { country: null, email: null, ...reading.supplier, name, knownAs: null, vatNumber: null, iban: null } });
    this.apply({ ...proposal, reading }, true);
  }

  /* ------------------------------------------------------------------ purpose */

  readonly containers = computed(() => {
    const payee = payeeOfPurpose(this.purpose());
    const open = new Set(this.state.containerPayables().filter((row) => row.payee === payee).map((row) => row.orderId));
    const supplierId = this.draft().supplierId ?? this.proposal()?.supplier?.id ?? this.state.supplierNamed(this.draft().party)?.id ?? null;
    return containerChoices(this.state.purchaseViews(), this.state.suppliers(), supplierId, open);
  });
  /** Goods, freight or an inspection on a chosen container: Boeken saves the container's invoice. */
  readonly containerMode = computed(() => !this.draft().id && containerPurpose(this.purpose()) && (this.containerId() ?? 0) > 0);
  /** A container purpose without a container yet: its select stays in view, also on 'Zonder container'. */
  readonly containerField = computed(() => !this.draft().id && !this.containerMode() && containerPurpose(this.purpose()) && this.containers().length > 0);
  /** The container is still to choose (nothing clear, and it matters). */
  readonly containerAsk = computed(() => this.containerField() && this.containerId() === null);
  /** The category a container purpose books on without a container (its select is not shown). */
  readonly categoryLabel = computed(() => this.categories().find((category) => category.code === (this.draft().category ?? '').toUpperCase())?.label ?? '');
  readonly payeeLabel = computed(() => PAYEE_LABEL[payeeOfPurpose(this.purpose())]);

  /** What each choice of Waarvoor had, so a second thought brings it back. */
  private had: Partial<Record<InvoicePurpose, Partial<CompanyCost>>> = {};

  setPurpose(purpose: InvoicePurpose, byHand: boolean): void {
    if (byHand) this.unmark('purpose');
    const before = this.purpose();
    const draft = this.draft();
    if (before === purpose && byHand) return;
    if (before !== purpose) this.had[before] = { category: draft.category, costKind: draft.costKind ?? null, depreciationYears: draft.depreciationYears ?? null,
      depreciationStart: draft.depreciationStart === draft.date ? null : draft.depreciationStart ?? null };
    this.purpose.set(purpose);
    this.typing.set(null);
    /* A container he picked stays with another Waarvoor; "Zonder container" was said of the last one. */
    if (byHand && !this.free('container')) {
      const picked = this.containerId() || this.pickedContainer;
      if (picked && containerPurpose(purpose)) this.containerId.set(picked);
      else { this.pickedContainer = picked; this.release('container'); }
    }
    /* The cost side: its category and kind follow the purpose; a category he picked himself only gives way to his own Waarvoor. */
    const category = categoryOfPurpose(purpose);
    const patch: Partial<CompanyCost> = {};
    if (category && (byHand || this.free('category'))) patch.category = category;
    if (purpose === 'INVESTMENT') {
      patch.costKind = 'INVESTMENT';
      if (!draft.depreciationYears) patch.depreciationYears = depreciationYearsFor(draft.category);
      patch.depreciationStart = draft.costKind === 'INVESTMENT' && draft.depreciationStart ? draft.depreciationStart : draft.date;
    } else if (draft.costKind === 'INVESTMENT') Object.assign(patch, { costKind: this.readKind(), depreciationYears: null, depreciationStart: null });
    /* Freight, customs and an inspection are services, whatever the invoice was read as. */
    const service = byHand && (purpose === 'FREIGHT' || purpose === 'INSPECTION');
    if (draft.costKind === 'GOODS' && service) patch.costKind = 'SERVICES';
    else if (draft.costKind === 'GOODS' && before === 'GOODS' && purpose === 'COST') patch.costKind = this.readKind();
    if (purpose === 'GOODS') patch.costKind = 'GOODS';
    if (before !== purpose && categoryOfPurpose(before) && !category && this.free('category') && draft.category === categoryOfPurpose(before)) patch.category = this.proposal()?.costDraft.category ?? 'ANDERE';
    /* The second time he picks it, what he had there; the write-off starts at the invoice date as it is now. */
    const had = byHand ? this.had[purpose] : undefined;
    this.write(had ? { ...patch, ...had, ...(purpose === 'GOODS' ? { costKind: 'GOODS' as const } : {}), depreciationStart: purpose === 'INVESTMENT' ? had.depreciationStart ?? draft.date : null } : patch);
    /* His own choice moves verlegd along: goods in grid 86, a service in 88. An investment, and a cost that was never goods, stays what the invoice is. */
    if (service || (byHand && (purpose === 'GOODS' || (before === 'GOODS' && purpose !== 'INVESTMENT')))) this.alignReverse();
    this.findContainer();
  }

  private pickedContainer: number | null = null;

  /** The container a Waarvoor for one starts with, violet when there is one; looked up again for another invoice or another name, until he picks one himself. */
  private findContainer(): void {
    const purpose = this.purpose(), proposal = this.proposal(), found = proposal?.container ?? null;
    if (this.draft().id || !containerPurpose(purpose)) { this.containerId.set(null); this.dropMarks('container'); return; }
    if (!this.free('container')) return;
    const id = startContainer(this.containers(), purpose, {
      printed: found && (found.byReference || this.free('party')) ? found.orderId : null, byAmount: this.containerByAmount(purpose, this.wholeTotal()),
      ask: proposal?.reading.kind === 'CONTAINER' || (!this.free('purpose') && purpose !== 'GOODS'),
    });
    this.containerId.set(id);
    if (id) this.mark('container'); else this.dropMarks('container');
  }

  /** Goods or a service, as the invoice reads; null when it does not say. */
  private readKind(): CompanyCost['costKind'] {
    const kind = this.reading()?.costKind;
    return kind && kind !== 'INVESTMENT' ? kind : null;
  }

  private alignReverse(): void {
    const { vatRegime, supplierCountry } = this.draft();
    if (this.sourceLocked() || (vatRegime !== 'EU_GOODS' && vatRegime !== 'EU_SERVICES')) return;
    const regime = this.reverseRegime(supplierCountry).vatRegime;
    if (regime !== vatRegime && regime !== 'NON_EU_SERVICES') this.write({ vatRegime: regime });
  }

  /** The one container with an open part of exactly this amount for this payee. */
  private containerByAmount(purpose: InvoicePurpose, total: number | null): number | null {
    if (!total) return null;
    const payee = payeeOfPurpose(purpose);
    const orders = new Set(this.state.containerPayables().filter((row) => row.payee === payee && Math.abs(cents(row.remainingEur) - cents(total)) <= 2).map((row) => row.orderId));
    return orders.size === 1 ? [...orders][0] : null;
  }

  pickContainer(value: string | number): void {
    const id = Number(value);
    this.typing.set(null);
    this.containerId.set(Number.isFinite(id) && value !== '' ? id : null);
    this.unmark('container');
  }

  readonly shownContainer = computed(() => this.shown(this.cAmount(), 'container'));
  readonly shownEuro = computed(() => this.shown(this.cEur(), 'euro'));

  /** In euro it is the invoice's own total, so it is the same on a container and as a cost. */
  setContainerAmount(value: unknown): void {
    const { amount } = this.typed('container', value);
    if (this.cCurrency() === 'EUR' && this.kind() !== 'import') this.keep(typeTotal({ ...this.own(), totalFixed: false }, amount, this.kind()));
    else this.cTyped.set(amount);
    this.unmark('amount');
  }

  /** Another currency: the figure stays, what it is in euro is not known any more. */
  setContainerCurrency(code: Currency): void {
    const amount = this.currency() === this.cCurrency() ? this.cAmount() : this.cTyped(), before = this.cCurrency();
    if (code === before) return;
    this.typing.set(null);
    this.currency.set(code);
    this.rateTyped.set(null);
    this.unmark('amount');
    if (this.kind() === 'import') { this.cTyped.set(amount); return; }
    this.cTyped.set(code === 'EUR' ? null : amount);
    const blank: Money = { ...emptyMoney(), pct: this.own().pct };
    this.keep(code === 'EUR' ? typeTotal(blank, amount, this.kind()) : blank);
  }

  /** Munt on a cost: the figure he sees stays and is now in this currency; its euro follows from the rate (or is that figure, back in euro). */
  setCurrency(code: string): void {
    const before = this.currency();
    if (code === before || this.sourceLocked()) return;
    const amount = before === 'EUR' ? this.totalNow() : this.cTyped();
    /* What the bank took stays what it took: then only the other currency's figure is his to give. A figure of the paper beside it moves. */
    const line = this.line(), paper = totalOfMoney(this.own(), this.kind());
    const held = this.own().totalFixed || (!!line && before === 'EUR' && (!paper || Math.abs(cents(paper) - cents(Math.abs(line.amountEur))) <= 2));
    this.typing.set(null);
    this.currency.set(code);
    this.rateTyped.set(null);
    this.cTyped.set(code === 'EUR' || (held && before === 'EUR') ? null : amount);
    /* The invoice's own total keeps its own VAT, two rates included. */
    const reading = this.reading(), read = code === 'EUR' && reading && this.kind() === 'invoice' && this.free('vatPct') ? moneyOfInvoice(printedOf(reading), 'invoice') : null;
    const whole = read && cents(totalOfMoney(read, 'invoice')) === cents(amount) ? read : null;
    if (!held) this.own.set(whole ?? (code === 'EUR' ? typeTotal({ ...emptyMoney(), pct: this.own().pct }, amount, this.kind()) : { ...emptyMoney(), pct: this.own().pct }));
    this.unmark('amount');
  }

  setForeignAmount(value: unknown): void {
    this.cTyped.set(this.typed('foreign', value).amount);
    this.followRate();
  }

  setRateTyped(value: unknown): void {
    const { amount } = this.typed('rate', value);
    this.rateTyped.set(amount && amount > 0 ? amount : null);
    this.followRate();
  }

  /** Another amount or rate: the euro follows, unless the bank holds it. */
  private followRate(): void {
    if (!this.own().totalFixed) this.own.set({ ...emptyMoney(), pct: this.own().pct });
    this.unmark('amount');
  }

  /** The receipt's own currency as it is stored beside the euro; undefined leaves the cost as it is. */
  private foreignOf(): ForeignAmount | undefined {
    if (this.sourceLocked()) return undefined;
    const amount = this.cTyped();
    if (this.foreignRow() && amount && amount > 0) return { currency: this.currency(), amount: Math.round(amount * 100) / 100, rate: this.rateFollows() ? null : this.rateBase() };
    return this.draft().id && this.draft().foreign ? { currency: 'EUR', amount: null, rate: null } : undefined;
  }

  /** "In euro" beside dollars or yuan. */
  setContainerEuro(value: unknown): void {
    this.keep(typeTotal({ ...emptyMoney(), pct: this.own().pct }, this.typed('euro', value).amount, this.kind()));
    this.unmark('amount');
  }

  private readonly containerView = computed(() => this.state.purchaseViews().find((view) => view.order.id === this.containerId()) ?? null);
  /** The container invoice in euro (as the purchase sheet: the typed euro, else the order rate). */
  private readonly containerEur = computed(() => {
    const amount = this.cAmount();
    if (amount === null || !(amount > 0)) return null;
    if (this.cCurrency() === 'EUR') return amount;
    return this.cEur() ?? Math.round(invoiceEurAt(this.containerView()?.order, amount, this.cCurrency(), payeeOfPurpose(this.purpose())) * 100) / 100;
  });
  readonly agreedLine = computed<{ text: string; warn: boolean; ok: boolean } | null>(() => {
    const view = this.containerView();
    const payee = payeeOfPurpose(this.purpose());
    const agreed = agreedByPayee(view)[payee];
    if (!view || agreed == null) return null;
    const eur = this.containerEur();
    const draft = eur === null ? [] : [{ id: Number.MAX_SAFE_INTEGER, coversInspection: false, payee, amountEur: eur } as PurchaseInvoice];
    const comparison = invoiceComparison([...(view.invoices ?? []), ...draft], payee, agreed, view.order.inspectionCostEur ?? 0);
    return { text: `Afspraak ${PAYEE_LABEL[payee]}: ${formatEuro(agreed)}${comparison ? ' · ' + comparison.text : ''}`, warn: comparison?.tone === 'warn', ok: comparison?.tone === 'ok' };
  });

  /* ------------------------------------------------------------------ categories and fairs */

  readonly customCategory = signal(false);
  readonly categories = computed(() => categoryChoices([...this.state.costs().map((cost) => cost.category), ...this.state.recurring().map((row) => row.category), this.draft().category]));
  readonly categoryChoice = computed(() => {
    if (this.customCategory()) return '__other__';
    const code = (this.draft().category ?? '').toUpperCase();
    return this.categories().some((category) => category.code === code) ? code : '__other__';
  });

  pickCategory(value: string): void {
    /* "Goederen" as a category is the purpose Goederen: the container, the kind and the supplier follow. */
    if (value === 'GOEDEREN' && this.purpose() === 'COST') {
      this.customCategory.set(false); this.unmark('category'); this.release('category');
      this.setPurpose('GOODS', true);
      return;
    }
    if (value === '__other__') { this.customCategory.set(true); this.edit({ category: '' }, 'category'); }
    else {
      this.customCategory.set(false);
      this.edit({ category: value, ...(this.purpose() === 'INVESTMENT' && this.free('years') ? { depreciationYears: depreciationYearsFor(value) } : {}) }, 'category');
    }
  }

  readonly channels = computed(() => this.state.channelChoices().filter((channel) => channel.hint !== 'Beurs'));
  readonly fairChoices = computed(() => this.state.channelChoices().filter((channel) => channel.hint === 'Beurs'));
  readonly channelCode = computed(() => (this.draft().salesChannel ?? '').trim().toUpperCase());
  readonly fairCategory = computed(() => isFairCategory(this.draft().category));
  readonly fairChips = computed(() => {
    const current = this.channelCode();
    const chips = this.state.fairs().filter((fair) => fair.active || fair.code.trim().toUpperCase() === current).map((fair) => ({ code: fair.code.trim().toUpperCase(), label: fair.label }));
    if (current && !chips.some((chip) => chip.code === current) && !SALES_CHANNELS.some((channel) => channel.code === current)) chips.push({ code: current, label: this.state.channelName(current) });
    return chips;
  });
  readonly otherFair = signal(false);
  readonly fairLabel = signal('');

  pickFair(code: string): void {
    this.otherFair.set(false);
    this.edit({ salesChannel: code }, 'salesChannel');
  }

  async addFair(): Promise<void> {
    const label = this.fairLabel().trim();
    if (!label || this.state.saving()) return;
    const fair = await this.state.createFair(label);
    if (!fair) return;
    this.fairLabel.set('');
    this.pickFair(fair.code.trim().toUpperCase());
  }

  /* ------------------------------------------------------------------ payment */

  readonly payments = computed(() => this.draft().payments ?? []);
  readonly paidSummary = computed(() => {
    const payments = this.payments();
    const total = cashTotalOf({ ...this.draft(), ...this.stored() }), totals = paymentTotals(total, payments), before = this.before();
    const head = `${payments.length} ${payments.length === 1 ? 'betaling' : 'betalingen'}`;
    /* The one payment noted by hand for the whole cost moves along with a corrected total (CompanyCostService.update). */
    if (before && payments.length === 1 && payments[0].bankStatementLineId == null && cents(payments[0].amountEur) === cents(cashTotalOf(before)) && cents(total) !== cents(payments[0].amountEur)) {
      return `${head} · wordt mee ${formatEuro(total)}`;
    }
    if (totals.overpaidEur > 0) return `${head} · te veel betaald ${formatEuro(totals.overpaidEur)}`;
    if (totals.paid) return `${head} · volledig betaald`;
    return `${head} · ${formatEuro(totals.paidEur)} betaald · nog ${formatEuro(totals.openEur)}`;
  });
  readonly before = computed(() => (this.draft().id ? this.state.costs().find((row) => row.id === this.draft().id) ?? null : null));
  readonly becomingPaid = computed(() => !!this.draft().paidOn && !this.payments().length && (!this.draft().id || !this.before()?.paidOn));
  readonly bankDay = computed(() => (this.selectedBank() ? ddmm(bankTransactionDay(this.selectedBank()!)) : ''));
  lineDay(line: BankStatementLine): string { return ddmm(this.state.lineDay(line)); }

  setPaid(paid: boolean): void {
    this.edit({ paidOn: paid ? this.draft().paidOn ?? this.reading()?.paidOn ?? this.state.today() : null }, 'paidOn');
    if (!paid) this.unlinkBank();
  }

  /** The transaction that paid it: its day is the payment's; what it means for the amount is worked out (`role`), never written. */
  chooseBank(line: BankStatementLine | null): void {
    if (!line) { this.unlinkBank(); return; }
    this.typing.set(null);
    this.dropTyped();
    /* A transaction that carries something already is chosen for what is still open on it. */
    this.selectedBank.set(this.state.lineToLink(line));
    this.bankFromOffer.set(false);
    this.gapChoice.set(null);
    this.write({ paidOn: bankTransactionDay(line) });
  }

  takeOffer(line: BankStatementLine): void {
    this.bankOffer.set(null);
    this.chooseBank(line);
    this.bankFromOffer.set(true);
  }

  /** Excl. typed on this transaction goes with it. Without any other amount it is what he knows of the invoice, at the rate it came to. */
  private dropTyped(): void {
    const own = this.own(), pct = own.pct ?? this.money().pct;
    if (own.onBank === undefined) return;
    this.own.set({ ...(this.ownTotal() === null ? typeExcl({ ...own, pct: pct !== null && pct <= 100 ? pct : null }, own.onBank, 'invoice') : own), onBank: undefined });
  }

  unlinkBank(): void {
    this.typing.set(null);
    this.dropTyped();
    this.selectedBank.set(null);
    this.bankFromOffer.set(false);
    this.gapChoice.set(null);
  }

  /** The line of the question, while a linked transaction is not the invoice's total. */
  readonly gapText = computed(() => {
    const line = this.line(), total = this.ownTotal();
    if (!line || total === null || this.containerMode() || this.roleFor(null) !== 'ask') return null;
    return `Factuur ${formatEuro(total)}, transactie ${formatEuro(Math.abs(line.amountEur))}. Wat boek je?`;
  });
  /** The transaction is more than the invoice. */
  private readonly bankAbove = computed(() => !!this.line() && cents(Math.abs(this.line()!.amountEur)) > cents(this.ownTotal()) + 2);
  readonly gapInvoiceLabel = computed(() => (this.bankAbove() ? 'Alleen de factuur' : 'Hele factuur, deels betaald'));

  pickGap(choice: GapAnswer): void {
    if (!this.gapText()) return;
    this.typing.set(null);
    this.dropTyped();
    this.gapChoice.set(choice);
  }

  /** The whole invoice is booked and the transaction is not its total: a part of it, or a payment of more than this. */
  readonly partly = computed(() => this.role() === 'part');
  readonly bankWords = computed(() => {
    const role = this.role();
    return this.containerMode() || role === 'total' || (role === 'part' && this.bankAbove()) ? 'Betaald met transactie' : role === 'part' ? 'Deels betaald met transactie' : 'Transactie';
  });

  /** What stays to link on the transaction after this invoice, in cents (it is higher and carries the invoice as one part). */
  private readonly restOnBank = computed(() => {
    const line = this.line(), total = this.containerMode() ? this.containerEur() : this.ownTotal();
    if (!line || total === null || cents(Math.abs(line.amountEur)) <= cents(total) + 2) return 0;
    return this.containerMode() ? (this.cCurrency() === 'EUR' && !this.notedByHand() ? cents(Math.abs(line.amountEur)) - cents(total) : 0)
      : this.partly() ? cents(Math.abs(line.amountEur)) - cents(total) : 0;
  });
  /**
   * The transaction is higher than the invoice (2026-12-17): the invoice is booked as printed and goes on it as one part,
   * nothing asked. One quiet line says what stays; his other answer, for a tip or a discount the other way round, and back.
   */
  readonly aboveLine = computed<{ text: string; choice: { label: string; answer: GapAnswer | null } | null } | null>(() => {
    const line = this.line();
    if (!line || this.containerMode() || !this.bankAbove()) return null;
    const rest = this.restOnBank();
    if (rest) return { text: `Op deze betaling staat ${formatEuro(rest / 100)} meer; die blijft te koppelen`,
      choice: this.kind() === 'import' || this.draft().id ? null : { label: 'Toch alles op deze factuur', answer: 'bank' } };
    return this.gapChoice() === 'bank' && this.role() === 'total' ? { text: 'De hele betaling staat op deze factuur', choice: { label: 'Alleen de factuur', answer: null } } : null;
  });

  pickAbove(answer: GapAnswer | null): void {
    this.typing.set(null);
    this.dropTyped();
    this.gapChoice.set(answer);
  }

  /* ------------------------------------------------------------------ what was read, booked already, warnings */

  /** A save without an answer may have booked it: from then on the same invoice stops a second one, read or typed. */
  private readonly unsure = signal(false);
  /** What this popup sent last, and the costs there were before it. */
  private readonly sent = signal<{ cost: CompanyCost; known: ReadonlySet<number | null> } | null>(null);
  /** The cost it sent without hearing back, when the list holds it now (a receipt without number or name too). */
  private readonly lostOne = computed<CompanyCost | null>(() => {
    const sent = this.sent(), plain = (text: string | null | undefined): string => (text ?? '').trim().replace(/\s+/g, ' ');
    return sent ? this.state.costs().find((row) => !sent.known.has(row.id) && row.date === sent.cost.date && plain(row.description) === plain(sent.cost.description)
      && cents(cashTotalOf(row)) === cents(cashTotalOf(sent.cost))) ?? null : null;
  });
  /** The number as it stands in the form, so a misread one he corrects is looked up again. */
  readonly booked = computed<{ key: string; title?: string; text: string; cost: CompanyCost | null; orderId: number | null; line?: BankStatementLine } | null>(() => {
    const draft = this.draft();
    if (draft.id || this.bankCreatePending()) return null;
    const number = (draft.reference ?? '').trim(), invoice = { number, date: draft.date, party: draft.party, incl: this.totalNow(), excl: this.money().excl };
    /* A registration at a transaction that is not confirmed yet: it may be booked, and confirming it books it. */
    const pending = this.state.costBankCreatePending();
    if (pending && bookedCostOf(invoice, [{ ...pending.cost, id: -1 }], cashTotalOf)) {
      const line = pending.line;
      return { key: `line:${line.id}`, title: 'Deze factuur wacht op bevestiging', text: `Bij de transactie van ${ddmm(bankTransactionDay(line))} · ${formatEuro(Math.abs(line.amountEur))}`, cost: null, orderId: null, line };
    }
    if (!(this.proposal() || this.unsure())) return null;
    /* The rest of a customs invoice: its own first part is not this one booked; a second rest is. */
    const costs = this.state.costs().filter((row) => row.id !== this.rest?.costId), waved = this.bookAnyway();
    const cost = (this.unsure() ? this.lostOne() : null) ?? (waved ? bookedCostOf(invoice, costs.filter((row) => `cost:${row.id}` !== waved), cashTotalOf) : null) ?? bookedCostOf(invoice, costs, cashTotalOf);
    if (cost) return { key: `cost:${cost.id}`, text: `${cost.description || cost.party || 'Kost'} van ${ddmm(cost.date)} · ${formatEuro(cashTotalOf(cost))}${cost.reference ? ' · ' + cost.reference : ''}`, cost, orderId: null };
    const order = bookedOnContainerOf({ ...invoice, amounts: [this.cAmount(), this.totalNow(), this.money().excl, this.reading()?.totalIncl, this.reading()?.totalExcl] }, this.state.purchaseViews(), this.state.suppliers());
    return order ? { key: `order:${order.orderId}:${order.number}`, text: `Containerfactuur ${order.number} bij ${order.title}`, cost: null, orderId: order.orderId } : null;
  });
  /** The booking he saw and waved through ("Toch als nieuwe kost"); another one stops him again. */
  readonly bookAnyway = signal<string | null>(null);
  readonly waved = computed(() => !!this.booked() && this.bookAnyway() === this.booked()!.key);

  openBooked(): void {
    const booked = this.booked();
    if (!booked) return;
    if (booked.line) { this.mail?.clear('sheet'); this.state.openCostFromBank(booked.line); return; }
    if (booked.cost) { this.mail?.clear('sheet'); this.state.openCost(booked.cost, this.notOn(booked.cost.id!)); }
    else if (booked.orderId !== null) { this.close(); this.state.inspectItem({ kind: 'container', id: booked.orderId }); }
  }

  /**
   * "Die kost koppelen": only when it adds something. A cost on this transaction already is linked again only while both still have
   * something open (2026-12-17); else linking would change nothing and its undo would take off what was there.
   */
  readonly canLinkBooked = computed(() => {
    const cost = this.booked()?.cost, line = this.bankOrigin();
    if (!cost?.id || !line) return false;
    const fresh = this.state.costs().find((row) => row.id === cost.id) ?? cost;
    const here = (fresh.payments ?? []).some((payment) => payment.bankStatementLineId === line.id);
    return !here || (openOf(fresh) !== 0 && openOfLine(line) !== 0);
  });

  async linkBooked(): Promise<void> {
    const booked = this.booked(), line = this.bankOrigin();
    if (!booked?.cost?.id || !line || !this.canLinkBooked()) return;
    const costId = booked.cost.id;
    const fresh = this.state.costs().find((row) => row.id === costId) ?? booked.cost;
    const problem = await this.state.linkLine(line, { kind: 'cost-new', costId, title: `Kost · ${fresh.description}`, openEur: openOf(fresh) });
    if (problem) return;
    /* The invoice he just gave it goes along, unless that cost has it already. */
    const files = this.notOn(costId);
    if (files.length) void this.state.attach(costId, files);
    this.close();
  }

  /** The files here that this cost does not have yet. */
  private notOn(costId: number): File[] {
    const known = new Set(this.state.attachmentsFor(costId).map((asset) => asset.originalFilename));
    return this.pending().filter((file) => !known.has(file.name));
  }

  /** The same supplier and amount, booked before (the amount as it stands in the form, not the draft's). */
  readonly duplicates = computed(() => (this.draft().id || this.containerMode() ? [] : duplicateCandidates({ ...this.draft(), amountExclEur: this.stored().amountExclEur, foreign: this.foreignOf() ?? null }, this.state.costs())));

  /** The amber lines, at most three: the server's checks, doubtful fields, the invoice against the transaction, what the document is. */
  readonly ambers = computed(() => {
    const reading = this.reading(), proposal = this.proposal(), out: string[] = [];
    if (!this.booked() && this.duplicates().length) {
      const other = this.duplicates()[0];
      out.push(`Lijkt al geboekt: ${other.description} van ${ddmm(other.date)}, ${formatEuro(cashTotalOf(other))}${other.reference ? ' · ' + other.reference : ''}`);
    }
    /* An existing cost filled from its invoice ("Gegevens uit factuur invullen"). */
    if (!reading) out.push(...(this.entry?.note?.warnings ?? []));
    if (reading) {
      if (reading.kind === 'CREDIT_NOTE') out.push(`Dit is een creditnota${reading.creditedInvoice ? ' voor ' + reading.creditedInvoice : ''}: koppel ze bij de transactie${proposal?.bankDay ? ' van ' + ddmm(proposal.bankDay) : ''} of via Peppol / Odoo`);
      else if (reading.kind === 'SALES') out.push('Dit lijkt een verkoopfactuur van Enrosed zelf');
      else if (reading.kind === 'OTHER') out.push('Dit lijkt geen factuur');
      const currency = currencyOf(reading), line = this.line();
      const known = ibanKey(proposal?.party?.iban), read = ibanKey(reading.supplier?.iban);
      /* Still to pay, and another account than the one this name always had: look before the money leaves. */
      if (known && /^[A-Z]{2}\d{2}/.test(read) && known !== read && !line && !this.draft().paidOn && partyKey(this.draft().party) === partyKey(proposal?.partyName) && !(reading.doubtful ?? []).some((field) => /iban$/i.test(field))) {
        out.push(`Ander rekeningnummer dan je van ${proposal?.partyName} kent (eindigt op ${read.slice(-4)})`);
      }
      if (reading.notes?.trim()) out.push(reading.notes.trim());
      const beside = this.kind() === 'import' ? restBesideVat(reading, this.money().incl) : 0;
      if (cents(beside) > 2 && !this.draft().id) out.push(`${formatEuro(beside)} op deze factuur is geen invoer-btw: dat deel boek je na deze`);
      const paidDay = line ? this.state.lineDay(line) : '';
      if (line && reading.invoiceDate && daysBetween(paidDay, reading.invoiceDate) > 2) out.push(`Factuur van ${ddmm(reading.invoiceDate)}, betaald op ${ddmm(paidDay)}: is dit de juiste factuur?`);
      /* What he corrected himself needs no line any more. */
      for (const check of reading.checks ?? []) if (!CHECK_FIELDS.some(([words, fields]) => words.test(check) && fields.some((field) => !this.free(field)))) out.push(check);
      const invoiceEur = !this.free('amount') ? (this.role() === 'part' ? this.ownTotal() : this.totalNow()) : currency === 'EUR' ? reading.totalIncl : null;
      if (line && invoiceEur && Math.abs(cents(invoiceEur) - cents(Math.abs(line.amountEur))) > 2) {
        const rest = currency === 'EUR' && reading.amountDue != null && Math.abs(cents(reading.amountDue) - cents(Math.abs(line.amountEur))) <= 2;
        if (rest || (!this.gapText() && !this.aboveLine() && !this.restOnBank())) out.push(rest ? `Factuur ${formatEuro(invoiceEur)}, waarvan ${formatEuro(invoiceEur - reading.amountDue!)} al betaald was` : `Factuur ${formatEuro(invoiceEur)}, transactie ${formatEuro(Math.abs(line.amountEur))}`);
      }
      /* He had typed an amount before the invoice was read, and the invoice says another one. */
      if (!line && currency === 'EUR' && reading.totalIncl && this.kind() !== 'import' && this.unread?.touched.has('amount') && Math.abs(cents(reading.totalIncl) - cents(this.ownTotal())) > 2
        && Math.abs(cents(reading.totalExcl) - cents(this.ownTotal())) > 2) out.push(`Op de factuur staat ${formatEuro(reading.totalIncl)}`);
      const doubt = doubtLine(reading, (field) => !this.free(field));
      if (doubt) out.push(doubt);
      if (reading.confidence === 'LOW') out.push('Slecht leesbaar: kijk alles even na');
      if (this.containerMode() && (reading.vatAmount ?? 0) > 0) out.push(`Er staat ${moneyText(reading.vatAmount, currency)} btw op. Bij een container telt die niet mee in de aangifte.`);
      for (const warning of proposal?.warnings ?? []) if (warning.startsWith('Factuur lijkt') && this.free('vatRegime')) out.push(warning);
    }
    return [...new Set(out)].slice(0, 3);
  });

  /** Quiet lines: Odoo, vaste kost. */
  readonly notes = computed(() => {
    const out: string[] = [];
    const source = this.source();
    if (this.sourceLoading()) out.push('Bron van deze factuur controleren…');
    if (source) out.push(`Uit Odoo · ${source.snapshot.document.moveType === 'in_refund' ? 'creditnota' : 'factuur'}: bedragen en gegevens blijven zoals in Odoo. Btw ${formatEuro(source.snapshot.vatEur)}, totaal ${formatEuro(source.snapshot.totalEur)}.`);
    if (this.draft().recurringCostId) out.push('Automatisch geboekt als vaste kost. Pas de vaste kost aan voor de volgende periodes.');
    return out;
  });

  readonly moreSummary = computed(() => {
    const draft = this.draft(), parts: string[] = [];
    if (this.regimeUnsure() && this.free('vatRegime') && draft.vatRegime) parts.push('btw-regeling te bevestigen');
    const preset = EXPENSE_PRESETS.find((row) => row.code === draft.expenseType);
    if (draft.expenseType && draft.expenseType !== 'STANDARD' && preset) parts.push(preset.label.toLowerCase());
    else if (draft.vatDeductiblePct != null && draft.vatDeductiblePct !== 100) parts.push(`${draft.vatDeductiblePct} % aftrekbaar`);
    if (draft.costKind === 'GOODS' && this.purpose() === 'COST') parts.push('goederen');
    if (draft.salesChannel) parts.push(this.state.channelName(draft.salesChannel));
    if (draft.paymentReference?.trim()) parts.push('mededeling');
    if (draft.notes?.trim()) parts.push('notitie');
    return parts.join(' · ');
  });

  /* ------------------------------------------------------------------ the foot */

  readonly dueProblem = computed(() => {
    const draft = this.draft();
    return draft.dueDate && draft.date && draft.dueDate < draft.date ? 'De vervaldag ligt vóór de factuurdatum' : null;
  });

  private foreignMissing(): string {
    return !this.cTyped() ? `Vul het bedrag in ${this.currency()} in` : this.rateState() === 'busy' ? 'Koers ophalen…' : 'Vul de koers of het bedrag in euro in';
  }

  private readonly moneyProblem = computed(() => {
    if (this.sourceLocked()) return null;
    const kind = this.kind(), money = this.money();
    if (kind === 'import' && !(money.incl && money.incl > 0)) return 'Vul de betaalde invoer-btw in';
    if (kind === 'invoice' && money.excl === null) return money.incl !== null && money.pct === null ? 'Kies het btw-tarief' : this.foreign() ? this.foreignMissing() : 'Vul het bedrag excl. btw in';
    if (kind === 'invoice' && money.pct === null && !this.draft().id && this.draft().vatRegime !== 'FOREIGN_VAT') return 'Kies het btw-tarief';
    if (kind !== 'import' && money.excl === null) return this.foreign() ? this.foreignMissing() : 'Vul het bedrag in';
    if (kind === 'invoice' && money.incl !== null && cents(money.excl) > cents(money.incl)) return 'Excl. btw is hoger dan het totaal';
    const total = this.totalNow();
    if (!(total && total > 0)) return 'Vul een bedrag groter dan 0 in';
    const line = this.line();
    if (this.role() === 'ask') return 'Kies welk bedrag je boekt';
    if (line && !this.partly() && !bankAmountsMatch(Math.abs(line.amountEur), cashTotalOf({ ...this.draft(), ...this.stored() }))) return 'Het totaal verschilt van de transactie';
    return serverProblem(this.stored(), kind);
  });

  /** The one thing still missing, or null. */
  readonly missing = computed(() => {
    const draft = this.draft();
    if (this.sourceError()) return 'De factuurbron kon niet worden gecontroleerd';
    if (this.sourceLoading()) return 'Bron controleren…';
    if (this.bankCreatePending()) return null;
    /* Its number, date and rate are on their way, and with them whether it is booked already. */
    if (this.readState() === 'reading' && !draft.id) return 'De AI leest de factuur nog';
    if (this.reading()?.kind === 'CREDIT_NOTE' && !draft.id) return 'Een creditnota boek je hier niet';
    if (this.booked() && !this.waved()) return this.booked()!.title ?? 'Deze factuur staat al geboekt';
    if (this.containerAsk()) return 'Kies de container';
    if (this.containerMode()) {
      if (!(this.cAmount() && this.cAmount()! > 0)) return 'Vul het bedrag in';
      if (!(draft.reference ?? '').trim()) return 'Vul het factuurnummer in';
      if (!draft.date) return 'Vul de factuurdatum in';
      if (draft.date > this.state.today()) return 'De factuurdatum ligt in de toekomst';
      return null;
    }
    if (this.documentMissing()) return NEEDS_DOCUMENT;
    if (!(draft.description ?? '').trim()) return 'Vul de omschrijving in';
    if (!(draft.category ?? '').trim()) return 'Kies de categorie';
    if (!draft.date) return 'Vul de factuurdatum in';
    if (!draft.vatRegime) return this.sourceLocked() ? 'Kies de btw-regeling bij Meer' : 'Kies de btw bij Btw';
    const money = this.moneyProblem();
    if (money) return money;
    const regime = regimeProblem(this.regimeValue());
    if (regime) return regime;
    return this.dueProblem();
  });

  readonly footLine = computed(() => {
    const missing = this.missing();
    if (missing) return missing;
    const draft = this.draft();
    if (this.bankCreatePending()) return 'Bevestigt de vorige registratie, zonder tweede kost';
    const line = this.line();
    if (this.containerMode()) {
      const equal = line && this.cCurrency() === 'EUR' && !this.notedByHand() && Math.abs(cents(this.cAmount()) - cents(Math.abs(line.amountEur))) <= 2;
      const rest = this.restOnBank();
      return `Boekt op ${this.containerView()?.order.number ?? 'de container'}${line ? equal ? ` en koppelt de transactie van ${this.bankDay()}`
        : rest ? ` en koppelt ze aan de transactie van ${this.bankDay()} · nog ${formatEuro(rest / 100)} te koppelen` : '; de transactie koppel je daarna'
        : draft.paidOn ? '; de betaling noteer je daarna bij de container' : ''}`;
    }
    const total = formatEuro(cashTotalOf({ ...draft, ...this.stored() }));
    const pay = this.payments().length ? '' : line && this.partly() ? !this.bankAbove()
        ? `, met ${formatEuro(Math.abs(line.amountEur))} betaald op ${this.bankDay()}` : ` en koppelt ze aan de transactie van ${this.bankDay()} · nog ${formatEuro(this.restOnBank() / 100)} te koppelen`
      : line ? ` en koppelt de transactie van ${this.bankDay()}` : draft.paidOn ? ` · betaald op ${ddmm(draft.paidOn)}` : ' · nog te betalen';
    const extra = this.newSupplier() ? ' · komt in Leveranciers' : '';
    const unsure = this.regimeUnsure() && this.free('vatRegime') || this.fairQuestion() ? ' · btw-regeling te bevestigen' : '';
    return `${draft.id ? 'Bewaart' : 'Boekt'} ${total}${pay}${extra}${unsure}`;
  });

  /* ------------------------------------------------------------------ files */

  add(files: File[]): void {
    if (!files.length) return;
    const id = this.draft().id;
    if (id) { void this.state.attach(id, files); return; }
    this.pending.update((queue) => [...queue, ...files]);
    this.docTab.set('doc');
    const readable = files.find((file) => this.readingState?.readable(file));
    if (readable && this.readState() !== 'read' && this.readState() !== 'reading' && !this.bankCreatePending()) void this.readFile(readable);
  }

  /** A file taken off: what was read from it goes with it, and a file that is left is read instead. */
  unqueue(file: File): void {
    this.pending.update((queue) => queue.filter((row) => row !== file));
    if (file === this.containerDocument?.file) this.containerDocument = null;
    const reading = file === this.readFileNow(), filled = file === this.filledFrom();
    if (reading) { this.readTicket++; this.readFileNow.set(null); this.readState.set(this.filledFrom() && !filled ? 'read' : 'idle'); }
    if (filled) {
      this.forgetReading(false);
      this.unread = null; this.since = new Set(); this.learn = null; this.readName = null;
      this.filledFrom.set(null); this.reading.set(null); this.proposal.set(null);
      this.findContainer();
    }
    if (!(reading || filled) || this.filledFrom() || this.readState() === 'reading') return;
    this.readState.set('idle');
    const next = this.pending().find((row) => this.readingState?.readable(row));
    if (next) void this.readFile(next);
  }

  /** The original's document, off the copy: it has its own invoice. */
  dropCarried(asset: { id: number }): void {
    this.state.costCarriedDocuments.update((rows) => rows.filter((row) => row.id !== asset.id));
  }

  close(): void {
    this.mail?.clear('sheet');
    if (!this.bankCreatePending()) this.state.costFiles.set([]);
    this.state.costBankTransaction.set(null);
    this.state.costDraft.set(null);
  }

  /* ------------------------------------------------------------------ Boeken */

  async save(): Promise<void> {
    if (this.missing() || this.state.saving() || this.busy()) return;
    /* A name he typed and did not leave yet (an iPhone button takes no focus): when that changes what is booked, he sees it first. */
    const foot = this.footLine();
    this.commitParty();
    if (this.footLine() !== foot) return;
    this.readTicket++;
    const registration = this.state.costBankCreatePending();
    if (this.bankCreatePending() && registration) {
      /* The same request again, its part flag included; a customs invoice offers its rest as the first answer would have. */
      const reading = this.readingState, read = this.reading();
      const restEur = registration.cost.vatRegime === 'IMPORT_VAT_PAID' && !this.rest ? restBesideVat(read, registration.cost.amountInclEur) : 0;
      const action = restEur && reading ? { label: 'Rest van deze factuur boeken', run: () => reading.openRest() } : undefined;
      const saved = await this.state.saveCost(registration.cost, { bankTransaction: registration.line, part: registration.part, action });
      if (saved && restEur && reading && read && saved.id) reading.rest.set({ lineId: registration.line.id, files: [...registration.files], reading: read, restEur, costId: saved.id });
      if (saved) this.afterBooked(saved, registration.files, registration.line);
      return;
    }
    if (this.containerMode()) { await this.saveContainer(); return; }
    /* Held from the first click on: a name may be mended first, and a second click then sends nothing. */
    this.busy.set(true);
    try { await this.saveCost(); }
    finally { this.busy.set(false); }
  }

  /** After a cost was booked: its files, what its name learns, its row of Facturen lezen, the mail it came from, what is next on the transaction. */
  private afterBooked(saved: CompanyCost, files: readonly File[], line: BankStatementLine | null = null): void {
    if (saved.id && files.length) void this.state.attach(saved.id, files);
    this.state.costFiles.set([]);
    /* The invoice's own numbers belong to the name printed on it, not to another one he picked. */
    const learn = partyKey(saved.party) === partyKey(this.readName) ? this.learn : null;
    if (this.readingState) void this.readingState.afterCostSaved(saved, learn, this.bookedRow(files));
    this.readingState?.sharedBooked(files, 'COMPANY_COST', saved.id);
    if (this.rest && this.readingState?.rest() === this.rest) this.readingState.rest.set(null);
    this.nextOnBank(files, line, saved.id ?? null);
  }

  /**
   * A part of a transaction was booked (2026-12-17): the mail it came from is not offered again, and the transaction
   * stays in view with what is left. Booked from a set of mails, the next of that set opens on that rest.
   */
  private nextOnBank(files: readonly File[], line: BankStatementLine | null, costId: number | null = null): void {
    /* The mail comes back when this cost is deleted again; a container invoice stays booked. */
    const mail = this.mail, state = this.state, next = mail?.markBooked(files, line?.id ?? null, costId) ?? null;
    const now = line ? state.bankStatements().find((row) => row.id === line.id) ?? null : null;
    if (!now || !openOfLine(now)) return;
    const inspect = state.inspect();
    if (!(inspect?.kind === 'line' && inspect.id === now.id)) state.openLine(now.id);
    if (next && mail) setTimeout(() => { if (!state.costDraft()) void mail.useForLine(now, next.hit, next.file); });
  }

  /** The row of Facturen lezen this popup was opened from, when its own file is what was booked. */
  private bookedRow(files: readonly File[]): number | null {
    const id = this.entry?.batchRow ?? null, row = id === null ? null : this.readingState?.batch().find((item) => item.id === id);
    return row && files.includes(row.file) ? id : null;
  }

  /** No answer is no refusal: the lists are asked again before anything new goes out. False, with a word about it, while they cannot be asked. */
  private async askAgain(): Promise<boolean> {
    this.unsure.set(true);
    if (await this.state.recheckBooked()) return true;
    this.ui.toast('Geen verbinding: niet zeker of dit al geboekt is. Probeer straks opnieuw.', 'err');
    return false;
  }

  /** The cost is booked: its files, and the transaction as the part it paid. */
  private async finish(saved: CompanyCost, files: readonly File[], part: BankStatementLine | null, bank: BankStatementLine | null): Promise<void> {
    if (part && saved.id) await this.linkPart(part, saved);
    this.afterBooked(saved, files, part ?? bank);
  }

  private async saveCost(): Promise<void> {
    const files = this.pending();
    const draft = this.draft();
    /* Higher than the invoice: the invoice goes on it as one part (2026-12-17). Lower: the invoice is booked, the transaction linked as what it paid. */
    const linked = this.line(), partly = this.partly(), above = partly && !!linked && this.bankAbove(), part = partly && !above ? linked : null;
    if (!draft.id && (this.unsure() || this.state.saveUnsure())) {
      if (!(await this.askAgain())) return;
      if (this.booked() && !this.waved()) return;
    }
    let supplierId = draft.supplierId ?? (draft.id ? null : this.state.supplierNamed(draft.party)?.id ?? null);
    if (this.newSupplier()) {
      supplierId = await this.createSupplier();
      if (supplierId === null) return;
    }
    const confirmed = !(this.regimeUnsure() && this.free('vatRegime')) && !this.fairQuestion();
    const reference = (draft.paymentReference ?? '').trim();
    const cost: CompanyCost = {
      ...draft, ...this.stored(), vatRegimeConfirmed: confirmed, ...(draft.costKind === 'INVESTMENT' ? {} : { depreciationYears: null, depreciationStart: null }),
      ...(draft.id ? { supplierId: supplierId ?? (this.before()?.supplierId ? 0 : undefined), paymentReference: reference || (this.before()?.paymentReference ? '' : undefined) }
        : { supplierId: supplierId ?? undefined, paymentReference: reference || undefined }),
    };
    const foreign = this.foreignOf();
    if (foreign) cost.foreign = foreign; else delete cost.foreign;
    if (cost.supplierId === undefined) delete cost.supplierId;
    if (cost.paymentReference === undefined) delete cost.paymentReference;
    this.state.costFiles.set([...files]);
    const bank = part ? null : linked, opening = this.state.costOpening();
    const body: CompanyCost = { ...cost, reference: cost.reference?.trim() || null, paidOn: bank ? bankTransactionDay(bank) : part ? this.before()?.paidOn ?? null : cost.paidOn };
    if (!draft.id && !bank) this.sent.set({ cost: body, known: new Set(this.state.costs().map((row) => row.id)) });
    /* A customs invoice: its import VAT is booked now, the rest of it is offered next with the same file and reading. */
    const reading = this.readingState, restEur = !draft.id && this.kind() === 'import' && !this.rest ? restBesideVat(this.reading(), this.money().incl) : 0;
    const action = restEur && reading ? { label: 'Rest van deze factuur boeken', run: () => reading.openRest() } : undefined;
    let saved = await this.state.saveCost(body, { bankTransaction: bank, part: above || (!!bank && isRest(bank)), action });
    if (!saved && !draft.id && !bank && this.state.saveUnsure() && (await this.askAgain())) {
      /* Booked after all: the rest is done as if the answer had come. */
      saved = this.lostOne();
      if (saved) { this.ui.toast('Kost geboekt', 'ok', action); if (opening === this.state.costOpening()) this.state.costDraft.set(null); }
    }
    if (saved && restEur && reading && saved.id) reading.rest.set({ lineId: bank?.id ?? null, files: [...files], reading: this.reading()!, restEur, costId: saved.id });
    if (saved) await this.finish(saved, files, part, bank);
  }

  /**
   * The whole invoice is booked: the transaction goes on it as the part it paid; when that fails it opens, to link it
   * there. The rest of a transaction that carries something already is linked as a part (2026-12-17).
   */
  private async linkPart(line: BankStatementLine, saved: CompanyCost): Promise<void> {
    if (isRest(line)) {
      try {
        const now = await this.banking.addCostPayment(line.id, saved.id!, false, true);
        this.state.bankStatements.update((rows) => rows.map((row) => (row.id === now.id ? now : row)));
        await Promise.all([this.state.refreshBank(), this.state.reload(['costs'])]);
        this.state.flash(line.id);
        this.ui.toast('Kost geboekt en aan de transactie gekoppeld', 'ok');
      } catch (failure) {
        this.ui.toast(`Kost geboekt; koppelen lukte niet: ${messageOf(failure, 'probeer bij de transactie')}`, 'err');
        this.state.openLine(line.id);
      }
      return;
    }
    const problem = await this.state.linkLine(line, { kind: 'cost-new', costId: saved.id!, title: `Kost · ${saved.description}`, openEur: openOf(saved) });
    if (problem) this.state.openLine(line.id);
  }

  /** This payment stands on the container already, noted by hand: the transaction's own step links that one, never a second. */
  private readonly notedByHand = computed(() => {
    const line = this.selectedBank(), payee = payeeOfPurpose(this.purpose()), orderId = this.containerId();
    if (!line || !orderId) return false;
    const noted = this.state.payments().filter((row) => row.orderId === orderId && row.bankStatementLineId == null && !row.creditOffset);
    const of = (wanted: Payee): number[] => noted.filter((row) => (row.payee ?? 'SUPPLIER') === wanted).map((row) => cents(row.amountEur));
    const paid = cents(Math.abs(line.amountEur)), own = of(payee), same = (amount: number): boolean => Math.abs(amount - paid) <= 2;
    /* The goods and the inspection noted apart may be one transfer. */
    return own.some(same) || (payee === 'SUPPLIER' && own.some((goods) => of('SEPARATE').some((inspection) => same(goods + inspection))));
  });

  /** The files beside the invoice, onto the same container. */
  private async addContainerDocuments(orderId: number, files: readonly File[]): Promise<void> {
    try {
      for (const file of files) await this.sourcing.addDocument(orderId, await imageAsPdf(file), 'OTHER', null, null);
    } catch (failure) {
      this.ui.toast(`Factuur bewaard; een ander bestand niet: ${messageOf(failure, 'voeg het bij de container toe')}`, 'err');
    }
  }

  /** A goods supplier that is not in Leveranciers yet, with what the invoice holds. */
  private async createSupplier(): Promise<number | null> {
    const draft = this.draft(), name = partyKey(draft.party);
    /* The details printed under another name are not this supplier's. */
    const read = [this.readName, this.reading()?.supplier?.name].some((row) => partyKey(row) === name) ? this.reading()?.supplier : null;
    const currency = (this.reading()?.currency ?? 'EUR').toUpperCase();
    const country = (draft.supplierCountry || read?.country || '').toUpperCase();
    /* save() holds the lock already and still needs it after this step. */
    const held = this.busy();
    this.busy.set(true);
    try {
      if (this.state.sourceErrors(['suppliers']).length) {
        await this.state.reload(['suppliers']);
        const there = this.state.supplierNamed(draft.party);
        if (there?.id) return there.id;
        if (this.state.sourceErrors(['suppliers']).length) { this.ui.toast('Geen verbinding: de leverancier kon niet worden aangemaakt', 'err'); return null; }
      }
      const created = await this.sourcing.createSupplier({
        id: null, name: (draft.party ?? '').trim().slice(0, 200), country, addressLine1: read?.street ?? null, addressLine2: null, postalCode: read?.postalCode ?? null,
        city: read?.city ?? '', region: null, contact: '', email: read?.email ?? '', phone: read?.phone ?? '', currency: isCurrency(currency) ? currency : 'EUR',
        incoterm: '', portOfLoading: '', leadTimeDays: 0, notes: '',
      });
      this.state.suppliers.update((rows) => [...rows, created]);
      this.write({ supplierId: created.id });
      return created.id;
    } catch (failure) {
      this.ui.toast(messageOf(failure, 'De leverancier kon niet worden aangemaakt'), 'err');
      await this.state.reload(['suppliers']);
      return null;
    } finally { this.busy.set(held); }
  }

  /** Goods, freight or an inspection on a container: its purchase invoice with the file; on an equal euro transaction also paid and linked. */
  private async saveContainer(): Promise<void> {
    const orderId = this.containerId();
    const amount = this.cAmount();
    if (!orderId || !amount) return;
    if (this.unsure() || this.state.saveUnsure()) {
      this.busy.set(true);
      try { if (!(await this.askAgain()) || (this.booked() && !this.waved())) return; }
      finally { this.busy.set(false); }
    }
    /* The file went to another container first: it goes up again here, and leaves that one only when the invoice was refused there. */
    const misplaced = this.containerDocument && this.containerDocument.orderId !== orderId ? this.containerDocument : null;
    if (misplaced) { this.containerDocument = null; if (misplaced.refused) void this.sourcing.deleteDocument(misplaced.orderId, misplaced.id).catch(() => undefined); }
    const draft = this.draft(), payee = payeeOfPurpose(this.purpose()), currency = this.cCurrency();
    const line = this.line(), read = this.filledFrom() ?? this.readFileNow(), files = this.pending();
    const invoiceFile = this.containerDocument?.file ?? (read && files.includes(read) ? read : files[0]) ?? null;
    const file = this.containerDocument ? null : invoiceFile;
    this.busy.set(true);
    try {
      const invoice = await saveContainerInvoice(this.sourcing, orderId, {
        invoiceId: null, file,
        body: { payee, number: (draft.reference ?? '').trim().slice(0, 64), invoiceDate: draft.date, amount: Math.round(amount * 100) / 100, currency,
          amountEur: currency === 'EUR' ? null : this.cEur(), documentId: this.containerDocument?.id ?? null, notes: draft.notes?.trim() || null },
      }, (document) => { this.containerDocument = { id: document.id, file: file!, orderId, refused: false }; });
      const others = files.filter((row) => row !== invoiceFile);
      const title = this.containers().find((row) => row.orderId === orderId)?.label.split(' · ')[0] ?? 'de container';
      const equal = !!line && currency === 'EUR' && !this.notedByHand() && Math.abs(cents(amount) - cents(Math.abs(line.amountEur))) <= 2;
      /* A larger transaction, or the rest of one: the payment goes on it as one part, the rest stays to link (2026-12-17). */
      const below = !equal && !!line && this.restOnBank() > 0;
      if (line && (equal || below)) {
        try {
          const result = await this.banking.addPurchasePayment(line.id, orderId, [{ paidOn: this.state.lineDay(line), amount: Math.round((equal ? Math.abs(line.amountEur) : amount) * 100) / 100,
            currency: 'EUR', amountEur: null, label: null, payee, instalmentDue: null, settles: false, invoiceId: invoice.id }], below || isRest(line), openSeenEur(line));
          this.state.bankStatements.update((rows) => rows.map((row) => (row.id === result.line.id ? result.line : row)));
          const open = openOfLine(result.line);
          this.ui.toast(open ? `Factuur bij ${title} gezet · nog ${formatEuro(Math.abs(open))} te koppelen` : `Factuur bij ${title} gezet en transactie gekoppeld`, 'ok');
          this.state.flash(line.id);
        } catch (failure) {
          this.ui.toast(`Factuur bewaard; koppelen lukte niet: ${messageOf(failure, 'probeer bij de transactie')}`, 'err');
          this.state.containerToLink.set({ lineId: line.id, orderId, payee });
        }
      } else if (line) {
        this.state.containerToLink.set({ lineId: line.id, orderId, payee });
        this.ui.toast(`Factuur bij ${title} gezet. Kies nu hoe de transactie erbij hoort.`, 'ok');
      } else {
        this.ui.toast(draft.paidOn ? `Factuur bij ${title} gezet. Noteer nu de betaling van ${ddmm(draft.paidOn)}.` : `Factuur bij ${title} gezet`, 'ok',
          draft.paidOn ? undefined : { label: 'Container bekijken', run: () => this.state.inspectItem({ kind: 'container', id: orderId }) });
      }
      if (this.bookedRow(files) !== null) void this.readingState?.afterCostSaved({ ...draft, party: null }, null, this.bookedRow(files));
      this.readingState?.sharedBooked(files, 'PURCHASE_ORDER', orderId);
      if (this.rest && this.readingState?.rest() === this.rest) this.readingState.rest.set(null);
      if (others.length) await this.addContainerDocuments(orderId, others);
      this.close();
      if (line) this.state.openLine(line.id);
      else if (draft.paidOn) this.state.inspectItem({ kind: 'container', id: orderId });
      this.nextOnBank(files, line);
      void this.state.reload(['containers', 'payments']);
      void this.state.refreshBank();
    } catch (failure) {
      this.ui.toast(messageOf(failure, 'Factuur bewaren mislukt'), 'err');
      if (unanswered(failure)) { this.unsure.set(true); this.state.saveUnsure.set(true); await this.state.recheckBooked(); }
      else if (this.containerDocument) this.containerDocument = { ...this.containerDocument, refused: true };
    } finally { this.busy.set(false); }
  }
}
