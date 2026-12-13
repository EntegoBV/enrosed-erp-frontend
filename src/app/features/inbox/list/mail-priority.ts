import type { ChatRow } from '../../../core/api/chat-api';
import { splitClosing } from '../data/mail-closing';

export const CATEGORIES = { important:'Belangrijk', sales:'Verkoopkans', payments:'Betaling', tica:'TICA', esta:'ESTA', containers:'Container', other:'Overig' } as const;
export type Category = keyof typeof CATEGORIES;
export const categoryKeys = Object.keys(CATEGORIES) as Category[];
export type CategorizedRow = ChatRow & {manual?: Exclude<Category,'important'>};
const cache = new WeakMap<ChatRow, readonly Category[]>();

/** One payment can also be an ESTA invoice. Never use these hints to authorise an action. */
export function categories(row: CategorizedRow): readonly Category[] {
  const cached = cache.get(row);
  if (cached) return cached;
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
    if (!tags.length && row.party?.type !== 'SUPPLIER' && (row.party?.type === 'PROSPECT' || row.topic === 'QUOTE' || row.topic === 'SAMPLE' ||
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
