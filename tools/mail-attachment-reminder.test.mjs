import assert from 'node:assert/strict';
import test from 'node:test';
import { mentionsAttachment } from '../src/app/features/inbox/composer/attachment-reminder.ts';

test('Recognises an attachment in a new message or reply', () => {
  for (const body of [
    'In bijlage vind je de verkoopfactuur.',
    'Goedemorgen,\n\nDe offerte staat in de bijlage.',
    'Zie bijlagen voor de nieuwe prijzen.',
    'Ik heb de pakbon bijgevoegd.',
    'Bijgaand onze catalogus.',
    'I’ve attached the updated quote.',
    'Please find attached our offer.',
    'Please see the attachment.',
    'Vous trouverez ci-joint le devis.',
    'Le catalogue est en pièce jointe.',
    'Anbei finden Sie das Angebot.',
    'Die Preisliste finden Sie im Anhang.',
    'Gisteren was er geen bestand bijgevoegd. Zie de bijlage voor de nieuwe versie.',
  ]) assert.equal(mentionsAttachment(body), true, body);
});

test('Ignores negations, quoted text and ordinary references to documents', () => {
  for (const body of [
    '',
    'De offerte volgt vrijdag.',
    'Bedankt voor de bijlage.',
    'Ik heb de factuur niet bijgevoegd.',
    'Ik zie de bijlage niet.',
    'I cannot see the attachment.',
    'Thanks for your attachment.',
    'The file is not attached.',
    'Le devis n’est pas en pièce jointe.',
    'Die Rechnung ist nicht im Anhang.',
    'Dank!\n > In de bijlage vind je de prijslijst.',
    'Goed ontvangen.\nOp 10 december schreef Eva:\nIn bijlage staat de factuur.',
    'OK.\nOn 1 December John wrote:\nSee attachment.',
    'Thanks.\n-----Original Message-----\nPlease find attached our quote.',
  ]) assert.equal(mentionsAttachment(body), false, body);
});
