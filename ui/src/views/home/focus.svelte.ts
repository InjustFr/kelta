import type { ProjectId } from '$lib/gen';

/** The focused Home lane's project (#659 New work reads it); null when Home shows no focused row. */
export const homeFocus = $state<{ project: ProjectId | null }>({ project: null });
export const focusedLaneProject = (): ProjectId | null => homeFocus.project;
