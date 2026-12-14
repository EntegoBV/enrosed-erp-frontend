import assert from 'node:assert/strict';
import test from 'node:test';
import { foreignSplit, splitBalance, splitDefault, splitOptions, splitPair, splitRemainder, splitSpread, splitStart } from '../src/app/features/finance/container-split-rows.ts';
import { parsePurchasePaymentAmount as parse } from '../src/app/features/purchasing/purchase-payment-amount.ts';
import { splitCents } from '../src/app/features/purchasing/purchase-payment-share.ts';

const goods = { key: 'order', payee: 'SUPPLIER', due: 'ORDERED', remainingEur: 1800 };
const freight = { key: 'sea', payee: 'SUPPLIER', due: 'FREIGHT', remainingEur: 390 };
const logistics = { key: 'other-transport', payee: 'LOGISTICS', due: null, remainingEur: 120 };
const paid = { id: 8, payee: 'SUPPLIER', due: 'ORDERED', paidOn: '2026-12-11', amountEur: 1510 };
const order = { orderId: 2, number: 'PO-2', terms: [goods, freight, logistics], open: [paid] };

test('CIF freight remains a supplier instalment. The forwarder remains a separate choice', () => {
  const options = splitOptions(order, ['SEPARATE', 'OTHER']);
  assert.deepEqual(splitPair(options), ['goods', 'freight']);
  assert.deepEqual(splitPair(options, 'goods'), ['freight']);
  const part = splitDefault(options, 'freight', ['p:8']);
  assert.equal(part.payee, 'SUPPLIER');
  assert.equal(part.due, 'FREIGHT');
  assert.equal(splitDefault(options, 'logistics', []).payee, 'LOGISTICS');
  assert.equal(splitDefault(options, 'fee', []).payee, 'OTHER');
  assert.equal(splitDefault(options, 'extra', []).unplanned, true);
  assert.equal(splitDefault(options, 'inspection', []).payee, 'SEPARATE');
});

test('Ordinary transport does not create fictitious supplier freight or imply bank fees', () => {
  const options = splitOptions({ ...order, terms: [goods, logistics] }, []);
  assert.deepEqual(splitPair(options), ['goods', 'logistics']);
  assert.equal(splitDefault(options, 'freight', []), undefined);
  assert.deepEqual(splitPair(splitOptions({ ...order, terms: [goods] }, [])), []);
  assert.deepEqual(splitPair(options, 'fee'), []);
});

test('A matching recorded payment is reused and can only be chosen once', () => {
  assert.deepEqual(splitStart(order, null), { key: 'p:8', amountEur: 1510 });
  assert.equal(splitDefault(splitOptions(order, []), 'goods', []).key, 'p:8');
  assert.equal(splitDefault(splitOptions(order, [], ['p:8']), 'goods', ['p:8']).key, 'order');
  assert.ok(!splitOptions(order, [], ['p:8']).some(row => row.payment));
});

test('Decimals, empty parts, overpayments and the bank tolerance are preserved exactly', () => {
  assert.equal(parse('350.50'), 350.5);
  assert.equal(parse('€ 1.537,00'), 1537);
  assert.equal(parse('12,345'), null);
  assert.equal(parse('-10'), null);
  assert.equal(splitRemainder(1900, [null, 350.5, 12.5], 0), 1537);
  assert.equal(splitRemainder(1900, [1901, 200], 1), null);
  assert.deepEqual(splitBalance(-1900, [1537, 350.5, 12.5]), { total: 1900, left: 0, valid: true, matches: true });
  assert.equal(splitBalance(1900, [1900, null]).matches, false);
  assert.equal(splitBalance(1900, [1900, 0]).matches, false);
  assert.equal(splitBalance(1900, [1900, 0.02]).matches, true);
  assert.equal(splitBalance(1900, [1900, 0.03]).matches, false);
  assert.equal(splitBalance(11, Array(11).fill(1)).matches, false);
  assert.equal(splitBalance(10, Array(10).fill(1)).matches, true);
});

test('Fixed fees stay out of automatic equal and weighted distributions', () => {
  const fixed = { fee: true, amountEur: 12.5 };
  for (const weights of [[1, 1, 1], [3, 5, 9]]) {
    const parts = splitSpread(1900, [...weights.map(weight => ({ weight })), fixed], splitCents);
    assert.equal(parts.at(-1), 12.5);
    assert.equal(splitBalance(1900, parts).left, 0);
  }
});

test('A supplier total in USD or CNY excludes explicit euro fees, even after rounding', () => {
  const part = (id, value, fee = false) => ({ id, value, fee, existing: false });
  const result = foreignSplit(1900, 2000, [part(1, 1800), part(2, 200), part(3, 20, true)], splitCents);
  assert.deepEqual([...result.euros], [[1, 1692], [2, 188], [3, 20]]);
  assert.equal(result.problem, null);
  const cny = foreignSplit(111.11, 999, [part(1, 333), part(2, 333), part(3, 333)], splitCents);
  assert.equal([...cny.euros.values()].reduce((sum, eur) => sum + Math.round(eur * 100), 0), 11111);
  assert.equal(foreignSplit(100, 50, [part(1, 50.01)], splitCents).problem, 'difference');
  assert.equal(foreignSplit(100, null, [part(1, 50)], splitCents).problem, 'total');
  assert.equal(foreignSplit(100, 50, [part(1, 50), part(2, 100, true)], splitCents).problem, 'fee');
  assert.equal(foreignSplit(100, 50, [part(1, 50), part(2, 0, true)], splitCents).problem, 'fee');
  assert.equal(foreignSplit(100, 50, [part(1, 50), part(2, null)], splitCents).problem, 'amount');
  assert.equal(foreignSplit(100, 50, [{ ...part(1, 50), existing: true }], splitCents).problem, 'existing');
  assert.equal(foreignSplit(0.01, 50, [part(1, 49), part(2, 1)], splitCents).problem, 'rounding');
});
