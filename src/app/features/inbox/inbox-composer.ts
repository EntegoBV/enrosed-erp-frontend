import {
  ChangeDetectionStrategy, Component, ElementRef, Injectable, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import {
  InboxApi, type InboxMailbox, type InboxParty, type InboxThreadDetail,
} from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { formatBytes } from '../../shared/format-bytes';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { MAX_ATTACHMENT_BYTES, parseAddresses, validAddress } from './inbox-model';

/** What someone was writing: kept while they look at another conversation, gone once it is sent. */
interface Draft { to: string[]; cc: string[]; ccOpen: boolean; subject: string; body: string; mailboxId: number | null }

/** Unsent text per conversation, for as long as the app stays open. Files are not kept: a File cannot outlive its picker. */
@Injectable({ providedIn: 'root' })
export class InboxDrafts {
  private readonly drafts = new Map<string, Draft>();
  get(key: string): Draft | null { return this.drafts.get(key) ?? null; }
  set(key: string, draft: Draft): void { this.drafts.set(key, draft); }
  clear(key: string): void { this.drafts.delete(key); }
  /** True when something was typed for this key. */
  has(key: string): boolean { return !!this.drafts.get(key)?.body.trim(); }
}

/**
 * Writing a mail: a reply inside a conversation (thread set) or a new one (thread null; a party ties it to a
 * customer at once). Plain text only: the server adds the mailbox's signature and, for a reply, the quoted mail.
 * Recipients are chips: a comma, a space, Enter or leaving the field turns what was typed into one, and a pasted
 * list becomes several. The body grows with the text. Files come from the picker or, on a desk, by dropping them
 * on the form. The host decides where the buttons stand: inline they are in the form's own foot, in a sheet the
 * host draws them in the sheet's foot and calls send(). Under a chat ('chat') the form rests as one line, like the
 * writing bar of a messenger, and grows into the full form (recipients, files, Versturen) as soon as it has the
 * focus or holds text; it falls back to the line when it is left empty.
 */
@Component({
  selector: 'app-inbox-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: {
    '[class.is-sheet]': "variant() === 'sheet'", '[class.is-chat]': "variant() === 'chat'", '[class.is-resting]': 'resting()', '[class.is-drop]': 'dropping()',
  },
  template: `
    <form class="ibx-c" novalidate (submit)="$event.preventDefault(); send()" (dragover)="dragOver($event)" (dragleave)="dropping.set(false)" (drop)="drop($event)"
          (focusin)="focused.set(true)" (focusout)="focusLeft($event)">
      @if (!thread() && senders().length > 1) {
        <label class="ibx-c__row">
          <span class="ibx-c__label">Van</span>
          <select class="ibx-c__plain" [value]="mailboxId() ?? ''" (change)="mailboxId.set(+$any($event.target).value)">
            @for (box of senders(); track box.id) { <option [value]="box.id" [selected]="box.id === mailboxId()">{{ box.email }}</option> }
          </select>
        </label>
      }
      <div class="ibx-c__row" (click)="toField.focus()">
        <span class="ibx-c__label">Aan</span>
        <span class="ibx-c__chips">
          @for (address of to(); track address) {
            <span class="ibx-c__chip">{{ address }}<button type="button" [attr.aria-label]="address + ' weghalen'" (click)="$event.stopPropagation(); remove('to', address)">×</button></span>
          }
          <input #toField class="ibx-c__plain ibx-c__address" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"
                 aria-label="Aan" [class.is-wrong]="toWrong()" [value]="toText()" (input)="typed('to', $any($event.target).value)"
                 (keydown)="addressKey('to', $event)" (blur)="commit('to')" (paste)="pasted('to', $event)" />
        </span>
        @if (!ccOpen()) { <button class="ibx-c__link" type="button" (click)="$event.stopPropagation(); openCc()">Cc</button> }
      </div>
      @if (ccOpen()) {
        <div class="ibx-c__row" (click)="ccField.focus()">
          <span class="ibx-c__label">Cc</span>
          <span class="ibx-c__chips">
            @for (address of cc(); track address) {
              <span class="ibx-c__chip">{{ address }}<button type="button" [attr.aria-label]="address + ' weghalen'" (click)="$event.stopPropagation(); remove('cc', address)">×</button></span>
            }
            <input #ccField class="ibx-c__plain ibx-c__address" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"
                   aria-label="Cc" [class.is-wrong]="ccWrong()" [value]="ccText()" (input)="typed('cc', $any($event.target).value)"
                   (keydown)="addressKey('cc', $event)" (blur)="commit('cc')" (paste)="pasted('cc', $event)" />
          </span>
        </div>
      }
      @if (!thread()) {
        <label class="ibx-c__row">
          <span class="ibx-c__label">Onderwerp</span>
          <input class="ibx-c__plain" type="text" maxlength="250" autocomplete="off" [value]="subject()" (input)="subject.set($any($event.target).value)" />
        </label>
      }
      <textarea #bodyField class="ibx-c__body" rows="3" [attr.aria-label]="thread() ? 'Je antwoord' : 'Je bericht'"
                [placeholder]="placeholder() || (thread() ? 'Schrijf je antwoord' : 'Schrijf je bericht')" [value]="body()"
                (input)="bodyTyped($any($event.target))" (keydown)="bodyKey($event)"></textarea>
      @if (files().length) {
        <ul class="ibx-c__files" aria-label="Bijlagen">
          @for (file of files(); track $index) {
            <li class="ibx-c__file"><app-icon name="clip" [size]="14" /><span class="ibx-c__file-name">{{ file.name }}</span>
              <span class="ibx-c__file-size">{{ bytes(file.size) }}</span>
              <button type="button" [attr.aria-label]="file.name + ' weghalen'" (click)="removeFile($index)">×</button></li>
          }
        </ul>
      }
      <div class="ibx-c__foot">
        <button class="ibx-c__attach" type="button" aria-label="Bijlage toevoegen" (click)="picker.click()"><app-icon name="clip" [size]="17" /><span>Bijlage</span></button>
        <input #picker type="file" multiple hidden (change)="picked($any($event.target))" />
        @if (templates()) {
          <button class="ibx-c__attach ibx-c__template" type="button" aria-haspopup="menu" aria-label="Sjabloon kiezen" (click)="template.emit($event)">
            <app-icon name="book" [size]="17" /><span>Sjabloon</span></button>
        }
        @if (variant() !== 'sheet') {
          <span class="ibx-c__space"></span>
          @if (variant() === 'inline') { <button class="wk-btn wk-btn--ghost" type="button" [disabled]="sending()" (click)="cancelled.emit()">Annuleren</button> }
          <button class="wk-btn wk-btn--primary ibx-c__send" type="submit" [disabled]="!canSend()" title="Versturen (⌘ Enter)" aria-label="Versturen">
            <app-icon name="send" [size]="15" /><span>{{ sending() ? 'Versturen…' : 'Versturen' }}</span></button>
        }
      </div>
    </form>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .ibx-c { display: grid; min-width: 0; border: 1px solid var(--line-strong); border-radius: 14px; background: var(--surface); box-shadow: 0 1px 2px rgb(26 22 20 / 5%);
      transition: border-color var(--dur-1, 120ms), box-shadow var(--dur-1, 120ms); }
    .ibx-c:focus-within { border-color: var(--rose); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 16%, transparent); }
    :host(.is-drop) .ibx-c { border-color: var(--rose); border-style: dashed; background: var(--rose-soft); }
    .ibx-c__row { display: flex; align-items: flex-start; gap: 10px; min-width: 0; padding: 7px 12px; border-bottom: 1px solid var(--line); cursor: text; }
    .ibx-c__label { flex: none; min-width: 26px; padding-top: 5px; color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .ibx-c__chips { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 5px; min-width: 0; }
    .ibx-c__chip { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; height: 26px; padding: 0 3px 0 10px; border-radius: 999px;
      background: color-mix(in srgb, var(--ink) 6%, var(--surface)); color: var(--ink); font-size: 12.5px; font-weight: 600; overflow-wrap: anywhere; }
    .ibx-c__chip button, .ibx-c__file button { display: grid; flex: none; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%;
      background: transparent; color: var(--muted); font: inherit; font-size: 16px; line-height: 1; cursor: pointer; }
    .ibx-c__plain { flex: 1; min-width: 0; height: 28px; padding: 0; border: 0; background: transparent; color: var(--ink); font: inherit; font-size: 13.5px; outline: none; }
    .ibx-c__address { flex: 1 1 64px; min-width: 64px; }
    .ibx-c__address.is-wrong { color: var(--danger); }
    select.ibx-c__plain { cursor: pointer; }
    .ibx-c__link { flex: none; height: 28px; padding: 0 4px; border: 0; background: none; color: var(--muted); font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
    .ibx-c__body { display: block; width: 100%; min-height: 96px; max-height: 42vh; padding: 12px; border: 0; background: transparent; color: var(--ink);
      font: inherit; font-size: 14.5px; line-height: 1.55; resize: none; outline: none; overflow-y: auto; }
    .ibx-c__files { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0 12px 8px; list-style: none; }
    .ibx-c__file { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 30px; padding: 0 4px 0 10px; border: 1px solid var(--line); border-radius: 9px;
      background: var(--surface-2); color: var(--ink-2); font-size: 12.5px; font-weight: 600; }
    .ibx-c__file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ibx-c__file-size { flex: none; color: var(--muted); font-weight: 500; }
    .ibx-c__foot { display: flex; align-items: center; gap: 8px; padding: 6px 8px 8px; }
    .ibx-c__space { flex: 1; }
    .ibx-c__attach { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border: 0; border-radius: 9px; background: transparent;
      color: var(--ink-2); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
    .ibx-c__send { min-width: 112px; }
    .ibx-c__chip button:focus-visible, .ibx-c__file button:focus-visible, .ibx-c__link:focus-visible, .ibx-c__attach:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    @media (hover: hover) {
      .ibx-c__chip button:hover, .ibx-c__file button:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); }
      .ibx-c__attach:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
      .ibx-c__link:hover { color: var(--ink); }
    }
    /* Under a chat: a rounder frame; resting, it is one line: the clip, the text, the send arrow. */
    :host(.is-chat) .ibx-c { border-radius: 20px; }
    :host(.is-chat) .ibx-c__body { min-height: 72px; }
    :host(.is-resting) .ibx-c { grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 2px; padding: 4px 6px; border-radius: 999px; }
    :host(.is-resting) .ibx-c__row, :host(.is-resting) .ibx-c__files, :host(.is-resting) .ibx-c__space { display: none; }
    :host(.is-resting) .ibx-c__foot { display: contents; }
    :host(.is-resting) .ibx-c__attach { grid-column: 1; grid-row: 1; width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 50%; }
    :host(.is-resting) .ibx-c__attach span, :host(.is-resting) .ibx-c__send span, :host(.is-resting) .ibx-c__template { display: none; }
    :host(.is-resting) .ibx-c__body { grid-column: 2; grid-row: 1; min-height: 0; height: 36px !important; padding: 7px 6px; overflow: hidden; white-space: nowrap; }
    :host(.is-resting) .ibx-c__send { grid-column: 3; grid-row: 1; min-width: 0; width: 36px; height: 36px; padding: 0; border-radius: 50%; }
    /* In a sheet the form is the sheet: no frame of its own, phone sizes (16 px fields, 44 px targets), buttons in the sheet's foot. */
    :host(.is-sheet) .ibx-c { padding: 0 var(--ios-inset, 16px); border: 0; border-radius: 0; background: transparent; box-shadow: none; }
    :host(.is-sheet) .ibx-c__row { padding: 9px 0; }
    :host(.is-sheet) .ibx-c__label { padding-top: 8px; font-size: 14px; }
    :host(.is-sheet) .ibx-c__plain { height: 34px; font-size: 16px; }
    :host(.is-sheet) .ibx-c__chip { height: 32px; font-size: 14px; }
    :host(.is-sheet) .ibx-c__chip button, :host(.is-sheet) .ibx-c__file button { width: 30px; height: 30px; font-size: 19px; }
    :host(.is-sheet) .ibx-c__link { height: 34px; font-size: 14px; }
    :host(.is-sheet) .ibx-c__body { min-height: 34dvh; max-height: none; padding: 14px 0; font-size: 16px; overflow: visible; }
    :host(.is-sheet) .ibx-c__files { padding: 0 0 8px; }
    :host(.is-sheet) .ibx-c__file { height: 38px; font-size: 14px; }
    :host(.is-sheet) .ibx-c__foot { padding: 4px 0 0; }
    :host(.is-sheet) .ibx-c__attach { height: 44px; padding: 0 14px 0 10px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); font-size: 15px; }
  `,
})
export class InboxComposer {
  private readonly api = inject(InboxApi);
  private readonly ui = inject(Ui);
  private readonly drafts = inject(InboxDrafts);
  private readonly bodyField = viewChild<ElementRef<HTMLTextAreaElement>>('bodyField');

  /** The conversation being answered; null writes a new mail. */
  readonly thread = input<InboxThreadDetail | null>(null);
  /** The mailboxes a new mail can leave from (the connected ones the caller may see). */
  readonly mailboxes = input<readonly InboxMailbox[]>([]);
  /** Ties a new mail to this customer, supplier or prospect. */
  readonly party = input<InboxParty | null>(null);
  /** Recipients a new mail starts with. */
  readonly startTo = input<readonly string[]>([]);
  readonly variant = input<'inline' | 'sheet' | 'chat'>('inline');
  /** The words in the empty text field; the host can name who the answer goes to. */
  readonly placeholder = input<string | null>(null);
  /** The text and subject a new mail starts with (a reminder written from a proposal); a kept draft wins. */
  readonly startText = input<string | null>(null);
  readonly startSubject = input<string | null>(null);
  /** Shows "Sjabloon": the host opens its list of answer templates and calls insert() with the chosen one. */
  readonly templates = input(false);
  readonly template = output<Event>();
  readonly sent = output<InboxThreadDetail>();
  readonly cancelled = output<void>();

  readonly to = signal<string[]>([]);
  readonly cc = signal<string[]>([]);
  readonly toText = signal('');
  readonly ccText = signal('');
  readonly ccOpen = signal(false);
  readonly subject = signal('');
  readonly body = signal('');
  readonly mailboxId = signal<number | null>(null);
  readonly files = signal<File[]>([]);
  readonly sending = signal(false);
  readonly dropping = signal(false);
  /** The form holds the focus. */
  readonly focused = signal(false);
  /** Under a chat, untouched and empty: the form shows as one line. */
  readonly resting = computed(() => this.variant() === 'chat' && !this.focused() && !this.body().trim() && this.files().length === 0);

  readonly senders = computed(() => this.mailboxes().filter((box) => box.status === 'CONNECTED'));
  /** Text left in a field that is not an address: it is shown red and holds the send back. */
  readonly toWrong = computed(() => !!this.toText().trim() && !validAddress(this.toText()));
  readonly ccWrong = computed(() => !!this.ccText().trim() && !validAddress(this.ccText()));
  readonly canSend = computed(() => {
    if (this.sending() || this.toWrong() || this.ccWrong()) return false;
    const recipients = this.to().length > 0 || validAddress(this.toText());
    const content = !!this.body().trim() || this.files().length > 0;
    const subject = !!this.thread() || !!this.subject().trim();
    const sender = !!this.thread() || this.mailboxId() !== null;
    return recipients && content && subject && sender;
  });

  private readonly key = computed(() => {
    const thread = this.thread();
    if (thread) return `reply:${thread.id}`;
    const party = this.party();
    return party ? `new:${party.type}:${party.id}` : 'new';
  });
  private loadedKey: string | null = null;

  constructor() {
    /* A conversation (or the new mail) brings its own start: the kept draft, else the default recipients. */
    effect(() => {
      const key = this.key();
      const thread = this.thread();
      const senders = this.senders();
      if (key === this.loadedKey) {
        /* The mailboxes can arrive after the form: a new mail then still gets its sender. */
        if (!thread && this.mailboxId() === null && senders.length) this.mailboxId.set(senders[0].id);
        return;
      }
      this.loadedKey = key;
      untracked(() => {
        const draft = this.drafts.get(key);
        this.to.set(draft?.to ?? (thread ? thread.replyTo.map((address) => address.email) : [...this.startTo()]));
        this.cc.set(draft?.cc ?? (thread ? thread.replyCc.map((address) => address.email) : []));
        this.ccOpen.set(draft?.ccOpen ?? (thread ? thread.replyCc.length > 0 : false));
        this.subject.set(draft?.subject ?? this.startSubject() ?? '');
        this.body.set(draft?.body ?? this.startText() ?? '');
        this.mailboxId.set(draft?.mailboxId ?? senders[0]?.id ?? null);
        this.toText.set('');
        this.ccText.set('');
        this.files.set([]);
        queueMicrotask(() => this.grow());
      });
    });
    /* Whatever is typed is kept at once: switching conversation and coming back loses nothing. */
    effect(() => {
      const draft: Draft = { to: this.to(), cc: this.cc(), ccOpen: this.ccOpen(), subject: this.subject(), body: this.body(), mailboxId: this.mailboxId() };
      const key = untracked(() => this.key());
      if (key !== this.loadedKey) return;
      if (draft.body.trim() || draft.subject.trim()) this.drafts.set(key, draft);
      else this.drafts.clear(key);
    });
    /* Waking from the resting line (focus) or falling back to it: the field takes the height that fits. */
    effect(() => {
      this.resting();
      queueMicrotask(() => this.grow());
    });
    afterNextRender(() => this.grow());
  }

  /** Focus moved: inside the form it stays "focused"; outside, an empty chat form rests again. */
  focusLeft(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof Node && (event.currentTarget as HTMLElement).contains(next)) return;
    this.focused.set(false);
  }

  /** Puts the cursor in the text (the host calls this when the form opens). */
  focus(): void {
    const field = this.bodyField()?.nativeElement;
    if (!field) return;
    field.focus({ preventScroll: false });
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /** Puts a template's text in the form: alone when nothing is written yet, under what is there otherwise. */
  insert(text: string): void {
    const current = this.body().trimEnd();
    this.body.set(current ? `${current}\n\n${text}` : text);
    this.focused.set(true);
    queueMicrotask(() => {
      this.grow();
      this.focus();
    });
  }

  /** Puts another text in place of what stands in the form (a concept Claude wrote from the writer's notes). */
  replace(text: string): void {
    this.body.set(text);
    this.focused.set(true);
    queueMicrotask(() => {
      this.grow();
      this.focus();
    });
  }

  bytes(size: number): string {
    return formatBytes(size);
  }

  typed(field: 'to' | 'cc', value: string): void {
    /* A comma, semicolon or space ends an address: what stands before it becomes a chip. */
    if (/[,;\s]$/.test(value)) {
      const parsed = parseAddresses(value);
      if (parsed.addresses.length) this.add(field, parsed.addresses);
      (field === 'to' ? this.toText : this.ccText).set(parsed.rest);
      return;
    }
    (field === 'to' ? this.toText : this.ccText).set(value);
  }

  addressKey(field: 'to' | 'cc', event: KeyboardEvent): void {
    const text = field === 'to' ? this.toText() : this.ccText();
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commit(field);
    } else if (event.key === 'Backspace' && !text) {
      const list = field === 'to' ? this.to : this.cc;
      if (list().length) list.update((addresses) => addresses.slice(0, -1));
    }
  }

  /** Turns what stands in the field into chips; text that is no address stays, in red. */
  commit(field: 'to' | 'cc'): void {
    const text = field === 'to' ? this.toText : this.ccText;
    if (!text().trim()) return;
    const parsed = parseAddresses(text());
    if (parsed.addresses.length) this.add(field, parsed.addresses);
    text.set(parsed.rest);
  }

  pasted(field: 'to' | 'cc', event: ClipboardEvent): void {
    const pasted = event.clipboardData?.getData('text') ?? '';
    const parsed = parseAddresses(pasted);
    if (!parsed.addresses.length) return;
    event.preventDefault();
    this.add(field, parsed.addresses);
  }

  private add(field: 'to' | 'cc', addresses: string[]): void {
    const list = field === 'to' ? this.to : this.cc;
    list.update((current) => [...new Set([...current, ...addresses])]);
  }

  remove(field: 'to' | 'cc', address: string): void {
    (field === 'to' ? this.to : this.cc).update((addresses) => addresses.filter((entry) => entry !== address));
  }

  openCc(): void {
    this.ccOpen.set(true);
  }

  bodyTyped(field: HTMLTextAreaElement): void {
    this.body.set(field.value);
    this.grow();
  }

  bodyKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.send();
    } else if (event.key === 'Escape' && this.variant() === 'inline' && !this.body().trim()) {
      event.stopPropagation();
      this.cancelled.emit();
    }
  }

  /** The text field is as tall as its text, up to its CSS maximum. */
  private grow(): void {
    const field = this.bodyField()?.nativeElement;
    if (!field) return;
    if (this.resting()) { field.style.height = ''; return; }
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + 2}px`;
  }

  picked(input: HTMLInputElement): void {
    this.addFiles(Array.from(input.files ?? []));
    input.value = '';
  }

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dropping.set(true);
  }

  drop(event: DragEvent): void {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    this.dropping.set(false);
    this.addFiles(Array.from(event.dataTransfer.files));
  }

  private addFiles(added: File[]): void {
    if (!added.length) return;
    const next = [...this.files(), ...added];
    const total = next.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_ATTACHMENT_BYTES) {
      this.ui.toast('Samen mogen de bijlagen hoogstens 25 MB zijn.', 'err');
      return;
    }
    this.files.set(next);
  }

  removeFile(index: number): void {
    this.files.update((files) => files.filter((_, at) => at !== index));
  }

  async send(): Promise<void> {
    this.commit('to');
    this.commit('cc');
    if (!this.canSend()) return;
    const thread = this.thread();
    const key = this.key();
    this.sending.set(true);
    try {
      const detail = thread
        ? await this.api.reply(thread.id, { to: this.to(), cc: this.cc(), body: this.body() }, this.files())
        : await this.api.compose({
          mailboxId: this.mailboxId() as number, to: this.to(), cc: this.cc(), subject: this.subject().trim(), body: this.body(),
          party: this.party() ? { type: this.party()!.type, id: this.party()!.id } : null,
        }, this.files());
      this.drafts.clear(key);
      this.body.set('');
      this.subject.set('');
      this.files.set([]);
      this.ui.toast('Mail verstuurd');
      this.sent.emit(detail);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De mail kon niet worden verstuurd. Probeer het opnieuw.'), 'err');
    } finally {
      this.sending.set(false);
    }
  }
}
