import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { InboxApi, type InboxState, type InboxThreadRow } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { Icon } from '../../shared/icon';
import { Skeleton } from '../../shared/skeleton';
import { STATE_LABEL, STATE_TONE, rowTime } from '../inbox/inbox-model';

const SHOWN = 4;

/**
 * "Gesprekken" on a customer: the newest mail conversations with this customer, each with its state, a way into the
 * mail app narrowed to them, and "Mail" to write a new one. The mail app finds a customer's mail by address (the
 * customer's own, its website logins, and addresses someone tied to it there), so this block needs nothing typed.
 * It stays away entirely while no mailbox is connected and on a backend without the Inbox.
 */
@Component({
  selector: 'app-customer-conversations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Skeleton],
  host: { '[hidden]': 'absent()' },
  template: `
    <div class="cc-head">
      <b>Gesprekken</b>
      @if (openCount(); as n) { <span class="wk-pill tone-amber">{{ n }} open</span> }
      @if (customerEmail()) {
        <a class="cc-mail" routerLink="/mail" [queryParams]="{ klant: customerId(), nieuw: 1, aan: customerEmail() }"><app-icon name="pencil" [size]="14" />Mail</a>
      }
    </div>
    @if (loading() && !rows().length) {
      <app-skeleton kind="lines" [rows]="2" />
    } @else if (error(); as message) {
      <div class="alert alert--danger cc-error" role="alert"><span>{{ message }}</span><button class="btn btn--sm" type="button" (click)="reload()">Opnieuw proberen</button></div>
    } @else if (!rows().length) {
      <p class="cc-empty">Nog geen mail met deze klant.</p>
    } @else {
      @for (row of rows(); track row.id) {
        <a class="cc-row" [class.is-unread]="row.unread" [routerLink]="['/mail', row.id]" [queryParams]="{ klant: customerId() }">
          <span class="cc-row__subject">{{ row.subject }}</span>
          <span class="cc-row__time">{{ time(row.lastMessageAt) }}</span>
          <span [class]="'wk-pill cc-row__pill ' + tone(row.state)">{{ label(row.state) }}</span>
        </a>
      }
      @if (more()) { <a class="wk-link cc-all" routerLink="/mail" [queryParams]="{ klant: customerId() }">Alle gesprekken ›</a> }
    }
  `,
  styles: `
    :host { display: grid; gap: 10px; min-width: 0; }
    :host([hidden]) { display: none !important; }
    .cc-head { display: flex; align-items: center; gap: 8px; min-height: 26px; font-size: 13px; }
    .cc-mail { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; height: 28px; padding: 0 11px; border: 1px solid var(--rose-line); border-radius: 999px;
      background: var(--surface); color: var(--rose-dark); font-size: 12.5px; font-weight: 650; text-decoration: none; }
    .cc-row { display: flex; align-items: baseline; gap: 10px; min-width: 0; padding-top: 10px; border-top: 1px solid var(--rose-line); color: var(--ink); text-decoration: none; }
    .cc-row__subject { flex: 1; min-width: 0; overflow: hidden; font-size: 13.5px; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
    .cc-row.is-unread .cc-row__subject { font-weight: 750; }
    .cc-row__time { flex: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cc-row__pill { flex: none; align-self: center; }
    .cc-empty { margin: 0; color: var(--muted); font-size: 13px; }
    .cc-error { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 0; }
    .cc-all { justify-self: start; }
    @media (hover: hover) { .cc-row:hover .cc-row__subject { color: var(--rose-dark); } .cc-mail:hover { border-color: var(--rose); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .cc-mail { height: 36px; padding: 0 14px; font-size: 14px; }
      .cc-row { min-height: 44px; align-items: center; padding-top: 8px; }
      .cc-row__subject { font-size: 15px; }
    }
  `,
})
export class CustomerConversations {
  private readonly api = inject(InboxApi);

  readonly customerId = input.required<number>();
  readonly customerEmail = input<string | null>(null);

  readonly rows = signal<InboxThreadRow[]>([]);
  readonly more = signal(false);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** No mailbox connected, or a backend without the Inbox: the block is not shown at all. */
  readonly absent = signal(true);
  private readonly now = signal(Date.now());
  private version = 0;

  readonly openCount = computed(() => this.rows().filter((row) => row.state === 'OPEN').length);

  constructor() {
    effect(() => {
      this.customerId();
      untracked(() => void this.reload());
    });
  }

  label(state: InboxState): string {
    return STATE_LABEL[state];
  }

  tone(state: InboxState): string {
    return STATE_TONE[state];
  }

  time(at: string): string {
    return rowTime(at, this.now());
  }

  async reload(): Promise<void> {
    const version = ++this.version;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [summary, page] = await Promise.all([
        this.api.summary(),
        this.api.threads({ partyType: 'CUSTOMER', partyId: this.customerId(), state: 'ALL', owner: 'ALL', limit: SHOWN + 1 }),
      ]);
      if (version !== this.version) return;
      this.now.set(Date.now());
      this.absent.set(summary.mailboxes === 0);
      this.rows.set(page.items.slice(0, SHOWN));
      this.more.set(page.items.length > SHOWN || page.nextCursor !== null);
    } catch (failure: unknown) {
      if (version !== this.version) return;
      /* An older backend has no Inbox: nothing to show, nothing to report. */
      if ((failure as { status?: number } | null)?.status === 404) this.absent.set(true);
      else {
        this.absent.set(false);
        this.error.set(messageOf(failure, 'De gesprekken konden niet worden geladen.'));
      }
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }
}
