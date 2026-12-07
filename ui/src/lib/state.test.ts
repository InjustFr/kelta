import { describe, expect, it } from 'vitest';

import type { SessionInfo, WorkflowBoardRun } from '$lib/gen';
import { sessionInfo } from '$lib/gen/fixtures';

import {
  DONE_WINDOW_MS,
  isRunning,
  isStalled,
  STALL_MS,
  STATE_ICON,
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
  ticket_key: null,
  ticket_number: null,
  title: null,
  project: null,
  project_id: null,
  ticket: null,
  review: null,
  ...over,
});

describe('stateOfOutside', () => {
  it.each<[SessionInfo['status'], RunState]>([
    ['needs_input', 'needs'],
    ['error', 'failed'],
    ['starting', 'working'],
    ['working', 'working'],
    ['done', 'idle'],
    ['waiting_user', 'idle'],
    ['unknown', 'idle'],
  ])('%s is %s', (status, expected) => {
    expect(stateOfOutside({ status })).toBe(expected);
  });
});

describe('stateOf', () => {
  it.each<[string, Partial<SessionInfo>, RunState]>([
    ['starting', { status: 'starting' }, 'working'],
    ['working', { status: 'working' }, 'working'],
    ['needs_input', { status: 'needs_input' }, 'needs'],
    [
      'open MCP question',
      {
        status: 'waiting_user',
        claude: { ...claude, question: { question: 'Ship?', options: ['yes', 'no'], body_html: null } },
      },
      'needs',
    ],
    ['error', { status: 'error' }, 'failed'],
    ['exited non-zero', { lifecycle: 'exited', status: 'exited', exit_code: 1 }, 'failed'],
    ['exited 0', { lifecycle: 'exited', status: 'exited', exit_code: 0 }, 'idle'],
    ['unseen waiting_user', { status: 'waiting_user', seen: false }, 'done'],
    ['unseen done', { status: 'done', seen: false }, 'done'],
    ['unseen attention done', { status: 'running', attention: 'done', seen: false }, 'done'],
    ['seen waiting_user', { status: 'waiting_user', seen: true }, 'idle'],
    ['dormant', { lifecycle: 'dormant', status: 'done', seen: false }, 'idle'],
    ['unknown', { status: 'unknown' }, 'idle'],
    ['running', { status: 'running' }, 'idle'],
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
    ['terminal host working', { status: 'working', claude: { ...claude, host: 'terminal' } }, 'working'],
    ['shell working', { kind: { type: 'shell' }, claude: null, status: 'working' }, 'idle'],
    ['shell exit 1', { kind: { type: 'shell' }, claude: null, exit_code: 1 }, 'failed'],
    ['editor exit 0', { kind: { type: 'editor', adapter: 'nvim' }, claude: null, exit_code: 0 }, 'idle'],
    ['tool exit null', { kind: { type: 'tool', tool_id: 'lazygit' }, claude: null }, 'idle'],
  ])('%s -> %s', (_name, over, expected) => {
    expect(stateOf(s(over))).toBe(expected);
  });
});

describe('stateOfRun', () => {
  const NOW = 1_800_000_000_000;
  const uuid = claude.session_uuid;
  const needing = s({ status: 'needs_input', claude: { ...claude, session_uuid: uuid } });
  const waiting = (seen: boolean) =>
    s({ status: 'waiting_user', seen, claude: { ...claude, session_uuid: uuid } });
  const ended = (ago: number, over: Partial<WorkflowBoardRun> = {}) =>
    run({ status: 'completed', session_uuid: uuid, ended_at_ms: NOW - ago, ...over });

  it('running with recent activity is working, not stalled', () => {
    const r = run({ last_activity_ms: NOW - 60_000 });
    expect(stateOfRun(r, [], NOW)).toBe('working');
    expect(isStalled(r, NOW)).toBe(false);
  });

  it('running with no activity for 10 min is failed and stalled', () => {
    const r = run({ last_activity_ms: NOW - STALL_MS });
    expect(stateOfRun(r, [], NOW)).toBe('failed');
    expect(isStalled(r, NOW)).toBe(true);
  });

  it('a finished run is never stalled', () => {
    expect(isStalled(run({ status: 'completed', last_activity_ms: 0 }), NOW)).toBe(false);
  });

  it('its Kelta session needing you wins over stalled and completed', () => {
    const stalled = run({ session_uuid: uuid, last_activity_ms: NOW - STALL_MS });
    expect(stateOfRun(stalled, [needing], NOW)).toBe('needs');
    expect(stateOfRun(ended(1000), [needing], NOW)).toBe('needs');
  });

  it('completed: not opened (no session or unseen) and within 2 h is done', () => {
    expect(stateOfRun(ended(3_600_000), [], NOW)).toBe('done');
    expect(stateOfRun(ended(3_600_000), [waiting(false)], NOW)).toBe('done');
  });

  it('completed: opened is idle', () => {
    expect(stateOfRun(ended(3_600_000), [waiting(true)], NOW)).toBe('idle');
  });

  it('completed: older than 2 h is idle', () => {
    expect(stateOfRun(ended(DONE_WINDOW_MS), [], NOW)).toBe('idle');
  });

  it('completed without ended_at_ms falls back to the last activity', () => {
    const r = run({ status: 'completed', ended_at_ms: null, last_activity_ms: NOW - 60_000 });
    expect(stateOfRun(r, [], NOW)).toBe('done');
  });

  it.each(['failed', 'killed'])('final status %s is failed', (status) => {
    expect(stateOfRun(run({ status }), [], NOW)).toBe('failed');
  });
});

it('maps each state to its icon and word', () => {
  expect(STATE_ICON).toEqual({
    working: 'circle-dot',
    needs: 'message-circle-question-mark',
    done: 'circle-check',
    failed: 'circle-x',
    idle: 'circle',
  });
  expect(STATE_WORD.needs).toBe('Needs you');
});

it('isRunning: Working and Needs you only', () => {
  const states: RunState[] = ['working', 'needs', 'done', 'failed', 'idle'];
  expect(states.filter(isRunning)).toEqual(['working', 'needs']);
});
