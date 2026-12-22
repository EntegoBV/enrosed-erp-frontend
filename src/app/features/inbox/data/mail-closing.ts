/** A closing. What follows it decides: "je vous remercie cordialement pour la livraison" goes on and closes nothing. */
const CLOSING = /(?:^|\s)((?:met )?vriendelijke groet(?:en)?|kind regards|best regards|mit freundlichen gr[üu](?:ss|ß)en|(?:bien )?cordialement)(?![\p{L}\p{N}])/giu;
const GOES_ON = /^[ \t]+(?!(?:en|and|et|und|van|vanwege|vanuit|namens|from|on) )\p{Ll}[\p{L}'’]*,? \p{Ll}/u;
const NOTE = /(?:^|\s)(?:(?:p\.?[ \t]*){1,2}s|n\.?[ \t]*b)\b[.:]?|^[ \t]*(?:naschrift|let op|opgelet|nog even|postscript|achtung)\b/im;
const REACH = /@|https?:\/\/|www\.|linkedin:|\btel\b|\bmobile\b|\bwebsite\b|\bfax\b|\be-?mail\b|\bkind regards\b|\bmit freundlichen\b/i;
/** An amount of goods ("box 5" is an address), a price, and a request or a place to deliver to. */
const GOODS = /^[\s•*·–-]*\d[\d.]{0,6} ?[x×] |(?<![\d.,/-])\d[\d.]{0,6} ?(?:[x×](?! ?\d)|stuks?|stk|pcs|pieces|pi[eè]ces?|stück|(?:om)?do(?:os|zen)|dozijn|kisten|bossen|bosjes|colli|[ck]artons?|pallets?|palett\p{L}*|box(?:es)?(?! \d)|bo[iî]tes?|sets?|displays?)(?![\p{L}\p{N}])/iu;
const PRICE = /[€$£] ?\d|\d ?(?:[€$£]|(?:eur|euro|usd)(?!\p{L}))/iu;
const ASKS = /(?:^|[.!?,;:] +)(?:gelieve|graag|please|bitte|merci de|veuillez)(?!\p{L})| (?:aub|svp|pls)(?!\p{L})|leveradres|delivery address|adresse de livraison|lieferadresse/iu;
/** What a company puts under every mail: its disclaimer, its terms and its publicity. */
const COMPANY = new RegExp('(?:dit|deze|this|the|ce|cet|diese[rs]?) (?:e-?)?(?:mail|bericht|message|courriel|nachricht)|vertrouwelijk|[ck]onfiden|vertraulich|geadresseerde|bestemd voor|de afzender|openbaarmaking|privileged|intended|recipient|the sender|prohibited|destinataire|expéditeur|interdite|empfänger|adressat|absender'
  + '|ten onrechte|aansprakelijk|geen rechten|liabilit|responsabilité|haftung|unbefugt|(?:algemene |onze |\\p{L}|-)voorwaarden|terms (?:and|&)|(?:general|trading|our|nos) (?:terms|conditions)|conditions générales|geschäftsbedingungen|eigendom|our property|propriété|eigentum|[ck]apita|virus|privacy|datenschutz|persoonsgegevens|personal data|vos données|unsubscribe|uitschrijven'
  + '|het milieu|environ(?:ne)?ment|umwelt|plan[eè]t|volg (?:je )?ons|follow us|suivez|folgen sie|bezoek on|visit (?:us|our)|visitez|besuchen sie|nieuwsbrief|newsletter|iphone|samsung|outlook|^(?:sent from|envoyé de|verzonden van|verstuurd van|gesendet von)|opening(?:suren|stijden| hours)|öffnungsz|^(?:open|ouvert|geöffnet)\\b', 'iu');
/** The words in small letters, without those of an address: names, functions and streets have few of them. */
const small = (line: string) => line.match(/(?<![\p{L}\p{N}@./-])\p{Ll}[\p{Ll}'’]+(?![\p{L}\p{N}@]|[./-]\p{L})/gu)?.length ?? 0;
/** A telephone number (not a date), an address or a site by itself. */
const reaches = (line: string) => small(line) < 2 && (REACH.test(line) || /(?<!\d)(?!\d\d?[./-]\d\d?[./-]\d{2,4}(?!\d))\d[\d ()./-]{6,}\d/.test(line));

/**
 * The line where a person writes on under a name and address; the number of lines when nobody does. People type above or
 * below the block of their mail program: under its last telephone, address or site a line is theirs unless it reads as a
 * disclaimer or publicity. A slogan that shows is harmless, an order that stays folded is not. Inside the block only
 * goods, a request, a question, a long sentence, one under a first name and one above a blank line (where the block
 * of the program starts) are. `above`: words that stand before it.
 */
function typedAt(lines: readonly string[], above = 0): number {
  const contact = lines.map(reaches);
  const start = contact.indexOf(true);
  const end = contact.lastIndexOf(true);
  let from = 0;
  let company = false;
  let cut = false;
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at].trim();
    const next = (lines[at + 1] ?? '').trim();
    const words = small(line);
    const ended = /[.!:]$/.test(line);
    /* A mail program cuts a long sentence into lines: one of them tells what the others are. */
    const goesOn = line.length > 45 && !ended && !line.endsWith('?');
    company = COMPANY.test(goesOn ? `${line} ${next}` : line) || (cut && company);
    cut = goesOn;
    const says = words > 7 || ASKS.test(line) || (start >= 0 && at > start && line.endsWith(':')) || (at > end ? ended || words > (/\d/.test(line) ? 0 : 1) || PRICE.test(line) : ended ? words > 1 && (above < 2 || !next) : above < 2 && words > 2);
    /* The lines right above it come along ("Rosa 24: 10" without a unit): half an order misleads. */
    if (GOODS.test(line) || line.startsWith('>') || (words > 1 && line.endsWith('?')) || (says && !company)) return from;
    if (company || at <= end) from = at + 1;
    above += line ? line.split(/\s+/).length : 0;
  }
  return lines.length;
}

/** What a person typed under the signature that the server took off ("Bestelling: 10 dozen …"); '' without it. */
export function typedUnder(signature: string): string {
  const lines = signature.split('\n');
  /* The typed name is not in it: it starts with the block. */
  return lines.slice(typedAt(lines, 2)).join('\n').trim();
}

/** Keep the original text for search, translation, copying and the full reader. */
export function splitClosing(text: string): { body:string; signature?:string } {
  for (const match of text.matchAll(CLOSING)) {
    const tail = text.slice(match.index).trim();
    /* No signature is longer, and a long mail with many closings stays quick. */
    const near = tail.slice(0, 5000);
    const [first, ...under] = near.slice(0, NOTE.exec(near)?.index).split('\n');
    const rest = first.slice(match[1].length);
    /* No address behind it, a quoted mail's closing, or a sentence of the writer's. */
    if (!REACH.test(near) || text.slice(text.lastIndexOf('\n', match.index) + 1).startsWith('>') || GOES_ON.test(rest) || GOODS.test(rest) || /\?\s*$/.test(rest) || (ASKS.test(rest) && !COMPANY.test(rest)) || (under.length && small(rest) > 7)) continue;
    const signature = [first, ...under.slice(0, typedAt(under))].join('\n').trim();
    if (signature.length < 72 || !REACH.test(signature)) continue;
    return {body:[text.slice(0, match.index).trim(), tail.slice(signature.length).trim()].filter(Boolean).join('\n\n'), signature};
  }
  return {body:text};
}
