import { describe, expect, it } from 'vitest';

import type { OutsideSession, ProjectInfo, SessionInfo, WorkflowRecentRun } from '$lib/gen';
import { projectInfo, sessionInfo } from '$lib/gen/fixtures';
import { stateOf } from '$lib/state';

import {
  filterRows,
  groupRows,
  listedSessions,
  projectOfCwd,
  runTrack,
  stateCounts,
  type OverviewRow,
} from './overview';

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

const proj = (id: string, name: string, open = true): ProjectInfo => ({
  ...projectInfo,
  id,
  name,
  open,
  repos: [{ ...projectInfo.repos[0]!, path: `/code/${id}` }],
});
const shop = proj('shop', 'Shop');
const billing = proj('billing', 'Billing');
const ops = proj('ops', 'Ops');
const projects = [shop, billing, ops];

const rowOf = (x: SessionInfo, at: number): OverviewRow => ({
  id: x.id,
  state: stateOf(x),
  title: x.name,
  key: null,
  project: projects.find((p) => p.id === x.project_id) ?? null,
  at,
  session: x,
  outside: null,
  run: null,
});

// 12 Claude sessions of 3 projects, every state: [session, entered its state at].
const fixture: [SessionInfo, number][] = [
  [s({ id: 'n1', project_id: 'shop', name: 'a', status: 'needs_input' }), 300],
  [s({ id: 'n2', project_id: 'billing', name: 'b', status: 'needs_input' }), 100],
  [s({ id: 'n3', project_id: 'ops', name: 'c', exit_code: 1 }), 50],
  [s({ id: 'n4', project_id: 'shop', name: 'd', status: 'error' }), 20],
  [s({ id: 'n5', project_id: 'billing', name: 'e', status: 'done', seen: false }), 10],
  [s({ id: 'n6', project_id: 'ops', name: 'f', status: 'done', seen: false }), 30],
  [s({ id: 'n7', project_id: 'shop', name: 'g', status: 'done', seen: false }), 20],
  [s({ id: 'n8', project_id: 'billing', name: 'h', status: 'working' }), 5],
  [s({ id: 'n9', project_id: 'ops', name: 'i', status: 'starting' }), 1],
  [s({ id: 'n10', project_id: 'shop', name: 'j', status: 'working' }), 3],
  [s({ id: 'n11', project_id: 'billing', name: 'k', status: 'waiting_user', seen: true }), 7],
  [s({ id: 'n12', project_id: 'ops', name: 'l', lifecycle: 'dormant' }), 9],
];
const rows = fixture.map(([x, at]) => rowOf(x, at));
const ids = (g: ReturnType<typeof groupRows>) => g.map((x) => [x.state, x.rows.map((r) => r.id)]);

describe('Overview rows', () => {
  it('groups 12 sessions of 3 projects in the order Needs you, Failed, Done, Working, Idle', () => {
    expect(ids(groupRows(rows))).toEqual([
      ['needs', ['n2', 'n1']],
      ['failed', ['n4', 'n3']],
      ['done', ['n6', 'n7', 'n5']],
      ['working', ['n9', 'n10', 'n8']],
      ['idle', ['n12', 'n11']],
    ]);
  });

  it('an empty group is not drawn', () => {
    const states = groupRows(rows.filter((r) => r.state !== 'failed')).map((g) => g.state);
    expect(states).toEqual(['needs', 'done', 'working', 'idle']);
  });

  it('ties keep a stable order: title, then id', () => {
    const tie = [
      { ...rows[0]!, id: 'z', title: 'b', at: 1 },
      { ...rows[0]!, id: 'y', title: 'b', at: 1 },
      { ...rows[0]!, id: 'x', title: 'a', at: 1 },
    ];
    expect(groupRows(tie)[0]!.rows.map((r) => r.id)).toEqual(['x', 'y', 'z']);
  });

  it('lists Claude sessions of open projects only', () => {
    const shell = s({ id: 'sh', kind: { type: 'shell' } });
    const closed = s({ id: 'cl', project_id: 'ops' });
    const listed = listedSessions([shell, closed, base], (id) => id !== 'ops');
    expect(listed.map((x) => x.id)).toEqual([base.id]);
  });

  it('stateCounts adds outside sessions to the Kelta ones', () => {
    const o: OutsideSession = {
      id: 'u1',
      cwd: null,
      title: 'x',
      status: 'needs_input',
      pid: 1,
      branch: null,
      ticket: null,
      preview: null,
      updated_at: '2026-01-01T00:00:00Z',
    };
    expect(
      stateCounts(
        fixture.map(([x]) => x),
        [o],
        [],
        () => true,
      ),
    ).toEqual({ needs: 3, failed: 2, done: 3, working: 3, idle: 2 });
  });

  const recent = (over: Partial<WorkflowRecentRun>): WorkflowRecentRun => ({
    workflow: 'ticket-pass',
    phases: [],
    run_id: 'wf_e40221e5',
    session_uuid: 'no-such-session',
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

  it('stateCounts counts workflow runs by stateOfRun', () => {
    const runs = [recent({ last_activity_ms: Date.now() }), recent({ status: 'failed', ended_at_ms: 1 })];
    expect(stateCounts([], [], runs, () => true)).toEqual({
      needs: 0,
      failed: 1,
      done: 0,
      working: 1,
      idle: 0,
    });
  });

  it('stateCounts counts a blocked session once, however many runs wait on it', () => {
    const blocked = s({ id: 'b1', project_id: 'shop', status: 'needs_input' });
    const uuid = blocked.claude!.session_uuid;
    const runs = [
      recent({ session_uuid: uuid, run_id: 'wf_1' }),
      recent({ session_uuid: uuid, run_id: 'wf_2' }),
    ];
    expect(stateCounts([blocked], [], runs, () => true).needs).toBe(1);
    // Its project is closed: the session row is not listed, so a run still counts.
    expect(stateCounts([blocked], [], runs, () => false).needs).toBe(2);
  });

  it('runTrack: stations up to the phase, a phase outside meta.phases last', () => {
    expect(runTrack({ phase: 'Code', phases: ['Spec', 'Code', 'PR'] })).toEqual([
      'passed',
      'current',
      'ahead',
    ]);
    expect(runTrack({ phase: 'Other', phases: ['Spec'] })).toEqual(['passed', 'current']);
  });

  it('filterRows matches key, title and project name, case-insensitive, and narrows to a project', () => {
    const keyed = [{ ...rows[0]!, key: 'SHOP-7', title: 'Fix Checkout' }, rows[1]!];
    expect(filterRows(keyed, 'shop-7', null)).toEqual([keyed[0]]);
    expect(filterRows(keyed, 'checkout', null)).toEqual([keyed[0]]);
    expect(filterRows(keyed, 'BILLING', null)).toEqual([keyed[1]]);
    expect(filterRows(keyed, '', 'billing')).toEqual([keyed[1]]);
    expect(filterRows(keyed, 'checkout', 'billing')).toEqual([]);
  });

  it('projectOfCwd matches a repo path or a path below it, not a sibling prefix', () => {
    expect(projectOfCwd(projects, '/code/shop/src')).toBe(shop);
    expect(projectOfCwd(projects, '/code/shop2')).toBeNull();
    expect(projectOfCwd(projects, null)).toBeNull();
  });
});
