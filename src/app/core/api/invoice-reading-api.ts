import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { VatRegime } from './models';

/*
 * Reading an invoice with Claude (2026-12-10): one dropped or picked PDF or
 * photo goes to the server, which asks Claude for the printed facts and sends
 * them back. Nothing is stored on the server and nothing is linked or booked:
 * the screen matches the reading against its own data (invoice-match.ts) and
 * opens the usual popup prefilled, for the user to check and save. The shapes
 * are exactly the server's JSON (be.enrosed.finance.reading).
 */

/** CONTAINER: goods, freight, inspection, customs or forwarding of an import container; SALES: an invoice Enrosed issued; OTHER: no invoice. */
export type InvoiceReadingKind = 'COST' | 'CONTAINER' | 'CREDIT_NOTE' | 'RECEIPT' | 'SALES' | 'OTHER';
export type InvoiceReadingConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface InvoiceReadingSupplier {
  name: string | null;
  vatNumber: string | null;
  iban: string | null;
  /** ISO-2 of the supplier. */
  country: string | null;
  email: string | null;
}

/** What Claude read on one document; every field may be null, numbers have at most 2 decimals. */
export interface InvoiceReading {
  model: string;
  kind: InvoiceReadingKind;
  supplier: InvoiceReadingSupplier | null;
  invoiceNumber: string | null;
  /** yyyy-MM-dd */
  invoiceDate: string | null;
  dueDate: string | null;
  /** ISO 4217, upper case. */
  currency: string | null;
  totalIncl: number | null;
  totalExcl: number | null;
  vatAmount: number | null;
  /** Null when the invoice mixes rates. */
  vatPct: number | null;
  vatRegime: VatRegime | null;
  vatRegimeReason: string | null;
  /** The structured Belgian reference (+++123/4567/89012+++) or another payment reference. */
  paymentReference: string | null;
  /** Every PO, container, B/L, order or project number printed on it. */
  references: string[] | null;
  description: string | null;
  category: string | null;
  paid: boolean | null;
  confidence: InvoiceReadingConfidence | null;
  notes: string | null;
}

@Injectable({ providedIn: 'root' })
export class InvoiceReadingApi {
  private readonly http = inject(HttpClient);

  /** Whether the server can read invoices (key set and switched on); an older server answers 404. */
  status(): Promise<{ available: boolean }> {
    return firstValueFrom(this.http.get<{ available: boolean }>(api('/api/invoice-reading/status')));
  }

  /** Reads one PDF or photo (≤ 20 MB). 400: not readable, 409: not read, 429: too many for now; the message is Dutch. */
  read(file: File): Promise<InvoiceReading> {
    const body = new FormData();
    body.append('file', file, file.name);
    return firstValueFrom(this.http.post<InvoiceReading>(api('/api/invoice-reading'), body));
  }
}
