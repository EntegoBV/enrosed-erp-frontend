import { ApplicationRef } from '@angular/core';
import type { Injector } from '@angular/core';
import { PAGE_SEARCH_SELECTOR, shortcutCommand } from './app-shortcuts';
import { deskViewport } from './desktop-viewport';
import { keyContext } from '../../shared/key-context';

/**
 * The app-level keys (app-shortcuts.ts): '/' focuses the page's search,
 * '?' opens Sneltoetsen, ⇧⌘K / Ctrl+Shift+K the question bar on the desk. Never
 * while typing or behind an open sheet or menu; '/' and '?' never with a
 * modifier or in Kosten & bank and Documenten & media (their own handlers
 * own these keys). The App shell installs it from a lazy chunk (with the
 * shortcut tables and the sheet); the returned function removes the listener.
 */
export function installShortcutKeys(
  document: Document,
  options: { url: () => string; active: () => boolean; openHelp: () => void; openPalette: () => void; injector?: Injector },
): () => void {
  const onKeydown = (event: KeyboardEvent) => {
    if (!options.active()) return;
    const context = keyContext(event, null, document);
    const command = shortcutCommand({
      key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey,
      typing: context.typing, overlay: context.overlayOpen, defaultPrevented: event.defaultPrevented,
    }, options.url());
    if (command === 'palette') {
      event.preventDefault();
      options.openPalette();
    } else if (command === 'help') {
      event.preventDefault();
      options.openHelp();
    } else if (command === 'ask') {
      /* Desk only; on a phone (or without the shell's injector) the chord stays the browser's. */
      if (!options.injector || !deskViewport(document.defaultView)) return;
      event.preventDefault();
      void openAskBar(document, options.injector);
    } else if (command === 'search') {
      const field = Array.from(document.querySelectorAll<HTMLInputElement>(`.main :is(${PAGE_SEARCH_SELECTOR})`))
        .find((element) => element.getClientRects().length > 0 && !element.disabled);
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.select?.();
    }
  };
  document.addEventListener('keydown', onKeydown);
  return () => { document.removeEventListener('keydown', onKeydown); closeAskBar?.(); };
}

let askBarOpening = false;
let closeAskBar: (() => void) | null = null;

/**
 * ⇧⌘K / Ctrl+Shift+K: the question bar (shared/ask-erp.ts, its own chunk) mounted on the body for as long as it is open, so
 * the first bundle carries nothing of it. It marks itself as an overlay, so a second ⌘K or the page's keys stand down.
 */
async function openAskBar(document: Document, injector: Injector): Promise<void> {
  if (askBarOpening || closeAskBar) return;
  askBarOpening = true;
  try {
    const { AskErpBar } = await import('../../shared/ask-erp');
    /* ApplicationRef.bootstrap (the path the app itself starts on) mounts it on its own host and keeps it checked. */
    const host = document.body.appendChild(document.createElement('app-ask-erp-bar'));
    const ref = injector.get(ApplicationRef).bootstrap(AskErpBar, host);
    closeAskBar = () => {
      closeAskBar = null;
      ref.destroy();
      host.remove();
    };
    ref.instance.closed.subscribe(() => closeAskBar?.());
  } finally {
    askBarOpening = false;
  }
}
