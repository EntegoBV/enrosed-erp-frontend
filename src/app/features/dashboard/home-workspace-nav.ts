import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-home-workspace-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  template: `
    <nav class="day-nav" aria-label="Dashboard">
      <div class="day-nav__views">
        @for (view of views; track view.id) {
          <a routerLink="/dashboard" [queryParams]="{ deel: view.id === 'werkdag' ? null : view.id, agenda: null, dag: null, alle: null }"
             queryParamsHandling="merge" [attr.aria-current]="active() === view.id ? 'page' : null">
            <app-icon [name]="view.icon" [size]="17" /><span>{{ view.title }}</span>
          </a>
        }
      </div>
      <a class="day-nav__mail" routerLink="/mail"><app-icon name="inbox" [size]="17" /><span>Mail</span></a>
    </nav>
  `,
})
export class HomeWorkspaceNav {
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  readonly views = [
    { id: 'werkdag', title: 'Werkdag', icon: 'list' },
    { id: 'agenda', title: 'Agenda', icon: 'calendar' },
    { id: 'cijfers', title: 'Cijfers', icon: 'analytics' },
  ] as const;

  readonly active = computed(() => {
    const params = this.params();
    // Existing links from the full-size agenda carry the selected month, task list or day.
    if (params.has('agenda') || params.has('dag')) return 'agenda';
    const view = params.get('deel');
    return view === 'agenda' || view === 'cijfers' ? view : 'werkdag';
  });
}
