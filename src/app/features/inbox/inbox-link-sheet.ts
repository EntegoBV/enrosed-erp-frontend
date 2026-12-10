import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ChatApi, type ChatKey } from '../../core/api/chat-api';
import { InboxApi, type InboxPartyMatch, type InboxRemember } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Sheet, Ui } from '../../shared/ui';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL } from './inbox-model';
import { KeyboardFit } from './keyboard-fit';
import { MailIcon } from './ui/mail-icon';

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
 * Round 9 (web-architecture 8.7): the ERP kit's sheet in the mail app's look: a search dialog of 480 px 96 px from the
 * top on a desk (the field stays put while the answers come), a sheet with radius 24 on touch; lines of 56 (60 on
 * touch) with a 40 mark, the chosen one tinted with a tick; capsule buttons. Rules below, under app-inbox-link-sheet
 * (encapsulation off).
 */
@Component({
  selector: 'app-inbox-link-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[class.mlk-t]': '!desktop.active()' },
  imports: [Sheet, MailIcon, Segmented, InboxAvatar, KeyboardFit],
  template: `
    @let desk = desktop.active();
    <app-sheet title="Koppelen" [variant]="desk ? 'default' : 'ios'" (closed)="closed.emit()">
      <div body class="mlk" appKeyboardFit>
        <div class="mlk__top">
        <label class="mu-field"><app-mail-icon name="search" [size]="16" />
          <!-- A desk types at once (the sheet puts its first focus here); a phone keeps its keyboard down until the field is touched. -->
          <input #field type="search" autocomplete="off" enterkeyhint="search" placeholder="Zoek op naam of adres" [attr.data-initial-focus]="desk ? '' : null"
                 aria-label="Zoek klant, leverancier, prospect of contact" [value]="query()" (input)="search($any($event.target).value)" />
          @if (query()) {
            <!-- The clear button keeps the cursor in the field (a phone keeps its keyboard). -->
            <button class="mlk__clear" type="button" aria-label="Zoekopdracht wissen" (pointerdown)="$event.preventDefault()" (click)="clear(field)">
              <app-mail-icon name="close" [size]="12" /></button>
          }
        </label>
        <!-- Only above a keyboard in a short visible height, where the title row (and its ×) makes room for the lines. -->
        <button class="mlk__cancel" type="button" (click)="closed.emit()">Annuleer</button>
        </div>
        @if (error(); as message) { <p class="mlk__note mlk__note--error" role="alert">{{ message }}</p> }
        @if (shown().length) {
          @if (guessing()) { <p class="mlk__label" id="mlk-likely">Waarschijnlijk</p> }
          <div class="mlk__list" role="listbox" [attr.aria-label]="guessing() ? 'Waarschijnlijk' : 'Gevonden'">
            @for (match of shown(); track match.type + ':' + match.id) {
              <button class="mlk__row" type="button" role="option" [attr.aria-selected]="isPicked(match)" (click)="picked.set(match)">
                <app-inbox-avatar [name]="match.name" [party]="match.type" [size]="40" />
                <span class="mlk__text"><span class="mlk__name">{{ match.name }}</span><span class="mlk__line">{{ label(match) }}</span></span>
                @if (isPicked(match)) { <app-mail-icon class="mlk__tick" name="check" [size]="20" /> }
              </button>
            }
          </div>
        } @else if (searched() && !searching()) {
          <p class="mlk__note">Niets gevonden.</p>
        }
        @if (picked()) {
          <div class="mlk__keep">
            <span class="mlk__label">Onthouden voor</span>
            <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Onthouden voor" [options]="rememberOptions()" [value]="remember()"
                           (changed)="remember.set($any($event))" />
          </div>
        }
      </div>
      <!-- No Annuleren: the sheet's × is the one way out. -->
      <div foot class="mlk__foot">
        <button class="mu-btn" type="button" [disabled]="saving()" (click)="createContact.emit()"><span>Nieuw contact</span></button>
        <button class="mu-btn" type="button" [disabled]="saving()" (click)="createCustomer.emit()"><span>Nieuwe klant</span></button>
        <button class="mu-btn mu-btn--accent mlk__go" type="button" [disabled]="!picked() || saving()" (click)="save()"><span>Koppelen</span></button>
      </div>
    </app-sheet>
  `,
  styles: `
    app-inbox-link-sheet{display:contents}
    app-inbox-link-sheet .overlay{background:var(--em-c-scrim)}
    app-inbox-link-sheet .overlay>.sheet{background:var(--em-c-surface)}
    /* A desk: a search dialog of 480 px 96 px from the top (the field stays put while the answers come), radius 16. */
    app-inbox-link-sheet:not(.mlk-t) .overlay{align-items:flex-start;padding-top:96px}
    app-inbox-link-sheet:not(.mlk-t) .sheet{max-width:var(--em-sz-picker);border-radius:var(--em-r-card);box-shadow:var(--em-sh-menu)}
    :root app-inbox-link-sheet.mlk-t .overlay>.sheet.sheet--ios{border-radius:var(--em-r-sheet) var(--em-r-sheet) var(--mk-b,0) var(--mk-b,0)}
    app-mail-app:is([data-layout='duo-up'],[data-layout='duo-side'],[data-layout='compact']) app-inbox-link-sheet{--mk-b:var(--em-r-sheet)}
    app-inbox-link-sheet .sheet__grab{width:36px;height:5px;background:var(--em-c-faint)}
    app-inbox-link-sheet .sheet .sheet__head{min-height:52px;border-bottom:0}
    app-inbox-link-sheet .sheet .sheet__head h2{font:600 var(--em-fs-name)/var(--em-lh-name) var(--em-font)}
    app-inbox-link-sheet .sheet__close{color:var(--em-c-ink2)}
    app-inbox-link-sheet .overlay>.sheet>.sheet__body{padding:0 8px 12px}
    app-inbox-link-sheet .sheet .sheet__foot{border-top:1px solid var(--em-c-hairline);background:var(--em-c-surface)}
    app-inbox-link-sheet .sheet--ios .sheet__foot::before{border-top:0;background:var(--em-c-surface);-webkit-backdrop-filter:none;backdrop-filter:none}
    /* The search (the kit's capsule field); the lines: 56 (60 on touch), a 40 mark, the chosen one tinted with a tick. */
    app-inbox-link-sheet .mlk{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0}
    app-inbox-link-sheet .mlk__top{display:flex;align-items:center;gap:8px;min-width:0;margin:4px 8px 8px}
    app-inbox-link-sheet .mu-field{flex:1;min-width:0}
    app-inbox-link-sheet :is(.mlk__clear,.mlk__cancel,.mlk__row){border:0;background:none;cursor:pointer}
    app-inbox-link-sheet .mlk__clear{position:relative;display:grid;place-items:center;width:22px;height:22px;padding:0;border-radius:50%;background:var(--em-c-neutral-soft);color:var(--em-c-ink2)}
    app-inbox-link-sheet .mlk__clear::after{content:'';position:absolute;inset:-11px}
    app-inbox-link-sheet .mlk__cancel::after{content:'';position:absolute;inset:-4px}
    app-inbox-link-sheet .mlk__clear .mi{width:12px;height:12px}
    app-inbox-link-sheet .mlk__cancel{position:relative;display:none;height:36px;padding:0 4px;color:var(--em-c-accent);font:600 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font)}
    app-inbox-link-sheet .mlk__label{margin:0;padding:0 8px;color:var(--em-c-muted);font:600 var(--em-fs-caption)/32px var(--em-font)}
    app-inbox-link-sheet .mlk__list{display:grid;gap:2px}
    app-inbox-link-sheet .mlk__row{display:flex;align-items:center;gap:12px;width:100%;min-width:0;min-height:56px;padding:6px 8px;border-radius:var(--em-r-tint);color:var(--em-c-ink);text-align:left}
    app-inbox-link-sheet.mlk-t .mlk__row{min-height:60px}
    app-inbox-link-sheet .mlk__row[aria-selected='true']{background:var(--em-c-accent-soft)}
    app-inbox-link-sheet .mlk__row:active{background:var(--em-c-pressed)}
    app-inbox-link-sheet :is(.mlk__row,.mlk__clear,.mlk__cancel):focus-visible{outline:2px solid var(--em-c-accent);outline-offset:-2px}
    app-inbox-link-sheet .mlk__text{display:grid;flex:1;gap:1px;min-width:0}
    app-inbox-link-sheet :is(.mlk__name,.mlk__line){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    app-inbox-link-sheet .mlk__name{font:600 var(--em-fs-name)/var(--em-lh-name) var(--em-font)}
    app-inbox-link-sheet .mlk__line{color:var(--em-c-muted);font-size:var(--em-fs-caption);line-height:var(--em-lh-caption)}
    app-inbox-link-sheet .mlk__tick{color:var(--em-c-accent-deep)}
    app-inbox-link-sheet .mlk__note{margin:0;padding:8px;color:var(--em-c-muted);font-size:var(--em-fs-sub)}
    app-inbox-link-sheet .mlk__note--error{color:var(--em-c-danger)}
    app-inbox-link-sheet .mlk__keep{display:grid;grid-template-columns:minmax(0,1fr);padding:8px 8px 0}
    app-inbox-link-sheet .mlk__keep app-segmented{min-width:0;max-width:100%}
    app-inbox-link-sheet .mlk__keep .mlk__label{padding:0;line-height:24px}
    app-inbox-link-sheet :is(.wk-seg__opt,.ios-seg__opt){font-size:var(--em-fs-meta);font-weight:600}
    @media (hover:hover){app-inbox-link-sheet .mlk__row:not([aria-selected='true']):hover{background:var(--em-c-hover)}}
    /* The foot: the two new ones, then Koppelen (accent) at the end; on touch two rows (Koppelen across). */
    app-inbox-link-sheet .mlk__foot{display:flex;flex-wrap:wrap;gap:8px;width:100%}
    app-inbox-link-sheet .mlk__foot span{min-width:0;overflow:hidden;text-overflow:ellipsis}
    app-inbox-link-sheet .mlk__go{margin-left:auto}
    app-inbox-link-sheet.mlk-t .mlk__foot .mu-btn{flex:1 1 0;min-width:0}
    app-inbox-link-sheet.mlk-t .mlk__foot .mlk__go{flex-basis:100%;margin:0}
    app-inbox-link-sheet.mlk-t .mlk__keep app-segmented{height:38px}
    /* Above the keyboard (keyboard-fit.ts): the card stands from the top of what is visible, never under the keyboard; its
       search on top, the lines scrolling under it and the foot, one row of buttons, in view. !important: a keyboard is a
       passing state over every pose's own placement. A strip pose of the host starts at 24 pt while a sheet is open. */
    app-inbox-link-sheet .overlay.is-kb{align-items:flex-start!important;padding-top:calc(var(--kb-vv-top,0px) + var(--safe-t,0px) + 6px)!important}
    :root[data-host][data-host-strip] app-inbox-link-sheet .overlay.is-kb{--safe-t:24px}
    app-inbox-link-sheet .overlay.is-kb>.sheet{max-height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px) - 12px)!important}
    app-inbox-link-sheet .overlay.is-kb .sheet__head{min-height:44px;padding-block:0}
    app-inbox-link-sheet .overlay.is-kb>.sheet>.sheet__body{display:flex;flex-direction:column;min-height:0;overflow:hidden;padding-bottom:4px}
    app-inbox-link-sheet .overlay.is-kb .sheet__foot{padding-block:8px}
    app-inbox-link-sheet .is-kb .mlk{display:flex;flex:1;flex-direction:column;min-height:0}
    app-inbox-link-sheet .is-kb .mlk>*{flex:none}
    app-inbox-link-sheet .is-kb .mlk>.mlk__list{flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
    app-inbox-link-sheet .is-kb .mlk__row{min-height:56px}
    app-inbox-link-sheet .is-kb .mlk__foot{flex-wrap:nowrap}
    app-inbox-link-sheet .is-kb .mlk__foot .mu-btn{flex:1 1 auto;padding-inline:8px}
    /* A short visible height (not on the open Duo's two pages, where a card keeps its page): the whole screen, no grab and
       no title row (Annuleer beside the field closes it), the label of the choice gone. */
    :root:not([data-duo-open='side']) app-inbox-link-sheet .overlay.is-kb-short{padding:calc(var(--kb-vv-top,0px) + var(--safe-t,0px)) env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)!important}
    :root:not([data-duo-open='side']) app-inbox-link-sheet .overlay.is-kb-short>.sheet{width:100%;max-width:none!important;height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px));max-height:none!important;border-radius:0!important}
    app-inbox-link-sheet .is-kb-short :is(.sheet__grab,.sheet__head,.mlk__keep>.mlk__label){display:none}
    app-inbox-link-sheet .is-kb-short .mlk__cancel{display:block}
    app-inbox-link-sheet .is-kb-short .mlk__top{margin-block:4px}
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
