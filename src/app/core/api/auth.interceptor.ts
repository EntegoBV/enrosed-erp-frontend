import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { Auth } from './auth';
import { WorkspaceTabs } from '../platform/workspace-tabs';
import { API_BASE } from './api.config';

/**
 * Attaches the login key to every call to our own API and returns to the
 * login page the moment the server rejects it.
 *
 * The portal stays out of it: that is the customer side, which has no
 * account - only a token in the link.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(Auth);

  const isOurApi = request.url.startsWith(API_BASE);
  const isPortal = request.url.includes('/api/portal/');
  const header = auth.header();

  const outgoing =
    isOurApi && !isPortal && header && !request.headers.has('Authorization')
      ? request.clone({ setHeaders: { Authorization: header } })
      : request;

  // A committed staff change can affect several lists and totals. Never
  // reattach an earlier view after it, including in another browser tab.
  const mutation = isOurApi && !isPortal && !!header && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
    && !/\/(?:preview|calculate|validate|render|search)(?:\?|$)/.test(request.url);
  const tabs = mutation ? inject(WorkspaceTabs) : null;
  return next(outgoing).pipe(
    tap(event => { if (tabs && event instanceof HttpResponse && event.ok) tabs.written(request.method === 'DELETE' ? new URL(request.url, document.baseURI).pathname : ''); }),
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && isOurApi && !isPortal && !request.url.includes('/api/auth/me')) {
        auth.endSession(outgoing.headers.get('Authorization'));
      }
      return throwError(() => error);
    }),
  );
};
