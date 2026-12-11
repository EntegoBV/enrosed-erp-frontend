import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import {
  QuoteSendAiApi, type QuoteAiFact, type QuoteAiFacts, type QuoteAiSend, type QuoteMailPreview,
} from '../../core/api/quote-send-ai-api';
import { messageOf } from '../../core/api/errors';
import { Sheet } from '../../shared/ui';

/** The facts of one group as the sheet lists them; a long group shows its first rows until opened. */
interface FactGroup { name: string; facts: QuoteAiFact[]; folded: number }

/** A group longer than this shows its first rows and "+ N meer". */
const FOLD_AFTER = 3;

/**
 * "Versturen met AI" (2026-12-11): the quote's send, with extra words Claude writes from the facts of this quote.
 * He ticks the facts the customer should hear (the ERP detects them: stock per line and what is on its way, how full the
 * last pallet is and what would fill it, prices seen before, the website login, the request, a new version, validity,
 * delivery), picks the language (the customer's by default) and may type a wish; "Schrijven" asks Claude once, on his
 * click. The text stays his to edit; "Voorbeeld" shows the whole mail as the server builds it. Versturen hands the words
 * (and whether the website login goes along) to the host, which sends through its own, unchanged path; the plain send
 * stays the default of the send sheet. Loaded in its own chunk.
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
              @if (!v.facts.length) {
                <p class="qa__muted">Geen bijzondere feiten bij deze offerte.</p>
              }
              @for (group of groups(); track group.name) {
                <div class="qa__group">
                  <p class="qa__caption">{{ group.name }}</p>
                  @for (fact of group.facts; track fact.key; let i = $index) {
                    @if (i < group.folded || opened().has(group.name)) {
                      <label class="qa__fact" [class.qa__fact--on]="ticked().has(fact.key)" [attr.title]="fact.claude">
                        <input type="checkbox" [checked]="ticked().has(fact.key)" (change)="toggle(fact.key)" />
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
              <div class="qa__ask">
                <label class="qa__lang">
                  <span class="qa__sr">Taal</span>
                  <select class="select" [value]="language()" (change)="language.set($any($event.target).value)" aria-label="Taal van het bericht">
                    @for (option of v.languages; track option.code) {
                      <option [value]="option.code" [selected]="option.code === language()">{{ option.label }}{{ option.code === v.language ? ' · klant' : '' }}</option>
                    }
                  </select>
                </label>
                <input class="input qa__wish" type="text" maxlength="300" placeholder="Wens, bv. korter"
                       aria-label="Wens voor Claude" [value]="wish()" (input)="wish.set($any($event.target).value)"
                       (keydown.enter)="write()" />
                <button class="btn qa__write" type="button" [class.btn--primary]="!text()" [disabled]="writing() || !ticked().size || !v.available || v.blockers.length > 0"
                        (click)="write()">{{ writing() ? 'Claude schrijft…' : text() ? 'Opnieuw' : 'Schrijven' }}</button>
              </div>
              @if (!v.available) { <p class="qa__muted">AI staat uit op deze server.</p> }
              @if (writeError(); as error) { <p class="qa__error" role="alert">{{ error }}</p> }
              <div class="qa__textfield">
                <div class="qa__texthead">
                  <span>Extra bericht</span>
                  @if (stale()) { <em class="qa__stale">feiten gewijzigd</em> }
                  @if (previous() !== null) { <button class="linklike" type="button" (click)="undo()">Vorige tekst</button> }
                </div>
                <textarea class="textarea qa__text" rows="9" maxlength="4000" aria-label="Extra bericht aan de klant"
                          [placeholder]="writing() ? 'Claude schrijft…' : 'Vink de feiten aan en tik Schrijven, of typ zelf.'"
                          [value]="text()" (input)="edit($any($event.target).value)"></textarea>
              </div>
              <button class="qa__fold" type="button" [attr.aria-expanded]="showPreview()" (click)="togglePreview()">
                <span>Voorbeeld van de mail</span><i aria-hidden="true">{{ showPreview() ? '▴' : '▾' }}</i>
              </button>
              @if (showPreview()) {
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
    .qa__ask { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; align-items: center; margin-top: 4px }
    .qa__lang .select { width: auto; min-width: 128px }
    .qa__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0) }
    .qa__wish { min-width: 0 }
    .qa__write { white-space: nowrap }
    .qa__textfield { display: grid; gap: 6px; min-width: 0 }
    .qa__texthead { display: flex; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 650; color: var(--ink-2) }
    .qa__texthead .linklike { margin-left: auto; font-size: 12.5px }
    .qa__stale { padding: 1px 8px; border-radius: 999px; background: var(--gold-soft); color: var(--gold); font-size: 11.5px; font-style: normal; font-weight: 650 }
    .qa__text { min-height: 190px; font-size: 14px; line-height: 1.5 }
    .qa__fold { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 9px 12px; border: 1px solid var(--line);
      border-radius: 12px; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer }
    .qa__fold i { font-style: normal; color: var(--muted) }
    .qa__subject { margin: 0; font-size: 13px; font-weight: 650; overflow-wrap: anywhere }
    .qa__frame { display: block; width: 100%; height: 460px; border: 1px solid var(--line); border-radius: 12px; background: #f4efeb; pointer-events: none }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .qa__ask { grid-template-columns: minmax(0, 1fr) auto }
      .qa__lang { grid-column: 1 / -1 }
      .qa__lang .select { width: 100% }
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
  readonly text = signal('');
  /** The text before the last "Opnieuw", for one step back. */
  readonly previous = signal<string | null>(null);
  readonly writing = signal(false);
  readonly writeError = signal<string | null>(null);
  /** The ticks and language the text was written from; another tick or language makes it stale. */
  private readonly writtenFrom = signal<string | null>(null);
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
    for (const fact of view.facts) byName.set(fact.group, [...(byName.get(fact.group) ?? []), fact]);
    return [...byName.entries()].map(([name, facts]) => ({ name, facts, folded: facts.length > FOLD_AFTER + 1 ? FOLD_AFTER : facts.length }));
  });
  readonly grantLogin = computed(() => !!this.view()?.facts.some((fact) => fact.action === 'GRANT_LOGIN' && this.ticked().has(fact.key)));
  readonly stale = computed(() => {
    const from = this.writtenFrom();
    return from !== null && !!this.text().trim() && from !== this.signature();
  });
  readonly canSend = computed(() => {
    const view = this.view();
    return !!view && !view.blockers.length && !!this.text().trim() && !this.busy() && !this.writing();
  });
  readonly previewHtml = computed<SafeHtml>(() =>
    /* The server's own rendering of the quote mail (Qute, escaped), shown in a sandboxed frame without scripts. */
    this.sanitizer.bypassSecurityTrustHtml(this.preview()?.html ?? ''));

  constructor() {
    inject(DestroyRef).onDestroy(() => { if (this.previewTimer) clearTimeout(this.previewTimer); });
    effect(() => {
      const id = this.orderId();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: number): Promise<void> {
    this.view.set(null);
    this.loadError.set(null);
    try {
      const view = await this.api.facts(id);
      this.view.set(view);
      this.language.set(view.language || 'nl');
      this.ticked.set(new Set(view.facts.filter((fact) => fact.on).map((fact) => fact.key)));
    } catch (failure: unknown) {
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

  /** The ticked keys in the sheet's order and the language: what a text was written from. */
  private signature(): string {
    const view = this.view();
    const keys = view ? view.facts.filter((fact) => this.ticked().has(fact.key)).map((fact) => fact.key) : [];
    return this.language() + '|' + keys.join(',');
  }

  /** One call to Claude, on his click: the ticked facts' keys, the language and the wish. */
  async write(): Promise<void> {
    const view = this.view();
    if (!view || this.writing() || !this.ticked().size || view.blockers.length) return;
    const keys = view.facts.filter((fact) => this.ticked().has(fact.key)).map((fact) => fact.key);
    const from = this.signature();
    this.writing.set(true);
    this.writeError.set(null);
    try {
      const written = await this.api.write(view.orderId, { facts: keys, language: this.language(), wish: this.wish().trim() });
      if (this.text().trim()) this.previous.set(this.text());
      this.text.set(written.text);
      this.writtenFrom.set(from);
      this.refreshPreview(0);
    } catch (failure: unknown) {
      this.writeError.set(messageOf(failure, 'Claude kon nu niet schrijven. Probeer het opnieuw.'));
    } finally {
      this.writing.set(false);
    }
  }

  undo(): void {
    const before = this.previous();
    if (before === null) return;
    this.previous.set(this.text());
    this.text.set(before);
    this.refreshPreview(0);
  }

  edit(value: string): void {
    this.text.set(value);
    this.refreshPreview(600);
  }

  togglePreview(): void {
    this.showPreview.set(!this.showPreview());
    if (this.showPreview()) this.refreshPreview(0);
  }

  /** The whole mail as the server would build it with this text; only while the preview is open. */
  private refreshPreview(delay: number): void {
    if (!this.showPreview()) return;
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => void this.loadPreview(), delay);
  }

  private async loadPreview(): Promise<void> {
    const view = this.view();
    if (!view) return;
    const asked = ++this.previewAsked;
    this.previewError.set(null);
    try {
      const preview = await this.api.preview(view.orderId, this.text());
      if (asked === this.previewAsked) this.preview.set(preview);
    } catch (failure: unknown) {
      if (asked === this.previewAsked) this.previewError.set(messageOf(failure, 'Het voorbeeld kon niet gemaakt worden.'));
    }
  }

  /** No scripts run in the frame (sandbox without allow-scripts); same origin only to read how tall the mail is. */
  fitFrame(frame: HTMLIFrameElement): void {
    const height = frame.contentDocument?.documentElement?.scrollHeight ?? 0;
    if (height > 0) this.frameHeight.set(Math.min(4000, height + 2));
  }

  confirm(): void {
    if (!this.canSend()) return;
    this.send.emit({ extraMessage: this.text().trim(), grantLogin: this.grantLogin() });
  }
}
