import { forgetMailPreviews } from '../../core/platform/mail-preview-storage';
import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { InboxApi, type InboxSummary } from '../../core/api/inbox-api';
import { buildIdOf, buildCode, buildOfHtml, BUILD_FETCH_TIMEOUT_MS } from '../../core/platform/fresh-build';
import { MailIcon } from './ui/mail-icon';

@Component({
  selector:'app-mail-update-status',
  imports:[MailIcon],
  changeDetection:ChangeDetectionStrategy.OnPush,
  template:`
    <div class="status">
      <div>
        <span>{{ environment }} @if (code) { · {{ code }} }</span>
        <strong role="status">{{ state() }}</strong>
        @if (sync()) { <small>{{ sync() }}</small> }
        @if (changed()) { <small>Mail werkt de webversie bij zodra je werk veilig is.</small> }
      </div>
      <button type="button" class="mu-btn" (click)="check()" [disabled]="busy()" aria-label="Versie en mailboxstatus controleren">
        <app-mail-icon name="restore" [size]="17" />Controleer
      </button>
    </div>
    <div class="status">
      <div>
        <strong>Recent geopend</strong>
        <small>Deze browser bewaart maximaal zeven dagen versleutelde tekstfragmenten van de 30 laatst geopende gesprekken. Afmelden wist de kopieën.</small>
        @if (cleanup()) { <small role="status">{{ cleanup() }}</small> }
      </div>
      <button class="mu-btn" type="button" aria-label="Bewaarde mailfragmenten wissen" (click)="clearPreviews()">Wis cache</button>
    </div>`,
  styles:`
    :host {display:block;margin-top:8px}
    .status + .status { margin-top:10px; }
    .status {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 15px;
      background:var(--em-c-surface);border:1px solid var(--em-c-hairline);border-radius:var(--em-r-card);flex-wrap:wrap}
    .status > div {display:grid;gap:3px;flex:1 1 152px;min-width:0}
    strong {font:600 var(--em-fs-sub)/1.4 var(--em-font);color:var(--em-c-ink)}
    span,small {font:400 12px/1.45 var(--em-font);color:var(--em-c-muted);overflow-wrap:anywhere}
    button {min-height:44px;margin-left:auto;display:inline-flex;align-items:center;gap:5px;color:var(--em-c-accent-deep)}
  `
})
export class MailUpdateStatus {
  readonly cleanup = signal('');
  async clearPreviews(): Promise<void> {
    this.cleanup.set(await forgetMailPreviews() ? 'Lokale mailfragmenten gewist.' : 'Wissen is niet gelukt.');
  }
  private readonly document = inject(DOCUMENT);
  private readonly api = inject(InboxApi);
  private readonly destroy = inject(DestroyRef);
  readonly environment = environment.environmentLabel ?? 'Productie';
  private readonly running = buildIdOf(Array.from(this.document.querySelectorAll('script[src],link[rel=stylesheet][href]'),
      el => el.getAttribute('src') ?? el.getAttribute('href')));
  readonly code = buildCode(this.running);
  readonly busy = signal(false);
  readonly changed = signal(false);
  readonly state = signal('');
  readonly sync = signal('');
  private readonly cancel = new AbortController();

  constructor() {
    this.destroy.onDestroy(() => this.cancel.abort());
    void this.check();
  }

  // Fetch only the public manifest page. Existing FreshBuild safeguards decide
  // when a reload is safe for drafts, uploads, open tabs and pending requests.
  private async latest(): Promise<string | null> {
    if (!this.running) return null;
    const timeout = AbortSignal.timeout(BUILD_FETCH_TIMEOUT_MS);
    const response = await fetch(new URL('index.html',this.document.baseURI),{
      cache:'no-store',credentials:'omit',signal:AbortSignal.any([timeout,this.cancel.signal]),
    });
    if (!response.ok) return null;
    return buildOfHtml(await response.text())?.id ?? null;
  }

  private mailboxLine(summary: InboxSummary | null): string {
    if (!summary) return 'Mailboxstatus niet beschikbaar';
    if (!summary.mailboxes) return 'Geen gekoppelde mailboxen';
    if (summary.needsReconnect) return 'Controleer de verbinding bij Mailboxen';
    const date = Date.parse(summary.lastSyncAt ?? '');
    if (!Number.isFinite(date)) return 'Nog geen synchronisatie gemeld';
    return 'Laatste synchronisatie · ' + new Intl.DateTimeFormat('nl-BE',
      {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Brussels'}).format(date);
  }

  async check(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.state.set('Versie controleren…');
    this.changed.set(false);
    this.sync.set('');
    const [latest,summary] = await Promise.all([this.latest().catch(()=>null), this.api.summary().catch(()=>null)]);
    if (this.destroy.destroyed) return;
    this.changed.set(!!latest && latest !== this.running);
    this.state.set(!latest ? 'Versie niet te controleren' : this.changed() ? 'Update beschikbaar' : 'Webversie is actueel');
    this.sync.set(this.mailboxLine(summary));
    this.busy.set(false);
  }
}
