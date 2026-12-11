import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { activeTab, movePane } from '$lib/layout';
import { layout, projects, reviews, sessions, toasts, ui, work, workflowRuns } from '$lib/stores';

import { info } from '../views/work/info.svelte';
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
  openContent,
  openNotification,
  openTerminals,
  openRuns,
  openView,
  railProjects,
  requestCloseTab,
  revealSession,
  selectRow,
  sidebarRows,
  splitFocused,
  tabState,
  toggleZoomFocused,
  viewKey,
} from './nav';

const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
const SHOP_SHELL = '0199a6b2-0000-7000-8000-000000000003';
const SHOP_TOOL = '0199a6b2-0000-7000-8000-000000000004';
const BILLING_CLAUDE = '0199a6b2-0000-7000-8000-000000000005';

let mock: MockControls;
const A = (n: string) => `0199a6b2-0000-7000-8000-00000000${n}`;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  layout.byProject = {};
  reviews.lists = {};
  ui.view = null;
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

  it('tabState (#573): a Claude tab takes its most urgent state; a shell tab none, or Failed when it exited with an error', async () => {
    await Promise.all(['billing', 'kelta-tools'].map((id) => layout.ensure(id)));
    const tab = (project: string, id: string) => layout.get(project)!.tabs.find((t) => t.id === id)!;
    expect(tabState(tab('shop', 'shop-t1'))).toBe('working');
    expect(tabState(tab('billing', 'billing-t1'))).toBe('needs');
    expect(tabState(tab('kelta-tools', 'kt-t1'))).toBeNull();
    expect(tabState(tab('shop', 'shop-t2'))).toBeNull();
    sessions.upsert({ ...sessions.get(A('0003'))!, exit_code: 1 });
    expect(tabState(tab('shop', 'shop-t2'))).toBe('failed');
  });

  it('cycleTab follows sidebarRows across projects, wraps at both ends', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    const at = () => [projects.activeId, currentTab()!.id];
    const ids = () => sidebarRows().map((r) => [r.project, r.tab.id]);
    const walk = (delta: 1 | -1) => {
      const seen = [at()];
      for (let i = 1; i < sidebarRows().length; i++) {
        cycleTab(delta);
        seen.push(at());
      }
      return seen;
    };
    const first = sidebarRows()[0]!;
    const last = sidebarRows().at(-1)!;
    selectRow(first.project, first.tab.id);
    expect(walk(1)).toEqual(ids());
    cycleTab(1); // wraps to the first
    expect(at()).toEqual([first.project, first.tab.id]);
    cycleTab(-1); // wraps to the last
    expect(at()).toEqual([last.project, last.tab.id]);
    expect(walk(-1)).toEqual(ids().reverse());
  });

  it('⌘3 (project.goto.3) opens the third open terminal, from Home too (#655)', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    openView('overview');
    gotoRailRow(3);
    expect([ui.view, projects.activeId, currentTab()!.id]).toEqual([null, 'shop', 'shop-t3']);
    expect(sidebarRows()[2]).toMatchObject({ project: 'shop', tab: { id: 'shop-t3' } });
  });

  it('Terminals (#655): from Home back to the active project', async () => {
    openView('overview');
    openTerminals();
    expect([ui.view, projects.activeId]).toEqual([null, 'shop']);
  });

  it('records the project switch measure', async () => {
    await activateProject('billing');
    await Promise.resolve();
    expect(performance.getEntriesByName('kelta.project_switch').length).toBeGreaterThan(0);
  });

  it('goto N follows the sidebar tab rows, tab next/prev walk every row and wrap around', async () => {
    await Promise.all(['billing', 'kelta-tools', 'home'].map((id) => layout.ensure(id)));
    const at = () => [projects.activeId, currentTab()!.id];
    gotoRailRow(4); // sidebar rows: shop's 3 tabs, then billing-t1
    expect(at()).toEqual(['billing', 'billing-t1']);
    gotoRailRow(10); // no such row: unchanged
    expect(at()).toEqual(['billing', 'billing-t1']);
    cycleTab(1);
    expect(at()).toEqual(['billing', 'billing-t2']);
    cycleTab(1);
    expect(at()).toEqual(['kelta-tools', 'kt-t1']);
    cycleTab(-1);
    expect(at()).toEqual(['billing', 'billing-t2']);
    selectRow('home', 'home-t2');
    cycleTab(1);
    expect(at()).toEqual(['shop', 'shop-t1']);
    cycleTab(-1);
    expect(at()).toEqual(['home', 'home-t2']);
    // From a global view the next row is the first one.
    openView('now');
    cycleTab(1);
    expect([ui.view, ...at()]).toEqual([null, 'shop', 'shop-t1']);
  });

  it('project cycling follows the rail order and wraps around', async () => {
    await activateProject('billing');
    cycleProject(1);
    expect(projects.activeId).toBe('kelta-tools');
    cycleProject(1);
    expect(projects.activeId).toBe('home');
    cycleProject(1);
    expect(projects.activeId).toBe('shop');
    cycleProject(-1);
    expect(projects.activeId).toBe('home');
  });

  it('leaves a global view when a project is activated, even the active one', async () => {
    ui.view = 'now';
    await activateProject('shop');
    expect(ui.view).toBeNull();
  });

  it('a global view keeps the active project; next/prev from it go to the first/last project', () => {
    openView('tickets');
    expect(ui.view).toBe('tickets');
    expect(projects.activeId).toBe('shop');
    cycleProject(-1);
    expect([ui.view, projects.activeId]).toEqual([null, 'home']);
    openView('reviews');
    cycleProject(1);
    expect([ui.view, projects.activeId]).toEqual([null, 'shop']);
  });
});

describe('viewKey', () => {
  it('is the global view, else project/tab, else null before the layouts load', async () => {
    await activateProject('shop');
    expect(viewKey()).toBe(`shop/${currentTab()!.id}`);
    openView('now');
    expect(viewKey()).toBe('now');
    layout.byProject = {};
    ui.view = null;
    expect(viewKey()).toBeNull();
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
    const closing = closeFocusedPane(); // shop-p1 (Claude) leaves the layout but keeps running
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

  it('a split from a global view shows the active project with the new pane', async () => {
    openView('tickets');
    await splitFocused('row');
    expect(ui.view).toBeNull();
    expect(calls('session_spawn')).toHaveLength(1);
  });

  it('toggles zoom on the focused pane', () => {
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).toBe(currentTab()!.focused_pane);
    toggleZoomFocused();
    expect(currentTab()!.zoomed_pane).toBeNull();
  });

  it('opening runs reveals the session tab with its Info drawer open', async () => {
    await openRuns(SHOP_CLAUDE);
    expect(info.isOpen(currentTab()!.id)).toBe(true);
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

  it('cycles tabs with wrap-around', () => {
    expect(currentTab()!.id).toBe('shop-t1');
    cycleTab(-1);
    expect(currentTab()!.id).toBe('shop-t3');
    cycleTab(1);
    expect(currentTab()!.id).toBe('shop-t1');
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
