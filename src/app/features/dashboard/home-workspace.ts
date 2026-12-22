import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { AskErpField } from '../../shared/ask-erp';
import { Icon } from '../../shared/icon';
import { Segmented } from '../../shared/segmented';
import type { SegmentOption } from '../../shared/segmented';
import { addDaysIso, weekdayMon0 } from './agenda-days';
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
  imports: [AskErpField, Icon, RouterLink, Segmented],
  template: `
    <div class="studio-home-intro">
      <div class="studio-home-greeting">
        @if (dateActions()) {
          <button type="button" class="home-date-actions" aria-haspopup="dialog" [attr.aria-label]="date() + ', dashboardacties'" (click)="actions.emit()">
            {{ date() }} <app-icon name="chevron-down" [size]="14" />
          </button>
        } @else {
          <p>{{ date() }}</p>
        }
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
  readonly dateActions = input(false);
  readonly actions = output<void>();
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
      belowZeroFrom: cash.state === 'ready' ? cash.belowZeroFrom : null, today, startEur: cash.startEur,
    });
  });
}

@Component({
  selector: 'app-home-upcoming',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  template: `
    <section class="studio-home-upcoming" aria-labelledby="studio-home-upcoming-title">
      <header>
        <h2 id="studio-home-upcoming-title">Op de agenda</h2>
        <button class="wk-link" type="button" (click)="view.select('planning', true)">
          Planning <app-icon name="chevron-right" [size]="14" />
        </button>
      </header>
      @if (week()) {
        <nav class="studio-week" aria-label="Komende zeven dagen">
          @for (day of days(); track day.iso) {
            <a [routerLink]="[]" [queryParams]="{weergave: 'planning', agenda: 'maand', dag: day.iso}"
               [attr.aria-current]="$first ? 'date' : null" [attr.aria-label]="day.label" [title]="day.label">
              <span>{{ day.weekday }}</span><b>{{ day.number }}</b>
              <span class="studio-week__dots" aria-hidden="true">
                @for (marker of day.types; track marker) {
                  <i class="home-ag__key is-{{ marker }}"></i>
                }
              </span>
            </a>
          }
        </nav>
      }
      @if (entries().length) {
        <ul>
          @for (entry of entries(); track entry.key) {
            <li>
              <!-- The day in Planning, as the days above; the phone has its days on the Agenda page. -->
              <a class="studio-home-upcoming__go" [routerLink]="week() ? [] : '/dashboard/agenda'"
                 [queryParams]="week() ? {weergave: 'planning', agenda: 'maand', dag: entry.date} : {dag: entry.date}">
                <span class="studio-home-upcoming__date">{{ entry.date === data.today() ? 'Vandaag' : date(entry.date) }}</span>
                <span class="studio-home-upcoming__entry"><strong>{{ entry.title }}</strong>
                  @if (entry.atTime) { <small>{{ entry.atTime.slice(0, 5) }}</small> }
                </span>
              </a>
            </li>
          }
        </ul>
      } @else if (data.planner.error()) {
        <p>Afspraken konden niet laden.</p>
      } @else if (!data.planner.loaded()) {
        <p role="status">Afspraken laden…</p>
      } @else {
        <p>Geen afspraken in de komende zeven dagen.</p>
      }
    </section>
  `,
  styles: `
    li { position: relative; }
    .studio-home-upcoming__go { display: flex; flex: 1; align-items: baseline; gap: 12px; min-width: 0; color: inherit; text-decoration: none; }
    /* The whole row is the link, its padding too. */
    .studio-home-upcoming__go::after { content: ''; position: absolute; inset: 0; }
    .studio-home-upcoming__go:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    @media (hover: hover) { .studio-home-upcoming__go:hover strong { text-decoration: underline; text-underline-offset: 3px; } }
  `,
})
export class HomeUpcoming {
  readonly data = inject(HomeData);
  readonly view = inject(HomeWorkspaceView);
  readonly week = input(false);
  readonly date = shortDate;
  readonly days = computed(() => {
    const agenda = this.data.agenda();
    return Array.from({ length: 7 }, (_, index) => {
      const iso = addDaysIso(this.data.today(), index);
      const types = agenda.markers(iso).types;
      const weekday = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'][weekdayMon0(iso)];
      const label = [shortDate(iso), ...types].join(' · ');
      return { iso, weekday, number: Number(iso.slice(-2)), types, label };
    });
  });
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
