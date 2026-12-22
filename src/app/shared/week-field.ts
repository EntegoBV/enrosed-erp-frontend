import { typedDay } from './date-field';
import { displayDay } from './display-date';
import { ChangeDetectionStrategy, Component, ElementRef, computed, input, model, signal, viewChild } from '@angular/core';

/**
 * Picking a delivery week with a calendar.
 *
 * <input type="week"> looks like the obvious choice, but Safari and Firefox
 * do not know it and show a bare text box without a calendar - on a phone,
 * exactly the case that matters. So you pick a day in a plain date picker
 * and we derive the ISO week; below it says which week that is and from
 * when to when it runs.
 *
 * The outward value stays the ISO week notation (2026-W42), as the backend
 * and the quote use it.
 */
@Component({
  selector: 'app-week-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="weekfield">
      <div class="weekfield__pickwrap" [class.weekfield__pickwrap--typing]="typed() !== null">
        <span class="weekfield__pick" aria-hidden="true">
          @if (label(); as text) {
            <span class="weekfield__label">{{ text }}</span>
          } @else {
            <span class="weekfield__label weekfield__label--empty">Kies een week…</span>
          }
          <span class="weekfield__icon">▤</span>
        </span>
        <!-- The real picker lies invisibly over the whole button: on iOS
             only a direct tap on the field itself opens the calendar. -->
        <input #picker [attr.id]="fieldId() || null" class="weekfield__native" type="date" [value]="anchor()"
               (click)="openPicker()" (change)="onPick($any($event.target).value)"
               (keydown)="onKey($event)" (input)="onInput()" (blur)="onBlur()"
               [attr.aria-label]="label() ? 'Leverweek kiezen, ' + label() : 'Leverweek kiezen'" />
      </div>
      @if (shown()) {
        <button class="weekfield__clear" type="button" (click)="clear()">Wissen</button>
      }
    </div>
    @if (range(); as span) {
      <span class="hint">{{ span }}</span>
    }
  `,
  styles: `
    .weekfield { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
    .weekfield__pickwrap { position: relative; flex: 1 1 142px; min-width: 0; display: flex; }
    .weekfield__pick {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
      min-height: 44px;
      padding: 8px 12px;
      border: 1px solid var(--line-strong);
      border-radius: var(--r-sm);
      background: var(--surface);
      font: inherit;
      font-size: 14px;
      text-align: left;
      cursor: pointer;
    }
    .weekfield__pickwrap:active .weekfield__pick { background: var(--surface-2); }
    .weekfield__pickwrap:has(:focus-visible) .weekfield__pick { outline: 2px solid var(--action); outline-offset: 2px; }
    .weekfield__label--empty { color: var(--muted); }
    .weekfield__icon { color: var(--muted); }
    .weekfield__clear {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 12.5px;
      text-decoration: underline;
      cursor: pointer;
      padding: 4px;
      min-width: 44px;
      min-height: 44px;
    }
    .weekfield__native {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      cursor: pointer;
      border: 0;
      padding: 0;
      /* 16px stops iOS from zooming in the moment the field gains focus. */
      font-size: 16px;
    }
    /* While a day is typed, the date itself stands in the label's place (Safari needs 86px for it, the narrowest button is 84px).
       From this background Safari derives the grey of the parts still open: with none they look typed. */
    .weekfield__pickwrap--typing .weekfield__pick > * { visibility: hidden; }
    .weekfield__pickwrap--typing .weekfield__native { opacity: 1; outline: none; background: color-mix(in srgb, var(--surface) 1%, transparent); padding-inline: min(12px, 50% - 43px); font-size: 13px; }
    .weekfield__pickwrap--typing .weekfield__native::-webkit-calendar-picker-indicator:not(:focus) { display: none; }
  `,
})
export class WeekField {
  /** ISO week, for instance 2026-W42. Empty is fine: the week is optional. */
  readonly value = model<string>('');
  readonly fieldId = input<string>('');

  private readonly picker = viewChild.required<ElementRef<HTMLInputElement>>('picker');

  /** The week of the day being typed, as leaving the field would give it now; null while nobody is typing. */
  readonly typed = signal<string | null>(null);
  readonly shown = computed(() => this.typed() ?? this.value());
  /** The calendar was opened after the last typed key: the next change is a picked day. */
  private calendar = false;

  /** The Monday of the chosen week; it is preselected when the calendar opens. */
  readonly anchor = computed(() => {
    const monday = mondayOf(this.value());
    return monday ? toIso(monday) : '';
  });

  readonly label = computed(() => {
    const parsed = parseWeek(this.shown());
    return parsed ? `Week ${parsed.week} · ${parsed.year}` : '';
  });

  readonly range = computed(() => {
    const monday = mondayOf(this.shown());
    if (!monday) return '';
    const sunday = new Date(monday);
    sunday.setUTCDate(sunday.getUTCDate() + 6);
    return `van ${displayDay(toIso(monday))} tot ${displayDay(toIso(sunday))}`;
  });

  onPick(iso: string): void {
    /* Typing gives a change per digit too (the years 0002, 0020 and 0202 before 2027): those wait for finish(). */
    if (this.typed() !== null && !this.calendar) return;
    this.typed.set(null);
    this.value.set(iso ? weekOf(iso) : '');
  }

  onKey(event: KeyboardEvent): void {
    const { key } = event;
    const chord = event.metaKey || event.ctrlKey || event.altKey;
    if (key === 'Enter' || (chord && key.toLowerCase() === 's')) {
      /* Cmd/Ctrl+S saves the order while the focus is still in here. */
      this.finish();
    } else if (key === 'Escape' && this.typed() !== null) {
      /* Not for the dialog around it: that closes on the next Escape. */
      event.preventDefault();
      event.stopPropagation();
      this.putBack();
    } else if (key === 'Backspace' || key === 'Delete' || (!chord && /^(\d|ArrowUp|ArrowDown)$/.test(key))) {
      this.calendar = false;
      this.typed.update((week) => week ?? this.value());
    }
  }

  onInput(): void {
    if (this.typed() !== null) this.typed.set(this.read());
  }

  onBlur(): void {
    /* The focus stays here when another window comes in front. */
    if (document.activeElement !== this.picker().nativeElement) this.finish();
  }

  private finish(): void {
    if (this.typed() === null) return;
    this.value.set(this.read());
    this.putBack();
  }

  private putBack(): void {
    this.typed.set(null);
    this.picker().nativeElement.value = this.anchor();
  }

  /** The week of the typed day. An unfinished date leaves the old one, only a field without any digit left has none. */
  private read(): string {
    const day = typedDay(this.picker().nativeElement);
    return day === null ? this.value() : day && weekOf(day);
  }

  clear(): void {
    this.value.set('');
  }

  openPicker(): void {
    this.calendar = true;
    /* Desktop browsers only open the calendar via showPicker(); iOS does it
       itself the moment the tap hits the field, and may throw here. */
    try {
      this.picker().nativeElement.showPicker?.();
    } catch {
      /* The tap itself has opened the picker by then. */
    }
  }
}

function weekOf(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return isoWeekOf(new Date(Date.UTC(year, month - 1, day)));
}

function parseWeek(value: string | null | undefined): { year: number; week: number } | null {
  const match = /^(\d{4})-W(\d{1,2})$/.exec((value ?? '').trim());
  if (!match) return null;
  const week = +match[2];
  return week >= 1 && week <= 53 ? { year: +match[1], week } : null;
}

/**
 * The Monday of an ISO week.
 *
 * ISO week 1 is the week holding the year's first Thursday. Hence the
 * detour via January 4th: that day always sits in week 1.
 */
function mondayOf(value: string | null | undefined): Date | null {
  const parsed = parseWeek(value);
  if (!parsed) return null;

  const fourth = new Date(Date.UTC(parsed.year, 0, 4));
  const shift = (fourth.getUTCDay() + 6) % 7; // maandag = 0
  const monday = new Date(fourth);
  monday.setUTCDate(fourth.getUTCDate() - shift + (parsed.week - 1) * 7);
  return monday;
}

/** The ISO week a day falls in, as 2026-W42. */
/** ISO week notation ("2026-W36") of a UTC date, as logistics writes it. */
export function isoWeekOf(date: Date): string {
  /* To that week's Thursday: that Thursday's year is the week year. */
  const thursday = new Date(date);
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));

  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(
    firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7),
  );

  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
