import type { ChatDetail, ChatMessage } from '../../../core/api/chat-api';
import type { InboxMoment, InboxTask } from '../../../core/api/inbox-api';

/** Local cues for a reviewer. Nothing here authorises a payment or identifies an ERP record. */
export interface MailSuggestion {
  kind: 'tica' | 'freightQuote' | 'freightInvoice' | 'container' | 'invoice' | 'quote' | 'task';
  label: string;
  reason: string;
  taskTitle: string;
  paymentReview: boolean;
  amount?: string;
  reference?: string;
  invoiceReference?: string;
}

const history = /^(?:-{2,}\s*(?:original message|oorspronkelijk bericht|forwarded message|doorgestuurd bericht)|(?:on|op|le|am) .{1,190} (?:wrote|schreef|a écrit|schrieb).{0,80}:|(?:from|van|de|von)\s*:.+@|--$)/iu;
const signOff = /(?:^|\s)(?:met (?:de |een )?(?:vriendelijke|hartelijke|collegiale) groet(?:en)?|m\.?v\.?g\.?|(?:kind|best|warm) regards|best wishes|yours sincerely|mit freundlichem gru(?:ß|ss)|mit freundlichen grü(?:ß|ss)en|cordialement|bien à vous|sincères salutations)(?=$|[\s,.:/!|])/iu;
const acknowledgement = /^(?:ok[ée]?|akkoord|duidelijk|bedankt|(?:hartelijk |veel )?dank(?: ?je ?wel| ?u ?wel)?|thanks|thank you|merci|goed ontvangen|in orde)[\s,!.]*$/i;
const credit = /\b(?:credit[ -]?(?:nota|note|memo|factuur)|kredietnota|gutschrift|note de crédit|avoir n[°º])\b/i;
const invoice = /\b(?:(?:transport|container|vracht|inkoop|verkoop|eind|voorschot)?factuur(?:nummer|nr)?|pro[ -]?forma(?:factuur)?|invoice|facture|rechnung|factura|fattura|inv[- ]\d+)\b/i;
const quote = /\b(?:(?:transport|vracht|prijs)?offerte(?:aanvraag|nummer)?|prijs(?:opgave|aanvraag)|quot(?:e|ation)|devis|angebot|rfq)\b/i;
const requestQuote = /\b(?:offerteaanvraag|prijsaanvraag|request for (?:a )?quot(?:e|ation)|rfq|demande de devis|(?:graag|kan|kun|kunt|kunnen|zou|zouden|willen|mogen|ontvang|stuur|vraag)\b.{0,65}\b(?:offerte|prijsopgave)|(?:please (?:send|provide)|can you|could you|would you)\b.{0,65}\bquot(?:e|ation)|please quote)\b/i;
const requestInvoice = /\b(?:factuur(?:aanvraag|verzoek)|(?:graag|kan|kun|kunt|kunnen|zou|zouden|willen|mogen|ontvang|stuur|vraag)\b.{0,50}\bfactuur\s+(?:ontvangen|opsturen|sturen|bezorgen|mailen)|(?:send|receive|provide) (?:us |me )?(?:a |an |the |your )?invoice)\b/i;
const payment = /\b(?:betaal(?:verzoek|herinnering|bewijs)|(?:container)?betaling(?:s?(?:verzoek|herinnering|bewijs))?|te betalen|gelieve te betalen|openstaand bedrag|voorschot|payment|please pay|amount due|balance due|payable|aanbetaling|acompte|demande de paiement|zahlungsaufforderung)\b/i;
const transport = /\b(?:transport(?:offerte|factuur|kosten|tarief)?|vervoer|(?:zee|lucht)?vracht(?:offerte|factuur|kosten)?|freight|shipping|forwarding|logistiek|logistics|expeditie|zending|zeetransport)\b/i;
const container = /\b(?:containers?(?:betaling|factuur|nummer|documenten|transport)?|bill of lading|packing list|sea waybill|arrival notice|telex release)\b/i;
const estaReference = /\besta\s+ref(?:erence|erentie)?\.?\s*[:#-]?\s*\d{5,16}\b/i;
const arrival = /\b(?:eta|verwachte aankomstdatum|estimated arrival)\b.{0,30}?\b(\d{1,2}[-./]\d{1,2}[-./]\d{2,4}|\d{4}[-./]\d{1,2}[-./]\d{1,2})\b/i;
const customs = /\b(?:douane(?:documenten|formaliteiten|aangifte)?|inklaring|invoerformaliteiten|customs|doorverkocht|doorverkoop)\b/i;
const resaleInvoice = /\b(?:doorlever(?:ings)?|doorverkoop)[ -]?factu(?:ur|ren)\b/i;
const loadingReference = /\b(?:laad(?:[ -]*(?:en|of|\/) *los)?|los)[ -]?referentie(?:s)?\b/i;
const checkDocument = /\b(?:klopt|kloppen|correct|juist|juiste|in orde)\b/i;
const requestDocument = /\b(?:bijvoegen|bijsluiten|bezorgen|aanleveren|opsturen|doorsturen|toesturen|sturen|verstrekken|mailen|toevoegen|ontvangen|nodig|please (?:send|provide|attach))\b/i;
const action = /\b(?:kun(?:t|nen)?|kan|wil(?:t|len)?) (?:je|jij|u|jullie)\b.{0,80}\b(?:bevestigen|controleren|nakijken|terugbellen|opvolgen|doorgeven|sturen|bezorgen|aanpassen|inplannen|laten weten)\b|\b(?:graag (?:een |uw |jullie )?(?:bevestiging|reactie|terugkoppeling)|please (?:confirm|check|review|send|call|advise)|could you (?:confirm|send|check)|merci de confirmer)\b/i;

/** Prefer the stored author's part. Never parse an HTML body, a translation, the conversation history or a PDF. */
function currentBody(text: string): string {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n|\r/)) {
    const line = raw.trim();
    if (history.test(line) || line.startsWith('>')) break;
    // Some plain text previews join a multilingual signature onto the final sentence.
    const end = line.search(signOff);
    if (end !== -1) {
      lines.push(line.slice(0, end).trimEnd());
      break;
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function one(values: string[]): string | undefined {
  const unique = new Set(values);
  return unique.size === 1 ? values[0] : undefined;
}

function referenceOf(text: string, kind: MailSuggestion['kind']): string | undefined {
  const source = text.replace(/[ _\t]+/g, ' ').toUpperCase();
  if (kind === 'tica') {
    const memos = source.matchAll(/\b(?:CREDIT[ -]?(?:MEMO|NOTE|NOTA|FACTUUR)|KREDIETNOTA) *(?:(?:NR|NO|NUMMER|NUMBER)\.?)? *[:#-]? *(\d{4,16})\b(?![-/]|[.,]\d| *(?:EUR|USD|GBP|€|£|\$))/g);
    const numbers = [...memos].map(match => match[1]);
    if (numbers.length) return one(numbers);
  }
  if (kind === 'container') {
    const codes = source.match(/\b[A-Z]{3}[UJZ][ -]?\d{6}[ -]?\d\b/g);
    const orders = source.match(/\bPO-\d{4}-\d{2,8}\b/g);
    if (orders && new Set(orders).size > 1) return;
    if (codes) return one(codes.map(code => code.replace(/[ -]/g, '')));
    if (orders) return one(orders);
  }
  // A carrier's reference identifies a shipment. The separate invoice number is for the invoice finder.
  if (kind === 'freightInvoice' || kind === 'freightQuote' || kind === 'container' || estaReference.test(source)) {
    const shipments = source.matchAll(/\b(?:ESTA REF(?:ERENCE|ERENTIE)?|REF(?:ERENCE|ERENTIE) *(?:NUMBER|NUMMER|NO|NR))\.? *[:#-]? *(\d{5,16})\b(?![-/]|[.,]\d)/g);
    const numbers = [...shipments].map(match => match[1]);
    if (numbers.length) return one(numbers);
  }
  const codes = source.match(/\b(?:EST|ESTA|ENR|VF|CN|INV|FA|OF|PO)[-/]\d{2,12}(?:[-/]\d{1,10})?\b/g);
  if (codes) return one(codes);
  const numbers = source.matchAll(/\b(?:CREDIT[ -]?(?:NOTA|NOTE)|KREDIETNOTA|FACTUUR|INVOICE|RECHNUNG|OFFERTE|QUOTATION|TICA) *(?:(?:NR|NO|NUMMER|NUMBER)\.?)? *[:#-]? *(\d{4,16}(?:[-/]\d{1,10})?)\b(?![-/]|[.,]\d| *(?:EUR|USD|GBP|€|£|\$))/g);
  return one([...numbers].map(match => match[1]));
}

// The invoice finder must never receive a container, purchase order or quotation as its search term.
function invoiceReferenceOf(text: string): string | undefined {
  const source = text.replace(/[ _\t]+/g, ' ').toUpperCase();
  // Lists often omit the invoice prefix on the second and following numbers.
  if (/\d{3,16} *(?:, |[;&+]| EN | AND | \/ ) *\d{3}/.test(source)) return;
  const codes: string[] = source.match(/\b(?:INV|FA|VF|CN|FAC|FT)[-/]\d{2,12}(?:[-/]\d{1,10})?\b(?![-/]|[.,]\d)/g) ?? [];
  const labelled = source.matchAll(/\b(?:(?:TRANSPORT|CONTAINER|VRACHT|INKOOP|VERKOOP|EIND|VOORSCHOT)?FACTUUR|INVOICE|RECHNUNG|FACTURE|FACTURA|FATTURA|PRO[ -]?FORMA(?:FACTUUR)?) *(?:(?:NR|NO|NUMMER|NUMBER)\.?)? *[:#-]? *((?:ESTA?[-/])?\d{4,16}(?:[-/]\d{1,10})?)\b(?![-/]|[.,]\d| *(?:EUR|USD|GBP|€|£|\$))/g);
  for (const match of labelled) codes.push(match[1]);
  return one(codes);
}

// Keep the original notation. Do not select one of several amounts or guess currencies from a bare dollar sign.
const currency = /(?:EUR|USD|GBP|US\$|€|£)/i;
const amount = /(?:\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d{1,3}(?:,\d{3})+(?:\.\d{2})?|(?:\d{1,3}(?: \d{3})+|\d{1,10})(?:[,.]\d{2})?)/;
const money = new RegExp(`(?<![\\w.,+−-])(?:[−-]? *${currency.source} *[−-]? *${amount.source}|[−-]?${amount.source} *${currency.source})(?!\\w|[.,]\\d| +\\d)`, 'gi');

function amountOf(body: string): string | undefined {
  const value = body.replace(/[\u00a0\u202f \t]+/g, ' ');
  const hits = value.match(money);
  if (!hits || /\d\s*\$|\$\s*\d/i.test(value.replace(/US\$/gi, 'USD'))) return;
  if (/(?:\b(?:EUR|USD|GBP|CHF|CNY|RMB|HKD|CAD|AUD|DKK|SEK|NOK)\b|\p{Sc})/iu.test(value.replace(money, ''))) return;
  return one(hits.map(hit => hit.trim().replace(/ +/g, ' ')));
}

function classify(mail: ChatMessage, subject: string, body: string, names: string, inherited: boolean): Pick<MailSuggestion, 'kind' | 'label' | 'reason' | 'taskTitle' | 'paymentReview'> | null {
  const sender = [mail.from?.name, mail.from?.email?.split('@').at(-1)].join(' ');
  // On replies, the old subject can identify the shipment but is not itself a new document.
  const primary = [inherited ? '' : subject, names].join('\n').replace(/_/g, ' ');
  const text = [primary, body].join('\n');
  const context = inherited ? subject + '\n' + text : text;
  const shipment = transport.test(context);
  const esta = /\besta(?:trans(?:port)?|logistics|shipping)?\b/i.test(sender) || (shipment && /\besta\b/i.test(context)) || estaReference.test(context);
  const isContainer = container.test(text) || /\b[A-Z]{3}[UJZ][ -]?\d{6}[ -]?\d\b/i.test(text);
  const pays = payment.test(text);
  const isCredit = credit.test(text);
  const isInvoice = invoice.test(names) || (invoice.test(text) && !requestInvoice.test(text));
  const hasQuote = quote.test(text) || ((shipment || esta) && /\b(?:tarief|tarieven|rate|rates)\b/i.test(text));
  const asksQuote = requestQuote.test(text) && !quote.test(names);

  if (isCredit && (/\btica\b/i.test(context) || /\btica(?:trendstrade)?\b/i.test(sender))) {
    return { kind: 'tica', paymentReview: false, label: 'TICA-creditnota', reason: 'De mail noemt TICA en een creditnota. Vergelijk het nummer en het bedrag met de afrekening.', taskTitle: 'TICA-creditnota controleren' };
  }
  const message = (inherited ? body : subject + ' ' + body).replace(/\s+/g, ' ');
  const checks = checkDocument.test(message) && (message.includes('?') || action.test(message));
  const asksForDocs = requestDocument.test(message) && /\b(?:factu(?:ur|ren)|document(?:en|s)?|invoices?)\b/i.test(message);
  if (resaleInvoice.test(message) || (customs.test(context) && (asksForDocs || checks))) {
    return { kind: 'task', paymentReview: false, label: 'Douanedocumenten',
      reason: 'Controleer de doorverkoop en welke documenten de douane nodig heeft.', taskTitle: 'Douanedocumenten controleren' };
  }
  if (loadingReference.test(message)) {
    return { kind: 'task', paymentReview: false, label: 'Laad- en losreferentie',
      reason: 'Controleer de gevraagde referentie bij de zending voordat je antwoordt.', taskTitle: 'Laad- en losreferentie doorgeven' };
  }
  if (checks && (invoice.test(context) || /\bfacturen\b/i.test(context))) {
    return { kind: 'task', paymentReview: false, label: 'Factuurcontrole',
      reason: 'De afzender vraagt of de factuur klopt. Vergelijk het document met de bestelling.', taskTitle: 'Factuurgegevens controleren' };
  }
  const eta = arrival.exec(message);
  if (eta && (esta || shipment || container.test(context)) && !pays && !isInvoice) {
    return { kind: 'container', paymentReview: false, label: 'Aankomst zending',
      reason: 'De mail noemt ' + eta[1] + ' als verwachte aankomstdatum. Controleer de planning in het inkoopdossier.', taskTitle: 'Aankomstdatum controleren' };
  }
  if (requestInvoice.test(text) && !invoice.test(names)) {
    return { kind: 'task', paymentReview: false, label: 'Factuurverzoek', reason: 'De afzender vraagt om een factuur. Controleer welk document bedoeld is.', taskTitle: 'Factuurverzoek opvolgen' };
  }
  if (esta || shipment) {
    if (hasQuote && (!isInvoice || (quote.test(primary) && !invoice.test(primary)))) {
      return { kind: 'freightQuote', paymentReview: false, label: asksQuote ? 'Transportaanvraag' : 'Transportofferte',
        reason: asksQuote ? 'Er wordt een prijs voor transport gevraagd. Controleer de route en het volume.' : 'De mail noemt een transporttarief of offerte. Vergelijk de route, het tarief en eventuele toeslagen.',
        taskTitle: asksQuote ? 'Transportofferte aanvragen' : 'Transportofferte vergelijken' };
    }
    if ((isInvoice || pays) && (esta || !isContainer || /\b(?:transportfactuur|vrachtfactuur|freight invoice)\b/i.test(primary))) {
      return { kind: 'freightInvoice', paymentReview: true, label: isInvoice ? 'Transportfactuur' : 'Transportbetaling',
        reason: 'Controleer de vervoerder, de zending en het bedrag aan de hand van de originele documenten.',
        taskTitle: isInvoice ? 'Transportfactuur controleren' : 'Transportbetaling controleren' };
    }
  }
  if (isContainer) {
    return { kind: 'container', paymentReview: pays || isInvoice, label: pays ? 'Containerbetaling' : 'Containerdocumenten',
      reason: 'Vergelijk de vermelde container of zending met de inkooporder en de bijlagen.',
      taskTitle: pays ? 'Containerbetaling controleren' : 'Containerdocumenten controleren' };
  }
  if (isCredit || (isInvoice && (!asksQuote || invoice.test(primary)))) {
    const label = isCredit ? 'Creditnota' : 'Factuur';
    return { kind: 'invoice', paymentReview: true, label, reason: 'Controleer het documentnummer, de afzender en het bedrag in het ERP.', taskTitle: label + ' controleren' };
  }
  if (hasQuote) {
    return { kind: 'quote', paymentReview: false, label: asksQuote ? 'Offerteaanvraag' : 'Offerte',
      reason: asksQuote ? 'De afzender vraagt om een prijs. Controleer de artikelen, aantallen en levertermijn.' : 'De mail verwijst naar een offerte. Kijk na of er een reactie nodig is.',
      taskTitle: asksQuote ? 'Offerte voorbereiden' : 'Offerte controleren' };
  }
  if (pays) return { kind: 'task', paymentReview: true, label: 'Betaling', reason: 'De tekst gaat over een betaling. Controleer de documenten en de betalingsstatus.', taskTitle: 'Betalingsstatus controleren' };
  if (action.test(body)) return { kind: 'task', paymentReview: false, label: 'Opvolgtaak', reason: 'De afzender vraagt om een concrete actie of bevestiging.', taskTitle: 'Verzoek opvolgen' };
  return null;
}

export function suggestMail(mail: ChatMessage, detail?: Pick<ChatDetail, 'chat'>): MailSuggestion | null {
  if (mail.direction !== 'IN' || detail?.chat.kind === 'INTERNAL') return null;
  const fullSubject = mail.ownSubject ?? mail.subject ?? '';
  const raw = fullSubject.slice(0, 400).trim();
  const subject = raw.replace(/^(?:(?:re|fw|fwd|aw|wg|tr|antw|sv|rv|doorst)\s*:\s*)+/i, '').trim();
  const fullBody = mail.ownText ?? mail.bodyText;
  const body = currentBody((fullBody ?? (mail.hasQuote ? '' : mail.snippet) ?? '').slice(0, 5000));
  const files = (mail.attachments ?? []).filter(file => !file.inline);
  const names = files.slice(0, 30).map(file => file.fileName.slice(0, 220)).join('\n').replace(/_/g, ' ');
  const reply = raw !== subject || mail.inReplyToId != null || mail.startsThread === false || acknowledgement.test(body.trim());
  const hasDocument = files.some(file => !/\.(?:png|jpe?g|gif|webp|svg)$/i.test(file.fileName));
  const cue = classify(mail, subject, body, names, reply && !hasDocument);
  if (!cue) return null;
  // A snippet or truncated input may hide a different amount or order. Leave both fields for the reviewer.
  const complete = mail.bodyLoaded !== false && mail.bodyReady !== false && fullSubject.length <= 400
    && (fullBody != null ? fullBody.length <= 5000 : !mail.snippet)
    && files.length <= 30 && files.every(file => file.fileName.length <= 220);
  const source = [subject, names, body].join('\n');
  const invoiceReference = complete && cue.paymentReview ? invoiceReferenceOf(source) : undefined;
  const reference = complete ? referenceOf(source, cue.kind) : undefined;
  const titleSubject = /(?:\w+:\/\/|www\.|mailto:)/i.test(subject) ? '' : subject.replace(/\s+/g, ' ').slice(0, 100);
  const suffix = reference || titleSubject;
  const amount = complete ? amountOf(body) : undefined;
  return { ...cue, taskTitle: [cue.taskTitle, suffix].filter(Boolean).join(' · ').slice(0, 200), amount, reference, invoiceReference };
}

/** Reuse the open follow-up for this conversation, or an exact match for this proposal in the current relationship. */
export function openMailTask(tasks: readonly InboxTask[], mail: ChatMessage, suggestion: MailSuggestion): InboxTask | undefined {
  return tasks.find(task => !task.doneAt && (task.threadId === mail.threadId || (!!suggestion.reference && task.title === suggestion.taskTitle)));
}

/** Only explicit ERP ids in the participant's activity or a previous outgoing mail. Never derive a route from a filename or a number in text. */
export function suggestedSale(mail: ChatMessage, suggestion: MailSuggestion, sent: readonly ChatMessage[], events: readonly InboxMoment[]) {
  if (!['invoice', 'quote', 'task'].includes(suggestion.kind)) return null;
  const matches = new Map<number, string>();
  const ref = suggestion.reference?.toUpperCase();
  function remember(id: number | null, number: string | null): void {
    if (id == null || !Number.isSafeInteger(id) || id < 1 || !number?.trim()) return;
    if (!ref || ref === number.trim().toUpperCase()) matches.set(id, number.trim());
  }
  for (const previous of sent) {
    if (previous.direction === 'OUT' && previous.threadId === mail.threadId && Date.parse(previous.sentAt) <= Date.parse(mail.sentAt)) {
      remember(previous.erpDocumentId, previous.erpDocumentNumber);
    }
  }
  if (ref && /^(?:ENR|VF|CN)-\d{4}-\d+$/.test(ref)) {
    for (const event of events) remember(event.documentId, event.documentNumber);
  }
  if (matches.size !== 1) return null;
  const [id, number] = [...matches][0];
  return { id, number };
}
