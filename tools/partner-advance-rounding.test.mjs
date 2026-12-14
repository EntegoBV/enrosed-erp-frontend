import assert from 'node:assert/strict';
import test from 'node:test';
import { resplitRemainder, scheduleDraft, schedulePercentageAmount, schedulePreset,
  scheduleRequest, scheduleRowAmounts } from '../src/app/features/purchasing/partner-advance-schedule-state.ts';

test('An exact half-cent uses the same positive HALF_UP rule as ERP', () => {
  assert.equal(schedulePercentageAmount(884.05, 30), 265.22);
  assert.equal(schedulePercentageAmount(2049.45, 30), 614.84);
  assert.equal(schedulePercentageAmount(10000, 33.3333), 3333.33);
  assert.equal(schedulePercentageAmount(99000, 0), 0);
  assert.equal(schedulePercentageAmount(1000.01, 100), 1000.01);
  assert.ok(Number.isNaN(schedulePercentageAmount(NaN, 30)));
  assert.deepEqual(scheduleRowAmounts(schedulePreset('30_70', 884.05), 884.05), [265.22, 618.83]);
  const invalid = schedulePreset('FULL', 1);
  invalid[0].value = 1.23456;
  assert.throws(() => scheduleRequest(invalid, 1), /decimalen/);
});

test('The last open term absorbs a residual cent and the total remains exact', () => {
  for (let amount = 100; amount <= 70000; amount += 7) {
    const total = amount / 100;
    const first = Math.floor((amount * 3 + 5) / 10);
    const parts = scheduleRowAmounts(schedulePreset('30_70', total), total);
    assert.deepEqual(parts, [first / 100, (amount - first) / 100]);
  }
});

test('Redistribute only the unreserved cents and preserve the linked draft', () => {
  const fixed = { id: 8, label: 'Vast', mode: 'AMOUNT', value: 1.01, locked: true, fixedAmountEur: 1.01 };
  const draft = { id: 9, label: 'Na productie', mode: 'AMOUNT', value: 20, locked: false, conceptNumber: 'F-1' };
  const rows = resplitRemainder([fixed, draft], 2515.61, .13, 2);
  assert.deepEqual(scheduleRowAmounts(rows, 2515.61), [1.01, 1257.24, 1257.23]);
  assert.equal(rows[1].id, 9);
  assert.equal(rows[1].conceptNumber, 'F-1');
});

test('A linked invoice keeps its cent in a mixed plan until its percentage changes', () => {
  const rows = scheduleDraft([{ id:1, label:'Deel', percentage:50, amountEur:.50,
    invoiceId:22, invoiceStatus:'CONCEPT', invoiceFixed:false, invoiceReopened:true }]);
  assert.deepEqual(scheduleRowAmounts(rows, 1.01), [.50]);
  rows[0].value = 30;
  assert.deepEqual(scheduleRowAmounts(rows, 1.01), [.30]);
});
