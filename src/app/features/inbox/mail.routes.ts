import type { Routes, UrlMatchResult, UrlSegment } from '@angular/router';

/**
 * /mail is the chat list; the chat that is open stands in the query (?chat=<key>), so opening one never rebuilds the
 * list. /mail/<id> is the old address of one conversation (links in push banners, on Opvolgen, on a relation's card,
 * in the ERP): the same screen takes it and replaces it with the chat that conversation belongs to. One route with
 * this matcher keeps one component alive across both.
 */
export function mailListMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 0) return { consumed: [] };
  return segments.length === 1 && /^\d+$/.test(segments[0].path) ? { consumed: segments, posParams: { id: segments[0] } } : null;
}

/** /mail/relaties and /mail/relaties/<klant|leverancier|prospect|contact>/<id>: one screen too, the list beside the card. */
export function relationsMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length === 0 || segments[0].path !== 'relaties') return null;
  if (segments.length === 1) return { consumed: segments };
  return segments.length === 3 && /^(klant|leverancier|prospect|contact)$/.test(segments[1].path) && /^\d+$/.test(segments[2].path)
    ? { consumed: segments, posParams: { kind: segments[1], id: segments[2] } } : null;
}

/**
 * The mail app, grown into the CRM: its own shell (mail-app.ts) around the chats, the relations, what to follow up,
 * the quotes on their way, and its own settings. A lazy chunk of its own.
 */
export const MAIL_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./mail-app').then(m => m.MailApp),
    children: [
      { path: 'instellingen', title: 'Instellingen', loadComponent: () => import('./mail-settings').then((m) => m.MailSettings) },
      { path: 'agenda', title: 'Agenda', loadComponent: () => import('./agenda/mail-agenda').then((m) => m.MailAgenda) },
      { path: 'opvolgen', title: 'Opvolgen', loadComponent: () => import('./crm-tasks').then((m) => m.CrmTasks) },
      { path: 'offertes', title: 'Offertes', loadComponent: () => import('./crm-pipeline').then((m) => m.CrmPipelinePage) },
      /* The screen was called Pijplijn until round 7 (Emre: "een raar woord"); its old address still lands on it. */
      { path: 'pijplijn', pathMatch: 'full', redirectTo: 'offertes' },
      { matcher: relationsMatcher, title: 'Relaties', loadComponent: () => import('./crm-relations').then((m) => m.CrmRelations) },
      { matcher: mailListMatcher, title: 'Mail', loadComponent: () => import('./inbox-page').then((m) => m.InboxPage) },
    ],
  },
];
