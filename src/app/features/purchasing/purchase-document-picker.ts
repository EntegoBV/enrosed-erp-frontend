import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { DocumentKind } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { appendDocuments, DOCUMENT_ACCEPT, documentSize, type DossierFile } from './purchase-document-queue';

@Component({
  selector: 'app-purchase-document-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Icon],
  template: `
    <div class="pick" [class.over]="dragging()" (dragover)="over($event)" (dragleave)="dragging.set(false)" (drop)="drop($event)">
      <input #input type="file" multiple hidden [accept]="accept()" [disabled]="disabled()" (change)="choose(input)" />
      <button class="choose" type="button" [disabled]="disabled()" (click)="input.click()">
        <app-icon name="media" [size]="22"/>
        <span>{{ rows().length ? 'Meer bestanden kiezen' : 'Bestanden kiezen' }}</span>
        <span class="plus" aria-hidden="true">+</span>
      </button>
      @if (library()) {
        <button type="button" class="lib" [disabled]="disabled()" (click)="openLibrary.emit()">Uit bibliotheek</button>
      }
      <small><span class="drag">Je kunt hier ook bestanden slepen. </span>{{ hint() }} · max. 25 MB per bestand</small>
    </div>
    @if (errors().length) {
      <div role="alert" class="issues">@for (message of errors(); track $index) { <p>{{ message }}</p> }</div>
    }
    @if (rows().length) {
      <ol aria-label="Gekozen bestanden">
        @for (row of rows(); track row.file; let index = $index) {
          <li>
            <div class="file">
              <app-icon [name]="row.file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'media'" [size]="20" />
              <div><b>{{ row.file.name }}</b><small>{{ size(row.file.size) }}</small></div>
              <button type="button" class="remove" [attr.aria-label]="row.file.name + ' uit de selectie verwijderen'"
                      [disabled]="disabled()" (click)="remove(index)"><app-icon name="close" [size]="17" /></button>
            </div>
            @if (editable()) {
              <div class="metadata">
                @if (kinds().length && rows().length > 1) {
                  <select class="select" [disabled]="disabled()" [ngModel]="row.kind"
                          [attr.aria-label]="'Soort voor ' + row.file.name" (ngModelChange)="edit(index, {kind: $event})">
                    @for (kind of kinds(); track kind.value) { <option [value]="kind.value">{{ kind.label }}</option> }
                  </select>
                }
                <input class="input" type="text" [attr.aria-label]="'Omschrijving voor ' + row.file.name" maxlength="255"
                       placeholder="Omschrijving" [disabled]="disabled()" [ngModel]="row.label"
                       (ngModelChange)="edit(index, {label: $event})" />
              </div>
            }
            @if (row.error) { <p role="alert" class="issues">{{ row.error }}</p> }
          </li>
        }
      </ol>
    }
  `,
  styles: `
    :host{display:block;min-width:0;color:var(--ink)}
    .pick{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px;border:1px dashed var(--rose-line);border-radius:16px;background:var(--surface-2)}
    .pick.over{background:var(--rose-soft);outline:2px solid var(--rose)}
    button{display:flex;gap:10px;justify-content:center;align-items:center;color:var(--ink);border:1px solid var(--line);border-radius:12px;background:var(--surface);min-height:44px;padding:8px 12px;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
    button:focus-visible{outline:2px solid var(--rose);outline-offset:2px}button:hover{border-color:var(--rose)}
    .choose{flex:2 1 200px;color:var(--rose-dark)}.lib{flex:1 1 130px}.plus{margin-left:auto;font-size:20px;line-height:1}
    small{display:block;font-size:12px;line-height:1.45;color:var(--muted)}.pick small{flex:1 0 100%}
    ol{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:minmax(0,1fr)}
    li{padding:10px 0;min-width:0}li+li{border-top:1px solid var(--line)}
    .file{display:grid;grid-template-columns:22px minmax(0,1fr) 44px;gap:10px;align-items:center}
    .file b{display:block;font-size:14px;line-height:1.4;overflow-wrap:anywhere}
    .file>app-icon{color:var(--rose-dark)}.remove{background:var(--surface-2);width:44px;padding:0}
    .metadata{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .metadata>*{flex:1 1 175px;min-width:0;min-height:40px}
    .issues{color:var(--danger);font-size:13px;font-weight:500;line-height:1.4;overflow-wrap:anywhere}p{margin:8px 0 0}
    @media(pointer:coarse){.drag{display:none}.metadata>*{font-size:16px;min-height:44px}}
    @media(max-width:500px){.pick{padding:10px}.metadata>*{font-size:16px;min-height:44px}.choose{flex-basis:100%}}
  `,
})
export class PurchaseDocumentPicker {
  readonly rows = input.required<readonly DossierFile[]>();
  readonly rowsChange = output<DossierFile[]>();
  readonly kind = input.required<DocumentKind>();
  readonly kinds = input<readonly {value: DocumentKind; label: string}[]>([]);
  readonly accept = input(DOCUMENT_ACCEPT);
  readonly hint = input('PDF, foto, Word, Excel of CSV');
  readonly editable = input(false);
  readonly disabled = input(false);
  readonly library = input(false);
  readonly openLibrary = output<void>();
  readonly errors = signal<string[]>([]);
  readonly dragging = signal(false);
  readonly size = documentSize;

  choose(input: HTMLInputElement): void {
    this.add(Array.from(input.files ?? []));
    input.value = '';
  }

  over(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = this.disabled() ? 'none' : 'copy';
    this.dragging.set(!this.disabled());
  }

  drop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragging.set(false);
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  private add(files: File[]): void {
    if (this.disabled() || !files.length) return;
    const selection = appendDocuments(this.rows(), files, this.kind(), this.accept());
    this.errors.set(selection.errors);
    this.rowsChange.emit(selection.rows);
  }

  remove(index: number): void {
    if (this.disabled()) return;
    this.errors.set([]);
    this.rowsChange.emit(this.rows().filter((_, i) => i !== index));
  }

  edit(index: number, patch: Partial<Pick<DossierFile, 'kind' | 'label'>>): void {
    if (this.disabled()) return;
    this.rowsChange.emit(this.rows().map((row, i) => i === index ? {...row, ...patch, error: row.uncertain ? row.error : undefined} : row));
  }
}
