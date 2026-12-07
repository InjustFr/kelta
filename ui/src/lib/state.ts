// The five states (DIRECTION #570 §7): the one place their rules live. Every surface calls stateOf / stateOfRun.
import type { OutsideSession, SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { msg } from '$lib/i18n/index.svelte';
import type { LampLevel } from '$lib/stores/reducers';
import { ICON_FOR, type IconName } from '$lib/ui/icons';

export type RunState = 'working' | 'needs' | 'done' | 'failed' | 'idle';

/** A running workflow with no activity for this long is Failed, "Stalled" on its second line. */
export const STALL_MS = 10 * 60_000;
/** A completed run reads Done for this long after it ends, then Idle. */
export const DONE_WINDOW_MS = 2 * 60 * 60_000;

/** English words, kept as data: translate with t(STATE_WORD[s]) at render. */
export const STATE_WORD: Record<RunState, string> = {
  working: msg('Working'),
  needs: msg('Needs you'),
  done: msg('Done'),
  failed: msg('Failed'),
  idle: msg('Idle'),
};

export const STATE_ICON = {
  working: ICON_FOR.working,
  needs: ICON_FOR.needs,
  done: ICON_FOR.done,
  failed: ICON_FOR.failed,
  idle: ICON_FOR.idle,
} satisfies Record<RunState, IconName>;

/** A phase or CI lamp level (views/work/phase.ts `Lamp`, reducers `LampLevel`) as its state icon; `none` draws nothing. */
export const LAMP_STATE: Record<LampLevel, RunState | null> = {
  none: null,
  activity: 'idle',
  parked: 'idle',
  done: 'done',
  working: 'working',
  error: 'failed',
  needs_input: 'needs',
};

/** Hosted Claudes (claude.host, #347) need no branch: their wrapper relays status and exit code. */
export function stateOf(s: SessionInfo): RunState {
  if (s.exit_code) return 'failed'; // set on exit only: null or 0 is a clean end
  // Shells, editors and tools have no Claude state; a dormant or exited Claude waits for nothing.
  if (s.kind.type !== 'claude' || s.lifecycle !== 'live') return 'idle';
  if (s.status === 'needs_input' || s.claude?.question != null) return 'needs';
  if (s.status === 'error') return 'failed';
  if (s.status === 'starting' || s.status === 'working') return 'working';
  const ended = s.status === 'waiting_user' || s.status === 'done' || s.attention === 'done';
  return ended && !s.seen ? 'done' : 'idle';
}

/** Running: Working or Needs you. The sidebar's Workflows badge and the Workflows list count by it. */
export const isRunning = (s: RunState): boolean => s === 'working' || s === 'needs';

/** A Claude session Kelta did not start (#345): no seen flag and no tab, so an ended turn is Idle, never Done. */
export function stateOfOutside(o: Pick<OutsideSession, 'status'>): RunState {
  if (o.status === 'needs_input') return 'needs';
  if (o.status === 'error') return 'failed';
  if (o.status === 'starting' || o.status === 'working') return 'working';
  return 'idle';
}

/** A running run with no activity for STALL_MS. */
export function isStalled(
  run: Pick<WorkflowBoardRun, 'status' | 'last_activity_ms'>,
  now = Date.now(),
): boolean {
  return run.status == null && now - run.last_activity_ms >= STALL_MS;
}

export function stateOfRun(
  run: WorkflowBoardRun,
  sessions: readonly SessionInfo[],
  now = Date.now(),
): RunState {
  const session = sessions.find((s) => s.claude?.session_uuid === run.session_uuid);
  // First: a run waiting on you is quiet, not stalled.
  if (session && stateOf(session) === 'needs') return 'needs';
  if (run.status == null) return isStalled(run, now) ? 'failed' : 'working';
  if (run.status !== 'completed') return 'failed';
  // A run has no "opened" field: it counts as opened once its Kelta session is seen; with none it never is.
  const opened = session?.seen ?? false;
  return !opened && now - (run.ended_at_ms ?? run.last_activity_ms) < DONE_WINDOW_MS ? 'done' : 'idle';
}
