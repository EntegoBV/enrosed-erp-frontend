import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErpLists, type ListName, type ListTypes } from '../core/api/erp-lists';
import { ProspectApi } from '../core/api/prospect-api';
import { Workspace } from '../core/platform/workspace';
import { containerTab } from '../features/purchasing/container-name';
import { ContextMenu, type ContextMenuItem } from './context-menu';
import { Icon } from './icon';
import { productTab } from './product-tab';
import { salesNumber } from './sales-number';
import { Ui } from './ui';

/** This far a press may move and still be a click. */
const DRAG_FROM_PX = 6;
/** A Mac makes a right-click of a Ctrl-click: the browser sends `contextmenu` with Ctrl held, and no click. */
const CTRL_IS_RIGHT_CLICK = /^Mac/.test(navigator.platform);

/**
 * The tabs above the page (app.ts, .workspace-strip): Home, and every open page in its own place.
 * - A click goes there, × or the middle mouse button closes, a right-click has the rest, a drag moves the tab.
 * - Ctrl- or Cmd-click on a link of the ERP opens it here, behind the page he is on; with Shift
 *   it comes forward at once. A row that is no link says where it goes with `data-tab-url`; `data-tab-name` is what its
 *   tab is called until the page is there. Links with their own window, a download or another site stay the browser's.
 *   An address without a tab of its own (Home, 'Nieuw product' from the list) opens as with a plain click.
 * Mail, Kosten & bank, Documenten & media and the website keep it out of sight: a tab opened there says so in a message.
 * It loads after the first screen; the bar keeps its height meanwhile.
 */
@Component({
  selector: 'app-workspace-strip',
  imports: [RouterLink, Icon, ContextMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: '../../styles/workspace-strip.scss',
  template: `
    <a class="ws-home" routerLink="/dashboard" title="Home" aria-label="Home" [attr.aria-current]="atHome() ? 'page' : null"><app-icon name="home" [size]="17" /></a>
    <ul #row class="ws-tabs" (wheel)="wheel($event)" (scroll)="measure()">
      @for (tab of space.strip(); track tab.id) {
        @let here = tab.id === space.current()?.id;
        <li class="ws-tab" [class.ws-tab--here]="here" [class.ws-tab--new]="space.arrived()?.id === tab.id"
            [class.ws-tab--record]="tab.id.startsWith('/')" [class.ws-tab--numbered]="tab.number" [attr.data-tab]="tab.id"
            (pointerdown)="press($event, tab.id)" (mousedown)="noScrollCursor($event)" (auxclick)="middle($event, tab.id)" (contextmenu)="openMenu($event, tab.id)">
          <a [href]="tab.url" draggable="false" [title]="tab.label" [attr.aria-current]="here ? 'page' : null" (click)="go($event, tab.url, here)" (keydown.delete)="close(tab.id)">
            <app-icon [name]="tab.icon" [size]="15" /><span class="ws-name">{{ tab.name }}</span>@if (tab.number) { <span class="ws-number">{{ tab.number }}</span> }
          </a>
          <button type="button" [attr.aria-label]="tab.label + ' sluiten'" title="Tab sluiten" (click)="close(tab.id)"><app-icon name="close" [size]="12" /></button>
        </li>
      }
    </ul>
    @if (crowded()) {
      <button class="ws-all" type="button" aria-haspopup="menu" [attr.aria-expanded]="!!all()" aria-label="Alle tabbladen" title="Alle tabbladen" (click)="openAll($event)">
        {{ space.strip().length }} <app-icon name="chevron-down" [size]="13" />
      </button>
    }
    <span class="sr-only" role="status">{{ space.arrived() ? space.arrived()!.label + ' geopend in een tabblad' : '' }}</span>

    @if (menu(); as open) {
      <app-context-menu [title]="open.label" [items]="menuItems()" [anchor]="open" (pick)="pick($event, open.id)" (closed)="menu.set(null)" />
    }
    @if (all(); as anchor) {
      <app-context-menu title="Tabbladen" searchLabel="Zoek een tabblad" [items]="allItems()" [anchor]="anchor" (pick)="pickTab($event)" (closed)="all.set(null)" />
    }
  `,
})
export class WorkspaceStrip {
  readonly space = inject(Workspace);
  private readonly lists = inject(ErpLists);
  private readonly prospects = inject(ProspectApi);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);
  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  readonly atHome = computed(() => this.space.current()?.link === '/dashboard');
  /** More tabs than fit: the row scrolls, and a menu has them all. */
  readonly crowded = signal(false);
  readonly menu = signal<{ id: string; label: string; x: number; y: number } | null>(null);
  readonly all = signal<{ x: number; y: number } | null>(null);

  readonly menuItems = computed<ContextMenuItem[]>(() => {
    const id = this.menu()?.id, tabs = this.space.strip();
    return [
      { id: 'close', label: 'Sluiten' },
      { id: 'others', label: 'Andere tabbladen sluiten', disabled: !tabs.some(tab => tab.id !== id) },
      { id: 'window', label: 'Openen in browservenster', iconName: 'external', hint: 'Bijvoorbeeld op een tweede scherm', divider: true },
    ];
  });
  readonly allItems = computed<ContextMenuItem[]>(() => this.space.strip().map(tab =>
    ({ id: tab.id, label: tab.name, hint: tab.number || undefined, iconName: tab.icon, checked: tab.id === this.space.current()?.id })));

  constructor() {
    const doc = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.ownerDocument, destroyed = inject(DestroyRef);
    const follow = (event: MouseEvent): void => {
      const middle = event.type === 'auxclick' && event.button === 1;
      const asked = event.type === 'click' ? event.button === 0 && (event.metaKey || event.ctrlKey)
        : middle || (event.type === 'contextmenu' && CTRL_IS_RIGHT_CLICK && event.ctrlKey);
      if (!asked || event.altKey || !(event.target instanceof Element)) return;
      const from = event.target.closest<HTMLElement>('a[href], button, [data-tab-url]');
      let url = from?.dataset['tabUrl'];
      if (from instanceof HTMLAnchorElement) {
        if (from.host !== location.host || from.hasAttribute('download') || (from.target && from.target !== '_self') || from.closest('.ws-tab')) return;
        url = from.pathname + from.search + from.hash;
      }
      // Within a workspace that has no row of tabs its own links keep their own way (Mail picks more mails with Ctrl).
      if (!url || (!this.inSight() && url.split(/[/?#]/)[1] === location.pathname.split('/')[1])) return;
      // Before the browser opens a window of its own, and before the row's own handlers.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (middle && !event.ctrlKey && !event.metaKey) return;
      if (!this.space.openTab(url, from!.dataset['tabName'] ?? null, event.shiftKey)) void this.router.navigateByUrl(url);
      this.space.open.set(false);
    };
    const clicks = ['click', 'auxclick', 'contextmenu'] as const;
    for (const type of clicks) doc.addEventListener(type, follow, true);
    destroyed.onDestroy(() => { for (const type of clicks) doc.removeEventListener(type, follow, true); });

    afterNextRender(() => {
      const size = new ResizeObserver(() => { this.measure(); this.reveal(this.space.arrived()?.id ?? this.space.current()?.id); });
      size.observe(this.row().nativeElement);
      destroyed.onDestroy(() => size.disconnect());
    });
    // Not while the first page is still loading.
    const settled = signal(false), wait = setTimeout(() => settled.set(true), 1500);
    destroyed.onDestroy(() => clearTimeout(wait));
    effect(() => {
      const nameless = this.space.nameless(), bare = nameless.filter(id => !this.asked.has(id));
      // Closed or named meanwhile: it may ask again when it comes back.
      for (const id of this.asked) if (!nameless.includes(id)) this.asked.delete(id);
      if (settled() && bare.length && this.inSight()) untracked(() => void this.recallNames(bare));
    });
    effect(() => {
      const fresh = this.space.arrived();
      if (fresh && !this.inSight()) untracked(() => this.ui.toast(`${fresh.label} staat open in een tabblad`, 'ok', { label: 'Tonen', run: () => this.show(fresh.id) }));
    });
    // A new tab comes into sight, after that the one in front again. With his pointer on the row it stays as it is until
    // another page comes in front: no tab slides away under a click.
    let front: string | undefined;
    afterRenderEffect(() => {
      this.space.strip();
      const here = this.space.current()?.id, fresh = this.space.arrived()?.id;
      this.measure();
      if (fresh) this.reveal(fresh);
      else if (here !== front || !this.row().nativeElement.parentElement!.matches(':hover')) this.reveal(here);
      front = here;
    });
    effect(() => {
      const link = this.space.tabs.deleted();
      if (link) untracked(() => this.space.forget(tab => tab.item.id === link));
    });
    // The new tab stands out for a moment, then it is one of the row.
    effect((onCleanup) => {
      if (!this.space.arrived()) return;
      const timer = setTimeout(() => this.space.arrived.set(null), 2400);
      onCleanup(() => clearTimeout(timer));
    });
  }

  private inSight(): boolean { return !!this.row().nativeElement.offsetParent; }
  private readonly asked = new Set<string>();
  /** After a reload, or from a link that does not say it, the tab of a record only knows its number. The lists have the name;
   *  each tab asks once, and without an answer the number stays. */
  private async recallNames(bare: readonly string[]): Promise<void> {
    for (const id of bare) this.asked.add(id);
    const wants = (kind: string) => bare.some(id => id.startsWith(kind));
    const read = async <N extends ListName>(list: N): Promise<ListTypes[N]> => this.lists.peek(list) ?? (await this.lists.read(list).answer).value;
    const name = (id: string, text: string | null | undefined): void => { if (text && this.space.nameless().includes(id)) this.space.nameTab(text, id); };
    await Promise.allSettled([
      wants('/purchasing/') && read('purchaseOrders').then(rows => { for (const { order } of rows) name('/purchasing/' + order.id, containerTab(order)); }),
      wants('/products/') && read('products').then(rows => { for (const product of rows) name('/products/' + product.id, productTab(product)); }),
      wants('/sales/') && Promise.all([read('salesOrders'), read('customers')]).then(([rows, customers]) => {
        for (const { order } of rows) {
          const company = customers.find(customer => customer.id === order.customerId)?.company;
          name('/sales/' + order.id, [company, salesNumber(order)].filter(Boolean).join('\n'));
        }
      }),
      ...bare.filter(id => id.startsWith('/prospects/')).map(async id => name(id, (await this.prospects.detail(Number(id.split('/')[2]))).prospect.businessName)),
    ]);
  }

  measure(): void {
    const row = this.row().nativeElement, room = row.scrollWidth - row.clientWidth;
    this.crowded.set(room > 1);
    row.toggleAttribute('data-more-left', row.scrollLeft > 1);
    row.toggleAttribute('data-more-right', room - row.scrollLeft > 1);
  }
  /** Brings a tab into sight within the row (never by scrolling the page). */
  private reveal(id: string | undefined): void {
    const row = this.row().nativeElement, tab = row.querySelector<HTMLElement>(`.ws-tab[data-tab="${id}"]`);
    if (!tab) return;
    const left = tab.offsetLeft - row.offsetLeft, right = left + tab.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left - 24;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth + 24;
  }
  wheel(event: WheelEvent): void {
    if (!this.crowded() || event.deltaX || event.ctrlKey) return;
    event.preventDefault();
    this.row().nativeElement.scrollLeft += event.deltaY;
  }

  go(event: MouseEvent, url: string, here: boolean): void {
    // With Ctrl, Cmd or Shift as well: it is a tab already.
    event.preventDefault();
    if (!here) void this.space.goTo(url);
  }
  close(id: string): void {
    // The keyboard stays in the row: on the tab that takes its place.
    const row = this.row().nativeElement, tabs = [...row.querySelectorAll<HTMLElement>('.ws-tab')];
    const at = tabs.findIndex(tab => tab.dataset['tab'] === id);
    const next = tabs[at]?.matches(':focus-within') && !tabs[at].matches(':hover') ? tabs[at + 1] ?? tabs[at - 1] : null;
    void this.space.closeTab(id).then(() => next?.querySelector('a')?.focus());
  }
  middle(event: MouseEvent, id: string): void {
    if (event.button !== 1) return;
    event.preventDefault();
    this.close(id);
  }
  /** Windows and Linux: no scroll cursor under a middle click. */
  noScrollCursor(event: MouseEvent): void { if (event.button === 1) event.preventDefault(); }

  openMenu(event: MouseEvent, id: string): void {
    event.preventDefault();
    const tab = this.space.strip().find(t => t.id === id), box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    // From the keyboard there is no pointer: under the tab.
    if (tab) this.menu.set({ id, label: tab.label, x: event.clientX || box.left, y: event.clientY || box.bottom + 4 });
  }
  pick(item: ContextMenuItem, id: string): void {
    this.menu.set(null);
    if (item.id === 'close') this.close(id);
    else if (item.id === 'others') void this.space.closeOthers(id);
    // The page in front as it stands now, with its own search or tab.
    else if (item.id === 'window') window.open(id === this.space.current()?.id ? location.href : this.space.strip().find(tab => tab.id === id)?.url, '_blank', 'noopener');
  }
  openAll(event: Event): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.all.set({ x: box.left, y: box.bottom + 6 });
  }
  pickTab(item: ContextMenuItem): void {
    this.all.set(null);
    this.show(item.id);
  }
  private show(id: string): void {
    const url = this.space.strip().find(tab => tab.id === id)?.url;
    if (url) void this.space.goTo(url);
  }

  /** Dragging a tab: it follows the pointer, the others make room; the order changes when he lets go. */
  press(event: PointerEvent, id: string): void {
    if (event.button || event.ctrlKey || event.metaKey || event.pointerType === 'touch' || (event.target as Element).closest('button')) return;
    const tabs = [...this.row().nativeElement.querySelectorAll<HTMLElement>('.ws-tab')];
    const from = tabs.findIndex(tab => tab.dataset['tab'] === id), boxes = tabs.map(tab => tab.getBoundingClientRect());
    const box = boxes[from], last = boxes[boxes.length - 1];
    if (!box || tabs.length < 2) return;
    let dragging = false, to = from;
    const move = (e: PointerEvent): void => {
      const raw = e.clientX - event.clientX;
      if (!dragging && Math.abs(raw) < DRAG_FROM_PX) return;
      dragging = true;
      const dx = Math.max(boxes[0].left - box.left, Math.min(last.right - box.right, raw)), middle = box.left + dx + box.width / 2;
      to = boxes.filter((other, i) => i !== from && other.left + other.width / 2 < middle + (i > from ? box.width / 2 : -box.width / 2)).length;
      tabs.forEach((tab, i) => {
        tab.classList.toggle('ws-tab--dragged', i === from);
        tab.classList.toggle('ws-tab--aside', i !== from);
        tab.style.translate = `${i === from ? dx : i > from && i <= to ? -box.width : i < from && i >= to ? box.width : 0}px 0`;
      });
    };
    const stop = (e: Event): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', escape, true);
      for (const tab of tabs) { tab.classList.remove('ws-tab--dragged', 'ws-tab--aside'); tab.style.translate = ''; }
      if (!dragging) return;
      // The release is not a click on the tab, also when Esc has already put it back.
      const swallow = (click: Event): void => { click.preventDefault(); click.stopPropagation(); };
      const released = (): void => { setTimeout(() => window.removeEventListener('click', swallow, true)); };
      window.addEventListener('click', swallow, true);
      if (e.type === 'keydown') window.addEventListener('pointerup', released, { once: true });
      else released();
      if (e.type === 'pointerup') this.space.moveTab(id, to);
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      stop(e);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', escape, true);
  }
}
