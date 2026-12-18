import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AuthImage } from '../../core/api/auth-image';
import { saveBlob } from '../../core/api/download';
import { messageOf } from '../../core/api/errors';
import { MediaApi } from '../../core/api/media-api';
import type { SharedChoice, SharedFile, SharedItem } from '../../core/api/shared-files-api';
import { Ui } from '../../shared/ui';
import { badgeText, extensionToneClass } from './files-collections';
import { SharedBoard } from './files-shared-board';
import { canUndo, choicesOf, documentKindLabel, doneLine, isPicture, rowMeta, rowTitle, sharedDate } from './files-shared-model';

/**
 * One shared item, the same on every surface (the desk inspector, the phone's item screen, the right page of the open
 * Duo): the file large, its title, where it came from, the server's proposal as the one tinted line to tap, the quiet
 * reason, "als Packing list", the alternatives and "Ergens anders". A done item says where it went, with Terugzetten
 * while that can, or Opnieuw bekijken when it was not needed.
 */
@Component({
  selector: 'app-files-shared-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthImage],
  host: { class: 'sh-item', '[class.sh-item--phone]': "layout() === 'phone'" },
  template: `
    @let it = item();
    @let busy = board.isBusy(it.id);
    <div class="sh-item__preview" [class.sh-item__preview--doc]="!shownPicture()">
      @if (shownPicture(); as file) {
        <button class="sh-item__image" type="button" aria-label="Groot bekijken" (click)="openFile(file)">
          <img [appAuthSrc]="board.c.media.fileUrl(file.assetId, 'web')" appAuthSize="medium" [alt]="file.name" />
        </button>
      } @else if (pdfUrl(); as url) {
        <iframe class="sh-item__pdf" [src]="url" [title]="shown()?.name ?? 'Voorbeeld'"></iframe>
      } @else if (shown(); as file) {
        <span class="files-ext files-ext--lg" [class]="tone(file)">{{ badge(file) }}</span>
        <button class="sh-item__open" type="button" [disabled]="opening()" (click)="openFile(file)">{{ opening() ? 'Openen…' : 'Bekijken' }}</button>
      }
    </div>
    @if (it.files.length > 1) {
      <div class="sh-item__strip" role="list" aria-label="Bestanden">
        @for (file of it.files; track file.position; let i = $index) {
          <button class="sh-item__thumb" type="button" role="listitem" [attr.aria-pressed]="i === index()" [attr.aria-label]="file.name" (click)="index.set(i)">
            @if (picture(file)) { <img [appAuthSrc]="board.c.media.thumbnailUrl(file.assetId)" appAuthLazy alt="" draggable="false" /> }
            @else { <span class="files-ext" [class]="tone(file)">{{ badge(file) }}</span> }
          </button>
        }
      </div>
    }

    <div class="sh-item__head">
      <h2 class="sh-item__title">{{ title() }}</h2>
      <p class="sh-item__meta">{{ meta() }}</p>
      @if (facts(); as text) { <p class="sh-item__facts">{{ text }}</p> }
      @if (it.notes) { <p class="sh-item__note">{{ it.notes }}</p> }
      @if (it.unread) { <p class="sh-item__note">{{ it.unread }}</p> }
    </div>

    @if (it.state === 'DONE' || it.state === 'SET_ASIDE') {
      <div class="sh-item__done">
        <p class="sh-item__doneline">{{ done() }}</p>
        @if (undoable()) {
          <button class="sh-item__choice sh-item__choice--main" type="button" [disabled]="busy" (click)="board.undo(it)">
            <span class="sh-item__line">Terugzetten</span><small class="sh-item__why">tot {{ until() }}</small></button>
        }
        @if (it.state === 'SET_ASIDE') {
          <button class="sh-item__choice sh-item__choice--main" type="button" [disabled]="busy" (click)="board.reopen(it)">
            <span class="sh-item__line">Opnieuw bekijken</span></button>
        }
        <button class="sh-item__choice" type="button" (click)="board.inLibrary(it)"><span class="sh-item__line sh-item__line--plain">Bekijk in Bestanden</span></button>
      </div>
    } @else if (it.state === 'READING') {
      <p class="sh-item__note"><span class="sh-spin" aria-hidden="true"></span> Wordt gelezen…</p>
    } @else {
      <div class="sh-item__choices" role="group" aria-label="Waar het hoort">
        @for (choice of choices(); track choice.choice; let first = $first) {
          <button class="sh-item__choice" type="button" [class.sh-item__choice--main]="first" [disabled]="busy || !!board.bulkRun()"
                  (click)="pick(it, choice, $event)">
            <span class="sh-item__line" [class.sh-item__line--plain]="choice.action === 'CHOOSE' || (first && it.certainty === 'LOW')">{{ choice.line }}</span>
            @if (choice.why) { <small class="sh-item__why">{{ choice.why }}</small> }
          </button>
          @if (first && kindShown(choice)) {
            <button class="sh-item__kind" type="button" (click)="board.kindMenu(it, point($event))">als {{ kindLabel(choice) }}</button>
          }
        }
        <button class="sh-item__choice" type="button" [disabled]="busy" (click)="board.elsewhere(it, point($event))">
          <span class="sh-item__line sh-item__line--plain">Ergens anders</span></button>
        @if (it.proposal?.action !== 'ASIDE') {
          <button class="sh-item__choice" type="button" [disabled]="busy" (click)="board.setAside(it)">
            <span class="sh-item__line sh-item__line--quiet">Niet nodig</span></button>
        }
      </div>
    }
  `,
  styles: `
    :host { display: grid; align-content: start; gap: 14px; min-width: 0; padding: 16px 18px 24px; }
    .sh-item__preview { display: grid; place-items: center; gap: 10px; min-height: 160px; overflow: hidden; border-radius: 14px; background: var(--surface-2); }
    .sh-item__preview--doc { padding: 18px; }
    .sh-item__image { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; }
    .sh-item__image img { display: block; width: 100%; max-height: 420px; object-fit: contain; }
    .sh-item__pdf { width: 100%; height: min(62vh, 560px); border: 0; background: #fff; }
    .sh-item__open { min-height: 36px; padding: 0 16px; border: 0; border-radius: 999px; background: var(--rose); color: #fff; font: inherit; font-size: 14px; font-weight: 650; cursor: pointer; }
    .sh-item__strip { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
    .sh-item__thumb { flex: none; display: grid; place-items: center; width: 52px; height: 52px; padding: 0; overflow: hidden; border: 2px solid transparent; border-radius: 10px; background: var(--surface-2); cursor: pointer; }
    .sh-item__thumb[aria-pressed='true'] { border-color: var(--rose); }
    .sh-item__thumb img { width: 100%; height: 100%; object-fit: cover; }
    .sh-item__head { display: grid; gap: 3px; min-width: 0; }
    .sh-item__title { margin: 0; font-size: 18px; font-weight: 720; letter-spacing: -.01em; overflow-wrap: anywhere; }
    .sh-item__meta, .sh-item__facts { margin: 0; color: var(--muted); font-size: 13px; }
    .sh-item__facts { color: var(--ink-2); font-variant-numeric: tabular-nums; }
    .sh-item__note { display: flex; align-items: center; gap: 8px; margin: 2px 0 0; color: var(--muted); font-size: 13px; }
    .sh-item__choices, .sh-item__done { display: grid; gap: 6px; }
    .sh-item__choice { display: grid; align-content: center; gap: 2px; width: 100%; min-height: 48px; padding: 9px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--ink); font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
    @media (hover: hover) { .sh-item__choice:hover:not(:disabled) { border-color: var(--rose-line, var(--line-strong)); background: var(--rose-soft, var(--surface-2)); } }
    .sh-item__choice:active:not(:disabled) { background: var(--surface-2); }
    .sh-item__choice:disabled { opacity: .55; cursor: default; }
    .sh-item__choice--main { border-color: var(--rose-line, var(--line-strong)); background: var(--rose-soft, var(--surface)); }
    .sh-item__line { color: var(--rose-dark); font-size: 15px; font-weight: 680; overflow-wrap: anywhere; }
    .sh-item__line--plain { color: var(--ink); font-weight: 600; }
    .sh-item__line--quiet { color: var(--muted); font-weight: 600; }
    .sh-item__why { color: var(--muted); font-size: 12.5px; }
    .sh-item__kind { justify-self: start; margin: -2px 0 4px 14px; padding: 4px 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; font-weight: 600; text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; cursor: pointer; }
    .sh-item__doneline { margin: 0; color: var(--ink); font-size: 15px; font-weight: 650; }
    .sh-spin { flex: none; width: 14px; height: 14px; border: 2px solid var(--line-strong); border-top-color: var(--rose); border-radius: 50%; animation: sh-spin .8s linear infinite; }
    @keyframes sh-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .sh-spin { animation-duration: 2.4s; } }
    :host(.sh-item--phone) { padding: 8px 16px 32px; }
    :host(.sh-item--phone) .sh-item__choice { min-height: 52px; border-radius: var(--ios-radius, 14px); }
    :host(.sh-item--phone) .sh-item__line { font-size: 17px; }
  `,
})
export class FilesSharedItem {
  readonly board = inject(SharedBoard);
  private readonly media = inject(MediaApi);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly ui = inject(Ui);

  readonly item = input.required<SharedItem>();
  readonly layout = input<'desk' | 'phone'>('desk');
  /** A FILE choice was filed from the phone's item screen: the screen goes back to the list. */
  readonly filed = output<void>();

  readonly index = signal(0);
  readonly opening = signal(false);
  readonly pdfUrl = signal<SafeResourceUrl | null>(null);
  private objectUrl: string | null = null;
  private pdfFor: number | null = null;

  readonly title = computed(() => rowTitle(this.item()));
  readonly meta = computed(() => [this.item().kindLabel, rowMeta(this.item(), new Date())].filter(Boolean).join(' · '));
  readonly choices = computed(() => choicesOf(this.item()));
  readonly done = computed(() => doneLine(this.item()));
  readonly undoable = computed(() => canUndo(this.item(), new Date()));
  readonly until = computed(() => {
    const until = this.item().done?.undoUntil;
    return until ? sharedDate(until) : '';
  });
  readonly shown = computed<SharedFile | null>(() => {
    const files = this.item().files;
    return files[Math.min(this.index(), files.length - 1)] ?? null;
  });
  readonly shownPicture = computed(() => {
    const file = this.shown();
    return file && this.picture(file) ? file : null;
  });
  /** "PL-26118 · 12 dec 2026 · USD 16.901,00": what is printed, as printed. */
  readonly facts = computed(() => {
    const facts = this.item().facts;
    if (!facts) return '';
    return [facts.number, facts.date ? sharedDate(facts.date) || null : null, money(facts.total, facts.currency)].filter(Boolean).join(' · ');
  });

  constructor() {
    /* Another item: its first file; a PDF shows in a frame on the desk (a phone opens the system viewer instead). */
    let lastId: number | null = null;
    effect(() => {
      const id = this.item().id;
      untracked(() => { if (lastId !== null && lastId !== id) this.index.set(0); lastId = id; });
    });
    effect(() => {
      const file = this.shown();
      const desk = this.layout() === 'desk';
      untracked(() => void this.preparePdf(file, desk));
    });
    inject(DestroyRef).onDestroy(() => this.dropPdf());
  }

  picture(file: SharedFile): boolean { return isPicture({ name: file.name, type: file.contentType, size: file.sizeBytes }); }
  badge(file: SharedFile): string { return badgeText({ name: file.name, originalFilename: file.name, contentType: file.contentType }); }
  tone(file: SharedFile): string { return extensionToneClass({ name: file.name, originalFilename: file.name, contentType: file.contentType }); }

  /** "als Packing list" only beside a container choice. */
  kindShown(choice: SharedChoice): boolean {
    return choice.action === 'FILE' && choice.target?.type === 'PURCHASE_ORDER';
  }

  /** The dossier's own word as it is: "als Packing list", "als Proforma (PI)". */
  kindLabel(choice: SharedChoice): string {
    return documentKindLabel(this.board.kindOf(this.item(), choice));
  }

  point(event: MouseEvent): { x: number; y: number } | null {
    const target = event.currentTarget as HTMLElement | null;
    if (!target) return null;
    const box = target.getBoundingClientRect();
    return { x: box.left + 16, y: box.bottom };
  }

  async pick(item: SharedItem, choice: SharedChoice, event: MouseEvent): Promise<void> {
    if (choice.action === 'FILE') {
      const done = await this.board.accept(item, choice.choice);
      if (done) this.filed.emit();
      return;
    }
    this.board.choose(item, choice, this.point(event));
  }

  async openFile(file: SharedFile): Promise<void> {
    if (this.opening()) return;
    this.opening.set(true);
    try {
      const blob = await this.media.download(file.assetId);
      saveBlob(new Blob([blob], { type: file.contentType || blob.type }), file.name);
    } catch (failure) {
      this.ui.toast(messageOf(failure, 'Openen lukte niet.'), 'err');
    } finally {
      this.opening.set(false);
    }
  }

  private async preparePdf(file: SharedFile | null, desk: boolean): Promise<void> {
    const isPdf = !!file && (file.contentType === 'application/pdf' || /\.pdf$/i.test(file.name));
    if (!file || !isPdf || !desk) { this.dropPdf(); return; }
    if (this.pdfFor === file.assetId) return;
    this.dropPdf();
    this.pdfFor = file.assetId;
    try {
      const blob = await this.media.download(file.assetId);
      if (this.pdfFor !== file.assetId) return;
      this.objectUrl = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      this.pdfUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.objectUrl));
    } catch { /* the badge and Bekijken stay */ }
  }

  private dropPdf(): void {
    this.pdfFor = null;
    this.pdfUrl.set(null);
    if (this.objectUrl) { URL.revokeObjectURL(this.objectUrl); this.objectUrl = null; }
  }

}

/** "USD 16.901,00", "€ 84,20": two decimals, as the server gives them. */
function money(total: string | null, currency: string | null): string | null {
  const value = total === null || total === '' ? NaN : Number(total);
  if (!Number.isFinite(value)) return null;
  const code = (currency || 'EUR').toUpperCase();
  try {
    return new Intl.NumberFormat('nl-BE', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${code} ${value.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}
