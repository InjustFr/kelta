import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatch } from '$lib/actions';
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
const col = (title: string) => document.querySelector<HTMLElement>(`[data-column="${title}"]`)!;
const ids = (title: string) =>
  [...col(title).querySelectorAll<HTMLElement>('[data-run]')].map((b) => b.dataset.run);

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
  it('one column per phase then Finished, each card in its phase column, counts with 0', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    expect([...document.querySelectorAll<HTMLElement>('[data-column]')].map((c) => c.dataset.column)).toEqual(
      ['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy', 'Finished'],
    );
    expect(ids('Spec')).toEqual(['wf_a1b2c3d4']);
    expect(ids('PR')).toEqual(['wf_b2c3d4e5']);
    expect(ids('Finished')).toEqual(['wf_c3d4e5f6']);
    expect(col('Triage').querySelector('.count')!.textContent).toBe('0');
    expect(col('Spec').querySelector('.count')!.textContent).toBe('1');
    expect(screen.getByRole('button', { name: /^Working #142 Rate-limit login Shop spec-shop#142/ })).toBe(
      row('wf_a1b2c3d4'),
    );
    // A state is always a word (#644): the icon beside it is decorative.
    expect(row('wf_a1b2c3d4').querySelector('.word')!.textContent).toBe('Working');
    expect(screen.queryByTestId('card-session')).toBeNull();
  });

  it('Needs you and Failed cards show their word and sit at the top of their column', async () => {
    const { runs } = mock.state.workflowBoard;
    const at = Date.now();
    runs.push(
      {
        ...runs[0]!,
        run_id: 'wf_ask',
        session_uuid: '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0005',
        started_at_ms: at,
      },
      { ...runs[0]!, run_id: 'wf_bad', status: 'failed', ended_at_ms: at, started_at_ms: at },
    );
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    expect(ids('Spec')).toEqual(['wf_ask', 'wf_bad', 'wf_a1b2c3d4']);
    expect(within(row('wf_ask')).getByText('Needs you')).toBeTruthy();
    expect(within(row('wf_bad')).getByText('Failed')).toBeTruthy();
  });

  it('a Needs you run quiet for 15 min is not shown as Stalled', async () => {
    const { runs } = mock.state.workflowBoard;
    runs.push({
      ...runs[0]!,
      run_id: 'wf_ask',
      session_uuid: '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0005',
      last_activity_ms: Date.now() - 15 * 60_000,
    });
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    expect(within(row('wf_ask')).getByText('Needs you')).toBeTruthy();
    expect(within(row('wf_ask')).queryByText('Stalled')).toBeNull();
    expect(within(row('wf_ask')).getByText('spec-shop#142')).toBeTruthy();
  });

  it('an undeclared phase is a dashed column after the declared ones', async () => {
    mock.state.workflowBoard.phases.push({ title: 'Fix', detail: '', declared: false });
    mock.state.workflowBoard.runs[0]!.phase = 'Fix';
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    expect(col('Fix').classList.contains('undeclared')).toBe(true);
    expect(col('Fix').querySelector('.ptitle')!.getAttribute('title')).toBe('Not in meta.phases');
    expect(ids('Fix')).toEqual(['wf_a1b2c3d4']);
    expect([...document.querySelectorAll<HTMLElement>('[data-column]')].at(-2)).toBe(col('Fix'));
  });

  it('arrows and hjkl move across cards and columns, Enter opens the session, o the ticket', async () => {
    const { runs } = mock.state.workflowBoard;
    runs.push({ ...runs[0]!, run_id: 'wf_s2', started_at_ms: Date.now() });
    runs[0]!.session_uuid = mock.state.sessions[0]!.claude!.session_uuid;
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    const current = () => document.querySelector('[aria-current][data-run]')!.getAttribute('data-run');
    expect(current()).toBe('wf_a1b2c3d4');
    for (const [key, want] of [
      ['j', 'wf_s2'],
      ['ArrowDown', 'wf_s2'],
      ['k', 'wf_a1b2c3d4'],
      ['ArrowUp', 'wf_a1b2c3d4'],
      ['ArrowLeft', 'wf_a1b2c3d4'],
      ['j', 'wf_s2'],
      ['l', 'wf_b2c3d4e5'],
      ['ArrowRight', 'wf_c3d4e5f6'],
      ['ArrowRight', 'wf_c3d4e5f6'],
      ['h', 'wf_b2c3d4e5'],
      ['ArrowLeft', 'wf_a1b2c3d4'],
    ] as const) {
      // j, k and the up and down arrows are the one key map's lane.next and lane.prev (#661).
      if (key === 'j' || key === 'ArrowDown') await dispatch('lane.next');
      else if (key === 'k' || key === 'ArrowUp') await dispatch('lane.prev');
      else await fireEvent.keyDown(pane, { key });
      expect(current(), key).toBe(want);
    }
    await dispatch('lane.prev');
    await fireEvent.keyDown(pane, { key: 'o' });
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'open_external')).toBe(true));
    await dispatch('lane.open');
    await waitFor(() => expect(info.isOpen('shop-t1')).toBe(true));
  });

  it('o opens the ticket in Kelta with the tracker views on', async () => {
    const created = createMockTransport({ settings: { 'app.tracker_views': true } });
    mock = created.controls;
    setTransport(created.transport);
    await settings.load();
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    await dispatch('lane.next');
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
      'feature-build declares no phases in its meta. Columns come from the phases its runs report.',
    ]);
    expect(screen.getByTestId('board-norun').textContent?.trim()).toBe('No run in the last 24 hours.');
    await waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>('[data-column]')].map((c) => c.dataset.column),
      ).toEqual(['Finished']),
    );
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
    expect(item('ticket-pass').querySelector('.counts')!.textContent!.trim()).toBe('2 running · 1 failed');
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

  it('ui.select on the 12th finished run selects it and opens its detail', async () => {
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

  it('a run that changes phase moves its card there and stays selected; completed, it is in Finished', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    await fireEvent.click(row('wf_a1b2c3d4'));
    const run = mock.state.workflowBoard.runs[0]!;
    run.phase = 'Code';
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await waitFor(() => expect(ids('Code')).toEqual(['wf_a1b2c3d4']));
    expect(ids('Spec')).toEqual([]);
    expect(row('wf_a1b2c3d4').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('run-detail')).toBeTruthy();
    run.status = 'completed';
    run.ended_at_ms = Date.now();
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await waitFor(() => expect(ids('Finished')).toContain('wf_a1b2c3d4'));
    expect(ids('Code')).toEqual([]);
  });

  it('the default selection and its open detail stay on the run when it moves column', async () => {
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    const first = document.querySelector<HTMLElement>('[data-run][aria-current]')!.dataset.run!;
    await fireEvent.keyDown(pane, { key: ' ' });
    expect(await screen.findByTestId('run-detail')).toBeTruthy();
    const run = mock.state.workflowBoard.runs.find((r) => r.run_id === first)!;
    run.status = 'completed';
    run.ended_at_ms = Date.now();
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await waitFor(() => expect(ids('Finished')).toContain(first));
    expect(row(first).getAttribute('aria-current')).toBe('true');
    expect(document.querySelectorAll('[data-run][aria-current]')).toHaveLength(1);
  });

  it('after switching workflow the default card stays selected, with its detail, when it moves column', async () => {
    render(WorkflowBoardPane, { props: props() });
    const pane = await screen.findByTestId('workflow-board');
    // The next board has no run of the old board's first card: the old pin must not stick.
    mock.state.workflowBoard.workflow = 'feature-build';
    mock.state.workflowBoard.runs = mock.state.workflowBoard.runs.slice(1);
    await fireEvent.keyDown(pane, { key: ']' });
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'feature-build' }));
    await waitFor(() =>
      expect(document.querySelectorAll('[data-run]')).toHaveLength(mock.state.workflowBoard.runs.length),
    );
    const first = document.querySelector<HTMLElement>('[data-run][aria-current]')!.dataset.run!;
    await fireEvent.keyDown(pane, { key: ' ' });
    expect(await screen.findByTestId('run-detail')).toBeTruthy();
    const run = mock.state.workflowBoard.runs.find((r) => r.run_id === first)!;
    run.status = 'completed';
    run.ended_at_ms = Date.now();
    deliverUiEvent({ type: 'workflow.updated', run: runEvent() });
    await waitFor(() => expect(ids('Finished')).toContain(first));
    expect(row(first).getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('run-detail')).toBeTruthy();
  });

  it("clicking a run opens its detail with Claude's phases, agents and last 10 log lines; Esc closes it, then passes", async () => {
    await settings.load();
    const uuid = mock.state.sessions[0]!.claude!.session_uuid;
    for (const r of mock.state.workflowBoard.runs) r.session_uuid = uuid;
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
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

    await dispatch('page.leave'); // Esc: the detail first, then the page
    expect(screen.queryByTestId('run-detail')).toBeNull();
  });

  it('Space toggles the detail from the keyboard and moves the keys into it; Enter opens it when no session can', async () => {
    mock.state.workflowBoard.runs[0]!.session_uuid = 'elsewhere';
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
    await dispatch('lane.open');
    expect(await screen.findByTestId('run-detail')).toBeTruthy();
    await dispatch('page.leave');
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

  it('with no workflow it says so, with no run in 24 h every column has an empty lane', async () => {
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
    expect(document.querySelectorAll('[data-column]')).toHaveLength(8);
    for (const lane of document.querySelectorAll('.lane')) expect(lane.childElementCount).toBe(0);
    for (const c of document.querySelectorAll('.count')) expect(c.textContent).toBe('0');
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
