/** Keep the original text for search, translation, copying and the full reader. */
export function splitClosing(text: string): { body:string; signature?:string } {
  const match = /(?:^|\s)(?:(?:met )?vriendelijke groet(?:en)?|kind regards|best regards|mit freundlichen gr[üu](?:ss|ß)en|cordialement)\b/i.exec(text);
  if (!match) return {body:text};
  const tail = text.slice(match.index).trim();
  const note = /(?:^|\s)(?:(?:p\.?[ \t]*){1,2}s|n\.?[ \t]*b)\b[.:]?|^[ \t]*(?:naschrift|let op|nog even|postscript)\b/im.exec(tail);
  const signature = tail.slice(0,note?.index).trim();
  if (signature.length < 72 || !/@|https?:\/\/|www\.|linkedin:|\btel\b|\bmobile\b|\bwebsite\b|\bfax\b|\be-?mail\b|\bkind regards\b|\bmit freundlichen\b/i.test(signature)) return {body:text};
  const after = note ? tail.slice(note.index).trim() : '';
  return {body:[text.slice(0, match.index).trim(),after].filter(Boolean).join('\n\n'), signature};
}
