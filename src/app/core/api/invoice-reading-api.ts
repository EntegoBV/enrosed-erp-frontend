import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { CostKind, ExpenseType, VatRegime } from './models';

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
/** What the invoice is for (2026-12-17): an ordinary cost, goods, freight or customs, an inspection, an investment. */
export type InvoicePurpose = 'COST' | 'GOODS' | 'FREIGHT' | 'INSPECTION' | 'INVESTMENT';
export type InvoicePaymentMethod = 'CARD' | 'TRANSFER' | 'DIRECT_DEBIT' | 'ONLINE' | 'CASH';

export interface InvoiceReadingSupplier {
  name: string | null;
  vatNumber: string | null;
  iban: string | null;
  /** ISO-2 of the supplier. */
  country: string | null;
  email: string | null;
  /** The name in his own lists (Aan wie, Leveranciers) that clearly is this party. Absent on an older server, as everything below. */
  knownAs?: string | null;
  /** KBO, KvK, Handelsregister ... */
  companyNumber?: string | null;
  bic?: string | null;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  phone?: string | null;
  website?: string | null;
}

/** One rate of the VAT summary. */
export interface InvoiceVatLine { rate: number; base: number; vat: number }
/** One printed line; a figure that is not printed is null. */
export interface InvoiceLine { description: string; quantity: number | null; unit: string | null; unitPrice: number | null; total: number | null; vatRate: number | null }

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

  /* Read since 2026-12-17; absent on an older server. */
  purpose?: InvoicePurpose | null;
  costKind?: CostKind | null;
  expenseType?: ExpenseType | null;
  /** The payment term as printed ("30 dagen einde maand"); dueDateComputed: the server worked the due date out from it. */
  paymentTerm?: string | null;
  dueDateComputed?: boolean;
  deliveryDate?: string | null;
  periodFrom?: string | null;
  periodTo?: string | null;
  customerNumber?: string | null;
  orderNumber?: string | null;
  /** A credit note: the invoice it credits. */
  creditedInvoice?: string | null;
  vatLines?: InvoiceVatLine[];
  lines?: InvoiceLine[];
  /** Already paid in advance, and what is left to pay. */
  prepaid?: number | null;
  amountDue?: number | null;
  /** Printed beside another currency: the euro total and the rate. */
  totalEur?: number | null;
  exchangeRate?: number | null;
  paymentMethod?: InvoicePaymentMethod | null;
  paidOn?: string | null;
  /** Field names the model was not sure of, or a server check disputes ('totalIncl', 'iban', 'dueDate' ...). */
  doubtful?: string[];
  /** Server checks that failed, as short Dutch sentences. */
  checks?: string[];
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
