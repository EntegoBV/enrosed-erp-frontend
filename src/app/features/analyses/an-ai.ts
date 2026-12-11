import { ChangeDetectionStrategy, Component, ElementRef, Injectable, Injector, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogApi } from '../../core/api/catalog-api';
import { ErpAiApi } from '../../core/api/erp-ai-api';
import type { ErpExplainAnswer, ErpExplainScreen, ErpQuestionAnswer } from '../../core/api/erp-ai-api';
import { ErpAiStatus } from '../../core/api/erp-ai-status';
import { messageOf } from '../../core/api/errors';
import type { CompanyCost, Customer, Product, Supplier } from '../../core/api/models';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { monthShort } from './analyses-words';
import { AnDrillHost } from './drill-host';
import type { ExplainParts } from './erp-explain';
import { answerQuestion, questionRequest, valueText } from './erp-question';
import type { FamilyName, QuestionData, QuestionResult } from './erp-question';

/*
 * AI in Analyses (2026-12-11): "Vraag het je cijfers" (a field on every tab, ?vraag= from Home and ⌘K) and "Uitleg met
 * AI" (Overzicht, Verkoop, Resultaat, Kasprognose). Claude gets only the question and the name lists, or a screen's
 * totals; the ERP computes every figure itself (erp-question.ts) and nothing is saved. The look is the AI banner of
 * Factuur lezen and "Vraag het je bank": the accent tint and the sparkle.
 */

export const QUESTION_SEES = 'De AI krijgt enkel je vraag en de namen van je klanten, producten en leveranciers; de ERP rekent het antwoord zelf uit.';
export const EXPLAIN_SEES = 'De AI krijgt de totalen van dit scherm (bedragen, aantallen en de namen in de top 5) voor deze en de vorige periode. Er wordt niets bewaard of aangepast.';
const EXAMPLES = ['Omzet per maand dit jaar', 'Welke producten verkochten het best vorige maand?', 'Hoeveel staat er open bij klanten?'];
const NO_AI = 'Vragen aan de AI kan nu niet.';

/** What AnalysesPage lends the state (CashState's pattern): its load, its data and the cash forecast. */
export interface AnAiSource {
  /** Starts the page's load when nothing loaded yet (a question asked on Markt or Bezoekers). */
  ensureLoaded(): void;
  loading: () => boolean;
  /** The data an answer is computed from; `cash` = the question needs the forecast (only then it is read). */
  questionData(cash: boolean): Omit<QuestionData, 'families'>;
  lists(): { customers: readonly Customer[]; products: readonly Product[]; suppliers: readonly Supplier[]; costs: readonly CompanyCost[] };
  today(): string;
  /** The bank and forecast sources, for a question about the bank. */
  ensureCash(): void;
}

interface QuestionState { text: string; busy: boolean; error: string | null; answer: ErpQuestionAnswer | null }
interface ExplainState { tab: string; key: string; title: string; busy: boolean; error: string | null; answer: ErpExplainAnswer | null; parts: ExplainParts }

/** Explanations of this session, per screen and its facts (the same figures never ask twice). */
const EXPLAINED = new Map<string, ErpExplainAnswer>();

/** Scoped to AnalysesPage: the question on screen, its answer, and the explanation of a tab. */
@Injectable()
export class AnAiState {
  private readonly api = inject(ErpAiApi);
  private readonly status = inject(ErpAiStatus);
  private readonly catalog = inject(CatalogApi);
  private readonly injector = inject(Injector);
  private source: AnAiSource | null = null;
  private ticket = 0;
  private explainTicket = 0;
  private families: FamilyName[] | null = null;

  /** The field and Uitleg show only when the server can ask Claude. */
  readonly available = computed(() => this.status.available() === true);
  readonly question = signal<QuestionState | null>(null);
  readonly explain = signal<ExplainState | null>(null);
  /** A request to focus the question field (the phone ⋯ menu). */
  readonly focusRequest = signal(0);
  private readonly familyList = signal<FamilyName[]>([]);

  constructor() { void this.status.check(); }

  attach(source: AnAiSource): void { this.source = source; }

  /** The answer computed from the page's figures; null while the AI or the data is still on its way. */
  readonly result = computed<QuestionResult | null>(() => {
    const answer = this.question()?.answer;
    const source = this.source;
    if (!answer || !source || source.loading()) return null;
    const cash = answer.metric === 'BANK_BALANCE' || answer.metric === 'CASH_LOWEST';
    return answerQuestion(answer, { ...source.questionData(cash), families: this.familyList() });
  });

  async ask(text: string): Promise<void> {
    const question = text.trim().slice(0, 300);
    const source = this.source;
    if (!question || !source) return;
    const ticket = ++this.ticket;
    this.question.set({ text: question, busy: true, error: null, answer: null });
    const fail = (error: string) => { if (ticket === this.ticket) this.question.set({ text: question, busy: false, error, answer: null }); };
    if (!(await this.status.check())) { fail(NO_AI); return; }
    /* The name lists come from the page's data: it loads first (Markt and Bezoekers never load it themselves). */
    source.ensureLoaded();
    await this.whenLoaded(source);
    const families = await this.loadFamilies();
    if (ticket !== this.ticket) return;
    try {
      const answer = await this.api.question(questionRequest(question, source.today(), { ...source.lists(), families }));
      if (ticket !== this.ticket) return;
      if (answer.metric === 'BANK_BALANCE' || answer.metric === 'CASH_LOWEST') source.ensureCash();
      this.question.set({ text: question, busy: false, error: null, answer });
    } catch (failure: unknown) {
      if ((failure as { status?: number })?.status === 404) this.status.markUnavailable();
      fail(messageOf(failure, 'De AI kon je vraag niet beantwoorden.'));
    }
  }

  retry(): void { const q = this.question(); if (q) void this.ask(q.text); }

  clearQuestion(): void { this.ticket++; this.question.set(null); }

  /** Uitleg: from this session's memory when the same figures were explained, else Claude. */
  async explainTab(tab: string, parts: ExplainParts): Promise<void> {
    const key = `${parts.screen}|${JSON.stringify(parts.facts)}`;
    const cached = EXPLAINED.get(key);
    if (cached) { this.explain.set({ tab, key, title: parts.title, busy: false, error: null, answer: cached, parts }); return; }
    const ticket = ++this.explainTicket;
    this.explain.set({ tab, key, title: parts.title, busy: true, error: null, answer: null, parts });
    const fail = (error: string) => { if (ticket === this.explainTicket) this.explain.set({ tab, key, title: parts.title, busy: false, error, answer: null, parts }); };
    if (!(await this.status.check())) { fail(NO_AI); return; }
    try {
      const answer = await this.api.explain({ screen: parts.screen, title: parts.title, period: parts.period, facts: parts.facts });
      if (EXPLAINED.size >= 24) EXPLAINED.delete(EXPLAINED.keys().next().value!);
      EXPLAINED.set(key, answer);
      if (ticket === this.explainTicket) this.explain.set({ tab, key, title: parts.title, busy: false, error: null, answer, parts });
    } catch (failure: unknown) {
      const status = (failure as { status?: number })?.status;
      if (status === 404) this.status.markUnavailable();
      fail(status === 413 ? 'Te veel cijfers om uit te leggen.' : messageOf(failure, 'De AI kon dit niet uitleggen.'));
    }
  }

  retryExplain(): void { const e = this.explain(); if (e) void this.explainTab(e.tab, e.parts); }

  clearExplain(): void { this.explainTicket++; this.explain.set(null); }

  focusField(): void { this.focusRequest.update((count) => count + 1); }

  private whenLoaded(source: AnAiSource): Promise<void> {
    if (!source.loading()) return Promise.resolve();
    return new Promise((resolve) => {
      const watch = effect(() => { if (!source.loading()) { watch.destroy(); resolve(); } }, { injector: this.injector, manualCleanup: true });
    });
  }

  /** The series names (once per page), so "rozenboxen" can name a reeks. */
  private async loadFamilies(): Promise<FamilyName[]> {
    if (this.families) return this.families;
    try {
      this.families = (await this.catalog.productFamilies({ maxAgeMs: 60_000 }))
        .flatMap((family) => family.id !== null && family.name?.trim() ? [{ id: family.id, name: family.name.trim() }] : []);
    } catch { this.families = []; }
    this.familyList.set(this.families);
    return this.families;
  }
}

/**
 * The question field: in the desk header (the examples in a small popover while it is empty and focused) or at the
 * top of a phone tab (the examples under it). Enter asks; nothing else happens on a key.
 */
@Component({
  selector: 'app-an-ask',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.aq-host--desk]': "variant() === 'desk'", '[class.aq-host--phone]': "variant() === 'phone'" },
  template: `
    <form class="aq" role="search" (submit)="submit($event)">
      <app-icon name="auto" [size]="16" />
      <input #field class="aq__input" type="text" enterkeyhint="send" maxlength="300" autocomplete="off"
             placeholder="Vraag iets over je cijfers…" aria-label="Vraag iets over je cijfers"
             [value]="draft()" (input)="draft.set($any($event.target).value)" (focus)="focused.set(true)" (blur)="focused.set(false)"
             (keydown.escape)="escape($event)" />
      @if (draft().trim()) { <button class="aq__send" type="submit" aria-label="Vragen"><app-icon name="chevron-right" [size]="16" /></button> }
    </form>
    @if (focused() && !draft().trim()) {
      <div class="aq__chips" role="group" aria-label="Voorbeelden">
        @for (example of examples; track example) {
          <button class="aq__chip" type="button" (mousedown)="$event.preventDefault()" (click)="pick(example)">{{ example }}</button>
        }
      </div>
    }
  `,
  styles: `
    :host { position: relative; display: block; min-width: 0; }
    :host(.aq-host--desk) { width: clamp(180px, 24vw, 300px); }
    :host(.aq-host--phone) { margin: 0 var(--ios-inset, 16px) 12px; }
    .aq { display: flex; align-items: center; gap: 6px; min-width: 0; height: 34px; padding: 0 4px 0 10px; border-radius: 10px;
      border: 1px solid color-mix(in srgb, var(--rose, #1f7a4d) 22%, var(--line)); background: color-mix(in srgb, var(--rose-soft, #e9f5ee) 45%, var(--surface, #fff)); }
    :host(.aq-host--phone) .aq { height: 42px; border-radius: 12px; }
    .aq:focus-within { border-color: var(--rose); }
    .aq app-icon { flex: none; color: var(--rose, currentColor); }
    .aq__input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: inherit; font-size: 13.5px; }
    :host(.aq-host--phone) .aq__input { font-size: 16px; }
    .aq__send { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px; background: var(--rose); color: #fff; cursor: pointer; }
    :host(.aq-host--phone) .aq__send { width: 34px; height: 34px; }
    .aq__send app-icon { color: #fff; }
    .aq__chips { display: flex; flex-wrap: wrap; gap: 6px; }
    :host(.aq-host--desk) .aq__chips { position: absolute; top: calc(100% + 6px); right: 0; z-index: 40; width: max(100%, 300px); padding: 10px; border: 1px solid var(--line);
      border-radius: 12px; background: var(--surface); box-shadow: 0 12px 32px rgb(0 0 0 / 14%), 0 2px 6px rgb(0 0 0 / 8%); }
    :host(.aq-host--phone) .aq__chips { margin-top: 8px; }
    .aq__chip { min-height: 28px; padding: 3px 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font: inherit;
      font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
    .aq__chip:hover { border-color: var(--rose); }
    :host(.aq-host--phone) .aq__chip { min-height: 34px; font-size: 13px; }
  `,
})
export class AnAskField {
  readonly state = inject(AnAiState);
  readonly variant = input<'desk' | 'phone'>('desk');
  readonly draft = signal('');
  readonly focused = signal(false);
  readonly examples = EXAMPLES;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private seenFocus = untracked(this.state.focusRequest);

  constructor() {
    /* The phone ⋯ menu's "Vraag het je cijfers": the field comes into view with the keyboard. */
    effect(() => {
      const request = this.state.focusRequest();
      if (request === this.seenFocus) return;
      this.seenFocus = request;
      const field = this.field().nativeElement;
      field.scrollIntoView({ block: 'center' });
      field.focus();
    });
  }

  submit(event: Event): void {
    event.preventDefault();
    const text = this.draft().trim();
    if (!text) return;
    void this.state.ask(text);
    this.field().nativeElement.blur();
  }

  pick(example: string): void {
    this.draft.set(example);
    void this.state.ask(example);
    this.field().nativeElement.blur();
  }

  escape(event: Event): void {
    if (!this.draft()) { (event.target as HTMLInputElement).blur(); return; }
    this.draft.set('');
  }
}

/**
 * The answer card and the Uitleg card, above a tab's content. The answer: what the AI understood (the scope line), the
 * figure, the compare line, month bars or the top rows with their share, and Details (the Analyses drill-down with the
 * rows behind the figure). The explanation: at most five bullets and one suggestion, for the tab it belongs to.
 */
@Component({
  selector: 'app-an-ai-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  host: { '[class.ai-host--desk]': 'desk.active()' },
  template: `
    @if (state.question(); as q) {
      <section class="ai-card" aria-label="Antwoord op je vraag" aria-live="polite">
        <header class="ai-card__head">
          <app-icon name="auto" [size]="16" />
          <span class="ai-card__titles"><b>{{ titleOf(q.text) }}</b>@if (titleOf(q.text) !== q.text) { <small>“{{ q.text }}”</small> }</span>
          <button class="ai-card__close" type="button" aria-label="Antwoord sluiten" (click)="state.clearQuestion()"><app-icon name="close" [size]="14" /></button>
        </header>
        @if (q.busy) {
          <p class="ai-card__muted">Even rekenen…</p>
        } @else if (q.error) {
          <p class="ai-card__muted">{{ q.error }} <button class="ai-card__link" type="button" (click)="state.retry()">Opnieuw</button></p>
        } @else if (result(); as r) {
          @switch (r.kind) {
            @case ('waiting') { <p class="ai-card__muted">Kasprognose laden…</p> }
            @case ('refused') {
              <p class="ai-card__refused">{{ r.title }}</p>
              @if (r.scope) { <p class="ai-card__scope">Begrepen: {{ r.scope }}</p> }
              @for (note of r.notes; track $index) { <p class="ai-card__note">{{ note }}</p> }
            }
            @default {
              <p class="ai-card__scope">{{ r.scope }}</p>
              <p class="ai-card__figure"><strong>{{ figureText(r) }}</strong>@if (r.figure?.sub) { <small>{{ r.figure?.sub }}</small> }</p>
              @if (r.compare; as c) {
                <p class="ai-card__compare">{{ c.label }}: {{ value(c.value, r) }}@if (c.delta) { · <b>{{ c.delta }}</b> }</p>
              }
              @if (r.months.length) {
                @let top = monthMax(r);
                <div class="ai-bars" role="list" aria-label="Per maand">
                  @for (m of r.months; track m.month) {
                    <div class="ai-bars__col" role="listitem" [attr.aria-label]="m.label + ': ' + value(m.value, r)" [title]="m.label + ': ' + value(m.value, r)">
                      <span class="ai-bars__track"><i [class.is-neg]="m.value < 0" [style.height.%]="top ? (abs(m.value) / top) * 100 : 0"></i></span>
                      <span class="ai-bars__label">{{ short(m.month) }}</span>
                    </div>
                  }
                </div>
                @if (r.peak) { <p class="ai-card__note">{{ r.peak }}</p> }
              }
              @if (r.rows.length) {
                <div class="ai-rows" role="list" [attr.aria-label]="r.rowsTitle ?? 'Rijen'">
                  @for (row of r.rows; track row.key) {
                    <div class="ai-row" role="listitem">
                      <span class="ai-row__label"><span>{{ row.label }}</span>@if (row.sub) { <small>{{ row.sub }}</small> }</span>
                      @if (row.share !== null) { <span class="ai-row__meter" aria-hidden="true"><i [style.width.%]="row.share"></i></span> }
                      <span class="ai-row__value">{{ value(row.value, r) }}</span>
                    </div>
                  }
                </div>
                @if (r.moreRows) { <p class="ai-card__note">en nog {{ r.moreRows }} andere</p> }
              }
              @for (note of r.notes; track $index) { <p class="ai-card__note">{{ note }}</p> }
              @if (r.drill || r.link) {
                <div class="ai-card__acts">
                  @if (r.drill) { <button class="ai-card__link" type="button" aria-haspopup="dialog" (click)="openDrill(r)">Details ›</button> }
                  @if (r.link; as link) { <a class="ai-card__link" [routerLink]="link.path">{{ link.label }}</a> }
                </div>
              }
            }
          }
        } @else {
          <p class="ai-card__muted">Even rekenen…</p>
        }
        <details class="ai-card__about"><summary>Wat ziet de AI?</summary><p>{{ questionSees }}</p></details>
      </section>
    }
    @if (shownExplain(); as e) {
      <section class="ai-card" aria-label="Uitleg met AI" aria-live="polite">
        <header class="ai-card__head">
          <app-icon name="auto" [size]="16" />
          <span class="ai-card__titles"><b>Uitleg</b><small>{{ e.title }}</small></span>
          <button class="ai-card__close" type="button" aria-label="Uitleg sluiten" (click)="state.clearExplain()"><app-icon name="close" [size]="14" /></button>
        </header>
        @if (e.busy) {
          <p class="ai-card__muted">Even nadenken…</p>
        } @else if (e.error) {
          <p class="ai-card__muted">{{ e.error }} <button class="ai-card__link" type="button" (click)="state.retryExplain()">Opnieuw</button></p>
        } @else if (e.answer; as a) {
          <ul class="ai-bullets">
            @for (bullet of a.bullets; track $index) { <li [attr.data-tone]="bullet.tone"><span class="ai-bullets__dot" aria-hidden="true"></span><span>{{ bullet.text }}</span></li> }
          </ul>
          @if (a.suggestion) { <p class="ai-tip"><b>Tip</b> {{ a.suggestion }}</p> }
        }
        <details class="ai-card__about"><summary>Wat ziet de AI?</summary><p>{{ explainSees }}</p></details>
      </section>
    }
  `,
  styles: `
    :host { display: grid; gap: 12px; min-width: 0; }
    :host(:not(:empty)) { margin: 0 0 14px; }
    :host(:not(.ai-host--desk)) { padding: 0 var(--ios-inset, 16px); }
    .ai-card { display: grid; gap: 8px; min-width: 0; padding: 12px 14px; border-radius: 16px; font-size: 13px; line-height: 1.45; color: var(--ink-2);
      background: color-mix(in srgb, var(--rose-soft, #e9f5ee) 55%, var(--surface, #fff)); border: 1px solid color-mix(in srgb, var(--rose, #1f7a4d) 18%, transparent); }
    .ai-card__head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
    .ai-card__head > app-icon { flex: none; margin-top: 2px; color: var(--rose, currentColor); }
    .ai-card__titles { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .ai-card__titles b { color: var(--ink); font-size: 14px; }
    .ai-card__titles small, .ai-card__scope, .ai-card__note, .ai-card__compare { color: var(--muted); font-size: 12.5px; }
    .ai-card__close { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; margin: -4px -6px 0 0; border: 0; border-radius: 8px;
      background: none; color: var(--muted); cursor: pointer; }
    .ai-card p { margin: 0; }
    .ai-card__muted { color: var(--muted); }
    .ai-card__refused { color: var(--ink); font-weight: 650; }
    .ai-card__figure { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
    .ai-card__figure strong { color: var(--ink); font-size: 26px; font-weight: 760; letter-spacing: -.015em; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ai-card__figure small { color: var(--muted); font-size: 12.5px; }
    .ai-card__compare b { color: var(--ink-2); font-weight: 650; white-space: nowrap; }
    .ai-bars { display: flex; align-items: stretch; gap: 3px; height: 96px; padding-top: 4px; }
    .ai-bars__col { display: grid; grid-template-rows: minmax(0, 1fr) auto; flex: 1; min-width: 0; gap: 3px; }
    .ai-bars__track { display: flex; align-items: flex-end; min-height: 0; }
    .ai-bars__track i { display: block; width: 100%; min-height: 2px; border-radius: 4px 4px 1px 1px; background: var(--rose); }
    .ai-bars__track i.is-neg { background: var(--danger, #b42318); opacity: .75; }
    .ai-bars__label { overflow: hidden; color: var(--muted); font-size: 10.5px; text-align: center; white-space: nowrap; }
    .ai-rows { display: grid; min-width: 0; border-top: 1px solid var(--line); }
    .ai-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 10px; min-height: 36px; padding: 5px 0; border-bottom: 1px solid var(--line); }
    .ai-row:has(.ai-row__meter) { grid-template-columns: minmax(0, 1fr) minmax(48px, 22%) auto; }
    .ai-row__label { display: grid; min-width: 0; color: var(--ink); overflow-wrap: anywhere; }
    .ai-row__label small { color: var(--muted); font-size: 12px; }
    .ai-row__meter { height: 6px; border-radius: 99px; background: color-mix(in srgb, var(--rose, #1f7a4d) 12%, transparent); overflow: hidden; }
    .ai-row__meter i { display: block; height: 100%; border-radius: inherit; background: var(--rose); }
    .ai-row__value { color: var(--ink); font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
    .ai-card__acts { display: flex; flex-wrap: wrap; gap: 14px; }
    .ai-card__link { padding: 2px 0; border: 0; background: none; color: var(--rose-dark, var(--rose)); font: inherit; font-size: 13px; font-weight: 650; text-decoration: none; cursor: pointer; }
    .ai-card__link:hover { text-decoration: underline; text-underline-offset: 3px; }
    :host(:not(.ai-host--desk)) .ai-card__link { min-height: 34px; font-size: 14px; }
    .ai-bullets { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
    .ai-bullets li { display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 8px; align-items: baseline; color: var(--ink); }
    .ai-bullets__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); transform: translateY(-1px); }
    .ai-bullets li[data-tone=GOOD] .ai-bullets__dot { background: var(--ok, #1f7a4d); }
    .ai-bullets li[data-tone=WARN] .ai-bullets__dot { background: var(--warn, #b7791f); }
    .ai-tip { padding: 8px 10px; border-radius: 10px; background: var(--surface); color: var(--ink); }
    .ai-tip b { margin-right: 4px; color: var(--rose-dark, var(--rose)); }
    .ai-card__about summary { width: max-content; color: var(--muted); font-size: 12px; cursor: pointer; }
    .ai-card__about p { margin: 4px 0 0; color: var(--muted); font-size: 12px; }
  `,
})
export class AnAiCards {
  readonly state = inject(AnAiState);
  readonly desk = inject(DesktopViewport);
  private readonly drill = inject(AnDrillHost);
  /** The tab on screen: an explanation shows on its own tab only. */
  readonly tab = input('');
  readonly result = this.state.result;
  readonly shownExplain = computed(() => { const e = this.state.explain(); return e && e.tab === this.tab() ? e : null; });
  readonly questionSees = QUESTION_SEES;
  readonly explainSees = EXPLAIN_SEES;
  readonly abs = Math.abs;
  readonly short = monthShort;

  /** The AI's own title when the answer is there, else the question as typed. */
  titleOf(text: string): string {
    const r = this.result();
    return r && r.kind !== 'refused' ? r.title : text;
  }

  figureText(r: QuestionResult): string { return r.figure ? valueText(r.figure.value, r.figure.unit, r.figure.unit === '€') : '—'; }

  value(value: number | null, r: QuestionResult): string { return valueText(value, r.figure?.unit ?? '€'); }

  monthMax(r: QuestionResult): number { return r.months.reduce((max, month) => Math.max(max, Math.abs(month.value)), 0); }

  openDrill(r: QuestionResult): void { if (r.drill) this.drill.open(r.drill); }
}

/** The screens Uitleg explains. */
export const EXPLAIN_TABS: Readonly<Record<string, ErpExplainScreen>> = { overview: 'OVERVIEW', sales: 'SALES', result: 'RESULT', cash: 'CASH' };
