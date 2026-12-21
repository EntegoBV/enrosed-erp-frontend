import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { api } from '../../core/api/api.config';
import { MailFieldPicker } from './mail-field-picker';
import { fieldAt, markedMail, type FieldScope, type FilledMail } from './mail-fields';

export interface MailReading { source: string; language: string | null; text: string }

/**
 * Both panes always describe the same version. The Dutch pane has no edit or apply path.
 * Quoted ERP values stay local. After typing we only submit the revised text on an explicit refresh.
 */
@Component({
  selector: 'app-mail-comparison',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailFieldPicker, NgTemplateOutlet],
  styleUrl: './mail-comparison.scss',
  template: `
    @if (mode() !== 'modal') {
      <div class="tools">
        <ng-content select="[controls]" />
        @if (gaps().length) {
          <button type="button" class="fill" [disabled]="locked()" (click)="picker.open()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M10 14l1-4 9-9 3 3-9 9z"/></svg>
            {{ gaps().length === 1 ? '1 veld invullen' : gaps().length + ' velden invullen' }}
          </button>
        }
        @if (undoable()) { <button type="button" class="quiet" [disabled]="locked()" (click)="undo.emit()">Invullen herstellen</button> }
        @if (foreign() && text().trim()) {
          <button type="button" class="quiet expand" (click)="open()" aria-label="Beide talen vergelijken">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M4 4l5 5m11-5-5 5M4 20l5-5m11 5-5-5"/></svg>
            Vergelijken
          </button>
        }
      </div>
      <ng-container [ngTemplateOutlet]="pair" [ngTemplateOutletContext]="{ large: false }" />
    }
    <dialog #dialog aria-label="Bericht controleren" (keydown)="$event.stopPropagation()" (click)="$event.stopPropagation()" (close)="expanded.set(false)">
      @if (expanded()) {
        <div class="bar"><strong>Bericht controleren</strong><button type="button" class="quiet" (click)="dialog.close()">Gereed</button></div>
        <div class="scroll"><ng-container [ngTemplateOutlet]="pair" [ngTemplateOutletContext]="{ large: true }" /></div>
      }
    </dialog>
    <ng-template #pair let-large="large">
      <div class="pair" [class.foreign]="foreign()">
        <section class="customer">
          <div class="heading"><span>{{ languageName() || 'Bericht' }}</span><small>Voor de ontvanger</small></div>
          @if (!large && mode() === 'editor') {
            <textarea class="textarea qa__text" aria-label="Extra bericht aan de klant" [attr.lang]="language()" [value]="text()"
              rows="6" [maxLength]="limit()" [readOnly]="locked()" [placeholder]="placeholder()"
              (input)="changed.emit($any($event.target).value)" (click)="editTap($any($event.target))"></textarea>
            @if (gaps().length) {
              <div class="fields">
                @for (gap of gaps(); track gap) { <button type="button" class="field" [disabled]="locked()" (click)="picker.open(gap)">{{ gap }}</button> }
              </div>
            }
          } @else {
            <div class="words" [attr.lang]="language()" tabindex="0" aria-label="Bericht voor de ontvanger">@for (chunk of chunks(); track $index) {@if (chunk.kind === 'field') {<button class="field" type="button" [disabled]="locked()" (click)="picker.open(chunk.text)" [attr.aria-label]="chunk.text + ' invullen'">{{ chunk.text }}</button>} @else if (chunk.kind === 'new') {<mark>{{ chunk.text }}</mark>} @else {{{ chunk.text }}}}</div>
          }
        </section>
        @if (foreign() && text().trim()) {
          <section class="reading" aria-label="Nederlandse vertaling" aria-live="polite" lang="nl">
            <div class="heading"><span>Nederlands</span><small>
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
              Alleen voor jou
            </small></div>
            @if (dutch()) {
              <div class="words">@for (chunk of readingChunks(); track $index) {@if (chunk.kind === 'field') {<button class="field" type="button" [disabled]="locked()" (click)="picker.open(chunk.text)" [attr.aria-label]="chunk.text + ' invullen vanuit Nederlands'">{{ chunk.text }}</button>} @else {{{ chunk.text }}}}</div>
            } @else if (busy()) {
              <p role="status">Nederlands vertalen…</p>
            } @else {
              @if (failed()) { <p role="status">De vertaling is niet volledig gelukt. Je bericht is bewaard.</p> }
              <button class="quiet refresh" type="button" [disabled]="locked()" (click)="refresh()">{{ failed() ? 'Opnieuw vertalen' : 'Nederlands bijwerken' }}</button>
            }
          </section>
        }
      </div>
    </ng-template>
    <app-mail-field-picker #picker [text]="text()" [gaps]="gaps()" [scope]="scope()" [limit]="limit()" (filled)="filled.emit($event)" />
  `,
})
export class MailComparison {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly picker = viewChild.required(MailFieldPicker);
  readonly mode = input<'panel' | 'editor' | 'modal'>('panel');
  readonly text = input.required<string>();
  readonly language = input.required<string | null>();
  readonly languageName = input('');
  readonly dutch = input<string | null>(null);
  readonly auto = input(false);
  readonly marks = input<readonly [number, number][]>([]);
  readonly gaps = input.required<readonly string[]>();
  readonly scope = input.required<FieldScope>();
  readonly limit = input(6000);
  readonly locked = input(false);
  readonly undoable = input(false);
  readonly placeholder = input('');
  readonly filled = output<FilledMail>();
  readonly undo = output<void>();
  readonly changed = output<string>();
  readonly read = output<MailReading>();
  readonly expanded = signal(false);
  readonly foreign = computed(() => this.language() !== 'nl');
  readonly chunks = computed(() => markedMail(this.text(), this.gaps(), this.marks()));
  readonly readingChunks = computed(() => markedMail(this.dutch() ?? '', this.gaps()));
  readonly failed = signal(false);
  readonly busy = signal(false);
  private readonly refreshFor = signal<{ source: string; language: string | null } | null>(null);

  constructor() {
    effect(onCleanup => {
      const source = this.text().trim();
      const language = this.language();
      const request = this.refreshFor();
      this.failed.set(false);
      this.busy.set(false);
      if (!source || language === 'nl' || this.dutch() || (this.mode() === 'modal' && !this.expanded())) return;
      if (!this.auto() && (request?.source !== source || request.language !== language)) return;
      this.busy.set(true);
      const sub = this.http.post<{ text: string; language: string | null; truncated: boolean }>(
        api('/api/inbox/ai/translate-text'), { text: source, to: 'nl' }
      ).subscribe({
        next: result => {
          if (this.text().trim() !== source || this.language() !== language) return;
          const text = result?.text?.trim();
          this.busy.set(false);
          if (!text || result.truncated || result.language?.toLowerCase() !== 'nl') { this.failed.set(true); return; }
          this.read.emit({ source, language, text });
        },
        error: () => { this.busy.set(false); this.failed.set(true); },
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  open(): void {
    this.expanded.set(true);
    this.modal().nativeElement.showModal();
    afterNextRender(() => this.modal().nativeElement.querySelector('button')?.focus(), { injector: this.injector });
  }

  fill(gap?: string): void { if (!this.locked()) this.picker().open(gap); }

  editTap(field: HTMLTextAreaElement): void {
    const gap = fieldAt(field, this.gaps());
    if (gap && !this.locked()) { field.blur(); this.fill(gap); }
  }

  refresh(): void {
    this.refreshFor.set({ source: this.text().trim(), language: this.language() });
  }
}
