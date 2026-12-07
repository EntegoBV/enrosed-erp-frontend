import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { chatKeyOfParty, chatLink } from '../../core/api/chat-api';
import { ContactsApi, type Contact } from '../../core/api/contacts-api';
import { messageOf } from '../../core/api/errors';
import { Icon } from '../../shared/icon';
import { LOAD_ERROR_FALLBACK, LoadError } from '../../shared/load-error';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { Ui } from '../../shared/ui';
import { ContactSheet } from './contact-sheet';

/**
 * Contacten (/contacten): the people and companies Enrosed deals with that are no customer, supplier or prospect:
 * the accountant, a carrier, the bank, a customs agent (round 7; Emre: "Email boekhouder enzo moet ik ook kunnen
 * toevoegen en ook op mijn erp systeem die emails"). The mail app reads this list as a fourth kind of relation, so
 * mail from a contact's addresses is one chat under its name.
 *
 * One list by name with a search over name, person, role, address and telephone. A row opens the contact's form
 * (features/contacts/contact-sheet.ts); "Mail" beside it opens the contact's chat in the mail app. ?open=<id> opens
 * one contact (where the mail app's way to a contact in the ERP leads: partyRoute in inbox-model.ts). Reached from
 * Instellingen, so that is the way up.
 */
@Component({
  selector: 'app-contacts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeader, Icon, Skeleton, LoadError, ContactSheet],
  template: `
    <app-page-header title="Contacten" [subtitle]="countWords()" backTo="/settings" [parent]="up">
      <button class="btn btn--primary btn--sm hide-mobile" type="button" (click)="open(null)">+ Nieuw contact</button>
    </app-page-header>

    <div class="content content--narrow">
      @if (contacts().length) {
        <div class="search-bar">
          <input class="input" type="search" data-page-search autocomplete="off" placeholder="Zoek op naam, rol of adres" aria-label="Zoek een contact"
                 [value]="query()" (input)="query.set($any($event.target).value)" />
        </div>
      }

      @if (loadError(); as error) {
        <app-load-error [message]="error" [busy]="loading()" (retry)="reload()" />
      } @else {
        <div class="card"><div class="list">
          @for (contact of shown(); track contact.id) {
            <div class="list-item">
              <button class="cpg-open" type="button" [attr.aria-label]="contact.name + ' bewerken'" (click)="open(contact)">
                <span class="list-item__body">
                  <span class="list-item__title">{{ contact.name }}</span>
                  @if (whoOf(contact); as who) { <span class="list-item__meta">{{ who }}</span> }
                </span>
                @if (contact.role) { <span class="wk-pill tone-grey">{{ contact.role }}</span> }
              </button>
              @if (contact.email) {
                @let chat = chatOf(contact);
                <a class="cpg-mail" [routerLink]="chat.path" [queryParams]="chat.query" title="Naar de chat in Mail"
                   [attr.aria-label]="'Mail met ' + contact.name"><app-icon name="mail" [size]="17" /><span>Mail</span></a>
              }
            </div>
          } @empty {
            @if (loading()) {
              <app-skeleton kind="list" [rows]="4" />
            } @else if (contacts().length) {
              <div class="empty"><div class="empty__title">Geen contact gevonden</div></div>
            } @else {
              <div class="empty">
                <div class="empty__title">Nog geen contacten</div>
                <p class="empty__text">De boekhouder, een transporteur of de bank: mail van hun adressen komt in Mail als één chat onder hun naam.</p>
                <button class="btn btn--primary" type="button" (click)="open(null)">Nieuw contact</button>
              </div>
            }
          }
        </div></div>
      }
    </div>

    <button class="fab" type="button" (click)="open(null)">+ Contact</button>

    @if (sheet(); as open) {
      <app-contact-sheet [contact]="open.contact" (saved)="sheetDone()" (removed)="sheetDone()" (closed)="sheet.set(null)" />
    }
  `,
  styles: `
    /* The row opens the contact; "Mail" stands beside it as a link of its own (a link inside a button is no link). */
    .cpg-open { display: flex; flex: 1; align-items: center; align-self: stretch; gap: 12px; min-width: 0; padding: 0; border: 0; border-radius: 8px;
      background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .cpg-open .list-item__title, .cpg-open .list-item__meta { display: block; }
    /* A long role of one's own ("Fiscaal vertegenwoordiger Nederland") takes no more than its share of the row and is cut with an ellipsis. */
    .cpg-open .wk-pill { display: inline-block; flex: none; max-width: 40%; overflow: hidden; line-height: 20px; text-overflow: ellipsis; }
    .cpg-mail { display: inline-flex; flex: none; align-items: center; gap: 5px; height: 30px; padding: 0 11px; border: 1px solid var(--rose-line); border-radius: 999px;
      background: var(--surface); color: var(--rose-dark); font-size: 12.5px; font-weight: 650; text-decoration: none; }
    .cpg-mail:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    @media (hover: hover) {
      .cpg-open:hover .list-item__title { color: var(--rose-dark); }
      .cpg-mail:hover { border-color: var(--rose); }
    }
    /* A phone: a round 44 px target with the glyph alone. */
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .cpg-mail { justify-content: center; width: 44px; height: 44px; margin: -4px -4px -4px 0; padding: 0; border: 0; border-radius: 50%; background: var(--rose-soft); }
      .cpg-mail span { display: none; }
    }
  `,
})
export class ContactsPage {
  private readonly api = inject(ContactsApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** The desk crumb: this list has no place in the side bar, Instellingen lists it. */
  readonly up = { label: 'Instellingen', url: '/settings' };

  readonly contacts = signal<Contact[]>([]);
  readonly query = signal('');
  readonly loading = signal(true);
  /** Set when the list could not be read: the screen says why and offers to try again. */
  readonly loadError = signal<string | null>(null);
  /** The open form: the contact it changes, or null inside for a new one; null when no form is open. */
  readonly sheet = signal<{ contact: Contact | null } | null>(null);

  readonly shown = computed(() => {
    const words = this.query().trim().toLocaleLowerCase('nl').split(/\s+/).filter(Boolean);
    if (!words.length) return this.contacts();
    return this.contacts().filter((contact) => {
      const text = [contact.name, contact.person, contact.role, contact.email, contact.phone].filter(Boolean).join(' ').toLocaleLowerCase('nl');
      return words.every((word) => text.includes(word));
    });
  });
  /** "3 contacten" under the title, once the list is known. */
  readonly countWords = computed(() => {
    if (!this.contacts().length && (this.loading() || this.loadError())) return '';
    const n = this.shown().length;
    return n === 1 ? '1 contact' : `${n} contacten`;
  });

  /** The contact ?open= asks for, until the list holds it. */
  private wantedId: number | null = null;
  private version = 0;

  constructor() {
    void this.load();
    /* ?open=<id>: that contact's form, once the list is there; also when the link is followed while this screen is open. */
    this.route.queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      const id = Number(params.get('open'));
      if (Number.isSafeInteger(id) && id > 0) {
        this.wantedId = id;
        void this.openWanted();
      }
    });
  }

  private async load(): Promise<void> {
    const version = ++this.version;
    try {
      const contacts = await this.api.list();
      if (version !== this.version) return;
      this.contacts.set(contacts);
      this.loadError.set(null);
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
    void this.openWanted();
  }

  reload(): void {
    if (this.loading()) return;
    this.loading.set(true);
    void this.load();
  }

  private async openWanted(): Promise<void> {
    const id = this.wantedId;
    if (id === null || this.loading() || this.loadError()) return;
    this.wantedId = null;
    void this.router.navigate([], { queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true, relativeTo: this.route });
    const known = this.contacts().find((candidate) => candidate.id === id);
    if (known) {
      this.open(known);
      return;
    }
    /* Not in the list as it was read: made in the mail app since, or gone. Asked for by itself. */
    try {
      this.open(await this.api.get(id));
      void this.load();
    } catch {
      this.ui.toast('Dit contact bestaat niet meer', 'err');
    }
  }

  /** "Rick de Vries · rick@esta.nl +1 · 0475 12 34 56": the person, the first address with how many more, the telephone. */
  whoOf(contact: Contact): string {
    const addresses = (contact.email ?? '').split(/[\s,;]+/).filter(Boolean);
    const mail = addresses.length > 1 ? `${addresses[0]} +${addresses.length - 1}` : addresses[0];
    return [contact.person, mail, contact.phone].filter(Boolean).join(' · ');
  }

  /** The contact's chat in the mail app: every mail with its addresses. */
  chatOf(contact: Contact): { path: string; query: Record<string, string> } {
    return chatLink(chatKeyOfParty('CONTACT', contact.id));
  }

  open(contact: Contact | null): void {
    this.sheet.set({ contact });
  }

  /** The form saved or deleted (and said so): it closes and the list is read again. */
  sheetDone(): void {
    this.sheet.set(null);
    void this.load();
  }
}
