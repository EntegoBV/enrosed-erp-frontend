import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { api } from './api.config';

export type ResearchKind = 'LOGIN' | 'CONTACT' | 'SALE';
export type VatState = 'PENDING' | 'VALID' | 'INVALID' | 'UNAVAILABLE' | 'FORMAT' | 'UNSUPPORTED' | 'MISSING';
interface Fact { text: string; source: string; url: string; }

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
  } | null;
  aiState: 'FOUND' | 'NO_MATCH' | 'PENDING' | 'UNAVAILABLE' | 'OFF' | 'SKIPPED';
  activity: Fact | null;
  founded: Fact | null;
  turnover: { year: number; amount: string; source: string; url: string } | null;
  warnings: string[];
}

export interface ResearchView {
  state: 'RUNNING' | 'READY' | 'FAILED' | 'SKIPPED' | 'LIMITED' | 'OFF' | 'BUSY' | 'NONE';
  startedAt: string | null;
  refreshAt: string | null;
  report: CompanyReport | null;
}

/** All identity fields come from the original staff record. No free-form searches or client-side storage. */
@Injectable({ providedIn: 'root' })
export class CompanyResearchApi {
  private readonly http = inject(HttpClient);

  check(kind: ResearchKind, id: number, mode: 'open' | 'poll' | 'refresh') {
    const url = api('/api/company-research/' + kind + '/' + id);
    return mode === 'poll'
      ? this.http.get<ResearchView>(url, { timeout: 15000 })
      : this.http.post<ResearchView>(url + (mode === 'refresh' ? '?refresh=true' : ''), null, { timeout: 15000 });
  }
}
