import { render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatch } from '$lib/actions';
import { workAttemptsStart, workPlan } from '$lib/ipc/commands';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { projects, sessions, settings, toasts, ui, work, workflowRuns } from '$lib/stores';

import '../../shell/actions';
import DecisionPanel from '../home/DecisionPanel.svelte';
import { homeRows } from '../home/rows';
import '../work/actions';
import Compare from './Compare.svelte';

let mock: MockControls;
let ids: string[];
let items: Awaited<ReturnType<typeof workAttemptsStart>>;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
  const plan = await workPlan({
    project_id: 'shop',
    source: { kind: 'branch', name: '', task: 'Try caching', repo: null },
  });
  items = await workAttemptsStart({ plan, n: 3 });
  await Promise.all([sessions.load(), work.load()]);
  ids = items.map((i) => i.session_ids[0]!);
  for (const id of ids) sessions.byId[id] = { ...sessions.byId[id]!, status: 'waiting_user' };
});

afterEach(() => {
  ui.page = null;
});

const row = () => homeRows().find((r) => r.id === items[0]!.id)!;
const keeps = () => mock.calls.filter((c) => c.cmd === 'work_attempt_keep');

function mount() {
  const onleave = vi.fn();
  const view = render(Compare, { props: { row: row(), active: true, onleave } });
  return { onleave, view };
}

describe('Compare', () => {
  it('a digit selects with a ring and keeps nothing', async () => {
    mount();
    await dispatch('decision.choose.2');
    await tick();
    const cols = screen.getAllByTestId('compare-attempt');
    expect(cols.map((c) => c.dataset.selected)).toEqual(['false', 'true', 'false']);
    const widths = [...screen.getByTestId('compare-map').querySelectorAll('.attempt')].map((p) =>
      p.getAttribute('stroke-width'),
    );
    expect(widths).toEqual(['4', '8', '4']);
    expect(keeps()).toHaveLength(0);
  });

  it('a digit focuses the attempt it selects', async () => {
    mount();
    await dispatch('decision.choose.3');
    await tick();
    expect(screen.getAllByTestId('compare-attempt').map((c) => c.classList.contains('focus'))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('closeDiff closes an open diff and keeps the selection', async () => {
    const { view } = mount();
    await dispatch('decision.choose.2');
    await dispatch('lane.open');
    await tick();
    expect(screen.queryAllByTestId('compare-attempt')).toHaveLength(0);
    expect(view.component.closeDiff()).toBe(true);
    await tick();
    expect(screen.getAllByTestId('compare-attempt').map((c) => c.dataset.selected)).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(view.component.closeDiff()).toBe(false);
  });

  it('⌘↩ keeps the selected attempt, the toast undoes it', async () => {
    const { onleave } = mount();
    await dispatch('decision.choose.2');
    await tick();
    expect(screen.getByTestId('compare-keep').textContent?.trim()).toBe('Keep 2, drop 1 and 3');
    await dispatch('work.start');
    await vi.waitFor(() => expect(keeps().map((c) => c.args)).toEqual([{ id: items[1]!.id }]));
    await vi.waitFor(() => expect(onleave).toHaveBeenCalled());
    expect(toasts.undoId).not.toBeNull();
    toasts.undo();
    await vi.waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'work_attempts_undo')?.args).toEqual({ group: items[0]!.id }),
    );
  });

  it('a second ⌘↩ while the first runs keeps once', async () => {
    mount();
    await dispatch('decision.choose.2');
    await tick();
    await Promise.all([dispatch('work.start'), dispatch('work.start')]);
    await vi.waitFor(() => expect(keeps()).toHaveLength(1));
    expect(mock.calls.filter((c) => c.cmd === 'work_attempts_commit')).toHaveLength(0);
  });

  it('a failed attempt kept says why above the button', async () => {
    const s = sessions.byId[ids[2]!]!;
    sessions.byId[ids[2]!] = {
      ...s,
      status: 'error',
      exit_code: null,
      claude: { ...s.claude!, question: null, preview: '3 refund tests' },
    };
    mount();
    await dispatch('decision.choose.3');
    await tick();
    expect(screen.getByTestId('compare-failed').textContent?.trim()).toBe('Attempt 3 failed: 3 refund tests');
    expect(screen.getByTestId('compare-map').querySelectorAll('.buffer')).toHaveLength(1);
  });

  it('the decision panel offers Compare for a group of attempts', async () => {
    const rows = [{ ...row(), at: row().since }];
    const panel = render(DecisionPanel, {
      rows,
      now: Date.now(),
      shown: true,
      onleave: vi.fn(),
      selected: false,
      onpick: vi.fn(),
      oncurrent: vi.fn(),
    });
    const el = within(panel.container);
    expect(el.getByTestId('decision-panel').dataset.kind).toBe('keep');
    expect(el.getByTestId('decision-question').textContent).toBe('Keep one of 3 attempts');
    const options = el.getAllByTestId('decision-option');
    expect(options).toHaveLength(1);
    expect(options[0]!.textContent).toContain('Compare the attempts');
    await new Promise((r) => setTimeout(r, 300));
    options[0]!.click();
    expect(ui.page?.id).toBe(items[0]!.id);
  });
});
