import { HttpClient } from '@angular/common/http';
import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../../../core/api/auth';
import { api } from '../../../core/api/api.config';
import type { ChatKey, ChatRow } from '../../../core/api/chat-api';
import { Ui } from '../../../shared/ui';
import { categoryKeys, CATEGORIES, type Category, type CategorizedRow } from '../list/mail-priority';
import type { MailMenuItem } from '../ui/mail-overlay';

type Preference = Exclude<Category, 'important'>;
type Response = { categories: Record<string, Preference> };
const path = api('/api/inbox/categories');
const choices = categoryKeys.filter((key): key is Preference => key !== 'important');

/** Per-account choices. The sender's label is independent of payment and ERP suggestions. */
@Injectable()
export class ChatCategories {
  private readonly auth = inject(Auth);
  private readonly http = inject(HttpClient);
  private readonly ui = inject(Ui);
  private readonly labels = signal<ReadonlyMap<string, Preference>>(new Map());
  readonly saving = signal(false);
  private version = 0;

  constructor() {
    effect(() => {
      const account = this.auth.workspaceSession();
      ++this.version;
      this.saving.set(false);
      this.labels.set(new Map());
      if (account) untracked(() => this.reload());
    });
  }

  private accept(res: Response): boolean {
    if (!res?.categories) return false;
    this.labels.set(new Map(Object.entries(res.categories).filter(([,label]) => choices.includes(label))));
    return true;
  }

  async reload(): Promise<void> {
    if (this.saving()) return;
    const token = ++this.version;
    try {
      const data = await firstValueFrom(this.http.get<Response>(path));
      if (token === this.version) this.accept(data);
    } catch { /* Continue with the previous choices or automatic sorting. */ }
  }

  decorate(row: ChatRow): CategorizedRow {
    const manual = this.labels().get(row.key);
    return manual ? {...row, manual} : row;
  }

  menu(keys: ChatKey[]): MailMenuItem {
    const selected = new Set(keys.map(key => this.labels().get(key) ?? 'auto'));
    const checked = (choice:Preference|'auto') => selected.size === 1 && selected.has(choice);
    return {
      id:'category',label:'Categorie instellen',iconName:'filter',disabled:this.saving(),
      children:[{id:'category:auto',label:'Automatisch indelen',checked:checked('auto')},
        ...choices.map(choice => ({id:'category:' + choice,label:CATEGORIES[choice],checked:checked(choice)}))],
    };
  }

  async assign(keys: ChatKey[], id: string): Promise<boolean> {
    const value = id.slice('category:'.length);
    const category = value === 'auto' ? value : choices.find(key => key === value);
    if (!id.startsWith('category:') || !keys.length || keys.length > 200 || !category || this.saving()) return false;
    const token = ++this.version;
    this.saving.set(true);
    try {
      const res = await firstValueFrom(this.http.post<Response>(path,{keys,category}));
      if (token !== this.version) return false;
      if (!this.accept(res) || keys.some(key => (this.labels().get(key) ?? 'auto') !== category)) throw new Error();
      this.ui.toast(category === 'auto' ? 'Automatische indeling hersteld' : 'Ingedeeld bij ' + CATEGORIES[category]);
      return true;
    } catch {
      if (token === this.version) this.ui.toast('Categorie instellen is niet gelukt. Probeer opnieuw.','err');
      return false;
    } finally { if (token === this.version) this.saving.set(false); }
  }
}
