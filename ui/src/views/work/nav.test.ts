import { afterEach, describe, expect, it } from 'vitest';

import type { Layout } from '$lib/gen';
import { GLOBAL } from '$lib/stores';

import { seedGlobalLayout } from './nav';

const empty = (rev: number, active: string | null = null): Layout => ({
  project_id: GLOBAL,
  tabs: [],
  active_tab: active,
  rev,
});

describe('seedGlobalLayout (#270)', () => {
  afterEach(() => localStorage.clear());

  it('seeds a never-saved layout from the pre-#270 storage: views state and place', () => {
    localStorage.setItem('kelta.view.tickets', JSON.stringify({ who: 'anyone', mode: 'board' }));
    localStorage.setItem('kelta.view.reviews', JSON.stringify({ tab: 'team' }));
    localStorage.setItem('kelta.place', 'reviews');
    const l = seedGlobalLayout(empty(0));
    expect(
      l.tabs.map((t) => [
        t.id,
        t.root.type === 'pane' && t.root.id,
        t.root.type === 'pane' && t.root.content,
      ]),
    ).toEqual([
      [
        'tickets',
        'tickets',
        { kind: 'tickets', scope: { kind: 'all' }, view_id: null, who: 'anyone', mode: 'list' },
      ],
      ['now', 'now', { kind: 'inbox' }],
      ['reviews', 'reviews', { kind: 'reviews', scope: { kind: 'all' }, tab: 'team' }],
      ['workflows', 'workflows', { kind: 'workflow_board', workflow: null }],
      ['overview', 'overview', { kind: 'overview' }],
    ]);
    expect(l.active_tab).toBe('reviews');
    expect(seedGlobalLayout(l)).toBe(l);
  });

  it('a view tab missing from a saved layout is seeded without the pre-#270 storage', () => {
    localStorage.setItem('kelta.view.tickets', JSON.stringify({ who: 'anyone' }));
    localStorage.setItem('kelta.view.reviews', JSON.stringify({ tab: 'team' }));
    const l = seedGlobalLayout(empty(3));
    expect(l.tabs.map((t) => t.root.type === 'pane' && t.root.content)).toEqual([
      { kind: 'tickets', scope: { kind: 'all' }, view_id: null, who: 'mine', mode: 'list' },
      { kind: 'inbox' },
      { kind: 'reviews', scope: { kind: 'all' }, tab: null },
      { kind: 'workflow_board', workflow: null },
      { kind: 'overview' },
    ]);
  });

  it('a saved layout keeps its place; an unknown stored place is none', () => {
    localStorage.setItem('kelta.place', 'reviews');
    expect(seedGlobalLayout(empty(3)).active_tab).toBeNull();
    localStorage.setItem('kelta.place', 'bogus');
    expect(seedGlobalLayout(empty(0)).active_tab).toBe('overview');
  });

  it('a first start opens on Overview; a saved layout keeps none (#573)', () => {
    expect(seedGlobalLayout(empty(0)).active_tab).toBe('overview');
    expect(seedGlobalLayout(empty(3)).active_tab).toBeNull();
  });
});
