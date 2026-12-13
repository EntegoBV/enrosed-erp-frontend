import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestMail, suggestedSale, openMailTask } from '../src/app/features/inbox/data/mail-suggestion.ts';

const source = {
  direction: 'IN', from: { name: 'Studio Dahlia', email: 'demo@example.invalid' }, sentAt: '2026-12-13T10:00:00Z',
  id: 105, threadId: 31, subject: 'Een vraag', bodyText: '', attachments: [], bodyLoaded: true, bodyReady: true,
};
const message = fields => ({ ...source, ...fields });
const cue = fields => suggestMail(message(fields), { chat: { kind: 'CONVERSATION' } });

test('TICA credit notes, including notifications and real PDF filenames, rank above invoice keywords', () => {
  const result = suggestMail(message({
    subject: 'Creditnota 20261204', from: { name: 'TICA Brussel' }, bodyText: 'Afrekening € 1.240,00. Zie de factuur.',
  }), { chat: { kind: 'NOTIFICATION' } });
  assert.equal(result.kind, 'tica');
  assert.equal(result.amount, '€ 1.240,00');
  assert.equal(result.reference, '20261204');
  assert.equal(result.taskTitle, 'TICA-creditnota controleren · 20261204');
  assert.equal(cue({ attachments: [{ fileName: 'TICA_Creditnota_20261204.pdf', inline: false }] }).kind, 'tica');
  assert.equal(cue({ from: { email: 'info@tica.example.invalid' }, subject: 'Credit note' }).kind, 'tica');
  assert.equal(cue({ subject: 'TICA nieuwsbrief' }), null);
  assert.equal(cue({ attachments: [{ fileName: 'TICA_Creditnota.pdf', inline: true }] }), null);
});

test('ESTA freight documents distinguish quotes, payments and invoices', () => {
  const from = { name: 'ESTA Transport' };
  const proposal = cue({ from, subject: 'Transportofferte EST-261210', bodyText: 'Bedrag € 485,00' });
  assert.equal(proposal.kind, 'freightQuote');
  assert.equal(proposal.reference, 'EST-261210');
  assert.equal(proposal.amount, '€ 485,00');
  assert.equal(cue({ from, subject: 'Factuur', bodyText: 'Zoals in de offerte.' }).kind, 'freightInvoice');
  assert.equal(cue({ from, subject: 'Betaalherinnering' }).kind, 'freightInvoice');
  assert.equal(cue({ from: { email: 'demo@esta.example.invalid' }, subject: 'Betaling' }).kind, 'freightInvoice');
  assert.equal(cue({ subject: 'Esta factura' }).kind, 'invoice');
  assert.equal(cue({ subject: 'Fiesta', bodyText: 'Esta oferta' }), null);
});

test('Container review uses explicit references, never pasted order ids, and preserves currencies', () => {
  const result = cue({ subject: 'Betaalverzoek container PO-2026-001', bodyText: 'USD 3,200.00' });
  assert.equal(result.kind, 'container');
  assert.equal(result.taskTitle, 'Containerbetaling controleren · PO-2026-001');
  assert.equal(result.amount, 'USD 3,200.00');
  assert.equal(cue({ attachments: [{ fileName: 'Packing_List_MSCU1234567.pdf' }] }).reference, 'MSCU1234567');
  assert.equal(cue({ subject: 'Container 203' }).reference, undefined);
  assert.equal(cue({ subject: 'Container PO-2026-001 en PO-2026-002' }).reference, undefined);
  assert.equal(cue({ subject: 'MSCU1234567 voor PO-2026-001 en PO-2026-002' }).reference, undefined);
});

test('Payment checks require invoices, pro forma documents or explicit payment cues', () => {
  for (const subject of ['Factuur 20261204', 'Transportfactuur INV-2409', 'Betaalverzoek', 'Containerbetaling',
    'Pro forma container', 'Containerfactuur', 'Payment container PO-2026-001']) {
    assert.equal(cue({ subject }).paymentReview, true, subject);
  }
  for (const subject of ['Bill of lading', 'Packing list', 'Container PO-2026-001', 'Transportofferte EST-261210',
    'Offerteaanvraag', 'TICA creditnota 20261204', 'Factuurverzoek']) {
    assert.equal(cue({ subject }).paymentReview, false, subject);
  }
  assert.equal(cue({ bodyText: 'Kun je de leverdatum bevestigen?' }).paymentReview, false);
  assert.equal(cue({ subject: 'Container', attachments: [{ fileName: 'Proforma.pdf' }] }).paymentReview, true);
});

test('The invoice finder gets a unique invoice number, separate from the purchase order', () => {
  const mixed = cue({
    subject: 'Betaalverzoek container PO-2026-001', bodyText: 'Gelieve invoice INV-2409 na te kijken.',
    attachments: [{ fileName: 'INV-2409.pdf' }],
  });
  assert.equal(mixed.reference, 'PO-2026-001');
  assert.equal(mixed.invoiceReference, 'INV-2409');
  assert.equal(cue({ subject: 'Transportfactuur INV-2409' }).invoiceReference, 'INV-2409');
  assert.equal(cue({ subject: 'Factuurnummer 20261204' }).invoiceReference, '20261204');
  assert.equal(cue({ subject: 'Factuur nr. EST-261210' }).invoiceReference, 'EST-261210');
  for (const subject of ['Factuur PO-2026-001', 'Invoice MSCU1234567', 'Transportofferte EST-261210',
    'Betaling ESTA-261210', 'Factuur 1000 EUR', 'Factuur 2026-10-12', 'Factuur 20261204 en INV-4567',
    'Betaling container PO-2026-001', 'Factuur INV-2409 en INV-2408', 'Factuur INV-2409 en 2408']) {
    assert.equal(cue({ subject }).invoiceReference, undefined, subject);
  }
});

test('Current author only, including when a quote or footer would suggest a different action', () => {
  for (const bodyText of [
    'Dank!\n> TICA creditnota 20261204', 'OK\nOp 2 december schreef Jan:\nESTA transportofferte',
    'Thanks\nOn Dec 5 Amy wrote:\nInvoice USD 3,200.00', 'Dank!\n-- \nPlease confirm payment',
  ]) assert.equal(cue({ bodyText }), null);
  assert.equal(cue({ subject: 'Re: Factuur', bodyText: 'Dank je wel.' }), null);
  assert.equal(cue({ ownText: '', bodyText: 'Quote request' }), null);
  assert.equal(cue({ ownText: 'OK', quotedText: 'TICA creditnota', translation: 'Levering container' }), null);
  assert.equal(cue({ direction: 'OUT', subject: 'Offerte' }), null);
  assert.equal(cue({ bodyText: 'Gelieve de factuur na te kijken.\n> Totaal € 15,00' }).amount, undefined);
});

test('Requesting a document is different from submitting one', () => {
  assert.equal(cue({ bodyText: 'Kunnen jullie de factuur sturen?' }).label, 'Factuurverzoek');
  assert.equal(cue({ bodyText: 'Zou je een offerte kunnen sturen?' }).label, 'Offerteaanvraag');
  assert.equal(cue({ bodyText: 'Please find attached our quote.' }).label, 'Offerte');
  assert.equal(cue({ bodyText: 'Kun je de leverdatum bevestigen?' }).kind, 'task');
  assert.equal(cue({ subject: 'Factuur INV-42137' }).reference, 'INV-42137');
  assert.equal(cue({ subject: 'Betaling ontvangen' }).kind, 'task');
  assert.equal(cue({ subject: 'Betaling via https://example.invalid' }).taskTitle, 'Betalingsstatus controleren');
});

test('Skip ambiguous, invalid, unlabelled or partial amounts', () => {
  for (const bodyText of ['€ 100 en € 121', 'USD 125 / € 100', '€ 80 en CNY 650', '100', '$350', '10.456,131 EUR', '€ 310,99,00']) {
    assert.equal(cue({ subject: 'Factuur', bodyText }).amount, undefined, bodyText);
  }
  assert.equal(cue({ subject: 'Factuur', bodyText: 'Totaal 1.240,20 EUR' }).amount, '1.240,20 EUR');
  assert.equal(cue({ subject: 'Factuur', bodyText: 'Totaal € 12,20\n€ 12,20' }).amount, '€ 12,20');
  assert.equal(cue({ subject: 'Factuur', snippet: '€ 30,00', bodyText: null, bodyLoaded: false }).amount, undefined);
});

test('A partial source can suggest a check but cannot supply amounts or numbers', () => {
  for (const fields of [
    { snippet: '€ 30,00', bodyText: null }, { bodyText: '€ 30,00', bodyReady: false },
    { bodyText: '€ 30,00' + ' '.repeat(5000) + '€ 31,00' },
    { bodyText: '€ 30,00', attachments: Array.from({ length: 31 }, () => ({ fileName: 'order.pdf' })) },
  ]) {
    const result = cue({ subject: 'Factuur INV-42137', ...fields });
    assert.equal(result.kind, 'invoice');
    assert.equal(result.amount, undefined);
    assert.equal(result.reference, undefined);
    assert.equal(result.invoiceReference, undefined);
  }
});

test('Existing open tasks are reused and completed tasks do not block later follow-up', () => {
  const result = cue({ subject: 'Container PO-2026-001' });
  const task = { id: 408, title: 'Levering nakijken', threadId: source.threadId, doneAt: null };
  assert.equal(openMailTask([task], source, result), task);
  assert.equal(openMailTask([{ ...task, doneAt: '2026-12-10' }], source, result), undefined);
  assert.equal(openMailTask([{ ...task, threadId: 44, title: result.taskTitle }], source, result)?.id, 408);
  assert.equal(openMailTask([{ ...task, threadId: 44 }], source, result), undefined);
});

test('Sales document links require positive ERP ids and unambiguous records', () => {
  const proposal = cue({ subject: 'Factuur VF-2026-0010', erpDocumentId: 999999 });
  const sent = { ...source, direction: 'OUT', erpDocumentId: 14, erpDocumentNumber: 'VF-2026-0010' };
  const event = { documentId: 14, documentNumber: 'VF-2026-0010' };
  assert.equal(suggestedSale(source, proposal, [], []), null);
  assert.equal(suggestedSale(source, proposal, [sent], []).id, 14);
  assert.equal(suggestedSale(source, proposal, [], [event]).id, 14);
  assert.equal(suggestedSale(source, proposal, [{ ...sent, threadId: 912 }], []), null);
  assert.equal(suggestedSale(source, proposal, [{ ...sent, direction: 'IN' }], []), null);
  assert.equal(suggestedSale(source, proposal, [{ ...sent, erpDocumentNumber: 'VF-2026-0011' }], []), null);
  assert.equal(suggestedSale(source, proposal, [sent], [{ ...event, documentId: 23 }]), null);
  assert.equal(suggestedSale(source, proposal, [], [{ ...event, documentId: -7 }]), null);
});
