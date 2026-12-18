/*
 * The amount of the invoice popup (2026-12-17): excl. btw, the VAT and the total, all three in view. Excl. is the main
 * figure; the total stays exact to the cent: a printed total or a linked transaction holds it, and then the VAT is the
 * difference. Pure, no runtime imports (a scratch script runs this file on its own).
 *
 * The server's rule (CompanyCostService.inclusiveChecked): with a stored total, total >= excl and
 * |(total - excl) - excl x rate| <= excl x 0,00005 + € 0,02 (the stored rate has two decimals, also a mix of rates that
 * happens to round to a whole one); without a rate the total equals excl. Reverse charge, no VAT and import keep the storage of cost-amount.ts.
 */

/** How the regime reads the amount (cost-amount AmountKind): VAT on the invoice, reverse charge, no VAT, import VAT alone. */
export type MoneyKind = 'invoice' | 'reverse' | 'none' | 'import';

/** One rate of the invoice's VAT summary. */
export interface MoneySplit { rate: number; base: number; vat: number }

export interface Money {
  /** Excl. btw in euro; null while unknown (a transaction without a rate yet). */
  excl: number | null;
  /** The total; for reverse charge and no VAT it equals excl, for import it is the VAT paid. */
  incl: number | null;
  /** The plain rate, or the effective rate with two decimals when the invoice mixes rates. */
  pct: number | null;
  /** The VAT summary when the invoice prints more than one rate; empty once a figure is typed. */
  split: MoneySplit[];
  /** A linked transaction holds the total: typing excl. moves the VAT, a rate moves excl. */
  totalFixed: boolean;
  /** The total was printed or typed (not worked out from excl. and the rate): it is stored as it is. */
  totalGiven: boolean;
  /** Excl. as he typed it while a transaction, not the invoice, gave the total: it counts only as long as that transaction does. */
  onBank?: number | null;
}

export const KNOWN_RATES: readonly number[] = [21, 12, 6, 0];
/** The rate a reverse charge is declared at: a Belgian one, never a foreign or mixed rate that stood there. */
export const reverseRate = (pct: number | null | undefined): number => (pct && KNOWN_RATES.includes(pct) ? pct : 21);

const finite = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
/** Whole cents, half up, through the binary float a typed 1.005 really is. */
export const cents = (value: number | null | undefined): number => (finite(value) ? Math.round(Math.round(value * 1000) / 10) : 0);
const eur = (centsValue: number): number => centsValue / 100;
const round2 = (value: number): number => eur(cents(value));

/** The VAT at a rate on an excl. amount, rounded half up to the cent (the server's scale-2 rule). */
export function vatAt(excl: number, pct: number | null | undefined): number {
  return finite(pct) && pct > 0 ? eur(Math.round(cents(excl) * pct / 100)) : 0;
}

/** The excl. amount behind a total at a rate (as cost-amount.exclFromIncl). */
export function exclAt(incl: number, pct: number | null | undefined): number {
  const rate = finite(pct) && pct > 0 ? pct : 0;
  return rate > 0 ? eur(Math.round(cents(incl) * 100 / (100 + rate))) : round2(incl);
}

/** A whole rate explains this VAT the way the server checks it: |VAT - excl x rate| <= € 0,02. */
export function fitsRate(excl: number, vat: number, pct: number): boolean {
  return Math.abs(vat - excl * pct / 100) <= 0.02 + 1e-9;
}

/** The rate of excl. and VAT: a known one when it gives this VAT within 2 cents, else the effective rate (two decimals). */
export function rateOf(excl: number, vat: number): number | null {
  if (!(excl > 0)) return null;
  const known = KNOWN_RATES.find((rate) => fitsRate(excl, vat, rate));
  if (known !== undefined) return known;
  return Math.round(vat / excl * 10000) / 100;
}

/** The VAT between excl. and the total as the screen shows it. */
export function vatOfMoney(money: Money, kind: MoneyKind): number | null {
  if (kind === 'none') return 0;
  if (kind === 'import') return money.incl;
  if (money.excl === null) return null;
  if (kind === 'reverse') return vatAt(money.excl, money.pct);
  if (money.incl !== null) return eur(cents(money.incl) - cents(money.excl));
  return vatAt(money.excl, money.pct);
}

/** The total the screen shows: what leaves the bank. */
export function totalOfMoney(money: Money, kind: MoneyKind): number | null {
  if (kind === 'import') return money.incl;
  if (money.excl === null) return money.totalFixed || money.totalGiven ? money.incl : null;
  if (kind !== 'invoice') return money.excl;
  return money.incl ?? eur(cents(money.excl) + cents(vatAt(money.excl, money.pct)));
}

export const emptyMoney = (): Money => ({ excl: null, incl: null, pct: null, split: [], totalFixed: false, totalGiven: false });

/** A cost as stored (editing it, or a draft prefilled elsewhere). */
export function moneyOfStored(cost: { amountExclEur: number; amountInclEur?: number | null; vatPct: number | null }, kind: MoneyKind): Money {
  const excl = finite(cost.amountExclEur) ? cost.amountExclEur : null;
  const stored = finite(cost.amountInclEur) && cost.amountInclEur !== 0 ? cost.amountInclEur : null;
  if (kind === 'import') return { ...emptyMoney(), excl: 0, incl: stored, totalGiven: stored !== null };
  /* Without VAT the figure is what was paid: with a rate it stays the total. Reverse charge stores the amount without VAT. */
  if (kind !== 'invoice') return { ...emptyMoney(), excl, incl: excl, pct: kind === 'reverse' ? cost.vatPct : null, totalGiven: kind === 'none' && excl !== null };
  return { ...emptyMoney(), excl, incl: stored, pct: cost.vatPct, totalGiven: stored !== null };
}

/** A transaction's amount: the total is held; excl. waits for a rate (or follows one that is known). */
export function moneyOfBank(gross: number, kind: MoneyKind, pct: number | null): Money {
  const incl = round2(Math.abs(gross));
  const base: Money = { ...emptyMoney(), incl, totalFixed: true, totalGiven: true };
  if (kind === 'import') return { ...base, excl: 0 };
  if (kind !== 'invoice') return { ...base, excl: incl, pct: kind === 'reverse' ? pct ?? 21 : null };
  return finite(pct) ? { ...base, pct, excl: exclAt(incl, pct) } : base;
}

/** What an invoice prints: excl., VAT, total and its VAT summary. Missing figures are worked out from the others. */
export interface PrintedTotals { excl: number | null; vat: number | null; incl: number | null; pct: number | null; lines: readonly MoneySplit[] }

export function moneyOfInvoice(printed: PrintedTotals, kind: MoneyKind): Money | null {
  const positive = (value: number | null): number | null => (finite(value) && value > 0 ? round2(value) : null);
  let excl = positive(printed.excl), incl = positive(printed.incl);
  const vat = finite(printed.vat) && printed.vat >= 0 ? round2(printed.vat) : null;
  const lines = printed.lines.filter((line) => finite(line.rate) && finite(line.base));
  /* A receipt prints its total and the VAT per rate, not always excl. and VAT: those are the sums of its rows. */
  if (excl === null && vat === null && lines.length) {
    const bases = lines.reduce((sum, line) => sum + cents(line.base), 0), all = bases + lines.reduce((sum, line) => sum + cents(line.vat), 0);
    if (bases > 0 && (incl === null || Math.abs(all - cents(incl)) <= 5)) { excl = eur(bases); incl ??= eur(all); }
  }
  if (kind === 'import') {
    const paid = vat !== null && vat > 0 ? vat : incl;
    return paid ? { ...emptyMoney(), excl: 0, incl: paid, totalGiven: true } : null;
  }
  if (kind !== 'invoice') {
    /* Reverse charge: the amount without VAT. No VAT to reclaim (a receipt, insurance): what was paid, its VAT included. */
    const paid = incl ?? (excl !== null && vat !== null ? eur(cents(excl) + cents(vat)) : excl);
    const figure = kind === 'none' || !vat ? paid : excl ?? incl;
    return figure ? { ...emptyMoney(), excl: figure, incl: figure, pct: kind === 'reverse' ? 21 : null, totalGiven: true } : null;
  }
  if (excl === null && incl !== null && vat !== null) excl = eur(cents(incl) - cents(vat));
  if (incl === null && excl !== null && vat !== null) incl = eur(cents(excl) + cents(vat));
  if (excl !== null && incl !== null && vat !== null) {
    const more = cents(incl) - cents(excl) - cents(vat);
    /* More than excl. and VAT: a charge outside the VAT (disbursements, a deposit on crates). The printed VAT and total stay. */
    if (more > 2) excl = eur(cents(incl) - cents(vat));
    /* Less: an advance taken off, so the figure is what is still to pay. The invoice itself is excl. and VAT together. */
    else if (more < -2) incl = eur(cents(excl) + cents(vat));
  }
  const single = lines.length === 1 ? lines[0].rate : finite(printed.pct) ? printed.pct : null;
  if (excl === null && incl !== null && single !== null) excl = exclAt(incl, single);
  /* Only a total, no rate anywhere: the rate is the one thing to ask, never 0 % by itself. */
  if (excl === null) return incl === null ? null : { ...emptyMoney(), incl, totalGiven: true };
  if (incl === null) incl = eur(cents(excl) + cents(vatAt(excl, single)));
  if (cents(incl) < cents(excl)) return null;
  const vatCents = cents(incl) - cents(excl);
  /* The printed rate when it gives this VAT within 2 cents; per-line rounding or a mix gives the effective rate. */
  const pct = single !== null && fitsRate(excl, eur(vatCents), single) ? single : rateOf(excl, eur(vatCents));
  const split = lines.length > 1 ? lines.map((line) => ({ rate: line.rate, base: round2(line.base), vat: round2(line.vat) })) : [];
  return { excl, incl, pct, split, totalFixed: false, totalGiven: true };
}

/** A transaction within 2 cents of the invoice holds the total to the cent; without VAT on it, excl. is that amount too. */
export function holdAt(money: Money, gross: number, kind: MoneyKind): Money {
  const incl = round2(Math.abs(gross)), plain = kind !== 'invoice' || money.pct === 0;
  /* Excl. stays as printed, also on a small invoice where those cents are more than its rate allows (20,76 % is stored then):
     the same invoice given again is recognised by its excl. amount. */
  return { ...money, incl, ...(plain && kind !== 'import' ? { excl: incl } : {}), totalFixed: true, totalGiven: true };
}

/** The transaction's amount with excl. in the proportion of the invoice (a discount, another currency). */
export function inProportion(money: Money, gross: number, kind: MoneyKind): Money {
  const incl = round2(Math.abs(gross)), total = totalOfMoney(money, kind);
  if (kind !== 'invoice' || !total || money.excl === null) return holdAt(money, gross, kind);
  const excl = eur(Math.round(cents(incl) * cents(money.excl) / cents(total)));
  const pct = excl <= incl ? rateOf(excl, eur(cents(incl) - cents(excl))) : null;
  return { ...money, excl, incl, pct: pct ?? money.pct, split: [], totalFixed: true, totalGiven: true };
}

/** "Wat boek je?": the whole invoice, or only what the transaction paid. */
export type GapAnswer = 'invoice' | 'bank';
/**
 * What a linked transaction is for the amount. 'total': what left the bank is the total. 'part': the whole invoice is
 * booked and the transaction is not its total. 'ask': another amount, his to explain. 'off': less than the import VAT.
 */
export type BankRole = 'total' | 'part' | 'ask' | 'off';

/**
 * A transaction beside the invoice's own figures. Two cents off is the same amount; up to five it simply is what was
 * paid, and for an invoice in another currency up to a tenth (the exchange rate). A stored cost takes another amount as
 * a part paid. Without an amount yet the transaction gives it. A transaction higher than the invoice carries it as one
 * part, the rest stays to link (2026-12-17, nothing asked); 'bank' is his "Toch alles op deze factuur". A lower one asks.
 */
export function bankRole(own: Money, gross: number, kind: MoneyKind, how: { stored: boolean; foreign: boolean; answer: GapAnswer | null }): BankRole {
  const total = totalOfMoney(own, kind);
  if (total === null) return 'total';
  const off = Math.abs(cents(total) - cents(Math.abs(gross)));
  if (off <= 2) return 'total';
  /* A customs invoice holds more than its VAT: the VAT is booked whole as one part of the transaction. */
  if (kind === 'import') return cents(Math.abs(gross)) > cents(total) ? 'part' : 'off';
  if (how.stored) return 'part';
  if (off <= (how.foreign ? Math.max(5, cents(total) / 10) : 5)) return 'total';
  if (cents(Math.abs(gross)) > cents(total)) return how.answer === 'bank' ? 'total' : 'part';
  return how.answer === 'bank' ? 'total' : how.answer === 'invoice' ? 'part' : 'ask';
}

/**
 * The amount as it is booked with a transaction on it, worked out of the invoice's own figures, which stay as they are.
 * `printed`: an invoice in another currency as it prints its amounts, for the proportion of excl. and the total.
 */
export function moneyOnBank(own: Money, gross: number, kind: MoneyKind, role: BankRole, printed: Money | null): Money {
  if (role !== 'total') return { ...own, totalFixed: false };
  const total = totalOfMoney(own, kind);
  const held = total === null ? printed ? inProportion(printed, gross, kind) : moneyOfBank(gross, kind, own.pct)
    : Math.abs(cents(total) - cents(Math.abs(gross))) <= 2 ? holdAt(own, gross, kind) : inProportion(own, gross, kind);
  return own.onBank !== undefined && kind === 'invoice' ? typeExcl(held, own.onBank, kind) : held;
}

/** He typed excl. With a held total the VAT is the difference (and names its rate); otherwise the total follows. */
export function typeExcl(money: Money, value: number | null, kind: MoneyKind): Money {
  const excl = finite(value) && value >= 0 ? round2(value) : null;
  if (kind === 'import') return money;
  if (kind !== 'invoice') return { ...money, excl, incl: money.totalFixed ? money.incl : excl, split: [], totalGiven: money.totalFixed };
  if (money.totalFixed && money.incl !== null) {
    const pct = excl !== null && cents(excl) <= cents(money.incl) ? rateOf(excl, eur(cents(money.incl) - cents(excl))) : money.pct;
    return { ...money, excl, pct, split: [] };
  }
  return { ...money, excl, incl: excl === null ? null : eur(cents(excl) + cents(vatAt(excl, money.pct))), split: [], totalGiven: false };
}

/** He typed the total (no transaction holds it): excl. follows at the rate. */
export function typeTotal(money: Money, value: number | null, kind: MoneyKind): Money {
  const incl = finite(value) && value >= 0 ? round2(value) : null;
  if (money.totalFixed) return money;
  if (kind === 'import') return { ...money, excl: 0, incl, totalGiven: incl !== null };
  if (kind !== 'invoice') return { ...money, excl: incl, incl, split: [], totalGiven: incl !== null };
  /* A printed or typed total taken out leaves nothing to work from; one that followed excl. follows it again. */
  if (incl === null && money.totalGiven) return { ...money, excl: null, incl: null, split: [], totalGiven: false };
  /* Without a rate excl. is not known yet: the rate is asked, never taken as 0 %. */
  return { ...money, incl, excl: incl === null ? money.excl : finite(money.pct) ? exclAt(incl, money.pct) : null, split: [], totalGiven: incl !== null };
}

/** He picked a rate: a total that is held, printed or typed stays and excl. moves; otherwise the total follows excl. */
export function pickRate(money: Money, pct: number, kind: MoneyKind): Money {
  const rate = Math.min(100, Math.max(0, round2(pct)));
  if (kind === 'reverse') return { ...money, pct: rate };
  if (kind !== 'invoice') return money;
  if ((money.totalFixed || money.totalGiven) && money.incl !== null) return { ...money, pct: rate, excl: exclAt(money.incl, rate), split: [] };
  if (money.excl === null) return { ...money, pct: rate, split: [] };
  return { ...money, pct: rate, incl: eur(cents(money.excl) + cents(vatAt(money.excl, rate))), split: [], totalGiven: false };
}

/**
 * The amount block after a regime change: no VAT and reverse charge carry one figure (the invoice's total: a held or
 * given total, else excl.), import VAT the VAT paid, an invoice with VAT gets 21 % back when it had no rate.
 */
export function refitMoney(money: Money, kind: MoneyKind, before: MoneyKind): Money {
  if (kind === before) return money;
  const figure = before === 'import' ? money.incl : money.totalFixed || money.totalGiven ? money.incl ?? money.excl : money.excl ?? money.incl;
  /* Whether the figure was a total or excl. stays known, so a regime picked by mistake changes nothing on the way back. */
  if (kind === 'import') return { ...money, excl: figure === null ? null : 0, incl: figure, pct: null, split: [] };
  if (kind === 'none') return { ...money, excl: figure, incl: figure, pct: null, split: [] };
  if (kind === 'reverse') return { ...money, excl: figure, incl: figure, pct: reverseRate(money.pct), split: [] };
  const pct = before === 'reverse' && finite(money.pct) ? money.pct : 21;
  if (figure === null) return { ...money, excl: null, incl: null, pct, split: [] };
  if (money.totalFixed) return { ...money, incl: figure, pct, excl: exclAt(figure, pct), split: [] };
  /* A typed excl. stays excl.; a total that was printed or typed stays the total. */
  if (!money.totalGiven) return { ...money, excl: figure, incl: eur(cents(figure) + cents(vatAt(figure, pct))), pct, split: [] };
  return { ...money, incl: figure, pct, excl: exclAt(figure, pct), split: [], totalGiven: true };
}

/** What is stored on the cost: amountExclEur, amountInclEur (null = worked out from the rate) and vatPct. */
export interface StoredAmounts { amountExclEur: number; amountInclEur: number | null; vatPct: number | null }

export function storedOf(money: Money, kind: MoneyKind): StoredAmounts {
  const excl = money.excl ?? 0;
  if (kind === 'import') return { amountExclEur: 0, amountInclEur: money.incl, vatPct: null };
  if (kind === 'reverse') return { amountExclEur: excl, amountInclEur: null, vatPct: finite(money.pct) && money.pct > 0 ? money.pct : 21 };
  if (kind === 'none') return { amountExclEur: excl, amountInclEur: null, vatPct: null };
  const plain = finite(money.pct) ? eur(cents(excl) + cents(vatAt(excl, money.pct))) : excl;
  const total = money.incl;
  if (total === null || (!money.totalGiven && cents(total) === cents(plain))) return { amountExclEur: excl, amountInclEur: null, vatPct: money.pct };
  /* A stored total needs a rate that explains it; a mix gets its effective rate. */
  const vat = eur(cents(total) - cents(excl));
  const fits = finite(money.pct) && Math.abs(vat - excl * money.pct / 100) <= excl * 0.00005 + 0.02;
  const pct = fits ? money.pct : rateOf(excl, vat) ?? 0;
  /* Without VAT the server wants the two equal: a cent or two of rounding goes into excl. */
  return { amountExclEur: pct === 0 && Math.abs(cents(vat)) <= 2 ? total : excl, amountInclEur: total, vatPct: pct };
}

/** The server's refusal of these stored amounts, or null when it takes them (CompanyCostService, 2026-12-17). */
export function serverProblem(stored: StoredAmounts, kind: MoneyKind): string | null {
  const { amountExclEur: excl, amountInclEur: incl, vatPct: pct } = stored;
  if (!(excl >= 0)) return 'Het bedrag mag niet negatief zijn';
  if (pct !== null && !(pct >= 0 && pct <= 100)) return 'Het btw-percentage ligt tussen 0 en 100';
  if (kind === 'reverse') return pct !== null && pct > 0 && incl === null ? null : 'Bij btw verlegd geef je het btw-percentage op';
  if (kind === 'none') return pct ? 'Deze regeling draagt geen btw' : incl === null || cents(incl) === cents(excl) ? null : 'Zonder btw is het totaal gelijk aan excl.';
  if (kind === 'import') return excl === 0 && incl !== null && incl > 0 ? null : 'Vul de betaalde invoer-btw in';
  if (incl === null) return null;
  if (cents(incl) < cents(excl)) return 'Het totaal is lager dan excl. btw';
  if (pct === null || pct === 0) return cents(incl) === cents(excl) ? null : 'Het totaal past niet bij het btw-percentage';
  const tolerance = excl * 0.00005 + 0.02;
  return Math.abs((incl - excl) - excl * pct / 100) <= tolerance + 1e-9 ? null : 'Het totaal past niet bij het btw-percentage';
}

/** "6 % over € 40,00 · 21 % over € 60,00". */
export function splitText(split: readonly MoneySplit[], money: (value: number) => string): string {
  return split.map((line) => `${String(line.rate).replace('.', ',')} % over ${money(line.base)}`).join(' · ');
}

/** "6 % en 21 %". */
export function splitLabel(split: readonly MoneySplit[]): string {
  const rates = [...new Set(split.map((line) => line.rate))].sort((a, b) => a - b).map((rate) => `${String(rate).replace('.', ',')} %`);
  return rates.length > 1 ? `${rates.slice(0, -1).join(', ')} en ${rates.at(-1)}` : rates[0] ?? '';
}
