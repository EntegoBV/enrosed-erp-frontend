/**
 * What a page showed when he left its tab (`tabState`, WorkspaceTabs), for a page that had to be built again.
 * Once: a reload starts as it always does.
 */
export function takePlace<T>(key: string): T | undefined {
  const { [key]: kept, ...rest } = (history.state ?? {}) as Record<string, unknown>;
  if (kept !== undefined) history.replaceState(rest, '');
  return kept as T | undefined;
}
