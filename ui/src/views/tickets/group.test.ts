import { describe, expect, it } from 'vitest';

import type { PrLink, Source, Sprint, StatusCategory, StepDef, Ticket, TicketItem, WorkItem } from '$lib/gen';
import * as samples from '$lib/gen/fixtures';

import {
  ageLevel,
  flowOf,
  flowOrder,
  GROUP_BYS,
  groupTickets,
  flowLabel,
  NOT_STARTED,
  OTHER,
  sortTickets,
  stepFlows,
  stepPlace,
  toStartOf,
  type FlowSignals,
} from './group';

const item = (
  key: string,
  status: [string, StatusCategory],
  assignee: string | null = null,
  source_ids: string[] = [],
  extra: Partial<Ticket> = {},
  prs: PrLink[] = [],
): TicketItem => ({
  ticket: {
    ...samples.ticket,
    ref: { ...samples.ticket.ref, key },
    status: { id: status[0], name: status[0], category: status[1] },
    assignee: assignee ? { id: assignee, name: assignee, login: null, avatar_url: null } : null,
    ...extra,
  },
  project_ids: [],
  work_item_id: null,
  view_ids: [],
  source_ids,
  prs,
  caps: samples.ticketPage.items[0]!.caps,
  waiting: [],
});

const summary = (g: ReturnType<typeof groupTickets>) =>
  g.map((x) => [x.label, x.items.map((i) => i.ticket.ref.key)]);

describe('groupTickets', () => {
  const items = [
    item('A', ['Backlog', 'todo'], 'Zoe', ['v2']),
    item('B', ['Done', 'done'], null, ['v1']),
    item('C', ['QA', 'in_review'], 'Ada'),
    item('D', ['In Progress', 'in_progress'], 'Ada', ['v1']),
    item('E', ['Blocked', 'unknown']),
    item('F', ['Code review', 'in_review'], null, ['v2']),
  ];

  it('groups by native status name, ordered by category then name', () => {
    expect(summary(groupTickets(items, 'status'))).toEqual([
      ['In Progress', ['D']],
      ['Code review', ['F']],
      ['QA', ['C']],
      ['Backlog', ['A']],
      ['Blocked', ['E']],
      ['Done', ['B']],
    ]);
    expect(groupTickets(items, 'status').at(-1)?.category).toBe('done');
  });

  it('orders status groups by board column, then unmatched by category then name', () => {
    const col = (name: string, category: StatusCategory, order: number) => ({
      id: name,
      name,
      category,
      order,
      match_names: [name],
    });
    const columns = [
      col('Backlog', 'todo', 0),
      col('qa', 'in_review', 1), // matched by name, case-insensitively
      col('Done', 'done', 2),
      col('Todo', 'todo', 3), // empty column: no group
    ];
    const withOpen = [...items, item('G', ['Open', 'todo'])];
    expect(summary(groupTickets(withOpen, 'status', [], undefined, columns))).toEqual([
      ['Backlog', ['A']],
      ['QA', ['C']],
      ['Done', ['B']],
      ['In Progress', ['D']],
      ['Code review', ['F']],
      ['Open', ['G']], // not slotted into the Todo column by category
      ['Blocked', ['E']],
    ]);
  });

  it('groups by assignee with Unassigned last', () => {
    expect(summary(groupTickets(items, 'assignee'))).toEqual([
      ['Ada', ['C', 'D']],
      ['Zoe', ['A']],
      ['Unassigned', ['B', 'E', 'F']],
    ]);
  });

  it('groups by parent with no parent last; a parent without title takes the listed ticket title', () => {
    const parent = (key: string, title = '') => ({ parent: { key, title, url: `https://t/${key}` } });
    const list = [
      item('A', ['Backlog', 'todo'], null, [], parent('E-2', 'Search')),
      item('B', ['Done', 'done'], null, [], { parent: null }),
      item('C', ['QA', 'in_review'], null, [], parent('E-1', 'Checkout')),
      item('D', ['Todo', 'todo'], null, [], parent('E-2', 'Search')),
      item('E-3', ['Todo', 'todo'], null, [], { parent: undefined, title: 'Login' }),
      item('F', ['Todo', 'todo'], null, [], parent('E-3')),
    ];
    expect(summary(groupTickets(list, 'parent'))).toEqual([
      ['E-1 · Checkout', ['C']],
      ['E-2 · Search', ['A', 'D']],
      ['E-3 · Login', ['F']],
      ['No parent', ['B', 'E-3']],
    ]);
  });

  it('groups by source in source order, unknown sources last', () => {
    const sources = [
      { id: 'v1', label: 'Mine' },
      { id: 'v2', label: 'Sprint' },
    ];
    expect(summary(groupTickets(items, 'source', sources))).toEqual([
      ['Mine', ['B', 'D']],
      ['Sprint', ['A', 'F']],
      ['Other', ['C', 'E']],
    ]);
  });

  it('keeps one group in tracker order for none', () => {
    expect(summary(groupTickets(items, 'none'))).toEqual([['All', ['A', 'B', 'C', 'D', 'E', 'F']]]);
  });
});

const NOW = Date.parse('2026-10-10T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const sprint = (id: string, active: boolean): Sprint => ({ id, name: `Sprint ${id}`, active, ends_at: null });
const pr = (over: Partial<PrLink>): PrLink => ({
  url: 'https://h/r/pull/1',
  account: null,
  repo: 'r',
  number: 1,
  title: '',
  branch: 'b',
  state: 'open',
  draft: false,
  ci: 'success',
  review: 'approved',
  source: 'work_item',
  ...over,
});
const workIn = (kind: 'active' | 'pr_open') => ({ state: { kind } }) as WorkItem;

describe('flowOf', () => {
  const none: FlowSignals = { work: null, needsYou: false };
  const at = (i: TicketItem, s = none) => flowOf(i, s, NOW);

  it('sorts a ticket into Doing, Waiting, Ready, Backlog or Done', () => {
    expect(at(item('A', ['To Do', 'todo']), { work: workIn('active'), needsYou: false })).toBe('doing');
    expect(at(item('A', ['In Progress', 'in_progress']))).toBe('doing');
    expect(at(item('A', ['To Do', 'todo']))).toBe('ready');
    expect(at(item('A', ['Backlog', 'todo']))).toBe('backlog');
    expect(at(item('A', ['Triage', 'unknown']))).toBe('backlog');
    expect(at(item('A', ['Done', 'done'], null, [], { status_since: daysAgo(2) }))).toBe('done');
  });

  it('waits on Claude, a blocked status, red CI or a requested review', () => {
    const active = { work: workIn('active'), needsYou: true };
    expect(at(item('A', ['In Progress', 'in_progress']), active)).toBe('waiting');
    expect(at(item('A', ['Blocked', 'in_progress']))).toBe('waiting');
    // The source's marker (a Jira flag, a label), whatever the status.
    expect(at(item('A', ['To Do', 'todo'], null, [], { blocked: true }))).toBe('waiting');
    expect(at(item('A', ['In Progress', 'in_progress'], null, [], {}, [pr({ ci: 'failure' })]))).toBe(
      'waiting',
    );
    expect(at(item('A', ['QA', 'in_review']))).toBe('waiting');
    expect(at(item('A', ['To Do', 'todo'], null, [], {}, [pr({ review: 'review_required' })]))).toBe(
      'waiting',
    );
    // A draft is not a review request; a merged PR's red CI no longer matters.
    expect(
      at(item('A', ['To Do', 'todo'], null, [], {}, [pr({ review: 'review_required', draft: true })])),
    ).toBe('ready');
    expect(at(item('A', ['To Do', 'todo'], null, [], {}, [pr({ state: 'merged', ci: 'failure' })]))).toBe(
      'ready',
    );
  });

  it('leaves out what was done more than 7 days ago', () => {
    expect(at(item('A', ['Done', 'done'], null, [], { status_since: daysAgo(9) }))).toBeNull();
    const flow = (i: TicketItem) => flowOf(i, none, NOW);
    const groups = groupTickets(
      [
        item('A', ['Done', 'done'], null, [], { status_since: daysAgo(9) }),
        item('B', ['Done', 'done'], null, [], { status_since: daysAgo(1) }),
        item('C', ['To Do', 'todo']),
        item('D', ['Doing', 'in_progress']),
      ],
      'flow',
      [],
      flow,
    );
    expect(summary(groups)).toEqual([
      ['Doing', ['D']],
      ['Ready', ['C']],
      ['Done in the last 7 days', ['B']],
    ]);
    expect(groups.at(-1)?.category).toBe('done');
  });
});

describe('toStartOf', () => {
  const at = (i: TicketItem, work: WorkItem | null = null, rank: number | null = null) =>
    toStartOf(i, { work, rank }, NOW);

  it('sorts a ticket into Up next, Ready, In the queue, Blocked, Backlog or Done', () => {
    expect(at(item('A', ['To Do', 'todo']), null, 1)).toBe('up_next');
    expect(at(item('A', ['To Do', 'todo']))).toBe('ready');
    // In progress on the tracker but no work in Kelta: still to start.
    expect(at(item('A', ['In Progress', 'in_progress']))).toBe('ready');
    expect(at(item('A', ['To Do', 'todo']), workIn('pr_open'), 1)).toBe('queue');
    expect(at(item('A', ['To Do', 'todo']), { state: { kind: 'finished' } } as WorkItem)).toBe('ready');
    expect(at(item('A', ['To Do', 'todo'], null, [], { blocked: true }), null, 1)).toBe('blocked');
    expect(at(item('A', ['On hold', 'todo']))).toBe('blocked');
    expect(at(item('A', ['Backlog', 'todo']))).toBe('backlog');
    expect(at(item('A', ['Done', 'done'], null, [], { status_since: daysAgo(2) }), workIn('active'))).toBe(
      'done',
    );
    expect(at(item('A', ['Done', 'done'], null, [], { status_since: daysAgo(9) }))).toBeNull();
  });

  it('groups in To start order, Up next in my order, Done folded; Shift+G goes on to Status', () => {
    const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const ranks: Record<string, number> = { C: 2, D: 0.5 };
    const groups = groupTickets(
      [
        item('A', ['Done', 'done'], null, [], { status_since: ago(1) }),
        item('B', ['Backlog', 'todo']),
        item('C', ['To Do', 'todo']),
        item('D', ['To Do', 'todo']),
        item('E', ['In Progress', 'in_progress']),
        item('F', ['To Do', 'todo'], null, [], { blocked: true }),
        item('G', ['Done', 'done'], null, [], { status_since: ago(30) }),
        item('H', ['To Do', 'todo']),
      ],
      'to_start',
      [],
      undefined,
      [],
      (i) => ({
        work: i.ticket.ref.key === 'E' ? workIn('active') : null,
        rank: ranks[i.ticket.ref.key] ?? null,
      }),
    );
    expect(summary(groups)).toEqual([
      ['Up next', ['D', 'C']],
      ['Ready to start', ['H']],
      ['In the queue', ['E']],
      ['Blocked', ['F']],
      ['Backlog', ['B']],
      ['Done in the last 7 days', ['A']],
    ]);
    expect(groups.at(-1)?.category).toBe('done');
    expect(GROUP_BYS[GROUP_BYS.indexOf('to_start') + 1]).toBe('status');
  });
});

describe('priority, sprint, sort and age', () => {
  const p = (key: string, rank: number | null, priority: string | null, extra: Partial<Ticket> = {}) =>
    item(key, ['To Do', 'todo'], null, [], { priority_rank: rank, priority, ...extra });

  it('groups by priority rank with no priority last, and by sprint with active first', () => {
    const list = [p('A', 2, 'Low'), p('B', null, null), p('C', 0, 'Highest'), p('D', 2, 'Low')];
    expect(summary(groupTickets(list, 'priority'))).toEqual([
      ['Highest', ['C']],
      ['Low', ['A', 'D']],
      ['No priority', ['B']],
    ]);
    const s = [
      p('A', null, null, { sprint: sprint('13', false) }),
      p('B', null, null, { sprint: null }),
      p('C', null, null, { sprint: sprint('12', true) }),
      p('D', null, null, {
        sprint: sprint('13', false),
        ref: { ...samples.ticket.ref, account: 'other', key: 'D' },
      }),
    ];
    expect(summary(groupTickets(s, 'sprint'))).toEqual([
      ['Sprint 12', ['C']],
      ['Sprint 13', ['A']],
      ['Sprint 13', ['D']], // same id on another account stays apart
      ['No sprint', ['B']],
    ]);
  });

  it('sorts by priority, updated, age in status and key', () => {
    const list = [
      p('X-10', 1, 'High', { updated_at: daysAgo(1), status_since: daysAgo(3) }),
      p('X-9', null, null, { updated_at: daysAgo(0), status_since: daysAgo(30) }),
      p('X-2', 1, 'High', { updated_at: daysAgo(0), status_since: daysAgo(1) }),
    ];
    const keys = (s: Parameters<typeof sortTickets>[1]) => sortTickets(list, s).map((i) => i.ticket.ref.key);
    expect(keys('priority')).toEqual(['X-2', 'X-10', 'X-9']);
    expect(keys('updated')).toEqual(['X-9', 'X-2', 'X-10']);
    expect(keys('age')).toEqual(['X-9', 'X-10', 'X-2']);
    expect(keys('key')).toEqual(['X-2', 'X-9', 'X-10']);
    // Blocked last, whatever the sort.
    const blocked = [p('X-1', 1, 'High', { blocked: true }), ...list];
    expect(sortTickets(blocked, 'key').map((i) => i.ticket.ref.key)).toEqual(['X-2', 'X-9', 'X-10', 'X-1']);
  });

  it('marks age at 7, 14 and 21 days in a non-done status, falling back to updated_at', () => {
    const aged = (n: number, cat: StatusCategory = 'todo') =>
      ageLevel(
        { ...samples.ticket, status: { id: 's', name: 's', category: cat }, status_since: daysAgo(n) },
        NOW,
      );
    expect([aged(6), aged(7), aged(14), aged(21), aged(30, 'done')]).toEqual([
      null,
      'old',
      'warn',
      'danger',
      null,
    ]);
    expect(ageLevel({ ...samples.ticket, status_since: null, updated_at: daysAgo(15) }, NOW)).toBe('warn');
  });
});

describe('flowOrder', () => {
  it('dedupes by name and orders by workflow', () => {
    const s = (name: string, category: StatusCategory) => ({ id: name, name, category });
    expect(
      flowOrder([s('Done', 'done'), s('To Do', 'todo'), s('Review', 'in_review'), s('To do', 'todo')]).map(
        (x) => x.name,
      ),
    ).toEqual(['To Do', 'Review', 'Done']);
  });
});

describe('steps (#551)', () => {
  const step = (id: string, label = id, transition_to: StepDef['transition_to'] = null): StepDef => ({
    id,
    label,
    enter: [],
    transition_to,
    comment: null,
  });
  const source = (id: string, pipeline: StepDef[]): Source =>
    ({
      id,
      label: id,
      tracker: { pipeline, status_map: { start: null, review: null, done: null } },
    }) as Source;
  const work = samples.settingsDefault.work;
  const build = [step('build', 'Build'), step('ship', 'Ship')];

  it('sources with the same step ids form one set, even with other transitions; another order is another set', () => {
    const flows = stepFlows(
      [
        source('a', build),
        source('b', [step('build', 'Build', { name: 'Doing' }), step('ship')]),
        source('c', [...build].reverse()),
      ],
      work,
    );
    expect(flows.map((f) => [f.sig, f.sources.map((s) => s.id)])).toEqual([
      ['build,ship', ['a', 'b']],
      ['ship,build', ['c']],
    ]);
    expect(flowLabel(flows[0]!)).toBe('Build → Ship');
  });

  it('sources with no steps of their own share the default steps', () => {
    const flows = stepFlows([source('a', []), source('b', [])], work);
    expect(flows).toHaveLength(1);
    expect(flows[0]!.sig).toBe('implementing,pr,review,merge,done');
  });

  it('places a ticket on its stored step, Other, the last step when done, else Not started', () => {
    expect(stepPlace('ship', 'todo', build)).toBe('ship');
    expect(stepPlace('gone', 'todo', build)).toBe(OTHER);
    expect(stepPlace(null, 'done', build)).toBe('ship');
    expect(stepPlace(null, 'in_progress', build)).toBe(NOT_STARTED);
  });

  it('groups Not started, the steps in order, then Other; the last step is collapsed like Done', () => {
    const items = [
      item('A', ['x', 'todo']),
      item('B', ['x', 'todo']),
      item('C', ['x', 'todo']),
      item('D', ['x', 'todo']),
    ];
    const at: Record<string, string> = { A: 'ship', B: NOT_STARTED, C: 'gone', D: 'build' };
    const place = (i: TicketItem) => stepPlace(at[i.ticket.ref.key]!, 'todo', build);
    // B is "stored" as Not started: a null stored step.
    const placed = (i: TicketItem) => (i.ticket.ref.key === 'B' ? NOT_STARTED : place(i));
    const groups = groupTickets(items, 'step', [], undefined, [], undefined, build, placed);
    expect(groups.map((g) => [g.id, g.label, g.category, g.items.map((i) => i.ticket.ref.key)])).toEqual([
      [NOT_STARTED, 'Not started', null, ['B']],
      ['build', 'Build', null, ['D']],
      ['ship', 'Ship', 'done', ['A']],
      [OTHER, 'Other', null, ['C']],
    ]);
  });
});
