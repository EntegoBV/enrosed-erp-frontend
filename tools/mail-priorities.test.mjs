import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { splitClosing } from '../src/app/features/inbox/data/mail-closing.ts';

// The Angular build resolves extensionless TypeScript imports. Use the same source here.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === '../data/mail-closing' ? specifier + '.ts' : specifier, context);
  },
});
const { categories, badge } = await import('../src/app/features/inbox/list/mail-priority.ts');
hooks.deregister();

const sample = {name:'Studio Dahlia',counterpartEmail:'orders@example.invalid',subject:'Levering',lastDirection:'IN'};
const tags = fields => categories({...sample,...fields});

test('Credit notes do not become payment proposals because of the sender or AI topic', () => {
  for (const note of ['Sales Credit Memo', 'Creditnota', 'Credit Note', 'Kredietnota', 'Gutschrift', 'Note de crédit']) {
    assert.deepEqual(tags({name:'Invoice',topic:'INVOICE',subject:'TICA Brussel - ' + note + ' 1234567'}), ['tica','important']);
  }
});

test('A shipping invoice is both ESTA and a payment, customs paperwork is not a payment', () => {
  assert.deepEqual(tags({name:'ESTA Transport',subject:'Transportfactuur INV-2409'}), ['esta','payments','important']);
  for (const example of ['Douane vraagt de factuur voor inklaring', 'Vraag om doorleverfacturen', 'Copy of the invoice']) {
    assert.deepEqual(tags({name:'ESTA Transport',topic:'INVOICE',subject:example}), ['esta','important']);
  }
  assert.deepEqual(tags({subject:'Oferta de esta semana'}),['other']);
  assert.deepEqual(tags({subject:'Betaling container TSTU1234567'}),['containers','payments','important']);
});

test('Unlinked buying enquiries, linked prospects and urgent mail surface in the work view', () => {
  assert.deepEqual(tags({subject:'Offerteaanvraag'}),['sales','important']);
  assert.deepEqual(tags({party:{type:'PROSPECT'}}),['sales','important']);
  assert.deepEqual(tags({subject:'Offerteaanvraag',party:{type:'SUPPLIER'}}),['other']);
  assert.deepEqual(tags({lastDirection:'OUT',subject:'Offerteaanvraag'}),['other']);
  assert.deepEqual(tags({starred:true}),['other','important']);
  assert.deepEqual(tags({urgent:true}),['other','important']);
});

test('Personal categories sort first and preserve a separate payment signal', () => {
  const row = {...sample, subject:'Invoice 950012',manual:'esta'};
  assert.deepEqual(categories(row),['esta','payments','important']);
  assert.equal(badge(row).label,'ESTA · Betaling');
  assert.deepEqual(tags({...row,manual:'other'}),['other']);
  assert.deepEqual(tags({...row,manual:undefined}),['payments','important']);
});

test('Long multilingual signatures collapse, postscripts and short sign-offs are preserved', () => {
  const body = 'Zie bijlage.';
  const signature = 'Met vriendelijke groeten, / Kind regards, / Mit freundlichen Grüssen,\nLogistiek\nteam@example.invalid';
  const after = 'P.S. Controleer het containernummer.';
  assert.deepEqual(splitClosing([body,signature,after].join('\n')), {body:body+'\n\n'+after,signature});
  assert.deepEqual(splitClosing(signature),{body:'',signature});
  assert.deepEqual(splitClosing('Met vriendelijke groet, Julie'),{body:'Met vriendelijke groet, Julie'});
});
