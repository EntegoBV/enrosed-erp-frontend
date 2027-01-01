import { Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { settledLine } from '../../shared/bank-open';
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
import type { SharedInvoice } from './finance-state';
import { SharedFilesApi } from '../../core/api/shared-files-api';
import { WorkQueue } from '../../core/api/work-queue';
import { doubtLine } from './invoice-facts';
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
  /** The reading behind it (2026-12-17): the popup fills itself from it. */
  proposal?: InvoiceProposal | null;
  /** A file the popup reads itself as soon as it is open (it opens at once, with the document in view). */
  readFile?: File | null;
  /** The rest of an invoice whose import VAT is booked (2026-12-17): that first cost does not count as this one booked. */
  rest?: InvoiceRest | null;
}

/**
 * A customs invoice holds the import VAT and other charges, paid in one transfer (2026-12-17). After its VAT was booked
 * the rest is offered: the same file, the same reading (no second AI call), the amount that is left of the invoice.
 */
export interface InvoiceRest { lineId: number | null; files: readonly File[]; reading: InvoiceReading; restEur: number; costId: number }

/** Lines of the import VAT itself, not of the rest. */
const VAT_LINE = /\b(btw|vat|tva|mwst|ust|invoer-?btw|import ?vat|eust)\b/i;

/**
 * What is left of a customs invoice beside its import VAT, or 0 (euro invoices only). `vat`: the import VAT as he books it
 * (he may have mended what was read); without it the VAT that was read.
 */
export function restBesideVat(reading: InvoiceReading | null, vat: number | null | undefined = reading?.vatAmount): number {
  if (!reading || (reading.currency ?? 'EUR').toUpperCase() !== 'EUR' || !reading.totalIncl || !vat) return 0;
  const rest = Math.round(reading.totalIncl * 100) - Math.round(Math.abs(vat) * 100);
  return rest > 2 ? rest / 100 : 0;
}

/** The reading as the rest reads: its amount without VAT, its own lines as the description, no VAT regime of its own. */
function restReading(reading: InvoiceReading, restEur: number): InvoiceReading {
  const own = [...new Set((reading.lines ?? []).map((line) => line.description?.trim() ?? '').filter((text) => text && !VAT_LINE.test(text)))];
  return { ...reading, totalIncl: restEur, totalExcl: restEur, vatAmount: 0, vatPct: 0, vatLines: [], vatRegime: 'OUT_OF_SCOPE', vatRegimeReason: null, prepaid: null, amountDue: null,
    totalEur: null, description: (own.join(', ') || reading.description || '').slice(0, 300) || null, checks: [], doubtful: [] };
}

/** One file of "Facturen lezen". */
export interface BatchRow {
  id: number;
  file: File;
  status: 'wait' | 'reading' | 'read' | 'failed' | 'done';
  proposal: InvoiceProposal | null;
  text: string;
}

type ReadResult = { reading: InvoiceReading } | { failed: string };

const directlyReadable = (file: File): boolean => READABLE.test(file.type) || (!file.type && READABLE_NAME.test(file.name));
/* A photo the server cannot take as it is (HEIC from an iPhone) is read as the A4 PDF it is stored as. */
const isReadable = (file: File): boolean => file.size > 0 && file.size <= MAX_BYTES && (directlyReadable(file) || isConvertibleImage(file));
const statusOf = (failure: unknown): number => (failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0);
const serverMessage = (failure: unknown): string | null => {
  const body = (failure as { error?: { message?: unknown } | null })?.error;
  return body && typeof body === 'object' && typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null;
};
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
  private readonly sharedApi = inject(SharedFilesApi);
  private readonly work = inject(WorkQueue);

  /** The server reads invoices; false until its status said so, and after a failure or a 404. */
  readonly available = signal(false);
  private readonly ready: Promise<void>;
  /** Reads on their way. */
  private readonly reads = signal(0);
  readonly busy = computed(() => this.reads() > 0);
  /** The open transaction whose own invoice is being read ("Lezen…" on its upload). */
  readonly lineBusy = signal<number | null>(null);
  readonly costNote = signal<CostNoteEntry | null>(null);
  /** The rest of the last customs invoice whose VAT was booked; "Rest van deze factuur boeken" opens it. */
  readonly rest = signal<InvoiceRest | null>(null);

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
    /* "Kost boeken" without a photo (2026-12-17): the popup, blank. */
    if (intake && !intake.length) this.state.openCost(null);
    else if (intake?.length) void this.handleFiles(intake);
    else {
      void this.state.takeMailFile()?.then((file) => (file ? this.ready.then(() => this.openMailFile(file)) : undefined));
      void this.state.takeSharedFile()?.then((shared) => (shared ? this.ready.then(() => this.openShared(shared)) : undefined));
    }
    /* A closed cost sheet takes its banner along. */
    effect(() => {
      const draft = this.state.costDraft();
      untracked(() => { if (this.costNote() && this.costNote()!.draft !== draft) this.costNote.set(null); });
    });
    /* A row of Facturen lezen whose popup closed: the next one waits for its Openen; a linked transaction counts as booked. */
    effect(() => {
      const open = this.openRow();
      if (!open) return;
      const popup = !!this.state.costDraft() || this.batchHidden();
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
    /* A reading in hand (a mail's card, a shared invoice the server read when it was shared) is used as it is. */
    const known = this.readings.get(file);
    if (known) return { reading: known };
    if (!this.available() || !isReadable(file)) return { failed: NOT_READ };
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
      categories: [...new Set(state.costs().map((cost) => (cost.category ?? '').trim().toUpperCase()).filter(Boolean))],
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

  /** The page holds its data; the popup waits for it before it matches a reading. */
  async whenLoaded(): Promise<void> {
    await this.loaded();
    await this.purchaseData();
  }

  /** Leveranciers and the containers (not part of the page's first load): once per visit, quietly. */
  private purchaseLoad: Promise<void> | null = null;
  purchaseData(): Promise<void> {
    if (this.state.suppliers().length && this.state.purchaseViews().length) return Promise.resolve();
    this.purchaseLoad ??= this.state.reload(['suppliers', 'containers']).catch(() => undefined);
    return this.purchaseLoad;
  }

  /**
   * Files dropped on Kosten & bank, picked with "Kost met document" or photographed with '+' (2026-12-17): one file
   * opens "Factuur boeken" at once with the document in view, and the popup reads it while he looks. Several files
   * open "Facturen lezen" (when the server reads), else the popup with them all.
   */
  async handleFiles(files: readonly File[]): Promise<void> {
    if (!files.length) { this.state.openCost(null); return; }
    if (files.length > 1) {
      await this.ready;
      if (this.available()) { this.startBatch(files); return; }
      this.state.openCost(null, files);
      if (files.some(isReadable)) this.tieNote(null, NOT_READ, new Set(), null, null);
      return;
    }
    this.state.openCost(null, files);
    this.tieNote(null, null, new Set(), null, null, { readFile: isReadable(files[0]) ? files[0] : null });
  }

  private openCostUnread(files: readonly File[], failed: string, batchRow: number | null = null): void {
    this.state.openCost(null, files);
    this.tieNote(null, failed, new Set(), null, batchRow);
  }

  /** "Openen" on a read row of Facturen lezen: the popup with that reading (it decides cost, container, credit note). */
  openProposal(proposal: InvoiceProposal, files: File[], fileName: string, batchRow: number | null): void {
    this.openCostFrom(proposal, files, { fileName, reasons: proposal.reasons, warnings: proposal.warnings }, batchRow);
  }

  /** The popup with a proposal: a likely transaction is offered there, never linked by itself. */
  openCostFrom(proposal: InvoiceProposal, files: File[], note: AiFillNote, batchRow: number | null): void {
    this.state.openCost(null, files);
    this.tieNote(note, null, new Set(), this.learnable(proposal), batchRow, { proposal });
  }

  /** The banner goes with the draft just opened (none when the open was refused). */
  private tieNote(note: AiFillNote | null, failed: string | null, filled: ReadonlySet<string>, learn: PartyFacts | null, batchRow: number | null,
    extra: { proposal?: InvoiceProposal | null; readFile?: File | null; rest?: InvoiceRest | null } = {}): void {
    const draft = this.state.costDraft();
    this.costNote.set(draft ? { draft, note, failed, filled, learn, batchRow, ...extra } : null);
    if (batchRow !== null) this.openRow.set(draft ? { id: batchRow, lineId: null } : null);
  }

  /** The banner of the cost sheet showing `draft`. */
  noteFor(draft: CompanyCost | null): CostNoteEntry | null {
    const entry = this.costNote();
    return entry && draft && entry.draft === draft ? entry : null;
  }

  /** A new name, or a known one that misses some of them, learns the VAT number, IBAN and country of the invoice (valid ones only; afterCostSaved fills only empty fields). */
  learnable(proposal: InvoiceProposal): PartyFacts | null {
    const known = proposal.party;
    if (!proposal.partyNew && !(known && (!known.vatNumber || !known.iban || !known.country))) return null;
    const supplier = proposal.reading.supplier;
    /* A number the server's checksum refused, or the AI was not sure of, is never kept: it would be offered for paying later. */
    const unsure = new Set((proposal.reading.doubtful ?? []).map((field) => field.toLowerCase().replace('supplier.', '')));
    const vat = unsure.has('vatnumber') ? '' : cleanVatNumber(supplier?.vatNumber);
    const iban = unsure.has('iban') ? '' : (supplier?.iban ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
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

  /* ------------------------------------------------------- a shared invoice (Gedeeld) */

  /** The shared item whose file the open popup books: after Boeken the item says so (POST /done). */
  private shared: { itemId: number; file: File } | null = null;

  /** A reading the server already made of this very file: the popup takes it instead of reading again. */
  seed(file: File, reading: InvoiceReading): void {
    this.readings.set(file, reading);
  }

  /** /costs?gedeeld=<item>: the popup opens with the file, filled from the reading kept when it was shared. */
  private async openShared(shared: SharedInvoice): Promise<void> {
    if (shared.reading) this.seed(shared.file, shared.reading);
    this.shared = { itemId: shared.itemId, file: shared.file };
    await this.handleFiles([shared.file]);
  }

  /**
   * After Boeken: the shared item is booked. Quietly: if this call is lost, the item still leaves Gedeeld, because its
   * file now hangs at the cost or in the dossier (the server's sweep).
   */
  sharedBooked(files: readonly File[], type: 'COMPANY_COST' | 'PURCHASE_ORDER', id: number | null | undefined): void {
    const shared = this.shared;
    if (!shared || !id || !files.includes(shared.file)) return;
    this.shared = null;
    void this.sharedApi.done(shared.itemId, 'BOOKED', type, id).then(() => void this.work.refreshShared(), () => undefined);
  }

  /* ------------------------------------------------------- at a transaction */

  /** A mail's PDF (B6). With the transaction that paid it in the address (the mail knows it) the popup opens on that one. */
  private async openMailFile(file: File): Promise<void> {
    const lineId = this.state.location().line;
    if (lineId !== null) {
      await this.whenLoaded();
      const line = this.state.bankStatements().find((row) => row.id === lineId);
      if (line && line.amountEur < 0 && !settledLine(line)) { await this.readForLine(line, [file]); return; }
    }
    await this.handleFiles([file]);
  }

  /**
   * "Factuur of bon zelf opladen", a drop on the transaction, a mail's "Gebruiken" (2026-12-17): the popup opens on
   * this transaction at once and reads the file itself; a container invoice or one booked already is decided there.
   */
  async readForLine(line: BankStatementLine, files: File[]): Promise<void> {
    if (!files.length) return;
    this.state.openCostFromBank(line, {}, files);
    if (this.state.costBankTransaction()?.id !== line.id) return;
    this.tieNote(null, null, new Set(), null, null, { readFile: isReadable(files[0]) ? files[0] : null });
  }

  /**
   * "Rest van deze factuur boeken": the popup on the transaction (on what is open on it) with the same file, filled from
   * the reading it had: supplier, number and date, the rest as its amount, its own lines as the description, and on the
   * container the invoice names. No VAT regime is taken over: duties and charges are not import VAT.
   */
  openRest(rest: InvoiceRest | null = this.rest()): void {
    if (!rest || this.state.saving()) return;
    const reading = restReading(rest.reading, rest.restEur);
    const found = this.propose(reading);
    const purpose = found.container ? 'FREIGHT' as const : 'COST' as const;
    const made = this.propose({ ...reading, purpose, kind: found.container ? 'CONTAINER' : 'COST' });
    /* Its own first part is no earlier booking of this one. */
    const proposal: InvoiceProposal = { ...made, bankLine: null, bankChoices: [], duplicate: null, target: found.container ? 'container' : 'cost',
      reasons: made.reasons.filter((reason) => !reason.startsWith('Staat al als kost')),
      /* Its supplier's import VAT is the first part, not a regime this rest should have had. */
      warnings: made.warnings.filter((warning) => !warning.startsWith('Factuur lijkt')), costDraft: { ...made.costDraft, vatRegime: 'OUT_OF_SCOPE', vatRegimeConfirmed: false } };
    /* On that transaction only while something is open on it; else the rest opens as a cost still to pay. */
    const line = rest.lineId === null ? null : this.state.bankStatements().find((row) => row.id === rest.lineId) ?? null;
    if (line && !settledLine(line)) {
      this.state.openCostFromBank(line, {}, [...rest.files]);
      if (this.state.costBankTransaction()?.id !== line.id) return;
    } else this.state.openCost(null, [...rest.files]);
    this.tieNote(null, null, new Set(), null, null, { proposal, rest });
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

  /** What to look at in a reading: the server's checks, the fields in doubt, the AI's own remark. */
  private remarks(reading: InvoiceReading): string[] {
    return [...(reading.checks ?? []), doubtLine(reading), reading.notes].filter((text): text is string => !!text?.trim());
  }

  /** "Factuur toevoegen…" with a picked file: read it, then the sheet's action with what it says (or the file alone). */
  async readContainerFile(file: File, payee: Payee): Promise<InvoiceSheetAction> {
    const result = await this.read(file);
    if ('failed' in result) return this.containerAction(null, file, payee, null, result.failed);
    const proposal = this.propose(result.reading);
    return this.containerAction(proposal, file, payee, { fileName: file.name, reasons: proposal.reasons.filter((reason) => !BANK_WORDS.test(reason)),
      warnings: [...this.remarks(result.reading), ...proposal.warnings.filter((warning) => !warning.startsWith('Factuur €'))] });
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
    if (amountless) {
      /* The figures as the cost's own regime takes them: an invoice with btw verlegd on a Belgian cost is 500 at 0 %, not 500 + 21 %. */
      const reading = result.reading, own = cost.vatRegime && (reading.currency ?? 'EUR').toUpperCase() === 'EUR'
        ? invoiceAmounts(cost.vatRegime, { incl: reading.totalIncl, excl: reading.totalExcl, vat: reading.vatAmount, pct: reading.vatPct }, cost.vatPct) : null;
      if (own) Object.assign(draft, { amountExclEur: own.amountExclEur, amountInclEur: own.amountInclEur ?? undefined, vatPct: own.vatPct ?? undefined });
      take('amountExclEur', true); take('amountInclEur', true); take('vatPct', true); take('foreign', true);
    }
    if (!filled.size) return;
    this.ui.toast('Factuur gelezen', 'ok', { label: 'Gegevens uit factuur invullen', run: () => {
      const current = this.state.costs().find((row) => row.id === cost.id) ?? cost;
      this.state.openCost({ ...current, ...patch });
      this.tieNote({ fileName: file.name, reasons: proposal.reasons.filter((reason) => !BANK_WORDS.test(reason)), warnings: [...this.remarks(result.reading), ...proposal.warnings] }, null, filled, null, null);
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
        await this.whenLoaded();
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
    /* Matched again: an earlier row may have booked this invoice or taken its transaction meanwhile. */
    if (row.proposal) {
      const proposal = this.propose(row.proposal.reading);
      this.patchRow(id, { proposal, text: proposalLine(proposal) });
      this.openProposal(proposal, [row.file], row.file.name, id);
    }
    else this.openCostUnread([row.file], row.text || NOT_READ, id);
  }

  private markDone(id: number): void {
    this.patchRow(id, { status: 'done' });
  }

  /** The row's popup closed: the next row that waits for its Openen takes the focus. */
  private closeRow(): void {
    const open = this.openRow();
    this.openRow.set(null);
    const rows = this.batch();
    const from = rows.findIndex((row) => row.id === open?.id);
    const next = [...rows.slice(from + 1), ...rows.slice(0, Math.max(0, from))].find((row) => row.status === 'read' || row.status === 'failed');
    this.focusRow.set(next?.id ?? null);
  }

  /** The list and its readings are kept nowhere else: closing asks first while an invoice is not booked. A row that is in the books already is no loss. */
  closeBatch(): void {
    const close = (): void => {
      this.batch.set([]);
      this.openRow.set(null);
    };
    const left = this.batch().filter((row) => row.status !== 'done' && !row.proposal?.duplicate && !row.proposal?.bookedOnContainer).length;
    if (!left) { close(); return; }
    this.ui.confirm({
      title: 'Facturen lezen sluiten', message: `Nog ${left} ${left === 1 ? 'factuur' : 'facturen'} niet geboekt. Sluiten wist de lijst.`,
      confirmLabel: 'Sluiten', danger: true,
    }, close);
  }

  /** "12/11 · € 240,00" of a transaction, for the recommendation. */
  lineText(line: BankStatementLine): string {
    return `${ddmm(this.state.lineDay(line))} · ${formatEuro(Math.abs(line.amountEur))}`;
  }
}
