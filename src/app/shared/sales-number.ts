/*
 * A concept invoice or credit note has no number: it gets the next one of its
 * series only when it leaves concept (issued, marked sent or mailed). Until
 * then the screens show what it is instead of an empty spot. Pure, no Angular.
 */

type Numbered = { number: string | null | undefined; docType?: string | null } | null | undefined;

/** The number, or "Conceptfactuur" / "Conceptcreditnota" ("Concept" for anything else) while it has none. */
export function salesNumber(doc: Numbered): string {
  const number = doc?.number?.trim();
  if (number) return number;
  return doc?.docType === 'CREDITNOTA' ? 'Conceptcreditnota' : doc?.docType === 'FACTUUR' ? 'Conceptfactuur' : 'Concept';
}

/** The number, or "concept" when a concept has none yet: for a sentence that already names the document kind. */
export function salesNumberShort(doc: Numbered): string {
  return doc?.number?.trim() || 'concept';
}
