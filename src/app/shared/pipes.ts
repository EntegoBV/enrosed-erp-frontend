/** Opmaak in Belgisch Nederlands: punt als duizendtal, komma als decimaal. */

import { Pipe, PipeTransform } from '@angular/core';
import { Currency } from '../core/api/models';

import { formatAmount, formatEur, formatMoney } from './money';
import { displayDay, displayMoment } from './display-date';

export * from './money';

const LOCALE = 'nl-BE';

/** Keep accepting the legacy precision argument. All amounts now show cents, including tiles. */
@Pipe({ name: 'eur' })
export class EurPipe implements PipeTransform {
  transform(value: number | null | undefined, _decimals: number = 2, locale = LOCALE): string {
    return formatEur(value, locale);
  }
}

/** Amounts in any currency (purchase prices are in USD or CNY): two decimals, rounded up. */
@Pipe({ name: 'cur' })
export class CurPipe implements PipeTransform {
  transform(value: number | null | undefined, currency: Currency | string = 'EUR', locale = LOCALE): string {
    return formatMoney(value, currency, locale);
  }
}

/** An amount without a currency sign: two decimals, rounded up ("17,28"). */
@Pipe({ name: 'amount' })
export class AmountPipe implements PipeTransform {
  transform(value: number | null | undefined, locale = LOCALE): string {
    return formatAmount(value, locale);
  }
}

@Pipe({ name: 'num' })
export class NumPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 0, locale = LOCALE): string {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(value) || 0);
  }
}

/** A weight as entered: "10 kg", "6,2 kg", "0,125 kg"; never rounded away, never padded. */
@Pipe({ name: 'kg' })
export class KgPipe implements PipeTransform {
  transform(value: number | null | undefined, locale = LOCALE): string {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(Number(value)) + ' kg';
  }
}

@Pipe({ name: 'pct' })
export class PctPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 1, locale = LOCALE): string {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(value) || 0) + ' %';
  }
}

@Pipe({ name: 'cbm' })
export class CbmPipe implements PipeTransform {
  transform(value: number | null | undefined, decimals = 3, locale = LOCALE): string {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(value) || 0) + ' m³';
  }
}

/** Belgian Dutch date, e.g. 25 mei 2026. */
@Pipe({ name: 'dateNl' })
export class DateNlPipe implements PipeTransform {
  transform(value: string | null | undefined, locale = LOCALE): string {
    if (!value) return '—';
    return displayDay(value, locale) || value;
  }
}

/** Date with time, e.g. 17 aug 2026 14:32. */
@Pipe({ name: 'dateTimeNl' })
export class DateTimeNlPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    if (!value) return '—';
    return displayMoment(value) || value;
  }
}

/**
 * Making an ISO week readable with its Monday and Sunday.
 *
 * The customer should not have to look up when week 42 falls, and
 * internally it prevents year-end misunderstandings.
 */
@Pipe({ name: 'weekNl' })
export class WeekNlPipe implements PipeTransform {
  transform(
    value: string | null | undefined,
    style: 'long' | 'short' = 'long',
    locale = LOCALE,
  ): string {
    const match = /^(\d{4})-W(\d{1,2})$/.exec((value ?? '').trim());
    if (!match) return value || '—';

    const year = +match[1];
    const number = +match[2];
    const weekWords: Record<string, string> = {
      nl: 'week', fr: 'semaine', en: 'week', de: 'Woche', es: 'semana',
      pl: 'tydzień', pt: 'semana', tr: 'hafta', el: 'εβδομάδα',
    };
    const word = weekWords[locale.toLowerCase().split('-')[0]] ?? 'week';
    if (style === 'short') return `${word} ${number}`;

    /* ISO-week 1 is de week met 4 januari erin. */
    const fourth = new Date(Date.UTC(year, 0, 4));
    const monday = new Date(fourth);
    monday.setUTCDate(fourth.getUTCDate() - ((fourth.getUTCDay() + 6) % 7) + (number - 1) * 7);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);

    return `${word} ${number} (${displayDay(monday, locale)} – ${displayDay(sunday, locale)})`;
  }
}
