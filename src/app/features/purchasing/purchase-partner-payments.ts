import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Icon } from '../../shared/icon';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PartnerCreditProposal, PartnerFinancing, PartnerFinancingDocument, PurchaseOrder, SalesOrderView } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { SalesApi } from '../../core/api/sales-api';
import { messageOf } from '../../core/api/errors';
import { EurPipe, NumPipe } from '../../shared/pipes';
import { SalesReceipts } from '../sales/sales-receipts';
import { PartnerAdvanceSchedule } from './partner-advance-schedule';
import { scheduleConceptNote } from './partner-advance-schedule-state';
import { STATUS_LABEL } from '../sales/quote-status';
import { pctLabel } from './purchase-nacalc-metrics';
import { creditNoteStatusLabel } from '../sales/sales-credit-note';

/** One receipt ledger, shown from the partner invoice and the container alike. */
@Component({
  selector: 'app-purchase-partner-payments',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { id: 'purchase-partner-payments', tabindex: '-1' },
  imports: [Segmented, Icon, RouterLink, EurPipe, NumPipe, SalesReceipts, PartnerAdvanceSchedule],
  template: `
    @if (order().partnerCustomerId != null) {
      <section class="partner-money" aria-label="Partnerfinanciering en ontvangsten">
        @if (error()) { <p class="partner-money__error" role="alert">{{ error() }}</p> }
        @if (funding() === 'error') {
          <div class="partner-money__error" role="alert">Partnerbedragen konden niet worden geladen.
            <button type="button" class="wk-link" (click)="refresh()">Opnieuw laden</button>
          </div>
        }
        @if (summary(); as summary) {
          <app-segmented variant="ios" class="partner-steps ios-seg--stacked" semantics="tabs"
                         label="Partnerdossier" [options]="sections()" [value]="part()" controls="partner-part"
                         (changed)="part.set($event)" />
          <div id="partner-part" role="tabpanel" [attr.aria-label]="sectionLabel()">
          <div [hidden]="part() !== 'terms'" class="partner-stage">
            <app-partner-advance-schedule [purchaseOrderId]="order().id" [documents]="docs()" (saved)="refresh()" (invoiceCreated)="created($event)" (openInvoice)="open($event)" />
            @if (!plan()?.editing() && canPrepare() && summary.committedAdvanceEur > 0) {
              <div class="fund-option">
                <button type="button" class="btn btn--sm" [disabled]="!canQuote() || loading() || !!plan()?.busy()" (click)="quote.emit()">
                  <app-icon name="document" [size]="16" /> Conceptfacturen voorbereiden
                </button>
                <span>{{ canQuote() ? 'Maak meerdere concepten tegelijk. Er wordt niets verstuurd.' : 'Bereken eerst de kostprijzen van de producten.' }}</span>
              </div>
            }
          </div>

          <section class="money-section partner-stage" [hidden]="part() !== 'receipts'" aria-label="Ontvangsten van de partner">
            @if (!selected()) {
            <h4>Ontvangsten van de partner</h4>
            <div class="partner-money__kpis">
              <div class="received"><small>Voorschotten ontvangen</small><b>{{ summary.receivedAdvanceEur | eur }}</b>@if ((summary.creditNotesEur ?? 0) > 0) { <span class="kpi-sub">Voorschotten gefinancierd {{ summary.invoicedAdvanceEur | eur }} excl. btw na creditnota</span> }</div>
              <div><small>Voorschotten nog open</small><b>{{ summary.openAdvanceEur | eur }}</b></div>
              <div><small>Veiling&shy;afrekeningen open</small><b>{{ summary.openSettlementEur | eur }}</b></div>
              <div><small>Eigen geld ingelegd</small><b>{{ summary.ownExposureEur | eur }}</b></div>
            </div>
            <p class="partner-money__hint">Bedragen incl. btw. Eigen inleg is het verschil tussen de betaalde kosten en de netto-ontvangsten.</p>
            }
            @if (openCreditEur(summary) > 0) { <p class="partner-money__warning"><b>{{ openCreditEur(summary) | eur }} terug te betalen of te verrekenen.</b> @if (openCreditNote(summary); as note) { Open <a [routerLink]="['/sales', note.id]">{{ note.number }}</a> om te verrekenen of een terugbetaling te noteren › } @else { Open de betreffende factuur om een uitgevoerde terugbetaling te noteren. }</p> }
            @if (shortageCard(); as card) {
              <section class="partner-shortage" aria-label="Tekort na ontvangst">
                <div class="partner-shortage__head"><span aria-hidden="true">↩</span>Tekort na ontvangst</div>
                @switch (card.kind) {
                  @case ('credit') {
                    <p>{{ card.missing + card.damaged | num }} stuks minder ontvangen dan gefinancierd ({{ card.missing | num }} ontbreken · {{ card.damaged | num }} beschadigd). Voorschot gefinancierd {{ card.financedEur | eur }} · afgesproken deel na ontvangst {{ card.agreedEur | eur }} ({{ pctLabel(card.pct) }} van {{ card.basisEur | eur }}) · <b>{{ card.overEur | eur }} te veel</b>, excl. btw.</p>
                    @if (card.concept) {
                      <p>Creditnota <a [routerLink]="['/sales', card.concept.id]">{{ card.concept.number }}</a> in concept · <a [routerLink]="['/sales', card.concept.id]">open ›</a></p>
                    } @else {
                      <button class="btn btn--primary" type="button" (click)="creditNote.emit()">Creditnota maken op {{ card.advanceNumber }}</button>
                    }
                  }
                  @case ('not-received') { <p class="muted">Tekorten worden pas na ontvangst berekend.</p> }
                  @case ('settlement') { <p class="muted">De afrekening verrekent het voorschot; maak een creditnota op de afrekening vanuit die factuur.</p> }
                }
              </section>
            }
            @if (hasCreditNotes(summary)) { <p class="partner-money__hint">Creditnota's verlagen het gefinancierde voorschot; de slotfactuur verrekent alleen wat overblijft.</p> }
            @if (!selected() && invoices().length) {
              <label class="invoice-picker"><span>Betaling bij een factuur noteren</span><select class="select" [disabled]="opening()" [value]="invoiceSelection() || ''" (change)="selectInvoice($any($event.target).value)"><option value="">Kies een factuur…</option>@for (doc of invoices(); track doc.id) { <option [value]="doc.id">{{ documentName(doc) }} · {{ statusLabel[doc.status] }} · {{ doc.invoiceTotalEur | eur }}</option> }</select></label>
              <p class="partner-money__hint">Noteer het ontvangen bedrag met datum en tijdstip. De factuur moet daarvoor uitgegeven zijn.</p>
            } @else if (!selected()) { <p class="money-empty">Nog geen factuur voor een ontvangst. <button class="wk-link" type="button" (click)="part.set('terms')">Naar termijnen ›</button></p> }
            @if (opening()) { <p class="partner-money__hint" role="status">Factuurbetalingen laden…</p> }
            @if (selected(); as selectedDoc) { <div class="partner-money__selected" #selectedInvoice tabindex="-1"><header><div><small>Geselecteerde factuur</small><a [routerLink]="['/sales', selectedDoc.order.id]">{{ selectedDoc.order.number || 'Conceptfactuur' }} ›</a></div><button class="btn btn--sm" type="button" (click)="closeInvoice()">Alle ontvangsten</button></header><app-sales-receipts [inContainer]="true" [view]="selectedDoc" (changed)="received($event)" /></div> }
            <div class="partner-money__details">
            @if (summary.payments.length) {
              <details><summary>Betaalhistorie <span>{{ summary.payments.length }}</span></summary><div class="partner-money__trail">@for (payment of summary.payments; track payment.id) { <a [routerLink]="['/sales', payment.salesOrderId]"><b>{{ (payment.amountEur < 0 ? -payment.amountEur : payment.amountEur) | eur }} {{ payment.offsetPaymentId != null ? 'verrekend' : payment.amountEur < 0 ? 'terugbetaald' : 'ontvangen' }}</b><span>{{ payment.orderNumber }} · {{ stamp(payment.receivedAt, payment.timeZone) }}</span><small>{{ payment.reference || 'Geen referentie' }}@if (payment.legacy) { · historische ontvangst }</small></a> }</div></details>
            }
            </div>
          </section>
          <section [hidden]="part() !== 'settlement'" class="money-section partner-stage">
            <h4>Veilingafrekening</h4>
            @if (summary.settlementComplete) {
              <p>De slotafrekening is gemaakt.</p>
            } @else {
              <p class="partner-money__hint">Na de veiling verreken je de voorschotten en de werkelijke kosten met de opbrengst. Kies een deelafrekening of sluit de container af.</p>
            }
            <dl class="fund-balance">
              <div><dt>Ontvangen op afrekeningen</dt><dd>{{ summary.receivedSettlementEur | eur }}</dd></div>
              <div><dt>Nog te ontvangen</dt><dd>{{ summary.openSettlementEur | eur }}</dd></div>
              <div><dt>Resultaat ENROSED <small>excl. btw</small></dt><dd>{{ summary.recognizedProfitEur | eur }}</dd></div>
            </dl>
            @if (summary.settlementInvoiceId; as settlement) {
              <a class="wk-link" [routerLink]="['/sales', settlement]">{{ summary.settlementInvoiceNumber || 'Afrekening bekijken' }} ›</a>
            }
            @if (canAuction() && !summary.settlementComplete) {
              <button type="button" class="btn btn--primary" (click)="auction.emit()">Afrekening voorbereiden</button>
            } @else if (!summary.settlementComplete) {
              <p class="partner-money__hint">Er zijn nog geen berekende productregels voor de afrekening.</p>
            }
            <div class="partner-money__details">
            <details class="partner-money__costs"><summary>Kostprijs &amp; gerealiseerd resultaat</summary><dl><div><dt>{{ summary.costFinalized ? 'Externe containerkost' : 'Verwachte externe containerkost' }}</dt><dd>{{ summary.forecastExternalEur | eur }}</dd></div>@if (advanceBasisEur() != null) { <div><dt>Actueel inkooptotaal incl. aparte kosten</dt><dd>{{ advanceBasisEur() | eur }}</dd></div> }@if (summary.financingBasisEur != null) { <div><dt>{{ summary.financingBasis === 'PURCHASE_TOTAL_WITH_SEPARATE_COSTS' ? 'Opgeslagen inkoopbasis incl. aparte kosten' : 'Opgeslagen financieringsbasis' }}</dt><dd>{{ summary.financingBasisEur | eur }}</dd></div> }<div><dt>Afgesproken financiering</dt><dd>{{ summary.committedAdvanceEur | eur }}</dd></div><div><dt>Uitgereikte voorschotfacturen</dt><dd>{{ summary.invoicedAdvanceEur | eur }}</dd></div><div><dt>Afrekeningen na voorschotten</dt><dd>{{ summary.settlementEur | eur }}</dd></div></dl><p class="partner-money__hint">Deze bedragen zijn excl. btw. Voorschotten zijn financiering; resultaat wordt vastgelegd bij elke uitgegeven veilingafrekening.</p></details>
            </div>
          </section>
          <section [hidden]="part() !== 'documents'" class="money-section partner-stage">
            <header><h4>Documenten van deze partner</h4>
              <button type="button" class="btn btn--sm" (click)="link.emit()"><app-icon name="link" [size]="15" /> Factuur koppelen</button>
            </header>
              <div class="partner-money__docs">@for (doc of summary.documents; track doc.id) {
                @if (doc.docType === 'CREDITNOTA') {
                  <article class="is-credit"><div><a [routerLink]="['/sales', doc.id]">{{ documentName(doc) }}</a><small>Creditnota op {{ creditedNumber(doc, summary) }} · {{ creditStatus(doc) }}</small><b>− {{ absEur(doc.invoiceTotalEur) | eur }} <small>incl. btw</small></b>@if (doc.status !== 'CONCEPT') { <small>{{ offsetOf(doc) | eur }} verrekend · {{ doc.creditEur | eur }} tegoed</small> } @else { <small>Concept · nog niet uitgereikt</small> }</div><a class="btn btn--sm" [routerLink]="['/sales', doc.id]">Tegoed afhandelen</a></article>
                } @else {
                <article><div><a [routerLink]="['/sales', doc.id]">{{ documentName(doc) }}</a><small>{{ doc.purpose === 'PARTNER_SETTLEMENT' ? 'Veilingafrekening' : doc.docType === 'FACTUUR' ? 'Voorschotfactuur' : 'Voorschotofferte' }}@if (doc.status !== 'CONCEPT') { · {{ statusLabel[doc.status] }} }</small>@if (doc.docType === 'FACTUUR') { <b>{{ doc.invoiceTotalEur | eur }} <small>incl. btw</small></b> } @else { <small>Betaalafspraken · afrekening volgt later</small> }@if (doc.docType === 'FACTUUR') { @if (doc.status === 'CONCEPT') { <small>{{ conceptNote(doc) }}</small> } @else { <small>{{ doc.receivedEur | eur }} netto ontvangen · {{ doc.remainingEur | eur }} open</small> } }@if (doc.creditEur > 0) { <small>{{ doc.creditEur | eur }} credit</small> }</div>@if (doc.docType === 'FACTUUR') { <button class="btn btn--sm" type="button" [disabled]="opening()" (click)="open(doc.id)">{{ doc.status === 'CONCEPT' ? 'Concept controleren' : 'Betalingen bekijken' }}</button> }</article>
                }
                @if (documentFor(doc.id); as linked) {
                  <details class="fund-manage"><summary>Koppeling beheren</summary>
                    <button class="partner-unlink" type="button" [attr.aria-label]="'Koppeling met ' + documentName(doc) + ' verwijderen'" (click)="unlink.emit(linked)">Koppeling verwijderen</button>
                  </details>
                }
              } @empty { <p class="partner-money__hint">Nog geen partnerdocumenten gekoppeld.</p> }</div>
            @for (doc of otherDocuments(); track doc.order.id) {
              <div class="fund-option"><a [routerLink]="['/sales', doc.order.id]">{{ doc.order.number || 'Concept' }} · {{ statusLabel[doc.order.status] }}</a>
                <button type="button" class="partner-unlink" (click)="unlink.emit(doc)">Koppeling verwijderen</button>
              </div>
            }
          </section>
          </div>
        } @else if (loading()) { <p class="partner-money__hint">Partnerfinanciering laden…</p> }
      </section>
    }
  `,
  styleUrl: './purchase-partner-money.scss',
  styles: `
    :host{display:block;min-width:0;scroll-margin-top:calc(var(--appbar-h) + 90px)}.partner-money{margin:16px 0;border:1px solid var(--line);border-radius:16px;background:var(--surface);overflow:hidden}
    .partner-money__head{padding:18px;background:var(--rose-soft);border-bottom:1px solid var(--rose-line)}header{display:flex;align-items:center;justify-content:space-between;gap:12px}header>div{min-width:0}.eyebrow{font-size:11px;color:var(--rose-dark);font-weight:700;letter-spacing:.04em}h3{margin:5px 0 0;font-size:19px;overflow-wrap:anywhere}
    .money-section{padding:18px}.money-section+.money-section{border-top:1px solid var(--line)}h4{display:flex;align-items:center;gap:9px;margin:0 0 15px;font-size:15px;font-weight:700}.step{display:inline-grid;place-items:center;flex:none;width:26px;height:26px;border-radius:50%;background:var(--rose-soft);color:var(--rose-dark);font-size:12px}
    .agreement-grid,.partner-money__kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.agreement-grid>div{display:grid;align-content:start;gap:7px;padding:13px;border-radius:12px;background:var(--surface-2)}.agreement-grid small{font-size:12px;line-height:1.4;color:var(--ink-2)}.agreement-grid strong{font-size:25px;line-height:1.15;letter-spacing:-.03em}.agreement-grid b{font-size:13px;overflow-wrap:anywhere}.agreement-grid span{font-size:12px;line-height:1.5;color:var(--muted)}
    .partner-money__hint{font-size:12px;line-height:1.6;color:var(--muted);margin:12px 0 0}.partner-money__kpis>div{display:grid;gap:7px;padding:12px;border:1px solid var(--line);border-radius:10px}.partner-money__kpis .received{border-color:var(--rose-line);background:var(--rose-soft)}.partner-money__kpis small{font-size:12px;line-height:1.4;color:var(--ink-2)}.partner-money__kpis b{font-size:17px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .invoice-picker{display:grid;gap:7px;margin-top:20px;font-size:13px;font-weight:650}.invoice-picker select{min-width:0;width:100%;min-height:46px;font-size:14px}.money-empty{margin:16px 0 0;padding:12px;border-left:3px solid var(--rose-line);font-size:13px;line-height:1.6;color:var(--ink-2);background:var(--surface-2)}
    .partner-money__details{padding:0 18px 6px}.partner-money__details>details{border-top:1px solid var(--line)}summary{min-height:48px;padding:14px 0;font-size:13px;font-weight:650;cursor:pointer}summary>span{margin-left:6px;padding:2px 7px;border-radius:6px;background:var(--surface-2);color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
    .partner-money__costs dl{display:grid;gap:12px;margin:8px 0}.partner-money__costs dl>div{display:flex;justify-content:space-between;gap:14px;font-size:12px;line-height:1.5}.partner-money__costs dt{color:var(--muted)}dd{margin:0;font-weight:650;white-space:nowrap}
    .partner-money__docs article{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:13px 0;border-top:1px solid var(--line)}.partner-money__docs article:first-child{border-top:0}.partner-money__docs article>div{display:grid;gap:6px;min-width:0}.partner-money__docs a{font-size:14px;font-weight:650;overflow-wrap:anywhere;color:var(--rose-dark)}.partner-money__docs small{font-size:12px;color:var(--muted);font-weight:400}.partner-money__docs b{font-size:14px}
    .partner-money__warning,.partner-money__error{padding:12px;margin:14px 0;border-radius:10px;background:var(--warn-soft);font-size:13px;line-height:1.6}.partner-money__error{color:var(--danger)}.partner-money__trail{display:grid;gap:14px;padding-bottom:14px}.partner-money__trail a{display:grid;gap:5px;color:inherit;text-decoration:none;font-size:13px}.partner-money__trail span,.partner-money__trail small{font-size:12px;color:var(--muted);overflow-wrap:anywhere}.partner-money__selected{margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}.partner-money__selected header>div{display:grid;gap:5px}.partner-money__selected header small{font-size:12px;color:var(--muted)}.partner-money__selected header b{font-size:15px;overflow-wrap:anywhere}
    .btn{min-height:44px;white-space:normal}select:focus-visible,summary:focus-visible{outline:2px solid var(--rose-dark);outline-offset:3px}
    @media(max-width:359px){.partner-money__kpis{grid-template-columns:1fr}.partner-money__kpis>div{grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}.partner-money__kpis b{white-space:nowrap}}
    @media(max-width:420px){.partner-money__head,.money-section{padding:14px}.agreement-grid{grid-template-columns:1fr}.agreement-grid>div{grid-template-columns:minmax(0,1fr) auto;column-gap:12px}.agreement-grid small,.agreement-grid b{grid-column:1}.agreement-grid strong{grid-column:2;grid-row:1/3;align-self:center}.agreement-grid span{grid-column:1/-1}.partner-money__kpis{gap:8px}.partner-money__kpis b{font-size:15px}.partner-money__kpis>div{padding:10px}.invoice-picker select{font-size:16px}.partner-money__details{padding:0 14px 6px}.partner-money__costs dl>div{flex-wrap:wrap;gap:3px}.partner-money__costs dd{margin-left:auto}}
  `,
})
export class PurchasePartnerPayments {
  readonly order = input.required<PurchaseOrder>();
  readonly pctLabel = pctLabel;
  readonly docs = input<SalesOrderView[]>([]);
  readonly advanceBasisEur = input<number | null>(null);
  readonly changed = output<void>();
  readonly quote = output<void>();
  /** Lead seam: the host mounts app-sales-credit-note-sheet in partner mode on this. */
  readonly creditNote = output<void>();
  readonly summary = signal<PartnerFinancing | null>(null);
  /** Over-financing after a short receipt: the 'Tekort na ontvangst' card. Read-only, best effort. */
  readonly proposal = signal<PartnerCreditProposal | null>(null);
  readonly invoices = computed(() => this.summary()?.documents.filter(doc => doc.docType === 'FACTUUR') ?? []);
  readonly shortageCard = computed(() => {
    const proposal = this.proposal();
    const summary = this.summary();
    if (!proposal || !summary) return null;
    if (proposal.settlementExists) return { kind: 'settlement' as const };
    if (!proposal.received) return { kind: 'not-received' as const };
    if (!(proposal.overFinancingEur > 0)) {
      const concept = summary.documents.find((doc) => doc.docType === 'CREDITNOTA' && doc.purpose === 'PARTNER_ADVANCE' && doc.status === 'CONCEPT');
      return concept ? { kind: 'credit' as const, concept, missing: proposal.missingPieces, damaged: proposal.damagedPieces, financedEur: proposal.issuedAdvanceEur - proposal.creditedAdvanceEur,
        agreedEur: proposal.agreedShareEur, pct: proposal.financingPct, basisEur: proposal.actualBasisEur, overEur: proposal.overFinancingEur, advanceNumber: '' } : null;
    }
    const advance = proposal.advances.find((row) => row.invoiceId === proposal.suggestedAdvanceInvoiceId) ?? proposal.advances[0] ?? null;
    const concept = summary.documents.find((doc) => doc.docType === 'CREDITNOTA' && doc.purpose === 'PARTNER_ADVANCE' && doc.status === 'CONCEPT') ?? null;
    return { kind: 'credit' as const, concept, missing: proposal.missingPieces, damaged: proposal.damagedPieces, financedEur: proposal.issuedAdvanceEur - proposal.creditedAdvanceEur,
      agreedEur: proposal.agreedShareEur, pct: proposal.financingPct, basisEur: proposal.actualBasisEur, overEur: proposal.overFinancingEur, advanceNumber: advance?.number ?? 'het voorschot' };
  });
  hasCreditNotes(summary: PartnerFinancing): boolean { return summary.documents.some((doc) => doc.docType === 'CREDITNOTA'); }
  /** The live credit note with an open tegoed; a cancelled one keeps creditEur on the server but counts nowhere. */
  openCreditNote(summary: PartnerFinancing): PartnerFinancingDocument | null {
    return summary.documents.find((doc) => doc.docType === 'CREDITNOTA' && doc.creditEur > 0 && !['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(doc.status)) ?? null;
  }
  /** The container's credit, less the tegoeden of dead credit notes the summary still carries. */
  openCreditEur(summary: PartnerFinancing): number {
    const lapsed = summary.documents.filter((doc) => doc.docType === 'CREDITNOTA' && ['CONCEPT', 'GEANNULEERD', 'AFGEWEZEN', 'VERLOPEN'].includes(doc.status)).reduce((sum, doc) => sum + Math.max(0, doc.creditEur), 0);
    return Math.round(Math.max(0, summary.creditEur - lapsed) * 100) / 100;
  }
  creditedNumber(doc: PartnerFinancingDocument, summary: PartnerFinancing): string { return summary.documents.find((item) => item.id === doc.creditedInvoiceId)?.number ?? 'factuur'; }
  creditStatus(doc: PartnerFinancingDocument): string { return creditNoteStatusLabel({ order: { status: doc.status }, paymentSummary: doc.status === 'CONCEPT' ? null : { status: doc.creditEur > 0 ? 'CREDIT' : 'PAID', creditEur: doc.creditEur } } as Parameters<typeof creditNoteStatusLabel>[0]).label; }
  absEur(value: number): number { return Math.abs(value); }
  /** What the container's payment rows say was offset on this credit note. */
  offsetOf(doc: PartnerFinancingDocument): number {
    return Math.round((this.summary()?.payments ?? []).filter((row) => row.salesOrderId === doc.id && row.offsetPaymentId != null).reduce((sum, row) => sum + Math.abs(row.amountEur), 0) * 100) / 100;
  }
  readonly statusLabel = STATUS_LABEL;
  readonly selected = signal<SalesOrderView | null>(null);
  readonly invoiceSelection = signal<number | null>(null);
  readonly funding = input.required<PartnerFinancing | null | 'loading' | 'error'>();
  readonly canQuote = input(true);
  readonly canAuction = input(false);
  readonly auction = output<void>();
  readonly link = output<void>();
  readonly unlink = output<SalesOrderView>();
  readonly loading = computed(() => this.funding() === 'loading');
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly startPart = computed(() => {
    const params = this.params();
    const part = params.get('tab') === 'partner' ? params.get('partnerView') : null;
    return part === 'settlement' || part === 'receipts' || part === 'documents' ? part : 'terms';
  });
  readonly part = signal('terms');
  readonly sections = computed<SegmentOption[]>(() => [
    { id: 'terms', label: 'Termijnen', icon: 'calendar', dot: this.plan()?.editing() ? 'warn' : null },
    { id: 'receipts', label: 'Ontvangsten', icon: 'arrow-in', dot: (this.summary()?.totalOpenEur ?? 0) > 0 || this.shortageCard()?.kind === 'credit' ? 'warn' : null },
    { id: 'settlement', label: 'Afrekening', icon: 'exchange' },
    { id: 'documents', label: 'Documenten', icon: 'folder' },
  ]);
  readonly sectionLabel = computed(() => this.sections().find(s => s.id === this.part())?.label);
  readonly canPrepare = computed(() => {
    const plan = this.plan()?.schedule();
    return !!plan && !plan.invoicingBlocked && !plan.reservedOutsideScheduleEur && (!plan.rows.length || plan.rows.filter(row => row.invoiceId == null).length > 1);
  });
  readonly planning = computed(() => this.plan()?.editing() || this.plan()?.busy());
  documentName(doc: PartnerFinancingDocument): string {
    if (doc.number) return doc.number;
    if (doc.docType === 'CREDITNOTA') return 'Conceptcreditnota';
    const term = this.plan()?.schedule()?.rows.find(row => row.invoiceId === doc.id);
    return term?.label || (doc.purpose === 'PARTNER_SETTLEMENT' ? 'Conceptafrekening' : doc.docType === 'FACTUUR' ? 'Conceptfactuur' : 'Conceptofferte');
  }
  documentFor(id: number): SalesOrderView | undefined { return this.docs().find(d => d.order.id === id); }
  readonly otherDocuments = computed(() => {
    const ids = new Set(this.summary()?.documents.map(d => d.id));
    return this.docs().filter(d => !ids.has(d.order.id));
  });
  readonly opening = signal(false);
  readonly error = signal('');
  private readonly sourcing = inject(SourcingApi);
  private readonly sales = inject(SalesApi);
  private readonly selectedInvoice = viewChild<ElementRef<HTMLElement>>('selectedInvoice');
  readonly plan = viewChild(PartnerAdvanceSchedule);
  /** What the plan says about each term's concept: reopened or never issued only when the server says so. */
  private readonly conceptNotes = computed(() => new Map((this.plan()?.schedule()?.rows ?? []).flatMap((row) =>
    row.invoiceId == null ? [] : [[row.invoiceId, scheduleConceptNote({ ...row, invoiceStatus: 'CONCEPT' }, false)] as const])));
  /** A concept in the document list: the plan's note for a term, else just 'Concept' (it may have been issued and reopened). */
  conceptNote(doc: PartnerFinancingDocument): string { return this.conceptNotes().get(doc.id) ?? 'Concept'; }
  private version = 0;
  private invoiceVersion = 0;
  private readonly partnerKey = computed(() => this.order().id + '/' + this.order().partnerCustomerId);
  constructor() {
    effect(() => {
      this.partnerKey();
      this.closeInvoice();
      this.summary.set(null);
      this.proposal.set(null);
      this.error.set('');
    });
    effect(() => { this.partnerKey(); this.part.set(this.startPart()); });
    // The parent already owns the figures used by the nacalculatie. Use
    // that same response for receipts, including after a credit or a save.
    effect(() => {
      const summary = this.funding();
      const id = this.order().id;
      if (summary === 'error' || summary === null) this.summary.set(null);
      if (!summary || typeof summary === 'string' || summary.purchaseOrderId !== id ||
          summary.partnerCustomerId !== this.order().partnerCustomerId) return;
      this.summary.set(summary);
    });
    effect(() => {
      const summary = this.summary();
      const version = ++this.version;
      if (!summary) return;
      void this.sourcing.partnerCreditProposal(summary.purchaseOrderId).then(proposal => {
        if (version === this.version) this.proposal.set(proposal);
      }).catch(() => { if (version === this.version) this.proposal.set(null); });
    });
  }
  selectInvoice(value: string): void { if (value) void this.open(Number(value)); else this.closeInvoice(); }
  closeInvoice(): void { this.invoiceVersion++; this.opening.set(false); this.selected.set(null); this.invoiceSelection.set(null); }
  async open(id: number): Promise<void> {
    if (this.opening()) return;
    const version = ++this.invoiceVersion;
    this.part.set('receipts');
    this.invoiceSelection.set(id); this.selected.set(null);
    this.opening.set(true); this.error.set('');
    try {
      const document = await this.sales.order(id);
      if (version !== this.invoiceVersion) return;
      this.selected.set(document);
      if (this.part() === 'receipts') this.focusSelected();
    }
    catch (failure: unknown) { if (version !== this.invoiceVersion) return; this.invoiceSelection.set(null); this.error.set(messageOf(failure, 'Factuurbetalingen laden mislukt')); }
    finally { if (version === this.invoiceVersion) this.opening.set(false); }
  }
  received(view: SalesOrderView): void { this.invoiceSelection.set(view.order.id); this.selected.set(view); this.changed.emit(); }
  created(view: SalesOrderView): void { this.part.set('receipts'); this.received(view); this.focusSelected(); }
  private focusSelected(): void { requestAnimationFrame(() => { const target = this.selectedInvoice()?.nativeElement; target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' }); target?.focus({ preventScroll: true }); }); }
  refresh(): void { this.changed.emit(); }
  stamp(instant: string, timeZone: string): string { try { return new Intl.DateTimeFormat('nl-BE', { timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(instant)); } catch { return instant; } }
}
