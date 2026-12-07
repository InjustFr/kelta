import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkflowBoard } from '$lib/gen';
import { deliverUiEvent } from '$lib/ipc/events';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { GLOBAL, layout, projects, sessions, settings } from '$lib/stores';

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
  await Promise.all([projects.load(), sessions.load()]);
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
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"kind":"claude_runs"'));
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

  it('the Select asks for another workflow, which declares no phases here', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    await fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'feature-build' } });
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'feature-build' }));
    const notices = await screen.findAllByTestId('board-notice');
    expect(notices.map((n) => n.textContent?.trim())).toEqual([
      'feature-build declares no phases in its meta. Stations come from the phases its runs report.',
      'No run of feature-build in the last 24 hours.',
    ]);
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
    expect(await screen.findByText('No workflows')).toBeTruthy();
    first.unmount();

    mock.state.workflowBoard = { ...initial, runs: [] };
    render(WorkflowBoardPane, { props: props() });
    expect((await screen.findByTestId('board-notice')).textContent).toBe(
      'No run of ticket-pass in the last 24 hours.',
    );
    expect(document.querySelectorAll('[data-station]')).toHaveLength(7);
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
