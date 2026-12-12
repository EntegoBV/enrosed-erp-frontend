import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

export type AppManifest = 'staff' | 'partner' | 'mail' | 'documents' | 'media';

export const APP_START = {
  staff: '/dashboard',
  partner: '/partner',
  mail: '/mail',
  documents: '/files/documents?view=all&kind=DOCUMENT',
  media: '/files/media?view=all&kind=IMAGE',
} as const satisfies Record<AppManifest, string>;

// Keep the initial links in index.html and the SPA's route changes in sync.
const HEAD = {
  staff: ['manifest', 'Enrosed ERP', '/apple-touch-icon.png?v=2', '/icons/erp-512.png'],
  partner: ['partner', 'Partnerportaal', '/icons/partner-180.png', '/icons/icon-512.png'],
  mail: ['mail', 'Enrosed Mail', '/icons/mail-touch-180.png?v=2', '/icons/mail-192.png?v=2'],
  documents: ['documents', 'Enrosed Documenten', '/icons/documents-180.png', '/icons/documents-192.png'],
  media: ['media', 'Enrosed Media', '/icons/media-180.png', '/icons/media-192.png'],
} as const satisfies Record<AppManifest, readonly [string, string, string, string]>;

const LOCAL_ORIGIN = 'https://enrosed.invalid';

/** Only local destinations may be used for returnTo. */
export function localAppAddress(value: string | null): URL | null {
  if (!value?.startsWith('/') || value.startsWith('//')) return null;
  try {
    const url = new URL(value, LOCAL_ORIGIN);
    return url.origin === LOCAL_ORIGIN ? url : null;
  } catch { return null; }
}

function inside(path: string, root: string): boolean {
  return path === root || path.startsWith(root + '/');
}

export function appForAddress(address: string | null): AppManifest {
  const url = localAppAddress(address);
  if (!url) return 'staff';
  const path = url.pathname;
  if (inside(path, '/mail') || inside(path, '/inbox')) return 'mail';
  if (inside(path, '/files/documents')) return 'documents';
  if (inside(path, '/files/media')) return 'media';
  if (inside(path, '/partner')) return 'partner';
  if (path === '/login') {
    const next = localAppAddress(url.searchParams.get('returnTo'));
    if (next && next.pathname !== '/login') return appForAddress(next.pathname);
    if (url.searchParams.get('partner') === '1') return 'partner';
  }
  return 'staff';
}

export function staffWorkspaceLoginPath(address: string): string {
  const app = appForAddress(address);
  switch (app) {
    case 'mail': return '/mail/login';
    case 'documents': return '/files/documents/login';
    case 'media': return '/files/media/login';
    default: return '/login';
  }
}

export function useAppManifest(doc: Document, which: AppManifest): void {
  const [file, name, touchIcon, favicon] = HEAD[which];
  const link = doc.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  const href = '/' + file + '.webmanifest';
  // A standalone session keeps the identity of the icon that opened it.
  // Visiting Mail inside ERP must not turn this window into a Mail install.
  const view = doc.defaultView;
  if (view && (view.matchMedia('(display-mode: standalone)').matches ||
      (view.navigator as Navigator & { standalone?: boolean }).standalone)) return;
  if (link && link.getAttribute('href') !== href) {
    // Replace the link itself so the browser can discover a new manifest.
    const next = doc.createElement('link');
    next.rel = 'manifest';
    next.href = href;
    link.replaceWith(next);
  }
  doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
  doc.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', touchIcon);
  doc.querySelector('link[rel="icon"]')?.setAttribute('href', favicon);
}

/** Match the active route on SPA navigations, after lazy workspaces have mounted or torn down. */
export function trackAppManifest(): void {
  const router = inject(Router);
  const doc = inject(DOCUMENT);
  const subscription = router.events.subscribe(event => {
    if (event instanceof NavigationEnd && !/^\/login(?:[?#]|$)/.test(event.urlAfterRedirects)) {
      useAppManifest(doc, appForAddress(event.urlAfterRedirects));
    }
  });
  inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
}
