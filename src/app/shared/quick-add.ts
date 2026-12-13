import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { HomeAdd } from '../features/dashboard/home-add-actions';
import { Icon } from './icon';

type Place = 'home' | 'sales' | 'invoices' | 'purchasing' | 'products' | 'customers' | 'suppliers';
interface Action { id: string; label: string; icon: string; }
const primary: Record<Place, Action> = {
  home: { id: 'order', label: 'Nieuwe offerte', icon: 'sales' },
  sales: { id: 'primary', label: 'Nieuwe offerte', icon: 'sales' },
  invoices: { id: 'primary', label: 'Nieuwe factuur', icon: 'document' },
  purchasing: { id: 'primary', label: 'Nieuwe calculatie', icon: 'purchase' },
  products: { id: 'product', label: 'Nieuw product', icon: 'products' },
  customers: { id: 'primary', label: 'Nieuwe klant', icon: 'customers' },
  suppliers: { id: 'primary', label: 'Nieuwe leverancier', icon: 'suppliers' },
};
const common: Action[] = [
  { id: 'photo', label: 'Document scannen', icon: 'camera' },
  { id: 'cost', label: 'Kost toevoegen', icon: 'receipt' },
  { id: 'task', label: 'Taak', icon: 'check' },
];

/** The native accessory keeps dispatching its existing host action. This layer belongs to the web only. */
@Component({
  selector: 'app-quick-add',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './quick-add.scss',
  host: { '(window:resize)': 'close(false)' },
  template: `
    <button #trigger type="button" class="fab dock-add" aria-label="Toevoegen" aria-haspopup="menu"
            [attr.aria-expanded]="!!anchor()" (click)="toggle()"></button>
    <input #photo type="file" accept="image/*" capture="environment" hidden (change)="add.photoPicked($event)" />
    @if (anchor(); as pos) {
      <div class="dock-dim" aria-hidden="true" (click)="close()" animate.leave="out"></div>
      <div class="dock-popup" role="menu" aria-label="Toevoegen" data-kit-overlay #menu
           [style.left.px]="pos.left" [style.bottom.px]="pos.bottom" [style.max-height.px]="pos.height"
           [style.transform-origin]="pos.origin" (keydown)="key($event)" animate.leave="out">
        @for (action of items(); track action.id) {
          <button type="button" role="menuitem" tabindex="-1" (click)="choose(action.id)">
            <span [class]="'tile tile-' + action.id"><app-icon [name]="action.icon" [size]="18"/></span>
            {{ action.label }}
          </button>
        }
      </div>
    }
  `,
})
export class QuickAdd {
  readonly place = input.required<Place>();
  readonly create = output<void>();
  readonly task = output<void>();
  readonly more = output<void>();
  readonly add = inject(HomeAdd);
  private readonly router = inject(Router);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly photo = viewChild.required<ElementRef<HTMLInputElement>>('photo');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');
  readonly anchor = signal<{left:number; bottom:number; height:number; origin:string} | null>(null);
  readonly items = computed(() => {
    const place = this.place();
    const rows = [primary[place], ...common];
    if (place === 'home') rows.push({ id: 'more', label: 'Meer acties', icon: 'more' });
    return rows;
  });
  toggle(): void {
    if (this.anchor()) { this.close(); return; }
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const side = document.documentElement.getAttribute('data-nav-rail')
      ?? document.documentElement.getAttribute('data-hybrid-strip');
    const leftRail = side === 'left';
    const left = Math.max(12, leftRail ? rect.right + 12 : (side ? rect.left - 12 : rect.right) - 248);
    const bottom = Math.max(12, innerHeight - (side ? rect.bottom : rect.top - 12));
    this.anchor.set({ left, bottom, height: innerHeight - bottom - 54, origin: leftRail ? 'left bottom' : 'right bottom' });
    requestAnimationFrame(() => this.menu()?.nativeElement.querySelector('button')?.focus({ preventScroll: true }));
  }
  close(focus = true): void {
    if (!this.anchor()) return;
    this.anchor.set(null);
    if (focus) this.trigger().nativeElement.focus({ preventScroll: true });
  }
  choose(id: string): void {
    this.close();
    if (id === 'primary') this.create.emit();
    else if (id === 'more') this.more.emit();
    else if (id === 'photo') this.photo().nativeElement.click();
    else if (id === 'task' && this.place() === 'home') this.task.emit();
    else if (id === 'task') void this.router.navigate(['/dashboard/agenda'], { queryParams: { nieuw: 'taak' } });
    else this.add.go(id);
  }
  key(e: KeyboardEvent): void {
    if (e.key === 'Tab') { this.close(); return; }
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const rows = Array.from(this.menu()!.nativeElement.querySelectorAll('button'));
    rows[(rows.indexOf(e.target as HTMLButtonElement) + step + rows.length) % rows.length].focus();
  }
}
