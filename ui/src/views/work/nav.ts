import { t } from '$lib/i18n/index.svelte';
import type {
  Layout,
  PaneContent,
  PaneId,
  Placement,
  ProjectId,
  ReviewKind,
  SessionInfo,
  WorkItem,
  WorkItemId,
} from '$lib/gen';
import { workResume } from '$lib/ipc/commands';
import {
  activateTab,
  allPanes,
  contentEquals,
  findContent,
  findPane,
  focusPane,
  pane as makePane,
  replacePaneContent,
  splitPane,
  updateTab,
} from '$lib/layout';
import { GLOBAL, layout, projects, toasts, ui, work, type GlobalView } from '$lib/stores';

import { detached } from '../../shell/detached';
import { openTabPage, pageTab, wakeProject } from '../../shell/nav';
import { isRunRow, openPage, shownRows } from '../home/rows';
import { workTitle } from './live';

export interface OpenOptions {
  placement?: Placement;
  title?: string | null;
  workItemId?: WorkItemId | null;
  match?: (content: PaneContent) => boolean;
  replace?: boolean;
}

export async function openContent(
  projectId: ProjectId,
  content: PaneContent,
  opts: OpenOptions = {},
): Promise<boolean> {
  ui.settings = null;
  if (!detached && pageTab()?.project !== projectId) opts = { placement: 'new_tab', ...opts };
  try {
    await layout.ensure(projectId);
  } catch {
    return false;
  }
  const current = layout.get(projectId);
  if (!current) return false;
  const match = opts.match ?? ((c: PaneContent) => contentEquals(c, content));
  const hit = findContent(current, match);
  if (hit) {
    layout.update(projectId, (l) => {
      const shown = opts.replace
        ? updateTab(l, hit.tabId, (t) => ({ ...t, root: replacePaneContent(t.root, hit.paneId, content) }))
        : l;
      return activateTab(focusPane(shown, hit.tabId, hit.paneId), hit.tabId);
    });
    openTabPage(projectId, hit.tabId, true);
    return true;
  }
  const at = layout.open(projectId, {
    content,
    placement: opts.placement ?? 'split_right',
    focus: true,
    tab_title: opts.title ?? null,
    work_item_id: opts.workItemId ?? null,
  });
  if (at) openTabPage(projectId, at.tabId, true);
  return true;
}

export async function openFrom(
  projectId: ProjectId,
  itemProjects: readonly ProjectId[],
  content: PaneContent,
): Promise<boolean> {
  const target = projectId === GLOBAL ? (itemProjects[0] ?? projects.activeId) : projectId;
  return target ? openContent(target, content) : false;
}

const ALL = { kind: 'all' } as const;
export const GLOBAL_VIEWS: readonly GlobalView[] = ['tickets', 'now', 'reviews', 'overview'];
type TicketsContent = Extract<PaneContent, { kind: 'tickets' }>;
type TicketsState = Partial<Omit<TicketsContent, 'kind' | 'scope' | 'mode'>>;

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function legacy<T>(key: string): T | null {
  try {
    return JSON.parse(stored(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

const ticketsContent = (s: TicketsState | null): PaneContent => ({
  kind: 'tickets',
  scope: ALL,
  view_id: null,
  who: 'mine',
  ...s,
  mode: 'list',
});

const reviewsContent = (tab: ReviewKind | null): PaneContent => ({ kind: 'reviews', scope: ALL, tab });

function seedContent(view: GlobalView, fresh: boolean): PaneContent {
  if (view === 'overview') return { kind: 'overview' };
  if (view === 'now') return { kind: 'inbox' };
  if (view === 'reviews')
    return reviewsContent(fresh ? (legacy<{ tab?: ReviewKind }>('kelta.view.reviews')?.tab ?? null) : null);
  return ticketsContent(fresh ? legacy<TicketsState>('kelta.view.tickets') : null);
}

export function globalContent(view: GlobalView): PaneContent {
  const global = layout.get(GLOBAL);
  const root = global?.tabs.find((t) => t.id === view)?.root;
  return root?.type === 'pane' ? root.content : seedContent(view, (global?.rev ?? 0) === 0);
}

export function seedGlobalLayout(l: Layout): Layout {
  const missing = GLOBAL_VIEWS.filter((v) => !l.tabs.some((t) => t.id === v));
  if (missing.length === 0) return l;
  const tabs = missing.map((v) => ({
    id: v,
    title: v,
    work_item_id: null,
    root: makePane(seedContent(v, l.rev === 0), v),
    focused_pane: v,
    zoomed_pane: null,
    detached: false,
  }));
  const place = stored('kelta.place');
  const active =
    l.rev === 0 ? (GLOBAL_VIEWS.includes(place as GlobalView) ? place : 'overview') : l.active_tab;
  return { ...l, tabs: [...l.tabs, ...tabs], active_tab: active };
}

export async function loadGlobalLayout(): Promise<Layout | null> {
  await layout.ensure(GLOBAL);
  return layout.update(GLOBAL, seedGlobalLayout);
}

export function persistPaneContent(projectId: ProjectId, paneId: PaneId, patch: object): void {
  const current = layout.get(projectId);
  if (!current || !current.tabs.some((t) => findPane(t.root, paneId))) return;
  layout.update(projectId, (l) => ({
    ...l,
    tabs: l.tabs.map((t) => {
      const stored = findPane(t.root, paneId)?.pane.content;
      return stored
        ? { ...t, root: replacePaneContent(t.root, paneId, { ...stored, ...patch } as PaneContent) }
        : t;
    }),
  }));
}

export async function openFromNow(
  projectId: ProjectId,
  content: PaneContent,
  opts: OpenOptions = {},
): Promise<void> {
  await openContent(projectId, content, { placement: 'new_tab', ...opts });
}

export function openReview(
  projectId: ProjectId,
  content: Extract<PaneContent, { kind: 'review_detail' }>,
): Promise<void> {
  return openFromNow(projectId, content, {
    title: 'Pull requests',
    match: (c) => c.kind === 'review_detail',
    replace: true,
  });
}

async function pageOfWork(item: WorkItem): Promise<boolean> {
  await layout.ensure(item.project_id);
  const tab = layout.get(item.project_id)?.tabs.find((t) => t.work_item_id === item.id);
  if (tab && openTabPage(item.project_id, tab.id)) return true;
  wakeProject(item.project_id);
  const row = shownRows().find((r) => r.item?.id === item.id && !isRunRow(r));
  if (!row) return false;
  openPage(row);
  return true;
}

export async function showWork(item: WorkItem): Promise<void> {
  try {
    if (await pageOfWork(item)) return;
  } catch {}
  openPage({
    id: item.id,
    key: item.ticket?.key ?? null,
    title: workTitle(item),
    session: null,
    item,
    run: null,
  });
}

export async function goToWork(item: WorkItem): Promise<boolean> {
  try {
    if (await pageOfWork(item)) return true;
    const resumed = await workResume({ id: item.id });
    work.upsert(resumed);
    await showWork(resumed);
    return false;
  } catch (err) {
    toasts.error(err, t('Open work item'));
    return false;
  }
}

export function showZoomedInWorkTab(item: WorkItem, session: SessionInfo): void {
  const pid = item.project_id;
  const tab = layout.get(pid)?.tabs.find((t) => t.work_item_id === item.id);
  const content: PaneContent = { kind: 'terminal', session_id: session.id };
  if (!tab) {
    const at = layout.open(pid, {
      content,
      placement: 'new_tab',
      focus: true,
      tab_title: 'diff',
      work_item_id: item.id,
    });
    if (at) openTabPage(pid, at.tabId, true);
    return;
  }
  const node = makePane(content);
  const from = tab.focused_pane ?? allPanes(tab.root)[0]?.id;
  if (!from) return;
  layout.update(pid, (l) =>
    activateTab(
      updateTab(l, tab.id, (t) => ({
        ...t,
        root: splitPane(t.root, from, 'column', node),
        focused_pane: node.id,
        zoomed_pane: node.id,
      })),
      tab.id,
    ),
  );
  openTabPage(pid, tab.id, true);
}
