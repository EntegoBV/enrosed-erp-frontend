import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, HostListener, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { SalesApi } from '../../../core/api/sales-api';
import { Auth } from '../../../core/api/auth';
import { AuthImage } from '../../../core/api/auth-image';
import { messageOf } from '../../../core/api/errors';
import { Sheet } from '../../../shared/ui';
import { CartonCamera } from './carton-camera';
import { cartonSight, matchCarton, nextPieces, totals, type ScanInput, type ScanLine, type ScanState, type ScanUnit } from './pallet-scan-model';

type Note = { text: string; error: boolean; target?: number };

@Component({
  selector: 'app-pallet-scan-panel',
  imports: [Sheet, AuthImage, CartonCamera],
  templateUrl: './pallet-scan-panel.html',
  styleUrl: './pallet-scan-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PalletScanPanel implements OnInit {
  readonly orderId = input.required<number>();
  readonly customer = input<string | null>();
  readonly closed = output<string>();
  private readonly api = inject(SalesApi);
  private readonly auth = inject(Auth);
  private static recent: { owner: string; plan: string; round: number; position: number } | null = null;
  private readonly destroy = inject(DestroyRef);
  private readonly code = viewChild<ElementRef<HTMLInputElement>>('code');
  private readonly shelf = viewChild<ElementRef<HTMLElement>>('shelf');
  private readonly sight = cartonSight();
  readonly state = signal<ScanState | null>(null);
  readonly number = signal(1);
  readonly current = computed(() => this.state()?.units.find(u => u.position === this.number()));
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
  readonly cameraOn = computed(() => this.camera() && !this.paused() && !this.background() && !this.retry());
  readonly openOnly = signal(false);
  readonly note = signal<Note | null>(null);
  readonly problem = signal('');
  readonly sending = signal(false);
  readonly adjust = signal<ScanLine | null>(null);
  readonly prompt = signal<{ input: ScanInput; line?: ScanLine } | null>(null);
  readonly retry = signal<ScanInput | null>(null);
  readonly locked = computed(() => this.sending() || !!this.retry() || !!this.prompt() || !!this.adjust());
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

  async load(quiet = false): Promise<void> {
    if (this.sending() || this.prompt()) return;
    const read = ++this.read, id = this.orderId();
    if (!quiet) this.problem.set('');
    try {
      const current = await this.api.palletScan(id);
      if (read !== this.read || this.destroy.destroyed || this.orderId() !== id || this.locked()) return;
      if (!current?.units?.length || current.orderId !== id) throw new Error();
      const before = this.state();
      if (before?.planId !== current.planId || before.round !== current.round || !current.units.some(unit => unit.position === this.number())) {
        const recent = PalletScanPanel.recent;
        const user = this.auth.user();
        const local = recent && recent.owner === user?.username && recent.plan === current.planId && recent.round === current.round
          ? recent.position : null;
        const target = local ?? (current.last?.by === user?.displayName ? current.last?.position : null);
        const unit = current.units.find(u => u.position === target);
        this.number.set(unit && (!totals(unit).ready || current.scanned === current.total)
          ? unit.position : current.units.find(u => !totals(u).ready)?.position ?? 1);
      }
      if (before?.revision !== current.revision || before?.planId !== current.planId) this.note.set(null);
      this.state.set(current);
      this.remember();
      this.problem.set('');
      if (!before) this.reveal();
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
    if (!this.cameraOn() || this.prompt() || this.adjust()) return;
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
    const match = matchCarton(state, unit, raw);
    if ('issue' in match) { this.warn(match.issue, match.target); return; }
    this.prepare('SCAN', match.line, match.code);
  }

  private warn(text: string, target?: number): void {
    this.note.set({ text, error: true, target });
    navigator.vibrate?.([60, 55, 60]);
  }

  prepare(action: ScanInput['action'], line?: ScanLine, code?: string): void {
    const state = this.state();
    if (this.locked() || !state || state.blocked) return;
    const pieces = line && action !== 'UNDO' ? nextPieces(line) : undefined;
    const input: ScanInput = {
      requestId: crypto.randomUUID(), action, planId: state.planId, round: state.round,
      position: line ? this.number() : 0, productId: line?.productId ?? 0, base: line?.lastId ?? state.revision, code,
      confirmedPieces: line && pieces !== undefined && pieces < line.perCarton ? pieces : undefined,
    };
    if (action === 'SCAN' && !input.confirmedPieces) void this.send(input);
    else this.prompt.set({ input, line });
  }

  cancel(): void {
    this.prompt.set(null);
    this.focus();
  }

  undo(line: ScanLine): void {
    const state = this.state();
    if (!state || this.locked() || this.lastLine() !== line || !line.scanned) return;
    void this.send({ requestId: crypto.randomUUID(), action: 'UNDO', planId: state.planId, round: state.round,
      position: this.number(), productId: line.productId, base: line.lastId });
  }

  async send(input: ScanInput): Promise<void> {
    const before = this.state();
    if (!before || this.sending() || before.blocked || before.planId !== input.planId || before.round !== input.round) return;
    const retry = !!this.retry();
    this.prompt.set(null);
    this.retry.set(null);
    this.sending.set(true);
    ++this.read;
    const id = this.orderId();
    try {
      const result = await this.api.pickCarton(id, input);
      if (this.destroy.destroyed || this.orderId() !== id) return;
      if (!result?.units?.length || result.orderId !== id) throw new Error();
      this.state.set(result);
      if (input.action === 'RESTART') { this.number.set(1); this.reveal(); }
      this.remember();
      const line = this.current()?.lines.find(l => l.productId === input.productId);
      const text = retry ? 'Telling bijgewerkt' : !line ? 'Nieuwe telling gestart'
        : line.sku + (input.action === 'UNDO' ? ' · 1 teruggenomen' : ' · ' + line.scanned + ' van ' + line.expected);
      this.note.set({ text, error: false });
      this.sending.set(false);
      navigator.vibrate?.(35);
      this.focus();
      const code = this.queue.shift();
      this.queued.set(this.queue.length);
      if (code) this.receive(code);
      if (!this.sending()) this.stopQueue();
    } catch (error) {
      this.sending.set(false);
      if (this.destroy.destroyed) return;
      if (error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500 && error.status !== 408) {
        await this.load();
        this.warn(messageOf(error, 'Niet geteld. Controleer de pallet.'));
      } else {
        this.retry.set(input);
        this.warn('Scan niet bevestigd. Controleer de verbinding.');
      }
      this.stopQueue();
    }
  }

  private stopQueue(): void {
    if (!this.queue.length) return;
    this.warn((this.note()?.text ?? '') + ' Nog ' + this.queue.length + ' niet geteld. Scan die opnieuw.');
    this.queue = [];
    this.queued.set(0);
  }
}
