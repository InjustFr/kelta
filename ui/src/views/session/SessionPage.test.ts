import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkItem } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { eventsSubscribe } from '$lib/ipc/commands';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { STATE_WORD } from '$lib/state';
import { applyUiEvent, layout, projects, sessions, settings, work, workflowRuns } from '$lib/stores';

import { shownState, stateTime } from '../home/lanes';
import { homeRows } from '../home/rows';
import SessionPage from './SessionPage.svelte';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  layout.byProject = {};
  await Promise.all([work.load(), sessions.load(), projects.load(), settings.load()]);
});

afterEach(() => vi.restoreAllMocks());

const item = (i: number): WorkItem => mock.state.work[i] as WorkItem;
const mount = (id: string) =>
  render(SessionPage, {
    props: {
      projectId: 'shop',
      tabId: 'tab-x',
      paneId: 'p',
      content: { kind: 'work_item', id },
      visible: true,
      focused: true,
    },
  });

describe('Session page (work_item pane)', () => {
  it('a work item without a row: header, and Log opens on a failed step; Skip step reruns the saga', async () => {
    mount(item(1).id);
    const log = await screen.findByTestId('story-log');
    expect(screen.getByTestId('session-title').textContent).not.toBe('');
    expect(log.hasAttribute('open')).toBe(true);
    expect(log.textContent).toMatch(/failed/);
    await fireEvent.click(screen.getByRole('button', { name: 'Skip step' }));
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'work_retry_step')?.args).toMatchObject({
        step: 'skip:tracker_side_effects',
      }),
    );
  });

  it('a working Claude: its plan 3 of 5 done on the left, its activity and a steer box in the centre', async () => {
    mount('0199a6b2-0000-7000-8000-000000000001');
    const list = await screen.findByTestId('session-task-list');
    expect(list.querySelectorAll('li')).toHaveLength(5);
    expect(screen.getByTestId('session-tasks').querySelector('summary')!.textContent).toMatch(
      /Claude's plan\s*3 of 5 done/,
    );
    expect(list.querySelector('li[aria-current="step"]')!.textContent).toContain(
      'Cover the burst case in rate_limit_test.rs',
    );
    expect(screen.getByTestId('session-activity').textContent).toBe('Editing src/rate_limit.rs');
    expect(screen.getByPlaceholderText('Write to Claude while it works')).toBeTruthy();
    expect(screen.getByTestId('strip-map').querySelectorAll('li[aria-current="step"]')).toHaveLength(1);
  });

  it('after Stop the page keeps the run row Home lists: its status and phases (#722)', async () => {
    await eventsSubscribe(applyUiEvent);
    await workflowRuns.load();
    const id = '0199a6b2-0000-7000-8000-000000000001';
    mount(id);
    await waitFor(() => expect(screen.getByTestId('strip-map').querySelectorAll('li')).toHaveLength(7));
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, {
      status: 'waiting_user',
      attention: 'none',
      stopped: true,
      last_output_ms: Date.now(),
    });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    await waitFor(() => expect(screen.getByTestId('session-page').dataset.id).toBe('wf_a1b2c3d4'));
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Working/);
    expect(screen.getByTestId('strip-map').querySelectorAll('li')).toHaveLength(7);
  });

  it('a Your turn page opens with the reply focused, without the while-it-works placeholder', async () => {
    mount('0199a6b2-0000-7000-8000-000000000008');
    const reply = await screen.findByTestId('claude-reply');
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Your turn/);
    expect(reply.getAttribute('placeholder')).toBe('Reply to Claude');
    await waitFor(() => expect(document.activeElement).toBe(reply));
  });

  it("the header's time in state is the Home row's time text", async () => {
    const id = '0199a6b2-0000-7000-8000-000000000008';
    const now = Date.parse('2026-10-09T09:03:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    mount(id);
    const row = homeRows(now).find((r) => r.id === id)!;
    const time = await screen.findByTestId('session-time');
    expect(time.textContent).toBe(stateTime(now - row.since));
    expect(time.textContent).toBe('1 h 3 min');
  });

  it("the header's state word is the Home row's", async () => {
    const rows = homeRows();
    const firstOfState = rows.filter((r, i) => rows.findIndex((o) => shownState(o) === shownState(r)) === i);
    expect(firstOfState.length).toBeGreaterThanOrEqual(3);
    for (const r of firstOfState) {
      mount(r.id);
      const status = await screen.findByTestId('session-status');
      expect(status.textContent!.startsWith(t(STATE_WORD[shownState(r)]))).toBe(true);
      cleanup();
    }
  });

  it('a finished item without a row shows its full last message', async () => {
    mount('0199a6b2-0000-7000-8000-00000000a004');
    expect((await screen.findByTestId('session-said')).textContent).toContain(
      'I left the backoff constant at 3 tries',
    );
  });
});
