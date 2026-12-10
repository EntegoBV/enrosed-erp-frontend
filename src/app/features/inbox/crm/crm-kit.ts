import { mailIconOf, type MailIconName } from '../ui/mail-icon';

/*
 * The glyph of an old icon name for the CRM places (round 9, package web-crm). The time words, the chip row's fade and
 * the large title's collapse are the kit's (ui/mail-kit.ts). Pure and lazy: only the CRM places and the card import this.
 */

/** The ERP's icon names that the mail glyphs do not carry, as the nearest mail glyph. */
const MORE_NAMES: Readonly<Record<string, MailIconName>> = {
  order: 'quotes', receipt: 'file', eye: 'info', bank: 'check', truck: 'send', repeat: 'clock', activity: 'clock', tag: 'pin', home: 'pin',
  analytics: 'quotes', send: 'send', tick: 'check',
};

/** A glyph for an icon name of either set (the ERP's or the mail app's); `fallback` when neither knows it. */
export function crmGlyph(name: string | null | undefined, fallback: MailIconName = 'clock'): MailIconName {
  return (name ? MORE_NAMES[name] ?? mailIconOf(name) : null) ?? fallback;
}
