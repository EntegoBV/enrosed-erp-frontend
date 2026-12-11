import type { LoadRecordView, Product, SalesOrderView } from '../../core/api/models';
import { screenPhotoUrl } from '../../core/api/auth-image';
import { recordFits } from './load-record-model';
import { orderLoad3d, recordLoad3d } from './order-pallets-3d-model';
import { deckOf, settle, solidsOf, type BuilderBox, type BuilderItem } from './pallet-builder-model';
import { BuilderScene } from './pallet-builder-scene';
import { carrierOf } from './pallet-calculator-model';
import { plannerLines, plannerSpec } from './shipping-planner-model';

/**
 * The load plan for a quote or invoice PDF (2026-12-11, Emre: "Wanneer ik offerte of factuur pdf doe wil ik
 * optie om de pallet vulling ook in 3d te kunnen tonen op de pdf").
 *
 * Every pallet of the order is photographed with the 3D of "Pallets in 3D bekijken": the kept laadindeling
 * when it still fits the order, else the order's own pallets loaded as that view loads them. The server has no
 * 3D of its own; it checks the pictures and prints them on a page of their own (POST /api/sales-orders/{id}/pdf).
 * Pallets loaded exactly alike (a full truck of one product) go as one picture with all their numbers.
 *
 * Loaded on demand (with three.js), never with the sales screens.
 */

/** One picture: a pallet, or a run of pallets loaded alike (positions from 1 among `total`). */
export interface LoadPlanPicture {
  image: string;
  positions: number[];
  labels: string[];
  heightCm: number | null;
  items: { productId: number; cartons: number }[];
  /** How full, 0..100: as Palletberekening says "72 % vol", the loaded height or the weight, whichever is nearer its limit. */
  fillPct: number | null;
}

/** The body's loadPlan, as the server reads it. */
export interface LoadPlanBody {
  kar: boolean;
  total: number;
  lengthCm: number;
  widthCm: number;
  units: LoadPlanPicture[];
}

/** The picture's size in pixels: about 270 dpi at two to a row on A4. */
const SIZE_PX = 960;
/** At most this many different pictures: the server takes 60. */
const MAX_PICTURES = 60;
/** "Pallet 3", "Kar 3": names the ERP gave; only those join a run (an own name stays on its own picture). */
const AUTOMATIC = /^(Pallet|Kar) \d+$/;

/** What 3D shows for the order: the kept laadindeling while it fits, else the order's own pallets. */
function loadOf(view: SalesOrderView, products: readonly Product[], record: LoadRecordView | null) {
  const spec = plannerSpec(view);
  const lines = plannerLines(view, spec);
  const productMap = new Map(products.flatMap((product) => (product.id == null ? [] : [[product.id, product] as const])));
  const units = record?.units ?? [];
  const load = units.length && recordFits(view, units) ? recordLoad3d(view, units, spec, lines, productMap)
    : orderLoad3d(view, spec, lines, productMap);
  return { spec, load };
}

/**
 * The pictures of the order's pallets, or null when 3D has none to show. `photoBlob` fetches a product photo
 * behind the login (CatalogApi.photoBlob); a photo that does not come is left off the omdoos' label.
 * Throws when the browser cannot draw 3D (no WebGL).
 */
export async function drawLoadPlan(
  view: SalesOrderView, products: readonly Product[], record: LoadRecordView | null,
  photoBlob: (url: string) => Promise<Blob>,
): Promise<LoadPlanBody | null> {
  const { spec, load } = loadOf(view, products, record);
  if (!load.pallets.length) return null;

  /* Every product once: the labels on the boxes, as the view gives them. */
  const items = new Map<number, BuilderItem>();
  for (const build of load.builds) for (const item of build.items) if (!items.has(item.key)) items.set(item.key, item);

  const urls: string[] = [];
  const [logo, photos] = await Promise.all([image('logo-ui.png'), photosOf([...items.values()], photoBlob, urls)]);

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-${SIZE_PX * 3}px;top:0;width:${SIZE_PX}px;height:${SIZE_PX}px;`
    + 'overflow:hidden;pointer-events:none;opacity:0;contain:strict';
  document.body.appendChild(host);
  let scene: BuilderScene | null = null;
  try {
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--rose').trim() || '#b01f3f';
    scene = new BuilderScene(host, logo, accent, true);
    scene.setCarrier(carrierOf(view.order.palletProfile), spec, deckOf(spec));
    scene.setItems([...items.values()], photos);

    const pictures: LoadPlanPicture[] = [];
    const runs = new Map<string, LoadPlanPicture>();
    for (let index = 0; index < load.pallets.length; index++) {
      const pallet = load.pallets[index];
      const build = load.builds[index];
      if (!build) continue;
      const boxes = settle([...build.boxes], items);
      const counts = new Map<number, number>();
      for (const box of boxes) counts.set(box.key, (counts.get(box.key) ?? 0) + 1);
      /* Omdozen 3D cannot draw (no sizes, too large) still stand on the pallet's list. */
      for (const part of build.missing) counts.set(part.productId, (counts.get(part.productId) ?? 0) + part.cartons);
      const listed = [...counts].map(([productId, cartons]) => ({ productId, cartons }));
      if (!listed.length) continue;
      let top = 0;
      for (const solid of solidsOf(boxes, items)) top = Math.max(top, solid.y + solid.sy);
      const heightCm = boxes.length ? Math.min(400, Math.max(1, Math.ceil(spec.baseHeightCm + top - 1e-6))) : null;
      let weightKg = 0;
      for (const box of boxes) weightKg += items.get(box.key)?.weightKg ?? 0;
      const fillPct = boxes.length ? fillOf(top, weightKg, spec.usableCm, spec.maxWeightKg) : null;
      const label = pallet.label.trim();
      const key = AUTOMATIC.test(label) ? signature(boxes, listed) : null;
      const run = key ? runs.get(key) : undefined;
      if (run) {
        run.positions.push(index + 1);
        run.labels.push(label);
        continue;
      }
      if (pictures.length >= MAX_PICTURES) throw new Error(`Te veel verschillende pallets voor de PDF (meer dan ${MAX_PICTURES})`);
      scene.setBoxes(boxes, items);
      const picture: LoadPlanPicture = { image: scene.snapshot(), positions: [index + 1], labels: [label], heightCm, items: listed, fillPct };
      pictures.push(picture);
      if (key) runs.set(key, picture);
      /* Let the page breathe between pictures: a large order takes a moment. */
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (!pictures.length) return null;
    return {
      kar: carrierOf(view.order.palletProfile) === 'kar', total: load.pallets.length,
      lengthCm: spec.lengthCm, widthCm: spec.widthCm, units: pictures,
    };
  } finally {
    scene?.dispose();
    host.remove();
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

/**
 * How full a pallet is, in whole percents: the loaded height against the loading height above the wood, or the weight
 * against the carrier's limit, whichever is more (Palletberekening's "72 % vol", pallet-calculator-model.ts); 100 from
 * 99,5 % up, never more.
 */
export function fillOf(topCm: number, weightKg: number, usableCm: number, maxWeightKg: number): number {
  const share = Math.max(usableCm > 0 ? topCm / usableCm : 0, maxWeightKg > 0 ? weightKg / maxWeightKg : 0);
  return share >= 0.995 ? 100 : Math.max(0, Math.min(100, Math.round(share * 100)));
}

/** Two pallets are alike when they carry the same omdozen in the same places. */
function signature(boxes: readonly BuilderBox[], items: readonly { productId: number; cartons: number }[]): string {
  const round = (value: number) => Math.round(value * 100);
  const placed = boxes.map((box) => [box.key, round(box.x), round(box.y), round(box.z), box.up, box.turned ? 1 : 0].join(':')).sort();
  const listed = [...items].sort((a, b) => a.productId - b.productId).map((item) => `${item.productId}:${item.cartons}`);
  return `${listed.join(',')}|${placed.join(',')}`;
}

/** The products' photos for the labels, read behind the login as blobs (so the 3D may draw them). */
async function photosOf(items: readonly BuilderItem[], photoBlob: (url: string) => Promise<Blob>, urls: string[]): Promise<Map<number, HTMLImageElement>> {
  const byUrl = new Map<string, number[]>();
  for (const item of items) {
    const url = screenPhotoUrl(item.photo, 'small');
    if (url) byUrl.set(url, [...(byUrl.get(url) ?? []), item.key]);
  }
  const photos = new Map<number, HTMLImageElement>();
  await Promise.all([...byUrl].map(async ([url, keys]) => {
    try {
      const objectUrl = URL.createObjectURL(await photoBlob(url));
      urls.push(objectUrl);
      const loaded = await image(objectUrl);
      if (loaded) for (const key of keys) photos.set(key, loaded);
    } catch {
      /* without its photo the omdoos keeps its name and colour */
    }
  }));
  return photos;
}

function image(source: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const loaded = new Image();
    loaded.onload = () => resolve(loaded.naturalWidth ? loaded : null);
    loaded.onerror = () => resolve(null);
    loaded.src = source;
  });
}
