import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AuthImage } from '../../core/api/auth-image';
import type { SharedDrop, SharedFile, SharedItem } from '../../core/api/shared-files-api';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { MenuTrigger } from '../../shared/menu-trigger';
import { badgeText, extensionToneClass } from './files-collections';
import { SharedBoard, type SharedSend } from './files-shared-board';
import { FilesSharedItem } from './files-shared-item';
import { doneLine, fileCount, isPicture, lineTinted, rowLine, rowMeta, rowTitle, sharedWhen } from './files-shared-model';

/**
 * Gedeeld in Documenten & media (2026-12-18): what was shared into ENROSED, newest first, with the server's proposal
 * per document. On a desk the list stands in the middle and the item in the inspector; a click selects, a click on
 * the tinted line does it. On a phone the list looks like ERP · Live's: a tap on the row does line 2 (files at once
 * only when the server is sure), a long press gives the other choices; the open Duo held sideways shows the list on
 * the left page and the item on the right. Files dropped here (or picked) are shared with source WEB.
 */
@Component({
  selector: 'app-files-shared',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SharedBoard],
  imports: [NgTemplateOutlet, AuthImage, Icon, IosNav, MenuTrigger, FilesSharedItem],
  host: { class: 'sh', '[class.sh--desk]': 'desk()', '[class.sh--pages]': 'pages()' },
  template: `
    @let shown = panelItem();
    @if (desk()) {
      <div class="wk-page sh-desk">
        <header class="wk-toolbar">
          <div class="wk-toolbar__lead"><h1 class="wk-toolbar__title">Gedeeld</h1></div>
          <div class="wk-toolbar__tools">
            <button class="wk-btn wk-btn--primary" type="button" (click)="pick()"><app-icon name="plus" [size]="16" />Bestanden kiezen</button>
          </div>
        </header>
        <div class="wk-body wk-body--split sh-body" (dragenter)="dragIn($event)" (dragover)="dragOver($event)" (dragleave)="dragOut($event)" (drop)="dropped($event)">
          <div class="wk-pane sh-pane">
            <ng-container *ngTemplateOutlet="list" />
          </div>
          <aside class="wk-inspector sh-insp" aria-label="Gedeeld bestand">
            @if (shown) { <app-files-shared-item [item]="shown" layout="desk" /> }
            @else {
              <div class="wk-empty"><span class="wk-empty__icon"><app-icon name="share" [size]="22" /></span>
                <p class="wk-empty__title">Kies een bestand</p></div>
            }
          </aside>
          @if (dragging()) { <div class="wk-drop">Loslaten om te delen</div> }
        </div>
      </div>
    } @else {
      <div class="ios-page sh-phone">
        @if (screenItem(); as it) {
          <app-ios-nav [title]="it.kindLabel || 'Gedeeld'" [largeTitle]="false" backLabel="" backAriaLabel="Terug naar Gedeeld" (back)="back()" />
          <app-files-shared-item [item]="it" layout="phone" (filed)="back()" />
        } @else {
          <div class="sh-phone__list">
            <app-ios-nav title="Gedeeld" backLabel="" backAriaLabel="Terug naar Documenten en media" (back)="board.c.openHome()">
              <span trail><button class="ios-capsule ios-capsule--sm" type="button" (click)="pick()">Toevoegen</button></span>
            </app-ios-nav>
            <ng-container *ngTemplateOutlet="list" />
          </div>
          @if (pages()) {
            <div class="sh-phone__page">
              @if (shown) { <app-files-shared-item [item]="shown" layout="phone" /> }
            </div>
          }
        }
      </div>
    }

    <ng-template #list>
      @let now = clock();
      @if (!board.loaded()) {
        <p class="sh-quiet sh-pad">Laden…</p>
      } @else if (board.error() && !board.open().length) {
        <div class="sh-empty" role="alert">
          <p class="sh-empty__title">Gedeeld niet geladen</p>
          <p class="sh-quiet">{{ board.error() }}</p>
          <button class="sh-link" type="button" (click)="board.load()">Opnieuw proberen</button>
        </div>
      } @else {
        @if (board.bulkRun(); as run) {
          <p class="sh-bulk">Bewaren… {{ run.done }} van {{ run.total }}</p>
        } @else if (board.bulk().length >= 2) {
          <p class="sh-bulk">{{ board.bulk().length }} klaar · <button class="sh-link" type="button" (click)="board.saveAll()">Bewaar alle {{ board.bulk().length }}</button></p>
        }
        <div class="sh-rows" role="list" aria-label="Gedeeld">
          @for (send of board.sends(); track send.requestId) {
            <div class="sh-row sh-row--wait" role="listitem">
              @if (send.state === 'failed') {
                <span class="sh-row__thumb" aria-hidden="true"><span class="files-ext">{{ sendBadge(send) }}</span></span>
              } @else { <ng-container *ngTemplateOutlet="thumb; context: { $implicit: null }" /> }
              <span class="sh-row__body">
                <span class="sh-row__l1"><b class="sh-row__title">{{ board.sendLabel(send) }}</b></span>
                @if (send.state === 'sending') { <span class="sh-row__l2 sh-quiet"><span class="sh-spin" aria-hidden="true"></span>Gaat naar de server…</span> }
                @else {
                  <span class="sh-row__l2 sh-row__l2--wrap sh-quiet">{{ send.message }}</span>
                  <span class="sh-row__acts">@if (!send.final) { <button class="sh-link" type="button" (click)="board.resend(send)">Opnieuw</button> }
                    <button class="sh-link sh-link--quiet" type="button" (click)="board.dismissSend(send)">Weg</button></span>
                }
              </span>
            </div>
          }
          @for (drop of board.reading(); track drop.requestId) {
            <div class="sh-row sh-row--wait" role="listitem">
              <ng-container *ngTemplateOutlet="thumb; context: { $implicit: drop.files[0] }" />
              <span class="sh-row__body">
                <span class="sh-row__l1"><b class="sh-row__title">{{ dropLabel(drop) }}</b><span class="sh-row__meta">{{ when(drop.sharedAt, now) }}{{ drop.mine === false && drop.sharedBy ? ' · door ' + drop.sharedBy : '' }}</span></span>
                <span class="sh-row__l2 sh-quiet"><span class="sh-spin" aria-hidden="true"></span>wordt gelezen…</span>
              </span>
            </div>
          }
          @for (row of board.rows(); track row.item.id) {
            @let it = row.item;
            @if (row.flash) {
            <div class="sh-row sh-row--flash" role="listitem">
              <ng-container *ngTemplateOutlet="thumb; context: { $implicit: it.files[0] }" />
              <span class="sh-row__body">
                <span class="sh-row__l1"><b class="sh-row__title">{{ done(it) }}</b></span>
                <button class="sh-row__l2 sh-link" type="button" [disabled]="board.isBusy(it.id)" (click)="board.undo(it)">Terugzetten</button>
              </span>
            </div>
            } @else {
            <div class="sh-row" role="listitem" tabindex="0" [attr.aria-current]="it.id === shown?.id && (desk() || pages()) ? 'true' : null"
                 [class.is-busy]="board.isBusy(it.id)"
                 appMenuTrigger (menuTrigger)="board.rowMenu(it, $event)" (click)="rowClick(it)" (keydown.enter)="rowClick(it)">
              <ng-container *ngTemplateOutlet="thumb; context: { $implicit: it.files[0] }" />
              <span class="sh-row__body">
                <span class="sh-row__l1"><b class="sh-row__title">{{ title(it) }}</b><span class="sh-row__meta">{{ meta(it, now) }}</span></span>
                @if (desk()) {
                  <button class="sh-row__l2 sh-row__do" type="button" [class.is-plain]="!tinted(it)" [disabled]="board.isBusy(it.id)"
                          (click)="$event.stopPropagation(); board.tap(it)"><span class="sh-row__two">{{ line(it) }}</span></button>
                } @else {
                  <span class="sh-row__l2" [class.sh-row__l2--tint]="tinted(it)"><span class="sh-row__two">{{ board.isBusy(it.id) ? 'Bezig…' : line(it) }}</span></span>
                }
              </span>
            </div>
            }
          } @empty {
            @if (!board.reading().length && !board.sends().length) {
              <div class="sh-empty">
                <p class="sh-empty__title">Niets gedeeld</p>
                <p class="sh-quiet">{{ desk() ? 'Sleep bestanden hierheen of kies ze.' : 'Deel naar ERP · Live of Naar ENROSED.' }}</p>
              </div>
            }
          }
        </div>

        @if (board.recent().length) {
          <button class="sh-earlier" type="button" [attr.aria-expanded]="board.showRecent()" (click)="board.showRecent.set(!board.showRecent())">
            <span>Eerder</span><span class="sh-quiet">{{ board.recent().length }}</span>
            <app-icon [name]="board.showRecent() ? 'chevron-up' : 'chevron-down'" [size]="16" />
          </button>
          @if (board.showRecent()) {
            <div class="sh-rows sh-rows--done" role="list" aria-label="Eerder">
              @for (it of board.recent(); track it.id) {
                <div class="sh-row sh-row--done" role="listitem" tabindex="0" [attr.aria-current]="it.id === shown?.id && (desk() || pages()) ? 'true' : null"
                     appMenuTrigger (menuTrigger)="board.rowMenu(it, $event)" (click)="board.select(it, !desk() && !pages())" (keydown.enter)="board.select(it, !desk() && !pages())">
                  <ng-container *ngTemplateOutlet="thumb; context: { $implicit: it.files[0] }" />
                  <span class="sh-row__body">
                    <span class="sh-row__l1"><b class="sh-row__title">{{ title(it) }}</b><span class="sh-row__meta">{{ when(it.done?.at ?? it.sharedAt, now) }}</span></span>
                    <span class="sh-row__l2 sh-quiet"><span class="sh-row__two">{{ done(it) }}</span></span>
                  </span>
                </div>
              }
            </div>
          }
        }
      }
    </ng-template>

    <ng-template #thumb let-file>
      <span class="sh-row__thumb" aria-hidden="true">
        @if (file && picture(file)) { <img [appAuthSrc]="board.c.media.thumbnailUrl(file.assetId)" appAuthLazy alt="" draggable="false" /> }
        @else if (file) { <span class="files-ext" [class]="tone(file)">{{ badge(file) }}</span> }
        @else { <span class="sh-spin"></span> }
      </span>
    </ng-template>

    <input #chooser id="files-shared-upload" type="file" multiple hidden
           accept="application/pdf,image/jpeg,image/png,image/gif,image/webp,.pdf,.jpg,.jpeg,.png,.gif,.webp,.xlsx,.docx,.pptx,.csv,.txt"
           (change)="chosen($event)" />
  `,
  styles: `
    :host { display: contents; }
    .sh-desk .sh-body { --wk-inspector-w: 400px; }
    .sh-pane { padding: 8px 0 32px; }
    .sh-insp { overflow: auto; }
    .sh-rows { display: grid; }
    .sh-row { display: grid; grid-template-columns: 48px minmax(0, 1fr); align-items: center; gap: 12px; min-height: 64px; padding: 8px 20px;
      border-bottom: 1px solid var(--line); cursor: pointer; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; user-select: none; }
    @media (hover: hover) { .sh-row:hover { background: var(--surface-2); } }
    .sh-row[aria-current='true'] { background: var(--rose-soft, var(--surface-2)); }
    .sh-row.is-busy { opacity: .6; }
    .sh-row--wait, .sh-row--flash { cursor: default; }
    .sh-row--flash { background: var(--rose-soft, var(--surface-2)); }
    .sh-row--flash .sh-row__title { white-space: normal; overflow-wrap: anywhere; }
    .sh-row__thumb { display: grid; place-items: center; width: 48px; height: 48px; overflow: hidden; border-radius: 10px; background: var(--surface-2); }
    .sh-row__thumb img { width: 100%; height: 100%; object-fit: cover; }
    .sh-row__body { display: grid; gap: 2px; min-width: 0; }
    .sh-row__l1 { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    .sh-row__title { min-width: 0; overflow: hidden; font-size: 14.5px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
    .sh-row__meta { flex: none; margin-left: auto; color: var(--muted); font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sh-row__l2 { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; color: var(--ink-2); font-size: 13.5px; text-overflow: ellipsis; white-space: nowrap; }
    .sh-row__l2--tint { color: var(--rose-dark); font-weight: 650; }
    /* The server's line and the done line: a second line when the row is narrow (a folded Duo), two at most, then "…". */
    .sh-row__two { display: -webkit-box; min-width: 0; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: break-word; white-space: normal; }
    .sh-row__l2--wrap { overflow-wrap: anywhere; white-space: normal; }
    .sh-row__do { justify-self: start; max-width: 100%; padding: 2px 0; border: 0; background: none; color: var(--rose-dark); font: inherit; font-size: 13.5px; font-weight: 650; text-align: left; cursor: pointer; }
    @media (hover: hover) { .sh-row__do:hover:not(:disabled) { text-decoration: underline; text-underline-offset: 3px; } }
    .sh-row__do.is-plain { color: var(--ink-2); font-weight: 500; }
    .sh-row__acts { display: flex; gap: 16px; }
    .sh-quiet { color: var(--muted); font-size: 13px; }
    .sh-pad { padding: 16px 20px; }
    .sh-link { padding: 2px 0; border: 0; background: none; color: var(--rose-dark); font: inherit; font-weight: 650; cursor: pointer; }
    .sh-link--quiet { color: var(--muted); }
    .sh-bulk { margin: 0; padding: 10px 20px; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 13.5px; }
    .sh-earlier { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 48px; padding: 0 20px; border: 0; border-bottom: 1px solid var(--line); background: none; color: var(--ink-2); font: inherit; font-size: 14px; font-weight: 650; text-align: left; cursor: pointer; }
    .sh-earlier app-icon { margin-left: auto; color: var(--muted); }
    .sh-row--done .sh-row__title { font-weight: 600; color: var(--ink-2); }
    .sh-empty { display: grid; justify-items: center; gap: 4px; padding: 48px 24px; text-align: center; }
    .sh-empty__title { margin: 0; font-size: 16px; font-weight: 700; }
    .sh-empty p { margin: 0; }
    .sh-spin { flex: none; width: 14px; height: 14px; border: 2px solid var(--line-strong); border-top-color: var(--rose); border-radius: 50%; animation: sh-spin .8s linear infinite; }
    @keyframes sh-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .sh-spin { animation-duration: 2.4s; } }

    /* The phone: rows as an inset group, the row itself is the button. */
    .sh-phone .sh-rows { margin: 0 16px; overflow: hidden; border-radius: var(--ios-radius, 14px); background: var(--surface); }
    .sh-phone .sh-rows:empty { display: none; }
    .sh-phone .sh-row { min-height: 72px; padding: 10px 14px; }
    .sh-phone .sh-row:last-child { border-bottom: 0; }
    .sh-phone .sh-row:active { background: var(--surface-2); }
    .sh-phone .sh-row__title { font-size: 16px; }
    .sh-phone .sh-row__l2 { font-size: 15px; }
    .sh-phone .sh-bulk { margin: 0 16px 10px; padding: 0 4px; border: 0; font-size: 15px; }
    .sh-phone .sh-earlier { width: auto; margin: 16px 16px 8px; padding: 0 4px; border: 0; font-size: 15px; }
    .sh-phone .sh-rows--done { margin-bottom: 32px; }
    .sh-phone { padding-bottom: calc(var(--safe-b, 0px) + 24px); }

    /* The open Duo held sideways: the list on the left page, the item on the right. */
    :host(.sh--pages) .sh-phone { max-width: none; margin-inline: 0; display: grid; grid-template-columns: calc(var(--hinge-x) - var(--safe-l, 0px)) minmax(0, 1fr); align-items: start; }
    :host(.sh--pages) .sh-phone__list { min-width: 0; }
    :host(.sh--pages) .sh-phone__page { position: sticky; top: 0; max-height: 100dvh; min-width: 0; overflow: auto; padding-top: calc(var(--safe-t, 0px) + 56px); padding-right: var(--safe-r, 0px); }
    :host(.sh--pages) .sh-row[aria-current='true'] { background: var(--rose-soft, var(--surface-2)); }
  `,
})
export class FilesShared {
  readonly board = inject(SharedBoard);
  private readonly duo = inject(DuoCanvas);

  readonly desk = computed(() => this.board.c.desktop.active());
  /** The open Duo held sideways: two pages. */
  readonly pages = computed(() => !this.desk() && this.duo.pose() === 'side');
  readonly dragging = signal(false);
  private dragDepth = 0;
  /** The minute the rows say their times from. */
  readonly clock = signal(new Date());

  /** The item beside the list (desk inspector, right page): the one in the address, else the first open one. */
  readonly panelItem = computed<SharedItem | null>(() => this.board.selected() ?? this.board.open()[0] ?? null);
  /** The phone's item screen: only an item in the address, never on two pages. */
  readonly screenItem = computed<SharedItem | null>(() => (this.desk() || this.pages() ? null : this.board.selected()));

  constructor() {
    /* The menus, pickers and sheets this view opens are rendered by the page (FilesPage), above everything. */
    const tick = setInterval(() => this.clock.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  title(item: SharedItem): string { return rowTitle(item); }
  line(item: SharedItem): string { return rowLine(item); }
  tinted(item: SharedItem): boolean { return lineTinted(item); }
  meta(item: SharedItem, now: Date): string { return rowMeta(item, now); }
  when(iso: string, now: Date): string { return sharedWhen(iso, now); }
  done(item: SharedItem): string { return doneLine(item); }
  dropLabel(drop: SharedDrop): string { return fileCount(drop.files) || drop.files[0]?.name || 'Bestand'; }
  /** A share that did not go: its file's kind as on every other row ("PNG"), never a spinner. */
  sendBadge(send: SharedSend): string { return send.files.length > 1 ? `${send.files.length}` : badgeText({ name: send.files[0]?.name ?? '', originalFilename: send.files[0]?.name ?? '', contentType: send.files[0]?.type ?? '' }); }
  picture(file: SharedFile): boolean { return isPicture({ name: file.name, type: file.contentType, size: file.sizeBytes }); }
  badge(file: SharedFile): string { return badgeText({ name: file.name, originalFilename: file.name, contentType: file.contentType }); }
  tone(file: SharedFile): string { return extensionToneClass({ name: file.name, originalFilename: file.name, contentType: file.contentType }); }

  /** Desk and two pages: a click selects. Phone: the row does its line 2. */
  rowClick(item: SharedItem): void {
    if (this.desk() || this.pages()) this.board.select(item);
    else this.board.tap(item);
  }

  back(): void { this.board.select(null); }

  pick(): void { document.getElementById('files-shared-upload')?.click(); }

  chosen(event: Event): void {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    field.value = '';
    if (files.length) this.share(files);
  }

  /** New shares stand on top: the list goes there. */
  private share(files: File[]): void {
    void this.board.share(files);
    queueMicrotask(() => {
      if (this.desk()) document.querySelector('.sh-pane')?.scrollTo({ top: 0 });
      else window.scrollTo({ top: 0 });
    });
  }

  /* ---- files from the computer */
  dragIn(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragDepth++;
    this.dragging.set(true);
  }

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  dragOut(_event: DragEvent): void {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (!this.dragDepth) this.dragging.set(false);
  }

  dropped(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragDepth = 0;
    this.dragging.set(false);
    const files = [...(event.dataTransfer.files ?? [])];
    if (files.length) this.share(files);
  }
}
