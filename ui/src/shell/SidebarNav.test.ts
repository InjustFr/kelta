import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, tickets, ui, work, workflowRuns } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import '../views/tools/actions';
import './actions';
import { rowLabel } from './nav';
import Sidebar from './Sidebar.svelte';
import { updates } from './updates.svelte';

/** Every open layout loaded (as the shell preloads them). */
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
    expect(status('kt-t1')).toBe('Your turn');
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
