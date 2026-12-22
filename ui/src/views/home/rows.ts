import { dispatch } from '$lib/actions';
import { msg, t } from '$lib/i18n/index.svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import type {
  OutsideSession,
  ProjectId,
  ProjectInfo,
  SessionInfo,
  Tab,
  TabId,
  WorkItem,
  WorkflowRecentRun,
} from '$lib/gen';
import { activateTab, allPanes, defaultTitle, findSession, paneSession } from '$lib/layout';
import {
  FINISHED_LIST_MS,
  STATE_WORD,
  stateOf,
  stateOfOutside,
  ownSessionOf,
  stateOfRun,
  type RunState,
} from '$lib/state';
import { layout, projects, sessions, toasts, tools, ui, work, workflowRuns } from '$lib/stores';

import { hud } from '../../shell/hud.svelte';
import { flushJump } from '../../shell/jumplist';
import { sessionTitle } from '../../shell/labels';
import { closePaneAndStop, openRowPage, railProjects, revealSession, rowLabel } from '../../shell/nav';
import { jumpOutside } from '../../shell/outside';
import { prOf, sessionWorkTitle, workTitle } from '../work/live';
import { shipState } from '../work/phase';

export const GROUPS = [
  'needs',
  'turn',
  'failed',
  'stalled',
  'working',
  'finished',
] as const satisfies readonly RunState[];

export interface HomeRow {
  id: string;
  state: RunState;
  title: string;
  key: string | null;
  project: ProjectInfo | null;
  started: number;
  since: number;
  at: number;
  session: SessionInfo | null;
  outside: OutsideSession | null;
  run: WorkflowRecentRun | null;
  item: WorkItem | null;
  sending?: boolean;
  terminal?: string;
  launcher?: string;
}
export type BaseRow = Omit<HomeRow, 'at'>;

function lastActiveMs(s: SessionInfo): number {
  return s.status_at_ms ?? s.last_output_ms ?? Date.parse(s.created_at);
}

const inTab = (s: SessionInfo): boolean => {
  const l = layout.get(s.project_id);
  return l !== null && findSession(l, s.id) !== null;
};

export function listedSessions(
  all: readonly SessionInfo[],
  isOpen: (id: ProjectId) => boolean,
  now = Date.now(),
): SessionInfo[] {
  return all.filter(
    (s) =>
      s.kind.type === 'claude' &&
      isOpen(s.project_id) &&
      (s.lifecycle === 'dormant'
        ? inTab(s)
        : !(stateOf(s, now) === 'finished' && now - lastActiveMs(s) > FINISHED_LIST_MS)),
  );
}

const kindWord = (s: SessionInfo): string => {
  if (s.kind.type === 'editor') return s.kind.adapter;
  if (s.kind.type === 'tool') {
    return tools.find(s.kind.tool_id)?.label ?? s.kind.tool_id;
  }
  return s.kind.type === 'claude' ? 'Claude' : t('Terminal');
};

export function terminalRows(): BaseRow[] {
  return sessions.all
    .filter(
      (s) =>
        s.kind.type !== 'claude' &&
        s.lifecycle !== 'exited' &&
        isOpen(s.project_id) &&
        !dropped.has(s.id) &&
        (s.lifecycle !== 'dormant' || inTab(s)),
    )
    .map((s) => ({
      id: s.id,
      state: 'finished' as const,
      title: sessionTitle(s),
      key: ticketKeyOf(s),
      project: projects.byId(s.project_id),
      started: Date.parse(s.created_at),
      since: Date.parse(s.created_at),
      session: s,
      outside: null,
      run: null,
      item: null,
      terminal: kindWord(s),
    }));
}

export const tabRowId = (project: ProjectId, tab: TabId): string => `tab:${project}:${tab}`;

const overviewOnly = (tab: Tab): boolean => allPanes(tab.root).every((p) => p.content.kind === 'overview');

const goneOnly = (tab: Tab): boolean =>
  allPanes(tab.root).every((p) => {
    const sid = paneSession(p);
    return !!sid && !sessions.get(sid);
  });

export function tabOfSession(s: SessionInfo): Tab | null {
  const l = layout.get(s.project_id);
  const at = l ? findSession(l, s.id) : null;
  return (at && l?.tabs.find((tab) => tab.id === at.tabId)) || null;
}

function openTabs(): { project: ProjectInfo; tab: Tab }[] {
  return railProjects().flatMap((project) =>
    (layout.get(project.id)?.tabs ?? []).map((tab) => ({ project, tab })),
  );
}

function leadsToRow(tab: Tab, heads: readonly BaseRow[]): boolean {
  const own = heads.filter((r) => !isRunRow(r));
  const ids = new Set(own.flatMap((r) => (r.session ? [r.session.id] : [])));
  const items = new Set(own.flatMap((r) => (r.item ? [r.item.id] : [])));
  return (
    (!!tab.work_item_id && items.has(tab.work_item_id)) ||
    allPanes(tab.root).some((p) => {
      const sid = paneSession(p);
      return !!sid && ids.has(sid);
    })
  );
}

function tabRow(project: ProjectInfo, tab: Tab): BaseRow {
  const panes = allPanes(tab.root);
  const mine = panes.flatMap((p) => {
    const sid = paneSession(p);
    return sid ? [sessions.get(sid)] : [];
  });
  const session = mine.find((s): s is SessionInfo => !!s) ?? null;
  const first = panes[0];
  const kind = session
    ? kindWord(session)
    : first
      ? t(defaultTitle(first.content))
      : t(defaultTitle({ kind: 'empty' }));
  const ended = session?.lifecycle === 'exited' ? (session.exit_code ? t('Failed') : t('Finished')) : '';
  const at = session ? Date.parse(session.created_at) : 0;
  return {
    id: tabRowId(project.id, tab.id),
    state: 'finished',
    title: rowLabel(tab),
    key: null,
    project,
    started: at,
    since: at,
    session: null,
    outside: null,
    run: null,
    item: null,
    terminal: [kind, ended].filter(Boolean).join(', '),
  };
}

export function shownRows(now = Date.now()): BaseRow[] {
  const heads = homeRows(now);
  const shells = terminalRows().filter((r) => {
    const tab = tabOfSession(r.session!);
    return !tab || !leadsToRow(tab, heads);
  });
  const shellIds = new Set(shells.map((r) => r.id));
  const tabs = openTabs()
    .filter(
      ({ tab }) =>
        !overviewOnly(tab) &&
        !goneOnly(tab) &&
        !leadsToRow(tab, heads) &&
        !allPanes(tab.root).some((p) => shellIds.has(paneSession(p) ?? '')),
    )
    .map(({ project, tab }) => tabRow(project, tab));
  return [...heads, ...shells, ...tabs];
}

export function openPage(
  r: Pick<BaseRow, 'id' | 'key' | 'title' | 'session' | 'item' | 'run'>,
  panes = false,
): void {
  const s = r.session;
  if (s && !isRunRow(r) && s.lifecycle === 'live' && !s.claude?.host && !tabOfSession(s))
    layout.open(s.project_id, {
      content: { kind: 'terminal', session_id: s.id },
      placement: 'new_tab',
      focus: true,
      tab_title: s.name,
      work_item_id: s.work_item_id,
    });
  const at = tabOfRow(r);
  if (at) {
    if (projects.activeId !== at.project)
      projects.activate(at.project).catch((err: unknown) => toasts.error(err, t('Switching project failed')));
    layout.update(at.project, (l) => activateTab(l, at.tab.id));
  }
  ui.settings = null;
  ui.view = 'overview';
  ui.select = null;
  ui.follow = null;
  ui.page = { id: r.id, title: r.key ? `${r.key} ${r.title}` : r.title };
  ui.pageTerm = panes;
}

export function tabOfRow(
  r: Pick<BaseRow, 'id' | 'session' | 'item' | 'run'>,
): { project: ProjectId; tab: Tab } | null {
  if (r.id.startsWith('tab:')) {
    const hit = openTabs().find((x) => tabRowId(x.project.id, x.tab.id) === r.id);
    return hit ? { project: hit.project.id, tab: hit.tab } : null;
  }
  if (isRunRow(r)) return null;
  const bySession = r.session ? tabOfSession(r.session) : null;
  if (bySession && r.session) return { project: r.session.project_id, tab: bySession };
  const item = r.item;
  const tab = item ? layout.get(item.project_id)?.tabs.find((x) => x.work_item_id === item.id) : null;
  return item && tab ? { project: item.project_id, tab } : null;
}

export function rowOfPage(id: string, now = Date.now()): BaseRow | null {
  const has = (r: BaseRow) => r.id === id;
  return shownRows(now).find(has) ?? homeRows(now, true).find(has) ?? null;
}

export function pageOfTab(project: ProjectId, tabId: TabId): BaseRow | null {
  const hits = shownRows().filter((r) => {
    const at = tabOfRow(r);
    return at?.project === project && at.tab.id === tabId;
  });
  const focused = layout.get(project)?.tabs.find((x) => x.id === tabId)?.focused_pane;
  const focusedSession = (r: BaseRow): number => {
    const tab = tabOfRow(r)?.tab;
    const p = tab && allPanes(tab.root).find((x) => x.id === focused);
    return p && paneSession(p) === r.session?.id ? 0 : 1;
  };
  const rank = (r: BaseRow): number =>
    r.terminal != null ? 3 : r.session?.kind.type === 'claude' ? 0 : r.item ? 1 : 2;
  return [...hits].sort((a, b) => rank(a) - rank(b) || focusedSession(a) - focusedSession(b))[0] ?? null;
}

export function projectOfCwd(list: readonly ProjectInfo[], cwd: string | null): ProjectInfo | null {
  if (!cwd) return null;
  return (
    list.find(
      (p) =>
        p.open &&
        p.repos.some((r) => cwd === r.path || cwd.startsWith(r.path.endsWith('/') ? r.path : `${r.path}/`)),
    ) ?? null
  );
}

const DROPPED_RUNS = 'kelta.droppedRuns.v1';
const droppedRuns = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(DROPPED_RUNS) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
export const dropped = new SvelteSet<string>(droppedRuns());

export const answered = new SvelteMap<string, 'sending' | 'sent'>();
export const answerKey = (r: Pick<BaseRow, 'id' | 'state' | 'since' | 'session'>): string =>
  [r.id, r.state, r.since, r.session?.claude?.question?.question ?? ''].join('\n');

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

const ticketKeyOf = (s: SessionInfo): string | null =>
  (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;

function foldedRuns(sessionsListed: readonly SessionInfo[], now: number): Map<string, WorkflowRecentRun> {
  const listed = sessionsListed.filter((s) => ['working', 'needs'].includes(stateOf(s, now)));
  const bySession = new Map<string, WorkflowRecentRun>();
  const taken = new Set<string>();
  const live = workflowRuns.list.filter((r) =>
    ['needs', 'working'].includes(stateOfRun(r, sessions.all, now, workflowRuns.list)),
  );
  const free = () => live.filter((r) => !taken.has(r.run_id));
  const claim = (s: SessionInfo, run: WorkflowRecentRun | undefined) => {
    if (!run) return;
    bySession.set(s.id, run);
    taken.add(run.run_id);
  };
  for (const s of listed) {
    const key = ticketKeyOf(s);
    if (key)
      claim(
        s,
        free()
          .filter((r) => r.ticket_key === key)
          .sort((a, b) => b.started_at_ms - a.started_at_ms)[0],
      );
  }
  for (const s of listed) {
    if (bySession.has(s.id) || !s.hosts_run) continue;
    const own = free().filter((r) => r.session_uuid === s.claude?.session_uuid);
    if (own.length === 1 && !(ticketKeyOf(s) && own[0]!.ticket_key)) claim(s, own[0]);
  }
  return bySession;
}

const slotOf = (r: WorkflowRecentRun): string | null => {
  return r.ticket_key == null
    ? null
    : `${r.workflow}/${(r.project_id ?? r.project ?? '').toLowerCase()}#${r.ticket_key}`;
};

export function newestRuns(runs: readonly WorkflowRecentRun[]): WorkflowRecentRun[] {
  const newest = new Map<string, number>();
  for (const r of runs) {
    const slot = slotOf(r);
    if (slot) newest.set(slot, Math.max(newest.get(slot) ?? 0, r.started_at_ms));
  }
  return runs.filter((r) => {
    const slot = slotOf(r);
    return !slot || newest.get(slot) === r.started_at_ms;
  });
}

export const waitingOf = (r: Pick<BaseRow, 'session' | 'run' | 'item'>): 'starting' | 'queued' | null => {
  const k = r.session || r.run ? null : r.item?.state.kind;
  return k === 'starting' || k === 'queued' ? k : null;
};

export const bareWork = (r: Pick<BaseRow, 'session' | 'run' | 'outside' | 'item'>): boolean =>
  !!r.item && !r.session && !r.run && !r.outside;

export function queuePlace(item: WorkItem): { i: number; n: number } | null {
  const pos = (w: WorkItem) => (w.state.kind === 'queued' ? w.state.pos : 0);
  const queue = work.all
    .filter((w) => w.state.kind === 'queued')
    .sort((a, b) => pos(a) - pos(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const i = queue.findIndex((w) => w.id === item.id);
  return i < 0 || queue.length < 2 ? null : { i: i + 1, n: queue.length };
}

function workRows(listed: readonly SessionInfo[]): BaseRow[] {
  return work.all
    .filter(
      (w) =>
        ['starting', 'queued', 'failed'].includes(w.state.kind) &&
        isOpen(w.project_id) &&
        !listed.some((s) => s.work_item_id === w.id),
    )
    .map((w) => {
      const key = w.ticket?.key ?? null;
      const name = workTitle(w);
      const at = Date.parse(w.created_at);
      return {
        id: w.id,
        state: w.state.kind === 'failed' ? ('failed' as const) : ('working' as const),
        title: key && name.startsWith(key) ? name.slice(key.length).trim() || name : name,
        key,
        project: projects.byId(w.project_id),
        started: at,
        since: at,
        session: null,
        outside: null,
        run: null,
        item: w,
      };
    });
}

export function homeRows(now = Date.now(), asked = false): BaseRow[] {
  const listed = listedSessions(sessions.all, isOpen, now);
  const groups = listed.map((s) => ({ id: s.id, s, state: stateOf(s, now) }));
  const folded = asked
    ? new Map<string, WorkflowRecentRun>()
    : foldedRuns(
        groups.map((g) => g.s),
        now,
      );
  const foldedIds = new Set([...folded.values()].map((r) => r.run_id));
  const asking = new Set(
    listed.filter((s) => stateOf(s, now) === 'needs').map((s) => s.claude?.session_uuid),
  );
  return [
    ...groups.map(({ id, s, state }) => {
      const key = ticketKeyOf(s);
      const name = sessionWorkTitle(s);
      return {
        id,
        state,
        title: key && name.startsWith(key) ? name.slice(key.length).trim() || name : name,
        key,
        project: projects.byId(s.project_id),
        started: Date.parse(s.created_at),
        since: s.status_at_ms ?? Date.parse(s.created_at),
        session: s,
        outside: null,
        run: folded.get(s.id) ?? null,
        item: (s.work_item_id && work.get(s.work_item_id)) || null,
      };
    }),
    ...workRows(listed),
    ...sessions.elsewhere.map((o) => ({
      id: o.id,
      state: stateOfOutside(o),
      title: o.title,
      key: o.ticket?.key ?? null,
      project: projectOfCwd(projects.list, o.cwd),
      started: Date.parse(o.updated_at),
      since: Date.parse(o.updated_at),
      session: null,
      outside: o,
      run: null,
      item: null,
    })),
    ...newestRuns(workflowRuns.list)
      .filter(
        (run) =>
          !foldedIds.has(run.run_id) &&
          (asked ||
            run.status != null ||
            !asking.has(run.session_uuid) ||
            !ownSessionOf(run, workflowRuns.list, sessions.all)),
      )
      .map((run) => ({
        id: run.run_id,
        state: stateOfRun(run, sessions.all, now, workflowRuns.list),
        title: run.title ?? run.workflow,
        key: run.ticket_key,
        project: run.project_id ? projects.byId(run.project_id) : null,
        started: run.started_at_ms,
        since: run.ended_at_ms ?? run.started_at_ms,
        session: ownSessionOf(run, workflowRuns.list, sessions.all),
        outside: null,
        run,
        item: null,
      })),
  ]
    .filter((r) => !dropped.has(r.id))
    .map((r) => {
      const a = answered.get(answerKey(r));
      return a ? { ...r, state: 'working' as const, sending: a === 'sending' } : r;
    })
    .map((r, _i, all) => nest(r, all));
}

function nest(r: BaseRow, all: readonly BaseRow[]): BaseRow {
  if (!isRunRow(r) || r.session || r.state === 'finished') return r;
  const uuidOf = (x: BaseRow) => (x.session ? x.session.claude?.session_uuid : x.outside?.id);
  const hosts = all.filter(
    (x) =>
      !isRunRow(x) &&
      uuidOf(x) === r.run!.session_uuid &&
      (x.state !== 'finished' || x.session?.lifecycle === 'dormant'),
  );
  const l = hosts.find((x) => x.state !== 'finished') ?? hosts[0];
  return l && !l.session?.hosts_run ? { ...r, launcher: l.id } : r;
}

export const isRunRow = (r: { id: string; run: { run_id: string } | null }): boolean =>
  r.id === r.run?.run_id;

export const dropQuestion = (r: Pick<BaseRow, 'key' | 'title'>): string =>
  t('Drop {what}?', { what: r.key ?? r.title });

export function dropBlocked(r: {
  id: string;
  session: SessionInfo | null;
  run: Pick<WorkflowRecentRun, 'run_id' | 'status'> | null;
  item?: Pick<WorkItem, 'state'> | null;
}): string | null {
  if (r.run && isRunRow(r)) return r.run.status == null ? t('Stop the run first, then drop it') : null;
  return r.session || r.item?.state.kind === 'failed'
    ? null
    : t('Only a Claude session Kelta started can be dropped');
}

export const canDrop = (r: Parameters<typeof dropBlocked>[0]): boolean => !dropBlocked(r);

let dropBatch: { toast: number; rows: (BaseRow | HomeRow)[] } | null = null;

export function dropRow(r: BaseRow | HomeRow): void {
  if (!canDrop(r)) return;
  dropped.add(r.id);
  const prev = dropBatch?.toast === toasts.undoId ? dropBatch : null;
  const rows = [...(prev?.rows ?? []), r];
  dropBatch = {
    rows,
    toast: toasts.undoable(
      rows.length > 1
        ? t('Dropped {n}', { n: rows.length })
        : t('Dropped {what}', { what: r.key ?? r.title }),
      () => rows.forEach((x) => dropped.delete(x.id)),
      () => rows.forEach(commitDrop),
      undefined,
      prev?.toast,
    ),
  };
}

function commitDrop(r: BaseRow | HomeRow): void {
  const s = isRunRow(r) ? null : r.session;
  if (s) void closeSession(s).finally(() => dropped.delete(r.id));
  else keepDropped(r.id);
}

function keepDropped(id: string): void {
  try {
    localStorage.setItem(DROPPED_RUNS, JSON.stringify([...droppedRuns(), id].slice(-200)));
  } catch {}
}

async function closeSession(s: SessionInfo): Promise<void> {
  const l = layout.get(s.project_id);
  const at = l ? findSession(l, s.id) : null;
  if (at) return closePaneAndStop(s.project_id, at.tabId, at.paneId);
  await sessions.kill(s.id).catch((err: unknown) => toasts.error(err, t('Stopping the session failed')));
}

export async function openRow(r: HomeRow | BaseRow, panes = false): Promise<void> {
  if (r.run && isRunRow(r)) {
    if (r.session) await revealSession(r.session.id);
    else await jumpOutside(r.run.session_uuid);
  } else if (r.outside && !r.session && !r.item) await jumpOutside(r.id);
  else await openRowPage(r, panes);
}

let lastJump: string | null = null;

export const KINDS = ['question', 'turn', 'review', 'failed'] as const;
export type DecisionKind = (typeof KINDS)[number];

export const DECISION_WORD: Record<DecisionKind, string> = {
  question: STATE_WORD.needs,
  turn: STATE_WORD.turn,
  review: msg('Review ready'),
  failed: STATE_WORD.failed,
};

function reviewReady(item: WorkItem | null): boolean {
  if (!item || item.kind === 'review' || item.state.kind !== 'pr_open' || item.auto_finish) return false;
  const pr = prOf(item);
  return !!pr && !pr.draft && shipState(pr) === 'ready_to_merge';
}

export function kindOf(
  r: Pick<BaseRow, 'state' | 'item'> & Partial<Pick<BaseRow, 'session' | 'run' | 'terminal'>>,
): DecisionKind | null {
  if (r.state === 'needs') return 'question';
  if (r.state === 'failed') return 'failed';
  if (r.state !== 'turn' || r.item?.auto_finish) return null;
  if (reviewReady(r.item)) return 'review';
  return r.session && !r.run && r.terminal == null ? null : 'turn';
}

export const isPlain = (r: Pick<BaseRow, 'session' | 'run' | 'terminal'>): boolean =>
  !!r.session && !r.run && r.terminal == null;

export const isIdle = (r: Pick<BaseRow, 'state' | 'item' | 'session' | 'run' | 'terminal'>): boolean =>
  isPlain(r) &&
  (r.state === 'turn' || r.state === 'finished') &&
  !kindOf(r) &&
  !(r.item?.auto_finish && r.session?.lifecycle !== 'dormant');

export const PINNED_LAST = 2;

const pin = (r: Pick<BaseRow, 'state' | 'item'>): number => {
  const k = kindOf(r);
  return !k ? PINNED_LAST + 1 : k === 'failed' ? PINNED_LAST : k === 'question' ? 0 : 1;
};

export function inLane<T extends BaseRow>(a: T, b: T): number {
  return (
    pin(a) - pin(b) ||
    (pin(a) <= PINNED_LAST ? a.since - b.since : a.started - b.started) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

export const sectionOf = (r: Pick<BaseRow, 'run'>): string =>
  r.run ? ['', r.run.workflow, ...(r.run.phases ?? [])].join('\n') : '';

/** Code-unit order: `localeCompare` ignores the separator and would interleave two groups. */
export const bySection = (a: Pick<BaseRow, 'run'>, b: Pick<BaseRow, 'run'>): number => {
  const x = sectionOf(a);
  const y = sectionOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

export function decisions<T extends BaseRow = BaseRow>(
  rows: readonly T[] = homeRows() as T[],
  rail: readonly ProjectInfo[] = railProjects(),
): T[] {
  const lane = (r: T) => {
    const i = rail.findIndex((p) => p.id === r.project?.id);
    return i < 0 ? rail.length : i;
  };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const head = (r: T): T => (r.launcher && (byId.get(r.launcher) as T | undefined)) || r;
  return rows
    .filter((r) => kindOf(r))
    .sort((a, b) => {
      const x = head(a);
      const y = head(b);
      return (
        lane(x) - lane(y) ||
        bySection(x, y) ||
        (x === y ? 0 : inLane(x, y)) ||
        Number(a !== x) - Number(b !== y) ||
        inLane(a, b)
      );
    });
}

export async function nextAttention(delta: 1 | -1 = 1): Promise<void> {
  flushJump();
  const queue = decisions();
  if (queue.length === 0) return hud.show(t('nothing waiting'));
  const at = queue.findIndex((r) => r.id === lastJump);
  const i = at < 0 ? (delta > 0 ? 0 : queue.length - 1) : (at + delta + queue.length) % queue.length;
  const row = queue[i]!;
  lastJump = row.id;
  hud.show(
    `${t(DECISION_WORD[kindOf(row)!])} · ${row.key ?? row.title}, ${t('{i} of {n}', { i: i + 1, n: queue.length })}`,
  );
  await (row.outside ? openRow(row) : dispatch('decision.open', { id: row.id }));
}
