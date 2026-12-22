import { splitClosing, typedUnder } from '../data/mail-closing';
import type { ChainPart, ChatKey, ChatMessage } from '../../../core/api/chat-api';
import type { InboxAttachment, InboxMoment, InboxNote, InboxTask } from '../../../core/api/inbox-api';
import { STATUS_LABEL } from '../../sales/quote-status';
import type { OutboxEntry, OutboxState } from '../data/mail-outbox';
import { NOTE_LABEL, firstName, taskWhen } from '../crm-model';
import { clockTime, dayOf, documentWord, euroWords, momentRoute, momentTitle, shiftDay, splitSignature, todayIso } from '../inbox-model';
import { greetingEnd, mailParts } from '../mail-words';

/*
 * The thread of a chat as the view draws it (round 9, web-architecture 4.3; be-contract 3.2). Pure: no Angular, no DOM.
 * `buildThread` turns the mails read in, the ERP's moments, notes, tasks and the chat's open sends into Brussels days
 * of items, oldest first. Every item has a stable key: a mail `x<id>`, or `c<clientId>` when the mail or the outbox
 * entry has one, so the optimistic bubble and the stored mail are the same DOM node.
 */

/** A stretch of text or a link. The clamp uses `soft` to identify a sign-off. All plain text uses the same ink. */
export interface TextPart { text: string; url: string | null; soft?: boolean }
/** One paragraph of a bubble (paragraphs stand 6 px apart; a single line break stays a line break). */
export type Paragraph = readonly TextPart[];

export type ThreadSide = 'ours' | 'theirs';

/** WhatsApp's reply quote (decision 5): the conversation's subject and the first words of the mail answered. */
export interface ReplyStrip {
  subject: string;
  words: string;
  /** The mail to reveal (and read in with `through` when it is not); null when the app does not have it. */
  target: number | null;
}

/** A mail the ERP sent with a document: a document tile in our bubble. */
export interface DocTile { id: number; title: string; status: string | null; amount: string }

interface Bubble {
  key: string;
  side: ThreadSide;
  /** Run position: the first and the last bubble of consecutive bubbles of one writer on one day. */
  first: boolean;
  last: boolean;
  /** Directly under an earlier-mail bubble of its own (2 apart). */
  carried: boolean;
}

export interface MailItem extends Bubble {
  signature?: string;
  kind: 'mail';
  mail: ChatMessage;
  thread: number;
  /** The writer's first name on the first bubble of a run, only where several people write; with its hue. */
  name: string | null;
  hue: number | null;
  subjectLine: string | null;
  reply: ReplyStrip | null;
  /** "aan jou, Rick en 2 anderen" when the mail went to more than one address; `toAll` lists them. */
  to: string | null;
  toAll: string | null;
  /** "Doorgestuurd door Anna" in place of words (a forward without a note). */
  forwardLine: string | null;
  /** A card instead of a bubble: a Meldingen mail, or a laid-out mail (both open the reader). */
  card: 'notice' | 'rich' | null;
  doc: DocTile | null;
  paragraphs: readonly Paragraph[];
  /** The plain own text (copy, the reader's fallback, labels). */
  text: string;
  /** More than about 60 lines: "Lees meer" opens the reader instead. */
  long: boolean;
  files: readonly InboxAttachment[];
  photos: readonly InboxAttachment[];
  time: string;
  /** The colleague who sent it from here, when it was not me. */
  by: string | null;
  spans: boolean;
  label: string;
}

export interface PendingItem extends Bubble {
  kind: 'pending';
  entry: OutboxEntry;
  state: OutboxState;
  paragraphs: readonly Paragraph[];
  text: string;
  fileNames: readonly string[];
  time: string;
  subjectLine: string | null;
  reply: ReplyStrip | null;
  label: string;
}

export interface EarlierItem extends Bubble {
  kind: 'earlier';
  caption: string;
  paragraphs: readonly Paragraph[];
  text: string;
  truncated: boolean;
}

export interface JumpItem {
  kind: 'jump';
  key: string;
  side: ThreadSide;
  text: string;
  chatKey: ChatKey;
  messageId: number;
}

export interface EventItem {
  kind: 'event';
  key: string;
  moment: InboxMoment;
  /** "Offerte ENR-2026-0412" in 600, then the rest of the words. */
  number: string | null;
  words: string;
  time: string;
  /** "Bekeken 11:40": what the ERP knows of the document since. */
  state: string | null;
  route: { path: string; query: Record<string, string> } | null;
  pdf: boolean;
}

export interface TaskItem {
  kind: 'task';
  key: string;
  task: InboxTask;
  when: string;
  done: boolean;
}

export interface NoteItem {
  kind: 'note';
  key: string;
  note: InboxNote;
  caption: string;
  paragraphs: readonly Paragraph[];
  time: string;
}

export interface UnreadItem {
  kind: 'unread';
  key: string;
  words: string;
}

export type ThreadItem = MailItem | PendingItem | EarlierItem | JumpItem | EventItem | TaskItem | NoteItem | UnreadItem;

export interface ThreadDay {
  /** The Brussels day, yyyy-MM-dd. */
  key: string;
  label: string;
  items: ThreadItem[];
}

export interface ThreadInput {
  chatKey: ChatKey;
  mails: readonly ChatMessage[];
  moments: readonly InboxMoment[];
  notes: readonly InboxNote[];
  tasks: readonly InboxTask[];
  pending: readonly OutboxEntry[];
  now: number;
  /** The first incoming mail that was unread when the chat opened, and how many from there on. */
  firstUnread: number | null;
  unreadCount: number;
  /** Older pages exist: notes and tasks from before the oldest mail wait for their page. */
  older: boolean;
  /** A Meldingen chat: every mail is a card. */
  notice: boolean;
  /** The signed-in user's display name (a colleague's name shows in our meta). */
  me: string | null;
  /** Our own addresses (mailboxes, send-as): "jou" in a recipients line. */
  ours: ReadonlySet<string>;
  /** The client id of a mail that came from a send of this device (the legacy transport's stored mail has none). */
  sentKeys: ReadonlyMap<number, string>;
  /** The Dutch text a bubble shows instead of its own (the translation), per mail. */
  dutch: (mail: ChatMessage) => string | null;
  /** The name of another chat, for a jump line. */
  nameOf: (key: ChatKey) => string | null;
  /** Only this conversation ("Toon alleen dit onderwerp"); null: all. */
  thread: number | null;
  /**
   * Whether a file is drawn as a picture (grid, gallery) or as a document tile: MailMedia.pictured, which follows the
   * server's thumbnails and a picture refused for good (a refused one becomes a tile). Without it: png, jpeg, gif, webp.
   */
  pictured?: (file: InboxAttachment) => boolean;
  /** Our mailboxes' signatures, each on one line (the list's): recognised under our own words, left out of a mail that only carries files. */
  signatures?: readonly string[];
  /**
   * The signature an open send will carry (its mailbox's, signature FULL), as written: the waiting bubble ends with it
   * as the stored one will. Null: none known.
   */
  signatureOf?: (entry: OutboxEntry) => string | null;
}

/** Issuing a document can accompany its mail. The backend already pairs each send event with its actual copy. */
const DOC_MOMENT_MS = 2 * 60_000;
/** A mail longer than this (characters, or line breaks) opens the reader instead of growing in place. */
const LONG_CHARS = 4000;
const LONG_LINES = 60;
/** The identity hues of the marks (the reference's eight). */
const HUES = [162, 24, 284, 206, 338, 46, 122, 250];
const URL_IN_TEXT = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;
const SAFE_PICTURE = /^image\/(png|jpeg|gif|webp)$/i;
const WEEKDAY_WORDS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MONTH_WORDS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const MONTH_SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** What the ERP knows of a document since it was sent, as one word (the sales statuses). */
const STATUS_WORD: Readonly<Record<string, string>> = {
  BEKEKEN: 'Bekeken', GEACCEPTEERD: 'Akkoord', AFGEWEZEN: 'Afgewezen', GEANNULEERD: 'Geannuleerd', VERLOPEN: 'Verlopen', BETAALD: 'Betaald',
  WIJZIGING_GEVRAAGD: 'Wijziging gevraagd',
};

/* ------------------------------------------------------------------ text */

/** Plain text with its web addresses as links. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), url: null });
    parts.push({ text: match[0], url: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), url: null });
  return parts;
}

/** Line breaks as \n, runs of blank lines as one, no blank at either end. */
export function calm(text: string | null | undefined): string {
  return (text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A text as paragraphs of linked parts. */
export function paragraphsOf(text: string): Paragraph[] {
  return text ? text.split(/\n\n/).map((block) => linkify(block)) : [];
}

/** A bubble's drawn paragraphs, by the writer's names, the signature under it and the text (a translation that streams in is a new text each time). */
const SHAPED = new Map<string, Paragraph[]>();

/**
 * A bubble's paragraphs: the text exactly as it left or arrived, line for line (enters-round 2026-12-15: nothing joined,
 * no comma added, nothing left out). `signature`: the signature OUR mail carried, drawn whole under the words after
 * `gap` (as the server sent it: body, blank line, signature). The sign-off at the end of the words (mail-words.ts
 * `mailParts`, the list's detectors) and that signature are marked `soft`: only the clamp reads the mark
 * (onlySignOffBeyond: a mail whose words fit is drawn whole, never clamped for its sign-off). Copy and labels keep the
 * text as written.
 */
export function bubbleParagraphs(text: string, names: readonly (string | null | undefined)[], signature: string | null = null, gap = '\n\n'): Paragraph[] {
  const key = `${signature ?? ''}\u0002${gap}\u0003${names.join('\u0001')}\u0000${text}`;
  const known = SHAPED.get(key);
  if (known) return known;
  const parts = mailParts(text, names);
  const words = text.trimEnd();
  let softFrom = parts?.signOff ? words.length - parts.signOff.length : Number.POSITIVE_INFINITY;
  let drawn = text;
  if (signature) {
    drawn = words ? words + gap : '';
    softFrom = Math.min(softFrom, drawn.length);
    drawn += signature;
  }
  const shaped: Paragraph[] = [];
  let at = 0;
  for (const block of drawn.split('\n\n')) {
    shaped.push(softened(linkify(block), at, softFrom));
    at += block.length + 2;
  }
  if (SHAPED.size >= 600) SHAPED.clear();
  SHAPED.set(key, shaped);
  return shaped;
}

/** The parts of a paragraph that starts at `start`: what lies from `softFrom` on is soft (a link there too). */
function softened(parts: readonly TextPart[], start: number, softFrom: number): TextPart[] {
  const out: TextPart[] = [];
  let at = start;
  for (const part of parts) {
    const end = at + part.text.length;
    if (end <= softFrom) out.push(part);
    else if (at >= softFrom || part.url) out.push({ ...part, soft: at >= softFrom || undefined });
    else {
      out.push({ text: part.text.slice(0, softFrom - at), url: null });
      out.push({ text: part.text.slice(softFrom - at), url: null, soft: true });
    }
    at = end;
  }
  return out;
}

/**
 * A typed text as the server will store it once sent (MailHtml.paragraphs, then its own reading of that html): blank
 * lines as one, spaces at a line's ends gone, runs of spaces as one. A waiting bubble is drawn as the sent one.
 */
export function asSent(text: string): string {
  return calm(text).split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n');
}

/**
 * The signature our stored mail carried and what stood between it and the words: the server's `signatureText` under
 * `ownText`, else one of our mailboxes' signatures found at the end of the words (`own`). The gap is read from the
 * sent text when it holds both (one line break or a blank line), else a blank line, as the server composes it.
 */
function sentSignature(mail: ChatMessage, text: string, own: number): { words: string; signature: string; gap: string } | null {
  if (own > 0) {
    const words = text.slice(0, own).trimEnd();
    return { words, signature: text.slice(own).trim(), gap: /\n[ \t]*\n/.test(text.slice(words.length, own)) ? '\n\n' : '\n' };
  }
  const signature = calm(mail.signatureText);
  if (!signature || text.endsWith(signature)) return null;
  const body = calm(mail.bodyText);
  const at = body.lastIndexOf(signature);
  const space = at > 0 ? body.slice(0, at).match(/\s*$/)?.[0] ?? '' : '';
  return { words: text, signature, gap: space && !/\n[ \t]*\n/.test(space) && space.includes('\n') ? '\n' : '\n\n' };
}

/** Our mailboxes' signatures as patterns (each on one line in the list's way: any line breaks between its words). */
const SIGNATURES = new Map<string, RegExp>();

/** Where one of our mailboxes' signatures ends the text (as the list's previews take it off); -1 when none does. */
export function signatureAt(text: string, signatures: readonly string[]): number {
  for (const signature of signatures) {
    let pattern = SIGNATURES.get(signature);
    if (!pattern) {
      const words = signature.trim().split(/\s+/).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (!words.length) continue;
      pattern = new RegExp(`(?:^|\\s)${words.join('\\s+')}\\s*$`, 'u');
      SIGNATURES.set(signature, pattern);
    }
    const found = pattern.exec(text);
    if (found) return text.length - found[0].trimStart().length;
  }
  return -1;
}

const OWN = new WeakMap<ChatMessage, { text: string; long: boolean; under: string }>();

/**
 * The words a bubble shows (be-contract 3.2): `ownText` (the server took off earlier mails, signature and footer), else
 * round 8's reading of `bodyText` (blank lines joined, the signature folded off), else the first words of a shell.
 * `under`: the end of that text when the server filed it with their signature (an order typed under the name).
 */
export function ownWords(mail: ChatMessage): { text: string; long: boolean; under: string } {
  const known = OWN.get(mail);
  if (known) return known;
  let text: string;
  const under = mail.direction === 'OUT' ? '' : typedUnder(calm(mail.signatureText));
  if (typeof mail.ownText === 'string') text = [calm(mail.ownText), under].filter(Boolean).join('\n\n');
  else if (mail.bodyLoaded && mail.bodyText) {
    const whole = calm(mail.bodyText);
    text = splitSignature(whole)?.body ?? whole;
  } else text = calm(mail.bodyText ?? mail.snippet);
  const words = { text, long: text.length > LONG_CHARS || (text.match(/\n/g)?.length ?? 0) > LONG_LINES, under };
  OWN.set(mail, words);
  return words;
}

/** The first sentence (or the first words) of a text, on one line: what a reply strip quotes. */
export function firstWords(text: string, most = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const end = flat.search(/[.!?](\s|$)/);
  const sentence = end > 0 && end < most ? flat.slice(0, end + 1) : flat;
  return sentence.length > most ? `${sentence.slice(0, most).replace(/\s+\S*$/, '')}…` : sentence;
}

/** Who may sign a mail: its writer; for ours, me or the colleague who sent it. */
function signersOf(mail: ChatMessage, me: string | null): (string | null | undefined)[] {
  return mail.direction === 'OUT' ? [me, mail.sentBy] : [mail.from.name];
}

/** What a reply strip quotes of a mail: its first sentence after the greeting ("Dag Emre," is not what was asked). */
function quoted(text: string, names: readonly (string | null | undefined)[]): string {
  const words = (mailParts(text, names)?.words ?? text).replace(/\s+/g, ' ').trim();
  return firstWords(words.slice(greetingEnd(words)));
}

/** A subject without "Re:", "Fwd:" and their kin. */
export function bareSubject(subject: string | null | undefined): string {
  return (subject ?? '').replace(/^\s*((re|fw|fwd|aw|wg|tr|antw|sv|rv|doorst\.?|ynt|ilt|İlt)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ days and times */

/** The day pill (reference 2.7): "vandaag", "gisteren", "maandag 7 december", another year with the year. */
export function dayPill(day: string, nowMs: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const today = todayIso(nowMs);
  if (day === today) return 'vandaag';
  if (day === shiftDay(today, -1)) return 'gisteren';
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))));
  const words = `${WEEKDAY_WORDS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH_WORDS[date.getUTCMonth()]}`;
  return day.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${day.slice(0, 4)}`;
}

/** "4 dec" (another year: "4 dec 2025") for an instant; '' without one. */
export function shortDate(at: string | null | undefined, nowMs: number): string {
  const day = dayOf(at);
  return day ? shortDay(day, nowMs) : '';
}

/** "4 dec" (another year: "4 dec 2025") for a day 'yyyy-MM-dd'. */
function shortDay(day: string, nowMs: number): string {
  const words = `${Number(day.slice(8, 10))} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]}`;
  return day.slice(0, 4) === todayIso(nowMs).slice(0, 4) ? words : `${words} ${day.slice(0, 4)}`;
}

/**
 * The months as mail clients write them in a quoted header, accents taken off, by their first three or four letters:
 * Dutch, English, French, German, Spanish, Italian, Portuguese and Turkish. "juin" and "juil" before "jun" and "jul".
 */
const MONTH_STEMS: readonly [string, number][] = [
  ['juin', 6], ['juil', 7], ['jan', 1], ['gen', 1], ['ene', 1], ['oca', 1], ['feb', 2], ['fev', 2], ['sub', 2], ['maa', 3], ['mrt', 3], ['mar', 3],
  ['apr', 4], ['avr', 4], ['abr', 4], ['nis', 4], ['mei', 5], ['may', 5], ['mai', 5], ['mag', 5], ['jun', 6], ['giu', 6], ['haz', 6], ['jul', 7],
  ['lug', 7], ['tem', 7], ['aug', 8], ['aou', 8], ['ago', 8], ['agu', 8], ['sep', 9], ['set', 9], ['eyl', 9], ['okt', 10], ['oct', 10],
  ['ott', 10], ['out', 10], ['eki', 10], ['nov', 11], ['kas', 11], ['dec', 12], ['dez', 12], ['dic', 12], ['ara', 12],
];

/**
 * The day a quoted header names ("Wed, Dec 2, 2026 at 9:40 AM", "zaterdag 5 december 2026 10:12", "8 dec 2026 om
 * 10:12", "mer. 2 déc. 2026 à 09:40", "Mi., 2. Dez. 2026 um 09:40", "2026年12月2日", "02/12/2026"), as 'yyyy-MM-dd';
 * null when it names none. The clock is never read: only the day is shown (24-hour rule, no AM/PM on a Dutch screen).
 * A header without a year is of this year, or of the last one when the day is still to come.
 */
export function dayInText(text: string | null | undefined, nowMs: number): string | null {
  if (!text) return null;
  const flat = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\d{1,2}\s*[:：h]\s*\d{2}(\s*[:：]\s*\d{2})?/g, ' ');
  const today = todayIso(nowMs);
  const valid = (year: number, month: number, date: number): string | null => {
    const at = new Date(Date.UTC(year, month - 1, date));
    if (month < 1 || month > 12 || date < 1 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== date) return null;
    return at.toISOString().slice(0, 10);
  };
  const cjk = /(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]/.exec(text);
  if (cjk) return valid(+cjk[1], +cjk[2], +cjk[3]);
  const iso = /(?:^|\D)((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(flat);
  if (iso) return valid(+iso[1], +iso[2], +iso[3]);
  const numeric = /(?:^|\D)(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)?\d{2})(?!\d)/.exec(flat);
  if (numeric) {
    const first = +numeric[1];
    const second = +numeric[2];
    const year = numeric[3].length === 2 ? 2000 + +numeric[3] : +numeric[3];
    /* Day first (as Europe writes it), unless only the other reading is a date or a 12-hour clock says it is American. */
    const american = second > 12 || (first <= 12 && /\d\s*[ap]\.?m\b/i.test(text));
    return american ? valid(year, first, second) : valid(year, second, first);
  }
  const tokens = flat.match(/[a-z]+|\d+/g) ?? [];
  const yearAt = tokens.findIndex((token) => /^(19|20)\d{2}$/.test(token));
  let monthAt = -1;
  let month = 0;
  tokens.forEach((token, at) => {
    const stem = token.length >= 3 ? MONTH_STEMS.find(([start]) => token.startsWith(start)) : undefined;
    /* Several month-like words ("mar." is Tuesday in French): the one nearest the year, else the last. */
    if (stem && (monthAt < 0 || yearAt < 0 || Math.abs(at - yearAt) <= Math.abs(monthAt - yearAt))) {
      monthAt = at;
      month = stem[1];
    }
  });
  if (monthAt < 0) return null;
  const number = (at: number): number => (at >= 0 && at !== yearAt && /^\d{1,2}$/.test(tokens[at] ?? '') ? +tokens[at] : 0);
  const date = number(monthAt - 1) || number(monthAt + 1) || (tokens[monthAt - 1] === 'de' ? number(monthAt - 2) : 0);
  if (!date) return null;
  if (yearAt >= 0) return valid(+tokens[yearAt], month, date);
  const thisYear = Number(today.slice(0, 4));
  const day = valid(thisYear, month, date);
  return day && day > today ? valid(thisYear - 1, month, date) : day;
}

/** When an earlier mail was sent, as "2 dec" (another year: "2 dec 2025"): from `sentAt`, else from the header's words; '' when unknown. */
export function partDay(part: Pick<ChainPart, 'sentAt' | 'sentText'>, nowMs: number): string {
  if (part.sentAt) return shortDate(part.sentAt, nowMs);
  const day = dayInText(part.sentText, nowMs);
  return day ? shortDay(day, nowMs) : '';
}

/** One of the eight identity hues for a person: the same person always the same colour. */
export function hueOf(key: string): number {
  let hash = 0;
  for (const char of key.trim().toLocaleLowerCase('nl')) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return HUES[hash % HUES.length];
}

/* ------------------------------------------------------------------ the parts of a mail */

/** Who wrote a mail, as one person: their name (one person may write from two addresses), else their address. */
export function personOf(mail: Pick<ChatMessage, 'from'>): string {
  return (mail.from.name || mail.from.email || '').trim().toLowerCase();
}

/** Pictures the app may draw (`pictured`, else png, jpeg, gif, webp) and the other files, signature pictures left out. */
export function filesOf(mail: ChatMessage, without: string | null = null, pictured?: (file: InboxAttachment) => boolean): { photos: InboxAttachment[]; files: InboxAttachment[] } {
  const photos: InboxAttachment[] = [];
  const files: InboxAttachment[] = [];
  for (const file of mail.attachments ?? []) {
    if (file.inline) continue;
    if (without && file.fileName.toLocaleLowerCase('en') === without) continue;
    ((pictured ? pictured(file) : SAFE_PICTURE.test(file.mimeType)) ? photos : files).push(file);
  }
  return { photos, files };
}

/** "aan jou, Rick en 2 anderen" / "aan Ines, cc Rick": only when a mail went to more than one address. */
function toLines(mail: ChatMessage, ours: ReadonlySet<string>): { short: string; all: string } | null {
  const to = mail.to ?? [];
  const cc = mail.cc ?? [];
  if (to.length + cc.length < 2) return null;
  const name = (address: { name: string | null; email: string }): string => (ours.has((address.email ?? '').toLowerCase()) ? 'jou'
    : firstName(address.name) || address.name || address.email);
  const list = (people: typeof to, most: number): string => {
    const names = people.slice(0, most).map(name);
    const rest = people.length - names.length;
    return rest > 0 ? `${names.join(', ')} en ${rest} ${rest === 1 ? 'ander' : 'anderen'}` : names.join(', ');
  };
  const full = (people: typeof to): string => people.map((address) => (address.name ? `${address.name} <${address.email}>` : address.email)).join(', ');
  return {
    short: `aan ${to.length ? list(to, 2) : '–'}${cc.length ? `, cc ${list(cc, 1)}` : ''}`,
    all: `aan ${full(to)}${cc.length ? ` · cc ${full(cc)}` : ''}`,
  };
}

/**
 * The server can omit a sent moment when the mail itself is in the chat. A subject or file name
 * gives a hint only. It must never provide an ERP id, number, status or amount.
 */
export function documentHint(name: string | null | undefined): string | null {
  const text = (name ?? '').replace(/[_-]/g, ' ');
  if (/\b(credit ?nota|credit ?note|avoir|gutschrift|nota di credito|nota de cr[eé]dito)\b/i.test(text)) return 'Mogelijke creditnota';
  if (/\b(factuur|invoice|facture|rechnung|fattura|factura)\b/i.test(text)) return 'Mogelijke factuur';
  if (/\b(offerte|quotation|quote|devis|offre|angebot|preventivo|presupuesto|oferta)\b/i.test(text)) return 'Mogelijke offerte';
  return null;
}

function hasSalesLink(mail: ChatMessage): mail is ChatMessage & { erpDocumentId: number } {
  return mail.direction === 'OUT' && mail.erpDocumentId != null && Number.isSafeInteger(mail.erpDocumentId) && mail.erpDocumentId > 0;
}

/** Match only the ERP's own id. Never borrow details from a different document in the same conversation. */
function docTile(mail: ChatMessage & { erpDocumentId: number }, moments: readonly InboxMoment[]): DocTile {
  const sentNumber = mail.erpDocumentNumber?.trim();
  const same = moments.filter((moment) => moment.documentId === mail.erpDocumentId
    && (!sentNumber || !moment.documentNumber?.trim() || moment.documentNumber.trim() === sentNumber))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const typed = same.find((moment) => moment.documentType)?.documentType;
  const number = sentNumber || same.find((moment) => moment.documentNumber?.trim())?.documentNumber?.trim();
  const kind = typed ? documentWord(typed) : documentHint(mail.subject) ?? 'Document';
  const latest = same[0]?.documentStatus;
  const status = latest && Object.hasOwn(STATUS_LABEL, latest) ? STATUS_LABEL[latest as keyof typeof STATUS_LABEL] : null;
  const amount = euroWords(same.find((moment) => moment.amount != null)?.amount);
  return { id: mail.erpDocumentId, title: number ? `${kind} ${number}` : kind, status, amount };
}

/** A laid-out mail that does not survive as text (round 8's sign: a table in a mail the ERP or a machine wrote). */
function richOf(mail: ChatMessage, automatic: boolean): boolean {
  if (typeof mail.rich === 'boolean') return mail.rich;
  return (automatic || mail.automated === true) && !!mail.bodyHtml && /<table\b/i.test(mail.bodyHtml);
}

/** Whether a subject is only the mail's own first words (the server made it from the text): its line would say the same twice. */
function opensWith(subject: string, text: string): boolean {
  const flat = (value: string): string => value.toLowerCase().replace(/\s+/g, ' ').trim();
  const wanted = flat(subject).replace(/[\s.…]+$/, '');
  if (wanted.length < 12) return false;
  const at = flat(text).indexOf(wanted);
  return at >= 0 && at <= 40;
}

/** "Eerder bericht · Tom Verhoeven, 4 dec" / "Doorgestuurd · van Lily Chen, 3 dec"; what the mail does not say is left out. */
function earlierCaption(part: ChainPart, nowMs: number): string {
  const who = part.from?.name || part.from?.email || '';
  const said = [part.kind === 'FORWARD' && who ? `van ${who}` : who, partDay(part, nowMs)].filter(Boolean).join(', ');
  return `${part.kind === 'FORWARD' ? 'Doorgestuurd' : 'Eerder bericht'}${said ? ` · ${said}` : ''}`;
}

/* ------------------------------------------------------------------ the thread */

interface Entry {
  at: number;
  order: number;
  mail?: ChatMessage;
  moment?: InboxMoment;
  note?: InboxNote;
  task?: InboxTask;
  pending?: OutboxEntry;
}

/**
 * The days of a chat (web-architecture 4.3). Rules kept from round 8: one stable time order (a mail before a moment
 * of the same instant), notes and tasks from before the oldest mail wait for their page, a moment that a mail already
 * tells is not drawn (`told`). New: runs with one tail, the subject line and the reply strip (decision 5), earlier
 * mails apart (decision 10), the open sends as our bubbles.
 */
export function buildThread(input: ThreadInput): ThreadDay[] {
  const { now, chatKey } = input;
  const only = input.thread;
  const mails = only === null ? input.mails : input.mails.filter((mail) => mail.threadId === only);
  const byId = new Map(input.mails.map((mail) => [mail.id, mail]));
  /* An open send whose stored mail is on the page is that mail: only the mail is drawn. */
  const stored = new Set<string>();
  for (const mail of input.mails) {
    const client = mail.clientId ?? input.sentKeys.get(mail.id);
    if (client) stored.add(client);
  }
  const pending = only === null ? input.pending.filter((entry) => !stored.has(entry.clientId))
    : input.pending.filter((entry) => !stored.has(entry.clientId) && entry.input.threadId === only);
  const from = input.older && mails.length ? Date.parse(mails[0].sentAt) || 0 : Number.NEGATIVE_INFINITY;
  const sentDocs = input.mails.filter(hasSalesLink);
  const told = (moment: InboxMoment): boolean => moment.kind === 'ISSUED'
    && moment.documentId !== null && sentDocs.some((mail) => mail.erpDocumentId === moment.documentId
      && Math.abs((Date.parse(mail.sentAt) || 0) - (Date.parse(moment.at) || 0)) <= DOC_MOMENT_MS);
  /* A view of a document that was sent folds into the capsule of that send ("Bekeken 11:40"). */
  const sentAt = new Map<number, number>();
  for (const moment of input.moments) {
    if ((moment.kind === 'SENT' || moment.kind === 'ISSUED') && moment.documentId !== null && !sentAt.has(moment.documentId)) sentAt.set(moment.documentId, Date.parse(moment.at) || 0);
  }
  const viewed = new Map<number, string>();
  for (const moment of input.moments) {
    if (moment.kind !== 'VIEWED' || moment.documentId === null) continue;
    const sent = sentAt.get(moment.documentId);
    if (sent !== undefined && (Date.parse(moment.at) || 0) >= sent) viewed.set(moment.documentId, moment.at);
  }
  const later = (moment: InboxMoment): boolean => input.moments.some((other) => other !== moment && other.documentId === moment.documentId
    && other.kind !== 'VIEWED' && (Date.parse(other.at) || 0) > (Date.parse(moment.at) || 0));

  const entries: Entry[] = [];
  let order = 0;
  for (const mail of mails) entries.push({ at: Date.parse(mail.sentAt) || 0, order: order++, mail });
  if (only === null) {
    for (const moment of input.moments) {
      if (told(moment)) continue;
      if (moment.kind === 'VIEWED' && moment.documentId !== null && viewed.get(moment.documentId) === moment.at) continue;
      const at = Date.parse(moment.at) || 0;
      if (at >= from) entries.push({ at, order: order++, moment });
    }
  }
  for (const note of input.notes) {
    const at = Date.parse(note.at) || 0;
    if (at >= from && (only === null || note.threadId === only)) entries.push({ at, order: order++, note });
  }
  for (const task of input.tasks) {
    const at = Date.parse(task.createdAt) || 0;
    if (at >= from && (only === null || task.threadId === only)) entries.push({ at, order: order++, task });
  }
  /* Open sends stand after the mails, oldest first (be-contract 4.6), whatever the clocks say. */
  const lastAt = entries.reduce((most, entry) => Math.max(most, entry.at), Number.NEGATIVE_INFINITY);
  for (const entry of pending) entries.push({ at: Math.max(entry.createdAt, lastAt), order: order++, pending: entry });
  entries.sort((a, b) => a.at - b.at || a.order - b.order);

  const writers = new Set(mails.filter((mail) => mail.direction === 'IN').map(personOf));
  const named = input.notice || writers.size > 1;
  const days: ThreadDay[] = [];
  let day: ThreadDay | null = null;
  /* The bubble directly above, for runs: anything else (a capsule, a pill, the marker, a new day) ends a run. */
  let above: { kind: 'mail' | 'pending' | 'earlier' | 'note'; thread: number | null; side: ThreadSide; who: string } | null = null;
  /* The conversation of the last bubble, for the reply strip: capsules and pills do not count, a note belongs to none. */
  let lastThread: number | null | undefined;
  let previousSubject: string | null = null;
  const seenThread = new Set<number>();

  const open = (at: string | number): ThreadDay => {
    const key = dayOf(typeof at === 'number' ? new Date(at).toISOString() : at);
    if (!day || day.key !== key) {
      day = { key, label: dayPill(key, now), items: [] };
      days.push(day);
      above = null;
    }
    return day;
  };

  for (const entry of entries) {
    if (entry.moment) {
      const moment = entry.moment;
      const target = open(moment.at);
      const document = documentWord(moment.documentType);
      const number = moment.documentNumber ? `${document} ${moment.documentNumber}` : null;
      const title = momentTitle(moment);
      /* "Offerte verstuurd" with the number: "Offerte ENR-2026-0412" in 600, then "verstuurd · € 1.284,00". */
      const rest = number && title.startsWith(document) ? title.slice(document.length).trim() : number ? `· ${title}` : title;
      const view = moment.documentId !== null ? viewed.get(moment.documentId) : undefined;
      const status = moment.documentStatus ? STATUS_WORD[moment.documentStatus] : undefined;
      const state = view ? `Bekeken ${clockTime(view)}` : (moment.kind === 'SENT' || moment.kind === 'ISSUED') && status && !later(moment) ? status : null;
      const recipient = moment.kind === 'SENT' && moment.detail?.startsWith('Naar ') ? moment.detail : null;
      target.items.push({
        kind: 'event', key: 'm' + moment.key, moment, number, words: [rest, recipient, euroWords(moment.amount)].filter(Boolean).join(' · '), time: clockTime(moment.at),
        state, route: momentRoute(moment), pdf: moment.documentId !== null,
      });
      above = null;
      continue;
    }
    if (entry.task) {
      const task = entry.task;
      const target = open(task.createdAt);
      target.items.push({ kind: 'task', key: 'k' + task.id, task, when: task.doneAt ? '' : taskWhen(task, now), done: task.doneAt !== null });
      above = null;
      continue;
    }
    if (entry.note) {
      const note = entry.note;
      const target = open(note.at);
      const writer = !note.mine && note.by && note.by !== input.me ? ` · ${note.by}` : '';
      target.items.push({ kind: 'note', key: 'n' + note.id, note, caption: `${NOTE_LABEL[note.kind]}${writer}`, paragraphs: paragraphsOf(calm(note.body)), time: clockTime(note.at) });
      above = { kind: 'note', thread: null, side: 'ours', who: '\u0000note' };
      lastThread = null;
      continue;
    }
    if (entry.pending) {
      const pend = entry.pending;
      const target = open(entry.at);
      const text = calm(pend.body);
      const thread = pend.input.threadId ?? null;
      const answered = pend.input.replyToMessageId ? byId.get(pend.input.replyToMessageId) ?? null : null;
      const reply: ReplyStrip | null = answered && lastThread !== undefined && lastThread !== answered.threadId
        ? { subject: bareSubject(answered.subject) || '(geen onderwerp)', words: quoted(ownWords(answered).text, signersOf(answered, input.me)), target: answered.id } : null;
      const item: PendingItem = {
        kind: 'pending', key: 'c' + pend.clientId, side: 'ours', first: true, last: true, carried: false, entry: pend, state: pend.state,
        /* Drawn as the stored mail will be (the same node, `c<clientId>`): the words as they will leave, a blank line
           and the whole signature it will carry. */
        paragraphs: text ? bubbleParagraphs(asSent(text), [input.me], calm(input.signatureOf?.(pend)) || null) : [], text, fileNames: pend.fileNames, time: clockTime(new Date(pend.createdAt).toISOString()),
        /* A forward on its way (4.15) names what it passes on; the server's stored mail then shows it as its chain. */
        subjectLine: pend.input.forwardOfMessageId ? `Doorgestuurd · ${pend.input.forwardSubject || 'bericht'}` : thread === null && pend.subject ? pend.subject : null,
        reply, label: '',
      };
      item.label = `Jij, ${item.time}, ${stateWords(pend.state)}: ${item.subjectLine && pend.input.forwardOfMessageId ? item.subjectLine + '. ' : ''}${text || pend.fileNames.join(', ')}`;
      join(target, item, above, 'ours', '\u0000us');
      target.items.push(item);
      above = { kind: 'pending', thread, side: 'ours', who: '\u0000us' };
      lastThread = thread;
      continue;
    }
    const mail = entry.mail!;
    const target = open(mail.sentAt);
    const side: ThreadSide = mail.direction === 'OUT' ? 'ours' : 'theirs';
    const who = side === 'ours' ? '\u0000us' : personOf(mail);
    const words = ownWords(mail);
    const reading = input.dutch(mail);
    /* The server translates its `ownText` only: what was typed under the signature stands below it as written. */
    const dutch = reading && words.under ? `${reading}\n\n${words.under}` : reading;
    /* Who may sign it (a bare first name at the end is a sign-off): the writer; for ours, me or the colleague who sent it. */
    const signers = signersOf(mail, input.me);
    const doc = hasSalesLink(mail) ? docTile(mail, input.moments) : null;
    // The ERP link opens the current record. The original attachment remains independently downloadable.
    const { photos, files } = filesOf(mail, null, input.pictured);
    /* Our mailbox's signature under our own words is soft too; a mail of files with only that signature shows no words. */
    const own = side === 'ours' && dutch === null ? signatureAt(words.text, input.signatures ?? []) : -1;
    const filesOnly = own === 0 && (files.length > 0 || photos.length > 0 || !!doc);
    /* The greeting and sign-off markers also apply to translations. Copy and the label keep the text whole. */
    /* Ours: drawn exactly as it left, the whole signature it carried included (the server's signatureText, else the
       one found under the words). Theirs: their own lines; a separated signature block folds away (splitClosing). */
    const signed = side === 'ours' && dutch === null ? sentSignature(mail, words.text, own) : null;
    const trimmed = side !== 'ours' && dutch === null ? splitClosing(words.text) : { body: signed ? signed.words : words.text };
    const shown = dutch !== null ? { text: dutch, paragraphs: bubbleParagraphs(calm(dutch), signers) }
      : { text: words.text, paragraphs: filesOnly || !trimmed.body ? [] : bubbleParagraphs(trimmed.body, signers, signed?.signature ?? null, signed?.gap) };
    const card = input.notice ? 'notice' : !doc && richOf(mail, false) ? 'rich' : null;
    const chain = mail.chainState === 'SPLIT' ? (mail.chain ?? []) : [];
    const client = mail.clientId ?? input.sentKeys.get(mail.id) ?? null;
    const key = client ? 'c' + client : 'x' + mail.id;

    /* Earlier mails carried inside this one (decision 10), oldest first, directly above it. */
    let carried = false;
    let earlierDrawn = false;
    if (!card) {
      const parts = [...chain].sort((a, b) => b.index - a.index);
      for (const part of parts) {
        if (part.repeat) continue;
        if (part.messageId !== null && part.messageId !== undefined) {
          if (part.chatKey === chatKey || !part.chatKey || part.index !== 0) continue;
          const ourPart = !!part.from?.email && input.ours.has(part.from.email.toLowerCase());
          const other = input.nameOf(part.chatKey);
          const whom = ourPart ? `aan ${other || part.chatKey.replace(/^e-/, '')}` : `van ${part.from?.name || part.from?.email || other || part.chatKey.replace(/^e-/, '')}`;
          const when = partDay(part, now);
          target.items.push({ kind: 'jump', key: `j${mail.id}`, side, text: `Antwoord op bericht ${whom}${when ? ` · ${when}` : ''}`, chatKey: part.chatKey, messageId: part.messageId });
          above = null;
          continue;
        }
        const text = calm(part.text);
        const earlier: EarlierItem = {
          kind: 'earlier', key: `e${mail.id}-${part.index}`, side, first: true, last: true, carried, caption: earlierCaption(part, now),
          paragraphs: paragraphsOf(text), text, truncated: part.truncated,
        };
        target.items.push(earlier);
        carried = true;
        earlierDrawn ||= part.index === 0;
        above = { kind: 'earlier', thread: mail.threadId, side, who: '\u0000earlier' };
        lastThread = mail.threadId;
      }
    }

    /* The bold first line: the server's (null draws none); round 8: the first mail of its conversation here, when its subject says more. */
    let subjectLine: string | null;
    if (mail.subjectLine !== undefined) {
      subjectLine = mail.subjectLine?.trim() || null;
    } else {
      subjectLine = null;
      if (!seenThread.has(mail.threadId)) {
        const subject = bareSubject(mail.subject);
        if (subject && subject !== '(geen onderwerp)' && subject.toLowerCase() !== (previousSubject ?? '').toLowerCase() && !opensWith(subject, words.text)) subjectLine = subject;
      }
    }
    seenThread.add(mail.threadId);
    previousSubject = bareSubject(mail.subject);

    /* The reply strip: what this mail answers, when the bubble above belongs to another conversation. */
    let reply: ReplyStrip | null = null;
    if (!card && !earlierDrawn && !subjectLine) {
      const first = chain.find((part) => part.index === 0) ?? null;
      let answered: ChatMessage | null = mail.inReplyToId ? byId.get(mail.inReplyToId) ?? null : null;
      if (!answered && first?.messageId && first.chatKey === chatKey) answered = byId.get(first.messageId) ?? null;
      if (!answered && mail.inReplyToId === undefined && !mail.chainState) {
        /* Round 8: the mail before it in the same conversation. */
        for (let at = input.mails.indexOf(mail) - 1; at >= 0; at--) if (input.mails[at].threadId === mail.threadId) { answered = input.mails[at]; break; }
      }
      const inOtherChat = !!first?.messageId && !!first.chatKey && first.chatKey !== chatKey;
      /* At the top of what is read in nothing is known above it: no strip (it would come and go with the older page). */
      const strip = lastThread !== undefined && lastThread !== mail.threadId;
      if (strip && !inOtherChat) {
        if (answered) reply = { subject: bareSubject(answered.subject || mail.subject) || '(geen onderwerp)', words: quoted(ownWords(answered).text, signersOf(answered, input.me)), target: answered.id };
        else if (first && first.messageId && first.chatKey === chatKey) reply = { subject: bareSubject(first.subject || mail.subject) || '(geen onderwerp)', words: quoted(calm(first.text), [first.from?.name]), target: first.messageId };
        else if (mail.inReplyToId) reply = { subject: bareSubject(mail.subject) || '(geen onderwerp)', words: 'Eerder bericht', target: mail.inReplyToId };
      }
    }

    const forward = typeof mail.ownText === 'string' && mail.ownText.trim() === '' && chain[0]?.kind === 'FORWARD'
      ? `Doorgestuurd door ${firstName(mail.from.name) || mail.from.name || mail.from.email}` : null;
    const to = toLines(mail, input.ours);
    const by = side === 'ours' && mail.sentBy && mail.sentBy !== input.me ? mail.sentBy : null;
    const time = clockTime(mail.sentAt);
    const writer = side === 'ours' ? 'Jij' : firstName(mail.from.name) || mail.from.name || mail.from.email;
    const item: MailItem = {
      kind: 'mail', key, side, first: true, last: true, carried, mail, thread: mail.threadId, name: null, hue: null, subjectLine, reply,
      to: to?.short ?? null, toAll: to?.all ?? null, forwardLine: forward, card, doc,
      paragraphs: forward ? [] : shown.paragraphs, text: shown.text, signature: trimmed.signature, long: words.long, files, photos, time, by, spans: mail.spansChats === true,
      label: `${writer}, ${time}${side === 'ours' ? ', verstuurd' : ''}: ${forward ?? (subjectLine ? `${subjectLine}. ` : '') + ((filesOnly ? '' : shown.text) || files.map((file) => file.fileName).join(', ') || photos.map((file) => file.fileName).join(', '))}`.slice(0, 600),
    };
    if (card) {
      target.items.push(item);
      above = null;
      lastThread = mail.threadId;
      continue;
    }
    join(target, item, carried ? null : above, side, who);
    if (side === 'theirs' && named && item.first) {
      item.name = firstName(mail.from.name) || mail.from.name || mail.from.email;
      item.hue = hueOf(mail.from.email || mail.from.name || '');
    }
    target.items.push(item);
    above = { kind: 'mail', thread: mail.threadId, side, who };
    lastThread = mail.threadId;
  }

  /* The unread marker above the first incoming mail that was unread when the chat opened (only with something older above it). */
  if (input.firstUnread !== null && input.unreadCount > 0) {
    for (const each of days) {
      const at = each.items.findIndex((item) => item.kind === 'mail' && item.mail.id === input.firstUnread);
      if (at < 0) continue;
      /* Earlier bubbles and the jump line carried by that mail belong under the marker too. */
      let start = at;
      while (start > 0 && (each.items[start - 1].kind === 'earlier' || each.items[start - 1].key === `j${input.firstUnread}`)) start--;
      const words = input.unreadCount === 1 ? '1 ongelezen bericht' : `${input.unreadCount} ongelezen berichten`;
      each.items.splice(start, 0, { kind: 'unread', key: 'unread', words });
      /* The marker ends a run: the bubble above it ends its run (its tail), the bubble under it starts one (its name). */
      const prev = each.items[start - 1];
      if (prev && (prev.kind === 'mail' || prev.kind === 'pending')) prev.last = true;
      const next = each.items[start + 1];
      if (next && (next.kind === 'mail' || next.kind === 'pending' || next.kind === 'earlier')) next.first = true;
      if (next?.kind === 'mail' && next.side === 'theirs' && named && !next.card && !next.name) {
        next.name = firstName(next.mail.from.name) || next.mail.from.name || next.mail.from.email;
        next.hue = hueOf(next.mail.from.email || next.mail.from.name || '');
      }
      break;
    }
  }
  return days;
}

/** A bubble joins the run of the bubble above when the same writer wrote both and nothing stands between them. */
function join(day: ThreadDay, item: MailItem | PendingItem, above: { kind: string; side: ThreadSide; who: string } | null, side: ThreadSide, who: string): void {
  const prev = day.items.at(-1);
  if (!above || !prev || (prev.kind !== 'mail' && prev.kind !== 'pending') || prev.side !== side || above.who !== who || (prev.kind === 'mail' && prev.card)) return;
  prev.last = false;
  item.first = false;
}

/** "verstuurd", "wordt verstuurd", "niet verzonden", "mogelijk toch vertrokken": a send's state in words (assistive technology). */
export function stateWords(state: OutboxState): string {
  switch (state) {
    case 'HELD': return 'wacht nog';
    case 'SENDING': return 'wordt verstuurd';
    case 'SENT': return 'verstuurd';
    case 'FAILED': return 'niet verzonden';
    case 'MAYBE_SENT': return 'mogelijk toch vertrokken';
  }
}

/** All items of the days, in order (the scroller's anchors, the opening rules). */
export function itemsOf(days: readonly ThreadDay[]): ThreadItem[] {
  return days.flatMap((day) => day.items);
}
