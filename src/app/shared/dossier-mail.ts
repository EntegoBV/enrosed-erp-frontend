import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/api/auth';
import { ChatApi, chatKeyOfParty, type ChatMessage, type DocumentMailPage } from '../core/api/chat-api';
import { displayMoment } from './display-date';
import { Icon } from './icon';
import { DateTimeNlPipe } from './pipes';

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
          @if (page?.items?.length) {
            <button type="button" class="toggle" [attr.aria-expanded]="open()" (click)="open.set(!open())">
              <span class="label"><app-icon name="mail" [size]="17" />Mail <span class="count">{{ page.items.length }}{{ page.more ? '+' : '' }}</span></span>
              @if (latest(); as mail) {
                <span class="summary">
                  <span>{{ mail.direction === 'OUT' ? 'Laatste uitgaande mail' : 'Laatste ontvangen mail' }}</span>
                  <time [attr.datetime]="mail.sentAt">{{ compactDate(mail.sentAt) }}</time>
                </span>
                <span class="preview">{{ mail.subject?.trim() || 'Geen onderwerp' }}</span>
              }
              <app-icon class="arrow" name="chevron-down" [size]="15" />
            </button>
          } @else {
            <div class="state" role="status">
              <span class="label"><app-icon name="mail" [size]="17" />Mail</span>
              <span>{{ mails.isLoading() ? 'Laden…' : mails.error() ? 'Laden mislukt' : 'Geen gekoppelde mail' }}</span>
            </div>
          }
          @if (!page?.items?.length || open()) {
            <button type="button" class="refresh" title="Mail vernieuwen" aria-label="Mail vernieuwen"
                    [disabled]="mails.isLoading()" (click)="mails.reload()"><app-icon name="refresh" [size]="16" /></button>
          }
        </div>
        @if (page?.items?.length && open()) {
          <div class="messages">
            @for (mail of page.items; track mail.id) {
              @let sent = mail.direction === 'OUT';
              <a routerLink="/mail" [queryParams]="{ chat: chat, m: mail.id }" target="_blank" rel="noopener" class="message">
                <span class="meta">
                  <strong [class.sent]="sent">{{ sent ? 'Verstuurd' : 'Ontvangen' }}</strong>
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
          @if (page.more || chat) {
            <footer>
              @if (page.more) { <span>De {{ page.items.length }} recentste mails</span> }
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
    app-icon { flex: none; color: var(--rose-dark); }
    .summary, .state > :last-child { font-size: 12px; }
    .summary { display: flex; flex-wrap: wrap; column-gap: 5px; }
    .preview { display: none; }
    .messages { max-height: min(42dvh, 350px); overflow-y: auto; }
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
    @container mail-card (max-width: 310px) {
      .toggle { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px; }
      .arrow { grid-area: 1 / 2; }
      .summary { grid-column: 1 / -1; }
      .toggle[aria-expanded=true] .summary { display: none; }
    }
    @container mail-card (min-width: 560px) {
      .preview { display: block; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
        color: var(--ink); font-weight: 550; padding-left: 12px; border-left: 1px solid var(--line); }
      .summary { flex: none; }
      .message { grid-template-columns: 140px minmax(0, 1.5fr) minmax(0, 1fr) 16px; column-gap: 16px; align-items: center; }
      .meta { display: contents; }
      strong, time { grid-column: 1; }
      .message b { grid-area: 1 / 2; }
      small { grid-area: 2 / 2; }
      .who { grid-area: 1 / 3 / 3; }
      .meta app-icon { grid-area: 1 / 4 / 3; }
    }
    @media (hover: hover) {
      .message:hover, button:enabled:hover { background: var(--rose-soft); }
      footer a:hover { text-decoration: underline; }
    }
    @media (pointer: coarse) { .message b { font-size: 15px; } footer a { min-height: 44px; } }
  `,
})
export class DossierMail {
  private readonly auth = inject(Auth);
  private readonly api = inject(ChatApi);
  readonly kind = input.required<'customer' | 'sales'>();
  readonly recordId = input.required<number>();
  /** A resend can leave both the invoice's status and its original sentAt unchanged. */
  readonly version = input(0);
  protected readonly customerChat = computed(() => this.kind() === 'customer' ? chatKeyOfParty('CUSTOMER', this.recordId()) : null);
  protected readonly open = linkedSignal({ source: this.recordId, computation: () => false });

  protected readonly mails = resource({
    params: () => this.auth.workspaceSession() && this.recordId() > 0
      ? { id: this.recordId(), chat: this.customerChat(), version: this.version() }
      : undefined,
    loader: async ({ params, abortSignal }): Promise<DocumentMailPage> => {
      if (!params.chat) return this.api.salesMails(params.id);
      // Typing in the customer register can select a different first match on each keystroke.
      await new Promise(resolve => setTimeout(resolve, 150));
      abortSignal.throwIfAborted();
      const detail = await this.api.detail(params.chat, { limit: 20, bodies: 0, html: false });
      return { items: detail.messages.map(customerMail).reverse(), more: !!detail.olderCursor };
    },
  });
  protected readonly result = computed(() => this.mails.hasValue() ? this.mails.value() : null);
  protected readonly visible = computed(() => this.mails.status() !== 'idle' && (this.mails.error() as { status?: number })?.status !== 404);
  protected readonly latest = computed(() => {
    const rows = this.result()?.items;
    return rows?.find(mail => mail.direction === 'OUT') ?? rows?.[0];
  });

  protected compactDate(at: string): string {
    return at ? displayMoment(at, new Date()) : '';
  }
}
