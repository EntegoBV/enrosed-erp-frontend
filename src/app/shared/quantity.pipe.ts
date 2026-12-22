import { Pipe, PipeTransform } from '@angular/core';

/** The quantity of a free line as typed: "2", "1,5", "0,25". Pieces, cartons and pallets are whole: those use num. */
@Pipe({ name: 'quantity' })
export class QuantityPipe implements PipeTransform {
  transform(value: number | null | undefined, locale = 'nl-BE'): string {
    return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 4 }).format(Number(value) || 0);
  }
}
