import assert from 'node:assert/strict';
import test from 'node:test';
import { tabPosition } from '../src/app/core/platform/workspace-tab-choice.ts';
import { galleryByUse, galleryRank, familyOrderWith, movedOrder, seriesInFamilyOrder, tileFoot, tileUses } from '../src/app/features/products/product-photos-state.ts';

const tab = (id, kept, used) => ({item: {id}, kept, used});
test('normal navigation reuses the active slot, including a tab that was opened deliberately', () => {
  const tabs = [tab('products', false, 8), tab('/products/87', true, 6), tab('stock', true, 0)];
  assert.equal(tabPosition(tabs, 'products', '/products/5', false), 0);
  assert.equal(tabPosition(tabs, '/products/87', 'activity', false), 1);
  assert.equal(tabPosition(tabs, '/products/87', 'stock', false), 2);
  assert.equal(tabPosition(tabs, null, 'categories', false), 0);
  assert.equal(tabPosition([], null, 'products', false), -1);
});

test('modified clicks add one ERP tab or reuse an existing destination', () => {
  const tabs = [tab('products', false, 3), tab('stock', true, 2)];
  assert.equal(tabPosition(tabs, 'products', '/products/87', true), -1);
  assert.equal(tabPosition(tabs, 'products', 'stock', true), 1);
  assert.equal(tabPosition(tabs, 'products', 'products', true), 0);
});

const photo = (id, flags = {}) => ({
  key: 'F' + id, kind: 'SERIES', scope: 'THIS_VARIANT',
  familyPosition: id, familyPhotoId: id,
  visibility: {website: false, catalogue: false, orderApp: false, ...flags}
});
const position = (shownKey = null) => ({shownKey, state: 'AUTOMATIC', reason: '', chosenKey: null});
const places = {
  websiteColour: position('F4'), catalogueColour: position('F5'), documents: position('F5'),
  websiteQuote: position('F3'), websiteOpening: position('F4'),
  catalogueDetail: position(), catalogueCompactRow: position(), catalogueOverview: position()
};

test('the gallery promotes main photos without writing or sorting the public order', () => {
  const photos = [photo(1), photo(2, {website:true}), photo(3), photo(4), photo(5), photo(6, {orderApp:true})];
  assert.deepEqual(galleryByUse(photos, places).map(p => p.key), ['F4','F5','F3','F2','F6','F1']);
  assert.deepEqual(photos.map(p => p.key), ['F1','F2','F3','F4','F5','F6']);
  assert.deepEqual(seriesInFamilyOrder({photos}).map(p => p.familyPhotoId), [1,2,3,4,5,6]);
  const usages = tileFoot(photos[4], tileUses(photos[4], places), 'Rood');
  assert.deepEqual(usages.chips.map(c => c.label), ['Catalogus','Offertes']);
  for (const p of photos) {
    const foot = tileFoot(p, tileUses(p, places), 'Rood');
    assert.equal(foot.text === 'Niet in gebruik', galleryRank(p, places) === 5);
  }
});

test('a single colour uses the large catalogue photo and ordering leaves unpublished slots intact', () => {
  const single = {...places, catalogueColour: {...position(), reason: 'SINGLE_COLOUR_SERIES'}, catalogueDetail: position('F2')};
  assert.equal(galleryRank(photo(2), single), 1);
  assert.equal(galleryRank(photo(1), single), 5);
  assert.deepEqual(familyOrderWith([1,2,3,4,5], movedOrder([2,4,5], 0, 1)), [1,4,3,2,5]);
  assert.equal(movedOrder([2,4,5], 0, -1), null);
  assert.equal(movedOrder([2,4,5], 2, 3), null);
});
