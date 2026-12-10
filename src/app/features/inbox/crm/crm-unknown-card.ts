import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { parseChatKey, type ChatDetail } from '../../../core/api/chat-api';
import type { InboxSuggestion } from '../../../core/api/inbox-api';
import { InboxAvatar } from '../inbox-avatar';
import { MailLayout } from '../mail-layout';
import { MailIcon } from '../ui/mail-icon';

/**
 * The drawer of a chat with an address nobody linked yet (round 9, web-architecture 8.2; the look of the reference's
 * card, SPEC-visual 2.23): a neutral 96 mark, the name the mail gave and the address, "Onbekend adres"; "Lijkt op
 * <naam>" with one press to link; Koppelen and Nieuw contact as the two main buttons, Nieuwe klant as a quiet third;
 * what the signature gave away (telephone, website) as rows to press. This replaces the two buttons that stood above
 * the writing bar for every unlinked sender.
 *
 * The place wires the outputs to the chat's own methods (`linkSuggested`, `pickMore('link')`, `newContact`,
 * `newCustomer`). Their sheets live in the chat: where the card is a level of its own (the phone, the Duo: the drawer
 * pushes) the chat is out of sight, so `closed` comes first and the sheet rises over the chat. A link needs no sheet:
 * the drawer then shows the relation's card by itself.
 */
@Component({
  selector: 'app-crm-unknown-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon, InboxAvatar],
  template: `
    <div class="uc">
      <header class="uc-top">
        <app-inbox-avatar class="uc-mark" [name]="detail().chat.name || address() || '?'" [size]="96" />
        <h2 class="uc-name">{{ detail().chat.name || address() }}</h2>
        @if (address(); as email) { @if (email !== detail().chat.name) { <p class="uc-address">{{ email }}</p> } }
        <span class="uc-pill">Onbekend adres</span>
      </header>
      @if (suggestion(); as hit) {
        <div class="uc-hit">
          <p class="uc-hit__text">Lijkt op <b>{{ hit.name }}</b></p>
          <button class="mu-btn mu-btn--accent uc-hit__btn" type="button" (click)="link.emit(hit)"><app-mail-icon name="link" [size]="18" />Koppelen</button>
        </div>
      }
      <div class="uc-actions">
        <button class="mu-btn" [class.mu-btn--accent]="!suggestion()" type="button" aria-haspopup="dialog" (click)="send('choose')">
          <app-mail-icon name="link" [size]="18" />{{ suggestion() ? 'Andere relatie' : 'Koppelen' }}</button>
        <button class="mu-btn" type="button" aria-haspopup="dialog" (click)="send('contact')"><app-mail-icon name="person" [size]="18" />Nieuw contact</button>
        <button class="mu-btn mu-btn--quiet" type="button" aria-haspopup="dialog" (click)="send('customer')">Nieuwe klant</button>
      </div>
      @if (finds().length) {
        <ul class="uc-finds" aria-label="Uit de ondertekening">
          @for (find of finds(); track find.key) {
            <li><a class="uc-find" [attr.href]="find.href" [attr.target]="find.external ? '_blank' : null" [attr.rel]="find.external ? 'noopener noreferrer' : null">
              <span class="uc-find__k">{{ find.icon === 'phone' ? 'Telefoon' : 'Website' }}</span><span class="uc-find__v">{{ find.label }}</span></a></li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .uc { display: grid; gap: var(--em-sp-16); padding: var(--em-sp-24) var(--em-sp-24) var(--em-sp-32); }
    :host-context(app-mail-app:not(.mail--desk)) .uc { padding-inline: var(--em-sp-16); }
    .uc-top { display: grid; justify-items: center; gap: var(--em-sp-4); text-align: center; }
    .uc-mark { margin-bottom: var(--em-sp-8); }
    .uc-name { max-width: 100%; margin: 0; overflow-wrap: anywhere; color: var(--em-c-ink); font: var(--em-fw-bold) var(--em-fs-title)/var(--em-lh-title) var(--em-font); }
    .uc-address { max-width: 100%; margin: 0; overflow-wrap: anywhere; color: var(--em-c-muted); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
    .uc-pill { margin-top: var(--em-sp-4); padding: 0 var(--em-sp-12); border-radius: var(--em-r-capsule); background: var(--em-c-neutral-soft); color: var(--em-c-ink2);
      font: var(--em-fw-semibold) var(--em-fs-caption)/24px var(--em-font); }
    .uc-hit { display: grid; gap: var(--em-sp-12); justify-items: center; padding: var(--em-sp-16); border-radius: var(--em-r-tint); background: var(--em-c-accent-soft); text-align: center; }
    .uc-hit__text { margin: 0; color: var(--em-c-ink); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); overflow-wrap: anywhere; }
    .uc-hit__text b { font-weight: var(--em-fw-semibold); }
    .uc-hit__btn { min-height: 44px; }
    .uc-actions { display: grid; gap: var(--em-sp-8); }
    .uc-actions .mu-btn { min-height: 44px; }
    .uc-finds { margin: 0; padding: 0; list-style: none; }
    .uc-find { display: grid; align-content: center; min-height: 44px; padding: var(--em-sp-4) 0; border-bottom: 1px solid var(--em-c-hairline); text-decoration: none; }
    .uc-find__k { color: var(--em-c-muted); font: var(--em-fw-regular) var(--em-fs-caption)/var(--em-lh-caption) var(--em-font); }
    .uc-find__v { overflow: hidden; color: var(--em-c-accent); font: var(--em-fw-regular) var(--em-fs-body)/var(--em-lh-body) var(--em-font); text-overflow: ellipsis; white-space: nowrap; }
    .uc-find:focus-visible { outline: 2px solid var(--em-c-accent); outline-offset: 2px; border-radius: 4px; }
    @media (hover: hover) { .uc-find:hover .uc-find__v { text-decoration: underline; } }
  `,
})
export class CrmUnknownCard {
  private readonly layout = inject(MailLayout);

  readonly detail = input.required<ChatDetail>();
  readonly suggestion = input<InboxSuggestion | null>(null);
  readonly finds = input<readonly { key: string; icon: string; label: string; href: string; external: boolean }[]>([]);
  readonly link = output<InboxSuggestion>();
  readonly choose = output<void>();
  readonly newContact = output<void>();
  readonly newCustomer = output<void>();
  readonly closed = output<void>();

  readonly address = computed(() => parseChatKey(this.detail().chat.key)?.email ?? this.detail().chat.counterpartEmail ?? null);

  /** Koppelen, Nieuw contact, Nieuwe klant: their sheets are the chat's; a pushed drawer steps back to the chat first. */
  send(what: 'choose' | 'contact' | 'customer'): void {
    if (this.layout.drawer() === 'push') this.closed.emit();
    if (what === 'choose') this.choose.emit();
    else if (what === 'contact') this.newContact.emit();
    else this.newCustomer.emit();
  }
}
