// Overview's rows (DIRECTION #570 §5.1): which Claude sessions it lists, their groups and order. Pure.
import type { OutsideSession, ProjectId, ProjectInfo, SessionInfo } from '$lib/gen';
import { stateOf, stateOfOutside, type RunState } from '$lib/state';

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
}

/** Kelta's Claude sessions Overview lists: those of open projects. */
export function listedSessions(
  all: readonly SessionInfo[],
  isOpen: (id: ProjectId) => boolean,
): SessionInfo[] {
  return all.filter((s) => s.kind.type === 'claude' && isOpen(s.project_id));
}

/** Rows per state, outside-Kelta ones included: the sidebar badge and the pane read the same numbers. */
export function stateCounts(
  all: readonly SessionInfo[],
  outside: readonly OutsideSession[],
  isOpen: (id: ProjectId) => boolean,
): Record<RunState, number> {
  const n: Record<RunState, number> = { needs: 0, failed: 0, done: 0, working: 0, idle: 0 };
  for (const s of listedSessions(all, isOpen)) n[stateOf(s)] += 1;
  for (const o of outside) n[stateOfOutside(o)] += 1;
  return n;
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
