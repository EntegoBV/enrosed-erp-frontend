import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, HostListener, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { SalesApi } from '../../../core/api/sales-api';
import { Auth } from '../../../core/api/auth';
import { AuthImage } from '../../../core/api/auth-image';
import { messageOf } from '../../../core/api/errors';
import { saveBlob } from '../../../core/api/download';
import { Sheet } from '../../../shared/ui';
import type { Customer, SalesOrderView } from '../../../core/api/models';
import { PickToolSheet } from './pick-tool-sheet';
import { CartonCamera } from './carton-camera';
import { activeUnit, canAddUnit, cartonSight, checklist, countedPieces, gtin, matchCarton, nextPieces, totals, undoPieces, type PickStart, type PickTool, type ScanInput, type ScanLine, type ScanState } from './pallet-scan-model';

type Note = { text: string; error: boolean; target?: number };

@Component({
  selector: 'app-pallet-scan-panel',
  imports: [Sheet, AuthImage, CartonCamera, PickToolSheet],
  templateUrl: './pallet-scan-panel.html',
  styleUrl: './pallet-scan-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PalletScanPanel implements OnInit {
  readonly orderId = input.required<number>();
  readonly customer = input<string | null>();
  readonly pick = input<PickStart | null>(null);
  readonly customers = input<readonly Customer[]>([]);
  readonly orders = input<readonly SalesOrderView[]>([]);
  readonly tool = signal<PickTool | null>(null);
  readonly countedPieces = countedPieces;
  readonly openOrder = output<number>();
  readonly linked = output<void>();
  readonly closed = output<string>();
  private readonly api = inject(SalesApi);
  private readonly auth = inject(Auth);
  private static recent: { owner: string; plan: string; round: number; position: number } | null = null;
  private readonly destroy = inject(DestroyRef);
  private readonly code = viewChild<ElementRef<HTMLInputElement>>('code');
  private readonly shelf = viewChild<ElementRef<HTMLElement>>('shelf');
  private readonly sight = cartonSight(code => {
    const state = this.state(), unit = this.current();
    return !!state && !!unit && (state.session ? !!gtin(code) : 'line' in matchCarton(state, unit, code));
  });
  readonly state = signal<ScanState | null>(null);
  readonly number = signal(1);
  readonly current = computed(() => {
    const state = this.state();
    return state ? activeUnit(state, this.number()) : undefined;
  });
  readonly canAdd = canAddUnit;
  readonly articles = computed(() => {
    const unit = this.current();
    return unit ? checklist(unit, !!this.state()?.free, this.openOnly()) : [];
  });
  readonly next = computed(() => {
    const others = this.state()?.units.filter(u => !totals(u).ready) ?? [];
    return others.find(u => u.position > this.number()) ?? others[0];
  });
  readonly last = computed(() => {
    const s = this.state();
    return s?.last?.position === this.number() ? s.last : null;
  });
  readonly lastLine = computed(() => this.current()?.lines.find(l => l.productId === this.last()?.productId));
  readonly clock = computed(() => {
    const time = this.last()?.at;
    return time ? new Date(time).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  });
  readonly camera = signal(true);
  readonly paused = signal(false);
  readonly background = signal(document.hidden);
  readonly cameraOn = computed(() => this.camera() && !this.paused() && !this.background() && !this.retry() && !this.tool());
  readonly openOnly = signal(false);
  readonly note = signal<Note | null>(null);
  readonly problem = signal('');
  readonly sending = signal(false);
  readonly changing = signal(false);
  readonly downloading = signal(false);
  readonly adjust = signal<ScanLine | null>(null);
  readonly prompt = signal<{ input: ScanInput; line?: ScanLine } | null>(null);
  readonly retry = signal<ScanInput | null>(null);
  readonly locked = computed(() => this.sending() || this.downloading() || !!this.retry() || !!this.prompt() || !!this.adjust() || !!this.tool());
  readonly totals = totals;
  readonly pieces = nextPieces;
  readonly queued = signal(0);
  private queue: string[] = [];
  private read = 0;
  private interval?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    void this.load();
    this.interval = setInterval(() => {
      if (!document.hidden && !this.locked() && this.state() && !this.problem()) void this.load(true);
    }, 15_000);
    this.destroy.onDestroy(() => clearInterval(this.interval));
  }

  @HostListener('document:visibilitychange')
  visibility(): void {
    this.background.set(document.hidden);
    if (!document.hidden && !this.locked()) void this.load(true);
  }

  close(): void {
    if (this.prompt()) { this.cancel(); return; }
    const state = this.state();
    if (!this.sending()) this.closed.emit(state && !state.changed && !this.problem() && !this.retry()
      ? state.scanned + '/' + state.total : '');
  }

  /** refused: the new count after a refusal. Sending stays on until it is in, so the next codes wait for it. */
  async load(quiet = false, refused = false): Promise<void> {
    if (!refused && (this.sending() || this.prompt())) return;
    const read = ++this.read, id = this.orderId();
    if (!quiet) this.problem.set('');
    try {
      const pick = this.pick();
      const current = pick ? await this.api.pickSession(pick.id, pick.create && !this.state()
        ? { action: 'START', requestId: pick.id, base: 0 } : undefined) : await this.api.palletScan(id);
      if (read !== this.read || this.destroy.destroyed || this.orderId() !== id || (!refused && this.locked())) return;
      if (!current?.units?.length || current.orderId !== id || current.session?.id !== pick?.id) throw new Error();
      const before = this.state();
      if (before?.planId !== current.planId || before.round !== current.round || before.free !== current.free ||
          !current.units.some(unit => unit.position === this.number())) {
        this.openOnly.set(false);
        const recent = PalletScanPanel.recent;
        const user = this.auth.user();
        const local = recent && recent.owner === user?.username && recent.plan === current.planId && recent.round === current.round
          ? recent.position : null;
        const target = local ?? (current.last?.by === user?.displayName ? current.last?.position : null);
        const unit = current.units.find(u => u.position === target);
        this.number.set(unit && (current.free || !totals(unit).ready || current.scanned === current.total)
          ? unit.position : current.free ? current.units.length : current.units.find(u => !totals(u).ready)?.position ?? 1);
      }
      /* An error says what was not counted: a colleague's next carton must not wipe it. */
      if (before?.planId !== current.planId || (before?.revision !== current.revision && !this.note()?.error)) this.note.set(null);
      this.state.set(current);
      this.remember();
      this.problem.set('');
      if (!before || before.free !== current.free || before.units.length !== current.units.length) this.reveal();
    } catch (error) {
      if (read === this.read && !this.destroy.destroyed && (!quiet || !this.state())) {
        this.problem.set(messageOf(error, 'De laadindeling kon niet worden opgehaald.'));
      }
    }
  }

  choose(position: number): void {
    if (this.locked() || !this.state()?.units.some(unit => unit.position === position)) return;
    this.number.set(position);
    this.remember();
    this.note.set(null);
    this.openOnly.set(false);
    const field = this.code()?.nativeElement;
    if (field) field.value = '';
    this.reveal();
    this.focus();
  }

  private reveal(): void {
    requestAnimationFrame(() => {
      if (this.destroy.destroyed) return;
      const strip = this.shelf()?.nativeElement;
      const body = strip?.closest('.sheet__body');
      if (body) body.scrollTop = 0;
      const list = strip?.closest('.scan-board')?.querySelector('.contents');
      if (list) list.scrollTop = 0;
      const active = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (strip && active) strip.scrollLeft += active.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - active.clientWidth) / 2;
    });
  }

  private remember(): void {
    const state = this.state(), owner = this.auth.user()?.username;
    if (owner && state && !state.changed) {
      PalletScanPanel.recent = { owner, plan: state.planId, round: state.round, position: this.number() };
    }
  }

  useCamera(on: boolean): void {
    this.paused.set(false);
    this.camera.set(on);
    if (!on) this.focus();
  }

  private focus(): void {
    if (this.camera()) return;
    requestAnimationFrame(() => { if (!this.destroy.destroyed) this.code()?.nativeElement.focus({ preventScroll: true }); });
  }

  enter(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    const value = field.value.trim();
    field.value = '';
    if (value) this.receive(value);
    field.focus({ preventScroll: true });
  }

  see(raw: string | null): void {
    if (!this.cameraOn() || this.changing() || this.prompt() || this.adjust()) return;
    const fresh = this.sight(raw, performance.now());
    if (fresh === '') this.warn('Houd één barcode in beeld.');
    else if (fresh) this.receive(fresh);
  }

  private receive(raw: string): void {
    const state = this.state(), unit = this.current();
    if (!unit || !state || state.blocked || state.changed || this.retry() || this.prompt()) return;
    if (this.sending()) {
      this.queue.push(raw);
      this.queued.set(this.queue.length);
      return;
    }
    if (state.session) {
      const valid = gtin(raw);
      if (valid) this.prepare('SCAN', undefined, valid);
      else this.warn('Ongeldige omdooscode. Scan opnieuw.');
      return;
    }
    const match = matchCarton(state, unit, raw);
    if ('issue' in match) { this.warn(match.issue, match.target); return; }
    this.prepare('SCAN', match.line, match.code);
  }

  private warn(text: string, target?: number): void {
    this.note.set({ text, error: true, target });
    navigator.vibrate?.([60, 55, 60]);
  }

  describe(line: ScanLine): string {
    if (this.pick()) return line.sku + ' · ' + line.scanned + ' hier';
    return line.sku + ' · ' + line.scanned + (this.state()?.free
      ? ' hier, nog ' + (line.expected - line.scanned) : ' van ' + line.expected);
  }

  async packingSlip(): Promise<void> {
    const state = this.state();
    if (!state || this.locked() || state.changed || state.total !== state.scanned) return;
    this.downloading.set(true);
    try {
      const file = await this.api.scannedPackingSlip(state.orderId, state.revision);
      if (await file.slice(0, 5).text() !== '%PDF-') throw new Error();
      if (!this.destroy.destroyed) saveBlob(file, state.number.replace(/[^\w.-]/g, '-') + '-pakbon-scan.pdf');
    } catch {
      if (!this.destroy.destroyed) {
        this.downloading.set(false);
        await this.load();
        this.warn('Geen pakbon gemaakt. Controleer de laatste telling en probeer opnieuw.');
      }
    } finally { this.downloading.set(false); }
  }

  prepare(action: ScanInput['action'], line?: ScanLine, code?: string): void {
    const state = this.state();
    if (this.locked() || !state || state.blocked || (state.changed && action !== 'RESTART')) return;
    if ((action === 'FREE' && state.free) || (action === 'PLAN' && !state.free) || (action === 'NEW' && !canAddUnit(state))) return;
    if (action === 'PLAN' && !state.fitsPlan) {
      this.warn('De getelde dozen wijken af van het plan. Corrigeer ze eerst of vul zelf verder.');
      return;
    }
    const pieces = line && (action === 'UNDO' ? undoPieces(state, this.number(), line.productId) : nextPieces(line));
    const input: ScanInput = {
      requestId: crypto.randomUUID(), action, planId: state.planId, round: state.round, free: state.free,
      position: line || action === 'SCAN' ? this.number() : 0, productId: line?.productId ?? 0,
      base: state.session ? state.revision : line?.lastId ?? state.revision, code,
      confirmedPieces: line && state.session && action === 'MANUAL' ? line.perCarton
        : line && pieces !== undefined && (action === 'UNDO' || pieces < line.perCarton) ? pieces : undefined,
    };
    if ((action === 'SCAN' && !input.confirmedPieces) || action === 'NEW' ||
        (!state.scanned && (action === 'FREE' || action === 'PLAN'))) void this.send(input);
    else this.prompt.set({ input, line });
  }

  cancel(): void {
    this.prompt.set(null);
    this.focus();
    this.nextCode();
  }

  undo(line: ScanLine): void {
    const state = this.state();
    if (!state || this.locked() || this.lastLine() !== line || !line.scanned) return;
    void this.send({ requestId: crypto.randomUUID(), action: 'UNDO', planId: state.planId, round: state.round,
      free: state.free, position: this.number(), productId: line.productId,
      base: state.session ? state.revision : line.lastId, confirmedPieces: this.last()?.pieces });
  }

  async send(input: ScanInput): Promise<void> {
    const before = this.state();
    if (!before || this.sending() || before.blocked || before.planId !== input.planId || before.round !== input.round) return;
    const retry = !!this.retry();
    this.tool.set(null);
    this.prompt.set(null);
    this.retry.set(null);
    this.sending.set(true);
    this.changing.set(!input.productId && input.action !== 'SCAN');
    ++this.read;
    const id = this.orderId();
    try {
      const pick = this.pick();
      const result = pick ? await this.api.pickSession(pick.id, input) : await this.api.pickCarton(id, input);
      if (this.destroy.destroyed || this.orderId() !== id) return;
      if (!result?.units?.length || result.orderId !== id || result.session?.id !== pick?.id) throw new Error();
      this.state.set(result);
      if (input.action === 'ORDER' && result.session?.orderId) this.linked.emit();
      if (!input.productId && input.action !== 'SCAN') {
        this.number.set(input.action === 'RESTART' ? 1 : input.action === 'NEW'
          ? result.units.length : Math.min(this.number(), result.units.length));
        this.openOnly.set(false);
      }
      if (input.action !== 'SCAN' || (!pick && (result.scanned === result.total || this.current()?.lines.every(l => l.scanned === l.expected)))) this.reveal();
      this.remember();
      const product = pick && input.action === 'SCAN' ? result.last?.productId : input.productId;
      const line = this.current()?.lines.find(l => l.productId === product);
      const text = retry ? 'Telling bijgewerkt'
        : input.action === 'ORDER' ? 'Gekoppeld aan ' + result.session?.orderNumber
        : input.action === 'NAME' ? 'Naam bewaard'
        : input.action === 'NEW' ? this.current()?.label + ' gestart'
        : input.action === 'FREE' ? 'Zelf vullen · alle artikelen van de order'
        : input.action === 'PLAN' ? 'Je volgt de pakbon weer'
        : input.action === 'UNDO' ? (line?.sku ?? 'Doos') + ' · 1 teruggenomen'
        : line ? this.describe(line) : 'Nieuwe telling gestart';
      this.note.set({ text, error: false });
      this.changing.set(false);
      this.sending.set(false);
      navigator.vibrate?.(35);
      this.focus();
      this.nextCode();
    } catch (error) {
      const refused = error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500 && error.status !== 408;
      if (refused && !this.destroy.destroyed) await this.load(false, true);
      this.changing.set(false);
      this.sending.set(false);
      if (this.destroy.destroyed) return;
      if (refused) {
        const now = this.state()!, code = input.action === 'SCAN' ? input.code : undefined;
        const text = messageOf(error, 'Niet geteld. Controleer de pallet.');
        const here = !this.problem() && !now.blocked && !now.changed && now.planId === input.planId && now.round === input.round
          && now.free === input.free && this.number() === input.position;
        /* A colleague counted first and nothing was booked: the same carton goes again, on the new count.
           Any other refusal is about the code itself: its message stays. */
        if (code && (!here || text.includes('is gewijzigd'))) {
          this.queue.unshift(code);
          if (here && now.revision !== before.revision && !input.confirmedPieces) { this.nextCode(); return; }
        }
        this.warn(text);
      } else {
        this.retry.set(input);
        this.warn('Scan niet bevestigd. Controleer de verbinding.');
      }
      this.stopQueue();
    }
  }

  /** The next waiting code. A question about a part-filled carton holds the rest until it is answered. */
  private nextCode(): void {
    const state = this.state();
    const code = state?.blocked || state?.changed ? undefined : this.queue.shift();
    this.queued.set(this.queue.length);
    if (code) this.receive(code);
    if (!this.sending() && !this.prompt()) this.stopQueue();
  }

  private stopQueue(): void {
    if (!this.queue.length) return;
    this.warn((this.note()?.text ?? '') + ' Nog ' + this.queue.length + ' niet geteld. Scan die opnieuw.');
    this.queue = [];
    this.queued.set(0);
  }
}
