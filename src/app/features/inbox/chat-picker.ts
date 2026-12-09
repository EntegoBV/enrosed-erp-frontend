import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, inject, output, signal,
} from '@angular/core';
import { ChatApi, chatKeyOfAddress, chatKeyOfParty, type ChatKey, type ChatRecipient } from '../../core/api/chat-api';
import type { Contact, ContactInput } from '../../core/api/contacts-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { Sheet } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { InboxAvatar } from './inbox-avatar';
import { searchWords, validAddress } from './inbox-model';
import { KeyboardFit } from './keyboard-fit';

/**
 * Someone chosen to write to: the chat to open, and the name to show until the chat says its own. `to`: the address
 * that was typed, when it is one of a relation's (that relation's chat opens, and the mail goes to this address).
 */
export interface PickedChat {
  key: ChatKey;
  name: string;
  to?: string | null;
}

/** One line of the picker: a person, the address that was typed, or the way to a new contact. */
type PickOption =
  | { kind: 'person'; id: string; person: ChatRecipient }
  | { kind: 'address'; id: string; address: string }
  | { kind: 'contact'; id: string };

/**
 * "Nieuw bericht" (round 7; Emre: "nieuwe mail is raar, doe gelijk iMessage/WhatsApp"): no form up front, only the
 * question to whom. A search field with the cursor in it, the newest chats under "Recent" until something is typed,
 * then the people the server finds by name or address (relations of every kind, contacts, addresses seen in mail).
 * An address nobody knows can be written to as it is ("Nieuw adres"), and "Nieuw contact" makes the accountant or
 * the carrier a contact first. Choosing someone answers `picked`; the shell opens that chat with the cursor in its
 * writing bar. A sheet on a phone, a dialog on a desk; arrows and Enter work from the field.
 * While the keyboard stands (round 8, P28; keyboard-fit.ts) the card keeps above it: the field on top, the people
 * scrolling under it; in a short visible height the picker takes the whole screen, as Messages' new message does
 * (never across the open Duo's hinge: there the card keeps its column).
 * Rules below, all under app-chat-picker (encapsulation off, like the other mail screens).
 */
@Component({
  selector: 'app-chat-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [Icon, Sheet, InboxAvatar, ContactSheet, KeyboardFit],
  template: `
    @let desk = desktop.active();
    <app-sheet title="Nieuw bericht" [variant]="desk ? 'default' : 'ios'" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="cpk" [class.cpk--phone]="!desk" appKeyboardFit>
        <!-- The clear button keeps the cursor in the field (a phone keeps its keyboard), and is 44 px to press. -->
        @if (desk) {
          <div class="wk-search cpk__search">
            <app-icon name="search" [size]="16" />
            <input #field type="search" autofocus autocomplete="off" spellcheck="false" placeholder="Naam of e-mailadres" aria-label="Aan wie" aria-controls="cpk-list"
                   [attr.aria-activedescendant]="highlight() ? 'cpk-' + active() : null" [value]="query()" (input)="search($any($event.target).value)" (keydown)="onKey($event)" />
            <button class="wk-search__clear" type="button" aria-label="Zoekopdracht wissen" (pointerdown)="$event.preventDefault()" (click)="clear(field)">
              <app-icon name="close" [size]="14" /></button>
          </div>
        } @else {
          <div class="ios-search cpk__search">
            <div class="ios-search__field">
              <app-icon name="search" [size]="17" />
              <input #field type="search" autofocus autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" placeholder="Naam of e-mailadres"
                     aria-label="Aan wie" aria-controls="cpk-list" [attr.aria-activedescendant]="highlight() ? 'cpk-' + active() : null" [value]="query()"
                     (input)="search($any($event.target).value)" (keydown)="onKey($event)" />
              @if (query()) {
                <button class="ios-search__clear" type="button" aria-label="Zoekopdracht wissen" (pointerdown)="$event.preventDefault()" (click)="clear(field)">
                  <app-icon name="close" [size]="16" /></button>
              }
            </div>
          </div>
        }
        <div class="cpk__list" id="cpk-list" [attr.aria-busy]="loading()">
          @if (failed()) { <p class="cpk__note" role="alert">Zoeken is niet gelukt.</p> }
          @else if (!asked()) { @if (people().length) { <p class="cpk__label">Recent</p> } }
          @else if (!people().length && !newAddress()) { <p class="cpk__note">Niemand gevonden</p> }
          <!-- The line Enter takes stands highlighted (on a phone once something is typed); Enter takes no other. -->
          <div class="cpk__group" role="listbox" aria-label="Aan wie">
            @for (option of options(); track option.id; let index = $index) {
              <button class="cpk__row" type="button" role="option" [id]="'cpk-' + index" [class.is-active]="highlight() && index === active()"
                      [attr.aria-selected]="highlight() && index === active()" [attr.aria-haspopup]="option.kind === 'contact' ? 'dialog' : null" (click)="choose(option)">
                @switch (option.kind) {
                  @case ('person') {
                    <app-inbox-avatar [name]="option.person.name" [party]="option.person.party?.type ?? null" [size]="desk ? 36 : 44" />
                    <span class="cpk__text"><span class="cpk__name">{{ option.person.name }}</span>
                      @if (metaOf(option.person); as meta) { <span class="cpk__meta">{{ meta }}</span> }</span>
                  }
                  @case ('address') {
                    <span class="cpk__tile" aria-hidden="true"><app-icon name="mail" [size]="desk ? 17 : 20" /></span>
                    <span class="cpk__text"><span class="cpk__name">Nieuw adres</span><span class="cpk__meta">{{ option.address }}</span></span>
                  }
                  @case ('contact') {
                    <span class="cpk__tile" aria-hidden="true"><app-icon name="plus" [size]="desk ? 17 : 20" /></span>
                    <span class="cpk__text"><span class="cpk__name">Nieuw contact</span></span>
                  }
                }
              </button>
            }
          </div>
        </div>
      </div>
    </app-sheet>

    <!-- The contact form beside the picker, never inside its sheet (the kit's trap rule); the picker waits under it. -->
    @if (contactStart(); as start) {
      @defer (on immediate) {
        <app-contact-sheet [prefill]="start" (saved)="contactSaved($event)" (closed)="contactStart.set(null)" />
      }
    }
  `,
  styles: `
    app-chat-picker{display:contents}
    app-chat-picker .cpk{display:flex;flex-direction:column;gap:10px;min-width:0}
    app-chat-picker .cpk .cpk__search{width:100%}
    app-chat-picker .cpk .wk-search input{height:38px;border-radius:10px;font-size:14px}
    /* The list keeps one height, so the dialog does not jump while the answers come and the field stays where it is. */
    app-chat-picker .cpk__list{height:min(52dvh,440px);margin:0 -8px;overflow-y:auto;overscroll-behavior:contain}
    app-chat-picker .cpk__label{margin:4px 8px;color:var(--muted);font-size:11.5px;font-weight:720;letter-spacing:.03em;text-transform:uppercase}
    app-chat-picker .cpk__note{margin:10px 8px;color:var(--muted);font-size:13px}
    app-chat-picker .cpk__row{position:relative;display:flex;align-items:center;gap:12px;width:100%;min-width:0;padding:8px;border:0;border-radius:10px;background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}
    app-chat-picker .cpk__row:focus-visible{outline:2px solid var(--rose);outline-offset:-2px}
    app-chat-picker .cpk__row.is-active{background:var(--rose-soft)}
    @media (hover:hover){app-chat-picker .cpk__row:not(.is-active):hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}}
    /* One clear button: the field's own, not the browser's beside it. */
    app-chat-picker .cpk__search input::-webkit-search-cancel-button{display:none;-webkit-appearance:none;appearance:none}
    app-chat-picker .cpk__search .ios-search__clear::after{content:'';position:absolute;inset:-6px}
    app-chat-picker .cpk__text{display:grid;flex:1;gap:1px;min-width:0}
    app-chat-picker .cpk__name{overflow:hidden;font-size:14px;font-weight:620;line-height:1.3;text-overflow:ellipsis;white-space:nowrap}
    app-chat-picker .cpk__meta{overflow:hidden;color:var(--muted);font-size:12.5px;line-height:1.3;text-overflow:ellipsis;white-space:nowrap}
    app-chat-picker .cpk__tile{display:grid;flex:none;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--rose-soft);color:var(--rose-dark)}
    /* Phone: the kit's sheet has no side padding of its own; the people stand in one inset group of 60 px rows. The
       list is as tall as the sheet can be, so the field sits high on the screen, clear of the keyboard. */
    app-chat-picker .cpk--phone{gap:8px;padding:0 var(--ios-inset,16px)}
    app-chat-picker .cpk--phone .cpk__list{height:min(calc(92dvh - 170px - var(--safe-b,0px)),calc(100dvh - var(--safe-t,0px) - var(--safe-b,0px) - 200px));min-height:120px;margin:0}
    app-chat-picker .cpk--phone .cpk__group{overflow:hidden;border-radius:var(--ios-radius,22px);background:var(--surface)}
    app-chat-picker .cpk--phone .cpk__row{min-height:60px;padding:8px 14px 8px 12px;border-radius:0}
    app-chat-picker .cpk--phone .cpk__row+.cpk__row::before{content:'';position:absolute;top:0;right:0;left:68px;height:.5px;background:var(--ios-sep)}
    app-chat-picker .cpk--phone .cpk__row:active{background:color-mix(in srgb,var(--ink) 6%,var(--surface))}
    app-chat-picker .cpk--phone .cpk__name{font-size:16.5px;font-weight:600}
    app-chat-picker .cpk--phone .cpk__meta{font-size:14px}
    app-chat-picker .cpk--phone .cpk__tile{width:44px;height:44px}
    app-chat-picker .cpk--phone .cpk__label{margin:10px 16px 6px;font-size:13px;font-weight:600;letter-spacing:.02em}
    app-chat-picker .cpk--phone .cpk__note{margin:12px 16px;font-size:15px}
    /* The field is 44 px tall (P19); its clear button 44 px to press. */
    app-chat-picker .cpk--phone .ios-search input{height:44px}
    /* Above the keyboard (keyboard-fit.ts): the card stands from the top of what is visible, never under the keyboard; the
       field stays on top and the people scroll under it. !important: a keyboard is a passing state over every pose's own
       placement (the Duo's columns keep their sides). */
    app-chat-picker .overlay.is-kb{align-items:flex-start !important;padding-top:calc(var(--kb-vv-top,0px) + var(--safe-t,0px) + 6px) !important}
    /* The native title and items stand aside while a sheet is open (the contract's overlay): a strip pose starts at 24 pt. */
    :root[data-host][data-host-strip] app-chat-picker .overlay.is-kb{--safe-t:24px}
    app-chat-picker .overlay.is-kb>.sheet{max-height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px) - 12px) !important}
    app-chat-picker .overlay.is-kb .sheet--ios .sheet__head{min-height:44px;padding-block:0}
    app-chat-picker .overlay.is-kb .sheet__body{display:flex;flex-direction:column;min-height:0;overflow:hidden;padding-top:0;padding-bottom:4px}
    app-chat-picker .overlay.is-kb .cpk{flex:1;min-height:0}
    app-chat-picker .overlay.is-kb .cpk>*{flex:none}
    app-chat-picker .overlay.is-kb .cpk .cpk__list{flex:1 1 auto;height:auto;min-height:0}
    /* A short visible height (not on the open Duo's two pages, where the card keeps its column): the whole screen. */
    :root:not([data-duo-open='side']) app-chat-picker .overlay.is-kb.is-kb-short{padding:calc(var(--kb-vv-top,0px) + var(--safe-t,0px)) env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px) !important}
    :root:not([data-duo-open='side']) app-chat-picker .overlay.is-kb.is-kb-short>.sheet{width:100%;max-width:none !important;height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px));max-height:none !important;border-radius:0 !important}
  `,
})
export class ChatPicker {
  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(ChatApi);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly picked = output<PickedChat>();
  readonly closed = output<void>();

  readonly query = signal('');
  /** The people shown, and the words they were asked with ('' for the newest chats). */
  readonly people = signal<ChatRecipient[]>([]);
  readonly asked = signal('');
  readonly loading = signal(true);
  readonly failed = signal(false);
  /** What a new contact starts with; null while its form is closed. */
  readonly contactStart = signal<Partial<ContactInput> | null>(null);

  /** A typed address that none of the people shown has: it can be written to as it is. */
  readonly newAddress = computed(() => {
    const typed = this.query().trim().toLocaleLowerCase('en');
    return validAddress(typed) && !this.people().some((person) => person.email?.toLocaleLowerCase('en') === typed) ? typed : null;
  });
  readonly options = computed<PickOption[]>(() => {
    const options: PickOption[] = this.people().map((person) => ({ kind: 'person', id: `p:${person.key}`, person }));
    const address = this.newAddress();
    if (address) options.push({ kind: 'address', id: 'address', address });
    options.push({ kind: 'contact', id: 'contact' });
    return options;
  });
  /** The line Enter chooses: where the arrows went, else the first one (a typed new address rather than someone who looks like it). */
  private readonly moved = signal<number | null>(null);
  readonly active = computed(() => Math.min(this.options().length - 1, this.moved() ?? (this.newAddress() ? this.people().length : 0)));
  /** Whether that line stands highlighted: always on a desk; on a phone once something is typed or an arrow was used. */
  readonly highlight = computed(() => this.desktop.active() || this.query().trim() !== '' || this.moved() !== null);

  private version = 0;
  /** The words of the newest question to the server, answered or not. */
  private asking: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  /** The line that stands highlighted on screen as last drawn: Enter takes only a line that was drawn. */
  private shownId: string | null = null;
  /**
   * The words an Enter was pressed for while their answer was still on its way (a fast typist's "ines⏎"): it acts
   * once that answer is on screen, on the line it puts first. Typing on, an arrow or a failed answer lets go of it.
   */
  private readonly enterFor = signal<string | null>(null);

  constructor() {
    void this.load('');
    /* After each render: which line the screen shows highlighted. An Enter that waits for the words of the lines now
       drawn takes the highlighted one after one painted frame, so the line it takes has been on screen. */
    afterRenderEffect(() => {
      const id = this.highlight() ? this.options()[this.active()]?.id ?? null : null;
      this.shownId = id;
      const words = this.enterFor();
      if (words === null || id === null || !this.answered(words)) return;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (this.destroyed || this.enterFor() !== words || this.shownId !== id || !this.answered(words)) return;
        this.enterFor.set(null);
        const option = this.options()[this.active()];
        if (option?.id === id) this.choose(option);
      }));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
    });
  }

  search(value: string): void {
    this.query.set(value);
    this.moved.set(null);
    clearTimeout(this.timer);
    const words = searchWords(value);
    /* An Enter that waited was meant for the words before these. */
    if (this.enterFor() !== null && this.enterFor() !== words) this.enterFor.set(null);
    if (words === this.asking) return;
    this.timer = setTimeout(() => void this.load(words), words ? 200 : 0);
  }

  /** The people for these words; the ones shown stay until the answer is in. */
  private async load(words: string): Promise<void> {
    const version = ++this.version;
    this.asking = words;
    this.loading.set(true);
    try {
      const found = await this.api.recipients(words);
      if (version !== this.version || this.destroyed) return;
      const seen = new Set<ChatKey>();
      this.people.set(found.filter((person) => !seen.has(person.key) && !!seen.add(person.key)));
      this.asked.set(words);
      this.failed.set(false);
    } catch {
      if (version !== this.version || this.destroyed) return;
      /* The same words may be asked again: the next keystroke tries anew. An Enter that waited for them takes nothing. */
      this.asking = null;
      this.people.set([]);
      this.asked.set(words);
      this.failed.set(true);
      this.enterFor.set(null);
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  /**
   * Arrows walk the lines from the field, Enter chooses the highlighted one: at once when the lines on screen are the
   * answer for what is in the field. While that answer is still on its way, the Enter waits for it and then takes the
   * line it puts first (see enterFor), never a line of other words. An Enter after the arrows went over lines of other
   * words takes nothing: the line it pointed at is not there any more. The typed address itself needs no answer: its
   * line is what was just typed.
   */
  onKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.enterFor.set(null);
      const count = this.options().length;
      this.moved.set((this.active() + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
      afterNextRender(() => this.host.nativeElement.querySelector('.cpk__row.is-active')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = this.options()[this.active()];
      if (!option || !this.highlight()) return;
      if (option.kind === 'address') {
        this.choose(option);
        return;
      }
      const words = searchWords(this.query());
      if (this.answered(words) && option.id === this.shownId) {
        this.enterFor.set(null);
        this.choose(option);
      } else if (words && this.moved() === null) {
        this.enterFor.set(words);
      }
    }
  }

  /** Whether the lines are the answer for these words, and the field still holds them. */
  private answered(words: string): boolean {
    return !this.loading() && !this.failed() && this.asked() === words && searchWords(this.query()) === words;
  }

  /** Empties the field and keeps the cursor in it. */
  clear(field: HTMLInputElement): void {
    this.search('');
    field.focus();
  }

  choose(option: PickOption): void {
    if (option.kind === 'person') {
      /* An address was typed and this relation is its owner: the mail goes to that address, not to whoever the chat last wrote with. */
      const person = option.person;
      const to = this.asked().includes('@') && person.party && person.email ? person.email.toLocaleLowerCase('en') : null;
      this.picked.emit({ key: person.key, name: person.name, to });
    } else if (option.kind === 'address') {
      this.picked.emit({ key: chatKeyOfAddress(option.address), name: option.address });
    } else {
      /* What was typed fills the form: an address as the address, anything else as the name. */
      const typed = this.query().trim();
      this.contactStart.set(validAddress(typed) ? { email: typed.toLocaleLowerCase('en') } : typed ? { name: typed } : {});
    }
  }

  /** The contact was made: its chat opens to write the first mail. */
  contactSaved(contact: Contact): void {
    this.contactStart.set(null);
    this.picked.emit({ key: chatKeyOfParty('CONTACT', contact.id), name: contact.name });
  }

  /** The quiet line under a name: what they are to us, and the address a first mail goes to. */
  metaOf(person: ChatRecipient): string {
    const address = person.email ? (person.email === person.name ? null : person.email) : 'geen e-mailadres';
    return [person.meta, address].filter(Boolean).join(' · ');
  }
}
