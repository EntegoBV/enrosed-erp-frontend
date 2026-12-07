import type { Routes, UrlMatchResult, UrlSegment } from '@angular/router';
import { MailApp } from './mail-app';

/**
 * /mail and /mail/<id> are one screen: the list stays as it is while a conversation opens beside it (desk) or over
 * it (phone). One route with this matcher keeps one component alive across both addresses; two path routes would
 * rebuild the list on every conversation.
 */
export function mailListMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 0) return { consumed: [] };
  return segments.length === 1 && /^\d+$/.test(segments[0].path) ? { consumed: segments, posParams: { id: segments[0] } } : null;
}

/** /mail/relaties and /mail/relaties/<klant|leverancier|prospect>/<id>: one screen too, the list beside the card. */
export function relationsMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 0 || segments[0].path !== 'relaties') return null;
  if (segments.length === 1) return { consumed: segments };
  return segments.length === 3 && /^(klant|leverancier|prospect|contact)$/.test(segments[1].path) && /^\d+$/.test(segments[2].path)
    ? { consumed: segments, posParams: { kind: segments[1], id: segments[2] } } : null;
}

/**
 * The mail app, grown into the CRM: its own shell (mail-app.ts) around the conversations, the relations, what to
 * follow up, and its own settings. A lazy chunk of its own.
 */
export const MAIL_ROUTES: Routes = [
  {
    path: '',
    component: MailApp,
    children: [
      { path: 'instellingen', title: 'Instellingen', loadComponent: () => import('./mail-settings').then((m) => m.MailSettings) },
      { path: 'opvolgen', title: 'Opvolgen', loadComponent: () => import('./crm-tasks').then((m) => m.CrmTasks) },
      { path: 'pijplijn', title: 'Pijplijn', loadComponent: () => import('./crm-pipeline').then((m) => m.CrmPipelinePage) },
      { matcher: relationsMatcher, title: 'Relaties', loadComponent: () => import('./crm-relations').then((m) => m.CrmRelations) },
      { matcher: mailListMatcher, title: 'Mail', loadComponent: () => import('./inbox-page').then((m) => m.InboxPage) },
    ],
  },
];
