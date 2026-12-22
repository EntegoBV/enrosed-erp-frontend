/**
 * Whether a workspace keyboard shortcut may act on a key press. Shortcuts
 * never fire while the user types, never behind an open sheet, menu or
 * popover, and only when focus is in the workspace (or nowhere in
 * particular). A DOM helper, not node-tested: pages pass the booleans on to
 * their own pure shortcut tables, which are.
 */
export interface KeyContext {
  /** Focus is in a field that takes text. */
  typing: boolean;
  /** A sheet (.overlay), context menu (.cm) or kit overlay ([data-kit-overlay]) is open. */
  overlayOpen: boolean;
  /** Focus is inside the scope, or nowhere in particular: on the body or another wrapper of the scope, or left on the shell's navigation (idleInNav). */
  inScope: boolean;
  /** ⌘ on a Mac, Ctrl elsewhere. */
  mod: boolean;
}

/** Inputs that take a click, not text: shortcuts still work on them. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);

export function keyContext(event: KeyboardEvent, scope: Element | null, doc: Document = document): KeyContext {
  const target = event.target instanceof Element ? event.target : null;
  return {
    typing: isTypingTarget(target),
    /* The 3D view of the pallets covers the screen too (Palletberekening, a sales order): a shortcut's sheet would open under it. */
    overlayOpen: doc.querySelector('.overlay, .cm, [data-kit-overlay], .pb3, app-order-pallets-3d') !== null,
    inScope: !scope || (scope.isConnected && (!target || target.contains(scope) || scope.contains(target) || idleInNav(event, target))),
    mod: event.metaKey || event.ctrlKey,
  };
}

/**
 * A link of the shell's navigation keeps the focus once its page is open, and after Back. A character typed then is meant
 * for the page; Enter, Space, the arrows and every other named key stay with the link, the folder tree or the grip.
 */
function idleInNav(event: KeyboardEvent, target: Element): boolean {
  return target.closest('.sidebar, .wk-side, .workspace-strip') !== null && event.key.length === 1 && event.key !== ' ';
}

/** A field that takes text or a choice: an input (not a tick, a button or a file), a textarea, a select, editable text. */
export function isTypingTarget(target: Element | null): boolean {
  if (!target) return false;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLElement && target.isContentEditable;
}
