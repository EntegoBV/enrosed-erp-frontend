import { turned } from './duo-canvas';

/**
 * Turns and folds (2026-12-15, duo-web D1-D4): the window's width changes in the resize event, but the marks that change
 * the layout (DuoCanvas's pose, compact and closed, the rail) come a frame later and again 300 ms later (watchWindow).
 * Work done in the event itself sees the old marks. This one place waits for them for every screen:
 *
 * - `turned` (duo-canvas.ts, so mail code reads it without this chunk) ticks after a width change, once the marks stand (the second frame, and at 320 ms): what places itself
 *   against the window (MailOverlay's sheets, the writing bar's sheet) reads it instead of a resize listener.
 * - The row first in view of each list (an element with `data-turn-anchor`, its value the row's key; under a sticky bar
 *   marked `data-turn-top`) is noted while the
 *   list scrolls. After a width change the same row is put back at the same offset in whatever scrolls it now (the
 *   window, or a pane of the open Duo held sideways), again while the geometry settles (two frames, 150, 320 and 480 ms,
 *   and any size change of the row), until he touches, scrolls or types. Noting waits meanwhile, so a turn never notes a
 *   row that is still moving, and several quick turns keep the row from before the first.
 * A keyboard (a change of height at the same width) is no turn.
 */

/** A row and its offset; `above` the row before it and `step` the distance between their tops (the part of it in sight). */
interface Anchor { key: string; offset: number; above: string | null; step: number }

const PASSES = [150, 320, 480];

export function installTurnAnchor(doc: Document): () => void {
  const view = doc.defaultView;
  if (!view) return () => undefined;
  const root = doc.scrollingElement ?? doc.documentElement;
  const stop = new AbortController();
  const noted = new Map<Element, Anchor>();
  let width = view.innerWidth;
  let held: Anchor[] | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let frames: number[] = [];
  let sizes: ResizeObserver | null = null;
  let pending = new Set<Element>();
  let frame = 0;

  const scrollerOf = (el: Element): Element => {
    for (let box = el.parentElement; box && box !== doc.body; box = box.parentElement) {
      const overflow = view.getComputedStyle(box).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && box.scrollHeight > box.clientHeight + 1) return box;
    }
    return root;
  };
  /* The scroller's top below its padding (a head laid over it), or the foot of a sticky bar in it that rows pass under
     (`data-turn-top`, the mail list's chips). */
  const topOf = (box: Element): number => {
    if (box === root) return 0;
    const top = box.getBoundingClientRect().top + (parseFloat(view.getComputedStyle(box).paddingTop) || 0);
    const bar = box.querySelector('[data-turn-top]');
    return bar ? Math.max(top, bar.getBoundingClientRect().bottom) : top;
  };
  const rowsOf = (box: Element): NodeListOf<HTMLElement> => (box === root ? doc : box).querySelectorAll<HTMLElement>('[data-turn-anchor]');

  /** The first row whose top is in view (rows stand in document order, so a binary search). */
  const note = (box: Element): void => {
    if (box.scrollTop < 1) { noted.delete(box); return; }
    const rows = Array.from(rowsOf(box)).filter((row) => row.offsetParent !== null);
    if (!rows.length) return;
    const top = topOf(box);
    let low = 0;
    let high = rows.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (rows[mid].getBoundingClientRect().top >= top - 0.5) high = mid;
      else low = mid + 1;
    }
    const at = Math.min(low, rows.length - 1);
    const row = rows[at];
    const above = at > 0 ? rows[at - 1] : null;
    const key = row.dataset['turnAnchor'];
    const rect = row.getBoundingClientRect();
    if (key && scrollerOf(row) === box) noted.set(box, { key, offset: rect.top - top, above: above?.dataset['turnAnchor'] ?? null,
      step: above ? rect.top - above.getBoundingClientRect().top : 0 });
  };

  const find = (anchor: Anchor): HTMLElement | null => {
    for (const row of Array.from(doc.querySelectorAll<HTMLElement>(`[data-turn-anchor="${CSS.escape(anchor.key)}"]`))) {
      if (row.offsetParent !== null) return row;
    }
    return null;
  };

  const restore = (): void => {
    for (const anchor of held ?? []) {
      const row = find(anchor);
      if (!row) continue;
      sizes?.observe(row);
      const box = scrollerOf(row);
      /* Rows that grow or shrink with the pose keep the same share of the row above in sight: the row stays the first. */
      const rect = row.getBoundingClientRect();
      const above = anchor.above ? find({ ...anchor, key: anchor.above }) : null;
      const step = above ? rect.top - above.getBoundingClientRect().top : 0;
      const offset = step > 0 && anchor.step > 0 && anchor.offset > 0 && anchor.offset < anchor.step ? Math.min(anchor.offset * step / anchor.step, step - 1) : anchor.offset;
      const shift = Math.round(rect.top - topOf(box) - offset);
      if (Math.abs(shift) < 1) continue;
      if (box === root) view.scrollBy(0, shift);
      else box.scrollTop += shift;
    }
  };

  const end = (): void => {
    for (const timer of timers) clearTimeout(timer);
    for (const id of frames) view.cancelAnimationFrame(id);
    timers = [];
    frames = [];
    sizes?.disconnect();
    sizes = null;
    if (!held) return;
    const rows = held.map(find);
    held = null;
    noted.clear();
    for (const row of rows) if (row) note(scrollerOf(row));
  };

  const turn = (): void => {
    if (view.innerWidth === width) return;
    width = view.innerWidth;
    /* The rows from before the first of quick turns stay the ones to keep. */
    if (!held) held = [...noted.values()];
    for (const timer of timers) clearTimeout(timer);
    for (const id of frames) view.cancelAnimationFrame(id);
    sizes?.disconnect();
    sizes = new ResizeObserver(restore);
    const tick = (): void => { turned.update((n) => n + 1); };
    frames = [view.requestAnimationFrame(() => {
      restore();
      frames.push(view.requestAnimationFrame(() => { restore(); tick(); }));
    })];
    timers = PASSES.map((ms, i) => setTimeout(() => {
      restore();
      if (ms === 320) tick();
      if (i === PASSES.length - 1) end();
    }, ms));
  };

  const options = { signal: stop.signal, passive: true, capture: true };
  view.addEventListener('resize', turn, options);
  view.addEventListener('orientationchange', turn, options);
  doc.addEventListener('scroll', (event) => {
    if (held) return;
    const target = event.target;
    pending.add(target instanceof Element ? target : root);
    if (!frame) frame = view.requestAnimationFrame(() => {
      frame = 0;
      const boxes = pending;
      pending = new Set();
      for (const box of boxes) if (box.isConnected) note(box);
    });
  }, options);
  /* He takes over: the turn's work stops where it stands. */
  for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) doc.addEventListener(type, () => { if (held) end(); }, options);
  return () => {
    stop.abort();
    end();
    view.cancelAnimationFrame(frame);
  };
}
