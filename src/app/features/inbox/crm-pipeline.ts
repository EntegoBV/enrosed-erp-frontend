import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { CrmApi, type CrmDeal, type CrmPipeline, type CrmStageCode } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { HybridActions } from '../../shared/hybrid-actions';
import { HostPage } from '../../shared/host-page';
import { STAGE_LABEL, dealAge, dealOld, relationLink } from './crm-model';
import { CrmTaskSheet } from './crm-sheets';
import { watchLargeTitle } from './ui/mail-kit';
import { MailCrmStyles } from './crm/crm-styles';
import { todayIso } from './inbox-model';
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';
import { MailFrame } from './ui/mail-frame';
import { MailIcon } from './ui/mail-icon';
import { MailOverlay, type MailMenuItem } from './ui/mail-overlay';

/** A stage as the page draws it. */
interface StageView {
  stage: CrmStageCode;
  label: string;
  count: number;
  total: string;
  deals: DealView[];
}

interface DealView {
  deal: CrmDeal;
  stage: CrmStageCode;
  amount: string;
  age: string;
  old: boolean;
  /** Only when it matters: the last days of a quote's validity, or past it. */
  valid: string | null;
}

/** A figure of the phone's one stats row: the value, its one word, and the whole meaning for a screen reader. */
interface StatCell { word: string; value: string; says: string }

/** Whole euros: a board of amounts reads calmer without cents, the exact figure is one tap away in the ERP. */
const EURO = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const euro = (amount: number): string => EURO.format(amount);

/** The stages where the longest wait stands on top; a concept and an agreement show the newest first. */
const WAITING: readonly CrmStageCode[] = ['REQUEST', 'SENT', 'VIEWED', 'CHANGE'];

/**
 * Offertes (/mail/offertes; "Pijplijn" until round 7, a word Emre found odd, so /mail/pijplijn redirects): every
 * quote on its way, by where it stands: Aanvraag, Concept, Verstuurd, Bekeken, Wijziging gevraagd, Akkoord. Read
 * from the ERP's quotes (InboxPipeline); nothing is dragged or kept here, a quote moves when the ERP sends it or the
 * customer looks, asks or accepts. On top three figures with one word each (Open, Akkoord, Gewonnen; Emre's calm
 * rule), the whole meaning in each figure's label.
 *
 * Round 9 (web-architecture 8.5): a full page of the frame (span 'full'). With a pointer the board runs across the
 * page, an empty stage folded to a 44 px head; a card opens the quote in the ERP, its "…" (or a right click) the
 * conversation, the relation or a task. On touch the stages with quotes stand under each other and a tap opens the
 * same actions; on the open Duo held sideways they fill two pages that meet on the hinge. A quote that waits a week or
 * longer is tinted. In the native host the page publishes its own descriptor (compose, Verkoop in het ERP and the
 * settings in its '…'). Rules in crm/crm-pipeline.scss (and crm/crm-base.scss).
 */
@Component({
  selector: 'app-crm-pipeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [HybridActions, NgTemplateOutlet, RouterLink, MailCrmStyles, MailFrame, MailIcon, HostPage, CrmTaskSheet],
  templateUrl: './crm-pipeline.html',
  styleUrl: './crm/crm-pipeline.scss',
})
export class CrmPipelinePage {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  readonly layout = inject(MailLayout);
  private readonly overlay = inject(MailOverlay);
  private readonly crm = inject(CrmApi);
  private readonly router = inject(Router);
  private readonly bridge = inject(HostBridge);
  private readonly ret = inject(WorkspaceReturn);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly largeTitle = viewChild<ElementRef<HTMLElement>>('largetitle');

  readonly pipeline = signal<CrmPipeline | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly taskSheet = signal<DealView | null>(null);
  /** Touch: the large title has scrolled under the head, which shows it on glass. */
  readonly collapsed = signal(false);

  readonly compact = computed(() => this.layout.state() === 'compact');
  readonly hasMailbox = computed(() => (this.store.summary()?.mailboxes ?? 0) > 0);

  readonly stages = computed<StageView[]>(() => {
    const data = this.pipeline();
    if (!data) return [];
    const today = todayIso(this.store.now());
    return data.stages.map((entry) => {
      const deals = [...entry.deals];
      if (WAITING.includes(entry.stage)) deals.sort((a, b) => a.since.localeCompare(b.since));
      return {
        stage: entry.stage, label: STAGE_LABEL[entry.stage], count: entry.count, total: entry.total > 0 ? euro(entry.total) : '',
        deals: deals.map((deal) => ({
          deal, stage: entry.stage, amount: deal.amount === null ? '' : euro(deal.amount), age: dealAge(deal), old: dealOld(entry.stage, deal),
          valid: validWords(entry.stage, deal, today),
        })),
      };
    });
  });
  readonly empty = computed(() => this.stages().every((stage) => stage.deals.length === 0));
  /** The board's columns: a stage with quotes takes its share, an empty one is folded to a 44 px head. */
  readonly boardColumns = computed(() => this.stages().map((stage) => (stage.deals.length ? 'minmax(0, 1fr)' : '44px')).join(' '));
  /**
   * Touch: the stages with quotes, and where each stands on the open Duo held sideways: the first ones on the left page
   * until about half the quotes stand there, the rest on the right page.
   */
  readonly quoteQuery = signal('');
  readonly findingQuote = signal(false);
  private readonly changes = inject(ChangeDetectorRef);
  toggleQuoteSearch(field:HTMLInputElement): void {
    this.findingQuote.update(value => !value);
    if (!this.findingQuote()) { this.quoteQuery.set(''); return; }
    this.changes.detectChanges();
    field.focus({preventScroll:true});
  }
  readonly quoteStage = signal('');
  readonly quoteOrder = signal('default');
  readonly filled = computed(() => {
    const query = this.quoteQuery().trim().toLocaleLowerCase();
    const selected = this.quoteStage();
    const order = this.quoteOrder();
    const stages = this.stages().filter(stage => !selected || selected === stage.stage).map(stage => {
      const deals = stage.deals.filter(view => !query ||
        [view.deal.party.name,view.deal.number].join(' ').toLocaleLowerCase().includes(query));
      if (order === 'date') deals.sort((a,b) => (a.deal.validUntil ?? '9999').localeCompare(b.deal.validUntil ?? '9999'));
      if (order === 'amount') deals.sort((a,b) => (b.deal.amount ?? -Infinity) - (a.deal.amount ?? -Infinity));
      return query ? { ...stage, count:deals.length, total:'', deals } : { ...stage, deals };
    }).filter(stage => stage.deals.length);
    const all = stages.reduce((sum, stage) => sum + stage.deals.length + 2, 0);
    let left = 0;
    return stages.map((stage, index) => {
      const page = index === 0 || left + (stage.deals.length + 2) / 2 <= all / 2 ? 1 : 2;
      if (page === 1) left += stage.deals.length + 2;
      return { ...stage, page };
    });
  });

  /** The three figures on one row: each keeps its meaning (in its label for a screen reader), the eye reads one word. */
  readonly stats = computed<StatCell[]>(() => {
    const data = this.pipeline();
    if (!data) return [];
    const quotes = (n: number): string => (n === 1 ? '1 offerte' : `${n} offertes`);
    const won = data.wonPercent === null ? '–' : `${data.wonPercent} %`;
    return [
      { word: 'Open', value: euro(data.openTotal), says: `Open bij klanten: ${euro(data.openTotal)}, ${quotes(data.openCount)}, excl. btw` },
      { word: 'Akkoord', value: euro(data.wonTotal), says: `Akkoord in 30 dagen: ${euro(data.wonTotal)}, ${quotes(data.wonCount)}` },
      { word: 'Gewonnen', value: won, says: `Gewonnen in 90 dagen: ${won}${data.lostCount ? `, ${data.lostCount} afgewezen of verlopen in 30 dagen` : ''}` },
    ];
  });

  /** The native host's descriptor (decision 3): a mail root with compose; the ERP's sales and the settings in its '…'. */
  readonly host = computed<HostPageInput>(() => ({
    title: 'Offertes',
    largeTitle: false,
    back: mailRootBack(this.bridge, this.ret),
    accessory: composeAction(this.hasMailbox()),
    menu: [{ id: 'nav:/sales', label: 'Verkoop in het ERP', symbol: 'doc.text' }, { separator: true }, { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings }],
    ...mailWorkspace(this.bridge, this.store.summary(), 'pipeline'),
  }));

  private version = 0;
  private destroyed = false;

  constructor() {
    void this.load();
    /* A quote was sent, a customer answered: the board follows quietly. */
    let seen = this.store.changes();
    effect(() => {
      const changes = this.store.changes();
      if (changes === seen) return;
      seen = changes;
      untracked(() => void this.load(true));
    });
    /* Touch: the large title, once under the head, makes the head show it on glass. */
    effect((onCleanup) => {
      const stop = watchLargeTitle(this.largeTitle()?.nativeElement, this.scroller()?.nativeElement, this.scroller()?.nativeElement.parentElement?.querySelector<HTMLElement>(':scope > .crm-head'), (value) => this.collapsed.set(value));
      onCleanup(stop);
    });
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
  }

  async load(quiet = false): Promise<void> {
    const version = ++this.version;
    if (!quiet) this.loading.set(true);
    try {
      const data = await this.crm.pipeline();
      if (version !== this.version || this.destroyed) return;
      this.pipeline.set(data);
      this.error.set(null);
    } catch (failure: unknown) {
      if (version !== this.version || this.destroyed || quiet) return;
      this.error.set(messageOf(failure, 'De offertes konden niet worden geladen.'));
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  /** A native item of this page; nav:/sales the bridge opens itself (in Enrosed Mail it hands /sales to Enrosed). */
  hostAction(event: HostActionEvent): void {
    if (event.id === 'compose') this.store.compose();
    else if (event.id === 'settings') void this.router.navigate(['/mail/instellingen']);
    else if (event.id === 'refresh') event.finish(Promise.all([this.load(true), this.store.poll()]));
  }

  /** The touch head's "…": the ERP's sales, Instellingen and the way to the ERP (a one-pane layout has no rail). */
  async openPageMenu(event: Event): Promise<void> {
    const id = await this.overlay.menu({
      items: [
        { id: 'sales', label: 'Verkoop in het ERP', iconName: 'sales' }, { id: 'settings', label: 'Instellingen', iconName: 'settings', divider: true },
        { id: 'erp', label: 'Naar de ERP', iconName: 'erp' },
      ],
      anchor: event.currentTarget as Element, title: 'Offertes', align: 'start',
    });
    if (id === 'sales') void this.router.navigate(['/sales']);
    else if (id === 'settings') void this.router.navigate(['/mail/instellingen']);
    else if (id === 'erp') void this.router.navigate(['/dashboard']);
  }

  /** What a card says to a screen reader and on hover: who, which quote, how much, how long. */
  titleOf(view: DealView): string {
    return [view.deal.party.name, view.deal.number, view.amount, view.age].filter(Boolean).join(' · ');
  }

  /** A quote's actions: at its "…" or its row, or at the pointer for a right click (the overlay layer's menu). */
  async openMenu(event: Event, view: DealView): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const anchor = event instanceof MouseEvent && event.type === 'contextmenu' ? { x: event.clientX, y: event.clientY } : event.currentTarget as Element;
    const id = await this.overlay.menu({ items: this.menuItems(view), anchor, title: `${view.deal.party.name} · ${view.deal.number}` });
    if (id) this.pick(view, id);
  }

  menuItems(view: DealView): MailMenuItem[] {
    const items: MailMenuItem[] = [{ id: 'open', label: view.stage === 'REQUEST' ? 'Aanvraag openen in het ERP' : 'Offerte openen in het ERP', iconName: 'sales' }];
    if (view.deal.threadId !== null) items.push({ id: 'thread', label: 'Gesprek openen', iconName: 'inbox' });
    items.push({ id: 'relation', label: 'Relatie openen', iconName: 'customers' });
    if (view.stage !== 'WON') items.push({ id: 'task', label: 'Taak maken', iconName: 'check', divider: true });
    return items;
  }

  pick(view: DealView, id: string): void {
    if (id === 'open') void this.router.navigate(['/sales', view.deal.documentId]);
    else if (id === 'thread' && view.deal.threadId !== null) void this.router.navigate(['/mail', view.deal.threadId]);
    else if (id === 'relation') void this.router.navigate(relationLink(view.deal.party.type, view.deal.party.id));
    else if (id === 'task') this.taskSheet.set(view);
  }

  taskTitle(view: DealView): string {
    return view.stage === 'REQUEST' ? `Offerte maken voor aanvraag ${view.deal.number}` : `Offerte ${view.deal.number} opvolgen`;
  }

  taskSaved(): void {
    this.taskSheet.set(null);
    void this.store.poll();
  }
}

/** "nog 3 dagen geldig", "laatste dag geldig", "geldigheid voorbij": only for a quote that waits on the customer and only near its end. */
function validWords(stage: CrmStageCode, deal: CrmDeal, today: string): string | null {
  if (!deal.validUntil || (stage !== 'SENT' && stage !== 'VIEWED' && stage !== 'CHANGE')) return null;
  const left = Math.round((Date.parse(deal.validUntil + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
  if (Number.isNaN(left) || left > 5) return null;
  return left < 0 ? 'geldigheid voorbij' : left === 0 ? 'laatste dag geldig' : left === 1 ? 'nog 1 dag geldig' : `nog ${left} dagen geldig`;
}
