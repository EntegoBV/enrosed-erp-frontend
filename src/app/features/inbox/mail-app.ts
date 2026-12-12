import { Theme } from '../../core/platform/theme';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, effect, inject, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { ChatApi } from '../../core/api/chat-api';
import { AppInstall } from '../../core/platform/app-install';
import { useAppManifest } from '../../core/platform/app-manifest';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { HostBridge } from '../../core/platform/host-bridge';
import { Ui } from '../../shared/ui';
import { ChatPicker, type PickedChat } from './chat-picker';
import { ChatDrafts } from './data/chat-drafts';
import { mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailPrefs } from './mail-prefs';
import { MailPush, type MailPushNews } from './mail-push';
import { MailStore, type ChatStart, type MailPlace } from './mail-store';
import { MailIconSprite } from './ui/mail-icon';
import { MailNav } from './ui/mail-nav';
import { MailOverlays } from './ui/mail-overlay';
import { MailUndoBar } from './ui/mail-undo';
import { MailViewport } from './ui/mail-viewport';

/** What the browser and the home-screen app paint behind the status bar: white over a list or a card, the chat's ground over a chat. */
const THEME_LIST = '#ffffff';
const THEME_CHAT = '#f6f4f6';
/** Instellingen: its glass head over the tinted page (--em-glass-solid). */
const THEME_PAGE = '#f9f7f8';

/**
 * Enrosed Mail (/mail): an app of its own beside the ERP (Emre, 2026-12-07: "een aparte email app, buiten de app"),
 * redesigned in round 9 to feel like WhatsApp Web on a desk and WhatsApp on a phone and on the iPhone Duo
 * (design/web-architecture.md, design/reference/). The ERP's sidebar and tab bar are not drawn here (app.ts treats /mail
 * as a bare route); this shell brings its own.
 *
 * The shell is one fixed box that follows the visual viewport (MailViewport: --mf-vvt, --mf-vvh, is-kb), so the
 * document never scrolls and every pane scrolls on its own. On it MailLayout's state is written as attributes the CSS
 * keys on (data-layout, data-panes, data-input, data-front, data-tabs, data-hosted; .mail--desk, .mail--plain), and
 * data-unsaved while a reload would lose something (ChatDrafts.unsaved: the reload for a newer build waits for it,
 * core/platform/reload-guard.ts). Inside it:
 * - app-mail-nav: the places as a rail (desk, laptop, the open Duo held sideways, compact) or a floating tab bar (the
 *   stack, the open Duo upright); gone inside the native host;
 * - main.mail-main: the routed place, which renders one app-mail-frame (list, main, drawer);
 * - app-mail-undo: the one undo bar; app-mail-overlays: the one layer for menus and sheets (last child);
 * - "Nieuw bericht": the people picker (chat-picker.ts), a chunk of its own.
 * While the app is open the manifest, the home-screen name ("Enrosed Mail") and the icons are the mail app's own, and the
 * theme colour follows what is in front. Inside Enrosed (the ERP's iOS app) it gives every mail page the mail
 * workspace's four tabs (P10), so even the 300 ms bare fallback keeps the mail tab bar.
 * Rules in ui/styles/ (tokens, frame, kit, overlay), all under app-mail-app.
 */
@Component({
  selector: 'app-mail-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: {
    '[attr.data-layout]': 'layout.state()',
    '[attr.data-panes]': 'layout.panes()',
    '[attr.data-input]': "layout.pointer() ? 'pointer' : 'touch'",
    '[attr.data-front]': 'layout.front()',
    '[attr.data-tabs]': 'layout.tabs()',
    '[attr.data-hosted]': "layout.hosted ? '' : null",
    '[attr.data-nav]': 'layout.nav()',
    '[class.mail--desk]': 'desktop.active()',
    '[class.mail--plain]': "prefs.wallpaper() === 'plain'",
    '[attr.data-unsaved]': "drafts.unsaved() ? '' : null",
    '[attr.data-status]': 'status()',
  },
  imports: [RouterOutlet, ChatPicker, MailIconSprite, MailNav, MailOverlays, MailUndoBar],
  template: `
    <app-mail-icon-sprite />
    <app-mail-nav [active]="place()" />
    <main class="mail-main"><router-outlet /></main>
    <app-mail-undo />
    <!-- "Nieuw bericht": to whom, above every screen; the chat itself is where the mail is written. The picker's code
         comes in with the first press ("on immediate" is a trigger the ERP shell already carries; "on idle" would add its
         scheduler to the initial bundle, which has no room to give). -->
    @if (store.picking(); as start) {
      @defer (on immediate) {
        <app-chat-picker [heading]="start.forward ? 'Doorsturen' : 'Nieuw bericht'" (picked)="picked($event, start)" (closed)="store.picking.set(null)" />
      }
    }
    <app-mail-overlays />
  `,
  styleUrls: ['./ui/styles/mail-tokens.scss', './ui/styles/mail-frame.scss', './ui/styles/mail-kit.scss', './ui/styles/mail-overlay.scss'],
})
export class MailApp {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly layout = inject(MailLayout);
  readonly prefs = inject(MailPrefs);
  /** What is being written in the chats, kept per chat on the device (data/chat-drafts.ts). */
  readonly drafts = inject(ChatDrafts);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);
  private readonly chats = inject(ChatApi);
  private readonly push = inject(MailPush);
  private readonly install = inject(AppInstall);
  private readonly document = inject(DOCUMENT);
  private readonly bridge = inject(HostBridge);
  private readonly viewport = inject(MailViewport);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly url = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  /** Where in the app the address stands: the chats, the relations, Opvolgen, Offertes or the settings. */
  readonly section = computed<'inbox' | 'relations' | 'tasks' | 'pipeline' | 'settings'>(() => {
    const path = this.url().split(/[?#]/)[0];
    return path.startsWith('/mail/instellingen') ? 'settings' : path.startsWith('/mail/relaties') ? 'relations' : path.startsWith('/mail/opvolgen') ? 'tasks'
      : path.startsWith('/mail/offertes') ? 'pipeline' : 'inbox';
  });
  /**
   * What stands behind the status bar and in an overscroll (web-architecture 3.2): the chat's ground with the chat itself
   * in front on one pane, Instellingen's tinted page under its glass head, else white (a list, a card). The theme colour,
   * the body and the Duo's status paint follow it (mail-tokens.scss).
   */
  readonly status = computed<'ground' | 'page' | 'white'>(() => {
    if (this.section() === 'settings') return 'page';
    return this.section() === 'inbox' && this.layout.panes() === 1 && this.layout.front() === 'main' ? 'ground' : 'white';
  });
  /** The navigation's lit place (Meldingen is part of Chats). */
  readonly place = computed<MailPlace['id']>(() => this.section());
  /** The list's own words of the address; on another screen the same names mean other things (Relaties has a ?soort= too). */
  private readonly listParams = computed(() => (this.section() === 'inbox' ? this.router.parseUrl(this.url()).queryParamMap : null));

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
    /* The box follows the visual viewport (the keyboard, a turn, a fold): one code path for all of them. */
    let unfollow: (() => void) | null = null;
    afterNextRender(() => { unfollow = this.viewport.start(this.host); });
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
       icon that starts at /mail), its touch icon, its own icon on the browser tab, and the colour behind the status bar
       (white over a list, the chat's ground over a chat on one pane). All of it goes back on leaving. */
    const appearance = inject(Theme);
    const theme = this.document.querySelector('meta[name="theme-color"]');
    const swaps: [Element | null, string, string][] = [
      [this.document.querySelector('meta[name="apple-mobile-web-app-title"]'), 'content', 'Enrosed Mail'],
      [this.document.querySelector('link[rel="apple-touch-icon"]'), 'href', 'icons/mail-touch-180.png'],
      [this.document.querySelector('link[rel="icon"]'), 'href', 'icons/mail-192.png'],
      [theme, 'content', THEME_LIST],
    ];
    const before = swaps.map(([element, attribute]) => element?.getAttribute(attribute) ?? null);
    useAppManifest(this.document, 'mail');
    for (const [element, attribute, value] of swaps) element?.setAttribute(attribute, value);
    effect(() => {
      /* The chat's ground only with the chat itself in front: the relation card in front is white (3.2). */
      const status = this.status();
      theme?.setAttribute('content', appearance.dark()
        ? (status === 'ground' ? '#161218' : status === 'page' ? '#312932' : '#241f26')
        : (status === 'ground' ? THEME_CHAT : status === 'page' ? THEME_PAGE : THEME_LIST));
    });
    inject(DestroyRef).onDestroy(() => {
      stop();
      unfollow?.();
      if (contributes) this.bridge.contribute('mail', null);
      /* Leaving the app closes "Nieuw bericht": the store outlives the shell and would open it again on return. */
      this.store.picking.set(null);
      this.drafts.flush();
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
