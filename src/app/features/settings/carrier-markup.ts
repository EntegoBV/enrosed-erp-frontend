import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { messageOf } from '../../core/api/errors';
import type { Carrier, CarrierMarkup } from '../../core/api/models';
import { SalesApi } from '../../core/api/sales-api';
import { EurPipe, NumPipe } from '../../shared/pipes';
import { Sheet, Ui } from '../../shared/ui';

const proposal: CarrierMarkup['bands'] = [
  { upToEur: 100, percent: 20 },
  { upToEur: 200, percent: 10 },
  { upToEur: 500, percent: 8 },
  { upToEur: 1000, percent: 5 },
  { upToEur: null, percent: 3 },
];

type Row = { limit: string; rate: string };
const decimal = (n: number) => String(n).replace('.', ',');
const rowsOf = (bands: CarrierMarkup['bands']): Row[] => bands.map(b => ({
  limit: b.upToEur === null ? '' : decimal(b.upToEur), rate: decimal(b.percent),
}));

/** Both a Belgian comma and a decimal point work, including on a phone's decimal keyboard. */
function numberOf(raw: string): number | null {
  const clean = raw.trim();
  return /^\d+(?:[.,]\d{1,2})?$/.test(clean) ? Number(clean.replace(',', '.')) : null;
}

function readSchedule(rows: Row[]): { error: string; bands: CarrierMarkup['bands'] } {
  const bands: CarrierMarkup['bands'] = [];
  let from = 0;
  for (const [index, row] of rows.entries()) {
    const upToEur = index === rows.length - 1 ? null : numberOf(row.limit);
    if (index < rows.length - 1 && (upToEur === null || upToEur <= from || upToEur > 10_000_000)) {
      return { bands, error: 'Schijf ' + (index + 1) + ' heeft een hogere grens nodig, tot € 10.000.000 met maximaal twee decimalen.' };
    }
    const percent = numberOf(row.rate);
    if (percent === null || percent > 100) {
      return { bands, error: 'Vul in schijf ' + (index + 1) + ' een percentage van 0 tot 100 in met maximaal twee decimalen.' };
    }
    bands.push({ upToEur, percent });
    from = upToEur ?? from;
  }
  return { bands, error: '' };
}

/** For the unsaved example only. Cents × basis points stay exact, round the sum once as in CarrierMarkup. */
export function markupExample(cost: number, bands: CarrierMarkup['bands']): number {
  const cents = Math.round(cost * 100);
  let from = 0, sum = 0;
  for (const band of bands) {
    const to = band.upToEur == null ? cents : Math.min(cents, Math.round(band.upToEur * 100));
    sum += (to - from) * Math.round(band.percent * 100);
    if (to >= cents) break;
    from = to;
  }
  return Math.round(sum / 10_000) / 100;
}

@Component({
  selector: 'app-carrier-markup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Sheet, EurPipe, NumPipe],
  template: `
    <app-sheet [title]="'ENROSED-marge · ' + carrier().name" (closed)="cancel()">
      <div body class="mark">
        <label class="mark-switch">
          <span><b>Automatisch toepassen</b>
            <small>Per zending in alle landen van {{ carrier().name }}, inclusief diesel en landtoeslagen.</small>
          </span>
          <input class="ios-switch" role="switch" type="checkbox" aria-label="Automatisch toepassen"
                 [disabled]="saving()" [checked]="enabled()" (change)="enabled.set($any($event.target).checked)" />
        </label>
        @if (enabled()) {
          <section class="example" aria-label="Rekenvoorbeeld">
            <div class="example-grid">
              <label><span>Vervoerskost</span>
                <span class="entry"><i>€</i><input aria-label="Vervoerskost voorbeeld" inputmode="decimal"
                  [value]="example()" (input)="example.set($any($event.target).value)" /></span>
              </label>
              <div><span>Onze marge</span>
                <strong>{{ preview() ? (preview()!.extra | eur) : '—' }}</strong>
              </div>
              <div class="customer" aria-live="polite"><span>Klant betaalt</span>
                <strong>{{ preview() ? (preview()!.total | eur) : '—' }}</strong>
              </div>
            </div>
            <div class="presets">
              @for (amount of amounts; track amount) {
                <button type="button" [attr.aria-pressed]="exampleCost() === amount"
                        (click)="example.set('' + amount)">€ {{ amount | num }}</button>
              }
            </div>
            @if (exampleCost() === null) {
              <small>Vul een kost van € 0 tot € 10.000.000 in met maximaal twee decimalen.</small>
            } @else if (preview(); as result) {
              <small>De totale opslag is {{ result.effective | num: 2 }}% van de vervoerskost. Alle bedragen zijn excl. btw.</small>
            }
          </section>
          <div class="mark-title">
            <b>Margeschijven</b>
            <button type="button" class="link-proposal" [disabled]="saving() || isProposal()" (click)="reset()">
              Voorstel terugzetten
            </button>
          </div>
          <p>Elk percentage geldt alleen voor het deel binnen die schijf.</p>
          <div class="band headers" aria-hidden="true"><span>Vanaf</span><span>Tot en met</span><span>Opslag</span></div>
          @for (row of rows(); track $index; let i = $index; let last = $last) {
            <div class="band">
              <span class="from">{{ i === 0 ? (0 | eur) : (lower(i) === null ? '—' : (lower(i) | eur)) }}</span>
              @if (last) {
                <span class="infinite">Onbeperkt</span>
              } @else {
                <label class="entry">
                  <i>€</i><input inputmode="decimal" [attr.aria-label]="'Bovengrens schijf ' + (i + 1)"
                    [disabled]="saving()" [value]="row.limit" (input)="edit(i, 'limit', $any($event.target).value)" />
                </label>
              }
              <label class="entry">
                <input inputmode="decimal" [attr.aria-label]="'Percentage schijf ' + (i + 1)"
                  [disabled]="saving()" [value]="row.rate" (input)="edit(i, 'rate', $any($event.target).value)" /><i>%</i>
              </label>
              @if (rows().length > 1) {
                <button class="remove" [attr.aria-label]="'Schijf ' + (i + 1) + ' verwijderen'" type="button"
                        [disabled]="saving()" (click)="remove(i)">×</button>
              }
            </div>
          }
          @if (schedule().error) { <p class="error" role="alert">{{ schedule().error }}</p> }
          <button type="button" class="btn btn--sm add" [disabled]="saving() || rows().length >= 50" (click)="add()">+ Schijf toevoegen</button>
        } @else {
          <div class="paused">
            @if (carrier().markup?.bands?.length) {
              <b>Geen automatische marge</b>
              <p>Je schijven blijven bewaard als je de marge uitschakelt.</p>
            } @else {
              <b>Voorstel voor {{ carrier().name }}</b>
              <p>Bij € 100 vervoerskost komt € 20 erbij. Bij € 200 komt € 30 erbij. Voor grotere zendingen daalt het percentage per schijf.</p>
              <button type="button" class="btn btn--sm" (click)="enabled.set(true)">Voorstel gebruiken</button>
            }
          </div>
        }
        <p class="mark-note">Geldt voor nieuwe documenten en wanneer je deze vervoerder opnieuw kiest. Bestaande offertes en facturen behouden hun schijven. De klant ziet één vrachtbedrag.</p>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      </div>
      <div foot style="display:contents">
        <button class="btn" type="button" [disabled]="saving()" (click)="cancel()">Annuleren</button>
        <button class="btn btn--primary" type="button" [disabled]="saving() || (enabled() && !!schedule().error)"
                (click)="save()">{{ saving() ? 'Opslaan…' : 'Marge opslaan' }}</button>
      </div>
    </app-sheet>
  `,
  styles: [`
    .mark { font-size:13px;font-variant-numeric:tabular-nums }
    .mark b { font-size:14px }
    .mark small,.mark p { display:block;margin:4px 0 0;color:var(--muted);font-size:12px;line-height:1.45 }
    .mark-switch,.mark-title { display:flex;align-items:center;justify-content:space-between;gap:12px }
    .mark-switch { cursor:pointer }
    .mark-switch span { min-width:0 }
    .mark-switch input { flex-shrink:0 }
    .example,.paused { margin:15px 0 11px;padding:13px 15px;border:1px solid var(--rose-line);border-radius:15px;background:var(--rose-soft) }
    .paused .btn { margin-top:12px }
    .example-grid { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px }
    .example-grid>* { display:grid;grid-template-rows:auto 38px;align-items:center;gap:5px;min-width:0 }
    .example-grid>div { text-align:right }
    .example-grid strong { font-size:18px;overflow-wrap:anywhere;line-height:1.15 }
    .customer strong { color:var(--rose-dark) }
    .example-grid>*>span:first-child,.headers { font-size:11.5px;font-weight:650;color:var(--ink-2) }
    .presets { display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 7px }
    .presets button { padding:5px 11px;min-height:32px;font:inherit;font-weight:600;font-size:12px;background:var(--surface);color:var(--rose-dark);border:1px solid var(--rose-line);border-radius:999px;cursor:pointer }
    .presets button[aria-pressed=true] { background:var(--action);border-color:var(--action);color:white }
    .mark-title { margin-bottom:-3px }
    .link-proposal,.remove { border:0;background:none;color:var(--rose-dark);cursor:pointer;font:inherit;font-weight:600 }
    .link-proposal { padding:0;min-height:34px;font-size:12px }
    .link-proposal:disabled { color:var(--muted);cursor:default }
    .band { display:grid;align-items:center;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr) minmax(0,1fr) 36px;gap:10px;padding:4px 0 }
    .headers { margin-top:10px;color:var(--muted) }
    .from { overflow-wrap:anywhere }
    .entry { display:flex;align-items:center;gap:5px;min-width:0;padding:0 10px;border:1px solid var(--line-strong);border-radius:10px;background:var(--surface) }
    .entry:focus-within { outline:2px solid var(--rose);outline-offset:1px }
    .entry input { min-width:0;width:100%;height:36px;border:none;outline:0;background:transparent;color:var(--ink);font:inherit;text-align:right;font-size:14px;font-weight:600 }
    .entry i,.infinite { color:var(--muted);font-style:normal }
    .remove { min-height:36px;font-size:21px;font-weight:450;color:var(--muted);border-radius:50% }
    .remove:hover { color:var(--danger);background:var(--surface-2) }
    .add { margin-top:9px }
    .mark .mark-note { margin-top:15px;padding-top:12px;border-top:1px solid var(--line) }
    .mark .error { color:var(--danger);font-weight:600;margin:8px 0 }
    @media (max-width: 679.98px), (hover: none) and (max-width: 1023.98px) {
      .example,.paused { padding:11px }
      .example-grid { gap:6px }
      .example-grid strong { font-size:15px }
      .presets button { flex:1;padding:5px 4px;white-space:nowrap;min-height:36px }
      .band { grid-template-columns:minmax(0,1fr) minmax(0,1.28fr) minmax(0,1fr) 34px;gap:6px;padding:3px 0 }
      .entry { padding:0 6px;gap:2px }
      .entry input { font-size:16px;height:40px }
      .remove { min-height:40px }
      .from,.infinite { font-size:12px }
      .mark .btn { min-height:40px }
    }
  `],
})
export class CarrierMarkupEditor {
  private readonly sales = inject(SalesApi);
  private readonly ui = inject(Ui);
  readonly carrier = input.required<Carrier>();
  readonly saved = output<Carrier>();
  readonly closed = output<void>();

  readonly enabled = linkedSignal(() => !!this.carrier().markup?.enabled);
  readonly rows = linkedSignal(() => {
    const bands = this.carrier().markup?.bands;
    return rowsOf(bands?.length ? bands : proposal);
  });
  readonly saving = signal(false);
  readonly error = signal('');
  readonly amounts = [100, 200, 500, 1000];
  readonly example = signal('200');
  readonly schedule = computed(() => readSchedule(this.rows()));
  readonly isProposal = computed(() => JSON.stringify(this.rows()) === JSON.stringify(rowsOf(proposal)));
  readonly exampleCost = computed(() => {
    const cost = numberOf(this.example());
    return cost !== null && cost <= 10_000_000 ? cost : null;
  });
  readonly preview = computed(() => {
    const cost = this.exampleCost();
    if (cost === null || this.schedule().error) return null;
    const extra = markupExample(cost, this.schedule().bands);
    return { extra, total: cost + extra, effective: cost ? extra * 100 / cost : 0 };
  });

  lower(i: number): number | null { return numberOf(this.rows()[i - 1].limit); }

  edit(index: number, field: keyof Row, raw: string): void {
    this.rows.update(rows => rows.map((row, i) => i === index ? { ...row, [field]: raw } : row));
  }

  add(): void {
    const rows = this.rows();
    const last = rows[rows.length - 1];
    const previous = rows.length > 1 ? this.lower(rows.length - 1) ?? 0 : 0;
    const limit = Math.round((previous + (previous >= 1000 ? 500 : 100)) * 100) / 100;
    this.rows.set([...rows.slice(0, -1), { ...last, limit: limit <= 10_000_000 ? decimal(limit) : '' }, last]);
  }

  remove(index: number): void {
    const rows = this.rows().filter((_, i) => i !== index);
    if (!rows.length) return;
    this.rows.set(rows.map((row, i) => i === rows.length - 1 ? { ...row, limit: '' } : row));
  }

  reset(): void { this.rows.set(rowsOf(proposal)); }

  cancel(): void { if (!this.saving()) this.closed.emit(); }

  async save(): Promise<void> {
    const { id, markup } = this.carrier();
    const { bands, error } = this.schedule();
    if (id == null || !markup || this.saving() || (this.enabled() && error)) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const updated = await this.sales.saveCarrierMarkup(id, markup, {
        enabled: this.enabled(), bands: this.enabled() ? bands : markup.bands,
      });
      this.ui.toast('ENROSED-marge voor ' + updated.name + ' opgeslagen');
      this.saved.emit(updated);
    } catch (failure: unknown) {
      this.error.set(messageOf(failure, 'Marge opslaan mislukt'));
    } finally {
      this.saving.set(false);
    }
  }
}
