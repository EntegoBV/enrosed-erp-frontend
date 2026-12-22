/** What someone types or pastes where a number belongs. Zero imports, so any module can use it. */

/**
 * "€ 1.234,56" and "1,234.56" are both 1234.56: of two kinds of separator the last one is the decimal. A single comma or
 * dot is decimal ("1.250" stays 1.25, as the fields always read it); null when it is no number.
 */
export function readNumber(text: string): number | null {
  const bare = text.replace(/\s/g, '').replace(/−/g, '-').replace(/^(-?)[^\d.,-]*/, '$1').replace(/[^\d.,]+$/, '');
  const thousands = /^-?\d{1,3}((\.\d{3})+,\d*|(\.\d{3}){2,})$/.test(bare) ? '.' : /^-?\d{1,3}((,\d{3})+\.\d*|(,\d{3}){2,})$/.test(bare) ? ',' : '';
  const plain = (thousands ? bare.replaceAll(thousands, '') : bare).replace(',', '.');
  if (!/\d/.test(plain)) return null;
  const number = Number(plain);
  return Number.isFinite(number) ? number : null;
}

/**
 * Chrome and Edge with an English interface drop the comma from a number field without a word (12,50 became 1250), and in any
 * language they read a pasted 1.234,56 as 1.23456. Safari reads both itself and has no userAgentData.
 */
export function readCommasInNumberFields(root: Document): void {
  if (!('userAgentData' in navigator)) return;
  const takesComma = (1.5).toLocaleString().includes(',');
  root.addEventListener('beforeinput', (event) => {
    const field = event.target, text = event.data ?? '';
    if (!(field instanceof HTMLInputElement) || field.type !== 'number' || !/,|\..*\./.test(text) || (text === ',' && takesComma)) return;
    const plain = text === ',' ? '.' : readNumber(text);
    if (plain === null) return;
    event.preventDefault();
    root.execCommand('insertText', false, String(plain));
  });
}

/**
 * On focus of a price field that then shows more decimals: the new text drops the select-all Tab gave the field, so a new
 * price would land behind the old one.
 */
export function selectAfterFocus(event: FocusEvent): void {
  const field = event.target as HTMLInputElement;
  setTimeout(() => { if (document.activeElement === field) field.select(); });
}
