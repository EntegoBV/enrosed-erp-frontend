import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthImage } from '../../core/api/auth-image';
import { messageOf } from '../../core/api/errors';
import type { CreditNoteProposal, CreditReason, Customer, PartnerCreditProposal, SalesOrderView } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { EurPipe, NumPipe, centUp, hasSubCents } from '../../shared/pipes';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { parseCount } from '../products/stock-booking';
import { CREDIT_REASON_CHOICES, creditDraftTotals, creditFreightLeft, creditReasonLabel, creditRequestFrom, euro, partnerCreditPrefill } from './sales-credit-note';
import { salesNumber } from '../../shared/sales-number';

interface SheetLine {
  productId: number;
  productName: string;
  sku: string | null;
  photoUrl: string | null;
  unitLabel: string;
  invoicedQuantity: number;
  alreadyCreditedQuantity: number;
  suggestedQuantity: number;
  netUnitPriceEur: number;
  /** invoiced − already credited on other live credit notes. */
  max: number;
  quantity: number;
  /** What stands under Crediteren is no whole count ('12,5'): it counts as nothing and the button waits. */
  unread: boolean;
  unitPriceEur: number;
  amountEur: number;
}

/** amountText is the prefilled two-decimal text ('991.10'); it is dropped the moment the owner types, so the field never fights the keyboard. */
interface AmountRow { description: string; amountEur: number | null; amountText?: string }

const round2 = (value: number): number => Math.round(value * 100) / 100;
const round4 = (value: number): number => Math.round(value * 10000) / 10000;

/**
 * 'Creditnota maken': from an issued invoice (its lines prefilled with the
 * container's receipt shortage) or from a received partner container (one
 * amount on the over-financed advance). The server prices and numbers the
 * document; this sheet only previews the cents. Selector, inputs and outputs
 * are the lead's seam: purchase-desk and purchase-view mount it in partner
 * mode, sales-desk and sales-view in invoice mode.
 */
@Component({
  selector: 'app-sales-credit-note-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Sheet, AuthImage, EurPipe, NumPipe, Skeleton],
  template: `
    <app-sheet title="Creditnota maken" [wide]="desktop.active()" [variant]="desktop.active() ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="cn-sheet" [class.cn-sheet--ios]="!desktop.active()">
        @if (loading()) {
          <app-skeleton kind="lines" />
        } @else {
          @if (proposal(); as p) {
          <header class="cn-head">
            <h3>{{ advanceMode() ? 'Creditnota op voorschot ' + p.invoiceNumber : 'Creditnota op ' + p.invoiceNumber }}</h3>
            @if (customerName()) { <p class="cn-head__who">{{ customerName() }}</p> }
            @if (!advanceMode()) { <p class="cn-head__cap">Gefactureerd {{ p.invoiceTotalInclVatEur | eur }} incl. btw · nog te crediteren {{ p.maxCreditInclVatEur | eur }} incl. btw</p> }
          </header>
          }

          <!-- The partner block stays on screen when one advance's proposal fails to load: another advance can be picked, or the same one retried. -->
          @if (partnerProposal(); as pp) {
            <section class="cn-block cn-block--partner" aria-label="Voorstel voor de voorschotfactuur">
              @let fill = prefill();
              @if (fill.state === 'ok') {
                <p class="cn-proposal"><b>Voorstel: {{ fill.amountEur | eur }} excl. btw terug aan {{ customerName() || 'de partner' }}</b>@if (proposalVatPct() > 0) { <span>{{ proposalInclEur() | eur }} incl. btw ({{ proposalVatPct() | num }} %)</span> }</p>
              } @else if (fill.state === 'pending') {
                <p class="cn-proposal cn-proposal--pending" role="status"><b>Er staat al een conceptcreditnota {{ pendingLabel() }} van {{ (pp.pendingCreditEur ?? 0) | eur }} excl. btw; maak geen tweede.</b>
                  @for (note of pendingNotes(); track note.id) { <button class="linklike cn-proposal__link" type="button" (click)="openPending(note.id)">{{ note.number }} openen ›</button> }</p>
              } @else if (fill.state === 'none' && fill.wantedEur > 0) {
                <p class="cn-hint cn-hint--warn">Op deze voorschotfactuur is geen ruimte meer voor het voorstel van {{ fill.wantedEur | eur }} excl. btw; kies een andere voorschotfactuur.</p>
              } @else if (fill.state === 'none') {
                <p class="cn-hint">Geen voorstel: het gefinancierde deel past bij wat ontvangen werd. Vul zelf een bedrag in als er toch iets terug moet.</p>
              }
              <p class="cn-partner__explain">Gefinancierd {{ pp.issuedAdvanceEur - pp.creditedAdvanceEur | eur }} excl. btw · afgesproken deel na ontvangst {{ pp.agreedShareEur | eur }} ({{ pp.financingPct | num }} % van {{ pp.actualBasisEur | eur }}) · verschil {{ pp.overFinancingEur | eur }}@if (pp.missingPieces > 0) { · {{ pp.missingPieces | num }} {{ pp.missingPieces === 1 ? 'stuk' : 'stuks' }} minder ontvangen }@if (pp.damagedPieces > 0) { · {{ pp.damagedPieces | num }} beschadigd (blijven in de basis) }</p>
              @if (fill.restEur > 0) { <p class="cn-hint cn-hint--warn">Nog {{ fill.restEur | eur }} excl. btw past niet op deze voorschotfactuur@if (pp.advances.length > 1) {; maak daarvoor een tweede creditnota op een andere voorschotfactuur}.</p> }
              @if (pp.advances.length > 1) {
                <label class="field"><span>Op voorschotfactuur</span>
                  <select class="select" [ngModel]="advanceId()" (ngModelChange)="pickAdvance(+$event)" [disabled]="busy()">
                    @for (advance of pp.advances; track advance.invoiceId) {
                      <option [ngValue]="advance.invoiceId">{{ advance.number }} · nog {{ advance.maxCreditInclVatEur | eur }} incl. btw te crediteren@if (advance.openEur != null) { · {{ advance.openEur > 0 ? 'open ' + euro(advance.openEur) : 'betaald' }} }</option>
                    }
                  </select>
                </label>
              }
              @if (pp.settlementExists) { <p class="cn-hint cn-hint--warn">De afrekening verrekent het voorschot al; het voorstel is daarom nul. Maak een creditnota op de afrekening vanuit die factuur.</p> }
              @else if (!pp.received) { <p class="cn-hint cn-hint--warn">Tekorten worden pas na ontvangst berekend; vul het bedrag zelf in.</p> }
              @if (proposal(); as p) { <p class="cn-hint cn-small">Voorschotfactuur {{ p.invoiceNumber }}: gefactureerd {{ p.invoiceTotalInclVatEur | eur }} incl. btw · hoogstens {{ p.maxCreditInclVatEur | eur }} incl. btw te crediteren op deze voorschotfactuur</p> }
              <p class="cn-hint cn-small">Werkelijke externe kost volgens nacalculatie {{ pp.forecastExternalEur | eur }} · alleen ter informatie</p>
              @if (loadError()) {
                <div class="cn-error cn-error--retry" role="alert"><span>{{ loadError() }}</span>@if (retryAdvanceId() !== null) { <button class="btn btn--sm" type="button" [disabled]="busy()" (click)="retryAdvance()">Opnieuw proberen</button> }</div>
              }
            </section>
          } @else if (loadError()) {
            <p class="cn-error" role="alert">{{ loadError() }}</p>
          }

          @if (proposal(); as p) {
          <section class="cn-block" aria-label="Reden">
            <h4>Reden</h4>
            @if (advanceMode()) {
              <p class="cn-reason-fixed">{{ reasonLabel('PARTNER_SHORTFALL') }}</p>
            } @else {
              <div class="cn-chips" role="radiogroup" aria-label="Reden van de creditnota" (keydown)="chipKey($event)">
                @for (choice of reasons; track choice) {
                  <button class="cn-chip" type="button" role="radio" [attr.aria-checked]="reason() === choice" [tabindex]="reason() === choice ? 0 : -1" [class.cn-chip--on]="reason() === choice" (click)="reason.set(choice)">{{ reasonLabel(choice) }}</button>
                }
              </div>
              @if (settlementMode()) { <p class="cn-hint">Aantallen op de afrekening blijven afgerekend; deze creditnota corrigeert alleen het bedrag.</p> }
            }
          </section>

          @if (!advanceMode() && lines().length) {
            <section class="cn-block" aria-label="Regels van de factuur">
              <h4>Regels van de factuur</h4>
              <div class="cn-lines" role="table" aria-label="Factuurregels">
                <div class="cn-lines__head" role="row"><span role="columnheader">Product</span><span role="columnheader">Gefactureerd</span><span role="columnheader">Crediteren</span><span role="columnheader">Prijs/st</span><span role="columnheader">Bedrag</span></div>
                @for (line of lines(); track line.productId) {
                  <div class="cn-line" role="row" [class.cn-line--on]="line.quantity > 0" [class.cn-line--full]="line.max <= 0">
                    <div class="cn-line__product" role="cell">
                      @if (line.photoUrl) { <img class="cn-line__photo" [appAuthSrc]="line.photoUrl" alt="" /> } @else { <span class="cn-line__photo cn-line__photo--empty" aria-hidden="true">◈</span> }
                      <span class="cn-line__copy"><strong>{{ line.productName }}</strong>@if (line.sku) { <small>{{ line.sku }}</small> }
                        @if (line.suggestedQuantity > 0 && p.container) { <em class="cn-tag cn-tag--warn">{{ line.suggestedQuantity | num }} te weinig ontvangen ({{ containerLabel() }})</em> }
                        @if (line.alreadyCreditedQuantity > 0) { <em class="cn-tag">{{ line.alreadyCreditedQuantity | num }} al gecrediteerd{{ line.suggestedQuantity > 0 && line.alreadyCreditedQuantity >= line.suggestedQuantity ? ' voor dit tekort' : '' }}{{ creditedBy() ? ' (' + creditedBy() + ')' : '' }}</em> }
                      </span>
                    </div>
                    <div class="cn-line__invoiced" role="cell"><small>gefactureerd</small><b>{{ line.invoicedQuantity | num }} {{ line.unitLabel }} · {{ line.netUnitPriceEur | eur }}</b></div>
                    <div class="cn-line__qty" role="cell">
                      <div class="cn-stepper">
                        <button type="button" class="cn-stepper__btn" [disabled]="busy() || line.quantity <= 0" [attr.aria-label]="line.productName + ' één minder'"
                                (click)="step(line.productId, -1)" (pointerdown)="holdStart(line.productId, -1)" (pointerup)="holdStop()" (pointerleave)="holdStop()" (pointercancel)="holdStop()">−</button>
                        <input class="input cn-stepper__input" type="text" inputmode="numeric" autocomplete="off" [attr.aria-label]="'Crediteren ' + line.productName" [attr.aria-invalid]="line.unread || null"
                               [disabled]="busy() || line.max <= 0" [ngModel]="quantityText()[line.productId] ?? line.quantity" (ngModelChange)="setQuantity(line.productId, $event)"
                               (focus)="quantityFocus.set(line.productId)" (blur)="quantityBlur(line.productId)" />
                        <button type="button" class="cn-stepper__btn" [disabled]="busy() || line.quantity >= line.max" [attr.aria-label]="line.productName + ' één meer'"
                                (click)="step(line.productId, 1)" (pointerdown)="holdStart(line.productId, 1)" (pointerup)="holdStop()" (pointerleave)="holdStop()" (pointercancel)="holdStop()">+</button>
                      </div>
                      <button type="button" class="cn-all" [disabled]="busy() || line.max <= 0 || line.quantity >= line.max" (click)="setQuantity(line.productId, line.max)">{{ line.max <= 0 ? 'volledig gecrediteerd' : 'alles' }}</button>
                      @if (line.unread && quantityFocus() !== line.productId) { <em class="cn-line__error" style="grid-area:2/1" role="alert">Vul een geheel aantal in.</em> }
                    </div>
                    <div class="cn-line__price" role="cell">
                      <small>prijs/st</small>
                      @if (priceEditable()) {
                        <input class="input cn-price" type="number" inputmode="decimal" min="0" step="any" [attr.aria-label]="'Creditprijs per stuk ' + line.productName"
                               [disabled]="busy()" [ngModel]="shownPrice(line.productId, line.unitPriceEur)" (focus)="focusPrice(line.productId, line.unitPriceEur, $event)"
                               (ngModelChange)="setPrice(line.productId, $event)" (blur)="priceBlur(line.productId, $event)" />
                        @if (priceOver()[line.productId] !== undefined) { <em class="cn-line__error" role="alert">Hoogstens {{ line.netUnitPriceEur | eur }} per stuk, de gefactureerde prijs · gerekend met {{ line.unitPriceEur | eur }}</em> }
                      } @else { <b>{{ line.unitPriceEur | eur }}</b> }
                    </div>
                    <div class="cn-line__amount" role="cell"><small>bedrag</small><b>{{ line.amountEur | eur }}</b></div>
                  </div>
                }
              </div>
            </section>
          }

          @if (!advanceMode() && p.freightEur > 0) {
            <section class="cn-block" aria-label="Transportkosten">
              <h4>Transportkosten</h4>
              <div class="cn-freight" [class.cn-freight--on]="creditFreight()">
                <label class="cn-toggle" [class.cn-toggle--off]="freightLeft() <= 0">
                  <input type="checkbox" [disabled]="busy() || freightLeft() <= 0" [checked]="creditFreight()" (change)="toggleFreight($any($event.target).checked)" />
                  <span><b>Transportkosten crediteren</b>
                    <small>{{ p.freightEur | eur }} op de factuur@if (freightLeft() <= 0) { · al volledig gecrediteerd } @else if (freightLeft() < p.freightEur) { · nog {{ freightLeft() | eur }} te crediteren }</small></span>
                </label>
                @if (creditFreight()) {
                  <div class="cn-freight__amount">
                    <label for="cn-freight-amount">Terug te geven, excl. btw</label>
                    <div class="input-affix">
                      <input class="input num" id="cn-freight-amount" type="number" inputmode="decimal" min="0.01" [max]="freightLeft()" step="0.01" placeholder="0,00"
                             [disabled]="busy()" [attr.aria-invalid]="freightOver() || null" [attr.aria-describedby]="freightOver() ? 'cn-freight-over' : null"
                             [ngModel]="freightText() ?? freightTyped()" (ngModelChange)="setFreight($event)" (blur)="freightBlur()" />
                      <span class="input-affix__suffix">€</span>
                    </div>
                    <button type="button" class="cn-all" [disabled]="busy() || freightCounted() >= freightLeft()" (click)="fillFreight()">alles</button>
                    @if (freightOver()) { <em class="cn-line__error" id="cn-freight-over" role="alert">Hoogstens {{ freightLeft() | eur }} excl. btw; daar is nu mee gerekend</em> }
                  </div>
                }
              </div>
            </section>
          }

          <section class="cn-block" aria-label="Bedragen zonder product">
            <h4>{{ advanceMode() ? 'Bedrag excl. btw' : 'Bedrag zonder product' }}@if (advanceMode() && prefilledUntouched()) { <span class="cn-opt">voorstel</span> }</h4>
            @for (amount of amounts(); track $index; let i = $index) {
              <div class="cn-amount">
                <input class="input cn-amount__what" type="text" maxlength="120" placeholder="Omschrijving" [attr.aria-label]="'Omschrijving bedrag ' + (i + 1)"
                       [disabled]="busy()" [ngModel]="amount.description" (ngModelChange)="setAmount(i, { description: $event })" />
                <div class="input-affix cn-amount__eur">
                  <input class="input num" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0,00" [attr.aria-label]="'Bedrag ' + (i + 1) + ' excl. btw'"
                         [disabled]="busy()" [ngModel]="amount.amountText ?? amount.amountEur" (ngModelChange)="setAmount(i, { amountEur: $event === '' || $event === null ? null : +$event, amountText: undefined })" />
                  <span class="input-affix__suffix">€</span>
                </div>
                @if (!advanceMode()) { <button type="button" class="cn-remove" [disabled]="busy()" [attr.aria-label]="'Bedrag ' + (i + 1) + ' verwijderen'" (click)="removeAmount(i)">×</button> }
              </div>
            }
            @if (!advanceMode()) { <button type="button" class="cn-add" [disabled]="busy()" (click)="addAmount()"><span aria-hidden="true">＋</span> Bedrag zonder product</button> }
            @if (amounts().length) { <p class="cn-hint">Bedragen excl. btw; de btw volgt de factuur.</p> }
          </section>

          <section class="cn-block" aria-label="Notitie voor de klant">
            <h4>Notitie voor de klant <span class="cn-opt">optioneel</span></h4>
            <textarea class="textarea" rows="2" maxlength="1000" placeholder="Staat onder de reden op de creditnota." aria-label="Notitie voor de klant"
                      [disabled]="busy()" [ngModel]="note()" (ngModelChange)="note.set($event)"></textarea>
          </section>
          }
        }
      </div>
      <div foot style="display:contents">
        <!-- The server's refusal and the local checks land in the sticky foot, next to the button that was pressed. -->
        @if (submitError()) { <p class="cn-error cn-foot__error" role="alert">{{ submitError() }}</p> }
        <div class="cn-foot__preview">
          @if (proposal(); as p) {
            <b>Creditnota {{ totals().exclEur | eur }} excl. btw</b>
            <small>{{ totals().inclEur | eur }} incl. btw{{ p.vatExempt || !(p.vatRatePct > 0) ? ' · btw vrijgesteld' : ' (' + (p.vatRatePct | num) + ' %)' }}</small>
            @if (totals().count === 0) { <small class="cn-foot__need" id="cn-need-one">Kies minstens één regel of bedrag.</small> }
          }
        </div>
        <button class="btn" type="button" [disabled]="busy()" (click)="closed.emit()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="!canSubmit()" [attr.aria-describedby]="proposal() && totals().count === 0 ? 'cn-need-one' : null" (click)="create()">{{ busy() ? 'Bezig…' : 'Conceptcreditnota maken' }}</button>
      </div>
    </app-sheet>
  `,
})
export class SalesCreditNoteSheet {
  readonly invoiceId = input<number | null>(null);
  readonly purchaseOrderId = input<number | null>(null);
  readonly closed = output<void>();
  readonly created = output<SalesOrderView>();

  readonly desktop = inject(DesktopViewport);
  private readonly sales = inject(SalesApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);

  readonly reasons = CREDIT_REASON_CHOICES;
  readonly reasonLabel = creditReasonLabel;
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly submitError = signal('');
  readonly busy = signal(false);
  readonly proposal = signal<CreditNoteProposal | null>(null);
  readonly partnerProposal = signal<PartnerCreditProposal | null>(null);
  /** The invoice the credit note is created on: the invoice itself, or the chosen advance. */
  readonly advanceId = signal<number | null>(null);
  readonly customers = signal<Customer[]>([]);
  /** The invoice's other live credit notes, so the muted tag can name them. */
  readonly existingNotes = signal<string[]>([]);
  readonly reason = signal<CreditReason>('OTHER');
  readonly quantities = signal<Record<number, number>>({});
  /** The counts as typed, by product, until the field is left; one that cannot be read stays. */
  readonly quantityText = signal<Record<number, string | undefined>>({});
  readonly quantityFocus = signal<number | null>(null);
  readonly prices = signal<Record<number, number>>({});
  /** Prices typed above the invoiced price, by product: the draft keeps the cap, the field says so until it is left. */
  readonly priceOver = signal<Record<number, number>>({});
  /** The advance whose proposal failed to load, so 'Opnieuw proberen' knows what to fetch. */
  readonly retryAdvanceId = signal<number | null>(null);
  /** Freight and handling are (partly) given back: the typed amount, never more than what is left of them. */
  readonly creditFreight = signal(false);
  readonly freightTyped = signal<number | null>(null);
  /** The prefilled two-decimal text, as in AmountRow: dropped the moment the owner types. */
  readonly freightText = signal<string | undefined>(undefined);
  readonly amounts = signal<AmountRow[]>([]);
  readonly note = signal('');
  private version = 0;
  private hold: { timer: ReturnType<typeof setTimeout> | null; interval: ReturnType<typeof setInterval> | null; fired: boolean } = { timer: null, interval: null, fired: false };

  /** A credit on an advance carries one amount, no products; the reason is fixed. */
  readonly advanceMode = computed(() => this.proposal()?.purpose === 'PARTNER_ADVANCE');
  readonly settlementMode = computed(() => this.proposal()?.purpose === 'PARTNER_SETTLEMENT');
  readonly customerName = computed(() => this.customers().find((customer) => customer.id === this.proposal()?.customerId)?.company ?? '');
  /** Concept advance credit notes already made for this shortage: id and number, for the link. */
  readonly pendingNotes = signal<{ id: number; number: string }[]>([]);
  /** Our own container name (alias, else number) from the proposal; never an invented 'PO-<id>'. */
  readonly containerLabel = computed(() => {
    const container = this.proposal()?.container;
    return container?.containerName?.trim() || this.partnerProposal()?.containerName?.trim() || container?.number?.trim() || '';
  });
  readonly priceEditable = computed(() => this.reason() === 'PRICE_CORRECTION');
  readonly lines = computed<SheetLine[]>(() => (this.proposal()?.lines ?? []).map((line) => {
    const max = Math.max(0, line.invoicedQuantity - line.alreadyCreditedQuantity);
    const quantity = Math.min(max, Math.max(0, this.quantities()[line.productId] ?? 0));
    const typed = this.quantityText()[line.productId]?.trim();
    const unitPriceEur = this.priceEditable() ? (this.prices()[line.productId] ?? line.netUnitPriceEur) : line.netUnitPriceEur;
    return { ...line, max, quantity, unread: !!typed && parseCount(typed) === null, unitPriceEur, amountEur: round2(quantity * unitPriceEur) };
  }));
  readonly freightLeft = computed(() => creditFreightLeft(this.proposal()));
  readonly freightOver = computed(() => this.creditFreight() && (this.freightTyped() ?? 0) > this.freightLeft() + 0.004);
  readonly freightCounted = computed(() => (this.creditFreight() ? round2(Math.min(this.freightLeft(), Math.max(0, this.freightTyped() ?? 0))) : 0));
  readonly totals = computed(() => {
    const p = this.proposal();
    const freight = this.freightCounted();
    return creditDraftTotals(this.advanceMode() ? [] : this.lines(), this.amounts().map((row) => ({ amountEur: row.amountEur ?? 0 })), freight, p?.vatRatePct ?? 0, p?.vatExempt ?? true);
  });
  readonly canSubmit = computed(() => !!this.proposal() && !this.busy() && !this.loading() && this.totals().count > 0 && !this.lines().some((line) => line.unread));
  /** The VAT of the chosen advance: its credit note follows it. */
  readonly proposalVatPct = computed(() => { const p = this.proposal(); return !p || p.vatExempt || !(p.vatRatePct > 0) ? 0 : p.vatRatePct; });
  /** The partner's share after receipt on the chosen advance: what the amount field starts with. */
  readonly prefill = computed(() => partnerCreditPrefill(this.partnerProposal(), this.advanceId(), this.containerLabel(), this.proposalVatPct()));
  readonly proposalInclEur = computed(() => {
    const fill = this.prefill(), partner = this.partnerProposal();
    if (fill.amountEur == null) return 0;
    if (partner?.suggestedCreditInclVatEur != null && this.advanceId() === partner.suggestedAdvanceInvoiceId && fill.amountEur === partner.suggestedCreditEur) return partner.suggestedCreditInclVatEur;
    return round2(fill.amountEur + round2(fill.amountEur * this.proposalVatPct() / 100));
  });
  readonly pendingLabel = computed(() => (this.partnerProposal()?.pendingCreditNumbers ?? []).join(', ') || '');
  /** The amount field still holds the proposal as it was prefilled. */
  readonly prefilledUntouched = computed(() => {
    const amount = this.prefill().amountEur, rows = this.amounts();
    return amount != null && rows.length === 1 && rows[0].amountEur === amount;
  });
  /** 'CN-2026-0001' when other credit notes already took pieces, for the muted tag. */
  readonly creditedBy = computed(() => {
    const names = this.existingNotes();
    if (names.length) return names.join(', ');
    const p = this.proposal();
    return p && p.alreadyCreditedInclVatEur > 0 ? 'eerdere creditnota' : '';
  });

  constructor() {
    effect(() => {
      const invoiceId = this.invoiceId();
      const purchaseOrderId = this.purchaseOrderId();
      untracked(() => { void this.load(invoiceId, purchaseOrderId); });
    });
  }

  private async load(invoiceId: number | null, purchaseOrderId: number | null): Promise<void> {
    const version = ++this.version;
    this.loading.set(true); this.loadError.set(''); this.submitError.set('');
    try {
      const customers = this.sales.customers().catch(() => [] as Customer[]);
      if (purchaseOrderId != null) {
        const partner = await this.sourcing.partnerCreditProposal(purchaseOrderId);
        if (version !== this.version) return;
        this.partnerProposal.set(partner);
        const advance = partner.suggestedAdvanceInvoiceId ?? partner.advances[0]?.invoiceId ?? null;
        if (advance == null) { this.loadError.set('Er is nog geen uitgereikte voorschotfactuur op deze container om te crediteren.'); return; }
        this.retryAdvanceId.set(advance);
        await this.loadProposal(advance, version);
      } else if (invoiceId != null) {
        await this.loadProposal(invoiceId, version);
      } else {
        this.loadError.set('Geen factuur gekozen.');
      }
      const list = await customers;
      if (version === this.version) this.customers.set(list);
    } catch (failure: unknown) {
      if (version === this.version) this.loadError.set(messageOf(failure, 'Het creditvoorstel kon niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  private async loadProposal(id: number, version: number): Promise<void> {
    const proposal = await this.sales.creditNoteProposal(id);
    if (version !== this.version) return;
    this.proposal.set(proposal);
    this.advanceId.set(id);
    this.retryAdvanceId.set(null);
    this.existingNotes.set([]);
    void this.sales.order(id).then((invoice) => { if (version === this.version) this.existingNotes.set((invoice.creditNotes ?? []).map((note) => salesNumber({ number: note.number, docType: 'CREDITNOTA' }))); }).catch(() => undefined);
    if (proposal.purpose === 'PARTNER_ADVANCE' && !this.partnerProposal() && proposal.partnerShortfall) this.partnerProposal.set(proposal.partnerShortfall);
    this.loadPendingNotes(version);
    this.fillDraft(proposal);
  }

  /** The concept credit notes behind 'maak geen tweede', found among the container's documents. */
  private loadPendingNotes(version: number): void {
    const partner = this.partnerProposal();
    const numbers = partner?.pendingCreditNumbers ?? [];
    this.pendingNotes.set([]);
    if (!partner || !numbers.length) return;
    void this.sourcing.partnerFinancing(partner.purchaseOrderId).then((financing) => {
      if (version !== this.version) return;
      this.pendingNotes.set(financing.documents
        .filter((doc) => doc.docType === 'CREDITNOTA' && doc.status === 'CONCEPT' && numbers.includes(salesNumber(doc)))
        .map((doc) => ({ id: doc.id, number: salesNumber(doc) })));
    }).catch(() => undefined);
  }

  openPending(id: number): void {
    this.closed.emit();
    void this.router.navigate(['/sales', id]);
  }

  /**
   * The proposal's suggestions become the draft: reason, shortage quantities,
   * the partner amount. The suggested quantity is the receipt shortage as
   * such; what earlier credit notes already took for it is left out, so a
   * second sheet on the same invoice never proposes the same shortage twice.
   */
  private fillDraft(proposal: CreditNoteProposal): void {
    const advance = proposal.purpose === 'PARTNER_ADVANCE';
    this.reason.set(advance ? 'PARTNER_SHORTFALL' : proposal.suggestedReason);
    this.quantities.set(Object.fromEntries(proposal.lines.map((line) => [line.productId, Math.max(0, line.suggestedQuantity - line.alreadyCreditedQuantity)])));
    this.quantityText.set({});
    this.prices.set(Object.fromEntries(proposal.lines.map((line) => [line.productId, line.netUnitPriceEur])));
    this.priceOver.set({});
    this.toggleFreight(false);
    this.note.set('');
    if (advance) {
      // The partner's share on this advance, never more than it can take; a pending concept is not proposed twice.
      const fill = this.prefill();
      this.amounts.set([{ description: fill.description, amountEur: fill.amountEur, amountText: fill.amountEur != null ? fill.amountEur.toFixed(2) : undefined }]);
    } else {
      this.amounts.set([]);
    }
  }

  pickAdvance(id: number): void {
    if (!Number.isInteger(id) || id === this.advanceId() || this.busy()) return;
    const version = ++this.version;
    this.loading.set(true); this.loadError.set(''); this.retryAdvanceId.set(id);
    this.loadProposal(id, version)
      .catch((failure: unknown) => { if (version === this.version) this.loadError.set(messageOf(failure, 'Het creditvoorstel kon niet worden geladen.')); })
      .finally(() => { if (version === this.version) this.loading.set(false); });
  }

  retryAdvance(): void {
    const id = this.retryAdvanceId();
    if (id !== null) this.pickAdvance(id);
  }

  /** Arrow keys walk the reason chips like a radio group. */
  chipKey(event: KeyboardEvent): void {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = this.reasons[(this.reasons.indexOf(this.reason()) + delta + this.reasons.length) % this.reasons.length];
    this.reason.set(next);
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.cn-chip')[this.reasons.indexOf(next)]?.focus();
  }

  setQuantity(productId: number, raw: number | string | null): void {
    const line = this.lines().find((item) => item.productId === productId);
    if (!line) return;
    const wanted = parseCount(raw) ?? 0;
    const quantity = Math.min(line.max, wanted);
    this.quantities.update((map) => ({ ...map, [productId]: quantity }));
    /* A typed text stands as it is ('1.2' can become '1.200') up to the maximum; − + and 'alles' show the count itself. */
    this.quantityText.update((map) => ({ ...map, [productId]: typeof raw !== 'string' ? undefined : wanted > line.max ? String(quantity) : raw }));
    this.submitError.set('');
  }

  /** Leaving the field shows the count that counts; what cannot be read stays, with the reason under it. */
  quantityBlur(productId: number): void {
    /* A moment later: the reason moves − + and 'alles', and the press that left the field has to land first. */
    setTimeout(() => this.quantityFocus.update((id) => (id === productId ? null : id)), 250);
    if (this.lines().some((line) => line.productId === productId && line.unread)) return;
    this.quantityText.update((map) => ({ ...map, [productId]: undefined }));
  }

  step(productId: number, delta: number): void {
    if (this.hold.fired) { this.hold.fired = false; return; }
    const line = this.lines().find((item) => item.productId === productId);
    if (line) this.setQuantity(productId, line.quantity + delta);
  }

  /** Holding − or + repeats after a short delay, like a keyboard key. */
  holdStart(productId: number, delta: number): void {
    this.holdStop();
    this.hold.fired = false;
    this.hold.timer = setTimeout(() => {
      this.hold.interval = setInterval(() => {
        this.hold.fired = true;
        const line = this.lines().find((item) => item.productId === productId);
        if (!line || (delta > 0 && line.quantity >= line.max) || (delta < 0 && line.quantity <= 0)) { this.holdStop(); return; }
        this.setQuantity(productId, line.quantity + delta);
      }, 110);
    }, 420);
  }

  holdStop(): void {
    if (this.hold.timer !== null) { clearTimeout(this.hold.timer); this.hold.timer = null; }
    if (this.hold.interval !== null) { clearInterval(this.hold.interval); this.hold.interval = null; }
  }

  /**
   * The price field shows two decimals (rounded up) and the exact price only while he edits it; nothing is written back unless he types.
   * Its text is fixed on focus and changes only when the price really has more than whole cents: rewriting '2.50' to '2.5'
   * would drop Chrome's select-all after Tab. While he types the field keeps his own text.
   */
  readonly priceFocus = signal<{ productId: number; text: string | number } | null>(null);
  focusPrice(productId: number, price: number, event: FocusEvent): void {
    const exact = hasSubCents(price);
    this.priceFocus.set({ productId, text: exact ? price : centUp(price).toFixed(2) });
    const field = event.target as HTMLInputElement | null;
    /* A number field has no selectionStart; it was selected when Tab brought him here, so select the new text again. */
    if (exact && field) setTimeout(() => { if (document.activeElement === field) field.select(); });
  }
  shownPrice(productId: number, price: number): string | number {
    const focus = this.priceFocus();
    return focus?.productId === productId ? focus.text : centUp(price).toFixed(2);
  }

  setPrice(productId: number, raw: number | string | null): void {
    const line = this.proposal()?.lines.find((item) => item.productId === productId);
    if (!line) return;
    const wanted = raw === null || raw === '' ? Number.NaN : Number(raw);
    /* The invoiced price as he reads it (two decimals, rounded up) means the exact invoiced price. */
    const meansInvoiced = Number.isFinite(wanted) && Math.abs(wanted - centUp(line.netUnitPriceEur)) < 1e-6;
    const over = Number.isFinite(wanted) && !meansInvoiced && wanted > line.netUnitPriceEur + 0.00005;
    const price = meansInvoiced ? line.netUnitPriceEur
      : Number.isFinite(wanted) && wanted > 0 ? round4(Math.min(line.netUnitPriceEur, wanted)) : line.netUnitPriceEur;
    this.prices.update((map) => ({ ...map, [productId]: price }));
    this.priceOver.update((map) => {
      if (over) return { ...map, [productId]: wanted };
      if (map[productId] === undefined) return map;
      const next = { ...map }; delete next[productId]; return next;
    });
    this.submitError.set('');
  }

  /** Leaving a capped field writes the price that counts back into it, so field and amount agree. */
  priceBlur(productId: number, event: FocusEvent): void {
    this.priceFocus.set(null);
    if (this.priceOver()[productId] === undefined) return;
    const line = this.lines().find((item) => item.productId === productId);
    const input = event.target as HTMLInputElement | null;
    if (line && input) input.value = centUp(line.unitPriceEur).toFixed(2);
    this.priceOver.update((map) => { const next = { ...map }; delete next[productId]; return next; });
  }

  /** Ticked, the field starts at everything that is left; type less to give back a part. */
  toggleFreight(on: boolean): void {
    this.creditFreight.set(on);
    if (on) this.fillFreight();
    else { this.freightTyped.set(null); this.freightText.set(undefined); }
    this.submitError.set('');
  }

  fillFreight(): void {
    const left = this.freightLeft();
    this.freightTyped.set(left);
    this.freightText.set(left.toFixed(2));
  }

  setFreight(raw: number | string | null): void {
    const wanted = raw === null || raw === '' ? Number.NaN : Number(raw);
    this.freightText.set(undefined);
    this.freightTyped.set(Number.isFinite(wanted) ? wanted : null);
    this.submitError.set('');
  }

  /** Leaving the field with too much in it writes the amount that counts back, so field and total agree. */
  freightBlur(): void {
    if (this.freightOver()) this.fillFreight();
  }

  addAmount(): void { this.amounts.update((rows) => [...rows, { description: '', amountEur: null }]); }
  removeAmount(index: number): void { this.amounts.update((rows) => rows.filter((_, i) => i !== index)); this.submitError.set(''); }
  setAmount(index: number, change: Partial<AmountRow>): void {
    this.amounts.update((rows) => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
    this.submitError.set('');
  }

  async create(): Promise<void> {
    const proposal = this.proposal();
    const targetId = this.advanceId();
    if (!proposal || targetId == null || !this.canSubmit()) return;
    const amounts = this.amounts().filter((row) => (row.amountEur ?? 0) > 0);
    if (amounts.some((row) => !row.description.trim())) {
      const nameless = this.amounts().findIndex((row) => (row.amountEur ?? 0) > 0 && !row.description.trim());
      this.refuse('Geef elk bedrag een omschrijving.', document.querySelectorAll<HTMLElement>('.cn-amount__what')[nameless]);
      return;
    }
    if (this.creditFreight() && this.freightCounted() <= 0) {
      this.refuse('Vul in hoeveel transportkosten je teruggeeft, of vink het uit.', document.getElementById('cn-freight-amount'));
      return;
    }
    const request = creditRequestFrom({
      reason: this.reason(),
      lines: this.advanceMode() ? [] : this.lines().map((line) => ({ productId: line.productId, quantity: line.quantity, unitPriceEur: line.unitPriceEur, netUnitPriceEur: line.netUnitPriceEur })),
      amounts: amounts.map((row) => ({ description: row.description, amountEur: row.amountEur ?? 0 })),
      freightEur: this.freightCounted(),
      note: this.note(),
    });
    this.busy.set(true); this.submitError.set('');
    try {
      const view = await this.sales.createCreditNote(targetId, request);
      this.ui.toast(`${salesNumber(view.order)} aangemaakt · concept`, 'ok');
      /* Both outputs fire while the sheet is still alive; the navigation may unmount the host. */
      this.created.emit(view);
      this.closed.emit();
      await this.router.navigate(['/sales', view.order.id]);
    } catch (failure: unknown) {
      this.submitError.set(messageOf(failure, 'Creditnota maken mislukt'));
    } finally {
      this.busy.set(false);
    }
  }

  private refuse(message: string, field: HTMLElement | null | undefined): void {
    this.submitError.set(message);
    field?.focus();
    /* The message makes the foot taller, and on a phone that covered the field. */
    setTimeout(() => field?.scrollIntoView({ block: 'nearest' }));
  }

  /** € 1.234,56 for messages. */
  euro(value: number): string { return euro(value); }
}
