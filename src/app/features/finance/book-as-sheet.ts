import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import type { BankClassification, BankStatementLine } from '../../core/api/banking-api';
import { BankingApi } from '../../core/api/banking-api';
import { messageOf } from '../../core/api/errors';
import { Icon } from '../../shared/icon';
import { Sheet, Ui } from '../../shared/ui';
import { allocatedLine, cancellationCandidates, feeContainers, filterFeeContainers, legDistance, transferCandidates, vatPeriods } from './bank-suggestions';
import type { RankedFeeContainer } from './bank-suggestions';
import { bankTextOf } from './bank-text';
import { CLASSIFICATION_LABEL } from './cash-forecast';
import { FinanceState, formatEuro } from './finance-state';

type Choice = 'COST' | 'BANKKOSTEN' | 'RENTE' | 'RECEIVED_DOCUMENT' | BankClassification;
const NONE = 'none';
/** The containers the picker shows at once; the search finds the others. */
const FEE_ROWS = 8;

/**
 * "Boeken als…" (spec-bank-forecast §3.7): a transaction that pays no invoice
 * or cost. Bank fees and interest stay costs (the cost registration,
 * prefilled); bank fees of a container's transfer go "Bij een container…" as
 * its Transactiekosten instead (Emre, 2026-10-19: Bijkomende kosten, never a
 * company cost; the containers with a supplier transfer near this line come
 * first). The detail's Transactiekosten card opens it already on Bankkosten
 * (FinanceState.openBookAsFee), its transfer's containers leading; Boeken
 * still books. An internal transfer (with its other leg), a VAT payment of a
 * quarter, a loan, capital, private money or something else is booked on the
 * line itself, which then leaves "Te koppelen". A server without the
 * 2026-10-16 round knows only the first two.
 */
@Component({
  selector: 'app-book-as-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon],
  styleUrl: './book-as-sheet.scss',
  template: `
    @if (line(); as row) {
      <app-sheet variant="ios" title="Boeken als" (closed)="close()">
        <div body class="fin-sheet fin-bookas">
          <div class="booking-summary" #start tabindex="-1">
            <div><b>{{ title(row) }}</b><small>{{ state.accountLabel(row.account) }} · {{ day(row) }}</small></div>
            <strong>{{ signed(row.amountEur) }}</strong>
          </div>
          @if (chosen(); as current) {
            <button type="button" class="booking-current" [disabled]="busy()" (click)="select(null)">
              <app-icon [name]="icons[current.id]" [size]="18" /><span><b>{{ current.label }}</b><small>{{ current.sub }}</small></span>Wijzigen
            </button>
          } @else {
            <div class="booking-types">
              @for (group of groups(); track group.label) {
                @if (group.items.length) {
                  <div class="booking-group" role="group" [attr.aria-label]="group.label">
                    <h3>{{ group.label }}</h3>
                    @for (option of group.items; track option.id) {
                      <button type="button" class="booking-option" [disabled]="busy()" (click)="select(option.id)">
                        <app-icon [name]="icons[option.id]" [size]="18" />
                        <span><b>{{ option.label }}</b><small>{{ option.sub }}</small></span>
                        <app-icon name="chevron-right" [size]="14"/>
                      </button>
                    }
                  </div>
                }
              }
            </div>
          }
          @switch (choice()) {
            @case ('BANKKOSTEN') {
              <fieldset class="fin-bookas__field"><legend>Bankkosten</legend>
                <label><input type="radio" name="fee-where" [checked]="feeWhere() === 'COMPANY'" (change)="feeWhere.set('COMPANY')" />Algemene bankkost</label>
                <label><input type="radio" name="fee-where" [checked]="feeWhere() === 'CONTAINER'" (change)="chooseContainerFee()" />Bij een container…</label>
              </fieldset>
              @if (feeWhere() === 'CONTAINER') {
                <input class="input" type="search" placeholder="PO-nummer, alias of leverancier" aria-label="Container zoeken" [value]="feeQuery()" (input)="feeQuery.set($any($event.target).value)" />
                <div class="fin-bookas__options" role="radiogroup" aria-label="Container">
                  @for (container of feeShown(); track container.orderId) {
                    <label class="fin-bookas__option" [class.is-on]="feeOrder() === container.orderId"><input type="radio" name="fee-container" [checked]="feeOrder() === container.orderId" (change)="feeOrder.set(container.orderId)" />
                      <span><b>{{ container.number }}{{ container.alias ? ' · ' + container.alias : '' }}</b><small>{{ containerSub(container) }}</small></span></label>
                  } @empty { <p class="fin-hint">Geen container gevonden.</p> }
                </div>
              }
            }
            @case ('CANCELLATION') {
              <fieldset class="fin-bookas__field fin-bookas__cancellation"><legend>Kies de tegenboeking</legend>
                <p class="fin-hint">Kies de terugbetaling of oorspronkelijke afschrijving met exact het tegengestelde bedrag. Beide bankregels worden samen als annulatie geboekt, zonder factuur of kost.</p>
                @for (other of cancellationLegs(); track other.id) {
                  <label class="fin-bookas__option" [class.is-on]="cancellationLeg() === other.id">
                    <input type="radio" name="cancellation-leg" [checked]="cancellationLeg() === other.id" [disabled]="busy()" (change)="cancellationLeg.set(other.id)" />
                    <span><b>{{ title(other) }} · {{ signed(other.amountEur) }}</b><small>{{ day(other) }} · {{ state.accountLabel(other.account) }}</small>@if (other.reference) { <small>{{ other.reference }}</small> }</span>
                  </label>
                } @empty {
                  <p class="fin-hint">Geen vrije tegenboeking met {{ signed(-row.amountEur) }} gevonden. Is de tegenboeking al geboekt? Open die transactie en kies eerst ‘Boeking ongedaan maken’ of ‘Koppeling losmaken’.</p>
                }
                @if (selectedCancellation(); as other) {
                  <p class="fin-bookas__pair" role="status">Samen boeken: {{ signed(row.amountEur) }} op {{ day(row) }} en {{ signed(other.amountEur) }} op {{ day(other) }}. Saldo samen: {{ signed(0) }}. Ongedaan maken maakt beide bankregels vrij.</p>
                }
              </fieldset>
            }
            @case ('INTERNAL_TRANSFER') {
              <fieldset class="fin-bookas__field"><legend>Andere kant</legend>
                @for (other of legs(); track other.id) {
                  <label><input type="radio" name="leg" [checked]="leg() === '' + other.id" (change)="leg.set('' + other.id)" />{{ legText(row, other) }}</label>
                }
                <label><input type="radio" name="leg" [checked]="leg() === none" (change)="leg.set(none)" />Andere kant staat niet in Enrosed</label>
              </fieldset>
            }
            @case ('VAT') {
              <fieldset class="booking-quarter">
                <legend>Voor welk kwartaal?</legend>
                <div>
                  @for (option of periods().options; track option) {
                    <button type="button" [attr.aria-pressed]="period() === option" [disabled]="busy()" (click)="period.set(option)">{{ periodText(option) }}</button>
                  }
                </div>
                <p>{{ row.amountEur < 0 ? 'Btw-betaling' : 'Btw-terugbetaling' }} · <b>{{ periodText(period()) }}</b> · {{ signed(row.amountEur) }}</p>
              </fieldset>
            }
          }
          @if (choice() && choice() !== 'COST' && choice() !== 'BANKKOSTEN' && choice() !== 'RENTE' && choice() !== 'RECEIVED_DOCUMENT') {
            <label class="fin-field fin-bookas__field"><span>Notitie{{ choice() === 'OTHER' ? '' : ' (optioneel)' }}</span>
              <input class="input" maxlength="300" [placeholder]="choice() === 'OTHER' ? 'Bijv. borg terug van verhuurder' : ''" [value]="note()" (input)="note.set($any($event.target).value)" /></label>
          }
          @if (!state.cashRound()) { <p class="fin-hint">Interne overboeking, btw, lening, kapitaal, privé en andere kunnen zodra de server bijgewerkt is.</p> }
          @if (error()) { <p class="fin-error" role="alert">{{ error() }}</p> }
        </div>
        <div foot class="fin-sheet__foot">
          <button class="btn" type="button" (click)="close()">Annuleren</button>
          @if (choice()) {
            <button class="btn btn--primary" type="button" [disabled]="!ready()" (click)="book(row)">{{ busy() ? 'Boeken…' : actionLabel() }}</button>
          }
        </div>
      </app-sheet>
    }
  `,
})
export class BookAsSheet {
  readonly state = inject(FinanceState);
  private readonly banking = inject(BankingApi);
  private readonly ui = inject(Ui);
  readonly none = NONE;
  readonly line = computed(() => { const line = this.state.bookAsLine(); return line ? this.state.bankStatements().find((row) => row.id === line.id) ?? line : null; });
  readonly choice = signal<Choice | null>(null);
  readonly leg = signal<string>(NONE);
  readonly cancellationLeg = signal<number | null>(null);
  readonly period = signal('');
  readonly note = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  /** Bankkosten: a company cost ("Algemene bankkost", today's) or a container's Transactiekosten. */
  readonly feeWhere = signal<'COMPANY' | 'CONTAINER'>('COMPANY');
  readonly feeOrder = signal<number | null>(null);
  readonly feeQuery = signal('');
  /** The containers of this charge's own transfer, from the detail's Transactiekosten card: they lead the picker. */
  readonly feeFirst = signal<readonly number[]>([]);
  /** Non-concept, non-archived containers: the transfer's own (feeFirst), then those with a supplier transfer near this line (feeContainers). */
  readonly feeRanked = computed<RankedFeeContainer[]>(() => {
    const row = this.line();
    if (!row) return [];
    const suppliers = new Map(this.state.suppliers().filter((item) => item.id != null).map((item) => [item.id!, item.name]));
    const containers = this.state.purchaseViews().filter((view) => view.order.status !== 'CONCEPT' && !view.order.archivedAt)
      .map((view) => ({ orderId: view.order.id, number: view.order.number, alias: view.order.alias ?? null, supplier: suppliers.get(view.order.supplierId ?? -1) ?? '' }));
    return feeContainers(row, containers, this.state.bankStatements(), this.state.payments(), (line) => this.state.lineDay(line), (key) => this.state.canonicalAccount(key),
      this.feeFirst());
  });
  readonly feeShown = computed(() => {
    const rows = filterFeeContainers(this.feeRanked(), this.feeQuery()).slice(0, FEE_ROWS);
    const chosen = this.feeRanked().find((row) => row.orderId === this.feeOrder());
    return chosen && !rows.includes(chosen) ? [chosen, ...rows] : rows;
  });

  readonly options = computed(() => {
    const row = this.line();
    if (!row) return [];
    const outgoing = row.amountEur < 0;
    const all: { id: Choice; label: string; sub: string; round: boolean }[] = [
      ...(outgoing && !this.state.archivedBankLine(row) ? [{ id: 'COST' as const, label: 'Nieuwe kost of bon', sub: 'Bedrag en datum overnemen van de bank', round: false }] : []),
      { id: 'CANCELLATION', label: 'Annulatie', sub: 'Afschrijving en terugbetaling koppelen', round: true },
      { id: 'RECEIVED_DOCUMENT', label: 'Ontvangen document', sub: 'Factuur of creditnota uit Odoo', round: false },
      ...(outgoing ? [{ id: 'BANKKOSTEN' as const, label: 'Bankkosten', sub: 'Algemeen of bij een container', round: false },
        { id: 'RENTE' as const, label: 'Rente', sub: 'Wordt een kost (vrijgesteld van btw)', round: false }] : []),
      { id: 'INTERNAL_TRANSFER', label: 'Interne overboeking', sub: 'Naar of van een andere eigen rekening', round: true },
      { id: 'VAT', label: outgoing ? 'Btw-betaling' : 'Btw-terugbetaling', sub: 'Kwartaal kiezen', round: true },
      { id: 'LOAN', label: 'Lening', sub: 'Opgenomen of terugbetaald', round: true },
      { id: 'CAPITAL', label: 'Kapitaal', sub: 'Inbreng of uitkering', round: true },
      { id: 'PRIVATE', label: 'Privé', sub: 'Geen bedrijfsgeld', round: true },
      { id: 'OTHER', label: 'Andere', sub: 'Met een korte uitleg', round: true },
    ];
    return all.filter((option) => !option.round || this.state.cashRound());
  });
  readonly icons: Record<Choice, string> = {
    TICA_SETTLEMENT: 'receipt', COST: 'plus', RECEIVED_DOCUMENT: 'document', CANCELLATION: 'close', BANKKOSTEN: 'bank', RENTE: 'bank',
    INTERNAL_TRANSFER: 'order', VAT: 'receipt', LOAN: 'bank', CAPITAL: 'analytics', PRIVATE: 'customers', OTHER: 'more',
  };
  readonly groups = computed(() => {
    const group = (label: string, ids: Choice[]) => ({ label, items: ids.flatMap(id => this.options().filter(item => item.id === id)) });
    return [
      group('Facturen en kosten', ['COST', 'RECEIVED_DOCUMENT', 'BANKKOSTEN', 'RENTE']),
      group('Betalingen en btw', ['VAT', 'INTERNAL_TRANSFER', 'CANCELLATION']),
      group('Overige', ['LOAN', 'CAPITAL', 'PRIVATE', 'OTHER']),
    ];
  });
  readonly chosen = computed(() => this.options().find(item => item.id === this.choice()));
  readonly actionLabel = computed(() => {
    switch (this.choice()) {
      case 'COST': case 'RENTE': return 'Kost invullen';
      case 'BANKKOSTEN': return this.feeWhere() === 'COMPANY' ? 'Kost controleren' : 'Bankkost boeken';
      case 'RECEIVED_DOCUMENT': return 'Document kiezen';
      case 'CANCELLATION': return 'Beide als annulatie boeken';
      case 'VAT': return 'Boeken voor ' + this.periodText(this.period());
      default: return 'Boeken';
    }
  });
  private readonly injector = inject(Injector);
  private readonly start = viewChild<ElementRef<HTMLElement>>('start');
  select(choice: Choice | null): void {
    this.choice.set(choice);
    this.error.set('');
    afterNextRender(() => {
      const first = this.start()?.nativeElement;
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }, { injector: this.injector });
  }

  readonly legs = computed(() => {
    const row = this.line();
    if (!row) return [];
    const active = new Set(this.state.accountOptions().map((option) => option.key));
    return transferCandidates(row, this.state.bankStatements().filter((line) => this.state.officialBankLine(line)), (line) => this.state.lineDay(line),
      (key) => this.state.canonicalAccount(key), (key) => active.has(key));
  });
  readonly periods = computed(() => vatPeriods(this.state.today(), this.line() ? this.state.lineDay(this.line()!) : this.state.today()));
  readonly cancellationLegs = computed(() => {
    const row = this.line();
    return row ? cancellationCandidates(row, this.state.bankStatements().filter((line) => this.state.officialBankLine(line)), (line) => this.state.lineDay(line)) : [];
  });
  readonly selectedCancellation = computed(() => this.cancellationLegs().find((line) => line.id === this.cancellationLeg()) ?? null);
  readonly ready = computed(() => {
    const choice = this.choice();
    const row = this.line();
    if (!choice || !this.chosen() || this.busy() || !row || allocatedLine(row)) return false;
    if (choice === 'CANCELLATION') return !!this.selectedCancellation();
    if (choice === 'OTHER') return !!this.note().trim();
    if (choice === 'BANKKOSTEN' && this.feeWhere() === 'CONTAINER') return this.feeOrder() !== null;
    if (choice === 'VAT') return /^\d{4}-Q[1-4]$/.test(this.period());
    return true;
  });

  /** The line by its id: a refreshed list keeps what is chosen. */
  private readonly lineKey = computed(() => this.line()?.id ?? null);

  constructor() {
    effect(() => { const id = this.lineKey(); untracked(() => this.reset(id)); });
  }

  /**
   * A new line: no choice yet, the nearest other leg and the quarter before the line's preselected; from the detail's
   * Transactiekosten card (FinanceState.bookAsFee, taken once) on Bankkosten, at its container when that one can be
   * picked, with the transfer's containers leading, or on Algemene bankkost.
   */
  reset(id: number | null): void {
    const preset = this.state.bookAsFee();
    if (preset) this.state.bookAsFee.set(null);
    const fee = preset && preset.lineId === id ? preset : null;
    this.choice.set(fee ? 'BANKKOSTEN' : null); this.note.set(''); this.error.set(''); this.cancellationLeg.set(null); this.feeWhere.set(fee?.where ?? 'COMPANY'); this.feeQuery.set('');
    this.feeFirst.set(fee?.first ?? []);
    this.feeOrder.set(fee?.orderId != null && this.feeRanked().some((row) => row.orderId === fee.orderId) ? fee.orderId : null);
    this.leg.set(this.legs()[0] ? String(this.legs()[0].id) : NONE);
    this.period.set(this.periods().preferred);
  }

  close(): void { if (!this.busy()) this.state.bookAsLine.set(null); }
  /** "Bij een container…": the container with a supplier transfer nearest this line starts chosen. */
  chooseContainerFee(): void {
    this.feeWhere.set('CONTAINER');
    if (this.feeOrder() === null) this.feeOrder.set(this.feeRanked().find((row) => row.near)?.orderId ?? null);
  }
  /** The supplier on every row, and why it comes first. */
  containerSub(container: RankedFeeContainer): string {
    return [container.supplier || 'Leverancier onbekend', container.near].filter(Boolean).join(' · ');
  }

  async book(row: BankStatementLine): Promise<void> {
    const choice = this.choice();
    if (!choice || !this.ready()) return;
    if (choice === 'BANKKOSTEN' && this.feeWhere() === 'CONTAINER') {
      // Transactiekosten of the container: a Bijkomende kosten payment on this line (FinanceState.bookContainerFee says so in its toast).
      this.busy.set(true); this.error.set('');
      try {
        const failure = await this.state.bookContainerFee(row, this.feeOrder()!, false);
        if (failure) this.error.set(failure); else this.state.bookAsLine.set(null);
      } finally {
        this.busy.set(false);
      }
      return;
    }
    if (choice === 'COST') {
      this.state.bookAsLine.set(null);
      this.state.openCostFromBank(row);
      return;
    }
    if (choice === 'RECEIVED_DOCUMENT') {
      this.state.bookAsLine.set(null);
      this.state.receivedDocumentLine.set(row.id);
      this.state.inspectItem({ kind: 'line', id: row.id });
      return;
    }
    if (choice === 'BANKKOSTEN' || choice === 'RENTE') {
      const gross = Math.abs(row.amountEur);
      this.state.bookAsLine.set(null);
      this.state.openCostFromBank(row, { category: 'VERZEKERING', description: choice === 'BANKKOSTEN' ? 'Bankkosten' : 'Rente', party: row.counterparty || null,
        vatRegime: 'EXEMPT', vatRegimeConfirmed: true, vatPct: 0, supplierCountry: 'BE', costKind: 'SERVICES', expenseType: 'STANDARD', vatDeductiblePct: 100, taxDeductiblePct: 100,
        amountInclEur: gross, amountExclEur: gross }, [], { statement: true });
      return;
    }
    this.busy.set(true); this.error.set('');
    try {
      const transferLineId = choice === 'CANCELLATION' ? this.selectedCancellation()!.id
        : choice === 'INTERNAL_TRANSFER' && this.leg() !== NONE ? Number(this.leg()) : null;
      const result = await this.banking.classify(row.id, { classification: choice, note: this.note().trim() || null, transferLineId, vatPeriod: choice === 'VAT' ? this.period() : null });
      this.state.bankStatements.update((rows) => rows.map((line) => result.lines.find((saved) => saved.id === line.id) ?? line));
      this.state.bookAsLine.set(null);
      this.state.flash(row.id);
      void this.state.refreshBank();
      this.ui.toast(choice === 'CANCELLATION' ? 'Beide bankregels als annulatie geboekt' : `Geboekt als ${CLASSIFICATION_LABEL[choice]}`, 'ok', { label: 'Ongedaan maken', run: () => void this.state.unclassifyLine(result.lines.find((line) => line.id === row.id) ?? row) });
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'Boeken mislukt'));
    } finally {
      this.busy.set(false);
    }
  }

  legText(row: BankStatementLine, other: BankStatementLine): string {
    const day = this.state.lineDay(other);
    return `${this.state.accountLabel(other.account)} · ${day.slice(8, 10)}/${day.slice(5, 7)} · ${this.signed(other.amountEur)} · ${legDistance(this.state.lineDay(row), day)}`;
  }
  periodText(period: string): string { return `Q${period.slice(6)} ${period.slice(0, 4)}`; }
  signed(value: number): string { return `${value > 0 ? '+ ' : value < 0 ? '− ' : ''}${formatEuro(Math.abs(value))}`; }
  /** The line's clean title (bankTextOf), as its row on Transacties reads. */
  title(row: BankStatementLine): string { return bankTextOf(row).title; }
  day(row: BankStatementLine): string { const day = this.state.lineDay(row); return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`; }
}
