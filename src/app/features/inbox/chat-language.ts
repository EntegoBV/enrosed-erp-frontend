import type { ComposerAside } from './data/chat-drafts';

/*
 * A quick guess at the language a mail is written in, from its small words (the server's InboxInsights.language works
 * the same way). The chat uses it per mail: a mail that reads as Dutch offers no translation (also not in a chat whose
 * language is French), and a French mail in a chat whose language nobody knows yet does. It runs on what the screen
 * already holds: the text, or the first words of a mail whose body is not read yet.
 */

/** Words that one language uses a lot; a word some languages share counts for each of them. */
const WORDS: Readonly<Record<string, ReadonlySet<string>>> = {
  nl: words('de het een en ik je jij jullie we wij u uw is zijn niet dat die dit deze voor met van op te er maar ook nog wel graag groeten groet '
    + 'bedankt dank prima goed hallo hoi beste dag alvast mvg vriendelijke hartelijke bestelling levering offerte factuur kunnen kunt kan heb '
    + 'hebben hebt wordt worden zou mag als om naar bij uit aan nu al geen meer even morgen vandaag wanneer welke hoeveel stuks mijn ons onze '
    + 'wat hoe ja nee zo heel veel'),
  en: words('the and a i you your we our us is are was for with of to in on at please thanks thank regards best hello hi dear would could can will '
    + 'this that these have has order invoice quote delivery kind sincerely looking forward my me it be not from all if'),
  fr: words('le la les et vous nous est sont pour avec de des du un une merci bonjour cordialement votre vos notre nos je pas que qui sur dans '
    + 'parfait oui commande devis livraison on au aux ce cette bien salutations'),
  de: words('der die das und sie wir ist sind für mit von zu ein eine nicht danke grüße gruß hallo ihre ihr unser unsere bitte auch noch '
    + 'bestellung lieferung angebot rechnung vielen freundlichen ich auf dem den des'),
  es: words('el la los las y usted ustedes nosotros es son para con de del un una gracias hola saludos su sus nuestro pedido entrega factura '
    + 'presupuesto por que muy'),
  it: words('il lo la gli le e voi noi è sono per con di del della un una grazie buongiorno saluti cordiali vostro nostro ordine consegna '
    + 'fattura preventivo che non'),
  pt: words('o a os as e você vocês nós é são para com de do da um uma obrigado obrigada olá cumprimentos seu sua nosso nossa encomenda '
    + 'entrega fatura orçamento que não'),
  pl: words('i w z na do nie jest są dla dziękuję dzień dobry pozdrawiam zamówienie dostawa faktura oferta proszę że to się'),
  tr: words('ve bir bu için ile da de değil teşekkürler teşekkür merhaba saygılarımızla sipariş teslimat fatura teklif lütfen çok'),
};

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(' '));
}

/** Two lower-case letters for the language a text reads as; null when its words do not tell (too short, a mix, another script). */
export function guessLanguage(text: string | null | undefined): string | null {
  return detectLanguage(text, false);
}

/**
 * A generated draft knows its language, including very short replies. A changed or restored text must speak for
 * itself. Leave uncertain manual messages to the server, which also knows the thread and the relation.
 */
export function outgoingLanguage(body: string, source?: Pick<ComposerAside, 'given' | 'language' | 'swapped'> | null): string | null {
  const text = body.trim();
  if (!text) return null;
  const code = source?.language?.trim().toLowerCase();
  if (code && !source?.swapped && source?.given?.trim() === text && (code === 'el' || Object.hasOwn(WORDS, code))) return code;
  const history = /(?:^|\n)\s*(?:>|-{2,}\s*(?:original message|oorspronkelijk bericht|forwarded message|doorgestuurd bericht)|on .+ wrote:|op .+ schreef .+:)/i;
  const ownWords = text.slice(0, 800).split(history, 1)[0];
  return detectLanguage(ownWords.replace(/(?:https?:\/\/|www\.|\S+@)\S+/gi, ' '), true);
}

function detectLanguage(text: string | null | undefined, outgoing: boolean): string | null {
  const sample = (text ?? '').slice(0, 800).toLowerCase();
  if (!sample.trim()) return null;
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  const greek = sample.match(/[Ͱ-Ͽἀ-῿]/g)?.length ?? 0;
  if (letters >= 12 && greek * 2 > letters) return 'el';
  const score = new Map<string, number>();
  let count = 0;
  for (const word of sample.split(/[^\p{L}]+/u)) {
    if (!word) continue;
    count++;
    for (const [language, known] of Object.entries(WORDS)) if (known.has(word)) score.set(language, (score.get(language) ?? 0) + 1);
  }
  let best: string | null = null;
  let top = 0;
  let second = 0;
  for (const [language, value] of score) {
    if (value > top) {
      second = top;
      top = value;
      best = language;
    } else if (value > second) {
      second = value;
    }
  }
  if (!best) return null;
  if (outgoing) return top >= 3 && top * 2 >= second * 3 ? best : null;
  /* Clearly ahead of the runner-up, as the server asks; a short mail ("Bedankt!", "Merci") may say it with one word nobody else shares. */
  if (top >= (count < 14 ? 2 : 3) && top * 10 >= second * 13) return best;
  return count < 14 && second === 0 ? best : null;
}

/** Whether a kept "translation" is the mail's own text again (asked of a mail that was Dutch already): it then shows nothing new. */
export function sameText(translation: string, own: string | null | undefined): boolean {
  const flat = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const a = flat(translation);
  const b = flat(own ?? '');
  const length = Math.min(a.length, b.length, 160);
  return length >= 12 && a.slice(0, length) === b.slice(0, length);
}
