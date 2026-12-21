import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import {
  QuoteSendAiApi, type QuoteBackground, type QuoteAdvice, type QuoteChoices, type QuoteSource, type QuoteAiFact, type QuoteAiFacts, type QuoteAiSend, type QuoteMailPreview, type QuoteStyle, type QuoteText,
} from '../../core/api/quote-send-ai-api';
import { messageOf } from '../../core/api/errors';
import { Sheet } from '../../shared/ui';
import { MailComparison, type MailReading } from '../../shared/mail/mail-comparison';
import { MailFieldPicker } from '../../shared/mail/mail-field-picker';
import { fieldAt, mailFields, pairedDutch, type FilledMail } from '../../shared/mail/mail-fields';
import { QuoteDraft, type DraftOrigin } from './quote-ai-draft';

/** The facts of one group as the sheet lists them; a long group shows its first rows until opened. */
interface FactGroup { name: string; facts: QuoteAiFact[]; folded: number }

/** A group longer than this shows its first rows and "+ N meer". */
const FOLD_AFTER = 3;

function emptyVersions() {
  return { current: new QuoteDraft(), previous: null as QuoteDraft | null, list: [] as QuoteDraft[] };
}

/**
 * The quote's extra message, from selected facts or a Dutch draft. Both modes keep their own text and undo step.
 * Only the editable customer message goes to the mail preview and to the host's existing send path.
 */
@Component({
  selector: 'app-quote-send-ai',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, MailComparison, MailFieldPicker],
  templateUrl: './quote-send-ai.html',
  styleUrl: './quote-send-ai.scss',
})
export class QuoteSendAi {
  private readonly injector = inject(Injector);
  private readonly result = viewChild<ElementRef<HTMLElement>>('result');
  private readonly comparison = viewChild(MailComparison);

  fillFirst(): void { this.comparison()?.fill(); }

  private readonly sourcePicker = viewChild<MailFieldPicker>('sourcePicker');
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
  readonly panel = signal<'compose' | 'message' | 'preview'>('compose');
  readonly tab = signal<'quote' | 'erp' | 'mail'>('quote');
  readonly mode = signal<'start' | 'edit'>('start');
  readonly context = signal<QuoteBackground | null>(null);
  readonly contextError = signal('');
  readonly refreshing = signal(false);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly goal = signal<QuoteChoices['goal']>('OFFER');
  readonly tone = signal<QuoteChoices['tone']>('BUSINESS');
  readonly advice = signal<{ data: QuoteAdvice; stamp: string } | null>(null);
  readonly adviceBusy = signal(false);
  readonly adviceError = signal('');
  readonly adviceOpen = signal(true);
  readonly editWish = signal('');
  readonly copied = signal(false);
  readonly customer = computed(() => this.context()?.customer || this.view()?.to?.split('@')[0] || 'Klant');
  readonly initials = computed(() => this.customer().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase());
  readonly mails = computed(() => this.context()?.sources.filter(row => row.kind !== 'ERP') ?? []);
  readonly earlier = computed(() => this.context()?.sources.filter(row => row.kind === 'ERP') ?? []);
  readonly sources = computed(() => this.tab() === 'mail' ? this.mails() : this.earlier());
  readonly chosen = computed(() => this.context()?.sources.filter(row => this.selected().has(row.key)) ?? []);
  readonly mailCount = computed(() => this.chosen().filter(row => row.kind !== 'ERP').length);
  readonly erpCount = computed(() => this.chosen().length - this.mailCount());
  readonly lastQuestion = computed(() => this.mails().find(row => row.kind === 'IN'));
  readonly selections = computed(() => this.view()?.facts.filter(row => !row.action && this.ticked().has(row.key)) ?? []);
  readonly login = computed(() => this.view()?.facts.find(row => row.action === 'GRANT_LOGIN'));
  readonly reference = computed<QuoteChoices | undefined>(() => {
    const current = this.context();
    return current ? { stamp: current.stamp, goal: this.goal(), tone: this.tone(), sources: this.chosen().map(row => row.key) } : undefined;
  });
  readonly contextKey = computed(() => JSON.stringify(this.reference() ?? {}));
  readonly currentAdvice = computed(() => this.advice()?.stamp === this.contextKey() ? this.advice()?.data ?? null : null);
  readonly recommendations = computed(() => (this.currentAdvice()?.picks ?? []).flatMap(pick => {
    const fact = this.view()?.facts.find(entry => entry.key === pick.factKey && !entry.action);
    const source = this.chosen().find(entry => entry.key === pick.sourceKey);
    return fact ? [{ fact, why: pick.why, source }] : [];
  }));
  readonly goals = [
    { id: 'OFFER', name: 'Offerte toelichten' }, { id: 'REPLY', name: 'Vraag beantwoorden' },
    { id: 'FOLLOW_UP', name: 'Klant opvolgen' }, { id: 'DELIVERY', name: 'Levering bespreken' },
  ] as const;
  readonly tones = [
    { id: 'BUSINESS', name: 'Zakelijk' }, { id: 'WARM', name: 'Persoonlijk' }, { id: 'SHORT', name: 'Kort en direct' },
  ] as const;
  readonly editing = computed(() => !!this.draft().origin || !!this.text() || this.mode() === 'edit');
  readonly canPreview = computed(() => !!this.view() && !this.outdated() && !this.fields().length && !this.locked());
  readonly choiceWords = computed(() => {
    if (this.own()) return 'Alleen je eigen tekst en schrijfwens';
    const count = this.selections().length;
    return [count + (count === 1 ? ' offertepunt' : ' offertepunten'),
      this.erpCount() ? this.erpCount() + (this.erpCount() === 1 ? ' document' : ' documenten') : '',
      this.mailCount() ? this.mailCount() + (this.mailCount() === 1 ? ' mail' : ' mails') : 'geen eerdere mail'].filter(Boolean).join(' · ');
  });
  readonly approvedAddress = signal(true);
  readonly factsChanged = signal(false);
  readonly outputLanguage = computed(() => this.draft().origin?.language ?? this.language());
  readonly languageName = computed(() => this.view()?.languages.find(row => row.code === this.outputLanguage())?.label ?? this.outputLanguage().toUpperCase());
  readonly fields = computed(() => {
    const origin = this.draft().origin;
    return mailFields(this.text(), origin?.source ?? (origin?.facts !== undefined ? '' : this.text()));
  });
  readonly sourceFields = computed(() => mailFields(this.source(), this.source()));
  readonly scope = computed(() => ({ quoteId: this.orderId(), to: this.view()?.to ? [this.view()!.to!] : [] }));
  readonly dutch = computed(() => {
    const value = this.draft().dutch();
    return value?.state === 'ready' ? value.text : null;
  });
  readonly autoReview = computed(() => !!this.draft().origin && !this.draft().fromFields && this.draft().initial === this.text() && !this.outdated());
  readonly actions = [
    { style: 'IMPROVE', label: 'Verbeteren' }, { style: 'SHORTER', label: 'Korter' },
    { style: 'FRIENDLY', label: 'Vriendelijker' }, { style: 'FORMAL', label: 'Zakelijker' },
  ] as const;
  readonly writing = signal(false);
  readonly locked = computed(() => this.writing() || this.busy() || this.adviceBusy() || this.refreshing());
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
      if (fact.action || this.own()) continue;
      byName.set(fact.group, [...(byName.get(fact.group) ?? []), fact]);
    }
    return [...byName.entries()].map(([name, facts]) => ({ name, facts, folded: facts.length > FOLD_AFTER + 1 ? FOLD_AFTER : facts.length }));
  });
  readonly grantLogin = computed(() => !!this.view()?.facts.some((fact) => fact.action === 'GRANT_LOGIN' && this.ticked().has(fact.key)));
  readonly keys = computed(() => this.view()?.facts.filter(fact => this.ticked().has(fact.key)).map(fact => fact.key) ?? []);
  readonly staleFacts = computed(() => {
    const facts = this.draft().origin?.facts;
    return facts != null && !!this.text().trim() && (this.factsChanged() || facts !== this.keys().join(',')
      || this.draft().origin?.settings !== this.contextKey());
  });
  readonly changedSource = computed(() => {
    const source = this.draft().origin?.source;
    return source != null && source !== this.source().trim();
  });
  readonly outdated = computed(() => {
    const origin = this.draft().origin;
    if (!origin || !this.text().trim()) return null;
    if (this.staleFacts()) return 'Je selectie is gewijzigd. Maak het bericht opnieuw of herstel je keuze.';
    if (origin.language !== this.language()) return 'De taal is gewijzigd. Maak het bericht opnieuw of kies de vorige taal.';
    if (this.changedSource()) return 'Je Nederlandse tekst is gewijzigd. Maak het klantbericht opnieuw.';
    return null;
  });
  readonly canUseAi = computed(() => {
    const view = this.view();
    return !!view?.available && !view.blockers.length && this.approvedAddress() && !this.locked();
  });
  readonly canWrite = computed(() => this.canUseAi() && (this.own() ? !!this.source().trim() : this.keys().length > 0 && this.keys().length <= 40));
  readonly canSend = computed(() => {
    const view = this.view();
    return !!view && this.approvedAddress() && !view.blockers.length && !!this.text().trim() && !this.locked() && !this.outdated() && !this.fields().length;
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
    this.panel.set('compose');
    this.tab.set('quote');
    this.selected.set(new Set());
    this.expanded.set(new Set());
    this.approvedAddress.set(true);
    this.context.set(null);
    this.advice.set(null);
    this.adviceError.set('');
    this.contextError.set('');
    this.adviceBusy.set(false);
    this.refreshing.set(false);
    this.factsChanged.set(false);
    this.goal.set('OFFER');
    this.tone.set('BUSINESS');
    this.setMode(false);
    try {
      const [view, context] = await Promise.all([this.api.facts(id), this.api.context(id).catch(() => null)]);
      if (this.destroyRef.destroyed || this.orderId() !== id) return;
      if (view.orderId !== id) { this.loadError.set('Het dossier is gewijzigd. Open de offerte opnieuw.'); return; }
      this.view.set(view);
      this.language.set(view.language || 'nl');
      this.ticked.set(new Set(view.facts.filter((fact) => fact.on && fact.action == null).map((fact) => fact.key)));
      if (this.view() === view && !this.destroyRef.destroyed) this.keepContext(context, view);
    } catch (failure: unknown) {
      if (this.destroyRef.destroyed || this.orderId() !== id) return;
      this.loadError.set(failure instanceof HttpErrorResponse && failure.status === 404
        ? 'Deze server kent Versturen met AI nog niet.'
        : messageOf(failure, 'De feiten konden niet geladen worden.'));
    }
  }

  private keepContext(context: QuoteBackground | null, view: QuoteAiFacts): void {
    if (!context?.stamp || !Array.isArray(context.sources)) {
      this.contextError.set('Eerdere mails en documenten zijn nu niet beschikbaar. Je kunt de offerte blijven gebruiken.');
      return;
    }
    if (context.orderId !== view.orderId || (context.recipient ?? '').trim().toLowerCase() !== (view.to ?? '').trim().toLowerCase()) {
      this.approvedAddress.set(false);
      return;
    }
    this.context.set(context);
    this.contextError.set('');
    this.selected.set(new Set(context.sources.filter(row => this.selected().has(row.key)).map(row => row.key)));
  }

  async reload(): Promise<void> {
    if (this.locked()) return;
    const before = this.view();
    const id = this.orderId();
    if (!before) { await this.load(id); return; }
    this.refreshing.set(true);
    this.advice.set(null);
    this.contextError.set('');
    try {
      const [view, background] = await Promise.all([this.api.facts(id), this.api.context(id)]);
      if (this.destroyRef.destroyed || this.view() !== before || this.orderId() !== id) return;
      if (view.orderId !== id || view.to !== before.to || view.number !== before.number) { this.approvedAddress.set(false); return; }
      const relevant = (model: QuoteAiFacts) => model.facts.filter(fact => this.ticked().has(fact.key));
      if (this.fromFacts().current.origin && JSON.stringify(relevant(view)) !== JSON.stringify(relevant(before))) this.factsChanged.set(true);
      this.ticked.set(new Set(relevant(view).map(entry => entry.key)));
      this.view.set(view);
      this.keepContext(background, view);
      this.refreshPreview(0);
    } catch {
      this.contextError.set('Vernieuwen is niet gelukt. De vorige gegevens staan er nog.');
    } finally { if (id === this.orderId()) this.refreshing.set(false); }
  }

  date(iso: string | null): string {
    if (!iso) return '';
    const when = new Date(iso + 'T12:00:00');
    return Number.isNaN(when.valueOf()) ? iso : when.toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  toggleSource(key: string): void {
    if (this.locked()) return;
    const next = new Set(this.selected());
    if (next.has(key)) next.delete(key);
    else if (next.size < 8) next.add(key);
    else { this.writeError.set('Kies maximaal acht eerdere mails en documenten.'); return; }
    this.selected.set(next);
    this.selectionChanged();
  }

  selectRecent(): void {
    if (this.locked()) return;
    const rows = this.mails().filter(entry => entry.recommended).slice(0, 3);
    const pick = rows.length ? rows : this.mails().slice(0, 1);
    const next = new Set(this.selected());
    for (const row of pick) if (next.size < 8) next.add(row.key);
    this.selected.set(next);
    this.selectionChanged();
  }

  clearTab(): void {
    if (this.tab() === 'quote') this.ticked.set(new Set(this.view()?.facts.filter(fact => fact.action ? this.ticked().has(fact.key) : fact.on).map(item => item.key)));
    else this.selected.set(new Set(this.chosen().filter(row => !this.sources().includes(row)).map(item => item.key)));
    this.selectionChanged();
  }

  expand(row: QuoteSource): void {
    const open = new Set(this.expanded());
    if (open.has(row.key)) open.delete(row.key); else open.add(row.key);
    this.expanded.set(open);
  }

  selectionChanged(): void {
    this.writeError.set(null);
    this.adviceError.set('');
    if (this.showPreview()) this.navigate('compose');
    this.refreshPreview(0);
  }

  async advise(): Promise<void> {
    const context = this.reference();
    if (!context || !this.canUseAi() || this.own()) return;
    const current = this.view();
    const stamp = this.contextKey();
    this.adviceBusy.set(true);
    this.adviceError.set('');
    this.adviceOpen.set(true);
    this.navigate('message');
    try {
      const data = await this.api.advice(this.orderId(), context);
      if (!data?.picks?.length || !data.summary) throw new Error('incomplete');
      if (this.view() === current && this.contextKey() === stamp && !this.destroyRef.destroyed) this.advice.set({ data, stamp });
    } catch (failure) {
      if (this.view() === current) this.adviceError.set(messageOf(failure, 'Geen advies ontvangen. Kies zelf wat je wilt vermelden of probeer het opnieuw.'));
    } finally { if (this.view() === current) this.adviceBusy.set(false); }
  }

  acceptAdvice(): void {
    if (!this.recommendations().length) return;
    const choice = new Set(this.ticked());
    for (const row of this.recommendations()) if (choice.size < 40) choice.add(row.fact.key);
    this.ticked.set(choice);
    this.tab.set('quote');
    this.selectionChanged();
  }

  navigate(panel: 'compose' | 'message' | 'preview'): void {
    if (panel === 'preview' && !this.canPreview()) return;
    this.panel.set(panel);
    this.showPreview.set(panel === 'preview');
    this.refreshPreview(0);
    afterNextRender(() => this.result()?.nativeElement.scrollTo(0, 0), { injector: this.injector });
  }

  async copy(): Promise<void> {
    if (this.fields().length || this.outdated()) return;
    try {
      await navigator.clipboard.writeText(this.text().trim());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1600);
    } catch { this.writeError.set('Selecteer en kopieer de klanttekst handmatig.'); }
  }

  /** "+ 5 meer", and how many of them are ticked: hidden rows still go to Claude. */
  moreLabel(group: FactGroup): string {
    const hidden = group.facts.slice(group.folded);
    const on = hidden.filter((fact) => this.ticked().has(fact.key)).length;
    return `+ ${hidden.length} meer` + (on === 0 ? '' : on === hidden.length ? ' · aangevinkt' : ` · ${on} aangevinkt`);
  }

  toggle(key: string): void {
    const next = new Set(this.ticked());
    if (next.has(key)) next.delete(key);
    else if (next.size < 40) next.add(key);
    else { this.writeError.set('Kies maximaal 40 offertepunten.'); return; }
    this.ticked.set(next);
    this.selectionChanged();
  }

  open(group: string): void {
    this.opened.set(new Set([...this.opened(), group]));
  }

  setMode(own: boolean): void {
    this.own.set(own);
    this.panel.set('compose');
    this.mode.set('start');
    this.copied.set(false);
    this.writeError.set(null);
    this.wish.set('');
    this.editWish.set('');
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
      const context = this.reference();
      await this.generate({ language, facts: facts.join(','), settings: this.contextKey() }, async () => {
        const written = await this.api.write(id, { facts, language, wish, context });
        if (written.language !== language || written.facts.length !== facts.length || !written.facts.every(key => facts.includes(key))) {
          throw new Error('selection changed');
        }
        return { text: written.text, truncated: false };
      });
    }
  }

  async translateDraft(): Promise<void> {
    const text = this.text().trim();
    const language = this.language();
    if (!this.canUseAi() || this.changedSource() || this.staleFacts() || !text || language === this.outputLanguage()) return;
    await this.generate({ ...this.draft().origin, language }, () => this.api.translate(text, language));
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
    this.copied.set(false);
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
      if (origin.facts != null) this.factsChanged.set(false);
      this.setVersions(current, previous);
      this.adviceOpen.set(false);
      this.mode.set('edit');
      this.navigate('message');
    } catch (failure: unknown) {
      if (view === this.view()) this.writeError.set(messageOf(failure, 'Claude kon nu niet schrijven. Probeer het opnieuw.'));
    } finally {
      if (view === this.view()) this.writing.set(false);
    }
  }

  private setVersions(current: QuoteDraft, previous: QuoteDraft | null): void {
    const list = [...new Set([current, ...(previous ? [previous] : []), ...this.versions().list])].slice(0, 8);
    (this.own() ? this.fromSource : this.fromFacts).set({ current, previous, list });
    this.refreshPreview(0);
  }

  reading(reading: MailReading): void {
    if (this.outputLanguage() !== reading.language) return;
    if (!this.draft().origin && this.text().trim() === reading.source) {
      this.setVersions(new QuoteDraft(this.text(), { language: this.language() }, true), this.versions().previous);
    }
    this.draft().keepDutch(reading.source, reading.text);
  }

  fill(edit: FilledMail): void {
    if (this.locked() || this.outdated() || this.text() !== edit.original) return;
    const previous = this.draft();
    const next = new QuoteDraft(edit.text, previous.origin ?? { language: this.language() }, true);
    const paired = pairedDutch(this.dutch(), edit);
    if (paired) next.keepDutch(edit.text.trim(), paired);
    this.setVersions(next, previous);
  }

  sourceTap(field: HTMLTextAreaElement): void {
    if (this.locked()) return;
    const gap = fieldAt(field, this.sourceFields());
    if (gap) { field.blur(); this.sourcePicker()?.open(gap); }
  }

  restoreVersion(value: string): void {
    const next = this.versions().list[Number(value)];
    if (!next || next === this.draft() || this.locked() || this.changedSource()) return;
    this.restore(next);
  }

  private restore(previous: QuoteDraft): void {
    const current = this.draft();
    if (previous.origin) this.language.set(previous.origin.language);
    if (previous.origin?.source != null) this.source.set(previous.origin.source);
    this.writeError.set(null);
    this.setVersions(previous, current);
  }

  undo(): void {
    const previous = this.versions().previous;
    if (previous && !this.locked() && !this.changedSource()) this.restore(previous);
  }

  edit(value: string): void {
    if (!this.draft().origin && value.trim()) {
      this.setVersions(new QuoteDraft(value, { language: this.language() }, true), this.versions().previous);
    } else this.draft().text.set(value);
    this.refreshPreview(600);
  }

  editSource(value: string): void {
    const changed = this.changedSource();
    this.source.set(value);
    if (changed !== this.changedSource()) {
      if (this.showPreview()) this.navigate('compose');
      this.refreshPreview(0);
    }
  }

  changeLanguage(language: string): void {
    this.language.set(language);
    if (this.outdated()) this.navigate('compose');
    this.refreshPreview(0);
  }

  /** Drop the previous HTML immediately so a late preview cannot be mistaken for a new draft. */
  private refreshPreview(delay: number): void {
    if (this.fields().length) this.showPreview.set(false);
    if (this.previewTimer) clearTimeout(this.previewTimer);
    const asked = ++this.previewAsked;
    this.preview.set(null);
    this.previewError.set(null);
    if (this.showPreview() && !this.outdated() && !this.fields().length) this.previewTimer = setTimeout(() => void this.loadPreview(asked), delay);
  }

  private async loadPreview(asked: number): Promise<void> {
    const view = this.view();
    if (!view) return;
    try {
      const preview = await this.api.preview(view.orderId, this.text().trim(), this.language());
      if (asked === this.previewAsked && view === this.view()) {
        if ((preview.to || '').trim().toLowerCase() !== (view.to || '').trim().toLowerCase()) {
          this.approvedAddress.set(false);
          this.previewError.set('Het e-mailadres is gewijzigd. Open de offerte opnieuw.');
          return;
        }
        this.preview.set(preview);
      }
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
