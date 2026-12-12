import { environment } from '../../../environments/environment';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, signal, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { HostPageInput } from '../../core/platform/host-bridge';
import { HostPage } from '../../shared/host-page';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Auth, isPartnerUser } from '../../core/api/auth';
import { PARTNER_PASSWORD_HINT } from '../../core/api/partner-password';
import { APP_START, appForAddress, localAppAddress, useAppManifest } from '../../core/platform/app-manifest';
import { HostBridge } from '../../core/platform/host-bridge';
import { Icon } from '../../shared/icon';
import {
  forgetLastPartner, partnerUsername, readLastAccount, readLastPartner, rememberLastAccount, rememberLastPartner,
} from './last-account';

/** localStorage, or null where the browser blocks it. */
function deviceStore(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** The password goes out through btoa (Basic auth), which takes no character above U+00FF; a partner's is printable ASCII. */
function unsendable(password: string, partner: boolean): boolean {
  return partner ? !/^[\x20-\x7E]*$/.test(password) : /[^\u0000-\u00ff]/.test(password);
}

/** A path inside the partner portal (where a partner may return to; staff never). */
function isPartnerPath(url: string): boolean {
  return url === '/partner' || url.startsWith('/partner/') || url.startsWith('/partner?');
}

/**
 * Aanmeldscherm voor de twee vaste Enrosed-medewerkers, en in partnermodus
 * voor het partnerportaal (Verhoeven): gebruikersnaam en wachtwoord. Partner
 * mode opens with ?partner=1 or when this device's last sign-in was a partner;
 * the native iOS app never offers it.
 */
@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Icon, HostPage],
  template: `
    <main class="login" [hostPage]="hostPage">
      <picture class="login__art" aria-hidden="true">
        <source media="(max-width: 679.98px), (hover: none) and (max-width: 1023.98px)" srcset="login/enrosed-login-mobile.webp" />
        <img src="login/enrosed-login-desktop.webp" alt="" fetchpriority="high" />
      </picture>

      <form class="login__card" (ngSubmit)="submit()" [attr.aria-busy]="busy()">
        <div class="login__identity">
          <img class="login__logo" src="logo-ui.png" alt="Enrosed" />
          @if (environmentLabel) { <span>{{ environmentLabel }}</span> }
        </div>
        @if (partnerMode()) {
          <header class="login__head">
            <h1>Partnerportaal</h1>
          </header>

          <div class="field">
            <label for="partner-username">Gebruikersnaam</label>
            <input #partnerField class="input" id="partner-username" name="partner-username" type="text"
                   autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required
                   [attr.aria-invalid]="submitted() && !partnerName().trim() ? 'true' : null"
                   [ngModel]="partnerName()" (ngModelChange)="partnerName.set($event)" />
          </div>
        } @else {
          <header class="login__head">
            <h1>{{ destinationName || 'Welkom terug' }}</h1>
          </header>

          <div class="field">
            <label for="username">Account</label>
            <div class="login__select-wrap">
              @if (username()) {
                <span class="login__avatar" aria-hidden="true">{{ username() === 'emre' ? 'E' : 'B' }}</span>
              } @else {
                <span class="login__avatar login__avatar--empty" aria-hidden="true">•</span>
              }
              <select #accountField class="select login__select" id="username" name="username"
                      autocomplete="username" required
                      [attr.aria-invalid]="submitted() && !username() ? 'true' : null"
                      [ngModel]="username()" (ngModelChange)="pickAccount($event)">
                <option value="" disabled>Kies Emre of Berat</option>
                <option value="emre">Emre</option>
                <option value="berat">Berat</option>
                @if (!host.present) { <option value="partner">Partner…</option> }
              </select>
            </div>
          </div>
        }

        <div class="field">
          <label for="password">Wachtwoord</label>
          <div class="login__password">
            <!-- With the eye on it is a text field: no capital, autocorrect or curly quote may change what he types. -->
            <input #passwordField class="input" id="password" name="password" [type]="showPassword() ? 'text' : 'password'"
                   autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required
                   [attr.aria-invalid]="error() ? 'true' : null"
                   [attr.aria-describedby]="error() ? 'login-error' : null"
                   [ngModel]="password()" (ngModelChange)="password.set($event)" />
            <!-- Shows what was typed; the focus stays in the field. -->
            <button class="login__eye" type="button" (mousedown)="$event.preventDefault()" (click)="togglePassword()"
                    [attr.aria-label]="showPassword() ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'"
                    [attr.aria-pressed]="showPassword()" aria-controls="password">
              <app-icon name="eye" [size]="20" />
            </button>
          </div>
        </div>

        @if (error()) {
          <div class="alert alert--danger login__error" id="login-error"
               role="alert" aria-live="assertive">
            <span class="alert__icon" aria-hidden="true">!</span>
            <div>{{ error() }}</div>
          </div>
        }

        <button class="btn btn--primary btn--block login__submit" type="submit" [disabled]="busy()">
          @if (busy()) { <span class="login__spinner" aria-hidden="true"></span> }
          {{ busy() ? 'Aanmelden…' : 'Aanmelden' }}
          @if (!busy()) { <app-icon name="chevron-right" [size]="17" /> }
        </button>

        @if (partnerMode()) {
          <button class="login__other" type="button" (click)="otherAccount()">Ander account</button>
        } @else {
          @if (!host.present) { <button class="login__other login__other--partner" type="button" (click)="pickAccount('partner')">Aanmelden als partner</button> }
        }
      </form>
    </main>
  `,
  styleUrl: './login-page.scss',
})
export class LoginPage {
  readonly environmentLabel = environment.environmentLabel;
  /** The native host draws no bars here: the dark artwork wants light status text, and the tab bar waits for the sign-in. */
  readonly hostPage: HostPageInput = { title: 'Aanmelden', chrome: false, tabBar: 'hidden', statusBar: 'light' };
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly host = inject(HostBridge);

  /** The account that signed in last on this device, preselected (only the name is kept). */
  readonly username = signal<'emre' | 'berat' | ''>(readLastAccount(deviceStore()));
  private readonly workspace = appForAddress('/' + (this.route.snapshot.routeConfig?.path ?? 'login'));
  private readonly returnAddress = localAppAddress(this.route.snapshot.queryParamMap.get('returnTo'));
  private readonly signInApp = this.workspace === 'staff' ? appForAddress(this.returnAddress?.pathname ?? null) : this.workspace;

  readonly destinationName = { mail: 'Enrosed Mail', documents: 'Documenten', media: 'Media', staff: '', partner: '' }[this.signInApp];

  /** The partner who signed in last on this device: the login opens in partner mode with the name filled in. */
  private readonly lastPartner = this.host.present ? '' : readLastPartner(deviceStore());
  readonly partnerMode = signal(!this.host.present
    && (this.signInApp === 'partner' || (this.signInApp === 'staff'
      && (this.route.snapshot.queryParamMap.get('partner') === '1' || this.lastPartner !== ''))));
  readonly partnerName = signal(this.lastPartner);
  readonly showPassword = signal(false);
  private readonly accountField = viewChild<ElementRef<HTMLSelectElement>>('accountField');
  private readonly partnerField = viewChild<ElementRef<HTMLInputElement>>('partnerField');
  private readonly passwordField = viewChild<ElementRef<HTMLInputElement>>('passwordField');

  constructor() {
    /* "Zet op beginscherm" from the partner login gives an app that starts in the portal (core/platform/app-manifest.ts). */
    const doc = inject(DOCUMENT);
    effect(() => useAppManifest(doc, this.partnerMode() ? 'partner' : this.signInApp === 'partner' ? 'staff' : this.signInApp));
    inject(DestroyRef).onDestroy(() => useAppManifest(doc, 'staff'));
    /* Straight to the password when the account is known; otherwise the account first. */
    afterNextRender(() => {
      const field = this.partnerMode()
        ? (this.partnerName() ? this.passwordField() : this.partnerField())
        : (this.username() ? this.passwordField() : this.accountField());
      field?.nativeElement.focus({ preventScroll: true });
    });
  }

  /** The account select; its last option "Partner…" switches to partner mode. */
  pickAccount(value: string): void {
    if (value === 'partner') {
      const select = this.accountField()?.nativeElement;
      if (select) select.value = this.username();
      this.error.set('');
      this.submitted.set(false);
      this.partnerName.set('');
      this.partnerMode.set(true);
      setTimeout(() => this.partnerField()?.nativeElement.focus({ preventScroll: true }));
      return;
    }
    this.username.set(value === 'emre' || value === 'berat' ? value : '');
  }

  /** "Ander account": back to the staff form; this device no longer opens in partner mode. */
  otherAccount(): void {
    forgetLastPartner(deviceStore());
    this.error.set('');
    this.submitted.set(false);
    this.partnerMode.set(false);
    if (this.route.snapshot.queryParamMap.get('partner') !== null) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { partner: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    setTimeout(() => this.accountField()?.nativeElement.focus({ preventScroll: true }));
  }

  togglePassword(): void {
    this.showPassword.update((shown) => !shown);
    this.passwordField()?.nativeElement.focus({ preventScroll: true });
  }
  readonly password = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly submitted = signal(false);

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.submitted.set(true);
    const partner = this.partnerMode();
    const name = partner ? partnerUsername(this.partnerName()) : this.username();
    if (!name || !this.password()) {
      this.error.set(partner ? 'Vul je gebruikersnaam en wachtwoord in.' : 'Kies je account en vul je wachtwoord in.');
      return;
    }
    if (unsendable(this.password(), partner)) {
      this.error.set(`Dit wachtwoord heeft een teken dat niet kan. ${PARTNER_PASSWORD_HINT}.`);
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      const user = await this.auth.login(name, this.password());
      const address = localAppAddress(this.route.snapshot.queryParamMap.get('returnTo'));
      const returnTo = address ? address.pathname + address.search + address.hash : null;
      let target: string;
      if (isPartnerUser(user)) {
        /* A partner only ever returns into the portal. */
        rememberLastPartner(deviceStore(), user.username);
        target = returnTo && isPartnerPath(returnTo) ? returnTo : '/partner';
      } else {
        forgetLastPartner(deviceStore());
        rememberLastAccount(deviceStore(), user.username);
        const fallback = this.signInApp === 'partner' ? APP_START.staff : APP_START[this.signInApp];
        const fromScopedLogin = this.workspace !== 'staff';
        target = returnTo && !isPartnerPath(returnTo)
          && (!fromScopedLogin || appForAddress(returnTo) === this.workspace)
          && !address?.pathname.endsWith('/login') ? returnTo : fallback;
      }
      /* The screen takes the login form's place in the history: back never shows the form to a signed-in user. */
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } catch (failure: unknown) {
      const status = (failure as { status?: number }).status;
      if (failure instanceof DOMException && failure.name === 'InvalidCharacterError') {
        this.error.set(`Dit wachtwoord heeft een teken dat niet kan. ${PARTNER_PASSWORD_HINT}.`);
        return;
      }
      this.error.set(status === 401
        ? (partner ? 'Gebruikersnaam of wachtwoord klopt niet.' : 'Account of wachtwoord klopt niet.')
        : status === 0
          ? 'Geen verbinding met Enrosed. Controleer je internetverbinding en probeer opnieuw.'
          : 'Aanmelden lukt momenteel niet. Probeer het straks opnieuw.');
    } finally {
      this.busy.set(false);
    }
  }
}
