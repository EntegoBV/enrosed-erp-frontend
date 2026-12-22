import type { LoadRecordView, LoadUnit, OrderPallet, SalesOrderView } from '../../core/api/models';
import { carrierWords, type CarrierWords } from './pallet-calculator-model';
import { palletTypeLabel } from './pallet-stack';
import { plannerLines, plannerSpec, type PlannerLine } from './shipping-planner-model';

/**
 * The laadindeling (2026-12-10, Emre: "moeten we de automatische pallet verdeling nemen of de aangepaste van de order
 * ... manueel aanduiden welke product op welke pallet is terechtgekomen"), free of Angular: which pallets the pakbon
 * prints and where they come from, how a kept record compares with the order, and the words the pakbon sheet shows.
 * A laadindeling is a record of what was loaded, apart from the order: it never changes the price, the freight or the
 * pallet count. On a concept (2026-12-11) Bewaren also makes the pallets the order's own layout (layoutFromUnits), which
 * does count; there the record must match those pallets one by one (recordFits), unless they are fixed (layoutFixed).
 */

/** Where the pakbon's pallets come from, the server's order (first that applies). */
export type PackingSource = 'record' | 'hand' | 'auto' | 'loose' | 'none';

/**
 * The pallets the pakbon prints, as the server picks them (QuoteService.slipUnits): loose cartons none, else the record
 * while it fits the order (recordFits), the hand pallets, the automatic ones.
 */
export function packingUnits(view: SalesOrderView, record: LoadRecordView | null): { source: PackingSource; units: LoadUnit[] } {
  const order = view.order;
  if (order.docType === 'CREDITNOTA') return { source: 'none', units: [] };
  if ((order.loadMode ?? 'PALLETS') !== 'PALLETS') return { source: 'loose', units: [] };
  const words = carrierWords(order.palletProfile);
  if (record?.units.length && recordFits(view, record.units)) {
    return { source: 'record', units: record.units.map((unit, index) => ({ ...unit, label: unit.label.trim() || `${words.label} ${index + 1}` })) };
  }
  return plannedUnits(view);
}

/** The order's own pallets, as the pakbon prints them without a laadindeling: the hand pallets, else the automatic ones. */
function plannedUnits(view: SalesOrderView): { source: PackingSource; units: LoadUnit[] } {
  const order = view.order;
  const words = carrierWords(order.palletProfile);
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

/**
 * A document whose pallets stay as they are, a concept too: half of a split order, a quote with its invoice, agreed
 * payments, goods that left. The server refuses another layout there (SalesOrderService.layoutFixed), so Bewaren keeps
 * the record only.
 */
export function layoutFixed(view: SalesOrderView): boolean {
  const order = view.order;
  return !!(view.fulfillment || view.invoicedAsId || view.advanceAgreement || view.settlement || view.reportBacked
    || order.paidAt || order.goodsShippedAt || order.signedByName);
}

/**
 * A laadindeling counts only while it carries exactly the omdozen per product the order's own pallets carry, as the
 * server judges it (QuoteService.recordFits; 2026-12-10, ENR-2026-0043: kept on 5 pallets, the order then grew to 6 and
 * the 3D and the pakbon left 22 omdozen out). Without pallets of the order to compare with it stands.
 */
export function recordFits(view: SalesOrderView, units: readonly Pick<LoadUnit, 'items'>[]): boolean {
  const planned = plannedUnits(view).units;
  if (!planned.length) return true;
  /* A concept is still being planned (2026-12-11: 3D Bewaren there makes its pallets the order's own layout): the record
     must stand pallet by pallet as the order's own pallets do, so a layout changed after it, or Automatisch again, wins. */
  if (view.order.status === 'CONCEPT' && !layoutFixed(view)) {
    const filled = <T extends Pick<LoadUnit, 'items'>>(list: readonly T[]) => list.filter((unit) => unit.items.some((item) => item.cartons > 0));
    const kept = filled(units); const own = filled(planned);
    return kept.length === own.length && kept.every((unit, index) => sameItems(unit.items, own[index].items));
  }
  return sameItems(units.flatMap((unit) => unit.items), planned.flatMap((unit) => unit.items));
}

/** Every omdoos of the order on a pallet, none more: the record may be kept (Aanduiden, 3D). */
export function recordComplete(view: SalesOrderView, units: readonly Pick<LoadUnit, 'items'>[]): boolean {
  const planned = plannedUnits(view).units;
  return !planned.length || sameItems(units.flatMap((unit) => unit.items), planned.flatMap((unit) => unit.items));
}

/**
 * The kept pages as the order's own pallets (2026-12-11: Bewaren on a concept makes them its hand layout, Zelf indelen):
 * label, type and items as kept, the measured height when there is one, which the server keeps within the document's
 * height (a top a rounding above it counts as the height itself). A page clearly higher is refused by name.
 */
export function layoutFromUnits(view: SalesOrderView, units: readonly LoadUnit[]): { pallets: OrderPallet[] } | { error: string } {
  const spec = plannerSpec(view);
  const max = spec.maxHeightCm;
  const high = units.find((unit) => unit.heightCm != null && unit.heightCm > max + 1);
  if (high) return { error: `${high.label} is te hoog: ${high.heightCm!.toLocaleString('nl-BE')} cm, max ${max.toLocaleString('nl-BE')} cm` };
  const type = palletTypeLabel(view.order.palletProfile);
  return {
    pallets: units.map((unit) => ({
      id: null, label: unit.label, type: unit.type || type, source: null,
      heightCm: unit.heightCm == null ? null : Math.max(Math.ceil(spec.baseHeightCm), Math.min(unit.heightCm, Math.floor(max))),
      items: unit.items.filter((item) => item.cartons > 0).map(({ productId, cartons }) => ({ productId, cartons })),
    })),
  };
}

/** "116 omdozen, de order telt er 107": what a laadindeling that no longer fits carries against the order's pallets; null when it fits. */
export function recordMismatchText(view: SalesOrderView, record: LoadRecordView | null): string | null {
  if (!record?.units.length || recordFits(view, record.units)) return null;
  const count = (units: readonly Pick<LoadUnit, 'items'>[]) => units.reduce((sum, unit) => sum + unit.items.reduce((part, item) => part + Math.max(0, item.cartons), 0), 0);
  const kept = count(record.units);
  const wanted = count(plannedUnits(view).units);
  return kept === wanted ? 'andere indeling dan de order' : `${omdozen(kept)}, de order telt er ${wanted.toLocaleString('nl-BE')}`;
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
