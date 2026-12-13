import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, effect, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MailLayout } from '../mail-layout';
import { MailStore, type MailPlace } from '../mail-store';
import { MailIcon } from './mail-icon';

/**
 * The places of the mail app (round 9, web-architecture 2.5; design/reference SPEC-visual 2.1, 2.27): one element that
 * the layout shapes (mail-frame.scss).
 * - A rail (desk, laptop, the open Duo held sideways, compact): the app's mark, then Chats, Relaties, Opvolgen and
 *   Offertes as 44 px buttons with a 22 px glyph, each with its name as tooltip; Instellingen (an amber dot while a
 *   mailbox must be connected again) and the way to the ERP at the foot. The open Duo puts ERP first, then the
 *   places, with the current conversation's jump and reply controls at the foot.
 * - A floating glass tab bar (the stack, at a place's root; the open Duo upright, at the list column's foot): the four
 *   places, a 24 px glyph over a micro word. Instellingen is then a row of the Chats header's menu.
 * "Nieuw bericht" is not here: it is the accent button in the list's header (decision 28). Gone inside the native host,
 * whose own tabs and bars do this (web-architecture 9.2).
 */
@Component({
  selector: 'app-mail-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [RouterLink, MailIcon, NgTemplateOutlet],
  template: `
    @let side = layout.landscapeRail();
    @let expanded = layout.expandedNav();
    <ng-template #preferences>
      @if (settings(); as place) {
        <a class="mn__item" [routerLink]="place.link" [class.is-on]="active() === 'settings'" [attr.aria-current]="active() === 'settings' ? 'page' : null"
           [attr.data-tip]="place.label" [attr.aria-label]="place.warn ? place.label + ', een mailbox moet opnieuw gekoppeld worden' : place.label">
          <span class="mn__glyph"><app-mail-icon [name]="place.icon" [size]="24" />@if (place.warn) { <span class="mn__dot" aria-hidden="true"></span> }</span>
          @if (side || expanded) { <span class="mn__label" aria-hidden="true">{{ place.label }}</span> }
        </a>
      }
    </ng-template>
    <nav class="mn" aria-label="Enrosed Mail">
      @if (layout.canExpandNav()) {
        <div class="mn-desk-top">
          @if (expanded) {
            <a class="mn-wordmark" routerLink="/mail" aria-label="ENROSED Mail">
              <app-mail-icon name="mail" [size]="17" /><span>ENROSED <b>Mail</b></span>
            </a>
          }
          <button type="button" class="mn-expand" [attr.aria-expanded]="expanded"
                  [attr.title]="expanded ? 'Zijbalk inklappen' : 'Zijbalk uitklappen'"
                  [attr.aria-label]="expanded ? 'Zijbalk inklappen' : 'Zijbalk uitklappen'" (click)="layout.toggleNav()">
            <svg class="mi" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>
          </button>
        </div>
        @if (expanded) {
          <button class="mn-new" aria-label="Nieuwe mail" title="Nieuwe mail (C)" type="button" [disabled]="!store.summary()?.mailboxes" (click)="store.compose()">
            <app-mail-icon name="compose" [size]="18" />Nieuwe mail
          </button>
        }
      } @else if (side) {
        <a class="mn__item mn__erp" routerLink="/dashboard" data-tip="Terug naar ERP" aria-label="Terug naar ERP">
          <span class="mn__glyph"><app-mail-icon name="erp" [size]="22" /></span>
          <span class="mn__label" aria-hidden="true">ERP</span>
        </a>
      } @else {
        <a class="mn__brand mu-press" routerLink="/mail" aria-label="Enrosed Mail, naar de chats"><app-mail-icon name="mail" [size]="22" /></a>
      }
      @if (active() === 'inbox' && !side && layout.inboxActions(); as tools) {
        <div class="mn__inbox-tools"><ng-container [ngTemplateOutlet]="tools" /></div>
      }
      <div class="mn__places">
        @for (place of main(); track place.id) {
          @if (place.id === 'inbox' && expanded && layout.desktopFolders(); as folders) {
            <ng-container [ngTemplateOutlet]="folders" />
          } @else {
          <a class="mn__item" [routerLink]="place.link" [class.is-on]="place.id === active()" [attr.aria-current]="place.id === active() ? 'page' : null"
             [attr.data-tip]="place.label" [attr.aria-label]="place.badge ? place.label + ', ' + place.badge : place.label">
            <span class="mn__glyph"><app-mail-icon [name]="place.icon" [size]="24" />
              @if (place.badge) { <span class="mn__count" aria-hidden="true">{{ place.badge > 99 ? '99+' : place.badge }}</span> }</span>
            <span class="mn__label" aria-hidden="true">{{ expanded && place.id === 'inbox' ? 'Postvak' : place.label }}</span>
          </a>
          }
        }
        @if (side) { <ng-container [ngTemplateOutlet]="preferences" /> }
      </div>
      @if (side) {
        <ng-container [ngTemplateOutlet]="layout.readerActions()" />
      } @else {
        <div class="mn__foot">
          <ng-container [ngTemplateOutlet]="preferences" />
          <a class="mn__item" routerLink="/dashboard" data-tip="Naar ERP" aria-label="Naar ERP">
            <span class="mn__glyph"><app-mail-icon name="erp" [size]="24" /></span>
            @if (expanded) { <span class="mn__label">Naar ERP</span> }
          </a>
        </div>
      }
    </nav>
  `,
})
export class MailNav {
  protected readonly layout = inject(MailLayout);
  readonly store = inject(MailStore);
  /** The place the address stands in. */
  readonly active = input<MailPlace['id']>('inbox');

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // The safe top of the rail depends on iOS, Safari and the keyboard. Use
    // the space it actually got, even in a standalone home-screen window.
    effect(onCleanup => {
      if (!this.layout.landscapeRail() || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => {
        if (entry) this.layout.railRoom.set(entry.contentRect.height >= 580);
      });
      observer.observe(host);
      onCleanup(() => {
        observer.disconnect();
        this.layout.railRoom.set(false);
      });
    });
  }

  private readonly places = computed(() => this.store.places());
  readonly main = computed(() => this.places().filter((place) => place.id !== 'settings'));
  readonly settings = computed(() => this.places().find((place) => place.id === 'settings') ?? null);
}
