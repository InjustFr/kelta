// Action handlers owned by the shell (BUILD_PLAN §2.4): palette.*, project.*, inbox.open, rail.toggle, tab.*,
// session.new, session.stop, capture.open, pane.*, attention.*, nav.*, terminal.*, editor.send_selection, editor.quickfix_claude, and the
// terminal file links, app.restart. Loaded eagerly by main.ts.

import { t, tn } from '$lib/i18n/index.svelte';
import { dispatch, registerAction } from '$lib/actions';
import type { SessionId, SessionInfo, Tab } from '$lib/gen';
import { editorOpen, editorQuickfix, editorSendSelection, settingsSet } from '$lib/ipc/commands';
import { allPanes, findSession, findTab, paneSession } from '$lib/layout';
import { layout, sessions, toasts, ui, work } from '$lib/stores';
import { terminalPool } from '$lib/terminal';
import { terminalUi } from '$lib/terminal/ui.svelte';
import type { TerminalView } from '$lib/terminal/view';

import {
  closeFocusedPane,
  currentTab,
  cycleProject,
  cycleTab,
  focusDirection,
  focusedSession,
  focusedSessionId,
  gotoRailRow,
  liveSessionsOfTab,
  openView,
  renameSession,
  restartSession,
  revealSession,
  splitFocused,
  toggleFocusedPaneWindow,
  toggleZoomFocused,
} from './nav';
import { flushJump, navStep, toggleNow } from './jumplist';
import { listScope } from './scope.svelte'; // also wires the layout migration's scope (#409) before any layout loads
import { sidebar } from './sidebar-state.svelte';
import { stopAction } from './stop.svelte';
import { restartApp } from './updates.svelte';

function terminalSessionId(): SessionId | null {
  const host = document.activeElement?.closest<HTMLElement>('[data-terminal]');
  return host?.dataset.session ?? focusedSessionId();
}

function focusedView(): TerminalView | null {
  const id = terminalSessionId();
  return id ? terminalPool.get<TerminalView>(id) : null;
}

/** Sends the editor's visual selection to the Claude session of the same tab. */
async function sendSelection(): Promise<void> {
  const editor = focusedSession();
  const tab = currentTab();
  if (!editor || editor.kind.type !== 'editor' || !tab) {
    toasts.info(t('Focus an editor pane to send its selection to Claude'));
    return;
  }
  const claude = claudeOf(tab);
  if (!claude) {
    toasts.info(t('No Claude session in this tab'));
    return;
  }
  try {
    await editorSendSelection({ editor_session: editor.id, claude_session: claude.id });
  } catch (err) {
    toasts.error(err, t('Sending the selection failed'));
  }
}

function claudeOf(tab: Tab): SessionInfo | null {
  return (
    allPanes(tab.root)
      .map((p) => paneSession(p))
      .map((id) => (id ? sessions.get(id) : null))
      .find((s) => s?.kind.type === 'claude') ?? null
  );
}

/** The nvim a session's files open in: its work item's, else its tab's (never another project's). */
export function editorFor(s: SessionInfo): SessionInfo | null {
  if (s.work_item_id) {
    const item = s.work_item_id;
    return (
      sessions.all.find(
        (e) => e.work_item_id === item && e.kind.type === 'editor' && e.lifecycle === 'live',
      ) ?? null
    );
  }
  const l = layout.get(s.project_id);
  const loc = l ? findSession(l, s.id) : null;
  const tab = l && loc ? findTab(l, loc.tabId) : null;
  return (tab && liveSessionsOfTab(tab).find((e) => e.kind.type === 'editor')) ?? null;
}

/** Where a terminal's relative `path:line` links resolve: its cwd (OSC 7), then the worktree root. */
export function fileRoots(id: SessionId): string[] {
  const s = sessions.get(id);
  if (!s) return [];
  const worktree = s.work_item_id ? work.get(s.work_item_id)?.worktree : undefined;
  return worktree ? [s.cwd, worktree] : [s.cwd];
}

/** Cmd/Ctrl-click on a terminal file link; Shift also moves the focus to nvim. */
export async function openFileLink(
  id: SessionId,
  path: string,
  line: number,
  focusEditor: boolean,
): Promise<void> {
  const s = sessions.get(id);
  const editor = s ? editorFor(s) : null;
  if (!editor) {
    toasts.info(t('No nvim in this tab to open the file'));
    return;
  }
  try {
    await editorOpen({ target: { kind: 'session', id: editor.id }, path, line });
    if (focusEditor) await revealSession(editor.id);
  } catch (err) {
    toasts.error(err, t('Opening the file in nvim failed'));
  }
}

/** Palette "Quickfix: files Claude touched": the tab's Claude files into its nvim's quickfix list. */
async function quickfixClaude(): Promise<void> {
  const tab = currentTab();
  const claude = tab ? claudeOf(tab) : null;
  const editor = claude ? editorFor(claude) : null;
  if (!claude || !editor) {
    toasts.info(t('Focus a tab with Claude and nvim first'));
    return;
  }
  const files = claude.claude?.files_touched ?? [];
  if (files.length === 0) {
    toasts.info(t('Claude has not touched any file yet'));
    return;
  }
  try {
    await editorQuickfix({ target: { kind: 'session', id: editor.id }, files });
    toasts.info(
      tn(
        'Quickfix list: {n} file Claude touched (]q / [q)',
        'Quickfix list: {n} files Claude touched (]q / [q)',
        files.length,
      ),
    );
  } catch (err) {
    toasts.error(err, t('Filling the quickfix list failed'));
  }
}

registerAction('palette.open', () => ui.toggleOverlay('palette'));
// ⌘P and Open project… open the one palette: projects, open or closed, are rows of its Work section (#660).
registerAction('project.switcher', () => ui.toggleOverlay('palette'));
registerAction('project.open', () => ui.toggleOverlay('palette'));
// Toast action of a start refused for want of a project with a repository (SPEC §3.1).
registerAction('project.new', () => ui.openSheet('project_new'));
for (let n = 1; n <= 9; n += 1) registerAction(`project.goto.${n}`, () => gotoRailRow(n));
registerAction('inbox.open', (args) => (args?.chord ? toggleNow() : openView('now')));
registerAction('overview.open', () => openView('overview'));
registerAction('scope.clear', () => listScope.set(null));
// shortcut: the board is gone (#658), ⌘E lands on Home; retire the action in kelta-proto actions.rs when the keymap is next touched.
registerAction('workflows.open', () => openView('overview'));
registerAction('rail.toggle', () => sidebar.toggle());
registerAction('page.undo', async () => void (toasts.undo() || (await dispatch('page.cancel'))));
registerAction('page.new', async () => void (await dispatch('capture.open')));
registerAction('toast.run_last', async () => {
  const last = toasts.lastActionable;
  if (last) await toasts.run(last.id);
});
registerAction('project.next', () => cycleProject(1));
registerAction('project.prev', () => cycleProject(-1));
registerAction('tab.next', () => cycleTab(1));
registerAction('tab.prev', () => cycleTab(-1));
registerAction('session.new', async () => void (await dispatch('capture.open'))); // ⌘T: an alias of New work (#659)
registerAction('capture.open', (args) => {
  ui.captureProject = typeof args?.project === 'string' ? args.project : null;
  ui.openOverlay('capture', typeof args?.text === 'string' ? args.text : '');
});
registerAction('pane.split_right', () => splitFocused('row'));
registerAction('pane.split_down', () => splitFocused('column'));
registerAction('pane.focus_left', () => focusDirection('left'));
registerAction('pane.focus_down', () => focusDirection('down'));
registerAction('pane.focus_up', () => focusDirection('up'));
registerAction('pane.focus_right', () => focusDirection('right'));
registerAction('pane.zoom', () => toggleZoomFocused());
registerAction('pane.close', () => closeFocusedPane());
registerAction('pane.detach', () => toggleFocusedPaneWindow());
registerAction('session.rename', () => {
  const s = focusedSession();
  if (s) void renameSession(s);
});
registerAction('session.restart', () => {
  const s = focusedSession();
  if (s) void restartSession(s);
});
// ⌘. (#654): a list's selection, else the focused pane's session; Ctrl+C first, kill only after an inline confirm.
registerAction('session.stop', () => stopAction());
// Mod+J / Mod+Shift+J: Needs you, then Failed, across sessions and runs (DIRECTION §10); loaded on first use.
registerAction('attention.next', async () => (await import('../views/home/rows')).nextAttention(1));
registerAction('attention.prev', async () => (await import('../views/home/rows')).nextAttention(-1));
registerAction('decision.open', async (args) => {
  const [{ homeRows }, { openPage }] = await Promise.all([
    import('../views/home/rows'),
    import('../views/session/page'),
  ]);
  flushJump();
  const has = (x: { id: string }) => x.id === args?.id;
  const r = homeRows().find(has) ?? homeRows(Date.now(), true).find(has);
  openView('overview');
  if (r) openPage(r);
});
// The Open action of a started workflow run's toast (#233).
registerAction('session.reveal', async (args) => {
  if (typeof args?.session_id === 'string') await revealSession(args.session_id);
});
registerAction('nav.back', () =>
  ui.view === 'overview' && ui.page ? openView('overview', ui.page.id) : navStep(-1),
);
registerAction('nav.forward', () => navStep(1));
registerAction('terminal.search', () => {
  const id = terminalSessionId();
  if (id) terminalUi.searchSession = id;
});
registerAction('terminal.copy', async () => {
  await focusedView()?.copy();
});
registerAction('terminal.paste', async () => {
  await focusedView()?.paste();
});
registerAction('editor.send_selection', () => sendSelection());
registerAction('editor.quickfix_claude', () => quickfixClaude());
// Update banner Restart, also in the palette: asks first when a working Claude session would stop.
registerAction('app.restart', async () => {
  try {
    await restartApp();
  } catch (err) {
    toasts.error(err, t('Restarting failed'));
  }
});

/** Toast action of the Linux renderer probe: switches `terminal.renderer`. */
registerAction('terminal.set_renderer', async (args) => {
  const renderer = typeof args?.renderer === 'string' ? args.renderer : 'webgl';
  try {
    await settingsSet({ layer: 'global', path: 'terminal.renderer', value: renderer });
    toasts.info(t('Terminal renderer set to {renderer}', { renderer }));
  } catch (err) {
    toasts.error(err, t('Changing the renderer failed'));
  }
});
