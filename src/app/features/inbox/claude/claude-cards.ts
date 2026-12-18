import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import { messageOf } from '../../../core/api/errors';
import { ChatApi } from '../../../core/api/chat-api';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { InvoiceFinderApi } from '../../../core/api/invoice-finder-api';
import type { DocumentKind, PurchaseOrder } from '../../../core/api/models';
import { SourcingApi } from '../../../core/api/sourcing-api';
import { Ui } from '../../../shared/ui';
import { BillsApi } from '../data/bills-api';
import { money } from '../list/bill-list';
import { MailStore } from '../mail-store';
import { MailIcon } from '../ui/mail-icon';
import { ClaudeDesk, type ClaudeCard } from './claude-desk';
import { billState, shortDay } from './mail-step';

const MAX_PDF = 20 * 1024 * 1024;
const same = (a?: string | null, b?: string | null): boolean => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();

/** The PDFs of a mail, the one named like the invoice first (5.8). */
export function pdfsOf(card: ClaudeCard, files?: InboxAttachment[] | null): InboxAttachment[] {
  const reference = card.step.bill?.reference ?? card.step.reference ?? '';
  const pdfs = (files ?? card.mail.attachments ?? []).filter((file) => !file.inline && file.id > 0 && /\.pdf$/i.test(file.fileName) && (file.sizeBytes ?? 0) <= MAX_PDF);
  const named = (file: InboxAttachment): number => (reference && file.fileName.toUpperCase().includes(reference.toUpperCase()) ? 0
    : /factu|invoice|rechnung|facture/i.test(file.fileName) ? 1 : 2);
  return [...pdfs].sort((a, b) => named(a) - named(b));
}

const STYLES = `
  :host { display: grid; gap: var(--em-sp-12); min-width: 0; color: var(--em-c-ink); font: var(--em-fs-sub)/1.45 var(--em-font); }
  p { margin: 0; }
  .cc__who { display: flex; align-items: baseline; gap: var(--em-sp-12); color: var(--em-c-ink2); }
  .cc__who span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cc__who b { flex: none; color: var(--em-c-ink); font-weight: var(--em-fw-semibold); font-variant-numeric: tabular-nums; }
  .cc__files { display: grid; gap: var(--em-sp-6); margin: 0; padding: 0; list-style: none; }
  .cc__file { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 6px 10px; border: 1px solid var(--em-c-hairline);
    border-radius: var(--em-r-tint); background: var(--em-c-surface); color: var(--em-c-ink); font: inherit; text-align: left; cursor: pointer; }
  .cc__file[aria-pressed='true'] { border-color: var(--em-c-accent); box-shadow: inset 0 0 0 1px var(--em-c-accent); }
  .cc__file span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cc__file .mi-host:first-child { color: var(--em-c-danger); }
  .cc__state { display: flex; align-items: center; gap: var(--em-sp-8); color: var(--em-c-ink2); }
  .cc__state i { flex: none; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--em-c-muted); }
  .cc__state[data-tone='done'] i { border-color: var(--em-c-accent); background: var(--em-c-accent); }
  .cc__state[data-tone='busy'] i { border-style: dotted; }
  .cc__go { display: flex; flex-wrap: wrap; align-items: center; gap: var(--em-sp-8); }
  .cc__go .mu-btn { min-height: 40px; }
  .cc__line { justify-self: start; display: inline-flex; align-items: center; gap: 4px; min-height: 40px; padding: 0; border: 0; background: none;
    color: var(--em-c-accent-deep); font: inherit; cursor: pointer; text-decoration: none; }
  label { display: grid; gap: 4px; color: var(--em-c-ink2); font-size: var(--em-fs-meta); }
  select { min-height: 44px; width: 100%; min-width: 0; padding: 0 10px; border: 1px solid var(--em-c-hairline); border-radius: var(--em-r-tint);
    background: var(--em-c-surface); color: var(--em-c-ink); font: var(--em-fs-sub)/1.3 var(--em-font); }
  .cc__note { color: var(--em-c-ink2); font-size: var(--em-fs-meta); }
  @media (hover: hover) { .cc__file:hover, .cc__line:hover { color: var(--em-c-accent-deep); text-decoration: underline; text-underline-offset: 3px; } }
`;

/**
 * Factuur (ai-ontwerp 5.8): sender, day, amount, the PDF(s), the state from the ERP and the one filled button.
 * No AI: the server's bill (C2) or one lookup in the invoice finder by the number the mail names. Boeken opens Kosten &
 * bank with the PDF by its id (B6); he saves there. Afgehandeld is the tick of Betalingen.
 */
@Component({
  selector: 'app-claude-bill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  styles: STYLES,
  template: `
    <p class="cc__who"><span>{{ who() }}</span>@if (amount(); as money) { <b>{{ money }}</b> }</p>
    @if (pdfs().length) {
      <ul class="cc__files">
        @for (file of pdfs(); track file.id) {
          <li>
            @if (pdfs().length > 1) {
              <button type="button" class="cc__file" [attr.aria-pressed]="file.id === chosen()?.id" (click)="pick.set(file.id)">
                <app-mail-icon name="pdf" [size]="20" /><span>{{ file.fileName }}</span></button>
            } @else {
              <button type="button" class="cc__file" [attr.aria-label]="file.fileName + ' openen'" (click)="desk.host()?.openFile(file)">
                <app-mail-icon name="pdf" [size]="20" /><span>{{ file.fileName }}</span><app-mail-icon name="forward" [size]="16" /></button>
            }
          </li>
        }
      </ul>
    }
    <p class="cc__state" role="status" [attr.data-tone]="tone()"><i aria-hidden="true"></i><span>{{ state() }}</span></p>
    <div class="cc__go">
      @if (erpKey(); as key) {
        <button type="button" class="mu-btn mu-btn--accent" (click)="show(key)">Bekijken</button>
      } @else {
        <button type="button" class="mu-btn mu-btn--accent" [disabled]="checking()" (click)="book()">Boeken</button>
      }
      @if (tickable()) {
        <button type="button" class="mu-btn" [attr.aria-pressed]="done()" [disabled]="ticking()" (click)="tick()">
          <app-mail-icon [name]="done() ? 'tick' : 'check'" [size]="16" />Afgehandeld</button>
      }
    </div>
    @if (erpKey()) { <button type="button" class="cc__line" (click)="book()">Boeken</button> }
    @if (pdfs().length) {
      <button type="button" class="cc__line" (click)="toDossier()">Bij een dossier bewaren<app-mail-icon name="forward" [size]="14" /></button>
    }
  `,
})
export class ClaudeBill {
  readonly card = input.required<ClaudeCard>();
  readonly desk = inject(ClaudeDesk);
  private readonly finder = inject(InvoiceFinderApi);
  private readonly bills = inject(BillsApi);
  private readonly store = inject(MailStore);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);
  private readonly chats = inject(ChatApi);

  /** The invoice's own mail's files when that mail is not among the loaded ones (a reminder opened the card). */
  private readonly fetched = signal<InboxAttachment[] | null>(null);
  readonly pdfs = computed(() => { const own = pdfsOf(this.card()); return own.length ? own : pdfsOf(this.card(), this.fetched()); });
  readonly pick = signal<number | null>(null);
  readonly chosen = computed(() => this.pdfs().find((file) => file.id === this.pick()) ?? this.pdfs()[0] ?? null);
  readonly bill = computed(() => this.card().step.bill);
  readonly reference = computed(() => this.bill()?.reference ?? this.card().step.reference);
  /** As the list writes it ("€ 907,07"). */
  readonly amount = computed(() => money(this.bill()?.amount ?? this.card().step.amount) || null);
  readonly who = computed(() => {
    const mail = this.card().mail;
    return [mail.from?.name?.trim() || mail.from?.email || '', shortDay(mail.sentAt)].filter(Boolean).join(' · ');
  });
  /** The ERP's record found by the number (without the server's bill). */
  private readonly found = signal<{ key: string; paid: boolean } | null>(null);
  readonly checking = signal(false);
  private readonly failed = signal(false);
  /** Ticked here (null: as the server said). */
  private readonly ticked = signal<boolean | null>(null);
  readonly ticking = signal(false);

  readonly done = computed(() => this.ticked() ?? this.bill()?.closedBy === 'DONE');
  readonly tickable = computed(() => !!this.bill() && this.bill()!.closedBy !== 'ERP' && this.store.can('categories'));
  /** The transaction that paid it ("Op de bank", key line:90): no booking yet, so Boeken opens the popup on that transaction. */
  private readonly bankLine = computed(() => Number(/^line:(\d+)$/.exec(this.bill()?.erp?.key ?? '')?.[1]) || null);
  readonly erpKey = computed(() => (this.bankLine() ? null : this.bill()?.erp?.key ?? this.found()?.key ?? null));
  readonly state = computed(() => {
    const bill = this.bill();
    if (bill) {
      const word = billState({ ...bill, closedBy: this.done() ? bill.closedBy ?? 'DONE' : bill.closedBy === 'DONE' ? null : bill.closedBy });
      return word && word !== 'Afgehandeld' ? word : 'Nog niet geboekt';
    }
    if (this.checking()) return 'Factuur nakijken…';
    if (this.failed()) return 'Nakijken lukt nu niet.';
    if (!this.reference()) return 'Nummer niet gelezen. Kijk het na in de pdf.';
    const found = this.found();
    return found ? (found.paid ? 'Betaald' : 'Geboekt') : 'Nog niet geboekt';
  });
  readonly tone = computed(() => (this.checking() ? 'busy' : this.erpKey() ? 'done' : 'open'));

  constructor() {
    /* Without the server's bill: one lookup by the number the mail names (two candidates are no match). */
    effect(() => {
      const card = this.card();
      untracked(() => {
        this.found.set(null);
        this.failed.set(false);
        this.ticked.set(null);
        this.pick.set(null);
        this.fetched.set(null);
        this.fetchOwn(card);
        const reference = card.step.reference;
        if (card.step.bill || !reference) return;
        this.checking.set(true);
        this.finder.list({ direction: 'IN', q: reference, limit: 40 }).then((page) => {
          if (this.card() !== card) return;
          const rows = page.rows.filter((row) => row.direction === 'IN' && same(row.number, reference));
          this.found.set(rows.length === 1 ? { key: rows[0].key, paid: rows[0].status === 'PAID' } : null);
        }, () => { if (this.card() === card) this.failed.set(true); }).finally(() => { if (this.card() === card) this.checking.set(false); });
      });
    });
  }

  /**
   * The invoice's own mail is older than the loaded page (a reminder opened the card): its files from the chat's file
   * list, newest first; the bill's mail, else the newest mail with a PDF named like the invoice.
   */
  private fetchOwn(card: ClaudeCard): void {
    const bill = card.step.bill;
    const reference = (bill?.reference ?? card.step.reference ?? '').toUpperCase();
    const key = this.desk.host()?.chatKey;
    if ((!bill && !reference) || bill?.messageId === card.mail.id || pdfsOf(card).length || !key || !this.store.can('fast')) return;
    void this.chats.chatFiles(key, { limit: 100 }).then((page) => {
      if (this.card() !== card) return;
      const own = bill?.messageId ?? page.items.find((file) => /\.pdf$/i.test(file.fileName) && file.fileName.toUpperCase().includes(reference))?.messageId;
      const files = page.items.filter((file) => file.messageId === own)
        .map((file): InboxAttachment => ({ id: file.id, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes, inline: false }));
      if (files.length) this.fetched.set(files);
    }, () => undefined);
  }

  /** Kosten & bank with the PDF (by its id, B6): the reader fills the form there; he saves. Back returns to this mail. */
  book(): void {
    const file = this.chosen(), line = this.bankLine();
    this.desk.close(false);
    void this.router.navigate(['/costs'], { queryParams: { ...(line ? { view: 'bank', tab: 'movements', line } : { view: 'costs' }), factuur: file?.id ?? null } });
  }

  show(key: string): void {
    this.desk.close(false);
    void this.router.navigate(['/costs'], { queryParams: { view: 'invoices', tab: 'in', doc: key } });
  }

  toDossier(): void {
    const card = this.card();
    this.desk.card({ ...card, kind: 'dossier', mail: { ...card.mail, attachments: this.pdfs() } }, null);
  }

  async tick(): Promise<void> {
    const bill = this.bill();
    if (!bill || this.ticking()) return;
    const done = !this.done();
    this.ticking.set(true);
    this.ticked.set(done);
    try {
      await this.bills.done({ messageIds: [bill.messageId], done });
      void this.store.poll();
    } catch (failure: unknown) {
      this.ticked.set(!done);
      this.ui.toast(messageOf(failure, 'Dat is niet gelukt.'), 'err');
    } finally {
      this.ticking.set(false);
    }
  }
}

const KINDS: readonly { id: DocumentKind; label: string }[] = [
  { id: 'OTHER', label: 'Overig / offerte' }, { id: 'INVOICE', label: 'Factuur transport of inspectie' },
  { id: 'COMMERCIAL_INVOICE', label: 'Factuur leverancier' }, { id: 'PROFORMA_INVOICE', label: 'Proforma' },
  { id: 'BILL_OF_LADING', label: 'Bill of lading' }, { id: 'PACKING_LIST', label: 'Paklijst' }, { id: 'CUSTOMS', label: 'Douane' },
];

/**
 * Bij dossier bewaren (5.3): the PDF, the purchase order and the kind, in the panel. The order list is read once per
 * visit; a reference the mail names picks the one order it fits. Bewaren is his tap; a write is never retried blind.
 */
@Component({
  selector: 'app-claude-dossier',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon, RouterLink],
  styles: STYLES,
  template: `
    @if (pdfs().length > 1) {
      <label>Document
        <select (change)="pick.set(+$any($event.target).value)" [disabled]="busy()">
          @for (file of pdfs(); track file.id) { <option [value]="file.id" [selected]="file.id === chosen()?.id">{{ file.fileName }}</option> }
        </select></label>
    } @else if (chosen(); as file) {
      <button type="button" class="cc__file" [attr.aria-label]="file.fileName + ' openen'" (click)="desk.host()?.openFile(file)">
        <app-mail-icon name="pdf" [size]="20" /><span>{{ file.fileName }}</span><app-mail-icon name="forward" [size]="16" /></button>
    }
    <label>Dossier
      <select (change)="chooseOrder($any($event.target).value)" [disabled]="busy() || !orders()">
        <option value="">{{ orders() ? 'Kies een dossier' : 'Dossiers laden…' }}</option>
        @for (po of orders() ?? []; track po.id) { <option [value]="po.id" [selected]="po.id === order()?.id">{{ po.number }} {{ po.alias || '' }}</option> }
      </select></label>
    <label>Soort
      <select (change)="kind.set($any($event.target).value)" [disabled]="busy()">
        @for (entry of kinds; track entry.id) { <option [value]="entry.id" [selected]="entry.id === kind()">{{ entry.label }}</option> }
      </select></label>
    <div class="cc__go">
      <button type="button" class="mu-btn mu-btn--accent" [disabled]="!order() || !chosen() || busy() || saved().has(key())" (click)="save()">
        {{ order() ? 'Bewaren bij ' + order()!.number : 'Bewaren' }}</button>
    </div>
    @if (note()) { <p class="cc__note" role="status">{{ note() }}</p> }
    @if (order(); as po) {
      <a class="cc__line" [routerLink]="['/purchasing', po.id]" [queryParams]="{ tab: 'dossier' }" (click)="desk.close(false)">Dossier {{ po.number }}<app-mail-icon name="forward" [size]="14" /></a>
    }
  `,
})
export class ClaudeDossier {
  readonly card = input.required<ClaudeCard>();
  readonly desk = inject(ClaudeDesk);
  private readonly sourcing = inject(SourcingApi);
  private readonly inbox = inject(InboxApi);
  private readonly auth = inject(Auth);
  private readonly destroy = inject(DestroyRef);
  private readonly owner = this.auth.user()?.username ?? null;
  readonly kinds = KINDS;

  readonly pdfs = computed(() => pdfsOf(this.card()));
  readonly pick = signal<number | null>(null);
  readonly chosen = computed(() => this.pdfs().find((file) => file.id === this.pick()) ?? this.pdfs()[0] ?? null);
  readonly orders = signal<PurchaseOrder[] | null>(null);
  readonly order = signal<PurchaseOrder | null>(null);
  readonly kind = signal<DocumentKind>('OTHER');
  readonly busy = signal(false);
  readonly note = signal('');
  readonly saved = signal(new Set<string>());
  readonly key = computed(() => `${this.order()?.id}/${this.chosen()?.id}`);

  constructor() {
    effect(() => {
      const file = this.chosen();
      untracked(() => this.kind.set(kindOf(file?.fileName ?? '')));
    });
    void this.loadOrders();
  }

  private active(): boolean {
    return !this.destroy.destroyed && !!this.owner && this.auth.user()?.username === this.owner;
  }

  private async loadOrders(): Promise<void> {
    try {
      const orders = (await this.sourcing.purchaseOrders()).map((row) => row.order).filter((po) => !po.archivedAt && po.id > 0);
      if (!this.active()) return;
      this.orders.set(orders);
      const reference = this.card().step.reference;
      const matches = orders.filter((po) => same(po.number, reference) || same(po.trackingReference, reference));
      if (matches.length === 1) this.order.set(matches[0]);
    } catch {
      if (this.active()) { this.orders.set([]); this.note.set('De dossiers konden niet worden geladen.'); }
    }
  }

  chooseOrder(id: string): void {
    this.order.set(this.orders()?.find((po) => po.id === Number(id)) ?? null);
    this.note.set('');
  }

  async save(): Promise<void> {
    const doc = this.chosen(), po = this.order(), kind = this.kind(), key = this.key();
    if (!doc || !po || this.busy() || this.saved().has(key)) return;
    this.busy.set(true);
    this.note.set('');
    try {
      const bytes = await this.inbox.attachment(doc.id);
      if (bytes.size > MAX_PDF || await bytes.slice(0, 5).text() !== '%PDF-' || !this.active()) throw new Error('pdf');
      const file = new File([bytes], doc.fileName, { type: 'application/pdf' });
      const before = await this.sourcing.documents(po.id);
      if (!this.active() || key !== this.key()) return;
      if (before.some((entry) => same(entry.originalFilename, file.name) && entry.sizeBytes === file.size)) {
        this.note.set('Dit bestand staat al in dit dossier.');
        return;
      }
      /* Never written twice: an unknown outcome is not tried again from here. */
      this.saved.update((keys) => new Set(keys).add(key));
      try {
        await this.sourcing.addDocument(po.id, file, kind, 'Mail · ' + this.card().mail.id, null);
        this.note.set(`Bewaard bij ${po.number}.`);
      } catch {
        this.note.set('Bewaren niet bevestigd. Kijk het dossier na voor je het opnieuw probeert.');
      }
    } catch {
      this.note.set('Het document kon niet worden gelezen.');
    } finally {
      this.busy.set(false);
    }
  }
}

function kindOf(fileName: string): DocumentKind {
  const name = fileName.toLowerCase().replace(/[^a-z]/g, '');
  if (name.includes('billoflading')) return 'BILL_OF_LADING';
  if (name.includes('packinglist') || name.includes('paklijst')) return 'PACKING_LIST';
  if (name.includes('proforma')) return 'PROFORMA_INVOICE';
  if (name.includes('invoice') || name.includes('factuur')) return 'COMMERCIAL_INVOICE';
  return 'OTHER';
}
