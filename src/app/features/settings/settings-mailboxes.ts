import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChatApi, type ChatSenders } from '../../core/api/chat-api';
import { InboxApi, type InboxMailbox, type InboxMailboxes } from '../../core/api/inbox-api';
import { messageOf } from '../../core/api/errors';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { HostBridge } from '../../core/platform/host-bridge';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Ui, escapeHtml } from '../../shared/ui';
import { rowTime } from '../inbox/inbox-model';
import { usesEnrosedSignature } from '../inbox/data/mail-signature';

/**
 * Mailboxen (the mail app's settings, /mail/instellingen): which mailboxes the app reads, and how each connection is doing.
 *
 * One card per mailbox: its address with one pill (Verbonden, Opnieuw koppelen, Voorbeeld), when it was last read,
 * who sees it (the one who connected it decides: everyone, or only them) and the signature the ERP puts under mail
 * sent from here. A mailbox that can send from more addresses than its own (Gmail's "send mail as": emre@ and
 * berat@ beside info@) lists them under "Mijn afzender": the pressed one is where this staff member's new messages
 * leave from. That is Gmail's own default until they press another, which is then their own choice, kept on the
 * server. Reading that keeps failing shows as one quiet line (syncProblem), not as an alarm: the mail already read
 * is still there. After failed rounds the server waits before it tries again: "Nu bijwerken" then answers when that
 * will be (a calm note on the card) and a second press tries at once.
 * "Mailbox koppelen" sends the browser to Google; Google comes back to the server, the server to
 * this screen with ?koppeling=ok|geweigerd|fout, which becomes a toast. Every action is its own; nothing waits for
 * a Save.
 * Until the server has its Google client, the screen says so once and shows the redirect address Google asks for.
 * On the test environment an example mailbox can stand in, so the app can be tried before Google is set up.
 * On a phone every button is the kit's full-size capsule and every sender chip is as tall: 44 px to press. The mail
 * app's settings (round 8, Emre's calm rule) show the cards' explanations only behind their (i) (`help`): the rows
 * then say what is, not how it works; unset (a desk, any other host) they show as always.
 */
@Component({
  selector: 'app-settings-mailboxes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, LoadError, RouterLink, Segmented, Skeleton],
  template: `
    @let desk = desktop.active();
    @let info = data();
    @let explain = explained();
    @if (error() && !info) {
      <div [class.wk-card]="desk"><app-load-error title="De mailboxen konden niet worden geladen" [message]="error()" [busy]="loading()" (retry)="load()" /></div>
    } @else if (!info) {
      @if (desk) { <div class="wk-card smb-skel"><app-skeleton kind="lines" [rows]="5" /></div> } @else { <app-skeleton kind="group" [rows]="3" /> }
    } @else {
      @for (box of info.items; track box.id) {
        <section [class]="desk ? 'wk-card smb-card' : 'smb-card smb-card--phone'" [attr.aria-label]="box.email">
          <header class="smb-head">
            <span class="smb-mark" [class.smb-mark--demo]="box.provider === 'DEMO'"><app-icon name="mail" [size]="18" /></span>
            <span class="smb-id"><h2>{{ box.email }}</h2>
              <small>{{ facts(box) }}</small></span>
            <span [class]="'wk-pill ' + pill(box).tone">{{ pill(box).label }}</span>
          </header>
          @if (box.status === 'NEEDS_RECONNECT') {
            <div class="smb-alert" role="status"><span>{{ box.statusDetail || 'De koppeling is verlopen.' }}</span>
              @if (box.provider === 'GMAIL' && box.mine) {
                <button [class]="desk ? 'wk-btn wk-btn--sm wk-btn--primary' : 'ios-capsule ios-capsule--accent'" type="button" [disabled]="busy() !== null" (click)="connect()">Opnieuw koppelen</button>
              }
            </div>
          } @else if (box.syncProblem) {
            <!-- Reading new mail keeps failing (Google's limits, a network that is away): said quietly, it mends itself. -->
            <p class="smb-note" role="status"><app-icon name="alert" [size]="15" /><span>{{ box.syncProblem }}</span></p>
          }
          @if (box.mine && box.provider === 'GMAIL') {
            <div class="smb-row">
              <span class="smb-label">Zichtbaar voor</span>
              <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Zichtbaar voor" [options]="visibilityOptions" [value]="box.visibility"
                             (changed)="setVisibility(box, $any($event))" />
            </div>
          }
          @if (identitiesOf(box).length > 1) {
            <!-- The addresses this mailbox can send from; the pressed one is where my new messages leave from. -->
            @let sender = senderOf(box);
            <div class="smb-row smb-row--top">
              <span class="smb-label" [id]="'smb-from-label-' + box.id">Mijn afzender</span>
              <span class="smb-from">
                <span class="smb-from__list" role="group" [attr.aria-labelledby]="'smb-from-label-' + box.id">
                  @for (identity of identitiesOf(box); track identity.email) {
                    <button [class]="desk ? 'wk-chip' : 'ios-chip'" type="button" [attr.aria-pressed]="identity.email === sender" [attr.title]="identity.name || null"
                            [disabled]="busy() !== null || !canSendFrom(box, identity.email)" (click)="setPreferred(identity.email)"><span>{{ identity.email }}</span></button>
                  }
                </span>
                @if (explain) { <small>Voor nieuwe berichten; een antwoord vertrekt vanuit het adres waar de ander naar schreef.</small> }
              </span>
            </div>
          }
          @if (canSendErp(box) || box.erpSender) {
            <!-- The ERP's customer mail through this mailbox: the conversation and the customer's answer stay together. -->
            <div class="smb-row smb-row--top">
              <span class="smb-label" [id]="'smb-erp-label-' + box.id">Offertes en facturen</span>
              <span class="smb-erp">
                <label class="smb-switch">
                  <input class="ios-switch" type="checkbox" role="switch" [checked]="box.erpSender" [disabled]="busy() !== null || !canSendErp(box)"
                         [attr.aria-labelledby]="'smb-erp-label-' + box.id" [attr.aria-describedby]="explain ? 'smb-erp-' + box.id : null"
                         (change)="setErpSender(box, $any($event.target))" /></label>
                @if (explain) { <small [id]="'smb-erp-' + box.id">{{ erpWords(box) }}</small> }
              </span>
            </div>
          }
          @if (box.mine || box.provider === 'DEMO') {
            <label class="smb-row smb-row--top">
              <span class="smb-label">Handtekening</span>
              <span class="smb-sign">
                @if (hasEnrosedSender(box)) {
                  <small>Nieuwe mails en antwoorden vanaf een ENROSED-adres krijgen automatisch de ENROSED-handtekening in de taal van je bericht. De tekst hieronder geldt voor doorgestuurde mails en andere afzenders.</small>
                }
                <textarea class="smb-text" rows="3" maxlength="2000" placeholder="Eigen handtekening"
                          [value]="signatureOf(box)" (input)="signatures.set(with(signatures(), box.id, $any($event.target).value))"></textarea>
                @if (signatureChanged(box)) {
                  <button [class]="desk ? 'wk-btn wk-btn--sm wk-btn--primary' : 'ios-capsule ios-capsule--accent'" type="button" [disabled]="busy() !== null"
                          (click)="saveSignature(box)">Opslaan</button>
                }
              </span>
            </label>
          }
          @if (syncNoteOf(box); as note) {
            <!-- "Nu bijwerken" while the server waits after failed rounds: when it tries by itself; a second press tries now. -->
            <p class="smb-note smb-note--calm" role="status"><app-icon name="recent" [size]="15" /><span>{{ note }}</span></p>
          }
          <footer class="smb-foot">
            @if (box.provider === 'DEMO') {
              <button [class]="desk ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--tinted'" type="button" [disabled]="busy() !== null" (click)="demoMail(box)">
                <app-icon name="mail" [size]="15" />Voorbeeldmail laten binnenkomen</button>
            } @else {
              <button [class]="desk ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--tinted'" type="button" [class.is-busy]="busy() === 'sync:' + box.id"
                      [disabled]="busy() !== null || box.status !== 'CONNECTED'" (click)="sync(box)"><app-icon name="refresh" [size]="15" />Nu bijwerken</button>
            }
            @if (box.mine || box.provider === 'DEMO') {
              <button [class]="desk ? 'wk-btn wk-btn--sm wk-btn--ghost smb-remove' : 'ios-capsule smb-remove'" type="button" [disabled]="busy() !== null" (click)="remove(box)">
                {{ box.provider === 'DEMO' ? 'Voorbeeld weghalen' : 'Ontkoppelen' }}</button>
            }
          </footer>
        </section>
      }

      <section [class]="desk ? 'wk-card smb-card smb-add' : 'smb-card smb-card--phone smb-add'" aria-label="Mailbox toevoegen">
        @if (!info.items.length) {
          @if (desk) { <p class="smb-lead">Koppel een Gmail-mailbox; de mail verschijnt dan in <a class="wk-link" routerLink="/mail">Mail</a>.</p> }
          @else { <p class="smb-lead">Koppel een Gmail-mailbox om je mail hier te lezen.</p> }
        }
        <div class="smb-actions">
          <button [class]="desk ? 'wk-btn wk-btn--primary' : 'ios-capsule ios-capsule--accent'" type="button" [disabled]="!info.googleConfigured || busy() !== null" (click)="connect()">
            <app-icon name="plus" [size]="16" />Mailbox koppelen</button>
          @if (info.demoAvailable && !hasDemo(info)) {
            <button [class]="desk ? 'wk-btn' : 'ios-capsule ios-capsule--tinted'" type="button" [disabled]="busy() !== null" (click)="addDemo()">Voorbeeldmailbox toevoegen</button>
          }
        </div>
        @if (!info.googleConfigured && !explain) {
          <p class="smb-note smb-note--calm" role="status"><app-icon name="alert" [size]="15" /><span>Google is nog niet ingesteld</span></p>
        } @else if (!info.googleConfigured) {
          <div class="smb-setup">
            <p>Google is op de server nog niet ingesteld. Geef Google bij het aanmaken van de koppeling dit adres:</p>
            <div class="smb-uri"><code>{{ info.redirectUri }}</code>
              <button [class]="desk ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--tinted'" type="button" (click)="copy(info.redirectUri)"><app-icon name="copy" [size]="14" />Kopiëren</button></div>
          </div>
        }
      </section>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    :host([hidden]) { display: none !important; }
    .smb-skel { padding: 16px; }
    .smb-card { display: grid; gap: 12px; margin: 0 0 16px; padding: 16px; }
    .smb-card--phone { margin: 0 var(--ios-inset, 16px) 16px; border-radius: var(--ios-radius, 22px); background: var(--surface); }
    .smb-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .smb-mark { display: grid; flex: none; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: var(--rose-soft); color: var(--rose-dark); }
    .smb-mark--demo { background: color-mix(in srgb, #8157a3 12%, var(--surface)); color: #6a468a; }
    .smb-id { display: grid; flex: 1; gap: 1px; min-width: 0; }
    .smb-id h2 { margin: 0; overflow: hidden; font-size: 15px; font-weight: 700; letter-spacing: -.01em; text-overflow: ellipsis; white-space: nowrap; }
    .smb-id small { overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .smb-alert { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 10px 12px; border-radius: 12px;
      background: var(--warn-soft); color: var(--warn-ink); font-size: 13px; font-weight: 550; }
    .smb-row { display: grid; grid-template-columns: 128px minmax(0, 1fr); align-items: center; gap: 12px; }
    .smb-row--top { align-items: start; }
    .smb-row--top .smb-label { padding-top: 9px; }
    .smb-label { color: var(--ink-2); font-size: 13px; font-weight: 600; }
    .smb-row app-segmented { justify-self: start; }
    .smb-sign { display: grid; justify-items: start; gap: 8px; min-width: 0; }
    .smb-sign small { color: var(--muted); font-size: 13px; line-height: 1.45; max-width: 560px; }
    .smb-text { width: 100%; max-width: 520px; min-height: 76px; padding: 9px 11px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--surface);
      color: var(--ink); font: inherit; font-size: 14px; line-height: 1.45; resize: vertical; }
    .smb-text:focus { border-color: var(--rose); outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 18%, transparent); }
    .smb-erp { display: flex; align-items: flex-start; gap: 12px; min-width: 0; max-width: 560px; }
    .smb-erp small { padding-top: 5px; color: var(--muted); font-size: 12.5px; line-height: 1.45; }
    .smb-note { display: flex; align-items: flex-start; gap: 8px; margin: 0; color: var(--warn-ink); font-size: 12.5px; line-height: 1.45; }
    .smb-note app-icon { flex: none; margin-top: 1px; color: var(--warn); }
    .smb-note--calm { color: var(--ink-2); }
    .smb-note--calm app-icon { color: var(--muted); }
    .smb-from { display: grid; gap: 6px; min-width: 0; max-width: 560px; padding-top: 2px; }
    .smb-from__list { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
    .smb-from__list button { max-width: 100%; }
    .smb-from__list button span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .smb-from__list button:disabled { opacity: .5; cursor: default; }
    .smb-from small { color: var(--muted); font-size: 12.5px; line-height: 1.45; }
    .smb-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .smb-remove { margin-left: auto; color: var(--danger); }
    .smb-add { gap: 14px; }
    .smb-lead { margin: 0; color: var(--ink-2); font-size: 14px; line-height: 1.45; }
    .smb-actions { display: flex; flex-wrap: wrap; gap: 10px; }
    .smb-setup { display: grid; gap: 8px; padding: 12px 14px; border-radius: 12px; background: var(--surface-2); color: var(--ink-2); font-size: 13px; line-height: 1.45; }
    .smb-setup p { margin: 0; }
    .smb-uri { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
    .smb-uri code { min-width: 0; padding: 6px 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink);
      font-family: var(--mono, ui-monospace, monospace); font-size: 12px; overflow-wrap: anywhere; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .smb-row { grid-template-columns: minmax(0, 1fr); gap: 6px; }
      .smb-row--top .smb-label { padding-top: 0; }
      .smb-row app-segmented { justify-self: stretch; }
      .smb-id h2 { font-size: 16px; }
      .smb-text { max-width: none; font-size: 16px; }
      .smb-remove { margin-left: 0; }
      .smb-note { font-size: 13.5px; }
      .smb-from { max-width: none; padding-top: 0; }
      .smb-from__list { gap: 8px; }
      /* A sender is 44 px to press, like the capsules under it (the kit's full size on a phone, never its small one). */
      .smb-card--phone .smb-from__list .ios-chip { min-height: 44px; }
      .smb-from small { font-size: 13.5px; }
      /* Segments 32 px tall, each 44 px to press; the switch's label is its 44 px (P19). */
      .smb-card--phone app-segmented.ios-seg { height: 38px; }
      :host ::ng-deep .smb-card--phone .ios-seg__opt { position: relative; }
      :host ::ng-deep .smb-card--phone .ios-seg__opt::after { content: ''; position: absolute; inset: -6px 0; }
    }
    .smb-switch { display: grid; flex: none; place-items: center; min-width: 51px; min-height: 44px; margin: -6px 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  `,
})
export class SettingsMailboxes {
  readonly desktop = inject(DesktopViewport);
  /** The mail app's (i): true shows the cards' explanations, false only their states; unset shows them as always. */
  readonly help = input<boolean | null>(null);
  readonly explained = computed(() => this.help() ?? true);
  private readonly api = inject(InboxApi);
  private readonly chat = inject(ChatApi);
  private readonly ui = inject(Ui);
  private readonly host = inject(HostBridge);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly visibilityOptions: SegmentOption[] = [{ id: 'TEAM', label: 'Iedereen' }, { id: 'OWNER', label: 'Alleen ik' }];

  readonly data = signal<InboxMailboxes | null>(null);
  /** Every address the caller may send from, with their own choice ("Mijn afzender"); null until read, and when that failed. */
  readonly senders = signal<ChatSenders | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** The action under way ('connect', 'sync:<id>', …); every button waits while one runs. */
  readonly busy = signal<string | null>(null);
  /** Signature text being edited, per mailbox id; absent means untouched. */
  readonly signatures = signal<Readonly<Record<number, string>>>({});
  /**
   * What the server said to "Nu bijwerken" when it refused with a reason (after failed rounds it waits, says when it
   * tries again by itself, and a second press tries now), per mailbox id, with the last read it was said at: it stands
   * on the card until the mailbox was read again or the button is pressed again.
   */
  readonly syncNotes = signal<Readonly<Record<number, { text: string; lastSyncAt: string | null }>>>({});
  private readonly now = signal(Date.now());
  private version = 0;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const destroyRef = inject(DestroyRef);
    /* Back from Google: the server says how it went in the address; say it once and tidy the address. */
    this.route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((params) => {
      const result = params.get('koppeling');
      if (!result) return;
      if (result === 'ok') this.ui.toast('Mailbox gekoppeld. De mail wordt nu ingelezen.');
      else if (result === 'geweigerd') this.ui.toast('De koppeling is bij Google geweigerd of afgebroken.', 'err');
      else this.ui.toast('De mailbox kon niet worden gekoppeld. Probeer het opnieuw.', 'err');
      void this.router.navigate([], { queryParams: { koppeling: null }, queryParamsHandling: 'merge', replaceUrl: true });
      void this.load();
    });
    /* While older mail is still being read in, the counts move: look again every few seconds until it is done. */
    effect(() => {
      const info = this.data();
      clearTimeout(this.refreshTimer);
      if (!info?.items.some((box) => box.status === 'CONNECTED' && !box.backfillDone)) return;
      untracked(() => { this.refreshTimer = setTimeout(() => void this.load(), 8000); });
    });
    destroyRef.onDestroy(() => clearTimeout(this.refreshTimer));
    void this.load();
  }

  async load(): Promise<void> {
    const version = ++this.version;
    this.loading.set(true);
    try {
      /* The senders are read alongside; when that call fails the cards still show, their addresses without a choice. */
      const [data, senders] = await Promise.all([this.api.mailboxes(), this.chat.senders().catch(() => null)]);
      if (version !== this.version) return;
      this.now.set(Date.now());
      this.data.set(data);
      this.senders.set(senders);
      this.error.set(null);
    } catch (failure: unknown) {
      if (version !== this.version) return;
      this.error.set(messageOf(failure, 'De mailboxen konden niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  hasDemo(info: InboxMailboxes): boolean {
    return info.items.some((box) => box.provider === 'DEMO');
  }

  pill(box: InboxMailbox): { label: string; tone: string } {
    if (box.provider === 'DEMO') return { label: 'Voorbeeld', tone: 'tone-plum' };
    if (box.status === 'NEEDS_RECONNECT') return { label: 'Opnieuw koppelen', tone: 'tone-warn' };
    return { label: 'Verbonden', tone: 'tone-green' };
  }

  /** One line of facts: who connected it, how many conversations, when it was last read. */
  facts(box: InboxMailbox): string {
    const count = `${box.threadCount.toLocaleString('nl-BE')} ${box.threadCount === 1 ? 'gesprek' : 'gesprekken'}`;
    if (box.provider === 'DEMO') return `${count} · verstuurt niets`;
    const owner = box.mine ? null : `van ${box.ownerName}`;
    const read = !box.backfillDone && box.status === 'CONNECTED' ? 'oudere mail wordt nog ingelezen'
      : box.lastSyncAt ? `bijgewerkt ${rowTime(box.lastSyncAt, this.now())}` : null;
    return [owner, count, read].filter(Boolean).join(' · ');
  }

  /** The addresses a mailbox can send from, its own first; an older server names none. */
  identitiesOf(box: InboxMailbox): InboxMailbox['sendAs'] {
    return box.sendAs ?? [];
  }

  /**
   * The address a new message leaves from in this mailbox, as the server decides it: my own choice when it is one of
   * the mailbox's addresses, else Gmail's default, else the mailbox's own. One address is always the pressed one.
   */
  senderOf(box: InboxMailbox): string | null {
    const identities = this.identitiesOf(box);
    const preferred = this.senders()?.preferred?.toLowerCase();
    const mine = preferred ? identities.find((identity) => identity.email.toLowerCase() === preferred) : undefined;
    return (mine ?? identities.find((identity) => identity.isDefault) ?? identities.find((identity) => identity.primary) ?? identities[0])?.email ?? null;
  }

  /** Only an address the server lets the caller send from can be chosen (a mailbox to connect again offers none). */
  canSendFrom(box: InboxMailbox, email: string): boolean {
    return this.senders()?.items.some((sender) => sender.mailboxId === box.id && sender.email.toLowerCase() === email.toLowerCase()) ?? false;
  }

  /** "Mijn afzender": from now on my new messages leave from this address. */
  async setPreferred(email: string): Promise<void> {
    if (this.senders()?.preferred?.toLowerCase() === email.toLowerCase()) return;
    await this.run(`sender:${email}`, async () => {
      await this.chat.setPreferredSender(email);
      this.ui.toast(`Mijn afzender: ${email}`);
    }, 'De afzender kon niet worden bewaard.');
  }

  with(map: Readonly<Record<number, string>>, id: number, value: string): Record<number, string> {
    return { ...map, [id]: value };
  }

  hasEnrosedSender(box: InboxMailbox): boolean {
    return usesEnrosedSignature(box.email) || this.identitiesOf(box).some(sender => usesEnrosedSignature(sender.email));
  }

  signatureOf(box: InboxMailbox): string {
    return this.signatures()[box.id] ?? box.signature ?? '';
  }

  signatureChanged(box: InboxMailbox): boolean {
    const draft = this.signatures()[box.id];
    return draft !== undefined && draft.trim() !== (box.signature ?? '').trim();
  }

  /** Google's own page takes over; inside the native app it opens outside it (Google refuses to sign in inside an app's web view). */
  async connect(): Promise<void> {
    if (this.busy()) return;
    this.busy.set('connect');
    try {
      const { url } = await this.api.startGoogle();
      if (this.host.present) {
        this.host.send({ type: 'openExternal', url });
        this.busy.set(null);
      } else {
        window.location.assign(url);
      }
    } catch (failure: unknown) {
      this.busy.set(null);
      this.ui.toast(messageOf(failure, 'De koppeling met Google kon niet worden gestart.'), 'err');
    }
  }

  async addDemo(): Promise<void> {
    await this.run('demo', async () => {
      await this.api.addDemoMailbox();
      this.ui.toast('Voorbeeldmailbox toegevoegd', 'ok', { label: 'Naar de mail', run: () => void this.router.navigate(['/mail']) });
    }, 'De voorbeeldmailbox kon niet worden toegevoegd.');
  }

  async demoMail(box: InboxMailbox): Promise<void> {
    await this.run(`demo-mail:${box.id}`, async () => {
      await this.api.demoMail(box.id);
      this.ui.toast('Er is een voorbeeldmail binnengekomen', 'ok', { label: 'Naar de mail', run: () => void this.router.navigate(['/mail']) });
    }, 'Dat is niet gelukt.');
  }

  /**
   * "Nu bijwerken". A refusal with a reason (a 409; after failed rounds the server waits, says when it tries by itself,
   * and tries now when pressed once more) is a calm note on the card; anything else is an error toast.
   */
  async sync(box: InboxMailbox): Promise<void> {
    if (this.busy()) return;
    this.syncNotes.update(({ [box.id]: _said, ...rest }) => rest);
    this.busy.set(`sync:${box.id}`);
    try {
      await this.api.syncMailbox(box.id);
      await this.load();
    } catch (failure: unknown) {
      const text = messageOf(failure, 'Bijwerken is niet gelukt.');
      if ((failure as { status?: number } | null)?.status === 409) this.syncNotes.update((notes) => ({ ...notes, [box.id]: { text, lastSyncAt: box.lastSyncAt } }));
      else this.ui.toast(text, 'err');
    } finally {
      this.busy.set(null);
    }
  }

  /** What the server said to the last "Nu bijwerken" on this card, as long as the mailbox was not read since. */
  syncNoteOf(box: InboxMailbox): string | null {
    const note = this.syncNotes()[box.id];
    return note && note.lastSyncAt === box.lastSyncAt ? note.text : null;
  }

  /** A mailbox that may carry the ERP's customer mail: one everyone sees, connected, and the caller connected it. */
  canSendErp(box: InboxMailbox): boolean {
    return box.mine && box.visibility === 'TEAM' && box.status === 'CONNECTED';
  }

  erpWords(box: InboxMailbox): string {
    if (box.erpSender) {
      return box.provider === 'DEMO'
        ? 'Offertes, facturen en bestelmails van het ERP komen hier als gesprek; er vertrekt niets echt en de klant "antwoordt" na een halve minuut.'
        : `Het ERP verstuurt offertes, facturen, annuleringen en bestelmails vanuit ${box.email}. Antwoorden van klanten komen in hetzelfde gesprek.`;
    }
    return box.provider === 'DEMO'
      ? 'Laat het ERP zijn klantmail via deze voorbeeldmailbox versturen om te zien hoe dat in Mail staat.'
      : 'Laat het ERP offertes en facturen vanuit deze mailbox versturen, zodat het antwoord van de klant in hetzelfde gesprek komt.';
  }

  async setErpSender(box: InboxMailbox, input: HTMLInputElement): Promise<void> {
    const on = input.checked;
    if (box.erpSender === on) return;
    await this.run(`erp:${box.id}`, async () => {
      try {
        await this.api.updateMailbox(box.id, { erpSender: on });
      } catch (failure: unknown) {
        /* The bound value did not change, so nothing else puts the switch back. */
        input.checked = !on;
        throw failure;
      }
      this.ui.toast(on ? `Offertes en facturen vertrekken voortaan vanuit ${box.email}` : 'Offertes en facturen vertrekken weer zoals vroeger');
    }, 'Dat kon niet worden gewijzigd.');
  }

  /** The server lets no private mailbox send the ERP's customer mail and switches that off by itself: said before it happens. */
  async setVisibility(box: InboxMailbox, visibility: 'TEAM' | 'OWNER'): Promise<void> {
    if (this.busy() || box.visibility === visibility) return;
    const save = () => this.run(`visibility:${box.id}`, () => this.api.updateMailbox(box.id, { visibility }), 'Dat kon niet worden gewijzigd.');
    if (visibility === 'OWNER' && box.erpSender) {
      this.ui.confirm({
        title: 'Mailbox alleen voor jou',
        message: `Offertes en facturen vertrekken dan niet meer vanuit <b>${escapeHtml(box.email)}</b>. Die schakelaar gaat uit en blijft uit.`,
        confirmLabel: 'Alleen ik',
      }, () => void save());
      return;
    }
    await save();
  }

  async saveSignature(box: InboxMailbox): Promise<void> {
    const text = (this.signatures()[box.id] ?? '').trim();
    await this.run(`signature:${box.id}`, async () => {
      await this.api.updateMailbox(box.id, { signature: text || null });
      const { [box.id]: _saved, ...rest } = this.signatures();
      this.signatures.set(rest);
      this.ui.toast('Handtekening opgeslagen');
    }, 'De handtekening kon niet worden opgeslagen.');
  }

  remove(box: InboxMailbox): void {
    const demo = box.provider === 'DEMO';
    this.ui.confirm(
      {
        title: demo ? 'Voorbeeldmailbox weghalen' : 'Mailbox ontkoppelen',
        message: demo ? 'De voorbeeldgesprekken verdwijnen uit de chats.'
          : `De gesprekken van <b>${escapeHtml(box.email)}</b> verdwijnen uit de ERP. In Gmail blijft alles staan.`,
        confirmLabel: demo ? 'Weghalen' : 'Ontkoppelen', danger: true,
      },
      () => void this.run(`remove:${box.id}`, () => this.api.removeMailbox(box.id), 'Ontkoppelen is niet gelukt.'),
    );
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.ui.toast('Gekopieerd');
    } catch {
      this.ui.toast('Kopiëren is niet gelukt; selecteer het adres met de hand.', 'err');
    }
  }

  private async run(key: string, action: () => Promise<unknown>, fallback: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(key);
    try {
      await action();
      await this.load();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, fallback), 'err');
    } finally {
      this.busy.set(null);
    }
  }
}
