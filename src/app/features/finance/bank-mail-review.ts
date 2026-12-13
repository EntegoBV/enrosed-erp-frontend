import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { ChatApi } from '../../core/api/chat-api';
import { InboxApi } from '../../core/api/inbox-api';
import { Icon } from '../../shared/icon';
import { HiddenSenders } from '../inbox/data/hidden-senders';
import { MailSearchApi } from '../inbox/data/search-api';
import { bankMailPlan, rankBankMail, searchBankMail, type BankMailInput, type BankMailItem } from './bank-mail-match';
import { dayMonthYear } from './finance-format';

/** Instantiated only when someone explicitly asks to look for messages for this transaction. */
@Component({
  selector: 'app-bank-mail-review',
  imports: [Icon, RouterLink],
  providers: [HiddenSenders],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (allowed()) {
      @if (context().label) {
        <p class="fin-hint"><b>{{ context().kind }}</b> · {{ context().label }}</p>
      }
      @if (busy()) {
        <p role="status">Inkomende mail doorzoeken…</p>
      } @else if (error()) {
        <p role="status">{{ error() }} <button class="wk-link" type="button" (click)="find()">Opnieuw</button></p>
      } @else {
        <p class="fin-hint">{{ day(plan().after) }} – {{ day(plan().before) }} · {{ partial() ? 'Deels doorzocht' : 'Gesynchroniseerde mail' }}</p>
        <div aria-live="polite">
          @for (mail of matches(); track mail.id) {
            <article class="bank-mail-result">
              <small>{{ mail.party }} · {{ day(mail.day) }}</small>
              <a routerLink="/mail" [queryParams]="{ chat: mail.chatKey, m: mail.id }" target="_blank" rel="noopener"
                 [attr.aria-label]="'Open mail ' + (mail.subject || 'zonder onderwerp') + ' in een nieuw tabblad'">
                <b>{{ mail.subject || 'Geen onderwerp' }}</b><app-icon name="mail" [size]="16" />
              </a>
              @if (mail.files.length) { <small>{{ mail.files.slice(0, 2).join(' · ') }}</small> }
              <div class="reasons">
                @for (why of mail.reasons; track why) { <span class="wk-pill wk-pill--outline">{{ why }}</span> }
              </div>
              @if (mail.conflict) { <p class="fin-hint fin-hint--warn">Het eurobedrag in de mail wijkt af.</p> }
              @if (mail.summary) { <p><b>AI-samenvatting</b> · {{ mail.summary }}</p> }
              @else if (mail.text) { <p class="excerpt">{{ mail.text.slice(0, 180) }}</p> }
            </article>
          } @empty {
            <p role="status">Geen inkomende mail gevonden met een passende referentie of met dezelfde naam en hetzelfde bedrag.</p>
          }
        </div>
        <p class="fin-hint">Controleer de originele mail en de factuur. Er is niets gekoppeld of geboekt.</p>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: 8px; min-width: 0; font-size: 13px; overflow-wrap: anywhere; }
    p { margin: 0; line-height: 1.45; }
    article { display: grid; gap: 5px; padding-block: 10px; border-block-start: 1px solid var(--line); }
    article a { display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--accent); min-height:36px; }
    .reasons { display:flex; flex-wrap:wrap; gap:4px; }
    .reasons span { white-space: normal; max-width:100%; }
    .excerpt, small { color:var(--muted); font-size:12px; }
    .excerpt { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
    @media (pointer:coarse) { article a { min-height:44px; } }
  `,
})
export class BankMailReview {
  readonly context = input.required<BankMailInput & { label: string; kind: string }>();
  readonly plan = computed(() => bankMailPlan(this.context()));
  readonly day = dayMonthYear;
  private readonly auth = inject(Auth);
  private readonly owner = this.auth.user()?.username;
  private readonly destroy = inject(DestroyRef);
  private readonly search = inject(MailSearchApi);
  private readonly chats = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly hidden = inject(HiddenSenders);
  readonly allowed = computed(() => !!this.owner && this.auth.user()?.username === this.owner && this.auth.user()?.roles.includes('admin') === true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly partial = signal(false);
  private readonly items = signal<BankMailItem[]>([]);
  readonly matches = computed(() => rankBankMail(this.plan(), this.items().filter((mail) =>
    !this.hidden.addresses().has(mail.email?.trim().toLowerCase() ?? ''))));

  ngOnInit(): void { void this.find(); }

  async find(): Promise<void> {
    if (!this.allowed() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const current = () => !this.destroy.destroyed && this.allowed();
    try {
      const summary = await this.inbox.summary();
      if (!current()) return;
      const result = await searchBankMail(this.plan(), this.search, this.chats, summary.capabilities ?? [], current);
      if (!current() || !result) return;
      this.items.set(result.items);
      this.partial.set(result.partial);
    } catch {
      if (current()) this.error.set('Zoeken in ENROSED Mail lukt nu niet.');
    } finally { if (current()) this.busy.set(false); }
  }
}
