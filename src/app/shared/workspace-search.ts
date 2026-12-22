import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { ErpLists } from '../core/api/erp-lists';
import type { Customer, Product, PurchaseOrderView, SalesOrderView } from '../core/api/models';
import { navItemUrl, type NavItem } from '../core/platform/nav-items';
import { Workspace } from '../core/platform/workspace';
import { Theme } from '../core/platform/theme';
import { containerTab } from '../features/purchasing/container-name';
import { Icon } from './icon';
import { productTab } from './product-tab';
import { matchesWords } from './search-words';

interface Entry {
  label: string;
  hint: string;
  icon: string;
  url: string;
  terms?: string;
  pin?: string;
  /** What a tab of this record is called (Workspace.nameTab). */
  tab?: string;
}
const create: Entry[] = [
  { label: 'Nieuwe verkooporder', icon: 'sales', url: '/sales?nieuw=1', hint: 'Aanmaken', terms: 'offerte' },
  { label: 'Offerte uit tekst', icon: 'note', url: '/sales?nieuw=tekst', hint: 'Aanmaken' },
  { label: 'Nieuwe klant', icon: 'customers', url: '/customers?nieuw=1', hint: 'Aanmaken' },
  { label: 'Nieuw product', icon: 'products', url: '/products/new', hint: 'Aanmaken' },
  { label: 'Nieuwe inkoopcalculatie', icon: 'purchase', url: '/purchasing?nieuw=1', hint: 'Aanmaken' },
];
const itemEntry = (item: NavItem, hint: string): Entry => ({
  label: item.label, hint, icon: item.icon, url: navItemUrl(item), terms: item.hint, pin: item.id.startsWith('/') ? undefined : item.id,
});
const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('nl');

/** Created only while open. The record index stays in memory for the life of this dialog. */
@Component({
  selector: 'app-workspace-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  styleUrl: './workspace-search.scss',
  template: `
    <dialog #dialog data-kit-overlay aria-label="Zoek in de werkruimte" (close)="space.open.set(false)"
            (click)="dismissBackdrop($event)" (keydown)="onKey($event)">
      <div class="finder">
        <header>
          <app-icon name="search" [size]="22"/>
          <input #field autofocus type="search" placeholder="Zoek een klant, order, product of onderdeel…" aria-label="Zoek overal"
                 autocomplete="off" spellcheck="false" (input)="change(field.value)" role="combobox" aria-controls="matches"
                 aria-expanded="true" [attr.aria-activedescendant]="results().length ? 'match-' + index() : null"/>
          <button type="button" class="dismiss" (click)="dialog.close()" aria-label="Sluiten"><app-icon name="close" [size]="17"/></button>
        </header>
        <div class="scope" role="group" aria-label="Zoeken in">
          @for (tab of scopes; track tab) {
            <button type="button" [attr.aria-pressed]="scope() === tab" (click)="scope.set(tab); index.set(0); field.focus()">{{ tab }}</button>
          }
        </div>
        <div id="matches" role="listbox" aria-label="Resultaten">
          @for (entry of results(); track entry.url; let i = $index) {
            <div class="result" [class.chosen]="index() === i" (pointermove)="hover($event,i)">
              <button type="button" class="go" role="option" [id]="'match-' + i" [attr.aria-selected]="index() === i"
                      [attr.data-tab-url]="tabUrl(entry)" [attr.data-tab-name]="entry.tab" (click)="go(entry)">
                <span class="glyph"><app-icon [name]="entry.icon" [size]="18"/></span>
                <span class="copy"><strong>{{ entry.label }}</strong><small>{{ entry.hint }}</small></span>
                @if (index() === i) { <span class="return" aria-hidden="true">↵</span> }
              </button>
              @if (entry.pin; as id) {
                @let pinned = space.preferences().pins.includes(id);
                <button type="button" class="pin" [attr.aria-label]="entry.label + (pinned ? ' losmaken' : ' vastmaken')"
                        [attr.aria-pressed]="pinned" (click)="space.togglePin(id); field.focus()">
                  <app-icon [name]="pinned ? 'star-fill' : 'star'" [size]="16"/>
                </button>
              }
            </div>
          } @empty {
            @if (!busy()) { <p>{{ needsQuery() ? 'Typ minstens twee tekens om te zoeken.' : 'Geen resultaten gevonden.' }}</p> }
          }
        </div>
        @if (busy()) { <p role="status">Gegevens ophalen…</p> }
        @if (incomplete()) { <p role="status">Niet alle gegevens zijn beschikbaar. <button (click)="load()">Opnieuw</button></p> }
        <footer><span>↑ ↓ &nbsp; Kiezen &nbsp; · &nbsp; ↵ &nbsp; Openen &nbsp; · &nbsp; ⌘ ↵ &nbsp; In een tabblad</span><span>★ &nbsp; Vastmaken</span></footer>
      </div>
    </dialog>
  `,
})
export class WorkspaceSearch {
  readonly space = inject(Workspace);
  private readonly theme = inject(Theme);
  private readonly router = inject(Router);
  private readonly lists = inject(ErpLists);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly scopes = ['Alles', 'Onderdelen', 'Orders', 'Klanten', 'Producten'];
  readonly scope = signal('Alles');
  readonly query = signal('');
  readonly index = signal(0);
  readonly busy = signal(false);
  readonly incomplete = signal(false);
  readonly needsQuery = computed(() => this.scope() !== 'Alles' && this.scope() !== 'Onderdelen' && this.query().length < 2);
  private readonly records = signal<(Entry & { group: string })[]>([]);
  private started = false;

  readonly results = computed(() => {
    const q = this.query(), scope = this.scope();
    const matches = (e: Entry) => matchesWords(normalize([e.label, e.hint, e.terms].join(' ')), q);
    const modules = this.space.targets().map(t => itemEntry(t, 'Onderdeel'));
    const actions = [...create, { label: this.theme.dark() ? 'Lichte weergave' : 'Donkere weergave', hint: 'Weergave', icon: 'appearance', url: '#mode' }];
    if (scope === 'Onderdelen') return modules.filter(matches);
    const records = q.length < 2 ? [] : this.records().filter(e => (scope === 'Alles' || scope === e.group) && matches(e));
    if (scope !== 'Alles') return records.slice(0, 60);
    const recent = q ? [] : this.space.previous().map(t => itemEntry(t, 'Onlangs geopend'));
    const pins = q ? [] : this.space.pins().map(t => itemEntry(t, 'Vastgemaakt'));
    const seen = new Set<string>();
    return [...recent, ...pins, ...actions.filter(matches), ...modules.filter(matches), ...records].filter(e => {
      if (seen.has(e.url)) return false;
      seen.add(e.url);
      return true;
    }).slice(0, 70);
  });

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
    effect(cleanup => {
      if (this.query().length < 2 || this.scope() === 'Onderdelen' || this.started) return;
      const timer = setTimeout(() => void this.load(), 230);
      cleanup(() => clearTimeout(timer));
    });
  }

  async load(): Promise<void> {
    if (this.busy()) return;
    this.started = true;
    this.busy.set(true);
    this.incomplete.set(false);
    /* This session's copies find at once (erp-lists.ts); the server's answers replace them. */
    const customers = this.lists.read('customers'), products = this.lists.read('products');
    const sales = this.lists.read('salesOrders'), purchases = this.lists.read('purchaseOrders');
    if (customers.stale && products.stale && sales.stale && purchases.stale) {
      this.records.set(this.rowsOf(customers.stale, products.stale, sales.stale, purchases.stale));
    }
    const answers = await Promise.allSettled([customers.answer, products.answer, sales.answer, purchases.answer]);
    if (this.destroy.destroyed) return;
    this.incomplete.set(answers.some(r => r.status === 'rejected'));
    const [c, p, so, po] = answers;
    this.records.set(this.rowsOf(
      c.status === 'fulfilled' ? c.value.value : null, p.status === 'fulfilled' ? p.value.value : null,
      so.status === 'fulfilled' ? so.value.value : null, po.status === 'fulfilled' ? po.value.value : null));
    this.busy.set(false);
  }

  private rowsOf(customers: Customer[] | null, products: Product[] | null, sales: SalesOrderView[] | null,
    purchases: PurchaseOrderView[] | null): (Entry & { group: string })[] {
    const rows: (Entry & { group: string })[] = [];
    const names = new Map<number, string>();
    if (customers) for (const c of customers) {
      if (!c.id) continue;
      names.set(c.id, c.company);
      rows.push({ group: 'Klanten', label: c.company || c.contact, hint: ['Klant', c.city].filter(Boolean).join(' · '),
        terms: [c.email, c.contact, c.phone].join(' '), icon: 'customers', url: '/customers?klant=' + c.id });
    }
    if (sales) for (const { order: o } of sales) {
      if (o.id) rows.push({ group: 'Orders', label: o.number || 'Verkoop #' + o.id, hint: names.get(o.customerId ?? -1) || 'Verkoop',
        terms: 'verkoop ' + o.id, icon: 'sales', url: '/sales/' + o.id, tab: [names.get(o.customerId ?? -1), o.number].filter(Boolean).join('\n') });
    }
    if (purchases) for (const { order: o } of purchases) {
      if (o.id) rows.push({ group: 'Orders', label: o.number || 'Inkoop #' + o.id, hint: o.alias || 'Inkoop',
        terms: 'inkoop ' + o.id, icon: 'purchase', url: '/purchasing/' + o.id, tab: containerTab(o) });
    }
    if (products) for (const p of products) {
      if (p.id) rows.push({ group: 'Producten', label: p.name, hint: [p.sku, p.colour].filter(Boolean).join(' · ') || 'Product',
        terms: p.canonicalBarcode ?? '', icon: 'products', url: '/products/' + p.id, tab: productTab(p) });
    }
    return rows;
  }
  change(text: string): void {
    this.index.set(0);
    this.query.set(normalize(text.trim()));
    this.dialog().nativeElement.querySelector('#matches')?.scrollTo(0, 0);
  }
  hover(event: PointerEvent, i: number): void { if (event.pointerType === 'mouse') this.index.set(i); }
  dismissBackdrop(event: MouseEvent): void { if (event.target === this.dialog().nativeElement) this.dialog().nativeElement.close(); }
  onKey(event: KeyboardEvent): void {
    if (event.isComposing || !(event.target instanceof HTMLInputElement)) return;
    const items = this.results();
    if (!items.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const entry = items[this.index()] ?? items[0], url = this.tabUrl(entry);
      if (!((event.metaKey || event.ctrlKey) && url && this.space.openTab(url, entry.tab, event.shiftKey))) this.go(entry);
      else this.dialog().nativeElement.close();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    this.index.set((this.index() + step + items.length) % items.length);
    document.getElementById('match-' + this.index())?.scrollIntoView({ block: 'nearest' });
  }
  /** Something to look at can wait in a tab; 'Nieuwe …' and the light switch are done at once. */
  tabUrl(entry: Entry): string | null { return entry.url === '#mode' || entry.hint === 'Aanmaken' ? null : entry.url; }
  go(entry: Entry): void {
    this.dialog().nativeElement.close();
    if (entry.url === '#mode') this.theme.setAppearance(this.theme.dark() ? 'light' : 'dark');
    else void this.router.navigateByUrl(entry.url);
  }
}
