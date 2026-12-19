/** The server signs full messages and replies from these addresses with the ENROSED contact card. */
export function usesEnrosedSignature(from: string | null | undefined, forwardOfMessageId?: number | null,
                                     signature: 'FULL' | 'NAME' | 'NONE' = 'FULL'): boolean {
  return signature === 'FULL' && forwardOfMessageId == null && /^[^@\s]+@enrosed\.(com|be)$/i.test(from?.trim() ?? '');
}
