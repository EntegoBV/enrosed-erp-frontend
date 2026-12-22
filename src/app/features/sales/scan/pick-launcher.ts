import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import type { Customer, SalesOrderView } from '../../../core/api/models';
import { PickHistory } from './pick-history';

@Component({
  selector: 'app-pick-launcher',
  imports: [PickHistory],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="begin" type="button" title="Los scannen" aria-label="Los scannen" aria-haspopup="dialog" (click)="show.set('start')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M6 8v8m4-8v8m3-8v8m2-8v8m3-8v8"/></svg>
      <span class="word">Los scannen</span>
    </button>
    <button class="history" type="button" title="Scansessies" aria-label="Scansessies" aria-haspopup="dialog" (click)="show.set('history')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5v5h5M3 10a9 9 0 1 1 1.6 7.5M12 7v5l3 2"/></svg>
      <span class="word">Scansessies</span>
    </button>
    @defer (when show()) {
      @if (show(); as mode) {
        <app-pick-history [start]="mode === 'start'" [customers]="customers()" [orders]="orders()" (closed)="show.set(null)" (linked)="linked.emit()" />
      }
    } @loading { <span role="status">Scanner openen…</span> }
    @error { <span role="alert">Vernieuw de pagina om de scanner te laden.</span> }
  `,
  styles: `
    :host {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;min-width:0}
    button {display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:8px 18px;font:inherit;font-weight:650;font-size:14px;cursor:pointer;border:0;border-radius:15px;touch-action:manipulation}
    .begin {color:#fff;background:var(--brand)}
    .history {background:var(--surface);color:var(--accent);box-shadow:inset 0 0 0 1px var(--line)}
    svg {width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
    @media(max-width:679px),(hover:none){:host{margin:8px var(--ios-inset,12px) 10px}button{flex:1;padding-inline:5px}}
    @media(prefers-reduced-motion:no-preference){button:active{transform:scale(.97)}button{transition:transform .14s}}
    /* On the desk they stand on the list's bar (styles/order-register.scss, .rg-tool): two tools like the others there. */
    @media(min-width:1024px),(min-width:680px) and (hover:hover){
      :host{flex-wrap:nowrap;gap:2px;margin:0}
      :is(.begin,.history){gap:6px;min-height:32px;padding:0 9px;border-radius:8px;font-size:12.5px;font-weight:600;color:var(--ink-2);background:none;box-shadow:none;white-space:nowrap;transform:none;transition:background-color .12s linear,color .12s linear}
      :is(.begin,.history):hover{background:color-mix(in srgb,var(--ink) 6%,transparent);color:var(--ink)}
      button:focus-visible{outline:2px solid var(--rose);outline-offset:-1px}
      svg{width:16px;height:16px;color:var(--muted)}
      @container rg (max-width:719.98px){.word{display:none}}
    }
  `,
})
export class PickLauncher {
  readonly customers = input.required<readonly Customer[]>();
  readonly orders = input.required<readonly SalesOrderView[]>();
  readonly linked = output<void>();
  readonly show = signal<'start' | 'history' | null>(null);
}
