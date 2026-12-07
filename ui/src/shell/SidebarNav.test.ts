import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, ui, work } from '$lib/stores';

import '../views/tools/actions';
import './actions';
import Sidebar from './Sidebar.svelte';
import { sidebar } from './sidebar-state.svelte';
import { updates } from './updates.svelte';

const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';

/** Every open layout loaded (as the shell preloads them). */
async function setup(tracker = true) {
  const created = createMockTransport({ settings: { 'app.tracker_views': tracker } });
  setTransport(created.transport);
  layout.byProject = {};
  ui.view = null;
  sidebar.folded = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load()]);
  await Promise.all(projects.list.filter((p) => p.open).map((p) => layout.ensure(p.id)));
  return render(Sidebar);
}

type R = { container: HTMLElement };
const group = (r: R, project: string) =>
  r.container.querySelector(`[data-testid="sidebar-group"][data-project-id="${project}"]`) as HTMLElement;
const rows = (r: R, project: string) =>
  within(group(r, project))
    .queryAllByTestId('sidebar-tab')
    .map((e) => e.dataset.tabId);
const row = (r: R, tab: string) =>
  r.container.querySelector(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`) as HTMLElement;

describe('Sidebar', () => {
  beforeEach(() => {
    projects.list = [];
    sessions.outside = {};
  });

  it('one group per open project, Home last, one row per tab in layout order', async () => {
    const r = await setup();
    expect(r.getAllByTestId('sidebar-group').map((e) => e.dataset.projectId)).toEqual([
      'shop',
      'billing',
      'kelta-tools',
      'home',
    ]);
    expect(rows(r, 'shop')).toEqual(['shop-t1', 'shop-t2', 'shop-t3']);
  });

  it('a Claude tab row shows its state icon named by the state word; others their object icon', async () => {
    const r = await setup();
    expect(within(row(r, 'shop-t1')).getByRole('img', { name: 'Working' })).toBeTruthy();
    expect(row(r, 'billing-t1').dataset.state).toBe('needs');
    expect(row(r, 'kt-t1').dataset.state).toBe('done');
    expect(row(r, 'shop-t2').dataset.state).toBeUndefined();
  });

  it('Overview counts an outside Claude session that needs input, tracker views off', async () => {
    const r = await setup(false);
    sessions.apply({
      type: 'outside.updated',
      session: {
        id: 'u1',
        cwd: '/src/shop',
        title: 'Fix checkout',
        status: 'needs_input',
        pid: 42,
        branch: null,
        ticket: null,
        preview: null,
        updated_at: '2020-01-01T00:00:00Z',
      },
    });
    await expect.poll(() => r.getByTestId('overview-needs').textContent).toBe('Needs you 2');
    sessions.apply({ type: 'outside.removed', id: 'u1' });
  });

  it('Overview counts Needs you and Failed, Workflows counts running runs', async () => {
    const r = await setup();
    expect(r.getByTestId('overview-needs').textContent).toBe('Needs you 1');
    expect(r.queryByTestId('overview-failed')).toBeNull();
    sessions.upsert({ ...sessions.get(SHOP_CLAUDE)!, status: 'error' });
    await expect.poll(() => r.getByTestId('overview-failed').textContent).toBe('Failed 1');
    expect(r.queryByTestId('workflows-running')).toBeNull();
    sessions.runs = {
      [SHOP_CLAUDE]: [
        {
          run_id: 'wf_1',
          session_id: SHOP_CLAUDE,
          name: 'pass',
          status: 'running',
          phases: [],
          duration_ms: null,
          total_tokens: null,
          total_tool_calls: null,
          result: null,
          logs: [],
        },
      ],
    };
    await expect.poll(() => r.getByTestId('workflows-running').textContent).toBe('Working 1');
  });

  it('the Tracker group shows only with app.tracker_views', async () => {
    const off = await setup(false);
    expect(off.queryByTestId('sidebar-inbox')).toBeNull();
    off.unmount();
    const on = await setup(true);
    for (const id of ['inbox', 'tickets', 'reviews']) expect(on.getByTestId(`sidebar-${id}`)).toBeTruthy();
  });

  it('a caption folds its rows; arrows move focus between entries', async () => {
    const r = await setup();
    const caption = r.container.querySelector('[data-testid="sidebar-project"][data-project-id="shop"]')!;
    await fireEvent.click(caption);
    expect(rows(r, 'shop')).toEqual([]);
    expect(caption.getAttribute('aria-expanded')).toBe('false');
    const overview = r.getByTestId('sidebar-overview');
    overview.focus();
    await fireEvent.keyDown(overview, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(r.getByTestId('sidebar-workflows'));
  });

  it('footer: gauge usage line, Restart needed, Update ready, Settings button named with its chord', async () => {
    const r = await setup();
    const usage = r.getByTestId('sidebar-usage');
    expect(usage.textContent).toMatch(/^\s*Claude \d+\/\d+/);
    expect(usage.querySelector('use')?.getAttribute('href')).toContain('gauge');
    expect(r.queryByTestId('sidebar-restart')).toBeNull();
    settings.pendingRestart = ['claude.max_live'];
    await waitFor(() => expect(r.getByTestId('sidebar-restart').textContent).toBe('Restart needed'));
    settings.pendingRestart = [];
    expect(r.queryByTestId('sidebar-update')).toBeNull();
    updates.status = { state: { type: 'ready', version: '9.9.9' } } as typeof updates.status;
    await waitFor(() =>
      expect(r.getByTestId('sidebar-update').textContent).toContain('Update ready · Restart'),
    );
    updates.status = null;
    expect(r.getByRole('button', { name: 'Settings' }).title).toMatch(/^Settings \(.+\)$/);
  });
});
