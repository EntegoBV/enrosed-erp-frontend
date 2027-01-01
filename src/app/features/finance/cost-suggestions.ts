import type { CompanyCost } from '../../core/api/models';

/*
 * What the cost form can guess from earlier bookings: how the last cost to
 * the same supplier was booked, and which booking a new one probably
 * repeats. No runtime imports: the node tests run this file on its own.
 */

export interface PartyDefaults {
  party: string;
  category: string;
  vatPct: number | null;
  salesChannel: string | null;
  lastDate: string;
  count: number;
}

const partyKey = (party: string | null | undefined): string => (party ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('nl-BE');
const cents = (value: number | null | undefined): number => Math.round((Number.isFinite(value as number) ? (value as number) : 0) * 100);

/** A reference as letters and digits only: 'F-2026/0612' and 'f2026 0612' are one number. */
const numberKey = (reference: string | null | undefined): string => (reference ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * One invoice number under two spellings, also when a cost was booked with the bank's words around it ('FACTUUR 3024508
 * internetbankieren' is invoice 3024508): the same, or the longer one holds the other whole. More digits beside it make
 * another number: 2026-12 is not 2026-1, and VF-2026-0024 is not VF-2026-002.
 */
export function sameInvoiceNumber(left: string | null | undefined, right: string | null | undefined): boolean {
  const [shorter, longer] = numberKey(left).length <= numberKey(right).length ? [left, right] : [right, left];
  const short = numberKey(shorter), long = numberKey(longer);
  if (short === long) return /\d/.test(short);
  if (short.length < 5 || short.replace(/\D/g, '').length < 4) return false;
  /* As words of a text: one or more of them together are the number, whatever stands beside them. */
  const words = (longer ?? '').trim().split(/\s+/).map(numberKey);
  for (let from = 0; from < words.length; from++) {
    let glued = '';
    for (let to = from; to < words.length && glued.length < short.length; to++) { glued += words[to]; if (glued === short) return true; }
  }
  /* A number behind letters it was glued to ('FACTUUR3024508', 'INV3024508'); never behind or before more of a number. */
  return /\d/.test(short[0]) && long.endsWith(short) && !/\d/.test(long[long.length - short.length - 1]);
}

/** A number many suppliers give ('12', 'F-7'): it names an invoice only together with its supplier. */
export const commonNumber = (reference: string | null | undefined): boolean => { const key = numberKey(reference); return key.length < 3 || key.replace(/\D/g, '').length < 2; };

/** One token with digits is a number; more words are the bank text a cost was once booked with, which names no invoice. */
const looksLikeNumber = (reference: string | null | undefined): boolean => /^\S*\d\S*$/.test((reference ?? '').trim());

/** Whole days between two ISO days, in either direction. */
function dayDistance(left: string, right: string): number {
  const day = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.abs(Math.round((day(left) - day(right)) / 86_400_000));
}

/** Per supplier the newest booking, and how often the supplier comes back. */
export function partyMemory(costs: readonly CompanyCost[]): Map<string, PartyDefaults> {
  const memory = new Map<string, PartyDefaults>();
  const newestFirst = [...costs].sort((left, right) => right.date.localeCompare(left.date) || (right.id ?? 0) - (left.id ?? 0));
  for (const cost of newestFirst) {
    const key = partyKey(cost.party);
    if (!key) continue;
    const known = memory.get(key);
    if (known) { known.count += 1; continue; }
    memory.set(key, { party: (cost.party ?? '').trim().replace(/\s+/g, ' '), category: cost.category, vatPct: cost.vatPct,
      salesChannel: cost.salesChannel, lastDate: cost.date, count: 1 });
  }
  return memory;
}

export function partyDefaults(memory: ReadonlyMap<string, PartyDefaults>, party: string | null | undefined): PartyDefaults | null {
  return memory.get(partyKey(party)) ?? null;
}

/** The suppliers in use, the most frequent first: the suggestions of the "Aan wie" field. */
export function knownParties(memory: ReadonlyMap<string, PartyDefaults>): string[] {
  return [...memory.values()].sort((left, right) => right.count - left.count || left.party.localeCompare(right.party, 'nl')).map((row) => row.party);
}

/**
 * Bookings the draft probably repeats: the same supplier and the same amount, with the same invoice number, the same
 * day, or within six weeks of each other while one of the two has no number. Two other numbers on two other days are
 * two invoices (a subscription bills the same amount every month).
 */
export function duplicateCandidates(draft: Pick<CompanyCost, 'id' | 'party' | 'amountExclEur' | 'reference' | 'date' | 'foreign'>,
                                    costs: readonly CompanyCost[]): CompanyCost[] {
  const key = partyKey(draft.party);
  const amount = cents(draft.amountExclEur);
  if (!key || amount <= 0 || !draft.date) return [];
  const numbered = looksLikeNumber(draft.reference);
  /* The same receipt in yuan may be booked at another rate. */
  const same = (cost: CompanyCost): boolean => cents(cost.amountExclEur) === amount || (!!draft.foreign?.amount && cost.foreign?.currency === draft.foreign.currency && cents(cost.foreign.amount ?? 0) === cents(draft.foreign.amount));
  const repeats = (other: string | null, days: number): boolean => sameInvoiceNumber(draft.reference, other) || days === 0 || (days <= 45 && (!numbered || !looksLikeNumber(other)));
  return costs.filter((cost) => cost.id !== draft.id && partyKey(cost.party) === key && same(cost)
    && repeats(cost.reference, dayDistance(cost.date, draft.date)))
    .sort((left, right) => dayDistance(left.date, draft.date) - dayDistance(right.date, draft.date));
}
