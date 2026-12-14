import type { ChatDetail, ChatDetailOptions, ChatKey } from '../../../core/api/chat-api';

export const FIRST_READ_MS = 3400;
type Read = (options:ChatDetailOptions & {stamp:string|null}) => Promise<ChatDetail|null>;

/** Only the first, read-only page is retried. A row prefetch counts as the
 * first request. Never accept a 204 as content for an empty reader. */
export async function openingPage(key:ChatKey, options:ChatDetailOptions, prefetched:Promise<ChatDetail|null>|null,
                                  read:Read, current:()=>boolean):Promise<ChatDetail|null> {
  let page:ChatDetail|null;
  let retry = options;
  try {
    page = await (prefetched ?? read({...options,stamp:'',timeoutMs:FIRST_READ_MS}));
  } catch (failure) {
    if (!current()) return null;
    const status = (failure as {status?:number}|null)?.status;
    if (options.through && (status===400 || status===404)) {
      // The requested search hit may have moved. Keep the conversation available.
      retry = {...options, through:null};
    } else if (status!==0 && status!==502 && status!==503 && status!==504) {
      throw failure;
    }
    page = null;
  }
  if (!current()) return null;
  if (!page) {
    page = await read({...retry,stamp:null,timeoutMs:5000});
    if (!current()) return null;
  }
  if (!page || page.chat.key!==key) throw new Error('Geen passende gespreksversie ontvangen.');
  return page;
}
