import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import type { InboxMailbox, InboxThreadDetail } from '../../core/api/inbox-api';
import { Auth } from '../../core/api/auth';
import { AppInstall } from '../../core/platform/app-install';
import { useAppManifest } from '../../core/platform/app-manifest';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { Sheet, Ui } from '../../shared/ui';
import { InboxComposer } from './inbox-composer';
import { MailPush } from './mail-push';
import { FOLDERS, MailStore, folderOf, kindOf, type MailFolder } from './mail-store';

/**
 * The mail app (/mail): an app of its own beside the ERP, not a screen inside it (Emre, 2026-12-07: "een aparte
 * email app, buiten de app", and an iOS app of it later). The ERP's sidebar and tab bar are not drawn here (app.ts
 * treats /mail as a bare route); this shell brings its own.
 *
 * Desk: a side bar with "Nieuwe mail", the folders (Open, Wacht, Afgehandeld, Alles, Met ster), the kinds of
 * contact, the mailboxes and the way to the ERP; beside it whatever the route shows (the conversations, the
 * mailbox settings). Under 1100 px the side bar is a rail of glyphs. Phone: no side bar; the screens bring the
 * iOS bar and tab bar of the kit, so a native shell can later draw them itself (host mode).
 * A folder, a kind and a mailbox are all in the address (?map= ?soort= ?box=), so the side bar is plain links and a
 * reload or a shared link lands on the same list. While the app is open the manifest, the home-screen name and the
 * icons are the mail app's own: "Zet op beginscherm" from here makes an icon that starts at /mail.
 * The one "new mail" form lives here, above every screen. Rules in mail-app.scss, all under app-mail-app.
 */
@Component({
  selector: 'app-mail-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [RouterOutlet, RouterLink, Icon, Sheet, InboxComposer],
  template: `
    @let desk = desktop.active();
    @let info = store.summary();
    <div class="mail" [class.mail--desk]="desk">
      @if (desk) {
        <aside class="mail-side" aria-label="Mail">
          <a class="mail-side__brand" routerLink="/mail" aria-label="CRM, naar Open">
            <span class="mail-side__logo"><app-icon name="mail" [size]="19" /></span>
            <span class="mail-side__name"><b>CRM</b><small>Enrosed</small></span>
          </a>
          <button class="mail-side__new" type="button" title="Nieuwe mail" [disabled]="!hasMailbox()" (click)="store.compose()">
            <app-icon name="pencil" [size]="16" /><span>Nieuwe mail</span></button>
          <nav class="mail-side__nav" aria-label="Mappen en filters">
            @for (item of folders; track item.id) {
              <a class="mail-side__item" routerLink="/mail" [queryParams]="automatic() ? { map: item.param, soort: null } : { map: item.param }" queryParamsHandling="merge" [title]="item.label"
                 [class.active]="onInbox() && !automatic() && folder() === item.id" [attr.aria-current]="onInbox() && !automatic() && folder() === item.id ? 'page' : null">
                <app-icon [name]="item.icon" [size]="18" /><span class="mail-side__text">{{ item.label }}</span>
                @if (countOf(item.id); as n) { <span class="mail-side__count" [class.mail-side__count--hot]="item.id === 'OPEN'">{{ n }}</span> }
              </a>
            }
            <!-- Meldingen is a place of its own beside the folders: automatic mail arrives handled, so it is listed whole. -->
            <a class="mail-side__item" routerLink="/mail" [queryParams]="{ soort: 'meldingen' }" queryParamsHandling="merge" title="Meldingen"
               [class.active]="onInbox() && automatic()" [attr.aria-current]="onInbox() && automatic() ? 'page' : null">
              <app-icon name="bell" [size]="18" /><span class="mail-side__text">Meldingen</span>
            </a>
            <!-- The CRM beside the mail: who we deal with, and what is still to do. -->
            <span class="mail-side__label">Klanten</span>
            <a class="mail-side__item" routerLink="/mail/relaties" title="Relaties" [class.active]="section() === 'relations'" [attr.aria-current]="section() === 'relations' ? 'page' : null">
              <app-icon name="customers" [size]="18" /><span class="mail-side__text">Relaties</span>
            </a>
            <a class="mail-side__item" routerLink="/mail/opvolgen" title="Opvolgen" [class.active]="section() === 'tasks'" [attr.aria-current]="section() === 'tasks' ? 'page' : null">
              <app-icon name="check" [size]="18" /><span class="mail-side__text">Opvolgen</span>
              @if (store.tasksDue(); as due) { <span class="mail-side__count mail-side__count--hot">{{ due }}</span> }
            </a>
            <a class="mail-side__item" routerLink="/mail/pijplijn" title="Pijplijn" [class.active]="section() === 'pipeline'" [attr.aria-current]="section() === 'pipeline' ? 'page' : null">
              <app-icon name="analytics" [size]="18" /><span class="mail-side__text">Pijplijn</span>
            </a>
            @if (boxes().length > 1) {
              <span class="mail-side__label">Mailboxen</span>
              @for (box of boxes(); track box.id) {
                <a class="mail-side__item mail-side__item--box" routerLink="/mail" [queryParams]="{ box: boxId() === box.id ? null : box.id }" queryParamsHandling="merge"
                   [title]="box.email" [class.active]="onInbox() && boxId() === box.id" [attr.aria-pressed]="boxId() === box.id">
                  <span class="mail-side__dot" [class.is-warn]="box.status !== 'CONNECTED'" aria-hidden="true"></span><span class="mail-side__text">{{ box.email }}</span>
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

    <!-- The one "new mail" form of the app, above every screen. -->
    @if (store.composing(); as draft) {
      <app-sheet title="Nieuwe mail" [variant]="desk ? 'default' : 'ios'" (closed)="store.composing.set(null)">
        <app-inbox-composer body #newMail [variant]="desk ? 'inline' : 'sheet'" [mailboxes]="store.mailboxes() ?? []" [party]="draft.party" [startTo]="draft.to"
                            [startText]="draft.text ?? null" [startSubject]="draft.subject ?? null" (sent)="composed($event)" (cancelled)="store.composing.set(null)" />
        @if (!desk) {
          <div foot class="mail-sheet-foot">
            <button class="btn btn--primary" type="button" [disabled]="!newMail.canSend()" (click)="newMail.send()">{{ newMail.sending() ? 'Versturen…' : 'Versturen' }}</button>
          </div>
        }
      </app-sheet>
    }
  `,
  styleUrl: './mail-app.scss',
})
export class MailApp {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);
  private readonly push = inject(MailPush);
  private readonly install = inject(AppInstall);
  private readonly document = inject(DOCUMENT);

  readonly folders = FOLDERS;

  private readonly url = toSignal(
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map((event) => event.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  private readonly params = computed(() => this.router.parseUrl(this.url()).queryParamMap);
  /** Where in the app the address stands: the mail, the relations, Opvolgen or the settings. */
  readonly section = computed<'inbox' | 'relations' | 'tasks' | 'pipeline' | 'settings'>(() => {
    const path = this.url().split(/[?#]/)[0];
    return path.startsWith('/mail/instellingen') ? 'settings' : path.startsWith('/mail/relaties') ? 'relations' : path.startsWith('/mail/opvolgen') ? 'tasks'
      : path.startsWith('/mail/pijplijn') ? 'pipeline' : 'inbox';
  });
  readonly onSettings = computed(() => this.section() === 'settings');
  readonly onInbox = computed(() => this.section() === 'inbox');
  readonly folder = computed<MailFolder>(() => folderOf(this.params().get('map')));
  readonly kind = computed(() => kindOf(this.params().get('soort')));
  readonly automatic = computed(() => this.kind() === 'AUTOMATED');
  readonly boxId = computed(() => {
    const id = Number(this.params().get('box'));
    return Number.isInteger(id) && id > 0 ? id : null;
  });
  readonly boxes = computed<InboxMailbox[]>(() => this.store.mailboxes() ?? []);
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);

  constructor() {
    /* Before the manifest is swapped: the browser's offer to install then belongs to this app. */
    this.install.listen();
    void this.push.init();
    /* News the service worker passed on while the app was in view: the lists read again at once, and a toast says
       what came in, unless it is the conversation being read. */
    effect(() => {
      const news = this.push.news();
      if (!news) return;
      untracked(() => {
        this.push.news.set(null);
        void this.store.poll();
        if (news.kind === 'mail' && this.url().split(/[?#]/)[0] === news.url) return;
        this.ui.toast(news.body ? `${news.title} — ${news.body}` : news.title, 'ok',
          news.url ? { label: 'Openen', run: () => void this.router.navigateByUrl(news.url) } : undefined);
      });
    });
    const stop = this.store.watch();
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
      useAppManifest(this.document, 'staff');
      swaps.forEach(([element, attribute], index) => { if (element && before[index] !== null) element.setAttribute(attribute, before[index] as string); });
    });
  }

  /** The number beside a folder: what waits on us, and what waits on them. */
  countOf(folder: MailFolder): number {
    const info = this.store.summary();
    if (!info) return 0;
    return folder === 'OPEN' ? info.open : folder === 'WAITING' ? info.waiting : 0;
  }

  composed(detail: InboxThreadDetail): void {
    this.store.composing.set(null);
    void this.store.poll();
    this.store.changes.update((count) => count + 1);
    void this.router.navigate(['/mail', detail.id], { queryParamsHandling: 'preserve' });
  }
}
