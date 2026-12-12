import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { CatalogApi } from '../../core/api/catalog-api';
import { SalesApi } from '../../core/api/sales-api';
import { SourcingApi } from '../../core/api/sourcing-api';
import { navItemUrl } from '../../core/platform/nav-items';
import { Workspace } from '../../core/platform/workspace';
import { matchesWords } from '../../shared/search-words';

interface SearchResult {
  label: string;
  hint: string;
  icon: string;
  url: string;
  terms?: string;
}

const normalize = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('nl').trim();

@Injectable()
export class MoreSearch {
  private readonly space = inject(Workspace);
  private readonly catalog = inject(CatalogApi);
  private readonly sales = inject(SalesApi);
  private readonly sourcing = inject(SourcingApi);
  private readonly destroy = inject(DestroyRef);
  private readonly records = signal<SearchResult[]>([]);
  private loaded = false;

  readonly query = signal('');
  readonly busy = signal(false);
  readonly incomplete = signal(false);
  private readonly limit = signal(60);
  readonly results = computed(() => this.matches().slice(0, this.limit()));
  readonly hasMore = computed(() => this.matches().length > this.limit());
  resetLimit(): void { this.limit.set(60); }
  showMore(): void { this.limit.update(n => n + 60); }

  private readonly matches = computed(() => {
    const query = normalize(this.query());
    if (!query) return [];
    const sections = this.space.targets().map((item): SearchResult => ({
      label: item.meerLabel ?? item.label, hint: item.hint ?? 'Onderdeel', icon: item.icon, url: navItemUrl(item),
      terms: [item.label, item.short].join(' '),
    }));
    const seen = new Set<string>();
    return [...sections, ...(query.length >= 2 ? this.records() : [])].filter((item) => {
      if (seen.has(item.url) || !matchesWords(normalize([item.label, item.hint, item.terms].join(' ')), query)) return false;
      seen.add(item.url);
      return true;
    });
  });

  async load(retry = false): Promise<void> {
    if (this.busy() || (this.loaded && !retry) || normalize(this.query()).length < 2) return;
    this.busy.set(true);
    this.incomplete.set(false);
    const [customers, products, sales, purchases] = await Promise.allSettled([
      this.sales.customers(), this.catalog.products(), this.sales.orders(), this.sourcing.purchaseOrders(),
    ]);
    if (this.destroy.destroyed) return;
    this.loaded = true;
    const records: SearchResult[] = [];
    const names = new Map<number, string>();
    if (customers.status === 'fulfilled') for (const customer of customers.value) {
      if (!customer.id) continue;
      names.set(customer.id, customer.company);
      records.push({ label: customer.company || customer.contact, hint: ['Klant', customer.city].filter(Boolean).join(' · '),
        icon: 'customers', url: '/customers?klant=' + customer.id, terms: [customer.email, customer.contact, customer.phone].join(' ') });
    }
    if (products.status === 'fulfilled') for (const product of products.value) {
      if (!product.id) continue;
      records.push({ label: product.name, hint: ['Product', product.sku].filter(Boolean).join(' · '), icon: 'products', url: '/products/' + product.id,
        terms: [product.colour, product.variantSize, product.canonicalBarcode].join(' ') });
    }
    if (sales.status === 'fulfilled') for (const { order } of sales.value) {
      if (!order.id) continue;
      records.push({ label: order.number || 'Verkoop #' + order.id, hint: names.get(order.customerId ?? -1) || 'Verkooporder',
        icon: 'sales', url: '/sales/' + order.id, terms: 'verkoop ' + order.id });
    }
    if (purchases.status === 'fulfilled') for (const { order } of purchases.value) {
      if (!order.id) continue;
      records.push({ label: order.number || 'Inkoop #' + order.id, hint: order.alias || 'Inkooporder',
        icon: 'purchase', url: '/purchasing/' + order.id, terms: 'inkoop ' + order.id });
    }
    this.records.set(records);
    this.incomplete.set([customers, products, sales, purchases].some((result) => result.status === 'rejected'));
    this.busy.set(false);
  }
}
