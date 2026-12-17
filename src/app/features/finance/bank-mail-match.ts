/** Evidence is drawn from mail text, names and file names. An AI summary is display-only. */
export interface BankMailInput {
  day: string;
  amountEur: number;
  bankText: string;
  parties: string[];
  documents: string[];
  suggestion?: string;
}

export interface BankMailItem {
  id: number;
  chatKey: string;
  direction: 'IN' | 'OUT';
  sentAt: string;
  party: string;
  email?: string;
  subject: string;
  text: string;
  files: string[];
  summary?: string;
}

/** Letters and digits only: 'Ea Ncode' and 'eancode.nl' both hold 'eancode' (Odoo cuts names at capitals). */
const glued = (text: string): string => normal(text).replace(/ /g, '');
const normal = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const unique = (values: string[]): string[] => [...new Set(values.filter(Boolean))];
const add = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const brussels = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });
const reference = /\b(?:[a-z]{1,6}[-_\/]?\d{3,8}(?:[-_\/]\d{1,8}){0,3}|(?:factuur|invoice|ref|creditnota|afrekening|po|inv|cn|nota|memo|kost)[ .:#-]+\d{4,10}(?:[-_\/]\d{1,8}){0,2})(?![a-z0-9]|[-_\/]\d)|\d{3}\/\d{4}\/\d{5}\b/gi;

/** Skip IBAN fragments, lone years and unlabelled card or account numbers. */
function references(value: string): string[] {
  return (value.match(reference) ?? []).map((part) => part.replace(/^(?:factuur|invoice|ref|creditnota|afrekening|nota|memo|kost)[ .:#-]+/i, ''))
    .filter((part) => !/^(?:19|20)\d{2}$/.test(part) && !/^(?:be|nl|fr|de)\d{5,}$/i.test(part));
}

function containsRef(text: string, ref: string): boolean {
  const tokens = ref.match(/[a-z]+|\d+/gi) ?? [];
  return !!tokens.length && new RegExp('(?:^|[^a-z0-9])' + tokens.join('[ ._/-]?') + '(?![a-z0-9]|[_/-]\\d)', 'i').test(text);
}

export function bankMailPlan(input: BankMailInput) {
  const direct = unique(references(input.bankText));
  const linked = unique(input.documents.flatMap(references));
  const suggested = references(input.suggestion ?? '');
  const refs = unique([...direct, ...linked, ...suggested]);
  /* A domain name searches without its suffix too ('eancode.nl' -> 'eancode'): the stored mail holds it in the sender's address. */
  const names = unique(input.parties.flatMap((party) => [normal(party), normal(party.replace(/\.[a-z]{2,8}$/i, ''))]))
    .filter((word) => word.length >= 4 && /[a-z]/.test(word));
  const amount = Math.abs(input.amountEur).toFixed(2);
  return {
    ...input, direct, linked, suggested, names,
    after: add(input.day, -120), before: add(input.day, 30),
    queries: unique([...refs.slice(0, 2), names[0], amount.replace('.', ','), amount]).slice(0, 4),
    files: unique([refs[0], names[0]]),
  };
}
export type BankMailPlan = ReturnType<typeof bankMailPlan>;

/** Require an explicit euro unit. Grouped and decimal separators can be Dutch or English. */
function euros(text: string): number[] {
  const token = /(?:€|\beur(?:o)?\b)\s*[-+]?\s*(\d{1,3}(?:[ .,'’]\d{3})+(?:[.,]\d\d)?|\d+(?:[.,]\d\d)?)(?![.,]?\d)|(?<![\d.,])(\d{1,3}(?:[ .,'’]\d{3})+(?:[.,]\d\d)?|\d+(?:[.,]\d\d)?)\s*(?:€|eur(?:o)?\b)/gi;
  return Array.from(text.replace(/[\u00a0\u202f]/g, ' ').matchAll(token), (match) => {
    const number = match[1] ?? match[2];
    return Number(number.replace(/\D/g, '')) * (/[.,]\d\d$/.test(number) ? 1 : 100);
  });
}

export function bankMailMatch(plan: BankMailPlan, mail: BankMailItem) {
  const instant = Date.parse(mail.sentAt);
  if (mail.direction !== 'IN' || !mail.chatKey || !Number.isSafeInteger(mail.id) || mail.id <= 0 || !Number.isFinite(instant)) return null;
  const day = brussels.format(instant);
  if (day < plan.after || day > plan.before) return null;
  const text = [mail.subject, mail.text, ...mail.files].join('\n');
  const bank = plan.direct.find((ref) => containsRef(text, ref));
  const linked = plan.linked.find((ref) => containsRef(text, ref));
  const suggested = plan.suggested.find((ref) => containsRef(text, ref));
  const domain = (mail.email?.split('@')[1] ?? '').split('.')[0];
  const sender = ' ' + normal(mail.party + ' ' + domain) + ' ';
  /* Whole words, or the glued name against the glued sender ('ea ncode' ~ 'EANcode.nl', 'eancode' ~ eancode.nl). */
  const senderGlued = glued(mail.party) + ' ' + glued(domain);
  const name = plan.names.some((phrase) => sender.includes(' ' + phrase + ' ') || (glued(phrase).length >= 5 && senderGlued.includes(glued(phrase))));
  const amount = euros(text);
  const target = Math.abs(Math.round(plan.amountEur * 100));
  const exact = amount.includes(target);
  // A suggested document is itself uncertain. Never promote it based on its own reference alone.
  if (!bank && !linked && !(name && exact) && !(suggested && (name || exact))) return null;
  const distance = Math.abs(Date.parse(day) - Date.parse(plan.day)) / 86_400_000;
  const reasons = [
    bank && 'Bankreferentie ' + bank,
    linked && 'Gekoppeld document ' + linked,
    suggested && 'Nummer uit voorstel ' + suggested,
    exact && 'Bedrag komt overeen',
    name && 'Naam komt overeen',
    distance === 0 ? 'Zelfde dag' : distance <= 7 && 'Binnen 7 dagen',
  ].filter(Boolean) as string[];
  const conflict = amount.length > 0 && !exact;
  const score = (bank || linked ? 60 : 0) + (name ? 25 : 0) + (exact ? 40 : 0) + (suggested ? 10 : 0)
    + (distance <= 7 ? 8 : 0) - (conflict ? 25 : 0);
  return { ...mail, day, score, conflict, reasons };
}

export function rankBankMail(plan: BankMailPlan, items: BankMailItem[]) {
  const results = items.map((item) => bankMailMatch(plan, item)).filter((item) => item !== null)
    .sort((a, b) => b.score - a.score || b.sentAt.localeCompare(a.sentAt));
  const seen = new Set<number>();
  return results.filter((mail) => !seen.has(mail.id) && seen.add(mail.id)).slice(0, 5);
}

/** Only stored information via GET. No attachment download, mailbox refresh, AI call or payment mutation. */
export async function searchBankMail(
  plan: BankMailPlan,
  search: Pick<import('../inbox/data/search-api').MailSearchApi, 'chats' | 'files'>,
  chats: Pick<import('../../core/api/chat-api').ChatApi, 'detail'>,
  capabilities: string[],
  current: () => boolean,
) {
  const found = new Map<number, BankMailItem>();
  const rows = new Map<string, import('../../core/api/chat-api').ChatRow>();
  const period = capabilities.includes('files') ? { after: plan.after, before: plan.before, direction: 'IN' as const } : {};
  const pages = await Promise.allSettled(plan.queries.map((q) =>
    search.chats({ q, scope: 'people', withNotices: true, limit: 12, ...period })));
  if (!current()) return null;
  let partial = pages.some((page) => page.status === 'rejected');
  for (const page of pages) {
    if (page.status !== 'fulfilled') continue;
    for (const row of [...(page.value.items ?? []), ...(page.value.notices ?? [])]) rows.set(row.key, row);
    for (const hit of page.value.hits ?? []) {
      if (hit.direction !== 'IN') continue;
      const row = rows.get(hit.chatKey);
      const latest = row?.lastDirection === 'IN' && row.lastMessageAt === hit.sentAt && row.subject === hit.subject;
      const seen = found.get(hit.messageId);
      found.set(hit.messageId, {
        id: hit.messageId, chatKey: hit.chatKey, sentAt: hit.sentAt, direction: hit.direction,
        party: hit.chatName, subject: hit.subject ?? '', files: [],
        text: unique([seen?.text, hit.excerpt].filter(Boolean) as string[]).join('\n'),
        email: row?.counterpartEmail, summary: latest ? row.summary ?? undefined : undefined,
      });
    }
  }
  if (capabilities.includes('files')) {
    const files = await Promise.allSettled(plan.files.map((q) => search.files({ q, limit: 20, ...period })));
    if (!current()) return null;
    partial ||= files.some((page) => page.status === 'rejected');
    for (const page of files) {
      if (page.status !== 'fulfilled') continue;
      for (const file of page.value.items ?? []) {
        if (file.direction !== 'IN') continue;
        const previous = found.get(file.messageId);
        found.set(file.messageId, {
          id: file.messageId, chatKey: file.chatKey, sentAt: file.at, direction: file.direction,
          party: file.fromName || file.chatName, subject: file.subject ?? '', text: '',
          email: rows.get(file.chatKey)?.counterpartEmail, ...previous,
          files: unique([...(previous?.files ?? []), file.fileName]),
        });
      }
    }
  }
  if (pages.every((page) => page.status === 'rejected') && !found.size) throw new Error('Inbox unavailable');
  // A contact may be indexed by sender alone. Read a bounded set of stored messages, never the Gmail bodies endpoint.
  const relevant = rankBankMail(plan, [...found.values()]).map((hit) => hit.chatKey);
  const contacts = [...rows.values()].filter((row) => plan.names.some((name) =>
    (' ' + normal([row.name, row.counterpartName, row.counterpartEmail].join(' ')) + ' ').includes(' ' + name + ' ')));
  const keys = unique([...relevant, ...contacts.map((row) => row.key)]).slice(0, 3);
  const details = await Promise.allSettled(keys.map((key) => chats.detail(key, { html: false, bodies: 12, limit: 12, files: true })));
  if (!current()) return null;
  for (const [index, response] of details.entries()) {
    if (response.status !== 'fulfilled' || response.value?.chat?.key !== keys[index]) { partial = true; continue; }
    const { chat, messages } = response.value;
    for (const message of messages ?? []) {
      if (message.direction !== 'IN') { found.delete(message.id); continue; }
      const previous = found.get(message.id);
      found.set(message.id, {
        id: message.id, chatKey: chat.key, sentAt: message.sentAt, direction: message.direction,
        party: chat.name || message.from?.name || message.from?.email || 'Onbekende afzender', email: message.from?.email ?? chat.counterpartEmail, subject: message.subject ?? '',
        text: (message.ownText ?? message.bodyText ?? previous?.text ?? message.snippet ?? '').slice(0, 16_000),
        files: unique([...(previous?.files ?? []), ...(message.attachments ?? []).filter((file) => !file.inline).map((file) => file.fileName)]),
        summary: message.summary || previous?.summary,
      });
    }
  }
  return { items: [...found.values()], partial };
}
