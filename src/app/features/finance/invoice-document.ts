import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import type { InvoiceReading } from '../../core/api/invoice-reading-api';
import { MediaApi } from '../../core/api/media-api';
import type { MediaAssetSummary } from '../../core/api/media-models';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { asFile, shareFiles, shareSupported } from '../../core/api/share';
import { InvoiceFacts, factCount } from './invoice-facts';
import { MailInvoiceCard } from './mail-invoice-cards';

/*
 * The right side of "Factuur boeken" (2026-12-17): the document itself (a PDF in a frame, a photo as a picture), more
 * files as chips, "Document toevoegen"; without a document a drop area and, with a connected mailbox, the mail search.
 * The tab "Gelezen" lists all the reading holds. The files stay the sheet's; this only shows them and reports.
 */

/** One document on screen: a file still to upload, or one already on the cost. */
type Shown = { key: string; name: string; file: File | null; asset: MediaAssetSummary | null };

@Component({
  selector: 'app-invoice-document',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, InvoiceFacts, MailInvoiceCard],
  host: { '[class.is-over]': 'over()', '(dragover)': 'dragOver($event)', '(dragleave)': 'over.set(false)', '(drop)': 'drop($event)' },
  template: `
    <div class="idoc__tabs" role="tablist" aria-label="Factuur">
      <button type="button" role="tab" [attr.aria-selected]="tab() === 'doc'" (click)="tab.set('doc')">Factuur</button>
      @if (reading()) { <button type="button" role="tab" [attr.aria-selected]="tab() === 'facts'" (click)="tab.set('facts')">Gelezen <span class="idoc__count">{{ count() }}</span></button> }
      <span class="idoc__spacer"></span>
      @if (tab() === 'doc' && shown(); as file) { @if (canShare(file)) { <button class="idoc__apart" type="button" (click)="share(file)">Delen</button> } }
      @if (closable() && tab() === 'doc' && openUrl(); as url) { <a class="idoc__apart" [href]="url" target="_blank" rel="noopener">Apart openen</a> }
      @if (closable()) { <button class="idoc__close" type="button" aria-label="Factuur sluiten" (click)="closed.emit()"><span aria-hidden="true">&times;</span></button> }
    </div>
    @if (tab() === 'facts' && reading()) {
      <div class="idoc__facts"><app-invoice-facts [reading]="reading()" /></div>
    } @else if (current(); as doc) {
      @if (docs().length > 1 || !disabled()) {
        <div class="idoc__chips">
          @for (row of docs(); track row.key) {
            <span class="idoc__chip" [class.is-on]="row.key === doc.key">
              <button type="button" (click)="pick(row.key)" [title]="row.name"><app-icon [name]="isImage(row) ? 'image' : 'document'" [size]="13" /><span>{{ row.name }}</span></button>
              @if (row.file && !disabled()) { <button class="idoc__x" type="button" [attr.aria-label]="row.name + ' niet opladen'" (click)="removed.emit(row.file!)"><app-icon name="close" [size]="12" /></button> }
              @else if (row.asset && droppable() && !disabled()) { <button class="idoc__x" type="button" [attr.aria-label]="row.name + ' niet meenemen'" (click)="dropped.emit(row.asset!)"><app-icon name="close" [size]="12" /></button> }
            </span>
          }
          @if (!disabled()) { <label class="idoc__add"><app-icon name="plus" [size]="13" />Toevoegen<input type="file" multiple accept="application/pdf,image/*" (change)="pickFiles($event)" /></label> }
        </div>
      }
      <div class="idoc__view">
        @if (loadError()) { <p class="idoc__muted">{{ loadError() }}</p> }
        @else if (imageUrl()) { <img [src]="imageUrl()" [alt]="doc.name" /> }
        @else if (frameUrl()) { <iframe [src]="frameUrl()" [title]="doc.name"></iframe> }
        @else if (other()) { <p class="idoc__muted"><app-icon name="document" [size]="18" />{{ doc.name }}</p> }
        @else { <p class="idoc__muted">Laden…</p> }
      </div>
    } @else {
      <div class="idoc__empty">
        <app-icon name="document" [size]="26" />
        <b>{{ over() ? 'Laat los' : 'Sleep de factuur hierheen' }}</b>
        <span class="idoc__buttons">
          @if (phone()) { <label class="idoc__btn"><app-icon name="camera" [size]="15" />Foto maken<input type="file" accept="image/*" capture="environment" (change)="pickFiles($event)" /></label> }
          <label class="idoc__btn"><app-icon name="upload" [size]="15" />Bestand kiezen<input type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt" (change)="pickFiles($event)" /></label>
        </span>
        @if (mailKey(); as key) { <app-mail-invoice-card class="idoc__mail" [searchKey]="key" [disabled]="disabled()" (take)="taken.emit($event)" /> }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%; border-radius: 14px; background: var(--surface-2); }
    :host(.is-over) { outline: 2px dashed var(--ai-edge); outline-offset: -4px; }
    .idoc__tabs { display: flex; align-items: center; gap: 4px; padding: 6px 8px 0; flex: none; }
    .idoc__tabs [role='tab'] { min-height: 30px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--muted); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
    .idoc__tabs [role='tab'][aria-selected='true'] { background: var(--surface); color: var(--ink); box-shadow: 0 0 0 1px var(--line); }
    .idoc__count { display: inline-grid; place-items: center; min-width: 20px; height: 18px; margin-left: 2px; padding: 0 5px; border-radius: 9px; background: var(--ai-soft); color: var(--ai-ink); font-size: 11px; }
    .idoc__spacer { flex: 1; }
    .idoc__apart { color: var(--ink-2); font-size: 13px; font-weight: 600; }
    button.idoc__apart { padding: 0 4px; border: 0; background: none; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
    .idoc__close { width: 36px; height: 36px; border: 0; border-radius: 10px; background: none; color: var(--muted); font-size: 24px; line-height: 1; cursor: pointer; }
    .idoc__chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 8px 0; flex: none; }
    .idoc__chip { display: inline-flex; align-items: center; max-width: 100%; min-height: 26px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); font-size: 12px; }
    .idoc__chip.is-on { border-color: var(--ink-2); }
    .idoc__chip > button:first-child { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 220px; padding: 0 8px; border: 0; background: none; color: var(--ink); font: inherit; cursor: pointer; }
    .idoc__chip > button:first-child span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .idoc__x { display: inline-grid; place-items: center; width: 22px; height: 24px; border: 0; background: none; color: var(--muted); cursor: pointer; }
    .idoc__add, .idoc__btn { position: relative; display: inline-flex; align-items: center; gap: 5px; min-height: 26px; padding: 0 8px; border-radius: 8px; color: var(--ink-2); font-size: 12px; font-weight: 600; cursor: pointer; }
    .idoc__add input, .idoc__btn input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .idoc__add:focus-within, .idoc__btn:focus-within { outline: 2px solid var(--action); outline-offset: 1px; }
    .idoc__view { position: relative; flex: 1; min-height: 0; margin: 8px; border-radius: 10px; overflow: hidden; background: var(--surface); box-shadow: 0 0 0 1px var(--line); }
    .idoc__view iframe { display: block; width: 100%; height: 100%; border: 0; }
    .idoc__view img { display: block; width: 100%; height: 100%; object-fit: contain; background: var(--surface); }
    .idoc__muted { display: flex; align-items: center; gap: 6px; margin: 16px; color: var(--muted); font-size: 13px; }
    .idoc__facts { flex: 1; min-height: 0; overflow: auto; padding: 10px 12px; }
    .idoc__empty { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px 16px; text-align: center; color: var(--muted); }
    .idoc__empty b { color: var(--ink-2); font-size: 14px; }
    .idoc__buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    .idoc__btn { min-height: 34px; padding: 0 12px; border: 1px solid var(--line-strong); background: var(--surface); font-size: 13px; }
    .idoc__mail { align-self: stretch; margin-top: 8px; text-align: left; }
    @media (hover: hover) { .idoc__add:hover, .idoc__btn:hover { color: var(--ink); background: var(--surface); } }
  `,
})
export class InvoiceDocument {
  private readonly media = inject(MediaApi);
  private readonly sanitizer = inject(DomSanitizer);

  readonly files = input<readonly File[]>([]);
  readonly assets = input<readonly MediaAssetSummary[]>([]);
  /** The assets come along from a copied cost: they may be left out. */
  readonly droppable = input(false);
  /** The file whose reading fills the form: it comes into view when it was read. */
  readonly read = input<File | null>(null);
  readonly reading = input<InvoiceReading | null>(null);
  readonly phone = input(false);
  readonly disabled = input(false);
  /** Show "×" (the phone's full-screen view). */
  readonly closable = input(false);
  /** The mail search key when a mailbox is connected and the document is missing. */
  readonly mailKey = input<string | null>(null);
  readonly tab = model<'doc' | 'facts'>('doc');
  readonly added = output<File[]>();
  readonly removed = output<File>();
  readonly dropped = output<MediaAssetSummary>();
  readonly taken = output<File>();
  readonly closed = output<void>();

  readonly over = signal(false);
  readonly count = computed(() => (this.reading() ? factCount(this.reading()!) : 0));
  readonly docs = computed<Shown[]>(() => [
    ...this.assets().map((asset) => ({ key: `a${asset.id}`, name: asset.originalFilename || asset.name, file: null, asset })),
    ...this.files().map((file) => ({ key: this.keyOf(file), name: file.name, file, asset: null })),
  ]);
  /** One key per file object, whatever stands before it in the list. */
  private readonly keys = new WeakMap<File, string>();
  private keyCount = 0;
  private keyOf(file: File): string {
    const key = this.keys.get(file) ?? `f${++this.keyCount}`;
    this.keys.set(file, key);
    return key;
  }
  private readonly chosen = signal<string | null>(null);
  readonly current = computed(() => this.docs().find((row) => row.key === this.chosen()) ?? this.docs()[0] ?? null);

  readonly frameUrl = signal<SafeResourceUrl | null>(null);
  readonly imageUrl = signal<string | null>(null);
  readonly other = signal(false);
  /** The file on its own, for a phone's own PDF viewer (its frame shows one page). */
  readonly openUrl = signal<SafeResourceUrl | null>(null);
  /** The document on screen as a file, for Delen in the same tap. */
  readonly shown = signal<File | null>(null);
  private readonly ui = inject(Ui);

  canShare(file: File): boolean {
    return shareSupported(file.type);
  }

  share(file: File): void {
    void shareFiles([file], file.name, (text) => this.ui.toast(text));
  }
  readonly loadError = signal('');
  private objectUrl: string | null = null;
  private loading = 0;

  constructor() {
    effect(() => {
      const file = this.read();
      if (file) untracked(() => this.chosen.set(this.keyOf(file)));
    });
    effect(() => {
      const doc = this.current();
      untracked(() => void this.show(doc));
    });
    inject(DestroyRef).onDestroy(() => this.release());
  }

  isImage(row: Shown): boolean {
    return row.file ? row.file.type.startsWith('image/') : row.asset?.kind === 'IMAGE';
  }

  pick(key: string): void {
    this.chosen.set(key);
    this.tab.set('doc');
  }

  private release(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }

  private async show(doc: Shown | null): Promise<void> {
    const ticket = ++this.loading;
    this.release();
    this.frameUrl.set(null); this.imageUrl.set(null); this.openUrl.set(null); this.shown.set(null); this.other.set(false); this.loadError.set('');
    if (!doc) return;
    let blob: Blob;
    try { blob = doc.file ?? await this.media.download(doc.asset!.id); }
    catch { if (ticket === this.loading) this.loadError.set('Het document kon niet worden geladen.'); return; }
    if (ticket !== this.loading) return;
    const type = (doc.file?.type || blob.type || '').toLowerCase();
    const name = doc.name.toLowerCase();
    const image = type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/.test(name);
    const pdf = type === 'application/pdf' || name.endsWith('.pdf');
    if (!image && !pdf) { this.other.set(true); return; }
    this.shown.set(asFile(blob, doc.name, pdf ? 'application/pdf' : type || blob.type));
    this.objectUrl = URL.createObjectURL(pdf && blob.type !== 'application/pdf' ? new Blob([blob], { type: 'application/pdf' }) : blob);
    this.openUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.objectUrl));
    if (image) this.imageUrl.set(this.objectUrl);
    else this.frameUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(`${this.objectUrl}#navpanes=0&view=FitH`));
  }

  pickFiles(event: Event): void {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    field.value = '';
    if (files.length) this.added.emit(files);
  }

  dragOver(event: DragEvent): void {
    if (this.disabled() || !event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    this.over.set(true);
  }

  drop(event: DragEvent): void {
    this.over.set(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length || this.disabled()) return;
    event.preventDefault();
    event.stopPropagation();
    this.added.emit(files);
  }
}
