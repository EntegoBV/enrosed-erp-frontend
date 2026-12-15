import { Injectable, computed, signal } from '@angular/core';
import type { Product } from '../core/api/models';
import type { SegmentOption } from './segmented';

/*
 * What the quantity boxes of a sale count (2026-12-15): pieces, or whole omdozen, as purchasing already had. Only what
 * is typed and shown changes: the line keeps its sales units, and the price, the order step and the server's rounding
 * stay as they are. One choice for the line fields, the product picker and the temporary stock list, remembered per
 * browser and apart from purchasing's.
 */

export type QuantityUnit = 'piece' | 'carton';

const KEY = 'enrosed.sales.quantityUnit';

export const QUANTITY_UNITS: SegmentOption[] = [{ id: 'piece', label: 'Stuks' }, { id: 'carton', label: 'Omdozen' }];

/** Sales units in one omdoos; 1 when the content is unknown, so such a product simply keeps counting per unit. */
export function cartonUnits(product: Pick<Product, 'carton'> | null | undefined): number {
  const units = product?.carton?.piecesPerCarton;
  return units != null && Number.isSafeInteger(units) && units > 1 ? units : 1;
}

/** Sales units as omdozen for a box; a part-filled omdoos reads with at most two decimals. */
export function inCartons(quantity: number, unitsPerCarton: number): number {
  return Math.round((quantity / Math.max(1, unitsPerCarton)) * 100) / 100;
}

@Injectable({ providedIn: 'root' })
export class SalesQuantityEntry {
  private readonly chosen = signal<QuantityUnit>(stored());
  readonly unit = this.chosen.asReadonly();
  readonly byCarton = computed(() => this.chosen() === 'carton');

  set(unit: string): void {
    const next: QuantityUnit = unit === 'carton' ? 'carton' : 'piece';
    this.chosen.set(next);
    try { localStorage.setItem(KEY, next); } catch { /* private mode: the choice lasts this visit */ }
  }
}

function stored(): QuantityUnit {
  try { return localStorage.getItem(KEY) === 'carton' ? 'carton' : 'piece'; } catch { return 'piece'; }
}
