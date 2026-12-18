import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { BankStatementLine } from '../../core/api/banking-api';
import { messageOf, readableFailure } from '../../core/api/errors';
import { MailInvoicesApi } from '../../core/api/mail-invoices-api';
import type { MailInvoiceFile, MailInvoiceHit, MailInvoiceLine, MailInvoiceQuery } from '../../core/api/mail-invoices-api';
import type { CompanyCost } from '../../core/api/models';
import { Ui } from '../../shared/ui';
import { openOfLine, settledLine } from '../../shared/bank-open';
import { BankAssistState } from './bank-assist-state';
import { partyMatches } from './bank-match';
import { allocatedLine, feeLike } from './bank-suggestions';
import { bankTextOf, repairName } from './bank-text';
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
/** POST /match takes at most this many transactions. */
const MATCH_MAX = 150;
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
const statusOf = (failure: unknown): number => (failure && typeof failure === 'object' && 'status' in failure ? Number((failure as { status: unknown }).status) : 0);
const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const phraseKey = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const centsOf = (value: number | null | undefined): number => Math.round((Number.isFinite(value as number) ? value as number : 0) * 100);
/** What is still to link on a transaction, positive (the whole of a free one). */
const openEuro = (line: BankStatementLine): number => Math.abs(openOfLine(line));

/** A hit as a newer server sends it (2026-12-17): the total its file prints and the number in its name, when known. */
export type TotalledHit = MailInvoiceHit & { total?: number | null; number?: string | null };
/** Invoices of one sender in one search that together are exactly the open amount of a transaction. */
export interface MailInvoiceSet { hits: { hit: MailInvoiceHit; file: MailInvoiceFile; total: number; number: string }[] }

/**
 * Two or three invoices of one sender among the hits that together are exactly `open` (two cents), when no single one
 * is it; only when there is exactly one such set (pure). Hits without a known total never count.
 */
export function invoiceSet(hits: readonly MailInvoiceHit[], open: number, fileOf: (hit: MailInvoiceHit) => MailInvoiceFile | null): MailInvoiceSet | null {
  const target = centsOf(open);
  if (target <= 0) return null;
  const rows = (hits as readonly TotalledHit[]).map((hit) => ({ hit, file: fileOf(hit), total: centsOf(hit.total) }))
    .filter((row): row is { hit: TotalledHit; file: MailInvoiceFile; total: number } => !!row.file && row.total > 0);
  if (hits.some((hit) => hit.certain) || rows.some((row) => Math.abs(row.total - target) <= 2)) return null;
  const sender = (hit: MailInvoiceHit): string => (hit.fromEmail?.split('@')[1] ?? hit.fromName ?? '').trim().toLowerCase();
  const found: (typeof rows)[] = [];
  const groups = new Map<string, typeof rows>();
  for (const row of rows) if (sender(row.hit)) groups.set(sender(row.hit), [...(groups.get(sender(row.hit)) ?? []), row]);
  for (const group of groups.values()) {
    const unique = group.filter((row, index) => group.findIndex((other) => other.hit.messageId === row.hit.messageId && other.file.partId === row.file.partId) === index);
    for (let a = 0; a < unique.length; a++) for (let b = a + 1; b < unique.length; b++) {
      if (Math.abs(unique[a].total + unique[b].total - target) <= 2) found.push([unique[a], unique[b]]);
      for (let c = b + 1; c < unique.length; c++) if (Math.abs(unique[a].total + unique[b].total + unique[c].total - target) <= 2) found.push([unique[a], unique[b], unique[c]]);
    }
  }
  if (found.length !== 1) return null;
  return { hits: [...found[0]].sort((x, y) => x.hit.sentAt.localeCompare(y.hit.sentAt))
    .map((row) => ({ hit: row.hit, file: row.file, total: row.total / 100, number: row.hit.number?.trim() || row.file.fileName.replace(/\.[a-z0-9]{2,4}$/i, '') })) };
}

/**
 * The words a mail search takes (pure): each source cleaned to letters, digits, space and .&'- (what the server keeps),
 * without numbers, legal forms or the bank's own words: the first two words of each, and the first word alone when it is
 * a name of five letters or more; no doubles; plus the
 * first name glued ("Q-Park" → "qpark", as sender addresses write it). At most four. Each source is repaired first
 * (bank-text repairName: 'Ea Ncode .nl' -> 'Eancode.nl'). The words an older server searches on; a newer one takes the raw names.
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
    const all = repairName(source ?? '').normalize('NFC').replace(/[^\p{L}\p{N} .&'-]/gu, ' ').split(/\s+/)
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
      /* A domain glues without its suffix: 'Eancode.nl' -> eancode (never 'eancodenl', a word no mail holds). */
      const glued = tokens.join('').replace(/\.[\p{L}]{2,8}$/u, '').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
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
  /** What was asked (null: the old way, by words); "Verder zoeken in Gmail" asks it again with deep. */
  query: MailInvoiceQuery | null;
  /** What the server says it looked for, else the words: "gezocht op …". */
  searchedFor: string[];
  /** Gmail itself was searched (an older server always does). */
  deep: boolean;
}

/** One attachment fetched (and maybe read) this visit. */
export interface MailFileEntry {
  status: 'loading' | 'failed' | 'ready';
  file: File | null;
  /** A failed download, in Dutch. */
  error: string | null;
}

/** A row of "Facturen zoeken in mail": a transaction or a cost, with its best hit. */
/** The viewer: the file (url once fetched), and the main button of the place it was opened from. */
export interface MailPreview {
  hit: MailInvoiceHit;
  file: MailInvoiceFile;
  url: string | null;
  /** The fetched file beside its URL: Delen in the same tap. */
  blob?: Blob | null;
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
  query: MailInvoiceQuery;
  status: 'wait' | 'searching' | 'found' | 'none' | 'failed' | 'busy' | 'done';
  hit: MailInvoiceHit | null;
  file: MailInvoiceFile | null;
  text: string;
}

/**
 * Factuur zoeken in je mail (2026-12-10, 2026-12-17), provided by CostsPage beside FinanceState: whether he sees a
 * connected mailbox, the search per transaction, cost or popup (first the mail stored here, Gmail on "Verder zoeken"),
 * the certain invoices of the open transactions at once (POST /match), the found files fetched on demand, and "Facturen
 * zoeken in mail" for many. No AI here: the server says why a mail was found; "Gebruiken" hands the file to Factuur
 * lezen exactly as a dropped one (InvoiceReadingState.readForLine, or attach on a cost). Nothing here books or links.
 */
@Injectable()
export class MailInvoiceState {
  private readonly state = inject(FinanceState);
  private readonly api = inject(MailInvoicesApi);
  private readonly reading = inject(InvoiceReadingState, { optional: true });
  private readonly assist = inject(BankAssistState, { optional: true });
  private readonly ui = inject(Ui);

  /** He sees a connected mailbox; false until the status said so, and after a 404. */
  readonly available = signal(false);
  private readonly ready: Promise<void>;
  readonly searches = signal<ReadonlyMap<string, MailSearchEntry>>(new Map());
  readonly files = signal<ReadonlyMap<string, MailFileEntry>>(new Map());
  private ticket = 0;
  /** Transactions searched by themselves this visit (the detail, 400 ms after it opened): once per line and open amount. */
  private readonly autoSearched = new Set<string>();
  /** The certain invoice per open transaction (POST /match, once per visit); empty on an older server. */
  private readonly matched = signal<ReadonlyMap<number, MailInvoiceHit>>(new Map());
  private matchAsked = false;

  constructor() {
    this.ready = this.loadStatus();
    /* Once the open outgoing lines are in: one POST /match over them (stored mail only, no Gmail, nothing read). */
    effect(() => {
      const lines = this.matchTargets();
      if (this.matchAsked || !lines.length) return;
      this.matchAsked = true;
      untracked(() => void this.loadMatches(lines));
    });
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
    return mailWords(this.lineQuery(line, typed).names);
  }

  /** A cost's words: its Aan wie and that name's aliases. */
  costWords(name: string | null | undefined): string[] {
    const party = name?.trim() ? this.state.costPartyFor(name) : null;
    return mailWords([name, party?.name, ...(party?.aliases ?? [])]);
  }

  /** What to look for at a transaction; `typed` is the name he typed in the popup. Names go raw: the server makes the variants. */
  lineQuery(line: BankStatementLine, typed: string | null = null): MailInvoiceQuery {
    const card = CARD_LINE.test(line.reference ?? '');
    const proposal = this.assist?.proposalFor(line.id) ?? null;
    const text = bankTextOf(line);
    const names = [typed, proposal?.merchant, proposal?.party ?? this.matchedParty(line), text.title, card ? null : line.counterparty]
      .map((name) => name?.replace(/\s+/g, ' ').trim() ?? '').filter((name) => !!name);
    /* The clean mededeling first (an invoice number, a +++ reference), then the bank's own text (its IBAN); a card line's sub is place and time. */
    const refs = [card ? '' : text.sub, line.reference ?? ''].map((ref) => ref.replace(/\s+/g, ' ').trim()).filter((ref) => !!ref);
    /* What is still open on it: after a part was linked the next invoice is that amount (2026-12-17). */
    return { names: [...new Set(names)], refs: [...new Set(refs)], amount: openEuro(line) || Math.abs(line.amountEur), day: this.state.lineDay(line) };
  }

  /** What to look for at a cost or a popup without a transaction. */
  costQuery(cost: { party: string | null; date: string; reference?: string | null; amount?: number | null }): MailInvoiceQuery {
    const party = cost.party?.trim() ? this.state.costPartyFor(cost.party) : null;
    const names = [cost.party, party?.name, ...(party?.aliases ?? [])].map((name) => name?.replace(/\s+/g, ' ').trim() ?? '').filter((name) => !!name);
    return { names: [...new Set(names)], refs: cost.reference?.trim() ? [cost.reference.trim()] : [], amount: cost.amount || null, day: cost.date };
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

  /** One search the old way, by words (always Gmail); never throws. */
  async search(key: string, words: readonly string[], day: string): Promise<MailSearchEntry | null> {
    await this.ready;
    if (!this.available() || !words.length || !day) return null;
    return this.run(key, { words: [...words], day, query: null }, () => this.api.search(words, day));
  }

  /**
   * One search by names, references, an amount and a day (the transaction, a cost and the invoice popup all ask through
   * here); `deep` false keeps to the mail stored here. Never throws. An older server gets the words of the names.
   */
  async searchFor(key: string, query: MailInvoiceQuery): Promise<MailSearchEntry | null> {
    await this.ready;
    if (!this.available() || !query.day) return null;
    const words = mailWords(query.names);
    /* An older server needs a word: a typed number or amount goes as one. */
    const fallback = [...(query.refs ?? []), query.amount ? query.amount.toFixed(2) : '']
      .map((text) => text.replace(/[^\p{L}\p{N} .&'-]/gu, ' ').trim().slice(0, 40)).filter((text) => text.length >= 3);
    const sent = words.length ? words : fallback.slice(0, 1);
    if (!sent.length && !query.names.length) return null;
    return this.run(key, { words: sent, day: query.day, query }, () => this.api.find(query, sent));
  }

  private async run(key: string, base: Pick<MailSearchEntry, 'words' | 'day' | 'query'>, ask: () => Promise<import('../../core/api/mail-invoices-api').MailInvoiceSearch>): Promise<MailSearchEntry | null> {
    const ticket = ++this.ticket;
    const start: MailSearchEntry = { key, ...base, hits: [], skipped: 0, error: null, limited: false, ticket, status: 'searching',
      searchedFor: base.words, deep: base.query ? base.query.deep !== false : true };
    this.put(start);
    let entry: MailSearchEntry;
    try {
      const answer = await ask();
      if (!answer.available) this.setAvailable(false);
      const hits = answer.hits ?? [];
      entry = { ...start, status: 'done', hits: [...hits.filter((hit) => hit.certain), ...hits.filter((hit) => !hit.certain)], skipped: answer.skipped ?? 0,
        searchedFor: answer.searchedFor?.length ? answer.searchedFor : base.words, deep: answer.deep ?? true };
    } catch (failure) {
      const status = statusOf(failure);
      if (status === 404) this.setAvailable(false);
      entry = { ...start, status: 'failed', limited: status === 429, error: status === 429 || status === 502 || status === 400 ? messageOf(failure, SEARCH_FAILED) : SEARCH_FAILED };
    }
    if (this.searches().get(key)?.ticket !== ticket) return null;
    this.put(entry);
    return entry;
  }

  /**
   * The open transaction's own search, by itself in the detail (stored mail only, no Gmail): once per line and visit,
   * and not when a search of it is there already ("Facturen zoeken in mail", an earlier visit of the detail).
   */
  autoSearchLine(line: BankStatementLine): void {
    const asked = `${line.id}:${centsOf(openEuro(line))}`;
    if (!this.available() || line.amountEur >= 0 || settledLine(line) || this.autoSearched.has(asked)) return;
    this.autoSearched.add(asked);
    const known = this.entry(`line:${line.id}`);
    if (known && !this.staleFor(known, line)) return;
    void this.searchFor(`line:${line.id}`, { ...this.lineQuery(line), deep: false });
  }

  /** A search of this transaction for another amount than what is open on it now (a part was linked since). */
  staleFor(entry: MailSearchEntry, line: BankStatementLine): boolean {
    const open = openEuro(line);
    return entry.status !== 'searching' && !!entry.query?.amount && !!open && Math.abs(centsOf(entry.query.amount) - centsOf(open)) > 2;
  }

  /** "Verder zoeken in Gmail": the same question with Gmail itself. */
  searchDeeper(key: string): void {
    const entry = this.entry(key);
    if (!entry || entry.status === 'searching') return;
    if (entry.query) void this.searchFor(key, { ...entry.query, deep: true });
    else void this.search(key, entry.words, entry.day);
  }

  /**
   * His own words in the card's field: an amount ("244,00"), a number with digits (an invoice or order number), or a
   * name; on the same day as the search before it, with Gmail too (he asked).
   */
  searchTyped(key: string, text: string, day: string): void {
    const typed = text.trim().slice(0, 120);
    if (!typed || !day) return;
    const amount = typedAmount(typed);
    /* An amount alone only finds mail of about that day: the name looked for before goes along. */
    const query: MailInvoiceQuery = amount !== null ? { names: this.entry(key)?.query?.names ?? [], refs: [], amount, day, deep: true }
      : /\d/.test(typed) ? { names: [], refs: [typed], amount: null, day, deep: true }
      : { names: [typed], refs: [], amount: null, day, deep: true };
    void this.searchFor(key, query);
  }

  /** "Zoek in mail" at a transaction (by hand): the stored mail first. */
  async searchLine(line: BankStatementLine): Promise<void> {
    await this.searchFor(`line:${line.id}`, { ...this.lineQuery(line), deep: false });
  }

  /** "Zoek in mail" on a cost (its menu): the detail opens with the search. */
  openForCost(cost: CompanyCost): void {
    if (!cost.id) return;
    this.state.inspectItem({ kind: 'cost', id: cost.id });
    void this.searchCost(cost);
  }

  async searchCost(cost: CompanyCost): Promise<void> {
    if (!cost.id) return;
    await this.searchFor(`cost:${cost.id}`, { ...this.costQuery({ party: cost.party, date: cost.date, reference: cost.reference, amount: cashTotalOf(cost) }), deep: false });
  }

  /* ------------------------------------------------------------- matches */

  /** Open outgoing transactions of the last 120 days for POST /match, newest first (no bank charges). */
  private readonly matchTargets = computed(() => {
    if (!this.available()) return [];
    const since = addDays(this.state.today(), -LINE_WINDOW_DAYS);
    return this.state.bankStatements()
      .filter((line) => line.amountEur < 0 && !allocatedLine(line) && this.state.officialBankLine(line) && !this.state.archivedBankLine(line) && !feeLike(line))
      .map((line) => ({ line, day: this.state.lineDay(line) }))
      .filter((row) => row.day >= since)
      .sort((a, b) => b.day.localeCompare(a.day) || b.line.id - a.line.id)
      .slice(0, MATCH_MAX).map((row) => row.line);
  });

  private async loadMatches(lines: readonly BankStatementLine[]): Promise<void> {
    const ask: MailInvoiceLine[] = lines.map((line) => {
      const query = this.lineQuery(line);
      return { id: line.id, day: query.day, amount: query.amount ?? 0, names: [...query.names], refs: [...(query.refs ?? [])] };
    });
    try {
      const answer = await this.api.match(ask);
      if (!answer.available) return;
      const map = new Map<number, MailInvoiceHit>();
      for (const row of answer.matches ?? []) if (row?.hit && Number.isSafeInteger(row.lineId)) map.set(row.lineId, row.hit);
      this.matched.set(map);
    } catch { /* An older server (404) or a failure: no marks, the search per line still works. */ }
  }

  /** The certain invoice found in the stored mail for an open transaction ("Factuur in je mail" on its row). */
  lineMatch(line: BankStatementLine): MailInvoiceHit | null {
    if (line.amountEur >= 0 || allocatedLine(line)) return null;
    const hit = this.matched().get(line.id) ?? null;
    return hit && !this.isBooked(hit) ? hit : null;
  }

  /* ---------------------------------------------------------- booked ones */

  /**
   * Files of found mails booked this visit, with the cost they became (null: a container invoice): a booked invoice is not
   * offered again (2026-12-17), until that cost is deleted.
   */
  private readonly bookedFiles = signal<ReadonlyMap<string, number | null>>(new Map());
  /** The booked files whose cost still exists. */
  private readonly bookedKeys = computed<ReadonlySet<string>>(() => {
    const booked = this.bookedFiles();
    if (!booked.size) return new Set();
    const costs = new Set(this.state.costs().map((cost) => cost.id));
    return new Set([...booked].filter(([, costId]) => costId === null || costs.has(costId)).map(([key]) => key));
  });
  /** A mail with one of its invoices booked: no longer certain, and its total was that file's (one copy per hit, so a set keeps its rows). */
  private readonly partly = new WeakMap<MailInvoiceHit, MailInvoiceHit>();
  /** Invoices still to book on a transaction, after the one of a set that is open now. */
  private readonly queued = new Map<number, MailInvoiceSet['hits']>();

  /** Every invoice of the mail is booked: its PDFs, or all its files when it has none. */
  isBooked(hit: MailInvoiceHit): boolean {
    const booked = this.bookedKeys();
    if (!booked.size || !hit.files.length) return false;
    const pdfs = hit.files.filter((file) => /pdf/i.test(file.mimeType));
    return (pdfs.length ? pdfs : hit.files).every((file) => booked.has(this.fileKey(hit, file)));
  }

  /** The hits of a search that were not booked since; one with a file booked stays for its other files. */
  openHits(hits: readonly MailInvoiceHit[]): MailInvoiceHit[] {
    const booked = this.bookedKeys();
    if (!booked.size) return [...hits];
    return hits.filter((hit) => !this.isBooked(hit)).map((hit) => {
      if (!hit.files.some((file) => booked.has(this.fileKey(hit, file)))) return hit;
      const copy = this.partly.get(hit) ?? { ...hit, certain: false, total: null } as MailInvoiceHit;
      this.partly.set(hit, copy);
      return copy;
    });
  }

  /**
   * A cost or container invoice was booked with these files: the mails they came from are not offered again. On a
   * transaction booked from a set, the next invoice of that set, to open on what is left. `costId`: the cost it became.
   */
  markBooked(files: readonly File[], lineId: number | null, costId: number | null = null): MailInvoiceSet['hits'][number] | null {
    const keys = [...this.files()].filter(([, entry]) => !!entry.file && files.includes(entry.file)).map(([key]) => key);
    if (keys.length) this.bookedFiles.update((known) => new Map([...known, ...keys.map((key) => [key, costId] as const)]));
    if (lineId === null || !keys.length) return null;
    const queue = this.queued.get(lineId) ?? [];
    if (!queue.some((row) => keys.includes(this.fileKey(row.hit, row.file)))) return null;
    const rest = queue.filter((row) => { const key = this.fileKey(row.hit, row.file); return !keys.includes(key) && !this.bookedKeys().has(key); });
    if (rest.length) this.queued.set(lineId, rest); else this.queued.delete(lineId);
    return rest[0] ?? null;
  }

  /** The invoices of one sender in this search that together are what is open on the transaction. */
  setFor(key: string, line: BankStatementLine): MailInvoiceSet | null {
    const entry = this.entry(key);
    if (!entry || entry.status !== 'done' || this.staleFor(entry, line) || settledLine(line)) return null;
    return invoiceSet(this.openHits(entry.hits), openEuro(line), (hit) => this.bestFile(hit));
  }

  /** "Boeken" on a set: the popup on its first invoice; the others follow, each on what is left. */
  async bookSet(line: BankStatementLine, set: MailInvoiceSet): Promise<void> {
    const [first, ...rest] = set.hits;
    if (!first) return;
    this.queued.set(line.id, [first, ...rest]);
    await this.useForLine(line, first.hit, first.file);
  }

  /* ----------------------------------------------------------------- files */

  /** The file of a hit to use: its likely invoice, else a PDF, else the first (a mail without file: none). */
  bestFile(hit: MailInvoiceHit): MailInvoiceFile | null {
    if (hit.kind === 'LINK') return null;
    const pdf = (file: MailInvoiceFile): boolean => /pdf/i.test(file.mimeType);
    /* A file booked already is not the one to use: the next invoice of the same mail is. */
    const booked = this.bookedKeys(), free = hit.files.filter((file) => !booked.has(this.fileKey(hit, file)));
    const files = free.length ? free : hit.files;
    return files.find((file) => file.likelyInvoice && pdf(file)) ?? files.find((file) => file.likelyInvoice)
      ?? files.find(pdf) ?? files[0] ?? null;
  }

  /** The best hit of a search: a certain one first, then a likely invoice as PDF (a logo in a forwarded mail is no invoice), then any likely one, else the first. */
  bestHit(hits: readonly MailInvoiceHit[]): MailInvoiceHit | null {
    return hits.find((hit) => hit.certain) ?? hits.find((hit) => hit.files.some((file) => file.likelyInvoice && /pdf/i.test(file.mimeType)))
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
    this.preview.set(fetched ? { ...open, url: URL.createObjectURL(fetched), blob: fetched } : { ...open, failed: true });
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

  /** The attachment (or the mail as a PDF, partId 'mail') as a File, fetched once this visit; null after a failure, which the entry tells. */
  async fetch(hit: MailInvoiceHit, part: MailInvoiceFile): Promise<File | null> {
    const key = this.fileKey(hit, part);
    const known = this.files().get(key);
    if (known?.file) return known.file;
    this.putFile(key, { status: 'loading', file: null, error: null });
    try {
      const file = await this.api.file(hit, part);
      this.putFile(key, { status: 'ready', file, error: null });
      return file;
    } catch (failure) {
      const readable = await readableFailure(failure);
      this.putFile(key, { status: 'failed', file: null, error: statusOf(readable) === 429 ? messageOf(readable, FILE_FAILED) : FILE_FAILED });
      return null;
    }
  }

  /* ------------------------------------------------------------ using one */

  /** "Gebruiken" at a transaction: exactly a file dropped on it (read, the cost on this transaction prefilled, the file attached). */
  async useForLine(line: BankStatementLine, hit: MailInvoiceHit, part: MailInvoiceFile): Promise<void> {
    if (this.reading?.lineBusy() === line.id || this.state.saving()) return;
    const opening = this.state.costOpening();
    const file = await this.fetch(hit, part);
    const current = this.state.bankStatements().find((row) => row.id === line.id) ?? line;
    if (!file || settledLine(current)) return;
    /* He opened another invoice while this one came in: never over what he is typing. The file is here now, so the next click is at once. */
    if (opening !== this.state.costOpening() && this.state.costDraft()) { this.ui.toast('De factuur uit je mail is binnen. Klik straks opnieuw op Gebruiken.'); return; }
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
  /** The transaction of the row last used: the sheet steps aside while the popup has it open on screen (a container to link). */
  private readonly batchLine = signal<number | null>(null);

  /**
   * Open outgoing transactions of the last 120 days that a mail may document (no bank charges): those with a certain
   * invoice in the mail (POST /match) first, then the newest.
   */
  readonly lineTargets = computed(() => {
    const matched = this.matched();
    const open = this.matchTargets().filter((line) => !this.assist?.proposalFor(line.id)?.bankFee);
    return [...open.filter((line) => matched.has(line.id)), ...open.filter((line) => !matched.has(line.id))].slice(0, BATCH_MAX);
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
      const done = row.kind === 'line' ? !lines.get(row.targetId) || settledLine(lines.get(row.targetId)!) : documented.has(row.targetId);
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
        const query = { ...this.lineQuery(line), deep: false };
        const row = this.row('line', line.id, bankTextOf(line).title, `${ddmm(query.day)} · ${euro.format(Math.abs(line.amountEur))}`, query);
        /* A certain invoice of POST /match: the row starts found, no search. */
        const hit = this.lineMatch(line);
        return hit ? { ...row, status: 'found' as const, hit, file: this.bestFile(hit) } : row;
      })
      : this.costTargets().map((cost) => this.row('cost', cost.id!, cost.description || cost.party || 'Kost',
        [cost.party, ddmm(cost.date), euro.format(cashTotalOf(cost))].filter(Boolean).join(' · '),
        { ...this.costQuery({ party: cost.party, date: cost.date, reference: cost.reference, amount: cashTotalOf(cost) }), deep: false }));
    this.batchLine.set(null);
    this.batchState.set({ kind, rows });
    void this.runBatch();
  }

  private row(kind: 'line' | 'cost', targetId: number, title: string, sub: string, query: MailInvoiceQuery): MailBatchRow {
    const any = query.names.length > 0 || (query.refs?.length ?? 0) > 0;
    return { id: ++this.batchId, kind, targetId, title, sub, words: mailWords(query.names), day: query.day, query, status: any ? 'wait' : 'none', hit: null, file: null,
      text: any ? '' : 'Geen naam om op te zoeken' };
  }

  closeBatch(): void {
    this.batchState.set(null);
    this.batchLine.set(null);
  }

  private patchRow(id: number, patch: Partial<MailBatchRow>): void {
    this.batchState.update((open) => (open ? { ...open, rows: open.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)) } : open));
  }

  /** One search at a time (the stored mail); Gmail asking to wait stops what still waits. A finished search of this visit on the same day is reused. */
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
        const entry = known?.status === 'done' && known.day === next.day ? known : await this.searchFor(key, next.query);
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
        const hit = this.bestHit(this.openHits(entry.hits));
        const file = hit ? this.bestFile(hit) : null;
        this.patchRow(next.id, hit && (file || hit.kind === 'LINK') ? { status: 'found', hit, file, text: '' } : { status: 'none', text: 'Niets gevonden' });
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
        this.batchLine.set(line.id);
        await this.useForLine(line, row.hit, row.file);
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

/** A typed amount in euro ("244,00", "€ 244", "1.874,30", "1874.30"), else null: a bare whole number is an invoice or order number. */
export function typedAmount(text: string): number | null {
  const euroSign = /€|\beur\b/i.test(text);
  const clean = text.replace(/€|\beur\b/gi, '').replace(/\s/g, '');
  if (!/^\d{1,3}(?:[.,]?\d{3})*(?:[.,]\d{1,2})?$/.test(clean)) return null;
  const decimals = /[.,]\d{1,2}$/.exec(clean);
  if (!decimals && !euroSign) return null;
  const whole = (decimals ? clean.slice(0, decimals.index) : clean).replace(/[.,]/g, '');
  const value = Number(`${whole}.${decimals ? decimals[0].slice(1) : '0'}`);
  return Number.isFinite(value) && value > 0 ? value : null;
}
