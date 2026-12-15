import { Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { imageAsPdf, isConvertibleImage } from '../../shared/image-to-pdf';
import type { BankStatementLine } from '../../core/api/banking-api';
import { FinanceApi } from '../../core/api/finance-api';
import { InvoiceReadingApi } from '../../core/api/invoice-reading-api';
import type { InvoiceReading } from '../../core/api/invoice-reading-api';
import type { CompanyCost, Currency, Payee } from '../../core/api/models';
import type { AiFillNote } from '../../shared/ai-fill-note';
import { Ui } from '../../shared/ui';
import type { InvoiceSheetAction } from '../purchasing/purchase-invoice-sheet';
import { cleanVatNumber, isValidVatNumber } from './cost-countries';
import { partyRegimeOf } from './cost-regime-fields';
import { cashTotalOf } from './finance-metrics';
import { blankCost } from './finance-sections';
import { FinanceState, formatEuro } from './finance-state';
import { invoiceAmounts, proposalLine, proposeInvoice } from './invoice-match';
import type { InvoiceProposal } from './invoice-match';
import { partyKey } from './party-suggestions';

/** What the server can read: PDF and photos up to 20 MB (the server sniffs the bytes again). */
const READABLE = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/i;
const READABLE_NAME = /\.(pdf|jpe?g|png|webp|gif)$/i;
const MAX_BYTES = 20 * 1024 * 1024;
export const NOT_READ = 'Niet automatisch gelezen';

/** The facts a new "Aan wie" learns from the invoice it was first booked with. */
export interface PartyFacts { vatNumber: string | null; iban: string | null; country: string | null }

/** The banner of the cost sheet that is open now, tied to the draft it was opened with. */
export interface CostNoteEntry {
  draft: CompanyCost;
  note: AiFillNote | null;
  failed: string | null;
  filled: ReadonlySet<string>;
  /** A new name: what it learns after the save. */
  learn: PartyFacts | null;
  batchRow: number | null;
}

/** A recommendation shown in a transaction's detail after its own invoice was read. */
export interface LineAdvice {
  lineId: number;
  kind: 'container' | 'existing';
  proposal: InvoiceProposal;
  files: File[];
  fileName: string;
  /** "Als containerbetaling koppelen" was pressed: once linked, "Factuur toevoegen…" opens prefilled. */
  linking: boolean;
  batchRow: number | null;
}

/** One file of "Facturen lezen". */
export interface BatchRow {
  id: number;
  file: File;
  status: 'wait' | 'reading' | 'read' | 'failed' | 'done';
  proposal: InvoiceProposal | null;
  text: string;
}

/** The container invoice sheet hosted on the page, prefilled from a reading. */
export interface ContainerInvoiceOpen { orderId: number; action: InvoiceSheetAction; batchRow: number | null }

type ReadResult = { reading: InvoiceReading } | { failed: string };

const directlyReadable = (file: File): boolean => READABLE.test(file.type) || (!file.type && READABLE_NAME.test(file.name));
/* A photo the server cannot take as it is (HEIC from an iPhone) is read as the A4 PDF it is stored as. */
const isReadable = (file: File): boolean => file.size > 0 && file.size <= MAX_BYTES && (directlyReadable(file) || isConvertibleImage(file));
const statusOf = (failure: unknown): number => (failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0);
const serverMessage = (failure: unknown): string | null => {
  const body = (failure as { error?: { message?: unknown } | null })?.error;
  return body && typeof body === 'object' && typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null;
};
const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value) ? value as number : 0) * 100);
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
/** Reasons that speak of another transaction than the one at hand. */
const BANK_WORDS = /^(Bedrag gelijk aan transactie|Transactie van|Mededeling komt)/;

/**
 * Reading invoices with Claude on Kosten & bank (2026-12-10), provided by CostsPage beside FinanceState: whether the
 * server can read, one read at a time per act of the user (a drop, a pick, a photo), the proposal over the live data
 * (invoice-match.ts), and opening the right popup prefilled. It never saves, links or books: the popup's own button
 * does. When reading is not there or fails, everything opens as before, with one calm line "Niet automatisch gelezen".
 */
@Injectable()
export class InvoiceReadingState {
  private readonly state = inject(FinanceState);
  private readonly api = inject(InvoiceReadingApi);
  private readonly finance = inject(FinanceApi);
  private readonly ui = inject(Ui);
  private readonly injector = inject(Injector);

  /** The server reads invoices; false until its status said so, and after a failure or a 404. */
  readonly available = signal(false);
  private readonly ready: Promise<void>;
  /** Reads on their way. */
  private readonly reads = signal(0);
  readonly busy = computed(() => this.reads() > 0);
  /** The one dropped file being read now: its card, whose Annuleren opens the popup unfilled. */
  readonly progress = signal<{ ticket: number; fileName: string; files: File[] } | null>(null);
  private ticket = 0;
  /** The open transaction whose own invoice is being read ("Lezen…" on its upload). */
  readonly lineBusy = signal<number | null>(null);
  readonly costNote = signal<CostNoteEntry | null>(null);
  readonly advice = signal<LineAdvice | null>(null);
  readonly containerInvoice = signal<ContainerInvoiceOpen | null>(null);

  /* Facturen lezen */
  readonly batch = signal<BatchRow[]>([]);
  private batchId = 0;
  private batchRunning = false;
  /** The row whose popup is open: the sheet steps aside while its transaction is open. */
  readonly openRow = signal<{ id: number; lineId: number | null } | null>(null);
  /** The row whose Openen gets the focus next. */
  readonly focusRow = signal<number | null>(null);
  private rowSeen: number | null = null;
  readonly batchHidden = computed(() => {
    const open = this.openRow(), inspect = this.state.inspect();
    return !!open && open.lineId !== null && inspect?.kind === 'line' && inspect.id === open.lineId;
  });

  constructor() {
    this.ready = this.loadStatus();
    /* The phone home's '+' photo: read like a drop, once the status is known. */
    const intake = this.state.takeIntakeFiles();
    if (intake?.length) void this.ready.then(() => this.handleFiles(intake));
    else void this.state.takeMailFile()?.then((file) => (file ? this.ready.then(() => this.handleFiles([file])) : undefined));
    /* A closed cost sheet takes its banner along. */
    effect(() => {
      const draft = this.state.costDraft();
      untracked(() => { if (this.costNote() && this.costNote()!.draft !== draft) this.costNote.set(null); });
    });
    /* A row of Facturen lezen whose popup closed: the next one waits for its Openen; a linked transaction counts as booked. */
    effect(() => {
      const open = this.openRow();
      if (!open) return;
      const popup = !!this.state.costDraft() || !!this.containerInvoice() || this.batchHidden();
      const line = open.lineId !== null ? this.state.bankStatements().find((row) => row.id === open.lineId) : null;
      untracked(() => {
        if (line && (line.allocated || line.salesPaymentId != null)) this.markDone(open.id);
        /* The popup may open a moment later (a transaction goes through the address): close only one that was there. */
        if (popup) this.rowSeen = open.id;
        else if (this.rowSeen === open.id) this.closeRow();
      });
    });
  }

  private async loadStatus(): Promise<void> {
    try { this.available.set((await this.api.status()).available === true); } catch { this.available.set(false); }
  }

  readable(file: File | null | undefined): boolean { return !!file && isReadable(file); }

  /** Readings per file object this visit: a file from the mail read for its card is not sent again by "Gebruiken". */
  private readonly readings = new WeakMap<File, InvoiceReading>();

  /** One file to Claude; never throws. A cap answers the server's own sentence, everything else "Niet automatisch gelezen". */
  async read(file: File): Promise<ReadResult> {
    await this.ready;
    if (!this.available() || !isReadable(file)) return { failed: NOT_READ };
    const known = this.readings.get(file);
    if (known) return { reading: known };
    this.reads.update((count) => count + 1);
    try {
      const reading = await this.api.read(directlyReadable(file) ? file : await imageAsPdf(file));
      this.readings.set(file, reading);
      return { reading };
    }
    catch (failure) { return { failed: statusOf(failure) === 429 ? serverMessage(failure) ?? NOT_READ : NOT_READ }; }
    finally { this.reads.update((count) => count - 1); }
  }

  /** The proposal over what the page holds now. */
  propose(reading: InvoiceReading): InvoiceProposal {
    const state = this.state;
    return proposeInvoice(reading, {
      today: state.today(), parties: state.costParties(), costs: state.costs(), lines: state.suggestionInput().lines, lineDay: (line) => state.lineDay(line),
      views: state.purchaseViews(), suppliers: state.suppliers(), payables: state.containerPayables(), cashTotal: cashTotalOf,
      partyDefaults: (name) => state.partyDefaultsFor(name),
      partyRegime: (name, party) => {
        const hint = partyRegimeOf(name, party ?? state.costPartyFor(name), state.costs());
        return hint ? { country: hint.country, vatRegime: hint.vatRegime, regimeConfirmed: hint.regimeConfirmed } : null;
      },
    });
  }

  /** The page holds its data (a photo from the home '+' arrives before the first load is in). */
  private loaded(): Promise<void> {
    if (this.state.loadedAt()) return Promise.resolve();
    return new Promise((resolve) => {
      const watch = effect(() => { if (this.state.loadedAt()) { watch.destroy(); resolve(); } }, { injector: this.injector });
    });
  }

  /* ------------------------------------------------------------ entry points */

  /**
   * Files dropped on Kosten & bank, picked with "Kost uit bestand" or photographed with '+': one file is read and its
   * popup opens prefilled (the card shows meanwhile); several open "Facturen lezen". Without reading: the cost sheet
   * with the files queued, as before.
   */
  async handleFiles(files: readonly File[]): Promise<void> {
    if (!files.length) return;
    await this.ready;
    if (!this.available()) {
      this.state.openCost(null, files);
      if (files.some(isReadable)) this.tieNote(null, NOT_READ, new Set(), null, null);
      return;
    }
    /* A second drop while one file is still read: both go to Facturen lezen. */
    const earlier = this.progress();
    if (earlier) { this.ticket++; this.progress.set(null); this.startBatch([...earlier.files, ...files]); return; }
    if (files.length > 1) { this.startBatch(files); return; }
    const file = files[0];
    if (!isReadable(file)) { this.state.openCost(null, files); return; }
    const ticket = ++this.ticket;
    this.progress.set({ ticket, fileName: file.name, files: [...files] });
    const result = await this.read(file);
    await this.loaded();
    if (this.progress()?.ticket !== ticket) return;
    this.progress.set(null);
    if ('failed' in result) { this.openCostUnread(files, result.failed); return; }
    this.openProposal(this.propose(result.reading), [...files], file.name, null);
  }

  /** "Annuleren" on the card: the popup opens unfilled, the reading is dropped. */
  cancelProgress(): void {
    const open = this.progress();
    if (!open) return;
    this.ticket++;
    this.progress.set(null);
    this.state.openCost(null, open.files);
  }

  private openCostUnread(files: readonly File[], failed: string, batchRow: number | null = null): void {
    this.state.openCost(null, files);
    this.tieNote(null, failed, new Set(), null, batchRow);
  }

  /** The popup a proposal asks for (F2). */
  openProposal(proposal: InvoiceProposal, files: File[], fileName: string, batchRow: number | null): void {
    const note: AiFillNote = { fileName, reasons: proposal.reasons, warnings: proposal.warnings };
    switch (proposal.target) {
      case 'cost': this.openCostFrom(proposal, files, note, batchRow); return;
      case 'cost-existing': {
        const cost = this.state.costs().find((row) => row.id === proposal.duplicate?.id) ?? proposal.duplicate!;
        this.state.openCost(cost, files);
        this.tieNote({ ...note, title: 'Deze factuur staat al als kost' }, null, new Set(), null, batchRow);
        return;
      }
      case 'container': {
        const container = proposal.container;
        if (container && proposal.bankLine) {
          this.advice.set({ lineId: proposal.bankLine.id, kind: 'container', proposal, files, fileName, linking: false, batchRow });
          if (batchRow !== null) this.openRow.set({ id: batchRow, lineId: proposal.bankLine.id });
          this.state.openLine(proposal.bankLine.id);
          return;
        }
        if (container) {
          this.containerInvoice.set({ orderId: container.orderId, action: this.containerAction(proposal, files[0] ?? null, container.payee, note), batchRow });
          return;
        }
        this.openCostFrom(proposal, files, { ...note, warnings: ['Lijkt een containerfactuur, maar ik vond geen container', ...note.warnings] }, batchRow);
        return;
      }
      default: {
        const credit = proposal.reading.kind === 'CREDIT_NOTE';
        const text = proposal.target === 'sales' ? 'Dit lijkt een verkoopfactuur van Enrosed zelf'
          : credit ? `Dit is een creditnota${proposal.partyName ? ' van ' + proposal.partyName : ''}: koppel ze bij de transactie of via Peppol / Odoo` : 'Dit lijkt geen factuur';
        const line = credit ? proposal.bankLine ?? proposal.bankChoices[0]?.line ?? null : null;
        if (batchRow !== null) this.openRow.set(null);
        this.ui.toast(text, 'ok', line ? { label: 'Transactie bekijken', run: () => this.state.openLine(line.id) }
          : credit ? undefined : { label: 'Toch als kost boeken', run: () => this.openCostFrom(proposal, files, note, batchRow) });
      }
    }
  }

  /** A new cost from the proposal: on its transaction when one was found, else on its own. */
  openCostFrom(proposal: InvoiceProposal, files: File[], note: AiFillNote, batchRow: number | null): void {
    const learn = this.learnable(proposal);
    if (proposal.bankLine) {
      const bank = this.bankPrefill(proposal, proposal.bankLine);
      this.state.openCostFromBank(proposal.bankLine, bank.prefill, files);
      this.tieNote({ ...note, warnings: [...new Set([...note.warnings, ...bank.warnings])] }, null, bank.filled, learn, batchRow);
      return;
    }
    this.state.openCost({ ...blankCost(this.state.today()), ...proposal.costDraft, id: null }, files);
    this.tieNote(note, null, proposal.filled, learn, batchRow);
  }

  /** The banner goes with the draft just opened (none when the open was refused). */
  private tieNote(note: AiFillNote | null, failed: string | null, filled: ReadonlySet<string>, learn: PartyFacts | null, batchRow: number | null): void {
    const draft = this.state.costDraft();
    this.costNote.set(draft ? { draft, note, failed, filled, learn, batchRow } : null);
    if (batchRow !== null) this.openRow.set(draft ? { id: batchRow, lineId: null } : null);
  }

  /** The banner of the cost sheet showing `draft`. */
  noteFor(draft: CompanyCost | null): CostNoteEntry | null {
    const entry = this.costNote();
    return entry && draft && entry.draft === draft ? entry : null;
  }

  /**
   * The prefill of a cost on a transaction (F3): everything from the invoice, but the amount stays the bank's unless
   * the invoice's euro total is it (then the invoice's split excl./btw), and the day stays the bank's for the payment.
   */
  bankPrefill(proposal: InvoiceProposal, line: BankStatementLine): { prefill: Partial<CompanyCost>; warnings: string[]; filled: Set<string> } {
    const { amountExclEur: _excl, amountInclEur: _incl, vatPct, paidOn: _paid, ...rest } = proposal.costDraft;
    const gross = Math.round(-line.amountEur * 100) / 100;
    const exact = proposal.totalEur !== null && Math.abs(cents(gross) - cents(proposal.totalEur)) <= 2;
    const filled = new Set([...proposal.filled].filter((key) => !['amountExclEur', 'amountInclEur', 'vatPct', 'paidOn'].includes(key)));
    const warnings: string[] = [];
    let amounts: Pick<CompanyCost, 'amountExclEur' | 'amountInclEur' | 'vatPct'> | null;
    if (exact) {
      amounts = { amountExclEur: proposal.costDraft.amountExclEur ?? gross, amountInclEur: proposal.costDraft.amountInclEur ?? null, vatPct: vatPct ?? null };
      for (const key of ['amountExclEur', 'amountInclEur', 'vatPct']) if (proposal.filled.has(key)) filled.add(key);
    } else {
      amounts = invoiceAmounts(rest.vatRegime ?? null, { incl: gross, excl: null, vat: null, pct: vatPct ?? null }, vatPct ?? null);
      if (vatPct != null) filled.add('vatPct');
      if (proposal.totalEur !== null) warnings.push(`Factuur ${formatEuro(proposal.totalEur)} — transactie ${formatEuro(gross)}`);
    }
    return { prefill: { ...rest, ...(amounts ?? {}) }, warnings, filled };
  }

  /** A new name, or a known one that misses some of them, learns the VAT number, IBAN and country of the invoice (valid ones only; afterCostSaved fills only empty fields). */
  learnable(proposal: InvoiceProposal): PartyFacts | null {
    const known = proposal.party;
    if (!proposal.partyNew && !(known && (!known.vatNumber || !known.iban || !known.country))) return null;
    const supplier = proposal.reading.supplier;
    const vat = cleanVatNumber(supplier?.vatNumber);
    const iban = (supplier?.iban ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const country = (supplier?.country ?? '').toUpperCase();
    const facts = { vatNumber: vat && isValidVatNumber(vat) ? vat : null, iban: /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) ? iban : null, country: /^[A-Z]{2}$/.test(country) ? country : null };
    return facts.vatNumber || facts.iban || facts.country ? facts : null;
  }

  /**
   * After a cost from a reading was saved: the batch row is booked, and a name the server just added takes the VAT
   * number, IBAN and country of the invoice (only fields it has none of; quietly, a failure changes nothing).
   */
  async afterCostSaved(saved: CompanyCost, facts: PartyFacts | null, batchRow: number | null): Promise<void> {
    if (batchRow != null) this.markDone(batchRow);
    const name = saved.party?.trim();
    if (!facts || !name) return;
    try {
      await this.state.reload(['parties']);
      const party = this.state.costParties().find((row) => partyKey(row.name) === partyKey(name) || (row.aliases ?? []).some((alias) => partyKey(alias) === partyKey(name)));
      if (!party?.id || (party.vatNumber && party.iban && party.country)) return;
      const updated = await this.finance.updateCostParty(party.id, { ...party, vatNumber: party.vatNumber || facts.vatNumber, iban: party.iban || facts.iban,
        country: party.country || facts.country });
      this.state.costParties.update((rows) => rows.map((row) => (row.id === updated.id ? updated : row)));
    } catch { /* the name stays as the server made it */ }
  }

  /* ------------------------------------------------------- at a transaction */

  /**
   * "Factuur of bon zelf opladen" (and a drop on the transaction): the file is read first. A container invoice or one
   * that is already a cost becomes a recommendation in the detail; anything else opens the cost on this transaction
   * prefilled, the amount the bank's unless the invoice's total is it.
   */
  async readForLine(line: BankStatementLine, files: File[]): Promise<void> {
    if (!files.length) return;
    await this.ready;
    const file = files[0];
    if (!this.available() || !isReadable(file)) {
      this.state.openCostFromBank(line, {}, files);
      if (isReadable(file)) this.tieNote(null, NOT_READ, new Set(), null, null);
      return;
    }
    this.lineBusy.set(line.id);
    const result = await this.read(file);
    if (this.lineBusy() === line.id) this.lineBusy.set(null);
    if ('failed' in result) {
      this.state.openCostFromBank(line, {}, files);
      this.tieNote(null, result.failed, new Set(), null, null);
      return;
    }
    const proposal = this.propose(result.reading);
    if (proposal.target === 'container' && proposal.container) {
      this.advice.set({ lineId: line.id, kind: 'container', proposal, files, fileName: file.name, linking: false, batchRow: null });
      return;
    }
    if (proposal.target === 'cost-existing' && proposal.duplicate) {
      this.advice.set({ lineId: line.id, kind: 'existing', proposal, files, fileName: file.name, linking: false, batchRow: null });
      return;
    }
    this.openCostOnLine(proposal, line, files, file.name);
  }

  /** The cost on this transaction from the proposal ("Toch als kost boeken" too). */
  openCostOnLine(proposal: InvoiceProposal, line: BankStatementLine, files: File[], fileName: string, batchRow: number | null = null): void {
    const bank = this.bankPrefill(proposal, line);
    const exact = !bank.warnings.length && proposal.totalEur !== null;
    const reasons = [...(exact ? ['Bedrag gelijk aan deze transactie'] : []), ...proposal.reasons.filter((reason) => !BANK_WORDS.test(reason))].slice(0, 4);
    const warnings = [...proposal.warnings.filter((warning) => !warning.startsWith('Factuur €')), ...bank.warnings,
      ...(proposal.target === 'sales' ? ['Lijkt een verkoopfactuur van Enrosed zelf'] : proposal.target === 'other' ? ['Lijkt geen aankoopfactuur'] : [])];
    this.state.openCostFromBank(line, bank.prefill, files);
    this.tieNote({ fileName, reasons, warnings }, null, bank.filled, this.learnable(proposal), batchRow);
  }

  /** The recommendation of a transaction, while it is the one on screen. */
  adviceFor(lineId: number | null | undefined): LineAdvice | null {
    const advice = this.advice();
    return advice && advice.lineId === lineId ? advice : null;
  }

  /* ---------------------------------------------------- container invoices */

  /** The purchase invoice sheet's action for a read container invoice: payee, number, date, amount and currency, the file, the banner. */
  containerAction(proposal: InvoiceProposal | null, file: File | null, payee: Payee, note: AiFillNote | null, failed: string | null = null): InvoiceSheetAction {
    const reading = proposal?.reading;
    const currency = (reading?.currency ?? 'EUR').toUpperCase();
    const known: Currency | null = currency === 'EUR' || currency === 'USD' || currency === 'CNY' ? currency : null;
    const amount = reading ? reading.totalIncl ?? reading.totalExcl : null;
    /* The sheet takes USD and CNY itself: only another currency needs a word. */
    const warnings = [...(note?.warnings ?? []).filter((warning) => !warning.startsWith('Factuur in ') && !warning.startsWith('Meerdere btw-tarieven')),
      ...(reading && !known ? [`Factuur in ${currency}: vul het bedrag in EUR, USD of CNY in`] : [])];
    return { payee, prefill: { number: reading?.invoiceNumber?.trim().slice(0, 64) ?? null, invoiceDate: reading?.invoiceDate ?? null,
      amount: known ? amount ?? null : null, currency: known, file },
      note: note ? { ...note, warnings } : null, noteFailed: failed };
  }

  /** "Factuur toevoegen…" with a picked file: read it, then the sheet's action with what it says (or the file alone). */
  async readContainerFile(file: File, payee: Payee): Promise<InvoiceSheetAction> {
    const result = await this.read(file);
    if ('failed' in result) return this.containerAction(null, file, payee, null, result.failed);
    const proposal = this.propose(result.reading);
    return this.containerAction(proposal, file, payee, { fileName: file.name, reasons: proposal.reasons.filter((reason) => !BANK_WORDS.test(reason)),
      warnings: proposal.warnings.filter((warning) => !warning.startsWith('Factuur €')) });
  }

  /** The page's container invoice sheet was saved. */
  containerSaved(): void {
    const open = this.containerInvoice();
    this.containerInvoice.set(null);
    if (open?.batchRow != null) this.markDone(open.batchRow);
  }

  /* ------------------------------------------------------- an existing cost */

  /**
   * A file dropped on a cost row is attached as before; when the cost lacks its number or amount, the file is read
   * too and a toast offers "Gegevens uit factuur invullen": the cost sheet with only the empty fields filled.
   */
  async afterRowAttach(cost: CompanyCost, files: readonly File[]): Promise<void> {
    const file = files.find((row) => isReadable(row));
    const amountless = !(cost.amountExclEur > 0) && !((cost.amountInclEur ?? 0) > 0);
    if (!file || !cost.id || (cost.reference?.trim() && !amountless)) return;
    await this.ready;
    if (!this.available()) return;
    const result = await this.read(file);
    if ('failed' in result) return;
    const proposal = this.propose(result.reading);
    const draft = proposal.costDraft, patch: Partial<CompanyCost> = {}, filled = new Set<string>();
    const take = <K extends keyof CompanyCost>(key: K, empty: boolean): void => {
      if (empty && draft[key] !== undefined) { patch[key] = draft[key] as CompanyCost[K]; filled.add(key); }
    };
    take('reference', !cost.reference?.trim());
    take('dueDate', !cost.dueDate);
    take('party', !cost.party?.trim());
    if (amountless) { take('amountExclEur', true); take('amountInclEur', true); take('vatPct', true); }
    if (!filled.size) return;
    this.ui.toast('Factuur gelezen', 'ok', { label: 'Gegevens uit factuur invullen', run: () => {
      const current = this.state.costs().find((row) => row.id === cost.id) ?? cost;
      this.state.openCost({ ...current, ...patch });
      this.tieNote({ fileName: file.name, reasons: proposal.reasons.filter((reason) => !BANK_WORDS.test(reason)), warnings: proposal.warnings }, null, filled, null, null);
    } });
  }

  /* ------------------------------------------------------- Facturen lezen */

  private startBatch(files: readonly File[]): void {
    const rows = files.map((file): BatchRow => ({ id: ++this.batchId, file, status: isReadable(file) ? 'wait' : 'failed', proposal: null, text: isReadable(file) ? '' : NOT_READ }));
    this.batch.update((current) => [...current.filter((row) => row.status !== 'done'), ...rows]);
    void this.runBatch();
  }

  /** One after another, never in parallel. */
  private async runBatch(): Promise<void> {
    if (this.batchRunning) return;
    this.batchRunning = true;
    try {
      for (;;) {
        const next = this.batch().find((row) => row.status === 'wait');
        if (!next) break;
        this.patchRow(next.id, { status: 'reading' });
        const result = await this.read(next.file);
        if (!this.batch().some((row) => row.id === next.id)) continue;
        if ('failed' in result) { this.patchRow(next.id, { status: 'failed', text: result.failed }); continue; }
        await this.loaded();
        const proposal = this.propose(result.reading);
        this.patchRow(next.id, { status: 'read', proposal, text: proposalLine(proposal) });
      }
    } finally { this.batchRunning = false; }
  }

  private patchRow(id: number, patch: Partial<BatchRow>): void {
    this.batch.update((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  /** "Openen" on a row: its popup, as a single drop would open it. */
  openBatchRow(id: number): void {
    const row = this.batch().find((item) => item.id === id);
    if (!row || row.status === 'reading' || row.status === 'wait') return;
    this.openRow.set({ id, lineId: null });
    if (row.proposal) this.openProposal(row.proposal, [row.file], row.file.name, id);
    else this.openCostUnread([row.file], row.text || NOT_READ, id);
  }

  private markDone(id: number): void {
    this.patchRow(id, { status: 'done' });
  }

  /** The row's popup closed: the next row that waits for its Openen takes the focus. */
  private closeRow(): void {
    const open = this.openRow();
    this.openRow.set(null);
    if (this.advice()?.batchRow === open?.id && !this.advice()?.linking) this.advice.set(null);
    const rows = this.batch();
    const from = rows.findIndex((row) => row.id === open?.id);
    const next = [...rows.slice(from + 1), ...rows.slice(0, Math.max(0, from))].find((row) => row.status === 'read' || row.status === 'failed');
    this.focusRow.set(next?.id ?? null);
  }

  closeBatch(): void {
    this.batch.set([]);
    this.openRow.set(null);
  }

  /** "12/11 · € 240,00" of a transaction, for the recommendation. */
  lineText(line: BankStatementLine): string {
    return `${ddmm(this.state.lineDay(line))} · ${formatEuro(Math.abs(line.amountEur))}`;
  }
}
