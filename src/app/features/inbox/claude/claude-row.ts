import { ChangeDetectionStrategy, Component, ViewEncapsulation, input, output } from '@angular/core';
import { MailIcon, type MailIconName } from '../ui/mail-icon';

export interface ClaudePill {
  id: string;
  label: string;
  icon: MailIconName;
}

/**
 * The suggestion row (ai-ontwerp 5.4): at most two pills and the sparkle, always last, which opens the panel with
 * everything. Under the newest mail from them and at the foot of the writing field; a step (5.3: what the mail asks
 * for) comes first on the accent's soft ground, also without AI. A tap does the work at once. Pill: 32 high with a
 * mouse, 36 on touch with a 44 press area.
 */
@Component({
  selector: 'app-claude-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [MailIcon],
  host: { class: 'cr', role: 'group', '[attr.aria-label]': "'Claude'" },
  template: `
    @if (step(); as pill) {
      <button type="button" class="cr__pill cr__pill--step" [attr.data-step]="pill.id" (pointerdown)="hold($event)"
              (click)="picked.emit({ id: 'step', from: $any($event.currentTarget) })">
        <app-mail-icon [name]="pill.icon" [size]="16" /><span>{{ pill.label }}</span></button>
    }
    @for (pill of pills(); track pill.id) {
      <button type="button" class="cr__pill" (pointerdown)="hold($event)" (click)="picked.emit({ id: pill.id, from: $any($event.currentTarget) })">
        <app-mail-icon [name]="pill.icon" [size]="16" /><span>{{ pill.label }}</span></button>
    }
    @if (sparkle()) {
      <button type="button" class="cr__spark" aria-label="Claude" title="Claude" aria-haspopup="dialog"
              (pointerdown)="hold($event)" (click)="picked.emit({ id: 'claude', from: $any($event.currentTarget) })">
        <app-mail-icon name="sparkle" [size]="18" /></button>
    }
  `,
  styles: [`
    app-claude-row.cr { display: flex; align-items: center; gap: var(--em-sp-6); min-width: 0; }
    app-claude-row .cr__pill, app-claude-row .cr__spark {
      position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; gap: var(--em-sp-6); height: 36px; margin: 0;
      padding: 0 var(--em-sp-12) 0 10px; border: 1px solid var(--em-c-hairline); border-radius: var(--em-r-capsule); background: var(--em-c-capsule-solid);
      color: var(--em-c-accent-deep); cursor: pointer; white-space: nowrap; -webkit-tap-highlight-color: transparent;
      font: var(--em-fw-semibold) var(--em-fs-meta)/var(--em-lh-meta) var(--em-font);
      transition: background-color var(--em-t-quick) var(--em-ease), transform var(--em-t-press) ease-out;
    }
    app-claude-row .cr__spark { width: 36px; padding: 0; }
    app-claude-row .cr__pill--step { flex: 0 1 auto; min-width: 0; background: var(--em-c-accent-soft); }
    app-claude-row .cr__pill--step span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    app-claude-row :is(.cr__pill, .cr__spark)::after { content: ''; position: absolute; inset: calc((100% - var(--em-sz-hit)) / 2) -3px; }
    app-claude-row :is(.cr__pill, .cr__spark):active { transform: scale(var(--em-press-scale)); background: var(--em-c-accent-soft); }
    app-claude-row :is(.cr__pill, .cr__spark):focus-visible { outline: 2px solid var(--em-c-accent); outline-offset: 2px; }
    app-mail-app.mail--desk app-claude-row :is(.cr__pill, .cr__spark) { height: 32px; }
    app-mail-app.mail--desk app-claude-row .cr__spark { width: 32px; }
    @media (hover: hover) { app-claude-row :is(.cr__pill, .cr__spark):hover { background: var(--em-c-accent-soft); } }
  `],
})
export class ClaudeRow {
  readonly pills = input<readonly ClaudePill[]>([]);
  /** The step (5.3), first; 'step' is its id in `picked`. */
  readonly step = input<ClaudePill | null>(null);
  readonly sparkle = input(true);
  /** A pill's id, 'step' for the step, or 'claude' for the sparkle; `from` is the button (the focus goes back there). */
  readonly picked = output<{ id: string; from: HTMLElement }>();

  /** A mouse press keeps the focus where it is (the writing field keeps its cursor). */
  hold(event: PointerEvent): void {
    if (event.pointerType === 'mouse') event.preventDefault();
  }
}
