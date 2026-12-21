import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { CompanySuggestion } from '../../core/api/company-research-api';
import { Customer } from '../../core/api/models';

const labels = {
  vatNumber: 'Btw-nummer', company: 'Officiële naam', address: 'Straat en huisnummer',
  postalCode: 'Postcode', city: 'Plaats', countryCode: 'Land',
};
type Field = keyof typeof labels;
export type CompanyFields = Pick<Customer, Field> & { id?: number | null };
export type CompanyPatch = Partial<Pick<Customer, Field>>;

function comparable(field: Field, value: string) {
  const clean = value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('nl-BE');
  return field === 'vatNumber' || field === 'postalCode' ? clean.replace(/[\s.-]/g, '') : clean;
}

/** Never writes a customer. The user selects individual differences and reviews them in the normal edit form. */
@Component({
  selector: 'app-company-suggestion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let data = suggestion();
    @if (changes().length) {
      <section aria-label="Voorstellen voor de klantfiche">
        <strong>{{ data.alternative ? 'Ander btw-nummer gevonden' : data.address ? 'Adres en bedrijfsgegevens' : 'Bedrijfsgegevens' }}</strong>
        @if (data.alternative) {
          <p>VIES bevestigt dit voorstel op naam van {{ data.company }}. Controleer of dit de juiste onderneming is.</p>
          @if (data.foundBy; as found) { <a [href]="found.url" target="_blank" rel="noopener noreferrer">Gevonden via {{ found.source }} ↗</a> }
        }
        @if (data.address) { <p>Dit is de maatschappelijke zetel. Het leveradres kan verschillen.</p> }
        <a [href]="data.url" target="_blank" rel="noopener noreferrer">{{ data.source }} ↗</a>
        <div class="changes">
          @for (row of changes(); track row.key) {
            <label>
              @if (editing()) {
                <input type="checkbox" [checked]="selected().has(row.key)" (change)="toggle(row.key)" />
              }
              <span><small>{{ row.label }}</small>
                <span class="values"><span>{{ row.before || 'Leeg' }}</span><span aria-hidden="true">→</span>
                <b>{{ row.after }}</b></span>
              </span>
            </label>
          }
        </div>
        @if (editing()) {
          @if (application()) {
            <p>Alleen het formulier voor de nieuwe klant verandert. Overnemen geeft geen toegang.</p>
          } @else {
            <p>Kies wat je wilt overnemen. De wijzigingen worden pas bewaard bij Opslaan.</p>
          }
          <div class="buttons">
            @if (addressKeys().length > 1) {
              <button type="button" class="btn btn--sm" (click)="selectAddress()">Adres selecteren</button>
            }
            <button type="button" class="btn btn--primary btn--sm" [disabled]="!selected().size" (click)="use()">
              Overnemen @if (selected().size) { ({{ selected().size }}) }
            </button>
          </div>
        } @else {
          <button type="button" class="btn btn--primary btn--sm" (click)="edit.emit()">Voorstel in klantfiche bekijken</button>
        }
      </section>
    } @else if (data.address) {
      <p class="same">Het adres komt overeen met <a [href]="data.url" rel="noopener noreferrer" target="_blank">{{ data.source }} ↗</a></p>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    section { border: 1px solid var(--rose-line); background: var(--surface); padding: 12px; border-radius: 13px;
      color: var(--ink); font-size: 13px; overflow-wrap: anywhere; line-height: 1.45; }
    strong { font-size: 14px; }
    p { margin: 4px 0 6px; color: var(--ink-2); }
    .same { font-size: 13px; margin: 0; color: var(--ok); }
    a { font-size: 12.5px; color: var(--action); text-underline-offset: 3px; }
    .changes { display: grid; margin: 8px 0; border-top: 1px solid var(--line); }
    label { display: flex; gap: 10px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--line); min-height: 46px; }
    label:has(input) { cursor: pointer; }
    input { accent-color: var(--action); width: 18px; height: 18px; flex: none; }
    small { color: var(--muted); font-size: 12px; display: block; font-weight: 500; }
    .values { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; color: var(--muted); line-height: 1.4; }
    b { font-weight: 670; color: var(--ink); }
    .buttons { display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    button.btn { height: auto; min-height: 40px; white-space: normal; text-align: center; }
  `,
})
export class CompanySuggestionPanel {
  readonly suggestion = input.required<CompanySuggestion>();
  readonly customer = input.required<CompanyFields>();
  readonly application = input(false);
  readonly editing = input(false);
  readonly edit = output<void>();
  readonly apply = output<CompanyPatch>();
  readonly selected = signal<Set<Field>>(new Set());

  readonly changes = computed(() => {
    const data = this.suggestion(), customer = this.customer();
    return (Object.keys(labels) as Field[]).flatMap(key => {
      const after = data[key]?.trim();
      const before = customer[key]?.trim() ?? '';
      if (!after || comparable(key, after) === comparable(key, before)) return [];
      return [{ key, label: labels[key], before, after }];
    });
  });
  readonly addressKeys = computed(() => this.changes().map(row => row.key)
    .filter(key => key === 'address' || key === 'city' || key === 'postalCode' || key === 'countryCode'));
  private readonly basis = computed(() => JSON.stringify([this.customer().id, this.suggestion().checkedAt, this.changes()]));

  constructor() {
    effect(() => { this.basis(); this.selected.set(new Set()); });
  }

  toggle(key: Field) {
    this.selected.update(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  selectAddress() { this.selected.update(current => new Set([...current, ...this.addressKeys()])); }

  use() {
    const patch: CompanyPatch = {};
    for (const {key, after} of this.changes()) {
      if (this.selected().has(key)) patch[key] = after;
    }
    if (Object.keys(patch).length) this.apply.emit(patch);
  }
}
