import assert from 'node:assert/strict';
import test from 'node:test';
import { ReconciliationReads } from '../src/app/features/finance/reconciliation-reads.ts';

test('An inspector joins running reads and only repeats missing, failed or expired sources', async () => {
  let now = 0;
  const reads = new ReconciliationReads(8000, () => now);
  const primary = Promise.withResolvers();
  const sources = ['statements', 'orders', 'costs', 'incoming'];
  reads.track(sources, 1, primary.promise, source => source === 'orders');
  assert.deepEqual(reads.plan([...sources, 'payments'], 1), { pending: [primary.promise], missing: ['payments'] });
  primary.resolve();
  await primary.promise;
  assert.deepEqual(reads.plan(sources, 1), { pending: [], missing: ['orders'] });
  now = 8000;
  assert.deepEqual(reads.plan(sources, 1).missing, sources);
});

test('Mutations and later refreshes invalidate prior reads, even if an old response arrives last', async () => {
  const reads = new ReconciliationReads(8000);
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  reads.track(['statements', 'payments'], 1, first.promise, () => false);
  assert.deepEqual(reads.plan(['statements'], 2).missing, ['statements']);
  reads.track(['payments'], 2, second.promise, () => false);
  first.resolve();
  await first.promise;
  assert.deepEqual(reads.plan(['statements', 'payments'], 2), { pending: [second.promise], missing: ['statements'] });
  second.resolve();
  await second.promise;
  assert.deepEqual(reads.plan(['payments'], 2), { pending: [], missing: [] });
  assert.deepEqual(reads.plan(['payments'], 3).missing, ['payments']);
});

test('A rejected fetch is never treated as fresh', async () => {
  const reads = new ReconciliationReads(8000);
  const failure = Promise.reject(new Error('offline'));
  reads.track(['suppliers'], 1, failure, () => false);
  await assert.rejects(failure);
  assert.deepEqual(reads.plan(['suppliers'], 1).missing, ['suppliers']);
});
