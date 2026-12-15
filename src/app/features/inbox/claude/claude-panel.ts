import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input, signal, untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Ui } from '../../../shared/ui';
import { MailLayout } from '../mail-layout';
import { MailIcon, type MailIconName } from '../ui/mail-icon';
import { MailTicaReview } from '../data/mail-tica-review';
import { ClaudeBill, ClaudeDossier } from './claude-cards';
import { ClaudeDesk, languageWord, type ClaudeAction, type ClaudePlace, type ClaudeTweak } from './claude-desk';

const ROWS: Readonly<Record<ClaudeAction, { label: string; icon: MailIconName | 'lines' }>> = {
  REPLY: { label: 'Antwoord', icon: 'reply' },
  IMPROVE: { label: 'Verbeteren', icon: 'compose' },
  TRANSLATE: { label: 'Vertalen', icon: 'globe' },
  SUMMARY: { label: 'Samenvatten', icon: 'lines' },
  PLAN: { label: 'Inplannen', icon: 'calendar' },
};
const TWEAKS: readonly { id: ClaudeTweak; label: string }[] = [
  { id: 'SHORTER', label: 'Korter' }, { id: 'FORMAL', label: 'Formeler' }, { id: 'FRIENDLY', label: 'Vriendelijker' }, { id: 'WISH', label: 'Zelf zeggen' },
];
const TITLES = { REPLY: 'Antwoord', IMPROVE: 'Verbeterd', TRANSLATE: 'Vertaling' } as const;
/** A drag on the sheet's grip past this many px changes its height (or closes it). */
const DRAG_PX = 56;

/**
 * The one panel "Claude" (ai-ontwerp 5.5, 5.6, 5.7, 5.11, 5.12). It only draws ClaudeDesk: the actions, the busy state,
 * a result with its versions, adjustments and Gebruiken, a summary, a fault. Its own lazy chunk (`@defer` at each seat):
 * beside the mail on a desk (the relation card's seat), in the list's seat (narrow desk, the open Duo's left page), the
 * open Duo's lower page, a sheet of 54 % or the whole height on a phone, a side sheet when folded sideways.
 */
@Component({
  selector: 'app-claude-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, NgTemplateOutlet, ClaudeBill, ClaudeDossier, MailTicaReview],
  styleUrl: './claude-panel.scss',
  host: {
    class: 'cp',
    '[attr.data-place]': 'place()',
    '[attr.data-view]': 'view()',
    '[class.is-tall]': "place() === 'sheet' && desk.tall()",
    '[class.is-touch]': '!layout.pointer()',
    '[attr.role]': "column() ? 'complementary' : 'dialog'",
    '[attr.aria-modal]': "column() ? null : place() === 'sheet' && desk.tall() ? 'true' : 'false'",
    'aria-labelledby': 'cp-title',
    '(keydown)': 'key($event)',
    '(focusin)': 'focused($event)',
  },
  template: `
    @if (place() === 'sheet') {
      <div class="cp__grip" aria-hidden="true" (pointerdown)="dragStart($event)" (pointermove)="dragMove($event)" (pointerup)="dragEnd($event)"
           (pointercancel)="drag = null"><i></i></div>
    }
    <header class="cp__head">
      @if (view() !== 'home' && !compact() && desk.ai()) {
        <button type="button" class="cp__back" aria-label="Terug naar Claude" title="Terug naar Claude" (click)="desk.home()">
          <app-mail-icon name="back" [size]="18" /></button>
      }
      <h2 id="cp-title" class="cp__title" tabindex="-1">
        @if (compact() && view() !== 'home' && desk.ai()) {
          <!-- A sheet carries the result's head (the phone's wireframe): the sparkle goes back to the actions. -->
          <button type="button" class="cp__home" aria-label="Terug naar Claude" title="Terug naar Claude" (click)="desk.home()">
            <svg class="cp__spark" [class.is-busy]="!!run()" viewBox="0 0 24 24" aria-hidden="true"><use href="#mi-sparkle" /></svg></button>
          <span>{{ heading() }}</span>
        } @else if (compact() && view() === 'card') {
          <span>{{ heading() }}</span>
        } @else {
          <svg class="cp__spark" [class.is-busy]="!!run()" viewBox="0 0 24 24" aria-hidden="true"><use href="#mi-sparkle" /></svg>
          <span>Claude</span>
        }
      </h2>
      @if (compact()) { <ng-container [ngTemplateOutlet]="toggle" /> }
      @if (!compact() || view() === 'home') {
        <button type="button" class="cp__icon" [attr.aria-expanded]="desk.infoOpen()" aria-controls="cp-info" aria-label="Wat ziet Claude?" title="Wat ziet Claude?"
                (click)="desk.infoOpen.set(!desk.infoOpen())"><app-mail-icon name="info" [size]="18" /></button>
      }
      <button type="button" class="cp__icon" aria-label="Sluiten" title="Sluiten (Esc)" (click)="desk.close()"><app-mail-icon name="close" [size]="18" /></button>
    </header>
    @if (desk.infoOpen()) {
      <p id="cp-info" class="cp__info">{{ aboutRelation() ? 'De relatie: kaart, cijfers, taken, recente onderwerpen en interne notities.' : 'Dit onderwerp en wat hieronder aan staat.' }} Geen bijlagen. Er wordt niets vanzelf verstuurd of geboekt.</p>
    }
    @if (!compact() && context() && view() !== 'card') { <p class="cp__context" [title]="context()">{{ context() }}</p> }

    <ng-template #toggle>
      @if (view() === 'result' && shown()?.dutch && !run()) {
        <span class="cp__seg" role="group" aria-label="Taal">
          <button type="button" [attr.aria-pressed]="!desk.dutch()" (click)="desk.setDutch(false)">{{ languageWord(shown()!.language) }}</button>
          <button type="button" [attr.aria-pressed]="desk.dutch()" aria-label="Nederlands" (click)="desk.setDutch(true)">{{ compact() ? 'Ned.' : 'Nederlands' }}</button>
        </span>
      } @else if (view() === 'summary' && relation()) {
        <span class="cp__seg" role="group" aria-label="Samenvatting van">
          <button type="button" [attr.aria-pressed]="desk.scope() === 'topic'" [disabled]="!!run()" (click)="desk.setScope('topic')">Onderwerp</button>
          <button type="button" [attr.aria-pressed]="desk.scope() === 'relation'" [disabled]="!!run()" (click)="desk.setScope('relation')">Relatie</button>
        </span>
      }
    </ng-template>

    <div class="cp__body" #body>
      @switch (view()) {
        @case ('home') {
          <div class="cp__rows" role="group" aria-label="Wat moet Claude doen?">
            @for (action of desk.actions(); track action) {
              <button type="button" class="cp__row" [attr.data-action]="action" (click)="desk.act(action)">
                @if (rows[action].icon === 'lines') {
                  <svg class="mi" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14M5 12h14M5 17.5h9" /></svg>
                } @else { <app-mail-icon [name]="$any(rows[action].icon)" [size]="20" /> }
                <span>{{ rows[action].label }}</span>
              </button>
            }
          </div>
          @if (asks()) {
            <form class="cp__ask" (submit)="$event.preventDefault(); desk.act('REPLY')">
              <textarea class="cp__field" rows="1" maxlength="400" placeholder="Wat moet erin?" aria-label="Wat moet erin?" enterkeyhint="send"
                        [value]="desk.notes()" (input)="desk.notes.set($any($event.target).value)" (keydown.enter)="enter($any($event))"></textarea>
              <button type="submit" class="cp__ask-go" aria-label="Antwoord met deze punten" title="Antwoord (Enter)"><app-mail-icon name="forward" [size]="18" /></button>
            </form>
          }
          @if (writes()) { <ng-container [ngTemplateOutlet]="choices" /> }
        }
        @case ('result') {
          @if (!compact()) {
            <div class="cp__section">
              <h3 class="cp__label" tabindex="-1">{{ heading() }}</h3>
              <ng-container [ngTemplateOutlet]="toggle" />
            </div>
          }
          @if (run(); as busy) {
            <ng-container [ngTemplateOutlet]="pending" [ngTemplateOutletContext]="{ $implicit: busy }" />
          } @else if (shown(); as version) {
            @if (versions() > 1) {
              <button type="button" class="cp__prev" (click)="desk.swap()">{{ latest() ? 'Vorige tekst' : 'Nieuwste tekst' }}</button>
            }
            <div class="cp__text" tabindex="0" aria-label="Tekst van Claude">@for (part of parts(); track $index) {@if (part.gap) {<mark class="cp__gap">{{ part.text }}</mark>} @else {{{ part.text }}}}</div>
            @if (version.truncated) { <p class="cp__note">Alleen het nieuwste deel is meegelezen.</p> }
            @if (version.gaps.length && !desk.dutch()) { <p class="cp__note cp__note--gap">Nog in te vullen: {{ version.gaps.join(' ') }}</p> }
            @if (desk.changed()) { <p class="cp__note cp__note--warn">Je tekst is gewijzigd.</p> }
            @if (desk.elsewhere()) { <p class="cp__note cp__note--warn">Dit antwoord hoort bij een ander onderwerp.</p> }
            @else if (desk.newer()) { <p class="cp__note cp__note--warn">Er is nieuwere mail.</p> }
            @if (desk.wishOpen()) {
              <form class="cp__ask cp__ask--wish" (submit)="$event.preventDefault(); wish()">
                <input #wishField class="cp__field" type="text" maxlength="300" placeholder="Wat moet anders?" aria-label="Wat moet anders?" enterkeyhint="send"
                       [value]="wishText()" (input)="wishText.set($any($event.target).value)" />
                <button type="submit" class="cp__ask-go" aria-label="Aanpassen" title="Aanpassen (Enter)" [disabled]="!wishText().trim()"><app-mail-icon name="forward" [size]="18" /></button>
              </form>
            } @else {
              <div class="cp__tweaks" role="group" aria-label="Aanpassen">
                @for (tweak of tweaks; track tweak.id) {
                  <button type="button" (click)="tweakPressed(tweak.id)">{{ tweak.label }}</button>
                }
              </div>
            }
            @if (desk.result()?.action === 'REPLY') { <ng-container [ngTemplateOutlet]="choices" /> }
          }
        }
        @case ('card') {
          @if (desk.cardOf(); as card) {
            @if (!compact()) { <div class="cp__section"><h3 class="cp__label" tabindex="-1">{{ heading() }}</h3></div> }
            @switch (card.kind) {
              @case ('bill') { <app-claude-bill [card]="card" /> }
              @case ('dossier') { <app-claude-dossier [card]="card" /> }
              @case ('tica') { <app-mail-tica-review class="cp__tica" [mail]="card.mail" /> }
            }
          }
        }
        @case ('summary') {
          @if (!compact()) {
            <div class="cp__section">
              <h3 class="cp__label" tabindex="-1">Samenvatting</h3>
              <ng-container [ngTemplateOutlet]="toggle" />
            </div>
          }
          @if (run(); as busy) {
            <ng-container [ngTemplateOutlet]="pending" [ngTemplateOutletContext]="{ $implicit: busy }" />
          } @else if (desk.summary(); as summary) {
            <div class="cp__text cp__text--read" tabindex="0" aria-label="Samenvatting">{{ summary.text }}</div>
            @if (summary.truncated) { <p class="cp__note">Alleen het nieuwste deel is meegelezen.</p> }
            @if (desk.newer()) { <p class="cp__note cp__note--warn">Er is nieuwere mail.</p> }
            <p class="cp__stamp"><span>{{ time(summary.at) }}</span>
              <button type="button" class="mu-btn" [class.mu-btn--accent]="desk.newer()" (click)="desk.again()">Opnieuw</button></p>
          }
        }
      }
      @if (desk.fault(); as fault) {
        <p class="cp__fault" role="alert"><app-mail-icon name="alert" [size]="18" /><span>{{ fault.message }}</span>
          @if (fault.retry) { <button type="button" class="mu-btn" (click)="retry()">Opnieuw</button> }</p>
      }
    </div>

    @if (foot(); as kind) {
      <footer class="cp__foot" [attr.data-foot]="kind">
        @switch (kind) {
          @case ('busy') {
            <span class="cp__foot-words">{{ run()?.slow ? 'Duurt wat langer…' : '' }}</span>
            <button type="button" class="mu-btn" (click)="desk.stop()">Stop</button>
          }
          @case ('result') {
            <button type="button" class="mu-btn" [class.mu-btn--accent]="againFirst()" (click)="desk.again()">Opnieuw</button>
            @if (!desk.blocked()) {
              <button type="button" class="mu-btn" [class.mu-btn--accent]="!againFirst()" [attr.aria-keyshortcuts]="againFirst() ? null : 'Meta+Enter'"
                      (click)="desk.use()">Gebruiken</button>
            }
          }
          @case ('summary') {
            <button type="button" class="mu-btn" (click)="copy()">{{ copied() ? 'Gekopieerd' : 'Kopiëren' }}</button>
            @if (canNote()) {
              <button type="button" class="mu-btn" (click)="desk.keepAs('note')">Notitie</button>
              <button type="button" class="mu-btn" (click)="desk.keepAs('task')">Taak</button>
            }
          }
        }
      </footer>
    }
    <p class="mu-sr" aria-live="polite">{{ live() }}</p>

    <ng-template #pending let-busy>
      @if (busy.text) {
        <div class="cp__text cp__text--grow" aria-busy="true">{{ busy.text }}</div>
      } @else {
        <p class="cp__busy" role="status">{{ busy.label }}</p>
        <div class="cp__lines" aria-hidden="true"><i></i><i></i><i></i></div>
      }
    </ng-template>

    <ng-template #choices>
      <div class="cp__choices" [class.is-open]="desk.choicesOpen()">
        <button type="button" class="cp__choice-line" [attr.aria-expanded]="desk.choicesOpen()" aria-controls="cp-choices"
                (click)="desk.choicesOpen.set(!desk.choicesOpen())">
          <span>{{ desk.choiceLine() }}</span><app-mail-icon name="down" [size]="16" /></button>
        @if (desk.choicesOpen()) {
          <div id="cp-choices" class="cp__grid">
            <span class="cp__key" id="cp-lang">Taal</span>
            <span class="cp__chips" role="radiogroup" aria-labelledby="cp-lang">
              @for (code of languageChips(); track code) {
                <button type="button" role="radio" class="cp__chip" [attr.aria-checked]="desk.language() === code"
                        (click)="pick(code)">{{ languageWord(code) }}</button>
              }
              <label class="cp__chip cp__chip--other" [attr.aria-checked]="otherChosen()">{{ otherChosen() ? languageWord(desk.language()) : 'Andere…' }}
                <select aria-label="Andere taal" (change)="pick($any($event.target).value)">
                  <option value="" disabled [selected]="!otherChosen()">Andere taal</option>
                  @for (entry of desk.languages(); track entry.code) {
                    <option [value]="entry.code" [selected]="otherChosen() && desk.language() === entry.code">{{ entry.name }}</option>
                  }
                </select></label>
            </span>
            <span class="cp__key" id="cp-form">Aanspreken</span>
            <span class="cp__seg" role="radiogroup" aria-labelledby="cp-form">
              <button type="button" role="radio" [attr.aria-checked]="desk.choices().formal" [attr.aria-pressed]="desk.choices().formal" (click)="desk.setChoice('formal', true)">u</button>
              <button type="button" role="radio" [attr.aria-checked]="!desk.choices().formal" [attr.aria-pressed]="!desk.choices().formal" (click)="desk.setChoice('formal', false)">je</button>
            </span>
            <span class="cp__key">Gebruikt</span>
            <span class="cp__switches">
              <label class="cp__switch"><span>Eerdere mails</span>
                <input type="checkbox" role="switch" [checked]="desk.choices().history" (change)="desk.setChoice('history', $any($event.target).checked)" /></label>
              @if (desk.erpHas()) {
                <label class="cp__switch"><span>{{ erpWords() }}</span>
                  <input type="checkbox" role="switch" [checked]="desk.choices().erp" (change)="desk.setChoice('erp', $any($event.target).checked)" /></label>
              }
              @if (desk.notesHas()) {
                <label class="cp__switch"><span>Interne notities</span>
                  <input type="checkbox" role="switch" [checked]="desk.choices().notes" (change)="desk.setChoice('notes', $any($event.target).checked)" /></label>
              }
            </span>
          </div>
        }
      </div>
    </ng-template>
  `,
})
export class ClaudePanel {
  readonly place = input.required<ClaudePlace>();
  readonly desk = inject(ClaudeDesk);
  readonly layout = inject(MailLayout);
  private readonly ui = inject(Ui);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  readonly rows = ROWS;
  readonly tweaks = TWEAKS;
  readonly languageWord = languageWord;

  readonly run = this.desk.run;
  readonly shown = this.desk.shown;
  /** A column beside the mail (complementary) or a sheet (dialog). */
  readonly column = computed(() => ['beside', 'list', 'page'].includes(this.place()));
  /** The sheets carry the result's head in their own head (5.6, the phone's wireframe). */
  readonly compact = computed(() => !this.column());
  /** A result view without anything to show yet falls back to the actions. */
  readonly view = computed(() => {
    const view = this.desk.view();
    if (view === 'result' && !this.desk.result() && !this.run() && !this.desk.fault()) return 'home';
    if (view === 'summary' && !this.desk.summary() && !this.run() && !this.desk.fault()) return 'home';
    if (view === 'card' && !this.desk.cardOf()) return 'home';
    return view;
  });
  readonly context = computed(() => this.desk.host()?.context() ?? '');
  readonly relation = computed(() => !!this.desk.host()?.relation() && this.desk.threadId() !== null);
  readonly canNote = computed(() => this.desk.host()?.canNote() === true);
  readonly heading = computed(() => {
    if (this.view() === 'summary') return 'Samenvatting';
    const card = this.view() === 'card' ? this.desk.cardOf() : null;
    if (card) {
      if (card.kind === 'tica') return 'TICA afrekening';
      if (card.kind === 'dossier') return 'Bij dossier bewaren';
      const reference = card.step.bill?.reference ?? card.step.reference;
      return reference ? `Factuur ${reference}` : 'Factuur';
    }
    const action = this.run()?.action ?? this.desk.result()?.action ?? this.desk.asked();
    return action && action in TITLES ? TITLES[action as keyof typeof TITLES] : 'Claude';
  });
  readonly versions = computed(() => this.desk.result()?.versions.length ?? 0);
  readonly latest = computed(() => { const result = this.desk.result(); return !!result && result.shown === result.versions.length - 1; });
  /** Wat moet erin?: an answer can be written and the field is empty. */
  readonly asks = computed(() => this.desk.actions().includes('REPLY') && !this.desk.writer()?.body().trim());
  /** The choice line: only where Claude writes; with his text it is where Vertalen gets a language to go to. */
  readonly writes = computed(() => this.desk.actions().some((action) => action === 'REPLY' || action === 'IMPROVE' || action === 'TRANSLATE'));
  /** Opnieuw is the filled button: his text changed, the choices changed, or newer mail came in. */
  readonly againFirst = computed(() => this.desk.changed() || this.desk.rechoose() || this.desk.newer() || this.desk.elsewhere());
  /** (i) with the relation's summary: what the briefing reads. */
  readonly aboutRelation = computed(() => this.view() === 'summary' && this.desk.scope() === 'relation');
  readonly foot = computed<'busy' | 'result' | 'summary' | null>(() => {
    if (this.run()) return 'busy';
    if (this.view() === 'result' && this.shown()) return 'result';
    if (this.view() === 'summary' && this.desk.summary()) return 'summary';
    return null;
  });
  /** The text, with Claude's own gaps marked. */
  readonly parts = computed(() => {
    const version = this.shown();
    if (!version) return [];
    const text = this.desk.dutch() && version.dutch ? version.dutch : version.text;
    const gaps = this.desk.dutch() ? [] : version.gaps;
    if (!gaps.length) return [{ text, gap: false }];
    const pattern = new RegExp(gaps.map((gap) => gap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    const parts: { text: string; gap: boolean }[] = [];
    let at = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index > at) parts.push({ text: text.slice(at, match.index), gap: false });
      parts.push({ text: match[0], gap: true });
      at = match.index + match[0].length;
    }
    if (at < text.length) parts.push({ text: text.slice(at), gap: false });
    return parts;
  });
  /** Their language, Dutch, and the one chosen when it is another. */
  readonly languageChips = computed(() => {
    const theirs = (this.desk.options()?.mailLanguage ?? this.desk.writer()?.chatLanguage() ?? null)?.toLowerCase() ?? null;
    return [...new Set([theirs, 'nl'].filter((code): code is string => !!code))];
  });
  readonly otherChosen = computed(() => !this.languageChips().includes(this.desk.language()));
  readonly erpWords = computed(() => { const shared = this.desk.erpShared(); return shared?.length ? 'ERP: ' + shared.join(', ') : 'ERP-gegevens'; });
  readonly wishText = signal('');
  readonly copied = signal(false);
  /** Busy and result in one polite region; streamed text once, at the end. */
  readonly live = computed(() => {
    const run = this.run();
    if (run) return run.label;
    if (this.desk.fault()) return '';
    if (this.view() === 'result' && this.shown()) return this.heading() + ' klaar.';
    if (this.view() === 'summary' && this.desk.summary()) return 'Samenvatting klaar.';
    return '';
  });

  drag: { id: number; y: number } | null = null;

  constructor() {
    /* The focus on opening: "Wat moet erin?" with a pointer and an empty field, Verbeteren with text; on touch the
       panel's title (no keyboard comes up by itself). A result: its heading. */
    let lastView: string | null = null;
    let lastRun = false;
    effect(() => {
      const view = this.view();
      const running = !!this.run();
      const hasResult = !!this.shown() || !!this.desk.summary();
      untracked(() => {
        const first = lastView === null;
        const arrived = (lastRun && !running && hasResult) || (view !== lastView && view !== 'home' && !running && hasResult);
        lastView = view;
        lastRun = running;
        if (first) this.focusFirst();
        else if (arrived) this.focusResult();
        else if (view === 'home' && !running) this.focusFirst();
      });
    });
    /* The sheet's height follows the keyboard's frame (the shell's box): nothing to do here; a turn only moves the seat. */
    inject(DestroyRef).onDestroy(() => { this.drag = null; });
  }

  private focusFirst(): void {
    afterNextRender(() => {
      const pointer = this.layout.pointer();
      const target = this.view() === 'card' ? this.host.querySelector<HTMLElement>(this.compact() ? '.cp__title' : '.cp__label')
        : pointer && this.asks() ? this.host.querySelector<HTMLElement>('.cp__field')
        : pointer && this.desk.actions().includes('IMPROVE') ? this.host.querySelector<HTMLElement>('.cp__row[data-action="IMPROVE"]')
          : this.host.querySelector<HTMLElement>('.cp__title');
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  private focusResult(): void {
    afterNextRender(() => {
      const heading = this.host.querySelector<HTMLElement>(this.compact() ? '.cp__title' : '.cp__label') ?? this.host.querySelector<HTMLElement>('.cp__title');
      heading?.focus({ preventScroll: true });
      const body = this.host.querySelector<HTMLElement>('.cp__body');
      if (body) body.scrollTop = 0;
    }, { injector: this.injector });
  }

  /** A field he tapped stays in sight once the keyboard is up (the sheet shrinks with the visible height). */
  focused(event: FocusEvent): void {
    const field = event.target as HTMLElement | null;
    if (this.layout.pointer() || !field?.classList.contains('cp__field')) return;
    for (const delay of [120, 420]) setTimeout(() => { if (field.isConnected && this.host.contains(document.activeElement)) field.scrollIntoView({ block: 'nearest' }); }, delay);
  }

  /** Enter in "Wat moet erin?" writes; Shift+Enter is a new line. */
  enter(event: KeyboardEvent): void {
    if (event.shiftKey || event.isComposing) return;
    event.preventDefault();
    this.desk.act('REPLY');
  }

  tweakPressed(id: ClaudeTweak): void {
    if (id !== 'WISH') { this.desk.tweak(id); return; }
    this.wishText.set('');
    this.desk.wishOpen.set(true);
    afterNextRender(() => this.host.querySelector<HTMLElement>('.cp__ask--wish .cp__field')?.focus(), { injector: this.injector });
  }

  wish(): void {
    const text = this.wishText().trim();
    if (text) this.desk.tweak('WISH', text);
  }

  pick(code: string): void {
    if (!/^[a-z]{2}$/.test(code)) return;
    const theirs = this.languageChips()[0];
    this.desk.setChoice('language', code === theirs && code !== 'nl' ? null : code);
  }

  retry(): void {
    this.desk.retry();
  }

  async copy(): Promise<void> {
    if (await this.desk.copy()) {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1600);
    } else {
      this.ui.toast('Kopiëren lukte niet.', 'err');
    }
  }

  /** "19:24" today, "12 dec. 19:24" on another day. */
  time(at: number): string {
    const when = new Date(at);
    const clock = when.toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', hour12: false });
    return when.toDateString() === new Date().toDateString() ? clock : `${when.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' })} ${clock}`;
  }

  /** Cmd/Ctrl+Enter: the filled button; Esc: a running question, the choices, then the panel; Cmd/Ctrl+J closes. */
  key(event: KeyboardEvent): void {
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      this.desk.escape();
    } else if (mod && event.key === 'Enter' && !event.isComposing) {
      /* A held key never presses twice: the repeat would reach the writing field as Versturen. */
      if (event.repeat) { event.preventDefault(); return; }
      const kind = this.foot();
      if (kind !== 'result') return;
      event.preventDefault();
      if (this.againFirst()) this.desk.again();
      else this.desk.use();
    } else if (mod && event.key.toLowerCase() === 'j') {
      event.preventDefault();
      this.desk.close();
    }
  }

  /* ---- the phone's sheet: drag the grip up for the whole height, down for 54 % or to close */

  dragStart(event: PointerEvent): void {
    this.drag = { id: event.pointerId, y: event.clientY };
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
  }

  dragMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.host.style.setProperty('--cp-drag', `${Math.max(-80, event.clientY - drag.y)}px`);
  }

  dragEnd(event: PointerEvent): void {
    const drag = this.drag;
    this.drag = null;
    this.host.style.removeProperty('--cp-drag');
    if (!drag || drag.id !== event.pointerId) return;
    const dy = event.clientY - drag.y;
    if (dy < -DRAG_PX) this.desk.tall.set(true);
    else if (dy > DRAG_PX) {
      if (this.desk.tall()) this.desk.tall.set(false);
      else this.desk.close();
    } else if (Math.abs(dy) < 6) {
      this.desk.tall.update((tall) => !tall);
    }
  }
}
