import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { messageOf } from '../../core/api/errors';
import { MediaApi } from '../../core/api/media-api';
import type { MediaAssetSummary } from '../../core/api/media-models';
import type { DocumentKind, PurchaseDocument } from '../../core/api/models';
import { SourcingApi } from '../../core/api/sourcing-api';
import { FilePicker } from '../../shared/file-picker';
import { imageAsPdf, isInvoiceKind } from '../../shared/image-to-pdf';
import { Sheet, Ui } from '../../shared/ui';
import { PurchaseDocumentPicker } from './purchase-document-picker';
import {
  appendDocuments, batchIssue, BILL_ACCEPT, DOCUMENT_ACCEPT, DOCUMENT_KINDS, documentSize, documentSlots,
  fileIssue, type DocumentBatch, type DossierFile,
} from './purchase-document-queue';

/** One review step for the desk, the phone and the B/L reader. Each confirmed file leaves the queue immediately. */
@Component({
  selector: 'app-purchase-document-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Sheet, PurchaseDocumentPicker, FilePicker],
  template: `
    <app-sheet [title]="fixedBill() ? 'B/L toevoegen' : 'Documenten toevoegen'" variant="ios" (closed)="close()">
      <div body class="batch">
        <div class="summary">
          <strong>{{ batch().number || 'Inkooporder ' + batch().orderId }}</strong>
          <span aria-live="polite">{{ rows().length }} gekozen @if (rows().length) { · {{ totalSize() }} }</span>
        </div>
        @if (batch().departure !== undefined) {
          <p>Het vertrek is bewaard. De B/L-bestanden worden apart toegevoegd.</p>
        }
        @if (!fixedBill()) {
          <label for="dossier-kind">{{ rows().length > 1 ? 'Soort voor alle bestanden' : 'Documentsoort' }}</label>
          <select class="select" id="dossier-kind" [ngModel]="mixed() ? '' : kind()" [disabled]="busy()" (ngModelChange)="changeKind($event)">
            @if (mixed()) { <option disabled value="">Verschillende soorten</option> }
            @for (option of kinds(); track option.value) { <option [value]="option.value">{{ option.label }}</option> }
          </select>
          @if (proofs() && batch().legacyPayments?.length) {
            <label for="dossier-payment">Hoort bij betaling</label>
            <select class="select" id="dossier-payment" [disabled]="busy()" [ngModel]="paymentId()" (ngModelChange)="paymentId.set($event)">
              <option [ngValue]="null">Geen betaling</option>
              @for (payment of batch().legacyPayments; track payment.id) { <option [ngValue]="payment.id">{{ payment.label }}</option> }
            </select>
          }
        }
        @if (loadFailure()) {
          <div class="problem" role="alert">Dossier laden mislukt. <button class="linklike" type="button" (click)="load()">Opnieuw laden</button></div>
        } @else if (existing() === null) {
          <p role="status">Beschikbare ruimte controleren…</p>
        } @else {
          <p class="capacity" [class.problem]="!!issue()" [attr.role]="issue() ? 'alert' : 'status'">{{ issue() || capacity() }}</p>
        }
        @if (progress()) {
          <div class="progress" role="status">{{ progress() }}</div>
        }
        @if (saved() && rows().length && !busy()) {
          <div class="partial" role="status">{{ saved() }} bewaard. Alleen de resterende bestanden staan nog in de selectie.</div>
        }
        @if (notices().length) {
          <div class="problem" role="alert">@for (notice of notices(); track $index) { <p>{{ notice }}</p> }</div>
        }
        <app-purchase-document-picker [rows]="rows()" [kind]="kind()" [kinds]="fixedBill() ? [] : kinds()"
          [disabled]="busy()" [library]="true" [editable]="true" [accept]="accept()" [hint]="hint()"
          (rowsChange)="updateRows($event)" (openLibrary)="libraryOpen.set(true)" />
        @if (!fixedBill() && !batch().legacyPayments) {
          <p class="note">Betaalbewijzen voeg je bij de betaling zelf toe.</p>
        }
      </div>
      <div foot style="display:contents">
        <button type="button" class="btn" [disabled]="busy()" (click)="close()">{{ saved() ? 'Sluiten' : 'Annuleren' }}</button>
        <button type="button" class="btn btn--primary" [disabled]="!canSave()" (click)="save()">{{ saveLabel() }}</button>
      </div>
    </app-sheet>
    @if (libraryOpen()) {
      <app-file-picker variant="ios" title="Kies uit de bibliotheek" [multiple]="true" (picked)="pickLibrary($event)" (closed)="libraryOpen.set(false)" />
    }
  `,
  styles: `
    .batch{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0;color:var(--ink);font-size:14px;line-height:1.45}
    .batch label{font-weight:600}.batch .select{width:100%;min-width:0;min-height:44px}
    .summary{display:flex;justify-content:space-between;align-items:baseline;gap:4px 12px;flex-wrap:wrap;font-size:13px;margin-bottom:4px}
    .summary strong{overflow-wrap:anywhere}.summary span,.capacity,.note{font-size:13px;color:var(--muted)}
    .note{font-size:12px}.problem{color:var(--danger);font-size:13px;overflow-wrap:anywhere}
    p{margin:0}.problem p+p{margin-top:5px}
    .progress,.partial{padding:10px 12px;border-radius:12px;background:var(--surface-2);overflow-wrap:anywhere;font-weight:600}
    .progress{color:var(--rose-dark)}.partial{color:var(--ok)}
    @media(max-width:680px),(hover:none) and (max-width:1024px){.batch{padding-inline:16px}}
    @media(pointer:coarse),(max-width:520px){.batch .select{font-size:16px}.batch{gap:9px}}
  `,
})
export class PurchaseDocumentSheet implements OnInit {
  readonly batch = input.required<DocumentBatch>();
  readonly changed = output<number>();
  readonly closed = output<void>();
  private readonly sourcing = inject(SourcingApi);
  private readonly media = inject(MediaApi);
  private readonly ui = inject(Ui);
  private readonly destroy = inject(DestroyRef);
  readonly kind = signal<DocumentKind>('OTHER');
  readonly paymentId = signal<number | null>(null);
  readonly rows = signal<DossierFile[]>([]);
  readonly notices = signal<string[]>([]);
  readonly existing = signal<PurchaseDocument[] | null>(null);
  readonly loadFailure = signal(false);
  readonly libraryOpen = signal(false);
  readonly progress = signal('');
  readonly busy = computed(() => !!this.progress());
  readonly saved = signal(0);
  readonly fixedBill = computed(() => !!this.batch().reader || this.batch().departure !== undefined);
  readonly kinds = computed(() => DOCUMENT_KINDS.filter(({value}) => this.batch().legacyPayments
    ? value !== 'INVOICE' && value !== 'PROFORMA_INVOICE' : value !== 'PAYMENT_PROOF'));
  readonly mixed = computed(() => this.rows().some(row => row.kind !== this.kind()));
  readonly proofs = computed(() => this.rows().some(row => row.kind === 'PAYMENT_PROOF') || this.kind() === 'PAYMENT_PROOF');
  readonly accept = computed(() => this.batch().reader ? '.pdf' : this.kind() === 'PAYMENT_PROOF' ? BILL_ACCEPT : DOCUMENT_ACCEPT);
  readonly hint = computed(() => this.batch().reader ? 'PDF' : this.kind() === 'PAYMENT_PROOF' ? 'PDF, JPG of PNG' : 'PDF, foto, Office, TXT of CSV');
  readonly totalSize = computed(() => documentSize(this.rows().reduce((sum, item) => sum + item.file.size, 0)));
  readonly free = computed(() => documentSlots(this.existing() ?? [], this.kind(), this.paymentId()));
  readonly capacity = computed(() => this.mixed() ? 'Je kunt de soort per bestand wijzigen.'
    : !this.free() ? 'Deze categorie is vol.' : this.rows().length
      ? this.rows().length + ' van ' + this.free() + (this.free() === 1 ? ' vrije plaats gekozen.' : ' vrije plaatsen gekozen.')
      : this.free() === 1 ? 'Nog ruimte voor 1 bestand.' : 'Nog ruimte voor ' + this.free() + ' bestanden.');
  readonly issue = computed(() => batchIssue(this.existing() ?? [], this.rows(), this.paymentId()));
  readonly canSave = computed(() => !!this.rows().length && !this.busy() && !!this.existing() && !this.loadFailure() && !this.issue() && !this.libraryOpen());
  readonly saveLabel = computed(() => this.busy() ? 'Bezig…' : this.rows().length > 1 ? this.rows().length + ' bewaren' : 'Bewaren');

  ngOnInit(): void {
    const start = this.batch();
    this.kind.set(start.kind);
    const selection = appendDocuments([], start.initial ?? [], start.kind, this.accept());
    this.rows.set(selection.rows.map(row => ({...row, label: start.departure ? 'B/L ' + start.departure : ''})));
    this.notices.set(selection.errors);
    void this.load(start.departure !== undefined && !selection.errors.length);
  }

  async load(departure = false): Promise<void> {
    this.loadFailure.set(false);
    try {
      const existing = await this.sourcing.documents(this.batch().orderId);
      if (this.destroy.destroyed) return;
      this.existing.set(existing);
      if (departure && this.canSave()) await this.save();
    } catch { this.loadFailure.set(true); }
  }

  changeKind(kind: DocumentKind): void {
    this.kind.set(kind);
    this.updateRows(this.rows().map(row => ({...row, kind, error: row.uncertain ? row.error : undefined})));
  }

  updateRows(rows: DossierFile[]): void {
    this.rows.set(rows);
    if (rows.length && rows.every(row => row.kind === rows[0].kind)) this.kind.set(rows[0].kind);
    if (!this.proofs()) this.paymentId.set(null);
    this.notices.set([]);
  }

  async pickLibrary(assets: MediaAssetSummary[]): Promise<void> {
    this.libraryOpen.set(false);
    if (this.busy() || !assets.length) return;
    const errors: string[] = [];
    const kind = this.kind();
    try {
      for (const [index, asset] of assets.entries()) {
        if (this.destroy.destroyed) return;
        const name = asset.originalFilename || asset.name;
        const issue = fileIssue({name, size: asset.sizeBytes, type: asset.contentType}, this.accept());
        if (issue) { errors.push(name + ' · ' + issue); continue; }
        this.progress.set('Uit bibliotheek halen · ' + (index + 1) + ' van ' + assets.length);
        try {
          const blob = await this.media.download(asset.id);
          const file = new File([blob], name, {type: asset.contentType, lastModified: Date.parse(asset.updatedAt) || 0});
          const selection = appendDocuments(this.rows(), [file], kind, this.accept());
          this.rows.set(selection.rows.map(row => row.file === file ? {...row, label: asset.name.slice(0, 255)} : row));
          errors.push(...selection.errors);
        } catch (failure) { errors.push(name + ' · ' + messageOf(failure, 'Ophalen mislukt.')); }
      }
      this.notices.set(errors);
    } finally { this.progress.set(''); }
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.busy() || this.rows().length) event.preventDefault();
  }

  close(): void {
    if (this.busy() || this.libraryOpen()) return;
    if (!this.rows().length) { this.closed.emit(); return; }
    this.ui.confirm({title: 'Selectie wissen?', message: 'De nog niet bewaarde bestanden verdwijnen uit deze selectie.',
      confirmLabel: 'Selectie wissen', danger: true}, () => this.closed.emit());
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    if (this.rows().some(row => row.uncertain)) {
      this.ui.confirm({title: 'Dossier gecontroleerd?', message: 'De vorige upload is niet bevestigd. Controleer of het bestand al in het dossier staat om dubbels te voorkomen.',
        confirmLabel: 'Opnieuw proberen'}, () => void this.upload());
    } else await this.upload();
  }

  /** A dropped response can still mean a saved file. Only accept one new, byte-identical document at this destination. */
  private async findUnconfirmed(orderId: number, row: DossierFile, file: File, payment: number | null): Promise<PurchaseDocument | null> {
    const known = new Set(this.existing()?.map(document => document.id));
    try {
      const recent = (await this.sourcing.documents(orderId)).filter(doc =>
        !known.has(doc.id) && doc.kind === row.kind && doc.paymentId === payment
        && doc.originalFilename === file.name && doc.sizeBytes === file.size && (doc.label ?? '') === row.label.trim());
      if (recent.length !== 1 || this.destroy.destroyed) return null;
      const stored = await this.sourcing.documentFile(orderId, recent[0].id);
      if (stored.size !== file.size) return null;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const received = new Uint8Array(await stored.arrayBuffer());
      return bytes.every((value, i) => value === received[i]) ? recent[0] : null;
    } catch { return null; }
  }

  private markSaved(row: DossierFile, doc: PurchaseDocument): void {
    this.existing.update(list => [...(list ?? []), doc]);
    this.rows.update(rows => rows.filter(item => item.file !== row.file));
    this.saved.update(count => count + 1);
  }

  private async upload(): Promise<void> {
    if (!this.canSave() || this.destroy.destroyed) return;
    const orderId = this.batch().orderId;
    const chosen = this.rows();
    const before = this.saved();
    this.notices.set([]);
    try {
      for (const [index, row] of chosen.entries()) {
        if (this.destroy.destroyed) return;
        this.progress.set('Bewaren · ' + (index + 1) + ' van ' + chosen.length + ' · ' + row.file.name);
        const payment = row.kind === 'PAYMENT_PROOF' ? this.paymentId() : null;
        const file = isInvoiceKind(row.kind) ? await imageAsPdf(row.file) : row.file;
        if (this.destroy.destroyed) return;
        try {
          const doc = await this.sourcing.addDocument(orderId, file, row.kind, row.label.trim() || null, payment);
          this.markSaved(row, doc);
        } catch (failure) {
          const status = (failure as {status?: number})?.status;
          const uncertain = status === 0 || status === 408 || (status != null && (status >= 500 || (status >= 200 && status < 300)));
          if (uncertain) {
            this.progress.set('Dossier controleren · ' + row.file.name);
            const recovered = await this.findUnconfirmed(orderId, row, file, payment);
            if (recovered) { this.markSaved(row, recovered); continue; }
          }
          const error = uncertain ? 'Geen bevestiging ontvangen. Controleer eerst het dossier.' : messageOf(failure, 'Bewaren mislukt.');
          this.rows.update(rows => rows.map(item => item.file === row.file ? {...item, error, uncertain} : item));
          if (uncertain || status === 401 || status === 403 || status === 404) break;
        }
      }
      if (this.destroy.destroyed) return;
      this.changed.emit(orderId);
      if (!this.rows().length) {
        const count = this.saved() - before;
        this.ui.toast(count === 1 ? 'Document bewaard' : count + ' documenten bewaard', 'ok');
        this.closed.emit();
      } else {
        const remaining = this.rows();
        if (remaining.every(row => row.kind === remaining[0].kind)) this.kind.set(remaining[0].kind);
        await this.load();
      }
    } finally { this.progress.set(''); }
  }
}
