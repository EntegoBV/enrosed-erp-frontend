import { ChangeDetectionStrategy, Component, ViewEncapsulation, input, output } from '@angular/core';
import { Icon } from '../../shared/icon';

/** Web Duo only. Keep the order and guards in the editor that owns the form. */
@Component({
  selector: 'app-purchase-edit-tools',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [Icon],
  styleUrl: './purchase-editor-workspace.scss',
  template: `
    <h2 id="editing-section">{{ section() }}</h2>
    <span class="po-status" role="status" [class.changed]="dirty()">
      <app-icon [name]="dirty() ? 'pencil' : 'tick'" [size]="15" />
      {{ saving() ? 'Opslaan…' : dirty() ? 'Niet opgeslagen' : 'Alles opgeslagen' }}
    </span>
    <div class="po-tools" role="group" aria-label="Containeracties">
      <button type="button" aria-label="Terug naar de container" (click)="back.emit()">
        <app-icon name="chevron-left" [size]="21" /><span>Terug</span>
      </button>
      <button type="button" aria-label="Acties" aria-haspopup="dialog" [attr.aria-expanded]="menu()"
              (click)="more.emit()"><app-icon name="more" [size]="21" /><span>Acties</span></button>
      @if (dirty()) {
        <button type="button" class="po-save" aria-label="Opslaan" [disabled]="saving() || invalid()"
                aria-describedby="order-change" (click)="save.emit()">
          <app-icon name="check" [size]="21" /><span>Opslaan</span>
        </button>
      }
    </div>
  `,
})
export class PurchaseEditTools {
  readonly section = input.required<string>();
  readonly dirty = input(false);
  readonly saving = input(false);
  readonly invalid = input(false);
  readonly menu = input(false);
  readonly back = output<void>();
  readonly more = output<void>();
  readonly save = output<void>();
}
