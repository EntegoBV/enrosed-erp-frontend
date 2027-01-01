import type { ChatFilter, ChatRow } from '../../../core/api/chat-api';

type Status = Pick<ChatRow, 'archived' | 'handledByName'>;

/** LTR inbox. Swipe left for the single check, right for read and more. */
export const chatSwipe = { start: 2, end: 1, full: 'end' } as const;

/** Assignment is independent. A previous owner must never appear on a newly active chat. */
export function handledMark(row: Status): { word: string; description: string } | null {
  if (!row.archived) return null;
  const person = row.handledByName?.trim();
  return person ? { word: person, description: `Afgehandeld door ${person}` }
    : { word: 'Afgehandeld', description: 'Afgehandeld' };
}

/** Mirror GET /chats during optimistic updates, including swipe, undo and a new inbound message. */
export function matchesChatStatus(row: Pick<ChatRow, 'archived' | 'unread' | 'toAnswer' | 'starred'>, filter: ChatFilter): boolean {
  switch (filter) {
    case 'UNREAD': return row.unread > 0;
    case 'TO_ANSWER': return row.toAnswer && !row.archived;
    case 'ARCHIVED': return row.archived;
    case 'STARRED': return row.starred;
    default: return true;
  }
}
