import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output } from '@angular/core';

/*
 * The year and month picker of every agenda (CONTRACT-AGENDA §6): the ERP desk month, the ERP phone Agenda
 * page and the Mail agenda (desk, phone, Duo). A tap on the month title opens it under the title: "‹ 2026 ›"
 * with the years beside it, the 12 months, "Vandaag". A year (arrow, side year, PageUp/PageDown) goes there at
 * once and keeps the month and the day (29 Feb -> 28 Feb), the picker stays open; a month goes there and closes;
 * Vandaag goes back to today. Arrow keys move over the months, Escape closes. Colours come from --mp-* (the ERP's
 * own variables by default; Mail sets its own).
 */

const MONTHS_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const MONTHS_LONG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

/** The same day in another year and month, clamped to that month's last day (29 Feb 2028 -> 28 Feb 2027). */
export function sameDayAt(day: string, year: number, month1: number): string {
  const last = new Date(Date.UTC(year, month1, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month1).padStart(2, '0')}-${String(Math.min(Number(day.slice(8, 10)) || 1, last)).padStart(2, '0')}`;
}

@Component({
  selector: 'app-month-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mp', role: 'dialog', 'aria-label': 'Maand en jaar kiezen', '(keydown)': 'onKey($event)', '(document:pointerdown)': 'outside($event)' },
  template: `
    <div class="mp__years">
      <button class="mp__step" type="button" aria-label="Vorig jaar" (click)="toYear(year() - 1)">‹</button>
      <button class="mp__year mp__year--side" type="button" [attr.aria-label]="'Naar ' + (year() - 1)" (click)="toYear(year() - 1)">{{ year() - 1 }}</button>
      <strong class="mp__year" aria-live="polite">{{ year() }}</strong>
      <button class="mp__year mp__year--side" type="button" [attr.aria-label]="'Naar ' + (year() + 1)" (click)="toYear(year() + 1)">{{ year() + 1 }}</button>
      <button class="mp__step" type="button" aria-label="Volgend jaar" (click)="toYear(year() + 1)">›</button>
    </div>
    <div class="mp__months" role="group" [attr.aria-label]="'Maanden van ' + year()">
      @for (name of months; track $index) {
        <button class="mp__month" type="button" [class.is-on]="$index + 1 === month()" [class.is-now]="year() === todayYear() && $index + 1 === todayMonth()"
                [attr.aria-pressed]="$index + 1 === month()" [attr.aria-label]="long[$index] + ' ' + year()" [attr.data-month]="$index + 1"
                [attr.tabindex]="$index + 1 === month() ? 0 : -1" (click)="toMonth($index + 1)">{{ name }}</button>
      }
    </div>
    <button class="mp__today" type="button" (click)="toToday()">Vandaag</button>
  `,
  styles: [`
    :host { position: absolute; z-index: 60; top: calc(100% + 6px); left: 0; display: grid; gap: 8px; box-sizing: border-box;
      width: min(304px, calc(100vw - 24px)); padding: 10px; border-radius: 16px;
      background: var(--mp-surface, var(--surface, #fff)); color: var(--mp-ink, var(--ink, #1d1b26));
      box-shadow: 0 0 0 1px var(--mp-line, var(--line, #0000001a)), 0 14px 34px #0000002e; font-family: var(--mp-font, inherit); font-size: 14px; font-weight: 500; line-height: 1.2; text-align: center; }
    button { min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 11px; background: none; color: inherit; font: inherit; cursor: pointer;
      -webkit-tap-highlight-color: transparent; }
    button:focus-visible { outline: 2px solid var(--mp-accent, var(--rose, #c8336a)); outline-offset: -2px; }
    @media (hover: hover) { button:hover { background: var(--mp-hover, color-mix(in srgb, currentColor 7%, transparent)); } }
    .mp__years { display: grid; grid-template-columns: 36px 1fr auto 1fr 36px; align-items: center; gap: 2px; }
    .mp__step { height: 36px; font-size: 20px; line-height: 1; }
    .mp__year { height: 36px; font-variant-numeric: tabular-nums; }
    strong.mp__year { display: grid; place-items: center; padding: 0 8px; font-size: 17px; font-weight: 700; }
    .mp__year--side { color: var(--mp-muted, var(--muted, #6b6878)); }
    .mp__months { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
    .mp__month { height: 40px; }
    .mp__month.is-now { color: var(--mp-accent, var(--rose, #c8336a)); font-weight: 700; }
    .mp__month.is-on { background: var(--mp-accent, var(--action, #c8336a)); color: var(--mp-on-accent, #fff); font-weight: 700; }
    .mp__today { justify-self: center; height: 36px; padding: 0 16px; color: var(--mp-accent, var(--rose, #c8336a)); font-weight: 650; }
    @media (hover: none), (pointer: coarse) {
      .mp__step, .mp__year, .mp__month, .mp__today { height: 44px; }
      .mp__years { grid-template-columns: 44px 1fr auto 1fr 44px; }
    }
  `],
})
export class MonthPicker {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The day the agenda shows ('YYYY-MM-DD'). */
  readonly value = input.required<string>();
  readonly today = input.required<string>();
  /** A day to go to: a year keeps the picker open, a month and Vandaag close it (`closed` follows). */
  readonly picked = output<string>();
  readonly closed = output<void>();

  readonly months = MONTHS_SHORT;
  readonly long = MONTHS_LONG;
  readonly year = linkedSignal(() => Number(this.value().slice(0, 4)));
  readonly month = computed(() => Number(this.value().slice(5, 7)));
  readonly todayYear = computed(() => Number(this.today().slice(0, 4)));
  readonly todayMonth = computed(() => Number(this.today().slice(5, 7)));

  constructor() {
    afterNextRender(() => this.focusMonth(this.month()));
  }

  toYear(year: number): void {
    if (year < 1900 || year > 2999) return;
    this.year.set(year);
    this.picked.emit(sameDayAt(this.value(), year, this.month()));
  }

  toMonth(month1: number): void {
    this.picked.emit(sameDayAt(this.value(), this.year(), month1));
    this.closed.emit();
  }

  toToday(): void {
    this.picked.emit(this.today());
    this.closed.emit();
  }

  onKey(event: KeyboardEvent): void {
    const focused = (event.target as HTMLElement | null)?.closest<HTMLElement>('.mp__month');
    const at = focused ? Number(focused.dataset['month']) : this.month();
    let next: number | null = null;
    switch (event.key) {
      case 'Escape': event.preventDefault(); event.stopPropagation(); this.closed.emit(); return;
      case 'PageUp': event.preventDefault(); this.toYear(this.year() - 1); return;
      case 'PageDown': event.preventDefault(); this.toYear(this.year() + 1); return;
      case 'ArrowLeft': next = at - 1; break;
      case 'ArrowRight': next = at + 1; break;
      case 'ArrowUp': next = at - 4; break;
      case 'ArrowDown': next = at + 4; break;
      case 'Home': next = 1; break;
      case 'End': next = 12; break;
      default: return;
    }
    event.preventDefault();
    this.focusMonth(Math.min(12, Math.max(1, next)));
  }

  /** A press outside the picker (and outside the title that opened it) closes it. */
  outside(event: Event): void {
    const target = event.target as Node | null;
    if (!target || this.host.nativeElement.contains(target)) return;
    if ((target as Element).closest?.('[data-month-title]')) return;
    this.closed.emit();
  }

  private focusMonth(month1: number): void {
    this.host.nativeElement.querySelector<HTMLElement>(`.mp__month[data-month="${month1}"]`)?.focus({ preventScroll: true });
  }
}
