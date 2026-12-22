import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, finalize, tap, throwError } from 'rxjs';
import { Auth } from './auth';
import { WorkspaceTabs } from '../platform/workspace-tabs';
import { API_BASE } from './api.config';
import { InFlight } from './in-flight';

/**
 * Attaches the login key to every call to our own API and returns to the
 * login page the moment the server rejects it.
 *
 * The portal stays out of it: that is the customer side, which has no
 * account - only a token in the link.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(Auth);

  // Only the configured origin may receive the session, including after URL normalization.
  const target = new URL(request.url, document.baseURI);
  const isOurApi = target.origin === new URL(API_BASE).origin && !target.username && !target.password
    && target.pathname.startsWith('/api/');
  const isPortal = target.pathname.startsWith('/api/portal/') || target.pathname.startsWith('/api/v1/public/');
  const header = auth.header();

  const outgoing =
    isOurApi && !isPortal && (header || request.headers.has('Authorization'))
      ? request.clone({
          redirect: 'error',
          headers: header && !request.headers.has('Authorization') ? request.headers.set('Authorization', header) : request.headers,
        })
      : request;

  // A carton updates only the dedicated scanner. Creating or filling a draft from a pick
  // session is a normal sales mutation and must invalidate the shared lists.
  const scanOnly = request.method === 'POST' && (
    /\/api\/sales-orders\/\d+\/pallet-scan$/.test(request.url) ||
    (/\/api\/sales-orders\/pick-sessions\/[\da-f-]{36}$/i.test(request.url)
      && (request.body as { action?: string } | null)?.action !== 'ORDER')
  );
  // A committed staff change can affect several lists and totals. Never
  // reattach an earlier view after it, including in another browser tab.
  const mutation = isOurApi && !isPortal && !!header && !scanOnly && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
    // The research POST only fills a private cache, it never changes the open request or any list.
    && !request.url.startsWith(API_BASE + '/api/company-research/')
    && !/\/api\/customers\/\d+\/insight\/advice(?:\?|$)/.test(request.url)
    && !/\/(?:preview|calculate|validate|render|search)(?:\?|$)/.test(request.url);
  const tabs = mutation ? inject(WorkspaceTabs) : null;
  // Shared lists and photos forget at the start and at the end: a read that
  // ran across the change is never kept (erp-lists.ts, photo-cache.ts).
  const flight = mutation ? inject(InFlight) : null;
  flight?.bump(request.url);
  return next(outgoing).pipe(
    finalize(() => flight?.bump(request.url)),
    tap(event => { if (tabs && event instanceof HttpResponse && event.ok) tabs.written(request.method === 'DELETE' ? target.pathname : ''); }),
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && isOurApi && !isPortal && !request.url.includes('/api/auth/me')) {
        auth.endSession(outgoing.headers.get('Authorization'));
      }
      return throwError(() => error);
    }),
  );
};
