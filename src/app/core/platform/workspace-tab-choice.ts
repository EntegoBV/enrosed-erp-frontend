/** Navigation reuses the active slot. Only an explicit request may append another tab. */
export function tabPosition(
  tabs: readonly {item: {id: string}; kept: boolean; used: number}[],
  activeId: string | null, destination: string, explicit: boolean,
): number {
  const present = tabs.findIndex(tab => tab.item.id === destination);
  if (present !== -1 || explicit) return present;
  const active = tabs.findIndex(tab => tab.item.id === activeId);
  if (active !== -1) return active;
  // Home and the menu do not have a tab. Reuse the ordinary one when coming from there.
  return tabs.reduce((slot, tab, index) =>
    !tab.kept && (slot === -1 || tabs[slot].used < tab.used) ? index : slot, -1);
}
