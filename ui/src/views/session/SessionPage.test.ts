import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkItem } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { eventsSubscribe } from '$lib/ipc/commands';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { applyUiEvent, layout, projects, reviews, sessions, settings, work, workflowRuns } from '$lib/stores';

import { shownState, stateTime, wordOf } from '../home/lanes';
import { homeRows } from '../home/rows';
import SessionPage from './SessionPage.svelte';
import { beginSteer, pendingOf } from './steer.svelte';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  workflowRuns.list = [];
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
    await workflowRuns.load();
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

  it('a plain session has no strip map', async () => {
    mount(item(1).id);
    await screen.findByTestId('story-log');
    expect(screen.queryByTestId('strip-map')).toBeNull();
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

  it('a review page opens on the diff: no reply box, the page keeps focus', async () => {
    await reviews.load({ kind: 'all' }, 'authored');
    mount('0199a6b2-0000-7000-8000-000000000008');
    await screen.findByTestId('diff-view');
    expect(screen.queryByTestId('claude-reply')).toBeNull();
    expect(screen.getByTestId('session-status').textContent).toBe('Review ready');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('session-page')));
  });

  it('an armed item whose Claude asks keeps its reply box, and the header button writes to Claude', async () => {
    const A003 = '0199a6b2-0000-7000-8000-00000000a003';
    const sid = '0199a6b2-0000-7000-8000-000000000008';
    await reviews.load({ kind: 'all' }, 'authored');
    work.upsert({ ...work.get(A003)!, auto_finish: true });
    sessions.byId[sid] = { ...sessions.byId[sid]!, status: 'needs_input' };
    mount(sid);
    await screen.findByTestId('diff-view');
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Needs you/);
    expect(await screen.findByTestId('claude-reply')).toBeTruthy();
    expect(screen.getByTestId('session-reply').textContent?.trim()).toBe('Write to Claude');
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
      expect(status.textContent!.startsWith(t(wordOf(r)))).toBe(true);
      cleanup();
    }
  });

  it('a finished item without a row shows its full last message', async () => {
    mount('0199a6b2-0000-7000-8000-00000000a004');
    expect((await screen.findByTestId('session-said')).textContent).toContain(
      'I left the backoff constant at 3 tries',
    );
  });

  describe('a workflow run page', () => {
    const FACTS = 'wf_r3a7b8c9d';
    const detailCalls = () => mock.calls.filter((c) => c.cmd === 'workflow_run_detail');

    it('reads its detail once: subject link, workflow, branch, rail, aside, strip times', async () => {
      await workflowRuns.load();
      mount(FACTS);
      const rail = await screen.findByTestId('run-rail');
      expect(within(rail).getByTestId('run-subject').textContent).toContain('SHOP-153');
      expect(within(rail).getByTestId('run-pr').textContent).toContain('#311 open');
      expect(within(rail).getByTestId('run-checks').textContent).toMatch(/1 passed, 1 failed/);
      expect(within(rail).getByTestId('run-changed').textContent).toContain('+214 −37 in 6 files');
      expect(screen.getByTestId('run-aside').textContent).toContain('Retry up to three times');
      expect(screen.getByTestId('run-question').textContent).toContain('Ship');
      expect(screen.getByTestId('session-workflow').textContent).toMatch(/^ticket-pass, started /);
      expect(screen.getByTestId('session-branch').textContent).toBe('feat/SHOP-153');
      expect(screen.getByTestId('session-status').textContent).toBe('Your turn, Code');
      const notes = [...screen.getByTestId('strip-map').querySelectorAll('li')].map((li) => li.textContent);
      expect(notes.some((n) => /\d:\d\d.*, 2m 0s/.test(n ?? ''))).toBe(true);
      expect(notes.some((n) => n?.includes('Ahead'))).toBe(true);
      expect(detailCalls()).toHaveLength(1);

      await fireEvent.click(
        within(screen.getByTestId('session-title')).getByRole('link', { name: 'SHOP-153' }),
      );
      expect(mock.calls.find((c) => c.cmd === 'open_external')?.args).toEqual({
        url: 'https://acme.atlassian.net/browse/SHOP-153',
      });
    });

    it('refetches when the row changes, keeps the old content meanwhile, and not otherwise', async () => {
      await workflowRuns.load();
      mount(FACTS);
      await screen.findByTestId('run-rail');
      const reviewCalls = () => mock.calls.filter((c) => c.cmd === 'review_get').length;
      await waitFor(() => expect(reviewCalls()).toBe(1));
      await workflowRuns.load();
      await workflowRuns.load();
      expect(reviewCalls()).toBe(1);
      expect(detailCalls()).toHaveLength(1);
      mock.state.workflowRuns.find((r) => r.run_id === FACTS)!.last_activity_ms += 1000;
      await workflowRuns.load();
      expect(screen.getByTestId('run-rail')).toBeTruthy();
      await waitFor(() => expect(detailCalls()).toHaveLength(2));
    });

    it('a run whose files are gone says so and keeps the header and strip', async () => {
      await workflowRuns.load();
      mock.state.workflowRuns.find((r) => r.run_id === FACTS)!.session_uuid = 'gone';
      mount(FACTS);
      expect((await screen.findByTestId('run-error')).textContent).toBe("Kelta can't read this run's files.");
      expect(screen.getByTestId('session-header')).toBeTruthy();
      expect(screen.getByTestId('strip-map')).toBeTruthy();
      expect(screen.queryByTestId('run-rail')).toBeNull();
    });

    it('a run that reports nothing has no PR or checks, and says so on the right', async () => {
      await workflowRuns.load();
      mount('wf_d4e5f6a7');
      const rail = await screen.findByTestId('run-rail');
      expect(within(rail).getByTestId('run-subject').textContent).toContain('No subject reported');
      expect(within(rail).getByText('Run arguments')).toBeTruthy();
      expect(within(rail).queryByTestId('run-pr')).toBeNull();
      expect(within(rail).queryByTestId('run-checks')).toBeNull();
      expect(within(rail).queryByTestId('run-changed')).toBeNull();
      expect(screen.getByTestId('run-aside').textContent).toContain('No decisions reported.');
      expect(screen.getByTestId('run-aside').textContent).toContain('No findings reported.');
      expect(screen.getByTestId('run-log').textContent).toContain('Log (3 lines)');
    });

    it('follows the successor run once a steer makes one, and drops the pending steer', async () => {
      await workflowRuns.load();
      mount(FACTS);
      await screen.findByTestId('run-rail');
      const old = mock.state.workflowRuns.find((r) => r.run_id === FACTS)!;
      const at = Date.now();
      beginSteer({
        run_id: FACTS,
        session_uuid: old.session_uuid,
        workflow: old.workflow,
        ticket_key: old.ticket_key,
        control: 'redirect',
        at,
        since: at,
        from: 'Code',
        copy: false,
      });
      expect(detailCalls()).toHaveLength(1);
      mock.state.workflowRuns.push({
        ...old,
        run_id: 'wf_successor',
        started_at_ms: at + 1000,
        last_activity_ms: at + 1000,
        ended_at_ms: null,
        status: null,
        outcome: 'running',
      });
      await workflowRuns.load();
      await waitFor(() =>
        expect(detailCalls().map((c) => (c.args as { run_id: string }).run_id)).toContain('wf_successor'),
      );
      expect(pendingOf(FACTS)).toBeUndefined();
      expect(await screen.findByTestId('run-rail')).toBeTruthy();
      expect(screen.queryByText('Work item not found')).toBeNull();
    });

    it('follows the successor of a run with no ticket instead of snapping back to the old run', async () => {
      const NOTICKET = 'wf_d4e5f6a7';
      await workflowRuns.load();
      mount(NOTICKET);
      await screen.findByTestId('run-rail');
      const old = mock.state.workflowRuns.find((r) => r.run_id === NOTICKET)!;
      expect(old.ticket_key).toBeNull();
      const at = Date.now();
      beginSteer({
        run_id: NOTICKET,
        session_uuid: old.session_uuid,
        workflow: old.workflow,
        ticket_key: null,
        control: 'redirect',
        at,
        since: at,
        from: null,
        copy: false,
      });
      mock.state.workflowRuns.push({
        ...old,
        run_id: 'wf_successor2',
        started_at_ms: at + 1000,
        last_activity_ms: at + 1000,
        ended_at_ms: null,
        status: null,
        outcome: 'running',
      });
      await workflowRuns.load();
      await waitFor(() =>
        expect(detailCalls().map((c) => (c.args as { run_id: string }).run_id)).toContain('wf_successor2'),
      );
      expect(pendingOf(NOTICKET)).toBeUndefined();
      const last = detailCalls().at(-1)!.args as { run_id: string };
      expect(last.run_id).toBe('wf_successor2');
    });

    it("a session that only carries a run keeps today's page", async () => {
      await workflowRuns.load();
      mount('0199a6b2-0000-7000-8000-000000000001');
      await screen.findByTestId('session-task-list');
      expect(screen.queryByTestId('run-aside')).toBeNull();
      expect(screen.queryByTestId('run-rail')).toBeNull();
      expect(detailCalls()).toHaveLength(0);
    });
  });
});
