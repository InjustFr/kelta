// The runs of the last 24 h of every workflow (#598): Overview's run rows, the Workflows list and the sidebar badge read this one copy (#579).
import type { UiEvent, WorkflowRecentRun } from '$lib/gen';
import { workflowRunsRecent } from '$lib/ipc/commands';

export class WorkflowRunsStore {
  list = $state<WorkflowRecentRun[]>([]);
  #seq = 0;

  /** Never throws: a failed read keeps the last list. Overview and Workflows call it on their re-armed refresh while visible. */
  async load(): Promise<void> {
    const n = ++this.#seq;
    const r = await workflowRunsRecent().catch(() => null);
    if (r && n === this.#seq) this.list = r;
  }

  apply(ev: UiEvent): void {
    if (ev.type === 'workflow.updated') void this.load();
  }
}
