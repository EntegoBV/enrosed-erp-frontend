import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';
import { matchesWords } from '../../shared/search-words';
import { roles, StudioPhotos, type StudioPhoto, type StudioRole } from './studio-photos';
import { PhotoDestinations } from './photo-destinations';

const words = (value: string): string => value.normalize('NFD').toLowerCase()
  .replace(/[\u0300-\u036f]/gu, '').replace(/[^a-z0-9]+/gu, ' ').trim();

@Component({
  selector: 'app-studio-photo-library',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, PageHeader, RouterLink, PhotoDestinations],
  template: `
    <app-page-header title="4K-foto’s" [parent]="{ label: 'Producten', url: '/products' }" [showBell]="false">
      <a class="btn btn--sm" [href]="studio.review" target="_blank" rel="noopener">
        <app-icon name="external" [size]="14" /> Vergelijk
      </a>
    </app-page-header>
    <div class="content library">
      <header class="studio-head">
        <div>
          <b>TEST · 4096 × 4096 px</b>
          <p>Kies een foto voor de website, bestelapp of catalogus. De ruitjes tonen transparantie en staan buiten het bestand.</p>
        </div>
        @if (batch(); as job) {
          <button type="button" class="btn btn--sm" (click)="cancelZip()">Stoppen · {{ job.done }}/{{ job.total }}</button>
        } @else if (archive(); as file) {
          <a class="btn btn--sm btn--primary" [href]="file.url" [attr.download]="file.name">
            <app-icon name="download" [size]="16" />Download ZIP · {{ file.count }} WebP
          </a>
        } @else {
          <button type="button" class="btn btn--sm btn--primary" [disabled]="!filtered().length || !!saving()" (click)="prepareZip()">
            <app-icon name="download" [size]="16" />ZIP maken · {{ filtered().length }} WebP
          </button>
        }
      </header>
      @if (studio.loading()) {
        <p role="status">4K-foto’s ophalen…</p>
      } @else if (studio.error()) {
        <div class="alert alert--danger" role="alert">{{ studio.error() }}
          <button class="btn btn--sm" type="button" (click)="studio.load()">Opnieuw proberen</button>
        </div>
      } @else {
        <div class="controls">
          <label class="find">
            <app-icon name="search" [size]="17" />
            <input type="search" aria-label="Zoek 4K-foto’s" placeholder="Zoek op naam, SKU of kleur" [value]="query()"
              (input)="resetDownload(); query.set($any($event.target).value)" />
          </label>
          <select class="select" aria-label="Categorie" [value]="category()" (change)="resetDownload(); category.set($any($event.target).value)">
            <option value="">Alle categorieën</option>
            @for (name of categories(); track name) { <option [value]="name">{{ name }}</option> }
          </select>
          @if (query() || category()) {
            <button type="button" class="reset" (click)="clear()">Wis filters</button>
          }
        </div>
        <div class="roles" role="group" aria-label="Soort foto">
          @for (kind of kinds(); track kind.key) {
            <button type="button" [attr.aria-pressed]="role() === kind.key" (click)="chooseRole(kind.key)">
              {{ kind.label }} <span>{{ kind.count }}</span>
            </button>
          }
        </div>
        <p class="feedback" aria-live="polite">{{ feedback() }}</p>
        @if (error()) { <p class="failure" role="alert">{{ error() }}</p> }
        @if (filtered().length) {
          <div class="studio-grid">
            @for (row of filtered(); track row.sku; let i = $index) {
              <article>
                <button class="photo" type="button" [class.check]="role() === 'transparant'" (click)="open(row)"
                  [attr.aria-label]="label() + ' vergroten · ' + row.sku" aria-haspopup="dialog">
                  <img [src]="studio.url(row, role(), 560)" width="560" height="560" [alt]="row.name + ' · ' + row.color"
                    [loading]="i < 6 ? 'eager' : 'lazy'" decoding="async" />
                  <span><app-icon name="expand" [size]="15" /></span>
                </button>
                @if (role() === 'webfoto' && row.roles.includes('oude-webfoto')) {
                  <button type="button" class="old-web" aria-haspopup="dialog" (click)="open(row, true)"
                    [attr.aria-label]="'Oude en nieuwe webfoto vergelijken van ' + row.sku">
                    <img width="42" height="42" [src]="studio.url(row, 'oude-webfoto', 160)" alt="" loading="lazy" />
                    <span>Oude webfoto <b>Vergelijk ›</b></span>
                  </button>
                }
                <div class="details">
                  <div class="identity">
                    <span class="code">{{ row.sku }}</span>
                    @if (row.testSku && row.testSku !== row.sku) { <small>TEST · {{ row.testSku }}</small> }
                  </div>
                  <h2>{{ row.name }}</h2>
                  <p class="color">{{ row.color }}@if (!row.testSku && role() === 'oude-webfoto') { · gedeelde reeksfoto }</p>
                  <div class="downloads">
                    <button class="btn btn--sm" type="button" [disabled]="!!saving() || !!batch()" (click)="download(row, role())"
                      [attr.aria-label]="'Download ' + label() + ' van ' + row.sku + (role() === 'transparant' ? ' als PNG' : ' als WebP')">
                      <app-icon name="download" [size]="15" />{{ saving() === row.sku ? 'Bezig…' : role() === 'transparant' ? 'PNG' : 'WebP' }}
                    </button>
                    @if (row.testSku) {
                      <a [routerLink]="['/products', row.id]">Artikel ›</a>
                    } @else { <small>Fotovoorbeeld</small> }
                  </div>
                  @if (row.testSku) {
                    <app-photo-destinations [productId]="row.id" [sku]="row.sku" [name]="row.name" [preset]="role()"
                      [disabled]="!!saving() || !!batch()" />
                  }
                </div>
              </article>
            }
          </div>
        } @else {
          <div class="nothing">Geen foto’s in deze selectie.
            <button type="button" class="btn btn--sm" (click)="role.set('transparant'); clear()">Alle transparante foto’s</button>
          </div>
        }
      }
    </div>

    <dialog #viewer [class.comparing]="comparing()" aria-label="4K-foto bekijken" (close)="active.set(null)" (click)="backdrop($event)">
      @if (active(); as row) {
        <div class="modal">
          <div class="caption">
            <strong>{{ row.name }} · {{ row.color }}</strong>
            <button type="button" class="btn btn--sm" aria-label="Sluiten" (click)="viewer.close()"><app-icon name="close" [size]="17" /></button>
          </div>
          <div class="roles" role="group" aria-label="Foto van deze kleur">
            @for (kind of choices(row); track kind.key) {
              <button type="button" [attr.aria-pressed]="!comparing() && viewRole() === kind.key" (click)="showPhoto(kind.key)">{{ kind.label }}</button>
            }
            @if (row.roles.includes('oude-webfoto')) {
              <button type="button" [attr.aria-pressed]="comparing()" (click)="compare()">Oud en nieuw</button>
            }
          </div>
          @if (comparing()) {
            <div class="pair">
              @for (kind of pair; track kind.key) {
                <figure>
                  <figcaption>{{ kind.label }}@if (!row.testSku && kind.key === 'oude-webfoto') { · gedeelde reeksfoto }</figcaption>
                  <a class="focus-image" [href]="studio.url(row, kind.key, 4096)" target="_blank" rel="noopener" [attr.aria-label]="kind.label + ' openen op 4K'">
                    <img [src]="studio.url(row, kind.key, 1440)" [alt]="row.name + ' · ' + kind.label" width="1440" height="1440" />
                  </a>
                </figure>
              }
            </div>
          } @else {
            <a class="focus-image" [class.check]="viewRole() === 'transparant'" [href]="studio.url(row, viewRole(), 4096)"
              target="_blank" rel="noopener" aria-label="Open op volledige grootte">
              <img [src]="studio.url(row, viewRole(), 1440)" [alt]="row.name + ' · ' + row.color" width="1440" height="1440" />
            </a>
            @if (!row.testSku && viewRole() === 'oude-webfoto') { <p class="feedback">De oude website toont voor deze kleur de gedeelde foto van de reeks.</p> }
          }
          <div class="modal-actions">
            <a [href]="studio.webLink(row, viewRole())" target="_blank" rel="noopener">Op TEST ↗</a>
            @if (viewRole() === 'transparant') {
              <button class="btn btn--sm" type="button" [disabled]="!!saving() || !!batch()" (click)="download(row, viewRole(), false)">
                <app-icon name="download" [size]="15" />WebP
              </button>
            }
            <button class="btn btn--primary btn--sm" type="button" [disabled]="!!saving() || !!batch()" (click)="download(row, viewRole())">
              <app-icon name="download" [size]="15" />{{ saving() ? 'Bezig…' : comparing() ? 'Nieuwe webfoto 4K' : viewRole() === 'transparant' ? 'PNG 4K' : 'WebP 4K' }}
            </button>
          </div>
          @if (error()) { <p class="failure" role="alert">{{ error() }}</p> }
        </div>
      }
    </dialog>
  `,
  styleUrl: './studio-photo-library.scss',
})
export class StudioPhotoLibrary {
  readonly studio = inject(StudioPhotos);
  readonly role = signal<StudioRole>('transparant');
  readonly label = computed(() => roles.find(r => r.key === this.role())!.label);
  readonly query = signal('');
  readonly category = signal('');
  readonly categories = computed(() => [...new Set(this.studio.photos().map(row => row.category))]);
  readonly matching = computed(() => {
    const query = words(this.query());
    const all = this.studio.photos();
    const exact = query && all.find(row => words(row.sku) === query || (row.testSku && words(row.testSku) === query));
    if (exact) return !this.category() || exact.category === this.category() ? [exact] : [];
    return all.filter(row => (!this.category() || row.category === this.category())
      && matchesWords(words([row.sku, row.testSku, row.name, row.category, row.color].join(' ')), query));
  });
  readonly kinds = computed(() => roles.filter(kind => this.studio.photos().some(row => row.roles.includes(kind.key)))
    .map(kind => ({ ...kind, count: this.matching().filter(row => row.roles.includes(kind.key)).length })));
  readonly filtered = computed(() => this.matching().filter(row => row.roles.includes(this.role())));
  readonly active = signal<StudioPhoto | null>(null);
  readonly comparing = signal(false);
  readonly pair = [{ key: 'oude-webfoto', label: 'Oude webfoto' }, { key: 'webfoto', label: 'Nieuwe webfoto' }] as const;
  readonly viewRole = signal<StudioRole>('transparant');
  readonly viewer = viewChild.required<ElementRef<HTMLDialogElement>>('viewer');
  readonly batch = signal<{ done: number; total: number } | null>(null);
  readonly saving = signal('');
  readonly error = signal('');
  readonly feedback = signal('');
  readonly archive = signal<{ url: string; name: string; count: number } | null>(null);
  private cancel: AbortController | null = null;

  constructor() {
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      this.resetDownload();
      this.query.set(params.get('sku')?.slice(0, 100) ?? '');
      this.role.set(roles.find(kind => kind.key === params.get('foto'))?.key ?? 'transparant');
      this.category.set('');
    });
    inject(DestroyRef).onDestroy(() => this.resetDownload());
  }

  choices(row: StudioPhoto) {
    return row.roles.map(key => roles.find(kind => kind.key === key)!);
  }

  chooseRole(role: StudioRole): void {
    if (role === this.role()) return;
    this.resetDownload();
    this.role.set(role);
  }

  resetDownload(): void {
    this.cancelZip();
    const file = this.archive();
    if (file) URL.revokeObjectURL(file.url);
    this.archive.set(null);
    this.feedback.set('');
    this.error.set('');
  }

  clear(): void {
    this.resetDownload();
    this.query.set('');
    this.category.set('');
  }

  showPhoto(key: StudioRole): void {
    this.comparing.set(false);
    this.viewRole.set(key);
  }

  compare(): void {
    this.comparing.set(true);
    this.viewRole.set('webfoto');
  }

  open(row: StudioPhoto, compare = false): void {
    this.error.set('');
    if (compare) this.compare();
    else this.showPhoto(this.role());
    this.active.set(row);
    this.viewer().nativeElement.showModal();
  }

  backdrop(event: MouseEvent): void {
    if (event.target === this.viewer().nativeElement) this.viewer().nativeElement.close();
  }

  async download(row: StudioPhoto, role: StudioRole, png = role === 'transparant'): Promise<void> {
    if (this.saving() || this.batch()) return;
    this.saving.set(row.sku);
    this.error.set('');
    this.feedback.set('');
    try {
      await this.studio.save(row, role, png);
      this.feedback.set('Download gestart · ' + row.sku + ' · ' + (png ? 'PNG' : 'WebP') + ' 4K');
    } catch { this.error.set('Download mislukt. Open de foto en probeer de WebP-versie.'); }
    finally { this.saving.set(''); }
  }

  cancelZip(): void { this.cancel?.abort(); }

  async prepareZip(): Promise<void> {
    const items = this.filtered();
    if (!items.length || this.batch() || this.saving()) return;
    const controller = new AbortController();
    const label = this.label();
    const role = this.role();
    this.cancel = controller;
    this.error.set('');
    this.feedback.set(label + ' · ZIP samenstellen…');
    this.batch.set({ done: 0, total: items.length });
    try {
      const blob = await this.studio.zip(items, role, controller.signal, done => this.batch.set({ done, total: items.length }));
      controller.signal.throwIfAborted();
      // A large archive may take longer than the browser's user-activation window.
      // Let the user follow a real download link when the whole selection is ready.
      this.archive.set({ url: URL.createObjectURL(blob), name: 'ENROSED-' + role + '-4K-' + items.length + '.zip', count: items.length });
      this.feedback.set(label + ' · ZIP klaar. Kies ‘Download ZIP’ om het bestand op te slaan.');
    } catch {
      this.feedback.set(controller.signal.aborted ? 'Download gestopt.' : '');
      if (!controller.signal.aborted) this.error.set('ZIP niet voltooid. Probeer het opnieuw of kies minder foto’s.');
    } finally { controller.abort(); this.cancel = null; this.batch.set(null); }
  }
}
