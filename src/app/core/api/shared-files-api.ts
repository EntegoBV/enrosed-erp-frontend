import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { DocumentKind } from './models';
import type { InvoiceReading } from './invoice-reading-api';

/*
 * Gedeeld (2026-12-18): files he shares into ENROSED from the phone or drops on the web are read by the server, which
 * proposes where each belongs. Nothing is filed, booked or linked before one of his own taps (accept, file, done). The
 * shapes are exactly the server's JSON (be.enrosed.media.share; work/apps-r11/next/SHARE-API.md). The words in `line`,
 * `why`, `unread`, `notes` and every refusal are the server's Dutch: show them as they are.
 */

export type SharedSource = 'SHARE' | 'OPEN_IN' | 'FILES' | 'WEB';
export type SharedState = 'READY' | 'UNREAD' | 'READING' | 'DONE' | 'SET_ASIDE';
export type SharedAction = 'FILE' | 'BOOK' | 'QUOTE' | 'ASIDE' | 'CHOOSE';
export type SharedCertainty = 'HIGH' | 'MEDIUM' | 'LOW';
export type SharedTargetType = 'PURCHASE_ORDER' | 'COMPANY_COST' | 'PRODUCT' | 'FOLDER';
export type SharedDoneHow = 'FILED' | 'BOOKED' | 'QUOTED' | 'ALREADY' | 'LINKED' | 'SPLIT' | 'ASIDE';

export interface SharedFile { position: number; assetId: number; name: string; contentType: string; sizeBytes: number }

export interface SharedTarget { type: SharedTargetType; id?: number | null; ids?: number[] | null; label?: string | null }

/** A proposal (choice 0) or an alternative (1 to 3); absent keys are left out by the server. */
export interface SharedChoice {
  choice: number;
  action: SharedAction;
  /** At most 48 characters, the server's words; MEDIUM ends with "?". */
  line: string;
  why?: string | null;
  target?: SharedTarget | null;
  documentKind?: DocumentKind | null;
  asPdf?: boolean | null;
  documentLabel?: string | null;
}

export interface SharedDone {
  how: SharedDoneHow;
  type: string | null;
  id: number | null;
  label: string | null;
  at: string;
  by: string | null;
  /** Only while Terugzetten can take it back. */
  undoUntil: string | null;
}

export interface SharedFacts { number: string | null; date: string | null; total: string | null; currency: string | null }

export interface SharedItem {
  id: number;
  requestId: string;
  state: SharedState;
  sharedAt: string;
  sharedBy: string | null;
  /** false: another person shared it ("door <sharedBy>"). */
  mine: boolean;
  source: SharedSource | string;
  files: SharedFile[];
  pdfAssetId: number | null;
  kind: string | null;
  kindLabel: string | null;
  title: string | null;
  facts: SharedFacts | null;
  certainty: SharedCertainty | null;
  proposal: SharedChoice | null;
  alternatives: SharedChoice[] | null;
  customer: { id: number; label: string } | null;
  reading: 'NONE' | 'BUSY' | 'READY';
  notes: string | null;
  unread: string | null;
  done: SharedDone | null;
  splitFrom: number | null;
}

export interface SharedDrop {
  requestId: string;
  state: 'READING' | 'READ';
  sharedAt: string;
  sharedBy: string | null;
  mine: boolean;
  source: string;
  files: SharedFile[];
  already: { position: number; line: string }[];
  items: SharedItem[];
}

export interface SharedList { reading: SharedDrop[]; items: SharedItem[]; openCount: number }

export interface SharedSummary { open: number; ready: number; reading: number; invoices: number; available: boolean }

export interface SharedFileRequest {
  targetType: SharedTargetType;
  targetId?: number | null;
  productIds?: number[] | null;
  folderId?: number | null;
  documentKind?: DocumentKind | null;
  label?: string | null;
  asPdf?: boolean | null;
}

@Injectable({ providedIn: 'root' })
export class SharedFilesApi {
  private readonly http = inject(HttpClient);

  summary(): Promise<SharedSummary> {
    return firstValueFrom(this.http.get<SharedSummary>(api('/api/shared-files/summary')));
  }

  list(view: 'open' | 'recent'): Promise<SharedList> {
    return firstValueFrom(this.http.get<SharedList>(api('/api/shared-files'), { params: { view } }));
  }

  drop(requestId: string): Promise<SharedDrop> {
    return firstValueFrom(this.http.get<SharedDrop>(api(`/api/shared-files/drops/${encodeURIComponent(requestId)}`)));
  }

  item(id: number): Promise<SharedItem> {
    return firstValueFrom(this.http.get<SharedItem>(api(`/api/shared-files/${id}`)));
  }

  /** The invoice read when it was shared: exactly the JSON of POST /api/invoice-reading; 404 when there is none. */
  reading(id: number): Promise<InvoiceReading> {
    return firstValueFrom(this.http.get<InvoiceReading>(api(`/api/shared-files/${id}/reading`)));
  }

  /**
   * The server's own text of the item's file (XLSX, DOCX, CSV, TXT, a PDF with a text layer), at most 15,000 characters,
   * for Offerte uit tekst when it cannot take the file itself. 404 with the server's sentence when there is none.
   */
  text(id: number): Promise<{ name: string; text: string }> {
    return firstValueFrom(this.http.get<{ name: string; text: string }>(api(`/api/shared-files/${id}/text`)));
  }

  /** The pictures as one A4 PDF asset, made once. */
  pdf(id: number): Promise<{ assetId: number; pages: number }> {
    return firstValueFrom(this.http.post<{ assetId: number; pages: number }>(api(`/api/shared-files/${id}/pdf`), {}));
  }

  accept(id: number, choice: number, documentKind: DocumentKind | null = null): Promise<SharedItem> {
    return firstValueFrom(this.http.post<SharedItem>(api(`/api/shared-files/${id}/accept`), documentKind ? { choice, documentKind } : { choice }));
  }

  file(id: number, body: SharedFileRequest): Promise<SharedItem> {
    return firstValueFrom(this.http.post<SharedItem>(api(`/api/shared-files/${id}/file`), body));
  }

  done(id: number, how: 'BOOKED' | 'QUOTED', type: 'COMPANY_COST' | 'PURCHASE_ORDER' | 'SALES_ORDER', recordId: number): Promise<SharedItem> {
    return firstValueFrom(this.http.post<SharedItem>(api(`/api/shared-files/${id}/done`), { how, type, id: recordId }));
  }

  undo(id: number): Promise<SharedItem> { return this.act(id, 'undo'); }
  setAside(id: number): Promise<SharedItem> { return this.act(id, 'set-aside'); }
  reopen(id: number): Promise<SharedItem> { return this.act(id, 'reopen'); }
  readAgain(id: number): Promise<SharedItem> { return this.act(id, 'read-again'); }

  split(id: number): Promise<{ items: SharedItem[] }> {
    return firstValueFrom(this.http.post<{ items: SharedItem[] }>(api(`/api/shared-files/${id}/split`), {}));
  }

  /** One share: one document, or 2 to 10 pictures. The same requestId on every retry of it. */
  upload(files: readonly File[], requestId: string, source: SharedSource = 'WEB'): Promise<SharedDrop> {
    const form = new FormData();
    form.append('requestId', requestId);
    form.append('source', source);
    form.append('sharedAt', new Date().toISOString());
    for (const file of files) form.append('file', file, file.name);
    return firstValueFrom(this.http.post<SharedDrop>(api('/api/shared-files'), form));
  }

  private act(id: number, path: string): Promise<SharedItem> {
    return firstValueFrom(this.http.post<SharedItem>(api(`/api/shared-files/${id}/${path}`), {}));
  }
}
