import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { Auth } from '../../core/api/auth';
import { ApproveLoginRequest, CustomerLogin, LoginCopy, LoginRequestApi } from '../../core/api/login-request-api';
import { messageOf } from '../../core/api/errors';
import { Icon } from '../../shared/icon';
import { Ui, escapeHtml } from '../../shared/ui';
import { loginMoment } from './customer-login-state';

export interface CopyApproval {
  id: number;
  company: string;
  body: ApproveLoginRequest;
}

/** The full activation URL is only held here while a user-initiated copy is in progress. */
@Component({
  selector: 'app-customer-login-copy',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (manual(); as result) {
      <div class="fallback">
        <b>De browser blokkeert het klembord.</b>
        <span>Kopieer de link hieronder. Deel hem alleen met {{ result.account.email }}.</span>
        <input #link class="input" type="text" readonly autocomplete="off" spellcheck="false"
               aria-label="Eenmalige inloglink" [value]="result.url" (focus)="link.select()" (click)="link.select()"/>
        <div>
          <button type="button" class="btn btn--sm" (click)="retry(link)">Opnieuw kopiëren</button>
          <button type="button" class="btn btn--sm" (click)="finish(result)">Sluiten</button>
        </div>
      </div>
    } @else {
      <button class="btn btn--sm copy" type="button" [disabled]="disabled() || busy() || !email().trim()" (click)="ask()">
        <app-icon name="copy" [size]="16"/>{{ busy() ? 'Kopiëren…' : label() }}
      </button>
    }
  `,
  styles: `
    :host { min-width: 0; max-width: 100%; }
    .copy { color: var(--rose-dark); border-color: var(--rose-line); background: var(--rose-soft); font-weight: 680; }
    @media (max-width: 520px) { :host, button.copy { width: 100%; } }
    button.btn { height: auto; min-height: 38px; white-space: normal; gap: 7px; }
    .fallback { max-width: 100%; padding: 10px; background: var(--warn-soft); border-radius: 12px; color: var(--ink);
      overflow-wrap: anywhere; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; font-size: 13px; }
    .fallback div { display: flex; flex-wrap: wrap; gap: 6px; }
    @media (pointer:coarse) { button.btn { min-height: 44px; } }
  `,
})
export class CustomerLoginCopy {
  readonly customerId = input.required<number>();
  readonly accountId = input<number | null>(null);
  readonly email = input.required<string>();
  readonly disabled = input(false);
  readonly approval = input<CopyApproval | null>(null);
  readonly label = computed(() => this.approval() ? 'Goedkeuren en link kopiëren'
    : this.accountId() ? 'Inloglink kopiëren' : 'Login geven en link kopiëren');
  readonly working = output<boolean>();
  readonly changed = output<CustomerLogin>();
  readonly busy = signal(false);
  readonly manual = signal<LoginCopy | null>(null);
  private readonly api = inject(LoginRequestApi);
  private readonly auth = inject(Auth);
  private readonly ui = inject(Ui);
  private readonly destroy = inject(DestroyRef);
  private readonly scope = computed(() => ({ session: this.auth.workspaceSession(), customer: this.customerId(), account: this.accountId(), email: this.email().trim(), approval: this.approval() }));
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(cleanup => {
      this.scope();
      this.manual.set(null);
      cleanup(() => clearTimeout(this.timer));
    });
  }

  ask() {
    if (this.busy() || this.disabled() || !this.email().trim() || !this.auth.workspaceSession()) return;
    const scope = this.scope(), approval = this.approval();
    const warning = approval?.body.confirmEmailMismatch;
    const action = approval ? (approval.body.newCustomer ? 'Je maakt een nieuwe klant aan en geeft ' : 'Je geeft ')
      + 'toegang tot de prijzen en documenten van <b>' + escapeHtml(approval.company) + '</b>. '
      + (warning ? '<b>Dit e-mailadres wijkt af.</b> Bevestig alleen als je de identiteit hebt nagekeken. ' : '') : '';
    this.ui.confirm({
      title: approval ? 'Goedkeuren zonder mail' : this.accountId() ? 'Inloglink kopiëren' : 'Login geven zonder mail',
      danger: !!warning,
      message: action + 'Deel deze link alleen met <b>' + escapeHtml(this.email().trim()) + '</b>. '
        + 'Wie de link opent, kan een wachtwoord kiezen. De link werkt één keer en is één uur geldig. '
        + (this.accountId() ? 'Een vorige kopie vervalt. Een gemailde link blijft geldig tot gebruik. ' : 'De klant krijgt toegang tot de website. ')
        + 'Er vertrekt geen e-mail.',
      confirmLabel: approval ? warning ? 'Ja, goedkeuren en kopiëren' : 'Goedkeuren en kopiëren' : this.accountId() ? 'Link kopiëren' : 'Login geven en kopiëren',
    }, () => void this.copy(scope));
  }

  private live(scope: object) { return !this.destroy.destroyed && scope === this.scope(); }

  private async copy(scope: object) {
    if (!this.live(scope) || this.disabled() || this.busy()) return;
    this.busy.set(true);
    this.working.emit(true);
    try {
      const approval = this.approval();
      const request = approval ? this.api.approveCopy(approval.id, approval.body)
        : this.api.copyLink(this.customerId(), this.accountId(), this.email().trim());
      const transfer = request.then(result => {
        if (!this.live(scope) || (!approval?.body.newCustomer && result.account.customerId !== this.customerId())
          || (this.accountId() && result.account.id !== this.accountId())
          || result.account.email.toLowerCase() !== this.email().trim().toLowerCase()
          || !/^https:\/\/[^/?#]+\/(?:[a-z]{2}\/)?account\/#activate=[\w.-]+$/i.test(result.url)
          || !(Date.parse(result.expiresAt) > Date.now())) throw new Error();
        return result;
      });
      // WebKit requires write() during the gesture. Supply the data via a promise, then fall back to manual selection.
      let write: Promise<boolean> | undefined;
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
          const content = transfer.then(value => new Blob([value.url], { type: 'text/plain' }));
          void content.catch(() => undefined);
          write = navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]).then(() => true, () => false);
        }
      } catch { /* Older WebKit only supports writeText. */ }
      const result = await transfer;
      if (!this.live(scope)) return;
      let done = false;
      try { done = write ? await write : await navigator.clipboard.writeText(result.url).then(() => true); }
      catch { /* Give a second direct gesture or native selection below. */ }
      if (!this.live(scope)) return;
      if (done) this.finish(result, true);
      else {
        this.manual.set(result);
        this.timer = setTimeout(() => this.finish(result), 90000);
      }
    } catch (error) {
      if (this.live(scope)) this.ui.toast(messageOf(error, 'De inloglink kon niet worden gemaakt. Open de klant opnieuw.'), 'err');
    } finally {
      this.busy.set(false);
      if (!this.destroy.destroyed && !this.manual()) this.working.emit(false);
    }
  }

  async retry(field: HTMLInputElement) {
    const result = this.manual();
    if (!result) return;
    field.focus();
    field.select();
    try { await navigator.clipboard.writeText(result.url); }
    catch {
      try { if (!document.execCommand('copy')) return; }
      catch { return; }
    }
    if (this.manual() === result) this.finish(result, true);
  }

  finish(result: LoginCopy, copied = false) {
    clearTimeout(this.timer);
    this.manual.set(null);
    this.working.emit(false);
    if (copied) this.ui.toast((this.approval() ? 'Goedgekeurd. ' : '') + 'Inloglink gekopieerd · geldig tot ' + loginMoment(result.expiresAt) + '. Geen mail verstuurd.');
    this.changed.emit(result.account);
  }
}
