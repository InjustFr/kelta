import type { WorkItem } from '$lib/gen';
import { t, tn } from '$lib/i18n/index.svelte';
import { work } from '$lib/stores';

export function changeText(item: WorkItem): string | null {
  const git = work.git[item.id];
  if (!git) return work.gitError ? null : t('Reading changes…');
  if (git.missing) return t('Worktree missing');
  if (git.files === 0) return t('No changes yet.');
  return tn('+{insertions} −{deletions} in {n} file', '+{insertions} −{deletions} in {n} files', git.files, {
    insertions: git.insertions,
    deletions: git.deletions,
  });
}
