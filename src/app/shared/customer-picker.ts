import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, afterRenderEffect, computed, effect, inject, input,
  output, signal, viewChild,
} from '@angular/core';
import { countryName } from '../core/api/geo';
import type { Customer } from '../core/api/models';
import { DesktopViewport } from '../core/platform/desktop-viewport';
import { Icon } from './icon';
import { Sheet } from './ui';

/** A sales customer, or just the authorised id/name supplied by e.g. the auction summary. */
type CustomerChoice = Pick<Customer, 'id' | 'company'> &
  Partial<Pick<Customer, 'city' | 'countryCode' | 'vatNumber' | 'contact' | 'email' | 'partner'>>;

const byName = new Intl.Collator('nl-BE', { sensitivity: 'base', numeric: true });
function normalise(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('nl-BE').trim();
}

/**
 * The caller owns the selection, its scope and any confirmation. Search, country and sort are
 * ephemeral. A closed picker never fetches or indexes customers or changes a document.
 */
@Component({
  selector: 'app-customer-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, NgTemplateOutlet, Sheet],
  templateUrl: './customer-picker.html',
  styleUrl: './customer-picker.scss',
})
export class CustomerPicker {
  private static sequence = 0;
  protected readonly listId = 'customer-options-' + ++CustomerPicker.sequence;
  protected readonly desktop = inject(DesktopViewport);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly popover = viewChild<ElementRef<HTMLDialogElement>>('popover');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  readonly customers = input.required<readonly CustomerChoice[]>();
  readonly buttonId = input<string | null>(null);
  readonly value = input<number | '' | null>();
  readonly disabled = input(false);
  readonly mode = input<'field' | 'compact' | 'chip' | 'cell'>('field');
  readonly label = input('Klant kiezen');
  readonly placeholder = input('Klant kiezen');
  /** A caller can disambiguate duplicate company names or label a loading/preset recipient. */
  readonly selectedLabel = input('');
  readonly clearLabel = input('');
  readonly extraLabel = input('');
  readonly opening = output<void>();
  readonly changed = output<number>();
  readonly cleared = output<void>();
  readonly extra = output<void>();

  protected readonly opened = signal(false);
  protected readonly query = signal('');
  protected readonly country = signal('');
  protected readonly sort = signal<'name' | 'country'>('name');
  protected readonly active = signal<number | null>(null);
  protected readonly hasValue = computed(() => typeof this.value() === 'number');
  protected readonly caption = computed(() => this.selectedLabel() || (this.hasValue()
    ? this.customers().find(c => c.id === this.value())?.company || 'Klant #' + this.value() : this.placeholder()));

  private readonly entries = computed(() => this.customers().flatMap(c => {
    if (c.id == null) return [];
    const code = c.countryCode?.trim().toUpperCase() ?? '';
    const country = countryName(code);
    const company = c.company?.trim() || 'Klant #' + c.id;
    return [{
      id: c.id, company, code, country, partner: c.partner,
      meta: [c.city, country, c.vatNumber].filter(Boolean).join(' · '),
      search: normalise([company, c.city, code, country, c.vatNumber, c.contact, c.email].join(' ')),
    }];
  }));
  protected readonly countries = computed(() =>
    [...new Map(this.entries().filter(c => c.code).map(c => [c.code, c.country]))]
      .sort((a, b) => byName.compare(a[1], b[1])));
  protected readonly matches = computed(() => {
    const words = normalise(this.query()).split(/\s+/).filter(Boolean);
    const country = this.country(), group = this.sort() === 'country';
    return this.entries().filter(c => (!country || c.code === country) && words.every(w => c.search.includes(w)))
      .sort((a, b) => (group ? byName.compare(a.country || '\uffff', b.country || '\uffff') : 0)
        || byName.compare(a.company, b.company) || byName.compare(a.meta, b.meta));
  });
  protected readonly activeId = computed(() => {
    const id = this.active();
    return id !== null && this.matches().some(c => c.id === id) ? this.listId + '-' + id : null;
  });

  constructor() {
    // Don't reopen stale search results when a locked field becomes available again.
    effect(() => { if (this.disabled()) this.opened.set(false); });
    // The top layer keeps the desk list visible even inside a sticky toolbar or another scrolling sheet.
    afterRenderEffect(onCleanup => {
      const dialog = this.popover()?.nativeElement;
      if (!dialog) return;
      this.place(dialog);
      window.addEventListener('resize', this.reposition);
      document.addEventListener('scroll', this.reposition, true);
      onCleanup(() => {
        window.removeEventListener('resize', this.reposition);
        document.removeEventListener('scroll', this.reposition, true);
      });
    });
    // Scroll only the option list, never the field's host form or the application behind it.
    afterRenderEffect(() => {
      const list = this.list()?.nativeElement;
      if (!list) return;
      const activeId = this.activeId();
      const row = activeId ? list.querySelector<HTMLElement>('#' + activeId) : null;
      if (!row) { list.scrollTop = 0; return; }
      const bounds = list.getBoundingClientRect(), item = row.getBoundingClientRect();
      if (item.top < bounds.top) list.scrollTop -= bounds.top - item.top;
      else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    });
  }

  private readonly reposition = (event: Event): void => {
    const dialog = this.popover()?.nativeElement;
    if (dialog && !(event.target instanceof Node && dialog.contains(event.target))) this.place(dialog);
  };

  private place(dialog: HTMLDialogElement): void {
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const width = Math.min(374, innerWidth - 16);
    const above = rect.top - 14, below = innerHeight - rect.bottom - 14;
    const flip = below < 350 && above > below;
    dialog.style.width = width + 'px';
    dialog.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px';
    const height = Math.min(450, innerHeight - 16, Math.max(190, flip ? above : below));
    const offset = flip ? innerHeight - rect.top + 6 : rect.bottom + 6;
    const edge = Math.max(8, Math.min(offset, innerHeight - height - 8)) + 'px';
    dialog.style.top = flip ? 'auto' : edge;
    dialog.style.bottom = flip ? edge : 'auto';
    dialog.style.maxHeight = height + 'px';
    if (!dialog.open) dialog.showModal();
  }

  protected show(): void {
    if (this.opened() || this.disabled() || this.trigger().nativeElement.matches(':disabled')) return;
    this.trigger().nativeElement.focus({ preventScroll: true });
    this.query.set('');
    this.country.set('');
    this.sort.set('name');
    const chosen = this.value();
    this.active.set(typeof chosen === 'number' ? chosen : null);
    this.opened.set(true);
    this.opening.emit();
    // Keep focus in the initiating tap on WebKit, including when nested in a mobile sheet.
    this.changeDetector.detectChanges();
    const dialog = this.popover()?.nativeElement;
    if (dialog) this.place(dialog);
    this.search()?.nativeElement.focus({ preventScroll: true });
  }

  protected close(): void {
    this.popover()?.nativeElement.close();
    this.opened.set(false);
    this.trigger().nativeElement.focus({ preventScroll: true });
  }

  protected pick(id: number): void {
    if (this.disabled() || this.trigger().nativeElement.matches(':disabled') || !this.customers().some(c => c.id === id)) return;
    this.close();
    if (id !== this.value()) this.changed.emit(id);
  }

  protected reset(): void {
    this.query.set('');
    this.country.set('');
    this.sort.set('name');
    this.active.set(null);
    this.search()?.nativeElement.focus({ preventScroll: true });
  }

  protected refine(): void {
    this.active.set(this.matches()[0]?.id ?? null);
    const list = this.list()?.nativeElement;
    if (list) list.scrollTop = 0;
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.target !== this.search()?.nativeElement || !['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const options = this.matches(), index = options.findIndex(c => c.id === this.active());
    if (event.key === 'Enter') {
      if (index >= 0) this.pick(options[index].id);
      else if (options.length === 1) this.pick(options[0].id);
      return;
    }
    if (options.length) {
      const next = event.key === 'ArrowDown' ? Math.min(options.length - 1, index + 1)
        : index < 0 ? options.length - 1 : Math.max(0, index - 1);
      this.active.set(options[next].id);
    }
  }
}
