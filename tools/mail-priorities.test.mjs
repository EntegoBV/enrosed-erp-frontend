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
const { categories, badge, nextUnreadChat } = await import('../src/app/features/inbox/list/mail-priority.ts');
hooks.deregister();

const sample = {name:'Studio Dahlia',counterpartEmail:'orders@example.invalid',subject:'Levering',lastDirection:'IN'};
const tags = fields => categories({...sample,...fields});

test('Our ERP notices have no categories, even with cached sales words or a manual override', () => {
  const notice = {...sample, key:'e-hello@enrosed.com', subject:'Offerteaanvraag', urgent:true};
  for (const fields of [
    {kind:'INTERNAL'}, {kind:'INTERNAL', tags:null}, {kind:'INTERNAL', tags:['sales'], manual:'sales'},
    {kind:'INTERNAL', key:'e-ops@example.invalid'}, {key:'e-contact@ENROSED.be'}, {},
    {kind:'NOTIFICATION', key:'e-notice@example.invalid', tags:[], manual:'sales'},
  ]) {
    const row = {...notice,...fields};
    assert.deepEqual(categories(row), []);
    assert.equal(badge(row), null);
  }
  assert.deepEqual(tags({key:'e-person@enrosed.com.other.invalid', subject:'Offerteaanvraag', tags:null}), ['sales','important']);
  assert.deepEqual(tags({kind:'CONVERSATION', tags:['sales']}), ['sales']);
});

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

test('Unread navigation favours important mail and does not revisit the same messages', () => {
  const ordinary = {...sample,key:'a',unread:2,lastMessageAt:'2026-12-10'};
  const invoice = {...sample,key:'b',subject:'Invoice 2026001',unread:1,lastMessageAt:'2026-12-09'};
  const rows = [ordinary,{...ordinary,key:'done',archived:true,urgent:true},{...ordinary,key:'read',unread:0,urgent:true},invoice];
  assert.equal(nextUnreadChat(rows,null,new Map()),invoice);
  assert.equal(nextUnreadChat(rows,'b',new Map()),ordinary);
  assert.equal(nextUnreadChat(rows,'a',new Map([['b',invoice.lastMessageAt]])),null);
  assert.equal(nextUnreadChat(rows,'a',new Map([['b','2026-12-08']])),invoice);
  assert.equal(nextUnreadChat([],null,new Map()),null);
});

test('A supplier announcing a product does not crowd out buying enquiries', () => {
  for (const fields of [
    {subject:'Wholesale new arrivals',topic:'SAMPLE'},
    {subject:'Productcatalogus',summary:'Leverancier presenteert een nieuwe reeks voor wholesale.'},
    {subject:'Onze nieuwe collectie',preview:'Bekijk onze prijslijst',party:{type:'PROSPECT'}},
  ]) assert.deepEqual(tags(fields), ['other']);
  assert.deepEqual(tags({subject:'New arrivals',snippet:'Please send us a quotation.'}), ['sales','important']);
  assert.deepEqual(tags({subject:'Wholesale new arrivals',manual:'sales'}), ['sales','important']);
});
