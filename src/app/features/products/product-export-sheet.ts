import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CatalogApi } from '../../core/api/catalog-api';
import { saveBlob } from '../../core/api/download';
import { PDF_TYPE, ShareRun, asFile } from '../../core/api/share';
import { ShareButtons } from '../../shared/share-buttons';
import { messageOf, readableFailure } from '../../core/api/errors';
import { Product, ProductFamily, StockLocation } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { Sheet, Ui } from '../../shared/ui';
import { ExportProductPicker } from './export-product-picker';
import { PhotoExportSheet } from './photo-export-sheet';

@Component({
  selector: 'app-product-export-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ExportProductPicker, FormsModule, Icon, PhotoExportSheet, RouterLink, Sheet, ShareButtons],
  template: `
    @if (step() === 'photos') {
      <app-photo-export-sheet [availableProducts]="availableProducts()" [availableFamilies]="availableFamilies()"
                             (closed)="closed.emit()" />
    } @else {
      <app-sheet variant="ios" [title]="step() === 'menu' ? 'Producten exporteren' : 'Productlijst per verkooppunt'" (closed)="closed.emit()">
        <div body>
          @if (step() === 'menu') {
            <div class="export-choices">
              <a class="export-choice" routerLink="/catalog-export" aria-label="Catalogus PDF">
                <app-icon name="pdf" [size]="22" /><span><b>Catalogus PDF</b><small>Stel je catalogus samen en download de PDF.</small></span><app-icon name="chevron-right" [size]="16" />
              </a>
              <button class="export-choice" type="button" aria-label="Productfoto’s" (click)="step.set('photos')">
                <app-icon name="media" [size]="22" /><span><b>Productfoto’s</b><small>Foto’s van de gekozen producten in een ZIP-bestand.</small></span><app-icon name="chevron-right" [size]="16" />
              </button>
              <button class="export-choice" type="button" aria-label="Productlijst per verkooppunt" (click)="chooseLocation()">
                <app-icon name="list" [size]="22" /><span><b>Productlijst per verkooppunt</b><small>PDF met productfoto’s en prijzen voor één verkooppunt.</small></span><app-icon name="chevron-right" [size]="16" />
              </button>
            </div>
          } @else if (loading()) {
            <p class="export-note" role="status">Verkooppunten laden…</p>
          } @else if (loadError(); as error) {
            <p class="export-error" role="alert">{{ error }}</p>
            <button type="button" class="btn btn--sm" (click)="chooseLocation()">Opnieuw proberen</button>
          } @else if (!locations().length) {
            <p class="export-note">Er zijn nog geen actieve verkooppunten.</p>
            <a routerLink="/stock-locations">Verkooppunten beheren ›</a>
          } @else {
            <label class="field"><span>Verkooppunt</span>
              <select class="select" [ngModel]="locationId() ?? ''" [disabled]="downloading()"
                      (ngModelChange)="selectLocation($event)">
                <option value="">Kies een verkooppunt</option>
                @for (location of locations(); track location.id) {
                  <option [value]="location.id">{{ location.name }} · {{ location.code || ('#' + location.id) }}</option>
                }
              </select>
            </label>
            <fieldset class="products-choice" [disabled]="downloading()">
              <legend>Producten opnemen</legend>
              <div class="chips" role="group" aria-label="Welke producten">
                <button class="chip" type="button" [class.active]="!custom()" [attr.aria-pressed]="!custom()" (click)="setCustom(false)">Producten op locatie</button>
                <button class="chip" type="button" [class.active]="custom()" [attr.aria-pressed]="custom()" (click)="setCustom(true)">Zelf kiezen</button>
              </div>
              @if (pickerOpened()) {
                <div [hidden]="!custom()">
                  <app-export-product-picker [availableProducts]="availableProducts()" [availableFamilies]="availableFamilies()"
                                             [selected]="productIds()" (selectedChange)="setProducts($event)" groupLabel="Producten voor de PDF" />
                </div>
              }
              @if (!custom()) { <p class="export-note">Producten die hier nu of vroeger op voorraad waren.</p> }
              @if (custom() && productIds().size > 1000) { <p class="export-error" role="alert">Kies maximaal 1000 producten per PDF.</p> }
            </fieldset>
            @if (downloadError(); as error) {
              <p class="export-error" role="alert">{{ error.message }}</p>
              @if (error.offerSelection) { <button class="linklike" type="button" (click)="setCustom(true)">Zelf producten kiezen</button> }
            }
          }
        </div>
        <div foot style="display:contents">
          @if (step() === 'menu') {
            <button class="btn" type="button" (click)="closed.emit()">Sluiten</button>
          } @else {
            <button class="btn" type="button" [disabled]="downloading()" (click)="step.set('menu')">Terug</button>
            @if (locations().length && !loadError()) {
              <app-share-buttons downloadLabel="PDF downloaden" busyText="PDF voorbereiden…"
                                 [sharing]="downloading() && sharing()" [downloading]="downloading() && !sharing()"
                                 [ready]="shareRun.isReady(shareKey())" [disabled]="!canDownload() && !shareRun.isReady(shareKey())"
                                 (share)="share()" (download)="download()" />
            }
          }
        </div>
      </app-sheet>
    }
  `,
  styles: `
    :host { display: contents; }
    .products-choice { min-width: 0; border: 0; padding: 0; margin: 14px 0 0; }
    .products-choice legend { margin-bottom: 5px; font-size: 13px; font-weight: 650; }
    .products-choice .chips { flex-wrap: wrap; overflow: visible; }
    .export-choices { overflow: hidden; border: 1px solid var(--line); border-radius: 12px; }
    .export-choice { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px; border: 0;
      background: var(--surface); color: var(--ink); font: inherit; text-decoration: none; text-align: left; cursor: pointer; }
    .export-choice + .export-choice { border-top: 1px solid var(--line); }
    .export-choice:focus-visible { outline: 2px solid var(--rose); outline-offset: -2px; }
    .export-choice:hover { background: var(--surface-2); }
    .export-choice app-icon { flex: none; color: var(--rose-dark); }
    .export-choice span { display: grid; flex: 1; min-width: 0; gap: 3px; }
    .export-choice b { font-size: 14px; }
    .export-choice small, .export-note { color: var(--muted); line-height: 1.45; }
    .export-choice small { font-size: 12px; }
    .export-note, .export-error { font-size: 14px; }
    .export-error { color: var(--danger); }
    .field .select { width: 100%; min-height: 44px; }
  `,
})
export class ProductExportSheet {
  private readonly catalog = inject(CatalogApi);
  private readonly destroy = inject(DestroyRef);
  private readonly ui = inject(Ui);
  readonly availableProducts = input<Product[] | null>(null);
  readonly availableFamilies = input<ProductFamily[] | null>(null);
  readonly closed = output<void>();
  readonly step = signal<'menu' | 'locations' | 'photos'>('menu');
  readonly locations = signal<StockLocation[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly locationId = signal<number | null>(null);
  readonly selected = computed(() => this.locations().find(point => point.id === this.locationId()));
  readonly downloading = signal(false);
  readonly custom = signal(false);
  readonly pickerOpened = signal(false);
  readonly productIds = signal<ReadonlySet<number>>(new Set());
  readonly canDownload = computed(() => !!this.selected() && !this.downloading() && !this.loading() &&
    (!this.custom() || (this.productIds().size > 0 && this.productIds().size <= 1000)));
  readonly downloadError = signal<{ message: string; offerSelection: boolean } | null>(null);

  async chooseLocation(): Promise<void> {
    this.step.set('locations');
    if (this.loading()) return;
    this.loadError.set(null);
    this.downloadError.set(null);
    this.loading.set(true);
    try {
      const points = (await this.catalog.stockLocations())
        .filter(point => point.active && point.kind === 'SALES_POINT' && point.id != null)
        .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'nl-BE'));
      if (this.destroy.destroyed) return;
      this.locations.set(points);
      if (!this.selected()) this.locationId.set(points.length === 1 ? points[0].id : null);
    } catch (failure) {
      if (!this.destroy.destroyed) this.loadError.set(messageOf(failure, 'Verkooppunten laden is mislukt.'));
    } finally { if (!this.destroy.destroyed) this.loading.set(false); }
  }

  selectLocation(value: string): void {
    this.locationId.set(value ? Number(value) : null);
    this.downloadError.set(null);
  }

  setCustom(value: boolean): void {
    this.custom.set(value);
    if (value) this.pickerOpened.set(true);
    this.downloadError.set(null);
  }

  setProducts(ids: ReadonlySet<number>): void {
    this.productIds.set(ids);
    this.downloadError.set(null);
  }

  /** Delen of the list: one tap when made in time, else "Nu delen"; the sheet closes once shared. */
  readonly shareRun = new ShareRun((text) => this.ui.toast(text));
  readonly sharing = signal(false);
  readonly shareKey = computed(() => JSON.stringify([this.locationId(), this.custom() ? [...this.productIds()].sort() : null]));

  private async listFile(point: StockLocation & { id: number }): Promise<File> {
    const pdf = await this.catalog.salesPointProductPdf(point.id, this.custom() ? [...this.productIds()] : undefined);
    const code = point.code?.replace(/[^A-Za-z0-9_-]+/g, '-') || String(point.id);
    return asFile(pdf, 'ENROSED-TICA-' + code + '-productlijst.pdf', PDF_TYPE);
  }

  share(): void {
    const key = this.shareKey();
    if (this.shareRun.isReady(key)) { void this.shareRun.now().then((outcome) => { if (outcome === 'shared' || outcome === 'saved') this.closed.emit(); }); return; }
    const point = this.selected();
    if (point?.id == null || !this.canDownload()) return;
    const located = point as StockLocation & { id: number };
    this.sharing.set(true);
    this.downloading.set(true);
    this.downloadError.set(null);
    this.shareRun.run(key, async () => [await this.listFile(located)], 'Productlijst ' + point.name)
      .then((outcome) => { if (!this.destroy.destroyed && (outcome === 'shared' || outcome === 'saved')) this.closed.emit(); })
      .catch((failure: unknown) => this.failed(failure))
      .finally(() => { if (!this.destroy.destroyed) this.downloading.set(false); });
  }

  private async failed(failure: unknown): Promise<void> {
    const response = await readableFailure(failure);
    if (this.destroy.destroyed) return;
    this.downloadError.set({
      message: messageOf(response, 'De productlijst kon niet worden gemaakt.'),
      offerSelection: !this.custom() && (response as { status?: number } | null)?.status === 422,
    });
  }

  async download(): Promise<void> {
    const point = this.selected();
    if (point?.id == null || !this.canDownload()) return;
    this.sharing.set(false);
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      const located = point as StockLocation & { id: number };
      const [file] = await this.shareRun.files(this.shareKey(), async () => [await this.listFile(located)]);
      if (this.destroy.destroyed) return;
      saveBlob(file, file.name);
      this.ui.toast('Download gestart · ' + point.name, 'ok');
      this.closed.emit();
    } catch (failure) {
      const response = await readableFailure(failure);
      if (this.destroy.destroyed) return;
      this.downloadError.set({
        message: messageOf(response, 'De productlijst kon niet worden gedownload.'),
        offerSelection: !this.custom() && (response as { status?: number } | null)?.status === 422,
      });
    } finally { if (!this.destroy.destroyed) this.downloading.set(false); }
  }
}
