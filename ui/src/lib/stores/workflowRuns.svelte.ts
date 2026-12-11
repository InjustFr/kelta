import type { UiEvent, WorkflowRecentRun } from '$lib/gen';
import { workflowRunsRecent } from '$lib/ipc/commands';

export const REFRESH_MS = 5_000;

export class WorkflowRunsStore {
  list = $state<WorkflowRecentRun[]>([]);
  #inflight: Promise<void> | null = null;
  #again = false;
  #watchers = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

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
    this.#timer = setTimeout(() => {
      void this.load();
      this.#arm();
    }, REFRESH_MS);
  }

  apply(ev: UiEvent): void {
    if (ev.type === 'workflow.updated') void this.load();
  }
}
