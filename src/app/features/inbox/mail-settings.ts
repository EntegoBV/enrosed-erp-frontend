import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, signal, viewChild,
} from '@angular/core';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import { NavHistory } from '../../core/platform/nav-history-service';
import { HostPage } from '../../shared/host-page';
import { SettingsMailboxes } from '../settings/settings-mailboxes';
import { CrmAiSettings, CrmAppSettings, CrmTemplates } from './crm-settings';
import { MailLayout } from './mail-layout';
import { MailFrame } from './ui/mail-frame';
import { MailIcon } from './ui/mail-icon';

/** The cards whose helper text an (i) shows. */
type HelpCard = 'app' | 'boxes' | 'ai';

/**
 * Instellingen (/mail/instellingen), round 9 (web-architecture 8.6): a full place in the mail frame (`span` full: no
 * list column), so the app needs nothing of the ERP to be set up. Four blocks: "Deze app" (this device: the app on the
 * home screen, its notifications, "Enter verstuurt" with a pointer, the chat's background), Mailboxen (the ERP's
 * SettingsMailboxes, embedded as it is; Google's sign-in comes back here with ?koppeling=…, which it turns into a toast),
 * Claude (the AI help and the team's switch for the reading) and Sjablonen.
 *
 * Emre's calm rule: no card shows a helper sentence by itself; the (i) beside a block's title shows its explanations,
 * one block at a time, on every layout.
 * Layout: with a pointer from 1280 px two columns of at most 560 px; else one column of at most 720 px; on the open Duo
 * held sideways two pages that meet on the hinge (Deze app and Mailboxen left, Claude and Sjablonen right). On the
 * tinted ground the blocks are white cards.
 * Where it stands: a place of its own beside the rail (its gear lit); without a rail (the stack, the open Duo upright) a
 * pushed page whose back names the screen below. The frame's edge swipe goes back too. Inside the native host the
 * native bar carries the title and the back (the page's own head is gone on one pane).
 * Rules below, all under app-mail-settings (encapsulation off); the cards' rows are drawn by crm-settings.ts with these
 * classes (ms-), so they are written once.
 */
@Component({
  selector: 'app-mail-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [HostPage, MailFrame, MailIcon, SettingsMailboxes, CrmAppSettings, CrmAiSettings, CrmTemplates],
  template: `
    @let back = !layout.rail();
    <app-mail-frame [open]="'main'" [span]="'full'" [root]="!back" (back)="goBack()" [hostPage]="host()" (hostAction)="hostAction($event)">
      <header mfMain class="ms-head mf-head" #head>
        <div class="ms-head__in" [class.has-back]="back">
          @if (back) {
            <button class="ms-back" type="button" [attr.aria-label]="'Terug naar ' + backLabel()" (click)="goBack()">
              <app-mail-icon name="back" [size]="24" /><span>{{ backLabel() }}</span></button>
          }
          <h1 class="ms-title">Instellingen</h1>
        </div>
      </header>
      <div mfMain class="ms-scroll mf-scroll" #scroller>
        <div class="ms-cols">
          <div class="ms-col">
            <section class="ms-sec" aria-labelledby="ms-h-app">
              <div class="ms-sec__head"><h2 id="ms-h-app">Deze app</h2>
                <button class="mu-disc ms-info" type="button" [class.is-on]="help() === 'app'" [attr.aria-expanded]="help() === 'app'" aria-label="Uitleg bij Deze app"
                        (click)="toggleHelp('app')"><app-mail-icon name="info" /></button></div>
              <app-crm-app-settings [help]="help() === 'app'" />
            </section>
            <section class="ms-sec" aria-labelledby="ms-h-boxes">
              <div class="ms-sec__head"><h2 id="ms-h-boxes">Mailboxen</h2>
                <button class="mu-disc ms-info" type="button" [class.is-on]="help() === 'boxes'" [attr.aria-expanded]="help() === 'boxes'" aria-label="Uitleg bij Mailboxen"
                        (click)="toggleHelp('boxes')"><app-mail-icon name="info" /></button></div>
              <app-settings-mailboxes [help]="help() === 'boxes'" />
            </section>
          </div>
          <div class="ms-col">
            <section class="ms-sec" aria-labelledby="ms-h-ai">
              <div class="ms-sec__head"><h2 id="ms-h-ai">Claude</h2>
                <button class="mu-disc ms-info" type="button" [class.is-on]="help() === 'ai'" [attr.aria-expanded]="help() === 'ai'" aria-label="Uitleg bij Claude"
                        (click)="toggleHelp('ai')"><app-mail-icon name="info" /></button></div>
              <app-crm-ai-settings [help]="help() === 'ai'" />
            </section>
            <section class="ms-sec" aria-labelledby="ms-h-tpl">
              <div class="ms-sec__head"><h2 id="ms-h-tpl">Sjablonen</h2></div>
              <app-crm-templates />
            </section>
          </div>
        </div>
      </div>
    </app-mail-frame>
  `,
  styles: `
    app-mail-settings { --ms-w: 720px; --ms-pad: var(--em-sp-16); --ios-inset: 0px; --ios-radius: var(--em-r-card); }
    app-mail-app.mail--desk app-mail-settings { --ms-pad: var(--em-sp-24); }
    app-mail-app[data-input='pointer']:is([data-layout='desk-wide'], [data-layout='desk']) app-mail-settings { --ms-w: 1144px; }

    /* The head: on a desk a bar of the list header's height in the page's tint, the title in the column's line; on touch a
       glass bar over the scroller (blurred element 1), the back left and the title centred when the page was pushed. */
    app-mail-settings .ms-head { flex: none; padding: 0 var(--ms-pad); background: var(--em-c-tile-on-theirs); box-shadow: 0 1px 0 transparent;
      transition: box-shadow var(--em-t-quick) var(--em-ease); }
    app-mail-settings .ms-head.is-scrolled { box-shadow: 0 1px 0 var(--em-c-hairline-strong); }
    app-mail-settings .ms-head__in { display: flex; align-items: center; gap: var(--em-sp-4); max-width: var(--ms-w); min-height: var(--em-sz-list-header); margin: 0 auto; }
    app-mail-settings .ms-title { flex: 1; min-width: 0; margin: 0; overflow: hidden; color: var(--em-c-ink); font: var(--em-fw-bold) var(--em-fs-title)/var(--em-lh-title) var(--em-font);
      text-overflow: ellipsis; white-space: nowrap; }
    app-mail-settings .ms-back { position: relative; display: inline-flex; flex: none; align-items: center; gap: var(--em-sp-2); min-height: var(--em-sz-header-button);
      margin-left: calc(-1 * var(--em-sp-8)); padding: 0 var(--em-sp-8) 0 var(--em-sp-4); border: 0; border-radius: var(--em-r-capsule); background: none; color: var(--em-c-ink2);
      font: var(--em-fw-regular) var(--em-fs-body)/var(--em-lh-body) var(--em-font); cursor: pointer; transition: background-color var(--em-t-quick) var(--em-ease); }
    app-mail-settings .ms-back .mi { width: 24px; height: 24px; }
    app-mail-settings .ms-back:active { background: var(--em-c-pressed); }
    app-mail-settings .ms-back:focus-visible { outline: 2px solid var(--em-c-accent); outline-offset: 2px; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-head { position: absolute; top: 0; left: 0; right: 0; isolation: isolate; padding: var(--safe-t) var(--em-sp-8) 0;
      background: transparent; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-head::before { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
      background: var(--em-glass-fill); -webkit-backdrop-filter: var(--em-glass-filter); backdrop-filter: var(--em-glass-filter); border-bottom: var(--em-glass-bar-edge); }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-head__in { max-width: none; min-height: var(--em-sz-chat-header); padding-left: var(--em-sp-8); }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-title { font: var(--em-fw-semibold) var(--em-fs-name)/var(--em-lh-name) var(--em-font); }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-head__in.has-back { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); padding-left: 0; }
    app-mail-app:not(.mail--desk) app-mail-settings .has-back .ms-back { justify-self: start; max-width: 100%; margin-left: 0; }
    app-mail-app:not(.mail--desk) app-mail-settings .has-back .ms-back span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    app-mail-app:not(.mail--desk) app-mail-settings .has-back .ms-title { flex: none; max-width: 60vw; }
    @media (hover: hover) { app-mail-settings .ms-back:hover { background: var(--em-c-hover); } }

    /* The scroller: the tinted ground; on touch its content starts under the glass head and passes beneath it. */
    app-mail-settings .ms-scroll { padding: var(--em-sp-8) var(--ms-pad) calc(var(--safe-b) + var(--em-sp-32)); background: var(--em-c-tile-on-theirs); }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-scroll { padding-top: calc(var(--safe-t) + var(--em-sz-chat-header) + var(--em-sp-12)); }
    app-mail-app[data-nav='tabs'][data-tabs='show'] app-mail-settings .ms-scroll { padding-bottom: calc(max(8px, var(--safe-b) - 12px) + var(--em-sz-tab-bar) + var(--em-sp-24)); }
    app-mail-settings .ms-cols { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 0 var(--em-sp-24); max-width: var(--ms-w); margin: 0 auto; }
    app-mail-app[data-input='pointer']:is([data-layout='desk-wide'], [data-layout='desk']) app-mail-settings .ms-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    app-mail-settings .ms-col { min-width: 0; }
    /* The open Duo held sideways: two pages meeting on the hinge (the first ends on it: rail + page = --hinge-x); nothing
       within 16 px of the hinge. */
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-scroll { padding-inline: 0; }
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-cols { grid-template-columns: calc(var(--hinge-x) - var(--mf-rail-w) - var(--safe-l)) minmax(0, 1fr); gap: 0; max-width: none; }
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-col { padding-inline: var(--em-sp-16); }

    /* A block: its title (sub 600 ink2) with the (i), then one white card. */
    app-mail-settings .ms-sec { min-width: 0; margin-bottom: var(--em-sp-24); }
    app-mail-settings .ms-sec__head { display: flex; align-items: center; gap: var(--em-sp-8); min-height: var(--em-sz-header-button); margin-bottom: var(--em-sp-4); padding-left: var(--em-sp-16); }
    app-mail-settings .ms-sec__head h2 { flex: 1; min-width: 0; margin: 0; color: var(--em-c-ink2); font: var(--em-fw-semibold) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
    app-mail-settings .ms-info { margin-right: var(--em-sp-4); }
    app-mail-settings .ms-info .mi { width: 20px; height: 20px; }

    /* The cards (crm-settings.ts): white, radius 16; on a desk a hairline edge as the ERP's mailbox cards have. */
    app-mail-settings .ms-card { display: grid; min-width: 0; padding: 0 var(--em-sp-16); border-radius: var(--em-r-card); background: var(--em-c-surface); }
    app-mail-app.mail--desk app-mail-settings .ms-card { border: 1px solid var(--em-c-hairline); }
    app-mail-settings .ms-row { display: flex; align-items: center; gap: var(--em-sp-12); min-width: 0; min-height: 56px; padding: var(--em-sp-8) 0; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-row { min-height: 60px; }
    app-mail-settings :is(.ms-row, .ms-sub, .ms-steps) + :is(.ms-row, .ms-sub) { border-top: 1px solid var(--em-c-hairline); }
    app-mail-settings :is(.ms-row, .ms-steps) + .ms-sub { border-top: 0; }
    app-mail-settings .ms-mark { display: grid; flex: none; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: var(--em-c-neutral-soft); color: var(--em-c-ink2); }
    app-mail-settings .ms-mark .mi { width: 18px; height: 18px; }
    app-mail-settings .ms-text { display: grid; flex: 1; gap: 2px; min-width: 0; }
    app-mail-settings .ms-text b { color: var(--em-c-ink); font: var(--em-fw-regular) var(--em-fs-body)/var(--em-lh-body) var(--em-font); }
    app-mail-settings .ms-text small { color: var(--em-c-muted); font: var(--em-fw-regular) var(--em-fs-meta)/var(--em-lh-meta) var(--em-font); }
    /* A switch is held by a label of its own: 44 px to press around the 51 x 31 switch. */
    app-mail-settings .ms-switch { display: grid; flex: none; place-items: center; min-width: 51px; min-height: 44px; margin: -6px 0; cursor: pointer; }
    app-mail-settings .ms-pill { flex: none; height: 24px; padding: 0 var(--em-sp-8); border-radius: var(--em-r-capsule); background: var(--em-c-neutral-soft); color: var(--em-c-ink2);
      font: var(--em-fw-semibold) var(--em-fs-caption)/24px var(--em-font); white-space: nowrap; }
    app-mail-settings .ms-pill.is-on { background: var(--em-c-accent-soft); color: var(--em-c-accent-deep); }
    app-mail-settings .ms-sub { display: grid; gap: var(--em-sp-4); padding: 0 0 var(--em-sp-12) 44px; }
    app-mail-settings .ms-sub app-segmented { justify-self: start; margin-bottom: var(--em-sp-4); }
    app-mail-settings .ms-line { display: flex; align-items: center; justify-content: space-between; gap: var(--em-sp-12); min-height: 44px; color: var(--em-c-ink);
      font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); cursor: pointer; }
    app-mail-settings .ms-sub .mu-btn { justify-self: start; margin-top: var(--em-sp-4); }
    app-mail-settings .ms-steps { display: grid; gap: var(--em-sp-6); margin: 0; padding: 0 0 var(--em-sp-12) 62px; color: var(--em-c-ink2); font: var(--em-fw-regular) var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
    app-mail-settings .ms-steps .mi { display: inline-block; margin: 0 2px; vertical-align: -3px; color: var(--em-c-accent-deep); }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-sub { padding-left: 0; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-sub :is(app-segmented, .mu-btn) { justify-self: stretch; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-steps { padding-left: 20px; }
    /* The kit's segmented control speaks the mail app's type (meta 600: 12 desk, 13 touch). */
    app-mail-settings :is(.wk-seg__opt, .ios-seg__opt) { font-size: var(--em-fs-meta); font-weight: var(--em-fw-semibold); }
    /* Segments 32 px tall, each 44 px to press. */
    app-mail-app:not(.mail--desk) app-mail-settings .ms-card app-segmented.ios-seg { height: 38px; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-card .ios-seg__opt { position: relative; }
    app-mail-app:not(.mail--desk) app-mail-settings .ms-card .ios-seg__opt::after { content: ''; position: absolute; inset: -6px 0; }

    /* The ERP mailbox cards' capsule buttons carry the kit's blur: here they scroll, and nothing that scrolls is blurred. */
    app-mail-settings .ios-capsule::before { -webkit-backdrop-filter: none; backdrop-filter: none; }
    /* Inside the native host the native bar has the title and the back (the descriptor), on one pane and two: the page's
       own head goes, and the blocks start under the bar's inset. */
    app-mail-app[data-hosted] app-mail-settings .ms-head { display: none; }
    app-mail-app[data-hosted] app-mail-settings .ms-scroll { padding-top: calc(var(--safe-t) + var(--em-sp-12)); }
  `,
})
export class MailSettings {
  readonly layout = inject(MailLayout);
  private readonly history = inject(NavHistory);
  private readonly head = viewChild.required<ElementRef<HTMLElement>>('head');
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  /** The block whose explanations show; one at a time, none at first. */
  readonly help = signal<HelpCard | null>(null);
  /** Back to the screen below by its name (Chats, Relaties, …); Chats when the settings were opened by an address. */
  readonly backLabel = computed(() => this.history.belowLabel() || 'Chats');

  /** The native host's descriptor (9.1): a pushed screen with an inline title and no tabs. */
  readonly host = computed<HostPageInput>(() => ({
    title: 'Instellingen',
    largeTitle: false,
    back: { label: this.backLabel(), url: '' },
    tabBar: 'hidden',
  }));

  constructor() {
    /* A hairline under the desk head once the page scrolls under it: a plain listener, so scrolling runs no change
       detection (the class is the only thing that changes). */
    let frame = 0;
    let listening: HTMLElement | null = null;
    const look = (): void => {
      frame = 0;
      this.head().nativeElement.classList.toggle('is-scrolled', this.scroller().nativeElement.scrollTop > 2);
    };
    const onScroll = (): void => { if (!frame) frame = requestAnimationFrame(look); };
    afterNextRender(() => {
      listening = this.scroller().nativeElement;
      listening.addEventListener('scroll', onScroll, { passive: true });
    });
    inject(DestroyRef).onDestroy(() => {
      listening?.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    });
  }

  toggleHelp(card: HelpCard): void {
    this.help.update((open) => (open === card ? null : card));
  }

  /** The native host's back, and the web's own (the chevron, the edge swipe): the screen below, or Chats. */
  hostAction(event: HostActionEvent): void {
    if (event.id === 'back') this.goBack();
  }

  goBack(): void {
    this.history.back('/mail');
  }
}
