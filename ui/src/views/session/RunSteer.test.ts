import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunOutcome, WorkflowRecentRun, WorkflowRunDetail } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { sessions } from '$lib/stores';

import type { BaseRow } from '../home/rows';
import RunSteer from './RunSteer.svelte';
import { endSteer } from './steer.svelte';

const LIVE = '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0001';
const ASKING = '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0005';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  await sessions.load();
});

afterEach(() => {
  endSteer('wf_1');
  cleanup();
  vi.useRealTimers();
});

const run = (over: Partial<WorkflowRecentRun> = {}): WorkflowRecentRun => ({
  workflow: 'ticket-pass',
  phases: ['Triage', 'Code', 'PR'],
  run_id: 'wf_1',
  session_uuid: LIVE,
  phase: 'Code',
  agent: null,
  started_at_ms: Date.now(),
  last_activity_ms: Date.now(),
  ended_at_ms: Date.now(),
  duration_ms: 1,
  status: 'failed',
  outcome: 'failed',
  error: 'gate red',
  ticket_key: null,
  title: null,
  project: null,
  project_id: null,
  pr: null,
  ticket: null,
  review: null,
  ...over,
});

const detail = (r: WorkflowRecentRun, over: Partial<WorkflowRunDetail> = {}): WorkflowRunDetail => ({
  run: r,
  args: null,
  steps: ['Triage', 'Code', 'PR'].map((title) => ({
    title,
    detail: '',
    declared: true,
    state: title === 'Code' ? ('failed' as const) : ('done' as const),
    started_at_ms: null,
    ended_at_ms: null,
    agents: [],
  })),
  facts: [
    {
      source: { kind: 'result' },
      at_ms: null,
      fact: { kind: 'failure', reason: 'gate red', step: 'Code', details: null },
    },
  ],
  ignored_facts: 0,
  result: null,
  logs: [],
  error: 'gate red',
  total_tokens: null,
  total_tool_calls: null,
  duration_ms: null,
  changed: null,
  script: '/s/ticket-pass-wf_1.js',
  steerable: true,
  ...over,
});

const mount = (over: Partial<WorkflowRecentRun> = {}, d: Partial<WorkflowRunDetail> = {}) => {
  const r = run(over);
  const row = {
    id: r.run_id,
    run: r,
    session: sessions.all.find((s) => s.claude?.session_uuid === r.session_uuid) ?? null,
  } as BaseRow;
  return render(RunSteer, { detail: detail(r, d), run: r, row });
};

const writes = (): string[] =>
  mock.calls
    .filter((c) => c.cmd === 'session_write')
    .map((c) => new TextDecoder().decode((c.args as { data: Uint8Array }).data));
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('RunSteer', () => {
  it('sends the instruction to the live orchestrator and disables the controls while pending', async () => {
    mount();
    await fireEvent.click(button('Fix with Claude'));
    await waitFor(() => expect(writes()).toHaveLength(2));
    const [paste, enter] = writes();
    expect(paste.startsWith('\x1b[200~Kelta steering, run wf_1: fix it.')).toBe(true);
    expect(paste).toContain('"from":"Code"');
    expect(paste).toContain('gate red');
    expect(paste.endsWith('\x1b[201~')).toBe(true);
    expect(enter).toBe('\r');
    expect((await screen.findByTestId('run-steer-pending')).textContent).toMatch(/restart from Code/);
    for (const name of ['Continue', 'Fix with Claude', 'Redirect']) expect(button(name).disabled).toBe(true);
  });

  it('pause and continue need no feedback', async () => {
    mount({ status: null, outcome: 'running', ended_at_ms: null });
    await fireEvent.click(button('Pause'));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[0]).toContain('pause it. Stop the background workflow task of run wf_1');
  });

  it('writes nothing while the orchestrator waits for an answer', async () => {
    mount({ session_uuid: ASKING });
    expect(screen.getByTestId('run-steer-waiting').textContent).toMatch(/is waiting for your answer/);
    expect(button('Open session')).toBeTruthy();
    for (const name of ['Continue', 'Fix with Claude', 'Redirect']) expect(button(name).disabled).toBe(true);
    await fireEvent.click(button('Fix with Claude'));
    expect(writes()).toEqual([]);
  });

  it('copy mode shows the instruction and the resume line; Copy writes the clipboard and starts pending', async () => {
    mount({ session_uuid: 'gone' });
    await fireEvent.click(button('Continue'));
    const text = screen.getByTestId('run-steer-text').textContent!;
    expect(text).toContain('Kelta steering, run wf_1: continue it.');
    expect(screen.getByTestId('run-steer-copy').textContent).toContain('claude --resume gone');
    expect(mock.calls.some((c) => c.cmd === 'clipboard_write')).toBe(false);
    await fireEvent.click(button('Copy'));
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'clipboard_write')?.args).toEqual({
        kind: 'clipboard',
        text,
      }),
    );
    expect((await screen.findByTestId('run-steer-pending')).textContent).toMatch(
      /^Copied\. Waiting for the run to restart/,
    );
    expect(writes()).toEqual([]);
  });

  describe('redirect', () => {
    const ticket = () => mock.state.workflowRuns.find((r) => r.ticket)!.ticket;

    async function open(over: Partial<WorkflowRecentRun> = {}) {
      mount({ ticket: ticket(), ...over });
      await fireEvent.click(button('Redirect'));
      return (await screen.findByLabelText('What should change')) as HTMLTextAreaElement;
    }
    const type = (box: HTMLTextAreaElement, value: string) => fireEvent.input(box, { target: { value } });

    it('cannot submit an empty note, preselects the failed step, and appends to the ticket before sending', async () => {
      const box = await open();
      expect(document.activeElement).toBe(box);
      expect((screen.getByLabelText('Restart from') as HTMLSelectElement).value).toBe('Code');
      expect(button('Redirect from Code').disabled).toBe(true);
      await type(box, '  use the queue  ');
      await fireEvent.click(button('Redirect from Code'));
      await waitFor(() => expect(writes()).toHaveLength(2));
      const calls = mock.calls.map((c) => c.cmd);
      expect(calls.indexOf('tracker_append_body')).toBeLessThan(calls.indexOf('session_write'));
      expect(mock.calls.find((c) => c.cmd === 'tracker_append_body')?.args).toMatchObject({
        markdown: expect.stringMatching(/^## Redirected from Kelta .+\n\nuse the queue$/),
      });
      expect(writes()[0]).toContain(
        'The user redirected the run: use the queue The ticket description now ends with this note.',
      );
    });

    it('shows the error and sends nothing when the ticket cannot be updated; the toggle off redirects anyway', async () => {
      mock.failNext('tracker_append_body', { code: 'unsupported', message: 'cannot edit' });
      const box = await open();
      await type(box, 'use the queue');
      await fireEvent.click(button('Redirect from Code'));
      expect((await screen.findByRole('alert')).textContent).toContain('cannot edit');
      expect(writes()).toEqual([]);
      expect((box as HTMLTextAreaElement).value).toBe('use the queue');
      await fireEvent.click(screen.getByRole('switch'));
      await fireEvent.click(button('Redirect from Code'));
      await waitFor(() => expect(writes()).toHaveLength(2));
      expect(mock.calls.filter((c) => c.cmd === 'tracker_append_body')).toHaveLength(1);
      expect(writes()[0]).not.toContain('ticket description now ends');
    });

    it('has no toggle without a ticket, and Esc closes the form and gives the focus back', async () => {
      const box = await open({ ticket: null });
      expect(screen.queryByRole('switch')).toBeNull();
      const key = fireEvent.keyDown(box, { key: 'Escape' });
      await key;
      await waitFor(() => expect(screen.queryByTestId('run-steer-form')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(button('Redirect')));
    });

    it('Ctrl+Enter submits', async () => {
      const box = await open({ ticket: null });
      await type(box, 'use the queue');
      await fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(writes()).toHaveLength(2));
    });
  });

  it('a workflow that does not take steering offers only Continue and says why', () => {
    mount({}, { steerable: false });
    expect(screen.queryByRole('button', { name: 'Redirect' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fix with Claude' })).toBeNull();
    expect(button('Continue')).toBeTruthy();
    expect(screen.getByTestId('run-steer-note').textContent).toMatch(/doesn't take steering/);
  });

  it('a finished run shows nothing', () => {
    const { container } = mount({ outcome: 'done' as RunOutcome, status: 'completed' });
    expect(container.querySelector('[data-testid="run-steer"]')).toBeNull();
  });

  it('after 120 s without a new run, says so and enables the controls', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    mount();
    await fireEvent.click(button('Fix with Claude'));
    await vi.advanceTimersByTimeAsync(100);
    expect(button('Redirect').disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(119_900);
    expect(screen.getByTestId('run-steer-late').textContent).toMatch(/^\s*Nothing changed yet/);
    expect(button('Redirect').disabled).toBe(false);
    expect(button('Open session')).toBeTruthy();
  });
});
