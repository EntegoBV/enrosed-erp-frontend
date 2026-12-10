import { Injectable, computed, inject, signal } from '@angular/core';
import type { BankStatementLine } from '../../core/api/banking-api';
import { messageOf, readableFailure } from '../../core/api/errors';
import type { InvoiceReading } from '../../core/api/invoice-reading-api';
import { MailInvoicesApi } from '../../core/api/mail-invoices-api';
import type { MailInvoiceFile, MailInvoiceHit } from '../../core/api/mail-invoices-api';
import type { CompanyCost } from '../../core/api/models';
import { BankAssistState } from './bank-assist-state';
import { partyMatches } from './bank-match';
import { allocatedLine, feeLike } from './bank-suggestions';
import { bankTextOf } from './bank-text';
import { DOCUMENT_WINDOW_DAYS } from './finance-attention';
import { cashTotalOf } from './finance-metrics';
import { FinanceState } from './finance-state';
import { InvoiceReadingState } from './invoice-reading-state';

/** The server takes 1–4 words of at most 40 characters. */
const MAX_WORDS = 4;
const SEARCHES_KEPT = 60;
/** Downloaded files kept in memory this visit (each ≤ 20 MB). */
const FILES_KEPT = 8;
/** "Facturen zoeken in mail": at most this many rows, newest first, one search after another. */
const BATCH_MAX = 25;
const LINE_WINDOW_DAYS = 120;
const SEARCH_FAILED = 'De mail kon niet doorzocht worden.';
const FILE_FAILED = 'De bijlage kon niet opgehaald worden.';
/** Legal forms a bank or a mail adds or drops. */
const LEGAL = new Set(['bv', 'bvba', 'nv', 'sa', 'sas', 'srl', 'sprl', 'sarl', 'gmbh', 'ag', 'ltd', 'limited', 'lda', 'co', 'inc', 'llc', 'plc', 'vof', 'cv', 'ua', 'vzw', 'aps']);
/** Words of the bank itself, and our own name: they are in every mail. */
/** Words a company name starts with that no mail searches on ("Coöperatie Royal Flora Holland U.A.", "Stichting …"). */
const LEADING = new Set(['coöperatie', 'cooperatie', 'stichting', 'vereniging', 'firma', 'groep', 'group', 'the', 'de', 'het', 'la', 'le', 'les', 'die', 'der']);
const GENERIC = new Set(['kaartbetaling', 'banktransactie', 'betaling', 'overschrijving', 'europese', 'instantoverschrijving', 'domiciliering', 'domiciliëring',
  'correctie', 'via', 'enrosed']);
/** A card payment: its counterparty is the card holder, never the merchant. */
const CARD_LINE = /\bBetaling(?: met .+?)? via .+? \d{2}-\d{2}-\d{4}/i;
const SENT_DAY = new Intl.DateTimeFormat('nl-BE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Brussels' });
const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const cents = (value: number): number => Math.round(value * 100);
const statusOf = (failure: unknown): number => (failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0);
const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const phraseKey = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The words a mail search takes (pure): each source cleaned to letters, digits, space and .&'- (what the server keeps),
 * without numbers, legal forms or the bank's own words: the first two words of each, and the first word alone when it is
 * a name of five letters or more; no doubles; plus the
 * first name glued ("Q-Park" → "qpark", as sender addresses write it). At most four.
 */
export function mailWords(sources: readonly (string | null | undefined)[]): string[] {
  const words: string[] = [];
  const seen = new Set<string>();
  const push = (phrase: string): void => {
    const key = phraseKey(phrase);
    if (key.replace(/ /g, '').length < 3 || seen.has(key) || words.length >= MAX_WORDS) return;
    seen.add(key);
    words.push(phrase);
  };
  let firstName: string[] | null = null;
  for (const source of sources) {
    const all = (source ?? '').normalize('NFC').replace(/[^\p{L}\p{N} .&'-]/gu, ' ').split(/\s+/)
      .map((token) => token.replace(/^[.&'-]+|[.&'-]+$/g, ''))
      .filter((token) => !!token && /\p{L}/u.test(token) && !/\d/.test(token) && !/^x{2,}$/i.test(token)
        && !LEGAL.has(token.toLowerCase().replace(/\./g, '')) && !GENERIC.has(token.toLowerCase()));
    const lead = all.findIndex((token) => !LEADING.has(token.toLowerCase()));
    const tokens = lead < 0 ? [] : all.slice(lead);
    const isFirst = !firstName && tokens.length > 0;
    if (isFirst) firstName = tokens;
    /* Gmail matches a quoted phrase as a whole: a bank title ("ANTHROPIC CLAUDE SUB DUBLIN") holds places and codes the
       mail does not, so take the first two words, and the first word alone when it is a name on its own (≥ 5 letters). */
    const phrase = tokens.slice(0, 2).join(' ').slice(0, 40).trim();
    if (phrase) push(phrase);
    if (tokens.length >= 2 && tokens[0].replace(/[^\p{L}]/gu, '').length >= 5) push(tokens[0].slice(0, 40));
    /* The whole first name glued, as a sender's address writes it ("Royal Flora Holland" → royalfloraholland, "Q Park" → qpark). */
    if (isFirst) {
      const glued = tokens.join('').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
      if (glued.length >= 4 && glued.length <= 40 && !words.some((word) => word.toLowerCase() === glued)) push(glued);
    }
  }
  return words;
}

/** One search and what it found; `limited`: Gmail asked to wait (429). */
export interface MailSearchEntry {
  key: string;
  words: string[];
  day: string;
  status: 'searching' | 'done' | 'failed';
  hits: MailInvoiceHit[];
  skipped: number;
  error: string | null;
  limited: boolean;
  ticket: number;
}

/** One attachment fetched (and maybe read) this visit. */
export interface MailFileEntry {
  status: 'loading' | 'reading' | 'read' | 'failed' | 'ready';
  file: File | null;
  reading: InvoiceReading | null;
  /** A failed download or reading, in Dutch. */
  error: string | null;
}

/** A row of "Facturen zoeken in mail": a transaction or a cost, with its best hit. */
/** The viewer: the file (url once fetched), and the main button of the place it was opened from. */
export interface MailPreview {
  hit: MailInvoiceHit;
  file: MailInvoiceFile;
  url: string | null;
  failed: boolean;
  act: { label: string; run: () => void } | null;
}

export interface MailBatchRow {
  id: number;
  kind: 'line' | 'cost';
  targetId: number;
  title: string;
  sub: string;
  words: string[];
  day: string;
  status: 'wait' | 'searching' | 'found' | 'none' | 'failed' | 'busy' | 'done';
  hit: MailInvoiceHit | null;
  file: MailInvoiceFile | null;
  text: string;
}

/**
 * Factuur zoeken in je mail (2026-12-10), provided by CostsPage beside FinanceState: whether he sees a connected Gmail
 * mailbox, the plain Gmail search per transaction or cost (no AI), the found attachments fetched on demand, and
 * "Facturen zoeken in mail" for many. Only the best likely invoice of the transaction he is looking at is read by
 * itself (one file); any other file is read on his click. A found file goes exactly where a dropped one goes
 * (InvoiceReadingState.readForLine, or attach on a cost). Nothing here books or links.
 */
@Injectable()
export class MailInvoiceState {
  private readonly state = inject(FinanceState);
  private readonly api = inject(MailInvoicesApi);
  private readonly reading = inject(InvoiceReadingState, { optional: true });
  private readonly assist = inject(BankAssistState, { optional: true });

  /** He sees a connected Gmail mailbox; false until the status said so, and after a 404. */
  readonly available = signal(false);
  private readonly ready: Promise<void>;
  readonly searches = signal<ReadonlyMap<string, MailSearchEntry>>(new Map());
  readonly files = signal<ReadonlyMap<string, MailFileEntry>>(new Map());
  private ticket = 0;
  /** Transactions whose best file was read by itself once this visit. */
  private readonly autoRead = new Set<number>();

  constructor() {
    this.ready = this.loadStatus();
  }

  private async loadStatus(): Promise<void> {
    try { this.setAvailable((await this.api.status()).available === true); } catch { this.setAvailable(false); }
  }

  private setAvailable(available: boolean): void {
    this.available.set(available);
    this.state.mailCostSearch.set(available ? (cost) => this.openForCost(cost) : null);
  }

  /* ----------------------------------------------------------------- words */

  /** The Aan wie whose name stands in the bank text. */
  private matchedParty(line: BankStatementLine): string | null {
    const party = this.state.costParties().find((row) => partyMatches(row.name, line) || (row.aliases ?? []).some((alias) => partyMatches(alias, line)));
    return party?.name ?? null;
  }

  /** A transaction's words: the name he typed (the cost sheet), the merchant of "Wat is dit?", the Aan wie, the title, the counterparty. */
  lineWords(line: BankStatementLine, typed: string | null = null): string[] {
    const proposal = this.assist?.proposalFor(line.id) ?? null;
    const counterparty = CARD_LINE.test(line.reference ?? '') ? null : line.counterparty;
    return mailWords([typed, proposal?.merchant, proposal?.party ?? this.matchedParty(line), bankTextOf(line).title, counterparty]);
  }

  /** A cost's words: its Aan wie and that name's aliases. */
  costWords(name: string | null | undefined): string[] {
    const party = name?.trim() ? this.state.costPartyFor(name) : null;
    return mailWords([name, party?.name, ...(party?.aliases ?? [])]);
  }

  /* ---------------------------------------------------------------- search */

  entry(key: string): MailSearchEntry | null { return this.searches().get(key) ?? null; }

  private put(entry: MailSearchEntry): void {
    this.searches.update((map) => {
      const next = new Map(map);
      next.delete(entry.key);
      next.set(entry.key, entry);
      while (next.size > SEARCHES_KEPT) next.delete(next.keys().next().value!);
      return next;
    });
  }

  clear(key: string): void {
    if (!this.searches().has(key)) return;
    this.ticket++;
    this.searches.update((map) => { const next = new Map(map); next.delete(key); return next; });
  }

  /** One Gmail search (no AI); never throws. */
  async search(key: string, words: readonly string[], day: string): Promise<MailSearchEntry | null> {
    await this.ready;
    if (!this.available() || !words.length || !day) return null;
    const ticket = ++this.ticket;
    const base = { key, words: [...words], day, hits: [], skipped: 0, error: null, limited: false, ticket };
    this.put({ ...base, status: 'searching' });
    let entry: MailSearchEntry;
    try {
      const answer = await this.api.search(words, day);
      if (!answer.available) this.setAvailable(false);
      entry = { ...base, status: 'done', hits: answer.hits ?? [], skipped: answer.skipped ?? 0 };
    } catch (failure) {
      const status = statusOf(failure);
      if (status === 404) this.setAvailable(false);
      entry = { ...base, status: 'failed', limited: status === 429, error: status === 429 || status === 502 || status === 400 ? messageOf(failure, SEARCH_FAILED) : SEARCH_FAILED };
    }
    if (this.searches().get(key)?.ticket !== ticket) return null;
    this.put(entry);
    return entry;
  }

  /** "Zoek in mail" at a transaction: the search, then its best likely invoice is read while he looks at it. */
  async searchLine(line: BankStatementLine): Promise<void> {
    const entry = await this.search(`line:${line.id}`, this.lineWords(line), this.state.lineDay(line));
    if (entry) this.readBestOf(line, entry);
  }

  /** The card of a transaction on screen: its best likely invoice read once (one file, his own act of looking). */
  readBestOf(line: BankStatementLine, entry: MailSearchEntry): void {
    if (entry.status !== 'done' || this.autoRead.has(line.id) || !this.reading?.available()) return;
    const inspect = this.state.inspect();
    if (inspect?.kind !== 'line' || inspect.id !== line.id) return;
    const hit = entry.hits.find((row) => row.files.some((file) => file.likelyInvoice));
    const file = hit?.files.find((row) => row.likelyInvoice);
    if (!hit || !file) return;
    this.autoRead.add(line.id);
    if (!this.fileEntry(hit, file)) void this.readHit(hit, file);
  }

  /** "Zoek in mail" on a cost (its menu): the detail opens with the search. */
  openForCost(cost: CompanyCost): void {
    if (!cost.id) return;
    this.state.inspectItem({ kind: 'cost', id: cost.id });
    void this.searchCost(cost);
  }

  async searchCost(cost: CompanyCost): Promise<void> {
    if (cost.id) await this.search(`cost:${cost.id}`, this.costWords(cost.party), cost.date);
  }

  /* ----------------------------------------------------------------- files */

  /** The file of a hit to use: its likely invoice, else a PDF, else the first. */
  bestFile(hit: MailInvoiceHit): MailInvoiceFile | null {
    const pdf = (file: MailInvoiceFile): boolean => /pdf/i.test(file.mimeType);
    return hit.files.find((file) => file.likelyInvoice && pdf(file)) ?? hit.files.find((file) => file.likelyInvoice)
      ?? hit.files.find(pdf) ?? hit.files[0] ?? null;
  }

  /** The best hit of a search: a likely invoice as PDF first (a logo in a forwarded mail is no invoice), then any likely one, else the first. */
  bestHit(hits: readonly MailInvoiceHit[]): MailInvoiceHit | null {
    return hits.find((hit) => hit.files.some((file) => file.likelyInvoice && /pdf/i.test(file.mimeType)))
      ?? hits.find((hit) => hit.files.some((file) => file.likelyInvoice)) ?? hits[0] ?? null;
  }

  /* ---------------------------------------------------------------- bekijken */

  /** The file he is looking at before he uses it (2026-12-10: "eerst kunnen zien wat"); one at a time, on any screen. */
  readonly preview = signal<MailPreview | null>(null);

  /** Opens the file in the viewer (fetched once, kept like a read one); `act` is what the viewer's main button does. */
  async show(hit: MailInvoiceHit, file: MailInvoiceFile, act: MailPreview['act'] = null): Promise<void> {
    this.closePreview();
    this.preview.set({ hit, file, url: null, failed: false, act });
    const fetched = await this.fetch(hit, file);
    const open = this.preview();
    if (!open || open.hit !== hit || open.file !== file) return;
    this.preview.set(fetched ? { ...open, url: URL.createObjectURL(fetched) } : { ...open, failed: true });
  }

  closePreview(): void {
    const open = this.preview();
    if (open?.url) URL.revokeObjectURL(open.url);
    this.preview.set(null);
  }

  /** The found mail in the ERP's mail app when it is stored there, else in Gmail. */
  mailLink(hit: MailInvoiceHit): { route: string; params: Record<string, string> } | { href: string } | null {
    if (hit.chatKey && hit.mailId) return { route: '/mail', params: { chat: hit.chatKey, m: String(hit.mailId) } };
    return hit.gmailUrl && /^https:\/\/mail\.google\.com\//.test(hit.gmailUrl) ? { href: hit.gmailUrl } : null;
  }

  private fileKey(hit: MailInvoiceHit, file: MailInvoiceFile): string { return `${hit.mailboxId}:${hit.messageId}:${file.partId}`; }

  fileEntry(hit: MailInvoiceHit, file: MailInvoiceFile): MailFileEntry | null { return this.files().get(this.fileKey(hit, file)) ?? null; }

  private putFile(key: string, entry: MailFileEntry): void {
    this.files.update((map) => {
      const next = new Map(map);
      next.delete(key);
      next.set(key, entry);
      while (next.size > FILES_KEPT) next.delete(next.keys().next().value!);
      return next;
    });
  }

  /** The attachment as a File (fetched once this visit); null after a failure, which the entry tells. */
  async fetch(hit: MailInvoiceHit, part: MailInvoiceFile): Promise<File | null> {
    const key = this.fileKey(hit, part);
    const known = this.files().get(key);
    if (known?.file) return known.file;
    this.putFile(key, { status: 'loading', file: null, reading: null, error: null });
    try {
      const file = await this.api.file(hit, part);
      this.putFile(key, { status: 'ready', file, reading: null, error: null });
      return file;
    } catch (failure) {
      const readable = await readableFailure(failure);
      this.putFile(key, { status: 'failed', file: null, reading: null, error: statusOf(readable) === 429 ? messageOf(readable, FILE_FAILED) : FILE_FAILED });
      return null;
    }
  }

  /** "Lezen" (or the one automatic read): fetch, then Factuur lezen reads it; the card shows the total. */
  async readHit(hit: MailInvoiceHit, part: MailInvoiceFile): Promise<void> {
    const file = await this.fetch(hit, part);
    if (!file) return;
    const key = this.fileKey(hit, part);
    if (!this.reading?.available()) return;
    this.putFile(key, { status: 'reading', file, reading: null, error: null });
    const result = await this.reading.read(file);
    this.putFile(key, 'failed' in result ? { status: 'failed', file, reading: null, error: result.failed } : { status: 'read', file, reading: result.reading, error: null });
  }

  /** "€ 28,40 · gelijk aan de transactie" or "€ 30,00 · transactie € 28,40" for a read file; `ok` when it is the line's amount. */
  readText(entry: MailFileEntry | null, line: BankStatementLine | null): { text: string; ok: boolean } | null {
    const reading = entry?.reading;
    if (!reading) return null;
    if (reading.kind === 'OTHER') return { text: 'Lijkt geen factuur', ok: false };
    const total = reading.totalIncl ?? reading.totalExcl;
    if (!(total != null && total > 0)) return { text: 'Geen totaal gevonden', ok: false };
    const currency = (reading.currency ?? 'EUR').toUpperCase();
    const amount = currency === 'EUR' ? euro.format(total) : `${currency} ${total.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (!line) return { text: amount, ok: true };
    const bank = Math.abs(line.amountEur);
    if (currency === 'EUR' && Math.abs(cents(total) - cents(bank)) <= 2) return { text: `${amount} · gelijk aan de transactie`, ok: true };
    return { text: `${amount} · transactie ${euro.format(bank)}`, ok: false };
  }

  /* ------------------------------------------------------------ using one */

  /** "Gebruiken" at a transaction: exactly a file dropped on it (read, the cost on this transaction prefilled, the file attached). */
  async useForLine(line: BankStatementLine, hit: MailInvoiceHit, part: MailInvoiceFile): Promise<void> {
    if (this.reading?.lineBusy() === line.id || this.state.saving()) return;
    const file = await this.fetch(hit, part);
    const current = this.state.bankStatements().find((row) => row.id === line.id) ?? line;
    if (!file || allocatedLine(current)) return;
    if (this.reading) await this.reading.readForLine(current, [file]);
    else this.state.openCostFromBank(current, {}, [file]);
  }

  /** "Toevoegen" on a cost: the file hangs on it as a dropped one does; a cost without number or amount is offered its data. */
  async addToCost(cost: CompanyCost, hit: MailInvoiceHit, part: MailInvoiceFile): Promise<boolean> {
    if (!cost.id) return false;
    const file = await this.fetch(hit, part);
    if (!file) return false;
    await this.state.attach(cost.id, [file]);
    const current = this.state.costs().find((row) => row.id === cost.id) ?? cost;
    void this.reading?.afterRowAttach(current, [file]);
    return this.state.attachmentsFor(cost.id).length > 0;
  }

  /* ------------------------------------------------- Facturen zoeken in mail */

  private readonly batchState = signal<{ kind: 'line' | 'cost'; rows: MailBatchRow[] } | null>(null);
  private batchId = 0;
  private batchRunning = false;
  /** The transaction a row's recommendation opened: the sheet steps aside while it is on screen. */
  private readonly batchLine = signal<number | null>(null);

  /** Open outgoing transactions of the last 120 days that a mail may document (no bank charges), newest first. */
  readonly lineTargets = computed(() => {
    if (!this.available()) return [];
    const since = addDays(this.state.today(), -LINE_WINDOW_DAYS);
    const open = this.state.bankStatements()
      .filter((line) => line.amountEur < 0 && !allocatedLine(line) && this.state.officialBankLine(line) && !this.state.archivedBankLine(line) && !feeLike(line))
      .map((line) => ({ line, day: this.state.lineDay(line) }))
      .filter((row) => row.day >= since)
      .sort((a, b) => b.day.localeCompare(a.day) || b.line.id - a.line.id);
    const targets: BankStatementLine[] = [];
    for (const row of open) {
      if (targets.length >= BATCH_MAX) break;
      if (!this.assist?.proposalFor(row.line.id)?.bankFee) targets.push(row.line);
    }
    return targets;
  });

  /** Costs of the last 90 days without a document (no vaste kosten, as "kosten zonder factuur of bon"), with a name to search. */
  readonly costTargets = computed(() => {
    if (!this.available()) return [];
    const today = this.state.today(), since = addDays(today, -DOCUMENT_WINDOW_DAYS), documented = this.state.documentedIds();
    return this.state.costs()
      .filter((cost) => cost.id != null && !documented.has(cost.id) && !cost.recurringCostId && !cost.ticaSettlementId && cost.date >= since && cost.date <= today
        && !!cost.party?.trim())
      .sort((a, b) => b.date.localeCompare(a.date) || (b.id ?? 0) - (a.id ?? 0))
      .slice(0, BATCH_MAX);
  });

  /** The rows with what the page says now: a linked transaction or a cost with its document reads done. */
  readonly batch = computed(() => {
    const open = this.batchState();
    if (!open) return null;
    const lines = new Map(this.state.bankStatements().map((line) => [line.id, line]));
    const documented = this.state.documentedIds();
    const rows = open.rows.map((row) => {
      const done = row.kind === 'line' ? !lines.get(row.targetId) || allocatedLine(lines.get(row.targetId)!) : documented.has(row.targetId);
      return done && row.status !== 'busy' ? { ...row, status: 'done' as const } : row;
    });
    return { kind: open.kind, rows };
  });
  readonly batchHidden = computed(() => {
    const id = this.batchLine(), inspect = this.state.inspect();
    return id !== null && inspect?.kind === 'line' && inspect.id === id;
  });

  /** "Facturen zoeken in mail": one row per transaction (or cost), searched one after another; nothing is read or booked. */
  openBatch(kind: 'line' | 'cost'): void {
    if (!this.available()) return;
    const rows: MailBatchRow[] = kind === 'line'
      ? this.lineTargets().map((line) => {
        const day = this.state.lineDay(line);
        return this.row('line', line.id, bankTextOf(line).title, `${ddmm(day)} · ${euro.format(Math.abs(line.amountEur))}`, this.lineWords(line), day);
      })
      : this.costTargets().map((cost) => this.row('cost', cost.id!, cost.description || cost.party || 'Kost',
        [cost.party, ddmm(cost.date), euro.format(cashTotalOf(cost))].filter(Boolean).join(' · '), this.costWords(cost.party), cost.date));
    this.batchLine.set(null);
    this.batchState.set({ kind, rows });
    void this.runBatch();
  }

  private row(kind: 'line' | 'cost', targetId: number, title: string, sub: string, words: string[], day: string): MailBatchRow {
    return { id: ++this.batchId, kind, targetId, title, sub, words, day, status: words.length ? 'wait' : 'none', hit: null, file: null, text: words.length ? '' : 'Geen naam om op te zoeken' };
  }

  closeBatch(): void {
    this.batchState.set(null);
    this.batchLine.set(null);
  }

  private patchRow(id: number, patch: Partial<MailBatchRow>): void {
    this.batchState.update((open) => (open ? { ...open, rows: open.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)) } : open));
  }

  /** One search at a time; Gmail asking to wait stops what still waits. A search of this visit with the same words is reused. */
  private async runBatch(): Promise<void> {
    if (this.batchRunning) return;
    this.batchRunning = true;
    try {
      for (;;) {
        const next = this.batchState()?.rows.find((row) => row.status === 'wait');
        if (!next) break;
        this.patchRow(next.id, { status: 'searching' });
        const key = `${next.kind}:${next.targetId}`;
        const known = this.entry(key);
        const entry = known?.status === 'done' && known.day === next.day && known.words.join('|') === next.words.join('|') ? known : await this.search(key, next.words, next.day);
        if (!this.batchState()?.rows.some((row) => row.id === next.id)) continue;
        if (!entry || entry.status !== 'done') {
          const text = entry?.error ?? SEARCH_FAILED;
          this.patchRow(next.id, { status: 'failed', text });
          if (entry?.limited || !this.available()) {
            this.batchState.update((open) => (open ? { ...open, rows: open.rows.map((row) => (row.status === 'wait' ? { ...row, status: 'failed', text } : row)) } : open));
            break;
          }
          continue;
        }
        const hit = this.bestHit(entry.hits);
        const file = hit ? this.bestFile(hit) : null;
        this.patchRow(next.id, hit && file ? { status: 'found', hit, file, text: '' } : { status: 'none', text: 'Niets gevonden' });
      }
    } finally { this.batchRunning = false; }
  }

  /** "Gebruiken" (a transaction: that one file read, its popup prefilled) or "Toevoegen" (a cost: the file attached). */
  async useRow(id: number): Promise<void> {
    const row = this.batchState()?.rows.find((item) => item.id === id);
    if (!row?.hit || !row.file || row.status === 'busy') return;
    this.patchRow(id, { status: 'busy' });
    try {
      if (row.kind === 'line') {
        const line = this.state.bankStatements().find((item) => item.id === row.targetId);
        if (!line) return;
        await this.useForLine(line, row.hit, row.file);
        /* A container's invoice or an existing cost: the recommendation is in the transaction's detail. */
        if (this.reading?.adviceFor(line.id)) { this.batchLine.set(line.id); this.state.openLine(line.id); }
      } else {
        const cost = this.state.costs().find((item) => item.id === row.targetId);
        if (cost) await this.addToCost(cost, row.hit, row.file);
      }
      const failed = this.fileEntry(row.hit, row.file);
      if (failed?.status === 'failed' && !failed.file) this.patchRow(id, { text: failed.error ?? FILE_FAILED });
    } finally {
      this.patchRow(id, { status: 'found' });
    }
  }

  /* --------------------------------------------------------------- texts */

  /** "Q-Park", else the address. */
  who(hit: MailInvoiceHit): string { return hit.fromName?.trim() || hit.fromEmail?.trim() || 'Onbekende afzender'; }
  /** The mail's day in Brussels, dd/mm. */
  sentDay(hit: MailInvoiceHit): string {
    const at = Date.parse(hit.sentAt);
    return Number.isFinite(at) ? SENT_DAY.format(at) : '';
  }
}
