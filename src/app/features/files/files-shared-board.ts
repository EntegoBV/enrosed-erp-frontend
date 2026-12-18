import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { messageOf } from '../../core/api/errors';
import type { DocumentKind } from '../../core/api/models';
import { SharedFilesApi } from '../../core/api/shared-files-api';
import type { SharedChoice, SharedDrop, SharedFileRequest, SharedItem, SharedTargetType } from '../../core/api/shared-files-api';
import { WorkQueue } from '../../core/api/work-queue';
import type { MediaTargetType } from '../../core/api/media-models';
import type { MenuPoint } from '../../shared/context-menu-position';
import type { ContextMenuItem } from '../../shared/context-menu';
import { Ui } from '../../shared/ui';
import { FilesController } from './files-controller';
import {
  SHARED_DOCUMENT_KINDS, SHARE_FILE_MAX_BYTES, SHARE_FILE_TOO_BIG, bulkReady, canUndo, fileCount, isHeic, rowTap, rowTitle, shareBatches,
} from './files-shared-model';

/**
 * A share from this browser on its way to the server; a failed one keeps its requestId for "Opnieuw". `final`: refused
 * before it was sent (a file over 25 MB), so "Opnieuw" can never help and is not offered.
 */
export interface SharedSend { requestId: string; files: File[]; state: 'sending' | 'failed'; message: string | null; final?: boolean }

const POLL_MS = 3_000;
const FLASH_MS = 4_000;
/** The link picker's own dossier kinds; another kind starts it on Andere. */
const PICKER_KINDS: ReadonlySet<string> = new Set(['COMMERCIAL_INVOICE', 'PROFORMA_INVOICE', 'PACKING_LIST', 'BILL_OF_LADING', 'CUSTOMS', 'OTHER']);

function newRequestId(): string {
  const random = globalThis.crypto;
  if (typeof random?.randomUUID === 'function') return random.randomUUID();
  const bytes = random.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Gedeeld's state on the web (2026-12-18), one per visit of Gedeeld: the open items and the shares being read, Eerder
 * (14 days), the item on show, and every tap. A tap calls the server and the lists are read again; nothing is filed,
 * booked or linked before his own tap. While something is being read (or sent) the list is asked again every 3 s.
 */
@Injectable()
export class SharedBoard {
  private readonly api = inject(SharedFilesApi);
  private readonly work = inject(WorkQueue);
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  readonly c = inject(FilesController);

  readonly open = signal<SharedItem[]>([]);
  readonly reading = signal<SharedDrop[]>([]);
  readonly recent = signal<SharedItem[]>([]);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  /** An item asked by its id that is in neither list (an old one, or one opened from Vandaag before the lists came). */
  readonly fetched = signal<SharedItem | null>(null);
  readonly busy = signal<ReadonlySet<number>>(new Set());
  /** A row just filed: "Bij … gezet · Terugzetten" for 4 s. */
  readonly flash = signal<SharedItem | null>(null);
  /** Where the filed row stood, so its "gezet" line stays in its place for those 4 s. */
  private flashAt = 0;
  /** The open rows, with the row just filed in its old place. */
  readonly rows = computed<{ item: SharedItem; flash: boolean }[]>(() => {
    const rows = this.open().map((item) => ({ item, flash: false }));
    const flash = this.flash();
    if (flash && !rows.some((row) => row.item.id === flash.id)) rows.splice(Math.min(this.flashAt, rows.length), 0, { item: flash, flash: true });
    return rows;
  });
  readonly sends = signal<SharedSend[]>([]);
  readonly bulkRun = signal<{ done: number; total: number } | null>(null);
  readonly showRecent = signal(false);
  /** "als Packing list": the dossier kind he picked per item, used by the next accept. */
  readonly kinds = signal<ReadonlyMap<number, DocumentKind>>(new Map());

  readonly bulk = computed(() => bulkReady(this.open()));
  readonly openCount = computed(() => this.open().length);
  /** The item in the address (item=), from the lists or asked by itself. */
  readonly selectedId = computed(() => this.c.loc().itemId ?? null);
  readonly selected = computed<SharedItem | null>(() => {
    const id = this.selectedId();
    if (id === null) return null;
    return this.find(id) ?? (this.fetched()?.id === id ? this.fetched() : null);
  });
  readonly busyNow = computed(() => this.busy().size > 0 || !!this.bulkRun());

  private loadTicket = 0;
  /** Gedeeld was left: an upload that still runs says a failure in a toast, there is no row left to say it. */
  private destroyed = false;
  private timer: ReturnType<typeof setInterval>;
  private flashTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.load();
    this.timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (this.reading().length || this.open().some((item) => item.state === 'READING') || this.sends().some((send) => send.state === 'sending')) void this.load();
    }, POLL_MS);
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearInterval(this.timer);
      if (this.flashTimer) clearTimeout(this.flashTimer);
    });
  }

  find(id: number): SharedItem | null {
    return this.open().find((item) => item.id === id) ?? this.recent().find((item) => item.id === id)
      ?? this.reading().flatMap((drop) => drop.items).find((item) => item.id === id) ?? null;
  }

  async load(): Promise<void> {
    const ticket = ++this.loadTicket;
    try {
      const [open, recent] = await Promise.all([this.api.list('open'), this.api.list('recent')]);
      if (ticket !== this.loadTicket) return;
      this.open.set(open.items);
      this.reading.set(open.reading);
      this.recent.set(recent.items.filter((item) => item.state === 'DONE' || item.state === 'SET_ASIDE'));
      this.error.set(null);
      const summary = this.work.shared();
      if (summary && summary.open !== open.openCount) void this.work.refreshShared();
      else if (!summary) void this.work.refreshShared();
      const id = this.selectedId();
      if (id !== null && !this.find(id)) void this.fetch(id);
    } catch (failure) {
      if (ticket !== this.loadTicket) return;
      this.error.set(messageOf(failure, 'Gedeeld kon niet worden geladen.'));
    } finally {
      if (ticket === this.loadTicket) this.loaded.set(true);
    }
  }

  private async fetch(id: number): Promise<void> {
    try {
      const item = await this.api.item(id);
      if (this.selectedId() === id) this.fetched.set(item);
    } catch { /* gone: the page shows the list */ }
  }

  /* ---------------------------------------------------------------- selecting */

  select(item: SharedItem | null, push = false): void {
    this.c.openShared(item?.id ?? null, { replace: !push });
  }

  /* ---------------------------------------------------------------- the taps */

  /** A tap on the row's proposal (and on a phone on the row): what rowTap says. */
  tap(item: SharedItem): void {
    switch (rowTap(item)) {
      case 'accept': void this.accept(item, 0); break;
      case 'book': this.book(item); break;
      case 'quote': this.quote(item); break;
      case 'aside': void this.setAside(item); break;
      default: this.select(item, !this.c.desktop.active());
    }
  }

  /** A tap on one of the item's choices. */
  choose(item: SharedItem, choice: SharedChoice, anchor: MenuPoint | null): void {
    switch (choice.action) {
      case 'FILE': void this.accept(item, choice.choice); break;
      case 'BOOK': this.book(item); break;
      case 'QUOTE': this.quote(item); break;
      case 'ASIDE': void this.setAside(item); break;
      default: this.elsewhere(item, anchor);
    }
  }

  /** The dossier kind the next accept of this choice uses, when he picked another one. */
  kindOf(item: SharedItem, choice: SharedChoice | null = item.proposal): DocumentKind | null {
    return this.kinds().get(item.id) ?? choice?.documentKind ?? null;
  }

  /** The dossier kind he picked under "als …" for this choice, when it differs from the server's; else null. */
  private kindOverride(item: SharedItem, choiceNo: number): DocumentKind | null {
    const choice = [item.proposal, ...(item.alternatives ?? [])].find((row) => row?.choice === choiceNo) ?? null;
    const picked = this.kinds().get(item.id);
    return choice?.target?.type === 'PURCHASE_ORDER' && picked && picked !== choice.documentKind ? picked : null;
  }

  async accept(item: SharedItem, choiceNo: number): Promise<SharedItem | null> {
    const kind = this.kindOverride(item, choiceNo);
    const at = this.indexOf(item);
    const done = await this.run(item, () => this.api.accept(item.id, choiceNo, kind));
    if (done) this.filed(done, at);
    return done;
  }

  async file(item: SharedItem, body: SharedFileRequest): Promise<void> {
    const at = this.indexOf(item);
    const done = await this.run(item, () => this.api.file(item.id, body));
    if (done) this.filed(done, at);
  }

  async setAside(item: SharedItem): Promise<void> {
    const done = await this.run(item, () => this.api.setAside(item.id));
    if (done) this.ui.toast('Niet nodig · staat in Eerder', 'ok', { label: 'Opnieuw bekijken', run: () => void this.reopen(done) });
  }

  async reopen(item: SharedItem): Promise<void> {
    if (await this.run(item, () => this.api.reopen(item.id))) this.ui.toast('Staat weer bij Gedeeld', 'ok');
  }

  async undo(item: SharedItem): Promise<void> {
    if (this.flash()?.id === item.id) this.flash.set(null);
    if (await this.run(item, () => this.api.undo(item.id))) this.ui.toast('Teruggezet', 'ok');
  }

  async split(item: SharedItem): Promise<void> {
    try {
      this.mark(item.id, true);
      await this.api.split(item.id);
      this.ui.toast('Apart gesorteerd · elk bestand wordt gelezen', 'ok');
      if (this.selectedId() === item.id) this.select(null);
    } catch (failure) {
      this.ui.toast(messageOf(failure, 'Apart sorteren lukte niet.'), 'err');
    } finally {
      this.mark(item.id, false);
      await this.load();
    }
  }

  async readAgain(item: SharedItem): Promise<void> {
    if (await this.run(item, () => this.api.readAgain(item.id))) this.ui.toast('Wordt opnieuw gelezen', 'ok');
  }

  /** "Bewaar alle N": one accept per item the server is sure of, one after the other. */
  async saveAll(): Promise<void> {
    const items = this.bulk();
    if (items.length < 2 || this.bulkRun()) return;
    this.bulkRun.set({ done: 0, total: items.length });
    let saved = 0;
    const refused: string[] = [];
    try {
      for (const item of items) {
        try {
          await this.api.accept(item.id, 0, this.kindOverride(item, 0));
          saved++;
        } catch (failure) {
          refused.push(messageOf(failure, 'Bewaren lukte niet.'));
        }
        this.bulkRun.set({ done: saved + refused.length, total: items.length });
      }
    } finally {
      this.bulkRun.set(null);
      await this.load();
      void this.work.refreshShared();
    }
    /* One toast for the whole run: what was kept, and the server's own sentence for what was not. */
    const kept = saved === 1 ? '1 bewaard' : `${saved} bewaard`;
    if (!refused.length) this.ui.toast(kept, 'ok');
    else this.ui.toast(`${saved ? `${kept} · ` : ''}${refused.length} niet: ${refused[0]}`, 'err');
  }

  book(item: SharedItem): void {
    void this.router.navigate(['/costs'], { queryParams: { gedeeld: item.id } });
  }

  quote(item: SharedItem): void {
    void this.router.navigate(['/sales'], { queryParams: { nieuw: 'tekst', gedeeld: item.id } });
  }

  /** "Bekijk in Bestanden": the first file in the library. */
  inLibrary(item: SharedItem): void {
    const asset = item.pdfAssetId ?? item.files[0]?.assetId;
    if (asset) void this.router.navigate(['/files'], { queryParams: { view: 'all', bestand: asset } });
  }

  /* ---------------------------------------------------------------- menus */

  /** "Ergens anders": the places he can pick himself. */
  elsewhere(item: SharedItem, anchor: MenuPoint | null): void {
    const items: ContextMenuItem[] = [
      { id: 'po', label: 'Bij een container…', iconName: 'purchase' },
      { id: 'cost', label: 'Bij een kost…', iconName: 'receipt' },
      { id: 'product', label: 'Bij een product…', iconName: 'products' },
      { id: 'folder', label: 'In een map…', iconName: 'folder' },
      { id: 'book', label: 'Factuur boeken', iconName: 'receipt', divider: true },
      { id: 'quote', label: 'Offerte maken', iconName: 'order' },
      ...(item.files.length > 1 ? [{ id: 'split', label: 'Apart sorteren', iconName: 'layers', divider: true }] : []),
      ...(item.state === 'UNREAD' || item.state === 'READY' ? [{ id: 'again', label: 'Opnieuw lezen', iconName: 'restore', divider: item.files.length < 2 }] : []),
      { id: 'aside', label: 'Niet nodig', iconName: 'archive', divider: true },
    ];
    this.c.menu.set({ title: 'Ergens anders', items, anchor, run: (id) => this.runMenu(item, id, anchor) });
  }

  /** The hold menu (a long press, a right click) of a row. */
  rowMenu(item: SharedItem, anchor: MenuPoint | null): void {
    const done = item.state === 'DONE' || item.state === 'SET_ASIDE';
    const items: ContextMenuItem[] = done ? [
      { id: 'view', label: 'Bekijken', iconName: 'eye' },
      ...(canUndo(item, new Date()) ? [{ id: 'undo', label: 'Terugzetten', iconName: 'restore' }] : []),
      ...(item.state === 'SET_ASIDE' ? [{ id: 'reopen', label: 'Opnieuw bekijken', iconName: 'restore' }] : []),
      { id: 'library', label: 'Bekijk in Bestanden', iconName: 'folder' },
    ] : [
      { id: 'view', label: 'Bekijken', iconName: 'eye' },
      { id: 'elsewhere', label: 'Ergens anders…', iconName: 'move' },
      ...(item.files.length > 1 ? [{ id: 'split', label: 'Apart sorteren', iconName: 'layers' }] : []),
      { id: 'aside', label: 'Niet nodig', iconName: 'archive', divider: true },
    ];
    this.c.menu.set({ title: rowTitle(item), items, anchor, run: (id) => this.runMenu(item, id, anchor) });
  }

  /** "als Packing list": the PO dossier kinds. */
  kindMenu(item: SharedItem, anchor: MenuPoint | null): void {
    const current = this.kindOf(item);
    this.c.menu.set({
      title: 'Soort document', anchor,
      items: SHARED_DOCUMENT_KINDS.map((option) => ({ id: option.value, label: option.label, checked: option.value === current })),
      run: (id) => this.kinds.update((map) => new Map(map).set(item.id, id as DocumentKind)),
    });
  }

  private runMenu(item: SharedItem, id: string, anchor: MenuPoint | null): void {
    switch (id) {
      case 'view': this.select(item, !this.c.desktop.active()); break;
      case 'elsewhere': queueMicrotask(() => this.elsewhere(item, anchor)); break;
      case 'po': this.pickRecord(item, 'PURCHASE_ORDER'); break;
      case 'cost': this.pickRecord(item, 'COMPANY_COST'); break;
      case 'product': this.pickRecord(item, 'PRODUCT'); break;
      case 'folder': this.pickFolder(item); break;
      case 'book': this.book(item); break;
      case 'quote': this.quote(item); break;
      case 'split': void this.split(item); break;
      case 'again': void this.readAgain(item); break;
      case 'aside': void this.setAside(item); break;
      case 'undo': void this.undo(item); break;
      case 'reopen': void this.reopen(item); break;
      case 'library': this.inLibrary(item); break;
    }
  }

  private pickRecord(item: SharedItem, type: MediaTargetType): void {
    const kind = this.kindOf(item);
    this.c.linkPicker.set({
      count: 1, type, types: ['PURCHASE_ORDER', 'COMPANY_COST', 'PRODUCT'], confirmLabel: 'Bewaren',
      documentKind: kind && PICKER_KINDS.has(kind) ? kind : 'OTHER',
      onPick: (pick) => {
        const target = pick.targetType as SharedTargetType;
        void this.file(item, target === 'PRODUCT' ? { targetType: 'PRODUCT', productIds: [pick.targetId] }
          : { targetType: target, targetId: pick.targetId, documentKind: target === 'PURCHASE_ORDER' ? pick.documentKind ?? 'OTHER' : null });
      },
    });
  }

  private pickFolder(item: SharedItem): void {
    this.c.folderPicker.set({
      mode: 'move', title: 'In een map…', confirmLabel: 'Hier bewaren', current: undefined, movingFolderId: null,
      onPick: (target) => {
        if (typeof target !== 'number') { this.ui.toast('Kies een map.', 'err'); return; }
        void this.file(item, { targetType: 'FOLDER', folderId: target });
      },
    });
  }

  /* ---------------------------------------------------------------- sharing from the web */

  /**
   * A drop or "Bestanden kiezen": one share per document, the pictures by ten and under 48 MB. A HEIC photo goes as a
   * JPEG where this browser can draw it (the server takes no HEIC); a file over 25 MB stands alone as refused, so it
   * never holds back the others.
   */
  async share(files: readonly File[]): Promise<void> {
    const usable = await this.withoutHeic(files.filter((file) => file.size > 0));
    const tooBig = usable.filter((file) => file.size > SHARE_FILE_MAX_BYTES);
    const batches = shareBatches(usable.filter((file) => file.size <= SHARE_FILE_MAX_BYTES));
    if (!batches.length && !tooBig.length) return;
    const refused = tooBig.map((file): SharedSend => ({ requestId: newRequestId(), files: [file], state: 'failed', message: SHARE_FILE_TOO_BIG, final: true }));
    const sends = batches.map((batch): SharedSend => ({ requestId: newRequestId(), files: batch, state: 'sending', message: null }));
    this.sends.update((list) => [...list, ...refused, ...sends]);
    if (!sends.length) return;
    for (const send of sends) await this.send(send);
    await this.load();
    void this.work.refreshShared();
  }

  /** "Opnieuw": the same requestId, so a share that did arrive is never made twice. */
  async resend(send: SharedSend): Promise<void> {
    if (send.final) return;
    this.patchSend(send.requestId, { state: 'sending', message: null });
    await this.send(send);
    await this.load();
  }

  dismissSend(send: SharedSend): void {
    this.sends.update((list) => list.filter((row) => row.requestId !== send.requestId));
  }

  private async send(send: SharedSend): Promise<void> {
    try {
      const drop = await this.api.upload(send.files, send.requestId, 'WEB');
      this.dismissSend(send);
      for (const line of drop.already ?? []) this.ui.toast(line.line, 'ok');
    } catch (failure) {
      const message = messageOf(failure, 'Delen lukte niet.');
      this.patchSend(send.requestId, { state: 'failed', message });
      if (this.destroyed) this.failedAway(send, message);
    }
  }

  /** A share that failed after he left Gedeeld: one toast, its "Opnieuw" sends it again with the same requestId. */
  private failedAway(send: SharedSend, message: string): void {
    this.ui.toast(`Niet gedeeld: ${this.sendLabel(send)} · ${message}`, 'err', { label: 'Opnieuw', run: () => void this.sendAway(send) });
  }

  /** "Opnieuw" from that toast: only root services, the board itself is gone. */
  private async sendAway(send: SharedSend): Promise<void> {
    try {
      const drop = await this.api.upload(send.files, send.requestId, 'WEB');
      for (const line of drop.already ?? []) this.ui.toast(line.line, 'ok');
      void this.work.refreshShared();
    } catch (failure) {
      this.failedAway(send, messageOf(failure, 'Delen lukte niet.'));
    }
  }

  /** HEIC photos as JPEG where this browser draws them; where it cannot, one toast and they are left out. */
  private async withoutHeic(files: File[]): Promise<File[]> {
    if (!files.some((file) => isHeic(file))) return files;
    const out: File[] = [];
    let left = 0;
    for (const file of files) {
      if (!isHeic(file)) { out.push(file); continue; }
      const jpeg = await heicAsJpeg(file);
      if (jpeg) out.push(jpeg); else left++;
    }
    if (left) this.ui.toast('HEIC-foto: deel ze als JPEG of vanuit ERP · Live', 'err');
    return out;
  }

  private patchSend(requestId: string, patch: Partial<SharedSend>): void {
    this.sends.update((list) => list.map((row) => (row.requestId === requestId ? { ...row, ...patch } : row)));
  }

  sendLabel(send: SharedSend): string {
    return send.files.length === 1 ? send.files[0].name : fileCount(send.files);
  }

  /* ---------------------------------------------------------------- plumbing */

  private indexOf(item: SharedItem): number {
    return Math.max(0, this.open().findIndex((row) => row.id === item.id));
  }

  private filed(item: SharedItem, at: number): void {
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashAt = at;
    this.flash.set(item);
    this.flashTimer = setTimeout(() => { if (this.flash()?.id === item.id) this.flash.set(null); }, FLASH_MS);
  }

  isBusy(id: number): boolean { return this.busy().has(id); }

  private mark(id: number, on: boolean): void {
    this.busy.update((set) => {
      const next = new Set(set);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  /** One tap on one item: never twice at once; the server's own sentence on a refusal; the lists read again. */
  private async run(item: SharedItem, call: () => Promise<SharedItem>): Promise<SharedItem | null> {
    if (this.isBusy(item.id)) return null;
    this.mark(item.id, true);
    try {
      const answer = await call();
      if (this.fetched()?.id === answer.id) this.fetched.set(answer);
      return answer;
    } catch (failure) {
      this.ui.toast(messageOf(failure, 'Dat lukte niet.'), 'err');
      return null;
    } finally {
      this.mark(item.id, false);
      await this.load();
      void this.work.refreshShared();
    }
  }
}

/** A HEIC photo drawn into a JPEG (0.9) with its own orientation; null where this browser cannot decode HEIC. */
async function heicAsJpeg(file: File): Promise<File | null> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return null;
    return new File([blob], file.name.replace(/\.(heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}
