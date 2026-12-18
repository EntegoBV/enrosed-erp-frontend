import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import type { BankStatementLine } from '../../core/api/banking-api';
import { Icon } from '../../shared/icon';
import { EurPipe } from '../../shared/pipes';
import { Segmented, SegmentOption } from '../../shared/segmented';
import { Sheet } from '../../shared/ui';
import { BankAccountCard, type AccountView } from './bank-account-card';
import { BankOddities, BankQuestionCard } from './bank-assist-cards';
import { BankAssistState } from './bank-assist-state';
import { BankMovementPanel } from './bank-movement-panel';
import { isLinkTarget } from './bank-match';
import { bankTextOf } from './bank-text';
import { dayEndBalances } from './cash-forecast';
import { containerName, containerNumberHint } from '../purchasing/container-name';
import type { CostLedgerRow } from './cost-ledger';
import { AttentionItem, AttentionKind, costLateDays } from './finance-attention';
import { dayMonth, syncMoment } from './finance-format';
import { expenseOf, quarterOf } from './finance-metrics';
import { periodRange } from './finance-sections';
import { FinanceState, formatEuro } from './finance-state';
import { KaslijnCard } from './kaslijn-card';
import { MailInvoiceState } from './mail-invoice-state';
import { OdooSyncState } from './odoo-sync-state';
import { VooruitblikEquation } from './vooruitblik-equation';
import { openOfLine, partlyLinked, settledLine } from '../../shared/bank-open';

const ATTENTION_ROWS = 7;
const PHONE_ATTENTION_ROWS = 3;
/** One icon per kind of attention row (critique N9). */
const ATTENTION_ICON: Readonly<Record<AttentionKind, string>> = {
  'vat-deadline': 'calendar', 'unlinked-incoming': 'link', 'old-receivables': 'arrow-in', 'receipts-without-account': 'arrow-in',
  'container-due': 'truck', 'overdue-costs': 'receipt', 'open-credits': 'receipt', 'recurring-due': 'repeat',
  'account-without-reading': 'bank', 'stale-reading': 'bank', 'unbanked-payments': 'bank', 'costs-without-document': 'clip', 'unconfirmed-regimes': 'info',
};
const DAY_MS = 86_400_000;
const euro = new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' });
/** '+ € 1.452,00', '− € 86,73', '€ 0,00'. */
const signed = (value: number): string => (Math.round(value * 100) === 0 ? euro.format(0) : `${value > 0 ? '+' : '−'} ${euro.format(Math.abs(value))}`);

/**
 * Bank, the home of Kosten & bank (spec-bank-forecast §3.1, §3.2): the money
 * on each account, the Geld strip (the four tiles of the old Overzicht with
 * every sub-line), the Kaslijn, and the transactions beside the rail:
 * "Vooruitblik" (the equation; on top of the rail so the first transactions
 * stay above the 1440×900 fold, §3.1), "Vraagt aandacht" and "Laatst
 * geboekt". The phone Bank tab shows the same in iOS form. Every figure of the
 * old Overzicht is here (§3.15).
 */
@Component({
  selector: 'app-bank-cockpit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, EurPipe, Segmented, Sheet, BankAccountCard, BankMovementPanel, KaslijnCard, VooruitblikEquation, BankQuestionCard, BankOddities],
  template: `
    @if (state.desk()) {
      <div class="fin-cockpit">
        @if (single(); as a) {
          <!-- One active account: one light band (account, balance, 30 days, what moved, where it comes from, Beheer) instead of the dark tile and a card. -->
          <section class="wk-card fin-band" aria-label="Rekening">
            <div class="fin-band__id"><span class="fin-acct__icon"><app-icon name="bank" [size]="18" /></span>
              <span><b>{{ a.label }}</b><small>{{ iban(a.account) }}</small></span></div>
            <div class="fin-band__balance">
              <button class="fin-band__open" type="button" [attr.title]="computedSub()" (click)="totalTile()">
                <span class="fin-band__label">Op de bank</span>
                <strong class="fin-band__value">{{ a.currentEur !== null ? (a.currentEur | eur) : 'Nog geen saldo' }}</strong>
              </button>
              <span class="fin-band__age" [class.is-warn]="bankStale()">{{ bandAge() }}@if (bankStale()) { · <button class="wk-link fin-band__check" type="button" (click)="state.checkOrFill(a.account)">controleren</button> }</span>
            </div>
            @if (spark(); as path) {
              <svg class="fin-band__spark" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true"><path class="is-area" [attr.d]="path.area" /><path [attr.d]="path.line" /></svg>
            } @else { <span class="fin-band__spark" aria-hidden="true"></span> }
            <div class="fin-band__moves"><span><small>Vandaag</small><b>{{ signedEur(moves().today) }}</b></span><span><small>Deze week</small><b>{{ signedEur(moves().week) }}</b></span></div>
            <div class="fin-band__status">
              <small>{{ source(a) }}</small>
              <span class="fin-band__pills">
                @if (unlinkedCount()) { <button class="wk-pill tone-warn" type="button" (click)="toTransactions(true)">{{ unlinkedCount() }} te koppelen</button> }
                @else if (activeLines().length) { <span class="wk-pill tone-ok">Alles gekoppeld</span> }
                <button class="wk-link" type="button" (click)="toTransactions(false)">{{ activeLines().length }} {{ activeLines().length === 1 ? 'transactie' : 'transacties' }}</button>
                @if (!a.countsInCash) { <span class="wk-pill wk-pill--outline">telt niet mee in de kasprognose</span> }
                @if (a.currentEur === null) { <button class="wk-link" type="button" (click)="state.checkOrFill(a.account)">Saldo invullen ›</button> }
              </span>
            </div>
            <button class="wk-btn wk-btn--ghost wk-btn--sm fin-band__more" type="button" [attr.aria-label]="a.label + ' beheren'" aria-haspopup="menu" (click)="manage(a, $event)">
              <app-icon name="more" [size]="16" /><span>Beheer</span></button>
          </section>
        } @else {
          <div class="fin-accounts" role="list" aria-label="Bankrekeningen">
            <button class="fin-total" type="button" role="listitem" (click)="totalTile()">
              <span class="fin-total__top"><span>Op de bank</span><small>{{ accountCount() }}</small></span>
              <strong class="fin-total__value">{{ bankKnown() ? (state.currentBankEur() | eur) : 'Nog niet ingesteld' }}</strong>
              @if (bankKnown()) { <span class="fin-total__sub" [class.is-warn]="bankStale() || bankPartial()">{{ bankSub() }}</span> }
              @else { <span class="fin-total__sub fin-total__action">Saldo invullen ›</span> }
              <span class="fin-total__sub" [class.is-warn]="bankStale()">{{ computedSub() }}</span>
              <span class="fin-total__moves"><span><small>Vandaag</small><b>{{ signedEur(moves().today) }}</b></span><span><small>Deze week</small><b>{{ signedEur(moves().week) }}</b></span></span>
            </button>
            @for (account of state.accountsView(); track account.account) {
              <app-bank-account-card role="listitem" [account]="account" />
            } @empty {
              <div class="fin-acct fin-acct--empty"><p>Nog geen actieve rekening</p><button class="wk-btn wk-btn--sm wk-btn--primary" type="button" (click)="state.openBank(null)">Rekening toevoegen</button></div>
            }
          </div>
        }
        <!-- Vraag het je bank (2026-12-10): under the account, only when the server has the AI. -->
        <app-bank-question [field]="true" place="bank" />

        <section class="wk-card fin-geld" aria-label="Geld">
          <button class="fin-geld__cell" type="button" (click)="state.go({ view: 'open' }, 'push')">
            <span class="fin-geld__label">Te betalen @if (payWarn()) { <i class="wk-dot tone-warn" aria-label="Er staat een oude kost open"></i> }<app-icon name="chevron-right" [size]="14" /></span>
            <strong class="fin-geld__value">Nu {{ state.payableTotals().nowEur | eur }}</strong>
            <span class="fin-geld__sub">+ {{ state.payableTotals().soonEur | eur }} binnenkort · {{ state.payableTotals().laterEur | eur }} later{{ containersExpected() ? ' (verwacht)' : '' }}</span>
            @if (state.containersLoading()) { <span class="fin-geld__sub">Containers worden geladen…</span> }
          </button>
          <button class="fin-geld__cell" type="button" (click)="state.go({ view: 'incoming' }, 'push')">
            <span class="fin-geld__label">Te ontvangen<app-icon name="chevron-right" [size]="14" /></span>
            <strong class="fin-geld__value">{{ state.openInvoices().totalEur | eur }}</strong>
            <span class="fin-geld__sub">{{ state.openInvoices().count }} {{ state.openInvoices().count === 1 ? 'factuur' : 'facturen' }} · {{ state.incomingThisMonth().grossReceivedEur | eur }} ontvangen deze maand</span>
            @if (state.openInvoices().creditNoteEur > 0) { <span class="fin-geld__sub fin-geld__sub--credit">{{ state.openInvoices().creditNoteEur | eur: 0 }} tegoed af te handelen</span> }
          </button>
          <button class="fin-geld__cell" type="button" (click)="state.go({ view: 'costs', period: 'month' }, 'push')">
            <span class="fin-geld__label">Uitgegeven deze maand<app-icon name="chevron-right" [size]="14" /></span>
            <strong class="fin-geld__value">{{ spent().monthEur | eur }}</strong>
            <span class="fin-geld__sub">excl. btw · {{ spent().yearEur | eur }} dit jaar</span>
          </button>
          <button class="fin-geld__cell" type="button" (click)="state.openVatReturn(vatTile().year, vatTile().quarter)">
            <span class="fin-geld__label">{{ vatTile().label }}<app-icon name="chevron-right" [size]="14" /></span>
            <strong class="fin-geld__value">{{ vatTile().amount | eur }}</strong>
            <span class="fin-geld__sub" [class.is-warn]="vatTile().pending > 0">{{ vatTile().sub }}</span>
          </button>
        </section>

        <!--
          The work: Vraagt aandacht first in the DOM (it leads the rail at 1440 and the page at 1100), then the Kaslijn and
          the transactions, then the Vooruitblik and Laatst geboekt; the grid places them, so the tab order is the reading order.
        -->
        <div class="fin-cockpit__cols">
          <div class="fin-cockpit__attn">
            <section class="wk-card fin-attention" aria-labelledby="fin-attention-title">
              <header class="wk-card__head"><h2 class="wk-card__title" id="fin-attention-title">Vraagt aandacht</h2>@if (state.attention().length) { <span class="wk-pill">{{ state.attention().length }}</span> }</header>
              @if (state.attention().length) {
                <ul class="fin-attention__list">
                  @for (item of attention(); track item.id) {
                    <li class="fin-attention__row" [class.has-action]="!!trailVerb(item)">
                      <button class="fin-attention__open" type="button" [attr.aria-label]="item.title" (click)="open(item)"></button>
                      <span [class]="'fin-attention__icon ' + toneClass(item)"><app-icon [name]="iconOf(item)" [size]="16" /></span>
                      <span class="fin-attention__text"><b>{{ item.title }}</b><small>{{ item.detail }}</small>
                        @if (item.split) { <small class="fin-attention__amount">{{ splitText(item) }}</small> }
                        @else if (item.amountEur !== null) { <small class="fin-attention__amount">{{ item.amountEur | eur }}</small> }
                        @if (mailKind(item); as kind) { <button class="wk-link fin-attention__mail" type="button" (click)="mail?.openBatch(kind)"><app-icon name="mail" [size]="13" />Zoek in mail</button> }</span>
                      @if (trailVerb(item); as verb) {
                        <button class="wk-btn wk-btn--sm fin-attention__act" type="button" [disabled]="item.action === 'book' && state.booking()" (click)="act(item)">{{ verb }}</button>
                      } @else { <app-icon class="fin-attention__chev" name="chevron-right" [size]="15" /> }
                    </li>
                  }
                </ul>
                @if (state.attention().length > attentionRows) { <button class="wk-link fin-attention__more" type="button" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">{{ expanded() ? 'Toon minder' : 'Toon alle ' + state.attention().length }}</button> }
              } @else if (!oddCount()) {
                <div class="wk-empty"><span class="wk-empty__icon"><app-icon name="tick" [size]="22" /></span><p class="wk-empty__title">Alles bijgewerkt</p><p class="wk-empty__text">Niets vraagt nu je aandacht.</p></div>
              }
              <!-- Opvallend (2026-12-10): rules over the bank, each with its action and Klopt zo. -->
              <app-bank-oddities />
            </section>
          </div>
          <div class="fin-cockpit__main">
            <app-kaslijn-card />
            <section class="wk-card fin-cockpit__tx" aria-labelledby="fin-cockpit-tx">
              <header class="fin-cockpit__tx-head">
                <h2 class="wk-card__title" id="fin-cockpit-tx">Transacties</h2>
                <app-segmented label="Transacties" [options]="streamOptions()" [value]="streamValue()" (changed)="pickStream($event)" />
                @if (exactCount(); as count) { <button class="wk-btn wk-btn--sm fin-cockpit__exact" type="button" (click)="state.exactLinksOpen.set(true)"><app-icon name="link" [size]="14" />{{ count }} {{ count === 1 ? 'exacte suggestie' : 'exacte suggesties' }} koppelen</button> }
                @else { <button class="wk-link fin-cockpit__exact" type="button" (click)="toTransactions(false)">Alle transacties ›</button> }
              </header>
              <app-bank-movement-panel mode="compact" />
            </section>
          </div>
          <div class="fin-cockpit__rail">
            <section class="wk-card fin-outlook" aria-labelledby="fin-outlook-title">
              <header class="wk-card__head"><h2 class="wk-card__title" id="fin-outlook-title">Vooruitblik</h2>
                <span class="wk-pill" [class.tone-warn]="!outlookComplete()" [class.tone-ok]="outlookComplete()">{{ outlookComplete() ? 'volledig' : 'onvolledig' }}</span></header>
              <div class="fin-outlook__body"><app-vooruitblik-equation [compact]="true" /></div>
            </section>
            <section class="wk-card fin-recent" aria-labelledby="fin-recent-title">
              <header class="wk-card__head"><h2 class="wk-card__title" id="fin-recent-title">Laatst geboekt</h2><button class="wk-link wk-card__trail" type="button" (click)="state.go({ view: 'costs' }, 'push')">Alle uitgaven ›</button></header>
              @for (row of recent(); track row.key) {
                <button class="fin-recent__row" type="button" (click)="openRow(row)">
                  <span class="fin-recent__day">{{ day(row.date) }}</span>
                  <span class="fin-recent__text"><b>{{ recentTitle(row) }}</b><small>{{ recentSub(row) }}</small></span>
                  <span class="fin-recent__amount">{{ row.amountEur | eur }}</span>
                </button>
              } @empty { <p class="wk-empty__text fin-recent__empty">Nog niets geboekt. Boek de beurs, de boekhouder of de huur met Kost boeken.</p> }
            </section>
          </div>
        </div>
      </div>
    } @else {
      @if (single(); as a) {
        <!--
          One account: the account lives in the hero (what its carousel card said moves here: excluded from the forecast,
          Alles gekoppeld, its own first balance); the full-cover button opens Transacties, the ⋯ and the capsule sit above it.
        -->
        <div class="ios-hero fin-hero fin-hero--one">
          <button class="fin-hero__open" type="button" [attr.aria-label]="a.currentEur !== null ? 'Transacties van ' + a.label : 'Saldo invullen voor ' + a.label" (click)="heroTap(a)"></button>
          <div class="fin-hero__acct"><span>{{ a.label }}</span><small>{{ iban(a.account) }}</small></div>
          <div class="ios-hero__value">{{ a.currentEur !== null ? (a.currentEur | eur) : 'Nog niet ingesteld' }}</div>
          <div class="ios-hero__sub" [class.is-warn]="bankStale()">{{ a.currentEur !== null ? 'Op de bank · ' + bandAge() : 'Tik om je saldo in te vullen' }}</div>
          <div class="fin-hero__moves"><span><small>Vandaag</small><b>{{ signedEur(moves().today) }}</b></span><span><small>Deze week</small><b>{{ signedEur(moves().week) }}</b></span>
            <span><small>Transacties</small><b>{{ activeLines().length }}</b></span></div>
          <div class="fin-hero__foot"><span class="fin-hero__meta"><small>{{ source(a) }}</small>
              @if (!a.countsInCash) { <span class="fin-hero__pill">telt niet mee in de kasprognose</span> }</span>
            @if (unlinkedCount()) { <button class="fin-hero__link fin-hero__tap" type="button" (click)="toTransactions(true)"><b>{{ unlinkedCount() }}</b> te koppelen<app-icon name="chevron-right" [size]="14" /></button> }
            @else if (activeLines().length) { <span class="fin-hero__done"><app-icon name="tick" [size]="14" />Alles gekoppeld</span> }</div>
          <button class="fin-hero__more" type="button" aria-label="Rekening beheren" aria-haspopup="menu" (click)="manage(a, null)"><app-icon name="more" [size]="18" /></button>
        </div>
      } @else {
        <button class="ios-hero fin-hero" type="button" (click)="totalTile()">
          <span class="ios-hero__label">Op de bank · {{ accountCount() }}</span>
          <div class="ios-hero__value">{{ bankKnown() ? (state.currentBankEur() | eur) : 'Nog niet ingesteld' }}</div>
          <div class="ios-hero__sub" [class.is-warn]="bankStale() || bankPartial()">{{ bankKnown() ? bankSub() : 'Tik om je saldo in te vullen' }}</div>
          <div class="fin-hero__moves"><span><small>Vandaag</small><b>{{ signedEur(moves().today) }}</b></span><span><small>Deze week</small><b>{{ signedEur(moves().week) }}</b></span></div>
          <app-icon class="ios-hero__chev" name="chevron-right" [size]="18" />
        </button>
        <div class="fin-carousel" role="list" aria-label="Bankrekeningen">
          @for (account of state.accountsView(); track account.account) { <app-bank-account-card role="listitem" [account]="account" /> }
        </div>
      }
      <app-bank-question [field]="true" place="bank" />
      <div class="ios-widgets fin-widgets">
        <button class="ios-widget" type="button" (click)="state.go({ view: 'open' }, 'push')">
          <span class="ios-widget__label"><span class="ios-tile ios-tile--soft tone-warn"><app-icon name="arrow-out" [size]="14" /></span>Nu te betalen</span>
          <span class="ios-widget__value fin-widget__value">{{ state.payableTotals().nowEur | eur }}</span>
          <span class="fin-widget__sub">{{ state.containersLoading() ? 'Containers worden geladen…' : '+ ' + (state.payableTotals().soonEur | eur: 0) + ' binnenkort · ' + (state.payableTotals().laterEur | eur: 0) + ' later' + (containersExpected() ? ' (verwacht)' : '') }}</span>
        </button>
        <button class="ios-widget" type="button" (click)="state.go({ view: 'incoming' }, 'push')">
          <span class="ios-widget__label"><span class="ios-tile ios-tile--soft tone-ok"><app-icon name="arrow-in" [size]="14" /></span>Te ontvangen</span>
          <span class="ios-widget__value fin-widget__value">{{ state.openInvoices().totalEur | eur }}</span>
          <span class="fin-widget__sub">{{ state.openInvoices().count }} {{ state.openInvoices().count === 1 ? 'factuur' : 'facturen' }} · {{ state.incomingThisMonth().grossReceivedEur | eur: 0 }} ontvangen deze maand@if (state.openInvoices().creditNoteEur > 0) { · {{ state.openInvoices().creditNoteEur | eur: 0 }} tegoed af te handelen }</span>
        </button>
        <button class="ios-widget" type="button" (click)="state.go({ view: 'costs', period: 'month' }, 'push')">
          <span class="ios-widget__label"><span class="ios-tile ios-tile--soft tone-teal"><app-icon name="receipt" [size]="14" /></span>Uitgegeven</span>
          <span class="ios-widget__value fin-widget__value">{{ spent().monthEur | eur }}</span>
          <span class="fin-widget__sub">deze maand excl. btw · {{ spent().yearEur | eur: 0 }} dit jaar</span>
        </button>
        <button class="ios-widget" type="button" (click)="state.openVatReturn(vatTile().year, vatTile().quarter)">
          <span class="ios-widget__label"><span class="ios-tile ios-tile--soft tone-plum"><app-icon name="analytics" [size]="14" /></span>{{ vatTile().label }}</span>
          <span class="ios-widget__value fin-widget__value">{{ vatTile().amount | eur }}</span>
          <span class="fin-widget__sub" [class.fin-warn-text]="vatTile().pending > 0">{{ vatTile().sub }}</span>
        </button>
      </div>
      <section class="ios-section">
        <div class="ios-section__head"><h2>Vraagt aandacht</h2></div>
        @if (state.attention().length || !oddCount()) {
        <div class="ios-group ios-group--icons fin-attention-phone">
          @for (item of phoneAttention(); track item.id) {
            <button class="ios-cell ios-cell--tall" type="button" (click)="open(item)">
              <span class="ios-cell__lead"><span [class]="'ios-tile ios-tile--lg ios-tile--soft ' + toneClass(item)"><app-icon [name]="iconOf(item)" [size]="18" /></span></span>
              <span class="ios-cell__body"><span class="ios-cell__title ios-cell__title--2">{{ item.title }}</span><span class="ios-cell__sub fin-wrap">{{ item.split ? splitText(item) : item.detail }}</span></span>
              <span class="ios-cell__trail"><span class="ios-cell__value">{{ phoneTrail(item) }}</span></span>
              <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
            </button>
            @if (mailKind(item); as kind) {
              <!-- Zoek in mail (2026-12-10): the invoices of these transactions or costs, one search after another; nothing is booked. -->
              <button class="ios-cell" type="button" (click)="mail?.openBatch(kind)">
                <span class="ios-cell__lead"><span class="ios-tile ios-tile--lg ios-tile--soft tone-blue"><app-icon name="mail" [size]="18" /></span></span>
                <span class="ios-cell__body"><span class="ios-cell__title">Facturen zoeken in mail</span></span>
                <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
              </button>
            }
          } @empty {
            @if (!oddCount()) {
              <div class="ios-cell"><span class="ios-cell__lead"><span class="ios-tile ios-tile--lg tone-ok"><app-icon name="tick" [size]="18" /></span></span><span class="ios-cell__body"><span class="ios-cell__title">Alles bijgewerkt</span></span></div>
            }
          }
          @if (state.attention().length > phoneRows) { <button class="ios-cell ios-cell--action" type="button" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">{{ expanded() ? 'Toon minder' : 'Toon alle ' + state.attention().length }}</button> }
        </div>
        }
        <app-bank-oddities />
      </section>
      <app-kaslijn-card />
      @if (toLink().length) {
        <section class="ios-section">
          <div class="ios-section__head"><h2>Te koppelen · {{ unlinkedCount() }}</h2><button class="ios-section__link" type="button" (click)="toTransactions(true)">Alle</button></div>
          <div class="ios-group">
            @for (line of toLink(); track line.id) {
              @let c = capsule(line);
              <!-- Only the row he just linked leaves with a motion; a quiet reload or a sync swaps rows without one (contract §1.5). -->
              <div class="fin-txrow" [class.fin-txrow--action]="c.label !== 'Bekijk'" [animate.leave]="leaving() === line.id ? 'mo-leave' : ''">
                <button class="fin-txrow__open" type="button" (click)="state.openLine(line.id)" [attr.aria-label]="lineTitle(line) + ', ' + (c.suggested ? 'suggestie' : 'te koppelen') + ': openen'">
                  <span class="fin-txrow__title">{{ lineTitle(line) }}</span>
                  <span class="fin-txrow__amount" [class.wk-amount--in]="line.amountEur > 0">{{ line.amountEur > 0 ? '+' : '−' }} {{ abs(line.amountEur) | eur }}</span>
                  <span class="fin-txrow__sub"><b [class]="'fin-txrow__st ' + (c.suggested ? 'is-sug' : 'is-open')">{{ c.suggested ? 'Suggestie' : 'Te koppelen' }}</b> · @if (partly(line)) {<span class="fin-tx__open">{{ openText(line) }}</span> · }@if (!c.suggested && mail?.lineMatch(line)) {<b class="fin-cockpit__mail">Factuur in je mail</b>} @else { <span>{{ c.target }}</span> }</span>
                </button>
                @if (c.label !== 'Bekijk') {
                  <button class="ios-capsule ios-capsule--sm ios-capsule--accent" type="button" [disabled]="state.linking() !== null" (click)="runCapsule(line)">{{ c.label }}</button>
                }
              </div>
            }
            @if (exactCount(); as count) { <button class="ios-cell ios-cell--action" type="button" (click)="state.exactLinksOpen.set(true)">{{ count }} {{ count === 1 ? 'exacte suggestie' : 'exacte suggesties' }} koppelen</button> }
          </div>
        </section>
      }
      <section class="ios-section">
        <div class="ios-section__head"><h2>Laatst geboekt</h2></div>
        <div class="ios-group">
          @for (row of recent().slice(0, 5); track row.key) {
            <button class="ios-cell fin-recent-cell" type="button" (click)="openRow(row)">
              <span class="ios-cell__body"><span class="ios-cell__title fin-wrap">{{ recentTitle(row) }}</span><span class="ios-cell__sub fin-wrap">{{ day(row.date) }} · {{ recentSub(row) }}</span></span>
              <span class="ios-cell__trail"><span class="ios-cell__value ios-cell__value--strong">{{ row.amountEur | eur }}</span></span>
            </button>
          }
          <button class="ios-cell ios-cell--action" type="button" (click)="state.go({ view: 'costs' }, 'push')">Alle uitgaven</button>
        </div>
      </section>
      <div class="ios-group fin-ios-single">
        <button class="ios-cell" type="button" (click)="state.openAnalysis()">
          <span class="ios-cell__body"><span class="ios-cell__title">Rapportage</span><span class="ios-cell__sub ios-cell__sub--2">Per categorie, per maand, de btw-aangifte</span></span>
          <app-icon class="ios-cell__chev" name="chevron-right" [size]="16" />
        </button>
      </div>
      @if (state.outlookOpen()) {
        <app-sheet variant="ios" title="Vooruitblik" (closed)="state.outlookOpen.set(false)">
          <div body class="fin-sheet">
            <app-vooruitblik-equation />
            <button class="ios-capsule ios-capsule--tinted fin-sheet__link" type="button" (click)="toForecast()">Per dag in Kasprognose ›</button>
          </div>
        </app-sheet>
      }
    }
  `,
  styles: `
    .fin-cockpit__mail { color: var(--ai-ink); font-weight: 650; }
    .fin-attention__mail { position: relative; z-index: 1; justify-self: start; margin-top: 2px; pointer-events: auto; font-size: 12px; }
  `,
})
export class BankCockpit {
  readonly state = inject(FinanceState);
  private readonly sync = inject(OdooSyncState);
  private readonly router = inject(Router);
  readonly movementPanel = viewChild(BankMovementPanel);
  private readonly assist = inject(BankAssistState, { optional: true });
  /** Zoek in mail (2026-12-10) on "nog te koppelen" (the outgoing ones) and "kosten zonder factuur of bon". */
  readonly mail = inject(MailInvoiceState, { optional: true });
  mailKind(item: AttentionItem): 'line' | 'cost' | null {
    if (item.kind === 'unlinked-incoming') return this.mail?.lineTargets().length ? 'line' : null;
    if (item.kind === 'costs-without-document') return this.mail?.costTargets().length ? 'cost' : null;
    return null;
  }
  /** The Opvallend rows below the attention list: with any, "Alles bijgewerkt" steps aside. */
  readonly oddCount = computed(() => this.assist?.oddities().length ?? 0);
  /** "Toon alle n" unfolds the list; "Toon minder" folds it back to the first rows. */
  readonly expanded = signal(false);
  readonly attentionRows = ATTENTION_ROWS;
  readonly phoneRows = PHONE_ATTENTION_ROWS;
  readonly limit = computed(() => (this.expanded() ? Infinity : ATTENTION_ROWS));
  readonly phoneLimit = computed(() => (this.expanded() ? Infinity : PHONE_ATTENTION_ROWS));
  readonly attention = computed(() => this.state.attention().slice(0, this.limit()));
  readonly phoneAttention = computed(() => this.state.attention().slice(0, this.phoneLimit()));

  /**
   * The rail's Vooruitblik pill: every account has a reading, the containers are in, nothing failed to load, and no
   * transaction probably paid an open item already (it would count twice until it is linked).
   */
  readonly outlookComplete = computed(() => this.bankKnown() && !this.state.accountsView().some((account) => !account.reading)
    && !this.state.containersLoading() && !this.state.loadErrors().length && !this.state.kaslijn().likelyPaid.length);
  /** The one active account (the band on a desk, the hero on a phone); null with none or several. */
  readonly single = computed<AccountView | null>(() => { const accounts = this.state.accountsView(); return accounts.length === 1 ? accounts[0] : null; });
  /** "gecontroleerd vandaag | gisteren | n dagen geleden"; "nog geen saldo" without a reading. */
  readonly bandAge = computed(() => {
    const age = this.single()?.ageDays;
    if (age === null || age === undefined) return 'nog geen saldo';
    return `gecontroleerd ${age === 0 ? 'vandaag' : age === 1 ? 'gisteren' : age + ' dagen geleden'}`;
  });
  /** The band's 30-day sparkline: the line and the area under it (the account card's data). */
  readonly spark = computed<{ line: string; area: string } | null>(() => {
    const account = this.single();
    if (!account) return null;
    const input = this.state.cashInput();
    const today = this.state.today();
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * DAY_MS).toISOString().slice(0, 10);
    const values = [...dayEndBalances(input.movements, input.accounts, [account.account], from, today).values()];
    const known = values.filter((value): value is number => value !== null);
    if (known.length < 2) return null;
    const low = Math.min(...known), high = Math.max(...known), span = high - low || 1;
    const points = values.map((value, index) => value === null ? null : [(index / (values.length - 1)) * 120, 37 - ((value - low) / span) * 33] as const);
    let line = '', pen = false, first: number | null = null, last = 0;
    points.forEach((point) => {
      if (!point) { pen = false; return; }
      line += `${pen ? 'L' : 'M'}${point[0].toFixed(1)},${point[1].toFixed(1)}`;
      pen = true; first ??= point[0]; last = point[0];
    });
    const area = `${line.replace(/M/g, (match, offset) => (offset === 0 ? 'M' : 'L'))}L${last.toFixed(1)},40L${(first ?? 0).toFixed(1)},40Z`;
    return { line, area };
  });
  /** Te betalen holds expected container amounts: soon (dated by the Kaslijn) or later. */
  readonly containersExpected = computed(() => !!(this.state.payableTotals().containerSoonEur || this.state.payableTotals().containerLaterEur));
  readonly bankKnown = computed(() => this.state.bankLedger().accounts.some((account) => account.currentEur !== null));
  readonly bankStale = computed(() => this.state.accountsView().some((account) => account.ageDays !== null && account.ageDays > 14));
  /** "deels bekend": an active account still has no reading, so the total leaves it out. */
  readonly bankPartial = computed(() => this.bankKnown() && this.state.accountsView().some((account) => !account.reading));
  readonly accountCount = computed(() => { const n = this.state.accountsView().length; return `${n} ${n === 1 ? 'rekening' : 'rekeningen'}`; });
  /** Today's Overzicht sub-line, verbatim. */
  readonly bankSub = computed(() => {
    const accounts = this.state.accountsView();
    if (!accounts.length || !this.bankKnown()) return 'Saldo invullen';
    const missing = accounts.filter((account) => !account.reading).length;
    if (missing) return `deels bekend · ${missing} ${missing === 1 ? 'rekening' : 'rekeningen'} zonder saldo`;
    const newest = Math.min(...accounts.map((account) => account.ageDays ?? 999));
    const when = newest === 0 ? 'vandaag' : newest === 1 ? 'gisteren' : `${newest} dagen geleden`;
    return `${accounts.length} ${accounts.length === 1 ? 'rekening' : 'rekeningen'} · gecontroleerd ${when}`;
  });
  /** The account home's "Berekend uit je saldo's en bewegingen", in today's words. */
  readonly computedSub = computed(() => {
    const ages = this.state.accountsView().map((account) => account.ageDays).filter((age): age is number => age !== null);
    if (!ages.length) return 'Nog geen saldo ingevuld';
    const newest = Math.min(...ages);
    return `Berekend uit je saldo's en transacties · laatst gecontroleerd ${newest === 0 ? 'vandaag' : newest === 1 ? 'gisteren' : newest + ' dagen geleden'}`;
  });
  /** What moved today and since Monday on the active accounts. */
  readonly moves = computed(() => {
    const today = this.state.today();
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = new Date(Date.parse(`${today}T00:00:00Z`) - weekday * 86_400_000).toISOString().slice(0, 10);
    const active = new Set(this.state.accountsView().map((account) => account.account));
    let day = 0, week = 0;
    for (const move of this.state.cashInput().movements) {
      if (!active.has(move.account)) continue;
      const cents = Math.round(move.amountEur * 100);
      if (move.day === today) day += cents;
      if (move.day >= monday && move.day <= today) week += cents;
    }
    return { today: day / 100, week: week / 100 };
  });
  /** An open cost past its due day (its own Vervalt op, else 30 days after its date): the attention row's rule. */
  readonly payWarn = computed(() => this.state.openCosts().some((cost) => cost.openEur > 0 && costLateDays(cost, this.state.today()) > 0));
  readonly spent = computed(() => {
    const today = this.state.today();
    const month = periodRange('month', today).from;
    const year = periodRange('year', today).from;
    /* What Rapportage › Kosten counts (expenseOf: excl. plus the VAT that is not deductible), so the two months agree. */
    const sum = (from: string): number => Math.round(this.state.costs().filter((cost) => cost.date >= from && cost.date <= today)
      .reduce((total, cost) => total + expenseOf(cost) * 100, 0)) / 100;
    return { monthEur: sum(month), yearEur: sum(year) };
  });
  /**
   * The return the attention row and the Btw-aangifte open on (the closed quarter until its filing day, then the
   * running one), in today's words: "{in je voordeel|te betalen} · Q{q} · indienen vóór {d mmm}{ · {n} te bevestigen}";
   * "Btw vorig kwartaal" while that is the closed quarter.
   */
  readonly vatTile = computed(() => {
    const result = this.state.vatReturnCurrent();
    const favour = result.totals.refundEur > 0;
    const pending = result.unconfirmedCount + result.unknown.length + result.openClearanceCount;
    const running = quarterOf(this.state.today());
    return {
      year: result.year, quarter: result.quarter, pending,
      label: running.year === result.year && running.quarter === result.quarter ? 'Btw dit kwartaal' : 'Btw vorig kwartaal',
      amount: favour ? result.totals.refundEur : result.totals.payableEur,
      sub: `${favour ? 'in je voordeel' : 'te betalen'} · Q${result.quarter} · indienen vóór ${dayMonth(result.filingDeadline)}${pending ? ` · ${pending} te bevestigen` : ''}`,
    };
  });
  /**
   * Company costs and container payments dated today or earlier, the last booked first: a cost by when it was booked
   * (createdAt), a container payment (no booking moment) by its day; the ledger's own order breaks ties.
   */
  readonly recent = computed(() => this.state.ledger().filter((row) => row.date <= this.state.today())
    .map((row, index) => ({ row, index, at: Date.parse(row.cost?.createdAt ?? '') || Date.parse(`${row.date}T00:00:00Z`) || 0 }))
    .sort((a, b) => b.at - a.at || a.index - b.index).slice(0, 6).map(({ row }) => row));

  /* the transactions beside the rail */
  readonly activeLines = computed(() => this.state.bankStatements().filter((line) => this.state.officialBankLine(line) && !this.state.archivedBankLine(line)));
  readonly unlinkedCount = computed(() => this.activeLines().filter((line) => !settledLine(line)).length);
  readonly exactCount = computed(() => this.activeLines().filter((line) => this.state.suggestions().get(line.id)?.exact).length);
  /** The compact list's filter; "Te koppelen" carries its warn dot only (its count is on the sidebar and the status bar), so the head stays one line. */
  readonly streamOptions = computed<SegmentOption[]>(() => [{ id: '', label: 'Alles' }, { id: 'in', label: 'In', ariaLabel: 'Inkomend' }, { id: 'out', label: 'Uit', ariaLabel: 'Uitgaand' },
    { id: 'unlinked', label: 'Te koppelen', dot: this.unlinkedCount() ? 'warn' : null }]);
  readonly streamValue = computed(() => {
    const panel = this.movementPanel();
    if (!panel) return '';
    return panel.linkFilter() === 'UNLINKED_IN' ? 'unlinked' : panel.directionFilter() === 'INCOMING' ? 'in' : panel.directionFilter() === 'OUTGOING' ? 'out' : '';
  });
  pickStream(value: string): void {
    const panel = this.movementPanel();
    if (!panel) return;
    panel.linkFilter.set(value === 'unlinked' ? 'UNLINKED_IN' : 'ALL');
    panel.directionFilter.set(value === 'in' ? 'INCOMING' : value === 'out' ? 'OUTGOING' : 'ALL');
  }
  /** A partly linked line: "€ 75,50 te koppelen" beside its whole amount (2026-12-17). */
  partly(line: BankStatementLine): boolean { return partlyLinked(line); }
  openText(line: BankStatementLine): string { return `${formatEuro(Math.abs(openOfLine(line)))} te koppelen`; }
  /** Phone "Te koppelen": the four newest lines still to link. */
  readonly toLink = computed(() => this.activeLines().filter((line) => !settledLine(line))
    .sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt) || b.id - a.id).slice(0, 4));
  /** The phone capsule of a line: Koppel (a match that changes nothing but the date), Bekijk, Boek (a cost pattern); Bekijk without a match. */
  capsule(line: BankStatementLine): { label: 'Koppel' | 'Bekijk' | 'Boek'; suggested: boolean; target: string } {
    const suggestion = this.state.suggestions().get(line.id);
    if (!suggestion) return { label: 'Bekijk', suggested: false, target: bankTextOf(line).sub || 'nog geen match' };
    if (suggestion.target.kind === 'cost-pattern' || suggestion.target.kind === 'container-fee') return { label: 'Boek', suggested: true, target: suggestion.target.label };
    const quick = suggestion.exact;
    return { label: quick ? 'Koppel' : 'Bekijk', suggested: true, target: suggestion.target.title };
  }
  /** The Te koppelen row he is linking with its capsule: the one row that leaves with mo-leave. */
  readonly leaving = signal<number | null>(null);
  async runCapsule(line: BankStatementLine): Promise<void> {
    const suggestion = this.state.suggestions().get(line.id);
    const capsule = this.capsule(line);
    if (!suggestion || capsule.label === 'Bekijk') { this.state.openLine(line.id); return; }
    if (suggestion.target.kind === 'cost-pattern') { this.state.bookPattern(line, suggestion.target.costId); return; }
    if (suggestion.target.kind === 'container-fee') { await this.state.bookContainerFee(line, suggestion.target.orderId); return; }
    if (!isLinkTarget(suggestion.target)) { this.state.openLine(line.id); return; }
    this.leaving.set(line.id);
    try { await this.state.linkLine(line, suggestion.target); } finally { if (this.leaving() === line.id) this.leaving.set(null); }
  }

  /** "{n} rekeningen · {m} te koppelen · {k} met exacte suggestie · {a} punten vragen aandacht · Odoo opgehaald 08:12". */
  readonly status = computed(() => {
    const n = this.state.accountsView().length, attention = this.state.attention().length;
    const at = this.sync.lastSuccessAt();
    return [`${n} ${n === 1 ? 'rekening' : 'rekeningen'}`, `${this.unlinkedCount()} te koppelen`, `${this.exactCount()} met exacte suggestie`,
      `${attention} ${attention === 1 ? 'punt vraagt' : 'punten vragen'} aandacht`,
      ...(this.state.hasOdooAccounts() && at ? [`Odoo opgehaald ${syncMoment(at, this.state.today())}`] : []),
    ].join(' · ');
  });

  totalTile(): void {
    if (this.bankKnown()) this.toTransactions(false);
    else this.state.openBank(null);
  }
  /** The one-account hero: Transacties, or without a balance yet that account's own first reading (not a blank form). */
  heroTap(a: AccountView): void {
    if (a.currentEur === null) this.state.checkOrFill(a.account);
    else this.toTransactions(false);
  }
  toTransactions(unlinked: boolean): void {
    this.state.go({ view: 'bank', tab: 'movements', account: '', link: unlinked ? 'unlinked' : '', dir: '', q: '', period: 'all', from: '', to: '' }, 'push');
  }
  toForecast(): void { this.state.outlookOpen.set(false); void this.router.navigate(['/analyses/cash']); }

  act(item: AttentionItem): void {
    if (item.kind === 'vat-deadline') { this.state.openVatReturn(Number(item.target.year), Number(item.target.quarter)); return; }
    switch (item.action) {
      case 'book': void this.state.bookNow(); break;
      case 'check': if (item.accountKey) this.state.checkOrFill(item.accountKey); break;
      case 'fill': this.state.openBank(null, item.accountKey ?? ''); break;
      case 'unbanked': this.state.go(item.target, 'push'); this.state.unbankedOpen.set(true); break;
      default: this.state.go(item.target, 'push');
    }
  }
  phoneLabel(item: AttentionItem): string {
    return item.action === 'book' ? 'Nu boeken' : item.action === 'link' ? 'Koppel' : item.action === 'check' ? 'Controleer' : item.actionLabel;
  }
  /**
   * The phone row's trail: the verb of a row that does something (link, check, fill); null for a row that only
   * opens its list (no action, 'unbanked', or 'book': a tap opens Vaste kosten, whose banner books after a confirm),
   * which shows its figure there as before (the whole row stays the button).
   */
  phoneVerb(item: AttentionItem): string | null {
    return item.action === null || item.action === 'unbanked' || item.action === 'book' ? null : this.phoneLabel(item);
  }
  /** A desk row's own button: only a row whose action does something (Koppelen, Nu boeken, Controleren, Saldo invullen). */
  trailVerb(item: AttentionItem): string | null {
    return item.action === 'link' ? 'Koppelen' : item.action === 'book' ? 'Nu boeken' : item.action === 'check' ? 'Controleren' : item.action === 'fill' ? 'Saldo invullen' : null;
  }
  /** The whole row (desk) and the phone cell: it opens the row's list (a booking row opens Vaste kosten; only the desk row's own button books). */
  open(item: AttentionItem): void {
    if (item.action === 'book') this.state.go(item.target, 'push');
    else this.act(item);
  }
  iconOf(item: AttentionItem): string { return ATTENTION_ICON[item.kind] ?? 'info'; }
  /** "in € 19.077,13 · uit € 203.349,07", a zero side left out. */
  splitText(item: AttentionItem): string {
    const split = item.split;
    if (!split) return '';
    return [split.inEur ? `in ${euro.format(split.inEur)}` : '', split.outEur ? `uit ${euro.format(split.outEur)}` : ''].filter(Boolean).join(' · ');
  }
  /** The phone trail: the verb, or "nog 9 d" for the VAT deadline, or the figure, or the count. */
  phoneTrail(item: AttentionItem): string {
    const verb = this.phoneVerb(item);
    if (verb) return verb;
    if (item.kind === 'vat-deadline') return item.dueInDays ? `nog ${item.dueInDays} d` : 'vandaag';
    return item.amountEur !== null ? euro.format(item.amountEur) : String(item.count);
  }
  toneClass(item: AttentionItem): string {
    return item.tone === 'danger' ? 'tone-danger' : item.tone === 'warn' ? 'tone-warn' : 'tone-blue';
  }
  openRow(row: CostLedgerRow): void {
    if (row.cost?.id) this.state.inspectItem({ kind: 'cost', id: row.cost.id });
    else if (row.payment) this.state.inspectItem({ kind: 'container', id: row.payment.orderId });
  }
  day(date: string): string { return dayMonth(date); }
  iban(key: string): string { return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(key) ? key.match(/.{1,4}/g)!.join(' ') : key; }
  /** "Via Odoo · opgehaald 15 okt" or "Handmatig · saldo 2 d geleden gecontroleerd" (the account card's words). */
  source(a: AccountView): string {
    if (a.source === 'ODOO') {
      const at = this.sync.lastSuccessAt();
      if (!at) return 'Via Odoo · nog niet opgehaald';
      const moment = syncMoment(at, this.state.today());
      return `Via Odoo · opgehaald ${/^\d{2}:\d{2}$/.test(moment) ? 'vandaag ' + moment : moment}`;
    }
    if (!a.reading || a.ageDays === null) return 'Handmatig · nog geen saldo gecontroleerd';
    return `Handmatig · saldo ${a.ageDays === 0 ? 'vandaag' : a.ageDays + ' d geleden'} gecontroleerd`;
  }
  /** The account's ⋯ (Beheer): the card's menu, anchored under the button on a desk. */
  manage(a: AccountView, event: MouseEvent | null): void {
    const rect = event ? (event.currentTarget as HTMLElement).getBoundingClientRect() : null;
    this.state.accountMenu(a, rect && this.state.desk() ? { x: rect.left, y: rect.bottom + 6 } : null);
  }
  /** A bank line's clean title (bankTextOf): the merchant or the counterparty. */
  lineTitle(line: BankStatementLine): string { return bankTextOf(line).title; }
  /** Laatst geboekt: a container payment under its container's name; a cost under its description. */
  recentTitle(row: CostLedgerRow): string {
    const payment = row.payment;
    return payment ? containerName({ id: payment.orderId, number: payment.orderNumber, alias: payment.orderAlias }) : row.description;
  }
  /** "Container · Leverancier · 30% bij bestelling · PO-2026-011" or "Kost · Linc & Partners". */
  recentSub(row: CostLedgerRow): string {
    const payment = row.payment;
    if (!payment) return ['Kost', row.party].filter(Boolean).join(' · ');
    return ['Container', row.party, payment.label?.trim(), containerNumberHint(this.recentTitle(row), payment.orderNumber)].filter(Boolean).join(' · ');
  }
  abs(value: number): number { return Math.abs(value); }
  signedEur(value: number): string { return signed(value); }
}
