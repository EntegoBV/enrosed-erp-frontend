import { PalletScanEntry } from './scan/pallet-scan-entry';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LANGUAGES, LanguageCode, type LoadRecordView, type LoadUnit, type OrderPallet, type Product, type SalesOrderView } from '../../core/api/models';
import { CatalogApi } from '../../core/api/catalog-api';
import { SalesApi } from '../../core/api/sales-api';
import {
  NormalizedPackingSlipPdfOptions,
  NormalizedSalesPdfOptions,
  PackingSlipPdfOptions,
  SalesPdfOptions,
  normalizePackingSlipPdfOptions,
  rememberPackingSlipDesign,
  rememberPackingSlipLayout,
  rememberedPackingSlipDesign,
  rememberedPackingSlipLayout,
  normalizeSalesPdfOptions,
} from '../../core/api/sales-pdf-options';
import { saveBlob } from '../../core/api/download';
import { PDF_TYPE, ShareRun, asFile } from '../../core/api/share';
import { ShareButtons } from '../../shared/share-buttons';
import { isStaleChunkError } from '../../core/platform/reload-guard';
import { messageOf } from '../../core/api/errors';
import { Sheet, Ui } from '../../shared/ui';
import { LoadRecordEditor } from './load-record-editor';
import { orderedProducts, packingUnits, palletsOnSlip, recordMismatchText, recordWarnings, sourceText, unitLine } from './load-record-model';
import { OrderPallets3d } from './order-pallets-3d';
import { carrierWords } from './pallet-calculator-model';

export type SalesPdfChoice = 'DOCUMENT' | 'PACKING_SLIP';

/** Shared, compact export settings for quotes, invoices and price-free packing slips. */
@Component({
  selector: 'app-sales-pdf-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PalletScanEntry, FormsModule, LoadRecordEditor, OrderPallets3d, ShareButtons, Sheet],
  template: `
    <app-sheet [title]="sheetTitle()" (closed)="close()">
      <div body>
        @if (dirty()) {
          <div class="save-warning" role="status">
            <span aria-hidden="true">!</span>
            <div>
              <b>Sla eerst je wijzigingen op.</b> De PDF gebruikt de laatst opgeslagen aantallen,
              prijzen en afspraken.
            </div>
          </div>
        }
        @if (staleBuild()) {
          <div class="download-error" role="alert">
            <b>De ERP is intussen bijgewerkt.</b
            ><span>Herlaad de pagina en download opnieuw: de 3D laadt dan weer.</span>
            <button class="btn btn--sm" type="button" (click)="reloadPage()">Pagina herladen</button>
          </div>
        } @else if (error()) {
          <div class="download-error" role="alert">
            <b>PDF maken lukte niet.</b><span>{{ error() }}</span>
          </div>
        }

        @if (choice() === null) {
          <p class="intro">
            Kies het document. Daarna zie je alleen de instellingen die daarop van toepassing zijn.
          </p>
          <div class="choice-groups">
            <section class="choice-group">
              <div class="choice-group__head">
                <strong>Voor de klant</strong
                ><small>
                  {{
                    agreementQuote()
                      ? 'Producten en het afgesproken voorschotbedrag; kies zelf of je de betaalafspraken toont.'
                      : creditNote()
                      ? 'Creditbedragen, btw en het tegoed blijven altijd zichtbaar; er bestaat geen pakbon van een creditnota.'
                      : invoice()
                      ? 'Bedragen, btw en het te betalen bedrag blijven altijd zichtbaar.'
                      : 'Prijzen en totalen blijven altijd zichtbaar.'
                  }}
                </small>
              </div>
              <button
                class="pdf-choice pdf-choice--primary"
                type="button"
                [disabled]="dirty() || busy()"
                (click)="open('DOCUMENT')"
              >
                <span class="paper" aria-hidden="true"
                  ><span></span><span></span><span></span
                ></span>
                <span class="choice-copy"
                  ><span class="choice-kicker">A4 · klantdocument</span>
                  <strong>{{ docWord() }} instellen</strong>
                  <small>Kies taal, presentatie, betaalafspraken en voorwaarden.</small></span
                >
                <span class="choice-action">Instellen</span>
              </button>
            </section>
            @if (!creditNote()) {
            <section class="choice-group">
              <div class="choice-group__head">
                <strong>Voor magazijn en transport</strong>
                <small>Operationele pakbon; prijzen kunnen hier nooit op verschijnen.</small>
              </div>
              <button
                class="pdf-choice"
                type="button"
                [disabled]="dirty() || busy()"
                (click)="open('PACKING_SLIP')"
              >
                <span class="paper paper--plain" aria-hidden="true"
                  ><span></span><span></span><span></span
                ></span>
                <span class="choice-copy"
                  ><span class="choice-kicker">A4 · prijsloos</span>
                  <strong>Pakbon instellen</strong
                  ><small>Kies taal en ontwerp; voeg zo nodig omdoos of barcode toe.</small></span
                >
                <span class="choice-action">Instellen</span>
              </button>
            </section>
            }
          </div>
        } @else if (choice() === 'DOCUMENT') {
          <div class="document-summary">
            <span class="paper" aria-hidden="true"><span></span><span></span><span></span></span>
            <span class="choice-copy"
              ><span class="choice-kicker">A4 · klantdocument</span>
              <strong>{{ docWord() }}</strong>
              <small>{{ documentOptionCount() }} aanvullende onderdelen gekozen</small></span
            >
          </div>
          <div class="base-includes">
            <b>Altijd zichtbaar</b
            ><span>{{
              agreementQuote()
                ? 'Offertenummer · klant · aantallen · afgesproken voorschotbedrag excl. btw'
                : creditNote()
                ? 'Creditnotanummer · factuur en reden · aantallen · prijzen · btw · totaal creditnota'
                : invoice()
                ? 'Factuurnummer · klant · aantallen · prijzen · btw · totaal en te betalen'
                : 'Offertenummer · klant · aantallen · prijzen · kortingen en totalen'
            }}</span>
          </div>

          <div class="document-fields">
            <div class="field">
              <label for="sales-pdf-name">Bestandsnaam</label>
              <div class="input-affix">
                <input
                  class="input"
                  id="sales-pdf-name"
                  [ngModel]="filename()"
                  [disabled]="busy()"
                  (ngModelChange)="filename.set($event)"
                /><span class="input-affix__suffix">.pdf</span>
              </div>
            </div>
            <div class="field">
              <label for="sales-pdf-language">Taal</label>
              <select
                class="select"
                id="sales-pdf-language"
                [ngModel]="documentOptions().language"
                [disabled]="busy()"
                (ngModelChange)="patchDocument({ language: $event })"
              >
                @for (language of languages; track language.code) {
                  <option [value]="language.code">
                    {{ language.label }}
                    @if (language.code === customerLanguage()) {
                      — klanttaal
                    }
                  </option>
                }
              </select>
            </div>
          </div>

          <div class="options-heading">
            <strong>Aanvullende inhoud</strong>
            <small
              >Omdoos, barcode en 3D staan standaard uit. De keuze geldt alleen voor deze
              download.</small
            >
          </div>
          <div class="pdf-options">
            <fieldset class="pdf-option-group">
              <legend>Productpresentatie</legend>
              <div class="option-grid">
                <label class="pdf-option"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().includePhotos"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ includePhotos: $event })"
                  />
                  <span
                    ><b>Productfoto's</b><small>Compacte foto naast de productregel.</small></span
                  ></label
                >
                <label class="pdf-option"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().includeProductDetails"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ includeProductDetails: $event })"
                  />
                  <span
                    ><b>Productdetails</b
                    ><small
                      >Artikelcode, kleur/variant, productmaat, verpakking en beschrijving.</small
                    ></span
                  ></label
                >
                <label class="pdf-option pdf-option--extra"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().showOuterCarton"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ showOuterCarton: $event })"
                  />
                  <span
                    ><b>Omdoos</b><small>Afmetingen en aantal stuks per omdoos.</small></span
                  ></label
                >
                <label class="pdf-option pdf-option--extra"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().showBarcode"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ showBarcode: $event })"
                  />
                  <span
                    ><b>Barcode</b
                    ><small>Product- en verpakkings-EAN waar beschikbaar.</small></span
                  ></label
                >
              </div>
            </fieldset>
            <fieldset class="pdf-option-group">
              <legend>Document</legend>
              <div class="option-grid">
                <label class="pdf-option"
                  ><input
                    id="sales-pdf-payment-details"
                    type="checkbox"
                    [ngModel]="documentOptions().includePaymentDetails"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ includePaymentDetails: $event })"
                  />
                  <span
                    ><b>Betaalafspraken en betaaloverzicht</b>
                    <small>{{
                      documentOptions().includePaymentDetails
                        ? agreementQuote()
                          ? 'Voorschottermijnen, financieringsafspraken en uitleg over de slotafrekening.'
                          : creditNote()
                            ? 'Het tegoed, de factuur en wat al verrekend of terugbetaald is.'
                          : invoice()
                            ? 'Betaalvoorwaarden, ontvangen betalingen en openstaand saldo.'
                            : 'Betalingsafspraken en toelichting bij het betaalbedrag.'
                        : agreementQuote()
                          ? 'Alleen het afgesproken voorschotbedrag excl. btw; geen termijnen of uitleg over de slotafrekening.'
                          : 'Het te betalen bedrag blijft staan; zonder betalingsafspraken, ontvangen bedragen of saldo-overzicht.'
                    }}</small></span
                  ></label
                >
                <label class="pdf-option"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().includeLogistics"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ includeLogistics: $event })"
                  />
                  <span
                    ><b>Levering en logistiek</b
                    ><small>Dozen, pallet of volume en levertermijn.</small></span
                  ></label
                >
                <label class="pdf-option"
                  ><input
                    type="checkbox"
                    [ngModel]="documentOptions().includeTerms"
                    [disabled]="busy()"
                    (ngModelChange)="patchDocument({ includeTerms: $event })"
                  />
                  <span
                    ><b>Voorwaarden bijvoegen</b
                    ><small>Volledige voorwaarden als laatste pagina.</small></span
                  ></label
                >
              </div>
            </fieldset>
            @if (palletsShown()) {
              <fieldset class="pdf-option-group">
                <legend>Lading</legend>
                <div class="option-grid">
                  <label class="pdf-option pdf-option--extra"
                    ><input
                      id="sales-pdf-load-plan"
                      type="checkbox"
                      [ngModel]="documentOptions().includeLoadPlan"
                      [disabled]="busy()"
                      (ngModelChange)="patchDocument({ includeLoadPlan: $event })"
                    />
                    <span
                      ><b>{{ words().list }} in 3D</b
                      ><small>Elke {{ words().one }} als 3D-beeld op een extra blad, zoals in de 3D-weergave.</small></span
                    ></label
                  >
                </div>
              </fieldset>
            }
          </div>
        } @else {
          <div class="document-summary">
            <span class="paper paper--plain" aria-hidden="true"
              ><span></span><span></span><span></span
            ></span>
            <span class="choice-copy"
              ><span class="choice-kicker">A4 · magazijn en transport</span><strong>Pakbon</strong>
              <small>{{
                packingOptionCount() === 0
                  ? 'Zonder extra productgegevens'
                  : packingOptionCount() +
                    ' extra ' +
                    (packingOptionCount() === 1 ? 'onderdeel' : 'onderdelen')
              }}</small></span
            >
          </div>
          <div class="base-includes base-includes--packing">
            <b>Altijd zichtbaar</b>
            <span
              >Afleveradres · productnamen · aantallen · kartons ·
              {{ packingOptions().layout === 'plain' ? '' : 'palletindeling ·' }} laadcontrole</span
            ><strong>Geen prijzen</strong>
          </div>
          <div class="field packing-language">
            <label for="sales-packing-language">Taal</label>
            <select
              class="select"
              id="sales-packing-language"
              [ngModel]="packingOptions().language"
              [disabled]="busy()"
              (ngModelChange)="patchPacking({ language: $event })"
            >
              @for (language of languages; track language.code) {
                <option [value]="language.code">
                  {{ language.label }}
                  @if (language.code === customerLanguage()) {
                    — klanttaal
                  }
                </option>
              }
            </select>
          </div>
          <div class="options-heading">
            <strong>Ontwerp</strong>
            <small>Je keuze blijft bewaard op dit toestel.</small>
          </div>
          <fieldset class="pdf-option-group packing-options">
            <div class="option-grid">
              <label class="pdf-option pdf-option--extra"
                ><input
                  type="radio"
                  name="packing-design"
                  [checked]="packingOptions().design === 'v1'"
                  [disabled]="busy()"
                  (change)="patchPacking({ design: 'v1' })"
                />
                <span><b>Klassiek</b><small>De pakbon zoals altijd.</small></span></label
              >
              <label class="pdf-option pdf-option--extra"
                ><input
                  type="radio"
                  name="packing-design"
                  [checked]="packingOptions().design === 'v2'"
                  [disabled]="busy()"
                  (change)="patchPacking({ design: 'v2' })"
                />
                <span
                  ><b>Nieuw</b><small>Klassiek kader, met foto, vinkje en naam, maat en kleur apart.</small></span
                ></label
              >
            </div>
          </fieldset>
          @if (palletsShown()) {
            <div class="options-heading"><strong>Vorm</strong></div>
            <fieldset class="pdf-option-group packing-options">
              <div class="option-grid">
                <label class="pdf-option pdf-option--extra"
                  ><input
                    type="radio"
                    name="packing-layout"
                    [checked]="packingOptions().layout === 'combined'"
                    [disabled]="busy()"
                    (change)="patchPacking({ layout: 'combined' })"
                  />
                  <span><b>Eén pakbon</b><small>Per {{ words().one }} gegroepeerd in één document.</small></span></label
                >
                <label class="pdf-option pdf-option--extra"
                  ><input
                    type="radio"
                    name="packing-layout"
                    [checked]="packingOptions().layout === 'per-pallet'"
                    [disabled]="busy()"
                    (change)="patchPacking({ layout: 'per-pallet' })"
                  />
                  <span
                    ><b>Per {{ words().one }} een blad</b
                    ><small>Eerst een overzicht, dan elke {{ words().one }} op een eigen blad.</small></span
                  ></label
                >
                <label class="pdf-option pdf-option--extra option-grid__wide"
                  ><input
                    type="radio"
                    name="packing-layout"
                    [checked]="packingOptions().layout === 'plain'"
                    [disabled]="busy()"
                    (change)="patchPacking({ layout: 'plain' })"
                  />
                  <span
                    ><b>Zonder {{ words().other }}</b
                    ><small>Alle producten in één lijst, op 1 pagina zolang het past.</small></span
                  ></label
                >
              </div>
            </fieldset>
            }
            @if (palletsShown() && packingOptions().layout !== 'plain') {
            <div class="options-heading">
              <strong>{{ words().list }} op de pakbon</strong>
              <small>{{ record() === undefined ? 'Laden…' : recordFailed() ? 'Laadindeling niet geladen' : source() }}</small>
            </div>
            <div class="lr">
              @if (record() !== undefined) {
                @if (listed().length) {
                  <ul class="lr-list">
                    @for (line of listed(); track $index) { <li>{{ line }}</li> }
                    @if (packing().units.length > listed().length) {
                      <li class="lr-more">en nog {{ packing().units.length - listed().length }}</li>
                    }
                  </ul>
                }
                @for (note of warnings(); track $index) { <p class="lr-warn">{{ note }}</p> }
                @if (orderView(); as order) { <app-pallet-scan-entry [view]="order" [customer]="customerName()" [disabled]="busy() || dirty() || saving() || recordFailed()" /> }
                <div class="lr-actions">
                  <button class="btn btn--sm" type="button" [disabled]="busy() || recordFailed()" (click)="editorOpen.set(true)">Aanduiden</button>
                  <button class="btn btn--sm" type="button" [disabled]="busy() || recordFailed() || !packing().units.length" (click)="view3d.set(true)">In 3D</button>
                  @if (record()) {
                    <button class="btn btn--sm lr-clear" type="button" [disabled]="busy() || clearing()" (click)="clearRecord()">Laadindeling wissen</button>
                  }
                </div>
              }
            </div>
          }
          <div class="options-heading">
            <strong>Extra productinformatie</strong>
            <small>Standaard uit.</small>
          </div>
          <fieldset class="pdf-option-group packing-options">
            <div class="option-grid">
              <label class="pdf-option pdf-option--extra"
                ><input
                  type="checkbox"
                  [ngModel]="packingOptions().showOuterCarton"
                  [disabled]="busy()"
                  (ngModelChange)="patchPacking({ showOuterCarton: $event })"
                />
                <span
                  ><b>Omdoos</b><small>Afmetingen en aantal stuks per omdoos.</small></span
                ></label
              >
              <label class="pdf-option pdf-option--extra"
                ><input
                  type="checkbox"
                  [ngModel]="packingOptions().showBarcode"
                  [disabled]="busy()"
                  (ngModelChange)="patchPacking({ showBarcode: $event })"
                />
                <span><b>Barcode</b><small>EAN voor snelle magazijncontrole.</small></span></label
              >
            </div>
          </fieldset>
        }
        @if (orderView(); as data) {
          @if (editorOpen()) {
            <app-load-record-editor [view]="data" [record]="record() ?? null" [products]="products()"
                                    [handLayout]="handLayout()" (layout)="layout.emit($event)"
                                    (saved)="recordChanged($event)" (closed)="editorOpen.set(false)" />
          }
          @if (view3d()) {
            <app-order-pallets-3d [view]="data" [products]="products()" [record]="record() ?? null"
                                  [handLayout]="handLayout()" (layout)="layout.emit($event)"
                                  (saved)="recordChanged($event)" (closed)="view3d.set(false)" />
          }
        }
      </div>

      <div foot class="sheet-actions">
        @if (choice() === null) {
          <button class="btn" type="button" [disabled]="busy()" (click)="close()">Sluiten</button>
          @if (dirty()) {
            <button
              class="btn btn--primary"
              type="button"
              [disabled]="saving()"
              (click)="saveRequested.emit()"
            >
              {{ saving() ? 'Opslaan…' : 'Wijzigingen opslaan' }}
            </button>
          }
        } @else {
          <button class="btn" type="button" [disabled]="busy()" (click)="back()">Terug</button>
          <app-share-buttons
            [downloadLabel]="choice() === 'PACKING_SLIP' ? 'Pakbon downloaden' : docWord() + ' downloaden'"
            [busyText]="drawing() ? '3D tekenen…' : choice() === 'PACKING_SLIP' ? 'Pakbon maken…' : 'PDF maken…'"
            [sharing]="busy() && sharing()" [downloading]="busy() && !sharing()"
            [ready]="shareRun.isReady(shareKey())" [disabled]="dirty()"
            (share)="shareSelected()" (download)="downloadSelected()" />
        }
      </div>
    </app-sheet>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .intro {
        margin: 0;
        color: var(--muted);
        font-size: 14px;
        line-height: 1.5;
      }
      .choice-groups {
        display: grid;
        gap: 15px;
        margin-top: 14px;
      }
      .choice-group {
        display: grid;
        gap: 7px;
      }
      .choice-group__head {
        display: grid;
        gap: 1px;
        padding: 0 2px;
      }
      .choice-group__head strong {
        font-size: 13.5px;
      }
      .choice-group__head small {
        color: var(--muted);
        font-size: 12px;
      }
      .pdf-choice {
        display: grid;
        min-height: 82px;
        grid-template-columns: 48px minmax(0, 1fr) auto;
        align-items: center;
        gap: 11px;
        width: 100%;
        padding: 12px 13px;
        border: 1px solid var(--line);
        border-radius: 14px;
        background: var(--surface);
        color: var(--ink);
        text-align: left;
        cursor: pointer;
      }
      .pdf-choice--primary {
        border-color: #ddc08a;
        background: linear-gradient(135deg, light-dark(#fffaf1, var(--gold-soft)), var(--surface));
      }
      .pdf-choice:hover:not(:disabled) {
        border-color: var(--gold);
        box-shadow: 0 9px 22px rgb(45 31 23/0.08);
      }
      .pdf-choice:disabled {
        cursor: not-allowed;
        opacity: 0.55;
      }
      .paper {
        display: grid;
        align-content: center;
        gap: 4px;
        width: 30px;
        height: 42px;
        justify-self: center;
        padding: 6px;
        border: 1px solid color-mix(in srgb, var(--gold) 64%, var(--line));
        border-radius: 4px;
        background: #fff8ef;
        box-shadow: 0 5px 12px rgb(45 31 23/0.1);
      }
      .paper--plain {
        border-color: var(--line);
        background: var(--surface);
      }
      .paper span {
        display: block;
        height: 2px;
        border-radius: 2px;
        background: color-mix(in srgb, var(--ink) 18%, transparent);
      }
      .paper span:first-child {
        width: 64%;
        background: var(--rose);
      }
      .choice-copy {
        display: flex;
        min-width: 0;
        flex-direction: column;
        gap: 2px;
      }
      .choice-kicker {
        color: var(--rose);
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.07em;
        text-transform: uppercase;
      }
      .choice-copy strong {
        font-size: 15px;
      }
      .choice-copy small {
        color: var(--muted);
        font-size: 11.5px;
        line-height: 1.35;
      }
      .choice-action {
        color: var(--rose);
        font-size: 12px;
        font-weight: 780;
      }
      .document-summary {
        display: grid;
        grid-template-columns: 48px minmax(0, 1fr);
        align-items: center;
        gap: 11px;
        padding: 11px 13px;
        border: 1px solid var(--rose-line);
        border-radius: 14px 14px 0 0;
        background: var(--rose-soft);
      }
      .base-includes {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border: 1px solid var(--rose-line);
        border-top: 0;
        border-radius: 0 0 14px 14px;
        background: var(--surface);
        font-size: 11.5px;
        line-height: 1.35;
      }
      .base-includes b {
        flex: none;
        color: var(--rose);
        font-size: 10.5px;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .base-includes span {
        min-width: 0;
        color: var(--muted);
      }
      .base-includes strong {
        margin-left: auto;
        font-size: 10.5px;
        white-space: nowrap;
      }
      .document-fields {
        display: grid;
        gap: 9px;
        margin-top: 13px;
      }
      .options-heading {
        display: grid;
        gap: 1px;
        margin-top: 13px;
      }
      .options-heading strong {
        font-size: 15px;
      }
      .options-heading small {
        color: var(--muted);
        font-size: 12px;
      }
      .pdf-options {
        display: grid;
        gap: 9px;
        margin-top: 9px;
      }
      .pdf-option-group {
        min-width: 0;
        margin: 0;
        padding: 6px;
        border: 1px solid var(--line);
        border-radius: 13px;
        background: var(--surface-2);
      }
      .pdf-option-group legend {
        padding: 0 6px;
        color: var(--rose);
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .option-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 5px;
      }
      .option-grid__wide {
        grid-column: 1 / -1;
      }
      .pdf-option {
        display: flex;
        min-height: 52px;
        align-items: flex-start;
        gap: 9px;
        padding: 9px 10px;
        border-radius: 9px;
        background: var(--surface);
        cursor: pointer;
      }
      .pdf-option--extra {
        border: 1px solid var(--rose-line);
      }
      .pdf-option input {
        width: 19px;
        height: 19px;
        flex: none;
        margin: 0;
        accent-color: var(--rose);
      }
      .pdf-option > span {
        display: grid;
        min-width: 0;
        gap: 1px;
      }
      .pdf-option b {
        font-size: 13px;
      }
      .pdf-option small {
        color: var(--muted);
        font-size: 11.5px;
        line-height: 1.35;
      }
      .packing-options {
        margin-top: 9px;
      }
      .packing-language {
        margin-top: 12px;
        max-width: 260px;
      }
      .lr {
        display: grid;
        gap: 8px;
        margin-top: 9px;
        padding: 10px 12px;
        border: 1px solid var(--line);
        border-radius: 13px;
        background: var(--surface-2);
      }
      .lr-list {
        display: grid;
        gap: 2px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .lr-more {
        color: var(--muted);
      }
      .lr-warn {
        margin: 0;
        color: var(--warn);
        font-size: 12.5px;
        font-weight: 600;
      }
      .lr-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .lr-clear {
        margin-left: auto;
        color: var(--danger);
      }
      .save-warning,
      .download-error {
        display: flex;
        gap: 9px;
        margin-bottom: 12px;
        padding: 11px 12px;
        border-radius: 11px;
        font-size: 13px;
        line-height: 1.45;
      }
      .save-warning {
        border: 1px solid var(--warn);
        background: var(--warn-soft);
      }
      .save-warning > span {
        display: grid;
        width: 24px;
        height: 24px;
        flex: none;
        place-items: center;
        border-radius: 50%;
        background: var(--warn);
        color: var(--surface);
        font-weight: 800;
      }
      .save-warning b {
        display: block;
      }
      .download-error .btn {
        align-self: flex-start;
        margin-top: 4px;
      }
      .download-error {
        flex-direction: column;
        border: 1px solid var(--danger);
        background: var(--danger-soft);
        color: var(--danger);
      }
      .sheet-actions {
        display: contents;
      }
      @media (min-width: 620px) {
        .document-fields {
          grid-template-columns: minmax(0, 1.25fr) minmax(190px, 0.75fr);
        }
      }
      @media (max-width: 620px) {
        .pdf-choice {
          grid-template-columns: 42px minmax(0, 1fr);
          padding: 11px;
        }
        .choice-action {
          grid-column: 2;
          justify-self: start;
        }
        .document-summary {
          grid-template-columns: 42px minmax(0, 1fr);
        }
        .base-includes {
          align-items: flex-start;
          flex-direction: column;
          gap: 2px;
        }
        .base-includes strong {
          margin-left: 0;
        }
        .option-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class SalesPdfSheet implements OnInit {
  private readonly sales = inject(SalesApi);
  private readonly catalog = inject(CatalogApi);
  private readonly ui = inject(Ui);

  readonly orderId = input.required<number>();
  readonly orderNumber = input.required<string>();
  readonly customerName = input('');
  readonly customerLanguage = input<LanguageCode>('NL');
  readonly invoice = input(false);
  /** A credit note: 'Creditnota instellen', no packing slip. */
  readonly creditNote = input(false);
  readonly agreementQuote = input(false);
  readonly dirty = input(false);
  readonly saving = input(false);
  readonly initialChoice = input<SalesPdfChoice | null>(null);
  /** The order as last saved, for the pakbon's pallets (laadindeling, 2026-12-10); without it the sheet shows none. */
  readonly orderView = input<SalesOrderView | null>(null, { alias: 'view' });
  /** The catalogue: omdoos sizes for 3D, names of products no longer on the order. */
  readonly products = input<readonly Product[]>([]);
  readonly closed = output<void>();
  readonly saveRequested = output<void>();
  /** The host takes a hand layout: on a concept, Aanduiden and 3D Bewaren make the pallets the order's own. */
  readonly handLayout = input(false);
  readonly layout = output<OrderPallet[]>();

  readonly languages = LANGUAGES;
  readonly filename = signal('');
  readonly choice = signal<SalesPdfChoice | null>(null);
  readonly documentOptions = signal<NormalizedSalesPdfOptions>(normalizeSalesPdfOptions());
  readonly packingOptions = signal<NormalizedPackingSlipPdfOptions>(
    normalizePackingSlipPdfOptions({ design: rememberedPackingSlipDesign(), layout: rememberedPackingSlipLayout() }),
  );
  /** The order's laadindeling: undefined until fetched (when the pakbon opens), null when there is none. */
  readonly record = signal<LoadRecordView | null | undefined>(undefined);
  readonly recordFailed = signal(false);
  private recordAsked = false;
  readonly clearing = signal(false);
  readonly editorOpen = signal(false);
  readonly view3d = signal(false);
  /** The pallets section: a document with goods on pallets (no credit note, no loose cartons). */
  readonly palletsShown = computed(() => {
    const view = this.orderView();
    return !!view && !this.creditNote() && palletsOnSlip(view);
  });
  readonly words = computed(() => carrierWords(this.orderView()?.order.palletProfile));
  /** What the pakbon prints: the laadindeling, the order's own pallets, or the automatic ones. */
  readonly packing = computed(() => {
    const view = this.orderView();
    return view ? packingUnits(view, this.record() ?? null) : { source: 'none' as const, units: [] as LoadUnit[] };
  });
  readonly source = computed(() => sourceText(this.packing().source, this.record() ?? null, this.words()));
  /** "Pallet 1 · 3 producten · 42 omdozen", the first eight. */
  readonly listed = computed(() => this.packing().units.slice(0, 8).map(unitLine));
  readonly warnings = computed(() => {
    const view = this.orderView();
    if (!view) return [];
    /* A kept laadindeling that no longer fits the order: the pakbon prints the order's pallets (as the server does). */
    const stale = recordMismatchText(view, this.record() ?? null);
    if (stale) return [`Bewaarde laadindeling past niet meer bij de order (${stale}) · de pakbon toont de ${this.packing().source === 'hand' ? 'eigen indeling' : 'berekende ' + this.words().other}`];
    return this.packing().source === 'record' ? recordWarnings(this.packing().units, orderedProducts(view)) : [];
  });
  readonly documentBusy = signal(false);
  /** The pallets are being drawn in 3D for the PDF (before the PDF itself is asked). */
  readonly drawing = signal(false);
  /**
   * The 3D part of an older build is no longer on the host (a release since this page loaded): only a reload helps.
   * Seen when the option is ticked (the part loads then) or at the download.
   */
  readonly staleBuild = signal(false);
  private snapshotPart: Promise<typeof import('./order-load-snapshot')> | null = null;
  readonly packingBusy = signal(false);
  readonly busy = computed(() => this.documentBusy() || this.packingBusy());
  readonly error = signal<string | null>(null);
  readonly documentOptionCount = computed(() => {
    const value = this.documentOptions();
    return [
      value.includePhotos,
      value.includeProductDetails,
      value.showOuterCarton,
      value.showBarcode,
      value.includeLogistics,
      value.includeTerms,
      value.includePaymentDetails,
      value.includeLoadPlan && this.palletsShown(),
    ].filter(Boolean).length;
  });
  readonly packingOptionCount = computed(() => {
    const value = this.packingOptions();
    return [value.showOuterCarton, value.showBarcode].filter(Boolean).length;
  });
  /** 'Creditnota', 'Factuur' or 'Offerte': the word the titles and buttons use. */
  readonly docWord = computed(() => (this.creditNote() ? 'Creditnota' : this.invoice() ? 'Factuur' : 'Offerte'));
  readonly sheetTitle = computed(() =>
    this.choice() === 'PACKING_SLIP'
      ? 'Pakbon instellen'
      : this.choice() === 'DOCUMENT'
        ? `${this.docWord()} instellen`
        : 'Document exporteren',
  );

  ngOnInit(): void {
    this.filename.set(`${this.orderNumber()} - ${this.customerName() || 'klant'}`.trim());
    this.documentOptions.set(normalizeSalesPdfOptions({ language: this.customerLanguage() }));
    this.packingOptions.update((current) => normalizePackingSlipPdfOptions({ ...current, language: this.customerLanguage() }));
    if (!this.dirty() && this.initialChoice()) this.choice.set(this.initialChoice());
    /* A credit note has no packing slip: skip straight to its settings. */
    if (this.creditNote() && this.choice() !== 'DOCUMENT') this.choice.set('DOCUMENT');
    if (this.choice() === 'PACKING_SLIP') this.askRecord();
  }

  /** The laadindeling, once, when the pakbon's settings open. */
  private askRecord(): void {
    const view = this.orderView();
    if (this.recordAsked || !view || !this.palletsShown()) return;
    this.recordAsked = true;
    this.sales.loadRecord(view.order.id).then((record) => this.record.set(record), () => {
      this.recordFailed.set(true);
      this.record.set(null);
    });
  }

  /** Kept from Aanduiden or 3D (or the newest after a conflict): the list follows. */
  recordChanged(record: LoadRecordView | null): void {
    this.record.set(record);
    this.recordFailed.set(false);
  }

  /** Laadindeling wissen, with an undo that puts the same units back. */
  async clearRecord(): Promise<void> {
    const view = this.orderView();
    const record = this.record();
    if (!view || !record || this.clearing()) return;
    this.clearing.set(true);
    try {
      await this.sales.clearLoadRecord(view.order.id);
      this.record.set(null);
      this.ui.toast('Laadindeling gewist', 'ok', { label: 'Ongedaan maken', run: () => void this.restore(view.order.id, record.units) });
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Wissen lukte niet.'), 'err');
    } finally {
      this.clearing.set(false);
    }
  }

  private async restore(orderId: number, units: LoadUnit[]): Promise<void> {
    try {
      this.record.set(await this.sales.saveLoadRecord(orderId, units, null));
      this.ui.toast('Laadindeling terug');
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Terugzetten lukte niet.'), 'err');
    }
  }

  patchDocument(patch: SalesPdfOptions): void {
    this.documentOptions.update((current) => normalizeSalesPdfOptions({ ...current, ...patch }));
    /* Ticked: the 3D part (three.js) loads now, so a page left over from an older build says so before the download. */
    if (patch.includeLoadPlan) void this.snapshotModule().catch(() => undefined);
  }

  /** The 3D drawing part, loaded once; a failed load is tried again next time (a stale build is marked). */
  private snapshotModule(): Promise<typeof import('./order-load-snapshot')> {
    if (!this.snapshotPart) {
      const part = import('./order-load-snapshot');
      this.snapshotPart = part;
      part.catch((failure: unknown) => {
        if (this.snapshotPart === part) this.snapshotPart = null;
        if (isStaleChunkError(failure)) this.staleBuild.set(true);
      });
    }
    return this.snapshotPart;
  }

  reloadPage(): void {
    window.location.reload();
  }

  patchPacking(patch: PackingSlipPdfOptions): void {
    this.packingOptions.update((current) =>
      normalizePackingSlipPdfOptions({ ...current, ...patch }),
    );
    if (patch.design) rememberPackingSlipDesign(patch.design);
    if (patch.layout) rememberPackingSlipLayout(patch.layout);
  }

  open(choice: SalesPdfChoice): void {
    if (this.dirty() || this.busy()) return;
    this.error.set(null);
    this.choice.set(choice);
    if (choice === 'PACKING_SLIP') this.askRecord();
  }

  back(): void {
    if (this.busy()) return;
    this.error.set(null);
    this.choice.set(null);
  }

  close(): void {
    if (!this.busy()) this.closed.emit();
  }

  /** Delen of the chosen PDF: one tap when it is made in time, else "Nu delen"; the sheet closes once shared. */
  readonly shareRun = new ShareRun((text) => this.ui.toast(text));
  /** The last tap was Delen (the busy label goes on that button). */
  readonly sharing = signal(false);
  /** Everything the chosen PDF depends on: a made file is reused only for the same. */
  readonly shareKey = computed(() => {
    const choice = this.choice();
    const options = choice === 'PACKING_SLIP' ? this.packingOptions() : this.documentOptions();
    return JSON.stringify([choice, this.orderId(), options, this.filename(), this.record()?.savedAt ?? null]);
  });

  shareSelected(): void {
    if (this.dirty()) return;
    if (this.shareRun.isReady(this.shareKey())) {
      void this.shareRun.now().then((outcome) => this.afterShare(outcome));
      return;
    }
    if (this.busy()) return;
    this.error.set(null);
    this.sharing.set(true);
    const packing = this.choice() === 'PACKING_SLIP';
    const flag = packing ? this.packingBusy : this.documentBusy;
    flag.set(true);
    this.shareRun
      .run(this.shareKey(), async () => [packing ? await this.packingFile() : (await this.documentFile()).file], this.shareTitle())
      .then((outcome) => this.afterShare(outcome))
      .catch((failure: unknown) => this.failed(failure, packing))
      .finally(() => flag.set(false));
  }

  private afterShare(outcome: string | null): void {
    if (outcome === 'shared' || outcome === 'saved') this.closed.emit();
  }

  private shareTitle(): string {
    return this.choice() === 'PACKING_SLIP' ? `Pakbon ${this.orderNumber()}` : `${this.docWord()} ${this.orderNumber()}`;
  }

  downloadSelected(): Promise<void> {
    return this.choice() === 'PACKING_SLIP' ? this.downloadPackingSlip() : this.downloadDocument();
  }

  /** The quote, invoice or credit note as a file, with the 3D pages drawn first when chosen. */
  private async documentFile(): Promise<{ file: File; without: boolean }> {
    const options = this.documentOptions();
    const view = this.orderView();
    let blob: Blob;
    let without = false;
    if (options.includeLoadPlan && view && this.palletsShown()) {
      /* The pallets as "Pallets in 3D bekijken" shows them: the kept laadindeling while it fits, else the order's. */
      this.drawing.set(true);
      let plan: unknown = null;
      try {
        const record = await this.recordForPlan(view);
        const { drawLoadPlan } = await this.snapshotModule();
        plan = await drawLoadPlan(view, this.products(), record, (url) => this.catalog.photoBlob(url));
      } catch (failure: unknown) {
        if (isStaleChunkError(failure)) {
          this.staleBuild.set(true);
          throw new Error('De ERP is intussen bijgewerkt: herlaad de pagina en download opnieuw.');
        }
        throw new Error(failure instanceof Error && failure.message ? `3D tekenen lukte niet: ${failure.message}` : '3D tekenen lukte niet.');
      } finally {
        this.drawing.set(false);
      }
      without = !plan;
      blob = plan ? await this.sales.quotePdfWithLoadPlan(this.orderId(), options, plan) : await this.sales.quotePdf(this.orderId(), options);
    } else {
      blob = await this.sales.quotePdf(this.orderId(), options);
    }
    this.lastWithout = without;
    return { file: asFile(blob, `${this.safeFilename(this.filename()) || this.orderNumber()}.pdf`, PDF_TYPE), without };
  }
  /** The last document was made without 3D pages (no pallets to draw): the download's toast says so. */
  private lastWithout = false;

  private async failed(failure: unknown, packing: boolean): Promise<void> {
    if (packing) {
      this.error.set(messageOf(failure, 'De pakbon kon niet worden gemaakt.'));
      this.ui.toast('Pakbon maken mislukt', 'err');
    } else {
      this.error.set(failure instanceof Error ? failure.message : await pdfFailure(failure, 'Controleer de order en probeer opnieuw.'));
      this.ui.toast('PDF maken mislukt', 'err');
    }
  }

  private async downloadDocument(): Promise<void> {
    if (this.dirty() || this.busy()) return;
    this.error.set(null);
    this.sharing.set(false);
    this.documentBusy.set(true);
    try {
      const [file] = await this.shareRun.files(this.shareKey(), async () => [(await this.documentFile()).file], this.shareTitle());
      saveBlob(file, file.name);
      this.ui.toast(this.lastWithout ? `${this.docWord()} gedownload · geen ${this.words().other} om in 3D te tonen` : `${this.docWord()} gedownload`);
      this.closed.emit();
    } catch (failure: unknown) {
      await this.failed(failure, false);
    } finally {
      this.documentBusy.set(false);
    }
  }

  /** The laadindeling for the 3D pages: the one the sheet has, else fetched now; none when it cannot be read (3D then shows the order's pallets). */
  private async recordForPlan(view: SalesOrderView): Promise<LoadRecordView | null> {
    const known = this.record();
    if (known !== undefined && !this.recordFailed()) return known;
    try {
      const record = await this.sales.loadRecord(view.order.id);
      this.record.set(record);
      this.recordFailed.set(false);
      return record;
    } catch {
      return null;
    }
  }

  /** The pakbon as a file. A page per pallet only where the sheet offers it: a document without pallets gets the
   *  usual slip (or the list on one page, when that is the form chosen last). */
  private async packingFile(): Promise<File> {
    const chosen = this.packingOptions();
    const options = this.palletsShown() || chosen.layout === 'plain' ? chosen : { ...chosen, layout: 'combined' as const };
    const blob = await this.sales.packingSlip(this.orderId(), options);
    return asFile(blob, `${this.safeFilename(this.orderNumber())}-pakbon.pdf`, PDF_TYPE);
  }

  private async downloadPackingSlip(): Promise<void> {
    if (this.dirty() || this.busy()) return;
    this.error.set(null);
    this.sharing.set(false);
    this.packingBusy.set(true);
    try {
      const [file] = await this.shareRun.files(this.shareKey(), async () => [await this.packingFile()], this.shareTitle());
      saveBlob(file, file.name);
      this.ui.toast('Pakbon gedownload · zonder prijzen');
      this.closed.emit();
    } catch (failure: unknown) {
      await this.failed(failure, true);
    } finally {
      this.packingBusy.set(false);
    }
  }

  private safeFilename(value: string): string {
    return value.trim().replace(/[\\/:*?"<>|]+/g, '-');
  }
}

/** The server's sentence from an error whose body came as a blob (the PDF routes answer blobs). */
async function pdfFailure(failure: unknown, fallback: string): Promise<string> {
  const body = (failure as { error?: unknown } | null)?.error;
  if (body instanceof Blob) {
    try {
      const parsed = JSON.parse(await body.text()) as { message?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
    } catch {
      /* not our JSON */
    }
  }
  return messageOf(failure, fallback);
}
