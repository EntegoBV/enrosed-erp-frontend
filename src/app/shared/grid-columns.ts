import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Icon } from './icon';
import { Sheet } from './ui';

export interface GridColumn {
  id: string;
  label: string;
  width: number;
  min: number;
  hidden?: boolean;
}

/** Only column identifiers, positions and widths survive a reload. The feature supplies the labels and minimums. */
export class GridLayout {
  readonly columns = signal<readonly GridColumn[]>([]);
  readonly compact = signal(true);
  readonly customized = signal(false);
  readonly visible = computed(() => this.columns().filter(c => !c.hidden));

  constructor(private readonly key: string, private readonly defaults: readonly GridColumn[]) {
    this.columns.set(defaults);
    try {
      const config = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (!Array.isArray(config?.columns)) return;
      const available = new Map(defaults.map(c => [c.id, c]));
      const result: GridColumn[] = [];
      for (const saved of config.columns) {
        const col = available.get(saved?.id);
        if (!col) continue;
        available.delete(col.id);
        result.push({ ...col, width: this.clamp(col, saved.width), hidden: saved.hidden === true });
      }
      this.columns.set([...result, ...available.values()]);
      this.compact.set(config.compact === true);
      this.customized.set(config.customized !== false);
    } catch { /* Start with the adaptive columns. */ }
  }

  private clamp(column: GridColumn, value: number): number {
    return Number.isFinite(value) ? Math.min(280, Math.max(column.min, Math.round(value))) : column.width;
  }
  toggleDensity(): void {
    this.compact.update(value => !value);
    this.save(false);
  }
  save(columnsChanged = true): void {
    if (columnsChanged) this.customized.set(true);
    const columns = this.columns().map(({ id, width, hidden }) => ({ id, width, hidden }));
    try { localStorage.setItem(this.key, JSON.stringify({ columns, compact: this.compact(), customized: this.customized() })); } catch { /* session only */ }
  }
  update(id: string, patch: { width?: number; hidden?: boolean }): void {
    this.columns.update(cols => cols.map(col => col.id === id ? {
      ...col, ...patch, width: this.clamp(col, patch.width ?? col.width),
    } : col));
    this.save();
  }
  move(from: number, to: number): void {
    const cols = [...this.columns()];
    if (from === to || !cols[from] || !cols[to]) return;
    cols.splice(to, 0, ...cols.splice(from, 1));
    this.columns.set(cols);
    this.save();
  }
  reset(): void {
    this.columns.set(this.defaults);
    this.customized.set(false);
    this.compact.set(true);
    try { localStorage.removeItem(this.key); } catch { /* session only */ }
  }
}

@Component({
  selector: 'app-grid-columns',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Sheet],
  template: `
    @if (open()) {
      <app-sheet title="Tabel aanpassen" [backdropCloses]="true" (closed)="open.set(false)">
        <div body>
          <div class="density"><strong>Rijhoogte</strong>
            <div role="group" aria-label="Rijhoogte">
              <button type="button" [attr.aria-pressed]="grid().compact()" (click)="!grid().compact() && density()">Compact</button>
              <button type="button" [attr.aria-pressed]="!grid().compact()" (click)="grid().compact() && density()">Ruim</button>
            </div>
          </div>
          <p>Sleep de kolommen in de gewenste volgorde. De eerste kolommen blijven vaststaan.</p>
          @for (column of grid().columns(); track column.id; let i = $index) {
            <div class="field-row" draggable="true" (dragstart)="drag(i, $event)" (dragover)="$event.preventDefault(); over.set(i)"
                 (drop)="drop(i, $event)" (dragend)="end()" [class.moving]="dragging() === i" [class.over]="over() === i">
              <app-icon name="grip" [size]="16"/>
              <label><input type="checkbox" [checked]="!column.hidden" (change)="grid().update(column.id, {hidden: !column.hidden})"/>{{ column.label }}</label>
              <input type="range" [min]="column.min" max="280" step="4" [value]="column.width" [disabled]="column.hidden"
                     [attr.aria-label]="'Breedte ' + column.label" (input)="grid().update(column.id, {width: +$any($event.target).value})"
                     (dragstart)="$event.stopPropagation()" />
              <output>{{ column.width }} px</output>
              <button type="button" [disabled]="$first" [attr.aria-label]="column.label + ' naar links'" (click)="grid().move(i, i-1)"><app-icon name="chevron-up" [size]="16"/></button>
              <button type="button" [disabled]="$last" [attr.aria-label]="column.label + ' naar rechts'" (click)="grid().move(i, i+1)"><app-icon name="chevron-down" [size]="16"/></button>
            </div>
          }
        </div>
        <div foot class="actions">
          <button type="button" class="btn" (click)="grid().reset()">Herstel standaard</button>
          <button type="button" class="btn btn--primary" (click)="open.set(false)">Klaar</button>
        </div>
      </app-sheet>
    }
  `,
  styles: `
    :host { display: contents; }
    p { margin: 10px 0; font-size: 13px; color: var(--muted); line-height: 1.5; white-space: normal; }
    .density { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
    .density div { display: flex; background: var(--surface-2); padding: 3px; border-radius: 11px; }
    .density button { border: 0; border-radius: 9px; background: transparent; padding: 7px 14px; cursor: pointer; color: var(--muted); font: inherit; }
    .density button[aria-pressed=true] { color: var(--rose-dark); font-weight: 640; box-shadow: var(--sh-1); background: var(--surface); }
    .field-row, label, .actions { display: flex; align-items: center; gap: 8px; }
    .field-row { min-height: 44px; border-top: 1px solid var(--line); cursor: grab; }
    .field-row.moving { opacity: .48; }
    .field-row.over { box-shadow: inset 0 2px var(--rose); }
    label { cursor: pointer; flex: 1; min-width: 124px; font-size: 13px; font-weight: 580; }
    input { accent-color: var(--action); }
    input[type=range] { width: clamp(72px, 20vw, 150px); min-width: 0; cursor: ew-resize; }
    output { width: 52px; text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--muted); }
    .field-row button { display: grid; place-items: center; width: 34px; min-height: 36px; border: 0; border-radius: 9px; background: var(--surface-2); cursor: pointer; }
    button:disabled { opacity: .4; }
    .actions { justify-content: space-between; width: 100%; }

  `,
})
export class GridColumns {
  readonly grid = input.required<GridLayout>();
  readonly open = signal(false);
  readonly dragging = signal<number | null>(null);
  readonly over = signal<number | null>(null);
  density(): void { this.grid().toggleDensity(); }
  drag(index: number, e: DragEvent): void { this.dragging.set(index); e.dataTransfer?.setData('text/plain', String(index)); }
  end(): void { this.dragging.set(null); this.over.set(null); }
  drop(index: number, e: DragEvent): void {
    e.preventDefault();
    const from = this.dragging();
    if (from !== null) this.grid().move(from, index);
    this.end();
  }
}
