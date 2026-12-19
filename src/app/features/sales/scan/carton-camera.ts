import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, output, signal, viewChild } from '@angular/core';

interface Detector {
  detect(source: HTMLCanvasElement): Promise<{ rawValue: string }[]>;
}
interface DetectorConstructor {
  new(options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

@Component({
  selector: 'app-carton-camera',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <video #video muted playsinline autoplay aria-hidden="true"></video>
    @if (issue()) {
      <div class="fallback" role="status">
        <span>{{ issue() }}</span>
        <button type="button" (click)="manual.emit()">Code invoeren</button>
      </div>
    } @else {
      <div class="reticle" aria-hidden="true"><i></i></div>
      <span class="tip">{{ running() ? 'Houd de omdooscode in het kader' : 'Camera openen…' }}</span>
      @if (canLight()) {
        <button class="lamp" type="button" [attr.aria-pressed]="lit()" (click)="toggleLight()">Licht</button>
      }
    }
  `,
  styles: `
    :host { position:relative;display:grid;place-items:center;isolation:isolate;border-radius:20px;overflow:hidden;
      height:clamp(161px,27dvh,300px);color:white;background:#211e22; }
    video {position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1}
    .reticle {position:absolute;inset:12% 8% 24%;border:3px solid #fff;border-radius:16px;box-shadow:0 0 0 500px #130a104d}
    .reticle i {position:absolute;top:50%;left:5%;right:5%;height:2px;background:#5efaca;box-shadow:0 0 10px #32edab;border-radius:3px}
    @media(prefers-reduced-motion:no-preference){.reticle i{animation:reader 1.65s ease-in-out infinite alternate}}
    @keyframes reader{from{top:12%}to{top:88%}}
    .tip {position:absolute;bottom:8px;max-width:95%;padding:5px 12px;border-radius:20px;background:#151216ad;font-size:13px;font-weight:600}
    .fallback {display:grid;justify-items:center;gap:12px;padding:14px;text-align:center;font-size:15px}
    button {border:1px solid #ffffff69;background:#1812189e;font:inherit;font-weight:650;color:white;min-height:44px;
      border-radius:24px;padding:0 14px;cursor:pointer}
    .lamp {position:absolute;top:10px;right:10px;font-size:13px}
    [aria-pressed=true]{background:white;color:#211e22}
    @media(max-height:500px){:host{height:143px}}
  `
})
export class CartonCamera implements AfterViewInit, OnDestroy {
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  readonly frame = output<string | null>();
  readonly manual = output<void>();
  readonly issue = signal('');
  readonly running = signal(false);
  readonly lit = signal(false);
  readonly canLight = signal(false);
  private stream?: MediaStream;
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;

  ngAfterViewInit(): void { void this.start(); }
  ngOnDestroy(): void { this.stopped = true; this.stop(); }

  private stop(): void {
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = undefined;
    this.running.set(false);
    this.lit.set(false);
    this.canLight.set(false);
  }

  async toggleLight(): Promise<void> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    const next = !this.lit();
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      this.lit.set(next);
    } catch { this.canLight.set(false); }
  }

  private async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.issue.set('Geen camera beschikbaar. Gebruik de code of een handscanner.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (this.stopped) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      const video = this.video().nativeElement;
      video.srcObject = stream;
      await video.play();
      if (this.stopped) return;
      const track = stream.getVideoTracks()[0];
      const options = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
      this.canLight.set(!!options?.torch);
      track?.addEventListener('ended', () => {
        if (!this.stopped) { this.stop(); this.issue.set('Camera gestopt. Open de camera opnieuw of gebruik Code.'); }
      }, { once: true });

      const formats = ['ean_13', 'itf'];
      const native = (window as Window & { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
      let detector: Detector | undefined;
      if (native) {
        try {
          const supported = await native.getSupportedFormats();
          if (formats.every(f => supported.includes(f))) detector = new native({ formats });
        } catch { /* use the local reader */ }
      }
      let read = detector ? undefined : (await import('./carton-reader')).createCartonReader();
      if (this.stopped) return;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error();
      this.running.set(true);
      const tick = async () => {
        if (this.stopped || !this.stream) return;
        try {
          if (video.readyState >= 2 && video.videoWidth && video.clientWidth && video.clientHeight) {
            // Cover-crop just the visible target. Never read a carton beyond the finder.
            const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
            const w = Math.round(video.clientWidth * .84 / scale), h = Math.round(video.clientHeight * .64 / scale);
            if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
            ctx.drawImage(video, (video.videoWidth - w) / 2, video.videoHeight / 2 - h * .594, w, h, 0, 0, w, h);
            let code: string | null = null;
            if (detector) {
              try {
                const hits = await detector.detect(canvas);
                code = hits.length > 1 ? '' : hits[0]?.rawValue ?? null;
              } catch {
                detector = undefined;
                read = (await import('./carton-reader')).createCartonReader();
              }
            }
            if (read) code = read(ctx.getImageData(0, 0, w, h));
            if (!this.stopped && this.stream) this.frame.emit(code);
          }
          if (!this.stopped && this.stream) this.timer = setTimeout(tick, 105);
        } catch {
          this.stop();
          this.issue.set('De lezer is gestopt. Probeer opnieuw of gebruik Code.');
        }
      };
      void tick();
    } catch (error) {
      this.stop();
      this.issue.set(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Geen cameratoegang. Geef toestemming in de browser of gebruik Code.'
        : 'Camera niet beschikbaar. Gebruik de code of een handscanner.');
    }
  }
}
