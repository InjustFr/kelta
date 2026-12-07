// Overview's rows (DIRECTION #570 §5.1): which Claude sessions and workflow runs it lists, their groups and order. Pure.
import type { OutsideSession, ProjectId, ProjectInfo, SessionInfo, WorkflowRecentRun } from '$lib/gen';
import { stateOf, stateOfOutside, stateOfRun, type RunState } from '$lib/state';

import { stations, type Station } from '../workflows/board';

/** Group order: what needs you first. */
export const GROUPS = ['needs', 'failed', 'done', 'working', 'idle'] as const satisfies readonly RunState[];

export interface OverviewRow {
  /** SessionId, or the Claude session uuid of an outside-Kelta one. */
  id: string;
  state: RunState;
  title: string;
  /** Ticket key, in mono before the title. */
  key: string | null;
  project: ProjectInfo | null;
  /** When the row entered its state (ms). */
  at: number;
  session: SessionInfo | null; // null: outside Kelta
  outside: OutsideSession | null;
  /** A workflow run's row (#579); its session is the Kelta one whose claude.session_uuid matches, else null. */
  run: WorkflowRecentRun | null;
}

/** Kelta's Claude sessions Overview lists: those of open projects. */
export function listedSessions(
  all: readonly SessionInfo[],
  isOpen: (id: ProjectId) => boolean,
): SessionInfo[] {
  return all.filter((s) => s.kind.type === 'claude' && isOpen(s.project_id));
}

/** The sidebar badge's counts per state: Claude sessions, outside-Kelta sessions and workflow runs, a run blocked on a listed session counted once with it. The Overview captions count their rows (rows.ts), so the two can differ. */
export function stateCounts(
  all: readonly SessionInfo[],
  outside: readonly OutsideSession[],
  runs: readonly WorkflowRecentRun[],
  isOpen: (id: ProjectId) => boolean,
): Record<RunState, number> {
  const n: Record<RunState, number> = { needs: 0, failed: 0, done: 0, working: 0, idle: 0 };
  for (const s of listedSessions(all, isOpen)) n[stateOf(s)] += 1;
  for (const o of outside) n[stateOfOutside(o)] += 1;
  // A run waiting on you is its session waiting: one Needs you when that session is listed already.
  const listed = new Set(listedSessions(all, isOpen).map((s) => s.claude?.session_uuid));
  for (const r of runs) {
    const st = stateOfRun(r, all);
    if (!(st === 'needs' && listed.has(r.session_uuid))) n[st] += 1;
  }
  return n;
}

/** A run row's mini line (#579): one station per meta phase, a phase it reports outside them last, as the board places undeclared ones. */
export function runTrack(run: Pick<WorkflowRecentRun, 'phase' | 'phases'>): Station[] {
  const titles = run.phases.includes(run.phase) ? run.phases : [...run.phases, run.phase];
  return stations(
    run,
    titles.map((title) => ({ title })),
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

/** `/` text (key, title, project name) and `p` project filters. */
export function filterRows(
  rows: readonly OverviewRow[],
  text: string,
  project: ProjectId | null,
): OverviewRow[] {
  const q = text.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (project === null || r.project?.id === project) &&
      (q === '' || `${r.key ?? ''} ${r.title} ${r.project?.name ?? ''}`.toLowerCase().includes(q)),
  );
}

// Needs you, Failed and Working: longest in the state first; Done and Idle: latest first.
const NEWEST_FIRST: ReadonlySet<RunState> = new Set(['done', 'idle']);

/** Non-empty groups in GROUPS order, each sorted (§5.1); ties by title, then id. */
export function groupRows(rows: readonly OverviewRow[]): { state: RunState; rows: OverviewRow[] }[] {
  return GROUPS.map((state) => ({
    state,
    rows: rows
      .filter((r) => r.state === state)
      .sort(
        (a, b) =>
          (NEWEST_FIRST.has(state) ? b.at - a.at : a.at - b.at) ||
          a.title.localeCompare(b.title) ||
          a.id.localeCompare(b.id),
      ),
  })).filter((g) => g.rows.length > 0);
}
