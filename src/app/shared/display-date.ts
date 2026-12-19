/** Never shift a date-only value to a different calendar day. Server instants use Belgian time. */
const BRUSSELS = 'Europe/Brussels';
const days = new Map<string, Intl.DateTimeFormat>();
const clock = new Intl.DateTimeFormat('nl-BE', {
  timeZone: BRUSSELS, hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});
const year = new Intl.DateTimeFormat('nl-BE', { timeZone: BRUSSELS, year: 'numeric' });

export function displayDay(value: string | Date, locale = 'nl-BE', includeYear = true): string {
  const civil = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  if (civil && date.toISOString().slice(0, 10) !== value) return '';
  const timeZone = civil ? 'UTC' : BRUSSELS;
  const key = [locale, timeZone, includeYear].join('|');
  let formatter = days.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      timeZone, day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {}),
    });
    days.set(key, formatter);
  }
  const text = formatter.format(date);
  return /^nl\b/i.test(locale) ? text.replaceAll('.', '').replace(/\bsept\b/, 'sep') : text;
}

export function displayMoment(value: string | Date, compactAt?: Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const showYear = !compactAt || year.format(date) !== year.format(compactAt);
  return displayDay(date, 'nl-BE', showYear) + ' ' + clock.format(date);
}
