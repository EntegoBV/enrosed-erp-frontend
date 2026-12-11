import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

/*
 * AI in the ERP (2026-12-11, be.enrosed.assistant, /api/erp-ai). Three things, each only on his act:
 * - question: a Dutch question about his figures turned into a structured query (only the question, today's date and
 *   name lists go out); the ERP computes the answer itself (features/analyses/erp-question.ts);
 * - explain: a few bullets on the aggregated figures of a screen or a customer (those aggregates go out);
 * - orderLines: a customer's order text or file read into lines matched to the catalogue (the server adds the
 *   catalogue); the quote is created by the ERP as a concept on his click.
 * Nothing here books, sends or saves. The shapes are exactly the server's JSON (work/invoice-ai/SPEC4-erp-ai.md).
 */

export type ErpMetric = 'REVENUE' | 'MARGIN' | 'MARGIN_PCT' | 'COSTS' | 'RESULT' | 'INVOICED' | 'RECEIVED' | 'OPEN_RECEIVABLES'
  | 'OVERDUE' | 'OPEN_QUOTES' | 'PIECES' | 'INVOICE_COUNT' | 'STOCK_VALUE' | 'BANK_BALANCE' | 'CASH_LOWEST';
export type ErpGroupBy = 'NONE' | 'MONTH' | 'CUSTOMER' | 'PRODUCT' | 'FAMILY' | 'CHANNEL' | 'COUNTRY' | 'COST_CATEGORY';
export type ErpChannel = 'DIRECT' | 'WEBSITE' | 'TICA' | 'PARTNER' | 'FAIR';
export type ErpCompare = 'NONE' | 'PREVIOUS_PERIOD' | 'PREVIOUS_YEAR';

export interface ErpQuestionRequest {
  question: string;
  /** yyyy-MM-dd. */
  today: string;
  /** Customer names (≤ 600). */
  customers: string[];
  /** "SKU · name" (≤ 400). */
  products: string[];
  /** Family names (≤ 100). */
  families: string[];
  /** Supplier names (≤ 100). */
  suppliers: string[];
  /** Cost category codes. */
  costCategories: string[];
}

/** understood=false: only `title` (why, in Dutch) and empty arrays; the rest null. */
export interface ErpQuestionAnswer {
  model: string;
  understood: boolean;
  title: string;
  metric: ErpMetric | null;
  groupBy: ErpGroupBy | null;
  /** yyyy-MM-dd or null (null = the metric's default period: this year). */
  from: string | null;
  to: string | null;
  /** Only names from the lists sent. */
  customers: string[];
  /** SKUs. */
  products: string[];
  families: string[];
  channels: ErpChannel[];
  /** ISO-2. */
  countries: string[];
  costCategories: string[];
  compare: ErpCompare | null;
  sort: 'DESC' | 'ASC' | null;
  /** 1–50. */
  limit: number | null;
}

export type ErpExplainScreen = 'OVERVIEW' | 'SALES' | 'RESULT' | 'CASH' | 'CUSTOMER';

export interface ErpExplainRequest {
  screen: ErpExplainScreen;
  /** ≤ 120. */
  title: string;
  period: { from: string; to: string } | null;
  /** Numbers, strings and arrays the screen computed; ≤ 30 KB as JSON (413 above). */
  facts: Record<string, unknown>;
}

export interface ErpExplainAnswer {
  model: string;
  /** 1–5. */
  bullets: { tone: 'GOOD' | 'WARN' | 'INFO'; text: string }[];
  suggestion: string | null;
}

export type ErpLineUnit = 'PIECE' | 'CARTON' | 'DISPLAY' | 'PACKAGE' | 'UNKNOWN';

export interface ErpOrderLine {
  /** As written, ≤ 160. */
  text: string;
  /** One of the catalogue the server sent, else null. */
  productId: number | null;
  sku: string | null;
  quantity: number | null;
  unit: ErpLineUnit;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  note: string | null;
}

export interface ErpOrderLines {
  model: string;
  customerName: string | null;
  language: string | null;
  /** ≤ 80. */
  lines: ErpOrderLine[];
  notes: string | null;
}

@Injectable({ providedIn: 'root' })
export class ErpAiApi {
  private readonly http = inject(HttpClient);

  /** Whether the server can ask Claude (key set, switched on); an older server answers 404. */
  status(): Promise<{ available: boolean }> {
    return firstValueFrom(this.http.get<{ available: boolean }>(api('/api/erp-ai/status')));
  }

  question(body: ErpQuestionRequest): Promise<ErpQuestionAnswer> {
    return firstValueFrom(this.http.post<ErpQuestionAnswer>(api('/api/erp-ai/question'), body));
  }

  explain(body: ErpExplainRequest): Promise<ErpExplainAnswer> {
    return firstValueFrom(this.http.post<ErpExplainAnswer>(api('/api/erp-ai/explain'), body));
  }

  /** Text (≤ 20 000 chars) and/or one file (PDF/JPEG/PNG/WEBP/GIF ≤ 20 MB); at least one. */
  orderLines(input: { text?: string | null; file?: File | null }): Promise<ErpOrderLines> {
    const body = new FormData();
    if (input.text?.trim()) body.append('text', input.text.trim());
    if (input.file) body.append('file', input.file, input.file.name);
    return firstValueFrom(this.http.post<ErpOrderLines>(api('/api/erp-ai/order-lines'), body));
  }
}
