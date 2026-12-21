import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CompanyReport, CompanyResearchApi, CustomerSource, SourceFields } from '../../core/api/company-research-api';
import { messageOf } from '../../core/api/errors';
import { DateNlPipe } from '../../shared/pipes';
import { Icon } from '../../shared/icon';
import { Ui, escapeHtml } from '../../shared/ui';

const blank = (): SourceFields => ({
  scope: 'COMPANY', url: '', activity: '', classification: '', registered: null, legalForm: '', office: '', note: '',
});

@Component({
  selector: 'app-customer-sources',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DateNlPipe, FormsModule, Icon],
  template: `
    @if (items().length || manage()) {
      <section>
        <header><app-icon name="book" [size]="17"/><h4>{{ manage() ? 'Aangevulde bronnen' : 'Activiteiten en bedrijfsgegevens' }}</h4>
          @if (manage() && !open()) {
            <button type="button" class="btn btn--sm" (click)="add()">Bron toevoegen</button>
          }
        </header>
        @if (manage() && open()) {
          <div class="editor">
            <label>Waarover gaat deze bron?
              <select class="select" [(ngModel)]="draft.scope" (ngModelChange)="checked = false">
                @if (report().vat.number && !report().vat.countryMismatch) {
                  <option value="NUMBER">Houder van {{ report().vat.number }}</option>
                }
                <option value="COMPANY">Bedrijf · {{ report().company }}</option>
                <option value="WEBSITE">Eigen website</option>
                <option value="SHOP">Webshop</option>
                <option value="SOCIAL">Zakelijk sociaal profiel</option>
              </select>
            </label>
            <label>Openbare bron
              <input class="input" type="url" autocomplete="off" placeholder="https://" [(ngModel)]="draft.url" (ngModelChange)="checked = false" maxlength="600"/>
            </label>
            @if (draft.scope === 'NUMBER' || draft.scope === 'COMPANY') {
              <label>Activiteit volgens de bron<input class="input" [(ngModel)]="draft.activity" maxlength="300"/></label>
              <label>Activiteitscode<input class="input" [(ngModel)]="draft.classification" maxlength="64" placeholder="Bijv. NACE of ATECO"/></label>
              <label>Rechtsvorm<input class="input" [(ngModel)]="draft.legalForm" maxlength="80"/></label>
              <label>Inschrijvingsdatum<input class="input" type="date" [(ngModel)]="draft.registered"/></label>
              <label>Vestiging volgens de bron<input class="input" [(ngModel)]="draft.office" maxlength="200"/></label>
            }
            <label>Toelichting<textarea class="textarea" [(ngModel)]="draft.note" maxlength="500" rows="3"></textarea></label>
            <small>Alleen openbare bedrijfsgegevens. Geen privégegevens of inloglinks. De klantfiche verandert niet.</small>
            <label class="confirm"><input type="checkbox" [(ngModel)]="checked"/>Ik heb de bron en de koppeling met {{ draft.scope === 'NUMBER' ? report().vat.number : report().company }} nagekeken.</label>
            <div class="buttons">
              <button type="button" class="btn btn--sm" [disabled]="saving()" (click)="open.set(false)">Annuleren</button>
              <button type="button" class="btn btn--sm btn--primary" [disabled]="saving() || !checked || !draft.url.trim()" (click)="save()">Bron bewaren</button>
            </div>
          </div>
        }
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        @for (item of items(); track item.id) {
          <article>
            <div class="origin">
              <b>{{ labels[item.scope] }}{{ item.scope === 'NUMBER' ? ' · ' + report().vat.number : '' }}</b>
              <a [href]="item.url" target="_blank" rel="noopener noreferrer">{{ item.source }} ↗</a>
            </div>
            @if (item.activity) { <p class="activity">{{ item.activity }}</p> }
            <div class="tags">
              @if (item.classification) { <span>{{ item.classification }}</span> }
              @if (item.legalForm) { <span>{{ item.legalForm }}</span> }
              @if (item.registered) { <span>Ingeschreven {{ item.registered | dateNl }}</span> }
            </div>
            @if (item.office) { <p><b>Vermeld adres</b> · {{ item.office }}</p> }
            @if (item.note) { <p>{{ item.note }}</p> }
            <footer>
              <small>Handmatig aangevuld · {{ item.checkedAt | dateNl }}</small>
              @if (manage()) { <button type="button" class="remove" [disabled]="saving()" (click)="remove(item)">Verwijderen</button> }
            </footer>
          </article>
        } @empty {
          @if (!open()) { <p>Voeg een bedrijfsregister of een eigen online kanaal toe. Deze bronnen blijven staan bij een nieuwe controle.</p> }
        }
      </section>
    }
  `,
  styles: `
    :host { min-width: 0; }
    section { padding: 16px; border: 1px solid var(--line); background: var(--surface); border-radius: 17px; line-height: 1.48; overflow-wrap: anywhere; }
    header, .origin, .buttons, .confirm, footer, .tags { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    header app-icon, a { color: var(--rose-dark); }
    h4 { flex: 1; margin: 0; font-size: 15px; font-weight: 720; }
    article { padding-top: 12px; margin-top: 12px; border-top: 1px solid var(--line); }
    a, .origin, small, .remove { font-size: 12px; }
    .origin, footer { justify-content: space-between; }
    .origin b { color: var(--ink-2); }
    p { margin: 7px 0 0; font-size: 13px; color: var(--ink-2); }
    .activity { color: var(--ink); font-size: 15px; font-weight: 635; }
    .tags { gap: 5px; }
    .tags:not(:empty), footer { margin-top: 9px; }
    .tags span { font-size: 12px; padding: 4px 8px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 9px; }
    small { color: var(--muted); }
    .remove, .error { color: var(--danger); }
    .remove { border: 0; padding: 5px 0; background: none; cursor: pointer; }
    .editor, label:not(.confirm) { display: grid; min-width: 0; grid-template-columns: minmax(0,1fr); gap: 5px; }
    .editor { margin-top: 12px; gap: 10px; }
    label { font-size: 13px; font-weight: 600; }
    .editor :is(input,textarea,select) { max-width: 100%; min-width: 0; }
    .confirm { flex-wrap: nowrap; align-items: flex-start; line-height: 1.4; }
    .confirm input { flex: none; accent-color: var(--rose-dark); width: 18px; height: 18px; }
    .buttons { justify-content: flex-end; }
  `,
})
export class CustomerSources {
  readonly customerId = input.required<number>();
  readonly report = input.required<CompanyReport>();
  readonly items = input.required<CustomerSource[]>();
  readonly manage = input(false);
  readonly updated = output<CustomerSource[]>();
  readonly open = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly labels = { NUMBER: 'Btw-houder', COMPANY: 'Bedrijf', WEBSITE: 'Website', SHOP: 'Webshop', SOCIAL: 'Sociaal profiel' };
  private readonly api = inject(CompanyResearchApi);
  private readonly ui = inject(Ui);
  private readonly destroy = inject(DestroyRef);
  draft = blank();
  checked = false;

  add() {
    this.draft = blank();
    if (this.report().identityConflict && this.report().vat.number && !this.report().vat.countryMismatch) this.draft.scope = 'NUMBER';
    this.checked = false;
    this.error.set('');
    this.open.set(true);
  }

  save() {
    if (!this.checked || this.saving() || !this.manage()) return;
    const value = this.draft;
    const detail = value.scope === 'NUMBER' || value.scope === 'COMPANY';
    const fields = detail ? {...value, registered: value.registered || null}
      : {...blank(), url: value.url, note: value.note, scope: value.scope};
    this.change(this.api.addSource(this.customerId(), this.report().company, this.report().vat.number, fields), 'Bron bewaard');
  }

  remove(item: CustomerSource) {
    const id = this.customerId();
    this.ui.confirm({title: 'Bron verwijderen', message: 'Verwijder de aanvulling van <b>' + escapeHtml(item.source)
      + '</b> bij deze klant?', confirmLabel: 'Verwijderen', danger: true}, () => {
      if (!this.destroy.destroyed && id === this.customerId() && this.manage() && !this.saving())
        this.change(this.api.removeSource(id, item.id), 'Bron verwijderd');
    });
  }

  private change(request: Observable<CustomerSource[]>, message: string) {
    this.saving.set(true);
    this.error.set('');
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: items => {
        this.updated.emit(items);
        this.open.set(false);
        this.saving.set(false);
        this.ui.toast(message);
      },
      error: error => {
        this.error.set(messageOf(error, 'Bron kon niet worden bijgewerkt.'));
        this.saving.set(false);
      },
    });
  }
}
