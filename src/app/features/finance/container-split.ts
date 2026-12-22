import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import type { BankPurchasePaymentPart, BankPurchaseSharePart, BankStatementLine } from '../../core/api/banking-api';
import type { PurchaseOrderView, PurchasePaymentRow, Supplier } from '../../core/api/models';
import { EurPipe } from '../../shared/pipes';
import { containerName } from '../purchasing/container-name';
import { containerStanding } from '../purchasing/purchase-also-containers';
import { parsePurchasePaymentAmount } from '../purchasing/purchase-payment-amount';
import { shareEffect } from '../purchasing/purchase-payment-links';
import { splitCents } from '../purchasing/purchase-payment-share';
import {
  SPLIT_FEE_KEY, splitChoiceText, splitChoices, splitNextPart, splitRowPayee, splitSpread, splitStart, splitTarget, splitWeight, type SplitChoice, type SplitContainer,
} from './container-split-rows';
import { FinanceState } from './finance-state';
import type { ContainerPayable } from './payables';
import { FEE_LABEL, feePaymentPart, feeSharePart } from './transaction-fees';

const cents = (value: number): number => Math.round(value * 100);
const normal = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Read at every key: a separator just typed ('1250,') or a leading one (',50') counts for what stands there already. */
const parse = (text: string): number | null => parsePurchasePaymentAmount(text.trim().replace(/^[.,]/, '0$&').replace(/[.,]$/, ''));
const amountText = (value: number): string => value.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const EURO = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const PAYEE_WORD: Record<ContainerPayable['payee'], string> = { SUPPLIER: 'Leverancier', LOGISTICS: 'Douane & transport', SEPARATE: 'Inspectie & andere kosten', OTHER: 'Bijkomende kosten' };

/**
 * Where the split reads the containers and their payments and how it books:
 * Kosten & bank's FinanceState (the default, it has exactly these members)
 * or an Inkoop order's own (purchase-bank-link-sheet.ts, Emre 2026-11-04:
 * "betalingen kunnen koppelen en splitsen ook op inkoop order"). The two
 * calls answer the refusal, or '' when booked.
 */
export interface SplitSource {
  suppliers(): readonly Supplier[];
  purchaseViews(): readonly PurchaseOrderView[];
  containerPayables(): readonly ContainerPayable[];
  payments(): readonly PurchasePaymentRow[];
  linking(): number | null;
  lineDay(line: Pick<BankStatementLine, 'bookedAt' | 'timeZone'>): string;
  termPart(line: BankStatementLine, target: { kind: 'term-new'; orderId: number; payable: ContainerPayable; title: string }): BankPurchasePaymentPart;
  linkContainers(line: BankStatementLine, parts: BankPurchasePaymentPart[], numbers: readonly string[]): Promise<string>;
  shareContainers(line: BankStatementLine, parts: BankPurchaseSharePart[], rows: readonly { name: string; amountEur: number }[]): Promise<string>;
}

/** One part of the transaction, by its own id (a container holds several); key: a term's key, 'p:{id}' for an open payment, 'fee' for Transactiekosten. */
interface Row { id: number; orderId: number; key: string; amountInput: string; }
/**
 * How the amounts were set: by Afspraak, equally (1/n), typed (null), or in
 * order ('ORDER', Emre 2026-12-10: "eerst de eerste regel vullen met het
 * transactie bedrag daarna de andere zodat ik zelf niet moet gaan tellen"):
 * each row keeps its amount as far as the transaction reaches, the last row
 * takes what is left.
 */
type Mode = 'AFSPRAAK' | 'EQUAL' | 'ORDER' | null;

/**
 * "Splitsen" of an outgoing transaction (owner addition 2026-10-15, real
 * split 2026-10-19): one transfer that paid several containers, several
 * terms or payees of one container, or the goods with their Transactiekosten.
 * The containers of the same supplier come first (others through the
 * search); each ticked one starts on what the transfer paid there
 * (container-split-rows: an open payment of the transfer's payee on its
 * term, else that open term), '+ Deel' adds a part to it (another term,
 * Douane & transport, Transactiekosten), the amounts follow 'Volgens
 * afspraak' (or 'Gelijk verdelen') and stay editable, and one "Koppelen"
 * books every part, all on this transaction (one atomic call).
 * Transactiekosten is a new Bijkomende kosten payment (transaction-fees.ts):
 * it keeps its typed amount and the modes share the rest. Emre, 2026-10-16: a
 * container whose instalment is already noted (not on the bank) starts on
 * that payment ('Bestaand') and it is linked with its part through POST
 * …/purchase-share, never a second one (nor twice); under each row what the
 * part does to it.
 */
@Component({
  selector: 'app-container-split',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EurPipe],
  template: `
    <p class="fin-hint">Elk deel wordt een betaling op zijn container, op deze transactie.</p>
    <div class="fin-split">
      @for (container of shown(); track container.orderId) {
        @let parts = rowsOf(container.orderId);
        <div class="fin-split__row" [class.is-on]="parts.length > 0">
          <label class="fin-split__pick"><input type="checkbox" [checked]="parts.length > 0" [disabled]="state.linking() !== null" (change)="toggle(container)" />
            <span><b>{{ container.number }}{{ container.alias ? ' · ' + container.alias : '' }}</b><small>{{ container.supplier || 'Leverancier onbekend' }}
              @if (parts.length && otherSupplier(container)) { <span class="fin-split__warn"> · andere leverancier dan {{ supplierName() }}</span> }</small></span></label>
          @for (row of parts; track row.id; let first = $first, i = $index) {
            <!-- The shown choice follows the row's key per option: a select's [value] set before its options exist shows the first one. Several parts are named by number. -->
            @let part = parts.length > 1 ? ' deel ' + (i + 1) : '';
            <select class="select fin-split__term" [attr.aria-label]="'Betaling' + part + ' voor ' + container.number" [disabled]="state.linking() !== null" (change)="setTerm(container, row.id, $any($event.target).value)">
              @for (choice of choicesOf(container, row); track choice.key) {
                <option [value]="choice.key" [selected]="choice.key === row.key">{{ choiceText(container, choice, row.key) }}</option>
              }
            </select>
            <input class="input fin-split__amount" inputmode="decimal" [attr.aria-label]="'Bedrag' + part + ' voor ' + container.number" [disabled]="state.linking() !== null" [value]="row.amountInput" (input)="setAmount(row.id, $any($event.target).value)" />
            <small class="fin-split__effect">{{ effectOf(container, row) }}@if (!first) { · <button class="wk-link" type="button" [attr.aria-label]="'Deel ' + (i + 1) + ' van ' + container.number + ' weghalen'" [disabled]="state.linking() !== null" (click)="dropPart(row.id)">weghalen</button> }</small>
          }
          @if (parts.length) { <button class="wk-link fin-split__add" type="button" [attr.aria-label]="'Deel toevoegen aan ' + container.number" [disabled]="state.linking() !== null" (click)="addPart(container)">+ Deel</button> }
        </div>
      } @empty { <p class="fin-hint">Geen container met een open termijn{{ query() ? ' gevonden' : ' van deze leverancier' }}.</p> }
    </div>
    <label class="bank-alloc-search fin-split__search"><span>Andere containers zoeken</span>
      <input class="input" type="search" placeholder="PO-nummer, alias of leverancier" [value]="query()" (input)="query.set($any($event.target).value)" /></label>
    <div class="fin-split__modes" role="group" aria-label="Verdelen">
      <button class="wk-btn wk-btn--sm btn" type="button" [attr.aria-pressed]="mode() === 'AFSPRAAK'" [disabled]="rows().length < 2 || state.linking() !== null" (click)="setMode('AFSPRAAK')">Volgens afspraak</button>
      <button class="wk-btn wk-btn--sm btn" type="button" [attr.aria-pressed]="mode() === 'EQUAL'" [disabled]="rows().length < 2 || state.linking() !== null" (click)="setMode('EQUAL')">Gelijk verdelen</button>
    </div>
    <p class="fin-split__total" [class.is-ok]="matches()" role="status">Samen {{ total() | eur }} van {{ lineEur() | eur }}@if (matches()) { <span> ✓</span> } @else if (rows().length) { <span> · verschil {{ lineEur() - total() | eur }}</span> }</p>
    @if (error()) { <p class="fin-error" role="alert">{{ error() }}</p> }
    <button class="wk-btn wk-btn--primary btn btn--primary" type="button" [disabled]="!ready()" (click)="link()">{{ state.linking() === line().id ? 'Koppelen…' : 'Koppelen' }}</button>
  `,
})
export class ContainerSplit {
  private readonly finance = inject(FinanceState, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly line = input.required<BankStatementLine>();
  /** Another source than Kosten & bank's (an Inkoop order's); without it the page's FinanceState. */
  readonly source = input<SplitSource | null>(null);
  get state(): SplitSource { return this.source() ?? this.finance!; }
  /** Where the split starts: the container of the best match, else the counterparty's name. */
  readonly hint = input<{ orderId: number | null; counterparty: string; paymentId?: number | null; termKey?: string | null; inOrder?: boolean }>({ orderId: null, counterparty: '' });
  readonly done = output<void>();

  readonly query = signal('');
  readonly rows = signal<Row[]>([]);
  private nextId = 1;
  readonly error = signal('');
  /** 'Volgens afspraak' from the second container on; a typed amount makes it null (the amounts then stay as typed). */
  readonly mode = signal<Mode>('AFSPRAAK');

  private readonly suppliers = computed(() => new Map(this.state.suppliers().filter((row) => row.id != null).map((row) => [row.id!, row.name])));
  /** Every container with an open term or stream, as the bank targets know them, or with a payment noted but not on the bank yet. */
  readonly containers = computed<SplitContainer[]>(() => {
    const byOrder = new Map<number, SplitContainer>();
    const of = (orderId: number, number: string, alias: string | null): SplitContainer => {
      const view = this.state.purchaseViews().find((row) => row.order.id === orderId);
      const supplierId = view?.order.supplierId ?? null;
      const container = byOrder.get(orderId) ?? { orderId, number, alias, supplierId, supplier: this.suppliers().get(supplierId ?? -1) ?? '', terms: [], open: [] };
      byOrder.set(orderId, container);
      return container;
    };
    for (const term of this.state.containerPayables()) if (!term.archived) of(term.orderId, term.orderNumber, term.alias).terms.push(term);
    for (const row of this.state.payments()) {
      const view = this.state.purchaseViews().find((item) => item.order.id === row.orderId);
      if (row.bankStatementLineId != null || row.creditOffset || !(cents(row.amountEur) > 0) || !view || view.order.archivedAt) continue;
      of(row.orderId, row.orderNumber ?? view.order.number, row.orderAlias ?? view.order.alias ?? null).open.push({ id: row.id,
        due: (row.payee ?? 'SUPPLIER') === 'SUPPLIER' ? row.instalmentDue ?? null : null, label: row.label, amountEur: cents(row.amountEur) / 100,
        payee: row.payee ?? 'SUPPLIER', currency: row.currency ?? 'EUR', amount: row.amount ?? row.amountEur, paidOn: row.paidOn });
    }
    for (const container of byOrder.values()) container.open.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id);
    return [...byOrder.values()];
  });
  /** The supplier the transfer went to: the best match's container, else a supplier whose name the counterparty carries. */
  readonly supplierId = computed<number | null>(() => {
    const hint = this.hint();
    if (hint.orderId != null) return this.containers().find((row) => row.orderId === hint.orderId)?.supplierId ?? null;
    const party = normal(hint.counterparty);
    if (party.length < 4) return null;
    for (const [id, name] of this.suppliers()) { const key = normal(name); if (key.length > 3 && (party.includes(key) || key.includes(party))) return id; }
    return null;
  });
  readonly supplierName = computed(() => this.suppliers().get(this.supplierId() ?? -1) ?? 'de leverancier');
  /** Same supplier first; others only through the search (and every chosen one stays). */
  readonly shown = computed(() => {
    const words = normal(this.query());
    const chosen = new Set(this.rows().map((row) => row.orderId));
    const same = (container: SplitContainer): boolean => this.supplierId() !== null && container.supplierId === this.supplierId();
    return this.containers().filter((container) => chosen.has(container.orderId) || (words ? normal(`${container.number} ${container.alias ?? ''} ${container.supplier}`).includes(words) : same(container) || this.supplierId() === null))
      .sort((a, b) => Number(same(b)) - Number(same(a)) || a.number.localeCompare(b.number, 'nl'));
  });
  readonly lineEur = computed(() => Math.abs(this.line().amountEur));
  private readonly lineDay = computed(() => this.state.lineDay(this.line()));
  readonly total = computed(() => this.rows().reduce((sum, row) => sum + cents(parse(row.amountInput) ?? 0), 0) / 100);
  readonly matches = computed(() => this.rows().length > 0 && Math.abs(cents(this.total()) - cents(this.lineEur())) <= 2);
  /** Every part filled, together the transaction, and no open payment chosen twice. */
  readonly ready = computed(() => {
    const payments = this.rows().filter((row) => row.key.startsWith('p:')).map((row) => row.key);
    return this.matches() && this.rows().every((row) => parse(row.amountInput) !== null) && new Set(payments).size === payments.length && this.state.linking() === null;
  });

  constructor() {
    /* The best match's container starts ticked, on the payment (or term) the transaction was matched to. */
    effect(() => {
      const hint = this.hint();
      const container = this.containers().find((row) => row.orderId === hint.orderId);
      untracked(() => {
        if (!container || this.rows().length) return;
        // From a payment's 'Splitsen' (purchase payment sheet): that payment keeps its amount, the next parts take the rest.
        if (hint.inOrder) this.mode.set('ORDER');
        this.toggle(container, { paymentId: hint.paymentId ?? null, termKey: hint.termKey ?? null });
      });
    });
  }

  rowsOf(orderId: number): Row[] { return this.rows().filter((row) => row.orderId === orderId); }
  otherSupplier(container: SplitContainer): boolean { return this.supplierId() !== null && container.supplierId !== this.supplierId(); }
  /** The open payments the other rows stand on: never a second time. */
  private taken(rowId: number | null): string[] { return this.rows().filter((row) => row.id !== rowId && row.key.startsWith('p:')).map((row) => row.key); }

  /** The row's select in order: its payee's open payments, the open terms, other payees' open payments, Transactiekosten. */
  choicesOf(container: SplitContainer, row: Row): SplitChoice[] { return splitChoices(container, row.key, this.taken(row.id)); }
  choiceText(container: SplitContainer, choice: SplitChoice, key: string): string {
    return splitChoiceText(choice, splitChoices(container, key), splitRowPayee(container, key));
  }
  /**
   * Under the row, what it stands on and what the part does to it (the sheet's words):
   * 'bestaande betaling · 30% bij bestelling · € 3.070,20 · nog niet op de bank · betaling wordt € 3.801,13 (was € 3.070,20); de termijn komt € 789,48 boven de afspraak',
   * 'nieuwe betaling · 30% bij bestelling · open € 3.070,20'.
   */
  effectOf(container: SplitContainer, row: Row): string {
    if (row.key === SPLIT_FEE_KEY) return `nieuwe betaling · ${FEE_LABEL} bij Bijkomende kosten`;
    const part = parse(row.amountInput);
    const view = this.state.purchaseViews().find((item) => item.order.id === container.orderId);
    const payment = container.open.find((item) => 'p:' + item.id === row.key);
    if (payment) {
      const booked = payment.currency === 'EUR' ? EURO.format(payment.amountEur)
        : `${payment.amount.toLocaleString('nl-BE', { style: 'currency', currency: payment.currency })} (${EURO.format(payment.amountEur)})`;
      const head = `bestaande betaling · ${payment.label || PAYEE_WORD[payment.payee]} · ${booked} · nog niet op de bank`;
      return part === null ? head : `${head} · ${shareEffect({ paymentEur: payment.amountEur, currency: payment.currency, amount: payment.amount, partEur: part,
        standing: containerStanding(view, payment.payee, payment.due), day: this.lineDay() })}`;
    }
    const term = container.terms.find((item) => item.key === row.key);
    if (!term) return '';
    return shareEffect({ paymentEur: null, partEur: part, standing: containerStanding(view, term.payee, term.due), day: this.lineDay(),
      label: term.termLabel || PAYEE_WORD[term.payee], openEur: term.remainingEur });
  }

  /**
   * A container ticked: it starts on what the transfer paid there (the first
   * row's payee and term; the matched payment or term for the best match's
   * container); from the second row on the amounts follow the mode. Unticked:
   * every part of it goes.
   */
  toggle(container: SplitContainer, prefer?: { paymentId?: number | null; termKey?: string | null }): void {
    if (this.rowsOf(container.orderId).length) { this.withMode(this.rows().filter((row) => row.orderId !== container.orderId)); return; }
    const first = this.rows()[0];
    const start = splitStart(container, first ? splitTarget(this.containers(), first.key) : null, prefer);
    if (!start || this.taken(null).includes(start.key)) return;
    // The first part never starts above the transaction: a smaller transfer paid that much of it.
    const amountEur = first ? start.amountEur : Math.min(start.amountEur, cents(this.lineEur()) / 100);
    this.withMode([...this.rows(), { id: this.nextId++, orderId: container.orderId, key: start.key, amountInput: amountText(amountEur) }]);
  }
  /**
   * '+ Deel': the next part of this container (splitNextPart), on what is
   * left of the transaction; the amounts then go in order (mode 'ORDER'). A small rest (up to € 100) with no
   * Transactiekosten yet is the bank's fee: that part starts as
   * Transactiekosten of the rest (the other parts keep the remainder).
   */
  addPart(container: SplitContainer): void {
    const own = this.rowsOf(container.orderId);
    if (!own.length) return;
    // The parts fill in order from here: the rows before keep their amounts, the new part takes what is left.
    this.mode.set('ORDER');
    const rest = cents(this.lineEur()) - this.rows().reduce((sum, row) => sum + cents(parse(row.amountInput) ?? 0), 0);
    if (rest > 0 && rest <= 10000 && !this.rows().some((row) => row.key === SPLIT_FEE_KEY)) {
      this.withMode([...this.rows(), { id: this.nextId++, orderId: container.orderId, key: SPLIT_FEE_KEY, amountInput: amountText(rest / 100) }]);
      return;
    }
    const key = splitNextPart(container, own.map((row) => row.key), this.rows().map((row) => row.key));
    this.withMode([...this.rows(), { id: this.nextId++, orderId: container.orderId, key, amountInput: this.startAmount(container, key, null) }]);
  }
  dropPart(rowId: number): void { this.withMode(this.rows().filter((row) => row.id !== rowId)); }
  setTerm(container: SplitContainer, rowId: number, key: string): void {
    if (key !== SPLIT_FEE_KEY && splitWeight(container, key) === null) return;
    this.withMode(this.rows().map((row) => row.id === rowId ? { ...row, key, amountInput: this.startAmount(container, key, rowId) } : row));
  }
  /**
   * A part's amount on its new choice: Transactiekosten take what is left of
   * the transaction (else empty); another part its open payment or term, or
   * when added with the amounts typed (no mode) what is left.
   */
  private startAmount(container: SplitContainer, key: string, rowId: number | null): string {
    const others = this.rows().filter((row) => row.id !== rowId).reduce((sum, row) => sum + cents(parse(row.amountInput) ?? 0), 0);
    const rest = cents(this.lineEur()) - others;
    if (key === SPLIT_FEE_KEY) return rest > 0 ? amountText(rest / 100) : '';
    return amountText(rowId === null && this.mode() === null && rest > 0 ? rest / 100 : splitWeight(container, key) ?? 0);
  }
  /** 'Volgens afspraak' (each part by its open payment or open term) or 'Gelijk verdelen' (1/n), to the cent, together the transaction. */
  setMode(mode: Exclude<Mode, null>): void {
    this.mode.set(mode);
    this.withMode(this.rows());
  }
  /**
   * The rows, their amounts by the mode once there are two (one row keeps its
   * own amount; a missing weight keeps them as they are). Transactiekosten
   * keep what was typed; the other parts share the rest (splitSpread).
   */
  private withMode(rows: Row[]): void {
    const mode = this.mode();
    if (!mode || rows.length < 2) { this.rows.set(rows); return; }
    if (mode === 'ORDER') { this.rows.set(this.inOrder(rows, rows.length - 1)); return; }
    const amounts = splitSpread(this.lineEur(), rows.map((row) => {
      const container = this.containers().find((item) => item.orderId === row.orderId);
      const fee = row.key === SPLIT_FEE_KEY;
      return { fee, amountEur: parse(row.amountInput), weight: fee ? null : mode === 'EQUAL' ? 1 : container ? splitWeight(container, row.key) : null };
    }), splitCents);
    this.rows.set(amounts ? rows.map((row, index) => row.key === SPLIT_FEE_KEY ? row : { ...row, amountInput: amountText(amounts[index]) }) : rows);
  }
  /**
   * 'ORDER': the rows before `fill` keep their amounts as far as the
   * transaction reaches (the first row first), `fill` takes what is left
   * (empty when nothing is), the rows after it keep theirs.
   */
  private inOrder(rows: Row[], fill: number): Row[] {
    let left = cents(this.lineEur());
    const amounts = rows.map((row, index) => {
      if (index === fill) return 0;
      const own = Math.max(0, Math.min(cents(parse(row.amountInput) ?? 0), index < fill ? left : Number.MAX_SAFE_INTEGER));
      left -= own;
      return own;
    });
    return rows.map((row, index) => index === fill ? { ...row, amountInput: left > 0 ? amountText(left / 100) : '' }
      : index < fill && amounts[index] !== cents(parse(row.amountInput) ?? 0) ? { ...row, amountInput: amounts[index] > 0 ? amountText(amounts[index] / 100) : '' } : row);
  }
  /**
   * A typed amount: the amounts stay as typed from now on; typed Transactiekosten keep the mode, the other parts share the rest.
   * In order ('ORDER') the typed row stays and the last row takes the rest (the first row when the last one is typed).
   */
  setAmount(rowId: number, text: string): void {
    const rows = this.rows().map((row) => row.id === rowId ? { ...row, amountInput: text } : row);
    if (this.mode() === 'ORDER' && rows.length > 1) {
      // Only the filling row changes: the typed one is never rewritten under the cursor.
      const typed = rows.findIndex((row) => row.id === rowId);
      const fill = typed === rows.length - 1 ? 0 : rows.length - 1;
      const left = cents(this.lineEur()) - rows.reduce((sum, row, index) => index === fill ? sum : sum + cents(parse(row.amountInput) ?? 0), 0);
      this.rows.set(rows.map((row, index) => index === fill ? { ...row, amountInput: left > 0 ? amountText(left / 100) : '' } : row));
      return;
    }
    if (rows.find((row) => row.id === rowId)?.key === SPLIT_FEE_KEY && this.mode()) { this.withMode(rows); return; }
    this.mode.set(null);
    this.rows.set(rows);
  }

  async link(): Promise<void> {
    if (!this.ready()) return;
    const line = this.line();
    const terms = this.containers().flatMap((container) => container.terms);
    const numbers = [...new Set(this.rows().map((row) => this.containers().find((container) => container.orderId === row.orderId)?.number ?? '#' + row.orderId))];
    this.error.set('');
    let failure: string;
    if (this.rows().some((row) => row.key.startsWith('p:'))) {
      // An open payment is linked with its part (it follows the line), the others are new: one purchase-share call.
      const open = this.containers().flatMap((container) => container.open);
      const parts: BankPurchaseSharePart[] = this.rows().map((row) => {
        const amountEur = parse(row.amountInput)!;
        if (row.key === SPLIT_FEE_KEY) return feeSharePart(row.orderId, amountEur);
        const payment = open.find((item) => 'p:' + item.id === row.key);
        if (payment) return { paymentId: payment.id, amountEur, expectedAmountEur: payment.amountEur };
        const term = terms.find((item) => item.key === row.key)!;
        return { purchaseOrderId: term.orderId, amountEur, payee: term.payee, instalmentDue: term.due, label: term.termLabel || 'Bankbetaling', settles: false };
      });
      const names = this.rows().map((row) => { const container = this.containers().find((item) => item.orderId === row.orderId);
        return containerName({ id: row.orderId, number: container?.number, alias: container?.alias }); });
      failure = await this.state.shareContainers(line, parts, this.rows().map((row, index) => ({ name: names[index], amountEur: parse(row.amountInput)! })));
    } else {
      const parts: BankPurchasePaymentPart[] = this.rows().map((row) => {
        if (row.key === SPLIT_FEE_KEY) return feePaymentPart(this.lineDay(), parse(row.amountInput)!, row.orderId);
        const term = terms.find((item) => item.key === row.key)!;
        return { ...this.state.termPart(line, { kind: 'term-new', orderId: term.orderId, payable: term, title: term.orderNumber }), amount: parse(row.amountInput)!, purchaseOrderId: term.orderId };
      });
      failure = await this.state.linkContainers(line, parts, numbers);
    }
    /* A successful link usually closes the split itself (the line is linked, the detail shows "Gekoppeld aan"): no emit then (NG0953). */
    if (this.destroyRef.destroyed) return;
    if (failure) this.error.set(failure);
    else { this.rows.set([]); this.done.emit(); }
  }
}
