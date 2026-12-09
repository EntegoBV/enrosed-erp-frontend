import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ChatApi, type AiSettings } from '../../core/api/chat-api';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { AppInstall } from '../../core/platform/app-install';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { TEMPLATE_TOPICS } from './crm-model';
import { MailPush, type MailPushPrefs } from './mail-push';
import { MailStore } from './mail-store';

const CARD_STYLES = `
  :host { display: block; min-width: 0; }
  .cas-card { display: grid; gap: 4px; margin: 0 0 16px; padding: 8px 16px; }
  .cas-card--phone { margin: 0 var(--ios-inset, 16px) 16px; border-radius: var(--ios-radius, 22px); background: var(--surface); }
  .cas-row { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 60px; padding: 6px 0; }
  .cas-row + .cas-row, .cas-sub + .cas-row, .cas-steps + .cas-row { border-top: 1px solid var(--line); }
  .cas-mark { display: grid; flex: none; place-items: center; width: 36px; height: 36px; border-radius: 10px; background: var(--rose-soft); color: var(--rose-dark); }
  .cas-text { display: grid; flex: 1; gap: 2px; min-width: 0; }
  .cas-text b { font-size: 14.5px; font-weight: 650; }
  .cas-text small { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
  .cas-steps { display: grid; gap: 6px; margin: 0 0 10px 48px; padding: 0 0 0 18px; color: var(--ink-2); font-size: 13.5px; line-height: 1.45; }
  .cas-steps app-icon { display: inline-block; margin: 0 2px; vertical-align: -3px; color: var(--rose-dark); }
  .cas-sub { display: grid; gap: 12px; margin: 0 0 12px 48px; }
  .cas-sub app-segmented { justify-self: start; }
  .cas-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; color: var(--ink-2); font-size: 13.5px; font-weight: 600; }
  .cas-test { justify-self: start; }
  /* A switch in a row is held by a label of its own: 44 px to press around the 51 x 31 switch. */
  .cas-switch { display: grid; flex: none; place-items: center; min-width: 51px; min-height: 44px; margin: -6px 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
    .cas-text b { font-size: 16px; }
    .cas-text small { font-size: 13.5px; }
    .cas-steps { margin-left: 0; font-size: 15px; }
    .cas-sub { margin-left: 0; }
    .cas-sub app-segmented { justify-self: stretch; }
    .cas-line { min-height: 44px; font-size: 16px; }
    .cas-test { justify-self: stretch; min-height: 44px; }
    /* Segments 32 px tall, each 44 px to press (P19). */
    .cas-sub app-segmented.ios-seg { height: 38px; }
    :host ::ng-deep .cas-sub .ios-seg__opt { position: relative; }
    :host ::ng-deep .cas-sub .ios-seg__opt::after { content: ''; position: absolute; inset: -6px 0; }
  }
`;

/**
 * "Deze app" in the settings: putting the CRM on this device as an app of its own, and its notifications here.
 * Emre, 2026-12-07: "als aparte web app kunnen toevoegen op android en ios, met meldingen voor mail".
 *
 * Installing: Android and a desk Chrome or Edge get a button (the browser's own question); an iPhone gets the three
 * steps of Safari's Deel menu, since iOS lets nobody ask. Notifications: one switch for this device, then what it
 * wants to hear (every mail, only relations, none; tasks at their hour and the ones a colleague gives; the weekday
 * morning overview) and a test banner. On an iPhone the switch only works inside the app on the Home Screen, and
 * the row says so. Everything here is this device's own; what the whole team shares (Claude) has its own block.
 * On a phone the rows say only their state ('Aan', 'Geweigerd'); the settings' (i) shows the sentences (`help`).
 */
@Component({
  selector: 'app-crm-app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Segmented],
  template: `
    @let desk = desktop.active();
    @let explain = explained();
    <section [class]="desk ? 'wk-card cas-card' : 'cas-card cas-card--phone'" aria-label="Deze app">
      <div class="cas-row">
        <span class="cas-mark" aria-hidden="true"><app-icon name="download" [size]="18" /></span>
        <span class="cas-text"><b>App op dit toestel</b>
          @if (explain) { <small>{{ installWords() }}</small> } @else if (installState(); as state) { <small>{{ state }}</small> }</span>
        @if (install.installed()) { <span class="wk-pill tone-green">Geïnstalleerd</span> }
        @else if (install.canAsk()) { <button [class]="desk ? 'wk-btn wk-btn--primary wk-btn--sm' : 'ios-capsule ios-capsule--accent'" type="button" (click)="askInstall()">Installeren</button> }
      </div>
      @if (explain && !install.installed() && !install.canAsk()) {
        <ol class="cas-steps">
          @switch (install.platform()) {
            @case ('ios') {
              <li>Open deze pagina in Safari en tik op <app-icon name="share" [size]="16" /> Deel.</li>
              <li>Kies “Zet op beginscherm”.</li>
              <li>Open de CRM daarna vanaf het beginscherm.</li>
            }
            @case ('android') {
              <li>Open het menu <b>⋮</b> van Chrome.</li>
              <li>Kies “App installeren” of “Toevoegen aan startscherm”.</li>
            }
            @default {
              <li>In Chrome of Edge: klik op het installatie-icoon rechts in de adresbalk.</li>
              <li>In Safari op een Mac: Archief › Zet in Dock.</li>
            }
          }
        </ol>
      }
      <div class="cas-row">
        <span class="cas-mark" aria-hidden="true"><app-icon name="bell" [size]="18" /></span>
        <span class="cas-text"><b id="cas-push">Meldingen op dit toestel</b><small id="cas-push-words">{{ explain ? pushWords() : pushState() }}</small></span>
        <label class="cas-switch">
          <input class="ios-switch" type="checkbox" role="switch" [checked]="push.enabled()" [disabled]="push.busy() || !push.supported()" aria-labelledby="cas-push"
                 aria-describedby="cas-push-words" (change)="togglePush($any($event.target))" /></label>
      </div>
      @if (push.enabled()) {
        <div class="cas-sub">
          <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Welke mail meldt zich" [options]="mailOptions" [value]="push.prefs().mail" (changed)="setMail($any($event))" />
          <label class="cas-line"><span id="cas-tasks">Taken op hun uur</span>
            <input class="ios-switch" type="checkbox" role="switch" [checked]="push.prefs().tasks" aria-labelledby="cas-tasks" (change)="setTasks($any($event.target).checked)" /></label>
          <label class="cas-line"><span id="cas-digest">Ochtendoverzicht op werkdagen, 08:00</span>
            <input class="ios-switch" type="checkbox" role="switch" [checked]="push.prefs().digest" aria-labelledby="cas-digest" (change)="setDigest($any($event.target).checked)" /></label>
          <button [class]="desk ? 'wk-btn wk-btn--sm cas-test' : 'ios-capsule ios-capsule--tinted cas-test'" type="button" [disabled]="testing()" (click)="test()">Testmelding sturen</button>
        </div>
      }
    </section>
  `,
  styles: CARD_STYLES,
})
export class CrmAppSettings {
  readonly desktop = inject(DesktopViewport);
  readonly install = inject(AppInstall);
  readonly push = inject(MailPush);
  private readonly ui = inject(Ui);

  /** The settings' (i): true shows this card's sentences, false only its states; unset (a desk) shows them as always. */
  readonly help = input<boolean | null>(null);
  readonly explained = computed(() => this.help() ?? true);

  readonly mailOptions: SegmentOption[] = [{ id: 'all', label: 'Alle mail' }, { id: 'known', label: 'Alleen relaties' }, { id: 'off', label: 'Geen mail' }];
  readonly testing = signal(false);

  readonly installWords = computed(() => {
    if (this.install.installed()) return 'Je gebruikt de CRM als app.';
    if (this.install.canAsk()) return 'Een eigen icoon en venster, los van de browser.';
    return this.install.platform() === 'ios' ? 'Zet de CRM op het beginscherm van je iPhone.' : 'Zet de CRM als app op dit toestel.';
  });

  /** The install row's state in a word or two, when neither the pill nor the button says it. */
  readonly installState = computed(() => (this.install.installed() || this.install.canAsk() ? null : 'Niet geïnstalleerd'));

  /** The notifications' state in a word or two; the sentence behind it is pushWords, under the (i). */
  readonly pushState = computed(() => {
    if (this.push.hosted()) return 'Via de app';
    if (!this.push.supported()) return this.install.platform() === 'ios' && !this.install.installed() ? 'Alleen als app' : 'Niet mogelijk';
    if (this.push.permission() === 'denied') return 'Geweigerd';
    return this.push.enabled() ? 'Aan' : 'Uit';
  });

  readonly pushWords = computed(() => {
    if (this.push.hosted()) return 'In de iPhone-app van Enrosed komen meldingen via de app op het beginscherm.';
    if (!this.push.supported()) {
      return this.install.platform() === 'ios' && !this.install.installed()
        ? 'Op een iPhone kan dit alleen in de app op het beginscherm.'
        : 'Deze browser kan geen meldingen tonen.';
    }
    if (this.push.permission() === 'denied') return 'Geweigerd. Zet meldingen voor deze app aan bij de instellingen van het toestel.';
    return this.push.enabled() ? 'Aan' : 'Uit';
  });

  constructor() {
    this.install.listen();
    void this.push.init();
  }

  async askInstall(): Promise<void> {
    if (await this.install.ask()) this.ui.toast('De CRM staat op dit toestel');
  }

  async togglePush(box: HTMLInputElement): Promise<void> {
    if (box.checked) {
      const refused = await this.push.enable();
      if (refused) {
        box.checked = false;
        this.ui.toast(refused, 'err');
      } else {
        this.ui.toast('Meldingen staan aan op dit toestel');
      }
    } else {
      try {
        await this.push.disable();
      } catch (failure: unknown) {
        box.checked = true;
        this.ui.toast(messageOf(failure, 'Uitzetten is niet gelukt.'), 'err');
      }
    }
  }

  setMail(mail: MailPushPrefs['mail']): void {
    void this.savePrefs({ ...this.push.prefs(), mail });
  }

  setTasks(tasks: boolean): void {
    void this.savePrefs({ ...this.push.prefs(), tasks });
  }

  setDigest(digest: boolean): void {
    void this.savePrefs({ ...this.push.prefs(), digest });
  }

  private async savePrefs(prefs: MailPushPrefs): Promise<void> {
    try {
      await this.push.setPrefs(prefs);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De keuze kon niet worden bewaard.'), 'err');
    }
  }

  async test(): Promise<void> {
    if (this.testing()) return;
    this.testing.set(true);
    try {
      await this.push.test();
      this.ui.toast('Testmelding verstuurd');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'De testmelding kon niet worden verstuurd.'), 'err');
    } finally {
      this.testing.set(false);
    }
  }
}

/**
 * "Claude" in the settings: what the whole team shares, not this device's own. First whether the AI help is there at
 * all (the server holds the key; nothing to set here). Then the team's switch for the automatic reading (round 7;
 * Emre: "jij mag nieuwe inkomende mails zelf analyseren"): each new mail from a person is read once by the fast
 * model, which gives its language, one Dutch line and, when it is sure, the relation it belongs to. Nothing is ever
 * sent or handled by itself. The line under the switch says how many mails were read today. On a phone the
 * explanations wait behind the settings' (i) (`help`); the count of today stays.
 */
@Component({
  selector: 'app-crm-ai-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @let explain = explained();
    <section [class]="desktop.active() ? 'wk-card cas-card' : 'cas-card cas-card--phone'" aria-label="Claude">
      <div class="cas-row">
        <span class="cas-mark" aria-hidden="true"><app-icon name="auto" [size]="18" /></span>
        <span class="cas-text"><b>AI-hulp</b>@if (explain) { <small>{{ helpWords() }}</small> }</span>
        <span [class]="'wk-pill ' + (available() ? 'tone-green' : 'tone-grey')">{{ available() ? 'Aan' : 'Uit' }}</span>
      </div>
      @if (settings(); as current) {
        @if (current.available) {
          <div class="cas-row">
            <span class="cas-mark" aria-hidden="true"><app-icon name="mail" [size]="18" /></span>
            <span class="cas-text"><b id="cas-auto">Claude leest nieuwe mail</b>
              @if (explain ? autoWords(current) : todayWords(current); as words) { <small id="cas-auto-words">{{ words }}</small> }</span>
            <label class="cas-switch">
              <input class="ios-switch" type="checkbox" role="switch" [checked]="current.auto" [disabled]="saving()" aria-labelledby="cas-auto" aria-describedby="cas-auto-words"
                     (change)="setAuto($any($event.target))" /></label>
          </div>
        }
      }
    </section>
  `,
  styles: CARD_STYLES,
})
export class CrmAiSettings {
  readonly desktop = inject(DesktopViewport);
  private readonly chat = inject(ChatApi);
  private readonly store = inject(MailStore);
  private readonly ui = inject(Ui);

  /** The settings' (i): true shows this card's sentences, false only its states; unset (a desk) shows them as always. */
  readonly help = input<boolean | null>(null);
  readonly explained = computed(() => this.help() ?? true);

  /** The team's choice with today's count; null until read (the first row then goes by the summary). */
  readonly settings = signal<AiSettings | null>(null);
  readonly saving = signal(false);

  /** Whether the server holds a key for Claude: only then do the AI buttons show anywhere. */
  readonly available = computed(() => this.settings()?.available ?? this.store.summary()?.aiAvailable === true);
  readonly helpWords = computed(() => (this.available()
    ? 'Vertalen, een conceptantwoord, samenvatten en een briefing. Er wordt niets vanzelf verstuurd.'
    : 'Nog niet ingesteld: de sleutel van Anthropic staat nog niet op de server.'));

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.settings.set(await this.chat.aiSettings());
    } catch { /* the first row still says whether the help is there; the switch stays away */ }
  }

  /** Whose choice it is and what the reading gives; while it is on, also how many mails it read today. */
  autoWords(current: AiSettings): string {
    const what = 'Voor het hele team: per mail de taal, één regel in het Nederlands en de relatie.';
    if (!current.auto) return what;
    const full = current.autoDailyMax > 0 && current.autoToday >= current.autoDailyMax;
    return `${what} Vandaag ${current.autoToday} gelezen${full ? ', het maximum voor een dag' : ''}.`;
  }

  /** Without the (i): only what the reading did today, while it is on. */
  todayWords(current: AiSettings): string | null {
    if (!current.auto) return null;
    const full = current.autoDailyMax > 0 && current.autoToday >= current.autoDailyMax;
    return `Vandaag ${current.autoToday} gelezen${full ? ' · maximum' : ''}`;
  }

  async setAuto(box: HTMLInputElement): Promise<void> {
    const auto = box.checked;
    this.saving.set(true);
    try {
      this.settings.set(await this.chat.setAiSettings({ auto }));
    } catch (failure: unknown) {
      box.checked = !auto;
      this.ui.toast(messageOf(failure, 'De keuze kon niet worden bewaard.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}

/**
 * Sjablonen: the answers the team sends often. One Dutch text per answer (round 7; Emre: "die sjablonen met al die
 * talen lijst is ook raar"): used in a chat it is put in the other side's language by the server, which keeps each
 * translation until the text changes. A chat offers the ones about its topic first and fills in {naam}, {bedrijf},
 * {nummer} and {ik}. One list; a row opens its form.
 */
@Component({
  selector: 'app-crm-templates',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Sheet, Skeleton, LoadError],
  template: `
    @let desk = desktop.active();
    <section [class]="desk ? 'wk-card cas-card ctp' : 'cas-card cas-card--phone ctp'" aria-label="Sjablonen">
      @if (error(); as message) {
        <app-load-error title="De sjablonen konden niet worden geladen" [message]="message" [busy]="loading()" (retry)="load()" />
      } @else if (!items()) {
        <app-skeleton kind="lines" [rows]="4" />
      } @else {
        <ul class="ctp-list">
          @for (item of list(); track item.id) {
            <li><button class="ctp-row" type="button" aria-haspopup="dialog" (click)="edit(item)">
              <span class="ctp-row__text"><b>{{ item.title }}</b><small>{{ firstLine(item) }}</small></span>
              @if (topicLabel(item); as topic) { <span class="wk-pill tone-grey">{{ topic }}</span> }
              <app-icon name="chevron-right" [size]="15" />
            </button></li>
          }
          <li><button class="ctp-row ctp-row--add" type="button" aria-haspopup="dialog" (click)="add()"><app-icon name="plus" [size]="16" />Nieuw sjabloon</button></li>
        </ul>
      }
    </section>

    @if (form(); as open) {
      <app-sheet [title]="open.id === null ? 'Nieuw sjabloon' : 'Sjabloon'" [variant]="desk ? 'default' : 'ios'" (closed)="form.set(null)">
        <div body class="ctp-form">
          <label class="ctp-field"><span>Naam</span>
            <input class="ctp-input" type="text" maxlength="120" autocomplete="off" [value]="open.title" (input)="patch({ title: $any($event.target).value })" /></label>
          <label class="ctp-field"><span>Voor</span>
            <select class="ctp-input" (change)="patch({ topic: $any($event.target).value || null })">
              <option value="" [selected]="!open.topic">Elke mail</option>
              @for (option of topics; track option.id) { <option [value]="option.id" [selected]="open.topic === option.id">{{ option.label }}</option> }
            </select></label>
          <label class="ctp-field"><span>Tekst</span>
            <textarea class="ctp-input ctp-text" rows="9" maxlength="10000" [value]="open.body" (input)="patch({ body: $any($event.target).value })"></textarea></label>
          <p class="ctp-hint">Schrijf in het Nederlands: in een chat komt de tekst in de taal van de ander.
            Vult zichzelf in: {{ '{' }}naam{{ '}' }}, {{ '{' }}bedrijf{{ '}' }}, {{ '{' }}nummer{{ '}' }} en {{ '{' }}ik{{ '}' }}.</p>
        </div>
        <div foot class="ctp-foot">
          @if (open.id !== null) { <button class="btn ctp-remove" type="button" [disabled]="saving()" (click)="remove(open.id)">Verwijderen</button> }
          <button class="btn" type="button" [disabled]="saving()" (click)="form.set(null)">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="!open.title.trim() || !open.body.trim() || saving()" (click)="save()">Bewaren</button>
        </div>
      </app-sheet>
    }
  `,
  styles: CARD_STYLES + `
    .ctp { padding-top: 6px; padding-bottom: 6px; }
    .ctp-list { display: grid; margin: 0; padding: 0; list-style: none; }
    .ctp-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: none; color: var(--ink);
      font: inherit; text-align: left; cursor: pointer; }
    li:first-child .ctp-row { border-top: 0; }
    .ctp-row app-icon { flex: none; color: var(--muted-2); }
    .ctp-row__text { display: grid; flex: 1; gap: 2px; min-width: 0; }
    .ctp-row__text b { overflow: hidden; font-size: 14px; font-weight: 640; text-overflow: ellipsis; white-space: nowrap; }
    .ctp-row__text small { overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .ctp-row:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; border-radius: 6px; }
    .ctp-row--add { min-height: 46px; color: var(--rose-dark); font-size: 13.5px; font-weight: 650; }
    .ctp-row--add app-icon { color: inherit; }
    .ctp-form { display: grid; gap: 12px; min-width: 0; }
    .ctp-field { display: grid; gap: 6px; min-width: 0; }
    .ctp-field > span { color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .ctp-input { width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--surface); color: var(--ink); font: inherit;
      font-size: 14.5px; outline: none; }
    .ctp-text { height: auto; min-height: 190px; padding: 10px 12px; line-height: 1.5; resize: vertical; }
    .ctp-input:focus { border-color: var(--rose); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 16%, transparent); }
    .ctp-hint { margin: 0; color: var(--muted); font-size: 12.5px; line-height: 1.45; }
    .ctp-foot { display: flex; justify-content: flex-end; gap: 10px; width: 100%; }
    .ctp-remove { margin-right: auto; color: var(--danger); }
    @media (hover: hover) { .ctp-row:hover b { color: var(--rose-dark); } .ctp-row--add:hover { text-decoration: underline; text-underline-offset: 3px; } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .ctp-row { min-height: 60px; }
      .ctp-row__text b { font-size: 16px; }
      .ctp-row__text small { font-size: 13.5px; }
      .ctp-row--add { min-height: 52px; font-size: 16px; }
      /* The phone sheet's body has no side room of its own (the kit's iOS sheet): the form brings it. */
      .ctp-form { padding: 0 var(--ios-inset, 16px); }
      .ctp-input { height: 46px; font-size: 16px; }
      .ctp-text { height: auto; }
      .ctp-hint { font-size: 13.5px; }
      .ctp-foot .btn { flex: 1; min-height: 48px; }
      .ctp-remove { flex: 0 1 auto !important; }
    }
  `,
})
export class CrmTemplates {
  readonly desktop = inject(DesktopViewport);
  private readonly crm = inject(CrmApi);
  private readonly store = inject(MailStore);
  private readonly ui = inject(Ui);

  readonly topics = TEMPLATE_TOPICS;
  readonly items = signal<CrmTemplate[] | null>(null);
  readonly list = computed(() => this.items() ?? []);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly form = signal<{ id: number | null; title: string; topic: string | null; body: string } | null>(null);
  readonly saving = signal(false);

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await this.crm.templates());
      this.error.set(null);
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'De sjablonen konden niet worden geladen.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** The first line that says something: the greeting ("Beste {naam},") is the same in every template. */
  firstLine(item: CrmTemplate): string {
    return item.body.split('\n').map((line) => line.trim()).filter((line) => line && !/^\S+ \{naam\},$/.test(line))[0] ?? '';
  }

  topicLabel(item: CrmTemplate): string | null {
    return TEMPLATE_TOPICS.find((entry) => entry.id === item.topic)?.label ?? null;
  }

  add(): void {
    this.form.set({ id: null, title: '', topic: null, body: '' });
  }

  edit(item: CrmTemplate): void {
    this.form.set({ id: item.id, title: item.title, topic: item.topic, body: item.body });
  }

  patch(change: Partial<{ title: string; topic: string | null; body: string }>): void {
    const form = this.form();
    if (form) this.form.set({ ...form, ...change });
  }

  async save(): Promise<void> {
    const form = this.form();
    if (!form || this.saving()) return;
    this.saving.set(true);
    try {
      const input = { title: form.title, topic: form.topic, body: form.body };
      if (form.id === null) await this.crm.addTemplate(input);
      else await this.crm.changeTemplate(form.id, input);
      this.form.set(null);
      await this.load();
      void this.store.loadTemplates(true);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het sjabloon kon niet worden bewaard.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(id: number): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      await this.crm.removeTemplate(id);
      this.form.set(null);
      await this.load();
      void this.store.loadTemplates(true);
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Het sjabloon kon niet worden verwijderd.'), 'err');
    } finally {
      this.saving.set(false);
    }
  }
}
