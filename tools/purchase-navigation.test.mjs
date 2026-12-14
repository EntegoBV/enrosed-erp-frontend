import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTab, replaceTabInUrl, rootSectionOf, tabOfSection, tabSegments } from '../src/app/features/purchasing/purchase-phone-model.ts';

test('Partner financing, supplier payments and actual costs have distinct destinations', () => {
  const tabs = tabSegments({ producten: false, betalingen: true });
  assert.equal(tabs.length, 6);
  for (const { id } of tabs) assert.equal(tabOfSection(rootSectionOf(parseTab(id))), id);
  assert.equal(tabOfSection('purchase-advance-invoices'), 'partner');
  assert.equal(tabOfSection('purchase-partner-payments'), 'partner');
  assert.equal(tabOfSection('purchase-payments-section'), 'betalingen');
  assert.equal(tabOfSection('purchase-payment-result'), 'kosten');
  assert.equal(tabs.find(tab => tab.id === 'partner').dot, null);
  assert.equal(tabs.find(tab => tab.id === 'betalingen').dot, 'warn');
});

test('Returning to a term keeps the editor route and does not replay a settlement or a consumed payment action', () => {
  const saved = { position: 190 };
  let result;
  const location = {
    path: () => '/purchasing/42/edit?tab=partner&partnerView=settlement&section=payments&terms=edit&due=ORDERED&payee=SUPPLIER&view=compact',
    getState: () => saved,
    replaceState: (path, query, state) => { result = { path, query, state }; },
  };
  replaceTabInUrl(location, 'partner');
  assert.deepEqual(result, { path: '/purchasing/42/edit', query: 'view=compact&tab=partner', state: saved });
});
