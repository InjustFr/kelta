// The project New work opens on (#659): the one capture.open names, else the focused lane's, else the active one.
import type { ProjectId } from '$lib/gen';
import { projects, ui } from '$lib/stores';

/** The focused lane's project while Overview shows; OverviewPane writes it.
 * shortcut: Overview's selected row until #658's Home lanes export their getter; then read that here. */
export const lane = $state<{ project: ProjectId | null }>({ project: null });

export const captureProject = (): ProjectId | null => ui.captureProject ?? lane.project ?? projects.activeId;
