import type { ClaudeRun, WorkflowRecentRun } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { ui, workflowRuns } from '$lib/stores';
import { LINE_STAGES } from '$lib/ui/lineStage';

import { STATION_WORD, trackOf } from '../home/lanes';
import type { BaseRow } from '../home/rows';
import { detailPhases } from '../workflows/board';

export type StationState = 'passed' | 'now' | 'failed' | 'ahead';
export interface Station {
  title: string;
  state: StationState;
}

export function openPage(r: Pick<BaseRow, 'id' | 'key' | 'title'>): void {
  ui.page = { id: r.id, title: r.key ? `${r.key} ${r.title}` : r.title };
}

export function runOf(r: Pick<BaseRow, 'run' | 'session'>): WorkflowRecentRun | null {
  const uuid = r.session?.claude?.session_uuid;
  return (
    r.run ??
    (uuid ? workflowRuns.list.find((w) => w.session_uuid === uuid && w.status == null) : null) ??
    null
  );
}

export function stations(r: Pick<BaseRow, 'state' | 'run' | 'item'>, claude?: ClaudeRun): Station[] {
  const run = r.run;
  const titles = run
    ? run.phases.length
      ? run.phases
      : detailPhases(run, claude).map((p) => p.title)
    : LINE_STAGES.map((s) => t(STATION_WORD[s]));
  const at = run
    ? Math.max(
        0,
        titles.findIndex((x) => x.trim().toLowerCase() === run.phase.trim().toLowerCase()),
      )
    : LINE_STAGES.indexOf(trackOf(r).at);
  return titles.map((title, i) => ({
    title,
    state: i < at ? 'passed' : i > at ? 'ahead' : r.state === 'failed' ? 'failed' : 'now',
  }));
}
