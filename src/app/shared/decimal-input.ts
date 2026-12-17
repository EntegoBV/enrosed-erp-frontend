import { Directive, ElementRef, HostListener, forwardRef, inject, input } from '@angular/core';
import { centUp, hasSubCents } from './money';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/**
 * A text field that behaves like a number field but speaks Belgian: "12,5"
 * and "12.5" both arrive as 12.5, and the value shows with a comma.
 *
 * <input type="number"> rejects the comma a Dutch keyboard offers first,
 * and on a phone that meant retyping every measurement. The model stays a
 * plain number (or null when empty), so nothing downstream changes.
 */
@Directive({
  selector: 'input[appDecimal]',
  host: { type: 'text', inputmode: 'decimal', autocomplete: 'off' },
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => DecimalInput),
    multi: true,
  }],
})
export class DecimalInput implements ControlValueAccessor {
  private readonly element = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private onChange: (value: number | null) => void = () => {};
  private onTouched: () => void = () => {};
  /** The number the field currently represents; typing rewrites it. */
  private current: number | null = null;
  /**
   * A price field (`<input appDecimal cents>`): without focus it shows two decimals, rounded up (0,602753 reads 0,61);
   * with focus the exact stored value, to edit. Nothing is written back unless he types.
   */
  readonly cents = input(false, { transform: (value: boolean | string) => value !== false && value !== 'false' });
  /**
   * A field where he types a sales price (`<input appDecimal cents roundUp>`: catalogue price list, klantprijs, fixed price):
   * a typed third decimal becomes the price rounded up to the cent in the model (3,421 → 3.43), as every amount reads.
   */
  readonly roundUp = input(false, { transform: (value: boolean | string) => value !== false && value !== 'false' });

  writeValue(value: unknown): void {
    const number = toNumber(value);
    const field = this.element.nativeElement;
    const focused = document.activeElement === field;
    /* Do not reformat under the user's fingers: "12," must stay "12,"
       while they are still typing the decimals. */
    if (number === this.current && focused) return;
    this.current = number;
    /* A price that arrives while the field has focus (a group price filled in the row he just tabbed to) keeps the
       at-rest text unless it has more than whole cents, and keeps the select-all Tab gave it. */
    const allSelected = focused && field.value.length > 0 && field.selectionStart === 0 && field.selectionEnd === field.value.length;
    field.value = this.text(!focused || (this.cents() && !hasSubCents(number)));
    if (allSelected) field.select();
  }

  /** The field's text: exact while editing, two decimals rounded up at rest for a price field. */
  private text(atRest: boolean): string {
    if (this.current === null) return '';
    const shown = atRest && this.cents() ? centUp(this.current).toFixed(2) : String(this.current);
    return shown.replace('.', ',');
  }

  /**
   * With focus a price field shows the exact stored value, but only when that really has more than whole cents:
   * rewriting '2,50' to '2,5' would drop Chrome's select-all after Tab, so typing would add to the old price.
   */
  @HostListener('focus')
  onFocus(): void {
    const field = this.element.nativeElement;
    if (!this.cents() || !hasSubCents(this.current)) return;
    const allSelected = field.value.length > 0 && field.selectionStart === 0 && field.selectionEnd === field.value.length;
    field.value = this.text(false);
    if (allSelected) field.select();
  }

  registerOnChange(fn: (value: number | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(disabled: boolean): void { this.element.nativeElement.disabled = disabled; }

  @HostListener('input')
  onInput(): void {
    const typed = toNumber(this.element.nativeElement.value);
    /* The model gets the rounded-up price at once, so Enter saves what the field will read after leaving it. */
    this.current = this.roundUp() && typed !== null && hasSubCents(typed) ? centUp(typed) : typed;
    this.onChange(this.current);
  }

  @HostListener('blur')
  onBlur(): void {
    this.onTouched();
    /* Tidy on leaving: "12,50" becomes "12,5" (a price field "12,50"), a lone comma disappears. */
    this.element.nativeElement.value = this.text(true);
  }
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/\s/g, '').replace(',', '.');
  if (text === '' || text === '.' || text === '-') return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}
