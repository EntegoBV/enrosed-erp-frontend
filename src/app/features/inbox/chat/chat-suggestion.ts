import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ChatMessage } from '../../../core/api/chat-api';
import type { InboxAttachment, InboxTask } from '../../../core/api/inbox-api';
import { DesktopViewport } from '../../../core/platform/desktop-viewport';
import { Sheet } from '../../../shared/ui';
import { CrmSheetStyles } from '../crm-sheets';
import { MailErpReview } from '../data/mail-erp-review';
import type { MailSuggestion } from '../data/mail-suggestion';
import { rowTime } from '../inbox-model';
import { MailIcon } from '../ui/mail-icon';

/** Review only. The existing task editor owns all changes and always requires explicit confirmation. */
@Component({
  selector: 'app-chat-suggestion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, CrmSheetStyles, MailIcon, MailErpReview, RouterLink],
  host: { class: 'msh-host' },
  template: `
    <app-crm-sheet-styles />
    <app-sheet title="ERP-voorstel" [variant]="desktop.active() ? 'default' : 'ios'" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="msh">
        <section>
          <h3>{{ suggestion().label }}</h3>
          <p>{{ suggestion().reason }}</p>
          <div class="source">
            <b>{{ mail().ownSubject || mail().subject || 'Geen onderwerp' }}</b>
            <span>{{ mail().from.email }} · {{ when() }}</span>
          </div>
          @if (suggestion().reference || suggestion().amount) {
            <dl>
              @if (suggestion().reference; as ref) { <div><dt>Referentie in mail</dt><dd>{{ ref }}</dd></div> }
              @if (suggestion().amount; as amount) { <div><dt>Bedrag in tekst</dt><dd>{{ amount }}</dd></div> }
            </dl>
          }
          @for (file of files(); track file.id) {
            <button type="button" class="file" [disabled]="downloading() !== null" [attr.aria-label]="file.fileName + ' downloaden'"
                    (click)="save.emit(file)">
              <app-mail-icon name="clip" [size]="18" /><span>{{ file.fileName }}</span>
              <app-mail-icon [name]="downloading() === file.id ? 'clock' : 'download'" [size]="18" />
            </button>
          }
        </section>
        <app-mail-erp-review [mail]="mail()" [suggestion]="suggestion()" />
        @if (sale(); as doc) {
          <a [routerLink]="['/sales', doc.id]"><app-mail-icon name="quotes" [size]="20" />
            <span>Verkoopdocument {{ doc.number }}</span><app-mail-icon name="forward" [size]="16" />
          </a>
        }
        @if (existing(); as task) {
          <p class="task"><small>Openstaande taak</small>{{ task.title }}</p>
        }
      </div>
      <div foot class="msh-foot">
        <button class="mu-btn mu-btn--quiet" type="button" (click)="closed.emit()">Sluiten</button>
        <button class="mu-btn mu-btn--accent" type="button" aria-haspopup="dialog" (click)="prepare.emit()">
          <app-mail-icon name="task" [size]="18" />{{ existing() ? 'Taak bekijken' : 'Taak voorbereiden' }}
        </button>
      </div>
    </app-sheet>
  `,
  styles: `
    section, .task { display: grid; gap: 8px; overflow-wrap: anywhere; }
    h3, p, dl, dd { margin: 0; }
    h3 { font: 600 var(--em-fs-name)/1.3 var(--em-font); }
    p, .source, dl, .file, a { color: var(--em-c-ink2); font: 400 var(--em-fs-sub)/1.45 var(--em-font); }
    .source { display: grid; padding-top: 6px; }
    .source span, dt, small { color: var(--em-c-muted); font: 400 var(--em-fs-meta)/1.5 var(--em-font); }
    dl { display: flex; flex-wrap: wrap; gap: 8px 20px; }
    b, dd { font-weight: 600; color: var(--em-c-ink); }
    dd { font-variant-numeric: tabular-nums; }
    .file, a { display: flex; align-items: center; gap: 8px; border: 0; border-radius: var(--em-r-tint); padding: 8px 12px;
      background: var(--em-c-tile-on-theirs); min-width: 0; min-height: 44px; cursor: pointer; color: var(--em-c-accent-deep);
      text-align: left; text-decoration: none; }
    .file span, a span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .file:disabled { opacity: .6; cursor: default; }
    :is(.file, a):is(:hover, :focus-visible) { box-shadow: inset 0 0 0 1px var(--em-c-accent); }
    .task { gap: 2px; padding: 10px 12px; background: var(--em-c-accent-soft); border-radius: var(--em-r-tint); }
    app-mail-erp-review { min-width: 0; }
    .msh-foot { flex-wrap: wrap; }
  `,
})
export class ChatSuggestion {
  readonly desktop = inject(DesktopViewport);
  readonly mail = input.required<ChatMessage>();
  readonly suggestion = input.required<MailSuggestion>();
  readonly sale = input.required<{ id: number; number: string } | null>();
  readonly downloading = input.required<number | null>();
  readonly existing = input<InboxTask>();
  readonly save = output<InboxAttachment>();
  readonly prepare = output<void>();
  readonly closed = output<void>();
  readonly when = computed(() => rowTime(this.mail().sentAt, Date.now()));
  // The TICA section presents its own PDF controls with the document import notice.
  readonly files = computed(() => this.suggestion().kind === 'tica' ? [] : (this.mail().attachments ?? []).filter(file => !file.inline));
}
