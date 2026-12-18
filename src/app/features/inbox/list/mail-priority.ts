import type { ChatRow } from '../../../core/api/chat-api';
import { splitClosing } from '../data/mail-closing';

export const CATEGORIES = { important:'Belangrijk', sales:'Verkoopkans', payments:'Betaling', tica:'TICA', esta:'ESTA', containers:'Container', other:'Overig' } as const;
export type Category = keyof typeof CATEGORIES;
/** A category's word in the address (?cat=). */
export const CATEGORY_WORDS: Record<Category, string> = { important:'belangrijk', sales:'verkoopkansen', payments:'betalingen', tica:'tica', esta:'esta', containers:'containers', other:'overig' };
export function categoryOf(word: string | null): Category | null {
  return (Object.keys(CATEGORY_WORDS) as Category[]).find(key => CATEGORY_WORDS[key] === word) ?? null;
}
export const categoryKeys = Object.keys(CATEGORIES) as Category[];
export type CategorizedRow = ChatRow & {manual?: Exclude<Category,'important'>};
const cache = new WeakMap<ChatRow, readonly Category[]>();

/** [] means explicitly unclassified. Only a missing/null list allows the legacy text rules. */
export function canCategorize(row: ChatRow): boolean {
  if (row.kind === 'INTERNAL' || row.tags?.length === 0) return false;
  // A cached row from before kind: use only an exact own domain on an address chat.
  return !!row.kind || !/^e-[^@]+@enrosed\.(com|be)$/i.test(row.key);
}

/** One payment can also be an ESTA invoice. Never use these hints to authorise an action. */
export function categories(row: CategorizedRow): readonly Category[] {
  if (!canCategorize(row)) return [];
  const cached = cache.get(row);
  if (cached) return cached;
  /* Capability `categories`: the server sorted every mail (CONTRACT-MAIL 2); its tags stand, the rules below are for an older server. */
  if (row.tags) {
    const tags = row.tags.filter((tag): tag is Category => tag in CATEGORIES);
    const own = row.manual && row.manual !== 'other' && !tags.includes(row.manual) ? [row.manual, ...tags.filter(tag => tag !== 'other')] : tags;
    const result = own.length ? own : ['other' as Category];
    cache.set(row, result);
    return result;
  }
  const tags: Category[] = [];
  const from = [row.name, row.counterpartEmail].join(' ');
  const sender = from + ' ' + (row.subject || '');
  const text = [row.subject, splitClosing(row.preview || row.snippet || '').body, row.summary].join(' ');
  if (/\btica\b/i.test(sender)) tags.push('tica');
  if (/\besta\b/i.test(from) || /\besta[\s-]+(?:logistics|transport)\b/i.test(row.subject) || /\bESTA\b/.test(row.subject)) tags.push('esta');
  if (/\b(?:containers?|b\/l|bill of lading|fcl|lcl|[a-z]{3}u\s?\d{7})\b/i.test(text)) tags.push('containers');
  if (row.lastDirection !== 'OUT') {
    const excluded = /\b(?:credit[ -]*(?:nota|note|memo|factuur)|kredietnota|note de crédit|avoir|gutschrift|doorleverfactu(?:ur|ren)|douane|customs|invoice copy|copy of .*invoice|factuur(?:aanvraag|verzoek)|factuur (?:opsturen|ontvangen|bezorgen)|send (?:me |us )?(?:a |an |the )?invoice)\b/i.test(text);
    if (!excluded && (row.topic === 'INVOICE' || /\b(?:(?:transport|container|vracht|inkoop|eind|voorschot)?factuur|invoice|facture|rechnung|betaalverzoek|aanbetaling|payment|betaling|pro[ -]?forma|betalingsherinnering|aanmaning|openstaand saldo|deposit|balance due)\b/i.test(text))) tags.push('payments');
    // Product announcements often include "wholesale" or "catalogue". Only
    // an actual buying enquiry should override evidence of a supplier pitch.
    const buying = /\b(?:offerteaanvraag|prijsaanvraag|request for (?:a )?(?:quote|quotation)|please (?:send|provide) (?:us )?(?:your |a )?(?:quote|quotation|catalogue|prices)|(?:wij|ik) (?:willen|wil) (?:graag )?(?:bestellen|inkopen)|demande de devis)\b/i.test(text);
    const promotion = /\b(?:new arrivals?|our latest collection|we (?:are (?:a |an )?|specialize in )(?:manufacturer|factory|supplier)|leverancier .{0,55}(?:meldt|presenteert|biedt|introduceert|promoot)|nieuwsbrief|unsubscribe|uitschrijven|onze nieuwe collectie)\b/i.test(text);
    if (!tags.length && row.party?.type !== 'SUPPLIER' && (!promotion || buying) && (buying || row.party?.type === 'PROSPECT' || row.topic === 'QUOTE' || row.topic === 'SAMPLE' ||
      /\b(?:offerte(?:aanvraag)?|prijs(?:aanvraag|lijst|opgave)?|interesse|reseller|wholesale|quote|quotation|catalog(?:ue|us)?|verdeler|revendeur|devis|wederverkoper|inkoopprijzen|dealer|tarifs?)\b/i.test(text))) tags.push('sales');
  }
  if (row.manual === 'other') tags.length = 0;
  else if (row.manual) {
    const at = tags.indexOf(row.manual);
    if (at >= 0) tags.splice(at,1);
    tags.unshift(row.manual);
  }
  if (!tags.length) tags.push('other');
  if (row.urgent || row.starred || (row.lastDirection !== 'OUT' && tags[0] !== 'other')) tags.push('important');
  cache.set(row, tags);
  return tags;
}
export function badge(row: ChatRow): {key: Category; label:string} | null {
  const tags = categories(row);
  const key = tags.find(tag => tag !== 'other');
  return key ? {key, label:CATEGORIES[key] + (key !== 'payments' && tags.includes('payments') ? ' · Betaling' : '')} : null;
}

/** One pass through loaded results. A newer message makes a visited conversation eligible again. */
export function nextUnreadChat(rows: readonly CategorizedRow[], current: string | null, visited: ReadonlyMap<string,string>): CategorizedRow | null {
  let fallback: CategorizedRow | null = null;
  for (const row of rows) {
    if (row.key === current || row.archived || !(row.unread > 0) || visited.get(row.key) === (row.lastMessageAt ?? '')) continue;
    if (categories(row).includes('important')) return row;
    fallback ??= row;
  }
  return fallback;
}
