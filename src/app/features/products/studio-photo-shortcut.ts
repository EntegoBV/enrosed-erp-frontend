import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Product, ProductPhotoOverview } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { StudioPhotos, studioEnabled } from './studio-photos';
import { PhotoDestinations } from './photo-destinations';

/** A separate shortcut: downloading a trial never changes the ERP's saved photo choices. */
@Component({
  selector: 'app-studio-photo-shortcut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, PhotoDestinations],
  template: `
    @if (canChoose && product().familyId && product().id) {
      <div class="shortcut">
        <app-photo-destinations [productId]="product().id!" [sku]="product().sku ?? ''" [name]="product().name"
          [disabled]="disabled()" (saved)="saved.emit($event)" />
        @if (row(); as item) {
        <a routerLink="/products/fotos-4k" [queryParams]="{ sku: item.sku, foto: 'transparant' }"
           [attr.aria-label]="'Alle 4K-foto’s van ' + item.sku">
          <img alt="" width="44" height="44" loading="lazy" [src]="studio.url(item, 'transparant', 160)" />
          <span><b>Transparant</b><small>4K-foto’s · TEST ›</small></span>
        </a>
        <button type="button" class="btn btn--sm" (click)="download()" [disabled]="saving()"
          [attr.aria-label]="'Transparante PNG downloaden van ' + item.sku">
          <app-icon name="download" [size]="15" />{{ saving() ? 'Bezig…' : 'PNG' }}
        </button>
        @if (failed()) {
        <small role="alert">PNG niet beschikbaar. <a [href]="studio.url(item, 'transparant', 4096)" target="_blank" rel="noopener">Open WebP</a></small>
        }
        }
      </div>
    } @else if (studio.error()) {
      <a class="retry" routerLink="/products/fotos-4k">4K-foto’s op TEST openen ›</a>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    :host:empty { display: none; }
    .shortcut { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; padding: 8px; margin-block: 9px;
      border: 1px solid var(--line); background: var(--surface); border-radius: 13px; }
    a { color: var(--rose-dark); }
    .shortcut a { flex: 1 1 140px; min-width: 0; display: flex; align-items: center; gap: 10px; text-decoration: none; }
    img { flex: none; border-radius: 7px; background: repeating-conic-gradient(#fff 0 25%, #eae8e6 0 50%) 0 0/10px 10px; }
    .shortcut span { display: grid; gap: 2px; min-width: 0; }
    .shortcut b { color: var(--ink); font-size: 13px; }
    .shortcut small,.retry { color: var(--rose-dark); font-size: 12px; }
    button { min-height: 38px; flex: none; }
  `,
})
export class StudioPhotoShortcut {
  readonly studio = inject(StudioPhotos);
  readonly product = input.required<Product>();
  readonly canChoose = studioEnabled;
  readonly disabled = input(false);
  readonly saved = output<ProductPhotoOverview>();
  readonly row = computed(() => this.studio.forProduct(this.product()));
  readonly saving = signal(false);
  readonly failedSku = signal('');
  readonly failed = computed(() => !!this.failedSku() && this.row()?.sku === this.failedSku());

  async download(): Promise<void> {
    const row = this.row();
    if (!row || this.saving()) return;
    this.saving.set(true);
    this.failedSku.set('');
    try { await this.studio.save(row, 'transparant'); }
    catch { this.failedSku.set(row.sku); }
    finally { this.saving.set(false); }
  }
}
