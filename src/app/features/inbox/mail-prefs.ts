import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { Auth } from '../../core/api/auth';

/** localStorage, one entry per signed-in user. */
const STORE_PREFIX = 'enrosed.mail.prefs.v1.';

interface StoredPrefs {
  enterSends?: boolean;
  wallpaper?: 'pattern' | 'plain';
}

/**
 * The mail app's own choices, per signed-in user on this device (round 9, web-architecture 8.6):
 * - `enterSends` (decision 8): with a pointer Enter sends and Shift+Enter is a new line; off gives back Cmd/Ctrl+Enter.
 * - `wallpaper` (decision 19): the chat's ground with the rose-leaf pattern, or plain (the shell's class mail--plain).
 * Read when the user signs in, written at every change. Lazy: only mail files import it.
 */
@Injectable({ providedIn: 'root' })
export class MailPrefs {
  private readonly auth = inject(Auth);
  readonly enterSends: WritableSignal<boolean> = signal(true);
  readonly wallpaper: WritableSignal<'pattern' | 'plain'> = signal<'pattern' | 'plain'>('pattern');
  private owner: string | null = null;
  private reading = false;

  constructor() {
    effect(() => {
      const user = this.auth.user()?.username ?? null;
      untracked(() => this.read(user));
    });
    effect(() => {
      const prefs: StoredPrefs = { enterSends: this.enterSends(), wallpaper: this.wallpaper() };
      untracked(() => this.write(prefs));
    });
  }

  private read(user: string | null): void {
    this.owner = user;
    let stored: StoredPrefs = {};
    try {
      const text = user ? localStorage.getItem(STORE_PREFIX + user) : null;
      if (text) stored = JSON.parse(text) as StoredPrefs;
    } catch { /* unreadable or blocked storage: the defaults */ }
    this.reading = true;
    this.enterSends.set(stored.enterSends !== false);
    this.wallpaper.set(stored.wallpaper === 'plain' ? 'plain' : 'pattern');
    this.reading = false;
  }

  private write(prefs: StoredPrefs): void {
    if (this.reading || !this.owner) return;
    try {
      localStorage.setItem(STORE_PREFIX + this.owner, JSON.stringify(prefs));
    } catch { /* storage full or blocked: the choice holds for this session */ }
  }
}
