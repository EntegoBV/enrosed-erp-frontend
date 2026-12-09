import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ChatApi, type ChatKey } from '../../core/api/chat-api';
import { InboxApi, type InboxPartyMatch, type InboxRemember } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Sheet, Ui } from '../../shared/ui';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL } from './inbox-model';
import { KeyboardFit } from './keyboard-fit';

/** Mail providers whose addresses say nothing about the company behind them: no "whole domain" choice for these. */
const PUBLIC_DOMAIN = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|me|aol|gmx|web|t-online|proton|protonmail|telenet|skynet|proximus|scarlet|ziggo|kpnmail|hetnet|home|planet|xs4all|orange|wanadoo|free|sfr|laposte|libero)\./i;
/** Second-level labels under a country's domain ('example.co.uk'): the company's name stands before them. */
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu']);
/** How many likely relations stand under 'Waarschijnlijk' before anything is typed. */
const LIKELY_MAX = 5;

/** The company's own word in a mail domain, the one its name most likely holds: 'nieuws.bloemenvakblad.nl' → 'bloemenvakblad'. */
function companyWord(domain: string): string | null {
  const labels = domain.split('.').filter(Boolean);
  if (labels.length < 2) return null;
  labels.pop();
  if (labels.length >= 2 && SECOND_LEVEL.has(labels[labels.length - 1])) labels.pop();
  const word = labels[labels.length - 1] ?? '';
  return word.length >= 2 ? word : null;
}

/**
 * "Koppelen": says which customer, supplier, prospect or contact a chat's mail belongs to when the address was not
 * known (or was linked to the wrong one). One search over all four kinds, then how long the answer holds: for this
 * address from now on (the default: the next mail from this person lands with the same relation by itself), for
 * everyone at the company's own domain, or for the mail that is there now only. Someone we do not know yet becomes
 * a new contact (the accountant, a carrier) or a new customer; the chat makes the form and links it.
 *
 * Round 8 (P28): before anything is typed, the relations whose name holds the company's word in the chat's address
 * stand under 'Waarschijnlijk' (a mail provider's address offers none); typing replaces them. The sheet's × is its
 * one way out. While a keyboard stands the card keeps above it, its search on top, the results scrolling under it and
 * its foot in view (keyboard-fit.ts); in a short visible height it takes the whole screen.
 */
@Component({
  selector: 'app-inbox-link-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, Icon, Segmented, InboxAvatar, KeyboardFit],
  template: `
    @let desk = desktop.active();
    <app-sheet title="Koppelen" [variant]="desk ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="ibx-ls" appKeyboardFit>
        <div [class]="desk ? 'wk-search ibx-ls__search' : 'ios-search__field ibx-ls__search'">
          <app-icon name="search" [size]="desk ? 16 : 17" />
          <!-- A desk types at once (the sheet puts its first focus here); a phone keeps its keyboard down until the field is touched. -->
          <input #field type="search" autocomplete="off" enterkeyhint="search" placeholder="Zoek op naam of adres" [attr.data-initial-focus]="desk ? '' : null"
                 aria-label="Zoek klant, leverancier, prospect of contact" [value]="query()" (input)="search($any($event.target).value)" />
          @if (!desk && query()) {
            <!-- The clear button keeps the cursor in the field (a phone keeps its keyboard), 44 px to press. -->
            <button class="ibx-ls__clear" type="button" aria-label="Zoekopdracht wissen" (pointerdown)="$event.preventDefault()" (click)="clear(field)">
              <app-icon name="close" [size]="16" /></button>
          }
        </div>
        @if (error(); as message) { <p class="ibx-ls__note ibx-ls__note--error" role="alert">{{ message }}</p> }
        @if (shown().length) {
          @if (guessing()) { <p class="ibx-ls__label" id="ibx-ls-likely">Waarschijnlijk</p> }
          <div class="ibx-ls__list" role="listbox" [attr.aria-label]="guessing() ? 'Waarschijnlijk' : 'Gevonden'">
            @for (match of shown(); track match.type + ':' + match.id) {
              <button class="ibx-ls__row" type="button" role="option" [attr.aria-selected]="isPicked(match)" (click)="picked.set(match)">
                <app-inbox-avatar [name]="match.name" [party]="match.type" [size]="34" />
                <span class="ibx-ls__body"><b>{{ match.name }}</b><small>{{ label(match) }}</small></span>
                @if (isPicked(match)) { <app-icon class="ibx-ls__tick" name="tick" [size]="18" /> }
              </button>
            }
          </div>
        } @else if (searched() && !searching()) {
          <p class="ibx-ls__note">Niets gevonden.</p>
        }
        @if (picked()) {
          <div class="ibx-ls__keep">
            <span class="ibx-ls__keep-label">Onthouden voor</span>
            <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Onthouden voor" [options]="rememberOptions()" [value]="remember()"
                           (changed)="remember.set($any($event))" />
          </div>
        }
      </div>
      <!-- No Annuleren: the sheet's × is the one way out. -->
      <div foot class="ibx-ls__foot">
        <span class="ibx-ls__new">
          <button class="btn" type="button" [disabled]="saving()" (click)="createContact.emit()">Nieuw contact</button>
          <button class="btn" type="button" [disabled]="saving()" (click)="createCustomer.emit()">Nieuwe klant</button>
        </span>
        <button class="btn btn--primary" type="button" [disabled]="!picked() || saving()" (click)="save()">Koppelen</button>
      </div>
    </app-sheet>
  `,
  styles: `
    .ibx-ls { display: grid; gap: 12px; min-width: 0; }
    .ibx-ls__search { position: relative; width: 100%; }
    .ibx-ls__search.ios-search__field > app-icon { position: absolute; top: 50%; left: 10px; color: var(--muted); transform: translateY(-50%); pointer-events: none; }
    .ibx-ls__search.ios-search__field input { width: 100%; height: 44px; padding: 0 44px 0 34px; border: 0; border-radius: 12px;
      background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); font: inherit; font-size: 16px; outline: none; appearance: none; -webkit-appearance: none; }
    .ibx-ls__search input::-webkit-search-cancel-button { display: none; -webkit-appearance: none; appearance: none; }
    .ibx-ls__clear { position: absolute; top: 50%; right: 0; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%;
      background: none; color: var(--muted); transform: translateY(-50%); cursor: pointer; }
    .ibx-ls__label { margin: 0 4px -4px; color: var(--muted); font-size: 12.5px; font-weight: 650; }
    .ibx-ls__list { display: grid; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
    .ibx-ls__row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 14px; border: 0; border-top: 1px solid var(--line);
      background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
    .ibx-ls__row:first-child { border-top: 0; }
    .ibx-ls__row[aria-selected='true'] { background: var(--rose-soft); }
    .ibx-ls__row:focus-visible { outline: 2px solid var(--rose); outline-offset: -2px; }
    .ibx-ls__body { display: grid; flex: 1; gap: 1px; min-width: 0; }
    .ibx-ls__body b { overflow: hidden; font-size: 14.5px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
    .ibx-ls__body small { overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .ibx-ls__tick { flex: none; color: var(--rose-dark); }
    .ibx-ls__note { margin: 4px 2px; color: var(--muted); font-size: 13.5px; }
    .ibx-ls__note--error { color: var(--danger); }
    .ibx-ls__keep { display: grid; gap: 6px; }
    .ibx-ls__keep-label { color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .ibx-ls__keep app-segmented { width: 100%; }
    .ibx-ls__foot { display: flex; justify-content: flex-end; gap: 10px; width: 100%; }
    .ibx-ls__new { display: flex; gap: 10px; margin-right: auto; }
    @media (hover: hover) { .ibx-ls__row:hover { background: var(--surface-2); } .ibx-ls__row[aria-selected='true']:hover { background: var(--rose-soft); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      /* The kit's iOS sheet has no side room of its own: the search and the rows bring it, as in Nieuw bericht. */
      .ibx-ls { padding: 0 var(--ios-inset, 16px); }
      .ibx-ls__foot { flex-wrap: wrap; }
      .ibx-ls__foot .btn { flex: 1; min-height: 44px; }
      .ibx-ls__new { flex-basis: 100%; margin-right: 0; }
      .ibx-ls__row { min-height: 60px; }
      .ibx-ls__label { margin: 0 4px -4px; font-size: 13px; }
      /* Segments 32 px tall, each 44 px to press (P19). */
      .ibx-ls__keep app-segmented.ios-seg { height: 38px; }
      :host ::ng-deep .ibx-ls__keep .ios-seg__opt { position: relative; }
      :host ::ng-deep .ibx-ls__keep .ios-seg__opt::after { content: ''; position: absolute; inset: -6px 0; }
    }

    /* Above the keyboard (keyboard-fit.ts): the card stands from the top of what is visible, never under the keyboard; its
       search stays on top, the rows scroll under it and the foot, one row of buttons, stays in view. !important: a keyboard
       is a passing state over every pose's own placement (the Duo's columns keep their sides). */
    :host ::ng-deep .overlay.is-kb { align-items: flex-start !important; padding-top: calc(var(--kb-vv-top, 0px) + var(--safe-t, 0px) + 6px) !important; }
    /* The native title and items stand aside while a sheet is open (the contract's overlay): a strip pose starts at 24 pt. */
    :host-context(:root[data-host][data-host-strip]) ::ng-deep .overlay.is-kb { --safe-t: 24px; }
    :host ::ng-deep .overlay.is-kb > .sheet { max-height: calc(var(--kb-vv-h, 100dvh) - var(--safe-t, 0px) - 12px) !important; }
    :host ::ng-deep .overlay.is-kb .sheet--ios .sheet__head { min-height: 44px; padding-block: 0; }
    :host ::ng-deep .overlay.is-kb .sheet__body { display: flex; flex-direction: column; min-height: 0; overflow: hidden; padding-top: 0; padding-bottom: 4px; }
    :host ::ng-deep .overlay.is-kb .sheet__foot { padding-top: 8px; padding-bottom: 8px; }
    :host ::ng-deep .overlay.is-kb .ibx-ls { display: flex; flex: 1; flex-direction: column; gap: 6px; min-height: 0; }
    :host ::ng-deep .overlay.is-kb .ibx-ls > * { flex: none; }
    :host ::ng-deep .overlay.is-kb .ibx-ls > .ibx-ls__list { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
    :host ::ng-deep .overlay.is-kb .ibx-ls__row { min-height: 56px; }
    :host ::ng-deep .overlay.is-kb .ibx-ls__foot { flex-wrap: nowrap; }
    :host ::ng-deep .overlay.is-kb .ibx-ls__new { flex: 2 1 0; flex-basis: auto; min-width: 0; }
    :host ::ng-deep .overlay.is-kb .ibx-ls__foot .btn { min-width: 0; padding-inline: 8px; overflow: hidden; font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
    :host ::ng-deep .overlay.is-kb .ibx-ls__foot .btn--primary { flex: 1 0 auto; }
    /* A short visible height (not on the open Duo's two pages, where a card keeps its column): the whole screen. */
    :host-context(:root:not([data-duo-open='side'])) ::ng-deep .overlay.is-kb.is-kb-short { padding: calc(var(--kb-vv-top, 0px) + var(--safe-t, 0px)) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px) !important; }
    :host-context(:root:not([data-duo-open='side'])) ::ng-deep .overlay.is-kb.is-kb-short > .sheet {
      width: 100%; max-width: none !important; height: calc(var(--kb-vv-h, 100dvh) - var(--safe-t, 0px)); max-height: none !important; border-radius: 0 !important; }
    :host-context(:root:not([data-duo-open='side'])) ::ng-deep .overlay.is-kb.is-kb-short .sheet__foot { border-radius: 0 !important; }
    :host-context(:root:not([data-duo-open='side'])) ::ng-deep .overlay.is-kb.is-kb-short .sheet__foot::before { border-radius: 0 !important; }
  `,
})
export class InboxLinkSheet {
  readonly desktop = inject(DesktopViewport);
  private readonly inbox = inject(InboxApi);
  private readonly chats = inject(ChatApi);
  private readonly ui = inject(Ui);

  /** The chat whose mail is linked. */
  readonly chatKey = input.required<ChatKey>();
  /** The addresses on the other side of this chat: one for a chat nobody linked yet, maybe several for a relation's. */
  readonly emails = input<readonly string[]>([]);
  /** The chat's mail belongs to that relation now: the key it has from here on, and the name to say so. */
  readonly linked = output<{ key: ChatKey; name: string }>();
  /** The person who wrote is nobody we know yet: the host opens a new contact, or a new customer, with their name and address. */
  readonly createContact = output<void>();
  readonly createCustomer = output<void>();
  readonly closed = output<void>();

  readonly query = signal('');
  readonly matches = signal<InboxPartyMatch[]>([]);
  readonly picked = signal<InboxPartyMatch | null>(null);
  readonly remember = signal<InboxRemember>('ADDRESS');
  readonly searching = signal(false);
  readonly searched = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** The likely relations before anything is typed: the company's word in the chat's address, searched once. */
  readonly likely = signal<InboxPartyMatch[]>([]);
  /** Nothing typed yet (under 2 letters): the likely ones show, under 'Waarschijnlijk'. */
  readonly guessing = computed(() => this.query().trim().length < 2 && this.likely().length > 0);
  readonly shown = computed(() => (this.query().trim().length < 2 ? this.likely() : this.matches()));

  private timer: ReturnType<typeof setTimeout> | undefined;
  private version = 0;
  private destroyed = false;

  /** The company's word in the first address of the chat that is no mail provider's ('bloemenvakblad'); null without one. */
  private readonly likelyWord = computed(() => {
    for (const email of this.emails()) {
      const domain = email.slice(email.lastIndexOf('@') + 1).trim().toLowerCase();
      if (!domain.includes('.') || PUBLIC_DOMAIN.test(domain)) continue;
      const word = companyWord(domain);
      if (word) return word;
    }
    return null;
  });

  /** The company's own domain when every address of the chat shares it; null for a public mail provider or a mix. */
  private readonly domain = computed(() => {
    const domains = new Set(this.emails().map((email) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()));
    if (domains.size !== 1) return null;
    const [domain] = domains;
    return domain && !PUBLIC_DOMAIN.test(domain) ? domain : null;
  });

  readonly rememberOptions = computed<SegmentOption[]>(() => {
    const domain = this.domain();
    return [
      { id: 'ADDRESS', label: this.emails().length > 1 ? 'Deze adressen' : 'Dit adres' },
      ...(domain ? [{ id: 'DOMAIN', label: `@${domain}` }] : []),
      { id: 'NONE', label: 'Alleen nu' },
    ];
  });

  constructor() {
    effect(() => {
      const word = this.likelyWord();
      untracked(() => void this.guess(word));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
    });
  }

  /** The likely relations for the company's word, through the same search as typing; quiet when it fails. */
  private async guess(word: string | null): Promise<void> {
    this.likely.set([]);
    if (!word) return;
    try {
      const found = await this.inbox.parties(word);
      if (!this.destroyed && this.likelyWord() === word) this.likely.set(found.slice(0, LIKELY_MAX));
    } catch { /* typing still finds them */ }
  }

  /** Empties the field and keeps the cursor in it (the likely ones come back). */
  clear(field: HTMLInputElement): void {
    this.search('');
    field.focus();
  }

  label(match: InboxPartyMatch): string {
    return [PARTY_LABEL[match.type], match.meta, match.email].filter(Boolean).join(' · ');
  }

  isPicked(match: InboxPartyMatch): boolean {
    const picked = this.picked();
    return !!picked && picked.type === match.type && picked.id === match.id;
  }

  search(value: string): void {
    this.query.set(value);
    clearTimeout(this.timer);
    const text = value.trim();
    if (text.length < 2) {
      this.version++;
      this.matches.set([]);
      this.searched.set(false);
      this.searching.set(false);
      return;
    }
    this.searching.set(true);
    this.timer = setTimeout(() => void this.run(text), 220);
  }

  private async run(text: string): Promise<void> {
    const version = ++this.version;
    try {
      const matches = await this.inbox.parties(text);
      if (version !== this.version) return;
      this.matches.set(matches);
      this.error.set(null);
      /* A choice that fell out of the list is no choice any more. */
      if (this.picked() && !matches.some((match) => this.isPicked(match))) this.picked.set(null);
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.error.set(messageOf(failure, 'Zoeken is niet gelukt.'));
    } finally {
      if (version === this.version) {
        this.searching.set(false);
        this.searched.set(true);
      }
    }
  }

  async save(): Promise<void> {
    const party = this.picked();
    if (!party || this.saving()) return;
    this.saving.set(true);
    try {
      const next = await this.chats.link(this.chatKey(), { type: party.type, id: party.id }, this.remember());
      this.linked.emit({ key: next.key, name: party.name });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Koppelen is niet gelukt.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
