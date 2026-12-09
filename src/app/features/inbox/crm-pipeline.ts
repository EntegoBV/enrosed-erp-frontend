import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/api/auth';
import { CrmApi, type CrmDeal, type CrmPipeline, type CrmStageCode } from '../../core/api/crm-api';
import { messageOf } from '../../core/api/errors';
import { HostBridge, type HostActionEvent, type HostPageInput } from '../../core/platform/host-bridge';
import { DesktopViewport } from '../../core/platform/desktop-viewport';
import { WorkspaceReturn } from '../../core/platform/workspace-return';
import { ContextMenu, type ContextMenuItem } from '../../shared/context-menu';
import type { MenuPoint } from '../../shared/context-menu-position';
import { Icon } from '../../shared/icon';
import { IosNav } from '../../shared/ios-nav';
import { IosTabbar } from '../../shared/ios-tabbar';
import { LoadError } from '../../shared/load-error';
import { Skeleton } from '../../shared/skeleton';
import { STAGE_LABEL, dealAge, dealOld, relationLink } from './crm-model';
import { CrmTaskSheet } from './crm-sheets';
import { todayIso } from './inbox-model';
import { MAIL_SYMBOLS, composeAction, mailRootBack, mailWorkspace } from './mail-host';
import { MailLayout } from './mail-layout';
import { MailStore } from './mail-store';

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

interface FigureCell { label: string; value: string; sub: string | null }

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
 * customer looks, asks or accepts. On top three figures: what is open, what was agreed in thirty days, and the
 * share won.
 *
 * Desk: a board of six columns that fit a 1070 px window; a card opens the quote in the ERP, its "…" (or a right
 * click) the conversation, the relation or a task. Phone: the kit's iOS page, the three figures as one compact row of
 * one-word labels (Open, Akkoord, Gewonnen; Emre's calm rule), one group per stage that has quotes, a tap opens the
 * same actions; on the open iPhone Duo held sideways the stages stand left of the hinge and the figures right of it.
 * A quote that waits a week or longer is tinted. In the native host the page publishes its own descriptor (compose,
 * Verkoop in het ERP and the settings in its '…'). Rules in crm.scss and crm-duo.scss under .crm-pipe.
 */
@Component({
  selector: 'app-crm-pipeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, RouterLink, Icon, IosNav, IosTabbar, Skeleton, LoadError, ContextMenu, CrmTaskSheet],
  templateUrl: './crm-pipeline.html',
  styleUrls: ['./crm.scss', './crm-duo.scss'],
})
export class CrmPipelinePage {
  readonly desktop = inject(DesktopViewport);
  readonly store = inject(MailStore);
  readonly auth = inject(Auth);
  private readonly crm = inject(CrmApi);
  private readonly router = inject(Router);
  private readonly bridge = inject(HostBridge);
  private readonly ret = inject(WorkspaceReturn);
  /** The open iPhone Duo's split: held sideways the page is two pages (crm-duo.scss reads <html data-mail-split>, which this keeps current). */
  readonly split = inject(MailLayout).split;

  readonly pipeline = signal<CrmPipeline | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly menu = signal<{ view: DealView; point: MenuPoint | null } | null>(null);
  readonly taskSheet = signal<DealView | null>(null);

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

  readonly figures = computed<FigureCell[]>(() => {
    const data = this.pipeline();
    if (!data) return [];
    const quotes = (n: number): string => (n === 1 ? '1 offerte' : `${n} offertes`);
    return [
      { label: 'Open bij klanten', value: euro(data.openTotal), sub: `${quotes(data.openCount)} · excl. btw` },
      { label: 'Akkoord · 30 dagen', value: euro(data.wonTotal), sub: quotes(data.wonCount) },
      {
        label: 'Gewonnen · 90 dagen', value: data.wonPercent === null ? '–' : `${data.wonPercent} %`,
        sub: data.lostCount ? `${data.lostCount} afgewezen of verlopen in 30 dagen` : null,
      },
    ];
  });

  /** The phone's one stats row: each figure keeps its meaning (in its label for a screen reader), the eye reads one word. */
  readonly stats = computed<StatCell[]>(() => {
    const data = this.pipeline();
    if (!data) return [];
    const quotes = (n: number): string => (n === 1 ? '1 offerte' : `${n} offertes`);
    const won = data.wonPercent === null ? '–' : `${data.wonPercent} %`;
    return [
      { word: 'Open', value: euro(data.openTotal), says: `Open bij klanten: ${euro(data.openTotal)}, ${quotes(data.openCount)}, excl. btw` },
      { word: 'Akkoord', value: euro(data.wonTotal), says: `Akkoord in 30 dagen: ${euro(data.wonTotal)}, ${quotes(data.wonCount)}` },
      { word: 'Gewonnen', value: won, says: `Gewonnen in 90 dagen: ${won}` },
    ];
  });

  /** The native host's descriptor (decision 3): a mail root with compose; the ERP's sales and the settings in its '…'. */
  readonly host = computed<HostPageInput>(() => ({
    title: 'Offertes',
    back: mailRootBack(this.bridge, this.ret),
    accessory: composeAction(this.hasMailbox()),
    menu: [{ id: 'nav:/sales', label: 'Verkoop in het ERP', symbol: 'doc.text' }, { separator: true }, { id: 'settings', label: 'Instellingen', symbol: MAIL_SYMBOLS.settings }],
    ...mailWorkspace(this.bridge, this.store.summary(), 'pipeline'),
    refreshable: true,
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

  /** What a card says to a screen reader and on hover: who, which quote, how much, how long. */
  titleOf(view: DealView): string {
    return [view.deal.party.name, view.deal.number, view.amount, view.age].filter(Boolean).join(' · ');
  }

  openMenu(event: Event | null, view: DealView): void {
    let point: MenuPoint | null = null;
    if (this.desktop.active() && event) {
      event.preventDefault();
      event.stopPropagation();
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      point = event instanceof MouseEvent && event.type === 'contextmenu' ? { x: event.clientX, y: event.clientY } : { x: Math.max(8, rect.right - 240), y: rect.bottom + 4 };
    }
    this.menu.set({ view, point });
  }

  menuItems(view: DealView): ContextMenuItem[] {
    const items: ContextMenuItem[] = [{ id: 'open', label: view.stage === 'REQUEST' ? 'Aanvraag openen in het ERP' : 'Offerte openen in het ERP', iconName: 'sales' }];
    if (view.deal.threadId !== null) items.push({ id: 'thread', label: 'Gesprek openen', iconName: 'inbox' });
    items.push({ id: 'relation', label: 'Relatie openen', iconName: 'customers' });
    if (view.stage !== 'WON') items.push({ id: 'task', label: 'Taak maken', iconName: 'check', divider: true });
    return items;
  }

  pick(view: DealView, id: string): void {
    this.menu.set(null);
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
