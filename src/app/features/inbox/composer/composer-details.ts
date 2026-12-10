import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, input, signal } from '@angular/core';
import type { Signal, WritableSignal } from '@angular/core';
import type { ChatSender, ChatSubject } from '../../../core/api/chat-api';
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
 * newest first, and "Nieuw onderwerp"). Drawn by MailOverlay: a 360 px popover with a pointer (rows of 40), a half sheet
 * on touch (rows of 44, "Details" and "Klaar" from the sheet). No native select: a choice opens its list in place, with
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
            <span class="mcd__chip" [title]="address"><span class="mcd__chip-text">{{ bar().nameOf(address) }}</span><button class="mcd__chip-x" type="button"
                  [attr.aria-label]="address + ' weghalen'" (click)="$event.stopPropagation(); bar().remove(row.kind, address)"><app-mail-icon name="close" [size]="12" /></button></span>
          }
          <input class="mcd__input" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" [attr.data-field]="row.kind"
                 [attr.aria-labelledby]="'mcd-' + row.kind" [class.is-wrong]="row.wrong" [placeholder]="row.list.length ? '' : row.hint" [value]="row.text"
                 (input)="typed(row.kind, $any($event.target))" (keydown)="bar().addressKey(row.kind, $event)" (blur)="bar().commit(row.kind)"
                 (paste)="bar().pasted(row.kind, $event)" />
        </span>
      </div>
    }
    @if (bar().fromOptions().length > 1) {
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
  /** The choice whose list is open in place. */
  readonly open = signal<'from' | 'subject' | null>(null);
  protected readonly String = String;

  constructor() {
    /* A popover stands above what it was opened from. MailOverlay places it once; the details grow (a chip, a list opened
       in place) and the field under them grows (the recipients line appears), so its foot is kept 8 px above its anchor. */
    let observer: ResizeObserver | null = null;
    afterNextRender(() => {
      const host = this.host.nativeElement;
      const sheet = host.closest<HTMLElement>('.mx-sheet');
      const layer = sheet?.parentElement;
      if (!sheet || !layer || sheet.dataset['mode'] !== 'popover' || typeof ResizeObserver === 'undefined') return;
      const place = (): void => {
        const anchor = this.bar().detailsAnchor();
        if (!anchor?.isConnected) return;
        const top = anchor.getBoundingClientRect().top - layer.getBoundingClientRect().top - 8 - sheet.offsetHeight;
        if (top >= 8) sheet.style.top = `${Math.round(top)}px`;
      };
      observer = new ResizeObserver(() => requestAnimationFrame(place));
      observer.observe(host);
      const anchor = this.bar().detailsAnchor();
      const shape = this.bar().fieldShape();
      if (anchor) observer.observe(anchor);
      if (shape && shape !== anchor) observer.observe(shape);
    });
    inject(DestroyRef).onDestroy(() => observer?.disconnect());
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
    const bar = this.bar();
    bar.typed(kind, field.value);
    const left = (kind === 'to' ? bar.toText : kind === 'cc' ? bar.ccText : bar.bccText)();
    if (field.value !== left) field.value = left;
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
    this.host.nativeElement.querySelector<HTMLInputElement>(`.mcd__input[data-field="${kind}"]`)?.focus();
  }
}
