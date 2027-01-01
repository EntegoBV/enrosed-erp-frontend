import type { ChatMessage, ChatRow } from '../../../core/api/chat-api';
import type { InboxAddress, InboxAttachment } from '../../../core/api/inbox-api';

export type CopyLink = NonNullable<ChatRow['ccActivity']>;
type AddressRow = { label: 'Van' | 'Aan' | 'Cc'; addresses: InboxAddress[] };

/** No hidden addresses or delivery metadata in the visible envelope. */
export function addressRows(mail: Pick<ChatMessage, 'from' | 'to' | 'cc'>, fallback?: string): AddressRow[] {
  const rows: AddressRow[] = [];
  if (mail.from?.email) rows.push({ label: 'Van', addresses: [mail.from] });
  if (mail.to?.length) rows.push({ label: 'Aan', addresses: mail.to });
  if (mail.cc?.length) rows.push({ label: 'Cc', addresses: mail.cc });
  else if (fallback) rows.push({ label: 'Cc', addresses: [{ name: null, email: fallback }] });
  return rows;
}

export interface CopyContent {
  addresses: AddressRow[];
  text: string;
  files: InboxAttachment[];
}

export function sameCopy(a: CopyLink, b: CopyLink | null): boolean {
  return !!b && a.sourceKey === b.sourceKey && a.messageId === b.messageId &&
    a.threadId === b.threadId && a.email === b.email;
}

/** Keep just the matching, sent message. A provider can omit Cc, in which
 * case the server's confirmed outbox entry supplies the recipient. */
export function copyContent(link: CopyLink, messages: readonly ChatMessage[]): CopyContent | null {
  const mail = messages.find((m) => m.id === link.messageId && m.threadId === link.threadId);
  const target = link.email.trim().toLowerCase();
  if (!target || !mail || mail.direction !== 'OUT' || !mail.bodyLoaded || !mail.bodyReady) return null;
  if (mail.cc?.length && !mail.cc.some((address) => address.email.trim().toLowerCase() === target)) return null;
  const files = (mail.attachments ?? []).filter((file) => !file.inline);
  const text = mail.ownText?.trim() || mail.bodyText?.trim() || '';
  if (!text && !files.length) return null;
  return { addresses: addressRows(mail, link.email), text, files };
}
