/**
 * R8: what Claude changed in a text. A word LCS between the text it was made from and the new text: the words of the new
 * text outside the common part are marked (soft rose), the count is "4 woorden anders". Part of the panel's lazy chunk.
 */

export interface WordDiff {
  /** [start, end) in the new text: the changed or new words, neighbours merged with the space between them. */
  marks: [number, number][];
  /** The larger of words added and words taken out. */
  changed: number;
}

/** A piece of the text on screen: plain, changed by Claude (`new`), or a gap Claude left (`gap`, amber, on top). */
export interface TextPart {
  text: string;
  mark: 'new' | 'gap' | null;
}

/** Above this many cells the comparison is left out (no marks, no count): a very long text stays fast. */
const MAX_CELLS = 600_000;

export function wordDiff(before: string, after: string): WordDiff | null {
  const old = [...before.matchAll(/\S+/g)].map((match) => match[0]);
  const fresh = [...after.matchAll(/\S+/g)];
  const n = old.length;
  const m = fresh.length;
  if (n * m > MAX_CELLS) return null;
  /* lengths[i][j]: the common part of old[i..] and fresh[j..], one row of (m + 1) per i. */
  const width = m + 1;
  const lengths = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] = old[i] === fresh[j][0]
        ? lengths[(i + 1) * width + j + 1] + 1
        : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  const kept = new Uint8Array(m);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (old[i] === fresh[j][0]) { kept[j] = 1; i++; j++; }
    else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i++;
    else j++;
  }
  const common = lengths[0] ?? 0;
  const marks: [number, number][] = [];
  for (let k = 0; k < m; k++) {
    if (kept[k]) continue;
    const start = fresh[k].index;
    const end = start + fresh[k][0].length;
    const last = marks[marks.length - 1];
    if (last && k > 0 && !kept[k - 1]) last[1] = end;
    else marks.push([start, end]);
  }
  return { marks, changed: Math.max(m - common, n - common) };
}

/** "4 woorden anders", "1 woord anders", "Niets veranderd". */
export function changedWords(count: number): string {
  return count === 0 ? 'Niets veranderd' : count === 1 ? '1 woord anders' : `${count} woorden anders`;
}

/** The text in pieces: Claude's gaps (amber) over its changes (rose) over the rest. */
export function textParts(text: string, gaps: readonly string[], marks: readonly [number, number][]): TextPart[] {
  if (!gaps.length && !marks.length) return [{ text, mark: null }];
  const flags = new Uint8Array(text.length);
  for (const [start, end] of marks) flags.fill(1, start, end);
  if (gaps.length) {
    const pattern = new RegExp(gaps.map((gap) => gap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    for (const match of text.matchAll(pattern)) flags.fill(2, match.index, match.index + match[0].length);
  }
  const parts: TextPart[] = [];
  let at = 0;
  for (let k = 1; k <= text.length; k++) {
    if (k < text.length && flags[k] === flags[at]) continue;
    parts.push({ text: text.slice(at, k), mark: flags[at] === 2 ? 'gap' : flags[at] === 1 ? 'new' : null });
    at = k;
  }
  return parts;
}
