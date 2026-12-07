// Pure helpers of the Workflows view (#564, #577): run groups, track geometry, key, ages.
import type {
  ClaudeRun,
  ClaudeRunPhase,
  SessionInfo,
  WorkflowBoard,
  WorkflowBoardPhase,
  WorkflowBoardRun,
  WorkflowRecentRun,
} from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { stateOfRun, type RunState } from '$lib/state';

/** The re-armed refresh while the view is visible (ARCHITECTURE §13: one-shot, no interval). */
export const REFRESH_MS = 5_000;

/** Finished rows shown before "n more". */
export const FINISHED_SHOWN = 8;

export type Station = 'passed' | 'current' | 'ahead';

/** A run's track (#577): solid up to its phase, its state at it, dashed after. Undeclared phases come after the declared ones in `phases`, so they are stations like any other. */
export function stations(
  run: Pick<WorkflowBoardRun, 'phase'>,
  phases: readonly Pick<WorkflowBoardPhase, 'title'>[],
): Station[] {
  const at = phases.findIndex((p) => p.title === run.phase);
  return phases.map((_, i) => (i < at ? 'passed' : i === at ? 'current' : 'ahead'));
}

export type Placed = { run: WorkflowBoardRun; state: RunState };

/** In progress (Needs you, Working: oldest start first, so rows do not jump), Finished (Done, Failed, Idle: newest end first). */
export function groups(
  b: WorkflowBoard,
  all: readonly SessionInfo[],
  now: number,
): { progress: Placed[]; finished: Placed[] } {
  const placed = b.runs.map((run) => ({ run, state: stateOfRun(run, all, now) }));
  const live = (p: Placed) => p.state === 'working' || p.state === 'needs';
  const end = (p: Placed) => p.run.ended_at_ms ?? p.run.last_activity_ms;
  return {
    progress: placed.filter(live).sort((a, c) => a.run.started_at_ms - c.run.started_at_ms),
    finished: placed.filter((p) => !live(p)).sort((a, c) => end(c) - end(a)),
  };
}

/** `#564`, else the full ticket key, else the short run id. */
export function cardKey(r: WorkflowBoardRun): string {
  if (r.ticket_number != null) return `#${r.ticket_number}`;
  return r.ticket_key ?? r.run_id.split('-')[0]!;
}

/** "12 min" / "3 h" of a span. */
export function span(ms: number): string {
  if (ms < 3_600_000) return t('{n} min', { n: Math.max(1, Math.round(ms / 60_000)) });
  return t('{n} h', { n: Math.round(ms / 3_600_000) });
}

export type ListedWorkflow = { name: string; runs: number; running: number; failed: number };

/** The left list (#583): each workflow's runs of the last 24 h (running = Working or Needs you), those with a run first, each part in core order. */
export function workflowList(
  names: readonly string[],
  recent: readonly WorkflowRecentRun[],
  all: readonly SessionInfo[],
  now: number,
): ListedWorkflow[] {
  const rows = names.map((name) => {
    const states = recent.filter((r) => r.workflow === name).map((r) => stateOfRun(r, all, now));
    return {
      name,
      runs: states.length,
      running: states.filter((s) => s === 'working' || s === 'needs').length,
      failed: states.filter((s) => s === 'failed').length,
    };
  });
  return [...rows.filter((w) => w.runs), ...rows.filter((w) => !w.runs)];
}

/** The detail's phases (#583): Claude's when the run's session is in Kelta, else the board's phase with its current agent. */
export function detailPhases(run: WorkflowBoardRun, claude: ClaudeRun | undefined): ClaudeRunPhase[] {
  if (claude?.phases.length) return claude.phases;
  const agents = run.agent ? [{ id: run.agent, label: run.agent, done: run.status != null }] : [];
  return [{ title: run.phase, agents }];
}
