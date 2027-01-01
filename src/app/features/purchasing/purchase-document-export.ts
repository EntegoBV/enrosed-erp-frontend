import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import type { PurchaseDocument } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { Sheet } from '../../shared/ui';
import { archiveEntry, documentSize } from './purchase-document-queue';

@Component({
  selector: 'app-purchase-document-export',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    <app-sheet title="Documenten selecteren" variant="ios" (closed)="close()">
      <div body class="selection">
        <strong>{{ number() }}</strong>
        <div class="summary">
          <span aria-live="polite">{{ picked().length }} van {{ documents().length }} gekozen @if (picked().length) { · {{ total() }} }</span>
          <button type="button" class="linklike" (click)="toggleAll()" [disabled]="!!progress()">
            {{ picked().length === documents().length ? 'Wis selectie' : 'Alles kiezen' }}
          </button>
        </div>
        @if (progress()) { <p role="status">{{ progress() }}</p> }
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @for (doc of documents(); track doc.id) {
          <label>
            <input type="checkbox" [checked]="selected().has(doc.id)" [disabled]="!!progress()" (change)="toggle(doc.id)" />
            <span><b>{{ doc.label || doc.originalFilename }}</b>
              <small>{{ doc.kindLabel }} · {{ size(doc.sizeBytes) }}@if (doc.label && doc.label !== doc.originalFilename) { · {{ doc.originalFilename }} }</small>
            </span>
          </label>
        }
      </div>
      <div foot style="display:contents">
        <button type="button" class="btn" [disabled]="!!progress()" (click)="close()">Annuleren</button>
        <button type="button" class="btn btn--primary" [disabled]="!!progress() || !picked().length" (click)="download()">
          {{ progress() ? 'Bezig…' : picked().length > 1 ? 'ZIP downloaden' : 'Downloaden' }}
        </button>
      </div>
    </app-sheet>
  `,
  styles: `
    .selection{font-size:14px;line-height:1.45;color:var(--ink);overflow-wrap:anywhere}
    .summary{display:flex;align-items:center;justify-content:space-between;gap:4px 12px;flex-wrap:wrap}
    .summary button{min-height:44px;font-size:14px}
    label{display:flex;gap:12px;align-items:center;min-height:58px;padding:10px 0;border-top:1px solid var(--line);cursor:pointer}
    input{accent-color:var(--rose-dark);width:22px;height:22px;flex:none}
    small{display:block;color:var(--muted);font-size:12px;margin-top:3px}
    p[role=alert]{color:var(--danger)}
    @media(max-width:680px),(hover:none) and (max-width:1024px){.selection{padding-inline:16px}}
  `,
})
export class PurchaseDocumentExport {
  readonly number = input.required<string>();
  readonly documents = input.required<readonly PurchaseDocument[]>();
  readonly closed = output<void>();
  readonly selected = signal(new Set<number>());
  readonly progress = signal('');
  readonly error = signal('');
  readonly size = documentSize;
  readonly picked = computed(() => this.documents().filter(doc => this.selected().has(doc.id)));
  readonly total = computed(() => documentSize(this.picked().reduce((sum, doc) => sum + doc.sizeBytes, 0)));
  private readonly sourcing = inject(SourcingApi);
  private readonly destroy = inject(DestroyRef);

  close(): void { if (!this.progress()) this.closed.emit(); }

  toggle(id: number): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  toggleAll(): void {
    this.selected.set(new Set(this.picked().length === this.documents().length ? [] : this.documents().map(doc => doc.id)));
  }

  /** A multi-file selection results in one download. Stream entries into the ZIP in the displayed order. */
  async download(): Promise<void> {
    const docs = this.picked();
    if (!docs.length || this.progress()) return;
    this.error.set('');
    this.progress.set('Download voorbereiden…');
    try {
      if (docs.length === 1) {
        const doc = docs[0];
        const blob = await this.sourcing.documentFile(doc.orderId, doc.id);
        if (!this.destroy.destroyed) saveBlob(blob, doc.originalFilename);
      } else {
        const {Zip, ZipPassThrough} = await import('fflate');
        const parts: BlobPart[] = [];
        let complete = false;
        const zip = new Zip((error, chunk, last) => {
          if (error) throw error;
          parts.push(new Blob([chunk.slice().buffer]));
          complete = last;
        });
        try {
          for (const [index, doc] of docs.entries()) {
            if (this.destroy.destroyed) return;
            this.progress.set('ZIP voorbereiden · ' + (index + 1) + ' van ' + docs.length);
            const blob = await this.sourcing.documentFile(doc.orderId, doc.id);
            const entry = new ZipPassThrough(archiveEntry(doc));
            zip.add(entry);
            entry.push(new Uint8Array(await blob.arrayBuffer()), true);
          }
          zip.end();
          if (!complete) throw Error();
          if (!this.destroy.destroyed) saveBlob(new Blob(parts, {type: 'application/zip'}), this.number() + '-dossier.zip');
        } finally { zip.terminate(); }
      }
      if (!this.destroy.destroyed) this.closed.emit();
    } catch (failure) {
      this.error.set(messageOf(failure, 'Download mislukt. Je selectie is bewaard. Probeer opnieuw.'));
    } finally { this.progress.set(''); }
  }
}
