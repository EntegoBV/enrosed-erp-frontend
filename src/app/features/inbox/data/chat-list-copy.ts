import { Injectable, inject } from '@angular/core';
import { Auth } from '../../../core/api/auth';
import type { ChatRow } from '../../../core/api/chat-api';
import { MAIL_LISTS_DATABASE, mailPreviewRevision } from '../../../core/platform/mail-preview-storage';
import type { Bill } from './bills-api';

/** What a place's first page looked like, as the server sent it (web-cache 2.1). */
export interface ListCopy {
  at: number;
  stamp: string | null;
  nextCursor: string | null;
  rows?: ChatRow[];
  pinned?: ChatRow[];
  bills?: Bill[];
  /** The bills' open figure. */
  open?: number;
}

const STORE = 'lists';
const MOST = 8;
const MAX_AGE = 3 * 86400_000;
const MAX_BYTES = 256_000;

/**
 * The encrypted copy of each mail place's first page (web-cache 2.2), so a second opening draws at once, without a
 * skeleton. Same gate and key as the excerpts (ChatPreview): a session credential, an admin, AES-GCM from HKDF over
 * the credential; the record id hides the place and changes with every login. Logout deletes the database
 * (forgetMailPreviews). Nothing in a copy can act: the rows only show until the server answers.
 */
@Injectable({ providedIn: 'root' })
export class ChatListCopy {
  private readonly auth = inject(Auth);
  private readonly text = new TextEncoder();

  private credential(): string | null {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !globalThis.indexedDB) return null;
    if (this.auth.credentialKind() !== 'session-v1' || !this.auth.user()?.roles.includes('admin')) return null;
    if (!(Date.parse(this.auth.sessionExpiresAt() ?? '') > Date.now())) return null;
    return this.auth.header();
  }

  private async storage(place: string) {
    const credential = this.credential();
    if (!credential) return null;
    const revision = mailPreviewRevision;
    const salt = this.text.encode(location.origin + '/mail-lists-v1/' + this.auth.user()?.username);
    const base = await crypto.subtle.importKey('raw', this.text.encode(credential), 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: this.text.encode(place) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', this.text.encode(place + '\x00' + credential)));
    const id = Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('');
    const current = (): boolean => revision === mailPreviewRevision && this.credential() === credential;
    return current() ? { key, id, current } : null;
  }

  async read(place: string): Promise<ListCopy | null> {
    try {
      const storage = await this.storage(place);
      if (!storage) return null;
      const data = await stored(storage.id);
      if (!data || data.byteLength < 28 || data.byteLength > MAX_BYTES) return null;
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, storage.key, data.slice(12));
      const copy = JSON.parse(new TextDecoder().decode(plain)) as ListCopy;
      return storage.current() && copy.at <= Date.now() && copy.at > Date.now() - MAX_AGE ? copy : null;
    } catch { return null; }
  }

  /** Fire and forget: a full disk or private browsing never stops the list. */
  async save(place: string, copy: Omit<ListCopy, 'at'>): Promise<void> {
    try {
      const storage = await this.storage(place);
      if (!storage) return;
      const slim: ListCopy = {
        ...copy, at: Date.now(),
        rows: copy.rows?.slice(0, 40).map(trimRow), pinned: copy.pinned?.map(trimRow),
        bills: copy.bills?.slice(0, 40).map((bill) => ({ ...bill, excerpt: bill.excerpt?.slice(0, 160) ?? '' })),
      };
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, storage.key, this.text.encode(JSON.stringify(slim)));
      if (sealed.byteLength + 12 > MAX_BYTES || !storage.current()) return;
      const bytes = new Uint8Array(12 + sealed.byteLength);
      bytes.set(iv);
      bytes.set(new Uint8Array(sealed), 12);
      await stored(storage.id, bytes.buffer);
    } catch { /* nothing kept */ }
  }
}

function trimRow(row: ChatRow): ChatRow {
  return { ...row, summary: row.summary?.slice(0, 200) ?? null, snippet: row.snippet?.slice(0, 160) ?? '', preview: row.preview?.slice(0, 160) };
}

/** One short transaction per call, no handle kept; a forget meanwhile wins (the revision). */
function stored(id: string, write?: ArrayBuffer): Promise<ArrayBuffer | null> {
  const revision = mailPreviewRevision;
  return new Promise((resolve) => {
    const open = indexedDB.open(MAIL_LISTS_DATABASE, 1);
    open.onerror = open.onblocked = () => resolve(null);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('byDate', 'created');
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      if (revision !== mailPreviewRevision) { db.close(); resolve(null); return; }
      try {
        const tx = db.transaction(STORE, write ? 'readwrite' : 'readonly');
        const store = tx.objectStore(STORE);
        let result: ArrayBuffer | null = null;
        tx.oncomplete = () => { db.close(); resolve(revision === mailPreviewRevision ? result : null); };
        tx.onabort = tx.onerror = () => { db.close(); resolve(null); };
        if (!write) {
          const get = store.get(id);
          get.onsuccess = () => { result = (get.result as { payload?: ArrayBuffer } | undefined)?.payload ?? null; };
          return;
        }
        store.put({ id, created: Date.now(), payload: write });
        let count = 0;
        const scan = store.index('byDate').openKeyCursor(null, 'prev');
        scan.onsuccess = () => {
          const item = scan.result;
          if (!item) return;
          if (++count > MOST || Number(item.key) <= Date.now() - MAX_AGE) store.delete(item.primaryKey);
          item.continue();
        };
      } catch { db.close(); resolve(null); }
    };
  });
}
