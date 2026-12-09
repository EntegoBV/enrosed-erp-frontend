import type { HostAction, HostBack, HostTab, HostTabBar } from '../../core/platform/host';
import type { HostBridge } from '../../core/platform/host-bridge';
import type { WorkspaceReturn } from '../../core/platform/workspace-return';
import type { InboxSummary } from '../../core/api/inbox-api';
import type { MailSection } from './mail-store';

/**
 * The mail pages' native chrome (round 8), shared by Chats, Relaties, Opvolgen and Offertes: their SF Symbols, the
 * mail workspace's tab bar, the mail root's back and the compose button. Type imports only: this stays in the lazy
 * mail chunk, never imported from the ERP shell.
 *
 * Three hosts read the same pages:
 * - Enrosed (app 'erp'): the mail app is a workspace with four tabs of its own (tabBar 'mail' with workspaceTabs) and
 *   a back to where the person came from;
 * - Enrosed Mail (app 'mail'): the tabs are native, so the roots send tabBar 'mail' without tabs and no back;
 * - Enrosed Mail's detail column (role 'detail'): a chat, the picker, a card or the settings alone, tabBar 'hidden'.
 */

/** The SF Symbols of the mail pages' items. */
export const MAIL_SYMBOLS = {
  compose: 'square.and.pencil',
  filter: 'line.3.horizontal.decrease.circle',
  filterOn: 'line.3.horizontal.decrease.circle.fill',
  settings: 'gearshape',
  archive: 'checkmark.circle',
  restore: 'arrow.uturn.backward',
  add: 'plus',
  chats: 'bubble.left.and.bubble.right',
  relations: 'person.2',
  tasks: 'checklist',
  quotes: 'doc.text',
  card: 'person.text.rectangle',
  link: 'link',
  mail: 'envelope',
  owner: 'person.crop.circle',
} as const;

/** The four places as tabs: id, label, symbol, url, in this order. */
const MAIL_TABS: readonly { id: MailSection; label: string; symbol: string; url: string }[] = [
  { id: 'inbox', label: 'Chats', symbol: MAIL_SYMBOLS.chats, url: '/mail' },
  { id: 'relations', label: 'Relaties', symbol: MAIL_SYMBOLS.relations, url: '/mail/relaties' },
  { id: 'tasks', label: 'Opvolgen', symbol: MAIL_SYMBOLS.tasks, url: '/mail/opvolgen' },
  { id: 'pipeline', label: 'Offertes', symbol: MAIL_SYMBOLS.quotes, url: '/mail/offertes' },
];

/**
 * The tab bar of a mail page, to spread into its descriptor. In Enrosed the four tabs, with the one mail number on
 * Chats (unread chats with people) and the tasks due on Opvolgen, each only from 1; in Enrosed Mail the tabs are
 * native ('mail', no tabs); its detail column has none ('hidden').
 */
export function mailWorkspace(bridge: HostBridge, summary: InboxSummary | null, active: MailSection): { tabBar: HostTabBar; workspaceTabs?: HostTab[] } {
  if (bridge.role === 'detail') return { tabBar: 'hidden' };
  if (bridge.app === 'mail') return { tabBar: 'mail' };
  const badges: Partial<Record<MailSection, number>> = { inbox: summary?.unreadChats, tasks: summary?.tasksDue };
  return {
    tabBar: 'mail',
    workspaceTabs: MAIL_TABS.map((tab) => {
      const out: HostTab = { id: tab.id, label: tab.label, symbol: tab.symbol, active: tab.id === active, url: tab.url };
      const badge = badges[tab.id] ?? 0;
      if (badge >= 1) out.badge = Math.floor(badge);
      return out;
    }),
  };
}

/**
 * The back of a mail root (Chats, Relaties, Opvolgen, Offertes) in Enrosed: to the ERP screen the person came from,
 * by its name ('Meer', 'Voorraad', 'Verkooporder'). None in Enrosed Mail, which is an app of its own, and none in its
 * detail column.
 */
export function mailRootBack(bridge: HostBridge, ret: WorkspaceReturn): HostBack | null {
  if (bridge.app === 'mail' || bridge.role === 'detail') return null;
  const label = ret.label();
  return { label: label.charAt(0).toLocaleUpperCase('nl') + label.slice(1), url: ret.phoneUrl() };
}

/** The compose button ('Nieuw bericht'), greyed while no mailbox is connected. */
export function composeAction(enabled: boolean): HostAction {
  return { id: 'compose', label: 'Nieuw bericht', symbol: MAIL_SYMBOLS.compose, prominent: true, disabled: !enabled };
}
