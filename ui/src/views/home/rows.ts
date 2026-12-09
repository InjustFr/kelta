// Home's rows (#658) from the stores: which Claude sessions and runs it lists, how a row opens, and ⌘J / ⌘⇧J over them (§10). Their lanes: ./lanes.
import { t } from '$lib/i18n/index.svelte';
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
  isDecision,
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

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

const ticketKeyOf = (s: SessionInfo): string | null =>
  (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;

/** The live run each listed session's row carries, by session id: the most recent run on its own ticket, else the only run of its Claude session. Ended or stalled runs and runs of the parent session for other work stay their own rows. */
function foldedRuns(listed: readonly SessionInfo[], now: number): Map<string, WorkflowRecentRun> {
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
  const folded = asked ? new Map<string, WorkflowRecentRun>() : foldedRuns(listed, now);
  const foldedIds = new Set([...folded.values()].map((r) => r.run_id));
  const asking = new Set(
    listed.filter((s) => stateOf(s, now) === 'needs').map((s) => s.claude?.session_uuid),
  );
  return [
    ...listed.map((s) => {
      const key = ticketKeyOf(s);
      const name = sessionTitle(s);
      return {
        id: s.id,
        state: stateOf(s, now),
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
  ].filter((r) => !dropped.has(r.id));
}

/** A run's own row: a session row may carry the run it launched, its id stays the session's. */
export const isRunRow = (r: { id: string; run: { run_id: string } | null }): boolean =>
  r.id === r.run?.run_id;

/** A Kelta Claude session row (not a run, not outside Kelta) can be dropped. */
export const canDrop = (r: {
  id: string;
  session: SessionInfo | null;
  run: { run_id: string } | null;
}): boolean => !!r.session && !isRunRow(r);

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
// shortcut: a run without a Kelta session opens its outside Claude (the terminal); #657 opens the work session page.
export async function openRow(r: HomeRow | BaseRow): Promise<void> {
  if (r.session) await revealSession(r.session.id);
  else await jumpOutside(r.run?.session_uuid ?? r.id);
}

let lastJump: string | null = null;

/** The decisions waiting (#651): Needs you then Your turn rows, each oldest first. The sidebar badge counts them; ⌘J cycles them. */
export function decisions(rows: readonly BaseRow[] = homeRows()): BaseRow[] {
  return rows
    .filter((r) => isDecision(r.state))
    .sort(
      (a, b) =>
        GROUPS.indexOf(a.state) - GROUPS.indexOf(b.state) ||
        a.since - b.since ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
}

/** `attention.next` / `attention.prev`: Needs you rows, then Your turn, each oldest first as Home orders them, cycling; HUD `2 of 5 · Needs you · SHOP-142`. */
export async function nextAttention(delta: 1 | -1 = 1): Promise<void> {
  flushJump();
  const queue = decisions();
  if (queue.length === 0) return hud.show(t('nothing waiting'));
  const at = queue.findIndex((r) => r.id === lastJump);
  const i = at < 0 ? (delta > 0 ? 0 : queue.length - 1) : (at + delta + queue.length) % queue.length;
  const row = queue[i]!;
  lastJump = row.id;
  hud.show(
    `${t('{i} of {n}', { i: i + 1, n: queue.length })} · ${t(STATE_WORD[row.state])} · ${row.key ?? row.title}`,
  );
  await openRow(row);
}
