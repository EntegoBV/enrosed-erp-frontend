import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ClosedDuoLayout, DUO_WORKSPACES } from '../core/platform/closed-duo-layout';

@Component({
  selector: 'app-closed-duo-control',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (layout.available) {
      <section aria-label="Gesloten Duo">
        <h3>Gesloten Duo</h3>
        @for (app of apps(); track app.key) {
          <label>
            <span>{{ app.name }}</span>
            <select [attr.aria-label]="'Gesloten Duo · ' + app.name" [value]="layout.mode(app.key)"
                    (change)="layout.set(app.key, option.value)" #option>
              <option value="duo">Duo-indeling</option>
              <option value="iphone">Standaard iPhone</option>
              <option value="hybrid">Hybride</option>
            </select>
          </label>
        }
        <p>Alleen bij dichtgevouwen scherm. Hybride combineert de iPhone-indeling met acties rechts.
          Scrol omlaag om ze in te klappen en tik om ze weer te tonen.</p>
        @if (layout.temporary()) { <p role="status">Deze keuze geldt alleen voor deze sessie.</p> }
      </section>
    }
  `,
  styles: `
    :host { display: contents; }
    section { padding: 12px 14px; margin-block: 8px 16px; border-radius: 18px; background: var(--surface); color: var(--ink); }
    h3 { margin: 0 0 4px; font-size: 15px; font-weight: 650; letter-spacing: -.02em; }
    label { display: flex; align-items: center; flex-wrap: wrap; gap: 0 6px; min-height: 48px; font-size: 14px; }
    label + label { border-top: 1px solid var(--line); }
    select { cursor: pointer; min-width: 0; max-width: 100%; margin-left: auto; padding: 0 2px;
      border: none; background: transparent; color: var(--rose-dark); min-height: 44px;
      font: inherit; font-weight: 580; text-align: right; text-align-last: right; }
    select:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; border-radius: 8px; }
    p { margin: 4px 0 0; color: var(--ink-2); font-size: 12.5px; line-height: 1.4; }
  `,
})
export class ClosedDuoControl {
  readonly layout = inject(ClosedDuoLayout);
  readonly allApps = input(false);
  readonly apps = computed(() => this.allApps() ? DUO_WORKSPACES
    : DUO_WORKSPACES.filter(app => app.key === this.layout.workspace()));
}
