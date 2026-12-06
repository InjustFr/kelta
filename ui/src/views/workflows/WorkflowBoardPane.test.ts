import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkflowBoard } from '$lib/gen';
import { deliverUiEvent } from '$lib/ipc/events';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { GLOBAL, layout, projects, sessions } from '$lib/stores';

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

const card = (run: string) => document.querySelector<HTMLElement>(`[data-run="${run}"]`)!;
const lane = (title: string) => screen.getByRole('group', { name: `${title} column` });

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
  it('shows the phases as columns with the cards where their runs are, running and finished', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    const titles = screen.getAllByRole('group').map((g) => (g as HTMLElement).dataset.column);
    expect(titles).toEqual(['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy']);
    expect(within(lane('Spec')).getByText('1')).toBeTruthy();

    const spec = within(card('wf_a1b2c3d4'));
    expect(card('wf_a1b2c3d4').closest('[data-column]')!.getAttribute('data-column')).toBe('Spec');
    expect(spec.getByTitle('Running').dataset.attention).toBe('working');
    expect(spec.getByText('spec-shop#142')).toBeTruthy();
    expect(spec.getByText(/^started /)).toBeTruthy();
    expect(card('wf_a1b2c3d4').getAttribute('aria-label')).toBe('#142 Rate-limit login');

    // 40 minutes without a file change.
    expect(within(card('wf_b2c3d4e5')).getByText(/^quiet for 40 min$/)).toBeTruthy();

    const done = within(card('wf_c3d4e5f6'));
    expect(done.getByText('Merged')).toBeTruthy();
    expect(done.getByText(/^ended /)).toBeTruthy();
    expect(card('wf_c3d4e5f6').closest('[data-column]')!.getAttribute('data-column')).toBe('Deploy');
    expect(screen.getByText('2 running')).toBeTruthy();
    expect(screen.getByText('1 finished')).toBeTruthy();
  });

  it('links appear only when they resolve and open their target', async () => {
    mock.state.workflowBoard.runs[0]!.session_uuid = mock.state.sessions[0]!.claude!.session_uuid;
    mock.state.workflowBoard.runs[1]!.session_uuid = 'nobody';
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    const a = within(card('wf_a1b2c3d4'));
    expect(a.getByTestId('card-session')).toBeTruthy();
    expect(a.getByTestId('card-ticket')).toBeTruthy();
    expect(a.queryByTestId('card-pr')).toBeNull();
    const b = within(card('wf_b2c3d4e5'));
    expect(b.queryByTestId('card-session')).toBeNull();
    expect(b.queryByTestId('card-ticket')).toBeNull();
    expect(b.getByTestId('card-pr').textContent?.trim()).toBe('PR #311');

    await fireEvent.click(a.getByTestId('card-ticket'));
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"kind":"ticket_detail"'));
    await fireEvent.click(b.getByTestId('card-pr'));
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"kind":"review_detail"'));
    await fireEvent.click(a.getByTestId('card-session'));
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"kind":"claude_runs"'));
  });

  it('the Select asks for another workflow, which declares no phases here', async () => {
    render(WorkflowBoardPane, { props: props() });
    await screen.findByTestId('workflow-board');
    await fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'feature-build' } });
    await waitFor(() => expect(seen().at(-1)).toEqual({ workflow: 'feature-build' }));
    const notices = await screen.findAllByTestId('board-notice');
    expect(notices.map((n) => n.textContent?.trim())).toEqual([
      'feature-build declares no phases in its meta. Columns come from the phases its runs report.',
      'No run of feature-build in the last 24 hours.',
    ]);
  });

  it('with no workflow it says so, with no run in 24 h the columns stay at 0', async () => {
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
    expect(screen.getAllByRole('group')).toHaveLength(7);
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
    expect(card('wf_a1b2c3d4')).toBeTruthy();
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
