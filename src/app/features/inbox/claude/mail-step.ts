import type { ChatMessage, MessageBill } from '../../../core/api/chat-api';
import type { MailIconName } from '../ui/mail-icon';
import type { MailSuggestion } from '../data/mail-suggestion';

/** What a mail asks for (ai-ontwerp 5.3): a bill, a TICA credit note, a price, container papers with a PDF. */
export type StepKind = 'bill' | 'tica' | 'quote' | 'dossier';

export interface MailStep {
  kind: StepKind;
  /** The pill: the verb, or the bill's state when the ERP knows it ("Geboekt", "Op de bank 12 dec"). */
  label: string;
  icon: MailIconName;
  /** The server's bill (C2); null when the local rules found it. */
  bill: MessageBill | null;
  /** As read by the local rules (number, amount): only for the card's lookup without the server's bill. */
  reference: string | null;
  amount: string | null;
}

const SHORT = new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'short', timeZone: 'Europe/Brussels' });

/** "12 dec" */
export function shortDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const at = new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso);
  return Number.isNaN(at.getTime()) ? '' : SHORT.format(at).replace('.', '');
}

/** The bill's state in the words of Betalingen (BESLUITEN-MAIL 10); null while nothing is known. */
export function billState(bill: MessageBill): string | null {
  if (bill.closedBy === 'ERP' || bill.erp?.state === 'PAID') return 'Betaald';
  if (bill.erp?.state === 'BANK') return `Op de bank ${shortDay(bill.erp.on)}`.trim();
  if (bill.erp?.state === 'BOOKED') return 'Geboekt';
  if (bill.closedBy === 'DONE') return 'Afgehandeld';
  return null;
}

/** The server reads the mail (C2) as soon as it says `asksPrice`; until then the local rules of mail-suggestion.ts. */
export function serverReads(mail: ChatMessage): boolean {
  return mail.asksPrice !== undefined && mail.asksPrice !== null;
}

function hasPdf(mail: ChatMessage): boolean {
  return (mail.attachments ?? []).some((file) => !file.inline && file.id > 0 && /\.pdf$/i.test(file.fileName));
}

/**
 * At most one step for a mail of theirs, in the order bill, TICA, price, container (5.3). `newest`: the newest mail
 * from them; older mails only get a bill, TICA or a price. No AI call: the server's reading or the local rule.
 */
export function stepOf(mail: ChatMessage, cue: MailSuggestion | null, newest: boolean): MailStep | null {
  if (mail.direction !== 'IN') return null;
  const server = serverReads(mail);
  const step = (kind: StepKind, label: string, icon: MailIconName, bill: MessageBill | null = null): MailStep =>
    ({ kind, label, icon, bill, reference: cue?.invoiceReference ?? cue?.reference ?? null, amount: cue?.amount ?? null });
  if (server && mail.bill) return step('bill', billState(mail.bill) ?? 'Factuur boeken', 'file', mail.bill);
  if (!server && cue?.paymentReview && cue.kind !== 'tica') return step('bill', 'Factuur boeken', 'file');
  if (cue?.kind === 'tica') return step('tica', 'TICA afrekening', 'quotes');
  if (server ? mail.asksPrice === true : cue?.kind === 'quote' && cue.label === 'Offerteaanvraag') return step('quote', 'Offerte maken', 'quotes');
  if (newest && cue?.kind === 'container' && !cue.paymentReview && hasPdf(mail)) return step('dossier', 'Bij dossier bewaren', 'link');
  return null;
}
