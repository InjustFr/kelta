import type { WorkItem } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';

export function startLine(
  item: Pick<WorkItem, 'state'> | null,
  project: string,
): { text: string; queued: boolean } {
  const queued = item?.state.kind === 'queued';
  return {
    queued,
    text: queued
      ? t('Waiting for a Claude slot in {project}', { project })
      : t('Started Claude in {project}', { project }),
  };
}
