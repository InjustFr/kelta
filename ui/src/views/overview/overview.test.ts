import { describe, expect, it } from 'vitest';

import type { ProjectInfo, SessionInfo } from '$lib/gen';
import { projectInfo, sessionInfo } from '$lib/gen/fixtures';
import { FINISHED_LIST_MS, stateOf } from '$lib/state';

import { filterRows, groupRows, listedSessions, projectOfCwd, runTrack, type OverviewRow } from './overview';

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
  it('groups 12 sessions of 3 projects in the order Needs you, Your turn, Failed, Working, Finished', () => {
    expect(ids(groupRows(rows))).toEqual([
      ['needs', ['n2', 'n1']],
      ['turn', ['n11', 'n5', 'n7', 'n6']],
      ['failed', ['n4', 'n3']],
      ['working', ['n9', 'n10', 'n8']],
      ['finished', ['n12']],
    ]);
  });

  it('an empty group is not drawn', () => {
    const states = groupRows(rows.filter((r) => r.state !== 'failed')).map((g) => g.state);
    expect(states).toEqual(['needs', 'turn', 'working', 'finished']);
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

  it('drops a Finished session 24 h after its last output, not a Failed one', () => {
    const NOW = 1_800_000_000_000;
    const old = NOW - FINISHED_LIST_MS - 1;
    const done = (id: string, last_output_ms: number, exit_code = 0) =>
      s({ id, lifecycle: 'exited', status: 'exited', exit_code, last_output_ms });
    const listed = listedSessions(
      [done('old', old), done('recent', NOW - 60_000), done('failed', old, 1)],
      () => true,
      NOW,
    );
    expect(listed.map((x) => x.id)).toEqual(['recent', 'failed']);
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
