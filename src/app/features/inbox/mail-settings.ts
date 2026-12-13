import { MailUpdateStatus } from './mail-update-status';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, signal, viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { readSafeInsets } from '../../core/platform/nav-rail';
import type { HostActionEvent, HostPageInput } from '../../core/platform/host-bridge';
import { NavHistory } from '../../core/platform/nav-history-service';
import { HybridActions } from '../../shared/hybrid-actions';
import { HostPage } from '../../shared/host-page';
import { ClosedDuoControl } from '../../shared/closed-duo-control';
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
 * held sideways two pages that meet on the hinge, each scrolling on its own (Deze app and Mailboxen left, Claude and
 * Sjablonen right). On the tinted ground the blocks are white cards.
 * Where it stands: a place of its own beside the rail (its gear lit); without a rail (the stack, the open Duo upright) a
 * pushed page whose back names the screen below. The frame's edge swipe goes back too. Inside the native host the
 * native bar carries the title and the back (the page's own head is gone, on one pane and on two).
 * Rules below, all under app-mail-settings (encapsulation off; ms-t while not on a desk); the cards' own rules (ms-card,
 * ms-row …) ride with crm-settings.ts.
 */
@Component({
  selector: 'app-mail-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { '[class.ms-t]': '!desktop.active()' },
  imports: [HybridActions, HostPage, MailFrame, MailIcon, MailUpdateStatus, SettingsMailboxes, CrmAppSettings, CrmAiSettings, CrmTemplates, ClosedDuoControl],
  template: `
    @let back = pushed();
    <app-mail-frame [open]="'main'" [span]="'full'" [root]="!back" (back)="goBack()" [hostPage]="host()" (hostAction)="hostAction($event)">
      <header mfMain class="ms-head mf-head" #head>
        <div class="ms-head__in" [class.has-back]="back && !layout.hybridActions()">
          @if (back && layout.hybridActions()) {
            <app-hybrid-actions class="mf-actions" title="Instellingen" [items]="[{ id: 'back', label: 'Terug naar ' + backLabel() }]" (pick)="goBack()" />
          } @else if (back) {
            <button class="mu-disc ms-back" type="button" [attr.aria-label]="'Terug naar ' + backLabel()" [attr.title]="backLabel()" (click)="goBack()">
              <app-mail-icon name="back" [size]="24" /></button>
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
              <app-closed-duo-control />
              <app-crm-app-settings [help]="help() === 'app'" />
              <!-- One quiet fact (2026-12-10): a screenshot tells whether iOS gives this page the Duo's strip. -->
              <app-mail-update-status />
              @if (help() === 'app') { <p class="ms-screen">{{ screen() }}</p> }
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
    app-mail-settings{--ms-w:720px;--ms-pad:16px;--ios-inset:0px;--ios-radius:var(--em-r-card)}
    app-mail-settings:not(.ms-t){--ms-pad:24px}
    app-mail-app[data-input='pointer']:is([data-layout='desk-wide'],[data-layout='desk']) app-mail-settings{--ms-w:1152px}
    /* The head: on a desk a bar of the list header's height in the page's tint, the title in the column's line (a hairline
       once the page runs under it); on touch (ms-t) a glass bar over the scroller (blurred element 1) with only the glass
       bar's own faint edge, the back left and the title centred when the page was pushed. */
    app-mail-settings .ms-head{flex:none;padding:0 var(--ms-pad);background:var(--em-c-tile-on-theirs);transition:box-shadow var(--em-t-quick)}
    app-mail-settings:not(.ms-t) .ms-head.is-scrolled{box-shadow:0 1px 0 var(--em-c-hairline-strong)}
    app-mail-settings .ms-head__in{display:flex;align-items:center;gap:4px;max-width:var(--ms-w);min-height:var(--em-sz-list-header);margin:0 auto}
    app-mail-settings .ms-title{flex:1;min-width:0;margin:0;overflow:hidden;font:700 var(--em-fs-title)/var(--em-lh-title) var(--em-font);text-overflow:ellipsis;white-space:nowrap}
    app-mail-settings .ms-back{margin-left:-8px}
    app-mail-settings .ms-back .mi{width:24px;height:24px}
    app-mail-settings.ms-t .ms-head{position:absolute;inset:0 0 auto;isolation:isolate;padding:var(--safe-t) 8px 0;background:none}
    app-mail-settings.ms-t .ms-head::before{content:'';position:absolute;inset:0;z-index:-1;background:var(--em-glass-fill);-webkit-backdrop-filter:var(--em-glass-filter);backdrop-filter:var(--em-glass-filter);border-bottom:var(--em-glass-bar-edge)}
    app-mail-settings.ms-t .ms-head__in{max-width:none;min-height:var(--em-sz-chat-header);padding-left:8px}
    app-mail-settings.ms-t .ms-title{font:600 var(--em-fs-name)/var(--em-lh-name) var(--em-font)}
    app-mail-settings.ms-t .has-back{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);padding-left:0}
    app-mail-settings.ms-t .has-back .ms-back{justify-self:start;margin-left:0}
    app-mail-settings.ms-t .has-back .ms-title{flex:none;max-width:60vw}
    /* The scroller on the tinted ground (the pane too: inside the host the pane pads its foot, and the tint runs to the edge). */
    app-mail-settings app-mail-frame>.mf-main,app-mail-settings .ms-scroll{background:var(--em-c-tile-on-theirs)}
    app-mail-settings .ms-scroll{padding:8px var(--ms-pad) calc(var(--safe-b) + 32px)}
    app-mail-settings.ms-t .ms-scroll{padding-top:calc(var(--safe-t) + var(--em-sz-chat-header) + 12px)}
    app-mail-app[data-nav='tabs'][data-tabs='show'] app-mail-settings .ms-scroll{padding-bottom:calc(max(8px,var(--safe-b) - 12px) + var(--em-sz-tab-bar) + 24px)}
    /* Inside the native host the native bar has the title and the back: the blocks start under its inset (the head goes, below). */
    app-mail-app[data-hosted] app-mail-settings .ms-scroll{padding-top:calc(var(--safe-t) + 12px)}
    /* One column of at most 720; with a pointer from 1280 two of at most 560; on the open Duo held sideways two pages that
       meet on the hinge (the first ends on it: rail + page = --hinge-x), nothing within 16 px of it, and each page
       scrolls on its own (one scroller for both left the right page blank once the left one ran on). */
    app-mail-settings .ms-cols{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:0 24px;max-width:var(--ms-w);margin:0 auto}
    app-mail-app[data-input='pointer']:is([data-layout='desk-wide'],[data-layout='desk']) app-mail-settings .ms-cols{grid-template-columns:repeat(2,minmax(0,1fr))}
    app-mail-settings .ms-col{min-width:0}
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-scroll{overflow:hidden;padding:0}
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-cols{grid-template:minmax(0,1fr)/calc(var(--hinge-x) - var(--mf-rail-w) - var(--safe-l)) minmax(0,1fr);gap:0;height:100%;max-width:none}
    app-mail-app[data-layout='duo-side'] app-mail-settings .ms-col{align-self:stretch;min-height:0;padding:calc(var(--safe-t) + var(--em-sz-chat-header) + 12px) 16px calc(var(--safe-b) + 32px);overflow-y:auto;overscroll-behavior:contain}
    app-mail-app[data-layout='duo-side'][data-hosted] app-mail-settings .ms-col{padding-top:calc(var(--safe-t) + 12px)}
    /* A block: its title (sub 600 ink2, in the line of the card's content) with the (i), then one white card. */
    app-mail-settings .ms-sec{min-width:0;margin-bottom:24px}
    app-mail-settings .ms-sec__head{display:flex;align-items:center;gap:8px;min-height:var(--em-sz-header-button);margin-bottom:4px;padding-left:16px}
    app-mail-settings .ms-sec__head h2{flex:1;margin:0;color:var(--em-c-ink2);font:600 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font)}
    app-mail-settings .ms-info{margin-right:4px}
    app-mail-settings .ms-screen{margin:8px 0 0;padding-left:16px;color:var(--em-c-muted);font:var(--em-fs-caption)/var(--em-lh-caption) var(--em-font);font-variant-numeric:tabular-nums}
    /* The ERP mailbox cards' capsule buttons carry the kit's blur: here they scroll, and nothing that scrolls is blurred. */
    app-mail-settings .ios-capsule::before{-webkit-backdrop-filter:none;backdrop-filter:none}
    /* The kit's segmented control (Deze app, the mailbox cards) in the mail app's type (meta 600); on touch 32 px tall
       segments, 44 px to press. */
    app-mail-settings :is(.wk-seg__opt,.ios-seg__opt){font-size:var(--em-fs-meta);font-weight:600}
    app-mail-settings.ms-t .ms-card app-segmented{height:38px}
    app-mail-settings.ms-t .ms-card .ios-seg__opt{position:relative}
    app-mail-settings.ms-t .ms-card .ios-seg__opt::after{content:'';position:absolute;inset:-6px 0}
    /* Inside the native host the native bar has the title and the back (the descriptor), on one pane and on two: the
       page's own head goes, and the blocks start under the bar's inset. */
    app-mail-app[data-hosted] app-mail-settings .ms-head{display:none}
  `,
})
export class MailSettings {
  readonly desktop = inject(DesktopViewport);
  readonly layout = inject(MailLayout);
  private readonly history = inject(NavHistory);
  private readonly head = viewChild.required<ElementRef<HTMLElement>>('head');
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  /**
   * A pushed page with a back (no rail beside it: the stack, the open Duo upright, inside the native host); the frame's
   * root otherwise. From the frozen state and host flag of MailLayout (web-architecture 11.3).
   */
  readonly pushed = computed(() => this.layout.hosted || this.layout.state() === 'stack' || this.layout.state() === 'duo-up');
  /** The block whose explanations show; one at a time, none at first. */
  readonly help = signal<HelpCard | null>(null);
  /** Back to the screen below by its name (Chats, Relaties, …); Chats when the settings were opened by an address. */
  readonly backLabel = computed(() => this.history.belowLabel() || 'Chats');

  /** 'Scherm 382 × 678 · rand rechts 0' (and links when there is one): the page's size and side insets, kept current. */
  readonly screen = signal('');

  /** The native host's descriptor (9.1): a pushed screen with an inline title and no tabs. */
  readonly host = computed<HostPageInput>(() => ({
    title: 'Instellingen',
    largeTitle: false,
    back: { label: this.backLabel(), url: '' },
    tabBar: 'hidden',
  }));

  constructor() {
    /* A hairline under the desk head once the page scrolls under it: a plain listener, so scrolling runs no change
       detection (the class is the only thing that changes). Touch heads keep the glass bar's own edge (the open Duo's
       two pages scroll inside this scroller and need no hairline). */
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
    const doc = inject(DOCUMENT);
    const view = doc.defaultView;
    const measure = (): void => {
      if (!view) return;
      const insets = readSafeInsets(doc);
      this.screen.set(`Scherm ${view.innerWidth} × ${view.innerHeight} · rand rechts ${Math.round(insets.right)}`
        + (insets.left ? ` · links ${Math.round(insets.left)}` : ''));
    };
    measure();
    /* iOS settles the insets a moment after a turn or a fold. */
    let late: ReturnType<typeof setTimeout> | undefined;
    const onResize = (): void => {
      measure();
      clearTimeout(late);
      late = setTimeout(measure, 300);
    };
    view?.addEventListener('resize', onResize, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      listening?.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      view?.removeEventListener('resize', onResize);
      clearTimeout(late);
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
