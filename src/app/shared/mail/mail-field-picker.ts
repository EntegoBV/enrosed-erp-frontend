import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { api } from '../../core/api/api.config';
import { fieldName, mailFields, substitute, type FieldChoice, type FieldScope, type FieldSuggestions, type FilledMail, type Substitution } from './mail-fields';
import type { Subscription } from 'rxjs';

@Component({
  selector: 'app-mail-field-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './mail-field-picker.scss',
  template: `
    <dialog #dialog aria-label="Invulvelden aanvullen" (close)="clear()" (keydown)="$event.stopPropagation()" (click)="$event.stopPropagation()">
      @if (current(); as gap) {
        <div class="top">
          <div class="count" aria-live="polite">
            <small>Invullen · {{ changes().length + 1 }} van {{ sequence().length }}</small>
            <h3 #title tabindex="-1">{{ name(gap) }}</h3>
          </div>
          @if (changes().length) {
            <button type="button" class="link" (click)="previous()">Terug</button>
          }
          <button type="button" class="close" (click)="dialog.close()" aria-label="Annuleren">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>
        <div class="progress"><i [style.width.%]="(changes().length + 1) * 100 / sequence().length"></i></div>
        <div class="body" #scroller>
          @if (snippet(); as line) {
            <p class="context">{{ line.before }}<mark>{{ gap }}</mark>{{ line.after }}</p>
            @if (line.count > 1) { <p class="hint">Je keuze geldt voor alle {{ line.count }} plekken met dit veld.</p> }
          }
          <div class="head">
            <div class="count"><small>Uit ERP</small>
              @if (data()?.relation; as name) { <b>{{ name }}</b> }
            </div>
            @if (data()?.choices?.length) {
              <button type="button" class="link" [attr.aria-expanded]="browse()" (click)="toggleBrowse()">{{ browse() ? 'Suggesties' : 'Alles bekijken' }}</button>
            }
          </div>
          @if (loading()) {
            <p class="hint" role="status">Suggesties ophalen…</p>
          } @else if (error()) {
            <div class="head">
              <p class="hint">ERP is nu niet bereikbaar. Je kunt zelf invullen.</p>
              <button class="link" type="button" (click)="lookup()">Opnieuw</button>
            </div>
          } @else {
            @if (browse()) {
              <input type="search" aria-label="ERP-gegevens doorzoeken" placeholder="Zoek op nummer, product of naam" autocomplete="off"
                [value]="query()" (input)="query.set($any($event.target).value)" />
            }
            <div class="options">
              @for (choice of options(); track $index) {
                <button class="option" type="button" (click)="select(choice)">
                  <span><strong>{{ choice.value }}</strong><small>{{ choice.label }} · {{ choice.source }}</small></span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l7 7-7 7"/></svg>
                </button>
              } @empty {
                <p class="hint">{{ browse() ? 'Geen zoekresultaten.' : data()?.relation ? 'Geen passende suggestie. Kies een ander gegeven of vul zelf in.' : 'Geen eenduidige relatie gevonden. Vul zelf een waarde in.' }}</p>
              }
            </div>
          }
        </div>
        <div class="manual">
          <label><span>Zelf invullen</span>
            <span class="row"><input #own [value]="value()" (input)="value.set($any($event.target).value)" (keydown.enter)="enter($any($event))"
              [placeholder]="name(gap)" maxlength="500" enterkeyhint="done" autocomplete="off" />
              <button type="button" class="primary" [disabled]="!value().trim()" (click)="apply(value(), false)">{{ changes().length + 1 === sequence().length ? 'Invullen' : 'Volgende' }}</button>
            </span>
          </label>
          @if (problem()) { <p role="alert">{{ problem() }}</p> }
          @if (changes().length) {
            <button type="button" class="link" (click)="finish(changes())">Overige velden later invullen</button>
          }
        </div>
      }
    </dialog>
  `,
})
export class MailFieldPicker {
  readonly text = input.required<string>();
  readonly gaps = input.required<readonly string[]>();
  readonly scope = input.required<FieldScope>();
  readonly limit = input(6000);
  readonly filled = output<FilledMail>();
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly manual = viewChild<ElementRef<HTMLInputElement>>('own');
  private readonly injector = inject(Injector);
  private readonly http = inject(HttpClient);
  private request?: Subscription;
  private readonly snapshot = signal('');
  private readonly identity = computed(() => JSON.stringify([this.scope(), this.text(), this.gaps()]));
  readonly data = signal<FieldSuggestions | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly problem = signal('');
  readonly name = fieldName;
  readonly browse = signal(false);
  readonly query = signal('');
  readonly value = signal('');
  readonly sequence = signal<string[]>([]);
  readonly changes = signal<Substitution[]>([]);
  readonly current = computed(() => this.sequence()[this.changes().length] ?? '');
  readonly snippet = computed(() => {
    const gap = this.current();
    const text = substitute(this.text(), this.changes());
    const pos = text.indexOf(gap);
    if (!gap || pos < 0) return null;
    const end = pos + gap.length;
    return {
      before: (pos > 70 ? '…' : '') + text.slice(Math.max(0, pos - 70), pos),
      after: text.slice(end, end + 74) + (text.length > end + 74 ? '…' : ''),
      count: text.split(gap).length - 1,
    };
  });
  readonly options = computed<FieldChoice[]>(() => {
    const source = this.data();
    if (!source) return [];
    if (!this.browse()) {
      const match = source.matches?.[this.current()] ?? [];
      return match.flatMap(kind => source.choices.filter(item => item.kind === kind)).slice(0, 6);
    }
    const query = this.query().toLocaleLowerCase().trim();
    return source.choices.filter(item => [item.value, item.label, item.source].join(' ').toLocaleLowerCase().includes(query));
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    effect(() => {
      if (this.snapshot() && this.identity() !== this.snapshot()) this.modal().nativeElement.close();
    });
  }

  open(first = this.gaps()[0]): void {
    if (!first || !this.gaps().includes(first)) return;
    this.clear();
    this.snapshot.set(this.identity());
    this.sequence.set([first, ...this.gaps().filter(gap => gap !== first)]);
    this.resetStep();
    this.lookup();
    this.modal().nativeElement.showModal();
  }

  clear(): void {
    this.request?.unsubscribe();
    this.snapshot.set('');
    this.data.set(null);
    this.sequence.set([]);
    this.changes.set([]);
  }

  lookup(): void {
    this.request?.unsubscribe();
    this.error.set(false);
    this.loading.set(true);
    const scope = this.scope();
    if (!scope.threadId && !scope.quoteId && !scope.to.length) { this.loading.set(false); return; }
    this.request = this.http.post<FieldSuggestions>(api('/api/inbox/ai/fields'), { ...scope, gaps: this.sequence().slice(0, 50) }).subscribe({
      next: data => { this.loading.set(false); this.data.set(data); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }

  private resetStep(): void {
    this.browse.set(false);
    this.query.set('');
    this.value.set('');
    this.problem.set('');
    afterNextRender(() => {
      this.scroller()?.nativeElement.scrollTo(0, 0);
      this.title()?.nativeElement.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  toggleBrowse(): void {
    this.browse.set(!this.browse());
    this.query.set('');
  }

  previous(): void {
    this.changes.update(list => list.slice(0, -1));
    this.resetStep();
  }

  select(choice: FieldChoice): void {
    this.apply(choice.value, choice.kind !== 'product');
  }

  enter(event: KeyboardEvent): void {
    if (event.isComposing) return;
    event.preventDefault();
    this.apply(this.value(), false);
  }

  apply(value: string, literal: boolean): void {
    const gap = this.current();
    value = value.trim();
    if (!value || !gap || this.identity() !== this.snapshot()) return;
    if (mailFields(value).length) { this.problem.set('Vul hier de waarde zelf in.'); return; }
    const list = [...this.changes(), { gap, value, literal: literal || /^[\d .,€+/\-]+$/u.test(value) }];
    if (substitute(this.text(), list).length > this.limit()) {
      this.problem.set('Het bericht wordt langer dan ' + this.limit().toLocaleString('nl-BE') + ' tekens.');
      return;
    }
    this.manual()?.nativeElement.blur();
    if (list.length === this.sequence().length) this.finish(list);
    else { this.changes.set(list); this.resetStep(); }
  }

  finish(changes: Substitution[]): void {
    if (!changes.length || this.identity() !== this.snapshot()) return;
    const original = this.text();
    this.modal().nativeElement.close();
    this.filled.emit({ original, text: substitute(original, changes), changes });
  }
}
