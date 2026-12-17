import type { CartonLabelFormat } from '../core/api/catalog-api';
import { saveBlob } from '../core/api/download';

/** The same three downloads on a product, in a supplier group and on an order. */
export const CARTON_DOWNLOADS = [
  {
    format: 'SHEET', type: 'PDF', title: 'Omdoos in 3D', groupTitle: 'Omdoosetiketten in 3D',
    kicker: '2 A4-pagina’s per product · Engels',
    detail: 'Pagina 1 toont de zwarte schets op beide korte zijden. Pagina 2 bevat het etiket op ware grootte, met schets en productfoto indien beschikbaar.',
  },
  {
    format: 'ZIP', type: 'ZIP', title: 'Losse bestanden', groupTitle: 'Losse bestanden',
    kicker: 'ZIP · per product',
    detail: '3D-voorbeeld van de omdoos (PNG) en etiket, met zwarte schets en productfoto indien beschikbaar.',
  },
  {
    format: 'LABEL', type: 'PDF', title: 'Alleen het etiket', groupTitle: 'Alleen etiketten',
    kicker: '100 × 80 mm · labelprinter',
    detail: 'Etiket van 100 × 80 mm met SKU en barcode voor de labelprinter.',
  },
] as const;

export function saveCartonLabels(blob: Blob, stem: string, format: CartonLabelFormat): void {
  // An older server treats an unknown format as SHEET. Never save its PDF as a ZIP.
  if (format === 'ZIP' && !/^application\/zip(?:;|$)/i.test(blob.type)) {
    throw { error: { message: 'De server heeft geen ZIP-bestand geleverd. Probeer het later opnieuw.' } };
  }
  const suffix = format === 'ZIP' ? '.zip' : format === 'LABEL' ? '-100x80.pdf' : '.pdf';
  saveBlob(blob, stem.replace(/[\\/:*?"<>|]+/g, '-') + suffix);
}
