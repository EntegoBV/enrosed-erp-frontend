import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CatalogApi } from '../../core/api/catalog-api';
import { AuthImage } from '../../core/api/auth-image';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import type { ProductFamily, ProductFamilyImage } from '../../core/api/models';
import { PageHeader } from '../../shared/page-header';
import { photoSha256 } from './catalogue-photo-import-validation';
import { Candidate, Cutout, findExisting, inspectZip, photos, toPNG, unchanged } from './transparent-photo-files';

@Component({
  selector:'app-transparent-photos',
  standalone:true, imports:[AuthImage, RouterLink, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl:'./transparent-photos.html', styleUrl:'./transparent-photos.css',
})
export class TransparentPhotos {
  private readonly catalog = inject(CatalogApi);
  private readonly destroy = inject(DestroyRef);
  private readonly product = inject(ActivatedRoute).snapshot.queryParamMap.get('artikel');
  private families: ProductFamily[] = [];
  private stopped = false;
  readonly query = signal('');
  readonly files = signal<Cutout[]>([]);
  readonly batch = signal<Candidate[]>([]);
  readonly report = signal<{sku:string; productId:number; familyId:number; imageId:number; result:string; sha256:string; channels:string[]}[]>([]);
  readonly busy = signal(false);
  readonly status = signal('');
  readonly error = signal('');
  readonly processing = signal(false);
  readonly remaining = computed(() => this.batch().filter(item => !item.image && !this.report().some(row=>row.sku===item.sku)).length);
  readonly filtered = computed(() => {
    const tokens = this.query().toLocaleLowerCase().trim().split(/\s+/);
    return this.files().filter(item => tokens.every(t => [item.sku,item.name,item.colour].join(' ').toLocaleLowerCase().includes(t)));
  });

  constructor() {
    this.destroy.onDestroy(() => { this.stopped = true; });
    void this.run(async () => {
      await this.refresh();
      if (this.product) this.query.set(photos(this.families).find(item => String(item.productId) === this.product)?.sku ?? '');
    });
  }

  private async refresh() {
    this.families = await this.catalog.productFamilies();
    this.files.set(photos(this.families).filter(item => item.image));
  }

  private async run(task:()=>Promise<void>) {
    if (this.busy()) return;
    this.error.set('');
    this.status.set('');
    this.busy.set(true);
    this.stopped = false;
    try { await task(); }
    catch (error) {
      this.error.set(error instanceof Error && error.name === 'Error' ? error.message
        : messageOf(error,'De foto kon niet worden verwerkt. Probeer opnieuw.'));
    }
    finally { this.busy.set(false); this.processing.set(false); }
  }

  reload() { void this.run(() => this.refresh()); }

  prepare(input:HTMLInputElement) {
    const source = input.files?.[0];
    input.value = '';
    if (!source) return;
    void this.run(async () => {
      this.batch.set([]);
      this.report.set([]);
      this.status.set('Artikelen ophalen…');
      await this.refresh();
      const plan = await inspectZip(source, this.families, line => this.status.set(line));
      this.batch.set(plan);
      this.status.set('Gecontroleerd · '+plan.length+' foto’s, waarvan '+this.remaining()+' nieuw.');
    });
  }

  private async original(image:ProductFamilyImage) {
    const data = await this.catalog.photoBlob(image.largeUrl);
    if (await photoSha256(data) !== image.largeSha256) throw Error('De opgeslagen foto wijkt af van het origineel.');
    return data;
  }

  stop() { this.stopped = true; this.status.set('Stopt na de huidige foto…'); }

  save() {
    const plan = this.batch();
    if (!plan.length) return;
    void this.run(async () => {
      this.processing.set(true);
      this.report.set([]);
      try {
        for (const [i,item] of plan.entries()) {
          if (this.stopped || this.destroy.destroyed) break;
          this.status.set('Foto ' + (i+1) + ' van ' + plan.length + ' · ' + item.sku);
          const before = await this.catalog.productFamily(item.familyId);
          const known = findExisting(item,before);
          if (!known && item.image) throw Error(item.sku + ' is intussen gewijzigd. Controleer het bestand opnieuw.');
          if (this.stopped || this.destroy.destroyed) break;
          if (!known) await this.catalog.uploadProductFamilyImage(item.familyId,item.file,item.productId);
          const after = known ? before : await this.catalog.productFamily(item.familyId);
          const saved = findExisting(item,after);
          if (!saved || saved.largeSha256 !== item.sha256 || saved.publishedChannels.length
            || unchanged(before) !== unchanged(after,known ? undefined : saved.id)) {
            throw Error('De foto of de bestaande keuzes van ' + item.sku + ' konden niet bevestigd worden. Controleer het artikel.');
          }
          await this.original(saved);
          this.report.update(rows => [...rows, {
            sku:item.sku, productId:item.productId, familyId:item.familyId, imageId:saved.id,
            sha256:saved.largeSha256, channels:saved.publishedChannels, result:known?'Al aanwezig':'Intern toegevoegd',
          }]);
        }
        this.status.set(this.report().length + ' van ' + plan.length + ' originelen teruggelezen en gecontroleerd.');
        if (this.report().length === plan.length) this.batch.set([]);
      } finally { if (!this.destroy.destroyed) await this.refresh(); }
    });
  }

  results() {
    saveBlob(new Blob([JSON.stringify(this.report(),null,2)],{type:'application/json'}),'ENROSED-interne-fotos.json');
  }

  download(item:Cutout, png:boolean) {
    const image=item.image;
    if (!image) return;
    void this.run(async () => {
      this.status.set('Download voorbereiden · ' + item.sku);
      const data=await this.original(image);
      saveBlob(png ? await toPNG(data) : data, image.originalFilename.replace(/\.webp$/i,png ? '.png' : '.webp'));
      this.status.set(item.sku + ' · download gestart.');
    });
  }

  archive() {
    const rows = this.filtered();
    if (!rows.length) return;
    void this.run(async () => {
      const {Zip, ZipPassThrough} = await import('fflate');
      const chunks: BlobPart[] = [];
      let complete=false;
      const zip = new Zip((error,chunk,final) => {
        if (error) throw error;
        chunks.push(chunk.slice().buffer);
        complete=final;
      });
      try {
        for (const [index,row] of rows.entries()) {
          if (!row.image || this.destroy.destroyed) return;
          this.status.set('ZIP voorbereiden · ' + (index+1) + ' van ' + rows.length);
          const original = await this.original(row.image);
          const entry = new ZipPassThrough(row.image.originalFilename);
          zip.add(entry);
          entry.push(new Uint8Array(await original.arrayBuffer()), true);
        }
        zip.end();
        if (!complete) throw Error('ZIP kon niet worden voltooid.');
        saveBlob(new Blob(chunks,{type:'application/zip'}),'ENROSED-transparant-'+rows.length+'.zip');
        this.status.set('Download gestart · '+rows.length+' foto’s.');
      } finally { zip.terminate(); }
    });
  }
}
