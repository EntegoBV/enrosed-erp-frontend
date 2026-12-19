import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { chatKeyOfParty, chatLink } from '../../core/api/chat-api';
import { InboxApi, type InboxThreadRow } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { Icon } from '../../shared/icon';
import { Skeleton } from '../../shared/skeleton';
import { TO_ANSWER, waitsOnUs } from '../inbox/crm-model';
import { rowTime, todayIso } from '../inbox/inbox-model';

const SHOWN = 4;

/**
 * "Gesprekken" on a customer: the newest mail conversations with this customer, the ones that wait on us marked, and
 * the way into the customer's chat in the mail app, where every conversation with them stands in one view and the
 * writing bar is ready ("Mail", "Alle gesprekken"). A row opens that chat at its conversation. The mail app finds a
 * customer's mail by address (the customer's own, its website logins, and addresses someone tied to it there), so
 * this block needs nothing typed. It stays away entirely while no mailbox is connected and on a backend without
 * the Inbox.
 */
@Component({
  selector: 'app-customer-conversations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, Skeleton],
  host: { '[hidden]': 'absent()' },
  template: `
    @let chat = chatOf();
    <div class="cc-head">
      <b>Gesprekken</b>
      @if (customerEmail() || rows().length) {
        <a class="cc-mail" [routerLink]="chat.path" [queryParams]="chat.query"><app-icon name="pencil" [size]="14" />Mail</a>
      }
    </div>
    @if (loading() && !rows().length) {
      <app-skeleton kind="lines" [rows]="2" />
    } @else if (error(); as message) {
      <div class="alert alert--danger cc-error" role="alert"><span>{{ message }}</span><button class="btn btn--sm" type="button" (click)="reload()">Opnieuw proberen</button></div>
    } @else if (!rows().length) {
      <p class="cc-empty">Geen gesprekken in de gekoppelde mailbox.</p>
    } @else {
      @for (row of rows(); track row.id) {
        <a class="cc-row" [class.is-unread]="row.unread" [routerLink]="['/mail', row.id]">
          <span class="cc-row__subject">{{ row.subject }}</span>
          <span class="cc-row__time">{{ time(row.lastMessageAt) }}</span>
          @if (waits(row)) { <span class="wk-pill tone-amber cc-row__pill">{{ toAnswer }}</span> }
        </a>
      }
      @if (more()) { <a class="wk-link cc-all" [routerLink]="chat.path" [queryParams]="chat.query">Alle gesprekken ›</a> }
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
      /* A phone's row has no room for the subject, the time and the mark: what waits on us says more than when. */
      .cc-row:has(.cc-row__pill) .cc-row__time { display: none; }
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

  /** One word on a conversation that waits on us; the others carry none. */
  readonly toAnswer = TO_ANSWER;
  /** The customer's chat in the mail app: every conversation with them. */
  readonly chatOf = computed(() => chatLink(chatKeyOfParty('CUSTOMER', this.customerId())));

  constructor() {
    effect(() => {
      this.customerId();
      untracked(() => void this.reload());
    });
  }

  time(at: string): string {
    return rowTime(at, this.now());
  }

  /** The conversation waits on us: open, or its reminder day has come (the mail app's "Te beantwoorden"). */
  waits(row: InboxThreadRow): boolean {
    return waitsOnUs(row, todayIso(this.now()));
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
