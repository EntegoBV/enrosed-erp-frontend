import { Injectable, signal } from '@angular/core';

/** Chrome's "this page can be installed" event (not in lib.dom): kept so a button of our own can ask. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallPlatform = 'ios' | 'android' | 'desktop';

/**
 * Putting the app on the Home Screen ("als aparte web app toevoegen op android en ios", Emre 2026-12-07).
 *
 * Android and a desk Chrome or Edge can be asked from a button: the browser fires `beforeinstallprompt` once the
 * page's manifest qualifies, and again when the manifest changes (the mail app swaps in its own), so the kept event
 * always belongs to the app that is open. iOS has no such question: there the person adds it by hand from Safari's
 * Deel menu, and the screen that uses this service says how. `installed` is true inside the installed app
 * (display-mode standalone, or iOS's navigator.standalone).
 */
@Injectable({ providedIn: 'root' })
export class AppInstall {
  readonly installed = signal(false);
  /** The browser offered to install: a button of ours can ask now. */
  readonly canAsk = signal(false);
  readonly platform = signal<InstallPlatform>('desktop');

  private offer: InstallPromptEvent | null = null;
  private listening = false;

  /** Starts listening (once); call it before the manifest is swapped, so the event for that manifest is caught. */
  listen(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    const agent = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
    this.platform.set(ios ? 'ios' : /Android/.test(agent) ? 'android' : 'desktop');
    const standalone = window.matchMedia('(display-mode: standalone)');
    const read = (): void => this.installed.set(standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    read();
    standalone.addEventListener('change', read);
    window.addEventListener('beforeinstallprompt', (event) => {
      /* Our own button asks; the browser's own small bar stays away. */
      event.preventDefault();
      this.offer = event as InstallPromptEvent;
      this.canAsk.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.offer = null;
      this.canAsk.set(false);
      this.installed.set(true);
    });
  }

  /** Shows the browser's install question; true when the person said yes. */
  async ask(): Promise<boolean> {
    const offer = this.offer;
    if (!offer) return false;
    this.offer = null;
    this.canAsk.set(false);
    try {
      await offer.prompt();
      return (await offer.userChoice).outcome === 'accepted';
    } catch {
      return false;
    }
  }
}
