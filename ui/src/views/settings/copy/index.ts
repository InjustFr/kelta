import type { SettingsSectionId } from '$app/registry';
import { currentPlatform } from '$lib/ui/format';

import accounts from './accounts';
import claude from './claude';
import editors from './editors';
import general from './general';
import keys from './keys';
import linuxGraphics from './linux-graphics';
import notifications from './notifications';
import performance from './performance';
import projects from './projects';
import reviews from './reviews';
import sources from './sources';
import terminal from './terminal';
import tools from './tools';
import worktree from './worktree';

export interface CopyOption {
  label: string;
  help?: string;
}

export interface CopyEntry {
  label?: string;
  help?: string;
  keywords?: string[];
  group?: string;
  order?: number;
  platform?: 'linux' | 'macos';
  options?: Record<string, CopyOption>;
}

export type CopyTable = Record<string, CopyEntry>;

export const SECTION_COPY: Partial<Record<SettingsSectionId, CopyTable>> = {
  general,
  keys,
  terminal,
  'linux-graphics': linuxGraphics,
  projects,
  sources,
  accounts,
  claude,
  editors,
  worktree,
  reviews,
  notifications,
  performance,
  tools,
};

export const COPY: CopyTable = Object.assign({}, ...Object.values(SECTION_COPY));

export const COPY_DONE: readonly SettingsSectionId[] = [
  'general',
  'keys',
  'terminal',
  'linux-graphics',
  'projects',
  'sources',
  'accounts',
  'claude',
  'editors',
  'worktree',
  'reviews',
  'performance',
  'tools',
  'notifications',
];

export const onThisPlatform = (entry: CopyEntry | undefined): boolean =>
  !entry?.platform || entry.platform === currentPlatform();

export function groupRuns<T extends readonly [string, unknown]>(
  entries: readonly T[],
): { group?: string; items: T[] }[] {
  const runs: { group?: string; items: T[] }[] = [];
  for (const e of entries) {
    const group = COPY[e[0]]?.group;
    const last = runs.at(-1);
    if (last && last.group === group) last.items.push(e);
    else runs.push({ group, items: [e] });
  }
  return runs;
}
