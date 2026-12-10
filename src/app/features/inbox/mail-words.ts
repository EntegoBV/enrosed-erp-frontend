/*
 * A mail's own words, read the same way everywhere (round 9): the greeting before them and the sign-off after them.
 * The list's previews take both off (list/list-model.ts); a bubble draws them in its muted ink (chat/thread-model.ts).
 * UX round (point 5): only for THEIR mail. Our own mail keeps its greeting and closing in the list, and our bubbles
 * draw them in the normal ink.
 * One set of detectors for both, in the languages they know: Dutch, English, French, German, Spanish, Italian,
 * Portuguese, Turkish, Polish, Greek and Chinese. Pure: no Angular, no DOM. Lives in the /mail page's lazy chunk.
 */

/** The names of who may sign a text (the writer; for our own mail, us): a display name, an address, or nothing. */
type Names = readonly (string | null | undefined)[];

/**
 * A greeting alone before the words ("Dag Emre,", "Bonjour Madame,"): the mail's own words start after it. Only when the
 * next word starts a sentence (a capital, a digit): "Dag Tine, in bijlage de prijslijst" is one sentence and stays.
 * "Goedendag" and "Goeiedag" joined the list's words with the bubbles: Flemish mail, and a Dutch reading of "Bonjour,".
 * "Dag", "Beste", "Liebe" and "Lieber" open sentences too ("Dag 3 van de beurs!", "Beste prijs tot nu toe!"): after
 * them no figure, and before a "!" only a name or a title (a capital), everyone, or nobody ("Dag!").
 */
const GREETING = /^(?:(dag|beste|liebe|lieber)|hallo|hoi|hi|hey|hello|dear|goedemorgen|goedemiddag|goedenavond|goedendag|goeiedag|geachte|bonjour|bonsoir|cher|chère|madame|monsieur|salut|hola|buenos días|buongiorno|ciao|gentile|guten tag|sehr geehrte[rs]?|merhaba|sayın|witam|dzień dobry|olá|hej)(?=[\s,!])([^,.!?\n]{0,36})([,!])\s+/iu;
/** Who an ambiguous greeting word greets before a "!" (case-sensitive). */
const GREETED = /^\s*(?:\p{Lu}|(?:allemaal|iedereen|samen|zusammen)\s*$|$)/u;
/** What starts a sentence after a greeting (case-sensitive, apart from the greeting's own pattern), or a list ("• 3 dozen"). */
const SENTENCE_START = /^[\p{Lu}\p{N}"'‘“(•]/u;
/** The closings: alone, or with the name on their line or under it ("Groeten, Griet", "Kind regards,\nTom"). */
const CLOSINGS = [
  '(?:met\\s+)?(?:(?:vriendelijke|hartelijke|beste|lieve|warme|fijne)\\s+)?groet(?:en|jes)?', 'mvg', 'grtz',
  '(?:kind|best|warm|warmest)\\s+regards', 'regards', 'best\\s+wishes', 'all\\s+the\\s+best', 'cheers', '(?:yours\\s+)?sincerely', 'yours\\s+truly',
  '(?:bien\\s+)?cordialement', 'bien\\s+à\\s+vous', '(?:meilleures\\s+)?salutations(?:\\s+distinguées)?', 'amicalement', 'bonne\\s+(?:journée|soirée)',
  'mit\\s+freundlichen\\s+grü(?:ß|ss)en', '(?:(?:viele|liebe|beste|herzliche|freundliche)\\s+)?grü(?:ß|ss)e', 'mfg',
  '(?:un\\s+)?saludos?(?:\\s+cordiales)?', 'atentamente', '(?:cordiali|distinti)\\s+saluti', '(?:com\\s+os\\s+)?(?:melhores\\s+)?cumprimentos',
  'atenciosamente', 'saygılar(?:ımla)?', 'pozdrawiam', 'με\\s+εκτίμηση',
].join('|');
/** Thanks: a closing only with a name after them ("Thanks,\nTom", "Bedankt, Jan"); "Bedankt!" alone is an answer. */
const THANKS = [
  'thanks(?:\\s+again)?', 'thank\\s+you(?:\\s+very\\s+much)?', 'many\\s+thanks', 'best', '(?:alvast\\s+)?(?:hartelijk\\s+)?(?:bedankt|dank(?:\\s+je|\\s+u)?(?:\\s+wel)?)',
  'merci(?:\\s+(?:d[\'’]avance|beaucoup))?(?:\\s+et\\s+bonne\\s+(?:journée|soirée))?', 'danke(?:\\s+schön)?', 'vielen\\s+dank', 'gracias', 'grazie(?:\\s+mille)?',
  'obrigad[oa]', 'teşekkürler', 'teşekkür\\s+ederim', '[iİ]yi\\s+çalışmalar', 'dziękuję', 'ευχαριστώ(?:\\s+πολύ)?', '谢谢',
].join('|');
/** A closing or thanks with its mark: group 1 holds a closing (thanks leave it empty). */
const CLOSING_AT = `(?:(${CLOSINGS})|(?:${THANKS}))(?=[\\s,.!！，。]|$)[,.!！，。]?`;
/** A line that starts with a closing: group 2 is the rest of the line ("Groeten, Griet": " Griet"). */
const CLOSING_LINE = new RegExp(`^${CLOSING_AT}([^\\n]*)$`, 'iu');
/** A closing after a sentence, to the end of its line and of the text: group 2 a closing, group 3 what follows it. */
const CLOSING_AFTER = new RegExp(`([.!?…)\\]])\\s+${CLOSING_AT}([^\\n]*)$`, 'giu');
/** A closing with a capital inside a line, to the end (a preview lost its line breaks: "… champagne Groeten, Griet"). */
const CLOSING_CAPITAL = new RegExp(`\\s(${CLOSINGS})(?=[\\s,.!！，。]|$)[,.!！，。]?([^\\n]*)$`, 'giu');
/** A word of a name: a capital first ("Griet", "O'Neil", "J.", "BVBA", "Ελένη") or a particle ("van", "de", "von", "&"). */
const NAME_WORD = /^(?:\p{Lu}[\p{L}\p{M}'’.-]*|van|von|vom|der|den|de|del|della|di|da|du|des|dos|das|do|het|ter|ten|te|la|le|el|y|zu|&)$/u;
/** A line that is a web or mail address or a phone number: a sign-off may end with one or two. */
const CONTACT = /^(?:(?:https?:\/\/|www\.)\S+|[^\s@]+@[^\s@]+\.\p{L}{2,}|(?:(?:tel|t|gsm|mob|mobile|phone|telefoon)\.?:?\s*)?\+?\d[\d\s()./-]{6,20}\d)$/iu;
/** Letters or figures: words of the writer. */
const WORDS = /[\p{L}\p{N}]/u;
/** How much of a text's end a sign-off after a sentence is looked for in: a closing and four name words fit with room. */
const TAIL = 320;

/** The first names (no address, no single letter) and the whole names of who may sign, in lower case. */
function signersOf(names: Names): { first: Set<string>; whole: Set<string> } {
  const first = new Set<string>();
  const whole = new Set<string>();
  for (const each of names) {
    const name = (each ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!name || name.includes('@')) continue;
    whole.add(name);
    const word = name.split(' ')[0];
    if (word.length > 1) first.add(word);
  }
  return { first, whole };
}

/** A writer's own name: whole as the server knows it ("Klant druk"), or the first name with up to three name words after it. */
function signedBy(line: string, names: Names): boolean {
  const name = line.replace(/^[\s,，]+/u, '').replace(/[\s.!！。>]+$/u, '').replace(/\s+/g, ' ');
  const known = signersOf(names);
  if (known.whole.has(name.toLowerCase())) return true;
  const [first, ...rest] = name.split(' ');
  return known.first.has(first.toLowerCase()) && rest.length <= 3 && rest.every((word) => word.length <= 30 && NAME_WORD.test(word));
}

/** Words that are a name and nothing else: a writer's own, or at most `most` name words ("Katrin Schmidt", "Fleur & Co"). */
function nameOnly(text: string, names: Names, most: number): boolean {
  const name = text.replace(/^[\s,，]+/u, '').replace(/[\s.!！。>]+$/u, '').replace(/\s+/g, ' ');
  if (!name || signedBy(name, names)) return true;
  const words = name.split(' ');
  return words.length <= most && words.every((word) => word.length <= 30 && NAME_WORD.test(word));
}

/**
 * What may follow a closing on its line: a name ("Groeten, Griet", "Kind regards, Studio Petal"); after thanks only the
 * writer's own ("Thanks, Tom"), as "Teşekkürler Emre Bey." and "Thanks Emre!" thank the reader.
 */
function signs(closing: boolean, rest: string, names: Names): boolean {
  return closing ? nameOnly(rest, names, 4) : signedBy(rest, names);
}

/** Words that are a sign-off and nothing else ("Groeten,\nGriet", "Thanks, Tom", "Griet"): no words of the writer. */
function onlySignOff(words: string, names: Names): boolean {
  if (words.length > TAIL) return false;
  const line = words.replace(/\s+/g, ' ').trim();
  const closing = CLOSING_LINE.exec(line);
  if (closing) return closing[2].trim() ? signs(!!closing[1], closing[2], names) : !!closing[1];
  return signedBy(line, names);
}

/** The length of a lone greeting before the words of a one-line text (a row's preview), 0 when there is none. */
export function greetingEnd(words: string): number {
  const greeting = greetingOf(words);
  return greeting && SENTENCE_START.test(words.slice(greeting[0].length)) ? greeting[0].length : 0;
}

/** The greeting at the start of a text, when it is one: an ambiguous word only with someone greeted after it. */
function greetingOf(text: string): RegExpExecArray | null {
  const found = GREETING.exec(text);
  if (!found || !found[1]) return found;
  return /\p{N}/u.test(found[2]) || (found[3] === '!' && !GREETED.test(found[2])) ? null : found;
}

/**
 * Where the sign-off at the end of a text starts, after a sentence: a closing with at most four name words after it
 * ("… binnen. Groeten, Griet"; thanks only with a name), or a writer's own name ("Twee foto's als WebP. Griet"). The
 * index is just past that sentence's mark, so the words are `text.slice(0, at)` and never empty; -1 without one. A
 * one-line preview (`capital`) also ends at a closing with a capital and a name after any word: its line breaks are
 * gone ("… roze en champagne Groeten, Griet"). What follows a closing must be a name: "Groeten, Griet. Bel je me?" and
 * "Groeten doorgegeven aan Berat." are words of the writer.
 */
export function signOffAt(text: string, names: Names, capital = true): number {
  /* A sign-off is short: only the end of the text is read (a long line with many marks stays cheap). */
  const from = Math.max(0, text.length - TAIL);
  const end = from ? text.slice(from) : text;
  CLOSING_AFTER.lastIndex = 0;
  for (let found = CLOSING_AFTER.exec(end); found; CLOSING_AFTER.lastIndex = found.index + 1, found = CLOSING_AFTER.exec(end)) {
    if (found[3].trim() ? signs(!!found[2], found[3], names) : !!found[2]) return from + found.index + 1;
  }
  if (capital) {
    CLOSING_CAPITAL.lastIndex = 0;
    for (let found = CLOSING_CAPITAL.exec(end); found; CLOSING_CAPITAL.lastIndex = found.index + 1, found = CLOSING_CAPITAL.exec(end)) {
      if (/\p{Lu}/u.test(end.charAt(found.index + 1)) && found[2].trim() && nameOnly(found[2], names, 4)) return from + found.index;
    }
  }
  const known = [...signersOf(names).first].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!known.length) return -1;
  const bare = new RegExp(`([.!?…])\\s+((?:${known.join('|')})(?=[\\s.!]|$)[^\\n]*)$`, 'giu');
  for (let found = bare.exec(end); found; bare.lastIndex = found.index + 1, found = bare.exec(end)) {
    if (signedBy(found[2], names)) return from + found.index + 1;
  }
  return -1;
}

/**
 * Where a sign-off of whole lines at the end of a bubble's text may start, from the top: a closing line ("Groeten,",
 * "Kind regards", "Groeten, Griet"; thanks only with a name after them or under them) with at most three name lines and
 * two address or phone lines under it, or a writer's own name on a line of its own with such lines under it. Blank lines
 * may stand between them. Nothing when a line at the end is anything else (a PS, a question, a sentence) or when only
 * the first line would be left above it.
 */
function signOffLines(text: string, names: Names): number[] {
  const found: number[] = [];
  let named = 0;
  let contacts = 0;
  for (let end = text.length; end > 0;) {
    const start = text.lastIndexOf('\n', end - 1) + 1;
    const line = text.slice(start, end).trim();
    end = start - 1;
    if (!line) continue;
    if (start === 0) break;
    const closing = CLOSING_LINE.exec(line);
    if (closing) {
      if (closing[2].trim() ? signs(!!closing[1], closing[2], names) : !!closing[1] || named > 0) found.push(start);
      break;
    }
    if (contacts < 2 && CONTACT.test(line)) contacts++;
    else if (named < 3 && nameOnly(line, names, 5)) {
      named++;
      if (signedBy(line, names)) found.push(start);
    } else break;
  }
  return found.reverse();
}

/** A bubble's text in its three parts: the greeting line, the writer's words, the sign-off (with the space before it). */
export interface MailParts {
  /** The greeting that is the whole first line ("Dag Emre,"); '' when there is none. */
  greeting: string;
  /** The words between them, without blank lines at either end. */
  words: string;
  /** What stood between the words and the sign-off: '\n\n' (a paragraph), '\n' (a line) or ' ' (the same line); '' without a sign-off. */
  gap: string;
  /** The sign-off as written ("Groeten,\nGriet"); '' when there is none. */
  signOff: string;
}

/**
 * A bubble's greeting and sign-off (the review's EE-7: drawn muted, so a mail reads like a message). The greeting counts
 * only as the WHOLE first line, before a blank line or a line that starts a sentence: one that runs on into a sentence on
 * its line stays the writer's ("Dag Anna, dank je."). The sign-off is whole lines at the end (`signOffLines`), else the
 * list's after the last sentence (`signOffAt`). Null when the text has neither, and when taking them apart would leave
 * no words of the writer (a mail of only a greeting and a closing).
 */
export function mailParts(text: string, names: Names): MailParts | null {
  let start = 0;
  let greeting = '';
  const lineEnd = text.indexOf('\n');
  if (lineEnd > 0) {
    const found = greetingOf(text);
    const first = text.slice(0, lineEnd).trimEnd();
    /* The match takes the space after the greeting along: a blank line in it is a paragraph that follows. */
    if (found && found[0].trimEnd() === first && (/\n[ \t]*\n/.test(found[0]) || SENTENCE_START.test(text.slice(found[0].length)))) {
      greeting = first;
      start = found[0].length;
    }
  }
  /* The first place a sign-off can start that leaves words of the writer above it (not in the greeting's line). */
  let end = text.length;
  for (const at of [...signOffLines(text, names), signOffAt(text, names, false)]) {
    if (at <= start) continue;
    const stop = text.slice(0, at).trimEnd().length;
    const words = text.slice(start, stop).trim();
    if (WORDS.test(words) && !onlySignOff(words, names)) {
      end = stop;
      break;
    }
  }
  const words = text.slice(start, end).trim();
  if (!WORDS.test(words) || onlySignOff(words, names)) return null;
  const tail = text.slice(end);
  const signOff = tail.trim();
  if (!greeting && !signOff) return null;
  const space = tail.slice(0, tail.length - tail.trimStart().length);
  const gap = !signOff ? '' : /\n[ \t]*\n/.test(space) ? '\n\n' : space.includes('\n') ? '\n' : ' ';
  return { greeting, words, gap, signOff };
}

/**
 * The closing a signature starts with (UX round, point 5: our own words stay): "Met vriendelijke groet,\nEmre\nEnrosed
 * \nwww.enrosed.com" gives "Met vriendelijke groet,\nEmre\nEnrosed". The closing line and at most two name lines under
 * it (three lines in all); an address, a telephone or any other line ends it (the company block is never shown). Null
 * when the signature does not start with a closing (thanks count only with a name on their line).
 */
export function closingOf(signature: string | null | undefined): string | null {
  const lines = (signature ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  const head = lines[0] ? CLOSING_LINE.exec(lines[0]) : null;
  if (!head || !(head[1] || head[2].trim()) || (head[2].trim() && !nameOnly(head[2], [], 4))) return null;
  const kept = [lines[0]];
  for (const line of lines.slice(1)) {
    if (kept.length >= 3 || CONTACT.test(line) || !nameOnly(line, [], 4)) break;
    kept.push(line);
  }
  return kept.join('\n');
}

/** A closing alone on its line ("Groeten,", "Viele Grüße", "Thanks,"): a short name under it joins its line. */
const CLOSING_ALONE = new RegExp(`^${CLOSING_AT}$`, 'iu');

/**
 * The sign-off as a bubble draws it: a closing alone with a short name under it joins one line ("Groeten,\nGriet" →
 * "Groeten, Griet"; a closing without a mark gets a comma: "Viele Grüße, Katrin Schmidt"), the lines under them stay;
 * anything else keeps its lines, without blank ones. `name` is where the joined name stands: the bubble keeps it whole
 * on one line (CSS, so the text keeps plain spaces for copy and search), and where the line is too wide the whole name
 * goes under the closing ("Met vriendelijke groet," over "Esmeralda Frieling").
 */
export function joinedSignOff(signOff: string): { text: string; name: readonly [number, number] | null } {
  const lines = signOff.split('\n').map((line) => line.trim()).filter(Boolean);
  const name = lines[1] ?? '';
  if (lines.length > 1 && CLOSING_ALONE.test(lines[0]) && name.length <= 30 && name.split(/\s+/).length <= 3 && !CONTACT.test(name)) {
    const head = `${lines[0]}${/[,.!！，。]$/u.test(lines[0]) ? ' ' : ', '}`;
    return { text: [head + name, ...lines.slice(2)].join('\n'), name: [head.length, head.length + name.length] };
  }
  return { text: lines.join('\n'), name: null };
}
