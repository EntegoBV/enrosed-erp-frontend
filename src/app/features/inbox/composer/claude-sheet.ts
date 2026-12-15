import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, ViewEncapsulation, afterNextRender, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { MailLayout } from '../mail-layout';
import type { Signal } from '@angular/core';
import { ChatApi, type ChatDetail, type ChatKey, type ChatSubject } from '../../../core/api/chat-api';
import { CrmApi, type CrmAiDraft } from '../../../core/api/crm-api';
import { Auth } from '../../../core/api/auth';
import { ErpAiStatus } from '../../../core/api/erp-ai-status';
import { AskErpField } from '../../../shared/ask-erp';
import { messageOf } from '../../../core/api/errors';
import { AiApi, type AiDraftRequest, type AiLanguage, type AiOptions, type AiTask } from '../data/ai-api';
import { MailIcon } from '../ui/mail-icon';

type Action = AiTask | 'SUMMARY';

export interface ClaudePreview extends CrmAiDraft {
  original: string;
  threadId: number;
  key: ChatKey;
  owner: string | null;
  context: string;
  action: Action;
}

/** What the sheet reads on the writing bar (ChatComposer is this; a type, so the two files make no cycle). */
export interface ClaudeSheetHost {
  readonly body: Signal<string>;
  /** There is an incoming mail to answer: "Antwoord schrijven" is offered. */
  readonly canAnswer: Signal<boolean>;
  /** The server knows the new choices (capability `ai-options`); without, the sheet asks only what round 9 can do. */
  readonly claudeFull: Signal<boolean>;
  /** The languages the client can tell by itself (the chat row's, the newest incoming mail read by guessLanguage). */
  readonly claudeLanguages: Signal<{ mail: string | null; customer: string | null }>;
  /** The server's choices for this conversation, asked before the sheet opens (null: not known). */
  readonly claudeOptions: Signal<AiOptions | null>;
  /** Who is signed in: the choices are remembered per user on this device. */
  readonly claudeUser: Signal<string | null>;
  readonly detail: Signal<ChatDetail>;
  readonly targetSubject: Signal<ChatSubject | null>;
  readonly ai: Signal<boolean>;
  claudeInsert(preview: ClaudePreview): void;
}

/** The three "Mag gebruiken" switches. */
interface Switches {
  useHistory: boolean;
  useErp: boolean;
  useNotes: boolean;
}

/**
 * Fix round (cost, privacy): an answer and a task on the writer's own text keep their switches apart. An answer may use
 * everything by default; a rework reads the mail it answers, and the ERP facts and notes only when asked for.
 */
const SWITCHES: Readonly<Record<Group, Switches>> = {
  reply: { useHistory: true, useErp: true, useNotes: true },
  /* ux2 (2026-12-10, the coordinator's decision): Verbeteren, Korter, Formeler, Vriendelijker look into the ERP by
     default; Vertalen does not (it needs no ERP facts, and it costs less). Each stays a switch in the sheet. */
  text: { useHistory: true, useErp: true, useNotes: false },
  translate: { useHistory: true, useErp: false, useNotes: false },
};
/** The switch sets: an answer, a rework of the writer's text, a translation of it. */
type Group = 'reply' | 'text' | 'translate';

/** What is remembered per user on this device: Taal, the switches (per group) and Aanspreken (never Wat). */
interface Remembered {
  language?: AiLanguage;
  code?: string | null;
  formal?: boolean;
  /* round 9 UX: one set of switches (read as the answer's) */
  useHistory?: boolean;
  useErp?: boolean;
  useNotes?: boolean;
  reply?: Partial<Switches>;
  /* the fix round's rework set (its ERP switch defaulted off; only its other switches are read since ux2) */
  text?: Partial<Switches>;
  /* ux2: the rework set and the translation set */
  text2?: Partial<Switches>;
  translate?: Partial<Switches>;
}

/** The languages "Andere…" lists when the server gives none (the server's list, plan 7.1), names in Dutch. */
export const AI_LANGUAGES: readonly { code: string; name: string }[] = [
  { code: 'nl', name: 'Nederlands' }, { code: 'en', name: 'Engels' }, { code: 'fr', name: 'Frans' }, { code: 'de', name: 'Duits' },
  { code: 'es', name: 'Spaans' }, { code: 'it', name: 'Italiaans' }, { code: 'pt', name: 'Portugees' }, { code: 'pl', name: 'Pools' },
  { code: 'tr', name: 'Turks' }, { code: 'el', name: 'Grieks' },
];

/** "Duits" for de; the code in capitals for one the list does not name; null without one. */
export function languageName(code: string | null | undefined, list: readonly { code: string; name: string }[] = AI_LANGUAGES): string | null {
  if (!code) return null;
  const lower = code.toLowerCase();
  return list.find((entry) => entry.code === lower)?.name ?? AI_LANGUAGES.find((entry) => entry.code === lower)?.name ?? code.toUpperCase();
}

const STORE_PREFIX = 'enrosed.mail.claude.v1.';

const TASKS: readonly { id: Action; label: string }[] = [
  { id: 'REPLY', label: 'Stel antwoord voor' }, { id: 'SUMMARY', label: 'Vat gesprek samen' },
  { id: 'IMPROVE', label: 'Herschrijf' }, { id: 'SHORTER', label: 'Korter' }, { id: 'FORMAL', label: 'Formeler' },
  { id: 'FRIENDLY', label: 'Vriendelijker' }, { id: 'TRANSLATE', label: 'Vertaal' },
];

/**
 * Claude, from the writing bar (UX round, point 3; plan section 3): a popover at its button on a desk, a half sheet on
 * touch (MailOverlay). Wat (one choice), Taal (the mail's, the customer's when it differs, another), Mag gebruiken (three
 * switches, greyed when the server says a block holds nothing), Aanspreken (u / je), an optional line of notes, and
 * a local preview. Only an explicit insertion can change the draft.
 */
@Component({
  selector: 'app-claude-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, AskErpField],
  styleUrl: './claude-sheet.scss',
  template: `
    @if (loading()) {
      <div class="mcs__pending" role="status" tabindex="-1">Claude maakt een {{ chosenTask() === 'SUMMARY' ? 'samenvatting' : 'voorstel' }}…</div>
      <div class="mcs__foot">
        <button type="button" class="mu-btn" (click)="reset()">Stoppen</button>
      </div>
    } @else if (preview(); as result) {
      <section class="mcs__preview" aria-label="Voorbeeld">
        <h3 tabindex="-1">{{ result.action === 'SUMMARY' ? 'Samenvatting' : 'Voorstel' }}</h3>
        <p class="mcs__rule">{{ result.context }}</p>
        @if (result.truncated) {
          <strong>Alleen een deel van de invoer is verwerkt.</strong>
        }
        <p class="mcs__text">{{ result.text }}</p>
        @if (result.dutch) {
          <details><summary>In het Nederlands</summary><p class="mcs__text">{{ result.dutch }}</p></details>
        }
      </section>
      @if (stale()) { <p class="mcs__rule" role="alert">Het gesprek of concept is gewijzigd. Maak een nieuw voorstel.</p> }
      <div class="mcs__foot mcs__foot--preview">
        <button class="mu-btn" type="button" (click)="reset()">Terug</button>
        <button class="mu-btn mu-btn--accent" type="button" [disabled]="stale() || (result.truncated && result.action !== 'REPLY' && result.action !== 'SUMMARY')" (click)="bar().claudeInsert(result)">
          {{ result.action !== 'REPLY' && result.action !== 'SUMMARY' ? 'Mijn tekst vervangen' : result.original ? 'Voeg onderaan toe' : 'Invoegen' }}
        </button>
      </div>
    } @else {
      <div class="mcs__group" role="group" aria-label="AI-acties">
        <span class="mcs__label">AI-acties</span>
        <div class="mcs__chips">
          @for (task of tasks(); track task.id) {
            <button class="mu-chip" type="button" [attr.aria-pressed]="task.id === chosenTask()"
                    (click)="task$.set(task.id); error.set(null)">{{ task.label }}</button>
          }
        </div>
      </div>
      @if (staff() && status.available() === true) {
        <details class="mcs__erp">
          <summary>Vraag ERP · Cijfers in Analyses</summary>
          <p class="mcs__rule">Je vraag opent Analyses. Het gesprek en je concept blijven in Mail.</p>
          <app-ask-erp variant="phone" />
        </details>
      }
      <p class="mcs__rule">Gesprek · {{ bar().targetSubject()?.subject || '(geen onderwerp)' }}</p>
      @if (chosenTask() === 'SUMMARY') {
        <p class="mcs__notice">Bij ‘Samenvatten’ verwerkt Claude de e-mails in dit gesprek. Controleer het resultaat voordat je het deelt.</p>
      } @else {
        @if (languageShown()) {
          <div class="mcs__group" role="radiogroup" aria-label="Taal">
            <span class="mcs__label" aria-hidden="true">Taal</span>
            <div class="mcs__chips">
              @for (option of languageOptions(); track option.id) {
                @if (option.id === 'OTHER') {
                  <!-- Andere…: the device's own list (a picker on touch), so the sheet keeps its size. -->
                  <label class="mu-chip mcs__other" [attr.aria-pressed]="chosenLanguage() === 'OTHER'">{{ option.label }}
                    <select aria-label="Andere taal" (change)="pickOther($any($event.target).value)">
                      <option value="" [selected]="!code() || chosenLanguage() !== 'OTHER'" disabled>Andere taal</option>
                      @for (entry of otherList(); track entry.code) { <option [value]="entry.code" [selected]="chosenLanguage() === 'OTHER' && entry.code === code()">{{ entry.name }}</option> }
                    </select></label>
                } @else {
                  <button class="mu-chip" type="button" role="radio" [attr.aria-pressed]="option.id === chosenLanguage()" [attr.aria-checked]="option.id === chosenLanguage()"
                          (click)="pickLanguage(option.id)">{{ option.label }}</button>
                }
              }
            </div>
          </div>
        }
        @if (full()) {
          <!-- (shown for every task: the popover keeps the size it was placed with) -->
          <div class="mcs__group">
            <span class="mcs__label">Mag gebruiken</span>
            <!-- Nothing to use (no ERP facts, no notes): a quiet "geen" in the switch's place, not a greyed switch that reads as "not allowed". -->
            <div class="mcs__switches">
              <label class="mcs__sw"><span>{{ group() === 'reply' ? 'Eerdere mails' : 'Hun laatste mail' }}</span>
                <input type="checkbox" role="switch" [checked]="sw().useHistory" (change)="setSwitch('useHistory', $any($event.target).checked)" /></label>
              @if (erpHidden()) {
                <!-- A chat linked to no relation: nothing in the ERP to share, no row (ux2). -->
              } @else if (erpHas()) {
                <label class="mcs__sw"><span>ERP-gegevens@if (erpShared()?.length) {<small class="mcs__shared">{{ erpShared()!.join(' · ') }}</small>}</span>
                  <input type="checkbox" role="switch" [checked]="sw().useErp" (change)="setSwitch('useErp', $any($event.target).checked)" /></label>
              } @else {
                <div class="mcs__sw is-off"><span>ERP-gegevens</span><i>geen</i></div>
              }
              @if (notesHas()) {
                <label class="mcs__sw"><span>Interne notities</span>
                  <input type="checkbox" role="switch" [checked]="sw().useNotes" (change)="setSwitch('useNotes', $any($event.target).checked)" /></label>
              } @else {
                <div class="mcs__sw is-off"><span>Interne notities</span><i>geen</i></div>
              }
            </div>
          </div>
          <div class="mcs__group mcs__group--row" role="radiogroup" aria-label="Aanspreken">
            <span class="mcs__label" aria-hidden="true">Aanspreken</span>
            <div class="mcs__seg">
              <button type="button" role="radio" [attr.aria-pressed]="formal()" [attr.aria-checked]="formal()" (click)="formal.set(true)">u</button>
              <button type="button" role="radio" [attr.aria-pressed]="!formal()" [attr.aria-checked]="!formal()" (click)="formal.set(false)">je</button>
            </div>
          </div>
        }
        @if (!hasText()) {
          @if (roomy) {
            <!-- The open Duo (ux2): the card in the middle has room for a few lines; Enter writes, Shift+Enter is a new line. -->
            <textarea class="mcs__hint mcs__hint--big" rows="4" maxlength="400" autocomplete="off" placeholder="Wat moet erin?" aria-label="Wat moet erin?"
                      [value]="hint()" (input)="hint.set($any($event.target).value)" (keydown.enter)="enterHint($any($event))"></textarea>
          } @else {
            <input class="mcs__hint" type="text" maxlength="400" autocomplete="off" placeholder="Wat moet erin?" aria-label="Wat moet erin?"
                   [value]="hint()" (input)="hint.set($any($event.target).value)" (keydown.enter)="write()" />
          }
        }
      }
      @if (error()) { <p role="alert" tabindex="-1" class="mcs__error">{{ error() }}</p> }
      <div class="mcs__foot">
        <p class="mcs__rule">Controleer de tekst vóór je hem invoegt.</p>
        <button class="mu-btn mu-btn--accent mcs__go" type="button" [disabled]="!ready()" (click)="write()">
          <app-mail-icon name="sparkle" [size]="18" />{{ chosenTask() === 'SUMMARY' ? 'Samenvatten' : 'Voorbeeld' }}</button>
      </div>
    }
  `,
  host: { class: 'mcs' },
})
export class ClaudeSheet {

  readonly bar = input.required<ClaudeSheetHost>();

  /** The server's choices for this conversation (capability `ai-options`), asked by the bar before it opened this. */
  readonly options = computed<AiOptions | null>(() => (this.full() ? this.bar().claudeOptions() : null));
  private readonly auth = inject(Auth);
  readonly staff = computed(() => this.auth.user()?.roles.includes('admin') === true);
  readonly status = inject(ErpAiStatus);
  private readonly crm = inject(CrmApi);
  private readonly api = inject(AiApi);
  private readonly chats = inject(ChatApi);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroy = inject(DestroyRef);
  private generation = 0;
  readonly loading = signal(false);
  readonly preview = signal<ClaudePreview | null>(null);
  readonly error = signal<string | null>(null);
  readonly stale = computed(() => {
    const result = this.preview();
    const bar = this.bar();
    return !result || !bar.ai() || bar.targetSubject()?.threadId !== result.threadId
      || bar.body() !== result.original || bar.claudeUser() !== result.owner || bar.detail().chat.key !== result.key;
  });
  readonly task$ = signal<Action | null>(null);
  readonly language = signal<AiLanguage>('MAIL');
  readonly code = signal<string | null>(null);
  readonly formal = signal(true);
  /** The switches of an answer and of a task on the text (fix round: kept apart). */
  readonly switches = signal<Record<Group, Switches>>({ ...SWITCHES });
  readonly group = computed<Group>(() => { const task = this.chosenTask(); return task === 'REPLY' ? 'reply' : task === 'TRANSLATE' ? 'translate' : 'text'; });
  readonly sw = computed(() => this.switches()[this.group()]);
  readonly hint = signal('');

  readonly full = computed(() => this.bar().claudeFull());
  /** The open Duo on touch: the sheet is a full-height card in the middle (chat-composer's openClaude, claude-sheet.scss). */
  readonly roomy = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-duo-open') && !inject(MailLayout).pointer();
  readonly hasText = computed(() => !!this.bar().body().trim());
  /** Wat: an empty field writes an answer; with text, the text can be reworked (round 9's server: an answer, or Vertalen). */
  readonly tasks = computed(() => {
    const answer = this.bar().canAnswer();
    if (!this.hasText()) return TASKS.filter((task) => (task.id === 'REPLY' && answer) || task.id === 'SUMMARY');
    /* Round 9's server: an answer, or the field's own translation into a language other than Dutch that is known. */
    const foreign = [this.mailCode(), this.customerCode()].some((code) => !!code && code !== 'nl');
    const offered = this.full() ? TASKS : TASKS.filter((task) => (task.id === 'TRANSLATE' && foreign) || task.id === 'REPLY' || task.id === 'SUMMARY');
    return offered.filter((task) => task.id !== 'REPLY' || answer);
  });
  readonly chosenTask = computed<Action>(() => {
    const tasks = this.tasks();
    const chosen = this.task$();
    if (chosen && tasks.some((task) => task.id === chosen)) return chosen;
    return tasks.some((task) => task.id === 'IMPROVE') ? 'IMPROVE' : tasks[0]?.id ?? 'REPLY';
  });

  /** The mail's and the customer's language: the server's, else what the client tells by itself. */
  private readonly mailCode = computed(() => (this.options()?.mailLanguage ?? this.bar().claudeLanguages().mail)?.toLowerCase() || null);
  private readonly customerCode = computed(() => {
    const options = this.options();
    return ((options ? options.customerLanguage : null) ?? this.bar().claudeLanguages().customer)?.toLowerCase() || null;
  });
  private readonly list = computed(() => this.options()?.languages?.length ? this.options()!.languages : AI_LANGUAGES);
  /** Vertalen goes into a language other than Dutch: Andere's list leaves Dutch out then. */
  readonly otherList = computed(() => (this.chosenTask() === 'TRANSLATE' ? this.list().filter((entry) => entry.code !== 'nl') : this.list()));
  /** Round 9's server writes an answer only in the mail's language: then the Taal row is left out for an answer. */
  readonly languageShown = computed(() => this.full() || this.chosenTask() === 'TRANSLATE');
  readonly languageOptions = computed(() => {
    const mail = this.mailCode();
    const customer = this.customerCode();
    const name = (code: string | null): string | null => languageName(code, this.list());
    /* Emre's three: the customer's language, the mail's, another. When the two are one language, one chip names both. */
    const same = !!customer && customer === mail;
    const options: { id: AiLanguage; label: string }[] = [{ id: 'MAIL',
      label: same ? `Taal van klant en mail · ${name(mail)}` : mail ? `Taal van de mail · ${name(mail)}` : 'Taal van de mail' }];
    if (customer && !same) options.push({ id: 'CUSTOMER', label: `Taal van de klant · ${name(customer)}` });
    /* Vertalen goes into a language other than Dutch only (and a known one): Dutch into Dutch says nothing. */
    const translate = this.chosenTask() === 'TRANSLATE';
    const kept = translate ? options.filter((option) => { const code = option.id === 'MAIL' ? mail : customer; return !!code && code !== 'nl'; }) : options;
    if (this.full()) {
      const other = this.language() === 'OTHER' ? name(this.code()) : null;
      kept.push({ id: 'OTHER', label: other ? `Andere · ${other}` : 'Andere…' });
    }
    return kept;
  });
  readonly chosenLanguage = computed<AiLanguage>(() => {
    const chosen = this.language();
    const options = this.languageOptions();
    return options.some((option) => option.id === chosen) ? chosen : options[0]?.id ?? 'MAIL';
  });
  /** What the ERP switch shares (ux2, the server's erpShared); null on an older server. */
  readonly erpShared = computed(() => this.options()?.erpShared ?? null);
  /** The ERP switch counts: something to share (erpShared), or the older server's hasErpFacts. */
  readonly erpHas = computed(() => { const shared = this.erpShared(); return shared ? shared.length > 0 : this.options()?.hasErpFacts !== false; });
  /** A chat linked to no relation (erpShared []): no ERP row at all. */
  readonly erpHidden = computed(() => this.erpShared()?.length === 0);
  readonly notesHas = computed(() => this.options()?.hasNotes !== false);
  /** Schrijven: a picked language must be named; a translation needs a language the client knows, and not Dutch. */
  readonly ready = computed(() => {
    if (!this.bar().ai() || !this.bar().targetSubject() || this.loading()) return false;
    if (this.chosenTask() === 'SUMMARY') return true;
    if (this.chosenLanguage() === 'OTHER' && !this.code()) return false;
    if (this.chosenTask() === 'TRANSLATE') return !!this.languageCode() && this.languageCode() !== 'nl';
    return true;
  });
  private readonly languageCode = computed(() => {
    const language = this.chosenLanguage();
    return language === 'OTHER' ? this.code() : language === 'CUSTOMER' ? this.customerCode() : this.mailCode();
  });

  private owner: string | null = null;

  constructor() {
    /* With a pointer and an empty field the notes line takes the cursor (Enter writes); on touch no keyboard comes up by itself. */
    const layout = inject(MailLayout);
    if (this.staff()) void this.status.check();
    afterNextRender(() => {
      if (layout.pointer()) this.host.nativeElement.querySelector<HTMLElement>('.mcs__hint')?.focus({ preventScroll: true });
    });
    effect(() => {
      const user = this.bar().claudeUser();
      untracked(() => this.read(user));
    });
  }

  /** Enter in the big notes field writes; Shift+Enter is a new line. */
  enterHint(event: KeyboardEvent): void {
    if (event.shiftKey) return;
    event.preventDefault();
    this.write();
  }

  pickLanguage(id: AiLanguage): void {
    this.language.set(id);
  }

  setSwitch(name: keyof Switches, on: boolean): void {
    const group = this.group();
    this.switches.update((all) => ({ ...all, [group]: { ...all[group], [name]: on } }));
  }

  /** A language from Andere's list. */
  pickOther(code: string): void {
    if (!/^[a-z]{2}$/.test(code)) return;
    this.code.set(code);
    this.language.set('OTHER');
  }

  reset(): void {
    this.generation++;
    this.loading.set(false);
    this.preview.set(null);
    this.error.set(null);
    this.focus('.mcs__chips button[aria-pressed="true"]');
  }

  /** The focus on `selector`, the sheet scrolled to its top; `end`: to its foot (the error stands just above it, F3). */
  private focus(selector: string, end = false): void {
    afterNextRender(() => {
      const element = this.host.nativeElement;
      const body = element.closest('.mx-sheet__body');
      if (body) body.scrollTop = end ? body.scrollHeight : 0;
      element.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  /** No generated text reaches the composer until the author accepts the preview. */
  async write(): Promise<void> {
    const bar = this.bar();
    const subject = bar.targetSubject();
    if (!subject || !this.ready() || this.preview()) return;
    const generation = ++this.generation;
    const action = this.chosenTask();
    const original = bar.body();
    const text = original.trim();
    const key = bar.detail().chat.key;
    const threadId = subject.threadId;
    const owner = bar.claudeUser();
    const context = ['Gekozen context · ' + (subject.subject || '(geen onderwerp)')];
    this.error.set(null);
    this.loading.set(true);
    this.focus('.mcs__pending');
    try {
      let result: CrmAiDraft;
      if (action === 'SUMMARY') {
        result = { ...await this.crm.aiSummary(threadId), language: null, dutch: null };
      } else {
        const language = this.chosenLanguage();
        const code = this.languageCode();
        const sw = this.sw();
        const all = this.switches();
        const kept = action === 'TRANSLATE' ? this.stored() : { language, code: language === 'OTHER' ? this.code() : null };
        this.remember({ language: kept.language, code: kept.code, formal: this.formal(), reply: all.reply, text2: all.text, translate: all.translate });
        if (text) context.push('Eigen concept');
        if (action === 'TRANSLATE' && !this.full() && code) {
          result = { ...await this.chats.translateText({ text: original, to: code, key }, () => {}), dutch: null };
        } else {
          const request: AiDraftRequest = action === 'REPLY' ? { hint: text || this.hint().trim() } : { text };
          if (this.full()) {
            request.task = action;
            request.language = language;
            if (code) request.languageCode = code;
            request.formal = this.formal();
            request.useHistory = sw.useHistory;
            request.useErp = sw.useErp && this.erpHas();
            request.useNotes = sw.useNotes && this.notesHas();
            if (request.useHistory) context.push(action === 'REPLY' ? 'Eerdere mails' : 'Hun laatste mail');
            if (request.useErp) context.push(...(this.erpShared() ?? ['ERP-gegevens']));
            if (request.useNotes) context.push('Interne notities');
          }
          result = await this.api.draft(threadId, request);
        }
      }
      if (generation !== this.generation || this.destroy.destroyed) return;
      if (!bar.ai() || bar.claudeUser() !== owner || bar.detail().chat.key !== key || bar.targetSubject()?.threadId !== threadId) {
        this.error.set('Je toegang of het gesprek is gewijzigd. Open de schrijfhulp opnieuw.');
        return;
      }
      if (!result.text?.trim()) {
        this.error.set('Geen tekst ontvangen. Probeer het opnieuw.');
        return;
      }
      this.preview.set({ ...result, context: context.join(' · '), threadId, key, owner, original, action });
      this.focus('.mcs__preview h3');
    } catch (failure) {
      if (generation === this.generation && !this.destroy.destroyed) {
        this.error.set(messageOf(failure, 'Claude kon geen tekst maken. Probeer het opnieuw.'));
      }
    } finally {
      if (generation === this.generation && !this.destroy.destroyed) {
        this.loading.set(false);
        if (this.error()) this.focus('.mcs__error', true);
      }
    }
  }

  private read(user: string | null): void {
    this.owner = user;
    let kept: Remembered = {};
    try {
      kept = user ? JSON.parse(localStorage.getItem(STORE_PREFIX + user) ?? '{}') as Remembered : {};
    } catch { /* unreadable or blocked: the defaults */ }
    this.language.set(kept.language === 'CUSTOMER' || kept.language === 'OTHER' ? kept.language : 'MAIL');
    this.code.set(typeof kept.code === 'string' && /^[a-z]{2}$/.test(kept.code) ? kept.code : null);
    this.formal.set(kept.formal !== false);
    const of = (saved: Partial<Switches> | undefined, base: Switches): Switches => ({
      useHistory: typeof saved?.useHistory === 'boolean' ? saved.useHistory : base.useHistory,
      useErp: typeof saved?.useErp === 'boolean' ? saved.useErp : base.useErp,
      useNotes: typeof saved?.useNotes === 'boolean' ? saved.useNotes : base.useNotes,
    });
    /* The UX round kept one set: it is the answer's now. */
    const old = { useHistory: kept.useHistory, useErp: kept.useErp, useNotes: kept.useNotes };
    /* ux2: the rework's ERP switch starts on again (text2); the fix round's own text set lends only its other switches. */
    const text = kept.text2 ?? (kept.text ? { useHistory: kept.text.useHistory, useNotes: kept.text.useNotes } : undefined);
    this.switches.set({ reply: of(kept.reply ?? old, SWITCHES.reply), text: of(text, SWITCHES.text), translate: of(kept.translate, SWITCHES.translate) });
  }

  /** The language remembered before this opening. */
  private stored(): Remembered {
    try {
      return this.owner ? JSON.parse(localStorage.getItem(STORE_PREFIX + this.owner) ?? '{}') as Remembered : {};
    } catch {
      return {};
    }
  }

  private remember(kept: Remembered): void {
    if (!this.owner) return;
    try {
      localStorage.setItem(STORE_PREFIX + this.owner, JSON.stringify(kept));
    } catch { /* storage full or blocked: the choice holds for this opening only */ }
  }
}
