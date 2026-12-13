import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import type { ChatKey } from '../../../core/api/chat-api';
import { DesktopViewport } from '../../../core/platform/desktop-viewport';
import { formatBytes } from '../../../shared/format-bytes';
import { Sheet } from '../../../shared/ui';
import { CrmSheetStyles } from '../crm-sheets';
import { fileDay, fileKind, MailSearchApi, type FileKind, type FoundFile } from '../data/search-api';
import { MailIcon } from '../ui/mail-icon';

/** Scoped to one conversation. The inbox's own search, scroll position and filters stay untouched. */
@Component({
  selector: 'app-chat-files',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, CrmSheetStyles, MailIcon],
  host: { class: 'msh-host' },
  template: `
    <app-crm-sheet-styles />
    <app-sheet title="Bijlagen in chat" [variant]="desktop.active() ? 'default' : 'ios'" [backdropCloses]="true" (closed)="closed.emit()">
      <div body class="msh">
        <div class="filters">
          <div class="summary">
            <b>{{ name() }}</b>
            @if (filtered()) {
              <button type="button" class="mu-btn mu-btn--quiet" (click)="clear()">Wis filters</button>
            }
          </div>
          <div class="mu-field">
            <app-mail-icon name="search" />
            <input #search type="search" inputmode="search" enterkeyhint="search" autocapitalize="off" autocomplete="off"
                   [attr.data-initial-focus]="desktop.active() ? '' : null" aria-label="Zoek in bijlagen" placeholder="Bestandsnaam, onderwerp of afzender"
                   [value]="query()" (input)="query.set(search.value)" (keydown.enter)="search.blur()" />
            @if (query()) {
              <button class="mu-disc" type="button" aria-label="Zoekterm wissen" (pointerdown)="$event.preventDefault()"
                      (click)="query.set(''); search.focus()"><app-mail-icon name="close" /></button>
            }
          </div>
          <div class="options">
            <select class="msh-input" aria-label="Bestandstype" [value]="kind()" (change)="kind.set($any($event.target).value)">
              <option value="">Alle typen</option>
              <option value="PDF">PDF</option>
              <option value="IMAGE">Afbeeldingen</option>
              <option value="DOC">Documenten</option>
              <option value="SHEET">Spreadsheets</option>
              <option value="OTHER">Overige</option>
            </select>
            <select class="msh-input" aria-label="Richting" [value]="direction()" (change)="direction.set($any($event.target).value)">
              <option value="">Alle berichten</option>
              <option value="IN">Ontvangen</option>
              <option value="OUT">Verzonden</option>
            </select>
          </div>
        </div>
        <div class="results" [attr.aria-busy]="busy()">
          @for (row of rows(); track row.file.id) {
            <div class="result">
              <button class="jump" type="button" [attr.title]="row.file.fileName" (click)="jump.emit(row.file)">
                <span class="mark" [class.pdf]="row.icon === 'pdf'"><app-mail-icon [name]="row.icon" [size]="22" /></span>
                <span class="description">
                  <b>{{ row.file.fileName }}</b>
                  @if (row.file.subject) { <span>{{ row.file.subject }}</span> }
                  <small>{{ row.meta }}</small>
                </span>
                <span class="mu-sr">In chat tonen</span><app-mail-icon name="forward" [size]="16" />
              </button>
              <button class="mu-disc" type="button" [disabled]="downloading() !== null" [attr.aria-label]="row.file.fileName + ' downloaden'"
                      title="Downloaden" (click)="save.emit(row.file)">
                <app-mail-icon [name]="downloading() === row.file.id ? 'clock' : 'download'" />
              </button>
            </div>
          }
          @if (short()) {
            <p role="status">Typ minstens twee tekens om te zoeken.</p>
          } @else if (busy()) {
            <p role="status">Bijlagen laden…</p>
          } @else if (failed()) {
            <p role="alert">Bijlagen laden is niet gelukt.</p>
            <button type="button" class="mu-btn" (click)="load()">Opnieuw proberen</button>
          } @else if (cursor()) {
            <button type="button" class="mu-btn" (click)="load()">Meer bijlagen</button>
          } @else if (!rows().length) {
            <p role="status">{{ filtered() ? 'Geen bijlagen gevonden met deze filters.' : 'Geen bijlagen in deze chat.' }}</p>
          }
        </div>
      </div>
    </app-sheet>
  `,
  styles: `
    .filters { display: grid; gap: 8px; min-width: 0; background: var(--em-c-surface); }
    .summary, .result, .jump { display: flex; align-items: center; min-width: 0; gap: 8px; }
    .summary { min-height: var(--em-sz-header-button); justify-content: space-between; }
    .summary b, .description > * { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .summary .mu-btn { flex: none; }
    .filters .mu-field { min-height: var(--em-sz-header-button); padding-right: 4px; }
    .options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .options select { cursor: pointer; }
    .results { min-width: 0; min-height: 84px; text-align: center; color: var(--em-c-muted); }
    .results p { font: 400 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
    .result + .result { border-top: 1px solid var(--em-c-hairline); }
    .jump { flex: 1; padding: 10px 4px; background: none; border: 0; border-radius: var(--em-r-tint);
      color: var(--em-c-muted); font: inherit; text-align: left; cursor: pointer; }
    .jump:hover, .jump:active { background: var(--em-c-hover); }
    .jump:focus-visible { outline: 2px solid var(--em-c-accent); outline-offset: -2px; }
    .mark { flex: none; display: grid; place-items: center; width: 36px; height: 40px;
      border-radius: var(--em-r-inner); background: var(--em-c-accent-soft); color: var(--em-c-accent-deep); }
    .mark.pdf { color: var(--em-c-danger); background: var(--em-c-tile-on-theirs); }
    .description { flex: 1; display: grid; gap: 2px; min-width: 0; }
    .description b { color: var(--em-c-ink); font: 600 var(--em-fs-sub)/var(--em-lh-sub) var(--em-font); }
    .description :is(span, small) { font: 400 var(--em-fs-meta)/var(--em-lh-meta) var(--em-font); }
  `,
})
export class ChatFiles {
  private readonly api = inject(MailSearchApi);
  readonly desktop = inject(DesktopViewport);
  readonly chatKey = input.required<ChatKey>();
  readonly name = input.required<string>();
  readonly downloading = input.required<number | null>();
  readonly jump = output<FoundFile>();
  readonly save = output<FoundFile>();
  readonly closed = output<void>();

  readonly query = signal('');
  readonly kind = signal<FileKind | ''>('');
  readonly direction = signal<'IN' | 'OUT' | ''>('');
  readonly short = computed(() => this.query().trim().length === 1);
  readonly filtered = computed(() => !!(this.query() || this.kind() || this.direction()));
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly cursor = signal<string | null>(null);
  private readonly found = signal<FoundFile[]>([]);
  readonly rows = computed(() => this.found().map(file => {
    const kind = fileKind(file);
    const icon = kind === 'PDF' ? 'pdf' : kind === 'IMAGE' ? 'image' : 'file';
    const meta = [file.direction === 'OUT' ? 'Verzonden' : 'Ontvangen', fileDay(file.at), formatBytes(file.sizeBytes)].filter(Boolean).join(' · ');
    return { file, icon, meta } as const;
  }));
  private readonly filters = computed(() => ({
    chat: this.chatKey(), q: this.query().trim(), kind: this.kind() || undefined, direction: this.direction() || undefined,
  }));
  private version = 0;

  constructor() {
    effect(onCleanup => {
      const filters = this.filters();
      this.found.set([]);
      this.cursor.set(null);
      this.failed.set(false);
      this.busy.set(!this.short());
      if (this.short()) return;
      const timer = setTimeout(() => void this.load(), filters.q ? 250 : 0);
      onCleanup(() => { clearTimeout(timer); this.version++; });
    });
  }

  clear(): void {
    this.query.set('');
    this.kind.set('');
    this.direction.set('');
  }

  async load(): Promise<void> {
    const version = ++this.version;
    const filters = this.filters();
    const cursor = this.cursor();
    this.busy.set(true);
    this.failed.set(false);
    try {
      const page = await this.api.files({ ...filters, cursor, limit: 30 });
      if (version !== this.version || filters !== this.filters()) return;
      const known = new Set(this.found().map(file => file.id));
      this.found.update(files => [...files, ...page.items.filter(file => file.chatKey === filters.chat && !known.has(file.id))]);
      this.cursor.set(page.nextCursor !== cursor ? page.nextCursor : null);
    } catch {
      if (version === this.version) this.failed.set(true);
    } finally {
      if (version === this.version) this.busy.set(false);
    }
  }
}
