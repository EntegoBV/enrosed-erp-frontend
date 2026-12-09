import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HostBridge, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { NavHistory } from '../../core/platform/nav-history-service';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { SettingsMailboxes } from '../settings/settings-mailboxes';
import { CrmAiSettings, CrmAppSettings, CrmTemplates } from './crm-settings';
import { MailLayout } from './mail-layout';

/** The cards whose helper text an (i) shows. */
type HelpCard = 'app' | 'boxes' | 'ai';

/**
 * The app's own settings (/mail/instellingen), inside its shell, so the app needs nothing of the ERP to be set up:
 * "Deze app" (putting it on this device, its notifications here), the mailboxes it reads (with the addresses each can
 * send from and "Mijn afzender"), "Claude" (the AI help and the team's switch for reading new mail by itself) and the
 * answer templates. The mailbox cards are SettingsMailboxes; Google's sign-in comes back to this address with
 * ?koppeling=…, which that component turns into a toast.
 *
 * Phone (Emre's calm rule, P18): no card shows a helper sentence by itself; an (i) beside a card's title shows its
 * explanations, one card at a time. A pushed screen with an inline title: back to the screen below by its name (none
 * in Enrosed Mail's detail column), no tabs. On the open iPhone Duo held sideways the cards meet on the hinge: Deze
 * app and Mailboxen left, Claude and Sjablonen right.
 */
@Component({
  selector: 'app-mail-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, SettingsMailboxes, CrmAppSettings, CrmAiSettings, CrmTemplates],
  template: `
    @if (desktop.active()) {
      <div class="mset">
        <header class="mset__head"><a class="mset__back" routerLink="/mail" aria-label="Terug naar de chats"><app-icon name="chevron-left" [size]="18" /></a><h1>Instellingen</h1></header>
        <div class="mset__body">
          <div class="mset__col">
            <h2 class="mset__title">Deze app</h2>
            <app-crm-app-settings />
            <h2 class="mset__title">Mailboxen</h2>
            <app-settings-mailboxes />
            <h2 class="mset__title">Claude</h2>
            <app-crm-ai-settings />
            <h2 class="mset__title">Sjablonen</h2>
            <app-crm-templates />
          </div>
        </div>
      </div>
    } @else {
      <!-- Two blocks in the phone's one column; on the open Duo held sideways they meet on the hinge (styles below). -->
      <div class="ios-page mset-phone">
        <app-ios-nav title="Instellingen" [largeTitle]="false" [backLabel]="detail ? null : backLabel()" [backAriaLabel]="'Terug naar ' + backLabel()" [host]="host()"
                     (back)="goBack()" />
        <div class="mset-phone__cols">
          <div class="mset-phone__col">
            <section class="ios-section">
              <div class="ios-section__head"><h2>Deze app</h2><ng-container [ngTemplateOutlet]="info" [ngTemplateOutletContext]="{ card: 'app', name: 'Deze app' }" /></div>
              <app-crm-app-settings [help]="help() === 'app'" />
            </section>
            <section class="ios-section">
              <div class="ios-section__head"><h2>Mailboxen</h2><ng-container [ngTemplateOutlet]="info" [ngTemplateOutletContext]="{ card: 'boxes', name: 'Mailboxen' }" /></div>
              <app-settings-mailboxes [help]="help() === 'boxes'" />
            </section>
          </div>
          <div class="mset-phone__col">
            <section class="ios-section">
              <div class="ios-section__head"><h2>Claude</h2><ng-container [ngTemplateOutlet]="info" [ngTemplateOutletContext]="{ card: 'ai', name: 'Claude' }" /></div>
              <app-crm-ai-settings [help]="help() === 'ai'" />
            </section>
            <section class="ios-section"><div class="ios-section__head"><h2>Sjablonen</h2></div><app-crm-templates /></section>
          </div>
        </div>
      </div>
    }

    <!-- A card's (i): 44 px to press, its explanations in or out. -->
    <ng-template #info let-card="card" let-name="name">
      <button class="mset-info" type="button" [class.is-on]="help() === card" [attr.aria-expanded]="help() === card" [attr.aria-label]="'Uitleg bij ' + name"
              (click)="toggleHelp(card)"><app-icon name="info" [size]="19" /></button>
    </ng-template>
  `,
  styles: `
    :host { display: block; min-width: 0; height: 100%; }
    .mset { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .mset__head { display: flex; flex: none; align-items: center; gap: 8px; min-height: 56px; padding: 0 24px; border-bottom: 1px solid var(--line); background: var(--surface); }
    .mset__head h1 { margin: 0; font-size: 20px; font-weight: 770; letter-spacing: -.02em; }
    .mset__back { display: grid; place-items: center; width: 32px; height: 32px; margin-left: -8px; border-radius: 9px; color: var(--ink-2); }
    .mset__back:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    .mset__body { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 24px 32px; }
    .mset__col { max-width: 760px; }
    .mset__title { margin: 6px 2px 8px; color: var(--muted); font-size: 11.5px; font-weight: 720; letter-spacing: .04em; text-transform: uppercase; }
    .mset__col > :not(.mset__title) + .mset__title { margin-top: 22px; }
    .mset-phone .ios-section { margin-bottom: 10px; }
    .mset-phone .ios-section__head { align-items: center; min-height: 28px; }
    /* The (i): a 19 px glyph, 44 px to press, standing in the head's line without making it taller. */
    .mset-info { display: grid; flex: none; place-items: center; width: 44px; height: 44px; margin: -8px -12px -8px 0; padding: 0; border: 0; border-radius: 50%;
      background: none; color: var(--muted); cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .mset-info.is-on { color: var(--rose-dark); }
    .mset-info:focus-visible { outline: 2px solid var(--rose); outline-offset: -4px; }
    @media (hover: hover) { .mset__back:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); } }
    /* The open iPhone Duo held sideways (MailLayout 'hinge'): two pages meeting on the hinge, the bar across both. The first
       column ends on the hinge, measured from the page's own left edge (the home-screen app's rail lane is --safe-l). */
    :host-context([data-mail-split='hinge']) .mset-phone { max-width: none; margin-inline: 0; }
    :host-context([data-mail-split='hinge']) .mset-phone__cols { display: grid; grid-template-columns: calc(var(--hinge-x) - var(--safe-l, 0px)) minmax(0, 1fr); align-items: start; }
    :host-context([data-mail-split='hinge']) .mset-phone__col { min-width: 0; }
  `,
})
export class MailSettings {
  readonly desktop = inject(DesktopViewport);
  private readonly bridge = inject(HostBridge);
  private readonly history = inject(NavHistory);
  /** The open iPhone Duo's split: held sideways the cards meet on the hinge (the styles read <html data-mail-split>, which this keeps current). */
  readonly split = inject(MailLayout).split;

  /** Enrosed Mail's detail column shows the settings alone: no back there. */
  readonly detail = this.bridge.role === 'detail';
  /** The card whose explanations show; one at a time, none at first. */
  readonly help = signal<HelpCard | null>(null);
  /** Back to the screen below by its name (Chats, Relaties, …); Chats when the settings were opened by an address. */
  readonly backLabel = computed(() => this.history.belowLabel() || 'Chats');

  /** The native host's descriptor (decision 3): a pushed screen with an inline title and no tabs. */
  readonly host = computed<HostPageInput>(() => ({
    title: 'Instellingen',
    largeTitle: false,
    back: this.detail ? null : { label: this.backLabel(), url: '' },
    tabBar: 'hidden',
  }));

  toggleHelp(card: HelpCard): void {
    this.help.update((open) => (open === card ? null : card));
  }

  /** The web's own back: the screen below, or Chats. */
  goBack(): void {
    this.history.back('/mail');
  }
}
