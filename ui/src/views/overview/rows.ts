// Overview's rows from the stores (DIRECTION #570 §5.1), how a row opens, and ⌘J / ⌘⇧J over them (§10).
import { t } from '$lib/i18n/index.svelte';
import type { ProjectId } from '$lib/gen';
import { STATE_WORD, stateOf, stateOfOutside, stateOfRun } from '$lib/state';
import { projects, sessions, work, workflowRuns } from '$lib/stores';

import { hud } from '../../shell/hud.svelte';
import { flushJump } from '../../shell/jumplist';
import { sessionTitle } from '../../shell/labels';
import { openView, revealSession } from '../../shell/nav';
import { jumpOutside } from '../inbox/now';
import { groupRows, listedSessions, projectOfCwd, type OverviewRow } from './overview';

export type BaseRow = Omit<OverviewRow, 'at'> & { first: number };

const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

export function overviewRows(): BaseRow[] {
  return [
    ...listedSessions(sessions.all, isOpen).map((s) => {
      const key = (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;
      const name = sessionTitle(s);
      return {
        id: s.id,
        state: stateOf(s),
        title: key && name.startsWith(key) ? name.slice(key.length).trim() || name : name,
        key,
        project: projects.byId(s.project_id),
        first: Date.parse(s.created_at),
        session: s,
        outside: null,
        run: null,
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
    ...workflowRuns.list.map((run) => ({
      id: run.run_id, // `wf_…`: never a session id or uuid
      state: stateOfRun(run, sessions.all),
      title: run.title ?? run.workflow,
      key: run.ticket_key ?? (run.ticket_number != null ? `#${run.ticket_number}` : null),
      project: run.project_id ? projects.byId(run.project_id) : null,
      first: run.ended_at_ms ?? run.started_at_ms,
      session: sessions.all.find((s) => s.claude?.session_uuid === run.session_uuid) ?? null,
      outside: null,
      run,
    })),
  ];
}

// revealSession leaves the view (activateProject) and focuses the session's pane; a run with no session lands on Workflows, that run selected (#579).
export async function openRow(r: OverviewRow | BaseRow): Promise<void> {
  if (r.session) await revealSession(r.session.id);
  else if (!r.run) await jumpOutside(r.id);
  else openView('workflows', r.run.run_id);
}

let lastJump: string | null = null;

/** `attention.next` / `attention.prev`: Needs you rows, then Failed, each oldest first as Overview orders them, cycling; HUD `2 of 5 · Needs you · SHOP-142`. */
export async function nextAttention(delta: 1 | -1 = 1): Promise<void> {
  flushJump();
  // shortcut: orders by `first` (creation / run start), not by when this window saw the state change (Overview's stateClock); upgrade when SessionInfo carries its status time.
  const rows = overviewRows();
  // A run waiting on a listed session is that session waiting: one entry, as stateCounts counts it.
  const listed = new Set(rows.filter((r) => r.session && !r.run).map((r) => r.session!.id));
  const queue = groupRows(
    rows
      .filter((r) => !(r.run && r.state === 'needs' && r.session && listed.has(r.session.id)))
      .map((r) => ({ ...r, at: r.first })),
  )
    .filter((g) => g.state === 'needs' || g.state === 'failed')
    .flatMap((g) => g.rows);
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
