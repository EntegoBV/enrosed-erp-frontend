import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';

const QUICK = [21, 12, 6, 0] as const;

/** A bank line has no tax rate. Keep a missing rate distinct from an explicit
 * zero, including when a custom field is cleared. Never change the value
 * merely because the user opens the custom editor. */
@Component({
  selector: 'app-vat-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" aria-label="Btw-percentage">
      @for (pct of rates; track pct) {
        <button type="button" [attr.aria-pressed]="!custom() && value() === pct" (click)="pick(pct)">{{ pct }}%</button>
      }
      <button type="button" [attr.aria-pressed]="custom()" [attr.aria-expanded]="custom()" (click)="edit()">Anders</button>
    </div>
    @if (custom()) {
      <label><input #field class="input" type="number" min="0" max="100" step="0.01" inputmode="decimal"
             aria-label="Ander btw-percentage" placeholder="Percentage" [value]="value() ?? ''"
             (input)="change(field.valueAsNumber)" /><i>%</i></label>
    }
  `,
  styles: `
    :host { display: grid; width: 100%; gap: 7px; min-width: 0; }
    div { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)) minmax(65px,1.35fr); gap: 4px; background: var(--surface-2); padding: 4px; border-radius: 14px; }
    button { cursor: pointer; min-width: 0; min-height: 36px; border: 0; border-radius: 11px; background: transparent; padding: 3px; color: var(--ink-2); font: 635 13px/1.1 var(--font); }
    button[aria-pressed=true] { background: var(--action); color: #fff; }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: -3px; }
    label { position: relative; display: block; max-width: 188px; }
    label input { width: 100%; padding-right: 32px; }
    i { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: var(--muted); font-style: normal; }
    @media (hover:none) { button { min-height: 44px; } }
    @media (prefers-reduced-motion:no-preference) { button { transition: background-color .14s, color .14s; } }
  `,
})
export class VatChoice {
  readonly value = input.required<number | null | undefined>();
  readonly changed = output<number | null>();
  readonly rates = QUICK;
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly injector = inject(Injector);
  private readonly editing = signal(false);
  readonly custom = computed(() => this.editing() || (this.value() != null && !QUICK.some(pct => pct === this.value())));

  pick(rate: number): void {
    this.editing.set(false);
    this.changed.emit(rate);
  }

  edit(): void {
    this.editing.set(true);
    afterNextRender(() => {
      const field = this.field()?.nativeElement;
      field?.focus(); field?.select();
    }, { injector: this.injector });
  }

  change(value: number): void {
    this.editing.set(true);
    this.changed.emit(Number.isFinite(value) ? value : null);
  }
}
