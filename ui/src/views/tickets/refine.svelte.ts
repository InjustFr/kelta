import { t } from '$lib/i18n/index.svelte';
import type { ProjectId, StartWorkPlan, TicketRef } from '$lib/gen';
import { trackerRefine } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';
import { ticketKey } from '$lib/stores/tickets.svelte';

import { applyOptions } from '../work/common';

export interface Refine {
  running: boolean;
  text: string | null;
  posted: boolean;
}

export const refines = $state<Record<string, Refine>>({});

export async function refine(ref: TicketRef, projectId: ProjectId | null): Promise<void> {
  const key = ticketKey(ref);
  const prev = refines[key];
  if (prev?.running) return;
  refines[key] = { running: true, text: prev?.text ?? null, posted: false };
  try {
    const text = await trackerRefine({ ticket: ref, project_id: projectId });
    refines[key] = { running: false, text, posted: false };
  } catch (err) {
    if (prev) refines[key] = prev;
    else delete refines[key];
    toasts.error(err, t('Refining {key}', { key: ref.key }));
  }
}

export function discard(ref: TicketRef): void {
  delete refines[ticketKey(ref)];
}

export function acceptanceCriteria(md: string): string | null {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s+acceptance criteria\s*$/i.test(l.trim()));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^#{1,6}\s/.test(l.trim()));
  const body = lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim();
  return body === '' ? null : body;
}

export function criteriaFor(ref: TicketRef): string | null {
  const text = refines[ticketKey(ref)]?.text;
  return text ? acceptanceCriteria(text) : null;
}

export function withCriteria(plan: StartWorkPlan, ref: TicketRef): StartWorkPlan {
  const criteria = criteriaFor(ref);
  if (!criteria) return plan;
  const text = `\n\nAcceptance criteria (from the refine):\n${criteria.replaceAll('{', '{{').replaceAll('}', '}}')}`;
  const o = plan.options;
  if (o) {
    o.prompt += text;
    plan.claude.prompt = applyOptions(o.prompt, o.declared, o.picked);
  } else plan.claude.prompt += text;
  return plan;
}
