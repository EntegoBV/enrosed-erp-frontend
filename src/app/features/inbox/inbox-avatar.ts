import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '../../shared/icon';
import type { InboxKind, InboxPartyType } from '../../core/api/inbox-api';
import { identityStyle, initials } from './inbox-model';

/**
 * Who a chat is with, as a mark: initials on the name's own colour. A supplier is a rounded square, a customer,
 * prospect, contact or unknown person a circle; automatic mail and our own system mail get a grey glyph. The same
 * name always gets the same colour, so a company is recognised down a list before its name is read.
 */
@Component({
  selector: 'app-inbox-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: {
    'aria-hidden': 'true',
    '[style.--ibx-av]': "size() + 'px'",
    '[style.--ibx-av-bg]': 'colors().bg',
    '[style.--ibx-av-ink]': 'colors().ink',
    '[class.is-square]': "party() === 'SUPPLIER'",
    '[class.is-plain]': 'plain()',
  },
  template: `@if (glyph(); as name) { <app-icon [name]="name" [size]="glyphSize()" /> } @else { {{ letters() }} }`,
  styles: `
    :host { display: grid; flex: none; place-items: center; width: var(--ibx-av, 36px); height: var(--ibx-av, 36px); border-radius: 50%;
      background: var(--ibx-av-bg); color: var(--ibx-av-ink); font-size: calc(var(--ibx-av, 36px) * .36); font-weight: 750;
      letter-spacing: .01em; line-height: 1; user-select: none; }
    :host(.is-square) { border-radius: 30%; }
    :host(.is-plain) { background: color-mix(in srgb, var(--ink) 6%, var(--surface)); color: var(--muted); }
  `,
})
export class InboxAvatar {
  readonly name = input.required<string>();
  readonly party = input<InboxPartyType | null>(null);
  readonly kind = input<InboxKind>('CONVERSATION');
  readonly size = input(36);

  readonly plain = computed(() => this.kind() !== 'CONVERSATION');
  readonly glyph = computed(() => (this.kind() === 'NOTIFICATION' ? 'bell' : this.kind() === 'INTERNAL' ? 'settings' : null));
  readonly glyphSize = computed(() => Math.round(this.size() * 0.5));
  readonly letters = computed(() => initials(this.name()));
  readonly colors = computed(() => {
    const style = identityStyle(this.name());
    return { bg: style['--ibx-av-bg'], ink: style['--ibx-av-ink'] };
  });
}
