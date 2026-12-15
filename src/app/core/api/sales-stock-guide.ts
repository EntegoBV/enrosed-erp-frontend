import { HttpClient } from '@angular/common/http';
import { DestroyRef, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';
import type { PricedLine } from './models';

export interface StockSnapshot {
  revision: number;
  enabled: boolean;
  quantities: Record<string, number>;
}

/** The list as it stands, once: for a screen that only names it (the settings overview). */
export function readStockGuide(http: HttpClient): Promise<StockSnapshot> {
  return firstValueFrom(http.get<StockSnapshot>(api('/api/sales-stock-guide')));
}

/** Screen-local, staff-only advisory data. Never patch a product, order or priced line. */
export function salesStockGuide() {
  const http = inject(HttpClient);
  const url = api('/api/sales-stock-guide');
  const snapshot = signal<StockSnapshot | null>(null);
  const failed = signal(false);
  const active = computed(() => snapshot()?.enabled ? snapshot()!.quantities : {});
  let serial = 0;
  async function refresh() {
    const request = ++serial;
    try {
      const result = await firstValueFrom(http.get<StockSnapshot>(url));
      if (request === serial) { snapshot.set(result); failed.set(false); }
    } catch {
      if (request === serial) { snapshot.set(null); failed.set(true); }
    }
  }
  async function save(next: StockSnapshot) {
    const result = await firstValueFrom(http.put<StockSnapshot>(url, next));
    ++serial;
    snapshot.set(result);
    failed.set(false);
  }
  function line(item: PricedLine) {
    const count = active()[item.productId];
    if (count == null || item.unavailable) return null;
    const short = Math.max(0, item.quantity - count);
    return { count, short, label: 'Tijdelijk ' + count.toLocaleString('nl-BE')
      + (short ? ' · ' + short.toLocaleString('nl-BE') + ' tekort' : ' · voldoende') };
  }
  const visible = () => { if (!document.hidden) void refresh(); };
  const timer = window.setInterval(visible, 30000);
  document.addEventListener('visibilitychange', visible);
  inject(DestroyRef).onDestroy(() => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visible);
  });
  void refresh();
  return { snapshot: snapshot.asReadonly(), active, failed: failed.asReadonly(), refresh, save, line };
}
