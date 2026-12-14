import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, TemplateRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import type { BankPurchasePaymentPart, BankPurchaseSharePart, BankStatementLine } from '../../core/api/banking-api';
import type { Currency, Payee, PurchaseOrderView, PurchasePaymentRow, Supplier } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { parsePurchasePaymentAmount as parse, amountInputText as amountText } from '../purchasing/purchase-payment-amount';
import { EurPipe, NumPipe } from '../../shared/pipes';
import { containerName } from '../purchasing/container-name';
import { containerStanding } from '../purchasing/purchase-also-containers';
import { shareEffect } from '../purchasing/purchase-payment-links';
import { splitCents } from '../purchasing/purchase-payment-share';
import {
  SPLIT_FEE_KEY, SPLIT_KINDS, foreignSplit, splitBalance, splitDefault, splitOptions, splitPair, splitRemainder, splitSpread,
  splitStart, splitTarget, splitWeight, type SplitContainer, type SplitKind, type SplitOption,
} from './container-split-rows';
import { FinanceState } from './finance-state';
import type { ContainerPayable } from './payables';
import { feePaymentPart, feeSharePart } from './transaction-fees';

const cents = (value: number): number => Math.round(value * 100);
const normal = (text: string | null | undefined): string => (text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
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
interface Row { id: number; orderId: number; key: string; amountInput: string; note?: string; viaSupplier?: boolean; }
/**
 * How the amounts were set: by Afspraak, equally (1/n), typed (null), or in
 * order ('ORDER', Emre 2026-12-10: "eerst de eerste regel vullen met het
 * transactie bedrag daarna de andere zodat ik zelf niet moet gaan tellen"):
 * each row keeps its amount as far as the transaction reaches, the last row
 * takes what is left.
 */
type Mode = 'AFSPRAAK' | 'EQUAL' | 'ORDER' | null;

/** One allocation editor for Inkoop and Bank. Each row points to an
 * existing payment, an instalment, a named cost or a separate bank fee.
 * Nothing is written before the reviewed distribution is confirmed. */
@Component({
  selector: 'app-container-split',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EurPipe, NumPipe, Icon],
  templateUrl: './container-split.html',
  styleUrl: './container-split.scss',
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
  readonly cancel = output<void>();
  readonly actions = viewChild.required<TemplateRef<unknown>>('actions');

  readonly query = signal('');
  readonly rows = signal<Row[]>([]);
  private nextId = 1;
  readonly error = signal('');
  /** A new pair fills the remainder. The user can also choose a manual or proportional split. */
  readonly mode = signal<Mode>('ORDER');
  readonly kinds = SPLIT_KINDS;
  readonly shortLabel: Record<SplitKind, string> = {
    goods: 'Goederen', freight: 'Zeevracht CIF', logistics: 'Transport', inspection: 'Inspectie', extra: 'Extra kosten', fee: 'Bankkosten',
  };
  readonly picking = signal(false);
  readonly adding = signal<number | null>(null);
  private readonly checked = signal('');
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly orderViews = computed(() => new Map(this.state.purchaseViews().map(view => [view.order.id, view])));

  private readonly suppliers = computed(() => new Map(this.state.suppliers().filter((row) => row.id != null).map((row) => [row.id!, row.name])));
  /** Every container with an open term or stream, as the bank targets know them, or with a payment noted but not on the bank yet. */
  readonly containers = computed<SplitContainer[]>(() => {
    const byOrder = new Map<number, SplitContainer>();
    const of = (orderId: number, number: string, alias: string | null): SplitContainer => {
      const view = this.orderViews().get(orderId);
      const supplierId = view?.order.supplierId ?? null;
      const container = byOrder.get(orderId) ?? { orderId, number, alias, supplierId, supplier: this.suppliers().get(supplierId ?? -1) ?? '', terms: [], open: [] };
      byOrder.set(orderId, container);
      return container;
    };
    for (const term of this.state.containerPayables()) if (!term.archived) of(term.orderId, term.orderNumber, term.alias).terms.push(term);
    for (const row of this.state.payments()) {
      const view = this.orderViews().get(row.orderId);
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
  /** Without a reliable counterparty match, compare later orders to the first
   * selected supplier. This is a notice only, never a filter or a booking. */
  private readonly referenceSupplier = computed(() => this.supplierId() ?? this.chosen()[0]?.supplierId ?? null);
  readonly supplierName = computed(() => this.suppliers().get(this.referenceSupplier() ?? -1) ?? 'de eerste leverancier');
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
  readonly chosen = computed(() => [...new Set(this.rows().map(row => row.orderId))]
    .map(id => this.containers().find(item => item.orderId === id)).filter((item): item is SplitContainer => !!item));
  readonly availableOrders = computed(() => this.shown().filter(order => !this.rows().some(row => row.orderId === order.orderId)));
  // EUR inputs stay separate so switching currency cannot reinterpret a
  // previous euro amount as dollars or yuan. Only new payments support FX
  // amounts in the bank API. A linked payment keeps its stored currency.
  readonly currency = signal<Currency>('EUR');
  private readonly orderLimit = signal(20);
  readonly visibleOrders = computed(() => this.availableOrders().slice(0, this.orderLimit()));
  showMoreOrders(): void { this.orderLimit.update(n => n + 20); }
  readonly foreign = computed(() => this.currency() !== 'EUR');
  readonly supplierTotal = signal('');
  readonly paidForeign = computed(() => parse(this.supplierTotal()));
  private readonly supplierParts = signal<Record<number, string>>({});
  readonly hasRecorded = computed(() => this.rows().some(row => !!this.selectedOption(row)?.payment));
  readonly fx = computed(() => {
    if (!this.foreign()) return null;
    const entries = this.rows().map(row => ({
      id: row.id, fee: row.key === SPLIT_FEE_KEY, existing: !!this.selectedOption(row)?.payment, value: parse(this.inputText(row)),
    }));
    return foreignSplit(this.lineEur(), this.paidForeign(), entries, splitCents);
  });
  readonly fxMessage = computed(() => {
    const plan = this.fx();
    switch (plan?.problem) {
      case 'existing': return 'Een deel is al genoteerd. Kies EUR om die betaling te koppelen met behoud van haar oorspronkelijke munt.';
      case 'total': return 'Vul het totaal in ' + this.currency() + ' in, zonder bankkosten.';
      case 'fee': return 'Controleer de bankkosten in euro. Er moet een positief bedrag voor de leverancier overblijven.';
      case 'amount': return 'Vul voor elk deel een positief bedrag in.';
      case 'difference': return amountText(Math.abs(plan!.remaining!)) + ' ' + this.currency() + (plan!.remaining! < 0 ? ' te veel verdeeld' : ' nog te verdelen');
      case 'rounding': return 'Een deel is kleiner dan één eurocent. Controleer de bedragen.';
      default: return '';
    }
  });
  readonly balance = computed(() => splitBalance(this.lineEur(), this.rows().map(row => this.valueOf(row))));
  readonly matches = computed(() => this.balance().matches);
  private readonly options = computed(() => new Map(this.containers().map(container => {
    const view = this.orderViews().get(container.orderId);
    const extra: Payee[] = [];
    if (view && !view.order.archivedAt && view.order.status !== 'CONCEPT') {
      const streams = view.reconciliation?.streams ?? [];
      for (const payee of ['LOGISTICS', 'SEPARATE', 'OTHER'] as const) {
        const stream = streams.find(item => item.payee === payee);
        if (payee === 'LOGISTICS' && (view.payable?.ddp || !stream || stream.finalized)) continue;
        if (stream?.explicitlySettled || (stream?.finalized && stream.plannedEur > 0)) continue;
        extra.push(payee);
      }
    }
    return [container.orderId, splitOptions(container, extra)] as const;
  })));
  readonly ready = computed(() => {
    const line = this.line();
    if (this.fx()?.problem) return false;
    if (line.amountEur >= 0 || line.allocated || line.classification || line.salesPaymentId != null || line.ticaSettlementId != null) return false;
    const payments = this.rows().filter(row => row.key.startsWith('p:')).map(row => row.key);
    return this.matches() && this.rows().every(row => !!this.selectedOption(row)) && new Set(payments).size === payments.length && this.state.linking() === null;
  });
  // A changed target, price or transaction invalidates the review even if
  // refreshed in the background. The server verifies existing payments too.
  private readonly fingerprint = computed(() => JSON.stringify([this.line().id, this.line().amountEur, this.line().bookedAt,
    this.currency(), this.supplierTotal(), this.supplierParts(), this.rows().map(row => [row, this.selectedOption(row)])]));
  readonly review = computed(() => !!this.checked() && this.checked() === this.fingerprint());

  constructor() {
    // When browsing the bank list on a wide screen the detail can be reused.
    // Never carry a draft from one bank line to the next.
    let lineId: number | null = null;
    effect(() => {
      const id = this.line().id;
      if (lineId === id) return;
      lineId = id;
      this.currency.set('EUR'); this.supplierTotal.set(''); this.supplierParts.set({});
      this.rows.set([]); this.checked.set(''); this.adding.set(null);
      this.mode.set('ORDER'); this.query.set(''); this.error.set(''); this.picking.set(false);
    });
    let started: number | null = null;
    effect(() => {
      const id = this.line().id;
      const hint = this.hint();
      const container = this.containers().find(row => row.orderId === hint.orderId);
      untracked(() => {
        if (!container || started === id || this.rows().length) return;
        started = id;
        this.toggle(container, { paymentId: hint.paymentId ?? null, termKey: hint.termKey ?? null });
      });
    });
  }

  private focusHeading(): void {
    afterNextRender(() => {
      const heading = this.heading().nativeElement;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start', behavior: 'instant' });
    }, { injector: this.injector });
  }
  check(): void {
    if (!this.ready()) return;
    this.error.set(''); this.checked.set(this.fingerprint()); this.focusHeading();
  }
  edit(): void { this.checked.set(''); this.error.set(''); this.focusHeading(); }
  valueOf(row: Row): number | null {
    if (this.foreign()) return this.fx()?.euros.get(row.id) ?? null;
    return parse(row.amountInput);
  }
  inputText(row: Row): string {
    if (this.foreign() && row.key !== SPLIT_FEE_KEY) return this.supplierParts()[row.id] ?? '';
    return row.amountInput;
  }
  validInput(row: Row): boolean { return parse(this.inputText(row)) != null; }
  foreignAmount(row: Row): number | null {
    return this.foreign() && row.key !== SPLIT_FEE_KEY ? parse(this.inputText(row)) : null;
  }
  setCurrency(next: string): void {
    if (this.state.linking() !== null || next === this.currency() || !['EUR', 'USD', 'CNY'].includes(next)) return;
    if (this.hasRecorded() && next !== 'EUR') return;
    this.currency.set(next as Currency);
    this.supplierTotal.set(''); this.supplierParts.set({});
    this.mode.set('ORDER'); this.error.set('');
    if (this.foreign()) {
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('.split-foreign input')?.focus(), { injector: this.injector });
    }
  }
  setSupplierTotal(text: string): void {
    this.supplierTotal.set(text);
    this.fitSupplierParts();
  }
  private fitSupplierParts(changedId?: number): void {
    if (!this.foreign() || this.mode() !== 'ORDER') return;
    const rows = this.rows().filter(row => row.key !== SPLIT_FEE_KEY);
    if (!rows.length || (rows.length === 1 && changedId != null)) return;
    const total = parse(this.supplierTotal());
    const fill = rows.length > 1 && rows.at(-1)?.id === changedId ? 0 : rows.length - 1;
    const rest = total ? splitRemainder(total, rows.map(row => parse(this.inputText(row))), fill) : null;
    this.supplierParts.update(amounts => ({ ...amounts, [rows[fill].id]: amountText(rest) }));
  }
  fraction(row: Row): number {
    return this.lineEur() ? Math.min(100, (this.valueOf(row) ?? 0) * 100 / this.lineEur()) : 0;
  }
  rowsOf(orderId: number): Row[] { return this.rows().filter(row => row.orderId === orderId); }
  otherSupplier(container: SplitContainer): boolean { return this.referenceSupplier() !== null && container.supplierId !== this.referenceSupplier(); }
  viaSupplier(container: SplitContainer): boolean { return !!this.orderViews().get(container.orderId)?.order.inspectionViaSupplier; }
  private choices(container: SplitContainer, row?: Row): SplitOption[] {
    const taken = new Set(this.rows().filter(item => item.id !== row?.id).map(item => item.key));
    return (this.options().get(container.orderId) ?? []).filter(item => !item.payment || !taken.has(item.key));
  }
  selectedOption(row: Row): SplitOption | undefined { return this.options().get(row.orderId)?.find(item => item.key === row.key); }
  kindOf(row: Row): SplitKind | undefined { return this.selectedOption(row)?.kind; }
  labelFor(row: Row): string {
    const item = this.selectedOption(row);
    if (!item) return 'Kies opnieuw';
    return row.note?.trim() || this.kinds[item.kind].label;
  }
  typesFor(container: SplitContainer, row?: Row): SplitKind[] {
    const options = this.choices(container, row);
    const used = this.rowsOf(container.orderId).filter(item => item.id !== row?.id).map(item => item.key);
    return (Object.keys(this.kinds) as SplitKind[]).filter(kind => !!splitDefault(options, kind, used) || (row && this.kindOf(row) === kind));
  }
  targetsFor(container: SplitContainer, row: Row): SplitOption[] {
    const used = this.rowsOf(container.orderId).filter(item => item.id !== row.id).map(item => item.key);
    return this.choices(container, row).filter(item => item.kind === this.kindOf(row) && !(item.term?.due && used.includes(item.key)));
  }
  pairFor(container: SplitContainer): SplitKind[] {
    const parts = this.rowsOf(container.orderId);
    return parts.length <= 1 ? splitPair(this.choices(container), parts[0] && this.kindOf(parts[0])) : [];
  }
  transportText(container: SplitContainer): string {
    const existing = this.rowsOf(container.orderId)[0];
    return this.pairFor(container).includes('freight') || (existing && this.kindOf(existing) === 'freight')
      ? 'Zeevracht op de leverancierstermijn (CIF)' : 'Transport bij Douane & transport';
  }

  /**
   * Under the row, what it stands on and what the part does to it (the sheet's words):
   * 'bestaande betaling · 30% bij bestelling · € 3.070,20 · nog niet op de bank · betaling wordt € 3.801,13 (was € 3.070,20); de termijn komt € 789,48 boven de afspraak',
   * 'nieuwe betaling · 30% bij bestelling · open € 3.070,20'.
   */
  effectOf(container: SplitContainer, row: Row): string {
    if (row.key === SPLIT_FEE_KEY) return 'Apart geboekt bij Bijkomende kosten';
    if (this.selectedOption(row)?.unplanned) return 'Nieuwe betaling zonder open termijn · ' + PAYEE_WORD[this.selectedOption(row)!.payee];
    const part = this.valueOf(row);
    const view = this.orderViews().get(container.orderId);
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
    const effect = shareEffect({ paymentEur: null, partEur: part, standing: containerStanding(view, term.payee, term.due), day: this.lineDay(),
      label: term.termLabel || PAYEE_WORD[term.payee], openEur: term.remainingEur });
    if (!this.review() && !effect.includes(';')) return (term.payee === 'LOGISTICS' ? 'Douane & transport · ' : '') + 'Nog open ' + EURO.format(term.remainingEur);
    return effect.replace(/^nieuwe betaling/, 'Nieuwe betaling');
  }

  togglePicker(): void { this.picking.update(value => !value); this.query.set(''); }
  toggleOptions(orderId: number): void { this.adding.update(current => current === orderId ? null : orderId); }
  removeOrder(orderId: number): void {
    this.adding.set(null);
    this.withMode(this.rows().filter(row => row.orderId !== orderId));
  }
  toggle(container: SplitContainer, prefer?: { paymentId?: number | null; termKey?: string | null }): void {
    if (this.rowsOf(container.orderId).length || this.rows().length >= 10) return;
    const first = this.rows()[0];
    const start = splitStart(container, first ? splitTarget(this.containers(), first.key) : null, prefer);
    if (!start) return;
    this.picking.set(false); this.query.set('');
    const amount = this.foreign() ? 0 : first ? Math.max(this.balance().left, 0) : Math.min(start.amountEur, cents(this.lineEur()) / 100);
    this.withMode([...this.rows(), { id: this.nextId++, orderId: container.orderId, key: start.key, amountInput: amountText(amount) }]);
  }
  addPair(container: SplitContainer): void {
    const pair = this.pairFor(container);
    if (!pair.length || this.rows().length + pair.length > 10) return;
    this.mode.set('ORDER');
    for (const kind of pair) this.addType(container, kind, false);
    this.focusAmount(this.rows().at(-1)?.id);
  }
  private focusAmount(id?: number): void {
    if (!id) return;
    afterNextRender(() => {
      const field = this.host.nativeElement.querySelector<HTMLInputElement>('[data-part="' + id + '"]');
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }, { injector: this.injector });
  }
  addType(container: SplitContainer, type: SplitKind, focus = true): void {
    if (this.rows().length >= 10) return;
    const part = splitDefault(this.choices(container), type, this.rowsOf(container.orderId).map(item => item.key));
    if (!part) return;
    const rest = Math.max(0, this.balance().left);
    const amount = this.foreign() ? 0 : this.rows().length ? rest : Math.min(rest, part.payment?.amountEur ?? part.term?.remainingEur ?? rest);
    const id = this.nextId++;
    this.adding.set(null); this.picking.set(false); this.query.set('');
    if (this.mode() !== null) this.mode.set('ORDER');
    this.withMode([...this.rows(), { id, orderId: container.orderId, key: part.key, amountInput: amountText(amount) }]);
    if (focus) this.focusAmount(id);
  }
  dropPart(rowId: number): void { this.withMode(this.rows().filter(row => row.id !== rowId)); }
  changeKind(container: SplitContainer, row: Row, type: SplitKind): void {
    const used = this.rowsOf(container.orderId).filter(item => item.id !== row.id).map(item => item.key);
    const next = splitDefault(this.choices(container, row), type, used);
    if (next) this.setTerm(container, row, next.key);
  }
  setTerm(container: SplitContainer, row: Row, key: string): void {
    if (!this.choices(container, row).some(item => item.key === key)) return;
    // Crossing between a supplier currency and a euro fee must not carry a
    // value over under a different currency symbol.
    const currencyChanged = this.foreign() && (key === SPLIT_FEE_KEY || row.key === SPLIT_FEE_KEY);
    this.rows.update(rows => rows.map(item => item.id === row.id ? { id: row.id, orderId: row.orderId, key, amountInput: currencyChanged ? '' : row.amountInput } : item));
    if (currencyChanged) {
      this.supplierParts.update(items => ({ ...items, [row.id]: '' }));
      this.fitSupplierParts();
    }
    if (this.mode() === 'AFSPRAAK' || this.mode() === 'EQUAL') this.mode.set(null);
  }
  changeNote(row: Row, note: string): void {
    this.rows.update(rows => rows.map(item => item.id === row.id ? { ...item, note } : item));
  }
  changeVia(row: Row, viaSupplier: boolean): void {
    this.rows.update(rows => rows.map(item => item.id === row.id ? { ...item, viaSupplier } : item));
  }
  remainingFor(id: number): number | null {
    return splitRemainder(this.lineEur(), this.rows().map(row => this.valueOf(row)), this.rows().findIndex(row => row.id === id));
  }
  canFill(row: Row): boolean {
    const value = this.remainingFor(row.id);
    return value !== null && this.valueOf(row) !== value && this.rows().every(other => other.id === row.id || !!this.valueOf(other));
  }
  fillRow(id: number): void {
    const rest = this.remainingFor(id);
    if (rest !== null) this.setAmount(id, amountText(rest));
  }
  canSpread(mode: 'AFSPRAAK' | 'EQUAL'): boolean {
    const parts = this.rows().filter(row => row.key !== SPLIT_FEE_KEY);
    if (parts.length < 2 || !this.rows().every(row => row.key !== SPLIT_FEE_KEY || this.valueOf(row))) return false;
    if (this.rows().reduce((sum, row) => sum + (row.key === SPLIT_FEE_KEY ? cents(this.valueOf(row) ?? 0) : 0), 0) >= cents(this.lineEur())) return false;
    return mode === 'EQUAL' || parts.every(row => {
      const item = this.selectedOption(row);
      return !!item?.payment || !!item?.term;
    });
  }
  setMode(mode: Exclude<Mode, null> | 'MANUAL'): void {
    this.mode.set(mode === 'MANUAL' ? null : mode);
    this.withMode(this.rows());
  }
  /**
   * The rows, their amounts by the mode once there are two (one row keeps its
   * own amount; a missing weight keeps them as they are). Transactiekosten
   * keep what was typed; the other parts share the rest (splitSpread).
   */
  private withMode(rows: Row[]): void {
    if (!rows.length) {
      this.rows.set([]); this.supplierTotal.set(''); this.supplierParts.set({}); this.currency.set('EUR');
      this.mode.set('ORDER'); this.picking.set(false); this.error.set(''); return;
    }
    if (this.foreign()) {
      this.rows.set(rows);
      this.fitSupplierParts();
      return;
    }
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
    if (this.foreign()) {
      if (this.rows().find(row => row.id === rowId)?.key === SPLIT_FEE_KEY) {
        this.rows.update(rows => rows.map(row => row.id === rowId ? { ...row, amountInput: text } : row));
      } else {
        this.supplierParts.update(parts => ({ ...parts, [rowId]: text }));
        this.fitSupplierParts(rowId);
      }
      return;
    }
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

  private newPart(row: Row, target: SplitOption) {
    return {
      purchaseOrderId: row.orderId,
      payee: target.payee,
      instalmentDue: target.due,
      label: row.note?.trim() || target.term?.termLabel || this.kinds[target.kind].label,
      settles: false,
      ...(target.kind === 'inspection' && row.viaSupplier ? { inspectionViaSupplier: true } : {}),
    };
  }
  async link(): Promise<void> {
    if (!this.ready() || !this.review()) return;
    const line = this.line();
    const numbers = this.chosen().map(container => container.number);
    this.error.set('');
    let failure: string;
    if (this.rows().some(row => row.key.startsWith('p:'))) {
      const parts: BankPurchaseSharePart[] = this.rows().map(row => {
        const amountEur = parse(row.amountInput)!;
        if (row.key === SPLIT_FEE_KEY) return feeSharePart(row.orderId, amountEur);
        const target = this.selectedOption(row)!;
        if (target.payment) return { paymentId: target.payment.id, amountEur, expectedAmountEur: target.payment.amountEur };
        return { ...this.newPart(row, target), amountEur };
      });
      const names = this.rows().map((row) => { const container = this.containers().find((item) => item.orderId === row.orderId);
        return containerName({ id: row.orderId, number: container?.number, alias: container?.alias }); });
      failure = await this.state.shareContainers(line, parts, this.rows().map((row, index) => ({ name: names[index], amountEur: parse(row.amountInput)! })));
    } else {
      const parts: BankPurchasePaymentPart[] = this.rows().map((row) => {
        if (row.key === SPLIT_FEE_KEY) return feePaymentPart(this.lineDay(), parse(row.amountInput)!, row.orderId);
        const target = this.selectedOption(row)!;
        const base = target.term
          ? this.state.termPart(line, { kind: 'term-new', orderId: row.orderId, payable: target.term, title: target.term.orderNumber })
          : { paidOn: this.lineDay(), currency: 'EUR' as const, amountEur: null };
        if (this.foreign()) {
          return { ...base, ...this.newPart(row, target), currency: this.currency(),
            amount: this.foreignAmount(row)!, amountEur: this.valueOf(row)! };
        }
        return { ...base, ...this.newPart(row, target), amount: parse(row.amountInput)! };
      });
      failure = await this.state.linkContainers(line, parts, numbers);
    }
    /* A successful link usually closes the split itself (the line is linked, the detail shows "Gekoppeld aan"): no emit then (NG0953). */
    if (this.destroyRef.destroyed) return;
    if (failure) this.error.set(failure);
    else { this.rows.set([]); this.done.emit(); }
  }
}
