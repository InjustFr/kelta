import type { WorkItem } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';

export function startLine(
  item: Pick<WorkItem, 'state' | 'branch'> | null,
  project: string,
): { text: string; queued: boolean } {
  const state = item?.state;
  switch (state?.kind) {
    case 'queued':
      return { queued: true, text: t('Waiting for a Claude slot in {project}', { project }) };
    case 'starting':
      return { queued: false, text: t('Starting Claude in {project}', { project }) };
    case 'failed':
      return {
        queued: false,
        text: t('{branch}: start failed at {step}', { branch: item!.branch, step: state.step }),
      };
    case 'finished':
      return { queued: false, text: t('Finished {branch}', { branch: item!.branch }) };
    default:
      return { queued: false, text: t('Started Claude in {project}', { project }) };
  }
}
