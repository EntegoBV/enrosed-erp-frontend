import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { api } from './api.config';

export type ProductChannelPriceUnit = 'PIECE' | 'DISPLAY' | 'TICA_ARTICLE';
export interface ProductChannelPrice {
  channel: 'TICA';
  location: string | null;
  stockLocationId: number | null;
  stockLocationCode: string | null;
  stockLocationActive: boolean | null;
  inherited: boolean;
  priceExclVat: number | null;
  source: 'MANUAL' | 'TICA' | null;
  unit: ProductChannelPriceUnit | null;
  observedPriceExclVat: number | null;
  observedUnit: ProductChannelPriceUnit | null;
  observedAt: string | null;
  updatedAt: string | null;
  manualPriceExclVat: number | null;
  manualUnit: ProductChannelPriceUnit | null;
}
export interface ProductChannelPriceHistory {
  id: number;
  priceExclVat: number | null;
  unit: ProductChannelPriceUnit | null;
  source: 'MANUAL' | 'TICA' | 'GENERAL' | null;
  changedAt: string;
  changedBy: string | null;
}

@Injectable({ providedIn: 'root' })
export class ProductChannelPriceApi {
  private readonly http = inject(HttpClient);
  prices(id: number): Promise<ProductChannelPrice[]> {
    return firstValueFrom(this.http.get<ProductChannelPrice[]>(api(`/api/products/${id}/channel-prices`)));
  }
  saveTica(id: number, priceExclVat: number | null, unit: ProductChannelPriceUnit, stockLocationId: number | null): Promise<ProductChannelPrice> {
    return firstValueFrom(this.http.put<ProductChannelPrice>(api(`/api/products/${id}/channel-prices/TICA`), { priceExclVat, unit },
      { params: stockLocationId != null ? { stockLocationId } : {} }));
  }
  history(id: number, price: ProductChannelPrice): Promise<ProductChannelPriceHistory[]> {
    const params: Record<string, string | number> = {};
    if (price.stockLocationId != null) params['stockLocationId'] = price.stockLocationId;
    else if (price.location != null) params['location'] = price.location;
    return firstValueFrom(this.http.get<ProductChannelPriceHistory[]>(api(`/api/products/${id}/channel-prices/TICA/history`),
      { params }));
  }
}
