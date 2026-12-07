import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

/*
 * Contacts: the people and companies Enrosed deals with that are no customer, supplier or prospect (the accountant,
 * a carrier, a bank, a customs agent). Emre, 2026-12-07: "Email boekhouder enzo moet ik ook kunnen toevoegen en ook
 * op mijn erp systeem die emails". An ERP list of its own (/api/contacts, table business_contact); the mail app
 * reads it as a fourth kind of relation, CONTACT, so mail from these addresses is one chat under the contact's name.
 * This file is the contract with be.enrosed.contact; keep both in step.
 */

export interface Contact {
  id: number;
  /** The company, or the person when there is no company. */
  name: string;
  /** The person to address there. */
  person: string | null;
  /** What they are to us in a word or two: Boekhouder, Transport, Douane, Bank ... (free text). */
  role: string | null;
  /** One or more addresses, separated by a comma, semicolon or space. */
  email: string | null;
  phone: string | null;
  /** Two letters, lower case; null when not known. */
  language: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ContactInput = Pick<Contact, 'name'> & Partial<Pick<Contact, 'person' | 'role' | 'email' | 'phone' | 'language' | 'notes'>>;

/** The roles the form offers first; any other word can be typed. */
export const CONTACT_ROLES: readonly string[] = ['Boekhouder', 'Transport', 'Douane', 'Bank', 'Verzekering', 'Dienstverlener', 'Overig'];

@Injectable({ providedIn: 'root' })
export class ContactsApi {
  private readonly http = inject(HttpClient);

  /** Every contact by name; `q` narrows on name, person, role and address. */
  list(q = ''): Promise<Contact[]> {
    let params = new HttpParams();
    if (q.trim()) params = params.set('q', q.trim());
    return firstValueFrom(this.http.get<Contact[]>(api('/api/contacts'), { params }));
  }

  get(id: number): Promise<Contact> {
    return firstValueFrom(this.http.get<Contact>(api(`/api/contacts/${id}`)));
  }

  create(input: ContactInput): Promise<Contact> {
    return firstValueFrom(this.http.post<Contact>(api('/api/contacts'), input));
  }

  update(id: number, input: ContactInput): Promise<Contact> {
    return firstValueFrom(this.http.put<Contact>(api(`/api/contacts/${id}`), input));
  }

  remove(id: number): Promise<void> {
    return firstValueFrom(this.http.delete<void>(api(`/api/contacts/${id}`)));
  }
}
