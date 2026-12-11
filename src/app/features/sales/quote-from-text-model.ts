import type { Customer, Product } from '../../core/api/models';
import type { ErpLineUnit, ErpOrderLine } from '../../core/api/erp-ai-api';

/*
 * "Offerte uit tekst of bestand" (AI in de ERP, 2026-12-11), the pure part: which customer the read name is, how a
 * read quantity becomes a line quantity, and the lines a quote gets. A sales line counts in the product's sales unit
 * (pieces, or displays on a display basis); the server rounds it up to the order step on save.
 *
 *   PIECE    as is; on a display basis divided by the display's pieces (a remainder is rounded up and marked)
 *   CARTON   × the carton content (carton.piecesPerCarton is in sales units, as the server reads it)
 *   DISPLAY  as is on a display basis; × the display's pieces on a piece basis; a product without a display: marked
 *   PACKAGE  as DISPLAY; a gift box holds one piece, so as is
 *   UNKNOWN  as is, marked
 *
 * A marked quantity is kept as read and says why, so he looks at it before the quote is made.
 */

/** Legal forms and filler that say nothing about which customer it is. */
const FILLER = new Set(['bv', 'nv', 'bvba', 'srl', 'sprl', 'sa', 'sas', 'sarl', 'gmbh', 'ag', 'kg', 'ug', 'ltd', 'llc', 'inc', 'vof', 'cv', 'commv',
  'spa', 'srls', 'oy', 'ab', 'as', 'aps', 'co', 'the', 'de', 'het', 'van', 'en', 'and', 'et', 'und']);

/** Lower case, accents and punctuation gone, legal forms and filler left out. */
export function nameWords(text: string | null | undefined): string[] {
  return (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').split(' ').filter((word) => word && !FILLER.has(word));
}

/**
 * The one customer the read name points at, or null: the same words, else the only company holding every read word,
 * else the only company whose every word was read ("Bloemen Verhoeven Zaltbommel" for "Verhoeven Bloemen BV"), else
 * the only contact person with the read words. Two candidates on a rung: no choice (he picks).
 */
export function matchCustomer(name: string | null | undefined, customers: readonly Customer[]): Customer | null {
  const read = nameWords(name);
  if (!read.length) return null;
  const key = read.join(' ');
  const rungs: ((customer: Customer) => boolean)[] = [
    (customer) => nameWords(customer.company).join(' ') === key,
    (customer) => { const own = new Set(nameWords(customer.company)); return read.every((word) => own.has(word)); },
    (customer) => { const own = nameWords(customer.company); return own.length > 0 && own.every((word) => read.includes(word)); },
    (customer) => { const own = new Set(nameWords(customer.contact)); return own.size > 0 && read.every((word) => own.has(word)); },
  ];
  for (const rung of rungs) {
    const found = customers.filter((customer) => customer.id != null && rung(customer));
    if (found.length === 1) return found[0];
    if (found.length > 1) return null;
  }
  return null;
}

/** A read quantity in the product's sales unit. */
export interface SalesQuantity {
  quantity: number | null;
  /** How it came about, when it was converted: "2 omdozen × 24". */
  from: string | null;
  /** Why to look again, when the unit did not convert cleanly. */
  unsure: string | null;
}

type UnitProduct = Pick<Product, 'packaging' | 'carton'>;

function whole(value: number | null | undefined, min: number): number | null {
  return value != null && Number.isSafeInteger(value) && value >= min ? value : null;
}

const nl = (value: number): string => value.toLocaleString('nl-BE');
const many = (count: number, one: string, other: string): string => `${nl(count)} ${count === 1 ? one : other}`;

/** The read quantity in this product's sales unit; `pieces` names one piece in plural ("stuks", "bowls"). */
export function salesQuantity(product: UnitProduct, quantity: number | null, unit: ErpLineUnit, pieces = 'stuks'): SalesQuantity {
  const read = whole(quantity, 1);
  if (read === null) return { quantity: null, from: null, unsure: 'Aantal niet gelezen' };
  const packaging = product.packaging;
  const displayKind = packaging?.kind === 'DISPLAY';
  const displayBasis = displayKind && packaging?.salesUnit === 'DISPLAY';
  const perDisplay = displayKind ? whole(packaging?.piecesPerUnit, 2) : null;
  const perCarton = whole(product.carton?.piecesPerCarton, 1);
  const keep = (unsure: string): SalesQuantity => ({ quantity: read, from: null, unsure });
  switch (unit) {
    case 'PIECE':
      if (!displayBasis) return { quantity: read, from: null, unsure: null };
      if (perDisplay === null) return keep('Per display verkocht: aantal overgenomen');
      if (read % perDisplay === 0) return { quantity: read / perDisplay, from: `${nl(read)} ${pieces} ÷ ${nl(perDisplay)}`, unsure: null };
      return { quantity: Math.ceil(read / perDisplay), from: `${nl(read)} ${pieces} ÷ ${nl(perDisplay)}`, unsure: `Geen heel aantal displays van ${nl(perDisplay)}` };
    case 'CARTON':
      if (perCarton === null) return keep('Doosinhoud onbekend: aantal overgenomen');
      return { quantity: read * perCarton, from: `${many(read, 'omdoos', 'omdozen')} × ${nl(perCarton)}`, unsure: null };
    case 'DISPLAY':
    case 'PACKAGE':
      if (displayBasis) return { quantity: read, from: null, unsure: null };
      if (perDisplay !== null) return { quantity: read * perDisplay, from: `${many(read, 'display', 'displays')} × ${nl(perDisplay)}`, unsure: null };
      if (packaging?.kind === 'GIFT_BOX') return { quantity: read, from: null, unsure: null };
      return keep(unit === 'DISPLAY' ? 'Geen display: aantal overgenomen' : 'Verpakking onbekend: aantal overgenomen');
    default:
      return keep('Eenheid niet gelezen: aantal overgenomen');
  }
}

/** One read line as the review sheet holds it. */
export interface QuoteTextRow {
  key: number;
  line: ErpOrderLine;
  productId: number | null;
  /** In the product's sales unit; null while unknown. */
  quantity: number | null;
  from: string | null;
  unsure: string | null;
  /** Typed by hand: a product chosen afterwards keeps it. */
  typed: boolean;
  /** Goes on the quote. A line without a product starts off (he picks one, or leaves it out). */
  keep: boolean;
}

/** The rows of a read answer; `piecesOf` gives a product's plural piece noun. */
export function quoteTextRows(lines: readonly ErpOrderLine[], products: ReadonlyMap<number, Product>,
                              piecesOf: (product: Product) => string): QuoteTextRow[] {
  return lines.map((line, key) => {
    const product = line.productId != null ? products.get(line.productId) ?? null : null;
    const read = product ? salesQuantity(product, line.quantity, line.unit, piecesOf(product))
      : { quantity: whole(line.quantity, 1), from: null, unsure: null };
    return { key, line, productId: product?.id ?? null, ...read, typed: false, keep: product !== null };
  });
}

/** A row with another product: the read quantity is converted again unless it was typed. */
export function withProduct(row: QuoteTextRow, product: Product, pieces: string): QuoteTextRow {
  if (row.typed) return { ...row, productId: product.id, keep: true };
  return { ...row, productId: product.id, ...salesQuantity(product, row.line.quantity, row.line.unit, pieces), keep: true };
}

/** The lines the quote gets: kept rows with a product and a quantity, one line per product (quantities added). */
export function quoteLines(rows: readonly QuoteTextRow[]): { productId: number; quantity: number }[] {
  const byProduct = new Map<number, number>();
  for (const row of rows) {
    if (!row.keep || row.productId == null || row.quantity == null || !(row.quantity > 0)) continue;
    byProduct.set(row.productId, (byProduct.get(row.productId) ?? 0) + row.quantity);
  }
  return [...byProduct].map(([productId, quantity]) => ({ productId, quantity }));
}

/** What still stops "Offerte maken": a kept row without product, or without quantity; null when nothing does. */
export function quoteTextBlock(rows: readonly QuoteTextRow[]): { key: number; text: string } | null {
  const noProduct = rows.find((row) => row.keep && row.productId == null);
  if (noProduct) return { key: noProduct.key, text: 'Kies een product voor elke aangevinkte lijn, of vink ze uit' };
  const noQuantity = rows.find((row) => row.keep && !(row.quantity != null && row.quantity > 0));
  if (noQuantity) return { key: noQuantity.key, text: 'Vul een aantal in voor elke aangevinkte lijn, of vink ze uit' };
  return null;
}
