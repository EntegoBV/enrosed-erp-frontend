import { AppearanceControl } from '../../shared/appearance-control';
import { APP_START } from '../../core/platform/app-manifest';
import { HostBridge } from '../../core/platform/host-bridge';
import { Workspace } from '../../core/platform/workspace';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DOCUMENT, Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { buildCode, buildIdOf } from '../../core/platform/fresh-build';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';
import { THEMES, Theme } from '../../core/platform/theme';
import { WorkQueue } from '../../core/api/work-queue';
import {
  NAV_DEVICE, NAV_GROUPS, NAV_WORKSPACES, groupCountKeys, meerItems, meerLabel, navItemIsNew,
} from '../../core/platform/nav-items';
import type { NavCountKey, NavGroup, NavItem } from '../../core/platform/nav-items';
import { MoreSearch } from './more-search';

@Component({
  selector: 'app-more-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, AppearanceControl, RouterLink, PageHeader, Icon],
  providers: [MoreSearch],
  styleUrl: './more-page.scss',
  template: `
    <app-page-header title="Meer" [subtitle]="'Aangemeld als ' + (auth.username() ?? '')" />

    <div class="content more-hub">
      <div class="more-search" role="search">
        <label for="more-query"><app-icon name="search" [size]="19"/><span class="sr-only">Zoek in het ERP</span></label>
        <input #query id="more-query" type="search" placeholder="Zoek in het ERP…" enterkeyhint="search"
               autocomplete="off" [value]="search.query()" (input)="changeQuery(query.value)" (keydown.escape)="clearQuery(query, $event)" (keydown)="navigateResults($event, query)" />
        @if (search.query()) {
          <button type="button" aria-label="Zoekterm wissen" (click)="clearQuery(query)"><app-icon name="close" [size]="16"/></button>
        }
        <button type="button" class="more-finder" title="Uitgebreid zoeken en vastmaken" aria-label="Uitgebreid zoeken en vastmaken"
                aria-haspopup="dialog" (click)="space.open.set(true)"><app-icon name="filter" [size]="17"/></button>
      </div>
      @if (search.query().trim()) {
        <section class="more-results" (keydown)="navigateResults($event, query)" aria-labelledby="more-results-label" [attr.aria-busy]="search.busy()">
          <div class="ios-section__head"><h2 id="more-results-label">Zoekresultaten</h2><span class="ios-section__trail" role="status">{{ search.results().length }}{{ search.hasMore() ? ' +' : '' }}</span></div>
          <div class="ios-group ios-group--icons">
            @for (result of search.results(); track result.url) {
              <a class="ios-cell" [routerLink]="searchUrl(result.url)">
                <span class="ios-tile ios-tile--soft tone-accent"><app-icon [name]="result.icon" [size]="17" /></span>
                <span class="ios-cell__body">
                  <span class="ios-cell__title">{{ result.label }}</span>
                  <span class="ios-cell__sub">{{ result.hint }}</span>
                </span>
                <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
              </a>
            }
          </div>
          @if (search.hasMore()) {
            <button type="button" class="ios-cell ios-cell--action" (click)="search.showMore()">Meer resultaten</button>
          }
          @if (search.busy()) {
            <p role="status">Zoeken…</p>
          } @else if (search.incomplete()) {
            <p role="status">Een deel van de gegevens kon niet laden. <button class="wk-link" type="button" (click)="search.load(true)">Opnieuw</button></p>
          } @else if (search.query().trim().length === 1) {
            <p>Typ minstens twee tekens om klanten, producten en orders te zoeken.</p>
          } @else if (!search.results().length) {
            <p role="status">Geen resultaten voor ‘{{ search.query().trim() }}’.</p>
          }
        </section>
      } @else {
      <div class="more-directory">
      <div class="more-index">
      @if (space.pins().length) {
        <nav class="more-pins" aria-label="Vastgemaakt">
          @for (pin of space.pins(); track pin.id) {
            <a [routerLink]="pin.link" [queryParams]="pin.query ?? null"><app-icon [name]="pin.icon" [size]="16"/>{{ pin.short ?? pin.label }}</a>
          }
        </nav>
      }
      <section class="ios-section" aria-labelledby="meer-snel">
        <div class="ios-section__head"><h2 id="meer-snel">Snel naar</h2></div>
        <nav class="ios-group ios-group--icons" aria-labelledby="meer-snel">
          @for (item of workspaces; track item.id) {
            <a class="ios-cell" [routerLink]="item.link">
              <span [class]="'ios-tile tone-' + item.tone"><app-icon [name]="item.icon" [size]="18" /></span>
              <span class="ios-cell__body">
                <span class="ios-cell__title">{{ item.label }}</span>
                <span class="ios-cell__sub">{{ item.hint }}</span>
              </span>
              @if (countOf(item.countKey); as n) { <span class="ios-count">{{ n }}</span> }
              <app-icon class="ios-cell__chev" name="chevron-right" [size]="18" />
            </a>
          }
        </nav>
      </section>

      <section class="ios-section more-domains" aria-labelledby="meer-werkruimtes">
        <div class="ios-section__head"><h2 id="meer-werkruimtes">Onderdelen</h2></div>
        <div class="ios-group ios-group--icons">
          @for (group of groups; track group.id) {
            <button type="button" class="ios-cell" [attr.aria-expanded]="activeGroup(group)"
                    [class.more-active]="activeGroup(group)" [class.more-selected]="group === selectedGroup()" (click)="pickGroup(group)">
              <span [class]="'ios-tile tone-' + group.tone"><app-icon [name]="group.meerIcon ?? group.icon" [size]="18" /></span>
              <span class="ios-cell__body"><span class="ios-cell__title">{{ group.label }}</span><span class="ios-cell__sub">{{ group.hint }}</span></span>
              @if (groupCount(group); as n) { <span class="ios-count" [attr.aria-label]="countLabel(group, n)">{{ n }}</span> }
              <app-icon class="ios-cell__chev" [name]="activeGroup(group) ? 'chevron-down' : 'chevron-right'" [size]="16" />
            </button>
            @if (activeGroup(group)) { <div class="more-inline"><ng-container *ngTemplateOutlet="details; context: { $implicit: group }" /></div> }
          }
        </div>
      </section>
      </div>

      <div class="more-detail">
        @if (selectedGroup(); as group) { <ng-container *ngTemplateOutlet="details; context: { $implicit: group }" /> }
      </div>

      <ng-template #details let-group>
        <section class="ios-section more-detail-items" [attr.aria-label]="group.label">
          <div class="ios-section__head"><h2>{{ group.label }}</h2></div>
          <nav class="ios-group ios-group--icons" [attr.aria-label]="group.label">
            @for (item of itemsOf(group); track item.id) {
              <a class="ios-cell" [routerLink]="item.link" [queryParams]="item.query ?? null">
                <span [class]="'ios-tile ios-tile--soft tone-' + group.tone"><app-icon [name]="item.icon" [size]="16" /></span>
                <span class="ios-cell__body"><span class="ios-cell__title">{{ titleOf(item) }}
                  @if (isNew(item)) { <span class="wk-pill tone-accent">nieuw</span> }</span>
                  @if (item.hint) { <span class="ios-cell__sub">{{ item.hint }}</span> }
                </span>
                @if (countOf(item.countKey); as n) { <span class="ios-count">{{ n }}</span> }
                <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
              </a>
            }
          </nav>
        </section>
      </ng-template>

      <div class="more-preferences">
      <section class="ios-section" aria-labelledby="meer-toestel">
        <div class="ios-section__head"><h2 id="meer-toestel">App op dit toestel</h2></div>
        <div class="ios-group ios-group--icons">
          @for (item of device; track item.id) {
            <a class="ios-cell" [routerLink]="item.link" [queryParams]="item.query ?? null">
              <span [class]="'ios-tile tone-' + item.tone"><app-icon [name]="item.icon" [size]="18" /></span>
              <span class="ios-cell__body">
                <span class="ios-cell__title">{{ titleOf(item) }}</span>
                <span class="ios-cell__sub">{{ item.hint }}</span>
              </span>
              <app-icon class="ios-cell__chev" name="chevron-right" [size]="18" />
            </a>
          }
          @if (!nativeHost) {
            <details class="more-apps">
              <summary class="ios-cell">
                <span class="ios-tile tone-accent"><app-icon name="plus" [size]="18" /></span>
                <span class="ios-cell__body"><span class="ios-cell__title">Zet op beginscherm</span></span>
                <app-icon name="chevron-down" [size]="16" />
              </summary>
              <p>Kies hieronder de app die je wilt toevoegen. Tik daarna in Safari op Delen en ‘Zet op beginscherm’. Laat ‘Open als webapp’ aan.</p>
              <nav aria-label="Afzonderlijke webapps">
                @for (app of shortcuts; track app.href) {
                  <a [href]="app.href"><img [src]="app.icon" width="28" height="28" alt="" />{{ app.name }}</a>
                }
              </nav>
            </details>
          }
          <!-- The accent colour, right here: the one setting you change on a whim. -->
          <app-appearance-control />
          <div class="more-theme">
            <div class="ios-cell">
              <span class="ios-tile tone-accent"><app-icon name="eye" [size]="18" /></span>
              <span class="ios-cell__body"><span class="ios-cell__title">Weergave</span></span>
              <span class="ios-cell__value">{{ currentThemeLabel() }}</span>
            </div>
            <div class="more-theme__row" role="radiogroup" aria-label="Kleurschema">
              @for (option of themes; track option.key) {
                <button class="more-theme__swatch" type="button" role="radio" [title]="option.label"
                        [class.more-theme__swatch--active]="theme.current() === option.key"
                        [attr.aria-checked]="theme.current() === option.key"
                        [style.--swatch]="option.swatch" (click)="theme.set(option.key)">
                  <span class="sr-only">{{ option.label }}</span>
                </button>
              }
            </div>
          </div>
        </div>
      </section>

      <section class="ios-section">
        <div class="ios-group">
          <button class="ios-cell ios-cell--danger" type="button" (click)="logout()">Afmelden</button>
        </div>
        <!-- The code after the name is the build this document runs (fresh-build.ts buildCode). In a browser tab and the home-screen app that is the app;
             in the native shell every tab is its own web view that loads on its own, so it is the Meer tab's build only (another tab may be older). -->
        <p class="ios-section__foot">Aangemeld als {{ auth.username() }}@if (build) { · {{ build }} }</p>
      </section>
      </div>
      </div>
      }
    </div>
  `,
})
export class MorePage {
  readonly space = inject(Workspace);
  readonly nativeHost = inject(HostBridge).present;
  // A full document navigation lets Safari discover the correct manifest before bootstrap.
  readonly shortcuts = [
    { name: 'ERP', href: APP_START.staff, icon: '/apple-touch-icon.png?v=2' },
    { name: 'Mail', href: APP_START.mail, icon: '/icons/mail-touch-180.png?v=2' },
    { name: 'Documenten', href: APP_START.documents, icon: '/icons/documents-180.png' },
    { name: 'Media', href: APP_START.media, icon: '/icons/media-180.png' },
  ];
  readonly search = inject(MoreSearch);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  readonly isNew = navItemIsNew;
  private readonly activeId = signal<NavGroup['id'] | null>(null);
  readonly auth = inject(Auth);
  /**
   * The running build of this document in a few characters ("D5NX-SZC5": the first four of the main script's and the
   * stylesheet's hash); '' in a development build. In the native shell: the Meer tab's web view only.
   */
  readonly build = buildCode(buildIdOf(Array.from(inject(DOCUMENT).querySelectorAll('script[src], link[rel="stylesheet"][href]'),
    (element) => element.getAttribute('src') ?? element.getAttribute('href'))));
  readonly theme = inject(Theme);
  readonly themes = THEMES;
  private readonly router = inject(Router);
  readonly work = inject(WorkQueue);

  /* The navigation table, shared with the desk sidebar. */
  readonly workspaces = NAV_WORKSPACES;
  readonly groups = NAV_GROUPS;
  readonly device = NAV_DEVICE;

  constructor() {
    /* Not forced: shares a request that is already under way. */
    void this.work.refresh();
    const params = this.route.snapshot.queryParamMap;
    this.search.query.set(params.get('q') ?? '');
    this.activeId.set(this.groups.find(group => group.id === params.get('groep'))?.id ?? null);
    void this.search.load();
  }

  /** A group's rows on Meer: everything except the phone's tab roots. */
  itemsOf(group: NavGroup): NavItem[] {
    return meerItems(group, this.auth.user()?.username ?? null);
  }

  titleOf(item: NavItem): string {
    return meerLabel(item);
  }

  selectedGroup(): NavGroup {
    return this.groups.find((group) => group.id === this.activeId()) ?? this.groups[0]!;
  }

  activeGroup(group: NavGroup): boolean {
    return this.activeId() === group.id;
  }

  pickGroup(group: NavGroup): void {
    this.activeId.update((id) => id === group.id ? null : group.id);
    this.remember();
  }

  searchUrl(url: string) {
    return this.router.parseUrl(url);
  }

  changeQuery(value: string): void {
    this.search.query.set(value);
    this.search.resetLimit();
    this.remember();
    void this.search.load();
  }

  // Keep the entry for Back without re-running navigation and resetting focus for each keystroke.
  private remember(): void {
    const url = this.router.createUrlTree([], { relativeTo: this.route, queryParamsHandling: 'merge',
      queryParams: { q: this.search.query().trim() || null, groep: this.activeId() } });
    this.location.replaceState(this.router.serializeUrl(url), '', this.location.getState());
  }

  navigateResults(event: KeyboardEvent, field: HTMLInputElement): void {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Escape' && event.target !== field) return this.clearQuery(field, event);
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    const links = Array.from(field.closest('.more-hub')!.querySelectorAll<HTMLAnchorElement>('.more-results a'));
    if (!links.length) return;
    if (event.key === 'Enter') {
      if (event.target === field) { event.preventDefault(); links[0]!.click(); }
      return;
    }
    const index = links.findIndex(link => link === event.target);
    if (index < 0 && event.target !== field) return;
    event.preventDefault();
    (links[index + (event.key === 'ArrowDown' ? 1 : -1)] ?? field).focus();
  }

  clearQuery(field: HTMLInputElement, event?: Event): void {
    if (!this.search.query()) return;
    event?.preventDefault();
    field.value = '';
    this.changeQuery('');
    field.focus();
  }

  /** A WorkQueue count by name; 0 hides the bubble. */
  countOf(key: NavCountKey | undefined): number {
    return key ? this.work[key]() : 0;
  }

  /** The count on a folded group: its rows' counts (Verkoop: the login requests). */
  groupCount(group: NavGroup): number {
    return groupCountKeys(group, 'meer').reduce((sum, key) => sum + this.countOf(key), 0);
  }

  countLabel(group: NavGroup, n: number): string {
    return group.id === 'verkoop' ? `${n} login-aanvragen wachten` : `${n} open`;
  }

  currentThemeLabel(): string {
    return THEMES.find((option) => option.key === this.theme.current())?.label ?? '';
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}
