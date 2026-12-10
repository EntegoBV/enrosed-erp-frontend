import { clockTime, dayOf, shiftDay, todayIso } from '../inbox-model';
import { mailIconOf, type MailIconName } from '../ui/mail-icon';

/*
 * Small pure helpers of the CRM places (round 9, package web-crm): the time words of a row, the glyph of an old icon
 * name, and the touch head that takes the title once the large one has scrolled under it. Pure and lazy: only the CRM
 * places and the card import this file.
 */

const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const utc = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

/**
 * WhatsApp's words for when (design/reference SPEC-visual 2.5): a clock today ("14:32"), "gisteren", the weekday within
 * a week ("dinsdag"), else a short date ("6 dec", another year "6 dec 2025"). Never a day and a clock together.
 */
export function whenWords(at: string | null | undefined, nowMs: number): string {
  const day = dayOf(at);
  if (!day) return '';
  const today = todayIso(nowMs);
  if (day === today) return clockTime(at);
  if (day === shiftDay(today, -1)) return 'gisteren';
  const days = Math.round((utc(today) - utc(day)) / 86_400_000);
  if (days > 1 && days < 7) return WEEKDAYS[new Date(utc(day)).getUTCDay()];
  const words = `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${day.slice(0, 4)}`;
}

/** The ERP's icon names that the mail glyphs do not carry, as the nearest mail glyph. */
const MORE_NAMES: Readonly<Record<string, MailIconName>> = {
  order: 'quotes', receipt: 'file', eye: 'info', bank: 'check', truck: 'send', repeat: 'clock', activity: 'clock', tag: 'pin', home: 'pin',
  analytics: 'quotes', send: 'send', tick: 'check',
};

/** A glyph for an icon name of either set (the ERP's or the mail app's); `fallback` when neither knows it. */
export function crmGlyph(name: string | null | undefined, fallback: MailIconName = 'clock'): MailIconName {
  return (name ? MORE_NAMES[name] ?? mailIconOf(name) : null) ?? fallback;
}

/**
 * The touch head of a list or a full page: once the large title (the scroller's first row) has scrolled (nearly) under
 * the head's button row, the row shows the title on glass (the Chats list's rule, web-frame). Returns the cleanup.
 */
export function watchLargeTitle(title: HTMLElement | undefined, root: HTMLElement | undefined, collapsed: (value: boolean) => void): () => void {
  if (!title || !root || typeof IntersectionObserver === 'undefined') {
    collapsed(false);
    return () => undefined;
  }
  const head = root.parentElement?.querySelector<HTMLElement>(':scope > .crm-head');
  /* The bar takes the title once the large one is (nearly) under it: its last 12 px count as gone. */
  const top = Math.round(head?.getBoundingClientRect().height ?? 44) + 12;
  const observer = new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    collapsed(!!entry && !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 1);
  }, { root, rootMargin: `-${top}px 0px 0px 0px`, threshold: 0 });
  observer.observe(title);
  return () => observer.disconnect();
}

/** A row of chips that scrolls sideways fades its end while more follows (the kit's `.mu-chips.is-cut`, SPEC-visual 2.3). */
export function markCut(row: HTMLElement | null | undefined): void {
  if (row) row.classList.toggle('is-cut', row.scrollWidth - row.scrollLeft - row.clientWidth > 1);
}

/** Keeps `markCut` current while the row scrolls; returns the cleanup. */
export function watchCut(row: HTMLElement | null | undefined): () => void {
  if (!row) return () => undefined;
  const mark = (): void => markCut(row);
  mark();
  row.addEventListener('scroll', mark, { passive: true });
  return () => row.removeEventListener('scroll', mark);
}
