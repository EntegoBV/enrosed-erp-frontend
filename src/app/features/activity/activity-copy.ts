import type { ActivityCategory, ActivityEvent } from '../../core/api/models';

const ACTION_LABELS: Record<string, string> = {
  CREATED: 'Aangemaakt',
  DUPLICATED: 'Gekopieerd',
  UPDATED: 'Aangepast',
  SENT: 'Verstuurd',
  SHIPPED: 'Goederen verzonden',
  PAID: 'Betaald',
  STATUS_CHANGED: 'Status gewijzigd',
  RECEIVED: 'Ontvangst genoteerd',
  PAYMENT_ADDED: 'Betaling genoteerd',
  PAYMENT_DELETED: 'Betaling verwijderd',
  DOCUMENT_ADDED: 'Document toegevoegd',
  DOCUMENT_RENAMED: 'Document hernoemd',
  DOCUMENT_DELETED: 'Document verwijderd',
  PHOTO_ADDED: 'Foto toegevoegd',
  PHOTO_DELETED: 'Foto verwijderd',
  PHOTO_REORDERED: 'Foto’s herschikt',
  STOCK_BOOKED: 'Voorraad bijgeboekt',
  RECEIPT_REPORTED: 'Schade of tekort nagemeld',
  COSTS_APPLIED: 'Kostprijzen toegepast',
  DELETED: 'Verwijderd',
  CUSTOMER_ACCEPTED: 'Door klant aanvaard',
  CUSTOMER_REJECTED: 'Door klant afgewezen',
  CUSTOMER_CHANGE_REQUESTED: 'Wijziging gevraagd',
  IDENTITY_FINALIZED: 'Identiteit vastgelegd',
  CATALOG_EXPORTED: 'Catalogus met prijzen gemaakt',
  VOIDED: 'Ingetrokken',
  CANCELLED: 'Geannuleerd',
  CUSTOMER_CANCELLED: 'Door klant geannuleerd',
  RESTORED: 'Hersteld',
  /* Written on the invoice when the credit note is made, still in concept: nothing is credited yet. */
  CREDITED: 'Creditnota gemaakt',
  STOCK_RETURNED: 'Goederen terug in voorraad',
  CONFIRMED: 'Bevestigd',
  UNCONFIRMED: 'Teruggezet',
  CLOSING_FINALIZED: 'Definitief gemaakt',
  CLOSING_VERSION_STARTED: 'Nieuwe versie gestart',
  CLOSING_CONCEPT_DELETED: 'Concept verwijderd',
  MAIL_SENT: 'Mail verstuurd',
};

export const FINANCE_TYPES = new Set(['COMPANY_COST', 'RECURRING_COST', 'BANK_BALANCE', 'BANK_STATEMENT']);

const ENTITY_CATEGORIES: Record<string, ActivityCategory> = {
  SALES_ORDER: 'SALES',
  PARTNER_SALE_REPORT: 'SALES',
  PARTNER_LOGIN: 'SALES',
  PARTNER_PORTAL_SETTINGS: 'SALES',
  PURCHASE_ORDER: 'PURCHASING',
  SUPPLIER: 'PURCHASING',
  PRODUCT: 'CATALOGUE',
  PRODUCT_FAMILY: 'CATALOGUE',
  CUSTOMER: 'RELATIONS',
  CONTACT: 'RELATIONS',
  PLANNER_ITEM: 'PLANNING',
  COMPANY_COST: 'FINANCE',
  RECURRING_COST: 'FINANCE',
  BANK_BALANCE: 'FINANCE',
  BANK_STATEMENT: 'FINANCE',
};

const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  SALES: 'Verkoop',
  PURCHASING: 'Inkoop',
  CATALOGUE: 'Producten',
  RELATIONS: 'Relaties',
  PLANNING: 'Planning',
  FINANCE: 'Kosten & bank',
  OTHER: 'Overig',
};

const CATEGORY_ICONS: Record<ActivityCategory, string> = {
  SALES: 'sales',
  PURCHASING: 'purchase',
  CATALOGUE: 'products',
  RELATIONS: 'customers',
  PLANNING: 'calendar',
  FINANCE: 'exchange',
  OTHER: 'more',
};

export function activityActionLabel(action: string): string {
  const key = action.trim().toUpperCase();
  return ACTION_LABELS[key] ?? action.replaceAll('_', ' ').toLocaleLowerCase('nl-BE');
}

export function activityCategory(event: ActivityEvent): ActivityCategory {
  /* Costs and bank are always Kosten & bank, also while the backend still files them under OTHER. */
  if (FINANCE_TYPES.has(event.entityType.trim().toUpperCase())) return 'FINANCE';
  if (event.category && CATEGORY_LABELS[event.category]) return event.category;
  return ENTITY_CATEGORIES[event.entityType.trim().toUpperCase()] ?? 'OTHER';
}

export function activityCategoryLabel(category: ActivityCategory): string {
  return CATEGORY_LABELS[category];
}

export function activityCategoryIcon(category: ActivityCategory): string {
  return CATEGORY_ICONS[category];
}

export function activityEntityLabel(event: ActivityEvent): string {
  const type = event.entityType.trim().toUpperCase();
  if (type === 'PURCHASE_ORDER') return 'Inkooporder';
  if (type === 'SALES_ORDER') {
    return /factuur/i.test(`${event.entityLabel ?? ''} ${event.summary}`) ? 'Factuur' : 'Offerte';
  }
  if (type === 'PARTNER_SALE_REPORT') return 'Veilingverkoop';
  if (type === 'PARTNER_LOGIN') return 'Partnerlogin';
  if (type === 'PARTNER_PORTAL_SETTINGS') return 'Partnerportaal';
  if (type === 'PRODUCT') return 'Product';
  if (type === 'PRODUCT_FAMILY') return 'Productfamilie';
  if (type === 'SUPPLIER') return 'Leverancier';
  if (type === 'CUSTOMER') return 'Klant';
  if (type === 'CONTACT') return 'Contact';
  if (type === 'PLANNER_ITEM') return 'Planning';
  if (type === 'COMPANY_COST') return 'Kost';
  if (type === 'RECURRING_COST') return 'Vaste kost';
  if (type === 'BANK_BALANCE') return 'Banksaldo';
  if (type === 'BANK_STATEMENT') return 'Bankbeweging';
  if (type === 'BANK_ACCOUNT') return 'Bankrekening';
  if (type === 'COST_PARTY') return 'Aan wie';
  if (type === 'FAIR') return 'Beurs';
  if (type === 'STOCK_COUNT') return 'Telling';
  if (type === 'STOCK_CLOSING') return 'Jaarinventaris';
  if (type === 'MEDIA_ASSET') return 'Bestand';
  if (type === 'INBOX_THREAD') return 'Mail';
  if (type === 'INBOX_MAILBOX') return 'Mailbox';
  if (type === 'INBOX_SETTING') return 'Mailinstelling';
  return event.entityType.replaceAll('_', ' ').toLocaleLowerCase('nl-BE');
}

/** The kind of record behind a type, for a filter on a record that is not among the loaded events ("Inkooporder"). */
export function activityKindLabel(entityType: string): string {
  /* A sales order is a quote or an invoice; without its event the neutral word. */
  if (entityType.trim().toUpperCase() === 'SALES_ORDER') return 'Verkoopdocument';
  return activityEntityLabel({ entityType, entityLabel: null, summary: '' } as unknown as ActivityEvent);
}

/** "Inkooporder #62": the record filter's chip while its events are not loaded. */
export function activityRecordChip(entityType: string, entityId: string): string {
  return `${activityKindLabel(entityType)} #${entityId}`;
}

/** "deze inkooporder", "dit product", "dit agendapunt": the record of an event with the right Dutch article. */
export function activityRecordPhrase(event: ActivityEvent): string {
  const type = event.entityType.trim().toUpperCase();
  if (type === 'PRODUCT') return 'dit product';
  if (type === 'PLANNER_ITEM') return 'dit agendapunt';
  if (type === 'PARTNER_PORTAL_SETTINGS') return 'het partnerportaal';
  if (type === 'BANK_BALANCE') return 'dit banksaldo';
  if (type === 'MEDIA_ASSET') return 'dit bestand';
  if (type === 'COST_PARTY') return 'deze naam';
  return `deze ${activityEntityLabel(event).toLocaleLowerCase('nl-BE')}`;
}

export function activityRoute(event: ActivityEvent): string[] | null {
  if (event.action.trim().toUpperCase() === 'DELETED') return null;
  if (event.entityId === null) return null;
  const type = event.entityType.trim().toUpperCase();
  if (type === 'PURCHASE_ORDER') return ['/purchasing', String(event.entityId)];
  if (type === 'SALES_ORDER') return ['/sales', String(event.entityId)];
  /* A melding opens on Veilingverkopen (?melding=, activityQueryParams); a login or the costs on Instellingen › Partnerportaal. */
  if (type === 'PARTNER_SALE_REPORT') return ['/veilingverkopen'];
  if (type === 'PARTNER_LOGIN' || type === 'PARTNER_PORTAL_SETTINGS') return ['/settings'];
  if (type === 'PRODUCT') return ['/products', String(event.entityId)];
  if (type === 'PRODUCT_FAMILY') return ['/website/products'];
  if (FINANCE_TYPES.has(type)) return ['/costs'];
  if (type === 'CUSTOMER') return ['/customers'];
  if (type === 'SUPPLIER') return ['/suppliers'];
  if (type === 'CONTACT') return ['/contacten'];
  if (type === 'PLANNER_ITEM') return ['/dashboard/agenda'];
  if (type === 'INBOX_THREAD') return ['/mail', String(event.entityId)];
  return null;
}


/**
 * The query that goes with activityRoute: Kosten & bank keeps its section
 * in the query string, never in the path (a '?' inside a routerLink array
 * matched no route and ended on the dashboard).
 */
export function activityQueryParams(event: ActivityEvent): Record<string, string> | null {
  if (!activityRoute(event)) return null;
  const type = event.entityType.trim().toUpperCase();
  if (type === 'COMPANY_COST') return { view: 'costs', cost: String(event.entityId) };
  if (type === 'RECURRING_COST') return { view: 'costs', tab: 'recurring' };
  if (type === 'BANK_BALANCE') return { view: 'bank' };
  if (type === 'BANK_STATEMENT') return { view: 'bank', tab: 'movements' };
  if (type === 'PARTNER_SALE_REPORT') return { melding: String(event.entityId) };
  /* The settings line's id is the partner customer: its card opens (the login line's id is the login's own). */
  if (type === 'PARTNER_PORTAL_SETTINGS') return { sectie: 'partner-portal', klant: String(event.entityId) };
  if (type === 'PARTNER_LOGIN') return { sectie: 'partner-portal' };
  /* Customers and suppliers open their list searched on the record's name. */
  if ((type === 'CUSTOMER' || type === 'SUPPLIER') && event.entityLabel?.trim()) return { q: event.entityLabel.trim() };
  return null;
}

const CATEGORY_COLORS: Record<ActivityCategory, string> = {
  SALES: '#b75b72',
  PURCHASING: '#aa793d',
  CATALOGUE: '#7970a8',
  RELATIONS: '#4d8580',
  PLANNING: '#5e789d',
  FINANCE: '#2f7d5a',
  OTHER: '#7c7c84',
};

/** The category's colour (tiles, dots and the inspector kicker). */
export function activityCategoryColor(category: ActivityCategory): string {
  return CATEGORY_COLORS[category];
}
