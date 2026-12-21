import { CompanyTrade } from './company-trade';
import { CustomerSources } from './customer-sources';
import { CompanyOnline } from './company-online';
import { VatPreviewCard } from './vat-preview';
import { ChangeDetectionStrategy, Component, ElementRef, viewChild, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Customer } from '../../core/api/models';
import { NgTemplateOutlet } from '@angular/common';
import { Icon } from '../../shared/icon';
import { countryFlag, countryName } from '../../core/api/geo';
import { crmStatusLabel, touchpointLabel } from '../customers/customer-form';
import { CompanyRelation } from './company-relation';
import { CompanyFinance } from './company-finance';
import { CompanyAnalysis } from './company-analysis';
import { CompanyPatch, CompanySuggestionPanel } from './company-suggestion';
import { Subscription } from 'rxjs';
import { Auth } from '../../core/api/auth';
import { CompanyResearchApi, CustomerSource, ResearchKind, ResearchView, VatState } from '../../core/api/company-research-api';
import { DateNlPipe, DateTimeNlPipe } from '../../shared/pipes';

const VAT: Record<VatState, string> = {
  PENDING: 'Btw controleren…', VALID: 'Btw geldig in VIES', INVALID: 'Niet bevestigd in VIES',
  UNAVAILABLE: 'VIES niet bereikbaar', FORMAT: 'Controleer btw-nummer', UNSUPPORTED: 'Land buiten VIES',
  MISSING: 'Geen btw-nummer',
};

@Component({
  selector: 'app-company-research',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompanyTrade, CustomerSources, CompanyOnline, VatPreviewCard, CompanyAnalysis, CompanySuggestionPanel, CompanyFinance, CompanyRelation, Icon, DateTimeNlPipe, DateNlPipe, NgTemplateOutlet],
  templateUrl: './company-research-card.html',
  styleUrl: './company-research-card.scss',
})
export class CompanyResearchCard {
  readonly kind = input.required<ResearchKind>();
  readonly customer = input<Customer | null>(null);
  readonly standalone = input(false);
  readonly openDossier = output<void>();
  readonly overviewLink = input(false);
  readonly page = signal<'overview' | 'trade' | 'online' | 'figures' | 'registry' | 'sources'>('overview');
  readonly sections = [
    { id: 'overview', label: 'Overzicht', icon: 'grid' },
    { id: 'trade', label: 'Handel', icon: 'truck' },
    { id: 'online', label: 'Online', icon: 'globe' },
    { id: 'figures', label: 'Cijfers', icon: 'analytics' },
    { id: 'registry', label: 'Gegevens', icon: 'book' },
    { id: 'sources', label: 'Bronnen', icon: 'link' },
  ] as const;
  readonly result = computed(() => this.historic() ?? this.view());
  readonly report = computed(() => this.result()?.report);
  readonly dossier = computed(() => this.report()?.analysis?.profile?.dossier);
  readonly hasTrade = computed(() => {
    const d = this.dossier();
    return !!(d?.findings.length || d?.role || d?.testOffer || d?.followUp || d?.localQuestion);
  });
  readonly kvk = computed(() => {
    const item = this.dossier()?.findings.find(point => point.label === 'KVK-nummer');
    const number = item?.fact.text.match(/^\d{8}\b/)?.[0];
    return number && item ? { number, fact: item.fact } : null;
  });
  readonly mirrorsHolder = computed(() => {
    const sources = this.report()?.analysis?.holder?.sources;
    return !!sources?.length && this.extraSources().length > 0 && this.extraSources().every(item =>
      item.scope === 'NUMBER' && sources.some(source => source.url === item.url));
  });
  readonly country = computed(() => this.customer()?.countryCode || this.result()?.basis?.country || '');
  readonly countryLabel = computed(() => countryName(this.country()) || this.country());
  readonly flag = computed(() => this.country() ? countryFlag(this.country()) : '');
  readonly company = computed(() => this.customer()?.company || this.report()?.company || this.result()?.basis?.company || 'Bedrijfscheck');
  readonly submittedNumber = computed(() => this.report()?.vat.number || this.result()?.basis?.number || this.customer()?.vatNumber || '');
  readonly town = computed(() => [this.customer()?.city, this.countryLabel()].filter(Boolean).join(' · '));
  readonly isUkRegistration = computed(() => this.report()?.registry?.source === 'Companies House'
    && this.report()?.vat.status === 'UNSUPPORTED' && !!this.report()?.registry?.registration);
  readonly match = computed(() => {
    const data = this.report();
    if (!data) return this.result()?.basis?.issue ? VAT[this.result()!.basis!.issue!] : 'Nog niet gecontroleerd';
    if (this.isUkRegistration() && !data.identityConflict) return 'Bedrijfsnummer gevonden · btw apart controleren';
    return data.vat.countryMismatch ? 'Btw-land wijkt af' : data.identityConflict || data.vat.nameMatch === 'DIFFERENT'
      ? (data.vat.status === 'VALID' ? 'Btw geldig · naam wijkt af' : 'Naam wijkt af') : VAT[data.vat.status];
  });
  readonly foundedAgo = computed(() => {
    const current = new Date();
    const start = this.report()?.registry?.startDate;
    const founded = this.report()?.founded?.text;
    if (!founded) return '';
    let years = current.getFullYear() - Number(founded);
    if (start && current.getMonth() * 100 + current.getDate() < (Number(start.slice(5,7)) - 1) * 100 + Number(start.slice(8,10))) years--;
    return years < 0 || !Number.isInteger(years) ? '' : years === 0 ? 'Minder dan 1 jaar' : years + ' jaar geleden';
  });
  readonly supplemental = signal<CustomerSource[]>([]);
  readonly extraSources = computed(() => this.historic() ? [] : this.supplemental());
  readonly sourceError = signal(false);
  readonly sources = computed(() => {
    const d = this.report();
    const items = new Map<string,{url: string; label: string; roles: string[]}>();
    const add = (url: string | null | undefined, label: string | undefined, reason: string) => {
      if (!url || !url.startsWith('https://') || !label) return;
      const item = items.get(url) || {url, label, roles: [] as string[]};
      if (!item.roles.includes(reason)) item.roles.push(reason);
      items.set(url, item);
    };
    if (d?.vat.checkedAt) add('https://ec.europa.eu/taxation_customs/vies/?locale=nl', 'EU VIES', 'Btw-controle');
    add(d?.registry?.url, d?.registry?.source, 'Bedrijfsregister');
    add(d?.founded?.url, d?.founded?.source, 'Startjaar');
    add(d?.turnover?.url, d?.turnover?.source, 'Omzet ' + d?.turnover?.year);
    for (const book of d?.accounts || []) add(book.url, book.source, 'Jaarcijfers ' + book.year);
    for (const [label, fact] of [['Activiteit', d?.activity ?? d?.analysis?.nameActivity], ['Aanbod', d?.analysis?.products],
      ['Klanten', d?.market], ['Verkoopkanalen', d?.analysis?.channels], ['Werkgebied', d?.analysis?.reach],
      ['Btw-voorstel', d?.suggestion?.foundBy]] as const) add(fact?.url, fact?.source, label);
    const profile = d?.analysis?.profile, holder = d?.analysis?.holder;
    for (const detail of d?.registry?.details?.facts ?? []) add(detail.fact.url, detail.fact.source, detail.label);
    for (const detail of profile?.dossier?.findings ?? []) add(detail.fact.url, detail.fact.source, detail.label);
    for (const entry of profile?.links ?? []) add(entry.url, entry.source, entry.label);
    for (const [label, fact] of [['Positionering', profile?.positioning], ['Doelgroep', profile?.audience],
      ['Online aanbod', profile?.online], ['Activiteitscode', profile?.classification], ['Inschrijving', profile?.registration],
      ['Rechtsvorm', profile?.legalForm], ['Activiteit btw-houder', holder?.activity], ['Code btw-houder', holder?.classification],
      ['Rechtsvorm btw-houder', holder?.legalForm], ['Inschrijving btw-houder', holder?.registration],
      ['Adres btw-houder', holder?.office], ['Omzet btw-houder', holder?.turnover], ['Oprichting btw-houder', holder?.founded],
      ['Personeel btw-houder', holder?.employees], ['Registernummer', holder?.reference]] as const) add(fact?.url, fact?.source, label);
    for (const item of holder?.sources ?? []) add(item.url, item.source, item.text);
    for (const item of d?.registry?.details?.publications ?? []) add(item.url, this.isUkRegistration() ? 'Companies House' : 'Belgisch Staatsblad', item.subject + ' · ' + item.date);
    for (const link of this.extraSources()) add(link.url, link.source, link.scope === 'NUMBER' ? 'Btw-houder · handmatig' : 'Handmatig aangevuld');
    return [...items.values()];
  });
  readonly headline = computed(() => {
    const report = this.report();
    if (!report) return '';
    const activity = report.identityConflict
      ? report.analysis?.holder?.activity?.text ?? this.extraSources().find(item => item.scope === 'NUMBER' && item.activity)?.activity
      : report.activity?.text ?? report.registry?.activity ?? this.extraSources().find(item => item.scope === 'COMPANY' && item.activity)?.activity;
    if (!activity) return '';
    const first = activity.split('. ')[0] || activity;
    return (report.identityConflict ? 'Activiteit btw-houder' : 'Activiteit') + ' · ' + (first.length >= 20 ? first : activity);
  });
  readonly crm = crmStatusLabel;
  readonly point = touchpointLabel;
  readonly noAction = computed(() => !!this.result()?.basis?.issue && !this.result()?.basis?.canSearchName);
  readonly fullAddress = computed(() => {
    const c = this.customer();
    return [c?.address, [c?.postalCode, c?.city].filter(Boolean).join(' '), this.countryLabel()].filter(Boolean).join(', ');
  });
  readonly officialAddress = computed(() => this.report()?.registry?.address || this.report()?.vat.address);
  readonly safe = computed(() => this.report()?.vat.status === 'VALID' && !this.report()?.identityConflict);
  readonly proposal = computed(() => this.report()?.suggestion ?? this.report()?.reviewAddress);
  readonly holder = computed(() => this.report()?.reviewAddress ? this.report()?.vat.name ?? null : null);
  readonly alternateOffice = computed(() => this.extraSources().find(item => item.scope === 'NUMBER' && item.office)?.office ?? this.report()?.analysis?.holder?.office?.text ?? null);
  readonly canAdopt = computed(() => !this.historic() && this.fresh() && !this.showingPrior() && !!this.proposal());
  readonly visiblySaved = computed(() => this.result()?.state === 'READY' && !!this.report());
  readonly addressAction = computed(() => {
    const saved = this.customer(), suggestion = this.proposal();
    if (!saved || !suggestion || !this.canAdopt()) return '';
    if (this.holder() && this.extraSources().some(item => item.officeProposal?.address)) return 'Adres kiezen';
    if (suggestion.alternative) return 'Btw-voorstel';
    if (!suggestion.address) return '';
    const same = (left: string | null, right: string | null) =>
      (left ?? '').trim().toLowerCase().replace(/\s+/g,'') === (right ?? '').trim().toLowerCase().replace(/\s+/g,'');
    if (same(saved.address, suggestion.address) && same(saved.city, suggestion.city) && same(saved.postalCode, suggestion.postalCode)) return '';
    return saved.address?.trim() ? 'Adres wijkt af' : 'Adres aanvullen';
  });
  readonly latest = computed(() => this.report()?.accounts?.[0]);
  readonly canUpdate = computed(() => !!this.result()?.refreshAt && !this.historic() && !this.busy());
  readonly publicIdentity = computed(() => this.report()?.vat.name || this.report()?.registry?.name);
  readonly referenceLabel = computed(() => this.kind() === 'CUSTOMER' ? 'Op de klantfiche' : this.kind() === 'SALE' ? 'Op de order' : 'Op de aanvraag');
  readonly editing = input(false);
  readonly edit = output<void>();
  readonly apply = output<CompanyPatch>();
  readonly historic = signal<ResearchView | null>(null);
  readonly history = signal<ResearchView[] | null>(null);
  readonly historyError = signal(false);
  readonly fresh = computed(() => {
    const checkedAt = this.proposal()?.checkedAt;
    return !!checkedAt && Date.parse(checkedAt) + 86400000 > Date.now();
  });
  readonly showingPrior = computed(() => {
    const value = this.view();
    return !value || value.state === 'FAILED' || (value.state === 'RUNNING' && value.report?.aiState !== 'PENDING');
  });
  readonly requestId = input.required<number>();
  readonly compact = input(false);
  /** A changed buyer on the same saved order invalidates what we saw. */
  readonly identity = input<string | number | null>(null);
  readonly view = signal<ResearchView | null>(null);
  readonly vatLabels = VAT;
  readonly expanded = signal(true);
  readonly busy = signal(false);
  readonly problem = signal('');
  readonly cooldown = signal(false);
  readonly unknown = computed(() => this.busy() ? 'Bezig…' : 'Niet gevonden');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly navigation = viewChild<ElementRef<HTMLElement>>('navigation');
  private readonly research = inject(CompanyResearchApi);
  private readonly auth = inject(Auth);
  private work = new Subscription();

  constructor() {
    effect(cleanup => {
      const session = this.auth.workspaceSession(), id = this.requestId(), kind = this.kind();
      this.sourceError.set(false);
      this.supplemental.set([]);
      if (!session || kind !== 'CUSTOMER' || id <= 0 || !this.expanded()) return;
      const call = this.research.sources(id).subscribe({
        next: items => this.supplemental.set(items), error: () => this.sourceError.set(true),
      });
      cleanup(() => call.unsubscribe());
    });
    effect(cleanup => {
      const session = this.auth.workspaceSession();
      const id = this.requestId();
      const kind = this.kind();
      this.identity();
      this.expanded.set(!this.compact());
      this.page.set('overview');
      this.problem.set('');
      this.view.set(null);
      this.historic.set(null);
      this.history.set(null);
      this.busy.set(false);
      if (!session || id <= 0) return;
      untracked(() => this.start(kind === 'CUSTOMER' ? 'poll' : 'open'));
      const updates = kind === 'CUSTOMER' ? this.research.customerUpdated.subscribe(event => {
        if (event.id === id && event.from !== this) this.start('poll');
      }) : null;
      cleanup(() => { this.work.unsubscribe(); updates?.unsubscribe(); });
    });
  }

  toggle() {
    if (this.overviewLink()) { this.openDossier.emit(); return; }
    this.expanded.update(visible => !visible);
    if (this.expanded()) this.page.set('overview');
  }

  navigate(page: 'overview' | 'trade' | 'online' | 'figures' | 'registry' | 'sources') {
    this.page.set(page);
    if (page === 'sources' && this.kind() === 'CUSTOMER' && !this.historic()) this.loadHistory();
    const anchor = page === 'overview' ? this.heading() : this.navigation();
    if (this.standalone()) anchor?.nativeElement.scrollIntoView({block: 'start'});
    else anchor?.nativeElement.scrollIntoView({block: 'nearest'});
  }

  loadHistory() {
    if (this.history() || this.busy()) return;
    this.historyError.set(false);
    this.work.add(this.research.previous(this.requestId()).subscribe({
      next: rows => this.history.set(rows),
      error: () => this.historyError.set(true),
    }));
  }

  showPrevious(entry: ResearchView | null) {
    this.page.set('overview');
    this.historic.set(entry);
    this.heading()?.nativeElement.scrollIntoView({block: 'start'});
  }

  retry() {
    this.start(this.kind() === 'CUSTOMER' ? 'poll' : 'open');
  }

  start(action: 'open' | 'poll' | 'refresh') {
    const kind = this.kind();
    const id = this.requestId();
    if (action !== 'poll') this.page.set('overview');
    this.work.unsubscribe();
    const scope = this.work = new Subscription();
    this.history.set(null);
    this.historyError.set(false);
    this.historic.set(null);
    this.cooldown.set(false);
    this.busy.set(true);
    this.problem.set('');
    const started = Date.now();
    const load = (mode: 'open' | 'poll' | 'refresh') => {
      const request = this.research.check(kind, id, mode);
      scope.add(request.subscribe({
        next: result => {
          this.view.set(result);
          if (this.page() === 'trade' && !this.hasTrade()) this.page.set('overview');
          if (kind === 'CUSTOMER' && mode !== 'poll') this.research.customerUpdated.next({id, from: this});
          if (result.state === 'RUNNING' && Date.now() - started < 180000) {
            const delay = Date.now() - started < 10000 ? 1100 : 2700;
            const timer = setTimeout(() => load('poll'), delay);
            scope.add(() => clearTimeout(timer));
            return;
          }
          this.busy.set(false);
          if (this.page() === 'sources' && kind === 'CUSTOMER') this.loadHistory();
          this.problem.set(this.explain(result.state));
          const wait = result.refreshAt ? Date.parse(result.refreshAt) - Date.now() : 0;
          this.cooldown.set(wait > 0);
          if (wait > 0) {
            const timer = setTimeout(() => this.cooldown.set(false), wait + 100);
            scope.add(() => clearTimeout(timer));
          }
        },
        error: () => {
          this.busy.set(false);
          this.problem.set('De bedrijfscheck kon niet laden. Probeer het opnieuw.');
        },
      }));
    };
    load(action);
  }

  private explain(state: string): string {
    switch (state) {
      case 'RUNNING': return 'Het onderzoek duurt langer dan verwacht.';
      case 'LIMITED': return 'De limiet voor bedrijfschecks is bereikt. Probeer het later opnieuw.';
      case 'BUSY': return 'Alle controles zijn bezet. Probeer het zo opnieuw.';
      case 'NONE': return this.kind() === 'CUSTOMER' ? '' : 'De gegevens van de aanvraag zijn veranderd.';
      case 'OFF': return 'De bedrijfscheck staat tijdelijk uit.';
      case 'FAILED': return 'Het onderzoek is onderbroken.';
      default: return '';
    }
  }
}
