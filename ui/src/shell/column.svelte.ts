import { SvelteMap } from 'svelte/reactivity';

import { type Lane, lanes, openOf } from '../views/home/lanes';
import { isRunRow, sectionOf, shownRows, type HomeRow } from '../views/home/rows';

import { railProjects } from './nav';

interface Held {
  ids: string[] | null;
  section: ReadonlyMap<string, string>;
}

export const held = $state<Held>({ ids: null, section: new SvelteMap() });

const idsOf = (ls: Lane[]): string[] => ls.flatMap((l) => openOf(l).map((r) => r.id));

export const columnBase = (now = Date.now()): HomeRow[] =>
  shownRows(now)
    .filter((r) => r.session?.kind.type === 'claude' && !isRunRow(r) && !r.session.hosts_run)
    .map((r): HomeRow => ({ ...r, at: r.since }));

export function columnLanes(base: readonly HomeRow[], now = Date.now()): Lane[] {
  const rail = railProjects();
  return held.ids ? lanes(base, rail, now, held.ids, held.section) : lanes(base, rail, now);
}

export function holdColumn(live: Lane[]): void {
  if (held.ids) return;
  const rows = live.flatMap((l) => openOf(l));
  held.section = new SvelteMap(rows.map((r): [string, string] => [r.id, sectionOf(r)]));
  held.ids = idsOf(live);
}

export function releaseColumn(): void {
  held.ids = null;
}

export function columnRows(now = Date.now()): HomeRow[] {
  return columnLanes(columnBase(now), now).flatMap((l) => openOf(l));
}
