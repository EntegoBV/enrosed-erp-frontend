import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { api } from '../../core/api/api.config';
import { CrmApi } from '../../core/api/crm-api';
import { currentPushSubscription } from '../../core/platform/push-subscription';

const PREFS_KEY = 'enrosed.mail.push';

/** What this phone wants to hear from the mail app. */
export interface MailPushPrefs {
  /** all: every conversation; known: customers, suppliers and prospects only; off: no mail. */
  mail: 'all' | 'known' | 'off';
  /** Follow-up tasks whose hour has come, and tasks a colleague gives. */
  tasks: boolean;
  /** The weekday morning overview: what waits today. */
  digest: boolean;
}

/** What the service worker tells the open app: news that came in (shown by the app itself), or a banner that was tapped. */
export interface MailPushNews {
  kind: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

/**
 * The mail app's notifications on this phone, through a service worker of its own (/mail-sw.js, scope /mail): a
 * registration beside the ERP's gives the mail app its own subscription, so the server can send it the mail app's
 * news only. Android subscribes from the browser; iOS only inside the app on the Home Screen ("Zet op beginscherm"
 * first), which is why `supported` is false in iOS Safari. The choices (which mail, tasks) are remembered on the
 * phone and sent along with the subscription.
 */
@Injectable({ providedIn: 'root' })
export class MailPush {
  private readonly http = inject(HttpClient);
  private readonly crm = inject(CrmApi);
  private readonly router = inject(Router);

  readonly supported = signal(false);
  /** Inside the native iOS host there is no Push API: the Home Screen app keeps the notifications. */
  readonly hosted = signal(false);
  readonly enabled = signal(false);
  /** The browser's own answer: 'denied' can only be undone in the phone's settings. */
  readonly permission = signal<NotificationPermission>('default');
  readonly busy = signal(false);
  readonly prefs = signal<MailPushPrefs>(restore());
  /** The newest news the worker passed on while the app was in view; the shell shows it. */
  readonly news = signal<MailPushNews | null>(null);

  private registration: ServiceWorkerRegistration | null = null;
  private started: Promise<void> | null = null;

  /** Registers the worker and reads where this phone stands; safe to call again. */
  init(): Promise<void> {
    this.started ??= this.start();
    return this.started;
  }

  private async start(): Promise<void> {
    if (document.documentElement.dataset['host']) { this.hosted.set(true); return; }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    this.supported.set(true);
    this.permission.set(Notification.permission);
    try {
      this.registration = await navigator.serviceWorker.register('/mail-sw.js', { scope: '/mail' });
      const subscription = await currentPushSubscription(this.registration);
      this.enabled.set(subscription !== null && Notification.permission === 'granted');
      /* The server may have dropped this phone (a refused delivery, a copied database): say again that it listens. */
      if (subscription && this.enabled()) void this.save(subscription).catch(() => undefined);
      navigator.serviceWorker.addEventListener('message', (event) => {
        const data = event.data;
        if (data?.source !== 'enrosed-mail-push') return;
        if (data.kind === 'open' && typeof data.url === 'string') { void this.router.navigateByUrl(data.url); return; }
        this.news.set({ kind: data.kind, title: data.title ?? '', body: data.body ?? '', url: data.url ?? '/mail', tag: data.tag ?? '' });
      });
    } catch {
      /* A browser that refuses the worker simply has no notifications. */
      this.supported.set(false);
    }
  }

  /** Asks the phone's permission and subscribes; the text of a refusal when it did not work, else null. */
  async enable(): Promise<string | null> {
    await this.init();
    if (!this.registration) return 'Dit toestel ondersteunt geen meldingen.';
    this.busy.set(true);
    try {
      const permission = await Notification.requestPermission();
      this.permission.set(permission);
      if (permission !== 'granted') return 'Meldingen zijn geweigerd. Zet ze aan bij de instellingen van dit toestel.';
      const { publicKey } = await firstValueFrom(this.http.get<{ publicKey: string }>(api('/api/push/public-key')));
      const subscription = await currentPushSubscription(this.registration)
        ?? await this.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey).buffer as ArrayBuffer });
      await this.save(subscription);
      this.enabled.set(true);
      return null;
    } catch (failure) {
      return failure instanceof Error && failure.message ? failure.message : 'Meldingen aanzetten is niet gelukt.';
    } finally {
      this.busy.set(false);
    }
  }

  async disable(): Promise<void> {
    this.busy.set(true);
    try {
      const subscription = await currentPushSubscription(this.registration);
      if (subscription) {
        await firstValueFrom(this.http.delete(api('/api/push/subscriptions'), { body: { endpoint: subscription.endpoint } }));
        await subscription.unsubscribe();
      }
      this.enabled.set(false);
    } finally {
      this.busy.set(false);
    }
  }

  /** Remembers what this phone wants to hear, and tells the server when it is subscribed. */
  async setPrefs(prefs: MailPushPrefs): Promise<void> {
    this.prefs.set(prefs);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode: this session only */ }
    const subscription = await currentPushSubscription(this.registration);
    if (subscription && this.enabled()) await this.save(subscription);
  }

  /** One banner on this phone, to see that it works. */
  async test(): Promise<void> {
    const subscription = await currentPushSubscription(this.registration);
    if (!subscription) throw new Error('Zet de meldingen op dit toestel eerst aan.');
    await this.crm.testPush(subscription.endpoint);
  }

  /** The number on the app's icon (iOS Home Screen app, an installed desk app); nothing where the platform has none. */
  badge(count: number): void {
    const nav = navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (count > 0) void nav.setAppBadge?.(count)?.catch(() => undefined);
      else void nav.clearAppBadge?.()?.catch(() => undefined);
    } catch { /* no badge here */ }
  }

  private async save(subscription: PushSubscription): Promise<void> {
    const json = subscription.toJSON();
    const prefs = this.prefs();
    const words = [prefs.mail === 'all' ? 'mail' : prefs.mail === 'known' ? 'known' : null, prefs.tasks ? 'tasks' : null, prefs.digest ? 'digest' : null].filter(Boolean).join(',');
    await firstValueFrom(this.http.post(api('/api/push/subscriptions'), {
      endpoint: subscription.endpoint, p256dh: json.keys?.['p256dh'], auth: json.keys?.['auth'], userAgent: navigator.userAgent.slice(0, 280),
      app: 'MAIL', prefs: words,
    }));
  }
}

function restore(): MailPushPrefs {
  try {
    const stored = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<MailPushPrefs> | null;
    if (stored) return { mail: stored.mail === 'known' || stored.mail === 'off' ? stored.mail : 'all', tasks: stored.tasks !== false, digest: stored.digest !== false };
  } catch { /* nothing remembered */ }
  return { mail: 'all', tasks: true, digest: true };
}

function bytes(base64Url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) out[index] = raw.charCodeAt(index);
  return out;
}
