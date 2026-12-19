import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { openDeliveryTerm } from '../src/app/features/sales/quote-status.ts';
import { displayDay, displayMoment } from '../src/app/shared/display-date.ts';
import { formatAmount, centUp } from '../src/app/shared/money.ts';
import { eur, eurWhole } from '../src/app/features/finance/cash-format.ts';
import { eurText } from '../src/app/core/api/stock-batch-units.ts';
import { fileURLToPath } from 'node:url';

// The schedule imports Angular's extensionless ../../shared/money. Compile
// the real dependency graph, with no substitutes for monetary rounding.
async function model(name) {
  const script = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/app/features/' + name + '.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node', target: 'es2022',
  });
  return import('data:text/javascript;base64,' + Buffer.from(script.outputFiles[0].contents).toString('base64'));
}

test('terms keep fixed invoices and exactly allocate each agreed cent at a half-cent boundary', async () => {
  const { schedulePreset, scheduleRowAmounts, resplitRemainder, scheduleRowAmount } = await model('purchasing/partner-advance-schedule-state');
  assert.deepEqual(scheduleRowAmounts(schedulePreset('30_70', 884.05), 884.05), [265.22, 618.83]);
  assert.equal(scheduleRowAmount({ mode: 'PERCENT', value: 12.3456, locked: false }, 25000), 3086.40);
  for (let n = 201; n <= 20000; n++) {
    const plan = schedulePreset('30_70', n / 100);
    const amounts = scheduleRowAmounts(plan, n / 100).map(amount => Math.round(amount * 100));
    const first = Math.floor((3 * n + 5) / 10);
    assert.deepEqual(amounts, [first, n - first]);
  }
  const fixed = {id: 3, label: 'Vast', mode: 'AMOUNT', value: 21, fixedAmountEur: 21, locked: true};
  const divided = resplitRemainder([fixed], 293.55, 42, 2);
  assert.deepEqual(scheduleRowAmounts(divided, 293.55), [21, 115.28, 115.27]);
  assert.equal(divided[0].id, fixed.id);
});

test('each open quotation shows one relevant next step', () => {
  const available = {productId: 1, inStock: true};
  const missing = {productId: 2, inStock: false};
  const unavailable = {productId: 3, inStock: false, unavailable: true};
  for (const status of ['VERZONDEN', 'BEKEKEN']) {
    const quote = {status, deliveryTerms: 'TE_BEPALEN'};
    assert.deepEqual(openDeliveryTerm(quote, [available, unavailable, missing]), {line: missing});
    assert.equal(openDeliveryTerm(quote, [available, unavailable, {...missing, deliveryWeek:'2027-W01'}]), 'send');
    assert.equal(openDeliveryTerm({...quote,deliveryTerms:'AANGEVULD'}, [missing]), null);
  }
  assert.equal(openDeliveryTerm({status:'CONCEPT', deliveryTerms:'TE_BEPALEN'}, [missing]), null);
});

test('Belgian civil dates and a Brussels 24-hour clock at midnight and the two DST changes', () => {
  assert.equal(displayDay('2026-12-29'), '29 dec 2026');
  assert.equal(displayDay('2026-09-08', 'nl-BE', false), '8 sep');
  assert.equal(displayDay('bad-date'), '');
  assert.equal(displayMoment('2026-12-29T23:03:00Z'), '30 dec 2026 00:03');
  assert.equal(displayMoment('2026-03-29T01:05:00Z'), '29 mrt 2026 03:05');
  assert.equal(displayMoment('2026-10-25T01:01:00Z'), '25 okt 2026 02:01');
  assert.equal(displayMoment('2026-07-14T16:07:00Z'), '14 jul 2026 18:07');
});

test('summary cards, signed balances and stock batches retain cents', () => {
  for (const [amount, expected] of [[3.4205,3.43],[3.42,3.42],[3.421,3.43],[-12.341,-12.35],[0,0],[0.001,0.01]]) {
    assert.equal(centUp(amount), expected);
    assert.equal(eur(amount), eurWhole(amount));
    assert.equal(eurText(amount,0), eurText(amount,2));
    const end = formatAmount(Math.abs(expected));
    for (const output of [eurWhole(amount), eurText(amount,0)]) assert.ok(output.endsWith(end), output);
  }
});

test('register captions retain cents and split a localized calendar day as a whole', async () => {
  const purchase = await model('purchasing/purchase-list-model');
  const sales = await model('sales/sales-list-model');
  assert.equal(purchase.shortDay('2026-12-29'), '29 dec');
  assert.deepEqual(purchase.dayParts(purchase.statusLine({status:'ONDERWEG', expectedArrival:'2026-12-29'})),
    {lead:'verwacht ', day:'29 dec 2026'});
  assert.equal(sales.shortDay('2026-12-29', '2027-01-03'), '29 dec 2026');
  assert.equal(sales.shortDay('2026-12-29', '2026-01-03'), '29 dec');
  assert.equal(sales.trailEuro(3.421), sales.wholeEuro(3.43));
  assert.equal(sales.trailEuro(3.421).replace(/\s/g, ' '), '€ 3,43');
  assert.equal(sales.roundedAway(3.43), false);
  assert.equal(sales.roundedAway(3.421), true);
});

test('the same day is readable on a purchase, stock movement, customer, invoice and closing', async () => {
  const cases = [
    ['purchasing/purchase-invoices','dayText'], ['sales/sales-advance-billing','dayText'],
    ['products/product-batches','batchDate'], ['products/product-price-build','costDate'],
    ['products/stock-booking','dayLabel'], ['customers/customer-login-state','loginDate'],
    ['login-requests/login-request-state','dateText'], ['inventory/inventory-closing','dateText'],
    ['finance/invoice-finder','longDate'], ['finance/invoice-finder','deskDate'], ['tica/tica-format','ticaDate'],
  ];
  for (const [file, name] of cases) {
    const methods = await model(file);
    for (const [day, expected] of [['2026-12-29','29 dec 2026'], ['2026-09-07','7 sep 2026'], ['2028-02-29','29 feb 2028']]) {
      assert.equal(methods[name](day), expected, file + ' ' + name);
    }
  }
  assert.equal(displayDay('2026-02-29'), '');
  const closing = await model('inventory/inventory-closing');
  assert.equal(closing.dateTimeText('2026-12-31T23:12:00Z'), '1 jan 2027 00:12');
  const customer = await model('customers/customer-login-state');
  assert.equal(customer.loginMoment('2026-12-31T23:12:00Z'), '1 jan 2027 om 00:12');
  const tica = await model('tica/tica-format');
  assert.equal(tica.ticaMoment('2026-12-31T23:12:00Z'), '1 jan 2027 00:12');
  assert.equal(tica.ticaMoment('2026-12-31T23:12:00'), '31 dec 2026 · 23:12');
  const sync = await model('settings/website-sync-copy');
  assert.equal(sync.shortMoment('2026-12-31T23:12:00Z', new Date('2027-01-01T04:30:00Z')), '00:12');
  assert.equal(sync.shortMoment('2026-12-31T22:12:00Z', new Date('2027-01-01T04:30:00Z')), '31 dec 2026 23:12');
});

test('the amount on the home screen, in a bank line and in the invoice finder agrees with the dossier', async () => {
  const home = await model('dashboard/home-priority');
  const closing = await model('finance/cash-format');
  const finance = await model('finance/finance-format');
  const finder = await model('finance/invoice-finder');
  const analyses = await model('analyses/analyses-words');
  const forms = [home.eurText, closing.eurK, finance.signedEur, finder.eurText, analyses.eurShort];
  for (const value of [0,0.001,0.004,-0.002,3.4205,-12.341,0.1+0.2,0.29,1.19,9999.99,-21792.692]) {
    const end = formatAmount(Math.abs(value));
    for (const format of forms) {
      const shown = format(value);
      assert.ok(shown.endsWith(end), shown + ' ' + end);
      assert.equal(/[−-]/.test(shown), value < 0, shown);
    }
    assert.ok(finder.amountText({amount: value,currency:'USD'}).endsWith(end));
  }
});
