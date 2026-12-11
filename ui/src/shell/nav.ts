import { t, tn } from '$lib/i18n/index.svelte';
import type {
  Layout,
  OpenPaneRequest,
  PaneContent,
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
import { stateOf, type RunState } from '$lib/state';
import { terminalPool, type TerminalView } from '$lib/terminal';

import { keyed, sessionWorkTitle } from '../views/work/live';

import { confirms, prompts } from './confirm.svelte';
import { detached } from './detached';
import { paneIcon, sessionTitle } from './labels';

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

export function tabIcon(tab: Tab): string {
  const p = allPanes(tab.root)[0];
  const id = p ? paneSession(p) : null;
  return p ? paneIcon(p.content, id ? sessions.get(id) : null) : 'square';
}

export function tabTitle(tab: Tab): string {
  const c = liveSessionsOfTab(tab).filter((s) => s.kind.type === 'claude');
  return !tab.work_item_id && c.length === 1 ? sessionTitle(c[0]!) : rowLabel(tab);
}

export function selectRow(project: ProjectId, tabId: TabId): void {
  void activateProject(project);
  selectTab(project, tabId);
}

export function visibleSessions(projectId: ProjectId): SessionId[] {
  const l = layout.get(projectId);
  const tab = l ? activeTab(l) : null;
  if (!tab) return [];
  return allPanes(tab.root)
    .map((p) => paneSession(p))
    .filter((s): s is SessionId => s !== null);
}

export async function activateProject(id: ProjectId): Promise<void> {
  const target = projects.byId(id);
  if (!target) return;
  ui.settings = null;
  ui.page = null;
  const alreadyActive = projects.activeId === id && ui.view === null;
  if (alreadyActive) return;
  if (typeof performance !== 'undefined') performance.mark('kelta.switch.start');
  ui.view = null;
  terminalPool.protect(visibleSessions(id));
  const pending = projects.activate(id);
  void layout.ensure(id).catch(() => {});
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

export function gotoRailRow(n: number): void {
  const r = sidebarRows()[n - 1];
  if (r) selectRow(r.project, r.tab.id);
}

export function openTerminals(): void {
  if (projects.activeId) void activateProject(projects.activeId);
  else gotoRailRow(1);
}

export function cycleProject(delta: 1 | -1): void {
  const rail = railProjects();
  if (rail.length === 0) return;
  const at = ui.view ? (delta > 0 ? -1 : 0) : rail.findIndex((p) => p.id === projects.activeId);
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
  if (ui.view) return ui.view;
  const tab = currentTab();
  return tab ? `${here()}/${tab.id}` : null;
}

export function focusedPane(projectId: ProjectId | null = here()): PaneNode | null {
  const tab = currentTab(projectId);
  if (!tab) return null;
  const id = tab.focused_pane;
  const hit = id ? findPane(tab.root, id) : null;
  return hit?.pane ?? allPanes(tab.root)[0] ?? null;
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
  if (ui.settings) return;
  const projectId = here();
  const tab = currentTab();
  const from = focusedPane();
  if (!projectId || !tab || !from) return;
  const target = neighbor(tab.root, from.id, direction);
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
  void activateProject(projectId);
  if (loc) {
    layout.update(projectId, (cur) => focusPane(cur, loc.tabId, loc.paneId));
  } else {
    layout.open(projectId, {
      content: { kind: 'terminal', session_id: sessionId },
      placement: 'new_tab',
      focus: true,
      tab_title: s.name,
      work_item_id: s.work_item_id,
    });
  }
  return true;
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
  void activateProject(projectId);
  layout.open(projectId, {
    focus: true,
    tab_title: null,
    work_item_id: null,
    ...request,
  });
}

export async function splitFocused(dir: SplitDir): Promise<void> {
  if (projects.activeId && !detached) await activateProject(projects.activeId);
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
  if (ui.settings) return;
  const projectId = here();
  const tab = currentTab();
  if (!projectId || !tab) return;
  layout.update(projectId, (l) => toggleZoom(l, tab.id));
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
        'The process is still running. It can keep running in the background (listed in the sidebar) or be killed with the pane.',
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
  layout.update(projectId, (l) => {
    const r = detachPane(l, { tabId, paneId });
    target = r.tabId;
    return r.layout;
  });
  if (target) await openTabWindow(projectId, target);
}

export async function detachTab(projectId: ProjectId, tabId: TabId): Promise<void> {
  layout.update(projectId, (l) => setDetached(l, tabId, true));
  await openTabWindow(projectId, tabId);
}

export async function attachTab(projectId: ProjectId, tabId: TabId): Promise<void> {
  layout.update(projectId, (l) => setDetached(l, tabId, false));
  await layout.flush(projectId);
}

export async function toggleFocusedPaneWindow(): Promise<void> {
  if (detached) return attachTab(detached.project_id, detached.tab_id);
  if (ui.settings) return;
  const projectId = here();
  const tab = currentTab();
  const p = focusedPane();
  if (projectId && tab && p) await detachPaneToWindow(projectId, tab.id, p.id);
}

export function cycleTab(delta: 1 | -1): void {
  const rows = sidebarRows();
  if (rows.length === 0) return;
  const cur = ui.view ? null : currentTab();
  const at = cur ? rows.findIndex((r) => r.project === projects.activeId && r.tab.id === cur.id) : -1;
  const next = rows[((at < 0 ? (delta > 0 ? -1 : 0) : at) + delta + rows.length) % rows.length];
  if (next) selectRow(next.project, next.tab.id);
}

export function selectTab(projectId: ProjectId, tabId: TabId): void {
  layout.update(projectId, (l) => activateTab(l, tabId));
}

const URGENCY: readonly RunState[] = ['needs', 'turn', 'failed', 'stalled', 'working', 'finished'];

export function tabState(tab: Tab, now = Date.now()): RunState | null {
  const all = allPanes(tab.root)
    .map((p) => paneSession(p))
    .filter((id): id is SessionId => id !== null)
    .map((id) => sessions.get(id))
    .filter((s): s is SessionInfo => s !== null);
  const claude = all.filter((s) => s.kind.type === 'claude');
  const states = (claude.length > 0 ? claude : all).map((s) => stateOf(s, now));
  if (claude.length > 0)
    return URGENCY.find((s) => s !== 'turn' && s !== 'finished' && states.includes(s)) ?? null;
  return states.includes('failed') ? 'failed' : null;
}

export function sidebarRows(): { project: ProjectId; tab: Tab }[] {
  return railProjects().flatMap((p) => (layout.get(p.id)?.tabs ?? []).map((tab) => ({ project: p.id, tab })));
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
        '{n} session is still running. They can keep running in the background (listed in the sidebar) or be stopped with the tab.',
        '{n} sessions are still running. They can keep running in the background (listed in the sidebar) or be stopped with the tab.',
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

export type { PaneContent };
