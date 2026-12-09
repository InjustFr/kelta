import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, toasts, work, workflowRuns } from '$lib/stores';

import '../../shell/actions';
import { hud } from '../../shell/hud.svelte';
import { focusedSessionId } from '../../shell/nav';
import { isDecision } from '$lib/state';
import { workAttemptKeep, workAttemptsStart, workPlan } from '$lib/ipc/commands';
import { canDrop, decisions, dropRow, nextAttention, overviewRows } from './rows';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  layout.byProject = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
});

describe('nextAttention (⌘J)', () => {
  it('walks Needs you then Your turn, oldest first, focusing the session, cycling', async () => {
    await nextAttention();
    const n = Number(/^1 of (\d+) · Needs you · /.exec(hud.text)?.[1]);
    expect(n).toBeGreaterThan(0);
    expect(focusedSessionId()).toBe('0199a6b2-0000-7000-8000-000000000005');
    await nextAttention(-1);
    expect(hud.text.startsWith(`${n} of ${n} · `)).toBe(true);
  });

  it('lists a session and the run waiting on it once', async () => {
    const id = '0199a6b2-0000-7000-8000-000000000005';
    sessions.byId = Object.fromEntries(Object.entries(sessions.byId).filter(([k]) => k === id));
    workflowRuns.list = workflowRuns.list.filter((r) => r.session_uuid.endsWith('0005'));
    expect(workflowRuns.list.length).toBe(1);
    await nextAttention();
    expect(hud.text).toMatch(/^1 of 1 · Needs you · /);
  });

  it('says so when nothing waits', async () => {
    sessions.byId = {};
    workflowRuns.list = [];
    await nextAttention();
    expect(hud.text).toBe('nothing waiting');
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
    const rows = overviewRows();
    const waiting = rows.filter((r) => isDecision(r.state));
    const queue = decisions(rows);
    expect(queue.length).toBe(waiting.length);
    const turn = queue.findIndex((r) => r.state === 'turn');
    if (turn >= 0) expect(queue.slice(turn).every((r) => r.state === 'turn')).toBe(true);
    await nextAttention();
    if (queue.length === 0) expect(hud.text).toBe('nothing waiting');
    else expect(hud.text).toMatch(new RegExp(`^\\d+ of ${queue.length} · `)); // the cycle position carries over from earlier tests
  });
});

describe('dropRow (⌘⌫, #661)', () => {
  const kills = () => mock.calls.filter((c) => c.cmd === 'session_kill');
  const claudeRow = () => overviewRows().find((r) => r.session && !r.run)!;

  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => {
    toasts.clear();
    vi.useRealTimers();
  });

  it('hides the row now; U brings it back and the session is never killed', () => {
    const row = claudeRow();
    dropRow(row);
    expect(overviewRows().some((r) => r.id === row.id)).toBe(false);
    expect(toasts.undo()).toBe(true);
    expect(overviewRows().some((r) => r.id === row.id)).toBe(true);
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

  it('only a Claude session row can be dropped', () => {
    const run = overviewRows().find((r) => r.run)!;
    expect(canDrop(run)).toBe(false);
    expect(canDrop(claudeRow())).toBe(true);
  });
});

describe('attempts (#672)', () => {
  it('3 attempts are one row that splits, reads keep one at their prompt, and is the kept one after keep', async () => {
    const plan = await workPlan({
      project_id: 'shop',
      source: { kind: 'branch', name: '', task: 'Try caching', repo: null },
    });
    const items = await workAttemptsStart({ plan, n: 3 });
    await Promise.all([sessions.load(), work.load()]);
    const ids = items.map((i) => i.session_ids[0]!);
    // The row's id is the group's (attempt 1's work item), so selection survives a change of busy attempt.
    const mine = () => overviewRows().filter((r) => r.id === items[0]!.id);
    expect(mine().map((r) => [r.attempts, r.state])).toEqual([[3, 'working']]);
    expect(canDrop(mine()[0]!)).toBe(false);

    // A restarted Claude adds a session to attempt 2: still 3 attempts.
    const again = { ...sessions.byId[ids[1]!]!, id: 'again', created_at: '2999-01-01T00:00:00Z' };
    sessions.byId['again'] = again;
    expect(mine().map((r) => r.attempts)).toEqual([3]);
    delete sessions.byId['again'];

    for (const id of ids) sessions.byId[id] = { ...sessions.byId[id]!, status: 'waiting_user' };
    expect(mine().map((r) => [r.attempts, r.state])).toEqual([[3, 'turn']]);
    expect(decisions(overviewRows()).some((r) => r.id === mine()[0]!.id)).toBe(true);

    await workAttemptKeep({ id: items[1]!.id });
    await work.load();
    expect(mine().map((r) => [r.id, r.attempts])).toEqual([[items[0]!.id, 1]]);
  });
});
