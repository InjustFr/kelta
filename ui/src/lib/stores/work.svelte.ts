import type { GitStatus, KeltaError, ProjectId, TicketRef, UiEvent, WorkItem, WorkItemId } from '$lib/gen';
import * as ipc from '$lib/ipc/commands';

import { rememberShipped } from '../../views/onboarding/firstRun';
import { toKeltaError } from './loadable';
import { reduceWork, type WorkMap } from './reducers';

export class WorkStore {
  byId = $state<WorkMap>({});
  loaded = $state(false);
  error = $state<KeltaError | null>(null);
  git = $state<Record<WorkItemId, GitStatus>>({});
  gitAt = $state<number | null>(null);
  gitError = $state(false);
  #gitPending: Promise<void> | null = null;
  #gitAgain = false;

  get all(): WorkItem[] {
    return Object.values(this.byId);
  }

  get(id: WorkItemId): WorkItem | null {
    return this.byId[id] ?? null;
  }

  forProject(projectId: ProjectId): WorkItem[] {
    return this.all.filter((w) => w.project_id === projectId);
  }

  forTicket(ref: TicketRef): WorkItem | null {
    return (
      this.all.find(
        (w) =>
          w.ticket &&
          w.ticket.account === ref.account &&
          w.ticket.key === ref.key &&
          w.state.kind !== 'finished',
      ) ?? null
    );
  }

  refreshStatus(): Promise<void> {
    if (this.#gitPending) {
      this.#gitAgain = true;
      return this.#gitPending;
    }
    this.#gitPending = ipc
      .workStatusAll({})
      .then((all) => {
        this.git = all;
        this.gitAt = Date.now();
        this.gitError = false;
      })
      .catch(() => {
        this.gitError = true;
      })
      .finally(() => {
        this.#gitPending = null;
        if (this.#gitAgain) {
          this.#gitAgain = false;
          void this.refreshStatus();
        }
      });
    return this.#gitPending;
  }

  apply(ev: UiEvent): void {
    const prev = ev.type === 'work.updated' ? this.byId[ev.work.id] : undefined;
    if (ev.type === 'work.updated' && ev.work.kind !== 'review' && ev.work.pr_url) rememberShipped();
    const next = reduceWork(this.byId, ev);
    if (next !== this.byId) this.byId = next;
    if (ev.type === 'work.updated' && ev.work.state.kind !== 'finished') {
      const w = ev.work;
      if (
        !prev ||
        prev.review_due !== w.review_due ||
        prev.claude_replied !== w.claude_replied ||
        prev.state.kind !== w.state.kind
      )
        void this.refreshStatus();
    }
  }

  upsert(item: WorkItem): WorkItem {
    this.apply({ type: 'work.updated', work: item });
    return item;
  }

  async load(projectId?: ProjectId): Promise<void> {
    try {
      const list = await ipc.workList({ project_id: projectId ?? null });
      const next: WorkMap = projectId
        ? Object.fromEntries(Object.entries(this.byId).filter(([, w]) => w.project_id !== projectId))
        : {};
      for (const w of list) next[w.id] = w;
      if (list.some((w) => w.kind !== 'review' && w.pr_url)) rememberShipped();
      this.byId = next;
      this.error = null;
      this.loaded = true;
    } catch (err) {
      this.error = toKeltaError(err, 'work_list');
      throw err;
    }
  }
}
