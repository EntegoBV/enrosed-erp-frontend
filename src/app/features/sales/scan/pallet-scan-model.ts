/** A pick follows the server's packing slip. Quantities are outer cartons, never pieces. */
export interface ScanLine {
  productId: number;
  sku: string;
  name: string;
  photoUrl: string | null;
  outer: string | null;
  inner: string | null;
  article: string | null;
  perCarton: number;
  expected: number;
  partials: number[];
  scanned: number;
  lastId: number;
}

export interface ScanUnit { position: number; label: string; type: string | null; lines: ScanLine[] }
export interface ScanState {
  orderId: number;
  number: string;
  trolley: boolean;
  planId: string;
  round: number;
  revision: number;
  changed: boolean;
  blocked: string | null;
  units: ScanUnit[];
  total: number;
  scanned: number;
  previousScanned: number;
  last: { action: string; position: number; productId: number; pieces: number; by: string; at: string } | null;
}

export interface ScanInput {
  requestId: string;
  action: 'SCAN' | 'MANUAL' | 'UNDO' | 'RESTART';
  planId: string;
  round: number;
  position: number;
  productId: number;
  base: number;
  code?: string;
  confirmedPieces?: number;
}

export function gtin(raw: string): string | null {
  const code = raw.trim();
  if (!/^[0-9]{13,14}$/.test(code)) return null;
  let sum = 0;
  for (let i = 0; i < code.length; i++) sum += Number(code[code.length - i - 1]) * (i % 2 ? 3 : 1);
  if (sum % 10) return null;
  return code.length === 14 && code[0] === '0' ? code.slice(1) : code;
}

export function totals(unit: ScanUnit): { scanned: number; expected: number; ready: boolean } {
  const scanned = unit.lines.reduce((a, b) => a + b.scanned, 0);
  const expected = unit.lines.reduce((a, b) => a + b.expected, 0);
  return { scanned, expected, ready: expected > 0 && scanned === expected };
}

export function nextPieces(line: ScanLine): number {
  return line.partials[line.scanned - (line.expected - line.partials.length)] ?? line.perCarton;
}

export type Match = { line: ScanLine; code: string } | { issue: string; target?: number };
export function matchCarton(state: ScanState, unit: ScanUnit, raw: string): Match {
  const code = gtin(raw);
  if (!code) return { issue: 'Ongeldige omdooscode. Scan opnieuw.' };
  const lines = state.units.flatMap(u => u.lines);
  const matches = new Set(lines.filter(line => line.outer === code).map(line => line.productId));
  if (!matches.size) {
    const inner = lines.some(line => line.inner === code || line.article === code);
    return { issue: inner ? 'Artikelcode. Scan de omdoos.' : 'Deze doos hoort niet bij deze order.' };
  }
  if (matches.size !== 1) return { issue: 'Dubbele artikelcode. Controleer het etiket.' };
  const fits = (line: ScanLine) => matches.has(line.productId) && line.scanned < line.expected;
  const line = unit.lines.find(fits);
  if (line) return { line, code };
  const other = state.units.find(u => u.lines.some(fits));
  return other ? { issue: 'Deze doos hoort op ' + other.label + '.', target: other.position }
    : { issue: 'Alle dozen van dit artikel zijn geteld.' };
}

/** Repeated frames do not count as another carton. A fresh presentation must have a clear gap. */
export function cartonSight() {
  let held: string | null = null, clearedAt = 0, frames = 0, last = 0;
  return (raw: string | null, now: number): string | null => {
    if (raw === null) {
      if (!frames) clearedAt = now;
      if (++frames >= 3 && now - clearedAt >= 420 && now - last >= 850) held = null;
      return null;
    }
    frames = 0;
    const code = gtin(raw) ?? raw;
    if (code === held) return null;
    held = code;
    last = now;
    return code;
  };
}
