import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shareBatches, sharedWhen, sharedDate, rowMeta, rowTap, bulkReady, doneLine, homeContext, canUndo, lineTinted, isHeic,
  documentKindLabel, SHARED_DOCUMENT_KINDS, SHARE_FILE_MAX_BYTES,
} from '../src/app/features/files/files-shared-model.ts';

const pic = (name, mb = 1) => ({ name, type: 'image/jpeg', size: mb * 1024 * 1024 });
const doc = (name) => ({ name, type: 'application/pdf', size: 1000 });

test('a drop: documents alone, pictures by ten and under 48 MB', () => {
  const files = [pic('a'), doc('x.pdf'), ...Array.from({ length: 11 }, (_, i) => pic(`p${i}`)), doc('y.xlsx')];
  const batches = shareBatches(files).map((batch) => batch.map((file) => file.name));
  assert.deepEqual(batches[0], ['x.pdf']);
  assert.equal(batches.find((batch) => batch.includes('a')).length, 10);
  assert.ok(batches.some((batch) => batch.length === 2 && batch.includes('p10')));
  assert.ok(batches.some((batch) => batch.length === 1 && batch[0] === 'y.xlsx'));
  assert.equal(batches.flat().length, files.length);
  const big = shareBatches([pic('a', 20), pic('b', 20), pic('c', 20)]).map((batch) => batch.length);
  assert.deepEqual(big, [2, 1]);
  assert.deepEqual(shareBatches([{ name: 'x.heic', type: 'image/heic', size: 5 }]).map((b) => b.length), [1]);
});

test('times on the 24-hour clock in Brussels', () => {
  const now = new Date('2026-12-18T15:00:00Z');
  assert.equal(sharedWhen('2026-12-18T13:20:00Z', now), '14:20');
  assert.equal(sharedWhen('2026-12-17T21:05:00Z', now), 'gisteren 22:05');
  assert.equal(sharedWhen('2026-12-12T13:20:00Z', now), '12 dec 14:20');
  assert.equal(sharedWhen('2026-03-05T08:00:00Z', now), '5 mrt 09:00');
  assert.equal(sharedWhen('2025-12-12T13:20:00Z', now), '12 dec 2025');
  assert.equal(sharedDate('2026-12-08'), '8 dec 2026');
  assert.equal(sharedDate('2026-12-24T23:30:00Z'), '25 dec 2026');
  const files = [{ name: 'a.jpg', contentType: 'image/jpeg' }, { name: 'b.png', contentType: 'image/png' }, { name: 'c.jpg', contentType: 'image/jpeg' }];
  assert.equal(rowMeta({ files, sharedAt: '2026-12-18T13:20:00Z', mine: false, sharedBy: 'Berat' }, now), "3 foto's · 14:20 · door Berat");
  assert.equal(rowMeta({ files: files.slice(0, 1), sharedAt: '2026-12-18T13:20:00Z', mine: true, sharedBy: 'Emre' }, now), '14:20');
});

test('a tap files only what the server is sure of', () => {
  const item = (action, certainty, state = 'READY') => ({ proposal: { choice: 0, action, line: 'x' }, certainty, state });
  assert.equal(rowTap(item('FILE', 'HIGH')), 'accept');
  assert.equal(rowTap(item('FILE', 'MEDIUM')), 'open');
  assert.equal(rowTap(item('BOOK', 'HIGH')), 'book');
  assert.equal(rowTap(item('QUOTE', 'HIGH')), 'quote');
  assert.equal(rowTap(item('ASIDE', 'HIGH')), 'aside');
  assert.equal(rowTap(item('ASIDE', 'MEDIUM')), 'open');
  assert.equal(rowTap(item('ASIDE', 'LOW')), 'open');
  assert.equal(rowTap(item('ASIDE', null)), 'open');
  assert.equal(rowTap(item('CHOOSE', 'LOW')), 'open');
  assert.equal(rowTap(item('FILE', 'HIGH', 'DONE')), 'open');
  assert.equal(bulkReady([item('FILE', 'HIGH'), item('FILE', 'MEDIUM'), item('BOOK', 'HIGH'), item('FILE', 'HIGH', 'UNREAD')]).length, 1);
  assert.equal(lineTinted(item('CHOOSE', 'LOW')), false);
  assert.equal(lineTinted(item('FILE', 'MEDIUM')), true);
});

test('done lines and Terugzetten', () => {
  const now = new Date('2026-12-18T15:00:00Z');
  const filed = { state: 'DONE', done: { how: 'FILED', label: 'PO-2026-014 · Packing list', undoUntil: '2026-12-25T03:02:24Z' } };
  assert.equal(doneLine(filed), 'Bij PO-2026-014 · Packing list gezet');
  assert.equal(canUndo(filed, now), true);
  assert.equal(canUndo({ ...filed, done: { ...filed.done, undoUntil: '2026-12-01T00:00:00Z' } }, now), false);
  assert.equal(doneLine({ state: 'SET_ASIDE', done: { how: 'ASIDE' } }), 'Niet nodig');
  assert.equal(doneLine({ state: 'DONE', done: { how: 'FILED', type: 'FOLDER', label: 'map Overig' } }), 'In map Overig gezet');
  assert.equal(doneLine({ state: 'DONE', done: { how: 'BOOKED', label: 'kost LINC' } }), 'Geboekt · kost LINC');
});

test('HEIC by type or name, the 25 MB limit, the dossier words', () => {
  assert.equal(isHeic({ name: 'IMG_1234.HEIC', type: '' }), true);
  assert.equal(isHeic({ name: 'x', type: 'image/heif' }), true);
  assert.equal(isHeic({ name: 'a.jpg', type: 'image/jpeg' }), false);
  assert.equal(SHARE_FILE_MAX_BYTES, 25 * 1024 * 1024);
  assert.deepEqual(SHARED_DOCUMENT_KINDS.map((kind) => kind.label),
    ['Packing list', 'Bill of lading', 'Commercial invoice', 'Proforma (PI)', 'Factuur', 'Douanedocument', 'Betaalbewijs', 'Andere']);
  assert.equal(documentKindLabel(null), 'Andere');
});

test('every done line of WORDS.md', () => {
  const d = (how, label, type = null, state = 'DONE') => doneLine({ state, done: { how, label, type } });
  assert.equal(d('FILED', null), 'Bewaard');
  assert.equal(d('QUOTED', 'ENR-2026-0005'), 'Offerte ENR-2026-0005');
  assert.equal(d('QUOTED', null), 'Offerte gemaakt');
  assert.equal(d('ALREADY', 'PO-2026-003'), 'Staat al bij PO-2026-003');
  assert.equal(d('ALREADY', null), 'Stond er al');
  assert.equal(d('LINKED', 'kost DHL'), 'Gekoppeld · kost DHL');
  assert.equal(d('LINKED', null), 'Gekoppeld');
  assert.equal(d('SPLIT', null), 'Apart gesorteerd');
  assert.equal(d('BOOKED', null), 'Geboekt');
  assert.equal(d('ASIDE', null), 'Niet nodig');
});

test('the home row', () => {
  assert.equal(homeContext({ open: 3, ready: 3, invoices: 1 }, null), '3 klaar · 1 factuur');
  assert.equal(homeContext({ open: 1, ready: 1, invoices: 0 }, 'Packing list Yunnan'), 'Packing list Yunnan');
  assert.equal(homeContext({ open: 2, ready: 0, invoices: 2 }, null), '2 te bekijken · 2 facturen');
});
