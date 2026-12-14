/** Short-lived metadata for the sources already owned by a finance screen.
 * No document, response or client data is stored here. Explicit refreshes
 * always win. Failed requests can never make retained data look fresh. */
export class ReconciliationReads<K extends string> {
  private readonly reads = new Map<K, { revision: number; read: Promise<void> | null; completed: number }>();

  private readonly maxAgeMs: number;
  private readonly now: () => number;
  constructor(maxAgeMs: number, now: () => number = () => performance.now()) {
    this.maxAgeMs = maxAgeMs;
    this.now = now;
  }

  track(sources: readonly K[], revision: number, read: Promise<void>, failed: (source: K) => boolean): void {
    const entry = { read, revision, completed: 0 };
    for (const key of sources) this.reads.set(key, entry);
    const settle = (ok: boolean) => {
      const completed = this.now();
      for (const key of sources) {
        if (this.reads.get(key) !== entry) continue;
        if (ok && !failed(key)) this.reads.set(key, { revision, completed, read: null });
        else this.reads.delete(key);
      }
    };
    void read.then(() => settle(true), () => settle(false));
  }

  plan(sources: readonly K[], revision: number): { pending: Promise<void>[]; missing: K[] } {
    const pending = new Set<Promise<void>>();
    const missing: K[] = [];
    const now = this.now();
    for (const key of new Set(sources)) {
      const slot = this.reads.get(key);
      if (!slot || slot.revision !== revision || (!slot.read && now - slot.completed >= this.maxAgeMs)) missing.push(key);
      else if (slot.read) pending.add(slot.read);
    }
    return { pending: [...pending], missing };
  }
}
