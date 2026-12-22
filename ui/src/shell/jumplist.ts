import type { PaneId, ProjectId, TabId } from '$lib/gen';
import { findPane } from '$lib/layout';
import { GLOBAL, layout, projects, ui, type GlobalView } from '$lib/stores';

import { GLOBAL_VIEWS } from '../views/work/nav';

import { openPage, rowOfPage } from '../views/home/rows';

import {
  focusedPane,
  focusPaneById,
  openTabPage,
  openView,
  panesOnScreen,
  showPagePanes,
  viewHidden,
} from './nav';

export interface JumpLoc {
  project: ProjectId;
  tab: TabId;
  pane: PaneId;
}

export const JUMP_CAP = 100;
const KEY = 'kelta.jumplist.v1';

const same = (a: JumpLoc | undefined, b: JumpLoc): boolean =>
  !!a && a.project === b.project && a.tab === b.tab && a.pane === b.pane;

export class Jumplist {
  list: JumpLoc[] = [];
  at = -1;

  record(loc: JumpLoc): boolean {
    if (same(this.list[this.at], loc)) return false;
    this.list = [...this.list.slice(0, this.at + 1), loc].slice(-JUMP_CAP);
    this.at = this.list.length - 1;
    return true;
  }

  step(delta: 1 | -1): JumpLoc | null {
    const to = this.list[this.at + delta];
    if (!to) return null;
    this.at += delta;
    return to;
  }
}

function load(): Jumplist {
  const j = new Jumplist();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { list: JumpLoc[]; at: number } | null;
    if (saved && Array.isArray(saved.list)) {
      j.list = saved.list
        .slice(-JUMP_CAP)
        .map((l: JumpLoc & { view?: string }) =>
          l.view ? { project: GLOBAL, tab: l.view, pane: l.view } : l,
        );
      j.at = Math.min(saved.at, j.list.length - 1);
    }
  } catch {}
  return j;
}

export const jumplist = load();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ list: jumplist.list, at: jumplist.at }));
  } catch {}
}

function recordJump(loc: JumpLoc): void {
  if (jumplist.record(loc)) save();
}

export const SETTLE_MS = 300;
let pending: JumpLoc | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function noteFocus(loc: JumpLoc): void {
  clearTimeout(timer);
  pending = loc;
  timer = setTimeout(flushJump, SETTLE_MS);
}

export function flushJump(): void {
  clearTimeout(timer);
  if (pending) recordJump(pending);
  pending = null;
}

const PAGE_STOP = 'page:';

export function pageLoc(id: string, at: { project: ProjectId; tab: { id: TabId } } | null): JumpLoc {
  const pane = at && panesOnScreen() ? focusedPane(at.project) : null;
  if (at && pane) return { project: at.project, tab: at.tab.id, pane: pane.id };
  return { project: GLOBAL, tab: `${PAGE_STOP}${id}`, pane: `${PAGE_STOP}${id}` };
}

function alive(loc: JumpLoc): boolean {
  if (loc.project === GLOBAL && loc.tab.startsWith(PAGE_STOP))
    return !!rowOfPage(loc.tab.slice(PAGE_STOP.length));
  if (loc.project === GLOBAL)
    return GLOBAL_VIEWS.includes(loc.tab as GlobalView) && !viewHidden(loc.tab as GlobalView);
  const tab = layout.get(loc.project)?.tabs.find((t) => t.id === loc.tab);
  return !!projects.byId(loc.project)?.open && !!tab && !!findPane(tab.root, loc.pane);
}

export function navStep(delta: 1 | -1): boolean {
  flushJump();
  const from = jumplist.at;
  for (let loc = jumplist.step(delta); loc; loc = jumplist.step(delta)) {
    if (!alive(loc)) continue;
    save();
    if (loc.project === GLOBAL && loc.tab.startsWith(PAGE_STOP)) {
      const row = rowOfPage(loc.tab.slice(PAGE_STOP.length));
      if (row) openPage(row);
      return true;
    }
    if (loc.project === GLOBAL) {
      openView(loc.tab as GlobalView);
      return true;
    }
    if (!openTabPage(loc.project, loc.tab)) continue;
    focusPaneById(loc.project, loc.tab, loc.pane);
    showPagePanes();
    return true;
  }
  jumplist.at = from;
  save();
  return false;
}

export function toggleNow(): void {
  if (ui.view === 'now' && !ui.settings) return void navStep(-1);
  flushJump();
  openView('now');
}
