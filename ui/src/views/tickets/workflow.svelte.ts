import { msg, t } from '$lib/i18n/index.svelte';
import { dispatch } from '$lib/actions';
import type { ProjectId, ReviewRef, TicketRef, WorkflowInfo, WorkflowOn, WorkflowStart } from '$lib/gen';
import { workflowRun, workflowRunOn, workflowsList } from '$lib/ipc/commands';
import { toIpcError } from '$lib/ipc/transport';
import { settings, toasts, ui } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

export const NO_WORKFLOWS = msg('No workflows in .claude/workflows or ~/.claude/workflows');
export const NO_PR_WORKFLOWS = msg('No [[workflows]] with on = "pr" in the config');

export function configWorkflows(on: WorkflowOn): WorkflowInfo[] {
  return (settings.value()?.workflows ?? [])
    .filter((d) => d.enabled && d.on === on)
    .map((d) => ({
      name: d.id,
      label: d.label || d.id,
      description: d.description ?? '',
      path: null,
      source: 'config',
      takes_ticket: on === 'ticket',
    }));
}

export const workflows = $state<Record<string, WorkflowInfo[] | string>>({});

export function workflowReason(list: WorkflowInfo[] | string | undefined): string | null {
  if (typeof list === 'string') return list;
  return list?.length === 0 ? t(NO_WORKFLOWS) : null;
}

export async function loadWorkflows(ref: TicketRef): Promise<WorkflowInfo[] | string> {
  let list: WorkflowInfo[] | string;
  try {
    list = await workflowsList({ ticket: ref });
  } catch (err) {
    list = toIpcError('workflows_list', err).message;
  }
  workflows[ticketKey(ref)] = list;
  const keys = Object.keys(workflows);
  if (keys.length > 200) delete workflows[keys[0]!];
  return list;
}

export async function pickWorkflow(ref: TicketRef): Promise<void> {
  const list = await loadWorkflows(ref);
  const reason = workflowReason(list);
  if (reason) toasts.info(reason);
  else ui.openSheet('workflow_run', { ticket: ref, workflows: list });
}

export async function runWorkflow(ref: TicketRef, workflow: string): Promise<WorkflowStart | null> {
  try {
    const start = await workflowRun({ ticket: ref, workflow });
    announce(start, t('{workflow} started on {key}', { workflow, key: ref.key }));
    return start;
  } catch (err) {
    toasts.error(err);
    return null;
  }
}

export function pickPrWorkflow(review: ReviewRef, projectId: ProjectId | null): void {
  const list = configWorkflows('pr');
  if (list.length === 0) toasts.info(t(NO_PR_WORKFLOWS));
  else ui.openSheet('workflow_run', { review, project_id: projectId, workflows: list });
}

export async function runWorkflowOn(
  projectId: ProjectId,
  w: WorkflowInfo,
  review: ReviewRef | null,
): Promise<void> {
  try {
    const start = await workflowRunOn({ project_id: projectId, workflow: w.name, review });
    const on = review ? `${review.repo}#${review.number}` : null;
    announce(
      start,
      on
        ? t('{workflow} started on {key}', { workflow: w.label, key: on })
        : t('{workflow} started', { workflow: w.label }),
    );
  } catch (err) {
    toasts.error(err);
  }
}

function announce(start: WorkflowStart, text: string): void {
  const args = { session_id: start.session.id };
  if (start.running) {
    toasts.info(t('A workflow is already running here: opened it'), { view: null });
    void dispatch('session.reveal', args);
    return;
  }
  toasts.push({
    level: 'info',
    text,
    action: { label: t('Open'), command: 'session.reveal', args },
  });
}
