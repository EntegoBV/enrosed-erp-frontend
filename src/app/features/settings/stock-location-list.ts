import { formatEur } from '../../shared/money';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogApi } from '../../core/api/catalog-api';
import { StockLevel, StockLocation } from '../../core/api/models';
import { messageOf } from '../../core/api/errors';
import { LoadError, LOAD_ERROR_FALLBACK } from '../../shared/load-error';
import { PageHeader } from '../../shared/page-header';
import { Sheet, Ui } from '../../shared/ui';
import { Skeleton } from '../../shared/skeleton';
import { locationStock } from '../products/product-figures';

/**
 * Where stock can lie: the warehouse and every sales point.
 *
 * Only locations that count for the website feed the figure customers see;
 * what lies at a stand is there to be sold on the spot.
 */
@Component({
  selector: 'app-stock-location-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PageHeader, Sheet, Skeleton, LoadError],
  template: `
    <app-page-header [showBack]="true" title="Voorraadlocaties" subtitle="Waar je voorraad ligt en verkoopt">
      <button class="btn btn--primary btn--sm hide-mobile" type="button" (click)="open(null)">
        + Locatie
      </button>
    </app-page-header>

    <div class="content content--narrow">
      <details class="explainer">
        <summary>Welke voorraad telt waar?</summary>
        <div class="explainer__body">
          <p>Website, portaal en offertes tellen alleen de voorraad van locaties die <b>ter beschikking staan voor alle verkoopkanalen</b> - normaal het magazijn.</p>
          <p>Een <b>verkooppunt</b> zoals TICA heeft eigen voorraad die daar ter plaatse verkocht wordt; die telt niet mee voor de website. Verplaatsen tussen locaties doe je onder Voorraad.</p>
          <p>Een locatie kan daarnaast een <b>publiek afhaalpunt</b> zijn. Afhalen is gratis; klanten zien alleen de publieke naam, het publieke adres en de instructies die je hieronder invult.</p>
        </div>
      </details>

      @if (loadError(); as error) {
        <app-load-error [message]="error" [busy]="loading()" (retry)="load()" />
      } @else {
      <div class="card mt-12"><div class="list">
        @for (location of locations(); track location.id) {
          <button class="list-item" type="button" style="text-align:left;width:100%;border-width:0 0 1px"
                  [class.list-item--inactive]="!location.active" (click)="open(location)">
            <div class="list-item__body">
              <div class="list-item__title">{{ location.name }}</div>
              <div class="list-item__meta">
                {{ location.kindLabel }}
                @if (location.address) { · {{ location.address }} }
              </div>
              <!-- What lies there, from the stock levels and the landed costs; "—" until they arrive. -->
              <div class="list-item__meta location-stock">{{ stockLine(location.id) }}</div>
            </div>
            <div class="list-item__end location-flags">
              @if (location.countsForWebsite) { <span class="badge badge--ok">alle kanalen</span> }
              @else { <span class="badge">enkel ter plaatse</span> }
              @if (location.publicPickupPoint) { <span class="badge badge--rose">publiek afhaalpunt</span> }
              @if (!location.active) { <span class="badge">inactief</span> }
            </div>
            <span class="list-item__chev">›</span>
          </button>
        } @empty {
          @if (loading()) { <app-skeleton kind="list" [rows]="2" /> }
          @else { <div class="empty"><div class="empty__title">Nog geen locaties</div></div> }
        }
      </div></div>
      }
    </div>

    <button class="fab" type="button" (click)="open(null)">+ Locatie</button>

    @if (editing()) {
      <app-sheet [title]="isNew() ? 'Locatie toevoegen' : draft().name" (closed)="editing.set(false)">
        <div body><div class="form-grid">
          <div class="field span-2"><label class="req" for="l-name">Naam</label>
            <input class="input" id="l-name" [ngModel]="draft().name" placeholder="bijv. TICA Aalsmeer"
                   (ngModelChange)="patch({ name: $event })" /></div>
          <div class="field"><label for="l-kind">Soort</label>
            <select class="select" id="l-kind" [ngModel]="draft().kind" [disabled]="isMain()"
                    (ngModelChange)="setKind($event)">
              <option value="WAREHOUSE">Magazijn</option>
              <option value="SALES_POINT">Verkooppunt</option>
            </select></div>
          <div class="field"><label for="l-code">Code <span class="opt"></span></label>
            <input class="input mono" id="l-code" [ngModel]="draft().code" [disabled]="isMain()"
                   placeholder="automatisch" (ngModelChange)="patch({ code: $event })" /></div>
          <div class="field span-2"><label for="l-address">Adres <span class="opt"></span></label>
            <input class="input" id="l-address" [ngModel]="draft().address"
                   (ngModelChange)="patch({ address: $event })" /></div>
          <div class="field span-2">
            <label class="row" style="gap:8px;cursor:pointer">
              <input type="checkbox" [ngModel]="draft().countsForWebsite"
                     (ngModelChange)="patch({ countsForWebsite: $event })" />
              <span>Voorraad ter beschikking voor alle verkoopkanalen</span>
            </label>
            @if (draft().countsForWebsite) {
              <span class="hint">Wat hier ligt, kan via elk kanaal verkocht worden: website, portaal en offertes tellen deze voorraad mee.</span>
            } @else {
              <span class="hint">Wat hier ligt, wordt alleen ter plaatse verkocht (bv. een TICA-stand); website, portaal en offertes tellen deze voorraad niet mee.</span>
            }
          </div>
          <section class="public-pickup span-2" aria-labelledby="public-pickup-title">
            <div class="public-pickup__head">
              <div>
                <b id="public-pickup-title">Publiek afhaalpunt</b>
                <span>Gratis afhalen als leveringskeuze in het online offertesysteem.</span>
              </div>
              <label class="switch-row">
                <input type="checkbox" [ngModel]="draft().publicPickupPoint"
                       (ngModelChange)="patch({ publicPickupPoint: $event })" />
                <span>Tonen aan klanten</span>
              </label>
            </div>
            @if (draft().publicPickupPoint) {
              <div class="public-pickup__fields">
                <div class="field">
                  <label class="req" for="l-pickup-label">Naam voor klanten</label>
                  <input class="input" id="l-pickup-label" [ngModel]="draft().publicPickupLabel"
                         placeholder="Afhalen bij Enrosed, Aartselaar"
                         (ngModelChange)="patch({ publicPickupLabel: $event })" />
                </div>
                <div class="field">
                  <label for="l-pickup-position">Volgorde</label>
                  <input class="input num" id="l-pickup-position" type="number" min="0" step="1"
                         [ngModel]="draft().publicPickupPosition"
                         (ngModelChange)="patch({ publicPickupPosition: numberOrNull($event) })" />
                </div>
                <div class="field span-2">
                  <label class="req" for="l-pickup-address">Adres voor klanten</label>
                  <input class="input" id="l-pickup-address" [ngModel]="draft().publicPickupAddress"
                         placeholder="Straat 1, 2630 Aartselaar, België"
                         (ngModelChange)="patch({ publicPickupAddress: $event })" />
                  <span class="hint">Dit adres staat letterlijk bij de gratis afhaaloptie op de website.</span>
                </div>
                <div class="field span-2">
                  <label for="l-pickup-instructions">Afhaalinstructies <span class="opt"></span></label>
                  <textarea class="textarea" id="l-pickup-instructions" rows="3"
                            [ngModel]="draft().publicPickupInstructions"
                            placeholder="Bijvoorbeeld: aanmelden aan de receptie, ma-vr tussen 9:00 en 16:00."
                            (ngModelChange)="patch({ publicPickupInstructions: $event })"></textarea>
                </div>
                @if (!draft().active) {
                  <div class="public-pickup__warning span-2" role="note">
                    Deze locatie is inactief en verschijnt pas als afhaalpunt wanneer je ze opnieuw activeert.
                  </div>
                }
              </div>
            } @else {
              <p>Interne locatiegegevens blijven onzichtbaar op de website.</p>
            }
          </section>
          @if (!isMain()) {
            <div class="field span-2">
              <label class="switch-row" [class.switch-row--on]="draft().active">
                <span class="switch-row__copy">
                  <b>{{ draft().active ? 'Actief' : 'Inactief' }}</b>
                  <small>{{ draft().active ? 'Telt mee in de voorraad en kan gekozen worden bij boekingen.' : 'Blijft bestaan, maar telt niet mee en is niet te kiezen bij boekingen.' }}</small>
                </span>
                <input class="switch-row__input" type="checkbox" role="switch" [attr.aria-checked]="draft().active"
                       [ngModel]="draft().active" (ngModelChange)="patch({ active: $event })" />
                <span class="switch-row__track" aria-hidden="true"><i></i></span>
              </label>
            </div>
          }
        </div></div>
        <div foot style="display:contents">
          @if (!isNew() && !isMain()) {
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
  styles: `
    .location-flags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
    .list-item--inactive { opacity: .6; }
    .public-pickup { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--rose-line); border-radius: var(--r-sm); background: var(--rose-soft); }
    .public-pickup__head { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
    .public-pickup__head > div { display: grid; gap: 3px; }
    .public-pickup__head b { font-size: 16px; }
    .public-pickup__head span, .public-pickup > p { color: var(--muted); font-size: 13px; line-height: 1.45; }
    .switch-row { display: flex; min-height: 44px; flex: none; align-items: center; gap: 8px; padding: 8px 11px; border: 1px solid var(--rose-line); border-radius: 10px; background: var(--surface); cursor: pointer; }
    .switch-row span { color: var(--rose-dark); font-weight: 750; }
    .public-pickup__fields { display: grid; grid-template-columns: minmax(0, 1fr) 120px; gap: 12px; }
    .public-pickup__warning { padding: 10px 12px; border-radius: 9px; background: var(--warn-soft); color: var(--warn); font-size: 13px; }
    @media (max-width: 620px) {
      .public-pickup__head { align-items: stretch; flex-direction: column; }
      .public-pickup__fields { grid-template-columns: 1fr; }
      .public-pickup__fields .span-2 { grid-column: auto; }
    }
  `,
})
export class StockLocationList {
  private readonly catalog = inject(CatalogApi);
  private readonly ui = inject(Ui);

  readonly locations = signal<StockLocation[]>([]);
  readonly loading = signal(true);
  /** Set when the list could not be fetched: the screen shows why instead of "Nog geen locaties". */
  readonly loadError = signal<string | null>(null);
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly draft = signal<StockLocation>(blank());
  readonly isNew = computed(() => this.draft().id === null);
  readonly isMain = computed(() => this.draft().code === 'MAIN');

  constructor() {
    void this.load();
  }

  /** Per location: products with stock and their value at landed cost, asked after the list shows. */
  private readonly stockByLocation = signal<Map<number, { products: number; value: number }> | null>(null);

  stockLine(locationId: number | null): string {
    const all = this.stockByLocation();
    if (!all || locationId === null) return '—';
    const own = all.get(locationId) ?? { products: 0, value: 0 };
    const value = formatEur(own.value);
    return `${own.products} product${own.products === 1 ? '' : 'en'} op voorraad · ${value} tegen kostprijs`;
  }

  private async loadStock(): Promise<void> {
    try {
      const [levels, products] = await Promise.all([this.catalog.stockLevels(), this.catalog.products()]);
      /* The same basis as Voorraad: active products only, valued per level to the cent. */
      this.stockByLocation.set(locationStock(levels, products));
    } catch {
      /* The stock line is a bonus: it stays "—". */
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.locations.set((await this.catalog.stockLocations()).map(normalizePickupFields));
      this.loadError.set(null);
    } catch (failure: unknown) {
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
      return;
    } finally {
      this.loading.set(false);
    }
    if (this.stockByLocation() === null) void this.loadStock();
  }

  open(location: StockLocation | null): void {
    this.draft.set(location ? normalizePickupFields({ ...location }) : blank(this.locations().length));
    this.editing.set(true);
  }

  patch(changes: Partial<StockLocation>): void {
    this.draft.update((location) => ({ ...location, ...changes }));
  }

  /** A new warehouse serves every channel, a new sales point only the spot itself; an existing location keeps its own choice. */
  setKind(kind: StockLocation['kind']): void {
    this.patch(this.isNew() ? { kind, countsForWebsite: kind === 'WAREHOUSE' } : { kind });
  }

  numberOrNull(value: number | string | null): number | null {
    if (value === null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : null;
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    if (!this.draft().name.trim()) {
      this.ui.toast('Geef de locatie een naam', 'err');
      document.getElementById('l-name')?.focus();
      return;
    }
    if (this.draft().publicPickupPoint
        && (!this.draft().publicPickupLabel?.trim() || !this.draft().publicPickupAddress?.trim())) {
      this.ui.toast('Vul voor het publieke afhaalpunt een klantnaam en adres in', 'err');
      document.getElementById(this.draft().publicPickupLabel?.trim() ? 'l-pickup-address' : 'l-pickup-label')?.focus();
      return;
    }
    const draft = this.draft();
    const stored = this.locations().find((location) => location.id === draft.id);
    this.saving.set(true);
    try {
      /* What lies at an inactive location can no longer be seen or moved. Read now: this page may be older than the last booking. */
      const left = stored?.active && !draft.active ? stockLeft(stored, await this.catalog.stockLevels()) : null;
      if (left) {
        this.ui.toast(left, 'err');
        return;
      }
      await this.catalog.saveStockLocation(draft);
      this.editing.set(false);
      await this.load();
      this.ui.toast('Locatie opgeslagen', 'ok');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Opslaan mislukt'), 'err');
    } finally {
      this.saving.set(false);
    }
  }

  remove(): void {
    const location = this.draft();
    if (location.id === null) return;
    this.ui.confirm(
      { title: 'Locatie verwijderen', message: `<b>${location.name}</b> verwijderen? Dat kan alleen als er niets meer ligt.`,
        confirmLabel: 'Verwijderen', danger: true },
      async () => {
        try {
          await this.catalog.deleteStockLocation(location.id!);
          this.editing.set(false);
          await this.load();
          this.ui.toast('Locatie verwijderd');
        } catch (failure: unknown) {
          this.ui.toast(messageOf(failure, 'Verwijderen mislukt'), 'err');
        }
      });
  }
}

function blank(position = 0): StockLocation {
  return { id: null, code: null, name: '', kind: 'SALES_POINT', address: null, active: true,
    countsForWebsite: false, receivesByDefault: false, position,
    publicPickupPoint: false, publicPickupLabel: null, publicPickupAddress: null,
    publicPickupInstructions: null, publicPickupPosition: position };
}

/** Why a location cannot be switched off yet, null when it is empty. A count below zero has to be put right first too. */
function stockLeft(location: StockLocation, levels: readonly StockLevel[]): string | null {
  const left = levels.filter((level) => level.locationId === location.id && (level.quantity || level.loosePieces))
    .map((level) => level.quantity * (level.piecesPerUnit ?? 1) + (level.loosePieces ?? 0));
  if (!left.length) return null;
  const pieces = left.reduce((sum, count) => sum + Math.max(0, count), 0);
  return pieces
    ? `Er ligt nog voorraad op ${location.name} (${pieces.toLocaleString('nl-BE')} ${pieces === 1 ? 'stuk' : 'stuks'}); verplaats die eerst`
    : `De voorraad op ${location.name} staat onder nul; doe daar eerst een hertelling`;
}

/** Allows the editor to open while an older server response is being replaced. */
function normalizePickupFields(location: StockLocation): StockLocation {
  return {
    ...location,
    publicPickupPoint: location.publicPickupPoint ?? false,
    publicPickupLabel: location.publicPickupLabel ?? null,
    publicPickupAddress: location.publicPickupAddress ?? null,
    publicPickupInstructions: location.publicPickupInstructions ?? null,
    publicPickupPosition: location.publicPickupPosition ?? location.position,
  };
}
