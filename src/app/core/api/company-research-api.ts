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
export interface SourceFields {
  scope: 'NUMBER' | 'COMPANY' | 'WEBSITE' | 'SHOP' | 'SOCIAL'; url: string;
  activity: string | null; classification: string | null; registered: string | null;
  legalForm: string | null; office: string | null; note: string | null;
}
export interface CustomerSource extends SourceFields {
  source: string; checkedAt: string; id: number;
  officeProposal?: CompanySuggestion | null;
}
export interface OnlineChannel { label: string; source: string; url: string; }
export interface CompanyDetail { label: string; fact: Fact; }
export interface CompanyDossier {
  findings: CompanyDetail[]; role: string | null; testOffer: string | null; followUp: string | null;
  localQuestion: string | null; translation: string | null; language: string;
  references: OnlineChannel[]; sourcesRead: number; partial: boolean; directory?: OnlineChannel | null;
}
export interface CompanyProfile {
  dossier?: CompanyDossier | null;
  positioning: Fact | null; audience: Fact | null; online: Fact | null; links: OnlineChannel[];
  context: string | null; consideration: string | null; nextStep: string | null; searched: boolean;
  classification: Fact | null; registration: Fact | null; legalForm: Fact | null;
}
export interface NumberProfile {
  number: string; activity: Fact | null; classification: Fact | null; registration: Fact | null; legalForm: Fact | null;
  founded: Fact | null; turnover: CompanyReport['turnover']; office: Fact | null; reference: Fact | null;
  employees: Fact | null; context: string | null; question: string | null; sources: Fact[];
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
    details?: { facts?: CompanyDetail[]; sites: number | null; peppolInvoices: boolean; publications: {date: string; subject: string; url: string}[] } | null;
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
  reviewAddress?: CompanySuggestion | null;
  accounts?: {
    year: number; turnover: string | null; netResult: string | null; equity: string | null; source: string; url: string;
    balance?: { periodEnd: string; fixedAssets: string | null; currentAssets: string | null;
      creditorsWithinYear: string | null; netCurrentAssets: string | null; averageEmployees: string | null } | null;
    staffFte?: string | null; cash?: string | null; debt?: string | null; netMargin?: string | null; equityRatio?: string | null;
    grossMargin?: string | null; operatingProfit?: string | null; assets?: string | null; turnoverChange?: string | null;
  }[];
  analysis?: {
    products: Fact | null; channels: Fact | null; reach: Fact | null; nameActivity: Fact | null;
    modelActivity: string | null; opportunity: string | null; question: string | null;
    byName: boolean; accountsSearched: boolean;
    profile?: CompanyProfile | null; holder?: NumberProfile | null;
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
export interface VatPreview { vat: CompanyReport['vat']; suggestion: CompanySuggestion | null; reviewAddress?: CompanySuggestion | null; }

/** Only explicit staff actions can start research from a draft. Lookup and polling send business identifiers alone. */
@Injectable({ providedIn: 'root' })
export class CompanyResearchApi {
  private readonly http = inject(HttpClient);

  readonly customerUpdated = new Subject<{id: number; from: object}>();

  preview(company: string, countryCode: string, vatNumber: string) {
    return this.http.post<VatPreview>(api('/api/company-research/vat-preview'),
      { company, countryCode, vatNumber }, { timeout: 35000 });
  }

  draft(company: string, countryCode: string, vatNumber: string, mode: 'open' | 'poll' | 'refresh') {
    const query = mode === 'poll' ? '?poll=true' : mode === 'refresh' ? '?refresh=true' : '';
    return this.http.post<ResearchView>(api('/api/company-research/draft' + query),
      { company, countryCode, vatNumber }, { timeout: 18000 });
  }

  sources(id: number) {
    return this.http.get<CustomerSource[]>(api('/api/company-research/CUSTOMER/' + id + '/sources'), { timeout: 15000 });
  }

  addSource(id: number, company: string, number: string | null, fields: SourceFields) {
    return this.http.post<CustomerSource[]>(api('/api/company-research/CUSTOMER/' + id + '/sources'),
      { ...fields, company, number }, { timeout: 15000 });
  }

  removeSource(id: number, sourceId: number) {
    return this.http.delete<CustomerSource[]>(api('/api/company-research/CUSTOMER/' + id + '/sources/' + sourceId), { timeout: 15000 });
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
