import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterOutlet, type Params } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { ChatApi } from '../../core/api/chat-api';
import type { InboxMailbox } from '../../core/api/inbox-api';
import { Auth } from '../../core/api/auth';
import { AppInstall } from '../../core/platform/app-install';
import { useAppManifest } from '../../core/platform/app-manifest';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { HostBridge } from '../../core/platform/host-bridge';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { ChatDrafts } from './chat-composer';
import { ChatPicker, type PickedChat } from './chat-picker';
import { mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailPush, type MailPushNews } from './mail-push';
import { MailStore, SHOWS, kindOf, showOf, type ChatStart } from './mail-store';

/**
 * The mail app (/mail): an app of its own beside the ERP, not a screen inside it (Emre, 2026-12-07: "een aparte
 * email app, buiten de app", and an iOS app of it later). The ERP's sidebar and tab bar are not drawn here (app.ts
 * treats /mail as a bare route); this shell brings its own.
 *
 * Desk: a side bar with "Nieuw bericht", the chats and their three narrower views (Ongelezen, Te beantwoorden,
 * Afgehandeld), Meldingen, then Relaties, Opvolgen and Offertes, the mailboxes when there are several, and the way
 * to the ERP; beside it whatever the route shows. Under 1100 px the side bar is a rail of glyphs. Phone: no side
 * bar; the screens bring the iOS bar and tab bar of the kit, so a native shell can draw them itself (host mode).
 * What the list shows is all in the address (?toon= ?soort= ?box=, the open chat in ?chat=), so the side bar is
 * plain links and a reload or a shared link lands on the same list. While the app is open the manifest, the
 * home-screen name and the icons are the mail app's own: "Zet op beginscherm" from here makes an icon that starts
 * at /mail.
 * "Nieuw bericht" lives here, above every screen: the people picker (chat-picker.ts), a chunk of its own.
 * While some chat holds unsent text the host carries data-unsaved: the app takes a newer build by itself (app.ts),
 * and core/platform/reload-guard.ts reads that mark, so the reload never comes under a half-written answer.
 * Round 8: the shell holds MailLayout (the open iPhone Duo's split and its <html data-mail-split> mark) while it lives,
 * and inside Enrosed (the native app 'erp') it gives every mail page the mail workspace's four tabs, so a page that
 * publishes none of its own (a mirrored one, the bare page of the 300 ms fallback) never blinks the ERP's tab bar away
 * (P10). Enrosed Mail draws its tabs natively: nothing is contributed there.
 * Rules in mail-app.scss, all under app-mail-app.
 */
@Component({
  selector: 'app-mail-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[attr.data-unsaved]': "drafts.dirty() ? '' : null" },
  imports: [RouterOutlet, RouterLink, Icon, ChatPicker],
  template: `
    @let desk = desktop.active();
    @let info = store.summary();
    <div class="mail" [class.mail--desk]="desk">
      @if (desk) {
        <aside class="mail-side" aria-label="Mail">
          <a class="mail-side__brand" routerLink="/mail" aria-label="CRM, naar de chats">
            <span class="mail-side__logo"><app-icon name="mail" [size]="19" /></span>
            <span class="mail-side__name"><b>CRM</b><small>Enrosed</small></span>
          </a>
          <button class="mail-side__new" type="button" title="Nieuw bericht" aria-haspopup="dialog" [disabled]="!hasMailbox()" (click)="store.compose()">
            <app-icon name="pencil" [size]="16" /><span>Nieuw bericht</span></button>
          <nav class="mail-side__nav" aria-label="Chats en onderdelen">
            @for (item of views(); track item.id) {
              <a class="mail-side__item" routerLink="/mail" [queryParams]="item.query" [title]="item.label"
                 [class.active]="item.active" [attr.aria-current]="item.active ? 'page' : null">
                <app-icon [name]="item.icon" [size]="18" /><span class="mail-side__text">{{ item.label }}</span>
                @if (item.count) { <span class="mail-side__count" [class.mail-side__count--hot]="item.id === 'UNREAD'">{{ item.count }}</span> }
              </a>
            }
            <!-- Meldingen is a place of its own beside the chats: automatic senders, newsletters and our own system mail. -->
            <a class="mail-side__item" routerLink="/mail" [queryParams]="noticesQuery()" title="Meldingen"
               [class.active]="onInbox() && automatic()" [attr.aria-current]="onInbox() && automatic() ? 'page' : null">
              <app-icon name="bell" [size]="18" /><span class="mail-side__text">Meldingen</span>
            </a>
            <!-- The CRM beside the mail: who we deal with, what is still to do, and the quotes on their way. -->
            <span class="mail-side__rule" aria-hidden="true"></span>
            <a class="mail-side__item" routerLink="/mail/relaties" title="Relaties" [class.active]="section() === 'relations'" [attr.aria-current]="section() === 'relations' ? 'page' : null">
              <app-icon name="customers" [size]="18" /><span class="mail-side__text">Relaties</span>
            </a>
            <a class="mail-side__item" routerLink="/mail/opvolgen" title="Opvolgen" [class.active]="section() === 'tasks'" [attr.aria-current]="section() === 'tasks' ? 'page' : null">
              <app-icon name="check" [size]="18" /><span class="mail-side__text">Opvolgen</span>
              @if (store.tasksDue(); as due) { <span class="mail-side__count mail-side__count--hot">{{ due }}</span> }
            </a>
            <a class="mail-side__item" routerLink="/mail/offertes" title="Offertes" [class.active]="section() === 'pipeline'" [attr.aria-current]="section() === 'pipeline' ? 'page' : null">
              <app-icon name="sales" [size]="18" /><span class="mail-side__text">Offertes</span>
            </a>
            @if (boxes().length > 1) {
              <span class="mail-side__label">Mailboxen</span>
              @for (item of boxes(); track item.box.id) {
                <a class="mail-side__item mail-side__item--box" routerLink="/mail" [queryParams]="item.query"
                   [title]="item.box.email" [class.active]="item.active" [attr.aria-pressed]="item.active">
                  <span class="mail-side__dot" [class.is-warn]="item.box.status !== 'CONNECTED'" aria-hidden="true"></span><span class="mail-side__text">{{ item.box.email }}</span>
                </a>
              }
            }
          </nav>
          <footer class="mail-side__foot">
            <a class="mail-side__item" routerLink="/mail/instellingen" title="Instellingen" [class.active]="onSettings()" [attr.aria-current]="onSettings() ? 'page' : null">
              <app-icon name="settings" [size]="18" /><span class="mail-side__text">Instellingen</span>
              @if (info && info.needsReconnect > 0) { <span class="mail-side__dot is-warn" aria-label="Een mailbox moet opnieuw gekoppeld worden"></span> }
            </a>
            <a class="mail-side__item mail-side__item--back" routerLink="/dashboard" title="Naar de ERP">
              <app-icon name="chevron-left" [size]="18" /><span class="mail-side__text">ERP</span><span class="mail-side__user">{{ auth.username() }}</span>
            </a>
          </footer>
        </aside>
      }
      <main class="mail-main"><router-outlet /></main>
    </div>

    <!-- "Nieuw bericht": to whom, above every screen; the chat itself is where the mail is written. The picker's code
         comes in with the first press ("on immediate" is a trigger the ERP shell already carries; "on idle" would
         add its scheduler to the initial bundle, which has no room to give). -->
    @if (store.picking(); as start) {
      @defer (on immediate) {
        <app-chat-picker (picked)="picked($event, start)" (closed)="store.picking.set(null)" />
      }
    }
  `,
  styleUrl: './mail-app.scss',
})
export class MailApp {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  /** What is being written in the chats, kept per chat while the app is open (chat-composer.ts). */
  readonly drafts = inject(ChatDrafts);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);
  private readonly chats = inject(ChatApi);
  private readonly push = inject(MailPush);
  private readonly install = inject(AppInstall);
  private readonly document = inject(DOCUMENT);
  private readonly bridge = inject(HostBridge);
  /** Held for the app's lifetime: its effect keeps <html data-mail-split> with the Duo's pose. */
  private readonly layout = inject(MailLayout);

  private readonly url = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  private readonly params = computed(() => this.router.parseUrl(this.url()).queryParamMap);
  /** Where in the app the address stands: the chats, the relations, Opvolgen, Offertes or the settings. */
  readonly section = computed<'inbox' | 'relations' | 'tasks' | 'pipeline' | 'settings'>(() => {
    const path = this.url().split(/[?#]/)[0];
    return path.startsWith('/mail/instellingen') ? 'settings' : path.startsWith('/mail/relaties') ? 'relations' : path.startsWith('/mail/opvolgen') ? 'tasks'
      : path.startsWith('/mail/offertes') ? 'pipeline' : 'inbox';
  });
  readonly onSettings = computed(() => this.section() === 'settings');
  readonly onInbox = computed(() => this.section() === 'inbox');
  /** The list's own words of the address; on another screen the same names mean other things (Relaties has a ?soort= too). */
  private readonly listParams = computed(() => (this.onInbox() ? this.params() : null));
  readonly automatic = computed(() => kindOf(this.listParams()?.get('soort')) === 'NOTIFICATIONS');
  /**
   * The chats' places in the side bar (Met ster is a filter of the list itself), each with its count and where it
   * leads: that view, with the kind, the mailbox and the open chat as they stand in the list. None is lit on
   * Meldingen or on another screen.
   */
  readonly views = computed(() => {
    const here = this.listParams();
    const info = this.store.summary();
    const showing = this.onInbox() && !this.automatic() ? showOf(here?.get('toon')) : null;
    const kind = this.automatic() ? null : here?.get('soort') ?? null;
    return SHOWS.filter((show) => show.id !== 'STARRED').map((show) => ({
      id: show.id, label: show.label, icon: show.icon, active: showing === show.id,
      count: show.id === 'UNREAD' ? info?.unreadChats ?? 0 : show.id === 'TO_ANSWER' ? info?.toAnswer ?? 0 : 0,
      query: { toon: show.param, soort: kind, box: here?.get('box') ?? null, chat: here?.get('chat') ?? null } as Params,
    }));
  });
  /** Meldingen: the other half of the mail, whole; the mailbox and the open chat stay. */
  readonly noticesQuery = computed<Params>(() => {
    const here = this.listParams();
    return { soort: 'meldingen', box: here?.get('box') ?? null, chat: here?.get('chat') ?? null };
  });
  /** The mailboxes as filters of the list: one narrows it to its own mail, a second press lets go of it. */
  readonly boxes = computed(() => {
    const here = this.listParams();
    const open = Number(here?.get('box'));
    return (this.store.mailboxes() ?? []).map((box: InboxMailbox) => ({
      box, active: open === box.id,
      query: { toon: here?.get('toon') ?? null, soort: here?.get('soort') ?? null, chat: here?.get('chat') ?? null, box: open === box.id ? null : box.id } as Params,
    }));
  });
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);

  constructor() {
    /* Before the manifest is swapped: the browser's offer to install then belongs to this app. */
    this.install.listen();
    void this.push.init();
    /* News the service worker passed on while the app was in view: the lists read again at once, and a toast says
       what came in, unless it is mail in the chat being read. */
    effect(() => {
      const news = this.push.news();
      if (!news) return;
      untracked(() => {
        this.push.news.set(null);
        void this.store.poll();
        void this.announce(news);
      });
    });
    const stop = this.store.watch();
    /* Inside Enrosed every mail page stands in the mail workspace, with its four tabs and their numbers, from the very
       first descriptor on, whatever page is open or still on its way (P10). */
    const contributes = this.bridge.present && this.bridge.app === 'erp';
    if (contributes) {
      effect(() => {
        const section = this.section();
        const tabs = mailWorkspace(this.bridge, this.store.summary(), section === 'settings' ? 'inbox' : section).workspaceTabs;
        this.bridge.contribute('mail', { tabBar: 'mail', workspaceTabs: tabs });
      });
    }
    /* While the app is open the page is the mail app's: its manifest and home-screen name ("Zet op beginscherm" makes an
       icon that starts at /mail), its touch icon, and its own icon on the browser tab. All of it goes back on leaving. */
    const swaps: [Element | null, string, string][] = [
      [this.document.querySelector('meta[name="apple-mobile-web-app-title"]'), 'content', 'CRM'],
      [this.document.querySelector('link[rel="apple-touch-icon"]'), 'href', 'icons/mail-touch-180.png'],
      [this.document.querySelector('link[rel="icon"]'), 'href', 'icons/mail-192.png'],
    ];
    const before = swaps.map(([element, attribute]) => element?.getAttribute(attribute) ?? null);
    useAppManifest(this.document, 'mail');
    for (const [element, attribute, value] of swaps) element?.setAttribute(attribute, value);
    inject(DestroyRef).onDestroy(() => {
      stop();
      if (contributes) this.bridge.contribute('mail', null);
      /* Leaving the app closes "Nieuw bericht": the store outlives the shell and would open it again on return. */
      this.store.picking.set(null);
      useAppManifest(this.document, 'staff');
      swaps.forEach(([element, attribute], index) => { if (element && before[index] !== null) element.setAttribute(attribute, before[index] as string); });
    });
  }

  /** Someone was chosen in "Nieuw bericht": their chat opens with the cursor in its writing bar (to the address that was typed, when there is one). */
  picked(person: PickedChat, start: ChatStart): void {
    this.store.write(person.key, { ...start, name: person.name, to: person.to ?? start.to });
  }

  /**
   * A toast for what came in while the app was in view. A banner names a conversation (/mail/<id>): when a chat is
   * being read the server says which chat that is, so mail in the open chat stays quiet and "Openen" goes straight
   * to the mail.
   */
  private async announce(news: MailPushNews): Promise<void> {
    let open = news.url ? (): void => void this.router.navigateByUrl(news.url) : null;
    const conversation = news.kind === 'mail' ? /^\/mail\/(\d+)$/.exec(news.url.split(/[?#]/)[0]) : null;
    if (conversation && this.listParams()?.get('chat')) {
      try {
        const found = await this.chats.ofThread(Number(conversation[1]));
        if (found.key === this.listParams()?.get('chat')) return;
        open = (): void => this.store.openChat(found.key, found.messageId);
      } catch { /* the toast still says what came in; "Openen" finds the chat by its conversation */ }
    }
    this.ui.toast(news.body ? `${news.title} — ${news.body}` : news.title, 'ok', open ? { label: 'Openen', run: open } : undefined);
  }
}
