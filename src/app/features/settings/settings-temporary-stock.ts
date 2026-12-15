import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogApi } from '../../core/api/catalog-api';
import { messageOf } from '../../core/api/errors';
import type { Category, Product, ProductFamily } from '../../core/api/models';
import { salesStockGuide } from '../../core/api/sales-stock-guide';
import { Icon } from '../../shared/icon';
import { Ui } from '../../shared/ui';
import { SalesStockSheet } from '../products/sales-stock-sheet';

/**
 * Instellingen › Tijdelijke voorraad (2026-12-15): the one place that turns it on or off, for every colleague at once and
 * saved by the press itself. Off, the stock page says nothing about it; the list is kept and can still be filled here.
 */
@Component({
  selector: 'app-settings-temporary-stock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink, SalesStockSheet],
  template: `
    <section class="tv" aria-label="Tijdelijke voorraad">
      <div class="tv-card">
        <label class="tv-row">
          <span><b>Gebruiken bij verkoop</b><small>Aparte aantallen bij offertes en facturen, voor alle medewerkers. Afboekingen en klantdocumenten volgen de gewone voorraad.</small></span>
          <input class="ios-switch" type="checkbox" role="switch" [checked]="on()" [disabled]="busy() || !guide.snapshot()" (click)="$event.preventDefault(); toggle()" />
        </label>
        <button class="tv-row" type="button" [disabled]="!guide.snapshot() || opening()" (click)="openList()">
          <span><b>Aantallen</b></span><em>{{ opening() ? 'Laden…' : !guide.snapshot() ? '' : count() ? count() + ' ingevuld' : 'Invullen' }}</em><app-icon name="chevron-right" [size]="16" />
        </button>
        @if (on()) {
          <a class="tv-row" routerLink="/stock" [queryParams]="{ soort: 'tijdelijk' }"><span><b>Overzicht bij Voorraad</b></span><app-icon name="chevron-right" [size]="16" /></a>
        }
      </div>
      @if (guide.failed()) { <p class="tv-error" role="alert">Niet geladen. <button class="btn btn--sm" type="button" (click)="guide.refresh()">Opnieuw</button></p> }
    </section>
    <app-sales-stock-sheet [guide]="guide" [products]="products()" [families]="families()" [categories]="categories()" />
  `,
  styles: `
    :host { display:block; }
    .tv { max-width:640px; }
    .tv-card { overflow:hidden; border:1px solid var(--line); border-radius:16px; background:var(--surface); }
    .tv-row { display:flex; align-items:center; gap:14px; width:100%; min-height:52px; padding:12px 16px; border:0; border-top:1px solid var(--line); background:none; color:var(--ink); font:inherit; font-size:14px; text-align:left; text-decoration:none; cursor:pointer; }
    .tv-row:first-child { border-top:0; } .tv-row > span { flex:1; min-width:0; } .tv-row:disabled { cursor:default; }
    .tv-row b { font-weight:600; } .tv-row small { display:block; margin-top:3px; color:var(--muted); font-size:12.5px; line-height:1.45; }
    .tv-row em { color:var(--muted); font-style:normal; } .tv-row app-icon { color:var(--muted-2); } .tv-row input { flex:none; }
    .tv-error { display:flex; align-items:center; gap:10px; margin:12px 2px; color:var(--danger); font-size:13px; }
    @media (max-width:679.98px), (hover:none) and (max-width:1023.98px) { .tv { max-width:none; margin-bottom:16px; } }
  `,
})
export class SettingsTemporaryStock {
  private readonly catalog = inject(CatalogApi);
  private readonly ui = inject(Ui);
  readonly guide = salesStockGuide();
  readonly on = computed(() => this.guide.snapshot()?.enabled === true);
  readonly count = computed(() => Object.keys(this.guide.snapshot()?.quantities ?? {}).length);
  readonly busy = signal(false);
  readonly opening = signal(false);
  readonly products = signal<Product[]>([]);
  readonly families = signal<ProductFamily[]>([]);
  readonly categories = signal<Category[]>([]);
  private readonly sheet = viewChild.required(SalesStockSheet);

  async toggle(): Promise<void> {
    const current = this.guide.snapshot();
    if (!current || this.busy()) return;
    this.busy.set(true);
    try {
      await this.guide.save({ ...current, enabled: !current.enabled });
      this.ui.toast(current.enabled ? 'Tijdelijke voorraad staat uit' : 'Tijdelijke voorraad staat aan');
    } catch (failure: unknown) {
      /* Changed by a colleague in the meantime: show what stands now, so the next press is about that. */
      await this.guide.refresh();
      this.ui.toast(messageOf(failure, 'Niet opgeslagen. Probeer opnieuw.'), 'err');
    } finally { this.busy.set(false); }
  }

  /** The catalogue only loads when the list is asked for. */
  async openList(): Promise<void> {
    if (this.opening()) return;
    this.opening.set(true);
    try {
      if (!this.products().length) {
        const [products, categories, families] = await Promise.all([this.catalog.products(),
          this.catalog.categories().catch(() => [] as Category[]), this.catalog.productFamilies({ maxAgeMs: 20_000 }).catch(() => [] as ProductFamily[])]);
        this.categories.set(categories); this.families.set(families); this.products.set(products);
      }
      await this.sheet().open();
    } catch (failure: unknown) {
      this.ui.toast(messageOf(failure, 'Producten niet geladen. Probeer opnieuw.'), 'err');
    } finally { this.opening.set(false); }
  }
}
