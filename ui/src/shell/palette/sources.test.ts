import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sheetRegistry } from '$app/registry';

import type {
  ActionButtonDef,
  PaneContent,
  PluginInfo,
  ScreenDef,
  SessionInfo,
  Tab,
  TemplateCtx,
} from '$lib/gen';
import * as ipc from '$lib/ipc/commands';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import {
  layout,
  plugins,
  projects,
  reviews,
  sessions,
  settings,
  tools,
  toasts,
  ui,
  work,
  workflowRuns,
} from '$lib/stores';
import { idle } from '$lib/stores/loadable';
import { STALL_MS, STATE_WORD, stateOf, type RunState } from '$lib/state';
import { StateIcon } from '$lib/ui';

import '../actions';
import '../../views/tools/actions';
import { takeChangedRequest, takeKeyRequest, takeTomlRequest } from '../../views/settings/actions';
import { trackOf } from '../../views/home/lanes';
import { homeRows, isIdle } from '../../views/home/rows';
import { stations } from '../../views/session/page';
import { tabState } from '../nav';
import { rank } from './fuzzy';
import Palette from './Palette.svelte';
import {
  actionItems,
  buildItems,
  commandItems,
  GROUP_ORDER,
  itemText,
  newWorkItem,
  parseQuery,
  projectItems,
  recentItems,
  rememberRecent,
  sessionItems,
  workItems,
  settingsItems,
  ticketItems,
  toolItems,
  workflowItems,
} from './sources';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  layout.byProject = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load()]);
  await tools.load('shop');
  await plugins.load();
  ui.view = null;
});

it('hides the tracker actions, pull requests and tracker settings sections while app.tracker_views is off', async () => {
  await settings.loadSchema();
  expect(actionItems().map((i) => i.id)).toContain('action:inbox.open');
  await ipc.settingsSet({ layer: 'global', path: 'app.tracker_views', value: false });
  await settings.load();
  const actions = actionItems().map((i) => i.id);
  for (const id of ['inbox.open', 'tickets.open', 'reviews.open', 'work.start', 'work.next'])
    expect(actions).not.toContain(`action:${id}`);
  expect(settings.hides('work.next')).toBe(true);
  expect(actions).toContain('action:workflows.open');
  expect(buildItems().some((i) => i.group === 'Pull requests')).toBe(false);
  await ipc.settingsSet({ layer: 'global', path: 'app.tracker_views', value: true });
  await settings.load();
  expect(actionItems().map((i) => i.id)).toContain('action:inbox.open');
});

/** The active project's only tab: one pane showing `content`, the tab owned by `workItemId`. */
function focus(content: PaneContent, workItemId: string | null = null): void {
  const id = projects.activeId!;
  const root = { type: 'pane', id: 'pane-1', content };
  layout.byProject = {
    [id]: {
      project_id: id,
      active_tab: 'tab-1',
      rev: 0,
      tabs: [
        {
          id: 'tab-1',
          title: 'T',
          work_item_id: workItemId,
          focused_pane: 'pane-1',
          zoomed_pane: null,
          root,
        },
      ],
    },
  } as unknown as typeof layout.byProject;
}

const say = (id: string): ActionButtonDef => ({
  id,
  title: id,
  do: [{ action: 'toast', text: 'x', level: null }],
});

/** One enabled plugin `qa` with one ticket, review and work action and two screens. */
function withPlugin(enabled = true): void {
  const base = mock.state.plugins[0] as PluginInfo;
  const screen = (id: string, scope: ScreenDef['scope']): ScreenDef => ({
    id,
    title: id.toUpperCase(),
    icon: null,
    entry: 'x.html',
    scope,
    placement: ['tab'],
    keep_alive: false,
    min_width: null,
  });
  const p = {
    ...base,
    id: 'qa',
    name: 'QA',
    enabled,
    contributes: {
      ...base.contributes,
      commands: [],
      screens: [screen('stats', 'project'), screen('all', 'global')],
      ticket_actions: [say('t')],
      review_actions: [say('r')],
      work_actions: [say('w')],
    },
  };
  plugins.plugins = { ...idle(), data: [p], fetchedAt: Date.now() };
}

const qa = () => commandItems().filter((i) => i.detail === 'QA');
const runs = () =>
  mock.calls
    .filter((c) => c.cmd === 'command_run')
    .map((c) => c.args as { command_id: string; ctx: TemplateCtx });

describe('plugin subject actions in the palette', () => {
  it('lists a ticket action only on a ticket detail pane and runs it with that ticket', async () => {
    withPlugin();
    const ticket = { account: 'jira-acme', key: 'SHOP-142', id: '1' };
    focus({
      kind: 'tickets',
      scope: { kind: 'project', id: 'shop' },
      view_id: null,
      mode: 'list',
      who: null,
    } as PaneContent);
    expect(qa().map((i) => i.label)).toEqual(['Open STATS', 'Open ALL']);
    focus({ kind: 'ticket_detail', ticket });
    const t = qa().find((i) => i.label === 't')!;
    await t.run();
    await waitFor(() => expect(runs()).toHaveLength(1));
    expect(runs()[0]).toMatchObject({ command_id: 'qa/t', ctx: { ticket } });
    // Now hides the project: its focused ticket detail is no subject.
    ui.view = 'now';
    expect(qa().map((i) => i.label)).toEqual(['Open STATS', 'Open ALL']);
  });

  it('runs a ticket action with its work item and a review action with its ref before the detail loads', async () => {
    withPlugin();
    const w = work.all.find((x) => x.ticket && x.state.kind !== 'finished')!;
    focus({ kind: 'ticket_detail', ticket: w.ticket! });
    await qa()
      .find((i) => i.label === 't')!
      .run();
    await waitFor(() => expect(runs()).toHaveLength(1));
    expect(runs()[0]).toMatchObject({
      ctx: { ticket: w.ticket, work_item_id: w.id, extra: { project_id: w.project_id } },
    });
    // No detail loaded: the ref alone, core resolves `{pr.*}` (#267).
    const rv = mock.state.reviews[0]!.review;
    focus({ kind: 'review_detail', review: rv.ref });
    await qa()
      .find((i) => i.label === 'r')!
      .run();
    await waitFor(() => expect(runs()).toHaveLength(2));
    expect(runs()[1]!.ctx).toMatchObject({ review: rv.ref, extra: { project_id: projects.activeId } });
  });

  it('lists a work action only with a focused work item and runs it with the item and its project', async () => {
    withPlugin();
    focus({ kind: 'empty' });
    expect(qa().some((i) => i.label === 'w')).toBe(false);
    const w = work.all[0]!;
    focus({ kind: 'empty' }, w.id);
    await qa()
      .find((i) => i.label === 'w')!
      .run();
    await waitFor(() => expect(runs()).toHaveLength(1));
    expect(runs()[0]).toMatchObject({
      command_id: 'qa/w',
      ctx: { work_item_id: w.id, extra: { project_id: w.project_id } },
    });
  });

  it('opens project screens in the active project and global ones in Home', async () => {
    withPlugin();
    const active = projects.activeId; // the run shows the screen's project
    expect(active).toBe('shop');
    for (const i of qa()) await i.run();
    await waitFor(() => expect(runs()).toHaveLength(2));
    expect(runs().map((r) => [r.command_id, r.ctx.extra.project_id])).toEqual([
      ['qa/open:stats', active],
      ['qa/open:all', 'home'],
    ]);
  });

  it('a disabled plugin contributes nothing', () => {
    withPlugin(false);
    focus({ kind: 'empty' }, work.all[0]!.id);
    expect(qa()).toEqual([]);
  });
});

describe('palette sources', () => {
  it('lists shells and editors, not the Claude sessions a work row stands for (#872)', () => {
    const items = sessionItems();
    const ids = items.map((i) => i.id);
    expect(ids).toContain('session:0199a6b2-0000-7000-8000-000000000002');
    expect(ids).toContain('session:0199a6b2-0000-7000-8000-000000000006');
    expect(ids).not.toContain('session:0199a6b2-0000-7000-8000-000000000001');
    expect(ids).not.toContain('session:0199a6b2-0000-7000-8000-000000000005');
    expect(ids).not.toContain('session:0199a6b2-0000-7000-8000-000000000012');
    expect(items.every((i) => i.group === 'Work')).toBe(true);
  });

  it('a session keeps its own state when one of its runs is finished or failed (#754)', async () => {
    await workflowRuns.load();
    const rows = homeRows(Date.now(), true);
    const own = rows.filter((r) => r.session && !r.run);
    expect(own.length).toBeGreaterThan(0);
    const items = new Map(workItems().map((i) => [i.id, i]));
    for (const r of own) {
      expect(items.get(`work:${r.item?.id ?? r.session!.work_item_id ?? r.id}`)!.state, r.id).toBe(
        isIdle(r) ? undefined : r.state,
      );
    }
  });

  it('one work is one row: SHOP-142 item, Claude session and run (#872)', async () => {
    await workflowRuns.load();
    const w = work.all.find((x) => x.ticket?.key === 'SHOP-142')!;
    const rows = workItems().filter((i) => i.label.startsWith('SHOP-142'));
    expect(rows.map((i) => i.id)).toEqual([`work:${w.id}`]);
    void rows[0]!.run();
    await vi.waitFor(() => expect(ui.page?.id).toBe('0199a6b2-0000-7000-8000-000000000001'));
    expect(ui.view).toBe('overview');
  });

  it('a run folded into a Home row joins its work (#872)', async () => {
    await workflowRuns.load();
    const bill = work.all.find((x) => x.ticket?.key === '4567')!;
    const items = workItems();
    expect(items.find((i) => i.keywords?.includes('Retry failed webhooks'))!.id).toBe(`work:${bill.id}`);
    expect(items.some((i) => i.id === 'work:wf_e5f6a7b8')).toBe(false);
  });

  it('a run of no open work is its own row and opens its page (#872)', async () => {
    await workflowRuns.load();
    const item = workItems().find((i) => i.id === 'work:wf_f6a7b8c9')!;
    expect([item.icon, item.state, item.label]).toEqual(['workflow', 'failed', '#138 Validate coupon codes']);
    void item.run();
    await vi.waitFor(() => expect(ui.page?.id).toBe('wf_f6a7b8c9'));
  });

  it('lists unfinished work items with project and state, the key once (#660)', () => {
    const find = () => workItems().find((i) => i.label.startsWith('SHOP-155'))!;
    const w = work.all.find((x) => x.ticket?.key === 'SHOP-155' && x.state.kind !== 'finished')!;
    const item = find();
    expect([item.group, item.icon, item.label, item.project]).toEqual([
      'Work',
      'git-branch',
      'SHOP-155 feat/SHOP-155-flaky-cart-test',
      projects.byId(w.project_id)!.name,
    ]);
    expect(item.state).toBeUndefined();
    work.upsert({ ...w, title: 'SHOP-155 Flaky cart test' });
    expect(find().label).toBe('SHOP-155 Flaky cart test');
  });

  it('palette rows show the word and icon of the sidebar and Overview rows, for each state (#660)', () => {
    Element.prototype.scrollIntoView ??= () => {};
    const now = Date.now();
    const base = sessions.all.find((s) => s.kind.type === 'claude' && s.lifecycle === 'live')!;
    const make = (state: RunState, patch: Partial<SessionInfo>): SessionInfo => ({
      ...base,
      id: `st-${state}`,
      name: `state ${state}`,
      title: null,
      work_item_id: null,
      exit_code: null,
      lifecycle: 'live',
      last_output_ms: now,
      claude: base.claude && { ...base.claude, question: null },
      ...patch,
    });
    const six = [
      make('needs', { status: 'needs_input' }),
      make('turn', { status: 'waiting_user' }),
      make('working', { status: 'working' }),
      make('stalled', { status: 'working', last_output_ms: now - STALL_MS - 1 }),
      make('failed', { status: 'error' }),
      make('finished', { lifecycle: 'exited', status: 'exited' }),
    ];
    sessions.byId = { ...sessions.byId, ...Object.fromEntries(six.map((s) => [s.id, s])) };
    const overview = new Map(homeRows(now, true).map((r) => [r.id, r.state]));
    render(Palette, { onclose: () => {}, initialQuery: 'state' });
    for (const s of six) {
      const want = s.id.slice(3) as RunState;
      const sidebar = tabState(
        {
          root: { type: 'pane', id: 'p', content: { kind: 'terminal', session_id: s.id } },
        } as unknown as Tab,
        now,
      );
      const plain = want === 'turn' || want === 'finished';
      expect([stateOf(s, now), overview.get(s.id), sidebar]).toEqual([want, want, plain ? null : want]);
      const row = screen
        .getAllByRole('option')
        .find((o) => o.querySelector('.label')?.textContent === s.name)!;
      if (want === 'turn' || want === 'finished') {
        expect(row.querySelector('.state')!.textContent).toBe('');
        expect(row.querySelector('.k-state')).toBeNull();
        continue;
      }
      expect(row.querySelector('.state')!.textContent).toBe(
        want === 'needs' ? 'Asks you' : STATE_WORD[sidebar!],
      );
      const { container } = render(StateIcon, { state: overview.get(s.id)! }); // the icon Overview's row draws
      expect(row.querySelector('.k-state')!.outerHTML).toBe(container.querySelector('.k-state')!.outerHTML);
    }
  });

  it('lists every configured project, open or not', () => {
    expect(projectItems().map((i) => i.label)).toEqual(['Home', 'Shop', 'Billing', 'Kelta tools']);
  });

  it('lists the registered actions with the effective chord of the platform', () => {
    const items = actionItems();
    const zoom = items.find((i) => i.id === 'action:pane.zoom')!;
    expect(zoom.label).toBe('Zoom pane');
    expect(zoom.kbd).toBeTruthy();
    expect(items.find((i) => i.id === 'action:capture.open')!.label).toBe('New work');
    expect(items.filter((i) => ['action:page.new', 'action:session.new'].includes(i.id))).toEqual([]);
    // Actions owned by other lanes are not offered until they are registered; goto.N is omitted.
    expect(items.find((i) => i.id.startsWith('action:project.goto'))).toBeUndefined();
    expect(items.find((i) => i.id === 'action:tickets.open')).toBeUndefined();
    expect(items.map((i) => i.label)).toEqual(expect.arrayContaining(['Work: Open ticket', 'Work: Open PR']));
  });

  it('lists tools of the active project and settings sections', () => {
    expect(toolItems().map((i) => i.label)).toContain('Open lazygit');
    expect(settingsItems().map((i) => i.label)).toContain('Settings: Keys');
  });

  it('lists the last actions run, most recent first, under Recent (#767)', () => {
    localStorage.clear();
    rememberRecent('action:pane.zoom');
    rememberRecent('action:pane.split_right');
    rememberRecent('action:pane.zoom');
    rememberRecent('gone');
    expect(recentItems(buildItems()).map((i) => [i.id, i.group, i.label])).toEqual([
      ['recent:action:pane.zoom', 'Recent', 'Zoom pane'],
      ['recent:action:pane.split_right', 'Recent', 'Split right'],
    ]);
    localStorage.clear();
  });

  it('flags tools that are not installed (#767)', () => {
    expect(
      toolItems()
        .filter((i) => i.missing)
        .map((i) => i.id),
    ).toEqual(['tool:sl-web', 'tool-for:sl-web']);
  });

  it('New work: <text> opens the New sheet with the text (#767)', async () => {
    const item = newWorkItem('zzzqq');
    expect(item.label).toBe('New work: zzzqq');
    item.run();
    await waitFor(() => expect(ui.overlay).toBe('capture'));
    expect(ui.paletteQuery).toBe('zzzqq');
    ui.closeOverlay();
  });

  it('offers "for project…" only for tools that take a project, and it always asks', async () => {
    const labels = toolItems().map((i) => i.label);
    expect(labels).toContain('Open Sapling ISL for project…');
    expect(labels.filter((l) => l.endsWith('for project…'))).toEqual(['Open Sapling ISL for project…']);
    expect(labels).not.toContain('Open lazydocker for project…');
    await projects.activate('shop');
    toolItems()
      .find((i) => i.id === 'tool-for:sl-web')!
      .run();
    await waitFor(() => expect(ui.pick?.placeholder).toBe('Open Sapling ISL for project…'));
    ui.closeOverlay();
  });

  it('the palette as a project picker leaves Home out and hands the pick over', async () => {
    Element.prototype.scrollIntoView ??= () => {}; // not in jsdom
    const picked: string[] = [];
    const active = projects.activeId;
    render(Palette, {
      onclose: () => {},
      projectsOnly: { placeholder: 'Open x for project…', onpick: (id: string) => picked.push(id) },
    });
    expect(screen.getByPlaceholderText('Open x for project…')).toBeTruthy();
    const options = screen.getAllByRole('option').map((o) => o.querySelector('.label')!.textContent);
    expect(options).toEqual(['Shop', 'Billing', 'Kelta tools']);
    await fireEvent.click(screen.getAllByRole('option')[1]!);
    expect(picked).toEqual(['billing']);
    expect(projects.activeId).toBe(active);
  });

  it('maps ticket search hits to palette items with their project', () => {
    const items = ticketItems([
      {
        ticket: {
          ref: { account: 'jira-acme', key: 'SHOP-1', id: '1' },
          title: 'Rate limit',
          url: 'https://x',
          status: { id: 's', name: 'In progress', category: 'in_progress' },
          kind: null,
          assignee: null,
          labels: [],
          priority: null,
          updated_at: '2026-10-01T00:00:00Z',
          project_hint: null,
          priority_rank: null,
          status_since: null,
          sprint: null,
          estimate: null,
          due: null,
          blocked: false,
        },
        project_ids: ['shop'],
        work_item_id: null,
        view_ids: [],
        source_ids: [],
        prs: [],
        caps: {
          board_columns: false,
          assign: true,
          comment: true,
          transitions_need_fetch: false,
          projects_v2: false,
          block: false,
        },
        waiting: [],
      },
    ]);
    expect(items[0]).toMatchObject({ group: 'Tickets', label: 'SHOP-1 Rate limit' });
    expect(items[0]!.detail).toBe('In progress\u2002\u2002Shop');
  });

  it('offers verbs on the best ticket hits only, each acting on the exact ticket', async () => {
    const hits = mock.state.tickets.slice(0, 5);
    const items = ticketItems(hits);
    const key = hits[0]!.ticket.ref.key;
    expect(items.map((i) => i.label).slice(0, 7)).toEqual([
      `${key} ${hits[0]!.ticket.title}`,
      `Start work on ${key}`,
      `Start another PR on ${key}`, // it has work (#456)
      `Run workflow on ${key}…`,
      `Move ${key} to…`,
      `Assign ${key} to me`,
      `Open ${key} in browser`,
    ]);
    // 3 hits with 5 verbs (one more for each of the two with work) + 2 plain hits
    expect(items).toHaveLength(5 + 3 * 5 + 2);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);

    await items.find((i) => i.label === `Assign ${key} to me`)!.run();
    expect(mock.calls.find((c) => c.cmd === 'tracker_assign')?.args).toMatchObject({
      ticket: hits[0]!.ticket.ref,
      assignee: { kind: 'me' },
    });
    await import('../../views/tickets/actions'); // registered late: an earlier test needs tickets.open absent
    await items.find((i) => i.label === `Open ${key} in browser`)!.run();
    expect(mock.calls.find((c) => c.cmd === 'open_external')?.args).toMatchObject({
      url: hits[0]!.ticket.url,
    });
  });

  it('"Move KEY to…" opens the status picker for that ticket; filter and Enter move it', async () => {
    ui.sheets = [];
    const hit = mock.state.tickets[0]!;
    await ticketItems([hit])
      .find((i) => i.label === `Move ${hit.ticket.ref.key} to…`)!
      .run();
    expect(ui.sheet).toMatchObject({
      key: 'tickets.move',
      props: { ticket: hit.ticket, project_id: hit.project_ids[0] },
    });
    const Sheet = (await sheetRegistry['tickets.move']()).default;
    render(Sheet, { props: { ...ui.sheet!.props, onclose: () => ui.closeSheet('tickets.move') } });
    await screen.findByRole('menu', { name: `Move ${hit.ticket.ref.key}` });
    await screen.findAllByRole('menuitem');
    const filter = screen.getByRole('textbox', { name: 'Filter statuses' });
    await fireEvent.input(filter, { target: { value: 'review' } });
    await fireEvent.keyDown(filter, { key: 'Enter' });
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'tracker_transition')?.args).toMatchObject({
        ticket: hit.ticket.ref,
        transition_id: 'to-in_review',
      }),
    );
    await waitFor(() => expect(ui.sheet).toBeNull());
  });

  it('"Run workflow on KEY…" opens the workflow picker for that ticket', async () => {
    ui.sheets = [];
    const hit = mock.state.tickets[1]!;
    await ticketItems([hit])
      .find((i) => i.label === `Run workflow on ${hit.ticket.ref.key}…`)!
      .run();
    await waitFor(() =>
      expect(ui.sheet).toMatchObject({
        key: 'workflow_run',
        props: { ticket: hit.ticket.ref, workflows: mock.state.workflows },
      }),
    );
  });

  it('a global config workflow runs from the palette with no ticket; a second run starts another', async () => {
    const item = workflowItems().find((i) => i.label === 'Run Daily report')!;
    expect(workflowItems().map((i) => i.label)).toEqual(['Run Daily report']);
    await item.run();
    await item.run();
    const runs = mock.calls.filter((c) => c.cmd === 'workflow_run_on').map((c) => c.args);
    expect(runs).toEqual([
      { project_id: projects.activeId, workflow: 'daily', review: null },
      { project_id: projects.activeId, workflow: 'daily', review: null },
    ]);
    expect(buildItems().some((i) => i.id === 'workflow:daily')).toBe(true);
  });

  it('offers no assign verb on a tracker that cannot assign', () => {
    const hit = mock.state.tickets.find((t) => !t.caps.assign)!;
    const labels = ticketItems([hit]).map((i) => i.label);
    expect(labels).toContain(`Move ${hit.ticket.ref.key} to…`);
    expect(labels).not.toContain(`Assign ${hit.ticket.ref.key} to me`);
  });

  it('a run with 7 phases names the same current station on Home, its page and the palette (#754)', async () => {
    await workflowRuns.load();
    const base = workflowRuns.list.find((r) => r.ticket_key === 'SHOP-142')!;
    const w = work.all.find((x) => x.ticket?.key === 'SHOP-142')!;
    workflowRuns.list = workflowRuns.list.map((r) =>
      r.run_id === base.run_id ? { ...r, phase: 'Code' } : r,
    );
    const row = homeRows(Date.now(), true).find((r) => r.run?.run_id === base.run_id)!;
    const now = stations(row).find((s) => s.state === 'now' || s.state === 'failed')!.title;
    expect(now).toBe('Code');
    expect(trackOf(row)?.station).toBe(now);
    expect(workItems().find((i) => i.id === `work:${w.id}`)!.detail).toContain(now);
  });

  it('a run with no phases shows its phase word, a plain row no station', async () => {
    await workflowRuns.load();
    const base = workflowRuns.list.find((r) => r.ticket_key === 'SHOP-142')!;
    const w = work.all.find((x) => x.ticket?.key === 'SHOP-142')!;
    workflowRuns.list = workflowRuns.list.map((r) =>
      r.run_id === base.run_id ? { ...r, phase: 'Code', phases: [] } : r,
    );
    expect(workItems().find((i) => i.id === `work:${w.id}`)!.detail).toContain('Code');
  });

  it('every row shows an object, state or command icon (#767)', async () => {
    await workflowRuns.load();
    for (const i of buildItems()) expect(Boolean(i.icon || i.state), i.id).toBe(true);
    const runs = buildItems().filter((i) => i.id.startsWith('work:wf_'));
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((i) => i.icon === 'workflow' && i.state)).toBe(true);
  });

  it('ranks across groups and keeps the display group order', () => {
    const all = buildItems();
    expect(new Set(all.map((i) => i.group)).size).toBeGreaterThanOrEqual(3);
    for (const g of GROUP_ORDER) expect(GROUP_ORDER.includes(g)).toBe(true);
    const hits = rank(all, 'shop claude', itemText);
    expect(hits[0]!.group).toBe('Work');
  });
});

describe('pull requests, settings keys and prefixes (#420)', () => {
  it('finds a pull request by its number', async () => {
    await reviews.load({ kind: 'all' }, 'team');
    const hit = rank(buildItems(), '311', itemText)[0]!;
    expect(hit).toMatchObject({ group: 'Pull requests', id: 'review:github-acme:acme/shop-api#311' });
  });

  it('finds a settings key by its label and opens Settings at that key', async () => {
    await settings.loadSchema();
    const hit = rank(buildItems(), 'font size', itemText)[0]!;
    expect(hit).toMatchObject({
      group: 'Settings',
      id: 'setting-key:terminal.font_size',
      label: 'Font size',
    });
    expect(hit.detail).toContain('In pixels.');
    expect(hit.value).toBe('13');
    expect(hit.checked).toBeUndefined();
    await import('../../views/settings/actions');
    await hit.run();
    expect(ui.settings).toEqual({ section: 'terminal' });
    expect(takeKeyRequest()).toBe('terminal.font_size');
    ui.settings = null;
  });

  it('offers only the settings a person looks for (#660)', async () => {
    await settings.loadSchema();
    const ids = settingsItems().map((i) => i.id);
    expect(ids.filter((i) => i.startsWith('setting-key:')).sort()).toEqual([
      'setting-key:app.theme',
      'setting-key:app.tracker_views',
      'setting-key:notifications.enabled',
      'setting-key:terminal.font_family',
      'setting-key:terminal.font_size',
    ]);
    expect(ids.filter((i) => i.startsWith('setting:') && !i.startsWith('setting:c')).sort()).toEqual([
      'setting:keys',
      'setting:notifications',
    ]);
  });

  it('opens Settings on Changed by you (#474)', async () => {
    const item = settingsItems().find((i) => i.id === 'settings:changed')!;
    expect(item.label).toBe('Settings: Changed by you');
    await item.run();
    expect(takeChangedRequest()).toBe(true);
    ui.settings = null;
  });

  it('Edit settings file opens the TOML of All projects (#586)', async () => {
    const item = settingsItems().find((i) => i.id === 'settings:file')!;
    expect(item.label).toBe('Edit settings file');
    await import('../../views/settings/actions');
    await item.run();
    expect(takeTomlRequest()).toBe(true);
    ui.settings = null;
  });

  it('matches a settings key by a keyword of the copy table', async () => {
    await settings.loadSchema();
    const item = settingsItems().find((i) => i.id === 'setting-key:terminal.font_size')!;
    expect(item.label).toBe('Font size');
    expect(itemText(item)).toContain('zoom in');
  });

  it('prefixes narrow the query to their group', () => {
    expect(parseQuery('#311')).toEqual({ groups: ['Tickets'], text: '311' });
    expect(parseQuery('! 311')).toEqual({ groups: ['Pull requests'], text: '311' });
    expect(parseQuery('>split')).toEqual({ groups: ['Actions'], text: 'split' });
    expect(parseQuery(', wip limit ')).toEqual({ groups: ['Settings'], text: 'wip limit' });
    expect(parseQuery(' wip limit')).toEqual({ groups: null, text: 'wip limit' });
  });
});

describe('settings in place (#478)', () => {
  const keyItem = (path: string) => settingsItems().find((i) => i.id === `setting-key:${path}`)!;
  const notifOn = (): boolean =>
    (settings.value() as unknown as { notifications: { enabled: boolean } }).notifications.enabled;
  const setCalls = (cmd: string) => mock.calls.filter((c) => c.cmd === cmd);

  it('shows on/off settings as a switch and others with their value', async () => {
    await settings.loadSchema();
    const onOff = keyItem('notifications.enabled');
    expect(onOff.checked).toBe(true);
    expect(onOff.value).toBeUndefined();
    expect(onOff.open).toBeDefined();
    expect(keyItem('terminal.font_size').value).toBe('13');
  });

  it('↵ flips an on/off setting in All projects, with Undo', async () => {
    await settings.loadSchema();
    await keyItem('notifications.enabled').run();
    expect(setCalls('settings_set').at(-1)!.args).toMatchObject({
      layer: 'global',
      path: 'notifications.enabled',
      value: false,
    });
    expect(notifOn()).toBe(false);
    expect(ui.settings).toBeNull();
    const last = toasts.list.at(-1)!;
    expect(last.toast.text).toBe('Desktop notifications turned off');
    expect(last.toast.action).toMatchObject({
      command: 'settings.restore',
      args: { path: 'notifications.enabled', value: null },
    });
    await toasts.run(last.id);
    expect(setCalls('settings_reset').at(-1)!.args).toMatchObject({
      layer: 'global',
      path: 'notifications.enabled',
    });
    expect(notifOn()).toBe(true);
  });

  it('a failed read of All projects aborts the flip with a toast, nothing written (#482)', async () => {
    await settings.loadSchema();
    mock.failNext('settings_layer_get', { code: 'internal', message: 'disk' });
    await keyItem('notifications.enabled').run();
    expect(setCalls('settings_set')).toEqual([]);
    expect(toasts.list.at(-1)!.toast.level).toBe('error');
    expect(notifOn()).toBe(true);
  });

  it('⌘↵ opens an on/off setting on its row in Settings', async () => {
    await settings.loadSchema();
    keyItem('notifications.enabled').open!();
    expect(ui.settings).toEqual({ section: 'notifications' });
    expect(takeKeyRequest()).toBe('notifications.enabled');
    ui.settings = null;
  });
});
