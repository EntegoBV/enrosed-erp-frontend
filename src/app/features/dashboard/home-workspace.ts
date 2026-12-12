import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { AskErpField } from '../../shared/ask-erp';
import { Icon } from '../../shared/icon';
import { Segmented } from '../../shared/segmented';
import type { SegmentOption } from '../../shared/segmented';
import { addDaysIso } from './agenda-days';
import { HomeData } from './home-data';
import { briefing, firstName, greeting, overline, shortDate } from './home-figures';

const VIEWS: readonly SegmentOption[] = [
  { id: 'werkdag', label: 'Werkdag', icon: 'check' },
  { id: 'planning', label: 'Planning', icon: 'calendar' },
  { id: 'cijfers', label: 'Cijfers', icon: 'analytics' },
];

export class HomeWorkspaceView {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  readonly view = computed(() => {
    const params = this.params();
    if (params.has('agenda') || params.has('dag')) return 'planning';
    const value = params.get('weergave');
    return value === 'planning' || value === 'cijfers' ? value : 'werkdag';
  });

  select(view: string, focus = false): void {
    if (view === this.view()) return;
    void this.router.navigate([], {
      relativeTo: this.route, queryParamsHandling: 'merge', scroll: 'manual',
      queryParams: { weergave: view === 'werkdag' ? null : view, agenda: null, dag: null },
    }).then(changed => {
      if (changed && focus) requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('.studio-home-switch button[aria-selected="true"]')?.focus();
      });
    });
  }
}

@Component({
  selector: 'app-home-workspace',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AskErpField, RouterLink, Segmented],
  template: `
    <div class="studio-home-intro">
      <div class="studio-home-greeting">
        <p>{{ date() }}</p>
        <h2>{{ hello() }}</h2>
        @if (view.view() === 'werkdag') {
          <div class="studio-home-brief">
            @for (part of brief(); track $index) {
              @if (part.krap) {<a routerLink="/analyses/cash">{{ part.text }}</a>}@else if (part.strong) {<b>{{ part.text }}</b>}@else {<span>{{ part.text }}</span>}
            }
          </div>
        }
      </div>
      <app-ask-erp [variant]="variant()" />
      <app-segmented class="studio-home-switch" semantics="tabs" label="Dashboardweergave" [variant]="variant() === 'phone' ? 'ios' : 'desk'"
                     [options]="views" [value]="view.view()" (changed)="view.select($event)" />
    </div>
  `,
})
export class HomeWorkspace {
  private readonly data = inject(HomeData);
  private readonly auth = inject(Auth);
  readonly view = inject(HomeWorkspaceView);
  readonly views = VIEWS;
  readonly variant = input<'desk' | 'phone'>('desk');
  readonly date = computed(() => overline(this.data.today()));
  readonly hello = computed(() => {
    const name = firstName(this.auth.username());
    return `${greeting(this.data.hour())}${name ? ', ' + name : ''}`;
  });
  readonly brief = computed(() => {
    const t = this.data.tasks();
    const cash = this.data.cash();
    const today = this.data.today();
    const planner = this.data.planner;
    const ready = this.data.tasksReady();
    return briefing({
      count: t.count, complete: ready && t.complete, settled: ready && this.data.settled(), nowTime: this.data.nowTime(),
      agenda: planner.loaded() && !planner.error() ? 'ok' : planner.error() ? 'failed' : 'loading',
      events: planner.items().filter((item) => item.kind === 'EVENT' && item.onDate === today),
      tight: cash.state === 'ready' ? cash.tight : null,
      belowZeroFrom: cash.state === 'ready' ? cash.belowZeroFrom : null, today,
    });
  });
}

@Component({
  selector: 'app-home-upcoming',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <section class="studio-home-upcoming" aria-labelledby="studio-home-upcoming-title">
      <header>
        <h2 id="studio-home-upcoming-title">Op de agenda</h2>
        <button class="wk-link" type="button" (click)="view.select('planning', true)">
          Planning <app-icon name="chevron-right" [size]="14" />
        </button>
      </header>
      @if (entries().length) {
        <ul>
          @for (entry of entries(); track entry.key) {
            <li>
              <span class="studio-home-upcoming__date">{{ entry.date === data.today() ? 'Vandaag' : date(entry.date) }}</span>
              <span class="studio-home-upcoming__entry"><strong>{{ entry.title }}</strong>
                @if (entry.atTime) { <small>{{ entry.atTime }}</small> }
              </span>
            </li>
          }
        </ul>
      } @else if (data.planner.error()) {
        <p>Afspraken konden niet laden.</p>
      } @else if (!data.planner.loaded()) {
        <p role="status">Afspraken laden…</p>
      } @else {
        <p>Geen afspraken deze week.</p>
      }
    </section>
  `,
})
export class HomeUpcoming {
  readonly data = inject(HomeData);
  readonly view = inject(HomeWorkspaceView);
  readonly date = shortDate;
  readonly entries = computed(() => {
    const model = this.data.agenda();
    const today = this.data.today();
    return [...model.byDay.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .filter(([day]) => day >= today && day < addDaysIso(today, 7))
      .flatMap(([, entries]) => entries.filter((entry) => entry.type === 'afspraak' && !entry.past))
      .slice(0, 3);
  });
}
