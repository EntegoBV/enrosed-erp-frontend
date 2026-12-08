import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { SettingsMailboxes } from '../settings/settings-mailboxes';
import { CrmAiSettings, CrmAppSettings, CrmTemplates } from './crm-settings';

/**
 * The app's own settings (/mail/instellingen), inside its shell, so the app needs nothing of the ERP to be set up:
 * "Deze app" (putting it on this device, its notifications here), the mailboxes it reads (with the addresses each can
 * send from and "Mijn afzender"), "Claude" (the AI help and the team's switch for reading new mail by itself) and the
 * answer templates. The mailbox cards are SettingsMailboxes; Google's sign-in comes back to this address with
 * ?koppeling=…, which that component turns into a toast.
 */
@Component({
  selector: 'app-mail-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, IosNav, SettingsMailboxes, CrmAppSettings, CrmAiSettings, CrmTemplates],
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
      <!-- Two blocks in the phone's one column; on the unfolded Duo held sideways they meet on the hinge (mail-app.scss). -->
      <div class="ios-page mset-phone">
        <app-ios-nav title="Instellingen" backLabel="Chats" backUrl="/mail" backAriaLabel="Terug naar de chats" />
        <div class="mset-phone__col">
          <section class="ios-section"><div class="ios-section__head"><h2>Deze app</h2></div><app-crm-app-settings /></section>
          <section class="ios-section"><div class="ios-section__head"><h2>Mailboxen</h2></div><app-settings-mailboxes /></section>
        </div>
        <div class="mset-phone__col">
          <section class="ios-section"><div class="ios-section__head"><h2>Claude</h2></div><app-crm-ai-settings /></section>
          <section class="ios-section"><div class="ios-section__head"><h2>Sjablonen</h2></div><app-crm-templates /></section>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; height: 100%; }
    .mset { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .mset__head { display: flex; flex: none; align-items: center; gap: 8px; min-height: 76px; padding: 0 24px; border-bottom: 1px solid var(--line); background: var(--surface); }
    .mset__head h1 { margin: 0; font-size: 26px; font-weight: 710; letter-spacing: -.045em; }
    .mset__back { display: grid; place-items: center; width: 32px; height: 32px; margin-left: -8px; border-radius: 9px; color: var(--ink-2); }
    .mset__back:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    .mset__body { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 24px 32px; }
    .mset__col { max-width: 760px; }
    .mset__title { margin: 6px 2px 8px; color: var(--muted); font-size: 11.5px; font-weight: 720; letter-spacing: .04em; text-transform: uppercase; }
    .mset__col > :not(.mset__title) + .mset__title { margin-top: 22px; }
    .mset-phone .ios-section { margin-bottom: 10px; }
    @media (hover: hover) { .mset__back:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); } }
  `,
})
export class MailSettings {
  readonly desktop = inject(DesktopViewport);
}
