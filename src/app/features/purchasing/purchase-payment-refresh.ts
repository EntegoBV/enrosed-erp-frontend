import type { PurchaseOrder } from '../../core/api/models';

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
    /* Per product, which is on an order once: a line saved for the first time needs the id and the frozen price from
       the server, or the next save makes it a new line again. */
    next.lines = draft.lines.map((line) => {
      const before = saved.lines.find((row) => row.productId === line.productId);
      const now = fresh.lines.find((row) => row.productId === line.productId);
      return before && now ? keepChanges(line, before, now) : line;
    });
  }
  /* What the server wrote under the diary (a booking, a payment) stays under what is being typed. */
  const diary = (saved.notes ?? '').trimEnd();
  const written = fresh.notes?.startsWith(diary) ? fresh.notes.slice(diary.length).trim() : '';
  if (written && next.notes !== fresh.notes) next.notes = [draft.notes.trimEnd(), written].filter(Boolean).join('\n');
  return next;
}
