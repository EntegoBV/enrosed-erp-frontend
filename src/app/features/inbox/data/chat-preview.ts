import { inject, Injectable } from '@angular/core';
import { Auth } from '../../../core/api/auth';
import type { ChatDetail, ChatKey } from '../../../core/api/chat-api';
import { storedMailPreview, mailPreviewRevision } from '../../../core/platform/mail-preview-storage';

export interface StoredExcerpt {
  subject: string;
  body: string;
  when: string;
}

/** Never cache an HTTP response or HTML. Three short excerpts can be read
 * while the request for the current conversation is already in flight.
 * They cannot arm the composer, a read receipt or an ERP action. */
@Injectable({ providedIn: 'root' })
export class ChatPreview {
  private readonly auth = inject(Auth);
  private readonly encoder = new TextEncoder();
  private readonly age = 7 * 86400 * 1000;
  private readonly newest = new Map<ChatKey, symbol>();

  private active(): string | null {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !globalThis.indexedDB) return null;
    if (this.auth.credentialKind() !== 'session-v1' || !this.auth.user()?.roles.includes('admin')) return null;
    if (!(Date.parse(this.auth.sessionExpiresAt() ?? '') > Date.now())) return null;
    return this.auth.header();
  }

  private async storage(chat: ChatKey) {
    const credential = this.active();
    if (!credential) return null;
    const generation = mailPreviewRevision;
    const data = this.encoder;
    const namespace = data.encode(location.origin + '/mail-excerpts-v1/' + this.auth.user()?.username);
    const base = await crypto.subtle.importKey('raw', data.encode(credential), 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:namespace,info:data.encode(chat)},
      base, {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data.encode(chat + '\x00' + credential)));
    const id = Array.from(digest, n => n.toString(16).padStart(2,'0')).join('');
    const current = () => generation === mailPreviewRevision && this.active() === credential;
    if (!current()) return null;
    return { key, id, generation, current };
  }

  async read(chat: ChatKey): Promise<StoredExcerpt[]> {
    try {
      const storage = await this.storage(chat);
      if (!storage) return [];
      const data = await storedMailPreview(storage.id,storage.generation);
      if (!data) return [];
      if (data.byteLength < 28 || data.byteLength > 96000) return [];
      const content = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},storage.key,data.slice(12));
      const saved = JSON.parse(new TextDecoder().decode(content)) as {at:number; rows:StoredExcerpt[]};
      if (!storage.current()) return [];
      if (!(saved.at <= Date.now() && saved.at > Date.now() - this.age)) {
        await storedMailPreview(storage.id,storage.generation,null);
        return [];
      }
      return saved.rows;
    } catch { return []; }
  }

  async save(detail: ChatDetail): Promise<void> {
    const id = detail.chat.key;
    const ticket = Symbol();
    this.newest.set(id,ticket);
    try {
      const storage = await this.storage(id);
      if (!storage || !storage.current()) return;
      const rows = detail.messages.slice(-3).map(mail => ({
        subject:(mail.subject ?? '').slice(0,230),
        body:(mail.ownText ?? mail.bodyText ?? mail.snippet ?? '').slice(0,800),
        when:mail.sentAt,
      }));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const content = this.encoder.encode(JSON.stringify({at:Date.now(),rows}));
      const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv}, storage.key, content);
      if (!storage.current() || this.newest.get(id) !== ticket) return;
      const bytes = new Uint8Array(iv.length+encrypted.byteLength);
      bytes.set(iv); bytes.set(new Uint8Array(encrypted),iv.length);
      await storedMailPreview(storage.id,storage.generation,bytes.buffer);
    } catch {
      // Private browsing or a full disk must never block reading mail.
    } finally { if (this.newest.get(id) === ticket) this.newest.delete(id); }
  }

  async remove(chat: ChatKey): Promise<void> {
    this.newest.delete(chat);
    try {
      const storage = await this.storage(chat);
      if (storage?.current()) await storedMailPreview(storage.id,storage.generation,null);
    } catch { /* No persistent storage available. */ }
  }
}
