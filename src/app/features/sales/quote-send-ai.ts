import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import {
  QuoteSendAiApi, type QuoteAiFact, type QuoteAiFacts, type QuoteAiSend, type QuoteMailPreview, type QuoteStyle, type QuoteText,
} from '../../core/api/quote-send-ai-api';
import { messageOf } from '../../core/api/errors';
import { Sheet } from '../../shared/ui';
import { QuoteDraft, type DraftOrigin } from './quote-ai-draft';

/** The facts of one group as the sheet lists them; a long group shows its first rows until opened. */
interface FactGroup { name: string; facts: QuoteAiFact[]; folded: number }

/** A group longer than this shows its first rows and "+ N meer". */
const FOLD_AFTER = 3;

function emptyVersions() {
  return { current: new QuoteDraft(), previous: null as QuoteDraft | null };
}

/**
 * The quote's extra message, from selected facts or a Dutch draft. Both modes keep their own text and undo step.
 * Only the editable customer message goes to the mail preview and to the host's existing send path.
 */
@Component({
  selector: 'app-quote-send-ai',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    <app-sheet title="Versturen met AI" [wide]="variant() === 'desk'"
               (closed)="closed.emit()">
      <div body class="qa" [class.qa--desk]="variant() === 'desk'">
        @if (loadError(); as error) {
          <p class="qa__error" role="alert">{{ error }}</p>
        } @else if (!view()) {
          <p class="qa__muted">Feiten ophalen…</p>
        } @else {
          @if (view(); as v) {
            <div class="qa__left">
              @if (v.blockers.length) {
                <p class="qa__error" role="alert">{{ v.blockers[0] }}</p>
              }
              <p class="qa__to">Naar <b>{{ v.to ?? '—' }}</b></p>
              <div class="qa__mode" role="group" aria-label="Bericht opstellen">
                <button type="button" [attr.aria-pressed]="!own()" [disabled]="locked()" (click)="setMode(false)">Offertegegevens</button>
                <button type="button" [attr.aria-pressed]="own()" [disabled]="locked()" (click)="setMode(true)">Zelf schrijven</button>
              </div>
              @if (own()) {
                <label class="qa__textfield">
                  <span class="qa__texthead">Jouw tekst in het Nederlands</span>
                  <textarea class="textarea qa__source" lang="nl" rows="7" maxlength="4000" [readOnly]="locked()"
                            placeholder="Schrijf hier wat je de klant wilt vertellen…" [value]="source()"
                            (input)="editSource($any($event.target).value)"></textarea>
                </label>
                <p class="qa__muted">De aanhef en afsluiting staan al in de offertemail.</p>
              } @else if (!v.facts.length) {
                <p class="qa__muted">Geen bijzondere feiten bij deze offerte.</p>
              }
              @for (group of groups(); track group.name) {
                <div class="qa__group">
                  <p class="qa__caption">{{ group.name }}</p>
                  @for (fact of group.facts; track fact.key; let i = $index) {
                    @if (i < group.folded || opened().has(group.name)) {
                      <label class="qa__fact" [class.qa__fact--on]="ticked().has(fact.key)" [attr.title]="fact.claude">
                        <input type="checkbox" [disabled]="locked()" [checked]="ticked().has(fact.key)" (change)="toggle(fact.key)" />
                        <span class="qa__box" aria-hidden="true"></span>
                        <span class="qa__copy">
                          <b>{{ fact.label }}</b>
                          @if (fact.detail) { <small>{{ fact.detail }}</small> }
                        </span>
                        @if (fact.action === 'GRANT_LOGIN') { <span class="qa__tag">+ mail</span> }
                      </label>
                    }
                  }
                  @if (group.facts.length > group.folded && !opened().has(group.name)) {
                    <button class="qa__more" type="button" (click)="open(group.name)">{{ moreLabel(group) }}</button>
                  }
                </div>
              }
            </div>

            <div class="qa__right">
              <div class="qa__ask" [class.qa__ask--own]="own()">
                <label class="qa__lang">
                  <span class="qa__sr">Taal</span>
                  <select class="select" [disabled]="locked()" [value]="language()" (change)="changeLanguage($any($event.target).value)" aria-label="Taal van de mail">
                    @for (option of v.languages; track option.code) {
                      <option [value]="option.code" [selected]="option.code === language()">{{ option.label }}{{ option.code === v.language ? ' · klant' : '' }}</option>
                    }
                  </select>
                </label>
                <input class="input qa__wish" type="text" maxlength="300" placeholder="Wens, bv. iets persoonlijker"
                       aria-label="Wens voor Claude" [disabled]="locked()" [value]="wish()" (input)="wish.set($any($event.target).value)"
                       (keydown.enter)="write()" />
                @if (own()) {
                  <div class="qa__buttons">
                    <button class="btn" type="button" [disabled]="!canWrite()" (click)="write(true)">{{ language() === 'nl' ? 'Overnemen' : 'Alleen vertalen' }}</button>
                    <button class="btn btn--primary" type="button" [disabled]="!canWrite()" (click)="write()">{{ language() === 'nl' ? 'Verbeteren' : 'Vertalen en verbeteren' }}</button>
                  </div>
                } @else {
                  <button class="btn qa__write" type="button" [class.btn--primary]="!text()" [disabled]="!canWrite()"
                          (click)="write()">{{ text() ? 'Opnieuw' : 'Schrijven' }}</button>
                }
              </div>
              @if (language() !== v.language) {
                <p class="qa__muted">De hele mail, inclusief de handtekening, volgt je taalkeuze. De offerte-pdf blijft in de taal van de klant.</p>
              }
              @if (!v.available) { <p class="qa__muted">AI staat uit op deze server.</p> }
              @if (writing()) { <p class="qa__muted" role="status">Claude schrijft…</p> }
              @if (writeError(); as error) { <p class="qa__error" role="alert">{{ error }}</p> }
              <div class="qa__textfield">
                <div class="qa__texthead">
                  <span>Extra bericht</span>
                  @if (staleFacts()) { <em class="qa__stale">feiten gewijzigd</em> }
                  @if (versions().previous) { <button class="linklike" type="button" [disabled]="locked() || changedSource()" (click)="undo()">Vorige tekst</button> }
                </div>
                <textarea class="textarea qa__text" rows="7" maxlength="4000" aria-label="Extra bericht aan de klant"
                          [lang]="draft().origin?.language ?? language()" [readOnly]="locked() || (own() && !draft().origin)"
                          [placeholder]="own() ? 'Hier verschijnt het bericht voor de klant.' : 'Vink de feiten aan en tik Schrijven, of typ zelf.'"
                          [value]="text()" (input)="edit($any($event.target).value)"></textarea>
                @if (outdated(); as warning) {
                  <p class="qa__muted" role="status">{{ warning }}</p>
                } @else if (text().trim()) {
                  <div class="qa__buttons qa__tools" role="group" aria-label="Klantbericht aanpassen">
                    @for (action of actions; track action.style) {
                      <button type="button" [disabled]="!canUseAi()" (click)="refine(action.style)">{{ action.label }}</button>
                    }
                    @if (wish().trim()) {
                      <button type="button" [disabled]="!canUseAi()" (click)="refine('IMPROVE', wish().trim())">Wens toepassen</button>
                    }
                  </div>
                }
              </div>
              @if (draft().dutch(); as dutch) {
                <section class="qa__reading" lang="nl" aria-label="Nederlandse vertaling" aria-live="polite">
                  <div class="qa__texthead">Nederlands <small>Alleen ter controle</small></div>
                  @if (dutch.state === 'ready') {
                    <p>{{ dutch.text }}</p>
                  } @else if (dutch.state === 'loading') {
                    <p class="qa__muted">Vertaling maken…</p>
                  } @else {
                    <div class="qa__buttons">
                      <span class="qa__muted">{{ dutch.state === 'error' ? 'Vertalen is niet gelukt.' : 'Bericht aangepast.' }}</span>
                      <button class="linklike" type="button" [disabled]="locked()" (click)="refreshDutch()">{{ dutch.state === 'error' ? 'Opnieuw vertalen' : 'Vertaling bijwerken' }}</button>
                    </div>
                  }
                </section>
              }
              <button class="qa__fold" type="button" [disabled]="!!outdated()" [attr.aria-expanded]="showPreview() && !outdated()" (click)="togglePreview()">
                <span>Voorbeeld van de mail</span><i aria-hidden="true">{{ showPreview() && !outdated() ? '▴' : '▾' }}</i>
              </button>
              @if (showPreview() && !outdated()) {
                @if (preview(); as p) {
                  <p class="qa__subject">{{ p.subject }}</p>
                  <iframe #frame class="qa__frame" title="Voorbeeld van de mail" sandbox="allow-same-origin" [srcdoc]="previewHtml()"
                          [style.height.px]="frameHeight()" (load)="fitFrame(frame)"></iframe>
                } @else if (previewError(); as error) {
                  <p class="qa__error">{{ error }}</p>
                } @else {
                  <p class="qa__muted">Voorbeeld maken…</p>
                }
              }
            </div>
          }
        }
      </div>
      <div foot style="display:contents">
        <button class="btn" type="button" (click)="closed.emit()">Annuleren</button>
        <span class="spacer"></span>
        <button class="btn btn--primary" type="button" [disabled]="!canSend()" (click)="confirm()">
          {{ busy() ? 'Bezig…' : grantLogin() ? 'Versturen + login' : 'Versturen' }}
        </button>
      </div>
    </app-sheet>
  `,
  styles: `
    :host { display: contents }
    .qa { display: grid; gap: 14px; min-width: 0 }
    .qa--desk { grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 22px; align-items: start }
    .qa__left, .qa__right { display: grid; gap: 10px; min-width: 0; align-content: start }
    .qa--desk .qa__right { position: sticky; top: 0 }
    .qa__to { margin: 0; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere }
    .qa__to b { color: var(--ink); font-weight: 650 }
    .qa__muted { margin: 0; font-size: 13px; color: var(--muted) }
    .qa__error { margin: 0; font-size: 13px; font-weight: 650; line-height: 1.45; color: var(--danger) }
    .qa__group { display: grid; gap: 6px; min-width: 0 }
    .qa__caption { margin: 2px 0 0; font-size: 11px; font-weight: 750; letter-spacing: .06em; text-transform: uppercase; color: var(--muted) }
    .qa__fact { position: relative; display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px 10px;
      border: 1px solid var(--line); border-radius: 12px; background: var(--surface); cursor: pointer;
      transition: border-color .15s, background .15s }
    .qa__fact input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none }
    .qa__fact--on { border-color: color-mix(in srgb, var(--gold) 55%, var(--line)); background: var(--gold-soft) }
    .qa__fact:focus-within { outline: 2px solid color-mix(in srgb, var(--gold) 60%, transparent); outline-offset: 1px }
    .qa__box { flex: none; width: 18px; height: 18px; border: 1.5px solid var(--line-strong); border-radius: 6px; background: var(--surface) }
    .qa__fact--on .qa__box { border-color: var(--gold); background: var(--gold)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/14px no-repeat }
    .qa__copy { display: grid; gap: 1px; flex: 1; min-width: 0 }
    .qa__copy b { font-size: 13px; font-weight: 650; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
    .qa__copy small { font-size: 11.5px; line-height: 1.3; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
    .qa__tag { flex: none; padding: 2px 7px; border-radius: 999px; background: var(--surface-2); color: var(--muted); font-size: 11px; font-weight: 650 }
    .qa__fact--on .qa__tag { background: var(--gold); color: #fff }
    .qa__more { justify-self: start; padding: 2px 4px; border: 0; background: none; color: var(--rose); font: inherit; font-size: 12.5px; font-weight: 650; cursor: pointer }
    .qa__mode { display: flex; padding: 3px; border-radius: 12px; background: var(--surface-2) }
    .qa__mode button, .qa__tools button { padding: 7px 9px; border: 0; background: none; font-size: 13px; font-weight: 600; cursor: pointer; color: var(--ink-2) }
    .qa__mode button { flex: 1; border-radius: 9px }
    .qa__mode [aria-pressed=true] { background: var(--surface); color: var(--ink); box-shadow: 0 1px 4px #0002 }
    .qa__ask { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; align-items: center; margin-top: 4px }
    .qa__ask--own { grid-template-columns: auto minmax(0, 1fr) }
    .qa__buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 6px }
    .qa__ask .qa__buttons { grid-column: 1 / -1 }
    .qa__ask .qa__buttons .btn { flex: auto; font-size: 13px }
    .qa__tools button { border: 1px solid var(--line); border-radius: 999px; padding: 5px 10px; font-size: 12.5px }
    .qa__tools button:hover { background: var(--surface-2) }
    .qa__mode button:disabled, .qa__tools button:disabled { opacity: .6; cursor: default }
    .qa__lang .select { width: auto; min-width: 128px }
    .qa__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0) }
    .qa__wish { min-width: 0 }
    .qa__write { white-space: nowrap }
    .qa__textfield { display: grid; gap: 6px; min-width: 0 }
    .qa__texthead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 650; color: var(--ink-2) }
    .qa__texthead .linklike { margin-left: auto; font-size: 12.5px }
    .qa__stale { padding: 1px 8px; border-radius: 999px; background: var(--gold-soft); color: var(--gold); font-size: 11.5px; font-style: normal; font-weight: 650 }
    .qa__text, .qa__source { min-height: 160px; font-size: 14px; line-height: 1.5 }
    .qa__reading { display: grid; min-width: 0; gap: 6px; border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; background: var(--surface-2) }
    .qa__reading small { color: var(--muted); font-weight: 500; font-size: 12px }
    .qa__reading p { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; line-height: 1.5 }
    .qa__fold { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 9px 12px; border: 1px solid var(--line);
      border-radius: 12px; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer }
    .qa__fold i { font-style: normal; color: var(--muted) }
    .qa__fold:disabled { opacity: .6; cursor: default }
    .qa__subject { margin: 0; font-size: 13px; font-weight: 650; overflow-wrap: anywhere }
    .qa__frame { display: block; width: 100%; height: 460px; border: 1px solid var(--line); border-radius: 12px; background: #f4efeb; pointer-events: none }
    @media (max-width: 799.98px), (hover: none) and (max-width: 1023.98px) {
      .qa__ask, .qa__ask--own { grid-template-columns: minmax(0, 1fr) auto }
      .qa__lang { grid-column: 1 / -1 }
      .qa__lang .select { width: 100% }
      .qa__ask--own .qa__wish { grid-column: 1 / -1 }
      .qa__tools button { min-height: 36px }
      .qa__fact { padding: 11px 12px }
    }
  `,
})
export class QuoteSendAi {
  private readonly api = inject(QuoteSendAiApi);
  private readonly sanitizer = inject(DomSanitizer);

  readonly orderId = input.required<number>();
  readonly variant = input<'desk' | 'ios'>('desk');
  /** The host is sending: Versturen waits. */
  readonly busy = input(false);
  readonly closed = output<void>();
  readonly send = output<QuoteAiSend>();

  readonly view = signal<QuoteAiFacts | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly ticked = signal<ReadonlySet<string>>(new Set());
  readonly opened = signal<ReadonlySet<string>>(new Set());
  readonly language = signal('nl');
  readonly wish = signal('');
  readonly own = signal(false);
  readonly source = signal('');
  private readonly fromFacts = signal(emptyVersions());
  private readonly fromSource = signal(emptyVersions());
  readonly versions = computed(() => this.own() ? this.fromSource() : this.fromFacts());
  readonly draft = computed(() => this.versions().current);
  readonly text = computed(() => this.draft().text());
  readonly actions = [
    { style: 'IMPROVE', label: 'Verbeteren' }, { style: 'SHORTER', label: 'Korter' },
    { style: 'FRIENDLY', label: 'Vriendelijker' }, { style: 'FORMAL', label: 'Zakelijker' },
  ] as const;
  readonly writing = signal(false);
  readonly locked = computed(() => this.writing() || this.busy());
  readonly writeError = signal<string | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  readonly showPreview = signal(false);
  readonly preview = signal<QuoteMailPreview | null>(null);
  readonly previewError = signal<string | null>(null);
  /** The frame as tall as the mail in it: the sheet scrolls, the frame itself takes no touch (its links stay inert). */
  readonly frameHeight = signal(460);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewAsked = 0;

  readonly groups = computed<FactGroup[]>(() => {
    const view = this.view();
    if (!view) return [];
    const byName = new Map<string, QuoteAiFact[]>();
    for (const fact of view.facts) {
      if (this.own() && fact.action !== 'GRANT_LOGIN') continue;
      byName.set(fact.group, [...(byName.get(fact.group) ?? []), fact]);
    }
    return [...byName.entries()].map(([name, facts]) => ({ name, facts, folded: facts.length > FOLD_AFTER + 1 ? FOLD_AFTER : facts.length }));
  });
  readonly grantLogin = computed(() => !!this.view()?.facts.some((fact) => fact.action === 'GRANT_LOGIN' && this.ticked().has(fact.key)));
  readonly keys = computed(() => this.view()?.facts.filter(fact => this.ticked().has(fact.key)).map(fact => fact.key) ?? []);
  readonly staleFacts = computed(() => {
    const facts = this.draft().origin?.facts;
    return facts != null && !!this.text().trim() && facts !== this.keys().join(',');
  });
  readonly changedSource = computed(() => {
    const source = this.draft().origin?.source;
    return source != null && source !== this.source().trim();
  });
  readonly outdated = computed(() => {
    const origin = this.draft().origin;
    if (!origin || !this.text().trim()) return null;
    if (origin.language !== this.language()) return 'De taal is gewijzigd. Maak het bericht opnieuw of kies de vorige taal.';
    if (this.changedSource()) return 'Je Nederlandse tekst is gewijzigd. Maak het klantbericht opnieuw.';
    return null;
  });
  readonly canUseAi = computed(() => {
    const view = this.view();
    return !!view?.available && !view.blockers.length && !this.locked();
  });
  readonly canWrite = computed(() => this.canUseAi() && (this.own() ? !!this.source().trim() : !!this.keys().length));
  readonly canSend = computed(() => {
    const view = this.view();
    return !!view && !view.blockers.length && !!this.text().trim() && !this.locked() && !this.outdated();
  });
  readonly previewHtml = computed<SafeHtml>(() =>
    /* The server's own rendering of the quote mail (Qute, escaped), shown in a sandboxed frame without scripts. */
    this.sanitizer.bypassSecurityTrustHtml(this.preview()?.html ?? ''));

  constructor() {
    this.destroyRef.onDestroy(() => { if (this.previewTimer) clearTimeout(this.previewTimer); });
    effect(() => {
      const id = this.orderId();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: number): Promise<void> {
    this.view.set(null);
    this.loadError.set(null);
    this.writing.set(false);
    this.fromSource.set(emptyVersions());
    this.fromFacts.set(emptyVersions());
    this.source.set('');
    this.opened.set(new Set());
    this.setMode(false);
    try {
      const view = await this.api.facts(id);
      if (this.destroyRef.destroyed || this.orderId() !== id) return;
      this.view.set(view);
      this.language.set(view.language || 'nl');
      this.ticked.set(new Set(view.facts.filter((fact) => fact.on).map((fact) => fact.key)));
    } catch (failure: unknown) {
      if (this.destroyRef.destroyed || this.orderId() !== id) return;
      this.loadError.set(failure instanceof HttpErrorResponse && failure.status === 404
        ? 'Deze server kent Versturen met AI nog niet.'
        : messageOf(failure, 'De feiten konden niet geladen worden.'));
    }
  }

  /** "+ 5 meer", and how many of them are ticked: hidden rows still go to Claude. */
  moreLabel(group: FactGroup): string {
    const hidden = group.facts.slice(group.folded);
    const on = hidden.filter((fact) => this.ticked().has(fact.key)).length;
    return `+ ${hidden.length} meer` + (on === 0 ? '' : on === hidden.length ? ' · aangevinkt' : ` · ${on} aangevinkt`);
  }

  toggle(key: string): void {
    const next = new Set(this.ticked());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.ticked.set(next);
  }

  open(group: string): void {
    this.opened.set(new Set([...this.opened(), group]));
  }

  setMode(own: boolean): void {
    this.own.set(own);
    this.writeError.set(null);
    this.wish.set('');
    this.showPreview.set(false);
    this.refreshPreview(0);
  }

  /** Write from the selected facts, or use just the Dutch input without passing on any quote data. */
  async write(literal = false): Promise<void> {
    if (!this.canWrite()) return;
    const language = this.language();
    const wish = this.wish().trim();
    if (this.own()) {
      const source = this.source().trim();
      await this.generate({ language, source }, async () => {
        if (!literal) return this.api.rewrite(source, language, 'IMPROVE', wish || undefined);
        if (language === 'nl') return { text: source, truncated: false };
        return this.api.translate(source, language);
      });
    } else {
      const facts = this.keys();
      const id = this.view()!.orderId;
      await this.generate({ language, facts: facts.join(',') }, async () => {
        const written = await this.api.write(id, { facts, language, wish });
        return { text: written.text, truncated: false };
      });
    }
  }

  /** Each follow-up starts from the actual customer text, including any edits. */
  async refine(style: QuoteStyle, wish?: string): Promise<void> {
    const text = this.text().trim();
    if (!text || !this.canUseAi() || this.outdated()) return;
    const language = this.language();
    await this.generate(this.draft().origin ?? { language }, () => this.api.rewrite(text, language, style, wish));
  }

  private async generate(origin: DraftOrigin, run: () => Promise<QuoteText>): Promise<void> {
    const view = this.view();
    this.writing.set(true);
    this.writeError.set(null);
    try {
      const answer = await run();
      if (this.destroyRef.destroyed || view !== this.view()) return;
      const problem = QuoteDraft.problem(answer);
      if (problem) {
        this.writeError.set(problem);
        return;
      }
      const current = new QuoteDraft(answer.text.trim(), origin);
      const previous = this.text().trim() ? this.draft() : null;
      this.setVersions(current, previous);
      void current.readInDutch(this.api);
    } catch (failure: unknown) {
      if (view === this.view()) this.writeError.set(messageOf(failure, 'Claude kon nu niet schrijven. Probeer het opnieuw.'));
    } finally {
      if (view === this.view()) this.writing.set(false);
    }
  }

  private setVersions(current: QuoteDraft, previous: QuoteDraft | null): void {
    (this.own() ? this.fromSource : this.fromFacts).set({ current, previous });
    this.refreshPreview(0);
  }

  refreshDutch(): void {
    void this.draft().readInDutch(this.api);
  }

  undo(): void {
    const { current, previous } = this.versions();
    if (!previous || this.locked() || this.changedSource()) return;
    if (previous.origin) this.language.set(previous.origin.language);
    if (previous.origin?.source != null) this.source.set(previous.origin.source);
    this.writeError.set(null);
    this.setVersions(previous, current);
  }

  edit(value: string): void {
    this.draft().text.set(value);
    this.refreshPreview(600);
  }

  editSource(value: string): void {
    const changed = this.changedSource();
    this.source.set(value);
    if (changed !== this.changedSource()) this.refreshPreview(0);
  }

  changeLanguage(language: string): void {
    this.language.set(language);
    this.refreshPreview(0);
  }

  togglePreview(): void {
    this.showPreview.set(!this.showPreview());
    this.refreshPreview(0);
  }

  /** Drop the previous HTML immediately so a late preview cannot be mistaken for a new draft. */
  private refreshPreview(delay: number): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    const asked = ++this.previewAsked;
    this.preview.set(null);
    this.previewError.set(null);
    if (this.showPreview() && !this.outdated()) this.previewTimer = setTimeout(() => void this.loadPreview(asked), delay);
  }

  private async loadPreview(asked: number): Promise<void> {
    const view = this.view();
    if (!view) return;
    try {
      const preview = await this.api.preview(view.orderId, this.text().trim(), this.language());
      if (asked === this.previewAsked) this.preview.set(preview);
    } catch (failure: unknown) {
      if (asked === this.previewAsked) this.previewError.set(messageOf(failure, 'Het voorbeeld kon niet gemaakt worden.'));
    }
  }

  /** No scripts run in the frame (sandbox without allow-scripts); same origin only to read how tall the mail is. */
  fitFrame(frame: HTMLIFrameElement): void {
    // Measure the mail itself so a long quotation keeps its signature visible and a shorter one shrinks again.
    const height = frame.contentDocument?.body?.scrollHeight ?? 0;
    if (height > 0) this.frameHeight.set(height + 2);
  }

  confirm(): void {
    if (!this.canSend()) return;
    this.send.emit({ extraMessage: this.text().trim(), mailLanguage: this.language(), grantLogin: this.grantLogin() });
  }
}
