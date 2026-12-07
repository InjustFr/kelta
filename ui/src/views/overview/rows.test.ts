import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, work, workflowRuns } from '$lib/stores';

import '../../shell/actions';
import { hud } from '../../shell/hud.svelte';
import { focusedSessionId } from '../../shell/nav';
import { nextAttention } from './rows';

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  setTransport(created.transport);
  layout.byProject = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
});

describe('nextAttention (⌘J)', () => {
  it('walks Needs you then Failed, oldest first, focusing the session, cycling', async () => {
    await nextAttention();
    const n = Number(/^1 of (\d+) · Needs you · /.exec(hud.text)?.[1]);
    expect(n).toBeGreaterThan(0);
    expect(focusedSessionId()).toBe('0199a6b2-0000-7000-8000-000000000005');
    await nextAttention(-1);
    expect(hud.text.startsWith(`${n} of ${n} · `)).toBe(true);
  });

  it('says so when nothing waits', async () => {
    sessions.byId = {};
    workflowRuns.list = [];
    await nextAttention();
    expect(hud.text).toBe('nothing waiting');
  });
});
