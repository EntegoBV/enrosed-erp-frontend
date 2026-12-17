import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import type { ChatMessage } from '../../../core/api/chat-api';
import { messageOf } from '../../../core/api/errors';
import { InboxApi, type InboxAttachment } from '../../../core/api/inbox-api';
import { TicaApi, type TicaSettlement, type TicaSettlementPreview } from '../../../core/api/tica-api';
import { formatBytes } from '../../../shared/format-bytes';
import { ticaDate } from '../../tica/tica-format';
import { existingSettlements, TicaMailPreview } from '../../tica/tica-mail-review';
import { MailIcon } from '../ui/mail-icon';
import { formatEur } from '../../../shared/money';

const MAX_PDF_SIZE = 3 * 1024 * 1024;
const eur = { format: (value: number): string => formatEur(value) };

@Component({
  selector: 'app-mail-tica-review',
  imports: [MailIcon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (files().length) {
      <p>Kies de weekafrekening van TICA Brussel (pdf tot 3 MB). Bij het inlezen bewaart het ERP de pdf als brondocument.
         Je beslist later of je een concept opslaat.</p>
      @for (file of files(); track file.id) {
        <button type="button" class="tica-read" [disabled]="!!busy() || file.sizeBytes > limit"
                [attr.aria-label]="'Lees ' + file.fileName + ' in'" (click)="read(file)">
          <app-mail-icon name="pdf" [size]="22" />
          <span>{{ file.fileName }}<small>{{ size(file.sizeBytes) }}</small></span>
          <strong>{{ file.sizeBytes > limit ? 'Te groot' : 'Inlezen' }}</strong>
        </button>
      }
    } @else {
      <p>Er is geen geschikte pdf beschikbaar. Je kunt de afrekeningen in het ERP controleren.</p>
    }
    @if (busy(); as status) { <p role="status">{{ status }}</p> }
    @if (error(); as message) { <p role="alert">{{ message }}</p> }
    @if (preview(); as doc) {
      <section aria-label="Ingelezen creditnota" aria-live="polite">
        <b>{{ doc.location }} · {{ doc.reference }}</b>
        <span>{{ day(doc.periodFrom) }} – {{ day(doc.periodTo) }}</span>
        <span>Netto te ontvangen <strong>{{ money(doc.netReceivable) }}</strong></span>
        @if (matches(); as rows) {
          @if (rows.length) {
            <p>Dit document of creditnotanummer staat al in het ERP. Controleer de bestaande afrekening.</p>
            @for (row of rows; track row.id) {
              <a class="tica-existing" routerLink="/tica" [queryParams]="{ settlement: row.id }">
                <span>{{ row.reference }} · {{ money(row.netReceivable) }}
                  <small>{{ row.sourceKey ? 'Odoo · ' : '' }}{{ row.status === 'DRAFT' ? 'Concept' : row.status === 'PAID' ? 'Ontvangen' : 'Te ontvangen' }}</small>
                </span>
                <app-mail-icon name="forward" [size]="16" />
              </a>
            }
          } @else {
            <p>Controleer de periode en bedragen in het ERP. Er is nog geen afrekening opgeslagen.</p>
            <button type="button" class="tica-prefill" [disabled]="!!busy()" (click)="open()">Afrekening invullen</button>
          }
        } @else if (!busy()) {
          <button type="button" (click)="check(doc)">Opnieuw vergelijken</button>
        }
      </section>
    }
    <a class="tica-manual" routerLink="/tica" [queryParams]="{ tab: 'afrekeningen' }">Alle TICA-afrekeningen bekijken</a>
  `,
  styles: `
    :host { display: grid; gap: 10px; padding: 8px 16px 16px; color: var(--em-c-ink);
            font: var(--em-fs-sub)/1.45 var(--em-font); overflow-wrap: anywhere; }
    p { margin: 0; color: var(--em-c-ink2); }
    p[role="alert"] { color: var(--em-c-danger); }
    button, a { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 8px 12px;
      text-align: left; text-decoration: none; font: inherit; border: 0; border-radius: 14px; cursor: pointer;
      background: var(--em-c-surface); color: var(--em-c-accent-deep); }
    button:disabled { opacity: .63; cursor: default; }
    :is(button:enabled, a):hover { box-shadow: inset 0 0 0 1px var(--em-c-accent); }
    span { min-width: 0; flex: 1; }
    strong { flex: none; }
    small { display: block; color: var(--em-c-ink2); }
    section { display: grid; gap: 6px; padding: 12px; background: var(--em-c-accent-soft); border-radius: 16px; }
    section p { margin-block: 4px; }
    .tica-prefill { justify-content: center; color: var(--em-c-on-accent); font-weight: 600; background: var(--em-c-accent); }
    .tica-manual { justify-content: center; background: transparent; }
  `,
})
export class MailTicaReview {
  readonly mail = input.required<ChatMessage>();
  private readonly inbox = inject(InboxApi);
  private readonly tica = inject(TicaApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly auth = inject(Auth);
  private readonly owner = computed(() => {
    const user = this.auth.user();
    return user?.roles.includes('admin') ? user.username : null;
  });
  private readonly messageId = computed(() => this.mail().id);
  private request = 0;
  readonly files = computed(() => {
    const mail = this.mail();
    if (mail.direction !== 'IN' || !this.owner()) return [];
    return (mail.attachments ?? []).filter(file => !file.inline && Number.isSafeInteger(file.id) && file.id > 0
      && (/\.pdf$/i.test(file.fileName) || /^application\/pdf(?:;|$)/i.test(file.mimeType)));
  });
  readonly busy = signal('');
  readonly error = signal('');
  readonly preview = signal<TicaSettlementPreview | null>(null);
  readonly matches = signal<TicaSettlement[] | null>(null);
  readonly limit = MAX_PDF_SIZE;
  readonly day = ticaDate;
  readonly money = eur.format;
  readonly size = formatBytes;

  constructor() {
    effect(() => {
      this.messageId();
      this.owner();
      this.request++;
      this.busy.set('');
      this.error.set('');
      this.preview.set(null);
      this.matches.set(null);
    });
  }

  async read(file: InboxAttachment): Promise<void> {
    if (this.busy() || !this.files().includes(file) || file.sizeBytes > MAX_PDF_SIZE) return;
    const token = ++this.request;
    this.preview.set(null);
    this.matches.set(null);
    this.error.set('');
    this.busy.set('Pdf inlezen…');
    try {
      const blob = await this.inbox.attachment(file.id);
      if (!this.current(token)) return;
      const isPdf = blob.size <= MAX_PDF_SIZE && await blob.slice(0, 5).text() === '%PDF-';
      if (!this.current(token) || !this.files().some(item => item.id === file.id)) return;
      if (!isPdf) { this.error.set('Kies een geldige pdf van maximaal 3 MB.'); return; }
      const doc = await this.tica.previewSettlementDocument(new File([blob], file.fileName, { type: 'application/pdf' }));
      if (!this.current(token)) return;
      if (!doc?.reference?.trim() || !/^\/api\/tica\/settlements\/documents\/[a-z0-9-]+$/i.test(doc.sourceDocumentUrl ?? '')
        || !Number.isFinite(doc.netReceivable)) {
        this.error.set('Het ERP kon de creditnota niet volledig herkennen. Controleer de afrekeningen handmatig.');
        return;
      }
      this.preview.set(doc);
      await this.check(doc);
    } catch (failure) {
      if (this.current(token)) this.error.set(messageOf(failure, 'Inlezen mislukt. Controleer het bestand of open de afrekeningen.'));
    } finally { if (this.current(token)) this.busy.set(''); }
  }

  async check(doc: TicaSettlementPreview): Promise<void> {
    if (doc !== this.preview()) return;
    const token = ++this.request;
    this.error.set('');
    this.busy.set('Bestaande afrekeningen controleren…');
    try {
      const rows = await this.tica.settlements();
      if (this.current(token)) this.matches.set(existingSettlements(doc, rows));
    } catch (failure) {
      if (this.current(token)) this.error.set(messageOf(failure, 'Vergelijken met bestaande afrekeningen is mislukt.'));
    } finally { if (this.current(token)) this.busy.set(''); }
  }

  async open(): Promise<void> {
    const doc = this.preview();
    const owner = this.owner();
    if (!doc || !owner || this.busy() || this.matches()?.length !== 0) return;
    const token = ++this.request;
    this.busy.set('Afrekeningen openen…');
    try {
      const opened = await this.router.navigate(['/tica'], {
        queryParams: { tab: 'afrekeningen' }, info: new TicaMailPreview(doc, owner),
      });
      if (!opened && this.current(token)) this.error.set('De afrekening kon niet worden geopend.');
    } catch {
      if (this.current(token)) this.error.set('De afrekening kon niet worden geopend.');
    } finally { if (this.current(token)) this.busy.set(''); }
  }

  private current(token: number): boolean {
    return token === this.request && !this.destroy.destroyed;
  }
}
