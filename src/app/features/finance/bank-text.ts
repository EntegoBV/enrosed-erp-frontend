/*
 * The words a bank line shows on a row: a short title (the merchant or the
 * counterparty) and a clean sub (the useful part of the reference). Odoo
 * hands over the bank's raw text: card payments carry the masked card
 * number and the holder's name, transfers repeat the counterparty, the
 * IBAN, the BIC and the clock. The raw reference stays in the detail; this
 * is only what a row reads. Pure and node-tested: no imports.
 */

export interface BankText { title: string; sub: string }

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** A postal token in a card line: 'BE3500', 'NL6711AW', 'LUL2540'. */
const POSTAL = /^(?:[A-Z]{2,3})?\d{4}[A-Z]{0,2}$/;
/** 'Betaling met Apple Pay via Debit Mastercard 06-10-2026 om 15.43 uur' (the wallet part is optional). */
const CARD = /\bBetaling(?: met (.+?))? via (.+?) (\d{2})-(\d{2})-(\d{4})(?: om (\d{2})\.(\d{2}) uur)?/i;
/** Processor prefixes in front of a merchant: 'CCV*Koka House', 'SUMUP *Bakkerij'. */
const PROCESSOR = /^(?:CCV\s*\*|SUMUP\s*\*|SQ\s*\*|ZETTLE_\*?|PAYPAL\s*\*|MOLLIE\s*\*)\s*/i;
const TRANSFER_WORDS = /\b(?:Europese overschrijving|Instantoverschrijving|Overschrijving|Domicili[eë]ring)\b/gi;
const BIC = /\bBIC:?\s*[A-Z0-9]{8,11}\b/gi;
/**
 * An IBAN as banks print it, grouped by four ('NL16 RABO 0326 5687 94') or in one piece: the first group may hold the
 * bank's letters, the later ones are digits, so a word after the IBAN ('PI 20260907') is never taken along.
 */
const IBAN = /\b[A-Z]{2}\d{2} ?[A-Z0-9]{4}(?: ?\d{4}){1,6}(?: ?\d{1,3})?\b/g;
const IBAN_START = /\b[A-Z]{2}\d{2} ?[A-Z0-9]{4}(?: ?\d{4}){1,6}/;
const CLOCK = /\b\d{2}\.\d{2} uur\b/gi;
const CHANNEL = /\bKBC (?:Mobile|Touch)\b/gi;

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** Stray separators left at either end after the cuts. */
const tidy = (text: string): string => squash(text).replace(/^[\s·,;:/-]+|[\s·,;:/-]+$/g, '').trim();
const titleCase = (word: string): string => (word ? word.charAt(0).toLocaleUpperCase('nl-BE') + word.slice(1).toLocaleLowerCase('nl-BE') : '');
const same = (left: string, right: string): boolean => left.toLocaleLowerCase('nl-BE').replace(/[^a-z0-9]/g, '') === right.toLocaleLowerCase('nl-BE').replace(/[^a-z0-9]/g, '');

/** Top-level domains a shop name ends in ('EANcode.nl', 'bol.com'). */
const TLD = 'nl|be|com|eu|de|fr|net|org|io|co|shop|store|app|ai|uk|lu|it|es|pl|at|ch|dk|se|no|fi|ie|pt|cz|online|nu|info|biz|tech|cloud|digital|email|me|tv';
/** A lone domain suffix after a space: 'Ea Ncode .nl', 'Bol .com'. */
const LONE_TLD = new RegExp(`^(.*?\\S)\\s+\\.(${TLD})(?=$|\\s)(.*)$`, 'i');
/** A name that ends in a domain, with at most two cut-off pieces of one to three letters before it: 'Ea Ncode.Nl'. */
const CUT_DOMAIN = new RegExp(`^((?:\\p{L}{1,3}\\s+){1,2})([\\p{L}\\p{N}-]+)\\.(${TLD})$`, 'iu');
const ENDS_IN_TLD = new RegExp(`\\.(${TLD})$`, 'i');
const capital = (text: string): string => text.charAt(0).toLocaleUpperCase('nl-BE') + text.slice(1).toLocaleLowerCase('nl-BE');

/**
 * The name as the bank text itself spells it: the same letters and digits in the same order ('Ea Ncode.Nl' stands in
 * 'EANcode.nl Overschrijving BE66 …' as 'EANcode.nl'). Only a spelling with small letters counts: an all-capitals
 * 'LINC & PARTNERS NV' says nothing about the capitals. Null when the text does not hold it.
 */
function spelledIn(name: string, reference: string): string | null {
  const letters = name.replace(/[^\p{L}\p{N}]/gu, '');
  if (letters.length < 4 || letters.length > 80 || !reference) return null;
  const hit = new RegExp(`(?<![\\p{L}\\p{N}])${[...letters].join("[ .,&'’-]{0,3}")}(?![\\p{L}\\p{N}])`, 'iu').exec(reference);
  /* 'B.V' keeps its last dot. */
  const found = hit ? hit[0] + (/\.\p{L}$/u.test(hit[0]) && reference[hit.index + hit[0].length] === '.' ? '.' : '') : null;
  return found && /\p{Ll}/u.test(found.replace(ENDS_IN_TLD, '')) && !/\s{2}/.test(found) ? found : null;
}

/**
 * A name as the bank wrote it, put back together (pure): Odoo cuts names at capitals and capitalises every piece, so
 * 'EANcode.nl' arrives as 'Ea Ncode.Nl' (or 'Ea Ncode .nl') and 'GmbH' as 'Gmb H'. The bank's own text (`reference`)
 * often still holds the right spelling: that one wins. Else the pieces before a domain suffix are one name
 * ('Eancode.nl') and 'Gmb H' is 'GmbH'. Any other name only loses its double spaces.
 */
export function repairName(name: string, reference = ''): string {
  let text = squash(name).replace(/\bGmb H\b/g, 'GmbH');
  const cut = LONE_TLD.test(text) || CUT_DOMAIN.test(text) || ENDS_IN_TLD.test(text);
  const spelled = cut || /\p{Ll}\s+\p{Lu}(?:\s|$)/u.test(text) ? spelledIn(text, reference) : null;
  /* Never back to a cut one: a name already whole stays, whatever the text holds ('Ea Ncode .nl Instantoverschrijving'). */
  if (spelled && spelled.split(' ').length <= text.split(' ').length && !LONE_TLD.test(spelled) && !CUT_DOMAIN.test(spelled)) return spelled;
  const lone = LONE_TLD.exec(text);
  if (lone) text = squash(`${capital(lone[1].replace(/\s+/g, ''))}.${lone[2].toLowerCase()}${lone[3]}`);
  const domain = CUT_DOMAIN.exec(text);
  if (domain) text = `${capital(domain[1].replace(/\s+/g, '') + domain[2])}.${domain[3].toLowerCase()}`;
  return text.replace(ENDS_IN_TLD, (suffix) => suffix.toLowerCase());
}

/** A stored name Odoo had cut ('Ea Ncode.Nl', 'Verpackung Koch Gmb H') that is this name as its owner writes it. */
export function isCutName(stored: string, written: string): boolean {
  const key = (text: string): string => squash(text).toLowerCase();
  return key(stored) !== key(written) && key(repairName(stored)) === key(written);
}

/** The invoice number a payment names in so many words ('FACTUUR 3024508', 'invoice nr. VF-2026-0024'); null when it names none. */
export function invoiceNumberIn(reference: string): string | null {
  const found = /(?:^|[^\p{L}])\p{L}*(?:factuur|invoice|facture|rechnung)(?:\s*(?:nummer|number|nr|no|n°|#))?[\s.:#-]*((?:\p{L}{1,4}[-/ ]?)?\d[\p{L}\d/-]{2,24})/iu.exec(squash(reference));
  return found ? found[1].replace(/[-/]+$/, '') : null;
}

/** The domain a repaired name is ('Eancode.nl' -> 'eancode.nl'), else null. */
export function domainOfName(name: string): string | null {
  const match = new RegExp(`(?:^|\\s)([\\p{L}\\p{N}][\\p{L}\\p{N}-]*(?:\\.[\\p{L}\\p{N}-]+)*\\.(?:${TLD}))(?=$|[\\s,;])`, 'iu').exec(repairName(name));
  return match ? match[1].toLowerCase() : null;
}

/** A card payment: the merchant as the title, wallet · day time · town as the sub. */
function cardText(reference: string): BankText | null {
  const card = CARD.exec(reference);
  if (!card) return null;
  let before = reference.slice(0, card.index).trim();
  const correction = /^Correctie\b\s*/i.test(before);
  if (correction) before = before.replace(/^Correctie\b\s*/i, '');
  const tokens = before.split(' ').filter(Boolean);
  const postal = tokens.findIndex((token, index) => index > 0 && POSTAL.test(token));
  let merchant = (postal > 0 ? tokens.slice(0, postal) : tokens).join(' ');
  const town = postal > 0 && tokens[postal + 1] ? titleCase(tokens[postal + 1]) : '';
  merchant = merchant.replace(PROCESSOR, '').replace(/\s+\*\s+.*$/, '').trim();
  const [, wallet, cardName, day, month, , hours, minutes] = card;
  const when = `${Number(day)} ${MONTHS[Number(month) - 1] ?? month}${hours && !(hours === '00' && minutes === '00') ? ` ${hours}.${minutes}` : ''}`;
  const sub = [correction ? 'Correctie' : '', squash(wallet || cardName || ''), when, town].filter(Boolean).join(' · ');
  return { title: merchant || 'Kaartbetaling', sub };
}

/** A transfer or anything else: the counterparty as the title, the reference without the bank's furniture as the sub. */
function otherText(counterparty: string, reference: string): BankText {
  const party = repairName(counterparty, reference);
  let rest = reference;
  for (const name of [counterparty, party].filter(Boolean)) {
    /* The name in front, letter by letter: Odoo's 'Linc  Partners Nv' is the text's 'LINC & PARTNERS NV'. */
    const letters = [...name.replace(/[^\p{L}\p{N}]/gu, '')];
    if (!letters.length) continue;
    rest = rest.replace(new RegExp(`^${letters.join("[ .,&'’-]{0,3}")}\\.?(?![\\p{L}\\p{N}])`, 'iu'), '').trim();
  }
  const cleaned = tidy(rest.replace(TRANSFER_WORDS, ' ').replace(BIC, ' ').replace(IBAN, ' ').replace(CLOCK, ' ').replace(CHANNEL, ' '));
  if (party) return { title: party, sub: same(cleaned, party) ? '' : cleaned };
  /* No counterparty: the reference up to the first IBAN or "Betaling" names the line. */
  const cut = Math.min(...[reference.search(IBAN_START), reference.search(/\bBetaling\b/i)].filter((index) => index > 0), reference.length);
  const head = tidy(reference.slice(0, cut).replace(TRANSFER_WORDS, ' '));
  if (!head) return { title: 'Banktransactie', sub: cleaned };
  const sub = tidy(cleaned.startsWith(head) ? cleaned.slice(head.length) : cleaned);
  return { title: head, sub: same(sub, head) ? '' : sub };
}

export function bankTextOf(line: { counterparty?: string | null; reference?: string | null }): BankText {
  const counterparty = squash(line.counterparty ?? '');
  const reference = squash(line.reference ?? '');
  if (!counterparty && !reference) return { title: 'Banktransactie', sub: '' };
  const card = reference ? cardText(reference) : null;
  if (card) return card.sub && same(card.sub, card.title) ? { ...card, sub: '' } : card;
  return otherText(counterparty, reference);
}
