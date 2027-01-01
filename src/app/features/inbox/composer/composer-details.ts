import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, effect, inject, input, signal } from '@angular/core';
import type { Signal, WritableSignal } from '@angular/core';
import { ChatApi, type ChatRecipient, type ChatSender, type ChatSubject } from '../../../core/api/chat-api';
import { validAddress } from '../inbox-model';
import { MailIcon } from '../ui/mail-icon';

type AddressField = 'to' | 'cc' | 'bcc';

/** What the details read and change on the writing bar (ChatComposer is this; a type, so the two files make no cycle). */
export interface ComposerDetailsHost {
  readonly to: Signal<string[]>;
  readonly cc: Signal<string[]>;
  readonly bcc: Signal<string[]>;
  readonly toText: WritableSignal<string>;
  readonly ccText: WritableSignal<string>;
  readonly bccText: WritableSignal<string>;
  readonly toWrong: Signal<boolean>;
  readonly ccWrong: Signal<boolean>;
  readonly bccWrong: Signal<boolean>;
  readonly toHint: Signal<string>;
  readonly canBcc: Signal<boolean>;
  readonly fromOptions: Signal<ChatSender[]>;
  readonly from: Signal<ChatSender | null>;
  readonly choices: Signal<ChatSubject[]>;
  readonly targetSubject: Signal<ChatSubject | null>;
  readonly isNew: Signal<boolean>;
  readonly chosenSubject: Signal<string>;
  typed(field: AddressField, value: string): void;
  addressKey(field: AddressField, event: KeyboardEvent): void;
  chooseAddress(field: AddressField, address: string): void;
  commit(field: AddressField): void;
  pasted(field: AddressField, event: ClipboardEvent): void;
  remove(field: AddressField, address: string): void;
  pickTarget(value: string): void;
  chooseFrom(sender: ChatSender): void;
  idOf(sender: ChatSender): string;
  nameOf(email: string): string;
  subjectOption(entry: ChatSubject): { subject: string; when: string };
  /** What the details were opened from (the recipients line, the field), and the field's shape: a popover stays above them. */
  detailsAnchor(): Element | null;
  fieldShape(): Element | null;
}

/**
 * The details of a send (round 9, web-architecture 5.2; SPEC-visual 2.22): Aan, Cc, Bcc (only through the server's
 * outbox), Van (only when the mailbox can send from more than one address) and Onderwerp (the chat's conversations,
 * newest first, and "Nieuw onderwerp"). Drawn by MailOverlay: a popover with a pointer (rows of 40), a half sheet
 * on touch (rows of 44, "Ontvangers" and "Klaar" from the sheet). No native select: a choice opens its list in place, with
 * a tick on what is chosen. The state is the writing bar's own; this only draws it.
 */
@Component({
  selector: 'app-composer-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon],
  styleUrl: './composer-details.scss',
  template: `
    @for (row of rows(); track row.kind) {
      <div class="mcd__row" (click)="focusField(row.kind)">
        <span class="mcd__label" [id]="'mcd-' + row.kind">{{ row.label }}</span>
        <span class="mcd__chips">
          @for (address of row.list; track $index) {
            <span class="mcd__chip" [title]="bar().nameOf(address)"><span class="mcd__chip-text">{{ address }}</span><button class="mcd__chip-x" type="button"
                  [attr.aria-label]="address + ' weghalen'" (click)="$event.stopPropagation(); bar().remove(row.kind, address)"><app-mail-icon name="close" [size]="12" /></button></span>
          }
          <input class="mcd__input" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" [attr.data-field]="row.kind"
                 role="combobox" aria-autocomplete="list" aria-haspopup="listbox" [attr.aria-labelledby]="'mcd-' + row.kind"
                 [attr.aria-expanded]="shown() === row.kind && !!options().length"
                 [attr.aria-controls]="shown() === row.kind && options().length ? 'mcd-options-' + row.kind : null"
                 [attr.aria-activedescendant]="shown() === row.kind && active() >= 0 ? 'mcd-choice-' + active() : null"
                 [class.is-spare]="row.list.length && !row.text && field() !== row.kind"
                 [class.is-wrong]="row.wrong && field() !== row.kind" [attr.aria-invalid]="row.wrong && field() !== row.kind"
                 [placeholder]="row.list.length ? (field() === row.kind ? 'Nog een adres' : '+') : row.hint || 'Naam of e-mailadres'" [value]="row.text"
                 (focus)="begin(row.kind)" (input)="typed(row.kind, $any($event.target))" (keydown)="key(row.kind, $event)" (blur)="leave(row.kind)"
                 (paste)="bar().pasted(row.kind, $event)" />
        </span>
      </div>
      @if (shown() === row.kind) {
        <div class="mcd__results">
          @if (options().length) {
            <div class="mcd__results-head">
              <strong>{{ row.text.trim() ? 'Gevonden adressen' : 'Suggesties' }}</strong>
              <span class="mcd__keys">↑ ↓ kiezen · Enter toevoegen</span>
            </div>
            <div class="mcd__options" [id]="'mcd-options-' + row.kind" role="listbox" [attr.aria-label]="'Suggesties voor ' + row.label">
              @for (person of options(); track person.email; let i = $index) {
                <button class="mcd__result" type="button" role="option" tabindex="-1" [id]="'mcd-choice-' + i"
                        [attr.aria-selected]="active() === i" (click)="select(row.kind, person)">
                  <span class="mcd__result-text">
                    @if (person.name && person.name !== person.email) { <b>{{ person.name }}</b> }
                    <span>{{ person.email }}</span>
                  </span>
                  <span class="mcd__origin">{{ source(person) }}</span>
                  <app-mail-icon name="plus" [size]="16" />
                </button>
              }
            </div>
          } @else if (row.text.trim() && row.wrong) {
            <div class="mcd__help" role="status">{{ loading() ? 'Adressen zoeken…' : failed() ? 'Zoeken lukt even niet. Je kunt zelf een adres typen.' : 'Geen suggesties. Typ het volledige adres.' }}</div>
          }
        </div>
      }
    }
    @if (!embedded() && bar().fromOptions().length > 1) {
      <button class="mcd__row mcd__pick" type="button" [attr.aria-expanded]="open() === 'from'" (click)="toggle('from')">
        <span class="mcd__label">Van</span><span class="mcd__value">{{ bar().from()?.email }}</span>
        <app-mail-icon class="mcd__chev" [name]="open() === 'from' ? 'up' : 'down'" [size]="16" />
      </button>
      @if (open() === 'from') {
        <div class="mcd__list" role="listbox" aria-label="Van">
          @for (sender of bar().fromOptions(); track bar().idOf(sender)) {
            @let on = bar().from() === sender;
            <button class="mcd__option" type="button" role="option" [attr.aria-selected]="on" (click)="bar().chooseFrom(sender); open.set(null)">
              <span class="mcd__option-text">{{ sender.email }}</span>@if (on) { <app-mail-icon class="mcd__tick" name="check" [size]="18" /> }</button>
          }
        </div>
      }
    }
    <button class="mcd__row mcd__pick" type="button" [attr.aria-expanded]="open() === 'subject'" (click)="toggle('subject')">
      <span class="mcd__label">Onderwerp</span><span class="mcd__value">{{ bar().chosenSubject() }}</span>
      <app-mail-icon class="mcd__chev" [name]="open() === 'subject' ? 'up' : 'down'" [size]="16" />
    </button>
    @if (open() === 'subject') {
      <div class="mcd__list" role="listbox" aria-label="Onderwerp">
        @for (entry of bar().choices(); track entry.threadId) {
          @let on = bar().targetSubject()?.threadId === entry.threadId;
          @let option = bar().subjectOption(entry);
          <button class="mcd__option" type="button" role="option" [attr.aria-selected]="on" (click)="choose(String(entry.threadId))">
            <span class="mcd__option-text">{{ option.subject }}</span><span class="mcd__when">{{ option.when }}</span>
            @if (on) { <app-mail-icon class="mcd__tick" name="check" [size]="18" /> }</button>
        }
        <button class="mcd__option" type="button" role="option" [attr.aria-selected]="bar().isNew()" (click)="choose('new')">
          <span class="mcd__option-text">Nieuw onderwerp</span>@if (bar().isNew()) { <app-mail-icon class="mcd__tick" name="check" [size]="18" /> }</button>
      </div>
    }
  `,
})
export class ComposerDetails {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly bar = input.required<ComposerDetailsHost>();
  readonly embedded = input(false);
  /** The choice whose list is open in place. */
  readonly open = signal<'from' | 'subject' | null>(null);
  protected readonly String = String;
  private readonly api = inject(ChatApi);
  readonly field = signal<AddressField | null>(null);
  private readonly hidden = signal(false);
  readonly shown = computed(() => this.hidden() ? null : this.field());
  readonly loading = signal(false);
  readonly failed = signal(false);
  private readonly selected = signal(-1);
  private readonly request = computed(() => {
    const field = this.shown();
    if (!field) return null;
    const bar = this.bar();
    const text = (field === 'to' ? bar.toText : field === 'cc' ? bar.ccText : bar.bccText)().trim();
    const primary = field !== 'to' && bar.to().length === 1 ? bar.to()[0] : undefined;
    return { text, thread: bar.targetSubject()?.threadId, to: primary };
  });
  private readonly response = signal<{ request: {text: string; thread?: number; to?: string}; people: ChatRecipient[] } | null>(null);
  readonly options = computed(() => {
    const answer = this.response();
    if (!answer || answer.request !== this.request()) return [];
    const bar = this.bar();
    const used = new Set([...bar.to(), ...bar.cc(), ...bar.bcc(), bar.from()?.email ?? ''].map((value) => value.toLowerCase()));
    return answer.people.filter((person) => {
      const address = person.email?.trim().toLowerCase();
      if (!address || used.has(address) || !validAddress(address)) return false;
      used.add(address);
      return true;
    });
  });
  readonly active = computed(() => Math.min(this.options().length - 1, this.selected()));

  constructor() {
    effect((cleanup) => {
      const request = this.request();
      this.selected.set(-1);
      this.failed.set(false);
      this.loading.set(!!request);
      if (!request) return;
      let current = true;
      const timer = setTimeout(async () => {
        try {
          const people = await this.api.recipients(request.text, true, request.thread, request.to);
          if (current) this.response.set({ request, people });
        } catch {
          if (current) this.failed.set(true);
        } finally {
          if (current) {
            this.loading.set(false);
            requestAnimationFrame(() => this.reveal());
          }
        }
      }, request.text ? 160 : 0);
      cleanup(() => { current = false; clearTimeout(timer); });
    });
    /* A popover stands above what it was opened from. MailOverlay places it once; the details grow (a chip, a list opened
       in place) and the field under them grows (the recipients line appears), so its foot is kept 8 px above its anchor. */
    let observer: ResizeObserver | null = null;
    const controller = new AbortController();
    afterNextRender(() => {
      const host = this.host.nativeElement;
      const sheet = host.closest<HTMLElement>('.mx-sheet');
      const layer = sheet?.parentElement;
      // Blurring collapses the choices. Keep buttons (including Klaar) under the pointer until click.
      sheet?.addEventListener('pointerdown', (event) => {
        if (this.field() && event.target instanceof Element && event.target.closest('button')) event.preventDefault();
      }, { capture: true, signal: controller.signal });
      if (!sheet || !layer || sheet.dataset['mode'] !== 'popover' || typeof ResizeObserver === 'undefined') return;
      const place = (): void => {
        const anchor = this.bar().detailsAnchor();
        if (!anchor?.isConnected) return;
        const top = anchor.getBoundingClientRect().top - layer.getBoundingClientRect().top - 8 - sheet.offsetHeight;
        sheet.style.top = `${Math.max(8, Math.round(top))}px`;
      };
      observer = new ResizeObserver(() => requestAnimationFrame(place));
      observer.observe(host);
      const anchor = this.bar().detailsAnchor();
      const shape = this.bar().fieldShape();
      if (anchor) observer.observe(anchor);
      if (shape && shape !== anchor) observer.observe(shape);
    });
    inject(DestroyRef).onDestroy(() => {
      controller.abort();
      observer?.disconnect();
    });
  }

  readonly rows = computed(() => {
    const bar = this.bar();
    const rows: { kind: AddressField; label: string; list: string[]; text: string; wrong: boolean; hint: string }[] = [
      { kind: 'to', label: 'Aan', list: bar.to(), text: bar.toText(), wrong: bar.toWrong(), hint: bar.toHint() },
      { kind: 'cc', label: 'Cc', list: bar.cc(), text: bar.ccText(), wrong: bar.ccWrong(), hint: '' },
    ];
    if (bar.canBcc() || bar.bcc().length) rows.push({ kind: 'bcc', label: 'Bcc', list: bar.bcc(), text: bar.bccText(), wrong: bar.bccWrong(), hint: '' });
    return rows;
  });

  /**
   * A change in an address field. An address that came in one piece (a keyboard's suggestion, dictation, autofill)
   * becomes a chip while the field's text stays '' → '': the binding sees no change, so the field is set here to what
   * is left of it.
   */
  typed(kind: AddressField, field: HTMLInputElement): void {
    this.hidden.set(false);
    const bar = this.bar();
    bar.typed(kind, field.value);
    const left = (kind === 'to' ? bar.toText : kind === 'cc' ? bar.ccText : bar.bccText)();
    if (field.value !== left) field.value = left;
  }

  source(person: ChatRecipient): string {
    if (person.source === 'THREAD') return 'Dit gesprek';
    if (person.source === 'RELATED') return 'Zelfde relatie';
    if (person.source === 'SENT') return 'Eerder gemaild';
    return person.party ? 'ERP' : 'Recent';
  }

  begin(kind: AddressField): void {
    this.open.set(null);
    this.field.set(kind);
    this.hidden.set(false);
  }

  leave(kind: AddressField): void {
    this.bar().commit(kind);
    if (this.field() === kind) this.field.set(null);
  }

  select(kind: AddressField, person: ChatRecipient): void {
    if (!person.email || !this.options().includes(person)) return;
    this.bar().chooseAddress(kind, person.email);
    this.selected.set(-1);
    this.focusField(kind);
    this.hidden.set(true);
  }

  key(kind: AddressField, event: KeyboardEvent): void {
    if (event.isComposing) return;
    const entries = this.options();
    if (event.key === 'Escape' && this.shown()) {
      event.preventDefault();
      event.stopPropagation();
      this.hidden.set(true);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.hidden.set(false);
      if (!entries.length) return;
      const i = this.active();
      const down = event.key === 'ArrowDown';
      this.selected.set(i < 0 ? (down ? 0 : entries.length - 1) : (i + (down ? 1 : -1) + entries.length) % entries.length);
      requestAnimationFrame(() => this.reveal());
      return;
    }
    if (event.key === 'Enter' && entries.length) {
      const text = this.request()?.text ?? '';
      if (this.active() >= 0 || (text && !validAddress(text))) {
        event.preventDefault();
        event.stopPropagation();
        // A partial company name may match several departments. Only commit an unambiguous or highlighted address.
        if (this.active() < 0 && entries.length > 1) this.selected.set(0);
        else this.select(kind, entries[Math.max(this.active(), 0)]);
        return;
      }
    }
    this.bar().addressKey(kind, event);
  }

  private reveal(): void {
    const host = this.host.nativeElement;
    if (!host.isConnected || !this.shown()) return;
    const node = host.querySelector<HTMLElement>('#mcd-choice-' + Math.max(this.active(), 0));
    const input = host.querySelector<HTMLElement>('.mcd__input:focus');
    const body = host.closest<HTMLElement>('.mx-sheet__body');
    if (!input || !body) return;
    node?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // The soft keyboard can leave room for just the field and the first suggestion.
    const delta = input.getBoundingClientRect().top - body.getBoundingClientRect().top;
    if (delta < 0) body.scrollTop += delta - 6;
  }

  toggle(which: 'from' | 'subject'): void {
    this.open.update((open) => (open === which ? null : which));
  }

  choose(value: string): void {
    this.open.set(null);
    this.bar().pickTarget(value);
  }

  /** A press on an address row puts the cursor in its field. */
  focusField(kind: AddressField): void {
    const input = this.host.nativeElement.querySelector<HTMLInputElement>(`.mcd__input[data-field="${kind}"]`);
    if (document.activeElement === input) this.hidden.set(false);
    else input?.focus();
  }
}
