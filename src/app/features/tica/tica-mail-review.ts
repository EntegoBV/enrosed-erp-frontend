import type { TicaSettlement, TicaSettlementPreview, TicaSettlementWrite } from '../../core/api/tica-api';

/** One explicit navigation from Mail. Neither the file nor the financial details go in the URL or history.state. */
export class TicaMailPreview {
  private preview: TicaSettlementPreview | null;
  private readonly owner: string;

  constructor(preview: TicaSettlementPreview, owner: string) {
    this.preview = preview;
    this.owner = owner;
  }

  take(owner: string | undefined): TicaSettlementPreview | null {
    const preview = this.preview;
    this.preview = null;
    return owner && owner === this.owner ? preview : null;
  }
}

/** Odoo may have registered the same credit note from XML, with a different document path. */
export function existingSettlements(
  document: Pick<TicaSettlementWrite, 'sourceDocumentUrl' | 'reference'>, rows: readonly TicaSettlement[],
): TicaSettlement[] {
  const reference = document.reference?.trim().toUpperCase();
  const path = document.sourceDocumentUrl?.trim();
  return rows.filter(row => (reference && reference === row.reference?.trim().toUpperCase())
    || (path && path === row.sourceDocumentUrl?.trim()));
}
