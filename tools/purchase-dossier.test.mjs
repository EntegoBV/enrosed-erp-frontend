import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { skuConflictOf } from '../src/app/features/products/product-sku-conflict.ts';

const code = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/app/features/purchasing/purchase-document-queue.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022',
});
const { appendDocuments, fileIssue, batchIssue, documentSlots, archiveEntry, DOCUMENT_ACCEPT } = await import(
  'data:text/javascript;base64,' + Buffer.from(code.outputFiles[0].contents).toString('base64')
);
const bill = 'BILL_OF_LADING';
const file = (name, size = 210, lastModified = 100) => ({name, size, lastModified, type: ''});

test('SKU refusals only link current or deleted products, never both or an arbitrary URL', () => {
  const refusal = (productId, deletedProductId, code = 'SKU_RESERVED') => ({
    status: 409, error: {code, message: 'SKU is bezet', skuConflict: {sku: 'ROSE-WIN-RD', productId, deletedProductId}},
  });
  assert.equal(skuConflictOf(refusal(12, null)).productId, 12);
  assert.equal(skuConflictOf(refusal(null, 102)).deletedProductId, 102);
  for (const pair of [[12, 102], [0, null], [null, -1], [1.2, null], ['https://example.test', null], [null, null]]) {
    const item = skuConflictOf(refusal(...pair));
    assert.equal(item.productId, null);
    assert.equal(item.deletedProductId, null);
  }
  assert.equal(skuConflictOf(refusal(12, null, 'REVISION_CONFLICT')), null);
  assert.equal(skuConflictOf({status: 409, error: 'Ander probleem'}), null);
  assert.equal(skuConflictOf(null), null);
});

test('picker, repeated drop and invalid files preserve the order and titles of earlier choices', () => {
  const a = file('A.pdf'), b = file('B.XLSX'), c = file('C.heic');
  const first = appendDocuments([], [a, b], bill);
  first.rows[0].label = 'Telex';
  const next = appendDocuments(first.rows, [a, c, file('empty.pdf', 0), file('a.exe'), file('large.pdf', 26 * 1024 ** 2)], 'OTHER');
  assert.deepEqual(next.rows.map(x => x.file.name), ['A.pdf', 'B.XLSX', 'C.heic']);
  assert.deepEqual(next.rows.map(x => x.kind), [bill, bill, 'OTHER']);
  assert.equal(next.rows[0].label, 'Telex');
  assert.equal(next.errors.length, 4);
  assert.equal(fileIssue(file('grens.PDF', 25 * 1024 ** 2), DOCUMENT_ACCEPT), null);
  assert.match(fileIssue(file('foto.jpg'), '.pdf'), /PDF/);
  assert.match(fileIssue({...file('test.exe'), type: 'application/pdf'}, '.pdf'), /PDF/);
  assert.equal(fileIssue(file('telex.pdf'), '.pdf'), null);
  assert.deepEqual(appendDocuments(next.rows, [], bill).rows, next.rows);
});

test('remaining room is per order category or linked payment, matching the API', () => {
  const existing = [{kind:bill}, {kind: 'PAYMENT_PROOF', paymentId: 7}, {kind:'PAYMENT_PROOF'}, {kind:'INVOICE'}];
  assert.equal(documentSlots(existing, bill, 7), 4);
  assert.equal(documentSlots(existing, 'PAYMENT_PROOF', null), 4);
  assert.equal(documentSlots(existing, 'PAYMENT_PROOF', 7), 4);
  assert.equal(documentSlots(existing, 'PAYMENT_PROOF', 9), 5);
  assert.equal(documentSlots(existing, 'INVOICE', null), 9);
  assert.equal(documentSlots(existing, 'COMMERCIAL_INVOICE', null), 10);
  assert.equal(documentSlots(existing, 'PROFORMA_INVOICE', null), 10);
  const five = Array.from({length: 5}, (_, i) => file('bl-' + i + '.pdf'));
  const {rows} = appendDocuments([], five, bill);
  assert.match(batchIssue(existing, rows, null), /4 plaatsen vrij/);
  rows[4].kind = 'PACKING_LIST';
  assert.equal(batchIssue(existing, rows, null), null);
  rows[4].kind = 'PAYMENT_PROOF';
  rows[4].file = file('packing.csv');
  assert.match(batchIssue(existing, rows, null), /betaalbewijzen/);
});

test('two files with the same name get distinct archive entries without nested paths', () => {
  const doc = {id: 42, originalFilename: '../docs\\test.pdf'};
  assert.doesNotMatch(archiveEntry(doc), /[\\/]/);
  assert.notEqual(archiveEntry(doc), archiveEntry({...doc, id: 43}));
  assert.match(archiveEntry(doc), /test.pdf$/);
});
