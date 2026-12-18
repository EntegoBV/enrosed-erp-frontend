import type { InventoryApi } from '../../core/api/inventory-api';
import type { ClosingView } from '../../core/api/inventory-models';
import { PDF_TYPE, XLSX_TYPE, asFile } from '../../core/api/share';
import type { Sharing } from '../../shared/sharing';
import { fileName } from './inventory-closing';

/**
 * Delen of a closing version: its PDF and its Excel in one share sheet (one mail to the accountant). Where Excel
 * cannot be shared (desk Chrome) both download, with the one toast. Made on the tap: "Nu delen" on a toast when slow.
 */
export function shareClosing(sharing: Sharing, api: InventoryApi, view: Pick<ClosingView, 'id' | 'closingYear' | 'versionNo' | 'status'>): void {
  void sharing.share(`closing:${view.id}:${view.status}`, async () => {
    const [pdf, xlsx] = await Promise.all([api.closingPdf(view.id), api.closingXlsx(view.id)]);
    return [asFile(pdf, fileName(view, 'pdf'), PDF_TYPE), asFile(xlsx, fileName(view, 'xlsx'), XLSX_TYPE)];
  }, `Jaarinventaris ${view.closingYear}`, 'De jaarinventaris kon niet worden opgehaald.');
}
