import { msg } from '$lib/i18n/index.svelte';
import type { ProjectInfo, WorkItem } from '$lib/gen';

import { CLAUDE, PR, TICKET } from '../work/stage';

export const LOOP_SHIPPED = 'kelta.loop.shipped';

export type LoopStepId = 'project' | 'source' | 'start' | 'review' | 'ship';

export const LOOP_STEPS: readonly { id: LoopStepId; label: string; at: number }[] = [
  { id: 'project', label: msg('Add a project'), at: TICKET },
  { id: 'source', label: msg('Connect a ticket source'), at: TICKET },
  { id: 'start', label: msg('Start work on a ticket'), at: CLAUDE },
  { id: 'review', label: msg('Review what Claude changed'), at: CLAUDE },
  { id: 'ship', label: msg('Ship'), at: PR },
];

export function loopDone(
  list: readonly Pick<ProjectInfo, 'builtin'>[],
  hasSources: boolean | null,
  work: readonly Pick<WorkItem, 'kind' | 'pr_url' | 'claude_at' | 'review_due' | 'claude_replied'>[],
): Record<LoopStepId, boolean> {
  work = work.filter((w) => w.kind !== 'review');
  return {
    project: list.some((p) => !p.builtin),
    source: hasSources === true,
    start: work.length > 0,
    review: work.some((w) => !!w.claude_at && !w.review_due && !w.claude_replied),
    ship: work.some((w) => !!w.pr_url),
  };
}

export const loopCurrent = (done: Record<LoopStepId, boolean>): LoopStepId | null =>
  LOOP_STEPS.find((s) => !done[s.id])?.id ?? null;

export function loopShipped(): boolean {
  try {
    return localStorage.getItem(LOOP_SHIPPED) === '1';
  } catch {
    return false;
  }
}

export function rememberShipped(): void {
  try {
    localStorage.setItem(LOOP_SHIPPED, '1');
  } catch {}
}
