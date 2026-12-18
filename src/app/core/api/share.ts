import { signal } from '@angular/core';
import { hostInstalled } from '../platform/host';
import { saveBlob } from './download';

/**
 * Files to the system share sheet ("Delen"), next to saveBlob.
 *
 * navigator.share only works shortly after a tap (transient activation), so:
 * - a file that is ready before the tap (a preview's bytes, a CSV the page
 *   builds) is shared with shareFiles straight from the click handler,
 *   before any await;
 * - a file made on the tap goes through ShareRun: the first tap makes it and
 *   shares at once while the tap still counts, else the same button reads
 *   "Nu delen" and the second tap shares from memory.
 *
 * Only files and a title travel, never text or url beside them (WhatsApp then
 * sends the text and drops the file). Inside the old ENROSED ERP shell there
 * is no Delen: its download already opens a viewer that shares.
 */

export type ShareOutcome = 'shared' | 'cancelled' | 'again' | 'saved';

/** The one toast when the browser cannot share files: they were downloaded instead. */
export const SHARE_FALLBACK_TEXT = 'Delen kan hier niet · gedownload';

export const PDF_TYPE = 'application/pdf';
/** Plain 'text/csv': Chrome shares only exact types ('text/csv;charset=utf-8' is refused); the BOM in the bytes keeps Excel on UTF-8. */
export const CSV_TYPE = 'text/csv';
export const ZIP_TYPE = 'application/zip';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Extensions for the probe and for nameless types: Chrome checks the extension as well as the type. */
const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/json': 'json',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  [XLSX_TYPE]: 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'text/calendar': 'ics',
};

function baseType(type: string): string {
  return (type || '').split(';')[0].trim().toLowerCase();
}

/** The type for a file name, when the blob came without one. */
function typeOfName(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (!ext) return '';
  if (ext === 'jpeg') return 'image/jpeg';
  const hit = Object.entries(EXTENSIONS).find(([, value]) => value === ext);
  return hit ? hit[0] : '';
}

function insideOldApp(): boolean {
  return typeof document !== 'undefined' && hostInstalled(document);
}

function canShareFiles(files: File[], allowInOldApp = false): boolean {
  if (typeof navigator === 'undefined' || (!allowInOldApp && insideOldApp())) return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

const supported = new Map<string, boolean>();

/** False where files of this type can't go to the share sheet: then there is no Delen button, only Downloaden. */
export function shareSupported(type: string): boolean {
  if (insideOldApp()) return false;
  const key = baseType(type) || 'application/octet-stream';
  const known = supported.get(key);
  if (known !== undefined) return known;
  if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
  const probe = new File([''], `probe.${EXTENSIONS[key] ?? 'bin'}`, { type: type || key });
  const answer = canShareFiles([probe]);
  supported.set(key, answer);
  return answer;
}

/** A File with its name and type always set (canShare checks the type). */
export function asFile(blob: Blob, name: string, type: string = blob.type): File {
  const kind = type || typeOfName(name) || 'application/octet-stream';
  if (blob instanceof File && blob.name === name && blob.type === kind) return blob;
  return new File([blob], name, { type: kind });
}

/** Each file through saveBlob, a little apart (Safari drops a second download started in the same tick). */
export function saveFiles(files: readonly File[]): void {
  files.forEach((file, index) => {
    if (index === 0) saveBlob(file, file.name);
    else setTimeout(() => saveBlob(file, file.name), index * 700);
  });
}

function fallBack(files: File[], say?: (text: string) => void): 'saved' {
  saveFiles(files);
  say?.(SHARE_FALLBACK_TEXT);
  return 'saved';
}

/**
 * NotAllowedError has two causes: the tap had run out (ask a second tap: 'again'), or the browser refuses this kind of
 * file although canShare said yes (desk Chrome and Edge with CSV, Excel, ZIP, Word, ICS: download instead).
 */
function outcomeOf(failure: unknown, files: File[], say?: (text: string) => void, tapActive = false): ShareOutcome {
  const name = (failure as { name?: unknown } | null)?.name;
  if (name === 'AbortError') return 'cancelled';
  if (name === 'NotAllowedError') return tapActive ? fallBack(files, say) : 'again';
  /* A share sheet that is already open: nothing to do. */
  if (name === 'InvalidStateError') return 'cancelled';
  return fallBack(files, say);
}

/**
 * Inside a tap: hands the files to the share sheet before anything else runs. Never throws.
 * 'shared' (no toast: the sheet was the feedback), 'cancelled' (he closed it), 'again' (the tap had expired:
 * ask for a second tap), 'saved' (sharing files is not possible here: downloaded, with one toast through `say`).
 */
export function shareFiles(
  files: File[],
  title: string,
  say?: (text: string) => void,
  allowInOldApp = false,
): Promise<ShareOutcome> {
  if (!files.length) return Promise.resolve('cancelled');
  files = files.map(exactType);
  if (!canShareFiles(files, allowInOldApp)) return Promise.resolve(fallBack(files, say));
  /* Read before share(): the share itself may use the tap up. */
  const active = tapStillCounts();
  let pending: Promise<void>;
  try {
    pending = navigator.share({ files, title });
  } catch (failure) {
    return Promise.resolve(outcomeOf(failure, files, say, active));
  }
  return pending.then(
    (): ShareOutcome => 'shared',
    (failure: unknown) => outcomeOf(failure, files, say, active),
  );
}

/** The type without parameters ('text/csv;charset=utf-8' becomes 'text/csv'): Chrome compares the type exactly. */
function exactType(file: File): File {
  const type = baseType(file.type);
  return type && type !== file.type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file;
}

/** Whether the tap that started this still counts; unknown counts as yes (share then says NotAllowedError). */
function tapStillCounts(): boolean {
  const activation = typeof navigator === 'undefined' ? undefined : navigator.userActivation;
  return !activation || activation.isActive;
}

/**
 * One Delen button that may first have to make its file.
 * - `busy`: the file is being made (the button reads e.g. "PDF maken…");
 * - `isReady(key)`: made, waiting for the "Nu delen" tap.
 * A made file is kept 60 s under a key of everything it depends on, so Downloaden right after Delen (or the other way
 * round) reuses the same bytes. One share at a time: a second share while the sheet is open would throw.
 * `allowInOldApp` only for Bestanden's own "Bestand delen", which shared inside the old ENROSED ERP before this helper.
 */
export class ShareRun {
  readonly busy = signal(false);
  private readonly waiting = signal<string | null>(null);
  private made: { key: string; files: File[]; title: string; at: number } | null = null;
  private open = false;
  private expiry: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly say?: (text: string) => void,
    private readonly keepMs = 60_000,
    private readonly allowInOldApp = false,
  ) {}

  /** Made and waiting for "Nu delen" (reactive). */
  isReady(key: string): boolean {
    return this.waiting() === key;
  }

  /** Whether anything waits for "Nu delen" (reactive). */
  readonly anyReady = (): boolean => this.waiting() !== null;

  /**
   * The Delen tap. Kept files share at once; otherwise the files are made and shared while the tap still counts,
   * else the button turns into "Nu delen" (resolves null). A failing make rejects, for the caller's own message.
   */
  async run(key: string, make: () => Promise<File[]>, title: string): Promise<ShareOutcome | null> {
    if (this.open || this.busy()) return null;
    if (this.waiting() === key) {
      if (this.kept(key)) return this.now();
      this.forget();
    }
    const kept = this.kept(key);
    if (kept) return this.share(key, kept, title);
    this.wait(null);
    this.busy.set(true);
    let files: File[];
    try {
      files = await make();
    } finally {
      this.busy.set(false);
    }
    this.made = { key, files, title, at: Date.now() };
    if (!tapStillCounts()) {
      this.wait(key);
      return null;
    }
    return this.share(key, files, title);
  }

  /** The "Nu delen" tap: shares from memory with no waiting before share(). A file older than the keep is never shared. */
  now(): Promise<ShareOutcome | null> {
    const key = this.waiting();
    const made = this.made;
    if (this.open || !key || !made || made.key !== key) return Promise.resolve(null);
    if (!this.kept(key)) { this.forget(); return Promise.resolve(null); }
    this.wait(null);
    return this.share(key, made.files, made.title);
  }

  /** Downloaden with the same bytes: the kept files, or made now (and kept). */
  async files(key: string, make: () => Promise<File[]>, title = ''): Promise<File[]> {
    const kept = this.kept(key);
    if (kept) return kept;
    this.busy.set(true);
    try {
      const files = await make();
      this.made = { key, files, title, at: Date.now() };
      return files;
    } finally {
      this.busy.set(false);
    }
  }

  /** Drops the kept files (a sheet that closes). */
  forget(): void {
    this.made = null;
    this.wait(null);
  }

  /** "Nu delen" for this key, until the made file is older than the keep: then the button is Delen again. */
  private wait(key: string | null): void {
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = null;
    this.waiting.set(key);
    const made = this.made;
    if (key === null || !made) return;
    this.expiry = setTimeout(() => {
      this.expiry = null;
      if (this.waiting() === key && this.made === made) this.forget();
    }, Math.max(0, made.at + this.keepMs - Date.now()));
  }

  private kept(key: string): File[] | null {
    const made = this.made;
    return made && made.key === key && Date.now() - made.at < this.keepMs ? made.files : null;
  }

  private share(key: string, files: File[], title: string): Promise<ShareOutcome> {
    this.open = true;
    return shareFiles(files, title, this.say, this.allowInOldApp).then((outcome) => {
      this.open = false;
      if (outcome === 'again') this.wait(key);
      return outcome;
    });
  }
}

/** Whether a link can go to the share sheet (no file, no waiting); not inside the old ENROSED ERP. */
export function linkShareSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && !insideOldApp();
}

/** A link to the share sheet, from the tap: only url and title (no text beside it). Never throws. */
export function shareLink(url: string, title: string): Promise<'shared' | 'cancelled' | 'failed'> {
  if (!linkShareSupported()) return Promise.resolve('failed');
  try {
    return navigator.share({ url, title }).then(
      (): 'shared' => 'shared',
      (failure: unknown): 'cancelled' | 'failed' => ((failure as { name?: unknown } | null)?.name === 'AbortError' ? 'cancelled' : 'failed'),
    );
  } catch {
    return Promise.resolve('failed');
  }
}
