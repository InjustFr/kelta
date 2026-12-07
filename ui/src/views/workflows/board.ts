// Pure helpers of the Workflows view (#564, #577): outcome words, run groups, track geometry, key, ages.
import type { SessionInfo, WorkflowBoard, WorkflowBoardPhase, WorkflowBoardRun } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { stateOfRun, type RunState } from '$lib/state';

export type Tone = 'neutral' | 'ok' | 'warn' | 'danger';

/** The re-armed refresh while the view is visible (ARCHITECTURE §13: one-shot, no interval). */
export const REFRESH_MS = 5_000;

const OK = new Set(['merged', 'done', 'deployed']);
const WARN = new Set(['not-doable', 'needs-decision']);

/** A finished run's badge (#564 Outcome rules); `null` while it runs. */
export function outcomeOf(
  run: Pick<WorkflowBoardRun, 'status' | 'result_status'>,
): { label: string; tone: Tone } | null {
  const { status, result_status: word } = run;
  if (status == null) return null;
  if (status === 'killed') return { label: t('Stopped'), tone: 'neutral' };
  if (status !== 'completed') return { label: t('Failed'), tone: 'danger' };
  if (!word) return { label: t('Done'), tone: 'ok' };
  // The workflow's own word, not translated.
  const text = word.replaceAll('-', ' ');
  const tone: Tone = OK.has(word)
    ? 'ok'
    : word === 'blocked' || word === 'failed' || word.endsWith('-failed')
      ? 'danger'
      : WARN.has(word)
        ? 'warn'
        : 'neutral';
  return { label: text.charAt(0).toUpperCase() + text.slice(1), tone };
}

/** Finished rows shown before "n more". */
export const FINISHED_SHOWN = 8;

export type Station = 'passed' | 'current' | 'ahead';

/** A run's track (#577): solid up to its phase, its state at it, dashed after. Undeclared phases come after the declared ones in `phases`, so they are stations like any other. */
export function stations(
  run: Pick<WorkflowBoardRun, 'phase'>,
  phases: readonly WorkflowBoardPhase[],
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
