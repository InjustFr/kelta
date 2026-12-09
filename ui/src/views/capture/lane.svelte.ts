// The project New work opens on (#659): the one capture.open names, else the focused lane's, else the active one.
import type { ProjectId } from '$lib/gen';
import { projects, ui } from '$lib/stores';

/** The focused Home lane's project (its selected row's, else the selected empty lane's); HomePane writes it, null otherwise. */
export const lane = $state<{ project: ProjectId | null }>({ project: null });

export const captureProject = (): ProjectId | null => ui.captureProject ?? lane.project ?? projects.activeId;
