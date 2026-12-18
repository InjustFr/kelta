import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, toasts, ui, work } from '$lib/stores';

import {
  confirmStop,
  resetStop,
  runStopReason,
  stopAction,
  stopRow,
  stopSession,
  stopUi,
} from './stop.svelte';

const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
const AT = { x: 10, y: 10 };

let mock: MockControls;
const calls = (cmd: string) => mock.calls.filter((c) => c.cmd === cmd).map((c) => c.args);

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  layout.byProject = {};
  ui.view = 'overview';
  resetStop();
  toasts.clear();
  await Promise.all([projects.load(), sessions.load(), work.load()]);
  await layout.ensure('shop');
});

afterEach(() => vi.restoreAllMocks());

describe('stop (#654)', () => {
  it('the first stop sends Ctrl+C and asks nothing', async () => {
    await stopSession(SHOP_CLAUDE, AT);
    expect(calls('session_stop')).toEqual([{ id: SHOP_CLAUDE }]);
    expect(stopUi.confirm).toBeNull();
    expect(mock.state.sessions.find((s) => s.id === SHOP_CLAUDE)?.stopped).toBe(true);
  });

  it('a second stop within 3 s asks, and only the confirm kills the tree', async () => {
    const t0 = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await stopSession(SHOP_CLAUDE, AT);
    now.mockReturnValue(t0 + 2000);
    await stopSession(SHOP_CLAUDE, AT);
    expect(stopUi.confirm?.id).toBe(SHOP_CLAUDE);
    expect(calls('session_kill')).toEqual([]);
    await confirmStop();
    expect(calls('session_kill')).toEqual([{ id: SHOP_CLAUDE, force: true }]);
    expect(stopUi.confirm).toBeNull();
  });

  it('a named first stop toasts the work; the second press asks and toasts nothing more (#877)', async () => {
    const t0 = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await stopSession(SHOP_CLAUDE, AT, 'Rate-limit login');
    expect(toasts.list.map((e) => e.toast.text)).toEqual(['Stopped “Rate-limit login”']);
    now.mockReturnValue(t0 + 1000);
    await stopSession(SHOP_CLAUDE, AT, 'Rate-limit login');
    expect(stopUi.confirm?.id).toBe(SHOP_CLAUDE);
    expect(toasts.list).toHaveLength(1);
  });

  it('a failed stop shows the error, never Stopped (#877)', async () => {
    mock.failNext('session_stop', { code: 'conflict', message: 'not live' });
    await stopSession(SHOP_CLAUDE, AT, 'Rate-limit login');
    expect(toasts.list.map((e) => e.toast.text)).toEqual(['Stopping the session failed: not live']);
  });

  it('after 3 s it interrupts again', async () => {
    const t0 = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await stopSession(SHOP_CLAUDE, AT);
    now.mockReturnValue(t0 + 3500);
    await stopSession(SHOP_CLAUDE, AT);
    expect(calls('session_stop')).toHaveLength(2);
    expect(stopUi.confirm).toBeNull();
  });

  it('runStopReason names a run whose session Kelta did not start', () => {
    const uuid = sessions.get(SHOP_CLAUDE)?.claude?.session_uuid ?? '';
    expect(uuid).not.toBe('');
    expect(runStopReason({ session_uuid: uuid })).toBeNull();
    expect(runStopReason({ session_uuid: 'f0000000-0000-4000-8000-0000000000ff' })).toBe(
      'This run belongs to a session Kelta did not start',
    );
  });

  it('runStopReason says so when the run session is not live', () => {
    const uuid = sessions.get(SHOP_CLAUDE)?.claude?.session_uuid ?? '';
    const s = sessions.all.find((x) => x.id === SHOP_CLAUDE)!;
    const live = s.lifecycle;
    s.lifecycle = 'exited';
    expect(runStopReason({ session_uuid: uuid })).toBe("This run's session is not running");
    s.lifecycle = live;
  });

  it('a session row that folded a run of another session stops its own session', () => {
    const session = sessions.get(SHOP_CLAUDE)!;
    const run = { run_id: 'run-1', session_uuid: 'f0000000-0000-4000-8000-0000000000ff', status: null };
    expect(stopRow({ id: SHOP_CLAUDE, session, run }, AT)).toBe(true);
    expect(calls('session_stop')).toEqual([{ id: SHOP_CLAUDE }]);
  });

  it('with the confirm open, stop presses do not kill', async () => {
    stopUi.confirm = { id: SHOP_CLAUDE, ...AT };
    await stopAction();
    await stopSession(SHOP_CLAUDE, AT);
    expect(calls('session_kill')).toEqual([]);
    expect(stopUi.confirm?.id).toBe(SHOP_CLAUDE);
  });

  it('a confirm whose session is gone does not block later stops', async () => {
    const mount = (await import('svelte')).mount;
    const unmount = (await import('svelte')).unmount;
    const StopConfirm = (await import('./StopConfirm.svelte')).default;
    const app = mount(StopConfirm, { target: document.body });
    stopUi.confirm = { id: SHOP_CLAUDE, ...AT };
    await tick();
    const { [SHOP_CLAUDE]: _gone, ...rest } = sessions.byId;
    sessions.byId = rest;
    await tick();
    expect(stopUi.confirm).toBeNull();
    const other = sessions.all.find((x) => x.lifecycle === 'live')!.id;
    await stopSession(other, AT);
    expect(calls('session_stop')).toEqual([{ id: other }]);
    void unmount(app);
  });
});
