// Overview's rows from the stores (DIRECTION #570 §5.1), how a row opens, and ⌘J / ⌘⇧J over them (§10).
import { t } from '$lib/i18n/index.svelte';
import { SvelteSet } from 'svelte/reactivity';

import type { ProjectId, SessionInfo } from '$lib/gen';
import { findSession } from '$lib/layout';
import {
  isDecision,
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
import { closePaneAndStop, openView, revealSession } from '../../shell/nav';
import { jumpOutside } from '../inbox/now';
import { groupRows, listedSessions, projectOfCwd, type OverviewRow } from './overview';

/** Rows dropped with ⌘⌫ whose undo toast still shows (#661). */
export const dropped = new SvelteSet<string>();

export type BaseRow = Omit<OverviewRow, 'at'> & { first: number };

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

// #658/#673: Home's row and Compare read the same grouping: WorkItem.attempt.{group,n,of,dropped}.
const attemptOf = (s: SessionInfo) => (s.work_item_id ? work.get(s.work_item_id)?.attempt : null) ?? null;

/** Attempts of one task are one row (#672): the first attempt that needs you or works, else attempt 1 reading Your turn (keep one); dropped attempts hide. */
function byTask(
  listed: readonly SessionInfo[],
  now: number,
): { id: string; s: SessionInfo; state: RunState; attempts?: number }[] {
  const out: { id: string; s: SessionInfo; state: RunState; attempts?: number }[] = [];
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
    out.push({ id, s, state: busy || ss.length === 1 ? stateOf(s, now) : 'turn', attempts: ss.length });
  }
  return out;
}

/** `asked` keeps the run rows that wait on a listed session (the palette finds every run). */
export function overviewRows(now = Date.now(), asked = false): BaseRow[] {
  const listed = listedSessions(sessions.all, isOpen, now);
  // A run waiting on a listed session is that session's decision: one row (#612, #651).
  const asking = new Set(
    listed.filter((s) => stateOf(s, now) === 'needs').map((s) => s.claude?.session_uuid),
  );
  return [
    ...byTask(listed, now).map(({ id, s, state, attempts }) => {
      const key = (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;
      const name = sessionTitle(s);
      return {
        id,
        state,
        title: key && name.startsWith(key) ? name.slice(key.length).trim() || name : name,
        key,
        project: projects.byId(s.project_id),
        first: Date.parse(s.created_at),
        session: s,
        outside: null,
        run: null,
        attempts,
      };
    }),
    ...sessions.elsewhere.map((o) => ({
      id: o.id,
      state: stateOfOutside(o),
      title: o.title,
      key: o.ticket?.key ?? null,
      project: projectOfCwd(projects.list, o.cwd),
      first: Date.parse(o.updated_at),
      session: null,
      outside: o,
      run: null,
    })),
    ...workflowRuns.list
      .filter((run) => asked || !asking.has(run.session_uuid))
      .map((run) => ({
        id: run.run_id, // `wf_…`: never a session id or uuid
        state: stateOfRun(run, sessions.all, now),
        title: run.title ?? run.workflow,
        key: run.ticket_key ?? (run.ticket_number != null ? `#${run.ticket_number}` : null),
        project: run.project_id ? projects.byId(run.project_id) : null,
        first: run.ended_at_ms ?? run.started_at_ms,
        session: sessions.all.find((s) => s.claude?.session_uuid === run.session_uuid) ?? null,
        outside: null,
        run,
      })),
  ].filter((r) => !dropped.has(r.id));
}

/** A Kelta Claude session row (not a run, not outside Kelta) can be dropped; a row of attempts is not (keep one first: #673). */
export const canDrop = (r: { session: SessionInfo | null; run: unknown; attempts?: number }): boolean =>
  !!r.session && !r.run && (r.attempts ?? 1) <= 1;

/** ⌘⌫ confirmed: the row hides now; its session closes only when the 10 s undo toast ends; U brings it back. */
export function dropRow(r: BaseRow | OverviewRow): void {
  const s = r.session;
  if (!s || r.run) return;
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

// revealSession leaves the view (activateProject) and focuses the session's pane; a run with no session lands on Workflows, that run selected (#579).
export async function openRow(r: OverviewRow | BaseRow): Promise<void> {
  if (r.session) await revealSession(r.session.id);
  else if (!r.run) await jumpOutside(r.id);
  else openView('workflows', r.run.run_id);
}

let lastJump: string | null = null;

/** The decisions waiting (#651): Needs you then Your turn rows, each oldest first. The sidebar badge counts them; ⌘J cycles them. */
export function decisions(rows: readonly BaseRow[] = overviewRows()): OverviewRow[] {
  return groupRows(rows.map((r) => ({ ...r, at: r.first })))
    .filter((g) => isDecision(g.state))
    .flatMap((g) => g.rows);
}

/** `attention.next` / `attention.prev`: Needs you rows, then Your turn, each oldest first as Overview orders them, cycling; HUD `2 of 5 · Needs you · SHOP-142`. */
export async function nextAttention(delta: 1 | -1 = 1): Promise<void> {
  flushJump();
  // shortcut: orders by `first` (creation / run start), not by when this window saw the state change (Overview's stateClock); upgrade when SessionInfo carries its status time.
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
