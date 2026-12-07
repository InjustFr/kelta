// The runs of the last 24 h of every workflow (#598): Overview's run rows, the Workflows list and the sidebar badge read this one copy (#579).
import type { UiEvent, WorkflowRecentRun } from '$lib/gen';
import { workflowRunsRecent } from '$lib/ipc/commands';

export class WorkflowRunsStore {
  list = $state<WorkflowRecentRun[]>([]);
  #inflight: Promise<void> | null = null;
  #again = false;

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

  apply(ev: UiEvent): void {
    if (ev.type === 'workflow.updated') void this.load();
  }
}
