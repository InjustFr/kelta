import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, work, workflowRuns } from '$lib/stores';

import '../../shell/actions';
import { hud } from '../../shell/hud.svelte';
import { focusedSessionId } from '../../shell/nav';
import { isDecision } from '$lib/state';
import { decisions, nextAttention, overviewRows } from './rows';

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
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
