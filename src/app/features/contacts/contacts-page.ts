import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { chatKeyOfParty, chatLink } from '../../core/api/chat-api';
import { ContactsApi, type Contact } from '../../core/api/contacts-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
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
 * One list by name with a search over name, person, role, address and telephone: a kit table on the desk, an inset
 * list on the phone. A row opens the contact's form (features/contacts/contact-sheet.ts); "Mail" on it opens the
 * contact's chat in the mail app. ?open=<id> opens one contact (where the mail app's way to a contact in the ERP
 * leads: partyRoute in inbox-model.ts). Reached from Instellingen, so that is the way up.
 *
 * A row holds two things to press, so it is no button itself: the name is the button and stretches over the whole
 * row; the Mail link stands above that.
 */
@Component({
  selector: 'app-contacts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeader, Icon, Skeleton, LoadError, ContactSheet],
  template: `
    @let desk = desktop.active();
    <app-page-header title="Contacten" [subtitle]="countWords()" [backTo]="up.url" [parent]="up">
      @if (desk) {
        <label class="wk-search">
          <app-icon name="search" [size]="16" />
          <input type="search" data-page-search autocomplete="off" placeholder="Zoek naam, rol of adres" aria-label="Zoek een contact" [value]="query()"
                 (input)="query.set($any($event.target).value)" />
          <kbd class="wk-kbd" aria-hidden="true">/</kbd>
        </label>
        <button class="wk-btn wk-btn--primary" type="button" aria-haspopup="dialog" (click)="open(null)"><app-icon name="plus" [size]="15" />Nieuw contact</button>
      }
    </app-page-header>

    <main class="content cpg-page">
      @if (loadError(); as error) {
        <app-load-error [message]="error" [busy]="loading()" (retry)="reload()" />
      } @else if (desk) {
        <section class="wk-card cpg" aria-label="Contacten">
          <div class="wk-table">
            <div class="wk-thead" role="row">
              <span class="wk-th">Naam</span><span class="wk-th">Rol</span><span class="wk-th">E-mail en telefoon</span><span class="wk-th"></span>
            </div>
            @if (loading() && !contacts().length) { <app-skeleton kind="table" [rows]="5" /> }
            @for (contact of shown(); track contact.id) {
              <div class="wk-tr wk-tr--link cpg-row">
                <span class="wk-td"><button class="cpg-open" type="button" aria-haspopup="dialog" [attr.aria-label]="contact.name + ' bewerken'" (click)="open(contact)">{{ contact.name }}</button>
                  @if (contact.person) { <span class="wk-td__sub">{{ contact.person }}</span> }</span>
                <span class="wk-td">@if (contact.role) { <span class="wk-pill tone-grey cpg-role">{{ contact.role }}</span> }</span>
                <span class="wk-td">{{ mailOf(contact) }}
                  @if (contact.phone) { <span class="wk-td__sub">{{ contact.phone }}</span> }</span>
                <span class="wk-td cpg-end">
                  @if (contact.email) {
                    @let chat = chatOf(contact);
                    <a class="wk-btn wk-btn--sm cpg-mail" [routerLink]="chat.path" [queryParams]="chat.query" title="Naar de chat in Mail"
                       [attr.aria-label]="'Mail met ' + contact.name"><app-icon name="mail" [size]="14" />Mail</a>
                  }
                </span>
              </div>
            }
            @if (!loading() && !contacts().length) {
              <div class="wk-empty">
                <div class="wk-empty__icon"><app-icon name="customers" [size]="22" /></div>
                <h2 class="wk-empty__title">Nog geen contacten</h2>
                <p class="wk-empty__text">{{ about }}</p>
                <div class="wk-empty__actions"><button class="wk-btn" type="button" aria-haspopup="dialog" (click)="open(null)">Nieuw contact</button></div>
              </div>
            } @else if (!shown().length && contacts().length) {
              <div class="wk-empty">
                <h2 class="wk-empty__title">Geen contact gevonden</h2>
                <div class="wk-empty__actions"><button class="wk-btn" type="button" (click)="query.set('')">Zoekopdracht wissen</button></div>
              </div>
            }
          </div>
        </section>
      } @else {
        <div class="cpg-phone">
          @if (contacts().length) {
            <div class="ios-search">
              <div class="ios-search__field">
                <app-icon name="search" [size]="17" />
                <input type="search" data-page-search autocomplete="off" enterkeyhint="search" placeholder="Zoek naam, rol of adres" aria-label="Zoek een contact" [value]="query()"
                       (input)="query.set($any($event.target).value)" />
                @if (query()) { <button class="ios-search__clear" type="button" aria-label="Zoekopdracht wissen" (click)="query.set('')"><app-icon name="close" [size]="16" /></button> }
              </div>
            </div>
          }
          @if (loading() && !contacts().length) {
            <app-skeleton kind="group" [rows]="5" />
          } @else if (!contacts().length) {
            <div class="ios-empty">
              <div class="ios-empty__icon"><app-icon name="customers" [size]="26" /></div>
              <h2 class="ios-empty__title">Nog geen contacten</h2>
              <p class="ios-empty__text">{{ about }}</p>
              <button class="ios-capsule ios-capsule--tinted" type="button" aria-haspopup="dialog" (click)="open(null)">Nieuw contact</button>
            </div>
          } @else if (!shown().length) {
            <div class="ios-empty">
              <h2 class="ios-empty__title">Geen contact gevonden</h2>
              <button class="ios-capsule ios-capsule--tinted" type="button" (click)="query.set('')">Zoekopdracht wissen</button>
            </div>
          } @else {
            <div class="ios-group">
              @for (contact of shown(); track contact.id) {
                <div class="ios-cell ios-cell--tall ios-cell--tap cpg-cell">
                  <span class="ios-cell__body">
                    <button class="ios-cell__title ios-cell__title--strong cpg-open" type="button" aria-haspopup="dialog" [attr.aria-label]="contact.name + ' bewerken'"
                            (click)="open(contact)">{{ contact.name }}</button>
                    @if (whoOf(contact); as who) { <span class="ios-cell__sub">{{ who }}</span> }
                  </span>
                  @if (contact.email) {
                    @let chat = chatOf(contact);
                    <a class="ios-circle cpg-mail" [routerLink]="chat.path" [queryParams]="chat.query" [attr.aria-label]="'Mail met ' + contact.name"><app-icon name="mail" [size]="20" /></a>
                  }
                </div>
              }
            </div>
          }
        </div>
      }
    </main>

    <!-- The phone's '+': the ERP's own round button beside the tab bar; a desk has "Nieuw contact" in the bar. -->
    <button class="fab" type="button" aria-haspopup="dialog" (click)="open(null)">+ Contact</button>

    @if (sheet(); as open) {
      <app-contact-sheet [contact]="open.contact" (saved)="sheetDone()" (removed)="sheetDone()" (closed)="sheet.set(null)" />
    }
  `,
  styles: `
    .cpg-page { max-width: 1100px; }
    /* Four columns that fit a 1070 px window: the name over its person, the role, the address over the telephone, Mail. */
    .cpg { --wk-cols: minmax(0, 1.15fr) 160px minmax(0, 1.3fr) 76px; --wk-sticky-top: var(--appbar-h, 0px); overflow: clip; }
    .cpg-row { min-height: 56px; }
    .cpg-row:last-child { border-bottom: 0; }
    /* The name opens the form, and its hit area is the whole row (the row is the positioned box). */
    .cpg-open { display: block; max-width: 100%; padding: 0; overflow: hidden; border: 0; background: none; color: inherit; font: inherit; text-align: left; text-overflow: ellipsis;
      white-space: nowrap; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .cpg-open::after { content: ''; position: absolute; inset: 0; }
    .cpg-open:focus-visible { outline: none; }
    .cpg-open:focus-visible::after { outline: 2px solid var(--rose-dark); outline-offset: -2px; }
    .cpg-row .cpg-open { font-size: 13.5px; font-weight: 650; }
    .cpg-role { display: inline-block; max-width: 100%; overflow: hidden; line-height: 20px; text-overflow: ellipsis; }
    .cpg-end { display: flex; justify-content: flex-end; overflow: visible; }
    /* Above the row's stretched button, so it is its own press. */
    .cpg-mail { position: relative; z-index: 1; }
    .cpg-row .cpg-mail { color: var(--rose-dark); }
    .cpg-phone { --ios-inset: 0px; }
    .cpg-phone .ios-search { margin-bottom: 10px; }
    .cpg-cell { padding-right: 8px; }
    .cpg-cell .cpg-open { font-size: 16px; font-weight: 600; line-height: 1.3; }
    .cpg-cell .cpg-mail { color: var(--rose-dark); }
  `,
})
export class ContactsPage {
  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(ContactsApi);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /**
   * The way up, for the desk crumb and the phone's back: this list has no place in the side bar, Instellingen lists
   * it. The overview's own address for "up" (a redirect to /settings that takes this screen's place in the history):
   * /settings itself would resolve to the settings view seen last, and pushed it would loop with this screen.
   */
  readonly up = { label: 'Instellingen', url: '/settings/overzicht' };
  /** The one sentence of the empty list: what a contact is and what it does. */
  readonly about = 'De boekhouder, een transporteur of de bank: mail van hun adressen komt in Mail als één chat onder hun naam.';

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

  /** "rick@esta.nl +1": the first address with how many more; empty without one. */
  mailOf(contact: Contact): string {
    const addresses = (contact.email ?? '').split(/[\s,;]+/).filter(Boolean);
    return addresses.length > 1 ? `${addresses[0]} +${addresses.length - 1}` : addresses[0] ?? '';
  }

  /** The phone's second line: "Boekhouder · Jan Peeters · jan@kantoor.be +1". */
  whoOf(contact: Contact): string {
    return [contact.role, contact.person, this.mailOf(contact)].filter(Boolean).join(' · ');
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
