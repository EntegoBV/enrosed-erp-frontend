import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { SettingsMailboxes } from '../settings/settings-mailboxes';

/**
 * The mail app's own settings screen (/mail/instellingen): the mailboxes it reads, inside the app's shell, so the app
 * needs nothing of the ERP to be set up. The cards themselves are SettingsMailboxes; Google's sign-in comes back to
 * this address with ?koppeling=…, which that component turns into a toast.
 */
@Component({
  selector: 'app-mail-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, IosNav, SettingsMailboxes],
  template: `
    @if (desktop.active()) {
      <div class="mset">
        <header class="mset__head"><a class="mset__back" routerLink="/mail" aria-label="Terug naar de mail"><app-icon name="chevron-left" [size]="18" /></a><h1>Mailboxen</h1></header>
        <div class="mset__body"><app-settings-mailboxes /></div>
      </div>
    } @else {
      <div class="ios-page mset-phone">
        <app-ios-nav title="Mailboxen" backLabel="Mail" backUrl="/mail" backAriaLabel="Terug naar de mail" />
        <app-settings-mailboxes />
      </div>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; height: 100%; }
    .mset { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .mset__head { display: flex; flex: none; align-items: center; gap: 8px; min-height: 56px; padding: 0 24px; border-bottom: 1px solid var(--line); background: var(--surface); }
    .mset__head h1 { margin: 0; font-size: 20px; font-weight: 770; letter-spacing: -.02em; }
    .mset__back { display: grid; place-items: center; width: 32px; height: 32px; margin-left: -8px; border-radius: 9px; color: var(--ink-2); }
    .mset__back:focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    .mset__body { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 24px 32px; }
    .mset__body app-settings-mailboxes { max-width: 760px; }
    @media (hover: hover) { .mset__back:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); } }
  `,
})
export class MailSettings {
  readonly desktop = inject(DesktopViewport);
}
