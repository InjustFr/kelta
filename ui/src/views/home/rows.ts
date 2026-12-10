// Home's rows (#658) from the stores: which Claude sessions and runs it lists, how a row opens, and ⌘J / ⌘⇧J over them (§10). Their lanes: ./lanes.
import { msg, t } from '$lib/i18n/index.svelte';
import { SvelteSet } from 'svelte/reactivity';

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
  isRunning,
  STATE_WORD,
  stateOf,
  stateOfOutside,
  stateOfRun,
  type RunState,
} from '$lib/state';
import { layout, projects, sessions, toasts, work, workflowRuns } from '$lib/stores';

import { hud } from '../../shell/hud.svelte';
import { flushJump } from '../../shell/jumplist';
import { sessionTitle } from '../../shell/labels';
import { closePaneAndStop, revealSession } from '../../shell/nav';
import { jumpOutside } from '../inbox/now';
import { prOf } from '../work/live';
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
  /** Attempts of one task shown as this row (#672); absent or 1: a plain row. */
  attempts?: number;
  /** The attempts' sessions, one per attempt, in attempt order (#673 Compare). */
  tries?: SessionInfo[];
}
export type BaseRow = Omit<HomeRow, 'at'>;

/** Kelta's Claude sessions Home lists: those of open projects. */
export function listedSessions(
  all: readonly SessionInfo[],
  isOpen: (id: ProjectId) => boolean,
  now = Date.now(),
): SessionInfo[] {
  return all.filter(
    (s) =>
      s.kind.type === 'claude' &&
      isOpen(s.project_id) &&
      !(
        stateOf(s, now) === 'finished' &&
        now - (s.status_at_ms ?? s.last_output_ms ?? Date.parse(s.created_at)) > FINISHED_LIST_MS
      ),
  );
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
export const dropped = new SvelteSet<string>();

/** Answers sent from the decision panel whose undo toast still shows (#656), by `answerKey`. */
export const answered = new SvelteSet<string>();
export const answerKey = (r: Pick<BaseRow, 'id' | 'state' | 'since' | 'session'>): string =>
  [r.id, r.state, r.since, r.session?.claude?.question?.question ?? ''].join('\n');

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

// #658/#673: Home's row and Compare read the same grouping: WorkItem.attempt.{group,n,of,dropped}.
const attemptOf = (s: SessionInfo) => (s.work_item_id ? work.get(s.work_item_id)?.attempt : null) ?? null;

/** Attempts of one task are one row (#672): the first attempt that needs you or works, else attempt 1 reading Your turn (keep one); dropped attempts hide. */
function byTask(
  listed: readonly SessionInfo[],
  now: number,
): { id: string; s: SessionInfo; state: RunState; attempts?: number; tries?: SessionInfo[] }[] {
  const out: { id: string; s: SessionInfo; state: RunState; attempts?: number; tries?: SessionInfo[] }[] = [];
  const tries = new Map<string, SessionInfo[]>();
  for (const s of listed) {
    const a = attemptOf(s);
    if (!a) out.push({ id: s.id, s, state: stateOf(s, now) });
    else if (!a.dropped) tries.set(a.group, [...(tries.get(a.group) ?? []), s]);
  }
  for (const all of tries.values()) {
    // One session per attempt: a restarted Claude adds a session to the same attempt, so the live or newest one counts.
    const byN = new Map<number, SessionInfo>();
    for (const s of all) {
      const n = attemptOf(s)!.n;
      const prev = byN.get(n);
      const better =
        (s.lifecycle === 'live') !== (prev?.lifecycle === 'live')
          ? s.lifecycle === 'live'
          : Date.parse(s.created_at) > Date.parse(prev?.created_at ?? '');
      if (!prev || better) byN.set(n, s);
    }
    const ss = [...byN.entries()].sort(([x], [y]) => x - y).map(([, s]) => s);
    const busy = ss.find((s) => stateOf(s, now) === 'needs') ?? ss.find((s) => isRunning(stateOf(s, now)));
    const s = busy ?? ss[0]!;
    // The group id keeps the row's selection when another attempt becomes the busy one.
    const id = attemptOf(s)!.group;
    out.push({
      id,
      s,
      state: busy || ss.length === 1 ? stateOf(s, now) : 'turn',
      attempts: ss.length,
      tries: ss,
    });
  }
  return out;
}

const ticketKeyOf = (s: SessionInfo): string | null =>
  (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;

/** The live run each working or Needs-you listed session's row carries, by session id: the most recent run on its own ticket, else the only run of its Claude session. Ended or stalled runs and runs of the parent session for other work stay their own rows. */
function foldedRuns(sessionsListed: readonly SessionInfo[], now: number): Map<string, WorkflowRecentRun> {
  const listed = sessionsListed.filter((s) => ['working', 'needs'].includes(stateOf(s, now)));
  const bySession = new Map<string, WorkflowRecentRun>();
  const taken = new Set<string>();
  const live = workflowRuns.list.filter((r) =>
    ['needs', 'working'].includes(stateOfRun(r, sessions.all, now)),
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
    if (bySession.has(s.id)) continue;
    const own = free().filter((r) => r.session_uuid === s.claude?.session_uuid);
    if (own.length === 1 && !(ticketKeyOf(s) && own[0]!.ticket_key)) claim(s, own[0]);
  }
  return bySession;
}

/** `asked` keeps every run as its own row (the palette finds every run). A run of a listed Needs-you session is that session's decision: one row (#612, #651). */
export function homeRows(now = Date.now(), asked = false): BaseRow[] {
  const listed = listedSessions(sessions.all, isOpen, now);
  const groups = byTask(listed, now);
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
    ...groups.map(({ id, s, state, attempts, tries }) => {
      const key = ticketKeyOf(s);
      const name = sessionTitle(s);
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
        attempts,
        tries,
      };
    }),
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
    ...workflowRuns.list
      .filter((run) => !foldedIds.has(run.run_id) && (asked || !asking.has(run.session_uuid)))
      .map((run) => ({
        id: run.run_id, // `wf_…`: never a session id or uuid
        state: stateOfRun(run, sessions.all, now),
        title: run.title ?? run.workflow,
        key: run.ticket_key ?? (run.ticket_number != null ? `#${run.ticket_number}` : null),
        project: run.project_id ? projects.byId(run.project_id) : null,
        started: run.started_at_ms,
        since: run.ended_at_ms ?? run.started_at_ms,
        session: sessions.all.find((s) => s.claude?.session_uuid === run.session_uuid) ?? null,
        outside: null,
        run,
        item: null,
      })),
  ].filter((r) => !dropped.has(r.id) && !answered.has(answerKey(r)));
}

/** A run's own row: a session row may carry the run it launched, its id stays the session's. */
export const isRunRow = (r: { id: string; run: { run_id: string } | null }): boolean =>
  r.id === r.run?.run_id;

export const dropQuestion = (r: Pick<BaseRow, 'key' | 'title'>): string =>
  t('Drop {what}?', { what: r.key ?? r.title });

/** A Kelta Claude session row (not a run, not outside Kelta) can be dropped; a row of attempts is not (keep one first: #673). */
export const canDrop = (r: {
  id: string;
  session: SessionInfo | null;
  run: { run_id: string } | null;
  attempts?: number;
}): boolean => !!r.session && !isRunRow(r) && (r.attempts ?? 1) <= 1;

/** ⌘⌫ confirmed: the row hides now; its session closes only when the 10 s undo toast ends; U brings it back. */
export function dropRow(r: BaseRow | HomeRow): void {
  const s = r.session;
  if (!s || isRunRow(r)) return;
  dropped.add(r.id);
  toasts.undoable(
    t('Dropped {what}', { what: r.key ?? r.title }),
    () => dropped.delete(r.id),
    () => void closeSession(s).finally(() => dropped.delete(r.id)),
  );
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
  else await jumpOutside(r.run?.session_uuid ?? r.id);
}

let lastJump: string | null = null;

export const KINDS = ['question', 'turn', 'review', 'failed', 'keep'] as const;
export type DecisionKind = (typeof KINDS)[number];

export const DECISION_WORD: Record<DecisionKind, string> = {
  question: STATE_WORD.needs,
  turn: STATE_WORD.turn,
  review: msg('Review ready'),
  failed: STATE_WORD.failed,
  keep: STATE_WORD.turn,
};

function reviewReady(item: WorkItem | null): boolean {
  if (!item || item.kind === 'review' || item.state.kind !== 'pr_open' || item.auto_finish) return false;
  const pr = prOf(item);
  return !!pr && !pr.draft && shipState(pr) === 'ready_to_merge';
}

/** What the row asks of you (#656), null when nothing: review ready is a Your turn whose PR is green or has no CI, merges cleanly and merges by hand; a row of attempts at its turn is the keep-one decision (#673). */
export function kindOf(r: Pick<BaseRow, 'state' | 'item' | 'attempts'>): DecisionKind | null {
  if (r.state === 'needs') return 'question';
  if (r.state === 'failed') return 'failed';
  if (r.state === 'turn' && (r.attempts ?? 1) > 1) return 'keep';
  if (r.state !== 'turn' || r.item?.auto_finish) return null;
  return reviewReady(r.item) ? 'review' : 'turn';
}

/** The decisions waiting (#651, #656): Needs you, Your turn, Review ready, Failed, each oldest first. The dock badge, the headline, the panel's "of N" and ⌘J all count this. */
export function decisions<T extends BaseRow = BaseRow>(rows: readonly T[] = homeRows() as T[]): T[] {
  const rank = (r: T) => KINDS.indexOf(kindOf(r)!);
  return rows
    .filter((r) => kindOf(r))
    .sort(
      (a, b) =>
        rank(a) - rank(b) || a.since - b.since || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    );
}

/** `attention.next` / `attention.prev`: Needs you rows, then Your turn, each oldest first as Home orders them, cycling; HUD `Needs you · SHOP-142, 2 of 5`. */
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
  await openRow(row);
}
