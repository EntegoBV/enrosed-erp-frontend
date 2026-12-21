/** The identity of one writing surface. Never send the draft itself to the ERP lookup. */
export interface FieldScope {
  threadId?: number | null;
  quoteId?: number;
  to: readonly string[];
}

export interface FieldChoice { kind: string; label: string; value: string; source: string }
export interface FieldSuggestions {
  relation: string | null;
  choices: FieldChoice[];
  matches: Record<string, string[]>;
}

export interface Substitution { gap: string; value: string; literal: boolean }
export interface FilledMail { original: string; text: string; changes: readonly Substitution[] }

const TOKEN = /\{\{[^{}\r\n]{1,96}\}\}|\{[^{}\r\n]{1,96}\}|\[[^\[\]\r\n]{1,96}\]/gu;
const COMMON = /^(?:(?:voor|achter|klant|bedrijfs|product|contact)?naam|bedrijf|contactpersoon|ik|nummer|referentie|(?:offerte|factuur|bestel|order|telefoon|btw|artikel)(?:nummer|nr)|(?:lever|leverings|bezorg|verval|aankomst)?datum|leverweek|prijs|bedrag|aantal|e-?mail(?:adres)?|(?:first |last |customer |company |contact |client )?name|company|(?:delivery |due )?date|(?:order|quote|invoice) (?:number|reference)|amount|price|nom(?: du client)?|prenom|date de livraison|montant|lieferdatum|datum invullen|in te vullen|vul .+ in|[.…_? ]+)$/iu;

/** Bracketed SKU codes, numeric references and Markdown links are text. Protect the writer's own literal brackets.
 * Known fields like [naam] still work when the writer supplies them before translation. */
export function mailFields(text: string, original?: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(TOKEN)) {
    const gap = match[0];
    const label = fieldName(gap);
    if (!label || text[match.index + gap.length] === '(' || /@|https?:\/\/|^[0-9.,:/ -]+$/i.test(label)) continue;
    const known = COMMON.test(label.normalize('NFD').replace(/\p{M}/gu, ''));
    if (!known && (!/\p{L}/u.test(label) || /^(?=.*\d)[A-Z\d._/-]+$/.test(label))) continue;
    if (original?.includes(gap) && !known && gap.startsWith('[')) continue;
    found.add(gap);
  }
  return [...found];
}

export function fieldName(token: string): string {
  return token.replace(/^[{[]+|[}\]]+$/g, '').trim();
}

export function fieldAt(field: HTMLTextAreaElement, gaps: readonly string[]): string | null {
  if (field.selectionStart !== field.selectionEnd) return null;
  for (const match of field.value.matchAll(TOKEN)) {
    if (match.index <= field.selectionStart && field.selectionStart <= match.index + match[0].length && gaps.includes(match[0])) return match[0];
  }
  return null;
}

/** One pass over the original avoids cascading substitutions, $-expansion or interpreting a name as markup. */
export function substitute(text: string, changes: readonly Substitution[]): string {
  const values = new Map(changes.map(item => [item.gap, item.value]));
  return text.replace(TOKEN, gap => values.get(gap) ?? gap);
}

/** Only copy language-neutral values into a matching reading. A free-text change needs a fresh translation. */
export function pairedDutch(dutch: string | null | undefined, edit: FilledMail): string | null {
  if (!dutch || edit.changes.some(change => !change.literal ||
      dutch.split(change.gap).length !== edit.original.split(change.gap).length)) return null;
  return substitute(dutch, edit.changes);
}

export function markedMail(text: string, fields: readonly string[], marks: readonly [number, number][] = []) {
  const chunks: { text: string; kind: 'field' | 'new' | 'plain' }[] = [];
  let at = 0;
  let m = 0;
  const until = (end: number) => {
    while (at < end) {
      while (m < marks.length && marks[m][1] <= at) m++;
      const mark = marks[m];
      const changed = !!mark && mark[0] <= at;
      const next = mark ? Math.min(end, mark[changed ? 1 : 0]) : end;
      chunks.push({ text: text.slice(at, next), kind: changed ? 'new' : 'plain' });
      at = next;
    }
  };
  for (const match of text.matchAll(TOKEN)) {
    if (!fields.includes(match[0])) continue;
    until(match.index);
    chunks.push({ text: match[0], kind: 'field' });
    at += match[0].length;
  }
  until(text.length);
  return chunks;
}
