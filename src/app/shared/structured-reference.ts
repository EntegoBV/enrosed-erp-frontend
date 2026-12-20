/** A bank may omit the outer marks or the separators. Never extract digits from a larger number, IBAN or word. */
const OGM = /(?:(\+{3}|\*{3})\s*|(?<![\p{L}\p{N}+*]))(\d{12}|\d{3}(?:\s*\/\s*|\s+)\d{4}(?:\s*\/\s*|\s+)\d{5})(?:\s*(\+{3}|\*{3})|(?![\p{L}\p{N}+*]))/gu;
const MARKED_NUMBER = /(?:\+{3}|\*{3})\s*\d|\d\s*(?:\+{3}|\*{3})/;

/** Free text returns null. A damaged or ambiguous reference must not fall back to guessing by name and amount. */
export function structuredReferenceIn(text: string | null | undefined): { reference: string | null } | null {
  if (!text) return null;
  const [hit, other] = text.matchAll(OGM);
  if (!hit) return MARKED_NUMBER.test(text) ? { reference: null } : null;
  const before = text.slice(0, hit.index), after = text.slice(hit.index + hit[0].length);
  if (other || hit[1] !== hit[3] || MARKED_NUMBER.test(before) || MARKED_NUMBER.test(after)
    || (!hit[1] && /\b[A-Z]{2}\d{2}\s+$/i.test(before))) return { reference: null };
  const digits = hit[2].replace(/\D/g, '');
  if ((Number(digits.slice(0, 10)) % 97 || 97) !== Number(digits.slice(10))) return { reference: null };
  return { reference: '+++' + digits.slice(0, 3) + '/' + digits.slice(3, 7) + '/' + digits.slice(7) + '+++' };
}

/** Also find the same reference pasted from a PDF or a bank app. */
export function referenceSearchText(text: string | null | undefined): string {
  const ref = structuredReferenceIn(text)?.reference;
  return ref ? [ref, ref.replace(/\D/g, ''), ref.slice(3, -3).replaceAll('/', ' '), ref.replaceAll('+', '*')].join(' ') : '';
}
