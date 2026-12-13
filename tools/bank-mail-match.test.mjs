import assert from 'node:assert/strict';
import test from 'node:test';
import { bankMailPlan, bankMailMatch, rankBankMail, searchBankMail } from '../src/app/features/finance/bank-mail-match.ts';

const input = {
  day: '2026-12-10', amountEur: -1265.36, bankText: 'Overschrijving Factuur INV-2409',
  parties: ['Esta Logistics', 'esta'], documents: [],
};
const plan = bankMailPlan(input);
const mail = {
  id: 101, chatKey: 'supplier-8', party: 'Esta Logistics NV', direction: 'IN',
  sentAt: '2026-12-09T23:10:00Z', subject: 'Transport', text: 'Totaal € 1.265,36.', files: [],
};

test('Only incoming mail in the Brussels window with exact independent evidence', () => {
  for (const text of ['€ 1.265,36', '1,265.36 EUR', 'EUR 1265.36', '1 265,36 €', '1\u202f265,36 EUR']) {
    assert.deepEqual(bankMailMatch(plan, { ...mail, text }).reasons, ['Bedrag komt overeen', 'Naam komt overeen', 'Zelfde dag']);
  }
  for (const change of [
    { text: 'USD 1265.36' }, { text: '1265.36' }, { text: 'EUR 1265.37' }, { text: 'EUR 11265.36' },
    { text: 'INV-24090' }, { text: 'INV-2409-10' }, { text: 'INV-2409A' }, { party: 'Fiesta' },
    { direction: 'OUT' }, { sentAt: '2025-01-01' }, { sentAt: '2027-01-11' }, { sentAt: 'yesterday' },
    { id: 0 }, { chatKey: '' }, { text: 'In bijlage', summary: 'Factuur INV-2409 EUR 1265.36' },
  ]) assert.equal(bankMailMatch(plan, { ...mail, ...change }), null, JSON.stringify(change));
});

test('Bank and existing ERP references count, an unverified suggestion needs another signal', () => {
  const criteria = bankMailPlan({ ...input, documents: ['Container · PO-2026-043'], suggestion: 'Factuur · VV-3091' });
  const unrelated = { ...mail, text: '', party: 'Andere firma' };
  assert.equal(bankMailMatch(criteria, { ...unrelated, files: ['INV_2409.pdf'] }).reasons[0], 'Bankreferentie INV-2409');
  assert.equal(bankMailMatch(criteria, { ...unrelated, subject: 'Betaling PO/2026/043' }).reasons[0], 'Gekoppeld document PO-2026-043');
  assert.equal(bankMailMatch(criteria, { ...unrelated, text: 'VV-3091' }), null);
  const related = bankMailMatch(criteria, { ...mail, text: 'VV-3091 · € 1.000,00' });
  assert.equal(related.reasons[0], 'Nummer uit voorstel VV-3091');
  assert.ok(related.conflict);
  assert.deepEqual(bankMailPlan({ ...input, bankText: 'factuur 2026 BE01000000000000 7652345' }).direct, []);
});

test('Strongest evidence first, one link per message, never more than five matches', () => {
  const options = Array.from({ length: 10 }, (_, index) => ({ ...mail, id: index + 10 }));
  const better = { ...mail, subject: 'Factuur INV-2409' };
  const result = rankBankMail(plan, [...options, better, better]);
  assert.equal(result.length, 5);
  assert.equal(result[0].id, 101);
  assert.equal(result.filter((row) => row.id === 101).length, 1);
});

test('One ERP-only search merges messages and files and shows only the right stored summary', async () => {
  const chat = { key: 'supplier-8', name: mail.party, lastDirection: 'IN', lastMessageAt: '2026-12-12T12:10:00Z',
    subject: 'Nieuwe offerte', summary: 'Other message', counterpartEmail: 'info@esta.example.test' };
  const hit = { messageId: mail.id, chatKey: chat.key, chatName: chat.name, direction: 'IN', subject: 'Factuur INV-2409', sentAt: mail.sentAt, excerpt: mail.text };
  let fetched = 0;
  const result = await searchBankMail(plan, {
    chats: async (query) => {
      assert.equal(query.direction, 'IN'); assert.equal(query.withNotices, true);
      assert.equal(query.after, plan.after); assert.equal(query.before, plan.before);
      return { items: [], notices: [chat], hits: [hit, { ...hit, messageId: 102, direction: 'OUT' }] };
    },
    files: async (query) => ({ items: [{ ...hit, at: hit.sentAt, fileName: 'INV-2409.pdf' }] }),
  }, {
    detail: async (key, options) => {
      assert.equal(key, chat.key); assert.equal(options.html, false); fetched++;
      return { chat, messages: [{ ...mail, ownText: mail.text, summary: 'Betalen voor 13 december.' }] };
    },
  }, ['files'], () => true);
  assert.equal(fetched, 1);
  assert.equal(result.partial, false);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].summary, 'Betalen voor 13 december.');
  assert.deepEqual(result.items[0].files, ['INV-2409.pdf']);
});

test('Fail closed after navigating away, skip files without permission, report missing sources', async () => {
  const calls = { chats: async () => ({ items: [], hits: [] }) };
  assert.equal(await searchBankMail(plan, calls, {}, ['files'], () => false), null);
  assert.deepEqual(await searchBankMail(plan, calls, {}, [], () => true), { items: [], partial: false });
  await assert.rejects(searchBankMail(plan, { chats: async () => { throw new Error('denied'); } }, {}, [], () => true));
});
