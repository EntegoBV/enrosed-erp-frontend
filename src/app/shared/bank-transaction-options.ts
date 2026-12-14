import type { BankAccount, BankStatementLine } from '../core/api/banking-api';

export const bankTransactionAccountKey = (value: string): string => {
  const key = (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  return /^[A-Z]{2}[0-9]{2}[A-Z0-9 ]{11,34}$/.test(key) ? key.replace(/ /g, '') : key;
};

/** Same source rule as the bank ledger: an imported account supersedes its historical manual registrations. */
export function reconcilableBankTransactions(rows: readonly BankStatementLine[], accounts: readonly BankAccount[]): BankStatementLine[] {
  const registry = new Map<string, BankAccount>();
  for (const account of accounts) for (const key of [account.key, ...(account.aliases ?? [])]) registry.set(bankTransactionAccountKey(key), account);
  const accountOf = (row: BankStatementLine) => registry.get(bankTransactionAccountKey(row.account));
  const canonical = (row: BankStatementLine) => bankTransactionAccountKey(accountOf(row)?.key ?? row.account);
  const imported = new Set(accounts.filter(account => account.source === 'ODOO').map(account => bankTransactionAccountKey(account.key)));
  for (const row of rows) if (row.source === 'ODOO') imported.add(canonical(row));
  return rows.filter(row => !accountOf(row)?.archived && (row.source === 'ODOO' || !imported.has(canonical(row))));
}

/** Allowed reconciliation difference; compare integer cents without rewriting either amount. */
export const BANK_MATCH_TOLERANCE_CENTS = 2;
export function bankAmountDifference(bankAmount: number, recordedAmount: number): number {
  return (Math.round(bankAmount * 100) - Math.round(recordedAmount * 100)) / 100;
}
export function bankAmountsMatch(bankAmount: number, recordedAmount: number): boolean {
  return Number.isFinite(bankAmount) && Number.isFinite(recordedAmount)
    && Math.round(bankAmount * 100) !== 0 && Math.round(recordedAmount * 100) !== 0 && Math.sign(bankAmount) === Math.sign(recordedAmount)
    && Math.abs(Math.round(bankAmount * 100) - Math.round(recordedAmount * 100)) <= BANK_MATCH_TOLERANCE_CENTS;
}

export type BankDirection = 'INCOMING' | 'OUTGOING' | 'ANY';
export function bankTransactionAllocated(row: BankStatementLine): boolean {
  return !!row.allocated || row.salesPaymentId != null || !!row.classification || row.ticaSettlementId != null;
}
// Keep formatters, never the counterparty or the original description.
const bankDays = new Map<string, Intl.DateTimeFormat>();
const searchAmount = new Intl.NumberFormat('nl-BE', { minimumFractionDigits: 2 });
export function bankTransactionDay(row: BankStatementLine): string {
  try {
    const zone = row.timeZone || 'Europe/Brussels';
    let format = bankDays.get(zone);
    if (!format) {
      format = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
      bankDays.set(zone, format);
    }
    const parts = format.formatToParts(new Date(row.bookedAt));
    const value = (key: string) => parts.find(part => part.type === key)?.value ?? '';
    return `${value('year')}-${value('month')}-${value('day')}`;
  } catch { return row.bookedAt.slice(0, 10); }
}
export function bankTransactionOptions(rows: readonly BankStatementLine[], direction: BankDirection, query = '', amount: number | null = null, exact = false): BankStatementLine[] {
  const cents = amount != null && Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : null;
  const words = query.trim().toLocaleLowerCase('nl-BE').split(/\s+/).filter(Boolean);
  return rows.filter(row => {
    if ((direction === 'INCOMING' && row.amountEur <= 0) || (direction === 'OUTGOING' && row.amountEur >= 0)) return false;
    if (exact && cents !== null && Math.abs(Math.round(Math.abs(row.amountEur) * 100) - cents) > BANK_MATCH_TOLERANCE_CENTS) return false;
    if (!words.length) return true;
    const day = bankTransactionDay(row);
    const text = [row.reference, row.counterparty, row.account, row.amountEur.toFixed(2), searchAmount.format(Math.abs(row.amountEur)), day, day.split('-').reverse().join('/'), row.source === 'ODOO' ? 'Odoo' : 'Handmatig', row.allocationLabel].join(' ').toLocaleLowerCase('nl-BE');
    return words.every(word => text.includes(word));
  }).sort((left, right) => Number(bankTransactionAllocated(left)) - Number(bankTransactionAllocated(right))
    || (cents === null ? 0 : Number(Math.round(Math.abs(right.amountEur) * 100) === cents) - Number(Math.round(Math.abs(left.amountEur) * 100) === cents))
    || right.bookedAt.localeCompare(left.bookedAt) || right.id - left.id);
}
