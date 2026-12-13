export type RailSide = 'left' | 'right';

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The narrowest side inset (px) that counts as the Duo's strip (84 there). A notch in landscape (about 59, and on both sides) does not. */
export const STRIP_MIN = 72;
/** The most the other side and the top may report for a strip (px): the strip is the only inset beside the bottom. */
export const STRIP_OTHER_MAX = 16;

/** The side of the Duo's strip as the page sees it, or null when the insets are those of any other screen. */
export function stripSide(insets: SafeInsets): RailSide | null {
  if (insets.top > STRIP_OTHER_MAX) return null;
  if (insets.right >= STRIP_MIN && insets.left <= STRIP_OTHER_MAX) return 'right';
  if (insets.left >= STRIP_MIN && insets.right <= STRIP_OTHER_MAX) return 'left';
  return null;
}

export interface NavRail {
  /** Where the tab bar stands; null keeps it at the bottom. */
  side: RailSide | null;
  /** The side of the strip it stands in, when the page sees one. */
  strip: RailSide | null;
}

/** Navigation follows the hardware strip when exposed. The in-page rail
 * always stays on the right, including when a keyboard shortens the viewport.
 * No route or active tab can change its edge. */
export function navRailFor(phone: boolean, landscape: boolean, insets: SafeInsets, duoSide = false): NavRail {
  if (!phone) return { side: null, strip: null };
  const strip = stripSide(insets);
  if (strip) return { side: strip, strip };
  return { side: duoSide || landscape ? 'right' : null, strip: null };
}
