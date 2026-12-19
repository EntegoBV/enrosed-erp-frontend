import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Customer, SalesOrderView } from '../../../core/api/models';
import { SalesApi } from '../../../core/api/sales-api';
import { messageOf } from '../../../core/api/errors';
import { Sheet } from '../../../shared/ui';
import type { PickInfo, PickStart } from './pallet-scan-model';
import { PalletScanPanel } from './pallet-scan-panel';

@Component({
  selector: 'app-pick-history',
  imports: [Sheet, PalletScanPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (chosen(); as pick) {
      <app-pallet-scan-panel [orderId]="0" [pick]="pick" [customers]="customers()" [orders]="orders()"
                             (closed)="closed.emit()" (openOrder)="open($event)" (linked)="linked.emit()" />
    } @else {
      <app-sheet title="Scansessies" variant="ios" (closed)="closed.emit()">
        <div body class="picks">
          <div class="tabs" role="group" aria-label="Scansessies">
            @for (tab of tabs; track tab) {
              <button type="button" [attr.aria-pressed]="filter() === tab" (click)="filter.set(tab)">{{ tab }}</button>
            }
          </div>
          <input type="search" placeholder="Naam, klant of order" aria-label="Zoek scansessie" [value]="query()" (input)="query.set($any($event.target).value)" />
          @if (problem()) { <p role="alert">{{ problem() }}</p> }
          @if (loading()) { <p role="status">Sessies ophalen…</p> }
          @else {
            @for (entry of results(); track entry.id) {
              <div class="entry">
                <button class="resume-pick" type="button" (click)="chosen.set({id:entry.id, create:false})" [disabled]="busy()">
                  <strong>{{ entry.title }}</strong>
                  <span>{{ entry.scanned }} {{ entry.scanned === 1 ? 'doos' : 'dozen' }} · {{ entry.pieces }} stuks</span>
                  @if (entry.orderNumber) { <b>{{ entry.orderNumber }} · {{ entry.customer }}</b> }
                  <small>{{ entry.by }} · {{ stamp(entry.at) }}</small>
                </button>
                @if (entry.orderId; as id) {
                  <button type="button" (click)="open(id)">Order ↗</button>
                } @else {
                  <button type="button" [disabled]="busy()" (click)="archive(entry)">{{ entry.archived ? 'Terugzetten' : 'Archiveren' }}</button>
                }
              </div>
            } @empty {
              @if (!problem()) { <p>{{ query() ? 'Geen resultaten.' : 'Geen sessies in deze lijst. De eerste scan wordt automatisch bewaard.' }}</p> }
            }
          }
          <div class="actions">
            <button type="button" [disabled]="loading() || busy()" (click)="load()">Vernieuwen</button>
            <button class="start" type="button" (click)="begin()">Los scannen</button>
          </div>
        </div>
      </app-sheet>
    }
  `,
  styles: `
    :host{display:contents}
    .picks {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:2px 14px 14px;font:15px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink)}
    button {min-height:44px;border:0;background:transparent;color:var(--accent);font:inherit;font-size:14px;font-weight:650;cursor:pointer;border-radius:20px}
    .tabs, .actions, .entry {display:flex;align-items:center;gap:5px}
    .tabs {background:var(--surface-2);border-radius:24px;padding:3px}
    .tabs button,.actions button {flex:1;padding:2px;min-height:40px}
    .tabs button {font-size:13px;color:var(--muted)}
    .tabs button[aria-pressed=true] {background:var(--surface);color:var(--ink);box-shadow:0 1px 5px #210a161a}
    .entry {border-bottom:1px solid var(--line)}
    .resume-pick {display:grid;gap:4px;flex:1;min-width:0;text-align:left;color:var(--ink);padding:8px 4px 14px;overflow-wrap:anywhere;border-radius:12px}
    .resume-pick b {color:var(--ok)}
    .resume-pick strong {font-size:16px}
    .start {background:var(--brand);color:white}
    small,p {color:var(--muted);font-weight:500}
    input {padding:9px 13px;border:1px solid var(--line);border-radius:14px;font:inherit;font-size:16px;min-height:44px;background:var(--surface);color:var(--ink);min-width:0}
    [role=alert]{color:var(--danger)}
  `,
})
export class PickHistory implements OnInit {
  private readonly api = inject(SalesApi);
  private readonly router = inject(Router);
  readonly customers = input.required<readonly Customer[]>();
  readonly orders = input.required<readonly SalesOrderView[]>();
  readonly start = input(false);
  readonly closed = output<void>();
  readonly linked = output<void>();
  readonly tabs = ['Open','Gekoppeld','Archief'];
  readonly chosen = signal<PickStart | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly problem = signal('');
  readonly entries = signal<PickInfo[]>([]);
  readonly filter = signal(this.tabs[0]);
  readonly query = signal('');
  readonly results = computed(() => {
    const term = this.query().trim().toLowerCase();
    return this.entries().filter(s => this.filter() === (s.archived ? 'Archief' : s.orderId ? 'Gekoppeld' : 'Open')
      && [s.title,s.customer,s.orderNumber,s.by].join(' ').toLowerCase().includes(term));
  });
  ngOnInit(): void { if (this.start()) this.begin(); else void this.load(); }
  begin(): void { this.chosen.set({ id:crypto.randomUUID(), create:true }); }
  stamp(at: string): string {
    return new Date(at).toLocaleString('nl-BE', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hour12:false });
  }
  async load(): Promise<void> {
    this.loading.set(true); this.problem.set('');
    try { this.entries.set(await this.api.pickSessions()); }
    catch (e) { this.problem.set(messageOf(e, 'Kan de sessies niet ophalen.')); }
    finally { this.loading.set(false); }
  }
  async archive(entry: PickInfo): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.api.pickSession(entry.id, { action: entry.archived ? 'RESTORE' : 'ARCHIVE', requestId:crypto.randomUUID(), base:entry.revision });
      await this.load();
    } catch (e) {
      await this.load();
      this.problem.set(messageOf(e, 'Controleer de laatste stand.'));
    } finally { this.busy.set(false); }
  }
  async open(id: number): Promise<void> {
    if (await this.router.navigate(['/sales',id])) this.closed.emit();
  }
}
