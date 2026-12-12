import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { appForAddress } from './app-manifest';

export const DUO_WORKSPACES = [
  { key: 'staff', name: 'ERP' },
  { key: 'mail', name: 'Mail' },
  { key: 'documents', name: 'Documenten' },
  { key: 'media', name: 'Media' },
] as const;
export type DuoWorkspace = typeof DUO_WORKSPACES[number]['key'];
export type ClosedMode = 'duo' | 'iphone' | 'hybrid';
const PREFIX = 'enrosed.closed-duo.';

/** Follow the current workspace, including when Mail opens inside the ERP app.
 * Each install also offers its own setting in case WebKit isolates its storage. */
@Injectable({ providedIn: 'root' })
export class ClosedDuoLayout {
  private readonly doc = inject(DOCUMENT);
  private readonly view = this.doc.defaultView;
  readonly available = this.doc.documentElement.matches('[data-duo]:not([data-host])')
    && !!this.view?.matchMedia('(hover: none)').matches;
  private readonly current = signal(appForAddress(this.view ? this.view.location.pathname + this.view.location.search : '/'));
  readonly workspace = this.current.asReadonly();
  private readonly choices = signal<Partial<Record<DuoWorkspace, ClosedMode>>>({});
  readonly temporary = signal(false);
  readonly activeMode = computed<ClosedMode>(() => {
    const key = this.current();
    return key === 'partner' ? 'duo' : this.mode(key);
  });

  constructor() {
    if (!this.available || !this.view) return;
    const view = this.view;
    const refresh = () => {
      if (this.temporary()) return;
      try {
        const values: Partial<Record<DuoWorkspace, ClosedMode>> = {};
        for (const { key } of DUO_WORKSPACES) {
          const value = view.localStorage.getItem(PREFIX + key);
          if (value === 'iphone' || value === 'hybrid') values[key] = value;
        }
        this.choices.set(values);
      } catch { this.temporary.set(true); }
    };
    refresh();
    inject(Router).events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationEnd) this.current.set(appForAddress(event.urlAfterRedirects));
    });
    const stop = new AbortController();
    view.addEventListener('storage', e => {
      if (!e.key || e.key.startsWith(PREFIX)) refresh();
    }, { signal: stop.signal });
    view.addEventListener('pageshow', refresh, { signal: stop.signal });
    inject(DestroyRef).onDestroy(() => stop.abort());
  }

  mode(key: DuoWorkspace): ClosedMode { return this.choices()[key] ?? 'duo'; }

  set(key: DuoWorkspace, value: string): void {
    if (value !== 'duo' && value !== 'iphone' && value !== 'hybrid') return;
    if (!this.available || this.mode(key) === value) return;
    this.choices.update(previous => ({ ...previous, [key]: value }));
    try { this.view?.localStorage.setItem(PREFIX + key, value); }
    catch { this.temporary.set(true); }
  }
}
