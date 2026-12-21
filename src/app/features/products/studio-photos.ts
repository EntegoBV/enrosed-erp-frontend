import { Injectable, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { saveBlob } from '../../core/api/download';
import type { Product } from '../../core/api/models';

export const studioEnabled = environment.environmentLabel === 'TEST'
  && environment.websitePreviewUrl === 'https://enrosed-website-frontend-test.vercel.app';

export const roles = [
  { key: 'transparant', label: 'Transparant' },
  { key: 'webfoto', label: 'Webfoto' },
  { key: 'veilingfoto', label: 'Veilingfoto' },
  { key: 'oude-webfoto', label: 'Oude webfoto' },
] as const;
export type StudioRole = typeof roles[number]['key'];
export type StudioPhoto = {
  id: number;
  sku: string;
  testSku: string | null;
  handle: string;
  name: string;
  color: string;
  category: string;
  roles: StudioRole[];
};

const root = environment.websitePreviewUrl + '/fotos-4k/';
const validCode = (value: unknown) => typeof value === 'string' && /^[A-Z0-9-]+$/.test(value);
function validPhoto(item: StudioPhoto): boolean {
  return !!item && Number.isSafeInteger(item.id) && item.id > 0 && validCode(item.sku)
    && (item.testSku === null || validCode(item.testSku)) && /^[a-z0-9-]+$/.test(item.handle)
    && [item.name, item.category, item.color].every(value => typeof value === 'string' && value.trim())
    && Array.isArray(item.roles) && item.roles.includes('transparant') && item.roles.includes('webfoto')
    && item.roles.every(key => roles.some(role => role.key === key));
}

/** The preview is read-only. Catalog requests never include the ERP session. */
@Injectable({ providedIn: 'root' })
export class StudioPhotos {
  readonly photos = signal<StudioPhoto[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly review = environment.websitePreviewUrl + '/nl/fotocontrole/';

  constructor() {
    if (studioEnabled) void this.load();
  }

  async load(): Promise<void> {
    if (!studioEnabled || this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const response = await fetch(root + 'catalog.json', {
        credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const items: StudioPhoto[] = await response.json();
      if (!Array.isArray(items) || !items.length || !items.every(validPhoto)
        || new Set(items.map(item => item.sku)).size !== items.length
        || new Set(items.map(item => item.id)).size !== items.length) throw new Error();
      this.photos.set(items);
    } catch {
      this.error.set('De 4K-foto’s op de testwebsite zijn niet bereikbaar.');
    } finally { this.loading.set(false); }
  }

  forProduct(product: Pick<Product, 'id' | 'sku'>): StudioPhoto | undefined {
    return this.photos().find(row => row.id === product.id && row.testSku !== null &&
      (row.testSku === product.sku || row.sku === product.sku));
  }

  url(row: StudioPhoto, role: StudioRole, size: 160 | 560 | 1440 | 4096): string {
    return root + row.sku + '-' + role + '-' + size + '.webp';
  }

  webLink(row: StudioPhoto, role: StudioRole): string {
    if (!row.testSku) return this.review + '?sku=' + row.sku;
    return environment.websitePreviewUrl + '/nl/products/' + row.handle + '/?variant=' + row.id + '&foto=' + role;
  }

  async master(row: StudioPhoto, role: StudioRole, signal?: AbortSignal): Promise<Blob> {
    if (!studioEnabled || !row.roles.includes(role)) throw new Error('Foto niet beschikbaar.');
    const response = await fetch(this.url(row, role, 4096), {
      credentials: 'omit', signal: signal ?? AbortSignal.timeout(45000),
    });
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/webp')) throw new Error();
    const blob = await response.blob();
    if (!blob.size) throw new Error();
    return blob;
  }

  async save(row: StudioPhoto, role: StudioRole, png = role === 'transparant'): Promise<void> {
    const file = await this.master(row, role);
    saveBlob(png ? await toPng(file) : file, this.filename(row, role, png ? 'png' : 'webp'));
  }

  filename(row: StudioPhoto, role: StudioRole, ext: 'png' | 'webp'): string {
    return 'ENROSED-' + row.sku + '-' + role + '-4096.' + ext;
  }

  /** Download in small groups. WebP already is compressed, so store its bytes unchanged. */
  async zip(items: StudioPhoto[], role: StudioRole, signal: AbortSignal, progress: (count: number) => void): Promise<Blob> {
    const { Zip, ZipPassThrough } = await import('fflate');
    const parts: BlobPart[] = [];
    let complete = false;
    const zip = new Zip((error, chunk, last) => {
      if (error) throw error;
      parts.push(chunk.slice().buffer);
      if (last) complete = true;
    });
    try {
      for (let start = 0; start < items.length; start += 3) {
        signal.throwIfAborted();
        const group = items.slice(start, start + 3);
        const buffers = await Promise.all(group.map(async row => {
          const combined = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
          return (await this.master(row, role, combined)).arrayBuffer();
        }));
        signal.throwIfAborted();
        for (const [index, bytes] of buffers.entries()) {
          const file = new ZipPassThrough(this.filename(group[index], role, 'webp'));
          zip.add(file);
          file.push(new Uint8Array(bytes), true);
          progress(start + index + 1);
        }
      }
      zip.end();
      if (!complete) throw new Error();
      return new Blob(parts, { type: 'application/zip' });
    } finally { zip.terminate(); }
  }
}

/** Format conversion only. The transparent WebP is already 4096 px and has no checkerboard. */
async function toPng(file: Blob): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode();
    if (img.naturalWidth !== 4096 || img.naturalHeight !== 4096) throw new Error();
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error();
    context.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error()), 'image/png'));
  } finally {
    canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}
