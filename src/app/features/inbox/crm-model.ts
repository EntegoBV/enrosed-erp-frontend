import type { CrmFollowUp, CrmTemplate } from '../../core/api/crm-api';
import type { InboxNote, InboxPartyType, InboxTask, InboxTopic } from '../../core/api/inbox-api';
import { dayWords, euroWords, shiftDay, todayIso, workday } from './inbox-model';

/*
 * The words, tones and small rules of the CRM screens (relations, the card, Opvolgen, the smart chips of a
 * conversation). One word per thing everywhere; nothing here talks to the server.
 */

/* ------------------------------------------------------------------ relations */

/** The word a relation's kind has in the address: /mail/relaties/klant/12. */
export const KIND_WORD: Readonly<Record<InboxPartyType, string>> = { CUSTOMER: 'klant', SUPPLIER: 'leverancier', PROSPECT: 'prospect' };

export function typeOfWord(word: string | null | undefined): InboxPartyType | null {
  return word === 'klant' ? 'CUSTOMER' : word === 'leverancier' ? 'SUPPLIER' : word === 'prospect' ? 'PROSPECT' : null;
}

export function relationLink(type: InboxPartyType, id: number): unknown[] {
  return ['/mail/relaties', KIND_WORD[type], id];
}

/** A customer's CRM status and a prospect's own, in the ERP's words; the tone is a kit pill tone. */
const STATUS: Readonly<Record<string, { label: string; tone: string }>> = {
  NIEUW: { label: 'Nieuw', tone: 'tone-blue' },
  IN_GESPREK: { label: 'In gesprek', tone: 'tone-amber' },
  ACTIEF: { label: 'Actief', tone: 'tone-green' },
  SLAPEND: { label: 'Slapend', tone: 'tone-grey' },
  VERLOREN: { label: 'Verloren', tone: 'tone-danger' },
  NEW: { label: 'Nieuw', tone: 'tone-blue' },
  QUALIFIED: { label: 'Geselecteerd', tone: 'tone-blue' },
  CONTACTED: { label: 'Benaderd', tone: 'tone-amber' },
  INTERESTED: { label: 'Interesse', tone: 'tone-green' },
  NOT_INTERESTED: { label: 'Geen interesse', tone: 'tone-grey' },
  CUSTOMER: { label: 'Klant', tone: 'tone-green' },
  DO_NOT_CONTACT: { label: 'Niet benaderen', tone: 'tone-danger' },
};

export function statusLabel(status: string | null | undefined): string | null {
  return status ? STATUS[status]?.label ?? null : null;
}

export function statusTone(status: string | null | undefined): string {
  return (status && STATUS[status]?.tone) || 'tone-grey';
}

const LANGUAGE: Readonly<Record<string, string>> = {
  nl: 'Nederlands', fr: 'Frans', en: 'Engels', de: 'Duits', es: 'Spaans', pl: 'Pools', pt: 'Portugees', tr: 'Turks', el: 'Grieks',
};

export function languageName(code: string | null | undefined): string | null {
  return code ? LANGUAGE[code.toLowerCase()] ?? null : null;
}

/* ------------------------------------------------------------------ what a mail is about */

export const TOPIC_LABEL: Readonly<Record<InboxTopic, string>> = {
  QUOTE: 'Offerte', ORDER: 'Bestelling', INVOICE: 'Factuur', DELIVERY: 'Levering', COMPLAINT: 'Klacht', SAMPLE: 'Staal of catalogus',
};

export const TOPIC_ICON: Readonly<Record<InboxTopic, string>> = {
  QUOTE: 'sales', ORDER: 'order', INVOICE: 'receipt', DELIVERY: 'truck', COMPLAINT: 'alert', SAMPLE: 'book',
};

/** The topics a template can be for, with the one that only a follow-up asks for. */
export const TEMPLATE_TOPICS: readonly { id: string; label: string }[] = [
  ...(Object.keys(TOPIC_LABEL) as InboxTopic[]).map((id) => ({ id, label: TOPIC_LABEL[id] })),
  { id: 'REMINDER', label: 'Offerte opvolgen' },
];

export const TEMPLATE_LANGUAGES: readonly { id: string; label: string }[] = Object.entries(LANGUAGE).map(([id, label]) => ({ id, label }));

/* ------------------------------------------------------------------ notes */

export const NOTE_LABEL: Readonly<Record<InboxNote['kind'], string>> = { NOTE: 'Notitie', CALL: 'Gebeld', MEETING: 'Gesproken' };
export const NOTE_ICON: Readonly<Record<InboxNote['kind'], string>> = { NOTE: 'note', CALL: 'phone', MEETING: 'customers' };

/* ------------------------------------------------------------------ tasks */

/** "vandaag 14:30", "morgen", "vr 12 dec", "te laat · ma 1 dec"; empty without a day. */
export function taskWhen(task: Pick<InboxTask, 'dueOn' | 'dueTime' | 'due'>, nowMs: number): string {
  if (!task.dueOn) return '';
  const today = todayIso(nowMs);
  const day = task.dueOn === today ? 'vandaag' : task.dueOn === shiftDay(today, 1) ? 'morgen' : task.dueOn === shiftDay(today, -1) ? 'gisteren' : dayWords(task.dueOn, today);
  return task.dueTime ? `${day} ${task.dueTime}` : day;
}

/** The kit tone of a task's day: red when late, amber today, grey otherwise. */
export function taskTone(due: InboxTask['due']): string {
  return due === 'OVERDUE' ? 'tone-danger' : due === 'TODAY' ? 'tone-amber' : 'tone-grey';
}

export interface DayChoice { id: string; label: string; hint: string; date: string | null }

/** The days a task is offered: today, tomorrow, in three days, next week (working days), or none. */
export function taskDays(nowMs: number): DayChoice[] {
  const today = todayIso(nowMs);
  const choice = (id: string, label: string, days: number): DayChoice => {
    const date = days === 0 ? today : workday(shiftDay(today, days));
    return { id, label, hint: days === 0 ? '' : dayWords(date, today), date };
  };
  return [choice('0', 'Vandaag', 0), choice('1', 'Morgen', 1), choice('3', 'Over 3 dagen', 3), choice('7', 'Volgende week', 7), { id: 'none', label: 'Geen dag', hint: '', date: null }];
}

/** The groups of Opvolgen, in order. */
export const TASK_GROUPS: readonly { id: InboxTask['due']; label: string }[] = [
  { id: 'OVERDUE', label: 'Te laat' }, { id: 'TODAY', label: 'Vandaag' }, { id: 'SOON', label: 'Deze week' }, { id: 'LATER', label: 'Later' },
  { id: 'NONE', label: 'Zonder dag' },
];

/* ------------------------------------------------------------------ proposals */

export function followUpTitle(item: CrmFollowUp): string {
  return item.kind === 'REQUEST_OPEN' ? 'Aanvraag wacht op een offerte' : item.kind === 'QUOTE_SEEN' ? 'Offerte bekeken, geen antwoord' : 'Offerte zonder reactie';
}

export function followUpFacts(item: CrmFollowUp): string {
  const days = item.days === 1 ? '1 dag' : `${item.days} dagen`;
  return [item.documentNumber, euroWords(item.amount), days].filter(Boolean).join(' · ');
}

/** The subject of a reminder that starts a new conversation, in the customer's language. */
export function reminderSubject(language: string | null, number: string): string {
  const word: Record<string, string> = { nl: 'Offerte', fr: 'Offre', de: 'Angebot', es: 'Presupuesto', pt: 'Orçamento', pl: 'Oferta', tr: 'Teklif', el: 'Προσφορά' };
  return `${word[(language ?? 'nl').toLowerCase()] ?? 'Quotation'} ${number}`;
}

/** The name a task made from a proposal gets. */
export function followUpTask(item: CrmFollowUp): string {
  return item.kind === 'REQUEST_OPEN' ? `Offerte maken voor aanvraag ${item.documentNumber}` : `Offerte ${item.documentNumber} opvolgen`;
}

/* ------------------------------------------------------------------ templates */

export interface TemplateFacts {
  /** Who the mail greets: a first name or a company; empty when unknown. */
  name: string;
  company: string;
  /** The document the conversation is about, when it names one. */
  number: string;
  /** Who writes. */
  me: string;
}

/**
 * A template with its blanks filled in: {naam}, {bedrijf}, {nummer}, {ik}. An unknown name leaves a clean greeting
 * ("Beste," rather than "Beste ,"); an unknown number or company leaves "…" for the writer to see.
 */
export function fillTemplate(body: string, facts: TemplateFacts): string {
  return body
    .replace(/ ?\{naam\}/g, facts.name ? ` ${facts.name}` : '')
    .replace(/\{bedrijf\}/g, facts.company || '…')
    .replace(/\{nummer\}/g, facts.number || '…')
    .replace(/\{ik\}/g, facts.me);
}

/**
 * The templates a conversation offers by itself, best first: the ones in its language (or meant for every language),
 * the ones about its topic before the general ones. Without one in that language the English ones stand in.
 */
export function templatesFor(all: readonly CrmTemplate[], language: string | null, topic: string | null, limit = 3): CrmTemplate[] {
  const wanted = (language ?? 'nl').toLowerCase();
  let fitting = all.filter((template) => !template.language || template.language === wanted);
  if (!fitting.some((template) => template.language === wanted)) fitting = all.filter((template) => !template.language || template.language === 'en');
  const rank = (template: CrmTemplate): number => (template.topic && template.topic === topic ? 0 : !template.topic ? 1 : 2);
  return fitting.filter((template) => template.topic !== 'REMINDER' || topic === 'REMINDER')
    .filter((template) => rank(template) < 2)
    .sort((a, b) => rank(a) - rank(b) || a.position - b.position)
    .slice(0, limit);
}

/** The first name out of "Sanne de Vries", or the whole of a one-word name; empty for an address. */
export function firstName(name: string | null | undefined): string {
  const text = (name ?? '').trim();
  if (!text || text.includes('@')) return '';
  return text.split(/\s+/)[0];
}

/** A telephone number as a tel: address: digits with a leading plus. */
export function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return 'tel:' + (digits.startsWith('00') ? '+' + digits.slice(2) : digits);
}
