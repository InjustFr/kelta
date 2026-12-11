import { t } from '$lib/i18n/index.svelte';
import type { AccountKind, JsonValue, Source, SourceHit, TrackerBinding, TrackerView } from '$lib/gen';
import * as ipc from '$lib/ipc/commands';
import { settings, toasts } from '$lib/stores';

import { emptyBinding } from '../../onboarding/draft';
import { slugify, uniqueId } from './accounts';

export const viewAccount = (b: TrackerBinding, v: TrackerView): string => v.account ?? b.account;

const sourceKey = (account: string, v: TrackerView): string =>
  JSON.stringify({ ...v, id: 0, label: 0, who: 0, account });

export function isAdded(b: TrackerBinding | null, account: string, hit: SourceHit): boolean {
  const key = sourceKey(account, hit.view);
  return !!b?.views.some((v) => sourceKey(viewAccount(b, v), v) === key);
}

export function withSource(b: TrackerBinding | null, account: string, hit: SourceHit): TrackerBinding {
  const base = b ?? emptyBinding(account);
  const view: TrackerView = {
    ...hit.view,
    id: uniqueId(
      hit.view.id,
      base.views.map((v) => v.id),
    ),
    who: 'mine',
    account: account === base.account ? null : account,
  };
  return { ...base, views: [...base.views, view] };
}

export function newSource(
  taken: readonly Source[],
  account: string,
  hit: SourceHit,
  projectId?: string,
): Source {
  const id = uniqueId(
    slugify(hit.label) || 'source',
    taken.map((s) => s.id),
  );
  const projects = projectId ? [projectId] : [];
  return {
    id,
    label: hit.label,
    projects,
    tracker: withSource(null, account, hit),
    routes: [],
    status_colors: {},
  };
}

export async function saveSources(next: readonly Source[]): Promise<void> {
  const value = $state.snapshot(next) as unknown as JsonValue;
  settings.accept(null, await ipc.settingsSet({ layer: 'global', path: 'sources', value }));
}

export const withEdited = (all: readonly Source[], id: string, f: (s: Source) => Source): Source[] =>
  all.map((s) => (s.id === id ? f(s) : s));

export async function editSource(id: string, f: (s: Source) => Source): Promise<void> {
  try {
    await saveSources(withEdited(settings.value()?.sources ?? [], id, f));
  } catch (err) {
    toasts.error(err, t('Could not save the ticket source'));
  }
}

const ITERATION: Record<string, string> = {
  jira: 'sprint',
  linear: 'cycle',
  gitlab: 'milestone',
  redmine: 'version',
};

/** What the provider calls its current iteration (SPEC decision 3); null where `current_iteration`
 *  does nothing: gitea, GitHub repo views (only project_v2 has iterations), kind not loaded yet. */
export function iterationWord(kind: AccountKind | undefined, v?: TrackerView): string | null {
  if (!kind || kind === 'gitea' || (kind === 'github' && v && !v.project_v2)) return null;
  return ITERATION[kind] ?? 'iteration';
}

const NOT_TRACKERS: readonly AccountKind[] = ['bitbucket', 'plugin_codehost'];

export function trackerAccountIds(
  accounts: Record<string, { kind: AccountKind }>,
  b: TrackerBinding | null,
): string[] {
  const ids = Object.entries(accounts)
    .filter(([, a]) => !NOT_TRACKERS.includes(a.kind))
    .map(([id]) => id);
  const used = b ? [b.account, ...b.views.map((v) => viewAccount(b, v))] : [];
  return [...ids, ...used].filter((id, i, all) => all.indexOf(id) === i);
}
