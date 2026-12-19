import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/api/auth';
import { ChatApi, chatKeyOfParty, type ChatMessage, type DocumentMailPage } from '../core/api/chat-api';
import { messageOf } from '../core/api/errors';
import { InboxApi } from '../core/api/inbox-api';
import type { QuoteEvent, SalesOrderView } from '../core/api/models';
import { SalesApi } from '../core/api/sales-api';
import { customerRecords, salesRecords, type MailRecord } from './dossier-mail-history';
import { displayMoment } from './display-date';
import { Icon } from './icon';
import { DateTimeNlPipe } from './pipes';

type MailPage = DocumentMailPage & { records?: MailRecord[]; history?: QuoteEvent[]; partial?: boolean };

/** A chat page runs oldest first. Only messages count, never pending sends or manually changed ERP statuses. */
function customerMail(message: ChatMessage): DocumentMailPage['items'][number] {
  const who = message.direction === 'OUT' ? message.to : [message.from];
  return {
    id: message.id, direction: message.direction, sentAt: message.sentAt, subject: message.subject,
    who: who.map(address => address.email || address.name).filter(Boolean).join(', '),
    why: message.direction === 'OUT' && message.erpDocumentNumber ? 'Verstuurd uit het ERP · ' + message.erpDocumentNumber : null,
  };
}

@Component({
  selector: 'app-dossier-mail',
  imports: [Icon, DateTimeNlPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      @let page = result();
      @let chat = customerChat();
      <section aria-label="Mail">
        <div class="head">
          @if (latest(); as mail) {
            <button type="button" class="toggle" [attr.aria-expanded]="open()" (click)="open.set(!open())">
              <span class="label"><app-icon name="mail" [size]="17" />Mail
                @if (page?.items?.length && !records().length) { <span class="count">{{ page.items.length }}{{ page.more ? '+' : '' }}</span> }
              </span>
              <span class="summary">
                <span>{{ mail.label }}</span>
                <time [attr.datetime]="mail.sentAt">{{ compactDate(mail.sentAt) }}</time>
              </span>
              <span class="preview">{{ mail.subject?.trim() || 'Geen onderwerp' }}</span>
              <app-icon class="arrow" name="chevron-down" [size]="15" />
            </button>
          } @else {
            <div class="state" role="status">
              <span class="label"><app-icon name="mail" [size]="17" />Mail</span>
              <span>{{ mails.isLoading() ? 'Laden…' : mails.error() || page?.partial ? 'Laden mislukt' : 'Geen gekoppelde mail' }}</span>
            </div>
          }
          @if (!latest() || open()) {
            <button type="button" class="refresh" title="Mail vernieuwen" aria-label="Mail vernieuwen"
                    [disabled]="mails.isLoading()" (click)="mails.reload()"><app-icon name="refresh" [size]="16" /></button>
          }
          @if (salesChat(); as key) {
            <a class="chat-link" routerLink="/mail" [queryParams]="{ chat: key }" target="_blank" rel="noopener">
              Klantchat <app-icon name="external" [size]="14" /><span class="sr-only">Open in een nieuw tabblad</span>
            </a>
          }
        </div>
        @if (page?.recoverableId; as receipt) {
          <div class="recovery">
            <span>Alleen de teamkopie is bewaard. Haal de klantmail op zonder opnieuw te versturen.</span>
            <button type="button" [disabled]="restoring()" (click)="restore(receipt)">
              {{ restoring() ? 'Ophalen…' : 'Klantmail ophalen' }}
            </button>
          </div>
        }
        @if (feedback()) { <p class="feedback" role="status">{{ feedback() }}</p> }
        @if (latest() && open()) {
          <div class="messages">
            @if (records().length) {
              <h3>Verzendingen volgens het ERP</h3>
              @for (record of records(); track record.key) {
                <div class="message">
                  <span class="meta"><strong class="sent">Verstuurd</strong>
                    <time [attr.datetime]="record.sentAt">{{ record.sentAt | dateTimeNl }}</time>
                  </span>
                  <b>
                    @if (chat) {
                      <a [routerLink]="['/sales', record.orderId]" target="_blank" rel="noopener">{{ record.subject }} <app-icon name="external" [size]="13" /></a>
                    } @else { {{ record.subject }} }
                  </b>
                  @if (record.detail) { <span class="who">{{ record.detail }}</span> }
                </div>
              }
              @if (page?.items?.length) {
                <h3>In de mailbox · {{ page.items.length }}{{ page.more ? '+' : '' }}</h3>
              }
            }
            @if (mails.error() || page?.partial) { <p role="status">Niet alle mailgegevens konden worden geladen.</p> }
            @for (mail of page?.items; track mail.id) {
              @let sent = mail.direction === 'OUT';
              <a routerLink="/mail" [queryParams]="{ chat: chat, m: mail.id }" target="_blank" rel="noopener" class="message">
                <span class="meta">
                  <strong [class.sent]="sent && !mail.internal">{{ mail.internal ? 'Interne melding' : sent ? 'Verstuurd' : 'Ontvangen' }}</strong>
                  <time [attr.datetime]="mail.sentAt">{{ mail.sentAt | dateTimeNl }}</time>
                  <app-icon name="external" [size]="14" />
                </span>
                <b>{{ mail.subject?.trim() || 'Geen onderwerp' }}</b>
                <span class="who">{{ sent ? 'Aan' : 'Van' }} {{ mail.who || 'onbekend' }}</span>
                @if (mail.why) { <small>{{ mail.why }}</small> }
                <span class="sr-only">Open in Mail in een nieuw tabblad</span>
              </a>
            }
          </div>
          @if (page?.more || chat) {
            <footer>
              @if (page?.more) { <span>De {{ page.items.length }} recentste mails</span> }
              @if (chat) {
                <a routerLink="/mail" [queryParams]="{ chat: chat }" target="_blank" rel="noopener">
                  Alle mail met deze klant <app-icon name="external" [size]="14" />
                </a>
              }
            </footer>
          }
        }
      </section>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    :host(:empty) { display: none; }
    section { container: mail-card / inline-size; min-width: 0; border: 1px solid var(--line); border-radius: 14px; background: var(--surface);
      color: var(--ink); font-size: 13px; overflow: hidden; }
    :host([kind="sales"]) section { margin-block: 10px; }
    .head, .label, .meta, footer, footer a { display: flex; align-items: center; gap: 7px; }
    .head { gap: 0; }
    button { font: inherit; color: inherit; background: transparent; padding: 0; border: 0; cursor: pointer; }
    button:disabled { cursor: default; opacity: .5; }
    button:focus-visible, a:focus-visible { outline: 2px solid var(--rose); outline-offset: -2px; }
    .toggle, .state { display: flex; flex: 1; align-items: center; gap: 6px 12px; min-width: 0; min-height: 44px;
      padding: 8px 13px; text-align: left; color: var(--muted); line-height: 1.4; }
    .state { flex-wrap: wrap; padding-right: 0; }
    .label { font-weight: 680; color: var(--ink); }
    .count { padding: 1px 6px; border-radius: 6px; background: var(--rose-soft); color: var(--rose-dark); font-size: 12px; }
    .arrow { margin-left: auto; }
    .toggle[aria-expanded=true] .arrow { transform: rotate(180deg); }
    .refresh { display: grid; place-items: center; width: 44px; height: 44px; color: var(--muted); }
    .chat-link, .recovery button { display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 0 13px; min-height: 44px; flex: none; font-weight: 640; color: var(--rose-dark); text-decoration: none; }
    .chat-link { border-left: 1px solid var(--line); }
    .recovery, .feedback { border-top: 1px solid var(--line); padding: 9px 13px; margin: 0; font-size: 13px;
      color: var(--ink-2); line-height: 1.4; }
    .recovery { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 15px; }
    .recovery button { border-radius: 9px; background: var(--rose-soft); }
    app-icon { flex: none; color: var(--rose-dark); }
    .summary, .state > :last-child { font-size: 12px; }
    .summary { display: flex; flex-wrap: wrap; column-gap: 5px; }
    .preview { display: none; }
    .messages { max-height: min(42dvh, 350px); overflow-y: auto; }
    h3, p { margin: 0; padding: 8px 13px; font-size: 12px; color: var(--ink-2); background: var(--surface-2); border-top: 1px solid var(--line); }
    b a { color: var(--rose-dark); text-underline-offset: 3px; }
    .message { display: grid; gap: 3px; padding: 11px 13px; line-height: 1.4; font-size: 12px; color: var(--muted);
      border-top: 1px solid var(--line); text-decoration: none; overflow-wrap: anywhere; }
    .meta { flex-wrap: wrap; gap: 3px 8px; }
    strong { color: var(--ink-2); }
    .sent { color: var(--rose-dark); }
    time { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .meta app-icon { margin-left: auto; }
    .message b { color: var(--ink); font-size: 13px; font-weight: 620; }
    small { font-size: inherit; }
    small::first-letter { text-transform: uppercase; }
    footer { flex-wrap: wrap; padding: 10px 13px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); }
    footer a { color: var(--rose-dark); font-weight: 620; text-decoration: none; }
    @container mail-card (max-width: 474px) {
      .toggle { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px; }
      .arrow { grid-area: 1 / 2; }
      .summary { grid-column: 1 / -1; }
      .toggle[aria-expanded=true] .summary { display: none; }
    }
    @container mail-card (max-width: 268px) {
      .head { flex-wrap: wrap; }
      .chat-link { width: 100%; border-left: 0; border-top: 1px solid var(--line); }
    }
    @container mail-card (min-width: 560px) {
      .preview { display: block; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
        color: var(--ink); font-weight: 550; padding-left: 12px; border-left: 1px solid var(--line); }
      .summary { flex: none; }
      .message { grid-template-columns: 140px minmax(0, 1.5fr) minmax(0, 1fr) 16px; column-gap: 16px; align-items: center; }
      .meta { display: contents; }
      strong, time { grid-column: 1; }
      .message b { grid-area: 1 / 2; }
      .message:not(:has(small)) b { grid-row: 1 / 3; }
      small { grid-area: 2 / 2; }
      .who { grid-area: 1 / 3 / 3; }
      .meta app-icon { grid-area: 1 / 4 / 3; }
    }
    @media (hover: hover) {
      a.message:hover, .chat-link:hover, button:enabled:hover { background: var(--rose-soft); }
      footer a:hover { text-decoration: underline; }
    }
    @media (pointer: coarse) { .message b { font-size: 15px; } footer a { min-height: 44px; } }
  `,
})
export class DossierMail {
  private readonly auth = inject(Auth);
  private readonly api = inject(ChatApi);
  private readonly inbox = inject(InboxApi);
  private readonly sales = inject(SalesApi);
  readonly kind = input.required<'customer' | 'sales'>();
  readonly recordId = input.required<number>();
  readonly sale = input<SalesOrderView>();
  readonly history = input<readonly QuoteEvent[]>([]);
  /** A resend can leave both the invoice's status and its original sentAt unchanged. */
  readonly version = input(0);
  protected readonly customerChat = computed(() => this.kind() === 'customer' ? chatKeyOfParty('CUSTOMER', this.recordId()) : null);
  protected readonly salesChat = computed(() => {
    const id = this.sale()?.order.customerId;
    return this.kind() === 'sales' && id && id > 0 ? chatKeyOfParty('CUSTOMER', id) : null;
  });
  protected readonly open = linkedSignal({ source: this.recordId, computation: () => false });

  protected readonly restoring = linkedSignal({ source: this.recordId, computation: () => false });
  protected readonly feedback = linkedSignal({ source: this.recordId, computation: () => '' });

  protected readonly mails = resource({
    params: () => this.auth.workspaceSession() && this.recordId() > 0
      ? { id: this.recordId(), chat: this.customerChat(), version: this.version() }
      : undefined,
    loader: async ({ params, abortSignal, previous }): Promise<MailPage> => {
      if (!params.chat) {
        // The parent already reads history when opening the document. Refresh after sends and on user request.
        const [mail, history] = await Promise.all([
          this.api.salesMails(params.id),
          params.version || previous.status !== 'idle' ? this.sales.history(params.id).catch(() => undefined) : undefined,
        ]);
        // The separate team copy often arrives seconds later. Always put customer mail first.
        const items = [...mail.items].sort((a, b) => Number(!!a.internal) - Number(!!b.internal));
        return { ...mail, items, history };
      }
      // Typing in the customer register can select a different first match on each keystroke.
      await new Promise(resolve => setTimeout(resolve, 150));
      abortSignal.throwIfAborted();
      const detail = await this.api.detail(params.chat, { limit: 20, bodies: 0, html: false });
      // Older servers only include moments within the time span of the messages on this page.
      // Read the customer's ERP history separately when the mailbox cannot account for a send.
      let records = customerRecords(detail.moments);
      let partial = false;
      if (!records.length && !detail.messages.some(message => message.direction === 'OUT')) {
        const moments = await this.inbox.moments({ type: 'CUSTOMER', id: params.id }).catch(() => null);
        if (moments) records = customerRecords(moments.items);
        else partial = true;
      }
      return { items: detail.messages.map(customerMail).reverse(), more: !!detail.olderCursor, records, partial };
    },
  });
  protected readonly result = computed(() => this.mails.hasValue() ? this.mails.value() : null);
  protected readonly records = computed(() => {
    const sale = this.sale();
    const page = this.result();
    const records = sale ? salesRecords(sale, page?.history ?? this.history()) : page?.records ?? [];
    // Pair each receipt with at most one copy. A second send must keep its own place in the history.
    if (!sale) return records.slice().sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
    const missing = records.slice();
    for (const mail of page?.items ?? []) {
      if (mail.direction !== 'OUT' || !mail.erpDocumentId || mail.internal) continue;
      const candidates = missing.filter(record => record.orderId === mail.erpDocumentId);
      const distance = (record: MailRecord) => Math.abs(Date.parse(record.sentAt) - Date.parse(mail.sentAt));
      const match = candidates.sort((a, b) => distance(a) - distance(b))[0];
      if (match && distance(match) <= 120_000) missing.splice(missing.indexOf(match), 1);
    }
    return missing.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
  });
  protected readonly visible = computed(() => this.mails.status() !== 'idle'
    && (this.records().length > 0 || (this.mails.error() as { status?: number })?.status !== 404));
  protected readonly latest = computed(() => {
    const rows = this.result()?.items;
    const sent = rows?.find(mail => !mail.internal && mail.direction === 'OUT');
    const recorded = this.records()[0];
    if (recorded && (!sent || Date.parse(recorded.sentAt) > Date.parse(sent.sentAt))) {
      return { ...recorded, label: 'Verstuurd via ERP' };
    }
    const mail = sent ?? rows?.find(item => !item.internal) ?? rows?.[0];
    return mail && { ...mail, label: mail.internal ? 'Interne melding' : sent ? 'Laatste uitgaande mail' : 'Laatste ontvangen mail' };
  });

  protected async restore(receipt: number): Promise<void> {
    if (this.restoring() || this.kind() !== 'sales' || this.result()?.recoverableId !== receipt) return;
    const id = this.recordId();
    this.restoring.set(true);
    this.feedback.set('');
    try {
      await this.api.restoreSalesMail(id, receipt);
      if (this.recordId() !== id) return;
      this.open.set(true);
      this.feedback.set('De verzonden mail staat in de klantchat.');
      this.mails.reload();
    } catch (error) {
      if (this.recordId() === id) this.feedback.set(messageOf(error, 'Ophalen is niet gelukt. Er is niets opnieuw verstuurd.'));
    } finally {
      if (this.recordId() === id) this.restoring.set(false);
    }
  }

  protected compactDate(at: string): string {
    return at ? displayMoment(at, new Date()) : '';
  }
}
