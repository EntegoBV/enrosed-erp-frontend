import { CompanyResearchApi, ResearchStatus } from '../../core/api/company-research-api';
import { Auth } from '../../core/api/auth';
import { Subscription } from 'rxjs';
import { CompanyResearchCard } from '../company-research/company-research-card';
import { QuickAdd } from '../../shared/quick-add';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SalesApi } from '../../core/api/sales-api';
import { Country, CrmStatus, Customer } from '../../core/api/models';
import { countryFlag, countryName } from '../../core/api/geo';
import { DesktopViewport, WIDE_PHONE_MEDIA } from '../../core/platform/desktop-viewport';
import { DuoCanvas } from '../../core/platform/duo-canvas';
import { PageHeader } from '../../shared/page-header';
import { Skeleton } from '../../shared/skeleton';
import { Segmented, SegmentOption } from '../../shared/segmented';
import { Sheet, Ui } from '../../shared/ui';
import { messageOf } from '../../core/api/errors';
import { LoadError, LOAD_ERROR_FALLBACK } from '../../shared/load-error';
import { partnerShortName } from '../../shared/partner-short-name';
import { CustomerInspector } from './customer-inspector';
import { CustomerSheet } from './customer-sheet';
import {
  CRM_STATUSES, CrmTone, crmStatusLabel, CUSTOMER_SORTS, CustomerSort, customerSince,
  filterCustomers, metaLine, sortCustomers, TOUCHPOINT_KINDS, touchpointLabel, touchpointStamp,
} from './customer-form';

/** The sort survives a reload; a status filter is a deep link (?status=) instead. */
const SORT_KEY = 'enrosed.customers.sort';
/** Pills on a list row before "+n" takes over: three fit beside the status badge at 375 px. */
const MARKS_SHOWN = 3;
const STATUS_VALUES: readonly string[] = CRM_STATUSES.map((status) => status.value);

@Component({
  selector: 'app-customer-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanyResearchCard, QuickAdd, Skeleton, FormsModule, PageHeader, Segmented, CustomerSheet, CustomerInspector, Sheet, LoadError],
  template: `
    <app-page-header title="Klanten" [large]="side() ? false : undefined"
                     [subtitle]="filtered().length === 1 ? '1 klant' : filtered().length + ' klanten'">
      <button class="btn btn--primary btn--sm hide-mobile" type="button" (click)="open(null)">
        + Nieuw
      </button>
    </app-page-header>

    <div class="content" [class.cl-side]="side()">
      <div class="search-bar">
        <input class="input" type="search" aria-label="Klanten zoeken" placeholder="Zoek op bedrijf, btw, contact of stad…"
               [ngModel]="query()" (ngModelChange)="query.set($event)" />
      </div>

      @if (desktop.active()) {
        <div class="cl-tools">
          <app-segmented variant="desk" semantics="radio" label="Status" [options]="statusOptions()"
                         [value]="status()" (changed)="setStatus($event)" />
          <label class="cl-sort"><span>Sorteren</span>
            <select class="select input--sm" [ngModel]="sort()" (ngModelChange)="setSort($event)">
              @for (option of sorts; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
            </select></label>
        </div>
      } @else if (side()) {
        <div class="cl-filters">
          <label class="cl-status"><span>Status</span>
            <select class="select" [class.is-filtered]="status() !== 'ALLE'" [ngModel]="status()" (ngModelChange)="setStatus($event)">
              @for (option of statusOptions(); track option.id) {
                <option [value]="option.id">{{ option.label }} ({{ option.count }})</option>
              }
            </select>
          </label>
          <label class="cl-sort"><span>Sorteren</span>
            <select class="select" [ngModel]="sort()" (ngModelChange)="setSort($event)">
              @for (option of sorts; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
            </select>
          </label>
        </div>
      } @else {
        <div class="chips" role="radiogroup" aria-label="Status">
          @for (option of statusOptions(); track option.id) {
            <button class="chip" type="button" role="radio" [class.active]="option.id === status()"
                    [attr.aria-checked]="option.id === status()" (click)="setStatus(option.id)">
              {{ option.label }}@if (option.count) { <span class="cl-chip-count">{{ option.count }}</span> }
            </button>
          }
        </div>
        <label class="cl-sort cl-sort--phone"><span>Sorteren</span>
          <select class="select input--sm" [ngModel]="sort()" (ngModelChange)="setSort($event)">
            @for (option of sorts; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
          </select></label>
      }

      @if (loadError(); as error) {
        <app-load-error [message]="error" [busy]="loading()" (retry)="retryLoad()" />
      } @else {
      <div class="cl-workspace">
      <div #register class="card cl-customer-list" [attr.role]="side() ? 'region' : null"
           [attr.aria-label]="side() ? 'Klantenlijst' : null" [attr.tabindex]="side() ? 0 : null"><div class="list">
        @for (customer of filtered(); track customer.id) {
          <div class="list-item" [class.cl-active]="selectedCustomer()?.id === customer.id">
            <button class="customer-open" type="button" (click)="inspect(customer)"
                    [attr.aria-label]="customer.company + ' bekijken'"
                    [attr.aria-current]="selectedCustomer()?.id === customer.id ? 'true' : null"
                    (keydown.enter)="activateCustomer($event, customer)">
              <div class="list-item__body">
                <div class="list-item__title">{{ customer.company }}</div>
                @if (metaLine([customer.contact, customer.city]); as who) { <div class="list-item__meta">{{ who }}</div> }
                <!-- The warning first: the line is clipped at 375 px, and a quote cannot go out without an e-mail. -->
                @if (!customer.email || placeLine(customer)) {
                  <div class="list-item__meta">
                    @if (!customer.email) { <span class="warn-text">geen e-mail</span>@if (placeLine(customer)) { · } }
                    {{ placeLine(customer) }}
                  </div>
                }
                <!-- Phone: the stamp reads under the place; in the narrow end column it broke over two lines and squeezed the name. -->
                @if (customerSince(customer.createdAt); as since) { <div class="list-item__meta cl-since cl-since--body">{{ since }}</div> }
              </div>
            </button>
            <div class="list-item__end list-item__end--stacked">
                @if (statusTone(customer.crmStatus); as tone) {
                  <span [class]="'badge badge--' + tone">{{ crmStatusLabel(customer.crmStatus) }}</span>
                }
                @if (customerSince(customer.createdAt); as since) { <span class="cl-since">{{ since }}</span> }
                @if (customer.partnerOrigin; as origin) {
                  <span class="cl-marks"><span class="wk-pill" [class.tone-amber]="!origin.reviewedAt" [class.tone-grey]="!!origin.reviewedAt"
                        [title]="'Aangemaakt door ' + (origin.createdByName || 'de partner') + ' via Partnerportaal' + (origin.reviewedAt ? '' : ' · nog na te kijken')">via {{ viaName(origin.partnerName) }}</span></span>
                }
                @if (marks(customer); as pills) {
                  <span class="cl-marks" [title]="pills.title">
                    @for (pill of pills.shown; track pill) { <span class="wk-pill tone-grey">{{ pill }}</span> }
                    @if (pills.more) { <span class="wk-pill tone-grey">+{{ pills.more }}</span> }
                  </span>
                }
              <button type="button" class="cl-check" [attr.aria-label]="'Bedrijfscheck voor ' + customer.company"
                      (click)="checking.set(customer)">
                <svg width="15" height="15" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
                  <path d="M4 20V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v4M2 20h8M8 7h1m3 0h1m-5 4h1m-1 4h1"/>
                  <circle cx="16" cy="15" r="4.3"/><path d="m19.2 18.2 3 3"/>
                </svg><span>Bedrijfscheck
                  @if (checks().get(customer.id!); as check) {
                    <small [class.pending]="check.running">{{ check.running ? 'Bezig…' : '✓ Bewaard' }}</small>
                  }
                </span>
              </button>
            </div>
          </div>
        } @empty {
          @if (loading()) {
            <app-skeleton kind="list" [rows]="4" />
          } @else {
            <div class="empty"><div class="empty__title">
              Geen klanten gevonden</div></div>
          }
        }
      </div></div>
      @if (selectedCustomer(); as customer) {
        <aside #preview class="cl-inspector" aria-label="Geselecteerde klant" [attr.tabindex]="side() ? 0 : null">
          <app-customer-inspector [customer]="customer" [choices]="side() ? filtered() : null"
                                  (picked)="previewCustomer($event)" (edit)="open(customer)" (review)="review(customer)" (research)="checking.set(customer)" />
        </aside>
      }
      </div>
      }
    </div>

    <app-quick-add place="customers" (create)="open(null)" />

    @if (phoneCustomer(); as customer) {
      <app-sheet title="Klantgegevens" variant="ios" (closed)="phoneCustomer.set(null)">
        <app-customer-inspector body [customer]="customer" [showEdit]="false" (review)="review(customer)" (research)="phoneCustomer.set(null); checking.set(customer)" />
        <button foot class="btn btn--primary" type="button" (click)="open(customer)">Bewerken</button>
      </app-sheet>
    }

    @if (checking(); as customer) {
      <app-sheet title="Bedrijfscheck" class="research-sheet" [wide]="true" [backdropCloses]="true" (closed)="checking.set(null)">
        <app-company-research body kind="CUSTOMER" [standalone]="true" [requestId]="customer.id!" [customer]="customer" (edit)="review(customer)" />
        <button foot type="button" class="btn btn--primary" (click)="review(customer)">Klantfiche bewerken</button>
      </app-sheet>
    }

    @if (sheet(); as open) {
      <app-customer-sheet [knownCustomers]="customers()" [customer]="open.customer" [countries]="countries()" [checkOpen]="!!open.review"
                          (closed)="sheet.set(null)" (saved)="sheetDone($event)" (removed)="sheetDone()" />
    }
  `,
  styles: `
    /* Status filter and sort on one line on the desk, the sort under it (right-aligned) when the row is too narrow for
       both; the phone gets chips and a sort line of its own. */
    .cl-tools { container: cl-tools / inline-size; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; margin-bottom: 12px; min-width: 0; }
    .cl-tools app-segmented { min-width: 0; max-width: 100%; }
    /* The kit swaps to the short labels only inside a .wk-toolbar (container wk-bar); this row is not one, so the
       same swap is said here: one word per status on a desk window of ~800 px, where the full ones pushed the sort out of view. */
    @container cl-tools (max-width: 719.98px) {
      :host ::ng-deep .cl-tools .wk-seg__opt:has(.wk-seg__short) .wk-seg__full { display: none; }
      :host ::ng-deep .cl-tools .wk-seg__short { display: inline; }
    }
    .cl-sort { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; flex: none; color: var(--muted); font-size: 12.5px; }
    .cl-sort .select { width: auto; min-height: 32px; padding-block: 0; font-size: 13px; }
    .cl-sort--phone { display: flex; justify-content: flex-end; margin: -4px 0 12px; }
    .cl-chip-count { color: inherit; opacity: .75; font-size: 12px; font-variant-numeric: tabular-nums; }

    .cl-workspace { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-items: start; }
    .cl-inspector { display: none; }
    .cl-customer-list { min-width: 0; overflow: hidden; border-radius: var(--r-lg); }
    @media (min-width: 1024px), (min-width: 680px) and (hover: hover), (min-width: 600px) and (hover: none) {
      .cl-workspace:has(.cl-inspector) { grid-template-columns: minmax(0, 1fr) clamp(254px, 38vw, 350px); }
      .cl-inspector { display: block; position: sticky; top: calc(var(--appbar-h, 54px) + 12px); min-width: 0; }
      .cl-active { background: var(--rose-soft); box-shadow: inset 3px 0 var(--rose); }
    }
    :host ::ng-deep .research-sheet .sheet__body { background: color-mix(in srgb,var(--surface-2) 85%,var(--surface)); }
    @media (min-width: 1024px) {
      :host ::ng-deep .research-sheet .sheet.sheet--wide { max-width: 1060px; height: min(91dvh, 970px); max-height: 91dvh; }
      :host ::ng-deep .research-sheet .sheet .sheet__body { padding: 18px 22px 22px; }
    }
    @media (max-width: 680px) {
      :host ::ng-deep .research-sheet .sheet { height: min(95dvh, calc(100dvh - var(--safe-t) - 6px)); max-height: 96dvh; }
      :host ::ng-deep .research-sheet .sheet__body { padding: 8px 11px 16px; }
      :host ::ng-deep .research-sheet .sheet__head { padding: 2px 9px 2px 16px; min-height: 43px; }
    }
    .cl-check { display: inline-flex; gap: 5px; align-items: center; justify-content: center; background: var(--rose-soft);
      border: 1px solid var(--rose-line); padding: 5px 9px; color: var(--rose-dark); font: inherit; font-size: 12px;
      font-weight: 670; min-height: 34px; border-radius: 10px; white-space: nowrap; cursor: pointer; }
    .cl-check small { display: block; color: var(--ok); font-size: 11px; font-weight: 580; line-height: 1.35; }
    .cl-check small.pending { color: var(--muted); }
    .cl-check:hover { background: var(--rose-line); }
    .cl-check:focus-visible { outline: 2px solid var(--rose-dark); outline-offset: 2px; }
    .cl-side .list-item__end { margin: 6px 10px 6px 0; }
    @media (pointer: coarse) { .cl-check { min-height: 42px; } }
    .customer-open:focus-visible { outline: 2px solid var(--rose); outline-offset: -2px; }

    .customer-open { display: flex; align-items: center; gap: 12px; flex: 1; align-self: stretch; min-width: 0; border: 0; background: transparent;
      padding: 0; text-align: left; cursor: pointer; border-radius: 8px; color: inherit; font: inherit; }
    .cl-since { color: var(--muted-2); }
    .cl-since--body { display: none; }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .cl-since--body { display: block; }
      .list-item__end .cl-since { display: none; }
    }
    .cl-marks { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px; }
    .cl-marks .wk-pill { height: 18px; padding: 0 6px; font-size: 10px; }

    /* One toolbar row on the open Duo. Match the hinge tracks supplied by
       host-r5 to keep each control, list and preview within its own pane. */
    .content.cl-side {
      grid-template-rows: auto minmax(0, 1fr);
      height: calc(100dvh - var(--appbar-h));
      padding-block: 6px max(8px, var(--safe-b));
      row-gap: 8px;
    }
    .content.cl-side > .search-bar { grid-area: 1 / 1; margin: 0; min-width: 0; }
    .cl-side .search-bar .input { min-height: 44px; height: 44px; padding-block: 0; }
    .content.cl-side > .cl-filters {
      grid-area: 1 / 2; display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr);
      gap: 8px; min-width: 0;
    }
    .cl-filters label { display: block; position: relative; margin: 0; min-width: 0; }
    .cl-filters label > span {
      position: absolute; top: 4px; left: 10px; color: var(--muted);
      font-size: 11px; line-height: 13px; font-weight: 550; pointer-events: none;
    }
    .cl-filters label .select {
      width: 100%; min-width: 0; min-height: 44px; padding: 15px 26px 0 9px;
      font-size: 16px; color: var(--ink); background-position: right 9px center;
    }
    .cl-filters .select.is-filtered { border-color: var(--rose-mid); background-color: var(--rose-soft); }
    .content.cl-side .cl-workspace {
      min-height: 0; grid-row: 2; grid-template-rows: minmax(0, 1fr); align-self: stretch; align-items: stretch;
    }
    .cl-side .cl-customer-list, .cl-side .cl-inspector {
      position: static; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; scroll-padding-block: 4px;
    }
    .cl-side .cl-inspector { border-radius: var(--r-lg); }
    .cl-side :is(.cl-customer-list, .cl-inspector):focus-visible { outline: 2px solid var(--rose); outline-offset: 1px; }
    .cl-side .list-item { padding: 0; }
    .cl-side .customer-open { gap: 8px; padding: 8px 11px; }
    .cl-side .cl-since--body { display: none; }
    .cl-side .list-item__end { max-width: 43%; }
    .cl-side .list-item__end .cl-since { display: block; font-size: 11px; }
    .cl-side .cl-marks .wk-pill { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  `,
})
export class CustomerList {
  private readonly auth = inject(Auth);
  private readonly research = inject(CompanyResearchApi);
  protected readonly checks = signal(new Map<number, ResearchStatus>());
  private readonly sales = inject(SalesApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly ui = inject(Ui);
  readonly desktop = inject(DesktopViewport);
  private readonly canvas = inject(DuoCanvas);
  private readonly destroy = inject(DestroyRef);
  protected readonly side = computed(() => this.canvas.pose() === 'side');
  private readonly register = viewChild<ElementRef<HTMLElement>>('register');
  private readonly preview = viewChild<ElementRef<HTMLElement>>('preview');

  readonly sorts = CUSTOMER_SORTS;
  readonly metaLine = metaLine;
  readonly customerSince = customerSince;
  readonly crmStatusLabel = crmStatusLabel;

  readonly customers = signal<Customer[]>([]);
  readonly countries = signal<Country[]>([]);
  readonly query = signal('');
  readonly status = signal<CrmStatus | 'ALLE'>('ALLE');
  readonly sort = signal<CustomerSort>(readStoredSort());
  /** The open sheet: the customer it edits, or null inside for "Nieuwe klant"; null when no sheet is open. */
  readonly checking = signal<Customer | null>(null);
  readonly sheet = signal<{ customer: Customer | null; review?: boolean } | null>(null);
  readonly loading = signal(true);
  readonly selectedId = signal<number | null>(null);
  readonly phoneCustomer = signal<Customer | null>(null);

  constructor() {
    effect(cleanup => {
      const session = this.auth.workspaceSession();
      const customers = this.customers();
      this.checks.set(new Map());
      if (!session || !customers.length) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let request: Subscription | undefined;
      const load = () => {
        if (this.auth.workspaceSession() !== session) return;
        clearTimeout(timer);
        request?.unsubscribe();
        request = this.research.statuses().subscribe({
          next: rows => {
            this.checks.set(new Map(rows.map(row => [row.customerId, row])));
            if (rows.some(row => row.running)) timer = setTimeout(load, 5000);
          },
          error: () => { /* Keep access to the actual report even when its optional status fails. */ },
        });
      };
      load();
      const updates = this.research.customerUpdated.subscribe(load);
      cleanup(() => { request?.unsubscribe(); updates.unsubscribe(); clearTimeout(timer); });
    });
    // Keep an inspected record in view after jumping by name or sorting,
    // without scrolling the document or snapping the list on ordinary swipes.
    let inspected: number | null = null;
    afterRenderEffect(() => {
      if (!this.side()) return;
      const current = this.selectedCustomer()?.id ?? null;
      const panel = this.preview()?.nativeElement;
      if (panel && current !== inspected) panel.scrollTop = 0;
      inspected = current;
      const register = this.register()?.nativeElement;
      if (!register || !this.filtered().length) return;
      const row = register.querySelector('.cl-active')?.getBoundingClientRect();
      if (!row) return;
      const bounds = register.getBoundingClientRect();
      if (row.top < bounds.top) register.scrollTop -= bounds.top - row.top;
      else if (row.bottom > bounds.bottom) register.scrollTop += row.bottom - bounds.bottom;
    });
    /* Deep links (the sales hero, the future CRM menu) filter the list straight to one customer or one status. */
    const query = this.route.snapshot.queryParamMap;
    const q = query.get('q');
    if (q) this.query.set(q);
    const status = (query.get('status') ?? '').toUpperCase();
    if (STATUS_VALUES.includes(status)) this.status.set(status as CrmStatus);
    void this.load();
    /* ?klant=<id> (the bell's "Nieuwe klant via Partnerportaal", a link elsewhere): open that customer's sheet once the
       list is there, also when the link is followed while this screen is already open. */
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const id = Number(params.get('bedrijfscheck') ?? params.get('klant'));
      if (Number.isSafeInteger(id) && id > 0) {
        this.wantedCheck = params.has('bedrijfscheck');
        this.wantedId = id;
        /* The first read is under way and opens it; a list that is already there may not hold this customer yet. */
        if (!this.loading()) void this.load();
      }
      if (params.get('nieuw') === '1') {
        void this.router.navigate([], { queryParams: { nieuw: null }, queryParamsHandling: 'merge', replaceUrl: true, relativeTo: this.route });
        this.open(null);
      }
    });
  }

  /** Set when the list could not be fetched: the screen shows why and Opnieuw proberen instead of a skeleton forever. */
  readonly loadError = signal<string | null>(null);

  private async load(): Promise<void> {
    try {
      const [customers, countries] = await Promise.all([
        this.sales.customers(), this.sales.countries()]);
      this.customers.set(customers);
      /* A new customer's sheet that opened before this list takes the default country from it (customer-sheet.ts). */
      this.countries.set(countries);
      this.loadError.set(null);
      this.openWanted();
    } catch (failure: unknown) {
      this.loadError.set(messageOf(failure, LOAD_ERROR_FALLBACK));
    } finally {
      this.loading.set(false);
    }
  }

  /** The customer ?klant= asks for, until the list holds it. */
  private wantedId: number | null = null;
  private wantedCheck = false;

  private openWanted(): void {
    const id = this.wantedId;
    if (id == null || this.loading() && !this.customers().length) return;
    const customer = this.customers().find((candidate) => candidate.id === id);
    if (!customer && !this.customers().length) return;
    this.wantedId = null;
    void this.router.navigate([], { queryParams: { klant: null, bedrijfscheck: null }, queryParamsHandling: 'merge', replaceUrl: true, relativeTo: this.route });
    if (customer && this.wantedCheck) {
      this.selectedId.set(id);
      this.checking.set(customer);
    } else if (customer) this.sheet.set({ customer });
    else this.ui.toast('Deze klant bestaat niet meer', 'err');
  }

  /** "via Verhoeven": the partner in one word on a list row. */
  viaName(partnerName: string | null | undefined): string {
    return partnerShortName(partnerName, 'partner');
  }

  retryLoad(): void {
    if (this.loading()) return;
    this.loading.set(true);
    void this.load();
  }

  /** The search alone: the counts behind the status filter come from here, so they say what each choice would show. */
  private readonly searched = computed(() => filterCustomers(this.customers(), this.query(), 'ALLE'));

  /* Sorted on the Dutch country name the row shows, not on the ISO code. */
  readonly filtered = computed(() => sortCustomers(filterCustomers(this.searched(), '', this.status()), this.sort(), countryName));

  readonly selectedCustomer = computed(() => {
    const rows = this.filtered();
    return rows.find((customer) => customer.id === this.selectedId()) ?? rows[0] ?? null;
  });

  inspect(customer: Customer): void {
    this.selectedId.set(customer.id);
    if (!this.desktop.active() && !window.matchMedia(WIDE_PHONE_MEDIA).matches) this.phoneCustomer.set(customer);
  }

  protected previewCustomer(id: number): void {
    const customer = this.filtered().find(item => item.id === id);
    if (customer) this.inspect(customer);
  }

  activateCustomer(event: Event, customer: Customer): void {
    if (!this.desktop.active() && !window.matchMedia(WIDE_PHONE_MEDIA).matches) return;
    if (customer.id !== this.selectedCustomer()?.id) return;
    event.preventDefault();
    this.open(customer);
  }

  readonly statusOptions = computed<SegmentOption[]>(() => {
    const searched = this.searched();
    return [
      { id: 'ALLE', label: 'Alle', count: searched.length },
      ...CRM_STATUSES.map((status) => ({
        id: status.value,
        /* The chip row of the phone is narrow: one word there; the desk says the full one and falls back to the
           short one when its toolbar is too narrow for all five (the container query in the styles). */
        label: this.desktop.active() ? status.label : status.short,
        shortLabel: this.desktop.active() ? status.short : undefined,
        count: searched.filter((customer) => customer.crmStatus === status.value).length,
      })),
    ];
  });

  /** "🇧🇪 België · DAP" under a row; the flag or the incoterm can be missing, the separator goes with them. */
  placeLine(customer: Customer): string {
    return metaLine([`${countryFlag(customer.countryCode)} ${countryName(customer.countryCode)}`, customer.incoterm]);
  }

  setStatus(value: string): void {
    const status = STATUS_VALUES.includes(value) ? value as CrmStatus : 'ALLE';
    this.status.set(status);
    void this.router.navigate([], { queryParams: { status: status === 'ALLE' ? null : status }, queryParamsHandling: 'merge', replaceUrl: true, relativeTo: this.route });
  }

  setSort(value: string): void {
    const sort = CUSTOMER_SORTS.some((option) => option.value === value) ? value as CustomerSort : 'NAAM';
    this.sort.set(sort);
    try { localStorage.setItem(SORT_KEY, sort); } catch { /* a convenience: without storage the sort lasts this visit */ }
  }

  statusTone(status: CrmStatus | null | undefined): CrmTone | null {
    return CRM_STATUSES.find((entry) => entry.value === status)?.tone ?? null;
  }

  /** The ticked touchpoints of a row: up to three short pills, the rest as "+n", all of them with their dates in the title. */
  marks(customer: Customer): { shown: string[]; more: number; title: string } | null {
    const ticked = customer.touchpoints ?? [];
    if (!ticked.length) return null;
    const shorts = TOUCHPOINT_KINDS.filter((kind) => ticked.some((touchpoint) => touchpoint.kind === kind.kind)).map((kind) => kind.short);
    const unknown = ticked.filter((touchpoint) => !TOUCHPOINT_KINDS.some((kind) => kind.kind === touchpoint.kind)).map((touchpoint) => touchpoint.kind);
    const all = [...shorts, ...unknown];
    const year = new Date().getFullYear();
    return {
      shown: all.slice(0, MARKS_SHOWN),
      more: Math.max(0, all.length - MARKS_SHOWN),
      title: ticked.map((touchpoint) => `${touchpointLabel(touchpoint.kind)} · ${touchpointStamp(touchpoint, year)}`).join('\n'),
    };
  }

  review(customer: Customer) {
    void this.openStored(customer.id, true);
  }

  open(customer: Customer | null): void {
    if (customer) void this.openStored(customer.id);
    else {
      this.opening = null;
      this.sheet.set({ customer });
    }
  }

  /** The customer whose sheet is on its way; another one, or Nieuw, takes its place. */
  private opening: number | null = null;

  /** Left while a sheet is on its way, this list is not kept alive: the sheet or its message would still come. */
  canSuspend(): boolean {
    return this.opening === null;
  }

  /**
   * The sheet saves the whole record, so it opens with the one the server holds now: this list can be hours old, and
   * what a colleague changed since would be written back.
   */
  private async openStored(id: number | null, review = false): Promise<void> {
    if (this.opening === id) return;
    this.opening = id;
    try {
      const customers = await this.sales.customers();
      if (this.destroy.destroyed || this.opening !== id) return;
      this.customers.set(customers);
      this.checking.set(null);
      this.phoneCustomer.set(null);
      const customer = customers.find((candidate) => candidate.id === id);
      if (customer) this.sheet.set({ customer, review });
      else this.ui.toast('Deze klant bestaat niet meer', 'err');
    } catch (failure: unknown) {
      if (!this.destroy.destroyed && this.opening === id) this.ui.toast(messageOf(failure, 'De klant kon niet worden geopend.'), 'err');
    } finally {
      if (this.opening === id) this.opening = null;
    }
  }

  /** The sheet saved or deleted (and said so): it closes, the saved customer is the selected one and the list is read again. */
  sheetDone(saved?: Customer): void {
    this.sheet.set(null);
    if (saved) {
      this.customers.update((customers) => [...customers.filter((customer) => customer.id !== saved.id), saved]);
      this.selectedId.set(saved.id);
    }
    void this.load();
  }

  async newOrder(customer: Customer): Promise<void> {
    const view = await this.sales.createOrder(
      customer.id!, customer.countryCode, customer.incoterm);
    await this.router.navigate(['/sales', view.order.id, 'edit']);
  }
}

/** The last chosen sort, NAAM when none was kept or storage is off. */
function readStoredSort(): CustomerSort {
  try {
    const stored = localStorage.getItem(SORT_KEY);
    if (stored && CUSTOMER_SORTS.some((option) => option.value === stored)) return stored as CustomerSort;
  } catch { /* private mode */ }
  return 'NAAM';
}
