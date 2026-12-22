import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectInfo, SessionInfo, WorkItem, WorkflowRecentRun } from '$lib/gen';
import { projectInfo, sessionInfo, toolInfos } from '$lib/gen/fixtures';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { addTab, emptyLayout, makeTab, pane } from '$lib/layout';
import {
  layout,
  projects,
  reviews,
  sessions,
  settings,
  toasts,
  tools,
  ui,
  work,
  workflowRuns,
} from '$lib/stores';

import '../../shell/actions';
import { hud } from '../../shell/hud.svelte';
import { FINISHED_LIST_MS } from '$lib/state';
import { prOf } from '../work/live';
import { counts, detailOf, trackOf, wordOf } from './lanes';
import {
  canDrop,
  decisions,
  dropBlocked,
  dropped,
  dropRow,
  homeRows,
  isRunRow,
  kindOf,
  listedSessions,
  nextAttention,
  projectOfCwd,
  shownRows,
  tabOfRow,
  terminalRows,
  waitingOf,
} from './rows';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  layout.byProject = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
});

describe('nextAttention (⌘J)', () => {
  it('walks the decisions in queue order, opening its page, cycling', async () => {
    const queue = decisions();
    const n = queue.length;
    expect(n).toBeGreaterThan(0);
    await nextAttention();
    expect(hud.text).toMatch(new RegExp(`, 1 of ${n}$`));
    expect(ui.view).toBe('overview');
    expect(ui.page?.id).toBe(queue[0]!.id);
    await nextAttention(-1);
    expect(hud.text.endsWith(`, ${n} of ${n}`)).toBe(true);
  });

  it('lists a session and the run waiting on it once', async () => {
    const id = '0199a6b2-0000-7000-8000-000000000005';
    sessions.byId = Object.fromEntries(Object.entries(sessions.byId).filter(([k]) => k === id));
    workflowRuns.list = workflowRuns.list.filter((r) => r.session_uuid.endsWith('0005'));
    expect(workflowRuns.list.length).toBe(1);
    await nextAttention();
    expect(hud.text).toMatch(/^Needs you · .+, 1 of 1$/);
  });

  it('says so when nothing waits', async () => {
    sessions.byId = {};
    work.byId = {};
    workflowRuns.list = [];
    await nextAttention();
    expect(hud.text).toBe('nothing waiting');
  });
});

describe('a run a newer run of its ticket replaced (#891)', () => {
  const failed = () => workflowRuns.list.find((r) => r.status === 'failed')!;

  it('is not a row and not in the headline count, the newest of the ticket stays', () => {
    const was = counts(homeRows()).failed;
    const old = { ...failed(), run_id: 'wf_old', started_at_ms: failed().started_at_ms - 3_600_000 };
    workflowRuns.list = [...workflowRuns.list, old];
    const rows = homeRows();
    expect(rows.map((r) => r.id)).not.toContain('wf_old');
    expect(rows.map((r) => r.id)).toContain(failed().run_id);
    expect(counts(rows).failed).toBe(was);
    expect(homeRows(Date.now(), true).map((r) => r.id)).not.toContain('wf_old');
  });

  it('keeps a run of another workflow or project on the same number', () => {
    const f = failed();
    workflowRuns.list = [
      ...workflowRuns.list,
      { ...f, run_id: 'wf_w', workflow: 'other', started_at_ms: f.started_at_ms - 1 },
      { ...f, run_id: 'wf_p', project_id: 'api' as typeof f.project_id, started_at_ms: f.started_at_ms - 2 },
    ];
    const ids = homeRows().map((r) => r.id);
    expect(ids).toContain('wf_w');
    expect(ids).toContain('wf_p');
  });
});

describe('runs launched by one session (#913)', () => {
  it('none is that session: its question and last message are not theirs', () => {
    const orchestrator = Object.values(sessions.byId).find((x) => x.kind.type === 'claude' && x.claude)!;
    const uuid = orchestrator.claude!.session_uuid;
    sessions.byId = {
      ...sessions.byId,
      [orchestrator.id]: { ...orchestrator, status: 'needs_input' },
    };
    const base = workflowRuns.list.find((r) => r.status === 'failed')!;
    workflowRuns.list = ['wf_a', 'wf_b', 'wf_c'].map((run_id, i) => ({
      ...base,
      run_id,
      session_uuid: uuid,
      status: null,
      ticket_key: `T-${i}`,
      last_activity_ms: Date.now(),
    }));
    const rows = homeRows(Date.now(), true).filter((r) => r.id.startsWith('wf_'));
    expect(rows.map((r) => r.id)).toEqual(['wf_a', 'wf_b', 'wf_c']);
    expect(rows.every((r) => r.session === null && r.state === 'working')).toBe(true);
  });

  it('a lone run is its session', () => {
    const own = Object.values(sessions.byId).find((x) => x.kind.type === 'claude' && x.claude)!;
    const base = workflowRuns.list.find((r) => r.status === 'failed')!;
    workflowRuns.list = [
      { ...base, run_id: 'wf_solo', session_uuid: own.claude!.session_uuid, status: null },
    ];
    expect(homeRows(Date.now(), true).find((r) => r.id === 'wf_solo')!.session?.id).toBe(own.id);
  });
});

describe('the badge equals the decisions waiting (#651)', () => {
  it.each<[string, () => void]>([
    ['the mock as loaded', () => {}],
    [
      'every live Claude at its prompt',
      () => {
        sessions.byId = Object.fromEntries(
          Object.entries(sessions.byId).map(([k, x]) => [
            k,
            x.kind.type === 'claude' && x.lifecycle === 'live'
              ? { ...x, status: 'waiting_user' as const }
              : x,
          ]),
        );
      },
    ],
    [
      'nothing',
      () => {
        sessions.byId = {};
        workflowRuns.list = [];
      },
    ],
  ])('%s', async (_name, setup) => {
    setup();
    const rows = homeRows();
    const waiting = rows.filter((r) => kindOf(r));
    const queue = decisions(rows);
    expect(queue.length).toBe(waiting.length);
    const c = counts(rows);
    expect(queue.length).toBe(c.needs + c.turn + c.failed);
    await nextAttention();
    if (queue.length === 0) expect(hud.text).toBe('nothing waiting');
    else expect(hud.text).toMatch(new RegExp(`, \\d+ of ${queue.length}$`));
  });
});

describe('dropRow (⌘⌫, #661)', () => {
  const kills = () => mock.calls.filter((c) => c.cmd === 'session_kill');
  const claudeRow = () => homeRows().find((r) => !isRunRow(r) && canDrop(r))!;

  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => {
    toasts.clear();
    vi.useRealTimers();
  });

  it('hides the row now; U brings it back and the session is never killed', () => {
    const row = claudeRow();
    dropRow(row);
    expect(homeRows().some((r) => r.id === row.id)).toBe(false);
    expect(toasts.undo()).toBe(true);
    expect(homeRows().some((r) => r.id === row.id)).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(kills()).toEqual([]);
  });

  it('closes the session only when the 10 s toast ends', async () => {
    const row = claudeRow();
    dropRow(row);
    vi.advanceTimersByTime(9_999);
    expect(kills()).toEqual([]);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(kills().map((c) => (c.args as { id: string }).id)).toEqual([row.id]));
  });

  it('drops in a row share one toast "Dropped 2": U brings both back; the session closes only when it ends (#813)', async () => {
    const row = claudeRow();
    const run = homeRows().find((r) => isRunRow(r) && r.state === 'failed')!;
    const drops = () => toasts.list.map((e) => e.toast.text).filter((x) => x.startsWith('Dropped'));
    dropRow(row);
    vi.advanceTimersByTime(5_000);
    dropRow(run);
    expect(drops()).toEqual(['Dropped 2']);
    expect(toasts.undo()).toBe(true);
    expect([row.id, run.id].every((id) => homeRows().some((r) => r.id === id))).toBe(true);
    dropRow(row);
    dropRow(run);
    vi.advanceTimersByTime(9_999);
    expect(kills()).toEqual([]);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(kills().map((c) => (c.args as { id: string }).id)).toEqual([row.id]));
    expect(JSON.parse(localStorage.getItem('kelta.droppedRuns.v1')!)).toContain(run.id);
    dropped.delete(run.id);
    localStorage.clear();
  });

  it('an ended run can be dropped; a running one says why not', () => {
    const runs = homeRows().filter(isRunRow);
    expect(dropBlocked(runs.find((r) => r.run!.status == null)!)).toBe('Stop the run first, then drop it');
    expect(canDrop(runs.find((r) => r.state === 'failed')!)).toBe(true);
    expect(canDrop(claudeRow())).toBe(true);
  });

  it('a dropped run comes back with U, and stays hidden once its toast ends', () => {
    const run = homeRows().find((r) => isRunRow(r) && r.state === 'failed')!;
    dropRow(run);
    expect(toasts.undo()).toBe(true);
    expect(homeRows().some((r) => r.id === run.id)).toBe(true);
    dropRow(run);
    vi.advanceTimersByTime(10_000);
    expect(homeRows().some((r) => r.id === run.id)).toBe(false);
    expect(JSON.parse(localStorage.getItem('kelta.droppedRuns.v1')!)).toContain(run.id);
    expect(kills()).toEqual([]);
    dropped.delete(run.id);
    localStorage.clear();
  });
});

describe('persisted dropped runs', () => {
  const load = async (raw: string) => {
    localStorage.setItem('kelta.droppedRuns.v1', raw);
    vi.resetModules();
    const m = await import('./rows');
    localStorage.clear();
    return [...m.dropped];
  };

  it('stored ids stay hidden after a reload', async () => {
    expect(await load('["wf_a","wf_b"]')).toEqual(['wf_a', 'wf_b']);
  });

  it('garbage in storage loads as nothing', async () => {
    expect(await load('{')).toEqual([]);
    expect(await load('{"a":1}')).toEqual([]);
    expect(await load('[1,"a"]')).toEqual(['a']);
  });
});

describe('Home rows (#658)', () => {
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
  const proj = (id: string): ProjectInfo => ({
    ...projectInfo,
    id,
    name: id,
    open: true,
    repos: [{ ...projectInfo.repos[0]!, path: `/code/${id}` }],
  });

  const holdInTab = (x: SessionInfo, detached = false): void => {
    const l = layout.get(x.project_id) ?? emptyLayout(x.project_id);
    const tab = { ...makeTab('t', pane({ kind: 'terminal', session_id: x.id })), detached };
    layout.byProject = { ...layout.byProject, [x.project_id]: addTab(l, tab) };
  };

  it('a session in a work item is titled by its task, not its terminal title', () => {
    const item = work.all[0]!;
    work.byId[item.id] = { ...item, ticket: null, title: 'Speed up search' };
    sessions.byId['t'] = s({ id: 't', name: 'claude', title: 'claude', work_item_id: item.id });
    expect(homeRows().find((r) => r.id === 't')!.title).toBe('Speed up search');
    work.byId[item.id] = { ...item, ticket: null, title: null };
    expect(homeRows().find((r) => r.id === 't')!.title).toBe('claude');
    delete sessions.byId['t'];
  });

  it('lists Claude sessions of open projects only', () => {
    const shell = s({ id: 'sh', kind: { type: 'shell' } });
    const closed = s({ id: 'cl', project_id: 'ops' });
    const listed = listedSessions([shell, closed, base], (id) => id !== 'ops');
    expect(listed.map((x) => x.id)).toEqual([base.id]);
  });

  it('drops a Finished session 24 h after its state change, not a Failed one', () => {
    const NOW = 1_800_000_000_000;
    const old = NOW - FINISHED_LIST_MS - 1;
    const done = (id: string, status_at_ms: number, exit_code = 0) =>
      s({ id, lifecycle: 'exited', status: 'exited', exit_code, status_at_ms });
    const listed = listedSessions(
      [done('old', old), done('recent', NOW - 60_000), done('failed', old, 1)],
      () => true,
      NOW,
    );
    expect(listed.map((x) => x.id)).toEqual(['recent', 'failed']);
  });

  it('a restored session is listed however long ago it last ran, or if it never ran since', () => {
    const NOW = 1_800_000_000_000;
    const restored = s({
      id: 'r',
      lifecycle: 'dormant',
      status_at_ms: null,
      last_output_ms: null,
      created_at: new Date(NOW).toISOString(),
    });
    const yesterday = s({ id: 'y', lifecycle: 'dormant', status_at_ms: NOW - 3_600_000 });
    const ancient = s({ id: 'a', lifecycle: 'dormant', status_at_ms: NOW - 3 * FINISHED_LIST_MS });
    for (const x of [restored, yesterday, ancient]) holdInTab(x);
    expect(listedSessions([restored, yesterday, ancient], () => true, NOW).map((x) => x.id)).toEqual([
      'r',
      'y',
      'a',
    ]);
  });

  it('a restored session no tab holds is not listed, a live one is, in a tab or not', () => {
    const dormant = s({ id: 'd', lifecycle: 'dormant' });
    const kept = s({ id: 'k', lifecycle: 'dormant' });
    const away = s({ id: 'w', lifecycle: 'dormant' });
    const live = s({ id: 'l' });
    const ids = () => listedSessions([dormant, kept, away, live], () => true).map((x) => x.id);
    expect(ids()).toEqual(['l']);
    holdInTab(kept);
    expect(ids()).toEqual(['k', 'l']);
    holdInTab(away, true);
    expect(ids()).toEqual(['k', 'w', 'l']);
  });

  it('terminalRows lists the open (live or restored) non-Claude sessions of open projects, each with its kind word', () => {
    const tool = toolInfos[0]!;
    tools.byProject = {
      other: {
        data: [tool],
        loading: false,
        error: null,
        stale: false,
        fetchedAt: null,
        invalidated: false,
      },
    };
    const extra = [
      s({ id: 'sh', kind: { type: 'shell' }, name: 'zsh' }),
      s({ id: 'vi', kind: { type: 'editor', adapter: 'nvim' }, name: 'nvim' }),
      s({ id: 'tl', kind: { type: 'tool', tool_id: tool.id }, name: 'tool' }),
      s({ id: 'dorm', kind: { type: 'shell' }, lifecycle: 'dormant' }),
      s({ id: 'gone', kind: { type: 'editor', adapter: 'nvim' }, lifecycle: 'exited' }),
      s({ id: 'closed', kind: { type: 'shell' }, project_id: 'nowhere' }),
      s({ id: 'cl', kind: { type: 'claude' } }),
      s({ id: 'drop', kind: { type: 'shell' } }),
    ];
    for (const x of extra) sessions.byId[x.id] = x;
    holdInTab(extra.find((x) => x.id === 'dorm')!);
    dropped.add('drop');
    const mine = terminalRows().filter((r) => extra.some((x) => x.id === r.id));
    expect(mine.map((r) => [r.id, r.terminal])).toEqual([
      ['sh', 'Terminal'],
      ['vi', 'nvim'],
      ['tl', tool.label],
      ['dorm', 'Terminal'],
    ]);
    expect(mine.every((r) => r.run === null && r.item === null)).toBe(true);
    expect(homeRows().some((r) => extra.some((x) => x.id === r.id && x.kind.type !== 'claude'))).toBe(false);
    sessions.byId['orphan'] = s({ id: 'orphan', kind: { type: 'shell' }, lifecycle: 'dormant' });
    expect(terminalRows().some((r) => r.id === 'orphan')).toBe(false);
    delete sessions.byId['orphan'];
    for (const x of extra) delete sessions.byId[x.id];
    dropped.delete('drop');
    tools.byProject = {};
  });

  it('a tab no shown row leads to gets one row in the terminal group, never counted', () => {
    const pid = sessionInfo.project_id;
    const live = s({ id: 'tr-sh', kind: { type: 'shell' } });
    const ended = s({ id: 'tr-dead', kind: { type: 'shell' }, lifecycle: 'exited', exit_code: 1 });
    sessions.byId[live.id] = live;
    sessions.byId[ended.id] = ended;
    const diag = makeTab('Diagnostics', pane({ kind: 'diagnostics' }));
    const shell = makeTab('Shell', pane({ kind: 'terminal', session_id: live.id }));
    const dead = makeTab('Dead', pane({ kind: 'terminal', session_id: ended.id }));
    const over = makeTab('Over', pane({ kind: 'overview' }));
    layout.byProject = {
      ...layout.byProject,
      [pid]: [diag, shell, dead, over].reduce(
        (acc, tab) => addTab(acc, tab),
        layout.get(pid) ?? emptyLayout(pid),
      ),
    };
    const before = counts(homeRows()).needs;
    const rows = shownRows();
    const row = (tab: { id: string }) => rows.find((r) => r.id === `tab:${pid}:${tab.id}`);
    expect(row(diag)!.terminal).toContain('Diagnostics');
    expect(row(dead)!.terminal).toMatch(/Failed/);
    expect(row(shell)).toBeUndefined();
    expect(row(over)).toBeUndefined();
    expect(rows.some((r) => r.id === 'tr-sh')).toBe(true);
    expect(tabOfRow(row(diag)!)!.tab.id).toBe(diag.id);
    expect(counts(homeRows()).needs).toBe(before);
    delete sessions.byId[live.id];
    delete sessions.byId[ended.id];
  });

  it('a terminal row carries its work item ticket key', () => {
    const item = work.all.find((w) => w.ticket)!;
    sessions.byId['k'] = s({ id: 'k', kind: { type: 'shell' }, work_item_id: item.id });
    expect(terminalRows().find((r) => r.id === 'k')!.key).toBe(item.ticket!.key);
    delete sessions.byId['k'];
  });

  it('projectOfCwd matches a repo path or a path below it, not a sibling prefix', () => {
    const shop = proj('shop');
    expect(projectOfCwd([shop], '/code/shop/src')).toBe(shop);
    expect(projectOfCwd([shop], '/code/shop2')).toBeNull();
    expect(projectOfCwd([shop], null)).toBeNull();
  });

  it("a session row's state time is status_at_ms, else its creation", () => {
    const x = homeRows().find((r) => !isRunRow(r) && canDrop(r))!.session!;
    sessions.byId[x.id] = { ...x, status_at_ms: 123 };
    expect(homeRows().find((r) => r.id === x.id)!.since).toBe(123);
    sessions.byId[x.id] = { ...x, status_at_ms: null };
    expect(homeRows().find((r) => r.id === x.id)!.since).toBe(Date.parse(x.created_at));
  });
});

describe('a run folds into its session row (#696)', () => {
  const RUN = 'wf_a1b2c3d4';
  const sibling = (run_id: string, ticket_key: string) => ({
    ...workflowRuns.list.find((r) => r.run_id === RUN)!,
    run_id,
    ticket_key,
  });
  const runIds = () =>
    homeRows()
      .map((r) => r.run?.run_id)
      .filter(Boolean);

  it('the working session and its run are one row, on the run phase', () => {
    const rows = homeRows().filter((r) => r.key === 'SHOP-142');
    expect(rows).toHaveLength(1);
    expect(isRunRow(rows[0]!)).toBe(false);
    expect(rows[0]!.run?.run_id).toBe(RUN);
    expect(rows[0]!.state).toBe('working');
    expect(trackOf(rows[0]!)).toMatchObject({ at: 1, station: 'Spec' });
  });

  it('a session that launched several unrelated runs lists each run once, its own ticket folded', () => {
    workflowRuns.list = [...workflowRuns.list, sibling('wf_x1', 'SHOP-900'), sibling('wf_x2', 'SHOP-901')];
    const ids = runIds();
    for (const id of [RUN, 'wf_x1', 'wf_x2']) expect(ids.filter((i) => i === id)).toHaveLength(1);
    expect(homeRows().find((r) => r.run?.run_id === RUN)!.id).toBe('0199a6b2-0000-7000-8000-000000000001');
    expect(
      homeRows()
        .filter((r) => isRunRow(r))
        .map((r) => r.id),
    ).toEqual(expect.arrayContaining(['wf_x1', 'wf_x2']));
  });

  it("a run on the session's ticket launched from another Claude folds into the session row", () => {
    workflowRuns.list = workflowRuns.list.map((r) =>
      r.run_id === RUN ? { ...r, session_uuid: 'f0000000-0000-4000-8000-0000000000ff' } : r,
    );
    const rows = homeRows().filter((r) => r.key === 'SHOP-142');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.run?.run_id).toBe(RUN);
  });

  it('a finished or stopped session on the ticket does not hide its working run', () => {
    const id = '0199a6b2-0000-7000-8000-000000000001';
    sessions.byId = {
      ...sessions.byId,
      [id]: {
        ...sessions.byId[id]!,
        lifecycle: 'exited',
        status: 'exited',
        exit_code: 0,
        status_at_ms: Date.now(),
      },
    };
    workflowRuns.list = workflowRuns.list.map((r) =>
      r.run_id === RUN ? { ...r, session_uuid: 'f0000000-0000-4000-8000-0000000000ff' } : r,
    );
    const rows = homeRows().filter((r) => r.key === 'SHOP-142');
    expect(rows.map((r) => [isRunRow(r), r.state])).toEqual(
      expect.arrayContaining([
        [true, 'working'],
        [false, 'finished'],
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('a failed or stalled run stays its own row, with its own state', () => {
    workflowRuns.list = workflowRuns.list.map((r) => (r.run_id === RUN ? { ...r, status: 'failed' } : r));
    const rows = homeRows().filter((r) => r.key === 'SHOP-142');
    expect(rows.map((r) => [isRunRow(r), r.state])).toEqual(expect.arrayContaining([[true, 'failed']]));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => !isRunRow(r))!.run).toBeNull();
  });

  it('a needs session with several runs is one decision, its ended run its own row', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const before = decisions().length;
    const extra = {
      ...workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!,
      run_id: 'wf_extra',
      status: 'completed',
      ticket_key: 'SHOP-777',
    };
    workflowRuns.list = [...workflowRuns.list, extra];
    expect(decisions()).toHaveLength(before);
    expect(homeRows().find((r) => r.id === 'wf_extra')?.state).toBe('finished');
    expect(homeRows().filter((r) => r.id === NEEDS)).toHaveLength(1);
  });

  it('an asking session keeps its ended and failed runs as rows, and folds only its live run (#814)', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const live = workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!;
    const ended = (run_id: string, status: string, outcome: WorkflowRecentRun['outcome']) => ({
      ...live,
      run_id,
      status,
      outcome,
      ticket_key: null,
      ended_at_ms: Date.now(),
    });
    workflowRuns.list = [
      live,
      ended('wf_e1', 'completed', 'done'),
      ended('wf_e2', 'completed', 'failed'),
      ended('wf_e3', 'failed', 'failed'),
    ];
    const rows = homeRows();
    expect(rows.filter((r) => isRunRow(r) && r.run?.session_uuid === live.session_uuid)).toHaveLength(3);
    expect(rows.filter((r) => r.id === live.run_id)).toHaveLength(0);
    expect(rows.filter((r) => r.id === NEEDS)).toHaveLength(1);
    expect(rows.find((r) => r.id === NEEDS)!.run?.run_id).toBe(live.run_id);
    expect(rows.filter((r) => ['wf_e1', 'wf_e2', 'wf_e3'].includes(r.id)).map((r) => r.state)).toEqual([
      'finished',
      'failed',
      'failed',
    ]);
    expect(decisions().filter((r) => r.id === NEEDS)).toHaveLength(1);
  });

  it('an asking orchestrator keeps its several live runs as rows (#919)', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const live = workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!;
    const child = (run_id: string) => ({ ...live, run_id, ticket_key: null });
    workflowRuns.list = [child('wf_o1'), child('wf_o2'), child('wf_o3')];
    const rows = homeRows();
    expect(rows.filter(isRunRow).map((r) => r.id)).toEqual(['wf_o1', 'wf_o2', 'wf_o3']);
    expect(rows.find((r) => r.id === NEEDS)!.run).toBeNull();
  });

  it('an asking session folds its single live run (#919)', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const live = workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!;
    workflowRuns.list = [live];
    const rows = homeRows();
    expect(rows.some((r) => r.id === live.run_id)).toBe(false);
    expect(rows.find((r) => r.id === NEEDS)!.run?.run_id).toBe(live.run_id);
  });

  it('a session that only launched its single live run stays itself, the run its own row (#925)', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const live = workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!;
    workflowRuns.list = [{ ...live, ticket_key: null }];
    sessions.byId[NEEDS] = { ...sessions.byId[NEEDS]!, hosts_run: false };
    const rows = homeRows();
    expect(rows.find((r) => r.id === NEEDS)!.run).toBeNull();
    const own = rows.find((r) => r.id === live.run_id)!;
    expect(isRunRow(own)).toBe(true);
    expect(own.session).toBeNull();
  });

  it('a session Kelta spawned to host its run carries it (#925)', () => {
    const NEEDS = '0199a6b2-0000-7000-8000-000000000005';
    const live = workflowRuns.list.find((r) => r.session_uuid.endsWith('0005'))!;
    workflowRuns.list = [{ ...live, ticket_key: null }];
    expect(sessions.byId[NEEDS]!.hosts_run).toBe(true);
    const rows = homeRows();
    expect(rows.find((r) => r.id === NEEDS)!.run?.run_id).toBe(live.run_id);
    expect(rows.some((r) => r.id === live.run_id)).toBe(false);
  });

  it('the palette still lists every run as its own row', () => {
    expect(
      homeRows(Date.now(), true)
        .filter(isRunRow)
        .map((r) => r.id),
    ).toContain(RUN);
  });
});

describe('the decision queue (#656)', () => {
  const A003 = '0199a6b2-0000-7000-8000-00000000a003';
  const reviewOf = () => prOf(work.get(A003)!)!;

  it('has one decision of each kind: question, review, failed; an idle plain session is none', async () => {
    await reviews.load({ kind: 'all' }, 'authored');
    workflowRuns.list = [];
    sessions.byId = Object.fromEntries(
      Object.entries(sessions.byId).map(([k, x]) => [
        k,
        k.endsWith('0001')
          ? { ...x, status: 'waiting_user' as const }
          : k.endsWith('0011')
            ? { ...x, lifecycle: 'live' as const, status: 'error' as const }
            : x,
      ]),
    );
    expect(decisions().map(kindOf).sort()).toEqual(['failed', 'question', 'review']);
  });

  it('an armed merge is no decision', async () => {
    await reviews.load({ kind: 'all' }, 'authored');
    expect(kindOf(homeRows().find((r) => r.id.endsWith('0008'))!)).toBe('review');
    work.upsert({ ...work.get(A003)!, auto_finish: true });
    expect(kindOf(homeRows().find((r) => r.id.endsWith('0008'))!)).toBeNull();
    const rows = homeRows();
    const c = counts(rows);
    expect(decisions(rows).length).toBe(c.needs + c.turn + c.failed);
  });

  it('a clean PR with no CI is a review ready', async () => {
    await reviews.load({ kind: 'all' }, 'authored');
    reviewOf().ci = 'none';
    expect(kindOf(homeRows().find((r) => r.id.endsWith('0008'))!)).toBe('review');
  });

  it.each([
    ['a draft PR', () => (reviewOf().draft = true)],
    ['a CI that is not green', () => (reviewOf().ci = 'failure')],
    ['a PR that conflicts with its base', () => (reviewOf().mergeable = false)],
    ['a PR whose CI runs', () => (reviewOf().ci = 'pending')],
    ['a review checkout', () => work.upsert({ ...work.get(A003)!, kind: 'review' })],
    [
      'a state past pr_open',
      () => work.upsert({ ...work.get(A003)!, state: { kind: 'merged', detail: null } }),
    ],
  ])('%s is no decision, not a review ready', async (_, mutate) => {
    await reviews.load({ kind: 'all' }, 'authored');
    mutate();
    expect(kindOf(homeRows().find((r) => r.id.endsWith('0008'))!)).toBeNull();
  });
});

describe('work waiting for Claude (#944)', () => {
  const item = () => work.all[0]!;
  const as = (state: WorkItem['state']): WorkItem => {
    const w = { ...item(), state, session_ids: [] };
    for (const x of Object.values(sessions.byId)) if (x.work_item_id === w.id) delete sessions.byId[x.id];
    return w;
  };
  const mine = (id: string) => homeRows().filter((r) => r.id === id || r.item?.id === id);

  it('a queued then starting then running item is one row throughout, and counts nowhere', () => {
    const w = as({ kind: 'queued', pos: 0 });
    work.upsert(w);
    expect(mine(w.id).map((r) => [r.id, waitingOf(r), wordOf(r)])).toEqual([
      [w.id, 'queued', 'Waiting for a Claude slot'],
    ]);
    expect(Object.values(counts(mine(w.id))).reduce((a, b) => a + b, 0)).toBe(0);
    work.upsert({ ...w, state: { kind: 'starting' } });
    expect(mine(w.id).map((r) => [waitingOf(r), wordOf(r)])).toEqual([['starting', 'Starting']]);
    const claude = { ...sessionInfo, id: 's-new', work_item_id: w.id, lifecycle: 'live' as const };
    sessions.byId[claude.id] = claude;
    work.upsert({ ...w, state: { kind: 'active' }, session_ids: [claude.id] });
    expect(mine(w.id).map((r) => r.id)).toEqual([claude.id]);
  });

  it('a queued row says its place when several wait', () => {
    const a = as({ kind: 'queued', pos: 0 });
    const b = { ...a, id: 'q2', state: { kind: 'queued' as const, pos: 1 } };
    work.upsert(a);
    work.upsert(b);
    expect(detailOf(mine('q2')[0]!)).toBe('2 of 2');
    expect(detailOf(mine(a.id)[0]!)).toBe('1 of 2');
  });

  it('a failed start keeps its row with its step and message', () => {
    const w = as({ kind: 'failed', step: 'worktree', message: 'no space left' });
    work.upsert(w);
    const row = mine(w.id)[0]!;
    expect([row.id, row.state, kindOf(row), detailOf(row)]).toEqual([
      w.id,
      'failed',
      'failed',
      'creating the branch folder: no space left',
    ]);
  });
});

describe('runs nested under the session that launched them (#958)', () => {
  const PLAIN = '0199a6b2-0000-7000-8000-000000000008';
  const launch = (over: Partial<WorkflowRecentRun> = {}) => {
    const live = workflowRuns.list.find((r) => r.status == null) ?? workflowRuns.list[0]!;
    const uuid = sessions.byId[PLAIN]!.claude!.session_uuid;
    workflowRuns.list = [
      { ...live, run_id: 'wf_n', session_uuid: uuid, status: null, ticket_key: null, ...over },
    ];
    sessions.byId[PLAIN] = { ...sessions.byId[PLAIN]!, hosts_run: false };
  };

  it('names the launcher row of a live run, whose session stays null', () => {
    launch();
    const r = homeRows().find((x) => x.id === 'wf_n')!;
    expect(r.launcher).toBe(PLAIN);
    expect(r.session).toBeNull();
  });

  it.each<[string, () => void]>([
    ['a hosting session', () => (sessions.byId[PLAIN] = { ...sessions.byId[PLAIN]!, hosts_run: true })],
    ['a dropped session', () => dropped.add(PLAIN)],
    ['a closed project', () => (projects.list = projects.list.map((p) => ({ ...p, open: false })))],
    ['an unknown session', () => launch({ session_uuid: 'nobody' })],
    ['a finished run', () => launch({ status: 'killed' })],
    [
      'an ended plain session',
      () =>
        (sessions.byId[PLAIN] = {
          ...sessions.byId[PLAIN]!,
          lifecycle: 'exited',
          status: 'exited',
          exit_code: 0,
          status_at_ms: Date.now(),
        }),
    ],
  ])('does not nest under %s', (_n, undo) => {
    launch();
    undo();
    dropped.delete('never');
    expect(homeRows().find((x) => x.id === 'wf_n')?.launcher).toBeUndefined();
    dropped.clear();
  });

  it('names an outside session as the launcher by its uuid', () => {
    launch({ session_uuid: 'out-958' });
    sessions.outside = {
      'out-958': {
        id: 'out-958',
        cwd: '/Users/ada/code/shop-web',
        title: 'Outside launcher',
        status: 'working',
        pid: 42,
        branch: null,
        ticket: null,
        preview: null,
        updated_at: new Date().toISOString(),
      },
    };
    const r = homeRows().find((x) => x.id === 'wf_n')!;
    expect(r.launcher).toBe('out-958');
    expect(r.session).toBeNull();
  });
});
