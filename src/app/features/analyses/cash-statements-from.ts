import type { BankAccount } from '../../core/api/banking-api';
import type { BankBalance } from '../../core/api/models';
import { bankAccountKey, bankCheckpoint, canonicalBankAccount } from '../finance/bank-reconciliation';
import { paymentLocalDay } from '../finance/incoming-money';
import { threeMonthsBack } from './cash-view';

/* Pure (no Angular): CashData and the agenda engine (agenda-engine.ts, iOS) share it. */

/**
 * The statements' `from`: the first day of the month three months back, or
 * earlier when an active account's latest reading is older (so its balance
 * can be walked forward from that reading), counted or not.
 */
export function statementsFromOf(today: string, accounts: readonly BankAccount[], balances: readonly BankBalance[]): string {
  let from = threeMonthsBack(today);
  const archived = new Set(accounts.filter((account) => account.archived).map((account) => bankAccountKey(account.key)));
  const latest = new Map<string, BankBalance>();
  for (const row of balances) {
    const key = canonicalBankAccount(row.account, accounts);
    const known = latest.get(key);
    if (!known || bankCheckpoint(row) > bankCheckpoint(known)) latest.set(key, row);
  }
  for (const [key, row] of latest) {
    if (archived.has(bankAccountKey(key))) continue;
    const at = bankCheckpoint(row);
    const day = Number.isFinite(at) ? paymentLocalDay({ receivedAt: new Date(at).toISOString(), timeZone: row.timeZone || 'Europe/Brussels' }) : row.date;
    if (day && day < from) from = day;
  }
  return from;
}
