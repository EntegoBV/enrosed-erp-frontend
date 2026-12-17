import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, untracked } from '@angular/core';
import { Icon } from '../../shared/icon';
import { Sheet } from '../../shared/ui';
import { FinanceState } from './finance-state';
import { InvoiceReadingState } from './invoice-reading-state';
import type { BatchRow } from './invoice-reading-state';

/**
 * "Facturen lezen" (several files dropped or picked): one row per file, read one after another; "Openen" opens that
 * row's popup as a single drop would, and a saved one reads "Geboekt" while the next row takes the focus.
 */
@Component({
  selector: 'app-invoice-batch-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Sheet],
  template: `
    <app-sheet variant="ios" title="Facturen lezen" closeLabel="Facturen lezen sluiten" [wide]="true" (closed)="reading.closeBatch()">
      <div body class="ir-batch" role="list">
        @for (row of reading.batch(); track row.id) {
          <div class="ir-row" role="listitem" [class.is-done]="row.status === 'done'">
            <app-icon [name]="row.file.type.startsWith('image/') ? 'image' : 'document'" [size]="18" />
            <span class="ir-row__text"><b>{{ row.file.name }}</b><small [class.ir-row__muted]="row.status !== 'read' && row.status !== 'done'">{{ statusText(row) }}</small>
              @if (row.status === 'read' && row.proposal?.reading?.notes; as remark) { <small class="ir-row__warn">{{ remark }}</small> }</span>
            @if (row.status === 'done') { <span class="wk-pill tone-ok">Geboekt</span> }
            @else {
              <button [class]="state.desk() ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--sm ios-capsule--tinted'" type="button" [attr.data-row]="row.id"
                      [disabled]="row.status === 'wait' || row.status === 'reading'" (click)="reading.openBatchRow(row.id)">Openen</button>
            }
          </div>
        }
      </div>
      <div foot style="display:contents"><span class="spacer"></span><button class="btn" type="button" (click)="reading.closeBatch()">Sluiten</button></div>
    </app-sheet>
  `,
  styles: `
    .ir-batch { display: grid; }
    .ir-row { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 8px 0; border-bottom: 1px solid var(--line); }
    .ir-row:last-child { border-bottom: 0; }
    .ir-row app-icon { flex: none; color: var(--muted); }
    .ir-row__text { display: grid; flex: 1; min-width: 0; gap: 2px; font-size: 13.5px; }
    .ir-row__text b { overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    .ir-row__text small { color: var(--ink-2); font-size: 12.5px; overflow-wrap: anywhere; }
    .ir-row__text small.ir-row__muted { color: var(--muted); }
    .ir-row__text small.ir-row__warn { color: var(--warn); }
    .ir-row.is-done .ir-row__text { opacity: .6; }
  `,
})
export class InvoiceBatchSheet {
  readonly state = inject(FinanceState);
  readonly reading = inject(InvoiceReadingState);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    /* The next row that waits for its Openen gets the focus once the previous popup closed. */
    effect(() => {
      const id = this.reading.focusRow();
      if (id === null) return;
      untracked(() => {
        queueMicrotask(() => this.host.nativeElement.ownerDocument.querySelector<HTMLButtonElement>(`app-invoice-batch-sheet [data-row="${id}"]`)?.focus());
        this.reading.focusRow.set(null);
      });
    });
  }

  statusText(row: BatchRow): string {
    switch (row.status) {
      case 'wait': return 'Wacht…';
      case 'reading': return 'Lezen…';
      default: return row.text;
    }
  }
}
