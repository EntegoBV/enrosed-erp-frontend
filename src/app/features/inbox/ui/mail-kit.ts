/*
 * The kit's small script helpers (round 9): what the mail kit's atoms (ui/styles/mail-kit.scss) need besides CSS, shared
 * by the chat list, Relaties, Opvolgen, Offertes and the card. Pure functions and plain DOM listeners, no Angular, so a
 * place imports only what it uses. Lazy: only mail files import this file.
 *
 * - WhatsApp's time words of a row (design/reference SPEC-visual 2.5, web-architecture 6.3) and the day a reminder
 *   brings a chat back.
 * - The chip row (`.mu-chips`, SPEC-visual 2.3): its end fades while more follows (`.is-cut`), and the pressed chip is
 *   brought into sight.
 * - The large title of a touch list or page: once it has scrolled under the head's button row, that row takes the title
 *   on glass.
 */

const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const brussels = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** The Brussels day ('YYYY-MM-DD'), hour and 24-hour clock ('14:02') of an instant. */
export function brusselsClock(ms: number): { day: string; hour: number; time: string } {
  let year = '';
  let month = '';
  let day = '';
  let hour = '';
  let minute = '';
  for (const part of brussels.formatToParts(new Date(ms))) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
    else if (part.type === 'hour') hour = part.value;
    else if (part.type === 'minute') minute = part.value;
  }
  return { day: `${year}-${month}-${day}`, hour: Number(hour), time: `${hour}:${minute}` };
}

const utcOf = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** Whole days from `day` to `today` (both 'YYYY-MM-DD'). */
function daysBefore(day: string, today: string): number {
  return Math.round((utcOf(today) - utcOf(day)) / 86_400_000);
}

/**
 * WhatsApp's time words: today the clock ("14:32"); yesterday "gisteren"; the five days before the weekday in full
 * ("dinsdag"); older "6 dec"; another year "6 dec 2025". Never a day and a clock together. Empty without an instant.
 */
export function chatTime(at: string | null | undefined, nowMs: number, today = brusselsClock(nowMs).day): string {
  const ms = at ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(ms)) return '';
  const then = brusselsClock(ms);
  const days = daysBefore(then.day, today);
  if (days === 0) return then.time;
  if (days === 1) return 'gisteren';
  if (days >= 2 && days <= 6) return WEEKDAYS[new Date(utcOf(then.day)).getUTCDay()];
  const date = `${Number(then.day.slice(8, 10))} ${MONTHS[Number(then.day.slice(5, 7)) - 1]}`;
  return then.day.slice(0, 4) === today.slice(0, 4) ? date : `${date} ${then.day.slice(0, 4)}`;
}

/** The day a reminder brings a chat back: "morgen", "dinsdag", "14 dec"; null when there is none or it has come. */
export function reminderWords(date: string | null | undefined, today: string): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= today) return null;
  const days = -daysBefore(date, today);
  if (days === 1) return 'morgen';
  if (days <= 6) return WEEKDAYS[new Date(utcOf(date)).getUTCDay()];
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

/** Marks a sideways chip row that has more to its right (`.is-cut`: its end fades), as it stands now. */
export function markCut(row: HTMLElement | null | undefined): void {
  if (!row) return;
  // Read before changing either edge. A layout read between the two writes
  // can temporarily widen the row and clamp its scroll position.
  const { scrollLeft, clientWidth, scrollWidth } = row;
  row.classList.toggle('is-cut', Math.ceil(scrollLeft + clientWidth) < scrollWidth - 1);
  row.classList.toggle('is-shifted', scrollLeft > 1);
}

/** Keeps `markCut` current while the row scrolls or changes size (its figures change its chips' widths); returns the cleanup. */
export function watchCut(row: HTMLElement | null | undefined): () => void {
  if (!row) return () => undefined;
  const update = (): void => markCut(row);
  update();
  row.addEventListener('scroll', update, { passive: true });
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
  resize?.observe(row);
  return () => {
    row.removeEventListener('scroll', update);
    resize?.disconnect();
  };
}

/** Brings the pressed chip of a sideways row into sight (16 px clear of the row's ends), when it is not. */
export function revealPressed(row: HTMLElement | null | undefined, chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]')): void {
  if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
  const box = row.getBoundingClientRect();
  const rect = chip.getBoundingClientRect();
  const inset = row.parentElement?.classList.contains('ml-chipbar--desk') ? 32 : 16;
  if (rect.right > box.right - inset) row.scrollLeft += Math.ceil(rect.right - box.right + inset);
  else if (rect.left < box.left + inset) row.scrollLeft -= Math.ceil(box.left + inset - rect.left);
}

/**
 * The touch head of a list or a full page: once the large title (the scroller's first row) has scrolled (nearly) under
 * the head's button row (`head`), the row shows the title on glass (the Chats list's rule). Returns the cleanup.
 */
export function watchLargeTitle(title: HTMLElement | undefined, root: HTMLElement | undefined, head: HTMLElement | null | undefined,
  collapsed: (value: boolean) => void): () => void {
  if (!title || !root || typeof IntersectionObserver === 'undefined') {
    collapsed(false);
    return () => undefined;
  }
  /* The bar takes the title once the large one is (nearly) under it: its last 12 px count as gone. */
  const top = Math.round(head?.getBoundingClientRect().height ?? 44) + 12;
  const observer = new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    collapsed(!!entry && !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 1);
  }, { root, rootMargin: `-${top}px 0px 0px 0px`, threshold: 0 });
  observer.observe(title);
  return () => observer.disconnect();
}
