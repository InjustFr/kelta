import { untrack } from 'svelte';

import type { ProjectId } from '$lib/gen';
import { projects, ui } from '$lib/stores';

export const lane = $state<{ project: ProjectId | null }>({ project: null });

export const draft = { text: '' };

export const captureProject = (): ProjectId | null => ui.captureProject ?? lane.project ?? projects.activeId;

export function projectPick(
  initial: ProjectId,
  has: (id: ProjectId) => boolean,
  follow: boolean,
): { id: ProjectId } {
  const pick = $state({ id: initial });
  let last: ProjectId | null = null;
  $effect(() => {
    const p = follow ? lane.project : null;
    if (!p || p === last) return;
    last = p;
    if (untrack(() => has(p))) pick.id = p;
  });
  return pick;
}
