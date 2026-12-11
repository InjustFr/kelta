import { msg } from '$lib/i18n/index.svelte';

import { chordFor } from '../../../shell/labels';

export type Verb =
  | 'next'
  | 'work'
  | 'view'
  | 'open'
  | 'move'
  | 'comment'
  | 'expand'
  | 'filter'
  | 'keys'
  | 'mark_reviewed'
  | 'mark'
  | 'panel';

export const VERB_OF: Readonly<Record<string, Verb>> = {
  enter: 'next',
  s: 'work',
  v: 'view',
  'shift+v': 'view',
  o: 'open',
  m: 'move',
  c: 'comment',
  e: 'expand',
  '/': 'filter',
  '?': 'keys',
  'shift+r': 'mark_reviewed',
  b: 'mark',
  space: 'panel',
};

export type ListKey = readonly [keys: string, label: string, verb?: Verb];

const START_MARKED = msg('Start marked');
const startMarked = (): ListKey => [chordFor('work.start') ?? 'mod+enter', START_MARKED];
const refreshKey = (): ListKey => [chordFor('tickets.refresh') ?? 'mod+r', msg('Refresh')];

const ON_ROW: readonly Verb[] = ['next', 'work', 'view', 'open', 'move', 'comment'];
const PANEL_GROUPS: readonly [title: string, has: (k: ListKey) => boolean][] = [
  [msg('Move'), ([keys]) => keys === 'j k'],
  [msg('Act on the row'), ([, , verb]) => verb !== undefined && ON_ROW.includes(verb)],
  [msg('Select'), ([keys, label, verb]) => verb === 'mark' || keys === 'x' || label === START_MARKED],
  [msg('Filter'), ([keys, , verb]) => verb === 'filter' || keys === '1 2 3' || keys.startsWith('f then ')],
];

export function panelGroups(keys: readonly ListKey[]): { title: string; keys: ListKey[] }[] {
  return PANEL_GROUPS.map(([title, has]) => ({ title, keys: keys.filter(has) })).filter((g) => g.keys.length);
}

export const queueKeys = (): ListKey[] => [
  ['j k', msg('Move')],
  ['enter', msg('Next step'), 'next'],
  ['s', msg('Work on it: start, go to its tab, review locally'), 'work'],
  ['.', msg('More actions')],
  ['/', msg('Filter'), 'filter'],
  ['v shift+v', msg('View changes, the whole diff'), 'view'],
  ['o', msg('Open on host'), 'open'],
  ['m', msg('Move the ticket'), 'move'],
  ['c', msg('Comment'), 'comment'],
  ['e', msg("Expand Claude's message"), 'expand'],
  ['shift+r', msg('Mark reviewed'), 'mark_reviewed'],
  ['g', msg('Go to')],
  ['b', msg('Mark ticket'), 'mark'],
  ['space', msg('Show or hide the brief'), 'panel'],
  startMarked(),
  refreshKey(),
];

export const ticketsKeys = (enter: string): ListKey[] => [
  ['j k', msg('Move')],
  ['enter', enter, 'next'],
  ['s shift+s', msg('Start work, start now'), 'work'],
  ['m', msg('Move to'), 'move'],
  ['/', msg('Filter'), 'filter'],
  ['g', msg('Open detail')],
  ['w', msg('Run workflow')],
  ['space', msg('Split'), 'panel'],
  ['shift+enter', msg('Own pane')],
  ['1 2 3', msg('Who')],
  startMarked(),
  ['x', msg('Select')],
  ['b', msg('Mark for batch start'), 'mark'],
  ['p shift+p', msg('Pull request, in browser')],
  ['f then s', msg('Current sprint')],
  ['f then v', msg('Source')],
  ['a shift+a', msg('Assign me, unassign')],
  ['shift+g', msg('Group')],
  ['c', msg('Comment'), 'comment'],
  ['t', msg('Tags')],
  ['o', msg('Open in browser'), 'open'],
  refreshKey(),
];

export const reviewsKeys = (): ListKey[] => [
  ['j k', msg('Move')],
  ['enter', msg('Open review'), 'next'],
  ['s', msg('Review locally'), 'work'],
  ['v', msg('View changes'), 'view'],
  ['/', msg('Filter'), 'filter'],
  ['c', msg('Comment'), 'comment'],
  ['space', msg('Show or hide the detail'), 'panel'],
  ['shift+enter', msg('Own pane')],
  ['n', msg('Nudge (my PRs)')],
  ['d', msg('Mark ready / draft (my PRs)')],
  ['t', msg('Tags')],
  ['w', msg('Run workflow')],
  ['o', msg('Open in browser'), 'open'],
  ['shift+m', msg('Merge when ready')],
  refreshKey(),
];
