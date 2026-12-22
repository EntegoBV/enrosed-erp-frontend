import type { PurchaseOrder, PurchaseOrderLine } from '../../core/api/models';

/** The fresh object, with the fields that changed in the draft since `saved`. */
function keepChanges<T extends object>(draft: T, saved: T, fresh: T): T {
  const next = { ...fresh };
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(saved[key])) next[key] = draft[key];
  }
  return next;
}

/** Apply server changes after a payment or a save while retaining fields the user is editing. */
export function preservePurchaseDraft(draft: PurchaseOrder, saved: PurchaseOrder, fresh: PurchaseOrder): PurchaseOrder {
  const next = keepChanges(draft, saved, fresh);
  if (next.lines !== fresh.lines) {
    const rowOf = (order: PurchaseOrder, line: PurchaseOrderLine) => order.lines.find((row) => row.productId === line.productId);
    /* Per product, which is on an order once: a line saved for the first time needs the id and the frozen price from
       the server, or the next save makes it a new line again. */
    next.lines = draft.lines
      /* Taken off the order elsewhere and not touched here: it stays off. */
      .filter((line) => rowOf(fresh, line) || JSON.stringify(line) !== JSON.stringify(rowOf(saved, line)))
      .map((line) => {
        const before = rowOf(saved, line);
        const now = rowOf(fresh, line);
        return before && now ? keepChanges(line, before, now) : line;
      });
    /* Put on the order elsewhere: neither in the draft nor removed from it. */
    next.lines.push(...fresh.lines.filter((line) => !rowOf(draft, line) && !rowOf(saved, line)));
  }
  /* What the server wrote under the diary (a booking, a payment) stays under what is being typed. */
  const diary = (saved.notes ?? '').trimEnd();
  const written = fresh.notes?.startsWith(diary) ? fresh.notes.slice(diary.length).trim() : '';
  /* Stored already by a save whose answer got lost: the draft starts with it, so it is not added a second time. */
  if (written && next.notes !== fresh.notes && !draft.notes.startsWith(fresh.notes.trimEnd())) {
    const joined = [draft.notes.trimEnd(), written].filter(Boolean).join('\n');
    /* Full notes refuse every save: what no longer fits stays out, as on the server. The logbook has it. */
    if (joined.length <= 2000) next.notes = joined;
  }
  return next;
}

/**
 * The line a damage or shortage report adds its pieces to: as stored now (`stored`), so a report made elsewhere stays.
 * When the last try (`tried`) was booked and only its answer got lost, its pieces are in that line already: then the line
 * as the page showed it. The remark is the typed one, behind what somebody else wrote since.
 */
export function reportedLine(note: string, shown: PurchaseOrderLine, stored: PurchaseOrderLine, tried: PurchaseOrderLine | null): PurchaseOrderLine {
  const same = (line: PurchaseOrderLine): boolean => !!tried && line.id === tried.id && line.quantity === tried.quantity
    && (line.damagedQuantity ?? 0) === (tried.damagedQuantity ?? 0) && (line.issueNote ?? '') === (tried.issueNote ?? '');
  const line = same(stored) && !same(shown) ? shown : stored;
  const own = note.trim();
  const theirs = line.issueNote || null;
  if (!own || own === shown.issueNote?.trim()) return { ...line, issueNote: theirs };
  return { ...line, issueNote: theirs && theirs !== shown.issueNote ? `${theirs} · ${own}` : own };
}
