import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { allPanes } from '$lib/layout';
import { GLOBAL, layout, projects, sessions, ui, work } from '$lib/stores';

import {
  flushJump,
  JUMP_CAP,
  Jumplist,
  jumplist,
  navStep,
  noteFocus,
  pageLoc,
  SETTLE_MS,
  toggleNow,
} from './jumplist';
import { currentTab, focusedPane, focusPaneById, openTabPage, pageTab } from './nav';

const loc = (n: number) => ({ project: 'p', tab: 't', pane: `pane${n}` });
const view = (v: 'now' | 'reviews') => ({ project: GLOBAL, tab: v, pane: v });

describe('Jumplist', () => {
  it('walks back and forward, and a new jump drops the forward entries', () => {
    const j = new Jumplist();
    j.record(loc(1));
    j.record(loc(2));
    expect(j.record(loc(2))).toBe(false);
    j.record(loc(3));
    expect(j.step(-1)).toEqual(loc(2));
    expect(j.step(-1)).toEqual(loc(1));
    expect(j.step(-1)).toBeNull();
    expect(j.step(1)).toEqual(loc(2));
    expect(j.record(loc(2))).toBe(false);
    j.record(loc(4));
    expect(j.list).toEqual([loc(1), loc(2), loc(4)]);
    expect(j.step(1)).toBeNull();
  });

  it('keeps the last 100 places', () => {
    const j = new Jumplist();
    for (let i = 0; i < JUMP_CAP + 5; i += 1) j.record(loc(i));
    expect(j.list).toHaveLength(JUMP_CAP);
    expect(j.list[0]).toEqual(loc(5));
    expect(j.at).toBe(JUMP_CAP - 1);
  });

  it('records a place once focus rests on it, skipping stopovers, and flushes before a jump', () => {
    vi.useFakeTimers();
    try {
      const before = jumplist.list.length;
      noteFocus(loc(1));
      vi.advanceTimersByTime(SETTLE_MS);
      noteFocus(loc(2));
      noteFocus(loc(3));
      vi.advanceTimersByTime(SETTLE_MS);
      noteFocus(loc(4));
      flushJump();
      expect(jumplist.list.slice(before)).toEqual([loc(1), loc(3), loc(4)]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the cursor in place when no live place exists that way', () => {
    jumplist.list = [loc(1), loc(2), loc(3)];
    jumplist.at = 1;
    navStep(1);
    expect(jumplist.at).toBe(1);
    navStep(-1);
    expect(jumplist.at).toBe(1);
  });

  it('a global view is its tab in the GLOBAL layout, and back opens it', () => {
    const j = new Jumplist();
    const now = view('now');
    j.record(now);
    expect(j.record(view('now'))).toBe(false);
    j.record(loc(1));
    expect(j.step(-1)).toEqual(now);

    ui.view = 'overview';
    jumplist.list = [view('reviews'), loc(1)];
    jumplist.at = 1;
    navStep(-1);
    expect([ui.view, jumplist.at]).toEqual(['reviews', 0]);
    ui.view = 'overview';
  });

  it('loads pre-#270 view entries as GLOBAL places', async () => {
    localStorage.setItem(
      'kelta.jumplist.v1',
      JSON.stringify({ list: [{ project: 'shop', tab: '', pane: '', view: 'now' }, loc(1)], at: 1 }),
    );
    vi.resetModules();
    const fresh = await import('./jumplist');
    expect(fresh.jumplist.list).toEqual([view('now'), loc(1)]);
    localStorage.removeItem('kelta.jumplist.v1');
  });
});

describe('stops that are pages', () => {
  beforeEach(async () => {
    setTransport(createMockTransport().transport);
    layout.byProject = {};
    ui.view = 'overview';
    ui.page = null;
    ui.settings = null;
    await Promise.all([projects.load(), sessions.load(), work.load()]);
    await layout.ensure('shop');
  });

  it('back opens the page of an old project stop, and skips a stop whose pane is gone', () => {
    const tab = currentTab('shop')!;
    const pane = allPanes(tab.root)[0]!;
    jumplist.list = [
      { project: 'shop', tab: tab.id, pane: pane.id },
      { project: 'shop', tab: tab.id, pane: 'gone' },
      view('now'),
    ];
    jumplist.at = 2;
    expect(navStep(-1)).toBe(true);
    expect(jumplist.at).toBe(0);
    expect(ui.view).toBe('overview');
    expect(ui.page).not.toBeNull();
    expect(projects.activeId).toBe('shop');
  });

  it('a page is recorded as a pane only while its panes are on screen', () => {
    openTabPage('shop', 'shop-t1');
    ui.pagePanes = false;
    expect(pageLoc(ui.page!.id, pageTab()).tab).toBe(`page:${ui.page!.id}`);
    ui.pagePanes = true;
    expect(pageLoc(ui.page!.id, pageTab()).tab).toBe('shop-t1');
    ui.pagePanes = false;
  });

  it('a page stop is dead when its row is gone', () => {
    jumplist.list = [
      { project: GLOBAL, tab: 'page:nope', pane: 'nope' },
      { project: GLOBAL, tab: 'page:0199a6b2-0000-7000-8000-000000000001', pane: 'x' },
      view('now'),
    ];
    jumplist.at = 2;
    expect(navStep(-1)).toBe(true);
    expect(ui.page?.id).toBe('0199a6b2-0000-7000-8000-000000000001');
    expect(navStep(-1)).toBe(false);
    expect(jumplist.at).toBe(1);
  });
});

describe('toggleNow (#415)', () => {
  beforeEach(async () => {
    setTransport(createMockTransport().transport);
    layout.byProject = {};
    ui.view = 'overview';
    ui.settings = null;
    await Promise.all([projects.load(), sessions.load(), work.load()]);
    await layout.ensure('shop');
  });

  it('opens the Queue, and on the Queue goes back to the pane focused before', () => {
    const tab = currentTab('shop')!;
    const pane = allPanes(tab.root).at(-1)!;
    focusPaneById('shop', tab.id, pane.id);
    const here = { project: 'shop', tab: tab.id, pane: pane.id };
    jumplist.list = [];
    jumplist.at = -1;
    noteFocus(here);
    toggleNow();
    expect(ui.view).toBe('now');
    noteFocus(view('now'));
    toggleNow();
    expect(ui.view).toBe('overview');
    expect(projects.activeId).toBe('shop');
    expect(focusedPane('shop')?.id).toBe(pane.id);
    expect(jumplist.list).toEqual([here, view('now')]);
  });

  it('opens the Queue under Settings instead of leaving it', () => {
    ui.view = 'now';
    ui.settings = { section: null };
    toggleNow();
    expect([ui.view, ui.settings]).toEqual(['now', null]);
  });
});
