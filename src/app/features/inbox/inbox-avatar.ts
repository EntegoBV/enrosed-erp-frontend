import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { InboxKind, InboxPartyType } from '../../core/api/inbox-api';
import { initials } from './inbox-model';
import { MailIcon } from './ui/mail-icon';

/** The eight calm identity hues of inbox-model.ts's identityStyle: a name without a hue from the server gets the same one. */
const IDENTITY_HUES = [162, 24, 284, 206, 338, 46, 122, 250];

function hueOf(name: string): number {
  const text = name.trim().toLocaleLowerCase('nl');
  let hash = 0;
  for (const char of text) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return IDENTITY_HUES[hash % IDENTITY_HUES.length];
}

/**
 * Who a chat is with, as a mark: initials on a soft tint of the relation's hue (round 9: design/reference SPEC-visual
 * 1.1 "Marks": fill hsl(hue 46% 90%), initials hsl(hue 50% 26%), weight 600). Round 9's server gives `initials` and `hue`
 * (decision 3); without them the name gives both, the same name always the same colour. A supplier is a rounded square;
 * automatic mail and our own system mail get a neutral mark with a glyph. Initials take the `name` size in a 52 mark,
 * `caption` in a 36 mark, `title` in a 96 mark (the reference's tokens on app-mail-app, with fallbacks elsewhere).
 */
@Component({
  selector: 'app-inbox-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MailIcon],
  host: {
    'aria-hidden': 'true',
    '[style.--ibx-av]': "size() + 'px'",
    '[style.--em-hue]': 'tint()',
    '[style.--ibx-av-fs]': 'letterSize()',
    '[class.is-square]': "party() === 'SUPPLIER'",
    '[class.is-plain]': 'plain()',
  },
  template: `@if (glyph(); as name) { <app-mail-icon [name]="name" [size]="glyphSize()" /> } @else { {{ letters() }} }`,
  styles: `
    :host { display: grid; flex: none; place-items: center; width: var(--ibx-av, 36px); height: var(--ibx-av, 36px); border-radius: 50%;
      background: hsl(var(--em-hue, 162) 46% 90%); color: hsl(var(--em-hue, 162) 50% 26%); font-size: var(--ibx-av-fs); font-weight: 600;
      line-height: 1; user-select: none; }
    :host(.is-square) { border-radius: 30%; }
    :host(.is-plain) { background: var(--em-c-neutral-soft, #ece7e1); color: var(--em-c-ink2, #4a423e); }
  `,
})
export class InboxAvatar {
  readonly name = input.required<string>();
  readonly party = input<InboxPartyType | null>(null);
  readonly kind = input<InboxKind>('CONVERSATION');
  readonly size = input(36);
  /** Round 9: the server's letters for the mark (decision 3); null: made from the name. */
  readonly initials = input<string | null>(null);
  /** Round 9: the server's hue (0-359) for the mark; null: one of eight, from the name. */
  readonly hue = input<number | null>(null);

  readonly plain = computed(() => this.kind() !== 'CONVERSATION');
  readonly glyph = computed<'bell' | 'settings' | null>(() => (this.kind() === 'NOTIFICATION' ? 'bell' : this.kind() === 'INTERNAL' ? 'settings' : null));
  readonly glyphSize = computed(() => Math.round(this.size() * 0.46));
  readonly letters = computed(() => this.initials()?.trim() || initials(this.name()));
  readonly tint = computed(() => {
    const hue = this.hue();
    return String(hue !== null && hue !== undefined && Number.isFinite(hue) ? Math.round(hue) : hueOf(this.name() ?? ''));
  });
  /** The initials' size: title in a card's 96 mark, name in a list's 52, caption in a header's 36 (with fallbacks outside the app). */
  readonly letterSize = computed(() => {
    const size = this.size();
    return size >= 80 ? 'var(--em-fs-title, 20px)' : size >= 44 ? 'var(--em-fs-name, 16px)' : size >= 30 ? 'var(--em-fs-caption, 12px)' : `${Math.round(size * 0.38)}px`;
  });
}
