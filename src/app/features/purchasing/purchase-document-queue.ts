import type { DocumentKind, PurchaseDocument } from '../../core/api/models';
import { isInvoiceKind } from '../../shared/image-to-pdf';
import { MAX_PROOF_BYTES, proofFileKey } from '../../shared/payment-proof-selection';

export const DOCUMENT_KINDS = [
  { value: 'BILL_OF_LADING', label: 'Bill of lading (B/L)' },
  { value: 'PACKING_LIST', label: 'Packing list' },
  { value: 'CUSTOMS', label: 'Douanedocument' },
  { value: 'COMMERCIAL_INVOICE', label: 'Commercial invoice' },
  { value: 'PROFORMA_INVOICE', label: 'Proforma (PI)' },
  { value: 'INVOICE', label: 'Factuur' },
  { value: 'PAYMENT_PROOF', label: 'Betaalbewijs' },
  { value: 'OTHER', label: 'Andere' },
] as const;

export interface DossierFile {
  file: File;
  kind: DocumentKind;
  label: string;
  error?: string;
  uncertain?: boolean;
}

export interface DocumentBatch {
  orderId: number;
  number?: string;
  kind: DocumentKind;
  initial?: File[];
  /** A departure already confirmed by the user. Start only after the status was saved. */
  departure?: string;
  /** The B/L reader only reads PDFs. Other dossier uploads accept scans and office documents. */
  reader?: boolean;
  legacyPayments?: { id: number; label: string }[];
}

export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.gif,.xlsx,.xls,.doc,.docx,.pptx,.csv,.txt';
export const BILL_ACCEPT = '.pdf,.jpg,.jpeg,.png';

export function documentSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toLocaleString('nl-BE', {maximumFractionDigits: 1}) + ' MB'
    : Math.max(1, Math.round(bytes / 1024)) + ' kB';
}

export function fileIssue(file: Pick<File, 'name' | 'size' | 'type'>, accept: string): string | null {
  if (!Number.isFinite(file.size) || file.size <= 0) return 'Dit bestand is leeg.';
  if (file.size > MAX_PROOF_BYTES) return 'Kies een bestand van maximaal 25 MB.';
  if (accept.split(',').some(ext => file.name.toLowerCase().endsWith(ext)) || (!file.name.includes('.') && file.type === 'application/pdf')) return null;
  if (accept === '.pdf') return 'Kies een PDF om deze B/L te laten lezen.';
  return accept === BILL_ACCEPT ? 'Kies een PDF, JPG of PNG.' : 'Kies een PDF, foto, Office-, tekst- of CSV-bestand.';
}

/** Keep all earlier choices. A repeated drop, a cancelled picker or an invalid item never replaces the list. */
export function appendDocuments(current: readonly DossierFile[], incoming: readonly File[], kind: DocumentKind,
                                accept = DOCUMENT_ACCEPT): { rows: DossierFile[]; errors: string[] } {
  const keys = new Set(current.map(item => proofFileKey(item.file)));
  const rows = [...current];
  const errors: string[] = [];
  for (const file of incoming) {
    const key = proofFileKey(file);
    const issue = fileIssue(file, accept);
    if (issue) errors.push(file.name + ' · ' + issue);
    else if (keys.has(key)) errors.push(file.name + ' staat al in je selectie.');
    else {
      rows.push({file, kind, label: ''});
      keys.add(key);
    }
  }
  return { rows, errors };
}

export function documentSlots(existing: readonly PurchaseDocument[], kind: DocumentKind, paymentId: number | null): number {
  const forPayment = kind === 'PAYMENT_PROOF' && paymentId != null;
  const count = existing.filter(doc => forPayment ? doc.paymentId === paymentId : doc.paymentId == null && doc.kind === kind).length;
  return Math.max(0, (isInvoiceKind(kind) ? 10 : 5) - count);
}

/** Calculate the limits per destination, even when the user changes type after picking the files. */
export function batchIssue(existing: readonly PurchaseDocument[], rows: readonly DossierFile[], paymentId: number | null): string | null {
  for (const {value, label} of DOCUMENT_KINDS) {
    const selected = rows.filter(row => row.kind === value);
    if (!selected.length) continue;
    const free = documentSlots(existing, value, paymentId);
    if (selected.length > free) return label + ' · ' + selected.length + ' gekozen, ' + free
      + (free === 1 ? ' plaats vrij.' : ' plaatsen vrij.') + ' Wijzig de soort of haal bestanden uit de selectie.';
    if (value === 'PAYMENT_PROOF' && selected.some(row => fileIssue(row.file, BILL_ACCEPT))) {
      return 'Kies voor betaalbewijzen een PDF, JPG of PNG.';
    }
  }
  if (rows.some(row => row.label.trim().length > 255)) return 'Een omschrijving mag maximaal 255 tekens bevatten.';
  return null;
}

/** Unique names even when two original documents have the same title or contain a folder path. */
export function archiveEntry(doc: Pick<PurchaseDocument, 'originalFilename' | 'id'>): string {
  const name = doc.originalFilename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim();
  return doc.id + '-' + (name || 'document');
}
