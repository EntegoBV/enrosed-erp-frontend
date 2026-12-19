import test from 'node:test';
import assert from 'node:assert/strict';
import { QuoteDraft } from '../src/app/features/sales/quote-ai-draft.ts';

const translated = text => ({ text, language: 'nl', truncated: false });

test('translate the actual customer text, never the source, and keep the result separate', async () => {
  const draft = new QuoteDraft('  Livraison prévue.  ', { language: 'fr', source: 'mijn ruwe tekst' });
  const calls = [];
  const api = { translate: async (...args) => { calls.push(args); return translated('Levering verwacht.'); } };
  await draft.readInDutch(api);
  await draft.readInDutch(api);
  assert.deepEqual(calls, [['Livraison prévue.', 'nl']]);
  assert.deepEqual(draft.dutch(), { state: 'ready', text: 'Levering verwacht.' });
  assert.equal(draft.text(), '  Livraison prévue.  ');
  draft.text.set('Livraison prévue demain.');
  assert.equal(draft.dutch().state, 'changed');
  draft.text.set('Livraison prévue.');
  assert.equal(draft.dutch().text, 'Levering verwacht.');
});

test('no automatic translation for Dutch, unprocessed manual input or a cleared customer message', async () => {
  let calls = 0;
  for (const draft of [new QuoteDraft('Hallo', { language: 'nl' }), new QuoteDraft('Handmatig'), new QuoteDraft(' ', { language: 'de' })]) {
    await draft.readInDutch({ translate: async () => { calls++; } });
    assert.equal(draft.dutch(), null);
  }
  assert.equal(calls, 0);
});

test('a late translation cannot replace an edit or a newer reading', async () => {
  const draft = new QuoteDraft('First', { language: 'en', facts: 'stock' });
  const pending = Promise.withResolvers();
  const first = draft.readInDutch({ translate: () => pending.promise });
  assert.equal(draft.dutch().state, 'loading');
  draft.text.set('Second');
  assert.equal(draft.dutch().state, 'changed');
  await draft.readInDutch({ translate: async () => translated('Tweede') });
  pending.resolve(translated('Eerste'));
  await first;
  assert.equal(draft.dutch().text, 'Tweede');
});

test('a missing, incomplete or failed reading can be retried without losing the customer draft', async () => {
  const draft = new QuoteDraft('Merci', { language: 'fr' });
  for (const response of [translated(' '), { ...translated('Deel'), truncated: true }, { ...translated('Danke'), language: 'de' }, null]) {
    await draft.readInDutch({ translate: async () => { if (!response) throw Error(); return response; } });
    assert.equal(draft.dutch().state, 'error');
    assert.equal(draft.text(), 'Merci');
  }
  await draft.readInDutch({ translate: async () => translated('Bedankt') });
  assert.equal(draft.dutch().text, 'Bedankt');
});

test('customer messages must be complete and fit the send limit', () => {
  assert.ok(QuoteDraft.problem({ text: '  ', truncated: false }));
  assert.ok(QuoteDraft.problem({ text: 'Unfinished', truncated: true }));
  assert.ok(QuoteDraft.problem({ text: 'a'.repeat(4001), truncated: false }));
  assert.equal(QuoteDraft.problem({ text: 'a'.repeat(4000), truncated: false }), null);
});
