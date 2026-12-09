import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import type { ChatMessage } from '../../core/api/chat-api';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { Sheet } from '../../shared/ui';
import { InboxBody } from './inbox-body';

/**
 * One mail whole, as its reader got it (round 8). The chat draws a mail the ERP sent with a document as a small card
 * (the document, its total, the PDF); "Toon volledige mail" opens the mail itself here, its page fitted to the sheet.
 */
@Component({
  selector: 'app-chat-reader-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, InboxBody],
  template: `
    <app-sheet [title]="mail().subject || 'Mail'" [variant]="desktop.active() ? 'default' : 'ios'" [wide]="true" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="crs"><app-inbox-body [message]="mail()" [fit]="false" /></div>
    </app-sheet>
  `,
  styles: `.crs { min-width: 0; padding: 2px 0 12px; }`,
})
export class ChatReaderSheet {
  readonly desktop = inject(DesktopViewport);
  readonly mail = input.required<ChatMessage>();
  readonly closed = output<void>();
}
