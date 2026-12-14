import { salesNumber } from '../../shared/sales-number';
import { ChangeDetectionStrategy, Component, effect, inject, input, viewChild, ViewEncapsulation } from '@angular/core';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { NavHistory } from '../../core/platform/nav-history-service';
import { SalesDesk } from './sales-desk';
import { SalesEditor } from './sales-editor';
import { SalesView } from './sales-view';

/**
 * One route, the right screen for the room: a desk on a wide viewport,
 * the guided view and editor on a phone. The desk reads and edits in one
 * place, so both the view and the edit URL land on it there.
 *
 * Once the phone's view or editor has its document, the document's screen
 * (/sales/<id>) is named after what it is: back labels and the native stack
 * then read 'Verkoop › Offerte › ENR-2026-0031' with back 'Offerte', not
 * 'Order' on a quote (P33).
 */
@Component({
  selector: 'app-sales-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The hero reaches the shell's side inset. Keep its global styles in the lazy sales bundle.
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['./sales-duo.scss', './sales-workstation.scss', './sales-landscape.scss', './sales-portrait.scss'],
  imports: [SalesDesk, SalesEditor, SalesView],
  template: `
    @if (desktop.active()) {
      <app-sales-desk [id]="id()" />
    } @else if (mode() === 'edit') {
      <app-sales-editor [id]="id()" />
    } @else {
      <app-sales-view [id]="id()" />
    }
  `,
})
export class SalesScreen {
  readonly desktop = inject(DesktopViewport);
  readonly id = input<string>('');
  readonly mode = input<'view' | 'edit'>('view');

  private readonly desk = viewChild(SalesDesk);
  private readonly editor = viewChild(SalesEditor);
  private readonly readView = viewChild(SalesView);

  constructor() {
    const history = inject(NavHistory);
    effect(() => {
      const view = (this.editor() ?? this.readView())?.view();
      if (!view) return;
      /* Older orders carry no docType: they are quotes. */
      const type = view.order.docType;
      history.nameScreen('/sales/' + view.order.id, type === 'FACTUUR' ? 'Factuur' : type === 'CREDITNOTA' ? 'Creditnota' : 'Offerte');
    });
  }

  /** Every screen owns its pending work, including a split started from the read view. */
  workspaceRecord() {
    const order = this.desk()?.view()?.order;
    return order?.id ? { link: '/sales/' + order.id, label: order.number || salesNumber(order) + ' #' + order.id } : null;
  }

  canSuspend(): boolean {
    const desk = this.desk();
    return !!desk?.view() && !desk.dirty() && !desk.saving() && !desk.loadError();
  }

  canDeactivate(): boolean | Promise<boolean> {
    const open = this.desk() ?? this.editor() ?? this.readView();
    return open ? open.canDeactivate() : true;
  }
}
