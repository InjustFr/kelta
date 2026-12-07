import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkflowBoard } from '$lib/gen';
import { deliverUiEvent } from '$lib/ipc/events';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { GLOBAL, layout, projects, sessions, settings, ui, workflowRuns } from '$lib/stores';

import { info } from '../work/info.svelte';
import WorkflowBoardPane from './WorkflowBoardPane.svelte';

let mock: MockControls;
let initial: WorkflowBoard;
/** The args of every `workflow_board` call so far. */
const seen = () => mock.calls.filter((c) => c.cmd === 'workflow_board').map((c) => c.args);

const props = (over: { visible?: boolean; workflow?: string | null } = {}) => ({
  projectId: GLOBAL,
  tabId: GLOBAL,
  paneId: 'workflows',
  content: { kind: 'workflow_board' as const, workflow: over.workflow ?? null },
  visible: over.visible ?? true,
  focused: true,
});

const row = (run: string) => document.querySelector<HTMLElement>(`[data-run="${run}"]`)!;
const group = (name: string) => screen.getByRole('region', { name });
const track = (run: string) =>
  [...row(run).querySelectorAll('.st')].map((s) =>
    [...s.classList].find((c) => ['passed', 'current', 'ahead'].includes(c)),
  );

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  initial = structuredClone(mock.state.workflowBoard);
  // The app loads the runs at boot (stores/index.ts); the pane no longer does.
  await Promise.all([projects.load(), sessions.load(), workflowRuns.load()]);
  await layout.ensure('shop');
});

afterEach(() => vi.useRealTimers());

describe('WorkflowBoardPane', () => {
  it('draws the stations and one line per run, in progress then finished', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    const stations = [...document.querySelectorAll<HTMLElement>('[data-station]')].map(
      (s) => s.dataset.station,
    );
    expect(stations).toEqual(['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy']);
    const progress = within(group('In progress')).getAllByRole('button');
    expect(progress.map((b) => b.dataset.run)).toEqual(['wf_b2c3d4e5', 'wf_a1b2c3d4']);
    const finished = within(group('Finished')).getAllByRole('button');
    expect(finished.map((b) => b.dataset.run)).toEqual(['wf_c3d4e5f6']);

    expect(track('wf_a1b2c3d4')).toEqual(['passed', 'current', 'ahead', 'ahead', 'ahead', 'ahead', 'ahead']);
    expect(row('wf_a1b2c3d4').querySelector('.current [data-state]')!.getAttribute('data-state')).toBe(
      'working',
    );
    // No aria-label: the content names the row, state word and phase included.
    expect(row('wf_a1b2c3d4').getAttribute('aria-label')).toBeNull();
    expect(screen.getByRole('button', { name: /^Working #142 Rate-limit login/ })).toBe(row('wf_a1b2c3d4'));
    expect(within(row('wf_a1b2c3d4')).getByText('Shop')).toBeTruthy();
    expect(within(row('wf_a1b2c3d4')).getAllByRole('img', { name: 'Working' })).toHaveLength(2);
    expect(screen.queryByTestId('card-session')).toBeNull();
  });

  it('an undeclared phase is a dashed station after the declared ones', async () => {
    mock.state.workflowBoard.phases.push({ title: 'Fix', detail: '', declared: false });
    mock.state.workflowBoard.runs[0]!.phase = 'Fix';
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    const fix = document.querySelector('[data-station="Fix"]')!;
    expect(fix.classList.contains('undeclared')).toBe(true);
    expect(fix.getAttribute('title')).toBe('Not in meta.phases');
    expect(track('wf_a1b2c3d4')).toEqual([...Array(7).fill('passed'), 'current']);
  });

  it('Finished shows 8 rows, then n more shows the rest', async () => {
    const done = mock.state.workflowBoard.runs[2]!;
    for (let i = 0; i < 11; i++) mock.state.workflowBoard.runs.push({ ...done, run_id: `wf_d${i}` });
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    const shown = () => within(group('Finished')).getAllByRole('button', { name: /#\d+/ });
    expect(shown()).toHaveLength(8);
    const more = screen.getByTestId('finished-more');
    expect(more.textContent?.trim()).toBe('4 more');
    // Enter on the button is its own: the selected run's session must not open.
    expect(await fireEvent.keyDown(more, { key: 'Enter' })).toBe(true);
    await fireEvent.click(more);
    expect(shown()).toHaveLength(12);
  });

  it('j and k move, Enter opens the run session, o opens the ticket in the browser with the tracker views off', async () => {
    mock.state.workflowBoard.runs[0]!.session_uuid = mock.state.sessions[0]!.claude!.session_uuid;
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    expect(row('wf_b2c3d4e5').getAttribute('aria-current')).toBe('true');
    await fireEvent.keyDown(pane, { key: 'j' });
    expect(row('wf_a1b2c3d4').getAttribute('aria-current')).toBe('true');
    await fireEvent.keyDown(pane, { key: 'k' });
    expect(row('wf_b2c3d4e5').getAttribute('aria-current')).toBe('true');
    await fireEvent.keyDown(pane, { key: 'j' });

    await fireEvent.keyDown(pane, { key: 'o' });
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'open_external')).toBe(true));
    await fireEvent.keyDown(pane, { key: 'Enter' });
    await waitFor(() => expect(info.isOpen('shop-t1')).toBe(true));
  });

  it('o opens the ticket in Kelta with the tracker views on', async () => {
    const created = createMockTransport({ settings: { 'app.tracker_views': true } });
    mock = created.controls;
    setTransport(created.transport);
    await settings.load();
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    await fireEvent.keyDown(pane, { key: 'j' });
    await fireEvent.keyDown(pane, { key: 'o' });
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"kind":"ticket_detail"'));
  });

  it('the list picks another workflow, which declares no phases here', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    await fireEvent.click(document.querySelector('[data-workflow="feature-build"]')!);
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'feature-build' }));
    const notices = await screen.findAllByTestId('board-notice');
    expect(notices.map((n) => n.textContent?.trim())).toEqual([
      'feature-build declares no phases in its meta. Stations come from the phases its runs report.',
    ]);
    expect(screen.getByTestId('board-norun').textContent?.trim()).toBe('No run in the last 24 hours.');
  });

  it('lists each workflow with its counts of 24 h; ] and [ switch the board', async () => {
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    const item = (w: string) => document.querySelector<HTMLElement>(`[data-workflow="${w}"]`)!;
    await waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>('[data-workflow]')].map((b) => b.dataset.workflow),
      ).toEqual(['ticket-pass', 'feature-build']),
    );
    expect(item('ticket-pass').querySelector('.counts')!.textContent!.trim()).toBe('1 running · 1 failed');
    expect(item('feature-build').querySelector('.counts')!.textContent!.trim()).toBe('1 running');
    expect(item('ticket-pass').getAttribute('aria-current')).toBe('true');

    await fireEvent.keyDown(pane, { key: ']' });
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'feature-build' }));
    // The mock answers with its one board: have it follow the pick, as core does.
    mock.state.workflowBoard.workflow = 'feature-build';
    await waitFor(() => expect(item('feature-build').getAttribute('aria-current')).toBe('true'));
    await fireEvent.keyDown(pane, { key: '[' });
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'ticket-pass' }));
  });

  it('reloads the shared runs when shown (the timer path: outside sessions fire no event)', async () => {
    const reads = () => mock.calls.filter((c) => c.cmd === 'workflow_runs_recent').length;
    const before = reads();
    render(WorkflowBoardPane, { props: props() });
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it("ui.select from Overview (#579) picks the run's workflow, selects the run and opens its detail", async () => {
    await workflowRuns.load();
    ui.select = { view: 'workflows', key: 'wf_b2c3d4e5' };
    render(WorkflowBoardPane, { props: props() });
    await waitFor(() => expect(row('wf_b2c3d4e5').getAttribute('aria-current')).toBe('true'));
    expect(screen.getByTestId('run-detail')).toBeTruthy();
    expect(ui.select).toBeNull();
    expect(seen().at(-1)).toEqual({ workflow: 'ticket-pass' });
  });

  it('ui.select on a finished run past the first 8 selects that run, not the first one', async () => {
    const done = mock.state.workflowBoard.runs[2]!;
    for (let i = 0; i < 11; i++) {
      const run_id = `wf_d${i}`;
      mock.state.workflowBoard.runs.push({ ...done, run_id });
    }
    const last = mock.state.workflowBoard.runs.at(-1)!;
    mock.state.workflowRuns.push({
      ...mock.state.workflowRuns[0]!,
      run_id: last.run_id,
      workflow: 'ticket-pass',
    });
    await workflowRuns.load();
    ui.select = { view: 'workflows', key: last.run_id };
    render(WorkflowBoardPane, { props: props() });
    await waitFor(() => expect(row(last.run_id)?.getAttribute('aria-current')).toBe('true'));
    expect(screen.getByTestId('run-detail')).toBeTruthy();
  });

  it("clicking a run opens its detail with Claude's phases, agents and last 10 log lines; Esc closes it, then passes", async () => {
    await settings.load();
    const uuid = mock.state.sessions[0]!.claude!.session_uuid;
    for (const r of mock.state.workflowBoard.runs) r.session_uuid = uuid;
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    // The store's own apply: a unit test has no event wiring, and `loadRuns` loads a session once.
    sessions.apply({
      type: 'workflow.updated',
      run: {
        ...runEvent(),
        run_id: 'wf_a1b2c3d4',
        session_id: mock.state.sessions[0]!.id,
        phases: [
          { title: 'Triage', agents: [{ id: 'a1', label: 'triage-shop#142', done: true }] },
          { title: 'Spec', agents: [{ id: 'a2', label: 'spec-shop#142', done: false }] },
        ],
        logs: Array.from({ length: 12 }, (_, i) => `log ${i}`),
      } as never,
    });
    await fireEvent.click(row('wf_a1b2c3d4'));
    const d = await screen.findByTestId('run-detail');
    expect(d.querySelectorAll('[data-phase]')).toHaveLength(2);
    expect(within(d).getAllByRole('img', { name: 'done' })).toHaveLength(1);
    expect(within(d).getAllByRole('img', { name: 'running' })).toHaveLength(1);
    const logs = d.querySelector('.logs')!.textContent!.split('\n');
    expect(logs).toHaveLength(10);
    expect(logs[0]).toBe('log 2');
    expect(within(d).getByRole('button', { name: 'Open session' })).toBeTruthy();
    await fireEvent.click(within(d).getByRole('button', { name: 'Ticket' }));
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'open_external')).toBe(true));

    expect(await fireEvent.keyDown(pane, { key: 'Escape' })).toBe(false);
    expect(screen.queryByTestId('run-detail')).toBeNull();
    expect(await fireEvent.keyDown(pane, { key: 'Escape' })).toBe(true);
  });

  it('Space toggles the detail from the keyboard and moves the keys into it; Enter opens it when no session can', async () => {
    mock.state.workflowBoard.runs[1]!.session_uuid = 'elsewhere';
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    await fireEvent.keyDown(pane, { key: ' ' });
    const d = await screen.findByTestId('run-detail');
    await waitFor(() => expect(document.activeElement).toBe(d));
    // Space on a detail button is the button's own.
    const link = within(d).getByRole('button', { name: 'Close' });
    expect(await fireEvent.keyDown(link, { key: ' ' })).toBe(true);
    expect(screen.getByTestId('run-detail')).toBeTruthy();
    await fireEvent.keyDown(d, { key: ' ' });
    expect(screen.queryByTestId('run-detail')).toBeNull();
    expect(document.activeElement).toBe(pane);
    await fireEvent.keyDown(pane, { key: 'Enter' });
    expect(await screen.findByTestId('run-detail')).toBeTruthy();
    await fireEvent.keyDown(pane, { key: 'Escape' });
    // `]` with the detail focused closes it and keeps the keys on the pane.
    await fireEvent.keyDown(pane, { key: ' ' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('run-detail')));
    await fireEvent.keyDown(document.activeElement!, { key: ']' });
    expect(screen.queryByTestId('run-detail')).toBeNull();
    expect(document.activeElement).toBe(pane);
  });

  it('a run whose session is not in Kelta shows its board phase and agent, no Open session', async () => {
    mock.state.workflowBoard.runs[1]!.session_uuid = 'elsewhere';
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    await fireEvent.click(row('wf_b2c3d4e5'));
    const d = await screen.findByTestId('run-detail');
    expect(d.querySelector('[data-phase="PR"]')).toBeTruthy();
    expect(within(d).getByText('pr-shop#140')).toBeTruthy();
    expect(within(d).getAllByRole('img', { name: 'running' })).toHaveLength(1);
    expect(within(d).queryByRole('button', { name: 'Open session' })).toBeNull();
    expect(within(d).getByRole('button', { name: 'Pull request' })).toBeTruthy();
  });

  it('with no workflow it says so, with no run in 24 h the stations stay', async () => {
    mock.state.workflowBoard = {
      ...mock.state.workflowBoard,
      workflows: [],
      workflow: null,
      phases: [],
      runs: [],
    };
    const first = render(WorkflowBoardPane, { props: props() });
    expect(await screen.findByText('No workflows yet.')).toBeTruthy();
    first.unmount();

    mock.state.workflowBoard = { ...initial, runs: [] };
    render(WorkflowBoardPane, { props: props() });
    expect((await screen.findByTestId('board-norun')).textContent?.trim()).toBe(
      'No run in the last 24 hours.',
    );
    expect(document.querySelectorAll('[data-station]')).toHaveLength(7);
    expect(document.querySelectorAll('[data-run]')).toHaveLength(0);
  });

  it('a first read that fails shows Retry, a later failure keeps the board', async () => {
    mock.failNext('workflow_board', { code: 'internal', message: 'disk gone' });
    render(WorkflowBoardPane, { props: props() });
    await screen.findByText('Could not read the workflow runs');
    await fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await screen.findByTestId('workflow-board');

    mock.failNext('workflow_board', { code: 'internal', message: 'disk gone' });
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    expect((await screen.findByTestId('board-notice')).textContent).toBe('Could not refresh: disk gone');
    expect(row('wf_a1b2c3d4')).toBeTruthy();
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await waitFor(() => expect(screen.queryByTestId('board-notice')).toBeNull());
  });

  it('keeps the workflow core picked by default instead of re-running the default rule', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(WorkflowBoardPane, { props: props() });
    await vi.waitFor(() => expect(seen()).toHaveLength(1));
    expect(seen()[0]).toEqual({ workflow: null });
    // Another workflow's run becomes the newest: the default rule would now answer with it.
    mock.state.workflowBoard.workflow = 'feature-build';
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(seen()).toHaveLength(2));
    expect(seen()[1]).toEqual({ workflow: initial.workflow });
  });

  it('refreshes every 5 s and on workflow.updated while visible, and stops when hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const r = render(WorkflowBoardPane, { props: props() });
    await vi.waitFor(() => expect(seen()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(seen()).toHaveLength(2));
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await vi.waitFor(() => expect(seen()).toHaveLength(3));
    await r.rerender(props({ visible: false }));
    const n = seen().length;
    await vi.advanceTimersByTimeAsync(10_000);
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    expect(seen()).toHaveLength(n);
  });
});

function runEvent() {
  return {
    run_id: 'wf_1',
    session_id: 's',
    name: 'ticket-pass',
    status: 'running',
    phases: [],
    duration_ms: null,
    total_tokens: null,
    total_tool_calls: null,
    result: null,
    logs: [],
  };
}
