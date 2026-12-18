import { Injectable, inject } from '@angular/core';
import { messageOf, readableFailure } from '../core/api/errors';
import { ShareRun, asFile, shareSupported, type ShareOutcome } from '../core/api/share';
import { Ui } from './ui';

/**
 * Delen for a button or menu line that has no sheet of its own to say "Nu delen" on: the file is made on the tap and
 * shared while the tap still counts; when it took longer, one toast offers "Nu delen" (a tap on it shares from memory).
 * One share at a time across the app.
 */
@Injectable({ providedIn: 'root' })
export class Sharing {
  private readonly ui = inject(Ui);
  readonly run = new ShareRun((text) => this.ui.toast(text));

  supported(type: string): boolean {
    return shareSupported(type);
  }

  /** Delen beside a stored file's own open button (a purchase document, a cost attachment): files can go to the share sheet here. */
  readonly stored = shareSupported('application/pdf');

  /** A stored file fetched on the tap and shared under the name its download has; the same rules as every Delen. */
  shareFetched(key: string, fetch: () => Promise<Blob>, name: string, type = ''): Promise<ShareOutcome | null> {
    return this.share(key, async () => {
      const blob = await fetch();
      return [asFile(blob, name, type || blob.type)];
    }, name);
  }

  async share(key: string, make: () => Promise<File[]>, title: string, failText = 'Het bestand kon niet worden opgehaald.'): Promise<ShareOutcome | null> {
    try {
      const outcome = await this.run.run(key, make, title);
      if ((outcome === null || outcome === 'again') && this.run.isReady(key)) {
        this.ui.toast('Klaar om te delen', 'ok', { label: 'Nu delen', run: () => void this.run.now() });
      }
      return outcome;
    } catch (failure: unknown) {
      this.ui.toast(messageOf(await readableFailure(failure), failText), 'err');
      return null;
    }
  }
}

/** A photo's web copy as a file named after the original ("rose.heic" becomes "rose.jpg" when the copy is a JPEG). */
export function photoFile(blob: Blob, originalName: string | null | undefined, fallback = 'foto'): File {
  const base = (originalName || fallback).replace(/\.[a-z0-9]+$/i, '') || fallback;
  const type = blob.type || 'image/jpeg';
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('gif') ? 'gif' : 'jpg';
  return asFile(blob, `${base}.${ext}`, type);
}
