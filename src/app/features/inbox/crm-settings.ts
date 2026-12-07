import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CrmApi, type CrmTemplate } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { AppInstall } from '../../core/platform/app-install';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Icon } from '../../shared/icon';
import { LoadError } from '../../shared/load-error';
import { Segmented, type SegmentOption } from '../../shared/segmented';
import { Skeleton } from '../../shared/skeleton';
import { Sheet, Ui } from '../../shared/ui';
import { TEMPLATE_LANGUAGES, TEMPLATE_TOPICS } from './crm-model';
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
  @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
    .cas-text b { font-size: 16px; }
    .cas-text small { font-size: 13.5px; }
    .cas-steps { margin-left: 0; font-size: 15px; }
    .cas-sub { margin-left: 0; }
    .cas-sub app-segmented { justify-self: stretch; }
    .cas-line { min-height: 44px; font-size: 16px; }
    .cas-test { justify-self: stretch; min-height: 44px; }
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
 * the row says so. Last: whether the AI help is switched on (the server holds the key; nothing to set here).
 */
@Component({
  selector: 'app-crm-app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Segmented],
  template: `
    @let desk = desktop.active();
    <section [class]="desk ? 'wk-card cas-card' : 'cas-card cas-card--phone'" aria-label="Deze app">
      <div class="cas-row">
        <span class="cas-mark" aria-hidden="true"><app-icon name="download" [size]="18" /></span>
        <span class="cas-text"><b>App op dit toestel</b><small>{{ installWords() }}</small></span>
        @if (install.installed()) { <span class="wk-pill tone-green">Geïnstalleerd</span> }
        @else if (install.canAsk()) { <button [class]="desk ? 'wk-btn wk-btn--primary wk-btn--sm' : 'ios-capsule ios-capsule--accent ios-capsule--sm'" type="button" (click)="askInstall()">Installeren</button> }
      </div>
      @if (!install.installed() && !install.canAsk()) {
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
        <span class="cas-text"><b id="cas-push">Meldingen op dit toestel</b><small id="cas-push-words">{{ pushWords() }}</small></span>
        <input class="ios-switch" type="checkbox" role="switch" [checked]="push.enabled()" [disabled]="push.busy() || !push.supported()" aria-labelledby="cas-push"
               aria-describedby="cas-push-words" (change)="togglePush($any($event.target))" />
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
      <div class="cas-row">
        <span class="cas-mark" aria-hidden="true"><app-icon name="auto" [size]="18" /></span>
        <span class="cas-text"><b>AI-hulp (Claude)</b><small>{{ aiWords() }}</small></span>
        <span [class]="'wk-pill ' + (ai() ? 'tone-green' : 'tone-grey')">{{ ai() ? 'Aan' : 'Uit' }}</span>
      </div>
    </section>
  `,
  styles: CARD_STYLES,
})
export class CrmAppSettings {
  readonly desktop = inject(DesktopViewport);
  readonly install = inject(AppInstall);
  readonly push = inject(MailPush);
  private readonly store = inject(MailStore);
  private readonly ui = inject(Ui);

  /** Whether the server holds a key for Claude: only then do the AI buttons show. */
  readonly ai = computed(() => this.store.summary()?.aiAvailable === true);
  readonly aiWords = computed(() => (this.ai()
    ? 'Conceptantwoord, vertalen, samenvatten en een briefing. Alleen op een klik, en er wordt niets vanzelf verstuurd.'
    : 'Nog niet ingesteld: de sleutel van Anthropic staat nog niet op de server.'));

  readonly mailOptions: SegmentOption[] = [{ id: 'all', label: 'Alle mail' }, { id: 'known', label: 'Alleen relaties' }, { id: 'off', label: 'Geen mail' }];
  readonly testing = signal(false);

  readonly installWords = computed(() => {
    if (this.install.installed()) return 'Je gebruikt de CRM als app.';
    if (this.install.canAsk()) return 'Een eigen icoon en venster, los van de browser.';
    return this.install.platform() === 'ios' ? 'Zet de CRM op het beginscherm van je iPhone.' : 'Zet de CRM als app op dit toestel.';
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
 * Sjablonen: the answers the team sends often, per language. A conversation offers the ones in its language (the
 * ones about its topic first) and fills in {naam}, {bedrijf}, {nummer} and {ik}. One language at a time is shown;
 * a row opens its form.
 */
@Component({
  selector: 'app-crm-templates',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Segmented, Sheet, Skeleton, LoadError],
  template: `
    @let desk = desktop.active();
    <section [class]="desk ? 'wk-card cas-card ctp' : 'cas-card cas-card--phone ctp'" aria-label="Sjablonen">
      @if (error(); as message) {
        <app-load-error title="De sjablonen konden niet worden geladen" [message]="message" [busy]="loading()" (retry)="load()" />
      } @else if (!items()) {
        <app-skeleton kind="lines" [rows]="4" />
      } @else {
        <div class="ctp-bar">
          <app-segmented [variant]="desk ? 'desk' : 'ios'" label="Taal" [options]="languageTabs()" [value]="language()" (changed)="language.set($any($event))" />
          <button [class]="desk ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--tinted ios-capsule--sm'" type="button" (click)="add()"><app-icon name="plus" [size]="14" />Nieuw</button>
        </div>
        <ul class="ctp-list">
          @for (item of shown(); track item.id) {
            <li><button class="ctp-row" type="button" aria-haspopup="dialog" (click)="edit(item)">
              <span class="ctp-row__text"><b>{{ item.title }}</b><small>{{ firstLine(item) }}</small></span>
              @if (topicLabel(item); as topic) { <span class="wk-pill tone-grey">{{ topic }}</span> }
              <app-icon name="chevron-right" [size]="15" />
            </button></li>
          } @empty { <li class="ctp-none">Nog geen sjabloon in deze taal.</li> }
        </ul>
      }
    </section>

    @if (form(); as open) {
      <app-sheet [title]="open.id === null ? 'Nieuw sjabloon' : 'Sjabloon'" [variant]="desk ? 'default' : 'ios'" (closed)="form.set(null)">
        <div body class="ctp-form">
          <label class="ctp-field"><span>Naam</span>
            <input class="ctp-input" type="text" maxlength="120" autocomplete="off" [value]="open.title" (input)="patch({ title: $any($event.target).value })" /></label>
          <div class="ctp-two">
            <label class="ctp-field"><span>Taal</span>
              <select class="ctp-input" (change)="patch({ language: $any($event.target).value || null })">
                <option value="" [selected]="!open.language">Elke taal</option>
                @for (option of languages; track option.id) { <option [value]="option.id" [selected]="open.language === option.id">{{ option.label }}</option> }
              </select></label>
            <label class="ctp-field"><span>Voor</span>
              <select class="ctp-input" (change)="patch({ topic: $any($event.target).value || null })">
                <option value="" [selected]="!open.topic">Elke mail</option>
                @for (option of topics; track option.id) { <option [value]="option.id" [selected]="open.topic === option.id">{{ option.label }}</option> }
              </select></label>
          </div>
          <label class="ctp-field"><span>Tekst</span>
            <textarea class="ctp-input ctp-text" rows="9" maxlength="10000" [value]="open.body" (input)="patch({ body: $any($event.target).value })"></textarea></label>
          <p class="ctp-hint">Vult zichzelf in: {{ '{' }}naam{{ '}' }}, {{ '{' }}bedrijf{{ '}' }}, {{ '{' }}nummer{{ '}' }} en {{ '{' }}ik{{ '}' }}.</p>
        </div>
        <div foot class="ctp-foot">
          @if (open.id !== null) { <button class="btn ctp-remove" type="button" [disabled]="saving()" (click)="remove(open.id)">Verwijderen</button> }
          <button class="btn" type="button" [disabled]="saving()" (click)="form.set(null)">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="!open.title.trim() || !open.body.trim() || saving()" (click)="save()">{{ saving() ? 'Bewaren…' : 'Bewaren' }}</button>
        </div>
      </app-sheet>
    }
  `,
  styles: CARD_STYLES + `
    .ctp { padding-top: 14px; padding-bottom: 12px; }
    .ctp-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; margin-bottom: 8px; }
    .ctp-bar app-segmented { min-width: 0; }
    .ctp-list { display: grid; margin: 0; padding: 0; list-style: none; }
    .ctp-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 52px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: none; color: var(--ink);
      font: inherit; text-align: left; cursor: pointer; }
    li:first-child .ctp-row { border-top: 0; }
    .ctp-row app-icon { flex: none; color: var(--muted-2); }
    .ctp-row__text { display: grid; flex: 1; gap: 2px; min-width: 0; }
    .ctp-row__text b { overflow: hidden; font-size: 14px; font-weight: 640; text-overflow: ellipsis; white-space: nowrap; }
    .ctp-row__text small { overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .ctp-row:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; border-radius: 6px; }
    .ctp-none { padding: 14px 0; color: var(--muted); font-size: 13.5px; }
    .ctp-form { display: grid; gap: 12px; min-width: 0; }
    .ctp-field { display: grid; gap: 6px; min-width: 0; }
    .ctp-field > span { color: var(--muted); font-size: 12.5px; font-weight: 600; }
    .ctp-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .ctp-input { width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--surface); color: var(--ink); font: inherit;
      font-size: 14.5px; outline: none; }
    .ctp-text { height: auto; min-height: 190px; padding: 10px 12px; line-height: 1.5; resize: vertical; }
    .ctp-input:focus { border-color: var(--rose); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rose) 16%, transparent); }
    .ctp-hint { margin: 0; color: var(--muted); font-size: 12.5px; }
    .ctp-foot { display: flex; justify-content: flex-end; gap: 10px; width: 100%; }
    .ctp-remove { margin-right: auto; color: var(--danger); }
    @media (hover: hover) { .ctp-row:hover b { color: var(--rose-dark); } }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .ctp-row { min-height: 60px; }
      .ctp-row__text b { font-size: 16px; }
      .ctp-row__text small { font-size: 13.5px; }
      .ctp-input { height: 46px; font-size: 16px; }
      .ctp-text { height: auto; }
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

  readonly languages = TEMPLATE_LANGUAGES;
  readonly topics = TEMPLATE_TOPICS;
  readonly items = signal<CrmTemplate[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly language = signal('nl');
  readonly form = signal<{ id: number | null; title: string; language: string | null; topic: string | null; body: string } | null>(null);
  readonly saving = signal(false);

  /** One tab per language that has templates (Dutch always), in the ERP's order; "Elke taal" last when used. */
  readonly languageTabs = computed<SegmentOption[]>(() => {
    const used = new Set((this.items() ?? []).map((item) => item.language ?? ''));
    used.add('nl');
    used.add(this.language());
    const tabs: SegmentOption[] = TEMPLATE_LANGUAGES.filter((entry) => used.has(entry.id)).map((entry) => ({ id: entry.id, label: entry.id.toUpperCase(), ariaLabel: entry.label }));
    if (used.has('')) tabs.push({ id: '', label: 'Elke' });
    return tabs;
  });
  readonly shown = computed(() => (this.items() ?? []).filter((item) => (item.language ?? '') === this.language()));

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

  firstLine(item: CrmTemplate): string {
    return item.body.split('\n').map((line) => line.trim()).filter((line) => line && !/^\S+ \{naam\},$/.test(line))[0] ?? '';
  }

  topicLabel(item: CrmTemplate): string | null {
    return TEMPLATE_TOPICS.find((entry) => entry.id === item.topic)?.label ?? null;
  }

  add(): void {
    this.form.set({ id: null, title: '', language: this.language() || null, topic: null, body: '' });
  }

  edit(item: CrmTemplate): void {
    this.form.set({ id: item.id, title: item.title, language: item.language, topic: item.topic, body: item.body });
  }

  patch(change: Partial<{ title: string; language: string | null; topic: string | null; body: string }>): void {
    const form = this.form();
    if (form) this.form.set({ ...form, ...change });
  }

  async save(): Promise<void> {
    const form = this.form();
    if (!form || this.saving()) return;
    this.saving.set(true);
    try {
      const input = { title: form.title, language: form.language, topic: form.topic, body: form.body };
      const saved = form.id === null ? await this.crm.addTemplate(input) : await this.crm.changeTemplate(form.id, input);
      this.form.set(null);
      this.language.set(saved.language ?? '');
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
