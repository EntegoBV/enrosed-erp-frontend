import { bankAmountsMatch, bankAmountDifference } from '../../shared/bank-transaction-options';
import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { messageOf } from '../../core/api/errors';
import type { IncomingPaymentRow, SalesOrderView, SalesPayment } from '../../core/api/models';
import { BankingApi, type BankStatementLine } from '../../core/api/banking-api';
import { BankTransactionPicker } from '../../shared/bank-transaction-picker';
import { SalesPeppolPanel } from './sales-peppol-panel';
import { SalesApi } from '../../core/api/sales-api';
import { DateField } from '../../shared/date-field';
import { TimeField } from '../../shared/time-field';
import { EurPipe } from '../../shared/pipes';
import { Sheet, Ui } from '../../shared/ui';
import { isPartnerDocument } from './sales-payment-state';
import { salesAllProductsUnavailable } from './sales-line-availability';
import { ReceiptDraft, receiptLocalParts, receiptRequest } from '../../shared/received-at';
import { companyReceiptAccount, receiptAccountChoices, receiptAccountValue, type ReceiptBankAccount } from './receipt-bank-account';
import { creditNoteSettlement, isCreditNote, isOffsetPayment } from './sales-credit-note';
import { leaveInvoice } from './sales-invoice-minimum';
import { salesNumber } from '../../shared/sales-number';
import { structuredReferenceIn } from '../../shared/structured-reference';

/**
 * Money on a claim document. An invoice shows 'Ontvangen & open'; a credit
 * note shows 'Tegoed & afhandeling' (verrekend, terugbetaald, still open).
 * A node harness compiles this class with its imports stripped: a new import
 * or construction-time member needs an entry in tests/receipt-bank-account.test.mts.
 */
@Component({
  selector: 'app-sales-receipts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, DateField, TimeField, EurPipe, Sheet, BankTransactionPicker, SalesPeppolPanel],
  template: `
    @if (credit()) {
      <section class="receipts receipts--credit" aria-label="Tegoed en afhandeling">
        <header><div><span class="eyebrow">Tegoed</span><h3>Tegoed &amp; afhandeling</h3></div><span class="receipts__status">{{ statusLabel() }}</span></header>
        @if (summary(); as summary) {
          @if (dead()) {
            <p class="receipts__hint">Deze creditnota is {{ statusLabel().toLowerCase() }}. Het tegoed van {{ (settlement()?.tegoedEur ?? 0) | eur }} vervalt en telt nergens meer mee; de factuur telt weer volledig.</p>
          } @else if (settlement(); as s) {
            <div class="receipts__metrics receipts__metrics--4"><div><span>Creditnota incl. btw</span><b>{{ s.tegoedEur | eur }}</b></div><div><span>Verrekend</span><b>{{ s.offsetEur | eur }}</b></div><div><span>Terugbetaald</span><b>{{ s.refundedEur | eur }}</b></div><div [class.is-open]="s.openEur > 0" [class.is-done]="s.openEur <= 0 && view().order.status !== 'CONCEPT'"><span>Nog af te handelen</span><b>{{ s.openEur | eur }}</b></div></div>
          }
          @if (view().creditedInvoiceId && view().creditedInvoiceNumber) { <div class="receipts__credit-links"><a [routerLink]="['/sales', view().creditedInvoiceId]">Op factuur {{ view().creditedInvoiceNumber }}{{ original() ? ' · ' + (originalOpenEur() > 0 ? (originalOpenEur() | eur) + ' nog open' : 'betaald') : '' }} ›</a></div> }
          <div class="receipts__trail">
            @for (payment of summary.payments; track payment.id) {
              <article><div><b>{{ abs(payment.amountEur) | eur }} {{ offset(payment) ? 'verrekend met ' + offsetPartner(payment) : payment.amountEur < 0 ? 'terugbetaald' : 'ontvangen' }}</b><span>{{ stamp(payment.receivedAt, payment.timeZone) }}</span><small>{{ payment.timeZone }}@if (payment.bankAccount) { · {{ payment.bankAccount }} }@if (payment.reference) { · {{ payment.reference }} }</small><small>Geregistreerd {{ stamp(payment.recordedAt, payment.timeZone) }}@if (payment.actor) { · {{ payment.actor }} }</small></div>@if (offset(payment)) { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="withdraw(payment)">Intrekken</button> } @else { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="edit(payment)">Corrigeren</button> }</article>
            } @empty { <p class="receipts__hint">{{ view().order.status === 'CONCEPT' ? 'Geef de creditnota definitief uit om ze te verrekenen of terug te betalen.' : 'Nog niets verrekend of terugbetaald.' }}</p> }
          </div>
          @if (view().order.status === 'CONCEPT') {
            <button class="btn btn--primary btn--sm" type="button" [disabled]="busy() || dirty()" (click)="issue()">Uitreiken zonder e-mail</button>
            <p class="receipts__hint">Uitreiken zet de creditnota vast; daarna kun je ze e-mailen, verrekenen of terugbetalen.</p>
          } @else if (settled()) {
            <p class="receipts__hint">Het tegoed is volledig verrekend of terugbetaald.</p>
          } @else if (canSettle()) {
            <div class="receipts__actions">
              @if (originalOpenEur() > 0 && view().creditedInvoiceNumber) { <button class="btn btn--primary btn--sm" type="button" [disabled]="busy() || dirty()" (click)="applyRequested.emit(view().creditedInvoiceId ?? null)">Verrekenen met {{ view().creditedInvoiceNumber }} · {{ applyMaxEur() | eur }}</button> }
              <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="applyRequested.emit(null)">Verrekenen met andere factuur…</button>
              @if (canRefund()) { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="refund()">Terugbetaling noteren · {{ summary.refundableEur | eur }}</button> }
            </div>
            @if (!(originalOpenEur() > 0)) { <p class="receipts__hint">Verreken de rest met een volgende factuur of noteer een terugbetaling.</p> }
          }
        } @else { <p class="receipts__hint">De betalingsgegevens konden niet worden geladen. Vernieuw de creditnota.</p> }
        @if (dirty()) { <p class="receipts__hint">Sla eerst de wijzigingen op voordat je het tegoed afhandelt.</p> }
        @if (containerId(); as id) { <a class="receipts__link" [routerLink]="['/purchasing', id]">Container, voorschotten &amp; slotafrekening ›</a> }
      </section>
    } @else if (view().order.docType === 'FACTUUR') {
      <section class="receipts" aria-label="Ontvangen betalingen">
        <header><div><span class="eyebrow">{{ partner() ? 'Partnerontvangsten' : 'Klantbetalingen' }}</span><h3>Ontvangen &amp; open</h3></div><span class="receipts__status">{{ statusLabel() }}</span></header>
        @if (summary(); as summary) {
          <div class="receipts__metrics"><div><span>Factuur incl. btw</span><b>{{ summary.invoiceTotalEur | eur }}</b></div><div><span>Netto ontvangen</span><b>{{ summary.receivedEur | eur }}</b></div><div><span>Nog te ontvangen</span><b>{{ summary.remainingEur | eur }}</b></div></div>
          @if (structuredReference(); as reference) {
            <div class="receipts__reference">
              <div><span>Gestructureerde mededeling</span><b>{{ reference }}</b></div>
              <button type="button" class="btn btn--sm" aria-label="Gestructureerde mededeling kopiëren" (click)="copyReference(reference)">Kopiëren</button>
            </div>
          }
          @if ((summary.refundedEur ?? 0) > 0) { <p class="receipts__hint">Bruto ontvangen {{ summary.grossReceivedEur | eur }} · terugbetaald {{ summary.refundedEur | eur }}</p> }
          @if (view().creditNotes?.length) {
            <div class="receipts__credit-links">
              @for (note of view().creditNotes; track note.id) {
                <a [routerLink]="['/sales', note.id]">{{ note.status === 'CONCEPT' ? 'Creditnota in concept' + (note.number ? ' ' + note.number : '') : (note.totalInclVatEur | eur) + ' gecrediteerd via ' + note.number }} ›</a>
              }
            </div>
          }
          @if (summary.overpaidEur > 0) { <p class="receipts__warning">{{ summary.overpaidEur | eur }} meer ontvangen dan de factuur. Controleer of dit moet worden terugbetaald of verrekend.</p> }
          @if (summary.creditEur > 0) { <p class="receipts__warning">{{ summary.creditEur | eur }} credit voor de klant. Dit is geen open inkomende betaling.</p> }
          @if (summary.legacyPaidMarker) { <p class="receipts__warning">De historische betaalmarkering is als ontvangst overgenomen. Corrigeer die bestaande ontvangst als het bedrag of tijdstip niet klopt. Een nieuwe ontvangst wordt erbij opgeteld.</p> }
          @if (summary.instalments.length) {
            <div class="receipts__plan"><b>Deelbetalingen binnen deze factuur</b>@for (step of summary.instalments; track step.key) {
              <div><span>{{ step.label }}<small>{{ step.paidEur | eur }} ontvangen van {{ step.expectedEur | eur }}</small></span><b>{{ step.remainingEur | eur }} open</b>@if (step.remainingEur > 0 && canRecord()) { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" [attr.aria-label]="'Ontvangst registreren: ' + step.label" (click)="add(step.remainingEur)">Noteren</button> }</div>
            }</div>
          }
          <div class="receipts__trail">
            @for (payment of summary.payments; track payment.id) {
              <article><div><b>{{ abs(payment.amountEur) | eur }} {{ offset(payment) ? 'verrekend met ' + offsetPartner(payment) : payment.amountEur < 0 ? 'terugbetaald' : 'ontvangen' }}@if (payment.legacy) { · historisch }</b><span>{{ stamp(payment.receivedAt, payment.timeZone) }}</span><small>{{ payment.timeZone }}@if (payment.bankAccount) { · {{ payment.bankAccount }} }@if (payment.reference) { · {{ payment.reference }} }</small><small>Geregistreerd {{ stamp(payment.recordedAt, payment.timeZone) }}@if (payment.actor) { · {{ payment.actor }} }</small></div>@if (offset(payment)) { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="withdraw(payment)">Intrekken</button> } @else { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="edit(payment)">Corrigeren</button> }</article>
            } @empty { <p class="receipts__hint">{{ view().order.status === 'CONCEPT' ? 'Ontvangsten kun je na het uitreiken registreren.' : 'Nog geen ontvangsten geregistreerd. Het versturen van de factuur registreert geen betaling.' }}</p> }
          </div>
          @if (view().order.status === 'CONCEPT') { <button class="btn btn--primary btn--sm" type="button" [disabled]="busy() || dirty() || allProductsUnavailable(view())" (click)="issue()">{{ summary.invoiceTotalEur > 0 ? 'Uitgeven zonder e-mail & ontvangst noteren' : 'Uitgeven zonder e-mail' }}</button><p class="receipts__hint">@if (allProductsUnavailable(view())) { Alle producten staan tijdelijk op 0. Herstel minstens één product voordat je deze factuur uitgeeft. } @else { Geef de factuur definitief uit om ontvangsten te registreren. De factuur wordt dan vastgezet. }</p> }
          @if (canRefund()) { <button class="btn btn--sm" type="button" [disabled]="busy() || dirty()" (click)="refund()">Terugbetaling noteren · {{ summary.refundableEur | eur }}</button> }
          @if (canRecord()) { <button class="btn btn--primary btn--sm" type="button" [disabled]="busy() || dirty()" (click)="add()">+ Ontvangst registreren</button> }
        } @else { <p class="receipts__hint">De betalingsgegevens konden niet worden geladen. Vernieuw de factuur.</p> }
        @if (dirty()) { <p class="receipts__hint">Sla eerst de factuurwijzigingen op voordat je een ontvangst registreert of corrigeert.</p> }
        @if (containerId(); as id) { <a class="receipts__link" [routerLink]="['/purchasing', id]">Container, voorschotten &amp; slotafrekening ›</a> }
      </section>
    }
    @if ((credit() || view().order.docType === 'FACTUUR') && view().order.status !== 'CONCEPT' && !dead()) {
      <app-sales-peppol-panel [orderId]="view().order.id" [dirty]="dirty()" />
    }
    @if (draft(); as draft) {
      <app-sheet [title]="draft.direction === 'REFUND' ? (draft.id ? 'Terugbetaling corrigeren' : 'Terugbetaling registreren') : (draft.id ? 'Ontvangst corrigeren' : 'Ontvangst registreren')" (closed)="close()">
        <div body>
          <p class="receipts__hint">{{ view().order.number || 'Concept' }} · noteer de werkelijk uitgevoerde bankbeweging. Een registratie voert zelf geen bankbetaling uit.</p>
          @if (summary()?.legacyPaidMarker) { <p class="receipts__warning">Een nieuwe ontvangst telt bovenop de historische betaling. Gebruik Corrigeren bij de bestaande ontvangst om het oorspronkelijke bedrag of tijdstip recht te zetten.</p> }
          <app-bank-transaction-picker [direction]="draft.direction === 'REFUND' ? 'OUTGOING' : 'INCOMING'" [expectedReference]="draft.direction === 'REFUND' ? null : structuredReference()" [amount]="draft.amount" [selected]="selectedBank()" [disabled]="busy()" (selectedChange)="chooseBank($event)" />
          @if (differentReference()) { <p class="receipts__warning" role="alert">De gestructureerde mededeling is onduidelijk of hoort niet bij deze factuur. Controleer de transactie voordat je koppelt.</p> }
          @if (selectedBankDifference() !== null && selectedBankDifference() !== 0) { <p class="receipts__hint">Verschil bank − bestaande betaling: {{ selectedBankDifference()! | eur }}. De oorspronkelijke bedragen blijven behouden; maximaal € 0,02 is toegestaan.</p> }
          @if (selectedBank()) {
            @if (!draft.id && existingBankPayments().length) {
              <label class="field"><span>Betaling op deze factuur</span><select class="select" [ngModel]="bankPaymentId()" (ngModelChange)="bankPaymentId.set($event)">
                @for (payment of existingBankPayments(); track payment.id) { <option [ngValue]="payment.id">Bestaande betaling · {{ stamp(payment.receivedAt, payment.timeZone) }} · {{ payment.amountEur | eur }}</option> }
                <option [ngValue]="null">Nieuwe betaling registreren</option>
              </select></label>
              @if (bankPaymentId() === null) { <label class="receipts__hint"><input type="checkbox" [checked]="bankNewConfirmed()" (change)="bankNewConfirmed.set($any($event.target).checked)" /> Dit is een andere betaling dan de bestaande ontvangsten.</label> }
            }
          } @else {
          <div class="form-grid">
            <label class="field"><span>{{ draft.direction === 'REFUND' ? 'Terugbetaald bedrag (EUR)' : 'Ontvangen bedrag (EUR)' }}</span><input class="input" id="receipt-amount" type="number" min="0.01" step="0.01" inputmode="decimal" [ngModel]="draft.amount" (ngModelChange)="patch({ amount: +$event })" /></label>
            <div class="field"><label>Bankdatum</label><app-date-field [value]="draft.day" (valueChange)="patch({ day: $event })" /></div>
            <label class="field"><span>Tijdstip</span><app-time-field [seconds]="true" [value]="draft.time" (valueChange)="patch({ time: $event || '' })" /></label>
            <label class="field"><span>Tijdzone van dit tijdstip</span><input class="input" list="receipt-time-zones" [ngModel]="draft.timeZone" (ngModelChange)="patch({ timeZone: $event })" /><datalist id="receipt-time-zones"><option value="Europe/Brussels"></option><option value="Europe/Amsterdam"></option><option value="UTC"></option><option value="Asia/Shanghai"></option></datalist></label>
            <div class="field span-2 receipts__account">
              <label for="receipt-bank-account">{{ draft.direction === 'REFUND' ? 'Terugbetaald vanaf rekening' : 'Ontvangen op rekening' }}</label>
              <select class="select" id="receipt-bank-account" [ngModel]="draft.bankAccount" [disabled]="busy() || !accountChoices().length" [attr.aria-busy]="accountLoading()" aria-describedby="receipt-account-info" (ngModelChange)="selectAccount($event)">
                @if (originalAccount() === null) { <option value="" disabled>{{ accountLoading() ? 'Bankrekening laden…' : 'Kies een bankrekening' }}</option> }
                @for (account of accountChoices(); track account.value) { <option [value]="account.value">{{ account.label }}</option> }
              </select>
              <div id="receipt-account-info">
                @if (selectedAccount(); as account) { <p class="receipts__account-selected">{{ account.label }}</p> }
                @if (accountLoading()) { <p class="receipts__hint" role="status">Bedrijfsrekening laden…</p> }
                @if (accountError()) { <div class="receipts__account-error" role="alert"><span>{{ accountError() }}</span><button class="btn btn--sm" type="button" [disabled]="accountLoading() || busy()" (click)="loadBankAccount()">Opnieuw laden</button><a routerLink="/settings">Bedrijfsinstellingen</a></div> }
                @if (draft.id) { <p class="receipts__hint">De oorspronkelijke rekening blijft behouden totdat je zelf een andere kiest.</p> }
              </div>
            </div>
            <label class="field span-2"><span>Referentie / mededeling</span><input class="input" maxlength="500" placeholder="Mededeling op het bankafschrift" [ngModel]="draft.reference" (ngModelChange)="patch({ reference: $event })" /></label>
          </div>
          }
          @if (error()) { <p class="receipts__error" role="alert">{{ error() }}</p> }
        </div>
        <div foot style="display:contents">@if (draft.id) { <button class="btn btn--danger" type="button" [disabled]="busy()" (click)="remove(draft.id)">Verwijderen</button> }<span class="spacer"></span><button class="btn" type="button" [disabled]="busy()" (click)="close()">Annuleren</button><button class="btn btn--primary" type="button" [disabled]="busy() || (selectedBank() ? (!draft.id && existingBankPayments().length > 0 && bankPaymentId() === null && !bankNewConfirmed()) : !accountReady())" (click)="save()">{{ busy() ? 'Bewaren…' : selectedBank() ? 'Banktransactie koppelen' : 'Bankbeweging bewaren' }}</button></div>
      </app-sheet>
    }
  `,
  styles: `
    .receipts__reference{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:12px 0;padding:10px 12px;border-radius:12px;background:var(--surface-2)}
    .receipts__reference span{display:block;color:var(--muted);font-size:11px;margin-bottom:4px}
    .receipts__reference b{font-size:14px;font-variant-numeric:tabular-nums;user-select:all;overflow-wrap:anywhere}
    :host{display:block;min-width:0}.receipts{padding:14px;margin:12px 0;border:1px solid var(--line);border-radius:14px;background:var(--surface)}.receipts header{display:flex;align-items:start;justify-content:space-between;gap:8px}.eyebrow{font-size:10px;color:var(--rose-dark);text-transform:uppercase;font-weight:700}h3{font-size:16px;margin:4px 0 12px}.receipts__status{font-size:10px;color:var(--muted);padding:4px 7px;border-radius:999px;background:var(--surface-2)}.receipts__metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.receipts__metrics>div{display:grid;gap:5px}.receipts__metrics span{font-size:10px;color:var(--muted)}.receipts__metrics b{font-size:14px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.receipts__plan{padding:12px;margin:12px 0;border-radius:12px;background:var(--surface-2);font-size:12px}.receipts__plan>div{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px}.receipts__plan small{display:block;font-size:10px;color:var(--muted);margin-top:3px}.receipts__plan>div>b{font-size:11px;white-space:nowrap}.receipts__trail{margin:10px 0}.receipts__trail article{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 0;border-top:1px solid var(--line)}.receipts__trail article>div{display:grid;gap:4px;min-width:0}.receipts__trail span{font-size:11px}.receipts__trail small{font-size:10px;color:var(--muted);overflow-wrap:anywhere}.receipts__warning{padding:10px;border-radius:10px;background:var(--warn-soft);font-size:11px;line-height:1.5;margin:10px 0}.receipts__hint{font-size:11px;color:var(--muted);line-height:1.5;margin:10px 0}.receipts__error{font-size:12px;color:var(--danger);line-height:1.5;margin-top:12px}.receipts__link{display:block;margin-top:12px;color:var(--rose-dark);font-size:11px}.field>span{font-size:12px;font-weight:650}.receipts__account{min-width:0}.receipts__account select{width:100%;max-width:100%;min-width:0;font-size:12px;min-height:44px;text-overflow:ellipsis}.receipts__account-error{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--danger);line-height:1.5;margin-top:8px}.receipts__account-error>span{flex:1 1 100%}.receipts__account-error>a{color:var(--rose-dark)}.receipts__account .receipts__hint{margin:5px 0 0}.receipts__account-selected{display:none}@media(max-width:520px){.receipts__account select{font-size:16px}.receipts__account-selected{display:block;font-size:11px;line-height:1.6;color:var(--muted);overflow-wrap:anywhere;margin:6px 0}}.form-grid{margin-top:12px}
  `,
})
export class SalesReceipts implements OnDestroy {
  readonly allProductsUnavailable = salesAllProductsUnavailable;
  readonly view = input.required<SalesOrderView>();
  readonly dirty = input(false);
  readonly openRequest = input(0);
  /** Bumped by a host to open the refund sheet (a credit note's 'Terugbetaling noteren'). */
  readonly refundRequest = input(0);
  readonly changed = output<SalesOrderView>();
  /** A credit note asks its host to open the offset sheet: the invoice to preselect, or null for the list. */
  readonly applyRequested = output<number | null>();
  readonly draft = signal<ReceiptDraft | null>(null);
  readonly selectedBank = signal<BankStatementLine | null>(null);
  readonly bankPaymentId = signal<number | null>(null);
  readonly bankNewConfirmed = signal(false);
  readonly existingBankPayments = computed(() => {
    const bank = this.selectedBank();
    return bank ? (this.summary()?.payments ?? []).filter(payment => !isOffsetPayment(payment) && bankAmountsMatch(payment.amountEur, bank.amountEur)) : [];
  });
  readonly selectedBankDifference = computed(() => {
    const bank = this.selectedBank();
    const id = this.draft()?.id ?? this.bankPaymentId();
    const payment = (this.summary()?.payments ?? []).find(row => row.id === id);
    return bank && payment ? bankAmountDifference(bank.amountEur, payment.amountEur) : null;
  });
  readonly error = signal('');
  readonly busy = signal(false);
  readonly configuredAccount = signal<ReceiptBankAccount | null>(null);
  /** null denotes a new receipt; an empty string preserves a historical missing account. */
  readonly originalAccount = signal<string | null>(null);
  readonly accountLoading = signal(false);
  readonly accountError = signal('');
  readonly accountChoices = computed(() => receiptAccountChoices(this.configuredAccount(), this.originalAccount()));
  readonly selectedAccount = computed(() => this.accountChoices().find(account => account.value === this.draft()?.bankAccount) ?? null);
  readonly accountReady = computed(() => {
    if (!this.draft()) return false;
    try { receiptAccountValue(this.draft()!.bankAccount, this.configuredAccount(), this.originalAccount()); return true; }
    catch { return false; }
  });
  private draftVersion = 0;
  private accountRequestVersion = 0;
  private draftOrderId: number | null = null;
  private accountTouched = false;
  private destroyed = false;
  readonly summary = computed(() => this.view().paymentSummary);
  readonly partner = computed(() => isPartnerDocument(this.view().order));
  readonly containerId = computed(() => this.view().order.partnerPurchaseOrderId ?? this.view().order.sourcePurchaseOrderId);
  /** The credit variant: 'Tegoed & afhandeling' instead of receipts. */
  readonly credit = computed(() => isCreditNote(this.view().order));
  readonly settlement = computed(() => (this.credit() ? creditNoteSettlement(this.summary(), this.view().order.status) : null));
  /** A cancelled credit note: the server summary keeps its creditEur, but nothing is open any more. */
  readonly dead = computed(() => this.credit() && ['GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(this.view().order.status));
  readonly settled = computed(() => this.credit() && !this.dead() && this.view().order.status !== 'CONCEPT' && (this.summary()?.status === 'PAID' || this.summary()?.status === 'OVERPAID' || this.view().order.status === 'BETAALD'));
  /** The credited invoice, fetched for the 'Verrekenen met F-…' button and the link line. */
  readonly original = signal<SalesOrderView | null>(null);
  readonly originalOpenEur = computed(() => Math.max(0, this.original()?.paymentSummary?.remainingEur ?? 0));
  readonly applyMaxEur = computed(() => Math.min(this.originalOpenEur(), Math.max(0, this.summary()?.creditEur ?? 0)));
  readonly canSettle = computed(() => this.credit() && !['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(this.view().order.status) && (this.summary()?.creditEur ?? 0) > 0);
  readonly canRecord = computed(() => this.view().order.docType === 'FACTUUR'
    && !['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(this.view().order.status) && (this.summary()?.invoiceTotalEur ?? 0) > 0);
  readonly structuredReference = computed(() => this.canRecord() ? this.view().order.structuredReference ?? null : null);
  readonly differentReference = computed(() => {
    const bank = this.selectedBank();
    const found = bank && bank.amountEur > 0 ? structuredReferenceIn(bank.reference) : null;
    return !!found && (!found.reference || found.reference !== this.structuredReference());
  });
  async copyReference(reference: string): Promise<void> {
    try { await navigator.clipboard.writeText(reference); this.ui.toast('Mededeling gekopieerd'); }
    catch { this.ui.toast('Kopiëren lukt niet in deze browser', 'err'); }
  }
  readonly canRefund = computed(() => !['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(this.view().order.status) && (this.summary()?.refundableEur ?? 0) > 0);
  readonly statusLabel = computed(() => {
    const status = this.view().order.status;
    if (status === 'CONCEPT') return 'Concept';
    if (this.credit()) return this.dead() ? (status === 'GEANNULEERD' ? 'Geannuleerd' : status === 'VERLOPEN' ? 'Verlopen' : 'Afgewezen') : this.settled() ? 'Afgehandeld' : 'Tegoed open';
    return ({ UNPAID: 'Nog te ontvangen', PARTIAL: 'Deels ontvangen', PAID: this.summary()?.invoiceTotalEur && this.summary()!.invoiceTotalEur < 0 ? 'Volledig afgehandeld' : 'Volledig ontvangen', OVERPAID: 'Te veel ontvangen', CREDIT: 'Credit' })[this.summary()?.status ?? 'UNPAID'];
  });
  private readonly sales = inject(SalesApi);
  private readonly banking = inject(BankingApi);
  private readonly ui = inject(Ui);

  constructor() {
    effect(() => { if (this.openRequest() > 0) untracked(() => this.add()); });
    effect(() => { if (this.refundRequest() > 0) untracked(() => this.refund()); });
    effect(() => { const id = this.view().order.id; untracked(() => { if (this.draftOrderId !== null && this.draftOrderId !== id) this.clearDraft(); }); });
    /* A credit note reads its invoice's open amount so 'Verrekenen met F-…' knows its cap; every fresh view refetches it. */
    effect(() => {
      const view = this.view();
      const originalId = isCreditNote(view.order) ? (view.order.creditedInvoiceId ?? view.creditedInvoiceId ?? null) : null;
      untracked(() => { void this.loadOriginal(originalId); });
    });
  }
  private originalVersion = 0;
  private async loadOriginal(id: number | null): Promise<void> {
    const version = ++this.originalVersion;
    if (id == null) { this.original.set(null); return; }
    try {
      const original = await this.sales.order(id);
      if (!this.destroyed && version === this.originalVersion) this.original.set(original);
    } catch { if (version === this.originalVersion) this.original.set(null); }
  }
  offset(payment: SalesPayment): boolean { return isOffsetPayment(payment); }
  /**
   * The other document of a verrekening: the row's number when the server sent
   * it, else the link we know, else the reference 'Verrekening {cn} met {nr}',
   * of which the number that is not our own names the partner (an offset with
   * another invoice than the credited one has no link on the invoice side).
   */
  offsetPartner(payment: SalesPayment): string {
    const sent = (payment as Partial<IncomingPaymentRow>).offsetOrderNumber;
    if (sent) return sent;
    const view = this.view();
    if (payment.offsetOrderId != null) {
      if (payment.offsetOrderId === (view.order.creditedInvoiceId ?? view.creditedInvoiceId) && view.creditedInvoiceNumber) return view.creditedInvoiceNumber;
      const note = view.creditNotes?.find((item) => item.id === payment.offsetOrderId);
      if (note) return salesNumber({ number: note.number, docType: 'CREDITNOTA' });
    }
    const match = /^Verrekening (\S+) met (\S+)/.exec(payment.reference ?? '');
    if (match) return match[1] === view.order.number ? match[2] : match[2] === view.order.number ? match[1] : (this.credit() ? match[2] : match[1]);
    return this.credit() ? 'factuur' : 'creditnota';
  }
  abs(value: number): number { return Math.abs(value); }
  private beginDraft(draft: ReceiptDraft): void {
    this.selectedBank.set(null); this.bankPaymentId.set(null); this.bankNewConfirmed.set(false);
    this.draftVersion++; this.draftOrderId = this.view().order.id; this.accountTouched = false;
    this.originalAccount.set(draft.id ? draft.bankAccount ?? '' : null);
    this.configuredAccount.set(null); this.accountLoading.set(false); this.accountError.set('');
    this.draft.set(draft);
    void this.loadBankAccount();
  }
  private clearDraft(): void {
    this.selectedBank.set(null); this.bankPaymentId.set(null); this.bankNewConfirmed.set(false);
    this.draftVersion++; this.accountRequestVersion++; this.draftOrderId = null;
    this.draft.set(null); this.accountLoading.set(false);
  }
  async loadBankAccount(): Promise<void> {
    if (!this.draft() || this.accountLoading() || this.destroyed) return;
    const draftVersion = this.draftVersion, request = ++this.accountRequestVersion, orderId = this.view().order.id;
    this.accountLoading.set(true); this.accountError.set('');
    try {
      const account = companyReceiptAccount(await this.sales.company());
      if (this.destroyed || draftVersion !== this.draftVersion || request !== this.accountRequestVersion || this.view().order.id !== orderId) return;
      this.configuredAccount.set(account);
      if (!account) { this.accountError.set('Er staat geen bruikbare IBAN in de bedrijfsinstellingen.'); return; }
      const draft = this.draft();
      if (draft && !draft.id && !this.accountTouched && !draft.bankAccount) this.draft.set({ ...draft, bankAccount: account.value });
    } catch (failure) {
      if (!this.destroyed && draftVersion === this.draftVersion && request === this.accountRequestVersion && this.view().order.id === orderId) this.accountError.set(messageOf(failure, 'De bedrijfsrekening kon niet worden geladen.'));
    } finally {
      if (!this.destroyed && draftVersion === this.draftVersion && request === this.accountRequestVersion) this.accountLoading.set(false);
    }
  }
  selectAccount(value: string): void {
    if (this.busy() || !this.accountChoices().some(account => account.value === value)) return;
    this.accountTouched = true; this.patch({ bankAccount: value });
  }
  add(amount?: number): void {
    if (!this.canRecord() || this.dirty() || this.busy()) return;
    const timeZone = 'Europe/Brussels';
    this.error.set('');
    this.beginDraft({ amount: amount ?? this.summary()?.remainingEur ?? 0, ...receiptLocalParts(Date.now(), timeZone), timeZone, reference: '', bankAccount: '', direction: 'RECEIPT' });
  }
  refund(): void {
    if (!this.canRefund() || this.dirty() || this.busy()) return;
    const timeZone = 'Europe/Brussels';
    this.error.set('');
    this.beginDraft({ amount: this.summary()?.refundableEur ?? 0, ...receiptLocalParts(Date.now(), timeZone), timeZone, reference: '', bankAccount: '', direction: 'REFUND' });
  }
  edit(payment: SalesPayment): void {
    if (this.dirty() || this.busy() || isOffsetPayment(payment)) return;
    this.error.set('');
    this.beginDraft({ id: payment.id, amount: Math.abs(payment.amountEur), direction: payment.amountEur < 0 ? 'REFUND' : 'RECEIPT', bankAccount: payment.bankAccount ?? '', ...receiptLocalParts(payment.receivedAt, payment.timeZone), timeZone: payment.timeZone, reference: payment.reference ?? '' });
  }
  patch(change: Partial<ReceiptDraft>): void { this.draft.update((draft) => draft ? { ...draft, ...change } : null); this.error.set(''); }
  close(): void { if (!this.busy()) this.clearDraft(); }
  stamp(instant: string, timeZone: string): string {
    try { return new Intl.DateTimeFormat('nl-BE', { timeZone, dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(instant)); }
    catch { return instant; }
  }
  async issue(): Promise<void> {
    if (this.busy() || this.dirty()) return;
    const creditNote = this.credit();
    if (!creditNote && salesAllProductsUnavailable(this.view())) { this.ui.toast('Herstel minstens één product voordat je deze factuur uitgeeft.', 'err'); return; }
    const orderId = this.view().order.id;
    this.busy.set(true);
    try {
      /* An invoice under the minimum order asks "Toch uitgeven?" first. */
      const fresh = await leaveInvoice(this.ui, 'issue',
        (belowMinimumAccepted) => this.sales.issueInvoice(orderId, belowMinimumAccepted));
      if (!fresh || this.destroyed || this.view().order.id !== orderId) return;
      this.changed.emit(fresh);
      const timeZone = 'Europe/Brussels';
      if (!creditNote && (fresh.paymentSummary?.invoiceTotalEur ?? 0) > 0) this.beginDraft({ amount: fresh.paymentSummary?.remainingEur ?? 0, ...receiptLocalParts(Date.now(), timeZone), timeZone, reference: '', bankAccount: '', direction: 'RECEIPT' });
      this.ui.toast(creditNote ? 'Creditnota uitgereikt' : 'Factuur uitgereikt zonder e-mail');
    } catch (failure: unknown) { this.ui.toast(messageOf(failure, creditNote ? 'Creditnota uitreiken mislukt' : 'Factuur uitreiken mislukt'), 'err'); }
    finally { this.busy.set(false); }
  }
  chooseBank(row: BankStatementLine | null): void {
    if (this.busy()) return;
    this.selectedBank.set(row); this.bankNewConfirmed.set(false); this.error.set('');
    this.bankPaymentId.set(this.draft()?.id ?? this.existingBankPayments()[0]?.id ?? null);
  }
  async saveBankTransaction(row: BankStatementLine, draft: ReceiptDraft): Promise<void> {
    if (!draft.id && this.existingBankPayments().length && this.bankPaymentId() === null && !this.bankNewConfirmed()) return;
    const existingId = draft.id ?? this.bankPaymentId();
    const existing = (this.summary()?.payments ?? []).find(payment => payment.id === existingId);
    if (existingId && (!existing || !bankAmountsMatch(row.amountEur, existing.amountEur))) { this.error.set('De banktransactie mag maximaal € 0,02 afwijken van de bestaande betaling.'); return; }
    const orderId = this.view().order.id;
    this.busy.set(true);
    let linked = false;
    try {
      await this.banking.allocate(row.id, orderId, draft.id ?? this.bankPaymentId());
      linked = true; this.clearDraft();
      const updated = await this.sales.order(orderId);
      if (!this.destroyed && this.view().order.id === orderId) this.changed.emit(updated);
      this.ui.toast('Banktransactie gekoppeld', 'ok');
    } catch (failure) {
      if (linked) this.ui.toast('Banktransactie gekoppeld. Vernieuw de factuur om de betaling te zien.', 'err');
      else this.error.set(messageOf(failure, 'Banktransactie koppelen mislukt. Er is geen extra ontvangst geregistreerd.'));
    } finally { this.busy.set(false); }
  }
  async save(): Promise<void> {
    const draft = this.draft();
    if (!draft || this.busy() || this.dirty() || this.draftOrderId !== this.view().order.id) return;
    const bank = this.selectedBank();
    if (bank) { await this.saveBankTransaction(bank, draft); return; }
    let body;
    try { body = { ...receiptRequest(draft), bankAccount: receiptAccountValue(draft.bankAccount, this.configuredAccount(), this.originalAccount()) }; } catch (failure: unknown) {
      this.error.set((failure as Error).message);
      if (!(draft.amount > 0)) document.getElementById('receipt-amount')?.focus();
      return;
    }
    this.busy.set(true);
    try {
      const updated = draft.id ? await this.sales.updatePayment(this.view().order.id, draft.id, body) : await this.sales.addPayment(this.view().order.id, body);
      this.changed.emit(updated); this.clearDraft(); this.ui.toast('Bankbeweging bewaard en gekoppeld', 'ok');
    } catch (failure: unknown) { this.error.set(messageOf(failure, 'Ontvangst bewaren mislukt')); }
    finally { this.busy.set(false); }
  }
  remove(id: number): void {
    if (this.busy()) return;
    this.ui.confirm({ title: 'Bankbeweging intrekken', message: 'De boeking wordt ingetrokken. De financiële historie blijft bewaard. Gekoppelde bankafschriften moet je eerst bij Bank losmaken.', confirmLabel: 'Verwijderen', danger: true }, async () => {
      this.busy.set(true);
      try { await this.sales.deletePayment(this.view().order.id, id); this.changed.emit(await this.sales.order(this.view().order.id)); this.draft.set(null); this.ui.toast('Ontvangst verwijderd'); }
      catch (failure: unknown) { this.error.set(messageOf(failure, 'Ontvangst verwijderen mislukt')); }
      finally { this.busy.set(false); }
    });
  }
  /** A verrekening is withdrawn on both documents at once; the history keeps the rows. */
  withdraw(payment: SalesPayment): void {
    if (this.busy() || this.dirty() || !isOffsetPayment(payment)) return;
    this.ui.confirm({ title: 'Verrekening intrekken', message: 'De verrekening wordt op beide documenten ingetrokken. De historiek blijft bewaard.', confirmLabel: 'Intrekken', danger: true }, async () => {
      this.busy.set(true);
      try { await this.sales.deletePayment(this.view().order.id, payment.id); this.changed.emit(await this.sales.order(this.view().order.id)); this.ui.toast('Verrekening ingetrokken'); }
      catch (failure: unknown) { this.ui.toast(messageOf(failure, 'Verrekening intrekken mislukt'), 'err'); }
      finally { this.busy.set(false); }
    });
  }
  ngOnDestroy(): void { this.destroyed = true; this.clearDraft(); }
}
