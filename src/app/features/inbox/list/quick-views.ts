import type { MailIconName } from '../ui/mail-icon';

export interface QuickView {
  id: string;
  label: string;
  icon: MailIconName;
  count?: number;
  kind?: string;
  filter?: string;
  route?: string;
}

/** Complete inbox views, independent of the current list page, mailbox and text search. */
export const WORK_VIEWS: QuickView[] = [
  { id: 'customers', label: 'Klanten beantwoorden', icon: 'relations', kind: 'klanten', filter: 'beantwoorden' },
  { id: 'suppliers', label: 'Ongelezen van leveranciers', icon: 'mail', kind: 'leveranciers', filter: 'ongelezen' },
  { id: 'prospects', label: 'Prospects beantwoorden', icon: 'person', kind: 'prospects', filter: 'beantwoorden' },
  { id: 'unknown', label: 'Nog te koppelen', icon: 'link', kind: 'onbekend' },
  { id: 'offers', label: 'Offertes', icon: 'quotes', route: '/mail/offertes' },
  { id: 'settlements', label: 'TICA-afrekeningen', icon: 'file', route: '/tica' },
];
