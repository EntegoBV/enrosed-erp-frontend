import { ChangeDetectionStrategy, Component, TemplateRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { messageOf } from '../../core/api/errors';
import { Customer, PartnerFinancing, PurchaseOrder, PurchaseOrderView, SalesOrderView } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { CustomerPicker } from '../../shared/customer-picker';
import { EurPipe, NumPipe } from '../../shared/pipes';
import { Ui } from '../../shared/ui';
import { PurchasePartnerPayments } from './purchase-partner-payments';
import { Icon } from '../../shared/icon';
import { pctLabel } from './purchase-nacalc-metrics';

/** One partner workspace shared by the purchase desk, reader and editor.
 * Terms and receipts stay mounted when changing sections, so an unfinished
 * schedule survives a return to the product or payment list. */
@Component({
  selector: 'app-purchase-partner-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, PurchasePartnerPayments, Icon, CustomerPicker, FormsModule, RouterLink, EurPipe, NumPipe],
  template: `
    @if (visited()) {
      <section class="co-order" [class.co-order--linked]="on() && !editing()" aria-label="Partnercontainer">
        @if (!inSummary()) { <ng-container [ngTemplateOutlet]="agreement" /> }
        @if (on()) {
          <app-purchase-partner-payments [hidden]="editing()" [order]="order()" [docs]="docs()" [advanceBasisEur]="advanceBasisEur()"
            [funding]="funding()" [canQuote]="canQuote()" [canAuction]="canAuction()"
            (changed)="changed.emit()" (quote)="quote.emit()" (creditNote)="creditNote.emit()" (link)="link.emit()"
            (unlink)="unlink.emit($event)" (auction)="auction.emit()" />
        }
      </section>
    }
    <ng-template #agreement>
        <article class="co-agreement" [class.co-agreement--summary]="inSummary()" [class.co-agreement--edit]="editing()">
          <header>
            <span class="co-mark"><app-icon name="customers" [size]="20" /></span>
            <div>
              <small>{{ on() ? 'Partnerafspraak' : 'Eigen inkoop' }}</small>
              <h2>{{ on() ? (partnerName() || 'Partner van deze container') : 'Geen partner gekoppeld' }}</h2>
            </div>
            @if (on() && !editing()) {
              <button type="button" class="btn btn--sm" (click)="start()" [disabled]="busy() || !!money()?.planning()">
                <app-icon name="pencil" [size]="15" /> Wijzigen
              </button>
            }
          </header>
          @if (money()?.planning()) { <p class="co-copy" role="status">Bewaar of annuleer de termijnen om de afspraak te wijzigen.</p> }
          @if (editing()) {
            <p class="co-copy">Leg vast hoeveel de partner vooraf betaalt en hoe jullie het resultaat verdelen.</p>
          <div class="po-partner__form">
            <div class="field">
              <label for="po-partner-customer">Partner</label>
              @if (customerLoading()) { <p class="hint" role="status">Partners laden…</p> } @else if (partners().length) {
                <app-customer-picker buttonId="po-partner-customer" label="Partner kiezen" placeholder="Kies de partner…"
                                     [customers]="partners()" [value]="draftCustomerId()" (changed)="pickCustomer($event)" />
              } @else if (!customerError()) {
                <p class="hint">Zet ‘Partner’ aan bij de klant om die hier te kunnen kiezen.</p>
              }
            </div>
            <div class="field">
              <span class="label">Deel dat de partner vooraf betaalt</span>
              <div class="po-partner__chips" role="group" aria-label="Totaal gefinancierd deel">
                <button type="button" class="fin-chip" [class.on]="draftCostPct() === 100" [attr.aria-pressed]="draftCostPct() === 100" (click)="draftCostPct.set(100)">100 %</button>
                <button type="button" class="fin-chip" [class.on]="draftCostPct() === 50" [attr.aria-pressed]="draftCostPct() === 50" (click)="draftCostPct.set(50)">50 %</button>
                <button type="button" class="fin-chip" [class.on]="draftCostPct() === 0" [attr.aria-pressed]="draftCostPct() === 0" (click)="draftCostPct.set(0)">0 %</button>
                <span class="po-partner__pct"><input class="input num right" type="number" min="0" max="100" step="0.5" inputmode="decimal" aria-label="Eigen percentage"
                       [ngModel]="draftCostPct()" (ngModelChange)="draftCostPct.set(clamp($event))" /><i>%</i></span>
              </div>
              <span class="hint">Van het inkooptotaal inclusief aparte kosten.@if (advanceBasisEur() != null) { De partner financiert nu <b>{{ advanceBasisEur()! * draftCostPct() / 100 | eur }}</b>. }</span>
            </div>
            <div class="field">
              <label for="po-partner-share">Deel van het veilingresultaat voor ENROSED</label>
              <span class="po-partner__pct"><input class="input num right" id="po-partner-share" type="number" min="0" max="100" step="0.5" inputmode="decimal"
                     [ngModel]="draftSharePct()" (ngModelChange)="draftSharePct.set(clamp($event))" /><i>%</i></span>
              <span class="hint">{{ pctLabel(100 - draftSharePct()) }} voor de partner. Deze verdeling geldt voor het resultaat na de veiling.</span>
            </div>
            <div class="po-partner__actions">
              <button class="btn btn--sm" type="button" [disabled]="busy()" (click)="cancel()">Annuleren</button>
              <button class="btn btn--primary btn--sm" type="button" [disabled]="busy() || customerLoading() || !!customerError() || draftCustomerId() === null" (click)="save()">{{ busy() ? 'Bewaren…' : 'Afspraak bewaren' }}</button>
            </div>
          </div>
          } @else if (!on()) {
            <p class="co-copy">ENROSED betaalt deze container zelf. Als een partner meefinanciert, leg je hier de bijdrage en de verdeling van het veilingresultaat vast.</p>
            <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="start()"><app-icon name="plus" [size]="16" /> Partner kiezen</button>
          } @else {
            <div class="co-figures">
              <div><small>Partner financiert vooraf</small>
                <strong>{{ pctLabel(order().partnerCostPct ?? 100) }}</strong>
                @if (advanceBasisEur() != null) { <span>{{ advanceBasisEur()! * (order().partnerCostPct ?? 100) / 100 | eur }} op de huidige inkoop</span> }
              </div>
              <div><small>Resultaat voor ENROSED</small><strong>{{ pctLabel(order().partnerSharePct ?? 50) }}</strong>
                <span>{{ pctLabel(100 - (order().partnerSharePct ?? 50)) }} voor de partner</span></div>
            </div>
            @if (reported(); as open) {
              <a class="co-report" routerLink="/veilingverkopen">Nog te factureren op de veiling
                <b>{{ open.quantity | num }} {{ open.quantity === 1 ? 'stuk' : 'stuks' }} · {{ open.netEur | eur }} netto ›</b>
              </a>
            }
            <details class="co-manage">
              <summary>Partner beheren</summary>
              @if (!docsReady()) {
                <p>Controleer eerst de gekoppelde documenten.</p>
              } @else if (docs().length) {
                <p>Bij deze afspraak horen nog documenten. Bekijk ze onder Documenten voordat je een koppeling verwijdert.</p>
              } @else {
                <button type="button" class="btn btn--danger" [disabled]="busy() || !!money()?.planning()" (click)="disconnect()">Partner losmaken</button>
              }
            </details>
          }
          @if (customerError()) { <p class="co-error" role="alert">{{ customerError() }} <button type="button" class="wk-link" (click)="loadCustomers()">Opnieuw</button></p> }
        </article>
    </ng-template>
  `,
  styleUrl: './purchase-partner-panel.scss',
})
export class PurchasePartnerPanel {
  private readonly sales = inject(SalesApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly ui = inject(Ui);

  readonly order = input.required<PurchaseOrder>();
  /** The partner's sales documents on this container: quote, invoice, settlement. */
  readonly docs = input<SalesOrderView[]>([]);
  readonly advanceBasisEur = input<number | null>(null);
  /** Whether advance invoices can be made: every line has a landed cost. */
  readonly canQuote = input(true);
  /** Whether the auction statement can be drawn up: the container has costed lines. */
  readonly canAuction = input(false);

  readonly saved = output<PurchaseOrderView>();
  readonly quote = output<void>();
  readonly link = output<void>();
  readonly auction = output<void>();
  readonly changed = output<void>();
  readonly creditNote = output<void>();
  readonly active = input(true);
  readonly docsReady = input.required<boolean>();
  readonly side = input(false);
  readonly agreement = viewChild<TemplateRef<unknown>>('agreement');
  readonly inSummary = computed(() => this.side() && this.on() && !this.editing());
  readonly hasDraft = computed(() => this.editing() || !!this.money()?.planning());
  readonly saving = computed(() => this.busy() || !!this.money()?.plan()?.busy());
  readonly visited = signal(false);
  readonly funding = input<PartnerFinancing | null | 'loading' | 'error'>(null);
  readonly money = viewChild(PurchasePartnerPayments);
  readonly customerError = signal('');
  readonly customerLoading = signal(false);
  readonly unlink = output<SalesOrderView>();

  readonly pctLabel = pctLabel;
  readonly customers = signal<Customer[]>([]);
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly draftCustomerId = signal<number | null>(null);
  readonly draftCostPct = signal(100);
  readonly draftSharePct = signal(50);

  readonly on = computed(() => this.order().partnerCustomerId != null);
  /**
   * Veilingverkopen still to invoice on this container, summed over the lines of partner-settlement-availability
   * (openReportedQuantity / openReportedNetEur); null when there is nothing, on an older backend or when it failed.
   */
  readonly reported = signal<{ quantity: number; netEur: number } | null>(null);
  private availabilityRound = 0;
  readonly partners = computed(() => this.customers().filter((customer) => customer.partner));
  readonly partnerName = computed(() => {
    const id = this.order().partnerCustomerId;
    const fund = this.funding();
    if (fund && typeof fund !== 'string' && fund.purchaseOrderId === this.order().id && fund.partnerCustomerId === id && fund.partnerName) return fund.partnerName;
    return id == null ? '' : this.customers().find((customer) => customer.id === id)?.company ?? '';
  });
  private readonly partnerKey = computed(() => this.order().id + '/' + (this.order().partnerCustomerId ?? ''));

  constructor() {
    effect(() => {
      this.partnerKey();
      this.editing.set(false);
      this.visited.set(untracked(this.active));
    });
    effect(() => { if (this.active()) this.visited.set(true); });
    effect(() => {
      if (!this.visited()) return;
      const id = this.order().id;
      const shouldLoad = this.on() && this.canAuction();
      this.docs();
      untracked(() => void this.loadReported(shouldLoad ? id : null));
    });
  }

  private async loadReported(orderId: number | null): Promise<void> {
    const round = ++this.availabilityRound;
    this.reported.set(null);
    if (orderId === null) return;
    try {
      const available = await this.sourcing.partnerSettlementAvailability(orderId);
      if (round !== this.availabilityRound) return;
      const quantity = available.lines.reduce((sum, line) => sum + (line.openReportedQuantity ?? 0), 0);
      const netEur = Math.round(available.lines.reduce((sum, line) => sum + (line.openReportedNetEur ?? 0), 0) * 100) / 100;
      this.reported.set(quantity !== 0 || netEur !== 0 ? { quantity, netEur } : null);
    } catch {
      /* The line is a pointer, not a figure anything depends on: no line when the call fails. */
      if (round === this.availabilityRound) this.reported.set(null);
    }
  }

  async loadCustomers(): Promise<void> {
    this.customerLoading.set(true);
    this.customerError.set('');
    try { this.customers.set(await this.sales.customers()); }
    catch (error) { this.customerError.set(messageOf(error, 'Partners konden niet worden geladen.')); }
    finally { this.customerLoading.set(false); }
  }

  /** A settlement can return to this very same route. Select the live
   * schedule directly as well, keeping its unsaved draft mounted. */
  showTerms(): void { this.money()?.part.set('terms'); }

  start(): void {
    const order = this.order();
    this.draftCustomerId.set(order.partnerCustomerId ?? null);
    this.draftCostPct.set(order.partnerCostPct ?? 100);
    this.draftSharePct.set(order.partnerSharePct ?? 50);
    this.editing.set(true);
    if (!this.customers().length) void this.loadCustomers();
  }

  disconnect(): void {
    if (!this.on() || !this.docsReady() || this.docs().length || this.busy() || this.money()?.planning()) return;
    const key = this.partnerKey();
    this.ui.confirm({
      title: 'Partner losmaken?',
      message: 'Je verwijdert de partnerafspraak voor deze container. De inkooporder blijft bestaan.',
      confirmLabel: 'Partner losmaken', danger: true,
    }, () => {
      if (key === this.partnerKey() && this.docsReady() && !this.docs().length && !this.money()?.planning()) void this.persist(null, null, null, 'Partner losgemaakt');
    });
  }

  pickCustomer(id: number): void {
    if (id === this.draftCustomerId()) return;
    this.draftCustomerId.set(Number.isFinite(id) ? id : null);
    if (id === this.order().partnerCustomerId) {
      this.draftCostPct.set(this.order().partnerCostPct ?? 100);
      this.draftSharePct.set(this.order().partnerSharePct ?? 50);
      return;
    }
    const customer = this.partners().find((row) => row.id === id);
    if (customer) {
      this.draftCostPct.set(customer.partnerCostPct ?? 100);
      this.draftSharePct.set(customer.partnerSharePct ?? 50);
    }
  }

  clamp(raw: unknown): number {
    const value = Number(String(raw ?? '').replace(',', '.'));
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  }

  cancel(): void { this.editing.set(false); }

  save(): void {
    if (this.draftCustomerId() === null || this.customerLoading() || this.customerError()) return;
    void this.persist(this.draftCustomerId(), this.draftCostPct(), this.draftSharePct(), 'Partnercontainer bewaard');
  }

  private async persist(customerId: number | null, costPct: number | null, sharePct: number | null, message: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const view = await this.sourcing.setPartner(this.order().id, { customerId, costPct, sharePct });
      if (view.order.id !== this.order().id) return;
      this.editing.set(false);
      this.ui.toast(message, 'ok');
      this.saved.emit(view);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Bewaren mislukt'), 'err');
    } finally {
      this.busy.set(false);
    }
  }
}
