import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, computed, inject, input, signal, viewChild,
} from '@angular/core';
import { HostBridge } from '../../../core/platform/host-bridge';
import { ChatCache } from '../data/chat-cache';
import { billId, type Bill } from '../data/bills-api';
import type { InboxPage } from '../inbox-page';
import { MailLayout } from '../mail-layout';
import { MailStore } from '../mail-store';
import { MailMotion } from '../ui/mail-motion';
import { brusselsClock, chatTime } from '../ui/mail-kit';
import { ListSwipe } from './list-swipe';

/** One bill row as printed (made once per bill object and day). */
interface BillView {
  id: string;
  messageId: number;
  chatKey: string;
  href: string;
  name: string;
  initials: string;
  hue: number;
  square: boolean;
  time: string;
  unread: boolean;
  /** "Factuur 26601234", else the subject. */
  what: string;
  /** "€ 1.234,50"; '' when not clearly read. */
  sum: string;
  /** The file's name in two parts, so a long name is cut before its extension. */
  stem: string;
  ext: string;
  more: string;
  /** At most one quiet word: Herinnering, Op de bank 12 dec, Geboekt (Afgehandeld in the handled list). */
  word: string;
  label: string;
}

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const SYMBOLS: Record<string, string> = { '€': 'EUR', '$': 'USD', 'US$': 'USD', '£': 'GBP' };

/**
 * An amount as written ("EUR 1,234.50", "1.234,50 €", "USD 980") in the list's own form ("€ 1.234,50"); as written
 * when it is not one clear amount with a currency.
 */
export function money(raw: string | null): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  const match = /^(?:(eur|usd|gbp|us\$|€|£|\$)\s*([\d.,\s]+?)|([\d.,\s]+?)\s*(eur|usd|gbp|€|£|\$))$/i.exec(text);
  if (!match) return text;
  const unit = (match[1] ?? match[4]).toUpperCase();
  const currency = SYMBOLS[unit] ?? unit;
  let digits = (match[2] ?? match[3]).replace(/\s/g, '');
  const decimal = /[.,](\d{2})$/.exec(digits);
  const whole = (decimal ? digits.slice(0, -3) : digits).replace(/[.,]/g, '');
  if (!/^\d+$/.test(whole)) return text;
  digits = decimal ? `${whole}.${decimal[1]}` : whole;
  try {
    return new Intl.NumberFormat('nl-BE', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(digits));
  } catch { return text; }
}

function bankDay(on: string | null): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(on ?? '');
  return day ? `Op de bank ${Number(day[3])} ${MONTHS[Number(day[2]) - 1]}` : 'Op de bank';
}

/** A bill's one word (BESLUITEN-MAIL 10): Herinnering, Op de bank 12 dec, Geboekt; Afgehandeld once closed. */
export function billWord(bill: Bill, done: boolean): string {
  return done ? (bill.closedBy === 'ERP' ? 'Geboekt' : 'Afgehandeld')
    : bill.reminder ? 'Herinnering' : bill.erp?.state === 'BANK' ? bankDay(bill.erp.on) : bill.erp?.state === 'BOOKED' ? 'Geboekt' : '';
}

/** "Factuur <nr>", else the subject. */
export function billWhat(bill: Bill): string {
  return bill.reference ? `Factuur ${bill.reference}` : (bill.subject || '').replace(/\s+/g, ' ').trim() || '(geen onderwerp)';
}

function viewOf(bill: Bill, done: boolean, now: number, today: string, hrefBase: string): BillView {
  const file = bill.files[0]?.fileName ?? '';
  const dot = file.lastIndexOf('.');
  const ext = dot > 0 && file.length - dot <= 6 ? file.slice(dot) : '';
  const word = billWord(bill, done);
  const what = billWhat(bill);
  const sum = money(bill.amount);
  const time = chatTime(bill.sentAt, now, today);
  return {
    id: billId(bill), messageId: bill.messageId, chatKey: bill.chatKey,
    href: `${hrefBase}chat=${encodeURIComponent(bill.chatKey)}&m=${bill.messageId}`,
    name: bill.name, initials: bill.initials || bill.name.slice(0, 2).toUpperCase(), hue: bill.hue, square: bill.party?.type === 'SUPPLIER',
    time, unread: bill.unread, what, sum, stem: ext ? file.slice(0, dot) : file, ext,
    more: bill.files.length > 1 ? `+${bill.files.length - 1}` : '', word,
    label: [bill.name, what, sum, word, time].filter(Boolean).join(', '),
  };
}

/**
 * Betalingen's rows (mail-categorieen 8.5): one per bill, three short lines: who and when, the invoice and its amount
 * (right-aligned, tabular, easy to run down), the file; at most one quiet word. A row opens its chat at that very mail.
 * Afgehandeld by a swipe (touch) or the button under the pointer, with undo. Listeners are delegated on the box, as
 * the chat rows do; the link click is the list's own.
 */
@Component({
  selector: 'app-mail-bill-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'ml-rows ml-bills' },
  /* Its own sheet (list.scss is at its size budget); the chat rows' look (list.scss) is the base. */
  styles: `
/* ---- Betalingen (mail-categorieen 8.5): one bill a row, three short lines. Who and when; the invoice and its amount
   (right, tabular, one column to run down); the file (its name cut before the extension) and at most one quiet word.
   The folded and the reading list show the first two lines. */
/* The layouts' own row tracks (two lines of preview, one in compact) are the chats'; a bill has its three lines. */
app-mail-chat-list .ml-rows.ml-bills > .ml-row-wrap > a.ml-row.ml-bill { height: auto; min-height: var(--ml-h); padding-block: 8px;
  grid-template-rows: 1fr auto auto auto 1fr !important; align-content: normal; row-gap: 1px; }
app-mail-app.mail--desk app-mail-chat-list .ml-rows.ml-bills > .ml-row-wrap > a.ml-row.ml-bill { --ml-m: var(--em-sz-mark-compact); padding-block: 6px; }
app-mail-chat-list .ml-bill__mid, app-mail-chat-list .ml-bill__foot { grid-column: 2; display: flex; align-items: baseline; gap: 12px; min-width: 0; }
app-mail-chat-list .ml-bill__mid { grid-row: 3; font: var(--ml-f-sub); color: var(--em-c-ink2); }
app-mail-chat-list .ml-bill__foot { grid-row: 4; font: 400 var(--em-fs-caption)/var(--em-lh-caption) var(--em-font); color: var(--em-c-muted); }
app-mail-chat-list .ml-bill__what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
app-mail-chat-list .ml-bill__sum { flex: none; margin-left: auto; color: var(--em-c-ink); font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
app-mail-chat-list .ml-bill__file { display: flex; flex: 1; align-items: center; min-width: 0; white-space: nowrap; }
app-mail-chat-list .ml-bill__file .mi { flex: none; width: 13px; height: 13px; margin-right: 4px; }
app-mail-chat-list .ml-bill__stem { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
app-mail-chat-list .ml-bill__more { flex: none; margin-left: 6px; font-weight: 600; }
app-mail-chat-list .ml-bill__word { flex: none; margin-left: auto; color: var(--em-c-ink2); font-weight: 600; white-space: nowrap; }
app-mail-chat-list .ml-bill.is-unread .ml-time { color: var(--em-c-accent); font-weight: 600; }
app-mail-chat-list .ml-bill.is-hover .ml-time { visibility: hidden; }
app-mail-chat-list .ml-bills.is-stale { opacity: .6; transition: opacity var(--em-t-quick) var(--em-ease); }
app-mail-app[data-layout='compact'] app-mail-chat-list .ml-bill__foot, app-mail-chat-list.ml-reading .ml-bill__foot { display: none; }
@media (max-height: 479.98px) { app-mail-chat-list .ml-bill__foot { display: none; } }
app-mail-chat-list .ml-bills .ml-hover__btn { margin-top: 0; }
  `,
  template: `
    <div class="ml-under" #under aria-hidden="true">
      <span class="ml-under__start"><button class="ml-under__btn" type="button" tabindex="-1" (click)="underDone()">
        <svg class="mi" focusable="false"><use [attr.href]="done() ? '#mi-restore' : '#mi-check'" /></svg>{{ done() ? 'Terugzetten' : 'Afgehandeld' }}</button></span>
      <span class="ml-under__end">
        <button class="ml-under__btn ml-under__btn--more" type="button" tabindex="-1" (click)="underOpen()">
          <svg class="mi" focusable="false"><use href="#mi-chats" /></svg>Chat</button>
      </span>
    </div>
    @for (v of views(); track v.id) {
      @let current = v.chatKey === openKey() && v.messageId === openMail();
      <div class="ml-row-wrap">
        <a class="ml-row ml-bill" [attr.href]="v.href" [attr.data-row]="v.id" [attr.data-turn-anchor]="v.id" [attr.data-open]="v.chatKey" [attr.data-m]="v.messageId"
           [class.is-unread]="v.unread" [class.is-current]="current" [attr.aria-current]="current ? 'true' : null" [attr.aria-label]="v.label">
          <span class="ml-mark" [class.is-square]="v.square" [style.--em-hue]="v.hue">{{ v.initials }}</span>
          <span class="ml-top"><span class="ml-name">{{ v.name }}</span><span class="ml-time">{{ v.time }}</span></span>
          <span class="ml-bill__mid"><span class="ml-bill__what">{{ v.what }}</span>@if (v.sum) {<b class="ml-bill__sum">{{ v.sum }}</b>}</span>
          @if (v.stem || v.word) {
            <span class="ml-bill__foot">
              @if (v.stem) {
                <span class="ml-bill__file"><svg class="mi" focusable="false"><use href="#mi-clip" /></svg><span class="ml-bill__stem">{{ v.stem }}</span><span>{{ v.ext }}</span>@if (v.more) {<span class="ml-bill__more">{{ v.more }}</span>}</span>
              }
              @if (v.word) { <span class="ml-bill__word">{{ v.word }}</span> }
            </span>
          }
        </a>
      </div>
    }
    <div class="ml-hover" #hover>
      <button class="ml-hover__btn" type="button" tabindex="-1" data-act="done" [attr.title]="done() ? 'Terugzetten' : 'Afgehandeld'" (click)="hoverDone()">
        <svg class="mi" focusable="false"><use [attr.href]="done() ? '#mi-restore' : '#mi-check'" /></svg></button>
    </div>
  `,
})
export class BillRows {
  readonly bills = input.required<readonly Bill[]>();
  readonly place = input.required<InboxPage>();
  readonly hrefBase = input.required<string>();

  private readonly store = inject(MailStore);
  private readonly layout = inject(MailLayout);
  private readonly cache = inject(ChatCache);
  private readonly motion = inject(MailMotion);
  private readonly bridge = inject(HostBridge);
  private readonly box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly under = viewChild.required<ElementRef<HTMLElement>>('under');
  private readonly hover = viewChild.required<ElementRef<HTMLElement>>('hover');

  readonly done = computed(() => this.place().billState() === 'done');
  /** The bill open beside the list: its chat and its mail (five bills of one chat never light up together). */
  readonly openKey = computed(() => (this.place().beside() ? this.place().chatKey() : null));
  readonly openMail = computed(() => this.place().focusMessage());

  private readonly stamp = computed(() => brusselsClock(this.store.now()).day);
  private readonly made = new WeakMap<Bill, { key: string; view: BillView }>();
  readonly views = computed(() => {
    const today = this.stamp();
    const base = this.hrefBase();
    const done = this.done();
    const now = this.store.now();
    const key = `${today}|${base}|${done}`;
    return this.bills().map((bill) => {
      const kept = this.made.get(bill);
      if (kept && kept.key === key) return kept.view;
      const view = viewOf(bill, done, now, today, base);
      this.made.set(bill, { key, view });
      return view;
    });
  }, { equal: (a, b) => a.length === b.length && a.every((view, index) => view === b[index]) });

  private swipe: ListSwipe | null = null;
  private hoverRow: HTMLElement | null = null;
  readonly swiped = signal<string | null>(null);

  constructor() {
    afterNextRender(() => {
      this.box.addEventListener('pointerover', this.onOver, { passive: true });
      this.box.addEventListener('pointerleave', this.onLeave, { passive: true });
      this.box.addEventListener('pointerdown', this.onDown, { passive: true });
      this.swipe = new ListSwipe(this.box, this.under().nativeElement, {
        rowOf: (target) => {
          const row = target instanceof Element ? target.closest<HTMLElement>('a.ml-bill[data-row]') : null;
          return row && this.box.contains(row) && !this.place().fromCopy() ? row : null;
        },
        guarded: () => this.layout.panes() === 1,
        started: (row) => this.swiped.set(row.dataset['row'] ?? null),
        commit: (row) => {
          const bill = this.billOf(row);
          if (!bill) return;
          if (this.layout.hosted) this.bridge.haptic('light');
          void this.place().tickBill(bill);
        },
        opened: () => undefined,
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.box.removeEventListener('pointerover', this.onOver);
      this.box.removeEventListener('pointerleave', this.onLeave);
      this.box.removeEventListener('pointerdown', this.onDown);
      this.swipe?.destroy();
    });
  }

  /** The order or number of bills changes: the rows in sight slide (FLIP). */
  flip(apply: () => void): void {
    const scroller = this.box.closest<HTMLElement>('.ml-scroll');
    this.unhover();
    if (scroller) this.motion.flip(scroller, apply, 'data-row');
    else apply();
  }

  private billOf(element: HTMLElement | null): Bill | null {
    const id = Number(element?.dataset['m']);
    return id ? this.place().billOf(id) : null;
  }

  private readonly onOver = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || !this.layout.pointer()) return;
    const target = event.target as Element;
    if (this.hover().nativeElement.contains(target)) return;
    const row = target.closest<HTMLElement>('a.ml-bill[data-row]');
    if (!row) return this.unhover();
    if (row === this.hoverRow) return;
    this.hoverRow?.classList.remove('is-hover');
    this.hoverRow = row;
    row.classList.add('is-hover');
    const group = this.hover().nativeElement;
    const top = row.getBoundingClientRect().top - this.box.getBoundingClientRect().top;
    /* At the end of the first line, in the time's place: the amount stays in sight. */
    const line = row.querySelector<HTMLElement>('.ml-top');
    group.style.top = `${top + (line ? line.offsetTop + (line.offsetHeight - 28) / 2 : 0)}px`;
    group.style.height = '28px';
    group.classList.add('is-on');
    group.classList.toggle('is-current', row.classList.contains('is-current'));
    group.querySelector('[data-act="done"]')?.setAttribute('aria-label', `${this.done() ? 'Terugzetten' : 'Afgehandeld'}: ${row.querySelector('.ml-name')?.textContent ?? ''}`);
  };

  private readonly onLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') this.unhover();
  };

  /** A pressed row reads its chat in on the way (the cache then opens it at once when the bill's mail is among the newest). */
  private readonly onDown = (event: PointerEvent): void => {
    if (!event.isPrimary || event.button > 0) return;
    const key = (event.target as Element).closest<HTMLElement>('a.ml-bill[data-open]')?.dataset['open'];
    if (key && key !== this.place().chatKey()) this.cache.prefetch(key);
  };

  private unhover(): void {
    this.hoverRow?.classList.remove('is-hover');
    this.hoverRow = null;
    this.hover().nativeElement.classList.remove('is-on');
  }

  hoverDone(): void {
    const bill = this.billOf(this.hoverRow);
    if (bill && !this.place().fromCopy()) {
      this.unhover();
      void this.place().tickBill(bill);
    }
  }

  underDone(): void {
    const bill = this.billOf(this.swipe?.open ?? null);
    this.swipe?.close(false);
    if (bill) void this.place().tickBill(bill);
  }

  underOpen(): void {
    const bill = this.billOf(this.swipe?.open ?? null);
    this.swipe?.close();
    if (bill) this.place().openRowChat(bill.chatKey, bill.messageId);
  }
}
