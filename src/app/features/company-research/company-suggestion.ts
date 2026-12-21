import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { CompanySuggestion, CustomerSource } from '../../core/api/company-research-api';
import { DateNlPipe } from '../../shared/pipes';
import { Customer } from '../../core/api/models';

const labels = {
  vatNumber: 'Btw-nummer', company: 'Officiële naam', address: 'Straat en huisnummer',
  postalCode: 'Postcode', city: 'Plaats', countryCode: 'Land',
};
type Field = keyof typeof labels;
export type CompanyFields = Pick<Customer, Field> & { id?: number | null; contact?: string | null };
export type CompanyPatch = Partial<Pick<Customer, Field>>;

function comparable(field: Field, value: string) {
  const clean = value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('nl-BE');
  return field === 'vatNumber' || field === 'postalCode' ? clean.replace(/[\s.-]/g, '') : clean;
}

/** Never writes a customer. The user selects individual differences and reviews them in the normal edit form. */
@Component({
  selector: 'app-company-suggestion',
  imports: [DateNlPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let data = current();
    @if (choices().length > 1 && editing()) {
      <fieldset class="offices">
        <legend>Welk factuuradres heeft de klant bevestigd?</legend>
        <p>De bronnen vermelden verschillende adressen. Kies het juiste adres en controleer de velden hieronder.</p>
        <div class="office-options">
          @for (option of choices(); track option.url) {
            <button type="button" class="office" [attr.aria-pressed]="option.url === data.url" (click)="pick(option)">
              <span><i aria-hidden="true"></i>{{ option.source }}</span>
              <b>{{ option.address }}</b>
              <span>{{ option.postalCode }} {{ option.city }}</span>
              <small>{{ option === suggestion() ? 'VIES-controle' : 'Handmatig aangevuld' }} · {{ option.checkedAt | dateNl }}</small>
            </button>
          }
        </div>
      </fieldset>
    }
    @if (changes().length) {
      <section aria-label="Voorstellen voor de klantfiche">
        <strong>{{ holder() ? 'Adres van de btw-houder' : data.alternative ? 'Ander btw-nummer gevonden' : data.address ? 'Adres en bedrijfsgegevens' : 'Bedrijfsgegevens' }}</strong>
        @if (holder()) {
          <p>VIES vermeldt <b>{{ holder() }}</b>. De naam op de fiche is <b>{{ customer().company }}</b>.</p>
          @if (otherOffice() && (!editing() || choices().length < 2)) { <p class="attention">Een andere bron vermeldt {{ otherOffice() }}. Vraag welk adres geldt voor de factuur.</p> }
        }
        @if (data.alternative) {
          <p>VIES bevestigt dit voorstel op naam van {{ data.company }}. Controleer of dit de juiste onderneming is.</p>
          @if (data.foundBy; as found) { <a [href]="found.url" target="_blank" rel="noopener noreferrer">Gevonden via {{ found.source }} ↗</a> }
        }
        @if (data.address) { <p>Controleer het factuuradres. Het leveradres kan verschillen.</p> }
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
          @if (holder()) {
            <label class="confirm"><input type="checkbox" [checked]="confirmed()" (change)="confirmed.set(!confirmed())"/>
              <b>Ik heb gecontroleerd dat dit nummer en dit adres bij deze klant horen.</b></label>
          }
          @if (application()) {
            <p>Alleen het formulier voor de nieuwe klant verandert. Overnemen geeft geen toegang.</p>
          } @else {
            <p>Kies wat je wilt overnemen. De wijzigingen worden pas bewaard bij Opslaan.</p>
          }
          <div class="buttons">
            @if (changes().length > 1 && !holder()) {
              <button type="button" class="btn btn--sm" (click)="selectAll()">Alles selecteren</button>
            }
            @if (addressKeys().length > 1 && !holder() && changes().length > addressKeys().length) {
              <button type="button" class="btn btn--sm" (click)="selectAddress()">Adres selecteren</button>
            }
            <button type="button" class="btn btn--primary btn--sm" [disabled]="!selected().size || (!!holder() && !confirmed())" (click)="use()">
              {{ holder() ? 'Adres overnemen' : 'Overnemen' }} @if (selected().size) { ({{ selected().size }}) }
            </button>
          </div>
        } @else {
          <button type="button" class="btn btn--primary btn--sm" (click)="edit.emit()">{{ data.address ? 'Adres overnemen in klantfiche' : 'Voorstel in klantfiche bekijken' }}</button>
        }
      </section>
    } @else if (data.address) {
      @if (choices().length > 1 && !editing()) {
        <button type="button" class="btn btn--sm" (click)="edit.emit()">Adressen vergelijken in klantfiche</button>
      }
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
    a { font-size: 12.5px; color: var(--rose-dark); text-underline-offset: 3px; }
    .offices { margin: 8px 0; min-width: 0; border: 1px solid var(--rose-line); padding: 10px 12px 12px;
      background: var(--surface); border-radius: 14px; font-size: 13px; overflow-wrap: anywhere; }
    legend { color: var(--ink); font-size: 14px; font-weight: 700; padding-inline: 5px; }
    .office-options { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(224px,100%),1fr)); gap: 8px; }
    .office { border: 1px solid var(--line); display: grid; grid-template-columns: minmax(0,1fr); align-content: start; gap: 2px; min-width: 0;
      padding: 12px; color: var(--ink-2); background: var(--surface); text-align: left; cursor: pointer; border-radius: 11px; font: inherit; }
    .office[aria-pressed=true] { border-color: var(--rose-dark); background: var(--rose-soft); }
    .office span:first-child { display: flex; align-items: center; gap: 7px; color: var(--rose-dark); font-weight: 660; margin-bottom: 5px; }
    .office i { border-radius: 50%; width: 15px; flex: none; height: 15px; border: 1px solid currentColor; }
    .office[aria-pressed=true] i { border-width: 5px; }
    .office small { margin-top: 5px; color: var(--ink-2); }
    .changes { display: grid; margin: 8px 0; border-top: 1px solid var(--line); }
    label { display: flex; gap: 10px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--line); min-height: 46px; }
    label:has(input) { cursor: pointer; }
    input { accent-color: var(--rose-dark); width: 18px; height: 18px; flex: none; }
    small { color: var(--muted); font-size: 12px; display: block; font-weight: 500; }
    .values { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; color: var(--muted); line-height: 1.4; }
    b { font-weight: 670; color: var(--ink); }
    .confirm, .attention { padding: 10px; background: var(--warn-soft); border-radius: 10px; border: 0; color: var(--warn); }
    .confirm b { font-size: 13px; font-weight: 580; }
    .buttons { display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    button.btn { height: auto; min-height: 40px; white-space: normal; text-align: center; }
  `,
})
export class CompanySuggestionPanel {
  readonly suggestion = input.required<CompanySuggestion>();
  readonly customer = input.required<CompanyFields>();
  readonly application = input(false);
  readonly holder = input<string | null>(null);
  readonly otherOffice = input<string | null>(null);
  readonly supplemental = input<CustomerSource[]>([]);
  readonly confirmed = signal(false);
  private readonly chosen = signal<string | null>(null);
  readonly choices = computed(() => {
    const first = this.suggestion(), proposals = [first];
    if (!this.holder() || !this.customer().id || !first.address) return proposals;
    const identity = (s: CompanySuggestion) => [s.address, s.postalCode, s.city].join('').toLowerCase().replace(/[.,\s]+/g,'');
    for (const item of this.supplemental()) {
      const offer = item.officeProposal;
      if (item.scope === 'NUMBER' && offer?.url === item.url && offer?.checkedAt && offer.address && offer.postalCode
        && offer.city && offer.countryCode === first.countryCode && !offer.vatNumber && !offer.company
        && !proposals.some(entry => entry.url === offer.url || identity(entry) === identity(offer))) proposals.push(offer);
    }
    return proposals;
  });
  readonly current = computed(() => this.choices().find(option => option.url === this.chosen()) ?? this.suggestion());
  pick(option: CompanySuggestion) {
    if (this.current().url === option.url) return;
    this.confirmed.set(false);
    this.chosen.set(option.url);
  }
  readonly editing = input(false);
  readonly edit = output<void>();
  readonly apply = output<CompanyPatch>();
  readonly selected = signal<Set<Field>>(new Set());

  readonly changes = computed(() => {
    const data = this.current(), customer = this.customer();
    return (Object.keys(labels) as Field[]).flatMap(key => {
      if (this.holder() && !['address', 'city', 'postalCode'].includes(key)) return [];
      const after = data[key]?.trim();
      const before = customer[key]?.trim() ?? '';
      if (!after || comparable(key, after) === comparable(key, before)) return [];
      return [{ key, label: labels[key], before, after }];
    });
  });
  readonly addressKeys = computed(() => this.changes().map(row => row.key)
    .filter(key => key === 'address' || key === 'city' || key === 'postalCode' || key === 'countryCode'));
  private readonly basis = computed(() => JSON.stringify([this.customer().id, this.suggestion().checkedAt, this.current().url, this.current().checkedAt, this.holder(), this.otherOffice(), this.customer().company, this.customer().vatNumber, this.customer().countryCode, this.changes()]));

  constructor() {
    effect(() => {
      this.basis();
      this.confirmed.set(false);
      this.selected.set(new Set(this.changes().filter(row => !row.before).map(row => row.key)));
    });
  }

  toggle(key: Field) {
    this.selected.update(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  selectAll() { this.selected.set(new Set(this.changes().map(row => row.key))); }
  selectAddress() { this.selected.update(current => new Set([...current, ...this.addressKeys()])); }

  use() {
    if (this.holder() && !this.confirmed()) return;
    if (!this.suggestion().checkedAt || !(Date.parse(this.suggestion().checkedAt!) + 86400000 > Date.now())) return;
    const patch: CompanyPatch = {};
    for (const {key, after} of this.changes()) {
      if (this.selected().has(key)) patch[key] = after;
    }
    if (Object.keys(patch).length) this.apply.emit(patch);
  }
}
