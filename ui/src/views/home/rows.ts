// Home's rows (#658) from the stores: which Claude sessions and runs it lists, how a row opens, and ⌘J / ⌘⇧J over them (§10). Their lanes: ./lanes.
import { dispatch } from '$lib/actions';
import { msg, t } from '$lib/i18n/index.svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import type {
  OutsideSession,
  ProjectId,
  ProjectInfo,
  SessionInfo,
  WorkItem,
  WorkflowRecentRun,
} from '$lib/gen';
import { findSession } from '$lib/layout';
import {
  FINISHED_LIST_MS,
  STATE_WORD,
  stateOf,
  stateOfOutside,
  ownSessionOf,
  stateOfRun,
  type RunState,
} from '$lib/state';
import { layout, projects, sessions, toasts, tools, work, workflowRuns } from '$lib/stores';

import { hud } from '../../shell/hud.svelte';
import { flushJump } from '../../shell/jumplist';
import { sessionTitle } from '../../shell/labels';
import { closePaneAndStop, railProjects, revealSession } from '../../shell/nav';
import { jumpOutside } from '../inbox/now';
import { openContent } from '../work/nav';
import { prOf, sessionWorkTitle, workTitle } from '../work/live';
import { shipState } from '../work/phase';

/** Group order: what needs you first. */
export const GROUPS = [
  'needs',
  'turn',
  'failed',
  'stalled',
  'working',
  'finished',
] as const satisfies readonly RunState[];

export interface HomeRow {
  /** SessionId, or the Claude session uuid of an outside-Kelta one; `wf_…` for a run. */
  id: string;
  state: RunState;
  title: string;
  /** Ticket key, in mono before the title. */
  key: string | null;
  project: ProjectInfo | null;
  /** Start time (ms): session created_at, run started_at_ms, outside updated_at. Orders the unpinned rows. */
  started: number;
  /** When the row entered its state (ms), from the core: the stateClock's first-sight time. */
  since: number;
  /** When this window saw it enter its state, else `since`. */
  at: number;
  session: SessionInfo | null; // null: outside Kelta
  outside: OutsideSession | null;
  /** A workflow run's row (#579); its session is the Kelta one whose claude.session_uuid matches, else null. */
  run: WorkflowRecentRun | null;
  item: WorkItem | null;
  /** Answered from the decision panel, not yet written to the session (#797). */
  sending?: boolean;
  /** A terminal's row (#893): its kind word ("nvim", "Terminal"). It has no state of its own and never counts. */
  terminal?: string;
}
export type BaseRow = Omit<HomeRow, 'at'>;

function lastActiveMs(s: SessionInfo): number {
  return s.status_at_ms ?? s.last_output_ms ?? Date.parse(s.created_at);
}

const inTab = (s: SessionInfo): boolean => {
  const l = layout.get(s.project_id);
  return l !== null && findSession(l, s.id) !== null;
};

/** Kelta's Claude sessions Home lists: those of open projects, and a restored (dormant) one only while a tab still holds it. */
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
  return t('Terminal');
};

/** The open terminals (shells, editors, tools) of open projects Home lists beside the Claude rows (#893); `homeRows()` never has them. */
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

/** The open project whose repo holds `cwd`, else null. */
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

/** Rows dropped with ⌘⌫ whose undo toast still shows (#661). */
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

/** Answers sent from the decision panel (#656), by `answerKey`: `sending` until the write lands (#797). */
export const answered = new SvelteMap<string, 'sending' | 'sent'>();
export const answerKey = (r: Pick<BaseRow, 'id' | 'state' | 'since' | 'session'>): string =>
  [r.id, r.state, r.since, r.session?.claude?.question?.question ?? ''].join('\n');

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

const ticketKeyOf = (s: SessionInfo): string | null =>
  (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;

/** The live run each working or Needs-you listed session's row carries, by session id: the most recent run on its own ticket, else the only run of the Claude session Kelta spawned to host it. Ended or stalled runs and runs of the parent session for other work stay their own rows. */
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

/** One run per workflow, project and ticket, the newest start, as the board's one card per ticket (#891): a pass a resume replaced is not a row. */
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

/** `asked` keeps every run as its own row (the palette finds every run). A live run that is the sole run of the listed Needs-you session Kelta spawned to host it is that session's decision: one row (#612, #651); an orchestrator's several runs stay listed (#919). Its ended runs stay their own rows (#814). */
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
        id: run.run_id, // `wf_…`: never a session id or uuid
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
    });
}

/** A run's own row: a session row may carry the run it launched, its id stays the session's. */
export const isRunRow = (r: { id: string; run: { run_id: string } | null }): boolean =>
  r.id === r.run?.run_id;

export const dropQuestion = (r: Pick<BaseRow, 'key' | 'title'>): string =>
  t('Drop {what}?', { what: r.key ?? r.title });

/** Why ⌘⌫ can't drop the row, null when it can: a Kelta Claude session row, or a run row once it ended (dismissed, a run can't be deleted); */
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

/** ⌘⌫ confirmed: the row hides now. Drops in a row share one undo toast ("Dropped 2"), each restarting its 10 s; U brings the whole batch back; their sessions close only when it ends (a run stays hidden, its session untouched). */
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
  } catch {
    // storage unavailable: the run stays hidden until the window closes
  }
}

async function closeSession(s: SessionInfo): Promise<void> {
  const l = layout.get(s.project_id);
  const at = l ? findSession(l, s.id) : null;
  if (at) return closePaneAndStop(s.project_id, at.tabId, at.paneId);
  await sessions.kill(s.id).catch((err: unknown) => toasts.error(err, t('Stopping the session failed')));
}

// revealSession leaves the view (activateProject) and focuses the session's pane.
export async function openRow(r: HomeRow | BaseRow): Promise<void> {
  if (r.session) await revealSession(r.session.id);
  else if (r.item && !r.run && !r.outside)
    await openContent(r.item.project_id, { kind: 'work_item', id: r.item.id }, { placement: 'new_tab' });
  else await jumpOutside(r.run?.session_uuid ?? r.id);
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

/** What the row asks of you (#656), null when nothing: review ready is a Your turn whose PR is green or has no CI, merges cleanly and merges by hand*/
export function kindOf(
  r: Pick<BaseRow, 'state' | 'item'> & Partial<Pick<BaseRow, 'session' | 'run' | 'terminal'>>,
): DecisionKind | null {
  if (r.state === 'needs') return 'question';
  if (r.state === 'failed') return 'failed';
  if (r.state !== 'turn' || r.item?.auto_finish) return null;
  if (reviewReady(r.item)) return 'review';
  return r.session && !r.run && r.terminal == null ? null : 'turn';
}

/** A Claude session with no workflow run (#898): it has no status of its own, only "Asks you" when Claude is blocked. */
export const isPlain = (r: Pick<BaseRow, 'session' | 'run' | 'terminal'>): boolean =>
  !!r.session && !r.run && r.terminal == null;

/** A plain session that waits for nothing: open and idle, or closed. It is no decision and counts nowhere. */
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

/** The order of open rows inside a lane: Needs you, the other decisions, Failed (each oldest first), then the rest by start time; ties by title, id. */
export function inLane<T extends BaseRow>(a: T, b: T): number {
  return (
    pin(a) - pin(b) ||
    (pin(a) <= PINNED_LAST ? a.since - b.since : a.started - b.started) ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

/** A row's section in its lane: the plain rows first (''), then one per workflow and phase list, led by a newline so a run is never ''. */
export const sectionOf = (r: Pick<BaseRow, 'run'>): string =>
  r.run ? ['', r.run.workflow, ...(r.run.phases ?? [])].join('\n') : '';

/** Code-unit order: `localeCompare` ignores the separator and would interleave two groups. */
export const bySection = (a: Pick<BaseRow, 'run'>, b: Pick<BaseRow, 'run'>): number => {
  const x = sectionOf(a);
  const y = sectionOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** The decisions waiting (#651, #656), in the order Home shows them: lane by lane in `rail` order, inside a lane the plain rows then each workflow group, in a section Needs you, then Your turn, Review ready, then Failed, each oldest first. The dock badge, the headline, the panel's queue and ⌘J all count this. */
export function decisions<T extends BaseRow = BaseRow>(
  rows: readonly T[] = homeRows() as T[],
  rail: readonly ProjectInfo[] = railProjects(),
): T[] {
  const lane = (r: T) => {
    const i = rail.findIndex((p) => p.id === r.project?.id);
    return i < 0 ? rail.length : i;
  };
  return rows.filter((r) => kindOf(r)).sort((a, b) => lane(a) - lane(b) || bySection(a, b) || inLane(a, b));
}

/** `attention.next` / `attention.prev`: the decisions in `decisions()` order, cycling; HUD `Needs you · SHOP-142, 2 of 5`. */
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
