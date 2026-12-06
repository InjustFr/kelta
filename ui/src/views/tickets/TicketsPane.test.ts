import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { sheetRegistry } from '$app/registry';
import * as ipc from '$lib/ipc/commands';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import type { PaneContent, Settings } from '$lib/gen';
import {
  GLOBAL,
  layout,
  projects,
  reviews,
  settings,
  ticketSteps,
  tickets,
  toasts,
  ui,
  work,
} from '$lib/stores';

import { activateProject } from '../../shell/nav';
import { globalContent, loadGlobalLayout } from '../work/nav';
import type * as workActions from '../work/actions';
import { runPrimary } from '../work/actions';
import { nextUp } from '../inbox/nextUp.svelte';
import { batch } from '../work/batch.svelte';
import { selection } from '../work/selection.svelte';
import { askFocused, REFRESH_EVENT } from '../work/ui.svelte';
import { takeKeyRequest } from '../settings/actions';
import TicketsPane from './TicketsPane.svelte';

vi.mock('../work/actions', async (orig) => ({
  ...(await orig<typeof workActions>()),
  runPrimary: vi.fn(async () => {}),
}));

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ latencyMs: 15 });
  mock = created.controls;
  setTransport(created.transport);
  tickets.lists = {};
  tickets.columns = {};
  tickets.details = {};
  tickets.transitions = {};
  toasts.clear();
  reviews.lists = {};
  ui.sheets = [];
  work.byId = {};
  layout.byProject = {};
  settings.effective = {};
  await Promise.all([projects.load(), settings.load()]);
});

const mockSources = () => (mock.state.settings.value as unknown as Settings).sources;

function mountBoard(
  mode: 'board' | 'list' = 'board',
  projectId = 'shop',
  extra: Partial<Extract<PaneContent, { kind: 'tickets' }>> = {},
) {
  return render(TicketsPane, {
    props: {
      projectId,
      tabId: 'tab-1',
      paneId: 'pane-1',
      content: {
        kind: 'tickets',
        scope: { kind: 'project', id: projectId },
        view_id: null,
        mode,
        who: null,
        ...extra,
      },
      visible: true,
      focused: true,
    },
  });
}

const card = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-key="jira-acme:${key}"]`);
const laneOf = (c: HTMLElement, key: string) =>
  card(c, key)?.closest<HTMLElement>('[data-column]')?.dataset.column;

async function ready(c: HTMLElement, key = 'SHOP-151'): Promise<HTMLElement> {
  await waitFor(() => expect(card(c, key)).not.toBeNull());
  const el = card(c, key) as HTMLElement;
  await fireEvent.click(el);
  // A transitions reload from the previous test's move can land after beforeEach.
  tickets.transitions = {};
  return el;
}

const shiftRight = (): Promise<boolean> =>
  fireEvent.keyDown(screen.getByTestId('tickets-pane'), { key: 'ArrowRight', shiftKey: true });

describe('TicketsPane board', () => {
  it('builds the columns from tracker_columns and places the cards', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() =>
      expect(
        [...container.querySelectorAll<HTMLElement>('[data-column]')].map((l) => l.dataset.column),
      ).toEqual(['todo', 'in_progress', 'in_review', 'done']),
    );
    expect(laneOf(container, 'SHOP-151')).toBe('todo');
    expect(laneOf(container, 'SHOP-142')).toBe('in_progress');
    expect(laneOf(container, 'SHOP-120')).toBe('in_review');
    expect(mock.calls.find((c) => c.cmd === 'tracker_columns')?.args).toEqual({ source_id: 'shop' });
  });

  it('moves optimistically and keeps the move once the backend confirms', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    await shiftRight();
    await tick();
    expect(laneOf(container, 'SHOP-151')).toBe('in_progress'); // before the backend answered
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'tracker_move')).toBe(true));
    await new Promise((r) => setTimeout(r, 60));
    expect(laneOf(container, 'SHOP-151')).toBe('in_progress');
    expect(mock.calls.filter((c) => c.cmd === 'tracker_move').at(-1)?.args).toMatchObject({
      column_id: 'in_progress',
      ticket: { key: 'SHOP-151' },
      source_id: 'shop',
    });
  });

  it('rolls the card back and shows a toast when the backend fails', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    mock.failNext('tracker_move', { code: 'internal', message: 'jira exploded' });
    await shiftRight();
    await tick();
    expect(laneOf(container, 'SHOP-151')).toBe('in_progress');
    await waitFor(() => expect(laneOf(container, 'SHOP-151')).toBe('todo'));
    await waitFor(() =>
      expect(
        toasts.list.some((t) => t.toast.level === 'error' && t.toast.text.includes('jira exploded')),
      ).toBe(true),
    );
  });

  it('shows the picker when several transitions lead to the column', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    mock.failNext('tracker_move', {
      code: 'conflict',
      message: 'ambiguous',
      detail: {
        candidates: [
          { id: 'to-in_progress', name: 'Start progress' },
          { id: 'other', name: 'Resume' },
        ],
      },
    });
    await shiftRight();
    const dialog = await screen.findByRole('dialog', { name: /Move SHOP-151 to In progress/ });
    expect(dialog).toBeTruthy();
    expect(laneOf(container, 'SHOP-151')).toBe('todo'); // rolled back while the user decides
    await fireEvent.click(screen.getByRole('button', { name: 'Start progress' }));
    await waitFor(() => expect(laneOf(container, 'SHOP-151')).toBe('in_progress'));
    expect(mock.calls.filter((c) => c.cmd === 'tracker_transition').at(-1)?.args).toMatchObject({
      transition_id: 'to-in_progress',
    });
  });

  it('asks for the missing fields (NeedsFields), validates and submits them', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    mock.failNext('tracker_move', {
      code: 'needs_fields',
      message: 'Done needs a resolution',
      detail: {
        transition_id: 'to-done',
        fields: [{ id: 'resolution', name: 'Resolution', required: true }],
      },
    });
    await shiftRight();
    const input = await screen.findByLabelText('Resolution');
    expect(screen.getByText('Done needs a resolution')).toBeTruthy();

    const submit = async (): Promise<void> => {
      const btn = await screen.findByRole('button', { name: 'Move' });
      await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false));
      await fireEvent.click(btn);
    };
    await submit();
    expect(await screen.findByText('Resolution is required')).toBeTruthy();
    expect(mock.calls.some((c) => c.cmd === 'tracker_transition')).toBe(false);

    await fireEvent.input(input, { target: { value: 'Fixed' } });
    await submit();
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'tracker_transition')).toBe(true));
    expect(mock.calls.filter((c) => c.cmd === 'tracker_transition').at(-1)?.args).toMatchObject({
      transition_id: 'to-done',
      fields: { resolution: 'Fixed' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(laneOf(container, 'SHOP-151')).toBe('done'));
  });

  it('toasts "No transition" with an Open in browser action', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    mock.failNext('tracker_move', { code: 'not_found', message: 'no transition' });
    await shiftRight();
    await waitFor(() => expect(toasts.list.length).toBe(1));
    const toast = toasts.list[0]?.toast;
    expect(toast?.text).toMatch(/No transition to In progress/);
    expect(toast?.action).toMatchObject({ label: 'Open in browser', command: 'tickets.open_in_browser' });
    expect(laneOf(container, 'SHOP-151')).toBe('todo');
  });

  it('moves with the keyboard only: m opens the transition menu, Enter takes the first', async () => {
    const { container } = mountBoard();
    await ready(container);
    await waitFor(() => expect(container.querySelectorAll('[data-column]').length).toBe(4));
    await fireEvent.keyDown(screen.getByTestId('tickets-pane'), { key: 'm' });
    const menu = await screen.findByRole('menu', { name: 'Move SHOP-151' });
    await screen.findAllByRole('menuitem'); // the menu opens before its moves load
    await fireEvent.keyDown(menu, { key: 'Enter' });
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'tracker_transition')).toBe(true));
    await waitFor(() => expect(laneOf(container, 'SHOP-151')).toBe('in_progress'));
  });

  it('board: marking a project-less ticket does not borrow the pane project', async () => {
    batch.clear();
    const { container } = mountBoard();
    await ready(container, 'SHOP-151');
    // a ticket whose source maps to no project, as the backend lists them
    for (const l of Object.values(tickets.lists))
      for (const i of l.data?.items ?? []) if (i.ticket.ref.key === 'SHOP-151') i.project_ids = [];
    await press(' '); // #440: Space is the side panel's, `b` marks
    expect(batch.list).toEqual([]);
    await press('b');
    expect(batch.list.map((m) => [m.ref.key, m.projectId])).toEqual([['SHOP-151', null]]);
  });
});

describe('TicketsPane states', () => {
  it('filters with / and shows the empty filter state', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(card(container, 'SHOP-151')).not.toBeNull());
    const filter = screen.getByLabelText('Filter tickets') as HTMLInputElement;
    await fireEvent.keyDown(screen.getByTestId('tickets-pane'), { key: '/' });
    expect(document.activeElement).toBe(filter);
    await fireEvent.input(filter, { target: { value: 'flaky' } });
    await waitFor(() => expect(card(container, 'SHOP-151')).toBeNull());
    expect(card(container, 'SHOP-155')).not.toBeNull();
    await fireEvent.input(filter, { target: { value: 'zzzz' } });
    expect(await screen.findByText('No match: 1 filter on ("zzzz").')).toBeTruthy();
  });

  it('shows every filter on as a removable chip, and Clear all turns them all off (#370)', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-155')).not.toBeNull());
    const chips = () =>
      [...container.querySelectorAll('[data-filter]')].map((c) => c.getAttribute('data-filter'));
    expect(chips()).toEqual([]);
    await press('f');
    await press('s');
    await fireEvent.input(screen.getByLabelText('Filter tickets'), { target: { value: 'zzzz' } });
    await waitFor(() => expect(chips()).toEqual(['text', 'sprint']));
    expect(await screen.findByText('No match: 2 filters on ("zzzz", Current sprint).')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Remove filter "zzzz"' }));
    await waitFor(() => expect(chips()).toEqual(['sprint']));
    expect(row(container, 'SHOP-155')).toBeNull();
    await fireEvent.click(screen.getAllByRole('button', { name: 'Clear all' })[0]!);
    await waitFor(() => expect(row(container, 'SHOP-155')).not.toBeNull());
    expect(chips()).toEqual([]);
  });

  it('shows the error state with a retry when nothing could be loaded', async () => {
    mock.failAlways('tracker_list', { code: 'network', message: 'offline' });
    mountBoard('list');
    expect(await screen.findByText('Could not load tickets')).toBeTruthy();
    mock.clearFailures();
    await fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(screen.queryByText('Could not load tickets')).toBeNull());
  });

  it('clears the work.start selection when the pane unmounts', async () => {
    const { container, unmount } = mountBoard('list');
    await ready(container);
    expect(selection.ticket?.key).toBe('SHOP-151');
    unmount();
    expect(selection.ticket).toBeNull();
  });

  it('Home, with no source feeding it, offers to pick a board for a new source', async () => {
    render(TicketsPane, {
      props: {
        projectId: 'home',
        tabId: 't',
        paneId: 'p',
        content: {
          kind: 'tickets',
          scope: { kind: 'project', id: 'home' },
          view_id: null,
          mode: 'list',
          who: null,
        },
        visible: true,
        focused: true,
      },
    });
    expect(await screen.findByText('Add a ticket source: pick a board')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Pick a board' }));
    expect(ui.sheet).toMatchObject({ key: 'tracker.source_picker', props: { projectId: undefined } });
  });

  it('"Add source…" in the source menu opens the source picker sheet for the project', async () => {
    mountBoard('list');
    await fireEvent.click(await screen.findByRole('button', { name: /All sources/ }));
    await fireEvent.click(await screen.findByRole('menuitem', { name: 'Add source…' }));
    expect(ui.sheet).toMatchObject({ key: 'tracker.source_picker', props: { projectId: 'shop' } });
    const Sheet = (await sheetRegistry['tracker.source_picker']()).default;
    render(Sheet, { props: { ...ui.sheet!.props, onclose: () => ui.closeSheet() } });
    expect(await screen.findByText('Add a ticket source')).toBeTruthy();
  });

  it('the source menu takes sources that omit routes, columns or views (#281)', async () => {
    const view = { id: 'sp', label: 'Sparse', jql: 'x' };
    const value = [
      ...mockSources(),
      {
        id: 'sparse',
        label: 'Sparse board',
        projects: ['shop'],
        tracker: { account: 'jira-acme', views: [view] },
      },
      { id: 'bare', label: 'Bare board', projects: ['shop'], tracker: { account: 'jira-acme' } },
    ];
    settings.accept(null, await ipc.settingsSet({ layer: 'global', path: 'sources', value: value as never }));
    mountBoard('list');
    await fireEvent.click(await screen.findByRole('button', { name: /All sources/ }));
    expect(await screen.findByRole('menuitem', { name: 'Sparse board' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Bare board' })).toBeNull();
  });

  it('says why an empty Unassigned list is empty and offers Team', async () => {
    mountBoard('list', 'billing');
    await screen.findByRole('tab', { name: /^Mine/ });
    await fireEvent.keyDown(screen.getByTestId('tickets-pane'), { key: '2' });
    expect(await screen.findByText("Every ticket on Billing's ticket sources has an owner.")).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Show team' }));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /^Team/ }).getAttribute('aria-selected')).toBe('true'),
    );
  });

  it('one source with one view: no source button, and f v does nothing', async () => {
    const { container } = mountBoard('list', 'billing');
    await waitFor(() => expect(row(container, '4567', 'redmine-corp')).not.toBeNull());
    expect(screen.queryByRole('button', { name: /All sources/ })).toBeNull();
    await press('f');
    await press('v');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('names the narrowed source in the empty states, with their buttons', async () => {
    for (const t of mock.state.tickets) t.ticket.assignee = null;
    mountBoard('list', 'shop', { source_id: 'shop', who: 'mine' });
    expect(await screen.findByText('Nothing assigned to you on Shop board.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show unassigned' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Show team' }));
    mock.state.tickets = [];
    pane().focus();
    expect(askFocused(REFRESH_EVENT)).toBe(true); // ⇧⌘R (#417)
    expect(await screen.findByText('No open tickets on Shop board.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Refresh' })).toHaveLength(2);
  });

  it('says "your ticket sources" across all sources', async () => {
    mock.state.tickets = [];
    render(TicketsPane, {
      props: {
        projectId: GLOBAL,
        tabId: 't',
        paneId: 'p',
        content: { kind: 'tickets', scope: { kind: 'all' }, view_id: null, mode: 'list', who: 'mine' },
        visible: true,
        focused: true,
      },
    });
    expect(await screen.findByText('Nothing assigned to you on your ticket sources.')).toBeTruthy();
  });
});

const pane = () => screen.getByTestId('tickets-pane');
/** Person, sprint, grouping and sort live in the toolbar's View menu. */
const openView = async () => {
  if (!screen.queryByRole('dialog', { name: 'View' }))
    await fireEvent.click(screen.getByRole('button', { name: /^View/ }));
};
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(pane(), { key, ...init });
/** Group headers without their one-line hint. */
const groupNames = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>('[data-group]')].map((g) => {
    const head = g.cloneNode(true) as HTMLElement;
    head.querySelector('.k-group-hint')?.remove();
    return head.textContent?.replace(/\s+/g, ' ').trim();
  });

describe('TicketsPane workbench', () => {
  it('switches who with 1/2/3, loads with that who and shows the counts', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(card(container, 'SHOP-151')).not.toBeNull());
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Mine 3' })).toBeTruthy());
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Unassigned 1' })).toBeTruthy());
    await press('2');
    await waitFor(() => expect(card(container, 'SHOP-151')).toBeNull());
    expect(card(container, 'SHOP-155')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Unassigned 1' }).getAttribute('aria-selected')).toBe('true');
    await press('3');
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.cmd === 'tracker_list').at(-1)?.args).toMatchObject({
        who: 'anyone',
      }),
    );
    await waitFor(() => expect(card(container, 'SHOP-120')).not.toBeNull());
    expect(screen.getByRole('tab', { name: /^Team/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('groups by tracker status by default (#400), cycles the grouping with Shift+g', async () => {
    // A viewport with a height: jsdom's 0 would scroll the selected row's group out of the rendered slice.
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 2000 });
    onTestFinished(() => void delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight);
    const { container } = mountBoard('list');
    await waitFor(() => expect(card(container, 'SHOP-151')).not.toBeNull());
    // in the order of the source's board columns once they load
    await waitFor(() =>
      expect(groupNames(container)).toEqual(['To Do 2', 'In Progress 1', 'In Review 1', 'Blocked 1']),
    );
    await press('G');
    expect(groupNames(container)).toEqual(['High 2', 'Medium 2', 'Low 1']);
    await press('G');
    expect(groupNames(container)).toEqual(['SHOP Sprint 12 4', 'SHOP Sprint 13 1']);
    await press('G');
    await waitFor(() =>
      expect(groupNames(container)).toEqual(['Ada Lovelace 3', 'Bob Martin 1', 'Unassigned 1']),
    );
    await press('G'); // source
    await press('G');
    await waitFor(() =>
      expect(groupNames(container)).toEqual(['SHOP-142 · Rate-limit login 1', 'No parent 4']),
    );
    await press('G'); // none
    await waitFor(() => expect(groupNames(container)).toEqual([]));
    expect(card(container, 'SHOP-151')).not.toBeNull();
    await press('G');
    expect(groupNames(container)).toEqual(['Doing 1', 'Waiting 2', 'Ready 2']);
    // Each flow header says what it holds (#397).
    expect(container.querySelector('[data-group="ready"] .k-group-hint')?.textContent).toBe(
      'To do, ready to start',
    );
    await press('G'); // step (#551)
    expect(groupNames(container)).toEqual(['Not started 5']);
    await press('G');
    expect(container.querySelector('[data-group="ready"] .k-group-hint')?.textContent).toBe(
      'No work yet, ready to start',
    );
    await press('G');
    expect(groupNames(container)).toEqual(['To Do 2', 'In Progress 1', 'In Review 1', 'Blocked 1']);
  });

  it('one IPC per list load: the person filter reads the pages, no second call', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Mine 3' })).toBeTruthy());
    await waitFor(() => expect(card(container, 'SHOP-151')).not.toBeNull());
    await openView();
    await waitFor(() => expect(screen.getByRole('option', { name: /Bob.*\(tracker only\)/ })).toBeTruthy());
    const cmds = new Set(mock.calls.map((c) => c.cmd).filter((c) => /^(tracker_list|team)/.test(c)));
    expect([...cmds]).toEqual(['tracker_list']);
  });

  it('w opens the workflow picker for the focused row', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(card(container, 'SHOP-151')).not.toBeNull());
    await press('w');
    await waitFor(() => expect(ui.sheet?.key).toBe('workflow_run'));
    const listed = mock.calls.find((c) => c.cmd === 'workflows_list')?.args as { ticket: unknown };
    expect(ui.sheet?.props.ticket).toEqual(listed.ticket);
    expect(ui.sheet?.props.workflows).toEqual(mock.state.workflows);
  });

  it('opens a collapsed Done group with Enter', async () => {
    const { container } = mountBoard('list', 'billing', { group: 'flow' });
    const key = (k: string) => container.querySelector(`[data-key="redmine-corp:${k}"]`);
    await waitFor(() => expect(key('4590')).not.toBeNull());
    const done = container.querySelector<HTMLElement>('[data-group="done"]');
    expect(done?.getAttribute('aria-expanded')).toBe('false');
    expect(key('4602')).toBeNull();
    await press('End');
    await press('Enter');
    await waitFor(() => expect(key('4602')).not.toBeNull());
  });

  it('m shows the flow strip and a digit moves at once', async () => {
    const { container } = mountBoard('list');
    await ready(container);
    await press('m');
    const menu = await screen.findByRole('menu', { name: 'Move SHOP-151' });
    await screen.findAllByRole('menuitem');
    const current = menu.querySelector('[aria-current="step"]');
    expect(current?.textContent).toBe('To Do');
    expect([...menu.querySelectorAll('[role="menuitem"] .label')].map((l) => l.textContent)).toEqual([
      'In progress',
      'In review',
      'Done',
      'Blocked',
    ]);
    await fireEvent.keyDown(menu, { key: '2' });
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.cmd === 'tracker_transition').at(-1)?.args).toMatchObject({
        transition_id: 'to-in_review',
      }),
    );
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() =>
      expect(toasts.list.some((t) => t.toast.text === 'Moved SHOP-151 to In review')).toBe(true),
    );
  });

  it('a digit typed while the moves load is applied once they arrive', async () => {
    const { container } = mountBoard('list');
    await ready(container);
    await press('m');
    const menu = screen.getByRole('menu', { name: 'Move SHOP-151' });
    expect(menu.textContent).toContain('Loading…');
    await fireEvent.keyDown(menu, { key: '2' });
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.cmd === 'tracker_transition').at(-1)?.args).toMatchObject({
        transition_id: 'to-in_review',
      }),
    );
  });

  it('A unassigns the selected ticket', async () => {
    const { container } = mountBoard('list');
    await ready(container);
    await press('A');
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.cmd === 'tracker_assign').at(-1)?.args).toMatchObject({
        ticket: { key: 'SHOP-151' },
        assignee: { kind: 'none' },
      }),
    );
  });

  it('s opens the start sheet, S starts with no sheet', async () => {
    const { container } = mountBoard('list', 'billing');
    await waitFor(() => expect(container.querySelector('[data-key="redmine-corp:4610"]')).not.toBeNull());
    await fireEvent.click(container.querySelector('[data-key="redmine-corp:4610"]') as HTMLElement);
    await press('s');
    await waitFor(() => expect(ui.sheet?.key).toBe('start_work'));
    ui.sheets = [];
    await press('S', { shiftKey: true });
    await waitFor(() => expect(mock.calls.some((c) => c.cmd === 'work_start')).toBe(true));
    expect(ui.sheet).toBeNull();
  });

  it('no key hint line; ? opens the key panel, Esc closes it, ? again lists every key (#437)', async () => {
    const { container } = mountBoard('list');
    await ready(container);
    expect(container.querySelector('.hints')).toBeNull();
    await press('?');
    const panel = screen.getByTestId('list-keys');
    expect([...panel.querySelectorAll('h5')].map((h) => h.textContent)).toEqual([
      'Move',
      'Act on the row',
      'Select',
      'Filter',
    ]);
    await press('Escape');
    expect(screen.queryByTestId('list-keys')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await press('?');
    await press('?');
    expect(screen.queryByTestId('list-keys')).toBeNull();
    const keys = await screen.findByRole('dialog', { name: 'All keys' });
    expect(keys.textContent).toContain('Current sprint');
    expect(keys.textContent).toContain('Next waiting');
  });

  it('names the PR of a ticket linked by a review and its state under the title (#400)', async () => {
    const { container } = mountBoard('list');
    await waitFor(() =>
      expect(card(container, 'SHOP-120')?.querySelector('[data-pr]')?.textContent).toBe(
        '#305 changes requested',
      ),
    );
    expect(card(container, 'SHOP-151')?.querySelector('[data-pr]')?.textContent).toBe('No PR found');
    // the epic by its name, not its key
    expect(card(container, 'SHOP-160')?.querySelector('[data-epic]')?.textContent).toBe('Rate-limit login');
  });
});

const keysIn = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>('[data-group], [data-key]')].map(
    (e) => e.dataset.group ?? e.dataset.key,
  );
const row = (c: HTMLElement, key: string, account = 'jira-acme') =>
  c.querySelector<HTMLElement>(`[data-key="${account}:${key}"]`) as HTMLElement;
const savedContent = () => {
  const root = layout.get('shop')?.tabs[0]?.root;
  return root?.type === 'pane' && root.content.kind === 'tickets' ? root.content : null;
};

/** The pane inside a real layout, so persisted fields can be read back. */
function inLayout(): void {
  layout.byProject = {
    shop: {
      project_id: 'shop',
      active_tab: 'tab-1',
      rev: 0,
      tabs: [
        {
          id: 'tab-1',
          title: 'Tickets',
          work_item_id: null,
          focused_pane: 'pane-1',
          zoomed_pane: null,
          root: {
            type: 'pane',
            id: 'pane-1',
            content: {
              kind: 'tickets',
              scope: { kind: 'project', id: 'shop' },
              view_id: null,
              mode: 'list',
              who: null,
            },
          },
        },
      ],
    },
  } as unknown as typeof layout.byProject;
}

describe('TicketsPane list: group, sort, age, sprint, person', () => {
  it('Mine opens on To start (#418): started rows dimmed with their track; Shift+g goes on to Status', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 2000 });
    onTestFinished(() => void delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight);
    await work.load();
    const ref = { account: 'jira-acme', key: 'SHOP-151', id: '10151' };
    nextUp.entries = {
      'jira-acme:SHOP-151': { project_id: 'shop', ticket: ref, rank: 1, snoozed_until: null },
    };
    nextUp.loaded = true;
    onTestFinished(() => void (nextUp.entries = {}));
    const { container } = mountBoard('list', 'shop', { who: 'mine' });
    await waitFor(() => expect(row(container, 'SHOP-142')).not.toBeNull());
    expect(groupNames(container)).toEqual(['Up next 1', 'In the queue 1', 'Blocked 1']);
    expect(row(container, 'SHOP-142').classList.contains('dim')).toBe(true);
    expect(row(container, 'SHOP-142').querySelector('.c-stage [role="img"]')).not.toBeNull();
    expect(row(container, 'SHOP-151').classList.contains('dim')).toBe(false);
    await press('G');
    await waitFor(() => expect(groupNames(container)).toEqual(['To Do 1', 'In Progress 1', 'Blocked 1']));
    expect(row(container, 'SHOP-142').classList.contains('dim')).toBe(false);
  });

  it('persists the grouping and the sort with the pane', async () => {
    inLayout();
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-151')).not.toBeNull());
    await press('G');
    await openView();
    await fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'key' } });
    expect(savedContent()).toMatchObject({ group: 'priority', sort: 'key' });
  });

  it("opens with the pane's grouping and sorts within each group", async () => {
    const { container } = mountBoard('list', 'shop', { group: 'priority', sort: 'key' });
    await waitFor(() => expect(row(container, 'SHOP-151')).not.toBeNull());
    expect(keysIn(container)).toEqual([
      '1',
      'jira-acme:SHOP-142',
      'jira-acme:SHOP-160',
      '2',
      'jira-acme:SHOP-120',
      'jira-acme:SHOP-151',
      '3',
      'jira-acme:SHOP-155',
    ]);
  });

  it('shows the days in status under "In status", past 14 days highlighted (#400)', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-151')).not.toBeNull());
    expect(container.querySelector('.cols')?.textContent).toContain('In status');
    const age = (k: string, acc?: string) => row(container, k, acc).querySelector<HTMLElement>('[data-age]')!;
    expect(age('SHOP-142').textContent).toBe('3d');
    expect(age('SHOP-151').textContent).toBe('10d');
    expect(age('SHOP-151').classList.contains('stale')).toBe(false);
    expect(age('SHOP-155').classList.contains('stale')).toBe(true); // 25 days
    expect(age('SHOP-155').title).toBe('25 days in To Do');
  });

  it('turns the Doing header amber above tickets.wip_limit', async () => {
    const { container } = mountBoard('list', 'shop', { group: 'flow' });
    await waitFor(() => expect(row(container, 'SHOP-142')).not.toBeNull());
    const doing = () => container.querySelector<HTMLElement>('[data-group="doing"]');
    await waitFor(() => expect(settings.value()).not.toBeNull());
    expect(doing()?.classList.contains('wip')).toBe(false); // 1 in Doing, default limit 3
    const global = settings.effective[''];
    const value = settings.value()!;
    settings.effective = {
      '': { ...global!, data: { ...global!.data!, value: { ...value, tickets: { wip_limit: 0 } } as never } },
    };
    await tick();
    expect(doing()?.classList.contains('wip')).toBe(true);
    expect(doing()?.textContent).toContain('Above your limit of 0');
    await fireEvent.click(screen.getByRole('button', { name: 'Change the limit' }));
    expect(takeKeyRequest()).toBe('tickets.wip_limit');
    ui.settings = null;
  });

  it('f s keeps the current sprint; row tooltips name the sprint unless grouped by sprint', async () => {
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-155')).not.toBeNull());
    expect(row(container, 'SHOP-142').title).toContain('Sprint: SHOP Sprint 12');
    await press('f');
    await press('s');
    await waitFor(() => expect(row(container, 'SHOP-155')).toBeNull());
    expect(row(container, 'SHOP-142')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^View, narrowed to current sprint/ })).toBeTruthy();
    await openView();
    expect(screen.getByRole('button', { name: /^Current sprint/ }).getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(screen.getByRole('button', { name: /^Current sprint/ }));
    await waitFor(() => expect(row(container, 'SHOP-155')).not.toBeNull());
    await press('f');
    await press('j'); // not a chord: j moves on
    expect(row(container, 'SHOP-155')).not.toBeNull();
    for (let i = 0; i < 2; i++) await press('G'); // sprint
    await waitFor(() => expect(container.querySelector('[data-group="SHOP Sprint 12"]')).toBeNull());
    expect(row(container, 'SHOP-142').title).not.toContain('Sprint:');
  });

  it('narrows to a team person from the Who control, on top of Team, and persists it', async () => {
    inLayout();
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-151')).not.toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: /^View/ })).toBeTruthy());
    await openView();
    await waitFor(() => expect(screen.getByRole('option', { name: /Bob.*\(tracker only\)/ })).toBeTruthy());
    await fireEvent.change(screen.getByLabelText('Person'), { target: { value: 'jira-acme:u-bob' } });
    await waitFor(() => expect(row(container, 'SHOP-120')).not.toBeNull());
    expect(row(container, 'SHOP-151')).toBeNull();
    expect(screen.getByRole('tab', { name: /^Team/ }).getAttribute('aria-selected')).toBe('true');
    expect(savedContent()).toMatchObject({ person: 'jira-acme:u-bob', who: 'anyone' });
    await press('1'); // a who tab clears the person
    expect(savedContent()).toMatchObject({ person: null, who: 'mine' });
  });

  it('no filter chips (#400); a filter that hides the selected ticket selects the first match', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    expect(screen.queryByRole('group', { name: 'Filter by status' })).toBeNull();
    await fireEvent.input(screen.getByLabelText('Filter tickets'), {
      target: { value: 'SHOP-14' },
    });
    await waitFor(() => expect(row(container, 'SHOP-151')).toBeNull());
    await waitFor(() => expect(row(container, 'SHOP-142').classList.contains('selected')).toBe(true));
  });

  it('a person id saved before team people still filters', async () => {
    const { container } = mountBoard('list', 'shop', { who: 'anyone', person: 'u-bob' });
    await waitFor(() => expect(row(container, 'SHOP-120')).not.toBeNull());
    expect(row(container, 'SHOP-151')).toBeNull();
    await openView();
    await waitFor(() =>
      expect((screen.getByLabelText('Person') as HTMLSelectElement).value).toBe('jira-acme:u-bob'),
    );
  });

  it('shows who the ticket PR waits on, and nothing for an assignment alone', async () => {
    const wait = { person: 'gh:anna', name: 'Anna', since: '2026-10-09T10:00:00Z', matched: true } as const;
    const byKey = (k: string) => mock.state.tickets.find((i) => i.ticket.ref.key === k)!;
    byKey('SHOP-142').waiting = [{ ...wait, why: 'review' }];
    byKey('SHOP-151').waiting = [{ ...wait, why: 'assigned', since: null }];
    const { container } = mountBoard('list');
    await waitFor(() => expect(row(container, 'SHOP-142')).not.toBeNull());
    expect(row(container, 'SHOP-142').title).toMatch(/waiting on Anna/);
    expect(row(container, 'SHOP-151').title).not.toMatch(/waiting on/);
  });
});

describe('TicketsPane list: PRs, status chip, selection, row actions', () => {
  it('p opens the only PR in Kelta, P in the browser, several PRs ask', async () => {
    const { container } = mountBoard('list', 'billing');
    await waitFor(() => expect(row(container, '4567', 'redmine-corp')).not.toBeNull());
    await fireEvent.click(row(container, '4567', 'redmine-corp'));
    await press('P', { shiftKey: true });
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.cmd === 'open_external').at(-1)?.args).toMatchObject({
        url: expect.stringContaining('merge_requests/42'),
      }),
    );
    await press('p');
    await waitFor(() => expect(JSON.stringify(layout.get('billing'))).toContain('"review_detail"'));
  });

  it('several PRs open a picker from p', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-142');
    await press('p');
    const menu = await screen.findByRole('menu', { name: 'Open pull request' });
    expect(menu.querySelectorAll('[role="menuitem"]').length).toBe(2);
    await fireEvent.click(screen.getByRole('menuitem', { name: /#98/ }));
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"number":98'));
  });

  it('x and Shift+j select rows; m moves them all through the moves they share', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    await press('x');
    await press('J', { shiftKey: true }); // extends to SHOP-155
    expect(row(container, 'SHOP-151').classList.contains('picked')).toBe(true);
    expect(row(container, 'SHOP-155').classList.contains('picked')).toBe(true);
    await press('m');
    const menu = await screen.findByRole('menu', { name: 'Move 2 tickets' });
    await screen.findAllByRole('menuitem');
    await fireEvent.keyDown(menu, { key: '1' });
    await waitFor(() =>
      expect(
        mock.calls
          .filter((c) => c.cmd === 'tracker_transition')
          .map((c) => (c.args as { ticket: { key: string } }).ticket.key),
      ).toEqual(['SHOP-151', 'SHOP-155']),
    );
    await waitFor(() => expect(container.querySelector('.picked')).toBeNull());
  });

  it('a multi-move that stops early says how many moved and keeps the selection', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    await press('x');
    await press('J', { shiftKey: true });
    await press('m');
    const menu = await screen.findByRole('menu', { name: 'Move 2 tickets' });
    await screen.findAllByRole('menuitem');
    mock.failNext('tracker_transition', { code: 'internal', message: 'jira exploded' });
    await fireEvent.keyDown(menu, { key: '1' });
    await waitFor(() =>
      expect(toasts.list.map((t) => t.toast.text)).toContain('Moved 0 of 2 tickets to In progress'),
    );
    expect(mock.calls.filter((c) => c.cmd === 'tracker_transition').length).toBe(1);
    expect(container.querySelectorAll('.picked').length).toBe(2);
  });

  it('x toggles, Ctrl+click adds, Esc clears the selection', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    await press('x');
    await fireEvent.click(row(container, 'SHOP-142'), { ctrlKey: true });
    expect(container.querySelectorAll('.picked').length).toBe(2);
    await press('x'); // the cursor is on SHOP-142 now
    expect(container.querySelectorAll('.picked').length).toBe(1);
    await press('Escape');
    expect(container.querySelectorAll('.picked').length).toBe(0);
  });

  it('rows carry no buttons (#400): the actions live in the pane; a checkbox shows while picking', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    expect(row(container, 'SHOP-151').querySelector('[role="button"]')).toBeNull();
    await press('x');
    await waitFor(() => expect(row(container, 'SHOP-151').getAttribute('aria-pressed')).toBe('true'));
    await fireEvent.click(row(container, 'SHOP-151').querySelector('[aria-label="Deselect"]')!);
    await waitFor(() => expect(row(container, 'SHOP-151').getAttribute('aria-pressed')).toBeNull());
  });

  it('a read-only tracker refuses assign and comment with the reason', async () => {
    render(TicketsPane, {
      props: {
        projectId: 'shop',
        tabId: 't',
        paneId: 'p',
        content: { kind: 'tickets', scope: { kind: 'all' }, view_id: null, mode: 'list', who: 'anyone' },
        visible: true,
        focused: true,
      },
    });
    const key = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-key="gitlab-corp:#88"]');
      expect(el).not.toBeNull();
      return el!;
    });
    await fireEvent.click(key);
    await press('a');
    await press('c');
    expect(mock.calls.some((c) => c.cmd === 'tracker_assign')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toasts.list.map((t) => t.toast.text)).toEqual([
      "gitlab-corp can't change assignees from Kelta. Open #88 in the browser (o).",
      "gitlab-corp can't take comments from Kelta. Open #88 in the browser (o).",
    ]);
  });
});

describe('TicketsPane split view', () => {
  let width = 1000;
  beforeEach(() => {
    width = 1000;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
    return () => void delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  });
  const detail = () => screen.queryByTestId('ticket-detail');

  it('follows the selection; Space toggles it, g focuses it, Esc returns to the list', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    await waitFor(() => expect(detail()?.getAttribute('aria-label')).toBe('Ticket SHOP-151'));
    await press('j');
    await waitFor(() => expect(detail()?.getAttribute('aria-label')).toBe('Ticket SHOP-155'));
    await press(' ');
    expect(detail()).toBeNull();
    await press(' ');
    expect(detail()).not.toBeNull();
    await press('g');
    await waitFor(() => expect(document.activeElement).toBe(detail()));
    await fireEvent.keyDown(detail()!, { key: 'j' }); // the detail's keys stay in the detail
    expect(detail()?.getAttribute('aria-label')).toBe('Ticket SHOP-155');
    await fireEvent.keyDown(detail()!, { key: 'Escape' });
    expect(document.activeElement).toBe(pane());
    expect(JSON.stringify(layout.get('shop') ?? null)).not.toContain('"ticket_detail"');
  });

  it('walking tickets with j/k lists no workflows until w', async () => {
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    await waitFor(() => expect(detail()).not.toBeNull());
    for (const k of ['j', 'j', 'j', 'j', 'j', 'k', 'k', 'k', 'k', 'k']) await press(k);
    expect(mock.calls.filter((c) => c.cmd === 'workflows_list')).toHaveLength(0);
    await ready(container, 'SHOP-151'); // back on a ticket row (k can stop on a group header)
    await press('w');
    await waitFor(() => expect(ui.sheet?.key).toBe('workflow_run'));
    expect(mock.calls.filter((c) => c.cmd === 'workflows_list')).toHaveLength(1);
  });

  it('Shift+Enter opens the standalone pane; a narrow pane opens it from Space and Enter', async () => {
    const wide = mountBoard('list');
    await ready(wide.container, 'SHOP-151');
    await press('Enter', { shiftKey: true });
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"ticket_detail"'));
    wide.unmount();
    layout.byProject = {};
    width = 600;
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-151');
    expect(detail()).toBeNull();
    await press(' ');
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"ticket_detail"'));
  });

  it('a row with work sits on the stage track; Enter runs the next step, g opens the detail (#417)', async () => {
    await work.load();
    const w = work.forTicket({ account: 'jira-acme', key: 'SHOP-142', id: '10142' })!;
    work.upsert({ ...w, review_due: true });
    const { container } = mountBoard('list');
    await ready(container, 'SHOP-142');
    // Now's stage track (#399, #400): a diff to review sits with Claude, my move; named on the selected row
    const track = row(container, 'SHOP-142').querySelector('[role="img"]')!;
    expect(track.getAttribute('aria-label')).toMatch(/^At Claude, your move/);
    expect(track.textContent?.trim()).toBe('Claude');
    expect(row(container, 'SHOP-151').querySelector('[role="img"]')?.getAttribute('aria-label')).toMatch(
      /^At Ticket/,
    );
    await press('?');
    expect(screen.getByTestId('list-keys').textContent).toContain('Review changes'); // named before Enter
    await press('Escape');
    vi.mocked(runPrimary).mockClear();
    await press('Enter', { metaKey: true }); // #141's batch start, not the phase action
    expect(vi.mocked(runPrimary)).not.toHaveBeenCalled();
    await press('Enter'); // the detail shown or not: Enter is the next step, as in the Queue
    expect(vi.mocked(runPrimary)).toHaveBeenCalledWith(expect.objectContaining({ id: w.id }));
    await press('g');
    await waitFor(() => expect(document.activeElement).toBe(detail()));
    await fireEvent.keyDown(detail()!, { key: 'Escape' });
    // No work: Enter starts it, through the start sheet.
    await ready(container, 'SHOP-151');
    await press('?');
    expect(screen.getByTestId('list-keys').textContent).toContain('Start work');
    await press('Escape');
    await press('Enter');
    await waitFor(() => expect(ui.sheet?.key).toBe('start_work'));
  });

  it('board: Enter on a card with work runs its next step, as in the list (#417)', async () => {
    await work.load();
    const w = work.forTicket({ account: 'jira-acme', key: 'SHOP-142', id: '10142' })!;
    work.upsert({ ...w, review_due: true });
    vi.mocked(runPrimary).mockClear();
    const { container } = mountBoard();
    await ready(container, 'SHOP-142');
    await press('l'); // SHOP-142 sits in the next lane
    await press('?');
    expect(screen.getByTestId('list-keys').textContent).toContain('Review changes');
    await press('Escape');
    await press('Enter');
    expect(vi.mocked(runPrimary)).toHaveBeenCalledWith(expect.objectContaining({ id: w.id }));
  });
});

describe('TicketsPane in the rail Tickets view', () => {
  const mountGlobal = () =>
    render(TicketsPane, {
      props: {
        projectId: GLOBAL,
        tabId: GLOBAL,
        paneId: 'tickets',
        content: globalContent('tickets') as Extract<PaneContent, { kind: 'tickets' }>,
        visible: true,
        focused: true,
      },
    });

  beforeEach(() => localStorage.removeItem('kelta.view.tickets'));

  it('remembers who across restarts and opens a ticket in its own project, leaving the view', async () => {
    // Pre-#270 state seeds the GLOBAL layout once.
    localStorage.setItem('kelta.view.tickets', JSON.stringify({ who: 'anyone' }));
    await loadGlobalLayout();
    expect(globalContent('tickets')).toMatchObject({ who: 'anyone', mode: 'list' });
    await activateProject('billing');
    ui.view = 'tickets';
    const { container } = mountGlobal();
    await ready(container, 'SHOP-151');
    await press('2');
    expect(globalContent('tickets')).toMatchObject({ who: 'unassigned', scope: { kind: 'all' } });
    await layout.flush(GLOBAL);
    expect(JSON.stringify(mock.state.layouts[GLOBAL])).toContain('"who":"unassigned"');
    await press('3');
    await ready(container, 'SHOP-151');
    await press('Enter', { shiftKey: true });
    await waitFor(() => expect(JSON.stringify(layout.get('shop'))).toContain('"ticket_detail"'));
    expect([ui.view, projects.activeId]).toEqual([null, 'shop']);
    expect(JSON.stringify(layout.get(GLOBAL))).not.toContain('ticket_detail');
  });

  it('with no source at all: the empty state picks a board for a source feeding no project', async () => {
    mockSources().length = 0;
    await settings.load();
    mountGlobal();
    expect(await screen.findByText('Add a ticket source: pick a board')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /^Mine/ })).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Pick a board' }));
    expect(ui.sheet).toMatchObject({ key: 'tracker.source_picker', props: { projectId: undefined } });
  });

  it('lists every source, groups by source and narrows with f v to one source or one of its views', async () => {
    inLayout();
    const { container } = render(TicketsPane, {
      props: {
        projectId: 'shop',
        tabId: 'tab-1',
        paneId: 'pane-1',
        content: { kind: 'tickets', scope: { kind: 'all' }, view_id: null, mode: 'list', who: 'anyone' },
        visible: true,
        focused: true,
      },
    });
    // the source feeding no project is listed too
    await waitFor(() => expect(row(container, '#88', 'gitlab-corp')).not.toBeNull());
    expect(screen.queryByRole('tab', { name: 'Display mode' })).toBeNull(); // several sources: no board
    expect(screen.getByRole('tab', { name: /^Team/ })).toBeTruthy();
    await openView();
    await fireEvent.change(screen.getByLabelText('Group (Shift+G)'), { target: { value: 'source' } });
    await waitFor(() => expect(groupNames(container).some((g) => g?.startsWith('Ops board'))).toBe(true));
    expect(groupNames(container)).toContain('Billing board 4');

    await press('f');
    await press('v');
    const items = (await screen.findAllByRole('menuitem')).map((m) => m.textContent?.trim());
    expect(items).toEqual([
      'All sources',
      'Shop board',
      'My open', // indented under its source
      'Current sprint',
      'Billing board',
      'Kelta tools board',
      'Ops board',
      'Add source…',
    ]);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Ops board' }));
    await waitFor(() =>
      // the pane's raw pick: the core resolves it
      expect(mock.calls.filter((c) => c.cmd === 'tracker_list').at(-1)?.args).toMatchObject({
        scope: { kind: 'all' },
        source_id: 'ops',
        view_id: null,
      }),
    );
    expect(savedContent()).toMatchObject({ source_id: 'ops', view_id: null });
    await waitFor(() => expect(row(container, 'SHOP-151')).toBeNull());
    // one source in effect (once the core's page says so): the board is offered, on its columns
    expect(await screen.findByRole('tab', { name: /Board/ })).toBeTruthy();
    await press('f');
    await press('v');
    await fireEvent.click(await screen.findByRole('menuitem', { name: /Current sprint/ }));
    expect(savedContent()).toMatchObject({ source_id: 'shop', view_id: 'sprint' });
    expect(await screen.findByRole('button', { name: /Shop board · Current sprint/ })).toBeTruthy();
  });

  it('renders the scope and view the core resolved, not its own reading of the pane (#264)', async () => {
    // the core narrows the pane to the Shop board's sprint view although the pane asked for none
    const created = createMockTransport({ latencyMs: 15 });
    mock = created.controls;
    setTransport({
      ...created.transport,
      invoke: async <T>(cmd: string, args?: Record<string, unknown> | Uint8Array) => {
        const r = await created.transport.invoke<T>(cmd, args);
        return (
          cmd === 'tracker_list' ? { ...r, scope: { kind: 'source', id: 'shop' }, view_id: 'sprint' } : r
        ) as T;
      },
    });
    await Promise.all([projects.load(), settings.load()]);
    inLayout();
    render(TicketsPane, {
      props: {
        projectId: 'shop',
        tabId: 'tab-1',
        paneId: 'pane-1',
        content: { kind: 'tickets', scope: { kind: 'all' }, view_id: null, mode: 'list', who: 'anyone' },
        visible: true,
        focused: true,
      },
    });
    expect(await screen.findByRole('button', { name: /Shop board · Current sprint/ })).toBeTruthy();
    expect(mock.calls.find((c) => c.cmd === 'tracker_list')?.args).toMatchObject({
      scope: { kind: 'all' },
      source_id: null,
    });
  });
});

describe('TicketsPane steps (#551)', () => {
  const stepDef = (id: string, label: string) => ({
    id,
    label,
    enter: [],
    transition_to: null,
    comment: null,
  });
  const shop = (key: string) => ({ account: 'jira-acme', key, id: key.replace('SHOP-', '10') });
  const at = (key: string, step_id: string) =>
    ticketSteps.apply({
      type: 'ticket.step',
      step: {
        ticket: shop(key),
        source_id: 'shop',
        step_id,
        entered_at: '2026-01-01T00:00:00Z',
        by: 'manual',
      },
    });
  const stepCalls = () => mock.calls.filter((c) => c.cmd === 'ticket_step_set');
  const LANES = ['__not_started', 'implementing', 'pr', 'review', 'merge', 'done'];
  const lanesOf = (c: HTMLElement) =>
    [...c.querySelectorAll<HTMLElement>('[data-column]')].map((l) => l.dataset.column);

  beforeEach(() => {
    ticketSteps.byKey = {};
  });

  /** Billing follows its own steps, so the scope holds two sets of steps. */
  async function twoFlows(extra: Record<string, unknown> = {}): Promise<HTMLElement> {
    mockSources().find((s) => s.id === 'billing')!.tracker.pipeline = [
      stepDef('build', 'Build'),
      stepDef('ship', 'Ship'),
    ];
    await settings.load();
    inLayout();
    const { container } = render(TicketsPane, {
      props: {
        projectId: 'shop',
        tabId: 'tab-1',
        paneId: 'pane-1',
        content: {
          kind: 'tickets',
          scope: { kind: 'all' },
          view_id: null,
          mode: 'list',
          who: 'anyone',
          ...extra,
        },
        visible: true,
        focused: true,
      },
    });
    if (!extra.who) await waitFor(() => expect(row(container, 'SHOP-151')).not.toBeNull());
    return container;
  }

  it('lists a Steps section when the scope holds two sets of steps; a pick narrows and saves, a source clears it', async () => {
    const container = await twoFlows();
    await press('f');
    await press('v');
    const items = (await screen.findAllByRole('menuitem')).map((m) => m.textContent?.trim() ?? '');
    expect(items[0]).toMatch(/^Implementing → PR → Review → Merge → Done/);
    expect(items[1]).toMatch(/^Build → Ship\s*Billing board$/);
    expect(items[2]).toBe('All sources');
    expect(screen.getByText('Steps')).toBeTruthy();
    await fireEvent.click(screen.getByRole('menuitem', { name: /^Build → Ship/ }));
    await waitFor(() => expect(row(container, 'SHOP-151')).toBeNull());
    expect(container.querySelectorAll('[data-key]').length).toBeGreaterThan(0);
    expect(savedContent()).toMatchObject({ steps: 'build,ship', source_id: null });
    expect(await screen.findByRole('button', { name: /Steps: Build → Ship/ })).toBeTruthy();
    await press('f');
    await press('v');
    await fireEvent.click(await screen.findByRole('menuitem', { name: 'Shop board' }));
    expect(savedContent()).toMatchObject({ steps: null, source_id: 'shop' });
  });

  it('a Steps pick that empties the list shows the list empty state naming the steps, not "No match"', async () => {
    await twoFlows({ who: 'unassigned', steps: 'build,ship' });
    expect(await screen.findByText(/Every ticket on Steps: Build → Ship has an owner/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });

  it('Group by Step is dimmed while the list mixes steps, and enabled after a Steps pick', async () => {
    await twoFlows();
    await openView();
    const option = () => screen.getByRole('option', { name: 'Step' });
    expect(option().getAttribute('aria-disabled')).toBe('true');
    expect(option().getAttribute('title')).toBe(
      'Your sources follow different steps. Pick one set of steps in the source menu (v).',
    );
    await press('Escape');
    await press('f');
    await press('v');
    await fireEvent.click(await screen.findByRole('menuitem', { name: /^Build → Ship/ }));
    await openView();
    expect(option().getAttribute('aria-disabled')).toBeNull();
  });

  it('board lanes: Not started, the steps in order, then Other when non-empty', async () => {
    await work.load();
    const { container } = mountBoard('board', 'shop', { group: 'step' });
    await ready(container);
    expect(lanesOf(container)).toEqual(LANES);
    expect(laneOf(container, 'SHOP-151')).toBe('__not_started');
    at('SHOP-120', 'review');
    at('SHOP-142', 'gone');
    await waitFor(() => expect(laneOf(container, 'SHOP-120')).toBe('review'));
    expect(laneOf(container, 'SHOP-142')).toBe('__other');
    expect(lanesOf(container)).toEqual([...LANES, '__other']);
  });

  it('Shift+→ moves a card to the next step, Shift+← back; the event moves it live', async () => {
    await work.load();
    const { container } = mountBoard('board', 'shop', { group: 'step' });
    await ready(container, 'SHOP-142');
    await shiftRight();
    await waitFor(() => expect(stepCalls().at(-1)?.args).toMatchObject({ step_id: 'implementing' }));
    // The app's event bus is not wired here: the store applies the core's `ticket.step` by hand.
    at('SHOP-142', 'implementing');
    await waitFor(() => expect(laneOf(container, 'SHOP-142')).toBe('implementing'));
    const lists = mock.calls.filter((c) => c.cmd === 'tracker_list').length;
    at('SHOP-142', 'merge');
    await waitFor(() => expect(laneOf(container, 'SHOP-142')).toBe('merge'));
    expect(mock.calls.filter((c) => c.cmd === 'tracker_list').length).toBe(lists);
    await fireEvent.keyDown(screen.getByTestId('tickets-pane'), { key: 'ArrowLeft', shiftKey: true });
    await waitFor(() => expect(stepCalls().at(-1)?.args).toMatchObject({ step_id: 'review' }));
  });

  it('a card without work is refused with a toast and calls nothing', async () => {
    await work.load();
    const { container } = mountBoard('board', 'shop', { group: 'step' });
    await ready(container, 'SHOP-151');
    await shiftRight();
    await waitFor(() =>
      expect(toasts.list.some((x) => x.toast.text === 'No work on this ticket yet. Start work first.')).toBe(
        true,
      ),
    );
    expect(stepCalls()).toEqual([]);
    expect(laneOf(container, 'SHOP-151')).toBe('__not_started');
  });

  it('dragging to a step lane moves there; a drop on Not started does nothing', async () => {
    await work.load();
    const { container } = mountBoard('board', 'shop', { group: 'step' });
    await ready(container, 'SHOP-142');
    const lane = (id: string) => container.querySelector<HTMLElement>(`[data-column="${id}"]`)!;
    await fireEvent.dragStart(card(container, 'SHOP-142')!);
    await fireEvent.drop(lane('__not_started'));
    expect(stepCalls()).toEqual([]);
    await fireEvent.dragStart(card(container, 'SHOP-142')!);
    await fireEvent.drop(lane('pr'));
    await waitFor(() => expect(stepCalls().at(-1)?.args).toMatchObject({ step_id: 'pr' }));
  });
});
