/** Muted, non-status hues for a supplier's or customer's mark; white text reads on each. */
const MARK_HUES = ['#5b7c99', '#8a6d9e', '#6b8f71', '#a07a55', '#4f8a8b', '#9a6b7b', '#7a7f4e', '#6a6fa8'];

export type PartyMark = { initials: string; color: string };

/** A supplier's or customer's mark in a list: the first letters of its first two words, on a colour that stays with its id. */
export function partyMark(id: number, name: string): PartyMark {
  const words = name.normalize('NFD').replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word.charAt(0)).join('').toLocaleUpperCase('nl-BE') || '?';
  const index = ((Number.isFinite(id) ? Math.trunc(id) : 0) % MARK_HUES.length + MARK_HUES.length) % MARK_HUES.length;
  return { initials, color: MARK_HUES[index] };
}
