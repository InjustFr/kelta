// The six states (DIRECTION #570 §7, #651): the one place their rules live. Every surface calls stateOf / stateOfRun.
import type { OutsideSession, SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { msg, t } from '$lib/i18n/index.svelte';
import type { LampLevel } from '$lib/stores/reducers';
import { ICON_FOR, type IconName } from '$lib/ui/icons';

export type RunState = 'needs' | 'turn' | 'working' | 'stalled' | 'failed' | 'finished';

/** Working with no output (session) or activity (run) for this long is Stalled. */
export const STALL_MS = 10 * 60_000;
/** Finished this long ago leaves the default lists; the palette still finds it. */
export const FINISHED_LIST_MS = 24 * 60 * 60_000;

/** English words, kept as data: translate with t(STATE_WORD[s]) at render. */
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

/** The mark colour (`--k-state-<mark>`, StateIcon's class): amber only for Needs you and Your turn, red only for Failed (#644). */
export const STATE_MARK = {
  needs: 'needs',
  turn: 'needs',
  working: 'working',
  stalled: 'idle',
  failed: 'failed',
  finished: 'done',
} as const satisfies Record<RunState, string>;

/** A phase or CI lamp level (views/work/phase.ts `Lamp`, reducers `LampLevel`) as its state icon; `none` draws nothing. */
export const LAMP_STATE: Record<LampLevel, RunState | null> = {
  none: null,
  activity: 'working',
  parked: null,
  done: 'finished',
  working: 'working',
  error: 'failed',
  needs_input: 'needs',
};

/** Hosted Claudes (claude.host, #347) need no branch: their wrapper relays status and exit code. */
export function stateOf(s: SessionInfo, now = Date.now()): RunState {
  const asks = s.status === 'needs_input' || s.claude?.question != null;
  // The user stopped it (#654): an exit code after Ctrl+C is not a failure, but a later prompt still shows.
  if (s.stopped && !asks) return 'finished';
  if (s.exit_code) return 'failed'; // set on exit only: null or 0 is a clean end
  // Shells, editors and tools have no Claude state; a dormant or exited Claude waits for nothing.
  if (s.kind.type !== 'claude' || s.lifecycle !== 'live') return 'finished';
  if (asks) return 'needs';
  if (s.status === 'error') return 'failed';
  if (s.status === 'starting' || s.status === 'working') {
    return s.last_output_ms != null && now - s.last_output_ms >= STALL_MS ? 'stalled' : 'working';
  }
  // Its turn ended or it waits for its first prompt: seen or not, until a prompt (#651).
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

/** Busy: Working, Needs you or Stalled. The sidebar's Workflows badge and the Workflows list count by it. */
export const isRunning = (s: RunState): boolean => s === 'working' || s === 'needs' || s === 'stalled';

/** A decision waiting on you: Needs you or Your turn. */
export const isDecision = (s: RunState): boolean => s === 'needs' || s === 'turn';

/** A Claude session Kelta did not start (#345): no seen flag and no tab. */
export function stateOfOutside(o: Pick<OutsideSession, 'status'>): RunState {
  if (o.status === 'needs_input') return 'needs';
  if (o.status === 'error') return 'failed';
  if (o.status === 'starting' || o.status === 'working') return 'working';
  if (o.status === 'waiting_user' || o.status === 'done' || o.status === 'running') return 'turn';
  return 'finished';
}

/** A running run with no activity for STALL_MS. */
export function isStalled(
  run: Pick<WorkflowBoardRun, 'status' | 'last_activity_ms'>,
  now = Date.now(),
): boolean {
  return run.status == null && now - run.last_activity_ms >= STALL_MS;
}

/** The Claude session Kelta spawned to host the run, none when other live runs share its uuid: they are subagents of that session, whose messages are not theirs. A session that merely launched the run is not it (#925). */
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
  // First: a run waiting on you is quiet, not stalled.
  if (run.status == null && session && stateOf(session, now) === 'needs') return 'needs';
  if (run.status == null) return isStalled(run, now) ? 'stalled' : 'working';
  if (run.status !== 'completed') return run.status === 'killed' ? 'finished' : 'failed';
  if (run.outcome === 'failed') return 'failed';
  return run.outcome === 'needs_you' ? 'turn' : 'finished';
}

/** Why a session is Failed or Stopped: the user's stop, its exit code, else the error preview. */
export function reasonOf(s: Pick<SessionInfo, 'exit_code' | 'status' | 'claude' | 'stopped'>): string | null {
  if (s.stopped) return t('Stopped');
  if (s.exit_code) return t('Exit code {code}.', { code: s.exit_code });
  if (s.status === 'error') return s.claude?.preview ?? t('Error');
  return null;
}

export const sentence = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** Why a run is Failed ("Code: error line") or Stopped, never its state word; `null` while running or when it did not fail. */
export function reasonOfRun(
  run: Pick<WorkflowBoardRun, 'status' | 'outcome' | 'phase' | 'error'>,
): string | null {
  if (run.status === 'killed') return t('Stopped');
  if (run.status == null || run.outcome !== 'failed') return null;
  const error = run.error ?? null;
  return error ? `${run.phase}: ${error}` : t('at {phase}', { phase: run.phase });
}
