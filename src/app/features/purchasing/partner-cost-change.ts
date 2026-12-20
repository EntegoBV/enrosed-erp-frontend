import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { PartnerAdvanceSchedule, PartnerCostConfirmation, PartnerCostTarget } from '../../core/api/models';
import { formatEur } from '../../shared/money';
import { EurPipe } from '../../shared/pipes';
import { escapeHtml, Ui } from '../../shared/ui';
import { pctLabel } from './purchase-nacalc-metrics';

/** Explicitly adopt the saved purchase costs. Opening the panel or editing the split never does so. */
@Component({
  selector: 'app-partner-cost-change',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EurPipe],
  template: `
    @if (plan().costChange; as change) {
      <section aria-label="Gewijzigde inkoopkosten">
        <header><h5>Inkoopkosten gewijzigd</h5>
          <strong>{{ change.differenceEur > 0 ? '+' : '' }}{{ change.differenceEur | eur }}</strong>
        </header>
        <p>Partnerbijdrage bij {{ pctLabel(plan().financingPct) }} van het inkooptotaal incl. aparte kosten, excl. btw.</p>
        <div class="comparison">
          <div><small>Afgesproken</small><b>{{ plan().agreedAmountEur | eur }}</b></div>
          <span aria-hidden="true">→</span>
          <div><small>Nieuw voorstel</small><b>{{ change.agreedAmountEur | eur }}</b></div>
        </div>
        @if (change.blockedReason) {
          <p>{{ change.blockedReason }}</p>
        } @else {
          @if (change.targets.length > 1) {
            <label>Welke termijn krijgt het verschil?
              <select class="select" [disabled]="disabled()" (change)="selected.set(+$any($event.target).value)">
                <option [selected]="!target()" value="">Kies een termijn…</option>
                @for (option of change.targets; track option.rowId) {
                  <option [value]="option.rowId" [selected]="target()?.rowId === option.rowId">{{ nameOf(option) }} · {{ option.previousAmountEur | eur }}</option>
                }
              </select>
            </label>
          }
          @if (target(); as term) {
            <div class="term" aria-live="polite">
              <b>{{ nameOf(term) }} · {{ term.label }}</b>
              <span>{{ term.previousAmountEur | eur }} → <strong>{{ term.amountEur | eur }}</strong></span>
            </div>
            @if (dirty()) {
              <p>Bewaar of annuleer eerst je wijzigingen aan de termijnen.</p>
            } @else {
              <p>Alleen deze termijn verandert. {{ term.invoiceId ? 'De factuur blijft in concept.' : 'Er wordt geen factuur aangemaakt.' }}</p>
              <button type="button" class="btn btn--primary btn--sm" [disabled]="disabled()" (click)="confirm(term)">Nieuwe kosten overnemen</button>
            }
          }
        }
      </section>
    }
  `,
  styles: `
    :host { display:block; min-width:0 }
    section { margin:14px 0; padding:14px; border:1px solid var(--rose-line); border-radius:12px; background:var(--rose-soft); color:var(--ink); font-size:13px }
    header,.comparison,.term { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px 10px }
    h5 { margin:0; font-size:14px } strong { color:var(--rose-dark); font-size:16px }
    p { margin:7px 0 0; color:var(--ink-2); font-size:12px; line-height:1.55 }
    .comparison { padding:12px 0; border-bottom:1px solid var(--rose-line) }
    .comparison div { display:grid; gap:4px } .comparison div:last-child { text-align:right } .comparison b { font-size:15px }
    small { color:var(--ink-2); font-size:11px } .comparison span { color:var(--muted) }
    strong,.comparison b,.term span { font-variant-numeric:tabular-nums; white-space:nowrap }
    .term { margin-top:12px; overflow-wrap:anywhere } .term b { font-size:12px }
    label { display:grid; gap:7px; margin-top:12px; font-size:12px; font-weight:650 }
    .select,.btn { width:100%; min-width:0; min-height:44px } .select { font-size:16px } .btn { margin-top:12px; white-space:normal }
    @container advance-plan (max-width:320px) { section { padding:11px } .comparison { gap:4px } .comparison b { font-size:13px } }
    @container advance-plan (max-width:260px) { .comparison { display:grid; gap:8px } .comparison div:last-child { text-align:left } .comparison span { display:none } }
  `,
})
export class PartnerCostChangeCard {
  readonly plan = input.required<PartnerAdvanceSchedule>();
  readonly disabled = input(false);
  readonly dirty = input(false);
  readonly confirmed = output<PartnerCostConfirmation>();
  private readonly ui = inject(Ui);
  readonly pctLabel = pctLabel;
  readonly selected = signal(Number(inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('costTerm')));
  readonly target = computed(() => {
    const targets = this.plan().costChange?.targets ?? [];
    return targets.length === 1 ? targets[0] : targets.find(row => row.rowId === this.selected());
  });

  nameOf(term: PartnerCostTarget): string {
    const index = this.plan().rows.findIndex(row => row.id === term.rowId) + 1;
    return term.invoiceId == null ? `Termijn ${index}` : term.invoiceNumber || `Conceptfactuur termijn ${index}`;
  }

  confirm(term: PartnerCostTarget): void {
    const plan = this.plan(), change = plan.costChange;
    if (this.disabled() || this.dirty() || !change || !plan.partnerCustomerId || plan.financingBasisEur == null) return;
    const body: PartnerCostConfirmation = {
      partnerCustomerId: plan.partnerCustomerId, previousBasisEur: plan.financingBasisEur, basisEur: change.basisEur,
      previousAgreedAmountEur: plan.agreedAmountEur, agreedAmountEur: change.agreedAmountEur, target: term,
    };
    this.ui.confirm({
      title: 'Nieuwe kosten overnemen?',
      message: `De partnerbijdrage gaat van ${formatEur(plan.agreedAmountEur)} naar <b>${formatEur(change.agreedAmountEur)}</b>.`
        + `<br><br>${escapeHtml(this.nameOf(term))} gaat van ${formatEur(term.previousAmountEur)} naar <b>${formatEur(term.amountEur)}</b> excl. btw.`
        + (term.invoiceId ? ' De factuur blijft in concept en wordt niet verstuurd.' : ' Er wordt geen factuur aangemaakt.')
        + ' Andere termijnen en betalingen blijven ongewijzigd.',
      confirmLabel: term.invoiceId ? 'Concept bijwerken' : 'Termijn bijwerken',
    }, () => {
      if (!this.disabled() && !this.dirty() && this.plan() === plan) this.confirmed.emit(body);
      else this.ui.toast('Controleer de actuele bedragen opnieuw.', 'err');
    });
  }
}
