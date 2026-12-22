import { msg, t } from '$lib/i18n/index.svelte';
import { registerAction } from '$lib/actions';
import type { ProjectId, Scope, TicketsMode } from '$lib/gen';
import { openExternal } from '$lib/ipc/commands';
import { activateTab, addTab, findTab, makeTab, pane, splitPane } from '$lib/layout';
import { GLOBAL, layout, projects, toasts, ui } from '$lib/stores';

import { openTabPage, openView } from '../../shell/nav';
import { listScope } from '../../shell/scope.svelte';
import { loadGlobalLayout, persistPaneContent } from '../work/nav';
import { askFocused, REFRESH_EVENT } from '../work/ui.svelte';

async function openProjectTickets(projectId: ProjectId, mode?: TicketsMode): Promise<void> {
  listScope.set(projectId);
  if (mode) {
    await loadGlobalLayout().catch(() => null);
    persistPaneContent(GLOBAL, 'tickets', { mode });
  }
  openView('tickets');
}

registerAction('tickets.open', async (args) => {
  const projectId = args?.project_id as string | undefined;
  if (projectId) await openProjectTickets(projectId);
  else openView('tickets');
});

registerAction('tickets.refresh', () => void askFocused(REFRESH_EVENT));

registerAction('tickets.board', async () => {
  const projectId = projects.activeId;
  if (!projectId) {
    toasts.info(t('Open a project first'));
    return;
  }
  await openProjectTickets(projectId, 'board');
});

const OVERVIEW_TAB = 'overview';

registerAction('tickets.overview', async () => {
  const projectId = projects.activeId;
  if (!projectId) {
    toasts.info(t('Open a project first'));
    return;
  }
  try {
    await layout.ensure(projectId);
  } catch {
    return;
  }
  const scope: Scope = { kind: 'project', id: projectId };
  const reviewScope: Scope = projects.byId(projectId)?.builtin ? { kind: 'all' } : scope;
  layout.update(projectId, (l) => {
    if (findTab(l, OVERVIEW_TAB)) return activateTab(l, OVERVIEW_TAB);
    const tickets = pane({ kind: 'tickets', scope, view_id: null, mode: 'list', who: 'mine' });
    const root = splitPane(tickets, tickets.id, 'row', pane({ kind: 'reviews', scope: reviewScope }));
    return addTab(l, makeTab(msg('Tickets and pull requests'), root, { id: OVERVIEW_TAB }));
  });
  openTabPage(projectId, OVERVIEW_TAB, true);
});

registerAction('tickets.groom', () => ui.openSheet('groom'));

registerAction('tickets.open_in_browser', async (args) => {
  const url = args?.url;
  if (typeof url !== 'string') return;
  try {
    await openExternal({ url });
  } catch (err) {
    toasts.error(err, t('Open in browser'));
  }
});
