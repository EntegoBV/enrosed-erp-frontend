import { HttpClient } from '@angular/common/http';
import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../../../core/api/auth';
import { api } from '../../../core/api/api.config';
import type { ChatRow } from '../../../core/api/chat-api';

const path = api('/api/inbox/hidden-senders');
type Response = { emails:string[] };

/** A personal filter, separate from Gmail spam actions that affect a shared account. */
@Injectable()
export class HiddenSenders {
  private readonly auth = inject(Auth);
  private readonly http = inject(HttpClient);
  readonly addresses = signal<ReadonlySet<string>>(new Set());
  readonly busy = signal(false);
  private version = 0;

  constructor() {
    effect(() => {
      const user = this.auth.workspaceSession();
      this.addresses.set(new Set());
      ++this.version;
      if (user) untracked(() => this.reload());
    });
  }

  includes(row: ChatRow): boolean {
    return this.addresses().has(row.counterpartEmail?.trim().toLowerCase());
  }

  async reload(): Promise<void> {
    if (this.busy()) return;
    const version = ++this.version;
    try {
      const res = await firstValueFrom(this.http.get<Response>(path));
      if (version === this.version && Array.isArray(res.emails)) this.addresses.set(new Set(res.emails));
    } catch { /* Keep the last known list when temporarily offline. */ }
  }

  async change(email: string, hidden: boolean): Promise<boolean> {
    if (!email || this.busy()) return false;
    const version = ++this.version;
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.http.post<Response>(path, { email, hidden }));
      if (version !== this.version || !Array.isArray(res.emails)) return false;
      this.addresses.set(new Set(res.emails));
      return this.addresses().has(email) === hidden;
    } catch { return false; }
    finally { this.busy.set(false); }
  }
}
