import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Theme } from '../core/platform/theme';
import { ClosedDuoControl } from './closed-duo-control';

@Component({
  selector: 'app-appearance-control',
  imports: [ClosedDuoControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" aria-label="Weergave">
      @for (mode of theme.modes; track mode.key) {
        <button type="button" [attr.aria-pressed]="theme.appearance() === mode.key" (click)="theme.setAppearance(mode.key)">
          {{ mode.label }}
        </button>
      }
    </div>
    <app-closed-duo-control [allApps]="true" />
  `,
  styles: `
    :host { display: block; padding: 6px 12px 12px; }
    div { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 4px; background: var(--bg); border-radius: 14px; }
    button { border: 0; background: none; border-radius: 11px; color: var(--ink-2); padding: 0 3px; min-height: 36px; font-size: 13px; font-weight: 580; cursor: pointer; }
    button[aria-pressed=true] { background: var(--surface); color: var(--rose-dark); box-shadow: var(--sh-1); }
    @media (pointer:coarse) { button { min-height: 44px; } }
  `,
})
export class AppearanceControl { readonly theme = inject(Theme); }
