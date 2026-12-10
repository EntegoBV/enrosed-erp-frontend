/*
 * A mail's own words, read the same way everywhere (round 9): the greeting before them and the sign-off after them.
 * The list's previews take both off (list/list-model.ts); a bubble draws them in its muted ink (chat/thread-model.ts).
 * One set of detectors for both, every language they know: Dutch, English, French, German, Spanish, Italian, Portuguese,
 * Turkish and Polish. Pure: no Angular, no DOM. Lives in the /mail page's lazy chunk with its two users.
 */

/**
 * A greeting alone before the words ("Dag Emre,", "Bonjour Madame,"): the mail's own words start after it. Only when the
 * next word starts a sentence (a capital, a digit): "Dag Tine, in bijlage de prijslijst" is one sentence and stays.
 * "Goedendag" and "Goeiedag" joined the list's words with the bubbles: Flemish mail, and a Dutch reading of "Bonjour,".
 */
const GREETING = /^(?:dag|beste|hallo|hoi|hi|hey|hello|dear|goedemorgen|goedemiddag|goedenavond|goedendag|goeiedag|geachte|bonjour|bonsoir|cher|chère|madame|monsieur|salut|hola|buenos días|buongiorno|ciao|gentile|guten tag|liebe|lieber|sehr geehrte[rs]?|merhaba|sayın|witam|dzień dobry|olá|hej)(?=[\s,!])[^,.!?\n]{0,36}[,!]\s+/iu;
/** What starts a sentence after a greeting (case-sensitive, apart from the greeting's own pattern). */
const SENTENCE_START = /^[\p{Lu}\p{N}"'‘“(]/u;
/** The closings ("Groeten", "Met vriendelijke groet", "Kind regards", "Cordialement", "Mit freundlichen Grüßen", …). */
const CLOSINGS = [
  '(?:met\\s+)?(?:(?:vriendelijke|hartelijke|beste|lieve|warme|fijne)\\s+)?groet(?:en|jes)?', 'mvg', 'grtz', 'groetjes',
  '(?:kind|best|warm|warmest)\\s+regards', 'regards', 'best\\s+wishes', 'all\\s+the\\s+best', 'cheers',
  '(?:bien\\s+)?cordialement', 'bien\\s+à\\s+vous', '(?:meilleures\\s+)?salutations(?:\\s+distinguées)?', 'amicalement', 'bonne\\s+(?:journée|soirée)',
  'mit\\s+freundlichen\\s+grüßen', '(?:viele|liebe|beste|herzliche|freundliche)\\s+grüße', 'mfg',
  '(?:un\\s+)?saludos?(?:\\s+cordiales)?', 'atentamente', '(?:cordiali|distinti)\\s+saluti', 'saygılarımla', 'pozdrawiam',
].join('|');
/** A closing, a comma, and at most four words of name to the end ("Groeten, Klant uit"). Whitespace includes line breaks. */
const CLOSING_END = `(?:${CLOSINGS})(?=[\\s,.!]|$)[,.!]?(?:\\s+\\S{1,30}){0,4}\\s*$`;
/** A sign-off at the end, after a sentence: the same pattern reads a preview's one line and a bubble's lines. */
const SIGN_OFF = new RegExp(`([.!?…)\\]])\\s+${CLOSING_END}`, 'iu');
/** Words that are a sign-off and nothing else ("Groeten,\nGriet"): no words of the writer. */
const ONLY_CLOSING = new RegExp(`^${CLOSING_END}`, 'iu');
/** A line that is a closing alone ("Groeten,", "Kind regards", "Viele Grüße"): a short name under it joins its line. */
const CLOSING_LINE = new RegExp(`^(?:${CLOSINGS})[,.!]?$`, 'iu');
/** Letters or figures: words of the writer. */
const WORDS = /[\p{L}\p{N}]/u;

/** The first names that may sign a mail (the first word of each name; no address, no single letter), as patterns. */
function namePatterns(names: readonly (string | null | undefined)[]): string[] {
  const known = names.map((name) => (name ?? '').trim().split(/\s+/)[0]).filter((name) => name.length > 1 && !name.includes('@'));
  /* A first name with at most three words more ("Griet Van den Groot"), to the end. */
  return [...new Set(known)].map((name) => `${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+\\S{1,30}){0,3}\\s*$`);
}

/** The length of a lone greeting before the words of a one-line text (a row's preview), 0 when there is none. */
export function greetingEnd(words: string): number {
  const greeting = GREETING.exec(words);
  return greeting && SENTENCE_START.test(words.slice(greeting[0].length)) ? greeting[0].length : 0;
}

/**
 * Where the sign-off at the end of a text starts: a closing with at most four words of name, or a bare first name of
 * `names` with at most three words more ("Twee foto's als WebP. Griet"), each after a sentence. The index is just past
 * that sentence's last mark, so the words are `text.slice(0, at)` and never empty; -1 when there is no sign-off.
 */
export function signOffAt(text: string, names: readonly (string | null | undefined)[]): number {
  const closing = SIGN_OFF.exec(text);
  if (closing) return closing.index + 1;
  for (const name of namePatterns(names)) {
    const bare = new RegExp(`([.!?…])\\s+${name}`, 'iu').exec(text);
    if (bare) return bare.index + 1;
  }
  return -1;
}

/** Whether words are a sign-off and nothing else: a closing with a name, or a bare first name of `names`. */
function onlySignOff(words: string, names: readonly (string | null | undefined)[]): boolean {
  return ONLY_CLOSING.test(words) || namePatterns(names).some((name) => new RegExp(`^${name}`, 'iu').test(words));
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
 * its line stays the writer's ("Dag Anna, dank je."). The sign-off is the list's (`signOffAt`). Null when the text has
 * neither, and when taking them apart would leave no words of the writer (a mail of only a greeting and a closing).
 */
export function mailParts(text: string, names: readonly (string | null | undefined)[]): MailParts | null {
  let start = 0;
  let greeting = '';
  const lineEnd = text.indexOf('\n');
  if (lineEnd > 0) {
    const found = GREETING.exec(text);
    const first = text.slice(0, lineEnd).trimEnd();
    /* The match takes the space after the greeting along: a blank line in it is a paragraph that follows. */
    if (found && found[0].trimEnd() === first && (/\n[ \t]*\n/.test(found[0]) || SENTENCE_START.test(text.slice(found[0].length)))) {
      greeting = first;
      start = found[0].length;
    }
  }
  const at = signOffAt(text, names);
  /* A sign-off that starts in the greeting's line leaves nothing between them ("Hoi!\nGroeten, Jan"). */
  if (at >= 0 && at <= start) return null;
  const end = at >= 0 ? at : text.length;
  const words = text.slice(start, end).trim();
  if (!WORDS.test(words) || onlySignOff(words, names)) return null;
  const tail = end < text.length ? text.slice(end) : '';
  const signOff = tail.trim();
  if (!greeting && !signOff) return null;
  const space = tail.slice(0, tail.length - tail.trimStart().length);
  const gap = !signOff ? '' : /\n[ \t]*\n/.test(space) ? '\n\n' : space.includes('\n') ? '\n' : ' ';
  return { greeting, words, gap, signOff };
}

/**
 * The sign-off as a bubble draws it: a closing with a short name joins one line ("Groeten,\nGriet" → "Groeten, Griet";
 * a closing without a mark gets a comma: "Viele Grüße, Katrin Schmidt"); anything longer keeps its lines, without blank
 * ones. The name's own spaces do not break: where the joined line is too wide for the bubble, the whole name goes to
 * the next line ("Met vriendelijke groet," over "Esmeralda Frieling") instead of being cut in two.
 */
export function joinedSignOff(signOff: string): string {
  const lines = signOff.split('\n').map((line) => line.trim()).filter(Boolean);
  const name = lines[1] ?? '';
  if (lines.length === 2 && CLOSING_LINE.test(lines[0]) && name.length <= 30 && name.split(/\s+/).length <= 3) {
    return `${lines[0]}${/[,.!]$/.test(lines[0]) ? ' ' : ', '}${name.replace(/\s+/g, '\u00a0')}`;
  }
  return lines.join('\n');
}
