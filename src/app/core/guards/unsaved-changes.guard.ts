import { CanDeactivateFn } from '@angular/router';

export interface HasUnsavedChanges {
  /** True to leave; a Promise lets the screen ask first (see confirmLeave in shared/ui.ts). */
  canDeactivate(): boolean | Promise<boolean>;
}

/**
 * Lets an editor own the precise decision for pending local work. A field hands over what is typed when it loses the
 * focus; the browser's Back and a middle click on a tab leave the focus where it is.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  return component.canDeactivate();
};
