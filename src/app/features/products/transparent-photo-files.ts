import type { ProductFamily, ProductFamilyImage } from '../../core/api/models';
import { API_BASE } from '../../core/api/api.config';
import { photoSha256 } from './catalogue-photo-import-validation';

export interface Cutout {
  productId: number;
  familyId: number;
  familyKey: string;
  sku: string;
  name: string;
  colour: string;
  image?: ProductFamilyImage;
}
export interface ImportItem {
  productId: number;
  familyId: number;
  familyKey: string;
  sku: string;
  filename: string;
  sha256: string;
}
export interface Candidate extends Cutout {
  file: File;
  sha256: string;
}

const filePattern = /^ENROSED-([A-Z0-9][A-Z0-9._-]*)-transparant-4096\.webp$/i;
const limit = 25 * 1024 * 1024;

export function photos(families: ProductFamily[]): Cutout[] {
  return families.flatMap(family => family.members.flatMap(member => {
    if (!member.active || !member.sku || !family.id) return [];
    const image = family.images.find(photo => photo.variantProductId === member.productId
      && filePattern.exec(photo.originalFilename)?.[1] === member.sku
      && photo.largeWidthPx === 4096 && photo.largeHeightPx === 4096);
    return [{
      productId:member.productId, familyId:family.id, familyKey:family.familyKey,
      sku:member.sku, name:family.name || member.name, colour:member.colour ?? '', image,
    }];
  }));
}

export function sameArticle(item: ImportItem | Candidate, family: ProductFamily): Cutout {
  const match = photos([family]).find(p => p.familyId === item.familyId && p.familyKey === item.familyKey
    && p.productId === item.productId && p.sku === item.sku);
  if (!match) throw Error(item.sku + ' hoort niet meer bij dit artikel en deze reeks.');
  return match;
}

/** Never silently relink an existing image, even an identical photo on another colour. */
export function findExisting(item: Candidate, family: ProductFamily) {
  const current = sameArticle(item,family);
  const same = family.images.find(p => p.largeSha256 === item.sha256);
  if ((current.image && current.image.largeSha256 !== item.sha256) ||
    (same && (same.id !== current.image?.id || same.publishedChannels.length))) {
    throw Error(item.sku + ' heeft al een andere foto of koppeling. Kijk de reeks na.');
  }
  return same;
}

export function unchanged(family: ProductFamily, except?: number) {
  return JSON.stringify([
    family.cardFeaturedProductId, family.websiteQuotePhotoId, family.effectiveWebsiteQuotePhotoId,
    family.catalogueOverviewPhotoId, family.catalogueDetailPhotoId,
    family.websiteStatus, family.orderAppStatus, family.catalogueStatus,
    family.images.filter(photo => photo.id !== except).map(photo => [
      photo.id, photo.sourceKey, photo.largeSha256, photo.smallSha256,
      photo.variantProductId, photo.position, photo.publishedChannels,
    ]),
  ]);
}

async function transparent(file: File) {
  const signature = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const magic = String.fromCharCode(...signature);
  if (!magic.startsWith('RIFF') || magic.slice(8) !== 'WEBP') throw Error(file.name+' is geen WebP.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width !== 4096 || bitmap.height !== 4096) throw Error(file.name+' heeft een afwijkend formaat.');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d',{willReadFrequently:true});
    if (!context) throw Error('De transparantie kan niet gecontroleerd worden.');
    context.drawImage(bitmap,0,0,256,256);
    const bytes = context.getImageData(0,0,256,256).data;
    let empty = 0, solid = 0;
    for (let i=3;i<bytes.length;i+=4) {
      if (!bytes[i]) empty++;
      if (bytes[i] >= 240) solid++;
    }
    if (empty < 655 || solid < 100) throw Error(file.name+' bevat geen vrijstaand product.');
  } finally { bitmap.close(); }
}

export async function inspectZip(file: File, families: ProductFamily[], progress: (line:string)=>void): Promise<Candidate[]> {
  const {unzipSync, strFromU8} = await import('fflate');
  const maxBytes = 180 * 1024 * 1024;
  if (file.size > maxBytes) throw Error('Splits dit bestand op in ZIP-bestanden tot 180 MB.');
  let total = 0;
  const names = new Set<string>();
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter: entry => {
    const isManifest = entry.name === 'artikelen.json';
    if (!isManifest && !filePattern.test(entry.name)) return false;
    total += entry.originalSize;
    if (names.has(entry.name) || names.size >= 251 || total > maxBytes
        || entry.originalSize > (isManifest ? 256000 : limit)) throw Error('Dubbele bestandsnaam of te grote ZIP.');
    names.add(entry.name);
    return true;
  }});
  if (!entries['artikelen.json']) throw Error('Het artikeloverzicht artikelen.json ontbreekt in deze ZIP.');
  const plan = JSON.parse(strFromU8(entries['artikelen.json']));
  if (plan.schema !== 'enrosed.internal-cutouts.v1' || plan.apiBase !== API_BASE || !Array.isArray(plan.items)
    || !plan.items.length || plan.items.length !== names.size-1) throw Error('De inhoud of ERP-omgeving van deze ZIP klopt niet.');
  const seen = new Set<number>();
  const batch: Candidate[] = [];
  for (const item of plan.items as ImportItem[]) {
    progress('Controle ' + (batch.length + 1) + ' van ' + plan.items.length + ' · ' + item.sku);
    const family = families.find(f => f.id === item.familyId);
    if (!family || filePattern.exec(item.filename)?.[1] !== item.sku || seen.has(item.productId)
      || !names.has(item.filename)) throw Error('Onbekend artikel, dubbele kleur of verkeerde bestandsnaam.');
    seen.add(item.productId);
    const article = sameArticle(item,family);
    const original = new File([entries[item.filename].slice().buffer], item.filename, {type:'image/webp'});
    const sha256 = await photoSha256(original);
    if (item.sha256 !== sha256) throw Error('De inhoud van '+item.filename+' wijkt af van het overzicht.');
    await transparent(original);
    const candidate = {...article, file:original, sha256};
    findExisting(candidate,family);
    batch.push(candidate);
  }
  return batch;
}

export async function toPNG(original: Blob): Promise<Blob> {
  const frame = await createImageBitmap(original);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const context = canvas.getContext('2d');
    if (!context) throw Error('PNG kan niet worden gemaakt.');
    context.drawImage(frame, 0, 0);
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(
      data => data ? resolve(data) : reject(Error('PNG kan niet worden gemaakt.')), 'image/png'));
  } finally { frame.close(); }
}
