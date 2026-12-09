// The runs of the last 24 h of every workflow (#598): Home's run rows and the sidebar badge read this one copy (#579).
import type { UiEvent, WorkflowRecentRun } from '$lib/gen';
import { workflowRunsRecent } from '$lib/ipc/commands';

/** The re-armed refresh while a view shows the runs (ARCHITECTURE §13: one-shot, no interval). */
export const REFRESH_MS = 5_000;

export class WorkflowRunsStore {
  list = $state<WorkflowRecentRun[]>([]);
  #inflight: Promise<void> | null = null;
  #again = false;
  #watchers = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Never throws: a failed read keeps the last list. Reads run one at a time (each scans every repo's workflows and run dirs):
   * calls during a read share one more run after it, so a burst of events costs two reads, and an older read can never land after a newer one.
   */
  load(): Promise<void> {
    if (this.#inflight) {
      this.#again = true;
      return this.#inflight;
    }
    return (this.#inflight = this.#drain());
  }

  get settled(): Promise<void> {
    return this.#inflight ?? Promise.resolve();
  }

  async #drain(): Promise<void> {
    try {
      do {
        this.#again = false;
        const r = await workflowRunsRecent().catch(() => null);
        if (r) this.list = r;
      } while (this.#again);
    } finally {
      this.#inflight = null;
    }
  }

  /** A visible consumer (Home): loads now, and one timer reloads every REFRESH_MS while any consumer watches (runs of outside sessions fire no hook). Returns the release. */
  watch(): () => void {
    void this.load();
    if (this.#watchers++ === 0) this.#arm();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.#watchers === 0) clearTimeout(this.#timer);
    };
  }

  #arm(): void {
    // one-shot: re-armed after each reload
    this.#timer = setTimeout(() => {
      void this.load();
      this.#arm();
    }, REFRESH_MS);
  }

  apply(ev: UiEvent): void {
    if (ev.type === 'workflow.updated') void this.load();
  }
}
