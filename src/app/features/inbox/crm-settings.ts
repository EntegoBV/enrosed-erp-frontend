import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input, signal } from '@angular/core';
import { ChatApi, type AiSettings } from '../../core/api/chat-api';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { AppInstall } from '../../core/platform/app-install';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui, escapeHtml } from '../../shared/ui';
import { TEMPLATE_TOPICS } from './crm-model';
import { MailLayout } from './mail-layout';
import { MailPrefs } from './mail-prefs';
import { MailPush, type MailPushPrefs } from './mail-push';
import { MailStore } from './mail-store';
import { MailIcon } from './ui/mail-icon';

/** The way to the keyboard's send: a Mac says ⌘, the rest Ctrl. */
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/*
 * The three cards of Instellingen. Their shared rules (ms-card, ms-row, ms-mark, ms-text, ms-switch, ms-pill, ms-sub,
 * ms-line, ms-steps) are written once, in CrmAppSettings' styles below (the three cards always stand together inside
 * app-mail-settings; mail-settings.ts carries the page, its head, its columns and the kit's pieces in it). Glyphs are the
 * mail app's own (app-mail-icon); the share glyph of Safari's Deel menu, which the mail set has not, is drawn inline.
 */

/**
 * "Deze app" in the settings: this device's own. The app on the home screen (Emre, 2026-12-07: "als aparte web app
 * kunnen toevoegen op android en ios, met meldingen voor mail"): Android and a desk Chrome or Edge get a button (the
 * browser's own question); an iPhone gets the three steps of Safari's Deel menu, since iOS lets nobody ask.
 * Notifications: one switch for this device, then what it wants to hear (every mail, only relations, none; tasks at
 * their hour; the weekday morning overview) and a test banner. On an iPhone the switch only works inside the app on the
 * Home Screen, and the row says so.
 * Round 9 (web-architecture 8.6): "Enter verstuurt" (decision 8; only with a pointer, where Enter can send; off by
 * default since the release check, M4) and the chat's background, patroon or effen (decision 19), both MailPrefs: per
 * user on this device, at once.
 * The rows say their state; the settings' (i) shows the sentences (`help`).
 */
@Component({
  selector: 'app-crm-app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, Segmented],
  template: `
    @let desk = desktop.active();
    @let explain = explained();
    <div class="ms-card" role="group" aria-label="Deze app">
      <div class="ms-row">
        <span class="ms-mark" aria-hidden="true"><app-mail-icon name="download" /></span>
        <span class="ms-text"><b>App op dit toestel</b>
          @if (explain) { <small>{{ installWords() }}</small> } @else if (installState(); as state) { <small>{{ state }}</small> }</span>
        @if (install.installed()) { <span class="ms-pill is-on">Geïnstalleerd</span> }
        @else if (install.canAsk()) { <button class="mu-btn mu-btn--accent" type="button" (click)="askInstall()">Installeren</button> }
      </div>
      @if ((explain || install.platform() === 'ios') && !install.installed() && !install.canAsk() && !push.hosted()) {
        <ol class="ms-steps">
          @switch (install.platform()) {
            @case ('ios') {
              <li>Open deze pagina in Safari en tik op
                <app-mail-icon name="share" [size]="16" />
                Deel.</li>
              <li>Kies “Zet op beginscherm”.</li>
              <li>Open Enrosed Mail vanaf het beginscherm en meld je aan.</li>
              <li>Ga naar Instellingen, zet ‘Meldingen op dit toestel’ aan en kies ‘Sta toe’.</li>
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
      <div class="ms-row">
        <span class="ms-mark" aria-hidden="true"><app-mail-icon name="bell" /></span>
        <span class="ms-text"><b id="ms-push">Meldingen op dit toestel</b><small id="ms-push-words">{{ explain ? pushWords() : pushState() }}</small></span>
        <label class="ms-switch">
          <input class="ios-switch" type="checkbox" role="switch" [checked]="push.enabled()" [disabled]="push.busy() || !push.supported()" aria-labelledby="ms-push"
                 aria-describedby="ms-push-words" (change)="togglePush($any($event.target))" /></label>
      </div>
      @if (push.syncProblem() && push.enabled()) {
        <div class="ms-sub" role="status">
          <span>De mailserver heeft de aanmelding nog niet bevestigd.</span>
          <button type="button" class="mu-btn" [disabled]="push.busy()" (click)="push.repair()">Opnieuw verbinden</button>
        </div>
      }
      @if (push.enabled()) {
        <div class="ms-sub">
          <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Welke mail meldt zich" [options]="mailOptions" [value]="push.prefs().mail" (changed)="setMail($any($event))" />
          <label class="ms-line"><span id="ms-preview">Afzender en mailtekst tonen in meldingen</span>
            <input class="ios-switch" type="checkbox" role="switch" [checked]="push.prefs().preview" aria-labelledby="ms-preview" (change)="setPreview($any($event.target).checked)" /></label>
          <label class="ms-line"><span id="ms-tasks">Taken op hun uur</span>
            <input class="ios-switch" type="checkbox" role="switch" [checked]="push.prefs().tasks" aria-labelledby="ms-tasks" (change)="setTasks($any($event.target).checked)" /></label>
          <label class="ms-line"><span id="ms-digest">Ochtendoverzicht op werkdagen, 08:00</span>
            <input class="ios-switch" type="checkbox" role="switch" [checked]="push.prefs().digest" aria-labelledby="ms-digest" (change)="setDigest($any($event.target).checked)" /></label>
          <button class="mu-btn" type="button" [disabled]="testing()" (click)="test()">Testmelding sturen</button>
        </div>
      }
      @if (layout.pointer()) {
        <!-- Only where Enter can send: with a mouse or a trackpad (decision 8). -->
        <div class="ms-row">
          <span class="ms-mark" aria-hidden="true"><app-mail-icon name="send" /></span>
          <span class="ms-text"><b id="ms-enter">Enter verstuurt</b>@if (explain) { <small id="ms-enter-words">{{ enterWords }}</small> }</span>
          <label class="ms-switch">
            <input class="ios-switch" type="checkbox" role="switch" [checked]="prefs.enterSends()" aria-labelledby="ms-enter"
                   [attr.aria-describedby]="explain ? 'ms-enter-words' : null" (change)="prefs.setEnterSends($any($event.target).checked)" /></label>
        </div>
      }
      <div class="ms-row">
        <span class="ms-mark" aria-hidden="true"><app-mail-icon name="image" /></span>
        <span class="ms-text"><b>Achtergrond</b>@if (explain) { <small>Rozenblaadjes achter de chats, of effen.</small> }</span>
        <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Achtergrond" [options]="wallOptions" [value]="prefs.wallpaper()" (changed)="setWallpaper($any($event))" />
      </div>
    </div>
  `,
  /* The rules of the three cards of Instellingen, once (this card is always there with the others; encapsulation off,
     under app-mail-settings, ms-t while not on a desk): white, radius 16, a hairline edge on a desk as the ERP's mailbox
     cards have; rows of 56 (60 on touch) with a 32 mark, the words body and meta, a 44 px label around each switch. */
  styles: `
    app-mail-settings .ms-card{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;padding:0 16px;border-radius:var(--em-r-card);background:var(--em-c-surface)}
    app-mail-settings:not(.ms-t) .ms-card{border:1px solid var(--em-c-hairline)}
    app-mail-settings .ms-row{display:flex;align-items:center;gap:12px;min-width:0;min-height:56px;padding:8px 0}
    app-mail-settings.ms-t .ms-row{min-height:60px}
    app-mail-settings :is(.ms-row,.ms-sub,.ms-steps)+.ms-row{border-top:1px solid var(--em-c-hairline)}
    app-mail-settings .ms-mark{display:grid;flex:none;place-items:center;width:32px;height:32px;border-radius:var(--em-r-tile);background:var(--em-c-neutral-soft);color:var(--em-c-ink2)}
    app-mail-settings .ms-mark .mi{width:18px;height:18px}
    app-mail-settings .ms-text{display:grid;flex:1;gap:2px;min-width:0}
    app-mail-settings .ms-text b{font:400 var(--em-fs-body)/var(--em-lh-body) var(--em-font)}
    app-mail-settings .ms-text small{color:var(--em-c-muted);font:400 var(--em-fs-meta)/var(--em-lh-meta) var(--em-font)}
    app-mail-settings .ms-switch{display:grid;flex:none;place-items:center;min-width:51px;min-height:44px;margin:-6px 0;cursor:pointer}
    app-mail-settings .ms-pill{flex:none;padding:0 8px;border-radius:var(--em-r-capsule);background:var(--em-c-neutral-soft);color:var(--em-c-ink2);font:600 var(--em-fs-caption)/24px var(--em-font);white-space:nowrap}
    app-mail-settings .ms-pill.is-on{background:var(--em-c-accent-soft);color:var(--em-c-accent-deep)}
    app-mail-settings .ms-sub{display:grid;gap:4px;padding:0 0 12px 44px}
    app-mail-settings .ms-sub>:not(.ms-line){justify-self:start}
    app-mail-settings .ms-line{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;font-size:var(--em-fs-sub);line-height:var(--em-lh-sub);cursor:pointer}
    app-mail-settings .ms-steps{display:grid;gap:6px;margin:0;padding:0 0 12px 62px;color:var(--em-c-ink2);font-size:var(--em-fs-sub);line-height:var(--em-lh-sub)}
    app-mail-settings .ms-steps .mi{display:inline-block;margin:0 2px;vertical-align:-3px;color:var(--em-c-accent-deep)}
    app-mail-settings.ms-t .ms-sub{padding-left:0}
    app-mail-settings.ms-t .ms-sub>*{justify-self:stretch}
    app-mail-settings.ms-t .ms-steps{padding-left:20px}
  `,
})
export class CrmAppSettings {
  readonly desktop = inject(DesktopViewport);
  readonly layout = inject(MailLayout);
  readonly prefs = inject(MailPrefs);
  readonly install = inject(AppInstall);
  readonly push = inject(MailPush);
  private readonly ui = inject(Ui);

  /** The settings' (i): true shows this card's sentences, false only its states. */
  readonly help = input<boolean | null>(null);
  readonly explained = computed(() => this.help() ?? false);

  readonly mailOptions: SegmentOption[] = [{ id: 'all', label: 'Alle mail' }, { id: 'known', label: 'Alleen relaties' }, { id: 'off', label: 'Geen mail' }];
  readonly wallOptions: SegmentOption[] = [{ id: 'pattern', label: 'Patroon' }, { id: 'plain', label: 'Effen' }];
  /** Under the (i): the keys of both states (off, the default, is how the mail app wrote before round 9). */
  readonly enterWords = `Uit: Enter is een nieuwe regel, ${MAC ? '⌘' : 'Ctrl'}+Enter verstuurt. Aan: Enter verstuurt, Shift+Enter is een nieuwe regel.`;
  readonly testing = signal(false);

  readonly installWords = computed(() => {
    if (this.install.installed()) return 'Je gebruikt Enrosed Mail als app.';
    if (this.install.canAsk()) return 'Een eigen icoon en venster, los van de browser.';
    return this.install.platform() === 'ios' ? 'Zet Enrosed Mail op het beginscherm van je iPhone.' : 'Zet Enrosed Mail als app op dit toestel.';
  });

  /** The install row's state in a word or two, when neither the pill nor the button says it. */
  readonly installState = computed(() => (this.install.installed() || this.install.canAsk() ? null : 'Niet geïnstalleerd'));

  /** The notifications' state in a word or two; the sentence behind it is pushWords, under the (i). */
  readonly pushState = computed(() => {
    if (this.push.hosted()) return 'Via de app';
    if (!this.push.supported()) return this.install.platform() === 'ios' && !this.install.installed() ? 'Alleen als app' : 'Niet mogelijk';
    if (this.push.permission() === 'denied') return 'Geef toestemming in de toestelinstellingen';
    if (this.push.syncProblem()) return 'Verbinding controleren';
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
    if (await this.install.ask()) this.ui.toast('Enrosed Mail staat op dit toestel');
  }

  setWallpaper(choice: string): void {
    this.prefs.setWallpaper(choice === 'plain' ? 'plain' : 'pattern');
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

  setPreview(preview: boolean): void {
    void this.savePrefs({ ...this.push.prefs(), preview });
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
      this.ui.toast('Testmelding aangevraagd');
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
 * sent or handled by itself. The line under the switch says how many mails were read today; the explanations wait
 * behind the settings' (i) (`help`).
 */
@Component({
  selector: 'app-crm-ai-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  template: `
    @let explain = explained();
    <div class="ms-card" role="group" aria-label="Claude">
      <div class="ms-row">
        <span class="ms-mark" aria-hidden="true"><app-mail-icon name="sparkle" /></span>
        <span class="ms-text"><b>AI-hulp</b>@if (explain) { <small>{{ helpWords() }}</small> }</span>
        <span class="ms-pill" [class.is-on]="available()">{{ available() ? 'Aan' : 'Uit' }}</span>
      </div>
      @if (settings(); as current) {
        @if (current.available) {
          <div class="ms-row">
            <span class="ms-mark" aria-hidden="true"><app-mail-icon name="mail" /></span>
            <span class="ms-text"><b id="ms-auto">Claude leest nieuwe mail</b>
              @if (explain ? autoWords(current) : todayWords(current); as words) { <small id="ms-auto-words">{{ words }}</small> }</span>
            <label class="ms-switch">
              <input class="ios-switch" type="checkbox" role="switch" [checked]="current.auto" [disabled]="saving()" aria-labelledby="ms-auto"
                     [attr.aria-describedby]="explain || current.auto ? 'ms-auto-words' : null" (change)="setAuto($any($event.target))" /></label>
          </div>
        }
      }
    </div>
  `,
})
export class CrmAiSettings {
  private readonly chat = inject(ChatApi);
  private readonly store = inject(MailStore);
  private readonly ui = inject(Ui);

  /** The settings' (i): true shows this card's sentences, false only its states. */
  readonly help = input<boolean | null>(null);
  readonly explained = computed(() => this.help() ?? false);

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
 * {nummer} and {ik}. One list; a row opens its form, the ERP kit's sheet in the mail app's look (rules below, under
 * app-crm-templates).
 */
@Component({
  selector: 'app-crm-templates',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon, Sheet, Skeleton, LoadError],
  template: `
    @let desk = desktop.active();
    <div class="ms-card ms-tpls" role="group" aria-label="Sjablonen">
      @if (error(); as message) {
        <app-load-error title="De sjablonen konden niet worden geladen" [message]="message" [busy]="loading()" (retry)="load()" />
      } @else if (!items()) {
        <app-skeleton kind="lines" [rows]="4" />
      } @else {
        <ul class="ms-tpls__list">
          @for (item of list(); track item.id) {
            <li><button class="ms-tpl" type="button" aria-haspopup="dialog" (click)="edit(item)">
              <span class="ms-text"><b class="mu-clamp-1">{{ item.title }}</b>@if (firstLine(item); as line) { <small class="mu-clamp-1">{{ line }}</small> }</span>
              @if (topicLabel(item); as topic) { <span class="ms-pill">{{ topic }}</span> }
              <app-mail-icon class="ms-tpl__go" name="forward" [size]="16" />
            </button></li>
          }
          <li><button class="ms-tpl ms-tpl--add" type="button" aria-haspopup="dialog" (click)="add()"><app-mail-icon name="plus" [size]="18" />Nieuw sjabloon</button></li>
        </ul>
      }
    </div>

    @if (form(); as open) {
      <app-sheet [title]="open.id === null ? 'Nieuw sjabloon' : 'Sjabloon'" [variant]="desk ? 'default' : 'ios'" (closed)="form.set(null)">
        <div body class="ms-form">
          <label class="ms-field"><span>Naam</span>
            <input class="ms-input" type="text" maxlength="120" autocomplete="off" [value]="open.title" (input)="patch({ title: $any($event.target).value })" /></label>
          <label class="ms-field"><span>Voor</span>
            <select class="ms-input" (change)="patch({ topic: $any($event.target).value || null })">
              <option value="" [selected]="!open.topic">Elke mail</option>
              @for (option of topics; track option.id) { <option [value]="option.id" [selected]="open.topic === option.id">{{ option.label }}</option> }
            </select></label>
          <label class="ms-field"><span>Tekst</span>
            <textarea class="ms-input ms-input--text" rows="9" maxlength="10000" [value]="open.body" (input)="patch({ body: $any($event.target).value })"></textarea></label>
          <p class="ms-hint">In het Nederlands; een chat zet het in de taal van de ander. Vult zichzelf in:
            {{ '{' }}naam{{ '}' }}, {{ '{' }}bedrijf{{ '}' }}, {{ '{' }}nummer{{ '}' }}, {{ '{' }}ik{{ '}' }}.</p>
        </div>
        <div foot class="ms-foot">
          @if (open.id !== null) { <button class="mu-btn mu-btn--danger ms-foot__remove" type="button" [disabled]="saving()" (click)="remove(open.id)">Verwijderen</button> }
          <button class="mu-btn" type="button" [disabled]="saving()" (click)="form.set(null)">Annuleren</button>
          <button class="mu-btn mu-btn--accent" type="button" [disabled]="!open.title.trim() || !open.body.trim() || saving()" (click)="save()">Bewaren</button>
        </div>
      </app-sheet>
    }
  `,
  styles: `
    app-crm-templates{display:block;min-width:0}
    app-crm-templates .ms-tpls{padding-block:4px}
    app-crm-templates .ms-tpls__list{display:grid;margin:0;padding:0;list-style:none}
    app-crm-templates .ms-tpl{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 0;border:0;border-top:1px solid var(--em-c-hairline);background:none;color:var(--em-c-ink);text-align:left;cursor:pointer}
    app-crm-templates li:first-child>.ms-tpl{border-top:0}
    app-crm-templates .ms-tpl small{display:block}
    app-crm-templates .ms-tpl__go{color:var(--em-c-faint)}
    app-crm-templates .ms-tpl:focus-visible{outline:2px solid var(--em-c-accent);outline-offset:2px}
    app-crm-templates .ms-tpl--add{gap:8px;color:var(--em-c-accent);font:600 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font)}
    app-mail-settings.ms-t app-crm-templates .ms-tpl{min-height:60px}
    /* Touch: no topic pill (it mostly repeats the title, and took a third of the row from the first line). */
    app-mail-settings.ms-t app-crm-templates .ms-pill{display:none}
    @media (hover:hover){app-crm-templates .ms-tpl:hover b{color:var(--em-c-accent)}}
    /* The form: the kit's sheet in the mail app's look (a dialog of 480 on a desk, radius 16; a sheet of radius 24 on
       touch), a 25 % dim, a solid foot with capsule buttons; fields of 40 (44 on touch). */
    app-crm-templates .overlay{background:var(--em-c-scrim)}
    app-crm-templates .overlay>.sheet{background:var(--em-c-surface)}
    app-mail-settings:not(.ms-t) app-crm-templates .sheet{max-width:var(--em-sz-picker);border-radius:var(--em-r-card);box-shadow:var(--em-sh-menu)}
    :root app-crm-templates .overlay>.sheet.sheet--ios{border-radius:var(--em-r-sheet) var(--em-r-sheet) var(--mk-b,0) var(--mk-b,0)}
    app-mail-app:is([data-layout='duo-up'],[data-layout='duo-side'],[data-layout='compact']) app-crm-templates{--mk-b:var(--em-r-sheet)}
    app-crm-templates .sheet__grab{width:36px;height:5px;background:var(--em-c-faint)}
    app-crm-templates .sheet .sheet__head{min-height:52px;border-bottom:0}
    app-crm-templates .sheet .sheet__head h2{font:600 var(--em-fs-name)/var(--em-lh-name) var(--em-font)}
    app-crm-templates .sheet__close{color:var(--em-c-ink2)}
    app-crm-templates .sheet .sheet__foot{border-top:1px solid var(--em-c-hairline);background:var(--em-c-surface)}
    app-crm-templates .sheet--ios .sheet__foot::before{border-top:0;background:var(--em-c-surface);-webkit-backdrop-filter:none;backdrop-filter:none}
    app-crm-templates .ms-form{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0}
    app-mail-settings.ms-t app-crm-templates .ms-form{padding:0 16px}
    app-crm-templates .ms-field{display:grid;gap:6px;min-width:0}
    app-crm-templates .ms-field>span{color:var(--em-c-muted);font:600 var(--em-fs-caption)/var(--em-lh-caption) var(--em-font)}
    app-crm-templates .ms-input{width:100%;min-width:0;height:40px;padding:0 12px;border:1px solid var(--em-c-hairline-strong);border-radius:var(--em-r-inner);background:var(--em-c-surface);color:var(--em-c-ink);outline:0}
    app-crm-templates .ms-input:focus{border-color:var(--em-c-accent);box-shadow:0 0 0 3px var(--em-c-accent-soft)}
    app-crm-templates select.ms-input{padding-right:32px;-webkit-appearance:none;appearance:none;background:var(--em-c-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%234a423e' stroke-width='1.5' fill='none'/%3E%3C/svg%3E") no-repeat right 12px center}
    app-mail-settings.ms-t app-crm-templates .ms-input{height:44px}
    app-crm-templates .ms-input.ms-input--text{height:auto;min-height:190px;padding:8px 12px;resize:vertical}
    app-crm-templates .ms-hint{margin:0;color:var(--em-c-muted);font-size:var(--em-fs-meta);line-height:var(--em-lh-meta)}
    app-crm-templates .ms-foot{display:flex;justify-content:flex-end;gap:8px;width:100%}
    app-crm-templates .ms-foot__remove{margin-right:auto}
    app-mail-settings.ms-t app-crm-templates .ms-foot .mu-btn{flex:1}
    app-mail-settings.ms-t app-crm-templates .ms-foot .ms-foot__remove{flex:0 1 auto}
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

  remove(id: number): void {
    const title = this.list().find((item) => item.id === id)?.title ?? 'Dit sjabloon';
    this.ui.confirm({
      title: 'Sjabloon verwijderen', message: `<b>${escapeHtml(title)}</b> verdwijnt voor het hele team.`,
      confirmLabel: 'Verwijderen', danger: true,
    }, () => void this.runRemove(id));
  }

  private async runRemove(id: number): Promise<void> {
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
