import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, tickets, ui, work, workflowRuns } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import '../views/tools/actions';
import './actions';
import { lanes, openOf } from '../views/home/lanes';
import { homeRows } from '../views/home/rows';
import { columnRows } from './column.svelte';
import { railProjects, rowLabel } from './nav';
import Sidebar from './Sidebar.svelte';
import { updates } from './updates.svelte';

async function setup(tracker = true) {
  const created = createMockTransport({ settings: { 'app.tracker_views': tracker } });
  setTransport(created.transport);
  layout.byProject = {};
  ui.view = 'overview';
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load()]);
  await Promise.all(projects.list.filter((p) => p.open).map((p) => layout.ensure(p.id)));
  return render(Sidebar);
}

type R = { container: HTMLElement };

describe('Sidebar', () => {
  beforeEach(() => {
    projects.list = [];
    sessions.outside = {};
    workflowRuns.list = [];
  });

  it('a work tab reads its ticket title as it loads; an editor-only tab of the item keeps its stored title', async () => {
    await setup();
    const item = work.all.find((w) => w.ticket && w.session_ids.length > 0)!;
    const tab = layout.byProject[item.project_id]!.tabs.find((x) => x.work_item_id === item.id)!;
    const key = ticketKey(item.ticket!);
    const ticket = { ...tickets.details[key]?.data?.ticket, title: 'Renamed upstream' } as never;
    tickets.details = {
      ...tickets.details,
      [key]: { data: { ticket }, loading: false, error: null } as never,
    };
    await waitFor(() => expect(rowLabel(tab)).toBe(`${item.ticket!.key} Renamed upstream`));
    const nvim = tab.root.type === 'split' ? tab.root.children[1]! : tab.root;
    expect(rowLabel({ ...tab, root: nvim })).toBe(tab.title);
  });

  it('a ticketless work tab reads its session title with no key prefix', async () => {
    await setup();
    const item = work.all.find((w) => w.ticket && w.session_ids.length > 0)!;
    const tab = layout.byProject[item.project_id]!.tabs.find((x) => x.work_item_id === item.id)!;
    work.byId = { ...work.byId, [item.id]: { ...item, ticket: null } };
    expect(rowLabel(tab)).not.toMatch(/^(wip|#\d+) /);
  });

  it('footer: gauge usage line and Restart needed; Update ready and Settings live in the header', async () => {
    const r = await setup();
    const usage = r.getByTestId('sidebar-usage');
    expect(usage.textContent).toMatch(/^\s*Claude \d+\/\d+/);
    expect(usage.querySelector('use')?.getAttribute('href')).toContain('gauge');
    expect(r.queryByTestId('sidebar-restart')).toBeNull();
    settings.pendingRestart = ['claude.max_live'];
    await waitFor(() => expect(r.getByTestId('sidebar-restart').textContent).toBe('Restart needed'));
    settings.pendingRestart = [];
    updates.status = { state: { type: 'ready', version: '9.9.9' } } as typeof updates.status;
    expect(r.queryByTestId('sidebar-update')).toBeNull();
    expect(r.queryByRole('button', { name: 'Settings' })).toBeNull();
    updates.status = null;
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
    ui.view = 'overview';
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

  it("lists Home's open rows in Home's order, grouped by project, plus shells, editors and tools", async () => {
    const r = await page();
    const now = Date.now();
    const home = lanes(
      homeRows(now).map((x) => ({ ...x, at: x.since })),
      railProjects(),
      now,
    )
      .flatMap(openOf)
      .map((x) => x.id);
    expect(ids(r)).toEqual(columnRows().map((x) => x.id));
    expect(ids(r).filter((id) => home.includes(id!))).toEqual(home);
    expect(ids(r).length).toBeGreaterThan(home.length);
    expect(
      within(r.container)
        .getAllByTestId('sidebar-project')
        .map((e) => e.textContent),
    ).toEqual(['Shop', 'Billing', 'Kelta tools', 'Home']);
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

  it('a run launched by a listed session is nested and muted, and a click opens its launcher', async () => {
    const r = await page(SHOP_WORKING);
    const plain = '0199a6b2-0000-7000-8000-000000000008';
    const uuid = sessions.byId[plain]!.claude!.session_uuid;
    const live = workflowRuns.list.find((x) => x.status == null)!;
    workflowRuns.list = [{ ...live, run_id: 'wf_n', session_uuid: uuid, status: null, ticket_key: null }];
    sessions.byId[plain] = { ...sessions.byId[plain]!, hosts_run: false };
    await tick();
    const nested = columnRows().find((x) => x.launcher)!;
    const el = sess(r, nested.id);
    expect(el.dataset.nested).toBeDefined();
    expect(el.classList.contains('muted')).toBe(true);
    await fireEvent.click(el);
    expect(ui.page?.id).toBe(nested.launcher);
    const before = ids(r);
    await fireEvent.pointerEnter(r.getByTestId('sidebar-list'));
    const launcher = sessions.get(nested.launcher!)!;
    sessions.byId[launcher.id] = { ...launcher, status: 'needs_input', attention: 'needs_input' };
    await tick();
    expect(ids(r)).toEqual(before);
  });

  it('a row with a tab offers Close and Move to new window', async () => {
    const r = await page(SHOP_WORKING);
    await fireEvent.contextMenu(sess(r, SHOP_WORKING));
    expect(r.getByRole('menuitem', { name: 'Close' })).toBeTruthy();
    expect(r.getByRole('menuitem', { name: 'Move to new window' })).toBeTruthy();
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
    layout.byProject = {};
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
    const backed = (ids(r) as string[]).filter((id) => mock.state.sessions.some((x) => x.id === id));
    const [first] = backed as [string];
    sess(r, first).focus();
    mock.state.sessions = mock.state.sessions.filter((x) => x.id !== first);
    await sessions.load();
    await waitFor(() => {
      const at = document.activeElement as HTMLElement;
      expect(at.dataset.testid).toBe('sidebar-session');
      expect(at.dataset.id).not.toBe(first);
    });
  });
});
