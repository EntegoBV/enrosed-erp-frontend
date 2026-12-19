import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { CustomerPicker } from '../../../shared/customer-picker';
import { Sheet } from '../../../shared/ui';
import { SalesApi } from '../../../core/api/sales-api';
import { messageOf } from '../../../core/api/errors';
import type { Customer, SalesOrderView } from '../../../core/api/models';
import { pickedArticles, type PickTool, type ScanInput, type ScanLine, type ScanState } from './pallet-scan-model';

@Component({
  selector: 'app-pick-tool-sheet',
  imports: [Sheet, CustomerPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sheet [title]="titles[mode()]" variant="ios" (closed)="cancelled.emit()">
      <div body class="pick-tool">
        @if (data().session; as session) {
          <div class="summary">
            <b>{{ session.title }}</b>
            <span>{{ session.scanned }} {{ session.scanned === 1 ? 'doos' : 'dozen' }} · {{ session.pieces }} stuks</span>
          </div>
          @switch (mode()) {
            @case ('name') {
              <form (submit)="$event.preventDefault(); submit('NAME')">
                <label for="pick-title">Naam</label>
                <input id="pick-title" [value]="text()" (input)="text.set($any($event.target).value)" maxlength="96" placeholder="Bijvoorbeeld Winkel Noord" data-initial-focus />
                <button [disabled]="!text().trim()">Naam bewaren</button>
              </form>
            }
            @case ('article') {
              <form (submit)="$event.preventDefault(); find()">
                <label for="pick-code">Artikelcode</label>
                <input id="pick-code" [value]="text()" (input)="text.set($any($event.target).value); box.set(null)" maxlength="120" autocapitalize="characters" data-initial-focus />
                <button [disabled]="!text().trim() || loading()">{{ loading() ? 'Zoeken…' : 'Artikel zoeken' }}</button>
              </form>
              @if (box(); as item) {
                <div class="summary"><b>{{ item.name }}</b><span>{{ item.sku }} · {{ item.perCarton }} stuks per omdoos</span></div>
                <button type="button" (click)="submit('MANUAL')">Eén doos toevoegen</button>
              }
              @if (problem()) { <span role="alert">{{ problem() }}</span> }
            }
            @case ('order') {
              <div class="choice">
                <label for="pick-customer">Klant</label>
                <app-customer-picker buttonId="pick-customer" [customers]="customers()" [value]="customer()"
                                     (changed)="customer.set($event); target.set(null)" />
              </div>
              @if (drafts().length) {
                <div class="choice">
                  <label for="pick-draft">Order</label>
                  <select id="pick-draft" [value]="target() || ''" (change)="target.set(+$any($event.target).value || null)">
                    <option value="">Nieuw concept</option>
                    @for (draft of drafts(); track draft.order.id) {
                      <option [value]="draft.order.id">{{ draft.order.number || '#' + draft.order.id }} · leeg concept</option>
                    }
                  </select>
                </div>
              }
              <p>De artikelen en gevulde pallets komen op de conceptofferte. De telling blijft bewaard. Er wordt niets verzonden.</p>
              <button type="button" [disabled]="!customer()" (click)="submit('ORDER')">
                {{ target() ? 'Aan concept koppelen' : 'Nieuwe order maken' }}
              </button>
            }
          }
          @if (mode() === 'order' || mode() === 'overview') {
            @if (summary().length) {
              <section class="summary">
                <b>Totaal per artikel</b>
                @for (line of summary(); track line.productId) {
                  <div class="item"><div><strong>{{ line.name }}</strong><small>{{ line.sku }} · {{ line.scanned }} × {{ line.perCarton }}</small></div>
                    <b>{{ line.scanned * line.perCarton }} stuks</b></div>
                }
              </section>
            }
            @for (unit of data().units; track unit.position) {
              @if (unit.lines.length) {
                <section>
                  <b>{{ unit.label }} · {{ unit.lines.length === 1 && unit.lines[0].scanned === 1 ? '1 doos' : cartons(unit.lines) + ' dozen' }}</b>
                  @for (line of unit.lines; track line.productId) {
                    <div class="item"><div><strong>{{ line.name }}</strong><small>{{ line.sku }}</small></div><b>{{ line.scanned }} × {{ line.perCarton }}</b></div>
                  }
                </section>
              }
            }
          }
        }
      </div>
    </app-sheet>
  `,
  styles: `
    :host {display:contents}
    .pick-tool, form, .choice, .item > div, .summary {display:grid;min-width:0;gap:6px;grid-template-columns:minmax(0,1fr)}
    .pick-tool {padding:2px 16px 16px;gap:14px;color:var(--ink);font:15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
    label {font-size:13px;font-weight:650}
    p, small, .summary span {margin:0;color:var(--muted)}
    .summary, section {border-radius:16px;padding:13px;background:var(--surface-2);gap:3px;overflow-wrap:anywhere}
    input, select, button {box-sizing:border-box;min-width:0;min-height:46px;border:1px solid var(--line);border-radius:14px;padding:7px 12px;background:var(--surface);color:var(--ink);font:inherit;font-size:16px}
    button {border:none;border-radius:26px;background:var(--brand);color:white;cursor:pointer;font-weight:650}
    button:disabled {opacity:.5;cursor:default}
    .item {display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid var(--line)}
    .item > div {gap:0}
    .item > b {white-space:nowrap}
    [role=alert]{color:var(--danger)}
  `,
})
export class PickToolSheet implements OnInit {
  readonly mode = input.required<PickTool>();
  readonly data = input.required<ScanState>();
  readonly position = input.required<number>();
  readonly customers = input.required<readonly Customer[]>();
  readonly orders = input.required<readonly SalesOrderView[]>();
  readonly cancelled = output<void>();
  readonly confirmed = output<ScanInput>();
  private readonly api = inject(SalesApi);
  readonly titles = { name:'Naam van de sessie', order:'Telling koppelen', article:'Via artikelcode', overview:'Alle pallets' };
  readonly customer = signal<number | null>(null);
  readonly target = signal<number | null>(null);
  readonly loading = signal(false);
  readonly problem = signal('');
  readonly text = signal('');
  readonly box = signal<ScanLine | null>(null);
  readonly summary = computed(() => {
    const loaded = this.data().units.filter(u => u.lines.length);
    return loaded.length > 1 ? pickedArticles(loaded) : [];
  });
  readonly drafts = computed(() => this.customer() ? this.orders().filter(({order:o,webOrder}) =>
    o.customerId === this.customer() && o.status === 'CONCEPT' && o.docType === 'OFFERTE' &&
    !o.archivedAt && !o.sentAt && !o.goodsShippedAt && !webOrder && o.loadMode !== 'LOOSE_CARTONS' &&
    o.palletProfile !== 'DEENSE_KAR' && (o.salesChannel || 'DIRECT') === 'DIRECT' && (o.purpose || 'STANDARD') === 'STANDARD' &&
    !o.lines?.length && !o.extraLines?.length && !o.pallets?.length) : []);
  ngOnInit(): void { if (this.mode() === 'name') this.text.set(this.data().number); }
  cartons(lines: ScanLine[]): number { return lines.reduce((sum,line) => sum + line.scanned, 0); }
  async find(): Promise<void> {
    const sku = this.text().trim();
    if (!sku || this.loading()) return;
    this.loading.set(true); this.problem.set(''); this.box.set(null);
    try {
      const box = await this.api.pickArticle(sku);
      if (sku === this.text().trim()) this.box.set(box);
    } catch (e) { this.problem.set(messageOf(e, 'Dit artikel is niet gevonden.')); }
    finally { this.loading.set(false); }
  }
  submit(action: 'ORDER' | 'NAME' | 'MANUAL'): void {
    const data = this.data(), box = this.box();
    if (action === 'ORDER' && !this.customer() || action === 'NAME' && !this.text().trim() || action === 'MANUAL' && !box) return;
    this.confirmed.emit({
      requestId: crypto.randomUUID(), action, planId: data.planId, round: data.round, free: true, base: data.revision,
      productId: box?.productId ?? 0, position: box ? this.position() : 0, confirmedPieces: box?.perCarton,
      title: action === 'NAME' ? this.text().trim() : undefined,
      customerId: this.customer() ?? undefined, targetOrderId: this.target() ?? undefined,
    });
  }
}
