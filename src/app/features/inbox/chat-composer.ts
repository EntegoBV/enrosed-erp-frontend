import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injectable, Injector, afterNextRender, afterRenderEffect, computed, effect, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import { Auth } from '../../core/api/auth';
import {
  ChatApi, parseChatKey, type ChatDetail, type ChatKey, type ChatSendInput, type ChatSendResult, type ChatSender, type ChatSubject,
} from '../../core/api/chat-api';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { formatBytes } from '../../shared/format-bytes';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { fillTemplate, type TemplateFacts } from './crm-model';
import { MAX_ATTACHMENT_BYTES, middleCut, parseAddresses, rowTime, validAddress } from './inbox-model';

/** The languages "Vertaal" offers when a chat's own language is not known (or is Dutch). */
const CHAT_LANGUAGES: readonly { id: string; label: string }[] = [
  { id: 'en', label: 'Engels' }, { id: 'fr', label: 'Frans' }, { id: 'de', label: 'Duits' }, { id: 'es', label: 'Spaans' }, { id: 'it', label: 'Italiaans' },
  { id: 'pl', label: 'Pools' }, { id: 'pt', label: 'Portugees' }, { id: 'tr', label: 'Turks' }, { id: 'el', label: 'Grieks' }, { id: 'nl', label: 'Nederlands' },
];

/** "Engels" for en; the code in capitals for a language the list does not name; null without one. */
function chatLanguageName(code: string | null | undefined): string | null {
  if (!code) return null;
  return CHAT_LANGUAGES.find((entry) => entry.id === code.toLowerCase())?.label ?? code.toUpperCase();
}

/** "Re: Offerte rozen": the subject an answer carries, without a second "Re:". */
function replySubject(subject: string | null | undefined): string {
  const text = (subject ?? '').trim();
  if (!text) return 'Re:';
  return /^(re|aw|antw|sv)\s*:/i.test(text) ? text : `Re: ${text}`;
}

/** What Claude's translation or concept replaced, kept one tap away above the text field. */
interface ComposerAside {
  label: string;
  text: string;
  /** The text that goes back into the field; null when there is nothing to put back. */
  restore: string | null;
  /** The words on the button that puts it back. */
  back: string;
}

/** What someone was writing in a chat: kept while they look at another chat, gone once it is sent. */
interface ChatDraft {
  body: string;
  /** The conversation the answer goes into: null is the chat's own choice (its newest), 'new' a new subject. */
  target: number | 'new' | null;
  /** That conversation as it was last listed: the answer stays there when it leaves the chat's list (its mail moved on). */
  held: ChatSubject | null;
  subject: string;
  /** Recipients changed by hand; null follows the conversation's own. */
  to: string[] | null;
  cc: string[] | null;
  /** The sender chosen by hand (mailbox and address); null follows the chat's own. */
  from: string | null;
  /** The language "Vertaal" was last asked for in a chat whose own language is not known. */
  lang: string | null;
  aside: ComposerAside | null;
  /**
   * The chat's newest mail (its time) when the conversation, subject or address came with the start (a person picked
   * on a relation's card or in the picker, a reminder); null when they are the chat's own or the writer's.
   */
  picked: string | null;
}

/**
 * Unsent text per chat, for as long as the app stays open and the same person is signed in: signing out (or someone
 * else signing in on the same screen, a shared office PC) leaves nothing half-written behind for the next person.
 * Files are not kept: a File cannot outlive its picker.
 */
@Injectable({ providedIn: 'root' })
export class ChatDrafts {
  private readonly auth = inject(Auth);
  private readonly drafts = new Map<ChatKey, ChatDraft>();
  private readonly holding = signal(false);
  /** Whose drafts these are. */
  private owner: string | null = null;
  /**
   * True while some chat holds unsent text. The mail app marks itself unsaved with it (data-unsaved), so a newer build
   * never reloads the page under a half-written answer (core/platform/fresh-build.ts).
   */
  readonly dirty = this.holding.asReadonly();

  constructor() {
    /* Signing out empties them at once; every use below checks again, whatever ran first. */
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.mine(user));
    });
  }

  get(key: ChatKey): ChatDraft | null { this.mine(); return this.drafts.get(key) ?? null; }
  set(key: ChatKey, draft: ChatDraft): void { this.mine(); this.drafts.set(key, draft); this.recount(); }
  clear(key: ChatKey): void { this.mine(); this.drafts.delete(key); this.recount(); }
  /** A chat got another key (linked, unlinked): what was being written goes with it. */
  move(from: ChatKey, to: ChatKey): void {
    this.mine();
    const draft = this.drafts.get(from);
    if (!draft || from === to) return;
    this.drafts.delete(from);
    if (!this.drafts.has(to)) this.drafts.set(to, draft);
    this.recount();
  }
  /** The drafts are those of whoever is signed in now: another person, or nobody, starts without any. */
  private mine(user: string | null = untracked(() => this.auth.user()?.username ?? null)): void {
    if (user === this.owner) return;
    this.owner = user;
    this.drafts.clear();
    this.recount();
  }
  private recount(): void {
    let any = false;
    for (const draft of this.drafts.values()) if (draft.body.trim()) { any = true; break; }
    this.holding.set(any);
  }
}

const senderId = (sender: ChatSender): string => `${sender.mailboxId}|${sender.email}`;

/**
 * The writing bar of a chat (round 7; Emre: "het moet echt gelijk whatsapp zijn", "ik moet ook snel zelf typen en
 * kunnen vertalen vooraleer ik verzend"). Always there under the mails: a "+" (Onderwerp en ontvangers, Bijlage,
 * Sjabloon, Concept van Claude, Notitie, Taak), the text and the send button. Plain text only: the server adds the
 * signature and, in an answer, the quoted mail. At rest it is that one row (round 8), and send stays at the row's end
 * whatever is attached: the files stand in a row of their own above it that scrolls sideways, each name cut in its
 * middle. The bar is never wider than its column.
 *
 * Where the mail goes stands above the text only when it is not the plain answer (a person picked, a new subject, a
 * sender chosen by hand) or while the details are open: one compact line, "Re: <onderwerp>", led by "Aan <naam>" when
 * the mail goes to someone the chat does not answer by itself, with "van <adres>" when the mailbox can send from more
 * than one address and it fits whole beside the subject (the subject goes first). A tap on it (or the "+"'s first
 * row) opens the details, and the cursor stays in the text: Onderwerp (answer
 * in one of the chat's conversations, or a new subject, which may stay empty: the server then makes one from the
 * first line), Aan, Van (the mailbox's own address or one of its Gmail "send mail as" identities) and Cc. Recipients
 * nobody touched follow the conversation; the sender starts as the address the other side wrote to. An answer stays
 * with the conversation it was going into, also when that conversation leaves the chat's list (its mail was linked
 * elsewhere while the answer was being written). Where a start pointed the answer (a person picked on a relation's
 * card or in the picker) holds for that start only: left before anything is written, or overtaken by newer mail
 * before anything is written, the bar answers as the chat does by itself again.
 * Vertaal (a round globe with the language's code beside send, only when the server has a key for Claude and there
 * is text) puts what was typed into the chat's language while it streams in; a chat whose language is not known, or
 * is Dutch, asks which language first. The own text stays above the field as "Je tekst" with "Terugzetten" (one line
 * on a phone; a tap on it opens it). A concept from Claude lands the same way, with its Dutch reading above the
 * field. Nothing is ever sent by Claude: every text waits for the send button.
 * Enter is a new line; Cmd/Ctrl+Enter sends. What is typed is kept per chat while the app is open (ChatDrafts).
 *
 * The host element has no box of its own (display: contents): the bar is this component's own element, sticky at the
 * foot of the pane it scrolls in or, on a phone (`fixed`), fixed to the window's foot above the keyboard, between the
 * side insets; the chat hands the measures down as custom properties (--ibx-kb, --ibx-pane-pb, --ibx-safe-b,
 * --ibx-vh, --ibx-pad). The text grows to five lines, then scrolls; on a short screen (`short`: a phone held
 * sideways, a keyboard up) to three (two with the details open). The whole bar keeps the mail being answered in
 * sight: never taller than the height in sight less 200 px (120 px when short); the details and Claude's strip give
 * way first. The menus are drawn beside the bar, never inside it: the bar stacks on its own.
 */
@Component({
  selector: 'app-chat-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, ContextMenu],
  host: {
    '[class.is-fixed]': 'fixed()', '[class.is-phone]': 'phone()', '[class.is-short]': 'short()', '[class.is-open]': 'open()', '[class.is-drop]': 'dropping()',
  },
  template: `
    <div #bar class="cc" (dragover)="dragOver($event)" (dragleave)="dropping.set(false)" (drop)="drop($event)">
      <form class="cc__in" novalidate (submit)="$event.preventDefault(); send()">
        @if (lineShown()) {
          <!-- Where the mail goes, only when that is not the plain answer: one compact line. A tap opens or folds the
               details and leaves the cursor in the text (the keyboard stays). -->
          <div class="cc__top">
            <button class="cc__line" type="button" [attr.aria-expanded]="open()" title="Onderwerp en ontvangers" (pointerdown)="$event.preventDefault()"
                    (mousedown)="$event.preventDefault()" (click)="toggle()">
              <span class="cc__words">
                <span class="cc__subject">@if (lineTo(); as person) {<b class="cc__to">Aan {{ person }}</b> · }{{ lineSubject() }}</span>
                @if (fromShown(); as sender) { <span class="cc__from">van {{ sender.email }}</span> }
              </span>
              <app-icon [name]="open() ? 'chevron-up' : 'chevron-down'" [size]="14" />
            </button>
          </div>
        }

        @if (open()) {
          <!-- Van before Cc: the sender (his aliases) matters more than a copy, and a short screen shows the first rows.
               A choice shows what is chosen, cut with an ellipsis when it is long; the list itself lies invisibly over it. -->
          <div class="cc__details">
            @if (choices().length) {
              <label class="cc__d cc__d--subject">
                <span class="cc__dl">Onderwerp</span>
                <span class="cc__pick">
                  <span class="cc__pick-text" aria-hidden="true">{{ chosenSubject() }}</span><app-icon name="chevron-down" [size]="14" />
                  <select aria-label="Onderwerp" (change)="pickTarget($any($event.target).value)">
                    @for (entry of choices(); track entry.threadId) {
                      <option [value]="entry.threadId" [selected]="targetSubject()?.threadId === entry.threadId">{{ subjectOption(entry) }}</option>
                    }
                    <option value="new" [selected]="isNew()">Nieuw onderwerp</option>
                  </select>
                </span>
              </label>
            }
            @if (isNew()) {
              <label class="cc__d cc__d--subject">
                <span class="cc__dl">{{ choices().length ? 'Nieuw' : 'Onderwerp' }}</span>
                <!-- Enter in a one-line field would send the form: here it only ends the typing. -->
                <input class="cc__plain" type="text" maxlength="250" autocomplete="off" placeholder="Mag leeg blijven" aria-label="Nieuw onderwerp"
                       [value]="subject()" (input)="subject.set($any($event.target).value)" (keydown.enter)="$event.preventDefault()" />
              </label>
            }
            <div class="cc__d" (click)="toField.focus()">
              <span class="cc__dl">Aan</span>
              <!-- Chips by position: a chip holds nothing of its own, and another conversation replaces them all at once. -->
              <span class="cc__chips">
                @for (address of to(); track $index) {
                  <span class="cc__chip"><span class="cc__chip-text" [attr.title]="address">{{ address }}</span><button type="button" [attr.aria-label]="address + ' weghalen'"
                        (click)="$event.stopPropagation(); remove('to', address)">×</button></span>
                }
                <input #toField class="cc__plain cc__address" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Aan"
                       [class.is-wrong]="toWrong()" [placeholder]="to().length ? '' : toHint()" [value]="toText()" (input)="typed('to', $any($event.target).value)"
                       (keydown)="addressKey('to', $event)" (blur)="commit('to')" (paste)="pasted('to', $event)" />
              </span>
            </div>
            @if (fromOptions().length > 1) {
              <label class="cc__d">
                <span class="cc__dl">Van</span>
                <span class="cc__pick">
                  <span class="cc__pick-text" aria-hidden="true">{{ from()?.email }}</span><app-icon name="chevron-down" [size]="14" />
                  <select aria-label="Van" (change)="fromOverride.set($any($event.target).value)">
                    @for (sender of fromOptions(); track idOf(sender)) {
                      <option [value]="idOf(sender)" [selected]="from() === sender">{{ sender.email }}</option>
                    }
                  </select>
                </span>
              </label>
            }
            <div class="cc__d" (click)="ccField.focus()">
              <span class="cc__dl">Cc</span>
              <span class="cc__chips">
                @for (address of cc(); track $index) {
                  <span class="cc__chip"><span class="cc__chip-text" [attr.title]="address">{{ address }}</span><button type="button" [attr.aria-label]="address + ' weghalen'"
                        (click)="$event.stopPropagation(); remove('cc', address)">×</button></span>
                }
                <input #ccField class="cc__plain cc__address" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Cc"
                       [class.is-wrong]="ccWrong()" [value]="ccText()" (input)="typed('cc', $any($event.target).value)"
                       (keydown)="addressKey('cc', $event)" (blur)="commit('cc')" (paste)="pasted('cc', $event)" />
              </span>
            </div>
          </div>
        }

        @if (status(); as words) {
          <p class="cc__status" role="status"><app-icon class="cc__spin" name="refresh" [size]="13" />{{ words }}</p>
        }
        @if (aside(); as kept) {
          <!-- What Claude replaced or what the concept says in Dutch: beside the text, never part of the mail. On a phone
               one line; a tap on the text opens it. -->
          <div class="cc__aside" [class.is-open]="asideOpen()">
            <span class="cc__aside-head">
              <span class="cc__aside-label">{{ kept.label }}</span>
              @if (kept.restore !== null) {
                <button class="cc__aside-btn" type="button" [disabled]="busy() !== null" (pointerdown)="$event.preventDefault()" (mousedown)="$event.preventDefault()"
                        (click)="restore()">{{ kept.back }}</button>
              }
              <button class="cc__x" type="button" aria-label="Verbergen" (pointerdown)="$event.preventDefault()" (mousedown)="$event.preventDefault()" (click)="aside.set(null)">
                <app-icon name="close" [size]="13" /></button>
            </span>
            <p class="cc__aside-text" role="button" tabindex="0" [attr.aria-expanded]="asideOpen()" (pointerdown)="$event.preventDefault()" (mousedown)="$event.preventDefault()"
               (click)="asideOpen.set(!asideOpen())" (keydown.enter)="asideOpen.set(!asideOpen())">{{ kept.text }}</p>
          </div>
        }
        @if (files().length) {
          <!-- The files: one row that scrolls sideways by itself; a long name is cut in its middle and keeps its extension. -->
          <ul class="cc__files" aria-label="Bijlagen">
            @for (file of files(); track $index) {
              <li class="cc__file" [attr.title]="file.name"><app-icon name="clip" [size]="14" />
                <span class="cc__file-name" role="text" [attr.aria-label]="file.name"><span class="cc__fn cc__fn--long">{{ cut(file.name, 34) }}</span><span
                      class="cc__fn cc__fn--short">{{ cut(file.name, 22) }}</span></span>
                <span class="cc__file-size">· {{ bytes(file.size) }}</span>
                <button type="button" [attr.aria-label]="file.name + ' weghalen'" (click)="removeFile($index)">×</button></li>
            }
          </ul>
        }

        <!-- "+", the text, Vertaal and send: one row, send always at its end. -->
        <div class="cc__row">
          <button class="cc__round" type="button" aria-haspopup="menu" aria-label="Toevoegen" title="Toevoegen" (click)="openPlus($event)">
            <app-icon name="plus" [size]="phone() ? 22 : 18" /></button>
          <textarea #field class="cc__field" rows="1" aria-label="Je bericht" placeholder="Bericht" enterkeyhint="enter" [readOnly]="sending()"
                    [value]="stream() ?? body()" (input)="typedBody($any($event.target))" (keydown)="bodyKey($event)"></textarea>
          @if (ai() && body().trim()) {
            <!-- The writer's own text in the other side's language, before it is sent: the language's code on a globe. -->
            <button class="cc__tr" type="button" [disabled]="busy() !== null || sending()" [attr.aria-haspopup]="chatLanguage() ? null : 'menu'"
                    [attr.aria-label]="translateTitle()" [attr.title]="translateTitle()" (pointerdown)="$event.preventDefault()" (mousedown)="$event.preventDefault()"
                    (click)="translate($event)">
              <app-icon [class.cc__spin]="busy() === 'translate'" [name]="busy() === 'translate' ? 'refresh' : 'globe'" [size]="targetCode() ? 14 : 18" />
              @if (targetCode(); as code) { <span class="cc__code">{{ code }}</span> }
            </button>
          }
          <button class="cc__round cc__send" type="submit" [disabled]="!canSend()" aria-label="Versturen" title="Versturen (⌘ Enter)" (mousedown)="$event.preventDefault()">
            <app-icon [class.cc__spin]="sending()" [name]="sending() ? 'refresh' : 'send'" [size]="phone() ? 20 : 16" /></button>
        </div>
        <input #picker type="file" multiple hidden (change)="picked($any($event.target))" />
      </form>
    </div>

    <!-- Menus beside the bar, never inside it; one way out of each: its ×. -->
    @if (plusMenu() !== false) {
      <app-context-menu title="Toevoegen" [items]="plusItems()" [anchor]="plusMenu() || null" [variant]="phone() ? 'ios' : 'default'"
                        (pick)="pickPlus($event.id)" (closed)="plusMenu.set(false)" />
    }
    @if (templateMenu() !== false) {
      <app-context-menu title="Sjabloon" [items]="templateItems()" [anchor]="templateMenu() || null" [variant]="phone() ? 'ios' : 'default'"
                        (pick)="pickTemplate($event.id)" (closed)="templateMenu.set(false)" />
    }
    @if (languageMenu() !== false) {
      <app-context-menu title="Vertaal naar" [items]="languageItems()" [anchor]="languageMenu() || null" [variant]="phone() ? 'ios' : 'default'"
                        (pick)="pickLanguage($event.id)" (closed)="languageMenu.set(false)" />
    }
  `,
  styles: `
    :host { display: contents; }
    /* In a pane: sticky at its foot. Sticky already keeps it inside the pane's own bottom padding, so only a keyboard
       that reaches above that padding lifts it further (adding the padding again lifted it twice). Its ground reaches
       down to the pane's foot: no mail shows under it. Never wider than its column, and never scrolled sideways: what
       does not fit is cut in its own row (the files) or ends in an ellipsis. */
    .cc { position: sticky; bottom: max(0px, var(--ibx-kb, 0px) - var(--ibx-pane-pb, 0px)); z-index: 4; min-width: 0; margin: 0 calc(-1 * var(--ibx-pad, 24px));
      padding: 4px var(--ibx-pad, 24px) 12px; overflow-x: clip; overflow-clip-margin: 4px; }
    .cc::before { content: ''; position: absolute; inset: 0 0 calc(-1 * max(var(--ibx-pane-pb, 0px), var(--ibx-kb, 0px))); z-index: -1;
      background: linear-gradient(to bottom, transparent, var(--ibx-pane-bg, var(--bg)) 14px); }
    /* On a phone: fixed to the window's foot, lifted by the keyboard, between the side insets (never under the app's
       strip); glass on the pseudo-element only (the bar holds no fixed children, the menus stand beside it). */
    :host(.is-fixed) .cc { position: fixed; right: var(--safe-r, 0px); bottom: var(--ibx-kb, 0px); left: var(--safe-l, 0px); z-index: 38; margin: 0;
      padding: 4px 8px calc(4px + var(--ibx-safe-b, var(--safe-b, 0px))); }
    :host(.is-fixed) .cc::before { inset: 0; border-top: .5px solid var(--ios-sep, var(--line)); background: var(--ios-glass, var(--bg));
      backdrop-filter: var(--ios-glass-filter, none); -webkit-backdrop-filter: var(--ios-glass-filter, none); }
    /* A column that never grows to what it holds (a long file name made it 462 px wide on a 382 px page), with a cap on
       the whole bar (its own 8 px of padding counted): the details and Claude's strip give way (they scroll inside)
       before the bar climbs over the chat. */
    .cc__in { container: cc-bar / inline-size; display: flex; flex-direction: column; gap: 4px; min-width: 0; max-height: calc(var(--ibx-vh, 100vh) - 208px);
      margin: 0 auto; overflow-x: clip; overflow-clip-margin: 4px; }
    .cc__in > * { flex: none; min-width: 0; }
    .cc__in > :is(.cc__details, .cc__aside) { flex: 0 1 auto; min-height: 0; }
    :host(.is-short) .cc__in { max-height: calc(var(--ibx-vh, 100vh) - 128px); }
    :host(.is-fixed) .cc__in { max-width: var(--page-col, none); }

    /* ---- where the mail goes, only when that is not the plain answer: one compact chip that opens the details. The
            subject (with the person, when the mail goes to someone the chat does not answer by itself) is cut with an
            ellipsis; the sender stands beside it only when it fits whole. */
    .cc__top { display: flex; min-width: 0; }
    .cc__line { position: relative; display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; height: 26px; padding: 0 10px; border: 0;
      border-radius: 999px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); font: inherit; font-size: 12.5px; font-weight: 600;
      text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .cc__words { display: flex; flex: 0 1 auto; flex-wrap: wrap; align-content: flex-start; column-gap: 6px; min-width: 0; height: 100%; overflow: hidden; line-height: 26px; }
    .cc__subject { flex: 0 1 auto; min-width: 0; overflow: hidden; color: var(--ink-2); text-overflow: ellipsis; white-space: nowrap; }
    .cc__to { color: var(--ink); font-weight: 700; }
    .cc__from { flex: none; white-space: nowrap; }
    .cc__from::before { content: '·'; margin-right: 6px; }
    .cc__line app-icon { flex: none; }
    .cc__spin { animation: cc-spin .8s linear infinite; }
    @keyframes cc-spin { to { transform: rotate(360deg); } }

    /* ---- the details: subject, recipients, sender. A shadow at an edge says more rows wait there (the covers scroll
            with the rows and hide it at the ends). */
    .cc__details { display: grid; align-content: start; min-width: 0; max-height: calc(var(--ibx-vh, 100vh) * .3); overflow-y: auto; overscroll-behavior: contain;
      border: 1px solid var(--line); border-radius: 14px; background: linear-gradient(var(--surface) 30%, transparent) top / 100% 28px no-repeat local,
      linear-gradient(transparent, var(--surface) 70%) bottom / 100% 28px no-repeat local,
      linear-gradient(color-mix(in srgb, var(--ink) 12%, transparent), transparent) top / 100% 10px no-repeat scroll,
      linear-gradient(transparent, color-mix(in srgb, var(--ink) 12%, transparent)) bottom / 100% 10px no-repeat scroll, var(--surface); }
    .cc__d { display: flex; align-items: flex-start; gap: 10px; min-width: 0; padding: 4px 12px; border-top: 1px solid var(--line); cursor: text; }
    .cc__d:first-child { border-top: 0; }
    .cc__dl { flex: none; width: 70px; padding-top: 6px; color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .cc__plain { flex: 1; min-width: 0; height: 30px; padding: 0; border: 0; background: transparent; color: var(--ink); font: inherit; font-size: 13.5px; outline: none; }
    /* A choice (Onderwerp, Van): the chosen value as text that ends in an ellipsis when it is long (a select cannot),
       the native list lying invisibly over the whole row's value; 16 px in it, so a phone does not zoom. */
    .cc__pick { position: relative; display: flex; flex: 1; align-items: center; gap: 4px; min-width: 0; height: 30px; color: var(--ink); font-size: 13.5px; cursor: pointer; }
    .cc__pick-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cc__pick app-icon { flex: none; color: var(--muted); }
    .cc__pick select { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0; font: inherit; font-size: 16px; cursor: pointer; }
    .cc__pick:has(select:focus-visible) { border-radius: 6px; outline: 2px solid var(--rose); outline-offset: 2px; }
    .cc__chips { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 5px; min-width: 0; padding: 2px 0; }
    /* A long address keeps to one line (cut at its end), with room beside it for the field. */
    .cc__chip { display: inline-flex; align-items: center; gap: 2px; min-width: 0; max-width: calc(100% - 30px); min-height: 26px; padding: 0 3px 0 10px; border-radius: 999px;
      background: color-mix(in srgb, var(--ink) 6%, var(--surface)); color: var(--ink); font-size: 12.5px; font-weight: 600; }
    .cc__chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cc__chip button, .cc__file button { display: grid; flex: none; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%;
      background: transparent; color: var(--muted); font: inherit; font-size: 16px; line-height: 1; cursor: pointer; }
    /* Beside a chip the field stays small until it is typed in: the row is one line high while nothing is typed. */
    .cc__address { flex: 1 1 24px; min-width: 24px; height: 26px; }
    .cc__address:only-child, .cc__address:focus, .cc__address.is-wrong { flex-basis: 120px; min-width: min(120px, 100%); }
    .cc__address.is-wrong { color: var(--danger); }

    /* ---- what Claude is doing, what it replaced, the files */
    .cc__status { display: flex; align-items: center; gap: 6px; margin: 0; padding: 0 4px; color: var(--rose-dark); font-size: 12.5px; font-weight: 650; }
    .cc__aside { display: grid; gap: 2px; min-width: 0; padding: 6px 8px 8px 12px; overflow-y: auto; border-radius: 14px; background: color-mix(in srgb, var(--rose) 7%, var(--surface));
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rose) 18%, transparent); }
    .cc__aside-head { display: flex; align-items: center; gap: 6px; min-height: 24px; color: var(--rose-dark); font-size: 11.5px; font-weight: 720; }
    .cc__aside-label { flex: 1; min-width: 0; }
    .cc__aside-btn { position: relative; flex: none; height: 24px; padding: 0 10px; border: 0; border-radius: 999px; background: var(--surface); color: var(--rose-dark);
      font: inherit; font-weight: 700; cursor: pointer; }
    .cc__x { position: relative; display: grid; flex: none; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; }
    .cc__aside-text { max-height: 64px; margin: 0; overflow-y: auto; color: var(--ink-2); font-size: 13px; line-height: 1.45; white-space: pre-line; overflow-wrap: anywhere; outline: none; }
    /* The files: one row above the field that scrolls sideways inside itself (no bar), its end fading out; a file is
       never wider than the row. Room at the row's end lets the last file scroll clear of the fade. */
    .cc__files { display: flex; gap: 6px; margin: 0; padding: 3px 0; list-style: none; overflow: auto hidden; overscroll-behavior-x: contain; scrollbar-width: none;
      -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent); }
    .cc__files::-webkit-scrollbar { display: none; }
    .cc__files::after { content: ''; flex: none; width: 10px; }
    .cc__file { display: inline-flex; flex: none; align-items: center; gap: 6px; max-width: 100%; height: 30px; padding: 0 4px 0 10px; border: 1px solid var(--line);
      border-radius: 9px; background: var(--surface); color: var(--ink-2); font-size: 12.5px; font-weight: 600; white-space: nowrap; }
    .cc__file > app-icon { flex: none; color: var(--muted); }
    .cc__file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .cc__fn--short { display: none; }
    .cc__file-size { flex: none; color: var(--muted); font-weight: 500; }

    /* ---- the row: "+", the text, Vertaal, send (send always at its end) */
    .cc__row { display: flex; align-items: flex-end; gap: 6px; min-width: 0; }
    .cc__round { position: relative; display: grid; flex: none; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%;
      background: color-mix(in srgb, var(--ink) 6%, var(--surface)); color: var(--ink-2); cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .cc__send { background: var(--rose); color: #fff; }
    .cc__send:disabled { background: color-mix(in srgb, var(--ink) 9%, var(--surface)); color: var(--muted-2); cursor: default; }
    /* Vertaal: a round globe with the language's code under it, beside send. */
    .cc__tr { position: relative; display: flex; flex: none; flex-direction: column; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0;
      border: 0; border-radius: 50%; background: var(--rose-soft); color: var(--rose-dark); font: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .cc__tr:disabled { opacity: .6; cursor: progress; }
    .cc__code { margin-top: 1px; font-size: 9.5px; font-weight: 800; letter-spacing: .04em; line-height: 1; }
    /* Five lines at most, then the text scrolls (three on a short screen, two with the details open there). */
    .cc__field { display: block; flex: 1; min-width: 0; min-height: 36px; max-height: 116px; padding: 7px 14px; border: 1px solid var(--line-strong);
      border-radius: 18px; background: var(--surface); color: var(--ink); font: inherit; font-size: 14.5px; line-height: 20px; resize: none; outline: none; overflow-y: auto; }
    .cc__field:focus { border-color: var(--rose); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 16%, transparent); }
    .cc__field:read-only { color: var(--ink-2); }
    :host(.is-short) .cc__field { max-height: 76px; }
    :host(.is-short.is-open) .cc__field { max-height: 56px; }
    :host(.is-drop) .cc__field { border-color: var(--rose); border-style: dashed; background: var(--rose-soft); }
    .cc__line:focus-visible, .cc__tr:focus-visible, .cc__round:focus-visible, .cc__aside-btn:focus-visible, .cc__x:focus-visible, .cc__chip button:focus-visible,
    .cc__file button:focus-visible, .cc__aside-text:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    @media (hover: hover) {
      .cc__line:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink-2); }
      .cc__tr:not(:disabled):hover { background: color-mix(in srgb, var(--rose) 20%, var(--surface)); }
      .cc__round:not(.cc__send):hover { background: color-mix(in srgb, var(--ink) 11%, var(--surface)); color: var(--ink); }
      .cc__send:not(:disabled):hover { background: var(--rose-dark); }
      .cc__chip button:hover, .cc__file button:hover, .cc__x:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); }
    }

    /* ---- phone: 16 px fields, 44 px rows and targets (a small control reaches 44 through its ::after; the look stays) */
    :host(.is-phone) .cc { padding-bottom: calc(4px + var(--ibx-safe-b, 0px)); }
    :host(.is-phone.is-fixed) .cc { padding-bottom: calc(4px + var(--ibx-safe-b, var(--safe-b, 0px))); }
    :host(.is-phone) .cc__line { height: 30px; padding: 0 12px; font-size: 13.5px; }
    :host(.is-phone) .cc__words { line-height: 30px; }
    :host(.is-phone) .cc__line::after { content: ''; position: absolute; inset: -7px 0; }
    :host(.is-phone) .cc__tr::after { content: ''; position: absolute; inset: -4px; }
    :host(.is-phone) .cc__code { font-size: 10px; }
    :host(.is-phone) .cc__d { align-items: center; min-height: 44px; padding: 6px 12px; }
    :host(.is-phone) .cc__dl { width: 84px; padding-top: 0; font-size: 15px; }
    :host(.is-phone) .cc__plain, :host(.is-phone) .cc__pick { height: 32px; font-size: 16px; }
    :host(.is-phone) .cc__chip { min-height: 32px; font-size: 14px; }
    :host(.is-phone) .cc__chip button, :host(.is-phone) .cc__file button { position: relative; width: 30px; height: 30px; font-size: 19px; }
    :host(.is-phone) .cc__chip button::after, :host(.is-phone) .cc__file button::after { content: ''; position: absolute; inset: -7px; }
    :host(.is-phone) .cc__address { height: 32px; }
    :host(.is-phone) .cc__status { font-size: 14px; }
    :host(.is-phone) .cc__aside-head { min-height: 30px; font-size: 13px; }
    :host(.is-phone) .cc__aside-btn { height: 30px; padding: 0 12px; }
    :host(.is-phone) .cc__x { width: 30px; height: 30px; }
    :host(.is-phone) .cc__aside-btn::after { content: ''; position: absolute; inset: -7px -4px; }
    :host(.is-phone) .cc__x::after { content: ''; position: absolute; inset: -7px; }
    :host(.is-phone) .cc__file { height: 38px; font-size: 14px; }
    :host(.is-phone) .cc__round { width: 44px; height: 44px; }
    :host(.is-phone) .cc__field { min-height: 44px; max-height: 132px; padding: 10px 16px; border-radius: 22px; font-size: 16px; line-height: 22px; }
    :host(.is-phone.is-short) .cc__field { max-height: 88px; }
    :host(.is-phone.is-short.is-open) .cc__field { max-height: 66px; }
    /* Claude's strip is one line on a phone (the label, the start of the text, its buttons); a tap on the text opens it
       under them, at most 88 px high. */
    :host(.is-phone) .cc__aside { grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; column-gap: 8px; padding: 2px 4px 2px 12px; }
    :host(.is-phone) .cc__aside-head { display: contents; }
    :host(.is-phone) .cc__aside-label { grid-area: 1 / 1; }
    :host(.is-phone) .cc__aside-text { grid-area: 1 / 2; max-height: none; overflow: hidden; font-size: 15px; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
    :host(.is-phone) .cc__aside-btn { grid-area: 1 / 3; }
    :host(.is-phone) .cc__x { grid-area: 1 / 4; }
    :host(.is-phone) .cc__aside.is-open .cc__aside-text { grid-area: 2 / 1 / 3 / 5; max-height: 88px; padding: 2px 0 6px; overflow-y: auto; white-space: pre-line; }

    /* ---- a narrow column (the Duo's chat beside the list, a folded phone): file names cut shorter; Aan, Van and Cc keep a
            short label and the field beside a chip takes no room until it is typed in (a tap on the row puts the cursor
            there), so the addresses and the sender get the width; a subject takes a line of its own under its label,
            and the details a little more height, so all four rows still stand in view. */
    @container cc-bar (max-width: 359.98px) {
      .cc__fn--long { display: none; }
      .cc__fn--short { display: inline; }
      :host .cc__details { max-height: calc(var(--ibx-vh, 100vh) * .36); }
      :host .cc__d, :host(.is-phone) .cc__d { gap: 8px; }
      :host .cc__dl, :host(.is-phone) .cc__dl { width: 2.3em; }
      :host .cc__d--subject, :host(.is-phone) .cc__d--subject { display: grid; gap: 0; }
      :host .cc__d--subject .cc__dl, :host(.is-phone) .cc__d--subject .cc__dl { width: auto; padding-top: 4px; }
      :host .cc__chip { max-width: calc(100% - 6px); }
      :host .cc__chip + .cc__address:not(:focus):not(.is-wrong) { flex-basis: 0; min-width: 0; }
    }

    /* ---- a short screen (a phone held sideways, a keyboard up): the bar leaves the chat room; the details may take a
            little more of the height, as the field takes less. */
    :host(.is-short) .cc__details { max-height: calc(var(--ibx-vh, 100vh) * .42); }
  `,
})
export class ChatComposer {
  private readonly desktop = inject(DesktopViewport);
  private readonly chats = inject(ChatApi);
  private readonly crm = inject(CrmApi);
  private readonly ui = inject(Ui);
  private readonly drafts = inject(ChatDrafts);
  private readonly injector = inject(Injector);
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');

  /** The chat being written in: its conversations, senders and language. */
  readonly detail = input.required<ChatDetail>();
  /** The bar is fixed to the window's foot (a phone whose page scrolls); otherwise it sticks to the foot of its pane. */
  readonly fixed = input(false);
  /** The server has a key for Claude: Vertaal and the concept are offered. */
  readonly ai = input(false);
  readonly templates = input<readonly CrmTemplate[]>([]);
  /** What a template's blanks are filled with ({naam}, {bedrijf}, {nummer}, {ik}). */
  readonly facts = input<TemplateFacts>({ name: '', company: '', number: '', me: '' });
  /** Notitie and Taak have something to hang on (a relation or a conversation). */
  readonly asides = input(true);
  /** The other side's language (two letters): the chat's own, else what their mails read as; null while nobody can tell. */
  readonly language = input<string | null>(null);
  /** Little height on screen (a phone held sideways, a keyboard up): the bar keeps lower caps. */
  readonly short = input(false);
  /** The mail left: the chat it was written in, and what the server made of it (the chat's row afterwards, the mail itself). */
  readonly sent = output<{ asked: ChatKey; result: ChatSendResult }>();
  readonly note = output<void>();
  readonly task = output<void>();
  /** The bar's height in px, each time it changed: the chat keeps its last mail clear of it. */
  readonly resized = output<number>();

  readonly phone = computed(() => !this.desktop.active());
  readonly body = signal('');
  readonly target = signal<number | 'new' | null>(null);
  readonly subject = signal('');
  private readonly toOverride = signal<string[] | null>(null);
  private readonly ccOverride = signal<string[] | null>(null);
  readonly fromOverride = signal<string | null>(null);
  private readonly lang = signal<string | null>(null);
  /**
   * Where the answer goes came with this start (a person picked on a relation's card or in the picker, a reminder):
   * the chat's newest mail at that moment, else null. Such a pick holds for this start only: it is not kept when the
   * chat is left before anything is written, and newer mail lets go of it while nothing is written yet.
   */
  private readonly pick = signal<string | null>(null);
  readonly aside = signal<ComposerAside | null>(null);
  /** Claude's strip opened whole (on a phone it is one line until its text is tapped). */
  readonly asideOpen = signal(false);
  readonly toText = signal('');
  readonly ccText = signal('');
  readonly files = signal<File[]>([]);
  readonly open = signal(false);
  readonly sending = signal(false);
  readonly dropping = signal(false);
  /** What Claude is doing for this text; null when nothing. */
  readonly busy = signal<'translate' | 'draft' | 'template' | null>(null);
  /** The translation while it streams in: shown in the field, the own text kept until it is whole. */
  readonly stream = signal<string | null>(null);
  /** false: closed; null: the phone's sheet; a point: the desk popover. */
  readonly plusMenu = signal<MenuPoint | null | false>(false);
  readonly templateMenu = signal<MenuPoint | null | false>(false);
  readonly languageMenu = signal<MenuPoint | null | false>(false);

  private readonly key = computed(() => this.detail().chat.key);
  readonly subjects = computed<ChatSubject[]>(() => this.detail().subjects ?? []);
  /** The conversation the answer was last going into, as the chat listed it: kept for when it leaves that list. */
  private readonly held = signal<ChatSubject | null>(null, { equal: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) });
  /** The conversation the chat's own list gives for the target: the one chosen, else the newest; null when the list has none. */
  private readonly listed = computed<ChatSubject | null>(() => {
    const target = this.target();
    const subjects = this.subjects();
    if (target === 'new') return null;
    return target !== null ? subjects.find((entry) => entry.threadId === target) ?? null : subjects[0] ?? null;
  });
  /**
   * The conversation the answer goes into; null writes a new one. One that left the chat's list while the answer was
   * being written (its mail was linked to a relation meanwhile, or it fell out of the twenty newest) stays the one:
   * the answer never slides into another conversation, or out as a new one, by itself.
   */
  readonly targetSubject = computed<ChatSubject | null>(() => {
    const target = this.target();
    if (target === 'new') return null;
    const listed = this.listed();
    if (listed) return listed;
    const held = this.held();
    if (held && (target === null || held.threadId === target)) return held;
    return this.subjects()[0] ?? null;
  });
  readonly isNew = computed(() => this.targetSubject() === null);
  /** The Onderwerp choices: the chat's conversations, and first the one the answer stays with when the list lost it. */
  readonly choices = computed<ChatSubject[]>(() => {
    const subjects = this.subjects();
    const target = this.targetSubject();
    return target && !subjects.some((entry) => entry.threadId === target.threadId) ? [target, ...subjects] : subjects;
  });

  /** Who a new subject goes to when nobody says otherwise: the chat's address, else the person of its newest mail. */
  private readonly chatTo = computed<string[]>(() => {
    const chat = this.detail().chat;
    const address = parseChatKey(chat.key)?.email ?? chat.counterpartEmail;
    return address && validAddress(address) ? [address.toLocaleLowerCase('en')] : [];
  });
  /** Who the mail goes to when nobody says otherwise: the conversation's own recipients, else the chat's address. */
  private readonly defaultTo = computed<string[]>(() => {
    const subject = this.targetSubject();
    return subject ? subject.to.map((address) => address.email) : this.chatTo();
  });
  readonly to = computed(() => this.toOverride() ?? this.defaultTo());
  /**
   * Who the mail goes to, in the folded line, only when that is not whom the chat answers by itself (the people of its
   * newest conversation): a person picked on a relation's card, recipients changed by hand, a conversation that left
   * the chat. The answer never goes to someone the writer does not see named. Their name when the mail gave one.
   */
  readonly lineTo = computed<string | null>(() => {
    const to = this.to();
    if (!to.length) return null;
    const newest = this.subjects()[0];
    const usual = new Set((newest ? newest.to.map((address) => address.email) : this.chatTo()).map((email) => email.toLocaleLowerCase('en')));
    if (to.length === usual.size && to.every((email) => usual.has(email.toLocaleLowerCase('en')))) return null;
    const known = [...(this.detail().emails ?? []), ...this.choices().flatMap((entry) => [...entry.to, ...entry.cc])];
    const first = to[0].toLocaleLowerCase('en');
    const named = known.find((address) => address.email.toLocaleLowerCase('en') === first && !!address.name?.trim() && address.name.trim().toLocaleLowerCase('en') !== first);
    const name = named?.name?.trim() || to[0];
    return to.length > 1 ? `${name} +${to.length - 1}` : name;
  });
  readonly cc = computed(() => this.ccOverride() ?? this.targetSubject()?.cc.map((address) => address.email) ?? []);
  /** Text left in a field that is not an address: it is shown red and holds the send back. */
  readonly toWrong = computed(() => !!this.toText().trim() && !validAddress(this.toText()));
  readonly ccWrong = computed(() => !!this.ccText().trim() && !validAddress(this.ccText()));
  /** The words in an empty Aan: the server knows the relation's address, or someone took every address away. */
  readonly toHint = computed(() => (this.toOverride() ? 'Typ een adres' : 'Het adres van de relatie'));

  /** The addresses this mail can leave from: an answer stays in its conversation's mailbox. */
  readonly fromOptions = computed<ChatSender[]>(() => {
    const senders = this.detail().senders ?? [];
    const subject = this.targetSubject();
    return subject ? senders.filter((sender) => sender.mailboxId === subject.mailboxId) : senders;
  });
  /** The sender nobody chose: the address the other side wrote to, else the chat's own, else the mailbox. */
  private readonly usualFrom = computed<ChatSender | null>(() => {
    const options = this.fromOptions();
    const byEmail = (email: string | null | undefined): ChatSender | undefined =>
      (email ? options.find((sender) => sender.email.toLowerCase() === email.toLowerCase()) : undefined);
    return byEmail(this.targetSubject()?.from) ?? byEmail(this.detail().defaultFrom) ?? options[0] ?? null;
  });
  /** The sender: chosen by hand, else the usual one. */
  readonly from = computed<ChatSender | null>(() => {
    const chosen = this.fromOverride();
    return (chosen ? this.fromOptions().find((sender) => senderId(sender) === chosen) : undefined) ?? this.usualFrom();
  });
  /** The sender in the folded line: only when there is a choice (a mailbox with aliases); the details name it always. */
  readonly fromShown = computed(() => (this.fromOptions().length > 1 ? this.from() : null));
  /** A sender chosen by hand that is not the one the mail would leave from by itself. */
  private readonly fromByHand = computed(() => {
    const chosen = this.fromOverride();
    const usual = this.usualFrom();
    return chosen !== null && (!usual || senderId(usual) !== chosen);
  });
  /**
   * Where the mail goes stands above the text only when it is not the plain answer to the chat (round 8: one row at
   * rest): a person picked or recipients changed (lineTo), a new subject, a sender chosen by hand; and while the
   * details are open. Otherwise the "+" opens them ("Onderwerp en ontvangers").
   */
  readonly lineShown = computed(() => this.open() || this.lineTo() !== null || this.isNew() || this.fromByHand());

  readonly lineSubject = computed(() => {
    const subject = this.targetSubject();
    if (subject) return replySubject(subject.subject);
    return this.subject().trim() || (this.choices().length ? 'Nieuw onderwerp' : 'Nieuw bericht');
  });
  /** What the Onderwerp choice shows: the conversation's subject (its time only in the list), or a new subject. */
  readonly chosenSubject = computed(() => {
    const subject = this.targetSubject();
    return subject ? (subject.subject ?? '').trim() || '(geen onderwerp)' : 'Nieuw onderwerp';
  });
  /** The other side's language, else the chat's: a template is put in it, and Vertaal goes straight to it. */
  private readonly theirs = computed(() => (this.language() ?? this.detail().chat.language)?.toLowerCase() || null);
  /** The language Vertaal goes straight to; null asks first (not known, or Dutch). */
  readonly chatLanguage = computed(() => {
    const language = this.theirs();
    return language && language !== 'nl' ? language : null;
  });
  readonly targetCode = computed(() => (this.chatLanguage() ?? this.lang())?.toUpperCase() ?? null);
  readonly translateTitle = computed(() => {
    const name = chatLanguageName(this.chatLanguage());
    return name ? `Je tekst in het ${name}` : 'Je tekst in een andere taal';
  });
  readonly status = computed(() => (this.busy() === 'draft' ? 'Claude schrijft een concept' : this.busy() === 'template' ? 'Het sjabloon wordt klaargezet' : null));
  readonly canSend = computed(() => {
    if (this.sending() || this.busy() !== null || this.toWrong() || this.ccWrong()) return false;
    if (!this.body().trim() && this.files().length === 0) return false;
    const to = this.toOverride();
    return to === null || to.length > 0 || validAddress(this.toText());
  });

  private loadedKey: ChatKey | null = null;
  /** Counts up with every chat: an answer from Claude for another chat is dropped. */
  private version = 0;
  private destroyed = false;
  /** Where the "+" stands: its menu opens above it, and so does the list of templates chosen from that menu. */
  private plusRect: DOMRect | null = null;

  constructor() {
    /* The field is as tall as what stands in it, measured once that is drawn: typed, put in from outside (a template,
       a concept, a draft of another chat) or streaming in from Claude. The other rows (the details, the files,
       Claude's strip) take part of the bar's height away. */
    afterRenderEffect(() => {
      this.stream();
      this.body();
      this.open();
      this.files();
      this.aside();
      this.asideOpen();
      this.status();
      this.lineShown();
      this.short();
      this.grow();
    });
    /* A chat brings its own start: what was being written there, else an empty bar that follows the chat's defaults. */
    effect(() => {
      const key = this.key();
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      untracked(() => {
        this.version++;
        const draft = this.drafts.get(key);
        this.body.set(draft?.body ?? '');
        this.target.set(draft?.target ?? null);
        this.held.set(draft?.held ?? null);
        this.subject.set(draft?.subject ?? '');
        this.toOverride.set(draft?.to ?? null);
        this.ccOverride.set(draft?.cc ?? null);
        this.fromOverride.set(draft?.from ?? null);
        this.lang.set(draft?.lang ?? null);
        this.aside.set(draft?.aside ?? null);
        this.pick.set(draft?.picked ?? null);
        this.toText.set('');
        this.ccText.set('');
        this.files.set([]);
        this.open.set(false);
        this.busy.set(null);
        this.stream.set(null);
        this.sending.set(false);
        this.plusMenu.set(false);
        this.templateMenu.set(false);
        this.languageMenu.set(false);
      });
    });
    /* The conversation the target comes to in the chat's list is remembered, for when it leaves that list. */
    effect(() => {
      const listed = this.listed();
      if (listed) untracked(() => this.held.set(listed));
    });
    /* Another strip from Claude (or none) starts folded. */
    effect(() => {
      this.aside();
      untracked(() => this.asideOpen.set(false));
    });
    /* Newer mail lets go of a pick that nothing was written under yet: the bar answers as the chat does by itself
       (someone picked on the card an hour ago must not get the answer to another person's new mail). */
    effect(() => {
      const newest = this.detail().chat.lastMessageAt ?? '';
      const pick = this.pick();
      if (pick === null || pick === newest) return;
      untracked(() => {
        if (this.key() !== this.loadedKey || this.body().trim() || this.files().length) return;
        this.pick.set(null);
        this.target.set(null);
        this.subject.set('');
        this.toOverride.set(null);
        this.ccOverride.set(null);
      });
    });
    /* Whatever is typed is kept at once: switching chat and coming back loses nothing. */
    effect(() => {
      const draft = this.snapshot();
      const key = untracked(() => this.key());
      if (key !== this.loadedKey) return;
      untracked(() => this.keep(key, draft));
    });
    /* The bar's height (a line more of text, the details open, a file) goes up to the chat, which keeps its newest mail
       clear of it. When the height in sight changes (a keyboard, a turn) the field keeps within what the bar may take. */
    let observer: ResizeObserver | null = null;
    let frame = 0;
    const regrow = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (!this.destroyed) this.grow(); });
    };
    afterNextRender(() => {
      window.visualViewport?.addEventListener('resize', regrow);
      const bar = this.bar()?.nativeElement;
      if (!bar || typeof ResizeObserver === 'undefined') return;
      let last = -1;
      observer = new ResizeObserver(() => {
        const height = Math.round(bar.getBoundingClientRect().height);
        if (height === last) return;
        last = height;
        this.resized.emit(height);
        regrow();
      });
      observer.observe(bar);
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.version++;
      observer?.disconnect();
      window.visualViewport?.removeEventListener('resize', regrow);
      cancelAnimationFrame(frame);
    });
  }

  /* ------------------------------------------------------------ what the host calls */

  /** Puts the cursor at the end of the text. */
  focus(): void {
    const field = this.field()?.nativeElement;
    if (!field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /**
   * Puts a text in the bar: alone when nothing is written yet, under what is there otherwise. With a conversation of
   * this chat it becomes an answer there; with a subject it starts a new conversation under that subject (a subject
   * may come without a text: the writer then starts under it). With an address (`to`: one particular person of a
   * relation, chosen on the relation's card or in the picker) the mail goes to that address: in the conversation
   * named, else in the newest conversation that already goes to it, else as a new subject to it. Such a choice holds
   * for this start only (`pick`): once something is written under it, it stays with that text until it is sent.
   */
  insert(text: string, where: { threadId?: number | null; subject?: string | null; to?: string | null } = {}): void {
    const typed = where.to?.trim().toLocaleLowerCase('en') ?? '';
    const address = typed && validAddress(typed) ? typed : null;
    const goesTo = (entry: ChatSubject): boolean => !!address && entry.to.some((person) => person.email.toLocaleLowerCase('en') === address);
    const named = where.threadId ? this.subjects().find((entry) => entry.threadId === where.threadId) : undefined;
    const answered = !named && !where.subject?.trim() && address ? this.subjects().find(goesTo) : undefined;
    if (named || answered) {
      const subject = (named ?? answered)!;
      this.choose(String(subject.threadId));
      if (address) {
        /* Written for one person: the answer keeps to this conversation, also when a newer one comes in meanwhile. */
        this.target.set(subject.threadId);
        if (!goesTo(subject)) this.toOverride.set([address]);
      }
    } else if (where.subject?.trim() || address) {
      this.choose('new');
      if (where.subject?.trim()) this.subject.set(where.subject.trim().slice(0, 250));
      if (address) this.toOverride.set([address]);
    }
    if (named || answered || where.subject?.trim() || address) this.pick.set(this.detail().chat.lastMessageAt ?? '');
    if (text) {
      const current = this.body().trimEnd();
      this.body.set(current ? `${current}\n\n${text}` : text);
    }
    this.settle();
  }

  /**
   * The conversation the bar answers while something is written in it (or a person was picked for this start); null
   * otherwise. When the chat's mail moves to other chats (a colleague unlinked the relation), the chat follows this
   * one: the person written to, not whoever wrote last.
   */
  answering(): number | null {
    if (!this.body().trim() && this.pick() === null) return null;
    return this.targetSubject()?.threadId ?? null;
  }

  /**
   * The chat goes on under another key (its mail was linked, unlinked or moved while this was being written): what is
   * written goes along, still as an answer in the conversation it was going into (and a new subject still to the
   * address it was going to), and this bar writes nothing more under the old key.
   */
  carryTo(key: ChatKey): void {
    const from = untracked(() => this.key());
    if (from === key) return;
    if (this.body().trim()) {
      const subject = this.targetSubject();
      if (subject) {
        this.held.set(subject);
        this.target.set(subject.threadId);
      } else if (this.toOverride() === null && this.to().length) {
        this.toOverride.set(this.to());
      }
    }
    this.keep(from, this.snapshot());
    this.drafts.move(from, key);
    /* What is typed from here on belongs to the chat under its new key, which reads the moved draft when it opens. */
    this.loadedKey = key;
  }

  /** What the bar holds now, as a draft. */
  private snapshot(): ChatDraft {
    return {
      body: this.body(), target: this.target(), held: this.held(), subject: this.subject(), to: this.toOverride(), cc: this.ccOverride(),
      from: this.fromOverride(), lang: this.lang(), aside: this.aside(), picked: this.pick(),
    };
  }

  /**
   * Keeps a draft under a chat's key, or forgets the key when nothing in it is worth keeping. Where a start pointed the
   * answer (a person picked on a card) is kept only with something written under it: the chat opened again later
   * answers as it does by itself.
   */
  private keep(key: ChatKey, draft: ChatDraft): void {
    const own = draft.picked !== null && !draft.body.trim() ? { ...draft, target: null, held: null, subject: '', to: null, cc: null, picked: null } : draft;
    const kept = !!own.body.trim() || !!own.subject.trim() || own.target !== null || !!own.to || !!own.cc || !!own.from || !!own.lang || !!own.aside;
    if (kept) this.drafts.set(key, own);
    else this.drafts.clear(key);
  }

  /* ------------------------------------------------------------ words */

  bytes(size: number): string {
    return formatBytes(size);
  }

  /** A file's name cut in its middle to `most` characters, its extension kept (22 in a narrow bar, else 34: CSS picks). */
  cut(name: string, most: number): string {
    return middleCut(name, most);
  }

  idOf(sender: ChatSender): string {
    return senderId(sender);
  }

  /** A conversation in the Onderwerp list: its subject and when its newest mail came. */
  subjectOption(entry: ChatSubject): string {
    return [(entry.subject ?? '').trim() || '(geen onderwerp)', rowTime(entry.lastMessageAt, Date.now())].filter(Boolean).join(' · ');
  }

  /* ------------------------------------------------------------ the details */

  /**
   * Opens or folds the details. Folding leaves nothing behind that would hold the send back out of sight: half an
   * address is dropped, and an Aan that was emptied follows the conversation again.
   */
  toggle(): void {
    if (this.open()) {
      this.commit('to');
      this.commit('cc');
      this.toText.set('');
      this.ccText.set('');
      if (this.toOverride()?.length === 0) this.toOverride.set(null);
    }
    this.open.update((open) => !open);
  }

  /** Another conversation, or a new subject, chosen by the writer: from now on the choice is theirs, not the start's. */
  pickTarget(value: string): void {
    this.choose(value);
    this.pick.set(null);
  }

  /** Another conversation, or a new subject: the recipients and the sender follow it again. */
  private choose(value: string): void {
    const next = value === 'new' ? 'new' : Number(value);
    if (next !== 'new' && !Number.isInteger(next)) return;
    /* The chat's own choice stays "the newest": an answer keeps following it when a newer conversation comes in. */
    this.target.set(next !== 'new' && next === this.subjects()[0]?.threadId ? null : next);
    this.toOverride.set(null);
    this.ccOverride.set(null);
    this.fromOverride.set(null);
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
      const list = field === 'to' ? this.to() : this.cc();
      if (list.length) this.set(field, list.slice(0, -1));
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
    const parsed = parseAddresses(event.clipboardData?.getData('text') ?? '');
    if (!parsed.addresses.length) return;
    event.preventDefault();
    this.add(field, parsed.addresses);
  }

  remove(field: 'to' | 'cc', address: string): void {
    this.set(field, (field === 'to' ? this.to() : this.cc()).filter((entry) => entry !== address));
  }

  private add(field: 'to' | 'cc', addresses: string[]): void {
    this.set(field, [...new Set([...(field === 'to' ? this.to() : this.cc()), ...addresses])]);
  }

  /** From the first change on the recipients are the writer's own: they no longer follow the conversation (nor the start). */
  private set(field: 'to' | 'cc', addresses: string[]): void {
    (field === 'to' ? this.toOverride : this.ccOverride).set(addresses);
    this.pick.set(null);
  }

  /* ------------------------------------------------------------ the text */

  typedBody(field: HTMLTextAreaElement): void {
    /* While a translation streams in the field is Claude's: a key pressed meanwhile is not kept. */
    const streaming = this.stream();
    if (streaming !== null) {
      field.value = streaming;
      return;
    }
    this.body.set(field.value);
    this.grow();
  }

  bodyKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void this.send();
    } else if (event.key === 'Escape' && this.open()) {
      event.stopPropagation();
      this.toggle();
    }
  }

  /**
   * The text field is as tall as its text, up to its CSS maximum (five lines; three or two on a short screen) and up
   * to what the bar's own cap leaves it beside the other rows: the line, Claude's status and the files whole, the
   * details and Claude's strip a little (they scroll inside). Folded sideways with the keyboard up the whole bar has
   * little more than 100 px: the text then scrolls inside a smaller field rather than slide under the keyboard.
   */
  private grow(): void {
    const field = this.field()?.nativeElement;
    if (!field) return;
    field.style.height = 'auto';
    let height = field.scrollHeight + 2;
    const form = field.closest<HTMLElement>('.cc__in');
    const style = form ? getComputedStyle(form) : null;
    const cap = style ? parseFloat(style.maxHeight) : Number.NaN;
    if (form && style && Number.isFinite(cap)) {
      const gap = parseFloat(style.rowGap) || 0;
      let others = 0;
      for (const child of Array.from(form.children) as HTMLElement[]) {
        if (child.classList.contains('cc__row') || !child.offsetHeight) continue;
        others += (child.matches('.cc__details, .cc__aside') ? Math.min(child.offsetHeight, 44) : child.offsetHeight) + gap;
      }
      height = Math.min(height, Math.max(cap - others, parseFloat(getComputedStyle(field).minHeight) || 0));
    }
    field.style.height = `${height}px`;
  }

  /** After a text was put in the field from outside: once it is drawn (its height follows by itself), the cursor stands at its end. */
  private settle(): void {
    afterNextRender(() => {
      if (!this.destroyed) this.focus();
    }, { injector: this.injector });
  }

  /* ------------------------------------------------------------ files */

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
    if (next.reduce((sum, file) => sum + file.size, 0) > MAX_ATTACHMENT_BYTES) {
      this.ui.toast('Samen mogen de bijlagen hoogstens 25 MB zijn.', 'err');
      return;
    }
    this.files.set(next);
  }

  removeFile(index: number): void {
    this.files.update((files) => files.filter((_, at) => at !== index));
  }

  /* ------------------------------------------------------------ the "+" */

  openPlus(event: Event): void {
    this.plusRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.plusMenu.set(this.above(this.plusRect, this.plusItems(), 'left'));
  }

  plusItems(): ContextMenuItem[] {
    const items: ContextMenuItem[] = [
      { id: 'details', label: 'Onderwerp en ontvangers', iconName: 'mail' },
      { id: 'file', label: 'Bijlage', iconName: 'clip' },
    ];
    if (this.templates().length) items.push({ id: 'template', label: 'Sjabloon', iconName: 'book' });
    if (this.ai() && this.targetSubject()) {
      items.push({ id: 'draft', label: 'Concept van Claude', hint: this.body().trim() ? 'Wat je typte geldt als aanwijzing' : 'In hun taal', iconName: 'auto' });
    }
    if (this.asides()) {
      items.push({ id: 'note', label: 'Notitie', hint: 'Alleen voor ons', iconName: 'note', divider: true });
      items.push({ id: 'task', label: 'Taak', iconName: 'check' });
    }
    return items;
  }

  pickPlus(id: string): void {
    this.plusMenu.set(false);
    if (id === 'details') {
      if (!this.open()) this.toggle();
    } else if (id === 'file') this.picker()?.nativeElement.click();
    else if (id === 'template') this.templateMenu.set(this.plusRect ? this.above(this.plusRect, this.templateItems(), 'left') : null);
    else if (id === 'draft') void this.draft();
    else if (id === 'note') this.note.emit();
    else if (id === 'task') this.task.emit();
  }

  /** Every template once: it is put in the chat's language when it is used. */
  templateItems(): ContextMenuItem[] {
    return this.templates().map((template) => ({ id: String(template.id), label: template.title }));
  }

  /**
   * A template in the chat's language, its blanks filled in: the server answers the Dutch text as it was written for
   * a Dutch chat (or one whose language is not known, or without Claude), else the text it makes once per language
   * and keeps. When that fails the Dutch text as the app last read it is put in after all: the writer still has
   * something to send, and a toast says it is Dutch.
   */
  async pickTemplate(id: string): Promise<void> {
    this.templateMenu.set(false);
    const template = this.templates().find((entry) => String(entry.id) === id);
    if (!template || this.busy() !== null) return;
    const language = this.theirs() || 'nl';
    const version = this.version;
    this.busy.set('template');
    try {
      const rendered = await this.chats.renderTemplate(template.id, language);
      if (version !== this.version) return;
      this.insert(fillTemplate(rendered.text, this.facts()));
      if (language !== 'nl' && !rendered.translated) this.ui.toast('Het sjabloon staat er in het Nederlands.');
    } catch {
      if (version !== this.version) return;
      this.insert(fillTemplate(template.body, this.facts()));
      /* For a Dutch chat nothing is lost: the text that was asked for is the one that now stands there. */
      if (language !== 'nl') this.ui.toast('Vertalen lukte niet: het sjabloon staat er in het Nederlands.', 'err');
    } finally {
      if (version === this.version) this.busy.set(null);
    }
  }

  /* ------------------------------------------------------------ Claude: the own text in their language, a concept */

  translate(event: Event): void {
    const language = this.chatLanguage();
    if (language) void this.runTranslate(language);
    else this.languageMenu.set(this.above((event.currentTarget as HTMLElement).getBoundingClientRect(), this.languageItems(), 'right'));
  }

  languageItems(): ContextMenuItem[] {
    const last = this.lang();
    return CHAT_LANGUAGES.map((entry) => ({ id: entry.id, label: entry.label, checked: entry.id === last }));
  }

  pickLanguage(id: string): void {
    this.languageMenu.set(false);
    this.lang.set(id);
    void this.runTranslate(id);
  }

  /**
   * What was typed, in language `to`. The translation streams into the field (the own text is kept until it is whole)
   * and "Je tekst" above the field puts the own words back. A failure leaves the text as it was.
   */
  private async runTranslate(to: string): Promise<void> {
    const text = this.body();
    if (!text.trim() || this.busy() !== null) return;
    const version = this.version;
    this.busy.set('translate');
    /* The own text stands (and cannot be typed in) until the first words of the translation replace it. */
    this.stream.set(text);
    try {
      /* A text the server will not take (too long, no key, the hourly limit) comes back as its own Dutch sentence, shown as it is. */
      const result = await this.chats.translateText({ text, to, key: this.key() }, (soFar) => {
        if (version === this.version) this.stream.set(soFar);
      });
      if (version !== this.version) return;
      this.body.set(result.text);
      this.aside.set({ label: 'Je tekst', text, restore: text, back: 'Terugzetten' });
      if (result.truncated) this.ui.toast('Alleen het begin is vertaald; je eigen tekst staat erboven.', 'err');
    } catch (failure: unknown) {
      if (version === this.version) this.ui.toast(messageOf(failure, 'Vertalen is niet gelukt. Probeer het opnieuw.'), 'err');
    } finally {
      if (version === this.version) {
        this.stream.set(null);
        this.busy.set(null);
        this.settle();
      }
    }
  }

  /**
   * A concept answer from Claude for the conversation the answer goes into, in the other side's language. What was
   * typed counts as notes on what to say and can be put back; when the concept is not Dutch its Dutch reading stands
   * above the field. The concept lands in the field, never in the mail: the writer reads it, changes it and sends it.
   */
  private async draft(): Promise<void> {
    const subject = this.targetSubject();
    if (!subject || this.busy() !== null) return;
    const hint = this.body().trim();
    const version = this.version;
    this.busy.set('draft');
    try {
      const draft = await this.crm.aiDraft(subject.threadId, hint);
      if (version !== this.version) return;
      this.body.set(draft.text);
      const back = 'Mijn tekst terug';
      this.aside.set(draft.dutch ? { label: 'Zo leest het in het Nederlands', text: draft.dutch, restore: hint || null, back }
        : hint ? { label: 'Je tekst', text: hint, restore: hint, back } : null);
      if (draft.truncated) this.ui.toast('Concept van Claude, op de nieuwste mails');
      this.settle();
    } catch (failure: unknown) {
      if (version === this.version) this.ui.toast(messageOf(failure, 'Claude kon geen concept schrijven. Probeer het opnieuw.'), 'err');
    } finally {
      if (version === this.version) this.busy.set(null);
    }
  }

  /** The own text back in the field, in place of what Claude wrote. */
  restore(): void {
    const kept = this.aside();
    if (!kept || kept.restore === null || this.busy() !== null) return;
    this.body.set(kept.restore);
    this.aside.set(null);
    this.settle();
  }

  /**
   * Where a menu opens on a desk: above its button (its height estimated from its rows: the popover is placed before
   * it can be measured), at the button's left or right edge; the phone's sheet (null) otherwise.
   */
  private above(rect: DOMRect, items: ContextMenuItem[], side: 'left' | 'right'): MenuPoint | null {
    if (!this.desktop.active()) return null;
    const height = 48 + items.reduce((sum, item) => sum + (item.hint ? 52 : 37) + (item.divider ? 11 : 0), 0);
    return { x: side === 'left' ? rect.left : Math.max(8, rect.right - 240), y: Math.max(8, rect.top - 6 - height) };
  }

  /* ------------------------------------------------------------ sending */

  async send(): Promise<void> {
    this.commit('to');
    this.commit('cc');
    if (!this.canSend()) return;
    const key = this.key();
    const version = this.version;
    const subject = this.targetSubject();
    const sender = this.from();
    const input: ChatSendInput = { key, body: this.body() };
    if (subject) {
      input.threadId = subject.threadId;
    } else {
      const typed = this.subject().trim();
      if (typed) input.subject = typed;
      if (sender) input.mailboxId = sender.mailboxId;
    }
    /* What stands in Aan and Cc is what is sent; an empty Aan nobody touched leaves the choice to the server (a relation's own address). */
    const to = this.to();
    const cc = this.cc();
    if (to.length) input.to = to;
    if (to.length || cc.length) input.cc = cc;
    if (sender) input.from = sender.email;
    this.sending.set(true);
    try {
      const result = await this.chats.send(input, this.files());
      /* Sent: what was kept of it goes, also when the chat it was written in changed its key meanwhile (a first mail to a known relation). */
      this.drafts.clear(key);
      /* The bar empties only when it still shows the chat the text was written in. */
      if (version === this.version) {
        this.body.set('');
        this.subject.set('');
        this.target.set(null);
        this.toOverride.set(null);
        this.ccOverride.set(null);
        this.fromOverride.set(null);
        this.aside.set(null);
        this.pick.set(null);
        this.files.set([]);
        this.toText.set('');
        this.ccText.set('');
        this.open.set(false);
      }
      if (!this.destroyed) this.sent.emit({ asked: key, result });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De mail kon niet worden verstuurd. Probeer het opnieuw.'), 'err');
    } finally {
      if (version === this.version) this.sending.set(false);
    }
  }
}
