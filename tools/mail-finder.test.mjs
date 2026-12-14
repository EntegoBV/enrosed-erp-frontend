import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Keep the Angular import paths unchanged while exercising the actual row model.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !specifier.endsWith('.ts') ? specifier + '.ts' : specifier, context);
  },
});
const { hitViews } = await import('../src/app/features/inbox/list/list-model.ts');
hooks.deregister();

const sentAt = '2026-12-11T11:30:00Z';
const one = { messageId:7, chatKey:'e-archive@example.invalid', chatName:'Studio', direction:'IN',
  subject:'Levering op vrijdag', excerpt:'Is vrijdag om 10 uur mogelijk?', sentAt };
const two = { ...one, messageId:12, sentAt:'2026-12-11T15:00:00Z',
  subject:'Levering bevestigd', excerpt:'Vrijdag is bevestigd.' };
const views = (rows, single) => hitViews(rows,'vrijdag',Date.parse(sentAt),null,'/mail?','',[],single);

test('Finder opens each distinct mail at its own message, even for the same sender', () => {
  const result = views([two,one],true);
  assert.deepEqual(result.map(row => row.messageId),[12,7]);
  assert.deepEqual(result.map(row => row.subject),[two.subject,one.subject]);
  for (const hit of result) {
    const params = new URL(hit.href,'https://mail.example.invalid').searchParams;
    assert.equal(params.get('chat'),one.chatKey);
    assert.equal(params.get('m'),String(hit.messageId));
    assert.ok(hit.label.includes(hit.subject));
    assert.ok(hit.parts.some(part => part.hit));
  }
});

test('The compact overview can still group multiple matches from one contact', () => {
  const result = views([one,two],false);
  assert.equal(result.length,1);
  assert.equal(result[0].messageId,two.messageId);
  assert.equal(result[0].more,'2 mails');
});

test('Repeating a hit cannot duplicate a link in the finder', () => {
  const result = views([one,one],true);
  assert.equal(result.length,1);
  assert.equal(result[0].messageId,7);
});
