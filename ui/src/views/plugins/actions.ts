import type { ActionDef, ProjectId, ReviewRef, TemplateCtx, TicketRef, WorkItem, WorkItemId } from '$lib/gen';
import { dispatch, registerAction } from '$lib/actions';
import { commandRun } from '$lib/ipc/commands';
import '$lib/plugin-host/boot.svelte';
import { plugins, projects, settings, toasts, work } from '$lib/stores';

import { activateProject } from '../../shell/nav';
import { EMPTY_CTX } from '../tools/actions';

export interface PluginAction {
  command_id: string;
  title: string;
  plugin: string;
}

const KINDS = ['ticket', 'review', 'work'] as const;

export function pluginActions(kind: (typeof KINDS)[number]): PluginAction[] {
  return (plugins.plugins.data ?? [])
    .filter((p) => p.enabled)
    .flatMap((p) =>
      p.contributes[`${kind}_actions`].map((b) => ({
        command_id: `${p.id}/${b.id}`,
        title: b.title,
        plugin: p.name,
      })),
    );
}

export function workCtx(w: WorkItem): Partial<TemplateCtx> {
  return {
    work_item_id: w.id,
    ticket: w.ticket,
    review: w.review,
    repo_id: w.repo_id,
    extra: { project_id: w.project_id },
  };
}

export function ticketCtx(
  ref: TicketRef,
  workItemId: WorkItemId | null,
  projectIds: ProjectId[],
  projectId: ProjectId | null,
): Partial<TemplateCtx> {
  const project_id =
    (workItemId ? work.get(workItemId)?.project_id : undefined) ?? projectIds[0] ?? projectId ?? undefined;
  return { ticket: ref, work_item_id: workItemId, extra: project_id ? { project_id } : {} };
}

export function reviewCtx(ref: ReviewRef, projectId: ProjectId | null): Partial<TemplateCtx> {
  return { review: ref, extra: projectId ? { project_id: projectId } : {} };
}

export function runPluginAction(commandId: string, ctx: Partial<TemplateCtx>): Promise<boolean> {
  return dispatch(`plugin.command.${commandId}`, { ctx });
}

function commandSteps(id: string): ActionDef[] {
  const config = settings.value()?.commands.find((c) => c.id === id);
  if (config) return config.do;
  for (const p of plugins.plugins.data ?? []) {
    if (!p.enabled) continue;
    const cmd =
      p.contributes.commands.find((c) => c.id === id) ??
      KINDS.flatMap((k) => p.contributes[`${k}_actions`]).find((b) => `${p.id}/${b.id}` === id);
    if (cmd) return cmd.do;
  }
  return [];
}

const PANE_STEPS: ActionDef['action'][] = ['open_screen', 'open_tool', 'spawn_session'];

registerAction('plugin.command.*', async (args) => {
  const commandId = String(args?.command_id ?? '');
  const given = (args?.ctx ?? {}) as Partial<TemplateCtx>;
  const projectId = given.extra?.project_id ?? projects.activeId;
  const extra = projectId ? { ...given.extra, project_id: projectId } : { ...given.extra };
  try {
    const opensPane =
      commandId.includes('/open:') || commandSteps(commandId).some((s) => PANE_STEPS.includes(s.action));
    if (projectId && opensPane) {
      await activateProject(projectId);
    }
    await commandRun({ command_id: commandId, ctx: { ...EMPTY_CTX, ...given, extra } });
  } catch (e) {
    toasts.error(e, commandId);
  }
});
