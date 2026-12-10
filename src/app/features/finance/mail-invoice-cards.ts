import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import type { BankStatementLine } from '../../core/api/banking-api';
import type { MailInvoiceFile, MailInvoiceHit } from '../../core/api/mail-invoices-api';
import type { CompanyCost } from '../../core/api/models';
import { Icon } from '../../shared/icon';
import { Sheet } from '../../shared/ui';
import { FinanceState } from './finance-state';
import { InvoiceReadingState } from './invoice-reading-state';
import { MailInvoiceState } from './mail-invoice-state';
import type { MailBatchRow } from './mail-invoice-state';

const SHOWN = 3;

/** A hit as the card lists it, with the file it would use. */
interface ShownHit { key: string; hit: MailInvoiceHit; file: MailInvoiceFile }

/*
 * Factuur zoeken in je mail (2026-12-10). The search is a plain Gmail search; only reading a file is AI, and that line
 * carries the sparkle of Factuur lezen (shared/ai-fill-note.ts). Nothing here books: "Gebruiken" is a file dropped on
 * the transaction, "Toevoegen" a file dropped on the cost (or into the open cost sheet).
 */

/**
 * "Gevonden in je mail": up to three mails (afzender · onderwerp · dd/mm · bestand). At a transaction (`line`) the
 * best likely invoice is read while he looks at it and shows its total against the transaction; the others read on
 * "Lezen"; "Gebruiken" opens the cost prefilled with the file. On a cost (`cost`) "Toevoegen" attaches the file; in the
 * cost sheet (neither) "Toevoegen" hands the file to the sheet (`take`). Nothing found: one calm line.
 */
@Component({
  selector: 'app-mail-invoice-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.mi-host--desk]': 'state.desk()' },
  template: `
    @if (mail; as m) {
      @if (entry(); as s) {
        <section class="mi" aria-label="Gevonden in je mail" aria-live="polite">
          @if (s.status === 'searching') {
            <p class="mi__muted"><app-icon name="mail" [size]="14" /><span>Zoeken in je mail…</span></p>
          } @else if (s.status === 'failed') {
            <p class="mi__muted"><app-icon name="mail" [size]="14" /><span>{{ s.error }}</span><button class="wk-link" type="button" (click)="again()">Opnieuw</button></p>
          } @else if (!s.hits.length) {
            <p class="mi__muted"><app-icon name="mail" [size]="14" /><span>Niets gevonden in je mail · gezocht op {{ s.words.join(', ') }}</span>
              <button class="mi__close" type="button" aria-label="Sluiten" (click)="m.clear(searchKey())"><app-icon name="close" [size]="13" /></button></p>
            @if (line()) { <button class="wk-link mi__upload" type="button" [disabled]="disabled()" (click)="upload.emit()">Zelf opladen…</button> }
          } @else {
            <p class="mi__head"><app-icon name="mail" [size]="15" /><b>Gevonden in je mail</b>
              <button class="mi__close" type="button" aria-label="Sluiten" (click)="m.clear(searchKey())"><app-icon name="close" [size]="13" /></button></p>
            @for (row of shown(); track row.key) {
              @let f = m.fileEntry(row.hit, row.file);
              <div class="mi__hit">
                <span class="mi__text"><b>{{ m.who(row.hit) }}</b>@if (row.hit.subject) { · {{ row.hit.subject }} }</span>
                <small class="mi__meta">{{ m.sentDay(row.hit) }} ·
                  @for (file of row.hit.files; track file.partId; let last = $last) {
                    <button class="mi__file" type="button" [attr.aria-label]="'Bekijk ' + file.fileName" (click)="look(row.hit, file)">{{ file.fileName }}</button>@if (!last) {, }
                  }
                  @if (m.mailLink(row.hit); as link) { · <button class="mi__file" type="button" (click)="openMail(row.hit)">Mail openen</button> }
                </small>
                @if (f?.status === 'reading') {
                  <small class="mi__ai"><app-icon name="auto" [size]="13" />Factuur lezen…</small>
                } @else if (m.readText(f, line()); as read) {
                  <small class="mi__ai" [class.is-off]="!read.ok"><app-icon name="auto" [size]="13" />{{ read.text }}</small>
                } @else if (f?.error) {
                  <small class="mi__warn">{{ f!.error }}</small>
                }
                <span class="mi__acts">
                  <button class="wk-link" type="button" (click)="look(row.hit, row.file)"><app-icon name="eye" [size]="13" />Bekijken</button>
                  @if (f?.status === 'loading') {
                    <button class="wk-btn wk-btn--sm btn" type="button" disabled>Ophalen…</button>
                  } @else if (line(); as l) {
                    @if (!reading?.available() || f?.status === 'read' || (f?.status === 'failed' && !!f?.file) || f?.status === 'ready') {
                      <button class="wk-btn wk-btn--sm wk-btn--primary btn btn--primary" type="button" [disabled]="disabled() || f?.status === 'reading' || reading?.lineBusy() === l.id"
                              (click)="m.useForLine(l, row.hit, row.file)">{{ reading?.lineBusy() === l.id ? 'Lezen…' : 'Gebruiken' }}</button>
                    } @else if (f?.status !== 'reading') {
                      <button class="wk-link" type="button" [disabled]="disabled()" (click)="m.readHit(row.hit, row.file)"><app-icon name="auto" [size]="13" />Lezen</button>
                    }
                  } @else {
                    <button class="wk-btn wk-btn--sm btn" type="button" [disabled]="disabled() || state.uploading()" (click)="add(row)">Toevoegen</button>
                  }
                </span>
              </div>
            }
            @if (s.skipped) { <small class="mi__muted mi__skipped">{{ s.skipped === 1 ? '1 mailbox kon niet doorzocht worden' : s.skipped + ' mailboxen konden niet doorzocht worden' }}</small> }
          }
        </section>
      }
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .mi { display: grid; gap: 6px; margin: 0 0 14px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface, #fff);
      font-size: 12.5px; line-height: 1.45; color: var(--ink-2); }
    .mi__head, .mi__muted { display: flex; align-items: center; gap: 6px; margin: 0; min-width: 0; }
    .mi__head b { flex: 1; font-size: 13px; color: var(--ink); }
    .mi__muted { color: var(--muted); }
    .mi__muted span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .mi app-icon { flex: none; }
    .mi__close { display: inline-grid; place-items: center; flex: none; width: 24px; height: 24px; margin: -3px -5px -3px 0; border: 0; border-radius: 8px;
      background: none; color: var(--muted); cursor: pointer; }
    .mi__upload { justify-self: start; }
    .mi__hit { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px 10px; align-items: center; padding: 7px 0 0; border-top: 1px solid var(--line); }
    .mi__text { min-width: 0; overflow: hidden; color: var(--ink); text-overflow: ellipsis; white-space: nowrap; }
    .mi__meta, .mi__ai, .mi__warn { grid-column: 1; min-width: 0; font-size: 12px; overflow-wrap: anywhere; }
    .mi__meta { color: var(--muted); }
    .mi__ai { display: flex; align-items: center; gap: 4px; color: var(--rose-dark, var(--rose)); font-weight: 600; }
    .mi__ai app-icon { color: var(--rose, currentColor); }
    .mi__ai.is-off { color: var(--warn); }
    .mi__warn { color: var(--warn); }
    .mi__acts { grid-column: 2; grid-row: 1 / span 3; display: flex; align-items: center; gap: 8px; }
    .mi__skipped { display: block; }
    .mi__file { display: inline; padding: 0; border: 0; background: none; color: var(--accent, var(--ink)); font: inherit; text-decoration: underline;
      text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); text-underline-offset: 2px; cursor: pointer; overflow-wrap: anywhere; }
    :host(:not(.mi-host--desk)) .mi__hit { grid-template-columns: minmax(0, 1fr); }
    :host(:not(.mi-host--desk)) .mi__text { white-space: normal; }
    :host(:not(.mi-host--desk)) .mi__acts { grid-column: 1; grid-row: auto; padding-top: 4px; }
    :host(:not(.mi-host--desk)) .mi__acts .wk-link { min-height: 34px; font-size: 14px; }
  `,
})
export class MailInvoiceCard {
  readonly state = inject(FinanceState);
  readonly mail = inject(MailInvoiceState, { optional: true });
  readonly reading = inject(InvoiceReadingState, { optional: true });
  /** `line:{id}`, `cost:{id}` or `sheet`. */
  readonly searchKey = input.required<string>();
  /** A transaction: "Gebruiken" and the total against it. */
  readonly line = input<BankStatementLine | null>(null);
  /** A cost: "Toevoegen" attaches the file. */
  readonly cost = input<CompanyCost | null>(null);
  readonly disabled = input(false);
  /** The cost sheet: the fetched file for its queue. */
  readonly take = output<File>();
  /** "Zelf opladen…" when nothing was found at a transaction. */
  readonly upload = output<void>();

  readonly entry = computed(() => this.mail?.entry(this.searchKey()) ?? null);
  /** Up to three, the best likely invoice first. */
  readonly shown = computed<ShownHit[]>(() => {
    const mail = this.mail, hits = this.entry()?.hits ?? [];
    if (!mail) return [];
    const best = mail.bestHit(hits);
    return [...(best ? [best] : []), ...hits.filter((hit) => hit !== best)].slice(0, SHOWN)
      .map((hit) => ({ hit, file: mail.bestFile(hit) }))
      .filter((row): row is { hit: MailInvoiceHit; file: MailInvoiceFile } => !!row.file)
      .map((row) => ({ ...row, key: `${row.hit.mailboxId}:${row.hit.messageId}` }));
  });

  constructor() {
    /* A transaction on screen whose search is in (also one from "Facturen zoeken in mail"): its best invoice is read once. */
    effect(() => {
      const line = this.line(), entry = this.entry();
      if (line && entry?.status === 'done') untracked(() => this.mail?.readBestOf(line, entry));
    });
  }

  private readonly router = inject(Router);

  /** The file in the viewer; its main button is this place's own (Gebruiken / Toevoegen). */
  look(hit: MailInvoiceHit, file: MailInvoiceFile): void {
    const mail = this.mail, line = this.line();
    if (!mail) return;
    const act = line ? { label: 'Gebruiken', run: () => { mail.closePreview(); void mail.useForLine(line, hit, file); } }
      : { label: 'Toevoegen', run: () => { mail.closePreview(); void this.add({ hit, file, key: '' }); } };
    void mail.show(hit, file, this.disabled() ? null : act);
  }

  openMail(hit: MailInvoiceHit): void { openFoundMail(this.mail, this.router, hit); }

  again(): void {
    const entry = this.entry();
    if (entry) void this.mail?.search(entry.key, entry.words, entry.day);
  }

  async add(row: ShownHit): Promise<void> {
    const mail = this.mail, cost = this.cost();
    if (!mail) return;
    if (cost) { await mail.addToCost(cost, row.hit, row.file); return; }
    const file = await mail.fetch(row.hit, row.file);
    if (file) this.take.emit(file);
  }
}

/**
 * "Facturen zoeken in mail" (Transacties, Vraagt aandacht): one row per open outgoing transaction (or cost without a
 * document), searched one after another without AI; per row the best mail or "Niets gevonden". "Gebruiken" reads that
 * one file and opens its popup prefilled; "Toevoegen" attaches it to the cost. Never more than one row at a time.
 */
@Component({
  selector: 'app-mail-invoice-batch-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    @if (mail.batch(); as open) {
      <app-sheet variant="ios" title="Facturen zoeken in mail" closeLabel="Facturen zoeken in mail sluiten" [wide]="true" (closed)="mail.closeBatch()">
        <div body class="mb" role="list">
          <p class="fin-hint mb__lead">{{ open.kind === 'line' ? 'Open uitgaande transacties' : 'Kosten zonder factuur of bon' }} · zoekt in je mail, boekt niets</p>
          @for (row of open.rows; track row.id) {
            <div class="mb__row" role="listitem" [class.is-done]="row.status === 'done'">
              <span class="mb__text">
                <b>{{ row.title }}</b><small>{{ row.sub }}</small>
                <small class="mb__hit" [class.is-muted]="!row.hit">{{ hitText(row) }}</small>
                @if (row.hit && row.text) { <small class="mb__warn">{{ row.text }}</small> }
              </span>
              @if (row.status === 'done') { <span class="wk-pill tone-ok">{{ open.kind === 'line' ? 'Geboekt' : 'Toegevoegd' }}</span> }
              @else if (row.hit) {
                @if (row.file) { <button class="wk-link mb__look" type="button" (click)="look(row)">Bekijken</button> }
                <button [class]="state.desk() ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--sm ios-capsule--tinted'" type="button"
                        [disabled]="row.status === 'busy' || anyBusy()" (click)="mail.useRow(row.id)">{{ row.status === 'busy' ? 'Even…' : open.kind === 'line' ? 'Gebruiken' : 'Toevoegen' }}</button>
              }
            </div>
          } @empty { <p class="fin-hint">{{ open.kind === 'line' ? 'Geen open uitgaande transacties.' : 'Geen kosten zonder document met een naam.' }}</p> }
        </div>
        <div foot style="display:contents"><span class="spacer"></span><button class="btn" type="button" (click)="mail.closeBatch()">Sluiten</button></div>
      </app-sheet>
    }
  `,
  styles: `
    .mb { display: grid; }
    .mb__lead { margin: 0 0 4px; }
    .mb__row { display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 8px 0; border-bottom: 1px solid var(--line); }
    .mb__row:last-child { border-bottom: 0; }
    .mb__text { display: grid; flex: 1; min-width: 0; gap: 1px; font-size: 13.5px; }
    .mb__text b { overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    .mb__text small { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
    .mb__text small.mb__hit { color: var(--ink-2); }
    .mb__text small.mb__hit.is-muted { color: var(--muted); }
    .mb__text small.mb__warn { color: var(--warn); }
    .mb__row.is-done .mb__text { opacity: .6; }
    .mb__look { flex: none; }
  `,
})
export class MailInvoiceBatchSheet {
  readonly state = inject(FinanceState);
  readonly mail = inject(MailInvoiceState);
  /** One row at a time: a second "Gebruiken" waits until the first popup is there. */
  readonly anyBusy = computed(() => this.mail.batch()?.rows.some((row) => row.status === 'busy') ?? false);

  /** "Eerst kunnen zien wat": the row's file in the viewer, with the row's own Gebruiken / Toevoegen. */
  look(row: MailBatchRow): void {
    if (!row.hit || !row.file) return;
    const label = this.mail.batch()?.kind === 'line' ? 'Gebruiken' : 'Toevoegen';
    void this.mail.show(row.hit, row.file, this.anyBusy() ? null : { label, run: () => { this.mail.closePreview(); void this.mail.useRow(row.id); } });
  }

  hitText(row: MailBatchRow): string {
    switch (row.status) {
      case 'wait': return 'Wacht…';
      case 'searching': return 'Zoeken…';
      case 'none': case 'failed': return row.text || 'Niets gevonden';
      default: return row.hit && row.file ? `${this.mail.who(row.hit)} · ${row.file.fileName} · ${this.mail.sentDay(row.hit)}` : row.text || 'Niets gevonden';
    }
  }
}


/** The found mail: in the ERP's mail app when stored there, else Gmail in a new tab. */
function openFoundMail(mail: MailInvoiceState | null, router: Router, hit: MailInvoiceHit): void {
  const link = mail?.mailLink(hit);
  if (!link) return;
  if ('route' in link) { mail?.closePreview(); void router.navigate([link.route], { queryParams: link.params }); }
  else window.open(link.href, '_blank', 'noopener');
}

/**
 * "Bekijken" (2026-12-10, his "ook wat die gevonden heeft kunnen klikken en kijken"): the found file before he uses it
 * — a PDF in a frame, a photo as a picture — with who sent it, "Mail openen", and the main button of the place it was
 * opened from. Hosted once by the page; nothing is read or booked by looking.
 */
@Component({
  selector: 'app-mail-file-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet],
  template: `
    @if (mail.preview(); as p) {
      <app-sheet variant="ios" [title]="p.file.fileName" closeLabel="Bijlage sluiten" [wide]="true" (closed)="mail.closePreview()">
        <div body class="mp">
          <p class="mp__who"><b>{{ mail.who(p.hit) }}</b>@if (p.hit.subject) { · {{ p.hit.subject }} } · {{ mail.sentDay(p.hit) }}</p>
          @if (p.failed) {
            <p class="fin-error">De bijlage kon niet opgehaald worden.</p>
          } @else if (!p.url) {
            <p class="fin-hint">Bijlage ophalen…</p>
          } @else if (isPdf(p.file.mimeType)) {
            <iframe class="mp__frame" [src]="safe(p.url)" [title]="p.file.fileName"></iframe>
          } @else {
            <img class="mp__img" [src]="safe(p.url)" [alt]="p.file.fileName" />
          }
        </div>
        <div foot style="display:contents">
          @if (mail.mailLink(p.hit)) { <button class="btn" type="button" (click)="openMail(p.hit)">Mail openen</button> }
          @if (p.url) { <a class="btn" [href]="safe(p.url)" target="_blank" rel="noopener">Apart openen</a> }
          <span class="spacer"></span>
          @if (p.act; as act) { <button class="btn btn--primary" type="button" [disabled]="!p.url" (click)="act.run()">{{ act.label }}</button> }
          @else { <button class="btn" type="button" (click)="mail.closePreview()">Sluiten</button> }
        </div>
      </app-sheet>
    }
  `,
  styles: `
    .mp { display: grid; gap: 10px; min-width: 0; }
    .mp__who { margin: 0; color: var(--ink-2); font-size: 13px; overflow-wrap: anywhere; }
    .mp__frame { width: 100%; height: min(70vh, 900px); border: 1px solid var(--line); border-radius: 10px; background: #fff; }
    .mp__img { display: block; max-width: 100%; max-height: 70vh; margin: 0 auto; border: 1px solid var(--line); border-radius: 10px; object-fit: contain; }
  `,
})
export class MailFilePreview {
  readonly mail = inject(MailInvoiceState);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  /** Our own blob: URLs only (made by the state from the fetched file). */
  safe(url: string) { return url.startsWith('blob:') ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : ''; }
  isPdf(type: string): boolean { return /pdf/i.test(type); }
  openMail(hit: MailInvoiceHit): void { openFoundMail(this.mail, this.router, hit); }
}
