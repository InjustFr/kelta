import type { ProjectId } from '$lib/gen';

/** Overview's filters (DIRECTION §5.1): the pane edits them, the view header shows them as a chip. */
export const overviewFilter = $state<{ text: string; project: ProjectId | null }>({
  text: '',
  project: null,
});

export function clearOverviewFilter(): void {
  overviewFilter.text = '';
  overviewFilter.project = null;
}
