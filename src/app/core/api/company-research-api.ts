import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { api } from './api.config';

export type ResearchKind = 'LOGIN' | 'CONTACT' | 'SALE' | 'CUSTOMER';
export type VatState = 'PENDING' | 'VALID' | 'INVALID' | 'UNAVAILABLE' | 'FORMAT' | 'UNSUPPORTED' | 'MISSING';
export interface Fact { text: string; source: string; url: string; }

export interface CompanySuggestion {
  company: string | null; vatNumber: string | null; countryCode: string | null;
  address: string | null; postalCode: string | null; city: string | null;
  source: string; url: string; checkedAt: string | null; alternative: boolean; foundBy: Fact | null;
}
export interface CompanyReport {
  company: string;
  vat: {
    status: VatState; number: string | null; name: string | null; address: string | null;
    nameMatch: 'MATCH' | 'DIFFERENT' | 'UNKNOWN'; countryMismatch: boolean; fromMessage: boolean;
    checkedAt: string | null;
  };
  registry: {
    state: 'FOUND' | 'UNAVAILABLE'; source: string; url: string | null; name: string | null;
    situation: 'ACTIVE' | 'INACTIVE' | null; activity: string | null; startDate: string | null;
    details?: { sites: number | null; peppolInvoices: boolean; publications: {date: string; subject: string; url: string}[] } | null;
    registration?: string | null; legalForm?: string | null; address?: string | null; otherActivities?: string[];
  } | null;
  aiState: 'FOUND' | 'NO_MATCH' | 'PENDING' | 'UNAVAILABLE' | 'OFF' | 'SKIPPED';
  activity: Fact | null;
  founded: Fact | null;
  turnover: { year: number; amount: string; source: string; url: string } | null;
  warnings: string[];
  identityConflict?: boolean;
  market?: Fact | null;
  suggestion?: CompanySuggestion | null;
  accounts?: {
    year: number; turnover: string | null; netResult: string | null; equity: string | null; source: string; url: string;
    staffFte?: string | null; cash?: string | null; debt?: string | null; netMargin?: string | null; equityRatio?: string | null;
    grossMargin?: string | null; operatingProfit?: string | null; assets?: string | null; turnoverChange?: string | null;
  }[];
  analysis?: {
    products: Fact | null; channels: Fact | null; reach: Fact | null; nameActivity: Fact | null;
    modelActivity: string | null; opportunity: string | null; question: string | null;
    byName: boolean; accountsSearched: boolean;
  } | null;
  retained?: {field: string; checkedAt: string}[];
}

export interface ResearchView {
  state: 'RUNNING' | 'READY' | 'FAILED' | 'SKIPPED' | 'LIMITED' | 'OFF' | 'BUSY' | 'NONE';
  startedAt: string | null;
  refreshAt: string | null;
  report: CompanyReport | null;
  basis?: { company: string; country: string; number: string | null; issue: VatState | null;
    countryMismatch: boolean; canSearchName: boolean } | null;
}

export interface ResearchStatus { customerId: number; checkedAt: string | null; running: boolean; }
export interface VatPreview { vat: CompanyReport['vat']; suggestion: CompanySuggestion | null; }

/** Paid research always uses a stored record. A draft can check its number without a paid web search. */
@Injectable({ providedIn: 'root' })
export class CompanyResearchApi {
  private readonly http = inject(HttpClient);

  readonly customerUpdated = new Subject<{id: number; from: object}>();

  preview(company: string, countryCode: string, vatNumber: string) {
    return this.http.post<VatPreview>(api('/api/company-research/vat-preview'),
      { company, countryCode, vatNumber }, { timeout: 35000 });
  }

  statuses() {
    return this.http.get<ResearchStatus[]>(api('/api/company-research/customers'), { timeout: 15000 });
  }

  previous(id: number) {
    return this.http.get<ResearchView[]>(api('/api/company-research/CUSTOMER/' + id + '/previous'), { timeout: 15000 });
  }

  check(kind: ResearchKind, id: number, mode: 'open' | 'poll' | 'refresh') {
    const url = api('/api/company-research/' + kind + '/' + id);
    return mode === 'poll'
      ? this.http.get<ResearchView>(url, { timeout: 15000 })
      : this.http.post<ResearchView>(url + (mode === 'refresh' ? '?refresh=true' : ''), null, { timeout: 15000 });
  }
}
