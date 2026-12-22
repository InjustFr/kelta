import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, tickets, ui, work, workflowRuns } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import '../views/tools/actions';
import './actions';
import { lanes, openOf } from '../views/home/lanes';
import { homeRows } from '../views/home/rows';
import { railProjects, rowLabel } from './nav';
import Sidebar from './Sidebar.svelte';
import { updates } from './updates.svelte';

async function setup(tracker = true) {
  const created = createMockTransport({ settings: { 'app.tracker_views': tracker } });
  setTransport(created.transport);
  layout.byProject = {};
  ui.view = null;
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load()]);
  await Promise.all(projects.list.filter((p) => p.open).map((p) => layout.ensure(p.id)));
  return render(Sidebar);
}

type R = { container: HTMLElement };
const rows = (r: R) =>
  within(r.container)
    .getAllByTestId('sidebar-tab')
    .map((e) => `${e.dataset.projectId}/${e.dataset.tabId}`);
const row = (r: R, tab: string) =>
  r.container.querySelector(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`) as HTMLElement;

describe('Sidebar', () => {
  beforeEach(() => {
    projects.list = [];
    sessions.outside = {};
    workflowRuns.list = [];
  });

  it('one row per open tab across projects, layout order, Home last', async () => {
    const r = await setup();
    expect(rows(r)).toEqual([
      'shop/shop-t1',
      'shop/shop-t2',
      'shop/shop-t3',
      'billing/billing-t1',
      'billing/billing-t2',
      'kelta-tools/kt-t1',
      'kelta-tools/kt-t2',
      'home/home-t1',
      'home/home-t2',
    ]);
  });

  it('a row shows its title and status word; a shell row none', async () => {
    const r = await setup();
    const status = (tab: string) =>
      within(row(r, tab)).queryByTestId('sidebar-tab-status')?.textContent?.trim();
    expect(status('shop-t1')).toBe('Working');
    expect(status('billing-t1')).toBe('Needs you');
    expect(status('kt-t1')).toBeUndefined();
    expect(status('shop-t2')).toBeUndefined();
  });

  it('same-named rows name their project; the aria-label names title, project and state', async () => {
    const r = await setup();
    const project = (tab: string) => within(row(r, tab)).queryByTestId('sidebar-tab-project')?.textContent;
    expect(project('shop-t2')).toBe('Shop');
    expect(project('kt-t2')).toBe('Kelta tools');
    expect(project('home-t1')).toBe('Home');
    expect(project('shop-t3')).toBeUndefined();
    expect(project('shop-t1')).toBeUndefined();
    expect(row(r, 'shop-t2').getAttribute('aria-label')).toBe('Shell, Shop');
    expect(row(r, 'shop-t1').getAttribute('aria-label')).toMatch(/, Shop, Working$/);
    expect(row(r, 'billing-t1').getAttribute('aria-label')).toMatch(/, Billing, Needs you$/);
  });

  it('a work tab reads its ticket title as it loads; an editor-only tab of the item keeps its stored title', async () => {
    const r = await setup();
    const label = (tab: string) => row(r, tab).getAttribute('aria-label')!.split(',')[0];
    const item = work.all.find((w) => w.ticket && w.session_ids.length > 0)!;
    const tab = layout.byProject[item.project_id]!.tabs.find((x) => x.work_item_id === item.id)!;
    const before = label(tab.id);
    const key = ticketKey(item.ticket!);
    const ticket = { ...tickets.details[key]?.data?.ticket, title: 'Renamed upstream' } as never;
    tickets.details = {
      ...tickets.details,
      [key]: { data: { ticket }, loading: false, error: null } as never,
    };
    await waitFor(() => expect(label(tab.id)).toBe(`${item.ticket!.key} Renamed upstream`));
    expect(before).not.toBe(label(tab.id));
    const nvim = tab.root.type === 'split' ? tab.root.children[1]! : tab.root;
    expect(rowLabel({ ...tab, root: nvim })).toBe(tab.title);
  });

  it('a ticketless work tab reads its session title with no key prefix', async () => {
    const r = await setup();
    const item = work.all.find((w) => w.ticket && w.session_ids.length > 0)!;
    const tab = layout.byProject[item.project_id]!.tabs.find((x) => x.work_item_id === item.id)!;
    work.byId = { ...work.byId, [item.id]: { ...item, ticket: null } };
    expect(rowLabel(tab)).not.toMatch(/^(wip|#\d+) /);
    await waitFor(() => expect(row(r, tab.id).getAttribute('aria-label')).not.toMatch(/^(wip|#\d+) /));
  });

  it('arrows move focus between rows', async () => {
    const r = await setup();
    row(r, 'shop-t1').focus();
    await fireEvent.keyDown(row(r, 'shop-t1'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row(r, 'shop-t2'));
  });

  it('the row menu closes a project; Home rows have no such item', async () => {
    const r = await setup();
    await fireEvent.contextMenu(row(r, 'kt-t1'));
    expect(r.getByRole('menuitem', { name: 'Close project' })).toBeTruthy();
    await fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(r.queryByRole('menuitem', { name: 'Close project' })).toBeNull());
    await fireEvent.contextMenu(row(r, 'home-t1'));
    expect(r.getByRole('menuitem', { name: 'Close' })).toBeTruthy();
    expect(r.queryByRole('menuitem', { name: 'Close project' })).toBeNull();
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

describe('Sidebar beside a page', () => {
  let mock: MockControls;

  async function page(id: string | null = null, current: string | null = id) {
    const created = createMockTransport({ settings: { 'app.tracker_views': true } });
    mock = created.controls;
    setTransport(created.transport);
    layout.byProject = {};
    await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
    await Promise.all(projects.list.filter((p) => p.open).map((p) => layout.ensure(p.id)));
    ui.view = 'overview';
    ui.page = id ? { id, title: id } : { id: 'none', title: 'none' };
    ui.pageRow = current;
    return render(Sidebar);
  }

  afterEach(() => {
    ui.view = null;
    ui.page = null;
    ui.pageRow = null;
  });

  const ids = (r: R) =>
    within(r.container)
      .queryAllByTestId('sidebar-session')
      .map((e) => e.dataset.id);
  const sess = (r: R, id: string) =>
    r.container.querySelector(`[data-testid="sidebar-session"][data-id="${id}"]`) as HTMLElement;
  const SHOP_WORKING = '0199a6b2-0000-7000-8000-000000000001';
  const BILLING_NEEDS = '0199a6b2-0000-7000-8000-000000000005';

  it("lists Home's open rows in Home's order, grouped by project, without terminals", async () => {
    const r = await page();
    const now = Date.now();
    const expected = lanes(
      homeRows(now).map((x) => ({ ...x, at: x.since })),
      railProjects(),
      now,
    ).flatMap(openOf);
    expect(ids(r)).toEqual(expected.map((x) => x.id));
    expect(within(r.container).queryAllByTestId('sidebar-tab')).toHaveLength(0);
    expect(
      within(r.container)
        .getAllByTestId('sidebar-project')
        .map((e) => e.textContent),
    ).toEqual(['Shop', 'Billing', 'Kelta tools']);
    expect(r.getByRole('navigation').getAttribute('aria-label')).toBe('Sessions');
  });

  it('an idle plain session has no status; a plain question reads Asks you; a failed run Failed', async () => {
    const r = await page();
    workflowRuns.list = [];
    const status = (id: string) => within(sess(r, id)).queryByTestId('sidebar-session-status')?.textContent;
    await waitFor(() => expect(status(BILLING_NEEDS)).toBe('Asks you'));
    expect(status('0199a6b2-0000-7000-8000-000000000008')).toBeUndefined();
    await workflowRuns.load();
    await waitFor(() => expect(status('wf_f6a7b8c9')).toBe('Failed'));
  });

  it('marks the row the page resolved to, and none when it is not listed', async () => {
    const r = await page(SHOP_WORKING);
    expect(sess(r, SHOP_WORKING).getAttribute('aria-current')).toBe('page');
    expect(r.container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    ui.pageRow = 'wf_f6a7b8c9';
    await waitFor(() => expect(sess(r, 'wf_f6a7b8c9').getAttribute('aria-current')).toBe('page'));
    ui.pageRow = 'wf_c3d4e5f6';
    await waitFor(() => expect(r.container.querySelectorAll('[aria-current="page"]')).toHaveLength(0));
  });

  it('clicking a row opens its page in place', async () => {
    const r = await page(SHOP_WORKING);
    await fireEvent.click(sess(r, BILLING_NEEDS));
    expect(ui.page?.id).toBe(BILLING_NEEDS);
  });

  it('row menu: a live session has Stop, Stop and close and Close project; a run only Close project', async () => {
    const r = await page(SHOP_WORKING);
    const items = () => r.queryAllByRole('menuitem').map((e) => e.textContent?.trim());
    const live = homeRows().find(
      (x) => x.session?.lifecycle === 'live' && !x.run && x.project && !x.project.builtin,
    )!;
    await fireEvent.contextMenu(sess(r, live.id));
    expect(items()).toEqual(expect.arrayContaining(['Stop', 'Stop and close', 'Close project']));
    expect(items()).not.toContain('Close');
    expect(items()).not.toContain('Move to new window');
    await fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(items()).toEqual([]));
    await fireEvent.contextMenu(sess(r, 'wf_f6a7b8c9'));
    expect(items()).toEqual(['Close project']);
  });

  it('nothing open: one line and the footer', async () => {
    const r = await page();
    mock.state.sessions.length = 0;
    await sessions.load();
    workflowRuns.list = [];
    work.byId = {};
    await waitFor(() => expect(r.getByTestId('sidebar-empty').textContent).toBe('No open sessions'));
    expect(r.getByTestId('sidebar-footer')).toBeTruthy();
  });

  it('rows keep their places while the pointer is over the list', async () => {
    const r = await page();
    const before = ids(r);
    expect(before.indexOf(SHOP_WORKING)).toBeGreaterThan(0);
    await fireEvent.pointerEnter(r.getByTestId('sidebar-list'));
    mock.state.sessions.find((x) => x.id === SHOP_WORKING)!.status = 'needs_input';
    await sessions.load();
    await waitFor(() => expect(sess(r, SHOP_WORKING).dataset.state).toBe('needs'));
    expect(ids(r)).toEqual(before);
    await fireEvent.pointerLeave(r.getByTestId('sidebar-list'));
    await waitFor(() => expect(ids(r)).not.toEqual(before));
  });

  it('the row menu opens outside the nav, so it keeps its own ink', async () => {
    const r = await page(SHOP_WORKING);
    await fireEvent.contextMenu(sess(r, 'wf_f6a7b8c9'));
    expect(r.getByRole('navigation').contains(r.getByRole('menuitem', { name: /Close project/ }))).toBe(
      false,
    );
  });

  it('Close project on the active project keeps the page open', async () => {
    const r = await page(SHOP_WORKING);
    const live = homeRows().find((x) => x.project && !x.project.builtin && !x.run)!;
    await projects.activate(live.project!.id);
    await fireEvent.contextMenu(sess(r, live.id));
    await fireEvent.click(r.getByRole('menuitem', { name: /Close project/ }));
    await waitFor(() => expect(projects.byId(live.project!.id)?.open).toBe(false));
    expect(ui.view).toBe('overview');
    expect(ui.page?.id).toBe(SHOP_WORKING);
  });

  it('scrolls to the current row when it changes, not on every update', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const r = await page(SHOP_WORKING);
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    mock.state.sessions.find((x) => x.id === BILLING_NEEDS)!.title = 'renamed';
    await sessions.load();
    await waitFor(() => expect(sess(r, BILLING_NEEDS).title).toContain('renamed'));
    expect(scroll).toHaveBeenCalledTimes(1);
    ui.pageRow = BILLING_NEEDS;
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2));
  });

  it('a focused row that goes away hands focus to the nearest remaining row, else the page', async () => {
    const r = await page(SHOP_WORKING);
    workflowRuns.list = [];
    await waitFor(() => expect(ids(r).every((id) => !id?.startsWith('wf_'))).toBe(true));
    const [first, second] = ids(r) as string[];
    expect(mock.state.sessions.some((x) => x.id === first)).toBe(true);
    sess(r, first).focus();
    mock.state.sessions = mock.state.sessions.filter((x) => x.id !== first);
    await sessions.load();
    await waitFor(() => expect(document.activeElement).toBe(sess(r, second)));
  });
});
