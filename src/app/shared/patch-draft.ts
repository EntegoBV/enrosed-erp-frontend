import type { WritableSignal } from '@angular/core';

/**
 * Changes the draft of an open form as it is now. In a template `@if (paying(); as pay)` the name `pay` is the draft of
 * the last render: of two changes before the next one (a typed date that is taken over just as the next field gets its
 * first letter, on a busy computer) the second started from that old draft and undid the first without a word.
 */
export function patchDraft<T extends object>(draft: WritableSignal<T | null>, change: Partial<T>): void {
  draft.update((now) => now && { ...now, ...change });
}
