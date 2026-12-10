import { describe, expect, it } from 'vitest';

import type { SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { sessionInfo } from '$lib/gen/fixtures';

import {
  isDecision,
  isRunning,
  isStalled,
  reasonOf,
  reasonOfRun,
  STALL_MS,
  STATE_ICON,
  STATE_MARK,
  STATE_WORD,
  stateOf,
  stateOfOutside,
  stateOfRun,
  type RunState,
} from './state';

const base: SessionInfo = {
  ...sessionInfo,
  status: 'running',
  attention: 'none',
  seen: true,
  lifecycle: 'live',
  exit_code: null,
  claude: { ...sessionInfo.claude!, question: null },
};
const s = (over: Partial<SessionInfo>): SessionInfo => ({ ...base, ...over });
const claude = base.claude!;

const run = (over: Partial<WorkflowBoardRun>): WorkflowBoardRun => ({
  run_id: 'wf_e40221e5',
  session_uuid: 's',
  phase: 'Code',
  agent: null,
  started_at_ms: 0,
  last_activity_ms: 0,
  ended_at_ms: null,
  duration_ms: null,
  status: null,
  result_status: null,
  error: null,
  ticket_key: null,
  ticket_number: null,
  title: null,
  project: null,
  project_id: null,
  ticket: null,
  review: null,
  ...over,
});

const NOW = 1_800_000_000_000;

describe('stateOfOutside', () => {
  it.each<[SessionInfo['status'], RunState]>([
    ['needs_input', 'needs'],
    ['error', 'failed'],
    ['starting', 'working'],
    ['working', 'working'],
    ['done', 'turn'],
    ['waiting_user', 'turn'],
    ['unknown', 'finished'],
  ])('%s is %s', (status, expected) => {
    expect(stateOfOutside({ status })).toBe(expected);
  });
});

describe('stateOf', () => {
  const q = { question: 'Ship?', options: ['yes', 'no'], body_html: null };
  it.each<[string, Partial<SessionInfo>, RunState]>([
    ['starting', { status: 'starting' }, 'working'],
    ['working, no output stamp', { status: 'working' }, 'working'],
    ['output 1 min ago', { status: 'working', last_output_ms: NOW - 60_000 }, 'working'],
    ['silent for STALL_MS', { status: 'working', last_output_ms: NOW - STALL_MS }, 'stalled'],
    ['needs_input', { status: 'needs_input' }, 'needs'],
    ['open MCP question', { status: 'waiting_user', claude: { ...claude, question: q } }, 'needs'],
    ['error', { status: 'error' }, 'failed'],
    ['stopped, waiting', { status: 'waiting_user', stopped: true }, 'finished'],
    [
      'stopped, then exited 130',
      { lifecycle: 'exited', status: 'exited', exit_code: 130, stopped: true },
      'finished',
    ],
    ['exited non-zero', { lifecycle: 'exited', status: 'exited', exit_code: 1 }, 'failed'],
    ['exited 0', { lifecycle: 'exited', status: 'exited', exit_code: 0 }, 'finished'],
    ['unseen waiting_user', { status: 'waiting_user', seen: false }, 'turn'],
    ['seen waiting_user (focusing does not clear it)', { status: 'waiting_user', seen: true }, 'turn'],
    ['done', { status: 'done', seen: false }, 'turn'],
    ['attention done', { status: 'running', attention: 'done', seen: false }, 'turn'],
    ['running (first prompt)', { status: 'running' }, 'turn'],
    ['dormant', { lifecycle: 'dormant', status: 'done', seen: false }, 'finished'],
    ['unknown', { status: 'unknown' }, 'finished'],
    [
      'terminal host needs input',
      { status: 'needs_input', claude: { ...claude, host: 'terminal' } },
      'needs',
    ],
    [
      'multiplexer host exited 2',
      { lifecycle: 'exited', exit_code: 2, claude: { ...claude, host: 'multiplexer' } },
      'failed',
    ],
    ['shell working', { kind: { type: 'shell' }, claude: null, status: 'working' }, 'finished'],
    ['shell exit 1', { kind: { type: 'shell' }, claude: null, exit_code: 1 }, 'failed'],
    ['editor exit 0', { kind: { type: 'editor', adapter: 'nvim' }, claude: null, exit_code: 0 }, 'finished'],
    ['tool exit null', { kind: { type: 'tool', tool_id: 'lazygit' }, claude: null }, 'finished'],
  ])('%s -> %s', (_name, over, expected) => {
    expect(stateOf(s(over), NOW)).toBe(expected);
  });
});

describe('reasonOf', () => {
  it('a non-zero exit reads "Exit code N."', () => {
    expect(reasonOf(s({ lifecycle: 'exited', exit_code: 1 }))).toBe('Exit code 1.');
  });
  it('an error without an exit code reads its preview', () => {
    expect(reasonOf(s({ status: 'error', claude: { ...claude, preview: 'API error' } }))).toBe('API error');
  });
  it('a stopped session reads Stopped', () =>
    expect(reasonOf(s({ status: 'waiting_user', stopped: true }))).toBe('Stopped'));
  it('no reason otherwise', () => {
    expect(reasonOf(s({ status: 'working' }))).toBeNull();
  });
});

describe('stateOfRun', () => {
  const uuid = claude.session_uuid;
  const needing = s({ status: 'needs_input', claude: { ...claude, session_uuid: uuid } });
  const ended = (over: Partial<WorkflowBoardRun> = {}) =>
    run({ status: 'completed', session_uuid: uuid, ended_at_ms: NOW - 1000, ...over });

  it('running with recent activity is working, not stalled', () => {
    const r = run({ last_activity_ms: NOW - 60_000 });
    expect(stateOfRun(r, [], NOW)).toBe('working');
    expect(isStalled(r, NOW)).toBe(false);
  });

  it('running with no activity for 10 min is stalled', () => {
    const r = run({ last_activity_ms: NOW - STALL_MS });
    expect(stateOfRun(r, [], NOW)).toBe('stalled');
    expect(isStalled(r, NOW)).toBe(true);
  });

  it('a finished run is never stalled', () => {
    expect(isStalled(run({ status: 'completed', last_activity_ms: 0 }), NOW)).toBe(false);
  });

  it('its Kelta session needing you wins over stalled, but not over an ended run', () => {
    const stalled = run({ session_uuid: uuid, last_activity_ms: NOW - STALL_MS });
    expect(stateOfRun(stalled, [needing], NOW)).toBe('needs');
    expect(stateOfRun(ended(), [needing], NOW)).toBe('finished');
    expect(stateOfRun(ended({ status: 'failed' }), [needing], NOW)).toBe('failed');
  });

  it('completed is finished with no reason', () => {
    expect(stateOfRun(ended(), [], NOW)).toBe('finished');
    expect(reasonOfRun(ended())).toBeNull();
  });

  it.each([
    ['merged', 'finished', null],
    ['no-ticket', 'finished', null],
    ['no-project', 'finished', null],
    ['deploy-only', 'finished', null],
    ['planned', 'finished', null],
    [null, 'finished', null],
    ['blocked', 'failed', 'blocked'],
    ['merge-failed', 'failed', 'at merge'],
    ['failed', 'failed', 'at Code'],
    ['not-doable', 'turn', null],
    ['needs-decision', 'turn', null],
  ])('a completed run with result %s is %s (#707)', (result, state, reason) => {
    const r = ended({ result_status: result });
    expect(stateOfRun(r, [], NOW)).toBe(state);
    expect(reasonOfRun(r)).toBe(reason);
  });

  it('killed is finished, Stopped', () => {
    const r = run({ status: 'killed' });
    expect(stateOfRun(r, [], NOW)).toBe('finished');
    expect(reasonOfRun(r)).toBe('Stopped');
  });

  it('failed carries its phase and error line', () => {
    const r = run({ status: 'failed', phase: 'Code', error: '2 tests failed' });
    expect(stateOfRun(r, [], NOW)).toBe('failed');
    expect(reasonOfRun(r)).toBe('Code: 2 tests failed');
    expect(reasonOfRun(run({ status: 'failed', phase: 'Code' }))).toBe('at Code');
  });

  it('a completed merge failure or block names its error', () => {
    expect(reasonOfRun(ended({ result_status: 'merge-failed', error: 'conflict in a.rs' }))).toBe(
      'at merge: conflict in a.rs',
    );
    expect(reasonOfRun(ended({ result_status: 'blocked', error: 'CI' }))).toBe('blocked by CI');
  });

  it('no reason starts with its own state word (#754)', () => {
    for (const status of [null, 'completed', 'failed', 'killed'])
      for (const result_status of ['merged', 'blocked', 'merge-failed', 'failed', 'not-doable', null])
        for (const error of [null, 'Failed to push']) {
          const r = run({ status, result_status, error, phase: 'Code' });
          const word = STATE_WORD[stateOfRun(r, [], NOW)].toLowerCase();
          expect(reasonOfRun(r)?.toLowerCase().startsWith(word) ?? false).toBe(false);
        }
    for (const over of [{ stopped: true }, { exit_code: 1 }, { status: 'error' as const }]) {
      const x = s({ ...over, claude: { ...claude, preview: null } });
      expect(reasonOf(x)?.toLowerCase().startsWith(STATE_WORD[stateOf(x, NOW)].toLowerCase())).toBe(false);
    }
  });

  it('running has no reason', () => {
    expect(reasonOfRun(run({}))).toBeNull();
  });
});

it('maps each state to its icon and word', () => {
  expect(STATE_ICON).toEqual({
    needs: 'message-circle-question-mark',
    turn: 'message-circle-reply',
    working: 'circle-dot',
    stalled: 'circle-pause',
    failed: 'circle-x',
    finished: 'circle-check',
  });
  expect(STATE_WORD.needs).toBe('Needs you');
  expect(STATE_WORD.turn).toBe('Your turn');
});

it('amber marks only Needs you and Your turn, red only Failed (#644)', () => {
  const marked = (m: string) =>
    Object.entries(STATE_MARK)
      .filter(([, v]) => v === m)
      .map(([k]) => k);
  expect(marked('needs')).toEqual(['needs', 'turn']);
  expect(marked('failed')).toEqual(['failed']);
});

it('isRunning: Working, Needs you and Stalled; isDecision: Needs you and Your turn', () => {
  const states: RunState[] = ['needs', 'turn', 'working', 'stalled', 'failed', 'finished'];
  expect(states.filter(isRunning)).toEqual(['needs', 'working', 'stalled']);
  expect(states.filter(isDecision)).toEqual(['needs', 'turn']);
});
