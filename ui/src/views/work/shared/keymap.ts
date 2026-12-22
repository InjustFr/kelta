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

const bound = (label: string, ...ids: string[]): ListKey[] => {
  const chords = ids.map(chordFor);
  return chords.every(Boolean) ? [[chords.join(' '), label]] : [];
};

const range = (label: string, first: string, last: string): ListKey[] => {
  const from = chordFor(first);
  const to = chordFor(last);
  return from && to ? [[`${from} – ${to}`, label]] : [];
};

export const pageGlobals = (home = false): ListKey[] => [
  ...bound(msg('Find work'), 'palette.open'),
  ...bound(msg('New work'), 'capture.open'),
  ...bound(msg('Next waiting'), 'attention.next'),
  ...(home ? [] : bound(msg('Home'), 'overview.open')),
  ...range(msg('Open session 1 to 9 of the column'), 'project.goto.1', 'project.goto.9'),
];

export const homeKeys = (): ListKey[] => [
  ...bound(msg('Move'), 'lane.prev', 'lane.next'),
  ['right', msg('Show done rows')],
  ...bound(msg('Open'), 'lane.open'),
  ...bound(msg('Open terminal'), 'page.terminal'),
  ...bound(msg('Stop session'), 'session.stop'),
  ...range(msg('Answer'), 'decision.choose.1', 'decision.choose.9'),
  ...bound(msg('Write a reply'), 'lane.reply'),
  ...bound(msg('Next decision'), 'decision.next'),
  ...bound(msg('Diff'), 'lane.diff'),
  ...bound(msg('Start now, or approve and merge'), 'lane.approve'),
  ...bound(msg('Drop'), 'lane.drop'),
  ...bound(msg('Undo, or cancel the merge'), 'page.undo'),
  ...bound(msg('Back'), 'page.leave'),
  ...bound(msg('New work'), 'page.new'),
  ['mod+enter', msg('Start, in the New work field')],
  ['alt+enter', msg('Start and open, in the New work field')],
  ['mod+shift+enter', msg('File ticket, in the New work field')],
  ['alt+up alt+down', msg('Project, in the New work field')],
];

export interface SessionSurface {
  panes: boolean;
  terminal: boolean;
  session: boolean;
  reply: boolean;
  toShip: boolean;
  shippable: boolean;
  plain: boolean;
  steering: boolean;
  review: boolean;
  failed: boolean;
  droppable: boolean;
}

export const sessionKeys = (s: SessionSurface): ListKey[] => [
  ...bound(msg('Back'), 'page.leave'),
  ...(s.terminal ? bound(msg('Open terminal'), 'page.terminal') : []),
  ...(s.panes ? bound(msg('Leave the terminal'), 'page.focus') : []),
  ...(s.panes ? bound(msg('Search in the terminal'), 'terminal.search') : []),
  ...(s.panes ? bound(msg('Split'), 'pane.split_right') : []),
  ...(s.panes ? bound(msg('Close pane'), 'pane.close') : []),
  ...(s.failed ? bound(msg('Retry'), 'decision.choose.1') : []),
  ...(s.failed && s.terminal ? bound(msg('Open terminal'), 'decision.choose.2') : []),
  ...(s.toShip
    ? bound(msg('Request changes'), 'lane.reply')
    : s.session
      ? bound(msg('Write to Claude'), 'lane.reply')
      : []),
  ...(s.shippable ? bound(msg('Ship'), 'page.ship') : []),
  ...(s.plain ? bound(msg('Pause or continue Claude'), 'page.pause') : []),
  ...(s.plain ? bound(msg('Full diff'), 'lane.diff') : []),
  ...(s.review
    ? [
        ...bound(msg('Approve and merge'), 'lane.approve'),
        ...bound(msg('File'), 'diff.prev_file', 'diff.next_file'),
        ...bound(msg('Line'), 'lane.prev', 'lane.next'),
        ...bound(msg('Hunk'), 'diff.prev_hunk', 'diff.next_hunk'),
        ...bound(msg('Comment on line'), 'diff.comment'),
        ...bound(msg('Mark viewed'), 'diff.viewed'),
      ]
    : []),
  ...(s.droppable ? bound(msg('Drop'), 'lane.drop') : []),
  ...bound(msg('Next decision'), 'decision.next'),
  ...bound(msg('New work'), 'page.new'),
  ...bound(msg('Undo, or cancel the merge'), 'page.undo'),
  ...bound(msg('Stop session'), 'session.stop'),
  ...(s.steering
    ? ([
        ['enter', msg('Send note, in the steer field')],
        ['mod+enter', msg('Redirect, in the steer field')],
        ['shift+enter', msg('New line, in the steer field')],
      ] as ListKey[])
    : s.reply
      ? ([['enter', msg('Send, in the reply field')]] as ListKey[])
      : []),
];
