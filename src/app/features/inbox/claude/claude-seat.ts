import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ClaudeDesk, type ClaudePlace } from './claude-desk';
import { ClaudePanel } from './claude-panel';

/**
 * Where the panel may stand on a page (ai-ontwerp 5.5): `drawer` (the relation card's seat, beside the mail), `list`
 * (the list's seat: a narrow desk) or `float` (the open Duo's left or lower page, a sheet, a side sheet). Each page puts its seats in; the one matching ClaudeDesk.place() draws the panel, from its own lazy chunk.
 * `beside` false: the page has no drawer seat (a relation's own page), so the list's seat takes it.
 */
@Component({
  selector: 'app-claude-seat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ClaudePanel],
  host: { '[style.display]': "here() ? null : 'none'", '[class]': "'cq cq--' + where()" },
  template: `
    @if (here(); as place) {
      @if (place === 'sheet' && desk.tall()) { <div class="cq__scrim" aria-hidden="true" (click)="desk.close()"></div> }
      @defer (on immediate) { <app-claude-panel [place]="place" /> }
    }
  `,
})
export class ClaudeSeat {
  readonly where = input.required<'drawer' | 'list' | 'float'>();
  readonly beside = input(true);
  readonly desk = inject(ClaudeDesk);

  /** The place drawn here, or null. */
  readonly here = computed<ClaudePlace | null>(() => {
    if (!this.desk.open() || !this.desk.usable()) return null;
    const place = this.desk.place() === 'beside' && !this.beside() ? 'list' : this.desk.place();
    /* The open Duo's left page floats too: it stays above the wide writer and its dimmed panes. */
    const seat = place === 'beside' ? 'drawer' : place === 'list' ? 'list' : 'float';
    return seat === this.where() ? place : null;
  });
}
