// Pure helpers of the Workflows view (#564): outcome badges, lane order, card key, ages.
import type { WorkflowBoard, WorkflowBoardPhase, WorkflowBoardRun } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';

export type Tone = 'neutral' | 'ok' | 'warn' | 'danger';

/** A card with no file change for this long reads "quiet for …". */
export const QUIET_MS = 30 * 60_000;
/** The re-armed refresh while the view is visible (ARCHITECTURE §13: one-shot, no interval). */
export const REFRESH_MS = 5_000;

const OK = new Set(['merged', 'done', 'deployed']);
const WARN = new Set(['not-doable', 'needs-decision']);

/** A finished run's badge (#564 Outcome rules); `null` while it runs. */
export function outcomeOf(
  run: Pick<WorkflowBoardRun, 'status' | 'result_status'>,
): { label: string; tone: Tone } | null {
  const { status, result_status: word } = run;
  if (status == null) return null;
  if (status === 'killed') return { label: t('Stopped'), tone: 'neutral' };
  if (status !== 'completed') return { label: t('Failed'), tone: 'danger' };
  if (!word) return { label: t('Done'), tone: 'ok' };
  // The workflow's own word, not translated.
  const text = word.replaceAll('-', ' ');
  const tone: Tone = OK.has(word)
    ? 'ok'
    : word === 'blocked' || word === 'failed' || word.endsWith('-failed')
      ? 'danger'
      : WARN.has(word)
        ? 'warn'
        : 'neutral';
  return { label: text.charAt(0).toUpperCase() + text.slice(1), tone };
}

/** Per phase, its runs: running first (oldest start first, so they do not jump), then finished (newest end first). */
export function lanes(b: WorkflowBoard): { phase: WorkflowBoardPhase; runs: WorkflowBoardRun[] }[] {
  return b.phases.map((phase) => {
    const runs = b.runs.filter((r) => r.phase === phase.title);
    const running = runs.filter((r) => r.status == null).sort((a, c) => a.started_at_ms - c.started_at_ms);
    const done = runs
      .filter((r) => r.status != null)
      .sort((a, c) => (c.ended_at_ms ?? 0) - (a.ended_at_ms ?? 0));
    return { phase, runs: [...running, ...done] };
  });
}

/** `#564`, else the full ticket key, else the short run id. */
export function cardKey(r: WorkflowBoardRun): string {
  if (r.ticket_number != null) return `#${r.ticket_number}`;
  return r.ticket_key ?? r.run_id.split('-')[0]!;
}

/** "12 min" / "3 h" of a span. */
export function span(ms: number): string {
  if (ms < 3_600_000) return t('{n} min', { n: Math.max(1, Math.round(ms / 60_000)) });
  return t('{n} h', { n: Math.round(ms / 3_600_000) });
}
