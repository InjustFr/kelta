import type { OutsideSession, SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { msg, t } from '$lib/i18n/index.svelte';
import type { LampLevel } from '$lib/stores/reducers';
import { ICON_FOR, type IconName } from '$lib/ui/icons';

export type RunState = 'needs' | 'turn' | 'working' | 'stalled' | 'failed' | 'finished';

export const STALL_MS = 10 * 60_000;
export const FINISHED_LIST_MS = 24 * 60 * 60_000;

export const STATE_WORD: Record<RunState, string> = {
  needs: msg('Needs you'),
  turn: msg('Your turn'),
  working: msg('Working'),
  stalled: msg('Stalled'),
  failed: msg('Failed'),
  finished: msg('Finished'),
};

export const STATE_ICON = {
  needs: ICON_FOR.needs,
  turn: ICON_FOR.turn,
  working: ICON_FOR.working,
  stalled: ICON_FOR.stalled,
  failed: ICON_FOR.failed,
  finished: ICON_FOR.finished,
} satisfies Record<RunState, IconName>;

export const STATE_MARK = {
  needs: 'needs',
  turn: 'needs',
  working: 'working',
  stalled: 'idle',
  failed: 'failed',
  finished: 'done',
} as const satisfies Record<RunState, string>;

export const LAMP_STATE: Record<LampLevel, RunState | null> = {
  none: null,
  activity: 'working',
  parked: null,
  done: 'finished',
  working: 'working',
  error: 'failed',
  needs_input: 'needs',
};

export function stateOf(s: SessionInfo, now = Date.now()): RunState {
  const asks = s.status === 'needs_input' || s.claude?.question != null;
  if (s.stopped && !asks) return 'finished';
  if (s.exit_code) return 'failed';
  if (s.kind.type !== 'claude' || s.lifecycle !== 'live') return 'finished';
  if (asks) return 'needs';
  if (s.status === 'error') return 'failed';
  if (s.status === 'starting' || s.status === 'working') {
    return s.last_output_ms != null && now - s.last_output_ms >= STALL_MS ? 'stalled' : 'working';
  }
  if (
    s.status === 'waiting_user' ||
    s.status === 'done' ||
    s.status === 'running' ||
    s.attention === 'done'
  ) {
    return 'turn';
  }
  return 'finished';
}

export function stateOfOutside(o: Pick<OutsideSession, 'status'>): RunState {
  if (o.status === 'needs_input') return 'needs';
  if (o.status === 'error') return 'failed';
  if (o.status === 'starting' || o.status === 'working') return 'working';
  if (o.status === 'waiting_user' || o.status === 'done' || o.status === 'running') return 'turn';
  return 'finished';
}

export function isStalled(
  run: Pick<WorkflowBoardRun, 'status' | 'last_activity_ms'>,
  now = Date.now(),
): boolean {
  return run.status == null && now - run.last_activity_ms >= STALL_MS;
}

export function ownSessionOf(
  run: Pick<WorkflowBoardRun, 'run_id' | 'session_uuid' | 'status'>,
  runs: readonly Pick<WorkflowBoardRun, 'run_id' | 'session_uuid' | 'status'>[],
  sessions: readonly SessionInfo[],
): SessionInfo | null {
  if (
    run.status == null &&
    runs.some((r) => r.run_id !== run.run_id && r.status == null && r.session_uuid === run.session_uuid)
  ) {
    return null;
  }
  return sessions.find((s) => s.hosts_run && s.claude?.session_uuid === run.session_uuid) ?? null;
}

export function stateOfRun(
  run: WorkflowBoardRun,
  sessions: readonly SessionInfo[],
  now = Date.now(),
  runs: readonly WorkflowBoardRun[] = [],
): RunState {
  const session = ownSessionOf(run, runs, sessions);
  if (run.status == null && session && stateOf(session, now) === 'needs') return 'needs';
  if (run.status == null) return isStalled(run, now) ? 'stalled' : 'working';
  if (run.status !== 'completed') return run.status === 'killed' ? 'finished' : 'failed';
  if (run.outcome === 'failed') return 'failed';
  return run.outcome === 'needs_you' ? 'turn' : 'finished';
}

export function reasonOf(s: Pick<SessionInfo, 'exit_code' | 'status' | 'claude' | 'stopped'>): string | null {
  if (s.stopped) return t('Stopped');
  if (s.exit_code) return t('Exit code {code}.', { code: s.exit_code });
  if (s.status === 'error') return s.claude?.preview ?? t('Error');
  return null;
}

export const sentence = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1);

export function reasonOfRun(
  run: Pick<WorkflowBoardRun, 'status' | 'outcome' | 'phase' | 'error'>,
): string | null {
  if (run.status === 'killed') return t('Stopped');
  if (run.status == null || run.outcome !== 'failed') return null;
  const error = run.error ?? null;
  return error ? `${run.phase}: ${error}` : t('at {phase}', { phase: run.phase });
}
