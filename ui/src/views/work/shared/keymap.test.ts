import { describe, expect, it } from 'vitest';

import { chordFor } from '../../../shell/labels';

import {
  VERB_OF,
  homeKeys,
  pageGlobals,
  panelGroups,
  sessionKeys,
  queueKeys,
  reviewsKeys,
  ticketsKeys,
  type ListKey,
} from './keymap';

const LISTS: Record<string, ListKey[]> = {
  queue: queueKeys(),
  tickets: ticketsKeys('Start work'),
  reviews: reviewsKeys(),
};

const keysOf = (keys: string): string[] => (keys.includes(' then ') ? [keys] : keys.split(' '));

describe('one verb per letter (#417)', () => {
  it('each shared key means the same verb in every list, and each list binds a key once', () => {
    const wrong: string[] = [];
    for (const [list, entries] of Object.entries(LISTS)) {
      const seen = new Set<string>();
      for (const [keys, label, verb] of entries) {
        for (const key of keysOf(keys)) {
          if (seen.has(key)) wrong.push(`${list}: ${key} bound twice`);
          seen.add(key);
          if (key in VERB_OF && VERB_OF[key] !== verb) wrong.push(`${list}: ${key} = ${label}`);
        }
        if (verb && !keysOf(keys).some((k) => VERB_OF[k] === verb))
          wrong.push(`${list}: ${keys} is not ${verb}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('b marks in every list that starts tickets, Space is the side panel in every list (#440)', () => {
    const verbOf = (list: string, key: string) =>
      LISTS[list]!.find(([keys]) => keysOf(keys).includes(key))?.[2];
    for (const list of ['queue', 'tickets']) expect(verbOf(list, 'b')).toBe('mark');
    for (const list of Object.keys(LISTS)) expect(verbOf(list, 'space')).toBe('panel');
  });
});

describe('the `?` panel (#437)', () => {
  const panel = (list: string) =>
    Object.fromEntries(panelGroups(LISTS[list]!).map((g) => [g.title, g.keys.map(([k]) => k)]));

  it('groups a list by the verb table: Move, Act on the row, Select, Filter', () => {
    const marked = chordFor('work.start') ?? 'mod+enter';
    expect(panel('queue')).toEqual({
      Move: ['j k'],
      'Act on the row': ['enter', 's', 'v shift+v', 'o', 'm', 'c'],
      Select: ['b', marked],
      Filter: ['/'],
    });
    expect(panel('tickets')).toEqual({
      Move: ['j k'],
      'Act on the row': ['enter', 's shift+s', 'm', 'c', 'o'],
      Select: [marked, 'x', 'b'],
      Filter: ['/', '1 2 3', 'f then s', 'f then v'],
    });
    expect(Object.keys(panel('reviews'))).toEqual(['Move', 'Act on the row', 'Filter']);
  });
});

describe('page key panels (#876)', () => {
  it('Home lists Stop, Open terminal and Next waiting', () => {
    const labels = [...homeKeys(), ...pageGlobals(true)].map(([, label]) => label);
    expect(labels).toEqual(expect.arrayContaining(['Stop session', 'Open terminal', 'Next waiting']));
  });

  it('the session page lists only the keys its state has', () => {
    const off = {
      panes: false,
      terminal: true,
      session: true,
      reply: true,
      toShip: false,
      shippable: false,
      plain: false,
      steering: false,
      review: false,
      failed: false,
      droppable: false,
    };
    const labels = (s: typeof off): string[] => sessionKeys(s).map(([, label]) => label);
    expect(labels(off)).not.toContain('Comment on line');
    expect(labels(off)).toEqual(expect.arrayContaining(['New work', 'Undo, or cancel the merge']));
    expect(labels(off)).not.toContain('Split');
    expect(labels({ ...off, panes: true, reply: false })).toEqual(
      expect.arrayContaining(['Split', 'Close pane']),
    );
    expect(labels({ ...off, reply: false })).not.toContain('Send, in the reply field');
    expect(labels({ ...off, review: true })).toContain('Comment on line');
    expect(labels({ ...off, steering: true })).toContain('Redirect, in the steer field');
  });
});
