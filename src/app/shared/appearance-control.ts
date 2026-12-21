import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Theme } from '../core/platform/theme';
import { ClosedDuoControl } from './closed-duo-control';

/** The key the script in index.html reads before the first paint: 'off' leaves the desk kit out for this browser. */
const DESK_KIT_KEY = 'enrosed.deskKit';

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
    @if (deskDevice) {
      <div class="desk-kit" role="group" aria-label="Bediening op de computer">
        <button type="button" [attr.aria-pressed]="!deskClassic" (click)="setDeskKit(true)">Desktop: nieuw</button>
        <button type="button" [attr.aria-pressed]="deskClassic" (click)="setDeskKit(false)">Desktop: klassiek</button>
      </div>
    }
    <app-closed-duo-control [allApps]="true" />
  `,
  styles: `
    :host { display: block; padding: 6px 12px 12px; }
    div { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 4px; background: var(--bg); border-radius: 14px; }
    div.desk-kit { grid-template-columns: repeat(2, 1fr); margin-top: 6px; }
    button { border: 0; background: none; border-radius: 11px; color: var(--ink-2); padding: 0 3px; min-height: 36px; font-size: 13px; font-weight: 580; cursor: pointer; }
    button[aria-pressed=true] { background: var(--surface); color: var(--rose-dark); box-shadow: var(--sh-1); }
    @media (pointer:coarse) { button { min-height: 44px; } }
  `,
})
export class AppearanceControl {
  readonly theme = inject(Theme);

  /**
   * The desk kit (styles/desk.scss, app/desk/) is for a computer with a mouse; only there is the choice shown. The
   * same condition as the script in index.html, which marks the device before the first paint.
   */
  readonly deskDevice = typeof matchMedia === 'function'
    && matchMedia('(min-width: 680px) and (hover: hover) and (pointer: fine)').matches
    && !document.documentElement.hasAttribute('data-host');
  /** "Klassiek": this browser asked for the app without the desk kit. */
  readonly deskClassic = deskKitOff();

  /** The kit is read once, while the page loads: the choice is stored and the page loads again. */
  setDeskKit(on: boolean): void {
    if (on === !this.deskClassic) return;
    try {
      if (on) localStorage.removeItem(DESK_KIT_KEY);
      else localStorage.setItem(DESK_KIT_KEY, 'off');
    } catch {
      return; /* No storage: the choice cannot be kept, so nothing changes. */
    }
    location.reload();
  }
}

function deskKitOff(): boolean {
  try {
    return localStorage.getItem(DESK_KIT_KEY) === 'off';
  } catch {
    return false;
  }
}
