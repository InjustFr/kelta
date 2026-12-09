import { render, screen, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Tab } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, work } from '$lib/stores';

import { info } from './info.svelte';
import { hasInfo } from '../../shell/nav';
import InfoDrawer from './InfoDrawer.svelte';

let mock: MockControls;

async function setup(opts: Parameters<typeof createMockTransport>[0] = {}): Promise<Tab> {
  const created = createMockTransport(opts);
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  layout.byProject = {};
  await Promise.all([work.load(), sessions.load(), projects.load(), settings.load()]);
  return structuredClone(mock.state.layouts.shop!.tabs.find((t) => t.id === 'shop-t1')!);
}

beforeEach(() => localStorage.clear());

describe('Info drawer', () => {
  it('every section heading has its §6.4 icon and word; tracker views off shows no stage or Ticket', async () => {
    const tab = await setup();
    render(InfoDrawer, { props: { projectId: 'shop', tab } });
    const drawer = await screen.findByTestId('info-drawer');
    for (const [id, word] of [
      ['info-tasks', 'Tasks'],
      ['info-files', 'Files touched'],
      ['info-runs', 'Workflow runs'],
      ['info-worktree', 'Worktree and branch'],
      ['info-model', 'Model'],
      ['info-spend', 'Spend'],
    ] as const) {
      const title = within(drawer).getByTestId(id).querySelector('summary .title')!;
      expect(title.textContent).toContain(word);
      expect(title.querySelectorAll('.k-icon')).toHaveLength(1);
    }
    expect(within(drawer).getByTestId('info-tasks').querySelectorAll('li')).toHaveLength(5);
    expect(screen.queryByTestId('work-header')).toBeNull();
    expect(screen.queryByTestId('story-ticket')).toBeNull();
  });

  it('a Claude tab without a work item gets the drawer', async () => {
    const tab = await setup();
    render(InfoDrawer, { props: { projectId: 'shop', tab: { ...tab, work_item_id: null } } });
    expect(await screen.findByTestId('info-tasks')).toBeTruthy();
    expect(screen.getByTestId('info-worktree').querySelector('.path')!.textContent).toBe(
      mock.state.sessions[0]!.cwd,
    );
  });

  it('tracker views on: the line track, then Ticket, Changes and Pull request', async () => {
    const tab = await setup({ settings: { 'app.tracker_views': true } });
    render(InfoDrawer, { props: { projectId: 'shop', tab } });
    const header = await screen.findByTestId('work-header');
    expect(header.querySelector('[data-testid="line-track"]')).toBeTruthy();
    expect(screen.getByTestId('story-ticket').querySelectorAll('summary .k-icon')).toHaveLength(1);
    expect(screen.getByTestId('story-changes')).toBeTruthy();
    expect(screen.getByTestId('story-pr')).toBeTruthy();
  });

  it('open state per tab, kept under the Story panel key', async () => {
    info.toggle('tab-x');
    expect(info.isOpen('tab-x')).toBe(true);
    expect(info.isOpen('tab-y')).toBe(false);
    expect(JSON.parse(localStorage.getItem('kelta.story.v1')!).open['tab-x']).toBe(true);
    // A legacy Story panel payload (width + open) still reads as open.
    localStorage.setItem('kelta.story.v1', JSON.stringify({ width: 404, open: { 'tab-z': true } }));
    vi.resetModules();
    const { info: fresh } = await import('./info.svelte');
    expect(fresh.isOpen('tab-z')).toBe(true);
  });

  it('follows the open state another window stores', () => {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'kelta.story.v1',
        newValue: JSON.stringify({ open: { 'tab-w': true } }),
      }),
    );
    expect(info.isOpen('tab-w')).toBe(true);
  });

  it('serves a tab whose Claude session exited', async () => {
    const tab = await setup();
    mock.state.sessions.forEach((s) => (s.lifecycle = 'exited'));
    await sessions.load();
    expect(hasInfo({ ...tab, work_item_id: null })).toBe(true);
  });
});
