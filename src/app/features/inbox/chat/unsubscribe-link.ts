import type { ChatMessage } from '../../../core/api/chat-api';

/** Sender-supplied data, including List-Unsubscribe. Never fetch, preflight or follow a URL here. */
function httpsLink(raw: string): URL | null {
  const value = raw.trim();
  if (!/^https:\/\/[^/?#]/i.test(value) || /^https:\/\/[^/?#]*@/i.test(value)
    || /[\s\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname)
        || /\.(?:localhost|local|internal|home|lan|localdomain)$/i.test(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

const label = /^(?:afmelden|uitschrijven|unsubscribe(?: here)?|se désabonner|désinscription|abmelden|abbestellen|klik hier om (?:u|je) (?:af te melden|uit te schrijven)|click here to unsubscribe)[.!]?$/iu;

/** Older mail lacks the header. Accept one explicit link from the current mail only, never a reply chain. */
export function unsubscribeLink(mail: ChatMessage, doc?: Document): URL | null {
  if (mail.direction !== 'IN') return null;
  if (mail.unsubscribeUrl?.trim()) return httpsLink(mail.unsubscribeUrl);
  if (!mail.bodyLoaded || !mail.bodyReady || mail.hasQuote || mail.inReplyToId || mail.quotedText?.trim()
      || /^(?:re|fw|fwd|antw|aw|wg|tr)\s*:/i.test((mail.ownSubject || mail.subject || '').trim())) return null;

  const links = new Set<string>();
  if (mail.bodyHtml && doc) {
    // A template's content is inert. Never attach it to the page or resolve relative links against the ERP.
    const template = doc.createElement('template');
    template.innerHTML = mail.bodyHtml;
    for (const link of template.content.querySelectorAll('a[href]')) {
      if (link.closest('blockquote, .gmail_quote, [hidden]')) continue;
      if (label.test((link.textContent ?? '').replace(/\s+/g, ' ').trim())) links.add(link.getAttribute('href') ?? '');
    }
  }
  for (const line of (mail.bodyText || mail.ownText || '').split(/\r?\n/)) {
    if (/^\s*(?:>|-{2,}\s*(?:original message|oorspronkelijk bericht|forwarded message)|(?:van|from|von):)/i.test(line)) break;
    const match = /^(.{1,60}?)\s*:?\s+(https?:\/\/\S+)$/i.exec(line.trim());
    if (match && label.test(match[1].trim())) links.add(match[2]);
  }
  return links.size === 1 ? httpsLink([...links][0]) : null;
}
