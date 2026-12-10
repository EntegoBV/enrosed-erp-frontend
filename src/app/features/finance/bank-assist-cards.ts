import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { BankStatementLine } from '../../core/api/banking-api';
import { Icon } from '../../shared/icon';
import { ASSIST_SEES, BankAssistState, QUESTION_SEES } from './bank-assist-state';
import { partyWords } from './bank-match';
import type { BankOddity } from './bank-oddities';
import { isBankQuestion, transactiesFilter } from './bank-question';
import type { BankAnswerRow } from './bank-question';
import { bankTextOf } from './bank-text';
import { monthLabel } from './finance-format';
import { FinanceState } from './finance-state';

const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
const ddmm = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const signed = (value: number): string => `${value > 0 ? '+ ' : value < 0 ? '− ' : ''}${euro.format(Math.abs(value))}`;
const EXAMPLES = ['Hoeveel betaalden we aan beurzen dit jaar?', 'Alle Airbnb-betalingen', 'Grootste uitgaven vorige maand'];
const ODDITY_ICON: Readonly<Record<BankOddity['kind'], string>> = { double: 'copy', high: 'alert', subscription: 'repeat' };

/*
 * The small AI pieces of Bank and Transacties (2026-12-10), each quiet when the server has no AI: "Vraag het je bank"
 * (a field on Bank, the answer under the Transacties search), "Opvallend" in Vraagt aandacht (rules, no AI), and
 * "Wat is dit?" in a transaction's detail. The look follows the AI banner of Factuur lezen (shared/ai-fill-note.ts):
 * the rose tint and the sparkle. Nothing here links or books.
 */

/**
 * "Vraag het je bank": on Bank (`field`) the input with three example chips; on Transacties (`place="transactions"`)
 * only the hint when the search reads as a question, and the answer. The answer: the title, the figure (total, count,
 * per month, per party), up to 10 transactions that open, and "Toon in Transacties" when the list's own filters can
 * say it.
 */
@Component({
  selector: 'app-bank-question',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, Icon],
  host: { '[class.bq-host--desk]': 'state.desk()', '[class.bq-host--tx]': "place() === 'transactions'" },
  template: `
    @if (assist; as a) {
      @if (field() && a.available()) {
        <section class="bq" aria-label="Vraag het je bank">
          <form class="bq__form" (submit)="submit($event)">
            <app-icon name="auto" [size]="16" />
            <input class="bq__input" type="text" enterkeyhint="send" maxlength="300" autocomplete="off" placeholder="Vraag iets over je bank…" aria-label="Vraag iets over je bank"
                   [value]="draft()" (input)="draft.set($any($event.target).value)" />
            @if (draft().trim()) { <button class="bq__send" type="submit" aria-label="Vragen"><app-icon name="chevron-right" [size]="16" /></button> }
          </form>
          @if (!mine()) {
            <div class="bq__chips">@for (example of examples; track example) { <button class="bq__chip" type="button" (click)="pick(example)">{{ example }}</button> }</div>
          }
          @if (mine()) { <ng-container [ngTemplateOutlet]="answerBlock" /> }
        </section>
      } @else if (!field()) {
        @if (hint()) {
          <p class="bq bq--hint" role="status"><app-icon name="auto" [size]="15" /><span>Enter: vraag het je bank</span>
            <button class="wk-link" type="button" (click)="askSearch()">Vragen</button></p>
        }
        @if (mine()) { <section class="bq" aria-label="Antwoord op je vraag"><ng-container [ngTemplateOutlet]="answerBlock" /></section> }
      }
    }

    <ng-template #answerBlock>
      @if (assist?.question(); as q) {
        <div class="bq__answer" aria-live="polite">
          <div class="bq__head">
            <b>{{ q.filter?.title || q.text }}</b>
            <button class="bq__close" type="button" aria-label="Antwoord sluiten" (click)="close()"><app-icon name="close" [size]="14" /></button>
          </div>
          @if (q.busy) {
            <p class="bq__muted"><app-icon name="auto" [size]="14" />Even rekenen…</p>
          } @else if (q.error) {
            <p class="bq__muted">{{ q.error }}</p>
          } @else if (q.filter && !q.filter.understood) {
            <p class="bq__muted">Dat kan ik niet uit je bank halen.</p>
          } @else if (assist?.answer(); as answer) {
            @if (!answer.count) {
              <p class="bq__muted">Niets gevonden.</p>
            } @else {
              @switch (q.filter?.show) {
                @case ('COUNT') {
                  <p class="bq__figure"><strong>{{ answer.count }}</strong><small>{{ noun(answer.count) }} · {{ totalText() }}</small></p>
                }
                @case ('BY_MONTH') {
                  <p class="bq__figure"><strong>{{ totalText() }}</strong><small>{{ answer.count }} {{ noun(answer.count) }}</small></p>
                  <div class="bq__table" role="table" aria-label="Per maand">
                    @for (month of answer.byMonth; track month.month) {
                      <div class="bq__trow" role="row"><span role="cell">{{ monthName(month.month) }}</span><span role="cell" class="bq__num">{{ monthText(month.outEur, month.inEur) }}</span><small role="cell">{{ month.count }}</small></div>
                    }
                  </div>
                }
                @case ('BY_PARTY') {
                  <p class="bq__figure"><strong>{{ totalText() }}</strong><small>{{ answer.count }} {{ noun(answer.count) }}</small></p>
                  <div class="bq__table" role="table" aria-label="Per tegenpartij">
                    @for (who of answer.byParty; track who.name) {
                      <div class="bq__trow" role="row"><span role="cell">{{ who.name }}</span><span role="cell" class="bq__num">{{ eur(who.eur) }}</span><small role="cell">{{ who.count }}</small></div>
                    }
                  </div>
                }
                @default {
                  <p class="bq__figure"><strong>{{ totalText() }}</strong><small>{{ answer.count }} {{ noun(answer.count) }}</small></p>
                }
              }
              @if (q.filter?.show !== 'BY_MONTH' && q.filter?.show !== 'BY_PARTY') {
                <div class="bq__rows">
                  @for (row of answer.rows.slice(0, 10); track row.id) {
                    <button class="bq__row" type="button" (click)="state.openLine(row.id)">
                      <span class="bq__day">{{ day(row.day) }}</span><span class="bq__title">{{ row.title }}</span><span class="bq__num" [class.wk-amount--in]="row.amountEur > 0">{{ money(row) }}</span>
                    </button>
                  }
                </div>
              }
              @if (canShow()) { <button class="wk-link bq__more" type="button" (click)="assist?.showInTransacties()">Toon in Transacties ›</button> }
            }
          }
          <details class="bq__about"><summary>Wat ziet de AI?</summary><p>{{ sees }}</p></details>
        </div>
      }
    </ng-template>
  `,
  styles: `
    /* Contents: nothing rendered leaves no empty grid item (and no gap) on Bank. */
    :host { display: contents; }
    .bq { display: grid; gap: 8px; margin: 0; padding: 10px 12px; border-radius: 14px; min-width: 0;
      background: color-mix(in srgb, var(--rose-soft, #fbeee9) 55%, var(--surface, #fff)); border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 18%, transparent); }
    :host(.bq-host--tx) .bq { margin: 0 0 12px; }
    :host(:not(.bq-host--desk)) .bq { margin: 0 var(--ios-inset, 16px) 14px; }
    .bq--hint { display: flex; align-items: center; gap: 6px; padding: 7px 12px; font-size: 12.5px; color: var(--ink-2); }
    .bq--hint span { flex: 1; min-width: 0; }
    .bq app-icon { flex: none; color: var(--rose, currentColor); }
    .bq__form { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .bq__input { flex: 1; min-width: 0; height: 34px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink);
      font: inherit; font-size: 16px; }
    :host(.bq-host--desk) .bq__input { font-size: 13.5px; }
    .bq__send { display: inline-grid; place-items: center; width: 34px; height: 34px; flex: none; border: 0; border-radius: 10px; background: var(--rose); color: #fff; cursor: pointer; }
    .bq__send app-icon { color: #fff; }
    .bq__chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .bq__chip { min-height: 28px; padding: 3px 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font: inherit;
      font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
    :host(:not(.bq-host--desk)) .bq__chip { min-height: 34px; font-size: 13px; }
    .bq__answer { display: grid; gap: 6px; min-width: 0; }
    .bq__head { display: flex; align-items: start; gap: 8px; justify-content: space-between; min-width: 0; font-size: 13.5px; overflow-wrap: anywhere; }
    .bq__close { display: inline-grid; place-items: center; flex: none; width: 26px; height: 26px; margin: -3px -4px 0 0; border: 0; border-radius: 8px; background: none;
      color: var(--muted); cursor: pointer; }
    .bq__close app-icon { color: var(--muted); }
    .bq__muted { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--muted); font-size: 12.5px; }
    .bq__figure { display: grid; gap: 1px; margin: 0; }
    .bq__figure strong { font-size: 20px; font-weight: 750; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
    .bq__figure small { color: var(--muted); font-size: 12px; }
    .bq__table, .bq__rows { display: grid; min-width: 0; border-top: 1px solid var(--line); }
    .bq__trow { display: grid; grid-template-columns: minmax(0, 1fr) auto 28px; gap: 8px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid var(--line); font-size: 12.5px; }
    .bq__trow span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bq__trow small { color: var(--muted); text-align: right; }
    .bq__row { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; min-height: 34px; padding: 6px 0; border: 0;
      border-bottom: 1px solid var(--line); background: none; color: var(--ink); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
    .bq__row:hover .bq__title { text-decoration: underline; text-underline-offset: 3px; }
    .bq__day { color: var(--muted); font-variant-numeric: tabular-nums; }
    .bq__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bq__num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bq__more { justify-self: start; }
    .bq__about summary { width: max-content; color: var(--muted); font-size: 12px; cursor: pointer; }
    .bq__about p { margin: 4px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
  `,
})
export class BankQuestionCard {
  readonly state = inject(FinanceState);
  readonly assist = inject(BankAssistState, { optional: true });
  /** Bank's own field; without it only the hint and the answer (Transacties, where the search is the field). */
  readonly field = input(false);
  readonly place = input<'bank' | 'transactions'>('bank');
  readonly draft = signal('');
  readonly examples = EXAMPLES;
  readonly sees = QUESTION_SEES;

  /** The question on screen belongs here. */
  readonly mine = computed(() => this.assist?.question()?.place === this.place());
  /** Transacties: the search reads as a question that was not asked yet. */
  readonly hint = computed(() => {
    const q = this.state.location().q.trim();
    const asked = this.assist?.question();
    return !!this.assist?.available() && isBankQuestion(q) && !(asked?.place === 'transactions' && asked.text === q.slice(0, 300));
  });
  readonly canShow = computed(() => { const filter = this.assist?.question()?.filter; return !!filter && !!transactiesFilter(filter); });
  /** "€ 1.234,56" in the question's direction; "uit € x · in € y" for both. */
  readonly totalText = computed(() => {
    const answer = this.assist?.answer();
    if (!answer) return '';
    const direction = this.assist?.question()?.filter?.direction ?? 'ALL';
    return direction === 'OUT' ? euro.format(answer.outEur) : direction === 'IN' ? euro.format(answer.inEur) : this.monthText(answer.outEur, answer.inEur);
  });

  submit(event: Event): void {
    event.preventDefault();
    const text = this.draft().trim();
    if (text) void this.assist?.askQuestion(text, 'bank');
  }
  pick(example: string): void {
    this.draft.set(example);
    void this.assist?.askQuestion(example, 'bank');
  }
  askSearch(): void { void this.assist?.askQuestion(this.state.location().q, 'transactions'); }
  close(): void {
    if (this.place() === 'bank') this.draft.set('');
    this.assist?.clearQuestion();
  }

  noun(count: number): string {
    const direction = this.assist?.question()?.filter?.direction ?? 'ALL';
    return direction === 'OUT' ? (count === 1 ? 'betaling' : 'betalingen') : direction === 'IN' ? (count === 1 ? 'ontvangst' : 'ontvangsten') : (count === 1 ? 'transactie' : 'transacties');
  }
  monthText(outEur: number, inEur: number): string {
    const direction = this.assist?.question()?.filter?.direction ?? 'ALL';
    if (direction === 'OUT') return euro.format(outEur);
    if (direction === 'IN') return euro.format(inEur);
    return [outEur ? `uit ${euro.format(outEur)}` : '', inEur ? `in ${euro.format(inEur)}` : ''].filter(Boolean).join(' · ') || euro.format(0);
  }
  monthName(month: string): string { return monthLabel(month); }
  eur(value: number): string { return euro.format(value); }
  money(row: BankAnswerRow): string { return signed(row.amountEur); }
  day(value: string): string { return ddmm(value); }
}

/**
 * "Opvallend" in Bank's Vraagt aandacht: at most three findings of bank-oddities.ts, each with its action (Bekijken, or
 * Vaste kost… for a subscription) and "Klopt zo", which hides it for good in this browser.
 */
@Component({
  selector: 'app-bank-oddities',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.bo-host--desk]': 'state.desk()' },
  template: `
    @if (items().length) {
      <div class="bo" role="group" aria-label="Opvallend">
        <p class="bo__label">Opvallend</p>
        @for (item of items(); track item.id) {
          <div class="bo__row">
            <span class="bo__icon"><app-icon [name]="icon(item)" [size]="15" /></span>
            <span class="bo__text">{{ item.title }}</span>
            <span class="bo__acts">
              <button class="bo__act" type="button" (click)="assist?.actOnOddity(item)">{{ item.kind === 'subscription' ? 'Vaste kost…' : 'Bekijken' }}</button>
              <button class="bo__ok" type="button" (click)="assist?.dismissOddity(item)">Klopt zo</button>
            </span>
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .bo { display: grid; min-width: 0; border-top: 1px solid var(--line); }
    :host(:not(.bo-host--desk)) .bo { margin: 8px var(--ios-inset, 16px) 0; border: 0; border-radius: 14px; background: var(--surface); overflow: hidden; }
    .bo__label { margin: 0; padding: 8px 14px 2px; color: var(--muted); font-size: 11.5px; font-weight: 700; letter-spacing: .02em; text-transform: uppercase; }
    .bo__row { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 4px 10px; align-items: start; padding: 8px 14px; }
    .bo__row + .bo__row { border-top: 1px solid var(--line); }
    .bo__icon { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: color-mix(in srgb, var(--warn, #b7791f) 12%, var(--surface));
      color: var(--warn, #b7791f); }
    .bo__text { font-size: 13px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
    .bo__acts { grid-column: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
    .bo__act, .bo__ok { padding: 2px 0; border: 0; background: none; font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer; }
    .bo__act { color: var(--rose-dark, var(--rose)); }
    .bo__ok { color: var(--muted); }
    :host(:not(.bo-host--desk)) .bo__act, :host(:not(.bo-host--desk)) .bo__ok { min-height: 34px; font-size: 14px; }
    .bo__act:hover, .bo__ok:hover { text-decoration: underline; text-underline-offset: 3px; }
  `,
})
export class BankOddities {
  readonly state = inject(FinanceState);
  readonly assist = inject(BankAssistState, { optional: true });
  readonly items = computed(() => this.assist?.oddities() ?? []);
  icon(item: BankOddity): string { return ODDITY_ICON[item.kind]; }
}

/**
 * "Wat is dit?" in a transaction's detail: on request (or at once when this tab asked before) one Dutch line of what
 * the transaction is, the merchant when it is not the title already, and "privé?" / "bankkosten?" as hints. Offered on
 * a line whose bank text says little and on a line still to link that no rule or AI match places (`offer`).
 */
@Component({
  selector: 'app-bank-line-explain',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (assist; as a) {
      @if (proposal(); as p) {
        <div class="bx" role="status">
          <p class="bx__head"><app-icon name="auto" [size]="15" /><span>@if (merchant(); as name) { <b>{{ name }}</b> · }{{ p.explanation || 'Geen uitleg gevonden' }}</span></p>
          @if (p.personal || p.bankFee) {
            <span class="bx__pills">@if (p.personal) { <span class="wk-pill wk-pill--outline">privé?</span> }@if (p.bankFee) { <span class="wk-pill wk-pill--outline">bankkosten?</span> }</span>
          }
          <details class="bx__about"><summary>Wat ziet de AI?</summary><p>{{ sees }}</p></details>
        </div>
      } @else if (a.busyFor(line().id)) {
        <p class="bx bx--quiet" role="status"><app-icon name="auto" [size]="14" /><span>Even kijken…</span></p>
      } @else if (a.failureFor(line().id); as failure) {
        <p class="bx bx--quiet" role="status"><span>{{ failure }}</span><button class="wk-link" type="button" (click)="ask()">Opnieuw</button></p>
      } @else if (offer() && a.available()) {
        <button class="wk-link bx__ask" type="button" (click)="ask()"><app-icon name="auto" [size]="14" />Wat is dit?</button>
      }
    }
  `,
  styles: `
    :host { display: contents; }
    .bx { display: grid; gap: 5px; margin: 6px 0 0; padding: 8px 10px; border-radius: 12px; font-size: 12.5px; line-height: 1.45; color: var(--ink-2);
      background: color-mix(in srgb, var(--rose-soft, #fbeee9) 70%, transparent); border: 1px solid color-mix(in srgb, var(--rose, #b5654f) 22%, transparent); }
    .bx--quiet { display: flex; align-items: center; gap: 6px; background: transparent; border-style: dashed; color: var(--muted); }
    .bx--quiet span { flex: 1; min-width: 0; }
    .bx app-icon, .bx__ask app-icon { flex: none; color: var(--rose, currentColor); }
    .bx__head { display: flex; align-items: start; gap: 6px; margin: 0; min-width: 0; overflow-wrap: anywhere; }
    .bx__head app-icon { margin-top: 1px; }
    .bx__pills { display: flex; flex-wrap: wrap; gap: 4px; }
    .bx__about summary { width: max-content; color: var(--muted); font-size: 12px; cursor: pointer; }
    .bx__about p { margin: 4px 0 0; color: var(--muted); }
    .bx__ask { justify-self: start; margin-top: 4px; min-height: 28px; }
  `,
})
export class BankLineExplain {
  readonly assist = inject(BankAssistState, { optional: true });
  readonly line = input.required<BankStatementLine>();
  /** Show "Wat is dit?" before anything was asked. */
  readonly offer = input(false);
  readonly sees = ASSIST_SEES;
  readonly proposal = computed(() => this.assist?.proposalFor(this.line().id) ?? null);
  /** The merchant, unless the title already says it. */
  readonly merchant = computed(() => {
    const name = this.proposal()?.merchant?.trim();
    if (!name) return null;
    return partyWords(name).join(' ') === partyWords(bankTextOf(this.line()).title).join(' ') ? null : name;
  });
  ask(): void { void this.assist?.explain(this.line()); }
}
