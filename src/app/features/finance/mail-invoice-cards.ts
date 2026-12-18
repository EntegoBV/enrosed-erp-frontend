import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import type { BankStatementLine } from '../../core/api/banking-api';
import type { MailInvoiceFile, MailInvoiceHit } from '../../core/api/mail-invoices-api';
import type { CompanyCost } from '../../core/api/models';
import { settledLine } from '../../shared/bank-open';
import { Icon } from '../../shared/icon';
import { EurPipe } from '../../shared/pipes';
import { Sheet, Ui } from '../../shared/ui';
import { asFile, shareFiles, shareSupported } from '../../core/api/share';
import { FinanceState } from './finance-state';
import { InvoiceReadingState } from './invoice-reading-state';
import { MailInvoiceState } from './mail-invoice-state';
import type { MailBatchRow, MailInvoiceSet } from './mail-invoice-state';

const SHOWN = 3;

/** A hit as the card lists it, with the file it would use (none for an invoice behind a link). */
interface ShownHit { key: string; hit: MailInvoiceHit; file: MailInvoiceFile | null }

/*
 * Factuur zoeken in je mail (2026-12-10, one card since 2026-12-17). No AI here: the server says why it found a mail
 * (the reasons, violet as every proposal) and whether it is certain. Nothing here books: "Gebruiken" is a file dropped
 * on the transaction (the popup reads it), "Toevoegen" a file dropped on the cost, in the popup the file for its queue.
 */

/**
 * The one mail card. At a transaction (`line`) it sits under "Factuur" and has no head of its own: the found mails
 * (certain ones first, "Gebruiken" as the main button), or "Geen factuur gevonden in je mail" with what was searched
 * and a field for another name, number or amount; under it "Verder zoeken in Gmail" and "Opladen…". On a cost (`cost`)
 * "Toevoegen" attaches the file; in the popup (neither) "Gebruiken" hands the file over (`take`).
 */
@Component({
  selector: 'app-mail-invoice-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, EurPipe],
  host: { '[class.mi-host--desk]': 'state.desk()', '[class.mi-host--line]': '!!line()' },
  template: `
    @if (mail; as m) {
      @let s = entry();
      @if (s || line()) {
        <section class="mi" aria-label="Factuur in je mail" aria-live="polite">
          @if (restHere(); as rest) {
            <div class="mi__hit mi__rest"><span class="mi__text"><b>Rest van factuur {{ rest.reading.invoiceNumber || '' }}</b> · {{ rest.restEur | eur }}</span>
              <span class="mi__acts"><button [class]="btnClass(true)" type="button" [disabled]="disabled() || state.saving()" (click)="reading!.openRest(rest)">Rest van deze factuur boeken</button></span></div>
          }
          @if (set(); as group) {
            <div class="mi__hit is-certain mi__set">
              <span class="mi__text"><b>{{ group.hits.length }} facturen in je mail, samen precies deze betaling</b></span>
              <small class="mi__meta">{{ m.who(group.hits[0].hit) }}</small>
              @for (row of group.hits; track row.hit.messageId + row.file.partId) {
                <span class="mi__setrow"><button class="mi__file" type="button" [attr.aria-label]="'Bekijk ' + row.file.fileName" (click)="look(row.hit, row.file)">{{ row.number }}</button><b>{{ row.total | eur }}</b></span>
              }
              <span class="mi__acts"><button [class]="btnClass(true)" type="button" [disabled]="disabled() || busy() || state.uploading()" (click)="bookSet(group)">{{ busy() ? 'Lezen…' : 'Boeken' }}</button></span>
            </div>
          }
          @if (s) {
            @if (!line() && s.status !== 'searching') {
              <p class="mi__head"><app-icon name="mail" [size]="15" /><b>{{ s.hits.length ? 'Gevonden in je mail' : 'Zoeken in je mail' }}</b>
                <button class="mi__close" type="button" aria-label="Sluiten" (click)="m.clear(searchKey())"><app-icon name="close" [size]="13" /></button></p>
            }
            @if (s.status === 'searching') {
              <p class="mi__muted"><app-icon name="mail" [size]="14" /><span>{{ s.deep ? 'Zoeken in Gmail…' : 'Zoeken in je mail…' }}</span></p>
            } @else if (s.status === 'failed') {
              <p class="mi__muted"><app-icon name="mail" [size]="14" /><span>{{ s.error }}</span><button class="wk-link" type="button" (click)="again()">Opnieuw</button></p>
            } @else if (!openCount() && !set()) {
              <p class="mi__none"><app-icon name="mail" [size]="14" /><span><b>Geen factuur gevonden in je mail</b>
                @if (s.searchedFor.length) { <small>gezocht op {{ s.searchedFor.join(', ') }}</small> }</span></p>
            } @else {
              @for (row of shown(); track row.key) {
                @let f = row.file ? m.fileEntry(row.hit, row.file) : null;
                <div class="mi__hit" [class.is-certain]="row.hit.certain">
                  <span class="mi__text"><b>{{ m.who(row.hit) }}</b>@if (row.hit.subject) { · {{ row.hit.subject }} }</span>
                  <small class="mi__meta">{{ m.sentDay(row.hit) }}
                    @if (row.hit.kind === 'TEXT') { · geen bijlage }
                    @else {
                      @for (file of row.hit.files; track file.partId) {
                        · <button class="mi__file" type="button" [attr.aria-label]="'Bekijk ' + file.fileName" (click)="look(row.hit, file)">{{ file.fileName }}</button>
                      }
                    }
                  </small>
                  @if (row.hit.reasons?.length) {
                    <span class="mi__reasons">@for (reason of row.hit.reasons!.slice(0, 3); track reason) { <span class="wk-pill tone-ai">{{ reason }}</span> }</span>
                  }
                  @if (row.hit.kind === 'TEXT') { <small class="mi__note">Geen bijlage, de mail zelf is het bewijs</small> }
                  @if (row.hit.kind === 'LINK') { <small class="mi__note">De factuur staat achter een link in de mail</small> }
                  @if (f?.error) { <small class="mi__warn">{{ f!.error }}</small> }
                  <span class="mi__acts">
                    @if (row.file; as file) {
                      <button [class]="btnClass(!!row.hit.certain)" type="button"
                              [disabled]="disabled() || f?.status === 'loading' || busy() || state.uploading()" (click)="use(row)">{{ f?.status === 'loading' ? 'Ophalen…' : busy() ? 'Lezen…' : useLabel(row) }}</button>
                      @if (row.hit.kind !== 'TEXT') { <button class="wk-link" type="button" (click)="look(row.hit, file)">Bekijken</button> }
                    }
                    @if (m.mailLink(row.hit)) { <button class="wk-link" type="button" (click)="openMail(row.hit)">Mail openen</button> }
                  </span>
                </div>
              }
              @if (!showAll() && openCount() > shownMax) { <button class="wk-link mi__more" type="button" (click)="showAll.set(true)">Nog {{ openCount() - shownMax }} tonen</button> }
              @if (s.skipped) { <small class="mi__muted mi__skipped">{{ s.skipped === 1 ? '1 mailbox kon niet doorzocht worden' : s.skipped + ' mailboxen konden niet doorzocht worden' }}</small> }
            }
            @if (s.status === 'done' && !certainFound()) {
              <form class="mi__ask" (submit)="$event.preventDefault(); typed(ask.value); ask.value = ''">
                <input #ask class="input" type="search" enterkeyhint="search" autocomplete="off" aria-label="Zoek op een andere naam, een nummer of een bedrag"
                       placeholder="Naam, nummer of bedrag" />
                <button [class]="btnClass(false)" type="submit">Zoeken</button>
              </form>
            }
          }
          @if (deeperOffered() || line()) {
            <span class="mi__foot">
              @if (deeperOffered()) { <button [class]="btnClass(false)" type="button" (click)="deeper()"><app-icon name="mail" [size]="14" />Verder zoeken in Gmail</button> }
              @if (line()) { <button [class]="btnClass(false)" type="button" [disabled]="disabled()" (click)="upload.emit()">{{ busy() ? 'Lezen…' : 'Opladen…' }}</button> }
            </span>
          }
        </section>
      }
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .mi { display: grid; gap: 8px; margin: 0 0 14px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface, #fff);
      font-size: 12.5px; line-height: 1.45; color: var(--ink-2); }
    :host(.mi-host--line) .mi { margin: 0; padding: 0; border: 0; background: none; }
    .mi__head, .mi__muted, .mi__none { display: flex; align-items: center; gap: 6px; margin: 0; min-width: 0; }
    .mi__head b { flex: 1; font-size: 13px; color: var(--ink); }
    .mi__muted { color: var(--muted); }
    .mi__muted span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .mi__none { align-items: flex-start; }
    .mi__none span { display: grid; gap: 1px; min-width: 0; }
    .mi__none b { color: var(--ink); font-weight: 600; }
    .mi__none small { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
    .mi__none app-icon { margin-top: 2px; color: var(--muted); }
    .mi app-icon { flex: none; }
    .mi__close { display: inline-grid; place-items: center; flex: none; width: 24px; height: 24px; margin: -3px -5px -3px 0; border: 0; border-radius: 8px;
      background: none; color: var(--muted); cursor: pointer; }
    .mi__hit { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; }
    .mi__hit.is-certain { border-color: var(--ai-line); background: var(--ai-soft); }
    .mi__setrow { display: flex; justify-content: space-between; gap: 10px; min-width: 0; font-variant-numeric: tabular-nums; }
    .mi__setrow b { color: var(--ink); font-weight: 600; }
    .mi__text { min-width: 0; color: var(--ink); overflow-wrap: anywhere; }
    .mi__meta, .mi__note, .mi__warn { min-width: 0; font-size: 12px; overflow-wrap: anywhere; }
    .mi__meta, .mi__note { color: var(--muted); }
    .mi__warn { color: var(--warn); }
    .mi__reasons { display: flex; flex-wrap: wrap; gap: 4px; }
    .mi__reasons .wk-pill { white-space: normal; max-width: 100%; }
    .mi__acts, .mi__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding-top: 2px; }
    .mi__more { justify-self: start; }
    .mi__skipped { display: block; }
    .mi__ask { display: flex; gap: 6px; min-width: 0; margin: 0; }
    .mi__ask .input { flex: 1; min-width: 0; }
    .mi__file { display: inline; padding: 0; border: 0; background: none; color: var(--accent, var(--ink)); font: inherit; text-decoration: underline;
      text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); text-underline-offset: 2px; cursor: pointer; overflow-wrap: anywhere; }
    .mi__foot app-icon { margin-right: 2px; }
    :host(:not(.mi-host--desk)) .mi__acts .wk-link { min-height: 40px; font-size: 14px; }
    .mi__foot .wk-btn, .mi__foot .btn { display: inline-flex; align-items: center; gap: 5px; }
    :host(:not(.mi-host--desk)) .mi__ask .input { min-height: 40px; font-size: 16px; }
    :host(.mi-host--desk) .mi__ask .input { min-height: 32px; height: 32px; padding-block: 4px; font-size: 13px; }
  `,
})
export class MailInvoiceCard {
  readonly state = inject(FinanceState);
  readonly mail = inject(MailInvoiceState, { optional: true });
  readonly reading = inject(InvoiceReadingState, { optional: true });
  /** `line:{id}`, `cost:{id}` or `sheet`. */
  readonly searchKey = input.required<string>();
  /** A transaction: "Gebruiken" opens its popup with the file; "Verder zoeken in Gmail" and "Opladen…" always show. */
  readonly line = input<BankStatementLine | null>(null);
  /** A cost: "Toevoegen" attaches the file. */
  readonly cost = input<CompanyCost | null>(null);
  readonly disabled = input(false);
  /** The popup: the fetched file for its queue. */
  readonly take = output<File>();
  /** "Opladen…" at a transaction. */
  readonly upload = output<void>();

  readonly shownMax = SHOWN;
  readonly showAll = signal(false);
  readonly entry = computed(() => this.mail?.entry(this.searchKey()) ?? null);
  /** At a transaction: two or three invoices of one sender that together are what is open on it (2026-12-17). */
  readonly set = computed<MailInvoiceSet | null>(() => { const line = this.line(); return line && this.mail ? this.mail.setFor(this.searchKey(), line) : null; });
  /** The hits still to offer: not booked this visit, not in the set above. */
  private readonly openHits = computed(() => {
    const mail = this.mail, inSet = new Set((this.set()?.hits ?? []).map((row) => row.hit));
    return mail ? mail.openHits(this.entry()?.hits ?? []).filter((hit) => !inSet.has(hit)) : [];
  });
  readonly openCount = computed(() => this.openHits().length);
  /** Certain ones first (the state sorted them), then the server's order; three unless he asks for more. */
  readonly shown = computed<ShownHit[]>(() => {
    const mail = this.mail, hits = this.openHits();
    if (!mail) return [];
    return (this.showAll() ? hits : hits.slice(0, SHOWN)).map((hit) => ({ hit, file: mail.bestFile(hit), key: `${hit.mailboxId}:${hit.messageId}` }));
  });
  readonly certainFound = computed(() => this.openHits().some((hit) => hit.certain) || !!this.set());
  /** The rest of a customs invoice whose VAT was booked on this transaction, while something is open on it. */
  readonly restHere = computed(() => {
    const rest = this.reading?.rest(), line = this.line();
    const now = line ? this.state.bankStatements().find((row) => row.id === line.id) ?? line : null;
    return rest && now && rest.lineId === now.id && !settledLine(now) ? rest : null;
  });
  /** The transaction's popup is reading its file. */
  readonly busy = computed(() => { const line = this.line(); return !!line && this.reading?.lineBusy() === line.id; });
  /** "Verder zoeken in Gmail": the stored mail was searched and gave nothing certain, or nothing was searched yet at a transaction. */
  readonly deeperOffered = computed(() => {
    if (!this.mail?.available()) return false;
    const entry = this.entry();
    if (!entry) return !!this.line();
    return entry.status === 'done' && !entry.deep && !this.certainFound();
  });

  constructor() {
    effect(() => { this.searchKey(); untracked(() => this.showAll.set(false)); });
    /* A part was linked since this transaction was searched: it searches again for what is open now, by itself. */
    effect(() => {
      const line = this.line(), entry = this.entry(), mail = this.mail;
      if (!line || !entry || !mail || !mail.staleFor(entry, line) || settledLine(line)) return;
      untracked(() => void mail.searchFor(this.searchKey(), { ...mail.lineQuery(line), deep: false }));
    });
  }

  bookSet(set: MailInvoiceSet): void {
    const line = this.line();
    if (line && this.mail && !this.disabled()) void this.mail.bookSet(line, set);
  }

  private readonly router = inject(Router);

  /** The desk's small workspace buttons; the phone's sheet buttons (44 pt). */
  btnClass(primary: boolean): string {
    return this.state.desk() ? `wk-btn wk-btn--sm${primary ? ' wk-btn--primary' : ''}` : `btn${primary ? ' btn--primary' : ''}`;
  }

  useLabel(row: ShownHit): string {
    if (row.hit.kind === 'TEXT') return 'Mail gebruiken';
    return this.cost() ? 'Toevoegen' : 'Gebruiken';
  }

  /** The file in the viewer; its main button is this place's own (Gebruiken / Toevoegen). */
  look(hit: MailInvoiceHit, file: MailInvoiceFile): void {
    const mail = this.mail;
    if (!mail) return;
    const row: ShownHit = { hit, file, key: '' };
    const act = { label: this.useLabel(row), run: () => { mail.closePreview(); void this.use(row); } };
    void mail.show(hit, file, this.disabled() ? null : act);
  }

  openMail(hit: MailInvoiceHit): void { openFoundMail(this.mail, this.router, hit); }

  again(): void {
    const entry = this.entry();
    if (!entry || !this.mail) return;
    if (entry.query) void this.mail.searchFor(entry.key, entry.query);
    else void this.mail.search(entry.key, entry.words, entry.day);
  }

  deeper(): void {
    const mail = this.mail, line = this.line();
    if (!mail) return;
    if (this.entry()) mail.searchDeeper(this.searchKey());
    else if (line) void mail.searchFor(this.searchKey(), { ...mail.lineQuery(line), deep: true });
  }

  typed(text: string): void {
    const entry = this.entry(), line = this.line();
    const day = entry?.day ?? (line ? this.state.lineDay(line) : '');
    if (day) this.mail?.searchTyped(this.searchKey(), text, day);
  }

  /** Gebruiken (a transaction: its popup reads the file), Toevoegen (a cost), or the file for the popup. */
  async use(row: ShownHit): Promise<void> {
    const mail = this.mail, cost = this.cost(), line = this.line(), file = row.file;
    if (!mail || !file || this.disabled()) return;
    if (line) { await mail.useForLine(line, row.hit, file); return; }
    if (cost) { await mail.addToCost(cost, row.hit, file); return; }
    const fetched = await mail.fetch(row.hit, file);
    if (fetched) this.take.emit(fetched);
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
                <small class="mb__hit" [class.is-muted]="!row.hit" [class.is-certain]="!!row.hit?.certain">{{ hitText(row) }}</small>
                @if (row.hit && row.text) { <small class="mb__warn">{{ row.text }}</small> }
              </span>
              @if (row.status === 'done') { <span class="wk-pill tone-ok">{{ open.kind === 'line' ? 'Geboekt' : 'Toegevoegd' }}</span> }
              @else if (row.hit) {
                @if (row.file) { <button class="wk-link mb__look" type="button" (click)="look(row)">Bekijken</button> }
                @if (!row.file) { <button class="wk-link mb__look" type="button" (click)="openMail(row)">Mail openen</button> }
                @else { <button [class]="state.desk() ? 'wk-btn wk-btn--sm' : 'ios-capsule ios-capsule--sm ios-capsule--tinted'" type="button"
                        [disabled]="row.status === 'busy' || anyBusy()" (click)="mail.useRow(row.id)">{{ row.status === 'busy' ? 'Even…' : open.kind === 'line' ? 'Gebruiken' : 'Toevoegen' }}</button> }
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
    .mb__text small.mb__hit.is-certain { color: var(--ai-ink); font-weight: 600; }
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

  private readonly router = inject(Router);
  openMail(row: MailBatchRow): void { if (row.hit) openFoundMail(this.mail, this.router, row.hit); }

  hitText(row: MailBatchRow): string {
    switch (row.status) {
      case 'wait': return 'Wacht…';
      case 'searching': return 'Zoeken…';
      case 'none': case 'failed': return row.text || 'Niets gevonden';
      default: return row.hit ? [this.mail.who(row.hit), row.hit.kind === 'LINK' ? 'factuur achter een link' : row.hit.kind === 'TEXT' ? 'de mail zelf' : row.file?.fileName,
        this.mail.sentDay(row.hit)].filter(Boolean).join(' · ') : row.text || 'Niets gevonden';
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
          @if (p.blob && canShare(p.file.mimeType)) { <button class="btn" type="button" (click)="share(p.blob, p.file.fileName, p.file.mimeType)">Delen</button> }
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
  private readonly ui = inject(Ui);
  canShare(type: string): boolean { return shareSupported(type); }
  /** The file on screen, in the same tap. */
  share(blob: Blob, name: string, type: string): void { void shareFiles([asFile(blob, name, blob.type || type)], name, (text) => this.ui.toast(text)); }
  openMail(hit: MailInvoiceHit): void { openFoundMail(this.mail, this.router, hit); }
}
