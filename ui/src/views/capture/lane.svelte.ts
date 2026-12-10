// The project New work opens on (#659): the one capture.open names, else the focused lane's, else the active one.
import { untrack } from 'svelte';

import type { ProjectId } from '$lib/gen';
import { projects, ui } from '$lib/stores';

/** The focused Home lane's project (its selected row's, else the selected empty lane's); HomePane writes it, null otherwise. */
export const lane = $state<{ project: ProjectId | null }>({ project: null });

export const captureProject = (): ProjectId | null => ui.captureProject ?? lane.project ?? projects.activeId;

/** New work's project in a form: the panel's follows the focused lane's when that changes and holds a hand pick until then; the sheet's does not follow. */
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
