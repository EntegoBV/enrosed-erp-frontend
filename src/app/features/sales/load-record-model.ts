import type { LoadRecordView, LoadUnit, SalesOrderView } from '../../core/api/models';
import { carrierWords, type CarrierWords } from './pallet-calculator-model';
import { palletTypeLabel } from './pallet-stack';
import { plannerLines, plannerSpec, type PlannerLine } from './shipping-planner-model';

/**
 * The laadindeling (2026-12-10, Emre: "moeten we de automatische pallet verdeling nemen of de aangepaste van de order
 * ... manueel aanduiden welke product op welke pallet is terechtgekomen"), free of Angular: which pallets the pakbon
 * prints and where they come from, how a kept record compares with the order, and the words the pakbon sheet shows.
 * A laadindeling is a record of what was loaded, apart from the order: it never changes the price, the freight or the
 * pallet count.
 */

/** Where the pakbon's pallets come from, the server's order (first that applies). */
export type PackingSource = 'record' | 'hand' | 'auto' | 'loose' | 'none';

/** The pallets the pakbon prints, as the server picks them: loose cartons none, else the record, the hand pallets, the automatic ones. */
export function packingUnits(view: SalesOrderView, record: LoadRecordView | null): { source: PackingSource; units: LoadUnit[] } {
  const order = view.order;
  if (order.docType === 'CREDITNOTA') return { source: 'none', units: [] };
  if ((order.loadMode ?? 'PALLETS') !== 'PALLETS') return { source: 'loose', units: [] };
  const words = carrierWords(order.palletProfile);
  if (record?.units.length) {
    return { source: 'record', units: record.units.map((unit, index) => ({ ...unit, label: unit.label.trim() || `${words.label} ${index + 1}` })) };
  }
  if (order.pallets.length) {
    return {
      source: 'hand',
      units: order.pallets.map((pallet, index) => ({
        label: pallet.label.trim() || `${words.label} ${index + 1}`, type: pallet.type || null, heightCm: pallet.heightCm ?? null,
        items: pallet.items.filter((item) => item.cartons > 0).map(({ productId, cartons }) => ({ productId, cartons })), boxes: null,
      })),
    };
  }
  const auto = view.priced.totals.autoPallets ?? [];
  if (!auto.length) return { source: 'none', units: [] };
  const type = palletTypeLabel(order.palletProfile);
  return {
    source: 'auto',
    units: auto.map((pallet, index) => ({
      label: `${words.label} ${index + 1}`, type, heightCm: pallet.heightCm > 0 ? Math.min(400, Math.ceil(pallet.heightCm)) : null,
      items: pallet.items.filter((item) => item.cartons > 0).map(({ productId, cartons }) => ({ productId, cartons })), boxes: null,
    })),
  };
}

/** One product of the order as the laadindeling counts it: all its lines' omdozen together. */
export interface OrderedProduct { productId: number; name: string; sku: string; colour: string; photoUrl: string | null; cartons: number }

/** The order's products with omdozen, in line order (a product on two lines once). */
export function orderedProducts(view: SalesOrderView): OrderedProduct[] {
  const byId = new Map<number, OrderedProduct>();
  for (const line of plannerLines(view, plannerSpec(view)) as PlannerLine[]) {
    const known = byId.get(line.productId);
    if (known) known.cartons += Math.max(0, line.cartons);
    else byId.set(line.productId, { productId: line.productId, name: line.name, sku: line.sku ?? '', colour: line.colour, photoUrl: line.photoUrl, cartons: Math.max(0, line.cartons) });
  }
  return [...byId.values()];
}

/** The pakbon sheet shows the pallets at all: a document with goods on pallets (no credit note, no loose cartons). */
export function palletsOnSlip(view: SalesOrderView): boolean {
  return view.order.docType !== 'CREDITNOTA' && (view.order.loadMode ?? 'PALLETS') === 'PALLETS'
    && orderedProducts(view).some((product) => product.cartons > 0);
}

/** Omdozen per product on these units. */
export function placedCartons(units: readonly Pick<LoadUnit, 'items'>[]): Map<number, number> {
  const placed = new Map<number, number>();
  for (const unit of units) for (const item of unit.items) placed.set(item.productId, (placed.get(item.productId) ?? 0) + item.cartons);
  return placed;
}

function omdozen(count: number): string {
  return `${count.toLocaleString('nl-BE')} ${count === 1 ? 'omdoos' : 'omdozen'}`;
}

/**
 * Where a record no longer matches the order, per product: "2 omdozen Rose staan op geen pallet", "Rose: 3 omdozen
 * meer dan de order", "Rose staat niet meer in de order". Not blocking: the pakbon clips what the order does not charge.
 */
export function recordWarnings(units: readonly Pick<LoadUnit, 'items'>[], ordered: readonly OrderedProduct[]): string[] {
  const placed = placedCartons(units);
  const notes: string[] = [];
  for (const product of ordered) {
    const on = placed.get(product.productId) ?? 0;
    if (on < product.cartons) {
      const loose = product.cartons - on;
      notes.push(`${omdozen(loose)} ${product.name} ${loose === 1 ? 'staat' : 'staan'} op geen pallet`);
    } else if (on > product.cartons) notes.push(`${product.name}: ${omdozen(on - product.cartons)} meer dan de order`);
  }
  const known = new Set(ordered.map((product) => product.productId));
  const gone = [...placed.keys()].filter((productId) => !known.has(productId)).length;
  if (gone) notes.push(gone === 1 ? 'Een product staat niet meer in de order' : `${gone} producten staan niet meer in de order`);
  return notes;
}

/** "Pallet 1 · 3 producten · 42 omdozen". */
export function unitLine(unit: Pick<LoadUnit, 'label' | 'items'>): string {
  const products = new Set(unit.items.map((item) => item.productId)).size;
  const cartons = unit.items.reduce((sum, item) => sum + item.cartons, 0);
  return `${unit.label} · ${products.toLocaleString('nl-BE')} ${products === 1 ? 'product' : 'producten'} · ${omdozen(cartons)}`;
}

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "10 dec 14:20" (24 hours, never AM/PM); the year only when it is not this one. */
export function savedAtText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const two = (value: number) => String(value).padStart(2, '0');
  const year = at.getFullYear() === now.getFullYear() ? '' : ` ${at.getFullYear()}`;
  return `${at.getDate()} ${MONTHS[at.getMonth()]}${year} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The sheet's source line: "Laadindeling bewaard · 10 dec 14:20", "Eigen indeling van de order", "Automatische indeling". */
export function sourceText(source: PackingSource, record: LoadRecordView | null, words: CarrierWords): string {
  switch (source) {
    case 'record': {
      const at = record ? savedAtText(record.savedAt) : '';
      return at ? `Laadindeling bewaard · ${at}` : 'Laadindeling bewaard';
    }
    case 'hand': return 'Eigen indeling van de order';
    case 'auto': return 'Automatische indeling';
    case 'loose': return 'Losse dozen · geen pallets';
    default: return `Geen ${words.other}`;
  }
}

/** The same products with the same omdozen, whatever the order. */
export function sameItems(left: readonly { productId: number; cartons: number }[], right: readonly { productId: number; cartons: number }[]): boolean {
  const sum = (items: readonly { productId: number; cartons: number }[]) => {
    const map = new Map<number, number>();
    for (const item of items) if (item.cartons > 0) map.set(item.productId, (map.get(item.productId) ?? 0) + item.cartons);
    return map;
  };
  const a = sum(left); const b = sum(right);
  return a.size === b.size && [...a].every(([productId, cartons]) => b.get(productId) === cartons);
}

const NUMBERED = /^(Pallet|Kar) \d+$/;

/** Units still called "Pallet n" ("Kar n") follow their place; a name of their own stays. */
export function relabelUnits<T extends { label: string }>(units: readonly T[], word: string): T[] {
  return units.map((unit, index) => {
    const label = unit.label.trim();
    return !label || NUMBERED.test(label) ? { ...unit, label: `${word} ${index + 1}` } : unit;
  });
}
