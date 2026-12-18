/**
 * Gedeeld (2026-12-18): the words and rules of the list of shared files, the same as ERP · Live shows them. Pure and
 * import-free (types only): node-tested (tools/shared-files.test.mjs). The server writes the proposal lines; this file
 * only decides what a tap does, how a row's quiet line reads and how a drop on the web is cut into shares.
 */
import type { SharedChoice, SharedItem, SharedSummary } from '../../core/api/shared-files-api';
import type { DocumentKind } from '../../core/api/models';

/* ================================================================ sharing from the web */

/** A share holds one document, or at most this many pictures. */
export const SHARE_PICTURES_MAX = 10;
/** One request stays under this (the server takes 64 MB a request). */
export const SHARE_REQUEST_MAX_BYTES = 48 * 1024 * 1024;
/** One file at most (MediaUploadPolicy.MAX_BYTES); a bigger one is refused here with the server's own sentence. */
export const SHARE_FILE_MAX_BYTES = 25 * 1024 * 1024;
export const SHARE_FILE_TOO_BIG = 'Een bestand mag maximaal 25 MB groot zijn';

const PICTURE = /^image\/(jpeg|png|gif|webp)$/i;
const PICTURE_NAME = /\.(jpe?g|png|gif|webp)$/i;

type FileLike = { name: string; type: string; size: number };

export function isPicture(file: FileLike): boolean {
  return PICTURE.test(file.type) || (!file.type && PICTURE_NAME.test(file.name));
}

/** An iPhone photo as HEIC or HEIF (by type or name): the server takes none, the web sends it as JPEG. */
export function isHeic(file: Pick<FileLike, 'name' | 'type'>): boolean {
  return /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/**
 * A drop cut into shares: every document alone, the pictures in the order given in shares of at most ten and under
 * 48 MB together. The server reads each share as one or more papers.
 */
export function shareBatches<T extends FileLike>(files: readonly T[]): T[][] {
  const out: T[][] = [];
  let pictures: T[] = [];
  let bytes = 0;
  for (const file of files) {
    if (!isPicture(file)) { out.push([file]); continue; }
    if (pictures.length && (pictures.length >= SHARE_PICTURES_MAX || bytes + file.size > SHARE_REQUEST_MAX_BYTES)) {
      out.push(pictures);
      pictures = [];
      bytes = 0;
    }
    pictures.push(file);
    bytes += file.size;
  }
  if (pictures.length) out.push(pictures);
  return out;
}

/* ================================================================ how a row reads */

const TIME = new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DATE_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "8 dec" or "8 dec 2026" from a yyyy-MM-dd day: the month in three letters, no dot (the same on every browser). */
function dayWords(key: string, withYear: boolean): string {
  const [year, month, day] = key.split('-').map(Number);
  const words = `${day} ${MONTHS[month - 1] ?? ''}`;
  return withYear ? `${words} ${year}` : words;
}

/**
 * When a row was shared, Brussels time on the 24-hour clock: "14:20" today, "gisteren 14:20", "12 dec 14:20" earlier
 * this year, "12 dec 2025" in another year.
 */
export function sharedWhen(iso: string, now: Date): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = DATE_KEY.format(date);
  const today = DATE_KEY.format(now);
  if (day === today) return TIME.format(date);
  if (day === DATE_KEY.format(new Date(now.getTime() - 86_400_000))) return `gisteren ${TIME.format(date)}`;
  if (day.slice(0, 4) === today.slice(0, 4)) return `${dayWords(day, false)} ${TIME.format(date)}`;
  return dayWords(day, true);
}

/** A date in facts and "Terugzetten tot": "8 dec 2026" (a yyyy-MM-dd day as it is; a moment in Brussels time). */
export function sharedDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dayWords(value, true);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dayWords(DATE_KEY.format(date), true);
}

/** "3 foto's" (a straight apostrophe), "2 bestanden", or nothing for one file. */
export function fileCount(files: readonly FileLike[] | readonly { contentType: string; name: string }[]): string {
  const list = files as readonly { contentType?: string; type?: string; name: string }[];
  if (list.length < 2) return '';
  const pictures = list.every((file) => isPicture({ name: file.name, type: file.contentType ?? file.type ?? '', size: 0 }));
  return `${list.length} ${pictures ? "foto's" : 'bestanden'}`;
}

/** The quiet end of line 1: "3 foto's · 14:20 · door Berat". */
export function rowMeta(item: Pick<SharedItem, 'files' | 'sharedAt' | 'mine' | 'sharedBy'>, now: Date): string {
  return [fileCount(item.files), sharedWhen(item.sharedAt, now), item.mine === false && item.sharedBy ? `door ${item.sharedBy}` : '']
    .filter(Boolean).join(' · ');
}

/** The row's title: the AI's, else the file's own name. */
export function rowTitle(item: Pick<SharedItem, 'title' | 'files'>): string {
  return item.title?.trim() || item.files[0]?.name || 'Bestand';
}

/** Line 2: the server's proposal, or "Kies waar het hoort". */
export function rowLine(item: Pick<SharedItem, 'proposal'>): string {
  return item.proposal?.line?.trim() || 'Kies waar het hoort';
}

/** Line 2 in the tint: the server knows a place or a step (not for "kies" lines, LOW or CHOOSE). */
export function lineTinted(item: Pick<SharedItem, 'proposal' | 'certainty'>): boolean {
  const action = item.proposal?.action;
  return !!action && action !== 'CHOOSE' && item.certainty !== 'LOW';
}

export type RowTap = 'accept' | 'book' | 'quote' | 'aside' | 'open';

/**
 * What a tap on the row does: only what the server is sure of (HIGH) acts at once: a FILE is filed, an ASIDE is "Niet
 * nodig". BOOK and QUOTE open their screens (nothing is booked or made there before his own tap). Anything else (an unsure
 * FILE or ASIDE such as "Eigen document · niet nodig?", LOW, CHOOSE, nothing read) opens the item with its choices.
 */
export function rowTap(item: Pick<SharedItem, 'proposal' | 'certainty' | 'state'>): RowTap {
  if (item.state !== 'READY' && item.state !== 'UNREAD') return 'open';
  switch (item.proposal?.action) {
    case 'FILE': return item.certainty === 'HIGH' ? 'accept' : 'open';
    case 'BOOK': return 'book';
    case 'QUOTE': return 'quote';
    case 'ASIDE': return item.certainty === 'HIGH' ? 'aside' : 'open';
    default: return 'open';
  }
}

/** "Bewaar alle N": the open items a tap files at once (FILE, HIGH). Shown from two on. */
export function bulkReady<T extends Pick<SharedItem, 'proposal' | 'certainty' | 'state'>>(items: readonly T[]): T[] {
  return items.filter((item) => item.state === 'READY' && rowTap(item) === 'accept');
}

/** The open choices of an item: the proposal first, then at most three alternatives. */
export function choicesOf(item: Pick<SharedItem, 'proposal' | 'alternatives'>): SharedChoice[] {
  return [item.proposal, ...(item.alternatives ?? [])].filter((choice): choice is SharedChoice => !!choice).slice(0, 4);
}

/** A done row in Eerder: "Bij PO-2026-014 · Packing list gezet", "Geboekt · kost DHL", "Niet nodig". */
export function doneLine(item: Pick<SharedItem, 'done' | 'state'>): string {
  const done = item.done;
  if (item.state === 'SET_ASIDE' || done?.how === 'ASIDE') return 'Niet nodig';
  if (!done) return '';
  const label = done.label?.trim();
  switch (done.how) {
    case 'FILED': return !label ? 'Bewaard' : done.type === 'FOLDER' ? `In ${label} gezet` : `Bij ${label} gezet`;
    case 'BOOKED': return label ? `Geboekt · ${label}` : 'Geboekt';
    case 'QUOTED': return label ? `Offerte ${label}` : 'Offerte gemaakt';
    case 'ALREADY': return label ? `Staat al bij ${label}` : 'Stond er al';
    case 'LINKED': return label ? `Gekoppeld · ${label}` : 'Gekoppeld';
    case 'SPLIT': return 'Apart gesorteerd';
    default: return label ?? '';
  }
}

/** Terugzetten is there until undoUntil (filed items) or always for "Niet nodig" (Opnieuw bekijken). */
export function canUndo(item: Pick<SharedItem, 'done' | 'state'>, now: Date): boolean {
  const until = item.done?.undoUntil;
  return item.state === 'DONE' && item.done?.how === 'FILED' && !!until && new Date(until).getTime() > now.getTime();
}

/* ================================================================ the PO dossier kinds ("als Packing list") */

/** The dossier's own words (PurchaseDocument.dutchLabel on the server), never lowercased: "als Proforma (PI)". */
export const SHARED_DOCUMENT_KINDS: readonly { value: DocumentKind; label: string }[] = [
  { value: 'PACKING_LIST', label: 'Packing list' },
  { value: 'BILL_OF_LADING', label: 'Bill of lading' },
  { value: 'COMMERCIAL_INVOICE', label: 'Commercial invoice' },
  { value: 'PROFORMA_INVOICE', label: 'Proforma (PI)' },
  { value: 'INVOICE', label: 'Factuur' },
  { value: 'CUSTOMS', label: 'Douanedocument' },
  { value: 'PAYMENT_PROOF', label: 'Betaalbewijs' },
  { value: 'OTHER', label: 'Andere' },
];

export function documentKindLabel(kind: DocumentKind | null | undefined): string {
  return SHARED_DOCUMENT_KINDS.find((option) => option.value === kind)?.label ?? 'Andere';
}

/* ================================================================ the home row */

/** "3 klaar · 1 factuur", or the one item's title. */
export function homeContext(summary: Pick<SharedSummary, 'open' | 'ready' | 'invoices'>, oneTitle: string | null): string {
  if (summary.open === 1 && oneTitle) return oneTitle;
  const parts = [summary.ready > 0 ? `${summary.ready} klaar` : `${summary.open} te bekijken`];
  if (summary.invoices > 0) parts.push(`${summary.invoices} ${summary.invoices === 1 ? 'factuur' : 'facturen'}`);
  return parts.join(' · ');
}
