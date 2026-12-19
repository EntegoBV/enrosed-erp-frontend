/** The plan and the actual load share a single order limit, in outer cartons. */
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
export interface PickInfo {
  id: string;
  title: string;
  by: string;
  at: string;
  revision: number;
  scanned: number;
  pieces: number;
  positions: number;
  archived: boolean;
  orderId: number | null;
  orderNumber: string | null;
  customerId: number | null;
  customer: string | null;
}
export interface PickStart { id: string; create: boolean }
export type PickTool = 'name' | 'article' | 'order' | 'overview';
export interface PickCommand {
  requestId: string;
  action: 'START' | 'SCAN' | 'MANUAL' | 'UNDO' | 'NEW' | 'NAME' | 'ORDER' | 'ARCHIVE' | 'RESTORE';
  base: number;
  position?: number;
  productId?: number;
  code?: string;
  confirmedPieces?: number;
  title?: string;
  customerId?: number;
  targetOrderId?: number;
}
export interface ScanState {
  session?: PickInfo;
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
  free: boolean;
  planAvailable: boolean;
  fitsPlan: boolean;
  orderLines: ScanLine[];
  last: { action: string; position: number; productId: number; pieces: number; by: string; at: string } | null;
}

export interface ScanInput {
  requestId: string;
  action: 'SCAN' | 'MANUAL' | 'UNDO' | 'RESTART' | 'FREE' | 'PLAN' | 'NEW' | 'NAME' | 'ORDER';
  title?: string;
  customerId?: number;
  targetOrderId?: number;
  free: boolean;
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

/** In free mode each pallet only contains actual placements. Combine these with *order-wide*
 * remaining quantities, partial cartons and revision for the selected pallet's controls. */
export function activeUnit(state: ScanState, position: number): ScanUnit | undefined {
  const unit = state.units.find(u => u.position === position);
  if (!unit || !state.free || state.session) return unit;
  const here = new Map(unit.lines.map(line => [line.productId, line.scanned]));
  const lines = state.orderLines.map(line => {
    const scanned = here.get(line.productId) ?? 0;
    return { ...line, scanned, expected: scanned + line.expected - line.scanned };
  }).filter(line => line.expected > 0);
  return { ...unit, lines };
}

export function canAddUnit(state: ScanState): boolean {
  const last = state.units.at(-1);
  return state.free && !state.changed && !state.blocked && (!!state.session || state.scanned < state.total) &&
    state.units.length < 300 && !!last && totals(last).scanned > 0;
}

export function checklist(unit: ScanUnit, free: boolean, filtered: boolean): ScanLine[] {
  if (totals(unit).ready) return unit.lines;
  const pending = unit.lines.filter(line => line.scanned < line.expected);
  if (filtered) return free ? unit.lines.filter(line => line.scanned > 0) : pending;
  return pending.concat(unit.lines.filter(line => line.scanned === line.expected));
}

export function countedPieces(unit: ScanUnit): number {
  return unit.lines.reduce((sum, line) => sum + line.perCarton * line.scanned, 0);
}

export function pickedArticles(units: ScanUnit[]): ScanLine[] {
  const rows = new Map<number, ScanLine>();
  for (const unit of units) for (const item of unit.lines) {
    const scanned = (rows.get(item.productId)?.scanned ?? 0) + item.scanned;
    rows.set(item.productId, { ...item, expected: scanned, scanned });
  }
  return [...rows.values()].sort((a,b) => a.sku.localeCompare(b.sku, 'nl-BE', {numeric: true}));
}

/** Undo uses the actual contents on this pallet. The displayed partials in free mode are order-wide. */
export function undoPieces(state: ScanState, position: number, product: number): number | undefined {
  const last = state.last;
  if (last && last.action !== 'UNDO' && last.position === position && last.productId === product) return last.pieces;
  const line = state.units.find(u => u.position === position)?.lines.find(l => l.productId === product);
  if (!line?.scanned) return undefined;
  return line.partials[line.scanned - 1 - (line.expected - line.partials.length)] ?? line.perCarton;
}

export function nextPieces(line: ScanLine): number {
  return line.partials[line.scanned - (line.expected - line.partials.length)] ?? line.perCarton;
}

export type Match = { line: ScanLine; code: string } | { issue: string; target?: number };
export function matchCarton(state: ScanState, unit: ScanUnit, raw: string): Match {
  const code = gtin(raw);
  if (!code) return { issue: 'Ongeldige omdooscode. Scan opnieuw.' };
  const lines = state.free ? state.orderLines : state.units.flatMap(u => u.lines);
  const matches = new Set(lines.filter(line => line.outer === code).map(line => line.productId));
  if (!matches.size) {
    const inner = lines.some(line => line.inner === code || line.article === code);
    return { issue: inner ? 'Artikelcode. Scan de omdoos.' : 'Deze doos hoort niet bij deze order.' };
  }
  if (matches.size !== 1) return { issue: 'Dubbele artikelcode. Controleer het etiket.' };
  const fits = (line: ScanLine) => matches.has(line.productId) && line.scanned < line.expected;
  const line = unit.lines.find(fits);
  if (line) return { line, code };
  const other = !state.free && state.units.find(u => u.lines.some(fits));
  return other ? { issue: 'Deze doos hoort op ' + other.label + '.', target: other.position }
    : { issue: 'Alle dozen van dit artikel zijn geteld.' };
}

/** Repeated frames do not count as another carton. A fresh presentation must have a clear gap. */
export function cartonSight(accepts: (code: string) => boolean = code => !!gtin(code)) {
  const held = new Set<string>();
  let rejected: string | null = null, clearedAt = 0, frames = 0, last = 0;
  return (raw: string | null, now: number): string | null => {
    if (raw === null) {
      if (!frames) clearedAt = now;
      if (++frames >= 3 && now - clearedAt >= 420 && now - last >= 850) { held.clear(); rejected = null; }
      return null;
    }
    frames = 0;
    const code = gtin(raw) ?? raw;
    if (held.has(code) || code === rejected) return null;
    // Keep the accepted carton latched if a second label briefly crosses the finder.
    if (!accepts(code)) { rejected = code; return code; }
    rejected = null;
    held.add(code);
    last = now;
    return code;
  };
}
