import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { DesktopViewport } from '../core/platform/desktop-viewport';
import { RouterLink } from '@angular/router';
import { Icon } from './icon';
import { Sheet } from './ui';

const sorts = [
  { id: 'default', label: 'Standaard' },
  { id: 'recent', label: 'Datum · nieuwste eerst' },
  { id: 'oldest', label: 'Datum · oudste eerst' },
  { id: 'name', label: 'Naam · A–Z' },
  { id: 'amount', label: 'Bedrag · hoog naar laag' },
] as const;

export type RegisterSort = typeof sorts[number]['id'];
type RegisterSettings = { sort: RegisterSort; compact: boolean; grouped: boolean };
const defaults: RegisterSettings = { sort: 'default', compact: true, grouped: true };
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

export class OrderRegister<F extends object> {
  private readonly preferences;
  readonly settings;
  readonly saved;

  constructor(private readonly key: string, private readonly parseFilters: (value: unknown) => F | null) {
    const stored = read(key) as Partial<RegisterSettings> | null;
    this.preferences = signal<RegisterSettings>({
      sort: sorts.find(option => option.id === stored?.sort)?.id ?? defaults.sort,
      compact: typeof stored?.compact === 'boolean' ? stored.compact : defaults.compact,
      grouped: stored?.grouped !== false,
    });
    this.settings = this.preferences.asReadonly();
    this.saved = signal(parseFilters(read(key + '.filters')));
  }

  update(patch: Partial<RegisterSettings>): void {
    this.preferences.update(current => ({ ...current, ...patch }));
    write(this.key, this.preferences());
  }

  save(filters: F | null): void {
    this.saved.set(filters);
    write(this.key + '.filters', filters);
  }

  sorted<T>(rows: readonly T[], fields: (row: T) => { name: string; date: string; amount: number }): T[] {
    const { sort } = this.settings();
    if (sort === 'default') return [...rows];
    return rows.map(row => ({ row, ...fields(row) })).sort((a, b) => {
      if (sort === 'amount') return b.amount - a.amount;
      if (sort === 'name') return collator.compare(a.name, b.name);
      if (!a.date || !b.date) return Number(!a.date) - Number(!b.date);
      return sort === 'recent' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
    }).map(entry => entry.row);
  }
}

@Component({
  selector: 'app-order-register-tools',
  imports: [Icon, Sheet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="register-tools" role="group" aria-label="Lijstweergave">
      <span class="register-tools__count" aria-live="polite">{{ count() }}</span>
      <ng-content select="[quick]" />
      @if (desktop.active()) {
        <label class="register-tools__sort">
          <span class="sr-only">Sorteren</span>
          <select [value]="settings().sort" (change)="sortChanged($event)">
            @for (option of sortOptions; track option.id) {
              <option [value]="option.id">{{ option.label }}</option>
            }
          </select>
        </label>
        <button type="button" class="register-tools__button" [attr.aria-pressed]="settings().grouped"
                (click)="settingsChange.emit({ grouped: !settings().grouped })"><app-icon name="layers" [size]="14" /> Groepen</button>
        <button type="button" class="register-tools__button" [attr.aria-pressed]="settings().compact"
                (click)="settingsChange.emit({ compact: !settings().compact })"><app-icon name="list" [size]="14" /> Compact</button>
        <details class="register-tools__saved" #savedMenu (keydown.escape)="savedMenu.open = false; savedToggle.focus()">
          <summary #savedToggle><app-icon name="filter" [size]="14" /> Bewaarde filters <app-icon name="chevron-down" [size]="12" /></summary>
          <div class="register-tools__saved-actions">
            <button type="button" [disabled]="!saved()" (click)="savedMenu.open = false; savedToggle.focus(); applySaved.emit()">Filters toepassen</button>
            <button type="button" (click)="savedMenu.open = false; savedToggle.focus(); saveCurrent.emit()">{{ saved() ? 'Vervangen door huidige filters' : 'Huidige filters bewaren' }}</button>
            @if (saved()) {
              <button type="button" (click)="savedMenu.open = false; savedToggle.focus(); removeSaved.emit()">Bewaarde filters wissen</button>
            }
          </div>
        </details>
      } @else {
        <button class="register-tools__view" type="button" aria-haspopup="dialog" (click)="viewOpen.set(true)">
          <app-icon name="filter" [size]="15" /> Weergave
        </button>
      }
    </div>

    @if (!desktop.active() && viewOpen()) {
      <app-sheet title="Weergave" variant="ios" [backdropCloses]="true" (closed)="viewOpen.set(false)">
        <div body class="register-view">
          <div class="ios-group" role="group" aria-label="Lijstindeling">
            <label class="ios-cell register-view__row">
              <span>Sorteren</span>
              <select [value]="settings().sort" (change)="sortChanged($event)">
                @for (option of sortOptions; track option.id) {
                  <option [value]="option.id" [selected]="settings().sort === option.id">{{ option.label }}</option>
                }
              </select>
            </label>
            <label class="ios-cell register-view__row">
              <span>Groeperen op status</span>
              <input type="checkbox" [checked]="settings().grouped"
                     (change)="settingsChange.emit({ grouped: !settings().grouped })" />
            </label>
            <label class="ios-cell register-view__row">
              <span>Compacte rijen</span>
              <input type="checkbox" [checked]="settings().compact"
                     (change)="settingsChange.emit({ compact: !settings().compact })" />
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
  readonly desktop = inject(DesktopViewport);
  readonly viewOpen = signal(false);

  readonly count = input.required<string>();
  readonly settings = input.required<RegisterSettings>();
  readonly saved = input(false);
  readonly settingsChange = output<Partial<RegisterSettings>>();
  readonly applySaved = output<void>();
  readonly saveCurrent = output<void>();
  readonly removeSaved = output<void>();
  readonly sortOptions = sorts;

  sortChanged(event: Event): void {
    const sort = sorts.find(option => option.id === (event.target as HTMLSelectElement).value)?.id;
    if (sort) this.settingsChange.emit({ sort });
  }
}

export type RegisterPreview = {
  title: string;
  subtitle: string;
  facts: Array<{ label: string; value: string }>;
  attention?: readonly string[];
  route: [string, number];
  shortcuts?: { label: string; query: { tab?: string; section?: string }; path?: [string, number] }[];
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
        @if (data().shortcuts?.length) {
          <nav class="order-shortcuts" aria-label="Meteen openen">
            @for (link of data().shortcuts; track link.label) {
              <a [routerLink]="link.path ?? data().route" [queryParams]="link.query" (click)="closed.emit()">
                {{ link.label }} <app-icon name="chevron-right" [size]="14"/>
              </a>
            }
          </nav>
        }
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
