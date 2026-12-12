import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

const STORAGE_KEY = 'enrosed.theme';
const APPEARANCE_KEY = 'enrosed.appearance';
export type Appearance = 'system' | 'light' | 'dark';
export interface ThemeOption { key: string; label: string; swatch: string; }
export const THEMES: readonly ThemeOption[] = [
  { key: 'bordeaux', label: 'Donker bordeaux', swatch: '#600d2e' },
  { key: 'indigo', label: 'Indigo', swatch: '#484fce' },
  { key: 'blue', label: 'Blauw', swatch: '#1266bb' },
  { key: 'green', label: 'Groen', swatch: '#107155' },
  { key: 'plum', label: 'Paars', swatch: '#7d3fba' },
  { key: 'rose', label: 'Rozerood', swatch: '#bc235a' },
  { key: 'brown', label: 'Bruin', swatch: '#5d4037' },
  { key: 'terracotta', label: 'Terracotta', swatch: '#ad4532' },
];

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T;
    if (allowed.includes(value)) return value;
  } catch { /* Preferences still work in memory. */ }
  return fallback;
}

@Injectable({ providedIn: 'root' })
export class Theme {
  readonly modes = [
    { key: 'system', label: 'Automatisch' }, { key: 'light', label: 'Licht' }, { key: 'dark', label: 'Donker' },
  ] as const;
  readonly current = signal(stored(STORAGE_KEY, THEMES.map(t => t.key), 'bordeaux'));
  readonly appearance = signal<Appearance>(stored(APPEARANCE_KEY, this.modes.map(t => t.key), 'system'));
  private readonly media = matchMedia('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media.matches);
  readonly dark = computed(() => this.appearance() === 'system' ? this.systemDark() : this.appearance() === 'dark');

  constructor() {
    const update = () => this.systemDark.set(this.media.matches);
    this.media.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => this.media.removeEventListener('change', update));
    effect(() => {
      const root = document.documentElement;
      for (const t of THEMES) root.classList.toggle('theme-' + t.key, t.key === this.current());
      root.dataset['appearance'] = this.dark() ? 'dark' : 'light';
      for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
        tag.content = this.dark() ? '#161218' : '#f6f4f6';
      }
    });
  }

  set(key: string): void {
    if (!THEMES.some(t => t.key === key)) return;
    this.current.set(key);
    try { localStorage.setItem(STORAGE_KEY, key); } catch { /* session only */ }
  }
  setAppearance(mode: Appearance): void {
    this.appearance.set(mode);
    try { localStorage.setItem(APPEARANCE_KEY, mode); } catch { /* session only */ }
  }
}
