import { waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';

import type { SessionInfo, WorkItem } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { sessions, tickets, work } from '$lib/stores';
import { idle } from '$lib/stores/loadable';

import { askerOf, keyed, phaseNow, workTitle } from './live';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  tickets.lists = {};
  tickets.details = {};
  await work.load();
});

describe('keyed', () => {
  it('drops the key only when the title carries the whole key', () => {
    expect(keyed('SHOP-142', 'SHOP-142 fix it')).toBe('SHOP-142 fix it');
    expect(keyed('SHOP-142', 'SHOP-142')).toBe('SHOP-142');
    expect(keyed('SHOP-1', 'SHOP-12 x')).toBe('SHOP-1 SHOP-12 x');
    expect(keyed('wip', 'wipe x')).toBe('wip wipe x');
    expect(keyed('#12', '#123 x')).toBe('#12 #123 x');
  });
});

describe('workTitle', () => {
  it('fetches a ticket missing from the loaded lists once, then shows its title', async () => {
    const w = (mock.state.work as WorkItem[]).find((i) => i.ticket)!;
    tickets.lists = { other: { ...idle(), data: { items: [] } } } as unknown as typeof tickets.lists;
    workTitle(w);
    workTitle(w);
    await waitFor(() => expect(tickets.details).not.toEqual({}));
    const title = (await tickets.loadDetail(w.ticket!)).data!.ticket.title;
    expect(workTitle(w)).toBe(title);
    // one fetch from workTitle (the second call found it pending) + the one above
    expect(mock.calls.filter((c) => c.cmd === 'tracker_get')).toHaveLength(2);
  });

  it('does not fetch before any list has loaded', async () => {
    const w = (mock.state.work as WorkItem[]).find((i) => i.ticket)!;
    workTitle(w);
    await Promise.resolve();
    expect(mock.calls.some((c) => c.cmd === 'tracker_get')).toBe(false);
  });
});

describe('askerOf (#913)', () => {
  const asking = (id: string, patch: Partial<SessionInfo> = {}): SessionInfo => {
    const base = (mock.state.sessions as SessionInfo[])[0]!;
    return {
      ...base,
      id,
      lifecycle: 'live',
      work_item_id: null,
      claude: { ...base.claude!, question: { question: 'Which one?', options: [], body_html: null } },
      ...patch,
    };
  };
  const claimedBy = (id: string, patch: Partial<WorkItem> = {}): WorkItem => ({
    ...(mock.state.work as WorkItem[])[0]!,
    session_ids: [],
    run: { name: 'w', run_id: 'r', session_id: id, phase: null, state: 'running', note: null, sha: null },
    ...patch,
  });

  it("ignores a claimer's question on every item it holds", () => {
    sessions.byId = { orch: asking('orch') };
    const items = [claimedBy('orch'), claimedBy('orch'), claimedBy('orch')];
    expect(items.map(askerOf)).toEqual([null, null, null]);
    expect(items.map((i) => phaseNow(i).id)).not.toContain('asking');
  });

  it("keeps the question of the item's own session", () => {
    sessions.byId = { run: asking('run') };
    expect(askerOf(claimedBy('run', { session_ids: ['run'] }))?.id).toBe('run');
  });
});
