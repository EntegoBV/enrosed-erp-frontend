/**
 * An invoice or receipt photo goes up as a PDF: the photo (PNG, JPEG, HEIC on
 * Safari, WebP, …) is drawn on one A4 page, upright as the camera saw it, on
 * white, and saved as '<name>.pdf'. Any other file goes up as it is, and so does
 * a photo the browser cannot read, so an upload never fails on the conversion.
 */

const IMAGE_EXTENSIONS = /\.(png|jpe?g|jfif|heic|heif|webp|gif|bmp|tiff?|avif)$/i;
/** A4 at 300 dpi on the long side: sharp enough to read, small enough for a phone canvas. */
const MAX_SIDE = 2480;
const JPEG_QUALITY = 0.85;
/** A4 in points, and a small white edge like a scan. */
const A4_SHORT = 595.28;
const A4_LONG = 841.89;
const MARGIN = 18;

/** Invoice kinds of a container document: a photo of one goes up as a PDF. */
export function isInvoiceKind(kind: string): boolean {
  return kind === 'INVOICE' || kind === 'COMMERCIAL_INVOICE' || kind === 'PROFORMA_INVOICE';
}

export function isConvertibleImage(file: Blob & { name?: string }): boolean {
  const type = (file.type || '').toLowerCase();
  if (type === 'image/svg+xml') return false;
  if (type.startsWith('image/')) return true;
  return !type && IMAGE_EXTENSIONS.test(file.name ?? '');
}

/** The photo as a one-page PDF; any other file, or a photo that cannot be read, comes back unchanged. */
export async function imageAsPdf<T extends Blob>(file: T): Promise<T | File> {
  if (typeof document === 'undefined' || !isConvertibleImage(file)) return file;
  try {
    const source = await decode(file);
    try {
      const jpeg = await toJpeg(source.image, source.width, source.height);
      const pdf = buildPdf(jpeg.bytes, jpeg.width, jpeg.height);
      const name = (file as Blob & { name?: string }).name || 'document';
      return new File([pdf], pdfName(name), { type: 'application/pdf', lastModified: Date.now() });
    } finally {
      source.close();
    }
  } catch {
    return file;
  }
}

export function pdfName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '').trim() || 'document';
  return `${base}.pdf`;
}

interface Decoded {
  image: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      /* Safari reads HEIC only through an <img>; fall through. */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (failure) {
    URL.revokeObjectURL(url);
    throw failure;
  }
}

async function toJpeg(image: CanvasImageSource, width: number, height: number): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  if (!width || !height) throw new Error('Leeg beeld');
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Geen canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('JPEG mislukt');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
}

/** A minimal PDF 1.4: one A4 page (portrait or landscape like the photo) with the JPEG fitted and centred. */
function buildPdf(jpeg: Uint8Array, width: number, height: number): Blob {
  const landscape = width > height;
  const pageW = landscape ? A4_LONG : A4_SHORT;
  const pageH = landscape ? A4_SHORT : A4_LONG;
  const fit = Math.min((pageW - 2 * MARGIN) / width, (pageH - 2 * MARGIN) / height);
  const drawW = width * fit;
  const drawH = height * fit;
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;
  const n = (v: number) => v.toFixed(2);
  const content = `q ${n(drawW)} 0 0 ${n(drawH)} ${n(x)} ${n(y)} cm /Im0 Do Q`;

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string) => { offsets[id] = length; push(`${id} 0 obj\n${body}\nendobj\n`); };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pageW)} ${n(pageH)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = length;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  push(jpeg);
  push('\nendstream\nendobj\n');
  object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

  const xref = length;
  let table = 'xref\n0 6\n0000000000 65535 f \n';
  for (let id = 1; id <= 5; id++) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(`${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
