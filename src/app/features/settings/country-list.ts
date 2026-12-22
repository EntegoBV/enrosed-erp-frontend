import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { EurPipe } from '../../shared/pipes';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { SalesApi } from '../../core/api/sales-api';
import { Country } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { LoadError, LOAD_ERROR_FALLBACK } from '../../shared/load-error';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { CarrierManager } from './carrier-manager';
import { countryName } from '../../core/api/geo';
import { CountryPicker } from '../../shared/country-picker';
import { Sheet, Ui } from '../../shared/ui';

function blank(): Country {
  return { code: '', name: '', minOrderValue: 1500, freightPerPallet: 95,
           minFreight: 250, handling: 0, vatRatePct: 21, transitDays: 5, euMember: true };
}

@Component({
  selector: 'app-country-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PageHeader, Sheet, Skeleton, LoadError, CarrierManager, CountryPicker, EurPipe],
  template: `
    <app-page-header [showBack]="true" title="Landen & vracht" subtitle="Minimum order, palletvracht en staffels">
      @if (tab() === 'LANDEN' && !loadError()) {
        <button class="btn btn--primary btn--sm hide-mobile" type="button" [disabled]="loading()" (click)="open(null)">
          + Land
        </button>
      }
    </app-page-header>

    <div class="content">
      <!-- Two halves of the same subject: the country's own tariff, and the
           shipping organisations whose staffels can replace it. -->
      <div class="doc-tabs" role="tablist" aria-label="Landen of verzendorganisaties">
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'LANDEN'"
                [class.doc-tabs__active]="tab() === 'LANDEN'" (click)="tab.set('LANDEN')">
          Landen
        </button>
        <button type="button" role="tab" [attr.aria-selected]="tab() === 'CARRIERS'"
                [class.doc-tabs__active]="tab() === 'CARRIERS'" (click)="tab.set('CARRIERS')">
          Verzendorganisaties
        </button>
      </div>

      @if (tab() === 'CARRIERS') {
        <app-carrier-manager />
      } @else {
      <details class="explainer">
        <summary>Hoe wordt vracht berekend?</summary>
        <div class="explainer__body">
          <p>Verkoop gaat op pallets over de weg. Per land staat een tarief per pallet, een minimum per zending en de transittijd in werkdagen.</p>
          <p>Vracht = <b>pallets × tarief</b>, maar nooit minder dan het <b>minimum</b>. De administratie staat standaard op <b>0 EUR</b>. Onder het minimum orderbedrag kan een klant uit dat land niet bestellen.</p>
        </div>
      </details>

      <div class="search-bar mt-12">
        <input class="input" type="search" placeholder="Zoek op land of landcode…"
               [ngModel]="query()" (ngModelChange)="query.set($event)" />
      </div>

      @if (loadError(); as error) {
        <app-load-error [message]="error" [busy]="loading()" (retry)="load()" />
      } @else {
      <div class="card"><div class="list">
        @for (country of filtered(); track country.code) {
          <button class="list-item" type="button" style="text-align:left;width:100%;border-width:0 0 1px"
                  (click)="open(country)">
            <span class="flag">{{ country.code }}</span>
            <div class="list-item__body">
              <div class="list-item__title">{{ country.name }}</div>
              <div class="list-item__meta">
                min. {{ country.minOrderValue | eur }} · {{ country.transitDays }} werkdagen ·
                BTW {{ country.vatRatePct }}%
                @if (!country.euMember) { · <span class="warn-text">buiten EU</span> }
              </div>
            </div>
            <div class="list-item__end">
              <div class="strong num">{{ country.freightPerPallet | eur }}</div>
              <div class="tiny muted">per pallet</div>
            </div>
            <span class="list-item__chev">›</span>
          </button>
        } @empty {
          @if (loading()) { <app-skeleton kind="list" [rows]="4" /> }
          @else { <div class="empty"><div class="empty__title">Geen landen gevonden</div></div> }
        }
      </div></div>
      }
      }
    </div>

    <!-- Not without the list: every country would be offered as new, and saved over the stored one. -->
    @if (tab() === 'LANDEN' && !loadError()) {
      <button class="fab" type="button" [disabled]="loading()" (click)="open(null)">+ Land</button>
    }

    @if (editing()) {
      <app-sheet [title]="isNew() ? 'Land toevoegen' : draft().name"
                 (closed)="editing.set(false)">
        <div body><div class="form-grid">
          @if (isNew()) {
            <!-- One pick fills both code and name; nobody should have to know
                 that Ireland is IE. -->
            <div class="field span-2"><label class="req" for="k-code">Land</label>
              <app-country-picker inputId="k-code" [value]="draft().code" [exclude]="configuredCodes()"
                                  (changed)="pickCountry($event)" /></div>
          }
          <div class="field"><label for="k-min">Minimum orderwaarde</label>
            <div class="input-affix">
              <input class="input num right" id="k-min" type="number" step="100"
                     [ngModel]="draft().minOrderValue"
                     (ngModelChange)="patch({ minOrderValue: +$event })" />
              <span class="input-affix__suffix">EUR</span></div></div>
          <div class="field"><label for="k-pallet">Vracht per pallet</label>
            <div class="input-affix">
              <input class="input num right" id="k-pallet" type="number" step="5"
                     [ngModel]="draft().freightPerPallet"
                     (ngModelChange)="patch({ freightPerPallet: +$event })" />
              <span class="input-affix__suffix">EUR</span></div></div>
          <div class="field"><label for="k-minfreight">Minimum vrachtkost</label>
            <div class="input-affix">
              <input class="input num right" id="k-minfreight" type="number" step="10"
                     [ngModel]="draft().minFreight"
                     (ngModelChange)="patch({ minFreight: +$event })" />
              <span class="input-affix__suffix">EUR</span></div></div>
          <div class="field"><label for="k-handling">Administratie</label>
            <div class="input-affix">
              <input class="input num right" id="k-handling" type="number" step="5"
                     [ngModel]="draft().handling"
                     (ngModelChange)="patch({ handling: +$event })" />
              <span class="input-affix__suffix">EUR</span></div></div>
          <div class="field"><label for="k-vat">BTW</label>
            <div class="input-affix">
              <input class="input num right" id="k-vat" type="number" step="0.1"
                     [ngModel]="draft().vatRatePct"
                     (ngModelChange)="patch({ vatRatePct: +$event })" />
              <span class="input-affix__suffix">%</span></div></div>
          <div class="field span-2">
            <label class="row" style="gap:8px;cursor:pointer">
              <input type="checkbox" [ngModel]="draft().euMember"
                     (ngModelChange)="patch({ euMember: $event })" />
              <span>Lidstaat van de EU</span>
            </label>
            <span class="hint">
              Bepaalt het BTW-regime: binnen de EU met een geldig BTW-nummer is de levering
              intracommunautair en vrijgesteld, daarbuiten is het uitvoer.
            </span>
          </div>
          <div class="field"><label for="k-transit">Transittijd</label>
            <div class="input-affix">
              <input class="input num right" id="k-transit" type="number" step="1"
                     [ngModel]="draft().transitDays"
                     (ngModelChange)="patch({ transitDays: +$event })" />
              <span class="input-affix__suffix">werkdagen</span></div></div>
        </div>
        <div class="alert alert--info mt-8">
          <span class="alert__icon">≈</span>
          <div>4 pallets = <b>{{ example() | eur }}</b> vracht.</div>
        </div></div>
        <div foot style="display:contents">
          @if (!isNew()) {
            <button class="btn btn--danger" type="button" (click)="remove()">Verwijderen</button>
          }
          <span class="spacer"></span>
          <button class="btn" type="button" (click)="editing.set(false)">Annuleren</button>
          <button class="btn btn--primary" type="button" [disabled]="saving()" (click)="save()">
            {{ saving() ? 'Bezig…' : 'Opslaan' }}
          </button>
        </div>
      </app-sheet>
    }
  `,
  styles: [`
    .doc-tabs { display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-bottom:12px;padding:4px;
      border:1px solid var(--line);border-radius:14px;background:var(--surface) }
    .doc-tabs button { min-height:40px;border:0;border-radius:10px;background:transparent;color:var(--muted);
      font:inherit;font-size:12.5px;font-weight:680;cursor:pointer }
    .doc-tabs__active { background:var(--rose-soft)!important;color:var(--rose-dark)!important }
  `],
})
export class CountryList {
  readonly tab = signal<'LANDEN' | 'CARRIERS'>(
    inject(ActivatedRoute).snapshot.queryParamMap.get('tab') === 'verzendorganisaties' ? 'CARRIERS' : 'LANDEN');

  /** A country already configured is not offered again; editing one goes through its own row. */
  readonly configuredCodes = computed(() => this.countries().map((country) => country.code));

  /** Filling code and name together keeps them consistent by construction. */
  pickCountry(code: string): void {
    this.patch({ code, name: countryName(code) });
  }

  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);

  readonly countries = signal<Country[]>([]);
  readonly loading = signal(true);
  /** Set when the list could not be fetched: the screen shows why instead of "Geen landen gevonden". */
  readonly loadError = signal<string | null>(null);
  readonly query = signal('');
  readonly editing = signal(false);
  readonly isNew = signal(false);
  readonly draft = signal<Country>(blank());

  constructor() { void this.load(); }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.countries.set(await this.sales.countries());
      this.loadError.set(null);
    } catch (failure: unknown) {
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
    } finally {
      this.loading.set(false);
    }
  }

  readonly filtered = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return this.countries().filter((country) => !needle ||
      `${country.code} ${country.name}`.toLowerCase().includes(needle));
  });

  readonly example = computed(() => {
    const country = this.draft();
    return Math.max(4 * country.freightPerPallet, country.minFreight) + country.handling;
  });

  open(country: Country | null): void {
    this.isNew.set(!country);
    this.draft.set(country ? { ...country } : blank());
    this.editing.set(true);
  }

  patch(changes: Partial<Country>): void {
    this.draft.update((country) => ({ ...country, ...changes }));
  }

  readonly saving = signal(false);

  async save(): Promise<void> {
    if (this.saving()) return;
    const country = this.draft();
    if (this.isNew() && country.code.length !== 2) {
      this.ui.toast('Landcode moet 2 letters zijn', 'err');
      document.getElementById('k-code')?.focus();
      return;
    }
    this.saving.set(true);
    try {
      await this.sales.saveCountry(country);
      this.editing.set(false);
      await this.load();
      this.ui.toast('Land opgeslagen');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Opslaan mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  remove(): void {
    if (this.saving()) return;
    const country = this.draft();
    this.ui.confirm(
      { title: 'Land verwijderen', message: `<b>${country.name}</b> verwijderen?`,
        confirmLabel: 'Verwijderen', danger: true },
      async () => {
        this.saving.set(true);
        try {
          /* The server also deletes a country in use: the documents to it then lose their freight and VAT rate. */
          const customers = await this.sales.customers().catch(() => null);
          if (!customers) {
            this.ui.toast(`De klanten konden niet worden geteld; ${country.name} is niet verwijderd.`, 'err');
            return;
          }
          const count = customers.filter((customer) => (customer.countryCode ?? '').trim().toUpperCase() === country.code.toUpperCase()).length;
          if (count) {
            this.ui.toast(`${country.name} is het land van ${count} ${count === 1 ? 'klant' : 'klanten'} en kan niet worden verwijderd.`, 'err');
            return;
          }
          await this.sales.deleteCountry(country.code);
          this.editing.set(false);
          await this.load();
          this.ui.toast('Land verwijderd');
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
        } finally {
          this.saving.set(false);
        }
      });
  }
}
