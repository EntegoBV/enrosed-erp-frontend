import { salesStockGuide } from '../../core/api/sales-stock-guide';
import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthImage } from '../../core/api/auth-image';
import type { Country, PricedLine, SalesOrderView } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import type { RegisterPreview } from '../../shared/order-register';
import { CbmPipe, DateNlPipe, EurPipe, NumPipe, WeekNlPipe } from '../../shared/pipes';
import { QuantityPipe } from '../../shared/quantity.pipe';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { carrierNoun, carrierWords } from './pallet-calculator-model';
import { shippedPallets } from './pallet-stack';
import { customerCanStillChange, fulfillmentStatusOf, statusOf } from './quote-status';
import { REPORT_SHIPPED_LABEL, shipsViaReports } from './report-backed';
import { advanceContentsFor, isAdvanceInvoice } from './sales-advance-contents-state';
import { isAdvanceBillingInvoice } from './sales-advance-billing';
import { isCreditNote } from './sales-credit-note';
import { salesLineUnavailable } from './sales-line-availability';
import { isServiceTreatment } from './sales-vat-choice-state';

/**
 * Read the selected register row, including its saved delivery and any
 * frozen container contents. Switching orders never requests a catalogue
 * or recalculates a document. Only visible thumbnails need a separate GET.
 */
@Component({
  selector: 'app-sales-list-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, AuthImage, Icon, Segmented, CbmPipe, DateNlPipe, EurPipe, NumPipe, QuantityPipe, WeekNlPipe],
  host: { role: 'complementary', 'aria-label': 'Verkoopdossier', '[class.on-desk]': 'desk()' },
  template: `
    @let data = row();
    @let order = data.order;
    @let totals = data.priced.totals;
    @let snapshot = contents();
    <header>
      <div><h2>{{ desk() ? customer() : detail().title }}</h2><span>{{ status(data).label }}</span>
        @if (desk()) { <button class="wk-btn wk-btn--ghost wk-btn--sm wk-btn--icon" type="button" aria-label="Zijpaneel sluiten" title="Sluiten (Esc)" (click)="closed.emit()"><app-icon name="close" [size]="15" /></button> }
      </div>
      <p>{{ desk() ? detail().title : customer() }} · {{ order.orderDate | dateNl }}</p>
      <app-segmented [variant]="desk() ? 'desk' : 'ios'" semantics="tabs" label="In dit verkoopdossier" controls="sales-inspection"
                     [options]="tabs()" [value]="tab()" (changed)="tab.set($event)" />
    </header>
    <div #body class="inspection" id="sales-inspection" tabindex="0" role="tabpanel"
         [attr.aria-label]="tab() === 'products' ? tabs()[1].label : tab() === 'delivery' ? 'Levering' : 'Overzicht'">
      @switch (tab()) {
        @case ('products') {
          @if (advance(data)) {
            @if (snapshot) {
              <h3>{{ snapshot.purchaseOrderNumber }}</h3>
              <p>Inhoud van de hele container bij dit voorschot</p>
              @for (line of snapshot.lines; track $index) {
                <div class="fact"><span>{{ line.productName }}<small>{{ line.sku }}</small></span>
                  <b>{{ line.quantity | num }} stuks @if (line.cartons != null) { <small>{{ boxes(line.cartons) }}</small> }</b></div>
              } @empty { <p>Nog geen producten vastgelegd.</p> }
            } @else { <p>De inhoud van deze container is nog niet vastgelegd.</p> }
          } @else {
            @for (line of data.priced.lines; track line) {
              <div class="fact product">
                <span class="thumb" aria-hidden="true">
                  <app-icon name="products" [size]="20" />
                  @if (line.photoUrl; as photo) {
                    <img [appAuthSrc]="photo" appAuthLazy width="50" height="50" decoding="async" alt="" />
                  }
                </span>
                <span><strong>{{ line.description }}</strong><small>{{ line.sku }}</small>
                  @if (unavailable(line)) { <small class="attention">Niet beschikbaar</small> }
                  @else { <small>{{ line.quantity | num }} × {{ line.netUnitPrice | eur: 2 }} · {{ boxes(line.cartons) }}</small> }
                </span>
                <b>{{ line.net | eur: 2 }}</b>
              </div>
            }
            @for (line of data.priced.extraLines ?? []; track $index) {
              <div class="fact"><span>{{ line.description }}<small>{{ line.quantity | quantity }} × {{ line.unitPrice | eur: 2 }}</small></span>
                <b>{{ line.total | eur: 2 }}</b></div>
            }
            @if (!data.priced.lines.length && !data.priced.extraLines?.length) { <p>Nog geen regels toegevoegd.</p> }
          }
        }
        @case ('delivery') {
          @if (advance(data)) {
            @if (snapshot) {
              @let transport = snapshot.delivery;
              <h3>{{ snapshot.purchaseOrderNumber }}</h3>
              <div class="fact"><span>Route</span><b>{{ transport.departurePort || '—' }} → {{ transport.destinationPort || transport.destinationCountry || '—' }}</b></div>
              @if (transport.shippedOn) { <div class="fact"><span>Vertrokken</span><b>{{ transport.shippedOn | dateNl }}</b></div> }
              @if (transport.receivedOn) { <div class="fact"><span>Ontvangen</span><b>{{ transport.receivedOn | dateNl }}</b></div> }
              @else { <div class="fact"><span>Verwachte aankomst</span><b>{{ transport.expectedArrival ? (transport.expectedArrival | dateNl) : 'Nog te bevestigen' }}</b></div> }
              @if (transport.deliveryWeek) { <div class="fact"><span>Leverweek</span><b>{{ transport.deliveryWeek | weekNl: 'short' }}</b></div> }
              @if (snapshot.totals.cartons != null) { <div class="fact"><span>Lading</span><b>{{ boxes(snapshot.totals.cartons) }}</b></div> }
            } @else { <p>De planning van deze container is nog niet vastgelegd.</p> }
          } @else if (noShipment(); as reason) {
            <p>{{ reason }}</p>
          } @else {
            <div class="delivery">
              <app-icon [name]="pickup() ? 'stock' : 'suppliers'" [size]="21" />
              <div><strong>{{ pickup() ? 'Afhalen' : 'Levering' }}@if (country()) { · {{ country() }} }</strong>
                @if (address()) { <small>{{ address() }}</small> }
                @if (data.delivery?.differsFromCustomerRecord) { <small>Wijkt af van het klantadres</small> }
              </div>
            </div>
            @if (fulfillment(data); as state) { <div class="fact"><span>Deellevering {{ data.fulfillment?.part }}</span><b>{{ state.label }}</b></div> }
            @if (order.goodsShippedAt) { <div class="fact"><span>Verzonden</span><b>{{ order.goodsShippedAt | dateNl }}</b></div> }
            @if (order.incoterm) { <div class="fact"><span>Incoterm</span><b>{{ order.incoterm }}</b></div> }
            <div class="fact"><span>Lading</span><b>{{ load() }}<small>{{ totals.cbm | cbm }} · {{ totals.weightKg | num: 1 }} kg</small></b></div>
            @if (!pickup()) {
              <div class="fact"><span>Vracht</span><b>{{ order.freight === 'TE_BEPALEN' || data.priced.validation.freightPricingIssue ? 'Nog te bepalen' : (totals.freight | eur: 2) }}</b></div>
            }
            @if (!order.goodsShippedAt && data.priced.lines.length) {
              <h3>Levertermijn per product</h3>
              @for (line of data.priced.lines; track line) {
                <div class="fact"><span>{{ line.description }}</span>
                  <b [class.attention]="guideLine(line) ? guideLine(line)!.short > 0 : unavailable(line) || (!line.deliveryWeek && !line.deliveryDate && (line.shortfall ?? 0) > 0)">{{ planning(line) }}</b></div>
              }
            }
          }
        }
        @default {
          @for (fact of detail().facts; track fact.label) {
            <div class="fact"><span>{{ fact.label }}</span><b>{{ fact.value }}</b></div>
          }
          @for (notice of detail().attention; track $index) { <p class="attention">{{ notice }}</p> }
        }
      }
    </div>
    <footer>
      <a class="btn" [routerLink]="detail().route" [fragment]="section()">Openen</a>
      @if (!credit(order) || order.status === 'CONCEPT') {
        <a class="btn btn--primary" [routerLink]="['/sales', order.id, 'edit']">{{ order.status === 'CONCEPT' && !webOpen(data) ? 'Bewerken' : 'Beheren' }}</a>
      }
    </footer>
  `,
  styles: `
    :host { min-width: 0; background: var(--surface); border: 1px solid var(--line); font-size: 13px; overflow-wrap: anywhere; }
    header { padding: 14px 14px 0; }
    header > div, footer, .fact, .delivery { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    header div span { font-size: 11px; font-weight: 650; color: var(--rose-dark); background: var(--rose-soft); padding: 6px 9px; border-radius: 20px; }
    h2 { font-size: 18px; letter-spacing: -.025em; line-height: 1.18; min-width: 0; }
    h3 { font-size: 14px; margin: 15px 0 2px; }
    p { margin: 5px 0 10px; line-height: 1.4; color: var(--muted); }
    .inspection { min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 4px 15px 10px; font-variant-numeric: tabular-nums; }
    .inspection:focus-visible { outline: 2px solid var(--rose-dark); outline-offset: -2px; }
    .fact { min-height: 44px; padding: 10px 0; border-bottom: 1px solid var(--line); line-height: 1.35; }
    b { max-width: 61%; font-weight: 610; text-align: right; }
    small { display: block; font-size: 12px; color: var(--muted); font-weight: 480; margin-top: 3px; }
    .product > span:nth-child(2) { flex: 1; min-width: 0; }
    .thumb { display: grid; place-items: center; flex: none; width: 50px; height: 50px; border-radius: 10px; background: var(--surface-2); color: var(--muted); overflow: hidden; }
    .thumb > * { grid-area: 1 / 1; }
    .thumb img { object-fit: contain; background: white; }
    .thumb img:not([src]) { visibility: hidden; }
    .delivery { justify-content: flex-start; margin: 8px 0 2px; padding: 12px; border-radius: 14px; background: var(--rose-soft); color: var(--rose-dark); }
    .delivery app-icon { flex: none; }
    .delivery small { color: var(--ink-2); }
    .attention { color: var(--warn); }
    footer { border-top: 1px solid var(--line); padding: 10px; }
    footer a { flex: 1; min-height: 44px; }

    /* The desk's side panel (styles/order-register.scss, .rg-side): the page's own measures, for a mouse. */
    :host(.on-desk) header { padding: 14px 14px 0 16px; }
    :host(.on-desk) header > div { align-items: flex-start; gap: 8px; }
    :host(.on-desk) h2 { flex: 1; font-size: 15.5px; font-weight: 700; letter-spacing: -.01em; line-height: 1.3; }
    :host(.on-desk) header > div > span { flex: none; padding: 3px 8px; border-radius: 99px; white-space: nowrap; }
    :host(.on-desk) header > div > button { flex: none; margin: -3px -4px 0 0; color: var(--muted); }
    :host(.on-desk) header p { margin: 3px 0 0; font-size: 12px; }
    :host(.on-desk) app-segmented { display: grid; margin: 12px 2px 0 0; }
    :host(.on-desk) .inspection { flex: 1; padding: 6px 16px 12px; }
    :host(.on-desk) .fact { min-height: 0; padding: 8px 0; gap: 14px; }
    :host(.on-desk) .fact:last-child { border-bottom: 0; }
    :host(.on-desk) .fact > span:first-child { color: var(--muted); }
    :host(.on-desk) .fact.product > span:nth-child(2) { color: var(--ink); }
    :host(.on-desk) .fact strong { font-weight: 640; }
    :host(.on-desk) b { max-width: 66%; font-weight: 600; }
    :host(.on-desk) small { margin-top: 1px; }
    :host(.on-desk) .thumb { width: 40px; height: 40px; border-radius: 9px; }
    :host(.on-desk) .thumb img { width: 40px; height: 40px; }
    :host(.on-desk) .inspection > p.attention { margin: 8px 0; padding: 7px 10px; border-radius: 9px; background: color-mix(in srgb, var(--warn) 11%, var(--surface)); font-weight: 600; }
    :host(.on-desk) .attention { color: var(--warn-ink, var(--warn)); }
    :host(.on-desk) footer { gap: 8px; padding: 10px 12px; }
    :host(.on-desk) footer a { min-height: 32px; height: 32px; padding: 0 12px; font-size: 13px; }
  `,
})
export class SalesListPreview {
  readonly stockGuide = salesStockGuide();
  readonly row = input.required<SalesOrderView>();
  readonly detail = input.required<RegisterPreview>();
  readonly customer = input.required<string>();
  readonly countries = input.required<readonly Country[]>();
  /** The side panel of the desk list: smaller controls, and a way to close it. */
  readonly desk = input(false);
  readonly closed = output<void>();
  readonly tab = signal('overview');
  readonly status = statusOf;
  readonly credit = isCreditNote;
  readonly advance = isAdvanceInvoice;
  readonly contents = computed(() => advanceContentsFor(this.row()));
  readonly webOpen = customerCanStillChange;
  readonly unavailable = salesLineUnavailable;
  readonly fulfillment = fulfillmentStatusOf;
  readonly service = computed(() => isServiceTreatment(this.row().priced.totals.vatTreatment));
  readonly noShipment = computed(() => {
    const data = this.row();
    if (isCreditNote(data.order)) return 'Geen levering bij een creditnota.';
    if (isAdvanceBillingInvoice(data)) return 'De levering volgt de offerte bij dit voorschot.';
    if (shipsViaReports(data)) return REPORT_SHIPPED_LABEL;
    return this.service() ? 'Geen levering bij een dienst.' : '';
  });
  readonly tabs = computed<SegmentOption[]>(() => [
    { id: 'overview', label: 'Overzicht' }, { id: 'products', label: this.service() ? 'Regels' : 'Producten' },
    { id: 'delivery', label: 'Levering' },
  ]);
  readonly section = computed(() => this.tab() === 'products' ? 'sales-products'
    : this.tab() === 'delivery' && !this.noShipment() ? 'sales-delivery' : undefined);
  readonly pickup = computed(() => this.row().delivery?.fulfillment === 'PICKUP' || this.row().order.freightPricingStrategy === 'PICKUP');
  readonly country = computed(() => {
    const code = this.row().delivery?.countryCode || this.row().order.countryCode;
    return this.countries().find(c => c.code === code)?.name ?? code;
  });
  readonly address = computed(() => {
    const d = this.row().delivery;
    if (!d) return '';
    return (this.pickup() ? [d.pickupLabel, d.pickupAddress] : [d.address, [d.postalCode, d.city].filter(Boolean).join(' ')]).filter(Boolean).join(' · ');
  });
  readonly load = computed(() => {
    const { order, priced } = this.row();
    const cartons = this.boxes(priced.totals.cartons);
    if (order.loadMode === 'LOOSE_CARTONS') return cartons;
    const count = shippedPallets(priced.totals);
    return count + ' ' + carrierNoun(count, carrierWords(order.palletProfile)) + ' · ' + cartons;
  });
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  constructor() {
    afterRenderEffect(() => {
      this.row();
      this.tab();
      this.body().nativeElement.scrollTop = 0;
    });
  }
  boxes(n: number): string { return new NumPipe().transform(n) + (n === 1 ? ' doos' : ' dozen'); }
  guideLine(line: PricedLine) {
    const order = this.row().order;
    return order.goodsShippedAt || isCreditNote(order) ? null : this.stockGuide.line(line);
  }
  planning(line: PricedLine): string {
    const temp = this.guideLine(line);
    if (temp) return temp.label;
    if (salesLineUnavailable(line)) return 'Niet beschikbaar';
    if (line.deliveryWeek) return new WeekNlPipe().transform(line.deliveryWeek, 'short');
    if (line.deliveryDate) return new DateNlPipe().transform(line.deliveryDate);
    if (this.row().order.deliveryTerms === 'TE_BEPALEN') return 'Nog te bepalen';
    if (!line.inventoryKnown) return 'Voorraad onbevestigd';
    if (line.shortfall) return new NumPipe().transform(line.shortfall) + ' tekort';
    return line.inStock ? 'Op voorraad' : 'Volgens afspraak';
  }
}
