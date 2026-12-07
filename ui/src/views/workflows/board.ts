// Pure helpers of the Workflows view (#564, #577, #627): board columns and moves, track geometry, key, ages.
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
import { isRunning, stateOfRun, type RunState } from '$lib/state';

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

export type Column = { title: string; detail: string; declared: boolean; finished: boolean; cards: Placed[] };

/** Needs you, then Failed, then Working at the top of every column, Finished included (#627, #638). */
const RANK: Record<RunState, number> = { needs: 0, turn: 0, failed: 1, stalled: 2, working: 3, finished: 4 };

/**
 * The board's columns (#627): its phases in order (declared, then those its runs report), then Finished.
 * A completed or stopped run is Finished (Needs you first, then newest end first); any other run stays in its phase's column, so a failed or stalled run shows where it stopped (Needs you, Failed, Working, oldest start first).
 */
export function columns(b: WorkflowBoard, all: readonly SessionInfo[], now: number): Column[] {
  const placed = b.runs.map((run) => ({ run, state: stateOfRun(run, all, now) }));
  const done = (p: Placed) => p.run.status === 'completed' || p.run.status === 'killed';
  const end = (p: Placed) => p.run.ended_at_ms ?? p.run.last_activity_ms;
  return [
    ...b.phases.map((p) => ({
      ...p,
      finished: false,
      cards: placed
        .filter((x) => !done(x) && x.run.phase === p.title)
        .sort((a, c) => RANK[a.state] - RANK[c.state] || a.run.started_at_ms - c.run.started_at_ms),
    })),
    {
      title: t('Finished'),
      detail: '',
      declared: true,
      finished: true,
      cards: placed.filter(done).sort((a, c) => RANK[a.state] - RANK[c.state] || end(c) - end(a)),
    },
  ];
}

/** Arrow moves (#627): `dy` within a column, clamped; `dx` to the nearest non-empty column that way, same index clamped to its last card. Null: nowhere to go. */
export function moveOnBoard(
  sizes: readonly number[],
  col: number,
  card: number,
  dx: -1 | 0 | 1,
  dy: -1 | 0 | 1,
): [number, number] | null {
  if (dy) {
    const next = Math.min(sizes[col]! - 1, Math.max(0, card + dy));
    return next === card ? null : [col, next];
  }
  for (let c = col + dx; dx && c >= 0 && c < sizes.length; c += dx)
    if (sizes[c]) return [c, Math.min(card, sizes[c]! - 1)];
  return null;
}

/** `#564`, else the full ticket key, else the short run id. */
export function cardKey(r: WorkflowBoardRun): string {
  if (r.ticket_number != null) return `#${r.ticket_number}`;
  return r.ticket_key ?? r.run_id.split('-')[0]!;
}

/** The card's and the detail's title: the run's, else "{name} run". */
export function titleOf(r: Pick<WorkflowBoardRun, 'title'>, name: string): string {
  return r.title ?? t('{name} run', { name });
}

/** "12 min" / "3 h" of a span. */
export function span(ms: number): string {
  if (ms < 3_600_000) return t('{n} min', { n: Math.max(1, Math.round(ms / 60_000)) });
  return t('{n} h', { n: Math.round(ms / 3_600_000) });
}

export type ListedWorkflow = { name: string; runs: number; running: number; failed: number };

/** The left list (#583): each workflow's runs of the last 24 h (running = isRunning), those with a run first, each part in core order. */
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
      running: states.filter(isRunning).length,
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
