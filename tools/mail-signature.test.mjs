import test from 'node:test';
import assert from 'node:assert/strict';
import { guessLanguage, outgoingLanguage } from '../src/app/features/inbox/chat-language.ts';
import { usesEnrosedSignature } from '../src/app/features/inbox/data/mail-signature.ts';

test('A matching AI draft carries its target language, never the Dutch reference or a swapped-out version', () => {
  const translated = { given: 'OK.', language: 'IT', text: 'Prima, uw bestelling is bevestigd.' };
  assert.equal(outgoingLanguage(' OK.\n', translated), 'it');
  assert.equal(outgoingLanguage('OK.', { ...translated, swapped: true }), null);
  assert.equal(outgoingLanguage('OK.', { ...translated, language: 'xx' }), null);
  assert.equal(outgoingLanguage('OK.', { language: 'fr' }), null);
  assert.equal(outgoingLanguage('Bonjour, merci pour votre commande.', translated), 'fr');
  assert.equal(outgoingLanguage('Hier is de factuur voor uw bestelling.', { ...translated, swapped: true }), 'nl');
});

test('The actual message can identify all ten supported Mail languages', () => {
  for (const [language, body] of Object.entries({
    nl: 'Goedemorgen, de bestelling wordt morgen geleverd.',
    en: 'Please confirm your order and the delivery.',
    fr: 'Bonjour, merci pour votre commande.',
    de: 'Wir haben Ihre Bestellung erhalten.',
    es: 'Hola, gracias por su pedido.',
    it: 'Grazie per il vostro ordine.',
    pt: 'Olá, obrigado pela sua encomenda.',
    pl: 'Dzień dobry, dziękuję za zamówienie.',
    tr: 'Merhaba, sipariş için çok teşekkürler.',
    el: 'Ευχαριστώ για την παραγγελία σας.',
  })) {
    assert.equal(outgoingLanguage(body), language, body);
    assert.equal(outgoingLanguage('OK', { given: 'OK', language }), language);
  }
});

test('Ambiguous, short and attachment-only sends defer to the server without using quoted text or links', () => {
  for (const body of ['', 'OK', 'Merci', '12 × RUBY', 'https://example.invalid/confirm/your/order/and/delivery',
    'Dank!\n> Please confirm your order and the delivery.', 'OK\nOn Monday Ava wrote:\nBonjour, merci pour votre commande.']) {
    assert.equal(outgoingLanguage(body), null, body);
  }
  assert.equal(guessLanguage('Merci'), 'fr');
});

test('Only full ENROSED messages and replies replace the pending mailbox signature', () => {
  assert.equal(usesEnrosedSignature('hello@enrosed.com'), true);
  assert.equal(usesEnrosedSignature(' Sender@Enrosed.BE ', null, 'FULL'), true);
  for (const from of [null, 'user@enrosed.com.example', 'user@not-enrosed.be', 'alias@example.invalid']) {
    assert.equal(usesEnrosedSignature(from), false);
  }
  assert.equal(usesEnrosedSignature('sender@enrosed.com', 41), false);
  assert.equal(usesEnrosedSignature('sender@enrosed.com', null, 'NAME'), false);
  assert.equal(usesEnrosedSignature('sender@enrosed.com', null, 'NONE'), false);
});
