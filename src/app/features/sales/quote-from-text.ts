import { salesStockGuide } from '../../core/api/sales-stock-guide';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { CatalogApi } from '../../core/api/catalog-api';
import { ChatApi, parseChatKey } from '../../core/api/chat-api';
import { InboxApi, type InboxAttachment } from '../../core/api/inbox-api';
import { SalesApi } from '../../core/api/sales-api';
import { MediaApi } from '../../core/api/media-api';
import { SharedFilesApi } from '../../core/api/shared-files-api';
import { WorkQueue } from '../../core/api/work-queue';
import { ErpAiApi, type ErpOrderLines } from '../../core/api/erp-ai-api';
import type { Category, Customer, Product, ProductFamily, SalesOrderLine, SalesOrderView } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { CustomerPicker } from '../../shared/customer-picker';
import { ErpAiAvailability, erpAiMessage } from '../../shared/erp-ai-availability';
import { Icon } from '../../shared/icon';
import { ProductPicker } from '../../shared/product-picker';
import { Sheet, Ui } from '../../shared/ui';
import { salesNumber } from '../../shared/sales-number';
import { productSalesUnit } from '../products/product-sales-unit';
import { effectiveOrderStep, orderStepNotice, roundToOrderStep, unitsPerOrderStep } from '../products/product-order-step';
import {
  matchCustomer, quoteLines, quoteTextBlock, quoteTextRows, withProduct, type QuoteTextRow,
} from './quote-from-text-model';

/** The one sentence behind "Wat ziet de AI?" (SPEC4). */
const QUOTE_SEES = 'De AI krijgt je tekst of bestand en de productlijst van de catalogus. Je kiest zelf de klant; de offerte blijft een concept.';
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/gif,.pdf,.jpg,.jpeg,.png,.webp,.gif';
const MAX_BYTES = 20 * 1024 * 1024;
/** What the server reads in one go: a longer text it refuses, after 80 lines it stops without a word. */
const MAX_TEXT = 20_000;
const MAX_LINES = 80;
/** The server's own text of a shared file ends here. */
const MAX_SHARED_TEXT = 15_000;

/** A shared file this screen sends as it is: a PDF or a picture (JPG, PNG, WEBP, GIF) of at most 20 MB. */
function readableFile(file: { name: string; contentType: string; sizeBytes: number }): boolean {
  const known = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/i.test(file.contentType) || /\.(pdf|jpe?g|png|webp|gif)$/i.test(file.name);
  return known && file.sizeBytes <= MAX_BYTES;
}
const nl = (value: number): string => value.toLocaleString('nl-BE');

/**
 * "Offerte uit tekst of bestand" (AI in de ERP, 2026-12-11): paste a customer's order or mail, or drop a PDF or photo
 * of an order list; Claude reads the lines and matches them to the catalogue the server sends along. The review shows
 * every line as written beside the product and the quantity in the product's sales unit (quote-from-text-model.ts);
 * "Offerte maken" creates a concept quote for the chosen customer with those lines at his klantprijzen (unit price
 * null) and hands it to the host, which opens it. Nothing goes to the customer.
 */
@Component({
  selector: 'app-quote-from-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CustomerPicker, Sheet, Icon, ProductPicker],
  template: `
    <app-sheet title="Offerte uit tekst" variant="ios" (closed)="close()">
      <div body class="qt">
        @if (step() === 'input') {
          <div class="qt-ai" [class.qt-ai--quiet]="reading() || unavailable()" role="status">
            <p class="qt-ai__head"><app-icon name="auto" [size]="15" />
              <span>@if (reading()) { Bestelling lezen… } @else if (unavailable()) { Lezen met AI kan nu niet. } @else { Plak de bestelling of kies een PDF of foto. De AI zet de lijnen klaar; jij kijkt ze na. }</span></p>
          </div>
          <div class="field">
            <label for="qt-text">Bestelling of mail</label>
            <textarea class="textarea qt-text" id="qt-text" rows="7" maxlength="20000" placeholder="Plak de bestelling of mail"
                      [disabled]="reading()" [value]="text()" (input)="text.set($any($event.target).value)" (paste)="pasted($event)"></textarea>
          </div>
          <div class="qt-drop" [class.qt-drop--over]="dragging()" (dragenter)="dragEnter($event)" (dragover)="dragOver($event)"
               (dragleave)="dragLeave()" (drop)="dropped($event)">
            <input #picker type="file" hidden [accept]="accept" (change)="chosen($event)" />
            @if (file(); as chosenFile) {
              <div class="qt-file">
                <span class="qt-file__icon"><app-icon [name]="isPdf(chosenFile) ? 'pdf' : 'image'" [size]="20" /></span>
                <span class="qt-file__copy"><b>{{ chosenFile.name }}</b><small>{{ size(chosenFile.size) }}</small></span>
                <button class="qt-file__drop" type="button" [disabled]="reading()" [attr.aria-label]="chosenFile.name + ' weghalen'" (click)="file.set(null)"><app-icon name="close" [size]="16" /></button>
              </div>
            } @else {
              <button class="qt-pick" type="button" [disabled]="reading()" (click)="picker.click()">
                <span class="qt-file__icon"><app-icon name="clip" [size]="20" /></span>
                <span class="qt-file__copy"><b>PDF of foto kiezen</b><small>{{ desktop.active() ? 'of sleep hem hierheen · ' : '' }}maximaal 20 MB</small></span>
              </button>
            }
          </div>
          @if (error()) { <p class="qt-error" role="alert">{{ error() }}</p> }
          <details class="qt-about"><summary>Wat ziet de AI?</summary><p>{{ sees }}</p></details>
        } @else if (answer(); as read) {
          <div class="qt-ai" role="status">
            <p class="qt-ai__head"><app-icon name="auto" [size]="15" />
              <span>{{ rows().length === 1 ? '1 lijn' : rows().length + ' lijnen' }} gelezen@if (readFile(); as name) {<span> uit <b>{{ name }}</b></span>} · controleer even</span></p>
            @if (read.notes) { <p class="qt-ai__note">{{ read.notes }}</p> }
            @if (partial()) { <p class="qt-ai__note qt-sub--warn">Misschien is niet alles gelezen: kijk na of de laatste lijnen erbij staan.</p> }
            <details class="qt-about"><summary>Wat ziet de AI?</summary><p>{{ sees }}</p></details>
          </div>

          <div class="field">
            <label class="req" for="qt-customer">Klant</label>
            <app-customer-picker buttonId="qt-customer" [customers]="customers()" [value]="customerId()" [selectedLabel]="selectedCustomerLabel()"
                                 [placeholder]="customers().length ? 'Kies de klant' : 'Klanten laden…'"
                                 [disabled]="!customers().length || !!made()" (changed)="pickCustomer($event)" />
            @if (made(); as quote) { <span class="hint">Offerte {{ salesNumber(quote.order) }} is aangemaakt, nog zonder lijnen.</span> }
            @else if (read.customerName) {
              @if (recognised()) { <span class="hint">Herkend uit “{{ read.customerName }}”.</span> }
              @else if (customerId() === null) { <span class="hint">In de tekst: “{{ read.customerName }}” · niet gevonden, kies zelf.</span> }
            }
          </div>

          @if (!rows().length) {
            <p class="qt-none">Geen productlijnen gevonden in de tekst.</p>
          }
          <div class="qt-rows">
            @for (row of rows(); track row.key) {
              @let product = productOf(row);
              <div class="qt-row" [id]="'qt-row-' + row.key" [class.qt-row--low]="row.line.confidence === 'LOW'" [class.qt-row--off]="!row.keep"
                   [class.qt-row--missing]="!product">
                <button class="qt-tick" type="button" role="checkbox" [attr.aria-checked]="row.keep"
                        [attr.aria-label]="'Meenemen: ' + row.line.text" (click)="toggle(row)">
                  <i aria-hidden="true"><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4"
                     stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.5 3.5L15.5 6" /></svg></i>
                </button>
                <div class="qt-row__main">
                  <p class="qt-said">“{{ row.line.text }}”@if (row.line.confidence === 'LOW') { <span class="qt-low">onzeker</span> }</p>
                  <button class="qt-product" type="button" (click)="pick(row)">
                    @if (product) {
                      <span class="qt-product__copy"><b>{{ product.name }}</b><small>{{ productSub(product) }}</small></span>
                    } @else {
                      <span class="qt-product__copy"><b>Niet gevonden</b><small>kies product of laat weg</small></span>
                    }
                    <app-icon name="chevron-right" [size]="14" />
                  </button>
                  @if (product) {
                    <div class="qt-qty">
                      <input class="input qt-qty__input" type="number" inputmode="numeric" min="1" step="1" [attr.aria-label]="'Aantal ' + unitOf(product)"
                             [value]="row.quantity ?? ''" (input)="setQuantity(row, $any($event.target).value)" />
                      <span class="qt-qty__unit">{{ unitOf(product) }}</span>
                    </div>
                    @if (row.from && !row.typed) { <small class="qt-sub">uit {{ row.from }}</small> }
                    @if (row.unsure && !row.typed) { <small class="qt-sub qt-sub--warn">{{ row.unsure }}</small> }
                    @if (stepNotice(row, product); as notice) { <small class="qt-sub">{{ notice }}</small> }
                  }
                  @if (row.line.note) { <small class="qt-sub">{{ row.line.note }}</small> }
                </div>
              </div>
            }
          </div>
        }
      </div>
      <div foot style="display:contents">
        @if (step() === 'input') {
          <button class="btn" type="button" (click)="close()">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="reading() || unavailable() || (!text().trim() && !file())"
                  [attr.aria-busy]="reading()" (click)="read()">{{ reading() ? 'Lezen…' : 'Lezen' }}</button>
        } @else {
          <button class="btn" type="button" [disabled]="creating()" (click)="back()">Terug</button>
          <button class="btn btn--primary" type="button" [disabled]="creating() || !lines().length" [attr.aria-busy]="creating()"
                  (click)="create()">{{ creating() ? (made() ? 'Toevoegen…' : 'Aanmaken…') : createLabel() }}</button>
        }
      </div>
    </app-sheet>

    @if (pickingFor() !== null) {
      <app-product-picker [guide]="stockGuide" heading="Product kiezen" [products]="pickable()" [categories]="categories()" [families]="families()"
                          [groupByFamily]="true" [preserveSourceOrder]="true" [selectionOnly]="true"
                          (picked)="choose($event.product)" (cancelled)="pickingFor.set(null)" />
    }
  `,
  styles: `
    .qt { display: grid; gap: 12px; min-width: 0; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) { .qt { padding: 0 var(--ios-inset, 16px); } }
    .qt .field { margin: 0; }
    .qt-ai { display: grid; gap: 6px; padding: 10px 12px; border-radius: 12px; font-size: 12.5px; line-height: 1.45; color: var(--ink-2);
      background: color-mix(in srgb, var(--rose-soft, #fbeee9) 70%, transparent); border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 22%, transparent); }
    .qt-ai--quiet { background: transparent; border-style: dashed; color: var(--muted); }
    .qt-ai__head { display: flex; align-items: start; gap: 6px; margin: 0; min-width: 0; overflow-wrap: anywhere; }
    .qt-ai__head app-icon { flex: none; margin-top: 1px; color: var(--rose, currentColor); }
    .qt-ai__note { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
    .qt-about summary { width: max-content; color: var(--muted); font-size: 12px; cursor: pointer; }
    .qt-about p { margin: 4px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    .qt-text { min-height: 150px; resize: vertical; }
    .qt-drop { border-radius: 14px; transition: background .16s; }
    .qt-drop--over { background: var(--rose-soft); outline: 2px dashed var(--rose); outline-offset: 2px; }
    .qt-pick, .qt-file { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 12px; border-radius: 14px;
      color: var(--ink); font: inherit; text-align: left; }
    .qt-pick { border: 1px dashed var(--rose-line); background: var(--surface-2); cursor: pointer; }
    .qt-pick:disabled { opacity: .55; cursor: default; }
    .qt-file { border: 1px solid var(--line); background: var(--surface); }
    .qt-file__icon { display: grid; place-items: center; flex: none; width: 36px; height: 36px; border-radius: 11px; background: var(--rose-soft); color: var(--rose-dark); }
    .qt-file__copy { display: grid; gap: 2px; flex: 1; min-width: 0; }
    .qt-file__copy b { font-size: 13px; overflow-wrap: anywhere; }
    .qt-file__copy small { color: var(--muted); font-size: 11.5px; }
    .qt-file__drop { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border: 0; border-radius: 12px; background: var(--surface-2);
      color: var(--muted); cursor: pointer; }
    .qt-error { margin: 0; color: var(--danger); font-size: 12.5px; overflow-wrap: anywhere; }
    .qt-none { margin: 0; color: var(--muted); font-size: 13px; }
    .qt-rows { display: grid; gap: 8px; min-width: 0; }
    .qt-row { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 14px;
      background: var(--surface); min-width: 0; }
    .qt-row--low { background: color-mix(in srgb, var(--warn-soft, #fdf3e1) 70%, var(--surface)); border-color: color-mix(in srgb, var(--warn, #b7791f) 30%, transparent); }
    .qt-row--missing { border-style: dashed; }
    .qt-row--off .qt-row__main { opacity: .55; }
    .qt-tick { display: grid; place-items: center; width: 28px; height: 28px; margin: -2px 0 0 -2px; padding: 0; border: 0; background: none; cursor: pointer; }
    .qt-tick i { display: grid; place-items: center; width: 20px; height: 20px; border: 1.5px solid var(--muted-2); border-radius: 5px; color: transparent; }
    .qt-tick[aria-checked="true"] i { border-color: var(--action); background: var(--action); color: #fff; }
    .qt-row__main { display: grid; gap: 6px; min-width: 0; }
    .qt-said { margin: 0; color: var(--muted); font-size: 12.5px; line-height: 1.4; overflow-wrap: anywhere; }
    .qt-low { margin-left: 6px; padding: 1px 7px; border-radius: 99px; background: var(--warn-soft); color: var(--warn); font-size: 11px; font-weight: 650; white-space: nowrap; }
    .qt-product { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 10px;
      background: var(--surface-2); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
    .qt-row--missing .qt-product { border-style: dashed; border-color: var(--rose-line); }
    .qt-product__copy { display: grid; gap: 1px; flex: 1; min-width: 0; }
    .qt-product__copy b { overflow: hidden; font-size: 13.5px; text-overflow: ellipsis; white-space: nowrap; }
    .qt-product__copy small { overflow: hidden; color: var(--muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
    .qt-row--missing .qt-product__copy b { color: var(--rose-dark); }
    .qt-product app-icon { flex: none; color: var(--muted); }
    .qt-qty { display: flex; align-items: center; gap: 8px; }
    .qt-qty__input { width: 104px; text-align: right; font-variant-numeric: tabular-nums; }
    .qt-qty__unit { color: var(--ink-2); font-size: 13px; }
    .qt-sub { color: var(--muted); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
    .qt-sub--warn { color: var(--warn); font-weight: 600; }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover) {
      .qt-product:hover b { color: var(--rose-dark); }
      .qt-pick:hover:not(:disabled) { border-color: var(--rose); }
    }
    @media (prefers-reduced-motion: reduce) { .qt-drop { transition: none; } }
  `,
})
export class QuoteFromText {
  readonly stockGuide = salesStockGuide();
  /** The host's customers (Verkoop has them loaded); empty while they load. */
  readonly customers = input<Customer[]>([]);
  /** Offerte maken from Mail (B6): this mail's text and its chat's customer, read here with his own rights; reading starts at once. */
  readonly mail = input<number | null>(null);
  /** Offerte maken from Gedeeld: the shared item; its file is read at once, its customer (an exact match) preselected. */
  readonly shared = input<number | null>(null);
  readonly closed = output<void>();
  /** The concept quote is made (with its lines, or without when the sheet closes after that save failed): the host opens it. */
  readonly created = output<SalesOrderView>();

  private readonly ai = inject(ErpAiApi);
  private readonly chats = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly sharedFiles = inject(SharedFilesApi);
  private readonly media = inject(MediaApi);
  private readonly work = inject(WorkQueue);
  /** The shared item the file came from: once the concept quote is made, the item says so (POST /done). */
  private sharedItem: number | null = null;
  private readonly availability = inject(ErpAiAvailability);
  private readonly catalog = inject(CatalogApi);
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  readonly desktop = inject(DesktopViewport);

  readonly sees = QUOTE_SEES;
  readonly accept = ACCEPT;
  readonly step = signal<'input' | 'review'>('input');
  readonly text = signal('');
  readonly file = signal<File | null>(null);
  readonly dragging = signal(false);
  readonly reading = signal(false);
  readonly creating = signal(false);
  /** The quote whose lines could not be saved: the next press only adds them, so it is never made twice. */
  readonly made = signal<SalesOrderView | null>(null);
  readonly salesNumber = salesNumber;
  readonly error = signal<string | null>(null);
  readonly unavailable = computed(() => this.availability.available() === false);

  readonly answer = signal<ErpOrderLines | null>(null);
  /** The file the answer was read from, for the banner. */
  readonly readFile = signal<string | null>(null);
  /** The end of the order may be missing: its text was cut, or the answer is full. */
  readonly partial = signal(false);
  /** A text that already came without its end. */
  private cutText: string | null = null;
  readonly rows = signal<QuoteTextRow[]>([]);
  readonly customerId = signal<number | null>(null);
  readonly selectedCustomerLabel = computed(() => {
    const customer = this.customers().find(c => c.id !== null && c.id === this.customerId());
    return customer ? [customer.company, customer.city, customer.countryCode].filter(Boolean).join(' · ') : '';
  });
  /** The customer was chosen from the read name (not by hand). */
  readonly recognised = signal(false);
  private customerTouched = false;

  private readonly products = signal<ReadonlyMap<number, Product>>(new Map());
  private productsRequest: Promise<void> | null = null;
  readonly categories = signal<readonly Category[]>([]);
  readonly families = signal<readonly ProductFamily[]>([]);
  private listsRequest: Promise<void> | null = null;
  readonly pickingFor = signal<number | null>(null);
  readonly pickable = computed(() => [...this.products().values()].filter((product) => product.id != null && product.active && !product.demo));

  readonly lines = computed(() => quoteLines(this.rows()));
  readonly createLabel = computed(() => {
    const count = this.lines().length;
    return this.made() ? `Lijnen toevoegen (${count})` : `Offerte maken (${count} ${count === 1 ? 'lijn' : 'lijnen'})`;
  });

  private dragDepth = 0;

  constructor() {
    effect(() => {
      const mail = this.mail();
      if (mail !== null) untracked(() => void this.fromMail(mail));
    });
    effect(() => {
      const shared = this.shared();
      if (shared !== null) untracked(() => void this.fromShared(shared));
    });
    void this.availability.check();
    void this.catalog.unitNames().catch(() => undefined);
    void this.ensureProducts();
    /* The customers can arrive after the answer (a direct open from the phone's '+'): match the read name then. */
    effect(() => {
      const customers = this.customers();
      const answer = this.answer();
      untracked(() => {
        if (!answer?.customerName || this.customerTouched || this.customerId() !== null) return;
        const match = matchCustomer(answer.customerName, customers);
        if (match) { this.customerId.set(match.id); this.recognised.set(true); }
      });
    });
  }

  /* ------------------------------------------------------------ input */

  pasted(event: ClipboardEvent): void {
    const files = [...(event.clipboardData?.files ?? [])];
    if (!files.length || event.clipboardData?.getData('text/plain')) return;
    event.preventDefault();
    this.take(files[0]);
  }

  chosen(event: Event): void {
    const field = event.target as HTMLInputElement;
    const picked = field.files?.[0];
    field.value = '';
    if (picked) this.take(picked);
  }

  dragEnter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files') || this.reading()) return;
    event.preventDefault();
    this.dragDepth++;
    this.dragging.set(true);
  }

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = this.reading() ? 'none' : 'copy';
  }

  dragLeave(): void {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (!this.dragDepth) this.dragging.set(false);
  }

  dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth = 0;
    this.dragging.set(false);
    const dropped = event.dataTransfer?.files?.[0];
    if (dropped && !this.reading()) this.take(dropped);
  }

  /** One file: a PDF or a picture of at most 20 MB. */
  private take(candidate: File): void {
    const name = candidate.name.toLowerCase();
    const known = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/.test(candidate.type) || /\.(pdf|jpe?g|png|webp|gif)$/.test(name);
    if (!known) { this.error.set('Dit bestand leest de AI niet: kies een PDF, JPG, PNG, WEBP of GIF.'); return; }
    if (candidate.size > MAX_BYTES) { this.error.set('Dit bestand is te groot: maximaal 20 MB.'); return; }
    this.error.set(null);
    this.file.set(candidate);
  }

  isPdf(candidate: File): boolean {
    return candidate.type === 'application/pdf' || candidate.name.toLowerCase().endsWith('.pdf');
  }

  size(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toLocaleString('nl-BE', { maximumFractionDigits: 1 })} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  /**
   * The mail's own words (subject and text, without the earlier mails it quotes), its PDF or picture when it has exactly
   * one and, for a customer's chat, that customer. A forward with hardly a word of its own is about the mail it carries,
   * so that text comes along: the server's rule for its own readings (ChatClean.readable).
   */
  private async fromMail(id: number): Promise<void> {
    this.reading.set(true);
    try {
      const mail = (await this.chats.bodies([id], { html: false })).items.find((item) => item.id === id);
      if (!mail) throw new Error('gone');
      const own = (mail.ownText ?? '').trim();
      const part = mail.chain?.[0];
      const forwarded = own.length < 40 && part?.kind === 'FORWARD' ? part : null;
      const words = [own, forwarded?.text.trim()].filter(Boolean).join('\n\n') || (mail.bodyText?.trim() || mail.snippet || '').trim();
      this.text.set([mail.ownSubject ?? mail.subject ?? '', words].filter(Boolean).join('\n\n').slice(0, MAX_TEXT));
      if (forwarded?.truncated) this.cutText = this.text();
      const chat = await this.chats.ofThread(mail.threadId).catch(() => null);
      const party = parseChatKey(chat?.key)?.party;
      if (party?.type === 'CUSTOMER') { this.customerId.set(party.id); this.customerTouched = true; }
      const files = (mail.attachments ?? []).filter((file) => !file.inline
        && readableFile({ name: file.fileName, contentType: file.mimeType, sizeBytes: file.sizeBytes }));
      if (files.length === 1) await this.attach(files[0]);
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'De mail kon niet worden gelezen.'));
      return;
    } finally {
      this.reading.set(false);
    }
    await this.read();
  }

  /** The mail's file, as if it was dropped here; without it the text is still read. */
  private async attach(file: InboxAttachment): Promise<void> {
    try {
      this.file.set(new File([await this.inbox.attachment(file.id)], file.fileName, { type: file.mimeType }));
    } catch {
      this.ui.toast('De bijlage kon niet worden opgehaald.', 'err');
    }
  }

  /**
   * The shared file (pictures as their one A4 PDF) and, when the server matched one exactly, its customer. A file this
   * screen cannot read itself (Excel, Word, CSV, TXT, a PDF over 20 MB) comes as the server's text, as if pasted; when
   * the server has no text either, its sentence shows and the item stays open in Gedeeld.
   */
  private async fromShared(id: number): Promise<void> {
    this.reading.set(true);
    try {
      const item = await this.sharedFiles.item(id);
      const first = item.files[0];
      if (!first) throw new Error('empty');
      if (item.customer?.id) { this.customerId.set(item.customer.id); this.customerTouched = true; this.recognised.set(true); }
      const pictures = item.files.length > 1 && item.files.every((file) => /^image\//i.test(file.contentType));
      if (!pictures && !readableFile(first)) {
        const shared = await this.sharedFiles.text(id);
        this.text.set(shared.text);
        /* The server trims what it cut. */
        if (shared.text.length > MAX_SHARED_TEXT - 10) this.cutText = shared.text;
        this.sharedItem = id;
      } else {
        const assetId = pictures ? item.pdfAssetId ?? (await this.sharedFiles.pdf(id)).assetId : first.assetId;
        const blob = await this.media.download(assetId);
        this.file.set(new File([blob], pictures ? `${(item.title || 'bestelling').slice(0, 60)}.pdf` : first.name,
          { type: pictures ? 'application/pdf' : first.contentType || blob.type }));
        this.sharedItem = id;
      }
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'Het gedeelde bestand kon niet worden geopend.'));
      return;
    } finally {
      this.reading.set(false);
    }
    await this.read();
  }

  async read(): Promise<void> {
    if (this.reading()) return;
    /* A form sends a line break as two characters and the server counts both: cut here, or it refuses the whole text. */
    const whole = this.text().replace(/\r\n?|\n/g, '\r\n');
    const text = whole.trim().slice(0, MAX_TEXT);
    const cut = whole.length >= MAX_TEXT || this.text() === this.cutText;
    const file = this.file();
    if (!text && !file) return;
    this.reading.set(true);
    this.error.set(null);
    try {
      const [answer] = await Promise.all([this.ai.orderLines({ text, file }), this.ensureProducts()]);
      const products = this.products();
      if (!products.size) {
        this.error.set('De productlijst kon niet geladen worden. Probeer opnieuw.');
        return;
      }
      this.answer.set(answer);
      this.readFile.set(file?.name ?? null);
      this.partial.set(cut || (answer.lines?.length ?? 0) >= MAX_LINES);
      this.rows.set(quoteTextRows(answer.lines ?? [], products, (product) => this.piecesOf(product)));
      /* A fresh read chooses again from its own name, unless he picked the customer himself. */
      if (!this.customerTouched) {
        const match = matchCustomer(answer.customerName, this.customers());
        this.customerId.set(match?.id ?? null);
        this.recognised.set(!!match);
      }
      this.step.set('review');
    } catch (failure: unknown) {
      this.error.set(erpAiMessage(failure));
    } finally {
      this.reading.set(false);
    }
  }

  back(): void {
    this.step.set('input');
  }

  /** Not while the quote is being made: its answer needs the sheet. A quote still without its lines opens instead. */
  close(): void {
    if (this.creating()) return;
    const made = this.made();
    if (made) this.created.emit(made);
    else this.closed.emit();
  }

  /* ------------------------------------------------------------ review */

  pickCustomer(value: number | null): void {
    const id = Number(value);
    this.customerId.set(Number.isInteger(id) && id > 0 ? id : null);
    this.customerTouched = true;
    this.recognised.set(false);
  }

  productOf(row: QuoteTextRow): Product | null {
    return row.productId == null ? null : this.products().get(row.productId) ?? null;
  }

  /** "R3-104 · Rood · 12 per omdoos". */
  productSub(product: Product): string {
    const carton = product.carton?.piecesPerCarton;
    const unit = productSalesUnit(product);
    return [product.sku, product.colour, carton && carton > 1 ? `${nl(carton)} ${unit.plural} per omdoos` : null].filter(Boolean).join(' · ');
  }

  unitOf(product: Product): string {
    return productSalesUnit(product).plural;
  }

  private piecesOf(product: Product): string {
    return productSalesUnit(product).piece.other;
  }

  /** "Volle doos: wordt 48" when the server will round the quantity up to the product's order step. */
  stepNotice(row: QuoteTextRow, product: Product): string | null {
    if (row.quantity == null || !(row.quantity > 0)) return null;
    const step = unitsPerOrderStep(product);
    const rounded = roundToOrderStep(row.quantity, step);
    return rounded === row.quantity ? null : `${orderStepNotice(effectiveOrderStep(product), step)}: wordt ${nl(rounded)}`;
  }

  toggle(row: QuoteTextRow): void {
    this.patchRow(row.key, (current) => ({ ...current, keep: !current.keep }));
  }

  setQuantity(row: QuoteTextRow, value: string): void {
    const quantity = Number(value);
    this.patchRow(row.key, (current) => ({
      ...current, typed: true,
      quantity: value.trim() !== '' && Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null,
    }));
  }

  async pick(row: QuoteTextRow): Promise<void> {
    if (this.creating()) return;
    void this.ensureLists();
    await this.ensureProducts();
    this.pickingFor.set(row.key);
  }

  choose(product: Product): void {
    const key = this.pickingFor();
    this.pickingFor.set(null);
    if (key === null || product.id == null) return;
    this.patchRow(key, (current) => withProduct(current, product, this.piecesOf(product)));
  }

  private patchRow(key: number, change: (row: QuoteTextRow) => QuoteTextRow): void {
    this.rows.update((rows) => rows.map((row) => row.key === key ? change(row) : row));
  }

  async create(): Promise<void> {
    if (this.creating()) return;
    const customer = this.customers().find((candidate) => candidate.id === this.customerId());
    if (!customer?.id) {
      this.ui.toast('Kies eerst de klant', 'err');
      this.host.nativeElement.querySelector<HTMLElement>('#qt-customer')?.focus();
      return;
    }
    const block = quoteTextBlock(this.rows());
    if (block) {
      this.ui.toast(block.text, 'err');
      this.host.nativeElement.querySelector(`#qt-row-${block.key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const lines = this.lines();
    if (!lines.length) return;
    this.creating.set(true);
    let view: SalesOrderView;
    try {
      view = this.made() ?? await this.sales.createOrder(customer.id, customer.countryCode, customer.incoterm || 'DAP', 'OFFERTE');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Offerte aanmaken mislukt'), 'err');
      this.creating.set(false);
      return;
    }
    /* The lines as the editor's addLines writes them: no price, so the server gives each his klantprijs or the catalogue's. */
    const added: SalesOrderLine[] = lines.map((line) => ({
      id: null, productId: line.productId, quantity: line.quantity,
      unitPriceEur: null, priceSource: null, manualDiscountPct: null, deliveryWeek: null,
    }));
    try {
      view = await this.sales.updateOrder(view.order.id, { ...view.order, lines: [...(view.order.lines ?? []), ...added] });
    } catch (failure: unknown) {
      this.ui.toast(`Offerte ${salesNumber(view.order)} is aangemaakt, zonder lijnen: ${messageOf(failure, 'bewaren mislukt').replace(/^./, (c) => c.toLowerCase())}`, 'err');
      this.made.set(view);
      this.customerTouched = true;
      this.creating.set(false);
      return;
    }
    /* Always a new concept quote; the shared item only says it was used for it (quietly: a lost call changes nothing). */
    const shared = this.sharedItem;
    if (shared !== null && view.order.id) {
      this.sharedItem = null;
      void this.sharedFiles.done(shared, 'QUOTED', 'SALES_ORDER', view.order.id).then(() => void this.work.refreshShared(), () => undefined);
    }
    this.created.emit(view);
  }

  /* ------------------------------------------------------------ catalogue */

  private ensureProducts(): Promise<void> {
    this.productsRequest ??= this.catalog.products()
      .then((products) => this.products.set(new Map(products.flatMap((product) => product.id == null ? [] : [[product.id, product] as const]))))
      .catch(() => { this.productsRequest = null; });
    return this.productsRequest;
  }

  private ensureLists(): Promise<void> {
    this.listsRequest ??= Promise.all([
      this.catalog.categories().catch(() => []), this.catalog.productFamilies({ maxAgeMs: 20_000 }).catch(() => []),
    ]).then(([categories, families]) => {
      this.categories.set(categories);
      this.families.set(families);
    });
    return this.listsRequest;
  }
}
