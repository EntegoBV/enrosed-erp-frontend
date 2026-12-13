import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import type { ChatMessage } from '../../../core/api/chat-api';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { InvoiceFinderApi, type InvoiceRow } from '../../../core/api/invoice-finder-api';
import type { DocumentKind, PurchaseOrder } from '../../../core/api/models';
import { SourcingApi } from '../../../core/api/sourcing-api';
import { MailInvoice } from '../../finance/mail-invoice';
import type { MailSuggestion } from './mail-suggestion';
import { MailTicaReview } from './mail-tica-review';

const LABELS: Partial<Record<InvoiceRow['status'], string>> = {
  PAID: 'Betaald', PARTIAL: 'Deels betaald', OPEN: 'Open', OVERDUE: 'Vervallen', SETTLED: 'Verrekend',
  NEW: 'Nieuw', HANDLED: 'Verwerkt', CANCELLED: 'Geannuleerd', CONTAINER: 'Bij container', TICA: 'Bij TICA',
};
const EUR = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const equal = (a?: string | null, b?: string) => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();

/** Only mounted when the user asks for an ERP review. A reference is a search term, never a record ID or proof of payment. */
@Component({
  selector: 'app-mail-erp-review',
  imports: [RouterLink, MailTicaReview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (suggestion().kind === 'tica') {
      <app-mail-tica-review [mail]="mail()" />
    } @else if (reviewable()) {
      @if (invoice()) {
        <section>
          <b>Betaling controleren</b>
          @if (suggestion().invoiceReference; as ref) {
            <button type="button" class="mu-btn" (click)="checkInvoice(ref)" [disabled]="busy()">Zoek {{ ref }} in facturen</button>
          }
          @if (bills(); as found) {
            @if (!found.length) { <small>Geen exact factuurnummer bij de gevonden resultaten. Controleer het origineel.</small> }
            @for (bill of found; track bill.key) {
              <a class="record" routerLink="/costs" [queryParams]="{view:'invoices', tab:'in', doc:bill.key}">
                <strong>{{ bill.party.name }} · {{ bill.number }}</strong>
                <span>{{ balance(bill) }}</span>
              </a>
            }
          }
          <a routerLink="/costs" [queryParams]="{view:'invoices',tab:'in',q:suggestion().invoiceReference || null}">Inkomende facturen openen</a>
        </section>
      }
      @if (files().length || suggestion().kind === 'container') {
        <section>
          @if (files().length) {
            <label>Document
              <select [value]="file()?.id" (change)="chooseFile($any($event.target).value)" [disabled]="busy()">
                @for (doc of files(); track doc.id) { <option [value]="doc.id">{{ doc.fileName }}</option> }
              </select>
            </label>
            @if (invoice()) {
              <button type="button" class="mu-btn" (click)="inspect()" [disabled]="busy()">Factuur in Kosten &amp; bank bekijken</button>
              <small>Je neemt de gekozen pdf mee. Als de factuurlezer actief is, leest Claude deze voor een voorstel. Je controleert zelf de boeking.</small>
            }
          }
          @if (!orders()) {
            <button type="button" class="mu-btn" [disabled]="busy()" (click)="loadOrders()">Container zoeken</button>
          } @else {
            <label>Container
              <select [value]="order()?.id ?? ''" (change)="chooseOrder($any($event.target).value)" [disabled]="busy()">
                <option value="">Kies een dossier</option>
                @for (item of orders(); track item.id) {
                  <option [value]="item.id">{{ item.number }} {{ item.alias || '' }}</option>
                }
              </select>
            </label>
            @if (order(); as po) {
              <a [routerLink]="['/purchasing',po.id]" [queryParams]="{tab:'dossier'}">Dossier {{ po.number }} bekijken</a>
              @if (invoice()) {
                <a [routerLink]="['/purchasing',po.id]" [queryParams]="{tab:'betalingen'}">Betalingen bij {{ po.number }}</a>
              }
              @if (file()) {
                <label>Documentsoort
                  <select [value]="kind()" (change)="kind.set($any($event.target).value); confirm.set(false)" [disabled]="busy()">
                    <option value="OTHER">Overig / offerte</option>
                    <option value="INVOICE">Factuur transport of inspectie</option>
                    <option value="COMMERCIAL_INVOICE">Factuur leverancier</option>
                    <option value="PROFORMA_INVOICE">Proforma</option>
                    <option value="BILL_OF_LADING">Bill of lading</option>
                    <option value="PACKING_LIST">Paklijst</option>
                    <option value="CUSTOMS">Douane</option>
                  </select>
                </label>
                @if (!saved().has(key())) {
                  @if (confirm()) {
                    <small>{{ file()?.fileName }} opslaan bij {{ po.number }}? Dit voegt alleen het document toe.</small>
                    <button type="button" class="mu-btn mu-btn--accent" [disabled]="busy()" (click)="attach()">Opslaan bij {{ po.number }}</button>
                    <button type="button" class="mu-btn" [disabled]="busy()" (click)="confirm.set(false)">Annuleren</button>
                  } @else {
                    <button type="button" class="mu-btn" [disabled]="busy()" (click)="confirm.set(true)">Document koppelen…</button>
                  }
                }
              }
            } @else {
              <small>Geen unieke overeenkomst. Kies het juiste dossier zelf.</small>
            }
          }
        </section>
      } @else if (!invoice()) {
        <a routerLink="/purchasing">Inkoop openen</a>
      }
      <small role="status">{{ busy() ? 'Bezig…' : note() }}</small>
    }
  `,
  styles: `
    :host, section, label, .record { display:grid; min-width:0; gap:9px; overflow-wrap:anywhere; }
    section { border-top:1px solid var(--em-c-hairline); padding-block:12px 4px; }
    label { color:var(--em-c-ink2); gap:4px; }
    select, .record { padding:9px; min-height:44px; width:100%; min-width:0; border-radius:12px; font:inherit;
      background:var(--em-c-rail); color:var(--em-c-ink); border:1px solid var(--em-c-hairline); }
    button.mu-btn { white-space:normal; height:auto; min-height:44px; padding-block:8px; }
    a { color:var(--em-c-accent-deep); text-underline-offset:3px; padding-block:6px; }
    .record { gap:3px; text-decoration:none; }
    small, .record span { color:var(--em-c-ink2); font:400 var(--em-fs-meta)/var(--em-lh-meta) var(--em-font); }
    small:empty { display:none; }
  `,
})
export class MailErpReview {
  readonly mail = input.required<ChatMessage>();
  readonly suggestion = input.required<MailSuggestion>();
  private readonly finder = inject(InvoiceFinderApi);
  private readonly inbox = inject(InboxApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly auth = inject(Auth);
  private readonly owner = this.auth.user()?.username;

  readonly invoice = computed(() => this.suggestion().paymentReview);
  readonly reviewable = computed(() => this.mail().direction === 'IN' && (this.invoice() || ['container','freightQuote'].includes(this.suggestion().kind)));
  readonly files = computed(() => (this.mail().attachments ?? []).filter(f => !f.inline && f.id > 0 && /\.pdf$/i.test(f.fileName)
    && (f.sizeBytes ?? 0) <= 20 * 1024 * 1024));
  private readonly fileID = signal<number | null>(null);
  readonly file = computed(() => this.files().find(f => f.id === this.fileID()) ?? this.files()[0]);
  readonly orders = signal<PurchaseOrder[] | null>(null);
  readonly order = signal<PurchaseOrder | null>(null);
  readonly kind = signal<DocumentKind>('OTHER');
  readonly bills = signal<InvoiceRow[] | null>(null);
  readonly busy = signal(false);
  readonly confirm = signal(false);
  readonly note = signal('');
  readonly key = computed(() => this.order()?.id + '/' + this.file()?.id);
  readonly saved = signal(new Set<string>());

  balance(row: InvoiceRow): string {
    const status = LABELS[row.status] ?? 'Controle nodig';
    const due = row.dueDate ? ' · vervaldag ' + row.dueDate : '';
    if (row.openEur == null || !Number.isFinite(row.openEur) || row.kind !== 'INVOICE' ||
        !['OPEN','OVERDUE','PARTIAL'].includes(row.status) || row.openEur <= 0) return status + due;
    return status + ' · ' + EUR.format(row.openEur) + ' open in ERP' + due;
  }

  private active(): boolean {
    return !this.destroy.destroyed && !!this.owner && this.auth.user()?.username === this.owner;
  }

  private async run(job: () => Promise<void>): Promise<void> {
    if (this.busy() || !this.active()) return;
    this.note.set('');
    this.busy.set(true);
    try { await job(); }
    catch { this.note.set('Controle niet gelukt. Controleer het document of probeer opnieuw.'); }
    finally { this.busy.set(false); }
  }

  checkInvoice(reference: string): void {
    void this.run(async () => {
      this.bills.set(null);
      const page = await this.finder.list({ direction:'IN', q:reference, limit:40 });
      this.bills.set(page.rows.filter(row => row.direction === 'IN' && equal(row.number, reference)));
    });
  }

  loadOrders(): void {
    void this.run(async () => {
      const orders = (await this.sourcing.purchaseOrders()).map(row => row.order).filter(po => !po.archivedAt && po.id > 0);
      this.orders.set(orders);
      const ref = this.suggestion().reference;
      const matches = orders.filter(po => equal(po.number,ref) || equal(po.trackingReference,ref));
      this.order.set(matches.length === 1 ? matches[0] : null);
      this.suggestKind();
    });
  }

  private suggestKind(): void {
    const name = this.file()?.fileName.toLowerCase().replace(/[^a-z]/g,'') ?? '';
    if (name.includes('billoflading')) this.kind.set('BILL_OF_LADING');
    else if (name.includes('packinglist') || name.includes('paklijst')) this.kind.set('PACKING_LIST');
    else if (name.includes('proforma')) this.kind.set('PROFORMA_INVOICE');
    else this.kind.set(this.suggestion().kind === 'freightInvoice' && this.files().length === 1 ? 'INVOICE' : 'OTHER');
  }

  chooseFile(id: string): void {
    this.fileID.set(Number(id));
    this.suggestKind();
    this.confirm.set(false);
    this.note.set('');
  }

  chooseOrder(id: string): void {
    this.order.set(this.orders()?.find(x => x.id === Number(id)) ?? null);
    this.confirm.set(false);
    this.note.set('');
  }

  private async download(file: InboxAttachment): Promise<File> {
    const bytes = await this.inbox.attachment(file.id);
    if (bytes.size > 20 * 1024 * 1024 || await bytes.slice(0,5).text() !== '%PDF-' || !this.active()) throw new Error();
    return new File([bytes], file.fileName, {type:'application/pdf'});
  }

  inspect(): void {
    const doc = this.file();
    const owner = this.owner;
    if (!doc || !this.invoice() || !owner) return;
    void this.run(async () => {
      const file = await this.download(doc);
      // Navigation info is transient. No attachment in the URL, history or browser storage.
      if (!await this.router.navigate(['/costs'], {queryParams:{view:'costs'}, info:new MailInvoice(file,owner)})) {
        this.note.set('Kosten & bank kon niet worden geopend.');
      }
    });
  }

  attach(): void {
    const doc = this.file(), po = this.order(), kind = this.kind(), key = this.key();
    if (!doc || !po || !this.confirm() || this.saved().has(key)) return;
    void this.run(async () => {
      this.confirm.set(false);
      const file = await this.download(doc);
      const before = await this.sourcing.documents(po.id);
      if (!this.active() || key !== this.key()) return;
      if (before.some(d => equal(d.originalFilename, file.name) && d.sizeBytes === file.size)) {
        this.note.set('Een bestand met deze naam en grootte staat al in dit dossier.');
        return;
      }
      // Never retry a write with an unknown outcome from this review.
      this.saved.update(keys => new Set(keys).add(key));
      try {
        await this.sourcing.addDocument(po.id,file,kind,'Mail · ' + this.mail().id,null);
        this.note.set('Document opgeslagen bij ' + po.number + '.');
      } catch {
        this.note.set('Opslaan niet bevestigd. Controleer het dossier voor je het opnieuw probeert.');
      }
    });
  }
}
