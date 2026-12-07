import type {
  InboxAttachment, InboxFilter, InboxParty, InboxPartyType, InboxState, InboxStateFilter, InboxThreadRow,
} from '../../core/api/inbox-api';

/*
 * The words, tones and small sums of the Inbox. Pure and import-free (types aside), so every Inbox screen, the
 * customer's Gesprekken block and the home say the same thing.
 */

/** One word per state, the same on a row, in a conversation and on a button. */
export const STATE_LABEL: Readonly<Record<InboxState, string>> = { OPEN: 'Open', WAITING: 'Wacht', DONE: 'Afgehandeld' };

/** The kit tone of a state pill: amber asks for us, blue waits on them, grey is done. */
export const STATE_TONE: Readonly<Record<InboxState, string>> = { OPEN: 'tone-amber', WAITING: 'tone-blue', DONE: 'tone-grey' };

export const PARTY_LABEL: Readonly<Record<InboxPartyType, string>> = { CUSTOMER: 'Klant', SUPPLIER: 'Leverancier', PROSPECT: 'Prospect' };

/** The chips above the list. "Meldingen" holds automatic senders and our own system mail. */
export const FILTERS: readonly { id: InboxFilter; label: string }[] = [
  { id: 'ALL', label: 'Alles' },
  { id: 'CUSTOMER', label: 'Klanten' },
  { id: 'SUPPLIER', label: 'Leveranciers' },
  { id: 'PROSPECT', label: 'Prospects' },
  { id: 'UNLINKED', label: 'Onbekend' },
  { id: 'AUTOMATED', label: 'Meldingen' },
];

export const STATE_TABS: readonly InboxStateFilter[] = ['OPEN', 'WAITING', 'ALL'];

/** The name a row and a conversation carry: the company when we know it, else the person who wrote. */
export function threadName(row: Pick<InboxThreadRow, 'party' | 'counterpartName' | 'counterpartEmail'>): string {
  return row.party?.name || row.counterpartName || row.counterpartEmail;
}

/** Up to two letters for an avatar: "Tuincentrum De Linde" → "TD", "lily@x.cn" → "L". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? '').replace(/[^\p{L}\p{N}\s@.&-]/gu, ' ').split(/[\s.&@-]+/).filter(Boolean);
  if (!words.length) return '?';
  const first = [...words[0]][0] ?? '';
  const second = words.length > 1 ? [...words[1]][0] ?? '' : '';
  return (first + second).toLocaleUpperCase('nl');
}

/** Eight calm identity colours; a name always gets the same one. */
const IDENTITY_HUES = [162, 24, 284, 206, 338, 46, 122, 250];

/** The avatar colours of a name as CSS custom properties (background and ink of one hue). */
export function identityStyle(key: string | null | undefined): Record<string, string> {
  const text = (key ?? '').trim().toLocaleLowerCase('nl');
  let hash = 0;
  for (const char of text) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const hue = IDENTITY_HUES[hash % IDENTITY_HUES.length];
  return { '--ibx-av-bg': `hsl(${hue} 46% 91%)`, '--ibx-av-ink': `hsl(${hue} 48% 27%)` };
}

/** Where a party lives in the app: the customer's sheet, the supplier list searched on its name, the prospect's page. */
export function partyRoute(party: InboxParty): { path: string; query: Record<string, string> } {
  if (party.type === 'SUPPLIER') return { path: '/suppliers', query: { q: party.name } };
  if (party.type === 'PROSPECT') return { path: `/prospects/${party.id}`, query: {} };
  return { path: '/customers', query: { klant: String(party.id) } };
}

/* ------------------------------------------------------------------ time */

const WEEKDAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const brussels = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

interface Clock { day: string; time: string }

/** The Brussels calendar day ('YYYY-MM-DD') and 24-hour time ('14:02') of an instant. */
function clock(ms: number): Clock {
  const parts = Object.fromEntries(brussels.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return { day: `${parts['year']}-${parts['month']}-${parts['day']}`, time: `${parts['hour']}:${parts['minute']}` };
}

const utc = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const shiftDay = (iso: string, days: number): string => new Date(utc(iso) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (iso: string): number => new Date(utc(iso)).getUTCDay();

/** "di 13 nov", with the year once it is not this one. */
function dayWords(day: string, today: string): string {
  const words = `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${day.slice(0, 4)}`;
}

/** The time on a list row: "08:12" today, "gisteren 16:05", then "vr 13 nov". Empty without a usable instant. */
export function rowTime(at: string | null | undefined, nowMs: number): string {
  const ms = at ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(ms)) return '';
  const then = clock(ms);
  const today = clock(nowMs).day;
  if (then.day === today) return then.time;
  if (then.day === shiftDay(today, -1)) return `gisteren ${then.time}`;
  return dayWords(then.day, today);
}

/** The time on a message: "vandaag · 08:12", "gisteren · 16:05", "zo 15 nov · 08:12". */
export function messageTime(at: string | null | undefined, nowMs: number): string {
  const ms = at ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(ms)) return '';
  const then = clock(ms);
  const today = clock(nowMs).day;
  const day = then.day === today ? 'vandaag' : then.day === shiftDay(today, -1) ? 'gisteren' : dayWords(then.day, today);
  return `${day} · ${then.time}`;
}

/** The 24-hour time alone, as a chat bubble carries it: "16:41". */
export function clockTime(at: string | null | undefined): string {
  const ms = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(ms) ? '' : clock(ms).time;
}

/** The Brussels day of an instant ('YYYY-MM-DD'), to tell where a new day starts in a conversation. */
export function dayOf(at: string | null | undefined): string {
  const ms = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(ms) ? '' : clock(ms).day;
}

/** The day line between bubbles: "vandaag", "gisteren", "wo 2 dec". */
export function dayLabel(day: string, nowMs: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const today = clock(nowMs).day;
  if (day === today) return 'vandaag';
  if (day === shiftDay(today, -1)) return 'gisteren';
  return dayWords(day, today);
}

/** Today in Brussels ('YYYY-MM-DD'). */
export function todayIso(nowMs: number): string {
  return clock(nowMs).day;
}

/** The next working day on or after a day. */
function workday(day: string): string {
  const dow = weekdayOf(day);
  return dow === 6 ? shiftDay(day, 2) : dow === 0 ? shiftDay(day, 1) : day;
}

export interface FollowUpChoice { id: string; label: string; hint: string; date: string | null }

/** The follow-up days offered with "Wacht": the dates land on working days. */
export function followUpChoices(nowMs: number): FollowUpChoice[] {
  const today = todayIso(nowMs);
  const choice = (id: string, label: string, days: number): FollowUpChoice => {
    const date = workday(shiftDay(today, days));
    return { id, label, hint: dayWords(date, today), date };
  };
  return [
    { id: 'none', label: 'Zonder datum', hint: 'Tot er antwoord komt', date: null },
    choice('1', 'Morgen', 1),
    choice('3', 'Over 3 dagen', 3),
    choice('7', 'Over een week', 7),
    choice('14', 'Over twee weken', 14),
  ];
}

/** "opvolgen morgen", "opvolgen ma 14 dec": the day a waiting conversation comes back. Null without a date. */
export function followUpWords(date: string | null | undefined, nowMs: number): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const today = todayIso(nowMs);
  if (date === today) return 'opvolgen vandaag';
  if (date === shiftDay(today, 1)) return 'opvolgen morgen';
  return `opvolgen ${dayWords(date, today)}`;
}

/* ------------------------------------------------------------------ mail */

const ADDRESS = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

/** True for something that can be mailed to. */
export function validAddress(value: string): boolean {
  return ADDRESS.test(value.trim());
}

/** The addresses in what someone typed or pasted: "a@b.be; Jan <c@d.nl>" → [a@b.be, c@d.nl]; the rest comes back as `rest`. */
export function parseAddresses(text: string): { addresses: string[]; rest: string } {
  const addresses: string[] = [];
  const left: string[] = [];
  for (const piece of text.split(/[\s,;]+/)) {
    const word = piece.replace(/^[<("']+|[>)"',.]+$/g, '').trim();
    if (!word) continue;
    if (validAddress(word)) addresses.push(word.toLocaleLowerCase('en'));
    else left.push(piece);
  }
  return { addresses: [...new Set(addresses)], rest: left.join(' ') };
}

/** The glyph of an attachment chip. */
export function attachmentIcon(file: Pick<InboxAttachment, 'mimeType' | 'fileName'>): string {
  const type = file.mimeType.toLowerCase();
  if (type === 'application/pdf' || /\.pdf$/i.test(file.fileName)) return 'pdf';
  if (type.startsWith('image/')) return 'image';
  return 'document';
}

/** Whether the browser can show the file itself (a new tab) instead of saving it. */
export function opensInline(file: Pick<InboxAttachment, 'mimeType'>): boolean {
  const type = file.mimeType.toLowerCase();
  return type === 'application/pdf' || /^image\/(png|jpe?g|gif|webp)$/.test(type);
}

/** The largest mail Gmail takes, attachments included (25 MB). */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** "3 gesprekken", "1 gesprek". */
export function countWords(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
