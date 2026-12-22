import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContextMenu, type ContextMenuItem } from './context-menu';
import { Icon } from './icon';
import { Sheet } from './ui';

/** The first five are the choices of the phone's Weergave sheet; the others come from the column heads on the desk. */
const sorts = [
  { id: 'default', label: 'Standaard' },
  { id: 'recent', label: 'Datum · nieuwste eerst' },
  { id: 'oldest', label: 'Datum · oudste eerst' },
  { id: 'name', label: 'Naam · A–Z' },
  { id: 'amount', label: 'Bedrag · hoog naar laag' },
  { id: 'name-desc', label: 'Naam · Z–A' },
  { id: 'amount-asc', label: 'Bedrag · laag naar hoog' },
  { id: 'planning', label: 'Planning · eerste eerst' },
  { id: 'planning-desc', label: 'Planning · laatste eerst' },
  { id: 'due', label: 'Openstaand · hoog naar laag' },
  { id: 'due-asc', label: 'Openstaand · laag naar hoog' },
] as const;
const SHEET_SORTS = 5;

export type RegisterSort = typeof sorts[number]['id'];
type RegisterSettings = { sort: RegisterSort; grouped: boolean; panel: boolean };
/** What a row is sorted on. `planning` is a day, `due` the money still open; empty (or nothing open) stands last both ways. */
type RegisterFields = { name: string; date: string; amount: number; planning?: string; due?: number };

const fieldOf: Record<Exclude<RegisterSort, 'default'>, { by: keyof RegisterFields; down: boolean }> = {
  recent: { by: 'date', down: true }, oldest: { by: 'date', down: false },
  name: { by: 'name', down: false }, 'name-desc': { by: 'name', down: true },
  amount: { by: 'amount', down: true }, 'amount-asc': { by: 'amount', down: false },
  planning: { by: 'planning', down: false }, 'planning-desc': { by: 'planning', down: true },
  due: { by: 'due', down: true }, 'due-asc': { by: 'due', down: false },
};
/** A column head's first and second click; the third brings the standard order back. */
const columnSorts = {
  name: ['name', 'name-desc'], planning: ['planning', 'planning-desc'], due: ['due', 'due-asc'], amount: ['amount', 'amount-asc'],
} as const satisfies Record<string, readonly [RegisterSort, RegisterSort]>;
export type RegisterColumn = keyof typeof columnSorts;

const collator = new Intl.Collator('nl-BE', { numeric: true, sensitivity: 'base' });

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* The current workspace continues to work without storage. */ }
}

/**
 * ↑ and ↓ between the rows of a desk list, on from the row that has the focus or else the one in the side panel; with
 * the focus on a row, Home and End go to the first and the last one. In the panel itself the keys scroll its text.
 */
export function walkRows(event: KeyboardEvent, list: HTMLElement): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || (event.target as Element | null)?.closest?.('.rg-side')) return;
  const rows = [...list.querySelectorAll<HTMLElement>('.rg-row, .rg-line .sales-container__toggle')];
  const focused = rows.indexOf(list.ownerDocument.activeElement as HTMLElement);
  // Without a row in focus Home and End keep scrolling the page.
  if (!rows.length || (focused < 0 && event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
  const at = focused < 0 ? rows.findIndex(row => row.matches('[aria-selected="true"], .is-picked *')) : focused;
  event.preventDefault();
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
    : at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + step));
  rows[next].focus();
}

export class OrderRegister<F extends object> {
  private readonly preferences;
  readonly settings;
  readonly saved;

  constructor(private readonly key: string, private readonly parseFilters: (value: unknown) => F | null) {
    const stored = read(key) as Partial<RegisterSettings> | null;
    this.preferences = signal<RegisterSettings>({
      sort: sorts.find(option => option.id === stored?.sort)?.id ?? 'default',
      grouped: stored?.grouped !== false,
      panel: stored?.panel === true,
    });
    this.settings = this.preferences.asReadonly();
    this.saved = signal(parseFilters(read(key + '.filters')));
  }

  update(patch: Partial<RegisterSettings>): void {
    this.preferences.update(current => ({ ...current, ...patch }));
    write(this.key, this.preferences());
  }

  /** The desk's side panel. Beside the rows it stays as he left it, also tomorrow; where it slides over them it only opens when he asks. */
  private readonly drawerOpen = signal(false);
  panelOpen(docked: boolean): boolean { return docked ? this.settings().panel : this.drawerOpen(); }
  setPanel(open: boolean, docked: boolean): void {
    if (docked) this.update({ panel: open });
    else this.drawerOpen.set(open);
  }

  save(filters: F | null): void {
    this.saved.set(filters);
    write(this.key + '.filters', filters);
  }

  /** A click on a column head: its first order, the other way round, the standard order again. */
  sortBy(column: RegisterColumn): void {
    const [first, second] = columnSorts[column], { sort } = this.settings();
    this.update({ sort: sort === first ? second : sort === second ? 'default' : first });
  }

  ariaSort(column: RegisterColumn): 'ascending' | 'descending' | null {
    const { sort } = this.settings();
    if (sort === 'default' || !(columnSorts[column] as readonly RegisterSort[]).includes(sort)) return null;
    return fieldOf[sort].down ? 'descending' : 'ascending';
  }

  sorted<T>(rows: readonly T[], fields: (row: T) => RegisterFields): T[] {
    const { sort } = this.settings();
    if (sort === 'default') return [...rows];
    const { by, down } = fieldOf[sort];
    const sign = down ? -1 : 1;
    return rows.map(row => ({ row, value: fields(row)[by] })).sort((a, b) => {
      if (by === 'name') return sign * collator.compare(String(a.value), String(b.value));
      if (by === 'amount') return sign * (Number(a.value) - Number(b.value));
      if (!a.value || !b.value) return Number(!a.value) - Number(!b.value);
      return sign * (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);
    }).map(entry => entry.row);
  }
}

/* ---- the desk list: one panel with the quick filters on top, column heads that sort, rows, and a line of figures below ---- */

/** The look of both desk lists (Verkoop, Inkoop): loaded with them, never with the start of the app. */
@Component({
  selector: 'app-order-register-styles',
  template: '',
  styleUrl: '../../styles/order-register.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderRegisterStyles {}

/** The page's width from which the side panel stands beside the rows: below it the columns would get too narrow, so it slides over them. */
export const REGISTER_DOCK_MIN_PX = 1120;
/** Under this width of the page the tabs stand on a row of their own below the title. */
export const REGISTER_ONE_ROW_MIN_PX = 780;

/** A quick filter on the bar: what it shows, and its count or amount. */
export type RegisterView = { id: string; label: string; value: string | null; on: boolean; warn?: boolean; disabled?: boolean; hint?: string | null };
/** A figure on the line under the list. */
export type RegisterFigure = { label: string; value: string; warn?: boolean; hint?: string | null };

/** Everything you can press above the rows. What a list only tells stands on the line below them (OrderRegisterFoot). */
@Component({
  selector: 'app-order-register-bar',
  imports: [Icon, ContextMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'rg-bar' },
  template: `
    <div class="rg-views" role="group" aria-label="Snelfilters">
      @for (view of views(); track view.id) {
        <button class="rg-view" type="button" [class.rg-view--warn]="view.warn" [attr.aria-pressed]="view.on"
                [disabled]="view.disabled && !view.on" [attr.title]="view.hint" (click)="viewPicked.emit(view.id)">
          {{ view.label }}@if (view.value !== null) { <b>{{ view.value }}</b> }
        </button>
      }
    </div>
    <div class="rg-tools">
      <ng-content />
      <button class="rg-tool" type="button" aria-label="Weergave" title="Weergave" aria-haspopup="menu" [attr.aria-expanded]="!!menu()"
              [class.rg-tool--on]="settings().sort !== 'default' || !settings().grouped" (click)="openMenu($event)">
        <app-icon name="filter" [size]="15" /> <span class="rg-tool__text">Weergave</span>
      </button>
      <button class="rg-tool rg-tool--icon rg-tool--panel" type="button" [attr.aria-pressed]="panel()"
              aria-label="Zijpaneel" title="Zijpaneel (spatie)" (click)="panelChange.emit(!panel())">
        <app-icon name="sidebar" [size]="17" />
      </button>
    </div>
    @if (menu(); as anchor) {
      <app-context-menu title="Weergave" [items]="menuItems()" [anchor]="anchor" (pick)="pickItem($event)" (closed)="menu.set(null)" />
    }
  `,
})
export class OrderRegisterBar {
  readonly views = input.required<readonly RegisterView[]>();
  readonly settings = input.required<RegisterSettings>();
  readonly saved = input(false);
  /** Whether the side panel is open now. */
  readonly panel = input(false);
  readonly viewPicked = output<string>();
  readonly panelChange = output<boolean>();
  readonly settingsChange = output<Partial<RegisterSettings>>();
  readonly applySaved = output<void>();
  readonly saveCurrent = output<void>();
  readonly removeSaved = output<void>();

  readonly menu = signal<{ x: number; y: number } | null>(null);
  readonly menuItems = computed<ContextMenuItem[]>(() => {
    const { sort, grouped } = this.settings(), saved = this.saved();
    return [
      { id: 'default', label: 'Standaardvolgorde', checked: sort === 'default' },
      { id: 'recent', label: 'Nieuwste eerst', checked: sort === 'recent' },
      { id: 'oldest', label: 'Oudste eerst', checked: sort === 'oldest' },
      { id: 'grouped', label: 'Groeperen op status', checked: grouped, divider: true },
      ...(saved ? [{ id: 'apply', label: 'Bewaarde filters toepassen', divider: true }] : []),
      { id: 'save', label: saved ? 'Vervangen door huidige filters' : 'Huidige filters bewaren', divider: !saved },
      ...(saved ? [{ id: 'remove', label: 'Bewaarde filters wissen' }] : []),
    ];
  });

  openMenu(event: Event): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.set({ x: rect.left, y: rect.bottom + 6 });
  }

  pickItem({ id }: ContextMenuItem): void {
    this.menu.set(null);
    if (id === 'grouped') this.settingsChange.emit({ grouped: !this.settings().grouped });
    else if (id === 'apply') this.applySaved.emit();
    else if (id === 'save') this.saveCurrent.emit();
    else if (id === 'remove') this.removeSaved.emit();
    else if (id === 'default' || id === 'recent' || id === 'oldest') this.settingsChange.emit({ sort: id });
  }
}

/** A column head that sorts: `<span class="wk-th" registerColumn="name" [register]="register">Container</span>`. */
@Component({
  selector: '[registerColumn]',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'columnheader', '[attr.aria-sort]': 'direction()' },
  template: `
    <button class="wk-th__btn" type="button" (click)="register().sortBy(registerColumn())">
      <span><ng-content /></span>
      @if (direction(); as to) { <app-icon [name]="to === 'ascending' ? 'chevron-up' : 'chevron-down'" [size]="12" /> }
    </button>
  `,
})
export class OrderRegisterColumn {
  readonly registerColumn = input.required<RegisterColumn>();
  readonly register = input.required<Pick<OrderRegister<object>, 'sortBy' | 'ariaSort'>>();
  readonly direction = computed(() => this.register().ariaSort(this.registerColumn()));
}

/** The line under the rows: how many show, and the figures nobody presses. */
@Component({
  selector: 'app-order-register-foot',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'rg-foot' },
  template: `
    <span aria-live="polite">{{ count() }}</span>
    @if (narrowed()) { <button class="rg-foot__clear" type="button" (click)="cleared.emit()">Filters wissen</button> }
    <span class="rg-foot__figures">
      @for (figure of figures(); track figure.label) {
        <span [class.rg-warn]="figure.warn" [attr.title]="figure.hint">{{ figure.label }} <b>{{ figure.value }}</b></span>
      }
    </span>
  `,
})
export class OrderRegisterFoot {
  readonly count = input.required<string>();
  readonly narrowed = input(false);
  readonly figures = input<readonly RegisterFigure[]>([]);
  readonly cleared = output<void>();
}

/**
 * The rows of a desk list while its side panel is open: a click or the arrow keys show a row in the panel, a double
 * click opens the document. Enter, and a click with a modifier key, stay the link's own. Call it in the constructor of
 * the list; a row carries `data-register-row` with its id.
 */
export function rowsFillPanel(panel: { open: () => boolean; show: (id: number) => void; openDocument: (id: number) => void }): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const rowId = (event: Event): number | null => {
    if (!panel.open() || !(event.target instanceof Element)) return null;
    const id = Number(event.target.closest<HTMLElement>('[data-register-row]')?.dataset['registerRow']);
    return Number.isFinite(id) && id > 0 ? id : null;
  };
  const click = (event: MouseEvent): void => {
    const id = rowId(event);
    // A keyboard's Enter arrives as a click without a press (detail 0).
    if (id === null || !event.detail || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Before the row's own link sees it.
    event.preventDefault();
    event.stopPropagation();
    panel.show(id);
  };
  const twice = (event: MouseEvent): void => {
    const id = rowId(event);
    if (id !== null) panel.openDocument(id);
  };
  const focus = (event: FocusEvent): void => {
    const id = rowId(event);
    if (id !== null) panel.show(id);
  };
  host.addEventListener('click', click, true);
  host.addEventListener('dblclick', twice);
  host.addEventListener('focusin', focus);
  inject(DestroyRef).onDestroy(() => {
    host.removeEventListener('click', click, true);
    host.removeEventListener('dblclick', twice);
    host.removeEventListener('focusin', focus);
  });
}

/* ---- the phone: the count and a Weergave sheet ---- */

@Component({
  selector: 'app-order-register-tools',
  imports: [Icon, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="register-tools" role="group" aria-label="Lijstweergave">
      <span class="register-tools__count" aria-live="polite">{{ count() }}</span>
      <button class="register-tools__view" type="button" aria-haspopup="dialog" (click)="viewOpen.set(true)">
        <app-icon name="filter" [size]="15" /> Weergave
      </button>
    </div>

    @if (viewOpen()) {
      <app-sheet title="Weergave" variant="ios" [backdropCloses]="true" (closed)="viewOpen.set(false)">
        <div body class="register-view">
          <div class="ios-group" role="group" aria-label="Lijstindeling">
            <label class="ios-cell register-view__row">
              <span>Sorteren</span>
              <select [value]="settings().sort" (change)="sortChanged($event)">
                @for (option of sortOptions(); track option.id) {
                  <option [value]="option.id" [selected]="settings().sort === option.id">{{ option.label }}</option>
                }
              </select>
            </label>
            <label class="ios-cell register-view__row">
              <span>Groeperen op status</span>
              <input type="checkbox" [checked]="settings().grouped"
                     (change)="settingsChange.emit({ grouped: !settings().grouped })" />
            </label>
          </div>
          <div class="ios-group" role="group" aria-label="Bewaarde filters">
            @if (saved()) {
              <button class="ios-cell register-view__row" type="button" (click)="applySaved.emit(); viewOpen.set(false)">Bewaarde filters toepassen</button>
            }
            <button class="ios-cell register-view__row" type="button" (click)="saveCurrent.emit(); viewOpen.set(false)">
              {{ saved() ? 'Vervangen door huidige filters' : 'Huidige filters bewaren' }}
            </button>
            @if (saved()) {
              <button class="ios-cell register-view__row" type="button" (click)="removeSaved.emit()">Bewaarde filters wissen</button>
            }
          </div>
        </div>
      </app-sheet>
    }
  `,
})
export class OrderRegisterTools {
  readonly viewOpen = signal(false);

  readonly count = input.required<string>();
  readonly settings = input.required<RegisterSettings>();
  readonly saved = input(false);
  readonly settingsChange = output<Partial<RegisterSettings>>();
  readonly applySaved = output<void>();
  readonly saveCurrent = output<void>();
  readonly removeSaved = output<void>();
  /** The sheet's own choices, and the order a column head left behind on the desk while it applies. */
  readonly sortOptions = computed(() => sorts.filter((option, index) => index < SHEET_SORTS || option.id === this.settings().sort));

  sortChanged(event: Event): void {
    const sort = sorts.find(option => option.id === (event.target as HTMLSelectElement).value)?.id;
    if (sort) this.settingsChange.emit({ sort });
  }
}

/** 'a · b · c' in a narrow panel: it breaks between its parts, not inside a short one ('€ 500,00 ontvangen'). */
export const wholeParts = (text: string): string =>
  text.split(' · ').map(part => part.length > 30 ? part : part.replaceAll(' ', '\u00a0')).join(' · ');

export type RegisterPreview = {
  title: string;
  subtitle: string;
  facts: Array<{ label: string; value: string }>;
  attention?: readonly string[];
  route: [string, number];
};

@Component({
  selector: 'app-order-register-preview',
  imports: [Sheet, RouterLink, Icon, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #facts>
      <div class="register-preview">
        <p>{{ data().subtitle }}</p>
        <dl>
          @for (fact of data().facts; track fact.label) {
            <div><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
          }
        </dl>
        @if (data().attention?.length) {
          <ul class="register-preview__attention">
            @for (notice of data().attention; track $index) { <li>{{ notice }}</li> }
          </ul>
        }
      </div>
    </ng-template>
    @if (embedded()) {
      <aside class="register-inspector" aria-label="Geselecteerde order">
        <h2>{{ data().title }}</h2>
        <ng-container *ngTemplateOutlet="facts" />
        <a class="btn btn--primary" [routerLink]="data().route">Openen <app-icon name="chevron-right" [size]="14" /></a>
      </aside>
    } @else {
      <app-sheet [title]="data().title" [variant]="phone() ? 'ios' : 'default'" [backdropCloses]="true" (closed)="closed.emit()">
        <div body><ng-container *ngTemplateOutlet="facts" /></div>
        <a foot class="btn btn--primary" [routerLink]="data().route" (click)="closed.emit()">Openen <app-icon name="chevron-right" [size]="14" /></a>
      </app-sheet>
    }
  `,
})
export class OrderRegisterPreview {
  readonly embedded = input(false);
  readonly data = input.required<RegisterPreview>();
  readonly phone = input(false);
  readonly closed = output<void>();
}
