import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { buildCode, buildIdOf } from '../../core/platform/fresh-build';
import { Icon } from '../../shared/icon';
import { matchesWords } from '../../shared/search-words';
import { PageHeader } from '../../shared/page-header';
import { THEMES, Theme } from '../../core/platform/theme';
import { WorkQueue } from '../../core/api/work-queue';
import {
  NAV_DEVICE, NAV_GROUPS, NAV_HOME, NAV_WORKSPACES, groupCountKeys, meerItems, meerLabel, navItemIsNew, navItemVisible,
} from '../../core/platform/nav-items';
import type { NavCountKey, NavGroup, NavItem } from '../../core/platform/nav-items';

/**
 * Meer: everything the phone's tab bar does not hold, as inset groups of
 * the workspace kit. The rows come from NAV_GROUPS, the table the desk
 * sidebar renders too, so the two never drift apart (tab roots excepted:
 * they are the tabs). On a desk between 680 and 1023 px (the rail's Meer)
 * the same page stands centred at 640 px.
 *
 * The header stays app-page-header (critique B2): the phone gets the large
 * title with "Aangemeld als …" as its caption and the glass bell, whose
 * sheet is never trapped under the tab bar; the desk gets the toolbar.
 */
@Component({
  selector: 'app-more-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeader, Icon],
  template: `
    <app-page-header title="Meer" subtitle="Alle onderdelen" />

    <div class="content more-content">
      <label class="more-finder">
        <app-icon name="search" [size]="19" />
        <input type="search" #searchBox data-page-search aria-label="Zoek een onderdeel" placeholder="Zoek een onderdeel"
               autocomplete="off" [value]="query()" (input)="query.set(searchBox.value)" />
      </label>
      @if (query().trim()) {
        <section class="ios-section more-results" aria-labelledby="meer-resultaten">
          <div class="ios-section__head"><h2 id="meer-resultaten" aria-live="polite">{{ results().length }} {{ results().length === 1 ? 'resultaat' : 'resultaten' }}</h2></div>
          @if (results().length) {
            <nav class="ios-group" aria-labelledby="meer-resultaten">
              @for (result of results(); track result.item.id) {
                <a class="ios-cell" [routerLink]="result.item.link" [queryParams]="result.item.query ?? null">
                  <app-icon class="more-result-icon" [name]="result.item.icon" [size]="18" />
                  <span class="ios-cell__body">
                    <span class="ios-cell__title">{{ titleOf(result.item) }}</span>
                    <span class="ios-cell__sub">{{ result.group }}</span>
                  </span>
                  @if (countOf(result.item.countKey); as n) { <span class="ios-count">{{ n }}</span> }
                  <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
                </a>
              }
            </nav>
          } @else {
            <button type="button" class="more-reset" (click)="query.set(''); searchBox.focus()">Toon alle onderdelen</button>
          }
        </section>
      } @else {
      <section class="ios-section more-doors" aria-labelledby="meer-snel">
        <div class="ios-section__head"><h2 id="meer-snel">Werkruimtes</h2></div>
        <nav class="more-doors__grid" aria-labelledby="meer-snel">
          @for (item of workspaces; track item.id) {
            <a class="more-door" [routerLink]="item.link" [class.more-door--mail]="item.id === 'mail'">
              <app-icon class="more-door__icon" [name]="item.icon" [size]="21" />
              @if (countOf(item.countKey); as n) { <span class="ios-count">{{ n }}</span> }
              <span class="more-door__name">{{ item.label }}</span>
              <app-icon class="more-door__arrow" name="arrow-out" [size]="14" />
            </a>
          }
        </nav>
      </section>

      <!-- One disclosure per domain, one open at a time: the menu stays one
           screen tall, and every drawer of the old settings page lives where
           you would look for it. Sidebar order (N27). -->
      <section class="ios-section more-departments" aria-labelledby="meer-werkruimtes">
        <div class="ios-section__head"><h2 id="meer-werkruimtes">Afdelingen</h2></div>
        <div class="ios-group ios-group--icons">
          @for (group of groups; track group.id) {
            <details class="ios-disclosure" name="meer-groepen">
              <summary>
                <span [class]="'ios-tile tone-' + group.tone"><app-icon [name]="group.meerIcon ?? group.icon" [size]="18" /></span>
                <span class="ios-cell__body">
                  <span class="ios-cell__title ios-cell__title--strong">{{ group.label }}</span>
                </span>
                @if (groupCount(group); as n) {
                  <span class="ios-count" [attr.aria-label]="countLabel(group, n)">{{ n }}</span>
                }
                <app-icon class="ios-cell__chev" name="chevron-right" [size]="18" />
              </summary>
              <div class="ios-disclosure__body">
                @for (item of itemsOf(group); track item.id) {
                  <a class="ios-cell" [routerLink]="item.link" [queryParams]="item.query ?? null">
                    <span [class]="'ios-tile ios-tile--sm ios-tile--soft tone-' + group.tone"><app-icon [name]="item.icon" [size]="15" /></span>
                    <span class="ios-cell__body">
                      <span class="ios-cell__title">{{ titleOf(item) }}
                        @if (isNew(item)) { <span class="wk-pill tone-accent">nieuw</span> }
                      </span>
                      <span class="ios-cell__sub">{{ item.hint }}</span>
                    </span>
                    @if (countOf(item.countKey); as n) { <span class="ios-count">{{ n }}</span> }
                    <app-icon class="ios-cell__chev" name="chevron-right" [size]="18" />
                  </a>
                }
              </div>
            </details>
          }
        </div>
      </section>

      <section class="ios-section more-device" aria-labelledby="meer-toestel">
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
          <!-- The accent colour, right here: the one setting you change on a whim. -->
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

      <section class="ios-section more-signout">
        <div class="ios-group">
          <button class="ios-cell ios-cell--danger" type="button" (click)="logout()">Afmelden</button>
        </div>
        <!-- The code after the name is the build this document runs (fresh-build.ts buildCode). In a browser tab and the home-screen app that is the app;
             in the native shell every tab is its own web view that loads on its own, so it is the Meer tab's build only (another tab may be older). -->
        <p class="ios-section__foot">Aangemeld als {{ auth.username() }}@if (build) { · {{ build }} }</p>
      </section>
      }
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .more-content {
      --ios-inset: 0px;
      display: grid;
      min-width: 0;
      width: 100%;
      max-width: 1040px;
      align-content: start;
      gap: 20px;
      padding-inline: 16px;
      margin-inline: auto;
    }
    .more-content .ios-section { min-width: 0; margin: 0; }
    .more-content .ios-section__head { margin: 0 0 8px; padding: 0; }
    .more-content .ios-section__head h2 { color: var(--ink-2); font-size: 14px; font-weight: 680; line-height: 1.35; letter-spacing: 0; text-transform: none; }
    .more-content .ios-group { margin: 0; border: 1px solid var(--line); border-radius: 12px; box-shadow: none; }
    .more-content .ios-cell, .more-content summary { min-height: 48px; }
    .more-content .ios-tile { color: var(--rose-dark); background: var(--rose-soft); border-radius: 8px; }
    .more-finder {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      min-height: 48px;
      padding: 0 14px;
      border: 1px solid var(--line-strong);
      border-radius: 10px;
      background: var(--surface);
      color: var(--muted);
    }
    .more-finder:focus-within { outline: 2px solid var(--rose); outline-offset: 1px; }
    .more-finder input { width: 100%; min-width: 0; padding: 8px 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: inherit; font-size: 16px; }
    .more-doors__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .more-door {
      display: grid;
      grid-template-columns: 1fr auto;
      grid-template-rows: auto 1fr;
      align-items: center;
      gap: 12px 4px;
      min-width: 0;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--surface);
      color: var(--ink);
      text-decoration: none;
    }
    .more-door--mail { border-color: var(--rose); background: var(--rose); color: #fff; }
    .more-door__icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; background: var(--surface-2); color: var(--rose-dark); }
    .more-door--mail .more-door__icon { background: rgb(255 255 255 / 15%); color: white; }
    .more-door__name { align-self: end; grid-column: 1; font-size: 14px; font-weight: 680; line-height: 1.25; overflow-wrap: anywhere; }
    .more-door__arrow { align-self: end; color: var(--muted); }
    .more-door--mail .more-door__arrow { color: #f0dfc0; }
    .more-door:is(:hover, :focus-visible) { border-color: var(--rose); box-shadow: 0 2px 6px rgb(70 38 46 / 12%); }
    .more-door:focus-visible { outline: 2px solid var(--rose); outline-offset: 2px; }
    .more-result-icon { margin-inline-end: 8px; color: var(--rose-dark); }
    .more-reset { min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--rose-dark); font: inherit; cursor: pointer; }
    @media (min-width: 680px) {
      .more-content { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); align-items: start; gap: 18px 22px; padding-inline: 24px; }
      .more-finder, .more-doors, .more-results { grid-column: 1 / -1; }
      .more-doors__grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .more-departments { grid-row: span 2; }
      .more-device, .more-signout { grid-column: 2; }
    }
    .ios-tile { flex: none; }
    .ios-cell__title .wk-pill { margin-left: 6px; }
    .ios-disclosure > summary .ios-count { margin-left: 4px; }
    .ios-disclosure > summary .ios-cell__chev { margin-left: 2px; }
    /* Every help line stays whole (no figure or word cut at 360): Meer is a menu, a third line is fine. */
    .ios-cell__sub { overflow: visible; text-overflow: clip; white-space: normal; overflow-wrap: anywhere; }
    .ios-cell__title { overflow: visible; white-space: normal; }
    .more-theme__row { display: flex; flex-wrap: wrap; padding: 0 8px 8px; }
    /* The wide phone: six 44 px swatches a hand's width apart, left under the cell text, not spread over 546 px. */
    @media (min-width: 600px) and (max-width: 1023.98px) and (hover: none) { .more-theme__row { justify-content: flex-start; gap: 8px; } }
    .more-theme__swatch { position: relative; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; cursor: pointer; }
    .more-theme__swatch::before { position: absolute; inset: 9px; content: ''; border-radius: 50%; background: var(--swatch); box-shadow: inset 0 0 0 1px rgb(0 0 0 / 12%); }
    .more-theme__swatch--active::before { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--swatch); }
    .more-theme__swatch--active::after { position: absolute; inset: 0; display: grid; place-items: center; content: '✓'; color: #fff; font-size: 13px; font-weight: 750; }
    .more-theme__swatch:focus-visible { outline: 3px solid color-mix(in srgb, var(--rose) 55%, transparent); outline-offset: -2px; }
    :is(a, summary, button).ios-cell:focus-visible, .ios-disclosure > summary:focus-visible { outline: 3px solid color-mix(in srgb, var(--rose) 55%, transparent); outline-offset: -3px; }
  `,
})
export class MorePage {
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

  readonly query = signal('');
  readonly results = computed(() => {
    const needle = this.query().trim().toLocaleLowerCase('nl');
    if (!needle) return [];
    const username = this.auth.user()?.username ?? null;
    const sections = [
      { label: 'Werkruimtes', items: [NAV_HOME, ...this.workspaces] },
      ...this.groups,
      { label: 'App op dit toestel', items: this.device },
    ];
    return sections.flatMap(group => group.items
      .filter(item => navItemVisible(item, username)
        && matchesWords([item.label, item.short, item.meerLabel, group.label, item.hint].filter(Boolean).join(' ').toLocaleLowerCase('nl'), needle))
      .map(item => ({ item, group: group.label })));
  });

  constructor() {
    /* Not forced: shares a request that is already under way. */
    void this.work.refresh();
  }

  /** A group's rows on Meer: everything except the phone's tab roots. */
  itemsOf(group: NavGroup): NavItem[] {
    return meerItems(group, this.auth.user()?.username ?? null);
  }

  titleOf(item: NavItem): string {
    return meerLabel(item);
  }

  isNew(item: NavItem): boolean {
    return navItemIsNew(item);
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
