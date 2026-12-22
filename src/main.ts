import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { readCommasInNumberFields } from './app/shared/number-text';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
readCommasInNumberFields(document);

/* The desk kit's behaviour (app/desk/desk-kit.ts) is a chunk of its own, fetched only on a computer with a mouse:
   index.html marks that device before the first paint, and a window can become one later (dragged to another screen). */
const deskDevice = typeof matchMedia === 'function' ? matchMedia('(min-width: 680px) and (hover: hover) and (pointer: fine)') : null;
const loadDeskKit = (): void => {
  const root = document.documentElement;
  if (!root.hasAttribute('data-desk-device')) return;
  void import('./app/desk/desk-kit').then((kit) => kit.startDeskKit(document)).catch(() => {
    /* The kit's script did not arrive (a dropped connection, a build file that is gone after a release). Nothing keeps
       data-desk right from here on, so the login page and the Mail app would be drawn with the kit's styles. The first
       guess is taken back for this page load; with data-desk-kit present, index.html leaves data-desk alone. */
    root.setAttribute('data-desk-kit', 'failed');
    root.removeAttribute('data-desk');
  });
};
loadDeskKit();
deskDevice?.addEventListener('change', loadDeskKit);
