import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { STANDARD_PAYMENT_TERMS } from '../../core/api/geo';
import { EurPipe } from '../../shared/pipes';

/**
 * 'Betaalverdeling' (2026-12-03, Emre on VF-2026-0018: "waarom zie ik niks
 * van vooraf betaling … 30% - 70% … Ik moet rechts kunnen aanpassen").
 * Payment terms are text on the document ("30% voorschot / 70% bij levering",
 * often from the customer profile). Terms made of percentages are shown here
 * as parts with their amounts, and each part but the last can be changed;
 * the last takes the rest. A change becomes the document's own terms (no
 * longer "Van de klant"); a result that matches the standard list is stored
 * as that standard text, so the PDF still translates it. Nothing is invoiced
 * separately: for real voorschotfacturen see 'Voorschotfactuur maken…' on a
 * quote. Styles: src/styles/sales-advance-billing.scss (paysplit-*).
 */
export interface PaymentSplitPart { pct: number; label: string }

const PART = /^(\d+(?:[.,]\d+)?)\s*%\s*(.*)$/;

/** The parts of terms like "30% voorschot / 70% bij levering"; null when the terms are no percentage split. */
export function parsePaymentSplit(terms: string | null | undefined): PaymentSplitPart[] | null {
  const pieces = (terms ?? '').split('/').map((piece) => piece.trim()).filter(Boolean);
  if (pieces.length < 2) return null;
  const parts: PaymentSplitPart[] = [];
  for (const piece of pieces) {
    const match = PART.exec(piece);
    if (!match) return null;
    parts.push({ pct: Number(match[1].replace(',', '.')), label: match[2].trim() });
  }
  const sum = parts.reduce((total, part) => total + part.pct, 0);
  return Math.abs(sum - 100) < 0.01 && parts.every((part) => part.pct > 0) ? parts : null;
}

function pctText(pct: number): string {
  return String(Math.round(pct * 100) / 100).replace('.', ',');
}

/** Back to text; the standard spelling when it matches one (the PDF translates only those). */
export function paymentSplitTerms(parts: PaymentSplitPart[]): string {
  const text = parts.map((part) => `${pctText(part.pct)}%${part.label ? ' ' + part.label : ''}`).join(' / ');
  const standard = STANDARD_PAYMENT_TERMS.find((term) => term.toLowerCase() === text.toLowerCase());
  return standard ?? text;
}

@Component({
  selector: 'app-sales-payment-split',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EurPipe],
  template: `
    @if (rows(); as rows) {
      <section class="paysplit" [class.paysplit--ios]="variant() === 'ios'" aria-label="Betaalverdeling">
        <header class="paysplit__head">
          <b>Betaalverdeling</b>
          <small>{{ fromCustomer() ? 'van de klant' : 'dit document' }} · {{ totalEur() | eur }} incl. btw</small>
        </header>
        <ul class="paysplit__list">
          @for (row of rows; track $index; let last = $last) {
            <li class="paysplit__row">
              @if (editable() && !last) {
                <label class="paysplit__pct">
                  <input class="input" type="number" inputmode="decimal" min="1" max="99" step="1"
                         [attr.aria-label]="'Percentage ' + (row.label || 'deel ' + ($index + 1))"
                         [value]="row.pct" (change)="setPct($index, $any($event.target).value, $any($event.target))"
                         (keydown.enter)="$any($event.target).blur()" /><span>%</span>
                </label>
              } @else {
                <span class="paysplit__pct paysplit__pct--fixed">{{ pct(row.pct) }} %</span>
              }
              <span class="paysplit__label">{{ row.label || 'deel ' + ($index + 1) }}@if (last && editable()) { <small>de rest</small> }</span>
              <b class="paysplit__amount">{{ row.amountEur | eur }}</b>
              @if (row.state) { <span [class]="'adv-pill adv-pill--' + row.state.cls"><i aria-hidden="true"></i>{{ row.state.label }}</span> }
            </li>
          }
        </ul>
        @if (editable()) { <p class="paysplit__hint">Pas het percentage aan; de laatste regel neemt de rest. Dit staat zo op het document.</p> }
      </section>
    }
  `,
})
export class SalesPaymentSplit {
  /** The terms that print on the document (own terms, else the customer's). */
  readonly terms = input<string | null | undefined>(null);
  readonly fromCustomer = input(false);
  readonly totalEur = input(0);
  /** Received so far on an issued invoice; null hides the payment state. */
  readonly receivedEur = input<number | null>(null);
  readonly editable = input(false);
  readonly variant = input<'default' | 'ios'>('default');
  readonly termsChange = output<string>();

  readonly parts = computed(() => parsePaymentSplit(this.terms()));
  readonly rows = computed(() => {
    const parts = this.parts();
    if (!parts) return null;
    const total = this.totalEur() || 0, received = this.receivedEur();
    let left = Math.round(total * 100), before = 0;
    return parts.map((part, index) => {
      const cents = index === parts.length - 1 ? left : Math.round(total * part.pct);
      left -= cents;
      const amountEur = cents / 100, from = before;
      before += amountEur;
      let state: { cls: string; label: string } | null = null;
      if (received != null) {
        if (received >= before - 0.005) state = { cls: 'ok', label: 'Ontvangen' };
        else if (received > from + 0.005) state = { cls: 'warn', label: 'Deels' };
        else state = { cls: 'rose', label: 'Open' };
      }
      return { ...part, amountEur, state };
    });
  });

  pct(value: number): string { return pctText(value); }

  setPct(index: number, raw: string, field?: HTMLInputElement): void {
    const parts = this.parts();
    if (!parts) return;
    const othersBefore = parts.slice(0, -1).reduce((sum, part, i) => i === index ? sum : sum + part.pct, 0);
    let value = Math.round(Number(String(raw).replace(',', '.')) * 100) / 100;
    const max = 100 - othersBefore - 1;
    if (!Number.isFinite(value) || value <= 0 || max < 1) { if (field) field.value = String(parts[index].pct); return; }
    value = Math.min(Math.max(value, 1), max);
    if (field) field.value = String(value);
    const next = parts.map((part, i) => i === index ? { ...part, pct: value } : part);
    next[next.length - 1] = { ...next[next.length - 1], pct: Math.round((100 - othersBefore - value) * 100) / 100 };
    const text = paymentSplitTerms(next);
    if (text !== this.terms()) this.termsChange.emit(text);
  }
}
