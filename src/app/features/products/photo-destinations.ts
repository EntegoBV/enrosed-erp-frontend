import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input,
  output, signal, untracked, viewChild,
} from '@angular/core';
import { CatalogApi } from '../../core/api/catalog-api';
import { AuthImage } from '../../core/api/auth-image';
import { messageOf } from '../../core/api/errors';
import type { PhotoPlace, ProductPhotoOverview, ProductPhotoOverviewPhoto, PhotoChoiceRole } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { canUseForRole, photoByKey, pickerTarget, uploadedImage } from './product-photos-state';
import { StudioPhotos, roles, type StudioPhoto, type StudioRole } from './studio-photos';

interface Source {
  key: string;
  title: string;
  smallUrl: string;
  mediumUrl: string;
  largeUrl: string;
  studio?: StudioRole;
  photo?: ProductPhotoOverviewPhoto;
}
interface Destination {
  title: string;
  role: PhotoChoiceRole;
  place: PhotoPlace;
  series: boolean;
  sharedAllowed: boolean;
}
type ChangeMap = Partial<Record<PhotoChoiceRole, string | null>>;

/** One draft can assign the same image to several places or a different image to each.
 * The product, family and stored choices are checked again by the server on save. */
@Component({
  selector: 'app-photo-destinations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage, Icon],
  templateUrl: './photo-destinations.html',
  styleUrl: './photo-destinations.scss',
})
export class PhotoDestinations {
  private readonly catalog = inject(CatalogApi);
  private readonly studio = inject(StudioPhotos);
  readonly productId = input.required<number>();
  readonly sku = input.required<string>();
  readonly name = input('');
  readonly preset = input<StudioRole | null>(null);
  readonly disabled = input(false);
  readonly saved = output<ProductPhotoOverview>();
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('chooser');
  readonly data = signal<ProductPhotoOverview | null>(null);
  readonly opened = signal(false);
  readonly pending = signal<ChangeMap>({});
  readonly selected = signal('');
  readonly saving = signal(false);
  readonly loading = signal(false);
  readonly zoom = signal(false);
  readonly feedback = signal('');
  readonly problem = signal('');
  readonly success = signal('');
  readonly group = signal<'studio' | 'erp'>('erp');
  readonly appLive = signal<boolean | null>(null);
  private revision = 0;
  readonly studioRow = computed(() => this.studio.forProduct({ id: this.productId(), sku: this.sku() }));
  readonly studioItems = computed<Source[]>(() => {
    const row = this.studioRow();
    if (!row) return [];
    return row.roles.flatMap(role => {
      const match = roles.find(option => option.key === role);
      if (!match) return [];
      return [{
        key: 'studio-' + role, studio: role, title: match.label, smallUrl: this.studio.url(row, role, 160),
        mediumUrl: this.studio.url(row, role, 560), largeUrl: this.studio.url(row, role, 1440),
      }];
    });
  });
  readonly erpItems = computed<Source[]>(() => (this.data()?.photos ?? [])
    .filter(photo => photo.scope !== 'OTHER_VARIANT')
    .map((photo, i) => ({
      key: photo.key, photo,
      title: (photo.scope === 'ALL_VARIANTS' ? 'Reeks ' : 'Foto ') + (i + 1),
      smallUrl: photo.smallUrl, mediumUrl: photo.mediumUrl || photo.largeUrl, largeUrl: photo.largeUrl,
    })));
  readonly sources = computed(() => [...this.studioItems(), ...this.erpItems()]);
  readonly selection = computed(() => this.sources().find(source => source.key === this.selected()));
  readonly destinations = computed<Destination[]>(() => {
    const p = this.data()?.places;
    if (!p?.orderApp) return [];
    const catalogue = pickerTarget(p, 'catalogue');
    return [
      { title: 'Website', role: 'MAIN', place: p.websiteColour, series: false, sharedAllowed: true },
      { title: 'Bestelapp', role: 'ORDER_APP', place: p.orderApp, series: false, sharedAllowed: true },
      { title: 'Catalogus', role: catalogue.role, place: { ...catalogue.place, chosenKey: catalogue.chosenKey, state: catalogue.chosen ? 'CHOSEN' : catalogue.place.state }, series: catalogue.role === 'CATALOGUE_DETAIL', sharedAllowed: catalogue.allowAllColours },
      { title: 'Offertes en facturen', role: 'DOCUMENTS', place: p.documents, series: false, sharedAllowed: true },
      { title: 'Bestelpagina', role: 'QUOTE', place: p.websiteQuote, series: true, sharedAllowed: true },
    ];
  });
  readonly edits = computed(() => this.destinations().filter(d => this.pending()[d.role] !== undefined));
  readonly current = computed(() => {
    const overview = this.data();
    return this.destinations().map(dest => {
      const previous = overview ? photoByKey(overview, dest.place.shownKey) : null;
      const next = this.pending()[dest.role];
      const nextSource = this.sources().find(item => item.key === next);
      const effective = next === undefined ? dest.place.chosenKey : next;
      const picked = !!effective && effective === this.selected() && (next !== undefined || dest.place.state === 'CHOSEN');
      const state = next === null ? 'Terug naar automatisch' : nextSource ? nextSource.title
        : dest.place.state === 'CHOSEN_NOT_SHOWN' ? 'Keuze niet zichtbaar'
        : dest.place.state === 'CHOSEN' ? 'Zelf gekozen'
        : dest.place.shownKey ? 'Automatisch' : 'Nog geen foto';
      return { dest, previous, next, nextSource, picked, state, reason: this.reason(dest, this.selection()) };
    });
  });
  readonly uploads = computed(() => this.studioItems().filter(item => this.edits().some(dest => this.pending()[dest.role] === item.key)));
  readonly affected = computed(() => this.edits().map(dest => dest.title).join(', '));
  readonly publishesLater = computed(() => this.appLive() === false && this.pending().ORDER_APP !== undefined);

  constructor() {
    effect(() => {
      this.productId();
      this.sku();
      untracked(() => {
        this.success.set('');
        if (this.opened()) this.close(true);
      });
    });
  }

  private reason(dest: Destination, source?: Source): string {
    if (!source) return 'Kies een foto';
    if (dest.place.reason === 'NO_SERIES' || dest.place.reason === 'COLOUR_NOT_ACTIVE') return 'Kleur niet actief';
    if (source.photo?.scope === 'ALL_VARIANTS' && !dest.sharedAllowed) return 'Kies een foto van deze kleur';
    if (source.photo && !canUseForRole(source.photo, dest.role)) {
      return dest.role === 'QUOTE' ? 'Kies een foto die op de website mag staan' : 'Deze foto kan hier niet staan';
    }
    return '';
  }

  switchGroup(group: 'erp' | 'studio'): void {
    if (this.group() === group || this.saving()) return;
    this.group.set(group);
    const list = group === 'studio' ? this.studioItems() : this.erpItems();
    const current = group === 'studio' ? list.find(item => item.studio === (this.preset() ?? 'webfoto'))
      : list.find(item => item.key === this.data()?.places?.websiteColour.shownKey);
    this.select((current ?? list[0])?.key ?? '');
  }

  select(key: string): void {
    this.selected.set(key);
    this.zoom.set(false);
    this.problem.set('');
  }

  choose(place: Destination, key: string | null): void {
    if (this.saving() || !this.opened()) return;
    if (key !== null) {
      const source = this.sources().find(item => item.key === key);
      if (this.reason(place, source)) return;
    }
    const next = { ...this.pending() };
    if (next[place.role] === key || (place.place.chosenKey === key && place.place.state !== 'CHOSEN_NOT_SHOWN')) {
      delete next[place.role];
    } else next[place.role] = key;
    this.pending.set(next);
    this.problem.set('');
  }

  undo(role: PhotoChoiceRole): void {
    const next = { ...this.pending() };
    delete next[role];
    this.pending.set(next);
  }

  async show(): Promise<void> {
    if (this.disabled() || this.saving()) return;
    this.opened.set(true);
    this.zoom.set(false);
    this.success.set('');
    this.dialog().nativeElement.showModal();
    await this.load();
  }

  async load(): Promise<void> {
    const id = this.productId();
    const rev = ++this.revision;
    this.data.set(null);
    this.appLive.set(null);
    this.loading.set(true);
    this.pending.set({});
    this.problem.set('');
    this.feedback.set('');
    try {
      const [overview, product] = await Promise.all([this.catalog.productPhotoOverview(id), this.catalog.product(id)]);
      if (this.revision !== rev || overview.productId !== id || this.productId() !== id) return;
      if (this.studioRow() && this.studio.forProduct(product)?.id !== id) {
        this.problem.set('De artikelcode is gewijzigd. Open Foto’s beheren bij het juiste artikel.');
        return;
      }
      if (!overview.familyId || product.familyId !== overview.familyId || overview.places?.orderApp?.role !== 'ORDER_APP') {
        this.problem.set('De snelle fotokeuze is nog niet beschikbaar voor dit artikel. Gebruik Foto’s beheren op de artikelpagina.');
        return;
      }
      this.data.set(overview);
      // Publication is set on the series. Choosing a lead never publishes that series.
      void this.catalog.productFamily(overview.familyId).then(family => {
        if (this.revision === rev && this.productId() === id) {
          this.appLive.set(family.active && family.orderAppStatus === 'PUBLISHED' && product.active && !product.demo);
        }
      }).catch(() => { /* Keep the selector usable when the status is unavailable. */ });
      const studio = this.studioItems().find(item => item.studio === (this.preset() ?? 'webfoto'));
      const shown = this.erpItems().find(item => item.key === overview.places?.websiteColour.shownKey);
      const first = studio ?? shown ?? this.erpItems()[0] ?? this.studioItems()[0];
      this.group.set(first?.studio ? 'studio' : 'erp');
      this.select(first?.key ?? '');
    } catch (error) {
      if (this.revision === rev) this.problem.set(messageOf(error, 'De foto’s konden niet worden geladen.'));
    } finally {
      if (this.revision === rev) this.loading.set(false);
    }
  }

  close(force = false): void {
    if (this.saving() && !force) return;
    this.revision++;
    this.opened.set(false);
    this.dialog().nativeElement.close();
    this.data.set(null);
    this.pending.set({});
  }
  cancel(event: Event): void {
    event.preventDefault();
    if (this.zoom()) this.zoom.set(false);
    else this.close();
  }

  private async importStudio(row: StudioPhoto, item: Source, productId: number, familyId: number): Promise<string> {
    const role = item.studio!;
    const media = await this.studio.master(row, role);
    const file = new File([media], this.studio.filename(row, role, 'webp'), { type: 'image/webp' });
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
      .map(value => value.toString(16).padStart(2, '0')).join('');
    const family = await this.catalog.uploadProductFamilyImage(familyId, file, productId);
    const image = uploadedImage(family.images, sha);
    if (!image || image.variantProductId !== productId) {
      throw new Error('De foto is niet eenduidig gekoppeld aan deze kleur. Controleer de reeks bij Foto’s beheren.');
    }
    return 'F' + image.id;
  }

  async save(): Promise<void> {
    const overview = this.data();
    const productId = this.productId();
    const familyId = overview?.familyId;
    const edits = this.edits();
    if (!familyId || overview.productId !== productId || !edits.length || this.saving() || this.disabled()) return;
    const revision = this.revision;
    const row = this.studioRow();
    const draft = this.pending();
    const imports = this.uploads();
    this.problem.set('');
    this.saving.set(true);
    let imported = false;
    try {
      const keys = new Map<string,string>();
      for (const item of imports) {
        if (revision !== this.revision || productId !== this.productId()) return;
        if (!row || row.id !== productId) throw new Error('Controleer eerst de artikelcode.');
        this.feedback.set(item.title + ' in 4K toevoegen…');
        keys.set(item.key, await this.importStudio(row, item, productId, familyId));
        imported = true;
      }
      if (revision !== this.revision || productId !== this.productId()) return;
      const choices = edits.map(dest => {
        const selected = draft[dest.role];
        const key = selected === null ? null : keys.get(selected!) ?? selected;
        if (key !== null && (!key || !/^[FP][1-9]\d*$/.test(key))) throw new Error('Kies de foto opnieuw.');
        return { role: dest.role, photoKey: key, automatic: key === null, expectedKey: dest.place.chosenKey };
      });
      this.feedback.set('Fotokeuzes opslaan…');
      const answer = await this.catalog.setPhotoChoices(productId, familyId, choices);
      if (revision !== this.revision || productId !== this.productId() || answer.productId !== productId) return;
      this.data.set(answer);
      this.pending.set({});
      const missing = this.destinations().filter(dest => {
        const saved = choices.find(change => change.role === dest.role);
        return saved && (dest.place.chosenKey !== saved.photoKey ||
          (saved.photoKey !== null && dest.place.shownKey !== saved.photoKey));
      });
      this.saved.emit(answer);
      if (missing.length) {
        this.problem.set('Bewaard. Controleer de zichtbaarheid voor ' + missing.map(p => p.title).join(', ') + '.');
        return;
      }
      this.success.set(choices.length === 1 ? 'Fotokeuze opgeslagen' : choices.length + ' fotokeuzes opgeslagen');
      this.close(true);
    } catch (error) {
      if (revision === this.revision) {
        const text = error instanceof Error && !('status' in error) ? error.message : messageOf(error, 'Opslaan mislukt. Probeer opnieuw.');
        this.problem.set(text + (imported ? ' De toegevoegde foto blijft bij het artikel.' : ''));
      }
    } finally {
      this.feedback.set('');
      this.saving.set(false);
    }
  }
}
