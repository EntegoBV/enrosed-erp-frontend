import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { parseChatKey, type ChatDetail } from '../../../core/api/chat-api';
import type { InboxSuggestion } from '../../../core/api/inbox-api';
import { MailIcon } from '../ui/mail-icon';

/**
 * The drawer of a chat with an address nobody linked yet (round 9, web-architecture 8.2). STUB of wave 1 with its final
 * interface; web-crm fills it (the look of the reference's card, "Automatisch gekoppeld · Klopt niet"). It shows the
 * address, what the signature gave away, "Lijkt op <naam>" with one press to link, Koppelen and Nieuw contact.
 * Inputs: `detail` (required), `suggestion`, `finds`. Outputs: `link` (the suggested relation), `choose` (open Koppelen),
 * `newContact`, `newCustomer`, `closed`. The place wires them to the chat's own methods.
 */
@Component({
  selector: 'app-crm-unknown-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  template: `
    <div class="uc">
      <span class="uc-mark" aria-hidden="true"><app-mail-icon name="person" [size]="36" /></span>
      <h2 class="uc-name">{{ detail().chat.name }}</h2>
      @if (address(); as email) { <p class="uc-address">{{ email }}</p> }
      <p class="uc-word">Onbekend adres</p>
      @if (suggestion(); as hit) {
        <div class="uc-hit">
          <span>Lijkt op <b>{{ hit.name }}</b></span>
          <button class="uc-btn uc-btn--accent" type="button" (click)="link.emit(hit)"><app-mail-icon name="link" [size]="18" />Koppelen</button>
        </div>
      }
      <div class="uc-actions">
        <button class="uc-btn" type="button" (click)="choose.emit()"><app-mail-icon name="link" [size]="18" />{{ suggestion() ? 'Andere relatie' : 'Koppelen' }}</button>
        <button class="uc-btn" type="button" (click)="newContact.emit()"><app-mail-icon name="person" [size]="18" />Nieuw contact</button>
        <button class="uc-btn" type="button" (click)="newCustomer.emit()"><app-mail-icon name="relations" [size]="18" />Nieuwe klant</button>
      </div>
      @if (finds().length) {
        <ul class="uc-finds" aria-label="Uit de ondertekening">
          @for (find of finds(); track find.key) {
            <li><a [attr.href]="find.href" [attr.target]="find.external ? '_blank' : null" [attr.rel]="find.external ? 'noopener noreferrer' : null">{{ find.label }}</a></li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .uc { display: grid; justify-items: center; gap: 8px; padding: 24px 16px; text-align: center; }
    .uc-mark { display: grid; place-items: center; width: 96px; height: 96px; border-radius: 50%; background: var(--em-c-neutral-soft, #ece7e1); color: var(--em-c-ink2, #4a423e); }
    .uc-name { margin: 4px 0 0; font-size: var(--em-fs-title, 20px); line-height: var(--em-lh-title, 26px); font-weight: 700; overflow-wrap: anywhere; }
    .uc-address, .uc-word { margin: 0; color: var(--em-c-muted, #736a64); font-size: var(--em-fs-sub, 13.5px); line-height: var(--em-lh-sub, 18px); overflow-wrap: anywhere; }
    .uc-hit { display: grid; justify-items: center; gap: 8px; width: 100%; margin-top: 8px; padding: 12px; border-radius: 12px; background: var(--em-c-accent-soft, #e9f5ee); color: var(--em-c-ink, #1a1614); }
    .uc-actions { display: grid; gap: 8px; width: 100%; margin-top: 8px; }
    .uc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 16px; border: 0; border-radius: 999px;
      background: var(--em-c-tile-on-theirs, #f4f1ed); color: var(--em-c-ink2, #4a423e); font-weight: 600; cursor: pointer; }
    .uc-btn--accent { background: var(--em-c-accent, #1f7a4d); color: #fff; }
    .uc-finds { display: grid; gap: 4px; margin: 8px 0 0; padding: 0; list-style: none; }
    .uc-finds a { color: var(--em-c-accent, #1f7a4d); }
  `,
})
export class CrmUnknownCard {
  readonly detail = input.required<ChatDetail>();
  readonly suggestion = input<InboxSuggestion | null>(null);
  readonly finds = input<readonly { key: string; icon: string; label: string; href: string; external: boolean }[]>([]);
  readonly link = output<InboxSuggestion>();
  readonly choose = output<void>();
  readonly newContact = output<void>();
  readonly newCustomer = output<void>();
  readonly closed = output<void>();

  readonly address = computed(() => parseChatKey(this.detail().chat.key)?.email ?? this.detail().chat.counterpartEmail ?? null);
}
