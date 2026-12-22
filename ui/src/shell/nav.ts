import { tick } from 'svelte';

import { t, tn } from '$lib/i18n/index.svelte';
import type {
  Layout,
  OpenPaneRequest,
  PaneId,
  ProjectId,
  ProjectInfo,
  SessionId,
  SessionInfo,
  SplitDir,
  Tab,
  TabId,
  ToolInfo,
  UiEvent,
} from '$lib/gen';
import { sessionSpawn, windowDetach, workCheckPrs } from '$lib/ipc/commands';
import {
  activateTab,
  activeTab,
  allPanes,
  closePaneInLayout,
  closeTab,
  detachPane,
  findPane,
  findSession,
  focusPane,
  findTab,
  layoutSessions,
  neighbor,
  pane as makePane,
  paneSession,
  setDetached,
  splitPane,
  toggleZoom,
  updateTab,
  type Direction,
  type PaneNode,
} from '$lib/layout';
import {
  bootstrap,
  layout,
  projects,
  sessions,
  settings,
  toasts,
  tools,
  ui,
  work,
  workflowRuns,
  type GlobalView,
} from '$lib/stores';
import { terminalPool, type TerminalView } from '$lib/terminal';

import {
  openPage,
  openRow,
  pageOfTab,
  rowOfPage,
  tabOfRow,
  tabOfSession,
  type BaseRow,
  type HomeRow,
} from '../views/home/rows';
import { keyed, sessionWorkTitle } from '../views/work/live';

import { columnRows } from './column.svelte';
import { confirms, prompts } from './confirm.svelte';
import { detached } from './detached';
import { drawnTree } from './geometry';

export function railProjects(): ProjectInfo[] {
  const open = projects.list.filter((p) => p.open);
  return [...open.filter((p) => !p.builtin), ...open.filter((p) => p.builtin)];
}

export function railToolsOf(): ProjectId {
  return projects.activeId ?? 'home';
}

export function railTools(): ToolInfo[] {
  return tools.list(railToolsOf());
}

export async function renameSession(s: SessionInfo): Promise<void> {
  const name = await prompts.ask({ title: t('Rename session'), label: t('Name'), value: s.name });
  if (name && name.trim() && name !== s.name) {
    await sessions.rename(s.id, name.trim()).catch((err: unknown) => toasts.error(err, t('Rename failed')));
  }
}

export async function restartSession(s: SessionInfo): Promise<void> {
  if (s.lifecycle === 'live') {
    const answer = await confirms.ask({
      title: t('Restart “{name}”?', { name: s.name }),
      body: t('The process is still running. Restarting kills it and starts it again.'),
      actions: [{ id: 'restart', label: t('Restart'), variant: 'danger' }],
    });
    if (answer !== 'restart') return;
  }
  const view = terminalPool.get<TerminalView>(s.id);
  if (view?.onRequest) return view.onRequest('restart');
  await sessions.restart(s.id).catch((err: unknown) => toasts.error(err, t('Restarting the session failed')));
}

export function rowLabel(tab: Tab): string {
  const item = workItemOfTab(tab);
  const claude = item ? claudeOfTab(tab) : null;
  const key = item?.ticket?.key;
  if (item && claude) return key ? keyed(key, sessionWorkTitle(claude)) : sessionWorkTitle(claude);
  const title = t(tab.title);
  return key && !tab.title.startsWith(key) ? `${key} ${title}` : title;
}

export function visibleSessions(projectId: ProjectId): SessionId[] {
  const l = layout.get(projectId);
  const tab = l ? activeTab(l) : null;
  if (!tab) return [];
  return allPanes(tab.root)
    .map((p) => paneSession(p))
    .filter((s): s is SessionId => s !== null);
}

export function pageRow(): BaseRow | null {
  if (detached || ui.view !== 'overview' || !ui.page || ui.settings) return null;
  return rowOfPage(ui.page.id);
}

export function pageTab(): { project: ProjectId; tab: Tab } | null {
  const r = pageRow();
  return r ? tabOfRow(r) : null;
}

export const panesOnScreen = (): boolean =>
  detached !== null || (ui.pagePanes && !ui.settings && ui.view === 'overview');

export function showPagePanes(): void {
  if (pageTab()) ui.pageTerm = true;
}

export function wakeProject(id: ProjectId): void {
  if (projects.byId(id)?.open === false)
    projects.activate(id).catch((err: unknown) => toasts.error(err, t('Switching project failed')));
}

export function openTabPage(project: ProjectId, tabId: TabId, panes = false): boolean {
  wakeProject(project);
  const row = pageOfTab(project, tabId);
  if (!row) return false;
  openPage(row, panes);
  return true;
}

export async function activateProject(id: ProjectId, panes = false): Promise<void> {
  const target = projects.byId(id);
  if (!target) return;
  ui.settings = null;
  if (typeof performance !== 'undefined') performance.mark('kelta.switch.start');
  terminalPool.protect(visibleSessions(id));
  const pending = projects.activate(id);
  const loaded = layout.get(id) ?? (await layout.ensure(id).catch(() => null));
  const tab = loaded ? activeTab(loaded) : null;
  if (!tab || !openTabPage(id, tab.id, panes)) {
    ui.page = null;
    ui.view = 'overview';
    ui.follow = id;
  }
  pending.catch((err: unknown) => toasts.error(err, t('Switching project failed')));
  if (typeof performance !== 'undefined') {
    queueMicrotask(() => {
      try {
        performance.measure('kelta.project_switch', 'kelta.switch.start');
      } catch {}
    });
  }
  await pending.catch(() => {});
}

export async function openColumnRow(r: HomeRow): Promise<void> {
  const head = (r.launcher && columnRows().find((x) => x.id === r.launcher)) || r;
  if (head.terminal == null) openPage(head);
  else await openRow(head);
}

export function gotoRailRow(n: number): void {
  const r = columnRows()[n - 1];
  if (r) void openColumnRow(r);
}

export function cycleProject(delta: 1 | -1): void {
  const rail = railProjects().filter((p) => (layout.get(p.id)?.tabs.length ?? 0) > 0);
  if (rail.length === 0) return;
  const here = rail.findIndex((p) => p.id === projects.activeId);
  const at = here < 0 ? (delta > 0 ? -1 : 0) : here;
  const next = rail[(at + delta + rail.length) % rail.length];
  if (next) void activateProject(next.id);
}

const TRACKER_VIEWS: readonly GlobalView[] = ['now', 'tickets', 'reviews'];
export const viewHidden = (view: GlobalView): boolean =>
  settings.value() !== null && !settings.trackerViews && TRACKER_VIEWS.includes(view);

export const VIEW_NAMES: Record<GlobalView, string> = {
  get tickets() {
    return t('Tickets');
  },
  get now() {
    return t('Queue');
  },
  get reviews() {
    return t('Pull requests');
  },
  get overview() {
    return t('Home');
  },
};

export function openView(view: GlobalView, select?: string): void {
  ui.page = null;
  ui.follow = null;
  ui.pageTerm = false;
  ui.select = select ? { view, key: select } : null;
  ui.settings = null;
  ui.view = view;
  if (view === 'now') workCheckPrs({}).catch((err) => console.warn('[kelta] work PR check failed', err));
}

function here(): ProjectId | null {
  return detached?.project_id ?? projects.activeId;
}

export function currentLayout(projectId: ProjectId | null = here()): Layout | null {
  return projectId ? layout.get(projectId) : null;
}

export function currentTab(projectId: ProjectId | null = here()): Tab | null {
  const l = currentLayout(projectId);
  if (!l) return null;
  return detached?.project_id === projectId ? findTab(l, detached.tab_id) : activeTab(l);
}

export function viewKey(): string | null {
  return ui.view === 'overview' && ui.page ? `overview/${ui.page.id}` : ui.view;
}

const drawnRoot = (tab: Tab) =>
  detached ? tab.root : drawnTree(tab.root, (p) => p.content.kind === 'work_item').root;

export function focusedPane(projectId: ProjectId | null = here()): PaneNode | null {
  const tab = currentTab(projectId);
  const root = tab && drawnRoot(tab);
  if (!root) return null;
  const hit = tab.focused_pane ? findPane(root, tab.focused_pane) : null;
  return hit?.pane ?? allPanes(root)[0] ?? null;
}

export function focusedSessionId(projectId: ProjectId | null = here()): SessionId | null {
  const p = focusedPane(projectId);
  return p ? paneSession(p) : null;
}

export function focusedSession(projectId: ProjectId | null = here()): SessionInfo | null {
  const id = focusedSessionId(projectId);
  return id ? sessions.get(id) : null;
}

export function focusPaneById(projectId: ProjectId, tabId: TabId, paneId: PaneId): void {
  const l = layout.get(projectId);
  const tab = l?.tabs.find((t) => t.id === tabId);
  if (tab && tab.focused_pane === paneId && l?.active_tab === tabId) return;
  layout.update(projectId, (cur) => focusPane(cur, tabId, paneId));
}

export function focusDirection(direction: Direction): void {
  if (!panesOnScreen()) return;
  const projectId = here();
  const tab = currentTab();
  const from = focusedPane();
  if (!projectId || !tab || !from) return;
  const target = neighbor(drawnRoot(tab)!, from.id, direction);
  if (target) focusPaneById(projectId, tab.id, target);
}

export async function revealSession(sessionId: SessionId): Promise<boolean> {
  const s = sessions.get(sessionId);
  if (!s) return false;
  const projectId = s.project_id;
  if (!projects.byId(projectId)) return false;
  try {
    await layout.ensure(projectId);
  } catch (err) {
    toasts.error(err, t('Loading the layout failed'));
    return false;
  }
  const l = layout.get(projectId);
  const loc = l ? findSession(l, sessionId) : null;
  if (loc && l && findTab(l, loc.tabId)?.detached) {
    await windowDetach({ project_id: projectId, tab_id: loc.tabId }).catch((err: unknown) =>
      toasts.error(err, t('Opening the window failed')),
    );
    return true;
  }
  return showSession(s, loc?.tabId ?? null, loc?.paneId ?? null);
}

function showSession(s: SessionInfo, tabId: TabId | null, paneId: PaneId | null): boolean {
  const projectId = s.project_id;
  let at = tabId;
  let focus = paneId;
  if (!at) {
    const placed = layout.open(projectId, {
      content: { kind: 'terminal', session_id: s.id },
      placement: 'new_tab',
      focus: true,
      tab_title: s.name,
      work_item_id: s.work_item_id,
    });
    at = placed?.tabId ?? null;
    focus = placed?.paneId ?? null;
  }
  if (!at) return false;
  if (focus) layout.update(projectId, (cur) => focusPane(cur, at, focus));
  terminalPool.protect([s.id]);
  return openTabPage(projectId, at, true);
}

export async function openRowPage(r: HomeRow | BaseRow, panes = false): Promise<void> {
  const s = r.session && !(r.run && r.id === r.run.run_id) ? r.session : null;
  if (s && !tabOfSession(s) && (await revealSession(s.id))) return;
  if (s && tabOfSession(s)) {
    const at = tabOfRow(r);
    const l = at ? layout.get(at.project) : null;
    const loc = l ? findSession(l, s.id) : null;
    if (at?.tab.detached)
      await windowDetach({ project_id: at.project, tab_id: at.tab.id }).catch((err: unknown) =>
        toasts.error(err, t('Opening the window failed')),
      );
    else if (at && loc && (panes || r.terminal != null))
      layout.update(at.project, (cur) => focusPane(cur, at.tab.id, loc.paneId));
  }
  openPage(r, panes || r.terminal != null);
}

export async function openNotification(
  ev: Pick<Extract<UiEvent, { type: 'notification.clicked' }>, 'project_id' | 'session_id' | 'run_id'>,
): Promise<void> {
  await bootstrap();
  if (ev.run_id) {
    const id = ev.run_id;
    if (!workflowRuns.list.some((r) => r.run_id === id)) await workflowRuns.load();
    return openView('overview', id);
  }
  if (ev.session_id && (await revealSession(ev.session_id))) return;
  if (ev.project_id) await activateProject(ev.project_id);
}

export async function openContent(
  projectId: ProjectId,
  request: Omit<OpenPaneRequest, 'focus' | 'tab_title' | 'work_item_id'> &
    Partial<Pick<OpenPaneRequest, 'focus' | 'tab_title' | 'work_item_id'>>,
): Promise<void> {
  await layout.ensure(projectId);
  const req = { focus: true, tab_title: null, work_item_id: null, ...request };
  layout.open(projectId, req);
  if (req.focus) await activateProject(projectId, true);
}

async function showPanes(): Promise<boolean> {
  if (panesOnScreen()) return true;
  if (!pageTab()) return false;
  ui.pageTerm = true;
  await tick();
  return panesOnScreen();
}

export async function splitFocused(dir: SplitDir): Promise<void> {
  if (!(await showPanes())) return;
  const projectId = here();
  const tab = currentTab();
  const from = focusedPane();
  if (!projectId || !tab || !from) return;
  const session = focusedSession();
  const project = projects.byId(projectId);
  try {
    const created = await sessionSpawn({
      req: {
        id: null,
        project_id: projectId,
        kind: { type: 'shell' },
        name: null,
        program: null,
        args: [],
        cwd: session?.cwd ?? project?.repos[0]?.path ?? null,
        env: {},
        cols: session?.cols ?? 120,
        rows: session?.rows ?? 40,
        work_item_id: session?.work_item_id ?? null,
        restore: { kind: 'shell_in_cwd' },
        close_on_exit: 'never',
        template_id: null,
      },
    });
    sessions.upsert(created);
    const node = makePane({ kind: 'terminal', session_id: created.id });
    layout.update(projectId, (l) =>
      updateTab(l, tab.id, (t) => ({
        ...t,
        root: splitPane(t.root, from.id, dir, node),
        focused_pane: node.id,
      })),
    );
  } catch (err) {
    toasts.error(err, t('Splitting the pane failed'));
  }
}

export function toggleZoomFocused(): void {
  if (!panesOnScreen()) return;
  const projectId = here();
  const tab = currentTab();
  const p = focusedPane();
  if (!projectId || !tab || !p) return;
  layout.update(projectId, (l) => toggleZoom(l, tab.id, p.id));
}

export function closePaneById(projectId: ProjectId, tabId: TabId, paneId: PaneId): void {
  layout.update(projectId, (l) => closePaneInLayout(l, tabId, paneId));
}

export async function requestClosePane(projectId: ProjectId, tabId: TabId, paneId: PaneId): Promise<void> {
  const tab = layout.get(projectId)?.tabs.find((t) => t.id === tabId);
  const node = tab ? findPane(tab.root, paneId)?.pane : null;
  const sid = node ? paneSession(node) : null;
  const session = sid ? sessions.get(sid) : null;
  if (session?.lifecycle === 'live') {
    const answer = await confirms.ask({
      title: t('Close “{name}”?', { name: session.name }),
      body: t(
        'The process is still running. It can keep running in the background (listed on Home) or be killed with the pane.',
      ),
      actions: [
        { id: 'background', label: t('Move to background') },
        { id: 'kill', label: t('Kill process'), variant: 'danger' },
      ],
    });
    if (answer === null) return;
    if (answer === 'kill') return closePaneAndStop(projectId, tabId, paneId);
  }
  return session && session.lifecycle !== 'live'
    ? closePaneAndStop(projectId, tabId, paneId)
    : closePaneById(projectId, tabId, paneId);
}

export async function closeFocusedPane(): Promise<void> {
  if (ui.settings) {
    ui.settings = null;
    return;
  }
  if (!panesOnScreen()) return;
  const projectId = here();
  const tab = currentTab();
  const p = focusedPane();
  if (projectId && tab && p) await requestClosePane(projectId, tab.id, p.id);
}

export async function closePaneAndStop(
  projectId: ProjectId,
  tabId: TabId,
  paneId: PaneId,
  force = false,
): Promise<void> {
  const l = layout.get(projectId);
  const tab = l?.tabs.find((t) => t.id === tabId);
  const node = tab ? findPane(tab.root, paneId)?.pane : null;
  const sid = node ? paneSession(node) : null;
  closePaneById(projectId, tabId, paneId);
  if (sid)
    await sessions
      .kill(sid, force)
      .catch((err: unknown) => toasts.error(err, t('Stopping the session failed')));
}

async function openTabWindow(projectId: ProjectId, tabId: TabId): Promise<void> {
  const l = layout.get(projectId);
  const tab = l ? findTab(l, tabId) : null;
  for (const p of tab ? allPanes(tab.root) : []) {
    const sid = paneSession(p);
    if (sid) terminalPool.release(sid);
  }
  await layout.flush(projectId);
  await windowDetach({ project_id: projectId, tab_id: tabId }).catch((err: unknown) =>
    toasts.error(err, t('Opening the window failed')),
  );
}

export async function detachPaneToWindow(projectId: ProjectId, tabId: TabId, paneId: PaneId): Promise<void> {
  let target: TabId | null = null;
  const shown = isPageTab(projectId, tabId);
  layout.update(projectId, (l) => {
    const r = detachPane(l, { tabId, paneId });
    target = r.tabId;
    return shown && r.tabId === tabId ? activateTab(r.layout, tabId) : r.layout;
  });
  if (target) await openTabWindow(projectId, target);
}

const isPageTab = (projectId: ProjectId, tabId: TabId): boolean => {
  const at = pageTab();
  return at?.project === projectId && at.tab.id === tabId;
};

export async function detachTab(projectId: ProjectId, tabId: TabId): Promise<void> {
  const shown = isPageTab(projectId, tabId);
  layout.update(projectId, (l) => setDetached(l, tabId, true));
  if (shown) layout.update(projectId, (l) => activateTab(l, tabId));
  await openTabWindow(projectId, tabId);
}

export async function attachTab(projectId: ProjectId, tabId: TabId): Promise<void> {
  layout.update(projectId, (l) => setDetached(l, tabId, false));
  await layout.flush(projectId);
}

export async function toggleFocusedPaneWindow(): Promise<void> {
  if (detached) return attachTab(detached.project_id, detached.tab_id);
  if (!panesOnScreen()) return;
  const projectId = here();
  const tab = currentTab();
  const p = focusedPane();
  if (projectId && tab && p) await detachPaneToWindow(projectId, tab.id, p.id);
}

export function cycleTab(delta: 1 | -1): void {
  const rows = columnRows().filter((r) => !r.launcher);
  if (rows.length === 0) return;
  const current = ui.pageRow ?? pageRow()?.id;
  const at = current ? rows.findIndex((r) => r.id === current) : -1;
  const next = rows[((at < 0 ? (delta > 0 ? -1 : 0) : at) + delta + rows.length) % rows.length];
  if (!next) return;
  if (tabOfRow(next)?.tab.detached) openPage(next, next.terminal != null);
  else void openColumnRow(next);
}

export function selectTab(projectId: ProjectId, tabId: TabId): void {
  layout.update(projectId, (l) => activateTab(l, tabId));
}

export function liveSessionsOfTab(tab: Tab): SessionInfo[] {
  return allPanes(tab.root)
    .map((p) => paneSession(p))
    .filter((s): s is SessionId => s !== null)
    .map((s) => sessions.get(s))
    .filter((s): s is SessionInfo => s !== null && s.lifecycle === 'live');
}

export function claudeOfTab(tab: Tab): SessionInfo | null {
  return (
    allPanes(tab.root)
      .map((p) => paneSession(p))
      .filter((s): s is SessionId => s !== null)
      .map((s) => sessions.get(s))
      .find((s) => s?.kind.type === 'claude') ?? null
  );
}

export function hasInfo(tab: Tab): boolean {
  return !!tab.work_item_id || claudeOfTab(tab) !== null;
}

export async function requestCloseTab(projectId: ProjectId, tabId: TabId): Promise<void> {
  const l = layout.get(projectId);
  const tab = l?.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  const live = liveSessionsOfTab(tab);
  let stop = false;
  if (live.length > 0) {
    const answer = await confirms.ask({
      title: t('Close “{name}”?', { name: tab.title }),
      body: tn(
        '{n} session is still running. They can keep running in the background (listed on Home) or be stopped with the tab.',
        '{n} sessions are still running. They can keep running in the background (listed on Home) or be stopped with the tab.',
        live.length,
      ),
      details: live.map((s) => s.name),
      actions: [
        { id: 'keep', label: t('Close tab, keep sessions'), variant: 'primary' },
        { id: 'stop', label: t('Close and stop sessions'), variant: 'danger' },
      ],
    });
    if (answer === null) return;
    stop = answer === 'stop';
  }
  const sids = layoutSessionsOfTab(tab);
  const doomed = stop
    ? sids
    : sids.filter((sid) => {
        const s = sessions.get(sid);
        return s !== null && s.lifecycle !== 'live';
      });
  layout.update(projectId, (cur) => closeTab(cur, tabId));
  if (doomed.length > 0) await layout.flush(projectId);
  await Promise.all(
    doomed.map((sid) =>
      sessions.kill(sid).catch((err: unknown) => toasts.error(err, t('Stopping the session failed'))),
    ),
  );
}

export function layoutSessionsOfTab(tab: Tab): SessionId[] {
  return layoutSessions({ project_id: '', tabs: [tab], active_tab: tab.id, rev: 0 });
}

export function workItemOfTab(tab: Tab) {
  return tab.work_item_id ? work.get(tab.work_item_id) : null;
}
