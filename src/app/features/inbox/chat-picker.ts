import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, inject, output, signal,
} from '@angular/core';
import { ChatApi, chatKeyOfAddress, chatKeyOfParty, type ChatKey, type ChatRecipient } from '../../core/api/chat-api';
import type { Contact, ContactInput } from '../../core/api/contacts-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { Sheet } from '../../shared/ui';
import { ContactSheet } from '../contacts/contact-sheet';
import { InboxAvatar } from './inbox-avatar';
import { PARTY_LABEL, searchWords, validAddress } from './inbox-model';
import { KeyboardFit } from './keyboard-fit';
import { MailIcon } from './ui/mail-icon';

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

/** The lines under one label ("Recent", "Relaties", "Adressen"; none for the two action lines), with their place in the whole. */
interface PickGroup {
  id: string;
  label: string | null;
  entries: { option: PickOption; index: number }[];
}

/**
 * "Nieuw bericht" (round 7; Emre: "nieuwe mail is raar, doe gelijk iMessage/WhatsApp"): no form up front, only the
 * question to whom. Round 9 (design/reference SPEC-visual 2.25, web-architecture 8.7):
 * - with a pointer a command field: a 480 px dialog 96 px from the top of the window, radius 16, the window dimmed 25 %;
 *   the field row (52) is its head, Esc or a click beside it closes it; arrows walk the lines, the pointer too, Enter
 *   chooses;
 * - on touch a full-height sheet with the field focused, lines 60 high; folded sideways (compact) without its title
 *   row, so the people stay in sight above the keyboard; on the open Duo held sideways on the right page, where the
 *   chat will open.
 * Before anything is typed the newest chats stand under "Recent"; then the people the server finds by name or address,
 * as "Relaties" (customers, suppliers, prospects, contacts) and "Adressen" (addresses seen in mail). A typed address
 * nobody has comes first as "Gebruik dit adres"; "Nieuw contact" (the accountant, the carrier) comes last. Choosing
 * someone answers `picked`; the shell opens that chat with the cursor in its writing bar.
 * While the keyboard stands (round 8, P28; keyboard-fit.ts) the card keeps above it: the field on top, the people
 * scrolling under it; in a short visible height the picker takes the whole screen without its grab, title row and
 * labels, as Messages' new message does (never across the open Duo's hinge: there the card keeps its page).
 * Rules below, all under app-chat-picker (encapsulation off, like the other mail screens).
 */
@Component({
  selector: 'app-chat-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[class.mp-t]': '!desktop.active()' },
  imports: [MailIcon, Sheet, InboxAvatar, ContactSheet, KeyboardFit],
  template: `
    @let desk = desktop.active();
    <app-sheet title="Nieuw bericht" [variant]="desk ? 'default' : 'ios'" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="mp" appKeyboardFit>
        <div class="mp__field">
          <!-- The clear button keeps the cursor in the field (a phone keeps its keyboard). -->
          <label class="mp__box"><app-mail-icon name="search" [size]="16" />
            <input #field type="search" autofocus autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" placeholder="Naam of e-mailadres"
                   aria-label="Aan wie" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="mp-list"
                   [attr.aria-activedescendant]="highlight() && active() >= 0 ? 'mp-' + active() : null" [value]="query()"
                   (input)="search($any($event.target).value)" (keydown)="onKey($event)" />
            @if (query()) {
              <button class="mp__clear" type="button" aria-label="Zoekopdracht wissen" (pointerdown)="$event.preventDefault()" (click)="clear(field)">
                <app-mail-icon name="close" [size]="12" /></button>
            }
          </label>
          @if (desk) {
            <button class="mp__esc" type="button" aria-label="Sluiten" title="Sluiten (Esc)" (click)="closed.emit()">esc</button>
          } @else {
            <button class="mp__cancel" type="button" (click)="closed.emit()">Annuleer</button>
          }
        </div>
        <div class="mp__list" id="mp-list" role="listbox" aria-label="Aan wie" [attr.aria-busy]="loading()" #list>
          @if (failed()) { <p class="mp__note" role="alert">Zoeken is niet gelukt.</p> }
          @else if (asked() && !people().length && !newAddress()) { <p class="mp__note">Niemand gevonden</p> }
          @else if (!settled()) { <div class="mu-skel" aria-hidden="true"><i></i><i></i><i></i></div> }
          <!-- The line Enter takes stands tinted (on a phone once something is typed); Enter takes no other. -->
          @for (group of groups(); track group.id) {
            <div class="mp__group" [attr.role]="group.label ? 'group' : null" [attr.aria-labelledby]="group.label ? 'mp-g-' + group.id : null">
              @if (group.label) { <p class="mp__label" [id]="'mp-g-' + group.id">{{ group.label }}</p> }
              @for (entry of group.entries; track entry.option.id) {
                @let option = entry.option;
                @let lit = highlight() && entry.index === active();
                <button class="mp__row" type="button" role="option" tabindex="-1" [id]="'mp-' + entry.index" [attr.data-i]="entry.index" [class.is-active]="lit"
                        [attr.aria-selected]="lit" [attr.aria-haspopup]="option.kind === 'contact' ? 'dialog' : null" (click)="choose(option)">
                  @switch (option.kind) {
                    @case ('person') {
                      <app-inbox-avatar [name]="option.person.name" [party]="option.person.party?.type ?? null" [size]="40" />
                      <span class="mp__text"><span class="mp__name">{{ option.person.name }}</span>
                        @if (lineOf(option.person); as line) { <span class="mp__line">{{ line }}</span> }</span>
                    }
                    @case ('address') {
                      <span class="mp__mark" aria-hidden="true"><app-mail-icon name="mail" [size]="20" /></span>
                      <span class="mp__text"><span class="mp__name">Gebruik dit adres</span><span class="mp__line">{{ option.address }}</span></span>
                    }
                    @case ('contact') {
                      <span class="mp__mark" aria-hidden="true"><app-mail-icon name="plus" [size]="20" /></span>
                      <span class="mp__text"><span class="mp__name">Nieuw contact</span></span>
                    }
                  }
                </button>
              }
            </div>
          }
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
    app-chat-picker{display:contents;--mp-name:600 var(--em-fs-name)/var(--em-lh-name) var(--em-font)}
    /* The dim of the mail app (25 %), also under "Nieuw contact"; the rest only on the picker's own sheet (app-chat-picker>app-sheet). */
    app-chat-picker .overlay{background:var(--em-c-scrim)}
    app-chat-picker>app-sheet>.overlay>.sheet{background:var(--em-c-surface)}
    app-chat-picker>app-sheet .sheet__foot{display:none}
    app-chat-picker>app-sheet .sheet__body{display:flex;flex-direction:column;min-height:0;padding:0;overflow:hidden}
    app-chat-picker .mp{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0}
    /* The field row: on a desk the dialog's head (52, a 16 px glyph, body); on touch a capsule under the title row. */
    app-chat-picker .mp__field{display:flex;flex:none;align-items:center;gap:8px;height:52px;padding:0 12px 0 16px;border-bottom:1px solid var(--em-c-hairline)}
    app-chat-picker .mp__box{display:flex;flex:1;align-items:center;gap:12px;min-width:0;height:100%;color:var(--em-c-muted);cursor:text}
    app-chat-picker .mp__box .mi{width:16px;height:16px}
    app-chat-picker .mp__box input{flex:1;min-width:0;height:100%;padding:0;border:0;outline:0;background:none;color:var(--em-c-ink);-webkit-appearance:none}
    app-chat-picker .mp__box input::placeholder{color:var(--em-c-muted)}
    app-chat-picker .mp__box input::-webkit-search-cancel-button{display:none}
    app-chat-picker :is(.mp__esc,.mp__clear,.mp__cancel,.mp__row){border:0;background:none;cursor:pointer}
    app-chat-picker :is(.mp__clear,.mp__mark){display:grid;flex:none;place-items:center;border-radius:50%;background:var(--em-c-neutral-soft);color:var(--em-c-ink2)}
    app-chat-picker .mp__clear{position:relative;width:22px;height:22px;padding:0}
    app-chat-picker .mp__clear::after{content:'';position:absolute;inset:-11px}
    app-chat-picker .mp__clear .mi{width:12px;height:12px}
    app-chat-picker .mp__esc{height:22px;padding:0 6px;border:1px solid var(--em-c-hairline-strong);border-radius:6px;color:var(--em-c-ink2);font:600 11px/20px var(--em-font)}
    app-chat-picker .mp__cancel{position:relative;display:none;height:36px;padding:0 4px;color:var(--em-c-accent);font:600 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font)}
    app-chat-picker .mp__cancel::after{content:'';position:absolute;inset:-4px}
    app-chat-picker :is(.mp__esc,.mp__clear,.mp__cancel):focus-visible{outline:2px solid var(--em-c-accent);outline-offset:2px}
    /* The people: labels (caption 600, 32 high), lines of 56 with a 40 mark; the one under the arrows or the pointer tinted (inset 8, radius 12). */
    app-chat-picker .mp__list{flex:1 1 auto;min-height:0;max-height:min(440px,100dvh - 200px);padding:8px 0;overflow-y:auto;overscroll-behavior:contain}
    app-chat-picker .mp__label{margin:0;padding:0 16px;color:var(--em-c-muted);font:600 var(--em-fs-caption)/32px var(--em-font)}
    app-chat-picker .mp__note{margin:0;padding:12px 16px;color:var(--em-c-muted);font-size:var(--em-fs-sub)}
    app-chat-picker .mp__row{display:flex;align-items:center;gap:12px;width:calc(100% - 16px);min-height:56px;margin:0 8px;padding:6px 8px;border-radius:var(--em-r-tint);color:var(--em-c-ink);text-align:left}
    app-chat-picker .mp__row.is-active{background:var(--em-c-accent-soft)}
    app-chat-picker .mp__row:active{background:var(--em-c-pressed)}
    app-chat-picker .mp__mark{width:40px;height:40px}
    app-chat-picker .mp__mark .mi{width:20px;height:20px}
    app-chat-picker .mp__text{display:grid;flex:1;gap:1px;min-width:0}
    app-chat-picker :is(.mp__name,.mp__line){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    app-chat-picker .mp__name{font:var(--mp-name)}
    app-chat-picker .mp__line{color:var(--em-c-muted);font-size:var(--em-fs-caption);line-height:var(--em-lh-caption)}
    /* A desk: the dialog, 480 wide and 96 from the top, radius 16, the menu shadow; the field row is its head. */
    app-chat-picker:not(.mp-t)>app-sheet>.overlay{align-items:flex-start;padding-top:96px}
    app-chat-picker:not(.mp-t)>app-sheet .sheet{max-width:var(--em-sz-picker);border-radius:var(--em-r-card);box-shadow:var(--em-sh-menu)}
    app-chat-picker:not(.mp-t)>app-sheet .sheet__head{display:none}
    /* Touch: the full height, the title row (name 600) over a capsule field, lines of 60. */
    app-chat-picker.mp-t>app-sheet .sheet{height:calc(100% - var(--safe-t,0px) - 8px);max-height:none}
    :root app-chat-picker.mp-t>app-sheet>.overlay>.sheet.sheet--ios{border-radius:var(--em-r-sheet) var(--em-r-sheet) var(--mp-b,0) var(--mp-b,0)}
    app-mail-app:is([data-layout='duo-up'],[data-layout='duo-side'],[data-layout='compact']) app-chat-picker{--mp-b:var(--em-r-sheet)}
    app-chat-picker>app-sheet .sheet__grab{width:36px;height:5px;background:var(--em-c-faint)}
    app-chat-picker.mp-t>app-sheet .sheet__head h2{font:var(--mp-name)}
    app-chat-picker>app-sheet .sheet__close{color:var(--em-c-ink2)}
    app-chat-picker.mp-t .mp__field{height:auto;padding:4px 16px 8px;border:0}
    app-chat-picker.mp-t .mp__box{height:40px;padding:0 8px 0 12px;gap:8px;border-radius:var(--em-r-capsule);background:var(--em-c-tile-on-theirs)}
    app-chat-picker.mp-t .mp__box input{font-size:var(--em-fs-body)}
    app-chat-picker.mp-t .mp__list{max-height:none;padding-top:0}
    app-chat-picker.mp-t .mp__row{min-height:60px}
    /* Folded sideways (compact): no title row, Annuleer beside the field, lines of 56. */
    app-mail-app[data-layout='compact'] app-chat-picker>app-sheet .sheet__head{display:none}
    :is(app-mail-app[data-layout='compact'] app-chat-picker,app-chat-picker .is-kb-short) .mp__cancel{display:block}
    :is(app-mail-app[data-layout='compact'] app-chat-picker,app-chat-picker .is-kb-short) .mp__box{height:36px}
    :is(app-mail-app[data-layout='compact'] app-chat-picker,app-chat-picker .is-kb-short) .mp__row{min-height:56px}
    /* Above the keyboard (keyboard-fit.ts): the card stands from the top of what is visible, never under the keyboard; the
       field stays on top and the people scroll under it. !important: a keyboard is a passing state over every pose's own
       placement (the Duo's pages keep their sides). The native title and items stand aside while a sheet is open (the
       contract's overlay): a strip pose starts at 24 pt. */
    app-chat-picker .overlay.is-kb{align-items:flex-start!important;padding-top:calc(var(--kb-vv-top,0px) + var(--safe-t,0px) + 6px)!important}
    :root[data-host][data-host-strip] app-chat-picker .overlay.is-kb{--safe-t:24px}
    app-chat-picker .overlay.is-kb>.sheet{max-height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px) - 12px)!important}
    app-chat-picker .overlay.is-kb .sheet__head{min-height:44px;padding-block:0}
    app-chat-picker .overlay.is-kb>.sheet>.sheet__body{padding-top:0;padding-bottom:4px}
    /* A short visible height (not on the open Duo's two pages, where the card keeps its page): the whole screen, and only
       the field and the people. */
    :root:not([data-duo-open='side']) app-chat-picker .overlay.is-kb-short{padding:calc(var(--kb-vv-top,0px) + var(--safe-t,0px)) env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)!important}
    :root:not([data-duo-open='side']) app-chat-picker .overlay.is-kb-short>.sheet{width:100%;max-width:none!important;height:calc(var(--kb-vv-h,100dvh) - var(--safe-t,0px));max-height:none!important;border-radius:0!important}
    app-chat-picker .overlay.is-kb-short :is(.sheet__grab,.sheet__head,.mp__label){display:none}
    app-chat-picker .overlay.is-kb-short>.sheet>.sheet__body{padding-bottom:0!important}
    app-chat-picker .overlay.is-kb-short .mp__field{padding-block:4px}
  `,
})
export class ChatPicker {
  readonly desktop = inject(DesktopViewport);
  private readonly api = inject(ChatApi);
  private readonly duo = inject(DuoCanvas);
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
  /** The first answer is in (until then three skeleton lines hold the place). */
  readonly settled = signal(false);

  /** A typed address that none of the people shown has: it can be written to as it is. */
  readonly newAddress = computed(() => {
    const typed = this.query().trim().toLocaleLowerCase('en');
    return validAddress(typed) && !this.people().some((person) => person.email?.toLocaleLowerCase('en') === typed) ? typed : null;
  });
  /**
   * The lines in their groups, in the order they stand: the typed address first ("Gebruik dit adres": Enter writes to
   * what was typed), then "Recent" before anything is asked, else "Relaties" and "Adressen", then "Nieuw contact" once
   * something is typed.
   */
  readonly groups = computed<PickGroup[]>(() => {
    const groups: PickGroup[] = [];
    let index = 0;
    const add = (id: string, label: string | null, options: PickOption[]): void => {
      if (options.length) groups.push({ id, label, entries: options.map((option) => ({ option, index: index++ })) });
    };
    const lines = (people: ChatRecipient[]): PickOption[] => people.map((person) => ({ kind: 'person', id: `p:${person.key}`, person }));
    const address = this.newAddress();
    if (address) add('address', null, [{ kind: 'address', id: 'address', address }]);
    const people = this.people();
    if (this.asked() === '') {
      add('recent', 'Recent', lines(people));
    } else {
      add('relations', 'Relaties', lines(people.filter((person) => !!person.party)));
      add('addresses', 'Adressen', lines(people.filter((person) => !person.party)));
    }
    if (this.query().trim()) add('contact', null, [{ kind: 'contact', id: 'contact' }]);
    return groups;
  });
  readonly options = computed<PickOption[]>(() => this.groups().flatMap((group) => group.entries.map((entry) => entry.option)));
  /** The line Enter chooses: where the arrows or the pointer went, else the first one. */
  private readonly moved = signal<number | null>(null);
  readonly active = computed(() => Math.min(this.options().length - 1, this.moved() ?? 0));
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
   * once that answer is on screen, on the line it puts first. Typing on, an arrow, the pointer or a failed answer lets
   * go of it.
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
    /* The pointer walks the lines as the arrows do (one tinted line, the one Enter takes). A plain listener: a moving
       mouse runs no change detection unless the line under it changes. Only a mouse that really moved counts (the first
       report after opening, and the ones a browser sends when the list scrolls or changes under a resting mouse, do not). */
    let list: HTMLElement | null = null;
    let lastX: number | null = null;
    let lastY: number | null = null;
    const hover = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return;
      const still = lastX === null || (event.clientX === lastX && event.clientY === lastY);
      lastX = event.clientX;
      lastY = event.clientY;
      if (still) return;
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('.mp__row') : null;
      const index = row ? Number(row.dataset['i']) : NaN;
      if (!Number.isInteger(index) || index === this.active()) return;
      this.enterFor.set(null);
      this.moved.set(index);
    };
    afterNextRender(() => {
      const root = this.host.nativeElement;
      list = root.querySelector<HTMLElement>('.mp__list');
      list?.addEventListener('pointermove', hover, { passive: true });
      /* The open Duo held sideways: the sheet lies on the right page, where the chat will open (reference 2.25). */
      if (this.duo.pose() === 'side') root.querySelector<HTMLElement>('.overlay')?.setAttribute('data-side', 'right');
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
      list?.removeEventListener('pointermove', hover);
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
      this.settled.set(true);
      this.people.set(found.filter((person) => !seen.has(person.key) && !!seen.add(person.key)));
      this.asked.set(words);
      this.failed.set(false);
    } catch {
      if (version !== this.version || this.destroyed) return;
      /* The same words may be asked again: the next keystroke tries anew. An Enter that waited for them takes nothing. */
      this.asking = null;
      this.settled.set(true);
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
      const count = this.options().length;
      if (!count) return;
      this.enterFor.set(null);
      this.moved.set((this.active() + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
      afterNextRender(() => this.host.nativeElement.querySelector('.mp__row.is-active')?.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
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

  /** The quiet line under a name: the kind of relation (or the one fact the server has), and the address a first mail goes to. */
  lineOf(person: ChatRecipient): string {
    const kind = person.party ? PARTY_LABEL[person.party.type].toLocaleLowerCase('nl') : person.meta;
    const address = person.email ? (person.email === person.name ? null : person.email) : 'geen e-mailadres';
    return [kind, address].filter(Boolean).join(' · ');
  }
}
