import { installDeskDialogs } from './desk-dialogs';
import { installDeskKeys } from './desk-keys';
import { installDeskMenus } from './desk-menus';
import { installDeskScreen } from './desk-screen';
import { installDeskShell } from './desk-shell';
import { installDeskTooltips } from './desk-tooltips';

/**
 * The number of the kit's stylesheet. Raise it with every change under styles/desk.scss and styles/desk/ (and with a
 * change to the kit's script in index.html). desk.css has no hash in its name: a style bundle the build does not inject
 * gets none. A release that changes only that file therefore renames nothing, and a tab that is open would never load
 * it, because the app takes the hashed entry files for "the build" (core/platform/fresh-build.ts). A new number changes
 * this chunk; the chunk's name stands in main-….js, and main's new name is a new build for every open tab.
 * It is also the value of `<html data-desk-kit>`, so the page says which kit it runs.
 */
const DESK_STYLES_VERSION = '1';

/**
 * The desk kit's behaviour: what a computer with a mouse gets on top of the app (styles/desk.scss holds the look).
 * A chunk of its own, started once by main.ts when index.html has marked such a device. Framework-free on purpose:
 * plain listeners on the document that read the markup the app already draws (a dialog is `.overlay > .sheet`, a menu
 * `.cm`), so no feature file knows about the kit and it can be switched off whole ("Klassiek" under Weergave).
 * Every behaviour asks `deskOn()` when its event arrives; without `<html data-desk>` nothing here does anything.
 */
export function startDeskKit(doc: Document): void {
  const root = doc.documentElement;
  if (root.hasAttribute('data-desk-kit')) return;
  root.setAttribute('data-desk-kit', DESK_STYLES_VERSION);
  installDeskScreen(doc);
  installDeskDialogs(doc);
  installDeskMenus(doc);
  installDeskTooltips(doc);
  installDeskKeys(doc);
  installDeskShell(doc);
}
