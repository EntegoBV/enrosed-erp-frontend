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

/** The mail app: its own shell (mail-app.ts) around the conversations and its own settings. A lazy chunk of its own. */
export const MAIL_ROUTES: Routes = [
  {
    path: '',
    component: MailApp,
    children: [
      { path: 'instellingen', title: 'Mailboxen', loadComponent: () => import('./mail-settings').then((m) => m.MailSettings) },
      { matcher: mailListMatcher, title: 'Mail', loadComponent: () => import('./inbox-page').then((m) => m.InboxPage) },
    ],
  },
];
