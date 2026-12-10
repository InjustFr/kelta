import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAction } from '$lib/actions';

import type { TicketDetail, UiEvent } from '$lib/gen';
import { connectUiEvents, onAnyUiEvent, resetUiEventsForTests } from '$lib/ipc/events';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { makeTab, pane } from '$lib/layout';

import { LayoutStore, LAYOUT_SAVE_DEBOUNCE_MS } from './layout.svelte';
import { PluginsStore } from './plugins.svelte';
import { ProjectsStore } from './projects.svelte';
import { ReviewsStore } from './reviews.svelte';
import { SessionsStore } from './sessions.svelte';
import { SettingsStore } from './settings.svelte';
import { TicketsStore, ticketListKey } from './tickets.svelte';
import { ToastsStore } from './toasts.svelte';
import { idle } from './loadable';
import { UiStore } from './ui.svelte';
import { LOOP_SHIPPED } from '../../views/onboarding/firstRun';
import { REFRESH_MS, WorkflowRunsStore } from './workflowRuns.svelte';
import { WorkStore } from './work.svelte';

let mock: MockControls;

beforeEach(() => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  resetUiEventsForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe('ProjectsStore', () => {
  it('loads and activates projects', async () => {
    const store = new ProjectsStore();
    await store.load();
    expect(store.list.length).toBe(4);
    expect(store.activeId).toBe('shop');
    expect(store.home?.builtin).toBe(true);
    await store.activate('billing');
    expect(store.activeId).toBe('billing');
    expect(store.list.filter((p) => p.active)).toHaveLength(1);
  });

  it('a failed switch undoes only itself: a later one that landed and its events stay', async () => {
    const store = new ProjectsStore();
    await store.load();
    const [b, c] = store.list.filter((p) => !p.active && p.open && !p.builtin).map((p) => p.id);
    const failB = mock.holdNext('project_activate');
    const pendingB = store.activate(b!);
    await flush();
    await store.activate(c!);
    store.apply({
      type: 'attention.changed',
      project_id: 'shop',
      level: 'needs_input',
      needs_input_count: 3,
      total_needs_input: 3,
    });
    failB({ code: 'internal' });
    await expect(pendingB).rejects.toMatchObject({ code: 'internal' });
    expect(store.activeId).toBe(c);
    expect(store.byId('shop')?.attention.needs_input).toBe(3);
  });

  it('a failed switch with nothing after it restores the previous project', async () => {
    const store = new ProjectsStore();
    await store.load();
    const before = store.activeId;
    const b = store.list.find((p) => p.id !== before && p.open)!;
    const fail = mock.holdNext('project_activate');
    const pending = store.activate(b.id);
    expect(store.activeId).toBe(b.id);
    fail({ code: 'internal' });
    await expect(pending).rejects.toBeTruthy();
    expect(store.activeId).toBe(before);
    expect(store.byId(b.id)?.open).toBe(b.open);
  });

  it('rolls back an optimistic activation on error', async () => {
    const store = new ProjectsStore();
    await store.load();
    mock.failNext('project_activate', { code: 'internal' });
    await expect(store.activate('billing')).rejects.toMatchObject({ code: 'internal' });
    expect(store.activeId).toBe('shop');
  });

  it('records load errors', async () => {
    const store = new ProjectsStore();
    mock.failNext('project_list', { code: 'unsupported', message: 'not implemented: project_list' });
    await expect(store.load()).rejects.toBeTruthy();
    expect(store.error?.code).toBe('unsupported');
  });

  it('reorders locally and persists', async () => {
    const store = new ProjectsStore();
    await store.load();
    const ids = store.list.map((p) => p.id).reverse();
    await store.reorder(ids);
    expect(store.list.map((p) => p.id)).toEqual(ids);
    expect(mock.calls.at(-1)).toMatchObject({ cmd: 'project_reorder' });
  });
});

describe('SessionsStore', () => {
  it('loads all sessions and filters by project', async () => {
    const store = new SessionsStore();
    await store.load();
    expect(store.all).toHaveLength(12);
    expect(store.forProject('shop')).toHaveLength(5);
    expect(store.needingInput.map((s) => s.project_id)).toEqual(['billing']);
    expect(store.next(['shop', 'billing'], null)?.project_id).toBe('billing');
  });

  it('follows session events', async () => {
    const store = new SessionsStore();
    await store.load();
    const first = store.all[0]!;
    store.apply({ type: 'session.updated', session: { ...first, name: 'renamed' } });
    expect(store.get(first.id)?.name).toBe('renamed');
    store.apply({ type: 'session.removed', id: first.id });
    expect(store.get(first.id)).toBeNull();
  });

  it('marks a session seen optimistically', async () => {
    const store = new SessionsStore();
    await store.load();
    const unseen = store.all.find((s) => !s.seen)!;
    await store.markSeen(unseen.id);
    expect(store.get(unseen.id)?.seen).toBe(true);
  });
});

describe('WorkflowRunsStore', () => {
  it('loads the recent runs of every workflow and reloads on workflow.updated', async () => {
    const store = new WorkflowRunsStore();
    await store.load();
    expect(store.list.map((r) => r.workflow)).toContain('feature-build');
    expect(store.list).toHaveLength(11);
    store.list = [];
    store.apply({ type: 'workflow.updated', run: { run_id: 'wf_1' } as never });
    await vi.waitFor(() => expect(store.list).toHaveLength(11));
  });

  const reads = () => mock.calls.filter((c) => c.cmd === 'workflow_runs_recent').length;

  it('coalesces a burst of events into two reads', async () => {
    const store = new WorkflowRunsStore();
    const release = mock.holdNext('workflow_runs_recent');
    for (let i = 0; i < 20; i++) store.apply({ type: 'workflow.updated', run: { run_id: 'wf_1' } as never });
    expect(reads()).toBe(1);
    release();
    await vi.waitFor(() => expect(store.list).toHaveLength(11));
    await flush();
    expect(reads()).toBe(2);
  });

  it('a failed newer read keeps the older successful list', async () => {
    const store = new WorkflowRunsStore();
    await store.load();
    mock.failNext('workflow_runs_recent', { code: 'internal' });
    await store.load();
    expect(reads()).toBe(2);
    expect(store.list).toHaveLength(11);
  });

  it('watch: one timer reloads while any consumer watches, none after the last release', async () => {
    vi.useFakeTimers();
    const store = new WorkflowRunsStore();
    const a = store.watch();
    const b = store.watch();
    await vi.advanceTimersByTimeAsync(0);
    const start = reads();
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(reads()).toBe(start + 1);
    a();
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(reads()).toBe(start + 2);
    b();
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS);
    expect(reads()).toBe(start + 2);
  });

  it('watch: a second release is a no-op, the count never goes negative', async () => {
    vi.useFakeTimers();
    const store = new WorkflowRunsStore();
    const a = store.watch();
    a();
    a();
    expect(vi.getTimerCount()).toBe(0);
    const b = store.watch();
    expect(vi.getTimerCount()).toBe(1);
    b();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('LayoutStore', () => {
  it('debounces saves and updates rev', async () => {
    vi.useFakeTimers();
    const store = new LayoutStore();
    const loaded = await store.load('shop');
    store.update('shop', (l) => ({ ...l, active_tab: l.tabs[1]!.id }));
    store.update('shop', (l) => ({ ...l, active_tab: l.tabs[2]!.id }));
    expect(store.isDirty('shop')).toBe(true);
    expect(mock.calls.filter((c) => c.cmd === 'layout_save')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(LAYOUT_SAVE_DEBOUNCE_MS + 1);
    await flush();
    expect(mock.calls.filter((c) => c.cmd === 'layout_save')).toHaveLength(1);
    expect(store.get('shop')?.rev).toBe(loaded.rev + 1);
    expect(store.isDirty('shop')).toBe(false);
  });

  it('closes the saved list tabs on load and hands their scope over, once (#409)', async () => {
    const shop = mock.state.layouts.shop!;
    mock.state.layouts.shop = {
      ...shop,
      tabs: [
        ...shop.tabs,
        makeTab(
          'Board',
          pane({
            kind: 'tickets',
            scope: { kind: 'project', id: 'shop' },
            view_id: null,
            mode: 'board',
            who: null,
          }),
        ),
      ],
    };
    const store = new LayoutStore();
    const closed = vi.fn();
    store.onListTabsClosed = closed;
    const loaded = await store.load('shop');
    expect(loaded.tabs.map((t) => t.id)).toEqual(shop.tabs.map((t) => t.id));
    expect(closed).toHaveBeenCalledWith({ kind: 'project', id: 'shop' });
    await store.flush('shop');
    expect(mock.state.layouts.shop!.tabs.map((t) => t.id)).toEqual(shop.tabs.map((t) => t.id));
    const again = new LayoutStore();
    again.onListTabsClosed = closed;
    await again.load('shop');
    expect(closed).toHaveBeenCalledOnce();
  });

  it('drops a saved Settings tab on load and saves the layout (#410)', async () => {
    const shop = mock.state.layouts.shop!;
    mock.state.layouts.shop = {
      ...shop,
      tabs: [...shop.tabs, makeTab('Settings', pane({ kind: 'settings', section: null }))],
    };
    const store = new LayoutStore();
    const closed = vi.fn();
    store.onListTabsClosed = closed;
    expect((await store.load('shop')).tabs.map((t) => t.id)).toEqual(shop.tabs.map((t) => t.id));
    expect(store.isDirty('shop')).toBe(true);
    expect(closed).not.toHaveBeenCalled();
  });

  it('never migrates the global views own layout', async () => {
    const store = new LayoutStore();
    const closed = vi.fn();
    store.onListTabsClosed = closed;
    mock.state.layouts.global = {
      project_id: 'global',
      tabs: [makeTab('now', pane({ kind: 'inbox' }, 'now'), { id: 'now' })],
      active_tab: 'now',
      rev: 1,
    };
    expect((await store.load('global')).tabs).toHaveLength(1);
    expect(closed).not.toHaveBeenCalled();
  });

  it('flushForClose saves pending edits without waiting for the debounce', async () => {
    const store = new LayoutStore();
    await store.load('shop');
    store.update('shop', (l) => ({ ...l, active_tab: l.tabs[1]!.id }));
    await store.flushForClose();
    expect(mock.calls.filter((c) => c.cmd === 'layout_save')).toHaveLength(1);
    expect(store.isDirty('shop')).toBe(false);
  });

  it('refetches on a rev conflict', async () => {
    const store = new LayoutStore();
    await store.load('shop');
    mock.state.layouts.shop = { ...mock.state.layouts.shop!, rev: 99 };
    store.update('shop', (l) => ({ ...l, active_tab: l.tabs[1]!.id }));
    await store.flush('shop');
    expect(store.get('shop')?.rev).toBe(99);
  });

  it('reports non-conflict save errors', async () => {
    const store = new LayoutStore();
    const onSaveError = vi.fn();
    store.onSaveError = onSaveError;
    await store.load('shop');
    mock.failNext('layout_save', { code: 'internal' });
    store.update('shop', (l) => ({ ...l, active_tab: l.tabs[1]!.id }));
    await store.flush('shop');
    expect(onSaveError).toHaveBeenCalledOnce();
  });

  it('opens panes and backend changes win', async () => {
    vi.useFakeTimers();
    const store = new LayoutStore();
    await store.load('home');
    const loc = store.open('home', {
      content: { kind: 'diagnostics' },
      placement: 'new_tab',
      focus: true,
      tab_title: null,
      work_item_id: null,
    });
    expect(loc).not.toBeNull();
    expect(store.isDirty('home')).toBe(true);
    const tab = makeTab('X', pane({ kind: 'diagnostics' }));
    store.apply({
      type: 'layout.changed',
      project_id: 'home',
      layout: { project_id: 'home', tabs: [tab], active_tab: tab.id, rev: 50 },
    });
    expect(store.isDirty('home')).toBe(false);
    expect(store.get('home')?.rev).toBe(50);
  });

  it('applies ui.open requests and schedules a save', async () => {
    vi.useFakeTimers();
    const store = new LayoutStore();
    await store.load('home');
    store.apply({
      type: 'ui.open',
      project_id: 'home',
      request: {
        content: { kind: 'overview' },
        placement: 'focused',
        focus: true,
        tab_title: null,
        work_item_id: null,
      },
    });
    // The Overview tab already exists: it is focused, and the change is saved.
    expect(store.get('home')?.active_tab).toBe('home-t2');
    expect(store.isDirty('home')).toBe(true);
  });
});

describe('TicketsStore', () => {
  it('loads lists per scope and view', async () => {
    const store = new TicketsStore();
    await store.load({ kind: 'project', id: 'shop' }, 'mine');
    expect(store.items({ kind: 'project', id: 'shop' }, 'mine').length).toBeGreaterThan(0);
    await store.load({ kind: 'all' });
    expect(store.items({ kind: 'all' }).some((t) => t.project_ids.length === 0)).toBe(true);
  });

  it('keeps one list per who and sends it', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'shop' };
    await store.load(scope, null, false, 'unassigned');
    expect(mock.calls.at(-1)!.args).toMatchObject({ who: 'unassigned' });
    expect(store.items(scope, null, 'unassigned').map((t) => t.ticket.ref.key)).toEqual(['SHOP-155']);
    expect(store.list(scope, null).data).toBeNull();
    await store.load(scope);
    expect(store.items(scope).length).toBeGreaterThan(1);
  });

  it('move passes the source whose columns resolve it', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'shop' };
    await store.load(scope);
    const cols = (await store.loadColumns('shop')).data!;
    const ticket = store.items(scope)[0]!.ticket;
    await store.move(ticket, cols[0]!, 'shop');
    expect(mock.calls.at(-1)).toMatchObject({ cmd: 'tracker_move', args: { source_id: 'shop' } });
  });

  it('moves optimistically and rolls back on error', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'shop' };
    await store.load(scope, 'mine');
    const cols = (await store.loadColumns('shop')).data!;
    const ticket = store.items(scope, 'mine').find((t) => t.ticket.status.category === 'todo')!.ticket;
    const done = cols.find((c) => c.category === 'in_review')!;

    mock.failNext('tracker_move', { code: 'conflict', message: 'ambiguous' });
    const pending = store.move(ticket, done);
    expect(
      store.items(scope, 'mine').find((t) => t.ticket.ref.key === ticket.ref.key)?.ticket.status.category,
    ).toBe('in_review');
    await expect(pending).rejects.toMatchObject({ code: 'conflict' });
    expect(
      store.items(scope, 'mine').find((t) => t.ticket.ref.key === ticket.ref.key)?.ticket.status,
    ).toEqual(ticket.status);

    const moved = await store.move(ticket, done);
    expect(moved.status.category).toBe('in_review');
  });

  it('refetches loaded lists on tickets.changed', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'billing' };
    await store.load(scope, 'mine');
    const before = mock.calls.filter((c) => c.cmd === 'tracker_list').length;
    store.apply({ type: 'tickets.changed', scope: { kind: 'project', id: 'shop' } });
    await flush();
    expect(mock.calls.filter((c) => c.cmd === 'tracker_list').length).toBe(before);
    store.apply({ type: 'tickets.changed', scope });
    await flush();
    await flush();
    expect(mock.calls.filter((c) => c.cmd === 'tracker_list').length).toBe(before + 1);
  });

  it('a change announced while a list loads reloads it once the load ends', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'billing' };
    await store.load(scope, 'mine');
    const count = () => mock.calls.filter((c) => c.cmd === 'tracker_list').length;
    const before = count();
    const release = mock.holdNext('tracker_list');
    const pending = store.load(scope, 'mine');
    store.apply({ type: 'tickets.changed', scope });
    release();
    await pending;
    expect(count()).toBe(before + 2);
    expect(store.list(scope, 'mine').invalidated).toBe(false);
  });

  it('caps the detail map, dropping the oldest fetch', async () => {
    const store = new TicketsStore();
    const slot = (n: number) => ({ ...idle<TicketDetail>(), fetchedAt: n });
    store.details = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, slot(i + 1)]));
    await store.loadDetail({ account: 'jira-acme', key: 'SHOP-142', id: '10142' });
    expect(Object.keys(store.details)).toHaveLength(200);
    expect(store.details['k0']).toBeUndefined();
    expect(store.details['jira-acme:SHOP-142']).toBeDefined();
  });

  it('ignores reviews.changed (no tracker reload per review poll)', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'project' as const, id: 'billing' };
    await store.load(scope, 'mine');
    const before = mock.calls.filter((c) => c.cmd === 'tracker_list').length;
    store.apply({ type: 'reviews.changed', scope: { kind: 'all' }, new_keys: [] });
    await flush();
    expect(mock.calls.filter((c) => c.cmd === 'tracker_list').length).toBe(before);
  });

  it('loadMore skips tickets already in the list', async () => {
    const store = new TicketsStore();
    const scope = { kind: 'all' as const };
    const first = await store.load(scope);
    const count = first.data!.items.length;
    // A page that repeats page 1 (offset paging after the order shifted).
    store.lists = {
      ...store.lists,
      [ticketListKey(scope, null)]: {
        ...first,
        data: { ...first.data!, next: { kind: 'offset', value: 0 } },
      },
    };
    await store.loadMore(scope);
    expect(store.items(scope).length).toBe(count);
  });

  it('keeps stale data when a refresh fails', async () => {
    const store = new TicketsStore();
    await store.load({ kind: 'all' });
    mock.failNext('tracker_list', { code: 'network', message: 'offline' });
    const l = await store.load({ kind: 'all' }, null, true);
    expect(l.error?.code).toBe('network');
    expect(l.stale).toBe(true);
    expect(l.data?.items.length).toBeGreaterThan(0);
  });

  it('loads details and transitions', async () => {
    const store = new TicketsStore();
    const ref = { account: 'jira-acme', key: 'SHOP-142', id: '10142' };
    expect((await store.loadDetail(ref)).data?.ticket.ref.key).toBe('SHOP-142');
    expect((await store.loadTransitions(ref)).data?.length).toBeGreaterThan(0);
  });
});

describe('ReviewsStore', () => {
  it('loads by kind and tracks new keys', async () => {
    const store = new ReviewsStore();
    const l = await store.load({ kind: 'all' }, 'review_requested');
    expect(l.data?.items.every((r) => r.review.kind === 'review_requested')).toBe(true);
    const ref = l.data!.items[0]!.review.ref;
    store.apply({ type: 'reviews.changed', scope: { kind: 'all' }, new_keys: [ref] });
    expect(store.isNew(ref)).toBe(true);
    store.markSeen(ref);
    expect(store.isNew(ref)).toBe(false);
  });

  it('a change announced while a list loads reloads it once the load ends', async () => {
    const store = new ReviewsStore();
    const scope = { kind: 'all' as const };
    await store.load(scope, 'review_requested');
    const count = () => mock.calls.filter((c) => c.cmd === 'review_list').length;
    const before = count();
    const release = mock.holdNext('review_list');
    const pending = store.load(scope, 'review_requested');
    store.apply({ type: 'reviews.changed', scope, new_keys: [] });
    release();
    await pending;
    expect(count()).toBe(before + 2);
    expect(store.list(scope, 'review_requested').invalidated).toBe(false);
  });

  it('approve with a stale head sha conflicts', async () => {
    const store = new ReviewsStore();
    const l = await store.load({ kind: 'all' }, 'review_requested');
    const review = l.data!.items[0]!.review;
    const { reviewApprove } = await import('$lib/ipc/commands');
    await expect(reviewApprove({ review: review.ref, head_sha: 'old' })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(reviewApprove({ review: review.ref, head_sha: review.head_sha })).resolves.toBeNull();
  });
});

describe('WorkStore', () => {
  it('loads work items and finds them by ticket/session', async () => {
    const store = new WorkStore();
    await store.load();
    expect(store.all).toHaveLength(10);
    const w = store.all[0]!;
    expect(store.forTicket(w.ticket!)?.id).toBe(w.id);
    expect(store.forSession(w.session_ids[0]!)?.id).toBe(w.id);
    store.apply({ type: 'work.updated', work: { ...w, state: { kind: 'finished' } } });
    expect(store.forTicket(w.ticket!)).toBeNull();
  });

  it('re-reads git status when a signal changes, not on other updates', async () => {
    const store = new WorkStore();
    await store.load();
    const w = store.all.find((x) => x.state.kind !== 'finished')!;
    const reads = (): number => mock.calls.filter((c) => c.cmd === 'work_status_all').length;
    store.apply({ type: 'work.updated', work: { ...w, pr_url: 'https://example.test/pr/1' } });
    expect(reads()).toBe(0);
    store.apply({ type: 'work.updated', work: { ...w, review_due: !w.review_due } });
    await flush();
    expect(reads()).toBe(1);
  });
});

describe('WorkStore first-run shipped flag', () => {
  it('records the first PR even when the item finishes before any view mounts', async () => {
    localStorage.clear();
    const store = new WorkStore();
    await store.load();
    const w = store.all.find((x) => x.kind !== 'review')!;
    localStorage.clear();
    store.apply({
      type: 'work.updated',
      work: { ...w, kind: 'review', pr_url: 'https://example.test/pr/9' },
    });
    expect(localStorage.getItem(LOOP_SHIPPED)).toBeNull();
    store.apply({
      type: 'work.updated',
      work: { ...w, pr_url: 'https://example.test/pr/1', state: { kind: 'finished' } },
    });
    expect(localStorage.getItem(LOOP_SHIPPED)).toBe('1');
  });
});

describe('SettingsStore', () => {
  it('loads effective settings and reloads on settings.changed', async () => {
    const store = new SettingsStore();
    await store.load();
    expect(store.value()?.app.theme).toBe('system');
    const { settingsSet } = await import('$lib/ipc/commands');
    await settingsSet({ layer: 'global', path: 'app.theme', value: 'dark' });
    store.apply({
      type: 'settings.changed',
      layers: ['global'],
      paths: ['app.theme'],
      requires_restart: ['window.decorations'],
    });
    await flush();
    await flush();
    expect(store.value()?.app.theme).toBe('dark');
    expect(store.theme).toBe('dark');
    expect(store.sources()['app.theme']).toBe('global');
    expect(store.pendingRestart).toEqual(['window.decorations']);
  });

  it('tracks account statuses', () => {
    const store = new SettingsStore();
    store.apply({ type: 'account.status', account_id: 'jira-acme', status: 'needs_auth', detail: '401' });
    expect(store.accounts['jira-acme']).toMatchObject({ status: 'needs_auth', detail: '401' });
  });

  it('loads the schema once', async () => {
    const store = new SettingsStore();
    await store.loadSchema();
    await store.loadSchema();
    expect(mock.calls.filter((c) => c.cmd === 'settings_schema')).toHaveLength(1);
    expect(store.schema.data).toBeTruthy();
  });
});

describe('ToastsStore', () => {
  it('undo toast: U within 10 s runs the undo, after 10 s it commits and U does nothing', async () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const undo = vi.fn();
    const commit = vi.fn();
    store.undoable('Dropped #203', undo, commit);
    vi.advanceTimersByTime(9_999);
    expect(store.undo()).toBe(true);
    expect([undo.mock.calls.length, commit.mock.calls.length, store.list.length]).toEqual([1, 0, 0]);
    store.undoable('Dropped #203', undo, commit);
    vi.advanceTimersByTime(10_000);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(store.undo()).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(store.undoId).toBeNull();
    vi.useRealTimers();
  });

  it('two undo toasts each keep their own 10 s: each commit runs once at its own time (#813)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const [c1, c2] = [vi.fn(), vi.fn()];
    store.undoable('one', vi.fn(), c1);
    vi.advanceTimersByTime(4_000);
    const two = store.undoable('two', vi.fn(), c2);
    expect(store.list.map((e) => e.toast.text)).toEqual(['one', 'two']);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([0, 0]);
    expect(store.undoId).toBe(two);
    vi.advanceTimersByTime(6_000);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([1, 0]);
    expect(store.undoId).toBe(two);
    vi.advanceTimersByTime(4_000);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([1, 1]);
    expect(store.undoId).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([1, 1]);
    vi.useRealTimers();
  });

  it('U undoes the latest pending toast, then the one before; a button undoes its own (#813)', async () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const [u1, u2, u3, u4, commit] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const a = store.undoable('a', u1, commit);
    store.undoable('b', u2, commit);
    expect(store.undo()).toBe(true);
    expect([u1.mock.calls.length, u2.mock.calls.length, store.undoId]).toEqual([0, 1, a]);
    expect(store.undo()).toBe(true);
    expect(u1).toHaveBeenCalledTimes(1);
    expect(store.undo()).toBe(false);
    const x = store.undoable('x', u3, commit);
    store.undoable('y', u4, commit);
    await store.run(x);
    expect([u3.mock.calls.length, u4.mock.calls.length]).toEqual([1, 0]);
    expect(store.list.map((e) => e.toast.text)).toEqual(['y']);
    expect(commit).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('flushUndo commits every pending undo once and awaits them (#813)', async () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const [c1, c2] = [vi.fn(() => Promise.resolve()), vi.fn(() => Promise.resolve())];
    store.undoable('one', vi.fn(), c1);
    store.undoable('two', vi.fn(), c2);
    await store.flushUndo();
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([1, 1]);
    expect([store.list.length, store.undoId]).toEqual([0, null]);
    await store.flushUndo();
    vi.advanceTimersByTime(10_000);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([1, 1]);
    vi.useRealTimers();
  });

  it('the cap never evicts a pending undo (#813)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const commits = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const ids = commits.map((c, i) => store.undoable(`u${i + 1}`, vi.fn(), c));
    store.error('e');
    expect(store.list.map((e) => e.toast.text)).toEqual(['u1', 'u2', 'u3', 'u4', 'e']);
    expect(commits.every((c) => c.mock.calls.length === 0)).toBe(true);
    expect(store.undoId).toBe(ids[3]);
    vi.useRealTimers();
  });

  it('an undo toast that replaces a pending one drops it without its commit (#813)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const [c1, c2] = [vi.fn(), vi.fn()];
    const a = store.undoable('Dropped #1', vi.fn(), c1);
    store.undoable('Dropped 2', vi.fn(), c2, undefined, a);
    expect(store.list.map((e) => e.toast.text)).toEqual(['Dropped 2']);
    expect(c1).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect([c1.mock.calls.length, c2.mock.calls.length]).toEqual([0, 1]);
    vi.useRealTimers();
  });

  it('flushUndo commits the undo toast on screen once and awaits it (#797)', async () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const commit = vi.fn(() => Promise.resolve());
    store.undoable('Answered: Beta', vi.fn(), commit);
    await store.flushUndo();
    expect(commit).toHaveBeenCalledTimes(1);
    expect([store.list.length, store.undoId]).toEqual([0, null]);
    await store.flushUndo();
    vi.advanceTimersByTime(10_000);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(store.undo()).toBe(false);
    vi.useRealTimers();
  });

  it('an error with a retry offers Retry and runs it once (#797)', async () => {
    const store = new ToastsStore();
    const retry = vi.fn();
    const id = store.error('daemon went away', 'Sending to the session failed', retry);
    expect(store.list[0]!.toast.action?.label).toBe('Retry');
    await store.run(id);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(store.list).toHaveLength(0);
  });

  it('an undo toast can name its button', () => {
    const store = new ToastsStore();
    store.undoable('Answered: Beta', vi.fn(), undefined, 'Show the question again');
    const action = store.list[0]!.toast.action;
    expect([action?.label, action?.command]).toEqual(['Show the question again', 'page.undo']);
  });

  it('pushes, caps and auto-dismisses with one-shot timers', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    store.apply({ type: 'toast', toast: { level: 'info', text: 'hi', action: null } });
    store.push({ level: 'error', text: 'sticky', action: null }, { timeoutMs: 0 });
    expect(store.list).toHaveLength(2);
    vi.advanceTimersByTime(5001);
    expect(store.list.map((t) => t.toast.text)).toEqual(['sticky']);
    for (let i = 0; i < 10; i += 1) store.info(`n${i}`);
    expect(store.list).toHaveLength(3);
    store.clear();
    expect(store.list).toHaveLength(0);
  });

  it('keeps a two-choice toast until answered and runs its secondary action', async () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const never = vi.fn();
    const off = registerAction('test.never', never);
    const ask = { label: 'Install', command: 'test.install', args: null };
    const no = { label: 'Never', command: 'test.never', args: null };
    store.apply({ type: 'toast', toast: { level: 'info', text: 'ask', action: ask, secondary: no } });
    vi.advanceTimersByTime(60_000);
    expect(store.list).toHaveLength(1);
    await store.run(store.list[0]!.id, true);
    expect(never).toHaveBeenCalled();
    expect(store.list).toHaveLength(0);
    off();
    vi.useRealTimers();
  });

  it('a toast with only a secondary link auto-dismisses and is not the run-last one (#482)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const link = {
      label: 'Notification settings',
      command: 'settings.open',
      args: { section: 'notifications' },
    };
    const ev = {
      type: 'toast',
      toast: { level: 'info', text: 'ready', action: null, secondary: link },
    } as const;
    store.apply(ev);
    expect(store.lastActionable).toBeNull();
    vi.advanceTimersByTime(5001);
    expect(store.list).toHaveLength(0);
    vi.useRealTimers();
  });

  it('the run-last toast is the newest non-undo action, never the undo toast (#816)', () => {
    const store = new ToastsStore();
    const open = { label: 'Open', command: 'decision.open', args: { id: 'r1' } };
    store.push({ level: 'info', text: 'Needs you: x', action: open });
    store.undoable('Dropped #1', vi.fn());
    expect(store.lastActionable?.toast.action).toEqual(open);
    store.clear();
    store.undoable('Dropped #2', vi.fn());
    expect(store.lastActionable).toBeNull();
  });

  it('an error naming a setting offers to open it (#477)', () => {
    const store = new ToastsStore();
    store.error(
      {
        code: 'invalid_argument',
        message: 'worktree.root must be absolute: x',
        detail: { setting: 'worktree.root' },
        retry_after_ms: null,
      },
      'Start work',
    );
    store.error('plain');
    expect(store.list[0]!.toast.action).toEqual({
      label: 'Open setting',
      command: 'settings.open',
      args: { key: 'worktree.root' },
    });
    expect(store.list[1]!.toast.action).toBeNull();
    store.clear();
  });

  it('an error offers its way forward and stays while it has one (#796)', async () => {
    const one = (code: string, retry?: () => void, retry_after_ms: number | null = null) => {
      const s = new ToastsStore();
      s.error({ code, message: 'm', detail: null, retry_after_ms }, 'Send', retry);
      return s;
    };
    const accounts = { label: 'Open accounts', command: 'settings.open', args: { section: 'accounts' } };
    expect(one('needs_auth').list[0]!.toast.action).toEqual(accounts);
    expect(one('permission_denied').list[0]!.toast.action).toEqual(accounts);

    const offline = one('network');
    expect(offline.list[0]!.toast.text).toBe('Send: m · Offline');
    expect(offline.list[0]!.toast.action).toBeNull();

    const retry = vi.fn();
    const timeout = one('timeout', retry);
    expect(timeout.list[0]!.toast.action).toEqual({ label: 'Retry', command: 'toast.retry', args: null });
    await timeout.run(timeout.list[0]!.id);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(timeout.list).toHaveLength(0);

    const limited = one('rate_limited', undefined, 30_000);
    expect(limited.list[0]!.toast.text).toBe('Send: m · Retry in 30 s');
    expect(one('rate_limited', vi.fn(), 30_000).list[0]!.toast.action?.label).toBe('Retry');
    expect(one('upstream', vi.fn()).list[0]!.toast.action).toBeNull();

    vi.useFakeTimers();
    const store = new ToastsStore();
    store.error({ code: 'needs_auth', message: 'm', detail: null, retry_after_ms: null }, 'Send');
    store.error('boom');
    vi.advanceTimersByTime(60_000);
    expect(store.list.map((e) => e.toast.text)).toEqual(['Send: m']);
    vi.useRealTimers();
  });

  it('closes info toasts when their view is left, and only those', () => {
    const store = new ToastsStore();
    let view: string | null = 'a';
    store.where = () => view;
    store.info('info');
    store.warn('warn');
    store.apply({ type: 'toast', toast: { level: 'info', text: 'bg', action: null } });
    store.leave('a');
    expect(store.list).toHaveLength(3);
    view = 'b';
    store.leave('b');
    expect(store.list.map((e) => e.toast.text)).toEqual(['warn', 'bg']);
    store.info('here');
    store.leave('b');
    expect(store.list.map((e) => e.toast.text)).toEqual(['warn', 'bg', 'here']);
    expect(store.list.map((e) => e.view)).toEqual(['a', null, 'b']);
    store.clear();
    view = 'a';
    store.info('info');
    store.error('boom');
    store.push({ level: 'info', text: 'act', action: { label: 'Go', command: 'x', args: null } });
    store.leave('b');
    expect(store.list.map((e) => e.toast.text)).toEqual(['boom', 'act']);
    store.clear();
  });

  it('a hovered or focused toast keeps its time until it is left (#648)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const id = store.info('hi');
    vi.advanceTimersByTime(4000);
    store.pause(id);
    vi.advanceTimersByTime(60_000);
    expect(store.list).toHaveLength(1);
    store.resume(id);
    vi.advanceTimersByTime(999);
    expect(store.list).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(store.list).toHaveLength(0);
    vi.useRealTimers();
  });

  it('shows at most 3: the oldest go first, the undo toast stays (#648)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const commit = vi.fn();
    store.undoable('Dropped #203', vi.fn(), commit);
    for (const n of ['a', 'b', 'c']) store.error(n);
    expect(store.list.map((e) => e.toast.text)).toEqual(['Dropped #203', 'b', 'c']);
    expect(store.undoId).not.toBeNull();
    expect(commit).not.toHaveBeenCalled();
    expect(store.undo()).toBe(true);
    vi.useRealTimers();
  });

  it('a paused toast is not evicted by the cap (#648)', () => {
    vi.useFakeTimers();
    const store = new ToastsStore();
    const first = store.error('a');
    store.pause(first);
    for (const n of ['b', 'c', 'd']) store.error(n);
    expect(store.list.map((e) => e.toast.text)).toEqual(['a', 'c', 'd']);
    store.clear();
    vi.useRealTimers();
  });

  it('info(text, { view: null }) is tied to no view: it survives the navigation it announces', () => {
    const store = new ToastsStore();
    store.where = () => 'a';
    store.info('Started x', { view: null });
    store.leave('b');
    expect(store.list.map((e) => e.toast.text)).toEqual(['Started x']);
    store.clear();
  });

  it('formats IPC errors', () => {
    const store = new ToastsStore();
    store.error(
      { code: 'needs_auth', message: '401 from Jira', detail: null, retry_after_ms: null },
      'Tickets',
    );
    expect(store.list[0]?.toast.text).toBe('Tickets: 401 from Jira');
  });
});

describe('UiStore', () => {
  it('handles overlays, sheets and ctl commands', () => {
    const store = new UiStore();
    const seen: string[] = [];
    store.onCtl((c) => seen.push(c.cmd));
    store.apply({ type: 'ctl.command', cmd: { cmd: 'palette' } });
    expect(store.overlay).toBe('palette');
    expect(seen).toEqual(['palette']);
    store.openSheet('start_work', { ticket: 'x' });
    store.openSheet('tool_picker');
    expect(store.sheet?.key).toBe('tool_picker');
    store.closeSheet('start_work');
    expect(store.sheets.map((s) => s.key)).toEqual(['tool_picker']);
    store.closeSheet();
    expect(store.sheet).toBeNull();
    store.toggleOverlay('palette');
    expect(store.overlay).toBeNull();
  });

  it('opens the install sheet for a ctl plugin_install', () => {
    const store = new UiStore();
    store.apply({ type: 'ctl.command', cmd: { cmd: 'plugin_install', source: 'gh:acme/x' } });
    expect(store.sheet?.key).toBe('plugin_install');
    expect(store.sheet?.props).toEqual({ source: 'gh:acme/x' });
  });
});

describe('PluginsStore', () => {
  it('relays plugin.event to screen listeners', async () => {
    const store = new PluginsStore();
    await store.load();
    expect(store.plugins.data?.length).toBe(1);
    const got: string[] = [];
    const off = store.onScreenEvent('inst-1', (name) => got.push(name));
    store.apply({ type: 'plugin.event', instance_id: 'inst-1', name: 'session.bell', payload: null });
    store.apply({ type: 'plugin.event', instance_id: 'inst-2', name: 'other', payload: null });
    off();
    store.apply({ type: 'plugin.event', instance_id: 'inst-1', name: 'late', payload: null });
    expect(got).toEqual(['session.bell']);
  });
});

describe('UiEvent channel', () => {
  it('delivers mock events to listeners after subscribe', async () => {
    const got: UiEvent['type'][] = [];
    onAnyUiEvent((e) => got.push(e.type));
    await connectUiEvents();
    mock.emit({ type: 'project.removed', id: 'x' });
    await flush();
    expect(got).toEqual(['project.removed']);
  });
});
