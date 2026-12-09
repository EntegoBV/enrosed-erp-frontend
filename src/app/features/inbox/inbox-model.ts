import type { InboxAttachment, InboxMoment, InboxParty, InboxPartyType, InboxState, InboxThreadRow } from '../../core/api/inbox-api';

/*
 * The words, tones and small sums of the Inbox. Pure and import-free (types aside), so every Inbox screen, the
 * customer's Gesprekken block and the home say the same thing.
 */

/** One word per state, the same on a row, in a conversation and on a button. */
export const STATE_LABEL: Readonly<Record<InboxState, string>> = { OPEN: 'Open', WAITING: 'Wacht', DONE: 'Afgehandeld' };

/** The kit tone of a state pill: amber asks for us, blue waits on them, grey is done. */
export const STATE_TONE: Readonly<Record<InboxState, string>> = { OPEN: 'tone-amber', WAITING: 'tone-blue', DONE: 'tone-grey' };

export const PARTY_LABEL: Readonly<Record<InboxPartyType, string>> = { CUSTOMER: 'Klant', SUPPLIER: 'Leverancier', PROSPECT: 'Prospect', CONTACT: 'Contact' };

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
  if (party.type === 'CONTACT') return { path: '/contacten', query: { open: String(party.id) } };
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
export const shiftDay = (iso: string, days: number): string => new Date(utc(iso) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (iso: string): number => new Date(utc(iso)).getUTCDay();

/** "di 13 nov", with the year once it is not this one. */
export function dayWords(day: string, today: string): string {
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
export function workday(day: string): string {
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

/** The days "Herinner mij" offers for a chat: the follow-up days that have a date. */
export function reminderChoices(nowMs: number): FollowUpChoice[] {
  return followUpChoices(nowMs).filter((choice) => choice.date !== null);
}

/** "morgen", "ma 14 dec": the day a chat comes back by itself ("Herinner mij"). Null without a day still to come. */
export function reminderDay(date: string | null | undefined, nowMs: number): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const today = todayIso(nowMs);
  if (date <= today) return null;
  return date === shiftDay(today, 1) ? 'morgen' : dayWords(date, today);
}

/* ------------------------------------------------------------------ search */

/** The words a search is asked with: nothing below two characters (one letter finds everything). */
export function searchWords(typed: string | null | undefined): string {
  const text = (typed ?? '').trim();
  return text.length >= 2 ? text : '';
}

/** A found text in pieces, the searched words apart from what stands between them, so a row can mark what was found. */
export function markWords(text: string, query: string): { text: string; hit: boolean }[] {
  /* The longest word first: of "roos" and "ro" the whole word is the one to mark. */
  const words = searchWords(query).split(/\s+/).filter((word) => word.length >= 2).sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!text || !words.length) return text ? [{ text, hit: false }] : [];
  /* A split on one capturing group puts the matches at the odd places. */
  return text.split(new RegExp(`(${words.join('|')})`, 'giu')).map((piece, index) => ({ text: piece, hit: index % 2 === 1 })).filter((piece) => piece.text !== '');
}

/* ------------------------------------------------------------------ mail */

/**
 * The first words of a mail as a list row shows them after its subject. A subject the server made from those very
 * words (a first mail sent without one: its first line, after a greeting such as "Dag Lisa,") would stand there twice:
 * the words then go on after it. Any other start comes back as it is.
 */
export function snippetAfterSubject(subject: string | null | undefined, snippet: string | null | undefined): string {
  const text = (snippet ?? '').replace(/\s+/g, ' ').trim();
  const words = (subject ?? '').replace(/\s+/g, ' ').trim().replace(/[\s.…]+$/, '');
  if (!text || words.length < 4) return text;
  const found = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(text);
  if (!found) return text;
  const end = found.index + found[0].length;
  /* Whole words only, at the very start or after a greeting alone (the server's rule: a few words ending in a comma). */
  const before = text.slice(0, found.index).trim();
  const greeting = before.endsWith(',') && before.length <= 40 && before.split(' ').length <= 5;
  if ((before && !greeting) || /[\p{L}\p{N}]/u.test(text.charAt(end))) return text;
  return text.slice(end).replace(/^[\s.,;:!?…·\-–—]+/u, '');
}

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

/**
 * A name for one short line (a toast beside its button): whole up to `most` characters, else up to its last whole
 * word within them; an address keeps what stands before the @ ("rick.arends@…").
 */
export function shortName(name: string, most = 18): string {
  const text = name.replace(/\s+/g, ' ').trim();
  if (text.length <= most) return text;
  const at = text.indexOf('@');
  if (at > 0 && at < most && !text.includes(' ')) return `${text.slice(0, at + 1)}…`;
  const space = text.lastIndexOf(' ', most);
  return `${(space >= most / 2 ? text.slice(0, space) : text.slice(0, most)).replace(/[\s,;:.·\-–—/(&@]+$/u, '')}…`;
}

/** "3 gesprekken", "1 gesprek". */
export function countWords(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What stands between the words of a file name: a cut lands beside it, never inside a word when it can help it. */
const NAME_GAP = /[\s._-]/;

/**
 * A file name cut in the middle to at most `most` characters, its extension kept: "Offerte ENR-2026-0033 Crystal
 * Dome.pdf" → "Offerte ENR…Dome.pdf" (22). The start keeps most of the room; the end starts at a whole word.
 */
export function middleCut(name: string, most: number): string {
  const text = name.replace(/\s+/g, ' ').trim();
  if (text.length <= most) return text;
  const dot = text.lastIndexOf('.');
  const ext = dot > 0 && /^\.[\p{L}\p{N}]{1,5}$/u.test(text.slice(dot)) ? text.slice(dot) : '';
  const stem = text.slice(0, text.length - ext.length);
  const room = Math.max(2, most - ext.length - 1);
  const keep = Math.ceil(room * 0.7);
  const head = stem.slice(0, keep).replace(/[\s._-]+$/u, '');
  let tail = stem.slice(stem.length - (room - keep));
  /* An end that starts inside a word begins at the next word instead. */
  if (!NAME_GAP.test(stem.charAt(stem.length - tail.length - 1)) && !NAME_GAP.test(tail.charAt(0))) {
    const gap = tail.search(NAME_GAP);
    if (gap >= 0 && gap < tail.length - 1) tail = tail.slice(gap);
  }
  return `${head || stem.slice(0, keep)}…${tail.replace(/^[\s._-]+/u, '')}${ext}`;
}

/** The words a mail's signature starts with, at the start of a line (Dutch, English, French, German, Italian, Spanish, Portuguese). */
const SIGN_OFF = new RegExp('^(?:met vriendelijke groet(?:en)?|vriendelijke groeten|groeten|mvg|kind regards|best regards|regards|cordialement|bien à vous'
  + '|mit freundlichen grüßen|viele grüße|cordiali saluti|saluti|un saludo|saludos|atenciosamente)(?![\\p{L}\\p{N}])', 'iu');

/**
 * A plain-text mail apart from its signature: the signature runs from a line "-- ", or from a line that starts with
 * a sign-off ("Met vriendelijke groet", "Cordialement", "Kind regards") in the last 40 % of the text, to the end. The
 * text before it comes back without its trailing blank lines; null when there is no signature (or nothing before it).
 */
export function splitSignature(text: string): { body: string; signature: string } | null {
  const from = text.length * 0.6;
  for (let at = 0; at < text.length;) {
    const end = text.indexOf('\n', at);
    const lineEnd = end < 0 ? text.length : end;
    const line = text.slice(at, lineEnd);
    if (line.trimEnd() === '--' || (at >= from && SIGN_OFF.test(line.trimStart()))) {
      const body = text.slice(0, at).trimEnd();
      return body ? { body, signature: text.slice(at).trim() } : null;
    }
    at = lineEnd + 1;
  }
  return null;
}

/* restatesSubject(): a reply or forward mark in front of a subject (on text whose spaces are single), punctuation. */
const REPLY_MARK = /^(?:re|fw|fwd|aw|antw|tr|wg) ?: ?/;

/** Lower case, without the reply and forward marks in front, punctuation as spaces, one space between words. */
function plainLine(value: string): string {
  let text = value.toLowerCase().replace(/\s+/g, ' ').trim();
  for (let mark = REPLY_MARK.exec(text); mark; mark = REPLY_MARK.exec(text)) text = text.slice(mark[0].length);
  return text.replace(/\p{P}/gu, ' ').replace(/\s+/g, ' ').trim();
}

function sameLine(line: string, subject: string): boolean {
  return line === subject || (line.length >= 8 && subject.length >= 8 && Math.abs(line.length - subject.length) <= 12
    && (line.endsWith(subject) || subject.includes(line)));
}

/**
 * Whether the automatic Dutch line of a mail only says its subject again ("Schrijft over een levering: Carton abîmé
 * à la livraison" under that subject): the server's own rule (InboxChats.restates), for a server that does not apply
 * it yet. Also the part after a lead of at most six words and ": " counts.
 */
export function restatesSubject(summary: string | null | undefined, subject: string | null | undefined): boolean {
  if (!summary || subject === null || subject === undefined) return false;
  const about = plainLine(subject);
  if (sameLine(plainLine(summary), about)) return true;
  const colon = summary.indexOf(': ');
  if (colon < 0) return false;
  const lead = summary.slice(0, colon).replace(/\s+/g, ' ').trim();
  return (lead ? lead.split(' ').length : 0) <= 6 && sameLine(plainLine(summary.slice(colon + 2)), about);
}

/* ------------------------------------------------------------------ the ERP's moments */

/*
 * What the ERP did with a party, among the mails (Emre, 2026-12-07: "als wij factuur opsturen vanuit erp, of een
 * aanvraag komt, offerte enzo, ook gekoppeld worden hier in de CRM"). A moment says what happened in a few words,
 * names the document and its total, and opens where the ERP keeps it.
 */

const DOCUMENT_WORD: Readonly<Record<string, string>> = { OFFERTE: 'Offerte', FACTUUR: 'Factuur', CREDITNOTA: 'Creditnota' };
const TOPIC_WORD: Readonly<Record<string, string>> = {
  GENERAL: 'Algemene vraag', ORDER_DELIVERY: 'Bestelling en levering', PARTNERSHIP: 'Samenwerking',
};

/** The word for a document of the ERP: "Offerte", "Factuur", "Creditnota"; "Document" when the type is not known. */
export function documentWord(type: string | null | undefined): string {
  return DOCUMENT_WORD[type ?? ''] ?? 'Document';
}

/** What happened, in a few words: "Factuur verstuurd", "Aanvraag via de website", "Klant ging akkoord". */
export function momentTitle(moment: InboxMoment): string {
  const document = DOCUMENT_WORD[moment.documentType ?? ''] ?? 'Document';
  const lower = document.toLocaleLowerCase('nl');
  switch (moment.kind) {
    case 'REQUEST': return 'Aanvraag via de website';
    case 'ORDERED': return 'Bestelling via de website';
    case 'ORDER_CHANGED': return 'Klant wijzigde de bestelling';
    case 'IN_PROCESS': return 'Bestelling in verwerking';
    case 'SENT': return `${document} verstuurd`;
    case 'ISSUED': return `${document} uitgereikt`;
    case 'VIEWED': return `Klant bekeek de ${lower}`;
    case 'CHANGE_ASKED': return 'Klant vroeg een wijziging';
    case 'SIGNED': return 'Klant ging akkoord';
    case 'REJECTED': return moment.byCustomer ? `Klant wees de ${lower} af` : `${document} afgewezen`;
    case 'CANCELLED': return moment.byCustomer ? 'Klant annuleerde de bestelling' : `${document} geannuleerd`;
    case 'PAID': return moment.documentType === 'CREDITNOTA' ? 'Creditnota afgehandeld' : `${document} betaald`;
    case 'SHIPPED': return 'Goederen verzonden';
    case 'CONTACT': return 'Contactformulier';
  }
}

/** The glyph in a moment's round mark. */
export function momentIcon(moment: InboxMoment): string {
  switch (moment.kind) {
    case 'REQUEST': return 'globe';
    case 'ORDERED': case 'IN_PROCESS': return 'order';
    case 'ORDER_CHANGED': case 'CHANGE_ASKED': return 'pencil';
    case 'SENT': return 'send';
    case 'ISSUED': return 'receipt';
    case 'VIEWED': return 'eye';
    case 'SIGNED': return 'tick';
    case 'REJECTED': case 'CANCELLED': return 'close';
    case 'PAID': return 'bank';
    case 'SHIPPED': return 'truck';
    case 'CONTACT': return 'mail';
  }
}

/** The mark's colour: warm when the customer comes to us, accent for what we sent, green for good news, red for an end. */
export function momentTone(moment: InboxMoment): 'warm' | 'accent' | 'good' | 'bad' | 'quiet' {
  switch (moment.kind) {
    case 'REQUEST': case 'ORDERED': case 'ORDER_CHANGED': case 'CHANGE_ASKED': case 'CONTACT': return 'warm';
    case 'SENT': case 'SHIPPED': return 'accent';
    case 'SIGNED': case 'PAID': return 'good';
    case 'REJECTED': case 'CANCELLED': return 'bad';
    default: return 'quiet';
  }
}

const EURO = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });

/** "€ 4.505,69". */
export function euroWords(amount: number | null | undefined): string {
  return amount === null || amount === undefined || Number.isNaN(Number(amount)) ? '' : EURO.format(Number(amount));
}

/** The facts under the words: "ENR-2026-0002 · € 4.505,69"; for a contact form its topic and who wrote. */
export function momentFacts(moment: InboxMoment): string {
  if (moment.kind === 'CONTACT') {
    return [TOPIC_WORD[moment.summary ?? ''] ?? null, moment.actor ? `van ${moment.actor}` : null].filter(Boolean).join(' · ');
  }
  return [moment.documentNumber, euroWords(moment.amount)].filter(Boolean).join(' · ');
}

/** One more line where the ERP wrote it for people: who a document went to, what the customer wrote or changed. */
export function momentNote(moment: InboxMoment): string | null {
  if (moment.kind === 'CONTACT') return moment.excerpt;
  return moment.detail && moment.detail.trim() ? moment.detail.trim() : null;
}

/** Where the ERP keeps it: the document, or the contact form in Contactaanvragen. */
export function momentRoute(moment: InboxMoment): { path: string; query: Record<string, string> } | null {
  if (moment.documentId !== null) return { path: `/sales/${moment.documentId}`, query: {} };
  if (moment.inquiryId !== null) return { path: '/contactaanvragen', query: { open: String(moment.inquiryId) } };
  return null;
}
