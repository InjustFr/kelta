import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { dispatch } from '$lib/actions';
import {
  activeTab,
  addTab,
  allPanes,
  makeTab,
  setDetached,
  focusPane,
  movePane,
  pane,
  paneSession,
  splitPane,
  updateTab,
} from '$lib/layout';
import { layout, projects, reviews, sessions, toasts, ui, work, workflowRuns } from '$lib/stores';

import { openPage, openRow, pageOfTab, tabRowId } from '../views/home/rows';

import { openContent as openInProject } from '../views/work/nav';

import './actions';
import { columnBase, columnLanes, columnRows, holdColumn, releaseColumn } from './column.svelte';
import { confirms } from './confirm.svelte';
import {
  activateProject,
  closeFocusedPane,
  currentTab,
  cycleProject,
  detachPaneToWindow,
  cycleTab,
  focusedSessionId,
  gotoRailRow,
  pageRow,
  pageTab,
  panesOnScreen,
  openTabPage,
  openContent,
  openNotification,
  openView,
  railProjects,
  requestCloseTab,
  revealSession,
  splitFocused,
  toggleFocusedPaneWindow,
  toggleZoomFocused,
  viewKey,
} from './nav';

const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
const SHOP_SHELL = '0199a6b2-0000-7000-8000-000000000003';
const SHOP_TOOL = '0199a6b2-0000-7000-8000-000000000004';
const BILLING_CLAUDE = '0199a6b2-0000-7000-8000-000000000005';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  for (const s of mock.state.sessions)
    if (s.id === SHOP_CLAUDE || s.id === BILLING_CLAUDE) s.hosts_run = false;
  layout.byProject = {};
  reviews.lists = {};
  ui.view = 'overview';
  ui.page = null;
  ui.pagePanes = true;
  toasts.clear();
  await Promise.all([projects.load(), sessions.load(), work.load()]);
  await layout.ensure('shop');
});

const calls = (cmd: string) => mock.calls.filter((c) => c.cmd === cmd);
describe('projects', () => {
  it('rail order: open projects in list order, Home last', () => {
    expect(railProjects().map((p) => p.id)).toEqual(['shop', 'billing', 'kelta-tools', 'home']);
  });

  it('activates a project without killing or detaching anything', async () => {
    await activateProject('billing');
    expect(projects.activeId).toBe('billing');
    expect(layout.get('billing')).not.toBeNull();
    expect(calls('session_kill')).toEqual([]);
    expect(calls('session_detach')).toEqual([]);
    expect(calls('project_activate')).toHaveLength(1);
  });

  it('cycleTab walks the column rows across projects, wraps at both ends', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    const rows = () => columnRows();
    const at = () => ui.page?.id;
    openView('overview');
    await openRow(rows()[0]!);
    const ids = rows().map((r) => r.id);
    const seen = [at()];
    for (let i = 1; i < ids.length; i++) {
      cycleTab(1);
      seen.push(at());
    }
    expect(seen).toEqual(ids);
    cycleTab(1);
    expect(at()).toBe(ids[0]);
    cycleTab(-1);
    expect(at()).toBe(ids.at(-1));
  });

  it('⌘3 (project.goto.3) opens the third column row, from Home too (#655)', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    openView('overview');
    const third = columnRows()[2]!;
    gotoRailRow(3);
    expect(ui.view).toBe('overview');
    expect(ui.page?.id).toBe(third.id);
    expect(projects.activeId).toBe(third.project!.id);
    gotoRailRow(99);
    expect(ui.page?.id).toBe(third.id);
  });

  it('the page of a session moved to the background gives it a tab again', async () => {
    openTabPage('shop', 'shop-t1');
    const row = pageRow()!;
    layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.filter((t) => t.id !== 'shop-t1'),
      active_tab: null,
    }));
    openPage(row);
    expect(currentTab('shop')?.root).toMatchObject({ content: { session_id: SHOP_CLAUDE } });
    expect(pageTab()?.tab.id).toBe(layout.get('shop')!.active_tab);
  });

  it('from a run page, next goes to the first column row and previous to the last', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    await workflowRuns.load();
    const ids = columnRows().map((r) => r.id);
    expect(ids).not.toContain('wf_f6a7b8c9');
    openView('overview');
    ui.pageRow = 'wf_f6a7b8c9';
    cycleTab(1);
    expect(ui.page?.id).toBe(ids[0]);
    cycleTab(-1);
    expect(ui.page?.id).toBe(ids.at(-1));
    ui.pageRow = null;
  });

  it('a page resolves to its tab: Claude row, then item row, then the tab on its own', async () => {
    await layout.ensure('billing');
    const claude = pageOfTab('shop', 'shop-t1')!;
    expect(claude.session?.id).toBe(SHOP_CLAUDE);
    expect(pageOfTab('shop', 'shop-t2')!.id).toBe(SHOP_SHELL);
    expect(pageOfTab('shop', 'shop-t3')!.id).toBe(tabRowId('shop', 'shop-t3'));
    openTabPage('shop', 'shop-t3');
    expect(pageTab()).toMatchObject({ project: 'shop', tab: { id: 'shop-t3' } });
    expect(pageRow()?.terminal).toContain('Diagnostics');
    expect(projects.activeId).toBe('shop');
    expect(activeTab(layout.get('shop')!)!.id).toBe('shop-t3');
  });

  it('two shells, an exited Claude, an item without Claude and a work_item pane each resolve to one page', async () => {
    await layout.ensure('billing');
    const two = () => layout.get('shop')!.tabs.find((t) => t.id === 'shop-t2')!;
    for (const p of allPanes(two().root)) {
      layout.update('shop', (l) => focusPane(l, 'shop-t2', p.id));
      expect(pageOfTab('shop', 'shop-t2')!.id).toBe(paneSession(p));
    }

    const exited = sessions.get(BILLING_CLAUDE)!;
    sessions.byId[BILLING_CLAUDE] = { ...exited, lifecycle: 'exited', status_at_ms: 0 };
    expect(pageOfTab('billing', 'billing-t1')!.session?.id).not.toBe(BILLING_CLAUDE);

    const item = work.all.find((w) => w.project_id === 'shop' && w.state.kind !== 'finished')!;
    const tab = () => layout.get('shop')!.tabs.find((t) => t.id === 'shop-t1')!;
    layout.update('shop', (l) =>
      updateTab(l, 'shop-t1', (t) => ({
        ...t,
        work_item_id: item.id,
        root: splitPane(t.root, 'shop-p1', 'row', pane({ kind: 'work_item', id: item.id }, 'wi')),
      })),
    );
    expect(pageOfTab('shop', 'shop-t1')!.session?.id).toBe(SHOP_CLAUDE);

    delete sessions.byId[SHOP_CLAUDE];
    work.upsert({ ...item, state: { kind: 'failed', step: 'claude', message: 'boom' } });
    expect(allPanes(tab().root).length).toBeGreaterThan(1);
    expect(pageOfTab('shop', 'shop-t1')!.id).toBe(item.id);
  });

  it('a held column keeps its order for ⌘N and next / previous session', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    holdColumn(columnLanes(columnBase()));
    const rows = columnRows();
    const claude = sessions.get(SHOP_CLAUDE)!;
    sessions.byId[SHOP_CLAUDE] = { ...claude, status: 'needs_input', attention: 'needs_input' };
    expect(columnRows().map((r) => r.id)).toEqual(rows.map((r) => r.id));
    gotoRailRow(1);
    expect(ui.page?.id).toBe(rows[0]!.id);
    cycleTab(1);
    expect(ui.page?.id).toBe(rows[1]!.id);
    releaseColumn();
    sessions.byId[SHOP_CLAUDE] = claude;
  });

  it('opening a page makes its tab the project active tab and keeps both', async () => {
    await layout.ensure('billing');
    openTabPage('billing', 'billing-t1');
    expect([projects.activeId, ui.page?.id]).toEqual(['billing', pageOfTab('billing', 'billing-t1')!.id]);
    expect(layout.get('billing')!.active_tab).toBe('billing-t1');
  });

  it('pane commands do nothing on Home and act on the page tab otherwise', async () => {
    openView('overview');
    ui.pagePanes = false;
    expect(panesOnScreen()).toBe(false);
    const before = JSON.stringify(layout.get('shop'));
    await splitFocused('row');
    toggleZoomFocused();
    await closeFocusedPane();
    await toggleFocusedPaneWindow();
    await dispatch('session.restart');
    expect(JSON.stringify(layout.get('shop'))).toBe(before);
    expect(calls('session_spawn')).toEqual([]);
    expect(calls('session_restart')).toEqual([]);
    expect(calls('window_detach')).toEqual([]);
    expect(confirms.current).toBeNull();
    openTabPage('shop', 'shop-t1', true);
    ui.pagePanes = true;
    expect(panesOnScreen()).toBe(true);
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).toBe(currentTab()!.focused_pane);
  });

  it('records the project switch measure', async () => {
    await activateProject('billing');
    await Promise.resolve();
    expect(performance.getEntriesByName('kelta.project_switch').length).toBeGreaterThan(0);
  });

  it('project cycling goes to the next open project with a tab, on its active tab page', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    await activateProject('shop');
    cycleProject(1);
    expect(projects.activeId).toBe('billing');
    expect(ui.page?.id).toBe(pageOfTab('billing', 'billing-t1')!.id);
    cycleProject(-1);
    expect(projects.activeId).toBe('shop');
    cycleProject(-1);
    expect(projects.activeId).toBe('home');
  });

  it('activating a project opens the page of its active tab, or Home when it has none', async () => {
    ui.view = 'now';
    await activateProject('shop');
    expect(ui.view).toBe('overview');
    expect(ui.page?.id).toBe(pageOfTab('shop', 'shop-t1')!.id);
    await layout.ensure('billing');
    layout.update('billing', (l) => ({ ...l, tabs: [], active_tab: null }));
    await activateProject('billing');
    expect([ui.view, ui.page]).toEqual(['overview', null]);
  });

  it('a global view keeps the active project', () => {
    openView('tickets');
    expect(ui.view).toBe('tickets');
    expect(projects.activeId).toBe('shop');
  });
});

describe('viewKey', () => {
  it('is the global view, or overview/<page> on a page', async () => {
    await activateProject('shop');
    expect(viewKey()).toBe(`overview/${ui.page!.id}`);
    openView('now');
    expect(viewKey()).toBe('now');
    openView('overview');
    expect(viewKey()).toBe('overview');
  });
});

describe('sessions', () => {
  it('reveals a session of another project: project, tab and pane', async () => {
    expect(await revealSession(BILLING_CLAUDE)).toBe(true);
    expect(projects.activeId).toBe('billing');
    expect(focusedSessionId()).toBe(BILLING_CLAUDE);
  });

  it('reveals a session in another tab of the same project', async () => {
    const shell = '0199a6b2-0000-7000-8000-000000000003';
    await revealSession(shell);
    expect(currentTab()!.id).toBe('shop-t2');
    expect(focusedSessionId()).toBe(shell);
  });

  it('raises the window of a detached tab instead of activating the project', async () => {
    const shell = '0199a6b2-0000-7000-8000-000000000003';
    layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.map((t) => (t.id === 'shop-t2' ? { ...t, detached: true } : t)),
    }));
    await revealSession(shell);
    expect(calls('window_detach')).toHaveLength(1);
    expect(currentTab()!.id).not.toBe('shop-t2');
  });

  it('opens a background session in a new tab', async () => {
    const closing = closeFocusedPane();
    await Promise.resolve();
    confirms.answer('background');
    await closing;
    expect(layout.get('shop')!.tabs[0]!.root.type).toBe('pane');
    const tabs = layout.get('shop')!.tabs.length;
    await revealSession(SHOP_CLAUDE);
    expect(layout.get('shop')!.tabs).toHaveLength(tabs + 1);
    expect(focusedSessionId()).toBe(SHOP_CLAUDE);
    expect(calls('session_kill')).toEqual([]);
  });

  it('a clicked notification on a cold store waits for the runs and sessions before routing (#647)', async () => {
    sessions.byId = {};
    workflowRuns.list = [];
    await openNotification({ project_id: 'shop', session_id: SHOP_CLAUDE, run_id: 'wf_b2c3d4e5' });
    expect(workflowRuns.list.some((r) => r.run_id === 'wf_b2c3d4e5')).toBe(true);
    await openNotification({ project_id: 'billing', session_id: BILLING_CLAUDE, run_id: null });
    expect(focusedSessionId()).toBe(BILLING_CLAUDE);
  });

  it('a clicked notification with a run selects its row on Home (#647, #658)', async () => {
    await openNotification({ project_id: 'shop', session_id: SHOP_CLAUDE, run_id: 'wf_b2c3d4e5' });
    expect(ui.view).toBe('overview');
    expect(ui.select).toEqual({ view: 'overview', key: 'wf_b2c3d4e5' });
  });

  it('a clicked notification with a session reveals it (#647)', async () => {
    await openNotification({ project_id: 'billing', session_id: BILLING_CLAUDE, run_id: null });
    expect(projects.activeId).toBe('billing');
    expect(focusedSessionId()).toBe(BILLING_CLAUDE);
  });

  it('a clicked notification for a gone session opens its project (#647)', async () => {
    await openNotification({ project_id: 'billing', session_id: 'gone', run_id: null });
    expect(projects.activeId).toBe('billing');
  });
});

describe('panes and tabs', () => {
  it('splits the focused pane with a shell in the same directory', async () => {
    const before = activeTab(layout.get('shop')!)!;
    await splitFocused('column');
    const spawn = calls('session_spawn')[0]!.args as { req: { cwd: string; kind: { type: string } } };
    expect(spawn.req.kind).toEqual({ type: 'shell' });
    expect(spawn.req.cwd).toBe(sessions.get(SHOP_CLAUDE)!.cwd);
    const after = activeTab(layout.get('shop')!)!;
    expect(after.id).toBe(before.id);
    expect(JSON.stringify(after.root)).not.toBe(JSON.stringify(before.root));
    expect(after.focused_pane).not.toBe(before.focused_pane);
  });

  it('a split on a page with hidden panes asks to show them, on a global view it does nothing', async () => {
    openView('tickets');
    await splitFocused('row');
    expect(calls('session_spawn')).toEqual([]);
    openTabPage('shop', 'shop-t1');
    ui.pagePanes = false;
    ui.pageTerm = false;
    await splitFocused('row');
    expect(ui.pageTerm).toBe(true);
    expect(calls('session_spawn')).toEqual([]);
  });

  it('toggles zoom on the focused pane', () => {
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).toBe(currentTab()!.focused_pane);
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).toBeNull();
  });

  it('closing the last pane of a tab closes the tab, never a process', async () => {
    const tabs = layout.get('shop')!.tabs.length;
    for (let i = 0; i < 2; i++) {
      const closing = closeFocusedPane();
      await Promise.resolve();
      confirms.answer('background');
      await closing;
    }
    expect(layout.get('shop')!.tabs).toHaveLength(tabs - 1);
    expect(calls('session_kill')).toEqual([]);
  });

  it('closing a pane with a live session asks: kill, background or cancel', async () => {
    const pane = currentTab()!.focused_pane;
    const cancel = closeFocusedPane();
    await Promise.resolve();
    expect(confirms.current?.actions.map((a) => a.id)).toEqual(['background', 'kill']);
    confirms.answer(null);
    await cancel;
    expect(currentTab()!.focused_pane).toBe(pane);

    const kill = closeFocusedPane();
    await Promise.resolve();
    confirms.answer('kill');
    await kill;
    expect(calls('session_kill').map((c) => (c.args as { id: string }).id)).toEqual([SHOP_CLAUDE]);
  });

  it('the close key leaves Settings and touches no hidden pane', async () => {
    const pane = currentTab()!.focused_pane;
    ui.settings = { section: null };
    await closeFocusedPane();
    expect(ui.settings).toBeNull();
    expect(confirms.current).toBeNull();
    expect(currentTab()!.focused_pane).toBe(pane);
    expect(layout.get('shop')!.tabs).toHaveLength(3);
  });

  it('closing a pane whose session exited does not ask', async () => {
    sessions.upsert({ ...sessions.get(SHOP_CLAUDE)!, lifecycle: 'exited' });
    await closeFocusedPane();
    expect(confirms.current).toBeNull();
    expect(layout.get('shop')!.tabs[0]!.root.type).toBe('pane');
  });

  it('closing a pane whose session exited or is dormant removes the session without asking', async () => {
    sessions.upsert({ ...sessions.get(SHOP_CLAUDE)!, lifecycle: 'dormant' });
    await closeFocusedPane();
    expect(confirms.current).toBeNull();
    expect(calls('session_kill').map((c) => (c.args as { id: string }).id)).toEqual([SHOP_CLAUDE]);
  });

  it('closing a pane whose session exited removes the session', async () => {
    sessions.upsert({ ...sessions.get(SHOP_CLAUDE)!, lifecycle: 'exited' });
    await closeFocusedPane();
    expect(calls('session_kill').map((c) => (c.args as { id: string }).id)).toEqual([SHOP_CLAUDE]);
  });

  it('openContent opens a pane in the requested project and activates it', async () => {
    await openContent('billing', { content: { kind: 'diagnostics' }, placement: 'new_tab' });
    expect(projects.activeId).toBe('billing');
    expect(currentTab()!.title).toBe('Diagnostics');
  });

  it('closing a tab with live sessions asks: keep, stop or cancel', async () => {
    const closing = requestCloseTab('shop', 'shop-t2');
    await Promise.resolve();
    expect(confirms.current?.title).toContain('Shell');
    confirms.answer(null);
    await closing;
    expect(layout.get('shop')!.tabs.map((t) => t.id)).toContain('shop-t2');

    const keep = requestCloseTab('shop', 'shop-t2');
    await Promise.resolve();
    confirms.answer('keep');
    await keep;
    expect(layout.get('shop')!.tabs.map((t) => t.id)).not.toContain('shop-t2');
    expect(calls('session_kill')).toEqual([]);

    const stop = requestCloseTab('shop', 'shop-t1');
    await Promise.resolve();
    confirms.answer('stop');
    await stop;
    expect(
      calls('session_kill')
        .map((c) => (c.args as { id: string }).id)
        .sort(),
    ).toEqual([SHOP_CLAUDE, '0199a6b2-0000-7000-8000-000000000002']);
  });

  it('closing a tab with only dormant sessions removes them without asking', async () => {
    for (const id of [SHOP_SHELL, SHOP_TOOL]) sessions.upsert({ ...sessions.get(id)!, lifecycle: 'dormant' });
    await requestCloseTab('shop', 'shop-t2');
    expect(confirms.current).toBeNull();
    expect(
      calls('session_kill')
        .map((c) => (c.args as { id: string }).id)
        .sort(),
    ).toEqual([SHOP_SHELL, SHOP_TOOL]);
  });

  it('closing a tab and keeping its live session still removes its dormant ones', async () => {
    sessions.upsert({ ...sessions.get(SHOP_TOOL)!, lifecycle: 'dormant' });
    const keep = requestCloseTab('shop', 'shop-t2');
    await Promise.resolve();
    confirms.answer('keep');
    await keep;
    expect(calls('session_kill').map((c) => (c.args as { id: string }).id)).toEqual([SHOP_TOOL]);
    const order = mock.calls.map((c) => c.cmd);
    expect(order.indexOf('layout_save')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('layout_save')).toBeLessThan(order.indexOf('session_kill'));
  });

  it('moving or detaching a pane with a dormant session never removes the session', async () => {
    sessions.upsert({ ...sessions.get(SHOP_CLAUDE)!, lifecycle: 'dormant' });
    layout.update('shop', (l) => movePane(l, { tabId: 'shop-t1', paneId: 'shop-p1' }, { tabId: 'shop-t3' }));
    await detachPaneToWindow('shop', 'shop-t3', 'shop-p1');
    expect(calls('session_kill')).toEqual([]);
    expect(sessions.get(SHOP_CLAUDE)).not.toBeNull();
  });

  it('closing a tab without processes does not ask', async () => {
    await requestCloseTab('shop', 'shop-t3');
    expect(confirms.current).toBeNull();
    expect(layout.get('shop')!.tabs.map((t) => t.id)).not.toContain('shop-t3');
  });
});

describe('a page and its tab', () => {
  it('a second tab of a listed work item has a row and a page of its own', () => {
    const item = sessions.get(SHOP_CLAUDE)!.work_item_id!;
    const second = { ...makeTab('Diagnostics', pane({ kind: 'diagnostics' })), work_item_id: item };
    layout.update('shop', (l) => addTab(l, second));
    expect(pageOfTab('shop', second.id)?.id).toBe(tabRowId('shop', second.id));
  });

  it('revealing or opening in a closed project opens it', async () => {
    await layout.ensure('kelta-tools');
    const s = sessions.all.find((x) => x.project_id === 'kelta-tools' && x.lifecycle === 'live')!;
    await projects.close('kelta-tools');
    expect(await revealSession(s.id)).toBe(true);
    expect([projects.activeId, ui.page === null]).toEqual(['kelta-tools', false]);
    await projects.close('kelta-tools');
    ui.page = null;
    await openInProject('kelta-tools', { kind: 'diagnostics' });
    expect(projects.byId('kelta-tools')!.open).toBe(true);
    expect(pageRow()?.id).toContain('tab:kelta-tools:');
  });

  it('an open with focus asks the page to show its panes', async () => {
    openTabPage('shop', 'shop-t1');
    await openContent('shop', { content: { kind: 'diagnostics' }, placement: 'split_right' });
    expect(ui.pageTerm).toBe(true);
  });

  it('pane commands skip the work_item pane a page does not draw', () => {
    const hidden = pane({ kind: 'work_item', id: 'W' });
    layout.update('shop', (l) =>
      updateTab(l, 'shop-t1', (t) => ({
        ...t,
        root: splitPane(t.root, allPanes(t.root)[0]!.id, 'row', hidden),
        focused_pane: hidden.id,
      })),
    );
    openTabPage('shop', 'shop-t1', true);
    ui.pagePanes = true;
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).not.toBeNull();
    expect(currentTab()!.zoomed_pane).not.toBe(hidden.id);
  });

  it('a detached Claude row is stepped onto without raising its window; opening it raises it', async () => {
    layout.update('shop', (l) => setDetached(l, 'shop-t1', true));
    const rows = columnRows();
    const at = rows.findIndex((r) => r.id === SHOP_CLAUDE);
    ui.pageRow = rows.at(at - 1)!.id;
    cycleTab(1);
    expect(ui.page?.id).toBe(SHOP_CLAUDE);
    expect(calls('window_detach')).toEqual([]);
    ui.page = null;
    await openRow(rows[at]!);
    expect(calls('window_detach')).toHaveLength(1);
    expect((ui.page as { id: string } | null)?.id).toBe(SHOP_CLAUDE);
    ui.pageRow = null;
  });
});
