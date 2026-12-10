import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { Signal } from '@angular/core';
import { Auth } from '../../core/api/auth';

/** localStorage, one entry per signed-in user: only what that person chose on this device. */
const STORE_PREFIX = 'enrosed.mail.prefs.v1.';

interface StoredPrefs {
  enterSends?: boolean;
  wallpaper?: 'pattern' | 'plain';
}

/**
 * The mail app's own choices, per signed-in user on this device (round 9, web-architecture 8.6):
 * - `enterSends` (decision 8; off by default since the release check, M4, as on production before round 9): with a
 *   pointer, off is Enter a new line and Cmd/Ctrl+Enter sends; on (Instellingen › "Enter verstuurt") Enter sends and
 *   Shift+Enter is a new line. Cmd/Ctrl+Enter sends either way.
 * - `wallpaper` (decision 19): the chat's ground with the rose-leaf pattern, or plain (the shell's class mail--plain).
 * Read when the user signs in. Only a choice made in Instellingen is stored (setEnterSends, setWallpaper, merged into
 * what is there): a default is never written, so a choice saved before keeps its value and whoever never chose follows
 * the default. Lazy: only mail files import it.
 */
@Injectable({ providedIn: 'root' })
export class MailPrefs {
  private readonly auth = inject(Auth);
  private readonly enterSendsOn = signal(false);
  private readonly wallpaperKind = signal<'pattern' | 'plain'>('pattern');
  readonly enterSends: Signal<boolean> = this.enterSendsOn.asReadonly();
  readonly wallpaper: Signal<'pattern' | 'plain'> = this.wallpaperKind.asReadonly();
  private owner: string | null = null;

  constructor() {
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.read(user));
    });
  }

  /** Instellingen's "Enter verstuurt". */
  setEnterSends(on: boolean): void {
    this.enterSendsOn.set(on);
    this.keep({ enterSends: on });
  }

  /** Instellingen's "Achtergrond". */
  setWallpaper(kind: 'pattern' | 'plain'): void {
    this.wallpaperKind.set(kind);
    this.keep({ wallpaper: kind });
  }

  private read(user: string | null): void {
    this.owner = user;
    const stored = this.stored();
    this.enterSendsOn.set(stored.enterSends === true);
    this.wallpaperKind.set(stored.wallpaper === 'plain' ? 'plain' : 'pattern');
  }

  /** What this user chose here (unreadable or blocked storage: nothing). */
  private stored(): StoredPrefs {
    try {
      const text = this.owner ? localStorage.getItem(STORE_PREFIX + this.owner) : null;
      const value: unknown = text ? JSON.parse(text) : null;
      return value && typeof value === 'object' ? (value as StoredPrefs) : {};
    } catch {
      return {};
    }
  }

  private keep(choice: StoredPrefs): void {
    if (!this.owner) return;
    try {
      localStorage.setItem(STORE_PREFIX + this.owner, JSON.stringify({ ...this.stored(), ...choice }));
    } catch { /* storage full or blocked: the choice holds for this session */ }
  }
}
