import { SplitHandle } from '../../shared/split-handle';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Directive, ElementRef, Injector, TemplateRef, ViewContainerRef, ViewEncapsulation, afterNextRender, computed, effect, inject, input,
  output, signal, untracked, viewChild,
} from '@angular/core';
import type { OnInit, Type, WritableSignal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChatApi, parseChatKey, type ChatDetail, type ChatKey, type ChatMessage, type ChatSender, type ChatSubject,
} from '../../core/api/chat-api';
import type { CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { HostBridge } from '../../core/platform/host-bridge';
import { turned } from '../../core/platform/duo-canvas';
import { formatBytes } from '../../shared/format-bytes';
import { Ui } from '../../shared/ui';
import { outgoingLanguage } from './chat-language';
import { mentionsAttachment } from './composer/attachment-reminder';
import { ComposerDetails } from './composer/composer-details';
import { fillTemplate, type TemplateFacts } from './crm-model';
import { MailComparison, type MailReading } from '../../shared/mail/mail-comparison';
import { fieldAt, mailFields, pairedDutch, type FilledMail } from '../../shared/mail/mail-fields';
import { ClaudeDesk, inTheirs, languageWord, type ClaudeGiven, type ClaudeWriter } from './claude/claude-desk';
import { ClaudeRow, type ClaudePill } from './claude/claude-row';
import { ChatDrafts, type ChatDraft, type ComposerAside, type ComposerReply } from './data/chat-drafts';
import { MailOutbox, type OutboxDraft, type OutboxEntry } from './data/mail-outbox';
import { MAX_ATTACHMENT_BYTES, parseAddresses, rowTime, validAddress } from './inbox-model';
import { MailLayout } from './mail-layout';
import { MailPrefs } from './mail-prefs';
import { MailStore, type MailForward } from './mail-store';
import { MailIcon } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem, type MailMenuRequest, type MailSheetRef } from './ui/mail-overlay';
import { MailViewport } from './ui/mail-viewport';

/** "Offerte rozen" from "Re: AW: Offerte rozen": a subject without its answer marks. */
function bareSubject(subject: string | null | undefined): string {
  return (subject ?? '').replace(/^(\s*(re|aw|antw|sv|fw|fwd|wg|tr)\s*(\[\d+\])?\s*:\s*)+/i, '').trim();
}

const senderId = (sender: ChatSender): string => `${sender.mailboxId}|${sender.email}`;

/** The pictures a tile may show as themselves (the SAFE_PICTURE rule of inbox-body.ts: a blob URL is our own origin). */
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** Accessory lines in their fixed order (web-architecture 5.1); the last ones give way first when room is short. */
type Accessory = 'reply' | 'rcpt' | 'files' | 'tr';
const GIVE_WAY: readonly Accessory[] = ['tr', 'rcpt', 'files', 'reply'];
/** With the files tray opened by hand the other lines give way before it folds. */
const FILES_LAST: readonly Accessory[] = ['tr', 'rcpt', 'reply', 'files'];
/** One row of the text (--em-sz-composer): what the writer sheet's text keeps at least beside its lines. */
const COMPOSER_ROW = 44;
/** A conversation whose newest mail is older than this gets a new subject by itself (D5). */
const STALE_MS = 30 * 24 * 3600 * 1000;
/**
 * Draws a lazily loaded component of the bar (the writer sheet's parts) in place, with the bar as its `bar` input. A few lines of its own: @angular/common's NgComponentOutlet would land in the
 * initial bundle.
 */
@Directive({ selector: '[mcMount]' })
export class MountBar implements OnInit {
  readonly type = input.required<Type<unknown>>({ alias: 'mcMount' });
  readonly bar = input.required<unknown>({ alias: 'mcBar' });
  private readonly slot = inject(ViewContainerRef);

  ngOnInit(): void {
    this.slot.createComponent(this.type()).setInput('bar', this.bar());
  }
}

/** Two address lists with the same addresses (null = none chosen by hand). */
function sameList(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((email) => b.some((other) => other.toLocaleLowerCase('en') === email.toLocaleLowerCase('en')));
}

/** A file of the tray as the tile draws it. */
interface Tile {
  file: File;
  name: string;
  ext: string;
  size: string;
  url: string | null;
  pdf: boolean;
}

/** The translation or Claude line: its words, and whether "vorige tekst" brings his own words back. */
interface TrLine {
  busy: boolean;
  lead: string;
  restore: boolean;
  /** "vorige tekst", or "nieuwste tekst" once his own words are back. */
  back: string;
}

/**
 * The writing bar of a chat (round 9, web-architecture 5; design/reference SPEC-visual 2.21, 2.22). Three shapes float
 * over the conversation with no bar behind them: a "+" disc, the field (glass, radius 22), and a round button that is
 * always Versturen (accent; dim while there is nothing to send), a stop square while a template is made ready. At rest
 * it is one row of 44 px. Open, the field's foot holds Claude's row (ai-ontwerp 5.4): Antwoord on an empty field,
 * Verbeteren and Vertalen with text, and the sparkle; the panel itself is ClaudeDesk's.
 *
 * Lines inside the field's shape, above the text, only when needed and in this order: the reply bar (answering one
 * mail: `replyTo`), the recipients line (the send reaches more than one address, has a Cc or Bcc, goes to a first or
 * unusual address, or leaves from a sender chosen by hand: D6), the files tray (56 px tiles that scroll sideways), the
 * translation or Claude line ("Vertaald naar Frans · vorige tekst", "Concept van Claude · vorige tekst"). When the room
 * is short they give way, the last first; folded sideways at most two show. A new subject is one bold line in the field.
 * The details (Aan, Cc, Bcc, Van, Onderwerp) open from the recipients line or the "+" as a popover with a pointer and a
 * half sheet on touch (composer/composer-details.ts); they never push a row into the chat.
 *
 * Keys: with a pointer Enter is a new line and Cmd/Ctrl+Enter sends (MailPrefs.enterSends, off by default); with
 * "Enter verstuurt" on, Enter sends and Shift+Enter is a new line; on touch the return key is a new line. Esc closes
 * the reply bar, else leaves the field. "/" in an empty field lists the templates. Files come from the "+", a paste
 * (a screenshot) and a drop (the chat pane is the target: the chat calls `addFiles`). What is typed stays per chat on
 * the device (ChatDrafts), the files in memory while the app is open.
 *
 * Kept from round 8, as it was: which conversation an answer goes into and that it never slides to another one by
 * itself (target, held, listed, targetSubject), the pick that came with a start, `insert`, `answering`, `carryTo`, the
 * recipient and sender defaults, the address parsing, the 25 MB rule, templates in the chat's language, the preview of
 * Claude's text with his own words one press away. Nothing is ever sent by Claude: a gap it left asks before sending.
 *
 * Sending goes through MailOutbox (the server's outbox with capability `outbox`, else the old synchronous call after a
 * 10 s hold on the client): the field is empty in the same frame and the thread draws the waiting mail. A refusal gives
 * the text back (`MailOutbox.returned`). The chat follows `MailOutbox.settled` for the mail the server stored.
 */
@Component({
  selector: 'app-chat-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, ComposerDetails, MountBar, NgTemplateOutlet, ClaudeRow, SplitHandle, MailComparison],
  styleUrls: ['./composer/composer.scss', './composer/duo-writer.scss', './composer/inline-writer.scss'],
  host: {
    class: 'mc',
    '(mousedown)': 'keepTextFocus($event)',
    '[class.is-busy]': 'busy() !== null',
    '[class.is-open]': 'opened()',
    '[class.is-large]': 'large() && opened() && desk()',
    '[class.is-sheet]': 'sheet()',
    '[class.is-writer]': 'writerOpen()',
    '[class.mc-duo]': 'inlineWriter()',
    '[class.mc-editing]': 'inlineWriter() && inlinePanel() !== null',
    '(keydown.escape)': 'escapePanel($event)',
    '[class.mc-tall]': 'wideWriter() && !smallWindow()',
    '[attr.data-go]': 'go()',
    /* ux5 (Aan/Cc on the Duo): the height the shown lines take; the writer sheet's text yields it (writer-sheet.scss). */
    '[style.--mc-lines-h.px]': 'fold().height',
    '[class.is-given]': 'given()',
  },
  template: `
    @if (sheet() && writerType(); as type) {
      <!-- The folded Duo's writer sheet (UX round, point 6.3): the bar itself becomes the sheet; this adds its grabber,
           title and the dimmed conversation that closes it (its own lazy chunk). -->
      <ng-container [mcMount]="type" [mcBar]="this" />
    }
    <ng-template #launch>
      <button class="mc__launch" type="button" aria-label="Bericht schrijven" title="Bericht schrijven"
              [attr.aria-expanded]="writerOpen()" [class.has-draft]="!!body() || !!subject() || !!files().length || !!reply() || !!forwarding()" (click)="focus()">
        <app-mail-icon [name]="forwarding() ? 'forward-mail' : targetSubject() ? 'reply' : 'compose'" [size]="22" />
      </button>
    </ng-template>
    @if (!layout.sideRail()) { <ng-container [ngTemplateOutlet]="launch" /> }
    @if (wideWriter() && !smallWindow() && original(); as originalMail) {
      <aside class="mc-original" aria-label="Oorspronkelijk bericht">
        <small><app-mail-icon name="mail" [size]="15" /> Oorspronkelijk bericht</small>
        <strong>{{ originalMail.subject }}</strong>
        <b>{{ originalMail.from.name || originalMail.from.email }}</b>
        <p>{{ originalMail.ownText || originalMail.bodyText || originalMail.snippet }}</p>
      </aside>
      <app-split-handle side="left" storage="" [minimum]="194" [reserve]="364"
        measuredPane=".mc-original" [measuredOffset]="13" label="Breedte origineel" />
    }
    <div class="mc__writer-head">
      @if (wideWriter()) {
        <span class="mc__conversation" [title]="sheetTitle()">{{ sheetTitle() }}</span>
      }
      @if (from(); as current) {
        @if (inlineWriter() && fromOptions().length > 1) {
          <button type="button" class="mc__from" [title]="current.email"
                  [attr.aria-expanded]="inlinePanel() === 'from'" (click)="togglePanel('from')">
            Van <span>{{ current.email }}</span>
            <app-mail-icon [name]="inlinePanel() === 'from' ? 'up' : 'down'" [size]="14" />
          </button>
        } @else {
        <label class="mc__from" [title]="current.email">
          Van
          <span>{{ current.email }}</span>
          @if (fromOptions().length > 1) {
            <app-mail-icon name="down" [size]="14" />
            <select aria-label="Van" (change)="selectSender($any($event.target).value)">
              @for (option of fromOptions(); track idOf(option)) {
                <option [value]="idOf(option)" [selected]="option === current">{{ option.email }}</option>
              }
            </select>
          }
        </label>
        }
      } @else {
        <span>Van · Standaardmailbox</span>
      }
      @if (desk()) {
        <button #addresses class="mc__recipient" type="button" aria-haspopup="dialog"
                [attr.aria-label]="rcptWords() + ' · Ontvangers bewerken'" [title]="rcptWords()"
                (pointerdown)="keepTextFocus($event)" (click)="openDetails(addresses)">
          <span>{{ rcptWords() }}</span><app-mail-icon name="down" [size]="14" />
        </button>
        <button class="mc__attach" type="button" aria-label="Bestanden kiezen" title="Bestanden kiezen"
                (pointerdown)="keepTextFocus($event)" (click)="pickFiles()">
          <app-mail-icon name="clip" [size]="18" />
        </button>
      } @else if (inlineWriter()) {
        <button class="mc__addresses" type="button" [attr.aria-expanded]="inlinePanel() === 'details'"
                [attr.aria-label]="rcptWords() + ' · Aan en Cc bewerken'" [title]="rcptWords()"
                (pointerdown)="keepTextFocus($event)" (click)="togglePanel('details')">
          Aan
          <strong>{{ to().length ? nameOf(to()[0]) : toOverride() ? '(niemand)' : 'de relatie' }}</strong>
          @if (to().length > 1) { <b>+{{ to().length - 1 }}</b> }
          <span>{{ cc().length ? 'Cc ' + cc().length : 'Cc' }}</span>
          @if (bcc().length) { <span>Bcc {{ bcc().length }}</span> }
          <app-mail-icon [name]="inlinePanel() === 'details' ? 'up' : 'down'" [size]="14" />
        </button>
        @if (files().length && !fold().shown.includes('files')) {
          <button type="button" class="mc__file-count" [attr.aria-label]="filesWords() + ' bekijken'"
                  (click)="showFiles()"><app-mail-icon name="clip" [size]="17" />{{ files().length }}</button>
        }
      }
      @if (wideWriter()) {
        <button class="mc-size" type="button" [attr.aria-label]="smallWindow() ? 'Schrijfvenster vergroten' : 'Automatische hoogte'"
                (pointerdown)="keepTextFocus($event)" (click)="smallWindow.set(!smallWindow())">
          <svg class="mi" viewBox="0 0 24 24" aria-hidden="true">
            <path [attr.d]="smallWindow() ? 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7' : 'M4 14h6v6M3 21l7-7M20 10h-6V4M21 3l-7 7'"/>
          </svg>
        </button>
      }
      <button class="mc__writer-close" type="button" aria-label="Schrijven sluiten" title="Schrijven sluiten (Esc)"
              (click)="closeWriter()"><app-mail-icon name="close" [size]="18" /></button>
    </div>
    <button #plus class="mc__plus mc__options" type="button" [attr.aria-haspopup]="inlineWriter() ? null : 'menu'"
            [attr.aria-label]="inlineWriter() ? 'Bijlage of actie toevoegen' : 'Toevoegen'" title="Toevoegen"
            [attr.aria-expanded]="plusOpen()"
            (pointerdown)="keepTextFocus($event)" (click)="openPlus($event)"><app-mail-icon name="plus" [size]="22" /></button>

    <div #shape class="mc__field" (click)="shapeClick($event)">
      @if (inlineWriter() && inlinePanel(); as panel) {
        <section class="mc-panel" [attr.data-panel]="panel" [attr.aria-label]="panel === 'from' ? 'Van' : panel === 'details' ? 'Ontvangers' : 'Toevoegen'">
          @switch (panel) {
            @case ('from') {
              @for (sender of fromOptions(); track idOf(sender)) {
                <button class="mc-panel__item" type="button" [attr.aria-pressed]="sender === from()"
                        (click)="chooseFrom(sender); closePanel()">
                  <span>{{ sender.email }}</span>
                  @if (sender === from()) { <app-mail-icon name="check" [size]="18" /> }
                </button>
              }
            }
            @case ('details') {
              <app-composer-details [bar]="this" [embedded]="true" />
            }
            @case ('templates') {
              <button type="button" class="mc-panel__item" (click)="togglePanel('tools')"><app-mail-icon name="back" /> Sjablonen</button>
              @for (entry of templates(); track entry.id) {
                <button class="mc-panel__item" type="button" (click)="useTool('tpl:' + entry.id)">{{ entry.title }}</button>
              }
            }
            @case ('tools') {
              <div class="mc-panel__tools">
                <button type="button" (click)="useTool('file')"><app-mail-icon name="clip" />Bijlage</button>
                @if (templates().length) {
                  <button type="button" (click)="togglePanel('templates')"><app-mail-icon name="file" />Sjabloon</button>
                }
                @if (!isNew() || target() !== 'new') {
                  <button type="button" (click)="useTool('new')"><app-mail-icon name="compose" />Nieuw onderwerp</button>
                }
                @if (asides()) {
                  <button type="button" (click)="useTool('note')"><app-mail-icon name="note" />Notitie</button>
                  <button type="button" (click)="useTool('task')"><app-mail-icon name="task" />Taak</button>
                }
              </div>
            }
          }
        </section>
      }
      @if (fold().hidden > 0) {
        <button class="mc__fold" type="button" [attr.aria-label]="expanded() ? 'Minder regels tonen' : fold().hidden + ' regels meer tonen'"
                (pointerdown)="keepTextFocus($event)" (click)="expanded.set(!expanded())">{{ expanded() ? '−' : '+' + fold().hidden }}</button>
      }
      <!-- The lines stand in a fixed order, each in its own slot: a slot never moves, so a line that leaves (its leave
           animation running) cannot catch one that stays. -->
      @let lines = fold().shown;
      @if (lines.includes('reply')) {
        @if (reply(); as answering) {
          <div class="mc__acc mc__reply" animate.leave="mc-leave">
            <span class="mc__reply-text"><b>{{ answering.subject || 'Bericht' }}</b><span>{{ answering.words }}</span></span>
            <button class="mc__x" type="button" aria-label="Niet meer op dit bericht antwoorden" title="Niet meer op dit bericht antwoorden"
                    (pointerdown)="keepTextFocus($event)" (click)="replyTo(null)"><app-mail-icon name="close" [size]="16" /></button>
          </div>
        } @else if (forwarding(); as passing) {
          <!-- Doorsturen (4.15): the mail passed on, in the reply bar's place; it goes along whole, with its files. -->
          <div class="mc__acc mc__reply" animate.leave="mc-leave">
            <span class="mc__reply-text"><b>Doorsturen · {{ passing.subject }}</b><span>{{ passing.words }}</span></span>
            @if (passing.attachmentCount) {
              <span class="mc__original" title="Oorspronkelijke bijlagen gaan mee">
                <app-mail-icon name="clip" [size]="16" />{{ passing.attachmentCount }}
                <span class="mu-sr">oorspronkelijke bijlagen gaan mee</span>
              </span>
            }
            <button class="mc__x" type="button" aria-label="Niet doorsturen" title="Niet doorsturen"
                    (pointerdown)="keepTextFocus($event)" (click)="forwarding.set(null)"><app-mail-icon name="close" [size]="16" /></button>
          </div>
        }
      }
      @if (lines.includes('rcpt')) {
        <button #rcpt class="mc__acc mc__rcpt" animate.leave="mc-leave" type="button" aria-haspopup="dialog" title="Ontvangers en afzender"
                (pointerdown)="keepTextFocus($event)" (click)="openDetails(rcpt)">
          <span class="mc__rcpt-text">{{ rcptWords() }}</span><app-mail-icon name="down" [size]="12" />
        </button>
      }
      @if (lines.includes('files')) {
        @if (fold().foldFiles && files().length) {
          <button class="mc__acc mc__filesline" animate.leave="mc-leave" type="button" (pointerdown)="keepTextFocus($event)" (click)="showFiles()">
            <app-mail-icon name="clip" [size]="16" /><span>{{ filesWords() }}</span></button>
        } @else if (files().length) {
          <ul class="mc__acc mc__files" animate.leave="mc-leave" aria-label="Bijlagen">
            @for (tile of tiles(); track tile.file) {
              <li class="mc__tile" [class.is-picture]="tile.url" [attr.title]="tile.name + ' · ' + tile.size">
                @if (tile.url) { <img [src]="tile.url" alt="" draggable="false" /> }
                @else { <span class="mc__tile-type" [class.is-pdf]="tile.pdf"><app-mail-icon [name]="tile.pdf ? 'pdf' : 'file'" [size]="22" /><b>{{ tile.ext }}</b></span> }
                <span class="mu-sr">{{ tile.name }}, {{ tile.size }}</span>
                <button class="mc__tile-x" type="button" [attr.aria-label]="tile.name + ' weghalen'" (pointerdown)="keepTextFocus($event)"
                        (click)="removeFile($index)"><app-mail-icon name="close" [size]="12" /></button>
              </li>
            }
          </ul>
        } @else if (showReminder()) {
          <div class="mc__acc mc__filesline mc__reminder" role="status">
            <button type="button" class="mc__act" aria-label="Bijlage toevoegen"
                    (pointerdown)="keepTextFocus($event)" (click)="pickFiles()">
              <app-mail-icon name="clip" [size]="17" /><span>Bijlage toevoegen?</span>
            </button>
            <button type="button" class="mc__x" aria-label="Herinnering verbergen" title="Herinnering verbergen"
                    (pointerdown)="keepTextFocus($event)" (click)="reminderDismissed.set(true)">
              <app-mail-icon name="close" [size]="16" /></button>
          </div>
        } @else {
          <div class="mc__acc mc__filesline mc__lost" animate.leave="mc-leave">
            <app-mail-icon name="clip" [size]="16" /><span>{{ lostWords() }}</span>
            <button class="mc__act" type="button" (pointerdown)="keepTextFocus($event)" (click)="pickFiles()">Kiezen</button>
            <button class="mc__x" type="button" aria-label="Vergeten" title="Vergeten" (pointerdown)="keepTextFocus($event)" (click)="lost.set([])">
              <app-mail-icon name="close" [size]="16" /></button>
          </div>
        }
      }
      @if (lines.includes('tr')) {
        @if (trLine(); as tr) {
          <div class="mc__acc mc__tr" animate.leave="mc-leave" [class.is-busy]="tr.busy" role="status">
            @if (tr.busy) { <app-mail-icon class="mc__spark" name="sparkle" [size]="16" /> }
            @if (openFields().length) {
              <button type="button" class="mc__act mc__fill" (click)="review.fill()" (pointerdown)="keepTextFocus($event)">Invullen ({{ openFields().length }})</button>
            } @else if (reviewable()) {
              <button type="button" class="mc__act" (click)="review.open()" (pointerdown)="keepTextFocus($event)">Nederlands</button>
            }
            <span class="mc__tr-lead">{{ tr.lead }}</span>
            @if (tr.restore) {
              <span class="mc__dot" aria-hidden="true">·</span>
              <button class="mc__act" type="button" (pointerdown)="keepTextFocus($event)" (click)="restore()">{{ tr.back }}</button>
            }
          </div>
        }
      }
      @if (isNew() && !sheet()) {
        @if (desk() || subjectEditing()) {
          <input class="mc__subject" animate.leave="mc-leave" type="text" maxlength="250" autocomplete="off" enterkeyhint="next" placeholder="Onderwerp, mag leeg blijven" aria-label="Onderwerp"
                 [value]="subject()" (input)="subject.set($any($event.target).value)" (keydown)="subjectKey($event)" (blur)="subjectBlur($any($event.target).value)" />
        } @else {
          <!-- ux3 (touch): the subject is a line until it is pressed, so the writer holds one text field (iOS then has no
               field to go up or down to above the keyboard); a press makes it the field. -->
          <button class="mc__subject mc__subject--label" animate.leave="mc-leave" type="button" [class.is-empty]="!subject().trim()" aria-label="Onderwerp"
                  (pointerdown)="keepTextFocus($event)" (click)="editSubject()">{{ subject().trim() || 'Onderwerp' }}</button>
        }
      }
      <div class="mc__write">
        <textarea #field class="mc__text" rows="1" enterkeyhint="enter" [class.has-big]="bigShown()"
                  [attr.aria-label]="placeholder()" [value]="body()" (input)="typedBody($any($event.target))"
                  (click)="closePanel(); fieldTap(field, $event)" (keydown)="bodyKey($event)" (paste)="pastedBody($event)" (focus)="focused$()" (blur)="blurred()"></textarea>
        @if (!body()) {
          <!-- The placeholder as the field draws it: one line, cut with an ellipsis (a textarea's own cannot be). -->
          <span class="mc__ph" aria-hidden="true">{{ placeholderShown() }}</span>
        }
        @if (bigShown()) {
          <!-- A desk: the large writing panel (UX round, point 1); Esc or this again closes it. -->
          <button class="mc__big" type="button" [attr.aria-label]="large() ? 'Kleiner' : 'Groter'" [title]="large() ? 'Kleiner (Esc)' : 'Groter'"
                  [attr.aria-pressed]="large()" (pointerdown)="keepTextFocus($event)" (click)="large.set(!large()); focus()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="large() ? 'M4 14h6v6M3 21l7-7M20 10h-6V4M21 3l-7 7' : 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7'" /></svg></button>
        }
        @if (hintShown() && !claudePills()) { <span class="mc__hint" aria-hidden="true">{{ sendKeys() }}</span> }
      </div>
      @if (claudePills(); as pills) {
        <!-- Claude's row at the field's foot (ai-ontwerp 5.4); the round button is always Versturen. -->
        <div class="mc__claude">
          <app-claude-row [pills]="pills" (picked)="claudePicked($event.id, $event.from)" />
          @if (hintShown()) { <span class="mc__hint" aria-hidden="true">{{ sendKeys() }}</span> }
        </div>
      }
    </div>

    @let finish = inlinePanel() !== null && go() !== 'stop';
    <button #goEl class="mc__go" type="button" [attr.data-go]="finish ? 'finish' : go()" [attr.aria-label]="finish ? 'Klaar met bewerken' : goLabel()" [title]="finish ? 'Klaar' : goTitle()" (pointerdown)="keepTextFocus($event)"
            [attr.aria-disabled]="!finish && go() === 'idle' ? 'true' : null" (click)="goPressed()">
      @if (finish) { <app-mail-icon name="check" [size]="22" /> }
      <span class="mc__g mc__g--send"><app-mail-icon name="send" [size]="22" /></span>
      <span class="mc__g mc__g--stop"><i></i></span>
    </button>
    <input #picker type="file" multiple hidden (change)="picked($any($event.target))" />

    <app-mail-comparison #review mode="modal" [text]="body()" [language]="reviewLanguage()" [languageName]="reviewName()"
      [auto]="ai()" [gaps]="openFields()" [dutch]="cleanReading()" [scope]="{ threadId: targetSubject()?.threadId, to: to() }"
      (filled)="fill($event)" (read)="saveReading($event)" />
    <ng-template #detailsSheet><app-composer-details [bar]="this" /></ng-template>
  `,
})
export class ChatComposer implements ClaudeWriter {
  private readonly desktop = inject(DesktopViewport);
  private readonly chats = inject(ChatApi);
  private readonly claude = inject(ClaudeDesk);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ui = inject(Ui);
  private readonly drafts = inject(ChatDrafts);
  private readonly outbox = inject(MailOutbox);
  private readonly store = inject(MailStore);
  readonly layout = inject(MailLayout);
  private readonly prefs = inject(MailPrefs);
  private readonly overlay = inject(MailOverlay);
  private readonly viewport = inject(MailViewport);
  private readonly bridge = inject(HostBridge);
  private readonly injector = inject(Injector);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  readonly launcher = viewChild<TemplateRef<unknown>>('launch');
  private readonly shape = viewChild<ElementRef<HTMLElement>>('shape');
  private readonly plus = viewChild<ElementRef<HTMLElement>>('plus');
  readonly inlineWriter = computed(() => this.layout.duo() || this.sheet());
  readonly inlinePanel = signal<'from' | 'details' | 'tools' | 'templates' | null>(null);
  readonly plusOpen = computed(() => this.inlinePanel() === 'tools' || this.inlinePanel() === 'templates'
    || this.overlay.openMenu()?.request.anchor === (this.plus()?.nativeElement ?? null));
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');
  private readonly detailsSheet = viewChild.required<TemplateRef<unknown>>('detailsSheet');
  private readonly goEl = viewChild<ElementRef<HTMLElement>>('goEl');

  /** The chat being written in: its conversations, senders and language. */
  readonly detail = input.required<ChatDetail>();
  /** The server has a key for Claude: Vertaal and the concept are offered. */
  readonly ai = input(false);
  readonly templates = input<readonly CrmTemplate[]>([]);
  /** What a template's blanks are filled with ({naam}, {bedrijf}, {nummer}, {ik}). */
  readonly facts = input<TemplateFacts>({ name: '', company: '', number: '', me: '' });
  /** Notitie and Taak have something to hang on (a relation or a conversation). */
  readonly asides = input(true);
  /** The other side's language (two letters): the chat's own, else what their mails read as; null while nobody can tell. */
  readonly language = input<string | null>(null);
  readonly note = output<void>();
  readonly task = output<void>();

  readonly desk = computed(() => this.desktop.active());
  readonly body = signal('');
  readonly target = signal<number | 'new' | null>(null);
  readonly subject = signal('');
  readonly toOverride = signal<string[] | null>(null);
  readonly ccOverride = signal<string[] | null>(null);
  readonly bccList = signal<string[]>([]);
  readonly fromOverride = signal<string | null>(null);
  private readonly lang = signal<string | null>(null);
  /** A cancelled or failed send can come back without Claude's original draft. */
  private readonly returnedLanguage = signal<{ given: string; language: string } | null>(null);
  /**
   * Where the answer goes came with this start (a person picked on a relation's card or in the picker, a reminder):
   * the chat's newest mail at that moment, else null. Such a pick holds for this start only: it is not kept when the
   * chat is left before anything is written, and newer mail lets go of it while nothing is written yet.
   */
  private readonly pick = signal<string | null>(null);
  readonly aside = signal<ComposerAside | null>(null);
  /** Round 9: the one mail this answer is written to (a bubble's "Beantwoorden"); its reply bar stands in the field. */
  readonly reply = signal<ComposerReply | null>(null);
  /** Doorsturen (4.15): the mail this send passes on (a new conversation; the text is a note above it, may stay empty). */
  readonly forwarding = signal<MailForward | null>(null);
  readonly toText = signal('');
  readonly ccText = signal('');
  readonly bccText = signal('');
  readonly files = signal<File[]>([]);
  /** Names of files a stored draft held: a File cannot be stored, so they have to be added again after a reload. */
  readonly lost = signal<string[]>([]);
  readonly reminderDismissed = signal(false);
  private readonly needsAttachment = computed(() => {
    // A previous draft's missing files have their own, more specific reminder.
    // Forwards include the original files automatically. A shell may not have listed them yet.
    const forward = this.forwarding();
    return !this.files().length && !this.lost().length && (!forward || forward.attachmentCount === 0)
      && mentionsAttachment(this.body());
  });
  readonly showReminder = computed(() => this.needsAttachment() && !this.reminderDismissed());
  /** What Claude is doing for this text; null when nothing. */
  readonly busy = signal<'template' | null>(null);
  /** Folded sideways: the lines that gave way are shown in place of the others (a press on "+N"). */
  readonly expanded = signal(false);
  /** The files tray stays open, the other lines giving way first (a press on the folded files line). */
  readonly filesOpen = signal(false);
  /**
   * The field's own cap (its max-height in px: what is in sight less the chat's header, 120 px of conversation and the
   * row's foot) and the text's height as it would stand (at most its lines): the accessory lines give way when they do
   * not fit between the two. Read off the drawn row, so the lines follow the one rule the stylesheet keeps.
   */
  private readonly cap = signal(Number.POSITIVE_INFINITY);
  private readonly textHeight = signal(44);

  private readonly key = computed(() => this.detail().chat.key);
  readonly subjects = computed<ChatSubject[]>(() => this.detail().subjects ?? []);
  /** The newest conversation's last mail is older than 30 days: the bar starts a new subject by itself (D5). */
  private readonly stale = computed(() => {
    const newest = this.subjects()[0];
    return !!newest && Date.now() - Date.parse(newest.lastMessageAt) > STALE_MS;
  });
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
   * the answer never slides into another conversation, or out as a new one, by itself. Round 9 (D5): when the chat's
   * newest conversation is older than 30 days and nothing was chosen, the answer is a new subject.
   */
  readonly targetSubject = computed<ChatSubject | null>(() => {
    const target = this.target();
    if (target === 'new') return null;
    if (target === null && this.stale()) return null;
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
   * Who the mail goes to, only when that is not whom the chat answers by itself (the people of its newest
   * conversation): a person picked on a relation's card, recipients changed by hand, a conversation that left the
   * chat. The answer never goes to someone the writer does not see named. Their name when the mail gave one.
   */
  readonly lineTo = computed<string | null>(() => {
    const to = this.to();
    if (!to.length) return null;
    const newest = this.subjects()[0];
    const usual = new Set((newest ? newest.to.map((address) => address.email) : this.chatTo()).map((email) => email.toLocaleLowerCase('en')));
    if (to.length === usual.size && to.every((email) => usual.has(email.toLocaleLowerCase('en')))) return null;
    const name = this.nameOf(to[0]);
    return to.length > 1 ? `${name} +${to.length - 1}` : name;
  });
  readonly cc = computed(() => this.ccOverride() ?? this.targetSubject()?.cc.map((address) => address.email) ?? []);
  readonly bcc = this.bccList.asReadonly();
  /** Text left in a field that is not an address: it is shown red and holds the send back. */
  readonly toWrong = computed(() => !!this.toText().trim() && !validAddress(this.toText()));
  readonly ccWrong = computed(() => !!this.ccText().trim() && !validAddress(this.ccText()));
  readonly bccWrong = computed(() => !!this.bccText().trim() && !validAddress(this.bccText()));
  /** The words in an empty Aan: the server knows the relation's address, or someone took every address away. */
  readonly toHint = computed(() => (this.toOverride() ? 'Typ een adres' : 'Het adres van de relatie'));
  /** Bcc goes only through the server's outbox (the old call has none). */
  readonly canBcc = computed(() => this.store.can('outbox'));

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
  /** A sender chosen by hand that is not the one the mail would leave from by itself. */
  readonly fromByHand = computed(() => {
    const chosen = this.fromOverride();
    const usual = this.usualFrom();
    return chosen !== null && (!usual || senderId(usual) !== chosen);
  });

  /**
   * The recipients line (D6): the send reaches more than one address, has a Cc or Bcc, is the first mail to an address
   * (the chat has no conversation yet, or the address was never written to in it), goes to someone the chat does not
   * answer by itself, or leaves from a sender chosen by hand. Never for a plain one-to-one answer.
   */
  readonly rcptShown = computed(() => {
    const to = this.to();
    const cc = this.cc();
    if (to.length + cc.length > 1 || cc.length || this.bcc().length) return true;
    if (this.lineTo() !== null || this.fromByHand()) return true;
    if (!to.length) return this.isNew() && !this.chatTo().length;
    if (!this.subjects().length) return true;
    const known = new Set(this.subjects().flatMap((entry) => [...entry.to, ...entry.cc]).map((address) => address.email.toLocaleLowerCase('en')));
    return to.some((email) => !known.has(email.toLocaleLowerCase('en')));
  });
  /** "Aan Ines, Rick +1 · cc Mirjam" */
  readonly rcptWords = computed(() => {
    const names = (list: readonly string[], most: number): string =>
      list.length > most ? `${list.slice(0, most).map((email) => this.firstName(email)).join(', ')} +${list.length - most}` : list.map((email) => this.firstName(email)).join(', ');
    const to = this.to();
    const parts = [to.length ? `Aan ${names(to, 2)}` : `Aan ${this.toOverride() ? '(niemand)' : 'de relatie'}`];
    if (this.cc().length) parts.push(`Cc ${names(this.cc(), 1)}`);
    if (this.bcc().length) parts.push(`Bcc ${names(this.bcc(), 1)}`);
    if (!this.cc().length && !this.bcc().length) parts.push(this.canBcc() ? 'Cc / Bcc' : 'Cc');
    return parts.join(' · ');
  });
  /** The conversation's subject as the details show it. */
  readonly chosenSubject = computed(() => {
    const subject = this.targetSubject();
    return subject ? bareSubject(subject.subject) || '(geen onderwerp)' : 'Nieuw onderwerp';
  });
  /**
   * Where the answer goes, in the field until something is typed (D5). The chat's name only when it says something the
   * row does not: not an address, and not when the recipients line names the people already ("Bericht" for a new chat).
   */
  readonly placeholder = computed(() => {
    const own = this.detail().chat.name?.trim() ?? '';
    const name = own && !own.includes('@') && !this.rcptShown() ? own : '';
    const subject = this.targetSubject();
    if (subject) {
      const bare = bareSubject(subject.subject);
      return bare ? `Antwoord: ${bare}` : name ? `Antwoord aan ${name}` : 'Antwoord';
    }
    if (this.forwarding()) return 'Notitie bij het doorsturen';
    if (this.target() === null && this.stale()) return name ? `Nieuw bericht aan ${name}` : 'Nieuw bericht';
    return name ? `Bericht aan ${name}` : 'Bericht';
  });
  /**
   * The words the empty field shows (ux2, Emre 2026-12-10: the line "Antwoord: bezoek" may go): "Bericht" where the
   * placeholder names the subject. The reply itself is unchanged, and the field's label keeps the whole placeholder.
   */
  readonly placeholderShown = computed(() => (this.placeholder().startsWith('Antwoord: ') ? 'Bericht' : this.placeholder()));

  /** The other side's language, else the chat's: a template is put in it, and Vertaal goes straight to it. */
  private readonly theirs = computed(() => (this.language() ?? this.detail().chat.language)?.toLowerCase() || null);
  /** The other side's language when it is not Dutch: Vertalen goes there; null when nobody can tell. */
  readonly chatLanguage = computed(() => {
    const language = this.theirs();
    return language && language !== 'nl' ? language : null;
  });
  /* ---- UX round, point 1: the field opens when it is pressed */

  /** The text has the focus (a menu that borrows it for a moment keeps it: `lending`). */
  readonly focused = signal(false);
  /** Open: at least three lines (compact two, a desk four); an empty field at rest is the one row again (decision 24). */
  readonly opened = computed(() => this.focused() || !!this.body());
  /** A desk's large writing panel (⤢): about 70 % of the chat pane, the same column. */
  readonly large = signal(false);
  readonly bigShown = computed(() => this.desk() && this.layout.pointer() && this.opened() && !this.sheet());
  /** "⌘ Enter" in the field's foot while it has the focus, with a pointer, when Enter is a new line. */
  readonly hintShown = computed(() => this.desk() && this.layout.pointer() && this.focused() && !this.prefs.enterSends());
  readonly sendKeys = computed(() => (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘ Enter' : 'Ctrl Enter'));

  /* ---- UX round, point 6.3: the folded Duo's writer sheet */

  /** The bar stands as a sheet over the whole width, from the keyboard up (folded Duo outside the app only). */
  readonly sheet = signal(false);
  readonly writerOpen = signal(false);
  readonly smallWindow = signal(false);
  readonly original = computed(() => {
    const reply = this.reply();
    if (reply) return this.detail().messages.find(message => message.id === reply.id);
    const subject = this.targetSubject();
    if (!subject || this.forwarding()) return undefined;
    const messages = this.detail().messages;
    for (let i=messages.length-1;i>=0;i--) {
      if (messages[i].threadId === subject.threadId) return messages[i];
    }
    return undefined;
  });
  readonly wideWriter = computed(() => this.writerOpen() && !this.layout.hosted && this.layout.state() === 'duo-side');
  /** The writer sheet's own parts, once its lazy chunk is in. */
  readonly writerType = signal<Type<unknown> | null>(null);
  /** The translation or Claude line: "Concept van Claude · vorige tekst", "Vertaald naar Engels · vorige tekst". */
  readonly trLine = computed<TrLine | null>(() => {
    const busy = this.busy();
    if (busy === 'template') return { busy: true, lead: 'Sjabloon klaarzetten…', restore: false, back: '' };
    const aside = this.aside();
    if (!aside) return this.openFields().length ? { busy: false, lead: 'Open velden', restore: false, back: '' } : null;
    const restore = aside.restore !== null;
    if (aside.swapped) return { busy: false, lead: 'Je tekst', restore, back: 'nieuwste tekst' };
    const back = 'vorige tekst';
    if (aside.label === 'Invulvelden') return { busy: false, lead: 'Ingevuld', restore, back };
    const kind = aside.kind ?? (aside.revision ? 'improved' : aside.back === 'Terugzetten' ? 'translated' : 'concept');
    if (kind === 'translated') {
      const name = languageWord(aside.language ?? this.chatLanguage() ?? this.lang());
      return { busy: false, lead: name ? `Vertaald naar ${name}` : 'Vertaald', restore, back };
    }
    return { busy: false, lead: kind === 'improved' ? 'Verbeterd' : 'Concept van Claude', restore, back };
  });
  private readonly review = viewChild.required(MailComparison);
  readonly openFields = computed(() => {
    const aside = this.aside();
    const text = this.body();
    const known = aside && !aside.swapped ? (aside.gaps ?? []).filter(gap => text.includes(gap)) : [];
    return [...new Set([...known, ...mailFields(text, text)])];
  });
  readonly reviewLanguage = computed(() => {
    const aside = this.aside();
    if (aside?.given === this.body() && !aside?.swapped) return aside?.language ?? null;
    return outgoingLanguage(this.body()) ?? aside?.language ?? this.chatLanguage();
  });
  readonly reviewName = computed(() => languageWord(this.reviewLanguage()));
  readonly reviewable = computed(() => !this.aside()?.swapped && this.reviewLanguage() !== 'nl' && !!this.body().trim()
    && (!!this.cleanReading() || this.ai()));
  readonly cleanReading = computed(() => {
    const aside = this.aside();
    return !aside?.swapped && aside?.reviewed === this.body().trim() ? aside?.text || null : null;
  });

  saveReading(value: MailReading): void {
    const aside = this.aside();
    if (!aside || aside.swapped || value.source !== this.body().trim() || value.language !== this.reviewLanguage()) return;
    this.aside.set({ ...aside, text: value.text, reviewed: value.source });
  }

  fieldTap(field: HTMLTextAreaElement, event: Event): void {
    const gap = fieldAt(field, this.openFields());
    if (!gap) return;
    event.stopPropagation();
    field.blur();
    this.review().fill(gap);
  }

  fill(change: FilledMail): void {
    if (change.original !== this.body()) return;
    const aside = this.aside();
    const paired = pairedDutch(this.cleanReading(), change);
    const language = this.reviewLanguage();
    const gaps = this.openFields().filter(gap => change.text.includes(gap));
    this.body.set(change.text);
    this.aside.set({
      kind: aside?.kind ?? 'improved', label: 'Invulvelden', restore: aside?.restore ?? change.original, back: 'vorige tekst',
      language, given: change.text, text: paired ?? '', reviewed: paired ? change.text.trim() : undefined, gaps,
    });
    this.settle();
  }

  /** A mail to answer with an incoming mail in it: Claude can write a concept (D9). */
  readonly canAnswer = computed(() => {
    const subject = this.targetSubject();
    if (!subject) return false;
    const mails = this.detail().messages.filter((mail) => mail.threadId === subject.threadId);
    return !mails.length || mails.some((mail) => mail.direction === 'IN');
  });
  /** The round button: always Versturen (ai-ontwerp 5.4), dim while there is nothing to send; stop while a template is made ready. */
  readonly go = computed<'send' | 'stop' | 'idle'>(() => {
    if (this.busy() !== null) return 'stop';
    return this.body().trim() || this.files().length || this.forwarding() ? 'send' : 'idle';
  });
  readonly goLabel = computed(() => (this.go() === 'stop' ? 'Stoppen' : 'Versturen'));
  /**
   * Claude's row at the field's foot (ai-ontwerp 5.4): Antwoord on an empty field when there is a mail to answer,
   * Verbeteren and Vertalen with text, and the sparkle; null while the field is closed or there is no AI.
   */
  readonly claudePills = computed<ClaudePill[] | null>(() => {
    if (!this.ai() || !this.opened() || this.busy() !== null) return null;
    const text = !!this.body().trim();
    if (!text) return this.targetSubject() && this.canAnswer() ? [{ id: 'REPLY', label: 'Antwoord', icon: 'reply' }] : [];
    const pills: ClaudePill[] = [{ id: 'IMPROVE', label: 'Verbeteren', icon: 'compose' }];
    /* In a chat whose customer writes another language: "In het Frans" (improved into theirs, with the Dutch reading). */
    const theirs = this.claude.theirs();
    if (theirs) pills.push({ id: 'THEIRS', label: inTheirs(theirs), icon: 'globe' });
    else if (this.claude.translates()) pills.push({ id: 'TRANSLATE', label: 'Vertalen', icon: 'globe' });
    return pills;
  });
  /** Just after Gebruiken: the field glows soft for a moment (ai-ontwerp 5.12). */
  readonly given = signal(false);
  readonly goTitle = computed(() => {
    if (this.go() !== 'send') return this.goLabel();
    if (!this.layout.pointer()) return 'Versturen';
    const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    return this.prefs.enterSends() ? 'Versturen (Enter)' : `Versturen (${mac ? '⌘' : 'Ctrl'} Enter)`;
  });
  readonly canSend = computed(() => {
    if (this.busy() !== null || this.toWrong() || this.ccWrong() || this.bccWrong()) return false;
    /* Bcc leaves only through the server's outbox: never send without the Bcc the writer sees. */
    if (this.bcc().length && !this.canBcc()) return false;
    if (!this.body().trim() && this.files().length === 0 && !this.forwarding()) return false;
    const to = this.toOverride();
    return to === null || to.length > 0 || validAddress(this.toText());
  });

  /** The tray's tiles; a picture's object URL is made once here and revoked when its file leaves the tray (effect below). */
  readonly tiles = computed<Tile[]>(() => this.files().map((file) => {
    const dot = file.name.lastIndexOf('.');
    const ext = dot > 0 ? file.name.slice(dot + 1, dot + 5).toUpperCase() : '';
    let url = this.urls.get(file) ?? null;
    if (!url && PICTURE_TYPES.has(file.type) && typeof URL.createObjectURL === 'function') {
      url = URL.createObjectURL(file);
      this.urls.set(file, url);
    }
    return { file, name: file.name, ext, size: formatBytes(file.size), url, pdf: ext === 'PDF' || file.type === 'application/pdf' };
  }));
  readonly filesWords = computed(() => {
    const files = this.files();
    return `${files.length} ${files.length === 1 ? 'bestand' : 'bestanden'} · ${formatBytes(files.reduce((sum, file) => sum + file.size, 0))}`;
  });
  readonly lostWords = computed(() => {
    const lost = this.lost();
    return lost.length === 1 ? `Bijlage opnieuw toevoegen: ${lost[0]}` : `${lost.length} bijlagen opnieuw toevoegen`;
  });
  /**
   * The accessory lines that show, in their order. They fit between the field's cap and the text as it stands (with
   * the subject line), so at least 120 px of conversation stay in sight under the header: when the room is short they
   * give way, the last first (the files fold to one line before they go). Folded sideways at most two show and the
   * others fold into one count chip: "+N" shows the lines that gave way, the ones shown now giving way to them first,
   * never past the 120 px (`hidden`: how many it brings; 0 outside compact, where lines give way without a chip).
   */
  readonly fold = computed<{ shown: Accessory[]; hidden: number; foldFiles: boolean; height: number }>(() => {
    const all: Accessory[] = [];
    if (this.reply() || this.forwarding()) all.push('reply');
    // Desktop and the wide reply expose these same live recipients in their header.
    if (!this.desk() && !this.inlineWriter()) all.push('rcpt');
    if (this.files().length || this.lost().length || this.showReminder()) all.push('files');
    if (this.trLine()) all.push('tr');
    if (all.length === 0) return { shown: all, hidden: 0, foldFiles: false, height: 0 };
    const desk = this.desk();
    /* A line is 36 / 40 high (the subject line and the folded files line too); the reply bar stands 6 below the top. */
    const line = desk ? 36 : 40;
    const gap = 4;
    /* (the files a stored draft could not keep are one line, "Bijlage opnieuw toevoegen") */
    const heights: Record<Accessory, number> = { reply: (desk ? 44 : 48) + 6, rcpt: line, files: this.files().length ? 72 : line, tr: line };
    /*
     * ux5 (Emre 2026-12-11: "Aan en die CC knop ... ook bij Duo tonen"): in the folded Duo's writer sheet the text's
     * opened height (four lines) yields to the lines instead, down to one row (writer-sheet.scss subtracts
     * --mc-lines-h), so with the keyboard up the recipients line stays as on the phone. Before, the four lines took the
     * room in the home-screen app (sheet room 141 px with the keyboard) and "Aan … · cc …" gave way.
     */
    const text = this.sheet() || this.wideWriter() ? COMPOSER_ROW : this.textHeight();
    const budget = this.cap() - text - (this.isNew() && !this.sheet() ? line + gap : 0);
    /* The lines give way in `order` (the files first fold to one line, last they go) until at most `most` fit. */
    const fit = (most: number, order: readonly Accessory[]): { shown: Accessory[]; foldFiles: boolean } => {
      let shown = [...all];
      let foldFiles = false;
      const height = (): number => shown.reduce((sum, entry) => sum + (entry === 'files' && foldFiles ? line : heights[entry]) + gap, 0);
      for (const entry of [...order, 'files' as const]) {
        if (shown.length <= most && height() <= budget) break;
        if (!shown.includes(entry)) continue;
        if (entry === 'files' && !foldFiles && this.files().length) foldFiles = true;
        else shown = shown.filter((other) => other !== entry);
      }
      return { shown, foldFiles };
    };
    const order = this.filesOpen() ? FILES_LAST : GIVE_WAY;
    const tall = (part: { shown: Accessory[]; foldFiles: boolean }): number =>
      part.shown.reduce((sum, entry) => sum + (entry === 'files' && part.foldFiles ? line : heights[entry]) + gap, 0);
    if (this.layout.state() !== 'compact') { const part = fit(4, order); return { ...part, hidden: 0, height: tall(part) }; }
    const closed = fit(2, order);
    const swapped = fit(4, [...GIVE_WAY.filter((entry) => closed.shown.includes(entry)), ...GIVE_WAY.filter((entry) => !closed.shown.includes(entry))]);
    const more = swapped.shown.filter((entry) => !closed.shown.includes(entry)).length;
    const part = this.expanded() && more ? swapped : closed;
    return { ...part, hidden: more, height: tall(part) };
  });

  private loadedKey: ChatKey | null = null;
  /** Counts up with every chat (and with a stop): an answer from Claude for another chat, or after a stop, is dropped. */
  private version = 0;
  private destroyed = false;
  private detailsRef: MailSheetRef | null = null;
  /** A menu of the row borrows the text's focus for a moment (menuFrom): the field stays open meanwhile. */
  private lending = false;
  private sheetTimer = 0;
  /** What the details were opened from: their popover stays above it. */
  private anchorEl: Element | null = null;
  /** The recipients and sender the server's reply defaults put in (they go again with the reply bar). */
  private defaultsGiven: { to: string[] | null; cc: string[] | null; from: string | null } | null = null;
  /** Object URLs of the tray's pictures, revoked when their tile goes. */
  private readonly urls = new Map<File, string>();

  constructor() {
    effect(() => {
      if (!this.needsAttachment()) this.reminderDismissed.set(false);
    });
    /* The newest send that came back, as far as this bar has dealt with it. */
    let seenReturn = untracked(() => this.outbox.returned());
    /* A chat brings its own start: what was being written there, else an empty bar that follows the chat's defaults. */
    effect(() => {
      const key = this.key();
      if (key === this.loadedKey) return;
      const switching = this.loadedKey !== null;
      this.loadedKey = key;
      untracked(() => {
        if (switching && this.writerOpen()) this.closeWriter(false);
        this.version++;
        const draft = this.drafts.get(key);
        /* A text that came back to this chat stands in its draft already: never a second time in the field. */
        seenReturn = this.outbox.returned();
        this.reminderDismissed.set(false);
        this.body.set(draft?.body ?? '');
        this.target.set(draft?.target ?? null);
        this.held.set(draft?.held ?? null);
        this.subject.set(draft?.subject ?? '');
        this.subjectEditing.set(false);
        this.subjectSplit.set(false);
        this.toOverride.set(draft?.to ?? null);
        this.ccOverride.set(draft?.cc ?? null);
        this.bccList.set(draft?.bcc ?? []);
        this.fromOverride.set(draft?.from ?? null);
        this.lang.set(draft?.lang ?? null);
        this.returnedLanguage.set(draft?.mailLanguage ? { given: draft.body, language: draft.mailLanguage } : null);
        this.aside.set(draft?.aside ?? null);
        this.pick.set(draft?.picked ?? null);
        this.reply.set(draft?.reply ?? null);
        /* A forward belongs to the chat it was started in (4.15): it waits in that chat's draft, another chat starts without it. */
        this.forwarding.set(draft?.forward ?? null);
        this.defaultsGiven = null;
        const files = this.drafts.filesOf(key);
        this.files.set([...files]);
        this.lost.set(files.length ? [] : [...(draft?.fileNames ?? [])]);
        this.toText.set('');
        this.ccText.set('');
        this.bccText.set('');
        this.busy.set(null);
        this.expanded.set(false);
        this.filesOpen.set(false);
        this.large.set(false);
        this.detailsRef?.close();
      });
    });
    /*
     * The folded Duo's writer sheet follows the pose once its marks stand (`turned`, duo-web D2 and D5): a turn between
     * folded poses keeps it; an unfold or a pose with room makes the bar inline again with the field, its focus and its
     * selection kept; a fold while the field has the focus (the keyboard up) makes it the sheet.
     */
    effect(() => {
      this.layout.state();
      turned();
      untracked(() => {
        if (this.sheet() && !this.sheetable()) this.unsheet();
        else if (!this.sheet() && this.sheetable() && this.writerOpen()) this.openSheet();
        if (!this.inlineWriter() && this.inlinePanel()) this.closePanel();
      });
    });
    /* Fix round (F12): an emptied field takes Claude's line along ("Concept van Claude" over nothing says nothing). */
    effect(() => {
      if (!this.body().trim() && this.busy() === null && untracked(() => this.aside()) !== null) untracked(() => this.aside.set(null));
    });
    /* The conversation the target comes to in the chat's list is remembered, for when it leaves that list. */
    effect(() => {
      const listed = this.listed();
      if (listed) untracked(() => this.held.set(listed));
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
    /* Whatever is typed is kept at once: switching chat and coming back loses nothing (the device keeps it, 400 ms later). */
    effect(() => {
      const draft = this.snapshot();
      const key = untracked(() => this.key());
      if (key !== this.loadedKey) return;
      untracked(() => this.keep(key, draft));
    });
    /* The files of the bar stay with the chat in memory (a reload loses them: ChatDrafts.unsaved). */
    effect(() => {
      const files = this.files();
      const key = untracked(() => this.key());
      if (key !== this.loadedKey) return;
      untracked(() => this.drafts.setFiles(key, files));
    });
    /* A picture in the tray shows itself (an object URL of the local file, made by `tiles`): revoked when its tile goes. */
    effect(() => {
      const files = new Set(this.files());
      for (const [file, url] of this.urls) {
        if (!files.has(file)) {
          URL.revokeObjectURL(url);
          this.urls.delete(file);
        }
      }
    });
    /* The outbox hears which chat this bar shows: a send of it that comes back is told here; any other there. */
    effect(() => {
      const chat = { key: this.key(), name: this.detail().chat.name };
      untracked(() => this.outbox.showing(this, chat));
    });
    /* A send that came back (refused before anything was stored, or an undo that reached the server late): its text is
       back in the field of its chat, with the server's sentence; recipients that need a look open the details. When
       the chat is not in front (a phone on its list), the sentence offers the way back to it. */
    effect(() => {
      const back = this.outbox.returned();
      if (!back || back === seenReturn) return;
      seenReturn = back;
      untracked(() => {
        if (!this.holds(back.entry.key)) return;
        this.takeBack(back.entry);
        /* The conversation is gone: the text waits as a new subject to the same people. The mail answered is gone: the
           answer goes into its conversation without it. */
        if (back.code === 'THREAD_GONE') {
          this.target.set('new');
          this.reply.set(null);
        } else if (back.code === 'REPLY_TARGET_GONE') {
          this.reply.set(null);
        }
        const inSight = this.layout.panes() === 2 || this.layout.front() === 'main';
        this.ui.toast(back.message, back.code === 'CANCELLED' ? 'ok' : 'err', inSight ? undefined : { label: 'Openen', run: () => this.store.openChat(back.entry.key) });
        if (back.details && inSight) afterNextRender(() => this.openDetails(), { injector: this.injector });
      });
    });
    // Both scrollers need the actual height of this one writer, including when a
    // file or reply line appears. Release the list's end stop on close or fold.
    effect(onCleanup => {
      if (!this.wideWriter()) return;
      const bar = this.host.nativeElement;
      const frame = bar.closest<HTMLElement>('app-mail-frame');
      if (!frame) return;
      const size = new ResizeObserver(() => {
        frame.style.setProperty('--mf-writer-h', `${bar.offsetHeight}px`);
      });
      size.observe(bar);
      onCleanup(() => {
        size.disconnect();
        frame.style.removeProperty('--mf-writer-h');
      });
    });
    /* The field's cap and the text's own height, read off the drawn row: the accessory lines give way when the room in
       sight is short (a keyboard, a phone held sideways) or the text grows. */
    const read = (): void => {
      const shape = this.shape()?.nativeElement;
      const text = this.field()?.nativeElement;
      /* The chat pane's height: a desk's caps (45 % for the text, 70 % for the large panel) are parts of it. */
      const pane = this.host.nativeElement.parentElement;
      if (pane) this.host.nativeElement.style.setProperty('--mc-pane', `${pane.clientHeight}px`);
      if (shape) {
        const max = parseFloat(getComputedStyle(shape).maxHeight);
        this.cap.set(Number.isFinite(max) ? max : Number.POSITIVE_INFINITY);
      }
      if (text) {
        /* The text's height as it would stand: its content (scrollHeight, also while the cap squeezes it), at most its lines. */
        const style = getComputedStyle(text);
        const most = parseFloat(style.maxHeight);
        const least = parseFloat(style.minHeight) || 0;
        this.textHeight.set(Math.round(Math.max(least, Math.min(text.scrollHeight, Number.isFinite(most) ? most : text.scrollHeight))));
      }
    };
    let frame = 0;
    /* After a resize two frames on: MailViewport writes the visible height (--mf-vvh) in the frame after it. */
    const measure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(read)));
    };
    effect(() => {
      /* What moves the cap or the text's height: the text, the subject line, Claude's row and the round button, the
         layout state, the keyboard. Read once the row is drawn. */
      this.body();
      this.isNew();
      this.claudePills();
      this.opened();
      this.writerOpen();
      this.large();
      this.sheet();
      this.go();
      this.layout.state();
      this.viewport.keyboard();
      this.desk();
      afterNextRender(() => {
        if (!this.destroyed) read();
      }, { injector: this.injector });
      measure();
    });
    /* Where field-sizing is missing (older WebKit) the field grows by script, as round 8 did. */
    const sizing = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
    afterNextRender(() => {
      window.visualViewport?.addEventListener('resize', measure);
      window.addEventListener('resize', measure);
    });
    if (!sizing) {
      effect(() => {
        this.body();
        this.writerOpen();
        this.layout.state();
        afterNextRender(() => this.grow(), { injector: this.injector });
      });
    }
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.version++;
      this.outbox.showing(this, null);
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener('resize', measure);
      window.removeEventListener('resize', measure);
      this.detailsRef?.close();
      clearTimeout(this.sheetTimer);
      clearTimeout(this.givenTimer);
      for (const url of this.urls.values()) URL.revokeObjectURL(url);
      this.urls.clear();
    });
  }

  /* ------------------------------------------------------------ what the host calls */

  /** Puts the cursor at the end of the text. */
  focus(): void {
    if (!this.desk() && !this.writerOpen()) {
      this.writerOpen.set(true);
      // The host binding is refreshed by the parent view. Reveal the field in the
      // same tap so Safari can give it the keyboard before the next render.
      this.host.nativeElement.classList.add('is-writer');
      this.cdr.detectChanges();
    }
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
    if (named || answered || where.subject?.trim() || address) {
      this.pick.set(this.detail().chat.lastMessageAt ?? '');
      /* A start that says where it goes is a mail of its own, never the note of a forward that waited here. */
      this.forwarding.set(null);
    }
    if (text) {
      this.writerOpen.set(true);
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
    if (this.body().trim() || this.forwarding()) {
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

  /**
   * Answer one particular mail (a bubble's "Beantwoorden", a swipe, a double-click): the reply bar stands in the field
   * and the send goes into that mail's conversation, answering that mail. Its recipients: the server's reply defaults
   * when it has the outbox (be-contract 4.8), else the conversation's own. null closes the reply bar.
   */
  replyTo(mail: ChatMessage | null): void {
    if (!mail) {
      this.reply.set(null);
      /* The recipients the server gave for that one mail go with its reply bar; recipients changed by hand stay. */
      const given = this.defaultsGiven;
      this.defaultsGiven = null;
      if (given && sameList(this.toOverride(), given.to) && sameList(this.ccOverride(), given.cc)) {
        this.toOverride.set(null);
        this.ccOverride.set(null);
        if (this.fromOverride() === given.from) this.fromOverride.set(null);
      }
      return;
    }
    this.defaultsGiven = null;
    /* The reply bar takes the forward bar's place: a forward that stayed would go out unseen instead of the answer. */
    this.forwarding.set(null);
    const text = (mail.ownText ?? mail.bodyText ?? mail.snippet ?? '').replace(/\s+/g, ' ').trim();
    this.reply.set({ id: mail.id, threadId: mail.threadId, subject: bareSubject(mail.subject), words: text.slice(0, 140) });
    if (!this.subjects().some((entry) => entry.threadId === mail.threadId)) this.held.set(this.subjectOf(mail));
    /* Answering that mail: its conversation, also when a newer one comes in meanwhile. */
    this.target.set(mail.threadId);
    this.subject.set('');
    this.toOverride.set(null);
    this.ccOverride.set(null);
    this.fromOverride.set(null);
    this.pick.set(null);
    if (this.store.can('outbox')) void this.replyDefaults(mail.id);
    this.settle();
  }

  /**
   * Doorsturen (4.15): this mail is passed on from this chat. A new conversation (the server makes the subject
   * "Fwd: …" when none is typed), the forwarded mail goes along whole with its files; the text is an optional note.
   * `to`: an address chosen in "Nieuw bericht" for a relation with several.
   */
  forwardOf(forward: MailForward, to: string | null = null): void {
    this.reply.set(null);
    this.defaultsGiven = null;
    this.forwarding.set(forward);
    this.target.set('new');
    this.subject.set('');
    this.toOverride.set(to && validAddress(to) ? [to.trim()] : null);
    this.ccOverride.set(null);
    this.fromOverride.set(null);
    this.pick.set(null);
    this.settle();
  }

  /** Files into the tray (the picker, a paste, a drop on the chat pane), within the 25 MB of a mail. */
  addFiles(added: File[]): void {
    if (!added.length) return;
    const next = [...this.files(), ...added];
    if (next.reduce((sum, file) => sum + file.size, 0) > MAX_ATTACHMENT_BYTES) {
      this.ui.toast('Samen mogen de bijlagen hoogstens 25 MB zijn.', 'err');
      return;
    }
    this.files.set(next);
    this.lost.set([]);
    this.writerOpen.set(true);
  }

  /** This bar still stands and has this chat: a send that comes back late may go into its field (`takeBack`). */
  holds(key: ChatKey): boolean {
    return !this.destroyed && this.loadedKey === key;
  }

  /**
   * A send comes back into the bar ("Ongedaan maken" within the hold, "Bewerken" of a failed one, a refusal): its text,
   * subject, conversation, reply target, recipients, sender and files. Something typed meanwhile stays, under it. It is
   * a new send from here on: the draft gets a new send id.
   */
  takeBack(entry: OutboxEntry): void {
    const input = entry.input;
    const kept = input.bar;
    const typed = this.body().trim();
    this.body.set(typed && typed !== entry.body.trim() ? `${entry.body}\n\n${this.body()}` : entry.body);
    this.returnedLanguage.set(input.mailLanguage ? { given: entry.body, language: input.mailLanguage } : null);
    const mail = input.replyToMessageId ? this.detail().messages.find((message) => message.id === input.replyToMessageId) : undefined;
    const answered = kept?.reply ?? (mail ? { id: mail.id, threadId: mail.threadId, subject: bareSubject(mail.subject), words: (mail.ownText ?? mail.bodyText ?? mail.snippet ?? '').replace(/\s+/g, ' ').trim().slice(0, 140) } : null);
    if (input.threadId) {
      if (kept?.held && kept.held.threadId === input.threadId) this.held.set(kept.held);
      /* The chat's newest conversation stays the chat's own choice (as `choose` keeps it), unless one mail was answered:
         emptied, the bar then follows the chat again instead of holding on to a conversation nothing is written for. */
      this.target.set(!answered && input.threadId === this.subjects()[0]?.threadId && !this.stale() ? null : input.threadId);
      this.subject.set('');
    } else {
      this.target.set('new');
      this.subject.set(input.subject ?? entry.subject ?? '');
    }
    /* Recipients only as the writer's own when they are not the conversation's (or the chat's) own. */
    const ownTo = this.defaultTo();
    const ownCc = this.targetSubject()?.cc.map((address) => address.email) ?? [];
    this.toOverride.set(input.to?.length && !sameList(input.to, ownTo) ? [...input.to] : null);
    this.ccOverride.set(input.cc?.length && !sameList(input.cc, ownCc) ? [...input.cc] : input.cc?.length || !ownCc.length ? null : []);
    this.bccList.set(input.bcc?.length ? [...input.bcc] : []);
    const sender = input.from ? this.fromOptions().find((option) => option.email.toLowerCase() === input.from?.toLowerCase()) : undefined;
    this.fromOverride.set(sender && sender !== this.usualFrom() ? senderId(sender) : null);
    this.reply.set(answered);
    /* A forward that came back: the mail it passes on is back in its bar (the server may say why it did not leave). */
    this.forwarding.set(input.forwardOfMessageId
      ? kept?.forward ?? { id: input.forwardOfMessageId, subject: input.forwardSubject ?? '', words: '' } : null);
    if (input.dutch?.trim()) {
      this.aside.set({ label: 'Je tekst', text: input.dutch, restore: input.dutch, back: 'Terugzetten', kind: 'translated',
        given: entry.body, reviewed: entry.body.trim(), language: input.mailLanguage });
    }
    if (entry.files.length) this.files.update((files) => [...files, ...entry.files.filter((file) => !files.includes(file))]);
    else if (entry.fileNames.length) this.lost.set([...entry.fileNames]);
    /* Kept at once: a chat opened in this same moment takes the bar before the effects that keep it have run. */
    this.keep(entry.key, this.snapshot());
    this.drafts.setFiles(entry.key, this.files());
    this.drafts.renewClientId(input.key);
    this.settle();
  }

  /** What the bar holds now, as a draft. */
  private snapshot(): ChatDraft {
    const files = this.files();
    const returned = this.returnedLanguage();
    return {
      body: this.body(), target: this.target(), held: this.held(), subject: this.subject(), to: this.toOverride(), cc: this.ccOverride(),
      mailLanguage: returned?.given === this.body() ? returned.language : null,
      from: this.fromOverride(), lang: this.lang(), aside: this.aside(), picked: this.pick(), bcc: this.bccList().length ? this.bccList() : null,
      reply: this.reply(), forward: this.forwarding(), fileNames: files.length ? files.map((file) => file.name) : this.lost(),
    };
  }

  /**
   * Keeps a draft under a chat's key, or forgets the key when nothing in it is worth keeping. Where a start pointed the
   * answer (a person picked on a card) is kept only with something written under it: the chat opened again later
   * answers as it does by itself.
   */
  private keep(key: ChatKey, draft: ChatDraft): void {
    const own = draft.picked !== null && !draft.body.trim() ? { ...draft, target: null, held: null, subject: '', to: null, cc: null, picked: null } : draft;
    const kept = !!own.body.trim() || !!own.subject.trim() || own.target !== null || !!own.to || !!own.cc || !!own.from || !!own.lang || !!own.aside
      || !!own.bcc?.length || !!own.reply || !!own.fileNames?.length;
    if (kept) this.drafts.set(key, own);
    else this.drafts.clear(key);
  }

  /* ------------------------------------------------------------ words */

  /** A first name for an address: the name the chat knows for it ("Ines" of "Ines De Backer"), else the address. */
  firstName(email: string): string {
    const name = this.nameOf(email);
    return name === email ? email : name.split(/\s+/)[0];
  }

  /** The name the chat knows for an address, else the address. */
  nameOf(email: string): string {
    const lower = email.toLocaleLowerCase('en');
    const known = [...(this.detail().emails ?? []), ...this.choices().flatMap((entry) => [...entry.to, ...entry.cc])];
    const named = known.find((address) => address.email.toLocaleLowerCase('en') === lower && !!address.name?.trim() && address.name.trim().toLocaleLowerCase('en') !== lower);
    return named?.name?.trim() || email;
  }

  idOf(sender: ChatSender): string {
    return senderId(sender);
  }

  /** A conversation in the Onderwerp list: its subject and when its newest mail came. */
  subjectOption(entry: ChatSubject): { subject: string; when: string } {
    return { subject: bareSubject(entry.subject) || '(geen onderwerp)', when: rowTime(entry.lastMessageAt, Date.now()) };
  }

  /* ------------------------------------------------------------ the details */

  /**
   * The details (Aan, Cc, Bcc, Van, Onderwerp): a popover above the recipients line with a pointer, a half sheet on
   * touch (MailOverlay). On touch the cursor stays in the text, so the keyboard stays up under the sheet. Closing leaves
   * nothing behind that would hold the send back out of sight: half an address is taken in, an Aan emptied follows the
   * conversation again.
   */
  openDetails(anchor?: Element | null): void {
    if (this.detailsRef) return;
    if (this.inlineWriter()) {
      this.writerOpen.set(true);
      this.inlinePanel.set('details');
      return;
    }
    const field = this.field()?.nativeElement;
    const typing = !!field && document.activeElement === field;
    this.anchorEl = anchor ?? this.shape()?.nativeElement ?? null;
    const ref = this.overlay.sheet(this.detailsSheet(), { mode: this.sheetMode(), pick: () => ({ mode: this.sheetMode() }), anchor: this.anchorEl, title: 'Ontvangers', width: 430 });
    this.detailsRef = ref;
    if (typing && !this.layout.pointer()) requestAnimationFrame(() => requestAnimationFrame(() => field?.focus({ preventScroll: true })));
    void ref.closed.then(() => {
      if (this.detailsRef === ref) this.detailsRef = null;
      this.commitDetails();
    });
  }

  private commitDetails(): void {
    for (const kind of ['to', 'cc', 'bcc'] as const) this.commit(kind);
    if (this.toWrong() || this.ccWrong() || this.bccWrong()) {
      this.ui.toast('Vul het adres aan of kies een ontvanger uit de lijst.', 'err');
    } else if (this.toOverride()?.length === 0) {
      this.ui.toast('Kies minstens één ontvanger bij Aan.', 'err');
    }
  }

  togglePanel(next: 'from' | 'details' | 'tools' | 'templates'): void {
    const current = this.inlinePanel();
    this.closePanel();
    if (next !== current) this.inlinePanel.set(next);
  }

  closePanel(): void {
    const details = this.inlinePanel() === 'details';
    this.inlinePanel.set(null);
    if (details) this.commitDetails();
  }

  escapePanel(event: Event): void {
    if (!this.inlinePanel()) return;
    event.preventDefault();
    event.stopPropagation();
    this.closePanel();
  }

  closeDetails(): void {
    this.closePanel();
    this.detailsRef?.close();
  }

  /**
   * How the bar's own sheets open: a popover with a pointer, a half sheet on touch; folded sideways (compact height)
   * always a popover (the reference's 3.4), since a half sheet of 60 % shows one row above the keyboard there.
   */
  private sheetMode(): 'auto' | 'popover' {
    return this.layout.state() === 'compact' ? 'popover' : 'auto';
  }

  /** What the details were opened from (the recipients line, the field); null when they are not open. */
  detailsAnchor(): Element | null {
    return this.detailsRef ? this.anchorEl : null;
  }

  /** The field's shape: the details popover follows it when it grows. */
  fieldShape(): Element | null {
    return this.shape()?.nativeElement ?? null;
  }

  /** Another conversation, or a new subject, chosen by the writer: from now on the choice is theirs, not the start's. */
  pickTarget(value: string): void {
    this.subjectSplit.set(false);
    this.choose(value);
    this.pick.set(null);
    if (value !== 'new' && this.reply()?.threadId !== Number(value)) this.reply.set(null);
    /* A forward is always a new conversation: the writer chose an answer instead. */
    if (value !== 'new') this.forwarding.set(null);
    if (value === 'new') {
      this.reply.set(null);
      if (!this.desk()) this.subjectEditing.set(true);
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('input.mc__subject, input.ws__subj')?.focus({ preventScroll: true }), { injector: this.injector });
    }
  }

  selectSender(id: string): void {
    const sender = this.fromOptions().find(option => senderId(option) === id);
    if (sender) this.chooseFrom(sender);
  }

  /** A sender chosen by the writer. */
  chooseFrom(sender: ChatSender): void {
    // An explicit choice, even the current default, wins over late reply defaults.
    if (this.fromOptions().includes(sender)) this.fromOverride.set(senderId(sender));
  }

  /** Another conversation, or a new subject: the recipients and the sender follow it again. */
  private choose(value: string): void {
    const next = value === 'new' ? 'new' : Number(value);
    if (next !== 'new' && !Number.isInteger(next)) return;
    /* The chat's own choice stays "the newest": an answer keeps following it when a newer conversation comes in. */
    this.target.set(next !== 'new' && next === this.subjects()[0]?.threadId && !this.stale() ? null : next);
    this.toOverride.set(null);
    this.ccOverride.set(null);
    this.fromOverride.set(null);
  }

  textOf(field: 'to' | 'cc' | 'bcc'): WritableSignal<string> {
    return field === 'to' ? this.toText : field === 'cc' ? this.ccText : this.bccText;
  }

  listOf(field: 'to' | 'cc' | 'bcc'): string[] {
    return field === 'to' ? this.to() : field === 'cc' ? this.cc() : this.bcc();
  }

  typed(field: 'to' | 'cc' | 'bcc', value: string): void {
    /* A comma, semicolon or space ends an address: what stands before it becomes a chip. */
    if (/[,;\s]$/.test(value)) {
      const parsed = parseAddresses(value);
      if (parsed.addresses.length) this.add(field, parsed.addresses);
      // A space can also be the middle of a company or contact name.
      this.textOf(field).set(!parsed.addresses.length && value.endsWith(' ') ? value : parsed.rest);
      return;
    }
    this.textOf(field).set(value);
  }

  addressKey(field: 'to' | 'cc' | 'bcc', event: KeyboardEvent): void {
    const text = this.textOf(field)();
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commit(field);
    } else if (event.key === 'Backspace' && !text) {
      const list = this.listOf(field);
      if (list.length) this.set(field, list.slice(0, -1));
    }
  }

  /** Turns what stands in the field into chips; text that is no address stays, in red. */
  commit(field: 'to' | 'cc' | 'bcc'): void {
    const text = this.textOf(field);
    if (!text().trim()) return;
    const parsed = parseAddresses(text());
    if (parsed.addresses.length) this.add(field, parsed.addresses);
    text.set(parsed.rest);
  }

  pasted(field: 'to' | 'cc' | 'bcc', event: ClipboardEvent): void {
    const parsed = parseAddresses(event.clipboardData?.getData('text') ?? '');
    if (!parsed.addresses.length) return;
    event.preventDefault();
    this.add(field, parsed.addresses);
  }

  remove(field: 'to' | 'cc' | 'bcc', address: string): void {
    this.set(field, this.listOf(field).filter((entry) => entry !== address));
  }

  chooseAddress(field: 'to' | 'cc' | 'bcc', address: string): void {
    if (!validAddress(address)) return;
    this.add(field, [address]);
    this.textOf(field).set('');
  }

  private add(field: 'to' | 'cc' | 'bcc', addresses: string[]): void {
    const used = new Set([...this.to(), ...this.cc(), ...this.bcc()].map((item) => item.toLowerCase()));
    const fresh = addresses.map((item) => item.trim().toLowerCase()).filter((item) => {
      if (used.has(item)) return false;
      used.add(item);
      return true;
    });
    if (fresh.length) this.set(field, [...this.listOf(field), ...fresh]);
    if (fresh.length < addresses.length) this.ui.toast('Dit adres staat al bij de ontvangers.');
  }

  /** From the first change on the recipients are the writer's own: they no longer follow the conversation (nor the start). */
  private set(field: 'to' | 'cc' | 'bcc', addresses: string[]): void {
    if (field === 'bcc') this.bccList.set(addresses);
    else (field === 'to' ? this.toOverride : this.ccOverride).set(addresses);
    this.pick.set(null);
  }

  /** The server's defaults for an answer to one mail (be-contract 4.8): taken while the writer changed nothing. */
  private async replyDefaults(id: number): Promise<void> {
    const version = this.version;
    try {
      const defaults = await this.chats.replyDefaults(id);
      if (version !== this.version || this.reply()?.id !== id || this.toOverride() !== null || this.ccOverride() !== null) return;
      const same = (a: readonly string[], b: readonly string[]): boolean =>
        a.length === b.length && a.every((email) => b.some((other) => other.toLocaleLowerCase('en') === email.toLocaleLowerCase('en')));
      const to = defaults.to.map((address) => address.email);
      const cc = defaults.cc.map((address) => address.email);
      if (!same(to, this.to())) this.toOverride.set(to);
      if (!same(cc, this.cc())) this.ccOverride.set(cc);
      const sender = defaults.from ? this.fromOptions().find((option) => option.email.toLowerCase() === defaults.from?.toLowerCase()) : undefined;
      const applied = sender && this.fromOverride() === null && sender !== this.usualFrom() ? senderId(sender) : null;
      if (applied) this.fromOverride.set(applied);
      this.defaultsGiven = { to: this.toOverride(), cc: this.ccOverride(), from: applied };
    } catch { /* the conversation's own recipients stay: they are what an answer there gets by itself */ }
  }

  /** A conversation for a mail the chat's list does not hold (an older one): kept as the answer's conversation. */
  private subjectOf(mail: ChatMessage): ChatSubject {
    const ours = new Set((this.detail().senders ?? []).map((sender) => sender.email.toLocaleLowerCase('en')));
    const others = (list: readonly { name: string | null; email: string }[]) => list.filter((address) => !ours.has(address.email.toLocaleLowerCase('en')));
    const incoming = mail.direction === 'IN';
    return {
      threadId: mail.threadId, subject: mail.subject, lastMessageAt: mail.sentAt, mailboxId: mail.mailboxId,
      to: incoming ? [mail.from] : others(mail.to), cc: incoming ? others([...mail.to, ...mail.cc]) : others(mail.cc),
      from: incoming ? mail.to.find((address) => ours.has(address.email.toLocaleLowerCase('en')))?.email ?? null : mail.from.email,
    };
  }

  /* ------------------------------------------------------------ the text */

  typedBody(field: HTMLTextAreaElement): void {
    if (this.inlinePanel()) this.closePanel();
    this.body.set(field.value);
  }

  /**
   * Keys of the text (web-architecture 5.3): with a pointer and "Enter verstuurt" on, Enter sends and Shift+Enter is a
   * new line; off (the default, M4) Enter is a new line; on touch the return key is a new line; Cmd/Ctrl+Enter sends
   * everywhere. Never while a composition is open, never with nothing to send. Esc closes the reply bar, else leaves
   * the field. "/" in an empty field lists the templates.
   */
  bodyKey(event: KeyboardEvent): void {
    // Touch keeps the keyboard and caret in the wide writer while its menu is
    // open. Never interpret a menu key as Send or a change to the draft.
    if (this.inlinePanel()) {
      if (event.key === 'Escape') { this.escapePanel(event); return; }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        this.closePanel();
        return;
      }
      if (!event.isComposing && event.key.length === 1) this.closePanel();
    } else if (this.plusOpen() && this.wideWriter()) {
      if (event.key === 'Escape') return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') return;
      this.overlay.closeMenu(null);
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        return;
      }
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j' && this.ai()) {
      /* Claude while typing (ai-ontwerp 5.12): opens or closes the panel; the cursor stays. */
      event.preventDefault();
      this.claude.toggle(event.target as Element);
    } else if (event.key === 'Enter') {
      if (event.isComposing || event.keyCode === 229) return;
      const mod = event.metaKey || event.ctrlKey;
      const sends = mod || (this.layout.pointer() && this.prefs.enterSends() && !event.shiftKey && !event.altKey);
      if (!sends) return;
      event.preventDefault();
      /* Only a fresh press sends: a held key (Gebruiken's Cmd+Enter that moved the focus here) never does. */
      if (event.repeat) return;
      this.sendNow();
    } else if (event.key === 'Escape') {
      if (this.overlay.anyOpen()) return;
      if (this.reply() && this.desk()) {
        event.preventDefault();
        event.stopPropagation();
        this.replyTo(null);
      } else if (this.large() && this.desk()) {
        event.preventDefault();
        event.stopPropagation();
        this.large.set(false);
      } else {
        event.preventDefault();
        event.stopPropagation();
        this.closeWriter();
      }
    } else if (event.key === '/' && !this.body() && this.templates().length && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      void this.openTemplates(this.shape()?.nativeElement ?? null);
    }
  }

  /** Enter in the subject line goes on to the text. */
  subjectKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    this.focus();
  }

  /** A paste that carries files (a screenshot) puts them in the tray; text is pasted as text. */
  pastedBody(event: ClipboardEvent): void {
    const data = event.clipboardData;
    const files = Array.from(data?.files ?? []);
    if (!files.length) return;
    const stamp = new Date().toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/:/g, '.');
    this.addFiles(files.map((file) => (/^image\.\w+$/i.test(file.name) ? new File([file], `Schermafbeelding ${stamp}.${file.name.split('.').pop()}`, { type: file.type }) : file)));
    if (!data?.types.includes('text/plain')) event.preventDefault();
  }

  /** A press on the field's own ground (between its lines) puts the cursor in the text. */
  shapeClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.focus();
  }

  /** The field is as tall as its text (fallback where `field-sizing: content` is missing): its CSS caps it. */
  private grow(): void {
    const field = this.field()?.nativeElement;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }

  /** After a text was put in the field from outside: once it is drawn, the cursor stands at its end. */
  private settle(): void {
    afterNextRender(() => {
      if (!this.destroyed) this.focus();
    }, { injector: this.injector });
  }

  /** Cancelling a touch pointerdown suppresses WebKit's click. Prevent the
   * subsequent mouse focus change instead, leaving native selects alone. */
  keepTextFocus(event: MouseEvent): void {
    if (event.type === 'pointerdown') {
      if (!this.wideWriter() && (event as PointerEvent).pointerType !== 'touch') event.preventDefault();
    } else if (event.target instanceof Element
        && event.target.closest('button:not(.mc__writer-close, .mc__file-count)')) {
      event.preventDefault();
    }
  }

  /* ------------------------------------------------------------ files */

  showFiles(): void {
    this.filesOpen.set(true);
    // At the shortest keyboard height a subject and the attachment tray
    // cannot both fit. Dismiss the keyboard to reveal the existing tray.
    if (this.wideWriter() && this.viewport.keyboard()) {
      this.host.nativeElement.querySelector<HTMLElement>('textarea:focus, input:focus')?.blur();
    }
  }

  pickFiles(): void {
    this.picker()?.nativeElement.click();
  }

  picked(input: HTMLInputElement): void {
    this.addFiles(Array.from(input.files ?? []));
    input.value = '';
  }

  removeFile(index: number): void {
    this.files.update((files) => files.filter((_, at) => at !== index));
  }

  /* ------------------------------------------------------------ the "+" */

  /**
   * A menu opened from a button of the row. A press on "+" or the globe leaves the cursor in the text,
   * and a focused text field always matches :focus-visible, which MailOverlay reads as a keyboard
   * opening: its first row would take the focus and look chosen. For a click made with a mouse or a finger (detail > 0;
   * a key's click has 0) the text lets go of the focus while the menu is open, and takes it back when the menu closes
   * with the focus nowhere in particular, as MailOverlay gives it back to the element that had it.
   */
  private async menuFrom(request: MailMenuRequest, event?: MouseEvent): Promise<string | null> {
    // Blurring here would switch MailViewport to its keyboard-free height,
    // displacing both the anchor and Send before the OS keyboard has moved.
    if (this.wideWriter()) return this.overlay.menu({ ...request, writer: this.host.nativeElement });
    const field = this.field()?.nativeElement;
    const lent = !!field && !!event && event.detail > 0 && document.activeElement === field;
    this.lending = lent;
    if (lent) field.blur();
    const id = await this.overlay.menu(request);
    if (lent && field.isConnected && !this.destroyed) {
      const active = document.activeElement;
      if (!active || active === document.body || active.closest('app-mail-overlays')) field.focus({ preventScroll: true });
    }
    this.lending = false;
    if (field && document.activeElement !== field) this.focused.set(false);
    return id;
  }

  /** "+" (D16): Bestanden, Sjabloon ▸, Nieuw onderwerp, Details, Notitie, Taak. */
  async openPlus(event?: MouseEvent): Promise<void> {
    if (this.inlineWriter()) {
      if (this.inlinePanel() === 'templates') this.closePanel();
      else this.togglePanel('tools');
      return;
    }
    const plus = this.plus()?.nativeElement;
    if (!plus) return;
    const items: MailMenuItem[] = [{ id: 'file', label: 'Bestanden', iconName: 'clip' }];
    if (this.templates().length) items.push({ id: 'template', label: 'Sjabloon', iconName: 'file', children: this.templateItems() });
    items.push({ id: 'new', label: 'Nieuw onderwerp', iconName: 'compose', disabled: this.isNew() && this.target() === 'new' });
    items.push({ id: 'details', label: 'Ontvangers en afzender', iconName: 'person' });
    if (this.asides()) {
      items.push({ id: 'note', label: 'Notitie', iconName: 'note', divider: true });
      items.push({ id: 'task', label: 'Taak', iconName: 'task' });
    }
    const id = await this.menuFrom({ items, anchor: plus, title: 'Toevoegen', side: 'above', align: this.desk() ? 'start' : 'end' }, event);
    if (id) this.useTool(id);
  }

  useTool(id: string): void {
    this.closePanel();
    if (id === 'file') this.pickFiles();
    else if (id.startsWith('tpl:')) void this.pickTemplate(id.slice(4));
    else if (id === 'new') this.pickTarget('new');
    else if (id === 'details') this.openDetails(this.shape()?.nativeElement ?? this.plus()?.nativeElement);
    else if (id === 'note') this.note.emit();
    else if (id === 'task') this.task.emit();
  }

  /** Every template once: it is put in the chat's language when it is used. */
  private templateItems(): MailMenuItem[] {
    return this.templates().map((template) => ({ id: `tpl:${template.id}`, label: template.title }));
  }

  /** "/" in an empty field: the templates in a menu at the field. */
  private async openTemplates(anchor: Element | null): Promise<void> {
    if (!anchor) return;
    if (this.inlineWriter()) {
      this.inlinePanel.set('templates');
      return;
    }
    const id = await this.overlay.menu({ items: this.templateItems(), anchor, title: 'Sjabloon', side: 'above', align: 'start' });
    if (id?.startsWith('tpl:')) void this.pickTemplate(id.slice(4));
  }

  /**
   * A template in the chat's language, its blanks filled in: the server answers the Dutch text as it was written for
   * a Dutch chat (or one whose language is not known, or without Claude), else the text it makes once per language
   * and keeps. When that fails the Dutch text as the app last read it is put in after all: the writer still has
   * something to send, and a toast says it is Dutch.
   */
  async pickTemplate(id: string): Promise<void> {
    const template = this.templates().find((entry) => String(entry.id) === id);
    if (!template || this.busy() !== null) return;
    const language = this.theirs() || 'nl';
    const version = this.version;
    this.busy.set('template');
    try {
      const rendered = await this.chats.renderTemplate(template.id, language);
      if (version !== this.version) return;
      this.busy.set(null);
      this.insertTemplate(rendered.text, rendered.translated ? language : 'nl');
      if (language !== 'nl' && !rendered.translated) this.ui.toast('Het sjabloon staat er in het Nederlands.');
    } catch {
      if (version !== this.version) return;
      this.busy.set(null);
      this.insertTemplate(template.body, 'nl');
      /* For a Dutch chat nothing is lost: the text that was asked for is the one that now stands there. */
      if (language !== 'nl') this.ui.toast('Vertalen lukte niet: het sjabloon staat er in het Nederlands.', 'err');
    } finally {
      if (version === this.version) this.busy.set(null);
    }
  }

  private insertTemplate(template: string, language: string): void {
    const facts = this.facts();
    const before = this.body();
    this.insert(fillTemplate(template, { ...facts, company: facts.company || '[bedrijf]', number: facts.number || '[nummer]' }));
    const text = this.body();
    const gaps = mailFields(text, before);
    if (language === 'nl' && !gaps.length) return;
    this.aside.set({ label: 'Sjabloon', kind: language === 'nl' ? 'improved' : 'translated', text: '', restore: before || null,
      back: 'vorige tekst', language: before.trim() ? outgoingLanguage(text) : language, given: text, gaps });
  }

  /* ------------------------------------------------------------ Claude: his text and Claude's (ClaudeDesk) */

  /** "vorige tekst": his own words back in the field; "nieuwste tekst" puts Claude's text (with his edits) back again. */
  restore(): void {
    const kept = this.aside();
    if (!kept || kept.restore === null || this.busy() !== null) return;
    const now = this.body();
    this.body.set(kept.restore);
    this.aside.set({ ...kept, restore: now, swapped: !kept.swapped });
    this.settle();
  }

  /** The stop square: the template being made ready is dropped; the text stays as it was before. */
  private stopTemplate(): void {
    this.version++;
    this.busy.set(null);
    this.settle();
  }

  /* ------------------------------------------------------------ the round button and sending */

  goPressed(): void {
    const go = this.go();
    if (this.inlinePanel() && go !== 'stop') { this.closePanel(); return; }
    if (!this.inlineWriter() && this.plusOpen() && this.wideWriter()) {
      this.overlay.closeMenu(null);
      return;
    }
    if (go === 'send') this.sendNow();
    else if (go === 'stop') this.stopTemplate();
  }

  /** Send, or show why it cannot go: an address that is not one opens the details; a gap Claude left asks first. */
  private sendNow(): void {
    for (const kind of ['to', 'cc', 'bcc'] as const) this.commit(kind);
    if (this.canSend()) {
      if (this.openFields().length) this.review().fill();
      else void this.send();
      return;
    }
    if (this.bcc().length && !this.canBcc()) {
      this.ui.toast('Bcc kan hier nu niet mee: haal de Bcc-adressen weg of zet ze in Cc.', 'err');
      this.openDetails();
      return;
    }
    if (this.toWrong() || this.ccWrong() || this.bccWrong() || this.toOverride()?.length === 0) this.openDetails();
  }

  /**
   * Round 9 (web-architecture 5.6): the send goes to the outbox, which shows it at once and holds it 10 s ("Ongedaan
   * maken"), then sends it; the bar is empty in the same frame. The draft's send id goes along, so a repeated try never
   * makes a second mail. The chat draws the waiting mail and goes to the newest (MailOutbox.pending).
   */
  async send(): Promise<void> {
    for (const kind of ['to', 'cc', 'bcc'] as const) this.commit(kind);
    if (!this.canSend()) return;
    if (this.openFields().length) { this.review().fill(); return; }
    const key = this.key();
    const subject = this.targetSubject();
    const sender = this.from();
    const reply = this.reply();
    const forward = this.forwarding();
    const draft: OutboxDraft = { clientId: this.drafts.clientIdOf(key), key, body: this.body().replace(/\s+$/, '') };
    if (forward) {
      /* Doorsturen: always a new conversation (be-contract 4.2); the server makes "Fwd: <onderwerp>" when none is typed. */
      draft.forwardOfMessageId = forward.id;
      draft.forwardSubject = forward.subject;
      const typed = this.subject().trim();
      draft.subject = typed || null;
      if (sender) draft.mailboxId = sender.mailboxId;
    } else if (subject) {
      draft.threadId = subject.threadId;
      if (reply && reply.threadId === subject.threadId) draft.replyToMessageId = reply.id;
    } else {
      const typed = this.subject().trim();
      draft.subject = typed || null;
      if (sender) draft.mailboxId = sender.mailboxId;
    }
    /* What stands in Aan and Cc is what is sent; an empty Aan nobody touched leaves the choice to the server (a relation's own address). */
    const to = this.to();
    const cc = this.cc();
    if (to.length) draft.to = to;
    if (to.length || cc.length) draft.cc = cc;
    if (this.bcc().length && this.canBcc()) draft.bcc = [...this.bcc()];
    if (sender) draft.from = sender.email;
    const aside = this.aside();
    if (!forward) draft.mailLanguage = outgoingLanguage(draft.body, aside ?? this.returnedLanguage());
    const reading = this.cleanReading();
    if (!forward && reading && draft.mailLanguage !== 'nl') draft.dutch = reading;
    draft.bar = { ...this.snapshot(), body: '', held: subject };
    this.outbox.enqueue(draft, this.files());
    this.returnedLanguage.set(null);
    /* Inside the ERP's iOS app the send is felt (D23: one light impact). */
    if (this.bridge.present) this.bridge.haptic('light');
    this.body.set('');
    this.subject.set('');
    this.subjectEditing.set(false);
    this.subjectSplit.set(false);
    this.target.set(null);
    this.toOverride.set(null);
    this.ccOverride.set(null);
    this.bccList.set([]);
    this.fromOverride.set(null);
    this.aside.set(null);
    this.pick.set(null);
    this.reply.set(null);
    this.forwarding.set(null);
    this.defaultsGiven = null;
    this.files.set([]);
    this.lost.set([]);
    this.toText.set('');
    this.ccText.set('');
    this.bccText.set('');
    this.expanded.set(false);
    this.filesOpen.set(false);
    this.large.set(false);
    this.inlinePanel.set(null);
    this.detailsRef?.close();
    /* Close once the waiting bubble is drawn. */
    afterNextRender(() => requestAnimationFrame(() => {
      if (!this.destroyed && !this.desk() && this.key() === key && !this.body() && !this.files().length) this.closeWriter(false);
    }), { injector: this.injector });
  }

  /* ------------------------------------------------------------ UX round: the field opens, Claude's sheet, the writer sheet */

  /** The text took the focus: the field opens (CSS); on a folded Duo outside the app the bar becomes the writer sheet. */
  focused$(): void {
    this.focused.set(true);
    this.writerOpen.set(true);
    if (!this.sheet() && this.sheetable()) this.openSheet();
  }

  blurred(): void {
    if (!this.lending) this.focused.set(false);
  }

  /**
   * A press in Claude's row: an action starts at once in the panel, the sparkle opens it. On touch the field lets go
   * of the focus first (the panel's sheet takes the screen's foot); with a mouse the cursor stays in the text.
   */
  claudePicked(id: string, from: HTMLElement): void {
    if (!this.layout.pointer()) this.field()?.nativeElement.blur();
    if (id === 'claude') this.claude.toggle(from);
    else if (id === 'REPLY' || id === 'IMPROVE' || id === 'TRANSLATE' || id === 'THEIRS') this.claude.act(id, from);
  }

  /**
   * Gebruiken (ai-ontwerp 5.6): Claude's text in the field in place of what was there, his own words one press away
   * ("vorige tekst"), the cursor on the first gap Claude left, else at the end; the field glows soft for a moment. A
   * translation keeps a Dutch text, sent along as `dutch` (F4): Claude's Dutch reading of the very text that goes out
   * when it gave one. The author's original draft is only used for undo.
   */
  useClaude(given: ClaudeGiven): void {
    /* An answer for another conversation, on an empty field: the writer goes there first. */
    if (given.threadId !== null && !this.body().trim() && this.targetSubject()?.threadId !== given.threadId
      && this.subjects().some((entry) => entry.threadId === given.threadId)) this.pickTarget(String(given.threadId));
    const before = this.body();
    /* What stands in the field may be Claude's own earlier text: his own words stay the ones kept, his Dutch the one
       a translation sends along (F4). */
    const earlier = this.aside();
    const claudes = !!earlier && !earlier.swapped;
    const restore = claudes ? earlier.restore : before.trim() ? before : null;
    const dutch = given.dutch || '';
    this.writerOpen.set(true);
    this.body.set(given.text);
    this.aside.set({
      kind: given.kind, label: 'Je tekst', text: dutch, reviewed: dutch ? given.text.trim() : undefined, back: 'vorige tekst', given: given.text,
      restore, language: given.language, gaps: given.gaps,
    });
    clearTimeout(this.givenTimer);
    this.given.set(true);
    this.givenTimer = setTimeout(() => this.given.set(false), 700);
    const gap = given.gaps.find((entry) => given.text.includes(entry));
    afterNextRender(() => {
      if (this.destroyed) return;
      if (gap) this.selectGap(gap);
      else this.focus();
    }, { injector: this.injector });
  }

  private givenTimer: ReturnType<typeof setTimeout> | undefined;

  /** The gaps Claude left that still stand in the field (ClaudeWriter). */
  givenGaps(): string[] {
    const aside = this.aside();
    if (!aside || aside.swapped) return [];
    const body = this.body();
    return (aside.gaps ?? []).filter((gap) => body.includes(gap));
  }

  /** Invullen: the gap selected in the text, so typing replaces it. */
  private selectGap(gap: string): void {
    this.focus();
    const field = this.field()?.nativeElement;
    const at = this.body().indexOf(gap);
    if (field && at >= 0) field.setSelectionRange(at, at + gap.length);
  }

  /** The conversation's name (the writer sheet's accessible name). */
  sheetTitle(): string {
    const chat = this.detail().chat;
    return chat.name?.trim() || chat.counterpartEmail || '';
  }

  /* ---- ux3 (Emre 2026-12-11, point C): the subject line. In the writer sheet it takes the place of the chat's name; on
     touch a new subject is a line too. A line until pressed, then a field (one text field in the writer otherwise). */

  /** The subject line is a field now (pressed). */
  readonly subjectEditing = signal(false);
  /** What the field holds while an answer's subject is being changed (it is applied when the field is left). */
  private readonly subjectTyped = signal('');
  /** An answer whose subject was changed: it goes as a new conversation (doneSubject). */
  private readonly subjectSplit = signal(false);
  /**
   * The one calm line under the subject (coordinator, ux3): an answer's subject being changed, or changed, makes a new
   * conversation. The send is never held back by it.
   */
  readonly subjectNote = computed<string | null>(() => {
    const note = 'Nieuw onderwerp: dit wordt een nieuw gesprek';
    if (this.subjectEditing()) {
      if (this.forwarding() || this.isNew()) return this.subjectSplit() ? note : null;
      const typed = this.subjectTyped().replace(/\s+/g, ' ').trim();
      return typed && typed.toLocaleLowerCase('nl') !== this.replySubject().toLocaleLowerCase('nl') ? note : null;
    }
    return this.subjectSplit() && this.isNew() && !this.forwarding() ? note : null;
  });
  /**
   * An answer's subject as the server makes it (backend InboxService: "Re: " + the answered mail's own subject, else the
   * conversation's): the send API takes no subject for an answer, only for a new conversation and a forward.
   */
  readonly replySubject = computed(() => {
    const target = this.targetSubject();
    if (!target) return '';
    const reply = this.reply();
    const bare = bareSubject(reply && reply.threadId === target.threadId ? reply.subject : target.subject);
    return bare ? `Re: ${bare}` : 'Re: (geen onderwerp)';
  });
  /** What the line says: the typed subject, "Onderwerp" (empty, a new mail), an answer's "Re: …", a forward's "Fwd: …". */
  readonly subjectLine = computed<{ text: string; empty: boolean }>(() => {
    const typed = this.subject().trim();
    const forward = this.forwarding();
    if (forward) return typed ? { text: typed, empty: false } : { text: `Fwd: ${bareSubject(forward.subject) || '(geen onderwerp)'}`, empty: false };
    if (!this.isNew()) return { text: this.replySubject(), empty: false };
    return typed ? { text: typed, empty: false } : { text: 'Onderwerp', empty: true };
  });

  /** What the field starts with when the line is pressed. */
  subjectValue(): string {
    return this.forwarding() || this.isNew() ? this.subject() : this.replySubject();
  }

  /** The line pressed: it becomes the field (the caller focuses it in the same press, so iOS keeps its keyboard). */
  editSubject(): void {
    this.subjectTyped.set(this.subjectValue());
    this.subjectEditing.set(true);
    /* Drawn now, inside the press: iOS moves its keyboard to a field focused in the same gesture. */
    this.cdr.detectChanges();
    const field = this.host.nativeElement.querySelector<HTMLInputElement>('input.mc__subject, input.ws__subj');
    if (!field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /** Typed in the subject field: a new mail's or a forward's subject follows at once (an answer's waits for the end). */
  typedSubject(value: string): void {
    this.subjectTyped.set(value);
    if (this.forwarding() || this.isNew()) this.subject.set(value);
  }

  /** The inline field (touch) let go: the line again. */
  subjectBlur(value: string): void {
    if (!this.desk()) this.doneSubject(value);
  }

  /**
   * The subject field is done (Enter, the focus elsewhere): the line again. A new mail or a forward keeps what was
   * typed. An answer cannot carry another subject (the server makes "Re: …"): a different one makes the mail a new
   * conversation to the same people from the same address, as a mail program does when the subject changes.
   */
  doneSubject(value: string): void {
    if (!this.subjectEditing()) return;
    this.subjectEditing.set(false);
    const typed = value.replace(/\s+/g, ' ').trim();
    if (this.forwarding() || this.isNew()) {
      this.subject.set(typed);
      return;
    }
    if (!typed || typed.toLocaleLowerCase('nl') === this.replySubject().toLocaleLowerCase('nl')) return;
    const to = this.to();
    const cc = this.cc();
    const from = this.from();
    this.choose('new');
    this.subjectSplit.set(true);
    this.pick.set(null);
    this.reply.set(null);
    this.subject.set(typed);
    this.toOverride.set(to.length ? [...to] : null);
    this.ccOverride.set(cc.length ? [...cc] : null);
    if (from) this.fromOverride.set(senderId(from));
  }

  /** Close either presentation while keeping the draft signals and file tray. */
  closeWriter(restoreFocus = true): void {
    this.closePanel();
    this.smallWindow.set(false);
    clearTimeout(this.sheetTimer);
    this.sheet.set(false);
    this.writerOpen.set(false);
    this.host.nativeElement.classList.remove('is-writer');
    this.large.set(false);
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.host.nativeElement.contains(active)) active.blur();
    if (restoreFocus && !this.desk()) afterNextRender(() => {
      if (this.writerOpen()) return;
      const owner = this.layout.sideRail() ? this.host.nativeElement.closest('app-mail-app') : this.host.nativeElement;
      owner?.querySelector<HTMLElement>('.mc__launch')?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  /** His own close of the writer sheet (the dimmed chat, the chevron, a pull down): the writer closes, the draft stays. */
  closeSheet(): void {
    if (!this.sheetable()) this.unsheet();
    else this.closeWriter();
  }

  /** Unfolding changes presentation only: the bar is inline again with the same field, focus and selection. */
  private unsheet(): void {
    clearTimeout(this.sheetTimer);
    const field = this.field()?.nativeElement;
    const kept = field && document.activeElement === field ? [field.selectionStart, field.selectionEnd] as const : null;
    this.sheet.set(false);
    if (kept) afterNextRender(() => {
      const again = this.field()?.nativeElement;
      if (!again || document.activeElement === again || this.overlay.anyOpen()) return;
      again.focus({ preventScroll: true });
      again.setSelectionRange(kept[0], kept[1]);
    }, { injector: this.injector });
  }

  /**
   * The writer sheet (point 6.3) only on a folded Duo outside the native app: the layout is the stack or compact, the
   * page says it is a Duo (<html data-duo>), and no host is around. From existing signals only.
   */
  private sheetable(): boolean {
    const state = this.layout.state();
    const root = document.documentElement;
    /* Folded only: the open Duo upright is the stack too since ux2, with room for the inline bar. */
    return !this.layout.hosted && (state === 'stack' || state === 'compact')
      && root.matches('[data-duo]:not([data-duo-open], [data-duo-classic])');
  }

  /** Fixed to the screen only once the pane's push has ended (a fixed box inside a moving pane is placed by the pane). */
  private openSheet(): void {
    clearTimeout(this.sheetTimer);
    if (this.host.nativeElement.closest('app-mail-frame')?.classList.contains('is-moving')) {
      this.sheetTimer = window.setTimeout(() => {
        if (!this.destroyed && this.writerOpen() && this.sheetable()) this.openSheet();
      }, 120);
      return;
    }
    this.sheet.set(true);
    if (!this.writerType()) {
      void import('./composer/writer-sheet').then((chunk) => {
        if (!this.destroyed) this.writerType.set(chunk.WriterSheet);
      }, () => this.sheet.set(false));
    }
  }
}

