import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { CONTACT_ROLES, ContactsApi, type Contact, type ContactInput } from '../../core/api/contacts-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Sheet, Ui, escapeHtml } from '../../shared/ui';
import { TEMPLATE_LANGUAGES } from '../inbox/crm-model';
import { parseAddresses } from '../inbox/inbox-model';

/** The form's fields as text; an empty field is stored as "not known". */
interface Draft { name: string; person: string; role: string; email: string; phone: string; language: string; notes: string }

/**
 * The form of one contact (the accountant, a carrier ...): the agreed surface, used by the ERP's Contacten page, the
 * mail app's Relaties and relation card, the link sheet of a chat and the new-chat picker (round 7; Emre: "Email
 * boekhouder enzo moet ik ook kunnen toevoegen en ook op mijn erp systeem die emails").
 *
 * Inputs: `contact` (the one to change; null makes a new one), `prefill` (what a new one starts with: the name and
 * address of the person who wrote). Both are read once, when the sheet opens: a list read again behind it never
 * resets what is being typed. Outputs: `saved` (the contact as stored), `removed` (an existing one was deleted),
 * `closed` (left without a change). Like the customer's sheet it saves and deletes on its own, says so in a toast,
 * and then tells the host, which closes it.
 *
 * Fields: Naam (the only one that must be filled), Persoon, Rol (the usual roles as chips, any other word typed),
 * E-mail (one or more addresses: mail from each of them lands in this contact's chat), Telefoon, Taal, Notitie.
 * Built like the supplier's form: the ERP's own form classes in the kit's iOS sheet, so it looks the same in the ERP
 * and in the mail app; on a phone Verwijderen is a cell of its own under the form (three buttons do not fit a
 * 360 px foot), on a desk it stands in the foot.
 */
@Component({
  selector: 'app-contact-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    @let desk = desktop.active();
    <app-sheet [title]="contact() ? 'Contact bewerken' : 'Nieuw contact'" variant="ios" (closed)="closed.emit()">
      <div body>
        <div class="form-grid cts-form">
          <div class="field"><label class="req" for="ct-name">Naam</label>
            <input class="input" id="ct-name" type="text" maxlength="200" autocomplete="off" placeholder="Bedrijf of persoon"
                   [attr.data-initial-focus]="focusField === 'name' ? '' : null" [value]="draft().name" (input)="patch({ name: $any($event.target).value })" /></div>
          <div class="field"><label for="ct-person">Persoon</label>
            <input class="input" id="ct-person" type="text" maxlength="160" autocomplete="off" [value]="draft().person"
                   (input)="patch({ person: $any($event.target).value })" /></div>
          <div class="field span-2"><label for="ct-role">Rol</label>
            <input class="input" id="ct-role" type="text" maxlength="40" autocomplete="off" [attr.data-initial-focus]="focusField === 'role' ? '' : null"
                   [value]="draft().role" (input)="patch({ role: $any($event.target).value })" />
            <div class="cts-roles" role="group" aria-label="Veelgebruikte rollen">
              @for (role of roles; track role) {
                <button class="cts-role" type="button" [attr.aria-pressed]="isRole(role)" (click)="pickRole(role)">{{ role }}</button>
              }
            </div></div>
          <div class="field span-2"><label for="ct-email">E-mail</label>
            <input class="input" id="ct-email" type="text" inputmode="email" maxlength="1000" autocomplete="off" autocapitalize="off" spellcheck="false"
                   placeholder="naam@bedrijf.be, tweede@bedrijf.be" [attr.data-initial-focus]="focusField === 'email' ? '' : null" [value]="draft().email"
                   (input)="patch({ email: $any($event.target).value })" /></div>
          <div class="field"><label for="ct-phone">Telefoon</label>
            <input class="input" id="ct-phone" type="tel" maxlength="80" autocomplete="off" [value]="draft().phone"
                   (input)="patch({ phone: $any($event.target).value })" /></div>
          <div class="field"><label for="ct-language">Taal</label>
            <select class="select" id="ct-language" (change)="patch({ language: $any($event.target).value })">
              <option value="" [selected]="!draft().language">Onbekend</option>
              @for (option of languages; track option.id) { <option [value]="option.id" [selected]="draft().language === option.id">{{ option.label }}</option> }
              <!-- A language the list does not name (set elsewhere) stays what it is. -->
              @if (otherLanguage(); as code) { <option [value]="code" selected>{{ code.toUpperCase() }}</option> }
            </select></div>
          <div class="field span-2"><label for="ct-notes">Notitie</label>
            <textarea class="textarea" id="ct-notes" rows="3" maxlength="10000" [value]="draft().notes"
                      (input)="patch({ notes: $any($event.target).value })"></textarea></div>
        </div>
        @if (contact() && !desk) {
          <div class="ios-group cts-delete"><button class="ios-cell ios-cell--danger" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button></div>
        }
      </div>
      <div foot style="display:contents">
        @if (desk) {
          @if (contact()) { <button class="btn btn--danger" type="button" [disabled]="saving()" (click)="remove()">Verwijderen</button> }
          <span class="spacer"></span>
        }
        <button class="btn" type="button" (click)="closed.emit()">Annuleren</button>
        <button class="btn btn--primary" type="button" [attr.data-initial-focus]="focusField === 'save' ? '' : null" [disabled]="saving() || !draft().name.trim()"
                (click)="save()">Opslaan</button>
      </div>
    </app-sheet>
  `,
  styles: `
    .cts-roles { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; }
    .cts-role { position: relative; height: 30px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface);
      color: var(--ink-2); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .cts-role[aria-pressed='true'] { border-color: var(--rose); background: var(--rose-soft); color: var(--rose-dark); }
    .cts-role:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    @media (hover: hover) { .cts-role:not([aria-pressed='true']):hover { border-color: var(--muted-2); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      /* The phone sheet's body has no side room of its own (the kit's iOS sheet): the form brings it. */
      .cts-form { padding: 0 var(--ios-inset, 16px); }
      .cts-delete { margin-top: 18px; }
      .cts-roles { gap: 8px; }
      .cts-role { height: 38px; padding: 0 14px; font-size: 15px; }
      /* 44 px to press, 38 px to see. */
      .cts-role::after { content: ''; position: absolute; inset: -3px 0; }
    }
  `,
})
export class ContactSheet implements OnInit {
  readonly contact = input<Contact | null>(null);
  readonly prefill = input<Partial<ContactInput> | null>(null);
  readonly saved = output<Contact>();
  readonly removed = output<void>();
  readonly closed = output<void>();

  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(ContactsApi);
  private readonly ui = inject(Ui);

  readonly roles = CONTACT_ROLES;
  readonly languages = TEMPLATE_LANGUAGES;
  readonly draft = signal<Draft>({ name: '', person: '', role: '', email: '', phone: '', language: '', notes: '' });
  readonly saving = signal(false);
  /**
   * Where a desk starts in a new contact: the first field that still needs something, of Naam, E-mail and Rol (the
   * picker fills in what was typed, a name or an address; a chat's line the name and address of who wrote), else
   * Opslaan, never the close button (Enter there would throw the form away). A contact being changed starts nowhere;
   * a phone keeps its keyboard down until a field is touched.
   */
  focusField: 'name' | 'email' | 'role' | 'save' | null = null;

  ngOnInit(): void {
    const start: Partial<ContactInput> = this.contact() ?? this.prefill() ?? {};
    this.draft.set({
      name: start.name ?? '', person: start.person ?? '', role: start.role ?? '', email: start.email ?? '', phone: start.phone ?? '',
      language: (start.language ?? '').trim().toLowerCase(), notes: start.notes ?? '',
    });
    const draft = this.draft();
    this.focusField = !this.desktop.active() || this.contact() ? null
      : !draft.name.trim() ? 'name' : !draft.email.trim() ? 'email' : !draft.role.trim() ? 'role' : 'save';
  }

  patch(change: Partial<Draft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  isRole(role: string): boolean {
    return this.draft().role.trim().toLocaleLowerCase('nl') === role.toLocaleLowerCase('nl');
  }

  /** A chip writes its word in the field; the chosen one again empties it. */
  pickRole(role: string): void {
    this.patch({ role: this.isRole(role) ? '' : role });
  }

  /** The stored language when the list has no name for it; null otherwise. */
  otherLanguage(): string | null {
    const code = this.draft().language;
    return code && !this.languages.some((option) => option.id === code) ? code : null;
  }

  async save(): Promise<void> {
    const draft = this.draft();
    const name = draft.name.trim();
    if (!name || this.saving()) return;
    /* Every address is checked here first, so the wrong one is named; the server checks them again. */
    const { addresses, rest } = parseAddresses(draft.email);
    if (rest.trim()) {
      this.ui.toast(`Dit is geen e-mailadres: ${rest.trim()}`, 'err');
      return;
    }
    const input: ContactInput = {
      name, person: draft.person.trim() || null, role: draft.role.trim() || null, email: addresses.join(', ') || null,
      phone: draft.phone.trim() || null, language: draft.language || null, notes: draft.notes.trim() || null,
    };
    this.saving.set(true);
    try {
      const existing = this.contact();
      const stored = existing ? await this.api.update(existing.id, input) : await this.api.create(input);
      this.ui.toast('Contact opgeslagen');
      this.saved.emit(stored);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Opslaan mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  remove(): void {
    const contact = this.contact();
    if (!contact || this.saving()) return;
    this.ui.confirm(
      {
        title: 'Contact verwijderen', message: `<b>${escapeHtml(contact.name)}</b> verwijderen? De mail met dit contact blijft staan.`,
        confirmLabel: 'Verwijderen', danger: true,
      },
      async () => {
        this.saving.set(true);
        try {
          await this.api.remove(contact.id);
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
          return;
        } finally {
          this.saving.set(false);
        }
        this.ui.toast('Contact verwijderd');
        this.removed.emit();
      },
    );
  }
}
