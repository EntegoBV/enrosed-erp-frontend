import type { InboxPartyType } from '../../../core/api/inbox-api';
import { brusselsDay, monthPeriod, type SearchPeriod, type SearchShow } from './search-api';

/** Suggested filters only. The original text stays available for a literal search. */
export interface SearchIntent {
  show: SearchShow;
  direction: 'IN' | 'OUT' | null;
  chatKind: InboxPartyType | null;
  period: SearchPeriod | null;
  /** Empty is meaningful for files, e.g. all attachments from suppliers. */
  words: string;
}

const TYPES = new Map<string, SearchShow>([
  ['pdf', 'PDF'], ['pdfs', 'PDF'], ["pdf's", 'PDF'],
  ['foto', 'IMAGE'], ['fotos', 'IMAGE'], ["foto's", 'IMAGE'], ['afbeelding', 'IMAGE'], ['afbeeldingen', 'IMAGE'],
  ['excel', 'SHEET'], ['xlsx', 'SHEET'], ['xls', 'SHEET'], ['csv', 'SHEET'], ['spreadsheet', 'SHEET'], ['rekenblad', 'SHEET'],
  ['docx', 'DOC'], ['doc', 'DOC'], ['worddocument', 'DOC'], ['tekstbestand', 'DOC'],
  // A generic Dutch 'document' can just as easily be a PDF as a Word file.
  ['bestand', 'FILES'], ['bestanden', 'FILES'], ['document', 'FILES'], ['documenten', 'FILES'],
  ['bijlage', 'FILES'], ['bijlagen', 'FILES'], ['bijlages', 'FILES'],
]);

const RELATIONS = new Map<string, InboxPartyType>([
  ['leverancier', 'SUPPLIER'], ['leveranciers', 'SUPPLIER'], ['klant', 'CUSTOMER'], ['klanten', 'CUSTOMER'],
  ['prospect', 'PROSPECT'], ['prospects', 'PROSPECT'], ['contact', 'CONTACT'], ['contacten', 'CONTACT'],
]);

/** Work in Brussels calendar days, using UTC arithmetic so a DST change never skips a date. */
function relativePeriod(phrase: string, today: string): SearchPeriod {
  const current = phrase.startsWith('deze ') || phrase.startsWith('dit ');
  if (phrase.endsWith('maand')) return monthPeriod(current ? 'this' : 'last', today);
  const date = new Date(today + 'T00:00:00Z');
  const shift = (days: number) => new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  if (phrase.endsWith('week')) {
    const monday = -((date.getUTCDay() + 6) % 7);
    return current
      ? { after: shift(monday), before: today, label: 'Deze week' }
      : { after: shift(monday - 7), before: shift(monday - 1), label: 'Vorige week' };
  }
  if (phrase.endsWith('jaar')) {
    const year = date.getUTCFullYear() - (current ? 0 : 1);
    return { after: year + '-01-01', before: current ? today : year + '-12-31', label: current ? 'Dit jaar' : 'Vorig jaar' };
  }
  const day = shift(phrase === 'vandaag' ? 0 : phrase === 'gisteren' ? -1 : -2);
  return { after: day, before: day, label: phrase[0].toUpperCase() + phrase.slice(1) };
}

/**
 * Read clear Dutch cues without interpreting a lone name, file, address or quoted phrase.
 * Ambiguous alternatives stay literal. Never feed an empty term to a chat search, where
 * the server would ignore the date and direction without a search term.
 */
export function parseSearchIntent(query: string, today?: string): SearchIntent | null {
  const raw = query.trim().replace(/\s+/gu, ' ');
  if (!raw.includes(' ') || /[@/\\"“”„«»]|(?:^| )['‘’]|['‘’](?: |$)|\.[\p{L}\p{N}]{1,12}(?= |$)/u.test(raw)) return null;
  if (/(?:^| )(?:geen|niet|zonder|behalve|of|letterlijk|exact)(?= |$)/iu.test(raw)) return null;

  const intent: SearchIntent = { show: 'ALL', direction: null, chatKind: null, period: null, words: '' };
  let conflict = false;
  function setDirection(value: 'IN' | 'OUT'): void {
    if (intent.direction && intent.direction !== value) conflict = true;
    intent.direction = value;
  }

  let text = raw.replace(/\?$/, '')
    .replace(/(^| )(pdf|excel|word)[-‐‑ ](?=factu(?:ur|ren)|pakbon|offerte|bestand|document|bijlage)/giu,
      (_, space: string, type: string) => space + (type.toLowerCase() === 'word' ? 'docx' : type) + ' ');
  text = text.replace(/(?:^| )(?:(?:van|uit|in|over|op|voor) )?(?:(?:de|het) )?((?:deze|vorige|afgelopen) (?:maand|week)|(?:dit|vorig|afgelopen) jaar|vandaag|gisteren|eergisteren)(?= |$)/giu,
    (_, phrase: string) => {
      if (intent.period) conflict = true;
      intent.period = relativePeriod(phrase.toLowerCase(), today ?? brusselsDay());
      return '';
    });
  text = text.replace(/(?:^| )(van|door|aan|naar) (?:(?:de|een|onze|mijn) )?(leveranciers?|klant(?:en)?|prospects?|contact(?:en)?|mij|ons)(?= |$)/giu,
    (_, via: string, who: string) => {
      const kind = RELATIONS.get(who.toLowerCase());
      if (kind) {
        if (intent.chatKind && intent.chatKind !== kind) conflict = true;
        intent.chatKind = kind;
      }
      const from = /^(van|door)$/i.test(via);
      // 'van ons' and 'aan de klant' both refer to outgoing mail.
      const incoming = kind ? from : !from;
      setDirection(incoming ? 'IN' : 'OUT');
      return '';
    });

  const kept: string[] = [];
  for (const token of text.trim().split(/ +/)) {
    const lower = token.toLowerCase().replace('’', "'");
    const type = TYPES.get(lower);
    if (type) {
      if (intent.show === 'ALL' || intent.show === 'FILES') intent.show = type;
      else if (type !== 'FILES' && type !== intent.show) return null;
      if (/^(de|het|een)$/i.test(kept.at(-1) ?? '')) kept.pop();
      if (/^(als|met|in)$/i.test(kept.at(-1) ?? '')) kept.pop();
    } else if (lower === 'ontvangen' || lower === 'gekregen') setDirection('IN');
    else if (lower === 'verstuurd' || lower === 'verzonden') setDirection('OUT');
    else kept.push(token);
  }
  if (conflict || (intent.show === 'ALL' && !intent.period && !intent.direction)) return null;

  intent.words = kept.join(' ')
    .replace(/^(?:zoek|vind|toon|laat zien)(?: (?:me|mij))?(?: |$)/i, '')
    .replace(/^(?:de|het|een|alle|mijn) (?=factu(?:ur|ren)|pakbon|offerte|order|levering|bestelling)/i, '')
    .replace(/^(?:van|voor|over|met|uit|als|alle|mijn)(?: |$)/, '')
    .replace(/^(factu(?:ur|ren)|pakbon(?:nen)?|offertes?|orders?) (?:van|voor|over) /i, '$1 ')
    .trim();
  if (intent.show !== 'ALL' && /^(?:(?:e-?)?mails?|bericht(?:en)?)$/i.test(intent.words)) intent.words = '';
  return intent.show === 'ALL' && intent.words.length < 2 ? null : intent;
}
