import { Injectable, effect, inject, untracked } from '@angular/core';
import type { Params } from '@angular/router';
import { Auth } from '../../../core/api/auth';
import type { ChatListQuery, ChatRow } from '../../../core/api/chat-api';
import type { Bill } from './bills-api';

/** One list as it was left: its rows (or bills), the pages loaded, where it was scrolled to. Memory only. */
export interface PlaceSnapshot {
  rows?: ChatRow[];
  notices?: ChatRow[];
  shown?: ChatListQuery | null;
  bills?: Bill[];
  open?: number;
  nextCursor: string | null;
  stamp: string | null;
  scrollTop: number;
  at: number;
}

/** A visit of Agenda, Relaties, Offertes or Meldingen this long or shorter finds the list as it was left. */
const KEEP_MS = 10 * 60_000;
const MOST = 8;

/**
 * The mail lists while another mail place is open (web-cache 2.4): provided by MailApp, so it lives as long as any
 * /mail route. Per place (Chats, Meldingen, Betalingen, a category): the rows, the pages loaded, the scroll; and the
 * list's address, so the Chats tab brings back the category it was left in. Another user empties it.
 */
@Injectable()
export class MailListMemory {
  private readonly places = new Map<string, PlaceSnapshot>();
  /** The list's own words of the address when it was left (cat, toon, soort, box). */
  private address: { params: Params; at: number } | null = null;

  constructor() {
    const auth = inject(Auth);
    effect(() => {
      auth.user();
      untracked(() => {
        this.places.clear();
        this.address = null;
      });
    });
  }

  keep(place: string, snapshot: Omit<PlaceSnapshot, 'at'>): void {
    this.places.delete(place);
    this.places.set(place, { ...snapshot, at: Date.now() });
    while (this.places.size > MOST) this.places.delete(this.places.keys().next().value!);
  }

  get(place: string): PlaceSnapshot | null {
    const kept = this.places.get(place);
    return kept && Date.now() - kept.at < KEEP_MS ? kept : null;
  }

  forget(place: string): void {
    this.places.delete(place);
  }

  keepAddress(params: Params): void {
    this.address = { params, at: Date.now() };
  }

  /** The address words once, when recent. */
  takeAddress(): Params | null {
    const kept = this.address;
    this.address = null;
    return kept && Date.now() - kept.at < KEEP_MS ? kept.params : null;
  }
}
