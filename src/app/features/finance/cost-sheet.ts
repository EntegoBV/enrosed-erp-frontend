import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FinanceApi, type CostOdooSource } from '../../core/api/finance-api';
import { messageOf } from '../../core/api/errors';
import { CompanyCost, VatRegime } from '../../core/api/models';
import { AiFillNoteBanner, type AiFillNote } from '../../shared/ai-fill-note';
import type { BankStatementLine } from '../../core/api/banking-api';
import { BankTransactionPicker } from '../../shared/bank-transaction-picker';
import { bankAmountsMatch, bankTransactionDay } from '../../shared/bank-transaction-options';
import { DateField } from '../../shared/date-field';
import { formatBytes } from '../../shared/format-bytes';
import { Icon } from '../../shared/icon';
import { DateNlPipe, EurPipe } from '../../shared/pipes';
import { Segmented, SegmentOption } from '../../shared/segmented';
import { Sheet } from '../../shared/ui';
import { SALES_CHANNELS } from '../sales/sales-channels';
import { exclFromIncl, fitAmountToRegime } from './cost-amount';
import type { AmountKind } from './cost-amount';
import { categoryChoices } from './cost-categories';
import { FAIR_REGIME_QUESTION, isFairCategory } from './cost-countries';
import { paymentTotals } from './cost-payments';
import { CostRegimeFields, NO_VAT_REGIMES, countryProblem, depreciationYearsFor, partyRegimeOf, regimePrefill, regimeProblem } from './cost-regime-fields';
import type { RegimeFields } from './cost-regime-fields';
import { REVERSE_CHARGE, cashTotalOf, kindOf as costKindOf, suggestInvestment, vatOf } from './finance-metrics';
import { blankCost } from './finance-sections';
import { FinanceState, PartyPrefill, formatEuro } from './finance-state';
import { PartyField } from './party-field';
import { rankParties } from './party-suggestions';
import type { PartyCandidate } from './party-suggestions';
import { VatChoice } from './vat-choice';
import { duplicateCandidates } from './cost-suggestions';
import { InvoiceReadingState } from './invoice-reading-state';
import type { PartyFacts } from './invoice-reading-state';
import type { InvoiceProposal } from './invoice-match';
import { MailInvoiceCard } from './mail-invoice-cards';
import { MailInvoiceState } from './mail-invoice-state';

type AmountMode = 'excl' | 'incl';

/** The regimes with an invoice behind them: the date field reads 'Factuurdatum'. */
const INVOICE_REGIMES = new Set(['BE', 'EU_GOODS', 'EU_SERVICES', 'NON_EU_SERVICES', 'FOREIGN_VAT', 'EXEMPT']);
/** Owner rule 2026-12-10: a new cost books only with its invoice, or as a receipt without one chosen by hand. */
const NEEDS_DOCUMENT = 'Voeg de factuur toe of kies ‘Bonnetje zonder factuur’';
const CONFIRM_NO_INVOICE = 'Voeg de factuur toe of tik Klopt bij ‘Bonnetje zonder factuur’';
const storedIncl = (cost: CompanyCost): number => (Number.isFinite(cost.amountInclEur as number) && (cost.amountInclEur as number) !== 0 ? cost.amountInclEur as number : 0);

/** The cost form: book one, correct one, settle one. The amount comes first. */
@Component({
  selector: 'app-cost-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, Sheet, DateField, EurPipe, DateNlPipe, Icon, VatChoice, Segmented, PartyField, CostRegimeFields, BankTransactionPicker, AiFillNoteBanner, MailInvoiceCard],
  template: `
    <app-sheet variant="ios" [title]="draft().id ? 'Kost bewerken' : 'Kost boeken'" [wide]="true" (closed)="close()">
      <div body class="fin-sheet fin-form guided-cost">
        @if (sheetReading() || aiNote() || aiFailed()) { <app-ai-fill-note class="fin-field--wide" [note]="aiNote()" [reading]="sheetReading()" [failed]="aiFailed()" /> }
        @if (bankCreatePending()) {
          @if (state.costBankCreateConflict(); as conflict) {
            <p class="fin-error fin-field--wide" role="alert">{{ conflict }} <button class="fin-inline-btn" type="button" [disabled]="state.saving()" (click)="state.reviewCostBankConflict()">Banktransactie vernieuwen en bekijken</button></p>
          } @else { <p class="fin-hint fin-field--wide" role="status">De vorige registratie is nog niet bevestigd. Bevestig hieronder opnieuw met dezelfde gegevens; er wordt geen tweede kost aangemaakt.</p> }
        }
        <fieldset [disabled]="bankCreatePending()" style="display:contents" aria-label="Kostgegevens">
        @if (bankOrigin(); as bank) {
          <section class="cost-origin fin-field--wide" aria-label="Banktransactie">
            <div class="cost-bank-line"><app-icon name="bank" [size]="18" /><b>{{ state.accountLabel(bank.account) }}</b><strong>{{ bank.amountEur | eur }}</strong></div>
            <p>Controleer de factuurdatum, het nummer en de btw op je factuur of bon.</p>
            <div class="cost-nav" role="group" aria-label="Onderdelen van deze kost">
              <button type="button" [class.done]="!!amount() && !regimeProblem() && !bankMismatch()" (click)="jumpTo('tax')">
                <span>@if (amount() && !regimeProblem() && !bankMismatch()) { <app-icon name="tick" [size]="14" /> } @else { 1 }</span>Bedrag en btw
              </button>
              <button type="button" [class.done]="basics() && !dueProblem()" (click)="jumpTo('description')">
                <span>@if (basics() && !dueProblem()) { <app-icon name="tick" [size]="14" /> } @else { 2 }</span>Gegevens
              </button>
              <button type="button" [class.done]="!documentMissing()" (click)="jumpTo('doc')">
                <span>@if (!documentMissing()) { <app-icon name="tick" [size]="14" /> } @else { 3 }</span>Bewijsstuk
              </button>
            </div>
          </section>
        }
        @if (pendingNote(); as note) { <p class="fin-hint fin-field--wide">{{ note }}</p> }
        @if (draft().recurringCostId) {
          <p class="fin-hint fin-field--wide">Automatisch geboekt als vaste kost. Deze boeking mag je hier corrigeren; pas de vaste kost zelf aan om de volgende periodes te veranderen.</p>
        }
        @if (sourceLoading()) { <p class="fin-hint fin-field--wide" role="status">Bron van deze factuur controleren…</p> }
        @if (sourceError()) { <p data-cost="source" class="fin-error fin-field--wide" role="alert">{{ sourceError() }} <button class="fin-inline-btn" type="button" (click)="loadSource()">Opnieuw proberen</button></p> }
        @if (source(); as original) { <p class="fin-hint fin-field--wide">Overgenomen uit Odoo · {{ original.snapshot.document.moveType === 'in_refund' ? 'Creditnota leverancier' : 'Leveranciersfactuur' }}. De oorspronkelijke factuurgegevens en bedragen blijven behouden. Btw op document: {{ original.snapshot.vatEur | eur }}; totaal: {{ original.snapshot.totalEur | eur }}.</p> }
        @if (!sourceLocked()) { <div class="fin-amount-mode fin-field--wide">
          <app-segmented [variant]="state.desk() ? 'desk' : 'ios'" label="Bedrag" [options]="modes()" [value]="mode()" (changed)="setMode($any($event))" />
        </div> }
        <label class="fin-amount fin-field--wide" data-cost="amount">
          <span class="fin-sr">{{ amountLabel() }}</span><i aria-hidden="true">€</i>
          <input type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0,00" [attr.data-initial-focus]="draft().id ? null : ''" [class.is-ai]="ai('amountExclEur') || ai('amountInclEur')"
                 [readOnly]="sourceLocked()" [ngModel]="amount() || null" (ngModelChange)="setAmount(+($event || 0))" />
        </label>
        @if (amountNote(); as note) { <p class="fin-hint fin-field--wide">{{ note }}</p> }
        @if (investmentSuggested()) {
          <div class="fin-amount-mode fin-field--wide"><button class="fin-choice__chip" type="button" (click)="bookAsInvestment()">Boven € 250 excl.: als investering boeken?</button></div>
        }
        <div class="fin-group" [class.ios-group]="!state.desk()">
          <details app-cost-regime-fields data-cost="regime" class="fin-disclosure fin-field--wide" [bankEntry]="!!bankOrigin()" [class.is-ai]="ai('vatRegime')" [(open)]="regimeOpen" [value]="regimeValue()" [category]="draft().category" [amountExclEur]="draft().amountExclEur"
                   [countries]="state.countryChoices()" [date]="draft().date" [note]="derivedHint()" (changed)="applyRegime($event)"></details>
          @if (vatShown() && (regime() || !bankOrigin()) && (!sourceLocked() || reverseCharge())) {
            <div class="fin-field fin-field--wide fin-field--stack vat-rates" data-cost="rate"><span>Btw-percentage</span>
              <app-vat-choice [class.is-ai]="ai('vatPct')" [value]="draft().vatPct" (changed)="setVat($event)" />
              <span class="fin-hint">
                @if (bankOrigin() && draft().vatPct == null) { Kies het percentage op je factuur. Ook 0% kies je zelf. }
                @else if (reverseCharge()) { btw verlegd {{ draft().vatPct ?? 0 }} % · <b>{{ vatOf(draft()) | eur }}</b> · niet aan de leverancier, wel in de aangifte }
                @else if (foreignVat()) { Buitenlandse btw <b>{{ vatOf(draft()) | eur }}</b> · niet aftrekbaar · telt als kost }
                @else if (mode() === 'incl') { Excl. btw <b>{{ draft().amountExclEur | eur }}</b> · btw <b>{{ vatOf(draft()) | eur }}</b> }
                @else { Incl. btw <b>{{ cashTotalOf(draft()) | eur }}</b> }
              </span></div>
          }

        </div>
        <div class="fin-group" [class.ios-group]="!state.desk()">
          <label data-cost="description" class="fin-field fin-field--wide"><span class="req">Omschrijving</span>
            <input class="input" placeholder="bijv. Standhuur TICA oktober" [class.is-ai]="ai('description')" [ngModel]="draft().description" (ngModelChange)="patch({ description: $event })" /></label>
          <div data-cost="date" class="fin-field"><span class="req">{{ dateLabel() }}</span>
            @if (sourceLocked()) { <span>{{ draft().date | dateNl }}</span> } @else { <app-date-field fieldId="k-date" [class.is-ai]="ai('date')" [value]="draft().date" (valueChange)="patch({ date: $event })" /> }</div>
          @if (state.cashRound()) {
            <div data-cost="due" class="fin-field"><span>Vervalt op</span><app-date-field fieldId="k-due" [class.is-ai]="ai('dueDate')" [value]="draft().dueDate ?? ''" (valueChange)="patch({ dueDate: $event || null }); state.costDueError.set('')" />
              <small class="fin-hint">Leeg = de kostdatum telt in de kaslijn</small>
              @if (dueProblem() || state.costDueError(); as problem) { <small class="fin-error" role="alert">{{ problem }}</small> }</div>
          }
          <label data-cost="category" class="fin-field"><span class="req">Categorie</span>
            <select class="select" [class.is-ai]="ai('category')" [ngModel]="categoryChoice()" (ngModelChange)="pickCategory($event)">
              @for (category of categories(); track category.code) { <option [value]="category.code">{{ category.label }}</option> }
              <option value="__other__">Eigen categorie…</option>
            </select>
            @if (customCategory()) { <input class="input" aria-label="Eigen categorie" placeholder="bijv. OPLEIDING" [ngModel]="draft().category" (ngModelChange)="patch({ category: ($event || '').toUpperCase() })" /> }</label>
          @if (fairCategory()) {
            <div class="fin-field fin-field--wide fin-field--stack"><span>Beurs</span>
              <div class="fin-choice" role="group" aria-label="Beurs">
                @for (fair of fairChips(); track fair.code) {
                  <button class="fin-choice__chip" type="button" [attr.aria-pressed]="!otherFair() && channelCode() === fair.code" (click)="pickFair(fair.code)">{{ fair.label }}</button>
                }
                <button class="fin-choice__chip" type="button" [attr.aria-pressed]="otherFair()" (click)="otherFair.set(true)">Andere…</button>
              </div>
              @if (otherFair()) {
                <div class="fin-fair-add">
                  <input class="input" maxlength="120" autocomplete="off" placeholder="Naam van de beurs" aria-label="Nieuwe beurs"
                         [ngModel]="fairLabel()" (ngModelChange)="fairLabel.set($event)" (keydown.enter)="addFair()" />
                  <button [class]="state.desk() ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" [disabled]="!fairLabel().trim() || state.saving()" (click)="addFair()">Toevoegen</button>
                </div>
                <span class="fin-hint">Komt in de lijst Beurzen en blijft beschikbaar voor volgende kosten.</span>
              }
            </div>
          }
          <label class="fin-field"><span>Hoort bij verkoopkanaal</span>
            <select class="select" [ngModel]="draft().salesChannel ?? ''" (ngModelChange)="patch({ salesChannel: $event || null })">
              <option value="">Algemene kost</option>
              @for (channel of channels(); track channel.code) { <option [value]="channel.code">{{ channel.label }}</option> }
              @if (fairChoices().length) {
                <optgroup label="Beurzen">@for (fair of fairChoices(); track fair.code) { <option [value]="fair.code">{{ fair.label }}</option> }</optgroup>
              }
            </select></label>
          <div class="fin-field fin-field--combo"><span><label for="k-party">Aan wie</label></span>
            @if (sourceLocked()) { <span>{{ draft().party }}</span> } @else { <app-party-field fieldId="k-party" [class.is-ai]="ai('party')" placeholder="bijv. TICA Trends & Trade" [value]="draft().party ?? ''" [candidates]="state.partySuggestions()" [maxlength]="200"
                             (valueChange)="typeParty($event)" (picked)="pickParty($event)" (committed)="commitParty()" /> }
            @if (newParty()) { <span class="fin-hint">Nieuw: komt na het boeken in de lijst Aan wie.</span> }</div>
          <label class="fin-field"><span>Factuurnummer</span>
            <input class="input" [readOnly]="sourceLocked()" [class.is-ai]="ai('reference')" [ngModel]="draft().reference" (ngModelChange)="patch({ reference: $event })" /></label>
        </div>
        @if (filledFrom(); as filled) {
          <p class="fin-hint fin-field--wide">Categorie, btw en {{ filled.regime ? 'btw-regeling' : 'kanaal' }} overgenomen {{ filled.party.stored ? 'uit de lijst Aan wie voor' : 'van je vorige kost aan' }} {{ filled.party.name }}.</p>
        }
        @if (forwarderHint()) {
          <p class="fin-hint fin-field--wide">Een expediteursfactuur boek je per soort lijn: zeevracht (vrijgesteld), diensten met 21 % (België), betaalde invoer-btw, invoerrechten (niet in de aangifte, horen bij de goederen). Gebruik Dupliceren voor de volgende lijn.</p>
        }
        @if (duplicates().length) {
          <p class="fin-hint fin-hint--warn fin-field--wide" role="status"><b>Lijkt al geboekt:</b>
            @for (other of duplicates().slice(0, 2); track other.id; let last = $last) { {{ other.description }} van {{ other.date | dateNl }}, {{ other.amountExclEur | eur }} excl.{{ other.reference ? ' (' + other.reference + ')' : '' }}{{ last ? '.' : ';' }} }</p>
        }
        <div class="fin-group" [class.ios-group]="!state.desk()">
          @if (payments().length) {
            <div class="fin-field fin-field--switch fin-field--wide"><span>Betalingen<small>{{ paidSummary() }}</small><small>Betalingen beheer je in het detail van de kost.</small></span></div>
            @if (singleMovable()) {
              <div class="fin-field"><span>Betaald op</span><app-date-field fieldId="k-paid" [value]="draft().paidOn ?? payments()[0].paidOn" (valueChange)="patch({ paidOn: $event || null })" /></div>
            }
          } @else {
            <label class="fin-field fin-field--switch fin-field--wide"><span>Betaald<small>{{ draft().paidOn ? 'Op ' + (draft().paidOn | dateNl) : 'Nog open: staat bij Te betalen' }}</small></span>
              <input [class]="state.desk() ? 'fin-checkbox' : 'ios-switch'" type="checkbox" role="switch" [checked]="!!draft().paidOn" (change)="togglePaid($any($event.target).checked)" /></label>
            @if (draft().paidOn) {
              <div class="fin-field"><span>Betaald op</span>@if (selectedBank() && becomingPaid()) { <span>{{ draft().paidOn | dateNl }}</span> } @else { <app-date-field fieldId="k-paid" [value]="draft().paidOn ?? ''" (valueChange)="patch({ paidOn: $event || null })" /> }</div>
            }
          }
          @if (becomingPaid()) {
            <div data-cost="bank" class="fin-field fin-field--wide"><app-bank-transaction-picker [direction]="cashTotalOf(draft()) < 0 ? 'INCOMING' : 'OUTGOING'" [amount]="abs(cashTotalOf(draft()))" [selected]="selectedBank()" [disabled]="state.saving()" (selectedChange)="chooseBank($event)" /></div>
            @if (selectedBank(); as line) {
              <div class="cost-comparison fin-field--wide" [class.mismatch]="bankMismatch()">
                <span>Bank <b>{{ -line.amountEur | eur }}</b></span><span>Factuurtotaal <b>{{ cashTotalOf(draft()) | eur }}</b></span>
                <span>Verschil <b>{{ -line.amountEur - cashTotalOf(draft()) | eur }}</b></span>
              </div>
              @if (bankMismatch()) { <p class="fin-hint fin-hint--warn fin-field--wide">Maximaal € 0,02 verschil. Voor een deelbetaling gebruik je Betaling noteren.</p> }
            }
          }
        </div>
        <div class="fin-group" [class.ios-group]="!state.desk()">
          <label class="fin-field fin-field--wide fin-field--stack"><span>Notities</span>
            <textarea class="textarea" rows="2" [ngModel]="draft().notes" (ngModelChange)="patch({ notes: $event })"></textarea></label>
        </div>

        <div class="fin-group" [class.ios-group]="!state.desk()">
          <div data-cost="doc" tabindex="-1" class="fin-field fin-field--wide fin-field--stack fin-docs" (dragover)="dragOver($event)" (dragleave)="dropping.set(false)" (drop)="drop($event)">
            <span class="fin-docs__head">Factuur of bon
              @if (draft().id) { <a class="wk-link" routerLink="/files" [queryParams]="{ view: 'cost', doel: draft().id }" (click)="close()">In Documenten &amp; media ›</a> }</span>
            @for (asset of attached(); track asset.id) {
              <div class="fin-doc">
                <button class="fin-doc__open" type="button" (click)="state.openAttachment(asset)" [title]="asset.originalFilename">
                  <app-icon [name]="asset.kind === 'IMAGE' ? 'image' : 'document'" [size]="18" /><span><b>{{ asset.name }}</b><small>{{ size(asset.sizeBytes) }}</small></span>
                </button>
                @if (asset.archived) { <span class="wk-pill wk-pill--outline">gearchiveerd</span> }
                <a class="fin-doc__icon" routerLink="/files" [queryParams]="{ view: 'cost', doel: draft().id, bestand: asset.id }" aria-label="Toon in Documenten & media" (click)="close()"><app-icon name="link" [size]="15" /></a>
                <button class="fin-doc__icon" type="button" aria-label="Document losmaken" [disabled]="state.detaching().has(asset.id)" (click)="state.detach(asset, draft().id!)"><app-icon name="close" [size]="15" /></button>
              </div>
            }
            @for (file of pending(); track file.name + file.size) {
              <div class="fin-doc fin-doc--pending">
                <span class="fin-doc__open"><app-icon name="upload" [size]="18" /><span><b>{{ file.name }}</b><small>gaat mee bij het boeken</small></span></span>
                <button class="fin-doc__icon" type="button" aria-label="Niet opladen" (click)="unqueue(file)"><app-icon name="close" [size]="15" /></button>
              </div>
            }
            @if (state.desk()) {
              <div class="fin-dropzone" [class.is-over]="dropping()">
                <span>{{ state.uploading() ? 'Opladen…' : 'Sleep een factuur of bon hierheen' }}</span>
                <label class="wk-btn wk-btn--sm"><app-icon name="plus" [size]="14" />Document<input class="fin-hidden" type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt" (change)="pick($event)" /></label>
              </div>
            } @else {
              <div class="fin-doc-buttons">
                <label class="ios-capsule ios-capsule--tinted"><app-icon name="camera" [size]="18" />Foto maken<input class="fin-hidden" type="file" accept="image/*" capture="environment" (change)="pick($event)" /></label>
                <label class="ios-capsule ios-capsule--tinted"><app-icon name="document" [size]="18" />Bestand kiezen<input class="fin-hidden" type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt" (change)="pick($event)" /></label>
              </div>
            }
            <span class="fin-hint">In de bibliotheek onder Kosten / {{ draft().date.slice(0, 4) }}</span>
          </div>
        </div>
        @if (mailShown() && documentMissing()) { <app-mail-invoice-card class="fin-field--wide" searchKey="sheet" (take)="takeFromMail($event)" /> }
        @if (showError()) { <p class="fin-error fin-field--wide" role="alert">Vul een bedrag groter dan 0 in.</p> }
        @if (draft().id && !state.desk()) {
          <div class="ios-group fin-field--wide"><button class="ios-cell ios-cell--danger" type="button" [disabled]="state.saving()" (click)="state.deleteCost(draft())">Verwijderen</button></div>
        }
        </fieldset>
      </div>
      <div foot style="display:contents">
        @if (draft().id && state.desk()) { <button class="btn btn--danger" type="button" [disabled]="state.saving()" (click)="state.deleteCost(draft())">Verwijderen</button> }
        @if (!bankCreatePending() && nextCheck(); as check) {
          <div class="cost-suggestion">
            <button type="button" class="cost-next" (click)="jumpTo(check.field)"><span>{{ check.message }}</span><app-icon name="chevron-right" [size]="15" /></button>
            @if (check.field === 'doc' && mailWords().length) { <button class="wk-link" type="button" (click)="searchMail()">Zoek in mail</button> }
          </div>
        }
        <span class="spacer"></span>
        <button class="btn btn--primary" type="button" [disabled]="state.saving() || !canSave() || (bankCreatePending() && !!state.costBankCreateConflict())" (click)="save()">{{ state.saving() ? 'Bezig…' : bankCreatePending() ? 'Registratie bevestigen' : draft().id ? 'Bewaar' : becomingPaid() && selectedBank() ? 'Boeken en koppelen' : 'Boeken' }}</button>
      </div>
    </app-sheet>
  `,
  styles: `
    .is-ai { background-color: color-mix(in srgb, var(--rose-soft, #fbeee9) 60%, var(--surface, #fff)) !important; }
    app-date-field.is-ai, app-party-field.is-ai, app-vat-choice.is-ai, details.is-ai { border-radius: 10px; box-shadow: 0 0 0 2px color-mix(in srgb, var(--rose, #b5654f) 20%, transparent); }
  `,
})
export class CostSheet {
  readonly state = inject(FinanceState);
  private readonly financeApi = inject(FinanceApi);
  readonly source = signal<CostOdooSource | null>(null);
  readonly sourceLoading = signal(false);
  readonly sourceError = signal('');
  readonly sourceLocked = computed(() => !!this.source() || this.sourceLoading() || !!this.sourceError());
  private readonly sourceCostId = computed(() => this.draft().id);
  constructor() {
    effect(() => {
      this.sourceCostId();
      untracked(() => { this.source.set(null); this.sourceError.set(''); this.sourceLoading.set(false); void this.loadSource(); });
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
  readonly cashTotalOf = cashTotalOf;
  readonly abs = Math.abs;
  readonly vatOf = vatOf;
  readonly draft = linkedSignal<CompanyCost>(() => this.state.costDraft() ?? blankCost(this.state.today()));

  /* A read invoice (2026-12-10): the banner and the tinted fields of the reading the sheet opened with, or of a file read here. */
  private readonly reading = inject(InvoiceReadingState, { optional: true });
  private readonly entry = this.reading?.noteFor(this.state.costDraft()) ?? null;
  /** The draft as the sheet opened: a field still equal to it is untouched and may take what a reading says. */
  private readonly initial = this.draft();
  readonly localNote = signal<AiFillNote | null>(null);
  readonly localFailed = signal<string | null>(null);
  readonly sheetReading = signal(false);
  readonly aiNote = computed(() => this.localNote() ?? this.entry?.note ?? null);
  readonly aiFailed = computed(() => this.localFailed() ?? (this.localNote() ? null : this.entry?.failed ?? null));
  /** The fields the reading filled; a field leaves the set when it is edited. */
  readonly aiMarks = signal<ReadonlySet<string>>(this.entry?.filled ?? new Set<string>());
  ai(field: string): boolean { return this.aiMarks().has(field); }
  /** What a new name learns from the invoice after the save. */
  private learn: PartyFacts | null = this.entry?.learn ?? null;
  /** A sheet opened from a reading, or one that read a file already, does not read again. */
  private readTried = !!this.entry?.note;
  /** Excl. for a new cost; incl. when the cost being edited was entered that way. */
  readonly mode = signal<AmountMode>(storedIncl(this.draft()) ? 'incl' : 'excl');
  /** The figure in the field: what was typed, in the active mode. */
  readonly amount = computed(() => (this.mode() === 'incl' ? storedIncl(this.draft()) : this.draft().amountExclEur));
  /** The total in the field was typed (or stored) incl. btw, not converted by the mode switch: a regime without VAT on the invoice keeps it whole. */
  private typedIncl = storedIncl(this.draft()) > 0;
  /** The excl. amount is such a kept total; a regime with VAT on the invoice takes it back as the total, unless a new figure was typed. */
  private totalKept = false;
  readonly customCategory = signal(false);
  /** Files chosen before the cost exists (the '+' photo, a drop); they go up right after the booking. */
  readonly pending = signal<File[]>(this.state.costFiles());
  readonly dropping = signal(false);
  readonly tried = signal(false);
  readonly attached = computed(() => this.state.attachmentsFor(this.draft().id));

  /*
   * No new cost without its invoice (owner rule 2026-12-10): a new cost books with a file queued or attached, as
   * "Bonnetje zonder factuur" chosen by his hand (a pick or Klopt; never by a name, a pattern or the AI), or from Boeken
   * als Bankkosten / Rente (the bank statement is the document). Editing a cost and the vaste kost sheet are untouched;
   * a lost registration is confirmed as it was first sent.
   */
  private readonly noInvoiceHand = signal(false);
  /** A new cost that still needs its document, whatever its regime. */
  private readonly needsDocument = computed(() => !this.draft().id && !this.state.costStatementDocument() && !this.bankCreatePending()
    && !this.pending().length && !this.attached().length && !this.state.costCarriedDocuments().length);
  readonly documentMissing = computed(() => this.needsDocument() && !(this.draft().vatRegime === 'NO_INVOICE' && this.noInvoiceHand()));
  readonly documentNote = computed(() => (this.draft().vatRegime === 'NO_INVOICE' ? CONFIRM_NO_INVOICE : NEEDS_DOCUMENT));
  /** A "Bonnetje zonder factuur" that did not come from his hand reads unconfirmed, so its Klopt is his choice. */
  readonly regimeValue = computed(() => {
    const draft = this.draft();
    return this.needsDocument() && draft.vatRegime === 'NO_INVOICE' && !this.noInvoiceHand() ? { ...draft, vatRegimeConfirmed: false } : draft;
  });

  /* Zoek in mail (2026-12-10): from the foot, for a new cost without its file; a found file joins the queue as a dropped one. */
  private readonly mail = inject(MailInvoiceState, { optional: true });
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly mailShown = signal(false);
  readonly mailWords = computed(() => {
    if (!this.mail?.available() || !this.documentMissing()) return [];
    const bank = this.bankOrigin(), party = this.draft().party;
    return bank ? this.mail.lineWords(bank, party) : this.mail.costWords(party);
  });
  readonly categories = computed(() => categoryChoices([...this.state.costs().map((cost) => cost.category), ...this.state.recurring().map((row) => row.category)]));
  readonly categoryChoice = computed(() => {
    if (this.customCategory()) return '__other__';
    const code = (this.draft().category ?? '').toUpperCase();
    return this.categories().some((category) => category.code === code) ? code : '__other__';
  });
  readonly pendingNote = computed(() => {
    const files = this.pending();
    if (!files.length && !this.draft().id && this.state.costCarriedDocuments().length) return 'De factuur van het origineel gaat mee';
    if (!files.length || this.draft().id) return '';
    const photos = files.every((file) => file.type.startsWith('image/'));
    if (files.length === 1) return `1 ${photos ? 'foto' : 'bestand'} gaat mee bij het boeken`;
    return `${files.length} ${photos ? "foto's" : 'bestanden'} gaan mee bij het boeken`;
  });

  /* the regime: it decides what the amount block shows */
  readonly regime = computed(() => this.draft().vatRegime);
  readonly reverseCharge = computed(() => REVERSE_CHARGE.has(this.regime() ?? ''));
  readonly foreignVat = computed(() => this.regime() === 'FOREIGN_VAT');
  readonly noVat = computed(() => NO_VAT_REGIMES.has(this.regime() ?? ''));
  readonly importVat = computed(() => this.regime() === 'IMPORT_VAT_PAID');
  /** The rate stays on screen for a Belgian, foreign-VAT or reverse-charge invoice; the others carry none, or only VAT. */
  readonly vatShown = computed(() => !this.noVat() && !this.importVat());
  readonly amountLabel = computed(() => {
    if (this.importVat()) return 'Betaalde invoer-btw';
    if (this.regime() === 'NO_INVOICE') return 'Bedrag op de bon';
    if (this.noVat()) return 'Bedrag';
    return this.mode() === 'incl' ? 'Bedrag incl. btw' : 'Bedrag excl. btw';
  });
  /** 'Excl. btw | Incl. btw' for an invoice with VAT; the other regimes have one figure, named in a single segment. */
  readonly modes = computed<SegmentOption[]>(() => (this.reverseCharge() || this.noVat() || this.importVat()
    ? [{ id: this.mode(), label: this.amountLabel() }]
    : [{ id: 'excl', label: 'Excl. btw' }, { id: 'incl', label: 'Incl. btw' }]));
  readonly dateLabel = computed(() => (this.importVat() ? 'Datum douanedocument' : INVOICE_REGIMES.has(this.regime() ?? '') ? 'Factuurdatum' : 'Datum'));
  readonly amountNote = computed(() => {
    if (this.regime() === 'NO_INVOICE') return 'Staat ons btw-nummer op de bon (max. € 100)? Kies dan België.';
    if (this.importVat()) return 'De douaneaangifte is het bewijsstuk, niet de factuur van de expediteur · zet het aangiftenummer bij Factuurnummer';
    return '';
  });
  readonly investmentSuggested = computed(() => suggestInvestment(this.draft()));
  readonly forwarderHint = computed(() => (this.draft().category ?? '').trim().toUpperCase() === 'TRANSPORT' && (this.regime() === 'EXEMPT' || this.importVat()));
  /** Open at first paint when the form was asked for it or the regime is still derived or unknown; the user takes over from there. */
  readonly regimeOpen = signal(this.state.costSheetFocus() === 'regime' || !this.draft().vatRegimeConfirmed || this.draft().vatRegime == null
    || (!this.draft().id && this.draft().vatRegime === 'NO_INVOICE' && !this.state.costFiles().length && !this.state.costStatementDocument()));
  /** 'Afgeleid van het land · controleer' after a party prefill, or the question a fair invoice raises; gone once a regime is picked or 'Klopt' is tapped. */
  readonly derivedHint = signal('');
  /** The regime was picked or confirmed by hand: no name or category prefills it any more, also when it reads like the blank default again. */
  private regimeTouched = false;
  readonly regimeProblem = computed(() => {
    const draft = this.draft(), problem = regimeProblem(draft);
    if (problem) return problem;
    if (this.bankOrigin() && !draft.vatRegimeConfirmed) return 'Controleer en bevestig de btw-regeling van je factuur of bon';
    if (this.bankOrigin() && this.vatShown() && draft.vatPct == null) return 'Kies het btw-percentage volgens je factuur';
    return null;
  });

  /* channels and fairs: the select lists both, the chips only the fairs */
  readonly channels = computed(() => this.state.channelChoices().filter((channel) => channel.hint !== 'Beurs'));
  readonly fairChoices = computed(() => this.state.channelChoices().filter((channel) => channel.hint === 'Beurs'));
  readonly channelCode = computed(() => (this.draft().salesChannel ?? '').trim().toUpperCase());
  /** A category that stands for a fair: the fair itself is then the cost's channel. */
  readonly fairCategory = computed(() => isFairCategory(this.draft().category));
  /** The active fairs, plus the cost's own channel when it is a fair that was switched off or a code nobody knows. */
  readonly fairChips = computed(() => {
    const current = this.channelCode();
    const chips = this.state.fairs().filter((fair) => fair.active || fair.code.trim().toUpperCase() === current)
      .map((fair) => ({ code: fair.code.trim().toUpperCase(), label: fair.label }));
    if (current && !chips.some((chip) => chip.code === current) && !SALES_CHANNELS.some((channel) => channel.code === current)) chips.push({ code: current, label: this.state.channelName(current) });
    return chips;
  });
  readonly otherFair = signal(false);
  readonly fairLabel = signal('');

  /** The server refuses negative amounts, and a cost of nothing is a typo. */
  readonly basics = computed(() => {
    const draft = this.draft();
    return !!draft.date && !!(draft.category ?? '').trim() && !!(draft.description ?? '').trim();
  });
  /** The server's own refusal, before the save (a due date before the cost date). */
  readonly dueProblem = computed(() => {
    const draft = this.draft();
    return this.state.cashRound() && draft.dueDate && draft.date && draft.dueDate < draft.date ? 'De vervaldag ligt vóór de kostdatum' : null;
  });
  readonly bankMismatch = computed(() => {
    const bank = this.becomingPaid() ? this.selectedBank() : null;
    return !!bank && !bankAmountsMatch(-bank.amountEur, cashTotalOf(this.draft()));
  });

  // One actionable explanation, in the order the fields appear. The rules
  // themselves are shared with save and with the bank amount check.
  readonly nextCheck = computed(() => {
    const draft = this.draft();
    if (this.sourceError()) return { field: 'source', message: 'Controleer de factuurbron' };
    if (this.amount() <= 0 && !(this.source() && this.amount() < 0)) return { field: 'amount', message: 'Vul het bedrag in' };
    const problem = this.regimeProblem();
    if (problem) {
      const rate = !!draft.vatRegime && this.vatShown() && (draft.vatPct == null || draft.vatPct < 0 || draft.vatPct > 100 || (this.reverseCharge() && !draft.vatPct));
      const country = countryProblem(draft.vatRegime, draft.supplierCountry, costKindOf(draft) === 'GOODS');
      return { field: country ? 'country' : rate && draft.vatRegimeConfirmed ? 'rate' : 'regime', message: problem };
    }
    if (!draft.description?.trim()) return { field: 'description', message: 'Vul de omschrijving in' };
    if (!draft.date) return { field: 'date', message: 'Kies een datum' };
    if (this.dueProblem()) return { field: 'due', message: this.dueProblem()! };
    if (!draft.category?.trim()) return { field: 'category', message: 'Kies een categorie' };
    if (this.bankMismatch()) return { field: 'bank', message: 'Controleer het verschil met de bank' };
    if (this.documentMissing()) return { field: draft.vatRegime === 'NO_INVOICE' ? 'regime' : 'doc', message: draft.vatRegime === 'NO_INVOICE' ? 'Bevestig het bonnetje' : 'Factuur of bon toevoegen' };
    return null;
  });

  jumpTo(field: string): void {
    if (field === 'tax') field = this.nextCheck()?.field === 'rate' ? 'rate' : 'regime';
    if (field === 'regime' || field === 'country') this.regimeOpen.set(true);
    afterNextRender(() => {
      const box = this.host.nativeElement.querySelector<HTMLElement>('[data-cost="' + field + '"]');
      if (!box) return;
      const focus = field === 'doc' ? box : box.querySelector<HTMLElement>('input:not([type=file],[readonly]), select, button:enabled, [tabindex="0"]') ?? box;
      focus.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }, { injector: this.injector });
  }

  readonly canSave = computed(() => !this.bankMismatch() && this.basics() && (this.amount() > 0 || (!!this.source() && this.amount() < 0)) && !this.sourceLoading() && !this.sourceError() && !this.regimeProblem()
    && !this.dueProblem() && !this.documentMissing());
  readonly showError = computed(() => this.tried() && !(this.amount() > 0 || (!!this.source() && this.amount() < 0)));

  /* "Aan wie" */
  /** The name was left as typed (blur or Enter), so the 'Nieuw' hint may show; typing or picking clears it. */
  readonly partyCommitted = signal(false);
  /** A typed name that is not in the Aan wie list: the server adds it on booking. Quiet while a known name still matches the prefix. */
  readonly newParty = computed(() => {
    const name = (this.draft().party ?? '').trim();
    if (!name || this.state.costPartyFor(name)) return false;
    return this.partyCommitted() || rankParties(name, this.state.partySuggestions(), 1).length === 0;
  });
  /** The name whose defaults filled in category, VAT and channel, and whether its regime came along. */
  readonly filledFrom = signal<{ party: PartyPrefill; regime: boolean } | null>(null);
  /** Same supplier, same amount, same invoice number or within six weeks: probably booked already. */
  readonly duplicates = computed(() => duplicateCandidates(this.draft(), this.state.costs()));

  /* payments: a cost with rows is settled in its detail, the form only reads them */
  readonly payments = computed(() => this.draft().payments ?? []);
  /** 'n betalingen · € x betaald · nog € y', or settled, or over the top. */
  readonly paidSummary = computed(() => {
    const payments = this.payments();
    const totals = paymentTotals(cashTotalOf(this.draft()), payments);
    const head = `${payments.length} ${payments.length === 1 ? 'betaling' : 'betalingen'}`;
    if (totals.overpaidEur > 0) return `${head} · te veel betaald ${formatEuro(totals.overpaidEur)}`;
    if (totals.paid) return `${head} · volledig betaald`;
    return `${head} · ${formatEuro(totals.paidEur)} betaald · nog ${formatEuro(totals.openEur)}`;
  });
  /** One payment that is not on the bank: its date may still move through 'Betaald op'. */
  readonly singleMovable = computed(() => this.payments().length === 1 && this.payments()[0].bankStatementLineId == null);

  /* A cost that becomes paid in this save may take a bank transaction (it is the movement; a manual one goes through 'Bankbeweging noteren') */
  readonly before = computed(() => (this.draft().id ? this.state.costs().find((row) => row.id === this.draft().id) ?? null : null));
  readonly becomingPaid = computed(() => !!this.draft().paidOn && !this.payments().length && (!this.draft().id || !this.before()?.paidOn));
  readonly bankOrigin = this.state.costBankTransaction;
  readonly selectedBank = signal<BankStatementLine | null>(this.bankOrigin());
  readonly bankCreatePending = computed(() => !this.draft().id && this.state.costBankCreatePending()?.line.id === this.selectedBank()?.id && !!this.state.costBankCreatePending());

  patch(changes: Partial<CompanyCost>): void {
    const before = this.draft();
    this.draft.update((draft) => ({ ...draft, ...changes, ...(this.sourceLocked() ? {
      date: draft.date, party: draft.party, reference: draft.reference, amountExclEur: draft.amountExclEur, amountInclEur: draft.amountInclEur,
    } : {}) }));
    const marks = this.aiMarks();
    if (marks.size) {
      const after = this.draft() as unknown as Record<string, unknown>, was = before as unknown as Record<string, unknown>;
      const kept = [...marks].filter((field) => after[field] === was[field]);
      if (kept.length !== marks.size) this.aiMarks.set(new Set(kept));
    }
  }

  /* ---- amount: the typed figure is kept, the other side follows */

  setAmount(value: number): void {
    if (this.sourceLocked()) return;
    if (this.importVat()) this.patch({ amountInclEur: value, amountExclEur: 0 });
    else if (this.mode() === 'incl') this.patch({ amountInclEur: value, amountExclEur: exclFromIncl(value, this.draft().vatPct) });
    else this.patch({ amountExclEur: value, amountInclEur: null });
    this.typedIncl = !this.importVat() && this.mode() === 'incl';
    this.totalKept = false;
  }

  /** Every VAT-rate change goes through here: in incl. mode the excl. amount follows the stored total. */
  setVat(vatPct: number | null): void {
    const incl = storedIncl(this.draft());
    if (this.mode() === 'incl' && incl) this.patch({ vatPct, amountExclEur: exclFromIncl(incl, vatPct) });
    else this.patch({ vatPct });
  }

  /** Excl. → incl. converts the figure; incl. → excl. keeps the excl. amount and drops the entered total. */
  setMode(mode: AmountMode): void {
    if (this.sourceLocked()) return;
    if (mode === this.mode()) return;
    const draft = this.draft();
    if (mode === 'incl') this.patch({ amountInclEur: draft.amountExclEur > 0 ? cashTotalOf(draft) : null });
    else this.patch({ amountInclEur: null });
    this.mode.set(mode);
    this.typedIncl = false;
    this.totalKept = false;
  }

  /* ---- regime */

  /** A patch from the Btw-regeling fields; a new regime also refits the amount block. A pick or 'Klopt' settles the regime, so the 'afgeleid' line goes and no prefill follows. */
  applyRegime(patch: Partial<RegimeFields>): void {
    if ('vatRegime' in patch || patch.vatRegimeConfirmed) this.regimeTouched = true;
    /* Only here, his own pick or Klopt, makes a receipt without an invoice bookable. */
    if ('vatRegime' in patch) this.noInvoiceHand.set(patch.vatRegime === 'NO_INVOICE');
    else if (patch.vatRegimeConfirmed && this.draft().vatRegime === 'NO_INVOICE') this.noInvoiceHand.set(true);
    this.writeRegime(patch);
  }

  /** Regime fields into the draft, from the user or from a prefill. */
  private writeRegime(patch: Partial<RegimeFields>): void {
    const before = this.draft().vatRegime;
    this.patch(patch);
    if ('vatRegime' in patch || patch.vatRegimeConfirmed) this.derivedHint.set('');
    if (!('vatRegime' in patch)) return;
    const regime = patch.vatRegime ?? null;
    if (regime !== before) this.fitAmountTo(regime, before);
  }

  /**
   * The amount block follows the regime (cost-amount.fitAmountToRegime):
   * reverse charge and the regimes without VAT are excl.-only, import VAT is
   * one incl. figure, and an invoice with VAT gets its rate back when the
   * previous regime had none. A total typed incl. btw stays whole when the
   * regime puts no VAT on the invoice.
   */
  private fitAmountTo(regime: VatRegime | null, before: VatRegime | null): void {
    if (this.sourceLocked()) return;
    const kindOf = (code: VatRegime | null): AmountKind => (code === 'IMPORT_VAT_PAID' ? 'import' : code && NO_VAT_REGIMES.has(code) ? 'none' : code && REVERSE_CHARGE.has(code) ? 'reverse' : 'invoice');
    const draft = this.draft();
    const next = fitAmountToRegime({ amountExclEur: draft.amountExclEur, amountInclEur: draft.amountInclEur ?? null, vatPct: draft.vatPct, mode: this.mode(), typedIncl: this.typedIncl, totalKept: this.totalKept },
      kindOf(regime), before ? kindOf(before) : null);
    // A bank statement proves the gross amount, never a VAT rate. Keep that choice explicit.
    if (this.bankOrigin() && draft.vatPct == null && (kindOf(regime) === 'invoice' || kindOf(regime) === 'reverse')) {
      next.vatPct = null;
      if (next.mode === 'incl' && next.amountInclEur != null) next.amountExclEur = next.amountInclEur;
    }
    this.patch({ amountExclEur: next.amountExclEur, amountInclEur: next.amountInclEur, vatPct: next.vatPct });
    this.mode.set(next.mode);
    this.typedIncl = next.typedIncl;
    this.totalKept = next.totalKept;
  }

  /** The chip under the amount: book as an investment and show the depreciation fields. */
  bookAsInvestment(): void {
    const draft = this.draft();
    this.applyRegime({ costKind: 'INVESTMENT', depreciationYears: depreciationYearsFor(draft.category), depreciationStart: draft.date });
    this.regimeOpen.set(true);
  }

  /* ---- Aan wie */

  typeParty(name: string): void {
    this.partyCommitted.set(false);
    this.patch({ party: name });
  }

  pickParty(candidate: PartyCandidate): void {
    this.partyCommitted.set(false);
    this.patch({ party: candidate.name });
    this.applyParty();
  }

  commitParty(): void {
    this.partyCommitted.set(true);
    this.applyParty();
  }

  /**
   * A known name fills in category, VAT and channel (its stored defaults,
   * else its last cost), as long as those are still untouched; its regime
   * and country come along while the draft still holds the Belgian default,
   * derived from the country (unconfirmed) when the name has no regime yet.
   * A fair invoice to a name that says nothing about itself keeps that
   * default but asks, unconfirmed (prefillRegime).
   */
  applyParty(): void {
    const draft = this.draft();
    if (draft.id || this.customCategory()) return;
    const known = this.state.partyDefaultsFor(draft.party);
    /* A name the form has never seen says nothing either: a fair invoice to it gets the question too. */
    if (!known) { this.prefillRegime(draft.party ?? ''); return; }
    const fresh = blankCost(this.state.today());
    let filled = false;
    if (draft.category === fresh.category && draft.vatPct === fresh.vatPct && !draft.salesChannel) {
      const category = known.category ?? draft.category;
      const vatPct = known.vatPct ?? draft.vatPct;
      if (category !== draft.category || vatPct !== draft.vatPct || known.salesChannel) {
        this.patch({ category, salesChannel: known.salesChannel });
        this.setVat(vatPct);
        filled = true;
      }
    }
    const regime = this.prefillRegime(known.name);
    if (filled || regime) this.filledFrom.set({ party: known, regime });
  }

  /**
   * What a known name gives the regime, only while nobody picked or confirmed
   * one and the draft still holds the blank Belgian default. The fair
   * question leaves that default in place (unconfirmed), so a later name or
   * category may still answer it or take it back. Returns whether a regime
   * was taken over.
   */
  private prefillRegime(name: string): boolean {
    const current = this.draft();
    const fresh = blankCost(this.state.today());
    const asked = this.fairAsked();
    if (this.regimeTouched || current.vatRegime !== fresh.vatRegime || (current.supplierCountry ?? 'BE') !== 'BE' || !(current.vatRegimeConfirmed || asked)) return false;
    const prefill = regimePrefill(partyRegimeOf(name, this.state.costPartyFor(name), this.state.costs()), current.category, { fairQuestion: true });
    if (!prefill) {
      if (asked) this.withdrawFairQuestion();
      return false;
    }
    if (asked && prefill.derived === FAIR_REGIME_QUESTION) return false;
    this.writeRegime(prefill.patch);
    this.derivedHint.set(prefill.derived ?? '');
    if (prefill.derived) this.regimeOpen.set(true);
    return !!prefill.patch.vatRegime;
  }

  /** The fair question stands on the draft: the Belgian default, unconfirmed, nobody answered yet. */
  private fairAsked(): boolean {
    return this.derivedHint() === FAIR_REGIME_QUESTION && !this.draft().vatRegimeConfirmed;
  }

  private withdrawFairQuestion(): void {
    this.patch({ vatRegimeConfirmed: true });
    this.derivedHint.set('');
  }

  /** The category changed: a fair category raises the fair question under any name that does not answer it, any other category takes it back. */
  private recheckFairQuestion(): void {
    const draft = this.draft();
    if (draft.id) return;
    if (!isFairCategory(draft.category)) {
      if (this.fairAsked()) this.withdrawFairQuestion();
      return;
    }
    if (!this.customCategory()) this.prefillRegime(this.state.partyDefaultsFor(draft.party)?.name ?? draft.party ?? '');
  }

  /* ---- fairs */

  pickFair(code: string): void {
    this.otherFair.set(false);
    this.patch({ salesChannel: code });
  }

  /** 'Andere…': a fair by name, into the list and onto this cost. */
  async addFair(): Promise<void> {
    const label = this.fairLabel().trim();
    if (!label || this.state.saving()) return;
    const fair = await this.state.createFair(label);
    if (!fair) return;
    this.fairLabel.set('');
    this.pickFair(fair.code.trim().toUpperCase());
  }

  togglePaid(paid: boolean): void {
    this.patch({ paidOn: paid ? this.state.today() : null });
  }

  close(): void {
    this.mail?.clear('sheet');
    if (!this.bankCreatePending()) this.state.costFiles.set([]);
    this.state.costBankTransaction.set(null);
    this.state.costDraft.set(null);
  }

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    this.add(files);
  }

  private add(files: File[]): void {
    if (!files.length) return;
    const id = this.draft().id;
    if (id) void this.state.attach(id, files);
    else {
      this.pending.update((queue) => [...queue, ...files]);
      void this.readInSheet(files);
    }
  }

  /**
   * A file dropped, picked or photographed into a new cost that no reading filled yet: the first readable one is read
   * and fills only the fields nobody touched since the sheet opened. The bank is never chosen from here.
   */
  private async readInSheet(files: File[]): Promise<void> {
    const reading = this.reading;
    const file = files.find((row) => reading?.readable(row));
    if (!reading || !file || this.readTried || this.draft().id || this.bankCreatePending()) return;
    this.readTried = true;
    this.localFailed.set(null);
    this.sheetReading.set(true);
    const result = await reading.read(file);
    this.sheetReading.set(false);
    if (this.draft().id || this.state.costDraft() === null) return;
    if ('failed' in result) { this.localFailed.set(result.failed); return; }
    const proposal = reading.propose(result.reading);
    this.applyProposal(proposal, file.name);
    this.learn = reading.learnable(proposal);
  }

  private applyProposal(proposal: InvoiceProposal, fileName: string): void {
    const fill = proposal.costDraft, start = this.initial;
    const untouched = (key: keyof CompanyCost): boolean => this.draft()[key] === start[key];
    const applied = new Set<string>();
    const simple: (keyof CompanyCost)[] = ['date', 'dueDate', 'reference', 'description', 'party', 'salesChannel', ...(this.customCategory() ? [] : ['category' as const])];
    const patch: Partial<CompanyCost> = {};
    for (const key of simple) {
      if (fill[key] === undefined || !untouched(key)) continue;
      (patch as Record<string, unknown>)[key] = fill[key];
      applied.add(key);
    }
    if (applied.size) this.patch(patch);
    if (fill.vatRegime && !this.regimeTouched && untouched('vatRegime') && untouched('supplierCountry')) {
      this.writeRegime({ vatRegime: fill.vatRegime, vatRegimeConfirmed: fill.vatRegimeConfirmed ?? false, ...(fill.supplierCountry ? { supplierCountry: fill.supplierCountry } : {}) });
      applied.add('vatRegime');
      if (!fill.vatRegimeConfirmed) this.regimeOpen.set(true);
    }
    if ((fill.amountExclEur !== undefined || fill.amountInclEur !== undefined) && untouched('amountExclEur') && untouched('amountInclEur') && untouched('vatPct')) {
      const incl = fill.amountInclEur ?? null;
      this.patch({ amountExclEur: fill.amountExclEur ?? 0, amountInclEur: incl, vatPct: fill.vatPct ?? null });
      this.mode.set(incl !== null && incl > 0 ? 'incl' : 'excl');
      this.typedIncl = this.mode() === 'incl';
      this.totalKept = false;
      for (const key of ['amountExclEur', 'amountInclEur', 'vatPct']) if (proposal.filled.has(key)) applied.add(key);
    }
    if (!proposal.bankLine && fill.paidOn && untouched('paidOn')) { this.patch({ paidOn: fill.paidOn }); applied.add('paidOn'); }
    this.aiMarks.set(new Set([...applied].filter((key) => proposal.filled.has(key))));
    this.localNote.set({ fileName, reasons: proposal.reasons, warnings: proposal.warnings });
  }

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    this.dropping.set(true);
  }

  drop(event: DragEvent): void {
    this.dropping.set(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    this.add(files);
  }

  /** "Zoek in mail" in the foot: the bank line's words (or the name) around its day; the card shows under the documents. */
  searchMail(): void {
    const words = this.mailWords();
    if (!this.mail || !words.length) return;
    const bank = this.bankOrigin();
    this.mailShown.set(true);
    void this.mail.search('sheet', words, bank ? this.state.lineDay(bank) : this.draft().date);
    afterNextRender(() => this.host.nativeElement.querySelector('app-mail-invoice-card')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
  }

  /** "Toevoegen" on a mail of the card: queued and read as a file dropped here. */
  takeFromMail(file: File): void {
    this.add([file]);
  }

  unqueue(file: File): void {
    this.pending.update((queue) => queue.filter((row) => row !== file));
  }

  size(bytes: number): string {
    return formatBytes(bytes);
  }

  chooseBank(line: BankStatementLine | null): void {
    this.selectedBank.set(line);
    if (line) this.patch({ paidOn: bankTransactionDay(line) });
  }
  async save(): Promise<void> {
    this.tried.set(true);
    if (!this.canSave()) return;
    const files = this.pending();
    this.state.costFiles.set([...files]);
    /* A picked transaction is the payment: the cost takes its day and is linked to it. */
    const bank = this.becomingPaid() ? this.selectedBank() : null;
    const saved = await this.state.saveCost({ ...this.draft(), ...(bank ? { paidOn: bankTransactionDay(bank) } : {}) }, { bankTransaction: bank });
    if (saved?.id && files.length) void this.state.attach(saved.id, files);
    if (saved) this.state.costFiles.set([]);
    if (saved && this.reading) void this.reading.afterCostSaved(saved, this.learn, this.entry?.batchRow ?? null);
  }

  pickCategory(value: string): void {
    if (value === '__other__') {
      this.customCategory.set(true);
      this.patch({ category: '' });
    } else {
      this.customCategory.set(false);
      this.patch({ category: value });
    }
    this.recheckFairQuestion();
  }
}
