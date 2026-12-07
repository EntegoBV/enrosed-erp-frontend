import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';

/**
 * Time field on the 24-hour clock: 13:30, never "01:30 PM".
 *
 * A plain <input type="time"> shows the time in the browser's language, not the page's: in a browser set to
 * English it reads 01:30 PM (Emre, 2026-11-30: "Geen AM PM, gewoon 13u 14"). Hence a text field, as
 * app-date-field does for dates. It reads what people type: "13", "13u", "13u30", "13.30", "1330" (the phone's
 * number pad has no colon), "9" or "930" for the morning. It shows "13:30" once the field is left.
 *
 * The value is "HH:MM", or "HH:MM:SS" with `seconds`, or '' when the field is empty. A complete time is handed
 * on while typing, so a Save button that waits for a change sees it at once.
 */
@Component({
  selector: 'app-time-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <input
      [class]="inputClass()"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      [attr.placeholder]="seconds() ? 'uu:mm:ss' : 'uu:mm'"
      [attr.maxlength]="seconds() ? 8 : 5"
      [attr.aria-label]="label() || null"
      [id]="fieldId()"
      [disabled]="disabled()"
      [value]="display()"
      (input)="onType($any($event.target).value)"
      (blur)="onCommit($any($event.target))"
      (keydown.enter)="onCommit($any($event.target))"
    />
  `,
  styles: `
    :host { display: block; min-width: 0; }
    input { width: 100%; font-variant-numeric: tabular-nums; }
  `,
})
export class TimeField {
  /** "HH:MM" (or "HH:MM:SS" with seconds), or ''. */
  readonly value = model<string | null>('');
  readonly fieldId = input<string>('');
  /** With seconds (a bank's timestamp): "13:30:15". */
  readonly seconds = input(false);
  readonly disabled = input(false);
  /** The input's own class: 'input' as every form field, or a page's own (TICA's compact cell). */
  readonly inputClass = input('input');
  /** For a field without its own <label for>. */
  readonly label = input('');

  /** What the field holds while typing goes on; null once it was left. */
  private readonly typed = signal<string | null>(null);

  readonly display = computed(() => this.typed() ?? formatTime(this.value(), this.seconds()));

  onType(raw: string): void {
    this.typed.set(raw);
    /* An emptied field only counts once it is left: a page that hides the field without a time must not close it
       under the cursor while the time is being retyped. */
    const time = parseTime(raw, this.seconds());
    if (time && time !== this.value()) this.value.set(time);
  }

  /** On blur or Enter: read what is there; an unreadable time puts the last good one back. */
  onCommit(field: HTMLInputElement): void {
    /* Untouched: nothing to read (a stored "13:30:00" must not turn into a change by passing through). */
    const raw = this.typed();
    if (raw === null) return;
    this.typed.set(null);
    const time = parseTime(raw, this.seconds());
    if (time !== null && time !== this.value()) this.value.set(time);
    field.value = this.display();
  }
}

/** A stored value as the field shows it: "13:30" ("13:30:00" without `seconds`), '' for none. */
export function formatTime(value: string | null | undefined, seconds = false): string {
  if (!value || !/^\d{2}:\d{2}(:\d{2})?$/.test(value)) return '';
  return seconds ? (value.length === 5 ? `${value}:00` : value) : value.slice(0, 5);
}

/**
 * What was typed as "HH:MM" (or "HH:MM:SS"), '' for an empty field, null for something that is no time.
 * Reads "13", "13u", "13h", "13 uur", "13u30", "13.30", "13 30", "13:30", "1330", "930", "9", and with seconds
 * "13:30:15" or "133015" (a missing second is 00). Without `seconds` a typed second must be 00.
 */
export function parseTime(raw: string, seconds = false): string | null {
  const text = raw.trim().toLowerCase().replace(/\s*uur$/, '');
  if (!text) return '';
  let parts: string[];
  if (/^\d+$/.test(text)) {
    /* Digits only (the phone's number pad has no colon): 1-2 digits the hour, 3-4 with minutes, 5-6 with seconds. */
    if (text.length > 6) return null;
    const hourDigits = text.length % 2 === 1 ? 1 : 2;
    parts = [text.slice(0, hourDigits)];
    for (let at = hourDigits; at < text.length; at += 2) parts.push(text.slice(at, at + 2));
  } else {
    /* "13u" / "13h" / "13:": a closing mark is no part. */
    parts = text.replace(/[uh.:\s]+$/, '').split(/\s*[:.uh]\s*|\s+/);
  }
  if (parts.length > 3 || parts.some((part, index) => !(index === 0 ? /^\d{1,2}$/ : /^\d{2}$/).test(part))) return null;
  const [hour, minute = 0, second = 0] = parts.map(Number);
  if (hour > 23 || minute > 59 || second > 59 || (!seconds && second !== 0)) return null;
  const two = (n: number) => String(n).padStart(2, '0');
  return seconds ? `${two(hour)}:${two(minute)}:${two(second)}` : `${two(hour)}:${two(minute)}`;
}
