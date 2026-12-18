import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { shareSupported } from '../core/api/share';
import { DesktopViewport } from '../core/platform/desktop-viewport';

/**
 * "Delen" beside "Downloaden" in a sheet's foot. Desk: Downloaden is the main button and Delen sits next to it.
 * Phone: Delen is the main button and the second one reads only "Downloaden" (the sheet title names the document,
 * so three buttons fit on a folded Duo). Where files of `type` can't be shared (or inside the old ENROSED ERP),
 * only the download button shows, as before.
 */
@Component({
  selector: 'app-share-buttons',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!canShare()) {
      <button class="btn btn--primary" type="button" [disabled]="disabled() || busy()" (click)="download.emit()">{{ downloadText() }}</button>
    } @else if (desk()) {
      <button class="btn" type="button" data-share [disabled]="disabled() || (busy() && !ready())" (click)="share.emit()">{{ shareText() }}</button>
      <button class="btn btn--primary" type="button" [disabled]="disabled() || busy()" (click)="download.emit()">{{ downloadText() }}</button>
    } @else {
      <button class="btn" type="button" [disabled]="disabled() || busy()" (click)="download.emit()">{{ downloading() ? 'Maken…' : 'Downloaden' }}</button>
      <button class="btn btn--primary" type="button" data-share [disabled]="disabled() || (busy() && !ready())" (click)="share.emit()">{{ shareText() }}</button>
    }
  `,
  /* The buttons may shrink below their words' width; a phone's busy word is short ("Maken…"), so the three buttons of a
     folded Duo keep their size while the file is made. "Nu delen" stays on one line there (91 px wide), centred in its
     padding as "Downloaden" is. */
  styles: [':host { display: contents; } .btn { min-width: 0; white-space: normal; line-height: 1.2; } .btn[data-share] { white-space: nowrap; }'],
})
export class ShareButtons {
  private readonly viewport = inject(DesktopViewport);

  /** The file type, for the share check (application/pdf, text/csv, application/zip…). */
  readonly type = input('application/pdf');
  /** The desk's download label, e.g. "Factuur downloaden". */
  readonly downloadLabel = input('Downloaden');
  /** What a busy button reads, e.g. "PDF maken…". */
  readonly busyText = input('Bezig…');
  /** The file is being made for Delen. */
  readonly sharing = input(false);
  /** The file is being made for Downloaden. */
  readonly downloading = input(false);
  /** Made and waiting for the second tap: the share button reads "Nu delen". */
  readonly ready = input(false);
  readonly disabled = input(false);

  readonly share = output<void>();
  readonly download = output<void>();

  readonly desk = this.viewport.active;
  readonly canShare = computed(() => shareSupported(this.type()));
  readonly busy = computed(() => this.sharing() || this.downloading());
  readonly shareText = computed(() => (this.ready() ? 'Nu delen' : this.sharing() ? (this.desk() ? this.busyText() : 'Maken…') : 'Delen'));
  readonly downloadText = computed(() => (this.downloading() ? this.busyText() : this.downloadLabel()));
}
