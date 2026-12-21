import { splitClosing } from '../data/mail-closing';
import { badge } from './mail-priority';
import type { ChatFilter, ChatHit, ChatKey, ChatPending, ChatRow } from '../../../core/api/chat-api';
import { initials, markWords, snippetAfterSubject } from '../inbox-model';
import { greetingEnd, signOffAt } from '../mail-words';
import { brusselsClock, chatTime, reminderWords } from '../ui/mail-kit';

/* The time words live in the kit (ui/mail-kit.ts): the list, Relaties and the card say the same. */
export { brusselsClock, chatTime, reminderWords };

/*
 * The chat list's view-models (round 9, web-architecture 6.2-6.4): pure functions, no Angular. A row is printed from a
 * plain RowView that is made once per server row object and day; the template has no method calls and no Intl work.
 */

/** The mark before the preview words (decision 3): at most one. */
export type RowLead = '' | 'tick' | 'clock' | 'failed' | 'amber' | 'draft' | 'clip' | 'cc';
/** The time's colour: the accent for unread mail, amber for a person's mail that waited over 48 hours on us. */
export type RowTone = '' | 'unread' | 'late';

export interface RowView {
  key: ChatKey;
  /** The chat's address (a plain link: a middle click opens it in a tab; a plain click is the list's own navigation). */
  href: string;
  name: string;
  /** The mark: letters on the relation's hue; a supplier's is a rounded square; automatic mail a neutral glyph. */
  initials: string;
  hue: number;
  square: boolean;
  plain: boolean;
  glyph: '' | 'bell' | 'settings';
  time: string;
  timeTone: RowTone;
  lead: RowLead;
  /** The words after the lead (one piece of text; the row clamps it to two lines, one in compact). */
  preview: string;
  topic: string;
  badge: ReturnType<typeof badge>;
  /** A Meldingen row: the subject as line 1 (ink2), the first words as line 2. Empty for a chat with people. */
  subject: string;
  /** A chat of Meldingen on the Meldingen screen: its unread marks are grey, not the accent (automatic mail waits calmly). */
  notice: boolean;
  unread: number;
  /** The accent count: '' without unread mail, '99+' above 99. */
  countText: string;
  /**
   * Turns over each time the count's figure changes on a row that keeps its count: the template swaps the count's
   * animation name with it, which plays the pop again on the same element (6.11), without re-creating it.
   */
  pop: boolean;
  /** "morgen", "ma 14 dec": the day a reminder brings the chat back (where the count stands when there is none). */
  reminder: string;
  /** Pinned for the team (6.13): a small pin where the count would stand. */
  pinned: boolean;
  /** The chat open beside the list (two panes): the soft-accent tint. */
  current: boolean;
  /** The row right above the open one: its hairline gives way to the tint (no :has() in the stylesheet). */
  beforeCurrent: boolean;
  /** "Afgehandeld" where the list holds the others too (search, beside its open chat). */
  archivedWord: string;
  /** The row's one accessible name. */
  label: string;
}

/** What a row's look depends on besides its own fields; a change of `stamp` makes every row anew. */
export interface ListEnv {
  /** The Brussels day and hour of "now": time words change with the day, the amber tint with the hour. */
  stamp: string;
  nowMs: number;
  today: string;
  /** The round-9 server's preview words and kind (capability `clean`). */
  clean: boolean;
  /** The Meldingen screen: subject and first words, neutral marks. */
  notices: boolean;
  /** The view on screen: a handled chat says so outside Afgehandeld. */
  filter: ChatFilter;
  /** The address of the list without its chat ("/mail?toon=ster&"): a row's link adds its chat. */
  hrefBase: string;
  /** The signed-in user's first name: our own mail's preview ends without it ("In bijlage onze offerte. Emre"). */
  me: string;
  /** Our mailboxes' signatures on one line each: a preview ends without them (an answer with only files is no signature). */
  signatures: readonly string[];
}

/** What only one row's look depends on beyond the server's row: decided per row, cheaply, on every pass. */
export interface RowOverlay {
  current: boolean;
  beforeCurrent: boolean;
  /** "Concept:" and the draft's words. */
  draft: string | null;
  /** An open send of the client's own (the outbox's legacy transport), else the server's `pending`. */
  pending: { state: string; text: string } | null;
}

/* ------------------------------------------------------------------ the preview line (decision 3, web-architecture 6.4) */

/** Round 8's automatic reading put these before the words: no row starts with them on any server. */
const READING = /^(?:schrijft(?:\s+over\s+[^:]{1,80})?|vraagt\s+[^:]{1,80}|antwoordt(?:\s+[^:]{1,60})?|bevestigt(?:\s+[^:]{1,60})?|stuurt\s+[^:]{1,80}):\s*/iu;
/**
 * Where an earlier mail starts inside the words (a reply that quotes): "Op do 10 dec 2026 om 01:30 schreef Naam <a@b>:",
 * "On Tue, Dec 8, 2026 at 10:12 Name <a@b> wrote:", "Le … a écrit :", an Outlook header block. The preview ends there.
 */
const QUOTE = /\s(?:(?:op|on|le|am|el|il)\s(?=[^\n]{0,60}\d)[^\n]{4,160}?(?:schreef|wrote|a écrit|schrieb|escribió|ha scritto)(?:\s[^:\n]{0,120})?\s?:|-{2,}\s?(?:original message|oorspronkelijk bericht|message d'origine|doorgestuurd bericht|forwarded message|message transféré|weitergeleitete nachricht)|begin (?:doorgestuurd bericht|forwarded message):|(?:van|from|von):\s.{3,120}?(?:verzonden|sent|envoyé|gesendet):)/iu;
/** A forward without words of its own starts with its separator: the row names it ("Doorgestuurd · <onderwerp>"). */
const FORWARD_START = /^(?:-{2,}\s?(?:doorgestuurd bericht|forwarded message|message transféré|weitergeleitete nachricht|mensaje reenviado|messaggio inoltrato)|begin (?:doorgestuurd bericht|forwarded message):)/iu;
/* The greeting and the sign-off are read by mail-words.ts: the bubbles draw the same ones muted (one set of detectors). */
/** The longest preview kept (the row clamps it to three lines, UX round point 2: a shorter string is less to lay out). */
const PREVIEW_MOST = 330;

/** What a row's words are read with: the subject (a forward is named by it) and the first names writing in the chat. */
export interface WordsContext {
  subject?: string | null;
  /** A bare one of these at the end, after a sentence, is a sign-off ("Twee foto's als WebP. Griet"). */
  names?: readonly (string | null | undefined)[];
  /** Our own signatures (one line each): taken off the end. */
  signatures?: readonly string[];
  /** The searched words: a quoted mail, greeting, signature or sign-off that holds one of them stays (a search hit shows what was found). */
  keep?: string;
  /** Our own mail (UX round, point 5): its greeting and closing stay; only our signature block is taken off. */
  ours?: boolean;
}

/**
 * The mail's own words for a row: one line of text, the reading's prefix, a lone greeting, a quoted mail and the
 * sign-off taken off; a forward without words of its own is named ("Doorgestuurd · Bestelling").
 */
export function ownWords(text: string | null | undefined, context: WordsContext = {}): string {
  let words = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!words) return '';
  words = words.replace(READING, '');
  if (FORWARD_START.test(words)) {
    const subject = (context.subject ?? '').replace(/^\s*((re|fw|fwd|aw|wg|tr|antw|rv|doorst\.?)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim();
    return subject ? `Doorgestuurd · ${subject}` : 'Doorgestuurd bericht';
  }
  const quote = QUOTE.exec(words);
  if (quote && quote.index > 0 && !holds(words.slice(quote.index), context.keep)) words = words.slice(0, quote.index).trim();
  if (!context.keep && !context.ours) words = splitClosing(words).body;
  const greeting = context.ours ? 0 : greetingEnd(words);
  if (!holds(words.slice(0, greeting), context.keep)) words = words.slice(greeting);
  for (const signature of context.signatures ?? []) {
    if (signature && words.endsWith(signature) && !holds(signature, context.keep)) words = words.slice(0, words.length - signature.length).trim();
  }
  if (!words) return '';
  /* The sign-off at the end (a closing and a name, or a bare known first name) goes; never all of the words. */
  const signOff = context.ours ? -1 : signOffAt(words, context.names ?? []);
  if (signOff >= 0 && !holds(words.slice(signOff), context.keep)) words = words.slice(0, signOff);
  return words.length > PREVIEW_MOST ? `${words.slice(0, PREVIEW_MOST)}…` : words;
}

/** Whether words about to be taken off hold a searched word (review RR-2: a hit's line keeps what was found). */
function holds(part: string, keep: string | undefined): boolean {
  return !!keep && !!part && markWords(part, keep).some((piece) => piece.hit);
}

/** The first names that may sign a row's mail: the person of the chat, and us (our own mail). */
function signers(row: ChatRow, me: string): string[] {
  return [row.counterpartName, row.party ? null : row.name, me].filter((name): name is string => !!name && !name.includes('@'));
}

/** The preview of a row without overlay: the round-9 server's words (`clean`), else round 8's snippet after the subject. */
function wordsOf(row: ChatRow, env: ListEnv): { lead: RowLead; preview: string } {
  if (row.ccActivity) return { lead: 'cc', preview: row.ccActivity.subject };
  const out = row.lastDirection === 'OUT';
  const context: WordsContext = { subject: row.subject, names: signers(row, env.me), signatures: out ? env.signatures : [], ours: out };
  if (env.clean && typeof row.preview === 'string') {
    const kind = row.previewKind ?? 'TEXT';
    const text = kind === 'EMPTY' ? '' : kind === 'TEXT' ? ownWords(row.preview, context) : row.preview.replace(/\s+/g, ' ').trim();
    /* Words that were only our signature (an answer with files alone): its subject, as a mail without words reads. */
    if (kind === 'TEXT' && !text && row.preview.trim()) return { lead: out ? 'tick' : row.hasAttachments ? 'clip' : '', preview: (row.subject ?? '').replace(/\s+/g, ' ').trim() };
    return { lead: out ? 'tick' : kind === 'FILES' ? 'clip' : '', preview: text };
  }
  const snippet = ownWords(row.subject ? snippetAfterSubject(row.subject, row.snippet) : row.snippet, context);
  if (snippet) return { lead: out ? 'tick' : '', preview: snippet };
  /* No words: a file (the newest conversation holds one), else the subject. */
  return { lead: out ? 'tick' : row.hasAttachments ? 'clip' : '', preview: (row.subject ?? '').replace(/\s+/g, ' ').trim() };
}

/** The lead of an open send's state (be-contract 4.6): a clock while it waits or goes, red when it failed, amber when it may have left. */
export function pendingLead(state: string): RowLead {
  return state === 'FAILED' ? 'failed' : state === 'MAYBE_SENT' ? 'amber' : 'clock';
}

/** The server's open send of a row, when it is still open. */
export function serverPending(pending: ChatPending | null | undefined): { state: string; text: string } | null {
  if (!pending) return null;
  const state = pending.state;
  if (state !== 'HELD' && state !== 'SENDING' && state !== 'FAILED' && state !== 'MAYBE_SENT') return null;
  return { state, text: pending.preview ?? '' };
}

/* ------------------------------------------------------------------ the mark */

/**
 * The mark's letters are inbox-model's `initials(name)` (one rule for the list, the chat's header and the card). Its hue,
 * when the server gives none, is the hash of inbox-model's `identityStyle` and inbox-avatar's: the same eight hues for the
 * same name. Here as a number, because the list paints the reference's colours from `--em-hue` (SPEC-visual 1.1: hue
 * 46% 90% and 50% 26%), where `identityStyle` gives round 8's colours as two custom properties.
 */
const IDENTITY_HUES = [162, 24, 284, 206, 338, 46, 122, 250];

export function hueOf(name: string): number {
  const text = name.trim().toLocaleLowerCase('nl');
  let hash = 0;
  for (const char of text) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return IDENTITY_HUES[hash % IDENTITY_HUES.length];
}

/* ------------------------------------------------------------------ rows */

/** The part of a view that depends on the row and the day only (the expensive part: Intl, text work). */
interface RowBase {
  stamp: string;
  name: string;
  initials: string;
  hue: number;
  square: boolean;
  plain: boolean;
  glyph: RowView['glyph'];
  time: string;
  timeTone: RowTone;
  lead: RowLead;
  preview: string;
  subject: string;
  notice: boolean;
  countText: string;
  reminder: string;
  archivedWord: string;
}

/** How long someone's mail may wait before its row says so. */
const LATE_MS = 48 * 3_600_000;

function baseOf(row: ChatRow, env: ListEnv): RowBase {
  const notice = row.kind === 'NOTIFICATION' || row.scope === 'notifications';
  const plain = row.kind !== 'CONVERSATION';
  const words = wordsOf(row, env);
  const late = row.toAnswer && row.kind === 'CONVERSATION' && row.lastDirection === 'IN' && env.nowMs - Date.parse(row.lastMessageAt) > LATE_MS;
  /* A Meldingen row: the subject as its first line, the first words under it (SPEC 2.5, "Meldingen list rows"). */
  const subject = env.notices && notice ? (row.subject ?? '').replace(/\s+/g, ' ').trim() : '';
  const preview = subject && words.preview === subject ? ownWords(row.snippet, { subject: row.subject, names: signers(row, env.me), signatures: env.signatures }) : words.preview;
  return {
    stamp: env.stamp,
    name: row.name || row.counterpartName || row.counterpartEmail,
    initials: (row.initials ?? '').trim() || initials(row.name || row.counterpartEmail),
    hue: typeof row.hue === 'number' && Number.isFinite(row.hue) ? Math.round(row.hue) : hueOf(row.name ?? ''),
    square: row.party?.type === 'SUPPLIER',
    plain,
    glyph: row.kind === 'NOTIFICATION' ? 'bell' : row.kind === 'INTERNAL' ? 'settings' : '',
    time: chatTime(row.lastMessageAt, env.nowMs, env.today),
    timeTone: row.unread > 0 ? 'unread' : late ? 'late' : '',
    lead: words.lead,
    preview,
    subject,
    notice: env.notices && notice,
    countText: row.unread > 0 ? (row.unread > 99 ? '99+' : String(row.unread)) : '',
    reminder: reminderWords(row.reminderOn, env.today) ?? '',
    archivedWord: row.archived && env.filter !== 'ARCHIVED' ? 'Afgehandeld' : '',
  };
}

const LEAD_WORDS: Readonly<Record<RowLead, string>> = {
  '': '', cc: 'In Cc bij ', tick: 'Jij: ', clock: 'Wordt verzonden: ', failed: 'Niet verzonden: ', amber: 'Mogelijk toch vertrokken: ', draft: 'Concept: ', clip: 'Bijlage: ',
};

/**
 * The views of a list's rows, made once (web-architecture 6.2). The expensive base of a row is kept per row object (a
 * row object is replaced only when the server changed it) until the day or hour moves; the overlay (open, draft, send)
 * is decided per row on every pass, and a row whose base and overlay stayed the same keeps its view object.
 */
export class RowViews {
  private readonly bases = new WeakMap<ChatRow, RowBase>();
  private readonly views = new Map<ChatKey, { base: RowBase; overlay: string; href: string; view: RowView }>();

  /** The views of `rows`, in their order. `overlay(row, next)` says what the row's look needs beyond the server's row. */
  map(rows: readonly ChatRow[], env: ListEnv, overlay: (row: ChatRow, next: ChatRow | undefined) => RowOverlay): RowView[] {
    const out: RowView[] = new Array(rows.length);
    const seen = new Set<ChatKey>();
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      let base = this.bases.get(row);
      if (!base || base.stamp !== env.stamp) {
        base = baseOf(row, env);
        this.bases.set(row, base);
      }
      const extra = overlay(row, rows[index + 1]);
      const sign = `${extra.current ? 1 : 0}${extra.beforeCurrent ? 1 : 0}|${extra.draft ?? ''}|${extra.pending ? `${extra.pending.state}:${extra.pending.text}` : ''}`;
      /* A sales chance opens at the mail that asked (CONTRACT-MAIL 2: hit). */
      const href = `${env.hrefBase}chat=${encodeURIComponent(row.key)}${row.hit ? `&m=${row.hit.messageId}` : ''}`;
      const kept = this.views.get(row.key);
      seen.add(row.key);
      if (kept && kept.base === base && kept.overlay === sign && kept.href === href) {
        out[index] = kept.view;
        continue;
      }
      /* A count that stays but shows another figure pops again (a count that appears pops as it is made). */
      const was = kept?.view;
      const pop = !!was && (was.countText && base.countText && was.countText !== base.countText ? !was.pop : was.pop);
      const view = viewOf(row, base, extra, href, pop, env);
      this.views.set(row.key, { base, overlay: sign, href, view });
      out[index] = view;
    }
    /* Views of rows that left the list go (a list of 2,000 keeps at most what it shows). */
    if (this.views.size > rows.length + 64) for (const key of this.views.keys()) if (!seen.has(key)) this.views.delete(key);
    return out;
  }
}

function viewOf(row: ChatRow, base: RowBase, extra: RowOverlay, href: string, pop: boolean, env: ListEnv): RowView {
  let lead = base.lead;
  let preview = base.preview;
  if (extra.draft) {
    lead = 'draft';
    /* ChatDrafts keeps 330 characters of a draft; a full one is cut back to a word, with an ellipsis (fix round). */
    preview = extra.draft.length >= 330 ? `${extra.draft.replace(/\s\S*$/, '')}…` : extra.draft;
  } else if (extra.pending) {
    lead = pendingLead(extra.pending.state);
    /* A send on its way reads as its mail will: with its greeting and closing (UX round, point 5), without our signature block. */
    preview = ownWords(extra.pending.text, { names: [env.me], signatures: env.signatures, ours: true }) || preview;
  }
  const caption = (row.subject ?? '').replace(/^\s*((re|fw|fwd|aw|wg|tr|antw|rv|doorst\.?)\s*:\s*)+/i, '').replace(/\s+/g,' ').trim();
  const topic = !row.ccActivity && !base.notice && !extra.draft && !extra.pending && caption && !preview.includes(caption)
    && !/^(?:\(?geen onderwerp\)?|no subject)$/i.test(caption) ? caption : '';
  const tag = badge(row);
  const parts = [base.name];
  if (tag) parts.push(tag.label);
  if (topic) parts.push(topic);
  /* A pinned chat stands on top for a reason the label gives too (6.13). */
  if (row.pinned) parts.push('vastgemaakt');
  if (row.unread > 0) parts.push(row.unread === 1 ? '1 ongelezen' : `${row.unread} ongelezen`);
  if (base.time) parts.push(base.time);
  if (base.archivedWord) parts.push(base.archivedWord);
  const said = `${LEAD_WORDS[lead]}${base.subject ? `${base.subject}. ` : ''}${preview}`.trim();
  if (said) parts.push(said);
  if (!base.countText && base.reminder) parts.push(`herinnering ${base.reminder}`);
  return {
    key: row.key, href, name: base.name, initials: base.initials, hue: base.hue, square: base.square, plain: base.plain, glyph: base.glyph,
    time: base.time, timeTone: base.timeTone, lead, preview, topic, badge:tag, subject: base.subject, notice: base.notice, unread: row.unread, countText: base.countText, pop,
    reminder: base.reminder, pinned: !!row.pinned, current: extra.current, beforeCurrent: extra.beforeCurrent, archivedWord: base.archivedWord, label: parts.join(', '),
  };
}

/* ------------------------------------------------------------------ search hits (web-architecture 6.8) */

export interface HitView {
  key: ChatKey;
  subject: string;
  messageId: number;
  href: string;
  name: string;
  initials: string;
  hue: number;
  notice: boolean;
  /** "3 mails" when the chat holds more hits than the one shown. */
  more: string;
  time: string;
  out: boolean;
  parts: { text: string; hit: boolean }[];
  current: boolean;
  label: string;
}

/**
 * The mails found, one row per chat (P03): the newest hit's line with the searched words marked, how many mails it
 * stands for, whether the chat is one of Meldingen. A tap opens the chat at that mail.
 */
export function hitViews(hits: readonly ChatHit[], words: string, nowMs: number, open: ChatKey | null, hrefBase: string, me = '',
                         signatures: readonly string[] = [], individual = false): HitView[] {
  const today = brusselsClock(nowMs).day;
  const groups = new Map<ChatKey | number, ChatHit[]>();
  for (const hit of hits) {
    const key = individual ? hit.messageId : hit.chatKey;
    const group = groups.get(key);
    if (group) group.push(hit);
    else groups.set(key, [hit]);
  }
  return [...groups.values()].map((group) => {
    const hit = group.reduce((newest, next) => (Date.parse(next.sentAt) > Date.parse(newest.sentAt) ? next : newest));
    const text = ownWords(hit.excerpt, { subject: hit.subject, names: [hit.direction === 'OUT' ? me : hit.chatName, me], signatures: hit.direction === 'OUT' ? signatures : [], keep: words })
      || hit.subject;
    const time = chatTime(hit.sentAt, nowMs, today);
    const more = group.length > 1 ? `${group.length} mails` : '';
    return {
      key: hit.chatKey, subject: hit.subject || 'Geen onderwerp', messageId: hit.messageId, href: `${hrefBase}chat=${encodeURIComponent(hit.chatKey)}&m=${hit.messageId}`,
      name: hit.chatName, initials: initials(hit.chatName), hue: hueOf(hit.chatName), notice: group.some((entry) => entry.scope === 'notifications'),
      more, time, out: hit.direction === 'OUT', parts: markWords(text, words), current: hit.chatKey === open,
      label: [hit.chatName, more, time, individual ? hit.subject : null, text].filter(Boolean).join(', '),
    };
  });
}

/**
 * Two answers for the same chat are the same row (a quiet refresh then keeps the old object, so neither its view nor the
 * chat's preview is made again). The quick fields decide most differences; equal ones are compared whole.
 */
export function sameRow(a: ChatRow, b: ChatRow): boolean {
  if (a === b) return true;
  if (a.key !== b.key || a.lastMessageAt !== b.lastMessageAt || a.unread !== b.unread || a.archived !== b.archived || a.toAnswer !== b.toAnswer) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
