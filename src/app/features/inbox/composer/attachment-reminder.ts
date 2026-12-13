// Only inspect the draft body, never the subject of an existing thread or the server-supplied quote.
// The native Mail composer uses the same phrases in AttachmentReminder.swift.
const promise = /\b(?:(?:in|zie|als|bekijk) (?:de |een )?bijlagen?|bijgaand(?:e)?|bijgevoegd(?:e)?|bijgesloten|(?:see|find|as) (?:the |an? |my |our )?attachments?|(?:see|find|have|i|we|is|are|ve) attached|attached (?:is|are|you|please)|ci[- ]jointe?s?|(?:en|voir) (?:les? |la )?pi[eè]ces? jointes?|anbei|im anhang|als anlage|beigef[uü]gt)\b/iu;
const negated = /\b(?:niet|geen|zonder|ik zie|not|nothing|no|without|cannot|can[’']t|i see|i can see|pas|sans|kein(?:e|en)?|nicht|ohne)\s+(?:[\p{L}']+\s+){0,3}(?:bijlagen?|bijgevoegd|bijgesloten|attachments?|attached|ci[- ]jointe?s?|pi[eè]ces?|anhang|anlage|beigef[uü]gt)\b/iu;
const history = /^(?:-{2,}\s*(?:original message|oorspronkelijk bericht|forwarded message|doorgestuurd bericht)|on .+ wrote:|op .+ schreef .+:)/i;

export function mentionsAttachment(body: string): boolean {
  if (!promise.test(body)) return false;
  for (const raw of body.split(/[\r\n]+/)) {
    const line = raw.trim();
    if (line.startsWith('>')) continue;
    if (history.test(line)) break;
    if (line.split(/[.!?]/).some((sentence) => promise.test(sentence) && !negated.test(sentence))) return true;
  }
  return false;
}
