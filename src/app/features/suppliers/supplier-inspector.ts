import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Supplier } from '../../core/api/models';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-supplier-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  styleUrl: './supplier-inspector.scss',
  template: `
    @let account = supplier();
    <section class="inspector" aria-label="Leveranciersgegevens">
      <header class="identity">
        <span class="avatar" aria-hidden="true">{{ account.name.trim().slice(0, 1).toUpperCase() }}</span>
        <div>
          <h2>{{ account.name }}</h2>
          @if (location()) { <p>{{ location() }}</p> }
        </div>
      </header>

      <dl>
        @if (account.contact) { <div><dt>Contact</dt><dd>{{ account.contact }}</dd></div> }
        <div><dt>E-mail</dt><dd>
          @if (account.email) { <a routerLink="/mail" [queryParams]="{ nieuw: 1, aan: account.email }">{{ account.email }}</a> }
          @else { <span class="missing">Geen e-mailadres</span> }
        </dd></div>
        @if (account.phone) { <div><dt>Telefoon</dt><dd><a [href]="'tel:' + account.phone">{{ account.phone }}</a></dd></div> }
        <div><dt>Prijsbasis</dt><dd>{{ account.currency }}@if (account.incoterm) { · {{ account.incoterm }} }</dd></div>
        @if (account.portOfLoading) { <div><dt>Laadhaven</dt><dd>{{ account.portOfLoading }}</dd></div> }
        <div><dt>Levertijd</dt><dd>{{ account.leadTimeDays }} dagen</dd></div>
      </dl>

      <div class="actions">
        <button class="btn btn--primary" type="button" (click)="calculate.emit()">
          <app-icon name="plus" [size]="16" /> Nieuwe calculatie
        </button>
        @if (secondaryAction() === 'edit') {
          <button class="btn" type="button" (click)="edit.emit()">Bewerken</button>
        } @else if (secondaryAction() === 'details') {
          <button class="btn" type="button" (click)="details.emit()">Containers en producten</button>
        }
      </div>
    </section>
  `,
})
export class SupplierInspector {
  readonly supplier = input.required<Supplier>();
  readonly location = input('');
  readonly secondaryAction = input<'edit' | 'details' | 'none'>('none');
  readonly calculate = output<void>();
  readonly edit = output<void>();
  readonly details = output<void>();
}
